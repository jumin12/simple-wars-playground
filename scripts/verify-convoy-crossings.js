'use strict';
// Convoys over bridges and through docks (js/trade.js), on small test maps with the real trade network and simulation.
//  - a mine's road crosses a bridge that stands when the mine is built; a bridge built later changes nothing until the
//    road is re-routed, and then the road crosses it ($2,000);
//  - a mine with one of your docks on its land, and a dock across the water by its town, sends its convoys by sea when
//    that way is clearly shorter, and keeps only the links that way needs; docks built after the mine change nothing
//    until its road is re-routed, then it goes by sea; re-routing again finds nothing better and charges nothing;
//  - docks that would make the way longer are not used, and their link to the mine is taken away;
//  - an island mine that ships through its dock keeps doing so after a bridge joins its island to the town, until its
//    road is re-routed, and then it goes by road over the bridge;
//  - while a new mine's two ways are weighed it waits (Trade shows "Planning", not "No route").
// Usage: node scripts/verify-convoy-crossings.js
const H = require('./lib/harness');
const path = require('path'), fs = require('fs'), assert = require('assert/strict');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/convoy-crossings'); fs.mkdirSync(OUT, { recursive: true });
const server = H.createStaticServer();
(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const browser = await H.launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 800 } }), errors = [], res = {};
    page.on('pageerror', e => errors.push(e.stack));
    try {
        await page.goto('http://127.0.0.1:' + server.address().port + '/?autostart=1');
        await page.waitForFunction(() => gameState === 'PLAYING' && gameData._matchReadyForEndChecks, null, { timeout: 180000 });
        await page.evaluate(() => {
            setGameSpeed(0, true); wodDismissChangelogPopup();
            const P = window.P = {};
            // (a blank map of side 1's land, `water` choosing the water tiles)
            P.reset = water => {
                WOD.makeBlankMap(30); gameState = 'PLAYING'; gameData.mp = { enabled: false }; gameData._campaignRun = null;
                gameData.entities = []; gameData.cities = []; gameData.forts = []; gameData.bridges = []; gameData.constructionJobs = [];
                gameData._aiBridgeCooldown = {}; gameData.aiTaskForces = {}; gameData.aiBattlePlans = {}; gameData.aiNavalPlans = {}; gameData._aiMoveQueue = new Map(); gameData.unitSpatialGrid = null;
                for(const h of gameData.hexList) { h.type = water(h) ? 'water' : 'grass'; h.owner = isWaterHex(h) ? 0 : 1; h.cityId = null; }
                gameData._landGeometryRevision = (gameData._landGeometryRevision | 0) + 1;
                gameData.resourceSites = []; wodResetTradeForMatch(); gameData.docks = [];
                gameData.lumberByOwner = { 1: 9000, 2: 9000 }; gameData.money = 50000; gameData._aiEconomyClock = 0;
            };
            P.town = (q, r, id) => { const h = gameData.hexes[q + ',' + r]; h.type = 'urban'; h.cityId = id; const c = { id, name: id, owner: 1, q, r, x: h.x, y: h.y, hp: 1000, maxHp: 1000, hasFactory: false, hasHarbor: true, _admiraltyDocked: true }; gameData.cities.push(c); return c; };
            P.site = (q, r) => { const s = wodMakeResourceSite('ore', gameData.hexes[q + ',' + r], 1); gameData.resourceSites.push(s); return s; };
            P.build = s => { s.built = 1; s.road = null; s.cd = 1; };
            P.dock = (q, r) => wodCompleteDock({ q, r, owner: 1 }, { quiet: true });
            P.bridge = () => placeBridgeAt(1, gameData.hexes['0,0'].x, gameData.hexes['0,0'].y, 0, 190, 30, { editor: true, suppressNotes: true });
            P.run = sec => { const money0 = gameData.money; let sea = false; for(let n = 0; n < sec * 10; n++) { update(.1); if(gameData.entities.some(e => e.type === 'convoy' && e.convoySeaRoute)) sea = true; } return { gained: Math.round(gameData.money - money0), sea }; };
            P.siteLinks = s => (gameData.tradeLinks || []).filter(l => l.a === 's:' + s.id || l.b === 's:' + s.id).map(l => (l.a === 's:' + s.id ? l.b : l.a)[0]).sort().join('');
            P.bridged = s => (gameData.tradeLinks || []).some(l => (l.a === 's:' + s.id || l.b === 's:' + s.id) && l.hexes && l.hexes.some(k => isBridgeHex(gameData.hexes[k])));
            P.way = s => { const r = wodTradeSiteRoute(s); return r ? (r.sea ? 'sea' : 'road') + ':' + r.legs.length : 'none'; };
            P.reroute = s => { const l = gameData.tradeLinks.find(x => !x.sea && (x.a === 's:' + s.id || x.b === 's:' + s.id)), m = gameData.money; const ok = wodTradeReroute(1, l.id, true); return { ok, charged: Math.round(m - gameData.money) }; };
        });
        // ---- bridges: a river whose land joins far to the south; the town on the west bank, the mine on the east
        const river = 'h => Math.abs(h.q) <= 1 && h.r < 10';
        res.bridgeBefore = await page.evaluate(river => {
            P.reset(eval(river)); P.town(-8, 0, 'West'); const s = P.site(8, 0); P.bridge();
            P.build(s); const run = P.run(60);
            return { bridges: gameData.bridges.length, way: P.way(s), bridged: P.bridged(s), run };
        }, river);
        res.bridgeAfter = await page.evaluate(river => {
            P.reset(eval(river)); P.town(-8, 0, 'West'); const s = P.site(8, 0);
            P.build(s); P.run(20); const before = P.bridged(s);
            P.bridge(); P.run(20); const after = P.bridged(s);
            const rr = P.reroute(s); P.run(5);
            return { before, after, rr, rerouted: P.bridged(s), way: P.way(s) };
        }, river);
        // ---- docks: a long inlet between the town and the mine; land joins them round its head
        const inlet = 'h => Math.abs(h.q) <= 1 && h.r < 12';
        res.docksBefore = await page.evaluate(inlet => {
            P.reset(eval(inlet)); P.town(-5, -6, 'West'); const s = P.site(5, -6);
            P.dock(-2, -6); P.dock(2, -6); P.run(5);
            P.build(s); update(.1); const pending = wodTradeSitePending(s), row = wodTradeRouteRows(1).find(r => r.focus === 's:' + s.id).status;
            const run = P.run(60);
            return { pending, row, way: P.way(s), links: P.siteLinks(s), settled: !wodTradeSitePending(s), run };
        }, inlet);
        res.roadOnly = await page.evaluate(inlet => {
            P.reset(eval(inlet)); P.town(-5, -6, 'West'); const s = P.site(5, -6);
            P.build(s); const run = P.run(60);
            return { way: P.way(s), run };
        }, inlet);
        res.docksAfter = await page.evaluate(inlet => {
            P.reset(eval(inlet)); P.town(-5, -6, 'West'); const s = P.site(5, -6);
            P.build(s); P.run(20); const before = P.way(s);
            P.dock(-2, -6); P.dock(2, -6); P.run(20); const afterDocks = P.way(s);
            const rr = P.reroute(s); const run = P.run(40);
            return { before, afterDocks, rr, way: P.way(s), links: P.siteLinks(s), run, again: P.reroute(s) };
        }, inlet);
        res.docksLonger = await page.evaluate(inlet => {
            // (the town and the mine both west of the inlet; the docks would only send the cargo round about)
            P.reset(eval(inlet)); P.town(-5, -6, 'West'); const s = P.site(-9, -6);
            P.dock(-2, -6); P.dock(2, -6); P.run(5);
            P.build(s); P.run(30);
            return { way: P.way(s), links: P.siteLinks(s) };
        }, inlet);
        // ---- an island mine shipping through its dock; a bridge to the mainland comes later
        res.islandBridge = await page.evaluate(() => {
            P.reset(h => Math.abs(h.q) <= 1); P.town(-6, 0, 'West'); const s = P.site(6, 0);
            P.dock(-2, 3); P.dock(2, 3); P.run(5);
            P.build(s); P.run(30); const before = P.way(s);
            P.bridge(); P.run(20); const afterBridge = P.way(s);
            const rr = P.reroute(s); const run = P.run(40);
            return { before, afterBridge, rr, way: P.way(s), bridged: P.bridged(s), links: P.siteLinks(s), run };
        });
    } finally { await browser.close(); server.close(); }
    console.log(JSON.stringify(res, null, 1));
    const b = res.bridgeBefore, ba = res.bridgeAfter, d = res.docksBefore, da = res.docksAfter, dl = res.docksLonger, ib = res.islandBridge;
    assert.ok(b.bridges === 1 && b.way === 'road:1' && b.bridged && b.run.gained > 0, 'a bridge that stands when the mine is built carries its road: ' + JSON.stringify(b));
    assert.ok(!ba.before && !ba.after, 'a bridge built later leaves the road alone: ' + JSON.stringify(ba));
    assert.ok(ba.rr.ok && ba.rr.charged === 2000 && ba.rerouted && ba.way === 'road:1', 'until the road is re-routed: then it crosses the bridge, for $2,000: ' + JSON.stringify(ba));
    assert.ok(d.pending && d.row === 'Planning', 'a new mine waits while its two ways are weighed: ' + JSON.stringify(d));
    assert.ok(d.settled && d.way === 'sea:3' && d.links === 'd' && d.run.sea, 'docks that stand when the mine is built carry its cargo by sea, and only that link is kept: ' + JSON.stringify(d));
    assert.ok(res.roadOnly.way === 'road:1' && d.run.gained > res.roadOnly.run.gained, 'the sea way brings in more than the long road: ' + JSON.stringify([d.run, res.roadOnly.run]));
    assert.ok(da.before === 'road:1' && da.afterDocks === 'road:1', 'docks built after the mine change nothing on their own: ' + JSON.stringify(da));
    assert.ok(da.rr.ok && da.rr.charged === 2000 && da.way === 'sea:3' && da.links === 'd' && da.run.sea, 're-routing the mine\'s road sends it by sea through the new docks: ' + JSON.stringify(da));
    assert.ok(!da.again.ok && da.again.charged === 0, 'and re-routing again finds nothing better and charges nothing: ' + JSON.stringify(da.again));
    assert.ok(dl.way === 'road:1' && dl.links === 'c', 'docks that would make the way longer are not used, and their link to the mine goes: ' + JSON.stringify(dl));
    assert.ok(ib.before === 'sea:3' && ib.afterBridge === 'sea:3', 'an island mine keeps shipping through its dock after a bridge joins its island: ' + JSON.stringify(ib));
    assert.ok(ib.rr.ok && ib.way === 'road:1' && ib.bridged && ib.links === 'c' && ib.run.gained > 0, 'until its road is re-routed: then it goes by road over the bridge: ' + JSON.stringify(ib));
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('verify-convoy-crossings: OK');
    process.exit(0);
})().catch(e => { console.error(e); try { server.close(); } catch(_) {} process.exit(1); });
