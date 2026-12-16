// The frame draw: map, units, effects and city names.
// Part of the game script; loaded by index.html in a fixed order (see the list there).

function wodDrawFogOverlay(ctx) {
    if(gameData._spectator?.active)return;
    if(!wodFogActive() || !gameData._fogVisible) return;
    if(gameData._fogCanvasDirty) wodTryRebuildFogCanvas();
    if(!gameData._fogCanvas || gameData._fogCanvas.width <= 0) return;
    ctx.save();
    ctx.drawImage(gameData._fogCanvas, terrainBounds.minX, terrainBounds.minY);
    ctx.restore();
}
function wodDrawCityName(ctx,city,gfxLite) {
    const text=city.name||'',color=city.owner===0?'#bdc3c7':wodFactionColor(city.owner),font=gfxLite?'bold 12px Arial':'bold 16px Arial';
    const scale=Math.min(4,Math.max(1,Math.ceil((window.devicePixelRatio||1)*(gameData.camera.zoom||1))));
    const key=JSON.stringify([text,color,font,scale]);let sprite=wodCityNameSpriteCache.get(key);
    if(!sprite){
        const c=document.createElement('canvas'),g=c.getContext('2d');g.font=font;
        const w=Math.ceil(g.measureText(text).width)+18,h=gfxLite?30:38;c.width=w*scale;c.height=h*scale;
        g.scale(scale,scale);g.font=font;g.fillStyle=color;g.textAlign='center';g.textBaseline='middle';
        if(!gfxLite){g.shadowColor='black';g.shadowBlur=4*scale;}
        g.fillText(text,w/2,h/2);sprite={canvas:c,w,h};
        if(wodCityNameSpriteCache.size>=192)wodCityNameSpriteCache.delete(wodCityNameSpriteCache.keys().next().value);
        wodCityNameSpriteCache.set(key,sprite);
    }
    ctx.drawImage(sprite.canvas,city.x-sprite.w/2,city.y-10-sprite.h/2,sprite.w,sprite.h);
}
let wodAudioScene = null;
function wodAudioVisibleUnits() {
    return gameData.entities.filter(wodFogCanSeeUnit);
}
function wodAudioVisibleJobs() {
    const out = [];
    for(const j of gameData.constructionJobs || []) {
        if(!wodFogHexVisible(getNearestHexToPoint(j.x, j.y))) continue;
        out.push({ ...j, key: [j.owner, j.cq, j.cr, j.x, j.y, j.mode, j.rosterId || ''].join(':') });
    }
    return out;
}
/** Whether a job that left the queue finished (for the completion sound), as far as the player can see. */
function wodAudioJobCompleted(j) {
    if(!wodFogHexVisible(getNearestHexToPoint(j.x, j.y))) return false;
    const c = gameData.cities.find(c => c.q === j.cq && c.r === j.cr && c.owner === j.owner);
    if(['factory', 'harbor', 'farm'].includes(j.mode)) return !!c?.[{ factory: 'hasFactory', harbor: 'hasHarbor', farm: 'hasFarm' }[j.mode]];
    if(j.mode === 'dock') return !!wodDockAtHex(j.q, j.r);
    if(j.mode === 'fort') return gameData.forts.some(f => f.owner === j.owner && wodAiDist2(f.x, f.y, j.x, j.y) < 100);
    if(j.mode === 'bridge') return (gameData.bridges || []).some(b => b.owner === j.owner && wodAiDist2(b.x, b.y, j.x, j.y) < 100);
    return false;
}
/** Cells where the fort or hospital being placed may go, recomputed at most four times a second. */
function wodPlacementPickHexes(mode, owner) {
    const c = gameData._placementPickCache, now = performance.now();
    if(c && c.mode === mode && c.owner === owner && c.hexList === gameData.hexList && now < c.until) return c.hexes;
    const hexes = [];
    for(const hx of gameData.hexList)
        if(mode === 'hospital' ? !wodHospitalPlacementError(hx, owner) : mode === 'dock' ? hx.owner === owner && !wodDockPlacementError(hx, owner, { prepaid: true }) : hexEligibleForFortPlacementForOwner(hx, owner)) hexes.push(hx);
    gameData._placementPickCache = { mode, owner, hexList: gameData.hexList, until: now + 250, hexes };
    return hexes;
}
/** Towns, their names and bars, production countdowns, selection and construction rings. */
function wodDrawCitiesLayer(ctx, view) {
    const { camL, camR, camT, camB, camZ, culPad, wodCull, gfxLite, gfxDecorSkip } = view;
    const wodInView = (wx, wy, pad) => wx >= camL - pad && wx <= camR + pad && wy >= camT - pad && wy <= camB + pad;
    const snapCityBar = w => Math.max(0, Math.round(w * camZ) / camZ);
    // Draw Cities
    // Construction rings are independent of the Cities layer — players still need
    // to see eligible towns while placing factories/farms/harbors/units.
    let bmPick =
        gameState === 'PLAYING' &&
        gameData.buildMode &&
        gameData.buildMode !== 'fort' &&
        gameData.buildMode !== 'hospital' &&
        gameData.buildMode !== 'bridge';
    let bmPickEligible = null;
    if(bmPick) {
        bmPickEligible = new Set();
        for(let ci = 0, cl = gameData.cities.length; ci < cl; ci++) {
            let c = gameData.cities[ci];
            // (a busy town whose line can take the order is circled too)
            if(c.owner === wodLocalPlayerOwner() && c.id && wodPlaceTakesOrder(c, gameData.buildMode, c.owner))
                bmPickEligible.add(c.id);
        }
    }
    let showCities = !!gameData.layers.cities;
    let showCityNames = !!gameData.layers.cityNames;
    if(showCities || showCityNames) {
        for(let city of gameData.cities) {
            if(!wodFogCanSeeCity(city)) continue;
            let isSel = !!city.selected;
            if(wodCull && !isSel && !wodInView(city.x, city.y, culPad)) continue;
            if(showCities) {
                drawCitySkinMarker(ctx, city);

                if(citySiegeShowsCombatIndicator(city)) {
                    ctx.save();
                    let py = city.y - (!gfxLite ? 52 : 44);
                    if(showCityNames) py = city.y - (!gfxLite ? 58 : 50);
                    drawCombatEraIcon(ctx, city.x, py, gfxLite ? 8 : 10);
                    ctx.restore();
                }
            }

            if(showCityNames) {
                wodDrawCityName(ctx,city,gfxLite);

                if(showCities && (city.hasFactory || city.hasHarbor || city.hasFarm)) drawWodCityStructureIcons(ctx, city, gfxLite);
            } else if(showCities && !gfxLite) {
                ctx.beginPath();
                ctx.arc(city.x, city.y - 10, 8, 0, Math.PI*2);
                ctx.fillStyle = city.owner === 0 ? '#bdc3c7' : wodFactionColor(city.owner);
                ctx.fill();
                ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();
            } else if(showCities && gfxLite && city.owner === 0) {
                ctx.beginPath();
                ctx.arc(city.x, city.y - 8, 6, 0, Math.PI*2);
                ctx.fillStyle = '#bdc3c7';
                ctx.fill();
            }

            if(showCities && city.hp < city.maxHp) {
                let barW = 40;
                let fillW = snapCityBar(barW * (city.hp / city.maxHp));
                ctx.fillStyle = '#e74c3c';
                ctx.fillRect(city.x - 20, city.y + 20, barW, 4);
                ctx.fillStyle = '#2ecc71';
                ctx.fillRect(city.x - 20, city.y + 20, fillW, 4);
            }
        }
    }
    // Selection + construction rings: always draw (Cities layer off must not hide them).
    ctx.save();
    for(let ci = 0, cl = gameData.cities.length; ci < cl; ci++) {
        let city = gameData.cities[ci];
        if(!city || !city.selected) continue;
        if(!wodFogCanSeeCity(city)) continue;
        if(wodCull && !wodInView(city.x, city.y, culPad)) continue;
        ctx.beginPath();
        ctx.arc(city.x, city.y, 35, 0, Math.PI * 2);
        ctx.strokeStyle = '#f1c40f';
        ctx.lineWidth = gfxLite ? 3 : 4;
        ctx.setLineDash([]);
        ctx.stroke();
    }
    if(bmPickEligible && bmPickEligible.size) {
        ctx.strokeStyle = 'rgba(241, 196, 15, 0.95)';
        ctx.lineWidth = gfxLite ? 2.5 : 3;
        ctx.setLineDash([9, 7]);
        for(let ci = 0, cl = gameData.cities.length; ci < cl; ci++) {
            let city = gameData.cities[ci];
            if(!city || !city.id || !bmPickEligible.has(city.id)) continue;
            if(!wodFogCanSeeCity(city)) continue;
            if(wodCull && !wodInView(city.x, city.y, culPad)) continue;
            ctx.beginPath();
            ctx.arc(city.x, city.y, 40, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.setLineDash([]);
    }
    ctx.restore();
}

/** Construction under way: a countdown clock beside each site, with a faint image of the hospital or bridge going up.
 *  Every job of ours is shown (troops being raised too). Buildings that other players and computer factions are putting
 *  up (forts, hospitals, bridges, factories, farms, harbours) are shown as well, their clock in their colour, where we can
 *  see the site; their recruits are not. Only our own used to be drawn, so in multiplayer nobody saw anyone else's and
 *  the computer's building went unseen. Drawn over bridges and buildings (wodDrawStructuresLayer). */
const WOD_VISIBLE_BUILD_MODES = new Set(['fort','hospital','bridge','factory','farm','harbor','dock','mine','lumbercamp','farmstead']);
// (a dock ghost is drawn from a copy: wodDrawDock keeps its facing on the object it draws)
const wodGhostDocks = new WeakMap();
// A building of ours that waits for the money (js/production.js wodPayOrPlan) is drawn as a faint ghost with a pause
// sign where the clock would be; other players never see it.
function wodDrawConstructionJobs(ctx, gfxLite, skip) {
    const jobs = gameData.constructionJobs;
    if(!jobs || !jobs.length) return;
    const lo = wodLocalPlayerOwner(), timerScale = Math.max(0.05, gameData.camera.zoom || 1), fog = wodFogActive();
    ctx.save();
    for(const j of jobs) {
        if(!j || !Number.isFinite(j.x) || !Number.isFinite(j.y) || !(j.total > 0)) continue;
        if(skip && skip.has(j)) continue;   // (a town's or dock's own order: its strip shows it)
        const mine = j.owner === lo;
        if(!mine) {
            if(j.unpaid || !WOD_VISIBLE_BUILD_MODES.has(j.mode)) continue;
            if(fog && !gameData._spectator) { const h = getNearestHexToPoint(j.x, j.y); if(!h || !wodFogHexVisible(h)) continue; }
        }
        const col = mine ? '#f1c40f' : (wodFactionColor(j.owner) || '#bdc3c7');
        if(j.mode === 'hospital') { ctx.save(); ctx.globalAlpha = .4; wodDrawHospital(ctx, j); ctx.restore(); }
        if(j.mode === 'fort') { ctx.save(); ctx.globalAlpha = .4; drawFortSticker(ctx, j, wodFactionColor(j.owner) || '#2ecc71', gfxLite, null); ctx.restore(); }
        if(j.mode === 'dock') {
            let g = wodGhostDocks.get(j);
            if(!g) { g = { q: j.q, r: j.r, x: j.x, y: j.y, owner: j.owner }; wodGhostDocks.set(j, g); }
            ctx.save(); ctx.globalAlpha = .4; wodDrawDock(ctx, g); ctx.restore();
        }
        if(wodIsSiteMode(j.mode)) { ctx.save(); ctx.globalAlpha = .45; wodDrawSiteArt(ctx, j.mode, j.x, j.y, wodFactionColor(j.owner) || '#95a5a6', 1); ctx.restore(); }
        if(j.mode === 'bridge') {
            drawBridgeSticker(ctx, j, gfxLite, null, .35);
            ctx.save(); ctx.translate(j.x, j.y); ctx.rotate(j.angle || 0); ctx.strokeStyle = col; ctx.lineWidth = 2 / timerScale;
            ctx.setLineDash([6 / timerScale, 4 / timerScale]); ctx.strokeRect(-j.w / 2, -j.h / 2, j.w, j.h); ctx.restore();
        }
        const x = j.x + 38 / timerScale, y = j.y - 22 / timerScale, r = 12 / timerScale;
        if(j.unpaid) {
            // (waits for the money: a pause sign; clicking it cancels the building, js/main.js)
            ctx.fillStyle = '#101e2bee'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#d9a441'; ctx.lineWidth = 2 / timerScale; ctx.setLineDash([3 / timerScale, 2.5 / timerScale]); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = '#f0c36a'; ctx.fillRect(x - 3.6 / timerScale, y - 4.5 / timerScale, 2.6 / timerScale, 9 / timerScale); ctx.fillRect(x + 1 / timerScale, y - 4.5 / timerScale, 2.6 / timerScale, 9 / timerScale);
            continue;
        }
        ctx.fillStyle = '#101e2bee'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#526779'; ctx.lineWidth = 2 / timerScale; ctx.stroke();
        ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, 1 - j.remaining / j.total))); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = 'bold ' + (10 / timerScale) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(Math.max(0, Math.ceil(j.remaining))), x, y);
    }
    ctx.restore();
}
/** The strip over each town (or dock) of ours that is making something, in place of the clock and the "+n" badge that
 *  stood beside it until 2026-12-15: what it makes now in a ring that fills, with the seconds left; then what waits in
 *  its line, the next one first; then a loop when it keeps training. A town that is free while its line can't start yet
 *  (no money or manpower) shows a pause sign in place of the ring. The same size at any zoom. Units are drawn as they
 *  look on the map and buildings as the marks under a town that has them, so both follow the era and the map style. */
