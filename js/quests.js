// Daily quests: three a day (UTC), easy to hard, paying 50, 100 and 150 gold, with a daily leaderboard.
// Part of the game script; loaded by index.html in a fixed order (see the list there).
//
// The quests are picked for each player from what they can play: eras they own, missions they have unlocked or bought,
// the campaign, skirmish settings that are never locked. Nothing locked is ever asked for; once something is unlocked it
// can turn up. The same player gets the same three quests on every device that day (the pick is seeded by player id and
// date), and they stay fixed for the day once made. A quest is done by winning a match that meets it (a surrender or a
// quit is no win; the tutorial does not count). Each won match that meets a quest scores from its end-of-battle numbers:
// faster, more enemy units destroyed and fewer lost score higher (wodQuestScore). A quest keeps its best score of the
// day, and a player's day total, the sum of the three, goes to the relay's daily leaderboard (server/index.js
// 'quest_score' / 'quest_board'), shown on the left of the main menu. The day's top player wins 100 gold; under the
// quests the banner also lists the week (Monday to Sunday, UTC): each day's winner, and last week's champion (the
// player on top on the most days, who wins another 100 gold) shown all week until the next Monday.

const WOD_QUEST_GOLD = [50, 100, 150];
// (whole sentences, so every language can translate them; js/i18n.js)
const WOD_QUEST_SHAPES = { island: 'Win a battle on an Island map', rectangle: 'Win a battle on a Rectangle map', ring: 'Win a battle on a Ring map',
    archipelago: 'Win a battle on an Archipelago map', forest: 'Win a battle on a Forest map', mountain: 'Win a battle on a Mountain map',
    desert: 'Win a battle on a Desert map', continents: 'Win a battle on a Continents map' };
const WOD_QUEST_DIFFICULTY = { easy: 'Easy', normal: 'Normal', hard: 'Hard', brutal: 'Brutal' };
// (which matches count for a quest: "any" is any match won, multiplayer included; "ai" leaves multiplayer out)
const WOD_QUEST_MODES_AI = ['skirmish', 'mission', 'campaign'];

/** The day the quests belong to: the UTC date, YYYY-MM-DD. */
function wodQuestDay(t) { return new Date(t == null ? Date.now() : t).toISOString().slice(0, 10); }
/** Seconds until the next day's quests (UTC midnight). */
function wodQuestSecondsLeft() { const now = Date.now(), next = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1); return Math.max(0, Math.round((next - now) / 1000)); }

