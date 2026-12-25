import {curve,dropTime} from './mvcurve.js';
import { MOVES, moveBox, drawMove, moveLength, rank } from './mvmoves.js';
// Motion studies. Local time is seconds, annotated cues use frames in the 24 Hz recordings.
// Only continuous channels interpolate. Times of text replacements and cuts are discrete.
export const CUES = [
  ['glide','공통 · 방향을 바꾸는 시차',48,'both','꽃은 그대로 두고 의자나 중경에 적용해 보세요.','a'],
  ['letters','글자 · 교차하는 세 박자',45,'text','앞 세 글자가 0·10·18프레임에 위아래에서 합류해요.','ao'],
  ['paper','글자 · 위에서 여는 띠',19,'text','글자 위치는 고정하고 띠와 글자를 위에서 아래로 열어요.','pS'],
  ['star','공통 · 중심에서 네 모서리',38,'both','작은 그림 또는 ✦ 한 글자를 화면 가운데 두세요. 13프레임에 네 개로 나뉘어요.','a'],
  ['settle','글자 · 한 자씩 축소와 밑줄',40,'text','두 프레임씩 늦춰 축소하고 문장과 밑줄이 왼쪽으로 뻗어요.','ao'],
  ['dust','글자 · 점등과 획 흩어짐',41,'text','짧은 문장용이에요. 40프레임째 획이 모두 사라져요.','o'],
  ['film','그림 · 가속 필름',45,'image','화면을 채운 얹는 그림을 아래로 반복 이동해요. 따로 넣은 자막은 움직이지 않아요.','apS'],
  ['tape','글자 · 오른쪽으로 여는 띠',29,'text','글자의 위치를 고정하고 왼쪽부터 검은 띠와 함께 열어요.','pS'],
  ['duet','글자 · 양쪽에서 합류',20,'text','왼쪽은 위에서, 오른쪽은 아래에서 모인 뒤 두 획이 교차해요.','a'],
  ['tiles','글자 · 어긋난 활자판',17,'text','0·3·4·7·8·11·12·15·16프레임에 판이 하나씩 생겨요.','po'],
  ['bloom','공통 · 세로로 펴기',36,'both','폭은 유지한 채 세로로 펼쳐지고 끝에서 아래로 밀려요.',''],
  ['badge','글자 · 사각형에서 별로',46,'text','세 줄에 첫 문구, 강조할 한두 글자, 끝 문구를 적으세요. 한 줄이면 같은 문구를 재사용해요.','p'],
  ['fan','공통 · 가로로 펴기',19,'both','중심은 고정하고 가로폭과 높이를 따로 조절해요.','']
,
  ...MOVES
];
const cueMap=new Map(CUES.map(row=>[row[0],row]));
const designed=new Set(MOVES.map(row=>row[0]));
export const cueRow=id=>cueMap.get(id);
const letterCount=o=>Math.max(1,[...String(o.text||'')].filter(c=>c.trim()).length);
// Length in 24 Hz cue frames. Per-letter designed cues grow with the text.
export function cueLength(o){
  const row=cueMap.get(o.mvCue);if(!row)return 0;
  return designed.has(row[0])&&o.text!=null?moveLength(row[0],letterCount(o),stepOf(o),o.mvOrder):row[2];
}
const stepOf=o=>bound(Number(o.mvStep??100)/100,0,5);
const restOf=o=>bound(Number(o.mvRest??12),0,2400);
// Rate (%) that makes one pass (or one period) last the given number of beats.
export function rateForBeats(o,bpm,beats){
  const row=cueMap.get(o.mvCue);if(!row||!(bpm>0)||!(beats>0))return 100;
  const span=row[5].includes('L')?row[2]:cueLength(o)+(o.mvEnd==='loop'||o.mvEnd==='bounce'?restOf(o):0);
  return bound(Math.round(span/(beats*1440/bpm)*100),10,400);
}
const bound=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const mix=(a,b,k)=>a+(b-a)*k;
const deg=Math.PI/180;
const sampleKeys=new WeakMap();
export function sample(a,f){
  let k=sampleKeys.get(a);if(!k){k=a.map((v,i)=>[i,v]);sampleKeys.set(a,k);}
  return curve(k,bound(f,0,a.length-1));
}
export {dropTime};
export function track(keys,f) { return curve(keys,f); }
export function cueAt(o,age,fps){
  const row=cueMap.get(o.mvCue);
  if(!row || row[3]===(o.text==null?'text':'image'))return null;
  // Snap the local playhead to the project clock, avoiding floating-point underflow at boundaries.
  const hz=bound(Number(fps)||24,1,240);
  const start=Number(o.t0)||0;
  const seconds=dropTime(o,Math.max(0,Math.floor((age+start)*hz+1e-6)/hz-start));
  const rate=bound(Number(o.mvRate)||100,10,400)/100;
  let f=(seconds*24-(Number(o.mvDelay)||0))*rate;
  // End modes remap the same clock. Endless cues are periodic on their own.
  const mode=o.mvEnd;
  if(mode&&!row[5].includes('L')){
    const len=cueLength(o),left=Math.max(0,(Number(o.dur)||0)-seconds)*24*rate,span=len+restOf(o);
    if(mode==='exit')f=o.dur>0?Math.min(len,left):len;
    else if(mode==='mirror'){if(o.dur>0&&f>=0)f=Math.min(f,left);}
    else if(mode==='loop'){if(f>=0)f=Math.min(f%span,len);}
    else if(mode==='bounce'&&f>=0){const u=f%(2*span);f=u<span?Math.min(u,len):Math.max(0,len-(u-span));}
  }
  // After a cue has settled nothing stands completely still: the last movement carries on, slower and slower.
  const live=/[SL]/.test(row[5])?0:bound(Number(o.mvAlive??100)/100,0,4);
  const free=!mode||mode==='mirror',raw=(seconds*24-(Number(o.mvDelay)||0))*rate;
  return {id:row[0],f:Math.round(f*1e6)/1e6,amount:bound(Number(o.mvAmount??100)/100,0,3),
    live,clock:seconds*24,after:free?Math.max(0,Math.round((raw-cueLength(o))*1e6)/1e6):0,left:o.dur>0?Math.max(0,(Number(o.dur)-seconds)*24*rate-1):1e9};
}
// Spatial tracks are applied before projection, also used by the editor selection box.
const TAU=Math.PI*2;
// What each cue was doing just before it settled, as directions to keep drifting in.
//   x, y: whole object (+ right, + down) · fan, fy: room between letters (+ apart, − together)
//   z: size (+ grow, − shrink) · r: turn (+ clockwise)
export const AFTER={
  glide:{x:.5,y:-1},letters:{fy:-1},star:{fan:1},settle:{x:-.6,z:-.6},dust:{fan:1},duet:{fan:-1},tiles:{z:.6},
  bloom:{y:.8},badge:{r:1},fan:{fan:1,z:.4},
  rise:{y:-.7},type:{x:.5},pop:{z:1},drop:{y:.7},flip:{x:.5},swing:{y:.5},gather:{fan:-1},marker:{x:.6},stamp:{z:-.8},
  glitch:{z:.5},slice:{z:.5},wipe:{x:.6},iris:{z:1},blinds:{x:.6},shutter:{z:.5},punch:{z:-1},strobe:{z:.4},polaroid:{y:.7,r:.4},
  stairs:{y:.8},spread:{fan:1},squash:{z:-.6},converge:{fan:-.8},weave:{fan:.6},popleave:{y:-.8},brush:{x:.6},
  counter:{z:-.6},cross:{fan:-.8},chips:{y:.7},boxstar:{fan:.8,r:.6},typebar:{x:.6},tag:{x:.6},mirror:{fan:-.8},shift:{z:.5},
  ring:{z:.6},nibble:{z:.4},lead:{y:.6},framestack:{fy:1,y:.3},snap:{fan:-.8},underline:{x:.6},bend:{z:-.5},halo:{z:.8},breathe:{fan:.6},
};
// How far the drift has gone, u frames after the cue ended: never stops, keeps easing off.
export const afterReach=u=>Math.pow(1+Math.max(0,u)/12,.6)-1;
export function afterOf(cue){
  const d=cue&&cue.live&&cue.after>0?AFTER[cue.id]:null;
  if(!d)return null;
  const t=afterReach(cue.after)*cue.live;
  return {x:(d.x||0)*.005*t,y:(d.y||0)*.005*t,fan:(d.fan||0)*.02*t,fy:(d.fy||0)*.02*t,z:(d.z||0)*.007*t,r:(d.r||0)*.6*t};
}
export function alive(geo,cue,w,h){
  const a=afterOf(cue);
  if(!a)return geo;
  const z=1+a.z;
  return {...geo,cx:geo.cx+w*a.x,cy:geo.cy+h*a.y,hw:geo.hw*z,hh:geo.hh*z,rot:(geo.rot||0)+a.r};
}
export function cueBox(geo,cue,w,h){
  if(!cue || cue.f<0)return geo;
  return alive(cuePose(geo,cue,w,h),cue,w,h);
}
function cuePose(geo,cue,w,h){
  const {id,f,amount:k}=cue;
  if(designed.has(id))return moveBox(geo,cue,w,h);
  const res={...geo};
  if(id==='glide'){
    res.cx+=track([[0,0],[2,-1],[10,-6],[20,-11],[24,-11],[30,-8],[38,-2],[47,4]],f)*w/1052*k;
    res.cy+=track([[0,0],[2,-1],[10,-7],[20,-15],[24,-18],[30,-22],[38,-28],[47,-34]],f)*h/608*k;
  }else if(id==='bloom'){
    const height=spline([[0,188,0],[1,188,0],[2,277,34],[3,296,19],[4,317,9],[8,335,2.8],[16,349,.8],[26,353,0]],f);
    res.hh*=Math.max(.03,1+(height/353-1)*k);
    res.cy+=track([[0,0],[26,0],[30,4],[33,9],[34,14],[35,31]],f)*h/608*k;
  }else if(id==='fan'){
    const width=sample([160,216,251,276,294,307,316,323,329,333,336,338,339,340,341,342,343,344,344],f);
    res.hw*=Math.max(.03,1+(width/344-1)*k);
    res.hh*=1+(1-bound(f/18))*19/560*k;
  }
  return res;
}
// Letters keep their own size; only the room between them changes.
function spreadGlyphs(G,sx,sy){
  return {...G,list:G.list.map(q=>({...q,x:G.W/2+(q.x-G.W/2)*sx,y:G.H/2+(q.y-G.H/2)*sy}))};
}
export const stars=f=>({
  angle:sample([-47.8,-35.9,-35.9,-27.5,-16.1,-12.6,-12.6,-9.2,-5.1,-3.8,-3.8,-2.5,-1.4],f),
  scale:Math.sqrt(sample([420,529,529,611,728,774,774,805,852,871,870,889,887],f)/887),
  x:track([[0,207.4],[1,207.4],[2,185.9],[3,179.3],[4,174.7],[5,170.9],[6,168.1],[7,165.8],[8,163.5],[9,161.7],[10,159.9],[11,158.6],[17,153],[24,150.5]],f-13)
});
export function badgeAt(f) {
  const angle=track([[19,0],[20,1],[21,1],[22,5.7],[23,11.5],[24,18],[25,23.5],[26,27.4],[27,30.8],[28,33.3],[29,35.3],[30,37],[31,38.4],[36,42.8],[43,45]],f);
  const side=track([[0,217],[1,248],[2,263],[4,274],[6,279],[11,289],[15,292],[19,297]],f);
  return {angle,side,stage:f<18?0:f<23?1:2,letterHeight:sample([164,136,130,130,126],f-18),bend:angle/45};
}
export const paperHeight=f=>sample([10,14,17,19,21,23,24,25,26,27,27,28,28,29,29,29,30,30,30],f)/30;
export const tapeWidth=f=>sample([12,28,28,50,106,135,135,163,214,236,236,256,292,308,308,322,347,357,357,366,374,381,381,389,395,398,400,402,404],f)/404;
// Cubic Hermite interpolation in the capture clock. Velocities are per 24 Hz frame.
const ease=t=>{t=bound(t);return t*t*(3-2*t);};
function spline(keys,f){
  if(f<=keys[0][0])return keys[0][1];
  for(let i=1;i<keys.length;i++){
    const [a,x,u]=keys[i-1],[b,y,v]=keys[i];
    if(f<=b){
      const t=(f-a)/(b-a);
      return mix(x,y,ease(t))+(b-a)*t*(1-t)*((1-t)*u-t*v);
    }
  }
  return keys[keys.length-1][1];
}
// Track top edge in *unwrapped* gate coordinates. Never interpolate through a wrap.
const feed=[[0,9,1],[6,67,26],[11,295,49],[16,555,56],[19,745,67],[23,981,76],
  [26,1200,78],[30,1529,86],[34,1850,92],[39,2350,106],[45,3030,120]];
