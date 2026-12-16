// In-game HUD, unit cards, codex, notices and battle report pieces.
// Part of the game script; loaded by index.html in a fixed order (see the list there).

function syncShowOrdersCheckbox() {
    let on = gameData.uiSettings.showOrdersWhenDeselected !== false;
    document.querySelectorAll('.opt-show-orders-sync').forEach(el => { el.checked = on; });
}
function wireShowOrdersCheckbox() {
    if(window._wodShowOrdersCheckboxBound) {
        syncShowOrdersCheckbox();
        return;
    }
    window._wodShowOrdersCheckboxBound = true;
    document.addEventListener('change', (e) => {
        let t = e.target;
        if(!t || !t.classList || !t.classList.contains('opt-show-orders-sync')) return;
        let on = !!t.checked;
        gameData.uiSettings.showOrdersWhenDeselected = on;
        document.querySelectorAll('.opt-show-orders-sync').forEach(el => { el.checked = on; });
        saveUiSettings();
    });
    syncShowOrdersCheckbox();
}
/** Settings, Accessibility: colour-blind colours (js/core.js wodSetColorBlind redraws what uses them). */
function wireColorBlindCheckbox() {
    document.querySelectorAll('.opt-color-blind-sync').forEach(el => { el.checked = !!gameData.uiSettings.colorBlind; });
    if(window._wodColorBlindCheckboxBound) return;
    window._wodColorBlindCheckboxBound = true;
    document.addEventListener('change', e => {
        const t = e.target;
        if(t && t.classList && t.classList.contains('opt-color-blind-sync')) wodSetColorBlind(!!t.checked);
    });
}
/** Settings, Accessibility: interface size. The Steam game zooms the whole page as a browser's own zoom does (the
 *  preload's simpleWarsDesktop.setZoom), so menus, text and the map all scale and the page lays out for the smaller
 *  space. A web page can't set the browser's zoom, so in a browser the setting is hidden and a note says to use the
 *  browser's own zoom. Auto (0, the default) is 100% up to a 1920 by 1080 screen and bigger on a larger one: 125% on
 *  2560 by 1440, 200% on 3840 by 2160. */
const WOD_UI_SCALES = [80, 90, 100, 110, 125, 150, 175, 200];
const WOD_UI_SCALE_AUTO = 0;
function wodUiScaleSupported() {
    return !!(window.simpleWarsDesktop && typeof window.simpleWarsDesktop.setZoom === 'function');
}
function wodUiScale() {
    const v = gameData.uiSettings && gameData.uiSettings.uiScale;
    return WOD_UI_SCALES.includes(v) ? v : WOD_UI_SCALE_AUTO;
}
/** The size to zoom to: the choice, or for Auto the biggest size no larger than the screen is next to 1920 by 1080. */
function wodUiScaleTarget() {
    const v = wodUiScale();
    if(v !== WOD_UI_SCALE_AUTO) return v;
    const s = wodUiScaleWindowSize(), fit = 100 * Math.min(s.w / 1920, s.h / 1080);
    let pct = 100;
    for(const p of WOD_UI_SCALES) if(p > pct && p <= fit + 0.5) pct = p;
    return pct;
}
/** The window's size at 100% (the page's size times its zoom). */
function wodUiScaleWindowSize() {
    let z = 1;
    try { z = Number(window.simpleWarsDesktop.getZoom()) || 1; } catch(_) {}
    return { w: window.innerWidth * z, h: window.innerHeight * z };
}
/** The largest size that leaves the page at least 960 by 600 (the Steam window's smallest size: below it the top bar
 *  and the menus no longer fit). 100% is always allowed. */
function wodUiScaleMax() {
    const s = wodUiScaleWindowSize();
    let max = 100;
    for(const p of WOD_UI_SCALES) if(p > max && s.w * 100 / p >= 959.5 && s.h * 100 / p >= 599.5) max = p;
    return max;
}
/** Zooms to the chosen size, or the largest that fits this window if that is smaller (the choice is kept for a bigger
 *  screen); sizes that don't fit are grayed out in the lists. */
function wodApplyUiScale() {
    if(!wodUiScaleSupported()) return;
    const max = wodUiScaleMax(), want = Math.min(wodUiScaleTarget(), max) / 100, bridge = window.simpleWarsDesktop;
    document.querySelectorAll('.opt-ui-scale-sync').forEach(el => { for(const o of el.options) o.disabled = Number(o.value) > max; });
    try {
        const now = typeof bridge.getZoom === 'function' ? Number(bridge.getZoom()) : NaN;
        if(!(Math.abs(now - want) < 0.001)) bridge.setZoom(want);
    } catch(_) {}
}
function wodSetUiScale(pct) {
    pct = Number(pct);
    if(pct !== WOD_UI_SCALE_AUTO && !WOD_UI_SCALES.includes(pct)) return;
    gameData.uiSettings.uiScale = pct;
    saveUiSettings();
    document.querySelectorAll('.opt-ui-scale-sync').forEach(el => { el.value = String(pct); });
    wodApplyUiScale();
}
function wireUiScaleSelect() {
    const supported = wodUiScaleSupported();
    document.querySelectorAll('.opt-ui-scale-sync').forEach(el => {
        if(!el.options.length) for(const pct of [WOD_UI_SCALE_AUTO, ...WOD_UI_SCALES]) {
            const o = document.createElement('option');
            o.value = String(pct);
            o.textContent = pct === WOD_UI_SCALE_AUTO ? 'Auto (fits your screen)' : pct === 100 ? '100% (normal)' : pct + '%';
            el.append(o);
        }
        el.value = String(wodUiScale());
    });
    document.querySelectorAll('.wod-ui-scale-row').forEach(el => { el.hidden = !supported; });
    document.querySelectorAll('.wod-ui-scale-browser').forEach(el => { el.hidden = supported; });
    wodApplyUiScale();
    if(window._wodUiScaleBound) return;
    window._wodUiScaleBound = true;
    document.addEventListener('change', e => {
        const t = e.target;
        if(t && t.classList && t.classList.contains('opt-ui-scale-sync')) wodSetUiScale(t.value);
    });
    // (a zoom from elsewhere, such as the window's own zoom keys, goes back to the chosen size)
    window.addEventListener('resize', () => wodApplyUiScale());
}
function syncOrderArrowsPathfindingCheckbox() {
    let on = !!(gameData.uiSettings && gameData.uiSettings.orderArrowsUsePathfinding);
    document.querySelectorAll('.opt-order-arrows-follow-pathfinding-sync').forEach(el => { el.checked = on; });
}
function wireOrderArrowsPathfindingCheckbox() {
    if(window._wodOrderArrowPathCheckboxBound) {
        syncOrderArrowsPathfindingCheckbox();
        return;
    }
    window._wodOrderArrowPathCheckboxBound = true;
    document.addEventListener('change', (e) => {
        let t = e.target;
        if(!t || !t.classList || !t.classList.contains('opt-order-arrows-follow-pathfinding-sync')) return;
        let on = !!t.checked;
        gameData.uiSettings.orderArrowsUsePathfinding = on;
        document.querySelectorAll('.opt-order-arrows-follow-pathfinding-sync').forEach(el => { el.checked = on; });
        saveUiSettings();
    });
    syncOrderArrowsPathfindingCheckbox();
}
function getUnitFacingAngle(unit) {
    if(!unit) return 0;
    let tx, ty;
    if(unit.target && unit.target.x != null && unit.target.y != null) {
        tx = unit.target.x;
        ty = unit.target.y;
    } else if(unit.path && unit.path.length > 0) {
        tx = unit.path[0].x;
        ty = unit.path[0].y;
    } else {
        return unit._lastFacingAngle || 0;
    }
    let ang = Math.atan2(ty - unit.y, tx - unit.x);
    unit._lastFacingAngle = ang;
    return ang;
}
function unitHasActiveMoveOrder(unit) {
    if(!unit || unit.hp <= 0) return false;
    if(unit.target) return true;
    if(unit.path && unit.path.length > 0) return true;
    if(unit.fullMarchWaypoints && unit.fullMarchWaypoints.length > 0) return true;
    const explicit=unit.orderTarget&&getNearestHexToPoint(unit.orderTarget.x,unit.orderTarget.y);
    if(explicit&&isWaterHex(explicit)&&!isBridgeHex(explicit)&&unit.orderTarget.intoWater)return true;
    if(unit.orderTarget && unit.orderTarget.x != null && unit.orderTarget.y != null) return true;
    return false;
}
function shouldDrawPlayerUnitOrderPath(unit) {
    let lo = wodLocalPlayerOwner();
    if(!unit || unit.owner !== lo || unit.type === 'convoy' || unit.hp <= 0) return false;
    if(!unitHasActiveMoveOrder(unit)) return false;
    let pts = getDisplayedUnitOrderPathPoints(unit);
    if(pts.length < 2) return false;
    if(unit.selected) return true;
    return gameData.uiSettings && gameData.uiSettings.showOrdersWhenDeselected !== false;
}
function shouldDrawConvoyMovementPath(unit) {
    if(!unit || unit.type !== 'convoy' || unit.hp <= 0 || !unit.selected) return false;
    return getDisplayedUnitOrderPathPoints(unit).length >= 2;
}
function getLayerToggleButtonId(layer) {
    if(layer === 'cityNames') return 'btnLayerCityNames';
    if(layer === 'terrain') return 'btnLayerTerrain';
    if(layer === 'diplomacy') return 'btnLayerDiplomacy';
    if(layer === 'territory') return 'btnLayerTerritory';
    if(layer === 'cities') return 'btnLayerCities';
    if(layer === 'units') return 'btnLayerUnits';
    if(layer === 'structures') return 'btnLayerStructures';
    if(layer === 'resources') return 'btnLayerResources';
    return 'btnLayer' + layer.charAt(0).toUpperCase() + layer.slice(1);
}
function syncInGameLayerToolbar() {
    if(gameData.layers && gameData.layers.structures === undefined) gameData.layers.structures = true;
    if(gameData.layers && gameData.layers.resources === undefined) gameData.layers.resources = true;
    for(let k of ['terrain', 'diplomacy', 'territory', 'cities', 'cityNames', 'structures', 'resources', 'units']) {
        let btn = document.getElementById(getLayerToggleButtonId(k));
        if(btn && gameData.layers[k] !== undefined) {
            btn.classList.toggle('active', !!gameData.layers[k]);
            btn.setAttribute('aria-checked', gameData.layers[k] ? 'true' : 'false');
        }
    }
    let tbtn = document.getElementById('btnLayerTerrain');
    if(tbtn) {
        if(gameData.layers.terrain) tbtn.title = 'Terrain: full color. Click for a plain map with white land and blue water.';
        else tbtn.title = 'Terrain: plain map. Click for full color.';
    }
}
function toggleLayer(layer) {
    if(layer === 'terrain') {
        gameData.layers.terrain = !gameData.layers.terrain;
        gameData.terrainViewMode = gameData.layers.terrain ? 'natural' : 'schematic';
    } else {
        // (a layer a saved battle or older settings never had starts on)
        gameData.layers[layer] = gameData.layers[layer] === undefined ? false : !gameData.layers[layer];
    }
    syncInGameLayerToolbar();
    if(layer === 'terrain' || layer === 'diplomacy' || layer === 'territory') {
        if(layer === 'terrain') wodMarkTerrainFullDirty();
        else wodMarkTerrainPoliticalDirty();
        wodTerrainBakeNextMs = 0;
    }
    if(typeof window.refreshEditorGameplayLayerButtons === 'function') window.refreshEditorGameplayLayerButtons();
}
// The Layers panel opens or closes from its header and stays that way in later battles (like the map key).
const WOD_LAYERS_COLLAPSED_KEY = 'simplewarsLayersCollapsed';
function wodApplyLayersPanelCollapsed(collapsed) {
    const panel = document.getElementById('wodLayers'), head = document.getElementById('wodLayersToggle');
    if(!panel) return;
    panel.classList.toggle('collapsed', collapsed);
    if(head) {
        head.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        head.title = collapsed ? 'Show layers' : 'Collapse layers';
        const box = head.querySelector('.layer-head-box');
        if(box) box.textContent = collapsed ? '+' : '−';
    }
}
function wodSyncDesktopLayersPanelExpanded() {
    let collapsed = false;
    try { collapsed = localStorage.getItem(WOD_LAYERS_COLLAPSED_KEY) === '1'; } catch(_) {}
    wodApplyLayersPanelCollapsed(collapsed);
}
function toggleLayerPanel() {
    const panel = document.getElementById('wodLayers');
    if(!panel) return;
    const collapsed = !panel.classList.contains('collapsed');
    wodApplyLayersPanelCollapsed(collapsed);
    try { localStorage.setItem(WOD_LAYERS_COLLAPSED_KEY, collapsed ? '1' : '0'); } catch(_) {}
    if(typeof wodPositionCommandHud === 'function') wodPositionCommandHud();
}
function purchaseUnitSkin(skin) {
    if(skin==='atlasUnits'){switchShopTab('mapSkins');wodPreviewMapPack('atlas_hd');return;}
    if(!gameData.ownedUnitSkins) gameData.ownedUnitSkins = { nato: true };
    if(WodStoreCatalog.premiumBase(skin) === 'supporterGold') {
        if(!wodHasSupporterPack()) { switchShopTab('gold'); document.getElementById('supporterPackCard')?.scrollIntoView({block:'start'}); }
        else showNotification('Patron Gold is yours. Choose its era in the army style dropdown.');
        return;
    }
    if(skin === 'goldenChip') {
        showNotification('Complete all achievements to unlock the Sovereign chip.');
        return;
    }
    if(skin === 'nato') {
        showNotification('Modern NATO counters are free for everyone.');
        return;
    }
    if(gameData.ownedUnitSkins[skin] || wodShopSkinOwned(skin)) {
        if(WOD_PERIOD_SKIN_IDS.includes(skin)) {
            gameData.unitSkin = skin;
            wodApplyGamePeriod(skin, { saveProfile: true });
            updateSkinShop();
            showNotification(wodPeriodLabel(skin) + ' era equipped.');
            return;
        }
        showNotification('Already unlocked. Use the dropdowns to equip.');
        return;
    }
    if(WodSteamStore.native() || wodCloudCanSync()) {
        void wodCloudTryPurchase({ kind: 'skin', itemId: skin }).then(ok => {
            if(!ok) return;
            if(WOD_PERIOD_SKIN_IDS.includes(skin)) {
                gameData.unitSkin = skin;
                wodApplyGamePeriod(skin, { saveProfile: true });
                showNotification(wodPeriodLabel(skin) + ' era unlocked and equipped!');
            } else showNotification('Skin unlocked! Choose it for you and/or the AI above.');
            updateSkinShop();
            wodSyncAllPeriodSelects();
            wodRefreshPeriodSelectorVisibility();
        });
        return;
    }
    let skinCost = wodShopSkinCost(skin);
    if((gameData.gold || 0) < skinCost) { showNotification('Not enough gold! Need ' + skinCost + 'g.'); return; }
    gameData.gold -= skinCost;
    if(WOD_ANCIENT_CIV_PACK_IDS.includes(skin)) wodGrantAncientCivPack(gameData.ownedUnitSkins, skin);
    else gameData.ownedUnitSkins[skin] = true;
    if(WOD_PERIOD_SKIN_IDS.includes(skin)) {
        wodGrantPeriodSkinAchievement(skin);
        gameData.unitSkin = skin;
        wodApplyGamePeriod(skin, { saveProfile: true });
        showNotification(wodPeriodLabel(skin) + ' era unlocked and equipped!');
    } else {
        showNotification('Skin unlocked! Choose it for you and/or the AI above.');
    }
    updateSkinShop();
    wodSyncAllPeriodSelects();
    wodRefreshPeriodSelectorVisibility();
    scheduleSaveWodProgress();
}
let wodCanvasAllocSize = {w: -1, h: -1, dpr: -1};
let wodInputRect = {left: 0, top: 0, width: 1, height: 1, layoutWidth: 1, layoutHeight: 1};
function wodGetBackingStoreDpr() {
    let d = window.devicePixelRatio || 1;
    if(!isFinite(d) || d <= 0) d = 1;
    let cap = wodUsesVisualViewportLayout() ? 1 : 3;
    return Math.min(cap, Math.max(1, d));
}
function wodRefreshInputRect() {
    if(!canvas) return;
    let r = canvas.getBoundingClientRect();
    wodInputRect.left = r.left;
    wodInputRect.top = r.top;
    wodInputRect.width = r.width || 1;
    wodInputRect.height = r.height || 1;
    wodInputRect.layoutWidth = canvas.clientWidth || (UI.wrapper && UI.wrapper.clientWidth) || r.width;
    wodInputRect.layoutHeight = canvas.clientHeight || (UI.wrapper && UI.wrapper.clientHeight) || r.height;
}
function wodClientToCanvasLocal(clientX, clientY) {
    let x = clientX - wodInputRect.left;
    let y = clientY - wodInputRect.top;
    let lw = wodInputRect.layoutWidth || wodInputRect.width;
    let lh = wodInputRect.layoutHeight || wodInputRect.height;
    if(wodInputRect.width > 0 && Math.abs(lw - wodInputRect.width) > 0.5) {
        x *= lw / wodInputRect.width;
        y *= lh / wodInputRect.height;
    }
    return { x, y };
}
function wodOverlayCoordScale() {
    let sx = 1;
    let sy = 1;
    if(wodInputRect.width > 0 && wodInputRect.layoutWidth > 0)
        sx = wodInputRect.layoutWidth / wodInputRect.width;
    if(wodInputRect.height > 0 && wodInputRect.layoutHeight > 0)
        sy = wodInputRect.layoutHeight / wodInputRect.height;
    return { sx, sy };
}
function wodApplyScreenPanDelta(dx, dy) {
    let sc = wodOverlayCoordScale();
    gameData.camera.x = cameraStart.x - dx * sc.sx;
    gameData.camera.y = cameraStart.y - dy * sc.sy;
}
function wodUpdateSelectionBoxClients(x1, y1, x2, y2) {
    if(!UI.selectionBox) return;
    let a = wodClientToCanvasLocal(x1, y1);
    let b = wodClientToCanvasLocal(x2, y2);
    let left = Math.min(a.x, b.x);
    let top = Math.min(a.y, b.y);
    UI.selectionBox.style.left = left + 'px';
    UI.selectionBox.style.top = top + 'px';
    UI.selectionBox.style.width = Math.abs(b.x - a.x) + 'px';
    UI.selectionBox.style.height = Math.abs(b.y - a.y) + 'px';
}
function wodShowSelectionBoxAtClient(x, y) {
    if(!UI.selectionBox) return;
    let p = wodClientToCanvasLocal(x, y);
    UI.selectionBox.style.display = 'block';
    UI.selectionBox.style.left = p.x + 'px';
    UI.selectionBox.style.top = p.y + 'px';
    UI.selectionBox.style.width = '0px';
    UI.selectionBox.style.height = '0px';
}
function resizeCanvas() {
    let w = UI.wrapper.clientWidth | 0;
    let h = UI.wrapper.clientHeight | 0;
    if(w <= 0 || h <= 0) return;
    let dpr = wodGetBackingStoreDpr();
    if(w === wodCanvasAllocSize.w && h === wodCanvasAllocSize.h && dpr === wodCanvasAllocSize.dpr) {
        wodRefreshInputRect();
        return;
    }
    wodCanvasAllocSize.w = w;
    wodCanvasAllocSize.h = h;
    wodCanvasAllocSize.dpr = dpr;
    let bw = Math.max(1, Math.round(w * dpr));
    let bh = Math.max(1, Math.round(h * dpr));
    canvas.width = bw;
    canvas.height = bh;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if(typeof ctx.imageSmoothingEnabled === 'boolean')
        ctx.imageSmoothingEnabled = true;
    wodRefreshInputRect();
}
let _wodVvLayoutCache = null;
function wodUsesVisualViewportLayout() {
    // matchMedia() is surprisingly expensive and this runs in per-frame hot loops — cache
    // the MediaQueryList once and just read .matches (kept live by the browser).
    if(!_wodVvLayoutCache)
        _wodVvLayoutCache = window.matchMedia('(max-width: 900px), (max-height: 520px), (hover: none) and (pointer: coarse)');
    return _wodVvLayoutCache.matches;
}
function wodApplyPlayViewportLock(playLocked) {
    let meta = document.querySelector('meta[name="viewport"]');
    if(!meta) return;
    const relaxed = 'width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content';
    const locked = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content';
    let useLock = !!playLocked && wodUsesVisualViewportLayout();
    meta.setAttribute('content', useLock ? locked : relaxed);
    if(typeof wodSyncViewportAndCanvas === 'function')
        wodSyncViewportAndCanvas();
}
let wodVvFrameQueued = false;
let wodLastVvBox = null;
let wodVvDebounceTimer = null;
function wodApplyVisualViewportInner() {
    const wrap = UI.wrapper;
    if(!wrap) return;
    if(window._wodBootSettledUntil && performance.now() < window._wodBootSettledUntil) return;
    const vv = window.visualViewport;
    if(vv && wodUsesVisualViewportLayout()) {
        let w = Math.round(vv.width);
        let h = Math.round(vv.height);
        let l = Math.round(vv.offsetLeft);
        let t = Math.round(vv.offsetTop);
        // Responsive CSS uses real screen pixels, preserving readable type and 44px targets.
        let scale = 1, layoutW = w, layoutH = h;
        if(!wodLastVvBox || wodLastVvBox.w !== w || wodLastVvBox.h !== h || wodLastVvBox.l !== l || wodLastVvBox.t !== t || wodLastVvBox.scale !== scale) {
            wodLastVvBox = {w, h, l, t, scale};
            wrap.style.position = 'fixed';
            wrap.style.left = l + 'px';
            wrap.style.top = t + 'px';
            wrap.style.width = layoutW + 'px';
            wrap.style.height = layoutH + 'px';
            wrap.style.maxWidth = 'none';
            wrap.style.maxHeight = 'none';
            wrap.style.margin = '0';
            if(scale < 0.999) {
                wrap.style.transformOrigin = '0 0';
                wrap.style.transform = 'scale(' + scale + ')';
            } else {
                wrap.style.transformOrigin = '';
                wrap.style.transform = '';
            }
        }
    } else {
        wodLastVvBox = null;
        wrap.style.position = '';
        wrap.style.left = '';
        wrap.style.top = '';
        wrap.style.width = '';
        wrap.style.height = '';
        wrap.style.transform = '';
        wrap.style.transformOrigin = '';
        wrap.style.maxWidth = '';
        wrap.style.maxHeight = '';
        wrap.style.margin = '';
    }
    resizeCanvas();
    if(typeof gameState !== 'undefined' && gameState === 'MENU' && gameData.menuAttractMode && typeof menuDemoSeeded !== 'undefined' && menuDemoSeeded)
        wodCenterCameraOnLandmassForMenu();
}
function wodApplyVisualViewport() {
    if(wodVvFrameQueued) return;
    wodVvFrameQueued = true;
    requestAnimationFrame(() => {
        wodVvFrameQueued = false;
        wodApplyVisualViewportInner();
    });
}
function wodQueueVisualViewportBurst() {
    if(window._wodBootSettledUntil && performance.now() < window._wodBootSettledUntil) return;
    if(wodVvDebounceTimer) clearTimeout(wodVvDebounceTimer);
    wodVvDebounceTimer = setTimeout(() => {
        wodVvDebounceTimer = null;
        wodApplyVisualViewport();
    }, wodUsesVisualViewportLayout() ? 120 : 48);
}
function wodSyncViewportAndCanvas() {
    wodVvFrameQueued = false;
    wodApplyVisualViewportInner();
}
function wodSuppressSafariDocumentPinch(e) {
    if(gameState === 'PLAYING') e.preventDefault();
}
function wodPositionFxTip(anchorRect, floater) {
    let pad = 10;
    floater.hidden = false;
    floater.style.visibility = 'hidden';
    floater.style.left = Math.round(anchorRect.left + anchorRect.width * 0.5) + 'px';
    floater.style.top = Math.round(anchorRect.bottom + pad) + 'px';
    let fr = floater.getBoundingClientRect();
    let left = anchorRect.left + anchorRect.width * 0.5;
    let top = anchorRect.bottom + pad;
    if(top + fr.height > window.innerHeight - pad)
        top = Math.max(pad, anchorRect.top - fr.height - pad);
    left = Math.max(pad + fr.width * 0.5, Math.min(window.innerWidth - pad - fr.width * 0.5, left));
    floater.style.left = Math.round(left) + 'px';
    floater.style.top = Math.round(top) + 'px';
    floater.style.visibility = '';
}
/** One row of a top-bar breakdown (money, manpower, lumber). */
function wodHudTipRow(label, value, cls, detail) {
    return '<div class="wod-hud-tip-row' + (cls ? ' ' + cls : '') + '"' + (detail ? ' title="' + wodEscapeEffectInner(detail) + '"' : '') + '><span>' +
        wodEscapeEffectInner(label) + '</span><span>' + wodEscapeEffectInner(value) + '</span></div>';
}
function wodHudTipHead(text, note) {
    return '<div class="wod-hud-tip-head">' + wodEscapeEffectInner(text) + '</div>' + (note ? '<div class="wod-hud-tip-note">' + wodEscapeEffectInner(note) + '</div>' : '');
}
/** The trade part of a breakdown: what convoys of one cargo ('money', 'manpower', 'lumber') delivered over the last
 *  minute, each working site, the money convoys between towns and the convoys still on the road. */
