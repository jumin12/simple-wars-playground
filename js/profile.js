'use strict';
// Profiles. The player's name: asked for when the game is first launched, one name for single player and multiplayer
// (the multiplayer display name, wodProgress.profile.mpDisplayName; the relay keeps names unique). The profile card:
// the player's own (from the main menu) or any other player's (a name in the leaderboard, a friend, a clan member, a
// lobby seat, a battle in a log), with their single-player and multiplayer stats and their last five battles; the
// player's own battles can be watched again (js/replay.js).

// ---------- the name ----------

function wodProfileName() { return String((wodProgress && wodProgress.profile && wodProgress.profile.mpDisplayName) || '').trim(); }
/** The name the game gives a player who has not picked one (js/multiplayer.js wodMpRegisterWithServer). */
function wodProfileAutoName() { try { return 'Commander ' + wodEnsurePlayerId().slice(4).replace('-', ''); } catch(_) { return ''; } }
function wodProfileNeedsName() { const n = wodProfileName(); return !n || n === wodProfileAutoName(); }
/** Whether the player has chosen or kept their name since names became one profile name (a returning player is asked
 *  once; wodProgress.profile.nameConfirmedAt, kept on the relay too). */
function wodProfileNameConfirmed() { return !!(wodProgress && wodProgress.profile && Number(wodProgress.profile.nameConfirmedAt) > 0); }
function wodProfileMarkNameConfirmed() {
    if(!wodProgress || !wodProgress.profile || wodProfileNameConfirmed()) return;
    wodProgress.profile.nameConfirmedAt = Date.now();
    scheduleSaveWodProgress();
    try { if(typeof scheduleCloudSyncProgress === 'function') scheduleCloudSyncProgress(); } catch(_) {}
}
const WOD_PROFILE_NAME_WORDS = [['Iron', 'Swift', 'Silent', 'Bold', 'Grey', 'Red', 'Storm', 'Northern', 'Lucky', 'Stone', 'Golden', 'Night'],
    ['Falcon', 'Marshal', 'Wolf', 'Lancer', 'Bear', 'Fox', 'Hussar', 'Captain', 'Raven', 'Tiger', 'Warden', 'Gunner']];
function wodProfileRandomName() {
    const [a, b] = WOD_PROFILE_NAME_WORDS, pick = l => l[Math.floor(Math.random() * l.length)];
    return pick(a) + pick(b) + (10 + Math.floor(Math.random() * 90));
}
/** Asks for the player's name. Resolves with the name kept (null when the box was closed without one).
 *  opts: {} the first launch; {returning:true} a player who had a name before names became one profile name, asked
 *  once, who may keep it; {rename:true} Change name on their card; {rename:true, refused:msg} the relay refused the
 *  name the game signed in with (another player has it). */
