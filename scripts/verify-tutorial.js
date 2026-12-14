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
//  - play stats: the step a player is on is kept while the tutorial runs and dropped when it is won; leaving it unfinished
//    sends tutorial_quit with the step and how (Skip tutorial, quit to the menu, or a game closed mid-tutorial, sent at
//    the next start when it could not go as the game closed)
const H = require('./lib/harness'), assert = require('assert/strict'), path = require('path');
const OUT = H.outDir('verify-tutorial');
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
                    if(left.length) { seen.add(/Almost there/.test(txt) ? 'streets' : 'streets without hint');
                        left.forEach((h, j) => { const u = near[j % Math.max(1, near.length)]; if(u && !u.orderTarget) { gameData.selection = [u]; issueMoveOrder(h); } }); gameData.selection = []; }
                }
                __STEP(3);
            }
            return { step: wodTutorial.steps[wodTutorial.index] && wodTutorial.steps[wodTutorial.index].id, result: wodTutorial.result || null, seen: [...seen],
                own: wodTutorialOwnArmy().length, enemies: gameData.entities.filter(u => u.owner === 2 && u.hp > 0 && u.type !== 'convoy').length,
                towns: gameData.cities.map(c => c.name + ':' + c.owner).join(' ') };
        }, [k, stepId, secs]);
        // (walking in usually takes Millbrook; a street the troops miss is circled, as at the other towns)
        const mill = await follow('mill', 'capture', 180);
        console.log('millbrook', JSON.stringify(mill));
        assert.equal(await id(), 'economy', 'walking into Millbrook takes it');

        // ---- recruit, then the factory and the mine one after the other
        await next('recruit');
        const build = await page.evaluate(() => {
            const dawn = wodTutorialTown('dawn'), mill = wodTutorialTown('mill'), o = {};
            document.querySelector('.wod-pc-prod-tab[data-wod-pc-pane="structures"]').click();
            o.menuOpen = !document.getElementById('wodPcProdRoot').classList.contains('wod-pc-collapsed');
            enterBuildPlacementMode('light'); tryApplyBuildPlacementAtCity(mill); gameData.buildMode = null; wodTutorialTick(wodTutorial);
            o.afterRecruit = wodTutorial.steps[wodTutorial.index].id;
            beginFactoryBuild(); tryApplyBuildPlacementAtCity(dawn); gameData.buildMode = null; wodTutorialTick(wodTutorial);
            o.afterFactory = wodTutorial.steps[wodTutorial.index].id;
            o.lumber = Math.round(wodPlayerLumber(1));
            o.mineOk = wodHasLumberFor(1, 'mine');
            beginMineBuild(); o.placed = wodPlaceSiteBuilding(wodTutorialSite('ore'), 1); gameData.buildMode = null; wodTutorialTick(wodTutorial);
            o.afterMine = wodTutorial.steps[wodTutorial.index].id;
            o.menuClosed = document.getElementById('wodPcProdRoot').classList.contains('wod-pc-collapsed');
            return o;
        });
        console.log('build', JSON.stringify(build));
        assert.equal(build.afterRecruit, 'factory');
        assert.equal(build.afterFactory, 'mine');
        assert.ok(build.mineOk && build.placed, 'after the factory the player can still afford the mine (lumber ' + build.lumber + ')');
        assert.equal(build.afterMine, 'convoys');
        assert.ok(build.menuOpen && build.menuClosed, 'the Buildings menu closes for the convoy step, which circles the enemy mine');
        await next('trade');
        await next('terrain');
        await next('attack');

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
        const iron = await follow('iron', 'final');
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
