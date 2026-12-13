'use strict';
// Battle replays and the battle log. Every battle the player fights (skirmish, mission, campaign battle, multiplayer) is
// recorded as it is played, and the last five are kept on this device with a summary of each: the result, the mode,
// who fought, how long, what was destroyed and lost (the battle log, shown on the profile card: js/profile.js; the
// summaries also go to the relay, so other players see them on this player's card, but never the replays).
//
// A replay is the battle's map when it began (the match-start payload multiplayer sends its guests) and then the
// battlefield once a second of game time: every unit, town, fort, hospital and bridge, and the cells that changed hands
// (all of them every thirtieth frame, for seeking). It plays back as a watched multiplayer match does
// (js/multiplayer.js wodMpApplySnapPayload): the whole map, no fog, nothing simulated, nothing counted, the units gliding
// from one frame to the next. Recording reads the match and never changes it (the golden replays stay the same).
//
// Storage: localStorage wodBattleLog (the summaries, newest first) and IndexedDB wodReplays (one record a battle: the
// start and the frames, each gzipped).

const WOD_REPLAY_KEEP = 5, WOD_REPLAY_KEYFRAME = 30, WOD_REPLAY_SPEEDS = [1, 2, 4, 8];
const wodReplay = { rec: null, play: null, db: null, bar: null };

// ---------- storage ----------

function wodBattleLogList() {
    try { const v = JSON.parse(localStorage.getItem('wodBattleLog') || '[]'); return Array.isArray(v) ? v.slice(0, WOD_REPLAY_KEEP) : []; } catch(_) { return []; }
}
function wodBattleLogSave(list) {
    try { localStorage.setItem('wodBattleLog', JSON.stringify(list.slice(0, WOD_REPLAY_KEEP))); } catch(_) {}
}
function wodReplayDb() {
    if(wodReplay.db) return wodReplay.db;
    wodReplay.db = new Promise((resolve, reject) => {
        if(typeof indexedDB === 'undefined') { reject(new Error('This browser cannot keep replays.')); return; }
        const r = indexedDB.open('wodReplays', 1);
        r.onupgradeneeded = () => { if(!r.result.objectStoreNames.contains('battles')) r.result.createObjectStore('battles', { keyPath: 'id' }); };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error || new Error('Replays could not be opened.'));
    });
    wodReplay.db.catch(() => { wodReplay.db = null; });
    return wodReplay.db;
}
async function wodReplayStore(mode, fn) {
    const db = await wodReplayDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('battles', mode), store = tx.objectStore('battles');
        let out;
        const req = fn(store);
        if(req) req.onsuccess = () => { out = req.result; };
        tx.oncomplete = () => resolve(out);
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('Replay storage failed.'));
    });
}
/** Whether this device still has the replay of a battle in the log. */
async function wodReplayHas(id) {
    try { return !!(await wodReplayStore('readonly', s => s.getKey(id))); } catch(_) { return false; }
}
async function wodReplayGzip(text) {
    if(typeof CompressionStream === 'undefined') return new Blob([text], { type: 'text/plain' });
    return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}
