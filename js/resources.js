// Resource sites, bricks and the convoys that carry them. (Bricks are called lumber in the code: lumberByOwner,
// cargo 'lumber', the 'wood' site and its 'lumbercamp' building, the brickworks. The 'grain' site and its 'farmstead'
// are the salt deposit and the salt works. Until 2026-12-14 players saw timber, lumber camps, farmland and farms.)
// Part of the game script; loaded by index.html in a fixed order (see the list there).
//
// Every faction starts with three empty resource sites in its own land: an ore deposit, a clay deposit and a salt
// deposit. Since 2026-12-15 a skirmish or multiplayer match can give every side two or three of each instead
// (Resources per player in the map setup; the bigger the map, the more it allows: wodSitesPerKind). A site does nothing until its owner builds on it: a mine on ore, a brickworks on clay, a salt works on
// salt. A working site sends a convoy to the nearest of its owner's towns every WOD_SITE_CONVOY_SECONDS:
// money from a mine, bricks from a brickworks, manpower from a salt works. What a convoy carries is paid when it reaches
// the town. On the way an armed enemy that comes close takes it, cargo and all.
// A site whose tile the enemy takes loses its building (like a fort), but the deposit stays: whoever holds the tile
// can build on it again.
// Bricks are the third resource. Every building costs bricks as well as money; bricks come from brickworks and a
// small amount comes in every second while a faction holds a town, so a faction that lost its brickworks can always
// build another one.
// A working site sends its convoys along its side's trade links (js/trade.js) to the nearest town they reach: a road
// by land, planned once through the owner's own land straight through front lines rather than around them, and on
// islands a sea lane between docks. Every convoy keeps to the line it set off on, whoever holds the land along it by
// then (wodStepFixedConvoy); only one whose town is lost on the way, or whose road is cut by water, plans a new one.
// A site with no link to a town sends nothing until it gets one.

const WOD_SITE_KINDS = ['ore', 'wood', 'grain'];
/** What each site is, what is built on it, and what its convoys carry. */
const WOD_SITE_DEFS = {
    ore:   { mode: 'mine',       cargo: 'money',    amount: 240, deposit: 'Ore deposit', building: 'Mine' },
    wood:  { mode: 'lumbercamp', cargo: 'lumber',   amount: 120, deposit: 'Clay deposit', building: 'Brickworks' },
    grain: { mode: 'farmstead',  cargo: 'manpower', amount: 240, deposit: 'Salt deposit', building: 'Salt works' }
};
const WOD_SITE_MODE_KIND = { mine: 'ore', lumbercamp: 'wood', farmstead: 'grain' };
/** A working site sends a convoy this often. */
const WOD_SITE_CONVOY_SECONDS = 24;
/** Convoys move at 80% of the base unit speed. */
const WOD_CONVOY_SPEED_MULT = 0.8;
/** Each town sends a money convoy this often, to the towns it is linked to in turn (js/trade.js wodTradeStepTownConvoys). */
const WOD_TOWN_CONVOY_SECONDS = 24;
/** Money a trade convoy between two towns carries. (Until 2026-12-10 a town sent $300 only once its last convoy had
 *  arrived, so towns far apart traded less; now a small one every WOD_TOWN_CONVOY_SECONDS, like a mine.) */
const WOD_TRADE_CONVOY_VALUE = 55;
const WOD_LUMBER_START = 600;
/** Bricks per second while a faction holds any town (so a lost brickworks can always be rebuilt). */
const WOD_COMMAND_LUMBER = 1;
const WOD_PRICE_MINE = 2500;
const WOD_PRICE_LUMBERCAMP = 1500;
const WOD_PRICE_FARMSTEAD = 2000;
/** Lumber each building costs (a bridge: per water cell). Doubled on 2026-12-09: the computer banked ~6,500 unused
 *  lumber by minute 25. */
const WOD_BUILD_LUMBER = { factory: 600, harbor: 300, farm: 400, fort: 400, hospital: 400, bridge: 160, mine: 300, lumbercamp: 120, farmstead: 240 };
const WOD_SITE_MODES = ['mine', 'lumbercamp', 'farmstead'];

function wodIsSiteMode(mode) { return mode === 'mine' || mode === 'lumbercamp' || mode === 'farmstead'; }
function wodSiteDef(kind) { return WOD_SITE_DEFS[kind] || null; }
function wodSiteModePrice(mode) { return mode === 'mine' ? WOD_PRICE_MINE : mode === 'lumbercamp' ? WOD_PRICE_LUMBERCAMP : mode === 'farmstead' ? WOD_PRICE_FARMSTEAD : 0; }
function wodBuildLumberCost(mode, cells) {
    const n = WOD_BUILD_LUMBER[mode] || 0;
    return mode === 'bridge' ? n * Math.max(1, cells || 1) : n;
}

// ---------- lumber treasury ----------
function wodPlayerLumber(owner) {
    return (gameData.lumberByOwner && gameData.lumberByOwner[owner]) || 0;
}
function wodAddPlayerLumber(owner, n) {
    if(!(owner > 0) || !Number.isFinite(n)) return;
    if(!gameData.lumberByOwner || typeof gameData.lumberByOwner !== 'object') gameData.lumberByOwner = {};
    gameData.lumberByOwner[owner] = Math.max(0, (gameData.lumberByOwner[owner] || 0) + n);
}
function wodDeductPlayerLumber(owner, n) {
    n = Math.max(0, Math.round(n || 0));
    if(!n) return;
    wodBattleMetric(owner, 'lumberSpent', n);
    wodAddPlayerLumber(owner, -n);
}
function wodHasLumberFor(owner, mode, cells) {
    return wodPlayerLumber(owner) >= wodBuildLumberCost(mode, cells);
}
function wodHudLumber() { return wodPlayerLumber(wodLocalPlayerOwner()); }
/** "Not enough lumber for a fort: needs 200 (you have 35)." or '' when there is enough. */
function wodLumberShortText(mode, owner, cells) {
    const need = wodBuildLumberCost(mode, cells), have = Math.floor(wodPlayerLumber(owner));
    if(have >= need) return '';
    const name = (typeof wodProductionLabel === 'function' ? wodProductionLabel(mode) : mode).toLowerCase();
    return 'Not enough bricks for ' + (mode === 'bridge' ? 'this bridge' : 'a ' + name) + ': needs ' + formatFullCount(need) + ' (you have ' + formatFullCount(have) + ').';
}
function wodFormatLumber(n) { return formatFullCount(n) + ' bricks'; }
function wodFormatLumberRate(value) {
    const n = Number(value) || 0;
    return n >= 0 ? '+' + n.toFixed(1) + ' bricks/s' : '-' + Math.abs(n).toFixed(1) + ' bricks/s';
}
/** Lumber coming in each second from holding towns (not counting convoys). */
function wodOwnerCommandLumber(owner) {
    return gameData.cities.some(c => c.owner === owner) ? WOD_COMMAND_LUMBER : 0;
}
function wodStepLumberEconomy(dt) {
    if(!dt || gameData.menuAttractMode && !gameData.resourceSites?.length) return;
    if(gameData.mp?.enabled && !gameData.mp.isHost) return;
    const seen = new Set();
    for(const c of gameData.cities) if(c.owner > 0 && !seen.has(c.owner)) { seen.add(c.owner); wodAddPlayerLumber(c.owner, WOD_COMMAND_LUMBER * dt); }
}

