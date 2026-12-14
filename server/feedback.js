'use strict';
// Player feedback for the admin tab's Feedback view (server/admin.js): what a player wrote in the box their game shows
// when they quit it (js/feedback.js). A message keeps its text, when it came, the player's ID and name when their game
// was signed in (else none), the game's build, version, language and platform (steam or browser), and how many minutes
// the game had been open. Only the newest MAX_KEPT are kept; the admin can delete one or all of them.
// Limits: the text is trimmed and cut to MAX_TEXT characters, control characters taken out; one message every
// MIN_GAP_MS on a connection; PER_DAY a UTC day from one player (from one address when the game is not signed in), and
// PER_ADDRESS_DAY from one address in all. A message sent again (its game saw no answer, and sends it at its next start)
// is known by its cid and kept once.
// Kept in Postgres (game_feedback, one row) when DATABASE_URL is set, else WOD_DATA_DIR/feedback.json.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const MAX_TEXT = 1000;
const MAX_KEPT = 2000;
const PER_DAY = 5;
const PER_ADDRESS_DAY = 20;
const MIN_GAP_MS = 30000;
const LANG_RE = /^[a-z]{2}(-[A-Za-z0-9]{2,3})?$/;
const CID_RE = /^[A-Za-z0-9]{8,40}$/;
const ID_RE = /^[a-f0-9]{12}$/;
const PLATFORMS = new Set(['steam', 'browser']);

// Control characters (all but the line break), invisible marks and direction overrides, built from their codes.
const JUNK_RE = new RegExp('[' + [[0x00, 0x09], [0x0B, 0x1F], [0x7F, 0x9F], [0x200B, 0x200F], [0x2028, 0x202E], [0x2060, 0x2064], [0x2066, 0x206F], [0xFEFF, 0xFEFF]]
    .map(([a, b]) => String.fromCharCode(a) + '-' + String.fromCharCode(b)).join('') + ']', 'g');
/** A player's text made safe to keep and show: line breaks kept (as \n), tabs as spaces, control characters, invisible
 *  direction marks and broken surrogate halves (Postgres refuses those in JSON) taken out, at most two empty lines in a
 *  row, trimmed and cut to MAX_TEXT characters without splitting a character in two. */
function cleanText(raw) {
    let s = String(raw == null ? '' : raw).slice(0, MAX_TEXT * 8);
    s = s.replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
    s = s.replace(JUNK_RE, '');
    s = s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
    s = s.replace(/[^\S\n]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if(s.length > MAX_TEXT) {
        s = s.slice(0, MAX_TEXT);
        if(/[\uD800-\uDBFF]$/.test(s)) s = s.slice(0, -1);
        s = s.trimEnd();
    }
    return s;
}
const cleanBuild = v => String(v == null ? '' : v).replace(/[^0-9A-Za-z:.+-]/g, '').slice(0, 40);
const cleanVersion = v => String(v == null ? '' : v).replace(/[^0-9.]/g, '').slice(0, 12);
const cleanName = v => String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F-\u009F<>]/g, '').replace(/[\uD800-\uDFFF]/g, '').slice(0, 40);
const cleanMinutes = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(100000, Math.round(n * 10) / 10) : 0; };

