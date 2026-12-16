// Trade: docks on the coast, the links each side keeps between its places, and the routes convoys take along them.
// Part of the game script; loaded by index.html in a fixed order (see the list there).
//
// A side's towns, working mines, brickworks and salt works, and docks are the places of its trade network. A link joins two
// of them: a road by land, planned once through the owner's land (js/resources.js wodPlanConvoyRoad), or a sea lane
// between two docks. Cargo from a site goes to the nearest town it can reach over the links, and small money convoys run
// both ways between towns that are joined, one from each town every WOD_TOWN_CONVOY_SECONDS. A convoy may pass through docks on its way (that is where it takes to the water or
// comes ashore) but never through a town or a site. So a site on an island reaches a town only through a dock on that
// island, linked by sea to a dock on the town's shore.
//
// Links are made for each side when it gains a place (wodTradeOnNodeGained): a town or a site is joined to its nearest
// town on the same land, a dock to its nearest town and by sea to the nearest dock on the same water. A site is also
// joined to the nearest dock on its land if one stands when it is built, and keeps whichever way to a town is shorter
// (wodTradeKeepShorterWay). Roads cross the bridges that stand when they are planned. Players add links in the Trade
// panel (a link stays once made; only a lost place or a road that can't be planned takes one away), and may pay to
// plan a road again through the
// land they hold now (wodTradeReroute), keeping clear of the front and of enemy troops; for a site's road that plans
// its whole way again, so bridges and docks built since are used (wodTradeRerouteSite). Nothing else changes a road
// because a bridge or dock was built (2026-12-08, the user's rule).
//
// The admiralty is the town building kept under the old harbor key ('harbor', city.hasHarbor). It lets its side train
// warships, transports and supply ships, which are trained at docks (js/production.js), and lets its own town train marines
// (at docks until 2026-12-13, when the player asked for them in the admiralty's town). A dock changes hands
// with its tile; it is never destroyed.

const WOD_PRICE_DOCK = 1500;
const WOD_TRADE_REROUTE_PRICE = 2000;
// (docks stand at least this many tiles apart)
const WOD_DOCK_SPACING = 3;
// (a dock this close to a town is that town's naval yard for the computer and for a click on the town)
const WOD_DOCK_TOWN_CELLS = 7;
const WOD_TRADE_RETRY_SECONDS = 60;
const WOD_TRADE_LOG_SECONDS = 300;
/** The top bar, its breakdowns and the Trade panel show what convoys delivered over this many seconds. */
const WOD_TRADE_RATE_SECONDS = 60;
const WOD_TRADE_MAX_LINKS = 160;
WOD_BUILD_LUMBER.dock = 300;
WOD_PRODUCTION_SECONDS.dock = 45;

function wodIsDockMode(mode) { return mode === 'ship' || mode === 'transport' || mode === 'supply'; }
function wodTradeClock() { return gameData._aiEconomyClock || 0; }
function wodCellDist(a, b) { return Math.hypot(a.q - b.q, a.r - b.r); }

// ---------- docks ----------
function wodDocks() { return gameData.docks || (gameData.docks = []); }
function wodDockById(id) {
    for(const d of gameData.docks || []) if(d.id === id) return d;
    return null;
}
function wodDockAtHex(q, r) {
    for(const d of gameData.docks || []) if(d.q === q && d.r === r) return d;
    return null;
}
function wodOwnerDocks(owner) { return (gameData.docks || []).filter(d => d.owner === owner); }
function wodOwnerHasAdmiralty(owner) { return gameData.cities.some(c => c.owner === owner && c.hasHarbor); }
/** The open water beside a dock, where its ships are launched and its sea lanes start. */
function wodDockWaterHex(dock) {
    const h = dock && wodHexAt(dock.q, dock.r);
    if(!h) return null;
    let best = null, bd = Infinity;
    for(const n of getNeighborHexes(h)) {
        if(!n || !wodIsOpenWaterHex(n)) continue;
        const d = (n.x - h.x) ** 2 + (n.y - h.y) ** 2;
        if(d < bd) { bd = d; best = n; }
    }
    return best;
}
function wodDockPlacementError(hex, owner, opts = {}) {
    if(!hex) return 'Choose a tile on your coast.';
    if(isWaterHex(hex) || isBridgeHex(hex)) return 'Docks go on the shore, not on the water.';
    if(hex.owner !== owner) return 'Docks go on your own land.';
    if(hex.type === 'mountain' || !isClaimableLand(hex)) return 'Docks cannot go on mountains.';
    if(!getNeighborHexes(hex).some(n => n && wodIsOpenWaterHex(n))) return 'A dock needs open water next to its tile.';
    if(gameData.cities.some(c => c.q === hex.q && c.r === hex.r)) return 'Docks go beside a town, not on its center.';
    if(wodSiteAtHex(hex.q, hex.r) || fortAtHexKey(hex.q, hex.r) || (gameData.hospitals || []).some(p => p.q === hex.q && p.r === hex.r))
        return 'A structure already occupies this tile.';
    const near = d => wodCellDist(d, hex) < WOD_DOCK_SPACING;
    if((gameData.docks || []).some(near) || (gameData.constructionJobs || []).some(j => j.mode === 'dock' && near(j)))
        return 'Too close to another dock. Leave two tiles between docks.';
    if(!opts.prepaid) {
        if(owner === 1 && gameData._campaignRun && !gameData._campaignRun.battleLive) return 'Begin the battle before recruiting or building.';
        if(!wodOwnerPlans(owner) && Math.floor(wodPlayerTreasury(owner)) < WOD_PRICE_DOCK) return 'Not enough money for a dock: needs $' + formatFullCount(WOD_PRICE_DOCK) + '.';
        if(!wodOwnerPlans(owner) && !wodHasLumberFor(owner, 'dock')) return wodLumberShortText('dock', owner);
    }
    return null;
}
/** Pays for a dock and puts it up on `hex` (45 seconds). False when it may not go there. */
function wodQueueDockBuild(hex, owner) {
    if(wodDockPlacementError(hex, owner)) return false;
    const lumber = wodBuildLumberCost('dock'), pay = wodPayOrPlan(owner, WOD_PRICE_DOCK, lumber);
    if(!pay) { if(owner === wodLocalPlayerOwner()) showNotification(WOD_PLAN_FULL_TEXT); return false; }
    return wodQueueProduction('dock', owner, Object.assign({ q: hex.q, r: hex.r, x: hex.x, y: hex.y, lumber }, pay));
}
function wodDockName(hex) {
    let town = null, bd = Infinity;
    for(const c of gameData.cities) {
        const d = (c.x - hex.x) ** 2 + (c.y - hex.y) ** 2;
        if(d < bd) { bd = d; town = c; }
    }
    // (generated names stay English, like town names)
    const base = (town && town.name ? town.name : 'Coast') + ' dock';
    let name = base, n = 1;
    while((gameData.docks || []).some(d => d.name === name)) name = base + ' ' + (++n);
    return name;
}
/** A finished dock on job's tile (js/production.js wodUpdateConstruction). opts.quiet: no record (a map's old harbor). */
function wodCompleteDock(job, opts = {}) {
    const hex = wodHexAt(job.q, job.r);
    if(!hex || hex.owner !== job.owner) return false;
    if(wodDockAtHex(hex.q, hex.r)) return true;
    let id;
    do { gameData.dockSeq = (gameData.dockSeq | 0) + 1; id = 'dock-' + gameData.dockSeq; } while(wodDockById(id));
    wodDocks().push({ id, q: hex.q, r: hex.r, x: hex.x, y: hex.y, owner: job.owner, isDock: true, name: wodDockName(hex) });
    if(!opts.quiet) wodRecordOwnerLifetime(job.owner, 'harborsBuilt', 1);
    wodTradeBump();
    return true;
}
/** A dock goes to whoever takes its tile, with no damage. Ships being built there are lost. */
function wodSyncDockCaptures() {
    for(const d of gameData.docks || []) {
        const h = wodHexAt(d.q, d.r);
        if(!h || !(h.owner > 0) || h.owner === d.owner || !wodIsHostileOwner(h.owner, d.owner)) continue;
        const was = d.owner;
        d.owner = h.owner;
        const jobs = gameData.constructionJobs || [];
        for(let i = jobs.length - 1; i >= 0; i--) if(jobs[i].cq === d.q && jobs[i].cr === d.r) jobs.splice(i, 1);
        const lo = wodLocalPlayerOwner();
        if(was === lo) showNotification('The enemy took ' + d.name + '. Retake the shore to get it back.', 'warning', { at: d });
        else if(d.owner === lo) showNotification('You took ' + d.name + '. It is yours now.', 'success', { at: d });
        wodTradeBump();
    }
}
/** True while a dock may not train: its tile lost or cut off, or armed enemies close by. */
function wodDockProductionBlocked(dock) {
    const h = wodHexAt(dock.q, dock.r);
    if(!h || h.owner !== dock.owner) return true;
    if(typeof wodGetHexEncirclementState === 'function' && wodGetHexEncirclementState(h)) return true;
    const reach = (gameData.hexRadius || 20) * 2.2;
    for(const u of gameData.entities) {
        if(u.hp <= 0 || u.type === 'convoy' || !((u.damage || 0) > 0) || wodIsSmallBoat(u) || !wodIsHostileOwner(u.owner, dock.owner)) continue;
        if(Math.abs(u.x - dock.x) < reach && Math.abs(u.y - dock.y) < reach && Math.hypot(u.x - dock.x, u.y - dock.y) < reach) return true;
    }
    return false;
}
function wodDockEligibleForMode(dock, mode, owner) {
    if(!dock || dock.owner !== owner || !wodIsDockMode(mode)) return false;
    if(owner === 1 && gameData._campaignRun && !gameData._campaignRun.battleLive) return false;
    if(wodCityProductionJob(dock) || wodDockProductionBlocked(dock) || !wodOwnerHasAdmiralty(owner)) return false;
    const cost = getUnitCost(mode);
    if(wodPlayerTreasury(owner) < cost.money || wodPlayerMpPool(owner) < cost.manpower) return false;
    return !!findSpawnHex(mode, dock, owner);
}
function wodDockBlockReason(dock, mode, owner) {
    if(!dock || dock.owner !== owner) return 'Choose one of your docks.';
    if(!wodOwnerHasAdmiralty(owner)) return 'Build an admiralty in one of your towns first. It lets your docks train ships.';
    const job = wodCityProductionJob(dock);
    if(job) return 'This dock is busy: ' + wodProductionLabel(job.mode) + ' · ' + Math.ceil(job.remaining) + 's remaining.';
    if(wodDockProductionBlocked(dock)) return 'This dock is under attack or cut off. Training pauses until it is safe.';
    const cost = getUnitCost(mode), money = Math.floor(wodPlayerTreasury(owner)), mp = Math.floor(wodPlayerMpPool(owner));
    if(money < cost.money) return 'Not enough money to train ' + wodProductionLabel(mode).toLowerCase() + ': needs $' + formatFullCount(cost.money) + ' (you have $' + formatFullCount(money) + ').';
    if(mp < cost.manpower) return 'Not enough manpower to train ' + wodProductionLabel(mode).toLowerCase() + ': needs ' + formatPeople(cost.manpower) + ' MP (you have ' + formatPeople(mp) + ' MP).';
    return 'No clear water next to this dock.';
}
/** A town's docks (its own side's, within WOD_DOCK_TOWN_CELLS), nearest first. */
function wodTownDocks(city, owner) {
    owner = owner == null ? city.owner : owner;
    const out = [];
    for(const d of gameData.docks || []) if(d.owner === owner && wodCellDist(d, city) <= WOD_DOCK_TOWN_CELLS) out.push(d);
    if(out.length > 1) out.sort((a, b) => wodCellDist(a, city) - wodCellDist(b, city));
    return out;
}
/** True when a town can send out ships: its side has an admiralty and the town has a dock. */
function wodTownHasYard(city, owner) {
    owner = owner == null ? city.owner : owner;
    return wodOwnerHasAdmiralty(owner) && wodTownDocks(city, owner).length > 0;
}
/** The town's first dock that can train `mode` now (any of its docks when mode is null). */
function wodTownDockFor(city, mode, owner) {
    for(const d of wodTownDocks(city, owner)) if(!mode || wodDockEligibleForMode(d, mode, owner)) return d;
    return null;
}
/** The best free coastal tile for a dock near a town (the computer's choice, and old maps' harbors). */
function wodDockSpotNear(place, owner, cells = WOD_DOCK_TOWN_CELLS - 1, filter) {
    let best = null, bd = Infinity;
    for(const p of getHexesInRadius(place.q, place.r, cells)) {
        const h = wodHexAt(p.q, p.r);
        if(!h || h.owner !== owner || isWaterHex(h) || wodDockPlacementError(h, owner, { prepaid: true })) continue;
        if(filter && !filter(h)) continue;
        const d = wodCellDist(h, place);
        if(d < bd) { bd = d; best = h; }
    }
    return best;
}
/** A town whose admiralty was not built in this match (a map or mission made before docks, an older save, a script)
 *  gets one dock beside it, once, if its owner holds a free tile of coast there. One built in play never does
 *  (js/production.js marks it). */
