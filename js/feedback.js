// Feedback when a player quits the game: a short box asks what they liked and what should be fixed. It comes up from
// the main menu's Quit button and the update notice's Quit to update (js/game.js wodQuitApplication), and on Steam from
// the window's close button (desktop/main.js asks the page first, desktop/preload.js onCloseRequest). Quitting a match
// back to the menu is not quitting the game, and a browser tab being closed cannot ask anything.
// "Don't ask me again" turns the box off for good on this device (localStorage); quitting then goes straight through.
// What the player writes goes to the relay (server/feedback.js) with the game's build, version, language and platform
// and how many minutes the game has been open, and with their player ID and name when the game is signed in. The admin
// reads it in the Admin tab's Feedback view (js/admin.js). Quitting waits for the relay's answer (about 1.5 s at most);
// a message that could not be sent (offline, no answer) is kept and sent at the next start, once the game signs in.
// Also here: a message and gold an admin left this player, shown in a popup on the main menu (wodNotesShow, below).
// Part of the game script; loaded by index.html in a fixed order (see the list there).

const WOD_FEEDBACK_MAX = 1000;
const WOD_FEEDBACK_NO_ASK_KEY = 'wodFeedbackNoAsk';
const WOD_FEEDBACK_OUTBOX_KEY = 'wodFeedbackOutbox';
const WOD_FEEDBACK_WAIT_MS = 1500;
const WOD_FEEDBACK_OUTBOX_MAX = 3;
const WOD_FEEDBACK_OUTBOX_DAYS = 30;
const WodFeedback = { open: false, busy: false, quit: null, el: null, returnFocus: null, startedAt: Date.now(), flushing: false, retry: null, tries: 0 };