function wodProfileAskName(opts) {
    opts = opts || {};
    const dlg = document.getElementById('wodWelcomeNameDlg');
    if(!dlg) return Promise.resolve(null);
    const fld = dlg.querySelector('#wodWelcomeNameFld'), msg = dlg.querySelector('#wodWelcomeNameMsg'), ok = dlg.querySelector('#wodWelcomeNameOk');
    const mode = opts.refused ? 'refused' : opts.rename ? 'rename' : opts.returning ? 'returning' : 'first';
    dlg.querySelector('#wodWelcomeNameTitle').textContent = { first: 'Welcome, commander', returning: 'Welcome back, commander', rename: 'Change your name', refused: 'Choose a new name' }[mode];
    dlg.querySelector('.wod-welcome-intro').textContent = {
        first: 'Choose your name. It is your profile name in single player and multiplayer: other players see it in lobbies, on leaderboards and on your profile card.',
        returning: 'Your name is now your profile name in single player and multiplayer, and no two players can have the same name. Keep your name or choose a new one.',
        rename: 'Your name in single player and multiplayer. Names are unique: a name another player has cannot be used.',
        refused: 'Another player already has your name, and no two players can have the same name. Choose a new one to play online.'
    }[mode];
    ok.textContent = mode === 'returning' ? 'Use this name' : mode === 'first' ? 'Continue' : 'Save';
    dlg.querySelector('#wodWelcomeNameKeep').hidden = mode !== 'returning';
    dlg.querySelector('#wodWelcomeNameCancel').hidden = mode !== 'rename' && mode !== 'refused';
    dlg.querySelector('#wodWelcomeNameCancel').textContent = mode === 'refused' ? 'Later' : 'Cancel';
    dlg.querySelector('#wodWelcomeNameFoot').textContent = mode === 'returning' ? 'You will only be asked this once. You can change your name later on your profile card.' : 'You can change it later on your profile card.';
    fld.value = mode === 'first' || mode === 'refused' ? '' : wodProfileName();
    msg.textContent = mode === 'refused' && opts.refused !== true ? String(opts.refused) : '';
    ok.disabled = false;
    dlg._mode = mode;
    dlg.classList.remove('hidden');
    dlg.setAttribute('aria-hidden', 'false');
    setTimeout(() => { try { fld.focus(); fld.select(); } catch(_) {} }, 40);
    return new Promise(resolve => {
        dlg._resolve = resolve; dlg._rename = mode === 'rename' || mode === 'refused';
        clearInterval(dlg._watch);
        // (a returning player's name may arrive from their saved profile while the box is open: then it is not needed;
        // nor is "keep or change" once their profile says they already answered it on another device)
        if(mode === 'first') dlg._watch = setInterval(() => { if(!wodProfileNeedsName() && !dlg._busy) wodProfileNameClose(wodProfileName()); }, 1000);
        else if(mode === 'returning') dlg._watch = setInterval(() => { if(wodProfileNameConfirmed() && !dlg._busy) wodProfileNameClose(wodProfileName()); }, 1000);
    });
}
function wodProfileNameClose(name) {
    const dlg = document.getElementById('wodWelcomeNameDlg');
    if(!dlg) return;
    clearInterval(dlg._watch);
    dlg.classList.add('hidden');
    dlg.setAttribute('aria-hidden', 'true');
    const r = dlg._resolve; dlg._resolve = null; dlg._busy = false;
    wodProfileSyncMenuChip();
    // (a new player chose their name: a step the admin's play stats follow, js/play-stats.js)
    if(dlg._mode === 'first' && name && r && typeof wodPlayStat === 'function') wodPlayStat('named');
    if(r) r(name || null);
}
/** Keeps the name: online the relay checks it is free first; offline it is kept and checked when the game connects. */
function wodProfileClaimName(name) {
    const mp = typeof WodMultiplayer !== 'undefined' && WodMultiplayer.api;
    const keepLocally = () => {
        wodProgress.profile.mpDisplayName = name;
        scheduleSaveWodProgress();
        try { wodMpSyncDisplayNameFieldFromProfile(); } catch(_) {}
        return { ok: true };
    };
    if(!mp || !mp.socketOpen) return Promise.resolve(keepLocally());
    return new Promise(resolve => {
        let timer = 0;
        const done = r => {
            clearTimeout(timer);
            removeEventListener('wod-mp-Registered', onOk); removeEventListener('wod-mp-RegisterFailed', onFail); removeEventListener('wod-mp-ProfileFailed', onFail);
            resolve(r);
        };
        const onOk = () => done({ ok: true });
        const onFail = ev => {
            const d = ev.detail || {};
            if(/^display_name/.test(String(d.reason || ''))) {
                done({ ok: false, msg: d.msg || 'That name is already taken.' });
                // (a refused name leaves the game signed out of the relay: it signs in again under the name it had)
                setTimeout(() => {
                    const el = document.getElementById('mpDisplayName');
                    if(el) el.value = wodProfileName();
                    if(mp.socketOpen && !mp.registered) void wodMpRegisterWithServer();
                }, 0);
            } else done(keepLocally());
        };
        addEventListener('wod-mp-Registered', onOk); addEventListener('wod-mp-RegisterFailed', onFail); addEventListener('wod-mp-ProfileFailed', onFail);
        timer = setTimeout(() => done(keepLocally()), 7000);
        const el = document.getElementById('mpDisplayName');
        if(el) el.value = name;
        void wodMpRegisterWithServer();
    });
}
async function wodProfileNameSubmit() {
    const dlg = document.getElementById('wodWelcomeNameDlg');
    if(!dlg || dlg._busy) return;
    const fld = dlg.querySelector('#wodWelcomeNameFld'), msg = dlg.querySelector('#wodWelcomeNameMsg'), ok = dlg.querySelector('#wodWelcomeNameOk');
    const name = String(fld.value || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').replace(/\s+/g, ' ').trim();
    if(name.length < 3) { msg.textContent = 'Use at least three letters.'; fld.focus(); return; }
    if(name.length > 24) { msg.textContent = 'Use at most 24 characters.'; fld.focus(); return; }
    if(/^commander \w+$/i.test(name) && name !== wodProfileName()) { msg.textContent = 'Pick a name of your own.'; fld.focus(); return; }
    if((dlg._mode === 'rename' || dlg._mode === 'returning') && name === wodProfileName()) { wodProfileMarkNameConfirmed(); wodProfileNameClose(name); return; }
    dlg._busy = true; ok.disabled = true; msg.textContent = 'Checking the name…';
    const r = await wodProfileClaimName(name);
    dlg._busy = false; ok.disabled = false;
    if(!r.ok) { msg.textContent = r.msg; fld.focus(); fld.select(); return; }
    wodProfileMarkNameConfirmed();
    const mode = dlg._mode;
    wodProfileNameClose(name);
    showNotification(mode === 'first' ? 'Welcome, ' + name + '!' : 'Your name is now ' + name + '.');
    if(typeof wodProfileRefreshOpen === 'function') wodProfileRefreshOpen();
}
(function wodProfileWireNameDlg() {
    const dlg = document.getElementById('wodWelcomeNameDlg');
    if(!dlg) return;
    dlg.querySelector('#wodWelcomeNameOk').addEventListener('click', () => void wodProfileNameSubmit());
    dlg.querySelector('#wodWelcomeNameCancel').addEventListener('click', () => wodProfileNameClose(null));
    // (a returning player keeps the name they had: online the relay still checks it when the game signs in)
    dlg.querySelector('#wodWelcomeNameKeep').addEventListener('click', () => { if(dlg._busy) return; wodProfileMarkNameConfirmed(); wodProfileNameClose(wodProfileName()); });
    dlg.querySelector('#wodWelcomeNameDice').addEventListener('click', () => { const f = dlg.querySelector('#wodWelcomeNameFld'); f.value = wodProfileRandomName(); f.focus(); });
    dlg.addEventListener('keydown', ev => {
        if(ev.key === 'Enter') { ev.preventDefault(); void wodProfileNameSubmit(); }
        else if(ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); if(dlg._rename) wodProfileNameClose(null); }
        ev.stopPropagation();
    });
})();
/** First launch: asks for a name before anything else on the menu (js/game.js revealMenu). Never for the automated
 *  tests (unless the page asks with ?askName=1) or a match started straight from the address. */