function wodEnsureDocksFromHarbors() {
    for(const c of gameData.cities) {
        if(!c.hasHarbor || c._admiraltyDocked || !(c.owner > 0)) continue;
        c._admiraltyDocked = true;
        if(wodTownDocks(c, c.owner).length) continue;
        const h = wodDockSpotNear(c, c.owner);
        if(h) wodCompleteDock({ q: h.q, r: h.r, owner: c.owner }, { quiet: true });
    }
}
function wodPickDockAt(worldPos, owner) {
    const r2 = ((gameData.hexRadius || 20) * 1.1) ** 2;
    let best = null, bd = r2;
    for(const d of gameData.docks || []) {
        if(owner != null && d.owner !== owner) continue;
        const dd = (d.x - worldPos.x) ** 2 + (d.y - worldPos.y) ** 2;
        if(dd < bd) { bd = dd; best = d; }
    }
    return best;
}
function beginDockBuild() { enterBuildPlacementMode('dock'); }
function wodHandleDockPlacementClick(worldPos) {
    const owner = wodLocalPlayerOwner(), hex = getNearestHexToPoint(worldPos.x, worldPos.y);
    const error = wodDockPlacementError(hex, owner);
    if(error) { showNotification(error); return true; }
    if(gameData.mp?.enabled && !gameData.mp.isHost) {
        if(wodMpSendCmd({ kind: 'build', mode: 'dock', hq: hex.q, hr: hex.r })) exitBuildPlacementMode();
        return true;
    }
    if(wodQueueDockBuild(hex, owner)) exitBuildPlacementMode();
    return true;
}
/** True when `owner` has a tile a dock may go on (for the build button). */
function wodOwnerHasDockSpot(owner) {
    for(const h of gameData.hexList || []) if(h.owner === owner && !wodDockPlacementError(h, owner, { prepaid: true })) return true;
    return false;
}

// ---------- the places of the network ----------
let wodTradeIdx = null;
function wodTradeIndex() {
    const c = gameData.cities || [], s = gameData.resourceSites || [], d = gameData.docks || [];
    const sig = c.length + ':' + s.length + ':' + d.length;
    if(wodTradeIdx && wodTradeIdx.c === c && wodTradeIdx.s === s && wodTradeIdx.d === d && wodTradeIdx.sig === sig) return wodTradeIdx.map;
    const map = new Map();
    for(const x of c) { const key = 'c:' + convoyCityKey(x); map.set(key, { key, kind: 'c', obj: x }); }
    for(const x of s) { const key = 's:' + x.id; map.set(key, { key, kind: 's', obj: x }); }
    for(const x of d) { const key = 'd:' + x.id; map.set(key, { key, kind: 'd', obj: x }); }
    wodTradeIdx = { c, s, d, sig, map };
    return map;
}
function wodTradeNode(key) { return key ? wodTradeIndex().get(key) || null : null; }
function wodTradeNodeOwner(n) { return !n ? 0 : n.kind === 's' ? (n.obj.built | 0) : (n.obj.owner | 0); }
function wodTradeKeyOfCity(c) { return 'c:' + convoyCityKey(c); }
function wodTradeNearestTownName(x, y) {
    let best = null, bd = Infinity;
    for(const c of gameData.cities) { const d = (c.x - x) ** 2 + (c.y - y) ** 2; if(d < bd) { bd = d; best = c; } }
    return best && best.name ? best.name : '';
}
/** A place's name for lists: the town's name, "Mine near Arden", the dock's name. */
function wodTradeNodeName(n) {
    if(!n) return '?';
    if(n.kind === 'c') return n.obj.name || 'Town';
    if(n.kind === 'd') return n.obj.name || 'Dock';
    const def = wodSiteDef(n.obj.kind), town = wodTradeNearestTownName(n.obj.x, n.obj.y);
    const what = def ? def.building : 'Site';
    return town ? what + ' near ' + town : what;
}
/** Your town, working site or dock nearest a point on the map (within about a tile), as a place. */
function wodTradeNodeAt(worldPos, owner) {
    const r2 = ((gameData.hexRadius || 20) * 1.25) ** 2;
    let best = null, bd = r2;
    for(const n of wodTradeIndex().values()) {
        if(wodTradeNodeOwner(n) !== owner) continue;
        const d = (n.obj.x - worldPos.x) ** 2 + (n.obj.y - worldPos.y) ** 2;
        if(d < bd) { bd = d; best = n; }
    }
    return best;
}

// ---------- land and water ----------
let wodLandmassCache = null;
/** Which piece of land a tile is on (bridges join pieces), or -1 for water. */
function wodLandmassOf(hex) {
    if(!hex) return -1;
    const rev = (gameData._landGeometryRevision || 0) + '|' + ((gameData.bridges || []).length);
    if(!wodLandmassCache || wodLandmassCache.hexes !== gameData.hexes || wodLandmassCache.rev !== rev) {
        const id = new Map();
        const land = h => !!h && (!isWaterHex(h) || isBridgeHex(h));
        let n = 0;
        for(const h of gameData.hexList || []) {
            if(!land(h)) continue;
            const k = getHexKey(h);
            if(id.has(k)) continue;
            id.set(k, ++n);
            const queue = [h];
            for(let i = 0; i < queue.length; i++) {
                for(const nb of getNeighborHexes(queue[i])) {
                    if(!land(nb)) continue;
                    const nk = getHexKey(nb);
                    if(id.has(nk)) continue;
                    id.set(nk, n); queue.push(nb);
                }
            }
        }
        wodLandmassCache = { hexes: gameData.hexes, rev, id };
    }
    return wodLandmassCache.id.get(getHexKey(hex)) || -1;
}
function wodTradeNodeLand(n) { return n ? wodLandmassOf(wodHexAt(n.obj.q, n.obj.r)) : -1; }
function wodDocksShareWater(a, b) {
    const wa = wodDockWaterHex(a), wb = wodDockWaterHex(b);
    if(!wa || !wb) return false;
    const region = wodNavalWaterRegionKeys({ type: 'convoy', convoySeaRoute: true, owner: a.owner, x: wa.x, y: wa.y }, wa);
    return !!region && region.has(getHexKey(wb));
}

// ---------- links ----------
function wodTradeLinks() { return gameData.tradeLinks || (gameData.tradeLinks = []); }
function wodTradeBump() { gameData.tradeVer = (gameData.tradeVer | 0) + 1; }
function wodTradePairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
function wodTradeLinkById(id) {
    for(const l of gameData.tradeLinks || []) if(l.id === id) return l;
    return null;
}
function wodTradeLinkBetween(owner, a, b) {
    const k = wodTradePairKey(a, b);
    for(const l of gameData.tradeLinks || []) if(l.owner === owner && wodTradePairKey(l.a, l.b) === k) return l;
    return null;
}
/** Why `owner` may not link places a and b (node keys), or null. */
function wodTradeLinkError(owner, a, b) {
    const na = wodTradeNode(a), nb = wodTradeNode(b);
    if(!na || !nb) return 'Choose two of your towns, mines, brickworks, salt works or docks.';
    if(a === b) return 'Choose two different places.';
    if(wodTradeNodeOwner(na) !== owner || wodTradeNodeOwner(nb) !== owner) return 'Both places must be yours.';
    if(na.kind === 's' && nb.kind === 's') return 'Link a mine, brickworks or salt works to a town or a dock.';
    if(wodTradeLinkBetween(owner, a, b)) return 'These two places are already linked.';
    if(na.kind === 'd' && nb.kind === 'd') {
        if(!wodDocksShareWater(na.obj, nb.obj)) return 'These docks are on different waters.';
    } else if(wodTradeNodeLand(na) !== wodTradeNodeLand(nb)) {
        return 'These places are on different land. Build a dock on each shore and link the docks.';
    }
    if((gameData.tradeLinks || []).filter(l => l.owner === owner).length >= WOD_TRADE_MAX_LINKS) return 'You have the most trade links you can keep.';
    return null;
}
function wodAddTradeLink(owner, a, b, opts = {}) {
    if(wodTradeLinkError(owner, a, b)) return null;
    const na = wodTradeNode(a), nb = wodTradeNode(b);
    let id;
    do { gameData.tradeLinkSeq = (gameData.tradeLinkSeq | 0) + 1; id = 'tl-' + gameData.tradeLinkSeq; } while(wodTradeLinkById(id));
    const link = { id, owner, a, b, sea: na.kind === 'd' && nb.kind === 'd', auto: !!opts.auto, hexes: null, pts: null, back: null, len: 0,
        at: wodTradeClock(), fail: null, passed: 0, captured: 0, caps: [], reroutes: 0 };
    wodTradeLinks().push(link);
    wodTradeBump();
    return link;
}
/** Takes a link away (a road that could not be planned, or a site's longer way). Players can't remove links. */
function wodRemoveTradeLink(link) {
    const list = gameData.tradeLinks, i = list ? list.indexOf(link) : -1;
    if(i < 0) return false;
    list.splice(i, 1);
    if(gameData._tradeHighlight === link.id) gameData._tradeHighlight = null;
    wodTradeBump();
    return true;
}
function wodTradeLineLength(pts) {
    let n = 0;
    for(let i = 1; i < pts.length; i++) n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return n;
}
function wodTradeLinkPlanned(l) { return !!(l && (l.pts && l.hexes || l.plan === 1)); }
/** Plans a link's road or sea lane on the map as it is now. rule 'safe' (a paid re-route) keeps clear of the front and
 *  of enemy troops where the owner's land allows. False when there is none. */
function wodTradePlanLink(link, rule) {
    const na = wodTradeNode(link.a), nb = wodTradeNode(link.b);
    if(!na || !nb) return false;
    const owner = link.owner;
    if(link.sea) {
        const wa = wodDockWaterHex(na.obj), wb = wodDockWaterHex(nb.obj);
        const path = !wa || !wb ? [] : getHexKey(wa) === getHexKey(wb) ? [wa] : wodPlanConvoyRoad(owner, wa, wb, 'own', true);
        if(!path.length) return false;
        const pts = [[na.obj.x, na.obj.y]].concat(path.map(h => [h.x, h.y]), [[nb.obj.x, nb.obj.y]]);
        link.hexes = path.map(getHexKey); link.pts = pts; link.back = pts.slice().reverse(); link.len = wodTradeLineLength(pts);
        return true;
    }
    const start = wodHexAt(na.obj.q, na.obj.r), dest = wodHexAt(nb.obj.q, nb.obj.r);
    if(!start || !dest) return false;
    let path = [];
    for(const r of rule === 'safe' ? ['safe', 'own', 'direct'] : ['own', 'direct']) {
        path = wodPlanConvoyRoad(owner, start, dest, r, false);
        if(path.length) break;
    }
    if(!path.length) return false;
    const rev = path.slice().reverse();
    link.hexes = path.map(getHexKey);
    link.pts = wodConvoyRoadLine(owner, path, na.obj.x, na.obj.y) || path.map(h => [h.x, h.y]);
    link.back = wodConvoyRoadLine(owner, rev, nb.obj.x, nb.obj.y) || rev.map(h => [h.x, h.y]);
    link.len = wodTradeLineLength([[na.obj.x, na.obj.y]].concat(link.pts));
    return true;
}
/** A link whose road could not be planned. A player's own link goes with a note; a link made for them is tried again
 *  a minute later. */
