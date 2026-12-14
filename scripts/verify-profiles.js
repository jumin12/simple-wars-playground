'use strict';
// Player profiles over a local relay.
// Relay (bare sockets): the welcome lists the 'profiles' feature; a player's battle log is cleaned (modes, results, eras,
// colours, names, at most eight players) and kept newest five, without replays; any registered player can open another's
// card (name, online, single-player and multiplayer stats, battles), nobody else can; an unknown player is "not found";
// more than thirty cards a minute are refused.
// Game (two players): Ada's battles reach the relay and show on her card for Bo, with no Replay buttons; a name in a
// battle opens that player's card; a name another player has is refused in Change name (and Ada stays signed in), a free
// one is taken and shows on her card for Bo; the first-launch name box comes up for a new player (?askName=1) and keeps
// the name offline; a returning player (a name, never confirmed) is asked once to keep it or choose another, Keep my
// name keeps it and the box does not come back after a reload; a player who signs in with a name another player has is
// asked for a new one on the menu (also when the keep-your-name box was open) and takes a free one; a game that lost its
// name (same device profile) gets the relay's name back and the relay keeps it. Screenshots go to output/profiles.
// Usage: node scripts/verify-profiles.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), crypto = require('crypto'), { fork } = require('child_process');
const { WebSocket } = require('../server/node_modules/ws');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/profiles'); fs.mkdirSync(OUT, { recursive: true });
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
    s.send = m => socket.send(JSON.stringify(m));
    s.welcome = await s.wait('welcome'); s.send(H.relayHello());
    s.register = async (playerId, displayName) => { s.send({ t: 'register_player', playerId, deviceSecret: crypto.randomBytes(32).toString('hex'), displayName }); s.id = (await s.wait('registered')).playerId; };
    s.card = async (req, playerId) => { s.send({ t: 'public_profile', req, playerId }); return s.wait('public_profile', m => m.req === req); };
    return s;
}

const errors = []; let browser, url;
async function client(name, query = '') {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await context.addInitScript(ws => window.WOD_MP_WS_URL = ws, 'ws://127.0.0.1:' + relayPort);
    const page = await context.newPage(); page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto(url + '/' + query); await page.waitForFunction(() => typeof wodProgress === 'object' && WodMultiplayer.api.registered, null, { timeout: 60000 });
    await page.evaluate(name => { wodDismissChangelogPopup(); document.getElementById('mpDisplayName').value = name; wodProgress.profile.mpDisplayName = name; void wodMpRegisterWithServer(); }, name);
    await page.waitForFunction(name => wodProgress.profile.mpDisplayName === name && WodMultiplayer.api.registered, name);
    return { context, page, name, id: await page.evaluate(() => wodEnsurePlayerId()) };
}
const server = H.createStaticServer({ rewrite: (p, b) => p === '/index.html' ? H.injectHead(b, "<script>window.WOD_MP_WS_URL='ws://127.0.0.1:" + relayPort + "';</script>") : undefined });
const battle = (id, at, extra) => ({ id, at, mode: 'skirmish', result: 'win', title: 'Skirmish', era: 'modern', seconds: 300, kills: 12, losses: 3, towns: 2,
    players: [{ name: 'Me', color: '#2e86de', me: true, won: true }, { name: 'AI 1', color: '#e74c3c', ai: true }], replay: true, ...extra });

