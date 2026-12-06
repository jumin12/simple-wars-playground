'use strict';
// Key bindings: the keys that pan and zoom the map, pause, and stop the selected units, changed in Settings under
// Controls (each action has two keys). Keys are bound by their place on the keyboard (KeyboardEvent.code), so the
// defaults sit under the same fingers on every layout (W A S D is Z Q S D on a French keyboard); the names shown follow
// the player's layout where the browser can tell it. Kept in this browser (localStorage wodKeybinds).
// Fixed, not rebindable: Esc, the group keys (Ctrl + 0-9, 0-9), Shift-click waypoints, Alt-click pings, ` (dev menu).

const WOD_KEYBIND_ACTIONS = [
    ['panUp', 'Pan up'], ['panLeft', 'Pan left'], ['panDown', 'Pan down'], ['panRight', 'Pan right'],
    ['zoomIn', 'Zoom in'], ['zoomOut', 'Zoom out'], ['pause', 'Pause and resume'], ['stop', 'Stop the selected units'],
];
const WOD_KEYBIND_DEFAULT_KEYS = {
    panUp: ['KeyW', 'ArrowUp'], panLeft: ['KeyA', 'ArrowLeft'], panDown: ['KeyS', 'ArrowDown'], panRight: ['KeyD', 'ArrowRight'],
    zoomIn: ['Equal', 'NumpadAdd'], zoomOut: ['Minus', 'NumpadSubtract'], pause: ['Space', ''], stop: ['KeyH', ''],
};
const WOD_KEYBIND_STORE = 'wodKeybinds';
const wodKeybinds = { map: null, layout: null, held: new Set(), capture: null, note: null };

/** Keys kept for fixed commands, or that the browser or system needs. */
function wodKeybindReserved(code) {
    return /^(Escape|Backquote|Tab|CapsLock|ContextMenu|F5|F11|F12|(Shift|Control|Alt|Meta|OS)(Left|Right)|Digit\d|Numpad\d)$/.test(code);
}
function wodKeybindDefaults() { const o = {}; for(const [id] of WOD_KEYBIND_ACTIONS) o[id] = WOD_KEYBIND_DEFAULT_KEYS[id].slice(); return o; }
function wodKeybindLoad() {
    const map = wodKeybindDefaults();
    try {
        const saved = JSON.parse(localStorage.getItem(WOD_KEYBIND_STORE) || 'null');
        if(saved && typeof saved === 'object') {
            const used = new Set();
            for(const [id] of WOD_KEYBIND_ACTIONS) {
                if(!Array.isArray(saved[id])) continue;
                map[id] = [0, 1].map(i => {
                    const c = saved[id][i];
                    if(typeof c !== 'string' || !/^[A-Za-z0-9]{1,24}$/.test(c) || wodKeybindReserved(c) || used.has(c)) return '';
                    used.add(c);
                    return c;
                });
            }
            // (an action added since the save keeps its defaults, unless another action has taken one of them)
            for(const [id] of WOD_KEYBIND_ACTIONS) if(!Array.isArray(saved[id])) map[id] = map[id].map(c => used.has(c) ? '' : c);
        }
    } catch(_) {}
    return map;
}
function wodKeybindMap() { return wodKeybinds.map || (wodKeybinds.map = wodKeybindLoad()); }
function wodKeybindSave() {
    try {
        const map = wodKeybindMap(), def = wodKeybindDefaults();
        if(WOD_KEYBIND_ACTIONS.every(([id]) => map[id].join() === def[id].join())) localStorage.removeItem(WOD_KEYBIND_STORE);
        else localStorage.setItem(WOD_KEYBIND_STORE, JSON.stringify(map));
    } catch(_) {}
}
/** Is this key press one of the action's keys? (never with Ctrl, Alt or Cmd: those chords belong to other commands) */
function wodKeyIs(ev, id) {
    if(!ev || !ev.code || ev.ctrlKey || ev.altKey || ev.metaKey) return false;
    const keys = wodKeybindMap()[id];
    return !!keys && keys.includes(ev.code);
}
/** Is one of the action's keys held down? (the map's panning) */
function wodKeyHeld(id) {
    const keys = wodKeybindMap()[id];
    return !!keys && (keys[0] && wodKeybinds.held.has(keys[0]) || keys[1] && wodKeybinds.held.has(keys[1]));
}
/** Is the player typing (a text box has the keys)? */
function wodKeybindTyping(target) {
    if(!target || !target.closest) return false;
    if(target.isContentEditable || target.closest('textarea, select, [contenteditable="true"]')) return true;
    const inp = target.closest('input');
    return !!inp && !/^(checkbox|radio|range|button|submit|reset|color|file|image)$/i.test(inp.type || 'text');
}

// ---------- the keys' names ----------

