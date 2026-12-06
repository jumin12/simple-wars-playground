'use strict';
// The shared map library: maps and scenarios players make in the Map Editor and publish for everyone, on the web and on
// Steam alike (js/map-library.js is the game's side). Each map keeps who made it, a short description, its era, how many
// factions it has, a small picture, a 1-5 star rating (one vote per player, changeable) and how many players have
// downloaded it (each player once). The map itself is stored gzipped as the game sent it.
// Maps cost gold (store-catalog.js communityMap: 100): a player buys each map once before downloading it, and its maker is
// owed a share (5 gold) of every sale, paid by the relay (server/index.js payMapEarnings). Players who downloaded a map
// before maps cost gold keep it. The sales are kept after a map is deleted, until its maker is paid.
// Storage: Postgres when the relay has a database (tables game_shared_maps, game_map_votes, game_map_downloads,
// game_map_purchases), else files under WOD_DATA_DIR/shared-maps. The list of maps (without the maps) is kept in memory
// for searching.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const { communityMap } = require('./store-catalog');

const MAX_GZ_BYTES = 6 * 1024 * 1024;          // a map as uploaded (gzipped)
const MAX_JSON_BYTES = 24 * 1024 * 1024;       // and unpacked
const MAX_MAPS_PER_PLAYER = 60;
const MAX_THUMB_CHARS = 120 * 1024;            // a small picture, as a data: URL
const PAGE_SIZE = 24;
// (a player publishes at most one map in this many ms)
const PUBLISH_GAP_MS = Math.max(0, parseInt(process.env.WOD_MAP_PUBLISH_GAP_MS || '15000', 10) || 0);
const ERAS = ['modern', 'napoleonic', 'medieval', 'ancient'];

function clean(text, max) { return String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }

function createMapLibrary({ dataDir, pool, now = Date.now }) {
    const metas = new Map();         // id -> meta (no map data)
    const votes = new Map();         // id -> Map(playerId -> stars)
    const downloaders = new Map();   // id -> Set(playerId)
    const dataCache = new Map();     // id -> Buffer (gz), a few recent ones
    const purchases = new Map();     // id -> Map(playerId -> { authorId, name, at, paid })
    const owed = new Set();          // makers with a sale not paid yet
    const dir = path.join(dataDir, 'shared-maps');
    let saveTimer = null;

    async function init() {
        if(pool) {
            await pool.query('CREATE TABLE IF NOT EXISTS game_shared_maps (map_id TEXT PRIMARY KEY, meta JSONB NOT NULL, data BYTEA NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
            await pool.query('CREATE TABLE IF NOT EXISTS game_map_votes (map_id TEXT NOT NULL, player_id TEXT NOT NULL, stars SMALLINT NOT NULL, PRIMARY KEY (map_id, player_id))');
            await pool.query('CREATE TABLE IF NOT EXISTS game_map_downloads (map_id TEXT NOT NULL, player_id TEXT NOT NULL, PRIMARY KEY (map_id, player_id))');
            await pool.query('CREATE TABLE IF NOT EXISTS game_map_purchases (map_id TEXT NOT NULL, player_id TEXT NOT NULL, author_id TEXT NOT NULL, map_name TEXT NOT NULL DEFAULT \'\', at BIGINT NOT NULL, paid BOOLEAN NOT NULL DEFAULT FALSE, PRIMARY KEY (map_id, player_id))');
            for(const r of (await pool.query('SELECT map_id, meta FROM game_shared_maps')).rows) metas.set(r.map_id, r.meta);
            for(const r of (await pool.query('SELECT map_id, player_id, stars FROM game_map_votes')).rows) voteMap(r.map_id).set(r.player_id, r.stars | 0);
            for(const r of (await pool.query('SELECT map_id, player_id FROM game_map_downloads')).rows) downloadSet(r.map_id).add(r.player_id);
            for(const r of (await pool.query('SELECT map_id, player_id, author_id, map_name, at, paid FROM game_map_purchases')).rows) keepPurchase(r.map_id, r.player_id, { authorId: r.author_id, name: r.map_name, at: Number(r.at) || 0, paid: !!r.paid });
        } else {
            try {
                const idx = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
                for(const m of idx.maps || []) if(m && m.id) metas.set(m.id, m);
                for(const [id, v] of Object.entries(idx.votes || {})) for(const [pid, s] of Object.entries(v)) voteMap(id).set(pid, s | 0);
                for(const [id, list] of Object.entries(idx.downloads || {})) for(const pid of list) downloadSet(id).add(pid);
                for(const [id, rows] of Object.entries(idx.purchases || {})) for(const [pid, p] of Object.entries(rows || {})) if(p && p.authorId) keepPurchase(id, pid, { authorId: String(p.authorId), name: String(p.name || ''), at: Number(p.at) || 0, paid: !!p.paid });
            } catch(_) {}
        }
        for(const id of metas.keys()) refreshCounts(id);
    }
    const voteMap = id => votes.get(id) || (votes.set(id, new Map()), votes.get(id));
    const downloadSet = id => downloaders.get(id) || (downloaders.set(id, new Set()), downloaders.get(id));
    function keepPurchase(id, playerId, row) {
        (purchases.get(id) || (purchases.set(id, new Map()), purchases.get(id))).set(playerId, row);
        if(!row.paid) owed.add(row.authorId);
    }
    const indexObject = () => ({ maps: [...metas.values()], votes: Object.fromEntries([...votes].map(([id, v]) => [id, Object.fromEntries(v)])), downloads: Object.fromEntries([...downloaders].map(([id, s]) => [id, [...s]])),
        purchases: Object.fromEntries([...purchases].map(([id, rows]) => [id, Object.fromEntries(rows)])) });
    function refreshCounts(id) {
        const m = metas.get(id);
        if(!m) return;
        const v = votes.get(id);
        m.ratingCount = v ? v.size : 0;
        m.ratingSum = v ? [...v.values()].reduce((a, b) => a + b, 0) : 0;
        m.downloads = downloaders.get(id) ? downloaders.get(id).size : 0;
        m.sales = purchases.get(id) ? purchases.get(id).size : 0;
    }
    function saveIndexSoon() {
        if(pool || saveTimer) return;
        saveTimer = setTimeout(() => {
            saveTimer = null;
            try {
                fs.mkdirSync(dir, { recursive: true });
                const text = JSON.stringify(indexObject()), tmp = path.join(dir, 'index.json.tmp');
                fs.writeFileSync(tmp, text);
                // (Windows can refuse the rename while the old file is open somewhere: then write it in place)
                try { fs.renameSync(tmp, path.join(dir, 'index.json')); } catch(_) { fs.writeFileSync(path.join(dir, 'index.json'), text); }
            } catch(e) { console.warn('[maps] save failed:', e.message); }
        }, 1500);
    }
    async function writeMeta(id) {
        if(pool) await pool.query('UPDATE game_shared_maps SET meta = $2 WHERE map_id = $1', [id, JSON.stringify(metas.get(id))]);
        else saveIndexSoon();
    }

    /** Whether a player may download a map: its maker, a player who bought it, or one who downloaded it before maps cost gold. */
    function owns(id, playerId) {
        const m = metas.get(String(id || ''));
        if(!m || !playerId) return false;
        return m.authorId === playerId || !!(purchases.get(m.id) && purchases.get(m.id).has(playerId)) || !!(downloaders.get(m.id) && downloaders.get(m.id).has(playerId));
    }
    /** What a player sees of a map in the list (author name filled in by the caller): its price, whether they own it, and
     * for its maker how often it was bought and the gold that earned. */
    function view(m, viewerId) {
        const v = votes.get(m.id), mine = !!viewerId && m.authorId === viewerId;
        return { price: communityMap.price, owned: owns(m.id, viewerId), ...(mine ? { sales: m.sales | 0, earned: (m.sales | 0) * communityMap.makerShare } : {}), id: m.id, name: m.name, description: m.description, kind: m.kind, era: m.era, players: m.players, cells: m.cells, authorId: m.authorId,
            createdAt: m.createdAt, downloads: m.downloads | 0, ratingCount: m.ratingCount | 0, rating: m.ratingCount ? Math.round(m.ratingSum / m.ratingCount * 10) / 10 : 0,
            myRating: viewerId && v ? v.get(viewerId) || 0 : 0, mine, thumb: m.thumb || '' };
    }

    /** One page of the library: search words (in name, description, author name), kind, era, faction count, sort. */
    function list(q, viewerId, nameOf) {
        const words = clean(q.query, 60).toLowerCase().split(' ').filter(Boolean);
        const kind = ['map', 'scenario'].includes(q.kind) ? q.kind : '', era = ERAS.includes(q.era) ? q.era : '', players = Math.max(0, Math.min(8, q.players | 0));
        let rows = [...metas.values()].filter(m => (!kind || m.kind === kind) && (!era || m.era === era) && (!players || m.players === players) && (!q.mine || m.authorId === viewerId));
        if(words.length) rows = rows.filter(m => { const hay = (m.name + ' ' + m.description + ' ' + nameOf(m.authorId)).toLowerCase(); return words.every(w => hay.includes(w)); });
        // (top rated: a few votes count for less than many, so one five-star vote does not top the list)
        const top = m => (m.ratingSum + 3 * 3) / ((m.ratingCount | 0) + 3);
        const sort = ['top', 'downloads', 'new'].includes(q.sort) ? q.sort : 'top';
        rows.sort(sort === 'new' ? (a, b) => b.createdAt - a.createdAt : sort === 'downloads' ? (a, b) => (b.downloads - a.downloads) || (b.createdAt - a.createdAt) : (a, b) => (top(b) - top(a)) || (b.downloads - a.downloads) || (b.createdAt - a.createdAt));
        const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE)), page = Math.max(0, Math.min(pages - 1, q.page | 0));
        return { total: rows.length, page, pages, pageSize: PAGE_SIZE, sort, items: rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(m => Object.assign(view(m, viewerId), { author: nameOf(m.authorId) })) };
    }

    /** Checks and keeps a new map (gz: the gzipped map JSON). Returns { ok, meta } or { ok: false, msg }. */
    async function publish(playerId, input, gz) {
        if(!playerId) return { ok: false, msg: 'Register your profile before publishing.' };
        if(!Buffer.isBuffer(gz) || !gz.length || gz.length > MAX_GZ_BYTES) return { ok: false, msg: 'That map is too large to publish (the limit is 6 MB packed).' };
        const own = [...metas.values()].filter(m => m.authorId === playerId);
        if(own.length >= MAX_MAPS_PER_PLAYER) return { ok: false, msg: 'You have published ' + MAX_MAPS_PER_PLAYER + ' maps, the most allowed. Delete one first.' };
        if(own.some(m => now() - m.createdAt < PUBLISH_GAP_MS)) return { ok: false, msg: 'Wait a moment before publishing another map.' };
        let data;
        try { data = JSON.parse(zlib.gunzipSync(gz, { maxOutputLength: MAX_JSON_BYTES }).toString('utf8')); }
        catch(_) { return { ok: false, msg: 'That map could not be read.' }; }
        if(!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.hexList) || !data.hexList.length || data.hexList.length > 120000 || !Array.isArray(data.cities))
            return { ok: false, msg: 'That is not a map made in the Map Editor.' };
        const name = clean(input.name, 48);
        if(name.length < 3) return { ok: false, msg: 'Give the map a name of at least three letters.' };
        const thumb = typeof input.thumb === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(input.thumb) && input.thumb.length <= MAX_THUMB_CHARS ? input.thumb : '';
        const owners = new Set((data.cities || []).map(c => c && (c.owner | 0)).filter(o => o > 0));
        const scenario = !!(data.mission && Array.isArray(data.mission.events) && data.mission.events.length);
        const id = 'm' + crypto.randomBytes(6).toString('hex');
        const meta = { id, name, description: clean(input.description, 400), kind: scenario ? 'scenario' : 'map', era: ERAS.includes(data.gamePeriod) ? data.gamePeriod : 'modern',
            players: Math.max(1, Math.min(8, owners.size || 2)), cells: data.hexList.length, authorId: playerId, createdAt: now(), downloads: 0, ratingSum: 0, ratingCount: 0, thumb };
        if(pool) await pool.query('INSERT INTO game_shared_maps (map_id, meta, data) VALUES ($1, $2, $3)', [id, JSON.stringify(meta), gz]);
        else { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, id + '.gz'), gz); }
        metas.set(id, meta);
        saveIndexSoon();
        return { ok: true, meta };
    }

    /** The gzipped map, or null; a registered player's first download of it counts. */
    async function download(id, playerId) {
        const m = metas.get(String(id || ''));
        if(!m) return null;
        let gz = dataCache.get(m.id);
        if(!gz) {
            if(pool) { const r = await pool.query('SELECT data FROM game_shared_maps WHERE map_id = $1', [m.id]); gz = r.rows[0] && r.rows[0].data; }
            else { try { gz = fs.readFileSync(path.join(dir, m.id + '.gz')); } catch(_) { gz = null; } }
            if(!gz) return null;
            dataCache.set(m.id, gz);
            if(dataCache.size > 24) dataCache.delete(dataCache.keys().next().value);
        }
        if(playerId && m.authorId !== playerId && !downloadSet(m.id).has(playerId)) {
            downloadSet(m.id).add(playerId);
            refreshCounts(m.id);
            if(pool) await pool.query('INSERT INTO game_map_downloads (map_id, player_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [m.id, playerId]);
            await writeMeta(m.id);
        }
        return { meta: m, gz };
    }

    /** Keeps that playerId bought map id (the caller took the gold). Returns the map, or null when it is gone. */
    async function recordPurchase(id, playerId) {
        const m = metas.get(String(id || ''));
        if(!m || !playerId) return null;
        const row = { authorId: m.authorId, name: m.name, at: now(), paid: false };
        if(pool) await pool.query('INSERT INTO game_map_purchases (map_id, player_id, author_id, map_name, at, paid) VALUES ($1, $2, $3, $4, $5, FALSE) ON CONFLICT DO NOTHING', [m.id, playerId, row.authorId, row.name, row.at]);
        keepPurchase(m.id, playerId, row);
        refreshCounts(m.id);
        saveIndexSoon();
        return m;
    }
    /** The sales of a maker's maps not paid to them yet: [{ mapId, buyerId, name }]. */
    function unpaidFor(authorId) {
        if(!authorId || !owed.has(authorId)) return [];
        const out = [];
        for(const [mapId, rows] of purchases) for(const [buyerId, p] of rows) if(p.authorId === authorId && !p.paid) out.push({ mapId, buyerId, name: p.name });
        if(!out.length) owed.delete(authorId);
        return out;
    }
    async function markPaid(sales) {
        let author = '';
        for(const s of sales) { const p = purchases.get(s.mapId) && purchases.get(s.mapId).get(s.buyerId); if(p) { p.paid = true; author = p.authorId; } }
        if(pool) for(const s of sales) await pool.query('UPDATE game_map_purchases SET paid = TRUE WHERE map_id = $1 AND player_id = $2', [s.mapId, s.buyerId]);
        else saveIndexSoon();
        if(author) unpaidFor(author);
    }

    /** A player's 1-5 star rating (0 takes it back). Not for one's own map. */
    async function rate(id, playerId, stars) {
        const m = metas.get(String(id || ''));
        if(!m || !playerId) return { ok: false, msg: 'That map is no longer in the library.' };
        if(m.authorId === playerId) return { ok: false, msg: 'You can\'t rate your own map.' };
        const s = Math.max(0, Math.min(5, stars | 0));
        if(s) voteMap(m.id).set(playerId, s); else voteMap(m.id).delete(playerId);
        refreshCounts(m.id);
        if(pool) {
            if(s) await pool.query('INSERT INTO game_map_votes (map_id, player_id, stars) VALUES ($1, $2, $3) ON CONFLICT (map_id, player_id) DO UPDATE SET stars = EXCLUDED.stars', [m.id, playerId, s]);
            else await pool.query('DELETE FROM game_map_votes WHERE map_id = $1 AND player_id = $2', [m.id, playerId]);
        }
        await writeMeta(m.id);
        return { ok: true, meta: m };
    }

    /** The author (or an admin) takes a map out of the library. */
    async function remove(id, playerId, isAdmin) {
        const m = metas.get(String(id || ''));
        if(!m) return { ok: false, msg: 'That map is no longer in the library.' };
        if(m.authorId !== playerId && !isAdmin) return { ok: false, msg: 'Only the map\'s author can delete it.' };
        metas.delete(m.id); votes.delete(m.id); downloaders.delete(m.id); dataCache.delete(m.id);
        if(pool) { await pool.query('DELETE FROM game_map_votes WHERE map_id = $1', [m.id]); await pool.query('DELETE FROM game_map_downloads WHERE map_id = $1', [m.id]); await pool.query('DELETE FROM game_shared_maps WHERE map_id = $1', [m.id]); }
        else { try { fs.unlinkSync(path.join(dir, m.id + '.gz')); } catch(_) {} saveIndexSoon(); }
        return { ok: true };
    }

    /** Writes the index now (on shutdown: a delayed write would be lost). */
    function flush() {
        if(!saveTimer) return;
        clearTimeout(saveTimer); saveTimer = null;
        try {
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(indexObject()));
        } catch(e) { console.warn('[maps] save failed:', e.message); }
    }

    return { init, list, publish, download, rate, remove, flush, view, owns, recordPurchase, unpaidFor, markPaid, get: id => metas.get(String(id || '')) || null, MAX_GZ_BYTES };
}

module.exports = { createMapLibrary };