async function wodReplayGunzipText(blob) {
    if(!blob) return '';
    if(blob.type === 'text/plain' || typeof DecompressionStream === 'undefined') return blob.text();
    return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

// ---------- recording ----------

/** A battle that is recorded: a real match being played (not the menu's battle, a tutorial, a watched match or a replay). */
function wodReplayRecordable() {
    // (the timer can fire before game.js has run on a slow load: gameState and gameData are not there yet)
    let playing = false;
    try { playing = gameState === 'PLAYING' && !!gameData; } catch(_) { return false; }
    if(!playing || gameData.menuAttractMode || !gameData._matchReadyForEndChecks || gameData._mpLoadingMatch) return false;
    if(gameData.mp && (gameData.mp.watching || gameData.mp.replay)) return false;
    if(gameData._spectator && gameData._spectator.watching) return false;
    if(typeof wodTutorial !== 'undefined' && wodTutorial) return false;
    const m = gameData._lifetimeMatch;
    return !!(m && !m.finished && gameData.hexList && gameData.hexList.length && gameData.entities && gameData.entities.length);
}
const wodReplayClock = () => Math.max(0, Number(wodBattleLedger().seconds) || 0);
// (a unit as a replay needs it to be drawn: the multiplayer snapshot's unit without its orders, routes and the numbers
// only the simulation reads)
const WOD_REPLAY_UNIT_DROP = ['speed', 'damage', 'range', 'attackCooldown', 'target', 'orderTarget', 'path', 'fullMarchWaypoints', 'marchWpCursor',
    'preferredTargetUid', '_wodAttackOrder', '_wodAttackApproaching', 'pickupUid', 'pickupLandKey', 'boardTransportUid', 'unloadHexKey', 'unloadGoal',
    'ferryGoal', 'convoyFromKey', 'convoyToKey', 'convoyDock', 'attritionLosses', 'attritionTankLosses', 'attritionHpLost', 'waterExposureSeconds',
    'supplyPendingSeconds', 'unpaidFlash', 'kills', 'losses', '_wodKeepLandFormation', '_wodShoreExitRouting', '_wodRiskRetreat'];
function wodReplayPackUnit(e) {
    const d = wodNetPackEntity(wodStripEntityForNet(e));
    for(const k of WOD_REPLAY_UNIT_DROP) delete d[k];
    if(d.cargo) for(const k of WOD_REPLAY_UNIT_DROP) delete d.cargo[k];
    if(d.hp != null) d.hp = Math.round(d.hp * 10) / 10;
    if(d.morale != null) d.morale = Math.round(d.morale);
    if(d.manpower != null) d.manpower = Math.round(d.manpower);
    return d;
}
/** Owners of every cell, as runs: [owner, count, owner, count...]. */
function wodReplayRuns(owners) {
    const out = [];
    for(let i = 0; i < owners.length;) {
        let j = i + 1;
        while(j < owners.length && owners[j] === owners[i]) j++;
        out.push(owners[i], j - i);
        i = j;
    }
    return out;
}
function wodReplayBegin() {
    const match = gameData._lifetimeMatch;
    let start;
    try {
        start = wodMpBuildInitPayload();
    } catch(err) { console.warn('replay start', err); wodReplay.rec = { match, failed: true }; return; }
    start.entities = [];
    const lo = wodLocalPlayerOwner();
    start.replay = {
        v: 1, period: wodGetMatchPeriod(), localOwner: lo, unitSkin: gameData.unitSkin || 'nato', aiUnitSkin: gameData.aiUnitSkin || 'nato',
        mp: !!(gameData.mp && gameData.mp.enabled), lobbyName: (gameData.mp && gameData.mp.lobbyName) || ''
    };
    if(gameData.mp && gameData.mp.enabled) start.playerPublic = JSON.parse(JSON.stringify(gameData.mp.playerPublic || (window.wodMpRoomMeta && window.wodMpRoomMeta.playerPublic) || {}));
    const rec = { match, id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), at: Date.now(), n: 0, next: 0, owners: null, seen: new Set([lo]),
        startBlob: wodReplayGzip(JSON.stringify(start)), lines: [], bytes: 0, chunks: [], t0: wodReplayClock(), lastT: 0 };
    rec.startBlob.catch(() => {});
    wodReplay.rec = rec;
    wodReplayFrame(rec);
}
/** One frame of the battlefield; the frames are gzipped a few hundred at a time, so a long battle never holds its whole
 *  text in memory. */
