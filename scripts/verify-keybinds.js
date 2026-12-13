'use strict';
// Key bindings (js/keybinds.js). Settings, Controls: every action in six parts (Camera, Orders, Menus, Groups, Buildings,
// Units) with two keys each; a key button waits for the next key; a key another action had moves over (and the note
// says from where); Esc and Tab stay reserved, the number keys don't (they are the group keys, and move like any other);
// Esc cancels without closing Settings; Backspace clears; Reset to defaults. In a match the saved keys work and the old
// ones don't (pan, zoom about the screen's middle, pause, a group moved to another key, with Ctrl to save it); R
// retreats, B, U and T open and close Buildings, Units and Trade, and a building's or unit's key does what its card
// does, and shows on the card. The help guide's keys follow the bindings; in the pause menu's Settings, Esc while a key
// waits leaves the menu open. Screenshots go to output/keybinds.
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
        res.table = await page.evaluate(() => ({
            rows: document.querySelectorAll('#settingsPanel .wod-keybind-table tbody tr.wod-keybind-row').length,
            actions: WOD_KEYBIND_ACTIONS.length,
            sections: [...document.querySelectorAll('#settingsPanel .wod-keybind-section th')].map(t => t.textContent.trim()),
            labels: [...document.querySelectorAll('#settingsPanel .wod-keybind-row th')].map(t => t.textContent.trim()),
            keys: Object.fromEntries([...document.querySelectorAll('#settingsPanel .wod-keybind-row')].map(r => [r.querySelector('[data-keybind]').dataset.keybind,
                [...r.querySelectorAll('.wod-keybind-key')].map(b => b.textContent.trim()).join(' ')])),
            codes: Object.values(wodKeybindDefaults()).flat().filter(Boolean),
        }));
        await key('panUp', 0).click();
        res.waiting = await key('panUp', 0).evaluate(b => b.classList.contains('wod-keybind-key--waiting'));
        await page.keyboard.press('Backslash');
        res.bound = { label: (await key('panUp', 0).textContent()).trim(), saved: JSON.parse(await page.evaluate(() => localStorage.getItem('wodKeybinds'))).panUp };
        await key('panLeft', 0).click(); await page.keyboard.press('Backslash');
        res.moved = await page.evaluate(() => ({ up: wodKeybindMap().panUp, left: wodKeybindMap().panLeft, note: document.querySelector('#settingsPanel .wod-keybind-note').textContent }));
        await page.locator('#settingsPanel .wod-keybinds').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, 'settings-moved.png') });
        await key('pause', 1).click(); await page.keyboard.press('Tab');
        res.reserved = await page.evaluate(() => ({ slot: wodKeybindMap().pause[1], note: document.querySelector('#settingsPanel .wod-keybind-note').textContent }));
        await key('pause', 1).click(); await page.keyboard.press('Digit3');
        res.digit = await page.evaluate(() => ({ pause: wodKeybindMap().pause[1], group3: wodKeybindMap().group3, note: document.querySelector('#settingsPanel .wod-keybind-note').textContent }));
        await key('pause', 1).click(); await page.keyboard.press('Escape');
        res.escCancel = await page.evaluate(() => !wodKeybinds.capture && !document.getElementById('settingsPanel').classList.contains('hidden'));
        await key('stop', 0).click(); await page.keyboard.press('Backspace');
        res.cleared = await page.evaluate(() => wodKeybindMap().stop[0]);
        await page.locator('#settingsPanel .wod-keybind-section').last().scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, 'settings-units.png') });
        await page.click('#settingsPanel .wod-keybind-reset');
        res.reset = await page.evaluate(() => JSON.stringify(wodKeybindMap()) === JSON.stringify(wodKeybindDefaults()) && localStorage.getItem('wodKeybinds') === null);
        // (an older save of the eight first actions: the new actions keep their defaults unless a saved key took one)
        await page.evaluate(() => { localStorage.setItem('wodKeybinds', JSON.stringify({ panUp: ['KeyW', ''], pause: ['KeyF', ''] })); wodKeybinds.map = null; });
        res.oldSave = await page.evaluate(() => ({ pause: wodKeybindMap().pause, factory: wodKeybindMap().build_factory, retreat: wodKeybindMap().retreat, group1: wodKeybindMap().group1 }));

        // the saved keys in a match
        await page.evaluate(() => localStorage.setItem('wodKeybinds', JSON.stringify({ panUp: ['KeyI', ''], panDown: ['KeyK', ''], pause: ['KeyP', ''], zoomIn: ['KeyO', ''], group1: ['KeyG', ''] })));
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

        // groups on a moved key: Ctrl and G saves, G selects, 1 no longer does
        const pick = () => page.evaluate(() => { const lo = wodLocalPlayerOwner(); const u = gameData.entities.find(e => e.owner === lo && e.hp > 0 && e.type !== 'convoy' && !wodIsNavalUnit(e)); gameData.selection = u ? [u] : []; return u ? ensureUnitId(u) : null; });
        const uid = await pick();
        await page.keyboard.press('Control+KeyG');
        const saved = await page.evaluate(() => (gameData.controlGroups || {})['1'] || []);
        await page.evaluate(() => { gameData.selection = []; });
        await page.keyboard.press('Digit1');
        const by1 = await page.evaluate(() => gameData.selection.length);
        await page.keyboard.press('KeyG');
        res.group = { uid, saved, by1, byG: await page.evaluate(() => gameData.selection.map(u => u.uid)) };

        // R retreats (the order itself is counted, not where the unit goes)
        await page.evaluate(() => { window.__retreats = 0; const real = wodIssueRetreatOrder; window.wodIssueRetreatOrder = () => { window.__retreats++; return real() || 1; }; });
        await pick();
        await page.keyboard.press('KeyR');
        res.retreat = await page.evaluate(() => window.__retreats);
        await page.evaluate(() => { gameData.selection = []; });

        // B, U and T open and close their menus
        const dock = () => page.evaluate(() => ({ open: !document.getElementById('wodPcProdRoot').classList.contains('wod-pc-collapsed'),
            pane: document.querySelector('.wod-pc-prod-pane.active')?.dataset.wodPcPane, trade: wodTradeMenuOpen() }));
        res.menus = {};
        await page.keyboard.press('KeyB'); res.menus.B = await dock();
        await page.screenshot({ path: path.join(OUT, 'buildings-keys.png') });
        await page.keyboard.press('KeyU'); res.menus.U = await dock();
        await page.screenshot({ path: path.join(OUT, 'units-keys.png') });
        res.cardLayout = await page.evaluate(() => {
            const b = document.querySelector('#wodPcProdRoot .wod-pc-prod-pane[data-wod-pc-pane="units"] .build-btn[data-production-mode="light"]');
            const k = b.querySelector('.production-key').getBoundingClientRect(), i = b.closest('.unit-recruit-tile').querySelector('.unit-recruit-info').getBoundingClientRect();
            const n = b.querySelector('.production-name').getBoundingClientRect();
            return { keyTop: Math.round(k.top), infoBottom: Math.round(i.bottom), keyLeft: Math.round(k.left), nameRight: Math.round(n.right), card: Math.round(b.getBoundingClientRect().height) };
        });

        await page.keyboard.press('KeyU'); res.menus.U2 = await dock();
        await page.keyboard.press('KeyT'); res.menus.T = await dock();
        await page.keyboard.press('KeyT'); res.menus.T2 = await dock();
        res.cardKeys = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#wodPcProdRoot .build-btn[data-production-mode]')].map(b => [b.dataset.productionMode, b.querySelector('.production-key')?.textContent || ''])));
        // a building's and a unit's key click their cards (F: factory, Q: infantry)
        await page.evaluate(() => { window.__cards = []; for(const b of document.querySelectorAll('.build-btn[data-production-mode]')) b.addEventListener('click', () => window.__cards.push(b.dataset.productionMode)); });
        await page.evaluate(() => { gameData.money = 1e6; gameData.manpower = 1e6; gameData.lumberByOwner = Object.assign(gameData.lumberByOwner || {}, { 1: 1e5 }); });
        await page.keyboard.press('KeyF');
        res.factory = await page.evaluate(() => ({ cards: window.__cards.slice(), mode: gameData.buildMode || null }));
        await page.keyboard.press('Escape');
        await page.keyboard.press('KeyQ');
        res.infantry = await page.evaluate(() => ({ cards: window.__cards.slice(), mode: gameData.buildMode || null }));
        await page.keyboard.press('Escape');
        // (typing in a text box is not a key press for the game)
        await page.evaluate(() => { const i = document.createElement('input'); i.id = '__kbTyping'; document.body.append(i); i.focus(); });
        await page.keyboard.press('KeyF');
        res.typing = await page.evaluate(() => { const n = window.__cards.length; document.getElementById('__kbTyping').remove(); return n; });

        await page.evaluate(() => { toggleEscMenu(true); showEscSection('settingsSection'); });
        await page.waitForTimeout(300);
        await page.locator('#settingsSection .wod-keybinds').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, 'pause-menu.png') });
        await page.keyboard.press('KeyF');
        res.pausedKey = await page.evaluate(() => window.__cards.length);
        await page.locator('#settingsSection [data-keybind="stop"][data-slot="1"]').click();
        await page.keyboard.press('Escape');
        res.escInMatch = await page.evaluate(() => !UI.escMenu.classList.contains('hidden') && !wodKeybinds.capture);
        res.errors = errs.all();
    } finally { await browser.close(); await close(); }
    console.log(JSON.stringify(res, null, 1));
    assert.equal(res.table.rows, res.table.actions, 'every action has a row');
    assert.equal(res.table.rows, 40, 'forty actions');
    assert.deepEqual(res.table.sections, ['Camera', 'Orders', 'Menus', 'Groups', 'Buildings', 'Units'], 'the six parts');
    assert.equal(res.table.keys.panUp, 'W ↑'); assert.equal(res.table.keys.pause, 'Spacebar —'); assert.equal(res.table.keys.retreat, 'R —');
    assert.equal(res.table.keys.menuBuildings, 'B —'); assert.equal(res.table.keys.group1, '1 Num 1'); assert.equal(res.table.keys.group0, '0 Num 0');
    assert.equal(res.table.keys.build_factory, 'F —'); assert.equal(res.table.keys.train_light, 'Q —'); assert.equal(res.table.keys.train_supply, '; —');
    assert.ok(res.table.labels.includes('Select group 1') && res.table.labels.includes('Factory') && res.table.labels.includes('Infantry'), 'labels name the group, building or unit');
    assert.equal(res.table.codes.length, new Set(res.table.codes).size, 'no key is used twice by default');
    assert.ok(res.waiting && res.bound.label === '\\' && res.bound.saved[0] === 'Backslash', 'a key button waits, takes the key and saves it');
    assert.ok(res.moved.up[0] === '' && res.moved.left[0] === 'Backslash' && /Pan up/.test(res.moved.note), 'a taken key moves over');
    assert.ok(res.reserved.slot === '' && /reserved/.test(res.reserved.note), 'Tab is reserved');
    assert.ok(res.digit.pause === 'Digit3' && res.digit.group3[0] === '' && /Select group 3/.test(res.digit.note), 'a number key moves from its group');
    assert.ok(res.escCancel, 'Esc cancels without closing Settings');
    assert.equal(res.cleared, '', 'Backspace clears');
    assert.ok(res.reset, 'Reset to defaults');
    assert.ok(res.oldSave.pause[0] === 'KeyF' && res.oldSave.factory[0] === '' && res.oldSave.retreat[0] === 'KeyR' && res.oldSave.group1[0] === 'Digit1', 'an older save keeps its keys, new actions their free defaults: ' + JSON.stringify(res.oldSave));
    assert.ok(res.pan.I < -300 && res.pan.K > 300 && res.pan.W === 0 && res.pan.ArrowUp === 0 && res.pan.S === 0, 'the saved keys pan, the old ones do not: ' + JSON.stringify(res.pan));
    assert.ok(res.zoom.in > 1.1 && res.zoom.back, 'O zooms in, - back out');
    assert.ok(res.pause.before > 0 && res.pause.P === 0 && res.pause.Space === 0 && res.pause.P2 > 0, 'P pauses and resumes, Space does nothing: ' + JSON.stringify(res.pause));
    assert.ok(res.help.panUp === 'I' && res.help.panDown === 'K' && res.help.pause === 'P' && res.help.stop === 'H' && res.help.retreat === 'R' && res.help.menuTrade === 'T', 'the help guide follows');
    assert.ok(res.group.uid && res.group.saved.includes(res.group.uid) && res.group.by1 === 0 && res.group.byG.includes(res.group.uid), 'Ctrl+G saves group 1, G selects it, 1 does not: ' + JSON.stringify(res.group));
    assert.equal(res.retreat, 1, 'R retreats the selected units');
    assert.ok(res.menus.B.open && res.menus.B.pane === 'structures' && res.menus.U.open && res.menus.U.pane === 'units' && !res.menus.U2.open, 'B and U open their menus, U again closes it: ' + JSON.stringify(res.menus));
    assert.ok(res.menus.T.trade && !res.menus.T2.trade, 'T opens and closes Trade');
    assert.equal(res.cardKeys.factory, 'F'); assert.equal(res.cardKeys.light, 'Q'); assert.equal(res.cardKeys.supply, ';'); assert.equal(res.cardKeys.farm, '', 'G moved to group 1, so the granary card shows no key');
    assert.ok(res.cardLayout.keyTop >= res.cardLayout.infoBottom, 'the card key sits under the "i": ' + JSON.stringify(res.cardLayout));
    assert.deepEqual(res.factory.cards, ['factory'], 'F clicks the factory card');
    assert.equal(res.factory.mode, 'factory', 'and places a factory');
    assert.deepEqual(res.infantry.cards, ['factory', 'light'], 'Q clicks the infantry card');
    assert.equal(res.infantry.mode, 'light', 'and recruits infantry');
    assert.equal(res.typing, 2, 'keys typed in a text box do nothing');
    assert.equal(res.pausedKey, 2, 'building keys do nothing while the pause menu is open');
    assert.ok(res.escInMatch, 'Esc while a key waits keeps the pause menu open');
    assert.deepEqual(res.errors, [], 'no page errors');
    console.log('verify-keybinds: OK');
})().catch(e => { console.error(e); process.exit(1); });
