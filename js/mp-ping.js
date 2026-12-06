// Map pings in multiplayer: a marker a player puts on the map for the others ("Look here", "Attack here", "Defend here",
// "Danger"). Alt+click the map for Look here, or press Ping (beside Chat), pick one, then click or tap the map.
// The relay (server/index.js 'map_ping') sends a ping to the sender's allies, or to every player in a free-for-all;
// watchers see them all. Each player has one ping on the map at a time (a new one replaces it). A ping is a small pulse
// in the sender's colour for six seconds, with a small arrow at the edge of the map while it is out of view or under a
// panel (click the arrow to look there); arrows only sit on bare map, never over the game's panels. It also shows in
// the chat as a line. A muted player's pings are not shown, and Settings > Gameplay > Map pings turns them all off.
// Part of the game script; loaded by index.html in a fixed order (see the list there), after js/mp-chat.js.

const WOD_MP_PING_KINDS = [
    ['look', '📍', 'Look here'], ['attack', '⚔️', 'Attack here'], ['defend', '🛡️', 'Defend here'], ['danger', '⚠️', 'Danger']
];
const WOD_MP_PING_BY_KIND = Object.fromEntries(WOD_MP_PING_KINDS.map(([k, e, l]) => [k, { emoji: e, label: l }]));
const WOD_MP_PING_LIFE_MS = 6000;
// (each kind shows in the chat as a line of its own, under the id ping_<kind>)
for(const [k, e, l] of WOD_MP_PING_KINDS) WOD_MP_CHAT_BY_ID['ping_' + k] = { kind: 'phrase', text: e + ' ' + l, label: l };

/** list: the pings on the map; armed: the kind the next click places; menu: the kind menu is open; arrows: where the
 *  edge arrows were drawn last frame (screen pixels), to click. */
const wodMpPing = { list: [], armed: null, menu: false, times: [], swallow: false, arrows: [], inset: { top: 90, bottom: 90 }, canvasRect: { left: 0, top: 0 }, edge: null };
const WOD_MP_PING_ARROW = 26; // (the edge arrow's size, px)

/** Settings > Gameplay > Map pings: off hides everyone's pings and the Ping button (saved in this browser). */
function wodMpPingEnabled() {
    try { return localStorage.getItem('wodMapPings') !== '0'; } catch(_) { return true; }
}
function wodMpPingSetEnabled(on) {
    try { localStorage.setItem('wodMapPings', on ? '1' : '0'); } catch(_) {}
    if(!on) { wodMpPing.list = []; wodMpPing.armed = null; wodMpPing.menu = false; }
    document.querySelectorAll('.opt-map-pings-sync').forEach(el => { el.checked = !!on; });
    wodMpPingSync();
}

/** How much of the screen's top and bottom the game's bars cover (measured a few times a second, not every frame). */
function wodMpPingMeasureInsets() {
    const h = window.innerHeight, w = window.innerWidth;
    let top = 0, bottom = 0;
    for(const sel of ['#inGameUI .wod-hud-top', '#inGameUI .wod-m-status', '#wodMobileDock', '#wodPcProdRoot', '#wodCommandHud']) {
        const el = document.querySelector(sel), r = el && el.getBoundingClientRect();
        if(!r || r.width < w * 0.3 || r.height < 2 || getComputedStyle(el).visibility === 'hidden') continue;
        if(r.top < h / 3) top = Math.max(top, r.bottom);
        else if(r.bottom > h * 2 / 3) bottom = Math.max(bottom, h - r.top);
    }
    wodMpPing.inset = { top: Math.min(top, h * 0.35), bottom: Math.min(bottom, h * 0.35) };
    if(typeof canvas !== 'undefined' && canvas) { const r = canvas.getBoundingClientRect(); wodMpPing.canvasRect = { left: r.left, top: r.top }; }
}

/** The players who would see a ping of mine: my allies among the other players or, with no ally at all, every one. */
function wodMpPingTargets() {
    if(!wodMpChatInMatch() || !gameData.mp || gameData.mp.watching || gameData._spectator) return [];
    const me = gameData.mp.localSlot | 0, others = wodMpChatOthers();
    const hasAllies = (gameData.alliances || []).some(p => Array.isArray(p) && ((p[0] | 0) === me || (p[1] | 0) === me));
    return hasAllies ? others.filter(o => wodAreAllies(me, o.slot)) : others;
}
function wodMpPingAvailable() {
    const mp = wodMpChatApi();
    return !!(mp && mp.api.mapPings && wodMpPingEnabled() && wodMpPingTargets().length);
}