// ---------- sites ----------
function wodResourceSites() { return gameData.resourceSites || (gameData.resourceSites = []); }
function wodSiteAtHex(q, r) {
    for(const s of gameData.resourceSites || []) if(s.q === q && s.r === r) return s;
    return null;
}
/** The faction that may use the site now: whoever holds its tile. */
function wodSiteTileOwner(site) {
    const h = site && wodHexAt(site.q, site.r);
    return h ? h.owner | 0 : 0;
}
/** True while the site's building works: built, and its tile still belongs to the builder. */
function wodSiteActive(site) {
    return !!(site && site.built > 0 && wodSiteTileOwner(site) === site.built);
}
function wodSiteLabel(site) {
    const d = wodSiteDef(site?.kind);
    if(!d) return 'Resource site';
    return site.built > 0 ? d.building : d.deposit;
}
function wodSiteConstructionJob(site) {
    return (gameData.constructionJobs || []).find(j => wodIsSiteMode(j.mode) && j.q === site.q && j.r === site.r) || null;
}
/** Cells a site may stand on: dry, passable, outside towns, free of forts, hospitals and bridges. */
function wodResourceSiteCellOk(h) {
    if(!h || isWaterHex(h) || h.type === 'mountain' || h.type === 'urban' || h.cityId) return false;
    if(typeof isBridgeHex === 'function' && isBridgeHex(h)) return false;
    if(fortAtHexKey(h.q, h.r) || (gameData.hospitals || []).some(x => x.q === h.q && x.r === h.r)) return false;
    return true;
}
function wodSiteKindFit(kind, h) {
    const nb = getNeighborHexes(h);
    if(kind === 'ore') return (h.type === 'hill' ? 3 : 0) + (nb.some(n => n && n.type === 'mountain') ? 2 : 0) + (nb.filter(n => n && n.type === 'hill').length >= 2 ? 1 : 0);
    if(kind === 'wood') return (h.type === 'forest' ? 3 : 0) + Math.min(2, nb.filter(n => n && n.type === 'forest').length * .5);
    return (h.type === 'grass' ? 2.5 : h.type === 'sand' ? .5 : h.type === 'swamp' ? 0 : 1) + (nb.every(n => n && !isWaterHex(n) && n.type !== 'mountain') ? .5 : 0);
}
/** Chebyshev distance field from every land cell held by somebody other than `owner` (or nobody's, off its land). */
function wodSiteHostileDistance(owner) {
    const dist = new Map(), queue = [];
    for(const h of gameData.hexList) {
        if(isWaterHex(h)) continue;
        if(h.owner > 0 && h.owner !== owner) { dist.set(getHexKey(h), 0); queue.push(h); }
    }
    for(let i = 0; i < queue.length; i++) {
        const h = queue[i], d = dist.get(getHexKey(h));
        if(d >= 8) continue;
        for(const n of getNeighborHexes(h)) {
            if(!n) continue;
            const k = getHexKey(n);
            if(dist.has(k)) continue;
            dist.set(k, d + 1); queue.push(n);
        }
    }
    return dist;
}
/** Land cells of `owner` that reach one of its towns over its own dry land. */
function wodSiteReachableOwnLand(owner) {
    const seen = new Set(), queue = [];
    for(const c of gameData.cities) {
        if(c.owner !== owner) continue;
        const h = wodHexAt(c.q, c.r);
        if(h && !seen.has(getHexKey(h))) { seen.add(getHexKey(h)); queue.push(h); }
    }
    for(let i = 0; i < queue.length; i++) {
        for(const n of getNeighborHexes(queue[i])) {
            if(!n || n.owner !== owner || n.type === 'mountain') continue;
            if(isWaterHex(n) && !(typeof isBridgeHex === 'function' && isBridgeHex(n))) continue;
            const k = getHexKey(n);
            if(seen.has(k)) continue;
            seen.add(k); queue.push(n);
        }
    }
    return seen;
}
function wodSiteSeed(owner) {
    const base = (gameData._mapGenSeed >>> 0) || ((gameData.hexList?.length || 1) * 2654435761 >>> 0);
    return (base ^ Math.imul(owner + 7, 0x9e3779b1) ^ Math.imul((gameData.mapRadius | 0) + 3, 0x85ebca6b)) >>> 0;
}
/** Picks the three site cells for one faction. Deterministic for a given map and owner. */
function wodPickResourceSiteCells(owner, kinds = WOD_SITE_KINDS) {
    const towns = gameData.cities.filter(c => c.owner === owner);
    if(!towns.length) return [];
    const rnd = wodMulberry32(wodSiteSeed(owner));
    const reach = wodSiteReachableOwnLand(owner), hostile = wodSiteHostileDistance(owner);
    const taken = (gameData.resourceSites || []).map(s => ({ q: s.q, r: s.r }));
    const picks = [];
    const tooClose = (h, minGap) => taken.some(t => Math.max(Math.abs(t.q - h.q), Math.abs(t.r - h.r)) < minGap);
    const townDist = h => { let d = Infinity; for(const c of towns) d = Math.min(d, Math.max(Math.abs(c.q - h.q), Math.abs(c.r - h.r))); return d; };
    // A tie-break that does not depend on where on the map a cell lies: noise drawn per cell from the owner's seed.
    const noise = new Map();
    const jitter = h => { const k = getHexKey(h); if(!noise.has(k)) noise.set(k, rnd()); return noise.get(k); };
    const cells = gameData.hexList.filter(h => h.owner === owner && wodResourceSiteCellOk(h) && reach.has(getHexKey(h)));
    for(const h of cells) jitter(h);
    for(const kind of kinds) {
        let best = null, bestScore = -Infinity;
        for(const pass of [0, 1, 2]) {
            const lo = pass === 0 ? 3 : 2, hi = pass === 0 ? 9 : pass === 1 ? 12 : 99, gap = pass === 2 ? 2 : 3;
            for(const h of cells) {
                if(tooClose(h, gap)) continue;
                const d = townDist(h);
                if(d < lo || d > hi) continue;
                const front = hostile.has(getHexKey(h)) ? hostile.get(getHexKey(h)) : 9;
                if(pass === 0 && front < 3) continue;
                let spread = 9;
                for(const p of picks) spread = Math.min(spread, Math.max(Math.abs(p.q - h.q), Math.abs(p.r - h.r)));
                const score = wodSiteKindFit(kind, h) * 1.4 - Math.abs(d - 5.5) * .9 + Math.min(front, 6) * .55 + Math.min(spread, 7) * .35 + jitter(h) * .6;
                if(score > bestScore) { bestScore = score; best = h; }
            }
            if(best) break;
        }
        if(!best) continue;
        picks.push({ kind, q: best.q, r: best.r });
        taken.push({ q: best.q, r: best.r });
    }
    return picks;
}
/** Deposits of each kind every side starts with this match: 1, or what the map setup asked for (gameData.sitesPerKind,
 *  1-3). Campaign battles, missions (the tutorial is one) and the menu's background battle keep one of each. */
