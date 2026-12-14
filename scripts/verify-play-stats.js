'use strict';
// Play stats for the admin's Play stats view:
//   - the daily totals (server/play-stats.js), on a test clock: a player counted once a day (Steam or web), a profile
//     made today as a new player whose steps are counted once each (name, tutorial, first match, first finished match),
//     coming back the next day and in the second week, matches by kind and result, quits by minutes played, missions,
//     the tutorial step a player left at and how (a bad step id counted as other, a bad how as menu),
//     languages, at most 300 events a player a day, unknown events refused; a day's player hashes dropped after a week
//     (its languages kept as counts) and a new player's after two weeks, their counts kept; everything kept across a
//     restart, and no player ID in what is saved
//   - against the real relay with bare sockets: it offers play_stats; a game not signed in is ignored; a signed-in
//     player's events reach the totals, at most thirty a minute; only the admin can read them, and they survive a restart
//   - the game's side (js/play-stats.js, in a sandbox): nothing is sent with the switch off, events wait until the game
//     is signed in and follow a session with the language, and a match's kind and result are told right
// Usage: node scripts/verify-play-stats.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert/strict'), crypto = require('crypto'), { fork } = require('child_process');
const { WebSocket } = require('../server/node_modules/ws');
const { createPlayStats, DAY_MS } = require('../server/play-stats');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/play-stats');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
    // ---------- the daily totals
    const dir = fs.mkdtempSync(path.join(OUT, 'unit-'));
    const DAY0 = Date.parse('2026-12-07T10:00:00Z');
    let clock = DAY0;
    const ps = createPlayStats({ dataDir: dir, now: () => clock, log: () => {} });
    await ps.init();
    const A = 'WOD-AAAA-0001', B = 'WOD-BBBB-0002', C = 'WOD-CCCC-0003';
    const newA = { playerId: A, steam: false, createdAt: DAY0 - 3600000 }, oldB = { playerId: B, steam: true, createdAt: DAY0 - 40 * DAY_MS };
    const ev = (who, e, extra) => ps.event({ ...who, e, ...extra });
    assert.equal(ev(newA, 'session', { lang: 'fr' }), true);
    for(const e of ['named', 'named', 'tutorial_start', 'tutorial_skip']) ev(newA, e);
    ev(newA, 'match_start', { mode: 'tutorial' });
    ev(newA, 'match_end', { mode: 'tutorial', result: 'win', minutes: 4 });
    ev(newA, 'match_start', { mode: 'mission', mission: 'marathon-490' });
    ev(newA, 'match_end', { mode: 'mission', mission: 'marathon-490', result: 'win', minutes: 12.3 });
    ev(newA, 'match_start', { mode: 'skirmish' });
    ev(newA, 'match_end', { mode: 'skirmish', result: 'quit', minutes: 2 });
    ev(oldB, 'session', { lang: 'de' });
    ev(oldB, 'match_start', { mode: 'clan_war' });
    ev(oldB, 'match_end', { mode: 'clan_war', result: 'surrender', minutes: 7 });
    ev(oldB, 'match_start', { mode: 'mission', mission: 'Bad Id!' });
    ev(newA, 'tutorial_quit', { step: 'mine', how: 'closed' });
    ev(oldB, 'tutorial_quit', { step: 'mine', how: 'skip' });
    ev(oldB, 'tutorial_quit', { step: 'attack', how: 'lost' });
    ev(newA, 'tutorial_quit', { step: 'Bad Step!', how: 'exploded' });
    assert.equal(ev(oldB, 'hack'), false, 'an unknown event is refused');
    assert.equal(ps.event({ e: 'session' }), false, 'no player, nothing counted');
    let r = ps.report();
    const d0 = r.days[0], f0 = r.funnel[0];
    assert.equal(r.today, '2026-12-07');
    assert.deepEqual([d0.active, d0.newPlayers, d0.steam, d0.web], [2, 1, 1, 1], 'two players, one new, one on Steam ' + JSON.stringify(d0));
    assert.deepEqual([f0.joined, f0.named, f0.tutorialStart, f0.tutorialSkip, f0.tutorialDone, f0.firstMatch, f0.firstFinish, f0.back1], [1, 1, 1, 1, 0, 1, 1, 0],
        'the new player\'s steps, once each (the tutorial match is not their first match) ' + JSON.stringify(f0));
    assert.deepEqual(r.week.modes.mission, { started: 2, win: 1, loss: 0, surrender: 0, quit: 0, minutes: 12 }, 'missions: the one with a bad id counts, without its id');
    assert.deepEqual(r.week.modes.clan_war, { started: 1, win: 0, loss: 0, surrender: 1, quit: 0, minutes: 7 });
    assert.equal(r.week.modes.skirmish.quit, 1);
    assert.deepEqual(r.week.quitAt, { '1-3': 1 }, 'a quit after two minutes');
    assert.deepEqual(r.missions, [{ id: 'marathon-490', started: 1, win: 1, loss: 0, quit: 0 }]);
    assert.deepEqual(r.week.langs, { fr: 1, de: 1 });
    assert.deepEqual([d0.tutorialStart, d0.tutorialSkip, d0.started, d0.finished, d0.quit], [1, 1, 5, 3, 1]);
    assert.deepEqual(r.tutorialLeft, { mine: { skip: 1, menu: 0, closed: 1, lost: 0 }, attack: { skip: 0, menu: 0, closed: 0, lost: 1 }, other: { skip: 0, menu: 1, closed: 0, lost: 0 } },
        'where players left the tutorial ' + JSON.stringify(r.tutorialLeft));
    assert.deepEqual(r.tutorialHows, ['skip', 'menu', 'closed', 'lost']);
    // (a flood from one player stops at 300 events in a day)
    const spam = { playerId: C, steam: false, createdAt: 0 };
    let counted = 0;
    for(let i = 0; i < 400; i++) if(ev(spam, 'match_start', { mode: 'skirmish' })) counted++;
    assert.equal(counted, 300, 'at most 300 events from one player in a day');
    // ---- the next day, the second week, and later
    clock = DAY0 + DAY_MS;
    ev(newA, 'session', { lang: 'fr' }); ev(newA, 'session', { lang: 'fr' });
    r = ps.report();
    assert.equal(r.funnel[1].back1, 1, 'came back the next day (counted on the day they joined)');
    assert.equal(r.days[0].active, 1); assert.equal(r.days[0].newPlayers, 0, 'not new on their second day');
    assert.equal(r.week.players, 3, 'three different players this week');
    clock = DAY0 + 3 * DAY_MS; ev(newA, 'session');
    assert.equal(ps.report().funnel[3].back7, 0, 'day 3 is not the second week');
    clock = DAY0 + 8 * DAY_MS; ev(newA, 'session', { lang: 'es-419' });
    r = ps.report();
    assert.equal(r.funnel[8].back7, 1, 'came back in the second week');
    const st = ps._state();
    assert.ok(st.days['2026-12-07'].seenPruned, 'a week on, the day\'s player hashes are gone');
    assert.deepEqual(st.days['2026-12-07'].seen, {});
    assert.deepEqual(st.days['2026-12-07'].langCounts, { fr: 1, de: 1 }, 'its languages kept as counts');
    assert.equal(Object.keys(st.cohort).length, 1, 'the new player is still followed');
    clock = DAY0 + 15 * DAY_MS; ps.report();
    assert.equal(Object.keys(ps._state().cohort).length, 0, 'two weeks on, the new player is no longer followed');
    assert.equal(ps.report().funnel[15].joined, 1, 'but their counts stay');
    await ps.flush();
    const saved = fs.readFileSync(path.join(dir, 'play-stats.json'), 'utf8');
    for(const id of [A, B, C]) assert.ok(!saved.includes(id), 'no player ID is saved: ' + id);
    const ps2 = createPlayStats({ dataDir: dir, now: () => clock, log: () => {} });
    await ps2.init();
    assert.deepEqual(ps2.report(), ps.report(), 'kept across a restart');

    // ---------- the game's side
    const src = fs.readFileSync(path.join(ROOT, 'js/play-stats.js'), 'utf8');
    const listeners = {}, sent = [];
    const sb = {
        console, setTimeout: (fn) => fn(), Object, String, Number, Math, JSON,
        addEventListener: (n, fn) => { (listeners[n] = listeners[n] || []).push(fn); },
        gameData: { uiSettings: {}, mp: { enabled: false }, mission: null, _selectedMissionEntry: null, _campaignRun: null },
        wodI18n: { lang: 'pt-BR' },
        WodMultiplayer: { api: { registered: false, playStats: true }, sendPlayEvent(e) { if(!this.api.registered) return false; sent.push(e); return true; } },
        wodBattleLedger: () => ({ activeSeconds: 754 }),
    };
    vm.createContext(sb);
    vm.runInContext(src + '\nthis.__api={wodPlayStat,wodPlayStatsMatchKind,wodPlayStatsMatchStart,wodPlayStatsMatchEnd,WodPlayStats,setTutorial:v=>{wodTutorial=v;}};', sb);
    vm.runInContext('var wodTutorial = null;', sb);
    const G = sb.__api, fire = n => (listeners[n] || []).forEach(fn => fn());
    // (objects made in the sandbox have its own Object prototype: compare them as plain data)
    const plain = v => JSON.parse(JSON.stringify(v));
    sb.gameData.uiSettings.shareStats = false;
    G.wodPlayStat('named');
    assert.equal(G.WodPlayStats.queue.length, 0, 'switched off: nothing kept');
    sb.gameData.uiSettings.shareStats = true;
    G.wodPlayStat('named'); G.wodPlayStat('tutorial_start');
    assert.equal(sent.length, 0, 'not signed in yet: the events wait');
    sb.WodMultiplayer.api.registered = true; fire('wod-mp-Registered');
    assert.deepEqual(sent.map(e => e.e), ['session', 'named', 'tutorial_start'], 'a session first, then the waiting events');
    assert.equal(sent[0].lang, 'pt-BR');
    const kind = () => plain(G.wodPlayStatsMatchKind());
    assert.deepEqual(kind(), { mode: 'skirmish' });
    sb.gameData._selectedMissionEntry = { id: 'Marathon 490 BC!' };
    assert.deepEqual(kind(), { mode: 'mission', mission: 'marathon-490-bc' }, 'a mission, its id made safe');
    sb.gameData._selectedMissionEntry = { id: 'custom_cm_x', custom: true };
    assert.deepEqual(kind(), { mode: 'custom' }, 'a custom map is not named');
    sb.gameData._campaignRun = { nodeId: 3 };
    assert.deepEqual(kind(), { mode: 'campaign' });
    vm.runInContext('wodTutorial = { finished: false };', sb);
    assert.deepEqual(kind(), { mode: 'tutorial' });
    sb.gameData.mp.enabled = true;
    assert.deepEqual(kind(), { mode: 'multiplayer' });
    sb.gameData.mp.enabled = false; vm.runInContext('wodTutorial = null;', sb); sb.gameData._campaignRun = null; sb.gameData._selectedMissionEntry = { id: 'hastings-1066' };
    sent.length = 0;
    const match = {};
    G.wodPlayStatsMatchStart(match);
    sb.gameData._selectedMissionEntry = null;
    G.wodPlayStatsMatchEnd(match, 'defeat', 'surrender');
    G.wodPlayStatsMatchEnd(match, 'victory', '');
    G.wodPlayStatsMatchEnd(match, 'defeat', 'quit');
    assert.deepEqual(plain(sent), [{ e: 'match_start', mode: 'mission', mission: 'hastings-1066' },
        { e: 'match_end', mode: 'mission', mission: 'hastings-1066', result: 'surrender', minutes: 12.6 },
        { e: 'match_end', mode: 'mission', mission: 'hastings-1066', result: 'win', minutes: 12.6 },
        { e: 'match_end', mode: 'mission', mission: 'hastings-1066', result: 'quit', minutes: 12.6 }], 'a match keeps the kind it started with ' + JSON.stringify(sent));
    sb.gameData.uiSettings.shareStats = false; sent.length = 0;
    G.wodPlayStat('tutorial_done'); fire('wod-mp-Registered');
    assert.equal(sent.length, 0, 'switched off: not even a session');

    // ---------- the relay
    const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-'));
    const secret = () => crypto.randomBytes(32).toString('hex'), key = s => 'browser:' + crypto.createHash('sha256').update(s).digest('hex');
    const PA = 'WOD-ADMN-0001', PN = 'WOD-NEWP-0002', PO = 'WOD-OLDP-0003';
    const S = { [PA]: secret(), [PN]: secret(), [PO]: secret() };
    const player = (name, at) => ({ profile: { mpDisplayName: name }, createdAt: at, updatedAt: at });
    fs.writeFileSync(path.join(dataDir, 'player-profiles.json'), JSON.stringify({
        profiles: { [PA]: player('Head Admin', 1000), [PN]: player('Fresh Recruit', Date.now()), [PO]: player('Old Hand', 2000) },
        identities: Object.fromEntries(Object.entries(S).map(([pid, s]) => [key(s), pid])),
    }));
    let relay, relayPort, relayLog = '';
    const harness = path.join(OUT, 'relay.cjs');
    fs.writeFileSync(harness, `const fs=require('fs'),rename=fs.renameSync;fs.renameSync=(a,b)=>{for(let i=0;;i++){try{return rename(a,b);}catch(e){if(i>=20||!/EPERM|EBUSY|EACCES/.test(e.code))throw e;const t=Date.now()+25;while(Date.now()<t);}}};require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
    async function startRelay() {
        const probe = http.createServer(); await new Promise(res => probe.listen(0, '127.0.0.1', res)); relayPort = probe.address().port; await new Promise(res => probe.close(res));
        relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_DATA_DIR: dataDir,
            WOD_MIN_CLIENT_BUILD: '', WOD_VERSION_GATE: '', WOD_ADMIN_PLAYER_IDS: PA }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
        relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
        for(let i = 0; i < 100; i++) { try { const res = await fetch('http://127.0.0.1:' + relayPort + '/health'); if(res.ok) { await sleep(300); return; } } catch(_) {} await sleep(50); }
        throw Error('Relay failed: ' + relayLog);
    }
    async function stopRelay() { if(!relay) return; const gone = new Promise(res => relay.once('exit', res)); relay.kill(); await gone; relay = null; }
    const sockets = [];
    async function connect(label) {
        const socket = new WebSocket('ws://127.0.0.1:' + relayPort), messages = [];
        socket.on('message', raw => messages.push(JSON.parse(raw)));
        const wait = async (types, pred = () => true) => { types = [].concat(types); for(let i = 0; i < 400; i++) { const at = messages.findIndex(m => types.includes(m.t) && pred(m)); if(at >= 0) return messages.splice(at, 1)[0]; await sleep(25); } throw Error(label + ': no ' + types + ' in ' + JSON.stringify(messages).slice(0, 400)); };
        const welcome = await wait('welcome');
        const send = m => socket.send(JSON.stringify(m));
        send(H.relayHello());
        const s = { socket, send, wait, messages, label, welcome };
        s.register = async (playerId, displayName) => { send({ t: 'register_player', playerId, deviceSecret: S[playerId], displayName }); return wait(['registered', 'register_failed']); };
        s.play = (e, extra) => send({ t: 'play_event', e, ...extra });
        s.close = () => new Promise(res => { socket.once('close', res); socket.close(); });
        sockets.push(s);
        return s;
    }
    await startRelay();
    try {
        const boss = await connect('admin'), fresh = await connect('new player'), old = await connect('old player'), stranger = await connect('stranger');
        assert.ok(boss.welcome.features.includes('play_stats'), 'the relay offers play stats');
        assert.equal((await boss.register(PA, 'Head Admin')).admin, true);
        assert.equal((await fresh.register(PN, 'Fresh Recruit')).t, 'registered');
        assert.equal((await old.register(PO, 'Old Hand')).t, 'registered');
        stranger.play('session', { lang: 'it' });
        stranger.play('match_start', { mode: 'skirmish' });
        fresh.play('session', { lang: 'de' });
        for(const e of ['named', 'tutorial_start', 'tutorial_done']) fresh.play(e);
        fresh.play('tutorial_quit', { step: 'attack', how: 'menu' });
        fresh.play('match_start', { mode: 'mission', mission: 'marathon-490' });
        fresh.play('match_end', { mode: 'mission', mission: 'marathon-490', result: 'win', minutes: 9 });
        old.play('match_start', { mode: 'multiplayer' });
        for(let i = 0; i < 40; i++) old.play('match_start', { mode: 'skirmish' });
        await sleep(600);
        boss.send({ t: 'admin_play_stats' });
        fresh.send({ t: 'admin_play_stats' });
        assert.deepEqual(await fresh.wait('admin_error'), { t: 'admin_error', msg: 'Not available.' }, 'only the admin sees the play stats');
        const rep = await boss.wait('admin_play_stats');
        const t0 = rep.days[0], fun = rep.funnel[0];
        assert.deepEqual([t0.active, t0.newPlayers, t0.web], [2, 1, 2], 'two players counted (not the stranger, not the admin) ' + JSON.stringify(t0));
        assert.deepEqual([fun.joined, fun.named, fun.tutorialStart, fun.tutorialDone, fun.firstMatch, fun.firstFinish], [1, 1, 1, 1, 1, 1], 'the new player\'s steps ' + JSON.stringify(fun));
        assert.equal(rep.week.modes.mission.win, 1);
        assert.deepEqual(rep.missions.map(m => m.id), ['marathon-490']);
        assert.equal(rep.week.modes.multiplayer.started, 1, 'multiplayer (no clan war)');
        assert.equal(rep.week.modes.skirmish.started, 29, 'thirty events a minute: the flood is cut off ' + JSON.stringify(rep.week.modes.skirmish));
        assert.deepEqual(rep.week.langs, { de: 1 });
        assert.deepEqual(rep.tutorialLeft, { attack: { skip: 0, menu: 1, closed: 0, lost: 0 } }, 'the relay passes on the tutorial step');
        for(const s of sockets.splice(0)) await s.close();
        await sleep(2500);
        await stopRelay(); await startRelay();
        const boss2 = await connect('admin again');
        await boss2.register(PA, 'Head Admin');
        boss2.send({ t: 'admin_play_stats' });
        const rep2 = await boss2.wait('admin_play_stats');
        assert.deepEqual(rep2.days[0], rep.days[0], 'the totals survive a restart');
        const savedRelay = fs.readFileSync(path.join(dataDir, 'play-stats.json'), 'utf8');
        for(const id of [PA, PN, PO]) assert.ok(!savedRelay.includes(id), 'the relay saves no player ID: ' + id);
        for(const s of sockets.splice(0)) await s.close();
        console.log('verify-play-stats: OK (' + rep.days[0].active + ' players and ' + rep.days[0].started + ' matches counted on the relay)');
    } catch(e) {
        console.error(e);
        console.error(relayLog.slice(-2000));
        process.exitCode = 1;
    } finally {
        for(const s of sockets) try { s.socket.terminate(); } catch(_) {}
        await stopRelay();
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
