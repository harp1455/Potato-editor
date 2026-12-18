// Scene/lyric bundles are values, not live links. Applying never changes the user's text, source images, position or time.
import { shot } from './mvcamera.js';
export const FONT_PRESETS = [
  ['krSerif','한국어 · 여백 있는 명조','"Noto Serif KR", "Noto Serif CJK KR", "Nanum Myeongjo", "Batang", "AppleMyungjo", "Noto Serif CJK JP", serif',500],
  ['jpSerif','일본어 · 선명한 명조','"Noto Serif JP", "Noto Serif CJK JP", "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif CJK KR", "Batang", serif',700],
  ['krSans','한국어 · 단단한 고딕','"Pretendard", "Noto Sans KR", "Noto Sans CJK KR", "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK JP", sans-serif',800],
  ['jpSans','일본어 · 굵은 고딕','"Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", "Hiragino Kaku Gothic ProN", "Noto Sans CJK KR", "Malgun Gothic", sans-serif',900],
  ['latinSerif','라틴 · 판화풍 세리프','"Georgia", "Times New Roman", "Noto Serif CJK JP", "Noto Serif CJK KR", "Batang", serif',700],
  ['mono','라틴 · 고정폭 크레딧','"Cascadia Mono", "Menlo", "Consolas", "Noto Sans Mono CJK KR", "Noto Sans Mono CJK JP", "Malgun Gothic", monospace',500],
];
export const FONT_GROUP = ['font','mvWeight'];
export const PARTS = [
  ['camera','카메라'],['color','색감'],['frame','화면 장식'],['face','글꼴·굵기'],['layout','글자 방향·간격'],['ink','채움·외곽선·후광'],['motion','글자 움직임'],
];
export const SCENE_PARTS = { camera:['mvCam'], color:['mvLook','mvGrade'], frame:['mvFrame'] };
export const TEXT_PARTS = { face:FONT_GROUP, layout:['mvFlow','mvSpacing','mvLeading'], ink:['color','sw','sc','glow','glowColor','mvFill','mvPattern','box','boxColor','boxA'], motion:['ain','aloop','aout','gap','per','tfx','order','mvCadence','mvInkBeat','mvBeatAt','mvBeatFrames','mvCue','mvRate','mvDelay','mvAmount','mvPaper','mvEnd','mvRest','mvOrder','mvStep','mvAccent','mvAlive','mvDrop'] };
export const FRAME_KINDS = [['','없음'],['etch','판화 테두리'],['card','네 모서리 눈금'],['diptych','두 패널 매트'],['dots','망점 포인트']];
export const STUDIO = [
  { id:'paper', name:'판화와 세로 가사', note:'고정 장식 속으로 위로 이동하는 화면. 세로 명조가 글자별로 들어옵니다.',
    camera:()=>[{t:0,x:0,y:8,z:22,roll:0},{t:.28,x:0,y:2,z:19,roll:0,e:'out'},{t:.82,x:0,y:-7,z:23,roll:0,e:'linear'},{t:1,x:0,y:-7,z:23,roll:0,e:'hold'}],
    grade:{look:'gray',amount:.9,tone:'#668098'}, frame:{kind:'etch',color:'#f5f4df',amount:.95,margin:4},
    face:'jpSerif', type:{mvFlow:'vertical',mvSpacing:.04,mvLeading:1.25,mvFill:.85,mvCadence:2,sw:2,sc:'#e9e9d8',per:'each',gap:.09,ain:{n:'fadeInUp',d:.23}}},
  { id:'outline', name:'윤곽 스냅', note:'짧은 컷처럼 갑자기 조여지는 구도. 빈 윤곽 글자와 망점으로 박자를 잡습니다.',
    camera:()=>[{t:0,x:0,y:0,z:9,roll:0},{t:.21,x:-4,y:-2,z:29,roll:2,e:'hold'},{t:.37,x:-3,y:-1,z:23,roll:0,e:'out'},{t:.76,x:3,y:1,z:31,roll:-2,e:'hold'},{t:1,x:3,y:1,z:22,roll:0,e:'out'}],
    grade:{look:'charcoal',amount:.74,tone:'#6d8995'}, frame:{kind:'dots',color:'#ec2246',amount:.85,margin:12},
    face:'latinSerif',type:{mvFlow:'horizontal',mvSpacing:-.05,mvLeading:1.25,mvFill:.1,mvPattern:'hatch',mvCadence:3,mvInkBeat:true,mvBeatAt:7,mvBeatFrames:6,sw:3,sc:'#faf7ed',ain:{n:'zoomIn',d:.12},aout:{n:'fadeOut',d:.18}}},
  { id:'duplex', name:'두 패널과 교차 활자', note:'세로 이음선과 두 색면 위, 딱 붙는 타이포와 가로 시차.',
    camera:()=>[{t:0,x:-7,y:0,z:17,roll:0},{t:.42,x:5,y:0,z:21,roll:0,e:'out'},{t:.64,x:5,y:0,z:21,roll:0,e:'hold'},{t:1,x:-2,y:-1,z:18,roll:0,e:'in'}],
    grade:{look:'split',amount:.82,tone:'#e23a82',other:'#229d8c'},frame:{kind:'diptych',color:'#251326',amount:.93,margin:4},
    face:'krSans',type:{mvFlow:'horizontal',mvSpacing:.06,mvLeading:1.08,sw:0,per:'each',gap:.042,ain:{n:'fadeInLeft',d:.22}}},
  { id:'spotlight', name:'암전 직전', note:'느린 전진과 광원 한 점, 퍼졌다 좁아지는 명조.',
    camera:()=>shot('push'),
    grade:{look:'iris',amount:.83,tone:'#211236',radius:19},frame:{kind:'card',color:'#f6dcea',amount:.7,margin:8},
    face:'krSerif',type:{mvFlow:'horizontal',mvSpacing:.17,mvLeading:1.3,sw:0,glow:9,glowColor:'#e3b7ff',per:'blur',gap:.06,aout:{n:'fadeOut',d:.5}}},
  { id:'margin', name:'정지와 여백', note:'쉬는 박자에 쓰는 고정된 모서리와 작은 고정폭 글자.',
    camera:()=>shot('still'),
    grade:{look:'gray',amount:.43,tone:'#b19587'}, frame:{kind:'card',color:'#fff2db',amount:.66,margin:6},
    face:'mono',type:{mvFlow:'horizontal',mvSpacing:.14,mvLeading:1.25,sw:0,per:'type',gap:.055}},
];
export const GRADE_KINDS = [['','없음'],['gray','흑백 · 옅은 틴트'],['charcoal','먹빛 대비'],['split','두 색 분할'],['iris','중심 광원']];
const copy = v => JSON.parse(JSON.stringify(v));
const take = (src, keys) => Object.fromEntries(keys.filter(k=>src[k]!=null).map(k=>[k,copy(src[k])]));
export function recipeValue(recipe) {
  const row = FONT_PRESETS.find(x=>x[0]===recipe.face);
  return { scene: {mvCam:recipe.camera(), mvGrade:recipe.grade, mvFrame:recipe.frame},
    text:{ color:'#fff9ef',...recipe.type,font:row[2],mvWeight:row[3] } };
}
export function captureParts(scene, text) {
  return { scene:scene ? take(scene,Object.values(SCENE_PARTS).flat()) : null,
    text:text ? take(text,Object.values(TEXT_PARTS).flat()) : null };
}
// Only enabled categories are replaced. A missing field in that category restores its neutral value.
export function applyParts(recipe, scene, text, parts) {
  let changed = false;
  for (const [target, group, values] of [[scene, SCENE_PARTS, recipe.scene],[text,TEXT_PARTS,recipe.text]]) {
    if (!target || !values) continue;
    for (const [part, keys] of Object.entries(group)) if (parts.has(part)) {
      changed = true;
      for (const k of keys) if (values[k]==null) delete target[k]; else target[k]=copy(values[k]);
    }
  }
  return changed;
}

