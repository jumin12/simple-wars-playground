'use strict';
// Ordering before the money is there, and training from the Cities list (2026-12-15).
//  - Cities: each town has a Train row with the units it can train and their prices; a click orders one, Shift-click
//    five (as many as you can afford); ships go to the town's dock; a hovered button is not redrawn while nothing about
//    it changes, so its tooltip stays up
//  - a unit or town building ordered at a free town you can't pay for joins its line and waits (price in amber, a
//    label over the town says what it waits for), then starts when the money comes
//  - a fort, hospital, mine, bridge or dock placed without the money goes up as a ghost that does not count down; the
//    host pays for them in the order they were placed; 10 at most wait; pointing at the pause sign says what it waits
//    for and a click on it cancels it; a right-click on the card cancels the newest; losing the land drops it unpaid
//  - the HUD line, Stats Orders and the card counts name the buildings waiting for money
//  - the computer never plans: an AI side, or a seat the computer has taken over, still pays first
//  - multiplayer: the host lets a guest's building wait, a guest cancels its own waiting building with 'unplan', and
//    nobody else can
// Screenshots: output/build-plans/*.png
// Usage: node scripts/verify-build-plans.js
const assert = require('assert/strict');
const path = require('path');
const H = require('./lib/harness');
const OUT = H.outDir('build-plans');