function wodTradeLinkFailed(link) {
    const na = wodTradeNode(link.a), nb = wodTradeNode(link.b);
    if(!link.auto && link.owner === wodLocalPlayerOwner()) {
        const an = wodTradeNodeName(na), bn = wodTradeNodeName(nb);
        showNotification(link.sea ? 'No sea lane between ' + an + ' and ' + bn + '.' : 'No road through your land between ' + an + ' and ' + bn + '.', 'warning', { at: na && na.obj });
    }
    const failed = gameData.tradeFailed || (gameData.tradeFailed = {});
    failed[wodTradePairKey(link.a, link.b)] = wodTradeClock();
    wodRemoveTradeLink(link);
}
/** True while a link can carry convoys. A road with a bridge gone is planned again. */
function wodTradeLinkUsable(link) {
    if(!link.hexes || !link.pts || !link.back) return false;
    if(link.sea) return true;
    const cells = [];
    for(const k of link.hexes) {
        const h = gameData.hexes[k];
        if(!h) { link.hexes = link.pts = link.back = null; wodTradeBump(); return false; }
        cells.push(h);
    }
    if(wodPathCrossesOpenWater(cells)) { link.hexes = link.pts = link.back = null; wodTradeBump(); return false; }
    return true;
}
/** Plans one link a frame. */
function wodStepTradeLinkPlanning() {
    if(gameData._wodRoadPlanFrameDone || !wodCanSpendPf()) return;
    for(const link of gameData.tradeLinks || []) {
        if(link.hexes) continue;
        gameData._wodRoadPlanFrameDone = true;
        if(wodTradePlanLink(link)) { link.fail = null; wodTradeBump(); }
        else wodTradeLinkFailed(link);
        return;
    }
}
/** A link made for a side (not one that failed lately). */
function wodTradeAutoLink(owner, a, b) {
    if(!a || !b || a === b || wodTradeLinkBetween(owner, a, b)) return null;
    const failed = gameData.tradeFailed && gameData.tradeFailed[wodTradePairKey(a, b)];
    if(failed != null && wodTradeClock() - failed < WOD_TRADE_RETRY_SECONDS) return null;
    return wodAddTradeLink(owner, a, b, { auto: true });
}
/** The links made when a side gains a place. */
function wodTradeOnNodeGained(owner, key) {
    const n = wodTradeNode(key);
    if(!n || wodTradeNodeOwner(n) !== owner) return;
    const land = wodTradeNodeLand(n);
    const nearestOnLand = list => {
        let best = null, bd = Infinity;
        for(const o of list) {
            if(o.key === key || wodTradeNodeOwner(o) !== owner || wodTradeNodeLand(o) !== land) continue;
            const d = (o.obj.x - n.obj.x) ** 2 + (o.obj.y - n.obj.y) ** 2;
            if(d < bd) { bd = d; best = o.key; }
        }
        return best;
    };
    const all = [...wodTradeIndex().values()], towns = all.filter(o => o.kind === 'c'), docks = all.filter(o => o.kind === 'd');
    if(n.kind === 'c') { wodTradeAutoLink(owner, key, nearestOnLand(towns)); return; }
    if(n.kind === 's') {
        // (its nearest town on its land, and its nearest dock there too if one stands now: by sea the way to a town can
        // be shorter than the road. Once both are planned the shorter is kept, wodTradeKeepShorterWay. A bridge or dock
        // built later changes nothing until the site's road is re-routed, wodTradeRerouteSite.)
        const t = nearestOnLand(towns), d = nearestOnLand(docks);
        const lt = t ? wodTradeAutoLink(owner, key, t) : null, ld = d ? wodTradeAutoLink(owner, key, d) : null;
        if(lt && ld) lt.pick = ld.pick = wodTradeClock() || 1e-3;
        return;
    }
    // a dock: by land to its town, and by sea to the nearest dock on the same water
    const t = nearestOnLand(towns);
    if(t) wodTradeAutoLink(owner, key, t);
    else {
        // (an island with no town of ours: its sites ship from this dock)
        for(const s of all) {
            if(s.kind !== 's' || wodTradeNodeOwner(s) !== owner || wodTradeNodeLand(s) !== land) continue;
            if(!(gameData.tradeLinks || []).some(l => l.owner === owner && (l.a === s.key || l.b === s.key))) wodTradeAutoLink(owner, s.key, key);
        }
    }
    let best = null, bd = Infinity;
    for(const o of docks) {
        if(o.key === key || o.obj.owner !== owner || !wodDocksShareWater(n.obj, o.obj)) continue;
        const d = (o.obj.x - n.obj.x) ** 2 + (o.obj.y - n.obj.y) ** 2;
        if(d < bd) { bd = d; best = o.key; }
    }
    if(best) wodTradeAutoLink(owner, key, best);
}
/** Keeps a side's towns joined: towns on the same land that no links join get a road between the nearest two. */
function wodTradeJoinTowns(owner) {
    const towns = gameData.cities.filter(c => c.owner === owner);
    if(towns.length < 2) return;
    const parent = new Map(), find = k => { while(parent.has(k) && parent.get(k) !== k) k = parent.get(k); return k; };
    const join = (a, b) => { const ra = find(a), rb = find(b); if(ra !== rb) parent.set(ra, rb); };
    for(const l of gameData.tradeLinks || []) {
        if(l.owner !== owner || l.a[0] === 's' || l.b[0] === 's') continue;
        if(!parent.has(l.a)) parent.set(l.a, l.a);
        if(!parent.has(l.b)) parent.set(l.b, l.b);
        join(l.a, l.b);
    }
    const keys = towns.map(wodTradeKeyOfCity);
    for(const k of keys) if(!parent.has(k)) parent.set(k, k);
    const lands = towns.map(c => wodLandmassOf(wodHexAt(c.q, c.r)));
    for(let guard = 0; guard < towns.length; guard++) {
        let best = null, bd = Infinity;
        for(let i = 0; i < towns.length; i++) for(let j = i + 1; j < towns.length; j++) {
            if(lands[i] !== lands[j] || lands[i] < 0 || find(keys[i]) === find(keys[j])) continue;
            const failed = gameData.tradeFailed && gameData.tradeFailed[wodTradePairKey(keys[i], keys[j])];
            if(failed != null && wodTradeClock() - failed < WOD_TRADE_RETRY_SECONDS) continue;
            const d = (towns[i].x - towns[j].x) ** 2 + (towns[i].y - towns[j].y) ** 2;
            if(d < bd) { bd = d; best = [i, j]; }
        }
        if(!best) return;
        wodTradeAutoLink(owner, keys[best[0]], keys[best[1]]);
        join(keys[best[0]], keys[best[1]]);
    }
}
/** A side's sites left with no link, and docks missing their road or sea lane, get the links a place just gained
 *  would: after the town they were linked to is lost, or a minute after a road could not be planned. */
function wodTradeRelinkLoose(owner) {
    const has = new Map();
    for(const l of gameData.tradeLinks || []) {
        if(l.owner !== owner) continue;
        for(const k of [l.a, l.b]) { const f = has.get(k) || {}; if(l.sea) f.sea = true; else f.land = true; has.set(k, f); }
    }
    for(const n of wodTradeIndex().values()) {
        if(n.kind === 'c' || wodTradeNodeOwner(n) !== owner) continue;
        const f = has.get(n.key);
        if(n.kind === 's' ? !f : !(f && f.land && f.sea)) wodTradeOnNodeGained(owner, n.key);
    }
}

// ---------- a site's way: by road, or by a dock ----------
// (a way through a dock is kept only when it is this much shorter than the road: convoys load and unload there)
const WOD_TRADE_DOCK_WAY_SHARE = 0.9;
/** The node key of a link's site end, or null. */
function wodTradeLinkSiteKey(l) { return l.a[0] === 's' ? l.a : l.b[0] === 's' ? l.b : null; }
/** True while a site's ways are still being weighed (wodTradeSettleSiteWays): it sends nothing until then. */
function wodTradeSitePending(site) {
    const key = 's:' + site.id;
    return (gameData.tradeLinks || []).some(l => l.pick && (l.a === key || l.b === key));
}
/** Of a site's links in `picks`, keeps the one that starts its shortest way to a town (a dock's only when it is clearly
 *  shorter than the best road straight to a town) and takes the other picks away. Links a player made stay. */
function wodTradeKeepShorterWay(owner, siteKey, picks) {
    const routes = wodTradeRoutesFrom(owner, siteKey), bestBy = new Map();
    for(const m of [routes.land, routes.sea]) for(const r of m.values()) {
        const first = r.legs.length ? r.legs[0].link : null;
        if(first && (!bestBy.has(first) || r.len < bestBy.get(first).len)) bestBy.set(first, r);
    }
    const toDock = l => { const other = l.a === siteKey ? l.b : l.a; return other[0] === 'd'; };
    let road = null, dock = null;
    for(const l of picks) {
        const r = bestBy.get(l);
        if(!r) continue;
        if(toDock(l)) { if(!dock || r.len < bestBy.get(dock).len) dock = l; }
        else if(!road || r.len < bestBy.get(road).len) road = l;
    }
    const keep = dock && (!road || bestBy.get(dock).len < bestBy.get(road).len * WOD_TRADE_DOCK_WAY_SHARE) ? dock : road;
    for(const l of picks) {
        l.pick = 0;
        if(keep && l !== keep && l.auto) wodRemoveTradeLink(l);
    }
    wodTradeBump();
    return keep;
}
/** Sites given both a road to a town and one to a dock keep the shorter way once every road of their side is planned
 *  (or after half a minute, whatever is planned by then). */
function wodTradeSettleSiteWays() {
    const links = gameData.tradeLinks || [];
    if(!links.some(l => l.pick)) return;
    const bySite = new Map();
    for(const l of links) {
        const key = l.pick && wodTradeLinkSiteKey(l);
        if(!key) continue;
        const list = bySite.get(key);
        if(list) list.push(l); else bySite.set(key, [l]);
    }
    const now = wodTradeClock();
    for(const [key, picks] of bySite) {
        const owner = picks[0].owner, since = Math.min(...picks.map(l => l.pick));
        if(now - since < 30 && now >= since && links.some(l => l.owner === owner && !wodTradeLinkPlanned(l))) continue;
        wodTradeKeepShorterWay(owner, key, picks);
    }
}

// ---------- routes ----------
let wodTradeGraphCache = new Map();
function wodTradeGraph(owner) {
    const ver = gameData.tradeVer | 0, hit = wodTradeGraphCache.get(owner);
    if(hit && hit.ver === ver && hit.links === gameData.tradeLinks) return hit.adj;
    const adj = new Map(), add = (k, e) => { const list = adj.get(k); if(list) list.push(e); else adj.set(k, [e]); };
    for(const l of gameData.tradeLinks || []) {
        if(l.owner !== owner || !wodTradeLinkPlanned(l)) continue;
        if(wodTradeNodeOwner(wodTradeNode(l.a)) !== owner || wodTradeNodeOwner(wodTradeNode(l.b)) !== owner) continue;
        const len = Math.max(1, l.len || 1);
        add(l.a, { link: l, to: l.b, len });
        add(l.b, { link: l, to: l.a, len });
    }
    wodTradeGraphCache.set(owner, { ver, links: gameData.tradeLinks, adj });
    return adj;
}
let wodTradeRouteCache = { ver: -1, links: null, map: new Map() };
/** The routes from a place to every town it reaches over `owner`'s links, passing only through docks:
 *  { land: Map(town key -> route), sea: Map(town key -> route) }, the shortest by land alone and the shortest with a sea
 *  lane. A route is { to, len, sea, legs: [{ link, from }] }. */
function wodTradeRoutesFrom(owner, fromKey) {
    const ver = gameData.tradeVer | 0;
    if(wodTradeRouteCache.ver !== ver || wodTradeRouteCache.links !== gameData.tradeLinks) wodTradeRouteCache = { ver, links: gameData.tradeLinks, map: new Map() };
    const ck = owner + '|' + fromKey, hit = wodTradeRouteCache.map.get(ck);
    if(hit) return hit;
    const adj = wodTradeGraph(owner), out = { land: new Map(), sea: new Map() };
    const start = fromKey + '#0', dist = new Map([[start, 0]]), prev = new Map(), done = new Set(), open = [start];
    while(open.length) {
        let bi = 0;
        for(let i = 1; i < open.length; i++) if(dist.get(open[i]) < dist.get(open[bi])) bi = i;
        const state = open[bi];
        open[bi] = open[open.length - 1]; open.pop();
        if(done.has(state)) continue;
        done.add(state);
        const cut = state.lastIndexOf('#'), node = state.slice(0, cut), viaSea = state.slice(cut + 1) === '1';
        // (a route never comes back through the place it started from)
        if(node === fromKey && state !== start) continue;
        if(node !== fromKey) {
            if(node[0] === 'c') {
                const legs = [];
                for(let s = state; prev.has(s);) { const p = prev.get(s); legs.push({ link: p.link, from: p.node }); s = p.state; }
                legs.reverse();
                (viaSea ? out.sea : out.land).set(node, { to: node, len: dist.get(state), sea: viaSea, legs });
                continue;
            }
            if(node[0] !== 'd') continue;
        }
        for(const e of adj.get(node) || []) {
            const next = e.to + '#' + (viaSea || e.link.sea ? '1' : '0'), d = dist.get(state) + e.len;
            if(d < (dist.has(next) ? dist.get(next) : Infinity)) { dist.set(next, d); prev.set(next, { state, node, link: e.link }); open.push(next); }
        }
    }
    wodTradeRouteCache.map.set(ck, out);
    return out;
}
/** The way a site's cargo goes: to its nearest town over the links, or null. */
function wodTradeSiteRoute(site) {
    const owner = site.built | 0;
    if(!owner || wodTradeSitePending(site)) return null;
    const r = wodTradeRoutesFrom(owner, 's:' + site.id);
    let best = null;
    for(const m of [r.land, r.sea]) for(const route of m.values()) if(!best || route.len < best.len) best = route;
    return best;
}
/** The waypoints of a route, each with the leg's link and whether it is at sea. */
function wodTradeRoutePoints(route) {
    const out = [];
    for(const leg of route.legs) {
        const l = leg.link, pts = l.a === leg.from ? l.pts : l.back;
        if(!pts) return [];
        for(const p of pts) {
            const last = out[out.length - 1];
            if(last && Math.abs(last.x - p[0]) < .5 && Math.abs(last.y - p[1]) < .5) continue;
            out.push({ x: p[0], y: p[1], sea: !!l.sea, l: l.id });
        }
    }
    return out;
}
/** Sends a convoy from a place along a route. Its way is fixed now: nothing on the road changes it. */
function wodTradeSendConvoy(owner, fromKey, route, cargo, amount) {
    const from = wodTradeNode(fromKey), to = wodTradeNode(route && route.to);
    if(!from || !to || to.kind !== 'c' || wodTradeNodeOwner(to) !== owner || wodTradeNodeOwner(from) !== owner) return null;
    if(!route.legs.length || !route.legs.every(leg => wodTradeLinkUsable(leg.link))) return null;
    const pts = wodTradeRoutePoints(route);
    if(!pts.length) return null;
    const tag = from.kind === 's' ? 'site:' + from.obj.id : convoyCityKey(from.obj);
    const convoy = wodMakeConvoy(owner, from.obj.x, from.obj.y, false, cargo, amount, tag);
    pts[pts.length - 1].isCity = true;
    convoy.path = pts;
    convoy.convoyToKey = convoyCityKey(to.obj);
    convoy.convoyDock = { x: to.obj.x, y: to.obj.y };
    convoy.orderTarget = { x: to.obj.x, y: to.obj.y, isCity: true };
    convoy.convoyViaSea = !!route.sea;
    convoy.convoyRoute = fromKey + '>' + route.to;
    convoy._convoyRetryAt = 0;
    gameData.entities.push(convoy);
    wodTakeNextPathTarget(convoy);
    convoy.convoySeaRoute = !!(convoy.target && convoy.target.sea);
    for(const leg of route.legs) leg.link.passed = (leg.link.passed | 0) + 1;
    return convoy;
}
/** Money convoys between towns (js/sim.js wodStepTradeConvoys): like a mine, every town of a side that holds two or
 *  more sends a small convoy every WOD_TOWN_CONVOY_SECONDS, whatever is still on the road, so towns far apart trade as
 *  much as near ones. Each town keeps its own count (city.tradeCd), started at different points so they don't all set
 *  off together; one with no way to a joined town looks again in two seconds. */
