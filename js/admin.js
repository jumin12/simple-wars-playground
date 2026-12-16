// Admin tools: the multiplayer hub's Admin tab, shown only to a player the relay names an admin (registered.admin, from
// WOD_ADMIN_PLAYER_IDS on the relay; server/admin.js checks every request again). Find any player or clan, rename a player
// or a clan, remove a clan member, make a member the clan's leader, or disband a clan. Changes apply at once and are logged.
// Shop: which gold packs players buy and what they buy with their gold (every shop item). Credits: the supporters'
// names on the Credits screen (the Supporter Pack lets a player put one there), and taking one out. Play stats: how many
// play, how new players get on, what they play and how matches end (from games that share anonymous usage stats).
// Daily quests: the last eight days' leaderboards, who won each day's gold and whether it reached them.
// Feedback: what players wrote in the box their game shows when they quit it (server/feedback.js), to copy and delete;
// a signed-in player can be sent a message and up to 1,000 gold, which their game shows in a popup on the main menu
// (admin_note: server/admin.js; js/feedback.js wodNotesShow).
// The panel's text can be selected and copied (css/admin.css), unlike the rest of the game.
// Part of the game script; loaded by index.html in a fixed order (see the list there).

const WOD_ADMIN_PAGE = 100;
const WodAdmin = { view: 'clans', query: { players: '', clans: '' }, more: { players: WOD_ADMIN_PAGE, clans: WOD_ADMIN_PAGE }, total: { players: 0, clans: 0 }, playerSort: 'recent', quests: null, questAll: {}, players: null, clans: null, clan: null, log: null, shop: null, shopKind: 'all', shopSort: 'bought', credits: null, stats: null, feedback: null, feedbackLimit: 200, status: '', statusKind: '', renaming: null, noting: null };
function wodAdminEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function wodAdminIs() { return typeof WodMultiplayer !== 'undefined' && !!WodMultiplayer.api && !!WodMultiplayer.api.admin && !!WodMultiplayer.api.registered; }
function wodAdminSend(msg) {
    if(!wodAdminIs()) return false;
    WodMultiplayer.adminSend(msg);
    return true;
}
function wodAdminCount(n, one, many) { n = n | 0; return n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many); }
function wodAdminHours(ms) {
    const min = Math.floor((ms || 0) / 60000), h = min / 60;
    return min < 60 ? min + ' min' : (h < 10 ? h.toFixed(1).replace(/\.0$/, '') : Math.round(h).toLocaleString('en-US')) + ' h';
}
function wodAdminDate(at) { return at ? new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—'; }
function wodAdminTime(at) { return at ? new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; }
// The tab exists only while the relay says this player is an admin.
function wodAdminSyncTab() {
    const tab = document.getElementById('mpTabAdmin'), on = wodAdminIs();
    if(tab) tab.hidden = !on;
    const pane = document.getElementById('mpPaneAdmin');
    if(!on && pane) { pane.innerHTML = ''; if(pane.classList.contains('active') && typeof wodMpSwitchHubTab === 'function') wodMpSwitchHubTab('browse'); }
}
function wodAdminOnHubTab(tabId) {
    if(tabId !== 'admin') return;
    wodAdminRender();
    wodAdminRefresh();
}
function wodAdminRefresh() {
    const A = WodAdmin;
    if(A.view === 'players') wodAdminSend({ t: 'admin_players', query: A.query.players, limit: A.more.players, sort: A.playerSort });
    else if(A.view === 'quests') wodAdminSend({ t: 'admin_quests' });
    else if(A.view === 'clans') {
        wodAdminSend({ t: 'admin_clans', query: A.query.clans, limit: A.more.clans });
        if(A.clan) wodAdminSend({ t: 'admin_clan', clanId: A.clan.id });
    } else if(A.view === 'shop') { wodAdminSend({ t: 'admin_shop' }); if(typeof wodLoadShopMapCatalog === 'function') void wodLoadShopMapCatalog().then(() => { if(A.view === 'shop') wodAdminRender(); }); }
    else if(A.view === 'credits') wodAdminSend({ t: 'admin_credits' });
    else if(A.view === 'stats') wodAdminSend({ t: 'admin_play_stats' });
    else if(A.view === 'feedback') wodAdminSend({ t: 'admin_feedback', limit: A.feedbackLimit });
    else wodAdminSend({ t: 'admin_log' });
}
function wodAdminSetStatus(msg, kind) { WodAdmin.status = msg || ''; WodAdmin.statusKind = kind || ''; }
function wodAdminOnMessage(m) {
    const A = WodAdmin;
    switch(m.t) {
        case 'admin_players': A.players = m.players || []; A.total.players = m.total != null ? m.total : A.players.length; break;
        case 'admin_clans': A.clans = m.clans || []; A.total.clans = m.total != null ? m.total : A.clans.length; break;
        case 'admin_clan': A.clan = m.clan || null; break;
        case 'admin_log': A.log = m.entries || []; break;
        case 'admin_quests': A.quests = m; break;
        case 'admin_shop': A.shop = m; break;
        case 'admin_credits': A.credits = m.entries || []; break;
        case 'admin_play_stats': A.stats = m; break;
        case 'admin_feedback': A.feedback = m; break;
        case 'admin_done':
            wodAdminSetStatus(m.msg, 'ok');
            A.renaming = null;
            if(m.noteId) A.noting = null;
            if(m.disbanded && A.clan && A.clan.id === m.clanId) A.clan = null;
            wodAdminRefresh();
            break;
        case 'admin_error':
            wodAdminSetStatus(m.msg, 'error');
            if(/no longer exists/i.test(m.msg || '')) A.clan = null;
            break;
        default: return;
    }
    wodAdminRender();
}
addEventListener('wod-mp-Admin', ev => wodAdminOnMessage(ev.detail || {}));
addEventListener('wod-mp-Registered', () => wodAdminSyncTab());
addEventListener('wod-mp-RegisterFailed', () => wodAdminSyncTab());
addEventListener('wod-mp-Close', () => wodAdminSyncTab());

// ---------------------------------------------------------------- rendering
function wodAdminRenameForm(kind, id, current) {
    const r = WodAdmin.renaming, value = r && r.kind === kind && r.id === id ? r.value : current;
    return '<form class="adm-rename" data-adm-rename-form="' + kind + '" data-adm-id="' + wodAdminEsc(id) + '">' +
        '<input type="text" class="adm-input" maxlength="24" value="' + wodAdminEsc(value) + '" aria-label="New name" autocomplete="off">' +
        '<button type="submit" class="wod-editor-btn">Save</button><button type="button" class="wod-editor-btn" data-adm-cancel>Cancel</button></form>';
}
function wodAdminRenaming(kind, id) { const r = WodAdmin.renaming; return !!r && r.kind === kind && r.id === id; }
function wodAdminFlagHtml(flagged) { return flagged ? '<span class="adm-tag adm-tag--warn" title="Someone else had this name first: others see &quot;thanks for noticing&quot; until it is renamed">shows as “thanks for noticing”</span>' : ''; }
// "Showing 100 of 1,234 players" over a list, and a button under it for the next ones (the relay sends 100 at a time).
function wodAdminCountHtml(kind, one, many) {
    const A = WodAdmin, shown = (A[kind] || []).length, total = Math.max(shown, A.total[kind] | 0), n = v => v.toLocaleString('en-US');
    return '<p class="adm-count">' + (shown < total ? 'Showing ' + n(shown) + ' of ' + n(total) + ' ' + many : n(total) + ' ' + (total === 1 ? one : many)) + '</p>';
}
function wodAdminMoreHtml(kind) {
    const A = WodAdmin, shown = (A[kind] || []).length, left = (A.total[kind] | 0) - shown;
    return left > 0 ? '<button type="button" class="wod-editor-btn adm-more" data-adm-more="' + kind + '">Show ' + Math.min(left, WOD_ADMIN_PAGE).toLocaleString('en-US') + ' more</button>' : '';
}
function wodAdminPlayerSortHtml() {
    return '<div class="adm-shop-filters"><span>Sort by</span>' + [['recent', 'Recently active'], ['hours', 'Time played'], ['gold', 'Gold']].map(([id, label]) =>
        '<button type="button" class="adm-view adm-view--sm' + (WodAdmin.playerSort === id ? ' active' : '') + '" data-adm-player-sort="' + id + '">' + label + '</button>').join('') + '</div>';
}
// One UTC day of the daily quests: its date, how many scored, who won the gold (paid or still owed) and its top ten (all 25
// kept on request).
function wodAdminQuestDayHtml(d, r) {
    const A = WodAdmin, at = Date.parse(d.day + 'T00:00:00Z'), back = Math.round((Date.parse(r.today + 'T00:00:00Z') - at) / 86400000);
    const date = new Date(at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    let html = '<section class="adm-day"><div class="adm-day-head"><span class="adm-name">' + wodAdminEsc(date) + '</span>' +
        (back === 0 ? '<span class="adm-tag adm-tag--on">today, so far</span>' : back === 1 ? '<span class="adm-tag">yesterday</span>' : '') +
        '<span class="adm-row-meta">' + (d.players ? wodAdminCount(d.players, 'player', 'players') + ' scored' : d.winner ? 'Board not saved' : 'Nobody scored') + '</span></div>';
    const w = d.winner;
    if(w) html += '<p class="adm-day-winner">Won by <strong>' + wodAdminEsc(w.name || '(no name)') + '</strong> <button type="button" class="adm-id" data-adm-copy="' + wodAdminEsc(w.playerId) + '" title="Copy the player ID">' + wodAdminEsc(w.playerId) + '</button> · ' +
        wodAdminCount(w.gold, 'gold', 'gold') + ' · ' + (w.paid ? '<span class="adm-tag adm-tag--on">paid</span>' : '<span class="adm-tag adm-tag--warn">not paid yet</span>') + '</p>' +
        (w.paid ? '' : '<p class="adm-row-meta">' + (w.steam ? 'It goes to their Steam wallet as soon as the relay can reach the Steam store.' : 'They get it the next time they open the game online.') + '</p>');
    else if(back === 0) { const left = Math.max(0, at + 86400000 - Date.now()), h = Math.floor(left / 3600000), m = Math.floor(left % 3600000 / 60000);
        html += '<p class="adm-row-meta">The top player wins ' + wodAdminCount(r.prizeGold, 'gold', 'gold') + ' when the day ends at midnight UTC (in ' + (h ? h + ' h ' : '') + m + ' min).</p>'; }
    else if(d.players) html += '<p class="adm-row-meta">No prize was recorded for this day.</p>';
    if(d.source === 'partial' && d.rows.length) html += '<p class="adm-row-meta adm-day-note">Only part of this board is left: days were not saved in full yet, so players who scored again on a later day are missing.</p>';
    if(!d.rows.length) return html + '</section>';
    const all = !!A.questAll[d.day], rows = all ? d.rows : d.rows.slice(0, 10);
    html += '<table class="adm-table"><thead><tr><th>#</th><th>Player</th><th>Score</th><th>Each quest</th><th>Reached</th></tr></thead><tbody>' + rows.map(x =>
        '<tr' + (w && w.playerId === x.playerId ? ' class="adm-row-sub"' : '') + '><td>' + x.rank + '</td><td>' + wodAdminEsc(x.name || '(no name)') + ' <span class="adm-id-plain">' + wodAdminEsc(x.playerId) + '</span></td><td>' +
        wodAdminNum(x.total) + '</td><td>' + x.quests.map(s => wodAdminNum(s)).join(' · ') + '</td><td>' + wodAdminEsc(wodAdminTime(x.at)) + '</td></tr>').join('') + '</tbody></table>';
    if(d.rows.length > 10) html += '<button type="button" class="wod-editor-btn adm-more" data-adm-day-all="' + d.day + '">' + (all ? 'Show the top 10' : 'Show all ' + d.rows.length) + '</button>';
    return html + '</section>';
}
// The weeks (Monday to Sunday, UTC): last week's champion and its prize, and who leads this week by days won.
function wodAdminQuestWeekHtml(r) {
    const w = r.champion, wk = d => new Date(Date.parse(d + 'T00:00:00Z')).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
    let html = '<section class="adm-day"><div class="adm-day-head"><span class="adm-name">Week champion</span><span class="adm-row-meta">The player on top on the most days of a week wins ' + wodAdminCount(r.weekGold, 'gold', 'gold') + ' when it ends on Sunday (a tie goes to the higher scores on those days).</span></div>';
    if(w) html += '<p class="adm-day-winner">Week of ' + wodAdminEsc(wk(w.week)) + ': <strong>' + wodAdminEsc(w.name || '(no name)') + '</strong> <button type="button" class="adm-id" data-adm-copy="' + wodAdminEsc(w.playerId) + '" title="Copy the player ID">' + wodAdminEsc(w.playerId) + '</button> · ' +
        wodAdminCount(w.wins, 'day on top', 'days on top') + ' · ' + wodAdminCount(w.gold, 'gold', 'gold') + ' · ' + (w.paid ? '<span class="adm-tag adm-tag--on">paid</span>' : '<span class="adm-tag adm-tag--warn">not paid yet</span>') + '</p>';
    else html += '<p class="adm-row-meta">No champion for the week of ' + wodAdminEsc(wk(new Date(Date.parse(r.monday + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10))) + '.</p>';
    html += '<p class="adm-row-meta">This week so far (from ' + wodAdminEsc(wk(r.monday)) + '): ' + (r.standings.length ? r.standings.map(s => wodAdminEsc(s.name || s.playerId) + ' ' + wodAdminCount(s.wins, 'day', 'days')).join(' · ') : 'no day finished yet') + '</p>';
    return html + '</section>';
}
function wodAdminQuestsHtml() {
    const r = WodAdmin.quests;
    if(!r) return '<p class="adm-empty">Loading…</p>';
    return '<p class="adm-row-meta">Days run on UTC. A player\'s score is their three quests\' best scores added up; the day\'s top player wins ' + wodAdminCount(r.prizeGold, 'gold', 'gold') +
        ' when the day ends (a tie goes to whoever reached the score first). The relay keeps the top 25 of each day.</p>' + wodAdminQuestWeekHtml(r) + r.days.map(d => wodAdminQuestDayHtml(d, r)).join('');
}
function wodAdminPlayersHtml() {
    const list = WodAdmin.players;
    if(!list) return '<p class="adm-empty">Loading…</p>';
    if(!list.length) return '<p class="adm-empty">No player matches.</p>';
    return wodAdminCountHtml('players', 'player', 'players') + wodAdminPlayerSortHtml() + '<ul class="adm-list">' + list.map(p => '<li class="adm-row">' +
        '<div class="adm-row-main"><span class="adm-name">' + wodAdminEsc(p.name || '(no name)') + '</span>' +
        (p.online ? '<span class="adm-tag adm-tag--on">online</span>' : '') + (p.admin ? '<span class="adm-tag">admin</span>' : '') +
        (p.steam ? '<span class="adm-tag">Steam</span>' : '') + wodAdminFlagHtml(p.flagged) +
        '<button type="button" class="adm-id" data-adm-copy="' + wodAdminEsc(p.playerId) + '" title="Copy the player ID">' + wodAdminEsc(p.playerId) + '</button></div>' +
        '<div class="adm-row-meta">' + wodAdminCount(p.gamesPlayed, 'game', 'games') + ' · ' + wodAdminCount(p.wins, 'win', 'wins') + ' · ' +
        (p.clan ? 'clan <button type="button" class="adm-link" data-adm-open-clan="' + wodAdminEsc(p.clan.id) + '">' + wodAdminEsc(p.clan.name) + '</button>' : 'no clan') +
        ' · profile ' + wodAdminDate(p.createdAt) + ' · last active ' + wodAdminDate(p.updatedAt) + '</div>' +
        '<div class="adm-row-meta adm-row-numbers"><span title="' + wodAdminEsc(p.playSince ? 'Time with the game open and online since ' + wodAdminDate(p.playSince) : 'Counted while the game is open and online') + '">' +
        (p.playMs >= 60000 ? '<strong>' + wodAdminHours(p.playMs) + '</strong> played' : 'No play time counted yet') + '</span> · <span' + (p.steamWallet ? ' title="Their Steam wallet, as of the last time the relay read it"' : '') + '><strong>' +
        wodAdminCount(p.gold, 'gold', 'gold') + '</strong>' + (p.steamWallet ? ' (Steam wallet)' : '') + '</span></div>' +
        (wodAdminRenaming('player', p.playerId) ? wodAdminRenameForm('player', p.playerId, p.name) :
            '<div class="adm-row-actions"><button type="button" class="wod-editor-btn" data-adm-rename="player" data-adm-id="' + wodAdminEsc(p.playerId) + '" data-adm-name="' + wodAdminEsc(p.name) + '">Rename</button></div>') +
        '</li>').join('') + '</ul>' + wodAdminMoreHtml('players');
}
function wodAdminClanDetailHtml(c) {
    return '<section class="adm-clan" aria-label="Clan ' + wodAdminEsc(c.name) + '">' +
        '<div class="adm-clan-head"><div><span class="adm-name adm-name--lg">' + wodAdminEsc(c.name) + '</span>' + wodAdminFlagHtml(c.nameFlagged) +
        '<button type="button" class="adm-id" data-adm-copy="' + wodAdminEsc(c.id) + '" title="Copy the clan ID">' + wodAdminEsc(c.id) + '</button></div>' +
        '<button type="button" class="wod-editor-btn" data-adm-close-clan>Close</button></div>' +
        '<div class="adm-row-meta">' + c.members + ' members · ' + wodAdminEsc(c.visibility) + ' · ' + (c.wins | 0) + ' war wins · founded ' + wodAdminDate(c.createdAt) + ' · code ' + wodAdminEsc(c.code) + '</div>' +
        (c.description ? '<p class="adm-desc">' + wodAdminEsc(c.description) + '</p>' : '') +
        (wodAdminRenaming('clan', c.id) ? wodAdminRenameForm('clan', c.id, c.name) :
            '<div class="adm-row-actions"><button type="button" class="wod-editor-btn" data-adm-rename="clan" data-adm-id="' + wodAdminEsc(c.id) + '" data-adm-name="' + wodAdminEsc(c.name) + '">Rename clan</button>' +
            '<button type="button" class="wod-editor-btn clan-danger" data-adm-disband="' + wodAdminEsc(c.id) + '">Disband clan</button></div>') +
        '<h4 class="adm-sub-h">Members</h4><ul class="adm-list">' + (c.memberList || []).map(m => '<li class="adm-row adm-row--member">' +
            '<div class="adm-row-main"><span class="adm-name">' + wodAdminEsc(m.name) + '</span>' + (m.leader ? '<span class="adm-tag adm-tag--gold">leader</span>' : '') +
            (m.online ? '<span class="adm-tag adm-tag--on">online</span>' : '') + '<button type="button" class="adm-id" data-adm-copy="' + wodAdminEsc(m.playerId) + '">' + wodAdminEsc(m.playerId) + '</button></div>' +
            '<div class="adm-row-meta">joined ' + wodAdminDate(m.joinedAt) + ' · last seen ' + wodAdminDate(m.lastSeenAt) + '</div>' +
            '<div class="adm-row-actions">' + (m.leader ? '' : '<button type="button" class="wod-editor-btn" data-adm-leader="' + wodAdminEsc(m.playerId) + '" data-adm-name="' + wodAdminEsc(m.name) + '">Make leader</button>') +
            '<button type="button" class="wod-editor-btn clan-danger" data-adm-kick="' + wodAdminEsc(m.playerId) + '" data-adm-name="' + wodAdminEsc(m.name) + '">Remove</button></div></li>').join('') + '</ul></section>';
}
function wodAdminClansHtml() {
    const A = WodAdmin, list = A.clans;
    let html = A.clan ? wodAdminClanDetailHtml(A.clan) : '';
    if(!list) return html + '<p class="adm-empty">Loading…</p>';
    if(!list.length) return html + '<p class="adm-empty">No clan matches.</p>';
    return html + wodAdminCountHtml('clans', 'clan', 'clans') + '<ul class="adm-list">' + list.map(c => '<li class="adm-row' + (A.clan && A.clan.id === c.id ? ' adm-row--open' : '') + '">' +
        '<div class="adm-row-main"><button type="button" class="adm-link adm-name" data-adm-open-clan="' + wodAdminEsc(c.id) + '">' + wodAdminEsc(c.name) + '</button>' +
        wodAdminFlagHtml(c.nameFlagged) + '<span class="adm-id-plain">' + wodAdminEsc(c.id) + '</span></div>' +
        '<div class="adm-row-meta">led by ' + wodAdminEsc(c.leaderName) + ' (' + wodAdminEsc(c.leaderId) + ') · ' + c.members + ' members · ' + wodAdminEsc(c.visibility) + ' · founded ' + wodAdminDate(c.createdAt) + '</div></li>').join('') + '</ul>' + wodAdminMoreHtml('clans');
}
function wodAdminLogHtml() {
    const log = WodAdmin.log;
    if(!log) return '<p class="adm-empty">Loading…</p>';
    if(!log.length) return '<p class="adm-empty">No admin changes since the relay last started. (The relay\'s own log on the hosting service keeps all of them.)</p>';
    return '<ul class="adm-list adm-log">' + log.map(e => '<li class="adm-row"><div class="adm-row-meta"><strong>' + wodAdminEsc(wodAdminTime(e.at)) + '</strong> · ' + wodAdminEsc(e.byName) +
        ' ' + wodAdminEsc(e.action) + ' <span class="adm-id-plain">' + wodAdminEsc(e.target) + '</span>' + (e.detail ? ': ' + wodAdminEsc(e.detail) : '') + '</div></li>').join('') + '</ul>';
}
// ---------------------------------------------------------------- the Shop view
const WOD_ADMIN_BUNDLES = { standard: 'All three era armies', ancientCiv: 'All ancient civilisations', countryballs: 'All countryballs', ruse: 'All WW2 armies' };
function wodAdminSkinLabel(id) {
    const m = typeof shopSkinMetaList === 'function' ? shopSkinMetaList().find(x => x.id === id) : null;
    return m ? m.label : id;
}
function wodAdminVisualLabel(id) {
    let m;
    if((m = /^map_(.+)$/.exec(id))) return ({ atlas_hd: 'Atlas HD', chalkboard: 'Chalkboard', whiteboard: 'Whiteboard', diorama3d: 'Diorama 3D' }[m[1]] || m[1]) + ' map';
    if((m = /^viz_frontline_(.+)$/.exec(id))) return 'Front line: ' + m[1];
    if((m = /^viz_arrow_(.+)$/.exec(id))) return 'Order arrows: ' + m[1];
    if((m = /^viz_color_(.+)$/.exec(id))) return 'Colour: ' + m[1];
    return id;
}
// Every item the shop sells: armies, map skins and visuals, missions; plus the bundles bought at least once, and the
// community maps players bought from each other (one row for them all; the log names each map).
function wodAdminShopRows() {
    const A = WodAdmin, r = A.shop || {}, owners = r.owners || { skins: {}, visuals: {} }, bought = {};
    for(const it of r.items || []) {
        const key = it.kind === 'map' ? 'map:' + String(it.id).replace(/^shop_map_/, '') : it.kind === 'cmap' ? 'cmap:all' : it.kind + ':' + it.id;
        const b = bought[key] || (bought[key] = { count: 0, gold: 0, buyers: 0, last: 0 });
        b.count += it.count | 0; b.gold += it.gold | 0; b.buyers += it.buyers | 0; b.last = Math.max(b.last, it.last || 0);
    }
    const C = typeof WodStoreCatalog !== 'undefined' ? WodStoreCatalog : null, rows = [];
    const add = (kind, type, id, label, price, owned) => { const b = bought[kind + ':' + id] || {}; rows.push({ kind, type, id, label, price, owned, count: b.count | 0, gold: b.gold | 0, buyers: b.buyers | 0, last: b.last || 0 }); delete bought[kind + ':' + id]; };
    if(C) {
        for(const id of C.skins) add('skin', 'army', id, wodAdminSkinLabel(id), C.skinCost(id), owners.skins[id] | 0);
        for(const id of C.visuals) add('visual', /^map_/.test(id) ? 'map skin' : 'visual', id, wodAdminVisualLabel(id), C.visualCost(id), owners.visuals[id] | 0);
        for(const [id, label] of Object.entries(WOD_ADMIN_BUNDLES)) if(bought['skin_bulk:' + id]) add('skin_bulk', 'bundle', id, label, 0, 0);
        add('cmap', 'community map', 'all', 'Community maps (all of them)', (C.communityMap && C.communityMap.price) | 0, 0);
    }
    const missions = typeof wodShopMissionStages === 'function' ? wodShopMissionStages() : [];
    for(const m of missions) if(m && m.id && !rows.some(x => x.kind === 'map' && x.id === m.id))
        add('map', 'mission', m.id, (m.packName && m.packName !== m.name ? m.packName + ': ' : '') + (m.name || m.id), m.price | 0, owners.visuals['shop_map_' + m.id] | 0);
    // (anything bought that the lists above don't know: an item since removed from the shop)
    for(const [key, b] of Object.entries(bought)) { const [kind, id] = key.split(/:(.*)/s); rows.push({ kind, type: kind, id, label: id, price: 0, owned: 0, count: b.count, gold: b.gold, buyers: b.buyers, last: b.last }); }
    const kinds = { all: () => true, army: x => x.type === 'army' || x.type === 'bundle', visual: x => x.type === 'map skin' || x.type === 'visual', mission: x => x.type === 'mission', community: x => x.type === 'community map' };
    const sorts = { bought: (a, b) => b.count - a.count || b.owned - a.owned, gold: (a, b) => b.gold - a.gold || b.count - a.count, owned: (a, b) => b.owned - a.owned || b.count - a.count, name: (a, b) => a.label.localeCompare(b.label) };
    return rows.filter(kinds[A.shopKind] || kinds.all).sort(sorts[A.shopSort] || sorts.bought);
}
function wodAdminItemLabel(kind, id, label) {
    if(kind === 'cmap') return 'the community map "' + (label || id) + '"';
    if(kind === 'skin') return wodAdminSkinLabel(id);
    if(kind === 'skin_bulk') return WOD_ADMIN_BUNDLES[id] || id;
    if(kind === 'visual') return wodAdminVisualLabel(id);
    const key = String(id).replace(/^shop_map_/, ''), m = typeof wodShopMissionStages === 'function' ? wodShopMissionStages().find(x => x.id === key) : null;
    return m ? (m.name || key) : key;
}
const wodAdminNum = n => (Number(n) || 0).toLocaleString();
const wodAdminUsd = cents => '$' + ((Number(cents) || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function wodAdminShopHtml() {
    const A = WodAdmin, r = A.shop;
    if(!r) return '<p class="adm-empty">Loading…</p>';
    const packs = r.packs || {};
    let html = '<section class="adm-shop"><h4 class="adm-sub-h">Gold packs (real money, Steam)</h4>';
    if(!packs.available) html += '<p class="adm-empty">' + wodAdminEsc(packs.error || 'The Steam purchase records are not connected on this relay: they need STEAM_PURCHASES_ENABLED=1, the publisher key and the database.') + '</p>';
    else {
        const order = ['gold1000', 'gold6000', 'gold15000', 'supporter'];
        const list = (packs.products || []).slice().sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99));
        const total = list.reduce((a, p) => a + (p.revenueCents | 0), 0);
        html += '<table class="adm-table"><thead><tr><th>Pack</th><th>Price</th><th>Bought</th><th>Buyers</th><th>Refunded</th><th>Revenue</th><th>Last bought</th></tr></thead><tbody>' +
            list.map(p => '<tr' + (p.id === 'supporter' ? ' class="adm-row-sub"' : '') + '><td>' + wodAdminEsc(p.name) + (p.gold && String(p.name || '').replace(/\D/g, '') !== String(p.gold) ? ' <span class="adm-id-plain">' + wodAdminNum(p.gold) + ' gold</span>' : '') + '</td><td>' + wodAdminUsd(p.usdCents) + '</td><td><strong>' + wodAdminNum(p.count) + '</strong></td><td>' + wodAdminNum(p.buyers) + '</td><td>' + wodAdminNum(p.refunded) + '</td><td>' + wodAdminUsd(p.revenueCents) + '</td><td>' + (p.last ? wodAdminEsc(wodAdminTime(p.last)) : '—') + '</td></tr>').join('') +
            '</tbody><tfoot><tr><td colspan="5">Total (' + wodAdminEsc(packs.environment || '') + ', before Steam\'s share and taxes)</td><td>' + wodAdminUsd(total) + '</td><td></td></tr></tfoot></table>';
        const recent = (packs.recent || []).slice(0, 15);
        if(recent.length) html += '<ul class="adm-list adm-log">' + recent.map(o => '<li class="adm-row"><div class="adm-row-meta"><strong>' + wodAdminEsc(wodAdminTime(o.at)) + '</strong> · ' +
            wodAdminEsc(o.name || o.playerId || 'a Steam player') + ' bought ' + wodAdminEsc(((packs.products || []).find(p => p.id === o.sku) || {}).name || o.sku) + (o.refunded ? ' <span class="adm-tag adm-tag--warn">refunded</span>' : '') + '</div></li>').join('') + '</ul>';
    }
    const rows = wodAdminShopRows();
    html += '<h4 class="adm-sub-h">Shop items (bought with gold)</h4><p class="adm-row-meta">Counted since ' + wodAdminEsc(wodAdminDate(r.since)) + ': ' + wodAdminNum(r.purchases) + ' purchases, ' + wodAdminNum(r.gold) +
        ' gold spent. "Owned by" counts every profile (' + wodAdminNum(r.owners && r.owners.players) + ' players), so it includes purchases from before the counting began and items that came with a pack or an achievement.</p>' +
        '<div class="adm-shop-filters"><span>Show</span>' + [['all', 'Everything'], ['army', 'Armies'], ['visual', 'Map skins and visuals'], ['mission', 'Missions'], ['community', 'Community maps']].map(([id, label]) =>
            '<button type="button" class="adm-view adm-view--sm' + (A.shopKind === id ? ' active' : '') + '" data-adm-shop-kind="' + id + '">' + label + '</button>').join('') +
        '<span>Sort by</span>' + [['bought', 'Bought'], ['gold', 'Gold'], ['owned', 'Owned by'], ['name', 'Name']].map(([id, label]) =>
            '<button type="button" class="adm-view adm-view--sm' + (A.shopSort === id ? ' active' : '') + '" data-adm-shop-sort="' + id + '">' + label + '</button>').join('') + '</div>' +
        '<table class="adm-table"><thead><tr><th>Item</th><th>Type</th><th>Price</th><th>Bought</th><th>Gold spent</th><th>Buyers</th><th>Owned by</th><th>Last bought</th></tr></thead><tbody>' +
        rows.map(x => '<tr' + (x.count ? '' : ' class="adm-row-quiet"') + '><td>' + wodAdminEsc(x.label) + '</td><td>' + wodAdminEsc(x.type) + '</td><td>' + (x.price ? wodAdminNum(x.price) : '—') + '</td><td><strong>' + wodAdminNum(x.count) + '</strong></td><td>' + wodAdminNum(x.gold) + '</td><td>' + wodAdminNum(x.buyers) + '</td><td>' + wodAdminNum(x.owned) + '</td><td>' + (x.last ? wodAdminEsc(wodAdminTime(x.last)) : '—') + '</td></tr>').join('') +
        '</tbody></table>';
    const log = (r.log || []).slice(0, 40);
    html += '<h4 class="adm-sub-h">Newest purchases</h4>' + (log.length ? '<ul class="adm-list adm-log">' + log.map(e => '<li class="adm-row"><div class="adm-row-meta"><strong>' + wodAdminEsc(wodAdminTime(e.at)) + '</strong> · ' +
        wodAdminEsc(e.name || e.playerId || 'a player') + ' bought ' + wodAdminEsc(wodAdminItemLabel(e.kind, e.id, e.label)) + ' for ' + wodAdminNum(e.cost) + ' gold</div></li>').join('') + '</ul>' : '<p class="adm-empty">No purchases yet.</p>');
    return html + '</section>';
}
// ---------------------------------------------------------------- the Play stats view
// What games report (server/play-stats.js): players, how new players get on, what is
// played and how matches end. Days are UTC days.
const WOD_ADMIN_MODE_LABELS = { skirmish: 'Skirmish', campaign: 'Campaign (war map)', mission: 'Missions', custom: 'Custom maps', tutorial: 'Tutorial', multiplayer: 'Multiplayer', clan_war: 'Clan wars' };
const wodAdminPct = (n, of) => of ? Math.round((n | 0) * 100 / of) + '%' : '—';
function wodAdminDay(k) { const d = new Date(k + 'T12:00:00Z'); return isNaN(d) ? k : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); }
function wodAdminMissionName(id) {
    const m = typeof wodShopMissionStages === 'function' ? wodShopMissionStages().find(x => x.id === id) : null;
    return m ? (m.packName && m.packName !== m.name ? m.packName + ': ' : '') + (m.name || id) : id;
}
/** Where players left the tutorial (last 30 days): each step in the tutorial's order, how they left it, and the share
 *  of those who started it. */
function wodAdminTutorialLeftHtml(r) {
    const left = r.tutorialLeft || {}, ids = Object.keys(left), num = wodAdminNum;
    if(!ids.length) return '';
    let steps = [];
    try { steps = typeof wodTutorialSteps === 'function' ? wodTutorialSteps() : []; } catch(_) {}
    const order = steps.map(x => x.id), title = id => { const st = steps.find(x => x.id === id); return st ? (order.indexOf(id) + 1) + '. ' + st.title : id; };
    ids.sort((a, b) => (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 99 : order.indexOf(b)) || a.localeCompare(b));
    const total = id => ['skip', 'menu', 'closed', 'lost'].reduce((n, k) => n + (left[id][k] | 0), 0);
    const started = (r.days || []).reduce((n, d) => n + (d.tutorialStart | 0), 0), all = ids.reduce((n, id) => n + total(id), 0);
    return '<h4 class="adm-sub-h">Where players leave the tutorial (last 30 days)</h4><p class="adm-row-meta">' + num(started) + ' tutorials started, ' + num(all) +
        ' left unfinished. Counted from 18.0 on. Quit to menu means left from the Esc menu; a game closed mid-tutorial is counted as it closes, or at its next start.</p>' +
        '<table class="adm-table"><thead><tr><th>Step</th><th>Skip tutorial</th><th>Quit to menu</th><th>Closed the game</th><th>Lost</th><th>Left here</th><th>Of those who started</th></tr></thead><tbody>' +
        ids.map(id => { const v = left[id]; return '<tr><td>' + wodAdminEsc(title(id)) + '</td><td>' + num(v.skip) + '</td><td>' + num(v.menu) + '</td><td>' + num(v.closed) + '</td><td>' + num(v.lost) +
            '</td><td><strong>' + num(total(id)) + '</strong></td><td>' + wodAdminPct(total(id), started) + '</td></tr>'; }).join('') + '</tbody></table>';
}
function wodAdminStatsHtml() {
    const r = WodAdmin.stats;
    if(!r) return '<p class="adm-empty">Loading…</p>';
    // (days before the counting began are left out of the tables)
    const first = r.since ? new Date(r.since).toISOString().slice(0, 10) : '', counted = x => !first || x.day >= first;
    const w = r.week || {}, days = r.days || [], today = days[0] || {}, funnel = r.funnel || [], num = wodAdminNum;
    const sum = (rows, f) => rows.reduce((a, x) => a + (x[f] | 0), 0);
    // (next day: the new players of 2 to 8 days ago, whose next day is over; second week: those of 14 to 20 days ago)
    const recent = funnel.filter(x => x.age <= 6), next = funnel.filter(x => x.age >= 2 && x.age <= 8), wk2 = funnel.filter(x => x.age >= 14 && x.age <= 20);
    const tile = (value, label, note) => '<div class="adm-tile"><strong class="adm-tile-n">' + value + '</strong><span class="adm-tile-l">' + label + '</span>' + (note ? '<span class="adm-tile-note">' + note + '</span>' : '') + '</div>';
    let html = '<section class="adm-stats"><p class="adm-row-meta">Counted since ' + wodAdminEsc(wodAdminDate(r.since)) + ', in UTC days. Every game from 17.8 on is counted, except players who switched usage stats off in Settings before the switch was taken out. Steam players appear once that build is live. Players are counted, never named.</p>' +
        '<div class="adm-tiles">' + tile(num(today.active), 'players today') + tile(num(w.players), 'players in the last 7 days') + tile(num(today.newPlayers), 'new players today') +
        tile(num(w.newPlayers), 'new in the last 7 days') + tile(wodAdminPct(sum(next, 'back1'), sum(next, 'joined')), 'came back the next day', 'new players of 2–8 days ago') +
        tile(wodAdminPct(sum(wk2, 'back7'), sum(wk2, 'joined')), 'came back in their second week', 'new players of 14–20 days ago') + '</div>';
    // ---- the new players' first steps
    const joined = sum(recent, 'joined'), stepRow = (label, n, of) => '<tr><td>' + label + '</td><td><strong>' + num(n) + '</strong></td><td>' + wodAdminPct(n, of) + '</td></tr>';
    html += '<h4 class="adm-sub-h">New players: how far they get</h4><p class="adm-row-meta">The new players of the last 7 days (' + num(joined) + '), and what each has done at least once since.</p>' +
        '<table class="adm-table adm-table--narrow"><thead><tr><th>Step</th><th>Players</th><th>Of the new</th></tr></thead><tbody>' +
        stepRow('Started the game', joined, joined) + stepRow('Chose a name', sum(recent, 'named'), joined) + stepRow('Started the tutorial', sum(recent, 'tutorialStart'), joined) +
        stepRow('Finished the tutorial', sum(recent, 'tutorialDone'), joined) + stepRow('Skipped the tutorial', sum(recent, 'tutorialSkip'), joined) +
        stepRow('Started a match', sum(recent, 'firstMatch'), joined) + stepRow('Finished a match (won, lost or surrendered)', sum(recent, 'firstFinish'), joined) + '</tbody></table>' +
        '<table class="adm-table"><thead><tr><th>Joined</th><th>New</th><th>Name</th><th>Tutorial started</th><th>Finished</th><th>Skipped</th><th>Started a match</th><th>Finished one</th><th>Back next day</th><th>Back in week 2</th></tr></thead><tbody>' +
        funnel.slice(0, 21).filter(counted).map(x => '<tr' + (x.joined ? '' : ' class="adm-row-quiet"') + '><td>' + wodAdminEsc(wodAdminDay(x.day)) + '</td><td><strong>' + num(x.joined) + '</strong></td><td>' + num(x.named) + '</td><td>' + num(x.tutorialStart) + '</td><td>' + num(x.tutorialDone) + '</td><td>' +
            num(x.tutorialSkip) + '</td><td>' + num(x.firstMatch) + '</td><td>' + num(x.firstFinish) + '</td><td>' + (x.age >= 1 ? num(x.back1) + (x.age < 2 ? '…' : '') : '—') + '</td><td>' + (x.age >= 7 ? num(x.back7) + (x.age < 14 ? '…' : '') : '—') + '</td></tr>').join('') +
        '</tbody></table><p class="adm-row-meta">— not yet possible; … still counting.</p>';
    // ---- what is played
    const modes = w.modes || {}, ended = m => (m.win | 0) + (m.loss | 0) + (m.surrender | 0) + (m.quit | 0);
    const modeIds = (r.modes || Object.keys(WOD_ADMIN_MODE_LABELS)).filter(id => modes[id]);
    html += '<h4 class="adm-sub-h">What they play (last 7 days)</h4>' + (modeIds.length ? '<table class="adm-table"><thead><tr><th>Kind</th><th>Started</th><th>Won</th><th>Lost</th><th>Surrendered</th><th>Quit</th><th>Quit rate</th><th>Average length</th></tr></thead><tbody>' +
        modeIds.map(id => { const m = modes[id], n = ended(m); return '<tr><td>' + wodAdminEsc(WOD_ADMIN_MODE_LABELS[id] || id) + '</td><td><strong>' + num(m.started) + '</strong></td><td>' + num(m.win) + '</td><td>' + num(m.loss) + '</td><td>' + num(m.surrender) + '</td><td>' + num(m.quit) + '</td><td>' +
            wodAdminPct(m.quit, n) + '</td><td>' + (n ? (Math.round((m.minutes | 0) / n * 10) / 10) + ' min' : '—') + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="adm-empty">No matches yet.</p>');
    const quitAt = w.quitAt || {}, quits = (r.quitBuckets || []).reduce((a, b) => a + (quitAt[b] | 0), 0);
    if(quits) html += '<h4 class="adm-sub-h">When players quit a match (last 7 days)</h4><table class="adm-table adm-table--narrow"><thead><tr><th>Minutes played</th><th>Quits</th><th>Share</th></tr></thead><tbody>' +
        r.quitBuckets.map(b => '<tr><td>' + wodAdminEsc(b.replace('-', '–')) + '</td><td>' + num(quitAt[b]) + '</td><td>' + wodAdminPct(quitAt[b], quits) + '</td></tr>').join('') + '</tbody></table>';
    html += wodAdminTutorialLeftHtml(r);
    const missions = r.missions || [];
    if(missions.length) html += '<h4 class="adm-sub-h">Missions (last 30 days)</h4><table class="adm-table"><thead><tr><th>Mission</th><th>Started</th><th>Won</th><th>Lost</th><th>Quit</th><th>Win rate</th></tr></thead><tbody>' +
        missions.map(m => '<tr><td>' + wodAdminEsc(wodAdminMissionName(m.id)) + '</td><td><strong>' + num(m.started) + '</strong></td><td>' + num(m.win) + '</td><td>' + num(m.loss) + '</td><td>' + num(m.quit) + '</td><td>' + wodAdminPct(m.win, m.win + m.loss + m.quit) + '</td></tr>').join('') + '</tbody></table>';
    const langs = Object.entries(w.langs || {}).sort((a, b) => b[1] - a[1]), langName = code => { const l = typeof WOD_LANGS !== 'undefined' ? WOD_LANGS.find(x => x[0] === code) : null; return l ? l[1] + ' (' + code + ')' : code; };
    if(langs.length) html += '<h4 class="adm-sub-h">Languages (last 7 days)</h4><table class="adm-table adm-table--narrow"><thead><tr><th>Language</th><th>Players</th></tr></thead><tbody>' +
        langs.map(([code, n]) => '<tr><td>' + wodAdminEsc(langName(code)) + '</td><td>' + num(n) + '</td></tr>').join('') + '</tbody></table>';
    // ---- day by day
    html += '<h4 class="adm-sub-h">Day by day</h4><table class="adm-table"><thead><tr><th>Day</th><th>Players</th><th>New</th><th>Steam</th><th>Web</th><th>Matches started</th><th>Finished</th><th>Quit</th><th>Tutorial started</th><th>Finished</th><th>Skipped</th></tr></thead><tbody>' +
        days.filter(counted).map(d => '<tr' + (d.active ? '' : ' class="adm-row-quiet"') + '><td>' + wodAdminEsc(wodAdminDay(d.day)) + '</td><td><strong>' + num(d.active) + '</strong></td><td>' + num(d.newPlayers) + '</td><td>' + num(d.steam) + '</td><td>' + num(d.web) + '</td><td>' + num(d.started) + '</td><td>' + num(d.finished) + '</td><td>' + num(d.quit) + '</td><td>' +
            num(d.tutorialStart) + '</td><td>' + num(d.tutorialDone) + '</td><td>' + num(d.tutorialSkip) + '</td></tr>').join('') + '</tbody></table>';
    return html + '</section>';
}
function wodAdminCreditsHtml() {
    const list = WodAdmin.credits;
    if(!list) return '<p class="adm-empty">Loading…</p>';
    const head = '<p class="adm-row-meta">Players who bought the Supporter Pack in the game can put one name on the Credits screen, under Supporters. Names are checked for length, links and offensive words; take out any that slip through.</p>';
    if(!list.length) return head + '<p class="adm-empty">No supporter names yet.</p>';
    return head + '<ul class="adm-list">' + list.map(e => '<li class="adm-row"><div class="adm-row-main"><span class="adm-name">' + wodAdminEsc(e.name) + '</span>' + (e.steam ? '<span class="adm-tag">Steam</span>' : '') +
        '<button type="button" class="adm-id" data-adm-copy="' + wodAdminEsc(e.playerId) + '" title="Copy the player ID">' + wodAdminEsc(e.playerId) + '</button></div>' +
        '<div class="adm-row-meta">in the credits since ' + wodAdminDate(e.at) + '</div>' +
        '<div class="adm-row-actions"><button type="button" class="wod-editor-btn clan-danger" data-adm-credit-remove="' + wodAdminEsc(e.playerId) + '" data-adm-name="' + wodAdminEsc(e.name) + '">Take out of the credits</button></div></li>').join('') + '</ul>';
}
// ---------------------------------------------------------------- the Feedback view
// What players wrote in the box their game shows when they quit it (server/feedback.js), newest first. The text is the
// player's own: shown as plain text with its line breaks, never as markup, and never translated (data-no-i18n).
const WOD_ADMIN_FEEDBACK_PAGE = 200;
function wodAdminFeedbackWhen(at) { return at ? new Date(at).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; }
function wodAdminFeedbackWho(e) { return e.playerId ? (e.name || '(no name)') + ' (' + e.playerId + ')' : 'anonymous'; }
// (the game's version and build, where it ran, its language and how long it had been open)
function wodAdminFeedbackFacts(e) {
    const l = e.lang && typeof WOD_LANGS !== 'undefined' ? WOD_LANGS.find(x => x[0] === e.lang) : null, built = Date.parse(e.build || '');
    return [e.version ? 'version ' + e.version : '', Number.isFinite(built) ? 'build ' + new Date(built).toISOString().slice(0, 16).replace('T', ' ') : '',
        e.platform === 'steam' ? 'Steam' : e.platform === 'browser' ? 'browser' : 'unknown platform', l ? l[1] + ' (' + e.lang + ')' : e.lang || '',
        (e.minutes >= 1 ? wodAdminHours(e.minutes * 60000) : 'under a minute') + ' in the game'].filter(Boolean);
}
// (what was sent to a player before, newest first: when, the gold, whether it reached their game and whether they read it)
function wodAdminNotesHtml(list) {
    if(!list || !list.length) return '';
    return '<ul class="adm-fb-notes">' + list.slice().reverse().map(o => '<li><span class="adm-row-meta">Sent ' + wodAdminEsc(wodAdminFeedbackWhen(o.at)) +
        (o.gold ? ' · ' + o.gold.toLocaleString('en-US') + ' gold' + (o.paid ? '' : ', not paid yet') : '') + ' · ' +
        (o.seen ? 'read' : o.sent ? 'reached their game, not read yet' : 'waiting for them to play online') + '</span>' +
        (o.text ? '<span class="adm-fb-note-text" data-no-i18n>' + wodAdminEsc(o.text) + '</span>' : '') + '</li>').join('') + '</ul>';
}
// (the form for a message and gold, under the player's feedback; what is typed is kept while the view redraws)
function wodAdminNoteFormHtml(e) {
    const n = WodAdmin.noting || {}, name = e.name || e.playerId;
    return '<form class="adm-note" novalidate data-adm-note-form data-adm-id="' + wodAdminEsc(e.playerId) + '" data-adm-name="' + wodAdminEsc(name) + '">' +
        '<label class="adm-note-field"><span>Message to <span data-no-i18n>' + wodAdminEsc(name) + '</span>, shown in a popup on their main menu</span>' +
        '<textarea class="adm-input adm-note-text" maxlength="1000" rows="4" aria-label="Message">' + wodAdminEsc(n.text || '') + '</textarea></label>' +
        '<label class="adm-note-field adm-note-gold"><span>Gold to give (0 to 1,000)</span><input type="number" class="adm-input" min="0" max="1000" step="1" inputmode="numeric" value="' + wodAdminEsc(n.gold == null ? '' : n.gold) + '" placeholder="0" aria-label="Gold"></label>' +
        '<div class="adm-row-actions"><button type="submit" class="wod-editor-btn">Send</button><button type="button" class="wod-editor-btn" data-adm-cancel>Cancel</button></div></form>';
}
/** One message as plain text (Copy, Copy all): its date and player, the facts, then the text. */
function wodAdminFeedbackPlain(e) { return wodAdminFeedbackWhen(e.at) + ' · ' + wodAdminFeedbackWho(e) + '\n' + wodAdminFeedbackFacts(e).join(' · ') + '\n\n' + e.text; }
function wodAdminFeedbackHtml() {
    const r = WodAdmin.feedback;
    if(!r) return '<p class="adm-empty">Loading…</p>';
    const list = r.entries || [], total = Math.max(list.length, r.total | 0), n = v => v.toLocaleString('en-US'), some = list.length < total;
    const head = '<p class="adm-row-meta">What players wrote in the box their game shows when they quit it, newest first. A signed-in game sends the player\'s name; the relay keeps the newest 2,000.</p>';
    if(!list.length) return head + '<p class="adm-empty">No feedback yet.</p>';
    return head + '<div class="adm-fb-bar"><p class="adm-count">' + (some ? 'Showing ' + n(list.length) + ' of ' + n(total) + ' messages' : n(total) + (total === 1 ? ' message' : ' messages')) + '</p>' +
        '<div class="adm-row-actions"><button type="button" class="wod-editor-btn" data-adm-fb-copy-all>' + (some ? 'Copy the ' + n(list.length) + ' shown' : 'Copy all') + '</button>' +
        '<button type="button" class="wod-editor-btn clan-danger" data-adm-fb-clear>Clear all</button></div></div>' +
        '<ul class="adm-list adm-fb">' + list.map(e => '<li class="adm-row" data-adm-fb-id="' + wodAdminEsc(e.id) + '">' +
            '<div class="adm-row-main">' + (e.playerId ? '<span class="adm-name" data-no-i18n>' + wodAdminEsc(e.name || '(no name)') + '</span><button type="button" class="adm-id" data-adm-copy="' + wodAdminEsc(e.playerId) + '" title="Copy the player ID">' + wodAdminEsc(e.playerId) + '</button>'
                : '<span class="adm-name adm-fb-anon">anonymous</span>') + '<span class="adm-row-meta">' + wodAdminEsc(wodAdminFeedbackWhen(e.at)) + '</span></div>' +
            '<div class="adm-row-meta">' + wodAdminEsc(wodAdminFeedbackFacts(e).join(' · ')) + '</div>' +
            '<p class="adm-fb-text" data-no-i18n>' + wodAdminEsc(e.text) + '</p>' +
            (e.playerId ? wodAdminNotesHtml((r.notes || {})[e.playerId]) : '') +
            '<div class="adm-row-actions"><button type="button" class="wod-editor-btn" data-adm-fb-copy="' + wodAdminEsc(e.id) + '">Copy</button>' +
            (e.playerId ? '<button type="button" class="wod-editor-btn" data-adm-fb-note="' + wodAdminEsc(e.id) + '">Message or gold</button>' : '') +
            '<button type="button" class="wod-editor-btn clan-danger" data-adm-fb-delete="' + wodAdminEsc(e.id) + '">Delete</button></div>' +
            (e.playerId && WodAdmin.noting && WodAdmin.noting.id === e.id ? wodAdminNoteFormHtml(e) : '') + '</li>').join('') + '</ul>' +
        (some ? '<button type="button" class="wod-editor-btn adm-more" data-adm-fb-more>Show ' + n(Math.min(total - list.length, WOD_ADMIN_FEEDBACK_PAGE)) + ' more</button>' : '');
}
/** Puts text on the clipboard: the clipboard API, else a hidden text box and the copy command (a page or a browser that
 *  does not allow the API). False when neither worked. */
async function wodAdminCopyText(text) {
    try { if(navigator.clipboard && typeof navigator.clipboard.writeText === 'function') { await navigator.clipboard.writeText(text); return true; } } catch(_) {}
    let ok = false;
    const box = document.createElement('textarea');
    box.value = text;
    box.setAttribute('readonly', '');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;';
    document.body.appendChild(box);
    try { box.focus({ preventScroll: true }); box.select(); box.setSelectionRange(0, text.length); ok = document.execCommand('copy'); } catch(_) {}
    box.remove();
    return ok;
}

function wodAdminRender() {
    const pane = document.getElementById('mpPaneAdmin');
    if(!pane) return;
    if(!wodAdminIs()) { pane.innerHTML = ''; return; }
    const A = WodAdmin, views = [['clans', 'Clans'], ['players', 'Players'], ['quests', 'Daily quests'], ['stats', 'Play stats'], ['feedback', 'Feedback'], ['shop', 'Shop'], ['credits', 'Credits'], ['log', 'Log']];
    let html = '<div class="adm"><header class="adm-head"><h3 class="adm-title">Admin</h3><p class="adm-lead">Only admins see this tab. Changes apply at once, players and clan members are told, and every change is logged.</p></header>' +
        '<div class="adm-views" role="tablist" aria-label="Admin sections">' + views.map(([id, label]) => '<button type="button" class="adm-view' + (A.view === id ? ' active' : '') + '" role="tab" aria-selected="' + (A.view === id) + '" data-adm-view="' + id + '">' + label + '</button>').join('') + '</div>';
    if(A.status) html += '<p class="adm-status adm-status--' + A.statusKind + '" role="status">' + wodAdminEsc(A.status) + '</p>';
    if(A.view === 'players' || A.view === 'clans') html += '<form class="adm-search" data-adm-search><input type="search" class="adm-input" maxlength="40" value="' + wodAdminEsc(A.query[A.view]) + '" placeholder="' +
        (A.view === 'players' ? 'Name or player ID (empty: everyone)' : 'Clan name or ID (empty: every clan)') + '" aria-label="Search"><button type="submit" class="wod-editor-btn">Search</button></form>';
    html += A.view === 'players' ? wodAdminPlayersHtml() : A.view === 'clans' ? wodAdminClansHtml() : A.view === 'shop' ? wodAdminShopHtml() : A.view === 'stats' ? wodAdminStatsHtml() : A.view === 'feedback' ? wodAdminFeedbackHtml() : A.view === 'quests' ? wodAdminQuestsHtml() : A.view === 'credits' ? wodAdminCreditsHtml() : wodAdminLogHtml();
    pane.innerHTML = html + '</div>';
    const rename = pane.querySelector('[data-adm-rename-form] input');
    if(rename) { rename.oninput = () => { if(WodAdmin.renaming) WodAdmin.renaming.value = rename.value; }; if(document.activeElement === document.body) rename.focus(); }
    const note = pane.querySelector('[data-adm-note-form]');
    if(note) {
        const text = note.querySelector('textarea'), gold = note.querySelector('input');
        text.oninput = () => { if(WodAdmin.noting) WodAdmin.noting.text = text.value; };
        gold.oninput = () => { if(WodAdmin.noting) WodAdmin.noting.gold = gold.value; };
        if(document.activeElement === document.body) text.focus();
    }
    pane.onclick = wodAdminOnClick;
    pane.onsubmit = wodAdminOnSubmit;
}

// ---------------------------------------------------------------- actions
async function wodAdminConfirm(title, body, label) {
    if(typeof wodShowConfirmDialog === 'function') return wodShowConfirmDialog({ title, body, confirmLabel: label, danger: true });
    return confirm(title + '\n\n' + body);
}
async function wodAdminOnClick(ev) {
    const el = ev.target.closest('button');
    if(!el) return;
    const A = WodAdmin, d = el.dataset;
    if(d.admView) { A.view = d.admView; A.renaming = null; wodAdminSetStatus(''); wodAdminRender(); wodAdminRefresh(); return; }
    if(d.admCopy) { wodAdminSetStatus((await wodAdminCopyText(d.admCopy)) ? 'Copied ' + d.admCopy + '.' : d.admCopy, 'ok'); wodAdminRender(); return; }
    // (feedback: copy one message or all those shown as plain text, delete one, clear all, show more)
    if(d.admFbCopy || 'admFbCopyAll' in d) {
        const list = (A.feedback && A.feedback.entries) || [], items = 'admFbCopyAll' in d ? list : list.filter(e => e.id === d.admFbCopy);
        if(!items.length) return;
        const ok = await wodAdminCopyText(items.map(wodAdminFeedbackPlain).join('\n\n' + '-'.repeat(40) + '\n\n'));
        wodAdminSetStatus(ok ? (items.length === 1 ? 'Copied the message.' : 'Copied ' + items.length.toLocaleString('en-US') + ' messages.') : 'Could not copy: select the text and press Ctrl+C.', ok ? 'ok' : 'error');
        wodAdminRender();
        return;
    }
    if(d.admFbDelete) { wodAdminSend({ t: 'admin_feedback_delete', id: d.admFbDelete }); return; }
    if(d.admFbNote) {
        A.noting = A.noting && A.noting.id === d.admFbNote ? null : { id: d.admFbNote, text: '', gold: '' };
        wodAdminSetStatus('');
        wodAdminRender();
        const box = document.querySelector('#mpPaneAdmin [data-adm-note-form] textarea');
        if(box) box.focus();
        return;
    }
    if('admFbClear' in d) {
        const list = (A.feedback && A.feedback.entries) || [], total = Math.max(list.length, (A.feedback && A.feedback.total) | 0);
        if(await wodAdminConfirm('Delete all feedback?', (total === 1 ? 'The message is' : 'All ' + total.toLocaleString('en-US') + ' messages are') + ' deleted for good. Copy them first to keep them. A message that came in after this list was loaded is kept.', 'Delete all'))
            wodAdminSend({ t: 'admin_feedback_clear', until: list.length ? list[0].at : Date.now() });
        return;
    }
    if('admFbMore' in d) { A.feedbackLimit = ((A.feedback && A.feedback.entries) || []).length + WOD_ADMIN_FEEDBACK_PAGE; el.disabled = true; el.textContent = 'Loading…'; wodAdminRefresh(); return; }
    if(d.admMore) { A.more[d.admMore] = (A[d.admMore] || []).length + WOD_ADMIN_PAGE; el.disabled = true; el.textContent = 'Loading…'; wodAdminRefresh(); return; }
    if(d.admPlayerSort) { A.playerSort = d.admPlayerSort; A.more.players = WOD_ADMIN_PAGE; wodAdminRender(); wodAdminRefresh(); return; }
    if(d.admDayAll) { A.questAll[d.admDayAll] = !A.questAll[d.admDayAll]; wodAdminRender(); return; }
    if(d.admShopKind) { A.shopKind = d.admShopKind; wodAdminRender(); return; }
    if(d.admShopSort) { A.shopSort = d.admShopSort; wodAdminRender(); return; }
    if(d.admCreditRemove) {
        if(await wodAdminConfirm('Take ' + d.admName + ' out of the credits?', 'The name leaves the Credits screen for everyone. The player can put a different name there.', 'Take out'))
            wodAdminSend({ t: 'admin_credit_remove', playerId: d.admCreditRemove });
        return;
    }
    if(d.admRename) { A.renaming = { kind: d.admRename, id: d.admId, value: d.admName || '' }; wodAdminRender(); const input = document.querySelector('#mpPaneAdmin [data-adm-rename-form] input'); if(input) { input.focus(); input.select(); } return; }
    if('admCancel' in d) { A.renaming = null; A.noting = null; wodAdminRender(); return; }
    if(d.admOpenClan) { A.view = 'clans'; A.renaming = null; A.clan = { id: d.admOpenClan, name: '…', members: 0, memberList: [] }; wodAdminSetStatus(''); wodAdminRender(); wodAdminSend({ t: 'admin_clan', clanId: d.admOpenClan }); if(!A.clans) wodAdminSend({ t: 'admin_clans', limit: A.more.clans, query: A.query.clans }); return; }
    if('admCloseClan' in d) { A.clan = null; A.renaming = null; wodAdminRender(); return; }
    const clan = A.clan;
    if(d.admLeader && clan) {
        if(await wodAdminConfirm('Make ' + d.admName + ' the leader of ' + clan.name + '?', 'The present leader stays in the clan as a member. The clan is told in its chat.', 'Make leader'))
            wodAdminSend({ t: 'admin_set_leader', clanId: clan.id, playerId: d.admLeader });
        return;
    }
    if(d.admKick && clan) {
        const last = clan.members <= 1;
        if(await wodAdminConfirm('Remove ' + d.admName + ' from ' + clan.name + '?', last ? 'They are its only member, so the clan and its records will be gone.' : 'They leave the clan; to come back they have to join or apply again.' + (clan.leaderId === d.admKick ? ' The highest-ranked member becomes the leader.' : ''), 'Remove'))
            wodAdminSend({ t: 'admin_kick', clanId: clan.id, playerId: d.admKick });
        return;
    }
    if(d.admDisband) {
        const name = clan ? clan.name : d.admDisband;
        if(await wodAdminConfirm('Disband ' + name + '?', 'Every member leaves, and the clan, its chat and its war records are deleted for good. This cannot be undone.', 'Disband'))
            wodAdminSend({ t: 'admin_disband', clanId: d.admDisband });
    }
}
async function wodAdminOnSubmit(ev) {
    ev.preventDefault();
    const form = ev.target, A = WodAdmin, input = form.querySelector('input');
    // (a message and gold for a player: at least one; gold asks first, as it cannot be taken back)
    if(form.hasAttribute('data-adm-note-form')) {
        const pid = form.getAttribute('data-adm-id'), name = form.getAttribute('data-adm-name') || pid;
        const text = form.querySelector('textarea').value.trim(), raw = input.value.trim(), gold = raw === '' ? 0 : Number(raw);
        const fail = msg => { wodAdminSetStatus(msg, 'error'); wodAdminRender(); };
        if(!Number.isInteger(gold) || gold < 0 || gold > 1000) return fail('Gold must be a whole number from 0 to 1,000.');
        if(!text && !gold) return fail('Write a message or give some gold.');
        if(gold && !(await wodAdminConfirm('Give ' + gold.toLocaleString('en-US') + ' gold to ' + name + '?', (text ? 'It goes to their game with your message' : 'It goes to their game') + ' and cannot be taken back.', 'Give gold'))) return;
        wodAdminSend({ t: 'admin_note', playerId: pid, text, gold });
        return;
    }
    if(form.hasAttribute('data-adm-search')) {
        A.query[A.view] = input ? input.value.trim() : '';
        A.more[A.view] = WOD_ADMIN_PAGE;
        if(A.view === 'players') A.players = null; else A.clans = null;
        wodAdminSetStatus('');
        wodAdminRender();
        wodAdminRefresh();
        return;
    }
    const kind = form.getAttribute('data-adm-rename-form'), id = form.getAttribute('data-adm-id'), name = input ? input.value.trim() : '';
    if(!kind || !name) return;
    wodAdminSend(kind === 'player' ? { t: 'admin_rename_player', playerId: id, name } : { t: 'admin_rename_clan', clanId: id, name });
}
