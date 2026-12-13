'use strict';
// Daily quest leaderboards by day, for the admin tab (server/admin.js). Player profiles keep only their latest day's
// scores (server/profiles.js), so a day's board is gone once its players score on a later day. This keeps each day's
// board as it stood when it ended: index.js saves the latest day's board once a minute and just before the first score
// of a new day replaces any of it. The DAYS_KEPT newest days are kept, ROWS_KEPT players each.
// Kept in Postgres (game_quest_history, one row) when DATABASE_URL is set, else WOD_DATA_DIR/quest-history.json.
const fs = require('fs'), path = require('path');

const DAYS_KEPT = 40, ROWS_KEPT = 25;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/, QUEST_ID_RE = /^q[123]_[a-z0-9_]{1,44}$/;

function createQuestHistory({ dataDir, pool, now = Date.now, log = console.warn }) {
    let state = { days: {} };
    let saveTimer = null, dirty = false;
    const file = path.join(dataDir, 'quest-history.json');

    const int = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v)) || 0));
    function cleanRow(r) {
        if(!r || typeof r !== 'object' || typeof r.playerId !== 'string') return null;
        const quests = {};
        for(const [k, s] of Object.entries(r.quests || {}).slice(0, 3)) if(QUEST_ID_RE.test(k)) quests[k] = int(s, 50000);
        return { playerId: r.playerId.slice(0, 20), total: int(r.total, 150000), at: int(r.at, Number.MAX_SAFE_INTEGER), quests };
    }
    function normalize(d) {
        const out = { days: {} };
        for(const [day, v] of Object.entries((d && d.days) || {})) {
            if(!DAY_RE.test(day) || !v || !Array.isArray(v.rows)) continue;
            out.days[day] = { players: int(v.players, 1e7), savedAt: int(v.savedAt, Number.MAX_SAFE_INTEGER), rows: v.rows.map(cleanRow).filter(Boolean).slice(0, ROWS_KEPT) };
        }
        return out;
    }
    async function init() {
        try {
            if(pool) {
                await pool.query('CREATE TABLE IF NOT EXISTS game_quest_history (id TEXT PRIMARY KEY, data JSONB NOT NULL)');
                const r = await pool.query("SELECT data FROM game_quest_history WHERE id = 'all'");
                if(r.rows[0]) state = normalize(r.rows[0].data);
            } else if(fs.existsSync(file)) state = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
        } catch(e) { log('[quest-history] could not load:', e.message); }
    }
    async function writeNow() {
        if(!dirty) return;
        dirty = false;
        const text = JSON.stringify(state);
        try {
            if(pool) await pool.query("INSERT INTO game_quest_history (id, data) VALUES ('all', $1) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data", [text]);
            else {
                fs.mkdirSync(dataDir, { recursive: true });
                const tmp = file + '.tmp';
                fs.writeFileSync(tmp, text);
                // (Windows can refuse the rename while the old file is open somewhere: then write it in place)
                try { fs.renameSync(tmp, file); } catch(_) { fs.writeFileSync(file, text); }
            }
        } catch(e) { dirty = true; log('[quest-history] save failed:', e.message); }
    }
    function saveSoon() {
        dirty = true;
        if(saveTimer) return;
        saveTimer = setTimeout(() => { saveTimer = null; void writeNow(); }, 1500);
        if(saveTimer.unref) saveTimer.unref();
    }
    /** A day's board (server/profiles.js dailyQuestRows: highest first) and how many players scored that day. Saved only
     *  when it changed. */
    function saveDay(day, rows, players) {
        if(!DAY_RE.test(day) || !Array.isArray(rows)) return;
        const kept = rows.slice(0, ROWS_KEPT).map(cleanRow).filter(Boolean), old = state.days[day];
        if(old && old.players === players && JSON.stringify(old.rows) === JSON.stringify(kept)) return;
        state.days[day] = { players: int(players, 1e7), savedAt: now(), rows: kept };
        const days = Object.keys(state.days).sort();
        for(const d of days.slice(0, Math.max(0, days.length - DAYS_KEPT))) delete state.days[d];
        saveSoon();
    }
    /** The saved board of a day, or null. */
    function day(d) { const v = state.days[d]; return v ? { players: v.players, savedAt: v.savedAt, rows: v.rows.map(r => ({ ...r, quests: { ...r.quests } })) } : null; }
    async function flush() { if(saveTimer) { clearTimeout(saveTimer); saveTimer = null; } await writeNow(); }
    return { init, saveDay, day, flush };
}

module.exports = { createQuestHistory, ROWS_KEPT };
