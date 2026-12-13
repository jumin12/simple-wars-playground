'use strict';
// The relay's admin tools (server/admin.js), against the real relay with bare sockets standing in for players. Its data
// folder starts with seven players (one never picked a name) and two clans, and WOD_ADMIN_PLAYER_IDS names one player:
//   - only that player is told they are an admin (registered.admin); anybody else's admin_ request is refused, unregistered
//     or not, and learns nothing
//   - the admin finds players by name, ID or part of an ID and clans by name or ID, and opens a clan's member list; an
//     empty search lists every player, one who never picked a name too, with the total, a page at a time
//   - renaming a clan to a name another clan holds is refused; a free name is taken, and its online members are told
//   - renaming a player to a taken name is refused; a free name is taken, the player's game is told at once and the
//     rankings show it; when their game connects again still holding the old name it gets the new one, while a name
//     they pick themselves is theirs
//   - making a member the leader, removing a member (told, and out of the clan) and disbanding a clan (members told)
//   - each player's gold and time played (the relay counts it while their game is online), and sorting by them
//   - the daily quests' last days: yesterday's whole board and who won its gold (paid or not), an earlier day with what is
//     left of it, today so far; once today has a score, yesterday stays as it was saved, after a restart too
//   - every change is in the admin log; after the relay restarts the changes, the admin and the renamed player's
//     protection against their old name are all still there
// Usage: node scripts/verify-admin-tools.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), crypto = require('crypto'), { fork } = require('child_process');
const { WebSocket } = require('../server/node_modules/ws');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/admin-tools');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-'));
const secret = () => crypto.randomBytes(32).toString('hex'), key = s => 'browser:' + crypto.createHash('sha256').update(s).digest('hex');
const PA = 'WOD-ADMN-0001', PB = 'WOD-BBBB-0002', PC = 'WOD-CCCC-0003', PD = 'WOD-DDDD-0004', PE = 'WOD-EEEE-0005', PF = 'WOD-FFFF-0006', PG = 'WOD-GGGG-0007';
const S = { [PA]: secret(), [PB]: secret(), [PC]: secret(), [PD]: secret(), [PE]: secret(), [PG]: secret() };
const DAY = 86400000, utc = ms => new Date(ms).toISOString().slice(0, 10), TODAY = utc(Date.now()), YESTERDAY = utc(Date.now() - DAY), EARLIER = utc(Date.now() - 3 * DAY);
const player = (name, games, at) => ({ profile: { mpDisplayName: name }, multiplayer: { gamesPlayed: games, wins: 1, losses: games - 1 }, createdAt: at, updatedAt: at });
fs.writeFileSync(path.join(dataDir, 'player-profiles.json'), JSON.stringify({
    profiles: { [PA]: player('Head Admin', 3, 1000), [PB]: { ...player('Rude Name', 2, 2000), profile: { mpDisplayName: 'Rude Name', gold: 98765 }, playMs: 3 * 3600000, playSince: 1000, dailyQuest: { day: YESTERDAY, quests: { q1_kills: 1500, q2_win: 900 }, at: 10 } }, [PC]: { ...player('Clan Founder', 4, 3000), playMs: 600000, playSince: 1000, dailyQuest: { day: YESTERDAY, quests: { q1_build: 2000 }, at: 5 } }, [PD]: { ...player('Member Dee', 2, 4000), dailyQuest: { day: EARLIER, quests: { q3_hold: 700 }, at: 1 } }, [PE]: { ...player('Other Leader', 1, 5000), questPrizes: [{ day: EARLIER, gold: 100, paid: true, at: 2 }] }, [PG]: player('Clock Watcher', 0, 7000), [PF]: { profile: {}, createdAt: 6000, updatedAt: 6000 } },
    identities: Object.fromEntries(Object.entries(S).map(([pid, s]) => [key(s), pid])),
}));
// (seen just now: a leader unseen for sixty days hands the clan on when the relay starts)
const member = (playerId, at) => ({ playerId, joinedAt: at, lastSeenAt: Date.now() });
fs.writeFileSync(path.join(dataDir, 'clans.json'), JSON.stringify({ clans: [
    { id: 'C1', name: 'Spare Dev Clan', emblem: 'p:swords', visibility: 'public', description: 'the duplicate', code: 'CLAN-C1', leaderId: PC, createdAt: 1000, members: [member(PC, 1000), member(PD, 1500)] },
    { id: 'C2', name: 'Another Clan', emblem: 'p:wolf', visibility: 'private', description: '', code: 'CLAN-C2', leaderId: PE, createdAt: 2000, members: [member(PE, 2000)] },
] }));

