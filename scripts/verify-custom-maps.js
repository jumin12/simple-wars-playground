'use strict';
// Custom maps (js/map-library.js) and Missions › Custom (js/missions.js), over a local relay, with a player who owns no
// era but Modern:
//   - the main menu has one Custom maps button where Map Editor and Community maps were; it opens a panel with two tabs,
//     Community maps (the library) and Map editor (open the editor; your saved maps; the maps you shared)
//   - a saved scenario set in the Napoleonic era shows locked; Edit opens it in the editor in Modern (a notice says why),
//     the Napoleonic era cannot be picked there, and the editor's exit (labelled for it) returns to the Map editor tab
//   - Share publishes a saved map; it appears under Maps you shared (and as Yours in Community maps); played from
//     Community maps it is remembered for Missions › Custom
//   - Missions › Custom lists the saved maps and scenarios and the Community map played; the scenario starts as a
//     mission in the Modern era (no mission progress kept), the map opens the battle setup (Set up battle), and a unit
//     skin written into a custom map that the player does not own is dropped, while the game's own missions keep theirs
//   - once the Napoleonic era is owned the same scenario opens in it and the editor offers it
//   - Delete on a shared map takes it out of the library (asked first), Delete on a saved map removes it
//   - both tabs fit a phone without sideways scrolling
// Usage: node scripts/verify-custom-maps.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), { fork } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/custom-maps'); fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-')); let relay, relayPort, relayLog = '';
const harness = path.join(OUT, 'relay.cjs'); fs.writeFileSync(harness, `require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
async function startRelay() {
    const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); relayPort = probe.address().port; await new Promise(r => probe.close(r));
    relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_MAP_PUBLISH_GAP_MS: '0', WOD_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
    for(let i = 0; i < 100; i++) { try { if((await fetch('http://127.0.0.1:' + relayPort + '/health')).ok) { await sleep(300); return; } } catch(_) {} await sleep(50); }
    throw Error('relay did not start: ' + relayLog);
}
const errors = []; let browser, url;
const server = H.createStaticServer({ rewrite: (p, b) => p === '/index.html' ? H.injectHead(b, "<script>window.WOD_MP_WS_URL='ws://127.0.0.1:" + relayPort + "';</script>") : undefined });
const visible = (page, sel) => page.evaluate(sel => { const el = document.querySelector(sel); if(!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; }, sel);
const confirmYes = async page => { await page.waitForSelector('#wodConfirmDlg:not(.hidden)'); await page.click('#wodConfirmDlgOk'); await sleep(300); };

(async() => {
    await startRelay(); await new Promise(r => server.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + server.address().port; browser = await H.launchBrowser();
    const res = {};
    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
        await page.goto(url + '/'); await page.waitForFunction(() => typeof wodProgress === 'object' && WodMultiplayer.api.registered && gameState === 'MENU' && !window._wodBootBusy, null, { timeout: 90000 });
        await page.evaluate(() => { try { wodDismissChangelogPopup(); } catch(_) {} wodProgress.profile.mpDisplayName = 'Map Maker'; document.getElementById('mpDisplayName').value = 'Map Maker'; void wodMpRegisterWithServer(); });
        await page.waitForFunction(() => WodMultiplayer.api.registered && WodMultiplayer.api.mapLibrary, null, { timeout: 30000 });
        // ---- a player with only Modern, and two saved maps: a Napoleonic scenario and a plain map whose first unit
        // carries a skin they do not own
        res.seed = await page.evaluate(async () => {
            gameData.ownedUnitSkins = { nato: true };
            const scen = await (await fetch('missions/mission_01_first_landing.json')).json();
            scen.gamePeriod = 'napoleonic';
            const plain = JSON.parse(JSON.stringify(scen)); delete plain.mission; plain.gamePeriod = 'modern';
            plain.entities[0].skinOverride = 'goldenChip';
            wodSaveMapToLibraryWithName('Old Guard', { mapData: scen });
            wodSaveMapToLibraryWithName('Plain Field', { mapData: plain });
            window.__scen = scen; window.__plain = plain;
            return wodGetSavedMapsList().map(m => m.name);
        });
        assert.deepEqual(res.seed.slice(0, 2), ['Plain Field', 'Old Guard']);

        // ---- the main menu: one Custom maps button
        res.menu = await page.evaluate(() => [...document.querySelectorAll('.main-menu-btns .menu-btn')].map(b => b.textContent.trim()));
        assert.ok(res.menu.includes('Custom maps'), 'the Custom maps button ' + res.menu);
        assert.ok(!res.menu.includes('Map Editor') && !res.menu.includes('Community maps'), 'no separate Map Editor or Community maps buttons: ' + res.menu);
        await page.click('#wodCustomMapsBtn');
        await page.waitForSelector('#communityMapsPanel:not(.hidden)');
        res.title = await page.textContent('#communityMapsPanel h2');
        assert.equal(res.title.trim(), 'Custom maps');
        assert.ok(await visible(page, '#wodCmList'), 'Community maps is the first tab');
        assert.ok(!(await visible(page, '#wodCmSavedList')), 'the editor tab is hidden');
        await page.click('#wodCmTabEditor');
        assert.ok(await visible(page, '#wodCmSavedList') && !(await visible(page, '#wodCmList')), 'the Map editor tab');
        assert.equal(await page.getAttribute('#wodCmTabEditor', 'aria-selected'), 'true');
        res.saved = await page.evaluate(() => [...document.querySelectorAll('#wodCmSavedList [data-cms-id]')].map(c => ({ name: c.querySelector('.wod-cm-card-name').textContent, locked: !!c.querySelector('.wod-cm-era--locked'), tags: c.querySelector('.wod-cm-card-tags').textContent, buttons: [...c.querySelectorAll('button')].map(b => b.textContent) })));
        const oldGuard = res.saved.find(c => c.name === 'Old Guard'), plainCard = res.saved.find(c => c.name === 'Plain Field');
        assert.ok(oldGuard && oldGuard.locked && /Scenario/.test(oldGuard.tags) && /Napoleonic/.test(oldGuard.tags), 'the scenario shows its era locked ' + JSON.stringify(oldGuard));
        assert.ok(plainCard && !plainCard.locked && /Map/.test(plainCard.tags), 'the map ' + JSON.stringify(plainCard));
        assert.deepEqual(oldGuard.buttons, ['Edit', 'Share', 'Delete']);
        await page.waitForFunction(() => wodCm.shared && !wodCm.sharedBusy, null, { timeout: 15000 });
        res.sharedEmpty = await page.textContent('#wodCmSharedList');
        assert.match(res.sharedEmpty, /haven't shared a map yet/);
        await page.screenshot({ path: path.join(OUT, 'editor-tab.png') });

        // ---- Edit the Napoleonic scenario: in the editor in Modern
        await page.evaluate(() => { const card = [...document.querySelectorAll('#wodCmSavedList [data-cms-id]')].find(c => c.textContent.includes('Old Guard')); card.querySelector('[data-cms-act="edit"]').click(); });
        await page.waitForFunction(() => document.getElementById('mapEditorApp')?.classList.contains('visible'));
        await sleep(400);
        res.editor = await page.evaluate(() => {
            const sel = document.getElementById('editorMapPeriod');
            const napo = [...sel.options].find(o => o.value === 'napoleonic');
            sel.value = 'napoleonic'; sel.dispatchEvent(new Event('change'));
            return { period: gameData.gamePeriod, select: sel.value, napoDisabled: napo.disabled, napoText: napo.textContent, exit: document.getElementById('editorExitBtn').textContent,
                notes: [...document.querySelectorAll('.notification, .wod-toast, #notification, .wod-notification')].map(n => n.textContent).join(' | '),
                cells: WOD.exportMapData().hexList.length, events: (WOD.exportMapData().mission?.events || []).length, exported: WOD.exportMapData().gamePeriod };
        });
        assert.equal(res.editor.period, 'modern', 'a locked era opens in Modern ' + JSON.stringify(res.editor));
        assert.equal(res.editor.select, 'modern', 'and cannot be picked');
        assert.equal(res.editor.napoDisabled, true); assert.equal(res.editor.napoText, 'Napoleonic (locked)');
        assert.equal(res.editor.exported, 'modern', 'saved again it is a Modern map');
        assert.ok(res.editor.events > 0, 'the scenario is in the editor');
        assert.equal(res.editor.exit, '← Custom maps');
        await page.click('#editorExitBtn');
        await page.waitForSelector('#communityMapsPanel:not(.hidden)');
        assert.ok(await visible(page, '#wodCmSavedList'), 'the editor goes back to the Map editor tab');
        assert.ok(!(await visible(page, '#mainMenu .main-menu-btns')), 'not the main menu');

        // ---- Share the plain map
        await page.evaluate(() => { const card = [...document.querySelectorAll('#wodCmSavedList [data-cms-id]')].find(c => c.textContent.includes('Plain Field')); card.querySelector('[data-cms-act="share"]').click(); });
        await page.waitForSelector('#wodCmPublishDlg:not(.hidden)');
        assert.equal(await page.inputValue('#wodCmPublishName'), 'Plain Field');
        await page.click('#wodCmPublishGo');
        await page.waitForFunction(() => /Published|could|large|name|connection/i.test(document.getElementById('wodCmPublishMsg').textContent), null, { timeout: 30000 });
        res.publish = await page.textContent('#wodCmPublishMsg');
        assert.match(res.publish, /Published/);
        await page.click('#wodCmPublishClose');
        await page.waitForFunction(() => document.querySelectorAll('#wodCmSharedList [data-cmsh-id]').length === 1, null, { timeout: 15000 });
        res.shared = await page.evaluate(() => [...document.querySelectorAll('#wodCmSharedList [data-cmsh-id]')].map(c => ({ name: c.querySelector('.wod-cm-card-name').textContent, buttons: [...c.querySelectorAll('button')].map(b => b.textContent) })));
        assert.deepEqual(res.shared, [{ name: 'Plain Field', buttons: ['View', 'Delete'] }]);
        // View: the community tab, on your own maps, with it open (marked Yours)
        await page.click('#wodCmSharedList [data-cmsh-act="view"]');
        await page.waitForFunction(() => document.querySelectorAll('#wodCmList .wod-cm-card').length === 1 && !wodCm.busy, null, { timeout: 15000 });
        res.community = await page.evaluate(() => ({ tags: document.querySelector('#wodCmList .wod-cm-card .wod-cm-card-tags').textContent, detail: document.querySelector('#wodCmDetail h3')?.textContent, mine: wodCm.mine, del: !!document.querySelector('#wodCmDetail [data-cm-delete]') }));
        assert.ok(/Yours/.test(res.community.tags) && res.community.detail === 'Plain Field' && res.community.mine && res.community.del, JSON.stringify(res.community));
        await page.screenshot({ path: path.join(OUT, 'community-tab.png') });
        // play it from Community maps: the battle setup, remembered for Missions › Custom
        await page.click('#wodCmDetail [data-cm-play]');
        await page.waitForSelector('#setupPanel:not(.hidden)', { timeout: 20000 });
        res.recent = await page.evaluate(() => wodCustomRecentList().map(r => [r.name, r.kind]));
        assert.deepEqual(res.recent, [['Plain Field', 'map']]);
        res.droppedSkin = await page.evaluate(() => !gameData.entities.some(u => u.skinOverride));
        assert.ok(res.droppedSkin, 'a skin the player does not own is dropped from a community map');

        // ---- Missions › Custom
        await page.evaluate(() => { hidePanels(); showPanel('missions'); });
        await page.click('#wodMissionTabCustom');
        await page.waitForFunction(() => document.querySelectorAll('#wodMissionList .wod-mission-row--custom').length >= 3, null, { timeout: 15000 });
        res.missions = await page.evaluate(() => ({ heads: [...document.querySelectorAll('#wodMissionList .wod-mission-group-heading')].map(h => h.textContent),
            rows: [...document.querySelectorAll('#wodMissionList .wod-mission-row--custom')].map(r => r.textContent), customBtn: !document.getElementById('wodMissionCustomMapsBtn').classList.contains('hidden'),
            sub: document.getElementById('wodMissionPanelSub').textContent }));
        assert.deepEqual(res.missions.heads, ['Your maps and scenarios', 'Played from Community maps']);
        assert.ok(res.missions.rows.some(r => /Old Guard.*Scenario/.test(r) && /Napoleonic/.test(r) && /until you unlock the Napoleonic era/.test(r)), 'the locked scenario ' + res.missions.rows);
        assert.ok(res.missions.rows.filter(r => /Plain Field/.test(r)).length === 2, 'the saved map and the one played from Community maps');
        assert.ok(res.missions.customBtn, 'a Custom maps button on this tab');
        await page.screenshot({ path: path.join(OUT, 'missions-custom.png') });
        // the scenario: a mission, in Modern, with no mission progress kept
        await page.evaluate(() => { [...document.querySelectorAll('#wodMissionList .wod-mission-row--custom')].find(r => /Old Guard/.test(r.textContent)).click(); });
        await page.waitForFunction(() => /battle event/.test(document.getElementById('wodMissionMeta').textContent), null, { timeout: 10000 });
        assert.equal((await page.textContent('#wodMissionStartBtn')).trim(), 'Start mission');
        const before = await page.evaluate(() => JSON.stringify(wodProgress.missions || {}));
        await page.click('#wodMissionStartBtn');
        await page.waitForFunction(() => gameState === 'PLAYING' && !window._wodBootBusy, null, { timeout: 60000 });
        res.match = await page.evaluate(() => ({ period: wodGetMatchPeriod(), mission: !!gameData.mission, entry: gameData._selectedMissionEntry }));
        assert.equal(res.match.period, 'modern', 'the locked era plays as Modern ' + JSON.stringify(res.match));
        assert.ok(res.match.mission && res.match.entry.custom && res.match.entry.community, JSON.stringify(res.match));
        await page.evaluate(() => wodRecordMissionCompleted());
        assert.equal(await page.evaluate(() => JSON.stringify(wodProgress.missions || {})), before, 'no campaign progress from a custom scenario');
        await page.evaluate(() => returnToMenu());
        await page.waitForFunction(() => gameState === 'MENU');
        // the map: Set up battle
        await page.evaluate(() => { hidePanels(); showPanel('missions'); document.getElementById('wodMissionTabCustom').click(); });
        await page.waitForFunction(() => document.querySelectorAll('#wodMissionList .wod-mission-row--custom').length >= 3, null, { timeout: 15000 });
        await page.evaluate(() => { [...document.querySelectorAll('#wodMissionList .wod-mission-row--custom')].find(r => /Plain Field/.test(r.textContent)).click(); });
        await page.waitForFunction(() => /Set up battle to choose/.test(document.getElementById('wodMissionMeta').textContent), null, { timeout: 10000 });
        assert.equal((await page.textContent('#wodMissionStartBtn')).trim(), 'Set up battle');
        await page.click('#wodMissionStartBtn');
        await page.waitForSelector('#setupPanel:not(.hidden)', { timeout: 20000 });
        res.setup = await page.evaluate(() => ({ cells: gameData.hexList.length, skins: gameData.entities.filter(u => u.skinOverride).length, mission: gameData.mission }));
        assert.ok(res.setup.cells > 0 && res.setup.skins === 0 && !res.setup.mission, JSON.stringify(res.setup));
        // the game's own maps keep what they were made with
        res.official = await page.evaluate(() => {
            WOD.loadMapData(window.__plain, { official: true }); const skin = gameData.entities.filter(u => u.skinOverride).length;
            WOD.loadMapData(window.__scen, { official: true }); const period = gameData.gamePeriod;
            WOD.loadMapData(window.__scen); const custom = gameData.gamePeriod;
            return { skin, period, custom };
        });
        assert.deepEqual(res.official, { skin: 1, period: 'napoleonic', custom: 'modern' });

        // ---- with the Napoleonic era owned
        await page.evaluate(() => { gameData.ownedUnitSkins.napoleonic = true; hidePanels(); wodCustomMapsOpen('editor'); });
        await page.waitForSelector('#communityMapsPanel:not(.hidden)');
        res.ownedCard = await page.evaluate(() => !![...document.querySelectorAll('#wodCmSavedList [data-cms-id]')].find(c => c.textContent.includes('Old Guard')).querySelector('.wod-cm-era--locked'));
        assert.equal(res.ownedCard, false, 'no lock once owned');
        await page.evaluate(() => { [...document.querySelectorAll('#wodCmSavedList [data-cms-id]')].find(c => c.textContent.includes('Old Guard')).querySelector('[data-cms-act="edit"]').click(); });
        await page.waitForFunction(() => document.getElementById('mapEditorApp')?.classList.contains('visible'));
        await sleep(300);
        res.ownedEditor = await page.evaluate(() => ({ period: gameData.gamePeriod, disabled: [...document.getElementById('editorMapPeriod').options].find(o => o.value === 'napoleonic').disabled }));
        assert.deepEqual(res.ownedEditor, { period: 'napoleonic', disabled: false });
        await page.click('#editorExitBtn');
        await page.waitForSelector('#communityMapsPanel:not(.hidden)');

        // ---- deleting: the shared map (asked first), then a saved map
        await page.waitForFunction(() => document.querySelectorAll('#wodCmSharedList [data-cmsh-id]').length === 1, null, { timeout: 15000 });
        await page.click('#wodCmSharedList [data-cmsh-act="delete"]');
        res.confirmTitle = await page.evaluate(async () => { await new Promise(r => setTimeout(r, 200)); return document.getElementById('wodConfirmDlgTitle').textContent; });
        assert.equal(res.confirmTitle, 'Delete "Plain Field"?');
        await confirmYes(page);
        await page.waitForFunction(() => wodCm.shared && wodCm.shared.length === 0 && !wodCm.sharedBusy, null, { timeout: 15000 });
        res.libraryAfter = await page.evaluate(async () => (await wodCmRequest('maps_list', { mine: false, page: 0, sort: 'new', query: '', kind: '', era: '', players: 0 })).total);
        assert.equal(res.libraryAfter, 0, 'gone from the library for everyone');
        await page.evaluate(() => { [...document.querySelectorAll('#wodCmSavedList [data-cms-id]')].find(c => c.textContent.includes('Plain Field')).querySelector('[data-cms-act="delete"]').click(); });
        await confirmYes(page);
        res.savedAfter = await page.evaluate(() => [...document.querySelectorAll('#wodCmSavedList [data-cms-id]')].map(c => c.querySelector('.wod-cm-card-name').textContent));
        assert.deepEqual(res.savedAfter, ['Old Guard']);

        // ---- a phone
        await page.setViewportSize({ width: 390, height: 844 });
        await sleep(300);
        res.phone = await page.evaluate(() => { const p = document.querySelector('#communityMapsPanel .wod-cm-panel'); return { scroll: p.scrollWidth, client: p.clientWidth, doc: document.documentElement.scrollWidth }; });
        await page.screenshot({ path: path.join(OUT, 'phone-editor-tab.png') });
        assert.ok(res.phone.scroll <= res.phone.client + 1 && res.phone.doc <= 391, 'fits a phone ' + JSON.stringify(res.phone));
        await page.evaluate(() => { hidePanels(); showPanel('missions'); document.getElementById('wodMissionTabCustom').click(); });
        await sleep(500);
        res.phoneMissions = await page.evaluate(() => document.documentElement.scrollWidth);
        await page.screenshot({ path: path.join(OUT, 'phone-missions-custom.png') });
        assert.ok(res.phoneMissions <= 391, 'Missions › Custom fits a phone ' + res.phoneMissions);

        assert.deepEqual(errors, [], 'no page errors');
        console.log('verify-custom-maps: OK');
    } catch(e) {
        console.error(e);
        console.error(JSON.stringify(res, null, 1).slice(0, 3000));
        if(errors.length) console.error('page errors:', errors);
        process.exitCode = 1;
    } finally {
        await browser.close().catch(() => {});
        server.close();
        if(relay) relay.kill();
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