function wodTradeStepTownConvoys(dt) {
    const held = new Map();
    for(const c of gameData.cities) if(c.owner > 0) held.set(c.owner, (held.get(c.owner) || 0) + 1);
    gameData.cities.forEach((t, i) => {
        if(!(t.owner > 0) || held.get(t.owner) < 2) return;
        if(!(t.tradeCd >= 0)) t.tradeCd = WOD_TOWN_CONVOY_SECONDS * (1 + i % 4) / 4;
        t.tradeCd -= dt;
        if(t.tradeCd > 0) return;
        t.tradeCd = wodTradeSendTownConvoy(t) ? WOD_TOWN_CONVOY_SECONDS : 2;
    });
}
/** One money convoy from a town to the next of the towns it is joined to (each by its shortest way, by land or over a
 *  sea lane), taking them in turn, the same in every run. */
function wodTradeSendTownConvoy(t) {
    const owner = t.owner, from = wodTradeKeyOfCity(t), r = wodTradeRoutesFrom(owner, from), best = new Map();
    for(const m of [r.land, r.sea]) for(const [k, route] of m) if(!best.has(k) || route.len < best.get(k).len) best.set(k, route);
    if(!best.size) return false;
    const list = [...best.values()];
    t._tradeTurn = ((t._tradeTurn | 0) + 1) % 1e6;
    return !!wodTradeSendConvoy(owner, from, list[t._tradeTurn % list.length], 'money', WOD_TRADE_CONVOY_VALUE);
}

// ---------- record of deliveries and losses ----------
function wodTradeLog() { return gameData.tradeLog || (gameData.tradeLog = []); }
function wodTradePruneLog() {
    const log = gameData.tradeLog;
    if(!log || !log.length) return;
    const cut = wodTradeClock() - WOD_TRADE_LOG_SECONDS;
    let i = 0;
    while(i < log.length && log[i].t < cut) i++;
    if(i) log.splice(0, i);
    if(log.length > 2400) log.splice(0, log.length - 2400);
}
/** A convoy delivered (js/resources.js wodDeliverConvoyCargo). A convoy taken from the enemy has no route of its
 *  own: it counts toward what trade brought in, not toward any route. */
function wodTradeNoteDelivery(unit, value, cargo) {
    wodTradeLog().push({ t: wodTradeClock(), o: unit.owner, r: unit.convoyRoute || '', c: cargo, v: value });
}
/** A convoy taken by the enemy (js/sim.js wodStepConvoyCapture): counted against the link it was on. */
function wodTradeNoteCapture(unit, prevOwner) {
    const linkId = unit.target && unit.target.l, link = linkId && wodTradeLinkById(linkId);
    if(link && link.owner === prevOwner) {
        link.captured = (link.captured | 0) + 1;
        (link.caps || (link.caps = [])).push(wodTradeClock());
        if(link.caps.length > 12) link.caps.shift();
    }
    if(unit.convoyRoute) wodTradeLog().push({ t: wodTradeClock(), o: prevOwner, r: unit.convoyRoute, c: wodConvoyCargo(unit), v: unit.tradeValue || 0, lost: 1 });
    unit.convoyRoute = null; unit.convoyViaSea = false;
}
function wodTradeRecentCaps(link, now = wodTradeClock()) {
    let n = 0;
    for(const t of link.caps || []) if(now - t <= WOD_TRADE_LOG_SECONDS) n++;
    return n;
}
/** What a side's trade brought in over the last five minutes, in all and by route (keys 'from>to'). */
function wodTradeSummary(owner) {
    if(gameData.mp?.enabled && !gameData.mp.isHost) return gameData._mpTradeSummary?.[owner] || { money: 0, lumber: 0, manpower: 0, lost: 0, routes: {} };
    wodTradePruneLog();
    const sum = { money: 0, lumber: 0, manpower: 0, lost: 0, routes: {} };
    for(const e of gameData.tradeLog || []) {
        if(e.o !== owner) continue;
        const k = e.c === 'lumber' ? 'lumber' : e.c === 'manpower' ? 'manpower' : 'money';
        if(e.lost) sum.lost++; else sum[k] += e.v;
        if(!e.r) continue;
        const r = sum.routes[e.r] || (sum.routes[e.r] = { money: 0, lumber: 0, manpower: 0, lost: 0, n: 0 });
        if(e.lost) r.lost++; else { r[k] += e.v; r.n++; }
    }
    return sum;
}
/** What convoys delivered to a side over the last minute of play: { money, lumber, manpower }. This is trade income,
 *  shown apart from the income that comes in every second. */
function wodTradeLastMinute(owner) {
    const out = { money: 0, lumber: 0, manpower: 0 };
    if(gameData.mp?.enabled && !gameData.mp.isHost) {
        const m = gameData._mpTradeMinute?.[owner];
        if(Array.isArray(m)) { out.money = m[0] || 0; out.lumber = m[1] || 0; out.manpower = m[2] || 0; }
        return out;
    }
    const log = gameData.tradeLog;
    if(!log || !log.length) return out;
    const now = wodTradeClock(), cut = now - WOD_TRADE_RATE_SECONDS;
    // (the log is in time order: read back from the newest entry)
    for(let i = log.length - 1; i >= 0; i--) {
        const e = log[i];
        if(e.t < cut) break;
        if(e.o !== owner || e.lost || e.t > now) continue;
        out[e.c === 'lumber' ? 'lumber' : e.c === 'manpower' ? 'manpower' : 'money'] += e.v;
    }
    return out;
}

// ---------- paid re-routing ----------
function wodTradeRerouteError(owner, link) {
    if(!link || link.owner !== owner) return 'Choose one of your trade links.';
    if(link.sea) return 'Sea lanes cannot be re-routed. Escort the convoys or link other docks.';
    if(!link.hexes) return 'This road is still being planned.';
    if(Math.floor(wodPlayerTreasury(owner)) < WOD_TRADE_REROUTE_PRICE) return 'Re-routing a road costs $' + formatFullCount(WOD_TRADE_REROUTE_PRICE) + '.';
    return null;
}
/** Plans a link's road again through the land its side holds now, away from the front and enemy troops, for
 *  WOD_TRADE_REROUTE_PRICE. Convoys already on the old road keep to it. */
function wodTradeReroute(owner, linkId, quiet) {
    const link = wodTradeLinkById(linkId), lo = wodLocalPlayerOwner(), say = (text, kind) => { if(!quiet && owner === lo) showNotification(text, kind); };
    const error = wodTradeRerouteError(owner, link);
    if(error) { say(error); return false; }
    const siteKey = wodTradeLinkSiteKey(link);
    if(siteKey) return wodTradeRerouteSite(owner, link, siteKey, say);
    const old = { hexes: link.hexes, pts: link.pts, back: link.back, len: link.len };
    if(!wodTradePlanLink(link, 'safe')) { Object.assign(link, old); say('There is no other road through your land.'); return false; }
    if(link.hexes.length === old.hexes.length && link.hexes.every((k, i) => k === old.hexes[i])) {
        Object.assign(link, old);
        say('This road is already the best one through your land. Nothing was charged.');
        return false;
    }
    wodDeductPlayerMoney(owner, WOD_TRADE_REROUTE_PRICE);
    link.reroutes = (link.reroutes | 0) + 1;
    link.caps = [];
    link.reroutedAt = wodTradeClock();
    wodTradeBump();
    say('Road re-routed for $' + formatFullCount(WOD_TRADE_REROUTE_PRICE) + '. New convoys take the new road.', 'success');
    if(typeof wodAiRecord === 'function' && !wodMpIsHumanOwner(owner)) wodAiRecord(owner, 'trade-reroute', { link: link.id });
    return true;
}
/** A site's way to a town, to tell whether a re-route changed it: the links it takes and the line of each. */
function wodTradeSiteWaySig(siteKey) {
    const n = wodTradeNode(siteKey), route = n && n.kind === 's' ? wodTradeSiteRoute(n.obj) : null;
    return route ? route.to + '|' + route.legs.map(g => g.link.id + ':' + JSON.stringify(g.link.pts)).join('|') : '';
}
/** Re-routing a site's road plans its whole way to a town again with what stands now: that road ('safe', clear of the
 *  front where its land allows), and roads to the nearest town and the nearest dock on its land if it has none to them
 *  yet. Bridges built since can join its land to a nearer town, and a dock built since can give a shorter way by sea.
 *  The shorter way is kept (wodTradeKeepShorterWay). Charged only when the way changes. */
function wodTradeRerouteSite(owner, link, siteKey, say) {
    const before = wodTradeSiteWaySig(siteKey), n = wodTradeNode(siteKey), land = wodTradeNodeLand(n);
    const old = { hexes: link.hexes, pts: link.pts, back: link.back, len: link.len };
    if(!wodTradePlanLink(link, 'safe')) Object.assign(link, old);
    for(const kind of ['c', 'd']) {
        let best = null, bd = Infinity;
        for(const o of wodTradeIndex().values()) {
            if(o.kind !== kind || wodTradeNodeOwner(o) !== owner || wodTradeNodeLand(o) !== land) continue;
            const d = (o.obj.x - n.obj.x) ** 2 + (o.obj.y - n.obj.y) ** 2;
            if(d < bd) { bd = d; best = o.key; }
        }
        if(!best || wodTradeLinkBetween(owner, siteKey, best)) continue;
        const added = wodAddTradeLink(owner, siteKey, best, { auto: true });
        if(added && !wodTradePlanLink(added, 'safe')) wodRemoveTradeLink(added);
    }
    wodTradeBump();
    const picks = (gameData.tradeLinks || []).filter(l => l.owner === owner && (l.a === siteKey || l.b === siteKey));
    wodTradeKeepShorterWay(owner, siteKey, picks);
    if(wodTradeSiteWaySig(siteKey) === before) {
        if(wodTradeLinkById(link.id)) Object.assign(link, old);
        wodTradeBump();
        say('This is already the best way through your land. Nothing was charged.');
        return false;
    }
    wodDeductPlayerMoney(owner, WOD_TRADE_REROUTE_PRICE);
    const kept = (gameData.tradeLinks || []).filter(l => l.owner === owner && (l.a === siteKey || l.b === siteKey));
    for(const l of kept) { l.reroutes = (l.reroutes | 0) + 1; l.caps = []; l.reroutedAt = wodTradeClock(); }
    wodTradeBump();
    const route = wodTradeSiteRoute(n.obj);
    say(route && route.sea ? 'Re-routed for $' + formatFullCount(WOD_TRADE_REROUTE_PRICE) + '. New convoys from this site now go by sea.'
        : 'Re-routed for $' + formatFullCount(WOD_TRADE_REROUTE_PRICE) + '. New convoys take the new road.', 'success');
    if(typeof wodAiRecord === 'function' && !wodMpIsHumanOwner(owner)) wodAiRecord(owner, 'trade-reroute', { link: link.id, site: siteKey });
    return true;
}

