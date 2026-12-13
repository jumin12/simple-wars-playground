'use strict';
// Settings, Accessibility, Interface size (js/ui.js wireUiScaleSelect). In a browser the setting is hidden and a note
// says to use the browser's own zoom. In the Steam game (window.simpleWarsDesktop.setZoom, stood in for here) the main
// Settings and the pause menu's both show it, a choice zooms the page and is kept, and the next start applies it again;
// a zoom from elsewhere goes back to the chosen size. Auto, the first choice and the default, is 100% up to 1920 by 1080
// and bigger on a larger screen (125% on 2560 by 1440, 200% on 3840 by 2160). Sizes that would leave the page smaller than 960 by 600 are grayed
// out, and a choice too big for the window (kept from a bigger screen) zooms only as far as fits. A 125% zoom on a Steam Deck (1280x800) is the page at
// 1024x640 with a device pixel ratio of 1.25: screenshots of the menu and a match at that size go to output/ui-scale.
// Usage: node scripts/verify-ui-scale.js
const H = require('./lib/harness');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const OUT = path.join(path.resolve(__dirname, '..'), 'output/ui-scale'); fs.mkdirSync(OUT, { recursive: true });

const BRIDGE = () => {
    window.__zooms = [];
    window.__zoom = 1;
    window.simpleWarsDesktop = { setZoom(f) { window.__zooms.push(f); window.__zoom = f; }, getZoom() { return window.__zoom; } };
};

