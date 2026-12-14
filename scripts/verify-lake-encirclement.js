// Ground on a lake inside enemy land is encircled like ground inland, and taken when empty. Water only counts as a way
// out when it is the sea (it reaches the map's edge) or a lake with a shore that is no one's, or that belongs to the
// same side and is joined to one of its towns. Run: node scripts/verify-lake-encirclement.js
const H=require('./lib/harness');
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const ROOT=path.resolve(__dirname,'..'),OUT=path.join(ROOT,'output/lake-encirclement');fs.mkdirSync(OUT,{recursive:true});
const server=H.createStaticServer();
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await H.launchBrowser(),page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.stack));
 try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/?autostart=1');await page.waitForFunction(()=>gameState==='PLAYING'&&gameData._matchReadyForEndChecks,null,{timeout:180000});
  const rows=await page.evaluate(()=>{
   setGameSpeed(0,true);wodDismissChangelogPopup();
   // Owner 1 holds the map with a town in the west; owner 2 holds a disc round (0,0) with a town far east, cut off from
   // the disc. The lake sits inside the disc, on its edge, or opens to the sea, by case.
   const build=c=>{
    WOD.makeBlankMap(30);gameState='PLAYING';gameData.mp={enabled:false};gameData._campaignRun=null;gameData.entities=[];gameData.cities=[];gameData.forts=[];gameData.bridges=[];gameData.constructionJobs=[];
    gameData._encircWork=null;gameData.encircledHexes=new Set();gameData.encircledReliefHexes=new Set();gameData._matchReadyForEndChecks=false;gameData._citySupplyCache=null;gameData._waterBodies=null;
    for(const h of gameData.hexList){h.type='grass';h.owner=1;h.cityId=null;
     const d=Math.hypot(h.q,h.r);if(d<4.5)h.owner=2;
     if(c.lake==='inside'&&d<1.6)h.type='water';
     if(c.lake==='edge'&&Math.hypot(h.q-4,h.r)<2.2)h.type='water';
     if(c.lake==='sea'&&h.r===0&&h.q>=0)h.type='water';
     if(c.east&&h.q>=6&&h.q<=13&&Math.abs(h.r)<=3)h.owner=2;
     if(c.neutral&&h.q===7&&h.r===0)h.owner=0;
     if(isWaterHex(h))h.owner=0;
    }
    const town=(q,r,owner,id)=>{const h=gameData.hexes[`${q},${r}`];h.type='urban';h.owner=owner;h.cityId=id;const t={id,name:id,owner,q,r,x:h.x,y:h.y,hp:1000,maxHp:1000};gameData.cities.push(t);};
    town(-12,0,1,'West');town(c.east?11:12,c.east?0:12,2,'East');if(!c.east)for(const h of gameData.hexList)if(Math.hypot(h.q-12,h.r-12)<2)h.owner=2;
    gameData._wodPfCache=new Map();gameData._wodPfVer=(gameData._wodPfVer||0)+1;gameData._supplyTopologyVersion=(gameData._supplyTopologyVersion||0)+1;
    let marine=null;if(c.unit){marine=createUnitAt('marine',0,0,2);const h=gameData.hexes['2,2'];marine.x=h.x;marine.y=h.y;}
    gameData.unitSpatialGrid=buildUnitSpatialGrid();return marine;
   };
   const scan=()=>{gameData._encircWork={visited:new Set(),encircledHexes:new Set(),encircledReliefHexes:new Set(),marineWaterSupplyHexes:new Set(),idx:0};for(let n=0;gameData._encircWork&&n<5000;n++)wodEncirclementProcessChunk();};
   const disc=()=>gameData.hexList.filter(h=>Math.hypot(h.q,h.r)<4.5&&!isWaterHex(h));
   const out=[];
   for(const c of [
    {name:'lake inside the pocket',lake:'inside',ring:true},
    {name:'lake on the edge of the pocket, far shore enemy',lake:'edge',ring:true},
    {name:'lake shared with your own supplied land',lake:'edge',east:true,ring:false},
    {name:'lake with a shore no one holds',lake:'edge',neutral:true,ring:false},
    {name:'pocket on the sea',lake:'sea',ring:false},
   ]){
    // with a marine inside: the pocket is flagged encircled and the marine gets no supply from the lake
    const marine=build({...c,unit:true});const probe=gameData.hexes['2,-2'];
    const flagged=wodHexKeyIsEncircled(getHexKey(probe));scan();
    const marineState=wodGetUnitEncirclementState(marine,getNearestHexToPoint(marine.x,marine.y));
    // empty: the pocket surrenders to the ring round it
    build(c);scan();const taken=disc().every(h=>h.owner===1),held=disc().filter(h=>h.owner===2).length;
    out.push({name:c.name,ring:c.ring,flagged,scanFlag:!!gameData.encircledHexes?.size||taken,marineCut:!!marineState,taken,held});
   }
   return out;
  });
  for(const r of rows){
   assert.equal(r.flagged,r.ring,r.name+': encircled flag '+JSON.stringify(r));
   assert.equal(r.marineCut,r.ring,r.name+': marine supply '+JSON.stringify(r));
   assert.equal(r.taken,r.ring,r.name+': empty pocket taken '+JSON.stringify(r));
  }
  assert(!errors.length,errors.join('\n'));
  fs.writeFileSync(path.join(OUT,'results.json'),JSON.stringify(rows,null,2));
  console.log(rows.map(r=>`${r.name}: ${r.ring?'encircled and taken':'open'} (held ${r.held})`).join('\n'));
  console.log('verify-lake-encirclement: OK');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
