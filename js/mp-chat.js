// Multiplayer room chat: preset lines only, in the game lobby and during the match.
// Part of the game script; loaded by index.html in a fixed order (see the list there), after multiplayer.js.
//
// Nobody can type: a player picks one of the emoji or phrases below and the relay passes on only its id
// (server/index.js 'chat': shape-checked, rate-limited, last 20 kept for players who join later). A line can go to
// everyone or, privately, to one player (the To picker; offered only by a relay that keeps it private). In the lobby
// the chat shares a panel under the seats with the match settings: two tabs, Chat and Match settings. To change the
// presets, edit these two lists; an id the other player's game doesn't know is simply not shown, so keep ids stable
// (lowercase letters, digits and _, at most 24 characters) and give new presets new ids.

const WOD_MP_CHAT_EMOJI = [
    // battle
    ['e_swords', '⚔️', 'Crossed swords'], ['e_shield', '🛡️', 'Shield'], ['e_boom', '💥', 'Boom'], ['e_fire', '🔥', 'Fire'],
    ['e_bomb', '💣', 'Bomb'], ['e_target', '🎯', 'Target'], ['e_castle', '🏰', 'Castle'], ['e_flag', '🚩', 'Flag'],
    // command and the end of the match
    ['e_crown', '👑', 'Crown'], ['e_trophy', '🏆', 'Trophy'], ['e_medal', '🎖️', 'Medal'], ['e_white_flag', '🏳️', 'White flag'],
    ['e_handshake', '🤝', 'Handshake'], ['e_hourglass', '⏳', 'Hourglass'], ['e_ship', '🚢', 'Ship'], ['e_horse', '🐎', 'Horse'],
    // reactions
    ['e_thumbs', '👍', 'Thumbs up'], ['e_clap', '👏', 'Applause'], ['e_laugh', '😂', 'Laughing'], ['e_wow', '😮', 'Surprised'],
    ['e_angry', '😤', 'Fuming'], ['e_scream', '😱', 'Screaming'], ['e_cry', '😢', 'Crying'], ['e_skull', '💀', 'Skull']
];

const WOD_MP_CHAT_PHRASES = [
    ['Lobby', [['p_hello', 'Hello!'], ['p_gl', 'Good luck!'], ['p_hf', 'Have fun!'], ['p_ready', 'Ready!'],
        ['p_wait', 'Wait for me'], ['p_start', 'Start the match!']]],
    ['Battle', [['p_attack', 'Attack!'], ['p_hold', 'Hold the line!'], ['p_help', 'Help me!'], ['p_coming', 'On my way!'],
        ['p_watch', 'Watch your back!'], ['p_nice', 'Nice move!'], ['p_ouch', 'Ouch!'], ['p_nottoday', 'Not today!']]],
    ['Diplomacy', [['p_truce', 'Truce?'], ['p_team', "Let's team up!"], ['p_leave', 'Leave me alone!'], ['p_betray', 'Betrayal!']]],
    ['After the battle', [['p_gg', 'Good game!'], ['p_wp', 'Well played!'], ['p_rematch', 'Rematch?'], ['p_thanks', 'Thanks!'],
        ['p_sorry', 'Sorry!'], ['p_brb', 'Back in a minute']]]
];

/** id -> { kind: 'emoji' | 'phrase', text, label } */
const WOD_MP_CHAT_BY_ID = (() => {
    const out = Object.create(null);
    for(const [id, text, label] of WOD_MP_CHAT_EMOJI) out[id] = { kind: 'emoji', text, label };
    for(const [, list] of WOD_MP_CHAT_PHRASES) for(const [id, text] of list) out[id] = { kind: 'phrase', text, label: text };
    return out;
})();


const wodMpChat = { log: [], tab: 'emoji', open: false, lastSentAt: 0, muted: false, note: '', noteTimer: 0, fresh: [], to: 0, scroll: { emoji: 0, phrases: 0 } };
try { wodMpChat.muted = localStorage.getItem('wodMpChatMuted') === '1'; } catch(_) {}
// (players muted one by one, by name: names are unique, so a mute follows the player into later rooms; kept on this device)
wodMpChat.mutedNames = new Set();
wodMpChat.muteMenu = false;
try { for(const n of JSON.parse(localStorage.getItem('wodMpChatMutedPlayers') || '[]')) if(typeof n === 'string') wodMpChat.mutedNames.add(n); } catch(_) {}

