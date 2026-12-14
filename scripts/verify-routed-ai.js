'use strict';
const H=require('./lib/harness');
// A routed unit runs on its own until it rallies, the computer's as much as the player's: it holds its fire (its card says
// it cannot attack until rallied) and the computer gives it no orders, not even its medical service's. Until 2026-12-13
// routed units shot back and the computer's medical service sent its routed regiments where it liked.
// Run: node scripts/verify-routed-ai.js
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const ROOT=path.resolve(__dirname,'..'),OUT=path.join(ROOT,'output/routed-ai');fs.mkdirSync(OUT,{recursive:true});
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
 results.routedAi=[];
 for(const owner of [1,2])for(const routed of [false,true])results.routedAi.push(await page.evaluate(({owner,routed})=>{
  world();for(const p of gameData.hexList)p.owner=owner;town(-10,0,owner,'Home');
  // a wounded regiment, which the computer's medical service wants back in a town, under fire from an enemy beside it
  const u=unit(0,0,'light',owner),foe=unit(1,0,'light',3-owner);foe.damage=.01;u.hp=u.maxHp*.3;u.manpower=(u.maxManpower||1000)*.3;
  if(routed){u.morale=10;triggerMoraleRout(u);}
  refresh();const goal=u.orderTarget?{...u.orderTarget}:null;
  if(owner===2)wodAiManageRecovery(2);
  const medical=!!u._medicalGoal,goalKept=!goal||!!u.orderTarget&&Math.hypot(u.orderTarget.x-goal.x,u.orderTarget.y-goal.y)<1;
  const aiOrder=owner===2?wodAiAssignWaypoints(u,[{x:h(-5).x,y:h(-5).y}],{transportInternal:true}):null;
  if(routed&&aiOrder)return{owner,routed,aiOrder};
  const hp=foe.hp;sim(1);
  return{owner,routed,medical,goalKept,aiOrder,damage:hp-foe.hp,moraleBroken:u.moraleBroken};
 },{owner,routed}));
 for(const r of results.routedAi){
  if(r.routed){
   assert.equal(r.damage,0,'a routed unit holds its fire '+JSON.stringify(r));
   assert(r.moraleBroken,'still routed after a second '+JSON.stringify(r));
   if(r.owner===2)assert(!r.medical&&r.goalKept&&r.aiOrder===false,'the computer leaves its routed unit to run '+JSON.stringify(r));
  }else{
   assert(r.damage>0,'a unit that has not broken still fires '+JSON.stringify(r));
   if(r.owner===2)assert(r.aiOrder===true,'the computer still commands a unit that has not broken '+JSON.stringify(r));
  }
 }
 assert(!errors.length,errors.join('\n'));
 fs.writeFileSync(path.join(OUT,'results.json'),JSON.stringify(results,null,2));
 console.log(JSON.stringify(results.routedAi));
 console.log('verify-routed-ai: OK');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