function wodFeedbackRead(key) { try { return localStorage.getItem(key); } catch(_) { return null; } }
function wodFeedbackStore(key, value) { try { if(value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch(_) {} }
/** Did the player tick "Don't ask me again"? */
function wodFeedbackNoAsk() { return wodFeedbackRead(WOD_FEEDBACK_NO_ASK_KEY) === '1'; }

// ---------------------------------------------------------------- messages not sent yet
/** Messages still to send, oldest first: kept until the relay has them, at most three, none older than 30 days. */
function wodFeedbackOutbox() {
    let list = [];
    try { list = JSON.parse(wodFeedbackRead(WOD_FEEDBACK_OUTBOX_KEY) || '[]'); } catch(_) {}
    const cutoff = Date.now() - WOD_FEEDBACK_OUTBOX_DAYS * 86400000;
    return (Array.isArray(list) ? list : []).filter(e => e && typeof e.text === 'string' && e.text.trim() && typeof e.cid === 'string' && (Number(e.at) || 0) > cutoff)
        .slice(-WOD_FEEDBACK_OUTBOX_MAX);
}
function wodFeedbackSetOutbox(list) { wodFeedbackStore(WOD_FEEDBACK_OUTBOX_KEY, list.length ? JSON.stringify(list.slice(-WOD_FEEDBACK_OUTBOX_MAX)) : null); }
function wodFeedbackKeep(entry) { const list = wodFeedbackOutbox().filter(e => e.cid !== entry.cid); list.push(entry); wodFeedbackSetOutbox(list); }
function wodFeedbackForget(cid) { wodFeedbackSetOutbox(wodFeedbackOutbox().filter(e => e.cid !== cid)); }

function wodFeedbackPlatform() { return typeof window !== 'undefined' && window.simpleWarsDesktop ? 'steam' : 'browser'; }
/** One message: the text and what the admin is told with it. cid tells the relay a message it already has (sent again
 *  after no answer came). */
function wodFeedbackEntry(text) {
    let cid = '';
    try { const a = new Uint8Array(12); crypto.getRandomValues(a); cid = Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); } catch(_) {}
    if(!cid) cid = Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
    let build = '', version = '';
    try { build = typeof wodClientBuild === 'function' ? wodClientBuild() : ''; version = typeof wodClientVersion === 'function' ? wodClientVersion() : ''; } catch(_) {}
    return { cid: cid.replace(/[^A-Za-z0-9]/g, '').slice(0, 40), at: Date.now(), text: String(text).slice(0, WOD_FEEDBACK_MAX), build, version,
        lang: (typeof wodI18n !== 'undefined' && wodI18n.lang) || 'en', platform: wodFeedbackPlatform(), minutes: Math.round((Date.now() - WodFeedback.startedAt) / 6000) / 10 };
}
function wodFeedbackCanSend() {
    const mp = typeof WodMultiplayer !== 'undefined' ? WodMultiplayer : null;
    return !!(mp && mp.api && mp.api.registered && mp.api.feedback && typeof mp.sendFeedback === 'function');
}
/** Sends one message and waits for the relay's answer (at most waitMs). Resolves to { result, reason }: result 'sent',
 *  'drop' (refused for good: nothing left of the text once cleaned) or 'keep' (not sent or no answer: try again later);
 *  reason 'offline', 'timeout', 'wait' (one every 30 seconds) or 'limit' (enough for today). */
function wodFeedbackSend(entry, waitMs) {
    return new Promise(resolve => {
        if(!wodFeedbackCanSend()) { resolve({ result: 'keep', reason: 'offline' }); return; }
        let done = false, timer = null;
        const finish = r => {
            if(done) return;
            done = true;
            clearTimeout(timer);
            removeEventListener('wod-mp-Feedback', onAnswer);
            removeEventListener('wod-mp-Close', onClose);
            resolve(r);
        };
        const onAnswer = ev => {
            const m = (ev && ev.detail) || {};
            if(m.cid !== entry.cid) return;
            finish(m.t === 'feedback_ok' ? { result: 'sent', reason: '' } : { result: m.reason === 'empty' ? 'drop' : 'keep', reason: m.reason || 'error' });
        };
        const onClose = () => finish({ result: 'keep', reason: 'offline' });
        addEventListener('wod-mp-Feedback', onAnswer);
        addEventListener('wod-mp-Close', onClose);
        timer = setTimeout(() => finish({ result: 'keep', reason: 'timeout' }), waitMs);
        const msg = Object.assign({}, entry);
        delete msg.at;
        if(!WodMultiplayer.sendFeedback(msg)) finish({ result: 'keep', reason: 'offline' });
    });
}
/** A message left from an earlier quit goes once the game is signed in; then the next, 31 seconds later (the relay takes
 *  one every 30 seconds). One refused for today's limit waits for a later start. */
async function wodFeedbackFlushOutbox() {
    if(WodFeedback.flushing || WodFeedback.busy || !wodFeedbackCanSend() || WodFeedback.tries >= 6) return;
    const entry = wodFeedbackOutbox()[0];
    if(!entry) return;
    WodFeedback.flushing = true;
    WodFeedback.tries++;
    let r = { result: 'keep', reason: 'offline' };
    try { r = await wodFeedbackSend(entry, 10000); } finally { WodFeedback.flushing = false; }
    if(r.result !== 'keep') wodFeedbackForget(entry.cid);
    if(r.reason === 'limit' || r.reason === 'offline' || !wodFeedbackOutbox().length) return;
    clearTimeout(WodFeedback.retry);
    WodFeedback.retry = setTimeout(wodFeedbackFlushOutbox, 31000);
}
if(typeof addEventListener === 'function') addEventListener('wod-mp-Registered', () => {
    clearTimeout(WodFeedback.retry);
    WodFeedback.retry = setTimeout(wodFeedbackFlushOutbox, 1000);
});

// ---------------------------------------------------------------- the box
function wodFeedbackDialog() {
    if(WodFeedback.el && WodFeedback.el.dlg.isConnected) return WodFeedback.el;
    const make = (tag, cls, text) => { const e = document.createElement(tag); if(cls) e.className = cls; if(text) e.textContent = text; return e; };
    const dlg = make('div', 'mp-host-dlg wod-feedback-dlg hidden');
    dlg.id = 'wodFeedbackDlg';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-labelledby', 'wodFeedbackTitle');
    dlg.setAttribute('aria-describedby', 'wodFeedbackLead');
    dlg.setAttribute('aria-hidden', 'true');
    const panel = make('div', 'panel');
    panel.tabIndex = -1;
    const title = make('h3', '', 'Before you go');
    title.id = 'wodFeedbackTitle';
    const lead = make('p', 'wod-feedback-lead', 'What did you like, and what should we fix?');
    lead.id = 'wodFeedbackLead';
    const text = make('textarea', 'wod-feedback-text');
    text.id = 'wodFeedbackText';
    text.maxLength = WOD_FEEDBACK_MAX;
    text.rows = 5;
    text.placeholder = 'Write your feedback here';
    text.setAttribute('aria-label', 'Your feedback');
    const row = make('div', 'wod-feedback-row');
    const noAskLabel = make('label', 'wod-feedback-noask');
    const noAsk = make('input');
    noAsk.type = 'checkbox';
    noAsk.id = 'wodFeedbackNoAsk';
    noAskLabel.append(noAsk, make('span', '', 'Don\'t ask me again'));
    const count = make('span', 'wod-feedback-count');
    count.setAttribute('data-no-i18n', '');
    count.setAttribute('aria-hidden', 'true');
    row.append(noAskLabel, count);
    const note = make('p', 'wod-feedback-note', 'When you are online, your player name is sent with your message.');
    const actions = make('div', 'mp-host-dlg-actions wod-feedback-actions');
    const send = make('button', 'menu-btn', 'Send and quit');
    send.type = 'button';
    send.id = 'wodFeedbackSend';
    const quit = make('button', 'wod-editor-btn', 'Quit without feedback');
    quit.type = 'button';
    quit.id = 'wodFeedbackQuit';
    const cancel = make('button', 'wod-editor-btn', 'Cancel');
    cancel.type = 'button';
    cancel.id = 'wodFeedbackCancel';
    actions.append(send, quit, cancel);
    panel.append(title, lead, text, row, note, actions);
    dlg.append(panel);
    document.body.appendChild(dlg);
    text.addEventListener('input', wodFeedbackCount);
    send.addEventListener('click', () => void wodFeedbackFinish('send'));
    quit.addEventListener('click', () => void wodFeedbackFinish('quit'));
    cancel.addEventListener('click', () => void wodFeedbackFinish('cancel'));
    WodFeedback.el = { dlg, panel, text, noAsk, count, send, quit, cancel };
    return WodFeedback.el;
}
function wodFeedbackCount() {
    const el = WodFeedback.el;
    if(!el) return;
    const n = el.text.value.length;
    el.count.textContent = n + ' / ' + WOD_FEEDBACK_MAX;
    el.count.classList.toggle('wod-feedback-count--full', n >= WOD_FEEDBACK_MAX);
}
function wodFeedbackFocus() {
    const el = WodFeedback.el;
    if(!el || !WodFeedback.open) return;
    // (on a touch screen the keyboard waits until the player taps the text box)
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    try { (touch || WodFeedback.busy ? el.panel : el.text).focus({ preventScroll: true }); } catch(_) {}
}
function wodFeedbackSetBusy(on) {
    const el = WodFeedback.el;
    if(!el) return;
    for(const b of [el.send, el.quit, el.cancel, el.noAsk]) b.disabled = on;
    el.text.readOnly = on;
    el.send.textContent = on ? 'Sending…' : 'Send and quit';
}
function wodFeedbackClose() {
    const el = WodFeedback.el;
    WodFeedback.open = false;
    WodFeedback.busy = false;
    if(!el) return;
    wodFeedbackSetBusy(false);
    el.dlg.classList.add('hidden');
    el.dlg.setAttribute('aria-hidden', 'true');
    const back = WodFeedback.returnFocus;
    WodFeedback.returnFocus = null;
    try { if(back && back.isConnected && typeof back.focus === 'function') back.focus(); } catch(_) {}
}
/** Before the game quits (js/game.js wodQuitApplication): shows the box and returns true (its buttons then quit with
 *  quitNow, or go back); false when the player turned the box off or there is no page to show it on: quit at once. */
function wodFeedbackBeforeQuit(quitNow) {
    if(typeof document === 'undefined' || !document.body) return false;
    if(WodFeedback.open) { wodFeedbackFocus(); return true; }
    if(wodFeedbackNoAsk()) return false;
    const el = wodFeedbackDialog();
    WodFeedback.quit = typeof quitNow === 'function' ? quitNow : null;
    WodFeedback.open = true;
    WodFeedback.busy = false;
    WodFeedback.returnFocus = document.activeElement;
    el.noAsk.checked = false;
    // (the page's translator leaves a text box alone, so its hint and label are translated here)
    const tr = s => typeof wodT === 'function' ? wodT(s) : s;
    el.text.placeholder = tr('Write your feedback here');
    el.text.setAttribute('aria-label', tr('Your feedback'));
    wodFeedbackSetBusy(false);
    wodFeedbackCount();
    el.dlg.classList.remove('hidden');
    el.dlg.setAttribute('aria-hidden', 'false');
    setTimeout(wodFeedbackFocus, 30);
    return true;
}
/** A button: 'send' (an empty box just quits), 'quit' or 'cancel' (back to the game). "Don't ask me again" is kept when
 *  the player quits. */
async function wodFeedbackFinish(how) {
    const el = WodFeedback.el;
    if(!el || !WodFeedback.open || WodFeedback.busy) return;
    if(how === 'cancel') { WodFeedback.quit = null; wodFeedbackClose(); return; }
    if(el.noAsk.checked) wodFeedbackStore(WOD_FEEDBACK_NO_ASK_KEY, '1');
    const text = how === 'send' ? el.text.value.trim() : '';
    if(text) {
        WodFeedback.busy = true;
        wodFeedbackSetBusy(true);
        wodFeedbackFocus();
        const entry = wodFeedbackEntry(text);
        // (kept first: if the game closes before the relay answers, the next start sends it)
        wodFeedbackKeep(entry);
        const r = await wodFeedbackSend(entry, WOD_FEEDBACK_WAIT_MS);
        if(r.result !== 'keep') wodFeedbackForget(entry.cid);
    }
    el.text.value = '';
    const quit = WodFeedback.quit;
    WodFeedback.quit = null;
    wodFeedbackClose();
    if(quit) quit();
    // (a browser tab the game did not open cannot be closed by it: the game stays open, so it says thanks)
    if(text && wodFeedbackPlatform() === 'browser') setTimeout(() => {
        if(!document.hidden && typeof showNotification === 'function') showNotification('Thanks for your feedback!', 'success');
    }, 500);
}
// (while the box is open no other part of the game sees a key: Esc goes back, Ctrl+Enter sends, Tab stays in the box)
if(typeof addEventListener === 'function') addEventListener('keydown', ev => {
    if(!WodFeedback.open) return;
    ev.stopImmediatePropagation();
    const el = WodFeedback.el;
    if(ev.key === 'Escape') { ev.preventDefault(); void wodFeedbackFinish('cancel'); return; }
    if(ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); void wodFeedbackFinish('send'); return; }
    if(ev.key === 'Tab' && el) {
        const items = [el.text, el.noAsk, el.send, el.quit, el.cancel].filter(x => !x.disabled);
        const i = items.indexOf(document.activeElement);
        if(!items.length || (ev.shiftKey ? i <= 0 : i < 0 || i === items.length - 1)) {
            ev.preventDefault();
            if(items.length) items[ev.shiftKey ? items.length - 1 : 0].focus();
        }
    }
}, true);

