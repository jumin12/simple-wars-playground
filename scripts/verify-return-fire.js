'use strict';
// Land units, landing craft and supply ships share one weapon range and warships reach further, and a unit standing
// still always fires back at an enemy shooting it, even a warship beyond its own range: every pair of unit types (land
// and sea, both owners), units from older saves that still carry other ranges, and an attacker the defender cannot see (fog).
const H=require('./lib/harness');
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const ROOT=path.resolve(__dirname,'..'),OUT=path.join(ROOT,'output/return-fire');fs.mkdirSync(OUT,{recursive:true});
const server=H.createStaticServer({extraRoots:[process.env.BASELINE_DIR&&path.join(ROOT,process.env.BASELINE_DIR)]});
const TYPES=['light','motorized','mountaineer','marine','heavy','ship','transport','supply'];
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await H.launchBrowser(),context=await browser.newContext({viewport:{width:1280,height:800}}),page=await context.newPage(),errors=[],results={};page.on('pageerror',e=>errors.push(e.stack));page.setDefaultTimeout(180000);await context.routeWebSocket(/.*/,s=>{s.onMessage(()=>{});s.send(JSON.stringify({t:'welcome',online:0,lobbies:[]}));});
try{await page.goto('http://127.0.0.1:'+server.address().port+'/?autostart=1');await page.waitForFunction(()=>gameState==='PLAYING'&&gameData._matchReadyForEndChecks);
 await page.evaluate(()=>{
  setGameSpeed(0,true);cancelAnimationFrame(animationFrameId);wodDismissChangelogPopup();wodCloudCanSync=()=>false;
  // No computer commander moves either side: both seats are played like a player's units, and only the orders below happen.
  for(const k of ['updateAiStrategy','wodStepAiSpawnAndGuards','wodAiSweepTownCells','wodStepAiDefenseWork','wodStepAiBridgeSearches','wodAiStepFerries','checkCampaignEndConditions'])window[k]=()=>{};
  // (landing craft and supply ships normally sail away from enemies, wodVesselEvade; here they hold still so their fire-back shows)
  window.wodVesselEvade=()=>{};
  window.wodMpIsHumanOwner=o=>o===1||o===2;window.wodGetUnitEncirclementState=()=>null;
  window.h=(q,r=0)=>gameData.hexes[q+','+r];
  window.world=()=>{wodPrepareForNewMatch({keepLiveMap:true});WOD.makeBlankMap(28);gameState='PLAYING';gameData.menuAttractMode=false;gameData.mp={enabled:false};gameData._campaignRun=null;gameData._matchReadyForEndChecks=false;gameData.fogOfWar=false;gameData.entities=[];gameData.nextUnitId=1;gameData.cities=[];gameData.forts=[];gameData.hospitals=[];gameData.bridges=[];gameData.selection=[];gameData.constructionJobs=[];gameData.alliances=[];gameData._generalAuraCache=null;gameData._aiEconomyClock=0;
   // land to the west, sea from q=2 eastward
   for(const p of gameData.hexList){if(p.q>=2){p.type='water';p.owner=0;}else{p.type='grass';p.owner=p.q<=-12?2:1;}}};
  window.unit=(q,r,type,owner)=>{const p=h(q,r),u=createUnitAt(type,p.x,p.y,owner,{startSpawn:true});u.x=u._drawX=p.x;u.y=u._drawY=p.y;u.isGeneral=false;return u;};
  window.refresh=()=>{gameData.unitSpatialGrid=buildUnitSpatialGrid();wodRebuildHexCombatOccupancy();gameData._citySupplyCache=null;gameData._generalAuraCache=null;};
  window.tick=()=>{refresh();wodBeginSimPfBudget(gameData.entities.length);gameData._wodPfFrameActive=true;try{update(.05);}finally{gameData._wodPfFrameActive=false;}wodDrainAiMoveQueue();};
  // The attacker gets the game's own attack order on a defender that has no orders; returns when each side first drew blood.
  window.duel=(att,def,seconds=20)=>{
   // (a landing craft or supply ship can't be sent to attack: it starts in range and fires on its own)
   if(!wodIsSmallBoat(att))wodSetPreferredTarget(att.owner,[att.uid],def.uid);
   const start={x:def.x,y:def.y},hp0={att:att.hp,def:def.hp};let t=0,defHitAt=null,attHitAt=null,attRangeAfter=null,minGap=Infinity;
   for(let i=0;i<seconds*20;i++){tick();t+=.05;if(i===0)attRangeAfter=att.range;
    minGap=Math.min(minGap,Math.hypot(att.x-def.x,att.y-def.y));
    if(defHitAt==null&&def.hp<hp0.def-1e-6)defHitAt=+t.toFixed(2);
    if(attHitAt==null&&att.hp<hp0.att-1e-6)attHitAt=+t.toFixed(2);
    if(defHitAt!=null&&attHitAt!=null&&t>defHitAt+1)break;}
   return {defHitAt,attHitAt,answeredIn:defHitAt!=null&&attHitAt!=null?+(attHitAt-defHitAt).toFixed(2):null,defMoved:+Math.hypot(def.x-start.x,def.y-start.y).toFixed(1),attRange:att.range,attRangeAfter,defRange:def.range,closest:+minGap.toFixed(1)};
  };
  // where each side stands (cells are 27 apart, range is about two cells): land units inland or on the shore facing a ship, ships offshore
  window.place=(aType,dType)=>{const aShip=wodIsNavalType(aType),dShip=wodIsNavalType(dType);
   if(aType==='transport'||aType==='supply')return dShip?{a:[5,0],d:[3,0]}:{a:[3,0],d:[1,0]}; // (then moved to 40 from the defender: in range, not touching)
   if(!aShip&&!dShip)return {a:[-7,0],d:[-3,0]};
   if(aShip&&!dShip)return {a:[5,0],d:[1,0]};
   if(!aShip&&dShip)return {a:[-2,0],d:[2,0]};
   return {a:[7,0],d:[3,0]};};
 });
 results.ranges=await page.evaluate(types=>{world();const o={};types.forEach((t,i)=>{const p=wodIsNavalType(t)?[4,i*2-7]:[-4,i*2-7];const u=unit(p[0],p[1],t,1);o[t]={range:u.range,expected:typeof wodUnitWeaponRange==="function"?wodUnitWeaponRange(u):null,damage:u.damage};});return {ranges:o};},TYPES);
 results.pairs=[];
 for(const a of TYPES)for(const d of TYPES)for(const owner of [1,2])results.pairs.push(await page.evaluate(({a,d,owner})=>{world();const p=place(a,d);const def=unit(p.d[0],p.d[1],d,3-owner),att=unit(p.a[0],p.a[1],a,owner);if(wodIsSmallBoat(att)){att.x=att._drawX=def.x+40;att.y=att._drawY=def.y;}refresh();return {attacker:a,defender:d,owner,...duel(att,def)};},{a,d,owner}));
 // armor and a warship from an older save or map that still carry their old ranges (60, 80) against idle infantry
 results.oldRange=[];
 for(const [a,r] of [['heavy',60],['motorized',55],['ship',50]])results.oldRange.push(await page.evaluate(({a,r})=>{world();const p=place(a,'light');const def=unit(p.d[0],p.d[1],'light',2),att=unit(p.a[0],p.a[1],a,1);att.range=r;refresh();return {attacker:a,savedRange:r,...duel(att,def)};},{a,r}));
 // the defender's side cannot see its attacker (fog): it still fires back at whoever hit it
 results.fog=[];
 for(const a of ['light','heavy','ship'])results.fog.push(await page.evaluate(a=>{world();const p=place(a,'light');const def=unit(p.d[0],p.d[1],'light',2),att=unit(p.a[0],p.a[1],a,1);gameData.fogOfWar=true;const real=wodOwnerCanSee;wodOwnerCanSee=(o,item)=>item===att&&o===def.owner?false:real(o,item);refresh();try{return {attacker:a,...duel(att,def)};}finally{wodOwnerCanSee=real;gameData.fogOfWar=false;}},a));
 fs.writeFileSync(path.join(OUT,process.env.BASELINE_DIR?'baseline.json':'results.json'),JSON.stringify({results,errors},null,2));
 if(!process.env.OBSERVE_ONLY){
  for(const t of TYPES){const r=results.ranges.ranges[t];assert.equal(r.range,t==='ship'?80:50,t+' weapon range');assert.equal(r.range,r.expected,t+' range matches wodUnitWeaponRange');assert.ok(r.damage>0,t+' carries a weapon');}
  assert.ok(results.ranges.ranges.transport.damage<=2&&results.ranges.ranges.supply.damage<=2,'landing craft and supply ships carry only a very weak gun');
  for(const r of results.pairs){
   const label=r.attacker+' (owner '+r.owner+') attacking an idle '+r.defender;
   assert.ok(r.defHitAt!=null,label+': the attacker must reach and hit the defender '+JSON.stringify(r));
   assert.ok(r.attHitAt!=null&&r.answeredIn<=1.5,label+': the idle defender must fire back within 1.5 s '+JSON.stringify(r));
   assert.ok(r.defMoved<2,label+': the defender stays where it stood '+JSON.stringify(r));
  }
  for(const r of results.oldRange){assert.equal(r.attRangeAfter,results.ranges.ranges[r.attacker].expected,r.attacker+' from an old save must fight at the range for its type '+JSON.stringify(r));assert.ok(r.attHitAt!=null&&r.answeredIn<=1.5,r.attacker+' with an old saved range must still be answered '+JSON.stringify(r));}
  for(const r of results.fog)assert.ok(r.attHitAt!=null&&r.answeredIn<=1.5,r.attacker+' hidden by fog must still be answered '+JSON.stringify(r));
  assert.equal(errors.length,0,errors.join('\n'));
 }
 const answered=results.pairs.filter(r=>r.answeredIn!=null&&r.answeredIn<=1.5).length;
 console.log('ranges',JSON.stringify(results.ranges.ranges));
 console.log('pairs answered within 1.5 s: '+answered+' of '+results.pairs.length+'; slowest answer '+Math.max(...results.pairs.map(r=>r.answeredIn??99))+' s');
 console.log('old saved range',JSON.stringify(results.oldRange.map(r=>({a:r.attacker,range:r.attRangeAfter,answeredIn:r.answeredIn}))));
 console.log('fog',JSON.stringify(results.fog.map(r=>({a:r.attacker,answeredIn:r.answeredIn}))));
 console.log('OK');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
