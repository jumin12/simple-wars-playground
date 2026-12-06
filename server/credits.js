'use strict';
// Supporters in the game's credits: a player who bought the Supporter Pack in the game (on Steam; not the old Supporter
// Pack) may put one name in the credits, their player name or any name they like (checked by server/name-filter.js),
// and change it later. The game shows the list on its Credits screen. An admin can see the list and take a name out.
// Kept in Postgres (game_credits) when DATABASE_URL is set, else WOD_DATA_DIR/credits.json.
const fs = require('fs'), path = require('path');
const { checkCreditName } = require('./name-filter');

const CHANGE_GAP_MS = 20000;

function createCredits({ dataDir, pool, now = Date.now, log = console.warn }) {
    const entries = new Map();      // playerId -> { playerId, steamId, name, at, changedAt }
    const file = path.join(dataDir, 'credits.json');
    let saveTimer = null;

    async function init() {
        try {
            if(pool) {
                await pool.query('CREATE TABLE IF NOT EXISTS game_credits (player_id TEXT PRIMARY KEY, data JSONB NOT NULL)');
                for(const r of (await pool.query('SELECT player_id, data FROM game_credits')).rows) entries.set(r.player_id, r.data);
            } else if(fs.existsSync(file)) {
                for(const e of JSON.parse(fs.readFileSync(file, 'utf8')).entries || []) if(e && e.playerId) entries.set(e.playerId, e);
            }
        } catch(e) { log('[credits] could not load:', e.message); }
    }
    function saveFileSoon() {
        if(pool || saveTimer) return;
        saveTimer = setTimeout(() => { saveTimer = null; writeFile(); }, 1000);
        if(saveTimer.unref) saveTimer.unref();
    }
    function writeFile() {
        try {
            fs.mkdirSync(dataDir, { recursive: true });
            const text = JSON.stringify({ entries: [...entries.values()] }), tmp = file + '.tmp';
            fs.writeFileSync(tmp, text);
            try { fs.renameSync(tmp, file); } catch(_) { fs.writeFileSync(file, text); }
        } catch(e) { log('[credits] save failed:', e.message); }
    }
    async function store(pid) {
        const e = entries.get(pid);
        if(!pool) { saveFileSoon(); return; }
        if(e) await pool.query('INSERT INTO game_credits (player_id, data) VALUES ($1, $2) ON CONFLICT (player_id) DO UPDATE SET data = EXCLUDED.data', [pid, JSON.stringify(e)]);
        else await pool.query('DELETE FROM game_credits WHERE player_id = $1', [pid]);
    }
    /** The names shown in the credits, the first supporters first. */
    function list() { return [...entries.values()].sort((a, b) => a.at - b.at).map(e => e.name); }
    function get(pid) { const e = entries.get(pid); return e ? { name: e.name, at: e.at } : null; }
    /** Puts (or changes) a supporter's name. The caller has checked they have the Supporter Pack. */
    async function set(pid, steamId, raw) {
        const v = checkCreditName(raw);
        if(!v.ok) return v;
        const cur = entries.get(pid), t = now();
        if(cur && cur.name === v.name) return { ok: true, name: v.name };
        if(cur && t - (cur.changedAt || 0) < CHANGE_GAP_MS) return { ok: false, msg: 'Wait a few seconds before changing your name again.' };
        entries.set(pid, { playerId: pid, steamId: String(steamId || ''), name: v.name, at: cur ? cur.at : t, changedAt: t });
        await store(pid);
        return { ok: true, name: v.name };
    }
    async function remove(pid) {
        const e = entries.get(pid);
        if(!e) return null;
        entries.delete(pid);
        await store(pid);
        return e;
    }
    function adminList() { return [...entries.values()].sort((a, b) => a.at - b.at).map(e => ({ playerId: e.playerId, name: e.name, at: e.at, steam: !!e.steamId })); }
    function flush() { if(saveTimer) { clearTimeout(saveTimer); saveTimer = null; writeFile(); } }
    return { init, list, get, set, remove, adminList, flush };
}

module.exports = { createCredits };
