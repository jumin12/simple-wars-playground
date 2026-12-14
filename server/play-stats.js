'use strict';
// Play stats for the admin tab's Play stats view (server/admin.js): how many people play, how new players get on in
// their first days (their name, the tutorial, a first match, coming back), what they play and how their matches end.
// Only a game with "Share anonymous usage stats" on (Settings, Privacy) sends play events (js/play-stats.js), and the
// relay keeps daily totals. No names, chat or match contents: a player is known here only by a salted hash of their
// player ID. A day's hashes are kept for a week (to count each player once a day and once a week), and a new player's
// first day and steps for two weeks (to see whether they came back); after that only the totals are left.
// Kept in Postgres (game_play_stats, one row) when DATABASE_URL is set, else WOD_DATA_DIR/play-stats.json.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const DAY_MS = 86400000;
const KEEP_DAYS = 120;                 // daily totals kept
const KEEP_SEEN_DAYS = 8;              // a day's player hashes kept (for the week's players)
const COHORT_DAYS = 14;                // a new player's first day and steps kept
const MAX_EVENTS_PER_PLAYER_DAY = 300; // events counted from one player in a day
const MAX_MISSIONS_PER_DAY = 300;      // different missions counted in a day
const EVENTS = new Set(['session', 'named', 'tutorial_start', 'tutorial_done', 'tutorial_skip', 'tutorial_quit', 'match_start', 'match_end']);
const MODES = ['skirmish', 'campaign', 'mission', 'custom', 'tutorial', 'multiplayer', 'clan_war'];
const RESULTS = new Set(['win', 'loss', 'surrender', 'quit']);
// a new player's steps, once each
const STEP = { named: 1, tutorial_start: 2, tutorial_done: 4, tutorial_skip: 8, first_match: 16, first_finish: 32 };
const STEP_FIELD = { named: 'named', tutorial_start: 'tutorialStart', tutorial_done: 'tutorialDone', tutorial_skip: 'tutorialSkip', first_match: 'firstMatch', first_finish: 'firstFinish' };
// how long a match had lasted when the player quit (minutes)
const QUIT_BUCKETS = [[1, '0-1'], [3, '1-3'], [5, '3-5'], [10, '5-10'], [20, '10-20'], [Infinity, '20+']];
// where players leave the tutorial (since 2026-12-14): the step (an id from js/tutorial.js) and how they left it
const TUTORIAL_HOWS = ['skip', 'menu', 'closed', 'lost'];
const TUTORIAL_STEP_RE = /^[a-z][a-z0-9_-]{0,23}$/;
const MAX_TUTORIAL_STEPS_PER_DAY = 40;
const LANG_RE = /^[a-z]{2}(-[A-Za-z0-9]{2,3})?$/;
const MISSION_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const dayIndex = t => Math.floor(t / DAY_MS);
const dayKey = i => new Date(i * DAY_MS).toISOString().slice(0, 10);
const keyIndex = k => dayIndex(Date.parse(k + 'T00:00:00Z'));
function emptyFunnel() { return { joined: 0, named: 0, tutorialStart: 0, tutorialDone: 0, tutorialSkip: 0, firstMatch: 0, firstFinish: 0, back1: 0, back7: 0 }; }
function emptyDay() {
    return { active: 0, newPlayers: 0, steam: 0, web: 0, sessions: 0, tutorial: { start: 0, done: 0, skip: 0 }, tutorialLeft: {}, modes: {}, missions: {}, quitAt: {}, funnel: emptyFunnel(), seen: {}, langs: {} };
}
const emptyLeft = () => ({ skip: 0, menu: 0, closed: 0, lost: 0 });
const emptyMode = () => ({ started: 0, win: 0, loss: 0, surrender: 0, quit: 0, minutes: 0 });
const emptyMission = () => ({ started: 0, win: 0, loss: 0, quit: 0 });
const nonNeg = n => Math.max(0, Math.floor(Number(n) || 0));

