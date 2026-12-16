'use strict';
// Resource sites (js/resources.js): ore, clay and salt deposits, the mines, brickworks and salt works built on
// them, their convoys of money, lumber and manpower, and lumber as a building cost.
//  - every side with a town starts with one site of each kind on its own land, empty, and 600 lumber; the map key
//    lists them and the Resources layer button hides them;
//  - the computer starts its three buildings in its opening;
//  - placing: only on your own land, the matching building, with the money and the lumber; it is paid at once and
//    built in 40 s; factories and the other buildings need lumber too;
//  - a working site sends a convoy every 24 s: money, lumber or manpower, at 80% of the base speed, and a "+N"
//    rises over the town it reaches;
//  - a site is linked to a town (js/trade.js): the link's road is planned once through its owner's own land; every
//    convoy takes it, an enemy push onto it changes nothing, and a site lost and built again (or its town lost) loses
//    the link and gets a new one; towns are linked to each other the same way, and money convoys run on those links;
//  - taking a site's tile destroys the building, the deposit stays and the new owner may build there;
//  - map files keep exactly their own valid sites; saves keep sites and lumber, and saves from before sites get them;
//  - multiplayer guests take the host's site list, and convoy cargo travels with the unit;
//  - a convoy taken on its road heads for the captor's nearest town and pays him there;
//  - the tutorial has three sites by Fort Dawn and a working enemy mine, and its mine and convoy steps follow the factory;
//  - every shop battle and campaign stage map gives every side with a town its three sites, and a launched shop
//    battle and an Ashen Front battle have them in play.
const H = require('./lib/harness'), assert = require('assert/strict'), path = require('path');
const OUT = H.outDir('verify-resource-sites');
const STEP = `(s => { for(let i = 0; i < s / .05; i++) { wodBeginSimPfBudget(8); gameData._wodPfFrameActive = true; try { update(.05); } finally { gameData._wodPfFrameActive = false; } wodDrainAiMoveQueue(); } })`;

