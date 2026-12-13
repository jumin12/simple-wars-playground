// Custom maps: the main menu's Custom maps screen has two tabs. Map editor opens the editor and lists the player's saved
// maps (edit, share, delete) and the maps they shared (delete takes one out of the library for everyone). Community maps
// are maps and scenarios players publish from the Map Editor, shared through the relay with everyone, on the
// web and on Steam (server/map-library.js). The Community maps tab finds them (search; maps or scenarios; era;
// faction count; top rated, most downloaded or newest; your own), shows each one's rating (1-5 stars, one vote each,
// changeable) and downloads (each player once), and plays one, opens it in the Map Editor or keeps it in your saved maps.
// Each map costs gold (WodStoreCatalog.communityMap: 100), bought once before it can be downloaded; 5 gold of every
// purchase goes to the player who made it (server/index.js payMapEarnings; the game is told with map_earnings).
// Export to community in the Map Editor sends the map being edited (gzipped; a map with mission events is a scenario).
// Part of the game script; loaded by index.html in a fixed order (see the list there).

const wodCm = { query: '', kind: '', era: '', players: 0, sort: 'top', mine: false, page: 0, pages: 1, total: 0, items: [], selected: null, from: 'menu', req: 0, pending: new Map(), data: new Map(), busy: false, note: '',
    tab: 'community', lastTab: '', editorFrom: '', savedPage: 0, shared: null, sharedTotal: 0, sharedNote: '', sharedBusy: false };
const WOD_CM_SAVED_PAGE = 12;
const WOD_CM_ERAS = [['modern', 'Modern'], ['napoleonic', 'Napoleonic'], ['medieval', 'Medieval'], ['ancient', 'Ancient']];
const wodCmPrice = () => (typeof WodStoreCatalog !== 'undefined' && WodStoreCatalog.communityMap && WodStoreCatalog.communityMap.price) || 100;
const wodCmShare = () => (typeof WodStoreCatalog !== 'undefined' && WodStoreCatalog.communityMap && WodStoreCatalog.communityMap.makerShare) || 5;
/** Whether a map must be bought before it is downloaded (a relay that sells maps sends its price). */
const wodCmForSale = m => !!m && !m.mine && !m.owned && (m.price | 0) > 0;
const wodCmEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function wodCmApi() { return typeof WodMultiplayer !== 'undefined' && WodMultiplayer.api && WodMultiplayer.api.socketOpen && WodMultiplayer.api.mapLibrary ? WodMultiplayer : null; }
/** A request to the relay's library; resolves with its answer (rejects with the relay's reason, or after 40 s). */
function wodCmRequest(type, fields) {
    const mp = wodCmApi();
    if(!mp) return Promise.reject(new Error('The map library needs a connection to the game server.'));
    const req = ++wodCm.req;
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { wodCm.pending.delete(req); reject(new Error('The game server did not answer. Try again.')); }, 40000);
        wodCm.pending.set(req, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
        if(type === 'map_upload') mp.mapUpload(req, fields.meta, fields.gz);
        else mp.mapLibrary(type, Object.assign({ req }, fields));
    });
}
function wodCmAnswer(ev, fail) {
    const d = ev.detail || {}, p = wodCm.pending.get(d.req | 0);
    if(!p) return;
    wodCm.pending.delete(d.req | 0);
    if(fail || d.ok === false) { const e = new Error(d.msg || 'Something went wrong.'); e.code = d.code || ''; e.item = d.item || null; p.reject(e); }
    else p.resolve(d);
}
for(const name of ['MapsList', 'MapData', 'MapRated', 'MapDeleted', 'MapBought']) window.addEventListener('wod-mp-' + name, ev => wodCmAnswer(ev, false));
// The maker's share of their maps' sales: a Steam player's is in their Steam wallet already (the relay sends it), anyone
// else's is added to their gold here (and synced up with it).
window.addEventListener('wod-mp-MapEarnings', ev => {
    const d = ev.detail || {}, gold = Math.max(0, d.gold | 0), count = Math.max(1, d.count | 0), names = Array.isArray(d.names) ? d.names : [];
    if(!gold) return;
    const text = count === 1 ? 'A player bought your map "' + (names[0] || '') + '". You earned ' + gold + ' gold.'
        : names.length === 1 ? 'Players bought your map "' + names[0] + '" ' + count + ' times. You earned ' + gold + ' gold.'
        : count + ' purchases of your community maps. You earned ' + gold + ' gold.';
    if(d.wallet || d.profile) wodCmApplyWallet(d);
    else wodGrantGold(gold);
    showNotification(text, 'success');
    if(wodCm.shared) void wodCmRefreshShared();
});
/** Gold and items after a purchase or a Steam player's earnings: the relay's answer is the truth for gold. */
function wodCmApplyWallet(d) {
    try { if(d.wallet && window.WodSteamStore && WodSteamStore.native()) WodSteamStore.apply({ wallet: d.wallet, steamId: WodSteamStore.state.steamId, environment: WodSteamStore.state.environment }); } catch(_) {}
    if(d.profile) wodApplyServerProfile(d.profile, { shopPurchase: true });
    if(typeof updateSkinShop === 'function') updateSkinShop();
}
window.addEventListener('wod-mp-MapPublished', ev => wodCmAnswer(ev, false));
window.addEventListener('wod-mp-MapError', ev => wodCmAnswer(ev, true));