// ---------- exchange ----------
// Money, lumber and manpower can be swapped in the Trade panel at a poor rate, so a side that lost its lumber camp (or
// its farm) is never stuck. A lot is worth $500, counting 1 lumber as $2 and 1 manpower as $1 (what a lumber camp, a
// mine and a farm each send in the same time), and costs 3.6 times that in either of the other two ($1,800 or 900 lumber;
// it was two for one until 2026-12-09, then four for one like a bank trade in a board game until 2026-12-14).
const WOD_TRADE_EXCHANGE = {
    lumber: { get: 250, pay: { money: 1800, manpower: 1800 } },
    money: { get: 500, pay: { lumber: 900, manpower: 1800 } },
    manpower: { get: 500, pay: { money: 1800, lumber: 900 } },
};
// Market news: now and then, in a skirmish or multiplayer match, lumber or manpower is worth double or half in Exchange
// for three minutes, announced to everyone (user, 2026-12-10). Worth double, it costs twice as much to buy and buys twice
// as much when you pay with it; worth half, the other way round. The first comes 6 to 9 minutes in, the next 6 to 9
// minutes after one ends, never the same one twice running. The host decides; guests get it with the trade figures.
// The computer's swaps use the same prices (wodAiTradeExchange).
const WOD_MARKET_EVENTS = [
    { id: 'lumber-short', res: 'lumber', worth: 2, title: 'Brick shortage',
        news: 'For the next 3 minutes bricks cost twice as much in Exchange, and bricks you pay with buy twice as much.',
        now: 'Bricks cost twice as much in Exchange, and bricks you pay with buy twice as much.' },
    { id: 'lumber-glut', res: 'lumber', worth: 0.5, title: 'Brick glut',
        news: 'For the next 3 minutes bricks cost half as much in Exchange, and bricks you pay with buy half as much.',
        now: 'Bricks cost half as much in Exchange, and bricks you pay with buy half as much.' },
    { id: 'manpower-short', res: 'manpower', worth: 2, title: 'Recruits are scarce',
        news: 'For the next 3 minutes manpower costs twice as much in Exchange, and manpower you pay with buys twice as much.',
        now: 'Manpower costs twice as much in Exchange, and manpower you pay with buys twice as much.' },
    { id: 'manpower-glut', res: 'manpower', worth: 0.5, title: 'Volunteers flock in',
        news: 'For the next 3 minutes manpower costs half as much in Exchange, and manpower you pay with buys half as much.',
        now: 'Manpower costs half as much in Exchange, and manpower you pay with buys half as much.' },
];
const WOD_MARKET_SECONDS = 180, WOD_MARKET_GAP_MIN = 360, WOD_MARKET_GAP_MAX = 540;
/** Market news runs in skirmish and multiplayer matches, not in missions, campaigns or the tutorial. */
function wodMarketOn() {
    return !gameData.mission && !gameData._campaignRun && !(typeof wodTutorial !== 'undefined' && wodTutorial);
}
/** The market event under way, or null. */
function wodMarketNow() {
    const m = gameData.market;
    if(!m || !m.id) return null;
    const now = wodTradeIsGuest() ? (gameData._mpTradeClock || 0) : wodTradeClock();
    if(now >= m.until) return null;
    return WOD_MARKET_EVENTS.find(e => e.id === m.id) || null;
}
function wodMarketWorth(res) { const e = wodMarketNow(); return e && e.res === res ? e.worth : 1; }
/** What one lot of `get` costs in `pay` now (0 when that swap is not offered). */
function wodTradeExchangeCost(get, pay) {
    const offer = WOD_TRADE_EXCHANGE[get], base = offer && offer.pay[pay];
    return base ? Math.round(base * wodMarketWorth(get) / wodMarketWorth(pay)) : 0;
}
/** Seconds left of the market event under way. */
function wodMarketSecondsLeft() {
    const m = gameData.market, now = wodTradeIsGuest() ? (gameData._mpTradeClock || 0) : wodTradeClock();
    return m && m.id ? Math.max(0, m.until - now) : 0;
}
/** The banner for market news (ev), or for prices back to normal (null). Clicking it opens the Trade panel. */
function wodMarketAnnounce(ev) {
    const opts = { onClick: () => toggleWodTradePanel(true), linkTitle: 'Click to open Trade' };
    if(ev) showNotification(ev.news, 'notice', Object.assign({ title: ev.title, duration: 11000 }, opts));
    else showNotification('Exchange prices are back to normal.', 'notice', Object.assign({ title: 'Market news' }, opts));
}
/** The host's market clock (wodStepTrade). */
function wodStepMarket(now) {
    if(!wodMarketOn()) { gameData.market = null; return; }
    const gap = () => WOD_MARKET_GAP_MIN + Math.random() * (WOD_MARKET_GAP_MAX - WOD_MARKET_GAP_MIN);
    let m = gameData.market;
    if(!m || now + 1 < (m.from || 0)) m = gameData.market = { id: null, until: 0, next: now + gap(), last: null, from: now };
    if(m.id && now >= m.until) {
        m.id = null; m.next = now + gap();
        wodTradeBump(); wodMarketAnnounce(null);
    } else if(!m.id && now >= m.next) {
        const pool = WOD_MARKET_EVENTS.filter(e => e.id !== m.last), ev = pool[Math.floor(Math.random() * pool.length)];
        m.id = m.last = ev.id; m.until = now + WOD_MARKET_SECONDS;
        wodTradeBump(); wodMarketAnnounce(ev);
    }
}
function wodTradeResourceHas(owner, res) {
    return res === 'lumber' ? wodPlayerLumber(owner) : res === 'manpower' ? wodPlayerMpPool(owner) : wodPlayerTreasury(owner);
}
function wodTradeResourceText(res, n) {
    return res === 'lumber' ? formatFullCount(n) + ' bricks' : res === 'manpower' ? formatFullCount(n) + ' manpower' : '$' + formatFullCount(n);
}
function wodTradeCreditResource(owner, res, n) {
    if(res === 'lumber') { wodAddPlayerLumber(owner, n); return; }
    if(res === 'manpower') {
        if(owner === 1) gameData.manpower = (gameData.manpower || 0) + n;
        else { gameData.aiManpowerByOwner ||= {}; gameData.aiManpowerByOwner[owner] = (gameData.aiManpowerByOwner[owner] || 0) + n; }
        return;
    }
    if(owner === 1) gameData.money = (gameData.money || 0) + n;
    else { gameData.aiMoneyByOwner ||= {}; gameData.aiMoneyByOwner[owner] = (gameData.aiMoneyByOwner[owner] || 0) + n; }
}
/** Why a side can't make this swap now, or null. */
function wodTradeExchangeError(owner, get, pay) {
    const cost = wodTradeExchangeCost(get, pay);
    if(!cost) return 'That swap is not offered.';
    if(Math.floor(wodTradeResourceHas(owner, pay)) < cost) return 'You need ' + wodTradeResourceText(pay, cost) + ' for that.';
    return null;
}
/** Swaps one lot: get is what the side receives, pay what it gives ('money', 'lumber' or 'manpower'). */
function wodTradeExchange(owner, get, pay, quiet) {
    const error = wodTradeExchangeError(owner, get, pay);
    if(error) { if(!quiet && owner === wodLocalPlayerOwner()) showNotification(error); return false; }
    const offer = WOD_TRADE_EXCHANGE[get], cost = wodTradeExchangeCost(get, pay);
    if(pay === 'lumber') wodDeductPlayerLumber(owner, cost);
    else if(pay === 'manpower') wodSpendOwnerManpowerPool(owner, cost);
    else wodDeductPlayerMoney(owner, cost);
    wodTradeCreditResource(owner, get, offer.get);
    if(!quiet && owner === wodLocalPlayerOwner()) showNotification('You traded ' + wodTradeResourceText(pay, cost) + ' for ' + wodTradeResourceText(get, offer.get) + '.', 'success');
    return true;
}

// ---------- each frame ----------
/** A new match: no docks or links yet (made on the first step, js/sim.js). */
function wodResetTradeForMatch() {
    gameData.docks = [];
    gameData.tradeLinks = null;
    gameData.tradeNodeOwners = null;
    gameData.tradeFailed = {};
    gameData.tradeLog = [];
    gameData._tradeHighlight = null;
    gameData._tradeAiAt = 0;
    gameData._tradeJoinAt = 0;
    gameData._aiTradeSaving = null;
    gameData.market = null;
    gameData.repeatTrain = [];   // (repeat training, js/production.js: its keys name towns of the last map)
    gameData.trainQueue = [];    // (orders waiting in towns' and docks' lines, js/production.js: keyed the same way)
    wodTradeBump();
}
function wodTradeInitNetwork() {
    gameData.tradeLinks = [];
    gameData.tradeNodeOwners = {};
    if(!Array.isArray(gameData.docks)) gameData.docks = [];
    wodEnsureDocksFromHarbors();
    wodTradeBump();
}
/** Places that changed hands: links of the side that lost one go, and new links are made for the side that gained it. */
function wodTradeWatchOwners() {
    const seen = gameData.tradeNodeOwners || (gameData.tradeNodeOwners = {});
    let changes = null;
    for(const n of wodTradeIndex().values()) {
        const o = wodTradeNodeOwner(n);
        if(seen[n.key] === o) continue;
        const was = seen[n.key] | 0;
        seen[n.key] = o;
        (changes || (changes = [])).push({ key: n.key, was, owner: o });
    }
    if(!changes) return;
    const links = gameData.tradeLinks || [];
    for(let i = links.length - 1; i >= 0; i--) {
        const l = links[i];
        if(wodTradeNodeOwner(wodTradeNode(l.a)) !== l.owner || wodTradeNodeOwner(wodTradeNode(l.b)) !== l.owner) links.splice(i, 1);
    }
    wodTradeBump();
    const owners = new Set();
    // (towns first, so a site or dock gained with a town finds it)
    changes.sort((a, b) => (a.key[0] === 'c' ? 0 : 1) - (b.key[0] === 'c' ? 0 : 1));
    for(const ch of changes) {
        if(ch.owner > 0) { wodTradeOnNodeGained(ch.owner, ch.key); owners.add(ch.owner); }
        if(ch.was > 0) owners.add(ch.was);
    }
    for(const o of owners) { wodTradeJoinTowns(o); wodTradeRelinkLoose(o); }
}
function wodStepTrade(dt) {
    if(gameState !== 'PLAYING' || gameData.menuAttractMode || !gameData.cities?.length) return;
    if(gameData.mp?.enabled && !gameData.mp.isHost) return;
    if(typeof wodCampaignDeployActive === 'function' && wodCampaignDeployActive()) return;
    if(!Array.isArray(gameData.tradeLinks)) wodTradeInitNetwork();
    wodEnsureDocksFromHarbors();
    wodSyncDockCaptures();
    wodTradeWatchOwners();
    const now = wodTradeClock();
    if(now - (gameData._tradeJoinAt || 0) > 15 || now < (gameData._tradeJoinAt || 0)) {
        gameData._tradeJoinAt = now;
        const owners = new Set(gameData.cities.filter(c => c.owner > 0).map(c => c.owner));
        for(const o of owners) { wodTradeJoinTowns(o); wodTradeRelinkLoose(o); }
        wodTradePruneLog();
    }
    wodStepTradeLinkPlanning();
    wodTradeSettleSiteWays();
    wodStepMarket(now);
    wodTradeStepAi();
}

// ---------- the computer ----------
/** The computer's trade: it swaps what it can't use in Exchange (wodAiTradeExchange), re-routes a road that keeps
 *  losing convoys once the front there has settled, gives a site with no way to a town docks (on its island, then on
 *  the shore of a town on the same water), and gives a town that reaches none of its other towns a dock, so the
 *  game's dock links join them by sea (wodAiTradeTownDock). */
function wodTradeStepAi() {
    const now = wodTradeClock();
    if(now - (gameData._tradeAiAt || 0) < 6 && now >= (gameData._tradeAiAt || 0)) return;
    gameData._tradeAiAt = now;
    const owners = new Set(gameData.cities.filter(c => c.owner > 0 && !wodMpIsHumanOwner(c.owner)).map(c => c.owner));
    for(const owner of owners) {
        const cash = () => wodPlayerTreasury(owner);
        wodAiTradeExchange(owner);
        // A road that keeps losing convoys is re-routed (charged only when the road changes): after two losses in three
        // minutes once the fighting there paused for 40 s, or at once after three in two minutes. (A site sends a convoy
        // every 24 s, so a road the enemy sat on never went quiet: one test match skipped 84 times.) Short of the price,
        // the computer saves it for up to 90 s (wodAiTradeKeep); it used to need $4,500 in hand and re-routed twice in
        // 20 test matches.
        let want = null;
        // (a copy: re-routing a site's road can add and take away links)
        for(const l of [...(gameData.tradeLinks || [])]) {
            if(l.owner !== owner || l.sea || !l.hexes || !(gameData.tradeLinks || []).includes(l)) continue;
            const caps = (l.caps || []).filter(t => now - t < 180);
            if(caps.length < 2 || now - (l.reroutedAt || -1e9) < 240) continue;
            if(now - caps[caps.length - 1] < 40 && caps.filter(t => now - t < 120).length < 3) continue;
            if(cash() < WOD_TRADE_REROUTE_PRICE) { want = want || l; continue; }
            if(!wodTradeReroute(owner, l.id, true)) l.reroutedAt = now;
        }
        const saving = gameData._aiTradeSaving || (gameData._aiTradeSaving = {});
        if(!want) delete saving[owner];
        else if(!saving[owner] || saving[owner].link !== want.id) saving[owner] = { link: want.id, money: WOD_TRADE_REROUTE_PRICE, until: now + 90 };
        if(cash() < WOD_PRICE_DOCK + 1500 || !wodHasLumberFor(owner, 'dock')) continue;
        if((gameData.constructionJobs || []).some(j => j.owner === owner && j.mode === 'dock')) continue;
        let ordered = false;
        for(const s of gameData.resourceSites || []) {
            if((s.built | 0) !== owner || !s.noRoute || now - s.noRoute < 20 || wodTradeSiteRoute(s)) continue;
            if(wodAiTradeDockFor(owner, s)) { ordered = true; break; }
        }
        if(!ordered) wodAiTradeTownDock(owner);
    }
}
/** Money the computer keeps back while it saves for a re-route (js/ai/economy.js wodAiCanSpendOutsideReserve). */
function wodAiTradeKeep(owner) {
    const s = gameData._aiTradeSaving && gameData._aiTradeSaving[owner];
    return s && wodTradeClock() < s.until ? s.money : 0;
}
/** A dock toward joining a town of `owner` that reaches none of its other towns to one on other land. When the town's dock and a dock
 *  of another of its towns share water, it adds that sea link (as a player's Add a link). Otherwise it builds a dock: by
 *  the town, on water one of its docks elsewhere opens onto, or, when the town has a dock already, by the nearest other
 *  town on that water. The game links a new dock to its town and by sea to the nearest dock on the same water, so money
 *  convoys then go by sea. True when it linked or ordered something. (Before 2026-12-09 the computer never had a sea
 *  lane: island towns never traded.) */
function wodAiTradeTownDock(owner) {
    const towns = gameData.cities.filter(c => c.owner === owner);
    if(towns.length < 2) return false;
    const at = c => wodLandmassOf(wodHexAt(c.q, c.r));
    for(const t of towns) {
        const r = wodTradeRoutesFrom(owner, wodTradeKeyOfCity(t));
        if(r.land.size || r.sea.size) continue;
        const land = at(t), others = towns.filter(o => o !== t && at(o) !== land);
        if(!others.length) continue;
        others.sort((a, b) => wodCellDist(a, t) - wodCellDist(b, t));
        const mine = wodTownDocks(t, owner), wet = cell => ({ q: cell.q, r: cell.r, owner });
        for(const o of others) for(const d of wodTownDocks(o, owner)) for(const m of mine) {
            if(wodDocksShareWater(d, m) && wodAddTradeLink(owner, 'd:' + m.id, 'd:' + d.id)) { wodAiRecordTrade(owner, 'sea-link', null); return true; }
        }
        if(mine.length) {
            for(const o of others) {
                if(wodTownDocks(o, owner).some(d => mine.some(m => wodDocksShareWater(d, m)))) continue;
                const h = wodDockSpotNear(o, owner, WOD_DOCK_TOWN_CELLS - 1, cell => mine.some(m => wodDocksShareWater(wet(cell), m)));
                if(h && wodQueueDockBuild(h, owner)) { wodAiRecordTrade(owner, 'town-dock', null); return true; }
            }
            continue;
        }
        const away = (gameData.docks || []).filter(d => d.owner === owner && at(d) !== land);
        const h = away.length ? wodDockSpotNear(t, owner, WOD_DOCK_TOWN_CELLS - 1, cell => away.some(d => wodDocksShareWater(wet(cell), d)))
            : wodAiDockSpotFor(t, owner);
        if(h && wodQueueDockBuild(h, owner)) { wodAiRecordTrade(owner, 'town-dock', null); return true; }
    }
    return false;
}
/** Lumber the computer keeps for its next buildings (a factory and a dock or so), and manpower it keeps for its next
 *  regiments and warships. It swaps only what lies above these. */
