'use strict';
// Community maps (js/map-library.js, server/map-library.js) over a local relay, two players.
// A publishes the map in their Map Editor (Export to community: name, description, a picture) and a scenario (a map with
// mission events); B finds them in Community maps (search, Maps/Scenarios, era, sort), rates one (1-5 stars, changeable;
// nobody rates their own), buys the map (the card and the map show its price, 100 gold, and the 5 gold its maker gets; the
// game asks first) and plays it (it opens in skirmish setup with AI for its other factions), plays the scenario (not
// bought yet: the game offers it for sale first; it starts as a mission), opens a map in the editor and saves one to their
// own maps; the maker's gold rises 5 for each sale and they see the sales. Downloads count once per player.
// Only the author deletes a map. Everything is still there after the relay restarts. The screen fits a phone.
// Usage: node scripts/verify-map-library.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), { fork } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/map-library'); fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-')); let relay, relayPort, relayLog = '';
const harness = path.join(OUT, 'relay.cjs'); fs.writeFileSync(harness, `require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
async function startRelay(port) {
    if(!port) { const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); relayPort = probe.address().port; await new Promise(r => probe.close(r)); }
    relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_MAP_PUBLISH_GAP_MS: '3000', WOD_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
    for(let i = 0; i < 100; i++) { try { if((await fetch('http://127.0.0.1:' + relayPort + '/health')).ok) { await sleep(300); return; } } catch(_) {} await sleep(50); }
    throw Error('relay did not start: ' + relayLog);
}
const errors = []; let browser, url;
async function client(name, viewport = { width: 1440, height: 900 }) {
    const context = await browser.newContext({ viewport }); await context.addInitScript(ws => window.WOD_MP_WS_URL = ws, 'ws://127.0.0.1:' + relayPort);
    const page = await context.newPage(); page.on('pageerror', e => errors.push(name + ': ' + e.message));
    page.on('dialog', d => d.accept());
    await page.goto(url + '/'); await page.waitForFunction(() => typeof wodProgress === 'object' && WodMultiplayer.api.registered && gameState === 'MENU' && !window._wodBootBusy, null, { timeout: 90000 });
    await page.evaluate(name => { try { wodDismissChangelogPopup(); } catch(_) {} document.getElementById('mpDisplayName').value = name; wodProgress.profile.mpDisplayName = name; void wodMpRegisterWithServer(); }, name);
    await page.waitForFunction(name => wodProgress.profile.mpDisplayName === name && WodMultiplayer.api.registered && WodMultiplayer.api.mapLibrary, name, { timeout: 30000 });
    return { context, page, name };
}
const server = H.createStaticServer({ rewrite: (p, b) => p === '/index.html' ? H.injectHead(b, "<script>window.WOD_MP_WS_URL='ws://127.0.0.1:" + relayPort + "';</script>") : undefined });
const cards = c => c.page.evaluate(() => [...document.querySelectorAll('#wodCmList .wod-cm-card')].map(b => ({ id: b.dataset.cmId, name: b.querySelector('.wod-cm-card-name').textContent, by: b.querySelector('.wod-cm-card-by').textContent, stats: b.querySelector('.wod-cm-card-stats').textContent, tags: b.querySelector('.wod-cm-card-tags').textContent })));
const waitCards = (c, n) => c.page.waitForFunction(n => document.querySelectorAll('#wodCmList .wod-cm-card').length === n && !wodCm.busy, n, { timeout: 20000 });

(async() => {
    await startRelay(); await new Promise(r => server.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + server.address().port; browser = await H.launchBrowser();
    const res = {};
    try {
        const A = await client('Maker Ada'), B = await client('Player Bo');
        // (B has gold to buy maps with: each costs 100)
        await B.page.evaluate(() => { gameData.gold = 1000; flushGameProfileToWod(); WodMultiplayer.syncProgress(wodEnsurePlayerId(), wodBuildCloudSyncPayload()); });
        await sleep(800);
        // ---- A publishes the map in the editor
        await A.page.evaluate(() => openMapEditor());
        await A.page.waitForSelector('#editorRandom'); await A.page.evaluate(() => document.getElementById('editorRandom').click());
        await sleep(4000);
        await A.page.evaluate(() => document.getElementById('editorPublish').click());
        await A.page.waitForSelector('#wodCmPublishDlg:not(.hidden)');
        await A.page.fill('#wodCmPublishName', 'Twin Rivers');
        await A.page.fill('#wodCmPublishDesc', 'Two rivers, three bridges, one winner.');
        await A.page.screenshot({ path: path.join(OUT, 'publish-dialog.png') });
        res.publishThumb = await A.page.evaluate(() => /^data:image\/jpeg/.test(document.getElementById('wodCmPublishThumb').src));
        await A.page.click('#wodCmPublishGo');
        await A.page.waitForFunction(() => /Published/.test(document.getElementById('wodCmPublishMsg').textContent) || /could|large|name|connection/i.test(document.getElementById('wodCmPublishMsg').textContent), null, { timeout: 30000 });
        res.publishMsg = await A.page.evaluate(() => document.getElementById('wodCmPublishMsg').textContent);
        res.mapCells = await A.page.evaluate(() => WOD.exportMapData().hexList.length);
        await A.page.evaluate(() => { document.getElementById('wodCmPublishClose').click(); closeMapEditor(); });
        // ... and a scenario: a mission file (a map with mission events); not straight after the first (one map a few
        // seconds at most)
        res.tooSoon = await A.page.evaluate(async () => { try { await wodCmRequest('map_upload', { meta: { name: 'Too soon' }, gz: await wodCmGzip(JSON.stringify(WOD.exportMapData())) }); return 'accepted'; } catch(e) { return e.message; } });
        await sleep(3200);
        res.scenario = await A.page.evaluate(async () => {
            const data = await (await fetch('missions/mission_01_first_landing.json')).json();
            const r = await wodCmRequest('map_upload', { meta: { name: 'Beach Landing Remix', description: 'The first landing, again.', thumb: wodCmThumb(data) }, gz: await wodCmGzip(JSON.stringify(data)) });
            return r.item;
        });
        // a too-short name is refused
        await sleep(3200);
        res.badName = await A.page.evaluate(async () => { try { await wodCmRequest('map_upload', { meta: { name: 'X' }, gz: await wodCmGzip(JSON.stringify(WOD.exportMapData())) }); return 'accepted'; } catch(e) { return e.message; } });

        // ---- B finds them
        await B.page.evaluate(() => wodCommunityMapsOpen('menu'));
        await waitCards(B, 2);
        res.all = await cards(B);
        await B.page.screenshot({ path: path.join(OUT, 'community-maps.png') });
        await B.page.click('[data-cm-kind="scenario"]'); await waitCards(B, 1);
        res.scenariosOnly = (await cards(B)).map(c => c.name);
        await B.page.click('[data-cm-kind=""]'); await waitCards(B, 2);
        await B.page.fill('#wodCmSearch', 'rivers'); await sleep(400); await waitCards(B, 1);
        res.search = (await cards(B)).map(c => c.name);
        await B.page.fill('#wodCmSearch', 'maker ada'); await sleep(400); await waitCards(B, 2);
        res.searchAuthor = (await cards(B)).length;
        await B.page.fill('#wodCmSearch', ''); await sleep(400); await waitCards(B, 2);
        await B.page.selectOption('#wodCmSort', 'new'); await waitCards(B, 2);
        res.newest = (await cards(B)).map(c => c.name);
        // ---- B rates the map, then changes the rating; A can't rate their own
        const mapId = res.all.find(c => c.name === 'Twin Rivers').id, scenId = res.scenario.id;
        await B.page.click('[data-cm-id="' + mapId + '"]'); await sleep(200);
        await B.page.click('[data-cm-rate="5"]'); await sleep(800);
        await B.page.click('[data-cm-rate="4"]'); await sleep(800);
        res.rated = await B.page.evaluate(id => { const m = wodCm.items.find(i => i.id === id); return { rating: m.rating, count: m.ratingCount, mine: m.myRating }; }, mapId);
        res.ownRate = await A.page.evaluate(async id => { try { await wodCmRequest('map_rate', { id, stars: 5 }); return 'accepted'; } catch(e) { return e.message; } }, mapId);
        await B.page.screenshot({ path: path.join(OUT, 'detail.png') });
        // ---- B buys the map: its price and its maker's share are shown, and the game asks first
        res.forSale = await B.page.evaluate(() => ({ tag: document.querySelector('#wodCmList .wod-cm-card.selected .wod-cm-price')?.textContent || '', note: document.querySelector('#wodCmDetail .wod-cm-price-note')?.textContent || '', buy: document.querySelector('#wodCmDetail [data-cm-buy]')?.textContent || '', play: !!document.querySelector('#wodCmDetail [data-cm-play]') }));
        res.makerGold0 = await A.page.evaluate(() => gameData.gold | 0);
        await B.page.click('[data-cm-buy]');
        await B.page.waitForSelector('#wodConfirmDlg:not(.hidden)');
        res.buyDialog = await B.page.evaluate(() => ({ title: document.getElementById('wodConfirmDlgTitle').textContent, body: document.getElementById('wodConfirmDlgBody').textContent, ok: document.getElementById('wodConfirmDlgOk').textContent }));
        await B.page.screenshot({ path: path.join(OUT, 'buy-dialog.png') });
        await B.page.click('#wodConfirmDlgOk');
        await B.page.waitForSelector('#wodCmDetail [data-cm-play]', { timeout: 20000 });
        res.afterBuy = await B.page.evaluate(() => ({ gold: gameData.gold | 0, owned: !!wodCm.selected.owned, tag: document.querySelector('#wodCmList .wod-cm-card.selected .wod-cm-kind--owned')?.textContent || '' }));
        await A.page.waitForFunction(g => (gameData.gold | 0) === g + 5, res.makerGold0, { timeout: 20000 });
        await B.page.screenshot({ path: path.join(OUT, 'bought.png') });
        // ---- B plays the map: skirmish setup with it loaded
        await B.page.click('[data-cm-play]');
        await B.page.waitForFunction(() => !document.getElementById('setupPanel').classList.contains('hidden') && gameData.loadedCustomMap, null, { timeout: 30000 });
        res.play = await B.page.evaluate(() => ({ cells: gameData.hexList.length, ai: document.getElementById('setupAI').value, mission: !!gameData.mission && !!(gameData.mission.events || []).length }));
        // downloading it again does not count twice; a save to my maps; open in the editor
        res.save = await B.page.evaluate(async id => { await wodCommunityMapsOpen('menu'); await new Promise(r => setTimeout(r, 800)); wodCm.data.clear(); const m = wodCm.items.find(i => i.id === id); await wodCmSave(m); return { saved: wodGetSavedMapsList().some(s => s.name === 'Twin Rivers'), downloads: m.downloads }; }, mapId);
        res.edit = await B.page.evaluate(async id => { const m = wodCm.items.find(i => i.id === id); await wodCmOpenInEditor(m); await new Promise(r => setTimeout(r, 500)); return { open: document.getElementById('mapEditorApp').classList.contains('visible'), cells: WOD.exportMapData().hexList.length }; }, mapId);
        await B.page.evaluate(() => closeMapEditor());
        // ---- B plays the scenario, not bought yet: the game offers it for sale first; then it starts as a mission
        await B.page.evaluate(async id => { await wodCommunityMapsOpen('menu'); await new Promise(r => setTimeout(r, 800)); wodCm.selected = wodCm.items.find(i => i.id === id); wodCmRenderDetail(); void wodCmPlay(wodCm.selected); }, scenId);
        await B.page.waitForSelector('#wodConfirmDlg:not(.hidden)');
        res.scenDialog = await B.page.evaluate(() => document.getElementById('wodConfirmDlgTitle').textContent);
        await B.page.click('#wodConfirmDlgOk');
        await B.page.waitForFunction(() => gameState === 'PLAYING' && gameData._matchReadyForEndChecks !== undefined && gameData.mission, null, { timeout: 120000 });
        res.scenarioPlay = await B.page.evaluate(() => ({ playing: gameState === 'PLAYING', events: (gameData.mission.events || []).length, entry: gameData._selectedMissionEntry && gameData._selectedMissionEntry.community }));
        await B.page.evaluate(() => { setGameSpeed(0, true); returnToMenu(); });
        // ---- counts as A sees them; B can't delete A's map; A can
        res.counts = await A.page.evaluate(async () => { const r = await wodCmRequest('maps_list', { sort: 'top' }); return r.items.map(i => ({ name: i.name, downloads: i.downloads, rating: i.rating, count: i.ratingCount, mine: i.mine, kind: i.kind, sales: i.sales, earned: i.earned })); });
        res.makerGold = await A.page.evaluate(() => gameData.gold | 0);
        res.buyerGold = await B.page.evaluate(() => gameData.gold | 0);
        res.bDelete = await B.page.evaluate(async id => { try { await wodCmRequest('map_delete', { id }); return 'deleted'; } catch(e) { return e.message; } }, mapId);
        // ---- kept across a relay restart
        // (the file store writes its index within 1.5 s of a change; a kill on Windows skips the shutdown flush)
        await sleep(2000); relay.kill(); await sleep(800); await startRelay(relayPort);
        for(const c of [A, B]) await c.page.waitForFunction(() => WodMultiplayer.api.registered && WodMultiplayer.api.mapLibrary, null, { timeout: 60000 }).catch(() => {});
        res.afterRestart = await A.page.evaluate(async () => { for(let i = 0; i < 40 && !(WodMultiplayer.api.socketOpen && WodMultiplayer.api.registered); i++) await new Promise(r => setTimeout(r, 500)); const r = await wodCmRequest('maps_list', {}); return r.items.map(i => i.name + ':' + i.downloads + ':' + i.ratingCount).sort(); });
        res.aDelete = await A.page.evaluate(async id => { await wodCmRequest('map_delete', { id }); const r = await wodCmRequest('maps_list', {}); return r.items.map(i => i.name); }, mapId);
        // ---- a phone
        const P = await client('Phone Cy', { width: 390, height: 844 });
        await P.page.evaluate(() => wodCommunityMapsOpen('menu')); await waitCards(P, 1);
        res.phone = await P.page.evaluate(() => ({ page: document.documentElement.scrollWidth <= innerWidth, card: document.querySelector('#wodCmList .wod-cm-card').getBoundingClientRect().right <= innerWidth }));
        await P.page.screenshot({ path: path.join(OUT, 'phone.png') });
    } finally { if(browser) await browser.close(); try { relay.kill(); } catch(_) {} server.close(); }
    console.log(JSON.stringify(res, null, 1));
    assert.ok(res.publishThumb && /Published/.test(res.publishMsg), 'the editor publishes the map, with a picture: ' + res.publishMsg);
    assert.ok(/Wait a moment/.test(res.tooSoon), 'one map at a time: ' + res.tooSoon);
    assert.equal(res.scenario.kind, 'scenario', 'a map with mission events is published as a scenario');
    assert.ok(/name/i.test(res.badName), 'a map needs a name: ' + res.badName);
    assert.equal(res.all.length, 2, 'both are in Community maps');
    assert.ok(res.all.every(c => c.by === 'by Maker Ada'), 'with their author');
    assert.deepEqual(res.scenariosOnly, ['Beach Landing Remix'], 'Scenarios shows the scenario only');
    assert.deepEqual(res.search, ['Twin Rivers'], 'search finds by name');
    assert.equal(res.searchAuthor, 2, 'and by author');
    assert.deepEqual(res.newest, ['Beach Landing Remix', 'Twin Rivers'], 'Newest first');
    assert.deepEqual(res.rated, { rating: 4, count: 1, mine: 4 }, 'a rating can be changed: one vote per player');
    assert.ok(/own/i.test(res.ownRate), 'nobody rates their own map: ' + res.ownRate);
    assert.ok(/100 gold/.test(res.forSale.tag) && /costs 100 gold, paid once\. 5 gold of it goes to Maker Ada/.test(res.forSale.note) && res.forSale.buy === 'Buy for 100 gold' && !res.forSale.play, 'a map not bought shows its price and its maker\'s share, and Buy instead of Play: ' + JSON.stringify(res.forSale));
    assert.ok(res.buyDialog.title === 'Buy the map "Twin Rivers"?' && /costs 100 gold, paid once/.test(res.buyDialog.body) && /5 gold goes to its maker, Maker Ada/.test(res.buyDialog.body) && /You have 1000 gold/.test(res.buyDialog.body) && res.buyDialog.ok === 'Buy for 100 gold', 'the game asks first, with the price and the maker\'s share: ' + JSON.stringify(res.buyDialog));
    assert.deepEqual(res.afterBuy, { gold: 900, owned: true, tag: 'Owned' }, 'bought: 100 gold taken, the card says Owned');
    assert.equal(res.scenDialog, 'Buy the scenario "Beach Landing Remix"?', 'playing a scenario not bought offers it for sale first');
    assert.equal(res.buyerGold, 800, 'two maps bought: 200 gold');
    assert.equal(res.makerGold, res.makerGold0 + 10, 'the maker got 5 gold for each sale');
    assert.ok(res.play.cells === res.mapCells && res.play.ai >= '1' && !res.play.mission, 'Play loads the map into skirmish setup: ' + JSON.stringify(res.play));
    assert.ok(res.save.saved && res.save.downloads === 1, 'Save to my maps keeps it, and a second download by the same player is not counted: ' + JSON.stringify(res.save));
    assert.ok(res.edit.open && res.edit.cells === res.mapCells, 'Open in editor opens it in the Map Editor: ' + JSON.stringify(res.edit));
    assert.ok(res.scenarioPlay.playing && res.scenarioPlay.events > 0 && res.scenarioPlay.entry, 'a scenario starts as a mission: ' + JSON.stringify(res.scenarioPlay));
    const map = res.counts.find(c => c.name === 'Twin Rivers'), scen = res.counts.find(c => c.name === 'Beach Landing Remix');
    assert.ok(map && map.downloads === 1 && map.rating === 4 && map.count === 1 && map.mine && map.sales === 1 && map.earned === 5, 'the author sees the download, the rating and the sale: ' + JSON.stringify(res.counts));
    assert.ok(scen && scen.downloads === 1, 'the scenario counts its download');
    assert.ok(/author/i.test(res.bDelete), 'only the author deletes a map: ' + res.bDelete);
    assert.deepEqual(res.afterRestart, ['Beach Landing Remix:1:0', 'Twin Rivers:1:1'], 'maps, ratings and downloads survive a relay restart');
    assert.deepEqual(res.aDelete, ['Beach Landing Remix'], 'the author deletes their map');
    assert.ok(res.phone.page && res.phone.card, 'the screen fits a phone');
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('verify-map-library: OK');
    process.exit(0);
})().catch(e => { console.error(e); console.log(relayLog.slice(-1200)); try { relay.kill(); } catch(_) {} process.exit(1); });