const WOD_KEY_NAMES = {
    Space: 'Space', Enter: 'Enter', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End',
    PageUp: 'Page Up', PageDown: 'Page Down', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    NumpadAdd: 'Num +', NumpadSubtract: 'Num −', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter',
    Equal: '=', Minus: '-', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', IntlBackslash: '\\'
};
function wodKeyLabel(code) {
    if(!code) return '';
    // (the player's own layout first: a French keyboard's KeyW shows Z)
    const own = wodKeybinds.layout && !/^(Numpad|Arrow)/.test(code) && code !== 'Space' ? wodKeybinds.layout.get(code) : '';
    if(own && own.trim()) return own.length === 1 ? own.toUpperCase() : own;
    if(WOD_KEY_NAMES[code]) return WOD_KEY_NAMES[code];
    let m;
    if((m = /^Key([A-Z])$/.exec(code))) return m[1];
    if((m = /^Digit(\d)$/.exec(code))) return m[1];
    if((m = /^F(\d+)$/.exec(code))) return 'F' + m[1];
    return code.replace(/([a-z])([A-Z0-9])/g, '$1 $2');
}
/** The key names the dictionaries have as key names (translated on a key cap). */
const WOD_KEYBIND_CAP_TEXTS = new Set(['Spacebar', 'Enter', 'Backspace', 'Insert', 'Page Up', 'Page Down', 'Num +', 'Num −', 'Num *', 'Num /', 'Num .', 'Num Enter']);
function wodKeybindActionLabel(id) { const a = WOD_KEYBIND_ACTIONS.find(x => x[0] === id); return a ? a[1] : id; }
try {
    if(navigator.keyboard && typeof navigator.keyboard.getLayoutMap === 'function')
        navigator.keyboard.getLayoutMap().then(m => { wodKeybinds.layout = m; wodKeybindRenderAll(); }).catch(() => {});
} catch(_) {}

// ---------- held keys (the map pans while a key is down) ----------

window.addEventListener('keydown', ev => {
    if(!ev.code || ev.ctrlKey || ev.metaKey || wodKeybinds.capture || wodKeybindTyping(ev.target)) return;
    wodKeybinds.held.add(ev.code);
}, true);
window.addEventListener('keyup', ev => { if(ev.code) wodKeybinds.held.delete(ev.code); }, true);
// (a key let go in another window would stay down)
window.addEventListener('blur', () => wodKeybinds.held.clear());
document.addEventListener('visibilitychange', () => { if(document.hidden) wodKeybinds.held.clear(); });

/** Zooms the map about the middle of the screen (the zoom keys; the mouse wheel zooms about the pointer). */
function wodKeyZoom(dir) {
    if(typeof gameData === 'undefined' || !gameData.camera || typeof canvas === 'undefined') return;
    const cam = gameData.camera, oldZoom = cam.zoom;
    cam.zoom = dir > 0 ? Math.min(25, oldZoom * 1.2) : Math.max(0.1, oldZoom / 1.2);
    if(cam.zoom === oldZoom) return;
    const r = canvas.getBoundingClientRect();
    const local = typeof wodClientToCanvasLocal === 'function' ? wodClientToCanvasLocal(r.left + r.width / 2, r.top + r.height / 2) : { x: r.width / 2, y: r.height / 2 };
    const wx = (local.x + cam.x) / oldZoom, wy = (local.y + cam.y) / oldZoom;
    cam.x = wx * cam.zoom - local.x;
    cam.y = wy * cam.zoom - local.y;
    if(typeof wodBumpCamInteract === 'function') wodBumpCamInteract(220);
}

// ---------- Settings: Controls ----------

