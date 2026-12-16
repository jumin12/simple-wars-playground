'use strict';
// The training queue and unit groups (2026-12-15).
//  - a unit ordered at a town that is training joins its line, up to 5 waiting; Shift keeps the pick open; an order is
//    paid for only when it starts; a free town whose first order cannot be paid waits, says why on its card, and goes on
//    when the money comes; the line goes before repeat training; a full line says so; a lost town drops its line
//  - the pick bar names Shift; the town's card lists the line, and clicking an order cancels it; the map shows the count
//  - multiplayer: the host runs a guest's queue and unqueue commands for that seat only, and a guest's train order for a
//    town that is already training joins its line
//  - the yellow circles while picking: free towns that can train it, and busy towns whose line has room
//  - a town's buildings (factory, granary, admiralty) join the same line: from the map and from the Cities panel; one of
//    each at most; armor can wait behind the factory; a building waits for its bricks and says so
//  - Shift on a unit card (or with its key) orders 5 at the next town clicked: the first starts at once and 4 wait; with
//    money for 3, three; the pick bar says so
//  - groups: Shift and a number saves or adds to a group, Ctrl and a number replaces it, the number selects it, and twice
//    in a row moves the camera to it
//  - seeing it (2026-12-15, round 3): no message at the top for an order, a note rises from the town instead; a strip
//    over each busy town shows its job (the clock beside it goes), its line, a pause sign when its line can't start and
//    a loop when it keeps training, shorter when zoomed far out; each card counts its kind with a bar, and a right-click
//    cancels the last one waiting; the label over the town under the pointer says what a click would do; ×1 and ×5 on
//    the pick bar
// Screenshots: output/train-queue/*.png
// Usage: node scripts/verify-train-queue.js
const assert = require('assert/strict');
const path = require('path');
const H = require('./lib/harness');
const OUT = H.outDir('train-queue');