let relay, relayPort, relayLog = '';
const harness = path.join(OUT, 'relay.cjs');
fs.writeFileSync(harness, `const fs=require('fs'),rename=fs.renameSync;fs.renameSync=(a,b)=>{for(let i=0;;i++){try{return rename(a,b);}catch(e){if(i>=20||!/EPERM|EBUSY|EACCES/.test(e.code))throw e;const t=Date.now()+25;while(Date.now()<t);}}};require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
async function startRelay() {
    const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); relayPort = probe.address().port; await new Promise(r => probe.close(r));
    // (written loosely on purpose: lower case, spaces, a stray comma, and a malformed ID that must not count)
    relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_DATA_DIR: dataDir, WOD_MIN_CLIENT_BUILD: '', WOD_VERSION_GATE: '',
        WOD_ADMIN_PLAYER_IDS: ' ' + PA.toLowerCase() + ' , not-an-id,' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
    for(let i = 0; i < 100; i++) { try { const r = await fetch('http://127.0.0.1:' + relayPort + '/health'); if(r.ok) { await sleep(300); return; } } catch(_) {} await sleep(50); }
    throw Error('Relay failed: ' + relayLog);
}
async function stopRelay() { if(!relay) return; const gone = new Promise(r => relay.once('exit', r)); relay.kill(); await gone; relay = null; }
const sockets = [];
async function connect(label) {
    const socket = new WebSocket('ws://127.0.0.1:' + relayPort), messages = [];
    socket.on('message', raw => messages.push(JSON.parse(raw)));
    const wait = async (types, pred = () => true) => { types = [].concat(types); for(let i = 0; i < 400; i++) { const at = messages.findIndex(m => types.includes(m.t) && pred(m)); if(at >= 0) return messages.splice(at, 1)[0]; await sleep(25); } throw Error(label + ': missing ' + types + ': ' + JSON.stringify(messages).slice(-600)); };
    await wait('welcome');
    const send = m => socket.send(JSON.stringify(m));
    send(H.relayHello());
    const s = { socket, send, wait, messages, label };
    s.register = async (playerId, displayName) => { messages.length = 0; send({ t: 'register_player', playerId, deviceSecret: S[playerId], displayName }); return wait(['registered', 'register_failed']); };
    s.admin = async msg => { send(msg); return wait(['admin_players', 'admin_clans', 'admin_clan', 'admin_log', 'admin_quests', 'admin_done', 'admin_error']); };
    s.close = () => new Promise(r => { socket.once('close', r); socket.close(); });
    sockets.push(s);
    return s;
}
const clanInfo = (s, pred) => s.wait('clan_info', pred);

(async () => {
    await startRelay();
    try {
        const boss = await connect('admin'), rude = await connect('rude'), founder = await connect('founder'), dee = await connect('dee'), other = await connect('other'), stranger = await connect('stranger');
        // ---- who is an admin
        const bossReg = await boss.register(PA, 'Head Admin');
        assert.equal(bossReg.t, 'registered'); assert.equal(bossReg.admin, true, 'the admin is told they are one');
        const rudeReg = await rude.register(PB, 'Rude Name');
        assert.equal(rudeReg.t, 'registered'); assert.ok(!('admin' in rudeReg), 'nobody else is told anything about admins');
        for(const [s, pid, name] of [[founder, PC, 'Clan Founder'], [dee, PD, 'Member Dee'], [other, PE, 'Other Leader']]) assert.equal((await s.register(pid, name)).t, 'registered');
        for(const t of ['admin_players', 'admin_clans', 'admin_clan', 'admin_log', 'admin_quests', 'admin_rename_player', 'admin_rename_clan', 'admin_kick', 'admin_set_leader', 'admin_disband']) {
            const r = await rude.admin({ t, clanId: 'C1', playerId: PA, name: 'Hacked', query: '' });
            assert.deepEqual(r, { t: 'admin_error', msg: 'Not available.' }, 'a player who is not an admin is refused ' + t + ' and learns nothing');
        }
        assert.deepEqual(await stranger.admin({ t: 'admin_clans', query: '' }), { t: 'admin_error', msg: 'Not available.' }, 'so is a game that has not registered');

        // ---- finding players and clans
        let r = await boss.admin({ t: 'admin_players', query: 'rude' });
        assert.deepEqual(r.players.map(p => p.playerId), [PB], 'players by part of their name');
        assert.ok(r.players[0].online && r.players[0].name === 'Rude Name' && r.players[0].gamesPlayed === 2 && !r.players[0].clan);
        r = await boss.admin({ t: 'admin_players', query: PC.toLowerCase() });
        assert.deepEqual(r.players.map(p => [p.playerId, p.clan && p.clan.id]), [[PC, 'C1']], 'a player by ID, with their clan');
        r = await boss.admin({ t: 'admin_players', query: '' });
        assert.equal(r.players.length, 7, 'everyone, with an empty search');
        assert.equal(r.total, 7, 'with how many there are');
        assert.ok(r.players.some(p => p.playerId === PF && p.name === ''), 'a player who never picked a name is listed too');
        r = await boss.admin({ t: 'admin_players', query: '', limit: 2 });
        assert.deepEqual([r.players.length, r.total], [2, 7], 'a page at a time, with the total');
        assert.deepEqual((await boss.admin({ t: 'admin_players', query: 'cccc-00' })).players.map(p => p.playerId), [PC], 'a player by part of their ID');
        r = await boss.admin({ t: 'admin_clans', query: '', limit: 1 });
        assert.deepEqual([r.clans.length, r.total], [1, 2], 'clans a page at a time, with the total');

        // ---- gold and time played
        r = await boss.admin({ t: 'admin_players', query: 'rude' });
        assert.ok(r.players[0].gold === 98765 && r.players[0].playMs === 3 * 3600000 && r.players[0].playSince === 1000 && !r.players[0].steamWallet, 'a player\'s gold and time played: ' + JSON.stringify(r.players[0]));
        assert.deepEqual((await boss.admin({ t: 'admin_players', query: '', sort: 'gold', limit: 1 })).players.map(p => p.playerId), [PB], 'the most gold first');
        assert.deepEqual((await boss.admin({ t: 'admin_players', query: '', sort: 'hours', limit: 2 })).players.map(p => p.playerId), [PB, PC], 'the most time played first');
        const clock = await connect('clock');
        assert.equal((await clock.register(PG, 'Clock Watcher')).t, 'registered');
        await sleep(1500); await clock.close(); await sleep(300);
        const played = (await boss.admin({ t: 'admin_players', query: PG })).players[0];
        assert.ok(played.playMs >= 1400 && played.playMs < 10000 && played.playSince > 0, 'the time a game was online is counted when it leaves: ' + JSON.stringify(played));

        // ---- the daily quests
        const dayOf = (q, d) => q.days.find(x => x.day === d);
        let q = await boss.admin({ t: 'admin_quests' });
        assert.deepEqual(q.days.map(x => x.day).slice(0, 2), [TODAY, YESTERDAY], 'today first, then the days before');
        assert.equal(q.days.length, 8, 'today and the seven days before');
        let y = dayOf(q, YESTERDAY);
        assert.deepEqual(y.rows.map(x => [x.playerId, x.total, x.quests.length]), [[PB, 2400, 2], [PC, 2000, 1]], 'yesterday\'s whole board: ' + JSON.stringify(y));
        assert.ok(y.players === 2 && y.winner && y.winner.playerId === PB && y.winner.gold === 100 && !y.winner.paid && y.winner.name === 'Rude Name', 'yesterday\'s winner, not paid yet: ' + JSON.stringify(y.winner));
        const early = dayOf(q, EARLIER);
        assert.ok(early.source === 'partial' && early.rows.length === 1 && early.rows[0].playerId === PD && early.winner.playerId === PE && early.winner.paid, 'an earlier day: what is left of it, and its paid winner: ' + JSON.stringify(early));
        assert.ok(dayOf(q, TODAY).today && dayOf(q, TODAY).rows.length === 0 && !dayOf(q, TODAY).winner, 'nobody has scored today yet');
        dee.messages.length = 0; dee.send({ t: 'quest_score', day: TODAY, questId: 'q1_kills', score: 1200 }); await dee.wait('quest_board');
        q = await boss.admin({ t: 'admin_quests' });
        assert.deepEqual(dayOf(q, TODAY).rows.map(x => [x.playerId, x.total]), [[PD, 1200]], 'today so far');
        y = dayOf(q, YESTERDAY);
        assert.ok(y.source === 'saved' && y.rows.length === 2 && y.rows[0].playerId === PB && y.winner.playerId === PB, 'yesterday stays as it was saved: ' + JSON.stringify(y));
        r = await boss.admin({ t: 'admin_clans', query: 'dev' });
        assert.deepEqual(r.clans.map(c => [c.id, c.name, c.leaderName, c.members]), [['C1', 'Spare Dev Clan', 'Clan Founder', 2]], 'clans by part of their name');
        assert.deepEqual((await boss.admin({ t: 'admin_clans', query: 'c2' })).clans.map(c => c.id), ['C2'], 'a clan by ID');
        r = await boss.admin({ t: 'admin_clan', clanId: 'C1' });
        assert.deepEqual(r.clan.memberList.map(m => [m.playerId, m.leader, m.online]), [[PC, true, true], [PD, false, true]], 'a clan\'s members');
        assert.equal(r.clan.code, 'CLAN-C1');

        // ---- renaming a clan
        r = await boss.admin({ t: 'admin_rename_clan', clanId: 'C1', name: 'another-CLAN' });
        assert.equal(r.t, 'admin_error'); assert.match(r.msg, /Another Clan.*C2/, 'a name another clan holds is refused, naming that clan');
        assert.equal((await boss.admin({ t: 'admin_rename_clan', clanId: 'C1', name: 'thanks for noticing' })).t, 'admin_error', 'nor the placeholder');
        founder.messages.length = 0; dee.messages.length = 0;
        assert.equal((await boss.admin({ t: 'admin_rename_clan', clanId: 'C1', name: 'Renamed Squad' })).t, 'admin_done');
        for(const s of [founder, dee]) {
            const info = await clanInfo(s, m => m.mine && m.mine.name === 'Renamed Squad');
            assert.ok(info.clan.chat.some(c => /admin renamed the clan from Spare Dev Clan to Renamed Squad/.test(c.text)), s.label + ' sees the new name, and why, in the clan chat');
        }

        // ---- renaming a player
        r = await boss.admin({ t: 'admin_rename_player', playerId: PB, name: 'head admin' });
        assert.equal(r.t, 'admin_error'); assert.match(r.msg, /taken/, 'a name another player holds is refused');
        rude.messages.length = 0;
        assert.equal((await boss.admin({ t: 'admin_rename_player', playerId: PB, name: 'Polite Name' })).t, 'admin_done');
        const told = await rude.wait('registered');
        assert.equal(told.profile.profile.mpDisplayName, 'Polite Name', 'the renamed player\'s game is told the new name at once');
        boss.messages.length = 0; boss.send({ t: 'leaderboard', sort: 'wins' });
        assert.equal((await boss.wait('leaderboard')).rows.find(row => row.playerId === PB).displayName, 'Polite Name', 'the rankings show it');
        await rude.close();
        const rudeAgain = await connect('rude again');
        const stale = await rudeAgain.register(PB, 'Rude Name');
        assert.equal(stale.t, 'registered'); assert.equal(stale.profile.profile.mpDisplayName, 'Polite Name', 'a game still holding the old name gets the new one');
        await rudeAgain.close();
        const rudeChoice = await connect('rude chooses');
        assert.equal((await rudeChoice.register(PB, 'Calm Commander')).profile.profile.mpDisplayName, 'Calm Commander', 'a name they pick themselves is theirs');

        // ---- the leader, members, disbanding
        founder.messages.length = 0;
        assert.equal((await boss.admin({ t: 'admin_set_leader', clanId: 'C1', playerId: PD })).t, 'admin_done');
        assert.equal((await boss.admin({ t: 'admin_set_leader', clanId: 'C1', playerId: PD })).t, 'admin_error', 'already the leader');
        await clanInfo(founder, m => m.clan && m.clan.leaderId === PD);
        assert.equal((await boss.admin({ t: 'admin_kick', clanId: 'C1', playerId: PE })).t, 'admin_error', 'a player who is not a member');
        founder.messages.length = 0;
        assert.equal((await boss.admin({ t: 'admin_kick', clanId: 'C1', playerId: PC })).t, 'admin_done');
        const kicked = await clanInfo(founder, m => 'notice' in m);
        assert.ok(!kicked.mine && /admin removed you from Renamed Squad/.test(kicked.notice), 'the removed member is told, and is out of the clan');
        assert.deepEqual((await boss.admin({ t: 'admin_clan', clanId: 'C1' })).clan.memberList.map(m => m.playerId), [PD]);
        other.messages.length = 0;
        const gone = await boss.admin({ t: 'admin_disband', clanId: 'C2' });
        assert.ok(gone.t === 'admin_done' && gone.disbanded);
        const disbanded = await clanInfo(other, m => 'notice' in m);
        assert.ok(!disbanded.mine && /admin disbanded Another Clan/.test(disbanded.notice), 'its members are told');
        assert.deepEqual((await boss.admin({ t: 'admin_clans', query: '' })).clans.map(c => c.id), ['C1'], 'the disbanded clan is gone');
        assert.equal((await boss.admin({ t: 'admin_clan', clanId: 'C2' })).t, 'admin_error');
        other.messages.length = 0; other.send({ t: 'clan_create', name: 'Another Clan', emblem: 'p:star', visibility: 'public' });
        assert.equal((await other.wait(['clan_info', 'clan_error'])).t, 'clan_info', 'its name is free again');

        // ---- the log, and a restart
        const log = (await boss.admin({ t: 'admin_log' })).entries;
        assert.deepEqual(log.map(e => e.action).reverse(), ['renamed clan', 'renamed player', 'changed clan leader', 'removed from clan', 'disbanded clan'], 'every change is logged, newest first');
        assert.ok(log.every(e => e.by === PA && e.byName === 'Head Admin'));
        assert.match(relayLog, /\[admin\] Head Admin \(WOD-ADMN-0001\) renamed player WOD-BBBB-0002: Rude Name → Polite Name/, 'and in the relay\'s own log');
        for(const s of sockets) try { s.socket.close(); } catch(_) {}
        sockets.length = 0;
        await stopRelay(); await startRelay();
        const boss2 = await connect('admin after restart');
        assert.equal((await boss2.register(PA, 'Head Admin')).admin, true, 'still the admin after a restart');
        const saved = (await boss2.admin({ t: 'admin_clans', query: '' })).clans;
        assert.deepEqual(saved.filter(c => c.id !== 'C1').map(c => [c.name, c.leaderId]), [['Another Clan', PE]], 'the disbanded clan stayed gone (the one there is new)');
        assert.deepEqual(saved.filter(c => c.id === 'C1').map(c => [c.name, c.leaderId, c.members]), [['Renamed Squad', PD, 1]], 'the renamed clan, its leader and its members were saved');
        const rude3 = await connect('rude after restart');
        assert.equal((await rude3.register(PB, 'Rude Name')).profile.profile.mpDisplayName, 'Calm Commander', 'the old name still cannot come back after a restart');
        assert.ok((await boss2.admin({ t: 'admin_players', query: PG })).players[0].playMs >= 1400, 'time played is kept over a restart');
        const y2 = (await boss2.admin({ t: 'admin_quests' })).days.find(x => x.day === YESTERDAY);
        assert.ok(y2.source === 'saved' && y2.rows.length === 2 && y2.winner.playerId === PB, 'and so is yesterday\'s board: ' + JSON.stringify(y2));
        console.log('verify-admin-tools: OK');
    } finally {
        for(const s of sockets) try { s.socket.close(); } catch(_) {}
        await stopRelay();
    }
})().catch(e => { console.error(e); console.error(relayLog.slice(-1500)); process.exitCode = 1; });
