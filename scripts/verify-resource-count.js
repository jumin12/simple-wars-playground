'use strict';
// Resources per player (2026-12-15): the skirmish setup can give every player 1, 2 or 3 deposits of each kind (ore, clay,
// salt), on any map size (a limit by size was taken out the same day).
//  - the setup control: 1 by default, every choice open on every size, kept when the size changes; the map summary
//    names it;
//  - a change keeps the terrain and places the deposits again: every player has that many of each kind, the same on a
//    balanced map (each side's deposits sit at the same distances from its towns), and the preview remembers the count;
//  - the match starts with them (and the count), and campaign battles, missions and the menu's battle keep one of each.
const H = require('./lib/harness');
const assert = require('assert/strict');
const path = require('path'), fs = require('fs');
const OUT = path.join(__dirname, '..', 'output', 'resource-count'); fs.mkdirSync(OUT, { recursive: true });
const server = H.createStaticServer({});
(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const browser = await H.launchBrowser(), page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.stack || e.message));
    page.setDefaultTimeout(240000);
    const res = {};
    try {
        await page.goto('http://127.0.0.1:' + server.address().port + '/');
        await page.waitForFunction(() => typeof wodProgress === 'object' && !window._wodBootBusy && !window._wodMenuBootstrapBusy, null, { timeout: 180000, polling: 250 });
        await page.evaluate(() => { try { wodDismissChangelogPopup(); } catch(_) {} wodOpenSkirmishSetup(); });
        const idle = () => page.waitForFunction(() => !wodIsMapPreviewGenerating() && !gameData._soloPreviewGenerating && !!gameData._soloPreviewSnapshot, null, { timeout: 240000, polling: 200 });
        await idle();
        // What the setup control shows, and how many deposits of each kind every player has on the preview.
        const look = () => page.evaluate(() => {
            const sel = document.getElementById('setupResourcesPerPlayer');
            const owners = [...new Set(gameData.cities.map(c => c.owner).filter(o => o > 0))].sort((a, b) => a - b);
            const per = {}, dist = {};
            for(const o of owners) {
                per[o] = WOD_SITE_KINDS.map(k => gameData.resourceSites.filter(s => s.kind === k && s.home === o).length).join('');
                // (each deposit's distance to its side's nearest town, sorted: the same for every side on a balanced map)
                dist[o] = gameData.resourceSites.filter(s => s.home === o).map(s => Math.min(...gameData.cities.filter(c => c.owner === o).map(c => Math.max(Math.abs(c.q - s.q), Math.abs(c.r - s.r))))).sort((a, b) => a - b).join(',');
            }
            return { value: sel.value, off: [...sel.options].filter(o => o.disabled).map(o => o.value),
                size: document.getElementById('setupMapSize').value, per, dist, snap: gameData._soloPreviewSnapshot && gameData._soloPreviewSnapshot.sitesPerKind,
                summary: document.getElementById('setupMapSummary').textContent, perKind: gameData.sitesPerKind };
        });
        const choose = async (id, v) => { await page.evaluate(([id, v]) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]); await page.waitForTimeout(300); await idle(); };
        res.start = await look();
        assert.equal(res.start.value, '1', 'one of each by default');
        assert.equal(res.start.size, '60', 'a medium map by default');
        assert.deepEqual(res.start.off, [], 'every choice is open');
        assert(Object.values(res.start.per).every(p => p === '111'), 'one of each on the preview ' + JSON.stringify(res.start.per));

        // two of each: the terrain stays, the deposits are placed again
        const terrain = () => page.evaluate(() => gameData.hexList.reduce((s, h, i) => (s * 31 + h.type.charCodeAt(0) * 7 + i) | 0, 0));
        const t0 = await terrain();
        await choose('setupResourcesPerPlayer', '2');
        res.two = await look();
        assert.equal(await terrain(), t0, 'the terrain stays when only the deposits change');
        assert(Object.values(res.two.per).every(p => p === '222'), 'two of each for every player ' + JSON.stringify(res.two.per));
        assert.equal(res.two.snap, 2, 'the preview remembers two of each');
        assert.match(res.two.summary, /2 of each resource/, 'the map summary names it: ' + res.two.summary);
        const d2 = Object.values(res.two.dist);
        assert(d2.every(d => d === d2[0]), 'balanced map: every side has its deposits at the same distances ' + JSON.stringify(res.two.dist));

        // a small map keeps two of each
        await choose('setupMapSize', '40');
        res.small = await look();
        assert.equal(res.small.value, '2', 'a smaller map keeps the choice');
        assert.deepEqual(res.small.off, [], 'every choice is open on a small map');
        assert(Object.values(res.small.per).every(p => p === '222'), 'two of each on the small map ' + JSON.stringify(res.small.per));
        const ds = Object.values(res.small.dist);
        assert(ds.every(d => d === ds[0]), 'small balanced map: the same distances for every side ' + JSON.stringify(res.small.dist));

        // the tightest case: a small archipelago, four players, three of each (Balance on, then off)
        await choose('setupMapShape', 'archipelago');
        await choose('setupAI', '3');
        await choose('setupResourcesPerPlayer', '3');
        res.smallFour = await look();
        assert.equal(Object.keys(res.smallFour.per).length, 4, 'four players');
        assert(Object.values(res.smallFour.per).every(p => p === '333'), 'three of each for every player on a small archipelago ' + JSON.stringify(res.smallFour.per));
        const d3 = Object.values(res.smallFour.dist);
        assert(d3.every(d => d === d3[0]), 'balanced map: every side has its deposits at the same distances ' + JSON.stringify(res.smallFour.dist));
        await page.screenshot({ path: path.join(OUT, 'setup.png') });
        await page.evaluate(() => { const el = document.getElementById('setupMapBalance'); el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); });
        await page.waitForTimeout(300); await idle();
        res.smallRandom = await look();
        assert(Object.values(res.smallRandom.per).every(p => p === '333') && Object.keys(res.smallRandom.per).length === 4, 'Balance off: the preview has three of each for every player too ' + JSON.stringify(res.smallRandom.per));

        // the match starts with them
        await page.evaluate(() => startGame('ai'));
        await page.waitForFunction(() => gameState === 'PLAYING' && gameData._matchReadyForEndChecks, null, { timeout: 240000 });
        res.match = await page.evaluate(() => {
            const owners = [...new Set(gameData.cities.map(c => c.owner).filter(o => o > 0))].sort((a, b) => a - b), per = {};
            for(const o of owners) per[o] = WOD_SITE_KINDS.map(k => gameData.resourceSites.filter(s => s.kind === k && s.home === o).length).join('');
            const one = {};
            for(const [k, v] of [['mission', { title: 'x' }], ['_campaignRun', { nodeId: 1 }], ['menuAttractMode', true]]) {
                const was = gameData[k]; gameData[k] = v; one[k] = wodSitesPerKind(); gameData[k] = was;
            }
            return { per, n: wodSitesPerKind(), one, built: gameData.resourceSites.filter(s => s.built).length };
        });
        assert.equal(res.match.n, 3, 'the match keeps three of each');
        assert(Object.values(res.match.per).every(p => p === '333'), 'every side starts with three of each ' + JSON.stringify(res.match.per));
        assert.deepEqual(res.match.one, { mission: 1, _campaignRun: 1, menuAttractMode: 1 }, 'missions, campaign battles and the menu battle keep one of each');
        assert.equal(res.match.built, 0, 'every deposit starts empty');
        assert.deepEqual(errors, [], 'no page errors');
        console.log(JSON.stringify(res, null, 1));
        console.log('verify-resource-count: OK');
    } finally {
        await browser.close(); server.close();
    }
})().catch(e => { console.error(e); process.exit(1); });
