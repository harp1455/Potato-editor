// 채우기(페인트통) 더하기: '틈 막기'(선이 살짝 끊겨 있어도 새어 나가지 않게)와 '참고할 곳'(보이는 그대로 / 고른 레이어만 / 선화 레이어).
// paint.js의 fillAt이 이 값들이 켜져 있을 때만 여기로 넘겨요. 칠은 예전처럼 그리기 레이어에 들어가요.
import { commit, layerOf, canvasOf } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd } from '../core/cmd.js';
import { wandMask } from '../core/select.js';
import { h } from '../ui/dom.js';

const O = () => ({ gap: 0, ref: 'all', ...(settings.get('fillOpt') || {}) });
export const fillOpt = O, setFill = (k, v) => settings.set('fillOpt', { ...O(), [k]: v });
export const REFS = [['all', '보이는 그대로'], ['layer', '고른 레이어만'], ['line', '선화 레이어']];
// 켜져 있으면 그 값, 아니면 null (예전 채우기 그대로)
export const fillPlusOn = () => { const o = O(); return o.gap > 0 || o.ref !== 'all' ? o : null; };
export const refLayers = c => (c ? c.layers.filter(l => l.ref && l.visible && !l.adjLayer) : []);
const mkc = (w, hh) => { const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(w)); t.height = Math.max(1, Math.round(hh)); return t; };
const say = async (t, kind) => (await import('../ui/overlay.js')).toast(t, kind);