/** Places a ping of mine (kind at world x, y): sent through the relay, and shown here at once. */
function wodMpPingPlace(kind, x, y) {
    const mp = wodMpChatApi();
    if(!WOD_MP_PING_BY_KIND[kind] || !wodMpPingAvailable() || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    // (the relay takes three in five seconds, not two within 0.4 s: the same here, with a word why)
    const now = Date.now();
    wodMpPing.times = wodMpPing.times.filter(at => now - at < 5000);
    if(wodMpPing.times.length >= 3 || now - (wodMpPing.times[wodMpPing.times.length - 1] || 0) < 400) { wodMpChatNote('Wait a moment before pinging again.'); return false; }
    if(!mp.sendMapPing(kind, x, y)) return false;
    wodMpPing.times.push(now);
    wodMpPingShow({ slot: gameData.mp.localSlot | 0, name: '', kind, x, y, at: now }, true);
    return true;
}

/** A ping arrives (or is mine): on the map, in the chat, with a short sound. */
function wodMpPingShow(p, mine) {
    if(!p || !WOD_MP_PING_BY_KIND[p.kind] || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    if(!wodMpPingEnabled() || (!mine && wodMpChatLineHidden(p))) return; // (pings off, or a muted player)
    // (one ping per player: a new one replaces the player's last)
    wodMpPing.list = wodMpPing.list.filter(q => q.slot !== (p.slot | 0));
    wodMpPing.list.push({ slot: p.slot | 0, name: p.name, kind: p.kind, x: p.x, y: p.y, born: performance.now() });
    wodMpChatAdd({ slot: p.slot | 0, name: p.name || '', id: 'ping_' + p.kind, at: p.at || Date.now() }, true);
    wodMpPingSound(p.kind);
}

// ---------- the sound: a short two-note chime, at the battle sounds' volume ----------
let _wodMpPingAudio = null;
function wodMpPingSound(kind) {
    try {
        if(localStorage.getItem('wodSfxMuted') === '1') return;
        const vol = Math.max(0, Math.min(1, Number(localStorage.getItem('wodSfxVolume') ?? 0.7)));
        if(!(vol > 0)) return;
        const ac = _wodMpPingAudio || (_wodMpPingAudio = new (window.AudioContext || window.webkitAudioContext)());
        if(ac.state === 'suspended') ac.resume();
        const t0 = ac.currentTime, notes = kind === 'danger' ? [740, 520] : kind === 'attack' ? [660, 880] : kind === 'defend' ? [520, 660] : [880, 1170];
        notes.forEach((f, i) => {
            const o = ac.createOscillator(), g = ac.createGain(), t = t0 + i * 0.11;
            o.type = 'sine'; o.frequency.value = f;
            g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12 * vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
            o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.24);
        });
    } catch(_) {}
}

// ---------- drawing ----------

/** The pings on the map (world space, from js/render.js draw): a small dot in the sender's colour with the kind's sign,
 *  and one thin ring pulsing out of it; all keep their size on screen at any zoom. Who sent it is in the chat. */
function wodDrawMapPings(ctx, view) {
    const list = wodMpPing.list;
    if(!list.length) return;
    const now = performance.now(), z = view && view.camZ > 0 ? view.camZ : 1;
    for(let i = list.length - 1; i >= 0; i--) if(now - list[i].born > WOD_MP_PING_LIFE_MS) list.splice(i, 1);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for(const p of list) {
        const age = now - p.born, fade = Math.max(0, Math.min(1, (WOD_MP_PING_LIFE_MS - age) / 900)), col = wodMpChatSlotColor(p.slot);
        const ph = (age / 1400) % 1;
        ctx.globalAlpha = (1 - ph) * 0.7 * fade;
        ctx.beginPath(); ctx.arc(p.x, p.y, (6 + ph * 22) / z, 0, Math.PI * 2);
        ctx.lineWidth = 2 / z; ctx.strokeStyle = col; ctx.stroke();
        ctx.globalAlpha = fade;
        ctx.beginPath(); ctx.arc(p.x, p.y, 4.5 / z, 0, Math.PI * 2);
        ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 1.5 / z; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.font = (14 / z) + 'px "Segoe UI Emoji","Apple Color Emoji",sans-serif';
        ctx.fillText(WOD_MP_PING_BY_KIND[p.kind].emoji, p.x, p.y - 14 / z);
    }
    ctx.restore();
}

/** The edge the arrows run along: the map between the bars at the top and bottom, a little inside (screen pixels of the
 *  canvas), walked clockwise from the top-left corner. pos(s) is the point s pixels along it. */
function wodMpPingEdgeRect(viewW, viewH) {
    const m = WOD_MP_PING_ARROW / 2 + 6, L = m, T = wodMpPing.inset.top + m, R = viewW - m, B = viewH - wodMpPing.inset.bottom - m;
    const W = Math.max(1, R - L), Hh = Math.max(1, B - T);
    return { L, T, R, B, W, H: Hh, P: 2 * (W + Hh) };
}
function wodMpPingEdgePos(e, s) {
    s = ((s % e.P) + e.P) % e.P;
    if(s < e.W) return { x: e.L + s, y: e.T };
    if(s < e.W + e.H) return { x: e.R, y: e.T + (s - e.W) };
    if(s < 2 * e.W + e.H) return { x: e.R - (s - e.W - e.H), y: e.B };
    return { x: e.L, y: e.B - (s - 2 * e.W - e.H) };
}
/** Where along the edge a line from the middle of the map towards (sx, sy) meets it. */
function wodMpPingEdgeAt(e, sx, sy) {
    const cx = (e.L + e.R) / 2, cy = (e.T + e.B) / 2, dx = sx - cx, dy = sy - cy;
    const k = Math.min((e.W / 2) / Math.max(1e-6, Math.abs(dx)), (e.H / 2) / Math.max(1e-6, Math.abs(dy)));
    const x = cx + dx * k, y = cy + dy * k;
    if(Math.abs(y - e.T) < 0.5) return x - e.L;
    if(Math.abs(x - e.R) < 0.5) return e.W + (y - e.T);
    if(Math.abs(y - e.B) < 0.5) return e.W + e.H + (e.R - x);
    return 2 * e.W + e.H + (e.B - y);
}
/** Is the page at this client point the bare map (no panel, bar, button or dialog on top)? The arrows don't count. */
function wodMpPingBareMap(clientX, clientY) {
    if(clientX < 0 || clientY < 0 || clientX >= window.innerWidth || clientY >= window.innerHeight) return false;
    for(const el of document.elementsFromPoint(clientX, clientY)) {
        if(el.closest && el.closest('#wodPingArrows')) continue;
        return el === canvas;
    }
    return false;
}
/** A few times a second (not every frame): which stretches of the edge are bare map, and which pings sit under a
 *  panel. Arrows go only where every point across their width is bare. */
function wodMpPingMeasureEdge() {
    if(typeof canvas === 'undefined' || !canvas) return;
    const viewW = canvas.clientWidth || window.innerWidth, viewH = canvas.clientHeight || window.innerHeight, cr = wodMpPing.canvasRect;
    const e = wodMpPingEdgeRect(viewW, viewH), step = 8, n = Math.ceil(e.P / step), free = new Uint8Array(n), half = WOD_MP_PING_ARROW / 2 - 1;
    for(let i = 0; i < n; i++) {
        const p = wodMpPingEdgePos(e, i * step);
        let ok = true;
        for(const [ox, oy] of [[0, 0], [-half, -half], [half, -half], [-half, half], [half, half]]) if(!wodMpPingBareMap(cr.left + p.x + ox, cr.top + p.y + oy)) { ok = false; break; }
        free[i] = ok ? 1 : 0;
    }
    wodMpPing.edge = { e, step, free, viewW, viewH };
    const cam = gameData.camera, z = cam.zoom || 1;
    for(const p of wodMpPing.list) p.covered = !wodMpPingBareMap(cr.left + p.x * z - cam.x, cr.top + p.y * z - cam.y);
}
/** The nearest bare stretch of the edge to s (within half the edge), or null. */
function wodMpPingFreeNear(s, taken) {
    const ed = wodMpPing.edge, n = ed.free.length, half = Math.ceil((WOD_MP_PING_ARROW / 2) / ed.step);
    const okAt = i => {
        for(let k = -half; k <= half; k++) if(!ed.free[((i + k) % n + n) % n]) return false;
        const sAt = i * ed.step;
        return !taken.some(t => Math.min(Math.abs(t - sAt), ed.e.P - Math.abs(t - sAt)) < WOD_MP_PING_ARROW + 4);
    };
    const i0 = Math.round(s / ed.step);
    for(let d = 0; d <= n / 2; d++) {
        if(okAt(i0 + d)) return ((i0 + d) % n + n) % n * ed.step;
        if(d && okAt(i0 - d)) return ((i0 - d) % n + n) % n * ed.step;
    }
    return null;
}

/** Small arrows at the edge of the map for pings out of view (or under a panel), drawn as buttons above the map but
 *  only where the map is bare, so they never cover the game's panels. Click one to look at its ping. (Called by
 *  js/render.js draw after the map, every frame.) */
function wodDrawMapPingArrows(ctx, viewW, viewH) {
    const layer = wodMpPingArrowLayer(), shown = [], ed = wodMpPing.edge;
    if(wodMpPing.list.length && gameState === 'PLAYING' && ed && ed.viewW === viewW && ed.viewH === viewH) {
        const cam = gameData.camera, z = cam.zoom || 1, now = performance.now(), cr = wodMpPing.canvasRect, taken = [];
        for(const p of wodMpPing.list) {
            const sx = p.x * z - cam.x, sy = p.y * z - cam.y;
            const inView = sx >= 0 && sx <= viewW && sy >= wodMpPing.inset.top && sy <= viewH - wodMpPing.inset.bottom;
            if(inView && !p.covered) continue;
            const s = wodMpPingFreeNear(wodMpPingEdgeAt(ed.e, sx, sy), taken);
            if(s == null) continue;
            taken.push(s);
            const at = wodMpPingEdgePos(ed.e, s);
            shown.push({ p, x: cr.left + at.x, y: cr.top + at.y, ang: Math.atan2(sy - at.y, sx - at.x), fade: Math.max(0, Math.min(1, (WOD_MP_PING_LIFE_MS - (now - p.born)) / 900)) });
        }
    }
    while(layer.children.length < shown.length) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'mp-ping-arrow';
        b.innerHTML = '<span class="mp-ping-arrow-tip" aria-hidden="true"></span><span class="mp-ping-arrow-sign" aria-hidden="true"></span>';
        layer.appendChild(b);
    }
    wodMpPing.arrows = [];
    const r = WOD_MP_PING_ARROW / 2;
    [...layer.children].forEach((b, i) => {
        const a = shown[i];
        b.hidden = !a;
        if(!a) { b._p = null; return; }
        b._p = a.p;
        b.style.left = Math.round(a.x - r) + 'px'; b.style.top = Math.round(a.y - r) + 'px'; b.style.opacity = a.fade.toFixed(2);
        b.style.setProperty('--ping-col', wodMpChatSlotColor(a.p.slot));
        b.style.setProperty('--ping-ang', a.ang.toFixed(3) + 'rad');
        const sign = WOD_MP_PING_BY_KIND[a.p.kind];
        if(b._kind !== a.p.kind) { b.lastChild.textContent = sign.emoji; b._kind = a.p.kind; }
        if(b._title !== sign.label) { b._title = sign.label; b.title = 'Look at: ' + sign.label; b.setAttribute('aria-label', 'Look at the ping: ' + sign.label); }
        wodMpPing.arrows.push({ x: a.x, y: a.y, p: a.p });
    });
}
function wodMpPingArrowLayer() {
    let layer = document.getElementById('wodPingArrows');
    if(layer) return layer;
    layer = document.createElement('div');
    layer.id = 'wodPingArrows';
    layer.className = 'mp-ping-arrows';
    document.body.appendChild(layer);
    layer.addEventListener('click', ev => { const b = ev.target.closest('.mp-ping-arrow'); if(b && b._p) wodMpPingLookAt(b._p); });
    for(const type of ['pointerdown', 'mousedown', 'touchstart', 'contextmenu']) layer.addEventListener(type, ev => ev.stopPropagation());
    return layer;
}