function wodQuestRng(seedText) {
    let h = 2166136261 >>> 0;
    for(let i = 0; i < seedText.length; i++) { h ^= seedText.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    let a = h || 1;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const wodQuestPick = (rng, list) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
const wodQuestSlug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24);

/** What this player can play now: eras, missions (free ones unlocked, bought ones playable), stages of bought packs. */
function wodQuestContext() {
    const eras = WOD_PERIOD_IDS.filter(p => wodIsPeriodUnlocked(p));
    const missions = [];
    (wodMissionCatalog || []).forEach((m, i) => { if(wodIsMissionUnlocked(i, wodMissionCatalog)) missions.push({ id: m.id, name: m.name || m.title || m.id, store: false }); });
    const stages = typeof wodShopMissionStages === 'function' ? wodShopMissionStages() : [];
    for(const s of stages) {
        const entry = wodFindMissionEntryById(s.id);
        if(entry && wodStoreMissionPlayable(entry) && !(s.packId && wodIsStoreMissionCompleted(s.id))) missions.push({ id: s.id, name: s.name || s.title || s.id, store: true, packId: s.packId || '', packName: s.packName || '' });
    }
    return { eras, missions, packStages: missions.filter(m => m.store && m.packId) };
}

// The quests. Each: key (one of a kind a day), tier 1-3, ok(ctx): can this player do it, make(rng, ctx): its details,
// text(q), modes (which matches count), test(q, r): does won match r meet it; need/progress for "do several" quests.
// ("units", not "regiments", since 2026-12-08: built, kills and losses count every unit, ships and supply wagons too)
const WOD_QUEST_TEMPLATES = [
    // ---- tier 1: 50 gold
    { key: 'normal', tier: 1, ok: () => true, make: () => ({ difficulty: 'normal' }),
        text: q => 'Win a battle against the AI on ' + WOD_QUEST_DIFFICULTY[q.difficulty], modes: WOD_QUEST_MODES_AI, test: (q, r) => r.difficulty === q.difficulty, setup: q => ({ difficulty: q.difficulty }) },
    { key: 'shape', tier: 1, ok: () => true, make: rng => ({ shape: wodQuestPick(rng, Object.keys(WOD_QUEST_SHAPES)) }),
        text: q => WOD_QUEST_SHAPES[q.shape], modes: ['skirmish', 'multiplayer'], test: (q, r) => r.shape === q.shape, setup: q => ({ shape: q.shape }) },
    { key: 'towns', tier: 1, ok: () => true, make: rng => ({ n: 2 + Math.floor(rng() * 3) }),
        text: q => 'Capture ' + q.n + ' towns in one battle and win it', modes: 'any', test: (q, r) => r.towns >= q.n, setup: () => ({}) },
    { key: 'recruit', tier: 1, ok: () => true, make: rng => ({ n: 6 + Math.floor(rng() * 5) }),
        text: q => 'Recruit ' + q.n + ' units in one battle and win it', modes: 'any', test: (q, r) => r.built >= q.n, setup: () => ({}) },
    { key: 'era', tier: 1, ok: ctx => ctx.eras.length > 0, make: (rng, ctx) => ({ era: wodQuestPick(rng, ctx.eras) }),
        text: q => 'Win a battle in the ' + wodPeriodLabel(q.era).replace(' (NATO)', '') + ' era', modes: 'any', test: (q, r) => r.period === q.era, setup: q => ({ era: q.era }) },
    // ---- tier 2: 100 gold
    { key: 'hard', tier: 2, ok: () => true, make: () => ({ difficulty: 'hard' }),
        text: q => 'Win a battle against the AI on ' + WOD_QUEST_DIFFICULTY[q.difficulty], modes: WOD_QUEST_MODES_AI, test: (q, r) => r.difficulty === q.difficulty, setup: q => ({ difficulty: q.difficulty }) },
    { key: 'three_ai', tier: 2, ok: () => true, make: () => ({}),
        text: () => 'Win a battle against three AI opponents', modes: ['skirmish'], test: (q, r) => r.aiCount >= 3, setup: () => ({ ai: 3 }) },
    { key: 'mission', tier: 2, ok: ctx => ctx.missions.length > 0, make: (rng, ctx) => { const m = wodQuestPick(rng, ctx.missions); return { mission: m.id, missionName: m.name, store: !!m.store }; },
        text: q => 'Win the mission ' + q.missionName, modes: ['mission'], test: (q, r) => r.missionId === q.mission, setup: q => ({ mission: q.mission, store: q.store }) },
    { key: 'campaign', tier: 2, ok: () => true, make: () => ({}),
        text: () => 'Win a battle in the campaign', modes: ['campaign'], test: () => true, setup: () => ({ campaign: true }) },
    { key: 'kills', tier: 2, ok: () => true, make: rng => ({ n: 12 + 4 * Math.floor(rng() * 3) }),
        text: q => 'Destroy ' + q.n + ' enemy units in one battle and win it', modes: 'any', test: (q, r) => r.kills >= q.n, setup: () => ({}) },
    { key: 'annihilation', tier: 2, ok: () => true, make: () => ({}),
        text: () => 'Win a battle by annihilation (every enemy unit destroyed)', modes: ['skirmish', 'multiplayer'], test: (q, r) => r.victoryMode === 'annihilation', setup: () => ({ victory: 'annihilation' }) },
    // ---- tier 3: 150 gold
    { key: 'brutal', tier: 3, ok: () => true, make: () => ({ difficulty: 'brutal' }),
        text: q => 'Win a battle against the AI on ' + WOD_QUEST_DIFFICULTY[q.difficulty], modes: WOD_QUEST_MODES_AI, test: (q, r) => r.difficulty === q.difficulty, setup: q => ({ difficulty: q.difficulty }) },
    { key: 'fast', tier: 3, ok: () => true, make: rng => ({ minutes: 10 + 2 * Math.floor(rng() * 3) }),
        text: q => 'Win a battle in under ' + q.minutes + ' minutes', modes: 'any', test: (q, r) => r.seconds < q.minutes * 60, setup: () => ({ size: '40', ai: 1 }) },
    { key: 'few_losses', tier: 3, ok: () => true, make: rng => ({ n: 2 + Math.floor(rng() * 3) }),
        text: q => 'Win a battle losing no more than ' + q.n + ' units', modes: 'any', test: (q, r) => r.losses <= q.n, setup: () => ({}) },
    { key: 'every_diff', tier: 3, ok: () => true, make: () => ({ set: ['easy', 'normal', 'hard'] }), need: q => q.set.length,
        text: q => q.set.join() === 'easy,normal,hard' ? 'Win against the AI on Easy, Normal and Hard today'
            : 'Win against the AI on ' + q.set.map(d => WOD_QUEST_DIFFICULTY[d]).join(', ').replace(/, ([^,]*)$/, ' and $1') + ' today', modes: WOD_QUEST_MODES_AI,
        test: (q, r) => q.set.includes(r.difficulty), progressKey: (q, r) => r.difficulty, setup: q => ({ difficulty: q.set[0] }) },
    { key: 'large_hard', tier: 3, ok: () => true, make: () => ({}),
        text: () => 'Win on a Large map against three AI on Hard', modes: ['skirmish'], test: (q, r) => r.large && r.aiCount >= 3 && (r.difficulty === 'hard' || r.difficulty === 'brutal'), setup: () => ({ size: '80', ai: 3, difficulty: 'hard' }) },
    { key: 'pack_stage', tier: 3, ok: ctx => ctx.packStages.length > 0, make: (rng, ctx) => { const m = wodQuestPick(rng, ctx.packStages); return { mission: m.id, missionName: m.name, packName: m.packName, store: true }; },
        text: q => q.packName ? 'Win the mission ' + q.missionName + ' (' + q.packName + ')' : 'Win the mission ' + q.missionName, modes: ['mission'], test: (q, r) => r.missionId === q.mission, setup: q => ({ mission: q.mission, store: true }) }
];
const WOD_QUEST_BY_KEY = Object.fromEntries(WOD_QUEST_TEMPLATES.map(t => [t.key, t]));

/** Today's three quests for a player, from what they can play (ctx). Pure: the same inputs give the same quests. */
function wodQuestGenerate(day, playerId, ctx) {
    const rng = wodQuestRng('wod-quests|' + day + '|' + (playerId || 'local')), out = [];
    for(let tier = 1; tier <= 3; tier++) {
        const options = WOD_QUEST_TEMPLATES.filter(t => t.tier === tier && t.ok(ctx));
        const t = wodQuestPick(rng, options), params = t.make(rng, ctx);
        const slug = wodQuestSlug(params.mission || params.shape || params.era || params.difficulty || (params.n != null ? String(params.n) : '') || (params.minutes != null ? String(params.minutes) : ''));
        out.push(Object.assign({ id: 'q' + tier + '_' + t.key + (slug ? '_' + slug : ''), key: t.key, tier, gold: WOD_QUEST_GOLD[tier - 1] }, params));
    }
    return out;
}
function wodQuestText(q) { const t = WOD_QUEST_BY_KEY[q.key]; return t ? t.text(q) : ''; }
function wodQuestNeed(q) { const t = WOD_QUEST_BY_KEY[q.key]; return t && t.need ? t.need(q) : 1; }

let _wodQuestBuilding = null;
/** Today's quest state (wodProgress.dailyQuests), made once a day when the mission lists are in. Null until then. */
function wodQuestsToday() {
    if(!wodProgress) return null;
    const day = wodQuestDay(), s = wodProgress.dailyQuests;
    if(s && s.day === day && Array.isArray(s.quests) && s.quests.length === 3) return s;
    if(!_wodQuestBuilding) _wodQuestBuilding = (async () => {
        try {
            await wodLoadMissionCatalog();
            if(typeof wodLoadShopMapCatalog === 'function') await wodLoadShopMapCatalog();
        } catch(_) {}
        _wodQuestBuilding = null;
        if(wodProgress.dailyQuests && wodProgress.dailyQuests.day === wodQuestDay()) return;
        const id = wodProgress.profile && wodProgress.profile.playerId || '';
        wodProgress.dailyQuests = { day: wodQuestDay(), quests: wodQuestGenerate(wodQuestDay(), id, wodQuestContext()), done: {}, best: {}, progress: {}, sent: {} };
        scheduleSaveWodProgress();
        wodQuestsRender();
    })();
    return null;
}

/** A saved quest state, kept as is if well formed (an older or broken one is dropped and made again). */
function wodNormalizeDailyQuests(s) {
    if(!s || typeof s !== 'object' || typeof s.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.day) || !Array.isArray(s.quests) || s.quests.length !== 3) return undefined;
    const quests = s.quests.filter(q => q && typeof q.id === 'string' && WOD_QUEST_BY_KEY[q.key]).map(q => Object.assign({}, q));
    if(quests.length !== 3) return undefined;
    const map = (o, f) => { const out = {}; if(o && typeof o === 'object') for(const q of quests) if(o[q.id] != null) out[q.id] = f(o[q.id]); return out; };
    return { day: s.day, quests, done: map(s.done, v => !!v), best: map(s.best, v => Math.max(0, Math.floor(Number(v) || 0))),
        progress: map(s.progress, v => Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 8) : []), sent: map(s.sent, v => Math.max(0, Math.floor(Number(v) || 0))) };
}

