// Diorama 3D battlefield pack (Shop > Map skins). Every unit, structure, tree, peak and town building here is a real
// low-poly 3D model built in code: flat-shaded faces lit by one north-west sun, cast shadows, depth-sorted and
// projected through a fixed 52-degree camera. The ground plane keeps the game's top-down map coordinates, so clicks,
// coastlines and supply corners stay exactly where the other packs draw them; height rises up the screen.
// Terrain is a lit heightfield with cast shadows, raised coast cliffs and era towns. Models are cached as sprites.
(function(root){
 'use strict';
 const EL=52*Math.PI/180,SE=Math.sin(EL),CE=Math.cos(EL);
 const LV=(()=>{const v=[-.55,-.75,1.1],l=Math.hypot(v[0],v[1],v[2]);return v.map(x=>x/l);})();
 const SHX=-LV[0]/LV[2],SHY=-LV[1]/LV[2],AMB=.56,DIF=.58;
 const PAL={water:'#3d86a6',deep_water:'#2c6b8f',sand:'#dcc58c',grass:'#86a653',forest:'#5f8540',swamp:'#62806a',hill:'#97a25c',mountain:'#958f82',urban:'#bcb39a',bridge:'#8d7d62',snow:'#e8ecef'};
 const HGT={water:-1,deep_water:-2.2,bridge:.05,sand:.12,grass:.32,swamp:.16,forest:.42,urban:.3,hill:.95,mountain:1.7,snow:1.7};
 const RUF={water:.18,deep_water:.18,bridge:.03,sand:.06,grass:.12,swamp:.04,forest:.16,urban:.03,hill:.45,mountain:.7,snow:.7};
 const K={skin:'#e0b48e',bronze:'#c99a4a',steel:'#aab3b8',iron:'#5d6468',wood:'#8b6440',dwood:'#5b4029',canvas:'#ece3c8',black:'#2b2b29',olive:'#6e7651',olive2:'#596142',white:'#eeeae0',horse:'#7b5334',horse2:'#4b3323',grey:'#8c8f8c',rope:'#cbb98f',gold:'#d9b24a',navy:'#2f3f5c',stone:'#b3ab98',slate:'#5f6670',terra:'#c06a40',thatch:'#bf9f5c'};

 // ---- colour ----
 const colours=new Map();let probe=null;
 function rgb(c){
  if(Array.isArray(c))return c;let v=colours.get(c);if(v)return v;const s=String(c||'#888').trim();let m=/^#([0-9a-f]{3,8})$/i.exec(s);
  if(m){let h=m[1];if(h.length<6)h=h.split('').map(x=>x+x).join('');v=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16));}
  else if((m=/^rgba?\(([^)]+)\)/i.exec(s)))v=m[1].split(/[\s,\/]+/).filter(Boolean).slice(0,3).map(Number);
  else if(typeof document!=='undefined'){probe??=document.createElement('canvas').getContext('2d');probe.fillStyle='#888888';probe.fillStyle=s;const n=probe.fillStyle;v=n===s?[136,136,136]:rgb(n);}
  else v=[136,136,136];
  colours.set(c,v);return v;
 }
 const mix=(a,b,t)=>{a=rgb(a);b=rgb(b);return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];};
 const css=(c,k=1,a)=>{const r=Math.max(0,Math.min(255,Math.round(c[0]*k))),g=Math.max(0,Math.min(255,Math.round(c[1]*k))),b=Math.max(0,Math.min(255,Math.round(c[2]*k)));return a==null||a>=1?'rgb('+r+','+g+','+b+')':'rgba('+r+','+g+','+b+','+a+')';};

 // ---- deterministic noise ----
 function h01(i,j,k=0){let h=(Math.imul(i|0,374761393)+Math.imul(j|0,668265263)+Math.imul(k|0,2246822519))|0;h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;}
 function vnoise(x,y){const i=Math.floor(x),j=Math.floor(y);let u=x-i,v=y-j;u=u*u*(3-2*u);v=v*v*(3-2*v);const a=h01(i,j),b=h01(i+1,j),c=h01(i,j+1),d=h01(i+1,j+1);return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;}

 // ---- mesh building ----
 // A model is a list of parts. Each part is a small convex solid (or a two-sided sheet); parts are depth-sorted by
 // their centre, and the visible faces of one convex part never overlap, so no per-face sorting is needed.
 function Model(){this.parts=[];}
 Model.prototype.add=function(faces,o={}){
  faces=faces.filter(f=>f.p.length>2);if(!faces.length)return this;
  let sx=0,sy=0,sz=0,n=0;for(const f of faces)for(const p of f.p){sx+=p[0];sy+=p[1];sz+=p[2];n++;}
  const c=[sx/n,sy/n,sz/n],two=!!o.two||faces.length===1;
  for(const f of faces){
   const P=f.p;let nx=0,ny=0,nz=0,fx=0,fy=0,fz=0;
   for(let i=0;i<P.length;i++){const a=P[i],b=P[(i+1)%P.length];nx+=(a[1]-b[1])*(a[2]+b[2]);ny+=(a[2]-b[2])*(a[0]+b[0]);nz+=(a[0]-b[0])*(a[1]+b[1]);fx+=a[0];fy+=a[1];fz+=a[2];}
   const l=Math.hypot(nx,ny,nz)||1;nx/=l;ny/=l;nz/=l;fx/=P.length;fy/=P.length;fz/=P.length;
   if(!two&&nx*(fx-c[0])+ny*(fy-c[1])+nz*(fz-c[2])<0){nx=-nx;ny=-ny;nz=-nz;}
   f.n=[nx,ny,nz];f.z=fz;f.two=two;f.c=rgb(f.c);
  }
  this.parts.push({f:faces,c,layer:o.layer??1,ns:!!o.noShadow,a:o.alpha});return this;
 };
 // Box centred on x,y standing on z: w along x, d along y, h up. taper shrinks the top face.
 Model.prototype.box=function(x,y,z,w,d,h,c,o={}){
  const a=w/2,b=d/2,t=o.taper??1,ta=a*(o.tx??t),tb=b*(o.ty??t),z1=z+h,C=rgb(c),T=o.top?rgb(o.top):C,sx=o.sx||0;
  const B=[[x-a,y-b,z],[x+a,y-b,z],[x+a,y+b,z],[x-a,y+b,z]],U=[[x-ta+sx,y-tb,z1],[x+ta+sx,y-tb,z1],[x+ta+sx,y+tb,z1],[x-ta+sx,y+tb,z1]];
  const f=[];if(ta>0&&tb>0)f.push({p:U,c:T});for(let i=0;i<4;i++){const j=(i+1)%4;f.push({p:[B[i],B[j],U[j],U[i]],c:C});}
  return this.add(f,o);
 };
 // Upright cylinder / frustum / cone (r1 = 0) with n sides; ex/ey stretch it into an oval.
 Model.prototype.cyl=function(x,y,z,r0,r1,h,n,c,o={}){
  const C=rgb(c),T=o.top?rgb(o.top):C,ex=o.ex??1,ey=o.ey??1,a0=o.rot??Math.PI/n,B=[],U=[],f=[];
  for(let i=0;i<n;i++){const a=a0+i*2*Math.PI/n,cx=Math.cos(a),cy=Math.sin(a);B.push([x+cx*r0*ex,y+cy*r0*ey,z]);U.push([x+cx*r1*ex+(o.dx||0),y+cy*r1*ey+(o.dy||0),z+h]);}
  if(r1>0)f.push({p:U,c:T});for(let i=0;i<n;i++){const j=(i+1)%n;f.push({p:r1>0?[B[i],B[j],U[j],U[i]]:[B[i],B[j],U[i]],c:o.alt&&i%2?rgb(o.alt):C});}
  return this.add(f,o);
 };
 // Lying cylinder along x (axis 'x') or y (axis 'y'), centred at (u,z) across the axis; both ends capped.
 Model.prototype.tube=function(axis,a0,a1,u,z,r0,r1,n,c,o={}){
  const C=rgb(c),T=o.cap?rgb(o.cap):C,P=(a,s,t)=>axis==='x'?[a,u+s,z+t]:[u+s,a,z+t],A=[],B=[],f=[];
  for(let i=0;i<n;i++){const t=(o.rot??Math.PI/n)+i*2*Math.PI/n,cs=Math.cos(t),sn=Math.sin(t);A.push(P(a0,cs*r0,sn*r0));B.push(P(a1,cs*r1,sn*r1));}
  f.push({p:A,c:T});if(r1>0)f.push({p:B,c:T});for(let i=0;i<n;i++){const j=(i+1)%n;f.push({p:r1>0?[A[i],A[j],B[j],B[i]]:[A[i],A[j],B[i]],c:C});}
  return this.add(f,o);
 };
 // Convex outline in the ground plane extruded from z0 to z1; base < 1 pulls the bottom in (boat hulls).
 Model.prototype.prism=function(pts,z0,z1,c,o={}){
  const C=rgb(c),T=o.top?rgb(o.top):C,s=o.base??1;let cx=0,cy=0;for(const p of pts){cx+=p[0];cy+=p[1];}cx/=pts.length;cy/=pts.length;
  const B=pts.map(p=>[cx+(p[0]-cx)*s,cy+(p[1]-cy)*s,z0]),U=pts.map(p=>[p[0],p[1],z1]),f=[{p:U,c:T}];
  for(let i=0;i<pts.length;i++){const j=(i+1)%pts.length;f.push({p:[B[i],B[j],U[j],U[i]],c:C});}
  return this.add(f,o);
 };
 // Convex profile [[u,z]...] across the axis, extruded along x (u = y) or along y (u = x). Ends use o.side.
 Model.prototype.ext=function(axis,prof,a0,a1,c,o={}){
  const C=rgb(c),S=o.side?rgb(o.side):C,P=(a,u,z)=>axis==='x'?[a,u,z]:[u,a,z],A=prof.map(([u,z])=>P(a0,u,z)),B=prof.map(([u,z])=>P(a1,u,z)),f=[{p:A,c:S},{p:B,c:S}];
  for(let i=0;i<prof.length;i++){const j=(i+1)%prof.length;f.push({p:[A[i],A[j],B[j],B[i]],c:o.cols?rgb(o.cols[i%o.cols.length]):C});}
  return this.add(f,o);
 };
 // Gable roof: ridge along x when alongX, else along y. ov = eaves overhang.
 Model.prototype.roof=function(x,y,z,w,d,h,c,wall,alongX=true,ov=.6){
  if(alongX)return this.ext('x',[[y-d/2-ov,z],[y+d/2+ov,z],[y,z+h]],x-w/2-ov*.5,x+w/2+ov*.5,c,{side:wall||c});
  return this.ext('y',[[x-w/2-ov,z],[x+w/2+ov,z],[x,z+h]],y-d/2-ov*.5,y+d/2+ov*.5,c,{side:wall||c});
 };
 // Low-poly ball: rings of [height fraction, radius fraction] from bottom to top.
 Model.prototype.ball=function(x,y,z,r,c,o={}){
  const n=o.n||7,C=rgb(c),rings=o.rings||[[-.55,.62],[-.05,1],[.5,.86],[.88,.42]],ez=o.ez??1,j=o.jit||0,seed=o.seed||0,R=[],f=[];
  for(const [hz,hr] of rings){const ring=[];for(let i=0;i<n;i++){const a=i*2*Math.PI/n+hz*.7,k=hr*(1+(h01(i,seed,R.length)-.5)*j);ring.push([x+Math.cos(a)*r*k*(o.ex??1),y+Math.sin(a)*r*k*(o.ey??1),z+r*(hz+.55)*ez]);}R.push(ring);}
  for(let k=0;k<R.length-1;k++)for(let i=0;i<n;i++){const a=(i+1)%n;f.push({p:[R[k][i],R[k][a],R[k+1][a],R[k+1][i]],c:o.cols?rgb(o.cols[(i+k)%o.cols.length]):C});}
  f.push({p:R[R.length-1].slice(),c:o.top?rgb(o.top):C});
  return this.add(f,o);
 };
 // Bellied sail across y at x; bulges toward +x, more at the foot. cols paints vertical cloths.
 Model.prototype.sail=function(x,y0,y1,z0,z1,belly,cols){
  const n=cols.length,f=[];
  belly*=1.4;for(let k=0;k<n;k++){const t0=-1+2*k/n,t1=-1+2*(k+1)/n,b0=belly*(1-t0*t0),b1=belly*(1-t1*t1),ya=y0+(y1-y0)*k/n,yb=y0+(y1-y0)*(k+1)/n;f.push({p:[[x+b0*.3,ya,z1],[x+b1*.3,yb,z1],[x+b1,yb,z0],[x+b0,ya,z0]],c:cols[k]});}
  return this.add(f,{two:true});
 };
 // Flat decal on the ground (wakes, puddles), drawn first and never shading anything.
 Model.prototype.decal=function(pts,z,c,alpha){return this.add([{p:pts.map(p=>[p[0],p[1],z]),c}],{layer:0,noShadow:true,alpha});};
 const oval=(x,y,rx,ry,n=14)=>Array.from({length:n},(_,i)=>[x+Math.cos(i*2*Math.PI/n)*rx,y+Math.sin(i*2*Math.PI/n)*ry]);

 // ---- rendering ----
 function render(ctx,m,ang=0,s=1,o={}){
  const ca=Math.cos(ang),sa=Math.sin(ang),zs=s*(o.zs||1),T=p=>[(p[0]*ca-p[1]*sa)*s,(p[0]*sa+p[1]*ca)*s,p[2]*zs];
  const order=m.parts.map(pt=>{const c=T(pt.c);return [pt.layer*1e6+c[1]*CE+c[2]*SE,pt];}).sort((a,b)=>a[0]-b[0]);
  if(o.shadow!==false){
   ctx.beginPath();let any=false;
   for(const pt of m.parts){if(pt.ns)continue;for(const f of pt.f){
    const Q=f.p.map(p=>{const q=T(p);return [q[0]+q[2]*SHX,(q[1]+q[2]*SHY)*SE];});let A=0;
    for(let i=0;i<Q.length;i++){const a=Q[i],b=Q[(i+1)%Q.length];A+=a[0]*b[1]-b[0]*a[1];}
    if(Math.abs(A)<1e-4)continue;any=true;
    if(A>0){ctx.moveTo(Q[0][0],Q[0][1]);for(let i=1;i<Q.length;i++)ctx.lineTo(Q[i][0],Q[i][1]);}
    else{ctx.moveTo(Q[Q.length-1][0],Q[Q.length-1][1]);for(let i=Q.length-2;i>=0;i--)ctx.lineTo(Q[i][0],Q[i][1]);}
    ctx.closePath();
   }}
   if(any){ctx.fillStyle=o.shadowColor||'rgba(16,22,18,.30)';ctx.fill();}
  }
  ctx.lineJoin='round';ctx.lineWidth=(o.seam??.5)*Math.min(1,s);
  for(const [,pt] of order)for(const f of pt.f){
   const n=f.n;let nx=n[0]*ca-n[1]*sa,ny=n[0]*sa+n[1]*ca,nz=n[2];
   if(ny*CE+nz*SE<=1e-4){if(!f.two)continue;nx=-nx;ny=-ny;nz=-nz;}
   const lam=Math.max(0,nx*LV[0]+ny*LV[1]+nz*LV[2]),k=(AMB+DIF*lam)*(.84+.16*Math.min(1,Math.max(0,f.z)/7)),col=css(f.c,pt.a==null?k:1,pt.a);
   ctx.beginPath();for(let i=0;i<f.p.length;i++){const q=T(f.p[i]),X=q[0],Y=q[1]*SE-q[2]*CE;if(i)ctx.lineTo(X,Y);else ctx.moveTo(X,Y);}ctx.closePath();
   ctx.fillStyle=col;ctx.fill();if(pt.a==null){ctx.strokeStyle=col;ctx.stroke();}
  }
 }
 // Sprite cache for structures, bridges and terrain features (units use the game's own unit sprite cache).
 const sprites=new Map(),RES=2;
 function sprite(key,build,ang=0,s=1,o={}){
  let sp=sprites.get(key);if(sp){sprites.delete(key);sprites.set(key,sp);return sp;}
  const m=build(),ca=Math.cos(ang),sa=Math.sin(ang),zs=s*(o.zs||1);let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const pt of m.parts)for(const f of pt.f)for(const p of f.p){const X=(p[0]*ca-p[1]*sa)*s,Y=(p[0]*sa+p[1]*ca)*s,Z=p[2]*zs;
   for(const [px,py] of [[X,Y*SE-Z*CE],[X+Z*SHX,(Y+Z*SHY)*SE]]){if(px<x0)x0=px;if(px>x1)x1=px;if(py<y0)y0=py;if(py>y1)y1=py;}}
  if(!isFinite(x0)){x0=y0=-1;x1=y1=1;}
  const pad=1.5,w=Math.ceil(x1-x0+pad*2),h=Math.ceil(y1-y0+pad*2),c=document.createElement('canvas');c.width=Math.max(1,w*RES);c.height=Math.max(1,h*RES);
  const g=c.getContext('2d');g.scale(RES,RES);g.translate(-x0+pad,-y0+pad);render(g,m,ang,s,o);
  sp={c,ox:x0-pad,oy:y0-pad,w,h};sprites.set(key,sp);if(sprites.size>700)sprites.delete(sprites.keys().next().value);return sp;
 }
 const stamp=(ctx,sp,x,y)=>ctx.drawImage(sp.c,x+sp.ox,y+sp.oy,sp.w,sp.h);

 // ---- soldiers, horses, wheels ----
 // Figures face +x. o: coat, legs, helm, weapon, shield, team, s (scale), mounted.
 function figure(m,x,y,z,o){
  const s=o.s||1,team=o.team,coat=o.coat;
  if(!o.mounted)m.box(x,y,z,2.1*s,3*s,4.6*s,o.legs);
  const tz=z+(o.mounted?0:4.6*s);
  m.box(x,y,tz,2.6*s,3.7*s,4.4*s,coat,{taper:.9});
  m.box(x,y,tz+4.4*s,2*s,2*s,2*s,K.skin);
  const hz=tz+6.1*s;
  switch(o.helm){
   case 'crest':m.box(x,y,hz,2.5*s,2.5*s,1.5*s,K.bronze,{taper:.72});m.box(x-.2*s,y,hz+1.4*s,3.4*s,.7*s,1.5*s,team,{taper:.8});break;
   case 'nasal':m.cyl(x,y,hz-.1*s,1.45*s,.25*s,2.5*s,6,K.steel);break;
   case 'great':m.box(x,y,hz-.4*s,2.5*s,2.5*s,2.6*s,K.steel,{top:team});break;
   case 'shako':m.cyl(x,y,hz,1.15*s,1.3*s,2.7*s,6,K.black);m.box(x+.5*s,y,hz+2.7*s,.6*s,.6*s,1.1*s,o.plume||K.white);break;
   case 'brass':m.cyl(x,y,hz,1.35*s,.9*s,1.8*s,6,K.gold);m.box(x-.3*s,y,hz+1.6*s,2.6*s,.6*s,1.1*s,K.black,{taper:.8});break;
   case 'bicorne':m.box(x,y,hz,1.4*s,3.6*s,1.4*s,K.black,{ty:.5});break;
   case 'round':m.cyl(x,y,hz,1.8*s,1.2*s,.9*s,7,K.black);break;
   case 'hood':m.cyl(x,y,hz-.4*s,1.45*s,.2*s,2.4*s,6,o.hood||'#4f6a3b');break;
   case 'hair':m.box(x-.15*s,y,hz-.2*s,2.2*s,2.2*s,.6*s,'#4a3526');break;
   default:m.cyl(x,y,hz-.2*s,1.55*s,.95*s,1.5*s,7,o.helmCol||K.olive2);
  }
  const wz=o.mounted?tz-1*s:z;
  switch(o.weapon){
   case 'spear':m.box(x+1.4*s,y+1.9*s,wz+3*s,.45*s,.45*s,15*s,K.wood);m.cyl(x+1.4*s,y+1.9*s,wz+18*s,.45*s,0,1.6*s,4,K.steel);break;
   case 'javelin':for(const d of [0,.7])m.box(x+(1.3+d)*s,y+(1.9-d)*s,wz+3.5*s,.35*s,.35*s,11*s,K.wood);break;
   case 'musket':m.box(x+.3*s,y+2.1*s,wz+4*s,.5*s,.5*s,9.5*s,K.dwood);m.box(x+.3*s,y+2.1*s,wz+13.5*s,.3*s,.3*s,2.2*s,K.steel);break;
   case 'rifle':m.box(x+2.4*s,y+1.4*s,wz+7*s,4.2*s,.5*s,.6*s,K.black);break;
   case 'bow':m.box(x+.2*s,y+2.2*s,wz+3.5*s,.4*s,.4*s,9*s,K.dwood);break;
   case 'saber':m.box(x+1.2*s,y+2*s,wz+6*s,.35*s,.35*s,6*s,K.steel);break;
   case 'lance':m.box(x+5*s,y+2*s,tz+2.2*s,17*s,.5*s,.5*s,K.wood);m.box(x+11.5*s,y+2*s,tz+2.7*s,2.4*s,.3*s,1.3*s,team);break;
  }
  if(o.shield==='round')m.tube('x',x+1.3*s,x+1.8*s,y-1.3*s,tz+2.2*s,2.3*s,2.3*s,8,team,{cap:mix(team,K.bronze,.35)});
  else if(o.shield==='kite'){const c=y-1.4*s;m.ext('x',[[c-1.8*s,tz+4.2*s],[c+1.8*s,tz+4.2*s],[c+1.5*s,tz+.8*s],[c,tz-2.2*s],[c-1.5*s,tz+.8*s]],x+1.4*s,x+1.9*s,team,{side:team});}
 }
 function horse(m,x,y,z,col,o={}){
  const s=o.s||1;
  for(const dx of [-2.6,2.4])for(const dy of [-.85,.85])m.box(x+dx*s,y+dy*s,z,.9*s,.8*s,4*s,o.leg||mix(col,K.black,.3));
  if(o.cap)m.box(x,y,z+2.4*s,8.2*s,3.4*s,5*s,o.cap,{taper:.95,top:mix(o.cap,K.white,.15)});
  else m.box(x,y,z+3.7*s,7.4*s,2.6*s,3.2*s,col,{taper:.95});
  m.box(x+3.7*s,y,z+5.4*s,1.9*s,1.6*s,3.7*s,o.cap||col,{taper:.8,sx:.5*s});
  m.box(x+5.3*s,y,z+8*s,3.2*s,1.4*s,1.5*s,col,{taper:.85});
  m.box(x-4.1*s,y,z+4*s,1*s,.6*s,2.8*s,K.horse2,{taper:.6});
  if(o.horns)for(const d of [-1,1])m.box(x+4.6*s,y+d*1.2*s,z+9.4*s,.4*s,.9*s,.9*s,'#efe6cf');
 }
 const wheel=(m,x,y,z,r,c=K.dwood,w=.6,n=8)=>m.tube('y',y-w/2,y+w/2,x,z+r,r,r,n,c,{cap:mix(c,K.white,.12)});
 const base=(m,team,rx=12.5,ry=12)=>m.cyl(0,0,0,rx,rx,1.8,16,mix(team,K.black,.18),{ey:ry/rx,top:mix(team,'#efe8d4',.3),layer:0});

 // ---- era rosters ----
 const INF={
  ancient:{legs:'#dcc79c',helm:'crest',weapon:'spear',shield:'round'},
  medieval:{legs:'#6d6457',helm:'nasal',weapon:'spear',shield:'kite'},
  napoleonic:{legs:'#ece7db',helm:'shako',weapon:'musket'},
  modern:{legs:'#5f6747',helm:'helmet',weapon:'rifle',coatMix:[K.olive,.55]}
 };
 function troops(m,era,team,spots,o={}){
  const inf={...INF[era]||INF.modern,...o},coat=inf.coatMix?mix(team,inf.coatMix[0],inf.coatMix[1]):team;
  for(const [x,y] of spots)figure(m,x,y,1.8,{...inf,coat,team,s:o.s||1});
 }
 function boat(m,x,y,len,beam,h,col,deck){const L=len/2,B=beam/2;m.prism([[x-L,y-B*.8],[x-L*.5,y-B],[x+L*.45,y-B],[x+L,y],[x+L*.45,y+B],[x-L*.5,y+B],[x-L,y+B*.8]],0,h,col,{top:deck,base:.75});}
 function hull(m,len,beam,h,col,deck,o={}){
  const L=len/2,B=beam/2,r=o.round||0;
  m.prism([[-L,-B*(.75+r*.15)],[-L*.6,-B],[L*(.3-r*.15),-B],[L*(.72-r*.12),-B*(.62+r*.25)],[L,0],[L*(.72-r*.12),B*(.62+r*.25)],[L*(.3-r*.15),B],[-L*.6,B],[-L,B*(.75+r*.15)]],0,h,col,{top:deck,base:.74});
  m.decal(oval(-L*.35,0,L*1.15,B*1.35,12),.02,[226,242,240],.32);
  if(o.team)for(const d of [-1,1])m.box(-L*.12,d*(B+.12),h-1.05,len*.62,.3,.8,o.team);
 }
 const mast=(m,x,z,h,c=K.dwood)=>m.cyl(x,0,z,.45,.32,h,5,c);
 const yard=(m,x,z,w)=>m.box(x+.3,0,z,.55,w,.55,K.dwood);
 const oars=(m,n,x0,x1,y,z)=>{for(let i=0;i<n;i++){const x=x0+(x1-x0)*i/(n-1);for(const d of [-1,1])m.box(x-1,d*(y+3),z,.5,6,.4,K.dwood);}};
 const flag=(m,x,y,z,team,h=4.5,w=4)=>{m.cyl(x,y,z,.3,.25,h+2.5,4,'#d8d0b8');m.box(x+w/2+.2,y,z+h-.3,w,.35,Math.max(2.4,w*.62),team);};
 const crates=(m,list)=>{for(const [x,y,z,w,d,h,c] of list)m.box(x,y,z,w,d,h,c);};

 const UNITS={
  light(m,era,team){base(m,team);troops(m,era,team,[[3.6,-6.5],[3.6,0],[3.6,6.5],[-3.4,-6.5],[-3.4,0],[-3.4,6.5]]);},
  marine(m,era,team){
   base(m,team);const navy={ancient:[K.bronze,0],medieval:[K.navy,.2],napoleonic:[K.navy,.45],modern:['#4f6475',.55]}[era]||[K.navy,.4];
   boat(m,-1,-6.6,15,5,2.4,era==='modern'?'#5d6a6c':K.wood,era==='modern'?'#3e4a4d':'#a98657');
   if(era!=='modern')for(const d of [-1,1])m.box(-1,-6.6+d*3.4,1.4,.5,2.4,.4,K.dwood);
   troops(m,era,team,[[4,1.2],[4,7.2],[-3.4,1.2],[-3.4,7.2]],{coatMix:navy,helm:era==='napoleonic'?'round':INF[era]?.helm,shield:era==='medieval'?'round':INF[era]?.shield});
  },
  mountaineer(m,era,team){
   base(m,team);m.ball(-1.5,-6.8,1.4,3.6,'#8b877b',{ez:.8,jit:.35,seed:3});m.ball(2.6,-8,1.4,2.2,'#9c978a',{ez:.7,jit:.3,seed:5});
   const kit={ancient:{helm:'hair',weapon:'javelin',shield:null,coatMix:['#d8c9a5',.45]},medieval:{helm:'hood',weapon:'bow',shield:null,coatMix:['#4f6a3b',.5]},napoleonic:{helm:'shako',weapon:'musket',coatMix:['#3f5a3a',.45],plume:'#2f4a2c'},modern:{helm:'helmet',helmCol:'#dfe3e2',weapon:'rifle',coatMix:['#e8ecef',.55],legs:'#c9cdca'}}[era]||{};
   troops(m,era,team,[[5,-1.5],[1.2,4.5],[-4.5,7],[-5,-.5]],kit);
  },
  motorized(m,era,team){
   if(era==='modern'){base(m,team,13.5,10);apc(m,team);return;}
   base(m,team);const kit={ancient:{helm:'crest',weapon:'javelin',horse:K.horse},medieval:{helm:'nasal',weapon:'spear',horse:'#9b9488',shield:'kite'},napoleonic:{helm:'brass',weapon:'saber',horse:K.horse2}}[era];
   for(const y of [-7,0,7]){horse(m,0,y,1.8,kit.horse);figure(m,-.6,y,1.8+6.6,{coat:team,team,helm:kit.helm,weapon:kit.weapon,shield:kit.shield,mounted:true});}
  },
  heavy(m,era,team){
   if(era==='ancient'){base(m,team,13,13);for(const y of [-6,6]){for(const d of [-1.6,1.6])horse(m,5,y+d,1.8,d<0?K.horse:K.horse2,{s:.8});m.box(1.5,y,3.4,5,.6,.5,K.dwood);m.box(-3.2,y,3.6,4,4.4,2.6,team,{top:mix(team,K.bronze,.5)});for(const d of [-1,1])wheel(m,-3.2,y+d*2.5,1.8,2.2,K.dwood,.5);for(const d of [-1,1])figure(m,-3.4,y+d*1,6.2,{coat:team,team,helm:'crest',weapon:d<0?'spear':null,mounted:true,s:.8});}return;}
   if(era==='medieval'){base(m,team);for(const y of [-7,0,7]){horse(m,0,y,1.8,'#cfc8b8',{cap:team});figure(m,-.6,y,1.8+6.6,{coat:mix(team,K.white,.15),team,helm:'great',weapon:'lance',mounted:true});}return;}
   if(era==='napoleonic'){base(m,team,13,12);for(const y of [-5.5,5.5]){m.box(-3,y,1.8,8,1.4,1.5,K.wood,{taper:.9});m.tube('x',-1.5,8,y,6.2,1.05,.75,8,'#4a4a3e',{cap:'#2d2d26'});for(const d of [-1,1])wheel(m,.6,y+d*1.9,1.8,3,K.wood,.6,10);}
    for(const [x,y] of [[-7.5,-5.5],[-7.5,5.5],[-8.5,0]])figure(m,x,y,1.8,{coat:team,team,legs:K.white,helm:'shako',weapon:x<-8?'musket':null});m.box(-8,-1,1.8,2.6,2.2,2,K.dwood);return;}
   base(m,team,14,11);tank(m,team);
  },
  convoy(m,era,team,u){const cg=u&&u.convoyCargo;
   if(era==='ancient'){base(m,team,14,10);for(const d of [-1.6,1.6])horse(m,6,d,1.8,'#cfc3a6',{horns:true,s:.95});m.box(1.6,0,3.2,4,.5,.5,K.dwood);m.box(-4,0,4,8,6,2,K.wood,{top:'#a98657'});for(const d of [-1,1])wheel(m,-4,d*3.4,1.8,2.8,K.dwood,.6,9);if(!cartLoad(m,-4,0,6,7,5,cg,team))for(const [x,y] of [[-6,-1.5],[-2.5,-1.4],[-6,1.6],[-2.3,1.6],[-4.2,0]])m.ball(x,y,6,1.6,'#e2d1a2',{n:6});m.box(-4,0,7.6,1.4,1.4,.8,team);return;}
   if(era==='medieval'){base(m,team,14,10);horse(m,6,0,1.8,'#9b9488');m.box(1.8,0,4,4,.5,.5,K.dwood);m.box(-4,0,3.8,10,5.6,1.2,K.wood);for(const x of [-7.5,-.5])for(const d of [-1,1])wheel(m,x,d*3.1,1.8,2.1,K.dwood,.5);if(!cartLoad(m,-4,0,5,9,5,cg,team))for(const [x,y] of [[-7,-1.4],[-4,-1.4],[-1,-1.4],[-7,1.4],[-4,1.4],[-1,1.4]])m.cyl(x,y,5,1.3,1.3,2.6,7,'#8a5f36',{top:'#a77b4a'});m.box(-4,0,7.6,1.6,1.6,.6,team);return;}
   if(era==='napoleonic'){base(m,team,15,10);for(const x of [5,10.5])for(const d of [-1.5,1.5])horse(m,x,d,1.8,x>6?K.horse:K.horse2,{s:.85});m.box(.6,0,3.8,4,.5,.5,K.dwood);m.box(-5,0,3.6,10,5.4,1.4,K.wood);
    if(!cartLoad(m,-5,0,5,9,5,cg,team)){m.ext('x',Array.from({length:7},(_,i)=>{const a=Math.PI*i/6;return [-Math.cos(a)*3,5+Math.sin(a)*3.8];}),-10,0,K.canvas,{side:'#d9cfb2'});m.box(-5,0,8.2,10.2,.5,.6,team);}for(const x of [-8.5,-1.5])for(const d of [-1,1])wheel(m,x,d*3,1.8,2.2,K.dwood,.5);return;}
   base(m,team,15,9);for(const x of [-6.5,7])truck(m,x,team,cg&&cg!=='money'?cg:true);
  },
  ship(m,era,team){
   if(era==='ancient'){hull(m,34,6.6,3,'#9a6f45','#b8915e',{team});m.box(18,0,.3,3,1.2,1.4,K.bronze,{taper:.4});m.box(-17,0,2.5,1.6,1.2,4,'#9a6f45',{taper:.6,sx:-.8});oars(m,7,-11,10,3.3,1.6);mast(m,1,3,14);yard(m,1,15.5,13);m.sail(1.9,-6.3,6.3,7.2,15.3,2.6,[K.canvas,K.canvas,team,K.canvas,K.canvas].map(rgb));return;}
   if(era==='medieval'){hull(m,28,10,4.5,'#8c6a46','#b08d62',{team,round:1});m.box(9.5,0,4.5,6,8.2,3,'#9a774f',{top:'#b8946a'});m.box(-10,0,4.5,7,9,4.2,'#9a774f',{top:'#b8946a'});mast(m,0,4.5,15);yard(m,0,17.2,15);m.sail(.8,-7,7,8.5,17,3.2,[team,K.canvas,team,K.canvas,team].map(rgb));flag(m,-11.5,0,8.7,team,3.5,3);return;}
   if(era==='napoleonic'){hull(m,36,9,5.4,'#4a3826','#a07c52',{team});for(const d of [-1,1]){m.box(0,d*4.15,3,26,.3,1.1,'#c9a24f');for(let x=-11;x<=11;x+=4.4)m.box(x,d*4.3,3.2,1,.25,.7,K.black);}m.box(21,0,6,9,.6,.6,K.dwood,{sx:1});
    for(const [x,h] of [[-10,16],[0,19],[10,15]]){mast(m,x,5.4,h);yard(m,x,10.8,12);yard(m,x,5.4+h-2,9);m.sail(x+.8,-6,6,6.8,10.6,2.4,[K.canvas,K.canvas,K.canvas,K.canvas].map(rgb));m.sail(x+.8,-4.6,4.6,11.4,5.4+h-2.2,2,[K.canvas,K.canvas,K.canvas].map(rgb));}flag(m,-17,0,5.4,team,5,3.5);return;}
   hull(m,38,7.2,3.2,'#7d878a','#5d666a',{team});m.box(-2,0,3.2,9,5,3.4,'#9aa3a5');m.box(-1.2,0,6.6,5,4,2,'#a8b0b2',{top:team});m.cyl(-6.5,0,3.2,1.25,1,4.6,6,'#6b7477',{top:'#2f3335'});m.cyl(.3,0,8.6,.3,.18,6,4,'#6b7477');
   for(const [x,dir] of [[9,1],[-13,-1]]){m.cyl(x,0,3.2,1.9,1.6,1.4,7,'#8d9699');m.tube('x',x+dir*1.2,x+dir*6,0,4,.36,.3,5,'#3e4447');}
  },
  transport(m,era,team){
   if(era==='ancient'){hull(m,26,9,2.6,'#9a6f45','#b8915e',{team});oars(m,5,-8,7,4.5,1.4);for(const [x,y] of [[-6,-1.8],[-2,-1.8],[2,-1.8],[-6,1.8],[-2,1.8],[2,1.8]])figure(m,x,y,2.6,{coat:team,team,helm:'crest',shield:'round',mounted:true,s:.75});return;}
   if(era==='medieval'){hull(m,30,8,3,'#8c6a46','#b08d62',{team});oars(m,6,-10,8,4,1.6);mast(m,4,3,12);yard(m,4,14.3,11);m.sail(4.8,-5.4,5.4,6.6,14.1,2.4,[K.canvas,team,K.canvas].map(rgb));for(const [x,y] of [[-8,-1.7],[-4,-1.7],[-8,1.7],[-4,1.7],[0,0]])figure(m,x,y,3,{coat:team,team,helm:'nasal',shield:'kite',mounted:true,s:.75});return;}
   if(era==='napoleonic'){hull(m,28,8,4.4,'#5a4430','#a07c52',{team});for(const [x,h] of [[-5,14],[5,16]]){mast(m,x,4.4,h);yard(m,x,9.6,10);m.sail(x+.8,-5,5,5.6,9.4,2.2,[K.canvas,K.canvas,K.canvas].map(rgb));m.sail(x+.8,-3.8,3.8,10,4.4+h-1.6,1.8,[K.canvas,K.canvas].map(rgb));}for(const [x,y] of [[-10,-1.8],[-10,1.8],[11,0]])figure(m,x,y,4.4,{coat:team,team,helm:'shako',mounted:true,s:.75});return;}
   m.prism([[-11,-4.6],[9,-4.6],[11.5,-3.6],[11.5,3.6],[9,4.6],[-11,4.6]],0,1.2,'#6f7a73',{top:'#55605a',base:.85});m.decal(oval(-5,0,13,5.8,12),.02,[226,242,240],.32);
   for(const d of [-1,1])m.box(-.5,d*4.1,1.2,21,.9,3.3,'#6f7a73',{top:'#7d8881'});m.box(11.2,0,1.2,1,8,4,'#5d6862',{sx:1.3});m.box(-9,0,1.2,4,7.3,5,'#7d8881',{top:team});
   for(const [x,y] of [[-4,-1.8],[0,-1.8],[4,-1.8],[-4,1.8],[0,1.8],[4,1.8]]){m.box(x,y,1.2,2.2,2.6,3,mix(team,K.olive,.55));m.cyl(x,y,4.2,1.4,.9,1.3,6,K.olive2);}
  },
  supply(m,era,team){
   if(era==='ancient'){hull(m,26,9,2.6,'#9a6f45','#b8915e',{team});mast(m,2,2.6,11);yard(m,2,12.6,10);m.sail(2.8,-5,5,5.6,12.4,2.2,[K.canvas,team,K.canvas].map(rgb));for(const [x,y] of [[-8,-2],[-5,-2],[-8,2],[-5,2],[7,-1.6],[7,1.6],[-6.5,0]])m.cyl(x,y,2.6,1.1,.3,3,6,'#c07a4e',{top:'#9a5a36'});return;}
   if(era==='medieval'){hull(m,26,10,4.2,'#8c6a46','#b08d62',{team,round:1});m.box(-9,0,4.2,6,9,3.6,'#9a774f',{top:'#b8946a'});mast(m,2,4.2,13);yard(m,2,15.2,13);m.sail(2.8,-6,6,7.6,15,2.8,[K.canvas,team,K.canvas,team].map(rgb));for(const [x,y] of [[7,-2],[7,2],[-3,-2.4],[-3,2.4]])m.cyl(x,y,4.2,1.4,1.4,2.6,7,'#8a5f36',{top:'#a77b4a'});return;}
   if(era==='napoleonic'){hull(m,30,9,4.6,'#5a4430','#a07c52',{team});for(const [x,h] of [[-6,13],[6,15]]){mast(m,x,4.6,h);yard(m,x,10,10);m.sail(x+.8,-5,5,5.8,9.8,2.2,[K.canvas,K.canvas,K.canvas].map(rgb));}crates(m,[[0,-2,4.6,3,3,2.4,'#9a774f'],[0,2,4.6,3,3,2.4,'#8a6a46'],[-11,0,4.6,3,4,2,'#9a774f'],[11,0,4.6,2.6,3,2,'#8a6a46']]);return;}
   hull(m,34,8,3.4,'#7a3a30','#5d5b56',{team});m.box(-13,0,3.4,5,7,5.6,K.white,{top:team});m.cyl(-14,0,9,.8,.7,2.4,6,'#2f3335');
   const cols=['#c6533f','#3f78a6','#d8a843','#4f8a5a'];let i=0;for(let x=-7;x<=11;x+=4.6)for(const y of [-1.9,1.9]){m.box(x,y,3.4,4.2,3.6,2.8,cols[i++%4]);if(x<6)m.box(x,y,6.2,4.2,3.6,2.6,cols[(i+1)%4]);}
  }
 };
 function apc(m,team){
  const col=mix(team,K.olive,.72);for(const x of [-6,-2,2,6])for(const d of [-1,1])wheel(m,x,d*4,1.8,1.9,'#2b2d29',1.1,8);
  m.ext('y',[[-9,4],[6.5,4],[10,6.4],[7,8.6],[-9,8.6]],-3.6,3.6,col,{side:mix(col,K.black,.1)});m.cyl(-1,0,8.6,2.2,1.8,1.6,7,col,{top:mix(team,K.white,.15)});m.tube('x',.5,7.5,0,9.4,.3,.3,5,K.black);
 }
 function tank(m,team){
  const col=mix(team,K.olive,.75);for(const d of [-1,1])m.box(0,d*4.2,1.8,16,2.6,3.2,'#2f322c',{top:'#454a40'});
  m.ext('y',[[-8,3.4],[6,3.4],[8.5,5],[6.6,6.8],[-8,6.8]],-3.7,3.7,col,{side:mix(col,K.black,.08)});
  m.cyl(-.8,0,6.8,3.9,3.2,2.4,8,col,{top:mix(team,K.white,.1)});m.tube('x',2.2,15,0,8,.55,.5,6,'#3a3e34');
 }
 // What a convoy from a brickworks or a salt works carries: stacked bricks, or recruits riding on the bed. (Money convoys keep their goods.)
 const SITE_BRICK='#a9472c',SITE_BRICK_TOP='#c0603f';
 const cartLoad=(m,x,y,z,len,wid,cargo,team)=>{
  if(cargo==='lumber'){for(const [dx,dz,k] of [[-len*.24,0,1],[len*.24,0,1],[0,1.2,.8]])m.box(x+dx,y,z+.2+dz,len*.42*k,wid*.7,1.2,SITE_BRICK,{top:SITE_BRICK_TOP});return true;}
  if(cargo==='manpower'){const n=len>8?3:2;for(let i=0;i<n;i++)for(const d of [-1,1])figure(m,x-len/2+len*(i+.5)/n,y+d*wid*.22,z,{coat:mix(team,K.white,.3),legs:'#5b5346',team,s:.62});return true;}
  return false;
 };
 function truck(m,x,team,cargo){
  const col=mix(team,K.olive,.75);for(const dx of [-3.5,0,4.5])for(const d of [-1,1])wheel(m,x+dx,d*2.8,1.8,1.5,'#2b2d29',.9,8);
  m.box(x+4.6,0,3.2,3.2,5,3.8,col,{top:mix(col,K.white,.1)});m.box(x+6.25,0,4.8,.2,4.2,1.6,'#8fb3c0');m.box(x-1.8,0,3.2,8.8,5.4,1.2,col);
  if(cargo&&!cartLoad(m,x-1.8,0,3.8,8,5,cargo,team))m.ext('x',Array.from({length:7},(_,i)=>{const a=Math.PI*i/6;return [-Math.cos(a)*2.7,4.4+Math.sin(a)*3];}),x-6,x+2.4,'#77805a',{side:'#68704f'});
 }
 function unit(ctx,u,r,color,era,ang){
  const m=new Model(),team=rgb(color||'#888'),type=u.type==='convoy'&&u.convoySeaRoute?'supply':u.type;
  (UNITS[type]||UNITS.light)(m,INF[era]?era:'modern',team,u);
  render(ctx,m,ang||0,(r||12)/12);
 }

 // ---- structures ----
 const plinth=(m,w,d,c,top)=>m.box(0,0,0,w,d,1.4,c,{top,layer:0});
 function house(m,x,y,w,d,h,wall,roofCol,alongX,pitch=.55){m.box(x,y,0,w,d,h,wall);m.roof(x,y,h,w,d,Math.min(w,d)*pitch,roofCol,wall,alongX);}
 function temple(m,x,y,z,w,d,col,roofCol,cols=5){
  m.box(x,y,z,w,d,1.3,col);for(const yy of [y-d/2+1.2,y+d/2-1.2])for(let i=0;i<cols;i++)m.cyl(x-w/2+1.3+(w-2.6)*i/(cols-1),yy,z+1.3,.55,.5,5,5,'#f6f1e4');
  m.box(x,y,z+6.3,w,d,.9,col);m.roof(x,y,z+7.2,w,d,2.6,roofCol,col,true,.3);
 }
 function tower(m,x,y,r,h,wall,roofCol){m.cyl(x,y,0,r,r*.95,h,8,wall);if(roofCol)m.cyl(x,y,h,r*1.2,0,r*1.7,8,roofCol);}
 const STRUCT={
  city(m,era,team){
   if(era==='ancient'){plinth(m,38,27,'#cdbb94','#e1d2ad');for(const [x,y,w,d] of [[0,-12.6,37,1.2],[0,12.6,37,1.2],[-17.9,0,1.2,24],[17.9,0,1.2,24]])m.box(x,y,1.4,w,d,3,'#d3c19a',{top:'#e7d9b6'});
    temple(m,-2,-2.5,1.4,14,9,'#efe9da',K.terra);for(const [x,y,w,d,a] of [[10.5,-6.5,6,5,1],[11,4.5,7,5,0],[-12,6,6,5,1],[2.5,8,7,4,1],[-12.5,-6.5,5.5,5,0]])house(m,x,y,w,d,3.6,'#f0e8d4',K.terra,a,.32);
    flag(m,15.5,-9.5,1.4,team,16,6);return;}
   if(era==='medieval'){plinth(m,38,28,'#9a967f','#a8a38d');for(const [x,y,w,d] of [[0,-12.4,32,1.6],[0,12.4,32,1.6],[-16.4,0,1.6,22],[16.4,0,1.6,22]])m.box(x,y,1.4,w,d,5.5,'#a29d8f',{top:'#b6b1a2'});
    for(const [x,y] of [[-16.4,-12.4],[16.4,-12.4],[-16.4,12.4],[16.4,12.4]]){m.cyl(x,y,1.4,2.7,2.5,8,8,'#aaa596');m.cyl(x,y,9.4,3.1,0,4.2,8,K.slate);}
    m.box(-3,-2,1.4,9,8,12,'#b8b2a2',{top:'#9e988a'});for(const [x,y] of [[-6.8,-5.3],[.8,-5.3],[-6.8,1.3],[.8,1.3]])m.box(x,y,13.4,1.4,1.4,1.4,'#b8b2a2');
    for(const [x,y,w,d,a,c] of [[8,-6,6,4.5,1,'#7a5b45'],[9,5,6,5,0,K.slate],[-10,6.5,5,4.5,1,K.thatch],[1,7.5,5,4,0,'#7a5b45']])house(m,x,y,w,d,4,'#e8dcbc',c,a,.75);
    m.box(10,-1,1.4,4,4,9,'#c2bba8');m.cyl(10,-1,10.4,2.6,0,7,4,K.slate,{rot:Math.PI/4});flag(m,-3,-2,13.4,team,6,5);return;}
   if(era==='napoleonic'){plinth(m,38,27,'#c4b89c','#d3c8ad');
    for(const [x,y,w,d,h,a,c] of [[-12,-7,9,6,7,1,'#e3d6b8'],[12,-7,9,6,8,1,'#d6c3a0'],[-12.5,6.5,8,7,6,0,'#d6c3a0'],[12.5,6.5,8,7,7,0,'#e3d6b8'],[0,9,8,5,6,1,'#e9dfc6']])house(m,x,y,w,d,h,c,'#b5573c',a,.45);
    m.box(0,-2,1.4,10,9,7,'#efe6d0');m.cyl(0,-2,8.4,3.6,3.6,3,10,'#e6dcc4');m.ball(0,-2,10.4,3.7,'#86a09a',{n:10,rings:[[-.55,1],[-.1,.95],[.3,.72],[.62,.34]]});m.cyl(0,-2,14.2,.6,.4,1.8,6,K.gold);flag(m,15.5,-1,1.4,team,13,6);return;}
   plinth(m,38,28,'#8f918c','#a2a49e');
   for(const [x,y,w,d,h,c] of [[-11,-7,8,7,22,'#8fa4b0'],[-1.5,-7.5,7,6,30,'#c9cfd2'],[8,-6.5,8,7,17,'#6f7f8a'],[-12,6,8,7,12,'#d8d2c4'],[2,6,10,6,9,'#b9b6ad'],[12.5,5,6,8,14,'#9aa9b1']])m.box(x,y,1.4,w,d,h,c,{top:mix(c,K.black,.25)});
   m.box(-1.5,-7.5,31.4,2,2,2,'#e6e2da');flag(m,-1.5,-7.5,33.4,team,5,5);
  },
  fort(m,era,team){
   if(era==='ancient'){plinth(m,28,26,'#8a7a55','#9c8c62');for(const [x,y,w,d] of [[0,-11,24,1.4],[0,11,24,1.4],[-11.6,0,1.4,21],[11.6,0,1.4,21]])m.box(x,y,1.4,w,d,4.6,K.wood,{top:'#a4805a'});
    for(let x=-10;x<=10;x+=4)for(const y of [-11,11])m.cyl(x,y,6,.8,0,1.4,4,K.wood);m.box(-5,-4,1.4,5,5,9,'#9a774f',{top:'#b08d62'});m.roof(-5,-4,10.4,5,5,2.4,K.thatch,'#9a774f');m.box(5,4,1.4,7,5,3.4,'#a98657');m.roof(5,4,4.8,7,5,2.2,K.thatch,'#a98657');flag(m,-5,-4,12.8,team,4,4);return;}
   if(era==='medieval'){plinth(m,28,26,'#8f8b7a','#9e9a87');for(const [x,y,w,d] of [[0,-10,20,1.8],[0,10,20,1.8],[-10,0,1.8,18],[10,0,1.8,18]])m.box(x,y,1.4,w,d,6.5,'#9c978a',{top:'#b0ab9d'});
    for(const [x,y] of [[-10,-10],[10,-10],[-10,10],[10,10]]){m.cyl(x,y,1.4,2.8,2.6,9,8,'#a6a194');for(let i=0;i<4;i++){const a=i*Math.PI/2+.4;m.box(x+Math.cos(a)*2.1,y+Math.sin(a)*2.1,10.4,1.1,1.1,1.2,'#a6a194');}}
    m.box(0,-1,1.4,8,7,11,'#b0ab9d',{top:'#8e897c'});m.box(0,10,1.4,5,3.4,8,'#a6a194');m.box(0,11.8,1.4,2.2,.3,4,'#4a3c2c');flag(m,0,-1,12.4,team,6,5);return;}
   if(era==='napoleonic'){plinth(m,30,28,'#6f7b47','#7b8850');m.box(0,0,1.4,14,14,3,'#a89f88',{top:'#a3b26c'});
    for(const [x,y] of [[-8.5,-8.5],[8.5,-8.5],[-8.5,8.5],[8.5,8.5]])m.prism([[x-5.5,y],[x,y-5.5],[x+5.5,y],[x,y+5.5]],1.4,4.4,'#a89f88',{top:'#a3b26c'});
    m.box(0,0,4.4,6,5,3.6,'#c9bfa5');m.roof(0,0,8,6,5,2,'#b5573c','#c9bfa5');for(const [x,y] of [[-6,-6],[6,6]]){m.tube('x',x-2,x+3,y,5.6,.55,.45,6,'#3e3e36');wheel(m,x-1,y+1.1,4.4,1.1,K.wood,.4,8);}flag(m,4,-3,4.4,team,7,5);return;}
   plinth(m,28,24,'#8f8d82','#a19f93');for(let i=0;i<10;i++){const a=i*Math.PI/5;m.box(Math.cos(a)*10.5,Math.sin(a)*9,1.4,3.4,2.4,1.6,'#c8b98a',{taper:.85});}
   m.cyl(0,0,1.4,7.5,7,4.2,6,'#a7a59b',{top:'#8f8d84'});m.box(6.5,0,3.6,.8,5,.9,'#22251f');m.box(-2,-3,5.6,3,3,1.4,'#8f8d84');flag(m,-2,-3,7,team,5,5);
  },
  hospital(m,era,team){
   const red='#d33b3b';
   if(era==='ancient'){plinth(m,22,18,'#cdbb94','#e1d2ad');m.cyl(0,0,1.4,7,7,1.2,12,'#efe9da');for(let i=0;i<8;i++){const a=i*Math.PI/4;m.cyl(Math.cos(a)*5.6,Math.sin(a)*5.6,2.6,.5,.45,5,5,'#f6f1e4');}m.cyl(0,0,7.6,6.8,6.8,.9,12,'#efe9da');m.cyl(0,0,8.5,7.2,0,3.2,12,K.terra);flag(m,8,-6,1.4,team,9,4);return;}
   if(era==='medieval'){plinth(m,24,18,'#9a967f','#a8a38d');house(m,-1,1,14,7,5.5,'#cfc7b2',K.slate,true,.7);m.box(7,-3,1.4,4,4,9.5,'#c2bba8');m.cyl(7,-3,10.9,2.6,0,5.5,4,K.slate,{rot:Math.PI/4});m.box(-1,4.6,7.2,.6,.3,3,red);m.box(-1,4.6,8.2,2.4,.3,.7,red);flag(m,-8,-5,1.4,team,7,4);return;}
   if(era==='napoleonic'){plinth(m,24,18,'#8c9a5c','#9aaa66');for(const [x,y] of [[-5,-2],[5,2]]){m.ext('x',[[y-4,1.4],[y+4,1.4],[y,6.6]],x-4.5,x+4.5,K.canvas,{side:'#ddd3b6'});m.box(x,y+2.1,4.4,.5,.4,2.2,red,{sx:0});m.box(x,y+2.1,5.2,1.8,.4,.6,red);}flag(m,9,-6,1.4,team,7,4);return;}
   plinth(m,24,18,'#8f918c','#a2a49e');m.box(0,0,1.4,16,11,7,'#eeeeea',{top:'#d9d9d4'});m.box(0,0,8.4,1.6,7,.5,red);m.box(0,0,8.4,7,1.6,.5,red);for(let x=-6;x<=6;x+=3)m.box(x,5.6,3.6,1.6,.2,1.6,'#7fa2b4');flag(m,9.5,-6.5,1.4,team,9,4);
  },
  factory(m,era){
   if(era==='ancient'){plinth(m,22,16,'#cdbb94','#dccba5');house(m,-2,0,10,7,4,'#e9dcc0',K.terra,true,.35);m.cyl(5.5,-2,1.4,1.6,1.3,7,6,'#a87556');m.box(6,3.5,1.4,3,2,1.6,'#4c4c48');m.cyl(-8,4,1.4,1.2,.4,2.6,6,'#c07a4e');return;}
   if(era==='medieval'){plinth(m,22,16,'#7d8a52','#8c9a5c');house(m,-2,-1,10,7,5,'#e8dcbc',K.thatch,true,.7);m.tube('y',2.6,3.6,3,4.6,4.4,4.4,10,'#7a5a3a',{cap:'#8d6b48'});m.decal(oval(4,6,9,2,10),1.45,[83,140,168]);return;}
   if(era==='napoleonic'){plinth(m,24,16,'#b8ab8f','#c7bb9f');house(m,-1.5,0,15,7,5.5,'#a5614a','#6b6f74',true,.45);m.cyl(8,-3.5,1.4,1.5,1.1,15,8,'#9a5240',{top:'#3a3a38'});return;}
   plinth(m,24,17,'#8f918c','#a2a49e');m.box(-1,1,1.4,16,10,5,'#b9bcb8');for(let i=0;i<3;i++)m.ext('x',[[-4+i*3.4-1.7,6.4],[-4+i*3.4+1.7,6.4],[-4+i*3.4-1.7,9]],-9,7,'#8d9496',{side:'#c9ccc8'});
   for(const [x,y] of [[7.5,-5.5],[3.5,-6]])m.cyl(x,y,1.4,1.3,1,14,8,'#e9e4dc',{alt:'#c4473a',top:'#3a3a38'});
  },
  harbor(m,era){
   if(era==='ancient'){m.box(0,0,0,22,10,2.2,'#cdbb94',{top:'#dccba5',layer:0});m.ext('y',[[-2,2.2],[2,2.2],[0,12]],-1.4,-.8,K.wood);m.box(1.8,-1.1,11,6,.5,.5,K.dwood);m.box(4.5,-1.1,6,.2,.2,5,K.rope);for(const [x,y] of [[-7,2],[-5,2.5],[-8,-2]])m.cyl(x,y,2.2,1.1,.35,2.8,6,'#c07a4e');return;}
   if(era==='medieval'){m.box(0,0,0,22,9,2,'#8a6a46',{top:'#a98657',layer:0});for(let x=-9;x<=9;x+=4.5)for(const y of [-4.6,4.6])m.cyl(x,y,-1,.6,.6,3.4,5,K.dwood);m.tube('y',-.6,.6,-5,7.5,4.2,4.2,10,K.wood,{cap:'#9a774f'});m.box(-2,0,2,.8,.8,9,K.dwood);m.box(1,0,10.5,8,.6,.6,K.dwood);for(const [x,y] of [[5,2],[7.5,2]])m.cyl(x,y,2,1.2,1.2,2.4,7,'#8a5f36',{top:'#a77b4a'});return;}
   if(era==='napoleonic'){m.box(0,0,0,24,11,2.4,'#a89f88',{top:'#bdb49c',layer:0});house(m,-4,-.5,11,7,5,'#d6c3a0','#b5573c',true,.45);for(let x=4;x<=11;x+=3.5)m.cyl(x,4.5,2.4,.6,.6,1.2,6,K.black);m.box(7.5,-2,2.4,3,3,2.2,'#9a774f');return;}
   m.box(0,0,0,26,11,2.4,'#9a9c97',{top:'#b1b3ae',layer:0});for(const x of [-5,1])m.box(x,0,2.4,.9,8,10,'#d0a23a');m.box(-2,0,12.4,8,8.6,1.2,'#d0a23a');m.box(-2,4.5,8,3,2,2,'#5a5d5f');
   const cols=['#c6533f','#3f78a6','#d8a843','#4f8a5a'];let i=0;for(const x of [6,10])for(const y of [-2.2,2.2])for(const z of [2.4,5])m.box(x,y,z,3.6,4,2.6,cols[i++%4]);
  },
  farm(m,era){
   const field=(x,y,w,d,c)=>{m.box(x,y,0,w,d,1.2,c,{layer:0});for(let i=0;i<4;i++)m.box(x,y-d/2+d*(i+.5)/4,1.2,w*.92,.35,.45,mix(c,'#6c7a3a',.35),{layer:0});};
   if(era==='ancient'){field(4,0,14,14,'#d9c06a');house(m,-7,-1,8,6,3.4,'#efe4cc',K.terra,true,.32);m.cyl(-8,5,1,.9,.3,2.6,6,'#c07a4e');return;}
   if(era==='medieval'){field(5,0,13,14,'#cdb55c');house(m,-6,-1,9,6,4,'#e8dcbc',K.thatch,true,.8);m.cyl(-6,6,1,2.6,0,5,8,'#d4b462');return;}
   if(era==='napoleonic'){field(5,1,13,13,'#c9b25a');house(m,-7,4,8,6,4,'#a5614a','#6b6f74',true,.6);m.cyl(-5,-4,0,2.4,1.9,8,8,'#e6dcc4');m.cyl(-5,-4,8,2.3,0,2.5,8,'#8a6a46');for(let i=0;i<4;i++){const a=i*Math.PI/2+.5,c=Math.cos(a),s=Math.sin(a);m.ext('y',[[-5-.45*s,8.4+.45*c],[-5+.45*s,8.4-.45*c],[-5+c*6.5+.45*s,8.4+s*6.5-.45*c],[-5+c*6.5-.45*s,8.4+s*6.5+.45*c]],-1.4,-1.1,K.canvas,{side:K.canvas});}return;}
   field(5,0,13,14,'#c2b356');house(m,-6,-3,9,7,5,'#a63b30','#6b6f74',true,.55);m.cyl(-7,5,0,2.6,2.6,11,10,'#c9ccc8');m.ball(-7,5,11,2.6,'#aab0b0',{n:10,rings:[[-.55,1],[-.1,.92],[.35,.6]]});
  }
 };
 // Resource sites (js/resources.js): the deposit is the same in every era, the building on it changes with the era.
 const SITE_ROCK='#8d8778',SITE_ORE='#d9b24a',SITE_LEAF='#4f7a3a',SITE_LOGEND='#d9b07a';
 // (clay, fired and sun-dried bricks, salt and brine for the brickworks and the salt works, since 2026-12-14)
 const SITE_CLAY='#b8673f',SITE_CLAY2='#9f5636',SITE_MUD='#c99a6a',SITE_SALT='#f3f0e8',SITE_BRINE='#a9cdd3';
 const crop=(m,x,y,w,d,c,rows=4)=>{m.box(x,y,0,w,d,1.2,c,{layer:0});for(let i=0;i<rows;i++)m.box(x,y-d/2+d*(i+.5)/rows,1.2,w*.92,.35,.45,mix(c,'#6c7a3a',.35),{layer:0});};
 const pine=(m,x,y,h=9,r=3)=>{m.cyl(x,y,0,.5,.4,h*.3,5,K.dwood);m.cyl(x,y,h*.25,r,0,h*.75,8,SITE_LEAF);};
 const nuggets=(m,pts)=>{for(const [x,y,z,r] of pts)m.ball(x,y,z,r,SITE_ORE,{n:6,ez:.7,jit:.3,seed:x*7+y});};
 /** A stack of bricks with its courses marked. */
 const brickStack=(m,x,y,z,w,d,h,c=SITE_BRICK)=>{m.box(x,y,z,w,d,h,c,{top:mix(c,K.white,.16)});for(let k=1;k*1.1<h-.2;k++)m.box(x,y,z+k*1.1,w+.1,d+.1,.12,mix(c,K.black,.3));};
 const saltHeap=(m,x,y,z,r,h)=>m.cyl(x,y,z,r,0,h,12,SITE_SALT);
 /** A shallow pan of brine in a low rim. */
 const brinePan=(m,x,y,z,w,d)=>{m.box(x,y,z,w,d,.55,'#b9b09e');m.box(x,y,z+.1,w-1,d-1,.55,SITE_BRINE,{top:'#c4dfe3'});};
 const logPile=(m,x,y,len,n=3)=>{for(let k=0;k<n;k++)for(let i=0;i<n-k;i++)m.tube('x',x-len/2,x+len/2,y-(n-k-1)*1.05+i*2.1,1.4+1+k*1.8,1,1,7,K.wood,{cap:SITE_LOGEND});};
 Object.assign(STRUCT,{
  ore(m){m.ball(-2,0,0,5.5,SITE_ROCK,{n:8,ez:.8,jit:.35,seed:11});m.ball(5,3,0,3.2,'#9a958a',{n:7,ez:.75,jit:.3,seed:12});m.ball(-7.5,4,0,2.6,'#a09a8c',{n:7,ez:.7,jit:.3,seed:13});
   nuggets(m,[[-3,3.5,3,1.1],[1,-1,5,1],[5.5,4.5,2.6,.9],[-7,5,1.8,.8]]);},
  // A clay deposit: a reddish bank with a pit full of water, and a spade stuck in it.
  wood(m){m.ball(-3,-1,0,6.2,SITE_CLAY,{n:9,ez:.5,jit:.3,seed:21});m.ball(5.5,2.5,0,3.6,SITE_CLAY2,{n:8,ez:.45,jit:.3,seed:22});m.ball(-8.5,4,0,2.2,SITE_CLAY2,{n:7,ez:.5,jit:.3,seed:23});
   m.decal(oval(4.5,-4.5,3.6,2.2,10),.04,[83,140,168]);m.box(-6.5,5.5,1.2,.45,.45,5,K.wood);m.box(-6.5,5.5,0,1.6,.3,1.5,'#5d6468');},
  // A salt deposit: a pale crust of salt on dried brine, with white heaps.
  grain(m){m.box(0,0,0,19,14,.35,'#c9dfe2',{layer:0});m.box(0,0,.35,16,11,.06,'#e9f0ef',{layer:0});saltHeap(m,-5,-2,.4,3.2,3.6);saltHeap(m,2,2.2,.4,3.8,4.6);saltHeap(m,6.8,-3,.4,2.2,2.6);},
  mine(m,era,team){
   if(era==='ancient'){plinth(m,24,18,'#8f8a72','#a09a80');m.ball(-1,-1,1.4,7.5,SITE_ROCK,{n:9,ez:.8,jit:.25,seed:3});m.box(-1,6,1.4,5,1.4,5,'#2b2723');
    for(const x of [-3.8,1.8])m.box(x,6.6,1.4,.9,.9,5.6,K.wood);m.box(-1,6.6,7,6.6,.9,.9,K.wood);nuggets(m,[[7,5,1.4,1.6],[8.5,3,1.4,1.2],[-8,5,1.4,1.1]]);flag(m,-6,-5,5,team,7,4);return;}
   if(era==='medieval'){plinth(m,24,18,'#7d8a52','#8c9a5c');m.ball(-7.5,2,1.4,3.8,SITE_ROCK,{n:8,ez:.6,jit:.3,seed:7});m.box(0,0,1.4,5,5,.3,'#2b2723');
    m.box(-3,0,1.4,.8,.8,9,K.wood,{sx:2.4});m.box(3,0,1.4,.8,.8,9,K.wood,{sx:-2.4});m.tube('x',-2.2,2.2,0,8.4,.9,.9,8,K.dwood);m.box(0,0,4,.2,.2,4.4,K.rope);
    m.box(7.5,4,1.4,4.4,3,2,K.wood);for(const x of [6,9])wheel(m,x,5.6,1.4,.9,K.dwood,.4,8);nuggets(m,[[7.5,4,3.4,1]]);flag(m,-7,-5,1.4,team,7,4);return;}
   if(era==='napoleonic'){plinth(m,24,18,'#b8ab8f','#c7bb9f');house(m,-4,0,7,6,10,'#a9a08a',K.slate,false,.6);m.cyl(3,-3,1.4,1.4,1.1,16,8,'#9a8f78',{top:'#3a3a38'});
    m.box(-9,0,8.5,4.4,.8,.8,K.dwood);m.box(-10.6,0,1.4,.6,.6,7,K.dwood);m.ball(7,4,1.4,3.6,SITE_ROCK,{n:8,ez:.6,jit:.3,seed:9});nuggets(m,[[6,6,2.4,.9]]);flag(m,-4,4,1.4,team,8,4);return;}
   plinth(m,24,18,'#8f918c','#a2a49e');m.box(-2.6,0,1.4,.9,.9,13,'#5d6468',{sx:1.8});m.box(2.6,0,1.4,.9,.9,13,'#5d6468',{sx:-1.8});for(const z of [5,9.5])m.box(0,0,z,4.4-(z-5)*.4,.5,.5,'#5d6468');
   m.tube('y',-.3,.3,0,15,2.4,2.4,10,'#5d6468',{cap:'#7d8d96'});m.box(-8,2,1.4,6,6,5,'#b9bcb8',{top:'#8d9496'});m.box(7.5,3,1.4,5,5,4,'#6f6f6a');nuggets(m,[[7.5,3,5.4,1.6]]);flag(m,-8,2,6.4,team,5,4);
  },
  // A brickworks: sun-dried mud bricks (ancient), a smoking clamp of stacked bricks (medieval), a bottle kiln
  // (napoleonic), a works hall with a tall chimney and pallets of bricks (modern).
  lumbercamp(m,era,team){
   if(era==='ancient'){plinth(m,24,18,'#b9a77f','#c9b78e');house(m,-6,-2,7,5,4,SITE_MUD,'#b08a5c',true,.2);for(const y of [3,5.6])for(let x=-1.5;x<=9;x+=2.6)m.box(x,y,1.4,1.9,1,.5,SITE_MUD,{top:'#d8ad80'});
    brickStack(m,8,-4,1.4,5,3.4,2.4,'#b5764a');m.ball(-8.5,5,1.4,2.3,SITE_CLAY,{n:7,ez:.5,jit:.3,seed:24});flag(m,-6,-2,5,team,5,3.5);return;}
   if(era==='medieval'){plinth(m,24,18,'#7d8a52','#8c9a5c');house(m,-7,-2,7,5,4.6,'#e8dcbc',K.thatch,true,.75);brickStack(m,4,1,1.4,9,7,4);m.box(4,1,5.3,8,6,.5,'#3a3a38');
    for(const [x,y,z,r] of [[3,0,7.4,1.5],[5,1.5,9,1.2],[6.5,0,10.6,.9]])m.ball(x,y,z,r,'#c6ccc9',{n:6,ez:1,jit:.2,seed:x*5});brickStack(m,9.5,-5.5,1.4,3.6,2.6,2.2);flag(m,-11,-5,1.4,team,7,4);return;}
   if(era==='napoleonic'){plinth(m,24,18,'#7d8a52','#8c9a5c');m.cyl(3,-1,1.4,4.6,3.2,6,14,SITE_BRICK);m.cyl(3,-1,7.4,3.2,1.5,4,12,SITE_BRICK);m.cyl(3,-1,11.4,1.5,1.5,1.6,10,SITE_BRICK,{top:'#3a3a38'});
    m.box(3,3.3,1.4,1.8,.5,2.2,'#2b2723');house(m,-7.5,-2,6,6,4,'#9a774f','#6b6f74',true,.45);brickStack(m,9.5,4.5,1.4,4,3,2.2);brickStack(m,10,-5,1.4,3,2.6,1.6);flag(m,-11,-5.5,1.4,team,8,4);return;}
   plinth(m,24,18,'#8f918c','#a2a49e');m.box(-5,-1,1.4,11,8,6,'#b9a89a',{top:'#8d8f8c'});m.box(-5,3.1,1.4,4,.2,4.4,'#3a3e40');m.cyl(3.5,-5,1.4,1.4,1.05,16,10,SITE_BRICK,{top:'#3a3a38'});
    for(const [x,y] of [[6.5,4],[10.5,4],[8.5,-.5]]){m.box(x,y,1.4,3.4,3,.45,K.wood);brickStack(m,x,y,1.85,3,2.6,2.2);}flag(m,-9,-4,7.4,team,5,4);
  },
  // A salt works: brine pans drying in the sun (ancient), a boiling house (medieval), a stone boiling house with
  // its chimney (napoleonic), a conveyor heaping salt by an evaporation pond (modern). Heaps of white salt at each.
  farmstead(m,era,team){
   if(era==='ancient'){plinth(m,24,18,'#cdb994','#dccaa5');brinePan(m,3.5,-3,1.4,7,5);brinePan(m,3.5,3,1.4,7,5);saltHeap(m,10,-3,1.4,2.3,2.8);saltHeap(m,10,3,1.4,2,2.3);
    house(m,-7,-1,7,6,3.6,'#efe4cc',K.terra,true,.32);flag(m,-11,-4,1.4,team,8,4);return;}
   if(era==='medieval'){plinth(m,24,18,'#7d8a52','#8c9a5c');house(m,-6,-1,9,6,4,'#e8dcbc',K.thatch,true,.8);m.box(-3,1,1.4,1.2,1.2,8.6,'#8a8070',{top:'#3a3a38'});
    brinePan(m,5.5,-3.5,1.4,7,4.5);saltHeap(m,4.5,4,1.4,2.6,3);saltHeap(m,9.5,3.5,1.4,2,2.4);flag(m,-10,-4,1.4,team,8,4);return;}
   if(era==='napoleonic'){plinth(m,24,18,'#b8ab8f','#c7bb9f');house(m,-7,0,8,7,6,'#d6c9ad',K.slate,true,.55);m.box(-2.6,-2.6,1.4,1.4,1.4,10.5,'#9a8f78',{top:'#3a3a38'});
    brinePan(m,5.5,-3.8,1.4,8,4.4);brinePan(m,5.5,1.4,1.4,8,4.4);saltHeap(m,7,6,1.4,2.2,2.6);saltHeap(m,10.5,5.6,1.4,1.8,2.1);flag(m,-11,-3,1.4,team,9,4);return;}
   plinth(m,24,18,'#8f918c','#a2a49e');m.box(-8,-3.5,1.4,7,6,4.4,'#e6e2da',{top:'#9aa0a0'});brinePan(m,-6.5,5,1.4,8,4);saltHeap(m,5.5,1,1.4,6.2,7);
    for(let i=0;i<6;i++)m.box(-4+i*1.5,-4.2,2.6+i*1.05,1.6,1,.35,'#5d6468');for(const [x,h] of [[-2.5,2.6],[1.5,6.4]])m.box(x,-4.2,1.4,.35,.35,h,'#5d6468');flag(m,-11.5,-6.5,1.4,team,8,4);
  }
 });
 function structure(ctx,kind,x,y,color,scale=1,era='modern'){
  if(!STRUCT[kind])return;era=INF[era]?era:'modern';
  const team=kind==='factory'||kind==='harbor'||kind==='farm'||kind==='ore'||kind==='wood'||kind==='grain'?'':css(rgb(color||'#999'));
  stamp(ctx,sprite('st|'+kind+'|'+era+'|'+team+'|'+scale,()=>{const m=new Model();STRUCT[kind](m,era,rgb(team||'#999'));return m;},0,scale*.9,{zs:1.3}),x,y);
 }
 // Bridges span x across the gap (w long, h wide), turned by the record's angle.
 function bridgeModel(m,era,w,h){
  const L=w/2,D=h/2;
  if(era==='ancient'){for(let x=-L+4;x<L;x+=9)for(const d of [-1,1])m.cyl(x,d*(D+.6),-2,1,.9,5,6,K.dwood);m.box(0,0,2.4,w,h,1.2,'#8f7350');for(const d of [-1,1])m.box(0,d*(D-.4),3.6,w,.5,1.6,K.dwood);return;}
  if(era==='medieval'){const n=Math.max(2,Math.round(w/16));for(let i=1;i<n;i++){const x=-L+w*i/n;m.box(x,0,-2,3.4,h+2.4,4.4,'#9c978a');for(const d of [-1,1])m.cyl(x,d*(D+1.2),-2,1.7,0,4.4,4,'#a6a194',{rot:Math.PI/4,ey:.8});}m.box(0,0,2.4,w,h,1.6,'#b0ab9d',{top:'#a39d8c'});for(const d of [-1,1])m.box(0,d*(D-.5),4,w,1,1.4,'#bcb6a6');return;}
  if(era==='napoleonic'){for(let x=-L+5;x<L;x+=8)boat(m,x,0,h+5,4,1.8,'#5a4430','#7a5f42');m.box(0,0,1.8,w,h,.9,'#a68a62');for(const d of [-1,1])m.box(0,d*(D-.3),2.7,w,.4,.9,K.dwood);return;}
  const n=Math.max(2,Math.round(w/18));for(let i=1;i<n;i++)m.box(-L+w*i/n,0,-2,2.6,h-2,4.6,'#b5b5ae');m.box(0,0,2.6,w,h,1.4,'#6d6e6b',{top:'#5e5f5c'});
  for(const d of [-1,1]){m.box(0,d*(D-.3),4,w,.6,.6,'#c4473a');m.box(0,d*(D-.3),6.4,w,.5,.5,'#b5b5ae');for(let x=-L+2;x<=L-2;x+=6)m.box(x,d*(D-.3),4,.5,.5,2.4,'#b5b5ae');}
  m.box(0,0,4,w*.9,.3,.25,'#e8e2c8');
 }
 function bridge(ctx,b,alpha=1,era='modern'){
  era=INF[era]?era:'modern';const w=Math.round(b.w||65),h=Math.round(b.h||20),aq=Math.round((b.angle||0)/(Math.PI/32));
  const sp=sprite('br|'+era+'|'+w+'|'+h+'|'+aq,()=>{const m=new Model();bridgeModel(m,era,w,h);return m;},aq*Math.PI/32,1);
  ctx.save();ctx.globalAlpha*=alpha;stamp(ctx,sp,b.x,b.y);ctx.restore();
 }

 // ---- terrain features ----
 const FEAT={
  tree(m,v){const g=['#3f6b3a','#4a7a3f','#365f36','#56813f','#466f34','#3d6a40'][v%6];
   if(v%3===2){m.cyl(0,0,0,.8,.6,3.2,5,'#6b4a2e');m.ball(0,0,3,3.9,g,{n:7,jit:.25,seed:v,cols:[g,mix(g,'#a8c070',.18)]});if(v%2)m.ball(1.8,1.2,2.4,2.6,mix(g,K.black,.1),{n:6,jit:.2,seed:v+9});}
   else{m.cyl(0,0,0,.6,.5,2,5,'#6b4a2e');m.cyl(0,0,1.6,4,0,5.8,7,g);m.cyl(0,0,4.4,3.1,0,4.8,7,mix(g,'#9ab868',.12));m.cyl(0,0,6.8,2.1,0,3.8,6,mix(g,'#9ab868',.22));}},
  peak(m,v,sc=1){const n=7,R=(14+v%3*1.6)*sc,H=(17+(v*7%5))*sc*(sc<1?.9:1),ap=[(h01(v,1)-.5)*3*sc,(h01(v,2)-.5)*2*sc,H],ring=[];for(let i=0;i<n;i++){const a=i*2*Math.PI/n+h01(v,i,3)*.5,k=.75+h01(v,i,4)*.45;ring.push([Math.cos(a)*R*k,Math.sin(a)*R*k*.85,0]);}
   const snow=.58+h01(v,5)*.12,inner=ring.map(p=>[p[0]+(ap[0]-p[0])*snow,p[1]+(ap[1]-p[1])*snow,H*snow]),f=[],rocks=['#8d877c','#7f796f','#958f83'];
   for(let i=0;i<n;i++){const j=(i+1)%n;f.push({p:[ring[i],ring[j],inner[j],inner[i]],c:rocks[i%3]});f.push({p:[inner[i],inner[j],ap],c:'#f1f3f2'});}m.add(f);},
  mound(m,v){m.ball(0,0,-.4,8+v%3*1.2,['#97a25c','#8f9c55','#9fa964'][v%3],{ez:.42,n:9,jit:.12,seed:v,rings:[[-.55,1],[-.15,.92],[.3,.66],[.7,.3]],cols:['#97a25c','#a3ad68']});},
  rock(m,v){m.ball(0,0,0,2.4+v%3*.6,['#8d877c','#9c978a','#7f796f'][v%3],{ez:.7,jit:.4,seed:v,n:6});},
  bush(m,v){m.ball(0,0,0,2.2+v%2*.6,['#5d8a3e','#4f7a38'][v%2],{ez:.8,jit:.3,seed:v,n:6});},
  reed(m,v){m.decal(oval(0,0,7.5,4,12),.05,[64,112,118]);m.decal(oval(5,3,3.5,2,9),.05,[64,112,118]);for(let i=0;i<7;i++)m.cyl(-6+(h01(v,i)-.2)*9,-3+(h01(v,i,1))*3.5,0,.5,0,4+h01(v,i,2)*3,4,i%3?'#7f8f4a':'#a4a85e');}
 };
 const TOWN={
  ancient:{wall:['#f0e8d4','#e7d7b4','#efe2c6'],roof:[K.terra,'#b8623b'],pitch:.3,h:[3,4.5],ground:'#d9caa5',street:'rgba(236,224,196,.9)'},
  medieval:{wall:['#e8dcbc','#d9cdb0','#c9c1ad'],roof:['#7a5b45',K.slate,K.thatch],pitch:.75,h:[3.5,5],ground:'#a9a28f',street:'rgba(146,138,120,.9)'},
  napoleonic:{wall:['#e3d6b8','#d6c3a0','#efe6d0'],roof:['#b5573c','#a54d36'],pitch:.45,h:[5,8],ground:'#c2b69a',street:'rgba(206,196,170,.9)'},
  modern:{wall:['#d8d2c4','#c9cfd2','#b9b6ad','#8fa4b0'],roof:['#7c7970'],pitch:0,h:[5,16],ground:'#a9aaa3',street:'rgba(96,98,96,.92)'}
 };
 function building(m,era,v){
  const t=TOWN[era],wall=t.wall[v%t.wall.length],roof=t.roof[v%t.roof.length],w=5+h01(v,1)*4,d=4+h01(v,2)*2.5,h=t.h[0]+h01(v,3)*(t.h[1]-t.h[0]),along=v%2===0;
  if(era==='ancient'&&v%7===3){temple(m,0,0,0,9,6,'#efe9da',K.terra,4);return;}
  if(era==='medieval'&&v%7===3){m.box(0,0,0,4,4,10,'#c2bba8');m.cyl(0,0,10,2.6,0,6,4,K.slate,{rot:Math.PI/4});return;}
  if(era==='napoleonic'&&v%7===3){m.box(0,0,0,8,8,6,'#efe6d0');m.cyl(0,0,6,2.8,2.8,2.4,8,'#e6dcc4');m.ball(0,0,7.6,2.9,'#86a09a',{n:8,rings:[[-.55,1],[-.1,.95],[.3,.72],[.62,.34]]});return;}
  if(era==='modern'){m.box(0,0,0,w,d,h,wall,{top:mix(wall,K.black,.25)});if(v%3===0)m.box(w*.2,0,h,w*.35,d*.4,1.2,'#9b9890');return;}
  if(era==='ancient'&&v%2)m.box(0,0,0,w,d,h,wall,{top:mix(wall,'#c9a878',.3)});else house(m,0,0,w,d,h,wall,roof,along,t.pitch);
 }

 // ---- terrain ----
 // Heights per cell are blended smoothly and roughened with world-anchored noise, so full and patched bakes agree.
 function terrain(ctx,list,geometry,trace,sp,ox,oy,era){
  const W=ctx.canvas.width,H=ctx.canvas.height;if(!list.length||!W||!H)return;era=INF[era]?era:'modern';
  let q0=1e9,q1=-1e9,r0=1e9,r1=-1e9;for(const h of list){if(h.q<q0)q0=h.q;if(h.q>q1)q1=h.q;if(h.r<r0)r0=h.r;if(h.r>r1)r1=h.r;}
  const gw=q1-q0+5,gh=r1-r0+5,hg=new Float32Array(gw*gh).fill(-1.7),rg=new Float32Array(gw*gh).fill(.18);
  for(const h of list){const i=(h.r-r0+2)*gw+(h.q-q0+2),t=h.type;hg[i]=(HGT[t]??.3)+(t==='mountain'?(h01(h.q,h.r,1)-.5):t==='hill'?(h01(h.q,h.r,1)-.5)*.35:0);rg[i]=RUF[t]??.1;}
  const hAt=(x,y)=>{
   const fq=x/sp-q0+2,fr=y/sp-r0+2;let i=Math.floor(fq),j=Math.floor(fr);if(i<0)i=0;else if(i>gw-2)i=gw-2;if(j<0)j=0;else if(j>gh-2)j=gh-2;
   let u=Math.min(1,Math.max(0,fq-i)),v=Math.min(1,Math.max(0,fr-j));u=u*u*(3-2*u);v=v*v*(3-2*v);const a=j*gw+i;
   const b0=hg[a]+(hg[a+1]-hg[a])*u,b1=hg[a+gw]+(hg[a+gw+1]-hg[a+gw])*u,c0=rg[a]+(rg[a+1]-rg[a])*u,c1=rg[a+gw]+(rg[a+gw+1]-rg[a+gw])*u;
   const n1=vnoise(x/(sp*.85),y/(sp*.85)),ridge=1-Math.abs(2*n1-1);
   return b0+(b1-b0)*v+(c0+(c1-c0)*v)*(ridge*ridge*1.1+vnoise(x/(sp*.33)+7.1,y/(sp*.33)+3.7)*.55+vnoise(x/6+1.3,y/6+9.2)*.18-.8);
  };
  // The sample step follows the map size, never the canvas, so editor patches bake exactly like the full map.
  const st=Math.max(2,Math.round(Math.sqrt(list.length*sp*sp/800000))),M=12,sx0=Math.floor(-ox/st)*st-M*st,sy0=Math.floor(-oy/st)*st-M*st,nx=Math.ceil(W/st)+2*M+2,ny=Math.ceil(H/st)+2*M+2;
  const HF=new Float32Array(nx*ny);for(let j=0;j<ny;j++){const y=sy0+j*st;for(let i=0;i<nx;i++)HF[j*nx+i]=hAt(sx0+i*st,y);}
  const VZ=sp*.42,hyp=Math.hypot(LV[0],LV[1]),dxL=LV[0]/hyp,dyL=LV[1]/hyp,tanL=LV[2]/hyp,land=new ImageData(nx,ny),sea=new ImageData(nx,ny),LD=land.data,SD=sea.data;
  const shallow=rgb('#6cbdb8'),mid=rgb('#3d86a6'),deep=rgb('#22557d');
  for(let j=1;j<ny-1;j++)for(let i=1;i<nx-1;i++){
   const k=j*nx+i,h=HF[k],p=k*4,F=q=>Math.max(.1,HF[q]),gx=(F(k+1)-F(k-1))*VZ/(2*st),gy=(F(k+nx)-F(k-nx))*VZ/(2*st),lam=(-gx*LV[0]-gy*LV[1]+LV[2])/Math.sqrt(gx*gx+gy*gy+1);
   if(h<0){
    const d=Math.min(2.6,-h),c=d<1?mix(shallow,mid,d):mix(mid,deep,Math.min(1,(d-1)/1.6)),wx=sx0+i*st,wy=sy0+j*st,wave=vnoise(wx/11,wy/4.2)*.65+vnoise(wx/4.5+3,wy/2.1+8)*.35,glint=Math.max(0,wave-.62)*.9,l=1;
    SD[p]=c[0]*l+glint*120;SD[p+1]=c[1]*l+glint*120;SD[p+2]=c[2]*l+glint*110;SD[p+3]=255;
   }else{SD[p]=shallow[0];SD[p+1]=shallow[1];SD[p+2]=shallow[2];SD[p+3]=255;}
   let sh=0;const hz=Math.max(.1,h)*VZ;if(h>-.3)for(let s=1;s<=11;s++){const px=Math.round(i+dxL*s*1.6),py=Math.round(j+dyL*s*1.6);if(px<0||py<0)break;if(Math.max(.1,HF[py*nx+px])*VZ>hz+s*1.6*st*tanL+.6){sh=1;break;}}
   const v=(lam-LV[2])*1.9-sh*.3;
   if(v<0){LD[p]=18;LD[p+1]=26;LD[p+2]=40;LD[p+3]=Math.min(178,-v*255);}else{LD[p]=255;LD[p+1]=246;LD[p+2]=214;LD[p+3]=Math.min(105,v*190);}
  }
  const off=document.createElement('canvas');off.width=nx;off.height=ny;const og=off.getContext('2d');
  const blit=()=>{ctx.imageSmoothingEnabled=true;ctx.drawImage(off,sx0+ox-st/2,sy0+oy-st/2,nx*st,ny*st);};
  ctx.save();og.putImageData(sea,0,0);blit();
  ctx.translate(ox,oy);const t=TOWN[era],cliff=sp*.14,landLoops=geometry.land;
  // Coast: surf at the waterline, then the raised land block's cliff face below every south-facing shore.
  ctx.save();ctx.translate(0,cliff);trace(ctx,landLoops,sp);ctx.lineJoin='round';ctx.strokeStyle='rgba(170,226,222,.28)';ctx.lineWidth=sp*.5;ctx.stroke();ctx.strokeStyle='rgba(240,250,246,.62)';ctx.lineWidth=sp*.1;ctx.stroke();ctx.fillStyle='#57462f';ctx.fill();ctx.restore();
  ctx.save();ctx.translate(0,cliff*.5);trace(ctx,landLoops,sp);ctx.fillStyle='#7c6646';ctx.fill();ctx.restore();
  ctx.save();trace(ctx,landLoops,sp);ctx.clip();
  let left=1e9,top=1e9,right=-1e9,bottom=-1e9;for(const h of list){left=Math.min(left,h.x-sp);top=Math.min(top,h.y-sp);right=Math.max(right,h.x+sp);bottom=Math.max(bottom,h.y+sp);}
  ctx.fillStyle=PAL.grass;ctx.fillRect(left,top,right-left,bottom-top);
  const col=type=>type==='urban'?t.ground:PAL[type]||PAL.grass;
  for(const type of ['sand','grass','forest','swamp','hill','mountain','urban','bridge']){const loops=geometry.types.get(type);if(!loops)continue;trace(ctx,loops,sp);ctx.strokeStyle=css(rgb(col(type)),1,.45);ctx.lineWidth=sp*.22;ctx.stroke();ctx.fillStyle=col(type);ctx.fill();}
  const X0=-ox-sp*1.5,X1=-ox+W+sp*1.5,Y0=-oy-sp*1.5,Y1=-oy+H+sp*2.5,inside=h=>h.x>X0&&h.x<X1&&h.y>Y0&&h.y<Y1;
  // Crop fields on open grass, and streets through towns.
  const fields=['#9bb35c','#b8b765','#7c9a4c','#a9a35a','#c4b56a'];
  for(const h of list){if(!inside(h))continue;
   if(h.type==='grass'&&h01(h.q,h.r,40)<.22){const w=sp*(.45+h01(h.q,h.r,41)*.3),d=sp*(.3+h01(h.q,h.r,42)*.25),x=h.x+(h01(h.q,h.r,43)-.5)*sp*.4-w/2,y=h.y+(h01(h.q,h.r,44)-.5)*sp*.4-d/2,c=rgb(fields[(h01(h.q,h.r,45)*5)|0]);
    ctx.fillStyle=css(c,1,.3);ctx.beginPath();ctx.roundRect(x,y,w,d,sp*.08);ctx.fill();}
   if(h.type==='urban'){ctx.strokeStyle=t.street;ctx.lineWidth=sp*.13;ctx.beginPath();ctx.moveTo(h.x-sp/2,h.y);ctx.lineTo(h.x+sp/2,h.y);ctx.moveTo(h.x,h.y-sp/2);ctx.lineTo(h.x,h.y+sp/2);ctx.stroke();}
  }
  ctx.restore();
  ctx.save();trace(ctx,landLoops,sp);ctx.clip();ctx.translate(-ox,-oy);og.clearRect(0,0,nx,ny);og.putImageData(land,0,0);blit();ctx.restore();
  trace(ctx,landLoops,sp);ctx.strokeStyle='rgba(255,250,228,.32)';ctx.lineWidth=.8;ctx.stroke();
  // 3D features, back to front.
  const s=sp/27*1.12,feats=[],add=(x,y,key,build)=>feats.push([y,x,key,build]);
  for(const h of list){if(!inside(h))continue;const q=h.q,r=h.r;
   if(h.type==='forest')for(let k=0;k<6;k++){const v=(h01(q,r,30+k)*60)|0;add(h.x+((k%3)-1)*sp*.3+(h01(q,r,10+k)-.5)*sp*.16,h.y+((k/3|0)-.5)*sp*.44+(h01(q,r,20+k)-.5)*sp*.14,'tree'+v,m=>FEAT.tree(m,v));}
   else if(h.type==='mountain'){const v=(h01(q,r,50)*30)|0;add(h.x+(h01(q,r,51)-.5)*sp*.2,h.y-sp*.06+(h01(q,r,52)-.5)*sp*.14,'peak'+v,m=>FEAT.peak(m,v));for(let k=0;k<2;k++)if(h01(q,r,53+k)<.7){const w=(h01(q,r,56+k)*30|0)+31;add(h.x+(k?1:-1)*sp*.3+(h01(q,r,54+k)-.5)*sp*.1,h.y+sp*.26,'peak'+w+'s',m=>FEAT.peak(m,w,.58));}}
   else if(h.type==='hill'){const v=(h01(q,r,59)*9)|0;add(h.x+(h01(q,r,57)-.5)*sp*.3,h.y+(h01(q,r,58)-.5)*sp*.3,'mound'+v,m=>FEAT.mound(m,v));for(let k=0;k<2;k++)if(h01(q,r,60+k)<.5){const v=(h01(q,r,62+k)*12)|0;add(h.x+(h01(q,r,64+k)-.5)*sp*.7,h.y+(h01(q,r,66+k)-.5)*sp*.7,(k?'bush':'rock')+v,m=>FEAT[k?'bush':'rock'](m,v));}}
   else if(h.type==='grass'&&h01(q,r,70)<.22){const v=(h01(q,r,71)*60)|0;add(h.x+(h01(q,r,72)-.5)*sp*.7,h.y+(h01(q,r,73)-.5)*sp*.7,'tree'+v,m=>FEAT.tree(m,v));}
   else if(h.type==='swamp'&&h01(q,r,83)<.75){const v=(h01(q,r,80)*8)|0;add(h.x+(h01(q,r,81)-.5)*sp*.3,h.y+(h01(q,r,82)-.5)*sp*.3,'reed'+v,m=>FEAT.reed(m,v));}
   else if(h.type==='urban')for(let k=0;k<4;k++){const v=(h01(q,r,90+k)*28)|0,dx=(k%2?1:-1)*sp*.25,dy=(k<2?-1:1)*sp*.25;if(h01(q,r,95+k)<.12)continue;add(h.x+dx+(h01(q,r,100+k)-.5)*sp*.06,h.y+dy+(h01(q,r,104+k)-.5)*sp*.06,era+'house'+v,m=>building(m,era,v));}
  }
  feats.sort((a,b)=>a[0]-b[0]);
  for(const [y,x,key,build] of feats)stamp(ctx,sprite('ft|'+key+'|'+s.toFixed(2),()=>{const m=new Model();build(m);return m;},0,s,{zs:key.includes('house')?1.25:1}),x,y);
  ctx.restore();
 }
 // ---- battle effects ----
 // The game's combat effects (js/world.js: tracers and shells, arrows and javelins, volleys and broadsides, melee clashes,
 // buildings destroyed) drawn in 3D. Shots fly at the height of the guns and cast shadows on the ground with the sun,
 // smoke, dust and fire are lit balls that rise and drift, sparks, clods and debris fly on ballistic arcs with their
 // shadows under them, and a destroyed building sinks into its own rubble. The effect records and their timing are the
 // game's own; only how they are drawn changes.
 const up=(y,z)=>y-z*CE,shx=z=>z*SHX,shy=z=>z*SHY*SE;
 const fxr=(seed,i)=>{const s=Math.sin(seed*12.9898+i*78.233)*43758.5453;return s-Math.floor(s);};
 const balls=new Map();
 function ballSprite(col,kind){
  const key=kind+'|'+col;let c=balls.get(key);if(c)return c;
  const N=64,h=N/2;c=document.createElement('canvas');c.width=c.height=N;const g=c.getContext('2d'),b=rgb(col);
  let gr;
  if(kind==='shadow'){gr=g.createRadialGradient(h,h,0,h,h,h);gr.addColorStop(0,'rgba(14,20,16,.9)');gr.addColorStop(.55,'rgba(14,20,16,.55)');gr.addColorStop(1,'rgba(14,20,16,0)');}
  else if(kind==='fire'){gr=g.createRadialGradient(h,h,0,h,h,h);gr.addColorStop(0,'rgba(255,252,232,1)');gr.addColorStop(.28,css(b,1.15,.98));gr.addColorStop(.62,css(mix(b,'#c2410c',.55),1,.62));gr.addColorStop(1,css(mix(b,'#7c2d12',.8),1,0));}
  else if(kind==='cloud'){
   // smoke, dust and spray: soft all the way to the edge, a little brighter on the sun's side
   gr=g.createRadialGradient(h+LV[0]*N*.12,h+LV[1]*N*.12,N*.02,h,h,h);
   gr.addColorStop(0,css(b,1.1,.95));gr.addColorStop(.35,css(b,1.02,.8));gr.addColorStop(.62,css(b,.93,.45));gr.addColorStop(.84,css(b,.86,.14));gr.addColorStop(1,css(b,.84,0));
  }
  else{
   // lit from the sun's side (up and to the left), shaded on the far side, with a soft edge for smoke and dust and a
   // firm one for solid bits
   const soft=kind==='soft',hx=h+LV[0]*N*.2,hy=h+LV[1]*N*.2;
   gr=g.createRadialGradient(hx,hy,N*.03,h,h,h);
   gr.addColorStop(0,css(b,1.2));gr.addColorStop(soft?.42:.5,css(b,1));gr.addColorStop(soft?.74:.86,css(b,AMB+.1,soft?.82:1));gr.addColorStop(soft?.9:.97,css(b,AMB,soft?.35:1));gr.addColorStop(1,css(b,AMB,0));
  }
  g.fillStyle=gr;g.fillRect(0,0,N,N);balls.set(key,c);if(balls.size>160)balls.delete(balls.keys().next().value);return c;
 }
 // a ball of smoke, dust, fire or a solid bit at height z over the ground point (x, y), its shadow on the ground
 function ball(ctx,x,y,z,r,col,a,kind='soft',sh=.2){
  if(!(a>.01)||!(r>.05))return;
  if(sh>0){const ra=r*(kind==='fire'?.7:.95);ctx.globalAlpha=Math.min(1,a*sh);ctx.drawImage(ballSprite('#000','shadow'),x+shx(Math.max(0,z))-ra,y+shy(Math.max(0,z))-ra*.8,ra*2,ra*1.6);}
  ctx.globalAlpha=Math.min(1,a);
  if(kind==='fire'){const op=ctx.globalCompositeOperation;ctx.globalCompositeOperation='lighter';ctx.drawImage(ballSprite(col,kind),x-r,up(y,z)-r,r*2,r*2);ctx.globalCompositeOperation=op;}
  else ctx.drawImage(ballSprite(col,kind),x-r,up(y,z)-r,r*2,r*2);
 }
 // a straight streak from (x0, y0, z0) to (x1, y1, z1): its shadow on the ground, then the streak itself
 function streak(ctx,x0,y0,z0,x1,y1,z1,w,col,a,core,sh=.22){
  if(sh>0){ctx.globalAlpha=a*sh;ctx.strokeStyle='#10160f';ctx.lineWidth=w*.8;ctx.beginPath();ctx.moveTo(x0+shx(z0),y0+shy(z0));ctx.lineTo(x1+shx(z1),y1+shy(z1));ctx.stroke();}
  ctx.globalAlpha=a;ctx.strokeStyle=col;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x0,up(y0,z0));ctx.lineTo(x1,up(y1,z1));ctx.stroke();
  if(core){ctx.globalAlpha=Math.min(1,a*1.6);ctx.strokeStyle=core;ctx.lineWidth=w*.45;ctx.stroke();}
 }
 // bits thrown out from (x, y, z0): n of them on ballistic arcs, t seconds after
 function burst(ctx,x,y,z0,t,n,seed,col,size,speed,a,kind='solid'){
  for(let i=0;i<n;i++){
   const ang=fxr(seed,i+101)*Math.PI*2,sp=speed*(.45+fxr(seed,i+111)*.75),vz=speed*(.8+fxr(seed,i+121)*.9),z=z0+vz*t-38*t*t;
   if(z<-.5)continue;
   ball(ctx,x+Math.cos(ang)*sp*t,y+Math.sin(ang)*sp*t*.85,Math.max(0,z),size*(.6+fxr(seed,i+131)*.6),col,a,kind,.35);
  }
 }
 const Z={foot:4.2,heavy:6.2,ship:7.2,hit:3};
 function fxTracer(ctx,f,o){
  const travel=f.travel||f.maxLife,age=f.maxLife-f.life,prog=Math.min(1,age/travel),big=f.heavy||f.ship;
  const z0=f.ship?Z.ship:f.heavy?Z.heavy:Z.foot,zt=t=>z0+(Z.hit-z0)*t;
  const head=Math.min(1,prog*1.12),tail=Math.max(0,head-(f.heavy?.42:.34)),dx=f.x1-f.x0,dy=f.y1-f.y0;
  let drew=false;
  // the flash at the muzzle, then (tanks and ships) a puff of gun smoke that rolls forward and up
  const flash=big?.12:.06;
  if(age<flash)ball(ctx,f.x0,f.y0,z0,(big?7.5:3.2)*(1-age/flash*.4),'#ffb547',1-age/flash*.6,'fire',0),drew=true;
  if(big&&!o.lite){const k=Math.min(1,age/(f.maxLife*.95));ball(ctx,f.x0+dx*.04*k,f.y0+dy*.04*k,z0+k*7,5+k*11,'#d6d1c4',(1-k)*.6,'cloud',.1);drew=true;}
  // the round in flight, at height, with its shadow on the ground
  if(prog<.999&&head>tail){
   const hx=f.x0+dx*head,hy=f.y0+dy*head,tx=f.x0+dx*tail,ty=f.y0+dy*tail;
   streak(ctx,tx,ty,zt(tail),hx,hy,zt(head),f.width*(f.heavy?2.1:1.7),f.color,.42*(1-prog*.5),f.heavy?'#fff4d6':'#fff9ee',o.lite?0:.25);
   ball(ctx,hx,hy,zt(head),f.width*(f.heavy?.75:.55),'#fffbe8',.9,'fire',0);drew=true;
  }
  // where it lands: shells burst in a fireball with smoke and thrown earth, bullets kick up a little dust
  const ia=age-travel*.89;
  if(ia>=0){
   const hx=f.x1,hy=f.y1;
   if(big){
    const k=ia/Math.max(.1,f.maxLife-travel*.89);
    if(ia<.28)ball(ctx,hx,hy,2+ia*14,5+ia*42,'#ff9a3c',1-ia/.28,'fire',0);
    for(let i=0;i<(o.lite?2:4);i++){const j=fxr(f.seed||7,i+3);ball(ctx,hx+(j-.5)*8+o.wind.x*k*3,hy+(fxr(f.seed||7,i+9)-.5)*6,2+k*(10+i*4),4+k*(9+j*6),i%2?'#5d574e':'#7a7266',(1-k)*.8,'cloud',.16);}
    if(!o.lite)burst(ctx,hx,hy,1.5,ia,6,(f.seed||7)+5,'#4f4436',1.3,22,1-k,'solid');
   }else{
    const k=Math.min(1,ia/Math.max(.08,f.maxLife-travel*.89));
    for(let i=0;i<2;i++)ball(ctx,hx+(i?2:-2),hy,.8+k*3.5,2+k*3.4,'#b7a685',(1-k)*.75,'cloud',.12);
   }
   drew=true;
  }
  return drew;
 }
 function fxArrows(ctx,f,o){
  const age=f.maxLife-f.life,len=f.javelin?18:12,ux=(f.x1-f.x0)/f.d,uy=(f.y1-f.y0)/f.d,px=-uy,py=ux;
  let drew=false;ctx.lineCap='round';
  for(let i=0;i<f.n;i++){
   const fa=age-i*f.stagger;if(fa<0)continue;
   const sj=(fxr(f.seed,i)-.5)*f.spreadFrom,ej=(fxr(f.seed,i+7)-.5)*f.spreadTo*2,el=(fxr(f.seed,i+13)-.5)*f.spreadTo*1.4;
   const sx=f.x0+px*sj,sy=f.y0+py*sj,ex=f.x1+px*ej+ux*el,ey=f.y1+py*ej+uy*el,t=fa/f.flight;
   const at=t=>[sx+(ex-sx)*t,sy+(ey-sy)*t,4+f.arc*1.25*4*t*(1-t)];
   if(t<=1){
    // in flight: the shaft along its arc (where it was a moment ago to where it is), its shadow sliding over the ground
    const [x,y,z]=at(t),[bx,by,bz]=at(Math.max(0,t-len/Math.max(40,Math.hypot(ex-sx,ey-sy)+f.arc*2)));
    const sl=Math.hypot(x-bx,up(y,z)-up(by,bz))||1,k=len/sl,tx=x-(x-bx)*k,ty=y-(y-by)*k,tz=z-(z-bz)*k;
    if(!o.lite){ctx.globalAlpha=.24;ctx.strokeStyle='#10160f';ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(tx+shx(tz),ty+shy(tz));ctx.lineTo(x+shx(z),y+shy(z));ctx.stroke();}
    arrowShape(ctx,tx,up(ty,tz),x,up(y,z),f.javelin,1,false);
   }else{
    // stuck in the ground, leaning back the way it came, for a moment
    const k=(fa-f.flight)/f.stick;if(k>=1)continue;
    const a=1-k*k,bx=ex-ux*len*.45,by=ey-uy*len*.45,bz=len*.5;
    ctx.globalAlpha=.2*a;ctx.strokeStyle='#10160f';ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(ex,ey);ctx.lineTo(bx+shx(bz),by+shy(bz));ctx.stroke();
    arrowShape(ctx,bx,up(by,bz),ex,ey,f.javelin,a,true);
   }
   drew=true;
  }
  return drew;
 }
 function arrowShape(ctx,tx,ty,hx,hy,javelin,alpha,stuck){
  const l=Math.hypot(hx-tx,hy-ty)||1,vx=(hx-tx)/l,vy=(hy-ty)/l;
  ctx.globalAlpha=alpha;ctx.strokeStyle=javelin?'#6b4a2b':'#4a3320';ctx.lineWidth=javelin?2.1:1.6;
  ctx.beginPath();ctx.moveTo(tx,ty);ctx.lineTo(hx,hy);ctx.stroke();
  // the lit upper edge of the shaft
  ctx.strokeStyle=javelin?'#a57a4c':'#8a6440';ctx.lineWidth=.6;ctx.beginPath();ctx.moveTo(tx-vy*.5,ty+vx*.5-.4);ctx.lineTo(hx-vy*.5,hy+vx*.5-.4);ctx.stroke();
  if(!stuck){ctx.fillStyle='#e4dfd2';ctx.beginPath();ctx.moveTo(hx+vx*3.4,hy+vy*3.4);ctx.lineTo(hx-vy*1.8,hy+vx*1.8);ctx.lineTo(hx+vy*1.8,hy-vx*1.8);ctx.closePath();ctx.fill();}
  if(!javelin){ctx.strokeStyle='#efe6d2';ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(tx+vx*3,ty+vy*3);ctx.lineTo(tx-vy*2.3-vx*.4,ty+vx*2.3-vy*.4);ctx.moveTo(tx+vx*3,ty+vy*3);ctx.lineTo(tx+vy*2.3-vx*.4,ty-vx*2.3-vy*.4);ctx.stroke();}
 }
 function fxVolley(ctx,f,o){
  const cfg=o.volley[f.style]||o.volley.volley,age=f.maxLife-f.life,puffs=o.lite?1:cfg.puffs+1,z0=cfg.cannon?Z.ship-1:Z.foot,wind=o.wind;
  let drew=false;
  // the smoke: a bank of lit puffs that billows out toward the enemy, rises and drifts with the wind, thinning out
  for(let i=0;i<f.n;i++){
   const fa=age-i*cfg.ripple-fxr(f.seed,i)*cfg.ragged;if(fa<0||fa>=cfg.life)continue;
   const off=f.n>1?(i/(f.n-1)-.5)*f.width:0,lx=f.x0+f.px*off,ly=f.y0+f.py*off,s=fa/cfg.life,grow=1-Math.exp(-fa*2.4),out=1-Math.exp(-fa*3);
   for(let j=0;j<puffs;j++){
    const rj=fxr(f.seed,i*5+j+50),fwd=cfg.push*out*(1+j*.45),side=(rj-.5)*cfg.r1*.8*grow;
    const cx=lx+f.dx*fwd+f.px*side+wind.x*fa,cy=ly+f.dy*fwd+f.py*side+wind.y*fa;
    const r=(cfg.r0+(cfg.r1-cfg.r0)*grow)*(.8+rj*.4)*(j?.85:1),alpha=Math.min(1,fa/.06)*cfg.alpha*Math.pow(1-s,1.3)*(j?.8:1);
    ball(ctx,cx,cy,z0*.55+cfg.rise*1.1*fa+r*.3,r*1.25,'#ece8df',alpha*.72,'cloud',.1);drew=true;
   }
  }
  // the flashes, the shot in flight and where it lands
  for(let i=0;i<f.n;i++){
   const fa=age-i*cfg.ripple-fxr(f.seed,i)*cfg.ragged;if(fa<0||fa>cfg.travel+.45)continue;
   const off=f.n>1?(i/(f.n-1)-.5)*f.width:0,lx=f.x0+f.px*off,ly=f.y0+f.py*off;
   const hj=(fxr(f.seed,i+20)-.5)*f.tr*2,hl=(fxr(f.seed,i+25)-.5)*f.tr*1.4,hx=f.x1+f.px*hj+f.dx*hl,hy=f.y1+f.py*hj+f.dy*hl;
   if(fa<cfg.flash){const k=fa/cfg.flash;ball(ctx,lx+f.dx*cfg.flashLen*.35,ly+f.dy*cfg.flashLen*.35,z0,cfg.flashR*1.25*(1-k*.4),'#ffb54d',(1-k)*.95,'fire',0);drew=true;}
   if(fa<cfg.travel&&!o.lite){
    const t=fa/cfg.travel,x=lx+(hx-lx)*t,y=ly+(hy-ly)*t;
    if(cfg.cannon){ball(ctx,x,y,z0+f.d*.12*4*t*(1-t),1.9,'#2a2a28',.95,'solid',.3);}
    else{const t0=Math.max(0,t-.25);streak(ctx,lx+(hx-lx)*t0,ly+(hy-ly)*t0,z0,x,y,z0-(z0-Z.hit)*t,.9,'#f2ede0',.55,null,.18);}
    drew=true;
   }
   const ia=fa-cfg.travel;
   if(ia>=0&&ia<.45){
    const k=ia/.45;
    if(f.water&&cfg.cannon){
     // a splash: a column of spray that rises and falls back
     for(let s=0;s<3;s++)ball(ctx,hx+(s-1)*2.4,hy,Math.sin(k*Math.PI)*(5+(s===1?6:2)),3.4+k*3,'#eef8fb',.85*(1-k*.7),'cloud',.1);
    }else{
     const big=cfg.cannon?2.1:1;
     for(let s=0;s<3;s++){const a=fxr(f.seed,i*3+s+70)*Math.PI*2;ball(ctx,hx+Math.cos(a)*3*k*big,hy+Math.sin(a)*2*k*big,.6+k*4*big,(2+k*3.4)*big,cfg.cannon?'#6b5f50':'#b09d80',(cfg.cannon?.75:.55)*(1-k),'cloud',.12);}
     if(cfg.cannon&&!o.lite)burst(ctx,hx,hy,1,ia,4,f.seed+i,'#4d4234',1.1,18,1-k);
    }
    drew=true;
   }
  }
  return drew;
 }
 function fxClash(ctx,f,o){
  if(!f.clash)return false;
  const h=(1-f.life/f.maxLife-o.hit)/(1-o.hit);if(h<0)return false;
  const x=f.cx,y=f.cy,big=f.charge?1.45:1,dt=(f.maxLife*(1-o.hit))*h;
  // dust kicked up where they meet, rolling outward and up
  const puffs=o.lite?3:(f.charge?7:5);
  for(let i=0;i<puffs;i++){
   const a=fxr(f.seed,i)*Math.PI*2,sp=(6+fxr(f.seed,i+9)*9)*big,r=(3+h*8*big)*(.7+fxr(f.seed,i+17)*.6);
   ball(ctx,x+Math.cos(a)*sp*h,y+Math.sin(a)*sp*h*.75,1+h*6*big+r*.3,r*1.1,f.dust,.6*(1-h)*(1-h),'cloud',.14);
  }
  // the knock of weapons and shields: a bright flash at chest height and sparks thrown out on arcs
  if(h<.45){
   const k=h/.45;ball(ctx,x,y,4,(2.8+k*2.6)*big,f.spark,1-k,'fire',0);
   const n=o.lite?4:7,along=Math.atan2(f.dy,f.dx),op=ctx.globalCompositeOperation;ctx.globalCompositeOperation='lighter';ctx.lineCap='round';
   for(let i=0;i<n;i++){
    const ang=along+(i%2?1:-1)*Math.PI*.5+(fxr(f.seed,i+30)-.5)*1.6,sp=(40+fxr(f.seed,i+40)*40)*big,vz=18+fxr(f.seed,i+45)*22;
    const p=t=>[x+Math.cos(ang)*sp*t,y+Math.sin(ang)*sp*t*.85,4+vz*t-70*t*t],[x1,y1,z1]=p(dt),[x0,y0,z0]=p(Math.max(0,dt-.035));
    if(z1<0)continue;
    ctx.globalAlpha=1-k;ctx.strokeStyle=f.spark;ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(x0,up(y0,z0));ctx.lineTo(x1,up(y1,z1));ctx.stroke();
   }
   ctx.globalCompositeOperation=op;
  }
  return true;
 }
 function fxStructure(ctx,f,o){
  const t=1-f.life/f.maxLife,seed=(Math.abs(Math.round(f.x*7+f.y*13))%9973)+1;
  // the building shudders, then sinks into its own rubble
  const s=t<.16?0:Math.min(1,(t-.16)/.52),e=s*s*(3-2*s);
  if(e<.98&&o.building){
   const shake=t<.6?(fxr(seed,Math.floor(t*60))-.5)*2.4*(1-e):0;
   ctx.save();ctx.translate(f.x+shake,f.y+4);ctx.scale(1+e*.16,1-e*.92);ctx.translate(-f.x,-f.y-4);ctx.globalAlpha=1-e*.3;o.building(ctx,f.structure,f.structureKind);ctx.restore();
  }
  // the rubble mound it leaves, fading out at the end
  for(let i=0;i<14;i++){const a=i*2.39996,r=2+(i%5)*2.6;ball(ctx,f.x+Math.cos(a)*r,f.y+Math.sin(a)*r*.7+2,.3+e*.8,(1.3+(i%4)*.45)*e,i%3?'#6f6a5f':'#9a907e',Math.max(0,1-Math.max(0,t-.7)/.3)*.95,'solid',.22);}
  // the blast: a fireball that swells and rises
  if(t<.4){const k=t/.4;ball(ctx,f.x,f.y,6+k*16,8+k*30,'#ffb347',1-k,'fire',0);ball(ctx,f.x+4,f.y-2,10+k*24,5+k*18,'#ffd27a',(1-k)*.8,'fire',0);}
  // a column of smoke that climbs and leans with the wind
  const n=o.lite?4:8;
  for(let i=0;i<n;i++){const k=Math.max(0,t*1.1-i*.06);if(k<=0)continue;const j=fxr(seed,i+3);
   ball(ctx,f.x+(j-.5)*14+o.wind.x*k*9,f.y+(fxr(seed,i+11)-.5)*8+o.wind.y*k*5,6+k*(26+i*5),7+k*(12+j*9),i%3?'#57534c':'#77716a',Math.min(1,k*5)*(1-t)*.85,'cloud',.14);}
  // broken pieces thrown out on arcs
  if(!o.lite)burst(ctx,f.x,f.y,5,t*f.maxLife,10,seed,'#5e5a52',1.8,34,Math.max(0,1-t*1.2));
  return true;
 }
 function fx(ctx,f,o){
  if(!f)return false;
  ctx.save();
  let drew=false;
  try{
   if(f.kind==='tracer')drew=fxTracer(ctx,f,o);
   else if(f.kind==='arrows')drew=fxArrows(ctx,f,o);
   else if(f.kind==='volley')drew=fxVolley(ctx,f,o);
   else if(f.kind==='bump')drew=fxClash(ctx,f,o);
   else if(f.kind==='structure')drew=fxStructure(ctx,f,o);
  }finally{ctx.restore();}
  return drew;
 }

 root.WodDiorama=Object.freeze({palette:PAL,unit,structure,bridge,terrain,render,Model,sprite,fx,clear:()=>{sprites.clear();balls.clear();}});
})(globalThis);
