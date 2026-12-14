'use strict';
const H=require('./lib/harness');
// Marines train in a town with an admiralty, like other troops; docks train warships, transports and supply ships only.
// (Marines were trained at docks until 2026-12-13, when the player asked for them in the admiralty's town.)
// Run: node scripts/verify-marine-admiralty.js
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const ROOT=path.resolve(__dirname,'..'),OUT=path.join(ROOT,'output/marine-admiralty');fs.mkdirSync(OUT,{recursive:true});
const server=H.createStaticServer({extraRoots:[process.env.BASELINE&&path.join(OUT,'baseline')]});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await H.launchBrowser(),context=await browser.newContext({viewport:{width:1440,height:960}}),page=await context.newPage(),errors=[],results={};page.on('pageerror',e=>errors.push(e.stack));await context.routeWebSocket(/.*/,s=>{s.onMessage(()=>{});s.send(JSON.stringify({t:'welcome',online:0,lobbies:[]}));});
try{await page.goto('http://127.0.0.1:'+server.address().port+'/?autostart=1');await page.waitForFunction(()=>gameState==='PLAYING'&&gameData._matchReadyForEndChecks,null,{timeout:180000});
 await page.evaluate(()=>{
  setGameSpeed(0,true);cancelAnimationFrame(animationFrameId);wodDismissChangelogPopup();wodCloudCanSync=()=>false;
  window.h=(q,r=0)=>gameData.hexes[q+','+r];
  window.town=(q,r,owner,id)=>{const p=h(q,r);p.type='urban';p.cityId=id;p.owner=owner;const c={id,name:id,q,r,x:p.x,y:p.y,owner,hp:1000,maxHp:1000};gameData.cities.push(c);return c;};
  window.unit=(q,r=0,type='light',owner=1)=>{const p=h(q,r),u=createUnitAt(type,p.x,p.y,owner,{startSpawn:true});u.x=u._drawX=p.x;u.y=u._drawY=p.y;u.isGeneral=false;return u;};
  window.world=()=>{wodPrepareForNewMatch({keepLiveMap:true});WOD.makeBlankMap(28);gameState='PLAYING';gameData.menuAttractMode=false;gameData.mp={enabled:false};gameData._campaignRun=null;gameData._matchReadyForEndChecks=false;gameData.fogOfWar=false;gameData.entities=[];gameData.nextUnitId=1;gameData.cities=[];gameData.forts=[];gameData.hospitals=[];gameData.bridges=[];gameData.selection=[];gameData.constructionJobs=[];gameData.alliances=[];gameData._generalAuraCache=null;gameData._aiEconomyClock=0;gameData.aiTimer=gameData.aiStrategyTimer=gameData.convoyTimer=gameData._transportAiTimer=-1e6;gameData.aiTaskForces={};gameData.aiBattlePlans={};gameData.aiNavalPlans={};gameData._aiDefenseByOwner={};gameData._aiFrontOffensives={};gameData._aiCombatContexts={};gameData._aiLocalSituation=new WeakMap();gameData._factionIntel={};gameData._aiMoveQueue=new Map();gameData.money=gameData.manpower=100000;gameData.aiMoneyByOwner={2:100000};gameData.aiManpowerByOwner={2:100000};for(const p of gameData.hexList){p.type='grass';p.owner=p.q<=0?1:2;p.cityId=null;}town(-20,0,1,'Home');town(20,0,2,'Enemy');};
  window.refresh=()=>{gameData.unitSpatialGrid=buildUnitSpatialGrid();gameData._citySupplyCache=null;gameData._generalAuraCache=null;gameData._aiCombatContexts={};gameData._aiLocalSituation=new WeakMap();};
  window.sim=seconds=>{for(let i=0;i<seconds*20;i++){refresh();wodBeginSimPfBudget(gameData.entities.length);gameData._wodPfFrameActive=true;try{update(.05);}finally{gameData._wodPfFrameActive=false;}wodDrainAiMoveQueue();}};
  window.march=seconds=>{for(let i=0;i<seconds*20;i++){gameData._aiEconomyClock+=.05;refresh();wodBeginSimPfBudget(gameData.entities.length);for(const u of gameData.entities){moveUnitTowardTarget(u,.05);}}};
 });
 results.rules=[];
 for(const owner of [1,2])results.rules.push(await page.evaluate(owner=>{
  world();for(const p of gameData.hexList){p.type=p.q>=6?'water':'grass';p.owner=isWaterHex(p)?0:owner;}
  gameData.money=1e7;gameData.manpower=1e7;gameData.aiMoneyByOwner={[owner]:1e7};gameData.aiManpowerByOwner={[owner]:1e7};gameData.lumberByOwner={1:5000,2:5000};
  const inland=town(-8,0,owner,'Inland'),port=town(3,0,owner,'Port');gameData.docks=[];inland._admiraltyDocked=port._admiraltyDocked=true;
  wodCompleteDock({q:5,r:0,owner},{quiet:true});const dock=gameData.docks[0];refresh();
  const out={owner};
  out.noAdmiralty={town:cityEligibleForBuildPlacementForOwner(inland,'marine',owner),why:wodExplainBuildBlockReason('marine',owner,null)};
  inland.hasHarbor=true;refresh();
  out.admiraltyTown=cityEligibleForBuildPlacementForOwner(inland,'marine',owner);
  out.otherTown={ok:cityEligibleForBuildPlacementForOwner(port,'marine',owner),why:wodExplainBuildBlockReason('marine',owner,port)};
  out.dockMarine=wodDockEligibleForMode(dock,'marine',owner);
  out.dockShip=wodDockEligibleForMode(dock,'ship',owner);
  out.portShip=cityEligibleForBuildPlacementForOwner(port,'ship',owner);
  out.repeat={dock:wodRepeatFitError(dock,'marine',owner),port:wodRepeatFitError(port,'marine',owner),inland:wodRepeatFitError(inland,'marine',owner)};
  if(owner===2)out.ai={inland:wodAiProductionAvailable(inland,'marine',owner),port:wodAiProductionAvailable(port,'marine',owner),fits:wodAiRecruitTownFits(inland,'marine',{expedition:{sea:new Set(['9,0'])}})};
  // train one in the admiralty's town: it comes out beside that town
  const queued=wodApplyBuildAtCityForOwner(inland,'marine',owner);const job=(gameData.constructionJobs||[]).find(j=>j.mode==='marine');
  out.queued={queued,at:job&&job.cq+','+job.cr};
  sim(25);const m=gameData.entities.find(u=>u.type==='marine'&&u.owner===owner);
  out.spawned=m?{dInland:Math.hypot(m.x-inland.x,m.y-inland.y)/((gameData.hexRadius||20)*1.35),dDock:Math.hypot(m.x-dock.x,m.y-dock.y)/((gameData.hexRadius||20)*1.35)}:null;
  if(owner===1){wodOpenDockCard(dock);out.dockCard=[...document.querySelectorAll('#wodDockCard [data-dock-act]')].map(b=>b.dataset.dockAct).filter(a=>a!=='close');wodCloseDockCard();}
  return out;
 },owner));
 for(const r of results.rules){
  const s=JSON.stringify(r);
  assert(!r.noAdmiralty.town&&/Build an admiralty in one of your towns first\. Marines train in that town\./.test(r.noAdmiralty.why),'no admiralty: no marines '+s);
  assert(r.admiraltyTown,'the admiralty town trains marines '+s);
  assert(!r.otherTown.ok&&/Marines train in a town with an admiralty/.test(r.otherTown.why),'a town without one does not '+s);
  assert(!r.dockMarine&&r.dockShip&&r.portShip,'docks train ships, not marines '+s);
  assert(r.repeat.dock==='Docks train only ships.'&&/admiralty/.test(r.repeat.port||'')&&r.repeat.inland===null,'repeat training follows the same rule '+s);
  assert(r.queued.queued&&r.queued.at==='-8,0','the order is the admiralty town\'s '+s);
  assert(r.spawned&&r.spawned.dInland<4&&r.spawned.dDock>8,'the marines come out beside their town '+s);
  if(r.ai)assert(r.ai.inland&&!r.ai.port&&r.ai.fits,'the computer follows the same rule '+s);
  if(r.dockCard)assert(!r.dockCard.includes('marine')&&['ship','transport','supply'].every(m=>r.dockCard.includes(m)),'the dock card has no marines '+s);
 }
 assert(!errors.length,errors.join('\n'));
 fs.writeFileSync(path.join(OUT,'results.json'),JSON.stringify(results,null,2));
 console.log(JSON.stringify(results.rules.map(r=>({owner:r.owner,spawned:r.spawned,ai:r.ai,dockCard:r.dockCard}))));
 console.log('verify-marine-admiralty: OK');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
