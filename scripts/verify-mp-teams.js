'use strict';
// node scripts/verify-mp-teams.js [--only A,B] — team games in multiplayer (2026-12-15), over a local relay.
//  A. One player and three AI: the lobby's Game mode switch (Free for all by default, then Teams), each seat's team
//     button and the settings readout. Teams start as you and an AI against two AI, and the host can move a seat to
//     the other team. A lobby with everyone on one team can't start. The balanced preview puts teammates side by side,
//     on an island and on continents. Once launched, the match has the teams as alliances, and when the AI teammate
//     takes the last enemy town the player wins too.
//  B. Two players and two AI: the guest sees the teams but can't change them, and the default is players against AI.
//     The guest's match has the alliances. Two of each resource per player reaches every side. When the host takes
//     the last enemy town, the guest wins too.
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), { fork } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/mp-teams'); fs.mkdirSync(OUT, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-')); let relay, relayPort, relayLog = '';
const server = H.createStaticServer({ rewrite: (p, b) => p === '/index.html' ? H.injectHead(b, "<script>window.WOD_MP_WS_URL='ws://127.0.0.1:" + relayPort + "';</script>") : undefined });
const harness = path.join(OUT, 'relay.cjs'); fs.writeFileSync(harness, `require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
async function startRelay() {
    const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); relayPort = probe.address().port; await new Promise(r => probe.close(r));
    relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
    for(let i = 0; i < 100 && !/listening|ws:\/\/|port/i.test(relayLog); i++) await new Promise(r => setTimeout(r, 100));
}
const only = (() => { const i = process.argv.indexOf('--only'); return i > 0 ? new Set(process.argv[i + 1].split(',')) : null; })();
let browser, url;
const errors = [];
async function client(name) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(ws => window.WOD_MP_WS_URL = ws, 'ws://127.0.0.1:' + relayPort);
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    page.on('console', m => { if(m.type() === 'error' && !/WebSocket|ERR_CONNECTION|Failed to load resource/i.test(m.text())) errors.push(name + ' console: ' + m.text().slice(0, 1500)); });
    await page.goto(url + '/');
    await page.waitForFunction(() => typeof wodProgress === 'object' && WodMultiplayer.api.registered, null, { timeout: 90000 });
    await page.waitForFunction(() => !window._wodBootBusy && !window._wodMenuBootstrapBusy, null, { timeout: 180000, polling: 250 });
    await page.evaluate(name => { wodDismissChangelogPopup(); showPanel('multiplayer'); wodMpWireLobbyUi(); document.getElementById('mpDisplayName').value = name; wodProgress.profile.mpDisplayName = name; void wodMpRegisterWithServer(); }, name);
    await page.waitForFunction(name => wodProgress.profile.mpDisplayName === name && WodMultiplayer.api.registered, name, { timeout: 30000 });
    // (the banners a match shows, with their titles)
    await page.evaluate(() => { window.__notes = []; const sn = showNotification; showNotification = function(msg, tone, opts) { window.__notes.push({ msg, title: (opts && opts.title) || '' }); return sn.apply(this, arguments); }; });
    return { name, context, page };
}
const idle = host => host.page.waitForFunction(() => !wodIsMapPreviewGenerating() && !document.getElementById('mpCfgMapApply').disabled && !document.getElementById('mpBtnGlMap').disabled, null, { timeout: 180000, polling: 100 });
const ready = host => host.page.waitForFunction(() => !wodIsMapPreviewGenerating() && wodMpCommittedIsCurrentForMeta(window.wodMpRoomMeta), null, { timeout: 180000, polling: 300 })
    .catch(async e => {
        // (where the preview stands, printed when it never matches the room's settings)
        console.log('PREVIEW STATE ' + JSON.stringify(await host.page.evaluate(() => { const m = window.wodMpRoomMeta || {}, cm = _wodMpCommittedLobbyMap;
            return { busy: _wodMpLobbyPreviewBusy, queued: _wodMpLobbyPreviewQueued, generating: wodIsMapPreviewGenerating(), want: wodMpLobbyPreviewFingerprint(m), committed: cm && cm.fp,
                matches: cm ? wodMpLobbyMapMatchesMeta(m, cm.data) : null, last: _wodMpLobbyPreviewLastFp, teams: m.seatTeams, teamMode: m.teamMode }; })));
        throw e;
    });
/** Map settings through the host's map dialog (the real Apply path). */
async function applyMap(host, cfg) {
    await idle(host);
    await host.page.evaluate(cfg => {
        document.getElementById('mpBtnGlMap').click();
        document.getElementById('mpCfgMapShape').value = cfg.shape;
        document.getElementById('mpCfgMapSize').value = String(cfg.size);
        document.getElementById('mpCfgMapSize').dispatchEvent(new Event('change'));
        document.getElementById('mpCfgCitiesPerPlayer').value = String(cfg.towns);
        document.getElementById('mpCfgResourcesPerPlayer').value = String(cfg.res || 1);
        document.getElementById('mpCfgMapBalance').checked = true;
        document.getElementById('mpCfgMapApply').click();
    }, cfg);
    await host.page.waitForFunction(cfg => { const m = window.wodMpRoomMeta || {}; return m.mapShape === cfg.shape && +m.mapSize === cfg.size && (m.resourcesPerPlayer || 1) === (cfg.res || 1); }, cfg, { timeout: 20000 });
    await host.page.waitForTimeout(800);
    await ready(host);
}
/** What the lobby shows about teams: the Game mode buttons (* on, ~ can't be clicked), each seat's team button, the
 *  settings readout, and the room's settings. */
const teamsLook = c => c.page.evaluate(() => {
    const m = window.wodMpRoomMeta || {}, box = document.getElementById('mpGlTeamMode');
    return {
        mode: box.hidden ? null : [...box.querySelectorAll('.mp-seg-btn')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '') + (b.disabled ? '~' : '')),
        chips: [...document.querySelectorAll("#mpGlSlots .mp-gl-team")].map(b => b.getAttribute("data-slot") + ":" + b.querySelector(".mp-gl-team-full").textContent + (b.disabled ? '~' : '')),
        readout: (document.getElementById('mpGlSettingsReadout') || {}).textContent || '',
        teamMode: !!m.teamMode, seatTeams: m.teamMode ? m.seatTeams : null,
    };
});
/** Each side's towns in the host's lobby preview (or the live map in a match): the centre of its towns, and whether each
 *  seat's teammate is its nearest neighbour (no rival nearer; on a four-seat island two rivals are as near as the
 *  teammate, the one across the map is not). */
const placement = (c, pairs) => c.page.evaluate(pairs => {
    const cm = gameState !== 'PLAYING' ? _wodMpCommittedLobbyMap : null, back = cm ? wodMpSnapshotLobbyGenBackup() : null;
    try {
        if(cm) wodMpApplyDeepMapSnapshot(cm.data);
        const by = {};
        for(const t of gameData.cities) if(t.owner > 0) (by[t.owner] = by[t.owner] || []).push(t);
        const cen = {};
        for(const o of Object.keys(by)) cen[o] = { x: by[o].reduce((s, t) => s + t.x, 0) / by[o].length, y: by[o].reduce((s, t) => s + t.y, 0) / by[o].length };
        const mateOf = {};
        for(const [a, b] of pairs) { mateOf[a] = b; mateOf[b] = a; }
        const out = {};
        for(const o of Object.keys(cen)) {
            const d = k => Math.round(Math.hypot(cen[o].x - cen[k].x, cen[o].y - cen[k].y));
            const mate = mateOf[o], rivals = Object.keys(cen).filter(k => k !== o && +k !== mate).map(d);
            // (the landmass of the side's first town: on continents teammates share one, js/mapgen-sym.js)
            const land = k => wodLandmassOf(wodHexAt(by[k][0].q, by[k][0].r));
            out[o] = { mate: mate ? d(String(mate)) : null, nearestRival: Math.min(...rivals), farthestRival: Math.max(...rivals), mateSameLand: mate ? land(o) === land(String(mate)) : null,
                rivalsSameLand: Object.keys(cen).filter(k => k !== o && +k !== mate && land(k) === land(o)).length };
        }
        return { shape: gameData.mapShape, out };
    } finally {
        if(back) wodMpRestoreLobbyGenBackup(back);
    }
}, pairs);
function checkSideBySide(p, tag) {
    for(const [o, v] of Object.entries(p.out)) {
        if(v.mate == null) continue;
        // (on continents a rival across a narrow strait can be nearer as the crow flies: there, teammates share the continent)
        if(p.shape === 'continents') assert(v.mateSameLand, tag + ': seat ' + o + "'s teammate shares its continent " + JSON.stringify(p.out));
        else assert(v.mate <= v.nearestRival * 1.05 + 1, tag + ': seat ' + o + "'s teammate starts next to it (" + p.shape + ') ' + JSON.stringify(p.out));
    }
}
const playing = c => c.page.evaluate(() => ({ playing: gameState === 'PLAYING' && !!gameData.mp?.enabled && wodMpMatchCanPlay(), loading: !!gameData._mpLoadingMatch }));
async function launch(host, guests) {
    await idle(host);
    await host.page.evaluate(() => document.getElementById('mpBtnGlLaunch').click());
    for(let i = 0; i < 60; i++) {
        await host.page.waitForTimeout(2000);
        const s = await Promise.all([host, ...guests].map(playing));
        if(s.every(x => x.playing && !x.loading)) return s;
    }
    return null;
}
const matchTeams = c => c.page.evaluate(() => ({
    alliances: gameData.alliances, allies12: wodAreAllies(1, 2), allies13: wodAreAllies(1, 3), allies34: wodAreAllies(3, 4), allies24: wodAreAllies(2, 4),
    hostile12: wodIsHostileOwner(1, 2), hostile13: wodIsHostileOwner(1, 3),
    sites: (() => { const o = {}; for(const s of gameData.resourceSites || []) { o[s.home] = o[s.home] || { ore: 0, wood: 0, grain: 0 }; o[s.home][s.kind]++; } return o; })(),
}));
/** The host gives every town of the losing seats to `to` and removes their troops: the next end check calls the match. */
const conquer = (host, losers, to) => host.page.evaluate(([losers, to]) => {
    for(const t of gameData.cities) if(losers.includes(t.owner)) { const h = gameData.hexes[t.q + ',' + t.r]; t.owner = to; if(h) h.owner = to; }
    for(const u of gameData.entities) if(losers.includes(u.owner)) u.hp = 0;
    setGameSpeed(1, true);
}, [losers, to]);
/** The match's "Team game" banner, and the Players page's label on each faction. */
const teamNote = c => c.page.waitForFunction(() => (window.__notes || []).find(n => n.title === 'Team game'), null, { timeout: 30000 }).then(h => h.jsonValue());
const statLabels = c => c.page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = wodRenderFactionStats(); return [...d.querySelectorAll('.battle-faction')].map(a => a.getAttribute('data-stats-owner') + ':' + a.querySelector('header span').textContent); });
const endState = c => c.page.evaluate(() => ({ ended: !!gameData._campaignEnded, title: document.getElementById('campaignSummaryTitle')?.textContent || '', outcome: gameData._lifetimeMatch?.outcome || '' }));
const shot = (c, name) => c.page.screenshot({ path: path.join(OUT, name) }).catch(() => {});
const results = {};

async function scenarioA() {
    const host = await client('Team Host A');
    try {
        await host.page.evaluate(async () => { await WodMultiplayer.createLobby({ name: 'Teams A', meta: wodMpBuildInitialHostMeta() }); });
        await host.page.evaluate(() => { const built = wodMpBuildLobbyMetaFromSetup(); Object.assign(window.wodMpRoomMeta, built); window.wodMpRoomMeta.seatTypes = ['human', 'bot', 'bot', 'bot']; WodMultiplayer.sendLobbyMeta(window.wodMpRoomMeta); wodMpRenderGameLobbyScreen(); });
        await host.page.waitForTimeout(800);
        await applyMap(host, { shape: 'island', size: 60, towns: 2 });
        const r = results.A = {};
        r.start = await teamsLook(host);
        assert.deepEqual(r.start.mode, ['Free for all*', 'Teams'], 'a new lobby plays free for all ' + JSON.stringify(r.start));
        assert.deepEqual(r.start.chips, [], 'no team buttons in a free for all');
        assert.match(r.start.readout, /Game mode\s*Free for all/, 'the readout names the mode');

        // Teams: you and an AI against two AI
        await idle(host);
        await host.page.evaluate(() => document.querySelector('#mpGlTeamMode .mp-seg-btn[data-teams="1"]').click());
        await host.page.waitForTimeout(500); await ready(host);
        r.teams = await teamsLook(host);
        assert.deepEqual(r.teams.mode, ['Free for all', 'Teams*'], 'Teams is on');
        assert.deepEqual(r.teams.seatTeams, { 1: 1, 2: 1, 3: 2, 4: 2 }, 'teams start as you and an AI against two AI');
        assert.deepEqual(r.teams.chips, ['1:Team 1', '2:Team 1', '3:Team 2', '4:Team 2'], 'each seat shows its team');
        assert.match(r.teams.readout, /Teams · 2 v 2/, 'the readout says 2 v 2: ' + r.teams.readout);
        r.island12 = await placement(host, [[1, 2], [3, 4]]);
        checkSideBySide(r.island12, 'A island, teams 1+2 / 3+4');
        await host.page.evaluate(() => document.getElementById('mpGlTabSettings').click());
        await shot(host, 'lobby-teams.png');

        // the host moves seat 2, then seat 3: 1 v 3, then you and seat 3 against seats 2 and 4
        await idle(host);
        await host.page.evaluate(() => document.querySelector('#mpGlSlots .mp-gl-team[data-slot="2"]').click());
        await host.page.waitForTimeout(500); await ready(host);
        r.oneVsThree = await teamsLook(host);
        assert.deepEqual(r.oneVsThree.seatTeams, { 1: 1, 2: 2, 3: 2, 4: 2 }, 'seat 2 moved to team 2');
        assert.match(r.oneVsThree.readout, /Teams · 1 v 3/, 'the readout says 1 v 3');
        await idle(host);
        await host.page.evaluate(() => document.querySelector('#mpGlSlots .mp-gl-team[data-slot="3"]').click());
        await host.page.waitForTimeout(500); await ready(host);
        r.swapped = await teamsLook(host);
        assert.deepEqual(r.swapped.seatTeams, { 1: 1, 2: 2, 3: 1, 4: 2 }, 'seat 3 moved to team 1');
        assert.deepEqual(r.swapped.chips, ['1:Team 1', '2:Team 2', '3:Team 1', '4:Team 2']);
        r.island13 = await placement(host, [[1, 3], [2, 4]]);
        checkSideBySide(r.island13, 'A island, teams 1+3 / 2+4');

        // everyone on one team can't start
        r.oneTeam = await host.page.evaluate(() => {
            const m = JSON.parse(JSON.stringify(window.wodMpRoomMeta)); m.seatTeams = { 1: 1, 2: 1, 3: 1, 4: 1 };
            let note = ''; const sn = showNotification; showNotification = t => { note = t; };
            try { return { ok: wodMpValidateLaunchReady(m), note }; } finally { showNotification = sn; }
        });
        assert.equal(r.oneTeam.ok, false, 'a team game with one team does not start');
        assert.match(r.oneTeam.note, /each team/, 'and says why: ' + r.oneTeam.note);

        // continents: teammates share a continent
        await applyMap(host, { shape: 'continents', size: 60, towns: 2 });
        r.afterMap = await teamsLook(host);
        assert.deepEqual(r.afterMap.seatTeams, { 1: 1, 2: 2, 3: 1, 4: 2 }, 'a map change keeps the teams');
        r.continents = await placement(host, [[1, 3], [2, 4]]);
        checkSideBySide(r.continents, 'A continents, teams 1+3 / 2+4');

        // the match: the teams are alliances, and the AI teammate's conquest wins it for the player too
        const st = await launch(host, []);
        assert(st, 'A: the match starts');
        r.match = await matchTeams(host);
        assert.deepEqual(r.match.alliances, [[1, 3], [2, 4]], 'the teams are the match alliances');
        assert(r.match.allies13 && r.match.allies24 && !r.match.allies12 && r.match.hostile12 && !r.match.hostile13, 'teammates are allies, rivals hostile ' + JSON.stringify(r.match));
        r.live = await placement(host, [[1, 3], [2, 4]]);
        checkSideBySide(r.live, 'A launched');
        r.note = await teamNote(host);
        assert.equal(r.note.msg, 'Your teammate is AI seat 3.', 'the match opens with who is on your team');
        r.labels = await statLabels(host);
        assert.deepEqual(r.labels.slice(0, 2), ['1:Your faction', '3:Your teammate'], 'the Players page lists you, then your teammate ' + JSON.stringify(r.labels));
        await host.page.waitForTimeout(3000);
        await conquer(host, [2, 4], 3);
        await host.page.waitForFunction(() => gameData._campaignEnded, null, { timeout: 30000 });
        await host.page.waitForTimeout(800);
        r.end = await endState(host);
        await shot(host, 'win-a.png');
        assert(/victory/i.test(r.end.title) && r.end.outcome === 'victory', 'the AI teammate took the last enemy town: the player wins too ' + JSON.stringify(r.end));
        console.log('A: ' + JSON.stringify({ island12: r.island12.out, island13: r.island13.out, continents: r.continents.out, end: r.end }));
    } finally {
        await host.context.close();
    }
}

async function scenarioB() {
    const host = await client('Team Host B'), guest = await client('Team Guest B');
    try {
        await host.page.evaluate(async () => { await WodMultiplayer.createLobby({ name: 'Teams B', meta: wodMpBuildInitialHostMeta() }); });
        const code = await host.page.evaluate(() => WodMultiplayer.api.code);
        await guest.page.evaluate(code => WodMultiplayer.joinLobby(code, { playerId: wodEnsurePlayerId() }), code);
        await host.page.waitForFunction(() => (window.wodMpRoomMeta?.occupiedSlots || []).length === 2, null, { timeout: 20000 });
        await host.page.evaluate(() => { for(const p of ['setup', 'mpCfg']) { document.getElementById(p + 'Manpower').value = '10000'; document.getElementById(p + 'Bricks').value = '1200'; } wodSyncStartSliders(); });
        await host.page.evaluate(() => { const built = wodMpBuildLobbyMetaFromSetup(); Object.assign(window.wodMpRoomMeta, built); window.wodMpRoomMeta.seatTypes = ['human', 'human', 'bot', 'bot']; WodMultiplayer.sendLobbyMeta(window.wodMpRoomMeta); wodMpRenderGameLobbyScreen(); });
        await host.page.waitForTimeout(800);
        await applyMap(host, { shape: 'island', size: 60, towns: 2, res: 2 });
        await idle(host);
        await host.page.evaluate(() => document.querySelector('#mpGlTeamMode .mp-seg-btn[data-teams="1"]').click());
        await host.page.waitForTimeout(500); await ready(host);
        const r = results.B = {};
        r.host = await teamsLook(host);
        assert.deepEqual(r.host.seatTeams, { 1: 1, 2: 1, 3: 2, 4: 2 }, 'two players and two AI: players against AI');
        // the guest sees the teams, read only
        await guest.page.waitForFunction(() => window.wodMpRoomMeta && window.wodMpRoomMeta.teamMode === true && document.querySelectorAll('#mpGlSlots .mp-gl-team').length === 4, null, { timeout: 20000 });
        r.guest = await teamsLook(guest);
        assert.deepEqual(r.guest.mode, ['Free for all~', 'Teams*~'], 'the guest sees Teams on and cannot change it ' + JSON.stringify(r.guest));
        assert.deepEqual(r.guest.chips, ['1:Team 1~', '2:Team 1~', '3:Team 2~', '4:Team 2~'], "the guest sees each seat's team and cannot move it");
        assert.match(r.guest.readout, /Teams · 2 v 2/);
        r.guestRes = await guest.page.evaluate(() => ({ meta: window.wodMpRoomMeta.resourcesPerPlayer, readout: document.getElementById('mpGlSettingsReadout').textContent.match(/Resources per player\s*([^A-Z]*of each)/)?.[1] || '' }));
        assert.equal(r.guestRes.meta, 2, 'the guest is told two of each');
        // the guest's preview shows every side's deposits, with their key
        await guest.page.waitForFunction(() => (gameData.resourceSites || []).length === 24, null, { timeout: 30000 }).catch(() => {});
        r.guestPreview = await guest.page.evaluate(() => ({ sites: (gameData.resourceSites || []).length, key: !document.getElementById('mpLobbyMapPreviewKey').hidden }));
        assert.deepEqual(r.guestPreview, { sites: 24, key: true }, "the guest's preview shows four sides' two of each, and the key " + JSON.stringify(r.guestPreview));
        await guest.page.evaluate(() => document.getElementById('mpGlTabSettings').click());
        await shot(guest, 'lobby-guest.png');
        // (a guest's click does nothing)
        await guest.page.evaluate(() => { const b = document.querySelector('#mpGlSlots .mp-gl-team[data-slot="2"]'); b.disabled = false; b.click(); });
        await guest.page.waitForTimeout(800);
        assert.deepEqual((await teamsLook(host)).seatTeams, { 1: 1, 2: 1, 3: 2, 4: 2 }, "a guest can't move a seat");

        const st = await launch(host, [guest]);
        assert(st, 'B: the match starts for both');
        r.hostMatch = await matchTeams(host); r.guestMatch = await matchTeams(guest);
        for(const [who, m] of [['host', r.hostMatch], ['guest', r.guestMatch]]) {
            assert.deepEqual(m.alliances, [[1, 2], [3, 4]], who + ': the teams are the match alliances');
            assert(m.allies12 && m.allies34 && !m.allies13 && !m.hostile12 && m.hostile13, who + ': teammates are allies ' + JSON.stringify(m));
            assert.equal(Object.keys(m.sites).length, 4, who + ': every side has deposits');
            for(const [o, k] of Object.entries(m.sites)) assert.deepEqual(k, { ore: 2, wood: 2, grain: 2 }, who + ': seat ' + o + ' has two of each ' + JSON.stringify(m.sites));
        }
        // every seat starts with the lobby's manpower and bricks (held plus already spent; a guest's spending is not in the host's ledger)
        r.start = await host.page.evaluate(() => { const by = wodBattleLedger().byOwner || {}; return {
            meta: [+window.wodMpRoomMeta.manpower, +window.wodMpRoomMeta.bricks],
            manpower: [1, 3, 4].map(o => Math.round((o === 1 ? gameData.manpower : gameData.aiManpowerByOwner[o]) + ((by[o] || {}).manpowerCommitted || 0))),
            bricks: [1, 2, 3, 4].map(o => Math.round(wodPlayerLumber(o) + ((by[o] || {}).lumberSpent || 0))) }; });
        r.start.guestManpower = await guest.page.evaluate(() => Math.round(gameData.manpower));
        assert.deepEqual(r.start.meta, [10000, 1200], 'the lobby asked for 10,000 manpower and 1,200 bricks');
        assert(r.start.manpower.concat(r.start.guestManpower).every(v => v >= 10000 && v <= 10600), 'every seat starts with 10,000 manpower ' + JSON.stringify(r.start));
        assert(r.start.bricks.every(v => v >= 1200 && v <= 1260), 'every seat starts with 1,200 bricks ' + JSON.stringify(r.start));
        r.live = await placement(host, [[1, 2], [3, 4]]);
        checkSideBySide(r.live, 'B launched');
        r.notes = { host: await teamNote(host), guest: await teamNote(guest) };
        assert.equal(r.notes.host.msg, 'Your teammate is Team Guest B.', 'the host is told its teammate');
        assert.equal(r.notes.guest.msg, 'Your teammate is Team Host B.', 'the guest is told its teammate');
        r.guestLabels = await statLabels(guest);
        assert.deepEqual(r.guestLabels.slice(0, 2), ['2:Your faction', '1:Your teammate'], "the guest's Players page lists its teammate second " + JSON.stringify(r.guestLabels));
        await host.page.waitForTimeout(3000);
        // the host takes every AI town: the guest wins too
        await conquer(host, [3, 4], 1);
        await Promise.all([host, guest].map(c => c.page.waitForFunction(() => gameData._campaignEnded, null, { timeout: 30000 })));
        await host.page.waitForTimeout(800);
        r.end = { host: await endState(host), guest: await endState(guest) };
        await shot(guest, 'win-b-guest.png');
        assert(/victory/i.test(r.end.host.title) && r.end.host.outcome === 'victory', 'the host wins ' + JSON.stringify(r.end));
        assert(/victory/i.test(r.end.guest.title) && r.end.guest.outcome === 'victory', "the host's conquest is the guest's win too " + JSON.stringify(r.end));
        console.log('B: ' + JSON.stringify({ live: r.live.out, sites: r.guestMatch.sites, end: r.end }));
    } finally {
        await host.context.close(); await guest.context.close();
    }
}

/** A lobby made with the Create button starts on a medium map, 2 cities, 1 of each and $10,000, whatever the skirmish
 *  setup last showed; the Match rules slider sets every seat's money. */
async function scenarioC() {
    const host = await client('Team Host C');
    try {
        await host.page.evaluate(() => {
            for(const [id, v] of [['setupMapSize', '80'], ['setupCitiesPerPlayer', '4'], ['setupResourcesPerPlayer', '3'], ['setupMoney', '40000']]) document.getElementById(id).value = v;
            document.getElementById('mpHostName').value = 'Defaults C';
            document.getElementById('mpBtnHostCreate').click();
        });
        await host.page.waitForFunction(() => WodMultiplayer.api.code && WodMultiplayer.api.isHost && window.wodMpRoomMeta && window.wodMpRoomMeta.lobbyMapSeed, null, { timeout: 30000 });
        await host.page.waitForTimeout(500);
        const r = results.C = {};
        r.meta = await host.page.evaluate(() => { const m = window.wodMpRoomMeta; return { size: +m.mapSize, towns: +m.citiesPerPlayer, res: +m.resourcesPerPlayer, money: +m.money, manpower: +m.manpower, bricks: +m.bricks }; });
        assert.deepEqual(r.meta, { size: 60, towns: 2, res: 1, money: 10000, manpower: 5000, bricks: 600 }, 'a new lobby starts at the defaults ' + JSON.stringify(r.meta));
        await idle(host);
        r.rules = await host.page.evaluate(() => { document.getElementById('mpBtnGlRules').click(); return { step: document.getElementById('mpCfgMoneySlider').value, shown: document.getElementById('mpCfgMoneyValue').textContent }; });
        assert.deepEqual(r.rules, { step: '3', shown: '$10,000' }, 'the Match rules slider is on its middle step');
        await host.page.evaluate(() => {
            for(const [id, v] of [['mpCfgMoneySlider', '1'], ['mpCfgManpowerSlider', '5'], ['mpCfgBricksSlider', '1']]) { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); }
            document.getElementById('mpCfgRulesApply').click();
        });
        await host.page.waitForFunction(() => +window.wodMpRoomMeta.money === 2500, null, { timeout: 20000 });
        r.after = await host.page.evaluate(() => { const t = document.getElementById('mpGlSettingsReadout').textContent; const m = window.wodMpRoomMeta;
            return { money: t.match(/Starting money\s*(\$[\d,]+)/)?.[1] || '', manpower: t.match(/Starting manpower\s*([\d,]+)/)?.[1] || '', bricks: t.match(/Starting bricks\s*([\d,]+)/)?.[1] || '', meta: [+m.money, +m.manpower, +m.bricks] }; });
        assert.deepEqual(r.after, { money: '$2,500', manpower: '20,000', bricks: '300', meta: [2500, 20000, 300] }, 'the sliders set every seat\'s money, manpower and bricks ' + JSON.stringify(r.after));
        console.log('C: ' + JSON.stringify(r));
    } finally {
        await host.context.close();
    }
}

(async () => {
    await startRelay(); await new Promise(r => server.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + server.address().port; browser = await H.launchBrowser();
    let failed = null;
    try {
        if(!only || only.has('A')) await scenarioA();
        if(!only || only.has('B')) await scenarioB();
        if(!only || only.has('C')) await scenarioC();
        assert.deepEqual(errors, [], 'no page errors');
    } catch(e) { failed = e; }
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ results, errors }, null, 2));
    await browser.close(); relay.kill(); server.close();
    if(failed) { console.log('FAILED', failed.stack); console.log('errors ' + JSON.stringify(errors).slice(0, 2000)); console.log(relayLog.slice(-1500)); process.exit(1); }
    console.log('verify-mp-teams: OK');
    process.exit(0);
})().catch(e => { console.log('CRASH', e.stack); process.exit(1); });