const clip01 = (x,d) => Number.isFinite(x)?Math.max(0,Math.min(1,x)):d;
const pc = (p,d=5) => Number.isFinite(p)?Math.max(1,Math.min(20,p))/100:d/100;
const color = (value,otherwise) => /^#[\da-f]{6}$/i.test(value || '')?value:otherwise;
export function paintGrade(g, grade, w, h) {
  if (!grade?.look) return;
  const n=clip01(grade.amount,1), c=color(grade.tone,'#222030');
  g.save();
  const coat=(paint,op,a=n)=>{g.globalCompositeOperation=op;g.globalAlpha=a;g.fillStyle=paint;g.fillRect(0,0,w,h)};
  if (grade.look==='gray'||grade.look==='charcoal') {
    coat('#000000','saturation'); if(grade.look==='charcoal')coat('#494955','multiply',n*.55);
    coat(c,'soft-light',n*.47);
  } else if(grade.look==='split') {
    const x=w*clip01(grade.split,.5), mix=w*.065;
    const v=g.createLinearGradient(0,0,w,0);
    v.addColorStop(Math.max(0,(x-mix)/w),c);v.addColorStop(Math.min(1,(x+mix)/w),color(grade.other,'#1eae8e'));
    coat(v,'color');
  } else if(grade.look==='iris') {
    g.translate(w*.5,h*.5);g.scale(w,h);const radius=pc(grade.radius || 10)*1.7;
    const v=g.createRadialGradient(0,0,radius,0,0,.68);
    v.addColorStop(0,c+'00');v.addColorStop(1,c);
    g.globalAlpha=n;g.fillStyle=v;g.fillRect(-.5,-.5,1,1);
  }
  g.restore();
}
// Screen space; no scene/camera transforms. All shapes are original vector paths.
export function paintFrame(g, style, w, h) {
  if (!style?.kind) return;
  const d=Math.min(w,h), m=d*pc(style.margin), l=d*.08;
  g.save();
  g.globalAlpha=clip01(style.amount,1);g.strokeStyle=g.fillStyle=color(style.color,'#ffffff');g.lineWidth=Math.max(1,d*.0024);
  if(style.kind==='etch'||style.kind==='card'){
    if(style.kind==='etch') {
      g.strokeRect(m,m,w-2*m,h-2*m);
      g.globalAlpha*=.6;g.lineWidth*=.54;
      g.strokeRect(m+d*.007,m+d*.007,w-2*m-d*.014,h-2*m-d*.014);
    }
    for(const [x,y,sx,sy] of [[m,m,1,1],[w-m,m,-1,1],[m,h-m,1,-1],[w-m,h-m,-1,-1]]){
      g.save();g.translate(x,y);g.scale(sx,sy);g.beginPath();g.moveTo(0,l);g.lineTo(0,0);g.lineTo(l,0);
      if(style.kind==='etch'){
        g.moveTo(l*.02,l*.85);g.bezierCurveTo(l*.04,l*.12,l*.89,l*.4,l*.81,l*.09);g.bezierCurveTo(l*.65,-l*.24,l*.38,l*.55,l*.7,l*.38);
        g.moveTo(l*.85,l*.02);g.bezierCurveTo(l*.12,l*.04,l*.4,l*.89,l*.09,l*.81);g.bezierCurveTo(-l*.24,l*.65,l*.55,l*.38,l*.38,l*.7);
      }else {g.moveTo(l*.13,l*.51);g.lineTo(l*.13,l*.12);g.lineTo(l*.51,l*.12);}
      g.stroke();g.restore();
    }
  }else if(style.kind==='diptych'){
    g.fillRect(w*.5-m*.25,0,m*.5,h);
    g.fillRect(0,0,w,m*.32);g.fillRect(0,h-m*.32,w,m*.32);
  }else if(style.kind==='dots'){
    const r=d*.0095, x=w*(1-pc(style.margin,10))-.125*d, y=h*.52;
    for(let i=-7;i<=7;i++)for(let j=-7;j<=7;j++){
      const v=Math.hypot(i,j);if(v>7)continue;
      g.beginPath();g.arc(x+i*r*2,y+j*r*2,r*(1-v*.092),0,Math.PI*2);g.fill();
    }
  }
  g.restore();
}

// Use the project frame rate, not device refresh rate or an export's resampling rate.
export function textPhase(layer, seconds, fps) {
  const frame = Math.max(0, Math.floor(seconds * fps + 1e-6));
  const grid = Math.max(1, Math.round(layer.mvCadence || 1));
  const age = grid > 1 ? Math.floor(frame / grid)*grid/fps : seconds;
  const at = layer.mvBeatAt ?? 6, span = layer.mvBeatFrames ?? 8;
  if(!layer.mvInkBeat || frame<at || frame>=at+span) return {age,ink:layer};
  return {age,ink:{...layer,mvFill:1,mvPattern:''}};
}