function wodProductionStripData() {
    const lo = wodLocalPlayerOwner(), byKey = new Map(), jobs = new Set();
    const entry = (key, place) => { let e = byKey.get(key); if(!e) { e = { key, place, job: null, line: [], repeat: null }; byKey.set(key, e); } return e; };
    for(const j of gameData.constructionJobs || []) {
        if(!j || j.owner !== lo || !wodIsQueueMode(j.mode) || !Number.isFinite(j.cq) || !(j.total > 0)) continue;
        const place = gameData.cities.find(c => c.q === j.cq && c.r === j.cr && c.owner === lo) || (gameData.docks || []).find(d => d.q === j.cq && d.r === j.cr && d.owner === lo);
        if(!place || !Number.isFinite(place.x)) continue;
        entry(wodRepeatKeyOf(place), place).job = j;
        jobs.add(j);
    }
    for(const o of gameData.trainQueue || []) {
        if(!o || o.owner !== lo) continue;
        const place = wodRepeatPlace(o.key);
        if(place && Number.isFinite(place.x)) entry(o.key, place).line.push(o.mode);
    }
    for(const r of gameData.repeatTrain || []) {
        if(!r || r.owner !== lo) continue;
        const place = wodRepeatPlace(r.key);
        if(place && Number.isFinite(place.x)) entry(r.key, place).repeat = r.mode;
    }
    return { list: [...byKey.values()], jobs };
}
const wodStripIconUnits = new Map();
/** A unit or a town building as a small picture centred on (x, y), `size` across (world units). */
function wodDrawProductionIcon(ctx, mode, x, y, size, owner) {
    ctx.save();
    ctx.translate(x, y);
    try {
        if(WOD_QUEUE_BUILDINGS.includes(mode)) {
            const k = size / 14;
            ctx.scale(k, k);
            ctx.translate(0, 2.5);
            const period = wodGetRenderPeriod();
            if(mode === 'factory') drawPeriodFactoryIcon(ctx, 0, 0, period, false);
            else if(mode === 'farm') drawPeriodFarmIcon(ctx, 0, 0, period, false);
            else drawPeriodHarborIcon(ctx, 0, 0, period, false);
        } else {
            const k = size / 2 / 10;
            ctx.scale(k, k);
            let u = wodStripIconUnits.get(mode + '|' + owner);
            if(!u) { u = Object.assign(wodBlankUnit(), { type: mode, owner, x: 0, y: 0, hp: 1, maxHp: 1, uid: 'strip:' + mode }); wodStripIconUnits.set(mode + '|' + owner, u); }
            wodDrawUnitBody(ctx, u, 10, wodFactionColor(owner) || '#3498db');
        }
    } catch(e) { /* (a picture that fails leaves its slot empty) */ }
    ctx.restore();
}
/** Where a place's strip (and the label over it while you choose) sits: just above the town's name. A note for an
 *  order (js/resources.js wodAddTextPop) rises from just above the strip. */
