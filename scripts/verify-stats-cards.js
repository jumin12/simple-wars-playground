'use strict';
// The Stats report's Players cards (2026-12-16): every side's card counts all its buildings and its convoys.
//  - BUILDINGS: factories, granaries, admiralties, docks, forts, hospitals, bridges, mines, brickworks and salt works one
//    by one, plus those being built and those waiting for money; each new one adds one to its own line
//  - CONVOYS & TRADE: convoys on the road and what they carry, deliveries, convoys captured and lost, trade links; a
//    convoy the enemy takes counts as lost for its owner and captured for the taker (the ledger's convoysLost)
//  - under fog of war an enemy's card says SPOTTED, counts only the buildings and convoys you can see, and hides what
//    it is building; the full report at the end shows everything
//  - your Economy page splits the convoys on the road by load and counts the ones the enemy took
//  - the cards fit a phone's width
// Screenshots: output/stats-cards/*.png
// Usage: node scripts/verify-stats-cards.js
const assert = require('assert/strict');
const path = require('path');
const H = require('./lib/harness');
const OUT = H.outDir('stats-cards');

(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const res = {};
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        const errs = H.collectErrors(page);
        await H.gotoAutostart(page, url);
        await page.evaluate(() => {
            setGameSpeed(0, true); wodClearBanners(); window.checkCampaignEndConditions = () => {}; gameData.fogOfWar = false;
            // (every card as { owner: { GROUP: { label: value } } }, read from the HTML the Players page shows)
            window.__cards = complete => {
                const d = document.createElement('div'); d.innerHTML = wodRenderFactionStats(!!complete);
                return Object.fromEntries([...d.querySelectorAll('.battle-faction')].map(a => [a.dataset.statsOwner, Object.fromEntries([...a.querySelectorAll('.battle-faction-group')].map(g =>
                    [g.querySelector('h4').textContent, Object.fromEntries([...g.querySelectorAll('dl>div')].map(r => [r.querySelector('dt').textContent, r.querySelector('dd').textContent]))]))]));
            };
        });

        // ---- one more of each kind adds one to its own line
        res.build = await page.evaluate(() => {
            const P = 1, before = __cards()[P];
            const towns = gameData.cities.filter(c => c.owner === P && c.id);
            const t = towns.find(c => !c.hasFactory) || towns[0]; t.hasFactory = true;
            const g = towns.find(c => !c.hasFarm) || towns[0]; g.hasFarm = true;
            const free = gameData.resourceSites.filter(s => wodSiteTileOwner(s) === P && !(s.built > 0) && !wodSiteConstructionJob(s));
            const site = free[0], siteMode = site && wodSiteDef(site.kind).mode;
            if(site) site.built = P;
            const land = gameData.hexList.filter(h => h.owner === P && !h.cityId && !isWaterHex(h) && !(gameData.hospitals || []).some(x => x.q === h.q && x.r === h.r)
                && !gameData.resourceSites.some(s => s.q === h.q && s.r === h.r));
            const hh = land[0]; gameData.hospitals ||= []; gameData.hospitals.push({ id: 'hospital_test', owner: P, q: hh.q, r: hh.r, x: hh.x, y: hh.y });
            // (a fort placed with no money: it waits as a ghost)
            gameData.money = 0; gameData.lumberByOwner[P] = 0;
            const fh = gameData.hexList.find(h => hexEligibleForFortPlacementForOwner(h, P) && !wodFortPlacementError(h, P));
            placeFortAtHex(fh, P);
            const after = __cards()[P];
            const delta = (grp, k) => +String(after[grp][k]).replace(/\D/g, '') - +String(before[grp][k]).replace(/\D/g, '');
            const names = { mine: 'Mines', lumbercamp: 'Brickworks', farmstead: 'Salt works' };
            return {
                groups: Object.keys(after), labels: Object.keys(after.BUILDINGS), convoyLabels: Object.keys(after['CONVOYS & TRADE']),
                factory: delta('BUILDINGS', 'Factories'), granary: delta('BUILDINGS', 'Granaries'), hospital: delta('BUILDINGS', 'Hospitals'),
                site: siteMode ? delta('BUILDINGS', names[siteMode]) : null, others: siteMode ? Object.values(names).filter(n => n !== names[siteMode]).map(n => delta('BUILDINGS', n)) : null,
                waiting: delta('BUILDINGS', 'Waiting for money'), economy: Object.keys(after['ECONOMY & RESERVES'])
            };
        });
        console.log('build', JSON.stringify(res.build));
        assert.deepEqual(res.build.groups, ['TERRITORY & HOLDINGS', 'BUILDINGS', 'ARMY IN THE FIELD', 'CONVOYS & TRADE', 'ECONOMY & RESERVES', 'EQUIPMENT & SPECIALISTS', 'COMBAT RECORD', 'ATTRITION LOSSES']);
        assert.deepEqual(res.build.labels, ['Factories', 'Granaries', 'Admiralties', 'Docks', 'Forts', 'Hospitals', 'Bridges', 'Mines', 'Brickworks', 'Salt works', 'Being built', 'Waiting for money']);
        assert.deepEqual(res.build.convoyLabels, ['Convoys on the road', 'Carrying money', 'Carrying bricks', 'Carrying manpower', 'Convoys delivered', 'Money delivered', 'Bricks delivered', 'Manpower delivered', 'Enemy convoys captured', 'Convoys lost to the enemy', 'Trade links']);
        assert.ok(!res.build.economy.includes('Factories'), 'town buildings moved out of Economy into Buildings');
        assert.equal(res.build.factory, 1); assert.equal(res.build.granary, 1); assert.equal(res.build.hospital, 1);
        assert.equal(res.build.site, 1, 'a new deposit building counts on its own line'); assert.deepEqual(res.build.others, [0, 0], 'and not on the others');
        assert.equal(res.build.waiting, 1, 'a fort placed without the money counts as waiting for money');

        // ---- convoys: on the road by load, and one taken by the enemy
        res.convoys = await page.evaluate(() => {
            const P = 1, E = 2, before = __cards();
            // (somewhere on your land with nobody of yours near, so the enemy can take it)
            const lonely = gameData.hexList.find(h => h.owner === P && !isWaterHex(h) && !h.cityId
                && !gameData.entities.some(u => u.hp > 0 && Math.hypot(u.x - h.x, u.y - h.y) < 160));
            const add = (o, cargo, x, y) => { const c = wodMakeConvoy(o, x, y, false, cargo, 100, null); gameData.entities.push(c); return c; };
            add(P, 'money', lonely.x + 400, lonely.y); add(P, 'manpower', lonely.x + 420, lonely.y);
            const prey = add(P, 'lumber', lonely.x, lonely.y);
            const mid = __cards();
            createUnitAt('light', lonely.x + 10, lonely.y, E, { startSpawn: true });
            window.__prey = prey;
            return { road: +mid[P]['CONVOYS & TRADE']['Convoys on the road'] - +before[P]['CONVOYS & TRADE']['Convoys on the road'],
                money: +mid[P]['CONVOYS & TRADE']['Carrying money'] - +before[P]['CONVOYS & TRADE']['Carrying money'],
                bricks: +mid[P]['CONVOYS & TRADE']['Carrying bricks'] - +before[P]['CONVOYS & TRADE']['Carrying bricks'],
                manpower: +mid[P]['CONVOYS & TRADE']['Carrying manpower'] - +before[P]['CONVOYS & TRADE']['Carrying manpower'] };
        });
        await H.stepGame(page, 1);
        Object.assign(res.convoys, await page.evaluate(() => {
            const c = __cards(), L = wodBattleLedger().byOwner;
            toggleWodStatsPanel(true); wodRefreshBattleStats();
            const sec = [...document.querySelectorAll('#wodStatsEconomyDetail .battle-section')].find(s => s.querySelector('h3').textContent === 'Convoys and trade');
            const tile = k => { const b = [...sec.querySelectorAll('.battle-stat')].find(b => b.querySelector('span').textContent === k); return b && [b.querySelector('strong').textContent, b.querySelector('small')?.textContent || '']; };
            return { taken: __prey.owner, lost: c[1]['CONVOYS & TRADE']['Convoys lost to the enemy'], captured: c[2]['CONVOYS & TRADE']['Enemy convoys captured'],
                ledger: [L[1]?.convoysLost || 0, L[2]?.convoysCaptured || 0], ownLost: tile('Convoys lost to the enemy'), ownRoad: tile('On the road') };
        }));
        console.log('convoys', JSON.stringify(res.convoys));
        assert.deepEqual([res.convoys.road, res.convoys.money, res.convoys.bricks, res.convoys.manpower], [3, 1, 1, 1], 'convoys on the road, by load');
        assert.equal(res.convoys.taken, 2, 'the enemy took the lonely convoy');
        assert.deepEqual(res.convoys.ledger, [1, 1], 'lost for its owner, captured for the taker');
        assert.equal(res.convoys.lost, '1'); assert.equal(res.convoys.captured, '1');
        assert.equal(res.convoys.ownLost[0], '1', 'your Economy page counts the convoy the enemy took');
        assert.match(res.convoys.ownRoad[1], /^\d+ money · \d+ bricks · \d+ manpower$/, 'and splits the convoys on the road by load');
        await page.evaluate(() => { document.querySelector('#report-tab-players').click(); });
        await page.screenshot({ path: path.join(OUT, 'players-1440.png') });

        // ---- fog of war: an enemy's card counts only what you can see
        res.fog = await page.evaluate(() => {
            const E = 2;
            gameData.fogOfWar = true; wodFogFactionIntel(1, true); wodRefreshFogVision(0, true);
            const hidden = gameData.hexList.find(h => h.owner === E && !isWaterHex(h) && !h.cityId && !wodOwnerCanSee(1, h));
            gameData.hospitals.push({ id: 'hospital_hidden', owner: E, q: hidden.q, r: hidden.r, x: hidden.x, y: hidden.y });
            const seenHosp = gameData.hospitals.filter(x => x.owner === E && wodOwnerCanSee(1, x)).length;
            const fog = __cards()[E], all = __cards(true)[E];
            const out = { heads: Object.keys(fog), hospitals: fog['SPOTTED BUILDINGS']?.Hospitals, seenHosp, building: fog['SPOTTED BUILDINGS']?.['Being built'],
                road: fog['SPOTTED CONVOYS']?.['Convoys in sight'], delivered: fog['SPOTTED CONVOYS']?.['Convoys delivered'],
                fullHospitals: all.BUILDINGS.Hospitals, allSeen: gameData.hospitals.filter(x => x.owner === E).length };
            gameData.fogOfWar = false;
            return out;
        });
        console.log('fog', JSON.stringify(res.fog));
        assert.ok(res.fog.heads.includes('SPOTTED BUILDINGS') && res.fog.heads.includes('SPOTTED CONVOYS'), 'an enemy card under fog says what is spotted');
        assert.equal(res.fog.hospitals, String(res.fog.seenHosp), 'only the enemy hospitals you can see count');
        assert.equal(res.fog.building, 'Unknown', 'what the enemy is building stays hidden');
        assert.equal(res.fog.delivered, 'Unknown', 'so do its deliveries');
        assert.equal(res.fog.fullHospitals, String(res.fog.allSeen), 'the full report at the end counts them all');

        // ---- a phone's width: nothing runs past its card
        await page.setViewportSize({ width: 390, height: 844 });
        await page.evaluate(() => { wodRefreshBattleStats(); document.querySelector('#report-tab-players').click(); });
        await page.waitForTimeout(150);
        res.phone = await page.evaluate(() => [...document.querySelectorAll('#playerSummaryBody .battle-faction')].map(a => a.scrollWidth - a.clientWidth));
        await page.screenshot({ path: path.join(OUT, 'players-390.png') });
        assert.ok(res.phone.length >= 2 && res.phone.every(n => n <= 1), 'the cards fit a phone: ' + res.phone);
        errs.assertNone();
        console.log('verify-stats-cards: OK');
    } finally {
        await browser.close();
        await close();
    }
})().catch(err => { console.error(err); process.exit(1); });
