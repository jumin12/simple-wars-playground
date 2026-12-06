'use strict';
// Supporters in the credits. A player who bought the Supporter Pack in the game may put
// one name in the game's credits, under Supporters: right after the purchase a box asks for it, filled in with their
// player name, which they may keep or replace with any name (a first and last name, say). The relay checks the purchase
// and the name (server/credits.js, server/name-filter.js). The Credits screen lists the names (kept on this device too,
// for when the game is offline) and lets a supporter add or change theirs later.

const WOD_CREDIT_NAME_MAX = 32;
const wodCredits = { names: null, status: null, asking: false, purchased: false };

function wodCreditsApi() { return typeof WodMultiplayer !== 'undefined' && WodMultiplayer.api && WodMultiplayer.api.socketOpen && WodMultiplayer.creditsSend ? WodMultiplayer : null; }
function wodCreditsCached() {
    if(wodCredits.names) return wodCredits.names;
    try { const l = JSON.parse(localStorage.getItem('wodCreditsNames') || '[]'); return Array.isArray(l) ? l.filter(n => typeof n === 'string').slice(0, 500) : []; } catch(_) { return []; }
}
function wodCreditsKeep(names) {
    wodCredits.names = Array.isArray(names) ? names.map(String).slice(0, 500) : [];
    try { localStorage.setItem('wodCreditsNames', JSON.stringify(wodCredits.names)); } catch(_) {}
    wodCreditsRenderList();
}
function wodCreditsRenderList() {
    const ul = document.getElementById('wodCreditsSupporterList');
    if(!ul) return;
    const names = wodCreditsCached();
    ul.replaceChildren(...names.map(n => { const li = document.createElement('li'); li.textContent = n; return li; }));
    ul.hidden = !names.length;
    const btn = document.getElementById('wodCreditsAddName'), st = wodCredits.status;
    if(btn) {
        btn.hidden = !(st && st.eligible);
        btn.textContent = st && st.entry ? 'Change your name in the credits' : 'Add your name';
    }
}
/** The Credits screen opened (js/game.js showPanel): the names as last seen, then fresh from the relay. */
function wodCreditsOnOpen() {
    wodCreditsRenderList();
    const mp = wodCreditsApi();
    if(!mp) return;
    mp.creditsSend({ t: 'credits_list' });
    if(mp.api.registered) mp.creditsSend({ t: 'credits_status' });
}

// ---------- the name box ----------