function wodProductionStripAnchorY(place) { return place.y - (place.isDock ? 14 : 22); }
const WOD_STRIP_H = 28, WOD_STRIP_RING = 11, WOD_STRIP_SLOT = 21, WOD_STRIP_PAD = 6;
/** World units per strip pixel: the strip keeps its size on screen, growing a little as you zoom in. */
function wodStripScale() { const z = Math.max(0.05, gameData.camera.zoom || 1); return Math.max(0.9, Math.min(1.5, Math.sqrt(z))) / z; }
/** The strip's layout for one place, in screen pixels (`measure` gives a text's width in pixels). Zoomed far out it is
 *  short: the ring, and how many wait as "+3". */
function wodProductionStripLayout(e, measure, compact) {
    const paused = !e.job && (e.line.length > 0 || !!e.repeat);
    if(compact) {
        let w = 3;
        const parts = [{ kind: e.job ? 'job' : 'pause', x: w + WOD_STRIP_RING }];
        w += WOD_STRIP_RING * 2 + 2;
        if(e.line.length) { const t = '+' + e.line.length; parts.push({ kind: 'secs', x: w, text: t }); w += measure(t) + 3; }
        return { w: w + 3, parts, paused };
    }
    const secs = e.job ? Math.max(0, Math.ceil(e.job.remaining)) + 's' : '';
    let w = WOD_STRIP_PAD;
    const parts = [];
    if(e.job || paused) { parts.push({ kind: e.job ? 'job' : 'pause', x: w + WOD_STRIP_RING }); w += WOD_STRIP_RING * 2 + 3; }
    if(secs) { parts.push({ kind: 'secs', x: w, text: secs }); w += measure(secs) + 4; }
    const shown = Math.min(e.line.length, WOD_TRAIN_QUEUE_MAX);
    if(shown) {
        if(parts.length) { parts.push({ kind: 'bar', x: w + 2 }); w += 6; }
        for(let i = 0; i < shown; i++) { parts.push({ kind: 'wait', x: w + WOD_STRIP_SLOT / 2, mode: e.line[i], first: i === 0 }); w += WOD_STRIP_SLOT; }
    }
    if(e.repeat) {
        if(parts.length) { parts.push({ kind: 'bar', x: w + 2 }); w += 6; }
        parts.push({ kind: 'loop', x: w + 8 }); w += 16;
    }
    return { w: w + WOD_STRIP_PAD, parts, paused };
}
function wodDrawProductionStrips(ctx, data) {
    if(!data || !data.list.length) return;
    const lo = wodLocalPlayerOwner(), s = wodStripScale();
    ctx.save();
    ctx.font = 'bold ' + (12 * s) + 'px sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const measure = t => ctx.measureText(t).width / s, compact = (gameData.camera.zoom || 1) < 0.5;
    for(const e of data.list) {
        const L = wodProductionStripLayout(e, measure, compact), cx = e.place.x, by = wodProductionStripAnchorY(e.place) - 2 * s;
        const x0 = cx - L.w / 2 * s, y0 = by - WOD_STRIP_H * s, cy = y0 + WOD_STRIP_H / 2 * s;
        ctx.fillStyle = 'rgba(16, 30, 43, 0.9)'; ctx.strokeStyle = L.paused ? '#d9a441' : 'rgba(127, 154, 174, 0.75)'; ctx.lineWidth = 1.2 * s;
        roundRect(ctx, x0, y0, L.w * s, WOD_STRIP_H * s, WOD_STRIP_H / 2 * s); ctx.fill(); ctx.stroke();
        for(const p of L.parts) {
            const px = x0 + p.x * s;
            if(p.kind === 'job' || p.kind === 'pause') {
                const r = WOD_STRIP_RING * s;
                ctx.fillStyle = '#0b1620'; ctx.beginPath(); ctx.arc(px, cy, r, 0, Math.PI * 2); ctx.fill();
                ctx.strokeStyle = '#3d5466'; ctx.lineWidth = 2.6 * s; ctx.stroke();
                if(p.kind === 'job') {
                    const done = Math.max(0, Math.min(1, 1 - e.job.remaining / e.job.total));
                    ctx.strokeStyle = '#f1c40f'; ctx.beginPath(); ctx.arc(px, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * done); ctx.stroke();
                    wodDrawProductionIcon(ctx, e.job.mode, px, cy, 12 * s, lo);
                } else {
                    ctx.strokeStyle = '#d9a441'; ctx.stroke();
                    ctx.fillStyle = '#f0c36a'; ctx.fillRect(px - 3.2 * s, cy - 4 * s, 2.2 * s, 8 * s); ctx.fillRect(px + 1 * s, cy - 4 * s, 2.2 * s, 8 * s);
                }
            } else if(p.kind === 'secs') {
                ctx.fillStyle = '#fff'; ctx.fillText(p.text, px, cy + .5 * s);
            } else if(p.kind === 'bar') {
                ctx.fillStyle = 'rgba(127, 154, 174, 0.45)'; ctx.fillRect(px - .5 * s, cy - 6 * s, 1 * s, 12 * s);
            } else if(p.kind === 'wait') {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.07)'; ctx.beginPath(); ctx.arc(px, cy, 9.5 * s, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 0.85;
                wodDrawProductionIcon(ctx, p.mode, px, cy, 16 * s, lo);
                ctx.globalAlpha = 1;
            } else if(p.kind === 'loop') {
                const loop = 5 * s, end = Math.PI * 1.5;
                ctx.strokeStyle = '#f1c40f'; ctx.lineWidth = 1.8 * s; ctx.beginPath(); ctx.arc(px, cy, loop, -Math.PI * 0.3, end); ctx.stroke();
                const ex = px + Math.cos(end) * loop, ey = cy + Math.sin(end) * loop, tx = -Math.sin(end), ty = Math.cos(end), nx = Math.cos(end), ny = Math.sin(end);
                ctx.fillStyle = '#f1c40f'; ctx.beginPath();
                ctx.moveTo(ex + tx * 3.4 * s, ey + ty * 3.4 * s); ctx.lineTo(ex + nx * 2.8 * s, ey + ny * 2.8 * s); ctx.lineTo(ex - nx * 2.8 * s, ey - ny * 2.8 * s);
                ctx.closePath(); ctx.fill();
            }
        }
        e._top = y0;
    }
    ctx.restore();
}
/** While you choose where an order goes: a label over the town under the pointer saying what a click there would do
 *  (js/production.js wodPickPreview). Green starts now, yellow waits in the line, red can't. */
