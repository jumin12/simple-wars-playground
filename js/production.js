// Recruitment, construction and placement on the map.
// Part of the game script; loaded by index.html in a fixed order (see the list there).

// --- Production / map placement ---
function syncBuildPlacementMobileUi() {
    let root = document.getElementById('inGameUI');
    if(!root) return;
    if(gameData.buildMode && gameState === 'PLAYING' && typeof wodUsesVisualViewportLayout === 'function' && wodUsesVisualViewportLayout()) {
        root.setAttribute('data-build-picking', gameData.buildMode);
        root.removeAttribute('data-mtab');
        let pop = document.getElementById('wodSpeedPop');
        let trig = document.getElementById('wodSpeedTrigger');
        if(pop) pop.hidden = true;
        if(trig) trig.setAttribute('aria-expanded', 'false');
        document.querySelectorAll('.wod-m-tab').forEach(b => {
            b.classList.remove('active');
            b.setAttribute('aria-selected', 'false');
        });
    } else {
        root.removeAttribute('data-build-picking');
    }
}
function exitBuildPlacementMode() {
    gameData.buildMode = null;
    wodPickBatch = 0;
    gameData.bridgePlacement = null;
    wodSyncTrainPickBar();
    if(typeof wodBannerSyncClickThrough === 'function') wodBannerSyncClickThrough();
    if(UI.wrapper) UI.wrapper.style.cursor = 'default';
    let root = document.getElementById('inGameUI');
    if(root) {
        root.removeAttribute('data-build-picking');
        if(typeof wodUsesVisualViewportLayout === 'function' && wodUsesVisualViewportLayout())
            root.removeAttribute('data-mtab');
        document.querySelectorAll('.wod-m-tab').forEach(b => {
            b.classList.remove('active');
            b.setAttribute('aria-selected', 'false');
        });
    }
}
let wodFortPlacementSeq = 0;
function fortAtHexKey(q, r) {
    let list = gameData.forts;
    if(!list || !list.length) return null;
    for(let f of list) {
        if(f.q === q && f.r === r) return f;
    }
    return null;
}
function hexEligibleForFortTerrain(hex, owner) {
    if(!hex || hex.owner !== owner || !owner) return false;
    if(isWaterHex(hex) || hex.type === 'mountain') return false;
    if(!isClaimableLand(hex)) return false;
    if(hex.cityId && hex.type === 'urban') return false;
    if(wodSiteAtHex(hex.q, hex.r)) return false;
    return true;
}
function hexEligibleForFortPlacementForOwner(hex, owner) {
    if(!hexEligibleForFortTerrain(hex, owner)) return false;
    if((gameData.hospitals||[]).some(h=>h.q===hex.q&&h.r===hex.r))return false;
    if(fortAtHexKey(hex.q, hex.r)) return false;
    if((gameData.constructionJobs || []).some(j => j.mode === 'fort' && j.q === hex.q && j.r === hex.r)) return false;
    return wodOwnerPlans(owner) || wodPlayerTreasury(owner) >= WOD_PRICE_FORT && wodHasLumberFor(owner, 'fort');
}
function wodFortCombatAuraRadiusPx() {
    return (gameData.hexRadius || 10) * WOD_FORT_DEFENSE_TILES;
}
/** How far a supply ship's supply reaches (twice a fort's aura). */
function wodSupplyShipRadiusPx() {
    return wodFortCombatAuraRadiusPx() * WOD_SUPPLY_SHIP_RADIUS_MULT;
}
function wodEffectiveFortOwner(ft) {
    if(!ft) return 0;
    let h = wodHexAt(ft.q,ft.r);
    return h&&h.owner===ft.owner?ft.owner|0:0;
}
/** Same-side troops in any one friendly fort aura take ×0.8 damage (does not stack with multiple forts). */
function wodFortDefenseDamageMultiplier(defenderUnit) {
    if(!defenderUnit || defenderUnit.hp <= 0 || defenderUnit.type === 'convoy') return 1;
    let ox = defenderUnit.owner | 0;
    if(ox <= 0) return 1;
    let list = gameData.forts;
    if(!list || !list.length) return 1;
    let radius = wodFortCombatAuraRadiusPx(),
        r2 = radius * radius;
    for(let i = list.length - 1; i >= 0; i--) {
        let ft = list[i];
        if(!ft || wodEffectiveFortOwner(ft) !== ox) continue;
        let dx = defenderUnit.x - ft.x,
            dy = defenderUnit.y - ft.y;
        if(dx * dx + dy * dy <= r2) return 0.8;
    }
    return 1;
}
/** Enemy units inside a hostile fort aura move 20% slower (×0.8). Friendly forts never slow allies. */
function wodFortEnemyMovementSlowdownMultiplier(mover) {
    if(!mover || mover.hp <= 0 || mover.type === 'convoy') return 1;
    let ox = mover.owner | 0;
    if(ox <= 0) return 1;
    let list = gameData.forts;
    if(!list || !list.length) return 1;
    let radius = wodFortCombatAuraRadiusPx(),
        r2 = radius * radius;
    for(let i = list.length - 1; i >= 0; i--) {
        let ft = list[i];
        if(!ft) continue;
        let fo = wodEffectiveFortOwner(ft);
        if(fo <= 0 || fo === ox) continue;
        let dx = mover.x - ft.x,
            dy = mover.y - ft.y;
        if(dx * dx + dy * dy <= r2) return 0.8;
    }
    return 1;
}
/** Compact heater shield silhouette (fort defense badge). */
function drawWodFortShieldBadge(ctx, cx, cy, rad) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rad / 12.5, rad / 12.5);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -12.2);
    ctx.lineTo(-9.2, -11.15);
    ctx.bezierCurveTo(-10.95, -11, -11.25, -8.5, -11.08, -5.85);
    ctx.bezierCurveTo(-10.82, 3.2, -7.35, 10.5, 0, 15.6);
    ctx.bezierCurveTo(7.35, 10.5, 10.82, 3.2, 11.08, -5.85);
    ctx.bezierCurveTo(11.25, -8.5, 10.95, -11, 9.2, -11.15);
    ctx.lineTo(0, -12.2);
    ctx.closePath();
    let g = ctx.createLinearGradient(-10, -13, 11, 17);
    g.addColorStop(0, '#eef8ff');
    g.addColorStop(0.28, '#6eb8f0');
    g.addColorStop(0.62, '#2a78c8');
    g.addColorStop(1, '#153c64');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.15;
    ctx.strokeStyle = '#0a2744';
    ctx.stroke();
    ctx.lineWidth = 1.05;
    ctx.strokeStyle = 'rgba(220, 240, 255, 0.72)';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-1.2, -8.4);
    ctx.bezierCurveTo(-4.2, -8.1, -5.95, -3.4, -6.05, 0.9);
    ctx.bezierCurveTo(-6.18, 6.4, -3.85, 11.2, 0, 14.15);
    ctx.bezierCurveTo(3.85, 11.2, 6.18, 6.4, 6.05, 0.9);
    ctx.bezierCurveTo(5.95, -3.4, 4.2, -8.1, 1.2, -8.4);
    ctx.quadraticCurveTo(0.15, -9.35, -1.2, -8.4);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -5.2, 2.1, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fill();
    ctx.restore();
}
function wodEaseOutBack(t) {
    let c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
function wodOverheadPopScale(remaining, total) {
    if(!remaining || remaining <= 0) return 1;
    let p = 1 - remaining / total;
    return wodEaseOutBack(Math.min(1, Math.max(0, p)));
}
// The badges over a unit (fighting, fort, cut off, unpaid, healing, in the water) pop when they appear. Which were up last
// step is a bit mask (an object of flags was made for every unit every step).
function wodUpdateUnitOverheadPops(unit, dt) {
    if(!unit || unit.hp <= 0 || unit.type === 'convoy') return;
    let pop = unit._ohPop;
    if(!pop) pop = unit._ohPop = {};
    let mask = 0;
    if(unit.damage > 0 && (unit.activeCombatVisual || 0) > 0.04) mask |= 1;
    if(wodFortDefenseDamageMultiplier(unit) < 1) mask |= 2;
    if((unit.encircledFlash || 0) > 0) mask |= 4;
    if((unit.unpaidFlash || 0) > 0) mask |= 8;
    if(wodUnitHealingIcon(unit)) mask |= 16;
    if((unit.waterFlash || 0) > 0 && !wodUnitOnBridgeDeck(unit)) mask |= 32;
    const fresh = mask & ~(unit._ohWasMask | 0);
    if(fresh) {
        if(fresh & 1) pop.combat = WOD_OVERHEAD_POP_DUR;
        if(fresh & 2) pop.fort = WOD_OVERHEAD_POP_DUR;
        if(fresh & 4) pop.encircled = WOD_OVERHEAD_POP_DUR;
        if(fresh & 8) pop.unpaid = WOD_OVERHEAD_POP_DUR;
        if(fresh & 16) pop.heal = WOD_OVERHEAD_POP_DUR;
        if(fresh & 32) pop.water = WOD_OVERHEAD_POP_DUR;
    }
    unit._ohWasMask = mask;
    for(let k in pop) {
        if(pop[k] > 0) pop[k] = Math.max(0, pop[k] - dt);
    }
}
function drawWodWrenchGlyph(ctx, size) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.1, size * 0.2);
    ctx.strokeStyle = '#7f8c8d';
    ctx.fillStyle = '#bdc3c7';
    ctx.beginPath();
    ctx.moveTo(-size * 0.34, size * 0.38);
    ctx.lineTo(size * 0.22, -size * 0.18);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(size * 0.34, -size * 0.34, size * 0.27, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#566573';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(size * 0.34, -size * 0.34, size * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = '#95a5a6';
    ctx.fill();
    ctx.restore();
}
function drawWodUnitSpawnFx(ctx, unit, ur, gfxLite, layer) {
    let rem = unit.spawnFx;
    if(!rem || rem <= 0) return;
    let p = 1 - rem / WOD_UNIT_SPAWN_FX_DUR;
    let uid = parseInt((unit.uid || '0').replace(/\D/g, '').slice(-4), 10) || 0;
    ctx.save();
    if(layer === 'back') {
        let ringR = ur * (0.38 + p * 2.1);
        let ringA = (1 - p * 0.85) * (gfxLite ? 0.38 : 0.58);
        ctx.globalCompositeOperation = 'lighter';
        let grad = ctx.createRadialGradient(0, 0, ringR * 0.08, 0, 0, ringR);
        grad.addColorStop(0, 'rgba(255, 248, 225, ' + ringA + ')');
        grad.addColorStop(0.42, 'rgba(210, 228, 255, ' + (ringA * 0.55) + ')');
        grad.addColorStop(1, 'rgba(210, 228, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.fill();
        let puffN = gfxLite ? 4 : 7;
        for(let i = 0; i < puffN; i++) {
            let ang = (i / puffN) * Math.PI * 2 + uid * 0.13;
            let dist = ur * (0.22 + p * 1.35);
            let px = Math.cos(ang) * dist;
            let py = Math.sin(ang) * dist - p * ur * 0.32;
            let pr = ur * (0.2 + (1 - p * 0.75) * 0.42);
            ctx.fillStyle = 'rgba(220, 228, 238, ' + ((1 - p * 0.8) * 0.34) + ')';
            ctx.beginPath();
            ctx.arc(px, py, pr, 0, Math.PI * 2);
            ctx.fill();
        }
    } else {
        let wrenchN = 3;
        for(let i = 0; i < wrenchN; i++) {
            let ang = (i / wrenchN) * Math.PI * 2 - Math.PI * 0.5 + p * 2.4;
            let dist = ur * (0.15 + p * 1.35);
            let wx = Math.cos(ang) * dist;
            let wy = Math.sin(ang) * dist - p * ur * 0.3;
            let ws = ur * (0.38 + (1 - p) * 0.14);
            let wa = (1 - p) * 0.9;
            ctx.save();
            ctx.translate(wx, wy);
            ctx.rotate(ang + p * 5.5 + i * 0.7);
            ctx.globalAlpha = wa;
            drawWodWrenchGlyph(ctx, ws);
            ctx.restore();
        }
        let sparkN = gfxLite ? 3 : 5;
        for(let si = 0; si < sparkN; si++) {
            let sang = uid * 0.19 + si * 1.37 + p * 3.2;
            let sd = ur * (0.55 + p * 1.1);
            let sx = Math.cos(sang) * sd;
            let sy = Math.sin(sang) * sd - p * ur * 0.5;
            let sa = (1 - p) * 0.85;
            ctx.strokeStyle = 'rgba(255, 236, 160, ' + sa + ')';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(sx - 3, sy);
            ctx.lineTo(sx + 3, sy);
            ctx.moveTo(sx, sy - 3);
            ctx.lineTo(sx, sy + 3);
            ctx.stroke();
        }
    }
    ctx.restore();
}
/** One horizontal row above the unit: the fighting icon (drawCombatEraIcon) + badges (never stacked vertically). */
function drawWodUnitOverheadRow(ctx, unit, ur, gfxLite, combatBurstOn) {
    if(!unit || unit.hp <= 0 || unit.type === 'convoy') return;
    const grace=(unit.encircledFlash||0)>0?Math.max(0,WOD_SUPPLY_GRACE_SECONDS-(unit.outOfSupplySeconds||0)):0;
    const countdownFont=Math.max(gfxLite?7.3:8.9,8/Math.max(.25,gameData.camera.zoom||1));
    let kinds = [];
    if(wodFortDefenseDamageMultiplier(unit) < 1) kinds.push('fort');
    if((unit.encircledFlash || 0) > 0) kinds.push('encircled');
    if((unit.unpaidFlash || 0) > 0) kinds.push('unpaid');
    if(wodUnitHealingIcon(unit)) kinds.push('heal');
    if((unit.waterFlash || 0) > 0 && !wodUnitOnBridgeDeck(unit)) kinds.push('water');
    let hasAny = combatBurstOn || kinds.length > 0;
    if(!hasAny) return;
    let glyphR = gfxLite ? 3.59 : 4.41;
    let gap = gfxLite ? 1.37 : 1.68;
    let rowY = -ur - (gfxLite ? 6.85 : 7.92);
    let burstSz = gfxLite ? 4.51 : 5.21;
    let burstSlotW = burstSz * 1.64;
    let slots = [];
    if(combatBurstOn) slots.push({ k: 'combat', w: burstSlotW });
    for(let kk = 0; kk < kinds.length; kk++) {
        let t = kinds[kk];
        let sw=t==='encircled'&&grace>0?countdownFont*1.9:(t==='fort'?glyphR*2.06:glyphR*1.54);
        slots.push({ k: t, w: sw });
    }
    let tw = slots.reduce(function(a, s) { return a + s.w; }, 0) + (slots.length > 1 ? gap * (slots.length - 1) : 0);
    let pops = unit._ohPop || {};
    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.imageSmoothingEnabled = true;
    let x = -tw / 2;
    for(let si = 0; si < slots.length; si++) {
        let s = slots[si];
        let cx = x + s.w * 0.5;
        x += s.w + (si < slots.length - 1 ? gap : 0);
        let popRem = pops[s.k] || 0;
        let sc = wodOverheadPopScale(popRem, WOD_OVERHEAD_POP_DUR);
        if(popRem > 0) {
            let glowA = (popRem / WOD_OVERHEAD_POP_DUR) * 0.38;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = 'rgba(255, 255, 255, ' + glowA + ')';
            ctx.beginPath();
            ctx.arc(cx, rowY, s.w * 0.72 * sc, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
        ctx.save();
        ctx.translate(cx, rowY);
        ctx.scale(sc, sc);
        if(s.k === 'combat')
            drawCombatEraIcon(ctx, 0, 0, burstSz, unit);
        else if(s.k === 'fort')
            drawWodFortShieldBadge(ctx, 0, 0, glyphR);
        else {
            let ch = s.k === 'encircled' ? (grace>0?Math.ceil(grace)+'s':'!') : s.k === 'unpaid' ? '$' : s.k === 'heal' ? '+' : '~';
            let fill = s.k === 'encircled' ? (grace>0?'#f1c40f':'#e74c3c') : s.k === 'unpaid' ? '#f39c12' : s.k === 'heal' ? '#2ecc71' : '#3498db';
            ctx.font = 'bold ' + Math.round(s.k==='encircled'&&grace>0?countdownFont:glyphR*2.02) + 'px Arial, sans-serif';
            ctx.lineJoin = 'round';
            ctx.miterLimit = 2;
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#050505';
            ctx.fillStyle = fill;
            ctx.strokeText(ch, 0, 0);
            ctx.fillText(ch, 0, 0);
        }
        ctx.restore();
    }
    ctx.restore();
}
function drawWodOverheadTextBadge(ctx, cx, cy, ch, fill) {
    let glyphR = 4.41;
    ctx.font = 'bold ' + Math.round(glyphR * 2.02) + 'px Arial, sans-serif';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#050505';
    ctx.fillStyle = fill;
    ctx.strokeText(ch, cx, cy);
    ctx.fillText(ch, cx, cy);
}
function wodSyncFortOwnershipFromTerrain() {
    let list = gameData.forts;
    if(!list || !list.length) return;
    for(let ft of list) {
        wodEffectiveFortOwner(ft);
        if(ft && ft._lastOwner == null) ft._lastOwner = ft.owner | 0;
    }
}
function wodDrawFortBunkerCore(ctx, w, h, fxLite, pal) {
    ctx.fillStyle = pal.wall;
    ctx.strokeStyle = pal.stroke;
    ctx.lineWidth = fxLite ? 1.35 : 1.75;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.rect(-w, -h, w * 2, h * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.wallHi;
    ctx.lineWidth = fxLite ? 0.9 : 1.05;
    ctx.beginPath();
    ctx.rect(-w * 0.58, -h * 0.56, w * 1.16, h * 1.02);
    ctx.fill();
    ctx.stroke();
    let br = fxLite ? 2.6 : 3.35;
    for(let iy = -1; iy <= 1; iy += 2) {
        for(let ix = -1; ix <= 1; ix += 2) {
            ctx.beginPath();
            ctx.arc(ix * (w + br * 0.42), iy * (h + br * 0.42), br, 0, Math.PI * 2);
            ctx.fillStyle = pal.wall;
            ctx.fill();
            ctx.stroke();
        }
    }
    ctx.fillStyle = pal.roof;
    let gw = fxLite ? 4.8 : 5.8, gh = fxLite ? 3.2 : 3.9;
    ctx.fillRect(-gw * 0.5, -h * 1.05, gw, gh);
    ctx.strokeRect(-gw * 0.5, -h * 1.05, gw, gh);
}
function drawFortSticker(ctx, f, factionCol, fxLite, culPadFn, period) {
    if(wodDioramaMapActive()){if(!culPadFn||culPadFn(f.x,f.y,30))WodDiorama.structure(ctx,'fort',f.x,f.y,factionCol,fxLite?.8:1,period||wodGetRenderPeriod());return;}
    if(wodBoardMapActive()){if(!culPadFn||culPadFn(f.x,f.y,30))WodBoardArt.structure(ctx,wodBoardMapActive(),'fort',f.x,f.y,factionCol,fxLite?.8:1,period||wodGetRenderPeriod());return;}
    period = period || wodGetRenderPeriod();
    let footprint = fxLite ? 20 : 26;
    if(typeof culPadFn === 'function' && !culPadFn(f.x, f.y, footprint)) return;
    factionCol = factionCol || '#2ecc71';
    let pal = wodPeriodStructurePalette(period);
    ctx.save();
    ctx.translate(f.x, f.y + (fxLite ? 0.5 : 1));
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(0.5, fxLite ? 9.5 : 12, fxLite ? 12.5 : 16, fxLite ? 6.5 : 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
    let w = fxLite ? 10 : 12;
    let h = fxLite ? 7.2 : 9;
    if(period === 'napoleonic') {
        ctx.fillStyle = pal.wallHi;
        ctx.strokeStyle = pal.stroke;
        ctx.lineWidth = fxLite ? 1.35 : 1.75;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-w * 1.15, h * 0.55);
        ctx.lineTo(-w * 0.15, -h * 0.15);
        ctx.lineTo(w * 0.15, -h * 0.15);
        ctx.lineTo(w * 1.15, h * 0.55);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = pal.wall;
        ctx.fillRect(-w * 0.72, -h * 0.62, w * 1.44, h * 0.95);
        ctx.strokeRect(-w * 0.72, -h * 0.62, w * 1.44, h * 0.95);
        wodDrawStructureWindows(ctx, -w * 0.55, -h * 0.5, w * 1.1, h * 0.82);
        let brN = fxLite ? 2.2 : 2.8;
        for(let iy = -1; iy <= 1; iy += 2) {
            for(let ix = -1; ix <= 1; ix += 2) {
                ctx.beginPath();
                ctx.arc(ix * (w * 0.95), iy * (h * 0.72), brN, 0, Math.PI * 2);
                ctx.fillStyle = pal.wall;
                ctx.fill();
                ctx.stroke();
            }
        }
    } else if(period === 'ancient') {
        ctx.strokeStyle = pal.stroke;
        ctx.lineWidth = fxLite ? 1.2 : 1.5;
        ctx.fillStyle = pal.wallHi;
        for(let i = -2; i <= 2; i++) {
            ctx.beginPath();
            ctx.moveTo(i * (w * 0.36), h * 0.95);
            ctx.lineTo(i * (w * 0.36) + w * 0.11, -h * 0.85);
            ctx.lineTo(i * (w * 0.36) - w * 0.11, -h * 0.85);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        ctx.fillStyle = pal.wall;
        ctx.fillRect(-w * 0.55, -h * 0.35, w * 1.1, h * 0.75);
        ctx.strokeRect(-w * 0.55, -h * 0.35, w * 1.1, h * 0.75);
        ctx.fillStyle = pal.accent;
        ctx.fillRect(-w * 0.22, -h * 0.2, w * 0.44, h * 0.5);
        ctx.strokeRect(-w * 0.22, -h * 0.2, w * 0.44, h * 0.5);
    } else if(period === 'medieval') {
        wodDrawFortBunkerCore(ctx, w, h, fxLite, pal);
        ctx.fillStyle = pal.wallHi;
        let bw = (w * 2) / 5;
        for(let i = 0; i < 5; i++) {
            if(i % 2 === 0) ctx.fillRect(-w + i * bw, -h - (fxLite ? 2.8 : 3.4), bw + 0.5, fxLite ? 3 : 3.6);
        }
    } else {
        wodDrawFortBunkerCore(ctx, w, h, fxLite, pal);
    }
    let px = w * 0.48,
        poleTop = -h - (fxLite ? 2.8 : 3.8),
        poleBase = -h + 4;
    ctx.strokeStyle = 'rgba(20,26,38,1)';
    ctx.lineWidth = fxLite ? 0.88 : 1.02;
    ctx.beginPath();
    ctx.moveTo(px, poleBase);
    ctx.lineTo(px, poleTop);
    ctx.stroke();
    let fs = fxLite ? 7.35 : 9.35;
    ctx.fillStyle = factionCol;
    ctx.strokeStyle = 'rgba(14,21,34,1)';
    ctx.lineWidth = fxLite ? 0.78 : 0.92;
    ctx.fillRect(px + 1, poleTop + 0.45, fs, fs);
    ctx.strokeRect(px + 1, poleTop + 0.45, fs, fs);
    ctx.restore();
}
function drawBridgeSticker(ctx, br, fxLite, culPadFn, alphaMul) {
    br = wodNormalizeBridgeRecord(br);
    if(!br) return;
    let w = br.w || (gameData.hexRadius || 20) * 1.8;
    let h = br.h || (gameData.hexRadius || 20) * 0.65;
    let footprint = Math.max(w, h) * 0.58;
    if(typeof culPadFn === 'function' && !culPadFn(br.x, br.y, footprint)) return;
    if(wodDioramaMapActive()){WodDiorama.bridge(ctx,br,alphaMul==null?1:alphaMul,wodGetRenderPeriod());return;}
    if(wodBoardMapActive()){WodBoardArt.bridge(ctx,wodBoardMapActive(),br,alphaMul==null?1:alphaMul,wodGetRenderPeriod());return;}
    alphaMul = alphaMul == null ? 1 : alphaMul;
    const era=wodGetRenderPeriod();
    if(era!=='modern'){wodDrawEraBridge(ctx,br,w,h,fxLite,alphaMul,era);return;}
    ctx.save();
    ctx.globalAlpha = alphaMul;
    ctx.translate(br.x, br.y);
    if(br.angle) ctx.rotate(br.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(0, h * 0.42, w * 0.46, h * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a89272';
    ctx.strokeStyle = '#4a3828';
    ctx.lineWidth = fxLite ? 1.15 : 1.45;
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
    ctx.strokeStyle = '#6f5438';
    ctx.lineWidth = fxLite ? 0.85 : 1.05;
    let planks = Math.max(5, Math.min(14, Math.round(w / (fxLite ? 10 : 8))));
    let step = w / planks;
    for(let pi = 1; pi < planks; pi++) {
        let px = -w * 0.5 + pi * step;
        ctx.beginPath();
        ctx.moveTo(px, -h * 0.5);
        ctx.lineTo(px, h * 0.5);
        ctx.stroke();
    }
    ctx.restore();
}
// Older bridges in the classic style: logs on timber piles (ancient), a stone bridge with parapets and cutwaters
// (medieval), planks laid over a line of boats (Napoleonic). Modern keeps the plank deck above.
function wodDrawEraBridge(ctx,br,w,h,lite,alpha,era) {
    ctx.save();ctx.globalAlpha=alpha;ctx.translate(br.x,br.y);if(br.angle)ctx.rotate(br.angle);ctx.lineJoin='round';
    ctx.fillStyle='rgba(0,0,0,0.18)';ctx.beginPath();ctx.ellipse(0,h*.42,w*.46,h*.32,0,0,Math.PI*2);ctx.fill();
    const lw=lite?1.1:1.4,line=(x0,y0,x1,y1)=>{ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.stroke();};
    if(era==='ancient') {
        ctx.fillStyle='#4a3828';for(let x=-w/2+5;x<w/2;x+=11)for(const y of [-h/2-2,h/2+2]){ctx.beginPath();ctx.arc(x,y,2.4,0,Math.PI*2);ctx.fill();}
        ctx.fillStyle='#8f7350';ctx.strokeStyle='#463422';ctx.lineWidth=lw;ctx.fillRect(-w/2,-h/2,w,h);ctx.strokeRect(-w/2,-h/2,w,h);
        ctx.strokeStyle='#5e4630';ctx.lineWidth=lw*.8;for(let x=-w/2+4.5,i=0;x<w/2-1;x+=4.5,i++){const j=((i*37)%5-2)*.35;line(x+j,-h/2,x-j,h/2);}
    } else if(era==='medieval') {
        ctx.fillStyle='#9e988b';ctx.strokeStyle='#4f4a42';ctx.lineWidth=lw;
        for(const x of [-w/4,w/4])for(const s of [-1,1]){ctx.beginPath();ctx.moveTo(x-5,s*h/2);ctx.lineTo(x,s*(h/2+6));ctx.lineTo(x+5,s*h/2);ctx.closePath();ctx.fill();ctx.stroke();}
        ctx.fillStyle='#b3ac9e';ctx.fillRect(-w/2,-h/2,w,h);ctx.strokeRect(-w/2,-h/2,w,h);
        ctx.fillStyle='#857e71';ctx.fillRect(-w/2,-h/2,w,h*.18);ctx.fillRect(-w/2,h/2-h*.18,w,h*.18);
        ctx.strokeStyle='#7d766a';ctx.lineWidth=lw*.7;line(-w/2,0,w/2,0);for(const [row,y] of [[0,-h*.17],[1,h*.17]])for(let x=-w/2+(row?5:9.5);x<w/2;x+=9)line(x,y-h*.12,x,y+h*.12);
    } else {
        ctx.fillStyle='#5d4a36';ctx.strokeStyle='#33271b';ctx.lineWidth=lw;for(let x=-w/2+6;x<w/2;x+=12){ctx.beginPath();ctx.ellipse(x,0,4,h/2+4,0,0,Math.PI*2);ctx.fill();ctx.stroke();}
        ctx.fillStyle='#b39a74';ctx.strokeStyle='#4a3828';ctx.fillRect(-w/2,-h*.32,w,h*.64);ctx.strokeRect(-w/2,-h*.32,w,h*.64);
        ctx.strokeStyle='#7a6145';ctx.lineWidth=lw*.7;for(let x=-w/2+3.5;x<w/2;x+=3.5)line(x,-h*.32,x,h*.32);
        ctx.strokeStyle='#d8cfb4';ctx.setLineDash([3,2]);ctx.lineWidth=lw*.8;for(const y of [-h*.32,h*.32])line(-w/2,y,w/2,y);ctx.setLineDash([]);
    }
    ctx.restore();
}
function wodFortPlacementRingRadiusSq() {
    let hr = gameData.hexRadius || 10,
        tiles = Math.max(WOD_FORT_DEFENSE_TILES, 3.2),
        spacing = hr * 1.35;
    let rad = spacing * tiles;
    return rad * rad;
}
function wodFortPlacementError(hex,owner,opts={}) {
    if(!hex||!owner)return 'Choose an owned land tile for the fort.';
    if(hex.owner!==owner)return 'You can only fortify your own territory.';
    if(wodSiteAtHex(hex.q,hex.r))return 'A resource site is here. Build the fort on other ground.';
    if(!hexEligibleForFortTerrain(hex,owner))return 'Forts need open land, away from water, mountains and town centers.';
    if(fortAtHexKey(hex.q,hex.r))return 'There is already a fort here.';
    if((gameData.hospitals||[]).some(h=>h.q===hex.q&&h.r===hex.r)||(gameData.constructionJobs||[]).some(j=>j.mode==='hospital'&&j.q===hex.q&&j.r===hex.r))return 'A hospital already occupies this site.';
    if(!opts.editor&&!opts.prepaid) {
        if((gameData.constructionJobs||[]).some(j=>j.mode==='fort'&&j.q===hex.q&&j.r===hex.r))return 'A fort is already under construction here.';
        if(!wodOwnerPlans(owner)&&wodPlayerTreasury(owner)<WOD_PRICE_FORT)return wodExplainBuildBlockReason('fort',owner,null);
        if(!wodOwnerPlans(owner)&&!wodHasLumberFor(owner,'fort'))return wodLumberShortText('fort',owner);
    }
    return null;
}
function placeFortAtHex(hex, owner, opts) {
    opts = opts || {};
    if(!gameData.forts) gameData.forts = [];
    let noisy = !opts.suppressNotes;
    const error=wodFortPlacementError(hex,owner,opts);
    if(error){if(noisy)showNotification(error);return false;}
    if(!opts.editor&&!opts.prepaid) {
        const pay = wodPayOrPlan(owner, WOD_PRICE_FORT, wodBuildLumberCost('fort'));
        if(!pay) { if(noisy) showNotification(WOD_PLAN_FULL_TEXT); return false; }
        return wodQueueProduction('fort', owner, Object.assign({ q: hex.q, r: hex.r, x: hex.x, y: hex.y }, pay));
    }
    wodFortPlacementSeq++;
    gameData.forts.push({
        id: 'fort_' + wodFortPlacementSeq,
        owner,
        q: hex.q,
        r: hex.r,
        x: hex.x,
        y: hex.y,
        _lastOwner: owner
    });
    if(noisy && !opts.editor) {
        if(wodFortInsideFriendlyAura(hex, owner))
            showNotification('Fort built. Overlapping forts don\'t add up: troops get +20% defense once.', 'success', { at: hex });
        else
            showNotification('+20% defense for friendly troops around this fort.', 'success', { at: hex });
    }
    if(!opts.editor && wodProgress && gameState === 'PLAYING' && !gameData.menuAttractMode) {
        wodRecordOwnerLifetime(owner,'fortsBuilt',1);
        scheduleSaveWodProgress();
    }
    return true;
}
function attemptFortPlacementForOwner(hex, owner, suppressNotes) {
    return placeFortAtHex(hex, owner, { suppressNotes: !!suppressNotes });
}
function tryApplyFortBuildAtWorld(worldPos) {
    let hex = getNearestHexToPoint(worldPos.x, worldPos.y);
    if(!hex) {
        showNotification('No terrain hex there.');
        return true;
    }
    let tol = Math.max(10, gameData.hexRadius || 15) * 0.92;
    let dx = worldPos.x - hex.x,
        dy = worldPos.y - hex.y;
    if(dx * dx + dy * dy > tol * tol) {
        showNotification('Click on or next to a land tile to place the fort.');
        return true;
    }
    let lo = wodLocalPlayerOwner();
    const error=wodFortPlacementError(hex,lo);if(error){showNotification(error);return true;}
    if(gameData.mp && gameData.mp.enabled && !gameData.mp.isHost) {
        if(wodMpSendCmd({ kind: 'build', mode: 'fort', hq: hex.q, hr: hex.r })) {
            exitBuildPlacementMode();
            return true;
        }
    }
    if(attemptFortPlacementForOwner(hex, lo)) exitBuildPlacementMode();

    return true;
}
// Drag-to-build state. `a` is the cell that was pressed, `b` the cell now under the pointer,
// `hover` the cell under an idle pointer. `anchored` means the start was set by a tap, so the
// next press picks the far bank (two taps work as well as one drag, which matters on phones).
function wodInitBridgePlacementPreview() {
    gameData.bridgePlacement = { a: null, b: null, hover: null, dragging: false, anchored: false, plan: null, planKey: '', rightDown: null };
}
function wodBridgeCellAtWorld(worldPos) {
    const h = worldPos && getNearestHexToPoint(worldPos.x, worldPos.y);
    return h ? { q: h.q, r: h.r } : null;
}
function wodBridgeDragBegin(worldPos) {
    const p = gameData.bridgePlacement, cell = wodBridgeCellAtWorld(worldPos);
    if(!p || !cell) return;
    if(!(p.anchored && p.a)) p.a = cell;
    p.b = cell;
    p.dragging = true;
}
function wodBridgeDragMove(worldPos) {
    const p = gameData.bridgePlacement, cell = wodBridgeCellAtWorld(worldPos);
    if(!p || !cell) return;
    if(p.dragging || p.anchored) p.b = cell;
    else p.hover = cell;
}
function wodBridgeDragCancel() {
    const p = gameData.bridgePlacement;
    if(!p) return;
    p.a = p.b = null;
    p.dragging = p.anchored = false;
    p.plan = null;
    p.planKey = '';
}
/** An interrupted press (second finger, pointer released off the map, touch cancelled):
 * drop the span being dragged, but keep a start that was set by a tap. */
function wodBridgeDragAbort() {
    const p = gameData.bridgePlacement;
    if(!p || !p.dragging) return;
    if(p.anchored) { p.dragging = false; p.b = p.a; }
    else wodBridgeDragCancel();
}
function wodBridgeDragEnd(worldPos) {
    const p = gameData.bridgePlacement;
    if(!p || !p.dragging) return;
    const cell = wodBridgeCellAtWorld(worldPos);
    if(cell) p.b = cell;
    p.dragging = false;
    if(!p.a || !p.b) { wodBridgeDragCancel(); return; }
    if(p.a.q === p.b.q && p.a.r === p.b.r) {
        // Released where it was pressed: keep the cell as the start, or clear it on a second tap.
        if(p.anchored) { wodBridgeDragCancel(); return; }
        const h = wodHexAt(p.a.q, p.a.r);
        if(!h || isWaterHex(h)) { showNotification('Start the bridge on land, then drag across the water.'); wodBridgeDragCancel(); return; }
        p.anchored = true;
        showNotification('Bridge start set. Pick the far bank, or drag across in one motion.', 'info');
        return;
    }
    tryApplyBridgeSpan(p.a, p.b);
}
/** The span between the two cells of a drag, laid out once per change of either end.
 * Judging a site scans the map for other bridges, far too much to repeat every frame. */
function wodBridgeDragPlan(p) {
    const lo = wodLocalPlayerOwner();
    const key = [p.a.q, p.a.r, p.b.q, p.b.r, lo, gameData._bridgeIndexSig, (gameData.constructionJobs || []).length, gameData._supplyTopologyVersion || 0].join('|');
    if(!p.plan || p.planKey !== key) { p.plan = wodBridgeSpanPlan(p.a.q, p.a.r, p.b.q, p.b.r, lo, { skipCost: true }); p.planKey = key; }
    return p.plan;
}
/** Live preview of a dragged bridge: the cells it crosses, the deck, length, price and what is wrong with it. */
function wodDrawBridgeDragPreview(ctx, lite) {
    const p = gameData.bridgePlacement;
    if(!p) return;
    const sp = (gameData.hexRadius || 20) * 1.35, zoom = Math.max(0.05, gameData.camera.zoom || 1);
    const cellBox = (h, fill, stroke) => {
        if(!h) return;
        if(fill) { ctx.fillStyle = fill; ctx.fillRect(h.x - sp / 2, h.y - sp / 2, sp, sp); }
        if(stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = (lite ? 1.6 : 2.2) / zoom; ctx.strokeRect(h.x - sp / 2, h.y - sp / 2, sp, sp); }
    };
    ctx.save();
    if(!p.a || !(p.dragging || p.anchored) || !p.b) {
        // Idle: show the cell the bridge would start from. Yellow on land (green vanishes
        // on grass), red on water and mountains, where a bridge cannot start.
        const h = p.hover && wodHexAt(p.hover.q, p.hover.r);
        if(h) cellBox(h, null, isWaterHex(h) || h.type === 'mountain' ? 'rgba(231, 76, 60, 0.85)' : '#f1c40f');
        ctx.restore();
        return;
    }
    const plan = wodBridgeDragPlan(p), lo = wodLocalPlayerOwner();
    let err = plan.error;
    if(!err && wodPlayerTreasury(lo) < plan.cost) err = 'Not enough money (you have $' + Math.floor(wodPlayerTreasury(lo)).toLocaleString('en-US') + ')';
    const good = 'rgba(46, 204, 113, 0.95)', bad = 'rgba(231, 76, 60, 0.95)';
    for(const h of plan.cells) cellBox(h, err ? 'rgba(231, 76, 60, 0.28)' : 'rgba(46, 204, 113, 0.28)', err ? bad : good);
    for(const h of plan.banks) cellBox(h, null, '#f1c40f');
    const startHex = wodHexAt(p.a.q, p.a.r), endHex = wodHexAt(p.b.q, p.b.r);
    if(plan.record) {
        const r = plan.record;
        drawBridgeSticker(ctx, r, lite, null, err ? 0.4 : 0.7);
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.rotate(r.angle || 0);
        ctx.strokeStyle = err ? bad : good;
        ctx.lineWidth = (lite ? 2.2 : 3) / zoom;
        ctx.setLineDash([8 / zoom, 6 / zoom]);
        ctx.strokeRect(-r.w / 2, -r.h / 2, r.w, r.h);
        ctx.setLineDash([]);
        ctx.restore();
    } else if(startHex && endHex) {
        // No deck yet (the pointer is still over water, or never left the bank): show the pull.
        cellBox(startHex, null, '#f1c40f');
        ctx.strokeStyle = bad;
        ctx.lineWidth = 2.4 / zoom;
        ctx.setLineDash([8 / zoom, 6 / zoom]);
        ctx.beginPath();
        ctx.moveTo(startHex.x, startHex.y);
        ctx.lineTo(endHex.x, endHex.y);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    // Label beside the pointer end: length and price, then the reason when the span is not allowed.
    const lines = [];
    if(plan.count) lines.push(plan.count + (plan.count === 1 ? ' cell' : ' cells') + ' · $' + plan.cost.toLocaleString('en-US'));
    if(err) lines.push(err);
    const at = endHex || startHex;
    if(lines.length && at) {
        const fs = 13 / zoom, pad = 5 / zoom;
        ctx.font = 'bold ' + fs + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const width = Math.max(...lines.map(t => ctx.measureText(t).width)) + pad * 2, height = lines.length * fs * 1.25 + pad * 2;
        // On a phone the finger rests on the end cell, so the label sits well clear of it.
        const top = at.y - sp * (typeof wodUsesVisualViewportLayout === 'function' && wodUsesVisualViewportLayout() ? 2.4 : 0.9) - height;
        ctx.fillStyle = 'rgba(16, 30, 43, 0.92)';
        ctx.fillRect(at.x - width / 2, top, width, height);
        ctx.strokeStyle = err ? bad : good;
        ctx.lineWidth = 1.5 / zoom;
        ctx.strokeRect(at.x - width / 2, top, width, height);
        lines.forEach((t, i) => { ctx.fillStyle = err && i === lines.length - 1 ? '#ffb4a8' : '#ffffff'; ctx.fillText(t, at.x, top + pad + fs * 0.625 + i * fs * 1.25); });
    }
    ctx.restore();
}
let wodBridgePlacementSeq = 0;
/** Build a bridge between two cells: the entry point for the player's drag, the AI and network
 * clients. Checks the site, charges $1,000 per water cell crossed and queues the construction. */
function placeBridgeSpan(owner, aq, ar, bq, br, opts) {
    opts = opts || {};
    const plan = wodBridgeSpanPlan(aq, ar, bq, br, opts.editor ? null : owner, { editor: !!opts.editor, skipCost: !!opts.editor });
    if(plan.error) {
        if(!opts.suppressNotes) showNotification(plan.error);
        return false;
    }
    const r = plan.record;
    return placeBridgeAt(owner, r.x, r.y, r.angle, r.w, r.h, Object.assign({}, opts, { cells: plan.count }));
}
function placeBridgeAt(owner, x, y, angle, w, h, opts) {
    opts = opts || {};
    if(!gameData.bridges) gameData.bridges = [];
    let noisy = !opts.suppressNotes;
    let br = { x, y, angle: angle || 0, w, h, owner: owner || 0 };
    // A planned span brings its cell count; any other deck is measured where it lies.
    const cells = opts.cells > 0 ? Math.round(opts.cells) : wodBridgeRecordCells(br), cost = cells * WOD_PRICE_BRIDGE_PER_CELL;
    let err = wodBridgePlacementError(br, opts.editor ? null : owner, !!opts.prepaid, cost);
    const lumber = wodBuildLumberCost('bridge', cells);
    if(!err && !opts.editor && !opts.prepaid && !wodOwnerPlans(owner) && wodPlayerLumber(owner) < lumber) err = wodLumberShortText('bridge', owner, cells);
    if(err) {
        if(noisy) showNotification(err);
        return false;
    }
    if(!opts.editor && !opts.prepaid) {
        if(wodBridgePendingJobConflict(br)){if(noisy)showNotification('A bridge is already under construction at this crossing.');return false;}
        const pay = wodPayOrPlan(owner, cost, lumber);
        if(!pay) { if(noisy) showNotification(WOD_PLAN_FULL_TEXT); return false; }
        // The job remembers what was paid so a cancelled bridge refunds exactly that (nothing, while it waits unpaid).
        return wodQueueProduction('bridge', owner, Object.assign({ x, y, angle, w, h, cells, cost, lumber }, pay));
    }
    br = wodNormalizeBridgeRecord(br);
    if(opts.cells > 0) br.cells = cells;
    wodSyncBridgeWorldCoords(br);
    wodBridgePlacementSeq++;
    br.id = 'bridge_' + wodBridgePlacementSeq;
    br.owner = owner || 0;
    gameData.bridges.push(br);wodBattleMetric(br.owner,'bridgesBuilt');
    wodRebuildBridgeHexIndex();
    if(!opts.editor) {
        // Adding a crossing does not invalidate routes already in use. Clearing
        // every army's path here caused a synchronized re-path spike at completion.
        const refresh=gameData._bridgeRouteRefresh||(gameData._bridgeRouteRefresh=[]);
        for(const u of gameData.entities)if(u&&u.hp>0&&wodUnitUsesLandBridges(u)&&u.orderTarget&&!u.path?.length&&
            (u._needsTransport||u.stuckTimer>.5||u.target?.landGreedy||u.target?.ampGreedy))refresh.push({unit:u,hexes:gameData.hexes});
    }
    if(noisy) showNotification('Bridge built — troops cross it like open ground.','success',{at:{x,y}});
    return true;
}
function wodStepBridgeRouteRefresh() {
    if(gameData._wodBridgeRouteFrameDone||!wodCanSpendPf())return;
    const refresh=gameData._bridgeRouteRefresh;if(!refresh?.length)return;
    gameData._wodBridgeRouteFrameDone=true;
    while(refresh.length) {
        const {unit,hexes}=refresh.shift();if(hexes!==gameData.hexes||unit.hp<=0||!unit.orderTarget||unit.boardTransportUid||!gameData.entities.includes(unit))continue;
        replanUnitOrder(unit);break;
    }
}
/** Releasing a drag (or the second tap): build the span between the two cells if the site allows it. */
function tryApplyBridgeSpan(a, b) {
    if(gameData.mp && gameData.mp.enabled && !wodMpMatchCanPlay()) { wodBridgeDragCancel(); return false; }
    const lo = wodLocalPlayerOwner(), plan = wodBridgeSpanPlan(a.q, a.r, b.q, b.r, lo);
    if(plan.error) {
        // Stay in the tool: the player corrects the drag rather than reopening the build menu.
        showNotification(plan.error);
        wodBridgeDragCancel();
        return false;
    }
    const r = plan.record;
    if(gameData.mp && gameData.mp.enabled && !gameData.mp.isHost) {
        // Only the two bank cells travel. The host lays the span out again from them,
        // applies the same rules and charges for the cells it finds.
        if(wodMpSendCmd({ kind: 'build', mode: 'bridge', aq: r.aq, ar: r.ar, bq: r.bq, br: r.br })) {
            exitBuildPlacementMode();
            return true;
        }
    }
    if(placeBridgeSpan(lo, r.aq, r.ar, r.bq, r.br)) { exitBuildPlacementMode(); return true; }
    wodBridgeDragCancel();
    return false;
}
/** A plain click or tap while the bridge tool is open counts as press and release on one cell. */
function tryApplyBridgeBuildAtWorld(worldPos) {
    if(!gameData.bridgePlacement) return true;
    wodBridgeDragBegin(worldPos);
    wodBridgeDragEnd(worldPos);
    return true;
}
function wodHandleProductionPlacementClick(worldPos, opts) {
    if(gameData.mp && gameData.mp.enabled && !wodMpMatchCanPlay()) return false;
    let mode = gameData.buildMode;
    if(!mode) return false;
    if(wodIsSiteMode(mode)) return wodHandleSitePlacementClick(worldPos, mode);
    if(mode === 'dock') return wodHandleDockPlacementClick(worldPos);
    if(mode === 'tradelink') return wodHandleTradeLinkClick(worldPos);
    if(mode==='hospital') {
        const hex=getNearestHexToPoint(worldPos.x,worldPos.y),owner=wodLocalPlayerOwner();
        const error=wodHospitalPlacementError(hex,owner);if(error){showNotification(error);return true;}
        if(gameData.mp?.enabled&&!gameData.mp.isHost){if(wodMpSendCmd({kind:'build',mode,hq:hex.q,hr:hex.r}))exitBuildPlacementMode();}
        else if(placeHospitalAtHex(hex,owner))exitBuildPlacementMode();
        return true;
    }
    if(mode === 'fort') {
        tryApplyFortBuildAtWorld(worldPos);
        return true;
    }
    if(mode === 'bridge') {
        tryApplyBridgeBuildAtWorld(worldPos);
        return true;
    }
    // (ships come out of docks: a click on one of your docks, or on a town with a dock of yours beside it)
    if(wodIsDockMode(mode)) {
        const lo = wodLocalPlayerOwner(), town = pickPlayerCityAtWorld(worldPos);
        const dock = wodPickDockAt(worldPos, lo) || town && (wodTownDockFor(town, mode, lo) || wodTownDocks(town, lo)[0]);
        if(dock) tryApplyBuildPlacementAtCity(dock, opts);
        else showNotification(town ? 'This town has no dock of yours beside it. Click one of your docks.' : 'Click one of your docks.');
        return true;
    }
    let city = pickPlayerCityAtWorld(worldPos);
    if(city) tryApplyBuildPlacementAtCity(city, opts);
    return true;
}
function pickPlayerCityAtWorld(worldPos) {
    let lo = wodLocalPlayerOwner();
    let best = null;
    let bestD2 = 400;
    for(let i = 0, cl = gameData.cities.length; i < cl; i++) {
        let city = gameData.cities[i];
        if(city.owner !== lo || !city.id) continue;
        let dx = worldPos.x - city.x, dy = worldPos.y - city.y;
        let d2 = dx * dx + dy * dy;
        if(d2 < bestD2) {
            bestD2 = d2;
            best = city;
        }
    }
    return best;
}
function cityEligibleForBuildPlacementForOwner(city, mode, owner) {
    // Ships are trained at docks (js/trade.js). A town stands for its nearest free dock, so the computer and
    // a click on a town both work.
    if(city && wodIsDockMode(mode)) {
        if(city.isDock) return wodDockEligibleForMode(city, mode, owner);
        return !!(city.id && city.owner === owner && wodTownDockFor(city, mode, owner));
    }
    if(city && city.isDock) return false;
    if(!city || city.owner !== owner || !city.id || !mode || wodCityProductionJob(city)) return false;
    if(isCitySiegeBlockedForProduction(city))return false;
    const reserveType=wodCampaignReserveType(mode);
    if(reserveType) {
        return !!(owner===1 && gameData._campaignRun?.battleLive && wodCampaignReserveUnits(reserveType).length &&
            !isCityEncircledForProduction(city) && findSpawnHex(reserveType, city, owner));
    }
    if(owner===1 && gameData._campaignRun && !gameData._campaignRun.battleLive)return false;
    if(mode === 'factory') {
        if(city.hasFactory) return false;
        return wodPlayerTreasury(owner) >= WOD_PRICE_FACTORY && wodHasLumberFor(owner, 'factory');
    }
    if(mode === 'farm') {
        if(city.hasFarm) return false;
        return wodPlayerTreasury(owner) >= WOD_PRICE_FARM && wodHasLumberFor(owner, 'farm');
    }
    // (the admiralty: any town, coastal or not)
    if(mode === 'harbor') {
        if(city.hasHarbor) return false;
        return wodPlayerTreasury(owner) >= WOD_PRICE_HARBOR && wodHasLumberFor(owner, 'harbor');
    }
    let cost = getUnitCost(mode);
    if(wodPlayerTreasury(owner) < cost.money || wodPlayerMpPool(owner) < cost.manpower) return false;
    if(isCitySiegeBlockedForProduction(city) && (mode === 'light' || mode === 'marine' || mode === 'heavy' || mode === 'ship' || mode === 'transport'))
        return false;
    if(['light','mountaineer','motorized'].includes(mode))return (mode!=='motorized'||city.hasFactory)&&!!findSpawnHex(mode,city,owner);
    // (marines: in a town with an admiralty, js/trade.js)
    if(mode === 'marine')return !!city.hasHarbor&&!!findSpawnHex('marine',city,owner);
    if(mode === 'heavy')
        return !!city.hasFactory && !!findSpawnHex('heavy', city, owner);
    return false;
}
function cityEligibleForBuildPlacement(city, mode) {
    return cityEligibleForBuildPlacementForOwner(city, mode, wodLocalPlayerOwner());
}
/** Human-readable reason a train/build action is blocked (money, MP, city requirements). */
function wodExplainBuildBlockReason(mode, owner, city) {
    if(!mode) return 'That action is not available right now.';
    if(mode==='hospital')return wodPlayerTreasury(owner)<WOD_PRICE_HOSPITAL?'Not enough money for a hospital: needs $'+WOD_PRICE_HOSPITAL+'.':!wodHasLumberFor(owner,'hospital')?wodLumberShortText('hospital',owner):'Hospitals need a free tile of your own land, away from towns, mountains and water.';
    if(wodIsSiteMode(mode)){
        const kind=WOD_SITE_MODE_KIND[mode],def=wodSiteDef(kind),price=wodSiteModePrice(mode);
        if(Math.floor(wodPlayerTreasury(owner))<price)return 'Not enough money for a '+def.building.toLowerCase()+': needs $'+formatFullCount(price)+' (you have $'+formatFullCount(Math.floor(wodPlayerTreasury(owner)))+').';
        if(!wodHasLumberFor(owner,mode))return wodLumberShortText(mode,owner);
        const mine=(gameData.resourceSites||[]).filter(s=>s.kind===kind&&wodSiteTileOwner(s)===owner);
        if(!mine.length)return 'You hold no '+def.deposit.toLowerCase()+'. Take one from the enemy to build a '+def.building.toLowerCase()+'.';
        if(mine.every(s=>wodSiteActive(s)))return 'Every '+def.deposit.toLowerCase()+' you hold already has a '+def.building.toLowerCase()+'.';
        return 'A '+def.building.toLowerCase()+' is already going up on your '+def.deposit.toLowerCase()+'.';
    }
    if(city&&(!city.id||city.owner!==owner))return 'Choose one of your own towns.';
    if(city&&isCitySiegeBlockedForProduction(city))return 'This town is under attack. Building and training pause until the fighting stops.';
    if(city && wodCityProductionJob(city)) return 'This town is busy: ' + wodProductionLabel(wodCityProductionJob(city).mode) + ' · ' + Math.ceil(wodCityProductionJob(city).remaining) + 's remaining.';
    const reserveType=wodCampaignReserveType(mode);
    if(reserveType) {
        if(owner!==1||!gameData._campaignRun?.battleLive) return 'Begin a campaign battle before calling reinforcements.';
        if(!wodCampaignReserveUnits(reserveType).length) return 'No ' + wodProductionLabel(reserveType) + ' reserves remain. Recruit additional troops with the normal unit buttons.';
        return 'Reinforcements need a free friendly town with a safe arrival area (ships need water).';
    }
    if(owner===1&&gameData._campaignRun&&!gameData._campaignRun.battleLive)return 'Begin the battle before recruiting or building.';
    let money = Math.floor(wodPlayerTreasury(owner) || 0);
    let mp = Math.floor(wodPlayerMpPool(owner) || 0);
    if(!city&&mode==='harbor') {
        const towns=gameData.cities.filter(c=>c.id&&c.owner===owner);
        if(money<WOD_PRICE_HARBOR)return 'Not enough money for an admiralty: needs $'+WOD_PRICE_HARBOR+' (you have $'+money+').';
        if(!wodHasLumberFor(owner,mode))return wodLumberShortText(mode,owner);
        if(!towns.length)return 'Capture a town before building an admiralty.';
        const available=towns.filter(c=>!c.hasHarbor);
        if(!available.length)return 'All your towns already have an admiralty.';
        if(available.every(isCitySiegeBlockedForProduction))return 'All eligible towns are under attack. Construction resumes when the siege clears.';
        if(available.filter(c=>!isCitySiegeBlockedForProduction(c)).every(c=>wodCityProductionJob(c)))return 'All eligible towns are busy. Wait for their current orders to finish.';
    }
    if(!city&&['factory','farm'].includes(mode)) {
        const towns=gameData.cities.filter(c=>c.id&&c.owner===owner),field={factory:'hasFactory',farm:'hasFarm',harbor:'hasHarbor'}[mode];
        const price={factory:WOD_PRICE_FACTORY,farm:WOD_PRICE_FARM,harbor:WOD_PRICE_HARBOR}[mode],name=wodProductionLabel(mode).toLowerCase();
        if(money<price)return 'Not enough money for a '+name+': needs $'+price+' (you have $'+money+').';
        if(!wodHasLumberFor(owner,mode))return wodLumberShortText(mode,owner);
        if(!towns.length)return 'Capture a town before building a '+name+'.';
        let available=towns.filter(c=>!c[field]);
        if(!available.length)return 'All your towns already have a '+name+'.';
        if(available.every(isCitySiegeBlockedForProduction))return 'All eligible towns are under attack. Construction resumes when the siege clears.';
        if(available.filter(c=>!isCitySiegeBlockedForProduction(c)).every(c=>wodCityProductionJob(c)))return 'All eligible towns are busy. Wait for their current orders to finish.';
    }
    if(mode === 'factory') {
        if(city && city.hasFactory) return 'This town already has a factory.';
        if(money < WOD_PRICE_FACTORY)
            return 'Not enough money for a factory: needs $' + WOD_PRICE_FACTORY + ' (you have $' + money + ').';
        if(!wodHasLumberFor(owner, 'factory')) return wodLumberShortText('factory', owner);
        return 'No town can build a factory right now.';
    }
    if(mode === 'farm') {
        if(city && city.hasFarm) return 'This town already has a granary.';
        if(money < WOD_PRICE_FARM)
            return 'Not enough money for a granary: needs $' + WOD_PRICE_FARM + ' (you have $' + money + ').';
        if(!wodHasLumberFor(owner, 'farm')) return wodLumberShortText('farm', owner);
        return 'No town can build a granary right now.';
    }
    if(mode === 'harbor') {
        if(city && city.hasHarbor) return 'This town already has an admiralty.';
        if(money < WOD_PRICE_HARBOR)
            return 'Not enough money for an admiralty: needs $' + WOD_PRICE_HARBOR + ' (you have $' + money + ').';
        if(!wodHasLumberFor(owner, 'harbor')) return wodLumberShortText('harbor', owner);
        return 'No town can build an admiralty right now.';
    }
    if(mode === 'fort') return money<WOD_PRICE_FORT
        ? 'Not enough money for a fort: needs $'+WOD_PRICE_FORT+' (you have $'+money+').'
        : !wodHasLumberFor(owner,'fort') ? wodLumberShortText('fort',owner)
        : 'No free land of yours for a fort. Choose ground away from water, mountains and town centers.';
    if(mode === 'bridge') {
        if(money < WOD_PRICE_BRIDGE_PER_CELL)
            return 'Not enough money for a bridge: needs $' + WOD_PRICE_BRIDGE_PER_CELL + ' per water cell crossed (you have $' + money + ').';
        if(!wodHasLumberFor(owner, 'bridge', 1)) return wodLumberShortText('bridge', owner, 1);
        return 'Drag from one bank to the other across clear water, with both bridge ends on land.';
    }
    let cost = getUnitCost(mode);
    let unitName = wodProductionLabel(mode).toLowerCase();
    let shortMoney = money < cost.money;
    let shortMp = mp < cost.manpower;
    if(shortMoney && shortMp) {
        return 'Not enough money or manpower to train ' + unitName
            + ' — needs $' + cost.money + ' and ' + formatPeople(cost.manpower) + ' MP'
            + ' (you have $' + money + ' and ' + formatPeople(mp) + ' MP).';
    }
    if(shortMoney) {
        return 'Not enough money to train ' + unitName
            + ' — needs $' + cost.money + ' (you have $' + money + ').';
    }
    if(shortMp) {
        return 'Not enough manpower to train ' + unitName
            + ' — needs ' + formatPeople(cost.manpower) + ' MP (you have ' + formatPeople(mp) + ' MP).';
    }
    if(city) {
        if(wodIsDockMode(mode)) {
            if(city.isDock) return wodDockBlockReason(city, mode, owner);
            const near=wodTownDocks(city,owner);
            return near.length ? wodDockBlockReason(near[0], mode, owner) : 'Ships are trained at docks. This town has no dock of yours beside it.';
        }
        if(mode === 'marine' && !city.hasHarbor) return 'Marines train in a town with an admiralty. This town has none.';
        if((mode === 'heavy'||mode==='motorized') && !city.hasFactory) return wodProductionLabel(mode)+' requires a factory in this town.';
        if(isCityEncircledForProduction(city)) return 'This town is cut off. Training and shipbuilding stop until it is reconnected.';
        if(isCitySiegeBlockedForProduction(city)) return 'There is fighting in this town. Training and shipbuilding pause until it ends.';
        return wodIsNavalType(mode) ? 'No water nearby to launch a ship from this town.' : 'No clear spawn area near this town.';
    }
    if(wodIsDockMode(mode)) {
        if(!wodOwnerHasAdmiralty(owner)) return 'Build an admiralty in one of your towns first. Ships then train at your docks.';
        const docks = wodOwnerDocks(owner);
        if(!docks.length) return 'Build a dock on your coast first. Ships train there.';
        if(docks.every(d => wodCityProductionJob(d))) return 'All your docks are busy. Wait for their current orders to finish.';
        if(docks.every(d => wodCityProductionJob(d) || wodDockProductionBlocked(d))) return 'All your free docks are under attack or cut off. Training resumes when they are safe.';
        return 'No clear water next to your docks.';
    }
    if(mode === 'marine' && !wodOwnerHasAdmiralty(owner)) return 'Build an admiralty in one of your towns first. Marines train in that town.';
    // Global: resources OK but no city can host this unit type.
    let owned = 0, factoryOk = 0, harborOk = 0, coastOk = 0, clearOk = 0, blocked = 0;
    for(let i = 0, cl = gameData.cities.length; i < cl; i++) {
        let c = gameData.cities[i];
        if(!c || c.owner !== owner || !c.id) continue;
        owned++;
        if(isCitySiegeBlockedForProduction(c)) { blocked++; continue; }
        if((mode === 'heavy'||mode==='motorized') && c.hasFactory) factoryOk++;
        if(wodIsNavalType(mode) && c.hasHarbor) harborOk++;
        if(mode === 'marine' && c.hasHarbor) coastOk++;
        let ut = mode;
        if((!['heavy','motorized'].includes(mode) || c.hasFactory) && (!wodIsNavalType(mode) || c.hasHarbor)
            && (mode !== 'marine' || c.hasHarbor) && findSpawnHex(ut, c, owner))
            clearOk++;
    }
    const eligible=gameData.cities.filter(c=>c.id&&c.owner===owner&&(!['heavy','motorized'].includes(mode)||c.hasFactory)&&(!wodIsNavalType(mode)||c.hasHarbor)&&(mode!=='marine'||c.hasHarbor));
    if(eligible.length&&eligible.every(c=>wodCityProductionJob(c)))return 'All eligible towns are busy. Wait for their current orders to finish.';
    if(!owned) return 'You need a town before you can train ' + unitName + '.';
    if(['heavy','motorized'].includes(mode) && !factoryOk) return wodProductionLabel(mode)+' requires a factory — build one in a town first.';
    if(blocked && !clearOk) return 'All eligible towns are under attack. Training resumes when the fighting stops.';
    if(!clearOk) return 'No clear spawn area near your towns for ' + unitName + '.';
    return 'No towns can train ' + unitName + ' right now.';
}
const WOD_PRODUCTION_SECONDS = { factory: 60, harbor: 60, farm: 60, fort: 60, hospital:60, bridge: 60, mine: 40, lumbercamp: 40, farmstead: 40, light: 15, motorized:23,mountaineer:20,marine: 20, heavy: 25, ship: 30, transport: 18, supply: 22 };
function wodProductionLabel(mode) {
    const reserve=wodCampaignReserveType(mode);if(reserve)return 'Call '+wodProductionLabel(reserve)+' reserves';
    return wodProductionBaseLabel(mode);
}
/** A building's or unit's own name in the period being played (Settings, Controls lists them by it). */
function wodProductionBaseLabel(mode) {
    let f = wodActivePeriodFlavor();
    return ({factory:f.factory, harbor:f.harbor, farm:f.farm || 'Granary', fort:f.fort || 'Fort', hospital:'Hospital', bridge:'Bridge', dock:'Dock', tradelink:'Trade link', mine:'Mine', lumbercamp:'Brickworks', farmstead:'Salt works',
        light:f.light,motorized:wodSpecialistLabel('motorized'),mountaineer:wodSpecialistLabel('mountaineer'),marine:f.marine, heavy:f.heavy, ship:f.ship, transport:wodTransportLabel(), supply:wodSupplyShipLabel()})[mode] || mode;
}
// ---------- repeat training ----------
// A town (or a dock) can keep training one kind of unit (user, 2026-12-10). Pick a unit, switch on "Keep training there"
// on the bar at the top, and click the town: from then on it starts the next one whenever it is free and the money and
// manpower are there, and waits for them when they aren't. Selecting the town (or the dock) shows a Stop button. Kept in
// gameData.repeatTrain as { key, owner, mode } (key 'c:q,r' for a town, 'd:id' for a dock); the host runs it, and it
// ends when the place is lost. A badge with a loop marks the place on the map (js/render.js wodDrawRepeatBadges).
const WOD_REPEAT_TYPES = ['light', 'motorized', 'mountaineer', 'marine', 'heavy', 'ship', 'transport', 'supply'];
let wodRepeatPick = false, wodRepeatQuiet = false;
function wodRepeatKeyOf(place) { return place.isDock ? 'd:' + place.id : 'c:' + place.q + ',' + place.r; }
function wodRepeatPlace(key) {
    if(typeof key !== 'string') return null;
    if(key.startsWith('d:')) return (gameData.docks || []).find(d => 'd:' + d.id === key) || null;
    const m = /^c:(-?\d+),(-?\d+)$/.exec(key);
    return m ? gameData.cities.find(c => c.q === +m[1] && c.r === +m[2]) || null : null;
}
/** The unit `owner` keeps training at `place`, as { key, owner, mode }, or null. */
function wodRepeatAt(place, owner) {
    if(!place || !Array.isArray(gameData.repeatTrain)) return null;
    const key = wodRepeatKeyOf(place);
    return gameData.repeatTrain.find(r => r.key === key && r.owner === owner) || null;
}
/** Why `place` could never train `mode` for `owner` (money, manpower and a busy town aside), or null. */
function wodRepeatFitError(place, mode, owner) {
    if(!place || place.owner !== owner || !place.id) return 'Choose one of your towns on the map.';
    if(!WOD_REPEAT_TYPES.includes(mode)) return 'Only units can be trained again and again.';
    if(wodIsDockMode(mode)) {
        if(!wodOwnerHasAdmiralty(owner)) return 'Ships need an admiralty in one of your towns.';
        if(!place.isDock && !wodTownDocks(place, owner).length) return 'This town has no dock of yours beside it. Click one of your docks.';
        return null;
    }
    if(place.isDock) return 'Docks train only ships.';
    if(mode === 'marine' && !place.hasHarbor) return 'Marines train only in a town with an admiralty.';
    if((mode === 'heavy' || mode === 'motorized') && !place.hasFactory) return 'This town needs a factory to train ' + wodProductionLabel(mode) + '.';
    return null;
}
/** Sets (a mode) or ends (null) the repeat training at a place. */
function wodSetRepeatTraining(place, mode, owner) {
    const key = wodRepeatKeyOf(place);
    if(!Array.isArray(gameData.repeatTrain)) gameData.repeatTrain = [];
    gameData.repeatTrain = gameData.repeatTrain.filter(r => r.key !== key);
    if(mode) gameData.repeatTrain.push({ key, owner, mode });
}
/** The click on a town (or dock) with "Keep training there" on. */
function wodPickRepeatTraining(place, mode, owner) {
    const error = wodRepeatFitError(place, mode, owner);
    if(error) { showNotification(error); return true; }
    if(gameData.mp && gameData.mp.enabled && !gameData.mp.isHost) {
        if(!wodMpSendCmd({ kind: 'repeat', mode, cq: place.q, cr: place.r })) return true;
        wodSetRepeatTraining(place, mode, owner);
    } else {
        wodSetRepeatTraining(place, mode, owner);
        if(cityEligibleForBuildPlacementForOwner(place, mode, owner)) wodApplyBuildAtCityForOwner(place, mode, owner);
    }
    exitBuildPlacementMode();
    showNotification((place.name || 'This town') + ' keeps training ' + wodProductionLabel(mode) + ' whenever it can. Select it to stop.', 'success', { at: place, quick: true });
    return true;
}
/** The Stop button on a town's card or a dock's card. */
function wodStopRepeatTraining(place) {
    if(!place) return;
    const lo = wodLocalPlayerOwner();
    if(gameData.mp && gameData.mp.enabled && !gameData.mp.isHost) wodMpSendCmd({ kind: 'repeat', mode: null, cq: place.q, cr: place.r });
    wodSetRepeatTraining(place, null, lo);
    showNotification((place.name || 'This town') + ' stopped training.', 'info', { at: place, quick: true });
}
/** The host: each repeat starts its next unit when its place is free and the money and manpower are there. */
function wodStepRepeatTraining() {
    const list = gameData.repeatTrain || [], line = gameData.trainQueue;
    if(!list.length && !(line && line.length) || gameData.mp && gameData.mp.enabled && !gameData.mp.isHost) return;
    const now = gameData._aiEconomyClock || 0;
    if(now - (gameData._repeatAt || 0) < 0.25 && now >= (gameData._repeatAt || 0)) return;
    gameData._repeatAt = now;
    // (orders waiting in a line go first: a town keeps training once its line is empty)
    wodStepTrainQueue();
    for(const r of list.slice()) {
        const place = wodRepeatPlace(r.key);
        if(!place || place.owner !== r.owner) { gameData.repeatTrain = gameData.repeatTrain.filter(x => x !== r); continue; }
        if(wodTrainQueueAt(place, r.owner).length) continue;
        if(!cityEligibleForBuildPlacementForOwner(place, r.mode, r.owner)) continue;
        // (quietly: a "queued" note each time the town starts the next one would never stop)
        wodRepeatQuiet = true;
        try { wodApplyBuildAtCityForOwner(place, r.mode, r.owner); } finally { wodRepeatQuiet = false; }
    }
}
// ---------- training queue ----------
// A town (or a dock) trains one unit at a time, and more orders can wait their turn (user, 2026-12-15). Pick a unit and
// click a town that is training: the order joins its line, up to WOD_TRAIN_QUEUE_MAX waiting. Hold Shift while clicking
// to keep placing orders. As with repeat training an order is paid for when it starts, so a line waits for the money
// and manpower when they run short. Kept in gameData.trainQueue as { key, owner, mode } in order (keys as for repeat
// training); the host starts them, before repeat training, and a line ends when its place is lost. The town's card (and
// the dock's) lists the line with a cancel button on each order, and a number beside the town's clock on the map shows
// how many wait (since 2026-12-15 a strip over the town shows them: js/render.js wodDrawProductionStrips).
// Since the same day a town's own buildings (factory, granary, admiralty) join the same line, since they take the town's
// one job too, and Shift held on a unit card orders 5 at the next town clicked (as many as you can afford).
const WOD_TRAIN_QUEUE_MAX = 5;
const WOD_QUEUE_BUILDINGS = ['factory', 'farm', 'harbor'];
const WOD_QUEUE_BUILDING_FLAG = { factory: 'hasFactory', farm: 'hasFarm', harbor: 'hasHarbor' };
const WOD_TRAIN_BATCH = 5;
let wodTrainQueued = 0; // (orders this player has added: the tutorial's queue step counts them)
let wodPickBatch = 0;   // (Shift was held on the unit card: the next town clicked gets this many orders)
/** Units, and the buildings that take a town's job, can wait in a line. */
function wodIsQueueMode(mode) { return WOD_REPEAT_TYPES.includes(mode) || WOD_QUEUE_BUILDINGS.includes(mode); }
// ---------- orders that wait for the money ----------
// A player may order a unit or a building before the money is there (user, 2026-12-15). A town that is free but can't pay
// for the order takes it into its line, where it waits like any other order (the strip over the town shows a pause sign);
// a building out on the map goes up as a ghost and waits (wodPayOrPlan below). The computer always pays first, so only
// the local player's own orders, and a guest's orders while the host applies them (wodPlanGuest), may wait.
let wodPlanGuest = 0;
function wodOwnerPlans(owner) {
    if(!(owner > 0) || gameState !== 'PLAYING' || gameData.menuAttractMode || gameData._spectator) return false;
    // (a side the computer plays, such as a seat whose player left, or side 1 in a test run, pays first like the computer)
    if(typeof wodMpIsHumanOwner === 'function' && !wodMpIsHumanOwner(owner)) return false;
    return owner === wodPlanGuest || owner === wodLocalPlayerOwner();
}
/** The money, manpower and bricks a unit or a town building costs. */
function wodOrderCost(mode) {
    if(WOD_QUEUE_BUILDINGS.includes(mode)) return { money: { factory: WOD_PRICE_FACTORY, farm: WOD_PRICE_FARM, harbor: WOD_PRICE_HARBOR }[mode], manpower: 0, bricks: wodBuildLumberCost(mode) };
    const c = getUnitCost(mode);
    return { money: c.money, manpower: c.manpower, bricks: 0 };
}
function wodCanPayOrder(mode, owner) {
    const c = wodOrderCost(mode);
    return wodPlayerTreasury(owner) >= c.money && wodPlayerMpPool(owner) >= c.manpower && wodPlayerLumber(owner) >= c.bricks;
}
/** What an order that can't be paid for yet waits for. */
function wodOrderWaitText(mode) {
    const c = wodOrderCost(mode);
    if(c.bricks > 0) return 'Starts when you have $' + formatFullCount(c.money) + ' and ' + formatFullCount(c.bricks) + ' bricks';
    return 'Starts when you have $' + formatFullCount(c.money) + ' and ' + formatFullCount(c.manpower) + ' manpower';
}
/** True when a free town (or dock) could take a `mode` order but for the money, manpower or bricks: it waits in the line. */
function wodOrderWaitsForPay(place, mode, owner) {
    if(!place || !wodIsQueueMode(mode) || wodCampaignReserveType(mode) || !wodOwnerPlans(owner)) return false;
    if(owner === 1 && gameData._campaignRun && !gameData._campaignRun.battleLive) return false;
    if(wodQueueFitError(place, mode, owner)) return false;
    if(!place.isDock && isCitySiegeBlockedForProduction(place)) return false;
    return !wodCanPayOrder(mode, owner);
}
/** True when `mode` is coming at `place`: being built or trained there now, or waiting in its line. */
function wodQueuePending(place, mode, owner) {
    const job = wodCityProductionJob(place);
    return !!job && job.mode === mode || wodTrainQueueAt(place, owner).some(o => o.mode === mode);
}
/** Why `place` could never take a `mode` order for `owner` (money, manpower, bricks and a busy town aside), or null. */
function wodQueueFitError(place, mode, owner) {
    if(WOD_QUEUE_BUILDINGS.includes(mode)) {
        if(!place || place.owner !== owner || !place.id || place.isDock) return 'Choose one of your towns on the map.';
        return place[WOD_QUEUE_BUILDING_FLAG[mode]] ? 'This town already has this building.' : null;
    }
    const fit = wodRepeatFitError(place, mode, owner);
    // (armor and marines may wait for the factory or the admiralty that is being built there, or is ahead of them in line)
    if(fit && place && !place.isDock && place.owner === owner && (
        (mode === 'heavy' || mode === 'motorized') && !place.hasFactory && wodQueuePending(place, 'factory', owner) ||
        mode === 'marine' && !place.hasHarbor && wodQueuePending(place, 'harbor', owner))) return null;
    return fit;
}
/** True when a click on `place` with `mode` picked would start it or add it to a line: the yellow circles. */
function wodPlaceTakesOrder(place, mode, owner) {
    if(cityEligibleForBuildPlacementForOwner(place, mode, owner)) return true;
    if(!wodIsQueueMode(mode)) return false;
    if(wodIsDockMode(mode) && !place.isDock) return wodTownDocks(place, owner).some(d => wodPlaceTakesOrder(d, mode, owner));
    return wodTrainShouldQueue(place, owner, mode) && !wodTrainQueueError(place, mode, owner);
}
/** The orders waiting at a place for its owner, the next to start first. */
function wodTrainQueueAt(place, owner) {
    if(!place || !Array.isArray(gameData.trainQueue) || !gameData.trainQueue.length) return [];
    const key = wodRepeatKeyOf(place);
    return gameData.trainQueue.filter(o => o.key === key && o.owner === owner);
}
/** True when a new order for `place` should join its line: it is training, or orders already wait there, or (given the
 *  order's mode) it is free but the order can't be paid for yet. */
function wodTrainShouldQueue(place, owner, mode) {
    if(!place) return false;
    if(wodCityProductionJob(place) || wodTrainQueueAt(place, owner).length > 0) return true;
    return !!mode && wodOrderWaitsForPay(place, mode, owner);
}
/** Why `owner` cannot add a `mode` order to the line at `place`, or null. */
function wodTrainQueueError(place, mode, owner) {
    const fit = wodQueueFitError(place, mode, owner);
    if(fit) return fit;
    if(WOD_QUEUE_BUILDINGS.includes(mode) && wodQueuePending(place, mode, owner)) return 'This building is already on its way here.';
    if(wodTrainQueueAt(place, owner).length >= WOD_TRAIN_QUEUE_MAX) return 'The line is full: ' + WOD_TRAIN_QUEUE_MAX + ' orders are waiting there.';
    return null;
}
/** Adds an order to the end of a place's line. */
function wodAddTrainOrder(place, mode, owner) {
    if(wodTrainQueueError(place, mode, owner)) return false;
    if(!Array.isArray(gameData.trainQueue)) gameData.trainQueue = [];
    gameData.trainQueue.push({ key: wodRepeatKeyOf(place), owner, mode });
    return true;
}
/** Cancels the i-th order waiting at a place (nothing was paid for it yet). */
function wodCancelTrainOrder(place, i, owner) {
    const o = wodTrainQueueAt(place, owner)[i];
    if(!o) return false;
    gameData.trainQueue = gameData.trainQueue.filter(x => x !== o);
    return true;
}
/** A click on a town or dock that is busy: the order joins its line. */
function wodPickQueueTraining(place, mode, owner) {
    const error = wodTrainQueueError(place, mode, owner);
    if(error) { showNotification(error, 'warning', { at: place, quick: true }); return false; }
    if(gameData.mp && gameData.mp.enabled && !gameData.mp.isHost && !wodMpSendCmd({ kind: 'queue', mode, cq: place.q, cr: place.r })) return false;
    wodAddTrainOrder(place, mode, owner);
    wodTrainQueued++;
    wodAddOrderPop(place, mode, 1);
    return true;
}
/** How many `mode` orders `owner` can pay for now. */
function wodTrainAffordable(mode, owner) {
    const cost = getUnitCost(mode);
    return Math.max(0, Math.floor(Math.min(cost.money > 0 ? wodPlayerTreasury(owner) / cost.money : Infinity, cost.manpower > 0 ? wodPlayerMpPool(owner) / cost.manpower : Infinity)));
}
/** A click on a town after Shift was held on a unit card: up to `want` orders there, as many as you can afford and the
 *  line has room for. A free town starts the first one at once. */
function wodPickBatchTraining(place, mode, owner, want) {
    const fit = wodQueueFitError(place, mode, owner);
    if(fit) { showNotification(fit, 'warning', { at: place, quick: true }); return false; }
    const busy = wodTrainShouldQueue(place, owner, mode);
    if(!busy && !cityEligibleForBuildPlacementForOwner(place, mode, owner)) { showNotification(wodExplainBuildBlockReason(mode, owner, place), 'warning', { at: place, quick: true }); return false; }
    const afford = wodTrainAffordable(mode, owner), room = WOD_TRAIN_QUEUE_MAX - wodTrainQueueAt(place, owner).length + (busy ? 0 : 1);
    // (none paid for: one order still waits for the money, as a plain click would)
    const n = Math.min(want, busy ? Math.max(1, afford) : afford, room);
    if(n <= 0) { showNotification(afford <= 0 ? wodExplainBuildBlockReason(mode, owner, place) : 'The line is full: ' + WOD_TRAIN_QUEUE_MAX + ' orders are waiting there.', 'warning', { at: place, quick: true }); return false; }
    const guest = gameData.mp && gameData.mp.enabled && !gameData.mp.isHost;
    let first = 0;
    if(!busy) {
        // (quietly: the note below covers all of them)
        let started;
        wodRepeatQuiet = true;
        try { started = guest ? wodMpSendCmd({ kind: 'build', mode, cq: place.q, cr: place.r }) : wodApplyBuildAtCityForOwner(place, mode, owner); } finally { wodRepeatQuiet = false; }
        if(!started) {
            showNotification(wodExplainBuildBlockReason(mode, owner, place), 'warning', { at: place, quick: true });
            return false;
        }
        first = 1;
    }
    for(let i = first; i < n; i++) {
        if(guest && !wodMpSendCmd({ kind: 'queue', mode, cq: place.q, cr: place.r })) break;
        // (a guest's town shows its first order only with the next snapshot, so its line is kept apart until then)
        if(!Array.isArray(gameData.trainQueue)) gameData.trainQueue = [];
        gameData.trainQueue.push({ key: wodRepeatKeyOf(place), owner, mode });
    }
    wodTrainQueued += n;
    wodAddOrderPop(place, mode, n, afford <= 0 ? 'Waits for the money' : n === want ? '' : n === afford ? 'As many as you can afford' : 'As many as the line has room for');
    return true;
}
/** The cancel button on an order in a town's or dock's line. */
function wodUnqueueTraining(place, i) {
    const lo = wodLocalPlayerOwner();
    if(gameData.mp && gameData.mp.enabled && !gameData.mp.isHost) wodMpSendCmd({ kind: 'unqueue', cq: place.q, cr: place.r, i });
    wodCancelTrainOrder(place, i, lo);
}
/** The host: each line starts its first order once its place is free and the money and manpower are there. */
function wodStepTrainQueue() {
    const line = gameData.trainQueue;
    if(!line || !line.length) return;
    const seen = new Set();
    for(const o of line.slice()) {
        const k = o.key + '|' + o.owner;
        if(seen.has(k)) continue;   // (only the first order of each line can start)
        seen.add(k);
        const place = wodRepeatPlace(o.key);
        if(!place || place.owner !== o.owner) { gameData.trainQueue = gameData.trainQueue.filter(x => x.key !== o.key || x.owner !== o.owner); continue; }
        // (an order that can no longer be trained there, such as ships once the admiralty is lost, is dropped and the next
        // one may start)
        if(wodQueueFitError(place, o.mode, o.owner)) { gameData.trainQueue = gameData.trainQueue.filter(x => x !== o); seen.delete(k); continue; }
        if(!cityEligibleForBuildPlacementForOwner(place, o.mode, o.owner)) continue;
        let ok = false;
        wodRepeatQuiet = true;
        try { ok = wodApplyBuildAtCityForOwner(place, o.mode, o.owner); } finally { wodRepeatQuiet = false; }
        if(ok) gameData.trainQueue = gameData.trainQueue.filter(x => x !== o);
    }
}
/** Why the first order of a free place's line has not started (no numbers: the card is not redrawn as money comes in). */
function wodTrainQueueWaitText(place, mode, owner) {
    if(WOD_QUEUE_BUILDINGS.includes(mode)) {
        const price = { factory: WOD_PRICE_FACTORY, farm: WOD_PRICE_FARM, harbor: WOD_PRICE_HARBOR }[mode];
        const money = wodPlayerTreasury(owner) < price, bricks = !wodHasLumberFor(owner, mode);
        if(money && bricks) return 'Waiting for money and bricks.';
        if(money) return 'Waiting for money.';
        if(bricks) return 'Waiting for bricks.';
        return wodExplainBuildBlockReason(mode, owner, place);
    }
    const cost = getUnitCost(mode), money = wodPlayerTreasury(owner) < cost.money, mp = wodPlayerMpPool(owner) < cost.manpower;
    if(money && mp) return 'Waiting for money and manpower.';
    if(money) return 'Waiting for money.';
    if(mp) return 'Waiting for manpower.';
    return place.isDock ? wodDockBlockReason(place, mode, owner) : wodExplainBuildBlockReason(mode, owner, place);
}
/** A town's or dock's line on its card: each order with a button that cancels it, and why the line waits. */
function wodTrainQueueHtml(place, owner) {
    const list = wodTrainQueueAt(place, owner);
    if(!list.length) return '';
    let html = '<div class="info-queue"><span class="info-queue-head">Next in line</span><span class="info-queue-list">';
    list.forEach((o, i) => {
        html += '<button type="button" class="info-queue-chip" data-queue-cancel="' + i + '" title="Cancel this order">' + wodEscapeHtmlLite(wodProductionLabel(o.mode)) +
            '<span class="info-queue-x" aria-hidden="true">×</span></button>';
    });
    html += '</span>';
    if(!wodCityProductionJob(place) && !cityEligibleForBuildPlacementForOwner(place, list[0].mode, owner))
        html += '<span class="info-queue-wait">' + wodEscapeHtmlLite(wodTrainQueueWaitText(place, list[0].mode, owner)) + '</span>';
    return html + '</div>';
}
/** The bar at the top while you pick where a unit is trained, with the "Keep training there" switch. */
function wodSyncTrainPickBar() {
    let bar = document.getElementById('wodTrainPick');
    const mode = gameData.buildMode;
    if(gameState !== 'PLAYING' || gameData._spectator || !WOD_REPEAT_TYPES.includes(mode)) { if(bar && !bar.hidden) bar.hidden = true; return; }
    if(!bar) {
        bar = document.createElement('div');
        bar.id = 'wodTrainPick'; bar.className = 'wod-train-pick'; bar.hidden = true;
        bar.innerHTML = '<span class="wod-train-pick-text"></span><label class="wod-train-pick-switch" title="The town starts another one whenever it is free and you can afford it">' +
            '<input type="checkbox"><span class="wod-switch" aria-hidden="true"></span><span>Keep training there</span></label>' +
            '<span class="wod-train-pick-count" role="group" title="How many orders a click on a town places"><button type="button" data-pick-n="1">×1</button>' +
            '<button type="button" data-pick-n="' + WOD_TRAIN_BATCH + '">×' + WOD_TRAIN_BATCH + '</button></span>' +
            '<span class="wod-train-pick-hint">Hold Shift to place more orders.</span>';
        bar.querySelector('input').addEventListener('change', e => { wodRepeatPick = e.target.checked; e.target.blur(); });
        for(const b of bar.querySelectorAll('[data-pick-n]')) b.addEventListener('click', e => { const n = +b.dataset.pickN; wodPickBatch = n > 1 ? n : 0; b.blur(); wodSyncTrainPickBar(); e.stopPropagation(); });
        document.body.appendChild(bar);
    }
    const unit = wodProductionLabel(mode);
    let text;
    if(wodPickBatch > 1) text = wodIsDockMode(mode) ? 'Click one of your docks, or a town with a dock, to order ' + unit + ' × ' + wodPickBatch + '.' : mode === 'marine' ? 'Click a town with an admiralty to order ' + unit + ' × ' + wodPickBatch + '.' : 'Click one of your towns to order ' + unit + ' × ' + wodPickBatch + '.';
    else text = wodIsDockMode(mode) ? 'Click one of your docks, or a town with a dock, to train ' + unit + '.' : mode === 'marine' ? 'Click a town with an admiralty to train ' + unit + '.' : 'Click one of your towns to train ' + unit + '.';
    const label = bar.querySelector('.wod-train-pick-text');
    if(label._wodText !== text) { label._wodText = text; label.textContent = text; }
    const box = bar.querySelector('input');
    if(box.checked !== wodRepeatPick) box.checked = wodRepeatPick;
    for(const b of bar.querySelectorAll('[data-pick-n]')) {
        const on = String(+b.dataset.pickN === (wodPickBatch > 1 ? wodPickBatch : 1));
        if(b.getAttribute('aria-pressed') !== on) b.setAttribute('aria-pressed', on);
    }
    const count = bar.querySelector('.wod-train-pick-count');
    if(count && count.classList.contains('is-off') !== wodRepeatPick) count.classList.toggle('is-off', wodRepeatPick);
    if(bar.hidden) { bar.hidden = false; wodPlaceTrainPickBar(bar); }
    else wodKeepTrainPickBarClear(bar);
}
// ---------- seeing the lines without stopping (2026-12-15) ----------
// Orders no longer bring up a message at the top: a short note rises from the town instead ("+1 Infantry"), and a
// strip over each busy town shows what it makes and what waits (js/render.js wodDrawProductionStrips). Each card
// counts the orders of its kind, with a bar for the one closest to done, and a right-click on it cancels the last one
// of its kind still waiting. While you choose a town, the town under the pointer says what a click there would do.
let wodPickPointer = null;  // (where the pointer is over the map, for that label: js/main.js keeps it)
const WOD_ORDER_POP_COLOR = '#f7d154', WOD_ORDER_POP_CANCEL = '#c8d3dc', WOD_ORDER_POP_NOTE = '#ffb36b';
/** The note that rises from a town when an order is placed there (n > 0) or cancelled (n < 0). `note` is a second,
 *  smaller line, such as why fewer orders were placed than asked for. */
function wodAddOrderPop(place, mode, n, note) {
    if(!place || !Number.isFinite(place.x) || typeof wodAddTextPop !== 'function') return;
    const unit = wodT(mode === 'transport' ? wodTransportLabel() : wodProductionLabel(mode));
    wodAddTextPop(place, (n < 0 ? '−' + -n : '+' + n) + ' ' + unit, n < 0 ? WOD_ORDER_POP_CANCEL : WOD_ORDER_POP_COLOR, note ? wodT(note) : '');
}
/** The town (or dock) a click at `world` would place a `mode` order at, as the click itself finds it. */
function wodPickPlaceAt(world, mode) {
    const lo = wodLocalPlayerOwner(), town = pickPlayerCityAtWorld(world);
    if(wodIsDockMode(mode)) return wodPickDockAt(world, lo) || town && (wodTownDockFor(town, mode, lo) || wodTownDocks(town, lo)[0]) || null;
    return town;
}
/** How long until a new order at `place` would start, in seconds, or null when the line waits for money. */
function wodQueueWaitSeconds(place, owner) {
    const job = wodCityProductionJob(place);
    if(!job) return null;
    let t = Math.max(0, job.remaining || 0);
    for(const o of wodTrainQueueAt(place, owner)) t += WOD_PRODUCTION_SECONDS[o.mode] || 0;
    return Math.max(5, Math.ceil(t / 5) * 5);
}
/** What a click on `place` would do with `mode` picked: { text, note, tone } for the label over the town under the
 *  pointer. tone is 'go' (starts now), 'wait' (joins the line) or 'no' (nothing happens, and why). */
function wodPickPreview(place, mode, owner) {
    if(!place || place.owner !== owner || !mode) return null;
    const unit = WOD_REPEAT_TYPES.includes(mode);
    if(wodRepeatPick && unit) return { text: 'Keeps training here', note: '', tone: 'go' };
    const busy = wodIsQueueMode(mode) && wodTrainShouldQueue(place, owner, mode);
    let error = busy ? wodTrainQueueError(place, mode, owner) : null;
    if(!busy && !cityEligibleForBuildPlacementForOwner(place, mode, owner)) error = (wodIsQueueMode(mode) && wodQueueFitError(place, mode, owner)) || (place.isDock ? wodDockBlockReason(place, mode, owner) : wodExplainBuildBlockReason(mode, owner, place));
    if(error) return { text: error, note: '', tone: 'no' };
    let note = '';
    const want = wodPickBatch > 1 && unit ? wodPickBatch : 1;
    if(want > 1) {
        const afford = wodTrainAffordable(mode, owner), room = WOD_TRAIN_QUEUE_MAX - wodTrainQueueAt(place, owner).length + (busy ? 0 : 1);
        const n = Math.min(want, busy ? Math.max(1, afford) : afford, room);
        if(n <= 0) return { text: afford <= 0 ? wodExplainBuildBlockReason(mode, owner, place) : 'The line is full: ' + WOD_TRAIN_QUEUE_MAX + ' orders are waiting there.', note: '', tone: 'no' };
        note = afford <= 0 ? '' : n === want ? n + ' orders' : n === afford ? n + ' orders, as many as you can afford' : n + ' orders, as many as the line has room for';
    }
    if(!busy) return { text: 'Starts now', note, tone: 'go' };
    const ahead = (wodCityProductionJob(place) ? 1 : 0) + wodTrainQueueAt(place, owner).length, secs = wodQueueWaitSeconds(place, owner);
    if(!ahead) return { text: wodOrderWaitText(mode), note, tone: 'wait' };
    let text;
    if(ahead === 1) text = secs ? 'Waits behind one order, about ' + secs + ' s' : 'Waits behind one order';
    else text = secs ? 'Waits behind ' + ahead + ' orders, about ' + secs + ' s' : 'Waits behind ' + ahead + ' orders';
    return { text, note, tone: 'wait' };
}
/** Cancels the last `mode` order of ours still waiting in any line (the right-click on its card). */
function wodCancelNewestOrder(mode) {
    const lo = wodLocalPlayerOwner(), line = gameData.trainQueue || [];
    for(let i = line.length - 1; i >= 0; i--) {
        const o = line[i];
        if(!o || o.owner !== lo || o.mode !== mode) continue;
        const place = wodRepeatPlace(o.key);
        if(!place) continue;
        const at = wodTrainQueueAt(place, lo).indexOf(o);
        if(at < 0) continue;
        wodUnqueueTraining(place, at);
        wodAddOrderPop(place, mode, -1);
        wodSyncProductionCardCounts();
        if(typeof wodRefreshDockCard === 'function') wodRefreshDockCard();
        wodRefreshCommandHud(true);
        return true;
    }
    const plan = wodUnpaidPlans(lo).filter(j => j.mode === mode).pop();
    return !!plan && wodCancelPlan(plan);
}
/** The number on each card: how many of its kind are being made or wait in a line, with a bar along the bottom for the
 *  one closest to done. Buildings out on the map (forts, bridges, docks...) count too. */
function wodSyncProductionCardCounts() {
    if(gameState !== 'PLAYING' || !UI.inGameUI) return;
    const open = document.querySelector('#wodPcProdRoot:not(.wod-pc-collapsed)') || /^(build|units)$/.test(UI.inGameUI.getAttribute('data-mtab') || '');
    if(!open) return;
    const lo = wodLocalPlayerOwner(), kinds = new Map();
    const kind = m => { let k = kinds.get(m); if(!k) { k = { making: 0, waiting: 0, done: 0 }; kinds.set(m, k); } return k; };
    for(const j of gameData.constructionJobs || []) if(j && j.owner === lo && j.total > 0 && j.unpaid) kind(j.mode).waiting++;
    for(const j of gameData.constructionJobs || []) if(j && j.owner === lo && j.total > 0 && !j.unpaid) { const k = kind(j.mode); k.making++; k.done = Math.max(k.done, 1 - j.remaining / j.total); }
    for(const o of gameData.trainQueue || []) if(o && o.owner === lo) kind(o.mode).waiting++;
    for(const btn of document.querySelectorAll('.wod-prod-grid .build-btn[data-production-mode]')) {
        const k = kinds.get(btn.dataset.productionMode), n = k ? k.making + k.waiting : 0;
        let badge = btn.querySelector(':scope > .production-count'), bar = btn.querySelector(':scope > .production-progress');
        if(!n) {
            if(badge) badge.remove();
            if(bar) bar.remove();
            if(btn.classList.contains('is-making')) btn.classList.remove('is-making');
            continue;
        }
        if(!badge) { badge = document.createElement('span'); badge.className = 'production-count'; btn.appendChild(badge); }
        if(!bar) { bar = document.createElement('span'); bar.className = 'production-progress'; bar.setAttribute('aria-hidden', 'true'); bar.appendChild(document.createElement('i')); btn.appendChild(bar); }
        if(badge.textContent !== String(n)) badge.textContent = String(n);
        // (a building out on the map waits for its money, not in a town's line)
        let tip;
        const field = !wodIsQueueMode(btn.dataset.productionMode);
        if(!k.waiting) tip = k.making + ' being made.';
        else if(!k.making) tip = field ? k.waiting + ' waiting for money. Right-click the card to cancel the last one waiting.' : k.waiting + ' waiting in line. Right-click the card to cancel the last one waiting.';
        else tip = field ? k.making + ' being made and ' + k.waiting + ' waiting for money. Right-click the card to cancel the last one waiting.' :
            k.making + ' being made and ' + k.waiting + ' waiting in line. Right-click the card to cancel the last one waiting.';
        if(badge._wodTip !== tip) { badge._wodTip = tip; badge.title = tip; }
        const fill = k.making ? Math.max(.02, Math.min(1, k.done)) : 0;
        if(bar._wodFill !== fill) { bar._wodFill = fill; bar.firstChild.style.transform = 'scaleX(' + fill.toFixed(3) + ')'; }
        bar.classList.toggle('is-waiting', !k.making);
        if(!btn.classList.contains('is-making')) btn.classList.add('is-making');
    }
}
setInterval(() => { try { wodSyncProductionCardCounts(); } catch(e) { /* tried again next time */ } }, 250);
if(typeof document !== 'undefined') document.addEventListener('contextmenu', e => {
    const btn = e.target && e.target.closest ? e.target.closest('.wod-prod-grid .build-btn[data-production-mode]') : null;
    if(!btn || gameState !== 'PLAYING') return;
    e.preventDefault();
    wodCancelNewestOrder(btn.dataset.productionMode);
});
function wodCityProductionJob(city) {
    return (gameData.constructionJobs || []).find(j => j.cq === city.q && j.cr === city.r);
}
// ---------- buildings that wait for the money ----------
// A fort, hospital, bridge, dock, mine, brickworks or salt works that a player places without the money for it goes up as
// a ghost and waits (user, 2026-12-15): its job keeps unpaid set, with its price and bricks, and does not count down. The
// host pays for waiting buildings in the order they were placed, each as soon as its money and bricks are there; one
// placed while others wait goes behind them even when it could be paid. Pointing at a ghost says what it waits for, and
// a click on it cancels it (js/main.js); right-clicking its card cancels the newest one. The computer always pays first.
const WOD_PLAN_MAX = 10;
const WOD_PLAN_FULL_TEXT = 'Ten buildings are already waiting for money. Cancel one, or wait until one starts.';
function wodUnpaidPlans(owner) { return (gameData.constructionJobs || []).filter(j => j && j.unpaid && j.owner === owner); }
/** Pays for a building `owner` has just placed, or leaves it waiting for the money: the fields for its job (none when
 *  paid), or null when too many already wait. */
function wodPayOrPlan(owner, money, bricks) {
    const plans = wodOwnerPlans(owner) ? wodUnpaidPlans(owner) : null;
    if(!plans || !plans.length && wodPlayerTreasury(owner) >= money && wodPlayerLumber(owner) >= bricks) {
        wodDeductPlayerMoney(owner, money);
        wodDeductPlayerLumber(owner, bricks);
        return {};
    }
    if(plans.length >= WOD_PLAN_MAX) return null;
    return { unpaid: true, price: money, bricks };
}
/** The host: waiting buildings start in the order they were placed, as soon as each one's money and bricks are there. */
function wodStepBuildPlans() {
    const jobs = gameData.constructionJobs;
    if(!jobs || !jobs.length) return;
    let blocked = null;
    for(const j of jobs) {
        if(!j || !j.unpaid || blocked && blocked.has(j.owner)) continue;
        const money = j.price || 0, bricks = j.bricks || 0;
        if(wodPlayerTreasury(j.owner) < money || wodPlayerLumber(j.owner) < bricks || j.owner === 1 && gameData._campaignRun && !gameData._campaignRun.battleLive) {
            (blocked || (blocked = new Set())).add(j.owner);
            continue;
        }
        wodDeductPlayerMoney(j.owner, money);
        wodDeductPlayerLumber(j.owner, bricks);
        delete j.unpaid;
    }
}
/** What a waiting building waits for. */
function wodPlanWaitText(j) {
    return 'Starts when you have $' + formatFullCount(j.price || 0) + ' and ' + formatFullCount(j.bricks || 0) + ' bricks';
}
/** The waiting building of `owner` under a point on the map: its ghost or the pause sign beside it (only the pause
 *  sign with `signOnly`, for a click: a click on the ghost itself still orders troops there). */
function wodPlanAt(world, owner, signOnly) {
    if(!world) return null;
    const z = Math.max(0.05, gameData.camera.zoom || 1), hr = gameData.hexRadius || 20;
    let best = null, bd = Infinity;
    for(const j of wodUnpaidPlans(owner)) {
        const ds = Math.hypot(world.x - (j.x + 38 / z), world.y - (j.y - 22 / z)), dg = Math.hypot(world.x - j.x, world.y - j.y);
        if(ds < 15 / z && ds < bd) { bd = ds; best = j; }
        if(!signOnly && dg < hr * 0.7 && dg < bd) { bd = dg; best = j; }
    }
    return best;
}
/** Cancels one of the local player's waiting buildings (nothing was paid for it). */
function wodCancelPlan(j) {
    const lo = wodLocalPlayerOwner(), jobs = gameData.constructionJobs || [];
    if(!j || !j.unpaid || j.owner !== lo) return false;
    if(gameData.mp && gameData.mp.enabled && !gameData.mp.isHost && !wodMpSendCmd({ kind: 'unplan', mode: j.mode, x: j.x, y: j.y })) return false;
    const i = jobs.indexOf(j);
    if(i >= 0) jobs.splice(i, 1);
    wodAddOrderPop(j, j.mode, -1);
    wodSyncProductionCardCounts();
    wodRefreshCommandHud(true);
    return true;
}
/** The host: a guest cancels one of its waiting buildings. */
function wodHostCancelPlan(owner, mode, x, y) {
    const jobs = gameData.constructionJobs || [];
    const i = jobs.findIndex(j => j && j.unpaid && j.owner === owner && j.mode === mode && Math.abs(j.x - x) < 1 && Math.abs(j.y - y) < 1);
    if(i >= 0) jobs.splice(i, 1);
}
function wodQueueProduction(mode, owner, location) {
    if(!gameData.constructionJobs) gameData.constructionJobs = [];
    let total = WOD_PRODUCTION_SECONDS[mode];
    if(!total) return false;
    gameData.constructionJobs.push(Object.assign({ mode, owner, remaining: total, total }, location));
    if(owner === wodLocalPlayerOwner() && !wodRepeatQuiet && wodIsQueueMode(mode) && !location.rosterId)
        wodAddOrderPop(gameData.cities.find(c => c.q === location.cq && c.r === location.cr) || (gameData.docks || []).find(d => d.q === location.cq && d.r === location.cr) || location, mode, 1);
    else if(owner === wodLocalPlayerOwner() && !wodRepeatQuiet && location.unpaid) wodAddOrderPop(location, mode, 1, wodPlanWaitText(location));
    else if(owner === wodLocalPlayerOwner() && !wodRepeatQuiet) showNotification(wodProductionLabel(mode) + (location.rosterId ? ' reinforcements called · ' : ' queued · ') + (mode === 'bridge' && location.cost ? location.cells + (location.cells === 1 ? ' cell · $' : ' cells · $') + location.cost.toLocaleString('en-US') + ' · ' : '') + total + 's','info',{at:location,quick:true});
    wodRefreshCommandHud(true);
    return true;
}
function wodApplyBuildAtCityForOwner(city, mode, owner) {
    // (ships asked of a town are trained at its dock)
    if(city && !city.isDock && wodIsDockMode(mode)) {
        const dock = wodTownDockFor(city, mode, owner);
        return !!dock && wodApplyBuildAtCityForOwner(dock, mode, owner);
    }
    if(!cityEligibleForBuildPlacementForOwner(city, mode, owner)) return false;
    const reserveType=wodCampaignReserveType(mode);
    if(reserveType) {
        let reserve = wodCampaignReserveUnits(reserveType)[0];
        if(!reserve) return false;
        return wodQueueProduction(reserveType, owner, { cq:city.q, cr:city.r, x:city.x, y:city.y, rosterId:reserve.id });
    }
    let price = { factory: WOD_PRICE_FACTORY, harbor: WOD_PRICE_HARBOR, farm: WOD_PRICE_FARM }[mode];
    if(price != null) { wodDeductPlayerMoney(owner, price); wodDeductPlayerLumber(owner, wodBuildLumberCost(mode)); }
    else if(!spendForUnit(owner, mode)) return false;
    return wodQueueProduction(mode, owner, { cq: city.q, cr: city.r, x: city.x, y: city.y });
}
function wodUpdateConstruction(dt) {
    if(!dt || (gameData.mp?.enabled && !gameData.mp.isHost) || wodCampaignDeployActive()) return;
    let jobs = gameData.constructionJobs || [];
    for(let i = jobs.length - 1; i >= 0; i--) {
        let j = jobs[i];
        let city = j.cq != null ? (gameData.cities.find(c => c.q === j.cq && c.r === j.cr) || wodDockAtHex(j.cq, j.cr)) : null;
        let hex = getNearestHexToPoint(j.x, j.y);
        if(j.mode==='bridge'&&!wodBridgeEndTouchesLand(j,-1,j.owner)&&!wodBridgeEndTouchesLand(j,1,j.owner)&&j.unpaid){
            jobs.splice(i,1);
            if(j.owner===wodLocalPlayerOwner())showNotification('Waiting bridge removed: neither bank is still yours.','info',{at:j});continue;
        }
        if(j.mode==='bridge'&&!wodBridgeEndTouchesLand(j,-1,j.owner)&&!wodBridgeEndTouchesLand(j,1,j.owner)){
            // Refund what this bridge cost. Jobs saved before per-cell pricing paid the flat price.
            const paid=j.cost>0?j.cost:WOD_PRICE_BRIDGE;
            if(j.owner===1)gameData.money+=paid;
            else{gameData.aiMoneyByOwner||={};gameData.aiMoneyByOwner[j.owner]=wodPlayerTreasury(j.owner)+paid;}
            wodBattleMetric(j.owner,'moneySpent',-paid);if(j.lumber>0)wodAddPlayerLumber(j.owner,j.lumber);jobs.splice(i,1);
            if(j.owner===wodLocalPlayerOwner())showNotification('Bridge cancelled and refunded: neither bank is still yours.','info',{at:j});continue;
        }
        if((j.cq != null && (!city || city.owner !== j.owner)) || (!city && j.mode!=='bridge' && (!hex || hex.owner !== j.owner))) {
            jobs.splice(i, 1); continue;
        }
        if(j.unpaid) continue;   // (a ghost: it waits for the money, wodStepBuildPlans)
        if(city && isCitySiegeBlockedForProduction(city)) continue;
        j.remaining = Math.max(0, j.remaining - dt);
        if(j.remaining > 0) continue;
        let done = true;
        if(j.mode === 'hospital') done = placeHospitalAtHex(hex,j.owner,{prepaid:true});
        else if(wodIsSiteMode(j.mode)) { const site = wodSiteAtHex(j.q, j.r); done = !!site && wodPlaceSiteBuilding(site, j.owner, { prepaid: true }); if(!done) { jobs.splice(i, 1); continue; } }
        else if(j.mode === 'dock') { done = wodCompleteDock(j); if(!done) { jobs.splice(i, 1); continue; } }
        else if(j.mode === 'fort') done = placeFortAtHex(hex, j.owner, { prepaid: true, suppressNotes: true });
        else if(j.mode === 'bridge') done = placeBridgeAt(j.owner, j.x, j.y, j.angle, j.w, j.h, { prepaid: true, suppressNotes: true, cells: j.cells });
        else if(['factory', 'harbor', 'farm'].includes(j.mode)) {
            city[{ factory: 'hasFactory', harbor: 'hasHarbor', farm: 'hasFarm' }[j.mode]] = true;
            // (an admiralty built in play comes without a dock: js/trade.js wodEnsureDocksFromHarbors)
            if(j.mode === 'harbor') city._admiraltyDocked = true;
            // (docks count as harborsBuilt: js/trade.js)
            if(j.mode !== 'harbor') wodRecordOwnerLifetime(j.owner,{factory:'factoriesBuilt',farm:'farmsBuilt'}[j.mode],1);
            // (admiralties count in this match's report only, not in the lifetime totals)
            else wodBattleMetric(j.owner,'admiraltiesBuilt',1);
        } else if(j.rosterId) {
            let run = gameData._campaignRun, r = wodRogueLoad()?.roster.find(r => r.id === j.rosterId);
            if(!run || !r || run.deployedRosterIds.includes(r.id)) { jobs.splice(i,1); continue; }
            let unit = spawnUnit(j.mode, city, j.owner);
            done = !!unit;
            if(unit) {
                wodApplyCampaignUnitStats(unit, r);
                run.deployedRosterIds.push(r.id);
                run.rosterAtStart = run.deployedRosterIds.length;
            }
        } else {
            const unit=spawnUnit(j.mode, city, j.owner);done=!!unit;
            if(unit&&j._aiReinforceFor){unit._aiRequestedGroup=j._aiReinforceGroup;unit._aiRequestedSquad=j._aiReinforceSquad;unit._aiFrontAssignment={hexes:gameData.hexes,enemy:j._aiReinforceFront,at:wodAiOperationTime()};}
            if(unit&&j.owner===1&&gameData._campaignRun){unit._campRecruited=true;gameData._campaignRun.recruitsBuilt=(gameData._campaignRun.recruitsBuilt||0)+1;}
        }
        // Training waits at zero for a free spawn slot rather than losing paid troops.
        if(!done) continue;
        jobs.splice(i, 1);
        if(j.owner === wodLocalPlayerOwner() && done) showNotification(wodProductionLabel(j.mode) + (j.rosterId ? ' reinforcements ready' : ' ready'),'success',{at:j});
    }
    // (after the loop, so a building whose land was just lost is not paid for)
    wodStepBuildPlans();
}
function enterBuildPlacementMode(mode) {
    if(gameData._spectator)return;
    if(gameState !== 'PLAYING') return;
    if(gameData.buildMode === mode) {
        exitBuildPlacementMode();
        return;
    }
    let lo = wodLocalPlayerOwner();
    let any = false;
    if(wodIsSiteMode(mode)) {
        any=wodSitesOpenForMode(lo,mode).length>0&&(wodOwnerPlans(lo)||wodPlayerTreasury(lo)>=wodSiteModePrice(mode)&&wodHasLumberFor(lo,mode));
    } else if(mode==='hospital') {
        if(!wodOwnerPlans(lo)&&(wodPlayerTreasury(lo)<WOD_PRICE_HOSPITAL||!wodHasLumberFor(lo,'hospital'))){showNotification(wodExplainBuildBlockReason(mode,lo));return;}
        any=gameData.hexList.some(h=>!wodHospitalPlacementError(h,lo));
    } else if(mode === 'fort') {
        if(!wodOwnerPlans(lo)&&(wodPlayerTreasury(lo)<WOD_PRICE_FORT||!wodHasLumberFor(lo,'fort'))){showNotification(wodExplainBuildBlockReason(mode,lo,null));return;}
        if(!gameData.hexList || !gameData.hexList.length) {
            showNotification('No usable map yet.');
            return;
        }
        for(let ix = gameData.hexList.length - 1; ix >= 0; ix--) {
            let hh = gameData.hexList[ix];
            if(hexEligibleForFortPlacementForOwner(hh, lo)) {
                any = true;
                break;
            }
        }
    } else if(mode === 'bridge') {
        // The shortest bridge crosses one cell; longer ones are checked against the treasury as they are dragged.
        if(!wodOwnerPlans(lo) && wodPlayerTreasury(lo) < WOD_PRICE_BRIDGE_PER_CELL) {
            showNotification('Not enough money for a bridge ($' + WOD_PRICE_BRIDGE_PER_CELL.toLocaleString('en-US') + ' per water cell).');
            return;
        }
        if(!wodOwnerPlans(lo) && !wodHasLumberFor(lo, 'bridge', 1)) { showNotification(wodLumberShortText('bridge', lo, 1)); return; }
        wodInitBridgePlacementPreview();
        any = true;
    } else if(mode === 'dock') {
        const err = wodOwnerPlans(lo) ? null : Math.floor(wodPlayerTreasury(lo)) < WOD_PRICE_DOCK ? 'Not enough money for a dock: needs $' + formatFullCount(WOD_PRICE_DOCK) + '.' : !wodHasLumberFor(lo, 'dock') ? wodLumberShortText('dock', lo) : null;
        if(err) { showNotification(err); return; }
        if(!wodOwnerHasDockSpot(lo)) { showNotification('You hold no free tile for a dock. A dock needs a tile of your land with open water next to it, two tiles from any other dock.'); return; }
        any = true;
    } else if(mode === 'tradelink') {
        any = true;
    } else if(wodIsDockMode(mode)) {
        any = wodOwnerDocks(lo).some(d => wodDockEligibleForMode(d, mode, lo));
    } else {
        for(let i = 0, cl = gameData.cities.length; i < cl; i++) {
            let c = gameData.cities[i];
            if(c.owner !== lo || !c.id) continue;
            if(cityEligibleForBuildPlacementForOwner(c, mode, lo)) {
                any = true;
                break;
            }
        }
    }
    // (every place busy, but you can pay for one and a line has room: the order can wait its turn)
    if(!any && wodIsQueueMode(mode)) {
        const places = wodIsDockMode(mode) ? wodOwnerDocks(lo) : gameData.cities.filter(c => c.owner === lo && c.id);
        let pay;
        if(WOD_QUEUE_BUILDINGS.includes(mode)) pay = wodPlayerTreasury(lo) >= { factory: WOD_PRICE_FACTORY, farm: WOD_PRICE_FARM, harbor: WOD_PRICE_HARBOR }[mode] && wodHasLumberFor(lo, mode);
        else { const cost = getUnitCost(mode); pay = wodPlayerTreasury(lo) >= cost.money && wodPlayerMpPool(lo) >= cost.manpower; }
        any = (pay || wodOwnerPlans(lo)) && places.some(p => wodTrainShouldQueue(p, lo, mode) && !wodTrainQueueError(p, mode, lo));
    }
    if(!any) {
        showNotification(wodExplainBuildBlockReason(mode, lo, null));
        return;
    }
    gameData.buildMode = mode;
    if(typeof wodBannerDropQuick === 'function') wodBannerDropQuick();
    wodSyncTrainPickBar();
    if(wodIsSiteMode(mode)) showNotification('Click a highlighted ' + wodSiteDef(WOD_SITE_MODE_KIND[mode]).deposit.toLowerCase() + ' on your land.', 'info');
    if(mode === 'dock') showNotification('Click a highlighted tile on your coast to place the dock.', 'info');
    if(wodIsDockMode(mode)) showNotification('Click one of your docks.', 'info');
    if(mode === 'bridge') showNotification('Press on one bank and drag to the other: $' + WOD_PRICE_BRIDGE_PER_CELL.toLocaleString('en-US') + ' per water cell, up to ' + WOD_BRIDGE_MAX_CELLS + ' cells. At least one bank must be yours · '
        + (typeof wodUsesVisualViewportLayout === 'function' && wodUsesVisualViewportLayout() ? 'tap a menu tab to cancel.' : 'Esc or right-click cancels.'),'info');
    if(UI.wrapper) UI.wrapper.style.cursor = 'crosshair';
    syncBuildPlacementMobileUi();
}
function tryApplyBuildPlacementAtCity(city, opts) {
    let mode = gameData.buildMode;
    if(!mode || gameState !== 'PLAYING') return false;
    let lo = wodLocalPlayerOwner();
    if(!city || city.owner !== lo || !city.id) {
        showNotification('Choose one of your towns on the map.');
        return true;
    }
    if(wodRepeatPick && WOD_REPEAT_TYPES.includes(mode)) return wodPickRepeatTraining(city, mode, lo);
    // (a unit or a town building with Shift held: the pick stays open for the next order)
    const keep = !!(opts && opts.keep) && wodIsQueueMode(mode);
    // (Shift was held on the unit card: several orders at once)
    if(wodPickBatch > 1 && WOD_REPEAT_TYPES.includes(mode)) {
        if(wodPickBatchTraining(city, mode, lo, wodPickBatch) && !keep) exitBuildPlacementMode();
        return true;
    }
    // (a town that is busy, or has orders waiting, or can't pay for this one yet: it joins the line)
    if(wodIsQueueMode(mode) && wodTrainShouldQueue(city, lo, mode)) {
        if(wodPickQueueTraining(city, mode, lo) && !keep) exitBuildPlacementMode();
        return true;
    }
    if(!cityEligibleForBuildPlacementForOwner(city, mode, lo)) {
        showNotification(wodExplainBuildBlockReason(mode, lo, city), 'warning', { at: city, quick: true });
        return true;
    }
    if(gameData.mp && gameData.mp.enabled && !gameData.mp.isHost) {
        if(wodMpSendCmd({ kind: 'build', mode, cq: city.q, cr: city.r })) {
            if(wodIsQueueMode(mode)) wodAddOrderPop(city, mode, 1);
            if(!keep) exitBuildPlacementMode();
            return true;
        }
    }
    if(!wodApplyBuildAtCityForOwner(city,mode,lo)){showNotification(wodExplainBuildBlockReason(mode,lo,city),'warning',{at:city,quick:true});return true;}
    if(!keep) exitBuildPlacementMode();
    return true;
}
function beginFactoryBuild() {
    enterBuildPlacementMode('factory');
}
function beginHarborBuild() {
    enterBuildPlacementMode('harbor');
}
function beginFarmBuild() {
    enterBuildPlacementMode('farm');
}
function beginFortBuild() {
    enterBuildPlacementMode('fort');
}
function beginHospitalBuild() {enterBuildPlacementMode('hospital');}
function beginMineBuild() {enterBuildPlacementMode('mine');}
function beginLumberCampBuild() {enterBuildPlacementMode('lumbercamp');}
function beginFarmsteadBuild() {enterBuildPlacementMode('farmstead');}
function wodHospitalPlacementError(hex,owner,opts={}) {
    if(!hexEligibleForFortTerrain(hex,owner))return 'Place the hospital on your own land, away from towns, water and mountains.';
    if(fortAtHexKey(hex.q,hex.r)||(gameData.hospitals||[]).some(h=>h.q===hex.q&&h.r===hex.r)||wodSiteAtHex(hex.q,hex.r))return 'A structure already occupies this tile.';
    if(!opts.prepaid&&!opts.editor){
        if((gameData.constructionJobs||[]).some(j=>['fort','hospital'].includes(j.mode)&&j.q===hex.q&&j.r===hex.r))return 'Construction is already underway here.';
        if(!wodOwnerPlans(owner)&&wodPlayerTreasury(owner)<WOD_PRICE_HOSPITAL)return wodExplainBuildBlockReason('hospital',owner);
        if(!wodOwnerPlans(owner)&&!wodHasLumberFor(owner,'hospital'))return wodLumberShortText('hospital',owner);
    }
    return null;
}
function placeHospitalAtHex(hex,owner,opts={}) {
    if(wodHospitalPlacementError(hex,owner,opts))return false;
    if(!opts.prepaid&&!opts.editor){const pay=wodPayOrPlan(owner,WOD_PRICE_HOSPITAL,wodBuildLumberCost('hospital'));if(!pay){if(owner===wodLocalPlayerOwner())showNotification(WOD_PLAN_FULL_TEXT);return false;}return wodQueueProduction('hospital',owner,Object.assign({q:hex.q,r:hex.r,x:hex.x,y:hex.y},pay));}
    gameData.hospitals||=[];gameData.hospitals.push({id:'hospital_'+owner+'_'+hex.q+'_'+hex.r,owner,q:hex.q,r:hex.r,x:hex.x,y:hex.y});
    if(!opts.editor)wodRecordOwnerLifetime(owner,'hospitalsBuilt',1);
    return true;
}
function wodDrawHospital(ctx,h) {
    if(wodDioramaMapActive()){WodDiorama.structure(ctx,'hospital',h.x,h.y,wodFactionColor(h.owner)||'#93aaa8',1,wodGetRenderPeriod());return;}
    if(wodBoardMapActive()){WodBoardArt.structure(ctx,wodBoardMapActive(),'hospital',h.x,h.y,'#db739e',.6,wodGetRenderPeriod());return;}
    // Older eras: a healing sanctuary, a monastery infirmary or a field hospital (modern keeps the ward block below).
    if(WodBoardArt.eraStructure(ctx,'sticker','hospital',h.x,h.y,wodFactionColor(h.owner)||'#93aaa8',.6,wodGetRenderPeriod()))return;
    ctx.save();ctx.translate(h.x,h.y);ctx.scale(.5,.5);ctx.lineJoin='round';
    ctx.fillStyle='#071b2360';ctx.beginPath();ctx.ellipse(3,17,29,12,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#a8b0a3';ctx.strokeStyle='#48595a';ctx.lineWidth=1.1;ctx.beginPath();ctx.roundRect(-26,-9,52,31,4);ctx.fill();ctx.stroke();
    // Two wards flank a taller central entrance, with shaded wall faces.
    const ward=(x,y,w,hh)=>{ctx.fillStyle='#e2e1cc';ctx.fillRect(x,y,w,hh);ctx.fillStyle='#b4c0b8';ctx.fillRect(x+w-4,y,4,hh);ctx.fillStyle='#718a89';ctx.beginPath();ctx.moveTo(x-2,y);ctx.lineTo(x+2,y-5);ctx.lineTo(x+w+2,y-5);ctx.lineTo(x+w,y);ctx.closePath();ctx.fill();ctx.strokeStyle='#3e595e';ctx.stroke();ctx.fillStyle='#294d5c';for(let wx=x+3;wx<x+w-4;wx+=7){ctx.fillRect(wx,y+5,4,5);ctx.fillStyle='#a8d7cf';ctx.fillRect(wx,y+5,3,1);ctx.fillStyle='#294d5c';}};
    ward(-24,-4,17,20);ward(7,-4,17,20);ward(-10,-13,20,31);
    ctx.fillStyle='#4d6470';ctx.beginPath();ctx.roundRect(-13,-22,26,15,2);ctx.fill();ctx.strokeStyle='#344955';ctx.stroke();
    ctx.fillStyle='#f2e9dc';ctx.beginPath();ctx.roundRect(-7,-20,14,12,2);ctx.fill();ctx.fillStyle='#e775a7';ctx.fillRect(-1.8,-18,3.6,8);ctx.fillRect(-4,-15.8,8,3.6);
    ctx.fillStyle='#244454';ctx.fillRect(-4,7,8,11);ctx.fillStyle='#9ab8bb';ctx.fillRect(-3,8,2.5,6);ctx.fillRect(.5,8,2.5,6);
    ctx.fillStyle='#bec3b4';ctx.fillRect(-8,18,16,3);ctx.fillStyle='#e2dfcc';ctx.fillRect(-11,21,22,2);
    ctx.strokeStyle='#d5d8c7';ctx.beginPath();ctx.moveTo(27,12);ctx.lineTo(27,-17);ctx.stroke();ctx.fillStyle=wodFactionColor(h.owner)||'#93aaa8';ctx.beginPath();ctx.moveTo(27,-17);ctx.lineTo(37,-14);ctx.lineTo(27,-10);ctx.fill();ctx.restore();
}
function wodDrawMedicalAndCommandAuras(ctx,structures=true,lite=false) {
    const radius=wodFortCombatAuraRadiusPx(),local=wodLocalPlayerOwner();
    const ring=(s,color,fill)=>{ctx.save();ctx.fillStyle=fill;ctx.strokeStyle=color;ctx.lineWidth=lite?2:2.7;ctx.setLineDash([11,8]);ctx.beginPath();ctx.arc(s.x,s.y,radius,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore();};
    if(structures)for(const h of gameData.hospitals||[])if(wodOwnerCanSee(local,h)){wodEffectiveHospitalOwner(h);ring(h,'#f58abb','rgba(240,110,175,.1)');wodDrawHospital(ctx,h);}
    if(gameData.layers?.units!==false)for(const u of gameData.entities)if((u.isGeneral||u.cargo?.isGeneral&&u.cargo.hp>0)&&u.hp>0&&wodOwnerCanSee(local,u)){
        ring(u,'#b885f4','rgba(159,98,229,.1)');ctx.save();ctx.fillStyle='#ffdf73';ctx.font='bold 15px sans-serif';ctx.textAlign='center';ctx.fillText('★',u.x,u.y-(u.radius||16)-10);ctx.restore();
    }
}
function beginBridgeBuild() {
    enterBuildPlacementMode('bridge');
}
function wodRecruitUnitSpec(type) {
    const hp=type==='ship'?WOD_SHIP_HP:type==='heavy'?300:['transport','supply'].includes(type)?50:100;
    const mp=type==='ship'?WOD_MANPOWER_SHIP:['transport','supply'].includes(type)?500:1000;
    return {type,owner:-1,x:1e9,y:1e9,hp,maxHp:hp,manpower:mp,maxManpower:mp,morale:100,maxMorale:100,xp:0,
        damage:({heavy:18,ship:WOD_SHIP_DAMAGE,transport:WOD_SMALL_BOAT_DAMAGE,supply:WOD_SMALL_BOAT_DAMAGE})[type]??8,range:wodUnitWeaponRange({type}),
        attackCooldown:({heavy:2.8,ship:2.4})[type]||2,radius:({heavy:16,ship:16,transport:16,supply:16})[type]||12,
        tanks:type==='heavy'?500:0,maxTanks:type==='heavy'?500:0,...(wodSpecialistStats(type)||{}),speed:wodUnitBaseSpeed({type})};
}
function wodInitRecruitInfoButtons(root) {
    const buttons=root?[...root.querySelectorAll('button[data-city-build]')]:
        (wodInitRecruitInfoButtons.buttons||=[...document.querySelectorAll('button[onclick^="buyUnit"],button[onclick^="begin"]')]);
    for(const button of buttons){
        const action=button.getAttribute('onclick')||'',type=/buyUnit\('([^']+)'\)/.exec(action)?.[1];
        const building=button.dataset.mode||({beginFactoryBuild:'factory',beginHarborBuild:'harbor',beginDockBuild:'dock',beginFarmBuild:'farm',beginFortBuild:'fort',beginHospitalBuild:'hospital',beginBridgeBuild:'bridge',beginMineBuild:'mine',beginLumberCampBuild:'lumbercamp',beginFarmsteadBuild:'farmstead'})[/^(\w+)\(/.exec(action)?.[1]];
        const mode=type||building;if(!mode)continue;
        const label=type?'Unit information: '+wodProductionLabel(mode):'Building information: '+wodProductionLabel(mode);
        const existing=button.closest('.unit-recruit-tile')?.querySelector('.unit-recruit-info');
        if(existing){if(existing.getAttribute('aria-label')!==label)existing.setAttribute('aria-label',label);continue;}
        const tile=document.createElement('div');tile.className='unit-recruit-tile';button.before(tile);tile.append(button);
        const info=document.createElement('button');info.type='button';info.className='unit-recruit-info';if(type)info.dataset.unitType=type;else info.dataset.buildingType=building;
        info.textContent='i';info.setAttribute('aria-label',label);info.setAttribute('aria-haspopup','dialog');info.setAttribute('aria-controls','wodRecruitInfo');
        info.addEventListener('click',ev=>{ev.preventDefault();ev.stopPropagation();if(type)wodOpenRecruitInfo(type);else wodOpenBuildingInfo(building);});tile.append(info);
    }
    if(!root)wodWatchProductionGrids();
}
/** The Buildings and Units menus lay their cards out in even rows: as many columns as fit, then fewer when that
 *  would leave the last row short (ten buildings on a wide screen: two rows of five, not seven and three). */
function wodBalanceProductionGrids() {
    for(const box of document.querySelectorAll('.wod-prod-grid')) {
        const host = box.parentElement;
        if(!host || !host.clientWidth) continue;
        const cs = getComputedStyle(host), w = host.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
        let n = 0;
        for(const c of box.children) if(c.classList.contains('unit-recruit-tile') && c.style.display !== 'none' && !c.hidden) n++;
        if(!n || w <= 0) continue;
        const min = box.classList.contains('wod-pc-prod-pane') ? 158 : 140, gap = 8;
        const fit = Math.max(1, Math.floor((w + gap) / (min + gap))), rows = Math.ceil(n / fit), cols = Math.ceil(n / rows);
        if(box.style.getPropertyValue('--prod-cols') !== String(cols)) box.style.setProperty('--prod-cols', String(cols));
    }
    // (the unit card sits just above the open menu, however tall its rows came out)
    const slide = document.querySelector('#wodPcProdRoot:not(.wod-pc-collapsed) .wod-pc-prod-slide');
    const h = slide ? Math.round(slide.getBoundingClientRect().height) : 0;
    if(UI.inGameUI && h > 0 && UI.inGameUI.style.getPropertyValue('--wod-pc-prod-h') !== h + 'px') UI.inGameUI.style.setProperty('--wod-pc-prod-h', h + 'px');
}
function wodWatchProductionGrids() {
    if(wodWatchProductionGrids.done || typeof ResizeObserver === 'undefined') { wodBalanceProductionGrids(); return; }
    wodWatchProductionGrids.done = true;
    // (balanced on the next frame: changing the columns inside the callback would resize what is being watched,
    // and the browser reports that as a ResizeObserver loop error)
    let queued = false;
    const ro = new ResizeObserver(() => {
        if(queued) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; wodBalanceProductionGrids(); });
    });
    for(const box of document.querySelectorAll('.wod-prod-grid')) { if(box.parentElement) ro.observe(box.parentElement); ro.observe(box); }
    const slide = document.querySelector('.wod-pc-prod-slide');
    if(slide) ro.observe(slide);
    wodBalanceProductionGrids();
}
/** Cards whose cost you can't pay right now show it in red (money, manpower or bricks). */
function wodMarkProductionCosts() {
    if(gameState !== 'PLAYING' || !UI.inGameUI) return;
    const open = document.querySelector('#wodPcProdRoot:not(.wod-pc-collapsed)') || /^(build|units)$/.test(UI.inGameUI.getAttribute('data-mtab') || '');
    if(!open) return;
    const owner = wodLocalPlayerOwner(), money = Math.floor(wodPlayerTreasury(owner)), lumber = wodPlayerLumber(owner), men = wodHudManpower();
    const price = { factory: WOD_PRICE_FACTORY, farm: WOD_PRICE_FARM, harbor: WOD_PRICE_HARBOR, dock: WOD_PRICE_DOCK, fort: WOD_PRICE_FORT, hospital: WOD_PRICE_HOSPITAL,
        bridge: WOD_PRICE_BRIDGE_PER_CELL, mine: WOD_PRICE_MINE, lumbercamp: WOD_PRICE_LUMBERCAMP, farmstead: WOD_PRICE_FARMSTEAD };
    for(const btn of document.querySelectorAll('.wod-prod-grid .build-btn[data-production-mode]')) {
        const mode = btn.dataset.productionMode;
        let short;
        if(mode in price) short = money < price[mode] || lumber < wodBuildLumberCost(mode, 1);
        else { const c = getUnitCost(mode); short = money < c.money || men < c.manpower; }
        if(btn.classList.contains('is-short') !== short) btn.classList.toggle('is-short', short);
    }
}
setInterval(() => { try { wodMarkProductionCosts(); } catch(e) { /* tried again next time */ } }, 500);
function wodProductionInfoDialog() {
    let dialog=document.getElementById('wodRecruitInfo');
    if(!dialog){dialog=document.createElement('dialog');dialog.id='wodRecruitInfo';dialog.setAttribute('aria-labelledby','wodRecruitInfoTitle');document.body.append(dialog);dialog.addEventListener('keydown',e=>e.stopPropagation());dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});}
    return dialog;
}
/** A fort's or hospital's ring in tiles, rounded (tiles sit 1.35 hex radii apart). */
function wodFortRingTiles() { return Math.round(WOD_FORT_DEFENSE_TILES / 1.35); }
/** What a building does, in one or two plain sentences, from the game's own numbers. Shown when the pointer rests on
 *  its button and at the top of its information card. */
function wodBuildingBlurb(mode) {
    const cash = flag => getCityIncome({ [flag]: true }) - getCityIncome({}), mp = flag => getCityManpowerIncome({ [flag]: true }) - getCityManpowerIncome({});
    const perSec = n => formatFullCount(Math.round(n * 10) / 10), tiles = wodFortRingTiles();
    switch(mode) {
        case 'factory': return 'Adds $' + perSec(cash('hasFactory')) + ' a second to one town. That town can then train armor and motorized infantry.';
        case 'farm': return 'Adds ' + perSec(mp('hasFarm')) + ' manpower a second to one town.';
        case 'harbor': return 'Lets all your docks train warships, transports and supply ships, and lets its town train marines.';
        case 'dock': return 'Built on your coast. Trains ships and carries convoys over the water.';
        case 'fort': return 'Your troops within about ' + tiles + ' tiles take 20% less damage, and enemy troops there move 20% slower.';
        case 'hospital': return 'Your units within about ' + tiles + ' tiles heal 3% of their strength a second while they are not fighting.';
        case 'mine': return 'Built on an ore deposit. Sends $' + formatFullCount(WOD_SITE_DEFS.ore.amount) + ' by convoy every ' + WOD_SITE_CONVOY_SECONDS + ' seconds.';
        case 'lumbercamp': return 'Built on a clay deposit. Sends ' + formatFullCount(WOD_SITE_DEFS.wood.amount) + ' bricks by convoy every ' + WOD_SITE_CONVOY_SECONDS + ' seconds.';
        case 'farmstead': return 'Built on a salt deposit. Sends ' + formatFullCount(WOD_SITE_DEFS.grain.amount) + ' manpower by convoy every ' + WOD_SITE_CONVOY_SECONDS + ' seconds.';
        case 'bridge': return 'A land crossing over 1 to ' + WOD_BRIDGE_MAX_CELLS + ' water cells. Drag it from one bank to the other.';
    }
    return '';
}
/** What a unit is for, in one plain sentence (its button's hover text and the top of its information card). */
function wodUnitBlurb(type) {
    return ({
        light: 'Flexible infantry for holding ground and towns.',
        motorized: 'Stronger than infantry and faster on open ground, but rough ground slows it. Needs a factory in the town.',
        mountaineer: 'Light infantry that can cross mountains and fights best on hills and mountains.',
        marine: 'Infantry that lands from the sea and loses no strength in the water, but can\'t heal there. Trained in a town with an admiralty.',
        heavy: 'Armor for breaking through, weak in rough ground. Needs a factory in the town.',
        ship: 'A warship as tough as armor. It repairs near your towns or inside a hospital ring. Trained at a dock.',
        transport: 'Carries one land unit across the water. It has only 50 HP. Trained at a dock.',
        supply: 'Keeps your landed troops within about ' + Math.round(WOD_FORT_DEFENSE_TILES * WOD_SUPPLY_SHIP_RADIUS_MULT / 1.35) + ' tiles in supply, but not troops in the water. It has only 50 HP. Trained at a dock.'
    })[type] || '';
}
function wodOpenBuildingInfo(mode) {
    const cash=flag=>getCityIncome({[flag]:true})-getCityIncome({}),mp=flag=>getCityManpowerIncome({[flag]:true})-getCityManpowerIncome({});
    const tiles=wodFortRingTiles(),siteNote='Its convoys follow its trade link to a town, or to a dock that ships them on. What they carry is paid when they arrive, and the top bar counts it as trade.';
    const caught='An armed enemy that reaches a convoy takes it, cargo and all, unless your own troops are beside it.';
    const cards={
        factory:{price:WOD_PRICE_FACTORY,values:[['Money income',formatDollarRate(cash('hasFactory'))],['Limit','One per town']],notes:['Build it in one of your towns. While it is being built it is that town\'s one order, so the town trains nothing else.','Armor and motorized infantry still cost money and manpower, and only towns with a factory can train them.','If an enemy takes the town, the factory has about an even chance of being destroyed.']},
        farm:{price:WOD_PRICE_FARM,values:[['Manpower income',formatManpowerRate(mp('hasFarm'))],['Limit','One per town']],notes:['Build it in one of your towns. While it is being built it is that town\'s one order, so the town trains nothing else.','Manpower pays for new units and brings damaged units back up to strength.','If an enemy takes the town, the granary has about an even chance of being destroyed.']},
        harbor:{price:WOD_PRICE_HARBOR,values:[['Unlocks','Warships, transports, supply ships, marines'],['Where','Any town of yours']],notes:['Ships are trained at your docks, not in the town, so build a dock on your coast as well. Marines are trained in the town itself.','While it is being built it is that town\'s one order, so the town trains nothing else.','If an enemy takes the town, the admiralty has an even chance of being destroyed. Without one, your docks can\'t train ships and no town can train marines.']},
        dock:{price:WOD_PRICE_DOCK,values:[['Where','Your coast']],notes:['Place it on a tile of your land with open water next to it, with two tiles between it and any other dock.','Ships are trained here once you have an admiralty in one of your towns. A dock trains one at a time and doesn\'t use its town\'s order.','A dock is never destroyed. Whoever takes its tile takes the dock.','A mine, brickworks or salt works on an island needs a dock on that island, linked by sea to a dock that leads to a town.']},
        mine:{price:WOD_PRICE_MINE,values:[['Each convoy','$'+formatFullCount(WOD_SITE_DEFS.ore.amount)],['How often','Every '+WOD_SITE_CONVOY_SECONDS+' seconds']],notes:['Build it on an ore deposit on your land, marked with a coin. Each side starts with one.',siteNote,caught,'If the enemy takes the tile, the mine is destroyed but the deposit stays. Retake it to build again.']},
        lumbercamp:{price:WOD_PRICE_LUMBERCAMP,values:[['Each convoy',formatFullCount(WOD_SITE_DEFS.wood.amount)+' bricks'],['How often','Every '+WOD_SITE_CONVOY_SECONDS+' seconds']],notes:['Build it on a clay deposit on your land, marked with a brick. Each side starts with one.',siteNote,'Every building costs bricks as well as money. While you hold a town, bricks also come in at '+WOD_COMMAND_LUMBER+' a second, so a lost brickworks can always be rebuilt.','If the enemy takes the tile, the brickworks is destroyed but the clay deposit stays. Retake it to build again.']},
        farmstead:{price:WOD_PRICE_FARMSTEAD,values:[['Each convoy',formatFullCount(WOD_SITE_DEFS.grain.amount)+' manpower'],['How often','Every '+WOD_SITE_CONVOY_SECONDS+' seconds']],notes:['Build it on a salt deposit on your land, marked with a heap of salt. Each side starts with one.',siteNote,caught,'If the enemy takes the tile, the salt works is destroyed but the salt deposit stays. Retake it to build again.']},
        fort:{price:WOD_PRICE_FORT,values:[['Damage your troops take','80% of normal'],['Enemy speed in the ring','80% of normal'],['Ring','About '+tiles+' tiles']],notes:['Place it on your own land, but not on water, mountains, town tiles or resource sites. Its blue ring shows the area it protects.','Overlapping forts don\'t add up. A fort also halves the strength your cut-off troops lose when they are within about two tiles of it.','A fort doesn\'t supply or heal troops. If the enemy takes its tile, it is destroyed.']},
        hospital:{price:WOD_PRICE_HOSPITAL,values:[['Healing','3% of strength a second'],['Ring','About '+tiles+' tiles']],notes:['Place it on your own land, but not on water, mountains, town tiles or resource sites. Its pink ring shows the area it heals.','Units heal only while in supply, and each man they get back costs manpower. A unit stops healing while it is fighting; the others in the ring keep healing.','Ships repair inside the ring too. Land units in the water don\'t heal.','It gives no defense and no supply. If the enemy takes its tile, it is destroyed, so keep it behind the front.']},
        bridge:{price:WOD_PRICE_BRIDGE_PER_CELL,cost:'$'+formatFullCount(WOD_PRICE_BRIDGE_PER_CELL)+' per water cell',values:[['Length','1 to '+WOD_BRIDGE_MAX_CELLS+' water cells'],['Crossing','Land movement and supply'],['Placement','At least one bank of yours']],notes:['Press on one bank and drag to the other, in any direction. The preview shows the cells crossed, the length and the price; release to build, or press Esc or right-click to cancel. Tapping one bank and then the other works too.','Each water cell it crosses costs $'+formatFullCount(WOD_PRICE_BRIDGE_PER_CELL)+' and '+WOD_BUILD_LUMBER.bridge+' bricks, up to '+WOD_BRIDGE_MAX_CELLS+' cells. The far bank can be the enemy\'s.','A faint outline counts down until the bridge opens. Units can\'t cross an unfinished bridge, and if neither bank is yours before it opens, you get your money back.','A bridge doesn\'t supply troops by itself. Its road must lead to a town of yours.']}
    },card=cards[mode];if(!card)return;
    const lumberCost=wodBuildLumberCost(mode,1),dialog=wodProductionInfoDialog(),values=[['Cost',(card.cost||'$'+formatFullCount(card.price))+(mode==='bridge'?' · '+formatFullCount(lumberCost)+' bricks per water cell':' · '+formatFullCount(lumberCost)+' bricks')],['Construction',WOD_PRODUCTION_SECONDS[mode]+' seconds'],...card.values];
    dialog.innerHTML='<header><h3 id="wodRecruitInfoTitle">'+wodEscapeEffectInner(wodProductionLabel(mode))+'</h3><button type="button" onclick="this.closest(\'dialog\').close()" aria-label="Close building information">×</button></header><p>'+wodEscapeEffectInner(wodBuildingBlurb(mode))+'</p><div class="info-record-grid">'+values.map(([k,v])=>'<div class="info-record-item"><span>'+wodEscapeEffectInner(k)+'</span><strong>'+wodEscapeEffectInner(v)+'</strong></div>').join('')+'</div><h4>Using this building</h4>'+card.notes.map(note=>'<p>'+note+'</p>').join('');
    if(!dialog.open)dialog.showModal();
}
function wodOpenRecruitInfo(type) {
    if(!['light','motorized','mountaineer','marine','heavy','ship','transport','supply'].includes(type))return;
    const dialog=wodProductionInfoDialog();
    const unit=wodRecruitUnitSpec(type),cost=getUnitCost(type),role=wodUnitBlurb(type);
    const rows=['grass','sand','forest','hill','mountain','swamp','urban','water'].map(type=>{const h={type},blocked=wodIsNavalUnit(unit)?!isWaterHex(h):type==='mountain'&&!wodCanClimb(unit),probe={...unit,inWater:isWaterHex(h)&&!wodIsNavalUnit(unit),amphibInWater:isWaterHex(h)&&unit.type==='marine'};return '<tr><th>'+terrainLabel(type)+'</th><td>'+(blocked?'Blocked':Math.round(getTerrainAttackModifier(probe,h)*100)+'%')+'</td><td>'+(blocked?'—':Math.round(getTerrainDefenseModifier(probe,h)*100)+'%')+'</td><td>'+(blocked?'—':(getUnitSpeedMultiplier(probe,h)*wodUnitBaseSpeed(probe)/WOD_UNIT_BASE_SPEED).toFixed(2)+'×')+'</td></tr>';}).join('');
    dialog.innerHTML='<header><h3 id="wodRecruitInfoTitle">'+wodEscapeEffectInner(wodProductionLabel(type))+'</h3><button type="button" onclick="this.closest(\'dialog\').close()" aria-label="Close unit information">×</button></header><p>'+role+'</p><p class="recruit-cost">$'+cost.money.toLocaleString()+' · '+formatPeople(cost.manpower)+' manpower · '+WOD_PRODUCTION_SECONDS[type]+'s mobilization</p><div class="info-record-grid">'+wodUnitCombatStatsMarkup(unit,true)+'</div><p>Speed is relative to infantry on open ground. Morale, terrain, combat, enemy forts and a general can change current speed. General command: +5% attack, firing rate, toughness and morale capacity/recovery; +10% speed.</p><div class="recruit-terrain"><table><thead><tr><th>Terrain</th><th>Attack</th><th>Damage taken</th><th>Speed</th></tr></thead><tbody>'+rows+'</tbody></table></div><p>HP and manpower recover only at a supplied, safe town or hospital. Morale can recover away from towns when out of combat.</p>';
    if(!dialog.open)dialog.showModal();
}
function buyUnit(type) {
    // (Shift held on the card, or with its key: the next town clicked gets 5 orders, as many as you can afford)
    const ev = typeof window !== 'undefined' ? window.event : null, batch = !!(ev && ev.shiftKey) && WOD_REPEAT_TYPES.includes(type);
    if(batch && gameData.buildMode === type && wodPickBatch !== WOD_TRAIN_BATCH) { wodPickBatch = WOD_TRAIN_BATCH; wodSyncTrainPickBar(); return; }
    enterBuildPlacementMode(type);
    if(gameData.buildMode === type) { wodPickBatch = batch ? WOD_TRAIN_BATCH : 0; wodSyncTrainPickBar(); }
}
function snapUnitApartFromNeighbors(unit) {
    let gap = 6;
    for(let iter = 0; iter < 14; iter++) {
        let moved = false;
        for(let u of gameData.entities) {
            if(u === unit || u.hp <= 0 || u.type === 'convoy') continue;
            let dx = unit.x - u.x;
            let dy = unit.y - u.y;
            let dist = Math.sqrt(dx * dx + dy * dy);
            if(dist<.001){const a=iter*2.399963+(String(unit.uid||'').length%7);dx=Math.cos(a);dy=Math.sin(a);dist=1;}
            let minD = (unit.radius || 10) + (u.radius || 10) + gap;
            if(dist < minD) {
                let push = (minD - dist) * 0.72;
                // Spawn/watchdog spreading must obey the same shoreline,
                // mountain and bridge rules as ordinary separation. An
                // unchecked push here could knock a waiting passenger
                // into the sea and start a fatal water rescue.
                for(const angle of [0,.65,-.65,1.2,-1.2,Math.PI/2,-Math.PI/2]) {
                    const c=Math.cos(angle),s=Math.sin(angle),nx=unit.x+(dx*c-dy*s)/dist*push,ny=unit.y+(dx*s+dy*c)/dist*push;
                    if(!wodPassiveDisplacementAllowed(unit,nx,ny)||!wodSegmentClearsTerrainForUnit(unit,unit.x,unit.y,nx,ny))continue;
                    unit.x=nx;unit.y=ny;moved=true;break;
                }
            }
        }
        if(!moved) break;
    }
    ensureUnitPixelOnWalkableHex(unit, 24);
}
function wodNormalizeNavalStats(u) {
    // (warships had 200 HP until 2026-11, then 300, damage 14 and a crew of 5,000 until 2026-12-09)
    if(u?.type==='ship'&&(u.maxHp===200||u.maxHp===300)&&u.maxHp!==WOD_SHIP_HP){u.hp=u.hp*WOD_SHIP_HP/u.maxHp;u.maxHp=WOD_SHIP_HP;}
    if(u?.type==='ship'&&u.damage===14)u.damage=WOD_SHIP_DAMAGE;
    if(u?.type==='ship'&&u.maxManpower===5000&&WOD_MANPOWER_SHIP!==5000){u.manpower=(u.manpower??5000)*WOD_MANPOWER_SHIP/5000;u.maxManpower=WOD_MANPOWER_SHIP;}
    // (warships are the size of armour, 16; saves and mission files from before 2026-11-18 have them at 20, a card a
    // quarter larger)
    if(u?.type==='ship'&&u.radius===20)u.radius=16;
    // (transports and supply ships had a gun of 4 until 2026-11-19, none until 2026-12-09, a very weak one since)
    if(wodIsSmallBoat(u)&&u.damage!==WOD_SMALL_BOAT_DAMAGE){u.damage=WOD_SMALL_BOAT_DAMAGE;u.range=WOD_UNIT_RANGE;}
    if(u?.cargo)wodNormalizeNavalStats(u.cargo);
}
function wodSupplyShipLabel() {
    return ({modern:'Supply ship',napoleonic:'Stores ship',medieval:'Supply cog',ancient:'Supply barge'})[wodGetRenderPeriod()]||'Supply ship';
}
function wodSupplyShipForUnit(unit) {
    if(!unit||unit.hp<=0||unit.type==='convoy')return null;
    const tick=gameData._wodSimTick||0;let cache=gameData._supplyShipRoster;
    if(!cache||cache.entities!==gameData.entities||cache.n!==gameData.entities.length||cache.tick!==tick)
        cache=gameData._supplyShipRoster={entities:gameData.entities,n:gameData.entities.length,tick,ships:gameData.entities.filter(s=>s.type==='supply')};
    if(!cache.ships.length)return null;
    const hex=getNearestHexToPoint(unit.x,unit.y);
    if(wodUnitInUnsuppliedWater(unit,hex))return null;
    const radius=wodSupplyShipRadiusPx();
    return cache.ships.find(s=>s.hp>0&&wodIsFriendlyOwner(s.owner,unit.owner)&&Math.hypot(s.x-unit.x,s.y-unit.y)<=radius)||null;
}
function wodDrawSupplyMark(ctx,r) {
    ctx.save();ctx.strokeStyle='#243d49';ctx.fillStyle='#e9dba8';ctx.lineWidth=Math.max(1,r*.09);
    ctx.fillRect(-r*.5,-r*.26,r*.46,r*.52);ctx.strokeRect(-r*.5,-r*.26,r*.46,r*.52);ctx.fillRect(r*.04,-r*.26,r*.46,r*.52);ctx.strokeRect(r*.04,-r*.26,r*.46,r*.52);ctx.restore();
}
function wodDrawSupplyBadge(ctx,r) {
    ctx.save();ctx.translate(r*.6,r*.55);ctx.fillStyle='#326e88';ctx.strokeStyle='#d8e9ed';ctx.lineWidth=1;ctx.beginPath();ctx.arc(0,0,r*.42,0,Math.PI*2);ctx.fill();ctx.stroke();wodDrawSupplyMark(ctx,r*.55);ctx.restore();
}
function wodDrawSupplyVessel(ctx,u,r,color) {
    wodDrawTransport(ctx,u,r,color);
    const era=wodGetRenderPeriod();ctx.save();ctx.rotate(getUnitFacingAngle(u));ctx.scale(r/20,r/20);ctx.lineWidth=.9;ctx.strokeStyle='#443a2c';
    if(era==='ancient'){
        // Open grain barge with earthenware amphorae and a raised bow.
        for(const x of [-5,0,5]){ctx.fillStyle='#b97f4b';ctx.beginPath();ctx.ellipse(x,0,2,3,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle='#523d2d';ctx.fillRect(x-1,-3,2,1);}
        ctx.beginPath();ctx.moveTo(12,0);ctx.quadraticCurveTo(18,-1,18,-7);ctx.stroke();
    }else if(era==='medieval'){
        // Broad square sail and a raised cargo stern distinguish the cog.
        ctx.fillStyle='#c7ae70';ctx.fillRect(-5,-16,9,8);ctx.strokeRect(-5,-16,9,8);ctx.strokeStyle='#76613d';ctx.beginPath();ctx.moveTo(-1,-17);ctx.lineTo(-1,4);ctx.stroke();ctx.fillStyle='#886343';ctx.fillRect(-13,-5,5,10);
        ctx.fillStyle='#b5a071';for(const x of [2,6])ctx.fillRect(x,-2,3,5);
    }else if(era==='napoleonic'){
        // Twin-masted stores tender with pale canvas and barrel cargo.
        for(const x of [-5,5]){ctx.strokeStyle='#493c2c';ctx.beginPath();ctx.moveTo(x,4);ctx.lineTo(x,-19);ctx.stroke();ctx.fillStyle='#eee4c7';ctx.beginPath();ctx.moveTo(x+1,-18);ctx.lineTo(x+7,-8);ctx.lineTo(x+1,-7);ctx.closePath();ctx.fill();ctx.stroke();}
        ctx.fillStyle='#88613f';for(const x of [-3,2,7]){ctx.beginPath();ctx.ellipse(x,1,1.5,2,0,0,Math.PI*2);ctx.fill();ctx.stroke();}
    }else{
        // Steel cargo deck, containers and an aft loading crane.
        ctx.fillStyle='#89a9b6';ctx.fillRect(-4,-4,13,8);ctx.strokeStyle='#1e4654';for(const x of [-3,2,7]){ctx.fillStyle=x===2?'#b79c6e':'#5b8b97';ctx.fillRect(x,-3,4,6);ctx.strokeRect(x,-3,4,6);}
        ctx.strokeStyle='#c8d2cc';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(-9,3);ctx.lineTo(-9,-10);ctx.lineTo(-2,-10);ctx.lineTo(-2,-5);ctx.stroke();
    }ctx.restore();
}
function wodTransportLabel() {
    return ({modern:'Landing craft',napoleonic:'Troop transport',medieval:'Transport galley',ancient:'Troop barge'})[wodGetRenderPeriod()]||'Transport';
}
function wodDrawTransport(ctx,u,r,color) {
    ctx.save();ctx.scale(r/12,r/12);ctx.rotate(getUnitFacingAngle(u));
    const era=wodGetRenderPeriod(),old=era!=='modern';
    ctx.fillStyle='rgba(9,21,27,.3)';ctx.beginPath();ctx.ellipse(1,3,18,9,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle=old?'#654c32':'#586a6a';ctx.strokeStyle='#172c36';ctx.lineWidth=1.2;
    ctx.beginPath();ctx.moveTo(17,-6);ctx.lineTo(17,6);ctx.lineTo(-12,8);ctx.quadraticCurveTo(-19,0,-12,-8);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle=old?'#b19a6d':'#9caaa0';ctx.fillRect(-10,-5,23,10);
    ctx.strokeStyle=old?'#725a39':'#65766e';ctx.lineWidth=.7;
    for(let x=-8;x<=12;x+=3){ctx.beginPath();ctx.moveTo(x,-5);ctx.lineTo(x,5);ctx.stroke();}
    if(old){for(const y of [-10,10])for(let x=-8;x<=8;x+=5){ctx.beginPath();ctx.moveTo(x,y*.7);ctx.lineTo(x+2,y);ctx.stroke();}}
    else {ctx.fillStyle='#ccd2bf';ctx.fillRect(-12,-4,5,8);ctx.fillStyle='#354c57';ctx.fillRect(-10,-2,2,4);ctx.strokeStyle='#c4ccc0';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(16,-6);ctx.lineTo(16,6);ctx.stroke();}
    if(era==='medieval'){ctx.fillStyle='#7d5f40';ctx.fillRect(-13,-6,5,12);ctx.strokeStyle='#3b2d1e';ctx.lineWidth=.7;ctx.strokeRect(-13,-6,5,12);ctx.fillStyle='#ddd1ae';ctx.beginPath();ctx.roundRect(-1.5,-11,3.2,22,1.2);ctx.fill();ctx.stroke();}
    else if(era==='napoleonic'){ctx.fillStyle='#ece5cc';ctx.strokeStyle='#5b5040';ctx.lineWidth=.7;for(const x of [-6,5]){ctx.beginPath();ctx.roundRect(x-1.5,-10,3,20,1.2);ctx.fill();ctx.stroke();}}
    ctx.fillStyle=color;ctx.fillRect(-13,-7,8,2);
    if(u.cargo){ctx.fillStyle='#d5c89e';if(u.cargo.type==='heavy'){ctx.fillRect(-3,-3,10,6);ctx.fillStyle='#647052';ctx.fillRect(0,-2,5,4);}else for(let x=-1;x<=6;x+=5)for(const y of [-2,2]){ctx.beginPath();ctx.arc(x,y,1.4,0,Math.PI*2);ctx.fill();}}
    ctx.restore();
}
function wodClearTransportMove(u) {
    if(!u._trafficMoving)u._trafficYield=null;
    u.target=null;u.path=null;u.orderTarget=null;u.fullMarchWaypoints=null;u.marchWpCursor=0;u.holding=false;u._wodOrderIntoWater=false;
}
function wodNavalDestinationClear(unit,point) {
    return !isWorldPositionBlockedByUnits(unit,point.x,point.y)&&!gameData.entities.some(u=>u!==unit&&u.hp>0&&wodIsNavalUnit(u)&&
        wodIsFriendlyOwner(u.owner,unit.owner)&&u.target&&u.orderTarget&&Math.hypot(u.orderTarget.x-point.x,u.orderTarget.y-point.y)<(u.radius||12)+(unit.radius||12)+2);
}
function wodTransportLandingRegion(unit,goal) {
    const root=goal&&getNearestHexToPoint(goal.x,goal.y);if(!root||wodIsOpenWaterHex(root)||root.type==='mountain'&&!wodCanClimb(unit))return null;
    // Physical connectivity is independent of ownership. Reuse the same component
    // for every town/coast on an island, invalidating on terrain/bridge edits.
    const revision=(gameData.landGeometryRevision||0)+'|'+(gameData._wodPfVer||0),type=unit.type||'light';
    let cache=gameData._transportLandComponents;
    if(!cache||cache.hexes!==gameData.hexes||cache.revision!==revision)cache=gameData._transportLandComponents={hexes:gameData.hexes,revision,types:new Map()};
    let components=cache.types.get(type);if(!components)cache.types.set(type,components=new Map());
    const rootKey=getHexKey(root);if(components.has(rootKey))return components.get(rootKey);
    const keys=new Set([rootKey]),queue=[root];
    for(let i=0;i<queue.length;i++)for(const d of hexDirections){const h=queue[i],n=wodHexAt(h.q+d.q,h.r+d.r);if(!n||wodIsOpenWaterHex(n)||n.type==='mountain'&&!wodCanClimb(unit)||keys.has(getHexKey(n))||!wodCanStepBetweenHexes(unit,h,n,true))continue;keys.add(getHexKey(n));queue.push(n);}
    for(const key of keys)components.set(key,keys);return keys;
}
function wodTransportShorePairs(unit,transport,goal,landing=false,nearGoal=false) {
    const rows=[],sp=gameData.hexRadius*1.35;
    const reachable=landing?wodTransportLandingRegion(unit,goal):null;
    const seaRegion=wodNavalWaterRegionKeys(transport,getNearestHexToPoint(transport.x,transport.y));
    for(const h of gameData.hexList) {
        if(isWaterHex(h)||h.type==='mountain'&&!wodCanClimb(unit))continue;
        if(reachable&&!reachable.has(getHexKey(h)))continue;
        const gd=(h.x-goal.x)**2+(h.y-goal.y)**2;
        for(const d of cardinalHexDirections) {
            const w=wodHexAt(h.q+d.q,h.r+d.r);if(!w||!wodIsOpenWaterHex(w)||seaRegion&&!seaRegion.has(getHexKey(w)))continue;
            const sea=(w.x-transport.x)**2+(w.y-transport.y)**2;
            // A player coast click chooses that beach, not the beach closest
            // to the boat. AI balances actual sailing/walking distances.
            const score=landing?(wodMpIsHumanOwner(transport.owner)||nearGoal?gd+sea*.00001:Math.sqrt(gd)*1.5+Math.sqrt(sea)):gd+sea*.06;
            rows.push({land:h,water:w,score});
        }
    }
    rows.sort((a,b)=>a.score-b.score);return rows.filter(p=>(transport._ferryBlockedShores?.[getHexKey(p.land)]||0)<=(transport._ferryElapsed||0)).slice(0,transport._ferryRepairing?160:40);
}
function wodOrderBoardTransport(unit,transport) {
    if(!unit||!transport||unit.hp<=0||transport.hp<=0||unit.owner!==transport.owner||wodIsNavalUnit(unit)||unit.type==='convoy'||transport.type!=='transport'||transport.cargo||transport.pickupUid&&transport.pickupUid!==unit.uid)return false;
    const aiBoarding=!wodMpIsHumanOwner(unit.owner),boardingNow=wodAiOperationTime();
    if(aiBoarding&&unit._aiBoardingRetryAfter>boardingNow)return false;
    const from=getNearestHexToPoint(unit.x,unit.y),water=getNearestHexToPoint(transport.x,transport.y);
    if(from&&isWaterHex(from)&&water&&isWaterHex(water)) {
        const route=wodWaterBfsPath(transport,water,from,22000);if(!route.length||!wodHexKeysEqual(route[route.length-1],from))return false;
        ensureUnitId(unit);ensureUnitId(transport);unit.boardTransportUid=transport.uid;unit._wodBoardingNoWater=false;transport.pickupUid=unit.uid;transport.pickupLandKey=null;wodClearTransportMove(unit);
        assignUnitMoveAlongWaypoints(transport,[{x:unit.x,y:unit.y}],{transportInternal:true});return true;
    }
    let pair=null,path=null,seaPath=null;
    for(const p of wodTransportShorePairs(unit,transport,unit).slice(0,transport._ferryRepairing?80:16)) {
        if(aiBoarding&&unit._aiEmbarkAvoid?.[getHexKey(p.land)]>boardingNow)continue;
        if(!wodNavalDestinationClear(transport,p.water))continue;
        const dry=wodLandBfsPath(unit,from,p.land,16000,true);
        if(!dry.length||!wodHexKeysEqual(dry[dry.length-1],p.land))continue;
        const sea=wodWaterBfsPath(transport,water,p.water,18000);
        if(!sea.length||!wodHexKeysEqual(sea[sea.length-1],p.water))continue;
        pair=p;path=dry;seaPath=sea;break;
    }
    if(!pair)return false;
    ensureUnitId(unit);ensureUnitId(transport);unit.boardTransportUid=transport.uid;unit._wodBoardingNoWater=true;transport.pickupUid=unit.uid;transport.pickupLandKey=getHexKey(pair.land);
    wodClearTransportMove(unit);unit.path=wodHexPathToWorldWaypoints(unit,path,pair.land).map(p=>({...p,pathPrepared:true}));unit.orderTarget={x:pair.land.x,y:pair.land.y};unit.fullMarchWaypoints=[{x:pair.land.x,y:pair.land.y}];unit.marchWpCursor=0;
    if(unit.path.length)wodTakeNextPathTarget(unit);else unit.target={x:pair.land.x,y:pair.land.y,pathPrepared:true};
    assignUnitMoveAlongWaypoints(transport,[{x:pair.water.x,y:pair.water.y}],{transportInternal:true,preparedPath:seaPath});
    _infoCardUiThrottle.s=null;return true;
}
function wodOrderUnloadTransport(transport,goal) {
    if(!transport?.cargo||transport.hp<=0)return false;
    const start=getNearestHexToPoint(transport.x,transport.y);
    const region=transport._aiFerryMission?wodTransportLandingRegion(transport.cargo,goal):null;
    const beachhead=region&&gameData.entities.some(u=>u.owner===transport.owner&&u._navalLanded&&region.has(getHexKey(getNearestHexToPoint(u.x,u.y))));
    const pairs=wodTransportShorePairs(transport.cargo,transport,goal||transport,true,!!beachhead);
    if(beachhead){const covered=p=>gameData.entities.some(s=>s.owner===transport.owner&&s.type==='supply'&&s.hp>0&&!s.retreating&&Math.hypot(s.x-p.land.x,s.y-p.land.y)<wodSupplyShipRadiusPx()*.93);
        pairs.sort((a,b)=>Number(!covered(a))-Number(!covered(b))||a.score-b.score);}
    for(const p of pairs) {
        if(!wodNavalDestinationClear(transport,p.water))continue;
        if(transport.cargo._navalEvacuating&&!wodCurrentSupplyComponent(p.land,transport.owner).city)continue;
        if(gameData.entities.some(u=>u!==transport&&u.hp>0&&Math.hypot(u.x-p.land.x,u.y-p.land.y)<(u.radius||12)+(transport.cargo.radius||12)+5))continue;
        if(gameData.entities.some(t=>t!==transport&&t.type==='transport'&&t.hp>0&&t.cargo&&t.unloadHexKey&&Math.hypot((gameData.hexes[t.unloadHexKey]?.x??Infinity)-p.land.x,(gameData.hexes[t.unloadHexKey]?.y??Infinity)-p.land.y)<(t.cargo.radius||12)+(transport.cargo.radius||12)+8))continue;
        const path=wodWaterBfsPath(transport,start,p.water,22000);
        if(!path.length||!wodHexKeysEqual(path[path.length-1],p.water))continue;
        if(!assignUnitMoveAlongWaypoints(transport,[{x:p.water.x,y:p.water.y}],{transportInternal:true,preparedPath:path}))continue;
        transport.unloadHexKey=getHexKey(p.land);transport.unloadGoal=goal?{x:goal.x,y:goal.y}:null;
        return true;
    }return false;
}
function wodTryUnloadTransport(t) {
    const cargo=t.cargo,land=gameData.hexes[t.unloadHexKey];if(!cargo||!land)return false;
    if(t._aiFerryMission&&cargo.type!=='marine'&&!wodCurrentSupplyComponent(land,t.owner).city&&
        !gameData.entities.some(s=>s.owner===t.owner&&s.type==='supply'&&s.hp>0&&!s.retreating&&Math.hypot(s.x-land.x,s.y-land.y)<wodSupplyShipRadiusPx()*.93))return false;
    const sp=gameData.hexRadius*1.35,sea=getNearestHexToPoint(t.x,t.y);
    for(const h of [land,...getNeighborHexes(land)]) {
        if(!sea||!cardinalHexDirections.some(d=>h.q===sea.q+d.q&&h.r===sea.r+d.r))continue;
        if(isWaterHex(h)||h.type==='mountain'&&!wodCanClimb(cargo)||Math.hypot(h.x-t.x,h.y-t.y)>sp*1.85)continue;
        const ang=Math.atan2(h.y-t.y,h.x-t.x);
        for(const offset of [sp*.27,0,-sp*.2]) {
            const x=h.x+Math.cos(ang)*offset,y=h.y+Math.sin(ang)*offset;
            if(getNearestHexToPoint(x,y)!==h||!gameData.entities.every(e=>e===cargo||e.hp<=0||e.type==='convoy'||Math.hypot(e.x-x,e.y-y)>=(cargo.radius||12)+(e.radius||12)+2))continue;
            const goal=t.unloadGoal;if(goal&&!wodMpIsHumanOwner(cargo.owner)){cargo._navalAssaultGoal={...goal};cargo._navalAssaultUntil=wodAiOperationTime()+60000;cargo._navalLanded=true;}cargo._navalEvacuating=false;t.cargo=null;t.unloadHexKey=null;t.unloadGoal=null;t.ferryGoal=null;wodClearTransportMove(cargo);cargo.boardTransportUid=null;cargo._wodBoardingNoWater=false;cargo._needsTransport=false;cargo.waterExposureSeconds=0;cargo.outOfSupplySeconds=0;cargo.supplyPendingSeconds=0;cargo.waterFlash=0;cargo.encircledFlash=0;cargo.healingFlash=0;cargo.x=cargo._drawX=x;cargo.y=cargo._drawY=y;cargo.selected=false;
            gameData.entities.push(cargo);gameData._unitSpriteCache?.clear();wodClearTransportMove(t);
            if(!wodMpIsHumanOwner(t.owner))wodAiRecord(t.owner,'ferry-unloaded',{unit:t.uid,cargo:cargo.uid,target:getHexKey(h),supplied:!!wodCurrentSupplyComponent(h,t.owner).city});
            if(!wodMpIsHumanOwner(t.owner)&&t._ferryHome)assignUnitMoveAlongWaypoints(t,[{...t._ferryHome}],{transportInternal:true});
            // Human orders continue inland. AI beachheads wait for the
            // support plan before advancing beyond the landing zone.
            if(goal&&wodMpIsHumanOwner(cargo.owner))assignUnitMoveAlongWaypoints(cargo,[goal]);claimTerritoryAroundUnit(cargo);_infoCardUiThrottle.s=null;return true;
        }
    }return false;
}
function wodUpdateTransports(dt) {
    if(gameData.mp?.enabled&&!gameData.mp.isHost)return;
    const transports=gameData.entities.filter(t=>t.type==='transport');
    for(const t of transports) {
        if(t.hp<=0){if(t.pickupUid){const waiting=gameData.entities.find(u=>u.uid===t.pickupUid);if(waiting){waiting.boardTransportUid=null;waiting._wodBoardingNoWater=false;wodClearTransportMove(waiting);}t.pickupUid=null;}if(t.cargo){t.cargo.x=t.x;t.cargo.y=t.y;applyDamage(t.cargo,t.cargo.maxHp*2,t.lastAttackerOwner||0);t.cargo=null;}continue;}
        if(t.pickupUid) {
            const u=gameData.entities.find(u=>u.uid===t.pickupUid);
            if(!u||u.hp<=0||u.owner!==t.owner||u.boardTransportUid!==t.uid){t.pickupUid=null;t.pickupLandKey=null;t._ferryProgress=null;wodClearTransportMove(t);continue;}
            const land=gameData.hexes[t.pickupLandKey],uh=getNearestHexToPoint(u.x,u.y),th=getNearestHexToPoint(t.x,t.y);
            if(uh&&((land&&!isWaterHex(uh))||(isWaterHex(uh)&&wodOpenWaterChordClear(t,u.x,u.y,t.x,t.y)))&&th&&isWaterHex(th)&&Math.hypot(u.x-t.x,u.y-t.y)<=gameData.hexRadius*1.35*1.8) {
                t._ferryHome={x:t.x,y:t.y};t.cargo=u;t.pickupUid=null;u.boardTransportUid=null;u._wodBoardingNoWater=false;u.selected=false;wodClearTransportMove(u);wodClearTransportMove(t);
                if(!wodMpIsHumanOwner(t.owner))wodAiRecord(t.owner,'ferry-boarded',{unit:t.uid,cargo:u.uid,kind:u._medicalEvacuating?'medical':u._navalEvacuating?'evacuation':'invasion'});
                gameData.entities=gameData.entities.filter(e=>e!==u);gameData.selection=gameData.selection.filter(e=>e!==u);gameData._unitSpriteCache?.clear();_infoCardUiThrottle.s=null;
                if(t.ferryGoal&&wodAiFerryCanSail(t))wodOrderUnloadTransport(t,t.ferryGoal);
            }
        }
        if(t.cargo){
            if(!t.unloadHexKey&&t.ferryGoal&&wodAiFerryCanSail(t))wodOrderUnloadTransport(t,t.ferryGoal);
            t.cargo.x=t.x;t.cargo.y=t.y;t.cargo.waterExposureSeconds=0;t.cargo.outOfSupplySeconds=0;t.cargo.supplyPendingSeconds=0;t.cargo.healingFlash=0;
            if(t.unloadHexKey){const land=gameData.hexes[t.unloadHexKey],close=land&&Math.hypot(t.x-land.x,t.y-land.y)<gameData.hexRadius*3;
                if(!wodTryUnloadTransport(t)&&(close||!t.target)){t._unloadWait=(t._unloadWait||0)+dt;if(t._unloadWait>=3){t._unloadWait=0;wodOrderUnloadTransport(t,t.unloadGoal||land);}}else t._unloadWait=0;
            }
        }
        wodRepairFerryProgress(t,dt);
    }
    if(transports.length)gameData.unitSpatialGrid=buildUnitSpatialGrid();
    wodAiStepFerries(transports,dt); // the AI's crossings and boarding (js/ai/navy.js)
}
function wodSendTransportCommand(kind,unit,transport,goal) {
    if(gameData.mp?.enabled&&!gameData.mp.isHost)return wodMpSendCmd({kind,uid:unit?.uid,transportUid:transport?.uid,x:goal?.x,y:goal?.y});
    return kind==='boardTransport'?wodOrderBoardTransport(unit,transport):wodOrderUnloadTransport(transport,goal);
}
function wodTransportBoardSelected() {
    const units=getMovableSelectedUnits().filter(u=>!wodIsNavalUnit(u));let n=0;
    const boats=gameData.entities.filter(t=>t.owner===wodLocalPlayerOwner()&&t.type==='transport'&&t.hp>0&&!t.cargo&&!t.pickupUid);
    for(const u of units){boats.sort((a,b)=>wodAiDist2(a.x,a.y,u.x,u.y)-wodAiDist2(b.x,b.y,u.x,u.y));const t=boats.shift();if(t&&wodSendTransportCommand('boardTransport',u,t))n++;}
    showNotification(n?'Boarding transports':'No empty transport with a reachable shore',n?'info':'warning',n?{at:units[0],quick:true}:null);
}
function wodTransportUnloadSelected() {
    let n=0,first=null;for(const t of getMovableSelectedUnits())if(t.type==='transport'&&t.cargo&&wodSendTransportCommand('unloadTransport',null,t)){n++;first=first||t;}
    showNotification(n?'Unloading at the nearest clear shore':'No accessible landing site',n?'info':'warning',n?{at:first,quick:true}:null);
}
function wodSyncTransportControls() {
    const card=document.getElementById('infoCard');if(!card)return;
    let row=document.getElementById('wodTransportControls');
    if(!row){row=document.createElement('div');row.id='wodTransportControls';row.setAttribute('aria-label','Transport orders');row.innerHTML='<span data-transport-state></span><button type="button" class="info-order-btn" data-board-transport title="Board one land unit per transport"><span class="info-order-ico" aria-hidden="true"><svg viewBox="0 0 16 16" fill="currentColor"><path d="M1 10h14l-2 4H4zm6-9h2v5h3L8 10 4 6h3z"/></svg></span>Board</button><button type="button" class="info-order-btn" data-unload-transport title="Unload at a clear shore"><span class="info-order-ico" aria-hidden="true"><svg viewBox="0 0 16 16" fill="currentColor"><path d="M1 10h14l-2 4H4zM7 9V4H4l4-4 4 4H9v5z"/></svg></span>Unload</button>';(card.querySelector('#infoCardPage0')||card).appendChild(row);row.querySelector('[data-board-transport]').onclick=wodTransportBoardSelected;row.querySelector('[data-unload-transport]').onclick=wodTransportUnloadSelected;}
    const orders=card.querySelector('.info-mobile-orders-row');if(orders&&row.parentNode!==orders)orders.appendChild(row);
    const units=gameData.selection.filter(u=>u.owner===wodLocalPlayerOwner()&&u.hp>0&&!u.id),ship=units.length===1&&units[0].type==='transport'?units[0]:null;
    const land=units.some(u=>!wodIsNavalUnit(u)&&u.type!=='convoy'),boats=gameData.entities.filter(t=>t.owner===wodLocalPlayerOwner()&&t.type==='transport'&&t.hp>0);
    const board=row.querySelector('[data-board-transport]');board.hidden=!land||!boats.length;board.disabled=!boats.some(t=>!t.cargo&&!t.pickupUid);
    row.style.display=units.length&&(ship||land&&boats.length||units.some(u=>u.type==='transport'&&u.cargo))?'contents':'none';row.querySelector('[data-unload-transport]').hidden=!units.some(u=>u.type==='transport'&&u.cargo);
    row.querySelector('[data-transport-state]').textContent=ship?(ship.cargo?'1 / 1 · '+((ship.cargo.isGeneral?'General · ':'')+(ship.cargo.name||ship.cargo.type)):ship.pickupUid?'Boarding · 0 / 1':'Empty · 0 / 1'):'';
    if(!ship&&!units.some(u=>!wodIsNavalUnit(u)))row.style.display='none';
    card.classList.toggle('wod-has-transport-controls',row.style.display!=='none');
    const count=row.style.display==='none'?0:[...row.querySelectorAll('button')].filter(b=>!b.hidden).length;
    if(orders)orders.style.gridTemplateColumns=count?'repeat('+(5+count)+',minmax(0,1fr))':'';
    wodPositionCommandHud();
}
function createUnitAt(type, x, y, owner, opts) {
    opts = opts || {};
    // (on the shared unit shape, wodBlankUnit)
    let unit = Object.assign(wodBlankUnit(), {
        type: type, owner: owner,
        name: wodAllocateUnitName(type, owner, false),
        x: x, y: y, target: null, hp: 100, maxHp: 100, manpower: 1000, maxManpower: 1000, tanks: 0, maxTanks: 0, selected: false,
        shake: 0, activeCombatVisual: 0
    });

    if(WOD_SPECIALIST_UNITS[type]) {
        Object.assign(unit,wodSpecialistStats(type));
    } else if(type === 'transport'||type === 'supply') {
        unit.hp=unit.maxHp=50;unit.manpower=unit.maxManpower=500;unit.speed=WOD_UNIT_BASE_SPEED;unit.damage=WOD_SMALL_BOAT_DAMAGE;unit.range=WOD_UNIT_RANGE;unit.attackCooldown=2;unit.radius=16;
    } else if(type === 'light') {
        unit.speed = WOD_UNIT_BASE_SPEED; unit.damage = 8; unit.range = WOD_UNIT_RANGE; unit.attackCooldown = 2.0; unit.radius = 12;
    } else if(type === 'marine') {
        unit.speed = WOD_UNIT_BASE_SPEED; unit.damage = 8; unit.range = WOD_UNIT_RANGE; unit.attackCooldown = 2.0; unit.radius = 12;
    } else if(type === 'heavy') {
        unit.hp = 300; unit.maxHp = 300; unit.speed = WOD_UNIT_BASE_SPEED; unit.damage = 18; unit.range = WOD_UNIT_RANGE; unit.attackCooldown = 2.8; unit.radius = 16;
        unit.manpower = 1000; unit.maxManpower = 1000; unit.tanks = 500; unit.maxTanks = 500;
    } else if(['ship','transport','supply'].includes(type)) {
        unit.hp = WOD_SHIP_HP; unit.maxHp = WOD_SHIP_HP; unit.speed = WOD_UNIT_BASE_SPEED; unit.damage = WOD_SHIP_DAMAGE; unit.range = WOD_NAVAL_RANGE; unit.attackCooldown = 2.4; unit.radius = 16;
        unit.manpower = WOD_MANPOWER_SHIP; unit.maxManpower = WOD_MANPOWER_SHIP;
    }
    unit.morale = WOD_MORALE_MAX;
    unit.maxMorale = WOD_MORALE_MAX;
    unit.moraleBroken = false;
    unit.xp = 0;
    unit.kills = 0;
    unit.losses = 0;
    unit.tankKills = 0;
    unit.tankLosses = 0;
    unit.veteran = false;
    ensureUnitId(unit);
    if(type !== 'convoy' && !opts.startSpawn) unit.spawnFx = WOD_UNIT_SPAWN_FX_DUR;
    if(!['ship','transport','supply'].includes(type)) {
        let safeHex = opts.startSpawn
            ? getNearestArmyStartSpawnHex(unit, x, y, 12)
            : getNearestWalkableHexForUnit(unit, unit.x, unit.y, 10);
        if(safeHex) {
            let j = opts.startSpawn ? wodSpawnJitterRange() * 0.32 : wodSpawnJitterRange();
            unit.x = safeHex.x + (Math.random() * j * 2 - j);
            unit.y = safeHex.y + (Math.random() * j * 2 - j);
        }
    }
    if(!gameData._unitNameOrderSeq) gameData._unitNameOrderSeq = 1;
    unit._nameOrder = gameData._unitNameOrderSeq++;
    gameData.entities.push(unit);
    if(!opts.keepName) wodRenumberOwnerUnits(unit.owner);
    if(!['ship','transport','supply'].includes(type)) {
        if(opts.startSpawn) ensureStartUnitOnLandHex(unit, getNearestArmyStartSpawnHex(unit, unit.x, unit.y, 8));
        snapUnitApartFromNeighbors(unit);
        if(opts.startSpawn) ensureStartUnitOnLandHex(unit, null);
        else ensureUnitPixelOnWalkableHex(unit, 14);
    }
    if(wodIsNavalUnit(unit))snapUnitApartFromNeighbors(unit);
    if(!opts.startSpawn) {
        const field={light:'unitsBuiltLight',motorized:'unitsBuiltMotorized',mountaineer:'unitsBuiltMountaineer',marine:'unitsBuiltMarine',heavy:'unitsBuiltHeavy',ship:'unitsBuiltShip',transport:'unitsBuiltTransport',supply:'unitsBuiltSupply'}[type];
        if(field)wodRecordOwnerLifetime(owner,field,1);
    }
    return unit;
}
function spawnUnit(type, city, owner) {
    if(isCityEncircledForProduction(city)) {
        if(owner === 1) showNotification('This town is encircled and cannot recruit combat units until a route reopens.', 'warning', { at: city });
        return;
    }
    if(isCitySiegeBlockedForProduction(city)) {
        if(owner === 1) showNotification('Fighting in this town: it cannot recruit combat units until its streets are clear.', 'warning', { at: city });
        return;
    }
    let spawnHex = findSpawnHex(type, city, owner);
    if(!spawnHex) {
        if(owner === 1) showNotification(['ship','transport','supply'].includes(type) ? "No water nearby!" : "No clear spawn area near this city!", 'warning', { at: city });
        return;
    }

    let sj = wodSpawnJitterRange();
    let sx = spawnHex.x + (Math.random() * sj * 2 - sj);
    let sy = spawnHex.y + (Math.random() * sj * 2 - sj);

    if(['ship','transport','supply'].includes(type)) {
        sx = spawnHex.x;
        sy = spawnHex.y;
    }

    return createUnitAt(type, sx, sy, owner);
}