function wodSitesPerKind() {
    if(gameData._campaignRun || gameData.mission || gameData._launchingMission || gameData.menuAttractMode) return 1;
    const v = gameData.sitesPerKind | 0;
    return v >= 2 ? Math.min(3, v) : 1;
}
function wodMakeResourceSite(kind, h, home) {
    return { id: 'site_' + kind + '_' + h.q + '_' + h.r, kind, q: h.q, r: h.r, x: h.x, y: h.y, home: home | 0, built: 0, cd: WOD_SITE_CONVOY_SECONDS * .5, road: null };
}
/** Places sites in the land of every faction that has a town until it has wodSitesPerKind() of each kind. */
function wodPlaceResourceSitesForOwners(owners) {
    const list = wodResourceSites(), per = wodSitesPerKind();
    let added = 0;
    for(const owner of owners) {
        const have = WOD_SITE_KINDS.map(kind => list.filter(s => s.kind === kind && (s.home === owner || wodSiteTileOwner(s) === owner)).length);
        // (round by round: the first of every kind before any second one, so a side short of room still gets one of each)
        const missing = [];
        for(let round = 0; round < per; round++) WOD_SITE_KINDS.forEach((kind, i) => { if(have[i] <= round) missing.push(kind); });
        if(!missing.length) continue;
        for(const p of wodPickResourceSiteCells(owner, missing)) {
            const h = wodHexAt(p.q, p.r);
            if(!h) continue;
            list.push(wodMakeResourceSite(p.kind, h, owner));
            added++;
        }
    }
    return added;
}
/** Symmetric skirmish maps: the sites of the model faction turned onto every other faction's side. */
function wodSymMirrorResourceSites(ownerIds) {
    const S = typeof wodSymActive === 'function' ? wodSymActive() : null;
    if(!S || !S.ownerOfIdx || !ownerIds || ownerIds.length !== S.players || !ownerIds.every(o => S.idxOfOwner.has(o))) return false;
    const ref = ownerIds.slice().sort((a, b) => a - b)[0], iRef = S.idxOfOwner.get(ref);
    gameData.resourceSites = [];
    wodPlaceResourceSitesForOwners([ref]);
    const model = gameData.resourceSites.slice();
    if(model.length < WOD_SITE_KINDS.length) return false;
    const reachOf = new Map();
    for(const o of ownerIds) {
        if(o === ref) continue;
        const k = wodSymElementBetween(S, iRef, S.idxOfOwner.get(o));
        if(!reachOf.has(o)) reachOf.set(o, wodSiteReachableOwnLand(o));
        const reach = reachOf.get(o);
        for(const m of model) {
            const mh = wodHexAt(m.q, m.r);
            let t = null;
            const mi = mh ? wodSymIndexOf(S, mh) : -1;
            if(mi >= 0) { const ti = wodSymImageIndex(S, mi, k); if(ti >= 0) t = S.cells[ti]; }
            const ok = h => h && h.owner === o && wodResourceSiteCellOk(h) && reach.has(getHexKey(h)) && !wodSiteAtHex(h.q, h.r) &&
                !gameData.resourceSites.some(s => Math.max(Math.abs(s.q - h.q), Math.abs(s.r - h.r)) < 2);
            if(!ok(t)) {
                // three players: the nearest usable cell to the turned spot
                let best = null, bd = Infinity;
                const tx = t ? t.x : null, ty = t ? t.y : null;
                if(tx != null) for(const p of getHexesInRadius(t.q, t.r, 3)) {
                    const h = wodHexAt(p.q, p.r);
                    if(!ok(h)) continue;
                    const dd = (h.x - tx) ** 2 + (h.y - ty) ** 2;
                    if(dd < bd) { bd = dd; best = h; }
                }
                t = best;
            }
            if(t) gameData.resourceSites.push(wodMakeResourceSite(m.kind, t, o));
        }
    }
    // anything the turn could not place is placed the ordinary way
    wodPlaceResourceSitesForOwners(ownerIds);
    return true;
}
/** Called at every match start once the map, towns and borders are final: makes sure every faction with a town has
 *  its sites, wodSitesPerKind() of each kind (a map made in the editor keeps exactly the sites its author placed), and a
 *  lumber stock. */
function wodEnsureResourceSites() {
    if(!Array.isArray(gameData.resourceSites)) gameData.resourceSites = [];
    const owners = [...new Set(gameData.cities.map(c => c.owner).filter(o => o > 0))].sort((a, b) => a - b);
    if(!gameData._resourceSitesAuthored) {
        // a site left from an earlier layout that no longer stands on usable land is dropped and placed afresh
        gameData.resourceSites = gameData.resourceSites.filter(s => WOD_SITE_DEFS[s.kind] && wodResourceSiteCellOk(wodHexAt(s.q, s.r)));
        wodPlaceResourceSitesForOwners(owners);
    }
    for(const s of gameData.resourceSites) {
        const h = wodHexAt(s.q, s.r);
        if(h) { s.x = h.x; s.y = h.y; }
        if(!(s.cd >= 0)) s.cd = WOD_SITE_CONVOY_SECONDS * .5;
    }
    if(!gameData.lumberByOwner || typeof gameData.lumberByOwner !== 'object') gameData.lumberByOwner = {};
    const everyone = new Set(owners);
    for(const u of gameData.entities) if(u.owner > 0) everyone.add(u.owner);
    for(const o of everyone) if(gameData.lumberByOwner[o] == null) gameData.lumberByOwner[o] = wodStartLumberFor(o);
}
/** A map file's starting lumber per side ({owner: amount}), or null when it sets none. */
function wodNormalizeStartLumber(raw) {
    if(!raw || typeof raw !== 'object') return null;
    const out = {};
    for(const [k, v] of Object.entries(raw)) {
        const o = parseInt(k, 10), n = Number(v);
        if(o >= 1 && o <= 8 && Number.isFinite(n) && n >= 0) out[o] = Math.min(1000000, Math.round(n));
    }
    return Object.keys(out).length ? out : null;
}
/** Bricks a side starts the match with: the loaded map's own figure, else the setup's Starting bricks
 *  (gameData._matchStartBricks, set when the match starts), else WOD_LUMBER_START. */
function wodStartLumberFor(owner) {
    const m = !(gameData.mp && gameData.mp.enabled) ? gameData._matchStartLumber : null;
    if(m && m[owner] != null) return m[owner];
    return gameData._matchStartBricks > 0 ? gameData._matchStartBricks : WOD_LUMBER_START;
}
/** A new match: every site empty again, lumber stocks set afresh. */
function wodResetResourceSitesForMatch() {
    for(const s of gameData.resourceSites || []) { s.built = 0; s.cd = WOD_SITE_CONVOY_SECONDS * .5; s.noRoute = 0; s.road = null; }
    gameData.lumberByOwner = {};
    gameData._resourcePops = [];
    if(typeof wodResetTradeForMatch === 'function') wodResetTradeForMatch();
}