function wodMpChatApi() { return typeof WodMultiplayer !== 'undefined' ? WodMultiplayer : null; }
function wodMpChatMySlot() { const mp = wodMpChatApi(); return mp ? (mp.api.slot | 0) : 0; }
function wodMpChatInMatch() { return typeof gameState !== 'undefined' && gameState === 'PLAYING' && !!(gameData.mp && gameData.mp.enabled); }
function wodMpChatEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

/** The colour a seat shows in chat: its faction colour in the match, its lobby colour before. */
function wodMpChatSlotColor(slot) {
    if(!(slot > 0)) return '#8b97a3';
    if(wodMpChatInMatch() && typeof factionColors !== 'undefined' && factionColors[slot]) return wodFactionColor(slot);
    if(typeof wodMpLobbyEffectiveSlotColor === 'function') return wodShowColor(wodMpLobbyEffectiveSlotColor(window.wodMpRoomMeta || {}, slot)) || '#8b97a3';
    return '#8b97a3';
}

/** The other people in the room: players connected to it, never an AI seat (an AI reads nothing). A player who
 *  leaves a match hands their seat to the AI and drops out of this list. [{ slot, name }] */
function wodMpChatOthers() {
    const mp = wodMpChatApi();
    if(!mp || !mp.api.code) return [];
    const meta = window.wodMpRoomMeta || {}, mine = wodMpChatMySlot(), st = meta.seatTypes || [];
    const seats = Array.isArray(meta.occupiedSlots) ? meta.occupiedSlots : [];
    return seats.filter(s => (s | 0) > 0 && (s | 0) !== mine && st[(s | 0) - 1] !== 'bot').map(s => ({
        slot: s | 0, name: typeof wodMpDisplayNameForSlot === 'function' ? wodMpDisplayNameForSlot(s | 0, { meta }) : 'Seat ' + s
    }));
}
/** Who a private line can go to: the other players. Empty when the relay can't keep a line private (an older relay
 *  would show it to everyone). */
function wodMpChatRecipients() {
    const mp = wodMpChatApi();
    return mp && mp.api.chatPrivate ? wodMpChatOthers() : [];
}
/** Nobody else here but AI: nothing to say, and nobody to say it to. */
function wodMpChatAlone() { return wodMpChatOthers().length === 0; }

/** Sends a preset line to everyone, or privately to the player picked in To (a short wait between lines; the relay
 *  also limits them). */
function wodMpChatSend(id) {
    const mp = wodMpChatApi();
    if(!mp || !mp.sendChat || !WOD_MP_CHAT_BY_ID[id] || !mp.api.code || wodMpChatAlone()) return;
    const now = Date.now();
    if(now - wodMpChat.lastSentAt < 800) { wodMpChatNote('Wait a moment before sending another.'); return; }
    if(wodMpChat.to && !wodMpChatRecipients().some(r => r.slot === wodMpChat.to)) { wodMpChat.to = 0; wodMpChatNote('That player has left. Sending to everyone.'); return; }
    wodMpChat.lastSentAt = now;
    if(mp.sendChat(id, wodMpChat.to) === false) { wodMpChatNote('Private messages are not available on this server.'); return; }
    if(wodMpChatInMatch()) wodMpChatSetOpen(false);
}

function wodMpChatNote(text) {
    wodMpChat.note = text;
    clearTimeout(wodMpChat.noteTimer);
    wodMpChat.noteTimer = setTimeout(() => { wodMpChat.note = ''; wodMpChatRenderAll(); }, 2600);
    wodMpChatRenderAll();
}

