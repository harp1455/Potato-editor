import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CUES,cueAt,cueBox,cueLength,rateForBeats,letterAt} from '../src/core/mvbeats.js';
import {MOVES,ENDS,ORDERS,rank,maxRank,moveLength,letterMove,punchScale,beatScale,stampScale,strobeOn} from '../src/core/mvmoves.js';
const close=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,[a,b].join('/'));
test('새 연출은 이름이 겹치지 않고 목록 끝에 이어진다',()=>{
 assert.equal(MOVES.length,22);assert.equal(CUES.length,35);
 assert.equal(new Set(CUES.map(r=>r[0])).size,CUES.length);
 for(const r of CUES){assert.equal(r.length,6);assert.ok(['text','image','both'].includes(r[3]));assert.match(r[5],/^[apcsoL]*$/);}
});
test('글자 순서는 빠짐없이 한 번씩, 마지막 자리와 길이가 맞는다',()=>{
 for(const [mode] of ORDERS)for(const n of [1,2,5,8,13]){
  const all=Array.from({length:n},(_,i)=>rank(i,n,mode));
  assert.equal(Math.max(...all),maxRank(n,mode));assert.equal(Math.min(...all),0);
  if(!mode||mode==='back'||mode==='random')assert.equal(new Set(all).size,n);
 }
 assert.deepEqual([0,1,2,3,4].map(i=>rank(i,5,'center')),[2,1,0,1,2]);
 assert.deepEqual([0,1,2,3,4].map(i=>rank(i,5,'edges')),[0,1,2,1,0]);
 assert.deepEqual(Array.from({length:9},(_,i)=>rank(i,9,'random')),Array.from({length:9},(_,i)=>rank(i,9,'random')));
 close(moveLength('rise',8),1.2*7+10);close(moveLength('rise',8,2),2.4*7+10);close(moveLength('rise',8,1,'center'),1.2*3+10);
 close(cueLength({mvCue:'type',text:'가 나\n다'}),2*2+20);assert.equal(cueLength({mvCue:'film'}),45);
});
test('글자 연출은 끝에서 제자리·제 크기로 돌아온다',()=>{
 for(const id of ['rise','type','pop','drop','flip','swing','gather'])for(let i=0;i<6;i++){
  const v=letterMove(id,i,i,6,moveLength(id,6)+40);
  close(v.a,1);close(v.z??1,1,2e-3);close(v.sx??1,1,2e-3);close(v.sy??1,1,2e-3);
  close(v.y||0,0,2e-3);close(v.x||0,0,2e-3);close(v.angle||0,0,.2);close(v.lift||0,0);close(v.spread||0,0);
  assert.ok(letterMove(id,i,i,6,i*(moveLength(id,2)-moveLength(id,1))-.01).a<1);
 }
 assert.equal(letterMove('type',3,3,6,5.99).a,0);assert.equal(letterMove('type',3,3,6,6).a,1);
});
test('소수 프레임에서도 이어지고, 되풀이 동작은 주기가 정확하다',()=>{
 for(let i=1;i<200;i++){const f=i/10;assert.ok(Math.abs(punchScale(f)-punchScale(f-.1))<.03);assert.ok(Math.abs(letterMove('drop',0,0,3,f).y-letterMove('drop',0,0,3,f-.1).y)<.08);}
 close(punchScale(60),1);close(stampScale(60),1);close(stampScale(5),1.055);
 close(beatScale(3),beatScale(15));close(beatScale(0),1.085);
 for(const f of [0,5.5,17])for(let i=0;i<4;i++){close(letterMove('wave',i,i,4,f).y,letterMove('wave',i,i,4,f+24).y);}
 assert.deepEqual(letterMove('jitter',2,2,4,6),letterMove('jitter',2,2,4,8.9));
 assert.notDeepEqual(letterMove('jitter',2,2,4,6),letterMove('jitter',2,2,4,9));
 assert.equal(strobeOn(1),false);assert.equal(strobeOn(14),true);assert.equal(strobeOn(99),true);
 const box={cx:100,cy:100,hw:50,hh:20,rot:0};
 close(cueBox(box,{id:'drift',f:0,amount:1},1000,600).cx,100);
 close(cueBox(box,{id:'beat',f:0,amount:1},1000,600).hw,50*1.085);
 close(cueBox(box,{id:'polaroid',f:90,amount:1},1000,600).cy,100,1e-3);
 assert.deepEqual(cueBox(box,{id:'rise',f:3,amount:1},1000,600),box);
});
test('끝 처리: 거꾸로 나가기·나갈 때만·반복·왕복이 같은 시계를 쓴다',()=>{
 const o={text:'달빛',mvCue:'punch',t0:0,dur:4};
 const at=(extra,sec,hz=24)=>cueAt({...o,...extra},sec,hz).f;
 close(at({},3),72);
 close(at({mvEnd:'mirror'},.25),6);close(at({mvEnd:'mirror'},3.75),6);close(at({mvEnd:'mirror'},2),48);
 close(at({mvEnd:'exit'},0),12);close(at({mvEnd:'exit'},3.75),6);close(at({mvEnd:'exit'},4-1/24),1);
 close(at({mvEnd:'loop'},1),0);close(at({mvEnd:'loop'},1.25),6);close(at({mvEnd:'loop'},.75),12);
 close(at({mvEnd:'loop',mvRest:0},.75),6);
 close(at({mvEnd:'bounce'},.5),12);close(at({mvEnd:'bounce'},1.25),6);close(at({mvEnd:'bounce'},1.75),0);close(at({mvEnd:'bounce'},2.25),6);
 close(at({mvEnd:'mirror',mvRate:200},3.75),12);
 assert.ok(at({mvEnd:'mirror',mvDelay:6},.1)<0);
 for(const hz of [30,60])close(at({mvEnd:'mirror'},3.5,hz),12);
 // 끝없이 이어지는 동작은 끝 처리와 무관
 close(cueAt({...o,mvCue:'beat',mvEnd:'loop'},3,24).f,72);
 assert.equal(ENDS.length,5);
});
test('박자 맞추기: 한 번 도는 길이가 박 수와 같아진다',()=>{
 assert.equal(rateForBeats({mvCue:'beat'},120,1),100);
 assert.equal(rateForBeats({mvCue:'beat'},150,1),125);
 assert.equal(rateForBeats({mvCue:'wave',text:'a'},120,2),100);
 assert.equal(rateForBeats({mvCue:'punch'},120,1),100);
 assert.equal(rateForBeats({mvCue:'punch',mvEnd:'loop'},120,2),100);
 assert.equal(rateForBeats({mvCue:'punch'},0,1),100);
});
test('예전 13종은 글자 순서를 고르지 않으면 그대로다',()=>{
 for(let i=0;i<9;i++)assert.equal(rank(i,9,undefined),i);
 assert.equal(letterAt('tiles',3,9,7).a,1);
});