/** A match's score: 1,000 for the win, +50 for each enemy unit destroyed (ships and supply wagons too: the ledger's
 *  unitsDestroyed), -30 for each of ours lost, and +40 for each minute under thirty it took (time played, so a pause
 *  doesn't count: ledger.activeSeconds). Never below zero. */
function wodQuestScore(r) {
    const minutes = Math.max(0, Number(r.seconds) || 0) / 60;
    return Math.max(0, Math.round(1000 + 50 * (r.kills | 0) - 30 * (r.losses | 0) + 40 * Math.max(0, 30 - minutes)));
}
/** How scores work, one sentence a line (2026-12-08: it used to say "regiment" though every enemy unit counts, and it
 *  showed as a toast gone in three seconds). The last line is the day's prize (server/profiles.js settleQuestDays). */
const WOD_QUEST_SCORE_RULES = [
    'You score only by winning a battle that one of today\'s quests asks for.',
    'A win is worth 1,000 points.',
    'Each enemy unit you destroy adds 50.',
    'Each unit you lose takes away 30.',
    'Each minute under 30 minutes adds 40. Time spent paused does not count.',
    'A score never drops below 0.',
    'Each quest keeps your best score of the day. Your score for the day is your quest scores added together.',
    'When the day ends, the player at the top of the leaderboard wins 100 gold. If two players tie, the one who got there first wins.',
    'Each week runs from Monday to Sunday. When it ends, the player who was on top on the most days wins another 100 gold. If two players tie, the one with the higher scores on those days wins.'
];
const WOD_QUEST_PRIZE_TEXT = 'The top player when the day ends wins 100 gold.';
const WOD_QUEST_WEEK_PRIZE_TEXT = 'Most days on top by Sunday wins 100 gold.';