// ---------------------------------------------------------------- Steam: the window's close button
/** The window is being closed (Alt+F4, the close button): the box first, like the Quit button. */
function wodFeedbackOnWindowClose() {
    if(WodFeedback.open) { wodFeedbackFocus(); return; }
    if(typeof wodQuitApplication === 'function') wodQuitApplication();
    else if(window.simpleWarsDesktop && typeof window.simpleWarsDesktop.quit === 'function') window.simpleWarsDesktop.quit();
}
if(typeof window !== 'undefined' && window.simpleWarsDesktop && typeof window.simpleWarsDesktop.onCloseRequest === 'function') {
    try { window.simpleWarsDesktop.onCloseRequest(wodFeedbackOnWindowClose); } catch(_) {}
}

// ---------------------------------------------------------------- a message from the developer
// A message and gold an admin left this player, from the Admin tab's Feedback view (js/admin.js; the relay keeps it in
// their profile and hands it over once: server/index.js deliverAdminNotes). The game adds the gold at once (a Steam
// player's is already in their Steam wallet, which comes with it), keeps the note in localStorage and shows it as a popup
// on the main menu once nothing else is open over it (the changelog, a name box, the quit box, another screen) for two
// checks in a row. Closing the popup tells the relay it was read (sent again after the next sign-in when offline). A note
// already shown or waiting is never taken twice, so its gold is added once.
const WOD_NOTES_KEY = 'wodPlayerNotes';
const WOD_NOTES_SEEN_MAX = 50;
const WodNotes = { el: null, open: null, timer: null, clearTicks: 0, returnFocus: null };
function wodNotesState() {
    let s = null;
    try { s = JSON.parse(wodFeedbackRead(WOD_NOTES_KEY) || 'null'); } catch(_) {}
    s = s && typeof s === 'object' ? s : {};
    const ids = v => Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
    return { pending: Array.isArray(s.pending) ? s.pending.filter(n => n && typeof n.id === 'string') : [], seen: ids(s.seen), unsent: ids(s.unsent) };
}
function wodNotesSave(s) {
    wodFeedbackStore(WOD_NOTES_KEY, JSON.stringify({ pending: s.pending.slice(-20), seen: s.seen.slice(-WOD_NOTES_SEEN_MAX), unsent: s.unsent.slice(-WOD_NOTES_SEEN_MAX) }));
}
/** A note from the relay (player_note): its gold added, kept to show. */
function wodNotesTake(d) {
    const id = String((d && d.id) || '');
    if(!/^[a-f0-9]{12}$/.test(id)) return;
    const s = wodNotesState();
    if(s.seen.includes(id) || s.pending.some(n => n.id === id)) return;
    const gold = Math.max(0, Math.min(1000, d.gold | 0)), grant = Math.max(0, Math.min(1000, d.grant | 0));
    if(d.wallet || d.profile) { if(typeof wodCmApplyWallet === 'function') wodCmApplyWallet(d); }
    else if(grant && typeof wodGrantGold === 'function') wodGrantGold(grant);
    s.pending.push({ id, at: Number(d.at) || Date.now(), text: String(d.text || '').slice(0, 1000), gold });
    wodNotesSave(s);
    wodNotesWatch();
}
/** The main menu is showing and nothing else is open over it. */
function wodNotesMenuClear() {
    if(typeof gameState !== 'undefined' && gameState !== 'MENU') return false;
    const menu = document.getElementById('mainMenu');
    if(!menu || menu.classList.contains('hidden') || !menu.getClientRects().length) return false;
    for(const el of document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"], .overlay')) {
        if(el === menu || (WodNotes.el && el === WodNotes.el.dlg)) continue;
        if(el.classList.contains('hidden') || !el.getClientRects().length) continue;
        const cs = getComputedStyle(el);
        if(cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
        return false;
    }
    return true;
}
function wodNotesWatch() {
    if(WodNotes.timer || typeof document === 'undefined') return;
    if(!wodNotesState().pending.length) return;
    WodNotes.clearTicks = 0;
    WodNotes.timer = setInterval(() => {
        if(WodNotes.open) return;
        const s = wodNotesState();
        if(!s.pending.length) { clearInterval(WodNotes.timer); WodNotes.timer = null; return; }
        WodNotes.clearTicks = wodNotesMenuClear() ? WodNotes.clearTicks + 1 : 0;
        if(WodNotes.clearTicks >= 2) wodNotesShow(s.pending[0]);
    }, 1000);
}
function wodNotesDialog() {
    if(WodNotes.el && WodNotes.el.dlg.isConnected) return WodNotes.el;
    const make = (tag, cls, text) => { const e = document.createElement(tag); if(cls) e.className = cls; if(text) e.textContent = text; return e; };
    const dlg = make('div', 'mp-host-dlg wod-note-dlg hidden');
    dlg.id = 'wodPlayerNoteDlg';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-labelledby', 'wodPlayerNoteTitle');
    dlg.setAttribute('aria-hidden', 'true');
    const panel = make('div', 'panel');
    panel.tabIndex = -1;
    const title = make('h3');
    title.id = 'wodPlayerNoteTitle';
    // (the admin's own words: shown as written, never translated)
    const text = make('p', 'wod-note-text');
    text.setAttribute('data-no-i18n', '');
    const gold = make('p', 'wod-note-gold');
    const actions = make('div', 'mp-host-dlg-actions');
    const ok = make('button', 'menu-btn', 'OK');
    ok.type = 'button';
    ok.id = 'wodPlayerNoteOk';
    actions.append(ok);
    panel.append(title, text, gold, actions);
    dlg.append(panel);
    document.body.appendChild(dlg);
    ok.addEventListener('click', wodNotesClose);
    WodNotes.el = { dlg, panel, title, text, gold, ok };
    return WodNotes.el;
}
function wodNotesShow(n) {
    const el = wodNotesDialog();
    WodNotes.open = n.id;
    WodNotes.returnFocus = document.activeElement;
    el.title.textContent = n.text ? 'A message from the developer' : 'A gift from the developer';
    el.text.textContent = n.text || '';
    el.text.hidden = !n.text;
    el.gold.textContent = n.gold ? 'You received ' + n.gold + ' gold.' : '';
    el.gold.hidden = !n.gold;
    el.dlg.classList.remove('hidden');
    el.dlg.setAttribute('aria-hidden', 'false');
    setTimeout(() => { try { el.ok.focus({ preventScroll: true }); } catch(_) {} }, 30);
}
function wodNotesClose() {
    const id = WodNotes.open, el = WodNotes.el;
    if(!id || !el) return;
    WodNotes.open = null;
    el.dlg.classList.add('hidden');
    el.dlg.setAttribute('aria-hidden', 'true');
    const s = wodNotesState();
    s.pending = s.pending.filter(n => n.id !== id);
    if(!s.seen.includes(id)) s.seen.push(id);
    const sent = typeof WodMultiplayer !== 'undefined' && typeof WodMultiplayer.playerNoteSeen === 'function' && WodMultiplayer.api && WodMultiplayer.api.registered && WodMultiplayer.playerNoteSeen(id);
    if(!sent && !s.unsent.includes(id)) s.unsent.push(id);
    wodNotesSave(s);
    const back = WodNotes.returnFocus;
    WodNotes.returnFocus = null;
    try { if(back && back.isConnected && typeof back.focus === 'function') back.focus(); } catch(_) {}
    WodNotes.clearTicks = 0;
}
if(typeof addEventListener === 'function') {
    addEventListener('wod-mp-PlayerNote', ev => wodNotesTake((ev && ev.detail) || {}));
    // (read while offline: the relay is told after the next sign-in)
    addEventListener('wod-mp-Registered', () => setTimeout(() => {
        const s = wodNotesState();
        if(!s.unsent.length || typeof WodMultiplayer === 'undefined' || typeof WodMultiplayer.playerNoteSeen !== 'function') return;
        s.unsent = s.unsent.filter(id => !WodMultiplayer.playerNoteSeen(id));
        wodNotesSave(s);
    }, 500));
    // (while the popup is open no other part of the game sees a key: Esc or Enter closes it, Tab stays on its button)
    addEventListener('keydown', ev => {
        if(!WodNotes.open) return;
        ev.stopImmediatePropagation();
        if(ev.key === 'Escape' || ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); wodNotesClose(); return; }
        if(ev.key === 'Tab') { ev.preventDefault(); try { WodNotes.el.ok.focus(); } catch(_) {} }
    }, true);
    // (notes kept from an earlier start wait for the start-up popups first)
    setTimeout(wodNotesWatch, 3000);
}