function wodProfileFirstLaunch(then, thenNew) {
    if(wodProfileSkipAsking() || !wodProgress || gameState !== 'MENU') { then(); return; }
    // (a returning player who had a name before is asked once whether to keep it; so is a player whose name arrives from
    // their saved profile while the first-launch box is open)
    const returning = () => {
        if(wodProfileNeedsName() || wodProfileNameConfirmed() || gameState !== 'MENU') { then(); return; }
        void wodProfileAskName({ returning: true }).then(() => then());
    };
    // (a brand-new player who has just chosen a name goes on with thenNew: since 2026-12-14 the menu, not the changelog)
    if(wodProfileNeedsName()) void wodProfileAskName({}).then(() => thenNew && wodProfileNameConfirmed() && gameState === 'MENU' ? thenNew() : returning());
    else returning();
}
/** Never for the automated tests (unless the page asks with ?askName=1) or a match started straight from the address. */
function wodProfileSkipAsking() {
    const q = location.search || '';
    return !/[?&]askName=1/.test(q) && (navigator.webdriver || /[?&](autostart|mission|campaign)=/.test(q));
}
/** The relay refused the name the game signed in with (an older player has it): on the menu the name box asks for a new
 *  one; elsewhere the notice says so and the box comes up on the next visit to the menu. */
