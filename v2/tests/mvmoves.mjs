import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CUES,cueAt,cueBox,cueLength,rateForBeats,letterAt} from '../src/core/mvbeats.js';
import * as M from '../src/core/mvmoves.js';
const near=(a,b,e=1e-3)=>assert.ok(Math.abs(a-b)<e,[a,b].join('/'));
import {MOVES,ENDS,ORDERS,rank,maxRank,moveLength,letterMove,punchScale,beatScale,stampScale,strobeOn} from '../src/core/mvmoves.js';
const close=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,[a,b].join('/'));
test('새 연출은 이름이 겹치지 않고 목록 끝에 이어진다',()=>{
 assert.equal(MOVES.length,47);assert.equal(CUES.length,60);
 assert.equal(new Set(CUES.map(r=>r[0])).size,CUES.length);
 for(const r of CUES){assert.equal(r.length,6);assert.ok(['text','image','both'].includes(r[3]));assert.match(r[5],/^[apcsoLS]*$/);}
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

test('고화질 원본에서 잰 값이 그대로 들어 있다', () => {
  // 笑止千万 (clip 2 f612–635): onsets 0,4,6,10,12 and a slide that still moves 18 frames in.
  assert.deepEqual([0, 1, 2, 3, 4].map(M.stairsOnset), [0, 4, 6, 10, 12]);
  near(M.stairsDrop(0), -.22); near(M.stairsDrop(2), -.125); near(M.stairsDrop(8), -.047);
  assert.ok(M.stairsDrop(17) < M.stairsDrop(18));
  // そう (f528–543): 468 px → 606 px from the middle.
  near(1 - .228 * M.spreadLeft(0), 468 / 606, .004); near(M.spreadLeft(2), .418);
  // collapse (f406–416): 339 → 181 px tall.
  near(M.squashY(0), 339 / 181, .002); near(M.squashY(2), 238 / 181, .002); near(M.squashY(8), 1);
  // 第六感 (clip 1): pops at 1.5×, leaves faster and faster.
  near(M.popSize(0), 1.5); near(M.popSize(2), 1.1);
  assert.ok(M.leaveRise(0) - M.leaveRise(1) > M.leaveRise(6) - M.leaveRise(7));
  // write-on (f730–750) pauses between strokes, then ends full.
  near(M.brushInk(4), M.brushInk(6)); near(M.brushInk(20), 1);
  // tall letters (clip 1 f332–364) keep spreading and rising.
  near(M.floatSpread(32), .083, .002); assert.ok(M.floatRise(400) > M.floatRise(399));
});

test('정지가 꼭 필요한 연출이 아니면 끝난 뒤에도 멈추지 않는다', async () => {
  const B = await import('../src/core/mvbeats.js');
  const geo = { cx: 640, cy: 360, hw: 200, hh: 40, rot: 0 };
  for (const row of B.CUES) {
    const o = { id: 'L1', mvCue: row[0], t0: 0, dur: 30 };
    if (row[3] !== 'image') o.text = '가나다라';
    const still = /[SL]/.test(row[5]);
    let stops = 0, prev = null;
    for (let fr = 0; fr <= 24 * 12; fr++) {
      const sec = 8 + fr / 24, cue = B.cueAt(o, sec, 24);
      assert.equal(cue.live, still ? 0 : 1, row[0]);
      const b = B.alive(geo, cue, 1280, 720), a = B.afterOf(cue) || {}, now = [b.cx, b.cy, b.hw, b.rot || 0, a.fan || 0, a.fy || 0];
      if (prev && now.every((v, i) => Math.abs(v - prev[i]) < 1e-9)) stops++;
      prev = now;
    }
    if (!still) assert.equal(stops, 0, row[0] + ' stood still');
  }
  // Nothing drifts while the cue itself is playing.
  const len = B.cueLength({ mvCue: 'glide' });
  assert.equal(B.afterOf(B.cueAt({ id: 'L1', text: '가', mvCue: 'glide', t0: 0, dur: 30 }, (len - 1) / 24, 24)), null);
  // The drift follows the cue's own last movement: glide was heading up and right, spread was opening, punch was shrinking.
  const at = (id, sec, more = {}) => B.afterOf(B.cueAt({ id: 'L1', text: '가나다', mvCue: id, t0: 0, dur: 30, ...more }, sec, 24));
  assert.ok(at('glide', 9).y < 0 && at('glide', 9).x > 0);
  assert.ok(at('drop', 9).y > 0, 'drop keeps sinking, not floating up');
  assert.ok(at('spread', 9).fan > 0 && at('converge', 9).fan < 0 && at('punch', 9).z < 0 && at('pop', 9).z > 0);
  assert.ok(at('marker', 9).x > 0 && at('settle', 9).x < 0);
  // small, one direction, a little slower every frame, never zero
  const c = B.cueAt({ id: 'L1', text: '가', mvCue: 'glide', t0: 0, dur: 30 }, 9, 24), b = B.alive(geo, c, 1280, 720);
  assert.ok(Math.abs(b.cx - 640) < 30 && b.cy < 360 && 360 - b.cy < .03 * 720 && b.hw === 200);
  let prevY = 1e9, prevV = 1e9;
  for (let fr = len + 1; fr < 24 * 20; fr++) {
    const y = B.alive(geo, B.cueAt({ id: 'L1', text: '가', mvCue: 'glide', t0: 0, dur: 30 }, fr / 24, 24), 1280, 720).cy;
    if (prevY < 1e9) { const v = prevY - y; assert.ok(v > 0 && v <= prevV + 1e-9, 'frame ' + fr); prevV = v; }
    prevY = y;
  }
  assert.deepEqual(B.alive(geo, B.cueAt({ id: 'L1', text: '가', mvCue: 'glide', t0: 0, dur: 30 }, 9, 24), 1280, 720), b);
  assert.equal(B.alive(geo, B.cueAt({ id: 'L1', text: '가', mvCue: 'glide', mvAlive: 0, t0: 0, dur: 30 }, 9, 24), 1280, 720), geo);
  assert.equal(B.cueAt({ id: 'L1', text: '가', mvCue: 'paper', t0: 0, dur: 30 }, 9, 24).live, 0);
  // repeating end modes start over, so they carry no drift
  assert.equal(at('spread', 9, { mvEnd: 'loop' }), null);
});

test('장면 단위로 잰 고급 연출 값', async () => {
  const H = await import('../src/core/mvhd.js');
  // cross (clip 2 f432–446): + at first, 27° one step later, × (45°) after 12 frames.
  near(H.crossAngle(0), 0); near(H.crossAngle(2), 27); near(H.crossAngle(12), 45);
  near(H.crossLeft(2), 84 / 212, .01);
  // chips (f470–499): 95 → 41 → 19 px above a 150 px chip.
  near(H.chipDrop(0), -.63); near(H.chipDrop(2), -.27); near(H.chipDrop(10), 0);
  // typebar (f308–328): 54 → 704 px.
  near(H.barWidth(0), 54 / 704); near(H.barWidth(.1), 140 / 704); near(H.barWidth(1), 1);
  // star: box 393 → 614 px, a 45° turn.
  near(H.starBox(0), .64); near(H.starTurn(18), 45);
  // mirror (clip 1 f224–262, every frame): pitch 232 → 180 px.
  near(H.mirrorPitch(0), 1.29); near(H.mirrorPitch(40), 1);
  // shift (clip 1 f529–532): 3.5, 7.5, 16, 51 px with 110 px letters, the last frame largest.
  assert.ok(H.shiftSplit(0) > 2.5 * H.shiftSplit(1));
  // the new cues know their own lengths and are listed once
  for (const r of H.HD) assert.ok(H.hdLength(r[0], 5) > 0, r[0]);
});

test('곡선 보간과 프레임 드랍', async () => {
  const C = await import('../src/core/mvcurve.js');
  const keys = [[0, 0], [2, 10], [4, 14], [8, 15]];
  for (const [x, y] of keys) near(C.curve(keys, x), y, 1e-9);           // passes every measured value
  let prev = -1; for (let f = 0; f <= 8; f += .25) { const v = C.curve(keys, f); assert.ok(v >= prev - 1e-9 && v <= 15 + 1e-9); prev = v; }   // no overshoot
  near(C.curve(keys, 1), 5.5, .8);
  near(C.curve([[0, 3], [4, 3], [6, 9]], 2), 3, 1e-9);                   // flat stays flat
  const o = { mvDrop: 2 };
  near(C.dropTime(o, 3 / 24), 2 / 24, 1e-9); near(C.dropTime(o, 4 / 24), 4 / 24, 1e-9); near(C.dropTime({}, 3 / 24), 3 / 24, 1e-9);
  const B = await import('../src/core/mvbeats.js');
  const a = B.cueAt({ text: '가', mvCue: 'stairs', mvDrop: 3, t0: 0, dur: 5 }, 4 / 24, 24), b = B.cueAt({ text: '가', mvCue: 'stairs', mvDrop: 3, t0: 0, dur: 5 }, 5 / 24, 24);
  assert.equal(a.f, b.f); assert.equal(a.f, 3);
});

test('남은 장면 연출 값', async () => {
  const H = await import('../src/core/mvhd.js');
  near(H.snapPitch(0), 1.85); near(H.snapPitch(2), 1.04); near(H.snapPitch(6), 1);
  near(H.underLength(0), .124); near(H.underLength(10), .712); near(H.underLength(38), 1);
  near(H.breathePitch(0), 1.6); near(H.breathePitch(6), .94); assert.ok(H.breathePitch(30) > H.breathePitch(20));   // keeps opening
  near(H.columnK(0), 1); near(H.stackK(2), .46); near(H.bendIn(1), .14); near(H.bendOut(0), 1);
  for (const id of ['lead', 'framestack', 'snap', 'underline', 'bend', 'halo', 'breathe']) assert.ok(H.hdIds.has(id), id);
});