const WOD_AI_LUMBER_KEEP = 1600;
const WOD_AI_MANPOWER_KEEP = 8000;
/** The computer's Exchange, one lot at a time (wodTradeStepAi runs every 6 s): lumber above its keep goes for money,
 *  or for manpower when that is short; manpower piled above its keep goes for money when money is short (a water
 *  map); with no lumber camp and too little lumber for a dock it buys lumber with spare manpower, or money when rich;
 *  and when rich with no manpower it buys some. None in a mission: campaigns and battles were tuned without it. (2026-12-09:
 *  before this it banked ~6,500 lumber by minute 25 and sat on 12,000-40,000 manpower on archipelago maps.) */
function wodAiTradeExchange(owner) {
    if(gameData.mission) return false;
    const lumber = wodPlayerLumber(owner), mp = wodPlayerMpPool(owner), cash = wodPlayerTreasury(owner), cost = wodTradeExchangeCost;
    const mpLow = getUnitCost('light').manpower * 2;
    const swap = (get, pay) => {
        if(!wodTradeExchange(owner, get, pay, true)) return false;
        if(typeof wodAiRecord === 'function') wodAiRecord(owner, 'investment', { type: 'exchange', get, pay });
        return true;
    };
    if(lumber >= WOD_AI_LUMBER_KEEP + cost('money', 'lumber')) return swap(mp < mpLow ? 'manpower' : 'money', 'lumber');
    if(mp >= WOD_AI_MANPOWER_KEEP + cost('money', 'manpower') && cash < WOD_PRICE_FACTORY) return swap('money', 'manpower');
    const camp = (gameData.resourceSites || []).some(s => (s.built | 0) === owner && s.kind === 'wood');
    if(!camp && lumber < WOD_BUILD_LUMBER.dock) {
        if(mp >= WOD_AI_MANPOWER_KEEP / 2 + cost('lumber', 'manpower')) return swap('lumber', 'manpower');
        if(cash >= WOD_PRICE_FACTORY * 2) return swap('lumber', 'money');
    }
    if(mp < mpLow && cash >= WOD_PRICE_FACTORY * 2) return swap('manpower', 'money');
    return false;
}
/** One dock toward giving a cut-off site a way home: on its island first, then by a town on the same water. */
function wodAiTradeDockFor(owner, site) {
    const land = wodLandmassOf(wodHexAt(site.q, site.r));
    if(gameData.cities.some(c => c.owner === owner && wodLandmassOf(wodHexAt(c.q, c.r)) === land)) return false;
    const islandDock = (gameData.docks || []).find(d => d.owner === owner && wodLandmassOf(wodHexAt(d.q, d.r)) === land);
    if(!islandDock) {
        const h = wodDockSpotNear(site, owner, 9, cell => wodLandmassOf(cell) === land);
        return !!h && wodQueueDockBuild(h, owner) && (wodAiRecordTrade(owner, 'island-dock', site), true);
    }
    // a dock by one of our towns on the same water as the island's dock
    const towns = gameData.cities.filter(c => c.owner === owner).sort((a, b) => wodAiDist2(a.x, a.y, islandDock.x, islandDock.y) - wodAiDist2(b.x, b.y, islandDock.x, islandDock.y));
    for(const town of towns) {
        if(wodTownDocks(town, owner).some(d => wodDocksShareWater(d, islandDock))) continue;
        const h = wodDockSpotNear(town, owner, WOD_DOCK_TOWN_CELLS - 1, cell => wodDocksShareWater({ q: cell.q, r: cell.r, owner }, islandDock));
        if(h && wodQueueDockBuild(h, owner)) { wodAiRecordTrade(owner, 'shore-dock', site); return true; }
    }
    return false;
}
/** True when a town of `owner` can send ships onto water worth sailing: its side has an admiralty and one of its docks
 *  opens onto such water (wodAiHarborUseful, js/ai/navy.js). */
function wodAiTownYardUseful(city, owner) {
    return wodOwnerHasAdmiralty(owner) && wodTownDocks(city, owner).some(d => wodAiHarborUseful(d, owner));
}
/** As wodAiTownYardUseful; when the war has a sea to cross (`sea`, a set of water cells) the dock must open onto it. */
function wodAiTownYardFor(city, owner, sea) {
    return wodOwnerHasAdmiralty(owner) && wodTownDocks(city, owner).some(d => wodAiHarborUseful(d, owner) && (!sea || wodAiDockOnSea(d, sea)));
}
/** True when a town could have a dock on water worth sailing: one it has, or a free tile of its own coast near it.
 *  (asked by the computer's economy every step: kept ten seconds a town) */
function wodAiNavalTown(city, owner) {
    const clock = Math.floor(wodTradeClock() / 10), memo = city._aiNavalTown;
    if(memo && memo.o === owner && memo.t === clock && memo.d === (gameData.docks || []).length) return memo.v;
    const v = wodTownDocks(city, owner).some(d => wodAiHarborUseful(d, owner)) || !!wodAiDockSpotFor(city, owner);
    city._aiNavalTown = { o: owner, t: clock, d: (gameData.docks || []).length, v };
    return v;
}
/** The computer's tile for a dock by a town: the nearest free one of its coast on water worth sailing. */
function wodAiDockSpotFor(city, owner) {
    return wodDockSpotNear(city, owner, WOD_DOCK_TOWN_CELLS - 1, h => wodAiHarborUseful(h, owner));
}
/** True when a dock opens onto the water region `sea` (a Set of hex keys). */
function wodAiDockOnSea(dock, sea) {
    return !!sea && getHexesInRadius(dock.q, dock.r, 2).some(p => sea.has(p.q + ',' + p.r));
}
function wodAiRecordTrade(owner, reason, site) {
    if(typeof wodAiRecord === 'function') wodAiRecord(owner, 'investment', { type: 'dock', reason, site: site && site.id });
}
/** The computer's naval yard for a coastal town: an admiralty first (in any safe town), then a dock by the town.
 *  True when something was ordered. */
/** The admiralty (in the first town of `towns` that can take it), then a dock by `city`: on `sea` when one is given. */
function wodAiBuildNavalYard(city, owner, towns, sea) {
    if(!wodOwnerHasAdmiralty(owner)) {
        if((gameData.constructionJobs || []).some(j => j.owner === owner && j.mode === 'harbor')) return false;
        const site = (towns || [city]).find(c => cityEligibleForBuildPlacementForOwner(c, 'harbor', owner));
        if(site && wodApplyBuildAtCityForOwner(site, 'harbor', owner)) {
            wodAiRecord(owner, 'investment', { city: site.id, type: 'harbor', reason: 'admiralty' });
            return true;
        }
        return false;
    }
    if(wodAiTownYardFor(city, owner, sea) || (gameData.constructionJobs || []).some(j => j.owner === owner && j.mode === 'dock' && wodCellDist(j, city) <= WOD_DOCK_TOWN_CELLS)) return false;
    const h = sea ? wodDockSpotNear(city, owner, WOD_DOCK_TOWN_CELLS - 1, c => wodAiHarborUseful(c, owner) && wodAiDockOnSea(c, sea)) : wodAiDockSpotFor(city, owner);
    if(h && wodQueueDockBuild(h, owner)) {
        wodAiRecord(owner, 'investment', { city: city.id, type: 'dock', reason: 'naval-yard' });
        return true;
    }
    return false;
}

// ---------- multiplayer ----------
/** The docks, links and this side's trade figures for a host snapshot: sent when they change and every few seconds. */
function wodMpTradeForNet(net, netNow) {
    const ver = gameData.tradeVer | 0;
    if(net.tradeVer === ver && netNow - (net.tradeAt || -1e9) < 3000) return undefined;
    net.tradeVer = ver; net.tradeAt = netNow;
    const sums = {};
    for(const o of gameData.mp?.humanSlots || []) sums[o] = wodTradeSummary(o);
    return {
        docks: (gameData.docks || []).map(d => ({ id: d.id, q: d.q, r: d.r, x: Math.round(d.x), y: Math.round(d.y), owner: d.owner, name: d.name })),
        links: (gameData.tradeLinks || []).map(l => ({ id: l.id, owner: l.owner, a: l.a, b: l.b, sea: l.sea ? 1 : 0, auto: l.auto ? 1 : 0,
            cells: l.hexes ? l.hexes.length : 0, len: Math.round(l.len || 0), passed: l.passed | 0, captured: l.captured | 0,
            caps: (l.caps || []).map(t => Math.round(t)), plan: l.hexes ? 1 : 0 })),
        sums, clock: Math.round(wodTradeClock()),
        market: gameData.market && gameData.market.id ? { id: gameData.market.id, until: Math.round(gameData.market.until) } : null
    };
}
/** Each human seat's trade over the last minute, [money, lumber, manpower]: sent when it changes and every 2 s. */
function wodMpTradeMinuteForNet(net, netNow) {
    const out = {};
    for(const o of gameData.mp?.humanSlots || []) {
        const m = wodTradeLastMinute(o);
        out[o] = [Math.round(m.money), Math.round(m.lumber), Math.round(m.manpower)];
    }
    const key = JSON.stringify(out);
    if(net.tradeMinKey === key && netNow - (net.tradeMinAt || -1e9) < 2000) return undefined;
    net.tradeMinKey = key; net.tradeMinAt = netNow;
    return out;
}
function wodMpApplyTradeMinute(p) {
    if(!p || typeof p !== 'object' || Array.isArray(p)) return;
    const out = {};
    for(const [k, v] of Object.entries(p).slice(0, 8)) {
        if(!Array.isArray(v) || v.length !== 3 || !v.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 1e9)) continue;
        out[k] = v.slice();
    }
    gameData._mpTradeMinute = out;
}
/** A guest keeps the host's docks, links and figures (checked and bounded). */
function wodMpApplyTrade(p) {
    if(!p || typeof p !== 'object') return;
    const str = v => typeof v === 'string' && v.length < 80, num = v => typeof v === 'number' && Number.isFinite(v);
    if(Array.isArray(p.docks)) gameData.docks = p.docks.slice(0, 300).filter(d => d && str(d.id) && num(d.q) && num(d.r) && num(d.x) && num(d.y) && num(d.owner))
        .map(d => ({ id: d.id, q: d.q, r: d.r, x: d.x, y: d.y, owner: d.owner, isDock: true, name: str(d.name) ? d.name : 'Dock' }));
    if(Array.isArray(p.links)) gameData.tradeLinks = p.links.slice(0, 1200).filter(l => l && str(l.id) && str(l.a) && str(l.b) && num(l.owner))
        .map(l => ({ id: l.id, owner: l.owner, a: l.a, b: l.b, sea: !!l.sea, auto: !!l.auto, hexes: null, pts: null, back: null,
            cells: num(l.cells) ? l.cells : 0, len: num(l.len) ? l.len : 0, passed: num(l.passed) ? l.passed : 0, captured: num(l.captured) ? l.captured : 0,
            caps: Array.isArray(l.caps) ? l.caps.filter(num).slice(-12) : [], plan: l.plan === 1 ? 1 : 0 }));
    if(p.sums && typeof p.sums === 'object') gameData._mpTradeSummary = p.sums;
    if(num(p.clock)) gameData._mpTradeClock = p.clock;
    if('market' in p) {
        const was = gameData.market && gameData.market.id || null;
        const ev = p.market && WOD_MARKET_EVENTS.find(e => e.id === p.market.id);
        gameData.market = ev && num(p.market.until) ? { id: ev.id, until: p.market.until } : null;
        if((ev ? ev.id : null) !== was) wodMarketAnnounce(ev || null);
    }
    wodTradeBump();
    if(wodTradeMenuOpen()) refreshWodTradePanel();
}
/** A guest's trade command, run by the host for that seat. */
function wodMpHostTradeCmd(cmd, slot) {
    const key = v => typeof v === 'string' && v.length < 80;
    if(cmd.op === 'link' && key(cmd.a) && key(cmd.b)) { if(!wodTradeLinkError(slot, cmd.a, cmd.b)) wodAddTradeLink(slot, cmd.a, cmd.b); }
    else if(cmd.op === 'reroute' && key(cmd.id)) wodTradeReroute(slot, cmd.id, true);
    else if(cmd.op === 'exchange' && Object.hasOwn(WOD_TRADE_EXCHANGE, cmd.get) && ['money', 'lumber', 'manpower'].includes(cmd.pay)) wodTradeExchange(slot, cmd.get, cmd.pay, true);
}
function wodTradeIsGuest() { return !!(gameData.mp?.enabled && !gameData.mp.isHost); }
function wodTradeRequestLink(a, b) {
    const owner = wodLocalPlayerOwner(), error = wodTradeLinkError(owner, a, b);
    if(error) { showNotification(error); return false; }
    if(wodTradeIsGuest()) return !!wodMpSendCmd({ kind: 'trade', op: 'link', a, b });
    const link = wodAddTradeLink(owner, a, b);
    const na = wodTradeNode(a), nb = wodTradeNode(b);
    const mid = na && nb ? { x: (na.obj.x + nb.obj.x) / 2, y: (na.obj.y + nb.obj.y) / 2 } : null;
    if(link) showNotification('Link added between ' + wodTradeNodeName(na) + ' and ' + wodTradeNodeName(nb) + '.', 'success', { at: mid, quick: true });
    return !!link;
}
function wodTradeRequestReroute(id) {
    const owner = wodLocalPlayerOwner(), link = wodTradeLinkById(id);
    if(wodTradeIsGuest()) {
        const error = link && link.sea ? 'Sea lanes cannot be re-routed. Escort the convoys or link other docks.'
            : Math.floor(wodPlayerTreasury(owner)) < WOD_TRADE_REROUTE_PRICE ? 'Re-routing a road costs $' + formatFullCount(WOD_TRADE_REROUTE_PRICE) + '.' : null;
        if(error) { showNotification(error); return false; }
        return !!wodMpSendCmd({ kind: 'trade', op: 'reroute', id });
    }
    return wodTradeReroute(owner, id);
}

