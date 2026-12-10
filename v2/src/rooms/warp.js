// 자유 변형: 레이어의 네 모서리를 따로 끌어서 비틀거나(비틀기) 멀어지는 것처럼 기울여요(원근).
// 끄는 동안은 작게 계산해 바로 보여 주고, Enter로 적용하면 그 모양대로 새 그림을 구워 레이어 그림을 바꿔 끼워요 (되돌리기 한 번). Esc는 그만두기.
// 색은 화소마다 원래 그림의 자리를 거꾸로 찾아 가져와서(삼각형으로 쪼개지 않아요) 이음매가 생기지 않아요.
import { state, commit, emit, layerOf, canvasOf, addMediaFast, ensureBitmap, dropBitmap, pendRec } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd } from '../core/cmd.js';
import { h, drag } from '../ui/dom.js';
import { view, draw, drawSoon, layerPic, moveStart, moveEnd, viewWrap } from './image.js';
import { isText, textToPic } from './paint.js';
import { isEl, elToPic } from './imgels.js';

const mkc = (w, hh) => { const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(w)); t.height = Math.max(1, Math.round(hh)); return t; };
const say = async (t, kind) => (await import('../ui/overlay.js')).toast(t, kind);
const mediaOf = l => state.project.media.find(m => m.id === l.mediaId);
const ok = l => !!(l && !l.locked && l.visible && !l.adjLayer && mediaOf(l));