// ---------- building on a site ----------
function wodSitePlacementError(site, owner, mode, opts = {}) {
    if(!site) return 'Choose one of the resource sites on your land.';
    const def = wodSiteDef(site.kind);
    if(mode && def.mode !== mode) return 'A ' + wodProductionLabel(mode).toLowerCase() + ' needs ' + (mode === 'mine' ? 'an ore deposit' : mode === 'lumbercamp' ? 'a clay deposit' : 'a salt deposit') + '.';
    const h = wodHexAt(site.q, site.r);
    if(!h || h.owner !== owner) return 'This site is not on your land.';
    if(site.built > 0 && wodSiteActive(site)) return 'This site already has a ' + def.building.toLowerCase() + '.';
    if(!opts.prepaid && wodSiteConstructionJob(site)) return 'Construction is already underway here.';
    if(!opts.prepaid && !opts.editor && !wodOwnerPlans(owner)) {
        const price = wodSiteModePrice(def.mode);
        if(wodPlayerTreasury(owner) < price) return 'Not enough money for a ' + def.building.toLowerCase() + ': needs $' + formatFullCount(price) + ' (you have $' + formatFullCount(Math.floor(wodPlayerTreasury(owner))) + ').';
        const short = wodLumberShortText(def.mode, owner);
        if(short) return short;
    }
    return '';
}
/** Pays for and queues the building (or, prepaid, finishes it). */
function wodPlaceSiteBuilding(site, owner, opts = {}) {
    const def = wodSiteDef(site?.kind);
    if(!def || wodSitePlacementError(site, owner, def.mode, opts)) return false;
    if(!opts.prepaid && !opts.editor) {
        const pay = wodPayOrPlan(owner, wodSiteModePrice(def.mode), wodBuildLumberCost(def.mode));
        if(!pay) { if(owner === wodLocalPlayerOwner()) showNotification(WOD_PLAN_FULL_TEXT); return false; }
        return wodQueueProduction(def.mode, owner, Object.assign({ q: site.q, r: site.r, x: site.x, y: site.y, siteId: site.id }, pay));
    }
    site.built = owner;
    site.road = null;   // (a new building plans its own road, for its first convoy)
    site.cd = Math.min(site.cd || WOD_SITE_CONVOY_SECONDS, WOD_SITE_CONVOY_SECONDS * .5);
    if(!opts.editor) wodRecordOwnerLifetime(owner, def.mode === 'mine' ? 'minesBuilt' : def.mode === 'lumbercamp' ? 'lumberCampsBuilt' : 'farmsteadsBuilt', 1);
    return true;
}
/** Sites a faction could build on now with `mode` (its land, empty, nothing going up), for the placement highlight. */
function wodSitesOpenForMode(owner, mode) {
    return (gameData.resourceSites || []).filter(s => wodSiteDef(s.kind).mode === mode && wodSiteTileOwner(s) === owner &&
        !wodSiteActive(s) && !wodSiteConstructionJob(s));
}
function wodSiteNearestToPoint(x, y, maxDist) {
    let best = null, bd = (maxDist || Infinity) ** 2;
    for(const s of gameData.resourceSites || []) {
        const d = (s.x - x) ** 2 + (s.y - y) ** 2;
        if(d < bd) { bd = d; best = s; }
    }
    return best;
}
/** Click on the map while a site building is being placed. */
function wodHandleSitePlacementClick(worldPos, mode) {
    const owner = wodLocalPlayerOwner();
    const hr = gameData.hexRadius || 20;
    const open = wodSitesOpenForMode(owner, mode);
    let site = null, bd = (hr * 1.6) ** 2;
    for(const s of open) { const d = (s.x - worldPos.x) ** 2 + (s.y - worldPos.y) ** 2; if(d < bd) { bd = d; site = s; } }
    if(!site) site = wodSiteNearestToPoint(worldPos.x, worldPos.y, hr * 1.6);
    const error = wodSitePlacementError(site, owner, mode);
    if(error) { showNotification(error); return true; }
    if(gameData.mp?.enabled && !gameData.mp.isHost) { if(wodMpSendCmd({ kind: 'build', mode, hq: site.q, hr: site.r })) exitBuildPlacementMode(); }
    else if(wodPlaceSiteBuilding(site, owner)) exitBuildPlacementMode();
    return true;
}
/** Capturing a site's tile destroys its building; the deposit stays for whoever holds the tile. */
function wodSyncResourceSiteCaptures() {
    for(const s of gameData.resourceSites || []) {
        if(!(s.built > 0)) continue;
        const h = wodHexAt(s.q, s.r);
        if(!h || !wodIsHostileOwner(h.owner, s.built)) continue;
        const was = s.built;
        s.built = 0; s.cd = WOD_SITE_CONVOY_SECONDS * .5; s.road = null;
        wodEmitStructureDestruction({ ...s, owner: was, built: was }, 'site');
        if(was === wodLocalPlayerOwner()) showNotification('Your ' + wodSiteDef(s.kind).building.toLowerCase() + ' was destroyed. Retake the site to build again.', 'warning', { at: s });
    }
}

// ---------- convoys from sites ----------
function wodStepResourceSites(dt) {
    if(!dt || !gameData.resourceSites?.length) return;
    if(gameData.mp?.enabled && !gameData.mp.isHost) return;
    if(typeof wodCampaignDeployActive === 'function' && wodCampaignDeployActive()) return;
    const now = gameData._aiEconomyClock || 0;
    for(const s of gameData.resourceSites) {
        if(!wodSiteActive(s)) { s.noRoute = 0; continue; }
        s.cd = (s.cd == null ? WOD_SITE_CONVOY_SECONDS : s.cd) - dt;
        if(s.cd > 0) continue;
        // (no way to a town yet, its road still being planned or a dock still missing: it looks again in two seconds)
        const route = wodTradeSiteRoute(s), def = wodSiteDef(s.kind);
        if(!route || !wodTradeSendConvoy(s.built, 's:' + s.id, route, def.cargo, wodSiteCargoAmount(s, s.built))) {
            if(!route && !s.noRoute && !wodTradeSitePending(s)) s.noRoute = now || 1;
            s.cd = 2;
            continue;
        }
        s.noRoute = 0;
        s.cd = WOD_SITE_CONVOY_SECONDS;
    }
}
function wodSiteCargoAmount(site, owner) {
    const def = wodSiteDef(site.kind);
    let amount = def.amount;
    const human = typeof wodMpIsHumanOwner === 'function' ? wodMpIsHumanOwner(owner) : owner === 1;
    if(!human && owner !== 1 && typeof wodAiDifficulty === 'function') amount *= wodAiDifficulty(owner).bonus || 1;
    const levy = gameData.mission?.enemyManpowerRate;
    if(def.cargo === 'manpower' && !human && owner !== 1 && levy >= 0 && levy < 1) amount *= levy;
    return Math.round(amount);
}
/** Towns of `owner` by distance from a point, nearest first. */
function wodOwnTownsByDistance(owner, x, y) {
    return gameData.cities.filter(c => c.owner === owner).sort((a, b) => ((a.x - x) ** 2 + (a.y - y) ** 2) - ((b.x - x) ** 2 + (b.y - y) ** 2));
}
/** A convoy road for `owner` from start to dest, or [] when there is none. rule 'own': only through the owner's own
 *  land; 'direct': its allies' land and nobody's land too. Either way the quickest road: no detour round front lines or
 *  enemy troops (js/movement.js). */
function wodPlanConvoyRoad(owner, startHex, destHex, rule, sea) {
    if(!startHex || !destHex) return [];
    const probe = { type: 'convoy', owner, convoySeaRoute: !!sea, convoyPlan: rule || 'own', x: startHex.x, y: startHex.y };
    // (planned once per site or pair of towns, so the search may run past the frame's usual time limit)
    const path = findPathAroundTerrain(probe, destHex, startHex, false, undefined, true);
    return path.length > 1 && wodPathReachesTarget(path, destHex) && (sea || !wodPathCrossesOpenWater(path)) ? path : [];
}
/** The line a convoy setting off from (x, y) follows along a road (cells), as [[x, y], ...]: worked out when the road is
 *  planned, so the map shows it before the first convoy, and kept, so every convoy on the road follows it
 *  (js/orders.js initConvoyRoute). */