/** The match just ended, in the terms quests ask about. */
function wodQuestMatchResult(outcome, reason) {
    const lo = wodLocalPlayerOwner(), ledger = wodBattleLedger(), row = (ledger.byOwner && ledger.byOwner[lo]) || {}, n = v => Math.max(0, Math.floor(Number(v) || 0));
    const entry = gameData._selectedMissionEntry;
    const mode = gameData.mp && gameData.mp.enabled ? 'multiplayer' : gameData._campaignRun ? 'campaign' : entry && gameData.mission ? 'mission' : 'skirmish';
    let large = false;
    try { large = mode === 'skirmish' && gameData.mapRadius >= wodMapSizePreset('80').mapRadius; } catch(_) {}
    return {
        win: outcome === 'victory' && reason !== 'surrender' && reason !== 'quit', mode,
        difficulty: gameData.aiDifficulty || 'normal', period: typeof wodGetMatchPeriod === 'function' ? wodGetMatchPeriod() : 'modern',
        shape: gameData.mapShape, large, aiCount: gameData.aiCount | 0, victoryMode: gameData.victoryMode || 'domination',
        missionId: mode === 'mission' && entry ? entry.id : '', seconds: Math.max(0, Number(ledger.activeSeconds) || 0),
        kills: n(row.unitsDestroyed), losses: n(row.unitsLost), towns: n(row.citiesCaptured),
        built: ['Light', 'Motorized', 'Mountaineer', 'Marine', 'Heavy', 'Ship', 'Transport', 'Supply'].reduce((s, t) => s + n(row['unitsBuilt' + t]), 0)
    };
}