export const filmOffset=f=>spline(feed,f)/608;
export const filmScale=f=>spline([[-1,1,0],[0,.969,-.008],[6,.926,-.009],[11,.871,-.009],
  [16,.835,-.007],[22,.804,-.005],[27,.774,-.004],[34,.758,-.001],[44,.752,0]],f);
let gate,filmSum;
function drawFilm(g,o,pic,dw,dh,f,amount){
  if(!(dw>0&&dh>0))return;
  const r=filmScale(f),y=filmOffset(f)*amount,exposure=1-ease((f-36.5)/7.5);
  // Blur the moving emulsion alone. An extra margin prevents seams near the shutter edges.
  gate??=document.createElement('canvas');
  const W=Math.max(1,Math.ceil(Math.min(dw,1920))),H=Math.max(1,Math.ceil(Math.min(dh,1080)));
  const pad=Math.ceil(H*.055);
  if(gate.width!==W||gate.height!==H+2*pad){gate.width=W;gate.height=H+2*pad;}
  const ctx=gate.getContext('2d'),base=paperColor(o,'film');
  ctx.clearRect(0,0,W,H+2*pad);ctx.fillStyle=base;ctx.fillRect(0,0,W,H+2*pad);
  ctx.save();ctx.translate(W/2,pad);
  const width=W*r,height=H*r,offset=(y%1)*H;
  for(let j=-2;j<=1;j++)ctx.drawImage(pic,-width/2,offset+j*H,width,height);
  // Moving perforations are outside the exposed rectangle.
  const rail=(W-width)*.36;
  for(const side of [-1,1]){
    ctx.save();ctx.scale(side,1);
    ctx.fillStyle='#ffffff0e';ctx.fillRect(W/2-rail, -pad,rail,H+2*pad);
    ctx.fillStyle='#fff0ec35';
    for(let j=-2;j<=9;j++)ctx.fillRect(W/2-rail*.92,(j+(8*y)%1)*H/8,rail*.92,H*.082);
    ctx.restore();
  }
  ctx.restore();
  const travel=Math.min(.083,(filmOffset(f+.5)-filmOffset(f-.5))*amount*.17);
  const n=travel*H<1?1:Math.min(9,Math.ceil(travel*H/2)+1);
  // Average shifted samples in a separate layer so parent opacity/blending is applied once.
  filmSum??=document.createElement('canvas');
  const sum=filmSum;
  if(sum.width!==W||sum.height!==H){sum.width=W;sum.height=H;}
  const c=sum.getContext('2d');c.clearRect(0,0,W,H);
  c.save();c.globalCompositeOperation='lighter';c.globalAlpha=1/n;
  for(let i=0;i<n;i++)c.drawImage(gate,0,-pad+((i+.5)/n-.5)*travel*H);
  c.restore();
  c.save();c.fillStyle=base;c.globalAlpha=1-exposure;c.fillRect(0,0,W,H);
  if(f>29){
    c.fillStyle='#ffc5ec';
    for(let i=0;i<90;i++){
      c.globalAlpha=ease((f-29)/10)*(.016+.064*hash(i,71));
      c.fillRect(0,H*((hash(i,33)+f*.039)%1),W,1+H*.004*hash(i,5));
    }
    // A few wide bright streaks, held for one capture frame each like tape noise.
    const q=Math.floor(f+1e-6),hot=ease((f-31)/5);
    c.globalCompositeOperation='lighter';
    for(let i=0;i<14;i++){
      c.fillStyle=i%3?'#c9a2ff':'#ffd9f2';c.globalAlpha=hot*.34*hash(i+2,q)**2;
      const x0=W*(hash(i,q+7)-.25);
      c.fillRect(x0,H*hash(i+9,q+1),W*(.3+.9*hash(i+4,q)),1+H*.011*hash(i+6,q+2));
    }
  }
  c.restore();
  // Horizontal tearing near the end: bands of the finished frame slip sideways, one pose per capture frame.
  const tear=ease((f-31)/6)*amount;
  if(tear<.004){g.drawImage(sum,-dw/2,-dh/2,dw,dh);return;}
  const bands=26,q=Math.floor(f+1e-6);
  for(let i=0;i<bands;i++){
    const y0=Math.round(H*i/bands),y1=Math.round(H*(i+1)/bands);
    const slip=hash(i+1,q)<.5?(hash(i+5,q+3)-.5)*.2*tear:(hash(i+2,q+8)-.5)*.02*tear;
    g.drawImage(sum,0,y0,W,y1-y0,-dw/2+slip*dw,-dh/2+dh*y0/H,dw,dh*(y1-y0)/H+.6);
  }
}
export function remains(f){
  return f<=25 ? track([[18,693],[25,541]],f)/693 :
    sample([541,502,446,406,358,319,285,216,171,121,69,33,14,4,1,0],f-25)/693;
}
// Start frame of each letter in 'dust': a fixed shuffle inside the same window as before.
export function dustDelay(i,n){
  const span=Math.min(11,1.65*Math.max(0,n-1));
  let place=0;for(let k=0;k<n;k++)if(hash(k+3,n+11)<hash(i+3,n+11))place++;
  return n>1?span*place/(n-1):0;
}
export function letterAt(id,i,n,f){
  if(id==='letters'){
    const down=i%2===1;
    const t=f-(i===0?0:i===1?10:18+3*(i-2));
    const shift=down?track([[0,-45.5],[1,-30],[2,-20.5],[6,-10.5],[10,-5],[20,0]],t):track([[0,22],[1,8],[3,4],[9,1.6],[19,0]],t);
    return {a:t<0?0:1, y:shift/55+(down?-.21:.16), x:down?0:bound(1-t/18)*.16,angle:(down?29:-33)*Math.exp(-Math.max(t,0)/5)+(down?8:-6)};
  }
  if(id==='settle'){
    const t=f-i*2;
    const x=track([[0,106],[4,104.5],[5,103],[6,94.5],[7,90.5],[8,90.5],[9,85.5],[10,72],[14,46],[18,28],[26,9],[38,0]],f);
    return {a:t<0?0:1,z:sample([96,44,37,34,34,32,29,28,28,28,27],t)/27,x:x/30};
  }
  if(id==='dust'){
    // The capture lights its letters out of order (some later ones first), each with a soft fade.
    const t=f-dustDelay(i,n),u=1-bound(t/6),drift=ease((f-17)/23);
    const sign=i%2?-1:1;
    return {a:ease((t+.65)/3.4),z:1+u*u*.13+drift*.095,
      y:sign*u*u*.22+.082*Math.sin(i*4.7)+drift*(.23*Math.cos(2.3*i)-.1),
      x:drift*drift*.25,angle:sign*8*u*u+drift*drift*sign*12};
  }
  if(id==='tiles'){
    const start=4*Math.floor(i/2)+(i%2)*3,t=f-start;
    const u=1-bound(t/5),sign=i%2?-1:1;
    return {a:t>=0?1:0,angle:((i*11)%17)-8+sign*10*u*u,
      y:.08*Math.sin(i*2.8)+sign*.26*u*u,z:1+.18*u*u};
  }
  if(id==='duet'){
    const left=i<Math.ceil(n/2);
    // Ease through duplicate capture frames. Leave space for tall Hangul ascenders.
    const y=left?spline([[0,-.51,.12],[2,-.328,.071],[4,-.174,.051],
      [7,-.082,.023],[10,-.023,.01],[14,0,0]],f):
      spline([[0,.464,-.14],[2,.232,-.065],[4,.127,-.038],[8,.036,-.014],[14,0,0]],f);
    const sy=left?spline([[0,1.86,-.15],[2,1.58,-.16],[4,1.32,-.09],
      [7,1.12,-.041],[10,1.035,-.016],[14,1,0]],f):1;
    const t=ease((f-10.5)/5),a=1-ease((f-13)/2.6),z=1-.69*t;
    return {a,z,y:y+(left?.21:-.21)*t,sy,angle:(left?-8:8)*t};
  }
  return {a:1};
}

