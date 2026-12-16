'use strict';
// The guided tutorial played from start to finish the way its panel tells a new player to (2026-12-14):
//  - every reading step is short (no step over 90 words)
//  - "Look around" moves on after one wheel turn, even toward you when the map is already zoomed out as far as it goes
//  - the unit card step reads right for a group, which the step before suggests selecting
//  - the player has the lumber for the factory AND the mine the steps ask for, one after the other (before, the mine step
//    stood for minutes at "not enough lumber")
//  - once troops reach Redwater, the panel circles an enemy regiment still holding part of the town and says to attack it
//    (the enemy's AI is off, so a defender just out of range never stepped up and the town never fell), then circles the
//    streets still to take, however many are left
//  - Ironhold starts with two defenders, three fresh regiments join the player for the last step, and following the
//    hints wins the battle and records the tutorial as done
//  - recruit, queue, factory and mine played with real clicks on the cards and on the map (2026-12-15): Infantry on a
//    circled town; Shift held on the Infantry card, then a click on the town that is training, lines up as many as the
//    manpower pays for, up to 5 (the pick bar says 5, the note says why fewer, the town's card lists them); the factory:
//    both towns are circled (Millbrook's line has room), Fort Dawn is free and starts it; the mine is still affordable
//    after all that; the groups step: Shift and 1 saves the selected regiments as group 1, and 1 selects them again
//  - orders before the money and the Cities list (2026-12-16), with real clicks: after the factory and the mine the
//    salt works the next step asks for can't be paid yet, so it is placed anyway and waits as a ghost (the reading step
//    after it says so); then the Cities button, Infantry in a town's Train row (the panel stays over the list and circles
//    it) and Back to game
//  - play stats: the step a player is on is kept while the tutorial runs and dropped when it is won; leaving it unfinished
//    sends tutorial_quit with the step and how (Skip tutorial, quit to the menu, or a game closed mid-tutorial, sent at
//    the next start when it could not go as the game closed)
const H = require('./lib/harness'), assert = require('assert/strict'), path = require('path');
const OUT = H.outDir('verify-tutorial');
const WOD_PRICE_FARMSTEAD_TEST = 2000; // a salt works (js/resources.js WOD_PRICE_FARMSTEAD)
const STEP = `(s => { for(let i = 0; i < s / .05; i++) { wodBeginSimPfBudget(8); gameData._wodPfFrameActive = true; try { update(.05); } finally { gameData._wodPfFrameActive = false; } wodDrainAiMoveQueue(); if(i % 10 === 0 && wodTutorial) wodTutorialTick(wodTutorial); } })`;

