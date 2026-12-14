// Mission and scenario helpers.
// Part of the game script; loaded by index.html in a fixed order (see the list there).

/** Marks the active mission as completed in persistent progress (unlocks the next one). */
function wodRecordMissionCompleted() {
    if(gameState !== 'PLAYING' || gameData.menuAttractMode) return;
    let entry = gameData._selectedMissionEntry;
    if(!entry || !entry.id || !gameData.mission) return;
    if(!wodProgress) return;
    // (a community scenario, js/map-library.js: no mission to unlock or mark done)
    if(entry.community) { showNotification('Scenario complete!'); return; }
    if(entry.storeMission) {
        if(!wodProgress.storeMissions) wodProgress.storeMissions = { completed: {}, spent: {} };
        if(!wodProgress.storeMissions.completed) wodProgress.storeMissions.completed = {};
        if(wodProgress.storeMissions.completed[entry.id]) return;
        wodProgress.storeMissions.completed[entry.id] = true;
        if(entry.packId) {
            const pack=wodShopMapCatalog.find(p=>p.id===entry.packId);
            if(pack?.stages?.every(s=>wodIsStoreMissionCompleted(s.id)))wodProgress.storeMissions.completed[pack.id]=true;
        }
        // (every store battle and unlocked campaign stage stays replayable; a win is recorded once)
        showNotification(entry.packId?(wodIsStoreMissionCompleted(entry.packId)?'Campaign pack complete!':'Stage complete — next stage unlocked!'):'Store mission complete!');
        wodBumpLifetime('missionsCompleted', 1);
        persistWodProgressNow();
        checkWodAchievements();
        return;
    }
    if(!wodProgress.missions) wodProgress.missions = { completed: {} };
    if(!wodProgress.missions.completed) wodProgress.missions.completed = {};
    if(wodProgress.missions.completed[entry.id]) return;
    wodProgress.missions.completed[entry.id] = true;
    wodBumpLifetime('missionsCompleted', 1);
    persistWodProgressNow();
    checkWodAchievements();
    showNotification('Mission complete — next mission unlocked!');
}
function wodIsMissionCompleted(missionId) {
    return !!(wodProgress && wodProgress.missions && wodProgress.missions.completed && wodProgress.missions.completed[missionId]);
}
function wodIsStoreMissionCompleted(missionId) {
    return !!(wodProgress && wodProgress.storeMissions && wodProgress.storeMissions.completed && wodProgress.storeMissions.completed[missionId]);
}
// (store battles were once one-shot: a win set storeMissions.spent and locked the battle. Every store mission is
// replayable now; old spent flags are still merged and synced but nothing reads them.)
function wodStoreMissionPlayable(entry) {
    if(!entry || !entry.id) return false;
    if(!wodOwnsShopVisual(wodShopMapShopId(entry.packId||entry.id))) return false;
    if(entry.packId) {
        const pack=wodShopMapCatalog.find(p=>p.id===entry.packId),index=pack?.stages?.findIndex(s=>s.id===entry.id);
        if(!pack||index==null||index<0||!pack.stages.slice(0,index).every(s=>wodIsStoreMissionCompleted(s.id)))return false;
    }
    return true;
}
/** Mission N is playable when it is the first mission or the previous one is completed. */
function wodIsMissionUnlocked(index, catalog) {
    if(index <= 0) return true;
    let prev = catalog[index - 1];
    return !!(prev && wodIsMissionCompleted(prev.id));
}
let wodMissionCatalog = [];
let wodMissionCatalogLoaded = false;
let wodMissionRenderToken = 0;
let _wodSelectedMissionId = null;
let _wodMissionListTab = 'campaign';
 // 'campaign' | 'store' | 'custom'
