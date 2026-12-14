'use strict';
// Exchange in the Trade panel (js/trade.js WOD_TRADE_EXCHANGE): each row gives a lot worth $500 (250 lumber, $500 or
// 500 manpower) for 3.6 times its worth in either of the other two ($1,800, 900 lumber or 1,800 manpower). A click pays and credits at once; a swap you can't pay
// for is a disabled button; the host applies a guest's swap for that seat only and ignores anything not offered.
// The T key opens the panel. Screenshot: output/trade-exchange/panel.png
// Usage: node scripts/verify-trade-exchange.js
const H = require('./lib/harness');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const OUT = path.join(path.resolve(__dirname, '..'), 'output/trade-exchange'); fs.mkdirSync(OUT, { recursive: true });

(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const res = {};
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        const errs = H.collectErrors(page);
        await H.gotoAutostart(page, url);
        const stock = () => page.evaluate(() => ({ money: Math.round(gameData.money), lumber: Math.round(wodPlayerLumber(1)), manpower: Math.round(gameData.manpower) }));
        await page.evaluate(() => { setGameSpeed(0); gameData.money = 6000; gameData.manpower = 3000; gameData.lumberByOwner[1] = 800; });
        await page.mouse.click(5, 400);
        await page.keyboard.press('KeyT');
        await page.waitForTimeout(200);
        res.open = await page.evaluate(() => wodTradeMenuOpen());
        const rows = () => page.evaluate(() => [...document.querySelectorAll('#tradePanelBody .trade-exchange tbody tr')].map(r => ({
            get: r.querySelector('td').textContent.trim(),
            pay: [...r.querySelectorAll('button')].map(b => ({ swap: b.dataset.tradeSwap, text: b.textContent.trim(), disabled: b.disabled })),
        })));
        res.rows = await rows();
        await page.locator('#tradePanelBody .trade-exchange').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, 'panel.png') });
        res.before = await stock();
        await page.click('#tradePanelBody [data-trade-swap="lumber:money"]');
        res.lumberForMoney = await stock();
        await page.click('#tradePanelBody [data-trade-swap="money:lumber"]');
        res.moneyForLumber = await stock();
        await page.click('#tradePanelBody [data-trade-swap="manpower:money"]');
        res.manpowerForMoney = await stock();
        await page.waitForTimeout(600);
        res.rowsAfter = await rows();
        // (the rule holds without the button too: $1,799 can't buy a lot of lumber)
        res.refused = await page.evaluate(() => { gameData.money = 1799; const ok = wodTradeExchange(1, 'lumber', 'money', true); return { ok, same: gameData.money === 1799 }; });

        // the host applies a guest's swap for that seat
        res.host = await page.evaluate(() => {
            gameData.aiMoneyByOwner = Object.assign(gameData.aiMoneyByOwner || {}, { 2: 4000 });
            gameData.lumberByOwner[2] = 0;
            const p1 = { money: gameData.money, lumber: wodPlayerLumber(1) };
            wodMpHostTradeCmd({ kind: 'trade', op: 'exchange', get: 'lumber', pay: 'money' }, 2);
            const once = { money: wodPlayerTreasury(2), lumber: wodPlayerLumber(2) };
            wodMpHostTradeCmd({ kind: 'trade', op: 'exchange', get: 'gold', pay: 'money' }, 2);
            wodMpHostTradeCmd({ kind: 'trade', op: 'exchange', get: 'lumber', pay: 'lumber' }, 2);
            wodMpHostTradeCmd({ kind: 'trade', op: 'exchange', get: '__proto__', pay: 'money' }, 2);
            const after = { money: wodPlayerTreasury(2), lumber: wodPlayerLumber(2) };
            return { once, after, p1same: p1.money === gameData.money && p1.lumber === wodPlayerLumber(1) };
        });
        res.errors = errs.all();
    } finally { await browser.close(); await close(); }
    console.log(JSON.stringify(res, null, 1));
    assert.ok(res.open, 'T opens Trade');
    assert.deepEqual(res.rows.map(r => r.get), ['250 lumber', '$500', '500 manpower'], 'one row for each resource you get');
    assert.deepEqual(res.rows.map(r => r.pay.map(p => p.text)), [['$1,800', '1,800 manpower'], ['900 lumber', '1,800 manpower'], ['$1,800', '900 lumber']], 'what each costs');
    assert.deepEqual(res.rows.map(r => r.pay.map(p => p.disabled)), [[false, false], [true, false], [false, true]], 'swaps you can\'t pay for are disabled (800 lumber, 3,000 manpower)');
    assert.deepEqual(res.before, { money: 6000, lumber: 800, manpower: 3000 });
    assert.deepEqual(res.lumberForMoney, { money: 4200, lumber: 1050, manpower: 3000 }, '$1,800 buys 250 lumber');
    assert.deepEqual(res.moneyForLumber, { money: 4700, lumber: 150, manpower: 3000 }, '900 lumber buys $500');
    assert.deepEqual(res.manpowerForMoney, { money: 2900, lumber: 150, manpower: 3500 }, '$1,800 buys 500 manpower');
    assert.ok(res.rowsAfter[1].pay[0].disabled && !res.rowsAfter[0].pay[0].disabled, 'the buttons follow what you have');
    assert.deepEqual(res.refused, { ok: false, same: true }, 'a swap you cannot pay for is refused');
    assert.deepEqual(res.host.once, { money: 2200, lumber: 250 }, 'the host swaps for the guest\'s seat');
    assert.deepEqual(res.host.after, res.host.once, 'swaps not offered are ignored');
    assert.ok(res.host.p1same, 'the host\'s own stock is untouched');
    assert.deepEqual(res.errors, [], 'no page errors');
    console.log('verify-trade-exchange: OK');
})().catch(e => { console.error(e); process.exit(1); });