function wodMpChatSetMuted(muted) {
    wodMpChat.muted = !!muted;
    try { localStorage.setItem('wodMpChatMuted', muted ? '1' : '0'); } catch(_) {}
    wodMpChatRenderAll(true);
}
function wodMpChatNameKey(name) { return String(name || '').trim().toLowerCase(); }
function wodMpChatPlayerMuted(name) { return wodMpChat.mutedNames.has(wodMpChatNameKey(name)); }
/** Mute or unmute one player (by name). */
function wodMpChatSetPlayerMuted(name, muted) {
    const key = wodMpChatNameKey(name);
    if(!key) return;
    if(muted) wodMpChat.mutedNames.add(key); else wodMpChat.mutedNames.delete(key);
    try { localStorage.setItem('wodMpChatMutedPlayers', JSON.stringify([...wodMpChat.mutedNames].slice(-100))); } catch(_) {}
    wodMpChatRenderAll(true);
}
/** A line this player won't see: from someone else, with everyone muted or that player muted. */
function wodMpChatLineHidden(l) {
    if(l.slot === wodMpChatMySlot() && l.slot > 0) return false;
    return wodMpChat.muted || wodMpChatPlayerMuted(l.name);
}

function wodMpChatAdd(line, fresh) {
    if(!line || !WOD_MP_CHAT_BY_ID[line.id]) return; // (a preset from a newer game: nothing to show)
    wodMpChat.log.push(line);
    if(wodMpChat.log.length > 40) wodMpChat.log.splice(0, wodMpChat.log.length - 40);
    // (in the lobby, a line from someone else while Match settings is open shows as unread on the Chat tab)
    if(fresh && !wodMpChatInMatch() && wodMpLobbyPanel.tab === 'settings' && line.slot !== wodMpChatMySlot() && !wodMpChatLineHidden(line)) wodMpLobbyPanel.unread++;
    // (the match feed shows lines said during the match, not what was said in the lobby before it)
    if(fresh && wodMpChatInMatch() && !wodMpChatLineHidden(line)) {
        wodMpChat.fresh.push({ line, until: Date.now() + 9000 });
        if(wodMpChat.fresh.length > 3) wodMpChat.fresh.shift();
    }
    wodMpChatRenderAll();
}

function wodMpChatVisibleLog() {
    return wodMpChat.log.filter(l => !wodMpChatLineHidden(l));
}

/** The Mute menu: everyone else, or players one at a time (the other players in the room). */
function wodMpChatMuteHtml() {
    const others = wodMpChatOthers(), some = others.filter(o => wodMpChatPlayerMuted(o.name)).length;
    const label = wodMpChat.muted ? 'Muted' : some ? 'Muted ' + some : 'Mute';
    const item = (attr, on, text) => '<button type="button" role="menuitemcheckbox" aria-checked="' + on + '" class="mp-chat-mute-item' + (on ? ' on' : '') + '" ' + attr + '>' +
        '<span class="mp-chat-mute-box" aria-hidden="true"></span><span class="mp-chat-mute-name">' + wodMpChatEsc(text) + '</span></button>';
    return '<div class="mp-chat-mute-wrap">' +
        '<button type="button" class="mp-chat-mute" aria-haspopup="true" aria-expanded="' + wodMpChat.muteMenu + '" aria-pressed="' + (wodMpChat.muted || some > 0) + '" data-chat-mute-menu title="Hide messages from everyone else, or from one player">' + label + '</button>' +
        (wodMpChat.muteMenu ? '<div class="mp-chat-mute-menu" role="menu"><p class="mp-chat-mute-head">Hide messages from</p>' +
            item('data-chat-mute-all', wodMpChat.muted, 'Everyone else') +
            others.map(o => item('data-chat-mute-name="' + wodMpChatEsc(o.name) + '"', wodMpChatPlayerMuted(o.name), o.name)).join('') +
            (others.length ? '' : '<p class="mp-chat-mute-none">No other players here yet.</p>') + '</div>' : '') +
        '</div>';
}