let wodProfileRefusedMsg = '';
function wodProfileNameRefused(msg) {
    wodProfileRefusedMsg = String(msg || 'That name is already taken.');
    wodProfileAskRefusedName();
}
function wodProfileAskRefusedName() {
    const dlg = document.getElementById('wodWelcomeNameDlg');
    if(!wodProfileRefusedMsg || !dlg || wodProfileSkipAsking()) return;
    if(!dlg.classList.contains('hidden')) {
        // (the first-launch box: the name chosen there is checked anyway; ask again once it closes, unless the game
        // signs in under that name: wod-mp-Registered below)
        if(dlg._mode === 'first' || dlg._busy) return;
        // (asked whether to keep their name, but another player has it: the box asks for a new one instead)
        if(dlg._mode === 'returning') wodProfileNameClose(null);
        // (as when Change name was refused: the open box shows the message itself)
        else { wodProfileRefusedMsg = ''; return; }
    }
    if(gameState !== 'MENU' || !UI.mainMenu || UI.mainMenu.classList.contains('hidden')) return;
    const m = wodProfileRefusedMsg;
    wodProfileRefusedMsg = '';
    void wodProfileAskName({ rename: true, refused: m });
}
setInterval(() => { if(wodProfileRefusedMsg) wodProfileAskRefusedName(); }, 2000);
// (signed in under a name the relay accepted: nothing left to ask)
addEventListener('wod-mp-Registered', () => { wodProfileRefusedMsg = ''; });

// ---------- the menu's profile chip ----------

function wodProfileSyncMenuChip() {
    const chip = document.getElementById('wodProfileChip');
    if(!chip) return;
    const name = wodProfileNeedsName() ? '' : wodProfileName();
    const lab = chip.querySelector('.wod-profile-chip-name');
    if(lab && lab.textContent !== name) lab.textContent = name;
    chip.classList.toggle('wod-profile-chip--unnamed', !name);
}
setInterval(wodProfileSyncMenuChip, 1500);

// ---------- the profile card ----------

