import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CUES,cueAt,cueBox,stars,badgeAt,letterAt,paperHeight,tapeWidth,remains,filmOffset} from '../src/core/mvbeats.js';
import {applyParts,captureParts,recipeValue,STUDIO} from '../src/core/mvstudio.js';
import {MOVES} from '../src/core/mvmoves.js';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,[a,b].join('/'));
const layer={text:'달빛',mvCue:'badge',t0:0};
test('24,30,60fps 실제 초 기준 연속값과 즉시 교체가 일치한다',()=>{
 for(const hz of [24,30,60]){
  for(let i=0;i<hz*2;i++){
   const f=cueAt(layer,i/hz,hz).f;
   close(f,i*24/hz);
   assert.equal(badgeAt(f).stage,i*24<hz*18?0:i*24<hz*23?1:2);
  }
  const shifted={...layer,t0:61/24};
  for(let i=Math.ceil(shifted.t0*hz);i<5*hz;i++) close(cueAt(shifted,i/hz-shifted.t0,hz).f,i*24/hz-61);
 }
 close(cueAt({...layer,mvRate:200,mvDelay:6},.5,60).f,12);
 assert.equal(cueAt({text:'a',mvCue:'film'},0,24),null);
 assert.equal(cueAt({},0,24),null);
 // 검수 100: 이름 앞 번호('01 ·'~'03 ·')를 쓰는 대상(공통·글자·그림)으로 바꿨어요. 영상에서 따온 연출은 그대로 13개예요.
 assert.equal(CUES.length-MOVES.length,13);
 assert.ok(CUES.every(r=>/^(공통|글자|그림) · /.test(r[1])));
});
test('235912 · 고정 전경과 분리한 움직임, 가사 세 박자와 띠',()=>{
 const box={cx:640,cy:304,hw:100,hh:100};
 const at=f=>cueBox(box,{id:'glide',f,amount:1},1052,608);
 assert.deepEqual(cueBox(box,null,1052,608),box);
 close(at(20).cx-at(2).cx,-10);close(at(47).cx-at(2).cx,5);close(at(47).cy-at(2).cy,-33);
 for(const [i,f] of [0,10,18].entries()){
  assert.equal(letterAt('letters',i,3,f-.001).a,0);
  assert.equal(letterAt('letters',i,3,f).a,1);
 }
 close(paperHeight(0),1/3);close(paperHeight(4),.7);close(paperHeight(18),1);
});
test('235917 · 별, 개별 글자, 획 소멸과 필름이 각자 시간에 맞는다',()=>{
 close(stars(0).angle,-47.8);close(stars(12).scale,1);close(stars(13).x,207.4);close(stars(37).x,150.5);
 close(letterAt('settle',0,3,0).z,96/27);
 assert.equal(letterAt('settle',1,3,1).a,0);close(letterAt('settle',1,3,2).z,96/27);
 close(remains(32),216/693);close(remains(40),0);
 close(tapeWidth(8),214/404);close(filmOffset(16),555/608);
});
test('235925 · 글자판의 3·1 간격, 두 방향의 합류, 도형과 문자 분리',()=>{
 for(const [i,t] of [0,3,4,7,8,11,12,15,16].entries()){
   assert.equal(letterAt('tiles',i,9,t-.1).a,0);
   assert.equal(letterAt('tiles',i,9,t).a,1);
 }
 assert.ok(letterAt('duet',0,2,0).y<0&&letterAt('duet',1,2,0).y>0);
 close(letterAt('duet',0,2,14).sy,1);close(badgeAt(24).angle,18);close(badgeAt(43).angle,45);
 assert.equal(badgeAt(22.99).stage,1);assert.equal(badgeAt(23).stage,2);
});
test('기존 조합의 다른 부분만 적용할 때 새 연출·키·원문은 유지한다',()=>{
 const a={...layer,keys:[{x:32,t:.5}],mvRate:135,mvDelay:1,mvPaper:'#322444'};
 const saved=captureParts(null,a),old=structuredClone(a);
 applyParts(recipeValue(STUDIO[0]),null,a,new Set(['face']));
 for(const k of Object.keys(old))assert.deepEqual(a[k],old[k]);
 applyParts(recipeValue(STUDIO[0]),null,a,new Set(['motion']));
 assert.equal(a.mvCue,undefined);assert.equal(a.mvDelay,undefined);
 applyParts(saved,null,a,new Set(['motion']));
 for(const k of Object.keys(old))assert.deepEqual(a[k],old[k]);
 assert.equal(saved.text.text,undefined);
});

import {filmScale,dustDelay} from '../src/core/mvbeats.js';
test('필름은 되감김이나 정지 없이 축소하며 경계에서 속도가 이어진다',()=>{
 for(let i=1;i<=440;i++){
  const f=i/10;
  assert.ok(filmOffset(f)>filmOffset(f-.1));
  assert.ok(filmScale(f)<=filmScale(f-.1));
 }
 for(const f of [6,11,16,19,23,26,30,34,39]){
  close(filmOffset(f+.001)-filmOffset(f),filmOffset(f)-filmOffset(f-.001));
 }
 close(filmScale(34),.758);
});
test('획의 점등, 두 글자의 수렴, 빛의 세로 확대는 소수 프레임에서도 이어진다',()=>{
 const first=[0,1,2,3,4,5,6,7].find(i=>dustDelay(i,8)===0);
 assert.ok(letterAt('dust',first,8,.7).a>letterAt('dust',first,8,.3).a);
 assert.deepEqual([0,1,2,3,4,5,6,7].map(i=>Math.round(dustDelay(i,8)*7/11)).sort(),[0,1,2,3,4,5,6,7]);
 assert.notDeepEqual([0,1,2,3,4,5,6,7].map(i=>dustDelay(i,8)),[0,1,2,3,4,5,6,7].map(i=>i*11/7));
 for(let i=0;i<8;i++){close(letterAt('dust',i,8,15).a,1);assert.equal(dustDelay(i,8),dustDelay(i,8));}
 for(let i=0;i<2;i++){
   assert.ok(letterAt('duet',i,2,15.5).z<letterAt('duet',i,2,15).z);
   close(letterAt('duet',i,2,18).a,0);
 }
 const height=f=>cueBox({hh:353,cy:0},{id:'bloom',amount:1,f},1052,608).hh;
 close(height(0),188);close(height(2),277);close(height(26),353);
 assert.ok(height(1.2)>188&&height(1.2)<height(1.8));
});