/** One line: the sender's colour and name ("You → Name" for a private line you sent) and the emoji or phrase. */
function wodMpChatLineHtml(l) {
    const p = WOD_MP_CHAT_BY_ID[l.id];
    if(!p) return '';
    const mine = l.slot === wodMpChatMySlot() && l.slot > 0, priv = (l.to | 0) > 0;
    const who = mine ? (priv ? 'You → ' + (l.toName || 'Seat ' + l.to) : 'You') : (l.name || ('Seat ' + l.slot));
    return '<li class="mp-chat-line' + (mine ? ' mp-chat-line--mine' : '') + (priv ? ' mp-chat-line--private' : '') + '">' +
        '<span class="mp-chat-dot" style="background:' + wodMpChatEsc(wodMpChatSlotColor(l.slot)) + '"></span>' +
        '<span class="mp-chat-who">' + wodMpChatEsc(who) + '</span>' +
        (priv ? '<span class="mp-chat-private" title="Only you and ' + wodMpChatEsc(mine ? (l.toName || 'them') : (l.name || 'them')) + ' see this">Private</span>' : '') +
        (p.kind === 'emoji' ? '<span class="mp-chat-emoji" role="img" aria-label="' + wodMpChatEsc(p.label) + '">' + p.text + '</span>'
            : '<span class="mp-chat-text">' + wodMpChatEsc(p.text) + '</span>') + '</li>';
}

