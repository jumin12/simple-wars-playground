'use strict';
const H=require('./lib/harness');
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const catalog=require('../store-catalog');
const ROOT=path.resolve(__dirname,'..'),OUT=path.join(ROOT,'output/board-packs');fs.mkdirSync(OUT,{recursive:true});
const server=H.createStaticServer();
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await H.launchBrowser(),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],results={};page.on('pageerror',e=>errors.push(e.stack));
 try{
  const url='http://127.0.0.1:'+server.address().port;
  await page.goto(url+'/?autostart=1');await page.waitForFunction(()=>gameState==='PLAYING'&&gameData._matchReadyForEndChecks,null,{timeout:180000});
  await page.evaluate(()=>{setGameSpeed(0,true);wodDismissChangelogPopup();wodCloudCanSync=()=>false;gameData.ownedShopVisuals={};gameData.gold=100;gameData.uiSettings.mapSkin='default';showPanel('shop');switchShopTab('mapSkins');});
  for(const id of ['chalkboard','whiteboard']){
   const before=await page.evaluate(()=>gameData.gold);await page.locator('[data-map-skin="'+id+'"]').click();await page.waitForSelector('.board-pack-dialog[open]');
   assert.equal(await page.evaluate(()=>gameData.gold),before,'Preview must not spend gold');assert.equal(await page.evaluate(()=>gameData.uiSettings.mapSkin),'default');
   await page.locator('.board-pack-equip').click();assert.equal(await page.evaluate(()=>gameData.gold),before,'Insufficient funds must not deduct');assert.equal(await page.evaluate(()=>gameData.uiSettings.mapSkin),'default');
   results[id]={eraHashes:[]};
   for(const era of ['ancient','medieval','napoleonic','modern']){
    await page.locator('#boardPackEra').selectOption(era);await page.waitForFunction(key=>document.querySelector('.board-pack-scene').dataset.previewReady===key,id+'-'+era);const data=await page.locator('.board-pack-roster').evaluate(c=>c.toDataURL());const hash=require('crypto').createHash('sha256').update(data).digest('hex');results[id].eraHashes.push(hash);
    if(era==='ancient'||era==='modern')await page.screenshot({path:path.join(OUT,id+'-preview-'+era+'.png')});
   }
   assert.equal(new Set(results[id].eraHashes).size,4,'Each era needs distinct art');
   await page.keyboard.press('Escape');await page.waitForSelector('.board-pack-dialog',{state:'detached'});assert(await page.locator('[data-map-skin="'+id+'"]').evaluate(el=>el===document.activeElement));
  }
  await page.screenshot({path:path.join(OUT,'map-shop-desktop.png')});
  await page.locator('[data-map-skin="chalkboard"]').click();await page.evaluate(()=>{gameData.gold=5000;});await page.locator('.board-pack-equip').click();
  await page.waitForFunction(()=>gameData.uiSettings.mapSkin==='chalkboard');assert.equal(await page.evaluate(()=>gameData.gold),2500);assert.equal(await page.locator('.board-pack-equip').innerText(),'Equipped');await page.keyboard.press('Escape');
  await page.locator('[data-map-skin="whiteboard"]').click();await page.locator('.board-pack-equip').click();await page.waitForFunction(()=>gameData.uiSettings.mapSkin==='whiteboard');assert.equal(await page.evaluate(()=>gameData.gold),0);await page.keyboard.press('Escape');
  await page.locator('[data-map-skin="chalkboard"]').click();await page.locator('.board-pack-equip').click();assert.equal(await page.evaluate(()=>gameData.gold),0,'Owned packs are free to equip');await page.keyboard.press('Escape');
  results.purchase=true;
  // Diorama 3D costs 5,000 gold (Atlas HD 2,500); owned packs stay free to switch back to.
  results.diorama=await page.evaluate(async()=>{gameData.gold=4999;const denied=!(await setShopMapSkin('diorama3d'))&&gameData.gold===4999&&!wodDioramaMapActive();gameData.gold=5000;const ok=await setShopMapSkin('diorama3d')&&gameData.gold===0&&wodDioramaMapActive()&&getEffectiveUnitSkin({type:'light',owner:2})==='diorama3d';await setShopMapSkin('whiteboard');const free=await setShopMapSkin('diorama3d')&&gameData.gold===0;await setShopMapSkin('chalkboard');return{denied,ok,free,prices:[WodStoreCatalog.mapPacks.atlas_hd.price,WodStoreCatalog.mapPacks.diorama3d.price]};});
  assert(results.diorama.denied&&results.diorama.ok&&results.diorama.free,JSON.stringify(results.diorama));assert.deepEqual(results.diorama.prices,[2500,5000]);
  results.unified=[];
  for(const id of ['default','atlas_hd','diorama3d']){
   await page.locator('[data-map-skin="'+id+'"]').click();assert.equal(await page.locator('#boardPackTitle').innerText(),({default:'Default',atlas_hd:'Atlas HD',diorama3d:'Diorama 3D'})[id]);
   for(const era of ['ancient','medieval','napoleonic','modern']){await page.locator('#boardPackEra').selectOption(era);await page.waitForFunction(key=>document.querySelector('.board-pack-scene').dataset.previewReady===key,id+'-'+era);if(era==='modern'||era==='ancient')await page.screenshot({path:path.join(OUT,id+'-preview-'+era+'.png')});}
   results.unified.push(id);await page.keyboard.press('Escape');await page.waitForSelector('.board-pack-dialog',{state:'detached'});
  }
  assert(await page.evaluate(()=>!document.getElementById('skinAtlasUnits')&&!shopSkinMetaList().some(s=>s.id==='atlasUnits')&&!gameData._artPreviewMapId&&!gameData._artPreviewPeriod));
  results.screenshots=await page.evaluate(async()=>{
   const manifest=await (await fetch('skins/map-packs/capture.json')).json(),rows=[];
   for(const {file}of manifest.images){const r=await fetch('skins/map-packs/'+file);if(!r.ok)throw Error('Screenshot missing '+file);const img=new Image();img.src='skins/map-packs/'+file;await img.decode();rows.push({file,width:img.naturalWidth,height:img.naturalHeight});}
   return{kind:manifest.kind,hash:manifest.geometryHash,cells:manifest.cells,rows};
  });assert.equal(results.screenshots.rows.length,20);assert(results.screenshots.cells>1000&&results.screenshots.rows.every(r=>r.width===1280&&r.height===720));
  results.legacy=await page.evaluate(async()=>{gameData.ownedUnitSkins.atlasUnits=true;const before=gameData.gold;const ok=await setShopMapSkin('atlas_hd');const same=gameData.gold===before,units=[1,2].every(owner=>getEffectiveUnitSkin({type:'heavy',owner})==='atlasUnits');delete gameData.ownedUnitSkins.atlasUnits;gameData.ownedShopVisuals.map_atlas_hd=true;return{ok,same,units};});assert(Object.values(results.legacy).every(Boolean));
  // Compare both actual render paths, all eras/classes, safe ownership, and cache reuse.
  results.rendering=await page.evaluate(async()=>{
   gameData.ownedUnitSkins.napoleonic=true;gameData.ownedUnitSkins.medieval=true;gameData.ownedUnitSkins.ancient=true;
   const rows=[];
   for(const id of ['chalkboard','whiteboard','atlas_hd','diorama3d','default'])for(const period of ['ancient','medieval','napoleonic','modern']){
    gameData.gamePeriod=period;gameData._matchPeriod=period;gameData.unitSkin=period==='modern'?'nato':period;gameData.aiUnitSkin=gameData.unitSkin;await setShopMapSkin(id);const cv=document.createElement('canvas');cv.width=1000;cv.height=230;const ctx=cv.getContext('2d');ctx.fillStyle=WodBoardArt.palette(id).surface;ctx.fillRect(0,0,1000,230);
    const types=['light','motorized','mountaineer','marine','heavy','ship','transport','supply','convoy'];const skins=[];
    for(let i=0;i<types.length;i++){const u={type:types[i],owner:i%2+1,x:0,y:0,hp:100,maxHp:100};ctx.save();ctx.translate(55+i*110,100);drawUnitSkin(ctx,u,29,i%2?'#dc765f':'#4ba0a5');ctx.restore();skins.push(getEffectiveUnitSkin(u));const a=wodEnsureUnitBodySprite(u,29,'#4ba0a5'),b=wodEnsureUnitBodySprite(u,29,'#4ba0a5');if(a!==b)throw Error('Sprite cache missed');}
    rows.push({id,period,skins,data:cv.toDataURL()});
   }
   await setShopMapSkin('default');const restored=getEffectiveUnitSkin({type:'light',owner:1})===gameData.unitSkin;await setShopMapSkin('whiteboard');const shop=getEffectiveUnitSkin({type:'light',owner:1,skinOverride:'nato',_skinPreview:true})==='nato';return{rows,restored,shop};
  });assert(results.rendering.restored&&results.rendering.shop);
  for(const row of results.rendering.rows){const expected=row.id==='atlas_hd'?'atlasUnits':row.id==='diorama3d'?'diorama3d':row.id==='default'?(row.period==='modern'?'nato':row.period):'board_'+row.id;assert(row.skins.every(s=>s===expected));fs.writeFileSync(path.join(OUT,row.id+'-actual-roster-'+row.period+'.png'),Buffer.from(row.data.split(',')[1],'base64'));delete row.data;}
  // The shop promises every pack in every era: each unit and structure class must look different in each pair of eras.
  results.eraLooks=await page.evaluate(()=>{
   const eras=['ancient','medieval','napoleonic','modern'],same=[];
   const cells=[...['light','motorized','mountaineer','marine','heavy','ship','transport','supply','convoy'].map((name,i)=>({name,x:i*111+1,y:20,w:110,h:100})),...['city','fort','hospital','factory','harbor','farm','bridge','mine','lumbercamp','farmstead'].map((name,i)=>({name,x:7+i*99,y:190,w:96,h:75}))];
   for(const id of ['default','atlas_hd','chalkboard','whiteboard','diorama3d']){const looks={};
    for(const era of eras){gameData.uiSettings.mapSkin=id;gameData.gamePeriod=era;gameData._matchPeriod=era;gameData.unitSkin=era==='modern'?'nato':era;gameData.aiUnitSkin=gameData.unitSkin;gameData._unitSpriteCache=new Map();const c=document.createElement('canvas');WodBoardArt.roster(c,id,era,null,wodMapPackPreviewArt());looks[era]=c.getContext('2d');}
    for(const cell of cells)for(let a=0;a<4;a++)for(let b=a+1;b<4;b++){const A=looks[eras[a]].getImageData(cell.x,cell.y,cell.w,cell.h).data,B=looks[eras[b]].getImageData(cell.x,cell.y,cell.w,cell.h).data;let diff=0;for(let k=0;k<A.length;k+=4)if(Math.abs(A[k]-B[k])+Math.abs(A[k+1]-B[k+1])+Math.abs(A[k+2]-B[k+2])>30)diff++;if(diff<40)same.push(id+' '+cell.name+' '+eras[a]+'='+eras[b]);}
   }
   return same;});assert.deepEqual(results.eraLooks,[],'Every unit and structure must change with the era');
  // Build a small controlled world for screenshot review of real terrain, borders, structures and routes.
  await page.evaluate(()=>{
   cancelAnimationFrame(animationFrameId);WOD.makeBlankMap(16);gameState='PLAYING';gameData.menuAttractMode=false;gameData.mp={enabled:false};gameData.fogOfWar=false;gameData.entities=[];gameData.cities=[];gameData.forts=[];gameData.hospitals=[];gameData.bridges=[];gameData.roads=[];gameData.gamePeriod='modern';gameData._matchReadyForEndChecks=false;
   for(const h of gameData.hexList){h.type=h.r<-6?'water':h.q>8?'mountain':h.q<-8&&h.r>2?'forest':h.r>8?'hill':h.q>5&&h.r<0?'sand':'grass';h.owner=isWaterHex(h)?0:h.q>1?2:1;}
   const city=(q,r,owner,name)=>{const h=gameData.hexes[q+','+r];h.type='urban';const c={q,r,x:h.x,y:h.y,owner,id:name,name,hp:1000,maxHp:1000,hasFactory:true,hasHarbor:true};gameData.cities.push(c);return c;};city(-8,-2,1,'Slateford');city(7,5,2,'Ridgewatch');
   gameData.forts=[{x:gameData.hexes['-3,7'].x,y:gameData.hexes['-3,7'].y,owner:1}];gameData.hospitals=[{x:gameData.hexes['-7,5'].x,y:gameData.hexes['-7,5'].y,owner:1}];
   for(const [i,type]of ['light','motorized','mountaineer','marine','heavy','ship','transport','supply','convoy'].entries()){const q=-6+i*1.6,h=gameData.hexes[Math.round(q)+','+(i>4?-9:1)];const u=createUnitAt(type,h.x,h.y,i===2?2:1,{startSpawn:true});u.radius=17;u.isGeneral=type==='heavy';if(i<2){u.selected=true;u.target={x:h.x+110,y:h.y-20};u.orderTarget={...u.target};u.path=[gameData.hexes[(h.q+4)+','+(h.r-1)]];}}
   gameData.layers={terrain:true,diplomacy:true,territory:false,cities:true,cityNames:true,units:true,structures:true};gameData.camera.zoom=1;const w=canvas.clientWidth,h=canvas.clientHeight;gameData.camera.x=-w/2;gameData.camera.y=-h/2;gameData._unitSpriteCache=new Map();
   UI.panels.forEach(el=>el.classList.add('hidden'));UI.mainMenu.classList.add('hidden');document.getElementById('inGameUI').classList.remove('hidden');wodMarkTerrainFullDirty();updateTerrainCache();draw();
  });
  for(const id of ['diorama3d','chalkboard','whiteboard']){await page.evaluate(async id=>{await setShopMapSkin(id);draw();},id);await page.screenshot({path:path.join(OUT,id+'-gameplay.png')});}
  results.terrain=await page.evaluate(()=>['chalkboard','whiteboard','diorama3d'].map(id=>{const full=document.createElement('canvas'),patch=document.createElement('canvas');full.width=full.height=1000;patch.width=patch.height=200;const a=full.getContext('2d'),b=patch.getContext('2d'),sp=gameData.hexRadius*1.35,geo=wodHdRegionGeometry(),bake=(g,o)=>id==='diorama3d'?WodDiorama.terrain(g,gameData.hexList,geo,wodTraceCellRegion,sp,o,o,'modern'):WodBoardArt.terrain(g,id,gameData.hexList,geo,wodTraceCellRegion,sp,o,o);bake(a,500);bake(b,-100);const aa=a.getImageData(600,600,200,200).data,bb=b.getImageData(0,0,200,200).data;let max=0,holes=0,changed=0;for(let y=3;y<197;y++)for(let x=3;x<197;x++)for(let ch=0;ch<4;ch++){const i=(y*200+x)*4+ch,delta=Math.abs(aa[i]-bb[i]);max=Math.max(max,delta);if(delta>3)changed++;if(ch===3&&bb[i]<255)holes++;}return{id,max,holes,changed};}));assert(results.terrain.every(t=>t.holes===0&&t.changed<500),JSON.stringify(results.terrain));
  // Mobile preview remains within the viewport; roster scrolls inside its own region.
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>{showPanel('shop');switchShopTab('mapSkins');});await page.screenshot({path:path.join(OUT,'map-shop-mobile.png')});await page.locator('[data-map-skin="whiteboard"]').click();
  results.mobile=await page.evaluate(()=>{const d=document.querySelector('.board-pack-dialog'),r=d.getBoundingClientRect(),wrap=d.querySelector('.board-pack-roster-wrap');return{fits:r.left>=0&&r.right<=innerWidth&&d.scrollWidth<=d.clientWidth+1,scroll:wrap.scrollWidth>wrap.clientWidth,close:d.querySelector('button').getBoundingClientRect().height>=44,rect:{left:r.left,right:r.right,screen:innerWidth,scrollWidth:d.scrollWidth,clientWidth:d.clientWidth}};});await page.screenshot({path:path.join(OUT,'preview-mobile.png')});assert(results.mobile.fits&&results.mobile.scroll&&results.mobile.close,JSON.stringify(results.mobile));await page.keyboard.press('Escape');
  await page.evaluate(()=>{saveUiSettings();persistWodProgressNow();});await page.reload();await page.waitForFunction(()=>typeof gameData!=='undefined'&&gameData.uiSettings,null,{timeout:180000});
  results.persist=await page.evaluate(()=>({skin:gameData.uiSettings.mapSkin,owned:wodOwnsShopVisual('map_chalkboard')&&wodOwnsShopVisual('map_whiteboard'),active:wodBoardMapActive(),gold:gameData.gold}));assert.equal(results.persist.skin,'whiteboard');assert(results.persist.owned);assert.equal(results.persist.active,'whiteboard');assert.equal(results.persist.gold,0);
  const mod={exports:{}},sandbox={module:mod,exports:mod.exports,require:require('module').createRequire(path.join(ROOT,'server/profiles.js')),console,__dirname:path.join(ROOT,'server'),setTimeout:()=>1,clearTimeout:()=>{}};vm.runInNewContext(fs.readFileSync(path.join(ROOT,'server/profiles.js'),'utf8'),sandbox);const profiles=mod.exports,id='WOD-BORD-TEST',p=profiles.getProfile(id);p.profile.gold=2499;assert(!profiles.shopPurchase(id,{kind:'visual',itemId:'map_chalkboard'}).ok);assert.equal(p.profile.gold,2499);p.profile.gold=5000;
  for(const pack of ['map_chalkboard','map_whiteboard']){assert.equal(catalog.shopItems({kind:'visual',itemId:pack,price:1})[0].price,2500);assert(profiles.shopPurchase(id,{kind:'visual',itemId:pack}).ok);assert(profiles.shopPurchase(id,{kind:'visual',itemId:pack}).alreadyOwned);}assert.equal(p.profile.gold,0);
  assert.equal(catalog.shopItems({kind:'visual',itemId:'map_atlas_hd',price:1})[0].price,2500);assert.equal(catalog.shopItems({kind:'visual',itemId:'map_diorama3d',price:1})[0].price,5000);
  p.profile.gold=4999;assert(!profiles.shopPurchase(id,{kind:'visual',itemId:'map_diorama3d'}).ok);assert.equal(p.profile.gold,4999);p.profile.gold=5000;assert(profiles.shopPurchase(id,{kind:'visual',itemId:'map_diorama3d'}).ok);assert.equal(p.profile.gold,0);results.server=true;
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(OUT,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify({...results,rendering:{...results.rendering,rows:results.rendering.rows.length}},null,2));
await H.smokeClient(url+'/?autostart=1',{dir:path.join(OUT,'skill'),pauseMs:500});
 }finally{fs.writeFileSync(path.join(OUT,'partial.json'),JSON.stringify(results,null,2));fs.writeFileSync(path.join(OUT,'errors.json'),JSON.stringify(errors,null,2));await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
