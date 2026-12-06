// Admin tools: the multiplayer hub's Admin tab, shown only to a player the relay names an admin (registered.admin, from
// WOD_ADMIN_PLAYER_IDS on the relay; server/admin.js checks every request again). Find any player or clan, rename a player
// or a clan, remove a clan member, make a member the clan's leader, or disband a clan. Changes apply at once and are logged.
// Shop: which gold packs players buy and what they buy with their gold (every shop item). Credits: the supporters'
// names on the Credits screen (the Supporter Pack lets a player put one there), and taking one out.
// Part of the game script; loaded by index.html in a fixed order (see the list there).

const WodAdmin = { view: 'clans', query: { players: '', clans: '' }, players: null, clans: null, clan: null, log: null, shop: null, shopKind: 'all', shopSort: 'bought', credits: null, status: '', statusKind: '', renaming: null };
function wodAdminEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function wodAdminIs() { return typeof WodMultiplayer !== 'undefined' && !!WodMultiplayer.api && !!WodMultiplayer.api.admin && !!WodMultiplayer.api.registered; }
function wodAdminSend(msg) {
    if(!wodAdminIs()) return false;
    WodMultiplayer.adminSend(msg);
    return true;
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
    if(A.view === 'players') wodAdminSend({ t: 'admin_players', query: A.query.players });
    else if(A.view === 'clans') {
        wodAdminSend({ t: 'admin_clans', query: A.query.clans });
        if(A.clan) wodAdminSend({ t: 'admin_clan', clanId: A.clan.id });
    } else if(A.view === 'shop') { wodAdminSend({ t: 'admin_shop' }); if(typeof wodLoadShopMapCatalog === 'function') void wodLoadShopMapCatalog().then(() => { if(A.view === 'shop') wodAdminRender(); }); }
    else if(A.view === 'credits') wodAdminSend({ t: 'admin_credits' });
    else wodAdminSend({ t: 'admin_log' });
}
function wodAdminSetStatus(msg, kind) { WodAdmin.status = msg || ''; WodAdmin.statusKind = kind || ''; }
function wodAdminOnMessage(m) {
    const A = WodAdmin;
    switch(m.t) {
        case 'admin_players': A.players = m.players || []; break;
        case 'admin_clans': A.clans = m.clans || []; break;
        case 'admin_clan': A.clan = m.clan || null; break;
        case 'admin_log': A.log = m.entries || []; break;
        case 'admin_shop': A.shop = m; break;
        case 'admin_credits': A.credits = m.entries || []; break;
        case 'admin_done':
            wodAdminSetStatus(m.msg, 'ok');
            A.renaming = null;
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
function wodAdminPlayersHtml() {
    const list = WodAdmin.players;
    if(!list) return '<p class="adm-empty">Loading…</p>';
    if(!list.length) return '<p class="adm-empty">No player matches.</p>';
    return '<ul class="adm-list">' + list.map(p => '<li class="adm-row">' +
        '<div class="adm-row-main"><span class="adm-name">' + wodAdminEsc(p.name || '(no name)') + '</span>' +
        (p.online ? '<span class="adm-tag adm-tag--on">online</span>' : '') + (p.admin ? '<span class="adm-tag">admin</span>' : '') +
        (p.steam ? '<span class="adm-tag">Steam</span>' : '') + wodAdminFlagHtml(p.flagged) +
        '<button type="button" class="adm-id" data-adm-copy="' + wodAdminEsc(p.playerId) + '" title="Copy the player ID">' + wodAdminEsc(p.playerId) + '</button></div>' +
        '<div class="adm-row-meta">' + (p.gamesPlayed | 0) + ' games · ' + (p.wins | 0) + ' wins · ' +
        (p.clan ? 'clan <button type="button" class="adm-link" data-adm-open-clan="' + wodAdminEsc(p.clan.id) + '">' + wodAdminEsc(p.clan.name) + '</button>' : 'no clan') +
        ' · profile ' + wodAdminDate(p.createdAt) + ' · last active ' + wodAdminDate(p.updatedAt) + '</div>' +
        (wodAdminRenaming('player', p.playerId) ? wodAdminRenameForm('player', p.playerId, p.name) :
            '<div class="adm-row-actions"><button type="button" class="wod-editor-btn" data-adm-rename="player" data-adm-id="' + wodAdminEsc(p.playerId) + '" data-adm-name="' + wodAdminEsc(p.name) + '">Rename</button></div>') +
        '</li>').join('') + '</ul>';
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
    return html + '<ul class="adm-list">' + list.map(c => '<li class="adm-row' + (A.clan && A.clan.id === c.id ? ' adm-row--open' : '') + '">' +
        '<div class="adm-row-main"><button type="button" class="adm-link adm-name" data-adm-open-clan="' + wodAdminEsc(c.id) + '">' + wodAdminEsc(c.name) + '</button>' +
        wodAdminFlagHtml(c.nameFlagged) + '<span class="adm-id-plain">' + wodAdminEsc(c.id) + '</span></div>' +
        '<div class="adm-row-meta">led by ' + wodAdminEsc(c.leaderName) + ' (' + wodAdminEsc(c.leaderId) + ') · ' + c.members + ' members · ' + wodAdminEsc(c.visibility) + ' · founded ' + wodAdminDate(c.createdAt) + '</div></li>').join('') + '</ul>';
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

function wodAdminRender() {
    const pane = document.getElementById('mpPaneAdmin');
    if(!pane) return;
    if(!wodAdminIs()) { pane.innerHTML = ''; return; }
    const A = WodAdmin, views = [['clans', 'Clans'], ['players', 'Players'], ['shop', 'Shop'], ['credits', 'Credits'], ['log', 'Log']];
    let html = '<div class="adm"><header class="adm-head"><h3 class="adm-title">Admin</h3><p class="adm-lead">Only admins see this tab. Changes apply at once, players and clan members are told, and every change is logged.</p></header>' +
        '<div class="adm-views" role="tablist" aria-label="Admin sections">' + views.map(([id, label]) => '<button type="button" class="adm-view' + (A.view === id ? ' active' : '') + '" role="tab" aria-selected="' + (A.view === id) + '" data-adm-view="' + id + '">' + label + '</button>').join('') + '</div>';
    if(A.status) html += '<p class="adm-status adm-status--' + A.statusKind + '" role="status">' + wodAdminEsc(A.status) + '</p>';
    if(A.view === 'players' || A.view === 'clans') html += '<form class="adm-search" data-adm-search><input type="search" class="adm-input" maxlength="40" value="' + wodAdminEsc(A.query[A.view]) + '" placeholder="' +
        (A.view === 'players' ? 'Name or player ID (empty: everyone)' : 'Clan name or ID (empty: every clan)') + '" aria-label="Search"><button type="submit" class="wod-editor-btn">Search</button></form>';
    html += A.view === 'players' ? wodAdminPlayersHtml() : A.view === 'clans' ? wodAdminClansHtml() : A.view === 'shop' ? wodAdminShopHtml() : A.view === 'credits' ? wodAdminCreditsHtml() : wodAdminLogHtml();
    pane.innerHTML = html + '</div>';
    const rename = pane.querySelector('[data-adm-rename-form] input');
    if(rename) { rename.oninput = () => { if(WodAdmin.renaming) WodAdmin.renaming.value = rename.value; }; if(document.activeElement === document.body) rename.focus(); }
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
    if(d.admCopy) { try { await navigator.clipboard.writeText(d.admCopy); wodAdminSetStatus('Copied ' + d.admCopy + '.', 'ok'); } catch(_) { wodAdminSetStatus(d.admCopy, 'ok'); } wodAdminRender(); return; }
    if(d.admShopKind) { A.shopKind = d.admShopKind; wodAdminRender(); return; }
    if(d.admShopSort) { A.shopSort = d.admShopSort; wodAdminRender(); return; }
    if(d.admCreditRemove) {
        if(await wodAdminConfirm('Take ' + d.admName + ' out of the credits?', 'The name leaves the Credits screen for everyone. The player can put a different name there.', 'Take out'))
            wodAdminSend({ t: 'admin_credit_remove', playerId: d.admCreditRemove });
        return;
    }
    if(d.admRename) { A.renaming = { kind: d.admRename, id: d.admId, value: d.admName || '' }; wodAdminRender(); const input = document.querySelector('#mpPaneAdmin [data-adm-rename-form] input'); if(input) { input.focus(); input.select(); } return; }
    if('admCancel' in d) { A.renaming = null; wodAdminRender(); return; }
    if(d.admOpenClan) { A.view = 'clans'; A.renaming = null; A.clan = { id: d.admOpenClan, name: '…', members: 0, memberList: [] }; wodAdminSetStatus(''); wodAdminRender(); wodAdminSend({ t: 'admin_clan', clanId: d.admOpenClan }); if(!A.clans) wodAdminSend({ t: 'admin_clans', query: A.query.clans }); return; }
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
function wodAdminOnSubmit(ev) {
    ev.preventDefault();
    const form = ev.target, A = WodAdmin, input = form.querySelector('input');
    if(form.hasAttribute('data-adm-search')) {
        A.query[A.view] = input ? input.value.trim() : '';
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