const WOD_MP_CHAT_ICONS = {
    prev: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

function wodMpChatToOptionsHtml() {
    const list = wodMpChatRecipients();
    if(wodMpChat.to && !list.some(r => r.slot === wodMpChat.to)) wodMpChat.to = 0;
    return '<option value="0">Everyone</option>' + list.map(r => '<option value="' + r.slot + '"' + (r.slot === wodMpChat.to ? ' selected' : '') + '>' + wodMpChatEsc(r.name) + ' (private)</option>').join('');
}

/** The picker: who it goes to, Emoji or Phrases, mute; then one row of presets that scrolls sideways with arrows. */
function wodMpChatPickerHtml() {
    const tab = wodMpChat.tab === 'phrases' ? 'phrases' : 'emoji', canPrivate = wodMpChatRecipients().length > 0;
    // (alone with AI seats, the presets are shown but can't be sent)
    const off = wodMpChatAlone() ? ' disabled' : '';
    let items = '';
    if(tab === 'emoji') items = WOD_MP_CHAT_EMOJI.map(([id, e, label]) =>
        '<button type="button" class="mp-chat-emoji-btn" data-chat-id="' + id + '" title="' + wodMpChatEsc(label) + '" aria-label="Send ' + wodMpChatEsc(label) + '"' + off + '>' + e + '</button>').join('');
    else items = WOD_MP_CHAT_PHRASES.map(([group, list]) => '<span class="mp-chat-group" aria-hidden="true">' + wodMpChatEsc(group) + '</span>' +
        list.map(([id, text]) => '<button type="button" class="mp-chat-phrase-btn" data-chat-id="' + id + '"' + off + '>' + wodMpChatEsc(text) + '</button>').join('')).join('');
    return '<div class="mp-chat-controls">' +
        (canPrivate ? '<label class="mp-chat-to-wrap"><span class="mp-chat-to-lbl">To</span><select class="mp-chat-to" data-chat-to aria-label="Send to">' + wodMpChatToOptionsHtml() + '</select></label>' : '') +
        '<div class="mp-chat-tabs" role="tablist">' +
        '<button type="button" role="tab" class="mp-chat-tab' + (tab === 'emoji' ? ' active' : '') + '" aria-selected="' + (tab === 'emoji') + '" data-chat-tab="emoji">Emoji</button>' +
        '<button type="button" role="tab" class="mp-chat-tab' + (tab === 'phrases' ? ' active' : '') + '" aria-selected="' + (tab === 'phrases') + '" data-chat-tab="phrases">Phrases</button></div>' +
        wodMpChatMuteHtml() + '</div>' +
        '<div class="mp-chat-strip mp-chat-strip--' + tab + '" role="tabpanel">' +
        '<button type="button" class="mp-chat-arrow" data-strip-dir="-1" aria-label="Previous ' + (tab === 'emoji' ? 'emoji' : 'phrases') + '">' + WOD_MP_CHAT_ICONS.prev + '</button>' +
        '<div class="mp-chat-track" data-strip="' + tab + '">' + items + '</div>' +
        '<button type="button" class="mp-chat-arrow" data-strip-dir="1" aria-label="More ' + (tab === 'emoji' ? 'emoji' : 'phrases') + '">' + WOD_MP_CHAT_ICONS.next + '</button></div>';
}

/** Puts a freshly drawn row back where the player left it, and greys out an arrow that has nowhere to go. */
function wodMpChatInitStrip(root) {
    const track = root && root.querySelector('.mp-chat-track');
    if(!track) return;
    track.scrollLeft = wodMpChat.scroll[track.dataset.strip] || 0;
    wodMpChatSyncArrows(track);
}
function wodMpChatSyncArrows(track) {
    const strip = track.closest('.mp-chat-strip');
    if(!strip) return;
    const max = track.scrollWidth - track.clientWidth;
    const [prev, next] = strip.querySelectorAll('.mp-chat-arrow');
    if(prev) prev.disabled = track.scrollLeft <= 1;
    if(next) next.disabled = track.scrollLeft >= max - 1;
    strip.classList.toggle('mp-chat-strip--fits', max <= 1);
}

/** Keeps the To list in step with who is in the room (without redrawing the presets under the player's finger). */
function wodMpChatSyncRecipients(root) {
    const sel = root && root.querySelector('[data-chat-to]');
    const canPrivate = wodMpChatRecipients().length > 0, alone = wodMpChatAlone();
    if(!!sel !== canPrivate) return false; // (the picker needs redrawing: a To list appears or goes)
    if(root._wodAlone !== alone) return false; // (or its presets turn on or off)
    if(sel) { const html = wodMpChatToOptionsHtml(); if(sel._wodHtml !== html) { sel.innerHTML = html; sel._wodHtml = html; sel.value = String(wodMpChat.to); } }
    return true;
}

/** Clicks inside a chat box: send a preset, scroll the row, switch tabs, mute, pick who it goes to. */
function wodMpChatWire(root) {
    if(!root || root._wodChatWired) return;
    root._wodChatWired = true;
    root.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if(!b || !root.contains(b)) return;
        ev.stopPropagation();
        if(b.dataset.chatId) wodMpChatSend(b.dataset.chatId);
        else if(b.dataset.stripDir) {
            const track = b.parentElement.querySelector('.mp-chat-track');
            if(track) track.scrollBy({ left: (b.dataset.stripDir === '1' ? 1 : -1) * Math.max(80, track.clientWidth - 56), behavior: 'smooth' });
        }
        else if(b.dataset.chatTab) { wodMpChat.tab = b.dataset.chatTab; wodMpChatRenderAll(true); }
        else if('chatMuteMenu' in b.dataset) { wodMpChat.muteMenu = !wodMpChat.muteMenu; wodMpChatRenderAll(true); }
        else if('chatMuteAll' in b.dataset) wodMpChatSetMuted(!wodMpChat.muted);
        else if('chatMuteName' in b.dataset) wodMpChatSetPlayerMuted(b.dataset.chatMuteName, !wodMpChatPlayerMuted(b.dataset.chatMuteName));
        else if('chatToggle' in b.dataset) wodMpChatSetOpen(!wodMpChat.open);
    });
    root.addEventListener('change', ev => {
        if(!ev.target.matches('[data-chat-to]')) return;
        wodMpChat.to = parseInt(ev.target.value, 10) || 0;
        root.classList.toggle('mp-chat--private', wodMpChat.to > 0);
    });
    // (the row remembers where it was scrolled to, and its arrows follow)
    root.addEventListener('scroll', ev => {
        const t = ev.target;
        if(!t.classList || !t.classList.contains('mp-chat-track')) return;
        wodMpChat.scroll[t.dataset.strip] = t.scrollLeft;
        wodMpChatSyncArrows(t);
    }, true);
    // (the mouse wheel scrolls the row sideways)
    root.addEventListener('wheel', ev => {
        const t = ev.target.closest && ev.target.closest('.mp-chat-track');
        if(!t || Math.abs(ev.deltaY) <= Math.abs(ev.deltaX)) return;
        t.scrollLeft += ev.deltaY;
        ev.preventDefault();
    }, { passive: false });
    // (clicks and touches on the chat never reach the map underneath)
    for(const type of ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'contextmenu']) root.addEventListener(type, ev => ev.stopPropagation(), { passive: true });
}

// ---------- the lobby: a panel under the seats with two tabs, Chat and Match settings ----------