/** Puts the camera over a ping. */
function wodMpPingLookAt(p) {
    const cam = gameData.camera, w = canvas.clientWidth || UI.wrapper.clientWidth || 1, h = canvas.clientHeight || UI.wrapper.clientHeight || 1;
    cam.x = p.x * cam.zoom - w / 2;
    cam.y = p.y * cam.zoom - h / 2;
}

// ---------- the controls: Ping beside Chat, its menu, and clicks on the map ----------

function wodMpPingEnsureControls(dock) {
    if(!dock || dock.querySelector('.mp-ping-wrap')) return;
    const chatBtn = dock.querySelector('.mp-chat-toggle'), row = document.createElement('div');
    row.className = 'mp-dock-row';
    chatBtn.replaceWith(row);
    row.appendChild(chatBtn);
    const wrap = document.createElement('div');
    wrap.className = 'mp-ping-wrap';
    wrap.innerHTML = '<div class="mp-ping-menu" role="menu" hidden><p class="mp-ping-head">Ping the map</p>' +
        WOD_MP_PING_KINDS.map(([k, e, l]) => '<button type="button" role="menuitem" class="mp-ping-item" data-ping-kind="' + k + '"><span aria-hidden="true">' + e + '</span>' + l + '</button>').join('') +
        '<p class="mp-ping-hint">Then click the map. Alt+click is a quick Look here.</p></div>' +
        '<button type="button" class="mp-ping-toggle" data-ping-toggle aria-haspopup="true" aria-expanded="false" title="Ping the map for your allies (Alt+click the map)">' +
        '<span aria-hidden="true">📍</span><span class="mp-chat-toggle-lbl">Ping</span></button>' +
        '<p class="mp-ping-armed" hidden></p>';
    row.appendChild(wrap);
    wrap.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if(!b) return;
        if('pingToggle' in b.dataset) { wodMpPingSetMenu(!wodMpPing.menu && !wodMpPing.armed); if(wodMpPing.armed) wodMpPingArm(null); }
        else if(b.dataset.pingKind) { wodMpPingSetMenu(false); wodMpPingArm(b.dataset.pingKind); }
    });
}
function wodMpPingSetMenu(open) {
    wodMpPing.menu = !!open;
    if(open && wodMpChat.open) wodMpChatSetOpen(false);
    wodMpPingSync();
}
/** The next click (or tap) on the map places a ping of this kind; null: stop. */
function wodMpPingArm(kind) {
    wodMpPing.armed = WOD_MP_PING_BY_KIND[kind] ? kind : null;
    wodMpPingSync();
}
/** Keeps the controls in step: shown when a ping would reach someone, the menu, the armed hint, the map cursor. */
function wodMpPingSync() {
    const dock = document.getElementById('wodMpChatDock');
    const ok = wodMpPingAvailable();
    if(!ok) { wodMpPing.armed = null; wodMpPing.menu = false; }
    if(dock && !dock.hidden) wodMpPingEnsureControls(dock);
    const wrap = dock && dock.querySelector('.mp-ping-wrap');
    if(wrap) {
        wrap.hidden = !ok;
        const btn = wrap.querySelector('.mp-ping-toggle'), menu = wrap.querySelector('.mp-ping-menu'), hint = wrap.querySelector('.mp-ping-armed');
        menu.hidden = !wodMpPing.menu;
        btn.setAttribute('aria-expanded', String(wodMpPing.menu));
        btn.classList.toggle('active', !!(wodMpPing.menu || wodMpPing.armed));
        hint.hidden = !wodMpPing.armed;
        if(wodMpPing.armed) hint.textContent = WOD_MP_PING_BY_KIND[wodMpPing.armed].emoji + ' ' + (window.innerWidth <= 900 ? 'Tap' : 'Click') + ' the map to ping ' + WOD_MP_PING_BY_KIND[wodMpPing.armed].label + ' · Esc cancels';
    }
    if(typeof canvas !== 'undefined' && canvas) canvas.classList.toggle('mp-ping-armed-cursor', !!wodMpPing.armed);
}