function createPlayStats({ dataDir, pool, now = Date.now, log = console.warn }) {
    let state = { since: 0, salt: '', days: {}, cohort: {} };
    let saveTimer = null, dirty = false, lastPruned = -1;
    const file = path.join(dataDir, 'play-stats.json');

    function normalizeDay(d) {
        const out = emptyDay();
        if(!d || typeof d !== 'object') return out;
        for(const k of ['active', 'newPlayers', 'steam', 'web', 'sessions']) out[k] = nonNeg(d[k]);
        for(const k of ['start', 'done', 'skip']) out.tutorial[k] = nonNeg(d.tutorial && d.tutorial[k]);
        for(const [id, v] of Object.entries(d.tutorialLeft || {}).slice(0, MAX_TUTORIAL_STEPS_PER_DAY)) if(TUTORIAL_STEP_RE.test(id)) { const r = out.tutorialLeft[id] = emptyLeft(); for(const k of TUTORIAL_HOWS) r[k] = nonNeg(v && v[k]); }
        for(const k of Object.keys(out.funnel)) out.funnel[k] = nonNeg(d.funnel && d.funnel[k]);
        for(const [m, v] of Object.entries(d.modes || {})) if(MODES.includes(m)) { const r = out.modes[m] = emptyMode(); for(const k of Object.keys(r)) r[k] = nonNeg(v && v[k]); }
        for(const [id, v] of Object.entries(d.missions || {})) if(MISSION_RE.test(id)) { const r = out.missions[id] = emptyMission(); for(const k of Object.keys(r)) r[k] = nonNeg(v && v[k]); }
        for(const [, b] of QUIT_BUCKETS) if(d.quitAt && d.quitAt[b]) out.quitAt[b] = nonNeg(d.quitAt[b]);
        if(d.seen && typeof d.seen === 'object') for(const [h, n] of Object.entries(d.seen)) out.seen[h] = nonNeg(n);
        if(d.langs && typeof d.langs === 'object') for(const [h, l] of Object.entries(d.langs)) if(LANG_RE.test(String(l))) out.langs[h] = String(l);
        if(d.seenPruned) { out.seenPruned = true; out.langCounts = {}; for(const [l, n] of Object.entries(d.langCounts || {})) if(LANG_RE.test(l)) out.langCounts[l] = nonNeg(n); }
        return out;
    }
    function normalize(d) {
        const out = { since: Number(d && d.since) || 0, salt: String((d && d.salt) || ''), days: {}, cohort: {} };
        for(const [k, v] of Object.entries((d && d.days) || {})) if(/^\d{4}-\d{2}-\d{2}$/.test(k)) out.days[k] = normalizeDay(v);
        for(const [h, c] of Object.entries((d && d.cohort) || {})) if(c && Number.isFinite(+c.d)) out.cohort[h] = { d: +c.d, s: c.s | 0, b1: c.b1 ? 1 : 0, b7: c.b7 ? 1 : 0 };
        return out;
    }
    async function init() {
        try {
            if(pool) {
                await pool.query('CREATE TABLE IF NOT EXISTS game_play_stats (id TEXT PRIMARY KEY, data JSONB NOT NULL)');
                const r = await pool.query("SELECT data FROM game_play_stats WHERE id = 'all'");
                if(r.rows[0]) state = normalize(r.rows[0].data);
            } else if(fs.existsSync(file)) state = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
        } catch(e) { log('[play-stats] could not load:', e.message); }
        if(!state.salt) state.salt = crypto.randomBytes(16).toString('hex');
        if(!state.since) state.since = now();
        prune();
        saveSoon();
    }
    async function writeNow() {
        if(!dirty) return;
        dirty = false;
        const text = JSON.stringify(state);
        try {
            if(pool) await pool.query("INSERT INTO game_play_stats (id, data) VALUES ('all', $1) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data", [text]);
            else {
                fs.mkdirSync(dataDir, { recursive: true });
                const tmp = file + '.tmp';
                fs.writeFileSync(tmp, text);
                // (Windows can refuse the rename while the old file is open somewhere: then write it in place)
                try { fs.renameSync(tmp, file); } catch(_) { fs.writeFileSync(file, text); }
            }
        } catch(e) { dirty = true; log('[play-stats] save failed:', e.message); }
    }
    function saveSoon() {
        dirty = true;
        if(saveTimer) return;
        saveTimer = setTimeout(() => { saveTimer = null; void writeNow(); }, 1500);
        if(saveTimer.unref) saveTimer.unref();
    }
    // Old days lose their player hashes (their languages kept as counts), older ones go; new players leave the cohort.
    function prune() {
        const today = dayIndex(now());
        if(today === lastPruned) return;
        lastPruned = today;
        for(const [k, d] of Object.entries(state.days)) {
            const age = today - keyIndex(k);
            if(age > KEEP_DAYS) { delete state.days[k]; continue; }
            if(age >= KEEP_SEEN_DAYS && !d.seenPruned) {
                const counts = {};
                for(const l of Object.values(d.langs)) counts[l] = (counts[l] | 0) + 1;
                d.seen = {}; d.langs = {}; d.langCounts = counts; d.seenPruned = true;
            }
        }
        for(const [h, c] of Object.entries(state.cohort)) if(today - c.d >= COHORT_DAYS) delete state.cohort[h];
    }
    const hashOf = pid => crypto.createHash('sha256').update(state.salt + ':' + pid).digest('hex').slice(0, 20);
    function dayRec(i) { const k = dayKey(i); return state.days[k] || (state.days[k] = emptyDay()); }
    function step(c, name) {
        if(!c || (c.s & STEP[name])) return;
        c.s |= STEP[name];
        dayRec(c.d).funnel[STEP_FIELD[name]]++;
    }

    /** One play event from a registered player. e: session (lang), named, tutorial_start / _done / _skip, tutorial_quit
     *  (step, how: skip, menu, closed or lost), match_start (mode, mission), match_end (mode, mission, result, minutes).
     *  steam: the player has a Steam account; createdAt: when their profile was made (a profile made today is a new
     *  player). False when it was not counted. */
    function event({ playerId, e, mode, mission, result, minutes, lang, steam, createdAt, step: tutStep, how }) {
        if(!playerId || !EVENTS.has(e)) return false;
        prune();
        const t = now(), today = dayIndex(t), d = dayRec(today), h = hashOf(String(playerId));
        if((d.seen[h] | 0) >= MAX_EVENTS_PER_PLAYER_DAY) return false;
        if(!d.seen[h]) {
            d.active++;
            d[steam ? 'steam' : 'web']++;
            // (a profile made today, since the counting began, is a new player: their steps are followed for two weeks)
            const made = Number(createdAt) || 0;
            if(!state.cohort[h] && made >= state.since - DAY_MS && dayIndex(made) === today) {
                state.cohort[h] = { d: today, s: 0, b1: 0, b7: 0 };
                d.newPlayers++;
                d.funnel.joined++;
            }
        }
        d.seen[h] = (d.seen[h] | 0) + 1;
        const c = state.cohort[h];
        if(c) {
            const age = today - c.d;
            if(age === 1 && !c.b1) { c.b1 = 1; dayRec(c.d).funnel.back1++; }
            if(age >= 7 && age < COHORT_DAYS && !c.b7) { c.b7 = 1; dayRec(c.d).funnel.back7++; }
        }
        if(e === 'session') {
            d.sessions++;
            if(LANG_RE.test(String(lang || ''))) d.langs[h] = String(lang);
        } else if(e === 'named') step(c, 'named');
        else if(e === 'tutorial_start') { d.tutorial.start++; step(c, 'tutorial_start'); }
        else if(e === 'tutorial_done') { d.tutorial.done++; step(c, 'tutorial_done'); }
        else if(e === 'tutorial_skip') { d.tutorial.skip++; step(c, 'tutorial_skip'); }
        else if(e === 'tutorial_quit') {
            const id = TUTORIAL_STEP_RE.test(String(tutStep || '')) ? String(tutStep) : 'other';
            const row = d.tutorialLeft[id] || (Object.keys(d.tutorialLeft).length < MAX_TUTORIAL_STEPS_PER_DAY ? (d.tutorialLeft[id] = emptyLeft()) : null);
            if(row) row[TUTORIAL_HOWS.includes(how) ? how : 'menu']++;
        }
        else {
            const m = MODES.includes(mode) ? mode : 'skirmish';
            const row = d.modes[m] || (d.modes[m] = emptyMode());
            const id = m === 'mission' && MISSION_RE.test(String(mission || '')) ? String(mission) : '';
            const mis = id ? (d.missions[id] || (Object.keys(d.missions).length < MAX_MISSIONS_PER_DAY ? (d.missions[id] = emptyMission()) : null)) : null;
            if(e === 'match_start') {
                row.started++;
                if(mis) mis.started++;
                if(m !== 'tutorial') step(c, 'first_match');
            } else {
                const r = RESULTS.has(result) ? result : 'loss', mins = Math.min(600, Math.max(0, Number(minutes) || 0));
                row[r]++;
                row.minutes += Math.round(mins);
                if(mis) mis[r === 'surrender' ? 'loss' : r]++;
                if(r === 'quit') { const b = QUIT_BUCKETS.find(([max]) => mins < max)[1]; d.quitAt[b] = (d.quitAt[b] | 0) + 1; }
                else if(m !== 'tutorial') step(c, 'first_finish');
            }
        }
        saveSoon();
        return true;
    }

    /** The totals for the admin tab: the last days (newest first), the last 7 days together, and the new players of
     *  the last two weeks, day by day, with how far they got. */
    function report() {
        prune();
        const today = dayIndex(now()), rows = [], week = { players: 0, newPlayers: 0, sessions: 0, langs: {}, modes: {}, missions: {}, quitAt: {}, tutorial: { start: 0, done: 0, skip: 0 } };
        const weekSeen = new Set(), weekLangs = new Map();
        for(let i = 0; i < 30; i++) {
            const k = dayKey(today - i), d = state.days[k];
            if(!d) { rows.push({ day: k, active: 0, newPlayers: 0, steam: 0, web: 0, started: 0, finished: 0, quit: 0, tutorialStart: 0, tutorialDone: 0, tutorialSkip: 0 }); continue; }
            let started = 0, finished = 0, quit = 0;
            for(const m of Object.values(d.modes)) { started += m.started; finished += m.win + m.loss + m.surrender; quit += m.quit; }
            rows.push({ day: k, active: d.active, newPlayers: d.newPlayers, steam: d.steam, web: d.web, started, finished, quit, tutorialStart: d.tutorial.start, tutorialDone: d.tutorial.done, tutorialSkip: d.tutorial.skip });
            if(i >= 7) continue;
            for(const h of Object.keys(d.seen)) weekSeen.add(h);
            // (a player's language: the newest day they said it)
            for(const [h, l] of Object.entries(d.langs)) if(!weekLangs.has(h)) weekLangs.set(h, l);
            week.newPlayers += d.newPlayers; week.sessions += d.sessions;
            for(const k2 of ['start', 'done', 'skip']) week.tutorial[k2] += d.tutorial[k2];
            for(const [m, v] of Object.entries(d.modes)) { const w = week.modes[m] || (week.modes[m] = emptyMode()); for(const f of Object.keys(w)) w[f] += v[f]; }
            for(const [b, n] of Object.entries(d.quitAt)) week.quitAt[b] = (week.quitAt[b] | 0) + n;
        }
        week.players = weekSeen.size;
        for(const l of weekLangs.values()) week.langs[l] = (week.langs[l] | 0) + 1;
        // (missions over the last 30 days, the most played first)
        const missions = {};
        for(let i = 0; i < 30; i++) {
            const d = state.days[dayKey(today - i)];
            if(d) for(const [id, v] of Object.entries(d.missions)) { const w = missions[id] || (missions[id] = emptyMission()); for(const f of Object.keys(w)) w[f] += v[f]; }
        }
        // (where players left the tutorial over the last 30 days: the game puts the steps in order)
        const tutorialLeft = {};
        for(let i = 0; i < 30; i++) {
            const d = state.days[dayKey(today - i)];
            if(d) for(const [id, v] of Object.entries(d.tutorialLeft)) { const w = tutorialLeft[id] || (tutorialLeft[id] = emptyLeft()); for(const f of TUTORIAL_HOWS) w[f] += v[f]; }
        }
        const missionList = Object.entries(missions).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.started - a.started || a.id.localeCompare(b.id)).slice(0, 60);
        // (the new players of the last 30 days, by the day they joined: their steps stay counted after their hashes go)
        const funnel = [];
        for(let i = 0; i < 30; i++) {
            const d = state.days[dayKey(today - i)];
            funnel.push({ day: dayKey(today - i), age: i, ...(d ? d.funnel : emptyFunnel()) });
        }
        return { since: state.since, today: dayKey(today), days: rows, week, missions: missionList, funnel, modes: MODES, quitBuckets: QUIT_BUCKETS.map(b => b[1]), tutorialLeft, tutorialHows: TUTORIAL_HOWS };
    }
    async function flush() { if(saveTimer) { clearTimeout(saveTimer); saveTimer = null; } await writeNow(); }
    return { init, event, report, flush, _state: () => state };
}

module.exports = { createPlayStats, DAY_MS };
