'use strict';
// Plays through the game in a browser with ?i18nCollect=1 and writes every text it showed (page, dialogs, the map's
// canvas text) to scripts/i18n-runtime.json, for scripts/i18n-extract.js: the texts the game builds while playing that
// reading the code alone does not give (numbers, names and pieces put together).
// Usage: node scripts/i18n-collect.js     then   node scripts/i18n-extract.js
const H = require('./lib/harness');
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname);

(async() => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const texts = new Set();
    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        page.on('dialog', d => d.dismiss().catch(() => {}));
        const grab = async() => { for(const t of await page.evaluate(() => [...(wodI18n.collect || [])])) texts.add(t); };
        const step = async(label, fn, waitMs = 500, arg) => {
            try { await page.evaluate(fn, arg); await page.waitForTimeout(waitMs); } catch(e) { console.log('  (' + label + ': ' + e.message.split('\n')[0] + ')'); }
            await grab();
        };

        await H.gotoMenu(page, url, { query: 'i18nCollect=1' });
        await H.closeChangelog(page);
        await grab();
        console.log('menu: ' + texts.size);
        for(const p of ['setup', 'missions', 'shop', 'achievements', 'campaign', 'credits', 'helpGuide', 'settings', 'multiplayer', 'saves', 'mapLibrary', 'playMode', 'tutorialHelp']) {
            await step(p, id => { showPanel(id); }, 700);
            await step('menu', () => { returnToMenu(); }, 200);
        }
        await step('community maps', () => { wodCommunityMapsOpen('menu'); }, 700);
        await step('menu', () => { returnToMenu(); }, 200);
        await step('quests', () => { if(typeof wodQuestsRender === 'function') wodQuestsRender(); }, 300);
        console.log('panels: ' + texts.size);

        // (a skirmish, with the map drawn)
        await H.startSkirmish(page);
        await H.closeChangelog(page);
        for(let i = 0; i < 6; i++) { await H.stepGame(page, 15, { draw: true }); await page.waitForTimeout(300); await grab(); }
        // (each kind of unit selected, then a town)
        const kinds = await page.evaluate(() => [...new Set(gameData.entities.filter(u => u.owner === 1).map(u => u.type))]);
        for(const kind of kinds) {
            await step('select ' + kind, k => { deselectAllSelection(); wodApplyMapSelection(gameData.entities.find(u => u.owner === 1 && u.type === k)); draw(); }, 300, kind);
        }
        await step('select all', () => { deselectAllSelection(); wodApplyMapSelectionBatch(gameData.entities.filter(u => u.owner === 1).slice(0, 6)); draw(); }, 400);
        await step('city', () => { deselectAllSelection(); wodReplaceMapSelection(gameData.cities.find(c => c.owner === 1)); draw(); }, 400);
        await step('enemy', () => { deselectAllSelection(); wodReplaceMapSelection(gameData.entities.find(u => u.owner !== 1)); draw(); }, 400);
        await step('deselect', () => { deselectAllSelection(); draw(); }, 200);
        console.log('skirmish: ' + texts.size);
        await step('win', () => { for(const c of gameData.cities) c.owner = 1; for(const u of gameData.entities) if(u.owner !== 1) u.hp = 0; }, 200);
        for(let i = 0; i < 4; i++) { await H.stepGame(page, 2, { draw: true }); await page.waitForTimeout(400); }
        await grab();
        console.log('end: ' + texts.size);

        // (the first mission's briefing)
        await step('menu', () => { returnToMenu(); }, 400);
        await step('missions', () => { showPanel('missions'); }, 1200);
        try {
            await page.evaluate(() => { const b = document.querySelector('#missionsPanel [data-mission-id], #missionsPanel .mission-card button, #missionsPanel button.mission-start'); if(b) b.click(); });
            await page.waitForTimeout(1500);
        } catch(_) {}
        await grab();
        console.log('missions: ' + texts.size);
    } finally {
        await browser.close();
        await close();
    }
    const list = [...texts].sort();
    fs.writeFileSync(path.join(OUT, 'i18n-runtime.json'), JSON.stringify({ when: new Date().toISOString(), texts: list }, null, 1));
    console.log('Collected ' + list.length + ' texts -> scripts/i18n-runtime.json');
})().catch(e => { console.error(e); process.exit(1); });
