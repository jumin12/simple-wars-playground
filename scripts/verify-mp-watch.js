'use strict';
// Watching an ongoing match, over a local relay: A hosts, B plays, D watches from the game browser.
// The game browser offers Watch on an ongoing match. A watcher sees the whole battle (every faction's troops and towns,
// no fog) with the spectator bar ("Watching <match>", Exit), as nobody's faction: no production or command panels, no
// chat, no result of their own. The relay keeps watchers out of the room: they never count as players, never take over as
// host, and nothing they send (orders, chat, ready) reaches the players. A player of the match can't watch it (they
// rejoin). Snapshots reach a watcher at most about five a second, after the players' (who still get every one).
// When the host leaves, the other player takes over as host, not the watcher, and the watcher's view goes on. Exit
// takes the watcher back to the menu and the match goes on; a watcher still there when the last player leaves is told
// the match has ended.
// Usage: node scripts/verify-mp-watch.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), { fork } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/mp-watch'); fs.mkdirSync(OUT, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-')); let relay, relayPort, relayLog = '';
const server = H.createStaticServer({ rewrite: (p, b) => p === '/index.html' ? H.injectHead(b, "<script>window.WOD_MP_WS_URL='ws://127.0.0.1:" + relayPort + "';</script>") : undefined });
const harness = path.join(OUT, 'relay.cjs'); fs.writeFileSync(harness, `require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
async function startRelay() {
    const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); relayPort = probe.address().port; await new Promise(r => probe.close(r));
    relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
    for(let i = 0; i < 100 && !/listening|ws:\/\/|port/i.test(relayLog); i++) await new Promise(r => setTimeout(r, 100));
}
const errors = []; let browser, url;
async function client(name, viewport = { width: 1280, height: 860 }) {
    const context = await browser.newContext({ viewport }); await context.addInitScript(ws => window.WOD_MP_WS_URL = ws, 'ws://127.0.0.1:' + relayPort);
    const page = await context.newPage(); page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto(url + '/'); await page.waitForFunction(() => typeof wodProgress === 'object' && WodMultiplayer.api.registered, null, { timeout: 60000 });
    await page.evaluate(name => { wodDismissChangelogPopup(); showPanel('multiplayer'); wodMpWireLobbyUi(); document.getElementById('mpDisplayName').value = name; wodProgress.profile.mpDisplayName = name; void wodMpRegisterWithServer(); }, name);
    await page.waitForFunction(name => wodProgress.profile.mpDisplayName === name && WodMultiplayer.api.registered, name);
    // (counters: snapshots received, orders and chat lines from others, notifications)
    await page.evaluate(() => { window.__snaps = 0; window.__cmds = 0; window.__notes = [];
        addEventListener('wod-mp-Snap', () => window.__snaps++); addEventListener('wod-mp-RemoteCmd', () => window.__cmds++);
        const sn = showNotification; showNotification = function(m) { window.__notes.push(String(m).slice(0, 160)); return sn.apply(this, arguments); }; });
    return { context, page, name };
}
const settle = (ms = 700) => new Promise(r => setTimeout(r, ms));
const snapRate = async (c, ms = 4000) => { const a = await c.page.evaluate(() => window.__snaps); await settle(ms); return (await c.page.evaluate(() => window.__snaps) - a) / (ms / 1000); };
const lobbyRow = (c, name) => c.page.evaluate(name => (WodMultiplayer.api.lobbies || []).find(l => l.name === name) || null, name);
// what the battle looks like on a page: troops per faction and towns per faction
const battle = c => c.page.evaluate(() => {
    const units = {}, towns = {};
    for(const u of gameData.entities) if(u.hp > 0) units[u.owner] = (units[u.owner] || 0) + 1;
    for(const t of gameData.cities) if(t.owner > 0) towns[t.owner] = (towns[t.owner] || 0) + 1;
    return { units, towns };
});

(async() => {
    await startRelay(); await new Promise(r => server.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + server.address().port; browser = await H.launchBrowser();
    const res = {};
    try {
        const A = await client('Host Ada'), B = await client('Guest Bo'), D = await client('Watcher Di');
        const code = await A.page.evaluate(async () => { await WodMultiplayer.createLobby({ name: 'Watched', meta: { seatTypes: ['human', 'human', 'bot', 'closed'], gamePeriod: 'modern' } }); return WodMultiplayer.api.code; });
        await A.page.waitForSelector('#mpGlSlots .mp-gl-color-trigger[data-slot="1"]'); await settle();
        await B.page.evaluate(code => WodMultiplayer.joinLobby(code, { playerId: wodEnsurePlayerId() }), code); await settle(1200);
        // ---- the match, on a small map
        await A.page.evaluate(() => { document.getElementById('mpCfgMapSize').value = '40'; const built = wodMpBuildLobbyMetaFromSetup(); Object.assign(window.wodMpRoomMeta, built); wodMpEnsureDefaultSeatTypes(window.wodMpRoomMeta);
            window.wodMpRoomMeta.seatTypes = ['human', 'human', 'bot', 'closed']; WodMultiplayer.sendLobbyMeta(window.wodMpRoomMeta); });
        await settle(1500);
        await A.page.evaluate(() => wodMpRefreshLobbyMapPreview({ force: true }));
        await A.page.waitForFunction(() => !wodIsMapPreviewGenerating() && wodMpCommittedIsCurrentForMeta(window.wodMpRoomMeta), null, { timeout: 180000, polling: 500 });
        // before launch: a lobby, nothing to watch
        await D.page.waitForFunction(() => [...document.querySelectorAll('#mpLobbyList .mp-lobby-row')].some(r => r.textContent.includes('Watched')), null, { timeout: 20000 });
        res.watchBeforeLaunch = await D.page.evaluate(() => !!document.querySelector('#mpLobbyList .mp-watch-btn'));
        await A.page.evaluate(() => document.getElementById('mpBtnGlLaunch').click());
        let playing = false;
        for(let i = 0; i < 60 && !playing; i++) {
            await settle(2000);
            playing = (await Promise.all([A, B].map(c => c.page.evaluate(() => gameState === 'PLAYING' && !!gameData.mp?.enabled && wodMpMatchCanPlay())))).every(Boolean);
        }
        res.playing = playing;
        assert.ok(playing, 'the match starts for both players');
        await settle(4000);
        res.rateBBefore = await snapRate(B);
        // ---- the game browser offers Watch
        await D.page.waitForFunction(() => !!document.querySelector('#mpLobbyList .mp-lobby-row--match .mp-watch-btn'), null, { timeout: 20000 });
        res.row = await D.page.evaluate(() => { const r = [...document.querySelectorAll('#mpLobbyList .mp-lobby-row--match')].find(r => r.textContent.includes('Watched')); return { watch: !!r.querySelector('.mp-watch-btn'), join: !!r.querySelector('.mp-join-btn'), count: r.querySelector('.mp-lobby-count').textContent }; });
        // (a player of the match can't watch it: they rejoin)
        res.playerWatch = await B.page.evaluate(code => WodMultiplayer.watchMatch(code).then(() => 'watching', e => e.message), code);
        await D.page.evaluate(() => document.querySelector('#mpLobbyList .mp-lobby-row--match .mp-watch-btn').click());
        await D.page.waitForFunction(() => gameState === 'PLAYING' && gameData.mp?.watching && gameData._spectator?.active && !document.getElementById('wodMatchLoadOverlay')?.offsetParent, null, { timeout: 90000 }).catch(() => {});
        await settle(3000);
        res.watcher = await D.page.evaluate(() => ({
            playing: gameState === 'PLAYING', watching: !!gameData.mp?.watching, owner: wodLocalPlayerOwner(), isHost: !!gameData.mp?.isHost,
            bar: !document.getElementById('wodSpectatorBar').classList.contains('hidden'), label: document.getElementById('wodSpectatorLabel').textContent,
            result: !document.getElementById('wodSpectatorResultBtn').classList.contains('hidden'), spectating: document.body.classList.contains('wod-spectating'),
            dock: !!document.getElementById('wodMpChatDock') && !document.getElementById('wodMpChatDock').hidden,
            prod: !!document.getElementById('wodPcProdRoot') && getComputedStyle(document.getElementById('wodPcProdRoot')).display !== 'none',
            overlay: !document.getElementById('campaignSummaryOverlay').classList.contains('hidden'),
            lifetime: gameData._lifetimeMatch && gameData._lifetimeMatch.finished, played: (wodProgress.multiplayer || {}).gamesPlayed | 0,
            leave: document.getElementById('wodEscSurrenderBtn').textContent }));
        await D.page.screenshot({ path: path.join(OUT, 'watcher.png') });
        res.battleA = await battle(A); res.battleD = await battle(D);
        res.rateD = await snapRate(D);
        res.rateBWatched = await snapRate(B);
        await settle(600);
        res.listWatching = await lobbyRow(A, 'Watched');
        // ---- nothing a watcher sends reaches the players
        const cmdsBefore = await A.page.evaluate(() => window.__cmds);
        await D.page.evaluate(() => { WodMultiplayer.sendCmd({ kind: 'move', uids: [1, 2, 3], x: 10, y: 10 }); WodMultiplayer.sendChat('e_fire'); WodMultiplayer.sendMatchReady(); });
        await settle(1500);
        res.leaks = await A.page.evaluate(n => ({ cmds: window.__cmds - n, chat: wodMpChat.log.filter(l => l.id === 'e_fire').length, players: (WodMultiplayer.api.lobbies.find(l => l.name === 'Watched') || {}).players }), cmdsBefore);
        // ---- the host leaves: the other player hosts, the watcher keeps watching
        await A.page.evaluate(() => returnToMenu());
        await B.page.waitForFunction(() => gameData.mp?.isHost === true, null, { timeout: 30000 }).catch(() => {});
        await settle(3000);
        res.afterHostLeft = { bHost: await B.page.evaluate(() => !!gameData.mp?.isHost && WodMultiplayer.api.isHost),
            d: await D.page.evaluate(() => ({ isHost: !!gameData.mp?.isHost, apiHost: WodMultiplayer.api.isHost, owner: wodLocalPlayerOwner(), watching: !!gameData.mp?.watching })) };
        res.rateDNewHost = await snapRate(D, 3000);
        // ---- Exit: back to the menu; the match goes on without a word
        const notesB = await B.page.evaluate(() => window.__notes.length);
        await D.page.evaluate(() => [...document.querySelectorAll('#wodSpectatorBar button')].find(b => b.textContent === 'Exit').click());
        await settle(1500);
        res.exit = await D.page.evaluate(() => ({ state: gameState, watching: WodMultiplayer.api.watching || '', menu: !document.getElementById('mainMenu').classList.contains('hidden') }));
        res.listAfterExit = await lobbyRow(B, 'Watched');
        res.bAfterExit = await B.page.evaluate(n => ({ playing: gameState === 'PLAYING', notes: window.__notes.slice(n) }), notesB);
        // ---- watching again; the last player leaves and the watcher is told the match has ended
        await D.page.evaluate(() => showPanel('multiplayer'));
        await D.page.waitForFunction(() => !!document.querySelector('#mpLobbyList .mp-lobby-row--match .mp-watch-btn'), null, { timeout: 20000 });
        await D.page.evaluate(() => document.querySelector('#mpLobbyList .mp-lobby-row--match .mp-watch-btn').click());
        await D.page.waitForFunction(() => gameState === 'PLAYING' && gameData.mp?.watching && gameData._spectator?.active, null, { timeout: 90000 });
        await settle(2000);
        await B.page.evaluate(() => returnToMenu());
        await D.page.waitForFunction(() => gameData._spectator?.finished, null, { timeout: 30000 }).catch(() => {});
        res.ended = await D.page.evaluate(() => ({ finished: !!gameData._spectator?.finished, overlay: !document.getElementById('campaignSummaryOverlay').classList.contains('hidden'),
            title: document.getElementById('campaignSummaryTitle').textContent, sub: document.getElementById('campaignSummarySub').textContent, played: (wodProgress.multiplayer || {}).gamesPlayed | 0 }));
        await D.page.screenshot({ path: path.join(OUT, 'watcher-ended.png') });
        await D.page.evaluate(() => document.getElementById('wodSummaryMenuBtn').click()); await settle(800);
        res.finalState = await D.page.evaluate(() => gameState);
        console.log(JSON.stringify(res, null, 1));

        assert.equal(res.watchBeforeLaunch, false, 'a lobby has no Watch button');
        assert.ok(res.row.watch && !res.row.join, 'an ongoing match offers Watch: ' + JSON.stringify(res.row));
        assert.ok(/in this match/i.test(res.playerWatch), 'a player of the match cannot watch it: ' + res.playerWatch);
        const w = res.watcher;
        assert.ok(w.playing && w.watching && w.owner === 99 && !w.isHost, 'the watcher is in the battle as nobody\'s faction: ' + JSON.stringify(w));
        assert.ok(w.bar && /Watching Watched/.test(w.label) && !w.result && w.spectating && !w.overlay, 'with the spectator bar, saying what they watch, and no result button: ' + JSON.stringify(w));
        assert.ok(!w.dock && !w.prod, 'no chat and no production panels for a watcher: ' + JSON.stringify(w));
        assert.ok(w.lifetime && w.played === 0, 'nothing is counted for the watcher');
        assert.equal(w.leave, 'Stop watching', 'the pause menu offers Stop watching');
        assert.deepEqual(Object.keys(res.battleD.towns).sort(), Object.keys(res.battleA.towns).sort(), 'the watcher sees every faction\'s towns');
        assert.deepEqual(Object.keys(res.battleD.units).sort(), Object.keys(res.battleA.units).sort(), 'and every faction\'s troops');
        assert.ok(res.rateD > 2 && res.rateD <= 6, 'snapshots reach the watcher at about five a second: ' + res.rateD);
        assert.ok(res.rateBWatched >= res.rateBBefore * 0.8, 'the player gets snapshots as before while someone watches: ' + res.rateBBefore + ' -> ' + res.rateBWatched);
        assert.ok(res.listWatching && res.listWatching.watchers === 1 && res.listWatching.players === 2, 'the game browser counts the watcher apart from the players: ' + JSON.stringify(res.listWatching));
        assert.deepEqual(res.leaks, { cmds: 0, chat: 0, players: 2 }, 'nothing the watcher sends reaches the players');
        assert.ok(res.afterHostLeft.bHost && !res.afterHostLeft.d.isHost && !res.afterHostLeft.d.apiHost && res.afterHostLeft.d.owner === 99 && res.afterHostLeft.d.watching,
            'when the host leaves, the other player hosts, never the watcher: ' + JSON.stringify(res.afterHostLeft));
        assert.ok(res.rateDNewHost > 2, 'and the watcher\'s view goes on under the new host: ' + res.rateDNewHost);
        assert.ok(res.exit.state === 'MENU' && !res.exit.watching && res.exit.menu, 'Exit takes the watcher back to the menu: ' + JSON.stringify(res.exit));
        assert.ok(res.listAfterExit && res.listAfterExit.watchers === 0, 'and the relay forgets them');
        assert.ok(res.bAfterExit.playing && !res.bAfterExit.notes.some(n => /watch|seat|disconnect/i.test(n)), 'the match goes on for the player, unaware: ' + JSON.stringify(res.bAfterExit));
        assert.ok(res.ended.finished && res.ended.overlay && res.ended.title === 'Battle over' && res.ended.played === 0, 'a watcher still there when the last player leaves is told the match is over: ' + JSON.stringify(res.ended));
        assert.equal(res.finalState, 'MENU', 'and goes back to the menu from there');
        assert.equal(errors.length, 0, errors.join('\n'));
        console.log('verify-mp-watch: OK');
    } finally { await browser.close(); relay.kill(); server.close(); }
    process.exit(0);
})().catch(e => { console.error(e); console.log(relayLog.slice(-800)); process.exit(1); });
