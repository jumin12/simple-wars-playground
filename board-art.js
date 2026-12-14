/* Procedural total-conversion art. Geometry is shared with the real battlefield. */
(function(root){
 'use strict';
 const packs={
  default:{name:'Default',tag:'THE CLASSIC BATTLEFIELD',surface:'#1563a8',paper:'#eee9dc',ink:'#192f32',muted:'#a7bc7a',water:'#1563a8',grass:'#4ea053',forest:'#2a6b3c',sand:'#c9923a',hill:'#8b6d4e',mountain:'#8a7d6c',urban:'#a1a49a',swamp:'#457a55',blue:'#2ecc71',red:'#e74c3c'},
  atlas_hd:{name:'Atlas HD',tag:'AERIAL COMMAND',surface:'#284d60',paper:'#c4bba2',ink:'#d8d5b8',muted:'#94ab94',water:'#284d60',grass:'#747f53',forest:'#344c35',sand:'#b4aa86',hill:'#8c896d',mountain:'#79796f',urban:'#9c9787',swamp:'#4a6655',blue:'#70ac9e',red:'#cd9279'},
  chalkboard:{name:'Chalkboard',tag:'THE WAR ROOM',surface:'#203d38',paper:'#29473e',ink:'#f0edce',muted:'#aac2ac',water:'#203d38',grass:'#43654c',forest:'#2f523f',sand:'#6b6850',hill:'#5b6653',mountain:'#62665c',urban:'#5a6d60',swamp:'#345653',blue:'#99d7e3',red:'#f4ac97'},
  diorama3d:{name:'Diorama 3D',tag:'FULL 3D BATTLEFIELD',surface:'#3d86a6',paper:'#efe8d4',ink:'#1f2b2e',muted:'#9fb07a',water:'#3d86a6',grass:'#86a653',forest:'#5f8540',sand:'#dcc58c',hill:'#a29d6a',mountain:'#9b968c',urban:'#bcb39a',swamp:'#6d8a55',blue:'#3f7fd0',red:'#d05a4a'},
  whiteboard:{name:'Whiteboard',tag:'DRAW UP A PLAN',surface:'#f1f0e9',paper:'#f7f7ef',ink:'#273d4e',muted:'#809795',water:'#f1f0e9',grass:'#e7eedb',forest:'#d5e3ce',sand:'#f3e7ce',hill:'#e6e1d1',mountain:'#dedfdc',urban:'#e0e5df',swamp:'#dbe8e2',blue:'#277da6',red:'#c9534c'}
 };
 const types=['light','motorized','mountaineer','marine','heavy','ship','transport','supply','convoy'];
 const labels={light:'Infantry',motorized:'Motorized',mountaineer:'Mountaineers',marine:'Marines',heavy:'Armor',ship:'Warship',transport:'Transport',supply:'Supply ship',convoy:'Convoy'};
 const textures=new Map(),inks=new Map();
 const hash=(x,y)=>{const v=Math.sin(x*127.1+y*311.7)*43758.5453;return v-Math.floor(v);};
 const palette=id=>packs[id]||packs.chalkboard;
 function chalkInk(color){
  if(typeof color!=='string')return color;if(inks.has(color))return inks.get(color);
  const cv=document.createElement('canvas');cv.width=cv.height=64;const g=cv.getContext('2d');g.fillStyle=color;g.fillRect(0,0,64,64);g.globalCompositeOperation='destination-out';
  for(let i=0;i<700;i++){g.fillStyle='rgba(0,0,0,'+(.15+hash(i,9)*.65)+')';g.fillRect(hash(i,1)*64,hash(i,2)*64,.3+hash(i,3)*.8,.4+hash(i,4)*.7);}
  const pattern=g.createPattern(cv,'repeat');if(inks.size>64)inks.clear();inks.set(color,pattern);return pattern;
 }
 function stroke(c,id,path,color,width=1.5){
  const p=palette(id);c.save();c.lineCap='round';c.lineJoin='round';c.strokeStyle=id==='chalkboard'?chalkInk(color||p.ink):(color||p.ink);c.lineWidth=width;
  c.beginPath();path(c);c.stroke();
  if(id==='chalkboard'){
   c.globalAlpha*=.28;c.translate(.5,-.55);c.lineWidth=Math.max(.45,width*.38);c.beginPath();path(c);c.stroke();
  }else{
   c.globalAlpha*=.19;c.translate(.65,.35);c.lineWidth=width*.48;c.beginPath();path(c);c.stroke();
  }c.restore();
 }
 function line(c,id,pts,color,width){stroke(c,id,g=>{g.moveTo(...pts[0]);for(const p of pts.slice(1))g.lineTo(...p);},color,width);}
 function texture(id){
  if(textures.has(id))return textures.get(id);
  const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d'),p=palette(id);
  g.fillStyle=p.surface;g.fillRect(0,0,256,256);
  if(id==='chalkboard'){
   for(let n=0;n<1700;n++){const x=hash(n,1)*256,y=hash(n,2)*256;g.fillStyle=n%2?'rgba(239,244,213,.035)':'rgba(2,20,17,.045)';g.fillRect(x,y,hash(n,3)*2+.5,.8);}
   for(let n=0;n<15;n++){g.strokeStyle='rgba(224,233,207,.025)';g.lineWidth=8+hash(n,4)*15;g.beginPath();g.moveTo(-10,n*20);g.bezierCurveTo(70,n*20-12,190,n*20+17,266,n*20-3);g.stroke();}
  }else{
   const grad=g.createLinearGradient(0,0,256,256);grad.addColorStop(0,'#ffffff22');grad.addColorStop(.5,'#ffffff00');grad.addColorStop(1,'#7896a409');g.fillStyle=grad;g.fillRect(0,0,256,256);
   for(let n=0;n<20;n++){g.strokeStyle='rgba(73,109,116,.018)';g.lineWidth=1;g.beginPath();g.moveTo(0,n*15);g.lineTo(256,n*15+4);g.stroke();}
  }textures.set(id,c);return c;
 }
 function terrainMark(c,id,type,x,y,r,seed,era){
  if(id==='whiteboard'){markerTerrain(c,type,x,y,r,seed,era);return;}
  const p=palette(id),ink=id==='chalkboard'?p.muted:({forest:'#587a57',sand:'#bd9a53',hill:'#91845e',mountain:'#6c797b',water:'#6f9fab',swamp:'#68928a'}[type]||p.muted);
  c.save();c.translate(x,y);c.globalAlpha*=id==='chalkboard'?.72:.67;
  if(type==='forest'){
   for(const [dx,dy,s]of [[-.38,.14,.65],[.32,.29,.62],[0,-.25,.8]])line(c,id,[[dx*r,(dy-.65*s)*r],[(dx-.37*s)*r,(dy+.22*s)*r],[(dx+.37*s)*r,(dy+.22*s)*r],[dx*r,(dy-.65*s)*r]],ink,r*.085);
   line(c,id,[[0,r*.02],[0,r*.55]],ink,r*.07);
  }else if(type==='mountain'||type==='hill'){
   if(type==='hill')stroke(c,id,g=>{g.moveTo(-r*.8,r*.3);g.quadraticCurveTo(-r*.22,-r*.65,r*.3,r*.13);g.quadraticCurveTo(r*.57,-r*.36,r*.94,r*.32);},ink,r*.085);
   else{line(c,id,[[-r*.95,r*.55],[-r*.22,-r*.7],[r*.27,r*.22],[r*.58,-r*.26],[r*.98,r*.55]],ink,r*.09);line(c,id,[[-r*.42,-r*.34],[-r*.21,-r*.14],[-r*.04,-r*.34]],ink,r*.065);line(c,id,[[-r*.22,-r*.7],[-r*.08,r*.3]],ink,r*.055);}
  }else if(type==='water'||type==='deep_water'){
   for(let i=0;i<2;i++)stroke(c,id,g=>{g.moveTo(-r*.8,(i-.5)*r*.38);g.bezierCurveTo(-r*.35,(i-.5)*r*.38-r*.2,r*.3,(i-.5)*r*.38+r*.2,r*.8,(i-.5)*r*.38);},ink,r*.055);
  }else if(type==='urban'&&era==='ancient'){
   line(c,id,[[-r*.62,-r*.1],[0,-r*.55],[r*.62,-r*.1],[-r*.62,-r*.1]],ink,r*.065);for(const dx of [-.42,0,.42])line(c,id,[[dx*r,-r*.04],[dx*r,r*.4]],ink,r*.065);line(c,id,[[-r*.66,r*.46],[r*.66,r*.46]],ink,r*.065);
  }else if(type==='urban'&&era==='medieval'){
   line(c,id,[[-r*.52,r*.46],[-r*.52,-r*.42],[-r*.36,-r*.42],[-r*.36,-r*.3],[-r*.2,-r*.3],[-r*.2,-r*.42],[-r*.04,-r*.42],[-r*.04,r*.46]],ink,r*.065);line(c,id,[[r*.08,r*.46],[r*.08,-r*.02],[r*.34,-r*.3],[r*.6,-r*.02],[r*.6,r*.46]],ink,r*.065);
  }else if(type==='urban'&&era==='napoleonic'){
   for(const dx of [-.4,.32])line(c,id,[[(dx-.24)*r,r*.42],[(dx-.24)*r,-r*.04],[dx*r,-r*.32],[(dx+.24)*r,-r*.04],[(dx+.24)*r,r*.42],[(dx-.24)*r,r*.42]],ink,r*.065);line(c,id,[[r*.44,-r*.2],[r*.44,-r*.42]],ink,r*.06);
  }else if(type==='urban'){
   for(const [dx,dy]of [[-.45,0],[.2,-.23],[.1,.43]]){line(c,id,[[(dx-.18)*r,(dy+.16)*r],[(dx-.18)*r,(dy-.18)*r],[(dx+.18)*r,(dy-.18)*r],[(dx+.18)*r,(dy+.16)*r],[(dx-.18)*r,(dy+.16)*r]],ink,r*.065);}
  }else if(type==='swamp'){
   for(let n=0;n<3;n++){const xx=(n-1)*r*.5;line(c,id,[[xx-r*.13,r*.25],[xx,-r*.16],[xx+r*.13,r*.25]],ink,r*.065);line(c,id,[[xx-r*.18,r*.4],[xx+r*.18,r*.4]],ink,r*.055);}
  }else if(type==='sand'){
   for(let n=0;n<4;n++){c.fillStyle=ink;c.beginPath();c.arc((hash(seed+n,4)-.5)*r*1.5,(hash(seed+n,5)-.5)*r,Math.max(.55,r*.055),0,Math.PI*2);c.fill();}
  }else if(type==='grass'){
   line(c,id,[[-r*.2,r*.12],[-r*.26,-r*.12],[-r*.05,r*.09],[r*.04,-r*.14],[r*.17,r*.1]],ink,r*.052);
  }c.restore();
 }
 function terrain(c,id,hexes,geometry,trace,sp,ox,oy,era='modern'){
  const p=palette(id),surface=()=>{c.save();c.translate(ox,oy);c.fillStyle=c.createPattern(texture(id),'repeat');c.fillRect(-ox,-oy,c.canvas.width,c.canvas.height);c.restore();};c.save();surface();
  trace(c,geometry.land,sp,ox,oy);c.fillStyle=p.grass;c.fill();c.save();c.clip();
  for(const [type,loops]of geometry.types){if(type==='water'||type==='deep_water'||!p[type])continue;trace(c,loops,sp,ox,oy);c.fillStyle=p[type];c.fill();}
  c.globalAlpha=id==='chalkboard'?.30:.10;surface();c.restore();
  // Faint outlines and marks are clipped to connected terrain, never cell boxes.
  for(const [type,loops]of geometry.types){
   c.save();trace(c,loops,sp,ox,oy);c.clip();
   for(const h of hexes){if(h.type!==type)continue;const n=hash(h.q,h.r);if((type==='grass'&&n<.82)||(type==='sand'&&n<.65)||(type.includes('water')&&n<.80))continue;terrainMark(c,id,type,h.x+ox,h.y+oy,sp*(.28+n*.1),h.q*91+h.r,era);}
   c.restore();
  }
  stroke(c,id,g=>{trace(g,geometry.land,sp,ox,oy);},id==='chalkboard'?'#b7d0b0':'#668e77',id==='chalkboard'?1.7:1.3);
  c.restore();
 }
 function person(c,id,x,y,r,color,era,marine,mount){
  c.save();c.translate(x,y);stroke(c,id,g=>g.arc(0,-r*.48,r*.18,0,Math.PI*2),color,r*.1);
  if(era==='napoleonic')line(c,id,[[-r*.19,-r*.59],[-r*.19,-r*.83],[r*.16,-r*.83],[r*.16,-r*.59]],color,r*.09);
  if(era==='medieval')line(c,id,[[-r*.18,-r*.5],[r*.18,-r*.5],[r*.13,-r*.31]],color,r*.07);
  if(era==='ancient')stroke(c,id,g=>{g.moveTo(-r*.22,-r*.56);g.quadraticCurveTo(-r*.04,-r*.95,r*.26,-r*.66);},color,r*.08);
  line(c,id,[[0,-r*.27],[0,r*.24],[-r*.24,r*.62]],color,r*.13);line(c,id,[[0,r*.2],[r*.24,r*.62]],color,r*.13);
  line(c,id,[[-r*.28,-r*.04],[0,-r*.16],[r*.28,r*.04]],color,r*.1);
  if(era==='medieval'&&mount){stroke(c,id,g=>{g.moveTo(r*.32,-r*.5);g.quadraticCurveTo(r*.75,0,r*.32,r*.44);g.closePath();},color,r*.07);line(c,id,[[r*.1,-r*.04],[r*.79,-r*.04]],color,r*.075);}
  else if(era==='medieval'){line(c,id,[[r*.1,-r*.02],[r*.5,-r*.62]],color,r*.08);line(c,id,[[r*.12,-r*.26],[r*.34,-r*.08]],color,r*.07);line(c,id,[[-r*.48,-r*.2],[-r*.08,-r*.2],[-r*.1,r*.14],[-r*.28,r*.42],[-r*.46,r*.14],[-r*.48,-r*.2]],color,r*.08);}
  else if(era==='ancient'){line(c,id,[[r*.35,-r*.64],[r*.35,r*.41]],color,r*.09);if(!mount)stroke(c,id,g=>g.ellipse(-r*.27,r*.02,r*.17,r*.23,0,0,Math.PI*2),color,r*.08);}
  else line(c,id,[[r*.04,r*.04],[r*.53,-r*.32]],color,r*.1);
  if(marine){line(c,id,[[-r*.41,r*.77],[r*.41,r*.77]],color,r*.07);}
  c.restore();
 }
 function unit(c,id,u,r,color,era='modern'){
  if(id==='whiteboard'){markerUnit(c,u,r,color,era);return;}
  const p=palette(id),ink=id==='chalkboard'?p.ink:p.ink,old=era==='ancient'||era==='medieval',mounted=old||era==='napoleonic';
  c.save();c.lineCap='round';c.lineJoin='round';
  // An irregular hand-drawn label, with faction ink and an open illustration.
  c.fillStyle=id==='chalkboard'?'#243e35ed':'#f8f8f0ee';c.beginPath();c.roundRect(-r*1.15,-r*.93,r*2.3,r*1.88,r*.22);c.fill();
  stroke(c,id,g=>{g.moveTo(-r*.96,-r*.88);g.quadraticCurveTo(0,-r*.95,r*.99,-r*.86);g.lineTo(r*1.1,r*.66);g.quadraticCurveTo(0,r*.83,-r*1.08,r*.72);g.closePath();},color,r*.105);
  c.scale(.92,.92);
  if(u.type==='light'||u.type==='marine'||u.type==='mountaineer'){
   person(c,id,0,-r*.02,r*.9,ink,era,u.type==='marine',u.type==='mountaineer');
   if(u.type==='mountaineer')line(c,id,[[-r*.85,r*.48],[-r*.52,-r*.18],[-r*.23,r*.48]],color,r*.09);
   if(u.type==='marine'){stroke(c,id,g=>{g.moveTo(-r*.7,r*.48);g.quadraticCurveTo(-r*.5,r*.83,0,r*.82);g.quadraticCurveTo(r*.5,r*.83,r*.7,r*.48);g.moveTo(0,r*.82);g.lineTo(0,r*.41);},color,r*.08);}
  }else if(u.type==='heavy'&&era==='ancient'){
   stroke(c,id,g=>g.arc(-r*.5,r*.44,r*.26,0,Math.PI*2),ink,r*.1);line(c,id,[[-r*.86,-r*.02],[-r*.66,r*.25],[r*.04,r*.25],[r*.04,-r*.05]],ink,r*.12);person(c,id,-r*.44,-r*.38,r*.62,ink,era,false,false);
   line(c,id,[[0,r*.19],[r*.45,r*.12],[r*.53,-r*.37],[r*.86,-r*.41],[r*.99,-r*.07],[r*.62,-r*.02],[r*.57,r*.3],[r*.2,r*.3]],ink,r*.1);for(const x of [.29,.59])line(c,id,[[r*x,r*.3],[r*(x-.06),r*.7]],ink,r*.1);
  }else if(u.type==='motorized'&&mounted||u.type==='heavy'&&(old||era==='napoleonic')){
   stroke(c,id,g=>{g.moveTo(-r*.67,r*.19);g.bezierCurveTo(-r*.76,-r*.42,r*.2,-r*.22,r*.37,-r*.5);g.lineTo(r*.67,-r*.53);g.lineTo(r*.83,-r*.12);g.lineTo(r*.47,-r*.05);g.lineTo(r*.39,r*.27);g.lineTo(-r*.67,r*.27);},ink,r*.11);
   for(const x of [-.53,.3])line(c,id,[[x*r,r*.23],[(x-.1)*r,r*.68]],ink,r*.11);
   if(era==='medieval')line(c,id,[[-r*.7,-r*.06],[-r*.72,r*.44],[-r*.45,r*.36],[-r*.18,r*.44],[r*.1,r*.36],[r*.36,r*.44],[r*.4,-r*.06]],color,r*.07);
   person(c,id,-r*.1,-r*.34,r*.53,ink,era,false,false);
   if(u.type==='heavy')line(c,id,[[-r*.87,r*.6],[-r*.87,-r*.3]],color,r*.12);
  }else if(u.type==='heavy'){
   stroke(c,id,g=>g.roundRect(-r*.85,-r*.4,r*1.7,r*.95,r*.22),ink,r*.12);stroke(c,id,g=>g.roundRect(-r*.44,-r*.64,r*.84,r*.62,r*.15),ink,r*.11);line(c,id,[[r*.12,-r*.43],[r*.95,-r*.72]],ink,r*.17);
   for(let i=0;i<5;i++)line(c,id,[[(-.61+i*.3)*r,r*.28],[(-.61+i*.3)*r,r*.51]],ink,r*.065);
  }else if(u.type==='convoy'&&!u.convoySeaRoute&&era==='ancient'){
   // Ox cart: grain sacks on a two-wheeled cart behind a yoked ox.
   line(c,id,[[-r*.86,-r*.12],[-r*.86,r*.24],[r*.08,r*.24],[r*.08,-r*.12]],ink,r*.1);for(const x of [-.62,-.22])stroke(c,id,g=>g.ellipse(x*r,-r*.24,r*.17,r*.13,0,0,Math.PI*2),ink,r*.08);
   stroke(c,id,g=>g.arc(-r*.39,r*.42,r*.27,0,Math.PI*2),ink,r*.1);line(c,id,[[-r*.66,r*.42],[-r*.12,r*.42]],ink,r*.06);line(c,id,[[-r*.39,r*.15],[-r*.39,r*.69]],ink,r*.06);
   line(c,id,[[r*.08,r*.1],[r*.36,r*.04]],ink,r*.08);stroke(c,id,g=>g.ellipse(r*.6,r*.04,r*.27,r*.18,0,0,Math.PI*2),ink,r*.1);stroke(c,id,g=>g.ellipse(r*.95,-r*.08,r*.11,r*.09,0,0,Math.PI*2),ink,r*.08);
   line(c,id,[[r*.86,-r*.2],[r*.92,-r*.3],[r*.98,-r*.22],[r*1.06,-r*.32]],ink,r*.06);for(const x of [.42,.76])line(c,id,[[x*r,r*.2],[x*r,r*.56]],ink,r*.09);
  }else if(u.type==='convoy'&&!u.convoySeaRoute&&era==='napoleonic'){
   // Supply wagon loaded with barrels, drawn by a horse.
   line(c,id,[[-r*.92,r*.18],[r*.14,r*.18]],ink,r*.1);for(const x of [-.72,-.4,-.08])stroke(c,id,g=>g.ellipse(x*r,-r*.04,r*.14,r*.2,0,0,Math.PI*2),ink,r*.08);line(c,id,[[-r*.86,-r*.04],[r*.06,-r*.04]],color,r*.06);
   for(const x of [-.67,-.03])stroke(c,id,g=>g.arc(x*r,r*.43,r*.19,0,Math.PI*2),ink,r*.1);
   line(c,id,[[r*.12,r*.19],[r*.55,r*.11],[r*.58,-r*.26],[r*.87,-r*.41],[r*1.02,-r*.16],[r*.75,-r*.08],[r*.73,r*.24],[r*.43,r*.24],[r*.4,r*.56]],ink,r*.08);
  }else if(u.type==='convoy'&&!u.convoySeaRoute&&mounted){
   line(c,id,[[-r*.87,-r*.19],[-r*.87,r*.28],[r*.13,r*.28],[r*.13,-r*.19],[-r*.87,-r*.19]],ink,r*.1);
   stroke(c,id,g=>{g.moveTo(-r*.84,-r*.19);g.bezierCurveTo(-r*.72,-r*.77,-r*.02,-r*.77,r*.1,-r*.19);},ink,r*.1);
   for(const x of [-.67,-.03])stroke(c,id,g=>g.arc(x*r,r*.43,r*.19,0,Math.PI*2),ink,r*.1);
   line(c,id,[[r*.12,r*.19],[r*.55,r*.11],[r*.58,-r*.26],[r*.87,-r*.41],[r*1.02,-r*.16],[r*.75,-r*.08],[r*.73,r*.24],[r*.43,r*.24],[r*.4,r*.56]],ink,r*.08);
  }else if(u.type==='motorized'||u.type==='convoy'&&!u.convoySeaRoute){
   line(c,id,[[-r*.83,r*.26],[-r*.83,-r*.4],[r*.24,-r*.4],[r*.24,-r*.13],[r*.63,-r*.13],[r*.86,r*.19],[r*.86,r*.36],[-r*.83,r*.36]],ink,r*.11);
   if(mounted){line(c,id,[[r*.87,r*.2],[r*1.04,-r*.02]],ink,r*.1);}else line(c,id,[[r*.35,-r*.05],[r*.56,-r*.05],[r*.7,r*.14],[r*.35,r*.14],[r*.35,-r*.05]],ink,r*.065);
   for(const x of [-.5,.57])stroke(c,id,g=>g.arc(x*r,r*.41,r*.18,0,Math.PI*2),ink,r*.1);
  }else{
   if(era==='ancient'){
    // Oared galley: a long low hull with a ram, one square sail and a bank of oars.
    line(c,id,[[-r*.92,r*.02],[-r*.7,r*.4],[r*.62,r*.4],[r*1.04,r*.3],[r*.66,r*.12],[-r*.92,r*.12],[-r*.92,r*.02]],ink,r*.1);stroke(c,id,g=>{g.moveTo(-r*.92,r*.04);g.quadraticCurveTo(-r*1.1,-r*.3,-r*.8,-r*.4);},ink,r*.08);
    line(c,id,[[0,r*.1],[0,-r*.72]],ink,r*.085);line(c,id,[[-r*.36,-r*.64],[r*.36,-r*.64],[r*.32,-r*.16],[-r*.32,-r*.16],[-r*.36,-r*.64]],ink,r*.08);
    for(let n=0;n<(u.type==='ship'?5:3);n++)line(c,id,[[(-.5+n*.27)*r,r*.42],[(-.64+n*.27)*r,r*.82]],ink,r*.055);
   }else if(era==='medieval'){
    // Cog: a deep round hull with castles fore and aft under a bellied square sail.
    line(c,id,[[-r*.9,-r*.02],[-r*.62,r*.58],[r*.6,r*.58],[r*.92,-r*.02],[-r*.9,-r*.02]],ink,r*.1);
    line(c,id,[[-r*.86,-r*.02],[-r*.86,-r*.3],[-r*.46,-r*.3],[-r*.46,-r*.02]],ink,r*.08);line(c,id,[[r*.5,-r*.02],[r*.5,-r*.28],[r*.88,-r*.28],[r*.88,-r*.02]],ink,r*.08);
    line(c,id,[[0,-r*.02],[0,-r*.88]],ink,r*.085);stroke(c,id,g=>{g.moveTo(-r*.32,-r*.8);g.lineTo(r*.32,-r*.8);g.quadraticCurveTo(r*.46,-r*.52,r*.32,-r*.26);g.lineTo(-r*.32,-r*.26);g.quadraticCurveTo(-r*.18,-r*.52,-r*.32,-r*.8);},ink,r*.08);
   }else if(era==='napoleonic'){
    // Ship of the line: three masts of stacked square sails over a row of gun ports.
    line(c,id,[[-r*.96,r*.04],[-r*.7,r*.56],[r*.6,r*.56],[r*.98,r*.04],[-r*.96,r*.04]],ink,r*.1);
    if(u.type==='ship')for(let n=0;n<5;n++)line(c,id,[[(-.58+n*.27)*r,r*.3],[(-.48+n*.27)*r,r*.3]],ink,r*.09);
    for(const x of [-.5,0,.5]){line(c,id,[[x*r,r*.02],[x*r,-r*.84]],ink,r*.07);for(const [y0,y1]of [[-.76,-.52],[-.44,-.18]])line(c,id,[[(x-.17)*r,y0*r],[(x+.17)*r,y0*r],[(x+.15)*r,y1*r],[(x-.15)*r,y1*r],[(x-.17)*r,y0*r]],ink,r*.055);}
   }else{
    line(c,id,[[-r*.96,r*.12],[-r*.63,r*.61],[r*.56,r*.61],[r*.97,r*.12],[-r*.96,r*.12]],ink,r*.11);line(c,id,[[-r*.38,r*.1],[-r*.38,-r*.24],[r*.32,-r*.24],[r*.32,r*.1]],ink,r*.095);line(c,id,[[0,-r*.24],[0,-r*.73],[r*.3,-r*.61]],ink,r*.08);if(u.type==='ship')line(c,id,[[r*.3,-r*.1],[r*.91,-r*.33]],ink,r*.12);}
   if(u.type==='transport'||u.type==='convoy'){line(c,id,[[-r*.65,r*.05],[-r*.65,-r*.29],[-r*.34,-r*.29],[-r*.34,r*.05]],color,r*.1);}
   if(u.type==='supply'){line(c,id,[[r*.59,-r*.43],[r*.59,-r*.02]],color,r*.14);line(c,id,[[r*.39,-r*.23],[r*.79,-r*.23]],color,r*.14);}
  }
  if(u.isGeneral){line(c,id,[[-r*.3,-r*1.03],[0,-r*1.23],[r*.3,-r*1.03]],'#d3b65c',r*.1);}
  c.restore();
 }
 // Era structures. Each class has one drawing per era, painted in the pack's own style: chalk lines on slate,
 // filled marker shapes, or the classic sticker look (Default and Atlas HD hospitals). Modern keeps each pack's own
 // art where it already reads as modern. Ops: p polygon, l line, c circle, e ellipse, a dome (upper half disc),
 // f pennant flag, b hanging banner (fills: wall stone roof wood dark water field fire sand grain smoke med team).
 const merlons=(x0,x1,top,depth,n,base)=>{const sw=(x1-x0)/(2*n-1),pts=[x0,base,x0,top];for(let i=0;i<n;i++){const a=x0+2*i*sw,b=a+sw;if(i)pts.push(a,top+depth,a,top);pts.push(b,top);if(i<n-1)pts.push(b,top+depth);}pts.push(x1,base);return pts;};
 const rect=(x,y,w,h)=>[x,y,x+w,y,x+w,y+h,x,y+h];
 const ERA_SHAPES={
  ancient:{
   // A columned temple on its steps.
   city:[['p','stone',rect(-20,11,40,5)],['p','stone',rect(-17,8,34,3)],...[-13.5,-6.75,0,6.75,13.5].map(x=>['p','wall',rect(x-1.7,-5,3.4,13)]),['p','stone',rect(-18,-9,36,4)],['p','roof',[-19,-9,0,-21,19,-9]],['c','dark',0,-13.2,1.7],['f',23,10,30]],
   // A legion camp: sharpened palisade, two timber gate towers and the standard.
   fort:[['p','wood',(()=>{const pts=[-18,16,-18,-8];for(let x=-16;x<=18;x+=2)pts.push(x,(x/2)%2?-12:-8);pts.push(18,16);return pts;})()],...[-14,-10,10,14].map(x=>['l','muted',[x,15,x,-7]]),['p','wood',rect(-9,-15,5,31)],['p','wood',rect(4,-15,5,31)],['p','roof',rect(-10,-18,7,3)],['p','roof',rect(3,-18,7,3)],['p','dark',[-4,16,4,16,4,5,-4,5]],['b',0,5,25]],
   // A healing sanctuary: colonnade, pediment and the rod of Asclepius.
   hospital:[['p','stone',rect(-22,15,44,4)],['p','wall',rect(-20,-4,40,19)],...[-16,-9,9,16].map(x=>['l','muted',[x,14,x,-3]]),['p','dark',[-4,15,4,15,4,4,-4,4]],['p','roof',[-22,-4,0,-17,22,-4]],['l','med',[0,-15,0,-5],2.4],['l','med',[-2.4,-12.6,2.2,-11,-2.2,-9.2,2.2,-7.4],1.5]],
   // A smithy: stone hearth, open fire and an anvil.
   factory:[['p','stone',rect(-9,-1,10,8)],['p','fire',[-7,-1,-5.5,-7,-4,-3.5,-2.5,-9,-1,-1]],['p','dark',[2,-2,9,-2,8,0.5,6.5,0.5,7,7,3.8,7,4.3,0.5,2.8,0.5]]],
   // A stone quay with a moored oared galley.
   harbor:[['p','stone',rect(-9,4,18,5)],['p','wood',[-8,-1,8,-1,5,3,-5,3]],['l','ink',[8,-1,10,1]],['l','ink',[0,-1,0,-9]],['p','wall',rect(-3,-8,6,4)],...[-5,-2,1,4].map(x=>['l','ink',[x,3,x-1.5,6]])],
   // A tied sheaf of grain.
   farm:[...[[-5,-5],[-2,-7],[2,-7],[5,-5]].map(([x,y])=>['l','grain',[0,8,x,y]]),...[[-5,-6],[-2,-8],[2,-8],[5,-6]].map(([x,y])=>['e','grain',x,y,1.4,2.3]),['l','ink',[-2.8,2,2.8,2]]]
  },
  medieval:{
   // A walled town: curtain wall, crenellated keep, church spire and a gabled house.
   city:[['p','stone',merlons(-20,20,0,3,7,16)],['p','wall',rect(-18,-9,7,9)],['p','roof',[-19,-9,-14.5,-22,-10,-9]],['l','ink',[-14.5,-22,-14.5,-26]],['l','ink',[-16,-24.6,-13,-24.6]],['p','wall',rect(10,-7,8,7)],['p','roof',[9,-7,14,-13,19,-7]],['p','stone',merlons(-8,8,-19,3,3,16)],['p','dark',[-3,16,3,16,3,9,0,6.5,-3,9]],['p','dark',rect(-1,-9,2,5)],['f',0,-19,10]],
   // A castle: two crenellated towers, curtain wall and a gatehouse.
   fort:[['p','stone',merlons(-13,13,-8,3,5,15)],['p','stone',merlons(-19,-10,-15,3,2,15)],['p','stone',merlons(10,19,-15,3,2,15)],['p','dark',[-4,15,4,15,4,6,0,2.5,-4,6]],['p','dark',rect(-15.5,-6,2,5)],['p','dark',rect(13.5,-6,2,5)],['f',-14.5,-15,11]],
   // An infirmary hall beside a chapel with a spire.
   hospital:[['p','wall',rect(-22,-2,32,21)],['p','roof',[-23,-2,11,-2,6,-11,-18,-11]],['p','stone',rect(10,-8,12,27)],['p','roof',[9,-8,16,-23,23,-8]],['l','med',[-6,3,-6,14],3],['l','med',[-10.5,7.5,-1.5,7.5],3],['p','dark',[-19,12,-16,12,-16,6,-17.5,4,-19,6]],['p','dark',[4,12,7,12,7,6,5.5,4,4,6]],['p','dark',[14,19,18,19,18,12,16,9.5,14,12]]],
   // A watermill.
   factory:[['l','water',[-9,8,10,8]],['p','wall',rect(-8,-3,11,10)],['p','roof',[-9,-3,-2.5,-10,4,-3]],['c','wood',5.5,3,4.5],['l','ink',[1,3,10,3]],['l','ink',[5.5,-1.5,5.5,7.5]],['p','dark',rect(-5,1,3,6)]],
   // A timber pier and a cog with castles fore and aft.
   harbor:[['p','wood',rect(-9,4,18,2.5)],...[-7,-1,5].map(x=>['l','ink',[x,6.5,x,9]]),['p','wood',[-6,-1,6,-1,4,3,-4,3]],['p','wood',rect(-6,-3,3,2)],['p','wood',rect(3,-3,3,2)],['l','ink',[0,-1,0,-10]],['p','wall',[-3,-9,3,-9,3.5,-4,-3.5,-4]]],
   // A post windmill.
   farm:[['p','wall',[-3,8,3,8,2,-2,-2,-2]],['p','roof',[-3,-2,0,-5,3,-2]],['l','ink',[-6,-9,6,3]],['l','ink',[-6,3,6,-9]],['p','dark',rect(-1,4,2,4)]]
  },
  napoleonic:{
   // A domed town hall with a columned portico.
   city:[['p','wall',rect(-19,-2,38,18)],['p','roof',[-20,-2,20,-2,17,-6,-17,-6]],['a','roof',0,-6,8],['p','wall',rect(-1.6,-17,3.2,3)],...[-16,-12,10,14].flatMap(x=>[['p','dark',rect(x,2,2.4,4)],['p','dark',rect(x,9,2.4,4)]]),['p','dark',rect(-2.5,9,5,7)],['l','ink',[-5,16,-5,4]],['l','ink',[5,16,5,4]],['p','stone',[-7,4,0,-0.5,7,4]],['f',0,-17,9]],
   // A bastioned star fort, seen from above.
   fort:[['p','stone',[-11,-5,-16,-7,-18,-18,-7,-16,-5,-11,5,-11,7,-16,18,-18,16,-7,11,-5,11,5,16,7,18,18,7,16,5,11,-5,11,-7,16,-18,18,-16,7,-11,5]],['p','field',rect(-7,-7,14,14)],...[[-13,-13],[13,-13],[13,13],[-13,13]].map(([x,y])=>['c','dark',x,y,1.6]),['f',0,3,15]],
   // A field hospital: two bell tents and a flag with a red cross.
   hospital:[['p','wall',[-23,19,-19,6,-13,-5,-7,6,-3,19]],['p','dark',[-15,19,-11,19,-13,10]],['l','ink',[-13,-5,-13,-8]],['p','wall',[-4,19,1,4,9,-10,17,4,22,19]],['p','dark',[7,19,11,19,9,9]],['l','ink',[9,-10,9,-23]],['p','wall',rect(9,-23,10,7)],['l','med',[14,-22,14,-17],2],['l','med',[11,-19.5,17,-19.5],2]],
   // A brick manufactory with a tall smoking chimney.
   factory:[['p','wall',rect(-9,-2,14,9)],['p','roof',[-10,-2,6,-2,3,-5,-7,-5]],['p','stone',rect(5,-11,3,18)],['c','smoke',5.5,-13.5,1.8],['c','smoke',3,-15.5,1.4],['p','dark',rect(-7,1,2.4,3)],['p','dark',rect(-2.4,1,2.4,3)]],
   // A stone jetty with a lighthouse and a two-masted brig.
   harbor:[['p','stone',rect(-9,5,12,4)],['p','wall',[-5,5,1,5,0,-6,-4,-6]],['p','fire',rect(-4.5,-9,5,3)],['p','roof',[-5,-9,-2,-11.5,1,-9]],['p','wood',[3,2,9,2,8,4.5,4,4.5]],['l','ink',[6,2,6,-6]],['p','wall',[6,-6,9,-0.5,6,0.5]]],
   // A barn with a gambrel roof and a haystack.
   farm:[['p','wood',rect(-8,-1,12,9)],['p','roof',[-9,-1,-6,-5,-2,-7,2,-5,5,-1]],['p','dark',rect(-4.5,3,4,5)],['l','muted',[-4.5,3,-0.5,8]],['e','grain',7,5,2.5,3]]
  },
  modern:{
   // City towers (chalk; Whiteboard keeps its own blocks).
   city:[['p','wall',rect(-19,-6,11,22)],['p','stone',rect(-7,-20,12,36)],['l','ink',[-1,-20,-1,-25]],['p','wall',rect(6,-2,12,18)],...[0,6].map(y=>['l','muted',[-17,y,-10,y]]),...[-14,-8,-2,4].map(y=>['l','muted',[-5,y,3,y]]),...[4,10].map(y=>['l','muted',[8,y,16,y]]),['f',21,12,30]],
   // A concrete pillbox behind a row of sandbags.
   fort:[['p','stone',[-14,9,14,9,12,-5,-12,-5]],['p','stone',rect(-16,-9,32,4)],['p','dark',rect(-8,-1.5,16,2.6)],...[-12,-6,0,6,12].map(x=>['e','sand',x,12,3.4,2.3]),['f',12,-9,12]]
  }
 };
 // Resource sites (js/resources.js). The deposit looks the same in every era: rocks flecked with ore, a bank of
 // clay with a flooded pit, white heaps on a salt pan. The building put on it changes with the era, and keeps a hint
 // of its deposit (ore by the mine, bricks by the brickworks, salt by the salt works) so a built site still reads as
 // its kind. (Until 2026-12-14 these were timber and farmland, with lumber camps and farms on them: grass and forest
 // are everywhere on the map, so players asked why they could not build on any of it.)
 /** A rounded heap (salt), from its base line: centre x, base y, half width, height. */
 const heap=(cx,by,hw,h)=>[cx-hw,by,cx-hw*.62,by-h*.55,cx-hw*.28,by-h*.9,cx,by-h,cx+hw*.28,by-h*.9,cx+hw*.62,by-h*.55,cx+hw,by];
 /** A stack of bricks standing on y=by: rows of joints, staggered like a wall. */
 const brickPile=(x,by,w,rows,fill='brick')=>{const rh=3.4,ops=[['p',fill,rect(x,by-rows*rh,w,rows*rh)]];
  for(let r=0;r<rows;r++){const y0=by-(r+1)*rh,y1=by-r*rh;if(r)ops.push(['l','ink',[x,y1,x+w,y1],.8]);for(const k of r%2?[.25,.75]:[.5])ops.push(['l','ink',[x+w*k,y0,x+w*k,y1],.8]);}return ops;};
 const SITE_DEPOSITS={
  ore:[['p','rock',[-19,14,-15,3,-9,-4,-2,-7,5,-5,11,1,15,8,18,14]],['p','rock',[3,14,7,6,12,5,16,9,18,14]],['l','muted',[-9,-4,-6,6]],['l','muted',[-2,-7,0,2]],
   ['p','ore',[-8,4,-5,1,-3,4,-5,7]],['p','ore',[0,-3,2,-5,4,-2,2,0]],['p','ore',[-14,10,-12,8,-10,10,-12,12]],['p','ore',[9,9,11,7,13,9,11,11]]],
  wood:[['p','clay',[-20,14,-17,7,-11,2,-4,0,3,0,10,2,16,6,20,14]],['l','muted',[-15,9,-6,6]],['l','muted',[8,5,15,9]],['e','water',-1,10.5,6.5,2.4],
   ['e','clay',13.5,12.5,2.6,1.6],['e','clay',-16,12.5,2.2,1.4],['l','ink',[8,-8,5.2,5]],['p','iron',[3.6,4.2,6.8,4.9,6,9.6,2.8,8.9]]],
  grain:[['p','brine',[-20,14,20,14,17,4,-17,4]],['e','salt',-10,10.8,5,1.3],['e','salt',9,11.6,6,1.2],
   ['p','salt',heap(-12,12,6,7)],['p','salt',heap(1,12,8,12)],['p','salt',heap(13,12,5,6.5)],['l','muted',[3,2,5,8]]]
 };
 const logEnds=pts=>pts.map(([x,y])=>['e','log',x,y,2.5,2.3]);
 const SITE_BUILDINGS={
  ancient:{
   // A mine cut into a rock face: timbered adit and a heap of ore.
   mine:[['p','rock',[-21,14,-17,1,-9,-7,1,-10,10,-6,17,2,21,14]],['p','dark',[-6,14,-6,4,-3,0,3,0,6,4,6,14]],['p','wood',rect(-8,1,2.4,13)],['p','wood',rect(5.6,1,2.4,13)],['p','wood',rect(-9,-1,18,2.6)],
    ['p','ore',[10,14,12,9,15,8,18,10,19,14]],['p','ore',[-17,14,-15,11,-12,11,-11,14]],['f',-12,-3,12]],
   // A brickworks of sun-dried mud bricks: a mud-brick hut, rows of bricks drying and a stack of finished ones.
   lumbercamp:[['p','clay',[8,7,11,1,15,-1,19,1,22,7]],['p','mud',rect(-21,2,13,12)],['p','roof',rect(-22,0,15,2.6)],['p','dark',rect(-16,7,4,7)],
    ...[[-4,12],[1,12],[-1.5,8.6],[3.5,8.6]].map(([x,y])=>['p','mud',rect(x,y,4,2)]),...brickPile(9,14,12,2,'mud'),['f',-14.5,0,8]],
   // A salt works: a hut beside shallow pans of brine drying in the sun, and heaps of salt raked out of them.
   farmstead:[['p','brine',[-4,14,21,14,20,3,-3,3]],['l','muted',[-3.5,8.5,20.5,8.5]],['l','muted',[8.5,3,8.5,14]],['p','salt',heap(14.5,8.5,4,6)],['p','salt',heap(2,13.5,3.5,4.5)],
    ['p','wall',rect(-20,2,13,12)],['p','roof',[-22,2,-13.5,-6,-5,2]],['p','dark',rect(-16,8,4,6)],['f',-13.5,-6,8]]
  },
  medieval:{
   // A shaft under a timber windlass, a spoil heap and an ore cart.
   mine:[['p','rock',[-21,14,-17,5,-12,2,-8,14]],['p','dark',rect(-6,10,13,4)],['p','wood',[-9,14,-7,14,-1,-12,-3,-12]],['p','wood',[10,14,8,14,2,-12,4,-12]],['p','wood',rect(-5,-2,11,2.2)],
    ['c','wood',.5,-1,3.4],['l','ink',[.5,2,.5,9]],['p','stone',rect(-1,7,3,3)],['p','wood',rect(11,6,9,5)],['c','dark',13,12,1.5],['c','dark',18,12,1.5],['p','ore',[12,6,14,3.5,17,3,19,6]],['f',.5,-12,7]],
   // A brickworks: a thatched hut and a clamp, a mound of stacked bricks fired where it stands, smoking.
   lumbercamp:[['p','wall',rect(-21,1,14,13)],['p','grain',[-22.5,1,-14,-9,-5.5,1]],['l','ink',[-18,1,-18,14]],['l','ink',[-10,1,-10,14]],['p','dark',rect(-16,8,4,6)],
    ['c','smoke',5,-2,2.8],['c','smoke',9,-5.5,2.2],['c','smoke',12,-9,1.6],['p','brick',[-3,14,-1,3,15,3,17,14]],['l','ink',[-2,8.5,16,8.5],.9],
    ...[[3,3,3,8.5],[9,3,9,8.5],[0,8.5,0,14],[6,8.5,6,14],[12,8.5,12,14]].map(p=>['l','ink',p,.9]),['p','dark',[-1,3,1,1,13,1,15,3]],...brickPile(17.5,14,4.5,2),['f',-14,-9,7]],
   // A salt works: a thatched boiling house, its smoke, a pan of brine and heaps of salt.
   farmstead:[['c','smoke',-10,-11,2.4],['c','smoke',-7,-14.5,1.8],['p','wall',rect(-21,1,15,13)],['p','grain',[-22.5,1,-13.5,-9,-4.5,1]],['p','dark',rect(-16,7,4,7)],
    ['p','salt',heap(14,14,5.5,11)],['p','salt',heap(20,14,2.6,5)],['p','brine',[-3,14,9,14,8,8,-2,8]],['f',-13.5,-9,7]]
  },
  napoleonic:{
   // A stone engine house with its beam and tall chimney, and a spoil heap.
   mine:[['p','rock',[6,14,12,4,16,3,21,14]],['p','ore',[12,11,13.5,9,15,11,13.5,13]],['p','stone',rect(-17,-6,15,20)],['p','roof',[-18,-6,-9.5,-14,-1,-6]],['p','dark',[-12,14,-12,7,-9.5,4.5,-7,7,-7,14]],['p','dark',rect(-11,-2,3,3.5)],
    ['l','ink',[-17,-1,-22,-1]],['l','ink',[-21,-1,-21,10]],['p','stone',rect(1,-22,4.5,36)],['p','dark',rect(1,-23,4.5,2)],['c','smoke',4,-26,2.4],['c','smoke',7.5,-29,1.8],['f',-9.5,-14,8]],
   // A brickworks: a drying shed, a bottle kiln with its smoke and stacks of fired bricks.
   lumbercamp:[['p','wood',rect(-21,1,12,13)],['p','roof',[-22.5,1,-15,-6,-7.5,1]],['p','dark',rect(-17,6,4,8)],['c','smoke',2,-19,2.6],['c','smoke',5.5,-23,2],
    ['p','brick',[-6,14,-7,6,-4,-2,-1,-8,-1,-14,5,-14,5,-8,8,-2,11,6,10,14]],['p','dark',[0,14,0,9,2,7,4,9,4,14]],['p','dark',rect(-1.5,-15.5,7,2)],...brickPile(12,14,9,2),['f',-15,-6,8]],
   // A salt works: a stone boiling house with its chimney, heaps of salt and iron pans of brine.
   farmstead:[['c','smoke',-8.5,-18,2.2],['c','smoke',-5.5,-21,1.6],['p','stone',rect(-10,-15,3,9)],['p','stone',rect(-21,-2,15,16)],['p','roof',[-22.5,-2,-13.5,-10,-4.5,-2]],
    ['p','dark',rect(-19,2,3,3)],['p','dark',rect(-11.5,2,3,3)],['p','dark',rect(-15,7,3.5,7)],['p','salt',heap(3,7,4,8)],['p','salt',heap(14,7,6.5,13)],
    ['p','brine',[-3,14,21,14,21,6,-3,6]],['l','ink',[-3,10,21,10]],['l','ink',[9,6,9,14]],['f',-13.5,-10,8]]
  },
  modern:{
   // A steel headframe over the shaft, a winding house and an ore bin.
   mine:[['p','iron',[-10,14,-7.5,14,-1,-15,-3,-15]],['p','iron',[10,14,7.5,14,1,-15,3,-15]],['l','ink',[-7,4,7,4]],['l','ink',[-5,-5,5,-5]],['l','ink',[-7,4,5,-5]],['l','ink',[7,4,-5,-5]],
    ['c','iron',0,-16,4.4],['c','dark',0,-16,1.6],['l','ink',[0,-12,0,10]],['p','wall',rect(-21,4,11,10)],['p','roof',rect(-22,1.5,13,2.8)],['p','dark',rect(-18,8,4,6)],
    ['p','stone',[12,14,12,4,20,4,20,14]],['p','ore',[12,4,14,1,18,1,20,4]],['f',-16,1.5,8]],
   // A brickworks: a works hall with a sawtooth roof, a tall chimney and pallets of bricks.
   lumbercamp:[['p','wall',rect(-21,-1,17,15)],['p','stone',[-22,-1,-22,-5,-17,-1,-17,-5,-12,-1,-12,-5,-7,-1,-7,-5,-3,-1]],['p','dark',rect(-16,5,7,9)],
    ['c','smoke',2,-25,2.4],['c','smoke',5.5,-28,1.8],['p','brick',rect(-1,-20,4.5,34)],['p','dark',rect(-1.5,-21.5,5.5,2)],
    ['p','wood',rect(6,12.5,15,1.5)],...brickPile(6.5,12.5,6.5,3),...brickPile(14,12.5,6.5,2),['f',-12,-5,7]],
   // A salt works: a conveyor heaps salt into a white mountain beside a works shed and an evaporation pond.
   farmstead:[['p','salt',heap(11,14,11,20)],['p','iron',[-8,4,6,-8,7,-6.5,-7,5.5]],['l','ink',[-3,1.6,-3,9]],['l','ink',[2,-2.6,2,9]],
    ['p','wall',rect(-21,2,11,12)],['p','roof',rect(-22,0,13,2.5)],['p','dark',rect(-18,8,4,6)],['p','brine',[-9,14,8,14,7,9,-8,9]],['f',-15.5,0,7]]
  }
 };
 /** A resource site in a 2D style ('sticker' for Default and Atlas HD, 'chalkboard', 'whiteboard'): a deposit kind
  *  (ore, wood = clay, grain = salt) or a building (mine, lumbercamp = brickworks, farmstead = salt works) in the given era. */
 function site(c,style,kind,x,y,color,scale=1,era='modern'){
  const ops=SITE_DEPOSITS[kind]||(SITE_BUILDINGS[era]||SITE_BUILDINGS.modern)[kind];if(!ops)return false;
  if(!SHAPE_FILLS[style])style='sticker';
  c.save();c.translate(x,y);c.scale(scale,scale);
  if(style==='sticker'){c.fillStyle='rgba(7,27,35,.28)';c.beginPath();c.ellipse(1,14,21,5,0,0,Math.PI*2);c.fill();}
  paintShapes(c,style,ops,color||'#95a5a6',era,false);c.restore();return true;
 }
 const SMALL_STRUCTURES=new Set(['factory','harbor','farm']);
 function eraShapes(id,kind,era){
  if(era!=='modern')return ERA_SHAPES[era]?.[kind]||null;
  // Modern: both packs' forts become pillboxes (the old chalk castle is the medieval fort); chalk gets city towers.
  return kind==='fort'||kind==='city'&&id==='chalkboard'?ERA_SHAPES.modern[kind]:null;
 }
 const SHAPE_FILLS={
  chalkboard:()=>({wall:'#2c4a41',stone:'#34524a',roof:'#41604f',wood:'#3b4f3c',dark:'#1a2e29',water:'#2d5551',field:'#3d5a40',fire:'#f5d88844',sand:'#4d5a45',grain:'#6b6850',smoke:'#f0edce30',med:'#2c4a41',rock:'#3a4f49',ore:'#c9b25a',clay:'#6e4f43',brick:'#7a463b',mud:'#6b5d48',salt:'#d6dfdb',brine:'#2f5653',leaf:'#33503a',log:'#6b604a',iron:'#2a3a38'}),
  whiteboard:era=>({wall:{ancient:'#efe6cf',medieval:'#ddd6c6',napoleonic:'#ece2cc'}[era]||'#e4e9e2',stone:{ancient:'#ddd2b6',medieval:'#aab3b5',napoleonic:'#c9c1b0'}[era]||'#aab9c3',roof:{ancient:'#d08e62',medieval:'#7d8b99',napoleonic:'#b8604f'}[era]||'#8ea3ad',wood:'#c9a77d',dark:'#34576a',water:'#92c2ca',field:'#b6c88e',fire:'#f2b14c',sand:'#dcc89a',grain:'#e3c46c',smoke:'#cfd8d8',med:'#f4dde2',rock:'#b7bcb8',ore:'#f2c94c',clay:'#e0a07c',brick:'#d8775a',mud:'#e2c39a',salt:'#ffffff',brine:'#cfe7ea',leaf:'#8fbf86',log:'#e2c08f',iron:'#7d8d96'}),
  sticker:era=>({wall:{ancient:'#e7dcc0',medieval:'#c9bfa9',napoleonic:'#e2d5ba'}[era]||'#d9d5c6',stone:{ancient:'#cfc09c',medieval:'#9d9a91',napoleonic:'#b9ae98'}[era]||'#a8b0a3',roof:{ancient:'#b8714a',medieval:'#5d6670',napoleonic:'#9c4c3c'}[era]||'#718a89',wood:'#9b7651',dark:'#2f3f45',water:'#4f8fa8',field:'#8fa86a',fire:'#f0a23c',sand:'#cdb488',grain:'#dbb85a',smoke:'#c6ccc9',med:'#f2e9dc',rock:'#9a968c',ore:'#f2c94c',clay:'#bf6f45',brick:'#ad4a2e',mud:'#cfa271',salt:'#f6f4ee',brine:'#a9cdd3',leaf:'#5e8c46',log:'#d9b07a',iron:'#5d6468'})
 };
 function paintShapes(c,style,ops,color,era,small){
  const fills=SHAPE_FILLS[style](era),lw=small?(style==='sticker'?.9:1.2):(style==='sticker'?1.2:1.8),chalk=style==='chalkboard';
  const ink=chalk?palette('chalkboard').ink:style==='whiteboard'?'#34576a':'#3b352c';
  const lineColor=k=>k==='team'?color:k==='med'?'#db739e':k==='water'?(chalk?'#99d7e3':'#479db7'):k==='grain'?(chalk?'#e6d58e':'#b48d33'):k==='muted'?(chalk?palette('chalkboard').muted:'#7c8f8f'):ink;
  const outline=k=>k==='fire'?(chalk?'#f5d888':'#b0661f'):k==='dark'&&chalk?palette('chalkboard').muted:k==='team'?color:ink;
  const trace=(g,pts)=>{g.moveTo(pts[0],pts[1]);for(let i=2;i<pts.length;i+=2)g.lineTo(pts[i],pts[i+1]);g.closePath();};
  const shape=(fill,path,w=lw)=>{c.save();c.beginPath();path(c);c.fillStyle=fill==='team'?color:fills[fill]||fill;if(chalk&&fill==='team')c.globalAlpha*=.35;c.fill();c.restore();
   if(fill==='smoke'&&!chalk)return;if(chalk)stroke(c,'chalkboard',path,outline(fill),w*(fill==='dark'?.7:1));else{c.save();c.lineJoin='round';c.lineCap='round';c.strokeStyle=outline(fill);c.lineWidth=w*(fill==='dark'?.7:1);c.beginPath();path(c);c.stroke();c.restore();}};
  const pen=(k,pts,w=lw)=>{const path=g=>{g.moveTo(pts[0],pts[1]);for(let i=2;i<pts.length;i+=2)g.lineTo(pts[i],pts[i+1]);};if(chalk)stroke(c,'chalkboard',path,lineColor(k),w);else{c.save();c.lineCap='round';c.lineJoin='round';c.strokeStyle=lineColor(k);c.lineWidth=w;c.beginPath();path(c);c.stroke();c.restore();}};
  for(const op of ops){const [t]=op;
   if(t==='p')shape(op[1],g=>trace(g,op[2]),op[3]);
   else if(t==='l')pen(op[1],op[2],op[3]);
   else if(t==='c')shape(op[1],g=>g.arc(op[2],op[3],op[4],0,Math.PI*2));
   else if(t==='e')shape(op[1],g=>g.ellipse(op[2],op[3],op[4],op[5],0,0,Math.PI*2));
   else if(t==='a')shape(op[1],g=>{g.arc(op[2],op[3],op[4],Math.PI,Math.PI*2);g.closePath();});
   else if(t==='f'){const [,x,y,h]=op;pen('ink',[x,y,x,y-h],lw*.9);shape('team',g=>trace(g,[x,y-h,x+12,y-h+3,x,y-h+7]),lw*.9);}
   else if(t==='b'){const [,x,y,h]=op;pen('ink',[x,y,x,y-h],lw*.9);pen('ink',[x-5,y-h+1,x+5,y-h+1],lw*.9);shape('team',g=>trace(g,[x-4,y-h+1,x+4,y-h+1,x+4,y-h+8,0+x,y-h+10,x-4,y-h+8]),lw*.8);}
  }
 }
 // The sticker style is used by packs without their own structure art (Default and Atlas HD hospitals).
 function eraStructure(c,style,kind,x,y,color,scale=1,era='modern'){
  const ops=style==='sticker'?era!=='modern'&&ERA_SHAPES[era]?.[kind]:eraShapes(style,kind,era);if(!ops)return false;
  c.save();c.translate(x,y);c.scale(scale,scale);
  if(style==='sticker'){c.fillStyle='rgba(7,27,35,.3)';c.beginPath();c.ellipse(2,SMALL_STRUCTURES.has(kind)?8:18,SMALL_STRUCTURES.has(kind)?10:24,SMALL_STRUCTURES.has(kind)?3:6,0,0,Math.PI*2);c.fill();}
  paintShapes(c,style,ops,color,era,SMALL_STRUCTURES.has(kind));c.restore();return true;
 }
 function structure(c,id,kind,x,y,color,scale=1,era='modern'){
  if(SITE_DEPOSITS[kind]||SITE_BUILDINGS.modern[kind]){site(c,id,kind,x,y,color,scale*.85,era);return;}
  if(eraStructure(c,id,kind,x,y,color,scale,era))return;
  if(id==='whiteboard'){markerStructure(c,kind,x,y,color,scale);return;}
  const p=palette(id);c.save();c.translate(x,y);c.scale(scale,scale);c.fillStyle=p.paper;
  if(kind==='hospital'){
   c.fillRect(-23,-11,46,30);line(c,id,[[-23,19],[-23,-8],[-9,-8],[-9,-22],[9,-22],[9,-8],[23,-8],[23,19],[-23,19]],p.ink,2);line(c,id,[[0,-16],[0,-2]],'#db739e',3);line(c,id,[[-7,-9],[7,-9]],'#db739e',3);
   for(const xx of [-17,13])line(c,id,[[xx,1],[xx+4,1],[xx+4,8],[xx,8],[xx,1]],p.muted,1.3);
  }else if(kind==='fort'){
   c.fillRect(-15,-12,30,27);line(c,id,[[-17,15],[-17,-12],[-11,-12],[-11,-18],[-4,-18],[-4,-12],[4,-12],[4,-18],[11,-18],[11,-12],[17,-12],[17,15],[-17,15]],p.ink,2);line(c,id,[[-5,15],[-5,4],[5,4],[5,15]],color,1.8);
  }else if(kind==='factory'){
   line(c,id,[[-8,6],[-8,-4],[-2,-7],[-2,-3],[4,-7],[4,6],[-8,6],[8,6],[8,-10],[5,-10],[5,-3]],color,1.5);
  }else if(kind==='harbor'){
   stroke(c,id,g=>{g.arc(0,-7,2,0,Math.PI*2);g.moveTo(0,-5);g.lineTo(0,8);g.moveTo(-8,0);g.quadraticCurveTo(-7,10,0,8);g.quadraticCurveTo(7,10,8,0);g.moveTo(-5,-2);g.lineTo(5,-2);},color,1.6);
  }else if(kind==='farm'){
   for(let n=0;n<3;n++)line(c,id,[[n*5-5,8],[n*5-5,-5],[n*5-9,-2],[n*5-5,1],[n*5-1,-3]],color,1.2);
  }else{
   c.fillRect(-17,-9,34,25);line(c,id,[[-19,-8],[0,-23],[19,-8],[-19,-8],[-16,-8],[-16,16],[16,16],[16,-8]],p.ink,1.8);line(c,id,[[-4,16],[-4,4],[4,4],[4,16]],p.ink,1.5);
   for(const xx of [-11,8])line(c,id,[[xx,-2],[xx+3,-2],[xx+3,3],[xx,3],[xx,-2]],p.muted,1.2);
  }
  if(kind==='fort'||kind==='city'){line(c,id,[[20,4],[20,-21],[32,-18],[20,-13]],color,2);}
  c.restore();
 }
 function bridge(c,id,b,alpha=1,era='modern'){if(era!=='modern'){eraBridge(c,id,b,alpha,era);return;}c.save();c.globalAlpha*=alpha;c.translate(b.x,b.y);c.rotate(b.angle||0);const w=b.w||65,h=b.h||20,p=palette(id);c.fillStyle=id==='whiteboard'?'#bdcfd2':p.paper;c.fillRect(-w/2,-h/2,w,h);for(const y of [-h/2,h/2])line(c,id,[[-w/2,y],[w/2,y]],p.ink,id==='whiteboard'?3:2);if(id==='whiteboard'){for(let x=-w/2;x<w/2;x+=14){line(c,id,[[x,-h/2],[Math.min(x+14,w/2),h/2]],'#668b9a',1.8);}}else for(let x=-w/2+3;x<w/2;x+=7)line(c,id,[[x,-h/2],[x,h/2]],p.muted,1);c.restore();}
 // Older bridges: logs on piles (ancient), coursed stone with cutwaters (medieval), planks over boats (Napoleonic).
 function eraBridge(c,id,b,alpha,era){
  c.save();c.globalAlpha*=alpha;c.translate(b.x,b.y);c.rotate(b.angle||0);const w=b.w||65,h=b.h||20,p=palette(id),wb=id==='whiteboard',ink=p.ink,muted=wb?'#668b9a':p.muted,lw=wb?2.4:1.8;
  const box=(fill,x,y,ww,hh)=>{c.fillStyle=fill;c.fillRect(x,y,ww,hh);line(c,id,[[x,y],[x+ww,y],[x+ww,y+hh],[x,y+hh],[x,y]],ink,lw);};
  const blob=(fill,path)=>{c.fillStyle=fill;c.beginPath();path(c);c.fill();stroke(c,id,path,ink,lw*.8);};
  if(era==='ancient'){
   for(let x=-w/2+5;x<w/2;x+=11)for(const y of [-h/2-2.5,h/2+2.5])blob(wb?'#7a5c40':p.paper,g=>g.arc(x,y,2.5,0,Math.PI*2));
   box(wb?'#c9a77d':p.paper,-w/2,-h/2,w,h);
   for(let x=-w/2+4.5,i=0;x<w/2-1;x+=4.5,i++){const j=((i*37)%5-2)*.35;line(c,id,[[x+j,-h/2],[x-j,h/2]],muted,1.1);}
  }else if(era==='medieval'){
   for(const x of [-w/4,w/4])for(const s of [-1,1])blob(wb?'#aab3b5':p.paper,g=>{g.moveTo(x-5,s*h/2);g.lineTo(x,s*(h/2+6));g.lineTo(x+5,s*h/2);g.closePath();});
   box(wb?'#c4c9c6':p.paper,-w/2,-h/2,w,h);
   for(const y of [-h/2+2.5,h/2-2.5])line(c,id,[[-w/2,y],[w/2,y]],ink,wb?3:2.2);
   line(c,id,[[-w/2,0],[w/2,0]],muted,1);for(const [row,y]of [[0,-h*.18],[1,h*.18]])for(let x=-w/2+(row?5:9.5);x<w/2;x+=9)line(c,id,[[x,y-h*.13],[x,y+h*.13]],muted,1);
  }else{
   for(let x=-w/2+6;x<w/2;x+=12)blob(wb?'#8fa9b0':p.paper,g=>g.ellipse(x,0,4,h/2+4.5,0,0,Math.PI*2));
   box(wb?'#d8bf94':p.paper,-w/2,-h*.32,w,h*.64);
   for(let x=-w/2+3.5;x<w/2;x+=3.5)line(c,id,[[x,-h*.32],[x,h*.32]],muted,.9);
  }
  c.restore();
 }
 function arrow(c,id,points,width=2,head=10,color){
  if(!points||points.length<2)return;const p=palette(id),col=color||(id==='chalkboard'?'#f5d888':'#c9534c');
  c.save();c.setLineDash([]);stroke(c,id,g=>{g.moveTo(points[0].x,points[0].y);for(const pt of points.slice(1))g.lineTo(pt.x,pt.y);},col,width*(id==='chalkboard'?1.18:1.1));
  const end=points[points.length-1];let prev=points[points.length-2];for(let i=points.length-2;i>=0;i--)if(Math.hypot(points[i].x-end.x,points[i].y-end.y)>head){prev=points[i];break;}
  const a=Math.atan2(end.y-prev.y,end.x-prev.x);if(id==='whiteboard'){c.fillStyle=col;c.beginPath();c.moveTo(end.x,end.y);c.lineTo(end.x-head*1.25*Math.cos(a-.52),end.y-head*1.25*Math.sin(a-.52));c.lineTo(end.x-head*1.25*Math.cos(a+.52),end.y-head*1.25*Math.sin(a+.52));c.closePath();c.fill();}else line(c,id,[[end.x-head*Math.cos(a-.48),end.y-head*Math.sin(a-.48)],[end.x,end.y],[end.x-head*Math.cos(a+.48),end.y-head*Math.sin(a+.48)]],col,width*1.1);c.restore();
 }
 function frontline(id,spacing,paint){const p=palette(id);if(id==='whiteboard'){paint(8,[],0,'#45558c20');paint(4.2,[],0,'#3e508a');paint(1.2,[],.8,'#869ac070');}else{paint(5,[],0,id==='chalkboard'?chalkInk(p.ink):p.ink);if(id==='chalkboard')paint(1.2,[3.4,2.3],.8,'#fffbe78a');}}
 function markerTerrain(c,type,x,y,r,seed,era){
  const ink={forest:'#417152',mountain:'#79736e',hill:'#a28c62',water:'#479db7',deep_water:'#479db7',grass:'#789463',swamp:'#529488',sand:'#ba9a62',urban:'#778483'}[type]||'#789463';c.save();c.translate(x,y);c.lineCap='round';c.lineJoin='round';c.strokeStyle=ink;c.lineWidth=r*.11;
  if(type==='forest'){
   c.fillStyle='#668b5b80';c.beginPath();c.moveTo(-r*.8,r*.3);c.bezierCurveTo(-r*1.1,-r*.4,-r*.4,-r*.6,-r*.12,-r*.5);c.bezierCurveTo(r*.13,-r*.95,r*.67,-r*.6,r*.54,-r*.26);c.bezierCurveTo(r*1.13,-r*.19,r*.85,r*.51,r*.45,r*.51);c.bezierCurveTo(r*.16,r*.9,-r*.37,r*.63,-r*.8,r*.3);c.fill();c.stroke();c.beginPath();c.moveTo(-r*.05,r*.2);c.lineTo(r*.05,r*.8);c.stroke();
  }else if(type==='mountain'){
   c.fillStyle='#a9a39c66';c.beginPath();c.moveTo(-r*.8,r*.6);c.lineTo(r*.04,-r*.76);c.lineTo(r*.83,r*.6);c.closePath();c.fill();c.stroke();c.beginPath();c.moveTo(r*.04,-r*.76);c.lineTo(r*.15,r*.55);for(let i=0;i<3;i++){c.moveTo(r*(.2+i*.16),r*(.04+i*.21));c.lineTo(r*(.06+i*.02),r*(.23+i*.13));}c.stroke();
  }else if(type==='hill'){
   for(let i=0;i<3;i++){c.beginPath();c.ellipse(0,r*.14,r*(.85-i*.22),r*(.5-i*.15),-.27,Math.PI*.05,Math.PI*1.9);c.stroke();}
  }else if(type.includes('water')){
   c.globalAlpha*=.53;c.beginPath();c.moveTo(-r*.9,0);c.bezierCurveTo(-r*.46,-r*.3,-r*.17,r*.3,r*.2,0);c.bezierCurveTo(r*.6,-r*.3,r*.7,r*.2,r,0);c.stroke();
  }else if(type==='swamp'){
   for(let i=-1;i<=1;i++){c.beginPath();c.moveTo(i*r*.48,r*.5);c.lineTo(i*r*.48,-r*.22);c.stroke();c.fillStyle=ink;c.fillRect(i*r*.48-r*.075,-r*.48,r*.15,r*.3);}c.beginPath();c.ellipse(0,r*.6,r*.85,r*.13,0,0,Math.PI*2);c.stroke();
  }else if(type==='urban'&&era==='ancient'){
   c.fillStyle='#e6dcc470';c.beginPath();c.moveTo(-r*.66,-r*.12);c.lineTo(0,-r*.58);c.lineTo(r*.66,-r*.12);c.closePath();c.fill();c.stroke();c.fillRect(-r*.6,-r*.08,r*1.2,r*.5);c.beginPath();for(const dx of [-.36,0,.36]){c.moveTo(dx*r,-r*.06);c.lineTo(dx*r,r*.42);}c.stroke();
  }else if(type==='urban'&&era==='medieval'){
   c.fillStyle='#a9b0b270';c.fillRect(-r*.56,-r*.36,r*.5,r*.82);c.strokeRect(-r*.56,-r*.36,r*.5,r*.82);c.beginPath();c.moveTo(-r*.56,-r*.36);c.lineTo(-r*.56,-r*.5);c.moveTo(-r*.31,-r*.36);c.lineTo(-r*.31,-r*.5);c.moveTo(-r*.06,-r*.36);c.lineTo(-r*.06,-r*.5);c.stroke();
   c.beginPath();c.moveTo(r*.06,r*.46);c.lineTo(r*.06,0);c.lineTo(r*.34,-r*.3);c.lineTo(r*.62,0);c.lineTo(r*.62,r*.46);c.closePath();c.fill();c.stroke();
  }else if(type==='urban'&&era==='napoleonic'){
   c.fillStyle='#c98f7870';for(const dx of [-.38,.32]){c.beginPath();c.moveTo((dx-.26)*r,r*.42);c.lineTo((dx-.26)*r,-r*.04);c.lineTo(dx*r,-r*.34);c.lineTo((dx+.26)*r,-r*.04);c.lineTo((dx+.26)*r,r*.42);c.closePath();c.fill();c.stroke();}
  }else if(type==='urban'){
   c.fillStyle='#839b9470';c.fillRect(-r*.7,-r*.48,r*.58,r*.52);c.fillRect(r*.15,-r*.3,r*.62,r*.7);c.strokeRect(-r*.7,-r*.48,r*.58,r*.52);c.strokeRect(r*.15,-r*.3,r*.62,r*.7);
  }else if(type==='grass'){
   c.globalAlpha*=.45;c.beginPath();c.moveTo(-r*.46,r*.16);c.lineTo(-r*.17,-r*.12);c.moveTo(r*.05,r*.22);c.lineTo(r*.4,-r*.17);c.stroke();
  }else{c.globalAlpha*=.55;for(let i=0;i<3;i++){c.beginPath();c.ellipse((i-1)*r*.48,(hash(seed,i)-.5)*r*.6,r*.16,r*.07,-.3,0,Math.PI*2);c.stroke();}}c.restore();
 }
 function markerUnit(c,u,r,color,era){
  const early=era!=='modern',old=era==='ancient'||era==='medieval',naval=['ship','transport','supply'].includes(u.type)||u.type==='convoy'&&u.convoySeaRoute;
  c.save();c.scale(r,r);c.lineCap='round';c.lineJoin='round';c.fillStyle='#fcfcf5ee';c.strokeStyle=color;c.lineWidth=.12;c.beginPath();c.ellipse(0,0,1.13,.96,-.08,0,Math.PI*2);c.fill();c.stroke();c.strokeStyle='#294654';
  const poly=(pts,fill)=>{c.beginPath();pts.forEach((p,i)=>i?c.lineTo(...p):c.moveTo(...p));c.closePath();if(fill){c.fillStyle=fill;c.fill();}c.stroke();};
  if(naval){
   c.save();c.rotate(-.35);poly([[-.5,.67],[-.52,-.36],[0,-.83],[.52,-.36],[.5,.67]],'#78a4ad');c.lineWidth=.07;poly([[-.28,.42],[-.28,-.35],[.28,-.35],[.28,.42]],'#e7eddf');
   if(era==='ancient'){
    // Oared galley: a bronze ram, one square sail across the beam and oars along both sides.
    c.lineWidth=.06;c.beginPath();for(const y of [-.32,-.08,.16,.4]){c.moveTo(-.48,y);c.lineTo(-.86,y+.14);c.moveTo(.48,y);c.lineTo(.86,y+.14);}c.stroke();
    c.lineWidth=.07;poly([[-.09,-.8],[0,-1.02],[.09,-.8]],'#b08d57');poly([[-.52,-.22],[.52,-.22],[.46,.04],[-.46,.04]],'#eee1b0');
   }else if(era==='medieval'){
    // Cog: castles fore and aft and one bellied square sail with a cross.
    c.lineWidth=.07;poly([[-.34,-.38],[.34,-.38],[.24,-.64],[-.24,-.64]],'#a5825f');poly([[-.44,.36],[.44,.36],[.44,.62],[-.44,.62]],'#a5825f');
    poly([[-.58,-.18],[.58,-.18],[.5,.12],[-.5,.12]],'#eee1b0');c.strokeStyle=color;c.lineWidth=.09;c.beginPath();c.moveTo(0,-.15);c.lineTo(0,.09);c.moveTo(-.2,-.03);c.lineTo(.2,-.03);c.stroke();c.strokeStyle='#294654';
   }else if(era==='napoleonic'){
    // Ship of the line: three masts of square sails and gun ports along both sides.
    c.lineWidth=.06;for(const y of [-.46,-.04,.36])poly([[-.54,y-.09],[.54,y-.09],[.47,y+.08],[-.47,y+.08]],'#f4ecd2');
    if(u.type==='ship'){c.fillStyle='#294654';for(const y of [-.3,-.14,.02,.18,.5]){c.fillRect(-.52,y,.08,.07);c.fillRect(.44,y,.08,.07);}}
   }
   if(early&&u.type!=='ship'&&u.type!=='supply'){c.fillStyle=color;c.fillRect(-.25,.14,.21,.14);c.fillRect(.04,.14,.21,.14);}
   if(!early&&u.type==='ship'){c.fillStyle='#3e5b69';for(const y of [-.25,.28]){c.beginPath();c.arc(0,y,.14,0,Math.PI*2);c.fill();c.beginPath();c.moveTo(0,y);c.lineTo(0,y-.33);c.stroke();}}
   else if(!early){c.fillStyle=color;for(let i=0;i<3;i++)c.fillRect(-.21,-.36+i*.24,.42,.14);}
   if(u.type==='supply'){c.fillStyle='#e6f5ed';c.fillRect(-.25,-.11,.5,.5);c.strokeStyle='#268c89';c.lineWidth=.15;c.beginPath();c.moveTo(0,-.03);c.lineTo(0,.32);c.moveTo(-.17,.14);c.lineTo(.17,.14);c.stroke();}c.restore();
  }else if((u.type==='heavy'||u.type==='motorized')&&early){
   if(u.type==='heavy'&&era==='ancient'){poly([[-.62,-.2],[.03,-.2],[.03,.5],[-.62,.5]],'#bd956c');c.fillStyle='#354e59';c.fillRect(-.77,-.19,.13,.64);c.fillRect(.05,-.19,.13,.64);poly([[.24,.18],[.3,-.5],[.75,-.65],[.88,-.37],[.61,-.2],[.58,.36]],color);}
   else if(u.type==='heavy'&&era==='napoleonic'){
    // Field gun from above: a long barrel on a wheeled carriage and its trail.
    c.save();c.rotate(.32);c.fillStyle='#294654';c.fillRect(-.58,-.1,.17,.52);c.fillRect(.41,-.1,.17,.52);poly([[-.37,-.04],[.37,-.04],[.37,.36],[-.37,.36]],'#b48a62');poly([[-.07,.36],[.07,.36],[.05,.93],[-.05,.93]],'#8a6a4c');poly([[-.14,-.9],[.14,-.9],[.19,.22],[-.19,.22]],'#596d73');c.fillStyle=color;c.fillRect(-.17,-.14,.34,.13);c.restore();
   }else{
    // Horse and rider: ancient crest and round shield, medieval helm and lance (knights in a caparison), Napoleonic shako and sabre.
    const knight=era==='medieval'&&u.type==='heavy';
    poly([[-.76,.33],[-.61,-.28],[-.17,-.15],[.14,-.67],[.62,-.75],[.85,-.41],[.46,-.25],[.37,.37]],knight?'#8a7766':'#9f7d5d');
    if(knight)poly([[-.74,.38],[-.62,-.2],[-.12,-.1],[.24,-.12],[.42,.4],[.2,.3],[0,.42],[-.24,.3],[-.48,.42]],color);
    c.fillStyle=era==='medieval'?'#9aafb0':color;c.beginPath();c.ellipse(-.15,-.1,.29,.32,-.2,0,Math.PI*2);c.fill();if(era==='medieval')c.stroke();
    c.fillStyle=era==='medieval'?'#9aafb0':'#f2ddad';c.beginPath();c.arc(-.07,-.49,.16,0,Math.PI*2);c.fill();if(era==='medieval')c.stroke();
    if(era==='ancient'){poly([[-.22,-.6],[-.06,-.86],[.12,-.6]],color);c.fillStyle='#c99a4e';c.beginPath();c.arc(-.44,-.1,.2,0,Math.PI*2);c.fill();c.stroke();}
    else if(era==='medieval'){c.lineWidth=knight?.1:.07;c.beginPath();c.moveTo(-.02,-.22);c.lineTo(.62,-.98);c.stroke();poly([[.62,-.98],[.86,-.9],[.56,-.82]],color);c.lineWidth=.12;}
    else{poly([[-.21,-.58],[-.19,-.9],[.07,-.9],[.09,-.58]],'#344e62');c.lineWidth=.07;c.beginPath();c.moveTo(.1,-.24);c.quadraticCurveTo(.4,-.5,.46,-.82);c.stroke();c.lineWidth=.12;}
    c.beginPath();c.moveTo(-.52,.31);c.lineTo(-.65,.66);c.moveTo(.23,.3);c.lineTo(.36,.66);c.stroke();
   }
  }else if(u.type==='heavy'){
   c.save();c.rotate(.32);c.fillStyle='#294654';c.fillRect(-.69,-.67,.27,1.36);c.fillRect(.42,-.67,.27,1.36);poly([[-.43,-.58],[.43,-.58],[.43,.58],[-.43,.58]],'#96ae82');c.fillStyle='#d2d8aa';c.beginPath();c.ellipse(0,-.08,.32,.39,0,0,Math.PI*2);c.fill();c.stroke();c.lineWidth=.17;c.beginPath();c.moveTo(0,-.16);c.lineTo(0,-.94);c.stroke();c.restore();
  }else if(u.type==='convoy'&&era==='ancient'){
   // Ox cart: grain sacks on a two-wheeled cart behind a yoked ox.
   c.fillStyle='#345362';c.fillRect(-.74,-.34,.15,.64);c.fillRect(.17,-.34,.15,.64);poly([[-.56,-.52],[.15,-.52],[.15,.3],[-.56,.3]],'#c9a77d');c.fillStyle='#ead9ad';for(const [x,y]of [[-.37,-.3],[-.05,-.3],[-.21,.04]]){c.beginPath();c.ellipse(x,y,.14,.13,0,0,Math.PI*2);c.fill();c.stroke();}
   poly([[.35,.47],[.32,-.04],[.6,-.24],[.9,-.18],[.86,.06],[.62,.14],[.62,.55]],'#8d7b66');c.beginPath();c.moveTo(.7,-.22);c.lineTo(.62,-.44);c.moveTo(.84,-.2);c.lineTo(.98,-.4);c.moveTo(.1,.13);c.lineTo(.38,.4);c.stroke();
  }else if(u.type==='convoy'&&era==='napoleonic'){
   // Supply wagon: a long white tilt drawn by a pair of horses.
   c.fillStyle='#345362';c.fillRect(-.74,-.7,.15,.92);c.fillRect(.18,-.7,.15,.92);poly([[-.56,-.78],[.16,-.78],[.16,.28],[-.56,.28]],'#f1ece0');c.strokeStyle=color;c.lineWidth=.1;c.beginPath();c.moveTo(-.56,-.25);c.lineTo(.16,-.25);c.stroke();c.strokeStyle='#294654';c.lineWidth=.12;
   for(const dx of [.16,0])poly([[.34+dx,.47],[.3+dx,-.06],[.59+dx,-.32],[.88+dx,-.24],[.82+dx,.01],[.59+dx,.12],[.6+dx,.57]],dx?'#ac8e6e':'#93765a');
  }else if(u.type==='convoy'&&early){
   c.fillStyle='#345362';c.fillRect(-.68,-.62,.15,.81);c.fillRect(.16,-.62,.15,.81);poly([[-.5,-.68],[.13,-.68],[.13,.23],[-.5,.23]],'#dbcba3');c.beginPath();c.moveTo(-.49,-.53);c.quadraticCurveTo(-.18,-.82,.12,-.53);c.moveTo(-.49,.09);c.quadraticCurveTo(-.18,.34,.12,.09);c.stroke();poly([[.35,.47],[.3,-.06],[.59,-.32],[.88,-.24],[.82,.01],[.59,.12],[.6,.57]],'#ac8e6e');c.beginPath();c.moveTo(.1,.13);c.lineTo(.38,.4);c.stroke();
  }else if(u.type==='motorized'||u.type==='convoy'){
   c.save();c.rotate(-.22);c.fillStyle='#294654';for(const y of [-.45,.4]){c.fillRect(-.6,y,.2,.25);c.fillRect(.4,y,.2,.25);}poly([[-.42,-.7],[.42,-.7],[.42,.67],[-.42,.67]],u.type==='convoy'?'#d7b071':'#93afbb');c.fillStyle='#3d6676';c.fillRect(-.32,-.55,.64,.25);c.fillStyle='#eddfb8';c.fillRect(-.3,-.03,.6,.57);if(early){c.beginPath();c.moveTo(-.31,.1);c.lineTo(.31,.1);c.moveTo(-.31,.34);c.lineTo(.31,.34);c.stroke();}c.restore();
  }else{
   // Filled helmet-and-shoulders illustration instead of the chalk stick soldier.
   poly([[-.76,.68],[-.61,.22],[-.24,.08],[.24,.08],[.61,.22],[.76,.68]],color);
   c.fillStyle='#eee0b7';c.beginPath();c.ellipse(0,-.16,.29,.37,0,0,Math.PI*2);c.fill();c.stroke();
   c.fillStyle=old?'#9aafb0':'#698c7a';c.beginPath();c.ellipse(0,-.43,.47,.3,0,Math.PI,Math.PI*2);c.lineTo(.45,-.37);c.lineTo(-.45,-.37);c.closePath();c.fill();c.stroke();
   if(era==='napoleonic'){poly([[-.29,-.4],[-.27,-.82],[.25,-.82],[.29,-.4]],'#344e62');}else if(era==='ancient'){poly([[-.34,-.64],[-.12,-.95],[.2,-.93],[.36,-.64]],color);}else if(era==='medieval'){c.beginPath();c.moveTo(0,-.62);c.lineTo(0,.03);c.stroke();}
   if(u.type==='mountaineer'){poly([[.3,.65],[.64,.03],[.98,.65]],'#e7eee7');}else if(u.type==='marine'){c.strokeStyle='#eaf5f0';c.lineWidth=.08;c.beginPath();c.moveTo(0,.28);c.lineTo(0,.65);c.moveTo(-.24,.4);c.quadraticCurveTo(0,.86,.24,.4);c.stroke();}
  }
  if(u.isGeneral){c.fillStyle='#d5b152';c.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,rr=i%2?.13:.26;i?c.lineTo(Math.cos(a)*rr,Math.sin(a)*rr-.94):c.moveTo(Math.cos(a)*rr,Math.sin(a)*rr-.94);}c.closePath();c.fill();}c.restore();
 }
 function markerStructure(c,kind,x,y,color,s=1){
  c.save();c.translate(x,y);c.scale(s,s);c.lineJoin='round';c.lineCap='round';c.lineWidth=2;c.strokeStyle='#34576a';
  if(kind==='city'){
   c.fillStyle='#aac1b3';for(const [xx,yy,w,h]of [[-19,-15,16,15],[4,-10,16,24],[-17,5,13,14]]){c.fillRect(xx,yy,w,h);c.strokeRect(xx,yy,w,h);c.beginPath();c.moveTo(xx,yy);c.lineTo(xx+w/2,yy+h/2);c.lineTo(xx+w,yy);c.stroke();}c.strokeStyle=color;c.lineWidth=3;c.beginPath();c.moveTo(-24,-22);c.lineTo(24,-22);c.stroke();
  }else if(kind==='fort'){
   c.fillStyle='#aab9c3';c.beginPath();c.moveTo(0,-23);c.lineTo(23,0);c.lineTo(0,23);c.lineTo(-23,0);c.closePath();c.fill();c.stroke();c.fillStyle=color;for(const [xx,yy]of [[0,-20],[20,0],[0,20],[-20,0]]){c.beginPath();c.arc(xx,yy,5,0,Math.PI*2);c.fill();c.stroke();}
  }else if(kind==='hospital'){
   c.fillStyle='#f4dde2';c.fillRect(-25,-8,50,19);c.fillRect(-9,-23,18,49);c.strokeRect(-25,-8,50,19);c.strokeRect(-9,-23,18,49);c.strokeStyle='#d66f95';c.lineWidth=5;c.beginPath();c.moveTo(0,-9);c.lineTo(0,11);c.moveTo(-10,1);c.lineTo(10,1);c.stroke();
  }else{c.fillStyle=kind==='farm'?'#b6c88e':kind==='harbor'?'#92c2ca':'#b2bec5';c.fillRect(-8,-7,16,14);c.strokeRect(-8,-7,16,14);c.strokeStyle=color;c.beginPath();if(kind==='farm'){for(let xx=-5;xx<=5;xx+=5){c.moveTo(xx,-5);c.lineTo(xx,5);}}else if(kind==='harbor'){c.moveTo(-10,10);c.lineTo(10,10);c.moveTo(0,0);c.lineTo(0,13);}else{c.moveTo(-3,-7);c.lineTo(-3,-14);c.lineTo(2,-14);c.lineTo(2,-7);}c.stroke();}c.restore();
 }
 const screenshots=new Map();
 function preview(c,id,era='modern'){
  const key=id+'-'+era;c.width=1280;c.height=720;c.dataset.previewKey=key;delete c.dataset.previewReady;delete c.dataset.previewError;
  const g=c.getContext('2d'),p=palette(id);g.fillStyle=p.surface;g.fillRect(0,0,c.width,c.height);
  if(!screenshots.has(key)){
   const img=new Image();img.src='skins/map-packs/'+key+'.webp';screenshots.set(key,img.decode().then(()=>img).catch(e=>{screenshots.delete(key);throw e;}));
  }
  return screenshots.get(key).then(img=>{if(c.dataset.previewKey!==key)return;g.drawImage(img,0,0,c.width,c.height);c.dataset.previewReady=key;}).catch(()=>{if(c.dataset.previewKey!==key)return;g.fillStyle=p.ink;g.font='22px Georgia';g.textAlign='center';g.fillText('Screenshot unavailable',c.width/2,c.height/2);c.dataset.previewError=key;});
 }
 function roster(c,id,era,names,art){
  const g=c.getContext('2d');c.width=1000;c.height=340;const p=palette(id),board=id==='chalkboard'||id==='whiteboard';g.fillStyle=id==='default'?'#c3cfad':id==='diorama3d'?'#a7bd7a':p.surface;g.fillRect(0,0,1000,340);
  types.forEach((type,i)=>{const x=56+i*111;g.save();g.translate(x,70);if(board)unit(g,id,{type},31,p.blue,era);else art.unit(g,id,{type,owner:1,x:0,y:0},31,p.blue,era);g.restore();g.font='14px Georgia';g.textAlign='center';g.fillStyle=p.ink;const label=names?.[type]||labels[type],words=label.split(' ');if(label.length>14&&words.length>1){g.fillText(words.slice(0,-1).join(' '),x,131,104);g.fillText(words.at(-1),x,150,104);}else g.fillText(label,x,139,104);});
  const structureNames={farm:'Granary',mine:'Mine',lumbercamp:'Lumber camp',farmstead:'Farm'};
  for(const [i,kind]of ['city','fort','hospital','factory','harbor','farm','bridge','mine','lumbercamp','farmstead'].entries()){const x=55+i*99;g.save();if(kind==='bridge'){if(board)bridge(g,id,{x,y:230,w:62,h:20},1,era);else art.bridge(g,id,x,230,era);}else if(board)structure(g,id,kind,x,230,p.blue,1,era);else art.structure(g,id,kind,x,230,p.blue,1,era);g.restore();g.fillStyle=p.ink;g.font='14px Georgia';g.textAlign='center';g.fillText(structureNames[kind]||kind[0].toUpperCase()+kind.slice(1),x,278);}
  g.font='16px Georgia';g.textAlign='center';g.fillStyle=p.muted;g.fillText('Every unit & structure class · every era · both armies',500,318);
 }
 let modal=null,returnFocus=null,busy=false;
 function close(){if(busy||!modal)return;modal.close();modal.remove();modal=null;returnFocus?.focus();}
 // Keep battlefield shortcuts from consuming Escape or moving the camera while browsing.
 window.addEventListener('keydown',e=>{if(!modal?.open)return;e.stopImmediatePropagation();if(e.key==='Escape'){e.preventDefault();close();}},true);
 function open(id,api){
  if(!packs[id]||busy)return;close();returnFocus=document.activeElement;const p=palette(id);
  modal=document.createElement('dialog');modal.className='board-pack-dialog';modal.setAttribute('aria-labelledby','boardPackTitle');
  const description={diorama3d:'A sculpted 3D map: sunlit hills, snowy peaks, forests of 3D trees and era towns, with every unit, ship and building as a 3D miniature.',default:'Classic illustrated terrain with your selected army styles.',atlas_hd:'Detailed aerial terrain with realistic unit formations included.',chalkboard:'Dusty chalk schematics, sketched soldiers and line drawings on green slate.',whiteboard:'Bold marker illustrations, filled helmet badges, vehicles viewed from above and dry-erase terrain.'}[id];
  modal.innerHTML=`<div class="board-pack-head"><div><span class="board-pack-eyebrow">BATTLEFIELD PACK</span><h2 id="boardPackTitle">${p.name}</h2></div><button type="button" class="board-pack-close" aria-label="Close preview">×</button></div><p class="board-pack-intro">${description} Terrain, units, structures, front lines and orders. All eras, both armies.</p><canvas class="board-pack-scene" aria-label="${p.name} battlefield preview"></canvas><div class="board-pack-detail"><span>Terrain & coastlines</span><span>Units & structures</span><span>Front lines & orders</span></div><div class="board-pack-era"><label for="boardPackEra">Preview era</label><select id="boardPackEra"><option value="ancient">Ancient</option><option value="medieval">Medieval</option><option value="napoleonic">Napoleonic</option><option value="modern">Modern</option></select></div><canvas class="board-pack-roster" aria-label="All unit and structure classes in selected era"></canvas><div class="board-pack-footer"><p class="board-pack-status" aria-live="polite"></p><button type="button" class="board-pack-equip"></button></div>`;
  document.body.append(modal);const scene=modal.querySelector('.board-pack-scene'),army=modal.querySelector('.board-pack-roster'),era=modal.querySelector('select'),button=modal.querySelector('.board-pack-equip'),status=modal.querySelector('.board-pack-status');era.value=api.era();const wrap=document.createElement('div');wrap.className='board-pack-roster-wrap';army.before(wrap);wrap.append(army);
  const caption=document.createElement('p');caption.className='board-pack-caption';caption.textContent='Actual in-game screenshot';scene.after(caption);scene.setAttribute('aria-label',p.name+' in-game screenshot');
  const draw=()=>{preview(scene,id,era.value);roster(army,id,era.value,api.names(era.value),api.art);};
  const sync=message=>{const owned=api.owned(id),on=api.equipped()===id;button.textContent=on?'Equipped':owned?'Equip pack':'Unlock & equip · '+api.price(id).toLocaleString()+' gold';button.disabled=on||busy;status.textContent=message||(owned?'Owned forever. Switch packs whenever you like.':api.price(id).toLocaleString()+' gold · one purchase, all eras. Your balance: '+api.gold().toLocaleString()+' gold.');};
  era.addEventListener('change',draw);modal.querySelector('.board-pack-close').onclick=close;modal.addEventListener('cancel',e=>{e.preventDefault();close();});modal.addEventListener('click',e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}});
  button.onclick=async()=>{if(busy)return;busy=true;button.disabled=true;button.textContent='Equipping…';let message;try{const ok=await api.equip(id);message=ok?'Pack equipped. Both armies now use '+p.name+' artwork.':api.gold()<api.price(id)?'Not enough gold. This pack costs '+api.price(id).toLocaleString()+' gold; your balance is '+api.gold().toLocaleString()+'.':'Could not complete the purchase. Please try again.';}catch(e){message='Could not equip this pack. Please try again.';}finally{busy=false;sync(message);}};
  modal.showModal();draw();sync();
 }
 function thumbnail(c,id){return preview(c,id,'modern');}
 root.WodBoardArt=Object.freeze({packs,palette,terrain,unit,structure,eraStructure,site,bridge,arrow,frontline,preview,roster,open,thumbnail});
})(globalThis);