function wodReplayFrame(rec) {
    const list = gameData.hexList, t = Math.max(0, wodReplayClock() - rec.t0), f = { t: Math.round(t * 10) / 10 };
    if(rec.n % WOD_REPLAY_KEYFRAME === 0 || !rec.owners || rec.owners.length !== list.length) {
        rec.owners = list.map(h => h.owner | 0);
        f.k = wodReplayRuns(rec.owners);
    } else {
        const d = [];
        for(let i = 0; i < list.length; i++) { const o = list[i].owner | 0; if(o !== rec.owners[i]) { rec.owners[i] = o; d.push(i, o); } }
        if(d.length) f.o = d;
    }
    const units = [];
    for(const e of gameData.entities) if(e && e.hp > 0) { units.push(wodReplayPackUnit(e)); if(e.owner > 0) rec.seen.add(e.owner); }
    for(const c of gameData.cities) if(c.owner > 0) rec.seen.add(c.owner);
    f.s = {
        entities: units,
        cities: gameData.cities.map(c => ({ q: c.q, r: c.r, owner: c.owner, hasFactory: !!c.hasFactory, hasHarbor: !!c.hasHarbor, hasFarm: !!c.hasFarm, hp: c.hp != null ? Math.round(c.hp) : undefined })),
        hospitals: (gameData.hospitals || []).map(h => ({ ...h })),
        resourceSites: (gameData.resourceSites || []).map(x => ({ id: x.id, kind: x.kind, q: x.q, r: x.r, x: x.x, y: x.y, built: x.built | 0 })),
        forts: (gameData.forts || []).map(x => ({ id: x.id, owner: x.owner, q: x.q, r: x.r, x: x.x, y: x.y })),
        bridges: (gameData.bridges || []).map(wodStripBridgeForNet).filter(Boolean),
        constructionJobs: (gameData.constructionJobs || []).map(j => ({ ...j })),
        structureDestructions: (gameData._combatFx || []).filter(x => x.kind === 'structure').map(x => ({ eventId: x.eventId, kind: x.structureKind, structure: x.structure, life: x.life })),
        unitFalls: (gameData._combatFx || []).filter(x => x.kind === 'fall' && x.unit).map(wodUnitFallForNet),
        killsByOwner: { ...(gameData.killsByOwner || {}) }, casualtiesByOwner: { ...(gameData.casualtiesByOwner || {}) }
    };
    if(gameData.encircledHexes && gameData.encircledHexes.size) f.s.encircledKeys = [...gameData.encircledHexes];
    if(rec.n % 10 === 0) f.s.battleLedger = JSON.parse(JSON.stringify(wodBattleLedger()));
    const line = JSON.stringify(f);
    rec.lines.push(line); rec.bytes += line.length; rec.n++; rec.lastT = t;
    // (every second for the first twenty minutes, then every two, then every four after an hour)
    rec.next = t + (t < 1200 ? 1 : t < 3600 ? 2 : 4);
    if(rec.bytes > 4e6) wodReplayFlush(rec);
}
function wodReplayFlush(rec) {
    if(!rec.lines.length) return;
    rec.chunks.push(wodReplayGzip(rec.lines.join('\n') + '\n'));
    rec.lines = []; rec.bytes = 0;
}
function wodReplayTick() {
    const rec = wodReplay.rec;
    if(!wodReplayRecordable()) return;
    if(!rec || rec.match !== gameData._lifetimeMatch) { wodReplayBegin(); return; }
    if(rec.failed || rec.n > 6000) return;
    if(wodReplayClock() - rec.t0 >= rec.next) {
        try { wodReplayFrame(rec); } catch(err) { console.warn('replay frame', err); rec.failed = true; }
    }
}
setInterval(wodReplayTick, 120);