function wodKeybindHtml() {
    const map = wodKeybindMap(), cap = wodKeybinds.capture;
    const keyBtn = (id, slot) => {
        const code = map[id][slot], waiting = cap && cap.id === id && cap.slot === slot;
        // (a key cap is translated only where the dictionary has a key's own name: "Space" and "Delete" elsewhere are
        // words in sentences, so a cap shows "Spacebar", and other keys as printed on the keyboard)
        const label = waiting ? 'Press a key…' : !code ? '—' : code === 'Space' ? 'Spacebar' : wodKeyLabel(code);
        const translate = waiting || !code || WOD_KEYBIND_CAP_TEXTS.has(label);
        return '<button type="button" class="wod-keybind-key' + (waiting ? ' wod-keybind-key--waiting' : '') + (code ? '' : ' wod-keybind-key--empty') +
            '" data-keybind="' + id + '" data-slot="' + slot + '" aria-label="' + (slot ? 'Second key' : 'Key') + '"' +
            ' title="' + (code ? 'Click, then press a new key' : 'Not set. Click, then press a key') + '"><span' + (translate ? '' : ' data-no-i18n') + '>' + label + '</span></button>';
    };
    const rows = WOD_KEYBIND_ACTIONS.map(([id, label]) => '<tr><th scope="row">' + label + '</th><td>' + keyBtn(id, 0) + '</td><td>' + keyBtn(id, 1) + '</td></tr>').join('');
    const n = wodKeybinds.note;
    const note = !n ? '' : n.kind === 'moved'
        ? '<span>Key moved from:</span> <strong>' + wodKeybindActionLabel(n.from) + '</strong>'
        : n.kind === 'reserved' ? 'That key is kept for another command. Pick a different one.' : n.kind === 'reset' ? 'Keys reset to the defaults.' : '';
    return '<table class="wod-keybind-table"><thead><tr><th scope="col">Action</th><th scope="col">Key</th><th scope="col">Second key</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<p class="wod-keybind-note" aria-live="polite">' + note + '</p>' +
        '<div class="wod-keybind-foot"><button type="button" class="wod-editor-btn wod-keybind-reset">Reset to defaults</button></div>' +
        '<h4 class="wod-keybind-fixed-head">Keys that stay the same</h4><table class="wod-keybind-fixed"><tbody>' +
        '<tr><td><kbd>Esc</kbd></td><td>Pause menu</td></tr>' +
        '<tr><td><kbd>Ctrl</kbd> + <kbd>0</kbd>–<kbd>9</kbd></td><td>Save the selected units as a group</td></tr>' +
        '<tr><td><kbd>0</kbd>–<kbd>9</kbd></td><td>Select a group</td></tr>' +
        '<tr><td><kbd>Shift</kbd> + <span class="wod-keybind-mouse" title="Mouse click">🖱</span></td><td>Add waypoints</td></tr>' +
        '<tr><td><kbd>Alt</kbd> + <span class="wod-keybind-mouse" title="Mouse click">🖱</span></td><td>Ping the map in multiplayer</td></tr></tbody></table>';
}
function wodKeybindRenderAll() {
    for(const box of document.querySelectorAll('.wod-keybinds')) {
        const html = wodKeybindHtml();
        if(box._wodHtml === html) continue;
        const focus = document.activeElement && box.contains(document.activeElement) && document.activeElement.dataset.keybind
            ? [document.activeElement.dataset.keybind, document.activeElement.dataset.slot] : null;
        box.innerHTML = html; box._wodHtml = html;
        if(focus) { const b = box.querySelector('[data-keybind="' + focus[0] + '"][data-slot="' + focus[1] + '"]'); if(b) b.focus(); }
    }
    // (the help guide's keys follow the bindings)
    for(const k of document.querySelectorAll('[data-keybind-label]')) {
        const keys = wodKeybindMap()[k.dataset.keybindLabel] || [], code = keys[0] || keys[1];
        const t = code ? wodKeyLabel(code) : '—';
        if(k.textContent !== t) k.textContent = t;
    }
}
function wodKeybindStartCapture(id, slot) {
    wodKeybinds.capture = { id, slot };
    wodKeybinds.note = null;
    wodKeybinds.held.clear();
    wodKeybindRenderAll();
}
function wodKeybindStopCapture() {
    if(!wodKeybinds.capture) return;
    wodKeybinds.capture = null;
    wodKeybindRenderAll();
}
/** Puts the key on the action's slot; a key another action had moves here (that action loses it). */
function wodKeybindAssign(id, slot, code) {
    const map = wodKeybindMap();
    let from = null;
    if(code) for(const [other] of WOD_KEYBIND_ACTIONS) for(let s = 0; s < 2; s++) {
        if(map[other][s] !== code || (other === id && s === slot)) continue;
        map[other][s] = '';
        if(other !== id) from = other;
    }
    map[id][slot] = code;
    wodKeybinds.note = from ? { kind: 'moved', from } : null;
    wodKeybindSave();
}
function wodKeybindReset() {
    wodKeybinds.map = wodKeybindDefaults();
    wodKeybinds.capture = null;
    wodKeybinds.note = { kind: 'reset' };
    wodKeybindSave();
    wodKeybindRenderAll();
}
// (while a key button waits, the next key press is the new key, and nothing else sees it)
window.addEventListener('keydown', ev => {
    const cap = wodKeybinds.capture;
    if(!cap) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    if(ev.repeat) return;
    if(ev.code === 'Escape') { wodKeybindStopCapture(); return; }
    if(ev.code === 'Backspace' || ev.code === 'Delete') { wodKeybindAssign(cap.id, cap.slot, ''); wodKeybinds.capture = null; wodKeybindRenderAll(); return; }
    if(!ev.code || /^(Shift|Control|Alt|Meta|OS)(Left|Right)$/.test(ev.code)) return;
    if(wodKeybindReserved(ev.code)) { wodKeybinds.note = { kind: 'reserved' }; wodKeybinds.capture = null; wodKeybindRenderAll(); return; }
    wodKeybindAssign(cap.id, cap.slot, ev.code);
    wodKeybinds.capture = null;
    wodKeybindRenderAll();
}, true);
document.addEventListener('click', ev => {
    const key = ev.target.closest && ev.target.closest('.wod-keybind-key');
    if(key) {
        const id = key.dataset.keybind, slot = +key.dataset.slot, cap = wodKeybinds.capture;
        if(cap && cap.id === id && cap.slot === slot) wodKeybindStopCapture(); else wodKeybindStartCapture(id, slot);
        return;
    }
    if(ev.target.closest && ev.target.closest('.wod-keybind-reset')) { wodKeybindReset(); return; }
    // (a click anywhere else stops waiting for a key)
    if(wodKeybinds.capture) wodKeybindStopCapture();
});
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wodKeybindRenderAll); else wodKeybindRenderAll();