function wodTradeRequestExchange(get, pay) {
    const owner = wodLocalPlayerOwner();
    if(wodTradeIsGuest()) {
        const error = wodTradeExchangeError(owner, get, pay);
        if(error) { showNotification(error); return false; }
        if(!wodMpSendCmd({ kind: 'trade', op: 'exchange', get, pay })) return false;
        const offer = WOD_TRADE_EXCHANGE[get];
        showNotification('You traded ' + wodTradeResourceText(pay, wodTradeExchangeCost(get, pay)) + ' for ' + wodTradeResourceText(get, offer.get) + '.', 'success');
        return true;
    }
    return wodTradeExchange(owner, get, pay);
}

// ---------- linking on the map ----------
function beginTradeLinkPick() {
    if(gameState !== 'PLAYING' || gameData._spectator) return;
    toggleWodTradePanel(false);
    gameData.tradePick = { first: null };
    if(gameData.buildMode !== 'tradelink') enterBuildPlacementMode('tradelink');
    showNotification('Click one of your towns, mines, brickworks, salt works or docks, then the place to link it with.', 'info');
}
function wodHandleTradeLinkClick(worldPos) {
    const owner = wodLocalPlayerOwner(), node = wodTradeNodeAt(worldPos, owner);
    const pick = gameData.tradePick || (gameData.tradePick = { first: null });
    if(!node) { showNotification('Click one of your towns, mines, brickworks, salt works or docks.'); return true; }
    if(!pick.first || pick.first === node.key) {
        pick.first = pick.first === node.key ? null : node.key;
        if(pick.first) showNotification('Now click the place to link with ' + wodTradeNodeName(node) + '.', 'info');
        return true;
    }
    const first = pick.first;
    pick.first = null;
    if(wodTradeRequestLink(first, node.key)) { exitBuildPlacementMode(); gameData.tradePick = null; }
    return true;
}
/** Docks, and while linking the places that can be linked, drawn over the map (js/render.js). */
function wodDrawTradeOverlay(ctx, view) {
    const docks = gameData.docks || [], lo = wodLocalPlayerOwner(), hr = gameData.hexRadius || 20;
    const pad = hr * 2.5, cull = view && view.wodCull;
    for(const d of docks) {
        if(cull && (d.x < view.camL - pad || d.x > view.camR + pad || d.y < view.camT - pad || d.y > view.camB + pad)) continue;
        if(!wodIsFriendlyOwner(d.owner, lo) && typeof wodFogHexExplored === 'function' && wodFogActive() && !wodFogHexExplored(wodHexAt(d.q, d.r))) continue;
        wodDrawDock(ctx, d);
    }
    if(gameData._tradeHighlight && performance.now() > (gameData._tradeHighlightUntil || 0)) gameData._tradeHighlight = null;
    const hi = gameData._tradeHighlight && wodTradeLinkById(gameData._tradeHighlight);
    if(hi) {
        const na = wodTradeNode(hi.a), pts = hi.pts;
        ctx.save();
        ctx.strokeStyle = 'rgba(241,196,15,.95)'; ctx.lineWidth = 5 / Math.sqrt(Math.max(.05, gameData.camera?.zoom || 1));
        ctx.setLineDash(hi.sea ? [8, 6] : []);
        ctx.beginPath();
        if(pts && na) { ctx.moveTo(na.obj.x, na.obj.y); for(const p of pts) ctx.lineTo(p[0], p[1]); }
        else { const nb = wodTradeNode(hi.b); if(na && nb) { ctx.moveTo(na.obj.x, na.obj.y); ctx.lineTo(nb.obj.x, nb.obj.y); } }
        ctx.stroke();
        ctx.restore();
    }
    if(gameData.buildMode !== 'tradelink') return;
    const pulse = .5 + .5 * Math.sin(performance.now() / 260), z = Math.max(.05, gameData.camera?.zoom || 1), first = gameData.tradePick && gameData.tradePick.first;
    ctx.save();
    ctx.lineWidth = 3 / Math.sqrt(z);
    for(const n of wodTradeIndex().values()) {
        if(wodTradeNodeOwner(n) !== lo) continue;
        const on = n.key === first;
        ctx.strokeStyle = on ? 'rgba(241,196,15,1)' : 'rgba(255,255,255,' + (.5 + .45 * pulse) + ')';
        ctx.beginPath(); ctx.arc(n.obj.x, n.obj.y, hr * (on ? 1.3 : 1.05 + .1 * pulse), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
}
function wodDrawDock(ctx, dock) {
    const hr = gameData.hexRadius || 20, col = wodFactionColor(dock.owner) || '#95a5a6';
    if(dock._dirKey !== dock.q + ',' + dock.r + '|' + (gameData._landGeometryRevision || 0)) {
        const w = wodDockWaterHex(dock);
        dock._dir = w ? Math.atan2(w.y - dock.y, w.x - dock.x) : 0;
        dock._dirKey = dock.q + ',' + dock.r + '|' + (gameData._landGeometryRevision || 0);
    }
    ctx.save();
    ctx.translate(dock.x, dock.y);
    ctx.save();
    ctx.rotate(dock._dir || 0);
    // the pier, out over the water
    ctx.fillStyle = '#8a6a44'; ctx.strokeStyle = 'rgba(24,16,8,.85)'; ctx.lineWidth = 1.2;
    ctx.fillRect(hr * .1, -hr * .2, hr * 1.05, hr * .4); ctx.strokeRect(hr * .1, -hr * .2, hr * 1.05, hr * .4);
    ctx.strokeStyle = 'rgba(24,16,8,.45)';
    for(let i = 1; i < 6; i++) { const x = hr * .1 + i * hr * .175; ctx.beginPath(); ctx.moveTo(x, -hr * .2); ctx.lineTo(x, hr * .2); ctx.stroke(); }
    ctx.fillStyle = 'rgba(24,16,8,.9)';
    for(const y of [-hr * .26, hr * .2]) ctx.fillRect(hr * 1.05, y, hr * .1, hr * .06);
    ctx.restore();
    ctx.fillStyle = 'rgba(12,16,22,.72)';
    ctx.beginPath(); ctx.arc(0, 0, hr * .6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.scale(1.25, 1.25);
    drawPeriodHarborIcon(ctx, 0, 0, wodGetRenderPeriod(), false);
    ctx.restore();
}

// ---------- dock card (a click on your dock) ----------
function wodOpenDockCard(dock) {
    let card = document.getElementById('wodDockCard');
    if(!card) {
        card = document.createElement('div');
        card.id = 'wodDockCard';
        card.className = 'wod-dock-card';
        card.addEventListener('click', ev => {
            const btn = ev.target.closest('[data-dock-act]');
            if(!btn) return;
            ev.stopPropagation();
            const act = btn.getAttribute('data-dock-act'), d = wodDockById(card.dataset.dock);
            if(act === 'close') { wodCloseDockCard(); return; }
            if(act === 'trade') { wodCloseDockCard(); toggleWodTradePanel(true); return; }
            if(!d) { wodCloseDockCard(); return; }
            if(act === 'stop-repeat') { wodStopRepeatTraining(d); wodRefreshDockCard(); return; }
            wodTrainAtDock(d, act);
        });
        (UI.inGameUI || document.body).appendChild(card);
    }
    card.dataset.dock = dock.id;
    card.hidden = false;
    wodRefreshDockCard();
}
function wodCloseDockCard() {
    const card = document.getElementById('wodDockCard');
    if(card) card.hidden = true;
}
function wodRefreshDockCard() {
    const card = document.getElementById('wodDockCard');
    if(!card || card.hidden) return;
    const dock = wodDockById(card.dataset.dock), lo = wodLocalPlayerOwner();
    if(!dock || dock.owner !== lo || gameState !== 'PLAYING') { card.hidden = true; return; }
    const job = wodCityProductionJob(dock), admiralty = wodOwnerHasAdmiralty(lo);
    let html = '<div class="wod-dock-card-head"><strong>' + wodEscapeHtmlLite(dock.name) + '</strong><button type="button" class="wod-dock-card-x" data-dock-act="close" aria-label="Close">×</button></div>';
    html += '<p class="wod-dock-card-sub">' + (job ? wodEscapeHtmlLite(wodProductionLabel(job.mode) + ' · ' + Math.ceil(job.remaining) + 's') : admiralty ? 'Ready to train ships.' : 'Build an admiralty in one of your towns to train ships here.') + '</p>';
    html += '<div class="wod-dock-card-btns">';
    for(const mode of ['ship', 'transport', 'supply']) {
        const cost = getUnitCost(mode), ok = wodDockEligibleForMode(dock, mode, lo) || wodTrainShouldQueue(dock, lo, mode) && !wodTrainQueueError(dock, mode, lo);
        const name = mode === 'transport' ? wodTransportLabel() : wodProductionLabel(mode);
        html += '<button type="button" class="build-btn" data-dock-act="' + mode + '"' + (ok ? '' : ' aria-disabled="true"') + '><strong class="production-name">' + wodEscapeHtmlLite(name) +
            '</strong><span class="production-cost">$' + (cost.money / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'k · ' +
            (cost.manpower / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'k MP</span></button>';
    }
    html += '</div>';
    const repeat = wodRepeatAt(dock, lo);
    if(repeat) html += '<div class="info-repeat"><span class="info-repeat-text">Keeps training ' + wodEscapeHtmlLite(wodProductionLabel(repeat.mode)) + '</span><button type="button" class="cities-build-btn" data-dock-act="stop-repeat">Stop</button></div>';
    html += wodTrainQueueHtml(dock, lo);
    html += '<button type="button" class="cities-build-btn wod-dock-card-trade" data-dock-act="trade">Trade links</button>';
    if(card._wodHtml !== html) { card._wodHtml = html; card.innerHTML = html; }
}
function wodTrainAtDock(dock, mode) {
    const lo = wodLocalPlayerOwner();
    // (a busy dock, or one with orders waiting, or one that can't pay for this yet: the order joins its line)
    if(wodTrainShouldQueue(dock, lo, mode)) { wodPickQueueTraining(dock, mode, lo); wodRefreshDockCard(); return; }
    if(!wodDockEligibleForMode(dock, mode, lo)) { showNotification(wodDockBlockReason(dock, mode, lo)); return; }
    if(wodTradeIsGuest()) { if(wodMpSendCmd({ kind: 'build', mode, cq: dock.q, cr: dock.r })) wodAddOrderPop(dock, mode, 1); return; }
    if(!wodApplyBuildAtCityForOwner(dock, mode, lo)) showNotification(wodDockBlockReason(dock, mode, lo));
    wodRefreshDockCard();
}

// ---------- the Trade panel ----------
function wodTradeMenuOpen() {
    const menu = document.getElementById('tradeMenu');
    return !!menu && !menu.classList.contains('hidden');
}
function toggleWodTradePanel(forceOpen) {
    const menu = document.getElementById('tradeMenu');
    if(gameState !== 'PLAYING' || !menu) return;
    const open = forceOpen === undefined ? menu.classList.contains('hidden') : !!forceOpen;
    if(open) {
        if(UI.escMenu && !UI.escMenu.classList.contains('hidden')) toggleEscMenu(false);
        if(typeof wodStatsMenuOpen === 'function' && wodStatsMenuOpen()) toggleWodStatsPanel(false);
        if(typeof wodCitiesMenuOpen === 'function' && wodCitiesMenuOpen()) toggleWodCitiesPanel(false);
        if(gameData.buildMode) exitBuildPlacementMode();
        wodCloseDockCard();
    }
    menu.classList.toggle('hidden', !open);
    if(open) refreshWodTradePanel();
    document.querySelectorAll('.wod-m-tab').forEach(b => {
        if(b.getAttribute('data-wod-mtab') !== 'trade') return;
        b.classList.toggle('active', open);
        b.setAttribute('aria-selected', open ? 'true' : 'false');
    });
}
function wodTradeAmountsText(r) {
    const parts = [];
    if(r.money) parts.push('$' + formatFullCount(Math.round(r.money)));
    if(r.lumber) parts.push(formatFullCount(Math.round(r.lumber)) + ' bricks');
    if(r.manpower) parts.push(formatFullCount(Math.round(r.manpower)) + ' MP');
    return parts.length ? parts.join(' · ') : 'Nothing yet';
}
function wodTradeCargoText(cargo) {
    return cargo === 'lumber' ? 'Bricks' : cargo === 'manpower' ? 'Manpower' : 'Money';
}
/** The rows of the Routes table: each working site's way to its town, and each pair of joined towns. */
function wodTradeRouteRows(owner) {
    const rows = [], sum = wodTradeSummary(owner), lumpRoute = keys => {
        const out = { money: 0, lumber: 0, manpower: 0, lost: 0 };
        for(const k of keys) { const r = sum.routes[k]; if(!r) continue; out.money += r.money; out.lumber += r.lumber; out.manpower += r.manpower; out.lost += r.lost; }
        return out;
    };
    for(const s of gameData.resourceSites || []) {
        if((s.built | 0) !== owner) continue;
        const key = 's:' + s.id, node = wodTradeNode(key), def = wodSiteDef(s.kind), route = wodTradeSiteRoute(s);
        const keys = Object.keys(sum.routes).filter(k => k.startsWith(key + '>'));
        const pending = !route && wodTradeSitePending(s);
        let status = route ? (route.sea ? 'By sea' : 'By road') : pending ? 'Planning' : 'No route';
        let hint = '';
        if(!route && !pending) {
            const land = wodTradeNodeLand(node);
            const townHere = gameData.cities.some(c => c.owner === owner && wodLandmassOf(wodHexAt(c.q, c.r)) === land);
            hint = townHere ? 'Link it to a town.' : (gameData.docks || []).some(d => d.owner === owner && wodLandmassOf(wodHexAt(d.q, d.r)) === land)
                ? 'Link this island\'s dock by sea to a dock that leads to a town.' : 'Build a dock on this island and link it.';
        }
        rows.push({ from: wodTradeNodeName(node), to: route ? wodTradeNodeName(wodTradeNode(route.to)) : '', status, hint, cargo: wodTradeCargoText(def && def.cargo), got: lumpRoute(keys), focus: key });
    }
    const towns = gameData.cities.filter(c => c.owner === owner), seen = new Set();
    for(const t of towns) {
        const from = wodTradeKeyOfCity(t), r = wodTradeRoutesFrom(owner, from);
        for(const [m, sea] of [[r.land, false], [r.sea, true]]) for(const route of m.values()) {
            const pk = wodTradePairKey(from, route.to) + (sea ? '#s' : '#l');
            if(seen.has(pk)) continue;
            seen.add(pk);
            rows.push({ from: t.name || 'Town', to: wodTradeNodeName(wodTradeNode(route.to)), status: sea ? 'By sea' : 'By road', hint: '', cargo: 'Money both ways',
                got: lumpRoute([from + '>' + route.to, route.to + '>' + from]), focus: from, both: true });
        }
    }
    return rows;
}
function refreshWodTradePanel() {
    const wrap = document.getElementById('tradePanelBody');
    if(!wrap) return;
    const owner = wodLocalPlayerOwner(), esc = wodEscapeHtmlLite, sum = wodTradeSummary(owner);
    const now = wodTradeIsGuest() ? (gameData._mpTradeClock || 0) : wodTradeClock();
    const convoys = gameData.entities.filter(e => e.type === 'convoy' && e.hp > 0 && e.owner === owner);
    const minute = wodTradeLastMinute(owner);
    let html = '<div class="trade-kpis">' +
        '<div class="trade-kpi trade-kpi--money"><span class="trade-kpi-label">Money in the last minute</span><span class="trade-kpi-value">$' + formatFullCount(Math.round(minute.money)) + '</span></div>' +
        '<div class="trade-kpi"><span class="trade-kpi-label">Bricks in the last minute</span><span class="trade-kpi-value">' + formatFullCount(Math.round(minute.lumber)) + '</span></div>' +
        '<div class="trade-kpi"><span class="trade-kpi-label">Manpower in the last minute</span><span class="trade-kpi-value">' + formatFullCount(Math.round(minute.manpower)) + '</span></div>' +
        '<div class="trade-kpi"><span class="trade-kpi-label">Convoys on the road</span><span class="trade-kpi-value">' + convoys.length + '</span></div>' +
        '<div class="trade-kpi' + (sum.lost ? ' is-bad' : '') + '"><span class="trade-kpi-label">Convoys lost in 5 min</span><span class="trade-kpi-value">' + sum.lost + '</span></div>' +
        '</div>';
    html += '<div class="trade-tools">' +
        '<button type="button" class="cities-build-btn" data-trade-act="link">Add a link</button>' +
        '<button type="button" class="cities-build-btn" data-trade-act="dock">Build a dock ($' + formatFullCount(WOD_PRICE_DOCK) + ', ' + WOD_BUILD_LUMBER.dock + ' bricks)</button>' +
        '</div>';
    // exchange
    if(!gameData._spectator) {
        html += '<h3 class="trade-h">Exchange</h3><p class="trade-exchange-note">Swap money, bricks and manpower at a poor rate: you give about three and a half times the worth of what you get. Use it when you run short of one.</p>' +
            '<div class="trade-table-wrap"><table class="cities-chart trade-table trade-exchange"><thead><tr><th>You get</th><th colspan="2">Pay with</th></tr></thead><tbody>';
        const market = wodMarketNow();
        if(market) {
            const left = Math.ceil(wodMarketSecondsLeft()), clock = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
            const table = '<div class="trade-table-wrap"><table class="cities-chart trade-table trade-exchange">';
            const line = '<p class="trade-market"><strong>' + esc(market.title) + '</strong> ' + esc(market.now) +
                ' <span class="trade-market-left">Ends in ' + clock + '</span></p>';
            html = html.replace(table, () => line + table);
        }
        for(const get of ['lumber', 'money', 'manpower']) {
            const offer = WOD_TRADE_EXCHANGE[get];
            html += '<tr><td><strong>' + wodTradeResourceText(get, offer.get) + '</strong></td>';
            for(const pay of Object.keys(offer.pay)) {
                const cost = wodTradeExchangeCost(get, pay), moved = cost > offer.pay[pay] ? ' is-dearer' : cost < offer.pay[pay] ? ' is-cheaper' : '';
                html += '<td><button type="button" class="cities-build-btn' + moved + '" data-trade-swap="' + get + ':' + pay + '"' + (wodTradeExchangeError(owner, get, pay) ? ' disabled' : '') + '>' + wodTradeResourceText(pay, cost) + '</button></td>';
            }
            html += '</tr>';
        }
        html += '</tbody></table></div>';
    }
    // routes
    const routes = wodTradeRouteRows(owner);
    html += '<h3 class="trade-h">Routes</h3>';
    if(!routes.length) html += '<div class="cities-empty">No routes yet. Build a mine, brickworks or salt works, or take a second town.</div>';
    else {
        html += '<div class="trade-table-wrap"><table class="cities-chart trade-table"><thead><tr><th>From</th><th>To</th><th>Way</th><th>Carries</th><th>Delivered in 5 min</th><th>Lost in 5 min</th></tr></thead><tbody>';
        for(const r of routes) {
            html += '<tr' + (r.status === 'No route' ? ' class="trade-row-bad"' : '') + '><td><button type="button" class="cities-name-btn" data-trade-focus="' + esc(r.focus) + '">' + esc(r.from) + '</button></td>' +
                '<td>' + (r.to ? esc(r.to) : '<span class="trade-hint-cell">' + esc(r.hint) + '</span>') + '</td><td>' + esc(r.status) + '</td><td>' + esc(r.cargo) + '</td>' +
                '<td><span class="cities-yield">' + esc(wodTradeAmountsText(r.got)) + '</span></td><td>' + (r.got.lost ? '<span class="trade-bad">' + r.got.lost + '</span>' : '0') + '</td></tr>';
        }
        html += '</tbody></table></div>';
    }
    // links
    const links = (gameData.tradeLinks || []).filter(l => l.owner === owner);
    html += '<h3 class="trade-h">Links</h3>';
    if(!links.length) html += '<div class="cities-empty">No links yet.</div>';
    else {
        html += '<div class="trade-table-wrap"><table class="cities-chart trade-table"><thead><tr><th>Link</th><th>Kind</th><th>Length</th><th>Convoys</th><th>Taken in 5 min</th><th></th></tr></thead><tbody>';
        for(const l of links) {
            const na = wodTradeNode(l.a), nb = wodTradeNode(l.b), cells = l.hexes ? l.hexes.length : l.cells | 0, caps = wodTradeRecentCaps(l, now);
            const planned = wodTradeLinkPlanned(l);
            const len = !planned ? 'Planning' : cells === 1 ? '1 tile' : cells + ' tiles';
            const kind = l.sea ? 'Sea lane' : 'Road';
            const sel = gameData._tradeHighlight === l.id ? ' cities-row--selected' : '';
            html += '<tr class="trade-link-row' + sel + (caps >= 2 ? ' trade-row-bad' : '') + '"><td><button type="button" class="cities-name-btn" data-trade-show="' + esc(l.id) + '">' +
                '<span>' + esc(wodTradeNodeName(na)) + '</span> <span aria-hidden="true">↔</span> <span>' + esc(wodTradeNodeName(nb)) + '</span></button></td>' +
                '<td>' + kind + '</td><td>' + esc(len) + '</td><td>' + (l.passed | 0) + '</td><td>' + (caps ? '<span class="trade-bad">' + caps + '</span>' : '0') + '</td><td><div class="cities-actions">' +
                (l.sea ? '' : '<button type="button" class="cities-build-btn" data-trade-reroute="' + esc(l.id) + '"' + (planned && wodPlayerTreasury(owner) >= WOD_TRADE_REROUTE_PRICE ? '' : ' disabled') +
                    ' title="' + (wodTradeLinkSiteKey(l) ? 'Plan this site\'s way to a town again with the bridges and docks you have now, away from the front and enemy troops'
                        : 'Plan this road again through the land you hold now, over any bridges finished since, away from the front and enemy troops') + '">Re-route $' + formatFullCount(WOD_TRADE_REROUTE_PRICE) + '</button>') +
                '</div></td></tr>';
        }
        html += '</tbody></table></div>';
    }
    // convoys
    html += '<h3 class="trade-h">Convoys on the road</h3>';
    if(!convoys.length) html += '<div class="cities-empty">No convoys on the road right now.</div>';
    else {
        html += '<div class="trade-table-wrap"><table class="cities-chart trade-table"><thead><tr><th>Convoy</th><th>Carries</th><th>To</th><th>Way</th></tr></thead><tbody>';
        for(const c of convoys.slice(0, 60)) {
            const to = gameData.cities.find(t => convoyCityKey(t) === c.convoyToKey) || (c.convoyToKey && wodDockById(c.convoyToKey));
            html += '<tr><td><button type="button" class="cities-name-btn" data-trade-convoy="' + esc(c.uid) + '">' + esc(c.name || 'Convoy') + '</button></td>' +
                '<td>' + esc(wodConvoyCargoText(c)) + '</td><td>' + esc(to ? to.name || 'Town' : '') + '</td><td>' + (c.convoySeaRoute ? 'At sea' : 'On land') + '</td></tr>';
        }
        html += '</tbody></table></div>';
    }
    if(wrap._wodHtml !== html) { wrap._wodHtml = html; wrap.innerHTML = html; }
}
function wodTradeCenterCamera(x, y) {
    const vw = (typeof canvas !== 'undefined' && canvas) ? (canvas.clientWidth || UI.wrapper.clientWidth || 1) : 1;
    const vh = (typeof canvas !== 'undefined' && canvas) ? (canvas.clientHeight || UI.wrapper.clientHeight || 1) : 1;
    const z = gameData.camera.zoom || 1;
    gameData.camera.x = x * z - vw / 2;
    gameData.camera.y = y * z - vh / 2;
}
function wodInitTradePanel() {
    const wrap = document.getElementById('tradePanelBody');
    if(!wrap || wrap._wodTradeInit) return;
    wrap._wodTradeInit = true;
    wrap.addEventListener('click', ev => {
        const t = ev.target.closest('button');
        if(!t || t.disabled) return;
        const act = t.getAttribute('data-trade-act');
        if(act === 'link') { beginTradeLinkPick(); return; }
        if(act === 'dock') { toggleWodTradePanel(false); beginDockBuild(); return; }
        const show = t.getAttribute('data-trade-show');
        if(show) {
            // (the panel closes and the link is drawn in gold on the map for a few seconds)
            const l = wodTradeLinkById(show), na = l && wodTradeNode(l.a), nb = l && wodTradeNode(l.b);
            toggleWodTradePanel(false);
            gameData._tradeHighlight = show;
            gameData._tradeHighlightUntil = performance.now() + 10000;
            if(na && nb) wodTradeCenterCamera((na.obj.x + nb.obj.x) / 2, (na.obj.y + nb.obj.y) / 2);
            return;
        }
        const swap = t.getAttribute('data-trade-swap');
        if(swap) { const [get, pay] = swap.split(':'); wodTradeRequestExchange(get, pay); refreshWodTradePanel(); return; }
        const reroute = t.getAttribute('data-trade-reroute');
        if(reroute) { wodTradeRequestReroute(reroute); refreshWodTradePanel(); return; }
        const focus = t.getAttribute('data-trade-focus'), node = focus && wodTradeNode(focus);
        if(node) { toggleWodTradePanel(false); wodTradeCenterCamera(node.obj.x, node.obj.y); return; }
        const cuid = t.getAttribute('data-trade-convoy');
        if(cuid) {
            const c = gameData.entities.find(e => String(e.uid) === cuid);
            if(c) { toggleWodTradePanel(false); wodTradeCenterCamera(c.x, c.y); }
        }
    });
}
setInterval(() => {
    try {
        if(typeof gameState === 'undefined' || gameState !== 'PLAYING') return;
        if(wodTradeMenuOpen()) refreshWodTradePanel();
        wodRefreshDockCard();
    } catch(e) { /* the panel is redrawn next time */ }
}, 500);