const wodProfileCard = { req: 0, pending: new Map(), open: null, cache: new Map() };
function wodProfileEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
/** Single-player or multiplayer stats summed up the way the relay sums them (server/profiles.js statSummary). */
function wodProfileStatSummary(...blocks) {
    const t = {};
    for(const b of blocks) for(const [k, v] of Object.entries(b || {})) t[k] = (t[k] || 0) + (Number(v) || 0);
    const sum = re => Object.entries(t).reduce((s, [k, v]) => s + (re.test(k) ? v : 0), 0);
    return { matches: t.matchesCompleted | 0, won: t.matchesWon | 0, lost: t.matchesLost | 0, kills: (t.enemyTroopKills | 0) + (t.enemyMarineKills | 0) + (t.enemyTankKills | 0) + (t.enemyShipKills | 0),
        losses: (t.ownTroopLosses | 0) + (t.ownMarineLosses | 0) + (t.ownTankLosses | 0) + (t.ownShipLosses | 0),
        towns: t.citiesCaptured | 0, units: sum(/^unitsBuilt/), buildings: (t.factoriesBuilt | 0) + (t.harborsBuilt | 0) + (t.farmsBuilt | 0) + (t.fortsBuilt | 0) + (t.hospitalsBuilt | 0) };
}
function wodProfileSelfData() {
    const modes = (wodProgress && wodProgress.statsByMode) || {}, mp = (wodProgress && wodProgress.multiplayer) || {};
    let clan = null;
    try { clan = typeof WodClans !== 'undefined' && WodClans.mine ? WodClans.mine : null; } catch(_) {}
    const mpStats = wodProfileStatSummary(modes.multiplayer && modes.multiplayer.totals);
    mpStats.matches = Math.max(mpStats.matches, mp.gamesPlayed | 0); mpStats.won = Math.max(mpStats.won, mp.wins | 0); mpStats.lost = Math.max(mpStats.lost, mp.losses | 0);
    return {
        self: true, playerId: (wodProgress && wodProgress.profile && wodProgress.profile.playerId) || '', displayName: wodProfileName() || 'You',
        unitSkin: gameData.unitSkin || (wodProgress && wodProgress.profile && wodProgress.profile.unitSkin) || 'nato', clan,
        sp: wodProfileStatSummary(modes.singleplayer && modes.singleplayer.totals, modes.legacy && modes.legacy.totals), mp: mpStats,
        battles: wodBattleLogList(), online: false
    };
}
function wodProfileRequest(playerId) {
    const mp = typeof WodMultiplayer !== 'undefined' && WodMultiplayer;
    if(!mp || !mp.api || !mp.api.socketOpen) return Promise.reject(new Error('Profiles of other players need a connection to the game server.'));
    if(!mp.api.profiles) return Promise.reject(new Error('The game server does not show profiles yet.'));
    const req = ++wodProfileCard.req;
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { wodProfileCard.pending.delete(req); reject(new Error('The game server did not answer. Try again.')); }, 15000);
        wodProfileCard.pending.set(req, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
        if(!mp.requestPublicProfile(req, playerId)) { clearTimeout(timer); wodProfileCard.pending.delete(req); reject(new Error('The game server does not show profiles yet.')); }
    });
}
window.addEventListener('wod-mp-PublicProfile', ev => {
    const d = ev.detail || {}, p = wodProfileCard.pending.get(d.req | 0);
    if(!p) return;
    wodProfileCard.pending.delete(d.req | 0);
    if(d.ok && d.profile) p.resolve(d.profile); else p.reject(new Error(d.msg || 'That player could not be found.'));
});
function wodProfileDialog() { return document.getElementById('wodProfileDlg'); }
function wodProfileClose() {
    const dlg = wodProfileDialog();
    if(!dlg) return;
    dlg.classList.add('hidden');
    dlg.setAttribute('aria-hidden', 'true');
    wodProfileCard.open = null;
}
function wodProfileShow() {
    const dlg = wodProfileDialog();
    if(!dlg) return null;
    dlg.classList.remove('hidden');
    dlg.setAttribute('aria-hidden', 'false');
    return dlg;
}
/** The player's own card. */
function wodProfileOpenSelf() {
    wodProfileCard.open = { self: true };
    if(!wodProfileShow()) return;
    wodProfileRender(wodProfileSelfData());
}
/** Another player's card (their own when it is them). */
async function wodProfileOpen(playerId, fallbackName) {
    playerId = String(playerId || '');
    const myId = wodProgress && wodProgress.profile && wodProgress.profile.playerId;
    if(!playerId || playerId === myId) { wodProfileOpenSelf(); return; }
    wodProfileCard.open = { playerId };
    const dlg = wodProfileShow();
    if(!dlg) return;
    const cached = wodProfileCard.cache.get(playerId);
    if(cached && Date.now() - cached.at < 60000) { wodProfileRender(cached.p); return; }
    dlg.querySelector('.wod-profile-body').innerHTML = '<p class="wod-profile-loading">Loading ' + wodProfileEsc(fallbackName || 'the profile') + '…</p>';
    dlg.querySelector('.wod-profile-name').textContent = fallbackName || '';
    try {
        const p = await wodProfileRequest(playerId);
        wodProfileCard.cache.set(playerId, { at: Date.now(), p });
        if(wodProfileCard.open && wodProfileCard.open.playerId === playerId) wodProfileRender(p);
    } catch(e) {
        if(wodProfileCard.open && wodProfileCard.open.playerId === playerId) dlg.querySelector('.wod-profile-body').innerHTML = '<p class="wod-profile-loading">' + wodProfileEsc(e.message) + '</p>';
    }
}
/** The open card again, after a battle or a new name. */
function wodProfileRefreshOpen() {
    const dlg = wodProfileDialog();
    if(!dlg || dlg.classList.contains('hidden') || !wodProfileCard.open) return;
    if(wodProfileCard.open.self) wodProfileRender(wodProfileSelfData());
}
const WOD_PROFILE_MODE_LABEL = { skirmish: 'Skirmish', mission: 'Mission', campaign: 'Campaign', multiplayer: 'Multiplayer' };
const WOD_PROFILE_ERA_LABEL = { modern: 'Modern', napoleonic: 'Napoleonic', medieval: 'Medieval', ancient: 'Ancient' };
function wodProfileAgo(at) {
    const s = Math.max(0, (Date.now() - (at || 0)) / 1000);
    if(s < 90) return 'just now';
    if(s < 3600) return Math.round(s / 60) + ' minutes ago';
    if(s < 86400 * 1.5) return Math.round(s / 3600) === 1 ? '1 hour ago' : Math.round(s / 3600) + ' hours ago';
    return Math.round(s / 86400) === 1 ? 'yesterday' : Math.round(s / 86400) + ' days ago';
}
function wodProfileDuration(s) { s = Math.max(0, s | 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function wodProfileStatsBlock(title, s, mp) {
    const rate = s.matches ? Math.round(s.won / s.matches * 100) + '%' : '—';
    const rows = mp
        ? [['Matches', s.matches], ['Wins', s.won], ['Defeats', s.lost], ['Win rate', rate], ['Kills', s.kills], ['Losses', s.losses]]
        : [['Battles', s.matches], ['Won', s.won], ['Lost', s.lost], ['Kills', s.kills], ['Towns captured', s.towns], ['Units built', s.units]];
    return '<section class="wod-profile-stats"><h3>' + title + '</h3><dl>' +
        rows.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + (typeof v === 'number' ? wodProfileEsc(formatLifetimeBig(v)) : wodProfileEsc(v)) + '</dd></div>').join('') + '</dl></section>';
}
function wodProfileBattleRow(b, self) {
    const players = (b.players || []).map(p => {
        // (a name stays as it is; "You" is translated)
        const name = '<span class="wod-profile-swatch" style="background:' + wodProfileEsc(p.color) + '"></span>' +
            (p.me && self ? '<span>You</span>' : '<span data-no-i18n>' + wodProfileEsc(p.name) + '</span>');
        return p.playerId && !p.me ? '<button type="button" class="wod-profile-link" data-profile-id="' + wodProfileEsc(p.playerId) + '" data-profile-name="' + wodProfileEsc(p.name) + '">' + name + '</button>' : '<span class="wod-profile-player">' + name + '</span>';
    });
    const me = players[0] || '', rest = players.slice(1);
    const vs = rest.length ? me + ' <span class="wod-profile-vs">VS</span> ' + rest.join(' ') : me;
    const res = b.result === 'win' ? 'Victory' : b.result === 'draw' ? 'Draw' : 'Defeat';
    // (each part in a span of its own, so each is translated; a lobby's name stays as its host wrote it)
    const title = b.title && b.title !== WOD_PROFILE_MODE_LABEL[b.mode] ? ' · <span' + (b.mode === 'multiplayer' ? ' data-no-i18n' : '') + '>' + wodProfileEsc(b.title) + '</span>' : '';
    const era = WOD_PROFILE_ERA_LABEL[b.era] ? ' · <span>' + WOD_PROFILE_ERA_LABEL[b.era] + '</span>' : '';
    const replay = self && b.replay ? '<button type="button" class="build-btn wod-profile-replay" data-replay-id="' + wodProfileEsc(b.id) + '" title="Watch this battle again" disabled>▶ Replay</button>' : '';
    return '<li class="wod-profile-battle wod-profile-battle--' + (b.result === 'win' ? 'win' : 'loss') + '">' +
        '<div class="wod-profile-battle-head"><span class="wod-profile-result">' + res + '</span><span class="wod-profile-battle-what">' +
        '<span>' + (WOD_PROFILE_MODE_LABEL[b.mode] || 'Battle') + '</span>' + title + era + ' · <span>' + wodProfileDuration(b.seconds) + '</span></span>' +
        '<time class="wod-profile-when" datetime="' + new Date(b.at || 0).toISOString() + '">' + wodProfileAgo(b.at) + '</time></div>' +
        '<div class="wod-profile-battle-who">' + vs + '</div>' +
        '<div class="wod-profile-battle-foot"><span class="wod-profile-totals"><span>⚔ ' + (b.kills | 0) + ' destroyed</span> · <span>' + (b.losses | 0) + ' lost</span>' +
        (b.towns ? ' · <span>' + ((b.towns | 0) === 1 ? '1 town taken' : (b.towns | 0) + ' towns taken') + '</span>' : '') + '</span>' + replay + '</div></li>';
}
function wodProfileRender(p) {
    const dlg = wodProfileDialog();
    if(!dlg || !p) return;
    const self = !!p.self;
    dlg.querySelector('.wod-profile-name').textContent = p.displayName || 'Player';
    const clan = p.clan && p.clan.tag ? '<span class="wod-profile-clan" data-no-i18n>[' + wodProfileEsc(p.clan.tag) + ']</span> ' : '';
    const since = p.createdAt ? 'Playing since ' + new Date(p.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short' }) : '';
    const status = self ? '' : p.online ? '<span class="wod-profile-online">● Online</span>' : '<span class="wod-profile-offline">Offline</span>';
    const battles = (p.battles || []).slice(0, 5);
    const body = dlg.querySelector('.wod-profile-body');
    body.innerHTML =
        '<div class="wod-profile-top"><canvas class="wod-profile-skin" width="56" height="56" aria-hidden="true"></canvas><div class="wod-profile-meta">' +
        '<div>' + clan + status + '</div>' + (since ? '<div class="wod-profile-since">' + wodProfileEsc(since) + '</div>' : '') +
        (self ? '<div class="wod-profile-actions"><button type="button" class="wod-editor-btn wod-profile-rename">Change name</button></div>' : '') + '</div></div>' +
        '<div class="wod-profile-grid">' + wodProfileStatsBlock('Multiplayer', p.mp || {}, true) + wodProfileStatsBlock('Single player', p.sp || {}, false) + '</div>' +
        '<section class="wod-profile-log"><h3>Recent battles</h3>' +
        (battles.length ? '<ol class="wod-profile-battles">' + battles.map(b => wodProfileBattleRow(b, self)).join('') + '</ol>'
            : '<p class="wod-profile-empty">' + (self ? 'No battles yet. Your last five battles show here, with replays.' : 'No battles yet.') + '</p>') +
        (self && battles.length ? '<p class="wod-profile-note">Replays of your last five battles are kept on this device.</p>' : '') + '</section>';
    const cv = body.querySelector('.wod-profile-skin');
    try { if(cv && typeof renderShopSkinThumbCanvas === 'function') renderShopSkinThumbCanvas(cv, p.unitSkin || 'nato'); } catch(_) {}
    // (a replay button only for a battle whose replay this device still has, and only from the menu)
    if(self) for(const b of body.querySelectorAll('.wod-profile-replay')) {
        void wodReplayHas(b.dataset.replayId).then(has => {
            b.disabled = !has || gameState !== 'MENU';
            if(!has) b.title = 'This replay is no longer on this device.';
            else if(gameState !== 'MENU') b.title = 'Open replays from the main menu.';
        });
    }
}
(function wodProfileWire() {
    const dlg = wodProfileDialog();
    if(dlg) {
        dlg.addEventListener('click', ev => {
            if(ev.target === dlg || ev.target.closest('.wod-profile-close')) { wodProfileClose(); return; }
            const r = ev.target.closest('.wod-profile-replay');
            if(r && !r.disabled) { void wodReplayOpen(r.dataset.replayId); return; }
            if(ev.target.closest('.wod-profile-rename')) { void wodProfileAskName({ rename: true }); return; }
        });
        dlg.addEventListener('keydown', ev => { if(ev.key === 'Escape') { ev.stopPropagation(); wodProfileClose(); } });
    }
    // (any name marked with data-profile-id opens that player's card: leaderboard, friends, clan, lobby seats, battles)
    document.addEventListener('click', ev => {
        const a = ev.target.closest && ev.target.closest('[data-profile-id]');
        if(!a || a.closest('#wodWelcomeNameDlg')) return;
        ev.preventDefault();
        ev.stopPropagation();
        if(a.closest('#mpPlayerProfileDlg') && typeof wodMpClosePlayerProfileDlg === 'function') wodMpClosePlayerProfileDlg();
        void wodProfileOpen(a.dataset.profileId, a.dataset.profileName || a.textContent.trim());
    }, true);
    document.addEventListener('keydown', ev => {
        if(ev.key !== 'Enter' && ev.key !== ' ') return;
        const a = ev.target.closest && ev.target.closest('[data-profile-id][role="button"]');
        if(!a) return;
        ev.preventDefault();
        void wodProfileOpen(a.dataset.profileId, a.dataset.profileName || a.textContent.trim());
    });
})();
