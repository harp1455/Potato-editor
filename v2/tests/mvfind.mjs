// MV 꾸미기 모음의 묶음·찾기·즐겨찾기 목록 (그리기 없음). node --test tests/mvfind.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUES } from '../src/core/mvbeats.js';
import { TABS, KIND, cueKnown, cueTags, cueWords, lookTags, lookWords, norm, cho, matches, search, inTab, listed, toggleIn, pushRecent, FAV_MAX, RECENT_MAX } from '../src/core/mvfind.js';

const before = JSON.stringify(CUES);
const item = r => ({ key: 'cue:' + r[0], kind: 'cue', id: r[0], name: r[1], note: r[4], tags: cueTags(r), words: cueWords(r[0]), row: r });
const items = CUES.map(item);

test('연출 60가지 모두 묶음표가 있고, 모두 프레임 연출 말고도 한 묶음 이상에 들어가요', () => {
  assert.equal(CUES.length, 60);
  const ids = CUES.map(r => r[0]);
  assert.deepEqual(ids.filter(id => !cueKnown(id)), []);
  for (const it of items) {
    assert.ok(inTab(it, 'cue') && inTab(it, 'all'), it.id);
    assert.ok(['in', 'out', 'live', 'shape', 'pic'].some(t => inTab(it, t)), it.id + ' 은 어느 묶음에도 없어요');
    assert.ok(it.words.length > 3, it.id + ' 찾는 말');
  }
});
test('잔움직임은 끝없는 연출(L), 그림·화면은 글자 전용이 아닌 연출과 같아요', () => {
  for (const r of CUES) {
    const t = cueTags(r);
    assert.equal(t.includes('live'), r[5].includes('L'), r[0]);
    assert.equal(t.includes('pic'), r[3] !== 'text', r[0]);
  }
  const live = items.filter(it => inTab(it, 'live')).map(it => it.id).sort();
  assert.deepEqual(live, ['beat', 'drift', 'float', 'jitter', 'wave']);
  assert.ok(inTab(items.find(i => i.id === 'popleave'), 'out') && inTab(items.find(i => i.id === 'nibble'), 'out'));
  assert.ok(!inTab(items.find(i => i.id === 'wave'), 'in'));
  assert.ok(inTab(items.find(i => i.id === 'marker'), 'shape') && inTab(items.find(i => i.id === 'tape'), 'shape'));
});
test('묶음표는 연출 표를 바꾸지 않아요 (값·순서 그대로)', () => {
  assert.equal(JSON.stringify(CUES), before);
});
test('찾기: 띄어쓰기·가운뎃점 무시, 여러 낱말은 모두, 자음만 적으면 첫소리로', () => {
  const names = q => search(items, q).map(it => it.id);
  assert.equal(norm(' 글자 · 통통 '), '글자통통');
  assert.equal(cho('통통 튀어'), 'ㅌㅌ ㅌㅇ');
  assert.ok(names('튀어나오기').includes('pop') && names('튀어나오기').includes('popleave'));
  assert.equal(names('튀어나오기')[0], 'pop');   // 이름에 든 것이 먼저
  assert.ok(names('통통튀어').includes('pop'));
  assert.ok(names('ㅌㅌ').includes('pop'));
  assert.ok(names('띠 타자').includes('typebar') && names('띠 타자').every(id => matches(items.find(i => i.id === id), '띠') && matches(items.find(i => i.id === id), '타자')));
  assert.ok(names('형광펜').includes('marker'));
  assert.ok(names('잔움직임').includes('wave'));   // 묶음 이름으로도
  assert.ok(names('연출').length === 60);   // 종류 이름으로도
  assert.deepEqual(names('없는말xyz'), []);
  assert.equal(search(items, '').length, 60);
  assert.ok(matches(items[0], '   '));
});
test('끈 칸은 찾기·전체에 안 나오고 그 묶음에만 나와요', () => {
  const off = { key: 'cue:', kind: 'cue', id: '', name: '끔 · 기존 움직임', off: true };
  assert.ok(inTab(off, 'cue') && !inTab(off, 'all') && !inTab(off, 'in'));
  assert.deepEqual(search([off, ...items], '끔'), []);
  const shotOff = { key: 'shot:', kind: 'shot', id: '', name: '카메라 경로 없음', off: true };
  assert.ok(inTab(shotOff, 'cam') && !inTab(shotOff, 'fav'));
});
test('빠른 꾸미기·내 꾸밈 묶음은 담긴 값으로 정해요', () => {
  assert.deepEqual(lookTags({ ain: ['rollIn', .8], aout: ['hinge', 1.6] }).sort(), ['in', 'out']);
  assert.deepEqual(lookTags({ aout: ['fadeOut', .3] }), []);
  assert.deepEqual(lookTags({ per: 'each', tfx: 'wave' }).sort(), ['in', 'live']);
  assert.deepEqual(lookTags({ box: true }), ['shape']);
  assert.deepEqual(lookTags({ ain: { n: 'zoomIn', d: .5 }, aloop: { n: 'pulse', d: 1 } }).sort(), ['in', 'live']);
  assert.ok(lookWords({ tfx: 'neon', glow: 20 }).includes('네온'));
  const pre = { key: 'pre:네온 사인', kind: 'pre', id: '네온 사인', name: '네온 사인', tags: ['in', 'live'], words: lookWords({ tfx: 'neon' }) };
  assert.ok(inTab(pre, 'look') && inTab(pre, 'live') && !inTab(pre, 'cue'));
  const mine = { key: 'mine:a', kind: 'mine', id: 'a', name: '빨간 네온', tags: [] }, myp = { key: 'studio:b', kind: 'studio', id: 'b', name: '내 MV', my: true }, sp = { key: 'studio:paper', kind: 'studio', id: 'paper', name: '판화' };
  assert.ok(inTab(mine, 'mine') && inTab(myp, 'mine') && !inTab(sp, 'mine') && inTab(sp, 'studio'));
  assert.ok(matches(mine, '내 꾸밈'));   // 종류 이름
  assert.ok(KIND.cue && KIND.shot && TABS.length === 14 && TABS.some(t => t[0] === 'cue' && t[1] === '프레임 연출'));
});
test('즐겨찾기·최근: 새것이 앞, 같은 것은 한 번만, 개수 제한, 없어진 것은 빼요', () => {
  let f = toggleIn([], 'cue:pop'); f = toggleIn(f, 'cue:wave');
  assert.deepEqual(f, ['cue:wave', 'cue:pop']);
  assert.deepEqual(toggleIn(f, 'cue:pop'), ['cue:wave']);
  assert.deepEqual(toggleIn(undefined, 'a'), ['a']);
  let r = []; for (const k of ['a', 'b', 'a', 'c']) r = pushRecent(r, k);
  assert.deepEqual(r, ['c', 'a', 'b']);
  let many = []; for (let i = 0; i < 40; i++) many = pushRecent(many, 'k' + i);
  assert.equal(many.length, RECENT_MAX); assert.equal(many[0], 'k39');
  let fav = []; for (let i = 0; i < FAV_MAX + 5; i++) fav = toggleIn(fav, 'k' + i);
  assert.equal(fav.length, FAV_MAX);
  assert.deepEqual(listed(items, ['cue:wave', 'mine:지운것', 'cue:pop']).map(i => i.id), ['wave', 'pop']);
  assert.deepEqual(listed(items, null), []);
});