/** A label pointing down at a spot on the map: `p` is { text, note, tone: 'go' | 'wait' | 'no' }. */
function wodDrawMapLabel(ctx, cx, bottom, p) {
    const s = wodStripScale(), text = wodT(p.text), note = p.note ? wodT(p.note) : '';
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 ' + (12 * s) + 'px system-ui, sans-serif';
    let w = ctx.measureText(text).width;
    if(note) { ctx.font = '600 ' + (11 * s) + 'px system-ui, sans-serif'; w = Math.max(w, ctx.measureText(note).width); }
    const h = (note ? 36 : 22) * s, pw = w + 18 * s, x0 = cx - pw / 2, y0 = bottom - h;
    const tone = p.tone === 'go' ? '#2ecc71' : p.tone === 'wait' ? '#f1c40f' : '#e74c3c';
    ctx.fillStyle = 'rgba(11, 22, 32, 0.94)'; ctx.strokeStyle = tone; ctx.lineWidth = 1.5 * s;
    roundRect(ctx, x0, y0, pw, h, 6 * s); ctx.fill(); ctx.stroke();
    ctx.fillStyle = tone; ctx.beginPath(); ctx.moveTo(cx - 5 * s, bottom); ctx.lineTo(cx + 5 * s, bottom); ctx.lineTo(cx, bottom + 5 * s); ctx.closePath(); ctx.fill();
    ctx.font = '700 ' + (12 * s) + 'px system-ui, sans-serif'; ctx.fillStyle = p.tone === 'no' ? '#ffb3a8' : '#fff';
    ctx.fillText(text, cx, y0 + 11.5 * s);
    if(note) { ctx.font = '600 ' + (11 * s) + 'px system-ui, sans-serif'; ctx.fillStyle = '#f6d77a'; ctx.fillText(note, cx, y0 + 26 * s); }
    ctx.restore();
}
/** Pointing at a building of ours that waits for the money: what it waits for, and how to cancel it. */
function wodDrawPlanLabel(ctx) {
    if(!wodPickPointer || gameState !== 'PLAYING' || gameData.buildMode || gameData._spectator) return;
    const world = getWorldPosFromClientXY(wodPickPointer.x, wodPickPointer.y);
    const j = world && wodPlanAt(world, wodLocalPlayerOwner());
    if(!j) return;
    const z = Math.max(0.05, gameData.camera.zoom || 1);
    wodDrawMapLabel(ctx, j.x + 38 / z, j.y - 36 / z, { text: wodPlanWaitText(j), note: 'Click the pause sign to cancel', tone: 'wait' });
}
function wodDrawPickPreview(ctx, data) {
    const mode = gameData.buildMode;
    if(!wodPickPointer || gameState !== 'PLAYING' || !mode || !wodIsQueueMode(mode) || gameData._spectator) return;
    const world = getWorldPosFromClientXY(wodPickPointer.x, wodPickPointer.y);
    const place = world && wodPickPlaceAt(world, mode);
    if(!place || !Number.isFinite(place.x)) return;
    const lo = wodLocalPlayerOwner(), p = wodPickPreview(place, mode, lo);
    if(!p) return;
    const s = wodStripScale();
    const strip = data && data.list.find(e => e.place === place);
    const bottom = strip && Number.isFinite(strip._top) ? strip._top - 4 * s : wodProductionStripAnchorY(place) - 2 * s;
    wodDrawMapLabel(ctx, place.x, bottom, p);
}
let wodStripFrame = null;  // (this frame's strips: worked out with the structures, drawn over the units)
/** Bridges, then forts, hospital and command auras over them, and the bridge tool preview. */
function wodDrawStructuresLayer(ctx, view) {
    const { camL, camR, camT, camB, camZ, culPad, wodCull, gfxLite, gfxDecorSkip } = view;
    const wodInView = (wx, wy, pad) => wx >= camL - pad && wx <= camR + pad && wy >= camT - pad && wy <= camB + pad;
    let structsOn = !(gameData.layers && gameData.layers.structures === false);
    // Bridges first: a fort or hospital on a bridge's bank tile is drawn over the deck, not under it.
    if(structsOn && gameData.bridges && gameData.bridges.length) {
        for(let bri = 0, brl = gameData.bridges.length; bri < brl; bri++) {
            let brg = gameData.bridges[bri];
            if(wodCull && !wodInView(brg.x, brg.y, Math.max(brg.w || 40, brg.h || 20))) continue;
            drawBridgeSticker(ctx, brg, gfxLite, null);
        }
    }
    if(structsOn && gameData.forts && gameData.forts.length) {
        let auraR = wodFortCombatAuraRadiusPx();
        let auraPad = auraR + 52,
            fortAuraFill = gfxLite ? 'rgba(56, 168, 255, 0.1)' : 'rgba(52, 155, 240, 0.14)',
            fortAuraStroke = gfxLite ? 'rgba(94, 198, 255, 0.88)' : 'rgba(74, 184, 255, 0.92)';
        for(let fti = 0, ftl = gameData.forts.length; fti < ftl; fti++) {
            let ftf = gameData.forts[fti];
            if(!wodFogCanSeeFort(ftf)) continue;
            if(wodCull && !wodInView(ftf.x, ftf.y, auraPad)) continue;
            let fcol = wodFactionColor(ftf.owner) || '#95a5a6';
            ctx.save();
            ctx.beginPath();
            ctx.arc(ftf.x, ftf.y, auraR, 0, Math.PI * 2);
            ctx.fillStyle = fortAuraFill;
            ctx.fill();
            ctx.strokeStyle = fortAuraStroke;
            ctx.lineWidth = gfxLite ? 2.05 : 2.95;
            ctx.setLineDash([11, 8]);
            ctx.beginPath();
            ctx.arc(ftf.x, ftf.y, auraR, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
            drawFortSticker(ctx, ftf, fcol, gfxLite, null);
        }
    }
    wodDrawMedicalAndCommandAuras(ctx,structsOn,gfxLite);
    wodStripFrame = wodProductionStripData();
    wodDrawConstructionJobs(ctx, gfxLite, wodStripFrame.jobs);
    // The bridge tool's preview is drawn even with the structures layer hidden: it is the tool's only feedback.
    if(gameState === 'PLAYING' && gameData.buildMode === 'bridge' && gameData.bridgePlacement)
        wodDrawBridgeDragPreview(ctx, gfxLite);
}

/** A unit's counter (its skin, or the plain shape), centred on the origin. Also draws a destroyed unit as it falls
 *  (js/world.js wodDrawUnitFall). */
function wodDrawUnitBody(ctx, unit, ur, uColor) {
    if((unit.type !== 'convoy'||wodHdMapActive()||wodBoardMapActive()||wodDioramaMapActive()) && drawUnitSkin(ctx, unit, ur, uColor)) {
        // Drawn by selected unit skin.
    } else if(wodIsNavalUnit(unit)) {
        drawClassicUnitShape(ctx, 'ship', ur, uColor, unit);
    } else if(unit.type === 'convoy') {
        drawClassicUnitShape(ctx, 'convoy', ur, uColor, unit);
    } else if(unit.type === 'heavy') {
        drawClassicUnitShape(ctx, 'heavy', ur, uColor);
    } else if(unit.type === 'marine') {
        drawClassicUnitShape(ctx, 'marine', ur, uColor);
    } else {
        drawClassicUnitShape(ctx, 'light', ur, uColor);
    }
}

/** Units, order previews and their markers. */
function wodDrawUnitsLayer(ctx, view) {
    const { camL, camR, camT, camB, camZ, culPad, wodCull, gfxLite, gfxDecorSkip } = view;
    const wodInView = (wx, wy, pad) => wx >= camL - pad && wx <= camR + pad && wy >= camT - pad && wy <= camB + pad;
    // Draw Units
    if(gameData.layers.units) {
        if(!gfxDecorSkip && gameData.pathStrokePreview && gameData.pathStrokePreview.length >= 2) {
            drawStrokePreviewArrows(ctx, gameData.pathStrokePreview, getMovableSelectedUnits());
        }
        let uo = wodUnitsDrawOrderScratch;
        uo.length = 0;
        let combatScratch = gameData._wodCombatDrawScratch;
        if(!combatScratch) combatScratch = gameData._wodCombatDrawScratch = [];
        combatScratch.length = 0;
        for(let i = 0, el = gameData.entities.length; i < el; i++) {
            let u = gameData.entities[i];
            if(u.hp <= 0) continue;
            if(u.type === 'convoy') uo.push(u);
            else combatScratch.push(u);
        }
        for(let i = 0, cl = combatScratch.length; i < cl; i++) uo.push(combatScratch[i]);
        for(let ui = 0, ul = uo.length; ui < ul; ui++) {
            let unit = uo[ui];
            if(!wodFogCanSeeUnit(unit)) continue;
            if(unit.type==='supply'&&unit.selected){ctx.save();ctx.strokeStyle=wodCommandArrowStrokeRgba(unit,.65);ctx.fillStyle='rgba(90,180,210,.08)';ctx.lineWidth=2/(gameData.camera.zoom||1);ctx.setLineDash([7,5]);ctx.beginPath();ctx.arc(unit.x,unit.y,wodSupplyShipRadiusPx(),0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore();}
            if(shouldDrawPlayerUnitOrderPath(unit) || shouldDrawConvoyMovementPath(unit)) {
                // Cull against both auth and smooth-draw positions so MP snap
                // lag cannot hide a unit the moment it is deselected.
                let dx = unit._drawX != null ? unit._drawX : unit.x;
                let dy = unit._drawY != null ? unit._drawY : unit.y;
                if(wodCull && !unit.selected && !wodInView(unit.x, unit.y, culPad) && !wodInView(dx, dy, culPad)) continue;
                drawUnitMovementPath(ctx, unit);
            }
        }

        let spawnFxDrawn = 0;
        const focusTargets=new Set(gameData.selection.filter(u=>u.owner===wodLocalPlayerOwner()).map(u=>u.preferredTargetUid).filter(Boolean));
        // Unit cards are cached at twice their size and drawn far smaller when zoomed out. Plain bilinear filtering then
        // samples different texels as a unit moves by a fraction of a pixel, and marching units seemed to skip along
        // (the drawn centre strayed nearly twice the step it was moved). Mipmapped filtering keeps the motion as smooth
        // as zoomed in; enlarged cards (zoomed in) are filtered the same either way.
        const unitSmoothingBefore = ctx.imageSmoothingQuality;
        ctx.imageSmoothingQuality = 'medium';
        for(let ui = 0, ul = uo.length; ui < ul; ui++) {
            let unit = uo[ui];
            // (an enemy that just left your sight fades out rather than vanishing: js/fog.js wodFogUnitAlpha)
            let fogAlpha = wodFogUnitAlpha(unit);
            if(fogAlpha <= 0) continue;
            let dx = unit._drawX != null ? unit._drawX : unit.x;
            let dy = unit._drawY != null ? unit._drawY : unit.y;
            if(wodCull && !unit.selected && !wodInView(unit.x, unit.y, culPad) && !wodInView(dx, dy, culPad)) continue;
            ctx.save();
            if(fogAlpha < 1) ctx.globalAlpha *= fogAlpha;
            let dp = wodUnitSmoothDrawXY(unit, gameData._frameSimDt);
            // (a unit fighting hand to hand lunges at its enemy and back, bars and all: js/world.js wodCombatBumpOffset)
            const bump = wodCombatBumpOffset(unit);
            ctx.translate(dp.x + (bump ? bump.x : 0), dp.y + (bump ? bump.y : 0));

            let uColor = wodFactionColor(unit.owner);
            let ur = wodCrowdedUnitMarkerRadius(unit);

            let spawnScale = 1;
            if((unit.spawnFx || 0) > 0) {
                let spawnP = 1 - unit.spawnFx / WOD_UNIT_SPAWN_FX_DUR;
                spawnScale = 0.48 + wodEaseOutBack(spawnP) * 0.52;
                ctx.scale(spawnScale, spawnScale);
            }

            wodDrawUnitBody(ctx, unit, ur, uColor);

            if(unit.type === 'convoy') wodDrawConvoyCargoBadge(ctx, unit, ur);

            if((unit.spawnFx || 0) > 0 && !gfxDecorSkip && spawnFxDrawn < WOD_SPAWN_FX_DRAW_CAP) {
                ctx.save();
                ctx.scale(1 / spawnScale, 1 / spawnScale);
                wodDrawSpawnFxCached(ctx, unit, ur);
                ctx.restore();
                spawnFxDrawn++;
            }

            if(focusTargets.has(unit.uid)){ctx.save();ctx.strokeStyle='#ff6b63';ctx.lineWidth=2/(gameData.camera.zoom||1);ctx.beginPath();ctx.arc(0,0,ur*1.8,0,Math.PI*2);ctx.moveTo(-ur*2.2,0);ctx.lineTo(-ur*1.4,0);ctx.moveTo(ur*1.4,0);ctx.lineTo(ur*2.2,0);ctx.moveTo(0,-ur*2.2);ctx.lineTo(0,-ur*1.4);ctx.stroke();ctx.restore();}
            if(unit.selected) {
                let effSkin = getEffectiveUnitSkin(unit);
                if(effSkin === 'nato') {
                    wodDrawNatoSelectionBrackets(ctx, ur);
                } else if(WOD_COUNTRYBALL_SKIN_IDS.includes(effSkin)) {
                    ctx.strokeStyle = '#f1c40f'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
                    if(unit.type === 'heavy') {
                        let pad = ur * 0.18;
                        let w = ur * 2.15 + pad * 2, h = ur * 1.42 + pad * 2;
                        roundRect(ctx, -w / 2, -h / 2, w, h, ur * 0.26 + pad * 0.4);
                        ctx.stroke();
                    } else if(wodIsNavalUnit(unit)) {
                        let s = ur + 5;
                        ctx.beginPath();
                        ctx.moveTo(s * 0.92, 0);
                        ctx.lineTo(-s * 0.58, s * 0.78);
                        ctx.lineTo(-s * 0.58, -s * 0.78);
                        ctx.closePath();
                        ctx.stroke();
                    } else if(unit.type === 'marine') {
                        let w = ur * 1.78 * 1.08, h = ur * 2.02 * 1.08;
                        ctx.beginPath();
                        ctx.moveTo(-w * 0.22, -h * 0.48);
                        ctx.lineTo(w * 0.52, -h * 0.12);
                        ctx.lineTo(w * 0.38, h * 0.52);
                        ctx.lineTo(-w * 0.38, h * 0.48);
                        ctx.lineTo(-w * 0.55, h * 0.05);
                        ctx.closePath();
                        ctx.stroke();
                    } else {
                        ctx.beginPath();
                        ctx.arc(0, 0, ur + 4, 0, Math.PI * 2);
                        ctx.stroke();
                    }
                    ctx.setLineDash([]);
                } else if(WOD_RUSE_SKIN_IDS.includes(effSkin)) {
                    ctx.strokeStyle = '#f1c40f'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
                    wodStrokeRuseChipSelection(ctx, unit, ur, 4);
                    ctx.setLineDash([]);
                } else if(WOD_ANCIENT_CIV_SKIN_IDS.includes(effSkin) || (WOD_PERIOD_SKIN_IDS.includes(effSkin) && effSkin === 'ancient')) {
                    ctx.strokeStyle = '#f1c40f'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
                    ctx.beginPath();
                    ctx.arc(0, 0, ur * 1.12 + 4, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.setLineDash([]);
                } else if(WOD_PERIOD_SKIN_IDS.includes(effSkin)) {
                    let wr = ur * 2.35;
                    let hr = ur * 1.62;
                    ctx.strokeStyle = '#f1c40f'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
                    roundRect(ctx, -wr / 2, -hr / 2, wr, hr, ur * 0.28);
                    ctx.stroke(); ctx.setLineDash([]);
                } else if(WodStoreCatalog.premiumBase(effSkin)) {
                    wodDrawPremiumSelection(ctx, ur, wodGetRenderPeriod());
                } else {
                    ctx.strokeStyle = '#f1c40f'; ctx.lineWidth = 2;
                    if(wodIsNavalUnit(unit)) {
                        ctx.save();
                        ctx.rotate(getUnitFacingAngle(unit));
                        let s = ur + 5;
                        ctx.beginPath();
                        ctx.moveTo(s * 0.92, 0);
                        ctx.lineTo(-s * 0.58, s * 0.78);
                        ctx.lineTo(-s * 0.58, -s * 0.78);
                        ctx.closePath();
                        ctx.stroke();
                        ctx.restore();
                    } else if(unit.type === 'heavy') {
                        ctx.strokeRect(-ur - 4, -ur - 4, (ur + 4) * 2, (ur + 4) * 2);
                    } else if(unit.type === 'marine') {
                        let w = ur * 1.78 * 1.12, h = ur * 2.02 * 1.12;
                        ctx.beginPath();
                        ctx.moveTo(-w * 0.22, -h * 0.48);
                        ctx.lineTo(w * 0.52, -h * 0.12);
                        ctx.lineTo(w * 0.38, h * 0.52);
                        ctx.lineTo(-w * 0.38, h * 0.48);
                        ctx.lineTo(-w * 0.55, h * 0.05);
                        ctx.closePath();
                        ctx.stroke();
                    } else {
                        ctx.beginPath();
                        ctx.arc(0, 0, ur + 4, 0, Math.PI * 2);
                        ctx.stroke();
                    }
                }
            }

            if(unit.type !== 'convoy') {
                let cvThRow = gfxLite ? 0.04 : 0.06,
                    combatBurstOn = unit.damage > 0 &&
                    (unit.activeCombatVisual || 0) > cvThRow;
                drawWodUnitOverheadRow(ctx, unit, ur, gfxLite, combatBurstOn);
            }

            drawCombatUnitResourceBars(ctx, unit, ur, gfxLite, camZ);

            ctx.restore();
        }
        ctx.imageSmoothingQuality = unitSmoothingBefore;
    }
}

/** Top-bar numbers, troop counts, the player summary and the unit card (throttled DOM work). */
function wodSyncHudDom() {
    if(gameState !== 'PLAYING') return;
    // (the Cities tab redraws every second while open, so its countdowns and incomes stay current: js/game.js)
    if(typeof wodCitiesMenuOpen === 'function' && wodCitiesMenuOpen() && performance.now() - wodCitiesPanelRefreshMs > 1000) {
        wodCitiesPanelRefreshMs = performance.now();
        refreshWodCitiesPanel(true);
    }

    let wodMobileHud = wodUsesVisualViewportLayout();
    let wodPinchHudOff = wodMobileHud && wodIsCamInteracting();
    let wodSheetOpen = wodMobileHud && UI.inGameUI && UI.inGameUI.getAttribute('data-mtab');
    // (a sheet covers the rest of the HUD, but the resources at the top stay in view: keep them moving)
    if(!wodPinchHudOff && wodSheetOpen && performance.now() - (gameData._hudResAt || 0) > 250) {
        gameData._hudResAt = performance.now();
        setUiText('ui-money', formatFullCount(Math.floor(wodHudMoney())));
        setUiText('ui-manpower', formatFullCount(wodHudManpower()));
        setUiText('ui-lumber', formatFullCount(Math.floor(wodHudLumber())));
        wodSyncHudCompactRates();
    }
    if(!wodPinchHudOff && !wodSheetOpen) {
    // UI (hidden while on main menu — skip DOM work for attract-mode performance)
    let entN = gameData.entities.length;
    let hudNow = performance.now();
    let hudGap = entN > 280 ? 180 : (entN > 160 ? 110 : 0);
    let skipHudDom = hudGap > 0 && (hudNow - (gameData._hudDomAt || 0)) < hudGap;
    if(!skipHudDom) gameData._hudDomAt = hudNow;
    let hudOwner = wodLocalPlayerOwner();
    if(!skipHudDom) {
    syncHudObjectiveDisplay();
    setUiText('ui-money', formatFullCount(Math.floor(wodHudMoney())));
    setUiText('ui-manpower', formatFullCount(wodHudManpower()));
    setUiText('ui-lumber', formatFullCount(Math.floor(wodHudLumber())));
    wodSyncHudCompactRates();
    // (troop, ship and casualty counts are drawn by the battle report itself since 2026-12-15: js/ui.js wodRefreshBattleStats)
    }
    let nowSm = performance.now();
    let smInt = wodUsesVisualViewportLayout()
        ? (entN > 350 ? 2200 : entN > 180 ? 1600 : 950)
        : 400;
    let playerMarching = (gameData._wodPlayerMovingN || 0) > 0;
    if(nowSm - lastPlayerSummaryMs > smInt && (!playerMarching || nowSm - lastPlayerSummaryMs > smInt * 2.5)) {
        lastPlayerSummaryMs = nowSm;
        updatePlayerSummary();
    }

    }

    if(!wodPinchHudOff && !wodSheetOpen)
        syncInfoCardPanelThrottled();
}

// A canvas the system takes back (graphics memory short, the GPU process restarted: more likely on large maps, whose map
// layers hold some 250 MB) is blank until it is given back, and afterwards every cached layer is still blank: the map
// stayed black for the rest of the match. Drawing waits while any of the main canvases is lost, then every cached layer
// is made again.
let wodCanvasLossSeen = false, wodCanvasLossWatched = false;
function wodCanvasesLost() {
    if(!wodCanvasLossWatched) {
        // (here, not at load: the canvases are made by js/main.js, which loads after this file)
        wodCanvasLossWatched = true;
        for(const c of [canvas, terrainCanvas, terrainBaseCanvas]) {
            c.addEventListener('contextlost', () => { wodCanvasLossSeen = true; console.warn('[Simple Wars] a canvas lost its graphics context'); });
            c.addEventListener('contextrestored', () => { wodCanvasLossSeen = true; });
        }
    }
    const lost = !!(ctx.isContextLost?.() || terrainCtx.isContextLost?.() || terrainBaseCtx.isContextLost?.());
    if(lost) { wodCanvasLossSeen = true; return true; }
    if(wodCanvasLossSeen) { wodCanvasLossSeen = false; wodRebuildCanvasCaches(); }
    return false;
}
function wodRebuildCanvasCaches() {
    try {
        wodMarkTerrainFullDirty();
        gameData._unitSpriteCache = null;
        wodCityNameSpriteCache.clear();
        gameData._fogCanvasDirty = true;
        gameData._topoShadeCanvas = null;
        updateTerrainCache();
        showNotification('The system reset the graphics; the map has been redrawn.');
    } catch(err) { wodReportRuntimeError(err, 'graphics reset'); }
}
// Every frame starts from a clean canvas state. A frame that threw part-way through (the game loop catches the
// error and carries on) used to leave its camera transform pushed, so each later frame was drawn moved and zoomed on
// top of the last and the background no longer covered the screen: the map showed again and again at other sizes.
function wodResetMainCanvasState() {
    if(typeof ctx.reset === 'function') ctx.reset();          // (also empties a save stack a failed frame left)
    else { ctx.restore(); ctx.restore(); ctx.restore(); }
    const dpr = wodCanvasAllocSize.dpr > 0 ? wodCanvasAllocSize.dpr : 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if(typeof ctx.imageSmoothingEnabled === 'boolean') ctx.imageSmoothingEnabled = true;
}
function draw() {
    if(wodCanvasesLost()) return;
    wodResetMainCanvasState();
    if(wodFogActive()&&performance.now()>(gameData._fogViewNextAt||0)) {
        gameData._fogViewNextAt=performance.now()+220;wodRefreshFogVision(.23);
    }
    wodRefreshCommandHud();
    let viewW = canvas.clientWidth || UI.wrapper.clientWidth || wodCanvasAllocSize.w || 1;
    let viewH = canvas.clientHeight || UI.wrapper.clientHeight || wodCanvasAllocSize.h || 1;

    if(window.wodBattleAudio) {
        // One reused scene; the unit and job lists are built by the audio code only when it ticks (10/s).
        const scene = wodAudioScene || (wodAudioScene = { units: wodAudioVisibleUnits, jobs: wodAudioVisibleJobs, completed: wodAudioJobCompleted });
        scene.selectionEnabled = gameState === 'PLAYING' && !gameData.menuAttractMode && UI.escMenu.classList.contains('hidden');
        scene.enabled = scene.selectionEnabled && gameData.speed > 0;
        scene.era = wodGetMatchPeriod();
        scene.zoom = gameData.camera.zoom;
        scene.cameraX = gameData.camera.x;
        scene.cameraY = gameData.camera.y;
        scene.width = viewW;
        scene.height = viewH;
        window.wodBattleAudio.update(scene);
    }

    // Fill background with deep ocean color
    ctx.fillStyle = '#154360';
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();
    ctx.translate(-gameData.camera.x, -gameData.camera.y);
    ctx.scale(gameData.camera.zoom, gameData.camera.zoom);

    let camL = gameData.camera.x / gameData.camera.zoom;
    let camR = camL + viewW / gameData.camera.zoom;
    let camT = gameData.camera.y / gameData.camera.zoom;
    let camB = camT + viewH / gameData.camera.zoom;

    let gfxDecorSkip = wodShouldSimplifyDraw();
    let gfxLite = wodShouldGfxLite();
    let fxN = gameData._combatFx ? gameData._combatFx.length : 0;
    if(fxN > 36) gfxLite = true;
    let camZ = gameData.camera.zoom > 0 && isFinite(gameData.camera.zoom) ? gameData.camera.zoom : 1;
    // Always cull to the camera frustum: without this, desktop "small" battles still iterated/drew every entity every frame — very costly when zoomed in.
    let wodCull = true;
    let culPad = Math.max(50, 110 / camZ);
    function wodInView(wx, wy, pad) {
        return wx >= camL - pad && wx <= camR + pad && wy >= camT - pad && wy <= camB + pad;
    }

    // Draw Hexes
    drawHexes(ctx, gameData.hexList, camL, camR, camT, camB, true);
    if(gameData.layers.cityNames&&gameData.mission?.battlefield) {
        ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
        ctx.font='600 '+Math.max(12,Math.min(24,11/camZ))+'px "Segoe UI",Arial';ctx.lineWidth=Math.max(2,2/camZ);ctx.strokeStyle='rgba(7,20,24,.8)';
        for(const f of gameData.mission.battlefield.features){
            if(!wodInView(f.x,f.y,30)||wodFogActive()&&!wodFogHexExplored(getNearestHexToPoint(f.x,f.y))||gameData.cities.some(c=>Math.hypot(c.x-f.x,c.y-f.y)<gameData.hexRadius*4))continue;
            ctx.strokeText(f.name,f.x,f.y);ctx.fillStyle=f.kind==='water'?'#c2e5f5':'#e5e0c9';ctx.fillText(f.name,f.x,f.y);
        }ctx.restore();
    }

    // Draw Roads. In a match: the roads convoys follow (js/resources.js wodConvoyRoadLines: from the sites to their
    // towns, and between each side's towns), shown with the Resources layer. Behind the menu: the map's own
    // town-to-town lines, shown with the Cities layer.
    const convoyRoads = gameState === 'PLAYING' && !gameData.menuAttractMode;
    if(convoyRoads ? gameData.layers.resources !== false : gameData.layers.cities) {
        ctx.strokeStyle = wodBoardMapActive()?WodBoardArt.palette(wodBoardMapActive()).muted:(gfxLite ? 'rgba(255, 255, 255, 0.32)' : 'rgba(255, 255, 255, 0.4)');
        ctx.lineWidth = gfxLite ? 1.25 : 3;
        if(gfxLite) ctx.setLineDash([]);
        else ctx.setLineDash([5, 5]);
        if(convoyRoads) {
            const fog = typeof wodFogActive === 'function' && wodFogActive(), me = wodLocalPlayerOwner(), step = (gameData.hexRadius || 20) * 1.5;
            const roadStroke = ctx.strokeStyle;
            for(const line of wodConvoyRoadLines()) {
                // (a sea lane between docks is marked by owner + 1000: drawn in short dashes of pale blue)
                const seaLane = line[0] >= 1000, lineOwner = seaLane ? line[0] - 1000 : line[0];
                let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
                for(let i = 1; i < line.length; i += 2) { const x = line[i], y = line[i + 1]; if(x < x0) x0 = x; if(x > x1) x1 = x; if(y < y0) y0 = y; if(y > y1) y1 = y; }
                if(wodCull && !wodInView((x0 + x1) * .5, (y0 + y1) * .5, culPad + Math.max(x1 - x0, y1 - y0) * .5)) continue;
                ctx.strokeStyle = seaLane ? (gfxLite ? 'rgba(170, 215, 255, 0.4)' : 'rgba(170, 215, 255, 0.55)') : roadStroke;
                if(!gfxLite) ctx.setLineDash(seaLane ? [2, 6] : [5, 5]);
                ctx.beginPath();
                ctx.moveTo(line[1], line[2]);
                // (another side's road shows only over land that has been seen: drawn in short pieces, each kept or left)
                if(fog && !wodIsFriendlyOwner(lineOwner, me)) {
                    let open = wodFogHexExplored(getNearestHexToPoint(line[1], line[2]));
                    for(let i = 3; i < line.length; i += 2) {
                        const ax = line[i - 2], ay = line[i - 1], bx = line[i], by = line[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
                        for(let k = 1; k <= n; k++) {
                            const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n, seen = wodFogHexExplored(getNearestHexToPoint(x, y));
                            if(seen && open) ctx.lineTo(x, y); else ctx.moveTo(x, y);
                            open = seen;
                        }
                    }
                } else for(let i = 3; i < line.length; i += 2) ctx.lineTo(line[i], line[i + 1]);
                ctx.stroke();
            }
        } else for(let road of gameData.roads) {
            let mx = (road.from.x + road.to.x) * 0.5;
            let my = (road.from.y + road.to.y) * 0.5;
            if(wodCull && !wodInView(mx, my, culPad)) continue;
            ctx.beginPath();
            ctx.moveTo(road.from.x, road.from.y);
            if(Array.isArray(road.points)&&road.points.length>1)for(const p of road.points.slice(1))ctx.lineTo(p.x,p.y);
            else ctx.lineTo(road.to.x, road.to.y);
            ctx.stroke();
        }
        ctx.setLineDash([]);
    }

    let fortPlacementPick = gameState === 'PLAYING' && ['fort','hospital','dock'].includes(gameData.buildMode) && gameData.hexList && gameData.hexList.length;
    let fortPickHexes = fortPlacementPick ? wodPlacementPickHexes(gameData.buildMode, wodLocalPlayerOwner()) : null;
    if(fortPickHexes && fortPickHexes.length) {
        ctx.save();
        ctx.strokeStyle = 'rgba(241, 196, 15, 0.92)';
        ctx.lineWidth = gfxLite ? 2 : 2.75;
        ctx.setLineDash([7, 6]);
        let ringR = Math.max(14, (gameData.hexRadius || 10) * 0.42);
        for(const hh of fortPickHexes) {
            if(wodCull && !wodInView(hh.x, hh.y, culPad)) continue;
            ctx.beginPath();
            ctx.arc(hh.x, hh.y, gfxLite ? Math.min(16, ringR) : ringR, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();
    }

    const view = { camL, camR, camT, camB, camZ, culPad, wodCull, gfxLite, gfxDecorSkip };
    wodDrawCitiesLayer(ctx, view);

    // (ore, timber and farmland, and the mines, lumber camps and farms on them: js/resources.js)
    wodDrawResourceSitesLayer(ctx, view);
    wodDrawTradeOverlay(ctx, view);

    wodDrawStructuresLayer(ctx, view);

    if(wodFogActive()) wodDrawFogOverlay(ctx);

    wodDrawUnitsLayer(ctx, view);

    wodDrawCombatFx(ctx, camL, camR, camT, camB, culPad, gfxLite, wodCull);

    // (what each busy town of ours makes, over the units standing in it, and while you choose a town what a click there
    // would do)
    if(gameState === 'PLAYING') {
        if(!wodStripFrame) wodStripFrame = wodProductionStripData();
        wodDrawProductionStrips(ctx, wodStripFrame);
        wodDrawPickPreview(ctx, wodStripFrame);
        wodDrawPlanLabel(ctx);
        wodStripFrame = null;
    }
    // ("+$300", "+120 lumber", "+240 MP" over a town when a convoy arrives; "+1 Infantry" when an order is placed)
    wodDrawResourcePops(ctx);

    // (multiplayer map pings, js/mp-ping.js)
    if(typeof wodDrawMapPings === 'function') wodDrawMapPings(ctx, view);
    if(typeof wodDrawBannerMark === 'function') wodDrawBannerMark(ctx, view);

    if(formationDrag.active) {
        const units=getMovableSelectedUnits(),plan=wodFormationDragPlan(units);
        if(plan.layout){
            ctx.beginPath();ctx.moveTo(plan.layout.start.x,plan.layout.start.y);ctx.lineTo(plan.layout.end.x,plan.layout.end.y);
            ctx.strokeStyle='rgba(241,196,15,.95)';ctx.lineWidth=4;ctx.lineCap='round';ctx.stroke();
        }
        for(const unit of units){
            const point=plan.slots.get(unit);if(!point)continue;
            ctx.beginPath();ctx.arc(point.x,point.y,unit.radius||12,0,Math.PI*2);
            ctx.fillStyle='rgba(241,196,15,.3)';ctx.fill();ctx.strokeStyle='#f1c40f';ctx.lineWidth=2;ctx.stroke();
        }
    }

    ctx.restore();
    // (and arrows at the screen's edge for pings out of view)
    if(typeof wodDrawMapPingArrows === 'function') wodDrawMapPingArrows(ctx, viewW, viewH);

    wodSyncHudDom();
}