/** Who fought, for the summary: the player first, then the others by seat, with their colours. */
function wodReplayPlayers(rec, outcome) {
    const lo = wodLocalPlayerOwner(), mp = !!(gameData.mp && gameData.mp.enabled), out = [];
    const ctx = document.createElement('canvas').getContext('2d');
    const hex = c => { try { ctx.fillStyle = '#888888'; ctx.fillStyle = String(c || '#888888'); return /^#[0-9a-f]{6}$/i.test(ctx.fillStyle) ? ctx.fillStyle : '#888888'; } catch(_) { return '#888888'; } };
    const owners = [...rec.seen].filter(o => o > 0).sort((a, b) => (a === lo ? -1 : b === lo ? 1 : a - b));
    for(const o of owners.slice(0, 8)) {
        const human = mp ? (typeof wodMpIsHumanOwner === 'function' && wodMpIsHumanOwner(o)) : o === lo;
        let name;
        if(o === lo) name = (typeof wodProfileName === 'function' && wodProfileName()) || 'You';
        else if(human) name = wodMpDisplayNameForSlot(o, { gameDataMp: gameData.mp });
        else name = typeof wodSideLabel === 'function' ? wodSideLabel(o, { short: true }) : 'AI ' + o;
        const pub = mp && gameData.mp.playerPublic && gameData.mp.playerPublic[String(o)];
        out.push({ name: String(name || 'Player').slice(0, 24), color: hex(factionColors[o]), ai: !human, me: o === lo,
            won: o === lo ? outcome === 'victory' : false, playerId: human && pub && pub.playerId ? String(pub.playerId) : undefined });
    }
    return out;
}
function wodReplaySummary(rec, outcome, reason) {
    const lo = wodLocalPlayerOwner(), ledger = wodBattleLedger(), row = (ledger.byOwner && ledger.byOwner[lo]) || {}, n = v => Math.max(0, Math.floor(Number(v) || 0));
    const entry = gameData._selectedMissionEntry, mp = !!(gameData.mp && gameData.mp.enabled);
    const mode = mp ? 'multiplayer' : gameData._campaignRun ? 'campaign' : entry && gameData.mission ? 'mission' : 'skirmish';
    let title = '';
    if(mode === 'multiplayer') title = (gameData.mp && gameData.mp.lobbyName) || (window.wodMpRoomMeta && window.wodMpRoomMeta.lobbyName) || 'Multiplayer';
    else if(mode === 'mission' || mode === 'campaign') title = (gameData.mission && gameData.mission.title) || (entry && entry.title) || '';
    if(!title) title = mode === 'campaign' ? 'Campaign battle' : mode === 'mission' ? 'Mission' : 'Skirmish';
    return {
        id: rec.id, at: rec.at, mode, result: outcome === 'victory' && reason !== 'surrender' && reason !== 'quit' ? 'win' : 'loss',
        title: String(title).slice(0, 60), era: wodGetMatchPeriod(), seconds: Math.round(Math.max(rec.lastT, wodReplayClock() - rec.t0)),
        kills: n(row.unitsDestroyed), losses: n(row.unitsLost), towns: n(row.citiesCaptured), players: wodReplayPlayers(rec, outcome), replay: !rec.failed
    };
}
/** The battle is over (js/progress.js wodFinishLifetimeMatch): its last frame, its summary in the battle log, and the
 *  replay kept with the four before it. */
function wodReplayOnMatchEnd(outcome, reason) {
    const rec = wodReplay.rec;
    if(!rec || rec.match !== gameData._lifetimeMatch || rec.done) return;
    rec.done = true;
    if(!rec.failed) { try { wodReplayFrame(rec); } catch(err) { rec.failed = true; } }
    // (a battle quit within its first half minute is not worth a place in the log)
    if(rec.lastT < 30 && reason === 'quit') { wodReplay.rec = null; return; }
    const summary = wodReplaySummary(rec, outcome, reason);
    const log = [summary, ...wodBattleLogList().filter(b => b.id !== summary.id)].slice(0, WOD_REPLAY_KEEP);
    wodBattleLogSave(log);
    wodBattleLogSendToRelay();
    if(rec.failed) { wodReplay.rec = null; return; }
    wodReplayFlush(rec);
    void (async () => {
        try {
            const start = await rec.startBlob, chunks = await Promise.all(rec.chunks);
            const frames = new Blob(chunks, { type: chunks[0] && chunks[0].type === 'text/plain' ? 'text/plain' : 'application/gzip' });
            await wodReplayStore('readwrite', s => s.put({ id: rec.id, v: 1, summary, start, frames, chunked: chunks.length }));
            // (only the five battles in the log keep their replays)
            const keep = new Set(wodBattleLogList().map(b => b.id));
            const keys = await wodReplayStore('readonly', s => s.getAllKeys());
            const old = (keys || []).filter(k => !keep.has(k));
            if(old.length) await wodReplayStore('readwrite', s => { for(const k of old) s.delete(k); });
        } catch(err) { console.warn('replay save', err); }
        if(wodReplay.rec === rec) wodReplay.rec = null;
        if(typeof wodProfileRefreshOpen === 'function') wodProfileRefreshOpen();
    })();
}
/** The log's summaries to the relay (shown on this player's card to others); again whenever the game registers. */
function wodBattleLogSendToRelay() {
    try {
        if(typeof WodMultiplayer === 'undefined' || !WodMultiplayer.api || !WodMultiplayer.api.socketOpen || !WodMultiplayer.sendBattleLog) return;
        WodMultiplayer.sendBattleLog(wodBattleLogList().map(b => { const c = { ...b }; delete c.replay; return c; }));
    } catch(_) {}
}
window.addEventListener('wod-mp-Registered', () => setTimeout(wodBattleLogSendToRelay, 0));

// ---------- playback ----------

function wodReplayFrameTime(line) { const m = /^\{"t":([\d.]+)/.exec(line); return m ? +m[1] : 0; }
/** Opens a replay from the battle log (on the menu, outside any lobby). */
async function wodReplayOpen(id) {
    if(gameState !== 'MENU') { showNotification('Open replays from the main menu.'); return; }
    if(typeof WodMultiplayer !== 'undefined' && WodMultiplayer.api && WodMultiplayer.api.code) { showNotification('Leave the lobby to watch a replay.'); return; }
    if(wodReplay.play) return;
    let rec;
    try { rec = await wodReplayStore('readonly', s => s.get(id)); } catch(_) {}
    if(!rec) { showNotification('This replay is no longer on this device.'); return; }
    let start, lines;
    try {
        start = JSON.parse(await wodReplayGunzipText(rec.start));
        lines = (await wodReplayGunzipText(rec.frames)).split('\n').filter(Boolean);
    } catch(err) { console.warn(err); showNotification('This replay could not be read.'); return; }
    if(!lines.length || !start || !start.hexList) { showNotification('This replay is empty.'); return; }
    const info = start.replay || {}, summary = rec.summary || {};
    const play = wodReplay.play = { id, summary, lines, times: lines.map(wodReplayFrameTime), i: 0, time: 0, speed: 1, paused: false, ended: false,
        restore: { unitSkin: gameData.unitSkin, aiUnitSkin: gameData.aiUnitSkin, matchPeriod: gameData._matchPeriod }, lastUi: 0 };
    play.end = play.times[play.times.length - 1] || 0;
    if(typeof wodProfileClose === 'function') wodProfileClose();
    const owners = [...new Set([...(start.cities || []).map(c => c.owner), ...lines.slice(0, 1).flatMap(l => (JSON.parse(l).s.entities || []).map(e => e.owner))])].filter(o => o > 0).sort((a, b) => a - b);
    gameData.mp = {
        enabled: true, isHost: false, watching: true, replay: true, watchName: summary.title || 'Replay', localSlot: 99,
        humanSlots: info.mp ? (start.humanSlots || owners) : [info.localOwner || 1], factionSlots: owners, connectedSlots: owners.slice(),
        seatTypes: start.seatTypes || [], maxLobbySlots: Math.max(8, owners.length), eliminatedSlots: [], allReady: true, expectedReady: [], readySlots: {},
        playerPublic: start.playerPublic || {}
    };
    gameData.unitSkin = info.unitSkin || gameData.unitSkin;
    gameData.aiUnitSkin = info.aiUnitSkin || gameData.aiUnitSkin;
    gameState = 'PLAYING';
    hidePanels();
    pauseMenuBackgroundBattle();
    wodPrepareForNewMatch({ keepMp: true });
    wodClearLiveMapForNewMatch();
    gameData._matchPeriod = info.period || 'modern';
    UI.mainMenu.classList.add('hidden');
    UI.panels.forEach(p => p.classList.add('hidden'));
    UI.escMenu.classList.add('hidden');
    UI.inGameUI.style.display = 'block';
    UI.canvas.style.display = 'block';
    wodSetMpMatchUiFlag(true);
    wodResetMobileHud();
    wodMpEnsureDefaultMatchLayers();
    gameData.selection = [];
    setGameSpeed(0, true);
    document.body.classList.add('wod-replaying');
    wodMatchLoadBegin('Loading the replay', start.mapRadius);
    try {
        await wodMatchLoadStep('replay-load', 2, 70, 'Loading the battlefield', 1.2);
        await wodMpApplyMatchStartPayload(start, { asyncHexes: true, resumeMatch: true });
        if(!gameData.hexList || !gameData.hexList.length) throw new Error('The replay map was empty');
    } catch(err) {
        console.error(err);
        wodReplayExit();
        showNotification('This replay could not be loaded.');
        return;
    }
    gameData._lifetimeMatch = { mode: 'replay', finished: true, mpOutcomeRecorded: true, outcome: 'watch', applied: {} };
    gameData._campaignEnded = false;
    gameData._spectator = { active: true, finished: false, outcome: 'watch', slot: 99, watching: true, replay: true };
    wodReplaySeek(0);
    await wodWarmMatchForPlay(70, 99, { frames: false });
    await wodMatchLoadEnd();
    wodMpRefreshMatchViewportAndTerrain();
    wodTerrainBakeNextMs = 0;
    lastTime = performance.now();
    if(animationFrameId) cancelAnimationFrame(animationFrameId);
    gameLoop(lastTime);
    requestAnimationFrame(() => draw());
    wodSyncDesktopLayersPanelExpanded();
    syncInGameLayerToolbar();
    wodApplyPlayViewportLock(true);
    gameData._fogCanvasDirty = true;
    wodSyncSpectatorUi();
    wodFrameSpectatorBattle();
    wodReplaySetSpeed(1);
    wodReplayShowBar(true);
}
/** The territory at frame j: the keyframe before it and every change since. */
function wodReplayApplyTerritory(play, j) {
    let k = j - (j % WOD_REPLAY_KEYFRAME);
    while(k > 0 && !/"k":\[/.test(play.lines[k])) k--;
    const owners = gameData.hexList.map(h => h.owner | 0);
    for(let i = k; i <= j; i++) {
        const f = JSON.parse(play.lines[i]);
        if(f.k) { let p = 0; for(let r = 0; r < f.k.length; r += 2) for(let c = 0; c < f.k[r + 1]; c++) owners[p++] = f.k[r]; }
        if(f.o) for(let r = 0; r < f.o.length; r += 2) owners[f.o[r]] = f.o[r + 1];
    }
    const list = gameData.hexList;
    for(let i = 0; i < list.length && i < owners.length; i++) if((list[i].owner | 0) !== owners[i]) setHexOwner(list[i], owners[i]);
}
function wodReplayApplyFrame(play, j, seek) {
    const f = JSON.parse(play.lines[j]);
    if(!seek) {
        const list = gameData.hexList;
        if(f.k) { let p = 0; for(let r = 0; r < f.k.length; r += 2) for(let c = 0; c < f.k[r + 1]; c++, p++) if(list[p] && (list[p].owner | 0) !== f.k[r]) setHexOwner(list[p], f.k[r]); }
        if(f.o) for(let r = 0; r < f.o.length; r += 2) { const h = list[f.o[r]]; if(h) setHexOwner(h, f.o[r + 1]); }
    }
    if(seek) { f.s.structureDestructions = []; f.s.unitFalls = []; }
    wodMpApplySnapPayload(f.s);
    // (units glide over the real time to the next frame: the snapshot gap the watcher's view uses)
    const nextT = play.times[j + 1];
    gameData._mpNetGap = nextT != null ? Math.max(60, (nextT - play.times[j]) * 1000 / play.speed) : 400;
    gameData._mpNetLastAt = performance.now();
    if(seek) for(const e of gameData.entities) { e._drawX = e.x; e._drawY = e.y; e._netFromX = e.x; e._netFromY = e.y; }
}
/** Jumps to a time in the replay. */
function wodReplaySeek(t) {
    const play = wodReplay.play;
    if(!play) return;
    t = Math.max(0, Math.min(play.end, t));
    let j = 0;
    while(j + 1 < play.times.length && play.times[j + 1] <= t) j++;
    try { wodCombatFxClear(); } catch(_) {}
    wodReplayApplyTerritory(play, j);
    wodReplayApplyFrame(play, j, true);
    play.i = j + 1; play.time = t; play.ended = false;
    wodReplaySyncBar(true);
}
/** Called by the game loop each frame while a replay plays (js/sim.js): the frames whose time has come. */
function wodReplayAdvance(dt) {
    const play = wodReplay.play;
    if(!play || play.paused || play.ended) { wodReplaySyncBar(false); return; }
    play.time += Math.max(0, dt) * play.speed;
    while(play.i < play.lines.length && play.times[play.i] <= play.time) {
        try { wodReplayApplyFrame(play, play.i, false); } catch(err) { console.warn('replay frame', err); }
        play.i++;
    }
    if(play.time >= play.end) { play.time = play.end; play.ended = true; setGameSpeed(0, true); wodReplaySyncBar(true); return; }
    wodReplaySyncBar(false);
}
function wodReplaySetSpeed(s) {
    const play = wodReplay.play;
    if(!play) return;
    play.speed = WOD_REPLAY_SPEEDS.includes(s) ? s : 1;
    if(!play.paused && !play.ended) setGameSpeed(Math.min(3, play.speed), true);
    wodReplaySyncBar(true);
}
function wodReplayTogglePause() {
    const play = wodReplay.play;
    if(!play) return;
    if(play.ended) { wodReplaySeek(0); play.paused = false; }
    else play.paused = !play.paused;
    setGameSpeed(play.paused ? 0 : Math.min(3, play.speed), true);
    wodReplaySyncBar(true);
}
function wodReplayClockText(s) {
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
}
function wodReplayShowBar(on) {
    let bar = document.getElementById('wodReplayBar');
    if(!bar) return;
    bar.classList.toggle('hidden', !on);
    if(!on) return;
    const s = wodReplay.play && wodReplay.play.summary;
    const title = bar.querySelector('.wod-replay-title');
    if(title) title.textContent = s ? (s.title || 'Replay') : 'Replay';
    wodReplaySyncBar(true);
}
function wodReplaySyncBar(force) {
    const play = wodReplay.play, bar = document.getElementById('wodReplayBar');
    if(!play || !bar) return;
    const now = performance.now();
    if(!force && now - play.lastUi < 200) return;
    play.lastUi = now;
    const seek = bar.querySelector('.wod-replay-seek');
    if(seek && !seek._dragging) { seek.max = String(Math.ceil(play.end)); seek.value = String(Math.floor(play.time)); }
    const time = bar.querySelector('.wod-replay-time');
    if(time) time.textContent = wodReplayClockText(play.time) + ' / ' + wodReplayClockText(play.end);
    const pb = bar.querySelector('.wod-replay-play');
    if(pb) { const icon = play.ended ? '↺' : play.paused ? '▶' : '❚❚'; if(pb.textContent !== icon) pb.textContent = icon; pb.title = play.ended ? 'Watch again' : play.paused ? 'Play' : 'Pause'; pb.setAttribute('aria-label', pb.title); }
    for(const b of bar.querySelectorAll('[data-replay-speed]')) b.classList.toggle('active', +b.dataset.replaySpeed === play.speed);
}
/** Leaves the replay: back to the menu, the game as it was. */
function wodReplayExit() {
    if(!wodReplay.play) return;
    if(gameState === 'PLAYING') returnToMenu();
    else wodReplayCleanup();
}
/** After returnToMenu (js/game.js) when a replay was playing: its traces gone. */
function wodReplayCleanup() {
    const play = wodReplay.play;
    if(!play) return;
    wodReplay.play = null;
    gameData.unitSkin = play.restore.unitSkin;
    gameData.aiUnitSkin = play.restore.aiUnitSkin;
    gameData._matchPeriod = play.restore.matchPeriod;
    gameData.mp = null;
    gameData._spectator = null;
    document.body.classList.remove('wod-replaying');
    wodReplayShowBar(false);
    try { wodSetMpMatchUiFlag(false); } catch(_) {}
    try { wodSyncSpectatorUi(); } catch(_) {}
    // (back where the replay was opened: the battle log)
    if(typeof wodProfileOpenSelf === 'function') setTimeout(() => { if(gameState === 'MENU') wodProfileOpenSelf(); }, 60);
}
(function wodReplayWireBar() {
    const bar = document.getElementById('wodReplayBar');
    if(!bar) return;
    bar.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if(!b) return;
        if(b.classList.contains('wod-replay-play')) wodReplayTogglePause();
        else if(b.dataset.replaySpeed) wodReplaySetSpeed(+b.dataset.replaySpeed);
        else if(b.classList.contains('wod-replay-back')) { const p = wodReplay.play; if(p) wodReplaySeek(p.time - 15); }
        else if(b.classList.contains('wod-replay-fwd')) { const p = wodReplay.play; if(p) wodReplaySeek(p.time + 15); }
        else if(b.classList.contains('wod-replay-exit')) wodReplayExit();
    });
    const seek = bar.querySelector('.wod-replay-seek');
    if(seek) {
        seek.addEventListener('input', () => { seek._dragging = true; const p = wodReplay.play; if(p) { const t = bar.querySelector('.wod-replay-time'); if(t) t.textContent = wodReplayClockText(+seek.value) + ' / ' + wodReplayClockText(p.end); } });
        seek.addEventListener('change', () => { seek._dragging = false; wodReplaySeek(+seek.value); });
    }
})();
