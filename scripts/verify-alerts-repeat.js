'use strict';
// Alerts, battle reports, market news and repeat training (2026-12-10).
//  - Alerts (js/ui.js showNotification) in a match: one banner at a time, each for at least 3 seconds; a quick note goes
//    next in line and a newer one takes its turn; the same report twice is one, at the latest place; opts.now shows at
//    once and the banner it pushed aside comes next. Every banner can be clicked: one with a place centres the camera
//    there and rings the spot, a plain one closes. A banner waits hidden (its time stopped) while Trade or the pause
//    menu is open, and sits where it covers no part of the interface. Outside a match a note shows at once, as before.
//  - A battle's report during play (js/missions.js wodFireMissionEvent) is a banner and doesn't stop the game; only the
//    orders at the very start open the briefing box.
//  - Market news (js/trade.js): an event makes lumber or manpower worth double or half in Exchange; swaps, the panel and
//    the computer use the price of the moment; the host's clock starts and ends events with a gold banner; none in a
//    mission; a guest announces what the host sends.
//  - Repeat training (js/production.js): the pick bar's switch, a town that trains again whenever it is free and the
//    money is there, waits when it isn't, stops on Stop and when the town is lost; a guest's command runs on the host.
// Screenshots: output/alerts-repeat/*.png
// Usage: node scripts/verify-alerts-repeat.js
const H = require('./lib/harness');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const OUT = path.join(path.resolve(__dirname, '..'), 'output/alerts-repeat'); fs.mkdirSync(OUT, { recursive: true });