// ---- 계산 ----
// 네모(0~1, 0~1)를 네 점 q(왼쪽 위, 오른쪽 위, 오른쪽 아래, 왼쪽 아래)로 보내는 변환의 거꾸로: 그림판의 (x, y) → 원래 그림의 (u, v)
export function quadInv(q) {
  const [p0, p1, p2, p3] = q, dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, sx = p0.x - p1.x + p2.x - p3.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, sy = p0.y - p1.y + p2.y - p3.y, den = dx1 * dy2 - dx2 * dy1;
  const g = den ? (sx * dy2 - dx2 * sy) / den : 0, hh = den ? (dx1 * sy - sx * dy1) / den : 0;
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + hh * p3.x, c = p0.x, d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + hh * p3.y, f = p0.y;
  const A = e - f * hh, D = f * g - d, G = d * hh - e * g;
  return [A, c * hh - b, b * f - c * e, D, a - c * g, c * d - a * f, G, b * g - a * hh, a * e - b * d, a * A + b * D + c * G];   // 끝의 값 = 변환의 부호 (뒤집힌 네모는 음수)
}
// 네 점이 볼록한 네모인지 (엇갈리거나 접히면 그림을 펼 수 없어요)
export function convex(q) {
  let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4], z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x); if (Math.abs(z) < 4) return false; if (s && Math.sign(z) !== s) return false; s = Math.sign(z); }
  return true;
}
// src(ImageData)를 네 점 q 모양으로 out(ImageData)에 그려요. out의 (0, 0)은 그림판의 (ox, oy), 한 화소는 그림판의 1/k
// 화소마다 원래 자리를 찾아 둘레 네 화소를 섞어요 (투명한 가장자리에서 색이 번지지 않게 알파를 곱해서)
export function warpInto(src, out, q, ox, oy, k) {
  const M = quadInv(q), sw = src.width, sh = src.height, S = src.data, O = out.data, ow = out.width, oh = out.height, sg = Math.sign(M[9]) || 1;
  for (let y = 0; y < oh; y++) {
    const Y = oy + (y + 0.5) / k;
    for (let x = 0; x < ow; x++) {
      const X = ox + (x + 0.5) / k, w = (M[6] * X + M[7] * Y + M[8]) * sg; if (w <= 1e-9) continue;
      const u = (M[0] * X + M[1] * Y + M[2]) * sg / w * sw - 0.5, v = (M[3] * X + M[4] * Y + M[5]) * sg / w * sh - 0.5;
      if (u <= -1 || v <= -1 || u >= sw || v >= sh) continue;
      const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0; let A = 0, R = 0, G = 0, B = 0;
      for (let j = 0; j < 2; j++) { const yy = y0 + j; if (yy < 0 || yy >= sh) continue; const wy = j ? fy : 1 - fy;
        for (let i = 0; i < 2; i++) { const xx = x0 + i; if (xx < 0 || xx >= sw) continue; const p = (yy * sw + xx) * 4, wa = (i ? fx : 1 - fx) * wy * S[p + 3]; A += wa; R += S[p] * wa; G += S[p + 1] * wa; B += S[p + 2] * wa; } }
      if (A < 0.5) continue; const o = (y * ow + x) * 4; O[o] = R / A; O[o + 1] = G / A; O[o + 2] = B / A; O[o + 3] = A;
    }
  }
  return out;
}
// 그림(캔버스·비트맵)을 q 모양으로 구운 새 캔버스. box = 그림판에서의 자리, k = 그림판 1px당 화소 수
function bakeQuad(pic, q, box, k) {
  const out = mkc(box.w * k, box.h * k), L = (a, b) => Math.hypot(b.x - a.x, b.y - a.y), far = Math.max(L(q[0], q[1]), L(q[3], q[2]), L(q[0], q[3]), L(q[1], q[2])) * k;
  // 많이 줄어드는 그림은 미리 그만큼 줄여 두어 자글자글해지지 않게
  const f = Math.min(1, Math.max(far * 1.5 / Math.max(pic.width, pic.height), 16 / Math.max(pic.width, pic.height))), s = mkc(pic.width * f, pic.height * f), sg = s.getContext('2d', { willReadFrequently: true });
  sg.imageSmoothingQuality = 'high'; sg.drawImage(pic, 0, 0, s.width, s.height);
  const g = out.getContext('2d'), id = g.createImageData(out.width, out.height); warpInto(sg.getImageData(0, 0, s.width, s.height), id, q, box.x, box.y, out.width / box.w); g.putImageData(id, 0, 0); return out;
}
const boxOf = q => { const x0 = Math.floor(Math.min(...q.map(p => p.x))) - 1, y0 = Math.floor(Math.min(...q.map(p => p.y))) - 1, x1 = Math.ceil(Math.max(...q.map(p => p.x))) + 1, y1 = Math.ceil(Math.max(...q.map(p => p.y))) + 1; return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; };
// 레이어 그림의 네 모서리(왼쪽 위부터 시계 방향)가 그림판에서 있는 자리 (돌리기·뒤집기까지)
export function cornersOf(l) {
  const m = mediaOf(l), w = m.w * l.scale, hh = m.h * l.scale, cx = l.x + w / 2, cy = l.y + hh / 2, a = (l.rot || 0) * Math.PI / 180, co = Math.cos(a), si = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([ux, uy]) => { const x = ux * (l.flipX ? -1 : 1) * w / 2, y = uy * (l.flipY ? -1 : 1) * hh / 2; return { x: cx + x * co - y * si, y: cy + x * si + y * co }; });
}