(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const res = {};
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        const errs = H.collectErrors(page);
        await H.gotoAutostart(page, url);
        await page.evaluate(() => { setGameSpeed(0, true); wodClearBanners(); window.checkCampaignEndConditions = () => {}; });
        const step = async s => { await page.evaluate(() => setGameSpeed(1, true)); await H.stepGame(page, s); await page.evaluate(() => setGameSpeed(0, true)); };

        // ---- placing orders: the first trains, the rest wait in the town's line
        const town = await page.evaluate(() => {
            gameData.money = 50000; gameData.manpower = 50000;
            const t = gameData.cities.find(c => c.owner === 1 && !wodCityProductionJob(c) && cityEligibleForBuildPlacementForOwner(c, 'light', 1) && cityEligibleForBuildPlacementForOwner(c, 'mountaineer', 1));
            return { q: t.q, r: t.r, name: t.name, key: wodRepeatKeyOf(t) };
        });
        res.place = await page.evaluate(t => {
            const c = gameData.cities.find(c => c.q === t.q && c.r === t.r), out = {}, cost = getUnitCost('light').money;
            const money0 = gameData.money;
            buyUnit('light');
            out.hint = document.querySelector('#wodTrainPick .wod-train-pick-hint')?.textContent;
            tryApplyBuildPlacementAtCity(c, { keep: true });
            out.job = wodCityProductionJob(c)?.mode;
            out.stillPicking = gameData.buildMode === 'light';
            tryApplyBuildPlacementAtCity(c, { keep: true });
            gameData.buildMode = 'mountaineer'; tryApplyBuildPlacementAtCity(c, { keep: true });
            gameData.buildMode = 'light'; for(let i = 0; i < 3; i++) tryApplyBuildPlacementAtCity(c, { keep: true });
            out.line = wodTrainQueueAt(c, 1).map(o => o.mode);
            const notes = [], note = window.showNotification;
            window.showNotification = (msg, ...rest) => { notes.push(String(msg)); return note(msg, ...rest); };
            try { tryApplyBuildPlacementAtCity(c, { keep: true }); } finally { window.showNotification = note; }
            out.full = notes.join(' | ');
            out.lineAfterFull = wodTrainQueueAt(c, 1).length;
            out.paid = money0 - gameData.money;
            out.cost = cost;
            // (without Shift the pick closes after the order)
            gameData.trainQueue = gameData.trainQueue.slice(0, -1);
            tryApplyBuildPlacementAtCity(c);
            out.closed = gameData.buildMode === null;
            return out;
        }, town);
        // ---- the town's card: the line, and a click on an order cancels it
        await page.evaluate(t => { const c = gameData.cities.find(c => c.q === t.q && c.r === t.r); wodFocusOwnedCityFromList(c.id); draw(); }, town);
        await page.waitForTimeout(300);
        res.card = await page.evaluate(() => [...document.querySelectorAll('#infoCard [data-queue-cancel]')].map(b => b.textContent));
        await page.screenshot({ path: path.join(OUT, 'town-card.png') });
        await page.locator('#infoCard [data-queue-cancel]').nth(1).click();
        res.afterCancel = await page.evaluate(t => wodTrainQueueAt(gameData.cities.find(c => c.q === t.q && c.r === t.r), 1).map(o => o.mode), town);
        // ---- the strip over the town on the map (its job's seconds are drawn there, not in a clock beside it)
        res.badge = await page.evaluate(t => {
            const c = gameData.cities.find(c => c.q === t.q && c.r === t.r), d = wodProductionStripData(), e = d.list.find(e => e.place === c);
            const seen = [], f = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.fillText = function(x, ...a) { seen.push(String(x)); return f.call(this, x, ...a); };
            try { draw(); } finally { CanvasRenderingContext2D.prototype.fillText = f; }
            const secs = e && e.job ? Math.ceil(e.job.remaining) + 's' : null;
            return { job: e && e.job && e.job.mode, line: e && e.line, skipsClock: !!(e && e.job && d.jobs.has(e.job)), secsDrawn: seen.filter(x => x === secs).length,
                compact: e ? wodProductionStripLayout(e, () => 10, true).parts.map(p => p.kind + (p.text ? ':' + p.text : '')) : null };
        }, town);

        // ---- the line waits for money, then goes on; it goes before repeat training
        res.wait = await page.evaluate(t => {
            const c = gameData.cities.find(c => c.q === t.q && c.r === t.r);
            wodSetRepeatTraining(c, 'light', 1);
            gameData.money = 0;
            return { line: wodTrainQueueAt(c, 1).map(o => o.mode) };
        }, town);
        await step(17);
        Object.assign(res.wait, await page.evaluate(t => {
            const c = gameData.cities.find(c => c.q === t.q && c.r === t.r);
            _infoCardUiThrottle.s = null; syncInfoCardPanel();
            return { jobWhilePoor: wodCityProductionJob(c)?.mode || null, lineWhilePoor: wodTrainQueueAt(c, 1).length,
                why: document.querySelector('#infoCard .info-queue-wait')?.textContent || null };
        }, town));
        await page.screenshot({ path: path.join(OUT, 'waiting-for-money.png') });
        await page.evaluate(() => { gameData.money = 50000; });
        await step(1);
        Object.assign(res.wait, await page.evaluate(t => {
            const c = gameData.cities.find(c => c.q === t.q && c.r === t.r);
            const out = { jobAfter: wodCityProductionJob(c)?.mode || null, lineAfter: wodTrainQueueAt(c, 1).map(o => o.mode) };
            wodSetRepeatTraining(c, null, 1);
            return out;
        }, town));
        // ---- a lost town drops its line
        res.lost = await page.evaluate(t => {
            const c = gameData.cities.find(c => c.q === t.q && c.r === t.r), was = c.owner;
            c.owner = 2; gameData._repeatAt = -1e9; wodStepRepeatTraining();
            const left = (gameData.trainQueue || []).filter(o => o.key === t.key && o.owner === 1).length;
            c.owner = was;
            return left;
        }, town);

        // ---- multiplayer: the host runs a guest's line commands for that seat only
        res.host = await page.evaluate(() => {
            const theirs = gameData.cities.find(c => c.owner === 2 && c.id), mine = gameData.cities.find(c => c.owner === 1 && c.id), was = gameData.mp;
            gameData.mp = { enabled: true, isHost: true, allReady: true, humanSlots: [1, 2], eliminatedSlots: [] };
            const send = cmd => wodMpHostHandleRemoteCmd({ detail: { fromSlot: 2, cmd } });
            const line = (c, o) => wodTrainQueueAt(c, o).map(x => x.mode);
            const out = {};
            send({ kind: 'queue', mode: 'light', cq: theirs.q, cr: theirs.r });
            send({ kind: 'queue', mode: 'castle', cq: theirs.q, cr: theirs.r });
            send({ kind: 'queue', mode: 'light', cq: mine.q, cr: mine.r });
            out.queued = line(theirs, 2); out.mineUntouched = line(mine, 2).length + line(mine, 1).length;
            send({ kind: 'unqueue', cq: theirs.q, cr: theirs.r, i: 0 });
            out.unqueued = line(theirs, 2);
            // (a guest's second click before its first order showed: the town is training, so the order waits)
            gameData.constructionJobs.push({ mode: 'light', owner: 2, remaining: 10, total: 15, cq: theirs.q, cr: theirs.r, x: theirs.x, y: theirs.y });
            gameData.aiMoneyByOwner = Object.assign(gameData.aiMoneyByOwner || {}, { 2: 50000 });
            send({ kind: 'build', mode: 'light', cq: theirs.q, cr: theirs.r });
            out.buildQueued = line(theirs, 2);
            gameData.constructionJobs = gameData.constructionJobs.filter(j => j.owner !== 2 || j.cq !== theirs.q || j.cr !== theirs.r);
            gameData.trainQueue = (gameData.trainQueue || []).filter(o => o.owner !== 2);
            gameData.mp = was;
            return out;
        });

        // ---- the yellow circles: free towns that can train it, and busy towns with room in their line
        const reset = () => page.evaluate(() => {
            gameData.trainQueue = []; gameData.repeatTrain = []; gameData.constructionJobs = (gameData.constructionJobs || []).filter(j => j.owner !== 1);
            gameData.money = 50000; gameData.manpower = 50000; gameData.lumberByOwner = Object.assign(gameData.lumberByOwner || {}, { 1: 5000 });
            exitBuildPlacementMode(); wodClearBanners();
        });
        await reset();
        res.circles = await page.evaluate(() => {
            const [busy, full] = gameData.cities.filter(c => c.owner === 1 && c.id && cityEligibleForBuildPlacementForOwner(c, 'light', 1));
            const rings = [], arc = CanvasRenderingContext2D.prototype.arc;
            const ringed = c => rings.includes(c.x + ',' + c.y);
            const look = () => { rings.length = 0; CanvasRenderingContext2D.prototype.arc = function(x, y, r, ...a) { if(r === 40) rings.push(x + ',' + y); return arc.call(this, x, y, r, ...a); };
                try { draw(); } finally { CanvasRenderingContext2D.prototype.arc = arc; } };
            buyUnit('light'); look();
            const free = ringed(busy) && ringed(full);
            exitBuildPlacementMode();
            gameData.constructionJobs.push({ mode: 'light', owner: 1, remaining: 10, total: 15, cq: busy.q, cr: busy.r, x: busy.x, y: busy.y });
            gameData.constructionJobs.push({ mode: 'light', owner: 1, remaining: 10, total: 15, cq: full.q, cr: full.r, x: full.x, y: full.y });
            for(let i = 0; i < 5; i++) gameData.trainQueue.push({ key: wodRepeatKeyOf(full), owner: 1, mode: 'light' });
            buyUnit('light'); look();
            const out = { busy: ringed(busy), full: ringed(full), free, names: [busy.name, full.name] };
            exitBuildPlacementMode();
            return out;
        });
        await reset();

        // ---- buildings join the line: from the map, and from the Cities panel
        res.build = await page.evaluate(() => {
            const out = {};
            const t = gameData.cities.find(c => c.owner === 1 && c.id && !c.hasFactory && !c.hasFarm && cityEligibleForBuildPlacementForOwner(c, 'light', 1));
            window.__bt = t;
            gameData.buildMode = 'light'; tryApplyBuildPlacementAtCity(t);
            out.job = wodCityProductionJob(t)?.mode;
            beginFactoryBuild(); out.picking = gameData.buildMode;
            tryApplyBuildPlacementAtCity(t);
            out.line = wodTrainQueueAt(t, 1).map(o => o.mode);
            // (armor waits behind the factory; a second factory is refused)
            gameData.buildMode = 'heavy'; tryApplyBuildPlacementAtCity(t);
            out.withArmor = wodTrainQueueAt(t, 1).map(o => o.mode);
            out.secondFactory = wodTrainQueueError(t, 'factory', 1);
            out.takesFactory = wodPlaceTakesOrder(t, 'factory', 1);
            out.takesFarm = wodPlaceTakesOrder(t, 'farm', 1);
            exitBuildPlacementMode();
            return out;
        });
        await page.evaluate(() => toggleWodCitiesPanel(true));
        await page.waitForTimeout(300);
        res.build.panelFarm = await page.evaluate(() => {
            const b = document.querySelector('#citiesChartWrap .cities-row[data-city-id="' + window.__bt.id + '"] [data-mode="farm"]');
            return b ? { disabled: b.disabled } : null;
        });
        await page.locator('#citiesChartWrap .cities-row[data-city-id="' + (await page.evaluate(() => window.__bt.id)) + '"] [data-mode="farm"]').click();
        res.build.afterPanel = await page.evaluate(() => wodTrainQueueAt(window.__bt, 1).map(o => o.mode));
        // (the row shows the town's orders, the price in money and bricks, and the list has a header and a totals strip)
        res.build.panelRow = await page.evaluate(() => {
            const row = document.querySelector('#citiesChartWrap .cities-row[data-city-id="' + window.__bt.id + '"]');
            return { orders: [...row.querySelectorAll('.cities-order')].map(o => o.textContent), farmBtn: !!row.querySelector('[data-mode="farm"]'),
                cost: row.querySelector('[data-mode="harbor"] .cities-build-cost')?.textContent || null,
                head: [...document.querySelectorAll('#citiesChartWrap thead th')].map(th => th.textContent),
                sum: [...document.querySelectorAll('#citiesChartWrap .cities-sum > span')].map(s => s.textContent) };
        });
        // (while it is open the list redraws itself every second)
        await page.evaluate(() => { const j = wodCityProductionJob(window.__bt); if(j) j.remaining = 40.4; });
        await page.waitForTimeout(1600);
        res.build.panelLive = await page.evaluate(() => document.querySelector('#citiesChartWrap .cities-row[data-city-id="' + window.__bt.id + '"] .cities-order--now')?.textContent || null);
        await page.evaluate(() => { if(typeof toggleWodCitiesPanel === 'function') toggleWodCitiesPanel(); });
        // (the first order waits for its bricks once the town is free, and the card says so)
        await page.evaluate(() => {
            gameData.constructionJobs = gameData.constructionJobs.filter(j => !(j.cq === window.__bt.q && j.cr === window.__bt.r));
            gameData.lumberByOwner[1] = 0; gameData._repeatAt = -1e9; wodStepRepeatTraining();
            wodFocusOwnedCityFromList(window.__bt.id); _infoCardUiThrottle.s = null; syncInfoCardPanel();
        });
        await page.waitForTimeout(200);
        res.build.wait = await page.evaluate(() => ({ job: wodCityProductionJob(window.__bt)?.mode || null, why: document.querySelector('#infoCard .info-queue-wait')?.textContent || null }));
        await page.screenshot({ path: path.join(OUT, 'building-line.png') });
        await page.evaluate(() => { gameData.lumberByOwner[1] = 5000; gameData._repeatAt = -1e9; wodStepRepeatTraining(); });
        res.build.started = await page.evaluate(() => ({ job: wodCityProductionJob(window.__bt)?.mode || null, line: wodTrainQueueAt(window.__bt, 1).map(o => o.mode) }));
        await reset();

        // ---- Shift on a unit card orders 5 at the next town clicked
        await page.keyboard.press('KeyU');
        await page.waitForTimeout(200);
        const card = page.locator('.wod-prod-grid .build-btn[data-production-mode="light"]').filter({ visible: true }).first();
        await card.click({ modifiers: ['Shift'] });
        res.batch = await page.evaluate(() => ({ batch: wodPickBatch, mode: gameData.buildMode, bar: document.querySelector('#wodTrainPick .wod-train-pick-text')?.textContent }));
        await page.screenshot({ path: path.join(OUT, 'batch-pick.png'), clip: { x: 260, y: 0, width: 920, height: 200 } });
        Object.assign(res.batch, await page.evaluate(() => {
            const t = gameData.cities.find(c => c.owner === 1 && c.id && cityEligibleForBuildPlacementForOwner(c, 'light', 1)), money0 = gameData.money;
            const notes = [], note = window.showNotification;
            window.showNotification = (msg, ...rest) => { notes.push(String(msg)); return note(msg, ...rest); };
            gameData._resourcePops = [];
            try { tryApplyBuildPlacementAtCity(t); } finally { window.showNotification = note; }
            const pops = (gameData._resourcePops || []).filter(p => p.place === t).map(p => p.text + (p.sub ? ' / ' + p.sub : ''));
            return { job: wodCityProductionJob(t)?.mode, line: wodTrainQueueAt(t, 1).length, paid: money0 - gameData.money, cost: getUnitCost('light').money, note: notes.join(' | '), pops, closed: gameData.buildMode === null, name: t.name };
        }));
        await reset();
        // (money for 3: three, the first at once)
        res.batch3 = await page.evaluate(() => {
            gameData.money = getUnitCost('light').money * 3 + 10;
            const t = gameData.cities.find(c => c.owner === 1 && c.id && cityEligibleForBuildPlacementForOwner(c, 'light', 1));
            const notes = [], note = window.showNotification;
            window.showNotification = (msg, ...rest) => { notes.push(String(msg)); return note(msg, ...rest); };
            gameData._resourcePops = [];
            try { enterBuildPlacementMode('light'); wodPickBatch = 5; tryApplyBuildPlacementAtCity(t); } finally { window.showNotification = note; }
            const pops = (gameData._resourcePops || []).filter(p => p.place === t).map(p => p.text + (p.sub ? ' / ' + p.sub : ''));
            return { job: wodCityProductionJob(t)?.mode, line: wodTrainQueueAt(t, 1).length, note: notes.join(' | '), pops, name: t.name };
        });
        await reset();
        // (Shift with the unit's key does the same; the key alone does not)
        await page.mouse.move(700, 450);
        await page.keyboard.press('Shift+KeyQ');
        res.batchKey = await page.evaluate(() => ({ batch: wodPickBatch, mode: gameData.buildMode }));
        await page.keyboard.press('Escape');
        await page.evaluate(() => exitBuildPlacementMode());
        await page.keyboard.press('KeyQ');
        res.batchKey.plain = await page.evaluate(() => ({ batch: wodPickBatch, mode: gameData.buildMode }));
        await reset();
        await page.keyboard.press('KeyU');

        // ---- seeing the lines: notes, strips, the cards, the pick label, ×1 and ×5
        await reset();
        res.see = await page.evaluate(() => {
            const o = {}, notes = [], note = window.showNotification;
            window.showNotification = (msg, ...rest) => { notes.push(String(msg)); return note(msg, ...rest); };
            const towns = gameData.cities.filter(c => c.owner === 1 && c.id && cityEligibleForBuildPlacementForOwner(c, 'light', 1)), [a, b] = towns;
            const popsAt = t => (gameData._resourcePops || []).filter(p => p.place === t).map(p => p.text + (p.sub ? ' / ' + p.sub : ''));
            gameData._resourcePops = [];
            try {
                // the label before a click: a free town starts it, a busy one says how many it waits behind
                enterBuildPlacementMode('light');
                o.previewFree = wodPickPreview(a, 'light', 1);
                tryApplyBuildPlacementAtCity(a);                       // starts at once
                enterBuildPlacementMode('light');
                o.previewBusy = wodPickPreview(a, 'light', 1);
                tryApplyBuildPlacementAtCity(a);                       // joins the line
                enterBuildPlacementMode('light');
                o.previewBusy2 = wodPickPreview(a, 'light', 1).text;
                wodPickBatch = 5;
                o.previewBatch = wodPickPreview(a, 'light', 1);
                wodPickBatch = 0; exitBuildPlacementMode();
                o.notes = notes.slice();
                o.pops = popsAt(a);
                // a factory waiting behind it, and the other town keeping on training
                wodAddTrainOrder(a, 'factory', 1);
                if(!Array.isArray(gameData.repeatTrain)) gameData.repeatTrain = [];
                if(b) gameData.repeatTrain.push({ key: wodRepeatKeyOf(b), owner: 1, mode: 'light' });
                const d = wodProductionStripData(), ea = d.list.find(e => e.place === a), eb = b && d.list.find(e => e.place === b);
                o.stripA = { job: ea && ea.job && ea.job.mode, line: ea && ea.line, parts: ea && wodProductionStripLayout(ea, () => 12).parts.map(p => p.kind) };
                o.stripB = eb ? { job: eb.job, repeat: eb.repeat, paused: wodProductionStripLayout(eb, () => 12).paused } : null;
                // a full line: the label says so, in red
                for(let i = wodTrainQueueAt(a, 1).length; i < WOD_TRAIN_QUEUE_MAX; i++) wodAddTrainOrder(a, 'light', 1);
                enterBuildPlacementMode('light');
                o.previewFull = wodPickPreview(a, 'light', 1);
                wodRepeatPick = true; o.previewRepeat = wodPickPreview(a, 'light', 1).text; wodRepeatPick = false;
                exitBuildPlacementMode();
                // the label is drawn over the town under the pointer
                enterBuildPlacementMode('light');
                const z = gameData.camera.zoom, r = canvas.getBoundingClientRect();
                gameData.camera.x = a.x * z - canvas.clientWidth / 2; gameData.camera.y = a.y * z - canvas.clientHeight / 2;
                wodPickPointer = { x: r.left + canvas.clientWidth / 2, y: r.top + canvas.clientHeight / 2 };
                const seen = [], f = CanvasRenderingContext2D.prototype.fillText;
                CanvasRenderingContext2D.prototype.fillText = function(x, ...rest) { seen.push(String(x)); return f.call(this, x, ...rest); };
                try { draw(); } finally { CanvasRenderingContext2D.prototype.fillText = f; }
                o.labelDrawn = seen.includes(o.previewFull.text);
                exitBuildPlacementMode();
            } finally { window.showNotification = note; }
            return o;
        });
        // the cards count them; a right-click cancels the last one waiting
        await page.keyboard.press('KeyU');
        await page.waitForTimeout(400);
        res.see.cards = await page.evaluate(() => {
            wodSyncProductionCardCounts();
            const at = m => document.querySelector('#wodPcProdRoot .wod-prod-grid .build-btn[data-production-mode="' + m + '"]');
            const read = m => { const b = at(m), c = b && b.querySelector(':scope > .production-count'); return c ? { n: +c.textContent, tip: c.title, bar: !!b.querySelector(':scope > .production-progress'), making: b.classList.contains('is-making') } : null; };
            return { light: read('light'), heavy: read('heavy'), lights: (gameData.constructionJobs || []).filter(j => j.owner === 1 && j.mode === 'light').length + (gameData.trainQueue || []).filter(q => q.owner === 1 && q.mode === 'light').length };
        });
        await page.screenshot({ path: path.join(OUT, 'card-counts.png'), clip: { x: 0, y: 700, width: 1440, height: 200 } });
        const lightCard = page.locator('#wodPcProdRoot .wod-prod-grid .build-btn[data-production-mode="light"]').filter({ visible: true }).first();
        res.see.beforeCancel = await page.evaluate(() => (gameData.trainQueue || []).filter(q => q.owner === 1).map(q => q.mode));
        await lightCard.click({ button: 'right' });
        res.see.afterCancel = await page.evaluate(() => (gameData.trainQueue || []).filter(q => q.owner === 1).map(q => q.mode));
        res.see.cancelPop = await page.evaluate(() => (gameData._resourcePops || []).map(p => p.text).filter(t => /^−/.test(t)));
        res.see.cancelNone = await page.evaluate(() => wodCancelNewestOrder('mountaineer'));
        // ×1 and ×5 on the pick bar
        await lightCard.click();
        await page.locator('#wodTrainPick [data-pick-n="5"]').click();
        res.see.five = await page.evaluate(() => ({ batch: wodPickBatch, bar: document.querySelector('#wodTrainPick .wod-train-pick-text').textContent, pressed: document.querySelector('#wodTrainPick [data-pick-n="5"]').getAttribute('aria-pressed'), mode: gameData.buildMode }));
        await page.screenshot({ path: path.join(OUT, 'pick-five.png'), clip: { x: 260, y: 80, width: 920, height: 120 } });
        await page.locator('#wodTrainPick [data-pick-n="1"]').click();
        res.see.one = await page.evaluate(() => ({ batch: wodPickBatch, pressed: document.querySelector('#wodTrainPick [data-pick-n="1"]').getAttribute('aria-pressed') }));
        // (a short note such as "Marching" gives way when a pick starts, and while you pick, banners let clicks through)
        await reset();
        res.see.through = await page.evaluate(() => {
            showNotification('Marching', 'info', { at: { x: 0, y: 0 }, quick: true });
            wodBannerTick();
            const before = wodBanners.cur ? wodBanners.cur.item.msg : null;
            buyUnit('light');
            const stack = document.getElementById('wodToastStack');
            const o = { before, after: wodBanners.cur ? wodBanners.cur.item.msg : null, through: !!stack && stack.classList.contains('is-click-through') };
            exitBuildPlacementMode();
            o.afterExit = !!stack && stack.classList.contains('is-click-through');
            return o;
        });
        await reset();
        await page.keyboard.press('KeyU');

        // ---- groups: Shift and a number saves or adds, Ctrl replaces, the number selects, twice moves the camera there
        await page.evaluate(() => {
            const own = gameData.entities.filter(u => u.owner === 1 && u.hp > 0 && u.type !== 'convoy' && !wodIsNavalUnit(u));
            window.__own = own.slice(0, 3);
            const sel = units => { gameData.selection.forEach(u => { u.selected = false; }); gameData.selection = units.slice(); units.forEach(u => { u.selected = true; }); };
            window.__sel = sel;
            gameData.controlGroups = {};
            sel(window.__own.slice(0, 2));
        });
        await page.mouse.move(700, 450);
        await page.keyboard.down('Shift'); await page.keyboard.press('Digit1'); await page.keyboard.up('Shift');
        res.groups = await page.evaluate(() => ({ saved: (gameData.controlGroups[1] || []).length }));
        await page.evaluate(() => window.__sel([window.__own[2]]));
        await page.keyboard.down('Shift'); await page.keyboard.press('Digit1'); await page.keyboard.up('Shift');
        await page.keyboard.down('Control'); await page.keyboard.press('Digit2'); await page.keyboard.up('Control');
        Object.assign(res.groups, await page.evaluate(() => ({ added: (gameData.controlGroups[1] || []).length, two: (gameData.controlGroups[2] || []).length })));
        await page.evaluate(() => window.__sel([window.__own[0]]));
        await page.keyboard.down('Control'); await page.keyboard.press('Digit2'); await page.keyboard.up('Control');
        Object.assign(res.groups, await page.evaluate(() => {
            const g2 = gameData.controlGroups[2] || [];
            window.__sel([]);
            // (the camera far from the group before the double press)
            gameData.camera.x = -5000; gameData.camera.y = -5000;
            return { replaced: g2.length === 1 && g2[0] === window.__own[0].uid };
        }));
        await page.keyboard.press('Digit1');
        Object.assign(res.groups, await page.evaluate(() => ({ selected: gameData.selection.length, camAfterOne: gameData.camera.x === -5000 })));
        await page.keyboard.press('Digit1');
        res.groups.centered = await page.evaluate(() => {
            const z = gameData.camera.zoom, cx = (gameData.camera.x + canvas.clientWidth / 2) / z, cy = (gameData.camera.y + canvas.clientHeight / 2) / z;
            const g = gameData.selection, mx = g.reduce((s, u) => s + u.x, 0) / g.length, my = g.reduce((s, u) => s + u.y, 0) / g.length;
            return Math.round(Math.hypot(cx - mx, cy - my));
        });
        // (a slow second press only selects)
        await page.evaluate(() => { gameData.camera.x = -5000; });
        await page.waitForTimeout(600);
        await page.keyboard.press('Digit1');
        res.groups.slowKeepsCamera = await page.evaluate(() => gameData.camera.x === -5000);
        await page.evaluate(() => { wodRefreshCommandHud(true); draw(); });
        res.groups.bar = await page.evaluate(() => document.querySelector('#wodCommandHud .command-hint--desktop')?.textContent);
        await page.screenshot({ path: path.join(OUT, 'groups-bar.png') });
        res.errors = errs.all();
    } finally { await browser.close(); await close(); }
    console.log(JSON.stringify(res, null, 1));

    const p = res.place;
    assert.equal(p.hint, 'Hold Shift to place more orders.', 'the pick bar names Shift');
    assert.equal(p.job, 'light', 'the first order starts at once');
    assert.equal(p.stillPicking, true, 'Shift keeps the pick open');
    assert.deepEqual(p.line, ['light', 'mountaineer', 'light', 'light', 'light'], 'the next five orders wait in the town\'s line, in order');
    assert.match(p.full, /The line is full: 5 orders are waiting there\./, 'a sixth order is refused, and the note says why');
    assert.equal(p.lineAfterFull, 5);
    assert.equal(p.paid, p.cost, 'only the order that started was paid for');
    assert.equal(p.closed, true, 'without Shift the pick closes after the order');
    assert.deepEqual(res.card, ['Infantry×', 'Mountaineers×', 'Infantry×', 'Infantry×', 'Infantry×'], 'the town\'s card lists the line');
    assert.deepEqual(res.afterCancel, ['light', 'light', 'light', 'light'], 'clicking an order on the card cancels it');
    assert.equal(res.badge.job, 'light', 'the strip over the town shows its job');
    assert.equal(res.badge.line.length, 4, 'and the orders waiting in its line');
    assert.ok(res.badge.skipsClock && res.badge.secsDrawn === 1, 'its seconds are drawn once, in the strip, not in a clock beside the town ' + JSON.stringify(res.badge));
    assert.deepEqual(res.badge.compact, ['job', 'secs:+4'], 'zoomed far out the strip is the ring and "+4"');
    const w = res.wait;
    assert.equal(w.jobWhilePoor, null, 'with no money the free town waits');
    assert.equal(w.lineWhilePoor, 4, 'and keeps its line');
    assert.equal(w.why, 'Waiting for money.', 'the card says why the line waits');
    assert.equal(w.jobAfter, 'light', 'once the money comes the line goes on');
    assert.equal(w.lineAfter.length, 3, 'its first order started, before repeat training');
    assert.equal(res.lost, 0, 'a lost town drops its line');
    const h = res.host;
    assert.deepEqual(h.queued, ['light'], 'the host queues a guest\'s order at its own town, and ignores nonsense');
    assert.equal(h.mineUntouched, 0, 'a guest cannot queue at someone else\'s town');
    assert.deepEqual(h.unqueued, [], 'the host cancels a guest\'s order');
    assert.deepEqual(h.buildQueued, ['light'], 'a guest\'s train order for a town that is already training joins its line');
    const c = res.circles;
    assert.deepEqual({ busy: c.busy, full: c.full, free: c.free }, { busy: true, full: false, free: true }, 'circled: free towns and busy towns with room in their line, not a full line ' + JSON.stringify(c));
    const b = res.build;
    assert.equal(b.job, 'light');
    assert.equal(b.picking, 'factory', 'a factory can be picked while the town trains');
    assert.deepEqual(b.line, ['factory'], 'the factory joins the busy town\'s line');
    assert.deepEqual(b.withArmor, ['factory', 'heavy'], 'armor can wait behind the factory');
    assert.equal(b.secondFactory, 'This building is already on its way here.', 'one factory in a line at most');
    assert.equal(b.takesFactory, false);
    assert.equal(b.takesFarm, true, 'a granary can still join');
    assert.deepEqual(b.panelFarm, { disabled: false }, 'the Cities panel offers the granary for a busy town');
    assert.deepEqual(b.afterPanel, ['factory', 'heavy', 'farm'], 'the Cities panel button adds it to the line');
    assert(/^Infantry · \d+s$/.test(b.panelRow.orders[0]) && b.panelRow.orders[1] === 'Next: Factory, Armor, Granary', 'the Cities row lists what the town makes and its line ' + JSON.stringify(b.panelRow.orders));
    assert(!b.panelRow.farmBtn, 'a granary in the line takes its build button away');
    assert(/^\$[\d,]+ · \d+ bricks$/.test(b.panelRow.cost || ''), 'build buttons show money and bricks ' + b.panelRow.cost);
    assert.deepEqual(b.panelRow.head, ['City', 'Money', 'Manpower', 'Buildings', 'Orders', 'Build'], 'Cities columns');
    assert(['Towns', 'Money', 'Manpower', 'Bricks', 'Factories', 'Docks', 'Deposits worked'].every(k => b.panelRow.sum.includes(k)), 'Cities totals strip ' + b.panelRow.sum);
    assert(/^Infantry · (3\d|40|41)s$/.test(b.panelLive || ''), 'the open Cities list redraws its countdown ' + b.panelLive);
    assert.deepEqual(b.wait, { job: null, why: 'Waiting for bricks.' }, 'a building waits for its bricks, and the card says so');
    assert.deepEqual(b.started, { job: 'factory', line: ['heavy', 'farm'] }, 'with the bricks there the factory starts');
    const bt = res.batch;
    assert.deepEqual({ batch: bt.batch, mode: bt.mode }, { batch: 5, mode: 'light' }, 'Shift on the Infantry card picks 5');
    assert.equal(bt.bar, 'Click one of your towns to order Infantry × 5.');
    assert.equal(bt.job, 'light', 'the first starts at once');
    assert.equal(bt.line, 4, 'and four wait');
    assert.equal(bt.paid, bt.cost, 'only the first is paid for now');
    assert.equal(bt.note, '', 'no message at the top');
    assert.deepEqual(bt.pops, ['+5 Infantry'], 'a note rises from the town');
    assert.equal(bt.closed, true);
    assert.deepEqual({ job: res.batch3.job, line: res.batch3.line }, { job: 'light', line: 2 }, 'money for 3: three orders');
    assert.equal(res.batch3.note, '');
    assert.deepEqual(res.batch3.pops, ['+3 Infantry / As many as you can afford'], 'the note says why only 3');
    assert.deepEqual(res.batchKey, { batch: 5, mode: 'light', plain: { batch: 0, mode: 'light' } }, 'Shift with the Infantry key picks 5, the key alone 1');
    const v = res.see;
    assert.deepEqual(v.previewFree, { text: 'Starts now', note: '', tone: 'go' }, 'over a free town: it starts now');
    assert.equal(v.previewBusy.tone, 'wait');
    assert.match(v.previewBusy.text, /^Waits behind one order, about \d+ s$/, 'over a busy town: how many it waits behind and about how long');
    assert.match(v.previewBusy2, /^Waits behind 2 orders, about \d+ s$/);
    assert.equal(v.previewBatch.note, '4 orders, as many as the line has room for', 'with ×5 the label says how many, and why fewer');
    assert.equal(v.previewFull.tone, 'no');
    assert.equal(v.previewFull.text, 'The line is full: 5 orders are waiting there.');
    assert.equal(v.previewRepeat, 'Keeps training here');
    assert.ok(v.labelDrawn, 'the label is drawn over the town under the pointer');
    assert.deepEqual(v.notes, [], 'no message at the top for an order, at a free town or in a line');
    assert.deepEqual(v.pops, ['+1 Infantry', '+1 Infantry'], 'a note rises from the town for each');
    assert.deepEqual({ job: v.stripA.job, line: v.stripA.line }, { job: 'light', line: ['light', 'factory'] }, 'the strip shows the job and the line, buildings too');
    assert.deepEqual(v.stripA.parts, ['job', 'secs', 'bar', 'wait', 'wait']);
    if(v.stripB) assert.deepEqual(v.stripB, { job: null, repeat: 'light', paused: true }, 'a town that keeps training but is not training now shows the pause sign and the loop');
    assert.ok(v.cards.light && v.cards.light.n === v.cards.lights && v.cards.light.bar && v.cards.light.making, 'the Infantry card counts every Infantry order, with its bar ' + JSON.stringify(v.cards));
    assert.match(v.cards.light.tip, /^\d+ being made and \d+ waiting in line\. Right-click the card to cancel the last one waiting\.$/);
    assert.equal(v.cards.heavy, null, 'a card with nothing of its kind shows no number');
    const lastLight = v.beforeCancel.lastIndexOf('light');
    assert.deepEqual(v.afterCancel, v.beforeCancel.filter((m, i) => i !== lastLight), 'a right-click on the Infantry card cancels the last Infantry waiting');
    assert.deepEqual(v.cancelPop, ['−1 Infantry'], 'and a note says so');
    assert.equal(v.cancelNone, false, 'nothing to cancel: nothing happens');
    assert.deepEqual(v.five, { batch: 5, bar: 'Click one of your towns to order Infantry × 5.', pressed: 'true', mode: 'light' }, '×5 on the pick bar orders 5');
    assert.deepEqual(v.one, { batch: 0, pressed: 'true' }, '×1 goes back to one');
    assert.deepEqual(v.through, { before: 'Marching', after: null, through: true, afterExit: false }, 'a short note gives way when a pick starts, and banners let clicks through only while picking');
    const g = res.groups;
    assert.equal(g.saved, 2, 'Shift and 1 saves group 1');
    assert.equal(g.added, 3, 'Shift and 1 again adds to group 1');
    assert.equal(g.two, 1, 'Ctrl and 2 saves group 2');
    assert.equal(g.replaced, true, 'Ctrl and 2 again replaces group 2');
    assert.equal(g.selected, 3, '1 selects group 1');
    assert.equal(g.camAfterOne, true, 'one press leaves the camera where it is');
    assert.ok(g.centered < 5, 'pressing 1 twice moves the camera to the group: ' + g.centered + ' px off');
    assert.equal(g.slowKeepsCamera, true, 'a slow second press only selects');
    assert.equal(g.bar, 'Groups · Shift + number to save · number to select');
    assert.deepEqual(res.errors, [], 'no page errors');
    console.log('verify-train-queue: OK');
})().catch(e => { console.error(e); process.exitCode = 1; });