(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const res = {};
    try {
        // a browser: the note, not the setting
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        const errs = H.collectErrors(page);
        await H.gotoMenu(page, url); await H.closeChangelog(page);
        await page.evaluate(() => showPanel('settings'));
        await page.waitForTimeout(300);
        const view = p => p.evaluate(() => ({
            rows: [...document.querySelectorAll('#settingsPanel .wod-ui-scale-row')].map(e => e.getClientRects().length > 0),
            note: [...document.querySelectorAll('#settingsPanel .wod-ui-scale-browser')].map(e => e.getClientRects().length > 0),
            options: [...(document.getElementById('optUiScale')?.options || [])].map(o => o.textContent),
            disabled: [...(document.getElementById('optUiScale')?.options || [])].filter(o => o.disabled).map(o => o.value),
            value: document.getElementById('optUiScale')?.value,
        }));
        res.browser = await view(page);
        await page.locator('#settingsPanel .wod-ui-scale-browser').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, 'browser-note.png') });
        res.errors = errs.all();
        await page.close();

        // the Steam game
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        await ctx.addInitScript(BRIDGE);
        const steam = await ctx.newPage();
        const errs2 = H.collectErrors(steam);
        await H.gotoMenu(steam, url); await H.closeChangelog(steam);
        await steam.evaluate(() => showPanel('settings'));
        await steam.waitForTimeout(300);
        res.steam = await view(steam);
        res.startZooms = await steam.evaluate(() => window.__zooms.slice());
        // (Auto: a bigger screen zooms in, and back on the small one it goes back to 100%)
        const autoAt = (w, h) => steam.evaluate(([w, h]) => { window.wodUiScaleWindowSize = () => ({ w, h }); window.dispatchEvent(new Event('resize')); return window.__zoom; }, [w, h]);
        res.auto = { qhd: await autoAt(2560, 1440), uhd: await autoAt(3840, 2160), wide: await autoAt(3440, 1440), fhd: await autoAt(1920, 1080), small: await autoAt(1280, 800) };
        await steam.locator('#optUiScale').scrollIntoViewIfNeeded();
        await steam.screenshot({ path: path.join(OUT, 'steam-setting.png') });
        const saved = () => steam.evaluate(() => ({ zoom: window.__zoom, saved: JSON.parse(localStorage.getItem(SL_UI_SETTINGS_KEY)).uiScale,
            disabled: [...document.getElementById('optUiScale').options].filter(o => o.disabled).map(o => o.value) }));
        await steam.selectOption('#optUiScale', '125');
        res.chosen = await saved();
        // (the window's own zoom keys change it: the next resize puts it back)
        await steam.evaluate(() => { window.__zoom = 1.1; window.dispatchEvent(new Event('resize')); });
        res.restored = await steam.evaluate(() => window.__zoom);
        // (a 1920 by 1080 screen fits up to 175%; back on the small one, 175% stays chosen but zooms to 125%)
        await steam.evaluate(() => { window.wodUiScaleWindowSize = () => ({ w: 1920, h: 1080 }); window.dispatchEvent(new Event('resize')); });
        await steam.selectOption('#optUiScale', '175');
        res.bigScreen = await saved();
        await steam.evaluate(() => { window.wodUiScaleWindowSize = () => ({ w: 1280, h: 800 }); window.dispatchEvent(new Event('resize')); });
        res.smallAgain = await saved();
        await steam.reload();
        await H.waitForMenu(steam);
        res.afterRestart = await steam.evaluate(() => ({ zooms: window.__zooms.slice(), value: document.getElementById('optUiScale').value }));
        await steam.evaluate(() => { SL_UI_SETTINGS_KEY && localStorage.setItem(SL_UI_SETTINGS_KEY, JSON.stringify(Object.assign(JSON.parse(localStorage.getItem(SL_UI_SETTINGS_KEY)), { uiScale: 125 }))); });
        await H.gotoAutostart(steam, url);
        await steam.evaluate(() => { toggleEscMenu(true); showEscSection('settingsSection'); });
        await steam.waitForTimeout(300);
        res.pause = await steam.evaluate(() => {
            const sel = document.querySelector('#settingsSection .opt-ui-scale-sync');
            return { shown: !!sel && sel.getClientRects().length > 0, value: sel && sel.value, colorBlind: !!document.querySelector('#settingsSection .opt-color-blind-sync') };
        });
        await steam.locator('#settingsSection .wod-settings-access').scrollIntoViewIfNeeded();
        await steam.screenshot({ path: path.join(OUT, 'pause-menu.png') });
        await steam.selectOption('#settingsSection .opt-ui-scale-sync', '100');
        res.pauseChoice = await steam.evaluate(() => ({ zoom: window.__zoom, main: document.getElementById('optUiScale').value }));
        res.errors2 = errs2.all();
        await ctx.close();

        // what 125% on a Steam Deck looks like
        const big = await browser.newContext({ viewport: { width: 1024, height: 640 }, deviceScaleFactor: 1.25 });
        const bp = await big.newPage();
        const errs3 = H.collectErrors(bp);
        await H.gotoMenu(bp, url); await H.closeChangelog(bp);
        await bp.screenshot({ path: path.join(OUT, 'menu-125.png') });
        await H.gotoAutostart(bp, url);
        await bp.waitForTimeout(500);
        await bp.screenshot({ path: path.join(OUT, 'match-125.png') });
        res.bigOverflow = await bp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        res.errors3 = errs3.all();
        await big.close();
    } finally { await browser.close(); await close(); }
    console.log(JSON.stringify(res, null, 1));
    assert.deepEqual(res.browser.rows, [false, false], 'a browser hides the setting');
    assert.deepEqual(res.browser.note, [true], 'and shows the note about the browser\'s own zoom');
    assert.deepEqual(res.steam.rows, [true, true], 'the Steam game shows the setting');
    assert.deepEqual(res.steam.note, [false], 'and not the note');
    assert.deepEqual(res.steam.options, ['Auto (fits your screen)', '80%', '90%', '100% (normal)', '110%', '125%', '150%', '175%', '200%'], 'Auto and eight sizes');
    assert.equal(res.steam.value, '0', 'Auto at first');
    assert.deepEqual(res.auto, { qhd: 1.25, uhd: 2, wide: 1.25, fhd: 1, small: 1 }, 'Auto zooms in on a screen bigger than 1920 by 1080');
    assert.deepEqual(res.startZooms, [], 'at 100% nothing is zoomed');
    assert.deepEqual(res.steam.disabled, ['150', '175', '200'], 'on 1280 by 800, sizes past 125% are grayed out');
    assert.deepEqual(res.chosen, { zoom: 1.25, saved: 125, disabled: ['150', '175', '200'] }, 'a choice zooms the page and is kept');
    assert.equal(res.restored, 1.25, 'a zoom from elsewhere goes back to the chosen size');
    assert.deepEqual(res.bigScreen, { zoom: 1.75, saved: 175, disabled: ['200'] }, 'a bigger screen allows more');
    assert.deepEqual(res.smallAgain, { zoom: 1.25, saved: 175, disabled: ['150', '175', '200'] }, 'too big for the window: it zooms as far as fits and keeps the choice');
    assert.ok(res.afterRestart.zooms[0] === 1.25 && res.afterRestart.value === '175', 'the next start applies it again, as far as fits: ' + JSON.stringify(res.afterRestart));
    assert.ok(res.pause.shown && res.pause.value === '125' && res.pause.colorBlind, 'the pause menu has it too, with the color-blind switch');
    assert.deepEqual(res.pauseChoice, { zoom: 1, main: '100' }, 'a choice in the pause menu applies and both menus agree');
    assert.equal(res.bigOverflow, false, 'nothing runs off the side at 125% on a Steam Deck');
    assert.deepEqual([...res.errors, ...res.errors2, ...res.errors3], [], 'no page errors');
    console.log('verify-ui-scale: OK');
})().catch(e => { console.error(e); process.exit(1); });