// A smooth random field is ranked only on ink, so a thin font retains as
// much of its stroke as a bold font. No changing seed or frame-to-frame state.
const eroded=new WeakMap();
function hash(x,y){
  const v=Math.sin(x*127.1+y*311.7)*43758.5453;
  return v-Math.floor(v);
}
function field(x,y){
  const i=Math.floor(x),j=Math.floor(y),a=ease(x-i),b=ease(y-j);
  return mix(mix(hash(i,j),hash(i+1,j),a),mix(hash(i,j+1),hash(i+1,j+1),a),b);
}
function inkMap(src){
  if(eroded.has(src))return eroded.get(src);
  const c=document.createElement('canvas');c.width=src.width;c.height=src.height;
  const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(src,0,0);
  const im=g.getImageData(0,0,c.width,c.height),idx=[],rank=[],alpha=[],counts=new Float64Array(1024);
  // Depth inside the stroke (3-4 chamfer). Edges go first, so strokes thin to a brush line before they vanish.
  const W=c.width,H=c.height,depth=new Float32Array(W*H);let deepest=1;
  for(let p=0;p<W*H;p++)depth[p]=im.data[4*p+3]>96?1e6:0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const p=y*W+x;if(!depth[p])continue;
    let v=depth[p];
    if(x>0)v=Math.min(v,depth[p-1]+3);else v=Math.min(v,3);
    if(y>0){v=Math.min(v,depth[p-W]+3);if(x>0)v=Math.min(v,depth[p-W-1]+4);if(x<W-1)v=Math.min(v,depth[p-W+1]+4);}else v=Math.min(v,3);
    depth[p]=v;
  }
  for(let y=H-1;y>=0;y--)for(let x=W-1;x>=0;x--){
    const p=y*W+x;if(!depth[p])continue;
    let v=depth[p];
    if(x<W-1)v=Math.min(v,depth[p+1]+3);else v=Math.min(v,3);
    if(y<H-1){v=Math.min(v,depth[p+W]+3);if(x<W-1)v=Math.min(v,depth[p+W+1]+4);if(x>0)v=Math.min(v,depth[p+W-1]+4);}else v=Math.min(v,3);
    depth[p]=v;if(v>deepest)deepest=v;
  }
  let sum=0;
  for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
    const p=4*(y*c.width+x)+3,a=im.data[p];if(!a)continue;
    const core=Math.sqrt(depth[y*W+x]/deepest);
    const s=Math.floor(1023*bound(.5*(1-core)+.38*field((x+.38*y)/29,y/21)+.12*field(x/9,y/8)));
    idx.push(p);rank.push(s);alpha.push(a);counts[s]+=a;sum+=a;
  }
  for(let i=1;i<counts.length;i++)counts[i]+=counts[i-1];
  for(let i=0;i<rank.length;i++)rank[i]=counts[rank[i]]/sum;
  const item={c,g,im,idx,rank,alpha};eroded.set(src,item);return item;
}
function scatter(g,src,keep,k,i,amount,color){
  const q=inkMap(src),{c,im,idx,rank,alpha}=q;
  if(q.keep!==keep){
    for(let j=0;j<idx.length;j++)im.data[idx[j]]=alpha[j]*ease((keep-rank[j]+.056)/.112);
    q.g.putImageData(im,0,0);q.keep=keep;
  }
  g.drawImage(c,-c.width*k/2,-c.height*k/2,c.width*k,c.height*k);
  // Each tapered filament starts on its own disappearing stroke.
  g.save();g.scale(k,k);g.fillStyle=color;
  // Few and long: they should read as the tail of a brush stroke, not as powder.
  for(let j=0;idx.length&&j<15;j++){
    const s=hash(j+3,i+4),a=Math.floor(hash(i+81,j+1)*idx.length);
    const t=(rank[a]-keep)/(.24+.3*s);
    if(t<=0||t>=1)continue;
    const p=(idx[a]-3)/4,side=hash(j,i+9)-.5;
    const x=p%c.width-c.width/2+(22+64*s)*amount*t*t;
    const y=Math.floor(p/c.width)-c.height/2+amount*(side*58*t-24*t*t);
    const length=7+Math.sin(t*Math.PI)*(14+24*s);
    g.save();g.globalAlpha*=Math.sin(t*Math.PI)*.7*alpha[a]/255;
    g.translate(x,y);g.rotate(Math.atan2(side*58-48*t,10+(44+128*s)*t));
    g.beginPath();g.moveTo(-length,0);g.quadraticCurveTo(-length*.3,-1.2-1.6*s,3,0);
    g.quadraticCurveTo(-length*.3,1.1*s,-length,0);g.fill();g.restore();
  }
  g.restore();
}
// Thin crossing strokes pass through the focal point as the two letters leave.
function cross(g,em,f,color){
  if(f<=11||f>=18)return;
  g.save();g.scale(em,em);g.strokeStyle=color;g.lineWidth=.012;g.lineCap='round';
  g.globalAlpha*=ease((f-11)/3)*(1-ease((f-15)/3));
  for(const s of [-1,1]){
    const t=ease((f-11-(s+1)*.55)/5),u=ease((f-15)/3);
    g.beginPath();g.moveTo(s*mix(-.91,.91,u),mix(-.7,.7,u));
    g.lineTo(s*mix(-.91,.91,t),mix(-.7,.7,t));g.stroke();
  }
  g.restore();
}
function drawBadge(g,o,f,em,getText){
  const q=badgeAt(f),lines=String(o.text||' ').split('\n').filter(x=>x.trim());
  const half=q.side*em/160;
  g.save();g.rotate(q.angle*deg);g.fillStyle=paperColor(o,'badge');
  g.beginPath();g.moveTo(-half,-half);
  // Pull the middle of the sides inward as the corners turn.
  for(let i=0;i<4;i++){
    g.quadraticCurveTo(0,half*(.75*q.bend-1),half,-half);
    g.rotate(Math.PI/2);
  }
  g.closePath();g.fill();g.restore();
  const phrase=lines[q.stage]||lines[0]||' ';
  const render=(line,fs,maxW,y,ang=0)=>{
    const pic=getText(line);
    const k=Math.min(fs/160,maxW/pic.width);g.save();g.translate(0,y);g.rotate(ang*deg);
    g.drawImage(pic,-pic.width*k/2,-pic.height*k/2,pic.width*k,pic.height*k);g.restore();
  };
  if(q.stage===0){
    const arr=(lines[0]||' ').split('/').map(v=>v.trim()).slice(0,3);
    arr.forEach((line,i)=>render(line,em*.27,half*1.68,(i-(arr.length-1)/2)*half*.57));
  }else if(q.stage===1)render(phrase,em*q.letterHeight/72,half*1.65,0,-8);
  else render(phrase,em*.31,half*1.17,0);
}
export function drawCue(g,o,cue,pic,dw,dh,w,h,em,getGlyphs,getText){
  const {id,f,amount}=cue;
  if(f<0)return true;
  const aft=afterOf(cue);
  if(aft){
    // The box already grew by z (pictures); letters are drawn from em, so scale the whole drawing instead.
    const z=1+aft.z;if(z!==1){g.scale(z,z);dw/=z;dh/=z;}
    if(aft.fan||aft.fy){const base=getGlyphs;let memo=null;getGlyphs=()=>memo||(memo=spreadGlyphs(base(),1+aft.fan,1+aft.fy));}
  }
  const draw=()=>g.drawImage(pic,-dw/2,-dh/2,dw,dh);
  if(designed.has(id)){
    drawMove(g,cue,{o,pic,dw,dh,w,h,em,getGlyphs,color:o.color||'#ffffff',paper:o.mvPaper||'#fffaf3',paperSet:!!o.mvPaper,
      accent:accentColor(o),order:o.mvOrder,step:stepOf(o),left:cue.left});
    return true;
  }
  if(id==='glide'||id==='fan'||id==='bloom'){draw();return true;}
  if(id==='star'){
    const s=stars(f);
    if(f<13){g.rotate(s.angle*deg);g.scale(s.scale,s.scale);draw();}
    else{
      const sp=1+(aft?aft.fan:0),dx=sp*(640-s.x)*w/1052*amount,dy=sp*(304-(37.5+(s.x-150.5)*.58))*h/608*amount;
      for(const a of [-1,1])for(const b of [-1,1]){g.save();g.translate(a*dx,b*dy);draw();g.restore();}
    }
    return true;
  }
  if(id==='film'){
    drawFilm(g,o,pic,dw,dh,f,amount);return true;
  }
  if(id==='badge'){drawBadge(g,o,f,em,getText);return true;}
  if(id==='paper'||id==='tape'){
    const top=id==='paper', bw=Math.max(dw,em*(top?10:19)), bh=em*(top?1.45:1.75);
    g.beginPath();g.rect(-bw/2,-bh/2,bw*(top?1:(f<=0||f>=28?tapeWidth(f):(.25*tapeWidth(f-1)+.5*tapeWidth(f)+.25*tapeWidth(f+1)))),bh*(top?paperHeight(f):1));g.clip();
    g.fillStyle=paperColor(o,id);g.fillRect(-bw/2,-bh/2,bw,bh);draw();return true;
  }
  const glyphs=getGlyphs(),list=glyphs.list,k=em/160;
  const keep=id==='dust'?remains(f):1;
  if(keep===0)return true;
  const expand=id==='dust'?1+.095*ease((f-16)/22):1;
  if(id==='duet')cross(g,em,f,o.color||'#fff');
  if(id==='settle' && f>=19) {
    const frac=track([[19,.01],[22,.51],[26,.82],[34,1]],f);
    const lineW=Math.max(em,(glyphs.W-60)*k);
    g.fillStyle=o.color||'#fff';g.fillRect(lineW/2-lineW*frac,em*.64,lineW*frac,em*.026);
  }
  for(let i=0;i<list.length;i++){
    const q=list[i],v=letterAt(id,id==='duet'?i:rank(i,list.length,o.mvOrder),list.length,f);
    if(!v.a)continue;
    const scale=v.z??1,src=q.c;
    g.save();
    const slide=id==='duet'?(i<Math.ceil(list.length/2)?-1:1)*em*(.63-1.08*ease((f-10.5)/5))*amount:0;
    g.translate((q.x-glyphs.W/2)*k*expand+(v.x||0)*em*amount+slide,(q.y-glyphs.H/2)*k+(v.y||0)*em*amount);
    g.rotate((v.angle||0)*deg);g.scale(scale*expand,scale*(v.sy||1));g.globalAlpha*=v.a;
    if(id==='tiles'){
      g.fillStyle=paperColor(o,id);g.fillRect(-em*.56,-em*.68,em*1.12,em*1.36);
    }
    if(id==='dust'&&keep<1)scatter(g,src,keep,k,i,amount,o.color||'#fff');
    else g.drawImage(src,-src.width*k/2,-src.height*k/2,src.width*k,src.height*k);
    g.restore();
  }
  return true;
}

// Paper contrast follows the foreground until a custom color is chosen.
export function paperColor(o,id) {
  if(o.mvPaper)return o.mvPaper;
  if(id==='film')return '#17121c';
  const n=parseInt((o.color||'#ffffff').slice(1),16);
  const light=(n>>16)*.299+((n>>8)&255)*.587+(n&255)*.114>139;
  if(!light)return '#fffaf3';
  return id==='tiles'?'#99104b':'#100b17';
}
// Second color of a cue (caret, marker, rings) until one is chosen.
export function accentColor(o){
  if(/^#[\da-f]{6}$/i.test(o.mvAccent||''))return o.mvAccent;
  return '#ff4f8b';
}