// ---------- packing: maps travel gzipped, in base64 ----------
function wodCmB64(buf) { const b = new Uint8Array(buf); let s = ''; for(let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
async function wodCmGzip(text) { return wodCmB64(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); }
async function wodCmGunzip(b64) { const bin = atob(b64), u = new Uint8Array(bin.length); for(let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text(); }
/** A small picture of a map for the library (JPEG, 240 x 144). */
function wodCmThumb(data) {
    try { const c = document.createElement('canvas'); c.width = 240; c.height = 144; wodPaintMapDataOnCanvas(c, data); return c.toDataURL('image/jpeg', 0.82); } catch(_) { return ''; }
}

// ---------- the screen ----------

/** Opens Custom maps (from: 'menu' or 'setup', where Back returns to) on a tab: 'community' (the default) or 'editor'. */
async function wodCommunityMapsOpen(from, tab) {
    wodCm.from = from === 'setup' ? 'setup' : 'menu';
    showPanel('communityMaps');
    wodCmWireOnce();
    wodCmSetTab(tab === 'editor' ? 'editor' : 'community');
    wodCmRenderList();
    try { if(typeof wodMpEnsureConnected === 'function') await wodMpEnsureConnected(); } catch(_) {}
    void wodCmRefresh();
    if(wodCm.tab === 'editor') void wodCmRefreshShared();
}
/** The main menu's Custom maps button: on the tab the player looked at last. */
function wodCustomMapsOpen(tab) { return wodCommunityMapsOpen('menu', tab || wodCm.lastTab || 'community'); }
function wodCmSetTab(tab) {
    wodCm.tab = wodCm.lastTab = tab === 'editor' ? 'editor' : 'community';
    const panel = document.getElementById('communityMapsPanel');
    if(!panel) return;
    panel.querySelectorAll('[data-cm-tab]').forEach(b => { const on = b.dataset.cmTab === wodCm.tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    panel.querySelectorAll('[data-cm-pane]').forEach(p => { p.hidden = p.dataset.cmPane !== wodCm.tab; });
    const note = document.getElementById('wodCmFootNote');
    if(note) note.textContent = wodCm.tab === 'editor' ? 'Play your maps and scenarios from Missions, in the Custom tab.' : 'To share a map, open it in the Map Editor and press Export to community. You get ' + wodCmShare() + ' gold every time a player buys it.';
    if(wodCm.tab === 'editor') { wodCmRenderSaved(); wodCmRenderShared(); }
}
function wodCommunityMapsBack() {
    document.getElementById('communityMapsPanel')?.classList.add('hidden');
    if(wodCm.from === 'setup') { document.getElementById('setupPanel')?.classList.remove('hidden'); return; }
    hidePanels();
}
async function wodCmRefresh() {
    if(!wodCmApi()) { wodCm.note = 'The map library needs a connection to the game server. Check your internet connection, then try again.'; wodCmRenderList(); return; }
    wodCm.busy = true; wodCm.note = ''; wodCmRenderList();
    try {
        const r = await wodCmRequest('maps_list', { query: wodCm.query, kind: wodCm.kind, era: wodCm.era, players: wodCm.players, sort: wodCm.sort, mine: wodCm.mine, page: wodCm.page });
        Object.assign(wodCm, { items: r.items || [], total: r.total | 0, page: r.page | 0, pages: Math.max(1, r.pages | 0) });
        if(wodCm.selected) wodCm.selected = wodCm.items.find(i => i.id === wodCm.selected.id) || wodCm.selected;
    } catch(e) { wodCm.note = e.message; }
    wodCm.busy = false;
    wodCmRenderList();
    wodCmRenderDetail();
}
function wodCmStars(v) { const full = Math.round(v); return '★'.repeat(full) + '<span class="off">' + '★'.repeat(5 - full) + '</span>'; }
function wodCmEraLabel(id) { return (WOD_CM_ERAS.find(e => e[0] === id) || ['', 'Modern'])[1]; }
function wodCmRenderList() {
    const list = document.getElementById('wodCmList');
    if(!list) return;
    if(wodCm.note && !wodCm.items.length) list.innerHTML = '<p class="wod-cm-empty">' + wodCmEsc(wodCm.note) + '</p>';
    else if(wodCm.busy && !wodCm.items.length) list.innerHTML = '<p class="wod-cm-empty">Loading maps…</p>';
    else if(!wodCm.items.length) list.innerHTML = '<p class="wod-cm-empty">' + (wodCm.mine ? 'You haven\'t published a map yet. Open one in the Map Editor and press Export to community.' : 'No maps match. Try other filters, or be the first: publish one from the Map Editor.') + '</p>';
    else list.innerHTML = wodCm.items.map(m => '<button type="button" class="wod-cm-card' + (wodCm.selected && wodCm.selected.id === m.id ? ' selected' : '') + '" data-cm-id="' + wodCmEsc(m.id) + '">' +
        (m.thumb ? '<img alt="" src="' + wodCmEsc(m.thumb) + '">' : '<span class="wod-cm-nothumb"></span>') +
        '<span class="wod-cm-card-name">' + wodCmEsc(m.name) + '</span>' +
        '<span class="wod-cm-card-by">by ' + wodCmEsc(m.author) + '</span>' +
        '<span class="wod-cm-card-tags"><span class="wod-cm-kind wod-cm-kind--' + m.kind + '">' + (m.kind === 'scenario' ? 'Scenario' : 'Map') + '</span>' + (m.mine ? '<span class="wod-cm-kind wod-cm-kind--yours">Yours</span>' : m.owned && m.price ? '<span class="wod-cm-kind wod-cm-kind--owned">Owned</span>' : wodCmForSale(m) ? '<span class="wod-cm-kind wod-cm-price"><span class="wod-gold-coin" aria-hidden="true"></span>' + m.price + ' gold</span>' : '') + wodCmEraLabel(m.era) + ' · ' + m.players + ' factions</span>' +
        '<span class="wod-cm-card-stats"><span class="wod-cm-stars" aria-label="Rated ' + m.rating + ' of 5 by ' + m.ratingCount + '">' + wodCmStars(m.rating) + ' <small>' + (m.ratingCount ? m.rating.toFixed(1) + ' (' + m.ratingCount + ')' : 'not rated') + '</small></span>' +
        '<span class="wod-cm-dl" title="Players who downloaded it">⬇ ' + (m.downloads | 0).toLocaleString('en-US') + '</span></span></button>').join('');
    const label = document.getElementById('wodCmPage'), prev = document.getElementById('wodCmPrev'), next = document.getElementById('wodCmNext');
    if(label) label.textContent = wodCm.total ? 'Page ' + (wodCm.page + 1) + ' of ' + wodCm.pages + ' · ' + wodCm.total + ' maps' : '';
    if(prev) prev.disabled = wodCm.page <= 0;
    if(next) next.disabled = wodCm.page >= wodCm.pages - 1;
    document.querySelectorAll('#communityMapsPanel [data-cm-kind]').forEach(b => { const on = b.dataset.cmKind === wodCm.kind; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
}
function wodCmRenderDetail(msg) {
    const box = document.getElementById('wodCmDetail'), m = wodCm.selected;
    if(!box) return;
    if(!m) { box.innerHTML = '<p class="wod-cm-empty">Pick a map to see more about it, rate it and play it.</p>'; return; }
    box.innerHTML = (m.thumb ? '<img class="wod-cm-big" alt="" src="' + wodCmEsc(m.thumb) + '">' : '') +
        '<h3>' + wodCmEsc(m.name) + '</h3>' +
        '<p class="wod-cm-by">by ' + wodCmEsc(m.author) + ' · ' + (m.kind === 'scenario' ? 'Scenario' : 'Map') + ' · ' + wodCmEraLabel(m.era) + ' · ' + m.players + ' factions · ' + (m.cells | 0).toLocaleString('en-US') + ' cells</p>' +
        (m.description ? '<p class="wod-cm-desc">' + wodCmEsc(m.description) + '</p>' : '') +
        '<p class="wod-cm-stats"><span class="wod-cm-stars">' + wodCmStars(m.rating) + '</span> <span>' + (!m.ratingCount ? 'Not rated yet' : m.ratingCount === 1 ? m.rating.toFixed(1) + ' from 1 rating' : m.rating.toFixed(1) + ' from ' + m.ratingCount + ' ratings') +
            '</span> · ⬇ <span>' + ((m.downloads | 0) === 1 ? '1 download' : (m.downloads | 0).toLocaleString('en-US') + ' downloads') + '</span></p>' +
        (m.mine && m.price ? '<p class="wod-cm-note">Your map. Players buy it for ' + m.price + ' gold, and you get ' + wodCmShare() + ' gold from every purchase. You can delete it.</p><p class="wod-cm-note wod-cm-sales">' + wodCmSalesText(m) + '</p>' : '') +
        (wodCmForSale(m) ? '<p class="wod-cm-price-note"><span class="wod-gold-coin" aria-hidden="true"></span> ' + (m.kind === 'scenario'
            ? 'This scenario costs ' + m.price + ' gold, paid once. ' + wodCmShare() + ' gold of it goes to ' + wodCmEsc(m.author) + ', who made it.'
            : 'This map costs ' + m.price + ' gold, paid once. ' + wodCmShare() + ' gold of it goes to ' + wodCmEsc(m.author) + ', who made it.') + '</p>' : '') +
        (m.mine ? (m.price ? '' : '<p class="wod-cm-note">Your map. Others rate it; you can delete it.</p>') :
            '<div class="wod-cm-rate" role="radiogroup" aria-label="Your rating"><span>Your rating</span>' + [1, 2, 3, 4, 5].map(s => '<button type="button" role="radio" aria-checked="' + (m.myRating === s) + '" class="' + (s <= m.myRating ? 'on' : '') + '" data-cm-rate="' + s + '" aria-label="' + (s === 1 ? '1 star' : s + ' stars') + '">★</button>').join('') + '</div>') +
        (wodCmForSale(m) ? '<div class="wod-cm-actions"><button type="button" class="build-btn" data-cm-buy>Buy for ' + m.price + ' gold</button>' :
        '<div class="wod-cm-actions"><button type="button" class="build-btn" data-cm-play>' + (m.kind === 'scenario' ? 'Play scenario' : 'Play this map') + '</button>' +
        '<button type="button" class="wod-editor-btn" data-cm-edit>Open in editor</button><button type="button" class="wod-editor-btn" data-cm-save>Save to my maps</button>') +
        (m.mine ? '<button type="button" class="wod-editor-btn wod-editor-btn-danger" data-cm-delete>Delete</button>' : '') + '</div>' +
        '<p class="wod-cm-msg" aria-live="polite">' + wodCmEsc(msg || '') + '</p>';
}

/** What a maker's map earned: how often it was bought, and the gold. */
function wodCmSalesText(m) {
    const n = m.sales | 0, gold = m.earned | 0;
    return !n ? 'Nobody has bought it yet.' : n === 1 ? 'Bought once · you earned ' + gold + ' gold' : 'Bought ' + n.toLocaleString('en-US') + ' times · you earned ' + gold.toLocaleString('en-US') + ' gold';
}
/** Buys a community map: the player is told its price and who gets a share, and asked first (or told they need more
 * gold). Resolves true once they own it; rejects with the relay's reason. */
async function wodCmBuy(item) {
    const price = item.price || wodCmPrice(), gold = Math.max(0, gameData.gold | 0), scen = item.kind === 'scenario';
    if(gold < price) { await wodCmNoGold(item, gold); return false; }
    const ok = await wodShowConfirmDialog({ title: scen ? 'Buy the scenario "' + item.name + '"?' : 'Buy the map "' + item.name + '"?',
        body: 'It costs ' + price + ' gold, paid once. Then you can play it, open it in the editor and save it as often as you like. ' + wodCmShare() + ' gold goes to its maker, ' + (item.author || 'a player') + '. You have ' + gold + ' gold.',
        confirmLabel: 'Buy for ' + price + ' gold', cancelLabel: 'Not now' });
    if(!ok) return false;
    // (the relay takes the gold from the profile: it hears this game's gold first)
    try { if(!(window.WodSteamStore && WodSteamStore.native()) && typeof wodCloudCanSync === 'function' && wodCloudCanSync()) WodMultiplayer.syncProgress(wodEnsurePlayerId(), wodBuildCloudSyncPayload()); } catch(_) {}
    let r;
    try { r = await wodCmRequest('map_buy', { id: item.id }); }
    catch(e) { if(e.code === 'no_gold') { await wodCmNoGold(item, gameData.gold | 0); return false; } throw e; }
    wodCmApplyWallet(r);
    Object.assign(item, r.item || {}, { owned: true });
    wodCmRenderList();
    if(!r.alreadyOwned) showNotification(scen ? 'You bought the scenario "' + item.name + '".' : 'You bought the map "' + item.name + '".', 'success');
    return true;
}
async function wodCmNoGold(item, gold) {
    const price = item.price || wodCmPrice();
    const shop = await wodShowConfirmDialog({ title: 'Not enough gold',
        body: item.kind === 'scenario'
            ? 'This scenario costs ' + price + ' gold and you have ' + Math.max(0, gold | 0) + '. Earn gold by winning battles and missions, or buy gold in the Shop.'
            : 'This map costs ' + price + ' gold and you have ' + Math.max(0, gold | 0) + '. Earn gold by winning battles and missions, or buy gold in the Shop.',
        confirmLabel: 'Buy gold', cancelLabel: 'Not now' });
    if(!shop) return;
    document.getElementById('communityMapsPanel')?.classList.add('hidden');
    hidePanels();
    showPanel('shop');
    document.querySelector('[data-shop-tab="gold"]')?.click();
}
async function wodCmBuyClick(item) {
    try { if(await wodCmBuy(item)) wodCmRenderDetail('It is yours: play it, open it in the editor or save it to your maps.'); }
    catch(e) { wodCmRenderDetail(e.message); }
}
/** The map itself (downloaded once per visit; the first download by a player counts). A map not bought yet is offered
 * for sale first, unless opts.noBuy (it then rejects with code not_owned); rejects with cancelled when not bought. */
async function wodCmMapData(item, opts) {
    if(wodCm.data.has(item.id)) return wodCm.data.get(item.id);
    let r;
    try { r = await wodCmRequest('map_get', { id: item.id }); }
    catch(e) {
        if(e.code !== 'not_owned' || (opts && opts.noBuy)) throw e;
        if(e.item) Object.assign(item, e.item);
        if(!(await wodCmBuy(item))) { const c = new Error(''); c.cancelled = true; throw c; }
        r = await wodCmRequest('map_get', { id: item.id });
    }
    const data = JSON.parse(await wodCmGunzip(r.gz));
    wodCm.data.set(item.id, data);
    if(r.item) { Object.assign(item, r.item); wodCmRenderList(); }
    return data;
}
async function wodCmPlay(item) {
    wodCmRenderDetail('Downloading…');
    let data;
    try { data = await wodCmMapData(item); } catch(e) { wodCmRenderDetail(e.message); return; }
    wodCmRenderDetail();
    if(typeof wodCustomRememberCommunity === 'function') wodCustomRememberCommunity(item);
    const err = wodPlayCustomMapData(data, { id: 'community_' + item.id, name: item.name, scenario: item.kind === 'scenario', panel: 'communityMapsPanel' });
    if(err) wodCmRenderDetail(err);
}
/** Plays a custom map (Community maps, or Missions › Custom): a scenario starts as a mission, a map opens the battle
 * setup with AI opponents for its other factions. In an era this player has not unlocked it plays in Modern
 * (WOD.loadMapData). Returns '' when it started, else what went wrong. */
function wodPlayCustomMapData(data, info) {
    const factions = new Set((data.cities || []).map(c => c && c.owner).filter(o => o > 0)).size;
    const ai = Math.max(1, Math.min(WOD_MAX_AI_OPPONENTS, (factions || 2) - 1));
    if(info.scenario) {
        try { WOD.loadMapData(data); } catch(e) { return 'This scenario could not be loaded.'; }
        gameData.loadedCustomMap = true;
        // (community: no mission to unlock or mark done when it is won; js/missions.js)
        gameData._selectedMissionEntry = { id: info.id, name: info.name, community: true, custom: true, storeMission: false };
        gameData._soloMapPreviewMatchesStart = true; gameData._soloPreviewSnapshot = null;
        wodSyncSetupControlsFromLoadedMap();
        wodAssignMatchGenerals(null);
        gameData.aiCount = ai;
        const aiEl = document.getElementById('setupAI'); if(aiEl) aiEl.value = String(ai);
        if(!gameData.mission) return 'This scenario has no mission in it.';
        document.getElementById(info.panel)?.classList.add('hidden');
        gameData._launchingMission = true;
        startGame('ai', { mission: true });
        return '';
    }
    // a map: into the skirmish setup, AI opponents for its other factions; Start from there
    gameData.mission = null; gameData._missionRuntime = null; gameData._selectedMissionEntry = null;
    if(!wodApplyMapExportToSetup(data)) return 'This map could not be loaded.';
    document.getElementById(info.panel)?.classList.add('hidden');
    // (as the saved maps' Load into setup does: the setup screen keeps the loaded map instead of making a new one)
    showPanel('setup', { preserveMap: true, fromMpHost: false });
    // (set quietly, as the mission loader does: a change event would make setup generate a new map)
    gameData.aiCount = ai;
    const aiEl = document.getElementById('setupAI');
    if(aiEl) aiEl.value = String(ai);
    showNotification('"' + info.name + '" is loaded. Choose your settings and start.');
    return '';
}
async function wodCmOpenInEditor(item) {
    wodCmRenderDetail('Downloading…');
    let data;
    try { data = await wodCmMapData(item); } catch(e) { wodCmRenderDetail(e.message); return; }
    wodCmRenderDetail();
    wodCmOpenEditor(data);
}
/** Opens the Map Editor from Custom maps (its Back comes here again): empty, or with a map in it. */
function wodCmOpenEditor(data) {
    wodCm.editorFrom = 'custom';
    openMapEditor();
    const exitBtn = document.getElementById('editorExitBtn');
    if(exitBtn) exitBtn.textContent = '← Custom maps';
    if(!data) return;
    try { WOD.loadMapData(JSON.parse(JSON.stringify(data))); } catch(e) { showNotification('This map could not be opened.'); return; }
    if(window.WOD && WOD.gameData) WOD.gameData.loadedCustomMap = true;
    if(typeof window.wodEditorAfterLoadMapData === 'function') window.wodEditorAfterLoadMapData();
    if(typeof window.wodNotifyEditorMapChanged === 'function') window.wodNotifyEditorMapChanged();
}
// (map-editor.js closeMapEditor: an editor opened from Custom maps goes back to its Map editor tab)
window.wodAfterMapEditorClosed = function() {
    if(wodCm.editorFrom !== 'custom') return;
    wodCm.editorFrom = '';
    void wodCommunityMapsOpen('menu', 'editor');
};
async function wodCmSave(item) {
    wodCmRenderDetail('Downloading…');
    try {
        const data = await wodCmMapData(item);
        const saved = wodSaveMapToLibraryWithName(item.name, { mapData: data, thumb: item.thumb || undefined });
        if(typeof window.wodNotifySavedMapsChanged === 'function') window.wodNotifySavedMapsChanged();
        wodCmRenderDetail(saved ? 'Saved to your maps.' : 'It could not be saved.');
    } catch(e) { wodCmRenderDetail(e.message); }
}
async function wodCmRate(item, stars) {
    const s = stars === item.myRating ? 0 : stars;
    try { const r = await wodCmRequest('map_rate', { id: item.id, stars: s }); Object.assign(item, r.item); wodCmRenderList(); wodCmRenderDetail(s ? 'Thanks for rating it.' : 'Rating removed.'); }
    catch(e) { wodCmRenderDetail(e.message); }
}
async function wodCmDelete(item) {
    if(!(await wodShowConfirmDialog({ title: 'Delete "' + item.name + '"?', body: 'It leaves the library for everyone, with its ratings and downloads. Your own saved copy, if any, stays.', confirmLabel: 'Delete', danger: true }))) return;
    try {
        await wodCmRequest('map_delete', { id: item.id });
        if(wodCm.selected && wodCm.selected.id === item.id) wodCm.selected = null;
        await wodCmRefresh();
        if(wodCm.shared) await wodCmRefreshShared();
        showNotification('"' + item.name + '" is deleted from Community maps.', 'success');
    } catch(e) { if(wodCm.tab === 'editor') showNotification(e.message); else wodCmRenderDetail(e.message); }
}

// ---------- the Map editor tab: your saved maps, and the maps you shared ----------

function wodCmIsScenario(data) { return !!(data && data.mission && Array.isArray(data.mission.events) && data.mission.events.length); }
function wodCmSavedList() { return typeof wodGetSavedMapsList === 'function' ? wodGetSavedMapsList().filter(m => m && m.data && m.data.hexList) : []; }
function wodCmEraTag(era) {
    const locked = typeof wodIsPeriodUnlocked === 'function' && !wodIsPeriodUnlocked(era);
    return '<span class="wod-cm-era' + (locked ? ' wod-cm-era--locked' : '') + '"' + (locked ? ' title="' + wodCmEsc(wodLockedEraShort(era)) + '"' : '') + '>' + (locked ? '<span aria-hidden="true">🔒</span> ' : '') + '<span>' + wodCmEraLabel(era) + '</span></span>';
}
function wodCmRenderSaved() {
    const box = document.getElementById('wodCmSavedList');
    if(!box) return;
    const all = wodCmSavedList();
    const pages = Math.max(1, Math.ceil(all.length / WOD_CM_SAVED_PAGE));
    wodCm.savedPage = Math.max(0, Math.min(pages - 1, wodCm.savedPage | 0));
    const items = all.slice(wodCm.savedPage * WOD_CM_SAVED_PAGE, (wodCm.savedPage + 1) * WOD_CM_SAVED_PAGE);
    if(!all.length) box.innerHTML = '<p class="wod-cm-empty">No saved maps yet. Open the Map Editor, build a map and press Save to library.</p>';
    else box.innerHTML = items.map(m => {
        const scen = wodCmIsScenario(m.data), thumb = typeof wodSavedMapThumbUrl === 'function' ? wodSavedMapThumbUrl(m, 240, 144) : (m.thumb || '');
        const when = m.savedAt ? new Date(m.savedAt) : null;
        return '<div class="wod-cm-card wod-cm-card--own" data-cms-id="' + wodCmEsc(m.id) + '">' +
            (thumb ? '<img alt="" src="' + wodCmEsc(thumb) + '">' : '<span class="wod-cm-nothumb"></span>') +
            '<span class="wod-cm-card-name" data-no-i18n>' + wodCmEsc(m.name || 'Map') + '</span>' +
            '<span class="wod-cm-card-tags"><span class="wod-cm-kind wod-cm-kind--' + (scen ? 'scenario' : 'map') + '">' + (scen ? 'Scenario' : 'Map') + '</span>' + wodCmEraTag(m.data.gamePeriod || 'modern') +
                (when && !isNaN(when) ? ' · <span data-no-i18n>' + wodCmEsc(when.toLocaleDateString()) + '</span>' : '') + '</span>' +
            '<span class="wod-cm-own-actions"><button type="button" class="wod-editor-btn" data-cms-act="edit">Edit</button>' +
                '<button type="button" class="wod-editor-btn" data-cms-act="share" title="Export to community">Share</button>' +
                '<button type="button" class="wod-editor-btn wod-editor-btn-danger" data-cms-act="delete">Delete</button></span></div>';
    }).join('');
    const pager = document.getElementById('wodCmSavedPager'), label = document.getElementById('wodCmSavedPage');
    if(pager) pager.hidden = pages <= 1;
    if(label) label.textContent = 'Page ' + (wodCm.savedPage + 1) + ' of ' + pages;
    const prev = document.getElementById('wodCmSavedPrev'), next = document.getElementById('wodCmSavedNext');
    if(prev) prev.disabled = wodCm.savedPage <= 0;
    if(next) next.disabled = wodCm.savedPage >= pages - 1;
}
async function wodCmRefreshShared() {
    if(!wodCmApi()) { wodCm.sharedNote = 'Connect to the internet to see the maps you shared.'; wodCmRenderShared(); return; }
    wodCm.sharedBusy = true; wodCmRenderShared();
    try {
        const r = await wodCmRequest('maps_list', { query: '', kind: '', era: '', players: 0, sort: 'new', mine: true, page: 0 });
        wodCm.shared = r.items || []; wodCm.sharedTotal = r.total | 0; wodCm.sharedNote = '';
    } catch(e) { wodCm.sharedNote = e.message; }
    wodCm.sharedBusy = false;
    wodCmRenderShared();
}
function wodCmRenderShared() {
    const box = document.getElementById('wodCmSharedList');
    if(!box) return;
    const list = wodCm.shared;
    if(!list && wodCm.sharedBusy) box.innerHTML = '<p class="wod-cm-empty">Loading your maps…</p>';
    else if(!list) box.innerHTML = '<p class="wod-cm-empty">' + wodCmEsc(wodCm.sharedNote || 'Connect to the internet to see the maps you shared.') + '</p>';
    else if(!list.length) box.innerHTML = '<p class="wod-cm-empty">You haven\'t shared a map yet. Press Share on one of your saved maps, or Export to community in the Map Editor.</p>';
    else box.innerHTML = list.map(m => '<div class="wod-cm-card wod-cm-card--own" data-cmsh-id="' + wodCmEsc(m.id) + '">' +
        (m.thumb ? '<img alt="" src="' + wodCmEsc(m.thumb) + '">' : '<span class="wod-cm-nothumb"></span>') +
        '<span class="wod-cm-card-name" data-no-i18n>' + wodCmEsc(m.name) + '</span>' +
        '<span class="wod-cm-card-tags"><span class="wod-cm-kind wod-cm-kind--' + m.kind + '">' + (m.kind === 'scenario' ? 'Scenario' : 'Map') + '</span>' + wodCmEraLabel(m.era) + ' · ' + m.players + ' factions</span>' +
        '<span class="wod-cm-card-stats"><span class="wod-cm-stars">' + wodCmStars(m.rating) + ' <small>' + (m.ratingCount ? m.rating.toFixed(1) + ' (' + m.ratingCount + ')' : 'not rated') + '</small></span>' +
            '<span class="wod-cm-dl" title="Players who downloaded it">⬇ ' + (m.downloads | 0).toLocaleString('en-US') + '</span></span>' +
        (m.price ? '<span class="wod-cm-card-sales">' + wodCmSalesText(m) + '</span>' : '') +
        '<span class="wod-cm-own-actions"><button type="button" class="wod-editor-btn" data-cmsh-act="view">View</button>' +
            '<button type="button" class="wod-editor-btn wod-editor-btn-danger" data-cmsh-act="delete">Delete</button></span></div>').join('') +
        (wodCm.sharedTotal > list.length ? '<p class="wod-cm-empty">And ' + (wodCm.sharedTotal - list.length) + ' more: tick My maps in Community maps to see them all.</p>' : '');
}
async function wodCmSavedAction(entry, act) {
    if(act === 'edit') { wodCmOpenEditor(entry.data); return; }
    if(act === 'share') { void wodCmPublishOpen(JSON.parse(JSON.stringify(entry.data)), entry.name || ''); return; }
    if(act === 'delete') {
        if(!(await wodShowConfirmDialog({ title: 'Delete "' + (entry.name || 'Map') + '"?', body: 'It is removed from your saved maps on this device. A copy you shared in Community maps stays there until you delete it too.', confirmLabel: 'Delete', danger: true }))) return;
        wodDeleteSavedMapById(entry.id);
        if(typeof window.wodNotifySavedMapsChanged === 'function') window.wodNotifySavedMapsChanged();
        wodCmRenderSaved();
    }
}

function wodCmWireOnce() {
    const panel = document.getElementById('communityMapsPanel');
    if(!panel || panel._wodWired) return;
    panel._wodWired = true;
    let searchTimer = 0;
    document.getElementById('wodCmSearch').addEventListener('input', ev => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { wodCm.query = ev.target.value; wodCm.page = 0; void wodCmRefresh(); }, 300); });
    for(const [id, key, num] of [['wodCmEra', 'era'], ['wodCmPlayers', 'players', true], ['wodCmSort', 'sort']])
        document.getElementById(id).addEventListener('change', ev => { wodCm[key] = num ? ev.target.value | 0 : ev.target.value; wodCm.page = 0; void wodCmRefresh(); });
    document.getElementById('wodCmMine').addEventListener('change', ev => { wodCm.mine = ev.target.checked; wodCm.page = 0; void wodCmRefresh(); });
    document.getElementById('wodCmPrev').addEventListener('click', () => { if(wodCm.page > 0) { wodCm.page--; void wodCmRefresh(); } });
    document.getElementById('wodCmNext').addEventListener('click', () => { if(wodCm.page < wodCm.pages - 1) { wodCm.page++; void wodCmRefresh(); } });
    document.getElementById('wodCmSavedPrev').addEventListener('click', () => { wodCm.savedPage--; wodCmRenderSaved(); });
    document.getElementById('wodCmSavedNext').addEventListener('click', () => { wodCm.savedPage++; wodCmRenderSaved(); });
    panel.addEventListener('click', ev => {
        const tab = ev.target.closest('[data-cm-tab]');
        if(tab) { wodCmSetTab(tab.dataset.cmTab); if(wodCm.tab === 'editor') void wodCmRefreshShared(); return; }
        if(ev.target.closest('#wodCmNewMap')) { wodCmOpenEditor(null); return; }
        const own = ev.target.closest('[data-cms-id]'), ownAct = ev.target.closest('[data-cms-act]');
        if(own) {
            const entry = wodCmSavedList().find(m => String(m.id) === own.dataset.cmsId);
            if(entry) void wodCmSavedAction(entry, ownAct ? ownAct.dataset.cmsAct : 'edit');
            return;
        }
        const shared = ev.target.closest('[data-cmsh-id]'), sharedAct = ev.target.closest('[data-cmsh-act]');
        if(shared) {
            const item = (wodCm.shared || []).find(m => m.id === shared.dataset.cmshId);
            if(!item) return;
            if(sharedAct && sharedAct.dataset.cmshAct === 'delete') { void wodCmDelete(item); return; }
            // (view: the community tab, on your own maps, with this one open)
            wodCm.mine = true; const mine = document.getElementById('wodCmMine'); if(mine) mine.checked = true;
            wodCm.selected = item; wodCm.page = 0;
            wodCmSetTab('community'); wodCmRenderDetail(); void wodCmRefresh();
            return;
        }
        const kind = ev.target.closest('[data-cm-kind]');
        if(kind) { wodCm.kind = kind.dataset.cmKind; wodCm.page = 0; void wodCmRefresh(); return; }
        const card = ev.target.closest('[data-cm-id]');
        if(card) { wodCm.selected = wodCm.items.find(i => i.id === card.dataset.cmId) || null; wodCmRenderList(); wodCmRenderDetail(); return; }
        const m = wodCm.selected;
        if(!m) return;
        const rate = ev.target.closest('[data-cm-rate]');
        if(rate) { void wodCmRate(m, rate.dataset.cmRate | 0); return; }
        if(ev.target.closest('[data-cm-buy]')) void wodCmBuyClick(m);
        else if(ev.target.closest('[data-cm-play]')) void wodCmPlay(m);
        else if(ev.target.closest('[data-cm-edit]')) void wodCmOpenInEditor(m);
        else if(ev.target.closest('[data-cm-save]')) void wodCmSave(m);
        else if(ev.target.closest('[data-cm-delete]')) void wodCmDelete(m);
    });
}

// ---------- publishing, from the Map Editor ----------

function wodCmPublishDialog() {
    let dlg = document.getElementById('wodCmPublishDlg');
    if(!dlg) {
        dlg = document.createElement('div');
        dlg.id = 'wodCmPublishDlg';
        dlg.className = 'wod-cm-dialog hidden';
        dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-labelledby', 'wodCmPublishTitle');
        dlg.innerHTML = '<div class="wod-cm-dialog-card"><h2 id="wodCmPublishTitle">Export to community</h2>' +
            '<p class="wod-cm-sub">Share this map with every player, on the web and on Steam. They can rate it, play it and open it in their editor.</p>' +
            '<p class="wod-cm-sub wod-cm-earn"><span class="wod-gold-coin" aria-hidden="true"></span> Players buy it for ' + wodCmPrice() + ' gold, and you get ' + wodCmShare() + ' gold every time someone buys it.</p>' +
            '<img class="wod-cm-big" alt="" id="wodCmPublishThumb">' +
            '<label class="wod-cm-field">Name<input id="wodCmPublishName" maxlength="48" autocomplete="off"></label>' +
            '<label class="wod-cm-field">Description <small>(optional)</small><textarea id="wodCmPublishDesc" maxlength="400" rows="3" placeholder="What makes it fun? How many players? Any tips?"></textarea></label>' +
            '<p class="wod-cm-kindnote" id="wodCmPublishKind"></p><p class="wod-cm-msg" id="wodCmPublishMsg" aria-live="polite"></p>' +
            '<div class="wod-cm-actions"><button type="button" class="build-btn" id="wodCmPublishGo">Publish</button><button type="button" class="wod-editor-btn" id="wodCmPublishView" hidden>View in Community maps</button><button type="button" class="wod-editor-btn" id="wodCmPublishClose">Close</button></div></div>';
        document.body.appendChild(dlg);
        dlg.querySelector('#wodCmPublishClose').onclick = () => dlg.classList.add('hidden');
        dlg.querySelector('#wodCmPublishView').onclick = () => {
            dlg.classList.add('hidden');
            wodCm.editorFrom = '';
            if(typeof closeMapEditor === 'function' && document.getElementById('mapEditorApp')?.classList.contains('visible')) closeMapEditor();
            wodCm.mine = true; const mine = document.getElementById('wodCmMine'); if(mine) mine.checked = true;
            void wodCommunityMapsOpen('menu', 'community');
        };
        dlg.querySelector('#wodCmPublishGo').onclick = () => void wodCmPublishGo();
        dlg.addEventListener('keydown', ev => { if(ev.key === 'Escape') { ev.stopPropagation(); dlg.classList.add('hidden'); } });
    }
    return dlg;
}
/** Opens the Export to community dialog for the map in the editor. */
function wodCmPublishFromEditor() { return wodCmPublishOpen(WOD.exportMapData(), ''); }
/** The Export to community dialog for a map (the editor's, or a saved map's Share), named name if given. */
async function wodCmPublishOpen(data, name) {
    const dlg = wodCmPublishDialog();
    dlg._data = data;
    dlg.querySelector('#wodCmPublishThumb').src = dlg._thumb = wodCmThumb(data);
    const nameEl = dlg.querySelector('#wodCmPublishName');
    if(name) nameEl.value = String(name).slice(0, 48);
    else if(!nameEl.value) nameEl.value = (data.mission && data.mission.title) || '';
    const scenario = !!(data.mission && Array.isArray(data.mission.events) && data.mission.events.length);
    dlg.querySelector('#wodCmPublishKind').textContent = scenario ? 'This has mission events, so it is published as a scenario: players play it as a mission.' : 'Published as a map: players play it as a skirmish against the AI.';
    dlg.querySelector('#wodCmPublishMsg').textContent = '';
    dlg.querySelector('#wodCmPublishView').hidden = true;
    dlg.querySelector('#wodCmPublishGo').disabled = false;
    dlg.classList.remove('hidden');
    nameEl.focus();
    try { if(typeof wodMpEnsureConnected === 'function') await wodMpEnsureConnected(); } catch(_) {}
}
async function wodCmPublishGo() {
    const dlg = wodCmPublishDialog(), msg = dlg.querySelector('#wodCmPublishMsg'), go = dlg.querySelector('#wodCmPublishGo');
    const name = dlg.querySelector('#wodCmPublishName').value.trim(), description = dlg.querySelector('#wodCmPublishDesc').value.trim();
    if(name.length < 3) { msg.textContent = 'Give the map a name of at least three letters.'; return; }
    if(!wodCmApi()) { msg.textContent = 'Publishing needs a connection to the game server.'; return; }
    go.disabled = true; msg.textContent = 'Publishing…';
    try {
        const gz = await wodCmGzip(JSON.stringify(dlg._data));
        const r = await wodCmRequest('map_upload', { meta: { name, description, thumb: dlg._thumb || '' }, gz });
        msg.textContent = 'Published! "' + r.item.name + '" is in Community maps now.';
        dlg.querySelector('#wodCmPublishView').hidden = false;
        if(wodCm.shared) void wodCmRefreshShared();
    } catch(e) { msg.textContent = e.message; go.disabled = false; }
}
// (the editor's Export to community buttons, on the map card and in Files: the editor builds its own buttons, so the
// click is caught here)
document.addEventListener('click', ev => { if(ev.target.closest && ev.target.closest('#editorPublish, #editorExportCommunity')) void wodCmPublishFromEditor(); });