function wodCreditsCleanName(raw) {
    return String(raw == null ? '' : raw).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/gu, '').replace(/\s+/g, ' ').trim();
}
/** The checks the game can make itself (the relay also refuses links and offensive words). '' when the name is fine. */
function wodCreditsNameProblem(name) {
    if(name.length < 2) return 'Use at least two letters.';
    if(name.length > WOD_CREDIT_NAME_MAX) return 'Use at most 32 characters: a player name or a first and last name.';
    if(!/^[\p{L}\p{M}\p{N} .'\-_’]+$/u.test(name)) return "Use letters, numbers, spaces and . ' - _ only.";
    if((name.match(/\p{L}/gu) || []).length < 2) return 'Use at least two letters.';
    return '';
}
function wodCreditsAskName() {
    const dlg = document.getElementById('wodCreditsNameDlg');
    if(!dlg || !dlg.classList.contains('hidden')) return;
    const st = wodCredits.status || {}, fld = dlg.querySelector('#wodCreditsNameFld');
    fld.value = (st.entry && st.entry.name) || (typeof wodProfileName === 'function' ? wodProfileName() : '') || '';
    dlg.querySelector('#wodCreditsNameMsg').textContent = '';
    dlg.querySelector('#wodCreditsNameOk').disabled = false;
    dlg.querySelector('#wodCreditsNameOk').textContent = st.entry ? 'Save' : 'Add to the credits';
    dlg.querySelector('#wodCreditsNameTitle').textContent = st.entry ? 'Your name in the credits' : 'Thank you for your support!';
    dlg.classList.remove('hidden');
    dlg.setAttribute('aria-hidden', 'false');
    wodCredits.asking = true;
    setTimeout(() => { try { fld.focus(); fld.select(); } catch(_) {} }, 40);
}
function wodCreditsCloseName() {
    const dlg = document.getElementById('wodCreditsNameDlg');
    if(!dlg) return;
    dlg.classList.add('hidden');
    dlg.setAttribute('aria-hidden', 'true');
    wodCredits.asking = false;
    clearTimeout(wodCredits.timer);
}
function wodCreditsSubmit() {
    const dlg = document.getElementById('wodCreditsNameDlg');
    if(!dlg) return;
    const fld = dlg.querySelector('#wodCreditsNameFld'), msg = dlg.querySelector('#wodCreditsNameMsg'), ok = dlg.querySelector('#wodCreditsNameOk');
    const name = wodCreditsCleanName(fld.value);
    const problem = wodCreditsNameProblem(name);
    if(problem) { msg.textContent = problem; fld.focus(); return; }
    const mp = wodCreditsApi();
    if(!mp || !mp.api.registered) { msg.textContent = 'Connect to the internet to put your name in the credits.'; return; }
    ok.disabled = true;
    msg.textContent = 'Adding your name…';
    mp.creditsSend({ t: 'credits_set', name });
    clearTimeout(wodCredits.timer);
    wodCredits.timer = setTimeout(() => { ok.disabled = false; msg.textContent = 'The game server did not answer. Try again.'; }, 12000);
}
(function wodCreditsWire() {
    const dlg = document.getElementById('wodCreditsNameDlg');
    if(dlg) {
        dlg.querySelector('#wodCreditsNameOk').addEventListener('click', wodCreditsSubmit);
        // (not now: the Credits screen keeps an Add your name button, and the box comes back after another purchase)
        dlg.querySelector('#wodCreditsNameLater').addEventListener('click', () => { wodCreditsMarkAsked(); wodCreditsCloseName(); });
        dlg.addEventListener('keydown', ev => {
            if(ev.key === 'Enter') { ev.preventDefault(); wodCreditsSubmit(); }
            else if(ev.key === 'Escape') { ev.preventDefault(); wodCreditsMarkAsked(); wodCreditsCloseName(); }
            ev.stopPropagation();
        });
    }
    const add = document.getElementById('wodCreditsAddName');
    if(add) add.addEventListener('click', wodCreditsAskName);
})();
function wodCreditsAskedKey() { try { return 'wodCreditsAsked:' + (typeof wodEnsurePlayerId === 'function' ? wodEnsurePlayerId() : ''); } catch(_) { return 'wodCreditsAsked'; } }
function wodCreditsMarkAsked() { try { localStorage.setItem(wodCreditsAskedKey(), '1'); } catch(_) {} }
function wodCreditsWasAsked() { try { return localStorage.getItem(wodCreditsAskedKey()) === '1'; } catch(_) { return false; } }

// The box comes up on its own for a supporter without a name in the credits: right after buying the Supporter Pack, or once on
// the menu for one who bought before (and not again after Not now, until another purchase).
function wodCreditsMaybeAsk() {
    const st = wodCredits.status;
    if(!st || !st.eligible || st.entry || wodCredits.asking) return;
    if(!wodCredits.purchased && wodCreditsWasAsked()) return;
    if(typeof gameState !== 'undefined' && gameState === 'PLAYING') { wodCredits.pendingAsk = true; return; }
    const other = document.querySelector('.wod-welcome-dlg:not(.hidden)');
    if(other) { wodCredits.pendingAsk = true; return; }
    wodCredits.pendingAsk = false;
    wodCredits.purchased = false;
    wodCreditsAskName();
}
setInterval(() => { if(wodCredits.pendingAsk) wodCreditsMaybeAsk(); }, 2000);

addEventListener('wod-mp-Credits', ev => {
    const m = ev.detail || {};
    const dlg = document.getElementById('wodCreditsNameDlg');
    if(m.t === 'credits_list') wodCreditsKeep(m.names || []);
    else if(m.t === 'credits_status') {
        wodCredits.status = { eligible: !!m.eligible, entry: m.entry || null };
        wodCreditsRenderList();
        wodCreditsMaybeAsk();
    } else if(m.t === 'credits_saved') {
        clearTimeout(wodCredits.timer);
        wodCredits.status = { eligible: true, entry: { name: m.name } };
        wodCreditsMarkAsked();
        if(Array.isArray(m.names)) wodCreditsKeep(m.names);
        wodCreditsCloseName();
        if(typeof showNotification === 'function') showNotification('Thank you! You are in the credits as ' + m.name + '.', 'success');
    } else if(m.t === 'credits_error') {
        clearTimeout(wodCredits.timer);
        if(dlg && !dlg.classList.contains('hidden')) {
            dlg.querySelector('#wodCreditsNameMsg').textContent = m.msg || 'That name cannot go in the credits.';
            dlg.querySelector('#wodCreditsNameOk').disabled = false;
        }
    }
});
// (signed in: is this player a supporter, and are they in the credits yet?)
addEventListener('wod-mp-Registered', () => { const mp = wodCreditsApi(); if(mp) mp.creditsSend({ t: 'credits_status' }); });
// (a Steam purchase went through: if it was the Supporter Pack, the box asks for the name; the result names the
// product, and a relay too old to say so is asked only when the wallet shows the pack)
addEventListener('wod-steam-store-update', ev => {
    const r = ev.detail || {};
    if(!(r.wallet && r.status === 'Succeeded')) return;
    if(r.sku ? r.sku !== 'supporter' : !r.wallet.supporter) return;
    wodCredits.purchased = true;
    const mp = wodCreditsApi();
    if(mp && mp.api.registered) mp.creditsSend({ t: 'credits_status' });
});