function wodHudTipTradeHtml(owner, cargo) {
    const got = wodTradeLastMinute(owner)[cargo] || 0;
    const value = cargo === 'money' ? '+$' + formatFullCount(got) : cargo === 'manpower' ? '+' + formatFullCount(got) + ' MP' : '+' + formatFullCount(got);
    let html = wodHudTipHead('Trade', 'Convoys pay when they arrive, so trade is counted apart from the income per second.');
    html += wodHudTipRow('In the last minute', value, 'wod-hud-tip-row--trade');
    for(const l of wodSiteBreakdownLines(owner, cargo)) html += wodHudTipRow(l.label, l.value, '', l.detail);
    if(cargo === 'money' && gameData.cities.filter(c => c.owner === owner).length >= 2)
        html += wodHudTipRow('Convoys between towns', '$' + formatFullCount(WOD_TRADE_CONVOY_VALUE) + ' / ' + WOD_TOWN_CONVOY_SECONDS + 's', '', 'Each of your towns sends one every ' + WOD_TOWN_CONVOY_SECONDS + ' seconds to the towns it is linked to, in turn. Paid when it arrives.');
    const road = wodConvoysOnRoadLine(owner, cargo);
    if(road) html += wodHudTipRow(road.label, road.value, '', road.detail);
    return html;
}
function wodUpkeepLabel(type) {
    const pf = wodPeriodFlavor(wodGetMatchPeriod());
    if(type === 'light') return pf.light + ' upkeep';
    if(type === 'marine') return pf.marine + ' upkeep';
    if(type === 'heavy') return pf.heavy + ' upkeep';
    if(type === 'ship') return pf.ship + ' upkeep';
    if(type === 'supply') return 'Supply ships upkeep';
    if(type === 'transport') return 'Transports & passengers upkeep';
    return wodProductionLabel(type) + ' upkeep';
}
function wodBuildEconomyBreakdownHtml(owner) {
    const towns = gameData.cities.filter(c => c.owner === owner);
    let base = 0, factory = 0, bonus = 0, factories = 0;
    for(const c of towns) {
        const bd = getCityIncomeBreakdown(c);
        base += bd.base; factory += bd.factory; bonus += bd.bonus;
        if(c.hasFactory) factories++;
    }
    const upkeep = {};
    for(const u of gameData.entities) {
        if(u.owner !== owner || u.hp <= 0 || u.type === 'convoy') continue;
        upkeep[u.type] = (upkeep[u.type] || 0) + getUnitUpkeep(u);
    }
    let html = '<div class="wod-hud-tip-title">Money</div>' + wodHudTipHead('Every second');
    if(towns.length) html += wodHudTipRow(towns.length === 1 ? '1 town' : towns.length + ' towns', formatDollarRate(base));
    if(factories) html += wodHudTipRow(factories === 1 ? '1 factory' : factories + ' factories', formatDollarRate(factory));
    if(bonus > 0) html += wodHudTipRow('Town bonuses', formatDollarRate(bonus));
    const tiles = wodOwnerLandTiles(owner);
    html += wodHudTipRow(tiles === 1 ? '1 land tile' : formatFullCount(tiles) + ' land tiles', formatDollarRate(getOwnerLandIncome(owner)));
    for(const type of ['light', 'motorized', 'mountaineer', 'marine', 'heavy', 'ship', 'transport', 'supply', ...Object.keys(upkeep)]) {
        if(!(upkeep[type] > 0)) continue;
        html += wodHudTipRow(wodUpkeepLabel(type), formatDollarRate(-upkeep[type]), 'wod-hud-tip-row--expense');
        upkeep[type] = 0;
    }
    html += wodHudTipRow('Per second', formatDollarRate(wodHudEconomyNetPerSec()), 'wod-hud-tip-row--total');
    return html + wodHudTipTradeHtml(owner, 'money');
}
function wodBuildManpowerBreakdownHtml(owner) {
    let base = 0, farm = 0, bonus = 0, granaries = 0, towns = 0;
    for(const c of gameData.cities) {
        if(c.owner !== owner) continue;
        const bd = getCityManpowerBreakdown(c);
        towns++; base += bd.base; farm += bd.farm; bonus += bd.bonus;
        if(c.hasFarm) granaries++;
    }
    let html = '<div class="wod-hud-tip-title">Manpower</div>' + wodHudTipHead('Every second');
    if(towns) html += wodHudTipRow(towns === 1 ? '1 town' : towns + ' towns', formatManpowerRate(base));
    if(granaries) html += wodHudTipRow(granaries === 1 ? '1 granary' : granaries + ' granaries', formatManpowerRate(farm));
    if(bonus > 0) html += wodHudTipRow('Town bonuses', formatManpowerRate(bonus));
    html += wodHudTipRow('Per second', formatManpowerRate(wodHudManpowerNetPerSec()), 'wod-hud-tip-row--total');
    html += wodHudTipTradeHtml(owner, 'manpower');
    html += wodHudTipHead('In the field');
    html += wodHudTipRow('Field troops', formatFullCount(getOwnerTroopManpower(owner)));
    html += wodHudTipRow('Armor in field', formatTanks(getOwnerTanks(owner)));
    return html;
}
/** The money, manpower and lumber boxes at the top open a breakdown: on hover with a mouse, on tap with a finger.
 *  It is redrawn four times a second while open, so arriving convoys and new units show at once. */