(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = H.collectErrors(page);
    const id = () => page.evaluate(() => wodTutorial && wodTutorial.steps[wodTutorial.index] ? wodTutorial.steps[wodTutorial.index].id : null);
    const next = async want => { await page.evaluate(() => wodTutorialNext()); assert.equal(await id(), want); };
    try {
        await H.gotoAutostart(page, url);
        await H.closeChangelog(page);
        await page.evaluate(() => { wodHideMissionPopup(); gameData._campaignRun = null; returnToMenu(); setTimeout(wodStartTutorial, 50); });
        await page.waitForFunction(() => gameState === 'PLAYING' && wodTutorial && wodTutorial.ready, null, { timeout: 120000 });
        // (the game's own frame loop stops: the test steps the battle itself; the tutorial's checks run in STEP)
        await page.evaluate(s => { cancelAnimationFrame(animationFrameId); window.__STEP = eval(s); }, STEP);

        // ---- the start: short steps, enough lumber, two in Ironhold
        const start = await page.evaluate(() => {
            const t = wodTutorial, iron = wodTutorialTown('iron');
            const words = t.steps.map(s => { const txt = typeof s.text === 'function' ? s.text(t) : s.text; return [s.id, txt.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length]; });
            return {
                words, lumber: Math.round(wodPlayerLumber(1)),
                iron: gameData.entities.filter(u => u.owner === 2 && u.hp > 0 && u.type !== 'convoy' && Math.hypot(u.x - iron.x, u.y - iron.y) < 3 * 27).length,
                own: wodTutorialOwnArmy().length,
                folded: ['terrainKey', 'wodLayers'].filter(id => document.getElementById(id).classList.contains('collapsed')),
            };
        });
        console.log('start', JSON.stringify(start));
        for(const [step, n] of start.words) assert.ok(n <= 90, 'the ' + step + ' step is short enough to read: ' + n + ' words');
        assert.ok(start.lumber >= 900, 'lumber for the factory and the mine: ' + start.lumber);
        assert.equal(start.iron, 2, 'Ironhold starts with two defenders');
        assert.equal(start.own, 4);
        assert.deepEqual(start.folded, ['terrainKey', 'wodLayers'], 'the Map Key and Layers panels start folded');

        // ---- Look around: one wheel turn toward you, with the map already zoomed out as far as it goes
        await next('camera');
        const cam = await page.evaluate(() => {
            const z0 = gameData.camera.zoom, r = canvas.getBoundingClientRect();
            canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
            wodTutorialTick(wodTutorial);
            return { z0, z1: gameData.camera.zoom, step: wodTutorial.steps[wodTutorial.index].id };
        });
        console.log('camera', JSON.stringify(cam));
        assert.equal(cam.step, 'select', 'one wheel turn finishes Look around');

        // ---- select a group, the card, a move order to Millbrook and its capture
        const card = await page.evaluate(() => {
            gameData.selection = wodTutorialOwnArmy(); wodTutorialTick(wodTutorial);
            return { step: wodTutorial.steps[wodTutorial.index].id, text: document.getElementById('wodTutPanel').textContent };
        });
        assert.equal(card.step, 'card');
        assert.match(card.text, /This card shows what you have selected/, 'the card step fits a group too');
        await next('move');
        await page.evaluate(() => { gameData.selection = wodTutorialOwnArmy().slice(0, 3); issueMoveOrder(wodHexAt(-5, -4)); gameData.selection = []; wodTutorialTick(wodTutorial); });
        assert.equal(await id(), 'capture');
        // (the player follows the hints: attack the circled regiment; with none left, a regiment onto each street left)
        const follow = (k, stepId, secs = 360) => page.evaluate(([k, stepId, secs]) => {
            const seen = new Set();
            for(let i = 0; i < secs / 3 && wodTutorial.steps[wodTutorial.index].id === stepId && !wodTutorial.result; i++) {
                const town = wodTutorialTown(k), near = wodTutorialOwnArmy().filter(u => Math.hypot(u.x - town.x, u.y - town.y) < 6 * 27);
                const e = wodTutorialTownEnemy(k);
                wodTutorialRenderPanel(wodTutorial);
                const txt = document.getElementById('wodTutPanel').textContent;
                if(e) { seen.add('enemy'); wodSetPreferredTarget(1, near.map(u => u.uid), e.uid); }
                else {
                    const left = wodTutorialEnemyStreets(k);
                    // (as a player would: the nearest regiment to each circled street, sent again if it is not on its way
                    // there; before 2026-12-16 a regiment with an old order was never sent, and one street could stay the
                    // enemy's to the end)
                    if(left.length) { seen.add(/Almost there/.test(txt) ? 'streets' : 'streets without hint');
                        const used = new Set();
                        for(const h of left) {
                            const u = near.filter(u => !used.has(u)).sort((a, b) => Math.hypot(a.x - h.x, a.y - h.y) - Math.hypot(b.x - h.x, b.y - h.y))[0];
                            if(!u) break;
                            used.add(u);
                            if(!wodTutorialUnitHeadingNear(u, h, 0.5)) { gameData.selection = [u]; issueMoveOrder(h); }
                        }
                        gameData.selection = []; }
                }
                __STEP(3);
            }
            return { step: wodTutorial.steps[wodTutorial.index] && wodTutorial.steps[wodTutorial.index].id, result: wodTutorial.result || null, seen: [...seen],
                own: wodTutorialOwnArmy().length, enemies: gameData.entities.filter(u => u.owner === 2 && u.hp > 0 && u.type !== 'convoy').length,
                // (where the enemies left are, in cells from the town, for a run that does not win)
                left: gameData.entities.filter(u => u.owner === 2 && u.hp > 0 && u.type !== 'convoy').map(u => { const t = wodTutorialTown(k); return Math.round(Math.hypot(u.x - t.x, u.y - t.y) / 27 * 10) / 10 + (u.moraleBroken ? ' broken' : '') + (u.retreating ? ' retreating' : '') + ' hp' + Math.round(u.hp); }),
                streetsLeft: wodTutorialEnemyStreets(k).length,
                towns: gameData.cities.map(c => c.name + ':' + c.owner).join(' ') };
        }, [k, stepId, secs]);
        // (walking in usually takes Millbrook; a street the troops miss is circled, as at the other towns)
        const mill = await follow('mill', 'capture', 180);
        console.log('millbrook', JSON.stringify(mill));
        assert.equal(await id(), 'economy', 'walking into Millbrook takes it');

        // ---- recruit, then the factory and the mine one after the other
        await next('recruit');
        // (as a player: a card in the open menu, then the town on the map, brought to the middle of the screen)
        const tab = pane => page.locator('.wod-pc-prod-tab[data-wod-pc-pane="' + pane + '"]').click();
        const cardBtn = mode => page.locator('#wodPcProdRoot .wod-prod-grid .build-btn[data-production-mode="' + mode + '"]').filter({ visible: true }).first();
        const onMap = async (key, opts) => {
            const at = await page.evaluate(k => {
                const t = k === 'ore' || k === 'grain' ? wodTutorialSite(k) : wodTutorialTown(k), z = gameData.camera.zoom, r = canvas.getBoundingClientRect();
                gameData.camera.x = t.x * z - canvas.clientWidth / 2; gameData.camera.y = t.y * z - canvas.clientHeight / 2; draw();
                return { x: r.left + canvas.clientWidth / 2, y: r.top + canvas.clientHeight / 2 };
            }, key);
            await page.mouse.click(at.x, at.y, opts);
            await page.evaluate(() => wodTutorialTick(wodTutorial));
        };
        const step = () => id();
        const o = {};
        const millNow = () => page.evaluate(() => { const m = wodTutorialTown('mill'); return { job: wodCityProductionJob(m)?.mode || null, line: wodTrainQueueAt(m, 1).map(q => q.mode) }; });
        await tab('units');
        await cardBtn('light').click();
        await onMap('mill');
        o.afterRecruit = await step();
        // (the queue step: Shift held on the Infantry card, then Millbrook, which is training the first)
        await cardBtn('light').click({ modifiers: ['Shift'] });
        o.bar = await page.evaluate(() => document.querySelector('#wodTrainPick .wod-train-pick-text')?.textContent);
        o.canPay = await page.evaluate(() => Math.min(5, wodTrainAffordable('light', 1)));
        await page.evaluate(() => { const f = window.showNotification; window.__notes = []; window.showNotification = (m, ...a) => { window.__notes.push(m); return f(m, ...a); }; });
        await onMap('mill');
        o.mill = await millNow();
        // (no message at the top: a note rises from the town, its strip shows the line and the card counts the orders)
        Object.assign(o, await page.evaluate(() => {
            const m = wodTutorialTown('mill'), pop = (gameData._resourcePops || []).filter(p => /^\+\d+ Infantry/.test(p.text)).pop();
            const strip = wodProductionStripData().list.find(e => e.place === m);
            wodSyncProductionCardCounts();
            const open = !document.getElementById('wodPcProdRoot').classList.contains('wod-pc-collapsed');
            const badge = document.querySelector('#wodPcProdRoot .wod-prod-grid .build-btn[data-production-mode="light"] > .production-count');
            const lights = (gameData.constructionJobs || []).filter(j => j.owner === 1 && j.mode === 'light').length + (gameData.trainQueue || []).filter(q => q.owner === 1 && q.mode === 'light').length;
            return { pop: pop ? pop.text + (pop.sub ? ' / ' + pop.sub : '') : null, banner: window.__notes.filter(n => /Infantry/.test(n)),
                strip: strip ? { job: strip.job && strip.job.mode, line: strip.line } : null, badge: open ? (badge ? +badge.textContent : 0) : null, lights };
        }));
        o.afterQueue = await step();
        await page.evaluate(() => { const m = wodTutorialTown('mill'); gameData.selection.forEach(s => { s.selected = false; }); gameData.selection = [m]; m.selected = true; _infoCardUiThrottle.s = null; syncInfoCardPanel(); });
        o.card = await page.evaluate(() => [...document.querySelectorAll('#infoCard .info-queue-chip')].map(b => b.textContent));
        await page.screenshot({ path: path.join(OUT, 'queue-step.png') });
        await page.evaluate(() => { gameData.selection.forEach(s => { s.selected = false; }); gameData.selection = []; _infoCardUiThrottle.s = null; syncInfoCardPanel(); });
        // (the factory: both towns are circled, as Millbrook's line has room; Fort Dawn is free and starts it at once)
        await tab('structures');
        o.menuOpen = await page.evaluate(() => !document.getElementById('wodPcProdRoot').classList.contains('wod-pc-collapsed'));
        await cardBtn('factory').click();
        o.factoryCircles = await page.evaluate(() => ({ mill: wodPlaceTakesOrder(wodTutorialTown('mill'), 'factory', 1), dawn: wodPlaceTakesOrder(wodTutorialTown('dawn'), 'factory', 1) }));
        await onMap('dawn');
        o.dawnJob = await page.evaluate(() => wodCityProductionJob(wodTutorialTown('dawn'))?.mode || null);
        o.afterFactory = await step();
        Object.assign(o, await page.evaluate(() => ({ lumber: Math.round(wodPlayerLumber(1)), mineOk: wodHasLumberFor(1, 'mine') && wodPlayerTreasury(1) >= WOD_PRICE_MINE })));
        await cardBtn('mine').click();
        await onMap('ore');
        Object.assign(o, await page.evaluate(() => ({ placed: !!wodTutorialPlayerJob('mine') || !!wodTutorialSite('ore')?.built, afterMine: wodTutorial.steps[wodTutorial.index].id })));
        // (the salt works: short of money after the factory and the mine, so it is placed anyway and waits)
        Object.assign(o, await page.evaluate(() => ({ saltMoney: Math.round(wodPlayerTreasury(1)), saltBricks: Math.round(wodPlayerLumber(1)),
            planText: document.getElementById('wodTutPanel').textContent })));
        if(await page.evaluate(() => document.getElementById('wodPcProdRoot').classList.contains('wod-pc-collapsed'))) await tab('structures');
        await cardBtn('farmstead').click();
        await page.evaluate(() => { wodTutorial.textDirty = true; wodTutorialTick(wodTutorial); });
        o.placeText = await page.evaluate(() => document.getElementById('wodTutPanel').textContent);
        await onMap('grain');
        Object.assign(o, await page.evaluate(() => {
            const j = (gameData.constructionJobs || []).find(j => j.owner === 1 && j.mode === 'farmstead');
            return { salt: j ? { unpaid: !!j.unpaid, price: j.price, bricks: j.bricks } : null, moneyAfterSalt: Math.round(wodPlayerTreasury(1)),
                afterPlan: wodTutorial.steps[wodTutorial.index].id, waitText: document.getElementById('wodTutPanel').textContent,
                sign: !!(j && wodPlanAt({ x: j.x + 38 / gameData.camera.zoom, y: j.y - 22 / gameData.camera.zoom }, 1, true)),
                menuClosed: document.getElementById('wodPcProdRoot').classList.contains('wod-pc-collapsed') };
        }));
        await page.evaluate(() => draw());
        await page.screenshot({ path: path.join(OUT, 'waiting-step.png') });
        const build = o;
        console.log('build', JSON.stringify(build));
        assert.equal(build.afterRecruit, 'queue');
        assert.equal(build.bar, 'Click one of your towns to order Infantry × 5.', 'Shift on the Infantry card picks 5');
        assert.ok(build.canPay >= 2, 'the tutorial pays for a few more Infantry (' + build.canPay + ')');
        assert.deepEqual(build.mill, { job: 'light', line: Array(build.canPay).fill('light') }, 'as many orders as the manpower pays for wait in Millbrook\'s line');
        assert.equal(build.pop, '+' + build.canPay + ' Infantry' + (build.canPay < 5 ? ' / As many as you can afford' : ''), 'a note rises from Millbrook');
        assert.deepEqual(build.banner, [], 'no message at the top for the orders');
        assert.deepEqual(build.strip, { job: 'light', line: Array(build.canPay).fill('light') }, 'Millbrook\'s strip shows its job and its line');
        if(build.badge !== null) assert.equal(build.badge, build.lights, 'the Infantry card counts every Infantry order');
        assert.deepEqual(build.card, Array(build.canPay).fill('Infantry×'), 'Millbrook\'s card lists the orders, each with its cancel mark');
        assert.equal(build.afterQueue, 'factory');
        assert.deepEqual(build.factoryCircles, { mill: true, dawn: true }, 'both towns take the factory: Millbrook in its line, Fort Dawn at once');
        assert.equal(build.dawnJob, 'factory', 'Fort Dawn starts the factory');
        assert.equal(build.afterFactory, 'mine');
        assert.ok(build.mineOk && build.placed, 'after the factory the player can still afford the mine (lumber ' + build.lumber + ')');
        assert.equal(build.afterMine, 'plan');
        assert.match(build.planText, /You can order a building before you have the money for it\./);
        assert.match(build.placeText, /Now click the salt deposit near Fort Dawn \(circled\)\./, 'with Salt works picked the panel points at the deposit');
        assert.ok(build.saltMoney < WOD_PRICE_FARMSTEAD_TEST && build.saltBricks >= 240, 'the money is short for the salt works, the bricks are not (' + build.saltMoney + ', ' + build.saltBricks + ')');
        assert.deepEqual(build.salt, { unpaid: true, price: 2000, bricks: 240 }, 'the salt works is placed anyway and waits for the money');
        assert.ok(Math.abs(build.moneyAfterSalt - build.saltMoney) < 50, 'nothing is paid for it yet');
        assert.equal(build.sign, true, 'its pause sign is on the map');
        assert.equal(build.afterPlan, 'waiting');
        assert.match(build.waitText, /Your salt works waits here until you can pay for it\./);
        assert.ok(build.menuOpen && build.menuClosed, 'the Buildings menu closes for the reading step, which circles the waiting salt works');
        await next('convoys');
        await next('trade');
        await next('cities');
        // ---- the Cities list: its button, Infantry in a Train row, then Back to game (real clicks)
        const cityStep = () => page.evaluate(() => { wodTutorial.textDirty = true; wodTutorialTick(wodTutorial); const p = document.getElementById('wodTutPanel'), s = wodTutorial.steps[wodTutorial.index];
            const rect = s.id === 'cities' ? wodTutorialTargetRect(s) : null;
            return { step: s.id, text: p.textContent, covered: p.classList.contains('wod-tut-covered'), rect: rect && [rect.left + rect.width / 2, rect.top + rect.height / 2].map(Math.round) }; });
        const centre = async sel => page.locator(sel).filter({ visible: true }).first().evaluate(b => { const r = b.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; });
        const c0 = await cityStep();
        assert.match(c0.text, /Press the Cities button at the top \(circled\)\./);
        assert.deepEqual(c0.rect, await centre('#wodCitiesBtn'), 'the Cities button is circled');
        await page.locator('#wodCitiesBtn').click();
        const c1 = await cityStep();
        const trainSel = '#citiesChartWrap [data-city-train][data-mode="light"]:not([disabled])';
        assert.equal(c1.covered, false, 'the panel stays over the Cities list for this step');
        assert.match(c1.text, /Click Infantry in a town's Train row\./);
        assert.deepEqual(c1.rect, await centre(trainSel), 'an Infantry button in a Train row is circled');
        const ordered0 = await page.evaluate(() => (gameData.constructionJobs || []).filter(j => j.owner === 1 && j.mode === 'light').length + (gameData.trainQueue || []).filter(q => q.owner === 1 && q.mode === 'light').length);
        await page.locator(trainSel).filter({ visible: true }).first().click();
        const c2 = await cityStep();
        const ordered1 = await page.evaluate(() => (gameData.constructionJobs || []).filter(j => j.owner === 1 && j.mode === 'light').length + (gameData.trainQueue || []).filter(q => q.owner === 1 && q.mode === 'light').length);
        await page.screenshot({ path: path.join(OUT, 'cities-step.png') });
        assert.equal(ordered1, ordered0 + 1, 'the Train row ordered one Infantry');
        assert.equal(c2.step, 'cities', 'the step waits for the list to be closed');
        assert.match(c2.text, /Order placed\..*Press Back to game to carry on\./);
        assert.deepEqual(c2.rect, await centre('#citiesMenu .cities-menu-actions .menu-btn'), 'Back to game is circled');
        await page.locator('#citiesMenu .cities-menu-actions .menu-btn').click();
        assert.equal((await cityStep()).step, 'terrain', 'closing the list finishes the step');
        await next('groups');
        // ---- groups: Shift and 1 saves the selection as group 1, then 1 selects it (keys sent as the player presses them)
        await page.evaluate(() => { gameData.selection = wodTutorialOwnArmy().filter(u => u.type === 'light'); gameData.selection.forEach(u => { u.selected = true; }); });
        await page.keyboard.down('Shift'); await page.keyboard.press('Digit1'); await page.keyboard.up('Shift');
        const saved = await page.evaluate(() => { const g = (gameData.controlGroups || {})[1] || []; gameData.selection.forEach(u => { u.selected = false; }); gameData.selection = []; wodTutorialTick(wodTutorial); return { n: g.length, step: wodTutorial.steps[wodTutorial.index].id }; });
        assert.ok(saved.n >= 3 && saved.step === 'groups', 'Shift and 1 saves group 1 (' + saved.n + ' units), and the step waits for it to be selected');
        await page.keyboard.press('Digit1');
        const picked = await page.evaluate(() => { wodTutorialTick(wodTutorial); return { n: gameData.selection.length, step: wodTutorial.steps[wodTutorial.index].id }; });
        assert.deepEqual(picked, { n: saved.n, step: 'attack' }, '1 selects the group and the tutorial moves on');
        await page.evaluate(() => { gameData.selection.forEach(u => { u.selected = false; }); gameData.selection = []; });

        // ---- Redwater: arriving troops are pointed at the defender still in the town, then at the streets left
        const arrive = await page.evaluate(() => {
            const red = wodTutorialTown('red'), army = wodTutorialOwnArmy().filter(u => u.type === 'light').sort((a, b) => Math.hypot(a.x - red.x, a.y - red.y) - Math.hypot(b.x - red.x, b.y - red.y)).slice(0, 4);
            gameData.selection = army; issueMoveOrder(wodHexAt(7, 4)); gameData.selection = [];
            for(let i = 0; i < 60 && !wodTutorialArmyAtTown('red'); i++) __STEP(1);
            wodTutorialRenderPanel(wodTutorial);
            const e = wodTutorialTownEnemy('red'), spot = wodTutorial.steps[wodTutorial.index].worldTarget();
            return { at: wodTutorialArmyAtTown('red'), enemy: !!e, circled: !!e && !!spot && spot.x === e.x && spot.y === e.y, text: document.getElementById('wodTutPanel').textContent };
        });
        console.log('arrive', JSON.stringify({ ...arrive, text: arrive.text.slice(0, 260) }));
        assert.ok(arrive.at && arrive.enemy, 'troops reach Redwater while a defender holds it');
        assert.equal(arrive.circled, true, 'the panel circles the defender');
        assert.match(arrive.text, /An enemy regiment still holds part of the town \(circled\)\. Select your troops and right-click it to attack\./);
        const red = await follow('red', 'attack');
        console.log('redwater', JSON.stringify(red));
        assert.equal(red.step, 'supply', 'following the hints takes Redwater');

        // ---- the counterattack, then Ironhold
        await next('heal');
        await next('counter');
        const counter = await page.evaluate(() => { for(let i = 0; i < 40 && wodTutorial.steps[wodTutorial.index].id === 'counter'; i++) __STEP(5); wodTutorialRenderPanel(wodTutorial);
            return { step: wodTutorial.steps[wodTutorial.index].id, red: wodTutorialTown('red').owner, own: wodTutorialOwnArmy().length, reinforced: !!wodTutorial.reinforced,
                text: /Three fresh regiments have joined you at Redwater/.test(document.getElementById('wodTutPanel').textContent) }; });
        console.log('counter', JSON.stringify(counter));
        assert.equal(counter.step, 'final');
        assert.equal(counter.red, 1, 'Redwater holds');
        assert.ok(counter.reinforced && counter.text, 'three fresh regiments join the player for the last step, and the panel says so');
        // (as the last step says: recruit more first if needed, then march on Ironhold)
        await page.evaluate(() => {
            const red = wodTutorialTown('red'), mill = wodTutorialTown('mill');
            for(const c of [red, mill]) { enterBuildPlacementMode('light'); tryApplyBuildPlacementAtCity(c); gameData.buildMode = null; }
            __STEP(30);
            gameData.selection = wodTutorialOwnArmy(); issueMoveOrder(wodHexAt(19, -1)); gameData.selection = [];
            for(let i = 0; i < 90 && !wodTutorialArmyAtTown('iron'); i++) __STEP(1);
        });
        const iron = await follow('iron', 'final', 480);
        console.log('ironhold', JSON.stringify(iron));
        assert.equal(iron.result, 'won', 'following the hints takes Ironhold and wins');
        assert.ok(iron.seen.includes('enemy'), 'Ironhold\'s defenders were circled');
        const end = await page.evaluate(() => ({ panel: document.getElementById('wodTutPanel').textContent, done: !!(wodProgress.tutorial && wodProgress.tutorial.completed) }));
        assert.match(end.panel, /Tutorial complete/);
        assert.equal(end.done, true, 'the tutorial is recorded as done');
        await page.evaluate(() => draw());
        await page.screenshot({ path: path.join(OUT, 'tutorial-end.png') });
        const wonStats = await page.evaluate(() => ({ at: localStorage.getItem('simplewarsTutorialAt'), quits: WodPlayStats.queue.filter(e => e.e === 'tutorial_quit').length }));
        assert.deepEqual(wonStats, { at: null, quits: 0 }, 'a won tutorial leaves no step behind and sends no quit');
        await page.evaluate(() => wodTutorialExit());
        assert.deepEqual(await page.evaluate(() => ['terrainKey', 'wodLayers'].filter(id => document.getElementById(id).classList.contains('collapsed'))), [],
            'afterward the panels are back as the player had them');

        // ---- where players leave it (play stats: no relay here, so the events wait in the queue)
        const startAt = async id => {
            await page.evaluate(() => { if(gameState !== 'MENU') returnToMenu(); setTimeout(wodStartTutorial, 50); });
            await page.waitForFunction(() => gameState === 'PLAYING' && wodTutorial && wodTutorial.ready, null, { timeout: 120000 });
            return page.evaluate(id => { const t = wodTutorial; wodTutorialGoTo(t, t.steps.findIndex(s => s.id === id)); return JSON.parse(localStorage.getItem('simplewarsTutorialAt') || 'null'); }, id);
        };
        const quits = () => page.evaluate(() => WodPlayStats.queue.filter(e => e.e === 'tutorial_quit').map(e => e.step + ':' + e.how));
        assert.equal((await startAt('mine')).step, 'mine', 'the step is kept while the tutorial runs');
        await page.evaluate(() => wodTutorialSkip());
        await page.waitForFunction(() => gameState === 'MENU', null, { timeout: 30000 });
        assert.deepEqual(await quits(), ['mine:skip'], 'Skip tutorial sends its step');
        await startAt('card');
        await page.evaluate(() => returnToMenu());
        await page.waitForFunction(() => !wodTutorial, null, { timeout: 30000 });
        assert.deepEqual(await quits(), ['mine:skip', 'card:menu'], 'quitting to the menu sends its step');
        await startAt('move');
        // (closing the game: not signed in, so nothing could go now and the step waits for the next start)
        const closed = await page.evaluate(() => { dispatchEvent(new Event('pagehide')); const kept = JSON.parse(localStorage.getItem('simplewarsTutorialAt') || 'null');
            WodPlayStats.queue.length = 0; wodTutorialReportClosed(); return { kept: kept && kept.step, after: localStorage.getItem('simplewarsTutorialAt') }; });
        assert.deepEqual(closed, { kept: 'move', after: null }, 'a game closed mid-tutorial keeps the step for the next start');
        assert.deepEqual(await quits(), ['move:closed'], 'and sends it then');
        await page.evaluate(() => { WodPlayStats.queue.length = 0; wodTutorialExit(); });
        errors.assertNone();
        console.log('tutorial passed');
    } finally {
        await browser.close();
        await close();
    }
})().catch(err => { console.error(err); process.exit(1); });
