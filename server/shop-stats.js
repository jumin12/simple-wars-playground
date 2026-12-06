'use strict';
// Shop statistics for the admin tab (server/admin.js): what players buy with their gold. Every gold purchase the relay
// makes (a game's shop_purchase, or the Steam game's own /api/steam/spend) is counted per item: how many times, how much
// gold and by how many players; the newest LOG_KEPT purchases are kept in a log. Purchases from before this was kept
// are not in the counts, so the report also says how many players own each item (from their profiles).
// Kept in Postgres (game_shop_stats, one row) when DATABASE_URL is set, else WOD_DATA_DIR/shop-stats.json.
// Community maps (kind cmap) are counted per map, with its name (label).
// The gold packs (real money) are not counted here: they come from the Steam orders themselves
// (server/commerce-http.js orderStats).
const fs = require('fs'), path = require('path');

const LOG_KEPT = 300;
const KINDS = new Set(['skin', 'skin_bulk', 'visual', 'map', 'cmap']);

function createShopStats({ dataDir, pool, now = Date.now, log = console.warn }) {
    let state = { since: 0, items: {}, log: [] };
    let saveTimer = null, dirty = false;
    const file = path.join(dataDir, 'shop-stats.json');

    function normalize(d) {
        const out = { since: Number(d && d.since) || 0, items: {}, log: [] };
        for(const [key, it] of Object.entries((d && d.items) || {})) {
            if(!it || !KINDS.has(it.kind)) continue;
            out.items[key] = { kind: it.kind, id: String(it.id || '').slice(0, 80), count: it.count | 0, gold: it.gold | 0,
                buyers: it.buyers && typeof it.buyers === 'object' ? it.buyers : {}, last: Number(it.last) || 0, ...(it.label ? { label: String(it.label).slice(0, 60) } : {}) };
        }
        if(Array.isArray(d && d.log)) out.log = d.log.slice(0, LOG_KEPT);
        return out;
    }
    async function init() {
        try {
            if(pool) {
                await pool.query('CREATE TABLE IF NOT EXISTS game_shop_stats (id TEXT PRIMARY KEY, data JSONB NOT NULL)');
                const r = await pool.query("SELECT data FROM game_shop_stats WHERE id = 'all'");
                if(r.rows[0]) state = normalize(r.rows[0].data);
            } else if(fs.existsSync(file)) state = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
        } catch(e) { log('[shop-stats] could not load:', e.message); }
        if(!state.since) { state.since = now(); saveSoon(); }
    }
    async function writeNow() {
        if(!dirty) return;
        dirty = false;
        const text = JSON.stringify(state);
        try {
            if(pool) await pool.query("INSERT INTO game_shop_stats (id, data) VALUES ('all', $1) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data", [text]);
            else {
                fs.mkdirSync(dataDir, { recursive: true });
                const tmp = file + '.tmp';
                fs.writeFileSync(tmp, text);
                // (Windows can refuse the rename while the old file is open somewhere: then write it in place)
                try { fs.renameSync(tmp, file); } catch(_) { fs.writeFileSync(file, text); }
            }
        } catch(e) { dirty = true; log('[shop-stats] save failed:', e.message); }
    }
    function saveSoon() {
        dirty = true;
        if(saveTimer) return;
        saveTimer = setTimeout(() => { saveTimer = null; void writeNow(); }, 1500);
        if(saveTimer.unref) saveTimer.unref();
    }
    /** One gold purchase: kind skin / skin_bulk / visual / map / cmap, the item (or the section of a bulk purchase), the
     * gold, and for a community map its name (label). */
    function record({ playerId, name, kind, itemId, cost, label }) {
        if(!KINDS.has(kind) || !itemId) return;
        const id = String(itemId).slice(0, 80), key = kind + ':' + id, at = now();
        const it = state.items[key] || (state.items[key] = { kind, id, count: 0, gold: 0, buyers: {}, last: 0 });
        it.count++; it.gold += Math.max(0, cost | 0); it.last = at;
        if(label) it.label = String(label).slice(0, 60);
        if(playerId) it.buyers[playerId] = 1;
        state.log.unshift({ at, playerId: playerId || '', name: String(name || '').slice(0, 40), kind, id, cost: Math.max(0, cost | 0), ...(label ? { label: String(label).slice(0, 60) } : {}) });
        if(state.log.length > LOG_KEPT) state.log.length = LOG_KEPT;
        saveSoon();
    }
    /** The counts, for the admin tab: per item (without the buyers' IDs) and the newest purchases. */
    function report(logCount = 100) {
        const items = Object.values(state.items).map(it => ({ kind: it.kind, id: it.id, count: it.count, gold: it.gold, buyers: Object.keys(it.buyers).length, last: it.last, ...(it.label ? { label: it.label } : {}) }));
        const gold = items.reduce((a, it) => a + it.gold, 0), purchases = items.reduce((a, it) => a + it.count, 0);
        return { since: state.since, purchases, gold, items, log: state.log.slice(0, logCount) };
    }
    async function flush() { if(saveTimer) { clearTimeout(saveTimer); saveTimer = null; } await writeNow(); }
    return { init, record, report, flush };
}

module.exports = { createShopStats };
