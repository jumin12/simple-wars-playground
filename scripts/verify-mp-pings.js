'use strict';
// Map pings in multiplayer, over a local relay.
// Relay (bare sockets, three players, seats 1 and 2 allied): a ping from seat 1 reaches its ally (seat 2) and not seat 3;
// one from seat 3, who has no ally, reaches everyone; watchers get every ping; an unknown kind or a point off any map is
// dropped; a fourth ping within five seconds is dropped; a defeated player looking on can't ping.
// Game (two players, free-for-all): Alt+click on the map pings Look here, which the other player sees on the map and as a
// line in the chat; Ping > Attack here, then a click on the map, pings Attack here; Escape stops an armed ping without
// opening the pause menu; a ping out of view gets an arrow at the screen's edge, and clicking the arrow brings the camera
// there; a muted player's pings are not shown.
// Usage: node scripts/verify-mp-pings.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), crypto = require('crypto'), { fork } = require('child_process');
const { WebSocket } = require('../server/node_modules/ws');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/mp-pings'); fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-')); let relay, relayPort, relayLog = '';
const harness = path.join(OUT, 'relay.cjs'); fs.writeFileSync(harness, `require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
async function startRelay() {
    const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); relayPort = probe.address().port; await new Promise(r => probe.close(r));
    relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
    for(let i = 0; i < 100; i++) { try { if((await fetch('http://127.0.0.1:' + relayPort + '/health')).ok) { await sleep(300); return; } } catch(_) {} await sleep(50); }
    throw Error('relay did not start: ' + relayLog);
}
async function sock(label) {
    const socket = new WebSocket('ws://127.0.0.1:' + relayPort), messages = [];
    socket.on('message', raw => { try { messages.push(JSON.parse(raw)); } catch(_) {} }); socket.on('error', () => {});
    const s = { socket, messages, label };
    s.wait = async (t, pred = () => true, tries = 200) => { for(let i = 0; i < tries; i++) { const at = messages.findIndex(m => m.t === t && pred(m)); if(at >= 0) return messages.splice(at, 1)[0]; await sleep(25); } throw Error(label + ': no ' + t); };
    s.pings = () => messages.filter(m => m.t === 'map_ping');
    s.send = m => socket.send(JSON.stringify(m));
    await s.wait('welcome'); s.send(H.relayHello());
    s.register = async (playerId, displayName) => { s.send({ t: 'register_player', playerId, deviceSecret: crypto.randomBytes(32).toString('hex'), displayName }); s.id = (await s.wait('registered')).playerId; };
    return s;
}

const errors = []; let browser, url;
async function client(name) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await context.addInitScript(ws => window.WOD_MP_WS_URL = ws, 'ws://127.0.0.1:' + relayPort);
    const page = await context.newPage(); page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto(url + '/'); await page.waitForFunction(() => typeof wodProgress === 'object' && WodMultiplayer.api.registered, null, { timeout: 60000 });
    await page.evaluate(name => { wodDismissChangelogPopup(); showPanel('multiplayer'); wodMpWireLobbyUi(); document.getElementById('mpDisplayName').value = name; wodProgress.profile.mpDisplayName = name; void wodMpRegisterWithServer(); }, name);
    await page.waitForFunction(name => wodProgress.profile.mpDisplayName === name && WodMultiplayer.api.registered, name);
    return { context, page, name };
}
const server = H.createStaticServer({ rewrite: (p, b) => p === '/index.html' ? H.injectHead(b, "<script>window.WOD_MP_WS_URL='ws://127.0.0.1:" + relayPort + "';</script>") : undefined });

(async() => {
    await startRelay();
    const res = {};
    try {
        // ---- the relay's routing
        const [a, b, c, w] = await Promise.all(['a', 'b', 'c', 'w'].map(sock));
        await a.register('WOD-PING-0001', 'Ping Ada'); await b.register('WOD-PING-0002', 'Ping Bo'); await c.register('WOD-PING-0003', 'Ping Cy'); await w.register('WOD-PING-0004', 'Ping Di');
        res.feature = (await sock('f')).messages.length >= 0; // (welcome already checked below)
        a.send({ t: 'create_lobby', name: 'Pings', meta: { seatTypes: ['human', 'human', 'human', 'closed'] } });
        const code = (await a.wait('joined')).code;
        b.send({ t: 'join_lobby', id: code, playerId: b.id }); await b.wait('joined');
        c.send({ t: 'join_lobby', id: code, playerId: c.id }); await c.wait('joined');
        a.send({ t: 'start', payload: { alliances: [[1, 2]], humanSlots: [1, 2, 3], factionSlots: [1, 2, 3], hexList: [{ q: 0, r: 0 }] } });
        await b.wait('match_start'); await c.wait('match_start');
        w.send({ t: 'watch_match', id: code }); await w.wait('watch_match');
        for(const s of [a, b, c, w]) s.messages.length = 0;
        a.send({ t: 'map_ping', kind: 'attack', x: 120.04, y: 80 }); await sleep(500);
        res.fromAlly = { b: b.pings(), c: c.pings().length, w: w.pings().length, a: a.pings().length };
        for(const s of [a, b, c, w]) s.messages.length = 0;
        c.send({ t: 'map_ping', kind: 'danger', x: 10, y: 20 }); await sleep(500);
        res.fromLoner = { a: a.pings().length, b: b.pings().length, w: w.pings().length };
        for(const s of [a, b, c, w]) s.messages.length = 0;
        c.send({ t: 'map_ping', kind: 'nuke', x: 1, y: 1 }); await sleep(450);
        c.send({ t: 'map_ping', kind: 'look', x: 5e7, y: 1 }); await sleep(450);
        c.send({ t: 'map_ping', kind: 'look', x: 'x', y: 1 }); await sleep(450);
        res.junk = a.pings().length;
        // (C has pinged once in the last five seconds: two more get through, a fourth does not)
        for(let i = 0; i < 3; i++) { c.send({ t: 'map_ping', kind: 'look', x: i, y: i }); await sleep(450); }
        res.flood = a.pings().length;
        // a defeated player watching from their seat can't ping
        b.send({ t: 'forfeit', spectate: true }); await sleep(300);
        for(const s of [a, b, c, w]) s.messages.length = 0;
        b.send({ t: 'map_ping', kind: 'look', x: 1, y: 1 }); await sleep(500);
        res.spectatorPing = a.pings().length + c.pings().length;
        for(const s of [a, b, c, w]) s.socket.close();

        // ---- in the game: two players, free-for-all
        await new Promise(r => server.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + server.address().port; browser = await H.launchBrowser();
        const A = await client('Host Ada'), B = await client('Guest Bo');
        const room = await A.page.evaluate(async () => { await WodMultiplayer.createLobby({ name: 'Ping game', meta: { seatTypes: ['human', 'human', 'bot', 'closed'], gamePeriod: 'modern' } }); return WodMultiplayer.api.code; });
        await A.page.waitForSelector('#mpGlSlots .mp-gl-color-trigger[data-slot="1"]'); await sleep(700);
        await B.page.evaluate(code => WodMultiplayer.joinLobby(code, { playerId: wodEnsurePlayerId() }), room); await sleep(1200);
        await A.page.evaluate(() => { document.getElementById('mpCfgMapSize').value = '40'; Object.assign(window.wodMpRoomMeta, wodMpBuildLobbyMetaFromSetup()); wodMpEnsureDefaultSeatTypes(window.wodMpRoomMeta);
            window.wodMpRoomMeta.seatTypes = ['human', 'human', 'bot', 'closed']; WodMultiplayer.sendLobbyMeta(window.wodMpRoomMeta); });
        await sleep(1500);
        await A.page.evaluate(() => wodMpRefreshLobbyMapPreview({ force: true }));
        await A.page.waitForFunction(() => !wodIsMapPreviewGenerating() && wodMpCommittedIsCurrentForMeta(window.wodMpRoomMeta), null, { timeout: 180000, polling: 500 });
        await A.page.evaluate(() => document.getElementById('mpBtnGlLaunch').click());
        let playing = false;
        for(let i = 0; i < 60 && !playing; i++) { await sleep(2000); playing = (await Promise.all([A, B].map(c => c.page.evaluate(() => gameState === 'PLAYING' && wodMpMatchCanPlay())))).every(Boolean); }
        assert.ok(playing, 'the match starts');
        await sleep(2500);
        res.controls = await Promise.all([A, B].map(c => c.page.evaluate(() => { const w = document.querySelector('#wodMpChatDock .mp-ping-wrap'); return !!w && !w.hidden && w.getBoundingClientRect().width > 20; })));
        // Alt+click in the middle of the screen: Look here
        const mid = await A.page.evaluate(() => { const r = canvas.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        const selBefore = await A.page.evaluate(() => gameData.selection.length);
        await A.page.keyboard.down('Alt'); await A.page.mouse.click(mid.x, mid.y); await A.page.keyboard.up('Alt');
        await sleep(900);
        res.altPing = { a: await A.page.evaluate(() => wodMpPing.list.map(p => p.kind)), b: await B.page.evaluate(() => ({ kinds: wodMpPing.list.map(p => p.kind + ':' + p.slot), feed: [...document.querySelectorAll('#wodMpChatDock .mp-chat-feed .mp-chat-line')].map(l => l.textContent) })),
            selection: await A.page.evaluate(n => gameData.selection.length === n, selBefore) };
        await B.page.screenshot({ path: path.join(OUT, 'ping-seen.png') });
        // B: Ping > Attack here, then a click on the map
        await B.page.evaluate(() => document.querySelector('#wodMpChatDock [data-ping-toggle]').click()); await sleep(300);
        res.menu = await B.page.evaluate(() => [...document.querySelectorAll('#wodMpChatDock .mp-ping-item')].map(b => b.textContent));
        await B.page.screenshot({ path: path.join(OUT, 'ping-menu.png') });
        await B.page.evaluate(() => document.querySelector('#wodMpChatDock [data-ping-kind="attack"]').click()); await sleep(300);
        res.armed = await B.page.evaluate(() => ({ armed: wodMpPing.armed, hint: document.querySelector('#wodMpChatDock .mp-ping-armed').textContent, cursor: canvas.classList.contains('mp-ping-armed-cursor') }));
        const midB = await B.page.evaluate(() => { const r = canvas.getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: r.top + r.height * 0.4 }; });
        await sleep(500);
        await B.page.mouse.click(midB.x, midB.y); await sleep(900);
        res.attack = { a: await A.page.evaluate(() => wodMpPing.list.map(p => p.kind + ':' + p.slot)), bArmed: await B.page.evaluate(() => wodMpPing.armed) };
        // Escape stops an armed ping, and opens no pause menu
        await A.page.evaluate(() => wodMpPingArm('danger')); await A.page.keyboard.press('Escape'); await sleep(300);
        res.escape = await A.page.evaluate(() => ({ armed: wodMpPing.armed, pause: !UI.escMenu.classList.contains('hidden') }));
        // a ping out of view: an arrow at the edge; clicking it looks there
        await A.page.evaluate(() => { const cam = gameData.camera; cam.x += 4000; cam.y += 2500; });
        await sleep(1000);
        res.arrow = await A.page.evaluate(() => wodMpPing.arrows.map(a => ({ x: Math.round(a.x), y: Math.round(a.y) })));
        await A.page.screenshot({ path: path.join(OUT, 'ping-arrow.png') });
        res.arrowOnTop = await A.page.evaluate(() => { const b = document.querySelector('#wodPingArrows .mp-ping-arrow:not([hidden])'); if(!b) return false; const r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.mp-ping-arrow') === b; });
        if(res.arrow.length) {
            await A.page.mouse.click(res.arrow[0].x, res.arrow[0].y); await sleep(500);
            res.lookedAt = await A.page.evaluate(() => { const cam = gameData.camera, w = canvas.clientWidth, h = canvas.clientHeight; return wodMpPing.list.some(p => Math.abs(p.x * cam.zoom - cam.x - w / 2) < 3 && Math.abs(p.y * cam.zoom - cam.y - h / 2) < 3); });
        }
        // muted: B mutes Ada, Ada pings, B sees nothing
        await B.page.evaluate(() => wodMpChatSetPlayerMuted('Host Ada', true));
        await sleep(600);
        await A.page.evaluate(() => wodMpPingPlace('defend', gameData.cities[0].x, gameData.cities[0].y)); await sleep(900);
        res.muted = await B.page.evaluate(() => wodMpPing.list.filter(p => p.kind === 'defend').length);
        await B.page.evaluate(() => wodMpChatSetPlayerMuted('Host Ada', false));
    } finally { if(browser) await browser.close(); relay.kill(); server.close(); }
    console.log(JSON.stringify(res, null, 1));
    assert.ok(res.fromAlly.b.length === 1 && res.fromAlly.b[0].kind === 'attack' && res.fromAlly.b[0].slot === 1 && res.fromAlly.b[0].name === 'Ping Ada' && res.fromAlly.b[0].x === 120,
        'a ping reaches the ally, with who sent it, its kind and its point: ' + JSON.stringify(res.fromAlly.b));
    assert.equal(res.fromAlly.c, 0, 'and not a player outside the alliance');
    assert.equal(res.fromAlly.a, 0, 'and is not sent back to the one who pinged');
    assert.equal(res.fromAlly.w, 1, 'watchers see every ping');
    assert.deepEqual(res.fromLoner, { a: 1, b: 1, w: 1 }, 'a player without allies pings everyone');
    assert.equal(res.junk, 0, 'an unknown kind or a point off any map is dropped');
    assert.equal(res.flood, 2, 'no more than three pings in five seconds');
    assert.equal(res.spectatorPing, 0, 'a defeated player looking on cannot ping');
    assert.ok(res.controls.every(Boolean), 'both players have the Ping button in a match with another player');
    assert.deepEqual(res.altPing.a, ['look'], 'Alt+click pings Look here');
    assert.ok(res.altPing.b.kinds.includes('look:1') && res.altPing.b.feed.some(t => /Host Ada/.test(t) && /Look here/.test(t)), 'the other player sees it on the map and in the chat: ' + JSON.stringify(res.altPing.b));
    assert.ok(res.altPing.selection, 'Alt+click neither selects nor deselects');
    assert.deepEqual(res.menu, ['📍Look here', '⚔️Attack here', '🛡️Defend here', '⚠️Danger'], 'the Ping menu offers four kinds');
    assert.ok(res.armed.armed === 'attack' && /Attack here/.test(res.armed.hint) && res.armed.cursor, 'picking one arms it: ' + JSON.stringify(res.armed));
    assert.ok(res.attack.a.includes('attack:2') && res.attack.bArmed === null, 'the next click places it, for the other player to see: ' + JSON.stringify(res.attack));
    assert.deepEqual(res.escape, { armed: null, pause: false }, 'Escape stops an armed ping without opening the pause menu');
    assert.ok(res.arrow.length > 0 && res.arrowOnTop && res.lookedAt, 'a ping out of view has an arrow at the edge, and clicking it looks there: ' + JSON.stringify(res.arrow));
    assert.equal(res.muted, 0, 'a muted player\'s pings are not shown');
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('verify-mp-pings: OK');
    process.exit(0);
})().catch(e => { console.error(e); console.log(relayLog.slice(-800)); try { relay.kill(); } catch(_) {} process.exit(1); });