(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = H.collectErrors(page);
    try {
        await H.gotoAutostart(page, url);
        await H.closeChangelog(page);

        // ---- the start of a skirmish
        const start = await page.evaluate(() => {
            wodSyncHudDom(); // (the last frame may predate the match's lumber stock)
            const owners = [...new Set(gameData.cities.map(c => c.owner))].filter(o => o > 0).sort();
            const per = {};
            for(const o of owners) per[o] = gameData.resourceSites.filter(s => s.home === o)
                .map(s => s.kind + (wodSiteTileOwner(s) === o ? ' own' : ' NOT OWN') + (wodResourceSiteCellOk(wodHexAt(s.q, s.r)) ? '' : ' BAD CELL') + (s.built ? ' BUILT' : '')).sort();
            return {
                owners, per, lumber: owners.map(o => Math.round(wodPlayerLumber(o))),
                key: document.getElementById('terrainKeyBody')?.textContent || '',
                hud: document.querySelector('.wod-hud-compact-total[data-ui-sync="ui-lumber"]')?.textContent || '',
                // (the bar shows whole lumber, rounded down: 599 while the stock is 599.6)
                hudWant: formatFullCount(Math.floor(wodHudLumber())),
                button: document.getElementById('btnLayerResources')?.classList.contains('active')
            };
        });
        console.log('start', JSON.stringify(start));
        for(const o of start.owners) assert.deepEqual(start.per[o], ['grain own', 'ore own', 'wood own'], 'side ' + o + ' starts with one empty site of each kind on its own land');
        assert.ok(start.lumber.every(n => n === 600), 'every side starts with 600 lumber: ' + start.lumber);
        for(const t of ['Ore deposit', 'Clay deposit', 'Salt deposit']) assert.ok(start.key.includes(t), 'the map key lists ' + t);
        assert.ok(start.hud === start.hudWant && /^(599|600)$/.test(start.hud), 'the top bar shows the lumber stock: ' + start.hud);
        assert.equal(start.button, true, 'the Resources layer button starts on');

        // ---- the computer builds on its sites first
        // (since 2026-12-09 the 600 starting lumber pays for two sites, not three: the third follows once it has the
        // lumber, here handed over so the match doesn't run on and the army stays home for the checks below)
        const aiSnap = `(() => {
            const o = 2, sites = gameData.resourceSites.filter(s => wodSiteTileOwner(s) === o);
            return { going: sites.filter(s => s.built === o || wodSiteConstructionJob(s)?.owner === o).map(s => s.kind).sort(), lumber: Math.round(wodPlayerLumber(o)) };
        })()`;
        const ai = await page.evaluate(`(${STEP})(6), ${aiSnap}`);
        const aiLater = await page.evaluate(`gameData.lumberByOwner[2] = (gameData.lumberByOwner[2] || 0) + WOD_BUILD_LUMBER.mine, (${STEP})(6), ${aiSnap}`);
        console.log('ai', JSON.stringify(ai), 'with lumber', JSON.stringify(aiLater));
        assert.ok(ai.going.includes('wood') && ai.going.length >= 2, 'the computer starts its lumber camp and a second site in its opening');
        assert.ok(ai.lumber < 600, 'and pays lumber for them');
        assert.deepEqual(aiLater.going, ['grain', 'ore', 'wood'], 'and its third once it has the lumber');

        // ---- placing rules and costs (the computer stands still from here)
        const rules = await page.evaluate(() => {
            setGameSpeed(0, true); cancelAnimationFrame(animationFrameId);
            gameData._aiSuspended = { hexes: gameData.hexes, owners: new Set([...new Set(gameData.cities.map(c => c.owner))].filter(o => o > 1)) };
            const P = 1, E = 2, mine = k => gameData.resourceSites.find(s => s.kind === k && wodSiteTileOwner(s) === P), theirs = k => gameData.resourceSites.find(s => s.kind === k && wodSiteTileOwner(s) === E);
            const o = {};
            gameData.money = 50000; gameData.lumberByOwner[P] = 600;
            o.enemyLand = wodSitePlacementError(theirs('ore'), P, 'mine');
            o.wrongKind = wodSitePlacementError(mine('ore'), P, 'farmstead');
            // (the player may place one without the money and it waits for it, js/production.js wodPayOrPlan; the
            // computer still pays first)
            gameData.money = 100; o.playerNoMoney = wodSitePlacementError(mine('ore'), P, 'mine');
            const aiMoney = wodPlayerTreasury(E), aiBricks = wodPlayerLumber(E);
            // (an ore deposit with nothing on it, the computer's for a moment: the computer may have built on all its own)
            const tile = wodHexAt(mine('ore').q, mine('ore').r), tileWas = tile.owner, free = mine('ore');
            tile.owner = E;
            gameData.aiMoneyByOwner[E] = 100; o.noMoney = wodSitePlacementError(free, E, 'mine');
            gameData.aiMoneyByOwner[E] = 50000; gameData.lumberByOwner[E] = 10; o.noLumber = wodSitePlacementError(free, E, 'mine');
            tile.owner = tileWas;
            gameData.aiMoneyByOwner[E] = aiMoney; gameData.lumberByOwner[E] = aiBricks;
            gameData.money = 50000; gameData.lumberByOwner[P] = 10;
            const town = gameData.cities.find(c => c.owner === P && !c.hasFactory && !wodCityProductionJob(c));
            o.factoryNoLumber = cityEligibleForBuildPlacementForOwner(town, 'factory', P);
            o.granaryNoLumber = cityEligibleForBuildPlacementForOwner(town, 'farm', P);
            o.fortNoLumber = typeof canAffordFort === 'function' ? canAffordFort(P) : null;
            gameData.lumberByOwner[P] = 600;
            o.factoryOk = cityEligibleForBuildPlacementForOwner(town, 'factory', P);
            const m0 = gameData.money, l0 = wodPlayerLumber(P);
            o.placed = wodPlaceSiteBuilding(mine('ore'), P);
            o.paid = [m0 - gameData.money, l0 - wodPlayerLumber(P)];
            o.job = wodSiteConstructionJob(mine('ore'))?.total;
            o.again = wodSitePlacementError(mine('ore'), P, 'mine');
            o.open = wodSitesOpenForMode(P, 'mine').length;
            o.income = [getCityIncome({ hasFactory: true }), getCityIncome({}), getCityManpowerIncome({ hasFarm: true }), getCityManpowerIncome({})];
            o.granary = wodProductionLabel('farm');
            o.labels = [wodProductionLabel('mine'), wodProductionLabel('lumbercamp'), wodProductionLabel('farmstead')];
            o.prices = WOD_SITE_MODES.map(m => [wodSiteModePrice(m), wodBuildLumberCost(m)]);
            return o;
        });
        console.log('rules', JSON.stringify(rules));
        assert.match(rules.enemyLand, /not on your land/, 'no building on an enemy site');
        assert.match(rules.wrongKind, /A salt works needs a salt deposit/, 'a salt works cannot go on ore');
        assert.ok(!rules.playerNoMoney, 'the player may place a mine before the money is there (it waits for it)');
        assert.match(rules.noMoney, /Not enough money/, 'the computer\'s mine needs its money first');
        assert.match(rules.noLumber, /bricks/i, 'and its bricks');
        assert.equal(rules.factoryNoLumber, false, 'a factory needs lumber');
        assert.equal(rules.granaryNoLumber, false, 'a granary needs lumber');
        if(rules.fortNoLumber !== null) assert.equal(rules.fortNoLumber, false, 'a fort needs lumber');
        assert.equal(rules.factoryOk, true, 'with lumber the factory can go up');
        assert.equal(rules.placed, true);
        assert.deepEqual(rules.paid, [2500, 300], 'a mine costs $2,500 and 300 lumber (doubled on 2026-12-09), paid at once');
        assert.equal(rules.job, 40, 'and takes 40 seconds');
        assert.match(rules.again, /underway/, 'one building at a time on a site');
        assert.equal(rules.open, 0, 'the site no longer lights up for placing');
        assert.deepEqual(rules.income.map(v => Math.round(v * 100) / 100), [13.33, 5.33, 16, 10], 'a town earns $5.33/s (since 2026-12-08), a factory adds $8/s and a granary 6 manpower/s');
        assert.equal(rules.granary, 'Granary', 'the town building is the granary');
        assert.deepEqual(rules.labels, ['Mine', 'Brickworks', 'Salt works']);
        assert.deepEqual(rules.prices, [[2500, 300], [1500, 120], [2000, 240]]);

        // ---- built, then its convoys: cargo, speed, a fixed road, the "+N" over the town
        const run = await page.evaluate(`(() => {
            const step = ${STEP}, P = 1, site = k => gameData.resourceSites.find(s => s.kind === k && wodSiteTileOwner(s) === P);
            const o = {};
            step(40.5);
            o.built = [site('ore').built, wodSiteActive(site('ore'))];
            // the lumber camp and the farm finished at once (as the map editor and missions place them)
            o.prepaid = [wodPlaceSiteBuilding(site('wood'), P, { prepaid: true }), wodPlaceSiteBuilding(site('grain'), P, { prepaid: true })];
            const seen = {}, routes = {}, changed = [], pops = new Set(), delivered = { money: 0, lumber: 0, manpower: 0 }, tracked = [];
            const ledger0 = Object.assign({}, wodBattleLedger().byOwner[P] || {});
            // (up to 400 s: on some maps a site's road to its town winds through slow ground and takes minutes)
            // (until each site's own sign has risen: the ledger's convoy money also counts trade convoys' $300)
            const want = ['+$240', '+120 bricks', '+240 MP'];
            const lostAt = {};
            for(let t = 0; t < 400 && (Object.keys(seen).length < 3 || !want.every(p => pops.has(p))); t += .5) {
                step(.5);
                for(const s of gameData.resourceSites) if(s.home === P && !s.built && !lostAt[s.id]) lostAt[s.id] = t + 's';
                for(const u of gameData.entities) {
                    if(u.type !== 'convoy' || u.owner !== P || !String(u.convoyFromKey).startsWith('site:') || u.hp <= 0) continue;
                    const pts = (u.path || []).map(p => Math.round(p.x) + ',' + Math.round(p.y));
                    if(!routes[u.uid]) { routes[u.uid] = pts; tracked.push(u); seen[u.convoyCargo] = { value: u.tradeValue, fixed: u.convoyFixed, speed: u.speed, base: WOD_UNIT_BASE_SPEED }; }
                    else { const all = routes[u.uid]; if(pts.some(p => !all.includes(p))) changed.push(u.convoyCargo); }
                }
                for(const p of gameData._resourcePops || []) pops.add(p.text);
                const row = wodBattleLedger().byOwner[P] || {};
                delivered.money = (row.convoyMoney || 0) - (ledger0.convoyMoney || 0);
                delivered.lumber = (row.convoyLumber || 0) - (ledger0.convoyLumber || 0);
                delivered.manpower = (row.convoyManpower || 0) - (ledger0.convoyManpower || 0);
            }
            Object.assign(o, { seen, changed, pops: [...pops].sort(), delivered });
            // (for a failure: where each convoy that set off ended up)
            o.trail = tracked.map(u => {
                let left = 0, at = u;
                for(const p of [u.target, ...(u.path || [])].filter(Boolean)) { left += Math.hypot(p.x - at.x, p.y - at.y); at = p; }
                return u.convoyCargo + ':' + (u.hp > 0 ? 'owner ' + u.owner + ', ' + Math.round(left) + 'px left' : 'gone');
            });
            o.sites = ['ore', 'wood', 'grain'].map(k => { const s = gameData.resourceSites.find(x => x.kind === k && x.home === P), t = s && wodOwnTownsByDistance(P, s.x, s.y)[0]; return k + ' ' + (t ? Math.round(Math.hypot(t.x - s.x, t.y - s.y)) + 'px from ' + t.name : 'no town') + (s ? ', built ' + s.built + ', tile ' + wodSiteTileOwner(s) + ', idle ' + (s._idle || 0) + ', lost at ' + (lostAt[s.id] || '-') : ''); });
            return o;
        })()`);
        console.log('convoys', JSON.stringify(run));
        assert.deepEqual(run.built, [1, true], 'the mine works once built');
        assert.deepEqual(run.prepaid, [true, true]);
        for(const [cargo, value, pop] of [['money', 240, '+$240'], ['lumber', 120, '+120 bricks'], ['manpower', 240, '+240 MP']]) {
            const c = run.seen[cargo];
            assert.ok(c, 'a ' + cargo + ' convoy set off');
            assert.equal(c.value, value, cargo + ' convoys carry ' + value);
            assert.equal(c.fixed, true, cargo + ' convoys keep a fixed route');
            assert.ok(Math.abs(c.speed / c.base - .8) < 1e-9, cargo + ' convoys move at 80% of the base speed');
            assert.ok(run.delivered[cargo] >= value, cargo + ' arrived: ' + run.delivered[cargo]);
            assert.ok(run.pops.includes(pop), 'a ' + pop + ' sign rose over the town: ' + run.pops);
        }
        assert.deepEqual(run.changed, [], 'no convoy changed its road on the way');

        // ---- a site's link: its road planned once through its owner's own land, the same for every convoy, kept when
        //      the enemy pushes onto it; a site lost and built on again, or its town lost, loses the link (js/trade.js)
        const road = await page.evaluate(`(() => {
            const step = ${STEP}, P = 1, E = 2;
            const linkOf = s => (gameData.tradeLinks || []).find(l => l.owner === P && !l.sea && (l.a === 's:' + s.id || l.b === 's:' + s.id));
            // (the site whose road crosses the most open ground: on some maps a site's road runs only through town cells)
            const open = s => { const l = linkOf(s); return l && l.hexes ? l.hexes.slice(1, -1).filter(k => { const h = gameData.hexes[k]; return h && !h.cityId && !isBridgeHex(h); }).length : -1; };
            const site = gameData.resourceSites.filter(s => s.home === P && s.built === P).sort((a, b) => open(b) - open(a))[0];
            const key = 's:' + site.id;
            const o = {}, pts = u => [u.target, ...(u.path || [])].filter(Boolean).map(p => Math.round(p.x) + ',' + Math.round(p.y)).join(' ');
            let sent = [];
            const send = wodTradeSendConvoy;
            window.wodTradeSendConvoy = function(owner, fromKey) { const c = send.apply(this, arguments); if(fromKey === key && c) sent.push(pts(c)); return c; };
            // (how often the site's link has its road planned)
            let plans = 0;
            const planLink = wodTradePlanLink;
            window.wodTradePlanLink = function(link) { if(link && (link.a === key || link.b === key)) plans++; return planLink.apply(this, arguments); };
            const planFn = wodPlanConvoyRoad;
            const next = () => { const n = sent.length; for(let t = 0; t < 30 && sent.length === n; t += .05) step(.05); return sent[n] || null; };
            const plan = (from, to) => { wodBeginSimPfBudget(64); wodPfBudgetMs = 1e9; gameData._wodPfFrameActive = true; try { return planFn(P, from, to, 'own').map(getHexKey); } finally { gameData._wodPfFrameActive = false; } };
            const townOf = l => { const n = l && wodTradeNode(l.a === key ? l.b : l.a); return n && n.kind === 'c' ? n.obj : null; };
            try {
                const link0 = linkOf(site), r0 = link0 && link0.hexes ? link0.hexes.slice() : [], town = townOf(link0);
                o.planned = [!!(link0 && link0.hexes), link0 && link0.owner, town && town.owner];
                o.ownLand = r0.every(k => { const h = gameData.hexes[k]; return isBridgeHex(h) || h.owner === P; });
                const p1 = next(), p2 = next();
                o.same = [!!p1, p1 === p2, linkOf(site) === link0, plans];
                o.line = Array.isArray(link0 && link0.pts) && link0.pts.length > 0;
                // the enemy takes the road between the site and the town (sites stand a few cells from a town; the game
                // gives a lone enemy cell inside our land back after a while, so the test counts road plans as well)
                let mid = r0.slice(1, -1).map(k => gameData.hexes[k]).filter(h => !h.cityId && !isBridgeHex(h) && !(h.q === site.q && h.r === site.r));
                // (a road through town cells only: the town's outer cells, never its centre)
                if(!mid.length) mid = r0.slice(1, -1).map(k => gameData.hexes[k]).filter(h => !isBridgeHex(h) && !gameData.cities.some(c => c.q === h.q && c.r === h.r) && !(h.q === site.q && h.r === site.r));
                for(const h of mid) setHexOwner(h, E);
                o.taken = mid.length;
                // (for a road with no cell to take: what it runs through)
                if(!mid.length) o.cells = r0.map(k => { const h = gameData.hexes[k]; return k + (h.cityId ? 'T' : '') + (isBridgeHex(h) ? 'B' : '') + ':' + h.owner; }).join(' ');
                const fresh = plan(wodHexAt(site.q, site.r), wodHexAt(town.q, town.r));
                o.freshDiffers = fresh.join(' ') !== r0.join(' ');
                const p3 = next();
                o.kept = [p3 === p1, linkOf(site) === link0, plans];
                // lost, then built on again: a new link, and a new road through its own land
                const h0 = wodHexAt(site.q, site.r);
                setHexOwner(h0, E); wodSyncResourceSiteCaptures(); step(.1);
                o.lost = [site.built, !!linkOf(site)];
                setHexOwner(h0, P); wodPlaceSiteBuilding(site, P, { prepaid: true }); step(.1);
                o.rebuilt = [site.built, !!linkOf(site) && linkOf(site) !== link0];
                const p4 = next(), l4 = linkOf(site);
                o.replanned = [!!p4, !!(l4 && l4 !== link0 && l4.hexes), plans > 0, !!(l4 && l4.hexes) && l4.hexes.every(k => { const h = gameData.hexes[k]; return isBridgeHex(h) || h.owner === P; })];
                for(const h of mid) setHexOwner(h, P);
                // its town falls: the link goes with it (the cargo would go to the enemy)
                const l5 = linkOf(site), t5 = townOf(l5);
                if(t5) { const was = t5.owner; t5.owner = E; step(.1); o.townLost = (gameData.tradeLinks || []).includes(l5); t5.owner = was; step(.1); }
                // towns are linked too, and money convoys run on those links
                const tl = (gameData.tradeLinks || []).filter(l => l.owner === P && l.a.startsWith('c:') && l.b.startsWith('c:'));
                o.trade = [tl.length, tl.filter(l => Array.isArray(l.pts) && l.pts.length).length];
                // (no link kept: whether any two of P's towns are joined by land at all; on some maps only water lies between)
                if(!tl.length) {
                    const mine = gameData.cities.filter(c => c.owner === P);
                    o.landPairs = 0;
                    for(const a of mine) for(const b of mine) if(a !== b) {
                        const from = wodHexAt(a.q, a.r), to = wodHexAt(b.q, b.r);
                        wodBeginSimPfBudget(64); wodPfBudgetMs = 1e9; gameData._wodPfFrameActive = true;
                        try { if(planFn(P, from, to, 'direct').length > 1) o.landPairs++; } finally { gameData._wodPfFrameActive = false; }
                    }
                    o.towns = mine.length;
                }
            } finally { window.wodTradeSendConvoy = send; window.wodTradePlanLink = planLink; }
            return o;
        })()`);
        console.log('site link', JSON.stringify(road));
        assert.deepEqual(road.planned, [true, 1, 1], 'the site is linked to one of its owner\'s towns, its road planned');
        assert.equal(road.ownLand, true, 'through its owner\'s own land');
        assert.deepEqual(road.same, [true, true, true, 0], 'every convoy from the site takes the same road, with no new plan');
        // (on a rare map every site's road runs only through its own cell, bridges and the town's centre: nothing to take)
        if(road.taken > 0) assert.equal(road.freshDiffers, true, 'a road planned now would differ');
        else console.log('no cell of the road to take on this map: ' + road.cells);
        assert.equal(road.line, true, 'the link keeps the line of its road');
        assert.deepEqual(road.kept, [true, true, 0], 'but the link keeps its road through the enemy\'s ground');
        assert.deepEqual(road.lost, [0, false], 'a lost site loses its link with its building');
        assert.deepEqual(road.rebuilt, [1, true], 'built again, it is linked again');
        assert.deepEqual(road.replanned, [true, true, true, true], 'and the new link\'s road runs through its own land');
        if(road.townLost !== undefined) assert.equal(road.townLost, false, 'when its town falls the link goes');
        if(road.trade[0] || road.landPairs) {
            assert.ok(road.trade[0] > 0, 'towns joined by land are linked: ' + road.trade + ' (land roads between towns: ' + road.landPairs + ')');
            assert.ok(road.trade[1] > 0, 'a link between towns keeps the line of its road: ' + road.trade);
        } else console.log('no land road between any two of the player\'s ' + road.towns + ' towns on this map: no town link to check');

        // ---- capture: the building goes, the deposit stays, the new owner may build
        const cap = await page.evaluate(() => {
            const P = 1, E = 2;
            let site = gameData.resourceSites.find(s => s.kind === 'ore' && s.built === P);
            // (the computer, playing all along, may have raided the mine by now: give it back and build it again)
            if(!site) {
                site = gameData.resourceSites.find(s => s.kind === 'ore' && s.home === P);
                setHexOwner(wodHexAt(site.q, site.r), P); wodSyncResourceSiteCaptures();
                wodPlaceSiteBuilding(site, P, { prepaid: true });
            }
            const h = wodHexAt(site.q, site.r);
            setHexOwner(h, E); wodSyncResourceSiteCaptures();
            gameData.aiMoneyByOwner[E] = 50000; gameData.lumberByOwner[E] = 600;
            return { built: site.built, still: gameData.resourceSites.includes(site), active: wodSiteActive(site), theirs: wodSitePlacementError(site, E, 'mine'), ours: wodSitePlacementError(site, P, 'mine') };
        });
        console.log('capture', JSON.stringify(cap));
        assert.deepEqual(cap, { built: 0, still: true, active: false, theirs: '', ours: 'This site is not on your land.' }, 'a taken site loses its building and the taker can build');

        // ---- a convoy met on its road changes hands and heads for the captor's nearest town, then pays him
        const taken = await page.evaluate(`(() => {
            const step = ${STEP}, P = 1, E = 2;
            const roadTo = (owner, x, y, town) => {
                // (no time limit for the test's own searches: on a busy machine a frame's budget can run out)
                wodBeginSimPfBudget(64); wodPfBudgetMs = 1e9; gameData._wodPfFrameActive = true;
                try { return initConvoyRoute(wodMakeConvoy(owner, x, y, false, 'lumber', 1, null), town); } finally { gameData._wodPfFrameActive = false; }
            };
            // a cell of ours on the way to our town, a few cells from the front, that has a road to one of his towns
            // (on a map of islands the towns of each side may have no land road between them)
            const front = gameData.cities.filter(c => c.owner === E), dFront = h => Math.min(...front.map(c => Math.hypot(c.x - h.x, c.y - h.y)));
            // (land on every side, so the raider and the guard placed beside it stand on the map, not off its edge)
            const inland = h => [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]].every(([dq, dr]) => { const n = wodHexAt(h.q + dq, h.r + dr); return n && !isWaterHex(n); });
            const cells = gameData.hexList.filter(h => h.owner === P && !isWaterHex(h) && !h.cityId && inland(h)).sort((a, b) => dFront(a) - dFront(b));
            let hex = null, myTown = null;
            for(const h of cells.slice(6, 80)) {
                myTown = wodOwnTownsByDistance(P, h.x, h.y).find(c => roadTo(P, h.x, h.y, c));
                if(myTown && front.some(c => roadTo(E, h.x, h.y, c))) { hex = h; break; }
            }
            const convoy = wodMakeConvoy(P, hex.x, hex.y, false, 'lumber', 120, 'site:test');
            gameData.entities.push(convoy);
            const routed = initConvoyRoute(convoy, myTown);
            // (the player's own troops would escort it, or take it back on its way: they hold their fire for this)
            const mine = gameData.entities.filter(u => u.owner === P && u.type !== 'convoy' && u.damage > 0).map(u => [u, u.damage]);
            mine.forEach(([u]) => { u.damage = 0; });
            const raider = createUnitAt('light', hex.x + 14, hex.y, E, { startSpawn: true });
            raider.damage = raider.damage || 1;
            // escorted: an armed regiment of ours beside it, and nobody can take it
            const guard = createUnitAt('light', hex.x - 14, hex.y, P, { startSpawn: true });
            // (one frame with the raider away first: a unit made this frame is only in the game's "who is where"
            // grid from the next frame on, and the raider may already be there while the guard is not)
            raider.x = convoy.x + 200; raider.y = convoy.y; guard.x = convoy.x - 10; guard.y = convoy.y; step(.05);
            // (the guard stands 10 px off; fighting the raider it may step a little way during a frame, which an escort allows)
            for(let i = 0; i < 12; i++) { raider.x = convoy.x + 10; raider.y = convoy.y; guard.x = convoy.x - 10; guard.y = convoy.y; step(.05); }
            const escorted = convoy.owner === P;
            const scene = { cell: [hex.q, hex.r, Math.round(hex.x), Math.round(hex.y)], convoy: [Math.round(convoy.x), Math.round(convoy.y), convoy.owner, convoy.hp], guard: [Math.round(guard.x), Math.round(guard.y), guard.hp, guard.damage, guard.owner, gameData.entities.includes(guard)], raider: [Math.round(raider.x), Math.round(raider.y), raider.hp, raider.damage, gameData.entities.includes(raider)] };
            guard.hp = 0;
            const met = [];
            for(let i = 0; i < 20 && convoy.owner === P; i++) { raider.x = convoy.x + 10; raider.y = convoy.y; step(.05); met.push(Math.round(Math.hypot(raider.x - convoy.x, raider.y - convoy.y)) + (raider.hp > 0 ? '' : 'x')); }
            raider.hp = 0;
            // (its road is planned as soon as a route search is free: a few frames at most)
            for(let i = 0; i < 120 && convoy.owner === E && !convoy.convoyToKey; i++) step(.05);
            // the captor's towns nearest first; the first a convoy from here has a road to
            const theirs = gameData.cities.filter(c => c.owner === E).sort((a, b) => Math.hypot(a.x - convoy.x, a.y - convoy.y) - Math.hypot(b.x - convoy.x, b.y - convoy.y));
            let nearest = null;
            for(const c of theirs) if(roadTo(E, convoy.x, convoy.y, c)) { nearest = convoyCityKey(c); break; }
            // (for a failure: why no road was found)
            const why = nearest ? null : theirs.map(c => {
                const probe = wodMakeConvoy(E, convoy.x, convoy.y, false, 'lumber', 1, null);
                const dest = resolveTradeConvoyPathHex(probe, c), start = getNearestWalkableHexForUnit(probe, probe.x, probe.y);
                wodBeginSimPfBudget(64); wodPfBudgetMs = 1e9; gameData._wodPfFrameActive = true;
                let path = [];
                try { path = start && dest ? findPathAroundTerrain(probe, dest, start) : []; } finally { gameData._wodPfFrameActive = false; }
                return convoyCityKey(c) + ' start ' + !!start + ' dest ' + !!dest + ' len ' + path.length + ' reaches ' + (path.length ? wodPathReachesTarget(path, dest) : '-') + ' water ' + (path.length ? wodPathCrossesOpenWater(path) : '-') + ' owner ' + c.owner + ' at ' + Math.round(convoy.x) + ',' + Math.round(convoy.y);
            });
            const towns = theirs.map(c => convoyCityKey(c));
            const o = { routed, escorted, met: met.join(' '), owner: convoy.owner, to: convoy.convoyToKey, nearest, towns, from: convoy.convoyFromKey || null, fixed: convoy.convoyFixed, why, scene: escorted ? null : scene };
            const deliver = wodDeliverConvoyCargo;
            window.wodDeliverConvoyCargo = function(u, city) { if(u === convoy) o.paid = [u.owner, city ? convoyCityKey(city) : null, u.tradeValue]; return deliver.apply(this, arguments); };
            try { for(let t = 0; t < 400 && convoy.hp > 0; t += 2) step(2); } finally { window.wodDeliverConvoyCargo = deliver; mine.forEach(([u, d]) => { u.damage = d; }); }
            return o;
        })()`);
        console.log('convoy taken', JSON.stringify(taken));
        assert.equal(taken.routed, true, 'the test convoy had a road');
        assert.equal(taken.escorted, true, 'nobody takes a convoy with an armed regiment of its own beside it');
        assert.equal(taken.owner, 2, 'an armed enemy on its road takes the convoy');
        // (the nearest of his towns, or, when that one has no road from here, the nearest that has one)
        assert.ok(taken.to === taken.towns[0] || taken.nearest && taken.to === taken.nearest, 'it heads for the captor\'s nearest town: ' + taken.to + ' vs ' + taken.nearest + ' of ' + taken.towns);
        assert.equal(taken.fixed, true, 'and keeps its new road fixed');
        assert.deepEqual(taken.paid, [2, taken.to, 120], 'and pays its cargo to the captor at that town');

        // ---- a convoy taken deep inside the other side's land: no friendly or open land leads to the captor's towns,
        //      so it crosses anyone's land, the quickest way to his nearest town, instead of waiting there for good
        const deep = await page.evaluate(`(() => {
            const P = 1, E = 2;
            const theirs = gameData.cities.filter(c => c.owner === E);
            // (the cell of P's land farthest from any of E's cells, with only P's land around it, that land joins to one
            // of E's towns: on some maps the two sides stand on land with only water between, and no land road at all)
            const enemyCells = gameData.hexList.filter(h => h.owner === E), cells = [];
            for(const h of gameData.hexList) {
                if(h.owner !== P || h.cityId || isWaterHex(h) || isBridgeHex(h) || h.type === 'mountain') continue;
                if(getNeighborHexes(h).some(n => !n || n.owner !== P)) continue;
                let d = Infinity;
                for(const e of enemyCells) { const dd = Math.hypot(e.x - h.x, e.y - h.y); if(dd < d) d = dd; }
                cells.push([h, d]);
            }
            cells.sort((a, b) => b[1] - a[1]);
            wodBeginSimPfBudget(64); wodPfBudgetMs = 1e9; gameData._wodPfFrameActive = true;
            let best = null, bestD = -1, ok, direct;
            try {
                // (asked as a foot regiment would walk it, apart from the convoy rules under test)
                const joined = h => theirs.some(c => {
                    const walker = { type: 'infantry', owner: E, hp: 100, x: h.x, y: h.y };
                    const dest = resolveTradeConvoyPathHex(wodMakeConvoy(E, h.x, h.y, false, 'money', 1, null), c);
                    return dest && findPathAroundTerrain(walker, dest, h, false, undefined, true).length > 1;
                });
                for(const [h, d] of cells.slice(0, 12)) if(joined(h)) { best = h; bestD = d; break; }
            } finally { gameData._wodPfFrameActive = false; }
            if(!best || !theirs.length) return { skipped: true, cells: cells.length };
            const convoy = wodMakeConvoy(P, best.x, best.y, false, 'money', 240, null);
            gameData.entities.push(convoy);
            wodBeginSimPfBudget(64); wodPfBudgetMs = 1e9; gameData._wodPfFrameActive = true;
            try {
                // (whether friendly or open land alone leads there: logged only)
                const probe = wodMakeConvoy(E, best.x, best.y, false, 'money', 1, null);
                direct = theirs.some(c => initConvoyRoute(probe, c));
                convoy.owner = E; ok = rerouteConvoyAfterOwnerChange(convoy, null);
            } finally { gameData._wodPfFrameActive = false; }
            const nearest = theirs.slice().sort((a, b) => Math.hypot(a.x - best.x, a.y - best.y) - Math.hypot(b.x - best.x, b.y - best.y)).map(c => convoyCityKey(c));
            const o = { ok, direct, to: convoy.convoyToKey, nearest, depth: Math.round(bestD), points: (convoy.path || []).length + (convoy.target ? 1 : 0) };
            convoy.hp = 0;
            return o;
        })()`);
        console.log('deep capture', JSON.stringify(deep));
        if(!deep.skipped) {
            assert.equal(deep.ok, true, 'a convoy taken deep in enemy land finds a road');
            assert.ok(deep.nearest.includes(deep.to), 'it heads for one of the captor\'s towns: ' + deep.to + ' of ' + deep.nearest);
            assert.ok(deep.points > 0, 'with a line to follow');
        }

        // ---- the Resources layer
        const layer = await page.evaluate(() => {
            const b = document.getElementById('btnLayerResources'), r = [];
            toggleLayer('resources'); r.push(gameData.layers.resources, b.classList.contains('active'));
            toggleLayer('resources'); r.push(gameData.layers.resources, b.classList.contains('active'));
            return r;
        });
        assert.deepEqual(layer, [false, false, true, true], 'the Resources button hides and shows the sites');

        // ---- map files
        const files = await page.evaluate(() => {
            const data = WOD.exportMapData();
            const land = gameData.hexList.find(h => wodResourceSiteCellOk(h) && h.owner === 1 && !gameData.resourceSites.some(s => s.q === h.q && s.r === h.r));
            const water = gameData.hexList.find(h => isWaterHex(h));
            const n = data.resourceSites.length;
            data.resourceSites = [{ kind: 'ore', q: land.q, r: land.r }, { kind: 'wood', q: land.q, r: land.r }, { kind: 'gold', q: land.q, r: land.r + 1 }].concat(water ? [{ kind: 'wood', q: water.q, r: water.r }] : []);
            return { exported: n, kept: wodResourceSitesFromMapData(data).map(s => s.kind + ' ' + (s.q === land.q && s.r === land.r)) };
        });
        assert.ok(files.exported >= 6, 'a saved map lists its sites');
        assert.deepEqual(files.kept, ['ore true'], 'a map file keeps its valid sites only (no duplicates, unknown kinds or water)');

        // ---- multiplayer: guests take the host's list; a convoy's cargo travels with it
        const mp = await page.evaluate(() => {
            const net = gameData.resourceSites.map(s => ({ id: s.id, kind: s.kind, q: s.q, r: s.r, x: s.x, y: s.y, built: s.built, cd: s.cd }));
            const before = JSON.stringify(net);
            const keep = gameData.resourceSites; gameData.resourceSites = [];
            wodMpApplyResourceSites(net);
            const after = JSON.stringify(gameData.resourceSites.map(s => ({ id: s.id, kind: s.kind, q: s.q, r: s.r, x: s.x, y: s.y, built: s.built, cd: s.cd })));
            gameData.resourceSites = keep;
            const convoy = wodMakeConvoy(1, 0, 0, false, 'lumber', 120, 'site:x');
            return { same: before === after, cargo: wodStripEntityForNet(convoy).convoyCargo };
        });
        assert.deepEqual(mp, { same: true, cargo: 'lumber' }, 'multiplayer carries the sites and the cargo');

        // ---- saves: kept as they were; a save from before sites gets them
        const saves = await page.evaluate(() => {
            const sig = () => JSON.stringify([gameData.resourceSites.map(s => [s.id, s.built]), Object.entries(gameData.lumberByOwner).map(([k, v]) => [k, Math.round(v)])]);
            const was = sig();
            const payload = wodBuildMatchSavePayload('skirmish');
            gameData.resourceSites = []; gameData.lumberByOwner = {};
            wodApplySavedMatchState(wodSaveDecode(payload.state), payload);
            const kept = sig() === was;
            const old = wodSaveDecode(payload.state); delete old.resourceSites; delete old.lumberByOwner;
            wodApplySavedMatchState(old, payload);
            const owners = [...new Set(gameData.cities.map(c => c.owner))].filter(o => o > 0);
            return { kept, oldSites: owners.map(o => gameData.resourceSites.filter(s => wodSiteTileOwner(s) === o).length), oldLumber: owners.map(o => Math.round(wodPlayerLumber(o))) };
        });
        console.log('saves', JSON.stringify(saves));
        assert.equal(saves.kept, true, 'a save keeps every site and lumber stock');
        assert.ok(saves.oldSites.every(n => n >= 3) && saves.oldLumber.every(n => n === 600), 'an older save gets three sites a side and 600 lumber');

        await page.evaluate(() => draw());
        await page.screenshot({ path: path.join(OUT, 'skirmish.png') });

        // ---- every shop battle and campaign stage: three sites for every side with a town
        const maps = await page.evaluate(async () => {
            gameData._aiSuspended = null;
            await wodLoadShopMapCatalog();
            const out = [], bad = [];
            for(const entry of wodShopMissionStages()) {
                const data = await wodFetchMissionData(Object.assign({}, entry, { storeMission: true }));
                if(!data) { bad.push(entry.id + ': no data'); continue; }
                WOD.loadMapData(data, { official: true });
                wodResetResourceSitesForMatch(); wodEnsureResourceSites();
                const owners = [...new Set(gameData.cities.map(c => c.owner))].filter(o => o > 0);
                for(const o of owners) {
                    const kinds = gameData.resourceSites.filter(s => wodSiteTileOwner(s) === o).map(s => s.kind).sort().join(',');
                    if(!/grain.*ore.*wood/.test(kinds)) bad.push(entry.id + ' side ' + o + ': ' + kinds);
                }
                out.push(entry.id);
            }
            return { n: out.length, bad };
        });
        console.log('maps', maps.n, JSON.stringify(maps.bad));
        assert.ok(maps.n >= 60, 'every shop battle and campaign stage was checked: ' + maps.n);
        assert.deepEqual(maps.bad, [], 'every side with a town gets its three sites on every battle map');

        // ---- a shop battle, launched
        const battle = await page.evaluate(async () => {
            gameData._campaignRun = null; gameData.mp = null; gameState = 'MENU'; pauseMenuBackgroundBattle(); wodHideMissionPopup();
            for(const p of wodShopMapCatalog) gameData.ownedShopVisuals[wodShopMapShopId(p.id)] = true;
            gameData.ownedUnitSkins = { nato: true, ancient: true, medieval: true, napoleonic: true };
            const entry = wodFindMissionEntryById('agincourt-1415'); gameData._selectedMissionEntry = entry;
            if(!await wodApplyMissionEntry(entry)) throw Error('could not load the battle');
            startGame('ai', { mission: true });
            return entry.id;
        });
        await page.waitForFunction(() => gameState === 'PLAYING' && gameData._matchReadyForEndChecks && !window._wodBootBusy, null, { timeout: 120000 });
        const inBattle = await page.evaluate(() => {
            const owners = [...new Set(gameData.cities.map(c => c.owner))].filter(o => o > 0);
            return owners.map(o => o + ':' + gameData.resourceSites.filter(s => wodSiteTileOwner(s) === o && !s.built).map(s => s.kind).sort().join(',') + ':' + Math.round(wodPlayerLumber(o)));
        });
        console.log('battle', battle, JSON.stringify(inBattle));
        for(const row of inBattle) assert.match(row, /:grain,ore,wood:600$/, 'in the launched battle, ' + row);
        await page.evaluate(() => { wodHideMissionPopup(); draw(); });
        await page.screenshot({ path: path.join(OUT, 'battle.png') });

        // ---- an Ashen Front battle
        await page.evaluate(() => {
            gameData.mission = null; gameData._selectedMissionEntry = null; gameState = 'MENU';
            wodRogueBegin(); for(let i = 0; i < 4; i++) wodRogueRosterAdd('light'); wodRogueRosterAdd('heavy');
            wodRogueStartBattle(wodRogueNodes().find(n => wodRogueNodePlayable(n.id)).id);
        });
        // (the briefing opens once the battle is loaded)
        await page.waitForFunction(() => gameState === 'PLAYING' && !!gameData._campaignRun && wodMissionPopupOpen(), null, { timeout: 180000 });
        const camp = await page.evaluate(() => {
            const owners = [...new Set(gameData.cities.map(c => c.owner))].filter(o => o > 0);
            return owners.map(o => o + ':' + gameData.resourceSites.filter(s => wodSiteTileOwner(s) === o).map(s => s.kind).sort().join(','));
        });
        console.log('campaign', JSON.stringify(camp));
        assert.ok(camp.length >= 2, 'the campaign battle has sides');
        for(const row of camp) assert.match(row, /:grain,ore,wood$/, 'in the campaign battle, ' + row);

        // ---- the tutorial: three sites by Fort Dawn, the enemy's working mine, and the mine and convoy steps
        await page.evaluate(() => { wodHideMissionPopup(); gameData._campaignRun = null; returnToMenu(); setTimeout(wodStartTutorial, 50); });
        await page.waitForFunction(() => gameState === 'PLAYING' && wodTutorial && wodTutorial.ready, null, { timeout: 120000 });
        const tutorial = await page.evaluate(() => {
            const t = wodTutorial, ids = t.steps.map(s => s.id), o = {};
            o.order = ids.slice(ids.indexOf('factory'), ids.indexOf('factory') + 6);
            o.sites = gameData.resourceSites.map(s => s.kind + ':' + wodSiteTileOwner(s) + ':' + (s.built || 0)).sort();
            o.lumber = Math.round(wodPlayerLumber(1));
            const goStep = id => wodTutorialGoTo(t, ids.indexOf(id));
            goStep('mine');
            o.at = t.steps[t.index].id;
            o.pane = JSON.stringify(t.steps[t.index].target());
            beginMineBuild();
            const ore = wodTutorialSite('ore'), spot = t.steps[t.index].worldTarget();
            o.pointsAtOre = !!spot && spot.x === ore.x && spot.y === ore.y;
            o.placingText = document.getElementById('wodTutPanel')?.textContent || '';
            o.placed = wodPlaceSiteBuilding(ore, 1);
            gameData.buildMode = null;
            return o;
        });
        // (the step moves on by itself once its goal is met)
        // (then the salt works placed before the money, 2026-12-16, and its reading step: skipped here to the convoys)
        await page.waitForFunction(() => wodTutorial.steps[wodTutorial.index].id === 'plan', null, { timeout: 10000 });
        await page.evaluate(() => { const t = wodTutorial; wodTutorialGoTo(t, t.steps.findIndex(s => s.id === 'convoys')); });
        const convoyStep = await page.evaluate(() => ({ text: document.getElementById('wodTutPanel')?.textContent || '', spot: !!wodTutorial.steps[wodTutorial.index].worldTarget() }));
        console.log('tutorial', JSON.stringify(tutorial), convoyStep.spot);
        assert.deepEqual(tutorial.order, ['factory', 'mine', 'plan', 'waiting', 'convoys', 'trade'], 'the mine, a building ordered before the money, convoy and trade steps follow the factory');
        assert.deepEqual(tutorial.sites, ['grain:1:0', 'ore:1:0', 'ore:2:2', 'wood:1:0'], 'three empty sites of the player\'s and a working enemy mine');
        assert.ok(tutorial.lumber >= 600, 'the player has lumber');
        assert.equal(tutorial.at, 'mine');
        assert.match(tutorial.pane, /beginMineBuild|structures|build/, 'the step points at the Build Mine button or the Buildings tab');
        assert.equal(tutorial.pointsAtOre, true, 'while placing, the step circles the ore deposit');
        assert.match(tutorial.placingText, /ore deposit/, 'and says where to click');
        assert.equal(tutorial.placed, true, 'the player can afford the mine');
        // (since 2026-12-14 the step keeps to the basics: how roads are planned is in the Guide)
        assert.match(convoyStep.text, /along its dashed road to one of your towns.*capture it unless your own troops are beside it/, 'the convoy step explains roads, capture and escorts');
        assert.equal(convoyStep.spot, true, 'and circles the enemy mine');
        await page.evaluate(() => draw());
        await page.screenshot({ path: path.join(OUT, 'tutorial-convoys.png') });
        await page.evaluate(() => wodTutorialExit());

        errors.assertNone();
        console.log('resource sites passed');
    } finally { await browser.close(); await close(); }
})().catch(e => { console.error(e); process.exit(1); });