/** Called once when a match ends (wodFinishLifetimeMatch): quests it completes are paid, best scores kept and sent. */
function wodQuestsOnMatchEnd(outcome, reason) {
    if(typeof wodTutorial !== 'undefined' && wodTutorial) return;
    const s = wodQuestsToday();
    if(!s) return;
    const r = wodQuestMatchResult(outcome, reason);
    if(!r.win || (gameData.mp && gameData.mp.watching)) return;
    gameData._questResults = [];
    for(const q of s.quests) {
        const t = WOD_QUEST_BY_KEY[q.key];
        if(!t || (t.modes !== 'any' && !t.modes.includes(r.mode)) || !t.test(q, r)) continue;
        // ("do several": this win counts towards it; done when all are in)
        if(t.progressKey) {
            const got = s.progress[q.id] || (s.progress[q.id] = []), k = t.progressKey(q, r);
            if(!got.includes(k)) got.push(k);
            if(got.length < wodQuestNeed(q)) { gameData._questResults.push({ q, progress: got.length }); continue; }
        }
        const score = wodQuestScore(r), first = !s.done[q.id], better = score > (s.best[q.id] || 0);
        s.done[q.id] = true;
        if(better) s.best[q.id] = score;
        if(first) wodGrantGold(q.gold);
        gameData._questResults.push({ q, score, first, better });
        showNotification((first ? 'Daily quest complete: ' + wodQuestText(q) + ' · +' + q.gold + ' gold' : better ? 'New best for a daily quest' : 'Daily quest done again') + ' · score ' + score.toLocaleString('en-US'));
    }
    scheduleSaveWodProgress();
    wodQuestsSendScores();
    wodQuestsRender();
}

// ---------- the relay: scores up, the day's leaderboard down ----------

const wodQuestBoard = { day: '', top: [], count: 0, me: null, week: null, at: 0, full: false };
function wodQuestsApi() { return typeof WodMultiplayer !== 'undefined' && WodMultiplayer.api && WodMultiplayer.api.socketOpen && WodMultiplayer.api.quests && WodMultiplayer.api.registered ? WodMultiplayer : null; }
/** Sends each quest's best score the relay hasn't had yet. */
function wodQuestsSendScores() {
    const mp = wodQuestsApi(), s = wodProgress && wodProgress.dailyQuests;
    if(!mp || !s || s.day !== wodQuestDay()) return;
    for(const q of s.quests) {
        const best = s.best[q.id] || 0;
        if(s.done[q.id] && best > (s.sent[q.id] || 0)) { mp.sendQuestScore(s.day, q.id, best); s.sent[q.id] = best; }
    }
}
function wodQuestsRequestBoard(full) {
    const mp = wodQuestsApi();
    if(!mp) return false;
    mp.requestQuestBoard(full ? 50 : 5);
    return true;
}

// ---------- the main menu banner (left side) and the full leaderboard ----------

const wodQuestEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function wodQuestCountdown() {
    const s = wodQuestSecondsLeft(), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return 'New quests in ' + (h ? h + ' h ' : '') + m + ' min';
}
function wodQuestsRender() {
    const box = document.getElementById('wodQuests');
    if(!box) return;
    const s = wodQuestsToday();
    const list = box.querySelector('.wod-quests-list'), when = box.querySelector('.wod-quests-reset'), board = box.querySelector('.wod-quests-board');
    when.textContent = wodQuestCountdown();
    if(!s) { list.innerHTML = '<li class="wod-quest wod-quest--loading">Picking today\'s quests…</li>'; }
    else list.innerHTML = s.quests.map(q => {
        const done = !!s.done[q.id], need = wodQuestNeed(q), got = (s.progress[q.id] || []).length, best = s.best[q.id];
        return '<li class="wod-quest' + (done ? ' wod-quest--done' : '') + '" data-quest="' + wodQuestEsc(q.id) + '">' +
            '<span class="wod-quest-text">' + wodQuestEsc(wodQuestText(q)) + '</span>' +
            '<span class="wod-quest-meta"><span class="wod-quest-tier" title="' + ['Easy', 'Medium', 'Hard'][q.tier - 1] + '" aria-label="' + ['Easy', 'Medium', 'Hard'][q.tier - 1] + '">' + '★'.repeat(q.tier) + '<span class="wod-quest-tier-off">' + '★'.repeat(3 - q.tier) + '</span></span><span class="wod-quest-gold">' + (done ? '✓ ' : '') + '+' + q.gold + ' gold</span>' +
            (need > 1 && !done ? '<span class="wod-quest-progress">' + got + ' / ' + need + '</span>' : '') +
            (best ? '<span class="wod-quest-best">Best ' + best.toLocaleString('en-US') + '</span>' : '') + '</span>' +
            '<button type="button" class="wod-quest-go" data-quest-go="' + wodQuestEsc(q.id) + '">' + (done ? 'Again' : 'Play') + '</button></li>';
    }).join('');
    const online = !!wodQuestsApi(), b = wodQuestBoard, top = b.day === wodQuestDay() ? b.top : [];
    const myTotal = s ? s.quests.reduce((n, q) => n + (s.best[q.id] || 0), 0) : 0;
    board.innerHTML = (online && b.day === wodQuestDay() ? wodQuestsWeekHtml(b.week) : '') + '<h3>Today\'s leaderboard</h3><p class="wod-quests-prize">' + WOD_QUEST_PRIZE_TEXT + '</p>' +
        (!online ? '<p class="wod-quests-note">Connect to the internet to see how others score today.</p>' :
            top.length ? '<p class="wod-quests-top"><span>Top score</span><strong>' + top[0].total.toLocaleString('en-US') + '</strong><span class="wod-quests-top-name">' + wodQuestEsc(top[0].name) + '</span></p>' +
                '<ol class="wod-quests-rows">' + top.slice(0, 5).map(r => '<li' + (r.me ? ' class="me"' : '') + '><span class="rank">' + r.rank + '</span><span class="name">' + wodQuestEsc(r.name) + '</span><span class="score">' + r.total.toLocaleString('en-US') + '</span></li>').join('') + '</ol>'
            : '<p class="wod-quests-note">No scores yet today. Complete a quest to set the first.</p>') +
        '<p class="wod-quests-me">' + (b.me ? 'You: #' + b.me.rank + ' of ' + b.count + ' · ' + b.me.total.toLocaleString('en-US') : 'Your score today: ' + myTotal.toLocaleString('en-US')) + '</p>' +
        '<div class="wod-quests-actions">' + (online ? '<button type="button" class="wod-quests-all" data-quest-board>Full leaderboard</button>' : '') +
        '<button type="button" class="wod-quests-help" data-quest-help>How scores work</button></div>';
}