let _wodCustomMissionEntries = [];
let wodMissionTabsBound = false;
async function wodLoadMissionCatalog() {
    if(wodMissionCatalogLoaded) return wodMissionCatalog;
    try {
        let res = await fetch(WOD_MISSIONS_DIR + 'manifest.json', { cache: 'no-cache' });
        if(!res.ok) throw new Error('mission list missing');
        let json = await res.json();
        wodMissionCatalog = (json.missions || []).filter(m => m && m.id && m.file).map(m => Object.assign({}, m, { storeMission: false }));
    } catch(e) {
        wodMissionCatalog = [];
        console.warn('wodLoadMissionCatalog', e);
    }
    wodMissionCatalogLoaded = true;
    return wodMissionCatalog;
}
function wodGetActiveMissionCatalog() {
    if(_wodMissionListTab === 'custom') return (_wodCustomMissionEntries = wodCustomMissionEntries());
    if(_wodMissionListTab === 'store') {
        return wodShopMissionStages().map(m => Object.assign({}, m, {
            storeMission: true,
            packType: m.packType || m.pack || 'replayable'
        }));
    }
    return wodMissionCatalog;
}
function wodFindMissionEntryById(id) {
    if(!id) return null;
    let custom = _wodCustomMissionEntries.find(m => m.id === id);
    if(custom) return custom;
    let camp = wodMissionCatalog.find(m => m.id === id);
    if(camp) return Object.assign({}, camp, { storeMission: false });
    let store = wodShopMissionStages().find(m => m.id === id);
    if(store) return Object.assign({}, store, { storeMission: true, packType: store.packType || store.pack || 'replayable' });
    return null;
}
function wodInitMissionSourceTabs() {
    if(wodMissionTabsBound) return;
    wodMissionTabsBound = true;
    document.querySelectorAll('#missionsPanel [data-mission-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            let tab = btn.getAttribute('data-mission-tab') || 'campaign';
            if(tab === _wodMissionListTab) return;
            _wodMissionListTab = tab;
            document.querySelectorAll('#missionsPanel [data-mission-tab]').forEach(b => {
                let on = b.getAttribute('data-mission-tab') === tab;
                b.classList.toggle('active', on);
                b.setAttribute('aria-selected', on ? 'true' : 'false');
            });
            void wodRefreshMissionsPanel();
        });
    });
}
function wodMissionDataLooksValid(data) {
    if(!data || !Array.isArray(data.hexList) || !data.hexList.length) return false;
    let mission = typeof wodNormalizeMission === 'function' ? wodNormalizeMission(data.mission) : data.mission;
    return !!(mission && Array.isArray(mission.events));
}
function wodPaintMissionPreviewPlaceholder(cnv, msg) {
    if(!cnv || !cnv.getContext) return;
    let ctx = cnv.getContext('2d');
    ctx.fillStyle = '#0f1823';
    ctx.fillRect(0, 0, cnv.width, cnv.height);
    ctx.fillStyle = '#9db3c7';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(msg || 'Loading…', cnv.width / 2, cnv.height / 2);
}
async function wodFetchMissionData(entry, opts) {
    opts = opts || {};
    if(!entry || !entry.id) return null;
    if(entry.custom) return wodCustomMissionData(entry, { noBuy: true });
    if(!opts.force && wodMissionDataCache[entry.id]) return wodMissionDataCache[entry.id];
    let file = entry.file || (entry.id + '.json');
    let dir = entry.storeMission ? WOD_SHOP_MAPS_DIR : WOD_MISSIONS_DIR;
    try {
        let res = await fetch(dir + file, { cache: 'no-cache' });
        if(!res.ok) throw new Error('mission file missing (' + res.status + ')');
        let data = await res.json();
        if(!wodMissionDataLooksValid(data)) throw new Error('invalid mission export');
        wodMissionDataCache[entry.id] = data;
        return data;
    } catch(e) {
        console.warn('wodFetchMissionData', entry.id, e);
        if(opts.force) delete wodMissionDataCache[entry.id];
        return null;
    }
}
function wodMissionTriggerSummary(data) {
    if(!data || !data.mission || !Array.isArray(data.mission.events)) return '';
    let types = [];
    for(let evt of data.mission.events) {
        let t = evt && evt.trigger && evt.trigger.type;
        if(t && !types.includes(t)) types.push(t);
    }
    let labels = { timer: 'timer', time_survived: 'survival', troops_killed: 'kill goal' };
    return types.map(t => labels[t] || t).join(', ');
}
function wodSelectMissionEntry(entry) {
    _wodSelectedMissionId = entry && entry.id ? entry.id : null;
    let startBtn = document.getElementById('wodMissionStartBtn');
    if(startBtn) {
        startBtn.disabled = !_wodSelectedMissionId || !!(entry?.storeMission&&!wodStoreMissionPlayable(entry));
        startBtn.textContent = wodMissionStartLabel(entry);
    }
    let list = document.getElementById('wodMissionList');
    if(list) {
        list.querySelectorAll('.wod-mission-row, .wod-mission-codex-card').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.missionId === _wodSelectedMissionId);
        });
    }
    let meta = document.getElementById('wodMissionMeta');
    let cv = document.getElementById('wodMissionPreview');
    if(!entry) {
        if(meta) meta.innerHTML = '<p class="wod-map-lib-meta-empty">Select a mission to preview.</p>';
        if(cv) {
            let ctx = cv.getContext('2d');
            if(ctx) ctx.clearRect(0, 0, cv.width, cv.height);
        }
        return;
    }
    if(meta) meta.innerHTML = '<p><strong' + (entry.custom ? ' data-no-i18n' : '') + '>' + wodEscapeHtml(entry.name || entry.id) + '</strong></p><p class="wod-map-lib-meta-sub">Loading preview…</p>';
    if(cv) wodPaintMissionPreviewPlaceholder(cv, 'Loading map…');
    void wodFetchMissionData(entry).then(data => {
        if(_wodSelectedMissionId !== entry.id) return;
        if(entry.custom) { wodRenderCustomMissionMeta(entry, data, meta, cv); return; }
        if(!data) {
            if(meta) meta.innerHTML = '<p><strong>' + (entry.name || entry.id) + '</strong></p><p class="wod-map-lib-meta-sub" style="color:#e74c3c">Could not load this mission. Try again from the main menu.</p>';
            if(cv) wodPaintMissionPreviewPlaceholder(cv, 'Load failed');
            return;
        }
        let evtN = (data.mission && data.mission.events) ? data.mission.events.length : 0;
        let trig = wodMissionTriggerSummary(data);
        let html = '<p><strong>' + (entry.name || data.mission.title || entry.id) + '</strong></p>';
        if(entry.date)html+='<p class="wod-map-lib-meta-sub">'+wodEscapeHtml(entry.date)+' · '+wodEscapeHtml(wodPeriodLabel(entry.gamePeriod||'modern'))+'</p>';
        if(entry.description&&entry.description!==entry.history) html += '<p>' + wodEscapeHtml(entry.description) + '</p>';
        let vic = data.mission?.objective?.label || ((data.mission && data.mission.victoryMode === 'annihilation') ? 'Annihilation' : 'Domination');
        html += '<p class="wod-map-lib-meta-sub"><span>Victory: ' + vic + '</span> · <span>' + (evtN === 1 ? '1 battle event' : evtN + ' battle events') + '</span>';
        if(trig) html += ' · <span>' + trig + '</span>';
        html += '</p>';
        if(entry.storeMission) {
            html += '<p class="wod-map-lib-meta-sub">' + (entry.packId?wodEscapeHtml(entry.packName)+' · Stage '+(entry.stageIndex+1)+' / '+entry.stageCount+' · Complete stages in order. Unlocked stages are replayable.':'Replayable mission.') + '</p>';
            if(entry.packId&&!wodStoreMissionPlayable(entry))html+='<p class="wod-map-lib-meta-sub">Locked — complete all preceding stages first.</p>';
            if(entry.history)html+='<p><strong>Historical context:</strong> '+wodEscapeHtml(entry.history)+'</p>';
            if(data.mission?.battlefield?.note)html+='<p><strong>Battlefield:</strong> '+wodEscapeHtml(data.mission.battlefield.note)+'</p>';
            if(entry.adaptation)html+='<p class="wod-map-lib-meta-sub">'+wodEscapeHtml(entry.adaptation)+'</p>';
            if(entry.sources?.length)html+='<p class="wod-map-lib-meta-sub">Sources: '+entry.sources.map((url,i)=>'<a href="'+wodEscapeHtml(url)+'" target="_blank" rel="noopener">Historical reference '+(i+1)+'</a>').join(' · ')+'</p>';
        }
        if(meta) meta.innerHTML = html;
        if(cv) {
            cv.width=960;cv.height=560;
            try { wodPaintMapDataOnCanvas(cv, data); }
            catch(e) {
                console.warn('wodSelectMissionEntry preview', e);
                wodPaintMissionPreviewPlaceholder(cv, 'Preview unavailable');
            }
        }
    });
}
async function wodRefreshMissionsPanel() {
    let token = ++wodMissionRenderToken;
    wodInitMissionSourceTabs();
    document.querySelectorAll('#missionsPanel [data-mission-tab]').forEach(b => {
        let on = b.getAttribute('data-mission-tab') === _wodMissionListTab;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    let list = document.getElementById('wodMissionList');
    let empty = document.getElementById('wodMissionEmpty');
    let emptyHint = document.getElementById('wodMissionEmptyHint');
    let layout = document.querySelector('#missionsPanel .wod-map-lib-layout');
    let sub = document.getElementById('wodMissionPanelSub');
    if(!list) return;
    list.innerHTML = '';
    _wodSelectedMissionId = null;
    let startBtn = document.getElementById('wodMissionStartBtn');
    if(startBtn) startBtn.disabled = true;
    wodSelectMissionEntry(null);
    await wodLoadMissionCatalog();
    await wodLoadShopMapCatalog();
    if(token !== wodMissionRenderToken) return;

    let storeTab = _wodMissionListTab === 'store', customTab = _wodMissionListTab === 'custom';
    if(sub) {
        sub.textContent = customTab
            ? 'Your own maps and scenarios from the Map Editor, and the Community maps you played. Scenarios start as missions; maps open the battle setup.'
            : storeTab
            ? 'Purchased missions and historical campaigns. Win each campaign stage to unlock the next; unlocked stages remain replayable.'
            : 'Ten linked battles across land and sea. Win each mission to unlock the next.';
    }
    let customBtn = document.getElementById('wodMissionCustomMapsBtn');
    if(customBtn) customBtn.classList.toggle('hidden', !customTab);

    let catalog = wodGetActiveMissionCatalog();
    if(storeTab) {
        catalog = catalog.filter(e => wodOwnsShopVisual(wodShopMapShopId(e.packId||e.id)));
    }

    if(!catalog.length) {
        list.classList.remove('wod-mission-codex');
        let missionPanel = document.getElementById('missionsPanel');
        if(missionPanel) missionPanel.classList.toggle('wod-store-codex', storeTab);
        if(empty) empty.classList.remove('hidden');
        if(emptyHint) {
            emptyHint.textContent = customTab
                ? 'Build a map or scenario in Custom maps → Map editor, or play one from Community maps. They show up here.'
                : storeTab
                ? 'Buy missions in the Shop → Missions tab. Owned store missions will show up here.'
                : 'Missions could not be loaded. Return to the main menu and try again.';
        }
        if(layout) layout.style.display = 'none';
        return;
    }
    if(empty) empty.classList.add('hidden');
    if(layout) layout.style.display = '';
    list.classList.toggle('wod-mission-codex', storeTab);
    let missionPanel = document.getElementById('missionsPanel');
    if(missionPanel) missionPanel.classList.toggle('wod-store-codex', storeTab);

    if(customTab) { wodRenderCustomMissionList(list, catalog); return; }
    let previousPack=null;
    for(let entry of catalog) {
        if(storeTab&&entry.packId&&entry.packId!==previousPack) {
            const heading=document.createElement('header');heading.className='wod-store-pack-heading';
            const pack=wodShopMapCatalog.find(p=>p.id===entry.packId),done=pack.stages.filter(s=>wodIsStoreMissionCompleted(s.id)).length;
            heading.innerHTML='<strong>'+wodEscapeHtml(entry.packName)+'</strong><span>'+done+' / '+pack.stages.length+' stages complete · play in order</span>';list.appendChild(heading);
        }
        previousPack=entry.packId||null;
        let btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.missionId = entry.id;
        if(storeTab) {
            let done = wodIsStoreMissionCompleted(entry.id);
            let playable = wodStoreMissionPlayable(entry);
            btn.className = 'wod-mission-codex-card' + (playable ? '' : ' locked');
            let tag = entry.packId?(done?'Complete':playable?'Ready':'Locked'):(done?'Done':'Ready');
            btn.title = entry.description || entry.name || entry.id;
            btn.innerHTML =
                '<span class="shop-codex-art"><canvas width="148" height="148" aria-hidden="true"></canvas></span>' +
                '<span class="shop-codex-tag">' + tag + '</span>' +
                '<span class="shop-codex-name">' + (entry.packId?(entry.stageIndex+1)+'. ':'') + wodEscapeHtml(entry.name || entry.id) + '</span>';
            void wodFetchMissionData(entry).then(data => {
                if(!btn.isConnected || !data) return;
                let cv = btn.querySelector('canvas');
                if(cv) {
                    try { wodPaintMapDataOnCanvas(cv, data); } catch(_) {}
                }
            });
            btn.dataset.locked=playable?'false':'true';
            btn.setAttribute('aria-label',(playable?'Preview ':'Preview locked stage: ')+(entry.name||entry.id));
            btn.addEventListener('click',()=>wodSelectMissionEntry(entry));
        } else {
            let idx = wodMissionCatalog.indexOf(entry);
            let unlocked = wodIsMissionUnlocked(idx, wodMissionCatalog);
            let done = wodIsMissionCompleted(entry.id);
            btn.className = 'wod-mission-row' + (unlocked ? '' : ' locked') + (done ? ' completed' : '');
            let badge = done ? '<span class="wod-mission-row-badge done">✓ Completed</span>'
                : (unlocked ? '' : '<span class="wod-mission-row-badge lock">🔒 Locked</span>');
            btn.innerHTML =
                '<span class="wod-mission-row-title">' + (entry.name || entry.id) + badge + '</span>' +
                (unlocked && entry.description ? '<span class="wod-mission-row-desc">' + entry.description + '</span>'
                    : (!unlocked ? '<span class="wod-mission-row-desc">Complete the previous mission to unlock.</span>' : ''));
            if(unlocked) btn.addEventListener('click', () => wodSelectMissionEntry(entry));
            else btn.addEventListener('click', () => showNotification('Locked — complete the previous mission first.'));
        }
        list.appendChild(btn);
    }

    let auto = null;
    if(storeTab) {
        for(let e of catalog) {
            if(wodStoreMissionPlayable(e)&&!wodIsStoreMissionCompleted(e.id)) { auto = e; break; }
        }
        if(!auto)auto=catalog.find(wodStoreMissionPlayable);
    } else {
        for(let i = 0; i < wodMissionCatalog.length; i++) {
            if(!wodIsMissionUnlocked(i, wodMissionCatalog)) break;
            auto = wodMissionCatalog[i];
            if(!wodIsMissionCompleted(auto.id)) break;
        }
    }
    if(auto) wodSelectMissionEntry(auto);
}
async function wodApplyMissionEntry(entry) {
    if(!entry || !entry.id) return false;
    if(entry.storeMission&&!wodStoreMissionPlayable(entry)){showNotification('Locked — own the pack and complete the preceding stages first.');return false;}
    let data = await wodFetchMissionData(entry, { force: true });
    if(!data) return false;
    if(window.WOD && typeof WOD.loadMapData === 'function') WOD.loadMapData(data, { official: true });
    else return false;
    gameData.loadedCustomMap = true;
    gameData._selectedMissionEntry = entry;
    gameData._soloMapPreviewMatchesStart = true;
    gameData._soloPreviewSnapshot = null;
    wodSyncSetupControlsFromLoadedMap();
    wodAssignMatchGenerals(null);
    if(entry.aiCount != null) {
        let n = Math.max(1, Math.min(WOD_MAX_AI_OPPONENTS, parseInt(entry.aiCount, 10) || 1));
        gameData.aiCount = n;
        let aiEl = document.getElementById('setupAI');
        if(aiEl) aiEl.value = String(n);
    } else {
        let owners = new Set();
        for(let c of gameData.cities || []) if(c && c.owner > 1) owners.add(c.owner);
        let aiN = Math.max(1, Math.min(WOD_MAX_AI_OPPONENTS, owners.size || 1));
        gameData.aiCount = aiN;
        let aiEl = document.getElementById('setupAI');
        if(aiEl) aiEl.value = String(aiN);
    }
    if(!gameData.mission) {
        console.warn('wodApplyMissionEntry: mission definition missing after load');
        return false;
    }
    return true;
}
function wodWireMissionStartButtonOnce() {
    let btn = document.getElementById('wodMissionStartBtn');
    if(!btn || btn.dataset.wired === '1') return;
    btn.dataset.wired = '1';
    btn.addEventListener('click', () => {
        let entry = wodFindMissionEntryById(_wodSelectedMissionId);
        if(!entry) {
            showNotification('Select a mission first.');
            return;
        }
        if(entry.custom) { void wodStartCustomMissionEntry(entry, btn); return; }
        if(entry.storeMission) {
            if(!wodStoreMissionPlayable(entry)) {
                showNotification('Unlock this mission in the Shop first.');
                return;
            }
        } else {
            let idx = wodMissionCatalog.findIndex(m => m.id === entry.id);
            if(!wodIsMissionUnlocked(idx, wodMissionCatalog)) {
                showNotification('Locked — complete the previous mission first.');
                return;
            }
        }
        btn.disabled = true;
        btn.textContent = 'Loading…';
        gameData._launchingMission = true;
        let missionPeriod = document.getElementById('wodMissionGamePeriod');
        if(missionPeriod && missionPeriod.value) wodApplyGamePeriod(missionPeriod.value, { saveProfile: true });
        else if(entry.periodHint) wodApplyGamePeriod(entry.periodHint, { saveProfile: true });
        showNotification('Loading mission map…');
        void wodApplyMissionEntry(entry).then(ok => {
            btn.textContent = wodMissionStartLabel(entry);
            btn.disabled = !_wodSelectedMissionId;
            if(!ok) {
                gameData._launchingMission = false;
                showNotification('Could not load the selected mission.');
                return;
            }
            startGame('ai', { mission: true });
        });
    });
}
// ---------- Missions › Custom: the player's own maps and scenarios (saved on this device) and the Community maps they
// played (remembered here; downloaded again when picked). Played only with the eras and skins the player has unlocked
// (WOD.loadMapData). ----------
const WOD_CUSTOM_RECENT_KEY = 'wodCustomRecent';
function wodMissionStartLabel(entry) { return entry && entry.custom && entry.kind !== 'scenario' ? 'Set up battle' : 'Start mission'; }
function wodCustomRecentList() {
    try { const l = JSON.parse(localStorage.getItem(WOD_CUSTOM_RECENT_KEY) || '[]'); return Array.isArray(l) ? l.filter(e => e && e.id && e.name).slice(0, 12) : []; } catch(_) { return []; }
}
/** Community maps (js/map-library.js wodCmPlay) remembers a map or scenario the player played, for the Custom tab. */
function wodCustomRememberCommunity(item) {
    if(!item || !item.id) return;
    const rec = { id: String(item.id), name: String(item.name || 'Map').slice(0, 60), kind: item.kind === 'scenario' ? 'scenario' : 'map', era: String(item.era || 'modern'), players: item.players | 0, author: String(item.author || '').slice(0, 40), at: Date.now() };
    const list = [rec].concat(wodCustomRecentList().filter(e => e.id !== rec.id)).slice(0, 12);
    try { localStorage.setItem(WOD_CUSTOM_RECENT_KEY, JSON.stringify(list)); } catch(_) {}
}
function wodCustomMissionEntries() {
    const out = [];
    for(const m of (typeof wodGetSavedMapsList === 'function' ? wodGetSavedMapsList() : [])) {
        if(!m || !m.data || !Array.isArray(m.data.hexList) || !m.data.hexList.length) continue;
        const scen = !!(m.data.mission && Array.isArray(m.data.mission.events) && m.data.mission.events.length);
        const factions = new Set((m.data.cities || []).map(c => c && c.owner).filter(o => o > 0)).size;
        out.push({ id: 'custom_saved_' + m.id, name: m.name || 'Map', custom: true, source: 'saved', savedId: m.id, kind: scen ? 'scenario' : 'map', era: m.data.gamePeriod || 'modern', players: factions, storeMission: false });
    }
    for(const r of wodCustomRecentList())
        out.push({ id: 'custom_cm_' + r.id, name: r.name, custom: true, source: 'community', communityId: r.id, kind: r.kind, era: r.era, author: r.author, players: r.players, storeMission: false });
    return out;
}
/** A custom mission's map. A community map not bought yet is offered for sale (not with opts.noBuy, the preview); with
 * opts.buy the reason it could not be had is thrown (cancelled: the player chose not to buy it). */
async function wodCustomMissionData(entry, opts) {
    if(entry.source === 'saved') {
        const m = (typeof wodGetSavedMapsList === 'function' ? wodGetSavedMapsList() : []).find(x => x && x.id === entry.savedId);
        return m && m.data ? m.data : null;
    }
    if(entry.source === 'community' && typeof wodCmMapData === 'function') {
        try { if(typeof wodMpEnsureConnected === 'function') await wodMpEnsureConnected(); } catch(_) {}
        try { return await wodCmMapData({ id: entry.communityId, name: entry.name, kind: entry.kind, author: entry.author }, { noBuy: !(opts && opts.buy) }); }
        catch(e) { if(opts && opts.buy) throw e; return null; }
    }
    return null;
}
function wodRenderCustomMissionList(list, catalog) {
    list.classList.remove('wod-mission-codex');
    let missionPanel = document.getElementById('missionsPanel');
    if(missionPanel) missionPanel.classList.remove('wod-store-codex');
    let heading = null;
    for(const entry of catalog) {
        if(entry.source !== heading) {
            heading = entry.source;
            const h = document.createElement('header');
            h.className = 'wod-mission-group-heading';
            h.textContent = heading === 'saved' ? 'Your maps and scenarios' : 'Played from Community maps';
            list.appendChild(h);
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.missionId = entry.id;
        btn.className = 'wod-mission-row wod-mission-row--custom';
        const locked = !wodIsPeriodUnlocked(entry.era);
        btn.innerHTML = '<span class="wod-mission-row-title"><span data-no-i18n>' + wodEscapeHtml(entry.name) + '</span>' +
            '<span class="wod-mission-row-badge ' + (entry.kind === 'scenario' ? 'scenario' : 'map') + '">' + (entry.kind === 'scenario' ? 'Scenario' : 'Map') + '</span></span>' +
            '<span class="wod-mission-row-desc"><span>' + wodEscapeHtml(wodPeriodLabel(entry.era)) + '</span>' + (locked ? ' <span aria-hidden="true">🔒</span>' : '') +
            (entry.players > 1 ? ' · <span>' + (entry.players + ' factions') + '</span>' : '') +
            (entry.author ? ' · <span data-no-i18n>' + wodEscapeHtml(entry.author) + '</span>' : '') + '</span>' +
            (locked ? '<span class="wod-mission-row-desc wod-mission-row-lock">' + wodEscapeHtml(wodLockedEraShort(entry.era)) + '</span>' : '');
        btn.addEventListener('click', () => wodSelectMissionEntry(entry));
        list.appendChild(btn);
    }
    if(catalog.length) wodSelectMissionEntry(catalog[0]);
}
function wodRenderCustomMissionMeta(entry, data, meta, cv) {
    if(!data) {
        if(meta) meta.innerHTML = '<p><strong data-no-i18n>' + wodEscapeHtml(entry.name) + '</strong></p><p class="wod-map-lib-meta-sub" style="color:#e74c3c">' +
            (entry.source === 'community' ? 'This map could not be downloaded. Check your internet connection and try again.' : 'This map could not be loaded.') + '</p>';
        if(cv) wodPaintMissionPreviewPlaceholder(cv, 'Preview unavailable');
        return;
    }
    const scen = entry.kind === 'scenario', era = WOD_PERIOD_IDS.includes(data.gamePeriod) ? data.gamePeriod : 'modern';
    let html = '<p><strong data-no-i18n>' + wodEscapeHtml(entry.name) + '</strong></p>';
    html += '<p class="wod-map-lib-meta-sub"><span>' + (scen ? 'Scenario' : 'Map') + '</span> · <span>' + wodEscapeHtml(wodPeriodLabel(era)) + '</span>' +
        (entry.players > 1 ? ' · <span>' + entry.players + ' factions</span>' : '') + ' · <span>' + (entry.source === 'saved' ? 'Saved on this device' : 'From Community maps') + '</span></p>';
    if(entry.author) html += '<p class="wod-map-lib-meta-sub"><span>Made by</span> <span data-no-i18n>' + wodEscapeHtml(entry.author) + '</span></p>';
    if(!wodIsPeriodUnlocked(era)) html += '<p class="wod-map-lib-meta-sub wod-mission-row-lock"><span aria-hidden="true">🔒</span> <span>' + wodEscapeHtml(wodLockedEraShort(era)) + '</span></p>';
    if(scen) {
        const evtN = data.mission.events.length, vic = data.mission?.objective?.label || (data.mission.victoryMode === 'annihilation' ? 'Annihilation' : 'Domination');
        html += '<p class="wod-map-lib-meta-sub"><span>Victory: ' + wodEscapeHtml(vic) + '</span> · <span>' + (evtN === 1 ? '1 battle event' : evtN + ' battle events') + '</span></p>';
    } else html += '<p class="wod-map-lib-meta-sub">Press Set up battle to choose your opponents and start on this map.</p>';
    if(meta) meta.innerHTML = html;
    if(cv) {
        cv.width = 960; cv.height = 560;
        try { wodPaintMapDataOnCanvas(cv, data); } catch(_) { wodPaintMissionPreviewPlaceholder(cv, 'Preview unavailable'); }
    }
}
async function wodStartCustomMissionEntry(entry, btn) {
    btn.disabled = true;
    btn.textContent = 'Loading…';
    let data = null, cancelled = false;
    try { data = await wodCustomMissionData(entry, { buy: true }); } catch(e) { cancelled = !!(e && e.cancelled); }
    btn.textContent = wodMissionStartLabel(entry);
    btn.disabled = false;
    if(cancelled) return;
    if(!data) { showNotification(entry.source === 'community' ? 'This map could not be downloaded. Check your internet connection and try again.' : 'This map could not be loaded.'); return; }
    if(entry.source === 'community') wodCustomRememberCommunity({ id: entry.communityId, name: entry.name, kind: entry.kind, era: entry.era, players: entry.players, author: entry.author });
    const err = wodPlayCustomMapData(data, { id: entry.id, name: entry.name, scenario: entry.kind === 'scenario', panel: 'missionsPanel' });
    if(err) showNotification(err);
}
function wodNormalizeMission(raw) {
    if(!raw || typeof raw !== 'object') return null;
    let events = Array.isArray(raw.events) ? raw.events.map((evt, i) => {
        if(!evt || typeof evt !== 'object') return null;
        let trig = evt.trigger && typeof evt.trigger === 'object' ? evt.trigger : {};
        let type = ['timer', 'time_survived', 'troops_killed', 'sites_built', 'convoys_captured'].includes(trig.type) ? trig.type : 'timer';
        let trigger = { type };
        if(type === 'troops_killed') trigger.count = Math.max(1, parseInt(trig.count, 10) || 100);
        // (the player's working mines, lumber camps and farms; enemy convoys the player has taken since the start)
        else if(type === 'sites_built' || type === 'convoys_captured') trigger.count = Math.max(1, Math.min(99, parseInt(trig.count, 10) || (type === 'sites_built' ? 1 : 3)));
        else trigger.seconds = Number.isFinite(parseFloat(trig.seconds)) ? Math.max(0,parseFloat(trig.seconds)) : 60;
        let popup = evt.popup && typeof evt.popup === 'object' ? evt.popup : {};
        let reps = Array.isArray(evt.reinforcements) ? evt.reinforcements.map(r => {
            if(!r || typeof r !== 'object') return null;
            return {
                owner: Math.max(1, parseInt(r.owner, 10) || 2),
                type: ['light','motorized','mountaineer','marine','heavy','ship','transport','supply'].includes(r.type) ? r.type : 'light',
                count: Math.max(1, Math.min(48, parseInt(r.count, 10) || 1)),
                anchor: ['enemy_city', 'player_city', 'faction_city', 'map_center', 'coords'].includes(r.anchor) ? r.anchor : 'enemy_city',
                cityOwner: parseInt(r.cityOwner, 10) || 0,
                x: Number.isFinite(r.x) ? r.x : null,
                y: Number.isFinite(r.y) ? r.y : null,
                ...(r.group ? { group: String(r.group).replace(/[^\w -]/g,'').slice(0,40) } : {}),
                ...(Array.isArray(r.names) ? { names: r.names.slice(0, 48).map(n => String(n || '').slice(0, 48)) } : {})
            };
        }).filter(Boolean) : [];
        let pathOrders = Array.isArray(evt.pathOrders) ? evt.pathOrders.map(p => {
            if(!p || typeof p !== 'object') return null;
            if(!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
            return {
                owner: Math.max(1, parseInt(p.owner, 10) || 2),
                scope: p.scope === 'reinforcements' ? 'reinforcements' : p.scope === 'group' && p.group ? 'group' : 'all',
                ...(p.scope === 'group' && p.group ? { group: String(p.group).replace(/[^\w -]/g,'').slice(0,40) } : {}),
                x: p.x,
                y: p.y
            };
        }).filter(Boolean) : [];
        // supplies the event hands to one side: money, manpower and lumber
        const g = evt.grant && typeof evt.grant === 'object' ? evt.grant : null, amt = v => Math.max(0, Math.min(1000000, Math.round(Number(v) || 0)));
        const grant = g ? { owner: Math.max(1, Math.min(8, parseInt(g.owner, 10) || 1)), money: amt(g.money), manpower: amt(g.manpower), lumber: amt(g.lumber) } : null;
        return {
            id: String(evt.id || ('evt_' + (i + 1))),
            name: String(evt.name || ('Event ' + (i + 1))).slice(0, 64),
            once: evt.once !== false,
            trigger,
            popup: {
                title: String(popup.title || '').slice(0, 80),
                body: String(popup.body || '').slice(0, 1200),
                style: ['briefing', 'alert', 'victory'].includes(popup.style) ? popup.style : 'briefing',
                kicker: String(popup.kicker || '').slice(0, 48)
            },
            reinforcements: reps,
            pathOrders,
            ...(grant && (grant.money || grant.manpower || grant.lumber) ? { grant } : {})
        };
    }).filter(Boolean) : [];
    const goal=raw.objective,objective=goal&&['capture','hold','evacuate','fleet'].includes(goal.type)?{
        type:goal.type,label:String(goal.label||'Complete the mission objective.').slice(0,180),
        cityIds:Array.isArray(goal.cityIds)?goal.cityIds.slice(0,32).map(id=>String(id).slice(0,64)):[],
        duration:Math.max(0,Math.min(7200,Number(goal.duration)||0)),minUnits:Math.max(1,Math.min(48,Number(goal.minUnits)||1)),
        unitPrefix:String(goal.unitPrefix||'').slice(0,64),owner:Math.max(1,Math.min(8,Number(goal.owner)||2)),
        zone:goal.zone&&Number.isFinite(goal.zone.x)&&Number.isFinite(goal.zone.y)?{x:goal.zone.x,y:goal.zone.y,radius:Math.max(1,Math.min(2000,Number(goal.zone.radius)||100))}:null
    }:null;
    const battlefield=raw.battlefield&&typeof raw.battlefield==='object'?{version:1,northUp:raw.battlefield.northUp!==false,note:String(raw.battlefield.note||'').slice(0,600),features:(Array.isArray(raw.battlefield.features)?raw.battlefield.features:[]).filter(f=>f&&Number.isFinite(f.x)&&Number.isFinite(f.y)).slice(0,32).map(f=>({name:String(f.name||'').slice(0,80),x:f.x,y:f.y,kind:f.kind==='water'?'water':'land'}))}:null;
    // (an enemy that fights on several fronts at once is one AI player with several wings: each wing is a list of its
    // authored units, and the events order and reinforce one wing at a time)
    const groups={};
    if(raw.groups&&typeof raw.groups==='object')for(const [k,list] of Object.entries(raw.groups).slice(0,16)){
        const name=String(k).replace(/[^\w -]/g,'').slice(0,40);if(name&&Array.isArray(list))groups[name]=list.slice(0,256).map(id=>String(id).slice(0,64));
    }
    return {version:1,title:String(raw.title||'').slice(0,80),...(Object.keys(groups).length?{groups}:{}),victoryMode:raw.victoryMode==='annihilation'?'annihilation':'domination',...(objective?{objective}:{}),...(battlefield?{battlefield}:{}),...(raw.fullStartingArmy===true?{fullStartingArmy:true}:{}),...(Number.isFinite(raw.enemyManpowerRate)?{enemyManpowerRate:Math.max(0,Math.min(1,raw.enemyManpowerRate))}:{}),events};
}
function wodMissionHasEvents() {
    return !!(gameData.mission && Array.isArray(gameData.mission.events) && gameData.mission.events.length);
}
function wodCheckScriptedMissionEnd(dt) {
    const goal=gameData.mission?.objective,rt=gameData._missionRuntime,lo=wodLocalPlayerOwner();if(!goal||!rt)return;
    const friendly=gameData.entities.filter(u=>u.owner===lo&&u.hp>0&&u.type!=='convoy');
    if(wodTickEndCountdown('missionArmyLost',friendly.length===0,dt,'Your army is destroyed! Defeat in',true)){triggerCampaignDefeat('Defeat — your field force was lost.');return;}
    const cities=goal.cityIds.map(id=>gameData.cities.find(c=>c.id===id));
    const held=cities.length>0&&cities.every(c=>c&&wodIsFriendlyOwner(c.owner,lo));
    let success=false,progress='';
    if(goal.type==='capture'){
        const complete=cities.filter(c=>c&&wodIsFriendlyOwner(c.owner,lo)&&getCityUrbanTerrainHexes(c).every(h=>wodIsFriendlyOwner(h.owner,lo))).length;
        success=held&&complete===cities.length;progress=complete+' / '+cities.length+' sectors secure';
    }
    if(goal.type==='hold') {
        if(wodTickEndCountdown('missionPositionLost',!held,dt,'The protected position is lost! Defeat in',true)){triggerCampaignDefeat('Defeat — the protected position was lost.');return;}
        success=held&&rt.elapsed>=goal.duration;
        progress=wodFormatHoldClock(Math.max(0,goal.duration-rt.elapsed))+' remaining';
    }
    if(goal.type==='evacuate'&&goal.zone) {
        const original=u=>u&&u.hp>0&&(rt.evacueeUids?rt.evacueeUids.has(u.uid):!goal.unitPrefix||String(u.name||'').startsWith(goal.unitPrefix));
        const survivors=friendly.reduce((n,u)=>n+(original(u)?1:0)+(original(u.cargo)?1:0),0);
        if(wodTickEndCountdown('missionEvacueesLost',survivors<goal.minUnits,dt,'Too few evacuees survive! Defeat in',true)){triggerCampaignDefeat('Defeat — too few of your starting units survived to evacuate.');return;}
        const evacuated=friendly.filter(u=>!wodIsNavalUnit(u)&&original(u)&&
            !isWaterHex(getNearestHexToPoint(u.x,u.y))&&Math.hypot(u.x-goal.zone.x,u.y-goal.zone.y)<=goal.zone.radius);
        success=rt.elapsed>=goal.duration&&evacuated.length>=goal.minUnits;
        progress=evacuated.length+' / '+goal.minUnits+' evacuated'+(rt.elapsed<goal.duration?' · nightfall in '+wodFormatHoldClock(goal.duration-rt.elapsed):'');
    }
    // (a fleet is beaten when its warships are sunk: transports and supply ships, which run rather than fight, and the
    // transport carrying its commander, do not have to be hunted down)
    if(goal.type==='fleet'){const left=gameData.entities.filter(u=>u.owner===goal.owner&&u.hp>0&&u.type==='ship').length;success=left===0;progress=left+' enemy warships remaining';}
    if(rt.progressText!==progress){rt.progressText=progress;syncHudObjectiveDisplay();}
    if(success&&friendly.length)triggerCampaignVictory('Mission complete — '+goal.label,true);
}
function wodInitMissionRuntime() {
    gameData._missionRuntime = null;
    if(!wodMissionHasEvents()) return;
    if(gameData.mp && gameData.mp.enabled) return;
    let lo = wodLocalPlayerOwner();
    gameData._missionRuntime = {
        elapsed: 0,
        ...(gameData.mission.objective?.type==='evacuate'?{evacueeUids:new Set(gameData.entities.filter(u=>u.owner===lo&&!wodIsNavalUnit(u)&&(!gameData.mission.objective.unitPrefix||String(u.name||'').startsWith(gameData.mission.objective.unitPrefix))).map(u=>u.uid))}:{}),
        fired: new Set(),
        groups: wodMissionGroupSets(),
        killsBaseline: (getOwnerTroopKills(lo) | 0) + (getOwnerTankKills(lo) | 0) + (getOwnerShipKills(lo) | 0),
        convoysBaseline: wodMissionConvoysTaken(lo),
        popupOpen: false,
        resumeSpeed: 1
    };
}
function wodMissionGroupSets() {
    const out = {}, groups = gameData.mission && gameData.mission.groups;
    if(groups) for(const k of Object.keys(groups)) out[k] = new Set(groups[k]);
    return out;
}
function wodMissionPlayerAlive() {
    let lo = wodLocalPlayerOwner();
    if(factionControlsAnyCity(lo)) return true;
    for(let u of gameData.entities) {
        if(u.owner === lo && u.hp > 0 && u.type !== 'convoy') return true;
    }
    return false;
}
function wodMissionKillsSinceStart() {
    let rt = gameData._missionRuntime;
    if(!rt) return 0;
    let lo = wodLocalPlayerOwner();
    let total = (getOwnerTroopKills(lo) | 0) + (getOwnerTankKills(lo) | 0) + (getOwnerShipKills(lo) | 0);
    return Math.max(0, total - (rt.killsBaseline | 0));
}
function wodMissionTriggerMet(evt, rt) {
    let t = evt.trigger || {};
    if(t.type === 'timer') return rt.elapsed >= (parseFloat(t.seconds) || 0);
    if(t.type === 'time_survived') return rt.elapsed >= (parseFloat(t.seconds) || 0) && wodMissionPlayerAlive();
    if(t.type === 'troops_killed') return wodMissionKillsSinceStart() >= (parseInt(t.count, 10) || 0);
    if(t.type === 'sites_built') return wodMissionSitesWorking(wodLocalPlayerOwner()) >= (parseInt(t.count, 10) || 1);
    if(t.type === 'convoys_captured') return wodMissionConvoysTaken(wodLocalPlayerOwner()) - (rt.convoysBaseline | 0) >= (parseInt(t.count, 10) || 1);
    return false;
}
/** Mines, brickworks and salt works of this side that are built and working. */
function wodMissionSitesWorking(owner) {
    return (gameData.resourceSites || []).filter(s => s.built === owner && wodSiteActive(s)).length;
}
function wodMissionConvoysTaken(owner) {
    return (wodBattleLedger().byOwner[owner] || {}).convoysCaptured | 0;
}
/** An event's supplies (mission editor: Supplies): money, manpower and lumber for one side. */
function wodMissionGrantSupplies(g) {
    if(!g || !(g.owner > 0)) return;
    const o = g.owner;
    if(g.money > 0) { if(o === 1) gameData.money = (gameData.money || 0) + g.money; else { gameData.aiMoneyByOwner ||= {}; gameData.aiMoneyByOwner[o] = (gameData.aiMoneyByOwner[o] || 0) + g.money; } }
    if(g.manpower > 0) { if(o === 1) gameData.manpower = (gameData.manpower || 0) + g.manpower; else { gameData.aiManpowerByOwner ||= {}; gameData.aiManpowerByOwner[o] = (gameData.aiManpowerByOwner[o] || 0) + g.manpower; } }
    if(g.lumber > 0) wodAddPlayerLumber(o, g.lumber);
}
function wodMissionSpawnPoint(spec) {
    let owner = parseInt(spec.owner, 10) || 2;
    let anchor = spec.anchor || 'enemy_city';
    let cx = spec.x, cy = spec.y;
    if(Number.isFinite(cx) && Number.isFinite(cy)) return { x: cx, y: cy };
    let lo = wodLocalPlayerOwner();
    let pool = (gameData.cities || []).filter(c => c && c.owner > 0);
    if(anchor === 'player_city') pool = pool.filter(c => c.owner === lo);
    else if(anchor === 'enemy_city') pool = pool.filter(c => c.owner !== lo);
    else if(anchor === 'faction_city') {
        let fo = parseInt(spec.cityOwner, 10) || owner;
        pool = pool.filter(c => c.owner === fo);
    } else if(anchor === 'map_center') {
        let sx = 0, sy = 0, n = 0;
        for(let h of gameData.hexList || []) {
            if(!h || isWaterHex(h)) continue;
            sx += h.x; sy += h.y; n++;
        }
        if(n) return { x: sx / n, y: sy / n };
    }
    if(pool.length) {
        let pick = pool[Math.floor(Math.random() * pool.length)];
        return { x: pick.x, y: pick.y };
    }
    if(gameData.cities && gameData.cities.length) {
        let c = gameData.cities[0];
        return { x: c.x, y: c.y };
    }
    return { x: 0, y: 0 };
}
function wodSpawnMissionReinforcementGroup(spec) {
    let spawned = [];
    if(!spec) return spawned;
    let owner = parseInt(spec.owner, 10) || 2;
    let type = spec.type || 'light';
    let count = Math.max(1, Math.min(48, parseInt(spec.count, 10) || 1));
    let pt = wodMissionSpawnPoint(spec);
    if(wodIsNavalType(type)){const sea=gameData.hexList.filter(wodIsOpenWaterHex).sort((a,b)=>(a.x-pt.x)**2+(a.y-pt.y)**2-((b.x-pt.x)**2+(b.y-pt.y)**2))[0];if(!sea)return [];pt={x:sea.x,y:sea.y};}
    let spacing = Math.max(28, (gameData.hexRadius || 20) * 1.35);
    for(let i = 0; i < count; i++) {
        let ang = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.35;
        let r = spacing * (0.55 + (i % 4) * 0.28);
        let u = createUnitAt(type, pt.x + Math.cos(ang) * r, pt.y + Math.sin(ang) * r, owner, { startSpawn: true });
        // (a scenario can name each unit of a wave after the side's own formations, so Roman reserves are not
        // "Hoplites" or "Chariots", the ancient era's generic names)
        if(u && spec.names && spec.names[i]) { u.name = spec.names[i]; u.nameCustom = true; }
        if(u) spawned.push(u);
    }
    return spawned;
}
function wodMissionApplyPathOrder(spec, spawnedUnits) {
    if(!spec || !Number.isFinite(spec.x) || !Number.isFinite(spec.y)) return;
    let owner = parseInt(spec.owner, 10) || 2;
    // Never auto-order the local player's troops from mission events.
    let localOwner = typeof wodLocalPlayerOwner === 'function' ? wodLocalPlayerOwner() : 1;
    if(owner === localOwner || owner === 1) return;
    let units = [];
    const wing = spec.scope === 'group' && spec.group ? gameData._missionRuntime?.groups?.[spec.group] : null;
    if(spec.scope === 'reinforcements' && spawnedUnits && spawnedUnits.length) {
        units = spawnedUnits.filter(u => u && u.owner === owner && u.hp > 0 && u.type !== 'convoy');
    } else if(wing) {
        units = (gameData.entities || []).filter(u => u && u.owner === owner && u.hp > 0 && u.type !== 'convoy' && wing.has(u.uid));
    } else {
        units = (gameData.entities || []).filter(u => u && u.owner === owner && u.hp > 0 && u.type !== 'convoy');
    }
    for(let unit of units) {
        assignUnitMoveAlongWaypoints(unit, [{ x: spec.x, y: spec.y }]);
        unit._missionMarch = { x: spec.x, y: spec.y, until: (typeof wodAiOperationTime === 'function' ? wodAiOperationTime() : 0) + 150000 };
    }
    return units;
}
/** Where a battle report happens: the middle of the troops it brought or sent, or null. */
function wodMissionReportPlace(units) {
    const live = (units || []).filter(u => u && Number.isFinite(u.x) && Number.isFinite(u.y));
    if(!live.length) return null;
    return { x: live.reduce((s, u) => s + u.x, 0) / live.length, y: live.reduce((s, u) => s + u.y, 0) / live.length };
}
/** A report during the battle: a thin banner at the top, coloured by its style, that doesn't stop the game (user,
 *  2026-12-10: the big box paused the battle for every report). Clicking it shows where it happens. */
function wodMissionReportBanner(popup, place) {
    const title = String(popup.title || ''), body = String(popup.body || '');
    const tone = popup.style === 'alert' ? 'warning' : popup.style === 'victory' ? 'success' : 'info';
    showNotification(body || title, tone, { title: body ? title : '', at: place });
}
function wodFireMissionEvent(evt) {
    let rt = gameData._missionRuntime;
    if(!rt || !evt) return;
    let popup = evt.popup || {};
    // The battle's orders, shown as it starts, are a briefing you read before playing; every later report is a banner.
    const briefing = !!(popup.title || popup.body) && (rt.elapsed || 0) < 0.5 && (popup.style || 'briefing') === 'briefing';
    if(briefing) {
        rt.popupOpen = true;
        rt.resumeSpeed = gameData.speed > 0 ? gameData.speed : (rt.resumeSpeed || 1);
        gameData.speed = 0;
    }
    let spawnedUnits = [], movedUnits = [];
    if(evt.reinforcements && evt.reinforcements.length) {
        for(let r of evt.reinforcements) {
            let batch = wodSpawnMissionReinforcementGroup(r);
            if(batch && batch.length) {
                spawnedUnits = spawnedUnits.concat(batch);
                if(r.group) { const groups = rt.groups || (rt.groups = {}), set = groups[r.group] || (groups[r.group] = new Set()); for(const u of batch) if(u && u.uid != null) set.add(u.uid); }
            }
        }
    }
    if(evt.pathOrders && evt.pathOrders.length) {
        for(let po of evt.pathOrders) movedUnits = movedUnits.concat(wodMissionApplyPathOrder(po, spawnedUnits) || []);
    }
    if(evt.grant) wodMissionGrantSupplies(evt.grant);
    if(briefing) {
        wodShowMissionPopupDialog(Object.assign({}, popup, { style: 'briefing' }), () => {
            rt.popupOpen = false;
            setGameSpeed(rt.resumeSpeed || 1, true);
        });
        return;
    }
    rt.popupOpen = false;
    if(popup.title || popup.body) wodMissionReportBanner(popup, wodMissionReportPlace(spawnedUnits.length ? spawnedUnits : movedUnits));
}
function wodUpdateMissionEvents(dt) {
    if(gameState !== 'PLAYING' || gameData.menuAttractMode || gameData._campaignEnded) return;
    if(gameData.mp && gameData.mp.enabled) return;
    if(!wodMissionHasEvents() || !gameData._missionRuntime) return;
    let rt = gameData._missionRuntime;
    if(rt.popupOpen) return;
    if(gameData.speed > 0) rt.elapsed += dt;
    for(let evt of gameData.mission.events) {
        if(!evt || !evt.id) continue;
        if(evt.once !== false && rt.fired.has(evt.id)) continue;
        if(!wodMissionTriggerMet(evt, rt)) continue;
        rt.fired.add(evt.id);
        wodFireMissionEvent(evt);
        break;
    }
}