(async() => {
    await startRelay();
    const res = {};
    try {
        // ---- the relay
        const [a, b, c] = await Promise.all(['a', 'b', 'c'].map(sock));
        res.feature = (a.welcome.features || []).includes('profiles');
        await a.register('WOD-PROF-0001', 'Prof Ada'); await b.register('WOD-PROF-0002', 'Prof Bo');
        const now = Date.now();
        a.send({ t: 'battle_log', battles: [
            battle('b1', now - 7000), battle('b2', now - 6000), battle('b3', now - 5000), battle('b4', now - 4000),
            battle('b5<x>', now - 3000, { mode: 'nuke', result: 'flawless', era: 'future', title: 'A\u0000very long title that goes on and on and on past sixty characters for sure', seconds: -5,
                players: Array.from({ length: 12 }, (_, i) => ({ name: 'P' + i + '\u0007', color: i ? 'red' : '#00ff00', playerId: i === 1 ? 'WOD-PROF-0002' : 'not an id' })) }),
            battle('b6', now - 2000, { result: 'loss' }), battle('b7', now - 1000)] });
        await sleep(400);
        const card = await b.card(1, a.id);
        res.card = card.ok && card.profile;
        res.notFound = await b.card(2, 'WOD-NOPE-9999');
        c.send({ t: 'public_profile', req: 3, playerId: a.id }); await sleep(500);
        res.unregistered = c.messages.filter(m => m.t === 'public_profile').length;
        for(let i = 0; i < 28; i++) b.send({ t: 'public_profile', req: 10 + i, playerId: a.id });
        res.flood = await b.wait('public_profile', m => m.req === 37);
        res.flood2 = await b.card(99, a.id);
        for(const s of [a, b, c]) s.socket.close();

        // ---- the game
        await new Promise(r => server.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + server.address().port; browser = await H.launchBrowser();
        const A = await client('Card Ada'), B = await client('Card Bo');
        await A.page.evaluate(bo => {
            const now = Date.now(), me = { name: 'Card Ada', color: '#2e86de', me: true, won: true };
            wodBattleLogSave([
                { id: 'g2', at: now - 60000, mode: 'multiplayer', result: 'win', title: 'Multiplayer', era: 'napoleonic', seconds: 754, kills: 31, losses: 9, towns: 4, replay: true,
                    players: [me, { name: 'Card Bo', color: '#e74c3c', playerId: bo }] },
                { id: 'g1', at: now - 3600 * 1000 * 5, mode: 'skirmish', result: 'loss', title: 'Skirmish', era: 'modern', seconds: 422, kills: 6, losses: 14, towns: 0, replay: true,
                    players: [me, { name: 'AI 1', color: '#27ae60', ai: true }] }]);
            wodBattleLogSendToRelay();
        }, B.id);
        await sleep(600);
        await B.page.evaluate(id => wodProfileOpen(id, 'Card Ada'), A.id);
        await B.page.waitForFunction(() => document.querySelectorAll('#wodProfileDlg:not(.hidden) .wod-profile-battle').length === 2, null, { timeout: 15000 });
        await sleep(300);
        res.seen = await B.page.evaluate(() => ({ name: document.getElementById('wodProfileTitle').textContent, online: !!document.querySelector('#wodProfileDlg .wod-profile-online'),
            replays: document.querySelectorAll('#wodProfileDlg .wod-profile-replay').length, stats: document.querySelectorAll('#wodProfileDlg .wod-profile-stats').length,
            first: document.querySelector('#wodProfileDlg .wod-profile-battle').textContent.replace(/\s+/g, ' ').trim() }));
        await B.page.screenshot({ path: path.join(OUT, 'card-of-ada.png') });
        await B.page.click('#wodProfileDlg .wod-profile-link[data-profile-id]');
        await B.page.waitForFunction(() => document.getElementById('wodProfileTitle').textContent === 'Card Bo', null, { timeout: 15000 });
        res.linkOpens = true;
        // Change name: taken, then free
        await A.page.evaluate(() => { void wodProfileAskName({ rename: true }); });
        await A.page.fill('#wodWelcomeNameFld', 'Card Bo'); await A.page.click('#wodWelcomeNameOk');
        await A.page.waitForFunction(() => /taken/i.test(document.getElementById('wodWelcomeNameMsg').textContent), null, { timeout: 15000 });
        res.taken = await A.page.evaluate(() => ({ msg: document.getElementById('wodWelcomeNameMsg').textContent, open: !document.getElementById('wodWelcomeNameDlg').classList.contains('hidden'), name: wodProfileName() }));
        await A.page.waitForFunction(() => WodMultiplayer.api.registered, null, { timeout: 15000 });
        res.stillSignedIn = true;
        await A.page.fill('#wodWelcomeNameFld', 'Card Ann'); await A.page.click('#wodWelcomeNameOk');
        await A.page.waitForFunction(() => document.getElementById('wodWelcomeNameDlg').classList.contains('hidden') && wodProfileName() === 'Card Ann', null, { timeout: 15000 });
        await B.page.evaluate(() => { wodProfileCard.cache.clear(); wodProfileClose(); });
        await B.page.evaluate(id => wodProfileOpen(id, 'Card Ada'), A.id);
        await B.page.waitForFunction(() => document.getElementById('wodProfileTitle').textContent === 'Card Ann', null, { timeout: 15000 });
        res.renamed = true;
        // a new player: the first-launch name box, kept offline
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage();
        page.on('pageerror', e => errors.push('new: ' + e.message));
        await H.gotoMenu(page, url, { query: 'askName=1' });
        await page.waitForSelector('#wodWelcomeNameDlg:not(.hidden)', { timeout: 15000 });
        await page.screenshot({ path: path.join(OUT, 'first-launch-phone.png') });
        await page.fill('#wodWelcomeNameFld', 'x'); await page.click('#wodWelcomeNameOk');
        res.short = await page.textContent('#wodWelcomeNameMsg');
        await page.fill('#wodWelcomeNameFld', 'Fresh Recruit'); await page.click('#wodWelcomeNameOk');
        await page.waitForSelector('#wodWelcomeNameDlg.hidden', { state: 'attached', timeout: 15000 });
        await sleep(1700);
        res.fresh = await page.evaluate(() => ({ name: wodProfileName(), chip: document.querySelector('#wodProfileChip .wod-profile-chip-name').textContent,
            changelog: !document.getElementById('wodChangelogPopup').classList.contains('hidden') }));
        await ctx.close();
        // a returning player: their name arrives from their saved profile, never confirmed
        const rctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await rctx.addInitScript(ws => window.WOD_MP_WS_URL = ws, 'ws://127.0.0.1:' + relayPort);
        const rp = await rctx.newPage(); rp.on('pageerror', e => errors.push('returning: ' + e.message));
        await H.gotoMenu(rp, url, { query: 'askName=1' });
        await rp.waitForSelector('#wodWelcomeNameDlg:not(.hidden)', { timeout: 15000 });
        await rp.evaluate(() => { wodProgress.profile.mpDisplayName = 'Old Timer'; wodProgress.profile.nameConfirmedAt = 0; });
        await rp.waitForFunction(() => document.getElementById('wodWelcomeNameTitle').textContent === 'Welcome back, commander' && !document.getElementById('wodWelcomeNameDlg').classList.contains('hidden'), null, { timeout: 15000 });
        res.returning = await rp.evaluate(() => ({ field: document.getElementById('wodWelcomeNameFld').value, keep: !document.getElementById('wodWelcomeNameKeep').hidden, ok: document.getElementById('wodWelcomeNameOk').textContent, foot: document.getElementById('wodWelcomeNameFoot').textContent }));
        await rp.screenshot({ path: path.join(OUT, 'returning-player.png') });
        await rp.click('#wodWelcomeNameKeep');
        await rp.waitForSelector('#wodWelcomeNameDlg.hidden', { state: 'attached', timeout: 5000 });
        res.kept = await rp.evaluate(() => { persistWodProgressNow(); return { name: wodProfileName(), confirmed: wodProfileNameConfirmed() }; });
        await rp.reload(); await H.waitForMenu(rp); await sleep(3500);
        res.askedAgain = await rp.evaluate(() => ({ open: !document.getElementById('wodWelcomeNameDlg').classList.contains('hidden'), name: wodProfileName() }));
        await rctx.close();
        // a name another player has: refused on sign-in (while the keep-your-name box is up), asked for a new one
        const tctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await tctx.addInitScript(ws => window.WOD_MP_WS_URL = ws, 'ws://127.0.0.1:' + relayPort);
        const tp = await tctx.newPage(); tp.on('pageerror', e => errors.push('taken: ' + e.message));
        await H.gotoMenu(tp, url, { query: 'askName=1' });
        await tp.waitForSelector('#wodWelcomeNameDlg:not(.hidden)', { timeout: 15000 });
        await tp.waitForFunction(() => WodMultiplayer.api.registered, null, { timeout: 30000 });
        await tp.evaluate(() => { wodProgress.profile.mpDisplayName = 'Card Bo'; wodProgress.profile.nameConfirmedAt = 0; document.getElementById('mpDisplayName').value = 'Card Bo'; void wodMpRegisterWithServer(); });
        await tp.waitForFunction(() => document.getElementById('wodWelcomeNameTitle').textContent === 'Choose a new name' && !document.getElementById('wodWelcomeNameDlg').classList.contains('hidden'), null, { timeout: 20000 });
        res.refused = await tp.evaluate(() => ({ msg: document.getElementById('wodWelcomeNameMsg').textContent, keep: !document.getElementById('wodWelcomeNameKeep').hidden, field: document.getElementById('wodWelcomeNameFld').value }));
        await tp.screenshot({ path: path.join(OUT, 'name-taken.png') });
        await tp.fill('#wodWelcomeNameFld', 'Card Bea'); await tp.click('#wodWelcomeNameOk');
        await tp.waitForFunction(() => document.getElementById('wodWelcomeNameDlg').classList.contains('hidden') && WodMultiplayer.api.registered, null, { timeout: 15000 });
        res.newName = await tp.evaluate(() => ({ name: wodProfileName(), confirmed: wodProfileNameConfirmed() }));
        await tctx.close();
        // a game that lost its name (same device profile, nothing saved locally) gets the relay's name back, and the
        // relay keeps it (connecting registers twice: the second call used to save the "Commander …" stand-in over it)
        const SS = crypto.randomBytes(32).toString('hex'), SID = 'WOD-SAVD-0009';
        { const s = await sock('saved'); s.send({ t: 'register_player', playerId: SID, deviceSecret: SS, displayName: 'Saved Sam' }); await s.wait('registered'); s.socket.close(); await sleep(300); }
        const sctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
        await sctx.addInitScript(([ws, pid, sec]) => { window.WOD_MP_WS_URL = ws; if(!localStorage.getItem('simplewars-player-identity-v1')) localStorage.setItem('simplewars-player-identity-v1', JSON.stringify({ playerId: pid, secret: sec })); }, ['ws://127.0.0.1:' + relayPort, SID, SS]);
        const sp = await sctx.newPage(); sp.on('pageerror', e => errors.push('restored: ' + e.message));
        await H.gotoMenu(sp, url);
        await sp.waitForFunction(() => WodMultiplayer.api.registered, null, { timeout: 30000 }); await sleep(2500);
        res.restored = await sp.evaluate(() => wodProfileName());
        await sctx.close();
        { const s = await sock('saved-check'); await s.register('WOD-CHKR-0010', 'Card Checker'); res.restoredCard = ((await s.card(1, SID)).profile || {}).displayName; s.socket.close(); }
    } finally { if(browser) await browser.close(); relay.kill(); server.close(); }
    console.log(JSON.stringify(res, null, 1));
    assert.ok(res.feature, 'the relay offers profiles');
    const p = res.card;
    assert.ok(p && p.displayName === 'Prof Ada' && p.online === true, 'the card names the player and shows them online');
    assert.deepEqual(p.battles.map(x => x.id), ['b7', 'b6', 'b5x', 'b4', 'b3'], 'the newest five battles, newest first');
    assert.ok(p.battles.every(x => !('replay' in x)), 'no replays on the relay');
    const junk = p.battles[2];
    assert.ok(junk.mode === 'skirmish' && junk.result === 'loss' && junk.era === 'modern' && junk.seconds === 0 && junk.title.length <= 60 && !/\u0000/.test(junk.title), 'junk fields are cleaned');
    assert.ok(junk.players.length === 8 && junk.players[0].color === '#00ff00' && junk.players[1].color === '#888888' && junk.players[1].playerId === 'WOD-PROF-0002' && !junk.players[2].playerId && !/\u0007/.test(junk.players[0].name), 'players are cleaned');
    assert.ok(p.sp && p.mp && typeof p.sp.matches === 'number' && typeof p.mp.kills === 'number', 'single-player and multiplayer stats');
    assert.ok(!('gold' in p) && !('friends' in p) && !('purchases' in p), 'nothing private');
    assert.ok(res.notFound.ok === false && /not be found/.test(res.notFound.msg), 'an unknown player is not found');
    assert.equal(res.unregistered, 0, 'only registered players open cards');
    assert.ok(res.flood.ok === true && res.flood2.ok === false && /Too many/.test(res.flood2.msg), 'thirty cards a minute');
    assert.ok(res.seen.name === 'Card Ada' && res.seen.online && res.seen.stats === 2 && res.seen.replays === 0, 'Bo sees Ada\'s card without Replay buttons: ' + JSON.stringify(res.seen));
    assert.ok(/Victory/.test(res.seen.first) && /Multiplayer · Napoleonic · 12:34/.test(res.seen.first) && /Card Bo/.test(res.seen.first) && /31 destroyed/.test(res.seen.first), 'Ada\'s battles show: ' + res.seen.first);
    assert.ok(res.linkOpens, 'a name in a battle opens that card');
    assert.ok(res.taken.open && res.taken.name === 'Card Ada', 'a taken name is refused: ' + JSON.stringify(res.taken));
    assert.ok(res.stillSignedIn && res.renamed, 'Ada stays signed in and takes a free name');
    assert.ok(/three/.test(res.short) && res.fresh.name === 'Fresh Recruit' && res.fresh.chip === 'Fresh Recruit', 'the first-launch box keeps the name: ' + JSON.stringify(res.fresh));
    assert.equal(res.fresh.changelog, false, 'a new player goes on to the menu, not the list of changes');
    assert.deepEqual(res.returning, { field: 'Old Timer', keep: true, ok: 'Use this name', foot: 'You will only be asked this once. You can change your name later on your profile card.' }, 'a returning player may keep their name');
    assert.deepEqual(res.kept, { name: 'Old Timer', confirmed: true });
    assert.deepEqual(res.askedAgain, { open: false, name: 'Old Timer' }, 'and is not asked again');
    assert.ok(/taken|already/i.test(res.refused.msg) && !res.refused.keep && res.refused.field === '', 'a taken name is refused on sign-in and a new one asked for: ' + JSON.stringify(res.refused));
    assert.deepEqual(res.newName, { name: 'Card Bea', confirmed: true });
    assert.deepEqual([res.restored, res.restoredCard], ['Saved Sam', 'Saved Sam'], 'a game that lost its name gets the saved one back, and the relay keeps it');
    assert.deepEqual(errors, [], 'no page errors');
    console.log('verify-profiles: OK');
})().catch(e => { console.error(e); console.error(relayLog.slice(-2000)); process.exit(1); });