// 벽(1)을 r 화소만큼 사방으로 넓혀요. 가로로 한 번, 세로로 한 번 훑어서 큰 그림도 빨라요
function widen(src, W, H, r) {
  const a = new Uint8Array(W * H), b = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) { const o = y * W; let far = r + 1; for (let x = 0; x < W; x++) { far = src[o + x] ? 0 : far + 1; if (far <= r) a[o + x] = 1; } far = r + 1; for (let x = W - 1; x >= 0; x--) { far = src[o + x] ? 0 : far + 1; if (far <= r) a[o + x] = 1; } }
  for (let x = 0; x < W; x++) { let far = r + 1; for (let y = 0; y < H; y++) { const i = y * W + x; far = a[i] ? 0 : far + 1; if (far <= r) b[i] = 1; } far = r + 1; for (let y = H - 1; y >= 0; y--) { const i = y * W + x; far = a[i] ? 0 : far + 1; if (far <= r) b[i] = 1; } }
  return b;
}
// 이어진 곳 채우기 (가로줄 단위로 훑어요). free[i]가 1인 곳으로만 번져요
function flood(free, W, H, seed) {
  const on = new Uint8Array(W * H), st = [seed];
  while (st.length) {
    const p = st.pop(); if (on[p] || !free[p]) continue;
    const y = (p / W) | 0, o = y * W; let x0 = p - o, x1 = x0; while (x0 > 0 && free[o + x0 - 1] && !on[o + x0 - 1]) x0--; while (x1 < W - 1 && free[o + x1 + 1] && !on[o + x1 + 1]) x1++;
    for (let x = x0; x <= x1; x++) on[o + x] = 1;
    for (const ny of [y - 1, y + 1]) { if (ny < 0 || ny >= H) continue; const no = ny * W; let run = false; for (let x = x0; x <= x1; x++) { const f = free[no + x] && !on[no + x]; if (f && !run) st.push(no + x); run = !!f; } }
  }
  return on;
}
// 틈 막기 채우기: d = 그림(RGBA), (X, Y) = 누른 곳, T = 허용 범위(0~255), r = 막을 틈의 절반(화소). 채울 곳(1)을 돌려줘요.
// 1) 누른 곳과 색이 다른 곳(선)을 r만큼 넓혀 틈을 메우고 2) 그 안에서 채운 뒤 3) 넓힌 만큼 다시 선까지 번져요 (틈 바깥으로는 안 나가요)
export function gapFill(d, W, H, X, Y, T, r) {
  const N = W * H, j = (Y * W + X) * 4, R = d[j], G = d[j + 1], B = d[j + 2], A = d[j + 3], same = new Uint8Array(N), wall = new Uint8Array(N);
  for (let i = 0, q = 0; i < N; i++, q += 4) { const m = Math.max(Math.abs(d[q] - R), Math.abs(d[q + 1] - G), Math.abs(d[q + 2] - B), Math.abs(d[q + 3] - A)); if (m <= T) same[i] = 1; else wall[i] = 1; }
  const fat = widen(wall, W, H, r), free = new Uint8Array(N); for (let i = 0; i < N; i++) free[i] = same[i] && !fat[i] ? 1 : 0;
  // 선 바로 옆을 눌렀으면 가까운 빈 곳에서 시작해요. 그런 곳이 없으면(틈보다 좁은 칸) 틈 막기 없이 채워요
  let seed = Y * W + X;
  if (!free[seed]) { let best = -1, bd = 1e9; for (let y = Math.max(0, Y - r - 2); y <= Math.min(H - 1, Y + r + 2); y++) for (let x = Math.max(0, X - r - 2); x <= Math.min(W - 1, X + r + 2); x++) { const i = y * W + x, dd = (x - X) * (x - X) + (y - Y) * (y - Y); if (free[i] && dd < bd) { bd = dd; best = i; } } if (best < 0) return flood(same, W, H, seed); seed = best; }
  const on = flood(free, W, H, seed);
  // 넓혔던 띠(fat) 안으로만 r + 1걸음 되번져요: 선에 닿을 때까지 채워지고, 틈 밖으로는 새지 않아요
  let edge = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!on[i]) continue; if ((x > 0 && !on[i - 1]) || (x < W - 1 && !on[i + 1]) || (y > 0 && !on[i - W]) || (y < H - 1 && !on[i + W])) edge.push(i); }
  for (let k = 0; k <= r && edge.length; k++) {
    const next = [];
    for (const p of edge) { const x = p % W, y = (p - x) / W;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const nx = x + ox, ny = y + oy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const q = ny * W + nx; if (on[q] || !same[q] || !fat[q]) continue; on[q] = 1; next.push(q); } }
    edge = next;
  }
  return on;
}
function maskOf(on, W, H) {
  const t = mkc(W, H), g = t.getContext('2d'), id = g.createImageData(W, H), d = new Uint32Array(id.data.buffer);
  for (let i = 0; i < on.length; i++) if (on[i]) d[i] = 0xffffffff;
  g.putImageData(id, 0, 0); return t;
}
// 참고할 그림 (배율 k로 줄여서): 보이는 그대로 / 고른 레이어만 / 선화로 정한 레이어들. 못 만들면 null (알림은 여기서)
async function refPic(c, o, api, k) {
  if (o.ref === 'layer') { const l = layerOf(); if (!l) { say('참고할 레이어를 먼저 골라 주세요. 위에서 \'보이는 그대로\'로 바꿔도 돼요.'); return null; } return api.flatten(c, l.id, k); }
  if (o.ref === 'line') {
    const ls = refLayers(c); if (!ls.length) { say('선화 레이어가 아직 없어요. 선이 그려진 레이어를 고르고 레이어 메뉴의 \'선화 레이어로 쓰기\'를 눌러 주세요.'); return null; }
    if (ls.length === 1) return api.flatten(c, ls[0].id, k);
    const t = mkc(c.w * k, c.h * k), g = t.getContext('2d'); for (const l of ls) g.drawImage(await api.flatten(c, l.id, k), 0, 0, t.width, t.height); return t;
  }
  return api.flatten(c, null, k);
}
// paint.js의 fillAt에서 불러요. po = 붓 값(색·허용 범위·진하기), o = fillPlusOn(), begin = 그리기 레이어에 그리기 시작하는 함수
export async function fillPlus(c, p, po, o, api, begin) {
  if (p.x < 0 || p.y < 0 || p.x >= c.w || p.y >= c.h) return;
  const k = Math.min(1, 4096 / Math.max(c.w, c.h)), img = await refPic(c, o, api, k); if (!img) return;   // 긴 쪽 4096까지만 보고 찾아요 (큰 그림판도 금방)
  const W = img.width, H = img.height, X = Math.min(W - 1, Math.max(0, Math.round(p.x * W / c.w))), Y = Math.min(H - 1, Math.max(0, Math.round(p.y * H / c.h))); let m;
  if (o.gap > 0 && po.fcontig !== false) { const d = img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data; m = maskOf(gapFill(d, W, H, X, Y, po.ftol * 2.55, Math.max(1, Math.round(o.gap * (W / c.w) / 2))), W, H); }
  else m = wandMask(img, X, Y, po.ftol, po.fcontig !== false, 4096);
  const out = mkc(c.w, c.h), g = out.getContext('2d'); g.imageSmoothingEnabled = m.width !== c.w;
  for (const [dx, dy] of [[0, 0], [-0.6, 0], [0.6, 0], [0, -0.6], [0, 0.6]]) g.drawImage(m, dx, dy, c.w, c.h);   // 가장자리 선 밑으로 반 화소쯤 더 들어가서 틈이 비치지 않게
  g.globalCompositeOperation = 'source-in'; g.fillStyle = po.color; g.fillRect(0, 0, c.w, c.h);
  const S = await begin(c); S.g.save(); S.fromCanvas(S.g); S.g.globalAlpha = po.alpha / 100; S.g.drawImage(out, 0, 0); S.g.restore(); await S.done('채우기');
}
// 위쪽 줄 (채우기 도구): 줄이 좁아서 단추 하나에 모았어요. 누르면 틈 막기와 참고할 곳을 골라요
const GAPS = [[0, '끔'], [4, '좁은 틈 (4px)'], [8, '보통 틈 (8px)'], [16, '넓은 틈 (16px)'], [30, '아주 넓은 틈 (30px)']];
const barText = o => (o.gap > 0 ? `틈 ${o.gap}px` : '틈 막기') + ' · ' + (o.ref === 'all' ? '참고' : o.ref === 'layer' ? '고른 레이어' : '선화') + ' ▾';
export function fillBar() {
  const set = (k, v) => { setFill(k, v); const o = O(); btn.textContent = barText(o); btn.classList.toggle('on', !!fillPlusOn()); if (k === 'ref' && v === 'line' && !refLayers(canvasOf()).length) say('선이 그려진 레이어를 고르고 레이어 메뉴의 \'선화 레이어로 쓰기\'를 눌러 주세요.'); };
  const btn = h('button.btn.small.gl-aid' + (fillPlusOn() ? '.on' : ''), { 'aria-label': '틈 막기와 참고할 곳', title: '틈 막기: 선이 살짝 끊겨 있어도 색이 새어 나가지 않게 해요. 참고할 곳: 어디를 보고 채울 곳을 찾을지 골라요.', onclick: async e => {
    const r = e.currentTarget.getBoundingClientRect(), o = O(), { showMenu } = await import('../ui/overlay.js');
    showMenu([{ head: '틈 막기 (끊긴 선 사이로 새지 않게)' }, ...GAPS.map(([v, s]) => ({ label: s, checked: o.gap === v, run: () => set('gap', v) })), ...(GAPS.some(g => g[0] === o.gap) ? [] : [{ label: `${o.gap}px`, checked: true, run: () => {} }]),
      '-', { head: '참고할 곳 (어디를 보고 채울지)' }, ...REFS.map(([v, s]) => ({ label: s, checked: o.ref === v, run: () => set('ref', v) }))], r.left, r.bottom + 2);
  } }, barText(O()));
  return [btn];
}
export function fillCmds() {
  const inImage = () => settings.get('room') === 'image';
  addCmd({ id: 'layer.ref', title: '선화 레이어로 쓰기 (채우기가 참고)', menu: '레이어', group: 'mask', words: '선화 참조 레퍼런스 reference 채우기 페인트통 밑그림 선', enabled: () => inImage() && !!layerOf() && !layerOf().adjLayer, checked: () => !!(layerOf() && layerOf().ref),
    run: () => { const l = layerOf(), on = !l.ref; if (on) l.ref = true; else delete l.ref; commit(on ? '선화 레이어로 쓰기' : '선화 레이어 풀기'); if (on) say('이 레이어를 선화로 정했어요. 채우기의 \'참고할 곳\'을 \'선화 레이어\'로 두면 이 선만 보고 채워요.'); } });
}