/** The open tab ('chat' or 'settings'; null: not chosen yet in this room) and lines said while settings was open. */
const wodMpLobbyPanel = { tab: null, unread: 0 };

/** A new room opens on Chat, except for a host still alone in it: setting up the seats comes first, and there is nobody
 *  to talk to yet. The tab is never switched by itself after that. */
function wodMpLobbyPanelTab() {
    if(!wodMpLobbyPanel.tab) {
        const mp = wodMpChatApi();
        wodMpLobbyPanel.tab = mp && mp.api.isHost && wodMpChatAlone() ? 'settings' : 'chat';
    }
    return wodMpLobbyPanel.tab;
}

function wodMpLobbySetTab(tab, focus) {
    wodMpLobbyPanel.tab = tab === 'settings' ? 'settings' : 'chat';
    if(wodMpLobbyPanel.tab === 'chat') wodMpLobbyPanel.unread = 0;
    wodMpLobbyApplyTab();
    if(focus) document.querySelector('#mpGlPanel [data-gl-tab="' + wodMpLobbyPanel.tab + '"]')?.focus();
    if(wodMpLobbyPanel.tab === 'chat') wodMpChatRenderLobby();
}

function wodMpLobbyApplyTab() {
    const panel = document.getElementById('mpGlPanel');
    if(!panel) return;
    const tab = wodMpLobbyPanelTab();
    if(!panel._wodTabsWired) {
        panel._wodTabsWired = true;
        panel.querySelectorAll('[data-gl-tab]').forEach(b => b.addEventListener('click', () => wodMpLobbySetTab(b.dataset.glTab)));
        // (Left and Right move between the tabs, as in any tab list)
        panel.querySelector('.mp-gl-panel-tabs').addEventListener('keydown', ev => {
            if(ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
            ev.preventDefault();
            wodMpLobbySetTab(wodMpLobbyPanel.tab === 'chat' ? 'settings' : 'chat', true);
        });
    }
    for(const b of panel.querySelectorAll('[data-gl-tab]')) {
        const on = b.dataset.glTab === tab;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
    }
    for(const [id, key] of [['mpGlChat', 'chat'], ['mpGlSettingsPane', 'settings']]) {
        const pane = document.getElementById(id);
        if(!pane) continue;
        pane.classList.toggle('mp-gl-pane--off', key !== tab);
        pane.setAttribute('aria-hidden', String(key !== tab));
    }
    const badge = panel.querySelector('.mp-gl-panel-unread');
    if(badge) { badge.hidden = !(tab === 'settings' && wodMpLobbyPanel.unread > 0); badge.textContent = wodMpLobbyPanel.unread > 9 ? '9+' : String(wodMpLobbyPanel.unread); }
}

function wodMpChatRenderLobby(picker) {
    const box = document.getElementById('mpGlChat');
    if(!box) return;
    wodMpChatWire(box);
    wodMpLobbyApplyTab();
    const log = box.querySelector('.mp-chat-log'), pick = box.querySelector('.mp-chat-picker'), note = box.querySelector('.mp-chat-note');
    const lines = wodMpChatVisibleLog();
    const alone = wodMpChatAlone();
    if(log) {
        const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
        log.innerHTML = lines.length ? lines.map(wodMpChatLineHtml).join('')
            : '<li class="mp-chat-empty">' + (wodMpChat.muted ? 'Chat is muted.' : alone ? 'Chat opens when another player joins.' : 'No messages yet. Pick an emoji or a phrase to say hello.') + '</li>';
        if(atBottom || !log._wodSeen) log.scrollTop = log.scrollHeight;
        log._wodSeen = true;
    }
    if(pick && (!wodMpChatSyncRecipients(pick) || picker || !pick.firstChild)) { pick.innerHTML = wodMpChatPickerHtml(); pick._wodAlone = alone; wodMpChatInitStrip(pick); }
    else if(pick) { const t = pick.querySelector('.mp-chat-track'); if(t) wodMpChatSyncArrows(t); }
    box.classList.toggle('mp-chat--private', wodMpChat.to > 0);
    box.classList.toggle('mp-chat--alone', alone);
    if(note) { note.textContent = wodMpChat.note; note.hidden = !wodMpChat.note; }
}

// ---------- the match: a chat button and a short feed of the latest lines ----------

function wodMpChatEnsureDock() {
    let dock = document.getElementById('wodMpChatDock');
    if(dock) return dock;
    dock = document.createElement('div');
    dock.id = 'wodMpChatDock';
    dock.className = 'mp-chat-dock';
    dock.hidden = true;
    dock.innerHTML = '<ol class="mp-chat-feed" aria-live="polite"></ol>' +
        '<div class="mp-chat-pop" role="dialog" aria-label="Chat" hidden><ol class="mp-chat-log"></ol><p class="mp-chat-note" hidden></p><div class="mp-chat-picker"></div></div>' +
        '<button type="button" class="mp-chat-toggle" data-chat-toggle aria-expanded="false" title="Chat (emoji and phrases)">' +
        '<span aria-hidden="true">💬</span><span class="mp-chat-toggle-lbl">Chat</span></button>';
    document.body.appendChild(dock);
    wodMpChatWire(dock);
    return dock;
}

function wodMpChatSetOpen(open) {
    wodMpChat.open = !!open;
    wodMpChatRenderAll();
}

function wodMpChatRenderDock(full) {
    // (a match against AI only has no chat: there is nobody to read it)
    // (nor does someone watching a match: they are not in its room)
    const inMatch = wodMpChatInMatch() && !gameData.mp.watching && !wodMpChatAlone();
    const dock = inMatch ? wodMpChatEnsureDock() : document.getElementById('wodMpChatDock');
    if(!dock) return;
    if(dock.hidden !== !inMatch) { dock.hidden = !inMatch; full = true; }
    if(!inMatch) { wodMpChat.open = false; return; }
    const now = Date.now();
    wodMpChat.fresh = wodMpChat.fresh.filter(f => f.until > now);
    const feed = dock.querySelector('.mp-chat-feed'), pop = dock.querySelector('.mp-chat-pop'), btn = dock.querySelector('.mp-chat-toggle');
    // (each new line shows for 9 s and fades over its last 1.5 s)
    feed.innerHTML = wodMpChat.open ? '' : wodMpChat.fresh.map(f => wodMpChatLineHtml(f.line).replace('<li class="mp-chat-line', '<li style="opacity:' + Math.min(1, (f.until - now) / 1500).toFixed(2) + '" class="mp-chat-line')).join('');
    wodMpChatPlaceDock(dock);
    if(!full) return;
    pop.hidden = !wodMpChat.open;
    btn.setAttribute('aria-expanded', String(wodMpChat.open));
    btn.classList.toggle('active', wodMpChat.open);
    dock.classList.toggle('mp-chat--private', wodMpChat.to > 0);
    if(wodMpChat.open) {
        // (the whole log, three lines in view: it follows the newest line unless the player has scrolled up to read)
        const log = pop.querySelector('.mp-chat-log'), lines = wodMpChatVisibleLog();
        const follow = !pop._wodWasOpen || log.scrollHeight - log.scrollTop - log.clientHeight < 24;
        log.innerHTML = lines.length ? lines.map(wodMpChatLineHtml).join('') : '<li class="mp-chat-empty">' + (wodMpChat.muted ? 'Chat is muted.' : 'No messages yet.') + '</li>';
        if(follow) log.scrollTop = log.scrollHeight;
        const pick = pop.querySelector('.mp-chat-picker');
        const pickKey = wodMpChat.tab + wodMpChat.muted + wodMpChat.muteMenu + [...wodMpChat.mutedNames].join('|');
        if(!wodMpChatSyncRecipients(pick) || !pop._wodWasOpen || pick._wodTab !== pickKey) {
            pick.innerHTML = wodMpChatPickerHtml(); pick._wodTab = pickKey; pick._wodAlone = wodMpChatAlone(); wodMpChatInitStrip(pick);
        }
    }
    pop._wodWasOpen = wodMpChat.open;
    const note = pop.querySelector('.mp-chat-note');
    note.textContent = wodMpChat.note; note.hidden = !wodMpChat.note || !wodMpChat.open;
}

/** Desktop: bottom-left, above the unit groups and the build bar. Phone layout: top-left, under the status bar. The
 *  open chat never runs off the screen: its preset row scrolls instead. */
function wodMpChatPlaceDock(dock) {
    const phone = window.innerWidth <= 900;
    dock.classList.toggle('mp-chat-dock--top', phone);
    if(phone) {
        const status = document.querySelector('#inGameUI .wod-m-status');
        const r = status && status.getBoundingClientRect();
        dock.style.top = Math.round((r && r.height > 2 ? r.bottom : 96) + 8) + 'px';
        dock.style.bottom = '';
    } else {
        let top = window.innerHeight;
        for(const sel of ['#wodCommandHud', '#wodPcProdRoot']) {
            const el = document.querySelector(sel), r = el && el.getBoundingClientRect();
            if(r && r.width > 2 && r.height > 2 && r.top > window.innerHeight * 0.5) top = Math.min(top, r.top);
        }
        dock.style.bottom = Math.round(window.innerHeight - top + 10) + 'px';
        dock.style.top = '';
    }
}

/** Redraws both chat boxes; picker: also rebuild the lobby's preset row (after a tab or mute change). */
function wodMpChatRenderAll(picker) {
    wodMpChatRenderLobby(picker);
    wodMpChatRenderDock(true);
}

// ---------- the relay's messages (multiplayer-client.js emits them) ----------

window.addEventListener('wod-mp-Chat', ev => wodMpChatAdd(ev.detail, true));
window.addEventListener('wod-mp-ChatHistory', ev => {
    wodMpChat.log = [];
    for(const l of (ev.detail && ev.detail.items) || []) wodMpChatAdd({ slot: l.slot | 0, name: String(l.name || ''), id: String(l.id || ''), at: +l.at || 0 }, false);
});
window.addEventListener('wod-mp-ChatSlow', () => wodMpChatNote('Wait a moment before sending another.'));
window.addEventListener('wod-mp-ChatGone', () => { wodMpChat.to = 0; wodMpChatNote('That player has left. Sending to everyone.'); });
// (a new room starts with an empty chat, to everyone; leaving one closes it)
// (the tab is chosen a moment later: the game's own join handler, which runs after this one, sets the room's seats)
window.addEventListener('wod-mp-Joined', () => { wodMpChat.log = []; wodMpChat.fresh = []; wodMpChat.open = false; wodMpChat.to = 0; wodMpLobbyPanel.tab = null; wodMpLobbyPanel.unread = 0; setTimeout(() => wodMpChatRenderAll(true), 0); });
window.addEventListener('wod-mp-LeftLobby', () => { wodMpChat.log = []; wodMpChat.fresh = []; wodMpChat.open = false; wodMpChat.to = 0; wodMpLobbyPanel.tab = null; wodMpLobbyPanel.unread = 0; wodMpChatRenderAll(true); });
// (the colours and names in the lobby log, and the To list, follow the seats)
window.addEventListener('wod-mp-RoomMeta', () => setTimeout(() => wodMpChatRenderAll(), 0));
// (Escape closes the Mute menu, then an open chat, and goes no further: it doesn't also open the pause menu)
document.addEventListener('keydown', ev => {
    if(ev.key !== 'Escape') return;
    if(wodMpChat.muteMenu) { ev.stopPropagation(); ev.preventDefault(); wodMpChat.muteMenu = false; wodMpChatRenderAll(true); return; }
    if(wodMpChat.open) { ev.stopPropagation(); ev.preventDefault(); wodMpChatSetOpen(false); }
}, true);
// (a click anywhere else closes the Mute menu)
document.addEventListener('click', ev => {
    if(!wodMpChat.muteMenu || (ev.target.closest && ev.target.closest('.mp-chat-mute-wrap'))) return;
    wodMpChat.muteMenu = false;
    wodMpChatRenderAll(true);
}, true);
// (the dock follows the match: shown while one is being played, its feed fading line by line)
setInterval(() => { if(wodMpChatInMatch() || document.getElementById('wodMpChatDock')?.hidden === false) wodMpChatRenderDock(false); }, 250);
// (a resized window can make the row fit, or not: its arrows follow)
window.addEventListener('resize', () => document.querySelectorAll('.mp-chat-track').forEach(wodMpChatSyncArrows));