/** A day's short weekday name in the game's language (Mon, lun., 月…). */
function wodQuestWeekday(day) {
    try { return new Intl.DateTimeFormat(typeof wodI18n !== 'undefined' && wodI18n.lang || 'en', { weekday: 'short', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z')); }
    catch(_) { return day.slice(5); }
}
/** The week on the banner (from the relay's quest_board): last week's champion, kept all week, then who won each day
 *  so far and who leads the week. */
function wodQuestsWeekHtml(w) {
    if(!w || !Array.isArray(w.days) || w.days.length !== 7) return '';
    const c = w.champion, today = wodQuestDay(), lead = w.leader;
    let html = '';
    if(c && c.name) html += '<div class="wod-quests-champ" role="status"><span class="wod-quests-champ-icon" aria-hidden="true">🏆</span><p>' + (c.me
        ? '<strong>Congratulations, you are last week\'s champion!</strong> <span>' + (c.wins === 1 ? 'You had the top score on 1 day and won 100 gold.' : 'You had the top score on ' + c.wins + ' days and won 100 gold.') + '</span>'
        : '<strong>Congratulations to ' + wodQuestEsc(c.name) + '!</strong> <span>' + (c.wins === 1 ? 'Last week\'s champion, with the top score on 1 day. They won 100 gold.' : 'Last week\'s champion, with the top score on ' + c.wins + ' days. They won 100 gold.') + '</span>') +
        '</p></div>';
    html += '<div class="wod-quests-week-head"><h3>This week</h3>' + (lead && lead.name ? '<span class="wod-quests-week-lead">' + (lead.me
        ? (lead.wins === 1 ? 'You lead with 1 day' : 'You lead with ' + lead.wins + ' days')
        : (lead.wins === 1 ? wodQuestEsc(lead.name) + ' leads with 1 day' : wodQuestEsc(lead.name) + ' leads with ' + lead.wins + ' days')) + '</span>' : '') + '</div>' +
        '<p class="wod-quests-prize wod-quests-week-prize">' + WOD_QUEST_WEEK_PRIZE_TEXT + '</p><ol class="wod-quests-week">' + w.days.map(d => {
            const when = d.day === today ? 'today' : d.day < today ? 'done' : 'later';
            const who = '<span class="who">' + (d.name ? '<span class="name" data-no-i18n>' + wodQuestEsc(d.name) + '</span>' + (d.live ? '<span class="wod-quests-week-now">so far</span>' : '')
                : when === 'today' ? '<span class="name none">No scores yet</span>' : '<span class="name none" data-no-i18n>' + (when === 'done' ? '—' : '') + '</span>') + '</span>';
            return '<li class="' + when + (d.me ? ' me' : '') + '"><span class="day" data-no-i18n>' + wodQuestEsc(wodQuestWeekday(d.day)) + '</span>' + who +
                '<span class="score" data-no-i18n>' + (d.name && d.total ? d.total.toLocaleString('en-US') : '') + '</span></li>';
        }).join('') + '</ol>';
    return html;
}

/** Play: opens what the quest needs, set up for it where that helps. */
async function wodQuestGo(id) {
    const s = wodQuestsToday(), q = s && s.quests.find(x => x.id === id), t = q && WOD_QUEST_BY_KEY[q.key];
    if(!t) return;
    const set = t.setup(q);
    if(set.campaign) { showPanel('campaign'); return; }
    if(set.mission) {
        _wodMissionListTab = set.store ? 'store' : 'campaign';
        showPanel('missions');
        await wodRefreshMissionsPanel();
        const entry = wodFindMissionEntryById(set.mission);
        if(entry) { wodSelectMissionEntry(entry); document.querySelector('#wodMissionList [data-mission-id="' + set.mission + '"]')?.scrollIntoView({ block: 'nearest' }); }
        return;
    }
    showPanel('setup');
    for(const [id, v] of [['setupAiDifficulty', set.difficulty], ['setupMapShape', set.shape], ['setupMapSize', set.size], ['setupAI', set.ai != null ? String(set.ai) : null],
        ['setupGamePeriod', set.era], ['setupVictoryMode', set.victory]]) {
        const el = document.getElementById(id);
        if(el && v != null && [...el.options].some(o => o.value === v)) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
    }
}

/** A popup over the main menu (the changelog's look): the full leaderboard, or how scores work. */
function wodQuestsDialog(id, titleId, title) {
    let dlg = document.getElementById(id);
    if(!dlg) {
        dlg = document.createElement('div');
        dlg.id = id;
        dlg.className = 'wod-changelog-popup wod-quest-dlg';
        dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-labelledby', titleId);
        dlg.innerHTML = '<div class="wod-changelog-popup-backdrop" data-quest-close></div><div class="wod-changelog-popup-card"><div class="wod-changelog-popup-head"><h2 id="' + titleId + '">' + title + '</h2>' +
            '<button type="button" class="wod-changelog-close" data-quest-close>Close</button></div><div class="wod-changelog-popup-body wod-quest-board-full"></div></div>';
        document.getElementById('mainMenu').appendChild(dlg);
        dlg.addEventListener('click', ev => { if(ev.target.closest('[data-quest-close]')) dlg.classList.add('hidden'); });
    }
    dlg.classList.remove('hidden');
    return dlg;
}
const wodQuestRulesHtml = () => '<ul class="wod-quests-rules">' + WOD_QUEST_SCORE_RULES.map((t, i) => '<li' + (i >= WOD_QUEST_SCORE_RULES.length - 2 ? ' class="prize"' : '') + '>' + wodQuestEsc(t) + '</li>').join('') + '</ul>';
function wodQuestsShowBoardDialog() {
    wodQuestsDialog('wodQuestBoardDlg', 'wodQuestBoardTitle', 'Today\'s leaderboard');
    wodQuestBoard.full = true;
    wodQuestsRenderBoardDialog();
    wodQuestsRequestBoard(true);
}
function wodQuestsShowHelpDialog() {
    wodQuestsDialog('wodQuestHelpDlg', 'wodQuestHelpTitle', 'How scores work').querySelector('.wod-quest-board-full').innerHTML = wodQuestRulesHtml();
}
function wodQuestsRenderBoardDialog() {
    const body = document.querySelector('#wodQuestBoardDlg .wod-quest-board-full');
    if(!body) return;
    const b = wodQuestBoard;
    body.innerHTML = '<p class="wod-quests-prize">' + WOD_QUEST_PRIZE_TEXT + '</p>' +
        (b.top.length ? '<ol class="wod-quests-rows wod-quests-rows--full">' + b.top.map(r => '<li' + (r.me ? ' class="me"' : '') + '><span class="rank">' + r.rank + '</span><span class="name">' + wodQuestEsc(r.name) + '</span><span class="score">' + r.total.toLocaleString('en-US') + '</span></li>').join('') + '</ol>'
            : '<p class="wod-quests-note">No scores yet today.</p>') +
        (b.me ? '<p class="wod-quests-me">You: #' + b.me.rank + ' of ' + b.count + ' · ' + b.me.total.toLocaleString('en-US') + '</p>' : '') +
        '<h3 class="wod-quests-rules-head">How scores work</h3>' + wodQuestRulesHtml();
}

(function wodQuestsWire() {
    const box = document.getElementById('wodQuests');
    if(!box) return;
    box.addEventListener('click', ev => {
        const go = ev.target.closest('[data-quest-go]');
        if(go) { void wodQuestGo(go.dataset.questGo); return; }
        if(ev.target.closest('[data-quest-board]')) { wodQuestsShowBoardDialog(); return; }
        if(ev.target.closest('[data-quest-help]')) wodQuestsShowHelpDialog();
    });
})();
// The day's prize (server/index.js payQuestPrizes): a Steam player's gold is already in their Steam wallet (the relay sends
// it), anyone else's is added here.
window.addEventListener('wod-mp-QuestPrize', ev => {
    const d = ev.detail || {}, gold = Math.max(0, d.gold | 0), count = Math.max(1, d.count | 0);
    if(!gold) return;
    if((d.wallet || d.profile) && typeof wodCmApplyWallet === 'function') wodCmApplyWallet(d);
    else wodGrantGold(gold);
    if(d.week) showNotification(count === 1 ? 'You were the daily quest champion of the week. You won ' + gold + ' gold.'
        : 'You were the daily quest champion of ' + count + ' weeks. You won ' + gold + ' gold.', 'success');
    else showNotification(count === 1 ? 'You finished a day at the top of the daily quest leaderboard. You won ' + gold + ' gold.'
        : 'You finished ' + count + ' days at the top of the daily quest leaderboard. You won ' + gold + ' gold.', 'success');
    wodQuestsRequestBoard();
});
window.addEventListener('wod-mp-QuestBoard', ev => {
    const d = ev.detail || {};
    // (the relay's record of which quests this player finished today: one finished on another device is done here too,
    // without paying its gold twice)
    const s = wodProgress && wodProgress.dailyQuests;
    if(s && d.day === s.day && d.me && d.me.quests) for(const [id, sc] of Object.entries(d.me.quests)) {
        if(!s.quests.some(q => q.id === id)) continue;
        s.done[id] = true;
        if((sc | 0) > (s.best[id] || 0)) s.best[id] = sc | 0;
        if((sc | 0) > (s.sent[id] || 0)) s.sent[id] = sc | 0;
    }
    Object.assign(wodQuestBoard, { day: String(d.day || ''), top: Array.isArray(d.top) ? d.top : [], count: d.count | 0, me: d.me || null, week: d.week || null, at: Date.now() });
    wodQuestsRender();
    if(document.getElementById('wodQuestBoardDlg') && !document.getElementById('wodQuestBoardDlg').classList.contains('hidden')) wodQuestsRenderBoardDialog();
});
// (on the menu: scores not yet sent go up, the board and the countdown stay fresh)
window.addEventListener('wod-mp-Registered', () => setTimeout(() => { wodQuestsSendScores(); wodQuestsRequestBoard(); }, 0));
setInterval(() => {
    if(typeof gameState === 'undefined' || gameState !== 'MENU' || document.getElementById('mainMenu')?.classList.contains('hidden')) return;
    wodQuestsSendScores();
    if(Date.now() - wodQuestBoard.at > 60000) wodQuestsRequestBoard();
    wodQuestsRender();
}, 15000);
setTimeout(() => wodQuestsRender(), 0);