function wodConvoyRoadLine(owner, cells, x, y) {
    if(!cells || cells.length < 2 || cells.some(h => !h)) return null;
    // (tile by tile, through the middle of each cell: the road follows the map's tiles, not a straight cut across them)
    return cells.map(h => [h.x, h.y]);
}
let wodRoadLinesCache = null;
/** The roads drawn on the map, as [owner, x0, y0, x1, y1, ...] each: every trade link that has its road (js/trade.js).
 *  A sea lane is marked by owner + 1000. Worked out at most twice a second; in multiplayer the host sends them
 *  (wodMpConvoyRoadsForNet). */
function wodConvoyRoadLines() {
    if(gameData.mp?.enabled && !gameData.mp.isHost) return gameData._mpConvoyRoadsHexes === gameData.hexes && gameData._mpConvoyRoads || [];
    const now = performance.now();
    if(wodRoadLinesCache && wodRoadLinesCache.gd === gameData.hexes && now - wodRoadLinesCache.at < 500) return wodRoadLinesCache.lines;
    const lines = [];
    for(const l of gameData.tradeLinks || []) {
        if(!l.pts || !l.pts.length || !(l.owner > 0)) continue;
        const na = wodTradeNode(l.a);
        if(!na) continue;
        const a = [l.sea ? l.owner + 1000 : l.owner, Math.round(na.obj.x), Math.round(na.obj.y)];
        for(const p of l.pts) a.push(Math.round(p[0]), Math.round(p[1]));
        lines.push(a);
    }
    const prev = wodRoadLinesCache;
    const same = prev && prev.gd === gameData.hexes && prev.lines.length === lines.length && JSON.stringify(prev.lines) === JSON.stringify(lines);
    wodRoadLinesCache = { gd: gameData.hexes, at: now, lines: same ? prev.lines : lines, ver: same ? prev.ver : ((prev && prev.ver) || 0) + 1 };
    return wodRoadLinesCache.lines;
}
/** Roads for a host snapshot: sent when they change and every few seconds (so a player who joins late gets them). */
function wodMpConvoyRoadsForNet(net, netNow) {
    const lines = wodConvoyRoadLines(), ver = wodRoadLinesCache ? wodRoadLinesCache.ver : 0;
    if(net.roadsVer === ver && netNow - (net.roadsAt || -1e9) < 3000) return undefined;
    net.roadsVer = ver; net.roadsAt = netNow;
    return lines;
}
/** A guest keeps the host's roads (numbers only, bounded). */
function wodMpApplyConvoyRoads(list) {
    if(!Array.isArray(list)) return;
    gameData._mpConvoyRoads = list.slice(0, 400).filter(a => Array.isArray(a) && a.length >= 5 && a.length <= 1200 && a.every(v => typeof v === 'number' && Number.isFinite(v)));
    // (kept with the map they belong to: a new match's map drops the last one's roads)
    gameData._mpConvoyRoadsHexes = gameData.hexes;
}
function wodHexPathWorldLength(path) {
    let n = 0;
    for(let i = 1; i < path.length; i++) n += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    return n;
}
/** A new convoy (trade or site). It moves at WOD_CONVOY_SPEED_MULT of the base speed along a route fixed at the start. */
function wodMakeConvoy(owner, x, y, sea, cargo, amount, fromKey) {
    return Object.assign(wodBlankUnit(), {
        type: 'convoy', owner, convoySeaRoute: !!sea, name: wodConvoyName(cargo, sea, owner),
        x, y, target: null, path: null, orderTarget: null,
        hp: 50, maxHp: 50, speed: WOD_UNIT_BASE_SPEED * WOD_CONVOY_SPEED_MULT, damage: 0, range: 0, attackCooldown: 10,
        selected: false, shake: 0, radius: 6, tradeValue: amount, convoyCargo: cargo, convoyFixed: true, convoyFromKey: fromKey
    });
}
function wodConvoyName(cargo, sea, owner) {
    if(cargo === 'lumber') return 'Brick convoy ' + wodNextConvoyNumber(owner);
    if(cargo === 'manpower') return 'Recruit convoy ' + wodNextConvoyNumber(owner);
    return generateUnitName('convoy', !!sea, owner);
}
function wodNextConvoyNumber(owner) {
    const n = gameData._convoyNumbers || (gameData._convoyNumbers = {});
    n[owner] = (n[owner] || 0) + 1;
    return n[owner];
}
/** What a convoy carries, for labels: 'money', 'lumber' or 'manpower' (old saves: money). */
function wodConvoyCargo(unit) { return unit?.convoyCargo || 'money'; }
function wodConvoyCargoText(unit) {
    const n = unit?.tradeValue || 150, cargo = wodConvoyCargo(unit);
    if(cargo === 'lumber') return formatFullCount(n) + ' bricks';
    if(cargo === 'manpower') return formatFullCount(n) + ' manpower';
    return '$' + formatFullCount(n);
}
/** Pays a convoy's cargo into its owner's stock at a town and shows "+N" over the town. */
function wodDeliverConvoyCargo(unit, city) {
    const value = unit.tradeValue || 150, owner = unit.owner, cargo = wodConvoyCargo(unit);
    if(cargo === 'lumber') wodAddPlayerLumber(owner, value);
    else if(cargo === 'manpower') {
        if(owner === 1) gameData.manpower = (gameData.manpower || 0) + value;
        else { gameData.aiManpowerByOwner ||= {}; gameData.aiManpowerByOwner[owner] = (gameData.aiManpowerByOwner[owner] || 0) + value; }
    } else {
        if(owner === 1) gameData.money += value;
        else { gameData.aiMoneyByOwner ||= {}; gameData.aiMoneyByOwner[owner] = (gameData.aiMoneyByOwner[owner] || 0) + value; }
    }
    wodBattleMetric(owner, 'convoy' + (cargo === 'lumber' ? 'Lumber' : cargo === 'manpower' ? 'Manpower' : 'Money'), value);
    wodRecordOwnerLifetime(owner, 'convoysDelivered', 1);
    wodAddResourcePop(city || unit, owner, cargo, value);
    if(typeof wodTradeNoteDelivery === 'function') wodTradeNoteDelivery(unit, value, cargo);
}
/** Follows the route the convoy chose when it set off, point by point. Nothing on the way changes it. A route over
 *  trade links (js/trade.js) marks each point by land or by sea: the convoy takes to the water and comes ashore at docks. */
function wodStepFixedConvoy(unit, dt) {
    if(!unit.target) return;
    if(unit.target.sea != null) unit.convoySeaRoute = !!unit.target.sea;
    const sea = !!unit.convoySeaRoute;
    // a bridge on the road that has gone, or a town at the end that is no longer ours: plan once more from here
    const next = getNearestHexToPoint(unit.target.x, unit.target.y);
    if(next && !sea && isWaterHex(next) && !(typeof isBridgeHex === 'function' && isBridgeHex(next)) && !wodPointOnBridgeForUnit(unit, unit.target.x, unit.target.y, 1.2)) {
        if(!unit._convoyReplanned) { unit._convoyReplanned = true; rerouteConvoyAfterOwnerChange(unit, null); }
        else { unit.hp = 0; }
        return;
    }
    let left = (unit.speed || WOD_UNIT_BASE_SPEED) * getUnitSpeedMultiplier(unit) * WOD_MOVE_SPEED_FACTOR * dt;
    let guard = 0;
    while(unit.target && left > 1e-4 && guard++ < 12) {
        const dx = unit.target.x - unit.x, dy = unit.target.y - unit.y, d = Math.hypot(dx, dy);
        if(d <= left) {
            unit.x = unit.target.x; unit.y = unit.target.y; left -= d;
            if(unit.path && unit.path.length) { wodTakeNextPathTarget(unit); if(unit.target && unit.target.sea != null) unit.convoySeaRoute = !!unit.target.sea; continue; }
            wodUnitArrivedAtTarget(unit);
            return;
        }
        unit._lastFacingAngle = Math.atan2(dy, dx);
        unit.x += dx / d * left; unit.y += dy / d * left; left = 0;
    }
    const h = getNearestHexToPoint(unit.x, unit.y);
    unit.inWater = !!(h && isWaterHex(h) && !sea && !(typeof isBridgeHex === 'function' && isBridgeHex(h)));
}

