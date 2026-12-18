// node --test tests/mvcamera.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHOTS, shot, cameraAt, cameraPoint, cameraSlice, projectPlane, planeOf, worldDelta } from '../src/core/mvcamera.js';

const box = { cx: 400, cy: 300, hw: 60, hh: 40, rot: 0 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' vs ' + b);

test('이전 작업과 고정된 글자는 카메라와 무관하고, 원점에서 깊이만 바꿔도 구도가 유지된다', () => {
  assert.equal(projectPlane(box, cameraAt(undefined, .3), 100, 800, 600), box);
  assert.equal(planeOf({ text: '' }), 0);
  assert.equal(planeOf({ mediaId: 'a' }), 100);
  assert.equal(planeOf({ text: 'TITLE', mvPlane: 70 }), 70);
  assert.equal(projectPlane(box, cameraAt(shot('arc'), .8), 0, 800, 600), box);
  for (const d of [70, 100, 150]) {
    const g = projectPlane(box, cameraAt(shot('still'), .3), d, 800, 600);
    for (const k in box) near(g[k], box[k]);
  }
});

test('전경 > 중경 > 배경 순으로 크게 이동·확대, 해상도가 달라도 같은 구도', () => {
  const c = cameraAt(shot('truck'), 1);
  const [fg, mid, bg] = [70, 100, 150].map(d => projectPlane(box, c, d, 800, 600));
  assert.ok(fg.cx < mid.cx && mid.cx < bg.cx && bg.cx < 400);
  assert.ok(fg.hw > mid.hw && mid.hw > bg.hw && bg.hw > 60);
  const hi = projectPlane({cx:800, cy:600, hw:120, hh:80, rot:0}, c, 70, 1600, 1200);
  near(hi.cx, fg.cx * 2); near(hi.hw, fg.hw * 2);
});

test('회전·전진 중에도 마우스로 끈 화면 거리만큼 정확히 이동한다', () => {
  for (const [id] of SHOTS) for (const t of [0, .04, .1, .27, .7, 1]) {
    const c = cameraAt(shot(id), t), g = projectPlane(box, c, 70, 800, 600);
    const [x, y] = worldDelta(g.view, 21, -40);
    const moved = projectPlane({ ...box, cx: box.cx + x, cy: box.cy + y }, c, 70, 800, 600);
    near(moved.cx - g.cx, 21); near(moved.cy - g.cy, -40);
  }
});

test('나누기 전후 곡선은 동일하고 편집은 서로 독립적이다', () => {
  for (const [id] of SHOTS) {
    const p = shot(id), l = cameraSlice(p, 0, .21), r = cameraSlice(p, .21, 1);
    for (let i = 0; i <= 100; i++) {
      const t = i / 100, before = cameraAt(p, t);
      const after = t < .21 ? cameraAt(l, t / .21) : cameraAt(r, (t - .21) / .79);
      for (const k of ['x', 'y', 'z', 'roll']) near(before[k], after[k]);
    }
    l[0].x = -123;
    assert.notEqual(l[0].x, r[0].x);
  }
});

test('카메라 점 삽입, 프레임 근처 재사용, 끊어 움직이기, 렌즈 한계', () => {
  const p = shot('push'), a = cameraPoint(p, .4, .01);
  assert.equal(a, cameraPoint(p, .404, .01));
  assert.equal(p.length, 3); assert.equal(a, p[1]);
  a.e = 'hold'; a.z = 100;
  assert.equal(cameraAt(p, .37).z, 0);
  assert.equal(cameraAt(p, .4).z, 45);
  assert.ok(Number.isFinite(projectPlane(box, cameraAt(p, .4), 70, 800, 600).hw));
});
