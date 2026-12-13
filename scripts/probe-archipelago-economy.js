'use strict';
// Debug probe: the computer's naval economy in verify-archipelago-logistics' economy case, with what it decided.
const H = require('./lib/harness'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'verify-archipelago-logistics.js'), 'utf8');
const setup = src.slice(src.indexOf('window.resetWaterTest='), src.indexOf('  });', src.indexOf('window.testTown=')));
const econ = src.slice(src.indexOf('results.economy=await page.evaluate(()=>{') + 'results.economy=await page.evaluate(()=>{'.length);
const body = econ.slice(0, econ.indexOf('for(let i=0;i<9;i++)'));
(async () => {
    const server = H.createStaticServer();
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const browser = await H.launchBrowser(), page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => console.log('PAGEERROR', e.stack));
    try {
        await page.goto('http://127.0.0.1:' + server.address().port + '/?autostart=1');
        await page.waitForFunction(() => gameState === 'PLAYING' && gameData._matchReadyForEndChecks, null, { timeout: 180000 });
        await page.evaluate('setGameSpeed(0,true);wodDismissChangelogPopup();' + setup);
        await page.evaluate(() => { window._probeLumber = true; });
        const out = await page.evaluate('(()=>{' + body.replace('port.hasHarbor=rear.hasHarbor=false;', 'port.hasHarbor=rear.hasHarbor=false;gameData.docks=[];gameData.lumberByOwner={1:5000,2:5000};') + `
            const log=[];
            for(let i=0;i<9;i++){
                wodRunAiSpawnBurstForOwner('2',{2:home},{2:200},{2:6});
                const p=gameData._aiEconomyPlans[2]||{};
                log.push({i,jobs:gameData.constructionJobs.map(j=>j.mode+(j.cq!=null?'@'+j.cq+','+j.cr:'')),docks:(gameData.docks||[]).map(d=>d.owner+'@'+d.q+','+d.r),naval:p.navalReservation&&p.navalReservation.type,island:!!p.islandDemand,
                    coast:home.map(c=>c.id+':'+wodAiNavalTown(c,2)+'/'+!!wodDockSpotNear(c,2)+'/'+!!wodAiDockSpotFor(c,2)),adm:wodOwnerHasAdmiralty(2),cash:Math.round(gameData.aiMoneyByOwner[2]),idle:p.idleReason,saving:p.savingFor,lumber:wodHasLumberFor(2,'dock'),fund:wodOpsTune(2).navalFund,yard:home.map(c=>wodAiTownYardUseful(c,2)),siege:home.map(c=>isCitySiegeBlockedForProduction(c))});
                wodUpdateConstruction(60);gameData._aiEconomyClock+=70;
            }
            return log;})()`);
        for (const l of out) console.log(JSON.stringify(l));
    } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