// ---------- "+N" over a town when a convoy arrives ----------
const WOD_RESOURCE_POP_SECONDS = 2.4;
const WOD_RESOURCE_POP_COLORS = { money: '#f7d154', lumber: '#e0805a', manpower: '#8fd18b' };
function wodAddResourcePop(at, owner, cargo, value) {
    if(!at || !Number.isFinite(at.x)) return;
    const lo = wodLocalPlayerOwner();
    if(owner !== lo && !gameData._spectator?.active) return;
    const pops = gameData._resourcePops || (gameData._resourcePops = []);
    const text = cargo === 'lumber' ? '+' + formatFullCount(value) + ' bricks' : cargo === 'manpower' ? '+' + formatFullCount(value) + ' MP' : '+$' + formatFullCount(value);
    // several deliveries to one town at once are stacked, not drawn over each other
    const stack = pops.filter(p => Math.hypot(p.x - at.x, p.y - at.y) < 4 && p.t < .9).length;
    pops.push({ x: at.x, y: at.y, text, color: WOD_RESOURCE_POP_COLORS[cargo] || '#fff', t: 0, stack });
    if(pops.length > 40) pops.splice(0, pops.length - 40);
}
/** Any short note rising from a place on the map, such as "+1 Infantry" when an order is placed there
 *  (js/production.js wodAddOrderPop), with an optional smaller second line. Only the local player's are made. */
function wodAddTextPop(at, text, color, sub) {
    if(!at || !Number.isFinite(at.x) || !text) return;
    const pops = gameData._resourcePops || (gameData._resourcePops = []);
    const stack = pops.filter(p => Math.hypot(p.x - at.x, p.y - at.y) < 4 && p.t < .9).length;
    // (timed by the clock, not the match: a guest's game does not step the match, and the note shows while paused too)
    pops.push({ x: at.x, y: at.y, text, color: color || '#fff', t: 0, stack, sub: sub || '', born: performance.now(), place: at });
    if(pops.length > 40) pops.splice(0, pops.length - 40);
}
function wodStepResourcePops(dt) {
    const pops = gameData._resourcePops;
    if(!pops?.length) return;
    for(let i = pops.length - 1; i >= 0; i--) {
        if(pops[i].born) continue;
        pops[i].t += dt;
        if(pops[i].t >= WOD_RESOURCE_POP_SECONDS) pops.splice(i, 1);
    }
}
function wodDrawResourcePops(ctx) {
    const pops = gameData._resourcePops;
    if(!pops?.length) return;
    const z = Math.max(.05, gameData.camera?.zoom || 1), size = Math.max(11, 15 / Math.sqrt(z));
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '800 ' + size + 'px system-ui, sans-serif';
    ctx.lineJoin = 'round';
    const now = performance.now();
    for(let i = pops.length - 1; i >= 0; i--) if(pops[i].born && now - pops[i].born >= WOD_RESOURCE_POP_SECONDS * 1000) pops.splice(i, 1);
    for(const p of pops) {
        if(p.born) p.t = (now - p.born) / 1000;
        const k = p.t / WOD_RESOURCE_POP_SECONDS;
        // (a note for an order rises from over the town's strip: js/render.js)
        const base = p.place && typeof wodProductionStripAnchorY === 'function' ? wodProductionStripAnchorY(p.place) - (WOD_STRIP_H + 4) * wodStripScale() - size * .6 : p.y - (gameData.hexRadius || 20) * 1.15;
        const y = base - k * 26 / Math.sqrt(z) - p.stack * size * (p.sub ? 1.9 : 1.1);
        ctx.globalAlpha = k < .15 ? k / .15 : k > .7 ? Math.max(0, (1 - k) / .3) : 1;
        ctx.lineWidth = Math.max(2.5, size * .26);
        ctx.strokeStyle = 'rgba(12,16,22,.9)';
        ctx.strokeText(p.text, p.x, y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x, y);
        if(p.sub) {
            ctx.font = '700 ' + size * .72 + 'px system-ui, sans-serif';
            ctx.lineWidth = Math.max(2, size * .2);
            ctx.strokeText(p.sub, p.x, y + size * .95);
            ctx.fillStyle = '#ffb36b';
            ctx.fillText(p.sub, p.x, y + size * .95);
            ctx.font = '800 ' + size + 'px system-ui, sans-serif';
        }
    }
    ctx.restore();
}

// ---------- what a faction earns from sites (for tooltips and the HUD) ----------
/** Average income per second from a faction's working sites of one cargo. */
function wodSiteOutputRate(owner, cargo) {
    let n = 0;
    for(const s of gameData.resourceSites || []) {
        if(!wodSiteActive(s) || s.built !== owner) continue;
        const def = wodSiteDef(s.kind);
        if(def.cargo === cargo) n += wodSiteCargoAmount(s, owner) / WOD_SITE_CONVOY_SECONDS;
    }
    return n;
}
function wodSiteBreakdownLines(owner, cargo) {
    const lines = [];
    for(const s of gameData.resourceSites || []) {
        const def = wodSiteDef(s.kind);
        if(def.cargo !== cargo || wodSiteTileOwner(s) !== owner) continue;
        const amount = wodSiteCargoAmount(s, owner);
        const value = cargo === 'money' ? '$' + formatFullCount(amount) : cargo === 'lumber' ? formatFullCount(amount) : formatFullCount(amount) + ' MP';
        if(wodSiteActive(s) && s.built === owner) {
            const idle = s._idle && (gameData._aiEconomyClock || 0) - s._idle < WOD_SITE_CONVOY_SECONDS * 1.5;
            lines.push({ label: def.building, value: value + ' / ' + WOD_SITE_CONVOY_SECONDS + 's',
                detail: idle ? 'No road to any of your towns: nothing is sent until there is one.' : 'Sends a convoy to your nearest town every ' + WOD_SITE_CONVOY_SECONDS + ' seconds. Paid when it arrives.' });
        } else if(wodSiteConstructionJob(s)) {
            lines.push({ label: def.building, value: 'building', detail: 'Under construction.' });
        } else {
            lines.push({ label: def.deposit, value: 'empty', detail: 'Build a ' + def.building.toLowerCase() + ' here to use it.' });
        }
    }
    return lines;
}
/** The convoys of one cargo still on their way, as one line (null when there are none). */
function wodConvoysOnRoadLine(owner, cargo) {
    const moving = gameData.entities.filter(e => e.type === 'convoy' && e.hp > 0 && e.owner === owner && wodConvoyCargo(e) === cargo);
    if(!moving.length) return null;
    const total = moving.reduce((n, e) => n + (e.tradeValue || 150), 0);
    const value = cargo === 'money' ? '$' + formatFullCount(total) : cargo === 'lumber' ? formatFullCount(total) : formatFullCount(total) + ' MP';
    return { label: moving.length === 1 ? '1 convoy on the road' : moving.length + ' convoys on the road', value, detail: 'Paid when they reach a town. An enemy that catches them takes the cargo.' };
}
function wodBuildLumberBreakdownHtml(owner) {
    const command = wodOwnerCommandLumber(owner);
    let html = '<div class="wod-hud-tip-title">Bricks</div>' + wodHudTipHead('Every second');
    if(command > 0) html += wodHudTipRow('Holding a town', wodFormatLumberRate(command), '', 'Comes in while you hold any town.');
    html += wodHudTipRow('Per second', wodFormatLumberRate(wodHudLumberNetPerSec()), 'wod-hud-tip-row--total');
    html += wodHudTipTradeHtml(owner, 'lumber');
    html += wodHudTipRow('In stock', formatFullCount(wodPlayerLumber(owner)), 'wod-hud-tip-row--total');
    html += '<div class="wod-hud-tip-note">Every building costs bricks as well as money.</div>';
    return html;
}

