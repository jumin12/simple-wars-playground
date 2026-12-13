'use strict';
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'..'),OUT=path.join(ROOT,'output/ai-opening-economy');
fs.mkdirSync(OUT,{recursive:true});
const server=http.createServer((req,res)=>{
    let file=path.resolve(ROOT,'.'+decodeURIComponent(req.url.split('?')[0]==='/'?'/index.html':req.url.split('?')[0]));
    if(!file.startsWith(ROOT+path.sep))return res.writeHead(403).end();
    if(process.env.BASELINE){const o=path.join(OUT,'baseline',path.relative(ROOT,file));if(fs.existsSync(o))file=o;}
    fs.readFile(file,(error,body)=>{if(error)return res.writeHead(404).end();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.mp3':'audio/mpeg','.ogg':'audio/ogg'})[path.extname(file)]||'application/octet-stream');res.end(body);});
});
(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:960}}),page=await context.newPage();
    const errors=[],results={};page.on('pageerror',e=>errors.push(e.stack));
    await context.routeWebSocket(/.*/,s=>{s.onMessage(()=>{});s.send(JSON.stringify({t:'welcome',online:0,lobbies:[]}));});
    try{
        await page.goto('http://127.0.0.1:'+server.address().port+'/?autostart=1');
        await page.waitForFunction(()=>gameState==='PLAYING'&&gameData._matchReadyForEndChecks,null,{timeout:180000});
        await page.evaluate(()=>{
            setGameSpeed(0,true);cancelAnimationFrame(animationFrameId);wodDismissChangelogPopup();wodCloudCanSync=()=>false;
            window.h=(q,r=0)=>gameData.hexes[q+','+r];
            window.town=(q,r,owner,id)=>{const p=h(q,r);p.type='urban';p.cityId=id;p.owner=owner;const c={id,name:id,q,r,x:p.x,y:p.y,owner,hp:1000,maxHp:1000,hasFactory:false,hasFarm:false,hasHarbor:false};gameData.cities.push(c);return c;};
            window.unit=(q,r=0,type='light',owner=2)=>{const p=h(q,r),u=createUnitAt(type,p.x,p.y,owner,{startSpawn:true});u.x=u._drawX=p.x;u.y=u._drawY=p.y;u.isGeneral=false;return u;};
            window.refresh=()=>{gameData.unitSpatialGrid=buildUnitSpatialGrid();gameData._citySupplyCache=null;gameData._generalAuraCache=null;gameData._aiCombatContexts={};gameData._aiLocalSituation=new WeakMap();};
            window.world=(profile='balanced',fog=false,n=2,cash=10000)=>{
                wodPrepareForNewMatch({keepLiveMap:true});WOD.makeBlankMap(28);gameState='PLAYING';gameData.menuAttractMode=false;
                gameData.mp={enabled:false};gameData._campaignRun=null;gameData._matchReadyForEndChecks=false;gameData.fogOfWar=fog;
                gameData.entities=[];gameData.cities=[];gameData.forts=[];gameData.hospitals=[];gameData.bridges=[];gameData.constructionJobs=[];gameData.selection=[];gameData.alliances=[];
                gameData.aiTaskForces={};gameData.aiBattlePlans={};gameData.aiNavalPlans={};gameData.aiCommanderProfiles={2:profile};gameData._aiEconomyPlans={};gameData._aiEconomyClock=0;
                gameData._aiDefenseByOwner={};gameData._aiFrontOffensives={};gameData._aiMoveQueue=new Map();gameData._factionIntel={};
                gameData.aiTimer=gameData.aiStrategyTimer=gameData.convoyTimer=gameData._transportAiTimer=-1e6;gameData.aiMoneyByOwner={2:cash};gameData.aiManpowerByOwner={2:5000};gameData.money=gameData.manpower=100000;
                for(const p of gameData.hexList){p.type='grass';p.owner=p.q<0?2:1;p.cityId=null;}
                gameData._landIncomeCacheDirty=true;window.productionTrace=[];
                gameData.resourceSites=[];gameData._resourceSitesAuthored=false;gameData.lumberByOwner={1:100000,2:100000,3:100000,4:100000};
                window.homes=Array.from({length:n},(_,i)=>town(-18+i*10,0,2,'Home'+i));town(20,0,1,'Enemy');
                for(const c of homes)unit(c.q,c.r);
                for(let i=homes.length;i<7;i++)unit(-18+(i%3)*2,3+Math.floor(i/3)*2);
                const general=unit(-18,-3,'heavy');general.isGeneral=true;refresh();if(fog)wodFogFactionIntel(2,true);
            };
            window.pulse=()=>{refresh();wodRunAiSpawnBurstForOwner('2',{2:homes},{2:getOwnerIncome(2)},{2:getOwnerExpenses(2)});};
            window.productionTrace=[];window.sim=seconds=>{for(let i=0;i<seconds*20;i++){if(i%47===0){pulse();const key=homes.map(c=>Number(c.hasFactory)+','+Number(c.hasFarm)).join(';');if(window.productionTrace.at(-1)?.key!==key)window.productionTrace.push({t:gameData._aiEconomyClock,key});}wodBeginSimPfBudget(gameData.entities.length);gameData._wodPfFrameActive=true;try{update(.05);}finally{gameData._wodPfFrameActive=false;}wodDrainAiMoveQueue();}};
            window.jobs=()=>gameData.constructionJobs.filter(j=>j.owner===2).map(j=>({type:j.mode,city:homes.find(c=>c.q===j.cq&&c.r===j.cr)?.id,remaining:j.remaining,total:j.total}));
        });
        // Also exercise the ordinary generated match and its autonomous purchase
        // timer, rather than only invoking the planner in controlled fixtures.
        results.generatedOpening=await page.evaluate(()=>{
            const step=()=>{wodBeginSimPfBudget(gameData.entities.length);gameData._wodPfFrameActive=true;try{update(.05);}finally{gameData._wodPfFrameActive=false;}wodDrainAiMoveQueue();};
            for(let i=0;i<200;i++)step();
            const mine=s=>wodSiteTileOwner(s)===2,siteWork=s=>s.built===2||wodSiteConstructionJob(s)?.owner===2;
            const ownSites=gameData.resourceSites.filter(mine).length,sitesAt10=gameData.resourceSites.filter(s=>mine(s)&&siteWork(s)).length;
            const cities=gameData.cities.filter(c=>c.owner===2),factoryStarted=c=>c.hasFactory||gameData.constructionJobs.some(j=>j.owner===2&&j.mode==='factory'&&j.cq===c.q&&j.cr===c.r);
            const factoriesAt10=cities.filter(factoryStarted).length;let factoryTimes=[],allSitesAt=sitesAt10===3?10:null;
            const money=[];for(let i=0;i<20*590&&factoryTimes.length<cities.length;i++){if(i%400===0)money.push([Math.round(gameData._aiEconomyClock),Math.round(gameData.aiMoneyByOwner[2]),Math.round(getOwnerIncome(2)),Math.round(getOwnerExpenses(2)),Math.round(wodPlayerLumber(2)),gameData.entities.filter(u=>u.owner===2&&u.hp>0&&u.type!=='convoy').length]);{step();for(const c of cities)if(!factoryTimes.some(f=>f.id===c.id)&&factoryStarted(c))factoryTimes.push({id:c.id,t:Math.round(gameData._aiEconomyClock)});if(allSitesAt==null&&gameData.resourceSites.filter(s=>mine(s)&&siteWork(s)).length===3)allSitesAt=Math.round(gameData._aiEconomyClock);}}
            return{towns:cities.length,ownSites,sitesAt10,allSitesAt,factoriesAt10,factoryTimes,money,opening:gameData._aiEconomyPlans?.[2]?.openingEconomy};
        });
        await page.evaluate(()=>{const cities=gameData.cities.filter(c=>c.owner===2),xs=cities.map(c=>c.x),ys=cities.map(c=>c.y),x=(Math.min(...xs)+Math.max(...xs))/2,y=(Math.min(...ys)+Math.max(...ys))/2;const zoom=Math.min(1.3,(canvas.clientWidth-280)/Math.max(350,Math.max(...xs)-Math.min(...xs)+250),(canvas.clientHeight-300)/Math.max(300,Math.max(...ys)-Math.min(...ys)+250));gameData.camera={zoom,x:x*zoom-canvas.clientWidth/2,y:y*zoom-canvas.clientHeight/2};wodMarkTerrainFullDirty();updateTerrainCache();draw();});
        await page.screenshot({path:path.join(OUT,process.env.BASELINE?'generated-baseline.png':'generated-opening.png')});
        results.openings=[];
        for(const profile of ['balanced','deliberate','defensive','maneuver','amphibious','highland'])for(const fog of [false,true]){
            results.openings.push(await page.evaluate(({profile,fog})=>{
                world(profile,fog);const empty=homes.every(c=>!c.hasFactory&&!c.hasFarm);pulse();const first=jobs(),money=gameData.aiMoneyByOwner[2];pulse();pulse();
                const after=jobs(),reservation=gameData._aiEconomyPlans[2]?.economyReservation;wodUpdateConstruction(15.1);pulse(); // (the opening regiments trained)
                return{profile,fog,empty,first,money,after,reservation,trained:jobs()};
            },{profile,fog}));
        }
        results.otherOwners=[];
        for(const owner of [3,4])results.otherOwners.push(await page.evaluate(owner=>{
            world();for(const p of gameData.hexList)if(p.owner===2)p.owner=owner;for(const c of homes)c.owner=owner;for(const u of gameData.entities)if(u.owner===2)u.owner=owner;
            gameData.aiMoneyByOwner={[owner]:10000};gameData.aiManpowerByOwner={[owner]:5000};gameData.aiCommanderProfiles[owner]='balanced';gameData._landIncomeCacheDirty=true;refresh();
            wodRunAiSpawnBurstForOwner(String(owner),{[owner]:homes},{[owner]:getOwnerIncome(owner)},{[owner]:getOwnerExpenses(owner)});
            return{owner,jobs:gameData.constructionJobs.filter(j=>j.owner===owner).map(j=>j.mode),money:gameData.aiMoneyByOwner[owner]};
        },owner));
        results.existingInfrastructure=await page.evaluate(()=>{
            // 2026-12-08: since 2026-11-12 every commander but the methodical one first raises a regiment in each town (the opening
            // regiments, wodOpsOpening in js/ai/field-command.js); the methodical one builds at once, so the build order is measured with it.
            world('deliberate');for(const c of homes)c.hasFactory=true;pulse();return{jobs:jobs(),money:gameData.aiMoneyByOwner[2]};
        });
        results.savings=await page.evaluate(()=>{
            world('balanced',false,2,4500);pulse();const first=jobs(),saved=gameData._aiEconomyPlans[2];
            const protectedCash=!wodAiCanSpendOutsideReserve(2,'light',saved);
            gameData.aiMoneyByOwner[2]+=5500;pulse();return{first,protectedCash,after:jobs(),money:gameData.aiMoneyByOwner[2]};
        });
        results.defense=await page.evaluate(()=>{
            // 2026-12-08: since 2026-11-18 an enemy merely in range of a town no longer stops its production (isCitySiegeBlockedForProduction,
            // js/world.js); one in its streets does, which is the urgent defense checked here.
            world();unit(homes[0].q,0,'light',1);refresh();pulse();return{jobs:jobs(),reservation:gameData._aiEconomyPlans[2]?.economyReservation};
        });
        results.understrength=await page.evaluate(()=>{
            world();for(const u of gameData.entities.filter(u=>u.owner===2).slice(2))u.hp=0;refresh();pulse();return{jobs:jobs(),reservation:gameData._aiEconomyPlans[2]?.economyReservation};
        });
        if(!process.env.BASELINE){
            results.progress=[];
            for(const n of [1,2])results.progress.push(await page.evaluate(n=>{
                // 2026-12-08: the methodical commander, who raises no opening regiments (wodOpsOpening, since 2026-11-12), starts the
                // factories on the first pulse, which this timing check needs.
                world('deliberate',false,n);pulse();wodUpdateConstruction(59.9);const early=homes.every(c=>!c.hasFactory);wodUpdateConstruction(.11);pulse();
                const factories=homes.every(c=>c.hasFactory),second=jobs();sim(160);
                return{n,early,factories,second,farms:homes.every(c=>c.hasFarm),jobs:jobs(),state:gameData._aiEconomyPlans[2]?.openingEconomy};
            },n));
            results.combinedArms=[];
            for(const profile of ['balanced','highland'])for(const fog of [false,true])results.combinedArms.push(await page.evaluate(({profile,fog})=>{
                // 2026-12-08: towns earn less than when this was written (a factory 12 not 15 since 12-06, no flat $12 a second for holding a
                // town since 12-08: this fixture earns about $50 a second at eight minutes, was $62), so the first tank comes at about
                // 450-560 s instead of before 480 s; the window is ten minutes.
                world(profile,fog);const start=gameData.aiMoneyByOwner[2];sim(600);const army=gameData.entities.filter(u=>u.owner===2&&u.hp>0),events=gameData._aiDecisionLog?.owners[2]?.events||[];
                return{profile,fog,factories:homes.filter(c=>c.hasFactory).length,farms:homes.filter(c=>c.hasFarm).length,motorized:army.filter(u=>u.type==='motorized').length,armor:army.filter(u=>u.type==='heavy'&&!u.isGeneral).length,money:gameData.aiMoneyByOwner[2],income:getOwnerIncome(2),upkeep:getOwnerExpenses(2),investmentCount:gameData._aiDecisionLog?.owners[2]?.counts.investment||0,timeline:window.productionTrace,mpIncome:getOwnerManpowerIncome(2),count:army.length,start};
            },{profile,fog}));
            results.capturedTown=await page.evaluate(()=>{
                world();for(const c of homes)c.hasFactory=c.hasFarm=true;pulse();const c=town(-8,10,2,'Captured');unit(c.q,c.r);homes.push(c);pulse();return{newTown:jobs().filter(j=>j.city===c.id),targets:gameData._aiEconomyPlans[2].openingEconomy.towns,reasons:wodAiDiagnostics(2).events.filter(e=>e.event==='investment'&&e.city===c.id).map(e=>e.reason)};
            });
            await page.evaluate(()=>{
                world();pulse();UI.mainMenu.classList.add('hidden');UI.panels.forEach(p=>p.classList.add('hidden'));UI.inGameUI.style.display='block';
                gameData.camera={zoom:1.3,x:-1100,y:-420};wodMarkTerrainFullDirty();updateTerrainCache();draw();
            });
            await page.screenshot({path:path.join(OUT,'opening-factories.png')});
        }
        fs.writeFileSync(path.join(OUT,process.env.BASELINE?'baseline-results.json':'results.json'),JSON.stringify({results,errors},null,2));
        console.log(JSON.stringify(results,null,2));
        if(!process.env.OBSERVE_ONLY){
            // (since 2026-12-09 lumber prices are doubled: the 600 starting lumber pays for two sites, and the third waits
            // for lumber, about 50 s)
            assert(results.generatedOpening.ownSites===3&&results.generatedOpening.sitesAt10>=2&&results.generatedOpening.allSitesAt!=null&&results.generatedOpening.allSitesAt<=150,'the computer builds on its resource sites first in an ordinary generated match, two at once and the third within 150 s: '+JSON.stringify([results.generatedOpening.sitesAt10,results.generatedOpening.allSitesAt]));
            // (a site pays back in about four minutes, a factory in eleven; the field command keeps the money put by)
            // 2026-12-08: a town earns less since 12-08 (no flat $12 a second for holding a town: about +$10 a second net at the start,
            // was +$18), so after the opening regiments and the three sites the $5,000 for a factory takes longer to save: the first
            // factory starts at about 85-260 s over ten generated matches (it was well inside two minutes); the window is six minutes.
            // Until the same day's fix in wodAiEstablishEconomy (js/ai/economy.js) the savings went on recruits while the towns waited
            // for a guard, and about one opening in six had no factory after ten minutes.
            assert(results.generatedOpening.towns===2&&results.generatedOpening.factoryTimes[0]?.t<=360,'a town then starts a factory within six minutes through the autonomous economy timer');
            // 2026-12-08: since 2026-11-12 every commander but the methodical one (deliberate, defensive) first raises a regiment in each
            // town (wodOpsOpening, js/ai/field-command.js) and keeps the factory's money put by while they train; the factories follow
            // as the towns come free. The methodical commander still funds both factories at once.
            const methodical=['deliberate','defensive'];
            assert(results.openings.every(r=>r.empty&&r.after.length===2&&(methodical.includes(r.profile)?
                r.first.length===2&&r.first.every(j=>j.type==='factory'&&j.total===60)&&r.money===2000:
                r.first.length===2&&r.first.every(j=>j.type==='light'&&j.total===15)&&r.money===8000&&r.reservation?.type==='factory'&&r.trained.some(j=>j.type==='factory'&&j.total===60))),
                'both guarded starting towns fund paid factories, at once or right after their opening regiments, across every commander/fog mode');
            // 2026-12-08: every slot opens as faction 2 does with the same (balanced) commander: its opening regiments first (since 2026-11-12).
            const balancedOpening=results.openings.find(r=>r.profile==='balanced'&&!r.fog);
            assert(results.otherOwners.every(r=>r.jobs.length===2&&r.jobs.join()===balancedOpening.first.map(j=>j.type).join()&&r.money===balancedOpening.money),'all non-player faction slots share the opening rule');
            assert(results.existingInfrastructure.jobs.length===2&&results.existingInfrastructure.jobs.every(j=>j.type==='farm')&&results.existingInfrastructure.money===5200,'existing factories skip directly to farms without duplicate spending');
            assert(!results.savings.first.length&&results.savings.protectedCash&&results.savings.after.filter(j=>j.type==='factory').length===2,'save a shared opening budget without letting routine infantry consume it');
            assert(results.defense.jobs.some(j=>j.type==='light')&&results.defense.jobs.every(j=>!['factory','farm'].includes(j.type))&&!results.defense.reservation,'urgent town defense overrides opening investment');
            assert(results.understrength.jobs.some(j=>j.type==='light')&&!results.understrength.reservation,'a critically thin army recruits rather than saving for buildings');
            assert(results.progress.every(r=>r.early&&r.factories&&r.farms),'normal construction timers complete factories and farms at every starting town, including one-town matches');
            assert(results.combinedArms.every(r=>r.factories===2&&r.farms===2&&r.motorized>=1&&r.armor>=1),'actual funded economy supports both motorized infantry and additional armor');
            // 2026-12-08: since 2026-11-14 the economy's ordinary investment builds a captured town up (a farm first, then a factory, one at
            // a time: the develop rule in wodAiEconomyStep). The opening build order still leaves it alone: not among its towns, no factory,
            // nothing bought for it as 'opening-economy'.
            assert(!results.capturedTown.targets.includes('Captured')&&results.capturedTown.newTown.every(j=>j.type!=='factory')&&results.capturedTown.reasons.every(r=>r!=='opening-economy'),'capturing new territory does not restart opening spending');
            assert.deepEqual(errors,[]);
        }
    }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