function wodBindHudResourceTooltips() {
    if(wodBindHudResourceTooltips._bound) return;
    wodBindHudResourceTooltips._bound = true;
    let openHost = null, openBy = '', timer = 0;
    const floater = () => wodEnsureFxTipEl();
    const close = () => {
        if(timer) { clearInterval(timer); timer = 0; }
        openHost = null; openBy = '';
        const el = floater();
        if(!el.classList.contains('wod-hud-tip-panel')) return;
        el.hidden = true;
        el.classList.remove('wod-hud-tip-panel');
        el.textContent = '';
        el._wodHtml = '';
    };
    const paint = host => {
        const el = floater(), kind = host.getAttribute('data-hud-tip');
        // (closed by the game, or the box went away, or another tooltip took the floater)
        if(gameState !== 'PLAYING' || !host.isConnected || !host.getClientRects().length || !el.classList.contains('wod-hud-tip-panel')) { close(); return; }
        const owner = wodLocalPlayerOwner();
        const html = kind === 'economy' ? wodBuildEconomyBreakdownHtml(owner) : kind === 'lumber' ? wodBuildLumberBreakdownHtml(owner) : wodBuildManpowerBreakdownHtml(owner);
        if(el._wodHtml !== html) { el._wodHtml = html; el.innerHTML = html; }
        wodPositionFxTip(host.getBoundingClientRect(), el);
    };
    const open = (host, by) => {
        if(gameState !== 'PLAYING' || !host.getAttribute('data-hud-tip')) return;
        if(timer) clearInterval(timer);
        openHost = host; openBy = by;
        const el = floater();
        el._effectAnchor = null;
        el._wodHtml = '';
        el.classList.add('wod-hud-tip-panel');
        paint(host);
        timer = setInterval(() => { if(openHost) paint(openHost); }, 250);
    };
    document.querySelectorAll('.wod-hud-tip-host[data-hud-tip]').forEach(host => {
        host.addEventListener('pointerenter', ev => { if(ev.pointerType === 'mouse') open(host, 'hover'); });
        host.addEventListener('pointerleave', ev => { if(ev.pointerType === 'mouse' && openHost === host && openBy === 'hover') close(); });
        host.addEventListener('click', ev => {
            ev.stopPropagation();
            if(openHost === host && openBy === 'hover') { openBy = 'click'; return; }
            if(openHost === host) close(); else open(host, 'click');
        });
    });
    document.addEventListener('pointerdown', ev => { if(openHost && !openHost.contains(ev.target)) close(); }, true);
}
function getOwnerIncome(owner) {
    let total = 0;
    for(let city of gameData.cities) {
        if(city.owner !== owner) continue;
        total += getCityIncome(city);
    }
    // Towns, the buildings in them and land pay every second; docks stopped adding $2 a second on 2026-12-09. Mines,
    // lumber camps, farms and trade pay by convoy, when one arrives.
    return Math.round((total + getOwnerLandIncome(owner)) * 1000) / 1000;
}
function getOwnerLandIncome(owner) {
    return Math.round(wodOwnerLandTiles(owner) * WOD_LAND_INCOME_PER_HEX * WOD_INCOME_MULT * 1000) / 1000;
}
/** Land tiles each side owns (kept up to date as tiles change hands, js/territory.js). */
function wodOwnerLandTiles(owner) {
    if(!gameData._landIncomeCache || gameData._landIncomeCacheDirty) {
        let counts = {};
        for(let h of gameData.hexList) {
            if(!wodHexCountsTowardLandPoliticsBalance(h) || h.owner <= 0) continue;
            counts[h.owner] = (counts[h.owner] || 0) + 1;
        }
        gameData._landIncomeCache = counts;
        gameData._landIncomeCacheDirty = false;
    }
    return (gameData._landIncomeCache && gameData._landIncomeCache[owner]) || 0;
}
function getOwnerManpowerIncome(owner) {
    let total = 0;
    for(let city of gameData.cities) {
        if(city.owner !== owner) continue;
        total += getCityManpowerIncome(city);
    }
    return total;
}
// A town earns 8 ($5.33 a second). Until 2026-12-08 it earned 5 ($3.33) and any side holding a town got a flat $12 a
// second on top; that flat payment is gone and each town earns $2 more instead.
const WOD_CITY_BASE_INCOME = 8;
// A factory adds 12 (15 until 2026-12-06, when mines, lumber camps and farms on resource sites came in; 9 for a day,
// which left the computer's money 3-6% behind the old economy at every mark of a 15-minute match, since its first
// factory now waits for its sites). With 12 it keeps within 5% of the old money at 3, 6, 9, 12 and 15 minutes.
const WOD_FACTORY_INCOME = 12, WOD_GRANARY_MANPOWER = 9;
function getCityIncome(city) {
    let total = WOD_CITY_BASE_INCOME;
    if(city.hasFactory) total += WOD_FACTORY_INCOME;
    total += city.incomeBonus || 0;
    return Math.round(total * WOD_CITY_ECON_TICK_MULT * WOD_INCOME_MULT * 1000) / 1000;
}
// A town raises 15 manpower (20 until 2026-11-19), a granary 9 more (15 until 2026-12-06); a factory adds money, not men (it added 5).
const WOD_CITY_BASE_MANPOWER = 15;
function getCityManpowerIncome(city) {
    let total = WOD_CITY_BASE_MANPOWER;
    if(city.hasFarm) total += WOD_GRANARY_MANPOWER;
    total += city.manpowerBonus || 0;
    return Math.round(total * WOD_CITY_ECON_TICK_MULT * WOD_INCOME_MULT * 1000) / 1000;
}
function getCityIncomeBreakdown(city) {
    let mult = WOD_CITY_ECON_TICK_MULT * WOD_INCOME_MULT;
    let base = WOD_CITY_BASE_INCOME;
    let factory = city.hasFactory ? WOD_FACTORY_INCOME : 0;
    let harbor = 0;
    let bonus = city.incomeBonus || 0;
    let round = (v) => Math.round(v * mult * 1000) / 1000;
    return {
        base: round(base),
        factory: round(factory),
        harbor: round(harbor),
        bonus: round(bonus),
        total: getCityIncome(city)
    };
}
function getCityManpowerBreakdown(city) {
    let mult = WOD_CITY_ECON_TICK_MULT * WOD_INCOME_MULT;
    let base = WOD_CITY_BASE_MANPOWER;
    let factory = 0;
    let farm = city.hasFarm ? WOD_GRANARY_MANPOWER : 0;
    let bonus = city.manpowerBonus || 0;
    let round = (v) => Math.round(v * mult * 1000) / 1000;
    return {
        base: round(base),
        factory: round(factory),
        farm: round(farm),
        bonus: round(bonus),
        total: getCityManpowerIncome(city)
    };
}
function wodFillCodexRow(host, cardSelector, size, gap) {
    if(!window._wodCodexResizeBound) {
        window._wodCodexResizeBound = true;
        window.addEventListener('resize', () => {
            let shop = document.getElementById('shopMapOptions');
            if(shop && shop.querySelector('.shop-codex-card')) wodFillCodexRow(shop, '.shop-codex-card', 148, 12);
        });
    }
    if(!host) return;
    host.querySelectorAll('.shop-codex-unknown').forEach(n => n.remove());
    if(host.id==='shopMapOptions')return;
    let cards = host.querySelectorAll(cardSelector);
    if(!cards.length) return;
    let width = host.clientWidth;
    if(width < size) return;
    let cols = Math.max(1, Math.floor((width + gap) / (size + gap)));
    let rem = cards.length % cols;
    if(rem === 0) return;
    let pads = cols - rem;
    for(let i = 0; i < pads; i++) {
        let slot = document.createElement('div');
        slot.className = 'shop-codex-unknown';
        slot.textContent = '?';
        slot.setAttribute('aria-hidden', 'true');
        host.appendChild(slot);
    }
}
function wodLiveMarchPathPoints(unit) {
    if(!unit) return null;
    let pts = [{x: unit.x, y: unit.y}];
    let tgt = unit.target;
    if(tgt && tgt.x != null && tgt.y != null)
        pts.push({x: tgt.x, y: tgt.y});
    if(unit.path && unit.path.length > 0) {
        for(let pi = 0; pi < unit.path.length; pi++) {
            let p = unit.path[pi];
            pts.push({x: p.x, y: p.y});
        }
    }
    if(unit.fullMarchWaypoints && unit.fullMarchWaypoints.length > 0) {
        let c = (unit.marchWpCursor || 0) + 1;
        for(let i = c; i < unit.fullMarchWaypoints.length; i++) {
            let w = unit.fullMarchWaypoints[i];
            pts.push({x: w.x, y: w.y});
        }
    } else if(unit.orderTarget && unit.orderTarget.x != null && unit.orderTarget.y != null) {
        pts.push({x: unit.orderTarget.x, y: unit.orderTarget.y});
    }
    let out = dedupeNearOrderPathPoints(pts);
    return out.length >= 2 ? out : null;
}
function wodWaypointOrderArrowPoints(unit) {
    if(!unit || !unit.fullMarchWaypoints || unit.fullMarchWaypoints.length === 0) return null;
    let c = unit.marchWpCursor || 0;
    let pts = [{x: unit.x, y: unit.y}];
    for(let i = c; i < unit.fullMarchWaypoints.length; i++) {
        let w = unit.fullMarchWaypoints[i];
        pts.push({x: w.x, y: w.y});
    }
    let out = dedupeNearOrderPathPoints(pts);
    return out.length >= 2 ? out : null;
}
function wodSliceFrozenOrderArrowPath(unit, frozenPts) {
    if(!frozenPts || frozenPts.length < 2) return null;
    let idx = unit._routeArrowProgressIdx || 0;
    if(idx >= frozenPts.length - 1) return null;
    let closeR2 = Math.pow(Math.max(12, (gameData.hexRadius || 20) * 0.72), 2);
    while(idx < frozenPts.length - 1) {
        let p = frozenPts[idx + 1];
        let dx = unit.x - p.x;
        let dy = unit.y - p.y;
        if(dx * dx + dy * dy > closeR2) break;
        idx++;
    }
    // A unit that cut a corner or stepped round traffic never comes that close to the point it passed, and the arrow
    // went on reaching back to it: the unit is on whichever of the next stretches of the route it is nearest.
    {const seg=(a,b)=>{const vx=b.x-a.x,vy=b.y-a.y,L=vx*vx+vy*vy||1,t=Math.max(0,Math.min(1,((unit.x-a.x)*vx+(unit.y-a.y)*vy)/L));return Math.hypot(unit.x-a.x-vx*t,unit.y-a.y-vy*t);};
     let best=idx,bd=seg(frozenPts[idx],frozenPts[idx+1]);
     for(let j=idx+1;j<Math.min(frozenPts.length-1,idx+10);j++){const d=seg(frozenPts[j],frozenPts[j+1]);if(d<bd-1){bd=d;best=j;}}
     idx=best;}
    unit._routeArrowProgressIdx = idx;
    if(idx >= frozenPts.length - 1) {
        let end = frozenPts[frozenPts.length - 1];
        let edx = unit.x - end.x;
        let edy = unit.y - end.y;
        if(edx * edx + edy * edy <= closeR2 * 2.5) return null;
    }
    let pts = [{x: unit.x, y: unit.y}];
    for(let i = idx + 1; i < frozenPts.length; i++) {
        let p = frozenPts[i];
        if(pts.length === 1) {
            pts.push(p);
            continue;
        }
        let q = pts[pts.length - 1];
        let dx = p.x - q.x;
        let dy = p.y - q.y;
        if(dx * dx + dy * dy > 2) pts.push(p);
    }
    return pts.length >= 2 ? pts : null;
}
function dedupeNearOrderPathPoints(pts) {
    let deduped = [];
    for(let i = 0; i < pts.length; i++) {
        let p = pts[i];
        if(deduped.length === 0) {
            deduped.push(p);
            continue;
        }
        let q = deduped[deduped.length - 1];
        let dx = p.x - q.x;
        let dy = p.y - q.y;
        if(dx * dx + dy * dy > 2) deduped.push(p);
    }
    return deduped;
}
function wodUnitUsesLegBridgeMarch(unit) {
    return false;
}
function wodBuildStrokePreviewPath(strokePts, unit) {
    if(!strokePts || strokePts.length < 2 || !unit) return strokePts;
    if(!gameData.uiSettings || !gameData.uiSettings.orderArrowsUsePathfinding) return strokePts;
    try {
        let simplified = simplifyPathStrokeForOrders(strokePts);
        if(simplified.length < 2) return strokePts;
        let seg = buildConcatenatedHexPath(unit, simplified.slice(1), { x: unit.x, y: unit.y }, true);
        if(seg.length > 1) {
            let out = wodWorldPointsFromHexMarchPath(unit, seg, { x: unit.x, y: unit.y });
            if(out.length >= 2) return out;
        }
    } catch(_) {}
    return strokePts;
}
function wodRefreshPathStrokePreview() {
    if(!pathOrderStroke.active || !pathOrderStroke.pts || pathOrderStroke.pts.length === 0) {
        gameData.pathStrokePreview = null;
        return;
    }
    if(pathOrderStroke.pts.length < 2) {
        gameData.pathStrokePreview = pathOrderStroke.pts.slice();
        return;
    }
    let now = performance.now();
    if(now - pathStrokePreviewAt < 100) {
        gameData.pathStrokePreview = pathOrderStroke.pts.slice();
        return;
    }
    pathStrokePreviewAt = now;
    let lead = getMovableSelectedUnits()[0];
    gameData.pathStrokePreview = lead
        ? wodBuildStrokePreviewPath(pathOrderStroke.pts, lead)
        : pathOrderStroke.pts.slice();
}
function computePathfindingOrderArrowPoints(unit) {
    if(!unit || unit.hp <= 0) return null;
    try {
        let liveCorridor = wodPlayerMarchArrowPoints(unit);
        if(liveCorridor) return liveCorridor;
        if(wodUnitUsesLegBridgeMarch(unit))
            return wodWaypointOrderArrowPoints(unit);
        if(unit.fullMarchWaypoints && unit.fullMarchWaypoints.length > 0) {
            wodEnsureOrderArrowFrozen(unit);
            let marchSig = wodMarchArrowSignature(unit);
            if(unit._routeArrowFrozenPts && unit._routeArrowMarchSig === marchSig) {
                if(unit._routeArrowFrozenReady) {
                    let sliced = wodSliceFrozenOrderArrowPath(unit, unit._routeArrowFrozenPts);
                    if(sliced && sliced.length >= 2) return sliced;
                    return null;
                }
                let sliced = wodSliceFrozenOrderArrowPath(unit, unit._routeArrowFrozenPts);
                if(sliced && sliced.length >= 2) return sliced;
                return wodWaypointOrderArrowPoints(unit);
            }
            return wodWaypointOrderArrowPoints(unit);
        }
        return wodLiveMarchPathPoints(unit);
    } catch(_) {
        return null;
    }
}
function getDisplayedUnitOrderPathPoints(unit) {
    let pts = null;
    if(gameData.uiSettings && gameData.uiSettings.orderArrowsUsePathfinding) {
        let alt = computePathfindingOrderArrowPoints(unit);
        if(alt && alt.length >= 2) pts = alt;
    }
    if(!pts) pts = getUnitPathPoints(unit);
    // Unless the unit is selected, only the leg it is on: up to its next waypoint (select it to see the whole route).
    const wps = unit && unit.fullMarchWaypoints, cursor = (unit && unit.marchWpCursor) || 0;
    if(unit && !unit.selected && pts.length > 2 && wps && wps.length - cursor > 1) {
        const wp = wps[cursor];let k = -1, bd = Infinity;
        for(let i = 1; i < pts.length; i++) {const d = Math.hypot(pts[i].x - wp.x, pts[i].y - wp.y);if(d < bd) {bd = d;k = i;}}
        if(k > 0) pts = pts.slice(0, k + 1);
    }
    return pts;
}
function drawStrokePreviewArrows(ctx, previewPts, units) {
    if(!previewPts || previewPts.length < 2 || !units || units.length === 0) return;
    let cx = 0, cy = 0;
    for(let u of units) {
        cx += u.x;
        cy += u.y;
    }
    cx /= units.length;
    cy /= units.length;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    let lw = units.length > 4 ? 2 : 2.8;
    for(let unit of units) {
        let ox = unit.x - cx, oy = unit.y - cy;
        let pts = previewPts.map(p => ({x: p.x + ox, y: p.y + oy}));
        ctx.strokeStyle = wodCommandArrowStrokeRgba(unit, 0.88);
        wodStrokeCommandOrderPath(ctx, pts, unit, lw, 12);
    }
    ctx.restore();
}
function drawUnitMovementPath(ctx, unit) {
    let points = getDisplayedUnitOrderPathPoints(unit);
    if(points.length < 2) return;
    ctx.save();
    let isConvoy = unit.type === 'convoy';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = wodCommandArrowStrokeRgba(unit, isConvoy ? 0.92 : 0.85);
    wodStrokeCommandOrderPath(ctx, points, unit, isConvoy ? 3.5 : 4, 14);
    ctx.restore();
}
function drawCombatBurstIcon(ctx, x, y, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.fillStyle = '#f1c40f';
    ctx.strokeStyle = '#050505';
    ctx.lineWidth = Math.max(1.25, size * 0.16);
    let pts = 16;
    ctx.beginPath();
    for(let i = 0; i < pts; i++) {
        let a = (Math.PI * 2 * i) / pts;
        let r = (i % 2 === 0) ? size : size * 0.48;
        let px = Math.cos(a) * r;
        let py = Math.sin(a) * r;
        if(i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle = '#fff3a3';
    ctx.beginPath();
    ctx.arc(-size * 0.18, -size * 0.18, size * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}
/** The "fighting" icon above units and besieged towns: crossed swords in the ancient and medieval eras, which fought
 *  hand to hand; the burst of gunfire from the Napoleonic era on (and with the modern and WW2 skins). */
function drawCombatEraIcon(ctx, x, y, size, unit) {
    const playing = gameState === 'PLAYING' || gameState === 'PAUSED';
    // (above a unit: the era it fights in, which is the era it is drawn in)
    const period = unit && typeof wodUnitFightEra === 'function' ? wodUnitFightEra(unit) : playing && gameData._combatFxPeriod || wodGetRenderPeriod();
    if(period === 'ancient' || period === 'medieval') drawCrossedSwordsIcon(ctx, x, y, size);
    else drawCombatBurstIcon(ctx, x, y, size);
}
function drawCrossedSwordsIcon(ctx, x, y, size) {
    const L = size * 1.12, g = L * 0.42, bw = size * 0.32;
    // one sword along +x: pommel, grip, crossguard, then the blade to its point
    const sword = (angle) => {
        ctx.save();
        ctx.rotate(angle);
        const blade = () => { ctx.beginPath(); ctx.moveTo(-g, -bw / 2); ctx.lineTo(L - bw * 0.9, -bw / 2); ctx.lineTo(L, 0); ctx.lineTo(L - bw * 0.9, bw / 2); ctx.lineTo(-g, bw / 2); ctx.closePath(); };
        const guard = () => { ctx.beginPath(); ctx.rect(-g - size * 0.1, -size * 0.44, size * 0.2, size * 0.88); };
        const grip = () => { ctx.beginPath(); ctx.rect(-L + size * 0.14, -size * 0.11, L - g - size * 0.14, size * 0.22); };
        const pommel = () => { ctx.beginPath(); ctx.arc(-L + size * 0.1, 0, size * 0.17, 0, Math.PI * 2); };
        ctx.strokeStyle = '#050505';
        ctx.lineWidth = Math.max(1.25, size * 0.16);
        for(const part of [blade, grip, guard, pommel]) { part(); ctx.stroke(); }
        ctx.fillStyle = '#7a4a24'; grip(); ctx.fill();
        ctx.fillStyle = '#e9eef2'; blade(); ctx.fill();
        ctx.fillStyle = '#f1c40f'; guard(); ctx.fill(); pommel(); ctx.fill();
        // the fuller down the middle of the blade
        ctx.strokeStyle = 'rgba(120, 132, 145, 0.85)';
        ctx.lineWidth = Math.max(0.5, size * 0.07);
        ctx.beginPath(); ctx.moveTo(-g + size * 0.12, 0); ctx.lineTo(L - bw * 1.4, 0); ctx.stroke();
        ctx.restore();
    };
    ctx.save();
    ctx.translate(x, y);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    sword(-Math.PI * 0.75);
    sword(-Math.PI * 0.25);
    ctx.restore();
}
let wodPlayerSummarySig = '';
function wodBattleLedger() {
    if(!gameData._battleLedger||gameData._battleLedgerMap!==gameData.hexes) {
        gameData._battleLedger=wodNewBattleLedger();gameData._battleLedgerMap=gameData.hexes;
    }
    if(!gameData._battleLedger.id)gameData._battleLedger.id=wodNewBattleLedger().id;
    return gameData._battleLedger;
}
function wodNewBattleLedger(){return {id:'match-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)),seconds:0,activeSeconds:0,byOwner:{}};}
function wodBattleMetric(owner,key,amount=1) {
    if(owner<=0||!amount||gameState!=='PLAYING'||gameData.menuAttractMode||gameData.mp?.enabled&&!gameData.mp.isHost)return;
    const ledger=wodBattleLedger(),row=ledger.byOwner[owner]||(ledger.byOwner[owner]={});
    row[key]=(row[key]||0)+amount;
}
function wodLandTileCounts() {
    const counts={};let total=0;
    for(const h of gameData.hexList)if(!isWaterHex(h)) {total++;if(h.owner>0)counts[h.owner]=(counts[h.owner]||0)+1;}
    return {counts,total};
}
function wodFactionBattleStats(owner,complete=false,land=wodLandTileCounts()) {
    const fog=wodFogActive()&&!complete&&!wodIsFriendlyOwner(owner,wodLocalPlayerOwner());
    const visibleUnits=gameData.entities.filter(u=>u.hp>0&&u.owner===owner&&(!fog||wodOwnerCanSee(wodLocalPlayerOwner(),u)));
    const units=visibleUnits.flatMap(u=>[u,...(!fog&&u.cargo?[u.cargo]:[])]).filter(u=>u.type!=='convoy');
    const byType={light:0,motorized:0,mountaineer:0,marine:0,heavy:0,ship:0,transport:0,supply:0};
    for(const u of units)byType[u.type]=(byType[u.type]||0)+1;
    const cities=gameData.cities.filter(c=>c.owner===owner&&(!fog||wodOwnerCanSee(wodLocalPlayerOwner(),c)));
    const forts=(gameData.forts||[]).filter(f=>f.owner===owner&&(!fog||wodOwnerCanSee(wodLocalPlayerOwner(),f)));
    const jobs=(gameData.constructionJobs||[]).filter(j=>j.owner===owner);
    const metrics=fog?{}:(wodBattleLedger().byOwner[owner]||{});
    const income=fog?null:getOwnerIncome(owner),upkeep=fog?null:visibleUnits.reduce((n,u)=>n+getUnitUpkeep(u),0);
    return {owner,fog,land:land.counts[owner]||0,share:land.total?100*(land.counts[owner]||0)/land.total:0,totalLand:land.total,
        units,byType,cities,forts,jobs,metrics,income,upkeep,net:income==null?null:income-upkeep,
        money:fog?null:wodPlayerTreasury(owner),pool:fog?null:wodPlayerMpPool(owner),
        mpGrowth:fog?null:cities.reduce((n,c)=>n+getCityManpowerIncome(c),0),
        manpower:units.reduce((n,u)=>n+(u.manpower||0),0),tanks:units.reduce((n,u)=>n+(u.tanks||0),0),
        motorizedPersonnel:units.filter(u=>u.type==='motorized').reduce((n,u)=>n+(u.manpower||0),0),
        mountaineerPersonnel:units.filter(u=>u.type==='mountaineer').reduce((n,u)=>n+(u.manpower||0),0),
        motorizedEquipment:units.reduce((n,u)=>n+wodMotorizedEquipment(u).count,0),
        readiness:units.length?100*units.reduce((n,u)=>n+Math.max(0,Math.min(1,u.hp/u.maxHp)),0)/units.length:100,
        fighting:units.filter(u=>u._combatEngaged||(u.activeCombatVisual||0)>.1).length,
        moving:units.filter(u=>u.target).length,healing:units.filter(wodUnitHealingIcon).length,
        embarked:units.filter(u=>!wodIsNavalUnit(u)&&isWaterHex(getNearestHexToPoint(u.x,u.y))).length,
        cargo:visibleUnits.filter(u=>u.cargo).length,
        cut:units.filter(u=>{if(visibleUnits.some(t=>t.cargo===u))return false;const h=getNearestHexToPoint(u.x,u.y);return h&&!wodIsNavalUnit(u)&&(wodUnitInUnsuppliedWater(u,h)||wodGetUnitEncirclementState(u,h));}).length,
        casualties:fog?null:getOwnerCasualties(owner),tankLosses:fog?null:getOwnerTankCasualties(owner),shipLosses:fog?null:getOwnerShipCasualties(owner),
        kills:fog?null:(gameData.killsByOwner?.[owner]||(owner===1?gameData.playerKills:0)||0),
        tankKills:fog?null:(gameData.tankKillsByOwner?.[owner]||0),shipKills:fog?null:(gameData.shipKillsByOwner?.[owner]||0)};
}
function wodStatNumber(n,digits=0) {return n===null?'Unknown':Number(n||0).toLocaleString('en-US',{maximumFractionDigits:digits});}
function wodStatMoney(n) {return n===null?'Unknown':'$'+wodStatNumber(n);}
function wodStatTiles(label,value,note='') {
    return `<div class="battle-stat"><span>${wodEscapeHtmlLite(label)}</span><strong>${value}</strong>${note?`<small>${wodEscapeHtmlLite(note)}</small>`:''}</div>`;
}
function wodStatSection(title,content,note='') {
    return `<section class="battle-section"><h3>${title}</h3>${note?`<p class="battle-note">${note}</p>`:''}<div class="battle-stat-grid">${content}</div></section>`;
}
function wodBattleOwnerLabel(owner) {
    if(owner===wodLocalPlayerOwner())return 'You';
    return wodSummaryOwnerLabel(owner,wodLocalPlayerOwner(),!!gameData.mp?.enabled);
}
function wodRenderFactionStats(complete=false) {
    const land=wodLandTileCounts(),local=wodLocalPlayerOwner();
    const owners=new Set([local,...Object.keys(land.counts).map(Number),...gameData.cities.map(c=>c.owner),...Object.keys(wodBattleLedger().byOwner).map(Number)]);
    for(const u of gameData.entities)if(u.owner>0)owners.add(u.owner);
    const group=(title,rows)=>`<section class="battle-faction-group"><h4>${title}</h4><dl>${rows.map(([label,value,type])=>`<div${type?' data-stats-unit-type="'+type+'"':''}><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl></section>`;
    const num=wodStatNumber,money=wodStatMoney;
    // (you first, then your teammates in a team game, then the rest)
    const rank=o=>o===local?0:wodAreAllies(o,local)?1:2;
    return `<div class="battle-factions">${[...owners].filter(o=>o>0).sort((a,b)=>rank(a)-rank(b)||a-b).map(owner=>{
                const r=wodFactionBattleStats(owner,complete,land),m=r.metrics,color=wodFactionColor(owner)||'#94a3b8';
                // (under fog of war an enemy's buildings and convoys count only where you can see them, like its towns)
                const seen=x=>!r.fog||wodOwnerCanSee(local,x),mine=list=>(list||[]).filter(x=>x.owner===r.owner&&seen(x)).length;
                const sites=mode=>(gameData.resourceSites||[]).filter(s=>s.built===r.owner&&wodSiteActive(s)&&wodSiteDef(s.kind).mode===mode&&seen(s)).length;
                const convoys=gameData.entities.filter(u=>u.type==='convoy'&&u.hp>0&&u.owner===r.owner&&seen(u)),carrying=k=>num(convoys.filter(u=>wodConvoyCargo(u)===k).length);
                const hidden=v=>r.fog?'Unknown':v;
                const holdings=group('TERRITORY & HOLDINGS',[
                    [r.fog?'Spotted towns':'Towns',num(r.cities.length)],['Towns under siege',num(r.cities.filter(isCitySiegeBlockedForProduction).length)],
                    ['Land gained',hidden(num(m.landGained))],['Land lost',hidden(num(m.landLost))],
                    ['Towns captured',hidden(num(m.citiesCaptured))]
                ]);
                const buildings=group(r.fog?'SPOTTED BUILDINGS':'BUILDINGS',[
                    ['Factories',num(r.cities.filter(c=>c.hasFactory).length)],['Granaries',num(r.cities.filter(c=>c.hasFarm).length)],['Admiralties',num(r.cities.filter(c=>c.hasHarbor).length)],
                    ['Docks',num(mine(gameData.docks))],['Forts',num(r.forts.length)],['Hospitals',num(mine(gameData.hospitals))],['Bridges',num(mine(gameData.bridges))],
                    ['Mines',num(sites('mine'))],['Brickworks',num(sites('lumbercamp'))],['Salt works',num(sites('farmstead'))],
                    ['Being built',hidden(num(r.jobs.filter(j=>!j.unpaid&&!WOD_UNIT_TYPE_KEYS.includes(j.mode)).length))],
                    ['Waiting for money',hidden(num(r.jobs.filter(j=>j.unpaid).length))]
                ]);
                const convoyGroup=group(r.fog?'SPOTTED CONVOYS':'CONVOYS & TRADE',[
                    [r.fog?'Convoys in sight':'Convoys on the road',num(convoys.length)],
                    ['Carrying money',carrying('money')],['Carrying bricks',carrying('lumber')],['Carrying manpower',carrying('manpower')],
                    ['Convoys delivered',hidden(num(m.convoysDelivered))],['Money delivered',hidden(money(m.convoyMoney||0))],
                    ['Bricks delivered',hidden(num(m.convoyLumber))],['Manpower delivered',hidden(num(m.convoyManpower))],
                    ['Enemy convoys captured',hidden(num(m.convoysCaptured))],['Convoys lost to the enemy',hidden(num(m.convoysLost))],
                    ['Trade links',hidden(num((gameData.tradeLinks||[]).filter(l=>l.owner===r.owner).length))]
                ]);
                const army=group(r.fog?'SPOTTED FORCES':'ARMY IN THE FIELD',[
                    [r.fog?'Visible units':'Field units',num(r.units.length)],
                    ...['light','marine','motorized','mountaineer','heavy','ship','transport','supply'].map(type=>[wodProductionLabel(type),num(r.byType[type]),type]),
                    ['Field personnel',num(r.manpower)],['Average strength',r.readiness.toFixed(1)+'%'],
                    ['Out of supply',num(r.cut)]
                ]);
                const specialists=group('EQUIPMENT & SPECIALISTS',[
                    [wodMotorizedEquipment().label+' in service',num(r.motorizedEquipment)],
                    ['Personnel in '+wodSpecialistLabel('motorized'),num(r.motorizedPersonnel)],
                    ['Personnel in '+wodSpecialistLabel('mountaineer'),num(r.mountaineerPersonnel)],
                    [wodMotorizedEquipment().label+' lost',r.fog?'Unknown':num(m['own'+wodMotorizedEquipment().kind+'Losses'])],
                    [wodMotorizedEquipment().label+' destroyed',r.fog?'Unknown':num(m['enemy'+wodMotorizedEquipment().kind+'Kills'])],
                    [wodSpecialistLabel('motorized')+' personnel lost',r.fog?'Unknown':num(m.ownMotorizedLosses)],
                    [wodSpecialistLabel('motorized')+' personnel killed',r.fog?'Unknown':num(m.enemyMotorizedKills)],
                    [wodSpecialistLabel('mountaineer')+' lost',r.fog?'Unknown':num(m.ownMountaineerLosses)],
                    [wodSpecialistLabel('mountaineer')+' killed',r.fog?'Unknown':num(m.enemyMountaineerKills)]
                ]);
                const economy=group('ECONOMY & RESERVES',[
                    ['Treasury',money(r.money)],['Net income',r.fog?'Unknown':formatDollarRate(r.net)],['Manpower reserve',num(r.pool)],
                    ['Bricks',r.fog?'Unknown':num(Math.floor(wodPlayerLumber(r.owner)))],
                    ['Production orders',r.fog?'Unknown':num(r.jobs.length)],['Waiting in town lines',r.fog?'Unknown':num((gameData.trainQueue||[]).filter(o=>o.owner===r.owner).length)]
                ]);
                const combat=group('COMBAT RECORD',[
                    ['Personnel killed',num(r.kills)],['Personnel lost',num(r.casualties)],
                    ['Units destroyed',r.fog?'Unknown':num(m.unitsDestroyed)],['Units lost',r.fog?'Unknown':num(m.unitsLost)],
                    ['Armor lost',num(r.tankLosses)],['Vessels lost',num(r.shipLosses)]
                ]);
                const attrition=group('ATTRITION LOSSES',[
                    [wodMotorizedEquipment().label+' lost',r.fog?'Unknown':num(m['attrition'+wodMotorizedEquipment().label+'Lost'])],
                    [wodSpecialistLabel('mountaineer')+' lost',r.fog?'Unknown':num(m.attritionMountaineerPersonnelLost)],
                    ['Personnel lost',r.fog?'Unknown':num(m.attritionPersonnelLost)],['Armor lost',r.fog?'Unknown':num(m.attritionArmorLost)],
                    ['Units lost',r.fog?'Unknown':num(m.attritionUnitsLost)],['Vessels lost',r.fog?'Unknown':num(m.attritionVesselsLost)],
                    ['Attrition damage',r.fog?'Unknown':num(m.attritionDamage,1)]
                ]);
                const final=complete?group('BATTLE TOTALS',[
                    ['Damage dealt',num(m.damageDealt,1)],['Combat damage received',num(m.combatDamageTaken,1)],
                    ['Money spent',money(m.moneySpent)],['Personnel restored',num(m.personnelRestored)]
                ]):'';
                return `<article class="battle-faction${owner===local?' battle-faction--local':''}" data-stats-owner="${owner}" style="--side:${color}">
                    <header><i></i><h3>${wodBattleOwnerLabel(owner)}</h3><span>${owner===local?'Your faction':wodAreAllies(owner,local)?'Your teammate':r.fog?'Spotted forces':'Faction totals'}</span></header>
                    <div class="battle-land"><strong data-land-tiles="${owner}">${num(r.land)}</strong><span>land tiles <b>${r.share.toFixed(1)}%</b></span></div>
                    <div class="battle-share" role="img" aria-label="${r.share.toFixed(1)} percent of land"><i style="width:${r.share}%"></i></div>
                    <div class="battle-faction-groups">${holdings+buildings+army+convoyGroup+economy+specialists+combat+attrition+final}</div>
                    ${r.fog?'<p class="battle-note">Only what you have spotted is shown. Enemy reserves, production and losses stay hidden. Land totals are public.</p>':''}
                </article>`;
            }).join('')}</div>`;
}
const WOD_UNIT_TYPE_KEYS=['light','motorized','mountaineer','marine','heavy','ship','transport','supply'];
const WOD_STATS_GROUPS_NONE='No groups yet. Select units and press Shift and a number to save them as a group.';
const WOD_STATS_ORDERS_NONE='No orders right now.';
/** Where an order is: its town's name, or the dock's town. */
function wodStatsOrderPlace(job) {
    if(job.cq==null)return job.mode&&wodIsSiteMode(job.mode)?wodSiteDef(Object.keys(WOD_SITE_DEFS).find(k=>WOD_SITE_DEFS[k].mode===job.mode)).deposit:'';
    const town=gameData.cities.find(c=>c.q===job.cq&&c.r===job.cr);if(town)return town.name||'';
    const dock=(gameData.docks||[]).find(d=>d.q===job.cq&&d.r===job.cr);if(!dock)return '';
    const near=gameData.cities.filter(c=>c.owner===dock.owner).sort((a,b)=>wodCellDist(a,dock)-wodCellDist(b,dock))[0];
    return near?wodProductionLabel('dock')+' · '+near.name:wodProductionLabel('dock');
}
function wodStatsPlaceName(place) {
    if(!place)return '';
    if(!place.isDock)return place.name||'';
    const near=gameData.cities.filter(c=>c.owner===place.owner).sort((a,b)=>wodCellDist(a,place)-wodCellDist(b,place))[0];
    return near?wodProductionLabel('dock')+' · '+near.name:wodProductionLabel('dock');
}
/** Everything one side has ordered: what is being made now, what waits in a town's line and what a town keeps training. */
function wodStatsOrderTiles(owner) {
    const stat=wodStatTiles,out=[];
    for(const j of (gameData.constructionJobs||[]).filter(j=>j.owner===owner))
        out.push(stat(wodProductionLabel(j.mode),j.unpaid?'Waits for money':Math.max(0,Math.ceil(j.remaining))+'s',j.rosterId?'Reserve reinforcement':wodStatsOrderPlace(j)));
    for(const o of (gameData.trainQueue||[]).filter(o=>o.owner===owner))out.push(stat(wodProductionLabel(o.mode),'Waiting',wodStatsPlaceName(wodRepeatPlace(o.key))));
    for(const r of (gameData.repeatTrain||[]).filter(r=>r.owner===owner))out.push(stat(wodProductionLabel(r.mode),'Keep training',wodStatsPlaceName(wodRepeatPlace(r.key))));
    return out.join('')||'<p class="battle-note">'+WOD_STATS_ORDERS_NONE+'</p>';
}
function wodRefreshBattleStats() {
    const root=UI.statsMenu;if(!root||root.classList.contains('hidden'))return;
    const r=wodFactionBattleStats(wodLocalPlayerOwner()),m=r.metrics,stat=wodStatTiles,num=wodStatNumber,money=wodStatMoney,tm=wodTradeLastMinute(r.owner),f=wodActivePeriodFlavor();
    const bricks=Math.floor(wodPlayerLumber(r.owner)),brickRate=wodFormatLumberRate(wodOwnerCommandLumber(r.owner)),docks=wodOwnerDocks(r.owner).length;
    const sites=gameData.resourceSites||[],idle=sites.filter(s=>wodSiteTileOwner(s)===r.owner&&!(s.built===r.owner&&wodSiteActive(s))).length;
    const hospitals=(gameData.hospitals||[]).filter(h=>h.owner===r.owner).length,links=(gameData.tradeLinks||[]).filter(l=>l.owner===r.owner).length;
    document.getElementById('wodStatsIdentity').innerHTML=`<strong style="--side:${wodFactionColor(r.owner)||'#94a3b8'}"><i></i>${wodBattleOwnerLabel(r.owner)} · Your faction</strong><span>${wodPeriodLabel(wodGetMatchPeriod())} · ${formatGameDurationForSummary(wodBattleLedger().seconds)}</span>`;
    document.getElementById('wodStatsOverview').innerHTML=stat('Land controlled',num(r.land),r.share.toFixed(1)+'% of all land')+stat('Field units',r.units.length,num(r.manpower)+' personnel')+stat('Towns',r.cities.length,docks+' docks · '+r.forts.length+' forts')+stat('Net income',formatDollarRate(r.net),num(bricks)+' bricks · '+brickRate);
    const jobs=r.jobs.filter(j=>WOD_UNIT_TYPE_KEYS.includes(j.mode)),road=gameData.entities.filter(e=>e.type==='convoy'&&e.hp>0&&e.owner===r.owner);
    document.getElementById('wodStatsEconomyDetail').innerHTML=
        wodStatSection('Money',stat('Treasury',money(r.money))+stat('Total income',formatDollarRate(r.income))+stat('Town income',formatDollarRate(r.cities.reduce((n,c)=>n+getCityIncome(c),0)))+stat('Land income',formatDollarRate(getOwnerLandIncome(r.owner)))+stat('Army upkeep',formatDollarRate(-r.upkeep))+stat('Net cash flow',formatDollarRate(r.net))+stat('Money by convoy in the last minute','$'+num(tm.money))+stat('Gross revenue earned',money(Math.max(0,gameData._sessionIncomeAcc?.byOwner?.[r.owner]||0)))+stat('Money spent',money(m.moneySpent))+stat('Replacement loss value',money(getOwnerCasualtyReplacementCost(r.owner))))+
        wodStatSection('Manpower',stat('Manpower reserve',num(r.pool))+stat('Manpower growth',formatManpowerRate(r.mpGrowth))+stat('Manpower by convoy in the last minute',num(tm.manpower))+stat('Recruitment manpower',num(m.manpowerCommitted)))+
        wodStatSection('Bricks',stat('Bricks in stock',num(bricks))+stat('Brick income',brickRate)+stat('Bricks by convoy in the last minute',num(tm.lumber))+stat('Bricks spent',num(m.lumberSpent||0)))+
        wodStatSection('Infrastructure',stat('Factories',r.cities.filter(c=>c.hasFactory).length)+stat('Granaries',r.cities.filter(c=>c.hasFarm).length)+stat('Admiralties',r.cities.filter(c=>c.hasHarbor).length)+stat('Docks',docks)+stat('Hospitals',hospitals)+stat('Forts',r.forts.length)+stat('Bridges',(gameData.bridges||[]).filter(b=>b.owner===r.owner).length)+stat('Mines',wodOwnerSiteCount(r.owner,'mine'))+stat('Brickworks',wodOwnerSiteCount(r.owner,'lumbercamp'))+stat('Salt works',wodOwnerSiteCount(r.owner,'farmstead'))+stat('Deposits not worked yet',idle)+stat('Towns under siege',r.cities.filter(isCitySiegeBlockedForProduction).length))+
        wodStatSection('Orders',stat('Units training',jobs.length)+stat('Structures building',r.jobs.filter(j=>!j.unpaid).length-jobs.length)+stat('Buildings waiting for money',r.jobs.filter(j=>j.unpaid).length)+stat('Waiting in town lines',(gameData.trainQueue||[]).filter(o=>o.owner===r.owner).length)+stat('Towns that keep training',(gameData.repeatTrain||[]).filter(o=>o.owner===r.owner).length)+wodStatsOrderTiles(r.owner))+
        wodStatSection('Construction completed',[['factoriesBuilt','Factories'],['farmsBuilt','Granaries'],['admiraltiesBuilt','Admiralties'],['harborsBuilt','Docks'],['fortsBuilt','Forts'],['hospitalsBuilt','Hospitals'],['bridgesBuilt','Bridges'],['minesBuilt','Mines'],['lumberCampsBuilt','Brickworks'],['farmsteadsBuilt','Salt works']].map(([k,label])=>stat(label,num(m[k]||0))).join(''))+
        wodStatSection('Convoys and trade',stat('Trade links',links)+stat('Convoys delivered',num(m.convoysDelivered||0))+stat('Money delivered','$'+num(m.convoyMoney||0))+stat('Bricks delivered',num(m.convoyLumber||0))+stat('Manpower delivered',num(m.convoyManpower||0))+stat('On the road',road.length,num(road.filter(u=>wodConvoyCargo(u)==='money').length)+' money · '+num(road.filter(u=>wodConvoyCargo(u)==='lumber').length)+' bricks · '+num(road.filter(u=>wodConvoyCargo(u)==='manpower').length)+' manpower')+stat('Enemy convoys captured',num(m.convoysCaptured||0))+stat('Convoys lost to the enemy',num(m.convoysLost||0)));
    const built=WOD_UNIT_TYPE_KEYS.map(t=>stat(wodProductionLabel(t),num(m['unitsBuilt'+t[0].toUpperCase()+t.slice(1)]))).join('');
    const field=r.units.filter(u=>!(u.hp<=0));
    const ranks=WOD_UNIT_RANKS.map((rank,i)=>stat(rank.name,field.filter(u=>wodUnitRankLevel(u)===i).length,rank.bonus||'No bonus')).join('');
    const alive=new Map(gameData.entities.filter(u=>u.hp>0&&u.owner===r.owner).map(u=>[u.uid,u]));
    const groups=Object.keys(gameData.controlGroups||{}).sort((a,b)=>a-b).map(k=>[k,(gameData.controlGroups[k]||[]).map(id=>alive.get(id)).filter(Boolean)]).filter(([,us])=>us.length);
    document.getElementById('wodStatsForcesDetail').innerHTML=
        wodStatSection('Personnel and equipment',stat('Manpower reserve',num(r.pool))+stat('Manpower income',formatManpowerRate(r.mpGrowth))+stat('Field personnel',num(r.manpower))+stat((f.heavyCount||'Tanks')+' in service',num(r.tanks))+stat(wodMotorizedEquipment().label+' in service',num(r.motorizedEquipment))+stat('Personnel in '+wodSpecialistLabel('motorized'),num(r.motorizedPersonnel))+stat('Personnel in '+wodSpecialistLabel('mountaineer'),num(r.mountaineerPersonnel)))+
        wodStatSection('Army composition',WOD_UNIT_TYPE_KEYS.map(t=>stat(wodProductionLabel(t),r.byType[t])).join('')+stat('Convoys',gameData.entities.filter(u=>u.owner===r.owner&&u.type==='convoy'&&u.hp>0).length))+
        wodStatSection('Ranks',ranks,'Units gain experience in battle. Each rank past Regular adds damage.')+
        wodStatSection('Unit groups',groups.length?groups.map(([k,us])=>stat('Group '+k,us.length,wodCityOrderListText(us.map(u=>u.type)))).join(''):'<p class="battle-note">'+WOD_STATS_GROUPS_NONE+'</p>')+
        wodStatSection('Readiness & supply',stat('Average strength',r.readiness.toFixed(1)+'%')+stat('In combat',r.fighting)+stat('Marching',r.moving)+stat('Recovering',r.healing)+stat('Out of supply',r.cut)+stat('Embarked troops',r.embarked)+stat('Transport passengers',r.cargo)+stat('Personnel restored',num(m.personnelRestored)))+
        wodStatSection('Units mobilized this battle',built,'Starting armies and units placed in the map editor are not counted.');
    document.getElementById('wodStatsCombatDetail').innerHTML=
        '<div class="report-two-sections">'+wodStatSection('Your losses',stat(f.hudInfantryLost||'Personnel lost',num(r.casualties))+stat(f.hudHeavyLost||'Armor lost',num(r.tankLosses))+stat(f.hudShipsLost||'Vessels lost',num(r.shipLosses))+stat('Units lost',num(m.unitsLost)))+
        wodStatSection('Enemy casualties',stat(f.hudInfantryKills||'Personnel',num(r.kills))+stat(f.hudHeavyKills||'Armor destroyed',num(r.tankKills))+stat(f.hudShipsKills||'Vessels sunk',num(r.shipKills))+stat('Units destroyed',num(m.unitsDestroyed)))+'</div>'+
        wodStatSection('Combat record',stat('Damage dealt',num(m.damageDealt,1))+stat('Combat damage received',num(m.combatDamageTaken,1))+stat('Other damage received',num(m.otherDamageTaken,1))+stat('Towns captured',num(m.citiesCaptured))+stat('Enemy convoys captured',num(m.convoysCaptured||0)))+
        wodStatSection('Specialist & equipment losses',stat(wodMotorizedEquipment().label+' lost',num(m['own'+wodMotorizedEquipment().kind+'Losses']))+stat('Enemy '+wodMotorizedEquipment().label.toLowerCase()+' destroyed',num(m['enemy'+wodMotorizedEquipment().kind+'Kills']))+stat(wodSpecialistLabel('motorized')+' personnel lost',num(m.ownMotorizedLosses))+stat(wodSpecialistLabel('motorized')+' personnel killed',num(m.enemyMotorizedKills))+stat(wodSpecialistLabel('mountaineer')+' lost',num(m.ownMountaineerLosses))+stat(wodSpecialistLabel('mountaineer')+' killed',num(m.enemyMountaineerKills)))+
        wodStatSection('Attrition losses',stat(wodMotorizedEquipment().label+' lost',num(m['attrition'+wodMotorizedEquipment().label+'Lost']))+stat(wodSpecialistLabel('mountaineer')+' lost',num(m.attritionMountaineerPersonnelLost))+stat('Personnel lost',num(m.attritionPersonnelLost))+stat('Armor lost',num(m.attritionArmorLost))+stat('Units lost',num(m.attritionUnitsLost))+stat('Vessels lost',num(m.attritionVesselsLost))+stat('Attrition damage',num(m.attritionDamage,1))+stat('Land supply damage',num(m.supplyAttritionDamage,1))+stat('Water attrition damage',num(m.waterAttritionDamage,1))+stat('Unpaid upkeep damage',num(m.unpaidAttritionDamage,1)))+
        wodStatSection('Territory movement',stat('Land tiles gained',num(m.landGained))+stat('Land tiles lost',num(m.landLost))+stat('Current land',num(r.land))+stat('Land share',r.share.toFixed(1)+'%'));
    document.getElementById('playerSummaryBody').innerHTML=wodRenderFactionStats();
    const opp=document.getElementById('wodStatsOpponents');if(opp)opp.innerHTML=wodAiOpponentsHtml();
}
function updatePlayerSummary() {wodRefreshBattleStats();}
// The difficulty the computer opponents play at. (Their commanders are drawn at random and kept secret.)
function wodAiOpponentsHtml() {
    const ai=new Set();
    for(const c of gameData.cities)if(c.owner>0&&!wodMpIsHumanOwner(c.owner)&&c.owner!==wodLocalPlayerOwner())ai.add(c.owner);
    for(const u of gameData.entities)if(u.owner>0&&u.hp>0&&!wodMpIsHumanOwner(u.owner)&&u.owner!==wodLocalPlayerOwner())ai.add(u.owner);
    if(!ai.size)return '';
    const diff=WOD_AI_DIFFICULTIES[gameData.aiDifficulty]||WOD_AI_DIFFICULTIES.normal;
    return '<section class="battle-section report-opponents"><h3>Computer opponents</h3><p class="report-opp-difficulty">Difficulty: <strong>'+diff.label+'</strong> · '+wodEscapeHtml(diff.line)+'</p></section>';
}
let _infoCardDomCache = null;
let _infoCardUiThrottle = { s: null, t: 0 };
let _infoCardPageIndex = 0;
const _infoCardPageLabels = ['Overview', 'Service record', 'Terrain effects'];
function getInfoCardDom() {
    if(_infoCardDomCache) return _infoCardDomCache;
    let effects = document.getElementById('infoEffects');
    wodBindEffectTooltipDelegation(effects);
    return _infoCardDomCache = {
        card: document.getElementById('infoCard'),
        pages: document.getElementById('infoCardPages'),
        emblem: document.getElementById('infoEmblem'),
        veteranBadge: document.getElementById('infoVeteranBadge'),
        effects: effects,
        morale: document.getElementById('infoMorale'),
        name: document.getElementById('infoName'),
        type: document.getElementById('infoType'),
        hp: document.getElementById('infoHP'),
        action: document.getElementById('infoAction'),
        statusDot: document.getElementById('infoStatusDot'),
        kpiPersonnel: document.getElementById('infoKpiPersonnel'),
        kpiCondition: document.getElementById('infoKpiCondition'),
        kpiTerrain: document.getElementById('infoKpiTerrain'),
        kpiTerrainBtn: document.getElementById('infoKpiTerrainBtn'),
        kpiRow: document.getElementById('infoKpiRow'),
        tanks: document.getElementById('infoStatTanks'),
        rename: document.getElementById('infoRename'),
        pager: document.getElementById('infoCardPager'),
        pagePrev: document.getElementById('infoCardPagePrev'),
        pageNext: document.getElementById('infoCardPageNext'),
        pageLabel: document.getElementById('infoCardPageLabel'),
        page0: document.getElementById('infoCardPage0'),
        page1: document.getElementById('infoCardPage1'),
        page2: document.getElementById('infoCardPage2'),
        recordName: document.getElementById('infoRecordName'),
        recordKills: document.getElementById('infoRecordKills'),
        recordLosses: document.getElementById('infoRecordLosses'),
        recordTankKills: document.getElementById('infoRecordTankKills'),
        recordTankLosses: document.getElementById('infoRecordTankLosses'),
        recordTankKillsRow: document.getElementById('infoRecordTankKillsRow'),
        recordTankLossesRow: document.getElementById('infoRecordTankLossesRow'),
        recordXp: document.getElementById('infoRecordXp'),
        recordRank: document.getElementById('infoRecordRank')
    };
}
function wodSyncInfoCardKpis(sel, actionText) {
    let els = getInfoCardDom();
    if(!els.kpiPersonnel) return;
    if(!sel) {
        els.kpiPersonnel.innerText = '—';
        els.kpiCondition.innerText = '—';
        els.kpiTerrain.innerText = '—';
        if(els.statusDot) els.statusDot.className = 'info-status-dot';
        return;
    }
    if(sel.id) {
        let mpBd = typeof getCityManpowerBreakdown === 'function' ? getCityManpowerBreakdown(sel) : null;
        els.kpiPersonnel.innerText = mpBd ? ('+' + mpBd.total + '/s') : '—';
        els.kpiCondition.innerText = sel.owner === 0 ? 'Neutral' : 'Held';
        els.kpiTerrain.innerText = 'Urban';
    } else if(sel.type === 'convoy') {
        els.kpiPersonnel.innerText = '—';
        els.kpiCondition.innerText = '100%';
        let hex = getNearestHexToPoint(sel.x, sel.y);
        els.kpiTerrain.innerText = hex ? terrainLabel(hex.type) : '—';
    } else {
        let maxMp = sel.maxManpower || sel.maxHp || 1000;
        let mp = sel.manpower !== undefined ? sel.manpower : maxMp;
        els.kpiPersonnel.innerText = formatPeople(mp);
        let maxHp = Math.max(1, sel.maxHp || 100);
        let cond = Math.max(0, Math.min(100, Math.round((sel.hp / maxHp) * 100)));
        els.kpiCondition.innerText = cond + '%';
        let hex = getNearestHexToPoint(sel.x, sel.y);
        els.kpiTerrain.innerText = hex ? terrainLabel(hex.type) : '—';
    }
    if(els.statusDot) {
        let t = (actionText || '').toLowerCase();
        let cls = 'info-status-dot';
        if(t.indexOf('rout') >= 0 || t.indexOf('enemy') >= 0) cls += ' is-danger';
        else if(t.indexOf('fight') >= 0) cls += ' is-warn';
        else if(t.indexOf('mov') >= 0) cls += ' is-busy';
        els.statusDot.className = cls;
    }
}
function wodResetInfoCardPage() {
    _infoCardPageIndex = 0;
    wodApplyInfoCardPage();
}
function wodApplyInfoCardPage() {
    let els = getInfoCardDom();
    let singleUnit = gameData.selection.length === 1 && gameData.selection[0] && !gameData.selection[0].id && gameData.selection[0].type !== 'convoy';
    if(!singleUnit && _infoCardPageIndex === 1) _infoCardPageIndex = 0;
    if(els.card) els.card.classList.toggle('info-card--paged', _infoCardPageIndex > 0 || !!singleUnit);
    if(els.pager) els.pager.hidden = true;
    if(els.page0) {
        els.page0.classList.toggle('info-card-page--active', _infoCardPageIndex === 0);
        els.page0.hidden = _infoCardPageIndex !== 0;
    }
    if(els.page1) {
        els.page1.classList.toggle('info-card-page--active', _infoCardPageIndex === 1);
        els.page1.hidden = _infoCardPageIndex !== 1;
    }
    if(els.page2) {
        els.page2.classList.toggle('info-card-page--active', _infoCardPageIndex === 2);
        els.page2.hidden = _infoCardPageIndex !== 2;
    }
    if(els.pageLabel) els.pageLabel.textContent = _infoCardPageLabels[_infoCardPageIndex] || 'Overview';
    if(els.pagePrev) els.pagePrev.disabled = _infoCardPageIndex <= 0;
    if(els.pageNext) els.pageNext.disabled = _infoCardPageIndex >= 2;
    document.querySelectorAll('#infoCard .info-order-btn[data-mo="stats"]').forEach(btn => {
        btn.classList.toggle('active', _infoCardPageIndex === 1);
    });
    if(els.kpiTerrainBtn) els.kpiTerrainBtn.classList.toggle('active', _infoCardPageIndex === 2);
}
function wodStepInfoCardPage(delta) {
    let singleUnit = gameData.selection.length === 1 && gameData.selection[0] && !gameData.selection[0].id && gameData.selection[0].type !== 'convoy';
    if(!singleUnit && _infoCardPageIndex !== 2) return;
    _infoCardPageIndex = Math.max(0, Math.min(2, _infoCardPageIndex + delta));
    if(_infoCardPageIndex === 1 && !singleUnit) _infoCardPageIndex = delta > 0 ? 2 : 0;
    wodApplyInfoCardPage();
}
function wodUnitCombatStatsMarkup(unit,preview=false) {
    const command=wodGeneralStatMultiplier(unit),morale=unit.morale??WOD_MORALE_MAX;
    const combat=unit._combatEngaged&&!unit.moraleBroken?(unit.retreating?.75:1/3):1;
    const speed=wodUnitBaseSpeed(unit)/WOD_UNIT_BASE_SPEED*getUnitSpeedMultiplier(unit)*wodFortEnemyMovementSlowdownMultiplier(unit)*combat;
    const values=[['Attack',(unit.damage*command*wodUnitRankDamageMult(unit)*(preview?1:.18+.82*Math.min(1,morale/WOD_MORALE_MAX))).toFixed(1)],
        ['Effective HP',(unit.maxHp*command).toFixed(0)],['Weapon range',(unit.range||0).toFixed(1)],['Speed',speed.toFixed(2)+'×'],
        ['Morale',Math.round(morale)+' / '+Math.round(WOD_MORALE_MAX*command)],['Attack interval',(unit.attackCooldown*WOD_ATTACK_INTERVAL_MULT/command).toFixed(1)+'s']];
    let html=values.map(([label,value])=>'<div class="info-record-item"><span>'+label+'</span><strong>'+value+'</strong></div>').join('');
    if(!preview&&unit.preferredTargetUid){const e=gameData.entities.find(e=>e.uid===unit.preferredTargetUid&&e.hp>0),visible=e&&wodOwnerCanSee(unit.owner,e);
        const label=visible?wodProductionLabel(e.type):'Outside vision';html+='<div class="info-record-item info-record-item--wide info-record-item--target"><span>Attack target</span><strong>'+wodEscapeEffectInner(label)+'</strong>'+(unit.owner===wodLocalPlayerOwner()?'<button type="button" class="info-record-clear" onclick="wodIssuePreferredTarget(null)" aria-label="Clear preferred target">Clear target</button>':'')+'</div>';
    }
    return html;
}
function wodSyncUnitCombatStats(unit) {
    for(const id of ['infoCombatStats','infoRecordCombatStats']){const el=document.getElementById(id);if(!el)continue;
        el.hidden=!unit||!!unit.id||unit.type==='convoy';if(el.hidden)continue;const html=wodUnitCombatStatsMarkup(unit);if(el._wodHtml!==html){el._wodHtml=html;el.innerHTML=html;}
    }
}
function wodOpenInfoStatsPage() {
    if(gameData.selection.length !== 1) return;
    let singleUnit = gameData.selection.length === 1 && gameData.selection[0] && !gameData.selection[0].id && gameData.selection[0].type !== 'convoy';
    if(!singleUnit) return;
    _infoCardPageIndex = 1;
    wodApplyInfoCardPage();
}
function wodOpenInfoTerrainPage() {
    if(gameState !== 'PLAYING') return;
    wodSyncUnitTerrainPage(gameData.selection[0]);
    _infoCardPageIndex = 2;
    wodApplyInfoCardPage();
}
function wodSyncUnitTerrainPage(unit) {
    const root=document.getElementById('infoTerrainEffectsMount');if(!root)return;
    if(!unit||unit.id){root._html=null;root.innerHTML='<p>Select one unit to see its terrain effects.</p>';return;}
    const naval=wodIsNavalUnit(unit),marine=unit.type==='marine';
    const probe={...unit,x:1e9,y:1e9,morale:100,moraleBroken:false,veteran:false,xp:0};
    const pct=n=>Math.round(n*100)+'%';
    const rows=['grass','sand','forest','hill','swamp','urban','mountain','bridge','water'].map(type=>{
        const water=type==='water',blocked=naval?!water:type==='mountain'&&!wodCanClimb(unit);
        const u={...probe,inWater:water&&!marine&&!naval,amphibInWater:water&&marine};
        const h={type},attack=getTerrainAttackModifier(u,h),damage=getTerrainDefenseModifier(u,h);
        const note=blocked?'Cannot enter':water?(naval?'Heals within 2 tiles of a town or in hospital range · No water attrition':marine?'No water attrition · Cannot heal afloat':'10s grace, then −3.5% max HP/s · Cannot heal · Supply ships do not protect swimmers'):type==='bridge'?'Completed bridges count as land':'Supply from a connected friendly town or nearby supply ship';
        return '<div class="info-terrain-entry" style="border-bottom:1px solid #60778755;padding:9px 0"><strong>'+wodEscapeEffectInner(terrainLabel(type))+'</strong><div style="display:flex;flex-wrap:wrap;gap:6px 12px;margin:5px 0;color:#d9e5ec">'+(blocked?'Movement blocked':'<span>Attack '+pct(attack)+'</span><span>Damage taken '+pct(damage)+'</span><span>Speed '+(pct(getUnitSpeedMultiplier({...u,inWater:water&&!naval,amphibInWater:water&&marine},h)))+'</span>')+'</div><small style="color:#a9c1cc">'+note+'</small></div>';
    }).join('');
    const html='<p><strong>'+wodEscapeEffectInner(wodProductionLabel(unit.type))+'</strong> · This unit’s terrain modifiers. 100% is normal; lower damage taken means better cover.</p><h4>Current effects</h4><div class="info-terrain-active-effects effect-list"></div><h4>Terrain by tile</h4>'+rows;
    if(root._html!==html){wodHideEffectTooltip();root.innerHTML=html;root._html=html;wodBindEffectTooltipDelegation(root);}
    wodSetInfoEffectsHtml({effects:root.querySelector('.info-terrain-active-effects')},getUnitEffects(unit).map(wodFmtInfoEffectMarkup).join(''));
    const note=document.querySelector('.info-terrain-page-note');if(note)note.textContent='Terrain, movement, supply and active effects for this unit.';
}
function wodOpenInfoOverviewPage() {
    _infoCardPageIndex = 0;
    wodApplyInfoCardPage();
}
function wodSyncInfoCardServiceRecord(sel) {
    let els = getInfoCardDom();
    if(!els.recordKills) return;
    let kills = Math.round(sel.kills || 0);
    let losses = Math.round(sel.losses || 0);
    let xp = Math.round(sel.xp || 0);
    els.recordKills.textContent = formatFullCount(kills);
    els.recordLosses.textContent = formatFullCount(losses);
    els.recordXp.textContent = formatFullCount(xp) + (xp<100?' / 100':'')+' XP';
    const rank = WOD_UNIT_RANKS[wodUnitRankLevel(sel)];
    wodSetTextParts(els.recordRank, rank.name, ...(rank.bonus ? [' · ', rank.bonus] : []));
    let showTankKills = sel.type !== 'convoy';
    let showTankLosses = sel.type === 'heavy';
    if(els.recordTankKillsRow) {
        els.recordTankKillsRow.hidden = !showTankKills;
        els.recordTankKillsRow.style.display = showTankKills ? '' : 'none';
        els.recordTankKillsRow.classList.toggle('info-record-item--wide', showTankKills && !showTankLosses);
    }
    if(els.recordTankLossesRow) {
        els.recordTankLossesRow.hidden = !showTankLosses;
        els.recordTankLossesRow.style.display = showTankLosses ? '' : 'none';
    }
    if(showTankKills && els.recordTankKills)
        els.recordTankKills.textContent = formatFullCount(Math.round(sel.tankKills || 0));
    else if(els.recordTankKills) els.recordTankKills.textContent = '0';
    if(showTankLosses && els.recordTankLosses)
        els.recordTankLosses.textContent = formatFullCount(Math.round(sel.tankLosses || 0));
    else if(els.recordTankLosses) els.recordTankLosses.textContent = '0';
    document.getElementById('infoRecordAttritionPersonnel').textContent=formatFullCount(Math.round(sel.attritionLosses||0));
    document.getElementById('infoRecordAttritionArmor').textContent=formatFullCount(Math.round(sel.attritionTankLosses||0));
}
function wodEnsureFxTipEl() {
    let el = document.getElementById('wodFxTip');
    if(el) return el;
    el = document.createElement('div');
    el.id = 'wodFxTip';
    el.setAttribute('role', 'tooltip');
    el.hidden = true;
    document.body.appendChild(el);
    return el;
}
function wodHideEffectTooltip() {
    const tip=document.getElementById('wodFxTip');if(tip){tip.hidden=true;tip._effectAnchor=null;}
}
function wodRefreshEffectTooltipOnScroll() {
    const tip=document.getElementById('wodFxTip'),anchor=tip?._effectAnchor;
    if(anchor?.isConnected&&(anchor.matches(':hover')||anchor===document.activeElement)){
        const box=anchor.getBoundingClientRect();if(box.bottom>0&&box.top<window.innerHeight){wodPositionFxTip(box,tip);return;}
    }
    wodHideEffectTooltip();
}
function wodBindEffectTooltipDelegation(root) {
    if(!root || root._wodFxTipBound) return;
    root._wodFxTipBound = true;
    root.addEventListener('mouseover', (e) => {
        let pill = e.target.closest('.effect-pill--has-tip');
        if(!pill || !root.contains(pill)) return;
        let tip = pill.querySelector('.effect-pill-tip');
        if(!tip) return;
        let floater = wodEnsureFxTipEl();
        floater._effectAnchor=pill;
        floater.classList.remove('wod-hud-tip-panel');
        floater.textContent = tip.textContent;
        wodPositionFxTip(pill.getBoundingClientRect(), floater);
    });
    root.addEventListener('mouseout', (e) => {
        let pill = e.target.closest('.effect-pill--has-tip');
        if(!pill || !root.contains(pill)) return;
        let rel = e.relatedTarget;
        if(rel && pill.contains(rel)) return;
        wodHideEffectTooltip();
    });
    root.addEventListener('scroll',wodRefreshEffectTooltipOnScroll,{passive:true});
    root.addEventListener('pointerleave',wodHideEffectTooltip);
    if(!wodBindEffectTooltipDelegation._global){
        wodBindEffectTooltipDelegation._global=true;
        document.addEventListener('pointermove',e=>{const tip=document.getElementById('wodFxTip'),anchor=tip?._effectAnchor;if(anchor&&(!anchor.isConnected||!anchor.contains(e.target)))wodHideEffectTooltip();},{passive:true});
        window.addEventListener('blur',wodHideEffectTooltip);window.addEventListener('resize',wodHideEffectTooltip);
        document.addEventListener('scroll',wodRefreshEffectTooltipOnScroll,{capture:true,passive:true});
    }
}
function wodEscapeEffectInner(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function wodFmtInfoEffectMarkup(effect) {
    let cls = 'effect-pill';
    if(effect.block) cls += ' effect-pill--block';
    if(effect.warn) cls += ' effect-pill--warn';
    if(effect.terrain) cls += ' effect-pill--terrain';
    let tipText = effect.detail || effect.stats || effect.label || '';
    if(tipText) cls += ' effect-pill--has-tip';
    let inner;
    if(effect.render === 'terrainCombat' && effect.atkPct != null && effect.defPct != null) {
        inner = '<span class="effect-pill-label">' + wodEscapeEffectInner(effect.label) + '</span><span class="effect-pill-stat effect-pill-stat-chart">' + wodChartCombatStatMarkup(effect.atkPct | 0, effect.defPct | 0) + '</span>';
    } else if(effect.render === 'fortDmg' && effect.fortDmgPct != null) {
        inner = '<span class="effect-pill-label">' + wodEscapeEffectInner(effect.label) + '</span><span class="effect-pill-stat effect-pill-stat-chart"><span class="wod-help-terrain-matrix-def">Dmg taken ' + (effect.fortDmgPct | 0) + '%</span></span>';
    } else if(effect.stats) {
        inner = '<span class="effect-pill-label">' + wodEscapeEffectInner(effect.label) + '</span><span class="effect-pill-stat">' + wodEscapeEffectInner(effect.stats) + '</span>';
    } else {
        inner = wodEscapeEffectInner(effect.label);
    }
    let tipHtml = tipText
        ? '<span class="effect-pill-tip" role="tooltip">' + wodEscapeEffectInner(tipText) + '</span>'
        : '';
    return '<span class="' + cls + '" data-effect-key="'+encodeURIComponent(effect.label||'')+'" tabindex="0">' + inner + tipHtml + '</span>';
}
function wodSetInfoEffectsHtml(els, html) {
    if(!els || !els.effects) return;
    let next = html || '';
    // (compared with the markup last set, not the live HTML: a translated page's text differs from the English markup)
    if(els.effects._wodHtml === next) return;
    els.effects._wodHtml = next;
    let pages = els.pages || document.getElementById('infoCardPages');
    let list = els.effects;
    let pageScroll = pages ? pages.scrollTop : 0;
    let listScroll = list.scrollTop || 0;
    // Keep hovered/focused pills alive as countdowns and stats update.
    const template=document.createElement('template');template.innerHTML=next;
    const old=new Map([...list.children].filter(n=>n.dataset.effectKey).map(n=>[n.dataset.effectKey,n])),keep=[];
    for(const fresh of template.content.children){
        const node=old.get(fresh.dataset.effectKey)||fresh;
        const freshHtml=fresh.innerHTML;
        if(node!==fresh){node.className=fresh.className;if(node._wodHtml!==freshHtml)node.innerHTML=freshHtml;}
        node._wodHtml=freshHtml;
        keep.push(node);
    }
    for(let i=0;i<keep.length;i++)if(list.children[i]!==keep[i])list.insertBefore(keep[i],list.children[i]||null);
    for(const node of [...list.children])if(!keep.includes(node))node.remove();
    const tip=document.getElementById('wodFxTip'),anchor=tip?._effectAnchor;
    if(anchor&&!anchor.isConnected)wodHideEffectTooltip();
    else if(anchor&&list.contains(anchor)){tip.textContent=anchor.querySelector('.effect-pill-tip')?.textContent||'';wodPositionFxTip(anchor.getBoundingClientRect(),tip);}
    if(pages) pages.scrollTop = pageScroll;
    if(list) list.scrollTop = listScroll;
}
function wodSyncUnitExperienceCard(unit) {
    const box=document.getElementById('infoUnitXp');
    if(!box)return;
    box.hidden=!unit||unit.id!=null||unit.hp==null||unit.type==='convoy';if(box.hidden)return;
    const e=wodUnitExperience(unit);
    document.getElementById('infoUnitRank').textContent=e.rank.name+' · Rank '+e.level+'/'+e.maxLevel;
    document.getElementById('infoUnitXpValue').textContent=Math.floor(e.xp).toLocaleString()+(e.next?' / '+WOD_VETERAN_XP_THRESHOLD:'')+' XP';
    const track=document.getElementById('infoUnitXpTrack');track.setAttribute('aria-valuenow',String(e.progress));track.firstElementChild.style.width=e.progress+'%';
    // (separate parts, so each one is found in a translation: the bonus, then the XP still needed or "Maximum rank")
    const toNext=e.next?Math.max(0,Math.ceil(e.next.xp-e.xp)):0,note=document.getElementById('infoUnitXpNote');
    if(!e.level)wodSetTextParts(note,toNext+' XP to '+e.next.name+' · Combat earns experience');
    else wodSetTextParts(note,e.rank.bonus,' · ',e.next?toNext+' XP to '+e.next.name:'Maximum rank');
}
function syncInfoCardPanel() {
    wodSyncDisbandButton(gameData.selection.length===1?gameData.selection[0]:null);
    wodSyncUnitCombatStats(gameData.selection.length===1?gameData.selection[0]:null);
    wodSyncUnitExperienceCard(gameData.selection.length===1?gameData.selection[0]:null);
    const tip=document.getElementById('wodFxTip');
    if(tip?._effectAnchor&&(gameState!=='PLAYING'||!tip._effectAnchor.isConnected||!tip._effectAnchor.getClientRects().length||!gameData.selection.length))wodHideEffectTooltip();
    if(_infoCardPageIndex===2)wodSyncUnitTerrainPage(gameData.selection.length===1?gameData.selection[0]:null);
    wodSyncTransportControls();
    let els = getInfoCardDom();
    if(!els.card) return;
    let infoMorale = els.morale;
    let infoTanks = els.tanks;
    let lo = wodLocalPlayerOwner();
    let prevLen = syncInfoCardPanel._lastSelLen;
    let prevUid = syncInfoCardPanel._lastSelUid;
    if(gameData.selection.length === 1) {
        let sel = gameData.selection[0];
        let nextUid = sel.uid || sel.id || '';
        if(prevLen !== 1 || prevUid !== nextUid) {
            wodHideEffectTooltip();
            if(typeof wodCloseOpenGameMenusOnUnitSelect === 'function')
                wodCloseOpenGameMenusOnUnitSelect();
            wodResetInfoCardPage();
            if(typeof toggleInfoCardMore === 'function') toggleInfoCardMore(false);
        }
        syncInfoCardPanel._lastSelLen = 1;
        syncInfoCardPanel._lastSelUid = sel.uid || sel.id || '';
        els.card.classList.add('visible');
        if(els.veteranBadge) els.veteranBadge.hidden = !(sel.hp !== undefined && !sel.id && sel.type !== 'convoy' && wodIsUnitVeteran(sel));

        if(sel.id) {
            if(els.veteranBadge) els.veteranBadge.hidden = true;
            delete els.emblem.dataset.unitType;
            els.emblem.style.removeProperty('--unit-color');
            els.emblem.innerText = "T";
            els.emblem.style.background = sel.owner === 0 ? '#bdc3c7' : wodFactionColor(sel.owner);
            els.name.innerText = sel.name || "City";
            if(els.recordName) els.recordName.innerText = sel.name || "City";
            let pf = wodPeriodFlavor(wodGetMatchPeriod());
            let type = pf.cityTown;
            // (a port is a town with a dock of its owner beside it)
            const port = sel.owner > 0 && wodTownDocks(sel, sel.owner).length > 0;
            if(sel.hasFactory && port) type = pf.cityPortIndustrial;
            else if(sel.hasFactory) type = pf.cityIndustrial;
            else if(port) type = pf.cityPort;
            els.type.innerText = type;
            let incBd = getCityIncomeBreakdown(sel);
            let mpBd = getCityManpowerBreakdown(sel);
            els.hp.innerText = 'Income: ' + formatDollarRate(incBd.total);
            if(infoMorale) infoMorale.innerText = 'Manpower: ' + formatManpowerRate(mpBd.total);
            els.action.innerText = sel.owner === lo ? "Player Controlled" : (sel.owner > 0 ? "Enemy Controlled" : "Neutral");
            wodSyncInfoCardKpis(sel, wodEnglishText(els.action));
            if(infoTanks) { infoTanks.innerText = ''; infoTanks.style.display = 'none'; infoTanks.setAttribute('aria-hidden', 'true'); }
            let cityEffects = [
                { label: 'Town base', stats: formatDollarRate(incBd.base), detail: 'Base $ income from this settlement.' },
                { label: 'Town base MP', stats: formatManpowerRate(mpBd.base), detail: 'Base manpower growth from this settlement.' }
            ];
            if(sel.hasFactory) {
                cityEffects.push({ label: 'Factory', stats: formatDollarRate(incBd.factory), detail: 'Factory bonus to $ income.' });
            }
            if(sel.hasFarm) {
                cityEffects.push({ label: 'Granary', stats: formatManpowerRate(mpBd.farm), detail: 'Granary bonus to manpower growth.' });
            }
            if(sel.hasHarbor) {
                cityEffects.push({ label: 'Admiralty', stats: 'Navy', detail: 'Your docks can train ships, and this town can train marines.' });
            }
            if(incBd.bonus > 0) cityEffects.push({ label: 'Income bonus', stats: formatDollarRate(incBd.bonus), detail: 'Extra $ income.' });
            if(mpBd.bonus > 0) cityEffects.push({ label: 'Manpower bonus', stats: formatManpowerRate(mpBd.bonus), detail: 'Extra manpower growth.' });
            const repeat = sel.owner === lo ? wodRepeatAt(sel, lo) : null;
            wodSetInfoEffectsHtml(els, (repeat ? '<div class="info-repeat"><span class="info-repeat-text">Keeps training ' + wodEscapeHtmlLite(wodProductionLabel(repeat.mode)) +
                '</span><button type="button" class="cities-build-btn" data-repeat-stop>Stop</button></div>' : '') + (sel.owner === lo ? wodTrainQueueHtml(sel, lo) : '') + cityEffects.map(wodFmtInfoEffectMarkup).join(''));
        } else {
            els.emblem.innerText = '';
            els.emblem.dataset.unitType = sel.type || 'light';
            els.emblem.style.background = '';
            els.emblem.style.setProperty('--unit-color', wodFactionColor(sel.owner) || '#6f7b72');
            els.emblem.style.color = '';
            els.emblem.style.fontSize = '';
            els.name.innerText = (sel.isGeneral ? "General · " : "") + (sel.name || "Unit");
            if(els.recordName) els.recordName.innerText = sel.name || "Unit";
            let uf = wodPeriodFlavor(wodGetMatchPeriod());
            els.type.innerText = sel.type === 'supply'?wodSupplyShipLabel():sel.type === 'transport'?wodTransportLabel()+' · '+(sel.cargo?'1/1':'0/1'):sel.type === 'ship' ? uf.ship
                : (sel.type === 'heavy' ? uf.heavy
                    : (WOD_SPECIALIST_UNITS[sel.type]?wodSpecialistLabel(sel.type):sel.type === 'light' ? uf.light
                        : (sel.type === 'marine' ? uf.marine
                            : (sel.type === 'convoy' ? (sel.convoySeaRoute ? uf.convoySea : uf.convoyLand) : sel.type + ' unit'))));
            let maxMp = sel.maxManpower || 1000;
            els.hp.innerText = sel.type === 'convoy'
                ? `Trade value: $${sel.tradeValue || 150}`
                : `Manpower: ${formatPeople(sel.manpower !== undefined ? sel.manpower : maxMp)} / ${formatPeople(maxMp)}`;
            if(infoTanks) {
                if(sel.type === 'heavy') {
                    let hf = wodPeriodFlavor(wodGetMatchPeriod());
                    wodSetTextParts(infoTanks, hf.heavyCount, `: ${Math.round(sel.tanks || 0)} / ${sel.maxTanks || 500}`);
                    infoTanks.style.display = '';
                    infoTanks.setAttribute('aria-hidden', 'false');
                } else if(sel.type==='motorized'){
                    const gear=wodMotorizedEquipment(sel);wodSetTextParts(infoTanks,gear.label,': '+Math.round(gear.count)+' / '+gear.capacity);
                    infoTanks.style.display='';infoTanks.setAttribute('aria-hidden','false');
                } else {
                    infoTanks.innerText = '';
                    infoTanks.style.display = 'none';
                    infoTanks.setAttribute('aria-hidden', 'true');
                }
            }
            let fighting = sel.damage > 0 && (sel.activeCombatVisual || 0) > 0.04;
            els.action.innerText = sel.type === 'convoy'
                ? (sel.owner === lo ? "Your trade convoy (cannot command)" : "Enemy trade convoy (view only)")
                : (sel.owner !== lo
                    ? ("Enemy (view only) · " + (sel.moraleBroken ? "Routed — retreating"
                        : (sel.retreating ? "Retreating"
                            : (fighting ? "Fighting" : (sel.target ? "Moving" : "Idle")))))
                    : (sel.moraleBroken ? "Routed — retreating"
                        : (sel.retreating ? "Retreating"
                            : (fighting ? "Fighting"
                                : (sel.target ? "Moving" : "Idle")))));
            wodSyncInfoCardKpis(sel, wodEnglishText(els.action));
            document.querySelectorAll('#infoCard .info-order-btn[data-mo="retreat"]').forEach(btn => {
                let on = !!(sel.owner === lo && sel.retreating && !sel.moraleBroken);
                btn.classList.toggle('active', on);
            });
            if(infoMorale) {
                if(sel.type === 'convoy') infoMorale.innerText = "";
                else {
                    const cap=WOD_MORALE_MAX*wodGeneralStatMultiplier(sel),morale=sel.morale??WOD_MORALE_MAX;
                    infoMorale.innerText = `Morale ${Math.round(morale/cap*100)}% (${Math.round(morale)} / ${Math.round(cap)})` + (sel.moraleBroken ? " • ROUT" : "");
                }
            }
            let effects = getUnitEffects(sel);
            wodSetInfoEffectsHtml(els, effects.length
                ? effects.map(wodFmtInfoEffectMarkup).join('')
                : '<span class="effect-pill effect-pill--block">No active effects listed for this hex.</span>');
            wodSyncInfoCardServiceRecord(sel);
        }
        if(els.rename) {
            let canRename = sel.owner === lo && (sel.id || sel.hp !== undefined);
            els.rename.hidden = !canRename;
        }
        let movablePick = gameData.selection.filter(s => s.hp !== undefined && !s.id && s.type !== 'convoy' && s.owner === lo);
        els.card.classList.toggle('info-card--mobile-orders', gameState === 'PLAYING' && movablePick.length > 0);
        els.card.classList.remove('info-card--multi');
        wodApplyInfoCardPage();
    } else if(gameData.selection.length > 1) {
        if(prevLen !== gameData.selection.length || prevUid !== '') {
            if(typeof wodCloseOpenGameMenusOnUnitSelect === 'function')
                wodCloseOpenGameMenusOnUnitSelect();
            wodResetInfoCardPage();
            if(typeof toggleInfoCardMore === 'function') toggleInfoCardMore(false);
        }
        syncInfoCardPanel._lastSelLen = gameData.selection.length;
        syncInfoCardPanel._lastSelUid = '';
        els.card.classList.add('visible');
        if(els.veteranBadge) els.veteranBadge.hidden = true;
        let movablePick = gameData.selection.filter(s => s.hp !== undefined && !s.id && s.type !== 'convoy' && s.owner === lo);
        els.card.classList.toggle('info-card--mobile-orders', gameState === 'PLAYING' && movablePick.length > 0);
        els.card.classList.add('info-card--multi');
        els.emblem.innerText = "×" + gameData.selection.length;
        els.emblem.style.background = '#f1c40f';
        if(_infoCardPageIndex === 0) wodSetInfoEffectsHtml(els, '');
        els.name.innerText = "Multiple Selected";
        els.type.innerText = gameData.selection.length + " Items";
        els.hp.innerText = "";
        els.action.innerText = "Group";
        if(els.kpiPersonnel) {
            let mpSum = 0, hpSum = 0, hpMax = 0;
            let pool = movablePick.length ? movablePick : gameData.selection;
            for(let s of pool) {
                if(s.hp === undefined || s.id) continue;
                mpSum += (s.manpower !== undefined ? s.manpower : (s.maxManpower || 0));
                hpSum += s.hp || 0;
                hpMax += s.maxHp || 0;
            }
            els.kpiPersonnel.innerText = mpSum ? formatPeople(mpSum) : String(gameData.selection.length);
            els.kpiCondition.innerText = hpMax > 0 ? (Math.round((hpSum / hpMax) * 100) + '%') : '—';
            els.kpiTerrain.innerText = 'Mixed';
            if(els.statusDot) els.statusDot.className = 'info-status-dot is-busy';
        }
        document.querySelectorAll('#infoCard .info-order-btn[data-mo="retreat"]').forEach(btn => {
            let on = movablePick.some(u => u && u.owner === lo && u.retreating && !u.moraleBroken);
            btn.classList.toggle('active', on);
        });
        if(infoMorale) infoMorale.innerText = "";
        if(infoTanks) { infoTanks.innerText = ''; infoTanks.style.display = 'none'; infoTanks.setAttribute('aria-hidden', 'true'); }
        if(els.rename) els.rename.hidden = true;
        wodApplyInfoCardPage();
    } else {
        wodResetInfoCardPage();
        if(typeof toggleInfoCardMore === 'function') toggleInfoCardMore(false);
        syncInfoCardPanel._lastSelLen = 0;
        syncInfoCardPanel._lastSelUid = '';
        els.card.classList.remove('visible');
        if(els.veteranBadge) els.veteranBadge.hidden = true;
        if(infoMorale) infoMorale.innerText = "";
        if(infoTanks) { infoTanks.innerText = ''; infoTanks.style.display = 'none'; infoTanks.setAttribute('aria-hidden', 'true'); }
        if(els.rename) els.rename.hidden = true;
        els.card.classList.remove('info-card--mobile-orders');
        els.card.classList.remove('info-card--multi');
        wodSyncInfoCardKpis(null);
    }
}
function syncInfoCardPanelThrottled() {
    wodRefreshCommandHud();
    let sel = gameData.selection;
    let now = performance.now();
    let sig;
    if(sel.length === 1) {
        let s = sel[0];
        sig = '1|' + (s.id || '') + '|' + (s.uid || '') + '|' + (s.name || '') + '|' + (s.type || '') + '|' + Math.floor((s.hp || 0) / 3)
            + '|' + Math.floor((s.morale || 0) / 2) + '|' + Math.floor((s.manpower || 0) / 35) + '|' + ((s.activeCombatVisual || 0) > 0.04 ? 1 : 0)
            + '|' + (s.convoySeaRoute ? 1 : 0) + '|' + ((s.encircledFlash || 0) > 0 ? 1 : 0)
            + '|' + ((s.healingFlash || 0) > 0 ? 1 : 0) + '|' + (s.type === 'heavy' ? Math.floor((s.tanks || 0) / 3) : '')
            + '|xp:' + Math.floor(s.xp || 0) + '|k:' + Math.floor((s.kills || 0) / 5) + '|l:' + Math.floor((s.losses || 0) / 5)
            + '|v:' + wodUnitRankLevel(s) + '|pg:' + _infoCardPageIndex + (s.id ? '|rep:' + (wodRepeatAt(s, s.owner)?.mode || '') : '');
        if(!s.id && s.hp !== undefined) {
            let hx = getNearestHexToPoint(s.x, s.y);
            sig += '|h:' + (hx ? `${hx.q},${hx.r},${hx.type}` : 'none') + '|w:' + (s.inWater ? 1 : 0) + '|a:' + (s.amphibInWater ? 1 : 0);
            sig += '|f:' + (wodFortDefenseDamageMultiplier(s) < 1 ? '1' : '0')
                + '|e:' + ((hx && wodGetUnitEncirclementState(s, hx)) ? '1' : '0');
            if(hx && s.type !== 'convoy') {
                sig += '|td:' + Math.round(getTerrainAttackModifier(s, hx) * 100) + ':' + Math.round(getTerrainDefenseModifier(s, hx) * 100);
                sig += '|spd:' + Math.round(getUnitSpeedMultiplier(s) * wodFortEnemyMovementSlowdownMultiplier(s) * 100);
            }
        }
    } else sig = 'n|' + sel.length;
    if(sig === _infoCardUiThrottle.s && now - _infoCardUiThrottle.t < (wodUsesVisualViewportLayout() ? 165 : 95)) return;
    _infoCardUiThrottle.s = sig;
    _infoCardUiThrottle.t = now;
    syncInfoCardPanel();
}
// Alerts are thin coloured banners: red for trouble, green for good news, blue for information and gold for market
// news. In a match (2026-12-10, user: "only one shown at a time, at a minimum for 3 seconds each"):
//  - one banner at a time, each on screen for at least 3 seconds (WOD_BANNER_MIN_MS), the others waiting their turn. A
//    quick note about what you just did (no title, place or onClick, or opts.quick) goes next in line and a newer quick
//    note takes its turn, so repeated errors never pile up; a report waits in the order it came, up to six, and the
//    same report again keeps its turn with the latest place. opts.now shows a note at once, the banner it pushes aside
//    coming back next (the disband "click again" note is only good for 3 seconds);
//  - every banner can be clicked: one with a place (opts.at, anything with x and y on the map) centres the camera there
//    and rings the spot for a moment, opts.onClick runs instead when given, and a note with neither just closes.
//    Hovering a banner holds its time;
//  - it is placed where it covers no part of the interface (wodBannerSpot) and waits, hidden, while a menu is open over
//    the match (the pause menu and what it opens, Stats, Cities, Trade, a briefing, a phone's sheets: wodBannerHeld) or
//    while the interface leaves no room for it. Its time only runs while it can be seen.
// Outside a match (main menu, shop, lobby) a note shows at once at the top centre and the next one replaces it.
const WOD_BANNER_MIN_MS=3000,WOD_BANNER_REPORTS_MAX=6,WOD_BANNER_QUICK_WAIT_MS=8000,WOD_BANNER_GAP=6;
const wodBanners={cur:null,queue:[],timer:0,last:0,checkedAt:0,mark:null};
function wodToastStack() {
    let s=document.getElementById('wodToastStack');
    if(!s){s=document.createElement('div');s.id='wodToastStack';s.className='wod-toast-stack';document.body.appendChild(s);}
    return s;
}
/** The countdown, deployment and train-where bars (css/game.css) sit WOD_BANNER_GAP under the top bar, like the alert
 *  banners. The bar's height changes with the screen and interface size, and a phone shows its own status strip
 *  instead, so it is measured here into --wod-top-banner-top (2026-12-10: a fixed 52px top put the countdown over the
 *  bar). Checked on resize and every half second. */
let wodTopBannerTop=-1;
function wodSyncTopBannerTop() {
    let bottom=0;
    for(const el of document.querySelectorAll('#inGameUI .wod-hud-top,#inGameUI .wod-m-status')) {
        if(!el.getClientRects().length)continue;   // (hidden, or display:contents on a phone)
        const r=el.getBoundingClientRect();
        if(r.height>0&&r.top<60)bottom=Math.max(bottom,r.bottom);
    }
    const top=bottom>0?Math.ceil(bottom)+WOD_BANNER_GAP:-1;
    if(top===wodTopBannerTop)return;
    wodTopBannerTop=top;
    if(top>0)document.documentElement.style.setProperty('--wod-top-banner-top',top+'px');
    else document.documentElement.style.removeProperty('--wod-top-banner-top');
}
window.addEventListener('resize',()=>{try{wodSyncTopBannerTop();}catch(e){/* checked again in half a second */}});
function wodBannerInMatch() {
    return typeof gameState!=='undefined'&&gameState==='PLAYING'&&!!gameData&&!gameData.menuAttractMode;
}
function wodElShown(el) {
    if(!el||el.hidden||el.classList.contains('hidden')||!el.getClientRects().length)return false;
    const cs=getComputedStyle(el);
    return cs.display!=='none'&&cs.visibility!=='hidden'&&+cs.opacity>0.05;
}
/** A menu over the match: the pause menu and what it opens (saves, settings, the guide), Stats, Cities, Trade, a battle's
 *  briefing, the loading screen, a phone's Buildings and Units sheets. Banners wait until it closes. */
function wodBannerHeld() {
    if(wodEscMenuOpen()||wodMissionPopupOpen())return true;
    for(const el of document.querySelectorAll('.overlay'))if(wodElShown(el))return true;
    return ['wodMobileBackdrop','wodMatchLoadOverlay','wodMpSyncOverlay','wodBootOverlay','wodMapGenOverlay'].some(id=>wodElShown(document.getElementById(id)));
}
function wodCssAlpha(c) {
    const m=/rgba?\(([^)]+)\)/.exec(c||'');if(!m)return 0;
    const p=m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);return p.length>3?p[3]:1;
}
function wodHasOwnText(el) {
    for(const n of el.childNodes)if(n.nodeType===3&&n.nodeValue.trim())return true;
    return false;
}
/** The boxes of everything the interface shows over the map (panels, bars, buttons, cards), as screen rectangles. A box
 *  with a background, a picture or its own text counts whole; a see-through wrapper is looked into. */
function wodUiBoxes(skip) {
    const out=[],map=typeof canvas!=='undefined'?canvas:null,vw=innerWidth,vh=innerHeight;
    const walk=el=>{
        for(const c of el.children) {
            if(skip.includes(c)||c===map||/^(SCRIPT|STYLE|LINK|TEMPLATE|META|NOSCRIPT)$/.test(c.tagName))continue;
            const cs=getComputedStyle(c);
            if(cs.display==='contents'){walk(c);continue;}
            if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.05||c.getAttribute('role')==='tooltip'||/tooltip/i.test(typeof c.className==='string'?c.className:''))continue;
            if(map&&c.contains(map)){walk(c);continue;}
            const r=c.getBoundingClientRect();
            const painted=r.width>=2&&r.height>=2&&(wodCssAlpha(cs.backgroundColor)>0.05||cs.backgroundImage!=='none'||
                /^(IMG|svg|CANVAS|VIDEO|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(c.tagName)||wodHasOwnText(c));
            // (a see-through layer over the whole screen, a vignette say, is not interface: what is inside it may be)
            if(!painted||(cs.pointerEvents==='none'&&r.width*r.height>vw*vh*0.85)){walk(c);continue;}
            if(r.right>0&&r.bottom>0&&r.left<vw&&r.top<vh)out.push(r);
        }
    };
    walk(document.body);
    return out;
}
function wodBoxesHit(boxes,r,gap) {
    return boxes.some(b=>b.left<r.right+gap&&b.right>r.left-gap&&b.top<r.bottom+gap&&b.bottom>r.top-gap);
}
/** Where el (fixed, placed by its left and top) fits without touching any of boxes: as high up as it can, as near the
 *  middle as it can, at its full width or narrower (wrapping its text). It crosses the middle of the screen when it can,
 *  so it goes under the pick bar rather than off to its side. Null when nothing leaves room for it.
 *  The rows tried are the top of the screen and WOD_BANNER_GAP under each box (2026-12-10: a 4 px grid left some banners
 *  up to 3 px further from the top bar than others). The highest row that fits is always one of those: going down,
 *  boxes only stop being in the way where one ends. */
function wodBannerSpot(el,boxes) {
    const vw=innerWidth,vh=innerHeight,M=8,G=WOD_BANNER_GAP,sizes=[];
    el.style.left='0px';el.style.top='0px';
    for(const mw of [Math.min(640,vw-2*M),480,380,300,240]) {
        if(sizes.length&&mw>=sizes[sizes.length-1].w)continue;
        el.style.maxWidth=mw+'px';
        const r=el.getBoundingClientRect();
        sizes.push({mw,w:Math.ceil(r.width),h:Math.ceil(r.height)});
    }
    const rows=[...new Set([M,...boxes.map(b=>Math.ceil(b.bottom+G))])].filter(y=>y>=M&&y<vh-M).sort((a,b)=>a-b);
    const scan=central=>{
        for(const y of rows) {
            for(const s of sizes) {
                if(y+s.h>vh-M)continue;
                const band=boxes.filter(b=>b.top<y+s.h+G&&b.bottom>y-G).sort((a,b)=>a.left-b.left);
                let from=M,best=null;
                const gap=(l,r)=>{
                    if(r-l<s.w)return;
                    const x=Math.max(l,Math.min(r-s.w,vw/2-s.w/2)),d=Math.abs(x+s.w/2-vw/2);
                    if((!central||x<=vw/2&&x+s.w>=vw/2)&&(!best||d<best.d))best={x,d};
                };
                for(const b of band){gap(from,b.left-G);from=Math.max(from,b.right+G);}
                gap(from,vw-M);
                if(best)return{x:Math.round(best.x),y,mw:s.mw};
            }
        }
        return null;
    };
    return scan(true)||scan(false);
}
/** Moves el (placed by wodBannerSpot) only up, when a spot higher up has freed: a banner that went lower to keep clear
 *  of a bar or panel sits snug under the interface again once that closes (2026-12-10). True when it moved. */
function wodBannerMoveUp(el,boxes) {
    const was={l:el.style.left,t:el.style.top,mw:el.style.maxWidth},spot=wodBannerSpot(el,boxes);
    if(spot&&spot.y<parseFloat(was.t)-0.5){el.style.left=spot.x+'px';el.style.top=spot.y+'px';el.style.maxWidth=spot.mw+'px';return true;}
    el.style.left=was.l;el.style.top=was.t;el.style.maxWidth=was.mw;
    return false;
}
/** Puts the banner where it covers nothing, or keeps it where it is if that is still clear (moving it up if it can,
 *  unless hold: the pointer is on it); hides it (its time stops) when there is no room. */
function wodBannerSettle(force,hold) {
    const stack=wodToastStack(),boxes=wodUiBoxes([stack]);
    if(!force&&!stack.hidden&&stack.style.top) {
        const r=stack.getBoundingClientRect();
        if(r.right<=innerWidth&&r.bottom<=innerHeight&&!wodBoxesHit(boxes,r,4)){if(!hold)wodBannerMoveUp(stack,boxes);return true;}
    }
    stack.hidden=false;
    const spot=wodBannerSpot(stack,boxes);
    if(!spot){stack.hidden=true;return false;}
    stack.style.left=spot.x+'px';stack.style.top=spot.y+'px';stack.style.maxWidth=spot.mw+'px';
    return true;
}
/** The bar for picking where a unit is trained (js/production.js) takes the first clear place; the banner moves out of
 *  its way. */
function wodPlaceTrainPickBar(bar) {
    bar.style.transform='none';
    const spot=wodBannerSpot(bar,wodUiBoxes([bar,wodToastStack()]));
    if(spot){bar.style.left=spot.x+'px';bar.style.top=spot.y+'px';bar.style.maxWidth=spot.mw+'px';}
    else bar.style.left=bar.style.top=bar.style.transform=bar.style.maxWidth='';
    wodBanners.checkedAt=0;
    wodBannerTick();
}
/** Half-second check while the bar is up: a sheet or panel that opened or closed since can leave it covering something. */
function wodKeepTrainPickBarClear(bar) {
    const r=bar.getBoundingClientRect(),boxes=wodUiBoxes([bar,wodToastStack()]);
    if(bar.style.top&&r.right<=innerWidth&&r.bottom<=innerHeight&&!wodBoxesHit(boxes,r,4)) {
        // (up again when what it went under has closed; the banner then makes room)
        if(!bar.matches(':hover')&&wodBannerMoveUp(bar,boxes)){wodBanners.checkedAt=0;wodBannerTick();}
        return;
    }
    wodPlaceTrainPickBar(bar);
}
function wodBannerFill(el,msg,title,go) {
    el.textContent='';
    if(go)el.insertAdjacentHTML('beforeend','<svg class="wod-toast-go" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.2"/><path d="M8 .8v3.4M8 11.8v3.4M.8 8h3.4M11.8 8h3.4"/></svg>');
    if(title) {
        const t=document.createElement('strong');t.className='wod-toast-title';t.textContent=title;
        const b=document.createElement('span');b.className='wod-toast-body';b.textContent=msg;
        el.append(t,' ',b);
    } else el.appendChild(document.createTextNode(msg));
}
function wodBannerWire(c) {
    const el=c.el,it=c.item;
    el.title=it.onClick?(it.linkTitle||'Click to open'):it.at?'Click to see where it happened':'Click to close';
    el.classList.toggle('is-link',!!(it.at||it.onClick));
    el.onclick=ev=>{
        ev.stopPropagation();
        const item=c.item;wodBannerDrop();
        if(item.onClick)item.onClick();else if(item.at)wodBannerGoTo(item.at,item.tone);
        wodBannerTick();
    };
}
function wodBannerShow(item) {
    const stack=wodToastStack();
    stack.classList.add('is-match');stack.textContent='';
    const el=document.createElement('div');el.className='wod-toast-note';
    el.dataset.tone=item.tone;el.setAttribute('role',item.tone==='warning'?'alert':'status');
    stack.appendChild(el);
    const c={item,el,shown:item.shown||0,hover:false};
    wodBanners.cur=c;
    wodBannerFill(el,item.msg,item.title,!!(item.at||item.onClick));
    wodBannerWire(c);
    el.onmouseenter=()=>{c.hover=true;};el.onmouseleave=()=>{c.hover=false;};
    wodBanners.checkedAt=performance.now();
    wodBannerSettle(true);
}
function wodBannerDrop() {
    const B=wodBanners;
    if(B.cur){B.cur.el.remove();B.cur=null;}
    const s=document.getElementById('wodToastStack');if(s&&s.classList.contains('is-match'))s.hidden=true;
}
/** Short notes (an order's "Marching", say) give way when you start choosing where to build or train (2026-12-15): the
 *  pick bar pushes them down, and in the tutorial they ended up over the middle of the map, on the towns you were about
 *  to click. Reports and warnings stay. */
function wodBannerDropQuick() {
    const B=wodBanners;
    wodBannerSyncClickThrough();
    B.queue=B.queue.filter(i=>!i.quick||i.tone==='warning');
    if(B.cur&&B.cur.item.quick&&B.cur.item.tone!=='warning'){wodBannerDrop();B.checkedAt=0;wodBannerTick();}
}
/** While you choose where to build or train, a click on a banner goes through to the map under it: the pick bar pushes
 *  banners down, and over the tutorial's card that is the middle of the map, where the towns to click are. */
function wodBannerSyncClickThrough() {
    const s=document.getElementById('wodToastStack'),on=!!(gameData&&gameData.buildMode)&&gameState==='PLAYING';
    if(s&&s.classList.contains('is-click-through')!==on)s.classList.toggle('is-click-through',on);
}
/** How long the banner on screen stays: long enough to read, at least 3 seconds; at most 4 when others are waiting. */
function wodBannerNeed(c) {
    const it=c.item,len=it.msg.length+it.title.length;
    const full=Math.max(WOD_BANNER_MIN_MS,it.duration||(it.quick?3500:Math.max(5000,Math.min(11000,3800+45*len))));
    return wodBanners.queue.length?Math.max(WOD_BANNER_MIN_MS,Math.min(full,4000)):full;
}
function wodBannerTick() {
    const B=wodBanners,now=performance.now(),dt=B.last?Math.min(1000,now-B.last):0;B.last=now;
    wodBannerSyncClickThrough();
    if(!wodBannerInMatch()){if(B.cur||B.queue.length)wodClearBanners();return;}
    const held=wodBannerHeld(),stack=wodToastStack();
    if(B.cur&&!B.cur.el.isConnected)wodBannerDrop(); // (taken off the page by other code)
    if(!held) {
        for(const i of B.queue)i.waited+=dt;
        B.queue=B.queue.filter(i=>!i.quick||i.waited<WOD_BANNER_QUICK_WAIT_MS);
    }
    const c=B.cur;
    if(c) {
        if(held)stack.hidden=true;
        else if(stack.hidden||now-B.checkedAt>450){B.checkedAt=now;wodBannerSettle(false,c.hover);}
        if(!stack.hidden&&!c.hover)c.shown+=dt;
        if(c.shown>=wodBannerNeed(c))wodBannerDrop();
    }
    if(!B.cur&&B.queue.length&&!held)wodBannerShow(B.queue.shift());
    const busy=!!(B.cur||B.queue.length);
    if(busy&&!B.timer)B.timer=setInterval(wodBannerTick,200);
    else if(!busy&&B.timer){clearInterval(B.timer);B.timer=0;B.last=0;}
}
/** Every banner and every waiting one goes (the match ended, or the player left it). */
function wodClearBanners() {
    const B=wodBanners;
    B.queue=[];if(B.cur){B.cur.el.remove();B.cur=null;}
    if(B.timer){clearInterval(B.timer);B.timer=0;}
    B.last=0;B.mark=null;
    const s=document.getElementById('wodToastStack');
    if(s){s.classList.remove('is-match');s.hidden=false;s.style.left=s.style.top=s.style.maxWidth='';s.textContent='';}
}
function wodShowMenuNote(msg,tone,opts) {
    const stack=wodToastStack();
    if(stack.classList.contains('is-match'))wodClearBanners();
    let el=stack.querySelector('.wod-toast-note');
    if(!el){el=document.createElement('div');el.className='wod-toast-note';stack.appendChild(el);}
    clearTimeout(el._wodTimer);
    el.dataset.tone=tone;el.setAttribute('role',tone==='warning'?'alert':'status');
    wodBannerFill(el,msg,opts.title||'',false);
    const len=msg.length+(opts.title||'').length;
    el._wodTimer=setTimeout(()=>el.remove(),opts.duration||(opts.title?Math.max(5000,Math.min(11000,3800+45*len)):3500));
}
function wodBannerGoTo(at,tone) {
    wodTradeCenterCamera(at.x,at.y);
    wodBanners.mark={x:at.x,y:at.y,tone,born:performance.now()};
}
/** Two rings that spread from the spot a clicked banner was about, for two and a half seconds (js/render.js). */
function wodDrawBannerMark(ctx,view) {
    const m=wodBanners.mark;if(!m)return;
    const age=performance.now()-m.born;
    if(age>2500){wodBanners.mark=null;return;}
    const z=view&&view.camZ>0?view.camZ:1,col={warning:'#ff8a7a',success:'#6ad6a0',info:'#8fd0ee',notice:'#f1c40f'}[m.tone]||'#f1c40f';
    ctx.save();
    for(let k=0;k<2;k++) {
        const ph=(age/1000+k*0.5)%1;
        ctx.globalAlpha=(1-ph)*0.9*Math.min(1,(2500-age)/500);
        ctx.beginPath();ctx.arc(m.x,m.y,(10+ph*38)/z,0,Math.PI*2);
        ctx.lineWidth=3.5/z;ctx.strokeStyle=col;ctx.stroke();
    }
    ctx.restore();
}
function showNotification(msg,tone='warning',opts=null) {
    if(!msg)return;
    opts=opts||{};
    if(!wodBannerInMatch())return wodShowMenuNote(msg,tone,opts);
    // (not over the end-of-battle summary: an order's "Marching" toast sat across its gold card)
    if(wodElShown(document.getElementById('campaignSummaryOverlay')))return;
    const at=opts.at&&Number.isFinite(opts.at.x)&&Number.isFinite(opts.at.y)?{x:opts.at.x,y:opts.at.y}:null;
    const onClick=typeof opts.onClick==='function'?opts.onClick:null,title=opts.title||'';
    const item={key:title+'\n'+msg,msg,tone,title,at,onClick,linkTitle:opts.linkTitle||'',duration:opts.duration||0,
        quick:opts.quick!=null?!!opts.quick:!(title||at||onClick),waited:0,shown:0};
    const B=wodBanners,q=B.queue,cur=B.cur;
    if(cur&&cur.item.key===item.key&&cur.el.isConnected) {
        // the same banner again: it points at the latest place, and stays a little longer when nothing waits
        Object.assign(cur.item,{at,onClick,linkTitle:item.linkTitle});
        if(!q.length)cur.shown=Math.min(cur.shown,1500);
        wodBannerFill(cur.el,msg,title,!!(at||onClick));wodBannerWire(cur);
        wodBannerTick();return;
    }
    const same=q.findIndex(i=>i.key===item.key);
    if(same>=0){item.waited=q[same].waited;q[same]=item;}
    else if(opts.now) {
        if(cur&&cur.el.isConnected){cur.item.shown=cur.shown;q.unshift(cur.item);wodBannerDrop();}
        q.unshift(item);
    } else if(item.quick) {
        const old=q.findIndex(i=>i.quick);if(old>=0)q.splice(old,1);
        // next in line, behind reports that have already waited six seconds
        let k=0;while(k<q.length&&!q[k].quick&&q[k].waited>6000)k++;
        q.splice(k,0,item);
    } else {
        q.push(item);
        let n=q.filter(i=>!i.quick).length;
        for(let k=0;n>WOD_BANNER_REPORTS_MAX&&k<q.length;)if(!q[k].quick){q.splice(k,1);n--;}else k++;
    }
    wodBannerTick();
}
// Your towns: a banner when one comes under attack (at most once a minute a town), falls, or when you take one, each
// clicked to go there (2026-12-10: there were none). Watched from the page rather than the simulation, so a multiplayer
// guest gets them from the host's updates too.
let wodTownWatch=null;
function wodWatchTownAlerts() {
    if(typeof gameState==='undefined'||gameState!=='PLAYING'||gameData.menuAttractMode||gameData._spectator||!gameData.cities?.length){wodTownWatch=null;return;}
    const lo=wodLocalPlayerOwner(),now=performance.now();
    if(!wodTownWatch||wodTownWatch.cities!==gameData.cities) {
        wodTownWatch={cities:gameData.cities,owner:new Map(),siege:new Map()};
        for(const c of gameData.cities)wodTownWatch.owner.set(c,c.owner);
        return;
    }
    for(const c of gameData.cities) {
        const was=wodTownWatch.owner.get(c),name=c.name||'Town';
        wodTownWatch.owner.set(c,c.owner);
        if(was!==undefined&&was!==c.owner) {
            if(was===lo)showNotification('The enemy took '+name+'.','warning',{at:c});
            else if(c.owner===lo)showNotification('You took '+name+'.','success',{at:c});
            // (a town just taken is still being fought over: no "under attack" for its first minute)
            wodTownWatch.siege.set(c,{on:true,at:now});
        }
        if(c.owner!==lo||!c.id){wodTownWatch.siege.delete(c);continue;}
        const s=wodTownWatch.siege.get(c)||{on:false,at:-1e9};
        const on=!!isCitySiegeBlockedForProduction(c)&&!(gameData._campaignRun&&!gameData._campaignRun.battleLive);
        if(on&&!s.on&&now-s.at>60000&&was===c.owner){showNotification(name+' is under attack.','warning',{at:c});s.at=now;}
        s.on=on;wodTownWatch.siege.set(c,s);
    }
}
// Your units: a banner when one is destroyed, clicked to go where it fell (2026-12-10: a unit worn down in a fight seemed
// to vanish). Losses that come while the last such banner still waits or shows are counted into the next one, so a long
// battle gives one at a time. Fed by wodEmitUnitFall (js/world.js) on the host and on a guest alike; a replay or a
// spectator watches from a seat that owns no units.
const wodUnitLoss={n:0,name:'',at:null,firstAt:0,msg:''};
function wodNoteUnitLost(unit,x,y) {
    if(!unit||unit.type==='convoy'||!wodBannerInMatch()||unit.owner!==wodLocalPlayerOwner())return;
    if(!wodUnitLoss.n)wodUnitLoss.firstAt=performance.now();
    wodUnitLoss.n++;wodUnitLoss.name=unit.name||wodProductionLabel(unit.type);wodUnitLoss.at={x,y};
}
function wodFlushUnitLossBanner() {
    const L=wodUnitLoss;
    if(!L.n)return;
    if(!wodBannerInMatch()){L.n=0;L.at=null;return;}
    // (a moment to gather losses that come together, then none while the last loss banner still waits or shows)
    if(performance.now()-L.firstAt<800)return;
    const B=wodBanners;
    if(L.msg&&(B.cur&&B.cur.el.isConnected&&B.cur.item.msg===L.msg||B.queue.some(i=>i.msg===L.msg)))return;
    // (whole phrases per count, and not starting with the name: js/i18n.js reads a text that starts "1st ..." as one
    // numbered unit name)
    L.msg=L.n===1?'Your '+L.name+' was destroyed.':L.n+' of your units were destroyed.';
    showNotification(L.msg,'warning',{at:L.at});
    L.n=0;L.at=null;
}
setInterval(()=>{try{wodSyncTopBannerTop();wodWatchTownAlerts();wodFlushUnitLossBanner();wodSyncTrainPickBar();}catch(e){/* checked again in half a second */}},500);
// (the Stop button of a town's repeat training, js/production.js)
document.addEventListener('click',ev=>{
    const b=ev.target&&ev.target.closest&&ev.target.closest('[data-repeat-stop]');
    if(!b)return;
    const sel=gameData.selection.length===1?gameData.selection[0]:null;
    if(sel&&sel.id&&!sel.isDock)wodStopRepeatTraining(sel);
    _infoCardUiThrottle.s=null;syncInfoCardPanel();
});
// (the cancel button on an order waiting in a town's line, or a dock's: js/production.js, training queue)
document.addEventListener('click',ev=>{
    const b=ev.target&&ev.target.closest&&ev.target.closest('[data-queue-cancel]');
    if(!b)return;
    const dockCard=b.closest('#wodDockCard'),sel=gameData.selection.length===1?gameData.selection[0]:null;
    const place=dockCard?wodDockById(dockCard.dataset.dock):sel&&sel.id&&!sel.isDock?sel:null;
    if(place)wodUnqueueTraining(place,+b.dataset.queueCancel);
    if(dockCard)wodRefreshDockCard();else{_infoCardUiThrottle.s=null;syncInfoCardPanel();}
});
// The skull beside a unit's name on its card disbands it: a first press arms it (red for three seconds), a second press
// disbands. Only the player's own units, not convoys or a loaded transport.
let _wodDisbandArm = null;
function wodDisbandableUnit(u) {
    return !!u && !u.id && u.hp > 0 && u.type !== 'convoy' && u.owner === wodLocalPlayerOwner() && !gameData._spectator && gameState === 'PLAYING';
}
function wodDisarmDisband() {
    if(_wodDisbandArm) { clearTimeout(_wodDisbandArm.timer); _wodDisbandArm = null; }
    const b = document.getElementById('infoDisband');
    if(b) { b.classList.remove('is-armed'); b.title = 'Disband this unit'; b.setAttribute('aria-label', 'Disband unit'); }
}
function wodSyncDisbandButton(sel) {
    const b = document.getElementById('infoDisband');
    if(!b) return;
    const ok = gameData.selection.length === 1 && wodDisbandableUnit(sel);
    b.hidden = !ok;
    if(!ok || (_wodDisbandArm && _wodDisbandArm.uid !== sel.uid)) wodDisarmDisband();
}
function wodDisbandSelected() {
    if(gameData.selection.length !== 1) return;
    const u = gameData.selection[0];
    if(!wodDisbandableUnit(u)) return;
    if(u.cargo) { showNotification('Unload the transport before disbanding it.'); return; }
    const uid = ensureUnitId(u), name = u.name || 'Unit';
    if(!_wodDisbandArm || _wodDisbandArm.uid !== uid) {
        wodDisarmDisband();
        _wodDisbandArm = { uid, timer: setTimeout(wodDisarmDisband, 3000) };
        const b = document.getElementById('infoDisband');
        if(b) { b.classList.add('is-armed'); b.title = 'Click again to disband'; b.setAttribute('aria-label', 'Confirm: disband unit'); }
        showNotification('Click the skull again to disband ' + name + '.', 'warning', { now: true });
        return;
    }
    wodDisarmDisband();
    if(gameData.mp && gameData.mp.enabled && !gameData.mp.isHost) {
        if(gameData.mp.enabled && !wodMpMatchCanPlay()) return;
        if(wodMpSendCmd({ kind: 'disband', uids: [uid] })) showNotification(name + ' disbanded.', 'info', { at: { x: u.x, y: u.y }, quick: true });
        return;
    }
    const spot = { x: u.x, y: u.y };
    if(wodDisbandUnit(u)) { showNotification(name + ' disbanded.', 'info', { at: spot, quick: true }); _infoCardUiThrottle.s = null; }
}
function renameSelected() {
    if(gameData.selection.length !== 1) { showNotification("Select one unit or town to rename."); return; }
    let sel = gameData.selection[0];
    if(sel.owner !== wodLocalPlayerOwner()) { showNotification("You can only rename your own units and towns."); return; }
    let currentName = sel.name || (sel.id ? "Town" : "Unit");
    if(typeof window.wodShowNameInputDialog !== 'function') return;
    window.wodShowNameInputDialog({
        title: sel.id ? 'Rename town' : 'Rename unit',
        hint: sel.id ? 'Town name shown on the map and city labels.' : 'Unit name shown on the map and unit card.',
        label: 'Display name',
        defaultValue: currentName,
        confirmLabel: 'Apply',
        maxLength: 32,
        requireNonEmpty: 'Name cannot be empty.'
    }).then(nextName => {
        if(nextName == null) return;
        nextName = String(nextName).trim();
        if(nextName.length === 0) { showNotification('Name cannot be empty.'); return; }
        sel.name = nextName.slice(0, 32);
        sel.nameCustom = true;
        if(sel._campRosterId) {
            let camp = typeof wodRogueLoad === 'function' ? wodRogueLoad() : null;
            if(camp && Array.isArray(camp.roster)) {
                let rosterUnit = camp.roster.find(r => r && r.id === sel._campRosterId);
                if(rosterUnit) {
                    rosterUnit.name = sel.name;
                    if(typeof wodRogueSave === 'function') wodRogueSave();
                }
            }
        }
        _infoCardUiThrottle.s = null;
        syncInfoCardPanel();
    });
}
// Game guide (main menu panel). returnTo is a panel id for showPanel; empty means the main menu.
// The panel remembers it in data-return-to, which showPanel('helpGuide') sets.
function wodOpenHelpGuide(returnTo, section) {
    showPanel('helpGuide', { helpReturnTo: typeof returnTo === 'string' ? returnTo : '' });
    const panel = document.getElementById('helpGuidePanel');
    const scroller = panel && panel.querySelector('.help-guide');
    if(!scroller) return;
    scroller.scrollTop = 0;
    const target = section ? document.getElementById('helpGuide-' + section) : null;
    if(target) wodHelpGuideScrollTo(target, false);
    try { scroller.focus({ preventScroll: true }); } catch(e) {}
}
/** Scroll only the guide's own scroll box (not the menus around it) so target sits under the sticky header. */
function wodHelpGuideScrollTo(target, smooth) {
    let box = target.parentElement;
    while(box && box !== document.body) {
        const overflow = getComputedStyle(box).overflowY;
        if((overflow === 'auto' || overflow === 'scroll') && box.scrollHeight > box.clientHeight + 1) break;
        box = box.parentElement;
    }
    if(!box || box === document.body) { target.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' }); return; }
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    const top = box.scrollTop + target.getBoundingClientRect().top - box.getBoundingClientRect().top - margin;
    box.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
}
function wodCloseHelpGuide() {
    const panel = document.getElementById('helpGuidePanel');
    const back = panel ? panel.dataset.returnTo || '' : '';
    if(panel) panel.dataset.returnTo = '';
    if(back && back !== 'helpGuide' && back !== 'mainMenu' && document.getElementById(back + 'Panel')) showPanel(back);
    else hidePanels();
}
function wodHelpGuideOpen() {
    const panel = document.getElementById('helpGuidePanel');
    return !!(panel && !panel.classList.contains('hidden'));
}
/** Contents links: scroll the section into view inside whichever copy of the guide holds the link. */
function wodHelpGuideJump(link) {
    const id = String((link && link.getAttribute('href')) || '').replace(/^#/, '');
    const target = id ? document.getElementById(id) : null;
    if(!target) return false;
    let smooth = true;
    try { smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch(e) {}
    wodHelpGuideScrollTo(target, smooth);
    try { target.focus({ preventScroll: true }); } catch(e) {}
    return false;
}
/** Terrain swatches in the guide's terrain table follow the current map colors. */
function wodFillHelpTerrainSwatches() {
    for(const el of document.querySelectorAll('[data-help-swatch]')) {
        const type = el.dataset.helpSwatch;
        el.style.background = getTerrainColor(type);
        el.innerHTML = terrainSwatchArt(type);
    }
}
