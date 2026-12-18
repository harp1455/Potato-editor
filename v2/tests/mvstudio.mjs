import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STUDIO, recipeValue, captureParts, applyParts, FONT_PRESETS, textPhase } from '../src/core/mvstudio.js';
import { customLayout, textLayout, graphemes } from '../src/core/mvline.js';
test('부분 프리셋이 기존 글자 내용·키·색이나 다른 장면 값을 건드리지 않는다',()=>{
  const scene={mediaId:'a',dur:2,keys:[{t:1,x:99}],mvCam:[{t:0,x:5}],mvLook:'mono'};
  const layer={text:'가사 詞',x:10,t0:.2,dur:1.5,keys:[{t:1,x:20}],color:'#ab2233',ain:{n:'rollIn',d:.4}};
  const before=structuredClone({scene,layer});
  const p=recipeValue(STUDIO[0]);
  assert.equal(applyParts(p,scene,layer,new Set(['face','color'])),true);
  assert.equal(layer.mvWeight,700);assert.equal(scene.mvGrade.look,'gray');
  assert.deepEqual(scene.mvCam,before.scene.mvCam);assert.equal(scene.mvLook,undefined);
  for (const k of Object.keys(before.layer)) assert.deepEqual(layer[k],before.layer[k]);
  assert.equal(applyParts(p,scene,layer,new Set()),false);
});
test('전체와 저장한 프리셋은 독립적인 사본, 문구·원본·개별 키 미복사',()=>{
  const scene={mediaId:'a'}, layer={text:'가사',dur:1.3,keys:[{t:1,x:20}]};
  const p=recipeValue(STUDIO[1]);applyParts(p,scene,layer,new Set(['camera','color','ink','layout','motion','face','frame']));
  assert.equal(layer.mvPattern,'hatch');assert.equal(layer.text,'가사');assert.equal(scene.mediaId,'a');
  const mine=captureParts(scene,layer);
  assert.equal(mine.text.text,undefined);assert.equal(mine.scene.mediaId,undefined);
  scene.mvCam[0].x=17;layer.ain.d=5;
  assert.notEqual(p.scene.mvCam[0].x,17);assert.notEqual(mine.scene.mvCam[0].x,17);assert.notEqual(mine.text.ain.d,5);
  assert.equal(FONT_PRESETS.length,6);
});
test('세로 글자의 열 방향, 한일 글자·조합 문자, 가로 자간',()=>{
  const fs=100,pad=20,measure=()=>100;
  const p=textLayout({mvFlow:'vertical',mvSpacing:.1},'가나\n日本',fs,pad,measure);
  assert.deepEqual(p.list.map(q=>q.ch),['가','나','日','本']);
  assert.ok(p.list[0].x>p.list[2].x&&p.list[1].y>p.list[0].y);
  assert.deepEqual(graphemes('e\u0301🇰🇷'),['é','🇰🇷']);
  assert.equal(customLayout({mvFlow:'horizontal'}),false);
  const h=textLayout({mvSpacing:.2},'日本',fs,pad,measure);
  assert.equal(h.list[1].x-h.list[0].x,120);
  assert.ok(textLayout({mvFlow:'vertical'},'가'.repeat(3000),fs,pad,measure).H<=8192);
});

test('프레임 단위 동작: 간격 고정, 짧은 채움은 시작 프레임부터 정확한 길이만 적용',()=>{
  const l={mvFill:0,mvPattern:'hatch',mvInkBeat:true,mvCadence:3,mvBeatAt:7,mvBeatFrames:2};
  for(const fps of [24,30,60]){
    assert.equal(textPhase(l,6.99/fps,fps).ink,l);
    const p=textPhase(l,7/fps,fps);assert.equal(p.age,6/fps);assert.equal(p.ink.mvFill,1);assert.equal(p.ink.mvPattern,'');
    assert.equal(textPhase(l,8.9/fps,fps).ink.mvFill,1);assert.equal(textPhase(l,9/fps,fps).ink,l);
  }
});