// ---- 화면 ----
let W = null;   // 지금 하는 자유 변형: { cid, id, mid, q(네 점), q0(처음 네 점), src(작게 줄인 그림), prev, key, bar, off }
export const warpOn = () => !!W;
// 레이어가 그대로 있는지 (그사이 지웠거나 그림판을 바꿨으면 그만둬요)
function alive() {
  if (!W) return null; const c = canvasOf(), l = c && c.id === W.cid ? c.layers.find(x => x.id === W.id) : null;
  if (!l || l.mediaId !== W.mid || state.project.sel !== W.id || settings.get('room') !== 'image') { const me = W; setTimeout(() => { if (W === me) warpCancel(); }); return null; }   // 다른 레이어를 골라도 그만둬요
  return l;
}
// 레이어 자리에 지금 모양을 그려요 (image.js의 drawOne에서). 끄는 동안은 화면에 보이는 만큼만 작게 계산해요
export function warpDraw(g, l) {
  if (!alive() || !W.src) return false;
  const b = boxOf(W.q), k = Math.min((view.zoom || 1) * (devicePixelRatio || 1), Math.sqrt((W.busy ? 2.5e5 : 9e5) / (b.w * b.h)), W.src.width / Math.max(1, W.w0) * 2), key = JSON.stringify([W.q, k]);
  if (W.key !== key) { const t = mkc(b.w * k, b.h * k), tg = t.getContext('2d'), id = tg.createImageData(t.width, t.height); warpInto(W.src, id, W.q, b.x, b.y, t.width / b.w); tg.putImageData(id, 0, 0); W.prev = t; W.key = key; }
  g.save(); g.globalAlpha = l.opacity == null ? 1 : l.opacity; if (l.blend) g.globalCompositeOperation = l.blend; g.imageSmoothingQuality = 'high'; g.drawImage(W.prev, b.x, b.y, b.w, b.h); g.restore(); return true;
}
// 네 모서리와 변의 손잡이 (image.js의 draw에서, 화면 좌표)
export function warpOverlay(g) {
  if (!alive()) return; const P = p => [view.ox + p.x * view.zoom, view.oy + p.y * view.zoom], q = W.q;
  g.save(); g.lineWidth = 1; g.strokeStyle = '#4b9fe8'; g.beginPath(); q.forEach((p, i) => { const [x, y] = P(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); g.stroke();
  g.setLineDash([3, 3]); g.globalAlpha = 0.6; for (const t of [1 / 3, 2 / 3]) { const mix = (a, b) => P({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); g.beginPath(); g.moveTo(...mix(q[0], q[1])); g.lineTo(...mix(q[3], q[2])); g.moveTo(...mix(q[0], q[3])); g.lineTo(...mix(q[1], q[2])); g.stroke(); }   // 기울기가 보이게 셋으로 나눈 선
  g.setLineDash([]); g.globalAlpha = 1; g.fillStyle = '#fff';
  for (let i = 0; i < 4; i++) { const [x, y] = P(q[i]), [mx, my] = P({ x: (q[i].x + q[(i + 1) % 4].x) / 2, y: (q[i].y + q[(i + 1) % 4].y) / 2 }); g.fillRect(x - 4.5, y - 4.5, 9, 9); g.strokeRect(x - 4.5, y - 4.5, 9, 9); g.beginPath(); g.arc(mx, my, 3.5, 0, Math.PI * 2); g.fill(); g.stroke(); }
  g.restore();
}
const inside = (q, p) => { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], z = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x); if (s && Math.sign(z) && Math.sign(z) !== s) return false; if (Math.sign(z)) s = Math.sign(z); } return true; };
// 누른 곳의 손잡이: 모서리(c) → 변(e) → 안쪽(m)
function grab(p) {
  const r = 9 / view.zoom, q = W.q, near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= r;
  for (let i = 0; i < 4; i++) if (near(q[i], p)) return { c: i };
  for (let i = 0; i < 4; i++) if (near({ x: (q[i].x + q[(i + 1) % 4].x) / 2, y: (q[i].y + q[(i + 1) % 4].y) / 2 }, p)) return { e: i };
  return inside(q, p) ? { m: 1 } : null;
}
// 끌기: 모서리 = 그 모서리만(비틀기). 원근으로 두었거나 Shift를 누르면 같은 변의 옆 모서리가 반대로 움직여 멀어지는 것처럼 돼요. 변 = 그 변의 두 모서리, 안쪽 = 통째로
function down(e) {
  if (!alive() || e.target.tagName !== 'CANVAS' || e.button !== 0 || view.space || view.tool === 'hand' || view.tool === 'zoom') return;   // 화면 옮기기·확대는 그대로
  e.stopPropagation(); e.preventDefault(); if (W.baking) return; const cv = e.currentTarget.querySelector('canvas.viewport') || e.target, r = cv.getBoundingClientRect(), at = ev => ({ x: (ev.clientX - r.left - view.ox) / view.zoom, y: (ev.clientY - r.top - view.oy) / view.zoom });
  const p = at(e), hit = grab(p); if (!hit) return;
  const from = W.q.map(o => ({ ...o })); W.busy = true; moveStart([W.id]);
  drag(e, ev => {
    const z = at(ev); let dx = z.x - p.x, dy = z.y - p.y; const q = from.map(o => ({ ...o })), mv = (i, x, y) => { q[i].x += x; q[i].y += y; };
    if (hit.m) for (let i = 0; i < 4; i++) mv(i, dx, dy);
    else if (hit.e !== undefined) { mv(hit.e, dx, dy); mv((hit.e + 1) % 4, dx, dy); }
    else if ((W.mode === 'persp') !== ev.shiftKey) { const i = hit.c; if (Math.abs(dx) >= Math.abs(dy)) { mv(i, dx, 0); mv([1, 0, 3, 2][i], -dx, 0); } else { mv(i, 0, dy); mv([3, 2, 1, 0][i], 0, -dy); } }
    else mv(hit.c, dx, dy);
    if (!convex(q)) return;   // 엇갈리거나 접히는 모양은 받지 않아요
    W.q = q; drawSoon();
  }, () => { W && (W.busy = false); moveEnd(); draw(); });
}
function key(e) {
  if (!W || document.querySelector('.dlg-back, .menu') || (e.target && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range'))) return;
  const z = (e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyZ' || e.key === 'z' || e.key === 'Z');
  if (e.key !== 'Enter' && e.key !== 'Escape' && !z) return;
  e.preventDefault(); e.stopImmediatePropagation(); if (e.key === 'Enter') warpApply(); else warpCancel();   // 변형하는 중의 Ctrl+Z는 변형을 그만두는 거예요
}
function end() {
  if (!W) return; const w = W; W = null; delete view.warp; w.off(); if (w.bar) w.bar.remove(); moveEnd(); emit();
}
export function warpCancel() { if (W) { end(); draw(); } }
function setBar() {
  const mode = (v, s, tip) => h('button.btn.small' + (W.mode === v ? '.on' : ''), { title: tip, 'aria-pressed': String(W.mode === v), onclick: () => { W.mode = v; setBar(); } }, s);
  const bar = h('div.warp-bar', { role: 'toolbar', 'aria-label': '자유 변형' }, h('span.warp-name', null, '자유 변형'),
    mode('free', '비틀기', '모서리를 하나씩 끌어요. Shift를 누르면 잠깐 원근으로 끌어요.'), mode('persp', '원근', '모서리를 끌면 옆 모서리가 반대로 움직여서 멀어지는 것처럼 기울어요.'),
    h('button.btn.small', { title: '끌기 전 모양으로 돌려요', onclick: () => { W.q = W.q0.map(o => ({ ...o })); draw(); } }, '처음으로'),
    h('button.btn.small.primary', { title: '이 모양으로 굳혀요 (Enter)', onclick: () => warpApply() }, '적용'), h('button.btn.small', { title: '그만두기 (Esc)', onclick: () => warpCancel() }, '그만두기'));
  if (W.bar) W.bar.replaceWith(bar); else viewWrap().append(bar); W.bar = bar;
}
export async function warpStart() {
  if (W) return; const c = canvasOf(), l = layerOf(), wrap = viewWrap(); if (!c || !wrap) return;
  if (!ok(l)) { say(l ? '잠겼거나 숨긴 레이어는 변형할 수 없어요.' : '변형할 레이어를 먼저 골라 주세요.'); return; }
  const pic = await layerPic(l); if (!pic || W || layerOf() !== l) return;
  const f = Math.min(1, 1024 / Math.max(pic.width, pic.height)), s = mkc(pic.width * f, pic.height * f), sg = s.getContext('2d', { willReadFrequently: true }); sg.imageSmoothingQuality = 'high'; sg.drawImage(pic, 0, 0, s.width, s.height);
  const q = cornersOf(l); W = view.warp = { cid: c.id, id: l.id, mid: l.mediaId, q, q0: q.map(o => ({ ...o })), src: sg.getImageData(0, 0, s.width, s.height), w0: Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y), mode: 'free', key: '', prev: null, bar: null, busy: false };
  // 이 화면의 누르기와 Enter·Esc를 먼저 받아요 (다른 도구가 함께 움직이지 않게)
  addEventListener('keydown', key, true); wrap.addEventListener('pointerdown', down, true);
  W.off = () => { removeEventListener('keydown', key, true); wrap.removeEventListener('pointerdown', down, true); };
  setBar(); emit(); draw();
}
// 적용: 지금 모양대로 새 그림을 구워 바꿔 끼워요. 가림막도 같은 모양으로 따라가요. 글자·말풍선·도형은 그림이 돼요
export const warpApply = () => pendRec((async () => {
  const l = alive(); if (!l || W.baking) return; const me = W, q = W.q.map(o => ({ ...o })), same = q.every((p, i) => Math.abs(p.x - W.q0[i].x) < 0.01 && Math.abs(p.y - W.q0[i].y) < 0.01); if (same) { end(); draw(); return; }
  W.baking = true; const { busy } = await import('../ui/overlay.js'), B = busy('모양을 바꾸는 중…');   // 굽는 동안은 미리 보던 모양이 그대로 보여요
  try {
    const bmp = await ensureBitmap(l.mediaId), mb = l.maskId ? await ensureBitmap(l.maskId) : null, m0 = mediaOf(l), box = boxOf(q);
    await new Promise(r => setTimeout(r, 30));   // '바꾸는 중'이 먼저 보이게
    // 줄여 놓은 큰 그림은 그만큼 촘촘하게 구워서 나중에 키워도 덜 흐려요. 너무 커지지 않게 2천4백만 화소까지
    const k = Math.min(Math.max(1, Math.min(3, 1 / l.scale)), 8192 / box.w, 8192 / box.h, Math.sqrt(2.4e7 / (box.w * box.h))), out = bakeQuad(bmp, q, box, k), mk = mb ? bakeQuad(mb, q, box, k) : null;
    if (W !== me || alive() !== l) { B.done(); return; }   // 굽는 사이에 그만뒀으면 버려요
    end();
    const name = m0.name.replace(/\.[a-z0-9]+$/i, '').replace(/ 변형$/, ''), nm = addMediaFast(out, name + ' 변형.png', { hidden: true }), wasText = isText(l) && textToPic(l), wasEl = !wasText && isEl(l) && elToPic(l), was = [l.mediaId, l.maskId];
    l.mediaId = nm.id; if (mk) l.maskId = addMediaFast(mk, `${l.name} 가림막.png`, { hidden: true }).id;
    l.x = box.x; l.y = box.y; l.scale = box.w / out.width; l.rot = 0; delete l.flipX; delete l.flipY;
    commit('자유 변형'); was.filter(Boolean).forEach(dropBitmap); B.done();
    if (wasText) say('글자의 모양을 바꿔서 이제 그림이 됐어요. 글자로 고치려면 Ctrl+Z로 되돌려요.'); else if (wasEl) say('말풍선·도형의 모양을 바꿔서 이제 그림이 됐어요. 다시 고치려면 Ctrl+Z로 되돌려요.');
  } catch (e) { if (W === me) end(); B.done('모양을 바꾸지 못했어요. ' + (e.message || ''), 'err'); }
})());
export function warpCmds() {
  const inImage = () => settings.get('room') === 'image';
  addCmd({ id: 'layer.warp', title: '자유 변형 (원근·비틀기)…', menu: '레이어', group: 'place', keys: 'Ctrl+Alt+T', words: '자유 변형 원근 비틀기 왜곡 기울이기 perspective distort transform 모서리', enabled: () => inImage() && !W && ok(layerOf()), run: warpStart });
}