function createFeedback({ dataDir, pool, now = Date.now, log = console.warn }) {
    let state = { since: 0, entries: [] };
    let writing = Promise.resolve(), dirty = false;
    const file = path.join(dataDir, 'feedback.json');
    // (today's counts per player and address, and each connection's last message: kept in memory only)
    let countDay = '';
    const counts = new Map(), lastByConn = new WeakMap();

    function normalizeEntry(e) {
        if(!e || typeof e !== 'object' || !ID_RE.test(String(e.id || ''))) return null;
        const text = cleanText(e.text);
        if(!text) return null;
        return { id: String(e.id), at: Number(e.at) || 0, text, playerId: e.playerId ? String(e.playerId).slice(0, 40) : null, name: e.playerId && e.name ? cleanName(e.name) : null,
            build: cleanBuild(e.build), version: cleanVersion(e.version), lang: LANG_RE.test(String(e.lang || '')) ? String(e.lang) : '',
            platform: PLATFORMS.has(e.platform) ? e.platform : 'other', minutes: cleanMinutes(e.minutes), cid: CID_RE.test(String(e.cid || '')) ? String(e.cid) : '' };
    }
    function normalize(d) {
        const out = { since: Number(d && d.since) || 0, entries: [] };
        for(const e of Array.isArray(d && d.entries) ? d.entries : []) { const n = normalizeEntry(e); if(n) out.entries.push(n); }
        out.entries.sort((a, b) => b.at - a.at);
        out.entries.length = Math.min(out.entries.length, MAX_KEPT);
        return out;
    }
    async function init() {
        try {
            if(pool) {
                await pool.query('CREATE TABLE IF NOT EXISTS game_feedback (id TEXT PRIMARY KEY, data JSONB NOT NULL)');
                const r = await pool.query("SELECT data FROM game_feedback WHERE id = 'all'");
                if(r.rows[0]) state = normalize(r.rows[0].data);
            } else if(fs.existsSync(file)) state = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
        } catch(e) { log('[feedback] could not load:', e.message); }
        if(!state.since) { state.since = now(); save(); }
    }
    async function writeNow() {
        if(!dirty) return;
        dirty = false;
        const text = JSON.stringify(state);
        try {
            if(pool) await pool.query("INSERT INTO game_feedback (id, data) VALUES ('all', $1) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data", [text]);
            else {
                fs.mkdirSync(dataDir, { recursive: true });
                const tmp = file + '.tmp';
                fs.writeFileSync(tmp, text);
                // (Windows can refuse the rename while the old file is open somewhere: then write it in place)
                try { fs.renameSync(tmp, file); } catch(_) { fs.writeFileSync(file, text); }
            }
        } catch(e) { dirty = true; log('[feedback] save failed:', e.message); }
    }
    // (saved at once, one write after another: messages are few, and each should outlast a relay restart)
    function save() { dirty = true; writing = writing.then(writeNow, writeNow); return writing; }

    function countsFor(t) {
        const day = new Date(t).toISOString().slice(0, 10);
        if(day !== countDay) { countDay = day; counts.clear(); }
        return counts;
    }
    /** One message from a game: msg {text, cid, build, version, lang, platform, minutes}; who: playerId and name when
     *  the game is signed in, ip (the address, '' when unknown), conn (the connection, for the gap between messages),
     *  and build / version from its hello for a message without them. Returns { ok: true, id } (also for a message
     *  already kept, with again: true), or { ok: false, reason } with reason 'empty', 'wait' or 'limit'. */
    function add(msg, who) {
        msg = msg && typeof msg === 'object' ? msg : {};
        who = who || {};
        const text = cleanText(msg.text);
        if(!text) return { ok: false, reason: 'empty' };
        const cid = CID_RE.test(String(msg.cid || '')) ? String(msg.cid) : '';
        const kept = cid && state.entries.find(e => e.cid === cid);
        if(kept) return { ok: true, id: kept.id, again: true };
        const t = now(), conn = who.conn && typeof who.conn === 'object' ? who.conn : null;
        if(conn && t - (lastByConn.get(conn) || -Infinity) < MIN_GAP_MS) return { ok: false, reason: 'wait' };
        const day = countsFor(t), pid = who.playerId ? String(who.playerId).slice(0, 40) : '', ip = String(who.ip || '').slice(0, 64);
        const own = pid ? 'p:' + pid : ip ? 'ip:' + ip : 'anon', addr = ip ? 'addr:' + ip : '';
        if((day.get(own) | 0) >= PER_DAY || (addr && (day.get(addr) | 0) >= PER_ADDRESS_DAY)) return { ok: false, reason: 'limit' };
        day.set(own, (day.get(own) | 0) + 1);
        if(addr) day.set(addr, (day.get(addr) | 0) + 1);
        if(conn) lastByConn.set(conn, t);
        let id;
        do id = crypto.randomBytes(6).toString('hex'); while(state.entries.some(e => e.id === id));
        state.entries.unshift({ id, at: t, text, playerId: pid || null, name: pid ? cleanName(who.name) || null : null,
            build: cleanBuild(msg.build || who.build), version: cleanVersion(msg.version || who.version), lang: LANG_RE.test(String(msg.lang || '')) ? String(msg.lang) : '',
            platform: PLATFORMS.has(msg.platform) ? msg.platform : 'other', minutes: cleanMinutes(msg.minutes), cid });
        if(state.entries.length > MAX_KEPT) state.entries.length = MAX_KEPT;
        void save();
        return { ok: true, id };
    }
    /** For the admin tab: the newest messages first (limit: 200 at first, at most MAX_KEPT) and how many there are. */
    function list(limit) {
        const n = Math.max(1, Math.min(MAX_KEPT, Math.floor(Number(limit)) || 200));
        return { since: state.since, total: state.entries.length, entries: state.entries.slice(0, n).map(({ cid, ...e }) => e) };
    }
    /** Deletes one message: false when it is not there. */
    function remove(id) {
        const at = state.entries.findIndex(e => e.id === String(id || ''));
        if(at < 0) return false;
        state.entries.splice(at, 1);
        void save();
        return true;
    }
    /** Deletes every message, or with until (a time) those that came by then: the ones the admin has seen, not one that
     *  arrived while they looked. Returns { removed, left }. */
    function clear(until) {
        const before = state.entries.length, cut = Number(until);
        state.entries = Number.isFinite(cut) && cut > 0 ? state.entries.filter(e => e.at > cut) : [];
        const removed = before - state.entries.length;
        if(removed) void save();
        return { removed, left: state.entries.length };
    }
    async function flush() { if(dirty) save(); await writing; }
    return { init, add, list, remove, clear, flush, _state: () => state };
}

module.exports = { createFeedback, cleanText, MAX_TEXT, MAX_KEPT, PER_DAY, PER_ADDRESS_DAY, MIN_GAP_MS };