/** A press on the map that belongs to pings: an armed ping, or Alt+click. True: handled. */
function wodMpPingPress(clientX, clientY, alt) {
    if(gameState !== 'PLAYING' || !gameData.mp || !gameData.mp.enabled) return false;
    const kind = wodMpPing.armed || (alt ? 'look' : null);
    if(!kind || !wodMpPingAvailable()) return false;
    const w = getWorldPosFromClientXY(clientX, clientY);
    wodMpPingPlace(kind, w.x, w.y);
    wodMpPingArm(null);
    return true;
}
// (on the way down, before the map's own handlers: what is handled here never selects, orders or drags; the release that
// follows is swallowed too)
window.addEventListener('mousedown', ev => {
    if(typeof canvas === 'undefined' || ev.target !== canvas) return;
    if(ev.button === 2 && wodMpPing.armed) { wodMpPingArm(null); wodMpPing.swallow = true; ev.preventDefault(); ev.stopPropagation(); return; }
    if(ev.button !== 0 || !wodMpPingPress(ev.clientX, ev.clientY, ev.altKey)) return;
    wodMpPing.swallow = true;
    ev.preventDefault(); ev.stopPropagation();
}, true);
window.addEventListener('mouseup', ev => {
    if(!wodMpPing.swallow) return;
    wodMpPing.swallow = false;
    if(ev.target === canvas) { ev.preventDefault(); ev.stopPropagation(); }
}, true);
window.addEventListener('contextmenu', ev => { if(ev.target === canvas && wodMpPing.swallow) { ev.preventDefault(); ev.stopPropagation(); } }, true);
window.addEventListener('touchstart', ev => {
    if(typeof canvas === 'undefined' || ev.target !== canvas || ev.touches.length !== 1) return;
    const t = ev.touches[0];
    if(!wodMpPingPress(t.clientX, t.clientY, false)) return;
    wodMpPing.swallow = true;
    ev.preventDefault(); ev.stopPropagation();
}, { capture: true, passive: false });
window.addEventListener('touchend', ev => {
    if(!wodMpPing.swallow || ev.touches.length) return;
    wodMpPing.swallow = false;
    ev.preventDefault(); ev.stopPropagation();
}, { capture: true, passive: false });
// (Escape closes the menu or stops an armed ping, and goes no further)
document.addEventListener('keydown', ev => {
    if(ev.key !== 'Escape' || !(wodMpPing.menu || wodMpPing.armed)) return;
    ev.stopPropagation(); ev.preventDefault();
    wodMpPing.menu = false; wodMpPingArm(null);
}, true);
// (a click anywhere else closes the menu)
document.addEventListener('click', ev => {
    if(!wodMpPing.menu || (ev.target.closest && ev.target.closest('.mp-ping-wrap'))) return;
    wodMpPingSetMenu(false);
}, true);

// ---------- the relay's messages ----------
window.addEventListener('wod-mp-MapPing', ev => { if(gameState === 'PLAYING' && gameData.mp && gameData.mp.enabled) wodMpPingShow(ev.detail, false); });
// (a new match, room or watch starts with no pings)
for(const name of ['MatchStart', 'Joined', 'LeftLobby', 'WatchMatch', 'RejoinMatch']) window.addEventListener('wod-mp-' + name, () => { wodMpPing.list = []; wodMpPing.menu = false; wodMpPing.armed = null; });
// (the Settings boxes show the saved choice)
document.querySelectorAll('.opt-map-pings-sync').forEach(el => { el.checked = wodMpPingEnabled(); });
setInterval(() => {
    if(wodMpChatInMatch() || wodMpPing.armed || wodMpPing.menu) wodMpPingSync();
    if(wodMpPing.list.length && gameState === 'PLAYING') { wodMpPingMeasureInsets(); wodMpPingMeasureEdge(); }
    // (no arrows once the match is left: the map is no longer drawn to clear them)
    const layer = document.getElementById('wodPingArrows');
    if(layer && (gameState !== 'PLAYING' || !wodMpPing.list.length)) for(const b of layer.children) b.hidden = true;
}, 250);