(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const res = {};
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        const errs = H.collectErrors(page);
        await H.gotoAutostart(page, url);
        await page.evaluate(() => { setGameSpeed(0, true); wodClearBanners(); window.checkCampaignEndConditions = () => {}; });
        const broke = () => page.evaluate(() => { gameData.money = 0; gameData.manpower = 0; gameData.lumberByOwner = Object.assign(gameData.lumberByOwner || {}, { 1: 0 }); });

        // ---- a free town you can't pay for: the order waits in its line
        await broke();
        res.wait = await page.evaluate(() => {
            const t = window.__t = gameData.cities.find(c => c.owner === 1 && c.id && !wodCityProductionJob(c) && !wodTrainQueueAt(c, 1).length);
            const out = { plans: wodOwnerPlans(1), pick: wodPickPreview(t, 'light', 1) };
            toggleWodCitiesPanel(true);
            const btn = document.querySelector('#citiesChartWrap tr.cities-train-row[data-city-id="' + t.id + '"] [data-city-train][data-mode="light"]');
            out.amber = btn.classList.contains('is-wait'); out.tip = btn.title; out.disabled = btn.disabled;
            out.cost = btn.querySelector('.cities-build-cost').textContent;
            btn.click();
            out.job = wodCityProductionJob(t)?.mode || null; out.line = wodTrainQueueAt(t, 1).map(o => o.mode); out.money = gameData.money;
            return out;
        });
        await H.stepGame(page, 2);
        res.wait.stillWaiting = await page.evaluate(() => ({ job: wodCityProductionJob(window.__t)?.mode || null, line: wodTrainQueueAt(window.__t, 1).length }));
        await page.evaluate(() => { gameData.money = 50000; gameData.manpower = 50000; });
        await H.stepGame(page, 1);
        res.wait.started = await page.evaluate(() => ({ job: wodCityProductionJob(window.__t)?.mode || null, line: wodTrainQueueAt(window.__t, 1).length }));

        // ---- the Train row: what a plain town offers, Shift-click for 5 with money for 2, the header
        res.row = await page.evaluate(() => {
            const t = window.__t2 = gameData.cities.find(c => c.owner === 1 && c.id && c !== window.__t && !wodCityProductionJob(c) && !wodTrainQueueAt(c, 1).length);
            refreshWodCitiesPanel();
            const sel = '#citiesChartWrap tr.cities-train-row[data-city-id="' + t.id + '"] [data-city-train]';
            const modes = [...document.querySelectorAll(sel)].map(b => b.dataset.mode);
            const c = getUnitCost('light');
            gameData.money = c.money * 2 + 5; gameData.manpower = c.manpower * 2 + 5;
            refreshWodCitiesPanel();
            document.querySelector(sel + '[data-mode="light"]').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
            return { modes, label: document.querySelector('#citiesChartWrap tr.cities-train-row .cities-train-label')?.textContent,
                job: wodCityProductionJob(t)?.mode || null, line: wodTrainQueueAt(t, 1).map(o => o.mode),
                head: [...document.querySelectorAll('#citiesChartWrap thead th')].map(th => th.textContent) };
        });
        await page.screenshot({ path: path.join(OUT, 'cities-train.png') });
        // (the live redraw leaves a button alone while nothing about it changes, so its tooltip stays up)
        res.keep = await page.evaluate(async () => {
            const sel = '#citiesChartWrap tr.cities-train-row[data-city-id="' + window.__t2.id + '"] [data-mode="mountaineer"]';
            const b = document.querySelector(sel);
            for(let i = 0; i < 3; i++) { refreshWodCitiesPanel(true); await new Promise(r => setTimeout(r, 30)); }
            return document.querySelector(sel) === b && b.isConnected;
        });

        // ---- ships from the Cities list go to the town's dock
        res.ship = await page.evaluate(() => {
            gameData.money = 90000; gameData.manpower = 90000; gameData.lumberByOwner[1] = 9000;
            let town = gameData.cities.find(c => c.owner === 1 && c.id && wodTownDocks(c, 1).length);
            if(!town) {
                // (build a dock on the coast nearest one of our towns)
                let best = null, bd = Infinity;
                for(const h of gameData.hexList) {
                    if(wodDockPlacementError(h, 1)) continue;
                    for(const c of gameData.cities) if(c.owner === 1 && c.id) { const d = Math.hypot(h.x - c.x, h.y - c.y); if(d < bd) { bd = d; best = h; } }
                }
                if(!best) return { none: true };
                wodQueueDockBuild(best, 1);
                const j = gameData.constructionJobs.find(j => j.mode === 'dock' && j.owner === 1);
                j.remaining = 0.01; update(0.05);
                town = gameData.cities.find(c => c.owner === 1 && c.id && wodTownDocks(c, 1).length);
                if(!town) return { none: true };
            }
            town.hasHarbor = true;
            refreshWodCitiesPanel();
            const btns = [...document.querySelectorAll('#citiesChartWrap tr.cities-train-row[data-city-id="' + town.id + '"] [data-city-train]')].map(b => b.dataset.mode);
            const dock = wodCityShipDock(town, 'ship', 1);
            document.querySelector('#citiesChartWrap tr.cities-train-row[data-city-id="' + town.id + '"] [data-mode="ship"]').click();
            return { btns, atDock: wodCityProductionJob(dock)?.mode || null, atTown: wodCityProductionJob(town)?.mode === 'ship' };
        });
        await page.evaluate(() => toggleWodCitiesPanel(false));

        // ---- forts placed without the money: ghosts that wait, paid in the order placed
        await page.evaluate(() => { gameData.constructionJobs = gameData.constructionJobs.filter(j => j.owner !== 1); gameData.trainQueue = []; });
        await broke();
        res.fort = await page.evaluate(() => {
            const hs = gameData.hexList.filter(h => hexEligibleForFortPlacementForOwner(h, 1) && !wodFortPlacementError(h, 1));
            const picked = [hs[0]];
            for(const h of hs) if(picked.length < 2 && picked.every(p => Math.hypot(p.x - h.x, p.y - h.y) > 200)) picked.push(h);
            window.__forts = picked;
            enterBuildPlacementMode('fort'); const opened = gameData.buildMode === 'fort'; exitBuildPlacementMode();
            const placed = picked.map(h => placeFortAtHex(h, 1));
            const plans = wodUnpaidPlans(1).map(j => ({ mode: j.mode, price: j.price, bricks: j.bricks }));
            for(let i = 0; i < 20; i++) update(0.05);
            const waitingLeft = wodUnpaidPlans(1).map(j => j.remaining);
            // money for one fort: the first placed starts, the second waits
            gameData.money = WOD_PRICE_FORT + 50; gameData.lumberByOwner[1] = wodBuildLumberCost('fort') + 5;
            for(let i = 0; i < 20; i++) update(0.05);
            const forts = gameData.constructionJobs.filter(j => j.owner === 1 && j.mode === 'fort');
            return { opened, placed, plans, waitingLeft, firstPaid: !forts[0].unpaid && forts[0].remaining < forts[0].total, secondWaits: !!forts[1].unpaid && forts[1].remaining === forts[1].total,
                moneyLeft: Math.round(gameData.money), hud: (wodRefreshCommandHud(true), document.querySelector('[data-production-countdown]')?.textContent || ''),
                label: wodPlanWaitText(forts[1]) };
        });
        // ---- pointing at the pause sign says what it waits for; a click on it cancels the building
        const at = await page.evaluate(() => {
            const j = wodUnpaidPlans(1)[0], z = gameData.camera.zoom || 1;
            gameData.camera.x = j.x * z - canvas.clientWidth / 2; gameData.camera.y = j.y * z - canvas.clientHeight / 2;
            const r = canvas.getBoundingClientRect();
            return { x: r.left + (j.x + 38 / z) * z - gameData.camera.x, y: r.top + (j.y - 22 / z) * z - gameData.camera.y };
        });
        await page.mouse.move(at.x, at.y);
        res.hover = await page.evaluate(() => {
            const seen = [], f = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.fillText = function(x, ...a) { seen.push(String(x)); return f.call(this, x, ...a); };
            try { draw(); } finally { CanvasRenderingContext2D.prototype.fillText = f; }
            return seen.filter(t => /^Starts when you have|^Click the pause sign/.test(t));
        });
        await page.screenshot({ path: path.join(OUT, 'ghost-label.png'), clip: { x: Math.max(0, at.x - 300), y: Math.max(0, at.y - 160), width: 600, height: 300 } });
        await page.mouse.click(at.x, at.y);
        res.cancel = await page.evaluate(() => ({ plans: wodUnpaidPlans(1).length, money: Math.round(gameData.money) }));

        // ---- a hospital, a mine and a bridge wait too; the card counts them; a right-click on the card cancels the newest
        await broke();
        res.more = await page.evaluate(() => {
            const out = {};
            const hosp = gameData.hexList.find(h => !wodHospitalPlacementError(h, 1));
            out.hospital = !!hosp && placeHospitalAtHex(hosp, 1);
            const site = (gameData.resourceSites || []).find(s => !s.built && wodSiteTileOwner(s) === 1 && s.kind === 'ore');
            out.mine = !!site && !wodSitePlacementError(site, 1, 'mine') && wodPlaceSiteBuilding(site, 1);
            // a bridge: any one-cell crossing from our bank
            out.bridge = false;
            for(const a of gameData.hexList) {
                if(out.bridge || a.owner !== 1 || isWaterHex(a)) continue;
                for(const b of gameData.hexList) {
                    if(isWaterHex(b) || Math.hypot(a.x - b.x, a.y - b.y) > (gameData.hexRadius || 20) * 4.2 || b === a) continue;
                    const plan = wodBridgeSpanPlan(a.q, a.r, b.q, b.r, 1);
                    if(plan.error || !(plan.count > 0)) continue;
                    out.bridge = placeBridgeSpan(1, a.q, a.r, b.q, b.r);
                    break;
                }
            }
            out.plans = wodUnpaidPlans(1).map(j => j.mode);
            const bridge = wodUnpaidPlans(1).find(j => j.mode === 'bridge');
            out.bridgeFields = bridge ? { cost: bridge.cost > 0, price: bridge.price === bridge.cost, bricks: bridge.bricks === bridge.lumber } : null;
            return out;
        });
        // the Buildings menu counts them on the cards; a right-click on the card cancels the newest
        await page.keyboard.press('KeyB');
        await page.waitForTimeout(400);
        Object.assign(res.more, await page.evaluate(() => {
            wodSyncProductionCardCounts();
            const card = document.querySelector('#wodPcProdRoot .wod-prod-grid .build-btn[data-production-mode="hospital"]');
            const out = { cardTip: card?.querySelector(':scope > .production-count')?.title || null };
            card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
            out.afterCancel = wodUnpaidPlans(1).map(j => j.mode);
            return out;
        }));
        await page.keyboard.press('KeyB');
        // ---- losing the land drops a waiting building without paying for it; Stats counts them
        res.lost = await page.evaluate(() => {
            const j = wodUnpaidPlans(1).find(j => j.mode === 'mine');
            if(!j) return null;
            const h = getNearestHexToPoint(j.x, j.y), was = h.owner;
            h.owner = 2; gameData.money = 99999; gameData.lumberByOwner[1] = 99999;
            update(0.05);
            const gone = !gameData.constructionJobs.includes(j);
            h.owner = was;
            return { gone };
        });
        res.stats = await page.evaluate(() => {
            gameData.money = 0; gameData.lumberByOwner[1] = 0;
            const hs = gameData.hexList.filter(h => hexEligibleForFortPlacementForOwner(h, 1) && !wodFortPlacementError(h, 1));
            placeFortAtHex(hs[hs.length - 1], 1);
            const waiting = wodUnpaidPlans(1).length;
            toggleWodStatsPanel(true); wodShowStatsPage('economy'); updatePlayerSummary();
            const txt = document.getElementById('report-page-economy').innerText;
            toggleWodStatsPanel(false);
            return { waiting, line: (txt.match(/Buildings waiting for money\s*(\d+)/) || [])[1] || null, tile: /Waits for money/.test(txt) };
        });

        // ---- ten at most
        res.cap = await page.evaluate(() => {
            gameData.money = 0; gameData.lumberByOwner[1] = 0;
            const hs = gameData.hexList.filter(h => hexEligibleForFortPlacementForOwner(h, 1) && !wodFortPlacementError(h, 1));
            const notes = [], note = window.showNotification;
            window.showNotification = (msg, ...rest) => { notes.push(String(msg)); return note(msg, ...rest); };
            let placed = 0;
            try { for(const h of hs) { if(wodUnpaidPlans(1).length >= 10) break; if(placeFortAtHex(h, 1)) placed++; } placeFortAtHex(hs.find(h => hexEligibleForFortPlacementForOwner(h, 1) && !wodFortPlacementError(h, 1)), 1); } finally { window.showNotification = note; }
            return { waiting: wodUnpaidPlans(1).length, full: notes.filter(n => /Ten buildings are already waiting/.test(n)).length };
        });
        await page.evaluate(() => { const z = gameData.camera.zoom || 1, j = wodUnpaidPlans(1)[0]; gameData.camera.x = j.x * z - canvas.clientWidth / 2; gameData.camera.y = j.y * z - canvas.clientHeight / 2; draw(); });
        await page.mouse.move(5, 450);
        await page.screenshot({ path: path.join(OUT, 'ghosts.png') });

        // ---- the computer never plans
        res.ai = await page.evaluate(() => {
            gameData.aiMoneyByOwner = Object.assign(gameData.aiMoneyByOwner || {}, { 2: 0 }); gameData.lumberByOwner[2] = 0;
            const h = gameData.hexList.find(h => h.owner === 2 && hexEligibleForFortPlacementForOwner(h, 2));
            return { plans: wodOwnerPlans(2), eligible: !!h, placed: h ? placeFortAtHex(h, 2, { suppressNotes: true }) : false,
                theirPlans: gameData.constructionJobs.filter(j => j.owner === 2 && j.unpaid).length };
        });

        // ---- multiplayer: a guest's building may wait, and only that guest cancels it
        res.mp = await page.evaluate(() => {
            const was = gameData.mp, out = {};
            gameData.mp = { enabled: true, isHost: true, allReady: true, localSlot: 1, humanSlots: [1, 2], connectedSlots: [1, 2], eliminatedSlots: [], seatTypes: ['human', 'human'] };
            const send = (slot, cmd) => wodMpHostHandleRemoteCmd({ detail: { fromSlot: slot, cmd } });
            gameData.aiMoneyByOwner[2] = 0; gameData.lumberByOwner[2] = 0;
            out.human2 = wodMpIsHumanOwner(2);
            // (where the guest may place a fort, as the host sees it while handling the guest's order)
            wodPlanGuest = 2;
            const h = gameData.hexList.find(h => h.owner === 2 && hexEligibleForFortPlacementForOwner(h, 2) && !wodFortPlacementError(h, 2));
            wodPlanGuest = 0;
            out.hex = !!h;
            if(h) send(2, { kind: 'build', mode: 'fort', hq: h.q, hr: h.r });
            const j = gameData.constructionJobs.find(j => j.owner === 2 && j.unpaid && j.mode === 'fort');
            out.waits = !!j; out.flagCleared = wodPlanGuest === 0;
            if(j) {
                send(3, { kind: 'unplan', mode: 'fort', x: j.x, y: j.y });
                out.otherCannot = gameData.constructionJobs.includes(j);
                send(2, { kind: 'unplan', mode: 'fort', x: j.x, y: j.y });
                out.ownerCan = !gameData.constructionJobs.includes(j);
            }
            // (a seat whose player left is played by the computer, which pays first)
            gameData.mp.forfeitedSlots = [2];
            out.leftPlans = (wodPlanGuest = 2, wodOwnerPlans(2)); wodPlanGuest = 0;
            gameData.mp = was;
            return out;
        });
        res.errors = errs.all();
    } finally {
        await browser.close();
        await close();
    }

    const w = res.wait;
    assert.equal(w.plans, true, 'the player may order before paying');
    assert.deepEqual(w.pick, { text: 'Starts when you have $' + w.cost.split(' · ')[0].slice(1) + ' and ' + w.cost.split(' · ')[1].replace(' MP', '') + ' manpower', note: '', tone: 'wait' }, 'the label over a free town says what the order waits for ' + JSON.stringify(w.pick));
    assert.equal(w.amber, true, 'a Train button the town cannot pay for yet shows its price in amber');
    assert.equal(w.disabled, false, 'and it still takes the order');
    assert.match(w.tip, /^Starts when you have \$[\d,]+ and [\d,]+ manpower$/);
    assert.deepEqual([w.job, w.line, w.money], [null, ['light'], 0], 'the order joins the free town\'s line, unpaid');
    assert.deepEqual(w.stillWaiting, { job: null, line: 1 }, 'it waits while there is no money');
    assert.deepEqual(w.started, { job: 'light', line: 0 }, 'and starts when the money comes');
    const r = res.row;
    assert.deepEqual(r.modes.slice(0, 2), ['light', 'mountaineer'], 'a town trains infantry and mountaineers from its Train row: ' + r.modes);
    assert.equal(r.label, 'Train');
    assert.deepEqual([r.job, r.line], ['light', ['light']], 'Shift-click orders 5, as many as you can afford: two');
    assert.deepEqual(r.head, ['City', 'Money', 'Manpower', 'Buildings', 'Orders', 'Build']);
    assert.equal(res.keep, true, 'the live redraw leaves an unchanged button alone, so its tooltip stays');
    if(!res.ship.none) {
        assert.ok(['ship', 'transport', 'supply'].every(m => res.ship.btns.includes(m)), 'a town with a dock and an admiralty trains ships from its row: ' + res.ship.btns);
        assert.equal(res.ship.atDock, 'ship', 'a ship ordered from the town is built at its dock');
        assert.equal(res.ship.atTown, false);
    } else console.log('  (no coast for a dock on this map: ship buttons not checked)');
    const f = res.fort;
    assert.equal(f.opened, true, 'the fort tool opens without the money');
    assert.deepEqual(f.placed, [true, true], 'two forts placed without the money');
    assert.deepEqual(f.plans, [{ mode: 'fort', price: 3000, bricks: 400 }, { mode: 'fort', price: 3000, bricks: 400 }], 'both wait with their price');
    assert.deepEqual(f.waitingLeft, [60, 60], 'a waiting building does not count down');
    assert.equal(f.firstPaid, true, 'money for one: the first placed starts');
    assert.equal(f.secondWaits, true, 'and the second still waits');
    assert.ok(f.moneyLeft < 200, 'the fort was paid for: $' + f.moneyLeft + ' left');
    assert.match(f.hud, /Fort \d+s · Fort waits for money/, 'the order line under the map: ' + f.hud);
    assert.equal(f.label, 'Starts when you have $3,000 and 400 bricks');
    // (the notes rising from the forts just placed say the same, so only the label's two lines are checked)
    assert.ok(res.hover.includes('Starts when you have $3,000 and 400 bricks') && res.hover.includes('Click the pause sign to cancel'), 'pointing at the pause sign says what it waits for: ' + JSON.stringify(res.hover));
    assert.equal(res.cancel.plans, 0, 'a click on the pause sign cancels the waiting fort');
    const m = res.more;
    assert.equal(m.hospital, true, 'a hospital placed without the money');
    assert.equal(m.mine, true, 'a mine placed without the money');
    assert.equal(m.bridge, true, 'a bridge placed without the money');
    assert.deepEqual(m.plans.slice().sort(), ['bridge', 'hospital', 'mine'], 'all three wait');
    assert.deepEqual(m.bridgeFields, { cost: true, price: true, bricks: true }, 'the bridge waits for its own price');
    assert.equal(m.cardTip, '1 waiting for money. Right-click the card to cancel the last one waiting.', 'the Hospital card counts the waiting hospital');
    assert.deepEqual(m.afterCancel.slice().sort(), ['bridge', 'mine'], 'a right-click on the Hospital card cancels it');
    if(res.lost) assert.equal(res.lost.gone, true, 'losing its land drops a waiting building');
    assert.ok(res.stats.waiting > 0 && res.stats.line === String(res.stats.waiting), 'Stats counts the buildings waiting for money: ' + JSON.stringify(res.stats));
    assert.equal(res.stats.tile, true, 'and lists them as waiting for money');
    assert.equal(res.cap.waiting, 10, 'ten buildings at most wait');
    assert.ok(res.cap.full >= 1, 'an eleventh is refused with a note');
    assert.equal(res.ai.plans, false, 'the computer pays first');
    if(res.ai.eligible) assert.deepEqual([res.ai.placed, res.ai.theirPlans], [false, 0], 'a broke computer side places no fort');
    const mp = res.mp;
    assert.equal(mp.human2, true);
    assert.equal(mp.waits, true, 'the host lets a guest\'s fort wait for the money');
    assert.equal(mp.flagCleared, true, 'and stops treating the guest as planning afterward');
    assert.equal(mp.otherCannot, true, 'another seat cannot cancel it');
    assert.equal(mp.ownerCan, true, 'the guest cancels it');
    assert.equal(mp.leftPlans, false, 'a seat the computer took over pays first');
    assert.deepEqual(res.errors, [], 'no page errors');
    console.log('verify-build-plans: OK');
})().catch(e => { console.error(e); process.exitCode = 1; });
