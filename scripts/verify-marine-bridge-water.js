'use strict';
// Marines swim even when a bridge stands somewhere on the map (js/movement.js wodSamplePosOnWalkableTerrain).
// The rule that keeps troops on a bank or a bridge out of the water beside a deck held marines too: once any bridge was
// built, a marine on dry land could not step into the water anywhere, so one sent across the sea walked to the beach
// and pushed at the water there, re-routing every few seconds (reported 2026-12-14). Two islands across a three-cell
// strait with a bridge ten cells to the south: the player's marine and a computer marine ordered across both swim
// straight over and stand on the far island; a marine sent into the strait gets there; infantry still walks round over
// the bridge (it may brush the water at the bridge's ends, but never swims the strait).
// Usage: node scripts/verify-marine-bridge-water.js
const H=require('./lib/harness');
const assert=require('assert/strict');
const server=H.createStaticServer({});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await H.launchBrowser(),page=await (await browser.newContext({viewport:{width:1280,height:800}})).newPage(),errors=[];page.on('pageerror',e=>errors.push(e.stack));
try{
 await page.goto('http://127.0.0.1:'+server.address().port+'/?autostart=1');await page.waitForFunction(()=>typeof gameData!=='undefined'&&gameState==='PLAYING'&&gameData._matchReadyForEndChecks,null,{timeout:120000});
 const res=await page.evaluate(()=>{setGameSpeed(0,true);cancelAnimationFrame(animationFrameId);wodDismissChangelogPopup();
  const h=(q,r=0)=>gameData.hexes[q+','+r];
  const world=()=>{wodPrepareForNewMatch({keepLiveMap:true});WOD.makeBlankMap(28);gameState='PLAYING';gameData.menuAttractMode=false;gameData.mp={enabled:false};gameData._campaignRun=null;gameData._matchReadyForEndChecks=false;gameData.fogOfWar=false;
   gameData.entities=[];gameData.cities=[];gameData.selection=[];gameData.forts=[];gameData.hospitals=[];gameData.bridges=[];gameData.constructionJobs=[];gameData.money=1e6;
   for(const p of gameData.hexList){const wet=Math.abs(p.q)<=1;p.type=wet?'water':'grass';p.owner=wet?0:p.r<-6?2:1;p.cityId=null;}
   for(const [id,q,r,o] of [['home',-11,0,1],['east',11,0,1],['north',-11,-10,2]]){const t=h(q,r);t.type='urban';t.cityId=id;t.owner=o;gameData.cities.push({id,name:id,q,r,x:t.x,y:t.y,owner:o,hp:1000,maxHp:1000});}
   gameData._wodPfVer=(gameData._wodPfVer||0)+1;gameData.landGeometryRevision=(gameData.landGeometryRevision||0)+1;gameData._waterBodies=null;
   wodRebuildBridgeHexIndex();placeBridgeSpan(1,-2,10,2,10,{editor:true,suppressNotes:true});
   for(let i=0;i<200&&gameData.constructionJobs.length;i++)wodUpdateConstruction(1);
   gameData._wodPfVer++;gameData.landGeometryRevision++;
   gameData.aiMoneyByOwner={2:0};gameData.aiManpowerByOwner={2:0};gameData._aiSuspended={hexes:gameData.hexes,owners:new Set([2])};};
  const unit=(type,q,r,o=1)=>{const p=h(q,r),u=createUnitAt(type,p.x,p.y,o,{startSpawn:true});u.x=u._drawX=p.x;u.y=u._drawY=p.y;u.isGeneral=false;return u;};
  const refresh=()=>{gameData.unitSpatialGrid=buildUnitSpatialGrid();gameData._generalAuraCache=null;gameData._citySupplyCache=null;};
  // runs the order, then reports where the unit ended, how long it was in the water and how often it was re-routed
  const run=(u,order,seconds)=>{refresh();order();wodPumpPlayerOrderQueue();let wet=0,away=0,lastPath=u.path,repaths=0;const g=u.orderTarget&&{x:u.orderTarget.x,y:u.orderTarget.y};
   for(let i=0;i<seconds*20;i++){if(wodPlayerOrderQueue.length)wodPumpPlayerOrderQueue();refresh();wodBeginSimPfBudget(gameData.entities.length);gameData._wodPfFrameActive=true;try{update(.05);}finally{gameData._wodPfFrameActive=false;}wodDrainAiMoveQueue();
    const c=getNearestHexToPoint(u.x,u.y);if(c&&isWaterHex(c)&&!wodUnitOnBridgeDeck(u)){wet+=.05;if(Math.abs(c.r-10)>2)away+=.05;}if(u.path!==lastPath){repaths++;lastPath=u.path;}}
   const c=getNearestHexToPoint(u.x,u.y);return{bridges:gameData.bridges.length,q:c.q,r:c.r,dry:!isWaterHex(c),moving:!!u.target,wet:Math.round(wet),away:Math.round(away),repaths,hp:Math.round(100*u.hp/u.maxHp)};};
  const click=(u,q,r)=>()=>{const p=h(q,r);gameData.selection=[u];issueMoveOrder({x:p.x,y:p.y});};
  const out={};
  world();{const u=unit('marine',-6,0);out.player=run(u,click(u,6,0),80);}
  world();{const u=unit('marine',-6,-8,2);const p=h(6,-8);out.computer=run(u,()=>assignUnitMoveAlongWaypoints(u,[{x:p.x,y:p.y}]),80);}
  world();{const u=unit('marine',-6,0);out.swim=run(u,click(u,0,0),60);}
  world();{const u=unit('light',-6,0);out.infantry=run(u,click(u,6,0),150);}
  return out;
 });
 console.log(JSON.stringify(res,null,1));
 assert.ok(res.player.bridges===1,'the bridge is built: '+JSON.stringify(res.player));
 assert.ok(res.player.q>=5&&res.player.dry&&!res.player.moving&&res.player.wet>0&&res.player.wet<40,'the player\'s marine swims across the strait and stands on the far island: '+JSON.stringify(res.player));
 assert.ok(res.computer.q>=5&&res.computer.dry&&!res.computer.moving&&res.computer.wet>0,'a computer marine swims across too: '+JSON.stringify(res.computer));
 assert.ok(Math.abs(res.swim.q)<=1&&!res.swim.dry&&!res.swim.moving,'a marine sent into the strait gets there: '+JSON.stringify(res.swim));
 assert.ok(res.infantry.q>=5&&res.infantry.dry&&res.infantry.away===0,'infantry walks round over the bridge and never swims the strait: '+JSON.stringify(res.infantry));
 assert.deepEqual(errors,[],'no page errors');
 console.log('verify-marine-bridge-water: OK');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