// ---------- drawing ----------
/** Each resource has its own colour on the map, in the key and in the "+N" over a town: gold money, brick red bricks, green manpower. */
const WOD_SITE_COLORS = { ore: '#f2c94c', wood: '#e0805a', grain: '#8fd18b' };
/** Map previews (skirmish setup, the lobby): every deposit as a small mark in its resource's colour, a diamond for ore,
 *  a square for clay and a circle for salt, as in the key over the preview (.wod-site-mark, css/game.css). */
function wodDrawPreviewSites(ctx, sites, cx, cy, scale) {
    const r = Math.max(3.4, (gameData.hexRadius || 20) * scale * 1.3);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.2, r * .4);
    ctx.strokeStyle = 'rgba(12, 12, 12, .85)';
    for(const s of sites) {
        if(!s || s.x == null || s.y == null) continue;
        const x = cx + s.x * scale, y = cy + s.y * scale;
        ctx.fillStyle = WOD_SITE_COLORS[s.kind] || '#ffffff';
        ctx.beginPath();
        if(s.kind === 'ore') { const d = r * 1.2; ctx.moveTo(x, y - d); ctx.lineTo(x + d, y); ctx.lineTo(x, y + d); ctx.lineTo(x - d, y); ctx.closePath(); }
        else if(s.kind === 'wood') ctx.rect(x - r * .85, y - r * .85, r * 1.7, r * 1.7);
        else ctx.arc(x, y, r * .95, 0, Math.PI * 2);
        // (the dark edge first, then the colour over its inner half)
        ctx.stroke();
        ctx.fill();
    }
    ctx.restore();
}
/** Site art in the map pack in use. kind: a deposit ('ore', 'wood', 'grain') or a building ('mine', 'lumbercamp', 'farmstead'). */
function wodDrawSiteArt(ctx, kind, x, y, color, scale, era) {
    era = era || wodGetRenderPeriod();
    if(wodDioramaMapActive()) { WodDiorama.structure(ctx, kind, x, y, color, (scale || 1) * 1.2, era); return; }
    WodBoardArt.site(ctx, wodBoardMapActive() || 'sticker', kind, x, y, color, (scale || 1) * .78, era);
}
/** The ring on the ground in the resource's colour: dashed while the site is empty, solid once it works. */
function wodDrawSiteGround(ctx, site, working) {
    const hr = gameData.hexRadius || 20, col = WOD_SITE_COLORS[site.kind] || '#ffffff';
    ctx.save();
    ctx.fillStyle = col + (working ? '33' : '22');
    ctx.beginPath(); ctx.arc(site.x, site.y + 1, hr * .98, 0, Math.PI * 2); ctx.fill();
    // (a dark edge under the coloured ring keeps it clear on grass, sand and snow alike)
    ctx.strokeStyle = 'rgba(12,16,22,.5)'; ctx.lineWidth = (working ? 2.4 : 2) + 2;
    if(!working) ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = working ? 2.4 : 2;
    ctx.stroke();
    ctx.restore();
}
/** A small round sign by the site: a coin for ore, a brick for clay, a heap of salt for salt. It grows as the
 *  map is zoomed out so sites stay easy to spot. */