(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const res = {};
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        const errs = H.collectErrors(page);
        await H.gotoAutostart(page, url);
        await page.evaluate(() => {
            setGameSpeed(0); wodClearBanners();
            window.__allBanners = () => [...(wodBanners.cur ? [wodBanners.cur.item] : []), ...wodBanners.queue].map(i => ({ tone: i.tone, text: (i.title ? i.title + ' ' : '') + i.msg }));
        });
        await page.mouse.move(5, 600);
        await page.waitForFunction(() => !wodBannerHeld(), null, { timeout: 30000 }); // (the loading screen holds them too)

        // ---- banners: one at a time, in turn, each at least 3 seconds
        res.queue = await page.evaluate(async () => {
            const sleep = ms => new Promise(r => setTimeout(r, ms));
            const town = gameData.cities.find(c => c.owner === 1), foe = gameData.cities.find(c => c.owner !== 1);
            const seen = [], t0 = performance.now();
            showNotification('Report A', 'warning', { title: 'Alpha', at: foe });
            showNotification('Quick one.');
            showNotification('Quick two.');
            showNotification('Report B', 'success', { at: town });
            showNotification('Report B', 'success', { at: foe });
            const queued = wodBanners.queue.map(i => i.msg), b = wodBanners.queue.find(i => i.msg === 'Report B').at;
            let most = 0;
            for(let i = 0; i < 170; i++) {
                const s = document.getElementById('wodToastStack'), els = s.hidden ? [] : [...s.querySelectorAll('.wod-toast-note')];
                most = Math.max(most, els.length);
                const txt = els.map(e => e.textContent.trim()).join(' / ');
                if(!seen.length || seen[seen.length - 1].txt !== txt) seen.push({ t: Math.round(performance.now() - t0), txt });
                if(!txt && seen.length > 1) break;
                await sleep(100);
            }
            return { seen, most, queued, bAtLatest: b.x === foe.x && b.y === foe.y };
        });
        // every banner can be clicked: a located one centres the camera on the place and rings it, a plain one closes
        await page.evaluate(() => { gameData.camera.x += 1500; gameData.camera.y += 900; showNotification('A convoy carrying $240 was captured.', 'warning', { at: gameData.cities.find(c => c.owner === 1) }); });
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, 'banner.png'), clip: { x: 260, y: 0, width: 920, height: 260 } });
        res.link = await page.evaluate(() => { const e = document.querySelector('#wodToastStack .wod-toast-note'), cs = getComputedStyle(e); return { pe: cs.pointerEvents, cursor: cs.cursor, title: e.title, go: !!e.querySelector('.wod-toast-go') }; });
        await page.locator('#wodToastStack .wod-toast-note').click();
        res.centred = await page.evaluate(() => {
            const t = gameData.cities.find(c => c.owner === 1), z = gameData.camera.zoom || 1;
            return Math.hypot(gameData.camera.x + canvas.clientWidth / 2 - t.x * z, gameData.camera.y + canvas.clientHeight / 2 - t.y * z) < 2 && !!wodBanners.mark && !wodBanners.cur;
        });
        await page.evaluate(() => showNotification('Not enough money.'));
        res.plain = await page.evaluate(() => { const e = document.querySelector('#wodToastStack .wod-toast-note'); return { pe: getComputedStyle(e).pointerEvents, title: e.title }; });
        await page.locator('#wodToastStack .wod-toast-note').click();
        res.plainClosed = await page.evaluate(() => !wodBanners.cur);
        await page.mouse.move(5, 600);
        // opts.now: at once, the pushed-aside banner next
        res.now = await page.evaluate(() => {
            wodClearBanners(); showNotification('Long report', 'info', { title: 'R' });
            showNotification('Click the skull again to disband X.', 'warning', { now: true });
            const out = { cur: wodBanners.cur.item.msg, next: wodBanners.queue.map(i => i.msg) }; wodClearBanners(); return out;
        });
        // hidden while a menu is open over the match, its time stopped
        res.held = await page.evaluate(async () => {
            const sleep = ms => new Promise(r => setTimeout(r, ms)), s = document.getElementById('wodToastStack');
            showNotification('Held report', 'info', { title: 'Wait' });
            await sleep(500); const before = !s.hidden;
            toggleWodTradePanel(true); await sleep(1200);
            const during = !s.hidden, t1 = wodBanners.cur.shown; await sleep(900); const t2 = wodBanners.cur.shown;
            toggleWodTradePanel(false); toggleEscMenu(true); await sleep(600); const esc = !s.hidden;
            toggleEscMenu(false); await sleep(600);
            const out = { before, during, stopped: t1 === t2, esc, after: !s.hidden && !!wodBanners.cur }; wodClearBanners(); return out;
        });
        // clear of the interface (top bar, map key, layers, the town card, the bottom bar)
        res.place = await page.evaluate(() => {
            const town = gameData.cities.find(c => c.owner === 1);
            wodFocusOwnedCityFromList(town.id); draw();
            showNotification('Island command has called up its reserve battalion. Push hard before they dig in.', 'warning', { title: 'Enemy reserves inbound', at: town });
            const s = document.getElementById('wodToastStack'), r = s.getBoundingClientRect(), boxes = wodUiBoxes([s]);
            const out = { boxes: boxes.length, hits: boxes.filter(b => b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top).length,
                inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
            gameData.selection = []; wodClearBanners(); return out;
        });
        // outside a match: a note shows at once, as before, and the match's banners are gone
        res.menu = await page.evaluate(() => {
            showNotification('In the match', 'info', { title: 'X' });
            gameData.menuAttractMode = true; showNotification('Progress saved in this browser.');
            const s = document.getElementById('wodToastStack');
            const out = { match: s.classList.contains('is-match'), notes: [...s.querySelectorAll('.wod-toast-note')].map(e => e.textContent), waiting: wodBanners.queue.length + (wodBanners.cur ? 1 : 0) };
            gameData.menuAttractMode = false; wodClearBanners(); return out;
        });

        // ---- a battle's reports
        res.reports = await page.evaluate(() => {
            const out = {};
            wodClearBanners(); setGameSpeed(1, true);
            gameData._missionRuntime = { elapsed: 40, fired: new Set(), popupOpen: false };
            wodFireMissionEvent({ id: 'r1', popup: { title: 'Enemy reserves inbound', body: 'They are coming.', style: 'alert' }, reinforcements: [], pathOrders: [] });
            out.mid = { popup: wodMissionPopupOpen(), speed: gameData.speed, gate: gameData._missionRuntime.popupOpen,
                banner: [...document.querySelectorAll('#wodToastStack .wod-toast-note')].map(e => e.dataset.tone + ':' + e.textContent.trim()) };
            gameData._missionRuntime = { elapsed: 0, fired: new Set(), popupOpen: false };
            wodFireMissionEvent({ id: 'r0', popup: { title: 'Battle orders', body: 'Take the bridge.', style: 'briefing' }, reinforcements: [], pathOrders: [] });
            out.start = { popup: wodMissionPopupOpen(), speed: gameData.speed, gate: gameData._missionRuntime.popupOpen };
            wodHideMissionPopup();
            gameData._missionRuntime = null; setGameSpeed(0, true);
            wodClearBanners();
            return out;
        });

        // ---- market news
        res.market = await page.evaluate(() => {
            const out = {}, now = wodTradeClock();
            gameData.money = 10000; gameData.manpower = 10000; gameData.lumberByOwner[1] = 3000;
            out.normal = [wodTradeExchangeCost('lumber', 'money'), wodTradeExchangeCost('money', 'lumber')];
            gameData.market = { id: 'lumber-short', until: now + 100, next: 0, last: 'lumber-short', from: 0 };
            out.short = [wodTradeExchangeCost('lumber', 'money'), wodTradeExchangeCost('lumber', 'manpower'), wodTradeExchangeCost('money', 'lumber'), wodTradeExchangeCost('manpower', 'lumber'), wodTradeExchangeCost('money', 'manpower')];
            wodTradeExchange(1, 'lumber', 'money', true);
            out.paid = Math.round(gameData.money);
            gameData.market = { id: 'manpower-glut', until: now + 100, next: 0, last: 'manpower-glut', from: 0 };
            out.glut = [wodTradeExchangeCost('manpower', 'money'), wodTradeExchangeCost('money', 'manpower'), wodTradeExchangeCost('lumber', 'manpower')];
            toggleWodTradePanel(true); refreshWodTradePanel();
            const line = document.querySelector('#tradePanelBody .trade-market');
            out.line = line ? line.textContent.replace(/\s+/g, ' ').trim() : '';
            out.cheaper = document.querySelectorAll('#tradePanelBody .trade-exchange .is-cheaper').length;
            out.dearer = document.querySelectorAll('#tradePanelBody .trade-exchange .is-dearer').length;
            toggleWodTradePanel(false);
            // the host's clock
            gameData.market = { id: null, until: 0, next: now - 1, last: 'lumber-short', from: 0 };
            wodStepMarket(now);
            out.started = gameData.market.id && gameData.market.id !== 'lumber-short' && Math.round(gameData.market.until - now) === WOD_MARKET_SECONDS;
            out.startBanner = __allBanners().filter(b => b.tone === 'notice').map(b => b.text.slice(0, 40));
            wodStepMarket(gameData.market.until + 1);
            out.ended = gameData.market.id === null && gameData.market.next > gameData.market.until;
            out.endBanner = __allBanners().some(b => b.tone === 'notice' && /back to normal/.test(b.text));
            gameData.mission = { title: 'x', events: [] };
            out.missionOn = wodMarketOn();
            wodStepMarket(now);
            out.missionCleared = gameData.market === null;
            gameData.mission = null;
            // a guest announces what the host sends
            wodClearBanners();
            gameData.market = null;
            wodMpApplyTrade({ clock: now, market: { id: 'manpower-short', until: now + 60 } });
            out.guest = { id: gameData.market && gameData.market.id, banner: __allBanners().map(b => b.text.slice(0, 30)) };
            wodMpApplyTrade({ clock: now, market: { id: 'nonsense', until: now + 60 } });
            out.guestBad = gameData.market;
            gameData.market = null;
            wodClearBanners();
            return out;
        });

        // ---- repeat training
        const town = await page.evaluate(() => {
            gameData.money = getUnitCost('light').money * 2 + 100; gameData.manpower = 20000;
            const t = gameData.cities.find(c => c.owner === 1 && !wodCityProductionJob(c) && cityEligibleForBuildPlacementForOwner(c, 'light', 1));
            return { q: t.q, r: t.r, name: t.name };
        });
        res.town = town;
        await page.evaluate(() => buyUnit('light'));
        res.barShown = await page.evaluate(() => !document.getElementById('wodTrainPick').hidden && document.querySelector('.wod-train-pick-text').textContent);
        await page.locator('.wod-train-pick-switch').click();
        res.pickOn = await page.evaluate(() => wodRepeatPick);
        await page.screenshot({ path: path.join(OUT, 'pick-bar.png'), clip: { x: 260, y: 0, width: 920, height: 200 } });
        res.repeat = await page.evaluate(t => {
            const c = gameData.cities.find(c => c.q === t.q && c.r === t.r), out = {};
            const light = () => gameData.entities.filter(u => u.owner === 1 && u.type === 'light' && u.hp > 0).length;
            out.units0 = light();
            tryApplyBuildPlacementAtCity(c);
            out.set = JSON.stringify(gameData.repeatTrain);
            out.job = !!wodCityProductionJob(c);
            out.barHidden = document.getElementById('wodTrainPick').hidden;
            return out;
        }, town);
        // two units' worth of money: two more, then it waits; money again, and it goes on
        const step = async s => { await page.evaluate(() => setGameSpeed(1, true)); await H.stepGame(page, s); await page.evaluate(() => setGameSpeed(0, true)); };
        await step(40);
        res.repeat.afterPoor = await page.evaluate(t => {
            const c = gameData.cities.find(c => c.q === t.q && c.r === t.r);
            return { units: gameData.entities.filter(u => u.owner === 1 && u.type === 'light' && u.hp > 0).length, job: !!wodCityProductionJob(c), money: Math.round(gameData.money),
                cost: getUnitCost('light').money };
        }, town);
        await page.evaluate(() => { gameData.money = 20000; });
        await step(2);
        res.repeat.resumed = await page.evaluate(t => !!wodCityProductionJob(gameData.cities.find(c => c.q === t.q && c.r === t.r)), town);
        // the card's Stop button
        await page.evaluate(t => { const c = gameData.cities.find(c => c.q === t.q && c.r === t.r); wodFocusOwnedCityFromList(c.id); draw(); }, town);
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, 'town-card.png') });
        res.repeat.stopShown = await page.locator('[data-repeat-stop]').count();
        await page.locator('[data-repeat-stop]').first().click();
        res.repeat.afterStop = await page.evaluate(() => JSON.stringify(gameData.repeatTrain));
        // lost town: the repeat ends
        res.repeat.lost = await page.evaluate(t => {
            const c = gameData.cities.find(c => c.q === t.q && c.r === t.r);
            wodSetRepeatTraining(c, 'light', 1);
            const was = c.owner; c.owner = 2; gameData._repeatAt = -1e9; wodStepRepeatTraining(); const after = JSON.stringify(gameData.repeatTrain); c.owner = was;
            return after;
        }, town);
        // a guest's command, run by the host for that seat; nonsense is ignored
        res.repeat.host = await page.evaluate(() => {
            const theirs = gameData.cities.find(c => c.owner === 2), was = gameData.mp;
            gameData.aiMoneyByOwner = Object.assign(gameData.aiMoneyByOwner || {}, { 2: 0 });
            gameData.mp = { enabled: true, isHost: true, allReady: true, humanSlots: [1, 2], eliminatedSlots: [] };
            const send = cmd => wodMpHostHandleRemoteCmd({ detail: { fromSlot: 2, cmd } });
            send({ kind: 'repeat', mode: 'light', cq: theirs.q, cr: theirs.r });
            const set = JSON.stringify(gameData.repeatTrain);
            send({ kind: 'repeat', mode: 'castle', cq: theirs.q, cr: theirs.r });
            const mine = gameData.cities.find(c => c.owner === 1);
            send({ kind: 'repeat', mode: 'light', cq: mine.q, cr: mine.r });
            const after = JSON.stringify(gameData.repeatTrain);
            send({ kind: 'repeat', mode: null, cq: theirs.q, cr: theirs.r });
            const stopped = JSON.stringify(gameData.repeatTrain);
            gameData.mp = was;
            return { set, after, stopped, key: 'c:' + theirs.q + ',' + theirs.r };
        });
        res.errors = errs.all();
    } finally { await browser.close(); await close(); }
    console.log(JSON.stringify(res, null, 1));
    // banners
    const q = res.queue, texts = q.seen.map(s => s.txt);
    assert.equal(q.most, 1, 'one banner at a time');
    assert.deepEqual(q.queued, ['Quick two.', 'Report B'], 'a quick note goes next and a newer one takes its turn; the same report twice is one');
    assert.ok(q.bAtLatest, 'pointing at the latest place');
    assert.deepEqual(texts, ['Alpha Report A', 'Quick two.', 'Report B', ''], 'they show in turn');
    for(let i = 0; i + 1 < q.seen.length; i++) assert.ok(q.seen[i + 1].t - q.seen[i].t >= 2900, 'each for at least 3 seconds: ' + JSON.stringify(q.seen));
    assert.ok(res.link.pe === 'auto' && res.link.cursor === 'pointer' && res.link.go && res.link.title === 'Click to see where it happened', 'a banner with a place can be clicked');
    assert.ok(res.centred, 'clicking it centres the camera on the place, rings it and closes the banner');
    assert.deepEqual(res.plain, { pe: 'auto', title: 'Click to close' }, 'a plain note can be clicked too');
    assert.ok(res.plainClosed, 'and closes');
    assert.deepEqual(res.now, { cur: 'Click the skull again to disband X.', next: ['Long report'] }, 'opts.now shows at once and the other comes next');
    assert.deepEqual(res.held, { before: true, during: false, stopped: true, esc: false, after: true }, 'hidden while Trade or the pause menu is open, its time stopped, back after');
    assert.ok(res.place.boxes >= 4 && res.place.hits === 0 && res.place.inside, 'placed clear of the interface: ' + JSON.stringify(res.place));
    assert.deepEqual(res.menu, { match: false, notes: ['Progress saved in this browser.'], waiting: 0 }, 'outside a match a note shows at once and the match\'s banners are gone');
    // battle reports
    assert.deepEqual(res.reports.mid, { popup: false, speed: 1, gate: false, banner: ['warning:Enemy reserves inbound They are coming.'] }, 'a report during the battle is a red banner and the game goes on');
    assert.deepEqual(res.reports.start, { popup: true, speed: 0, gate: true }, 'the orders at the start open the briefing box');
    // market
    const m = res.market;
    assert.deepEqual(m.normal, [2000, 1000], 'normal prices');
    assert.deepEqual(m.short, [4000, 4000, 500, 500, 2000], 'a timber shortage: lumber costs double and buys double');
    assert.equal(m.paid, 6000, 'a swap pays the price of the moment');
    assert.deepEqual(m.glut, [1000, 4000, 4000], 'volunteers: manpower costs half, and paying with it takes twice as much');
    assert.match(m.line, /^Volunteers flock in Manpower costs half as much in Exchange.* Ends in 1:4\d$/, 'the Trade panel shows the event and its time left');
    assert.deepEqual([m.cheaper, m.dearer], [2, 2], 'and marks the prices that moved');
    assert.ok(m.started && m.startBanner.length === 1, 'the host starts the next event (never the same twice running) with a gold banner');
    assert.ok(m.ended && m.endBanner, 'and ends it with another');
    assert.ok(!m.missionOn && m.missionCleared, 'no market news in a mission');
    assert.equal(m.guest.id, 'manpower-short', 'a guest takes the host\'s event');
    assert.equal(m.guest.banner.length, 1, 'and announces it');
    assert.equal(m.guestBad, null, 'an unknown event is dropped');
    // repeat training
    const r = res.repeat;
    assert.ok(res.barShown && /^Click one of your towns to train /.test(res.barShown) && res.pickOn, 'the pick bar and its switch');
    assert.equal(r.set, JSON.stringify([{ key: 'c:' + res.town.q + ',' + res.town.r, owner: 1, mode: 'light' }]), 'the click sets the town to keep training');
    assert.ok(r.job && r.barHidden, 'it starts the first one at once and the bar goes');
    assert.ok(r.afterPoor.units >= r.units0 + 2 && !r.afterPoor.job && r.afterPoor.money < r.afterPoor.cost, 'it trains while the money lasts, then waits');
    assert.ok(r.resumed, 'and goes on as soon as the money is there');
    assert.equal(r.stopShown, 1, 'the town card shows Stop');
    assert.equal(r.afterStop, '[]', 'Stop ends it');
    assert.equal(r.lost, '[]', 'losing the town ends it');
    assert.equal(r.host.set, JSON.stringify([{ key: r.host.key, owner: 2, mode: 'light' }]), 'the host sets a guest\'s repeat for that seat (with no money yet)');
    assert.equal(r.host.after, r.host.set, 'not a unit, or another seat\'s town: ignored');
    assert.equal(r.host.stopped, '[]', 'mode null stops it');
    assert.deepEqual(res.errors, [], 'no page errors');
    console.log('verify-alerts-repeat: OK');
})().catch(e => { console.error(e); process.exit(1); });
