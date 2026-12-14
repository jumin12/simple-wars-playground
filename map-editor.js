(() => {
  const state = {
    open: false,
    tool: "paint",
    terrain: "grass",
    owner: 1,
    maxFactionSlots: 2,
    selected: null,
    dragging: false,
    dragKind: null,
    renderView: null,
    territoryPainting: false,
    territoryPaintOwner: 1,
    brushSize: 1,
    placeUnitType: "light",
    viewPanX: 0,
    viewPanY: 0,
    viewZoom: 1,
    viewPanDrag: null,
    editorTerrainDirty: true,
    /** Procedural random gen */
    genShape: "island",
    genCities: true,
    genTerritory: true,
    genUnits: true,
    /** Undo stack stores JSON snapshots of exportMapData(); index points at current state. */
    historyStack: [],
    historyIndex: 0,
    historyMax: 200,
    editorGestureMutatedMap: false,
    _editorKeyHandler: null,
    editorSaveSelectedId: null,
    /** 0-based pages for saved-map browser (left) and save dialog list. */
    mapBrowserPage: 0,
    editorSaveListPage: 0,
    /** Alternating city vs unit when both hit on successive clicks at the same stack */
    cityUnitStackTap: null,
    /** Shift-drag selection box [ax,ay,bx,by] in canvas pixel coords */
    editorMarquee: null,
    /** City move: terrain hexes linked at drag start */
    cityMoveAttachedHexRefs: null,
    /** While moving a town, draws at this anchor until mouseup commits terrain */
    cityMoveGhostAnchor: null,
    /** Right panel: faction start editor slot (matches editor economy selects). */
    factionEconomySlot: 1,
    missionEventIndex: 0,
    /** { kind:'spawn'|'path', reinfIndex?, pathIndex? } — click map to place marker */
    missionMapPick: null,
  };

  const editorPtrs = new Map();
  let editorPinch = null;

  let editorFrame = null;
  let editorBoundsCache = null;
  let editorPaintPending = null;
  function markEditorMapChanged() {
    editorBoundsCache = null;
    editorPaintPending = null;
    state.editorTerrainDirty = true;
    if (window.WOD && typeof WOD.invalidateTerrain === "function") WOD.invalidateTerrain();
  }

  function queueEditorPatch(hexes, opts) {
    if (!hexes || !hexes.length || !window.WOD || typeof WOD.patchEditorPaint !== "function") {
      markEditorMapChanged();
      return;
    }
    if (!editorPaintPending) editorPaintPending = { hexes: [], terrain: false, owners: false, seen: new Set() };
    if (opts && opts.terrain) editorPaintPending.terrain = true;
    if (opts && opts.owners) editorPaintPending.owners = true;
    for (const h of hexes) {
      if (!h) continue;
      const k = h.q + "," + h.r;
      if (editorPaintPending.seen.has(k)) continue;
      editorPaintPending.seen.add(k);
      editorPaintPending.hexes.push(h);
    }
  }

  function flushEditorPatch() {
    const job = editorPaintPending;
    editorPaintPending = null;
    if (!job || !job.hexes.length || !window.WOD || typeof WOD.patchEditorPaint !== "function") return;
    WOD.patchEditorPaint(job.hexes, { terrain: job.terrain, owners: job.owners });
  }

  function touchEditorMutation() {
    if (!state.open) return;
    state.editorGestureMutatedMap = true;
  }

  function editorCaptureSnapshot() {
    if (!window.WOD || typeof WOD.exportMapData !== "function") return "null";
    try {
      return JSON.stringify(WOD.exportMapData());
    } catch (_) {
      return "null";
    }
  }

  function editorApplySnapshot(json) {
    if (!json || json === "null" || !window.WOD || typeof WOD.loadMapData !== "function") return;
    try {
      WOD.loadMapData(JSON.parse(json));
    } catch (_) {
      return;
    }
    if (WOD.gameData) WOD.gameData.loadedCustomMap = true;
    syncEditorTerritoryOverlayDefault();
    state.selected = null;
    syncBrushScaleControls(document.getElementById("mapEditorApp"));
    markEditorMapChanged();
    state.cityUnitStackTap = null;
    state.editorMarquee = null;
    state.cityMoveAttachedHexRefs = null;
    state.cityMoveGhostAnchor = null;
    renderSelection();
    scheduleEditorRender();
    renderMapBrowser();
  }

  function editorInitHistory() {
    const s = editorCaptureSnapshot();
    state.historyStack = [s];
    state.historyIndex = 0;
    state.cityUnitStackTap = null;
    state.editorMarquee = null;
    state.cityMoveAttachedHexRefs = null;
    state.cityMoveGhostAnchor = null;
    updateUndoRedoButtons();
  }

  function editorPushSnapshot() {
    if (!state.open) return;
    const s = editorCaptureSnapshot();
    if (s === "null") return;
    const st = state.historyStack.slice(0, state.historyIndex + 1);
    st.push(s);
    if (st.length > state.historyMax) st.shift();
    state.historyStack = st;
    state.historyIndex = state.historyStack.length - 1;
    updateUndoRedoButtons();
  }

  function editorUndo() {
    if (state.historyIndex <= 0) return;
    state.historyIndex -= 1;
    editorApplySnapshot(state.historyStack[state.historyIndex]);
    updateUndoRedoButtons();
  }

  function editorRedo() {
    if (state.historyIndex >= state.historyStack.length - 1) return;
    state.historyIndex += 1;
    editorApplySnapshot(state.historyStack[state.historyIndex]);
    updateUndoRedoButtons();
  }

  function updateUndoRedoButtons() {
    const u = document.getElementById("editorUndoBtn");
    const r = document.getElementById("editorRedoBtn");
    if (u) {
      u.disabled = state.historyIndex <= 0;
      u.toggleAttribute("disabled", state.historyIndex <= 0);
    }
    if (r) {
      const can = state.historyIndex < state.historyStack.length - 1;
      r.disabled = !can;
      r.toggleAttribute("disabled", !can);
    }
  }
  function scheduleEditorRender() {
    if (editorFrame != null) return;
    editorFrame = requestAnimationFrame(() => {
      editorFrame = null;
      if (!state.open) return;
      renderEditor();
    });
  }

  const terrainTypes = ["grass", "sand", "forest", "swamp", "hill", "mountain", "water", "urban"];

  /** Brush scale 1 = clicked hex only; each step adds one full hex ring around the center (max 5). */
  const EDITOR_BRUSH_SCALE_MAX = 5;
  /** Saved map lists: items per page (browser + save dialog). */
  const SAVED_MAPS_PAGE_SIZE = 3;

  function savedMapsPagination(page0, totalItems) {
    const n = Math.max(0, totalItems | 0);
    const totalPages = Math.max(1, Math.ceil(n / SAVED_MAPS_PAGE_SIZE));
    let p = Math.max(0, Math.min(page0 | 0, totalPages - 1));
    const start = p * SAVED_MAPS_PAGE_SIZE;
    return { page: p, totalPages, start, end: Math.min(start + SAVED_MAPS_PAGE_SIZE, n) };
  }

  function editorMaxPlayerSlots() {
    return typeof window !== "undefined" && window.WOD && typeof WOD.maxLobbyPlayers === "number"
      ? WOD.maxLobbyPlayers
      : 4;
  }

  /** Grow faction slot count when map data references higher owner ids (territory, towns, units). */
  function syncMaxFactionSlotsFromGameData() {
    if (!window.WOD || !WOD.gameData) return;
    const cap = editorMaxPlayerSlots();
    let mx = 0;
    const bump = (o) => {
      const n = typeof o === "number" && Number.isFinite(o) ? Math.floor(o) : parseInt(o, 10);
      if (!Number.isFinite(n) || n <= 0) return;
      if (n > mx) mx = n;
    };
    for (const h of WOD.gameData.hexList || []) bump(h && h.owner);
    for (const c of WOD.gameData.cities || []) bump(c && c.owner);
    for (const u of WOD.gameData.entities || []) bump(u && u.owner);
    state.maxFactionSlots = Math.min(cap, Math.max(2, mx));
  }

  function factionPalette() {
    return window.WOD && WOD.factionColors ? WOD.factionColors : ["#000000", "#2ecc71", "#e74c3c", "#9b59b6", "#e67e22", "#3498db", "#f1c40f"];
  }

  function factionSwatchBg(ownerVal) {
    const v = parseInt(ownerVal, 10);
    const n = Number.isFinite(v) ? v : 0;
    return n <= 0 ? "#5c6f82" : factionPalette()[n] || "#cccccc";
  }

  function syncEditorOwnerSwatch() {
    const sel = document.getElementById("editorOwner");
    const sw = document.getElementById("editorOwnerSwatch");
    if (!sw) return;
    const v = sel ? parseInt(sel.value, 10) : state.owner;
    sw.style.background = factionSwatchBg(Number.isFinite(v) ? v : 0);
  }

  function syncTerritoryOwnerSwatch() {
    const sel = document.getElementById("editorTerritoryOwner");
    const sw = document.getElementById("editorTerritoryOwnerSwatch");
    if (!sw) return;
    const v = sel ? parseInt(sel.value, 10) : state.territoryPaintOwner;
    sw.style.background = factionSwatchBg(Number.isFinite(v) ? v : 0);
  }

  function rebuildOwnerSelect() {
    const sel = document.getElementById("editorOwner");
    if (!sel) return;
    if (state.owner > state.maxFactionSlots) state.owner = state.maxFactionSlots;
    const cur = Math.max(0, Math.min(state.owner, state.maxFactionSlots));
    state.owner = cur;
    sel.innerHTML = factionOwnerSelectHtml(cur, { neutralLabel: "Neutral (clear)", factionOptionLabel: (i) => `Faction slot ${i}` });
    sel.value = String(cur);
    state.owner = parseInt(sel.value, 10);
    sel.onchange = () => {
      state.owner = parseInt(sel.value, 10);
      syncEditorOwnerSwatch();
      rebuildUnitPalette();
      scheduleEditorRender();
    };
    syncEditorOwnerSwatch();
    rebuildTerritoryOwnerSelect();
    rebuildEconomyFactionSelect(false);
    pullFactionEconomyInputsFromGame();
  }

  function rebuildTerritoryOwnerSelect() {
    const sel = document.getElementById("editorTerritoryOwner");
    if (!sel) return;
    const cap = state.maxFactionSlots;
    let v = state.territoryPaintOwner;
    if (v > cap) v = cap;
    if (v < 0) v = 0;
    state.territoryPaintOwner = v;
    sel.innerHTML = factionOwnerSelectHtml(v, { neutralLabel: "Neutral" });
    sel.value = String(v);
    state.territoryPaintOwner = parseInt(sel.value, 10);
    sel.onchange = () => {
      state.territoryPaintOwner = parseInt(sel.value, 10);
      syncTerritoryOwnerSwatch();
    };
    syncTerritoryOwnerSwatch();
    syncTerritoryOwnerUi();
  }

  function syncTerritoryOwnerUi() {
    const wrap = document.getElementById("editorTerritoryOwnerWrap");
    if (!wrap) return;
    const show = state.tool === "territory";
    wrap.style.display = show ? "flex" : "none";
    wrap.toggleAttribute("hidden", !show);
    wrap.setAttribute("aria-hidden", show ? "false" : "true");
  }

  function editorNormalizeColorForPicker(hex) {
    const fb = "#888888";
    if (!hex || typeof hex !== "string") return fb;
    const h = hex.trim();
    const m6 = h.match(/^#([0-9a-f]{6})$/i);
    if (m6) return `#${m6[1].toLowerCase()}`;
    const m3 = h.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
    if (m3) return `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}`.toLowerCase();
    return fb;
  }

  function refreshEconomyFactionSelectStyles() {
    const sel = document.getElementById("editorEconomyFaction");
    if (!sel) return;
    const cols = factionPalette();
    Array.from(sel.options).forEach((opt) => {
      const id = parseInt(opt.value, 10);
      if (!Number.isFinite(id) || id < 1) return;
      const c = cols[id] || "#cccccc";
      opt.style.background = c;
      opt.style.color = "#061208";
      opt.style.fontWeight = "700";
    });
  }

  /** Rebuild slot list when faction cap changes; keeps option styling in sync otherwise. */
  function rebuildEconomyFactionSelect(forceRebuild) {
    const sel = document.getElementById("editorEconomyFaction");
    if (!sel || !window.WOD || !WOD.gameData) return;
    const needRebuild = !!forceRebuild || sel.options.length !== state.maxFactionSlots;
    if (!needRebuild) {
      refreshEconomyFactionSelectStyles();
      return;
    }
    const keep = Math.max(1, Math.min((state.factionEconomySlot | 0) || 1, state.maxFactionSlots));
    let html = "";
    const cols = factionPalette();
    for (let i = 1; i <= state.maxFactionSlots; i++) {
      const col = cols[i] || "#cccccc";
      const lbl = i === 1 ? "Faction 1 (player)" : `Faction ${i}`;
      html += `<option value="${i}" style="background:${col};color:#061208;font-weight:700">${lbl}</option>`;
    }
    sel.innerHTML = html;
    state.factionEconomySlot = keep;
    sel.value = String(keep);
    refreshEconomyFactionSelectStyles();
    pullFactionEconomyInputsFromGame();
  }

  function ensureAiEconomyBuckets() {
    if (!window.WOD || !WOD.gameData) return;
    const gd = WOD.gameData;
    if (!gd.aiMoneyByOwner || typeof gd.aiMoneyByOwner !== "object") gd.aiMoneyByOwner = {};
    if (!gd.aiManpowerByOwner || typeof gd.aiManpowerByOwner !== "object") gd.aiManpowerByOwner = {};
  }

  function pullFactionEconomyInputsFromGame() {
    if (!window.WOD || !WOD.gameData) return;
    ensureAiEconomyBuckets();
    const sel = document.getElementById("editorEconomyFaction");
    if (!sel) return;
    const slotRaw = parseInt(sel.value, 10) || 1;
    const slot = Math.max(1, Math.min(slotRaw, state.maxFactionSlots));
    sel.value = String(slot);
    state.factionEconomySlot = slot;
    const col = document.getElementById("editorEconomyColor");
    const cash = document.getElementById("editorEconomyCash");
    const mp = document.getElementById("editorEconomyMp");
    const lumber = document.getElementById("editorEconomyLumber");
    if (col) col.value = editorNormalizeColorForPicker(factionPalette()[slot]);
    let moneyVal;
    let mpVal;
    if (slot === 1) {
      moneyVal = WOD.gameData.money;
      mpVal = WOD.gameData.manpower;
    } else {
      moneyVal = WOD.gameData.aiMoneyByOwner[slot];
      mpVal = WOD.gameData.aiManpowerByOwner[slot];
      if (moneyVal == null) moneyVal = 10000;
      if (mpVal == null) mpVal = 5000;
    }
    if (cash) cash.value = String(Math.max(0, Math.round(Number(moneyVal) || 0)));
    if (mp) mp.value = String(Math.max(0, Math.round(Number(mpVal) || 0)));
    const startLumber = WOD.gameData.startLumberByOwner || {};
    if (lumber) lumber.value = String(startLumber[slot] != null ? startLumber[slot] : WOD_LUMBER_START);
  }

  function pushFactionEconomyNumbersToGame() {
    if (!state.open || !window.WOD || !WOD.gameData) return;
    ensureAiEconomyBuckets();
    const slotRaw = parseInt(document.getElementById("editorEconomyFaction").value, 10) || 1;
    const slot = Math.max(1, Math.min(slotRaw, state.maxFactionSlots));
    const cash = document.getElementById("editorEconomyCash");
    const mp = document.getElementById("editorEconomyMp");
    const money = Math.max(0, parseInt(cash && cash.value, 10) || 0);
    const mpx = Math.max(0, parseInt(mp && mp.value, 10) || 0);
    const lumberEl = document.getElementById("editorEconomyLumber");
    const lumberVal = Math.max(0, parseInt(lumberEl && lumberEl.value, 10) || 0);
    // (only a figure other than the usual start is written into the map)
    const startLumber = Object.assign({}, WOD.gameData.startLumberByOwner || {});
    if (lumberEl && lumberVal !== WOD_LUMBER_START) startLumber[slot] = lumberVal; else delete startLumber[slot];
    WOD.gameData.startLumberByOwner = Object.keys(startLumber).length ? startLumber : null;
    if (slot === 1) {
      WOD.gameData.money = money;
      WOD.gameData.manpower = mpx;
    } else {
      WOD.gameData.aiMoneyByOwner[slot] = money;
      WOD.gameData.aiManpowerByOwner[slot] = mpx;
    }
    WOD.gameData._mapExportHadStartEconomy = true;
    markEditorMapChanged();
  }

  function applyFactionEconomyColorFromPicker() {
    if (!window.WOD || !WOD.gameData) return;
    const sel = document.getElementById("editorEconomyFaction");
    const colEl = document.getElementById("editorEconomyColor");
    if (!sel || !colEl) return;
    const slot = Math.max(1, Math.min(parseInt(sel.value, 10) || 1, state.maxFactionSlots));
    const cols = factionPalette();
    cols[slot] = editorNormalizeColorForPicker(colEl.value);
    WOD.gameData._mapExportHadStartEconomy = true;
    markEditorMapChanged();
  }

  function editorRefreshTradeRoutes() {
    if (window.WOD && typeof WOD.rebuildEditorTradeRoutes === "function") WOD.rebuildEditorTradeRoutes();
    scheduleEditorRender();
  }

  function toolIsClickPlace(tool) {
    return tool === "unit" || tool === "city" || tool === "factory" || tool === "harbor" || tool === "fort" || tool === "hospital" || tool === "deposit";
  }

  function queueEditorSnapshot() {
    if (state._snapshotQueued) return;
    state._snapshotQueued = true;
    const run = () => {
      state._snapshotQueued = false;
      if (!state.open || !state.editorGestureMutatedMap) return;
      editorPushSnapshot();
      state.editorGestureMutatedMap = false;
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 500 });
    else setTimeout(run, 32);
  }

  function renderFactionBalanceChart() {
    const host = document.getElementById("editorFactionChart");
    if (!host || !state.open || !window.WOD || typeof WOD.getEditorFactionEconomy !== "function") return;
    let html =
      `<table class="editor-faction-chart"><thead><tr><th>Faction</th><th title="Land tiles held">Land</th><th title="Money income per second">Money</th>` +
      `<th title="Manpower income from towns, per second">Manpower</th><th title="Army manpower (excl. convoys)">Troops</th>` +
      `<th title="Resource sites on this side's land. With none placed, every side gets three when the match starts.">Sites</th>` +
      `</tr></thead><tbody>`;
    for (let slot = 1; slot <= state.maxFactionSlots; slot++) {
      const st = WOD.getEditorFactionEconomy(slot);
      const nm = slot === 1 ? "Faction 1" : `Faction ${slot}`;
      const fc = factionPalette()[slot] || "#ccc";
      const inc = (+st.income).toFixed(2);
      const mpInc = (+st.manpowerIncome).toFixed(2);
      html += `<tr><td><span class="efc-dot" style="background:${fc}"></span>${nm}</td><td>${st.territoryHexes}</td><td>${inc}</td>` +
        `<td>${mpInc}</td><td>${Math.round(st.troopManpower)}</td><td>${st.sitesAuthored ? st.sites : "3"}</td></tr>`;
    }
    html += "</tbody></table>";
    host.innerHTML = html;
    host.classList.remove("editor-hint");
  }

  function editorEnsureAlliances() {
    if (!window.WOD || !WOD.gameData) return [];
    const norm = typeof WOD.normalizeAlliances === "function"
      ? WOD.normalizeAlliances
      : (raw) => (Array.isArray(raw) ? raw : []);
    WOD.gameData.alliances = norm(WOD.gameData.alliances).filter(
      (p) => p && p[0] >= 1 && p[1] >= 1 && p[0] <= state.maxFactionSlots && p[1] <= state.maxFactionSlots
    );
    return WOD.gameData.alliances;
  }

  function fillAllianceSelect(sel, preferred) {
    if (!sel) return;
    const keep = preferred != null ? preferred : parseInt(sel.value, 10);
    let html = "";
    const cols = factionPalette();
    for (let i = 1; i <= state.maxFactionSlots; i++) {
      const col = cols[i] || "#cccccc";
      const lbl = i === 1 ? "Faction 1 (player)" : `Faction ${i}`;
      html += `<option value="${i}" style="background:${col};color:#061208;font-weight:700">${lbl}</option>`;
    }
    sel.innerHTML = html;
    let v = Number.isFinite(keep) ? keep : 1;
    if (v < 1 || v > state.maxFactionSlots) v = 1;
    sel.value = String(v);
  }

  function renderAlliancePanel() {
    if (!state.open || !window.WOD || !WOD.gameData) return;
    const list = editorEnsureAlliances();
    const aSel = document.getElementById("editorAllianceA");
    const bSel = document.getElementById("editorAllianceB");
    fillAllianceSelect(aSel, aSel ? parseInt(aSel.value, 10) : 1);
    fillAllianceSelect(bSel, bSel ? parseInt(bSel.value, 10) : Math.min(2, state.maxFactionSlots));
    if (aSel && bSel && aSel.value === bSel.value && state.maxFactionSlots > 1) {
      bSel.value = String(aSel.value === "1" ? 2 : 1);
    }
    const host = document.getElementById("editorAllianceList");
    if (!host) return;
    if (!list.length) {
      host.innerHTML = '<p class="editor-alliance-empty">No alliances yet.</p>';
      return;
    }
    const cols = factionPalette();
    host.innerHTML = list
      .map((p) => {
        const a = p[0];
        const b = p[1];
        const ca = cols[a] || "#ccc";
        const cb = cols[b] || "#ccc";
        return (
          `<div class="editor-alliance-row" data-ally-a="${a}" data-ally-b="${b}">` +
          `<span><span class="efc-dot" style="background:${ca}"></span>Faction ${a}` +
          ` <span style="opacity:.6">+</span> ` +
          `<span class="efc-dot" style="background:${cb}"></span>Faction ${b}</span>` +
          `<button type="button" class="editor-btn editor-alliance-remove">Remove</button></div>`
        );
      })
      .join("");
    host.querySelectorAll(".editor-alliance-remove").forEach((btn) => {
      btn.addEventListener("click", () => {
        const row = btn.closest(".editor-alliance-row");
        if (!row || !WOD.removeAlliance) return;
        WOD.removeAlliance(parseInt(row.getAttribute("data-ally-a"), 10), parseInt(row.getAttribute("data-ally-b"), 10));
        renderAlliancePanel();
        editorPushSnapshot();
      });
    });
  }

  function wireAlliancePanel(root) {
    const app = root || document.getElementById("mapEditorApp");
    if (!app || app.dataset.allianceWired === "1") return;
    app.dataset.allianceWired = "1";
    const add = document.getElementById("editorAllianceAdd");
    if (!add) return;
    add.addEventListener("click", () => {
      const a = parseInt(document.getElementById("editorAllianceA").value, 10);
      const b = parseInt(document.getElementById("editorAllianceB").value, 10);
      if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return;
      if (WOD.addAlliance) WOD.addAlliance(a, b);
      renderAlliancePanel();
      editorPushSnapshot();
    });
  }

  function wireMapBrowserPager() {
    const prev = document.getElementById("mapBrowserPrev");
    const next = document.getElementById("mapBrowserNext");
    if (prev && !prev.dataset.wiredMapPager) {
      prev.dataset.wiredMapPager = "1";
      prev.addEventListener("click", () => {
        state.mapBrowserPage = Math.max(0, (state.mapBrowserPage | 0) - 1);
        renderMapBrowser();
      });
    }
    if (next && !next.dataset.wiredMapPager) {
      next.dataset.wiredMapPager = "1";
      next.addEventListener("click", () => {
        state.mapBrowserPage = (state.mapBrowserPage | 0) + 1;
        renderMapBrowser();
      });
    }
  }

  function wireFactionEconomyPanel(root) {
    const app = root || document.getElementById("mapEditorApp");
    if (!app || app.dataset.factionEcoWired === "1") return;
    app.dataset.factionEcoWired = "1";
    const fac = document.getElementById("editorEconomyFaction");
    const col = document.getElementById("editorEconomyColor");
    const cash = document.getElementById("editorEconomyCash");
    const mpIn = document.getElementById("editorEconomyMp");
    if (fac) {
      fac.addEventListener("change", () => {
        state.factionEconomySlot = parseInt(fac.value, 10) || 1;
        pullFactionEconomyInputsFromGame();
      });
    }
    if (col) {
      col.addEventListener("input", () => {
        applyFactionEconomyColorFromPicker();
        refreshEconomyFactionSelectStyles();
        syncEditorOwnerSwatch();
        syncTerritoryOwnerSwatch();
        scheduleEditorRender();
      });
      col.addEventListener("change", () => {
        rebuildOwnerSelect();
        scheduleEditorRender();
        editorPushSnapshot();
      });
    }
    const onFundsChange = () => {
      pushFactionEconomyNumbersToGame();
      renderFactionBalanceChart();
      editorPushSnapshot();
    };
    if (cash) cash.addEventListener("change", onFundsChange);
    if (mpIn) mpIn.addEventListener("change", onFundsChange);
    const lumberIn = document.getElementById("editorEconomyLumber");
    if (lumberIn) lumberIn.addEventListener("change", onFundsChange);
  }

  function hexesForBrush(centerHex) {
    if (!centerHex || !WOD.gameData.hexes) return [];
    const scale = Math.max(1, Math.min(EDITOR_BRUSH_SCALE_MAX, state.brushSize | 0));
    const ring = scale - 1;
    const out = [];
    for (const pt of hexesInHexDisk(centerHex.q, centerHex.r, ring)) {
      const h = WOD.gameData.hexes[`${pt.q},${pt.r}`];
      if (h) out.push(h);
    }
    return out.length ? out : [centerHex];
  }

  function paintUsesBrush(tool) {
    return tool === "paint" || tool === "erase" || tool === "territory";
  }

  function syncBrushScaleControls(root) {
    const r = root || document.getElementById("mapEditorApp");
    if (!r) return;
    const scale = Math.max(1, Math.min(EDITOR_BRUSH_SCALE_MAX, state.brushSize | 0));
    state.brushSize = scale;
    const slider = r.querySelector("#editorBrushSize");
    if (slider) {
      slider.value = String(scale);
      slider.setAttribute("aria-valuenow", String(scale));
    }
    r.querySelectorAll("[data-brush-scale]").forEach(btn => {
      const n = parseInt(btn.dataset.brushScale, 10);
      btn.classList.toggle("active", n === scale);
    });
  }

  /** Axial hex disk (hex distance ≤ R); avoids WOD.getHexesInRadius which uses Euclidean dq,dr (wrong on hex grids). */
  function hexesInHexDisk(cq, cr, R) {
    const coords = [];
    for (let dq = -R; dq <= R; dq++) {
      const drMin = Math.max(-R, -dq - R);
      const drMax = Math.min(R, -dq + R);
      for (let dr = drMin; dr <= drMax; dr++) coords.push({ q: cq + dq, r: cr + dr });
    }
    return coords;
  }

  function syncEditorTerritoryOverlayDefault() {
    if (!window.WOD || !WOD.gameData) return;
    if (!WOD.gameData.layers) WOD.gameData.layers = {};
    WOD.gameData.layers.territory = false;
    WOD.gameData.layers.cities = false;
    markEditorMapChanged();
    refreshEditorGameplayLayerButtons();
  }

  function factionOwnerSelectHtml(selectedOwner, opt) {
    const cols = factionPalette();
    const cap = state.maxFactionSlots;
    const neutralLabel = opt && typeof opt.neutralLabel === "string" ? opt.neutralLabel : "Neutral";
    const factionLabel =
      typeof (opt && opt.factionOptionLabel) === "function"
        ? opt.factionOptionLabel
        : (i) => `Faction ${i}`;
    let cur = parseInt(selectedOwner, 10);
    if (!Number.isFinite(cur)) cur = 0;
    cur = Math.max(0, Math.min(cur, cap));
    let html = `<option value="0" style="background:#5c6f82;color:#fff;font-weight:700"${cur === 0 ? " selected" : ""}>${neutralLabel}</option>`;
    for (let i = 1; i <= cap; i++) {
      const col = cols[i] || "#cccccc";
      const label = String(factionLabel(i));
      html += `<option value="${i}" style="background:${col};color:#061208;font-weight:700"${cur === i ? " selected" : ""}>${label}</option>`;
    }
    return html;
  }

  function wireSelectionFactionControls() {
    const fos = document.getElementById("selOwnerFaction");
    const sw = document.getElementById("selOwnerFactionSwatch");
    if (!fos || !sw) return;
    const syncSwatch = () => {
      const v = parseInt(fos.value, 10) || 0;
      sw.style.background = factionSwatchBg(v);
    };
    fos.addEventListener("change", syncSwatch);
    syncSwatch();
  }

  function refreshEditorGameplayLayerButtons() {
    const app = document.getElementById("mapEditorApp");
    if (!app || !window.WOD || !WOD.gameData || !WOD.gameData.layers) return;
    const L = WOD.gameData.layers;
    app.querySelectorAll("[data-gl]").forEach(btn => {
      const key = btn.dataset.gl;
      if (!key || L[key] === undefined) return;
      btn.classList.toggle("active", !!L[key]);
    });
  }

  window.refreshEditorGameplayLayerButtons = refreshEditorGameplayLayerButtons;

  function unitStub(type, owner) {
    const o = Math.max(0, parseInt(owner, 10));
    const cap = Math.max(1, state.maxFactionSlots || editorMaxPlayerSlots());
    const base = {
      type,
      owner: o <= 0 ? 1 : Math.min(o, cap),
      name: "",
      target: null,
      selected: false,
      shake: 0,
    };
    if(WOD.specialistStats?.(type))return {...base,...WOD.specialistStats(type)};
    if(type==="transport"||type==="supply")return {...base,hp:50,maxHp:50,speed:22,damage:2,range:50,attackCooldown:2,manpower:500,maxManpower:500,tanks:0,maxTanks:0,radius:16};
    if (type === "light") {
      return { ...base, hp: 100, maxHp: 100, speed: 15, damage: 8, range: 50, manpower: 1000, maxManpower: 1000, tanks: 0, maxTanks: 0, radius: 12 };
    }
    if (type === "marine") {
      return { ...base, hp: 100, maxHp: 100, speed: 15, damage: 8, range: 50, manpower: 1000, maxManpower: 1000, tanks: 0, maxTanks: 0, radius: 12 };
    }
    if (type === "heavy") {
      return { ...base, hp: 300, maxHp: 300, speed: 10, damage: 18, range: 50, manpower: 5000, maxManpower: 5000, tanks: 500, maxTanks: 500, radius: 16 };
    }
    return { ...base, hp: 400, maxHp: 400, speed: 25, damage: 18, range: 80, manpower: 2000, maxManpower: 2000, tanks: 0, maxTanks: 0, radius: 20 };
  }

  function renderUnitChipCanvas(chip, type, owner) {
    if (!window.WOD || typeof WOD.drawEditorUnitAtScreen !== "function") return;
    let c = chip.querySelector(".unit-chip-canvas");
    if (!c) {
      c = document.createElement("canvas");
      c.className = "unit-chip-canvas";
      c.width = 64;
      c.height = 64;
      chip.insertBefore(c, chip.firstChild);
    }
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    const u = unitStub(type, owner);
    WOD.drawEditorUnitAtScreen(ctx, c.width / 2, c.height / 2, 1.45, u);
  }

  function rebuildUnitPalette() {
    const el = document.getElementById("editorUnitPalette");
    if (!el || !window.WOD) return;
    const cols = factionPalette();
    const owner = Math.max(1, Math.min(state.owner || 1, state.maxFactionSlots));
    const types = [
      ["light", "Infantry"],
      ["motorized", wodSpecialistLabel("motorized",WOD.gameData.gamePeriod)],["mountaineer", wodSpecialistLabel("mountaineer",WOD.gameData.gamePeriod)],
      ["marine", "Marines"],
      ["heavy", "Armor"],
      ["ship", "Ship"],
      ["transport", "Transport"],
      ["supply", "Supply ship"],
    ];
    el.innerHTML = types.map(([t, lab]) => {
      const col = cols[owner] || "#fff";
      return `
      <div class="unit-chip" draggable="true" role="button" tabindex="0" aria-label="Place ${lab}" data-unit-type="${t}" data-unit-owner="${owner}"
           style="--chip-faction:${col}">
        <span class="unit-chip-meta">
          <span class="unit-chip-title">${lab}</span>
          <span class="unit-chip-sub">Tap or drag to place</span>
        </span>
      </div>`;
    }).join("");

    el.querySelectorAll(".unit-chip").forEach(chip => {
      const t = chip.dataset.unitType;
      const o = parseInt(chip.dataset.unitOwner, 10);
      renderUnitChipCanvas(chip, t, o);
      chip.addEventListener("click", () => {
        state.placeUnitType = t;
        state.tool = "unit";
        const select = document.getElementById("editorPlaceUnitType");
        if (select) select.value = t;
        document.querySelectorAll("#mapEditorApp [data-tool]").forEach(b => b.classList.toggle("active", b.dataset.tool === "unit"));
        syncTerritoryOwnerUi();
        scheduleEditorRender();
      });
      chip.addEventListener("keydown", ev => {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); chip.click(); }
      });
      chip.addEventListener("dragstart", ev => {
        const payload = JSON.stringify({ type: t, owner: o });
        ev.dataTransfer.setData("application/x-wod-unit", payload);
        ev.dataTransfer.setData("text/plain", payload);
        ev.dataTransfer.effectAllowed = "copy";
        chip.classList.add("dragging");
      });
      chip.addEventListener("dragend", () => chip.classList.remove("dragging"));
    });
  }

  function renderEditorSaveDialogList() {
    const list = document.getElementById("editorSaveList");
    const overBtn = document.getElementById("editorSaveOverwriteBtn");
    const pager = document.getElementById("editorSavePager");
    const pageLabel = document.getElementById("editorSavePageLabel");
    const prevBtn = document.getElementById("editorSavePagePrev");
    const nextBtn = document.getElementById("editorSavePageNext");
    if (!list) return;
    list.textContent = "";
    state.editorSaveSelectedId = null;
    if (overBtn) {
      overBtn.disabled = true;
      overBtn.setAttribute("disabled", "disabled");
    }
    const maps = typeof window.wodGetSavedMapsList === "function" ? window.wodGetSavedMapsList() : [];
    if (maps.length === 0) {
      if (pager) pager.hidden = true;
      list.innerHTML = `<div class="editor-hint" style="margin:0">No maps in your library yet — use <strong>Save as new</strong> below.</div>`;
      return;
    }
    const pag = savedMapsPagination(state.editorSaveListPage, maps.length);
    state.editorSaveListPage = pag.page;
    const pageMaps = maps.slice(pag.start, pag.end);
    if (pager) {
      pager.hidden = false;
      if (pageLabel) pageLabel.textContent = `Page ${pag.page + 1} / ${pag.totalPages} (${maps.length} saves)`;
      if (prevBtn) {
        prevBtn.disabled = pag.page <= 0;
        prevBtn.toggleAttribute("disabled", pag.page <= 0);
      }
      if (nextBtn) {
        const last = pag.page >= pag.totalPages - 1;
        nextBtn.disabled = last;
        nextBtn.toggleAttribute("disabled", last);
      }
    }
    for (const m of pageMaps) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "editor-save-row";
      row.dataset.mapId = m.id || "";
      const img = document.createElement("img");
      img.alt = "";
      img.src =
        typeof window.wodSavedMapThumbUrl === "function"
          ? window.wodSavedMapThumbUrl(m, 72, 44)
          : m.thumb || m.thumbnail || "";
      const mid = document.createElement("div");
      const t = document.createElement("div");
      t.className = "editor-save-name";
      t.textContent = m.name || "Map";
      const meta = document.createElement("div");
      meta.className = "editor-save-meta";
      meta.textContent = new Date(m.savedAt || m.date || Date.now()).toLocaleString();
      mid.appendChild(t);
      mid.appendChild(meta);
      row.appendChild(img);
      row.appendChild(mid);
      row.addEventListener("click", () => {
        list.querySelectorAll(".editor-save-row").forEach((r) => r.classList.remove("selected"));
        row.classList.add("selected");
        state.editorSaveSelectedId = m.id || null;
        if (overBtn) {
          const ok = !!state.editorSaveSelectedId;
          overBtn.disabled = !ok;
          if (ok) overBtn.removeAttribute("disabled");
          else overBtn.setAttribute("disabled", "disabled");
        }
      });
      list.appendChild(row);
    }
  }

  function showEditorSaveDialog() {
    ensureEditorDom();
    const ov = document.getElementById("editorSaveOverlay");
    const nameIn = document.getElementById("editorSaveNewName");
    if (!ov) return;
    const defTitle = "Custom Map " + new Date().toLocaleTimeString();
    if (nameIn) nameIn.value = defTitle;
    state.editorSaveListPage = 0;
    renderEditorSaveDialogList();
    ov.classList.remove("hidden");
    ov.setAttribute("aria-hidden", "false");
  }

  function hideEditorSaveDialog() {
    const ov = document.getElementById("editorSaveOverlay");
    if (!ov) return;
    ov.classList.add("hidden");
    ov.setAttribute("aria-hidden", "true");
    state.editorSaveSelectedId = null;
  }

  function wireEditorSaveDialog() {
    const cancel = document.getElementById("editorSaveCancelBtn");
    const asNew = document.getElementById("editorSaveAsNewBtn");
    const over = document.getElementById("editorSaveOverwriteBtn");
    if (cancel) cancel.addEventListener("click", () => hideEditorSaveDialog());
    const sp = document.getElementById("editorSavePagePrev");
    const sn = document.getElementById("editorSavePageNext");
    if (sp && !sp.dataset.wiredSavePager) {
      sp.dataset.wiredSavePager = "1";
      sp.addEventListener("click", () => {
        state.editorSaveListPage = Math.max(0, (state.editorSaveListPage | 0) - 1);
        renderEditorSaveDialogList();
      });
    }
    if (sn && !sn.dataset.wiredSavePager) {
      sn.dataset.wiredSavePager = "1";
      sn.addEventListener("click", () => {
        state.editorSaveListPage = (state.editorSaveListPage | 0) + 1;
        renderEditorSaveDialogList();
      });
    }
    const doSavePayload = () => {
      if (!window.WOD || typeof WOD.exportMapData !== "function") return null;
      commitScenarioForm();
      const mapData = WOD.exportMapData();
      let thumb;
      try {
        if (state.open) {
          const c = document.getElementById("editorCanvas");
          if (c) thumb = c.toDataURL("image/png");
        }
      } catch (_) {
        thumb = undefined;
      }
      if (!thumb && typeof window.wodMapDataToThumbnailDataUrl === "function") {
        try {
          thumb = window.wodMapDataToThumbnailDataUrl(mapData, 280, 168);
        } catch (_) {
          thumb = undefined;
        }
      }
      return { mapData, thumb: thumb || undefined };
    };
    if (asNew) {
      asNew.addEventListener("click", () => {
        const nameIn = document.getElementById("editorSaveNewName");
        const name = (nameIn && nameIn.value.trim()) || "Custom Map " + new Date().toLocaleTimeString();
        const p = doSavePayload();
        if (!p) return;
        if (typeof window.wodSaveMapToLibraryWithName === "function") {
          if (!window.wodSaveMapToLibraryWithName(name, p)) return;
        }
        hideEditorSaveDialog();
        refreshSavedMapsUisAfterNewSave();
        if (typeof window.showNotification === "function") window.showNotification("Map saved to library.");
      });
    }
    if (over) {
      over.addEventListener("click", () => {
        if (!state.editorSaveSelectedId) return;
        const p = doSavePayload();
        if (!p) return;
        const nameIn = document.getElementById("editorSaveNewName");
        const name = nameIn && nameIn.value.trim();
        if (typeof window.wodOverwriteSavedMapById === "function") {
          if (!window.wodOverwriteSavedMapById(state.editorSaveSelectedId, { ...p, name: name || undefined })) return;
        }
        hideEditorSaveDialog();
        refreshSavedMapsUisAfterNewSave();
        if (typeof window.showNotification === "function") window.showNotification("Map updated in library.");
      });
    }
  }

  function ensureGameMission() {
    if (!window.WOD || !WOD.gameData) return wodDefaultMissionShape();
    if (!WOD.gameData.mission || typeof WOD.gameData.mission !== "object")
      WOD.gameData.mission = wodDefaultMissionShape();
    if (!Array.isArray(WOD.gameData.mission.events)) WOD.gameData.mission.events = [];
    if (!WOD.gameData.mission.victoryMode) WOD.gameData.mission.victoryMode = "domination";
    return WOD.gameData.mission;
  }

  const MISSION_VICTORY_HINTS = {
    domination: "Capture every enemy-held city.",
    annihilation: "Eliminate all enemy combat units (convoys excluded).",
  };

  function wodDefaultMissionShape() {
    return { version: 1, title: "", victoryMode: "domination", events: [] };
  }

  function missionEventTriggerSummary(evt) {
    if (!evt || !evt.trigger) return "Timer";
    const t = evt.trigger.type || "timer";
    if (t === "troops_killed") return "Kill " + (evt.trigger.count || "?") + " troops";
    if (t === "time_survived") return "Survive " + (evt.trigger.seconds ?? "?") + "s";
    if (t === "sites_built") return "Resource buildings: " + (evt.trigger.count || "?");
    if (t === "convoys_captured") return "Convoys captured: " + (evt.trigger.count || "?");
    return "After " + (evt.trigger.seconds ?? "?") + "s";
  }

  function missionEventChipLabel(evt, index) {
    const name = (evt && evt.name) ? evt.name : "Event " + (index + 1);
    return (index + 1) + ". " + name + " — " + missionEventTriggerSummary(evt);
  }

  function newMissionEventId() {
    return "evt_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 999);
  }

  function defaultMissionEvent() {
    return {
      id: newMissionEventId(),
      name: "New event",
      once: true,
      trigger: { type: "timer", seconds: 120 },
      popup: { title: "Intel report", body: "Enemy reserves are moving toward the front.", style: "briefing", kicker: "" },
      reinforcements: [],
      pathOrders: [],
    };
  }

  function missionMarkerDragPayload(kind, index) {
    return JSON.stringify({ kind, index: index != null ? (index | 0) : -1 });
  }

  function wireMissionMarkerChip(chip) {
    if (!chip || chip.dataset.missionMarkerWired === "1") return;
    chip.dataset.missionMarkerWired = "1";
    chip.addEventListener("dragstart", ev => {
      const kind = chip.dataset.missionMarker || "spawn";
      const idx = chip.dataset.reinfIndex != null ? parseInt(chip.dataset.reinfIndex, 10)
        : chip.dataset.pathIndex != null ? parseInt(chip.dataset.pathIndex, 10) : -1;
      ev.dataTransfer.setData("application/x-wod-mission-marker", missionMarkerDragPayload(kind, idx));
      ev.dataTransfer.effectAllowed = "copy";
      chip.classList.add("dragging");
    });
    chip.addEventListener("dragend", () => chip.classList.remove("dragging"));
  }

  function clearMissionMapPick() {
    state.missionMapPick = null;
    const canvas = document.getElementById("editorCanvas");
    if (canvas) canvas.classList.remove("editor-mission-pick-active");
    const hint = document.getElementById("editorMissionMapPickHint");
    if (hint) hint.classList.add("hidden");
    const cancelPick = document.getElementById("editorMissionCancelPick");
    if (cancelPick) cancelPick.classList.add("hidden");
  }

  function startMissionMapPick(spec) {
    state.missionMapPick = spec || null;
    const canvas = document.getElementById("editorCanvas");
    const hint = document.getElementById("editorMissionMapPickHint");
    if (!spec) {
      clearMissionMapPick();
      return;
    }
    if (canvas) canvas.classList.add("editor-mission-pick-active");
    if (hint) {
      hint.classList.remove("hidden");
      hint.textContent = spec.kind === "path"
        ? "Click the map to set the path destination for this order."
        : "Click the map to set the reinforcement spawn point.";
    }
    const cancelPick = document.getElementById("editorMissionCancelPick");
    if (cancelPick) cancelPick.classList.remove("hidden");
    scheduleEditorRender();
  }

  function applyMissionCoordsToReinf(evt, reinfIndex, x, y) {
    if (!evt) return;
    if (!evt.reinforcements) evt.reinforcements = [];
    while (evt.reinforcements.length <= reinfIndex) {
      evt.reinforcements.push({ owner: 2, type: "light", count: 4, anchor: "coords", x: 0, y: 0 });
    }
    const rep = evt.reinforcements[reinfIndex];
    rep.anchor = "coords";
    rep.x = x;
    rep.y = y;
  }

  function applyMissionCoordsToPath(evt, pathIndex, x, y) {
    if (!evt) return;
    if (!evt.pathOrders) evt.pathOrders = [];
    while (evt.pathOrders.length <= pathIndex) {
      evt.pathOrders.push({ owner: 2, scope: "all", x: 0, y: 0 });
    }
    const po = evt.pathOrders[pathIndex];
    po.x = x;
    po.y = y;
  }

  function applyMissionMarkerAtWorldPos(data, pos) {
    const m = ensureGameMission();
    const evt = m.events[state.missionEventIndex];
    if (!evt || !pos) return false;
    const hex = nearestHex(pos);
    const x = hex ? hex.x : pos.x;
    const y = hex ? hex.y : pos.y;
    const kind = data && data.kind ? data.kind : "spawn";
    let index = data && data.index != null ? (data.index | 0) : -1;
    if (kind === "spawn") {
      if (index < 0) index = 0;
      applyMissionCoordsToReinf(evt, index, x, y);
      renderMissionReinforcementRows(evt);
    } else {
      if (index < 0) index = (evt.pathOrders && evt.pathOrders.length) ? evt.pathOrders.length - 1 : 0;
      applyMissionCoordsToPath(evt, index, x, y);
      renderMissionPathOrderRows(evt);
    }
    markEditorMapChanged();
    scheduleEditorRender();
    editorPushSnapshot();
    state.editorGestureMutatedMap = false;
    return true;
  }

  function handleMissionMapPickClick(pos) {
    const pick = state.missionMapPick;
    if (!pick) return false;
    applyMissionMarkerAtWorldPos(
      { kind: pick.kind, index: pick.kind === "spawn" ? (pick.reinfIndex | 0) : (pick.pathIndex | 0) },
      pos,
    );
    clearMissionMapPick();
    return true;
  }

  function readMissionVictoryFromForm() {
    const m = ensureGameMission();
    const sel = document.getElementById("editorMissionVictoryMode");
    m.victoryMode = sel && sel.value === "annihilation" ? "annihilation" : "domination";
    return m.victoryMode;
  }

  function syncMissionVictoryHint(root) {
    const r = root || document.getElementById("mapEditorApp");
    if (!r) return;
    const hint = r.querySelector("#editorMissionVictoryHint");
    const sel = r.querySelector("#editorMissionVictoryMode");
    if (!hint || !sel) return;
    const mode = sel.value === "annihilation" ? "annihilation" : "domination";
    hint.textContent = MISSION_VICTORY_HINTS[mode] || "";
  }

  function fillMissionVictoryForm(m) {
    const root = document.getElementById("mapEditorApp");
    if (!root || !m) return;
    const sel = root.querySelector("#editorMissionVictoryMode");
    if (sel) sel.value = m.victoryMode === "annihilation" ? "annihilation" : "domination";
    syncMissionVictoryHint(root);
  }

  function readMissionTriggerType(root) {
    const r = root || document.getElementById("mapEditorApp");
    if (!r) return "timer";
    const active = r.querySelector(".editor-mission-trig-btn.active");
    return active ? active.dataset.trigType || "timer" : "timer";
  }

  function syncMissionTriggerFieldVisibility(root) {
    const r = root || document.getElementById("mapEditorApp");
    if (!r) return;
    const type = readMissionTriggerType(r);
    const secRow = r.querySelector("#editorMissionTrigSecondsRow");
    const killRow = r.querySelector("#editorMissionTrigKillsRow");
    const econRow = r.querySelector("#editorMissionTrigEconRow");
    const econ = type === "sites_built" || type === "convoys_captured";
    const hint = r.querySelector("#editorMissionTrigHint");
    if (secRow) secRow.style.display = type === "troops_killed" || econ ? "none" : "";
    if (killRow) killRow.style.display = type === "troops_killed" ? "" : "none";
    if (econRow) econRow.style.display = econ ? "" : "none";
    const econLabel = r.querySelector("#editorMissionTrigEconLabel");
    if (econLabel) econLabel.textContent = type === "convoys_captured" ? "Convoys" : "Buildings";
    if (hint) {
      if (type === "troops_killed") hint.textContent = "Fires when the player has eliminated this many enemy troops since the match began.";
      else if (type === "sites_built") hint.textContent = "Fires when the player has this many mines, brickworks and salt works built and working.";
      else if (type === "convoys_captured") hint.textContent = "Fires when the player has captured this many enemy convoys since the match began.";
      else if (type === "time_survived") hint.textContent = "Fires after this many in-game seconds only if the player still has units or cities.";
      else hint.textContent = "Fires once this many in-game seconds have passed, whether or not the player is still alive.";
    }
    r.querySelectorAll(".editor-mission-trig-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.trigType === type);
    });
  }

  function setMissionTriggerType(root, type) {
    const r = root || document.getElementById("mapEditorApp");
    if (!r) return;
    r.querySelectorAll(".editor-mission-trig-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.trigType === type);
    });
    syncMissionTriggerFieldVisibility(r);
  }

  function readMissionEventFromForm() {
    const root = document.getElementById("mapEditorApp");
    if (!root) return null;
    const m = ensureGameMission();
    const idx = state.missionEventIndex | 0;
    const evt = m.events[idx];
    if (!evt) return null;
    const nameEl = root.querySelector("#editorMissionEvtName");
    const secEl = root.querySelector("#editorMissionTrigSeconds");
    const killEl = root.querySelector("#editorMissionTrigKills");
    const styleEl = root.querySelector("#editorMissionPopupStyle");
    const titleEl = root.querySelector("#editorMissionPopupTitle");
    const bodyEl = root.querySelector("#editorMissionPopupBody");
    const onceEl = root.querySelector("#editorMissionOnce");
    evt.name = nameEl ? String(nameEl.value || "").trim().slice(0, 64) || "Event" : evt.name;
    const trigType = readMissionTriggerType(root);
    evt.trigger = { type: trigType };
    if (trigType === "troops_killed") {
      evt.trigger.count = Math.max(1, parseInt(killEl && killEl.value, 10) || 100);
    } else if (trigType === "sites_built" || trigType === "convoys_captured") {
      const econEl = root.querySelector("#editorMissionTrigEconCount");
      evt.trigger.count = Math.max(1, Math.min(99, parseInt(econEl && econEl.value, 10) || 1));
    } else {
      const seconds=parseFloat(secEl&&secEl.value);
      evt.trigger.seconds=Number.isFinite(seconds)?Math.max(0,seconds):60;
    }
    evt.popup = evt.popup || {};
    evt.popup.style = styleEl ? styleEl.value : "briefing";
    evt.popup.title = titleEl ? String(titleEl.value || "").slice(0, 80) : "";
    evt.popup.body = bodyEl ? String(bodyEl.value || "").slice(0, 1200) : "";
    evt.once = onceEl ? !!onceEl.checked : true;
    // supplies for one side when the event fires
    const num = sel => Math.max(0, Math.min(1000000, parseInt((root.querySelector(sel) || {}).value, 10) || 0));
    const grant = { owner: Math.max(1, parseInt((root.querySelector("#editorMissionGrantOwner") || {}).value, 10) || 1),
      money: num("#editorMissionGrantMoney"), manpower: num("#editorMissionGrantMp"), lumber: num("#editorMissionGrantLumber") };
    if (grant.money || grant.manpower || grant.lumber) evt.grant = grant; else delete evt.grant;
    return evt;
  }

  function fillMissionGrantForm(evt) {
    const root = document.getElementById("mapEditorApp");
    if (!root) return;
    const g = (evt && evt.grant) || {};
    const owner = root.querySelector("#editorMissionGrantOwner");
    if (owner) {
      const opts = [];
      for (let o = 1; o <= state.maxFactionSlots; o++) opts.push(`<option value="${o}"${(g.owner || 1) === o ? " selected" : ""}>Faction ${o}</option>`);
      owner.innerHTML = opts.join("");
    }
    for (const [sel, v] of [["#editorMissionGrantMoney", g.money], ["#editorMissionGrantMp", g.manpower], ["#editorMissionGrantLumber", g.lumber]]) {
      const el = root.querySelector(sel);
      if (el) el.value = String(v || 0);
    }
  }

  function renderMissionReinforcementRows(evt) {
    const host = document.getElementById("editorMissionReinfList");
    if (!host) return;
    host.innerHTML = "";
    const reps = (evt && evt.reinforcements) || [];
    const cap = state.maxFactionSlots;
    reps.forEach((rep, ri) => {
      const row = document.createElement("div");
      row.className = "editor-mission-reinf";
      row.dataset.reinfIndex = String(ri);
      const ownerOpts = [];
      for (let o = 1; o <= cap; o++) ownerOpts.push(`<option value="${o}"${rep.owner === o ? " selected" : ""}>Faction ${o}</option>`);
      row.innerHTML = `
        <div class="editor-row"><label>Owner</label><select class="editor-mission-reinf-owner">${ownerOpts.join("")}</select></div>
        <div class="editor-row"><label>Unit</label>
          <select class="editor-mission-reinf-type">
            <option value="light"${rep.type === "light" ? " selected" : ""}>Infantry</option>
            <option value="motorized"${rep.type === "motorized" ? " selected" : ""}>${wodSpecialistLabel("motorized",WOD.gameData.gamePeriod)}</option><option value="mountaineer"${rep.type === "mountaineer" ? " selected" : ""}>${wodSpecialistLabel("mountaineer",WOD.gameData.gamePeriod)}</option><option value="marine"${rep.type === "marine" ? " selected" : ""}>Marines</option>
            <option value="heavy"${rep.type === "heavy" ? " selected" : ""}>Armor</option>
            <option value="ship"${rep.type === "ship" ? " selected" : ""}>Ship</option><option value="transport"${rep.type === "transport" ? " selected" : ""}>Transport</option><option value="supply"${rep.type === "supply" ? " selected" : ""}>Supply ship</option>
          </select>
        </div>
        <div class="editor-row"><label>Count</label><input type="number" class="editor-mission-reinf-count" min="1" max="48" step="1" value="${rep.count || 1}" /></div>
        <div class="editor-row"><label>Spawn at</label>
          <select class="editor-mission-reinf-anchor">
            <option value="enemy_city"${rep.anchor === "enemy_city" ? " selected" : ""}>Enemy city</option>
            <option value="player_city"${rep.anchor === "player_city" ? " selected" : ""}>Player city</option>
            <option value="faction_city"${rep.anchor === "faction_city" ? " selected" : ""}>Faction city</option>
            <option value="map_center"${rep.anchor === "map_center" ? " selected" : ""}>Map center</option>
            <option value="coords"${rep.anchor === "coords" ? " selected" : ""}>Map coords</option>
          </select>
        </div>
        <div class="editor-mission-reinf-coords"${rep.anchor === "coords" ? "" : ' style="display:none"'}>
          <div class="editor-row"><label>Map position</label>
            <span class="editor-mission-coord-tools">
              <input type="number" class="editor-mission-reinf-x" step="1" value="${rep.x != null ? rep.x : 0}" title="World X" />
              <input type="number" class="editor-mission-reinf-y" step="1" value="${rep.y != null ? rep.y : 0}" title="World Y" />
            </span>
          </div>
          <div class="editor-mission-marker-actions">
            <button type="button" class="editor-btn editor-mission-pick-spawn">Pick on map</button>
            <div class="mission-marker-chip" draggable="true" data-mission-marker="spawn" data-reinf-index="${ri}" title="Drag onto map">Drag spawn</div>
          </div>
        </div>
        <div class="editor-mission-reinf-actions"><button type="button" class="editor-btn editor-mission-reinf-del">Remove</button></div>`;
      host.appendChild(row);
      const anchorSel = row.querySelector(".editor-mission-reinf-anchor");
      const coordsRow = row.querySelector(".editor-mission-reinf-coords");
      if (anchorSel && coordsRow) {
        anchorSel.addEventListener("change", () => {
          coordsRow.style.display = anchorSel.value === "coords" ? "" : "none";
          if (anchorSel.value === "coords") scheduleEditorRender();
        });
      }
      const pickBtn = row.querySelector(".editor-mission-pick-spawn");
      if (pickBtn) {
        pickBtn.addEventListener("click", () => {
          readMissionReinforcementsFromDom(evt);
          if (anchorSel) anchorSel.value = "coords";
          coordsRow.style.display = "";
          startMissionMapPick({ kind: "spawn", reinfIndex: ri });
        });
      }
      row.querySelectorAll(".mission-marker-chip").forEach(wireMissionMarkerChip);
      row.querySelectorAll(".editor-mission-reinf-x, .editor-mission-reinf-y").forEach(inp => {
        inp.addEventListener("change", () => scheduleEditorRender());
      });
      const del = row.querySelector(".editor-mission-reinf-del");
      if (del) {
        del.addEventListener("click", () => {
          readMissionReinforcementsFromDom(evt);
          evt.reinforcements.splice(ri, 1);
          renderMissionReinforcementRows(evt);
          scheduleEditorRender();
          editorPushSnapshot();
        });
      }
    });
  }

  function readMissionReinforcementsFromDom(evt) {
    if (!evt) return;
    const host = document.getElementById("editorMissionReinfList");
    if (!host) return;
    const out = [];
    host.querySelectorAll(".editor-mission-reinf").forEach(row => {
      const owner = parseInt((row.querySelector(".editor-mission-reinf-owner") || {}).value, 10) || 2;
      const type = (row.querySelector(".editor-mission-reinf-type") || {}).value || "light";
      const count = Math.max(1, Math.min(48, parseInt((row.querySelector(".editor-mission-reinf-count") || {}).value, 10) || 1));
      const anchor = (row.querySelector(".editor-mission-reinf-anchor") || {}).value || "enemy_city";
      const spec = { owner, type, count, anchor };
      if (anchor === "coords") {
        spec.x = parseFloat((row.querySelector(".editor-mission-reinf-x") || {}).value) || 0;
        spec.y = parseFloat((row.querySelector(".editor-mission-reinf-y") || {}).value) || 0;
      }
      out.push(spec);
    });
    evt.reinforcements = out;
  }

  function renderMissionPathOrderRows(evt) {
    const host = document.getElementById("editorMissionPathList");
    if (!host) return;
    host.innerHTML = "";
    const orders = (evt && evt.pathOrders) || [];
    const cap = state.maxFactionSlots;
    orders.forEach((po, pi) => {
      const row = document.createElement("div");
      row.className = "editor-mission-path";
      row.dataset.pathIndex = String(pi);
      const ownerOpts = [];
      for (let o = 1; o <= cap; o++) ownerOpts.push(`<option value="${o}"${po.owner === o ? " selected" : ""}>Faction ${o}</option>`);
      row.innerHTML = `
        <div class="editor-row"><label>Faction</label><select class="editor-mission-path-owner">${ownerOpts.join("")}</select></div>
        <div class="editor-row"><label>Units</label>
          <select class="editor-mission-path-scope">
            <option value="all"${po.scope !== "reinforcements" ? " selected" : ""}>All faction units</option>
            <option value="reinforcements"${po.scope === "reinforcements" ? " selected" : ""}>Reinforcements from this event</option>
          </select>
        </div>
        <div class="editor-row"><label>Destination</label>
          <span class="editor-mission-coord-tools">
            <input type="number" class="editor-mission-path-x" step="1" value="${po.x != null ? po.x : 0}" title="World X" />
            <input type="number" class="editor-mission-path-y" step="1" value="${po.y != null ? po.y : 0}" title="World Y" />
          </span>
        </div>
        <div class="editor-mission-marker-actions">
          <button type="button" class="editor-btn editor-mission-pick-path">Pick on map</button>
          <div class="mission-marker-chip mission-marker-chip-path" draggable="true" data-mission-marker="path" data-path-index="${pi}" title="Drag onto map">Drag target</div>
        </div>
        <div class="editor-mission-reinf-actions"><button type="button" class="editor-btn editor-mission-path-del">Remove</button></div>`;
      host.appendChild(row);
      const pickBtn = row.querySelector(".editor-mission-pick-path");
      if (pickBtn) {
        pickBtn.addEventListener("click", () => {
          readMissionPathOrdersFromDom(evt);
          startMissionMapPick({ kind: "path", pathIndex: pi });
        });
      }
      const del = row.querySelector(".editor-mission-path-del");
      if (del) {
        del.addEventListener("click", () => {
          readMissionPathOrdersFromDom(evt);
          evt.pathOrders.splice(pi, 1);
          renderMissionPathOrderRows(evt);
          scheduleEditorRender();
          editorPushSnapshot();
        });
      }
      row.querySelectorAll(".mission-marker-chip").forEach(wireMissionMarkerChip);
      row.querySelectorAll(".editor-mission-path-x, .editor-mission-path-y").forEach(inp => {
        inp.addEventListener("change", () => scheduleEditorRender());
      });
    });
  }

  function readMissionPathOrdersFromDom(evt) {
    if (!evt) return;
    const host = document.getElementById("editorMissionPathList");
    if (!host) return;
    const out = [];
    host.querySelectorAll(".editor-mission-path").forEach(row => {
      const owner = parseInt((row.querySelector(".editor-mission-path-owner") || {}).value, 10) || 2;
      const scope = (row.querySelector(".editor-mission-path-scope") || {}).value === "reinforcements" ? "reinforcements" : "all";
      const x = parseFloat((row.querySelector(".editor-mission-path-x") || {}).value);
      const y = parseFloat((row.querySelector(".editor-mission-path-y") || {}).value);
      out.push({
        owner,
        scope,
        x: Number.isFinite(x) ? x : 0,
        y: Number.isFinite(y) ? y : 0,
      });
    });
    evt.pathOrders = out;
  }

  function fillMissionEventForm(evt) {
    const root = document.getElementById("mapEditorApp");
    if (!root || !evt) return;
    const titleMission = root.querySelector("#editorMissionTitle");
    const m = ensureGameMission();
    if (titleMission) titleMission.value = m.title || "";
    const nameEl = root.querySelector("#editorMissionEvtName");
    const secEl = root.querySelector("#editorMissionTrigSeconds");
    const killEl = root.querySelector("#editorMissionTrigKills");
    const styleEl = root.querySelector("#editorMissionPopupStyle");
    const titleEl = root.querySelector("#editorMissionPopupTitle");
    const bodyEl = root.querySelector("#editorMissionPopupBody");
    const onceEl = root.querySelector("#editorMissionOnce");
    const trig = evt.trigger || { type: "timer", seconds: 120 };
    if (nameEl) nameEl.value = evt.name || "";
    setMissionTriggerType(root, trig.type || "timer");
    if (secEl) secEl.value = trig.seconds != null ? trig.seconds : 120;
    if (killEl) killEl.value = trig.count != null ? trig.count : 500;
    const econEl = root.querySelector("#editorMissionTrigEconCount");
    if (econEl) econEl.value = trig.count != null && (trig.type === "sites_built" || trig.type === "convoys_captured") ? trig.count : (trig.type === "convoys_captured" ? 3 : 1);
    const pop = evt.popup || {};
    if (styleEl) styleEl.value = pop.style || "briefing";
    if (titleEl) titleEl.value = pop.title || "";
    if (bodyEl) bodyEl.value = pop.body || "";
    if (onceEl) onceEl.checked = evt.once !== false;
    syncMissionTriggerFieldVisibility(root);
    fillMissionGrantForm(evt);
    renderMissionReinforcementRows(evt);
    renderMissionPathOrderRows(evt);
    clearMissionMapPick();
    scheduleEditorRender();
  }

  function renderMissionEventChips(m) {
    const root = document.getElementById("mapEditorApp");
    if (!root) return;
    const chips = root.querySelector("#editorMissionEventChips");
    const nav = root.querySelector("#editorMissionEventNav");
    if (!chips) return;
    chips.innerHTML = "";
    if (!m.events.length) {
      if (nav) nav.textContent = "No scripted events yet";
      return;
    }
    if (state.missionEventIndex >= m.events.length) state.missionEventIndex = m.events.length - 1;
    const idx = state.missionEventIndex | 0;
    if (nav) nav.textContent = "Editing event " + (idx + 1) + " of " + m.events.length;
    m.events.forEach((evt, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "editor-mission-chip" + (i === idx ? " active" : "");
      btn.title = missionEventChipLabel(evt, i);
      btn.innerHTML = "<span class=\"editor-mission-chip-num\">" + (i + 1) + "</span><span class=\"editor-mission-chip-text\">" + missionEventTriggerSummary(evt) + "</span>";
      btn.addEventListener("click", () => {
        readMissionEventFromForm();
        readMissionReinforcementsFromDom(m.events[state.missionEventIndex]);
        readMissionPathOrdersFromDom(m.events[state.missionEventIndex]);
        state.missionEventIndex = i;
        fillMissionEventForm(m.events[i]);
        renderMissionEventChips(m);
        editorPushSnapshot();
      });
      chips.appendChild(btn);
    });
  }

  function renderMissionPanel() {
    const root = document.getElementById("mapEditorApp");
    if (!root || !state.open) return;
    const m = ensureGameMission();
    const titleMission = root.querySelector("#editorMissionTitle");
    if (titleMission && document.activeElement !== titleMission) titleMission.value = m.title || "";
    fillMissionVictoryForm(m);
    // Rendering a loaded/undone scenario must never write the previous form
    // values into its events. Editing handlers and export/save commit explicitly.
    const form = root.querySelector("#editorMissionEventForm");
    if (!m.events.length) {
      state.missionEventIndex = 0;
      if (form) form.style.opacity = "0.45";
      renderMissionEventChips(m);
      return;
    }
    if (state.missionEventIndex >= m.events.length) state.missionEventIndex = m.events.length - 1;
    if (form) form.style.opacity = "1";
    fillMissionEventForm(m.events[state.missionEventIndex]);
    renderMissionEventChips(m);
  }

  function wireMissionPanel(root) {
    const app = root || document.getElementById("mapEditorApp");
    if (!app || app.dataset.missionWired === "1") return;
    app.dataset.missionWired = "1";
    const titleMission = app.querySelector("#editorMissionTitle");
    if (titleMission) {
      titleMission.addEventListener("change", () => {
        const m = ensureGameMission();
        m.title = String(titleMission.value || "").trim().slice(0, 80);
        editorPushSnapshot();
      });
    }
    const victorySel = app.querySelector("#editorMissionVictoryMode");
    if (victorySel) {
      victorySel.addEventListener("change", () => {
        readMissionVictoryFromForm();
        syncMissionVictoryHint(app);
        editorPushSnapshot();
      });
    }
    app.querySelectorAll(".editor-mission-trig-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        setMissionTriggerType(app, btn.dataset.trigType || "timer");
        const m = ensureGameMission();
        const evt = m.events[state.missionEventIndex];
        if (!evt) return;
        readMissionEventFromForm();
        renderMissionEventChips(m);
        editorPushSnapshot();
      });
    });
    const prevEvt = app.querySelector("#editorMissionPrevEvent");
    const nextEvt = app.querySelector("#editorMissionNextEvent");
    if (prevEvt) {
      prevEvt.addEventListener("click", () => {
        const m = ensureGameMission();
        if (!m.events.length) return;
        readMissionEventFromForm();
        readMissionReinforcementsFromDom(m.events[state.missionEventIndex]);
        readMissionPathOrdersFromDom(m.events[state.missionEventIndex]);
        state.missionEventIndex = Math.max(0, state.missionEventIndex - 1);
        fillMissionEventForm(m.events[state.missionEventIndex]);
        renderMissionEventChips(m);
        editorPushSnapshot();
      });
    }
    if (nextEvt) {
      nextEvt.addEventListener("click", () => {
        const m = ensureGameMission();
        if (!m.events.length) return;
        readMissionEventFromForm();
        readMissionReinforcementsFromDom(m.events[state.missionEventIndex]);
        readMissionPathOrdersFromDom(m.events[state.missionEventIndex]);
        state.missionEventIndex = Math.min(m.events.length - 1, state.missionEventIndex + 1);
        fillMissionEventForm(m.events[state.missionEventIndex]);
        renderMissionEventChips(m);
        editorPushSnapshot();
      });
    }
    const commitEvt = () => {
      const m = ensureGameMission();
      const evt = m.events[state.missionEventIndex];
      if (!evt) return;
      readMissionEventFromForm();
      readMissionReinforcementsFromDom(evt);
      readMissionPathOrdersFromDom(evt);
      renderMissionEventChips(m);
      scheduleEditorRender();
      editorPushSnapshot();
    };
    ["#editorMissionEvtName", "#editorMissionTrigSeconds", "#editorMissionTrigKills", "#editorMissionTrigEconCount", "#editorMissionPopupStyle", "#editorMissionPopupTitle", "#editorMissionPopupBody",
      "#editorMissionGrantOwner", "#editorMissionGrantMoney", "#editorMissionGrantMp", "#editorMissionGrantLumber"].forEach(sel => {
      const el = app.querySelector(sel);
      if (el) el.addEventListener("change", commitEvt);
    });
    const bodyEl = app.querySelector("#editorMissionPopupBody");
    if (bodyEl) bodyEl.addEventListener("blur", commitEvt);
    const onceEl = app.querySelector("#editorMissionOnce");
    if (onceEl) onceEl.addEventListener("change", commitEvt);
    const addEvt = app.querySelector("#editorMissionAddEvent");
    if (addEvt) {
      addEvt.addEventListener("click", () => {
        const m = ensureGameMission();
        if (m.events.length) readMissionEventFromForm();
        m.events.push(defaultMissionEvent());
        state.missionEventIndex = m.events.length - 1;
        renderMissionPanel();
        editorPushSnapshot();
      });
    }
    const delEvt = app.querySelector("#editorMissionDelEvent");
    if (delEvt) {
      delEvt.addEventListener("click", () => {
        const m = ensureGameMission();
        if (!m.events.length) return;
        m.events.splice(state.missionEventIndex, 1);
        state.missionEventIndex = Math.max(0, Math.min(state.missionEventIndex, m.events.length - 1));
        renderMissionPanel();
        editorPushSnapshot();
      });
    }
    const addReinf = app.querySelector("#editorMissionAddReinf");
    if (addReinf) {
      addReinf.addEventListener("click", () => {
        const m = ensureGameMission();
        const evt = m.events[state.missionEventIndex];
        if (!evt) return;
        readMissionEventFromForm();
        readMissionReinforcementsFromDom(evt);
        if (!evt.reinforcements) evt.reinforcements = [];
        evt.reinforcements.push({ owner: 2, type: "light", count: 4, anchor: "enemy_city" });
        renderMissionReinforcementRows(evt);
        editorPushSnapshot();
      });
    }
    const addPath = app.querySelector("#editorMissionAddPath");
    if (addPath) {
      addPath.addEventListener("click", () => {
        const m = ensureGameMission();
        const evt = m.events[state.missionEventIndex];
        if (!evt) return;
        readMissionEventFromForm();
        readMissionPathOrdersFromDom(evt);
        if (!evt.pathOrders) evt.pathOrders = [];
        evt.pathOrders.push({ owner: 2, scope: "all", x: 0, y: 0 });
        renderMissionPathOrderRows(evt);
        editorPushSnapshot();
      });
    }
    const cancelPick = app.querySelector("#editorMissionCancelPick");
    if (cancelPick) {
      cancelPick.addEventListener("click", () => clearMissionMapPick());
    }
    app.querySelectorAll(".mission-marker-chip[data-mission-marker]:not([data-reinf-index]):not([data-path-index])").forEach(wireMissionMarkerChip);
  }

  function commitScenarioForm() {
    const m=ensureGameMission();
    const title=document.getElementById('editorMissionTitle');
    if(title)m.title=String(title.value||'').trim().slice(0,80);
    readMissionVictoryFromForm();
    if(m.events[state.missionEventIndex]) {
      readMissionEventFromForm();
      readMissionReinforcementsFromDom(m.events[state.missionEventIndex]);
      readMissionPathOrdersFromDom(m.events[state.missionEventIndex]);
    }
    return m;
  }

  function exportMissionJson() {
    if (!window.WOD || typeof WOD.exportMapData !== "function") return;
    const m=commitScenarioForm();
    const data = WOD.exportMapData();
    data.format = "simple-wars-mission";
    data.version = 1;
    if (!data.mission && m.events.length) data.mission = JSON.parse(JSON.stringify(m));
    const slug = (m.title || "mission").replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "").toLowerCase() || "mission";
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "simple_wars_" + slug + ".json";
    a.click();
    URL.revokeObjectURL(url);
    if (typeof window.showNotification === "function") window.showNotification("Mission exported (" + (m.events.length | 0) + " event(s)).");
  }

  function wireEditorGenerateStrip(root) {
    const setTab = (name) => {
      root.querySelectorAll("[data-gen-tab]").forEach(b => b.classList.toggle("active", b.dataset.genTab === name));
      root.querySelectorAll("[data-gen-panel]").forEach(p => {
        p.style.display = p.dataset.genPanel === name ? "flex" : "none";
      });
    };
    root.querySelectorAll("[data-gen-tab]").forEach(btn => {
      btn.addEventListener("click", () => setTab(btn.dataset.genTab));
    });
    root.querySelectorAll("[data-ed-shape]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.genShape = btn.dataset.edShape || "island";
        root.querySelectorAll("[data-ed-shape]").forEach(b => b.classList.toggle("active", b === btn));
      });
    });
    const cC = root.querySelector("#editorGenCities");
    const cT = root.querySelector("#editorGenTerritory");
    const cU = root.querySelector("#editorGenUnits");
    const syncFromDom = () => {
      const citiesOn = !!(cC && cC.checked);
      if (cT) {
        cT.disabled = !citiesOn;
        if (!citiesOn) cT.checked = false;
      }
      if (cU) {
        cU.disabled = !citiesOn;
        if (!citiesOn) cU.checked = false;
      }
      state.genCities = citiesOn;
      state.genTerritory = citiesOn && !!(cT && cT.checked);
      state.genUnits = citiesOn && !!(cU && cU.checked);
    };
    [cC, cT, cU].forEach(el => el && el.addEventListener("change", syncFromDom));
    syncFromDom();

    const ex = root.querySelector("#editorExportJson");
    if (ex) {
      ex.addEventListener("click", () => {
        if (!window.WOD || typeof WOD.exportMapData !== "function") return;
        commitScenarioForm();
        const data = WOD.exportMapData();
        data.format = "simple-wars-map";
        data.version = 1;
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "simple_wars_map.json";
        a.click();
        URL.revokeObjectURL(url);
      });
    }
    const exMission = root.querySelector("#editorExportMission");
    if (exMission) exMission.addEventListener("click", () => exportMissionJson());
    const fileIn = root.querySelector("#editorImportJsonFile");
    const impBtn = root.querySelector("#editorImportJsonBtn");
    if (impBtn && fileIn) {
      impBtn.addEventListener("click", () => fileIn.click());
      fileIn.addEventListener("change", ev => {
        const f = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (!f || !window.WOD || typeof WOD.loadMapData !== "function") return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const o = JSON.parse(String(reader.result || "{}"));
            WOD.loadMapData(o);
            state.missionEventIndex = 0;
            syncEditorTerritoryOverlayDefault();
            const sz = document.getElementById("editorSize");
            if (sz) sz.value = String(WOD.gameData.mapRadius || 60);
            state.selected = null;
            state.viewPanX = 0;
            state.viewPanY = 0;
            state.viewZoom = 1;
            markEditorMapChanged();
            scheduleEditorRender();
            renderSelection();
            renderMapBrowser();
            renderMissionPanel();
            if (state.open) editorInitHistory();
          } catch (e) {
            console.warn(e);
            alert("Could not import this JSON as a map.");
          }
        };
        reader.readAsText(f);
      });
    }
  }

  function ensureEditorDom() {
    if (document.getElementById("mapEditorApp")) return;
    const style = document.createElement("style");
    style.textContent = `
      #mapEditorApp { position:absolute; inset:0; z-index:30; background:#0a1520; color:#e8f0f6; display:none;
        font-family:'Segoe UI',system-ui,sans-serif; }
      #mapEditorApp.visible {
        display:grid;
        grid-template-columns:minmax(260px,300px) minmax(0,1fr) minmax(260px,300px);
        grid-template-rows:auto auto 1fr;
        gap:0;
      }
      .editor-gen-wrap {
        grid-column:1/-1; grid-row:2;
        background:linear-gradient(180deg,#0f1a28,#0c1520);
        border-bottom:1px solid rgba(201,162,39,.32);
      }
      .editor-gen-head {
        display:flex;
        flex-wrap:wrap;
        align-items:center;
        gap:10px;
        padding:8px 14px 0;
      }
      .editor-gen-head .editor-gen-tabs {
        display:flex;
        gap:6px;
        flex:1 1 200px;
        min-width:0;
        flex-wrap:wrap;
      }
      .editor-gen-undo {
        display:flex;
        gap:6px;
        flex-shrink:0;
        align-items:center;
      }
      .editor-gen-undo .editor-btn {
        padding:7px 12px;
        font-size:12px;
        min-width:72px;
      }
      .editor-gen-undo .editor-btn:disabled,
      #editorUndoBtn:disabled,
      #editorRedoBtn:disabled {
        opacity:0.45;
        cursor:not-allowed;
        filter:grayscale(0.4);
        box-shadow:none;
      }
      .editor-save-overlay {
        position:fixed;
        inset:0;
        z-index:13000;
        background:rgba(6,12,20,.75);
        display:flex;
        align-items:center;
        justify-content:center;
        padding:16px;
      }
      .editor-save-overlay.hidden { display:none; }
      .editor-save-dialog {
        background:linear-gradient(180deg,#152535,#101a28);
        border:1px solid rgba(201,162,39,.45);
        border-radius:12px;
        padding:16px 18px;
        max-width:520px;
        width:100%;
        max-height:88vh;
        overflow:auto;
        box-shadow:0 12px 40px rgba(0,0,0,.55);
      }
      .editor-save-dialog h3 { margin:0 0 8px; font-size:1.05rem; color:#f4e4a6; }
      .editor-save-list {
        display:grid;
        gap:8px;
        max-height:min(36vh, 240px);
        overflow:auto;
        margin:10px 0 8px;
      }
      .editor-save-pager {
        display:flex; align-items:center; justify-content:center; gap:10px; margin:0 0 12px; flex-wrap:wrap;
        flex-shrink:0;
      }
      .editor-save-pager[hidden] { display:none !important; }
      .editor-save-row {
        display:grid;
        grid-template-columns:72px 1fr;
        gap:10px;
        align-items:center;
        padding:8px;
        border:1px solid rgba(201,162,39,.35);
        border-radius:8px;
        background:rgba(255,255,255,.04);
        cursor:pointer;
      }
      .editor-save-row.selected {
        border-color:#4be396;
        box-shadow:inset 0 0 0 1px rgba(75,227,150,.25);
      }
      .editor-save-row img {
        width:72px;
        height:44px;
        object-fit:cover;
        border-radius:6px;
        border:1px solid #000;
      }
      .editor-save-name { font-weight:800; color:#fff; font-size:13px; }
      .editor-save-meta { font-size:11px; color:#93a8b9; }
      .editor-save-new-row {
        display:flex;
        flex-wrap:wrap;
        gap:8px;
        align-items:center;
        margin-bottom:12px;
      }
      .editor-save-new-row input {
        flex:1;
        min-width:160px;
        background:#1a3348;
        color:#fff;
        border:1px solid rgba(139,173,192,.55);
        border-radius:6px;
        padding:8px 10px;
        font-size:13px;
      }
      .editor-save-actions {
        display:flex;
        flex-wrap:wrap;
        gap:10px;
        justify-content:flex-end;
      }
      .editor-gen-tab {
        background:rgba(30,48,66,.9); color:#b8c9d9; border:1px solid rgba(120,150,175,.45);
        border-radius:8px 8px 0 0; padding:8px 14px; font-size:12px; font-weight:700; cursor:pointer;
      }
      .editor-gen-tab:hover { filter:brightness(1.08); }
      .editor-gen-tab.active {
        background:rgba(18,32,48,.98); color:#f4e4a6; border-bottom-color:transparent; margin-bottom:-1px;
      }
      .editor-gen-panel {
        padding:10px 16px 12px; display:flex; flex-wrap:wrap; gap:14px; align-items:center;
        border-top:1px solid rgba(201,162,39,.22);
      }
      .editor-gen-hint { font-size:11px; color:#7a92a8; flex:0 1 260px; line-height:1.35; min-width:160px; margin:0; }
      .editor-gen-shape { display:flex; align-items:center; gap:12px; flex-wrap:wrap; flex:1 1 auto; }
      .editor-gen-shape > span { font-size:10px; color:#9db3c7; text-transform:uppercase; letter-spacing:.1em; font-weight:800; flex:0 0 auto; }
      .editor-shape-btns { display:flex; flex-wrap:wrap; gap:5px; }
      .editor-shape-btns .editor-seg-btn { flex:1 1 auto; min-width:72px; font-size:11px; padding:6px 8px; }
      .editor-seg-btn {
        background:#1a3348; color:#dbe8f5; border:1px solid rgba(139,173,192,.5); border-radius:7px;
        padding:7px 12px; font-size:12px; font-weight:700; cursor:pointer;
      }
      .editor-seg-btn:hover { filter:brightness(1.08); }
      .editor-seg-btn.active { background:linear-gradient(180deg,#1f7a4a,#26975a); border-color:#4be396; color:#061208; }
      .editor-gen-tgl { display:flex; align-items:center; gap:7px; font-size:12px; color:#cfdce8; cursor:pointer; user-select:none; }
      .editor-gen-tgl input { width:16px; height:16px; accent-color:#4be396; cursor:pointer; }
      .editor-toolbar {
        grid-column:1/-1;grid-row:1;display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:12px 16px;
        background:linear-gradient(180deg,#122433,#0f1e2e);border-bottom:2px solid #c9a227;
        box-shadow:0 2px 14px rgba(0,0,0,.35);
      }
      .editor-toolbar h1{margin:0;font-size:1.05rem;font-weight:800;color:#f4e4a6;letter-spacing:.02em}
      .editor-toolbar-hint{font-size:12px;color:#9db3c7;flex:1;min-width:180px;line-height:1.35}
      .editor-toolbar .editor-btn-main{margin-left:auto;padding:10px 18px;font-size:13px;border-width:2px}
      .editor-panel {
        background:rgba(12,22,34,.96);border-right:1px solid rgba(201,162,39,.35);
        padding:12px 14px;overflow-y:auto;display:flex;flex-direction:column;gap:14px;
      }
      .editor-right { border-right:none;border-left:1px solid rgba(201,162,39,.35); }
      .editor-card {
        background:rgba(255,255,255,.03);border:1px solid rgba(120,150,175,.35);
        border-radius:10px;padding:11px 12px;
      }
      .editor-card h3 { margin:0 0 10px;font-size:.72rem;text-transform:uppercase;letter-spacing:.12em;color:#c9dcf0;font-weight:800 }
      .editor-faction-chart-wrap {
        margin-top:6px;font-size:12px;color:#dbe8f5;
        overflow-x:auto;max-width:100%;
      }
      .editor-faction-chart {
        width:100%;border-collapse:collapse;font-size:11px;line-height:1.25;
      }
      .editor-faction-chart th,
      .editor-faction-chart td {
        padding:5px 4px;text-align:right;border-bottom:1px solid rgba(120,150,175,.25);
      }
      .editor-faction-chart th:first-child,.editor-faction-chart td:first-child { text-align:left; }
      .editor-faction-chart th { font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#8aa4b8;font-weight:800 }
      .editor-faction-chart .efc-dot {
        display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;
        vertical-align:middle;border:1px solid rgba(0,0,0,.3);
      }
      .editor-economy-hint {
        margin:8px 0 0;font-size:11px;color:#8aa4b8;line-height:1.35;
      }
      .editor-alliance-list { margin-top:10px; display:flex; flex-direction:column; gap:6px; }
      .editor-alliance-row {
        display:flex; align-items:center; justify-content:space-between; gap:8px;
        background:rgba(255,255,255,.04); border:1px solid rgba(120,150,175,.28);
        border-radius:7px; padding:6px 8px; font-size:12px; color:#dbe8f5;
      }
      .editor-alliance-row .efc-dot { margin-right:5px; }
      .editor-alliance-empty { margin:8px 0 0; font-size:11px; color:#8aa4b8; }
      .editor-mission-event-toolbar {
        display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:8px 0 6px;
      }
      .editor-mission-event-nav {
        margin:0 0 8px; font-size:12px; font-weight:700; color:#9db3c7;
      }
      .editor-mission-event-chips {
        display:flex; flex-wrap:wrap; gap:6px; margin:0 0 10px;
      }
      .editor-mission-chip {
        display:inline-flex; align-items:center; gap:6px; padding:6px 10px;
        border-radius:999px; border:1px solid rgba(120,150,175,.45);
        background:rgba(0,0,0,.18); color:#dce8f2; font-size:11px; cursor:pointer;
        max-width:100%;
      }
      .editor-mission-chip:hover { border-color:rgba(212,175,55,.65); }
      .editor-mission-chip.active {
        border-color:rgba(46,204,113,.75); background:rgba(46,204,113,.14); color:#fff;
      }
      .editor-mission-chip-num {
        display:inline-flex; align-items:center; justify-content:center;
        min-width:18px; height:18px; border-radius:50%; background:rgba(255,255,255,.12);
        font-size:10px; font-weight:800;
      }
      .editor-mission-chip-text { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .editor-mission-trig-btns {
        display:flex; flex-direction:column; gap:6px; flex:1; min-width:0;
      }
      .editor-mission-trig-btn {
        width:100%; text-align:left; padding:8px 10px; border-radius:8px;
        border:1px solid rgba(120,150,175,.45); background:rgba(0,0,0,.16);
        color:#dce8f2; font-size:12px; cursor:pointer;
      }
      .editor-mission-trig-btn:hover { border-color:rgba(212,175,55,.55); }
      .editor-mission-trig-btn.active {
        border-color:rgba(46,204,113,.75); background:rgba(46,204,113,.12);
      }
      .editor-mission-trig-hint {
        margin:0 0 8px; font-size:11px; line-height:1.4; color:#8aa4b8;
      }
      .editor-mission-trig-row { align-items:flex-start; }
      .editor-mission-trig-row > label { padding-top:8px; }
      .editor-mission-form { display:flex; flex-direction:column; gap:2px; }
      .editor-mission-subhead {
        margin:12px 0 6px; font-size:10px; text-transform:uppercase; letter-spacing:.1em;
        color:#9db3c7; font-weight:800;
      }
      .editor-mission-body-row textarea {
        flex:1; min-width:0; min-height:72px; resize:vertical;
        background:#1a3348; color:#fff; border:1px solid rgba(139,173,192,.55);
        border-radius:6px; padding:8px; font-size:13px; font-family:inherit;
      }
      .editor-mission-reinf, .editor-mission-path {
        border:1px solid rgba(120,150,175,.35); border-radius:8px; padding:8px; margin-bottom:8px;
        background:rgba(0,0,0,.12);
      }
      .editor-mission-reinf .editor-row, .editor-mission-path .editor-row { margin:4px 0; }
      .editor-mission-reinf-actions { text-align:right; margin-top:4px; }
      .editor-mission-coord-tools {
        display:flex; gap:6px; flex:1; min-width:0; align-items:center;
      }
      .editor-mission-coord-tools input { flex:1; min-width:0; }
      .editor-mission-marker-actions {
        display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:4px 0 2px;
      }
      .mission-marker-chip {
        display:inline-flex; align-items:center; justify-content:center;
        padding:6px 10px; border-radius:8px; border:1px dashed rgba(212,175,55,.55);
        background:rgba(46,204,113,.12); color:#eafaf1; font-size:11px; font-weight:700;
        cursor:grab; user-select:none;
      }
      .mission-marker-chip-path { background:rgba(230,126,34,.14); border-color:rgba(230,126,34,.55); color:#fdebd0; }
      .mission-marker-chip.dragging { opacity:.65; }
      .editor-mission-map-hint { margin:0 0 8px; font-size:11px; }
      .editor-mission-pick-banner {
        margin:10px 0 6px; padding:8px 10px; border-radius:8px;
        background:rgba(241,196,15,.14); border:1px solid rgba(241,196,15,.45);
        color:#f9e79f; font-size:12px; font-weight:700;
      }
      .editor-mission-pick-banner.hidden, #editorMissionCancelPick.hidden { display:none !important; }
      #editorMissionCancelPick { width:100%; margin-top:4px; }
      #editorCanvas.editor-mission-pick-active { cursor:crosshair; }
      .editor-row { display:flex; gap:10px; align-items:center; margin:7px 0; }
      .editor-row label { flex:0 0 42%; color:#cfdce8; font-size:13px;line-height:1.25 }
      .editor-row input,.editor-row select { flex:1; min-width:0; background:#1a3348; color:#fff;
        border:1px solid rgba(139,173,192,.55); border-radius:6px; padding:8px;font-size:13px;}
      .editor-faction-owner-wrap {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .editor-faction-swatch {
        flex: 0 0 28px;
        width: 28px;
        height: 28px;
        border-radius: 6px;
        border: 1px solid rgba(0,0,0,.28);
        box-shadow: inset 0 0 0 1px rgba(255,255,255,.12);
      }
      .editor-btn {
        background:linear-gradient(180deg,#273d54,#203446);color:#ecf4fa;border:1px solid rgba(155,174,188,.55);
        border-radius:8px;padding:10px 12px;cursor:pointer;font-weight:700;font-size:12px;text-align:center;
      }
      .editor-btn:hover { filter:brightness(1.07);border-color:rgba(231,227,173,.85); }
      .editor-btn.active { background:linear-gradient(180deg,#1f7a4a,#26975a);border-color:#4be396;color:#061208;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12); }
      .editor-tools-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .editor-territory-inline,
      .editor-tool-inline {
        grid-column: 1 / -1;
        display: flex;
        gap: 8px;
        align-items: stretch;
      }
      .editor-tool-inline > .editor-btn { flex: 1; min-width: 0; }
      .editor-tool-inline > select { flex: 0 0 min(148px, 46%); }
      .editor-territory-inline > .editor-btn { flex: 1; min-width: 0; }
      .editor-terr-owner-wrap {
        flex: 0 0 min(148px, 42%);
        max-width: 48%;
        display: none;
        align-items: center;
        gap: 6px;
      }
      .editor-territory-owner-select {
        flex: 1;
        min-width: 0;
        background: #1a3348;
        color: #fff;
        border: 1px solid rgba(139,173,192,.55);
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
      }
      .editor-grid-2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .editor-brush-inner {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .editor-brush-row { touch-action: manipulation; }
      .editor-brush-row input[type="range"] {
        flex: 1;
        min-width: 40px;
        width: 100%;
        height: 28px;
        accent-color: #4be396;
      }
      .editor-brush-presets {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        align-items: center;
        gap: 8px;
        margin-top: 10px;
      }
      .editor-brush-presets span {
        flex: 0 0 100%;
        font-size: 10px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: #8aa4b8;
        text-align: center;
      }
      .editor-brush-circle {
        width: 34px;
        height: 34px;
        border-radius: 50%;
        padding: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 13px;
        font-weight: 800;
        cursor: pointer;
        border: 2px solid rgba(155,174,188,.65);
        background: linear-gradient(180deg,#273d54,#203446);
        color: #ecf4fa;
        flex-shrink: 0;
      }
      .editor-brush-circle:hover { filter: brightness(1.08); border-color: rgba(231,227,173,.85); }
      .editor-brush-circle.active {
        background: linear-gradient(180deg,#1f7a4a,#26975a);
        border-color: #4be396;
        color: #061208;
        box-shadow: inset 0 0 0 1px rgba(255,255,255,.12);
      }
      .editor-faction-inline {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .editor-sel-faction-swatch {
        flex-shrink: 0;
      }
      .editor-sel-faction {
        flex: 1;
        min-width: 0;
        background: #1a3348;
        color: #fff;
        border: 1px solid rgba(139,173,192,.55);
        border-radius: 6px;
        padding: 8px;
        font-size: 13px;
        font-weight: 700;
      }
      .palette-grid { display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:8px; }
      .palette-btn { text-align:left;font-size:11px;display:flex;align-items:center;gap:8px;padding:10px;}
      #editorCanvasWrap { position:relative; overflow:hidden; background:#154360;display:flex;
        flex-direction:column;min-height:0;border-left:1px solid rgba(0,0,0,.35);border-right:1px solid rgba(0,0,0,.35); }
      #editorCanvas { width:100%; height:100%; display:block; cursor:crosshair; flex:1; touch-action:none; }
      #editorDeleteUnit { position:absolute;z-index:4;width:26px;height:26px;padding:0;border-radius:50%;border:1px solid #ffb4ac;background:#a72e32;color:#fff;font:bold 22px/22px system-ui;cursor:pointer;box-shadow:0 2px 6px #0008;touch-action:manipulation; }
      #editorDeleteUnit[hidden] { display:none!important; }
      #editorDeleteUnit:hover,#editorDeleteUnit:focus-visible { background:#d34042;outline:2px solid #ffe6bd; }
      .editor-drop-overlay-hint{
        pointer-events:none;position:absolute;left:50%;bottom:14px;transform:translateX(-50%);
        background:rgba(10,22,34,.82);border:1px solid rgba(201,162,39,.55);padding:8px 14px;border-radius:8px;font-size:12px;color:#dbe8f5;
      }
      .editor-swatch { width:16px;height:16px;border:1px solid #061018;border-radius:4px;display:inline-block;flex-shrink:0; }
      .editor-hint { color:#93a8b9; font-size:12px; line-height:1.45;margin:6px 0 0;font-weight:400; }
      .map-browser-stack { display:flex; flex-direction:column; gap:10px; }
      .map-browser {
        display:grid; gap:8px;
        min-height:min(240px, 42vh);
        overflow:visible;
        padding-right:2px;
      }
      .map-browser-pager {
        display:flex; align-items:center; justify-content:center; gap:10px; margin-top:2px; flex-wrap:wrap;
        flex-shrink:0;
      }
      .map-browser-pager[hidden] { display:none !important; }
      .map-browser-page-label { font-size:12px; color:#9db3c7; min-width:120px; text-align:center; font-weight:700; }
      .map-browser-page-btn { padding:6px 14px; min-width:44px; }
      .map-card { display:grid; grid-template-columns:72px 1fr auto; gap:8px; align-items:center;
        padding:8px;border:1px solid rgba(201,162,39,.4);border-radius:8px;background:rgba(255,255,255,.04);cursor:pointer; }
      .map-card-del { font-size:10px;padding:4px 8px;min-width:0;line-height:1.2;flex-shrink:0;
        background:rgba(120,40,40,.85);border:1px solid rgba(255,120,120,.5);color:#ffecec;border-radius:6px;cursor:pointer;font-weight:700; }
      .map-card-del:hover { filter:brightness(1.12); }
      .map-card:hover { border-color:#4be396; background:rgba(75,227,150,.08); }
      .map-thumb { width:72px;height:48px;background:#154360;border-radius:5px;border:1px solid #000;object-fit:cover; }
      .map-name { font-weight:800;color:#fff;font-size:13px;}
      .map-meta { font-size:11px;color:#93a8b9; }
      .editor-key-row { display:flex;align-items:center;gap:8px;margin:5px 0;color:#cfdce8;font-size:12px;text-transform:capitalize; }
      .editor-unit-palette { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:10px; }
      .unit-chip {
        display:flex;flex-direction:column;align-items:center;justify-content:flex-start;
        gap:8px;padding:10px 6px 12px;border-radius:12px;
        border:2px solid rgba(230,237,246,.85); background:rgba(17,37,53,.92);
        box-shadow:0 2px 0 rgba(6,14,22,.85), inset 0 0 0 1px rgba(255,255,255,.06);
        cursor:grab;font-size:11px;font-weight:700;color:#ecf4fa;user-select:none;
        outline:2px solid var(--chip-faction, #2ecc71); outline-offset:-2px;
      }
      .unit-chip:active { cursor:grabbing; }
      .unit-chip.dragging { opacity:.65; }
      .unit-chip-canvas { display:block; border-radius:50%; background:rgba(0,0,0,.25); }
      .unit-chip-meta { display:flex;flex-direction:column;align-items:center;gap:2px;text-align:center; }
      .unit-chip-title { font-size:12px;font-weight:800; }
      .unit-chip-sub { font-size:10px;font-weight:600;color:#8aa4b8;text-transform:uppercase;letter-spacing:.04em; }
      .editor-btn-main { background:linear-gradient(180deg,#5b4320,#3d2b12);border-color:#d4af37;color:#fff6d4;font-weight:800; }
      .editor-btn-main:hover { filter:brightness(1.12); }
      .editor-toolbar-hint-touch, .editor-overlay-hint-touch { display: none; }
      @media (pointer: coarse) {
        .editor-toolbar-hint-desktop, .editor-overlay-hint-desktop { display: none; }
        .editor-toolbar-hint-touch { display: block; }
        .editor-overlay-hint-touch { display: block; }
      }
      @media (max-width:1100px) {
        #mapEditorApp.visible {
          grid-template-columns:1fr;
          grid-template-rows:auto auto minmax(200px,32vh) minmax(280px,1fr) minmax(200px,30vh);
          /* (on a short screen the stacked editor is taller than the window: it scrolls, the map keeps its own gestures) */
          overflow-y:auto; overscroll-behavior:contain;
        }
        .editor-gen-wrap { grid-row: 2; }
        .editor-panel { max-height:none; border-right:none;border-bottom:1px solid rgba(201,162,39,.25); }
        .editor-right { border-left:none;border-top:1px solid rgba(201,162,39,.25); max-height:none; }
        #editorCanvasWrap { min-height:280px; }
      }
      @media (max-width:900px), (pointer:coarse) {
        #mapEditorApp .editor-btn, #mapEditorApp .editor-gen-tab, #mapEditorApp .editor-seg-btn { min-height:44px;font-size:13px;white-space:normal; }
        #mapEditorApp input:not([type=checkbox]):not([type=range]):not([type=color]), #mapEditorApp select, #mapEditorApp textarea { font-size:16px;min-height:44px;max-width:100%;box-sizing:border-box; }
        #mapEditorApp .editor-card { min-width:0; }
        #mapEditorApp .editor-unit-palette { grid-template-columns:repeat(2,minmax(0,1fr)); }
        #mapEditorApp .unit-chip { min-width:0;min-height:88px; }
        #mapEditorApp .unit-chip-title { overflow-wrap:break-word;font-size:13px;line-height:1.4; }
        #mapEditorApp .editor-toolbar-hint { flex-basis:100%;order:3;margin:0; }
      }
    `;
    document.head.appendChild(style);

    const app = document.createElement("div");
    app.id = "mapEditorApp";
    app.innerHTML = `
      <header class="editor-toolbar">
        <h1>Map editor</h1>
        <p class="editor-toolbar-hint editor-toolbar-hint-desktop">Paint terrain and ownership. <strong>Left-drag</strong> paints terrain. <strong>Click</strong> places a town, factory, admiralty, or one unit. Use <strong>Select</strong> then <strong>Move</strong> to reposition. <strong>Mouse wheel</strong> zooms. <strong>Middle-click drag</strong> pans the view. Drag unit chips from the palette onto the map (ships need water).</p>
        <p class="editor-toolbar-hint editor-toolbar-hint-touch">Tap a unit in the palette, then tap the map to place it — ships need water. Use <strong>Select</strong> then <strong>Move</strong> to reposition. <strong>Two fingers</strong> on the canvas pan and pinch-zoom.</p>
        <button type="button" class="editor-btn editor-btn-main" id="editorExitBtn">← Main menu</button>
      </header>
      <div class="editor-gen-wrap">
        <div class="editor-gen-head">
          <div class="editor-gen-tabs">
            <button type="button" class="editor-gen-tab active" data-gen-tab="generate">Generate</button>
            <button type="button" class="editor-gen-tab" data-gen-tab="files">Import / export JSON</button>
          </div>
          <div class="editor-gen-undo">
            <button type="button" class="editor-btn" id="editorUndoBtn" disabled title="Undo (Ctrl+Z)">Undo</button>
            <button type="button" class="editor-btn" id="editorRedoBtn" disabled title="Redo (Ctrl+Shift+Z / Ctrl+Y)">Redo</button>
          </div>
        </div>
        <div id="editorGenPanelGenerate" class="editor-gen-panel" data-gen-panel="generate">
          <div class="editor-gen-shape">
            <p class="editor-gen-hint">Territory and units are only generated with cities. Use <strong>Random map</strong> in the left panel to run with these settings.</p>
            <div class="editor-shape-btns">
            <button type="button" class="editor-seg-btn active" data-ed-shape="island">Island</button>
            <button type="button" class="editor-seg-btn" data-ed-shape="rectangle">Rectangle</button>
            <button type="button" class="editor-seg-btn" data-ed-shape="ring">Ring</button>
            <button type="button" class="editor-seg-btn" data-ed-shape="archipelago">Archipelago</button>
            <button type="button" class="editor-seg-btn" data-ed-shape="forest">Forest</button>
            <button type="button" class="editor-seg-btn" data-ed-shape="mountain">Mountain</button>
            <button type="button" class="editor-seg-btn" data-ed-shape="desert">Desert</button>
            <button type="button" class="editor-seg-btn" data-ed-shape="continents">Continents</button>
            </div>
          </div>

          <label class="editor-gen-tgl"><input type="checkbox" id="editorGenCities" checked /> Generate cities</label>
          <label class="editor-gen-tgl"><input type="checkbox" id="editorGenTerritory" checked /> Generate territory</label>
          <label class="editor-gen-tgl"><input type="checkbox" id="editorGenUnits" checked /> Generate units</label>
        </div>
        <div id="editorGenPanelFiles" class="editor-gen-panel" data-gen-panel="files" style="display:none">
          <button type="button" class="editor-btn" id="editorExportJson">Export map JSON</button>
          <button type="button" class="editor-btn editor-btn-main" id="editorExportMission">Export mission</button>
          <button type="button" class="editor-btn" id="editorImportJsonBtn">Import map JSON…</button>
          <button type="button" class="editor-btn" id="editorExportCommunity" title="Share this map with every player in Community maps">Export to community…</button>
          <input type="file" id="editorImportJsonFile" accept=".json,application/json" style="display:none" />
          <p class="editor-gen-hint">Map JSON includes terrain and units. <strong>Export mission</strong> bundles the map plus scripted events (popups, timers, kills, reinforcements). <strong>Export to community</strong> shares it online with every player, on the web and on Steam.</p>
        </div>
      </div>
      <div class="editor-panel editor-left">
        <section class="editor-card">
          <h3>Map &amp; files</h3>
          <div class="editor-row"><label>Hex radius</label><select id="editorSize"><option value="40">Small</option><option value="60" selected>Medium</option><option value="80">Large</option></select></div>
          <div class="editor-row"><label>Time period</label><select id="editorMapPeriod"><option value="modern" selected>Modern (NATO)</option><option value="napoleonic">Napoleonic</option><option value="medieval">Medieval</option><option value="ancient">Ancient</option></select></div>
          <div class="editor-grid-2">
            <button type="button" class="editor-btn" id="editorBlank">New blank</button>
            <button type="button" class="editor-btn" id="editorRandom">Random map</button>
            <button type="button" class="editor-btn" id="editorSave">Save to library…</button>
            <button type="button" class="editor-btn" id="editorBrowseLib">Browse library…</button>
            <button type="button" class="editor-btn" id="editorPublish" title="Share this map with every player in Community maps">Export to community…</button>
          </div>
        </section>
        <section class="editor-card">
          <h3>Terrain paint</h3>
          <div class="editor-row"><label>Brush type</label><select id="editorTerrain"></select></div>
          <div id="editorPalette" class="palette-grid"></div>
          <p class="editor-hint">Picking a swatch switches to Paint terrain. Brush size goes from 1 to 5: a single hex, then one more ring of hexes per step. Use the slider or the numbered circles.</p>
          <div class="editor-row editor-brush-row">
            <label for="editorBrushSize">Brush scale</label>
            <div class="editor-brush-inner">
              <input type="range" id="editorBrushSize" min="1" max="5" step="1" value="1" aria-valuetext="brush scale" />
            </div>
          </div>
          <div class="editor-brush-presets">
            <span>Ring presets</span>
            <button type="button" class="editor-brush-circle active" data-brush-scale="1" title="Single hex">1</button>
            <button type="button" class="editor-brush-circle" data-brush-scale="2" title="+1 hex ring">2</button>
            <button type="button" class="editor-brush-circle" data-brush-scale="3" title="+2 hex rings">3</button>
            <button type="button" class="editor-brush-circle" data-brush-scale="4" title="+3 hex rings">4</button>
            <button type="button" class="editor-brush-circle" data-brush-scale="5" title="+4 hex rings">5</button>
          </div>
        </section>
        <section class="editor-card">
          <h3>Tools</h3>
          <div class="editor-tools-grid">
            <button type="button" class="editor-btn active" data-tool="paint">Paint terrain</button>
            <button type="button" class="editor-btn" data-tool="select">Select</button>
            <button type="button" class="editor-btn" data-tool="move">Move</button>
            <button type="button" class="editor-btn" data-tool="city">Place town</button>
            <div class="editor-territory-inline">
              <button type="button" class="editor-btn" data-tool="territory">Paint territory</button>
              <div class="editor-terr-owner-wrap" id="editorTerritoryOwnerWrap" hidden aria-hidden="true">
                <span id="editorTerritoryOwnerSwatch" class="editor-faction-swatch" aria-hidden="true"></span>
                <select id="editorTerritoryOwner" class="editor-territory-owner-select" aria-label="Faction for territory paint"></select>
              </div>
            </div>
            <div class="editor-tool-inline">
              <button type="button" class="editor-btn" data-tool="unit">Place unit</button>
              <select id="editorPlaceUnitType" class="editor-territory-owner-select" aria-label="Unit to place">
                <option value="light">Infantry</option>
                <option value="motorized">${wodSpecialistLabel("motorized",WOD.gameData.gamePeriod)}</option><option value="mountaineer">${wodSpecialistLabel("mountaineer",WOD.gameData.gamePeriod)}</option><option value="marine">Marines</option>
                <option value="heavy">Armor</option>
                <option value="ship">Ship</option><option value="transport">Transport</option><option value="supply">Supply ship</option>
              </select>
            </div>
            <button type="button" class="editor-btn" data-tool="factory">Add factory</button>
            <button type="button" class="editor-btn" data-tool="harbor" title="A town with an admiralty gets a dock on its coast when the battle starts, where there is room for one">Add admiralty</button>
            <button type="button" class="editor-btn" data-tool="fort">Place fort</button><button type="button" class="editor-btn" data-tool="hospital">Place hospital</button>
            <div class="editor-tool-inline">
              <button type="button" class="editor-btn" data-tool="deposit" title="Place none and every side gets an ore deposit, a clay deposit and a salt deposit of its own when the match starts.">Place deposit</button>
              <select id="editorDepositKind" class="editor-territory-owner-select" aria-label="Deposit to place">
                <option value="ore">Ore deposit (mine)</option>
                <option value="wood">Clay deposit (brickworks)</option>
                <option value="grain">Salt deposit (salt works)</option>
                <option value="remove">Remove deposit</option>
              </select>
            </div>
            <button type="button" class="editor-btn" data-tool="erase">Erase terrain</button>
          </div>
        </section>
        <section class="editor-card">
          <h3>Faction &amp; units</h3>
          <div class="editor-row"><label>Active faction</label>
            <div class="editor-faction-owner-wrap">
              <span id="editorOwnerSwatch" class="editor-faction-swatch" aria-hidden="true"></span>
              <select id="editorOwner" class="editor-owner-select"></select>
            </div>
          </div>
          <button type="button" class="editor-btn" id="editorAddFaction" style="width:100%;margin-top:4px">+ Add AI faction slot</button>
          <p class="editor-hint">Towns and placed units use this faction. Territory paint uses the faction dropdown beside <strong>Paint territory</strong>. Chips you drag from below belong to the Active faction.</p>
          <div id="editorUnitPalette" class="editor-unit-palette"></div>
        </section>
        <section class="editor-card">
          <h3>View layers</h3>
          <p class="editor-hint" style="margin-top:0">The same switches as in battle. Terrain swaps full color for the plain map; roads show with Cities.</p>
          <div class="editor-grid-2">
            <button type="button" class="editor-btn active" data-gl="terrain" title="Full-color terrain vs simplified map">Terrain</button>
            <button type="button" class="editor-btn active" data-gl="diplomacy">Diplomacy</button>
            <button type="button" class="editor-btn active" data-gl="territory">Territory</button>
            <button type="button" class="editor-btn active" data-gl="cities">Cities</button>
            <button type="button" class="editor-btn active" data-gl="cityNames">City names</button>
            <button type="button" class="editor-btn active" data-gl="units">Units</button>
          </div>
        </section>
        <section class="editor-card">
          <h3>Legend</h3>
          <div id="editorMapKey"></div>
        </section>
        <section class="editor-card">
          <h3>Saved maps (browser)</h3>
          <p class="editor-hint" style="margin-top:0">Stored in this browser only. Click a row to load; Del removes it from the library. Also available via <strong>Browse library…</strong> and Play setup <strong>Load Map</strong>.</p>
          <div class="map-browser-stack">
            <div id="mapBrowser" class="map-browser"></div>
            <div class="map-browser-pager" id="mapBrowserPager" hidden>
              <button type="button" class="editor-btn map-browser-page-btn" id="mapBrowserPrev" aria-label="Previous page">←</button>
              <span id="mapBrowserPageLabel" class="map-browser-page-label"></span>
              <button type="button" class="editor-btn map-browser-page-btn" id="mapBrowserNext" aria-label="Next page">→</button>
            </div>
          </div>
        </section>
      </div>
      <div id="editorCanvasWrap">
        <canvas id="editorCanvas"></canvas>
        <button type="button" id="editorDeleteUnit" aria-label="Delete selected unit" title="Delete selected unit" hidden>×</button>
        <div class="editor-drop-overlay-hint editor-overlay-hint-desktop">Drop unit chips · wheel = zoom · middle-drag = pan</div>
        <div class="editor-drop-overlay-hint editor-overlay-hint-touch">Tap palette, then map · 2 fingers = pan / zoom</div>
      </div>
      <div class="editor-panel editor-right">
        <section class="editor-card">
          <h3>Selection</h3>
          <div id="editorSelection" class="editor-hint" style="margin:0">Nothing selected. <strong>Select</strong> clicks units/towns; <strong>drag a box</strong> on empty map (Select/Move) to grab several units; <strong>Move</strong> repositions.</div>
        </section>
        <section class="editor-card">
          <h3>Faction start (saved map)</h3>
          <p class="editor-hint" style="margin-top:0">Starting $, manpower and bricks for each slot when playing this exported map.</p>
          <div class="editor-row"><label>Faction slot</label>
            <select id="editorEconomyFaction" class="editor-economy-faction-select" aria-label="Faction economy slot"></select>
          </div>
          <div class="editor-row"><label>Color</label>
            <input type="color" id="editorEconomyColor" value="#2ecc71" />
          </div>
          <div class="editor-row"><label title="Faction 1 = human player treasury">$</label>
            <input type="number" id="editorEconomyCash" min="0" step="250" />
          </div>
          <div class="editor-row"><label title="Faction 1 = human manpower pool">Manpower</label>
            <input type="number" id="editorEconomyMp" min="0" step="500" />
          </div>
          <div class="editor-row"><label title="Bricks pay for buildings, with money">Bricks</label>
            <input type="number" id="editorEconomyLumber" min="0" step="50" />
          </div>
          <p id="editorEconomySlotHint" class="editor-economy-hint">Faction 1 is the human player; each AI faction uses its own slot's values.</p>
        </section>
        <section class="editor-card">
          <h3>Balance preview</h3>
          <p class="editor-hint" style="margin-top:0">Live $ income (territory + towns) vs troop manpower. Updates while you edit.</p>
          <div id="editorFactionChartWrap" class="editor-faction-chart-wrap">
            <div id="editorFactionChart" class="editor-hint" style="margin:0"></div>
          </div>
        </section>
        <section class="editor-card" id="editorAllianceCard">
          <h3>Alliances</h3>
          <p class="editor-hint" style="margin-top:0">Pair two factions so they will not attack each other and can move through each other’s land without capturing it.</p>
          <div class="editor-row"><label>Faction A</label>
            <select id="editorAllianceA" aria-label="Alliance faction A"></select>
          </div>
          <div class="editor-row"><label>Faction B</label>
            <select id="editorAllianceB" aria-label="Alliance faction B"></select>
          </div>
          <button type="button" class="editor-btn" id="editorAllianceAdd" style="width:100%;margin-top:4px">Make allies</button>
          <div id="editorAllianceList" class="editor-alliance-list"></div>
        </section>
        <section class="editor-card" id="editorMissionCard">
          <h3>Mission</h3>
          <p class="editor-hint" style="margin-top:0">Victory rules plus scripted popups and reinforcements. Saved with <strong>Export mission</strong>.</p>
          <div class="editor-row"><label>Mission title</label><input type="text" id="editorMissionTitle" placeholder="Operation name" maxlength="80" /></div>
          <div class="editor-row"><label>Victory</label>
            <select id="editorMissionVictoryMode">
              <option value="domination">Domination</option>
              <option value="annihilation">Annihilation</option>
            </select>
          </div>
          <p id="editorMissionVictoryHint" class="editor-hint" style="margin:0 0 10px">Capture every enemy-held city.</p>
          <h4 class="editor-mission-subhead">Scripted events</h4>
          <div class="editor-mission-event-toolbar">
            <button type="button" class="editor-btn" id="editorMissionPrevEvent" title="Previous event">←</button>
            <button type="button" class="editor-btn" id="editorMissionNextEvent" title="Next event">→</button>
            <button type="button" class="editor-btn" id="editorMissionAddEvent">+ Event</button>
            <button type="button" class="editor-btn" id="editorMissionDelEvent" title="Remove selected event">Del</button>
          </div>
          <p id="editorMissionEventNav" class="editor-mission-event-nav">No scripted events yet</p>
          <div id="editorMissionEventChips" class="editor-mission-event-chips" aria-label="Mission events"></div>
          <div id="editorMissionEventForm" class="editor-mission-form">
            <div class="editor-row"><label>Event name</label><input type="text" id="editorMissionEvtName" maxlength="64" placeholder="e.g. Enemy counterattack" /></div>
            <h4 class="editor-mission-subhead">When should this fire?</h4>
            <div class="editor-row editor-mission-trig-row">
              <label>Trigger</label>
              <div class="editor-mission-trig-btns">
                <button type="button" class="editor-mission-trig-btn active" data-trig-type="timer">After time passes</button>
                <button type="button" class="editor-mission-trig-btn" data-trig-type="time_survived">Survive for time</button>
                <button type="button" class="editor-mission-trig-btn" data-trig-type="troops_killed">Enemy kills reached</button>
                <button type="button" class="editor-mission-trig-btn" data-trig-type="sites_built">Resource buildings built</button>
                <button type="button" class="editor-mission-trig-btn" data-trig-type="convoys_captured">Convoys captured</button>
              </div>
            </div>
            <p id="editorMissionTrigHint" class="editor-mission-trig-hint">Fires once this many in-game seconds have passed, whether or not the player is still alive.</p>
            <div class="editor-row" id="editorMissionTrigSecondsRow"><label>Seconds</label><input type="number" id="editorMissionTrigSeconds" min="0" step="1" value="120" /></div>
            <div class="editor-row" id="editorMissionTrigKillsRow" style="display:none"><label>Kill count</label><input type="number" id="editorMissionTrigKills" min="1" step="50" value="500" /></div>
            <div class="editor-row" id="editorMissionTrigEconRow" style="display:none"><label id="editorMissionTrigEconLabel">Buildings</label><input type="number" id="editorMissionTrigEconCount" min="1" max="99" step="1" value="1" /></div>
            <h4 class="editor-mission-subhead">Popup message</h4>
            <div class="editor-row"><label>Style</label>
              <select id="editorMissionPopupStyle">
                <option value="briefing">Briefing</option>
                <option value="alert">Alert</option>
                <option value="victory">Victory</option>
              </select>
            </div>
            <div class="editor-row"><label>Title</label><input type="text" id="editorMissionPopupTitle" maxlength="80" /></div>
            <div class="editor-row editor-mission-body-row"><label>Body</label><textarea id="editorMissionPopupBody" rows="4" maxlength="1200" placeholder="Message shown to the player…"></textarea></div>
            <label class="editor-gen-tgl"><input type="checkbox" id="editorMissionOnce" checked /> Fire once per match</label>
            <h4 class="editor-mission-subhead">Supplies</h4>
            <p class="editor-hint editor-mission-map-hint">When this event fires, give one side money, manpower or bricks. Leave them at 0 to give nothing.</p>
            <div class="editor-row"><label>Faction</label><select id="editorMissionGrantOwner" aria-label="Faction that gets the supplies"></select></div>
            <div class="editor-row"><label>$</label><input type="number" id="editorMissionGrantMoney" min="0" step="250" value="0" /></div>
            <div class="editor-row"><label>Manpower</label><input type="number" id="editorMissionGrantMp" min="0" step="250" value="0" /></div>
            <div class="editor-row"><label>Bricks</label><input type="number" id="editorMissionGrantLumber" min="0" step="50" value="0" /></div>
            <h4 class="editor-mission-subhead">Enemy reinforcements</h4>
            <p class="editor-hint editor-mission-map-hint">For <strong>Map coords</strong> spawns, drag <strong>Drag spawn</strong> onto the map or use <strong>Pick on map</strong>.</p>
            <div id="editorMissionReinfList"></div>
            <button type="button" class="editor-btn" id="editorMissionAddReinf" style="width:100%;margin-top:6px">+ Reinforcement wave</button>
            <h4 class="editor-mission-subhead">Unit path orders</h4>
            <p class="editor-hint editor-mission-map-hint">When this event fires, order units to march to a map point. Drag <strong>Drag target</strong> or use <strong>Pick on map</strong>.</p>
            <div id="editorMissionPathList"></div>
            <button type="button" class="editor-btn" id="editorMissionAddPath" style="width:100%;margin-top:6px">+ Path order</button>
            <p id="editorMissionMapPickHint" class="editor-mission-pick-banner hidden">Click the map to place the marker.</p>
            <button type="button" class="editor-btn hidden" id="editorMissionCancelPick">Cancel map pick</button>
          </div>
        </section>
      </div>
      <div id="editorSaveOverlay" class="editor-save-overlay hidden" aria-hidden="true">
        <div class="editor-save-dialog">
          <h3>Save to library</h3>
          <p class="editor-hint" style="margin:0 0 8px">Select a map to overwrite its data, or enter a new name. Saved in this browser only.</p>
          <div id="editorSaveList" class="editor-save-list"></div>
          <div class="editor-save-pager" id="editorSavePager" hidden>
            <button type="button" class="editor-btn map-browser-page-btn" id="editorSavePagePrev" aria-label="Previous page">←</button>
            <span id="editorSavePageLabel" class="map-browser-page-label"></span>
            <button type="button" class="editor-btn map-browser-page-btn" id="editorSavePageNext" aria-label="Next page">→</button>
          </div>
          <div class="editor-save-new-row">
            <input type="text" id="editorSaveNewName" placeholder="New map name" maxlength="96" />
            <button type="button" class="editor-btn" id="editorSaveAsNewBtn">Save as new</button>
          </div>
          <div class="editor-save-actions">
            <button type="button" class="editor-btn" id="editorSaveOverwriteBtn" disabled>Overwrite selected</button>
            <button type="button" class="editor-btn" id="editorSaveCancelBtn">Cancel</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(app);
    const editorSaveOv = document.getElementById("editorSaveOverlay");
    if (editorSaveOv && editorSaveOv.parentElement !== document.body) {
      document.body.appendChild(editorSaveOv);
    }

    const terrainSelect = app.querySelector("#editorTerrain");
    terrainSelect.innerHTML = terrainTypes.map(t => `<option value="${t}">${t.replace("_", " ")}</option>`).join("");
    app.querySelector("#editorPalette").innerHTML = terrainTypes.map(t => `<button type="button" class="editor-btn palette-btn" data-terrain="${t}"><span class="editor-swatch" style="background:${WOD.getTerrainColor(t)}"></span>${t.replace("_", " ")}</button>`).join("");
    app.querySelector("#editorMapKey").innerHTML = terrainTypes.map(t => `<div class="editor-key-row"><span class="editor-swatch" style="background:${WOD.getTerrainColor(t)}"></span>${t.replace("_", " ")}</div>`).join("");

    app.querySelectorAll("[data-tool]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.tool = btn.dataset.tool;
        app.querySelectorAll("[data-tool]").forEach(b => b.classList.toggle("active", b === btn));
        syncTerritoryOwnerUi();
        scheduleEditorRender();
      });
    });
    app.querySelector("#editorTerrain").addEventListener("change", e => { state.terrain = e.target.value; });
    app.querySelectorAll("[data-terrain]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.terrain = btn.dataset.terrain;
        terrainSelect.value = state.terrain;
        state.tool = "paint";
        app.querySelectorAll("[data-tool]").forEach(b => b.classList.toggle("active", b.dataset.tool === "paint"));
        syncTerritoryOwnerUi();
      });
    });
    const depositSel = app.querySelector("#editorDepositKind");
    if (depositSel) {
      depositSel.value = state.depositKind || "ore";
      depositSel.addEventListener("change", () => {
        const v = depositSel.value;
        state.depositKind = v === "wood" || v === "grain" || v === "remove" ? v : "ore";
        state.tool = "deposit";
        app.querySelectorAll("[data-tool]").forEach(b => b.classList.toggle("active", b.dataset.tool === "deposit"));
        syncTerritoryOwnerUi();
      });
    }
    const placeUnitSel = app.querySelector("#editorPlaceUnitType");
    if (placeUnitSel) {
      placeUnitSel.value = state.placeUnitType;
      placeUnitSel.addEventListener("change", () => {
        const v = placeUnitSel.value;
        state.placeUnitType = v === "motorized" || v === "mountaineer" || v === "marine" || v === "heavy" || v === "ship" || v === "transport" || v === "supply" ? v : "light";
      });
    }
    app.querySelectorAll("[data-gl]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!window.WOD || typeof WOD.toggleGameplayLayer !== "function") return;
        const layer = btn.dataset.gl;
        WOD.toggleGameplayLayer(layer);
        refreshEditorGameplayLayerButtons();
        if (layer === "terrain") state.editorTerrainDirty = true;
        else if (layer === "diplomacy" && WOD.gameData.layers.diplomacy && typeof WOD.ensureEditorBorderLayer === "function")
          WOD.ensureEditorBorderLayer();
        else if (layer === "territory" && WOD.gameData.layers.territory && typeof WOD.ensureEditorTerritoryOverlay === "function")
          WOD.ensureEditorTerritoryOverlay();
        scheduleEditorRender();
      });
    });

    rebuildOwnerSelect();

    wireFactionEconomyPanel(app);
    wireAlliancePanel(app);

    wireMapBrowserPager();

    const brushEl = app.querySelector("#editorBrushSize");
    if (brushEl) {
      const syncFromBrushDom = () => {
        state.brushSize = Math.max(1, Math.min(EDITOR_BRUSH_SCALE_MAX, parseInt(brushEl.value, 10) || 1));
        syncBrushScaleControls(app);
      };
      brushEl.addEventListener("input", syncFromBrushDom);
      brushEl.addEventListener("change", syncFromBrushDom);
    }
    app.querySelectorAll("[data-brush-scale]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.brushSize = parseInt(btn.dataset.brushScale, 10) || 1;
        syncBrushScaleControls(app);
      });
    });
    syncBrushScaleControls(app);

    const undoB = document.getElementById("editorUndoBtn");
    const redoB = document.getElementById("editorRedoBtn");
    if (undoB) undoB.addEventListener("click", () => editorUndo());
    if (redoB) redoB.addEventListener("click", () => editorRedo());

    document.getElementById("editorAddFaction").addEventListener("click", () => {
      if (state.maxFactionSlots < editorMaxPlayerSlots()) {
        state.maxFactionSlots++;
        rebuildOwnerSelect();
        rebuildUnitPalette();
        renderAlliancePanel();
      }
    });

    app.querySelector("#editorBlank").addEventListener("click", () => {
      WOD.makeBlankMap(parseInt(app.querySelector("#editorSize").value, 10));
      state.missionEventIndex=0;clearMissionMapPick();renderMissionPanel();
      syncEditorTerritoryOverlayDefault();
      syncMaxFactionSlotsFromGameData();
      rebuildOwnerSelect();
      rebuildUnitPalette();
      renderAlliancePanel();
      state.selected = null;
      state.viewPanX = 0;
      state.viewPanY = 0;
      state.viewZoom = 1;
      markEditorMapChanged();
      scheduleEditorRender();
      renderSelection();
      renderMapBrowser();
      if (state.open) editorInitHistory();
    });
    const editorMapPeriod = app.querySelector("#editorMapPeriod");
    const refreshEditorMapKey = () => {
      const mk = app.querySelector("#editorMapKey");
      if (!mk || !WOD || typeof WOD.getTerrainColor !== "function") return;
      mk.innerHTML = terrainTypes
        .map(
          (t) =>
            `<div class="editor-key-row"><span class="editor-swatch" style="background:${WOD.getTerrainColor(t)}"></span>${t.replace("_", " ")}</div>`
        )
        .join("");
    };
    if (editorMapPeriod && window.WOD) {
      editorMapPeriod.addEventListener("change", () => {
        // (an era is built in only once unlocked: the list shows the others locked)
        if (typeof window.wodIsPeriodUnlocked === "function" && !window.wodIsPeriodUnlocked(editorMapPeriod.value)) {
          editorMapPeriod.value = (WOD.gameData && WOD.gameData.gamePeriod) || "modern";
          if (typeof window.showNotification === "function") window.showNotification("Unlock this era in the Shop to build maps in it.");
          return;
        }
        if (typeof WOD.wodApplyGamePeriod === "function") {
          WOD.wodApplyGamePeriod(editorMapPeriod.value, { saveProfile: true });
        }
        refreshEditorMapKey();
      });
      if (typeof WOD.wodRebuildEditorPeriodSelectEl === "function") {
        WOD.wodRebuildEditorPeriodSelectEl(editorMapPeriod);
      } else if (WOD.gameData && WOD.gameData.gamePeriod) {
        editorMapPeriod.value = WOD.gameData.gamePeriod;
      }
    }
    app.querySelector("#editorRandom").addEventListener("click", async () => {
      const edPer = app.querySelector("#editorMapPeriod");
      if (edPer && window.WOD && typeof WOD.wodApplyGamePeriod === "function") {
        WOD.wodApplyGamePeriod(edPer.value, { saveProfile: true });
      }
      document.getElementById("setupMapSize").value = app.querySelector("#editorSize").value;
      WOD.gameData.mapRadius = parseInt(app.querySelector("#editorSize").value, 10);
      WOD.gameData.aiCount = Math.max(1, state.maxFactionSlots - 1);
      WOD.gameData._mapGenOptions = {
        mapShape: state.genShape,
        cities: state.genCities,
        territory: state.genTerritory,
        units: state.genUnits,
      };
      try {
        await WOD.generateMap();
      } catch (e) {
        console.warn(e);
      }
      syncEditorTerritoryOverlayDefault();
      syncMaxFactionSlotsFromGameData();
      rebuildOwnerSelect();
      rebuildUnitPalette();
      renderAlliancePanel();
      state.selected = null;
      state.viewPanX = 0;
      state.viewPanY = 0;
      state.viewZoom = 1;
      markEditorMapChanged();
      scheduleEditorRender();
      renderSelection();
      renderMapBrowser();
      if (state.open) editorInitHistory();
    });
    app.querySelector("#editorSave").addEventListener("click", saveEditorMap);
    let browseLib = app.querySelector("#editorBrowseLib");
    if(browseLib) browseLib.addEventListener("click", () => {
      if (typeof showPanel === "function") showPanel("mapLibrary", { libContext: "editor", returnTo: "editor" });
    });
    app.querySelector("#editorExitBtn").addEventListener("click", closeMapEditor);

    const deleteUnit=app.querySelector('#editorDeleteUnit');
    deleteUnit.addEventListener('pointerdown',e=>e.stopPropagation());
    deleteUnit.addEventListener('click',e=>{e.stopPropagation();deleteSelectedEditorUnits();});
    const canvas = app.querySelector("#editorCanvas");
    const wrap = app.querySelector("#editorCanvasWrap");
    canvas.addEventListener("pointerdown", editorPointerDown);
    canvas.addEventListener("pointermove", editorPointerMove);
    canvas.addEventListener("pointerup", editorPointerUp);
    canvas.addEventListener("pointercancel", editorPointerUp);
    wrap.addEventListener("dragover", e => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
    wrap.addEventListener("drop", onCanvasDrop);
    wrap.addEventListener(
      "wheel",
      (e) => {
        if (!state.open) return;
        e.preventDefault();
        const canvas = document.getElementById("editorCanvas");
        if (!canvas) return;
        const z = Math.exp(-e.deltaY * 0.0012);
        state.viewZoom = Math.max(0.35, Math.min(3.2, state.viewZoom * z));
        clampEditorView();
        scheduleEditorRender();
      },
      { passive: false },
    );

    window.addEventListener("resize", resizeEditorCanvas);

    wireEditorGenerateStrip(app);
    wireMissionPanel(app);
    rebuildUnitPalette();
    wireEditorSaveDialog();
  }

  function openMapEditor() {
    ensureEditorDom();
    // (where the exit button goes: the main menu, unless Custom maps opened the editor and relabels it)
    const exitBtn = document.getElementById("editorExitBtn");
    if (exitBtn) exitBtn.textContent = "← Main menu";
    // (eras bought since the editor was last open are offered; a locked one is not)
    if (window.WOD && typeof WOD.wodRebuildEditorPeriodSelectEl === "function") WOD.wodRebuildEditorPeriodSelectEl(document.getElementById("editorMapPeriod"));
    if (window.WOD && typeof WOD.pauseMenuBackgroundBattle === "function") WOD.pauseMenuBackgroundBattle();
    document.getElementById("mainMenu").classList.add("hidden");
    document.querySelectorAll(".overlay:not(#mainMenu)").forEach(p => p.classList.add("hidden"));
    const app = document.getElementById("mapEditorApp");
    app.classList.add("visible");
    state.open = true;
    state.paintStampKey = null;
    editorBoundsCache = null;
    editorPaintPending = null;
    if (window.WOD && typeof WOD.setEditorSuppressTerrainBake === "function") WOD.setEditorSuppressTerrainBake(true);
    state.owner = 1;
    state.viewPanX = 0;
    state.viewPanY = 0;
    state.viewZoom = 1;
    state.viewPanDrag = null;
    editorPtrs.clear();
    editorPinch = null;
    state.genShape = "island";
    state.genCities = true;
    state.genTerritory = true;
    state.genUnits = true;
    state.territoryPaintOwner = state.owner;
    state.brushSize = 1;
    const brushReset = document.getElementById("editorBrushSize");
    if (brushReset) brushReset.value = "1";
    syncBrushScaleControls(document.getElementById("mapEditorApp"));
    syncTerritoryOwnerUi();
    const genApp = document.getElementById("mapEditorApp");
    if (genApp) {
      genApp.querySelectorAll("[data-ed-shape]").forEach(b => b.classList.toggle("active", b.dataset.edShape === "island"));
      const gC = genApp.querySelector("#editorGenCities");
      const gT = genApp.querySelector("#editorGenTerritory");
      const gU = genApp.querySelector("#editorGenUnits");
      if (gC) gC.checked = true;
      if (gT) {
        gT.checked = true;
        gT.disabled = false;
      }
      if (gU) {
        gU.checked = true;
        gU.disabled = false;
      }
      genApp.querySelectorAll("[data-gen-tab]").forEach(b => b.classList.toggle("active", b.dataset.genTab === "generate"));
      genApp.querySelectorAll("[data-gen-panel]").forEach(p => {
        p.style.display = p.dataset.genPanel === "generate" ? "flex" : "none";
      });
    }
    WOD.makeBlankMap(parseInt(document.getElementById("editorSize").value, 10));
    state.missionEventIndex=0;clearMissionMapPick();
    syncEditorTerritoryOverlayDefault();
    syncMaxFactionSlotsFromGameData();
    state.selected = null;
    state.cityUnitStackTap = null;
    state.editorMarquee = null;
    state.cityMoveAttachedHexRefs = null;
    state.cityMoveGhostAnchor = null;
    state.editorTerrainDirty = true;
    rebuildOwnerSelect();
    rebuildUnitPalette();
    renderAlliancePanel();
    refreshEditorGameplayLayerButtons();
    resizeEditorCanvas();
    renderSelection();
    renderMapBrowser();
    ensureGameMission();
    renderMissionPanel();
    editorInitHistory();
    if (!state._editorKeyHandler) {
      state._editorKeyHandler = (ev) => {
        if (!state.open) return;
        const el = ev.target;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable))
          return;
        const k = ev.key;
        if((k==='Delete'||k==='Backspace')&&['unit','units'].includes(state.selected?.type)) {
          ev.preventDefault();deleteSelectedEditorUnits();return;
        }
        if (ev.ctrlKey && !ev.shiftKey && (k === "z" || k === "Z")) {
          ev.preventDefault();
          editorUndo();
        } else if (ev.ctrlKey && (k === "y" || k === "Y")) {
          ev.preventDefault();
          editorRedo();
        } else if (ev.ctrlKey && ev.shiftKey && (k === "z" || k === "Z")) {
          ev.preventDefault();
          editorRedo();
        }
      };
      document.addEventListener("keydown", state._editorKeyHandler);
    }
  }

  function closeMapEditor() {
    clearMissionMapPick();
    if (editorFrame != null) {
      cancelAnimationFrame(editorFrame);
      editorFrame = null;
    }
    const app = document.getElementById("mapEditorApp");
    if (app) app.classList.remove("visible");
    state.open = false;
    state.paintStampKey = null;
    editorBoundsCache = null;
    editorPaintPending = null;
    if (window.WOD && typeof WOD.setEditorSuppressTerrainBake === "function") WOD.setEditorSuppressTerrainBake(false);
    hideEditorSaveDialog();
    state.editorMarquee = null;
    state.cityMoveAttachedHexRefs = null;
    state.cityMoveGhostAnchor = null;
    if (state._editorKeyHandler) {
      document.removeEventListener("keydown", state._editorKeyHandler);
      state._editorKeyHandler = null;
    }
    state.territoryPainting = false;
    state.viewPanDrag = null;
    editorPtrs.clear();
    editorPinch = null;
    document.getElementById("mainMenu").classList.remove("hidden");
    WOD.invalidateTerrain();
    if (window.WOD && typeof WOD.resumeMenuBackgroundBattle === "function") WOD.resumeMenuBackgroundBattle();
    else if (window.WOD && typeof WOD.bootstrapMenuBackgroundBattle === "function") WOD.bootstrapMenuBackgroundBattle();
    // (opened from Custom maps: back to its Map editor tab; js/map-library.js)
    if (typeof window.wodAfterMapEditorClosed === "function") window.wodAfterMapEditorClosed();
  }

  function resizeEditorCanvas() {
    const canvas = document.getElementById("editorCanvas");
    if (!canvas) return;
    if (!state.open) return;
    canvas.width = canvas.clientWidth || 800;
    canvas.height = canvas.clientHeight || 600;
    state.editorTerrainDirty = true;
    renderEditor();
  }

  function getEditorBaseScale(canvas) {
    const b = bounds();
    return Math.min(canvas.width / Math.max(1, b.w), canvas.height / Math.max(1, b.h)) * 0.92;
  }

  function clampEditorView() {
    const b = bounds();
    const lim = Math.max(b.w, b.h) * 0.52;
    state.viewPanX = Math.max(-lim, Math.min(lim, state.viewPanX));
    state.viewPanY = Math.max(-lim, Math.min(lim, state.viewPanY));
    state.viewZoom = Math.max(0.35, Math.min(3.2, state.viewZoom));
  }

  function editorPointerDown(e) {
    if (!state.open) return;
    const canvas = document.getElementById("editorCanvas");
    if (e.target !== canvas) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (_) { /* ignore */ }
    editorPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (editorPtrs.size === 2) {
      if (state.dragging) {
        state.cityMoveGhostAnchor = null;
        state.cityMoveAttachedHexRefs = null;
        state.editorMarquee = null;
        onEditorUp();
      }
      const pts = [...editorPtrs.values()];
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const dist = Math.max(28, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      editorPinch = { lastDist: dist, lastMidX: midX, lastMidY: midY };
      e.preventDefault();
      return;
    }
    editorPinch = null;
    onEditorDown(e);
  }

  function editorPointerMove(e) {
    if (!state.open) return;
    if (editorPtrs.has(e.pointerId))
      editorPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const canvas = document.getElementById("editorCanvas");
    if (editorPtrs.size >= 2 && editorPinch && canvas) {
      const pts = [...editorPtrs.values()];
      if (pts.length < 2) return;
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const dist = Math.max(28, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      const base = getEditorBaseScale(canvas);
      const oldZ = state.viewZoom;
      const newZ = Math.max(0.35, Math.min(3.2, oldZ * (dist / editorPinch.lastDist)));
      const s = base * oldZ;
      state.viewPanX += (editorPinch.lastMidX - midX) / s;
      state.viewPanY += (editorPinch.lastMidY - midY) / s;
      state.viewZoom = newZ;
      clampEditorView();
      editorPinch.lastDist = dist;
      editorPinch.lastMidX = midX;
      editorPinch.lastMidY = midY;
      scheduleEditorRender();
      e.preventDefault();
      return;
    }
    if (editorPtrs.size === 1 && !editorPinch)
      onEditorMove(e);
  }

  function editorPointerUp(e) {
    editorPtrs.delete(e.pointerId);
    if (editorPtrs.size < 2) editorPinch = null;
    if (editorPtrs.size === 0) onEditorUp(e.type === "pointerup" ? e : undefined);
  }

  function editorWorldPos(event) {
    const canvas = document.getElementById("editorCanvas");
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const b = bounds();
    const vc = { cx: b.cx + state.viewPanX, cy: b.cy + state.viewPanY };
    const scale = getEditorBaseScale(canvas) * state.viewZoom;
    return {
      x: (x - canvas.width / 2) / scale + vc.cx,
      y: (y - canvas.height / 2) / scale + vc.cy,
    };
  }

  function bounds() {
    if (editorBoundsCache) return editorBoundsCache;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const h of WOD.gameData.hexList) {
      minX = Math.min(minX, h.x); maxX = Math.max(maxX, h.x);
      minY = Math.min(minY, h.y); maxY = Math.max(maxY, h.y);
    }
    if (!isFinite(minX)) return { cx: 0, cy: 0, w: 1000, h: 800 };
    editorBoundsCache = { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX + 80, h: maxY - minY + 80 };
    return editorBoundsCache;
  }

  function toCanvas(x, y) {
    const canvas = document.getElementById("editorCanvas");
    if (state.renderView && state.renderView.canvas === canvas) {
      const { vc, scale } = state.renderView;
      return { x: canvas.width / 2 + (x - vc.cx) * scale, y: canvas.height / 2 + (y - vc.cy) * scale, scale };
    }
    const b = bounds();
    const vc = { cx: b.cx + state.viewPanX, cy: b.cy + state.viewPanY };
    const scale = getEditorBaseScale(canvas) * state.viewZoom;
    return { x: canvas.width / 2 + (x - vc.cx) * scale, y: canvas.height / 2 + (y - vc.cy) * scale, scale };
  }

  function canvasPixelToWorld(px, py) {
    const canvas = document.getElementById("editorCanvas");
    if (!canvas || !window.WOD) return { x: 0, y: 0 };
    const b = bounds();
    const vc = { cx: b.cx + state.viewPanX, cy: b.cy + state.viewPanY };
    const scale = getEditorBaseScale(canvas) * state.viewZoom;
    return {
      x: (px - canvas.width / 2) / scale + vc.cx,
      y: (py - canvas.height / 2) / scale + vc.cy,
    };
  }

  function hexUrbanableDry(h) {
    return !!(h && h.type !== "water" && h.type !== "deep_water");
  }

  function collectCityLinkedHexRefs(cityId) {
    const refs = [];
    for (const k of Object.keys(WOD.gameData.hexes || {})) {
      const h = WOD.gameData.hexes[k];
      if (h.cityId === cityId) refs.push(h);
    }
    return refs;
  }

  function stripUrbanLinksFromHexRefs(hexRefs, cityId) {
    for (const h of hexRefs) {
      if (!h || h.cityId !== cityId) continue;
      h.cityId = null;
      if (h.type === "urban") {
        h.type = "grass";
        h.baseColor = WOD.getTerrainColor("grass");
      }
      delete h.urbanVariant;
    }
  }

  function applyUrbanSprawlAtAnchor(city, anchorHex) {
    for (const pt of WOD.getHexesInRadius(anchorHex.q, anchorHex.r, 2)) {
      const h = WOD.gameData.hexes[`${pt.q},${pt.r}`];
      if (hexUrbanableDry(h)) {
        h.type = "urban";
        h.baseColor = WOD.getTerrainColor("urban");
        h.cityId = city.id;
        h.urbanVariant = Math.floor(Math.random() * 5);
      }
    }
  }

  /** After ghost-move: strip old suburb, move city centroid, repaint ring once. */
  function commitCityRelocationIfNeeded() {
    const g = state.cityMoveGhostAnchor;
    if (!g || state.selected?.type !== "city") {
      state.cityMoveGhostAnchor = null;
      state.cityMoveAttachedHexRefs = null;
      return false;
    }
    const city = state.selected.value;
    const target = g.hex;
    if (!target || city.id !== g.cityId) {
      state.cityMoveGhostAnchor = null;
      state.cityMoveAttachedHexRefs = null;
      return false;
    }
    if (city.q === target.q && city.r === target.r) {
      state.cityMoveGhostAnchor = null;
      state.cityMoveAttachedHexRefs = null;
      return false;
    }
    let attached = state.cityMoveAttachedHexRefs;
    if (!attached || !attached.length) attached = collectCityLinkedHexRefs(city.id);
    stripUrbanLinksFromHexRefs(attached, city.id);
    city.q = target.q;
    city.r = target.r;
    city.x = target.x;
    city.y = target.y;
    applyUrbanSprawlAtAnchor(city, target);
    const moved = attached.slice();
    for (const pt of WOD.getHexesInRadius(target.q, target.r, 2)) {
      const h = WOD.gameData.hexes[`${pt.q},${pt.r}`];
      if (h) moved.push(h);
    }
    queueEditorPatch(moved, { terrain: true });
    touchEditorMutation();
    editorRefreshTradeRoutes();
    scheduleEditorRender();
    state.cityMoveGhostAnchor = null;
    state.cityMoveAttachedHexRefs = null;
    return true;
  }

  function finalizeEditorMarquee() {
    const m = state.editorMarquee;
    if (!m) return false;
    const dx = Math.abs(m.bx - m.ax);
    const dy = Math.abs(m.by - m.ay);
    state.editorMarquee = null;
    if (dx < 8 && dy < 8) return false;
    let ax = Math.min(m.ax, m.bx);
    let ay = Math.min(m.ay, m.by);
    let bx = Math.max(m.ax, m.bx);
    let by = Math.max(m.ay, m.by);
    const w0 = canvasPixelToWorld(ax, ay);
    const w1 = canvasPixelToWorld(bx, ay);
    const w2 = canvasPixelToWorld(bx, by);
    const w3 = canvasPixelToWorld(ax, by);
    const wl = Math.min(w0.x, w1.x, w2.x, w3.x);
    const wr = Math.max(w0.x, w1.x, w2.x, w3.x);
    const wt = Math.min(w0.y, w1.y, w2.y, w3.y);
    const wb = Math.max(w0.y, w1.y, w2.y, w3.y);
    const picked = [];
    for (const u of WOD.gameData.entities || []) {
      if (!u || u.hp <= 0) continue;
      if (u.x >= wl && u.x <= wr && u.y >= wt && u.y <= wb) picked.push(u);
    }
    if (picked.length === 0) {
      state.selected = null;
      renderSelection();
      return true;
    }
    if (picked.length === 1) state.selected = { type: "unit", value: picked[0] };
    else state.selected = { type: "units", values: picked };
    renderSelection();
    return true;
  }

  function nearestHex(pos) {
    const coord = WOD.pixelToHex(pos.x, pos.y);
    return WOD.gameData.hexes[`${coord.q},${coord.r}`];
  }

  function nearestCity(pos, maxDist = 55) {
    let best = null, bestD = maxDist * maxDist;
    for (const city of WOD.gameData.cities) {
      const dx = city.x - pos.x, dy = city.y - pos.y, d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = city; }
    }
    return best;
  }

  function nearestUnit(pos, maxDist = 35) {
    let best = null, bestD = maxDist * maxDist;
    for (const unit of WOD.gameData.entities) {
      const dx = unit.x - pos.x, dy = unit.y - pos.y, d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = unit; }
    }
    return best;
  }

  /**
   * Unit stacks visually on cities. Prefer the unit on first click at an overlap;
   * a second click on the same stack selects the city. Clicks that hit only the city
   * ring (not the unit) select the city directly.
   */
  function pickCityOrUnitAt(pos, maxCityDist = 55, maxUnitDist = 35) {
    const maxC = maxCityDist * maxCityDist;
    const maxU = maxUnitDist * maxUnitDist;
    let bestCity = null;
    let bestCityD = maxC;
    for (const city of WOD.gameData.cities) {
      const dx = city.x - pos.x;
      const dy = city.y - pos.y;
      const d = dx * dx + dy * dy;
      if (d < bestCityD) {
        bestCityD = d;
        bestCity = city;
      }
    }
    let bestUnit = null;
    let bestUnitD = maxU;
    for (const unit of WOD.gameData.entities) {
      const dx = unit.x - pos.x;
      const dy = unit.y - pos.y;
      const d = dx * dx + dy * dy;
      if (d < bestUnitD) {
        bestUnitD = d;
        bestUnit = unit;
      }
    }
    const hasCity = bestCity != null;
    const hasUnit = bestUnit != null;
    if (hasCity && hasUnit) {
      const unitUid = bestUnit.uid;
      const cityId = bestCity.id;
      const st = state.cityUnitStackTap;
      const sameStack =
        st &&
        st.cityId === cityId &&
        st.unitUid === unitUid &&
        (pos.x - st.x) * (pos.x - st.x) + (pos.y - st.y) * (pos.y - st.y) < 900;
      if (sameStack) {
        if (st.lastPick === "unit") {
          state.cityUnitStackTap = { cityId, unitUid, x: pos.x, y: pos.y, lastPick: "city" };
          return { kind: "city", value: bestCity };
        }
        state.cityUnitStackTap = { cityId, unitUid, x: pos.x, y: pos.y, lastPick: "unit" };
        return { kind: "unit", value: bestUnit };
      }
      state.cityUnitStackTap = { cityId, unitUid, x: pos.x, y: pos.y, lastPick: "unit" };
      return { kind: "unit", value: bestUnit };
    }
    state.cityUnitStackTap = null;
    if (hasUnit) return { kind: "unit", value: bestUnit };
    if (hasCity) return { kind: "city", value: bestCity };
    return null;
  }

  function findSpawnHexForType(type, pos) {
    let h = nearestHex(pos);
    if (["ship","transport","supply"].includes(type)) {
      if (h && WOD.isWaterHex(h)) return h;
      const coord = WOD.pixelToHex(pos.x, pos.y);
      for (let R = 1; R < 14; R++) {
        for (const pt of WOD.getHexesInRadius(coord.q, coord.r, R)) {
          const hx = WOD.gameData.hexes[`${pt.q},${pt.r}`];
          if (hx && WOD.isWaterHex(hx)) return hx;
        }
      }
      return null;
    }
    return h;
  }

  function onCanvasDrop(ev) {
    ev.preventDefault();
    if (!state.open) return;
    const markerRaw = ev.dataTransfer.getData("application/x-wod-mission-marker");
    if (markerRaw) {
      try {
        const data = JSON.parse(markerRaw);
        if (applyMissionMarkerAtWorldPos(data, editorWorldPos(ev))) clearMissionMapPick();
      } catch (_) { /* ignore */ }
      return;
    }
    const raw =
      ev.dataTransfer.getData("application/x-wod-unit") ||
      ev.dataTransfer.getData("text/plain") ||
      "";
    if (!raw.trim()) return;
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      return;
    }
    const type = data.type;
    if (!type || !["light", "motorized", "mountaineer", "marine", "heavy", "ship", "transport", "supply"].includes(type)) return;
    let faction = parseInt(data.owner, 10);
    if (!Number.isFinite(faction) || faction < 1) faction = 1;
    faction = Math.min(faction, state.maxFactionSlots);
    const pos = editorWorldPos(ev);
    const hex = findSpawnHexForType(type, pos);
    if (!hex) return;
    if (["ship","transport","supply"].includes(type) && !WOD.isWaterHex(hex)) return;
    touchEditorMutation();
    const unit = WOD.createUnitAt(type, hex.x, hex.y, faction);
    state.selected = null;
    renderSelection();
    scheduleEditorRender();
    queueEditorSnapshot();
  }

  function paintAt(pos) {
    const hex = nearestHex(pos);
    if (!hex) return false;

    const brushTargets = paintUsesBrush(state.tool) ? hexesForBrush(hex) : [hex];
    if (paintUsesBrush(state.tool)) {
      const stamp = state.tool + "|" + (state.tool === "territory" ? state.territoryPaintOwner : state.terrain) + "|" + state.brushSize;
      const key = hex.q + "," + hex.r + "|" + stamp;
      if (state.paintStampKey === key) return false;
      state.paintStampKey = key;
    }

    if (state.tool === "territory") {
      const own = Math.max(0, Math.min(state.territoryPaintOwner | 0, state.maxFactionSlots));
      const changed = [];
      for (const h of brushTargets) {
        if (h.owner === own) continue;
        changed.push(h);
      }
      if (!changed.length) return false;
      touchEditorMutation();
      for (const h of changed) WOD.setHexOwner(h, own);
      queueEditorPatch(changed, { owners: true });
      return true;
    }
    if (state.tool === "paint") {
      const changed = [];
      const seen = new Set();
      const add = (h) => {
        if (!h) return;
        const k = h.q + "," + h.r;
        if (seen.has(k)) return;
        seen.add(k);
        changed.push(h);
      };
      let any = false;
      for (const h of brushTargets) {
        const next = state.terrain;
        const same = h.type === next && (next !== "urban" || h.cityId);
        if (!same) {
          any = true;
          h.type = next;
          WOD.gameData._landIncomeCacheDirty=true;
          if(WOD.isWaterHex(h)) WOD.setHexOwner(h,0);
          h.baseColor = WOD.getTerrainColor(next);
          if (next !== "urban") h.cityId = null;
          add(h);
        }
        if (next === "urban") {
          const extras = attachUrbanHex(h);
          if (extras) {
            any = true;
            for (const e of extras) add(e);
          }
        }
      }
      if (!any) return false;
      touchEditorMutation();
      queueEditorPatch(changed, { terrain: true });
      return true;
    }
    if (state.tool === "erase") {
      const changed = [];
      for (const h of brushTargets) {
        let fortIdx = -1;
        if (WOD.gameData.forts && WOD.gameData.forts.length)
          fortIdx = WOD.gameData.forts.findIndex(f => f.q === h.q && f.r === h.r);
        const hospitalIdx=(WOD.gameData.hospitals||[]).findIndex(f=>f.q===h.q&&f.r===h.r);
        const siteIdx=(WOD.gameData.resourceSites||[]).findIndex(s=>s.q===h.q&&s.r===h.r);
        if (h.type === "grass" && !h.cityId && fortIdx < 0 && hospitalIdx < 0 && siteIdx < 0) continue;
        // (a deposit goes with whatever is erased under it)
        if (siteIdx >= 0) { WOD.gameData.resourceSites.splice(siteIdx, 1); WOD.gameData._resourceSitesAuthored = WOD.gameData.resourceSites.length > 0; }
        if(hospitalIdx>=0)WOD.gameData.hospitals.splice(hospitalIdx,1);
        h.type = "grass";
        h.baseColor = WOD.getTerrainColor("grass");
        h.cityId = null;
        if (fortIdx >= 0) WOD.gameData.forts.splice(fortIdx, 1);
        changed.push(h);
      }
      if (!changed.length) return false;
      touchEditorMutation();
      queueEditorPatch(changed, { terrain: true });
      return true;
    }
    if (state.tool === "city") {
      touchEditorMutation();
      createTown(hex);
      queueEditorPatch(hexesInDisk(hex, 2), { terrain: true });
      return true;
    }
    if (state.tool === "unit") {
      const type = state.placeUnitType || "light";
      const uo = Math.max(1, state.owner || 1);
      let at = hex;
      if (["ship","transport","supply"].includes(type) && !(WOD.isWaterHex && WOD.isWaterHex(hex))) {
        at = findSpawnHexForType("ship", pos);
        if (!at) return false;
      }
      touchEditorMutation();
      const unit = WOD.createUnitAt(type, at.x, at.y, uo);
      state.selected = null;
      renderSelection();
      return true;
    }
    if (state.tool === "factory" || state.tool === "harbor") {
      touchEditorMutation();
      let city = nearestCity(pos, 80);
      if (!city) {
        city = createTown(hex);
        queueEditorPatch(hexesInDisk(hex, 2), { terrain: true });
      }
      if (state.tool === "factory") city.hasFactory = true;
      if (state.tool === "harbor") city.hasHarbor = true;
      state.selected = { type: "city", value: city };
      renderSelection();
      return true;
    }
    if (state.tool === "hospital") {
      touchEditorMutation();
      const owner=Math.max(1,state.owner||1);
      if(hex.owner!==owner)WOD.setHexOwner(hex,owner);
      WOD.placeHospitalAtHex(hex,owner,{editor:true});
      return true;
    }
    if (state.tool === "fort") {
      touchEditorMutation();
      const uo = Math.max(1, state.owner || 1);
      if (hex.owner !== uo && typeof WOD.setHexOwner === "function") {
        WOD.setHexOwner(hex, uo);
        queueEditorPatch([hex], { owners: true });
      }
      if (typeof WOD.placeFortAtHex === "function") WOD.placeFortAtHex(hex, uo, { editor: true, suppressNotes: true });
      return true;
    }
    // Deposits: the ones placed here are the map's; with none, every side gets three of its own at the start.
    if (state.tool === "deposit") {
      const kind = state.depositKind || "ore";
      const list = WOD.gameData.resourceSites || (WOD.gameData.resourceSites = []);
      const at = list.findIndex(s => s.q === hex.q && s.r === hex.r);
      if (kind === "remove") {
        if (at < 0) return false;
        list.splice(at, 1);
      } else {
        if (typeof wodResourceSiteCellOk !== "function" || !wodResourceSiteCellOk(hex)) {
          if (typeof window.showNotification === "function") window.showNotification("Deposits go on open land: not on water, mountains, towns, forts, hospitals or bridges.");
          return false;
        }
        if (at >= 0 && list[at].kind === kind) return false;
        const site = wodMakeResourceSite(kind, hex, hex.owner > 0 ? hex.owner : 0);
        if (at >= 0) list[at] = site; else list.push(site);
      }
      WOD.gameData._resourceSitesAuthored = list.length > 0;
      touchEditorMutation();
      scheduleEditorRender();
      return true;
    }
    return false;
  }

  function hexesInDisk(hex, radius) {
    const out = [];
    for (const pt of hexesInHexDisk(hex.q, hex.r, radius)) {
      const h = WOD.gameData.hexes[`${pt.q},${pt.r}`];
      if (h) out.push(h);
    }
    return out;
  }

  function attachUrbanHex(hex) {
    let city = nearestCity(hex, 120);
    let spawned = null;
    if (!city) {
      city = createTown(hex);
      spawned = hexesInDisk(hex, 2);
    }
    hex.cityId = city.id;
    if (typeof hex.urbanVariant !== "number") hex.urbanVariant = Math.floor(Math.random() * 5);
    return spawned;
  }

  function createTown(hex) {
    let city = {
      id: "city_editor_" + Date.now() + "_" + Math.floor(Math.random() * 999),
      name: WOD.cityName(),
      x: hex.x, y: hex.y, q: hex.q, r: hex.r,
      owner: Math.max(0, state.owner), hasFactory: false, hasHarbor: false,
      hp: 1000, maxHp: 1000,
      urbanStyle: Math.floor(Math.random() * 4),
      incomeBonus: 0,
      manpowerBonus: 0,
    };
    touchEditorMutation();
    WOD.gameData.cities.push(city);
    for (const h of hexesInDisk(hex, 2)) {
      if (h.type === "water" || h.type === "deep_water") continue;
      h.type = "urban";
      h.baseColor = WOD.getTerrainColor("urban");
      h.cityId = city.id;
      h.urbanVariant = Math.floor(Math.random() * 5);
    }
    state.selected = { type: "city", value: city };
    editorRefreshTradeRoutes();
    renderSelection();
    return city;
  }

  function paintEditorSegment(pos) {
    const from = state.lastPaintPos || pos;
    const step = Math.max(1, (WOD.gameData.hexRadius || 10) * 0.45);
    const count = Math.max(1, Math.ceil(Math.hypot(pos.x-from.x, pos.y-from.y) / step));
    let changed = false;
    for(let i = 1; i <= count; i++) {
      changed = paintAt({x: from.x+(pos.x-from.x)*i/count, y: from.y+(pos.y-from.y)*i/count}) || changed;
    }
    state.lastPaintPos = pos;
    return changed;
  }

  function onEditorDown(event) {
    if (!state.open) return;
    if (state.missionMapPick && event.button === 0) {
      if (handleMissionMapPickClick(editorWorldPos(event))) {
        event.preventDefault();
        return;
      }
    }
    if (event.button === 1) {
      state.viewPanDrag = { lx: event.clientX, ly: event.clientY };
      state.dragging = true;
      try {
        event.preventDefault();
      } catch (_) {}
      return;
    }
    state.viewPanDrag = null;
    const pos = editorWorldPos(event);
    state.lastPaintPos = pos;
    state.paintStampKey = null;
    state.dragging = true;
    if (state.tool === "territory" && !state.territoryPainting) {
      state.territoryPainting = true;
      WOD.beginHexOwnerBatch();
    }
    if (state.tool === "select" || state.tool === "move") {
      const canvas = document.getElementById("editorCanvas");
      const rect = canvas ? canvas.getBoundingClientRect() : { left: 0, top: 0 };
      state.editorMarquee = null;
      const pick = pickCityOrUnitAt(pos);
      if (pick) {
        if (pick.kind === "city") state.selected = { type: "city", value: pick.value };
        else state.selected = { type: "unit", value: pick.value };
        state.dragKind = pick.kind;
      } else {
        state.dragKind = null;
        state.selected = null;
        const ax = event.clientX - rect.left;
        const ay = event.clientY - rect.top;
        state.editorMarquee = { ax, ay, bx: ax, by: ay };
      }
      renderSelection();
    } else if (!paintAt(pos)) {
      return;
    }
    scheduleEditorRender();
  }

  function onEditorMove(event) {
    if (!state.open || !state.dragging) return;
    if (state.viewPanDrag) {
      const dx = event.clientX - state.viewPanDrag.lx;
      const dy = event.clientY - state.viewPanDrag.ly;
      state.viewPanDrag.lx = event.clientX;
      state.viewPanDrag.ly = event.clientY;
      const canvas = document.getElementById("editorCanvas");
      if (!canvas) return;
      const scale = getEditorBaseScale(canvas) * state.viewZoom;
      state.viewPanX -= dx / scale;
      state.viewPanY -= dy / scale;
      clampEditorView();
      scheduleEditorRender();
      return;
    }
    const canvasMid = document.getElementById("editorCanvas");
    if (!canvasMid) return;
    const posMid = editorWorldPos(event);
    if (state.editorMarquee) {
      const rectM = canvasMid.getBoundingClientRect();
      state.editorMarquee.bx = event.clientX - rectM.left;
      state.editorMarquee.by = event.clientY - rectM.top;
      scheduleEditorRender();
      return;
    }
    if (state.tool === "move" && state.selected) {
      if (state.selected.type === "units") {
        scheduleEditorRender();
        return;
      }
      const hex = nearestHex(posMid);
      if (!hex) return;
      if (state.selected.type === "city") {
        if (!state.cityMoveAttachedHexRefs) {
          state.cityMoveAttachedHexRefs = collectCityLinkedHexRefs(state.selected.value.id).slice();
        }
        state.cityMoveGhostAnchor = {
          cityId: state.selected.value.id,
          hex,
          x: hex.x,
          y: hex.y,
        };
        scheduleEditorRender();
        return;
      }
      touchEditorMutation();
      const obj = state.selected.value;
      obj.x = hex.x;
      obj.y = hex.y;
      obj.q = hex.q;
      obj.r = hex.r;
    } else if (toolIsClickPlace(state.tool)) {
      return;
    } else if (state.tool !== "select") {
      if (!paintEditorSegment(posMid)) return;
    }
    scheduleEditorRender();
  }

  function onEditorUp(event) {
    if(state.open && state.dragging && !state.viewPanDrag && paintUsesBrush(state.tool) && event && Number.isFinite(event.clientX)) {
      paintEditorSegment(editorWorldPos(event));
      scheduleEditorRender();
    }
    state.lastPaintPos = null;
    if (state.open && state.editorMarquee) finalizeEditorMarquee();
    if (state.open && state.territoryPainting) {
      WOD.endHexOwnerBatch();
      state.territoryPainting = false;
    }
    if (state.open && state.cityMoveGhostAnchor && state.selected?.type === "city") commitCityRelocationIfNeeded();
    else {
      state.cityMoveGhostAnchor = null;
      state.cityMoveAttachedHexRefs = null;
    }
    if (state.open && state.editorGestureMutatedMap && !state._snapshotQueued) {
      editorPushSnapshot();
      state.editorGestureMutatedMap = false;
    }
    state.viewPanDrag = null;
    state.dragging = false;
    state.dragKind = null;
    state.paintStampKey = null;
    if (state.open) renderFactionBalanceChart();
  }

  function drawEditorTerrainLayers(ctx, canvas, vc, scale, L) {
    const parts = window.WOD && typeof WOD.getEditorTerrainParts === "function" ? WOD.getEditorTerrainParts() : null;
    if (parts && parts.base && parts.base.width > 1) {
      const x0 = canvas.width / 2 + (parts.minX - vc.cx) * scale;
      const y0 = canvas.height / 2 + (parts.minY - vc.cy) * scale;
      const dw = parts.base.width * scale;
      const dh = parts.base.height * scale;
      ctx.drawImage(parts.base, x0, y0, dw, dh);
      if (L.territory && parts.overlay && parts.overlay.width === parts.base.width && parts.overlay.height === parts.base.height) {
        ctx.save();
        ctx.globalAlpha = 0.32;
        ctx.drawImage(parts.overlay, x0, y0, dw, dh);
        ctx.restore();
      }
      if (L.diplomacy && parts.borders && parts.borders.width === parts.base.width && parts.borders.height === parts.base.height)
        ctx.drawImage(parts.borders, x0, y0, dw, dh);
      return;
    }
    if (typeof WOD.getTerrainBitmap === "function") {
      try {
        const tb = WOD.getTerrainBitmap();
        if (tb && tb.img && tb.width > 0) {
          const x0 = canvas.width / 2 + (tb.minX - vc.cx) * scale;
          const y0 = canvas.height / 2 + (tb.minY - vc.cy) * scale;
          ctx.drawImage(tb.img, x0, y0, tb.width * scale, tb.height * scale);
        }
      } catch (e) { /* ignore */ }
    }
  }

  function renderEditor() {
    const canvas = document.getElementById("editorCanvas");
    if (!canvas || !window.WOD || !WOD.gameData) return;
    if (!state.open) {
      editorFrame = null;
      return;
    }
    const ctx = canvas.getContext("2d");
    const b = bounds();
    const vc = { cx: b.cx + state.viewPanX, cy: b.cy + state.viewPanY };
    const scale = getEditorBaseScale(canvas) * state.viewZoom;
    state.renderView = { canvas, b, scale, vc };
    const L = WOD.gameData.layers;

    ctx.fillStyle = "#154360";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const needHeavyTerrainSync = state.editorTerrainDirty;
    if (needHeavyTerrainSync) {
      state.editorTerrainDirty = false;
      editorPaintPending = null;
    }

    if (needHeavyTerrainSync && typeof WOD.syncTerrainCacheForEditorView === "function") {
      try {
        WOD.syncTerrainCacheForEditorView({
          terrain: L.terrain,
          territory: L.territory,
          diplomacy: L.diplomacy,
          terrainViewMode: WOD.gameData.terrainViewMode,
        });
      } catch (e) { /* ignore snapshot errors during init */ }
    } else {
      flushEditorPatch();
    }
    drawEditorTerrainLayers(ctx, canvas, vc, scale, L);

    if (L.cities) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
      ctx.lineWidth = Math.max(2, scale * 1.8);
      ctx.setLineDash([5, 5]);
      for (const road of WOD.gameData.roads) {
        const pa = toCanvas(road.from.x, road.from.y);
        const pb = toCanvas(road.to.x, road.to.y);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      if (typeof WOD.drawEditorCityAtScreen === "function") {
        for (const city of WOD.gameData.cities) {
          let wx = city.x;
          let wy = city.y;
          if (state.cityMoveGhostAnchor && state.cityMoveGhostAnchor.cityId === city.id) {
            wx = state.cityMoveGhostAnchor.x;
            wy = state.cityMoveGhostAnchor.y;
          }
          const p = toCanvas(wx, wy);
          WOD.drawEditorCityAtScreen(ctx, p.x, p.y, p.scale, city);
        }
      }
    }
    if (L.units && typeof WOD.drawEditorUnitAtScreen === "function") {
      for (const unit of WOD.gameData.entities) {
        const p = toCanvas(unit.x, unit.y);
        WOD.drawEditorUnitAtScreen(ctx, p.x, p.y, p.scale, unit);
      }
    } else if (L.units) {
      for (const unit of WOD.gameData.entities) {
        const p = toCanvas(unit.x, unit.y);
        ctx.fillStyle = unit.colorOverride || factionPalette()[unit.owner] || "#fff";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#050505";
        ctx.stroke();
      }
    }
    if (L.structures !== false && WOD.gameData.forts && typeof WOD.drawEditorFortAtScreen === "function") {
      for (const fort of WOD.gameData.forts) {
        const p = toCanvas(fort.x, fort.y);
        WOD.drawEditorFortAtScreen(ctx, p.x, p.y, p.scale, fort);
      }
    }

    if(L.structures!==false)for(const hospital of WOD.gameData.hospitals||[]){
      const p=toCanvas(hospital.x,hospital.y);ctx.save();ctx.translate(p.x,p.y);ctx.scale(p.scale,p.scale);WOD.wodDrawHospital(ctx,{...hospital,x:0,y:0});ctx.restore();
    }
    if(L.structures!==false&&typeof wodDrawResourceSite==="function")for(const site of WOD.gameData.resourceSites||[]){
      const p=toCanvas(site.x,site.y);ctx.save();ctx.translate(p.x,p.y);ctx.scale(p.scale,p.scale);wodDrawResourceSite(ctx,{...site,x:0,y:0,built:0});ctx.restore();
    }
    if (state.editorMarquee) {
      const mm = state.editorMarquee;
      const ax = Math.min(mm.ax, mm.bx);
      const ay = Math.min(mm.ay, mm.by);
      const nw = Math.abs(mm.bx - mm.ax);
      const nh = Math.abs(mm.by - mm.ay);
      ctx.save();
      ctx.fillStyle = "rgba(75, 227, 150, 0.08)";
      ctx.strokeStyle = "rgba(75, 227, 150, 0.6)";
      ctx.lineWidth = 1.35;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(ax, ay, nw, nh);
      ctx.strokeRect(ax, ay, nw, nh);
      ctx.setLineDash([]);
      ctx.restore();
    }

    const hlTool = state.tool === "select" || state.tool === "move";
    if (hlTool && state.selected) {
      const sel = state.selected;
      ctx.save();
      if (sel.type === "units" && L.units && sel.values && sel.values.length) {
        for (const u of sel.values) {
          const p = toCanvas(u.x, u.y);
          const ur = Math.max(8, (u.radius || 10) * p.scale);
          ctx.strokeStyle = "#f1c40f";
          ctx.lineWidth = 3;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.arc(p.x, p.y, ur + 4, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else if (sel.type === "city" && L.cities && sel.value) {
        const c = sel.value;
        const gx = state.cityMoveGhostAnchor && state.cityMoveGhostAnchor.cityId === c.id ? state.cityMoveGhostAnchor.x : c.x;
        const gy = state.cityMoveGhostAnchor && state.cityMoveGhostAnchor.cityId === c.id ? state.cityMoveGhostAnchor.y : c.y;
        const p = toCanvas(gx, gy);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 35 * p.scale, 0, Math.PI * 2);
        ctx.strokeStyle = "#f1c40f";
        ctx.lineWidth = Math.max(2.5, p.scale * 4);
        ctx.stroke();
      } else if (sel.type === "unit" && L.units && sel.value) {
        const u = sel.value;
        const p = toCanvas(u.x, u.y);
        const ur = Math.max(8, (u.radius || 10) * p.scale);
        ctx.strokeStyle = "#f1c40f";
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, ur + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
    updateUnitDeleteControl(toCanvas);
    drawMissionEventMarkers(ctx, toCanvas);

    if (!state.dragging) renderFactionBalanceChart();
    state.renderView = null;
  }

  function drawMissionEventMarkers(ctx, toCanvas) {
    const m = ensureGameMission();
    const evt = m.events && m.events[state.missionEventIndex];
    if (!evt) return;
    const drawMarker = (wx, wy, color, label) => {
      if (!Number.isFinite(wx) || !Number.isFinite(wy)) return;
      const p = toCanvas(wx, wy);
      const r = Math.max(10, p.scale * 14);
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = Math.max(2, p.scale * 2.2);
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = `bold ${Math.max(10, r * 0.95)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, p.x, p.y);
      ctx.restore();
    };
    (evt.reinforcements || []).forEach((rep, i) => {
      if (rep.anchor === "coords" && rep.x != null && rep.y != null)
        drawMarker(rep.x, rep.y, "rgba(46, 204, 113, 0.82)", "S" + (i + 1));
    });
    (evt.pathOrders || []).forEach((po, i) => {
      if (po.x != null && po.y != null)
        drawMarker(po.x, po.y, "rgba(230, 126, 34, 0.88)", "P" + (i + 1));
    });
  }

  function deleteSelectedEditorUnits() {
    const selection=state.selected;
    if(!state.open||!selection||!['unit','units'].includes(selection.type))return;
    const removed=new Set(selection.type==='units'?selection.values:[selection.value]);
    WOD.gameData.entities=WOD.gameData.entities.filter(u=>!removed.has(u));
    WOD.gameData.selection=(WOD.gameData.selection||[]).filter(u=>!removed.has(u));
    state.selected=null;state.dragging=false;state.editorMarquee=null;
    markEditorMapChanged();rebuildUnitPalette();renderSelection();scheduleEditorRender();
    editorPushSnapshot();state.editorGestureMutatedMap=false;
  }

  function updateUnitDeleteControl(toCanvas) {
    const button=document.getElementById('editorDeleteUnit'),canvas=document.getElementById('editorCanvas');
    if(!button||!canvas)return;
    const u=state.selected?.type==='unit'?state.selected.value:null;
    const show=state.open&&u&&WOD.gameData.entities.includes(u)&&WOD.gameData.layers.units!==false;
    button.hidden=!show;
    if(!show||!toCanvas)return;
    const p=toCanvas(u.x,u.y),rect=canvas.getBoundingClientRect(),wrap=canvas.parentElement.getBoundingClientRect();
    const x=p.x*rect.width/canvas.width,y=p.y*rect.height/canvas.height;
    const radius=Math.max(8,(u.radius||10)*p.scale)*rect.width/canvas.width;
    if(x<0||y<0||x>rect.width||y>rect.height){button.hidden=true;return;}
    button.style.left=(rect.left-wrap.left+Math.min(rect.width-28,Math.max(2,x+radius+4)))+'px';
    button.style.top=(rect.top-wrap.top+Math.min(rect.height-28,Math.max(2,y-radius-24)))+'px';
  }

  function editorEscapeAttribute(value) {
    return String(value??'').replace(/[&"<>]/g,c=>({'&':'&amp;','"':'&quot;','<':'&lt;','>':'&gt;'}[c]));
  }

  function renderSelection() {
    const panel = document.getElementById("editorSelection");
    if (!panel) return;
    updateUnitDeleteControl();
    if (!state.selected) {
      panel.innerHTML = "Nothing selected. Use <strong>Select</strong> for a town/unit, <strong>drag a box</strong> on empty map (Select or Move) to grab several units, or <strong>Move</strong> to reposition.";
      panel.classList.add("editor-hint");
      return;
    }
    panel.classList.remove("editor-hint");
    if (state.selected.type === "units") {
      const vals = state.selected.values;
      if (!vals.length) {
        panel.innerHTML = "";
        panel.classList.add("editor-hint");
        return;
      }
      const refOwner = typeof vals[0].owner === "number" ? vals[0].owner : 1;
      panel.innerHTML = `
        <p class="editor-hint" style="margin:0 0 10px">${vals.length} units selected.</p>
        <div class="editor-row"><label>Faction</label>
          <div class="editor-faction-inline">
            <span class="editor-swatch editor-sel-faction-swatch" id="selOwnerFactionSwatch" title="Faction color"></span>
            <select id="selOwnerFaction" class="editor-sel-faction">${factionOwnerSelectHtml(refOwner)}</select>
          </div>
        </div>
        <p class="editor-hint" style="margin:8px 0 0;font-size:12px">Change faction applies to every selected regiment. To drag-move, select a single unit.</p>
        <button type="button" class="editor-btn" id="bulkApplyFaction" style="width:100%;margin-top:12px">Apply faction to all</button>
        <button type="button" class="editor-btn" id="bulkDeleteUnits" style="width:100%;margin-top:8px">Delete selected units</button>`;
      wireSelectionFactionControls();
      document.getElementById("bulkApplyFaction").onclick = () => {
        const fv = Math.max(0, Math.min(parseInt(document.getElementById("selOwnerFaction").value, 10) || 0, state.maxFactionSlots));
        for (const u of vals) u.owner = fv;
        markEditorMapChanged();
        rebuildUnitPalette();
        scheduleEditorRender();
        editorPushSnapshot();
        state.editorGestureMutatedMap = false;
      };
      document.getElementById("bulkDeleteUnits").onclick=deleteSelectedEditorUnits;
      return;
    }
    const obj = state.selected.value;
    const factionRow = `
        <div class="editor-row"><label>Faction</label>
          <div class="editor-faction-inline">
            <span class="editor-swatch editor-sel-faction-swatch" id="selOwnerFactionSwatch" title="Faction color"></span>
            <select id="selOwnerFaction" class="editor-sel-faction">${factionOwnerSelectHtml(obj.owner)}</select>
          </div>
        </div>`;
    if (state.selected.type === "city") {
      panel.innerHTML = `
        <div class="editor-row"><label>Name</label><input id="selName" value="${editorEscapeAttribute(obj.name)}"></div>
        ${factionRow}
        <div class="editor-row"><label>HP</label><input id="selHp" type="number" value="${obj.hp || 1000}"></div>
        <div class="editor-row"><label>Income bonus</label><input id="selIncome" type="number" value="${obj.incomeBonus || 0}"></div>
        <div class="editor-row"><label>MP bonus</label><input id="selMp" type="number" value="${obj.manpowerBonus || 0}"></div>
        <div class="editor-row"><label>Factory</label><input id="selFactory" type="checkbox" ${obj.hasFactory ? "checked" : ""}></div>
        <div class="editor-row"><label>Admiralty</label><input id="selHarbor" type="checkbox" ${obj.hasHarbor ? "checked" : ""}></div>
        <button type="button" class="editor-btn" id="applySelection" style="width:100%;margin-top:8px">Apply town</button>`;
      wireSelectionFactionControls();
      document.getElementById("applySelection").onclick = () => {
        obj.name = document.getElementById("selName").value || obj.name;
        obj.owner = Math.max(0, Math.min(parseInt(document.getElementById("selOwnerFaction").value, 10) || 0, state.maxFactionSlots));
        obj.hp = parseInt(document.getElementById("selHp").value, 10) || obj.hp;
        obj.incomeBonus = parseInt(document.getElementById("selIncome").value, 10) || 0;
        obj.manpowerBonus = parseInt(document.getElementById("selMp").value, 10) || 0;
        obj.hasFactory = document.getElementById("selFactory").checked;
        obj.hasHarbor = document.getElementById("selHarbor").checked;
        markEditorMapChanged();
        scheduleEditorRender();
        editorPushSnapshot();
        state.editorGestureMutatedMap = false;
      };
    } else {
      panel.innerHTML = `
        <div class="editor-row"><label>Name</label><input id="selName" value="${editorEscapeAttribute(obj.name)}"></div>
        ${factionRow}
        <div class="editor-row"><label>Type</label><select id="selType"><option value="light">Infantry</option><option value="motorized">${wodSpecialistLabel("motorized",WOD.gameData.gamePeriod)}</option><option value="mountaineer">${wodSpecialistLabel("mountaineer",WOD.gameData.gamePeriod)}</option><option value="marine">Marines</option><option value="heavy">Armor</option><option value="ship">Ship</option><option value="transport">Transport</option><option value="supply">Supply ship</option></select></div>
        <div class="editor-row"><label>HP</label><input id="selHp" type="number" value="${obj.hp || 100}"></div>
        <div class="editor-row"><label>Speed</label><input id="selSpeed" type="number" value="${obj.speed || 10}"></div>
        <div class="editor-row"><label>Damage</label><input id="selDamage" type="number" value="${obj.damage || 10}"></div>
        <div class="editor-row"><label>Manpower</label><input id="selManpower" type="number" value="${obj.manpower || 1000}"></div>
        <div class="editor-row"><label>Tanks</label><input id="selTanks" type="number" value="${obj.tanks || 0}"></div>
        <div class="editor-row"><label>Color override</label><input id="selColor" type="color" value="${obj.colorOverride || "#2ecc71"}"></div>
        <p class="editor-hint">Owner 1 uses your unit skin; other owners use the AI skin, as set in the Shop.</p>
        <button type="button" class="editor-btn" id="applySelection" style="width:100%;margin-top:8px">Apply unit</button>`;
      document.getElementById("selType").value = obj.type || "light";
      wireSelectionFactionControls();
      document.getElementById("applySelection").onclick = () => {
        obj.name = document.getElementById("selName").value || obj.name;
        let ov = parseInt(document.getElementById("selOwnerFaction").value, 10);
        if (!Number.isFinite(ov)) ov = typeof obj.owner === "number" ? obj.owner : 1;
        obj.owner = Math.max(0, Math.min(ov, state.maxFactionSlots));
        obj.type = document.getElementById("selType").value;
        obj.hp = parseInt(document.getElementById("selHp").value, 10) || obj.hp;
        obj.maxHp = Math.max(obj.maxHp || obj.hp, obj.hp);
        obj.speed = parseFloat(document.getElementById("selSpeed").value) || obj.speed;
        obj.damage = parseFloat(document.getElementById("selDamage").value) || obj.damage;
        obj.range = obj.type === "ship" ? 80 : 50; // ranges are fixed by type (wodUnitWeaponRange in js/game.js)
        obj.manpower = parseInt(document.getElementById("selManpower").value, 10) || obj.manpower;
        obj.maxManpower = Math.max(obj.maxManpower || obj.manpower, obj.manpower);
        obj.tanks = parseInt(document.getElementById("selTanks").value, 10) || 0;
        obj.maxTanks = Math.max(obj.maxTanks || obj.tanks, obj.tanks);
        obj.colorOverride = document.getElementById("selColor").value;
        markEditorMapChanged();
        rebuildUnitPalette();
        scheduleEditorRender();
        editorPushSnapshot();
        state.editorGestureMutatedMap = false;
      };
    }
  }

  function saveEditorMap() {
    showEditorSaveDialog();
  }

  function makeThumbnail() {
    const canvas = document.getElementById("editorCanvas");
    try { return canvas.toDataURL("image/png"); } catch { return ""; }
  }

  function renderMapBrowser() {
    const browser = document.getElementById("mapBrowser");
    if (!browser) return;
    const pager = document.getElementById("mapBrowserPager");
    const pageLabel = document.getElementById("mapBrowserPageLabel");
    const prevBtn = document.getElementById("mapBrowserPrev");
    const nextBtn = document.getElementById("mapBrowserNext");
    const saved =
      typeof window.wodGetSavedMapsList === "function" ? window.wodGetSavedMapsList() : [];
    browser.textContent = "";
    if (saved.length === 0) {
      state.mapBrowserPage = 0;
      if (pager) pager.hidden = true;
      browser.innerHTML = `<div class="editor-hint">No maps saved yet. Press <strong>Save to library…</strong> or open <strong>Browse library…</strong>.</div>`;
      return;
    }
    const pag = savedMapsPagination(state.mapBrowserPage, saved.length);
    state.mapBrowserPage = pag.page;
    const pageItems = saved.slice(pag.start, pag.end);
    if (pager) {
      pager.hidden = false;
      if (pageLabel) pageLabel.textContent = `Page ${pag.page + 1} / ${pag.totalPages} (${saved.length} saves)`;
      if (prevBtn) {
        prevBtn.disabled = pag.page <= 0;
        prevBtn.toggleAttribute("disabled", pag.page <= 0);
      }
      if (nextBtn) {
        const last = pag.page >= pag.totalPages - 1;
        nextBtn.disabled = last;
        nextBtn.toggleAttribute("disabled", last);
      }
    }
    for (const m of pageItems) {
      const card = document.createElement("div");
      card.className = "map-card";
      card.dataset.mapId = m.id || "";

      const img = document.createElement("img");
      img.className = "map-thumb";
      img.alt = "";
      img.src =
        typeof window.wodSavedMapThumbUrl === "function"
          ? window.wodSavedMapThumbUrl(m, 120, 72)
          : m.thumb || m.thumbnail || "";

      const mid = document.createElement("div");
      const title = document.createElement("div");
      title.className = "map-name";
      title.textContent = m.name || "Map";
      const meta = document.createElement("div");
      meta.className = "map-meta";
      meta.textContent = new Date(m.savedAt || m.date || Date.now()).toLocaleString();
      mid.appendChild(title);
      mid.appendChild(meta);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "map-card-del";
      del.title = "Remove from library";
      del.textContent = "Del";

      card.appendChild(img);
      card.appendChild(mid);
      card.appendChild(del);

      card.addEventListener("click", (ev) => {
        if (ev.target.closest(".map-card-del")) return;
        const id = card.dataset.mapId;
        const map = saved.find((x) => String(x.id) === String(id));
        if (!map || !map.data) return;
        WOD.loadMapData(map.data);
        syncEditorTerritoryOverlayDefault();
        state.selected = null;
        state.missionEventIndex = 0;
        state.viewPanX = 0;
        state.viewPanY = 0;
        state.viewZoom = 1;
        markEditorMapChanged();
        renderSelection();
        renderMissionPanel();
        scheduleEditorRender();
        if (state.open) editorInitHistory();
      });
      del.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const id = card.dataset.mapId;
        if (!id || !confirm("Delete this map from your library?")) return;
        if (typeof window.wodDeleteSavedMapById === "function") window.wodDeleteSavedMapById(id);
        const after =
          typeof window.wodGetSavedMapsList === "function" ? window.wodGetSavedMapsList() : [];
        const newPag = savedMapsPagination(state.mapBrowserPage, after.length);
        state.mapBrowserPage = newPag.page;
        renderMapBrowser();
      });

      browser.appendChild(card);
    }
  }

  function refreshSavedMapsUisAfterNewSave() {
    state.mapBrowserPage = 0;
    state.editorSaveListPage = 0;
    renderMapBrowser();
  }

  window.wodNotifySavedMapsChanged = refreshSavedMapsUisAfterNewSave;

  window.wodNotifyEditorMapChanged = function () {
    if (!state.open) return;
    syncEditorTerritoryOverlayDefault();
    syncMaxFactionSlotsFromGameData();
    rebuildOwnerSelect();
    rebuildUnitPalette();
    renderAlliancePanel();
    state.selected = null;
    state.cityUnitStackTap = null;
    state.editorMarquee = null;
    state.cityMoveAttachedHexRefs = null;
    state.cityMoveGhostAnchor = null;
    state.editorTerrainDirty = true;
    scheduleEditorRender();
    renderSelection();
    renderMapBrowser();
    editorInitHistory();
  };

  window.wodEditorAfterLoadMapData = function () {
    if (!state.open) return;
    state.selected=null;clearMissionMapPick();renderSelection();
    const size=document.getElementById('editorSize');if(size)size.value=String(WOD.gameData.mapRadius);
    const period=document.getElementById('editorMapPeriod');if(period)period.value=WOD.gameData.gamePeriod||'modern';
    syncEditorTerritoryOverlayDefault();scheduleEditorRender();
    syncMaxFactionSlotsFromGameData();
    rebuildOwnerSelect();
    rebuildUnitPalette();
    renderAlliancePanel();
    state.missionEventIndex = 0;
    ensureGameMission();
    renderMissionPanel();
  };

  window.openMapEditor = openMapEditor;
  window.closeMapEditor = closeMapEditor;
  window.renderMapBrowser = renderMapBrowser;
  window.wodEnsureMapEditorDom = ensureEditorDom;
  window.wodShowEditorSaveToLibraryDialog = function () {
    ensureEditorDom();
    showEditorSaveDialog();
  };
})();