function wodDrawSiteBadge(ctx, site) {
    const hr = gameData.hexRadius || 20, z = Math.max(.05, gameData.camera?.zoom || 1);
    const r = Math.min(15, 5.5 * Math.max(1, .8 / z)), x = site.x + hr * .72, y = site.y - hr * .7;
    const col = WOD_SITE_COLORS[site.kind] || '#fff';
    ctx.save();
    ctx.translate(x, y); ctx.scale(r / 5.5, r / 5.5);
    ctx.fillStyle = 'rgba(12,16,22,.82)'; ctx.beginPath(); ctx.arc(0, 0, 6.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(12,16,22,.85)'; ctx.fillStyle = 'rgba(12,16,22,.85)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
    if(site.kind === 'ore') {
        ctx.font = '900 8px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, .5);
    } else if(site.kind === 'wood') {
        ctx.fillStyle = '#a9472c'; ctx.fillRect(-3.8, -2.1, 7.6, 4.2); ctx.strokeRect(-3.8, -2.1, 7.6, 4.2);
        ctx.strokeStyle = '#f3c2a6'; ctx.beginPath(); ctx.moveTo(-3.0999999999999996, -1.4000000000000001); ctx.lineTo(3.0999999999999996, -1.4000000000000001); ctx.stroke();
        ctx.fillStyle = 'rgba(12,16,22,.85)'; for(const hx of [-1.9, 0, 1.9]) { ctx.beginPath(); ctx.arc(hx, 0.42000000000000004, 0.5880000000000001, 0, Math.PI * 2); ctx.fill(); }
    } else {
        wodSaltHeapPath(ctx, 0, 3, 4, 6.4); ctx.fillStyle = '#fbfaf5'; ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}
/** A rounded heap of salt standing on y=by (the site and convoy signs). */
function wodSaltHeapPath(ctx, cx, by, hw, h) {
    ctx.beginPath(); ctx.moveTo(cx - hw, by);
    ctx.bezierCurveTo(cx - hw * .7, by - h * .5, cx - hw * .4, by - h, cx, by - h);
    ctx.bezierCurveTo(cx + hw * .4, by - h, cx + hw * .7, by - h * .5, cx + hw, by);
    ctx.closePath();
}
/** One site: its ring, then the building (where you can see it) or the bare deposit, then its sign.
 *  opts.ghost draws only the building (the falling-down picture when a site is taken). */
function wodDrawResourceSite(ctx, site, opts = {}) {
    const def = wodSiteDef(site?.kind);
    if(!def || !Number.isFinite(site.x) || !Number.isFinite(site.y)) return;
    const era = wodGetRenderPeriod();
    if(opts.ghost) { wodDrawSiteArt(ctx, def.mode, site.x, site.y, wodFactionColor(opts.built || site.built) || '#95a5a6', 1, era); return; }
    const lo = wodLocalPlayerOwner();
    // (an enemy building is shown only while its tile is in sight; out of sight you see the deposit)
    const shown = wodSiteActive(site) && (wodIsFriendlyOwner(site.built, lo) || wodFogHexVisible(wodHexAt(site.q, site.r)));
    wodDrawSiteGround(ctx, site, shown);
    if(shown) wodDrawSiteArt(ctx, def.mode, site.x, site.y, wodFactionColor(site.built) || '#95a5a6', 1, era);
    else wodDrawSiteArt(ctx, site.kind, site.x, site.y, null, 1, era);
    wodDrawSiteBadge(ctx, site);
}
/** While a mine, brickworks or salt works is being placed: the sites it can go on pulse. */
function wodDrawSitePlacementHighlight(ctx) {
    const mode = gameData.buildMode;
    if(!wodIsSiteMode(mode)) return;
    const hr = gameData.hexRadius || 20, z = Math.max(.05, gameData.camera?.zoom || 1);
    const pulse = .5 + .5 * Math.sin(performance.now() / 260);
    const open = wodSitesOpenForMode(wodLocalPlayerOwner(), mode);
    ctx.save();
    ctx.lineWidth = 3 / Math.sqrt(z);
    for(const s of open) {
        ctx.strokeStyle = 'rgba(255,255,255,' + (.55 + .45 * pulse) + ')';
        ctx.beginPath(); ctx.arc(s.x, s.y + 1, hr * (1.08 + .1 * pulse), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
}
/** Map layer between towns and other structures (js/render.js draw()). */
function wodDrawResourceSitesLayer(ctx, view) {
    const sites = gameData.resourceSites;
    if(!sites || !sites.length) return;
    if(gameData.layers?.resources !== false) {
        const pad = (gameData.hexRadius || 20) * 2.2;
        for(const s of sites) {
            if(view && view.wodCull && (s.x < view.camL - pad || s.x > view.camR + pad || s.y < view.camT - pad || s.y > view.camB + pad)) continue;
            wodDrawResourceSite(ctx, s);
        }
    }
    // (the placement highlight is the tool's only feedback, so it shows with the layer hidden too)
    if(typeof gameState !== 'undefined' && gameState === 'PLAYING') wodDrawSitePlacementHighlight(ctx);
}

// ---------- map files, multiplayer ----------
/** Sites listed in a map file ({ kind, q, r } each), checked against the map: unknown kinds, cells off the map and
 *  doubles are dropped. */
function wodResourceSitesFromMapData(mapData) {
    const out = [], seen = new Set();
    for(const raw of (mapData && Array.isArray(mapData.resourceSites) ? mapData.resourceSites : [])) {
        if(!raw || !WOD_SITE_DEFS[raw.kind]) continue;
        const q = Number(raw.q), r = Number(raw.r), key = q + ',' + r;
        if(!Number.isFinite(q) || !Number.isFinite(r) || seen.has(key)) continue;
        const h = wodHexAt(q, r);
        if(!h || isWaterHex(h)) continue;
        seen.add(key);
        const site = wodMakeResourceSite(raw.kind, h, raw.home | 0);
        if(raw.built > 0) site.built = raw.built | 0;
        out.push(site);
    }
    return out;
}
/** Guests: the host's site list (what is built where, and when each sends its next convoy). */
function wodMpApplyResourceSites(list) {
    const byId = new Map((gameData.resourceSites || []).map(s => [s.id, s]));
    const next = [];
    for(const n of list || []) {
        if(!n || !WOD_SITE_DEFS[n.kind]) continue;
        const s = byId.get(n.id) || {};
        s.id = n.id; s.kind = n.kind; s.q = n.q; s.r = n.r; s.x = n.x; s.y = n.y; s.built = n.built | 0; s.cd = n.cd;
        if(n.home != null) s.home = n.home | 0;
        else if(s.home == null) s.home = 0;
        next.push(s);
    }
    gameData.resourceSites = next;
}
/** The cargo sign over a convoy (ctx at the convoy): a gold coin for money, a brick for bricks, a recruit for manpower. */
function wodDrawConvoyCargoBadge(ctx, unit, ur) {
    const cargo = wodConvoyCargo(unit), z = Math.max(.05, gameData.camera?.zoom || 1);
    const k = Math.min(2.4, Math.max(1, .75 / z)) * Math.max(.8, (ur || 10) / 12);
    const col = WOD_RESOURCE_POP_COLORS[cargo] || '#f7d154';
    ctx.save();
    ctx.translate((ur || 10) * .95, -(ur || 10) * 1.0);
    ctx.scale(k, k);
    ctx.fillStyle = 'rgba(12,16,22,.85)'; ctx.beginPath(); ctx.arc(0, 0, 5.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, 4.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = ctx.strokeStyle = 'rgba(12,16,22,.88)'; ctx.lineWidth = 1;
    if(cargo === 'lumber') {
        ctx.fillStyle = '#a9472c'; ctx.fillRect(-3, -1.7, 6, 3.4); ctx.strokeRect(-3, -1.7, 6, 3.4);
        ctx.strokeStyle = '#f3c2a6'; ctx.beginPath(); ctx.moveTo(-2.3, -1); ctx.lineTo(2.3, -1); ctx.stroke();
        ctx.fillStyle = 'rgba(12,16,22,.85)'; for(const hx of [-1.5, 0, 1.5]) { ctx.beginPath(); ctx.arc(hx, 0.34, 0.47600000000000003, 0, Math.PI * 2); ctx.fill(); }
    } else if(cargo === 'manpower') {
        ctx.beginPath(); ctx.arc(0, -1.5, 1.35, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-2.4, 2.9); ctx.quadraticCurveTo(0, -1.1, 2.4, 2.9); ctx.closePath(); ctx.fill();
    } else {
        ctx.font = '900 6.6px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, .4);
    }
    ctx.restore();
}
/** How many working buildings of one kind ('mine', 'lumbercamp', 'farmstead') a faction has. */
function wodOwnerSiteCount(owner, mode) {
    let n = 0;
    for(const s of gameData.resourceSites || []) if(s.built === owner && wodSiteActive(s) && wodSiteDef(s.kind).mode === mode) n++;
    return n;
}

// ---------- map key ----------
const WOD_SITE_KEY_TEXT = { ore: 'Ore deposit: build a mine for money', wood: 'Clay deposit: build a brickworks for bricks', grain: 'Salt deposit: build a salt works for manpower' };
const _wodSiteKeySwatches = new Map();
/** The site's sign (coin, brick, heap of salt) for the map key: the same sign that stands by every site on the map. */
function wodSiteKeySwatchUrl(kind) {
    const key = kind;
    if(_wodSiteKeySwatches.has(key)) return _wodSiteKeySwatches.get(key);
    let url = '';
    try {
        const c = document.createElement('canvas'); c.width = c.height = 48;
        const g = c.getContext('2d');
        const hr = gameData.hexRadius, z = gameData.camera && gameData.camera.zoom;
        gameData.hexRadius = 20; if(gameData.camera) gameData.camera.zoom = 1;
        // (the sign is drawn beside a site's centre: shift it back to the middle and enlarge it)
        g.translate(24, 24); g.scale(3.4, 3.4); g.translate(-20 * .72, 20 * .7);
        try { wodDrawSiteBadge(g, { kind, x: 0, y: 0 }); }
        finally { gameData.hexRadius = hr; if(gameData.camera) gameData.camera.zoom = z; }
        url = c.toDataURL();
    } catch(_) {}
    _wodSiteKeySwatches.set(key, url);
    return url;
}
function wodSiteKeyRowsHtml() {
    if(!gameData.resourceSites || !gameData.resourceSites.length) return '';
    return WOD_SITE_KINDS.map(kind => {
        const url = wodSiteKeySwatchUrl(kind);
        return '<div class="terrain-key-row terrain-key-row--site"><span class="terrain-swatch terrain-swatch--site" style="background:' +
            (url ? 'url(' + url + ') center/contain no-repeat' : WOD_SITE_COLORS[kind]) + '"></span><span class="terrain-key-site-text">' + WOD_SITE_KEY_TEXT[kind] + '</span></div>';
    }).join('');
}
