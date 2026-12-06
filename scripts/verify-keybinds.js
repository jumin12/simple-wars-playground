'use strict';
// Key bindings (js/keybinds.js). Settings, Controls: eight actions with two keys each; a key button waits for the next
// key; a key another action had moves over (and the note says from where); the group digits and Esc stay reserved; Esc
// cancels without closing Settings; Backspace clears; Reset to defaults. In a match the saved keys work and the old ones
// don't (pan, zoom about the screen's middle, pause); the help guide's keys follow the bindings; in the pause menu's
// Settings, Esc while a key waits leaves the menu open. Screenshots go to output/keybinds.
// Usage: node scripts/verify-keybinds.js
const H = require('./lib/harness');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const OUT = path.join(path.resolve(__dirname, '..'), 'output/keybinds'); fs.mkdirSync(OUT, { recursive: true });

(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const res = {};
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        const errs = H.collectErrors(page);
        await H.gotoMenu(page, url); await H.closeChangelog(page);
        await page.evaluate(() => showPanel('settings'));
        await page.waitForTimeout(300);
        const key = (id, slot) => page.locator(`#settingsPanel [data-keybind="${id}"][data-slot="${slot}"]`);
        res.rows = await page.evaluate(() => document.querySelectorAll('#settingsPanel .wod-keybind-table tbody tr').length);
        res.defaults = await page.evaluate(() => [...document.querySelectorAll('#settingsPanel .wod-keybind-key')].map(b => b.textContent.trim()).join(' '));
        await key('panUp', 0).click();
        res.waiting = await key('panUp', 0).evaluate(b => b.classList.contains('wod-keybind-key--waiting'));
        await page.keyboard.press('KeyI');
        res.bound = { label: (await key('panUp', 0).textContent()).trim(), saved: JSON.parse(await page.evaluate(() => localStorage.getItem('wodKeybinds'))).panUp };
        await key('panLeft', 0).click(); await page.keyboard.press('KeyI');
        res.moved = await page.evaluate(() => ({ up: wodKeybindMap().panUp, left: wodKeybindMap().panLeft, note: document.querySelector('#settingsPanel .wod-keybind-note').textContent }));
        await page.locator('#settingsPanel .wod-keybinds').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, 'settings-moved.png') });
        await key('pause', 1).click(); await page.keyboard.press('Digit3');
        res.reserved = await page.evaluate(() => ({ slot: wodKeybindMap().pause[1], note: document.querySelector('#settingsPanel .wod-keybind-note').textContent }));
        await key('pause', 1).click(); await page.keyboard.press('Escape');
        res.escCancel = await page.evaluate(() => !wodKeybinds.capture && !document.getElementById('settingsPanel').classList.contains('hidden'));
        await key('stop', 0).click(); await page.keyboard.press('Backspace');
        res.cleared = await page.evaluate(() => wodKeybindMap().stop[0]);
        await page.click('#settingsPanel .wod-keybind-reset');
        res.reset = await page.evaluate(() => JSON.stringify(wodKeybindMap()) === JSON.stringify(wodKeybindDefaults()) && localStorage.getItem('wodKeybinds') === null);

        // the saved keys in a match
        await page.evaluate(() => localStorage.setItem('wodKeybinds', JSON.stringify({ panUp: ['KeyI', ''], panDown: ['KeyK', ''], pause: ['KeyP', ''], zoomIn: ['KeyO', ''] })));
        await H.gotoAutostart(page, url);
        await page.mouse.click(5, 400);
        const held = async code => { await page.keyboard.down(code); const y = await page.evaluate(() => { const y0 = gameData.camera.y; for(let i = 0; i < 10; i++) updateCamera(0.05); return gameData.camera.y - y0; }); await page.keyboard.up(code); return Math.round(y); };
        res.pan = { I: await held('KeyI'), K: await held('KeyK'), W: await held('KeyW'), ArrowUp: await held('ArrowUp'), S: await held('KeyS') };
        const z0 = await page.evaluate(() => gameData.camera.zoom);
        await page.keyboard.press('KeyO');
        const z1 = await page.evaluate(() => gameData.camera.zoom);
        await page.keyboard.press('Minus');
        const z2 = await page.evaluate(() => gameData.camera.zoom);
        res.zoom = { in: z1 / z0, back: Math.abs(z2 - z0) < 1e-6 };
        const speed = async k => { await page.keyboard.press(k); return page.evaluate(() => gameData.speed); };
        res.pause = { before: await page.evaluate(() => gameData.speed), P: await speed('KeyP'), Space: await speed('Space'), P2: await speed('KeyP') };
        res.help = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-keybind-label]')].map(k => [k.dataset.keybindLabel, k.textContent])));
        await page.evaluate(() => { toggleEscMenu(true); showEscSection('settingsSection'); });
        await page.waitForTimeout(300);
        await page.locator('#settingsSection .wod-keybinds').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, 'pause-menu.png') });
        await page.locator('#settingsSection [data-keybind="stop"][data-slot="1"]').click();
        await page.keyboard.press('Escape');
        res.escInMatch = await page.evaluate(() => !UI.escMenu.classList.contains('hidden') && !wodKeybinds.capture);
        res.errors = errs.all();
    } finally { await browser.close(); await close(); }
    console.log(JSON.stringify(res, null, 1));
    assert.equal(res.rows, 8, 'eight actions');
    assert.equal(res.defaults, 'W ↑ A ← S ↓ D → = Num + - Num − Spacebar — H —', 'the defaults');
    assert.ok(res.waiting && res.bound.label === 'I' && res.bound.saved[0] === 'KeyI', 'a key button waits, takes the key and saves it');
    assert.ok(res.moved.up[0] === '' && res.moved.left[0] === 'KeyI' && /Pan up/.test(res.moved.note), 'a taken key moves over');
    assert.ok(res.reserved.slot === '' && /kept/.test(res.reserved.note), 'digits are reserved');
    assert.ok(res.escCancel, 'Esc cancels without closing Settings');
    assert.equal(res.cleared, '', 'Backspace clears');
    assert.ok(res.reset, 'Reset to defaults');
    assert.ok(res.pan.I < -300 && res.pan.K > 300 && res.pan.W === 0 && res.pan.ArrowUp === 0 && res.pan.S === 0, 'the saved keys pan, the old ones do not: ' + JSON.stringify(res.pan));
    assert.ok(res.zoom.in > 1.1 && res.zoom.back, 'O zooms in, - back out');
    assert.ok(res.pause.before > 0 && res.pause.P === 0 && res.pause.Space === 0 && res.pause.P2 > 0, 'P pauses and resumes, Space does nothing: ' + JSON.stringify(res.pause));
    assert.ok(res.help.panUp === 'I' && res.help.panDown === 'K' && res.help.pause === 'P' && res.help.stop === 'H', 'the help guide follows');
    assert.ok(res.escInMatch, 'Esc while a key waits keeps the pause menu open');
    assert.deepEqual(res.errors, [], 'no page errors');
    console.log('verify-keybinds: OK');
})().catch(e => { console.error(e); process.exit(1); });
