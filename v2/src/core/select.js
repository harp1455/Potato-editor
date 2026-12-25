// 고르는 도구가 만드는 '고른 곳'. 그림판마다 하나, 그림판과 같은 크기의 가림막(흰 곳 = 고른 곳)이에요.
// 사각형·타원·올가미·비슷한 색·마법 붓이 모두 이 가림막 하나를 고쳐요. 다른 작업실(캐릭터 나누기 등)도 이걸 그대로 써요.
import { emit, stamp } from './store.js';

// undo·redo = 고른 곳 되돌리기 기록 (그림판을 바꾸면 비워요)
export const sel = { id: null, w: 0, h: 0, cv: null, any: false, rev: 0, undo: [], redo: [] };
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export function selFor(c) {
  if (!c) { sel.id = null; sel.cv = null; sel.any = false; sel.undo = []; sel.redo = []; return sel; }
  if (sel.id !== c.id || sel.w !== c.w || sel.h !== c.h) { sel.id = c.id; sel.w = c.w; sel.h = c.h; sel.cv = mk(c.w, c.h); sel.any = false; sel.rev++; sel.undo = []; sel.redo = []; }
  return sel;
}
const ctx = () => sel.cv.getContext('2d', { willReadFrequently: true });
// ---- 고른 곳 되돌리기 (8.x처럼 30단계) ----
// 고른 곳 모양을 투명도만 줄지어 담아요 (같은 값이 이어지는 만큼 묶어서). 고른 곳은 대개 큰 덩어리라 아주 작아져요
function pack() {
  if (!sel.any) return { w: sel.w, h: sel.h, e: 1 };   // 비어 있으면 읽을 것도 없어요
  return packData(ctx().getImageData(0, 0, sel.w, sel.h).data, sel.w, sel.h);
}
// d = 그 고른 곳의 RGBA 화소 (W × H). 바깥 것을 쓰지 않아요 (일꾼에서도 그대로 써요)
function packData(d, W, H) {
  const n = W * H, out = []; let v = d[3], k = 0;
  for (let i = 3; i < d.length; i += 4) { if (d[i] === v && k < 65535) k++; else { out.push(v, k); v = d[i]; k = 1; if (out.length > n / 2) break; } }
  if (out.length > n / 2) { const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = d[i * 4 + 3]; return { w: W, h: H, a }; }   // 자글자글하면 그냥 투명도만
  out.push(v, k); return { w: W, h: H, r: Uint16Array.from(out) };
}
function unpack(p) {
  if (p.w !== sel.w || p.h !== sel.h) return false;
  if (p.e) { ctx().clearRect(0, 0, sel.w, sel.h); return true; }
  const id = new ImageData(sel.w, sel.h), d = id.data;
  if (p.a) for (let i = 0; i < p.a.length; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = p.a[i]; }
  else { let q = 0; for (let k = 0; k < p.r.length; k += 2) for (let v = p.r[k], m = p.r[k + 1]; m > 0; m--, q += 4) { d[q] = d[q + 1] = d[q + 2] = 255; d[q + 3] = v; } }
  ctx().putImageData(id, 0, 0); return true;
}
let quiet = 0;
function push(p) { if (quiet || !sel.cv) return; sel.undo.push({ p: p || pack(), s: stamp() }); if (sel.undo.length > 30) sel.undo.shift(); sel.redo = []; }   // p = 미리 담아 둔 지금 모양 (일꾼이 담아 와요)
// s = 그 고르기를 한 때 (기록의 s와 견줘요)
export const selUndoAt = () => (sel.undo.length ? sel.undo[sel.undo.length - 1].s : 0);
export const selRedoAt = () => (sel.redo.length ? sel.redo[sel.redo.length - 1].s : 0);
export function selUndo() { const e = sel.undo.pop(); if (!e || !sel.cv) return false; const now = pack(); if (!unpack(e.p)) return false; sel.redo.push({ p: now, s: stamp() }); touched(); return true; }
export function selRedo() { const e = sel.redo.pop(); if (!e || !sel.cv) return false; const now = pack(); if (!unpack(e.p)) return false; sel.undo.push({ p: now, s: stamp() }); touched(); return true; }
// 프로그램이 잠깐 고른 곳을 빌려 쓸 때(가리기 붓의 AI 지우개 등): 기록을 남기지 않고 mask로 바꿨다가, 돌려준 함수를 부르면 원래 고른 곳으로 돌려놔요
// (그사이 사람이 고른 곳을 바꿨으면 그대로 둬요)
export function selBorrow(mask) {
  if (!sel.cv) return () => {};
  const keep = pack(), id = sel.id; quiet++; selMask('new', mask); quiet--; const rev = sel.rev;
  return () => { if (sel.id !== id || sel.rev !== rev) return; unpack(keep); touched(); };
}
// 경계 흐림: 가장자리를 px만큼 부드럽게 한 고른 곳 (0이면 그대로)
export function selSoft(px) {
  if (!px || !sel.cv) return sel.cv;
  const t = mk(sel.w, sel.h), g = t.getContext('2d'); g.filter = `blur(${px}px)`; g.drawImage(sel.cv, 0, 0); return t;
}
// 고른 곳 모양을 dx, dy만큼 옮겨요 (화살표). 한 번 누를 때마다 기록하지 않고, 처음 누를 때 한 번만 (first)
export function selShift(dx, dy, first) {
  if (!sel.cv || !sel.any) return; if (first) push();
  const t = mk(sel.w, sel.h); t.getContext('2d').drawImage(sel.cv, 0, 0); const g = ctx(); g.clearRect(0, 0, sel.w, sel.h); g.drawImage(t, dx, dy); touched();
}
// 고른 곳이 하나라도 남았는지: 먼저 작게 줄여서 빠르게 보고, 거기서 안 보이면 한 줄씩 다 봐요
// (큰 그림의 아주 작은 고른 곳은 줄이면 사라져서, 고른 곳이 있는데도 없다고 했어요). known = 이미 아는 답 (모두 고르기·풀기)
function anyOn() {
  if (!sel.w || !sel.h) return false;
  const t = mk(64, 64), g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(sel.cv, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 8) return true;
  const s = ctx(), rows = Math.max(1, Math.floor(4e6 / sel.w));   // 한 번에 400만 화소씩 (큰 그림도 메모리를 덜 써요)
  for (let y = 0; y < sel.h; y += rows) { const b = s.getImageData(0, y, sel.w, Math.min(rows, sel.h - y)).data; for (let i = 3; i < b.length; i += 4) if (b[i] > 8) return true; }
  return false;
}
function touched(known) { sel.any = known === undefined ? anyOn() : known; sel.rev++; emit(); }
// op: 'new' 새로 고르기, 'add' 더하기(Shift), 'sub' 빼기(Alt), 'int' 겹친 곳만 (저장한 고른 곳 불러오기)
function apply(op, drawShape) {
  push(); const g = ctx();
  if (op === 'new') g.clearRect(0, 0, sel.w, sel.h);
  g.save(); g.globalCompositeOperation = op === 'sub' ? 'destination-out' : op === 'int' ? 'destination-in' : 'source-over'; g.fillStyle = '#fff';
  drawShape(g); g.restore(); touched();
}
export const selRect = (op, x, y, w, h) => apply(op, g => g.fillRect(x, y, w, h));
export const selEllipse = (op, x, y, w, h) => apply(op, g => { g.beginPath(); g.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2); g.fill(); });
export const selPoly = (op, pts) => apply(op, g => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.closePath(); g.fill(); });
export const selMask = (op, maskCanvas) => apply(op, g => g.drawImage(maskCanvas, 0, 0, sel.w, sel.h));
export function selNone() { if (!sel.cv) return; if (sel.any) push(); ctx().clearRect(0, 0, sel.w, sel.h); touched(false); }
export function selAll() { if (!sel.cv) return; push(); const g = ctx(); g.fillStyle = '#fff'; g.fillRect(0, 0, sel.w, sel.h); touched(sel.w > 0 && sel.h > 0); }
export function selInvert() {
  if (!sel.cv) return;
  push(); const g = ctx(); g.save(); g.globalCompositeOperation = 'source-out'; g.fillStyle = '#fff'; g.fillRect(0, 0, sel.w, sel.h); g.restore(); touched();
}
// 가장자리를 px만큼 넓히거나(+) 좁혀요(-). 고른 화소에서 정확히 px만큼 (예전에는 흐렸다가 다시 또렷하게 해서 4px이 3px쯤 됐어요).
// 그림판 가장자리는 고르지 않은 곳으로 봐서, 모두 고르기에서 좁히면 네 둘레가 px만큼 빠져요
export function selGrow(px) {
  const r = Math.min(1000, Math.round(Math.abs(+px || 0))); if (!sel.cv || !sel.any || !r) return;
  const d = ctx().getImageData(0, 0, sel.w, sel.h).data, o = growJob(d, sel.w, sel.h, +px); if (!o) return;
  push(packData(d, sel.w, sel.h)); putSel(o); touched();
}
// 고른 곳 모양 자체를 px만큼 번지게 (가장자리가 안팎으로 서서히 흐려져요). 위쪽 줄의 '경계 흐림'은 고른 곳으로 일을 할 때만 흐리고, 이것은 고른 곳을 바꿔요
export function selFeather(px) {
  const r = Math.min(250, Math.max(0, +px || 0)); if (!sel.cv || !sel.any || !r) return;
  push(); const t = mk(sel.w, sel.h), g = t.getContext('2d'); g.filter = `blur(${r / 2}px)`; g.drawImage(sel.cv, 0, 0);
  const s = ctx(); s.clearRect(0, 0, sel.w, sel.h); s.drawImage(t, 0, 0); touched();
}
// 지금 고른 곳을 그림으로 떠 둬요 (이름 붙여 저장하려고). 비어 있으면 null
export function selCopy() { if (!sel.cv || !sel.any) return null; const t = mk(sel.w, sel.h); t.getContext('2d').drawImage(sel.cv, 0, 0); return t; }
// 테두리 선 모양: 고른 곳 경계를 따라 굵기 w(px)의 흰 선 (바깥 끝은 부드럽게). at = 'in' 안쪽 | 'mid' 가운데 | 'out' 바깥쪽.
// 결과 { x, y, cv } = 그림판 좌표의 네모 하나 (그림판 밖은 잘라요) | null
export function selStrokeMask(w, at = 'out') {
  w = Math.max(1, Math.min(500, +w || 1)); if (!sel.cv || !sel.any) return null;
  return maskOut(strokeJob(ctx().getImageData(0, 0, sel.w, sel.h).data, sel.w, sel.h, w, at));
}
// 셈 결과 네모 o = { x, y, w, h, px: Uint32Array | null }를 고른 곳에 (그 밖은 비워요)
function putSel(o) { const g = ctx(); g.clearRect(0, 0, sel.w, sel.h); if (o.px && o.w && o.h) g.putImageData(new ImageData(new Uint8ClampedArray(o.px.buffer, o.px.byteOffset, o.w * o.h * 4), o.w, o.h), o.x, o.y); }
// 테두리 선 결과 네모를 캔버스로 { x, y, cv } (칠한 곳이 없으면 null)
function maskOut(o) { if (!o || !o.px) return null; const c = mk(o.w, o.h); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(o.px.buffer, o.px.byteOffset, o.w * o.h * 4), o.w, o.h), 0, 0); return { x: o.x, y: o.y, cv: c }; }

// ---- 큰 그림판은 일꾼(Worker)에서 (검수 67) ----
// 긴 웹툰(800×18000 등)에서 넓히기·좁히기·번지게·테두리 선을 화면 스레드에서 한 번에 셈하면 0.5~1초씩 화면이 멈췄어요.
// 200만 화소가 넘으면 고른 곳 그림을 일꾼에 넘겨 거기서 셈하고(되돌리기 기록도 거기서 담아요), 화면 스레드는 결과를 한 번 그리기만 해요.
// 셈하는 동안 그림판이나 고른 곳이 바뀌면 결과를 버려요 ('stale'). 일꾼을 못 쓰는 곳에서는 예전처럼 바로 해요. 같은 때 둘을 시키면 차례로 해요
const BIG_SEL = 2e6;
let wk = null, wkBad = false, wkSeq = 0, chain = Promise.resolve(), pend = 0;
const wkWait = new Map();
// 부른 때의 고른 곳을 기억해 두고, 셈을 시작할 때 벌써 바뀌었으면 하지 않아요 (앞에 이 줄의 일이 남아 있으면 그 결과에 이어서 해요)
const later = f => { const id = sel.id, rev = pend ? null : sel.rev; pend++; const g = () => (rev !== null && (sel.id !== id || sel.rev !== rev) ? 'stale' : f()); const p = chain.then(g, g).finally(() => { pend--; }); chain = p.catch(() => {}); return p; };
// 일꾼 쪽: 받은 그림(ImageBitmap)을 화소로 풀어 지금 모양을 담고(pack), 셈한 결과를 돌려줘요
function selWorkerMain(packData, growJob, strokeJob) {
  onmessage = e => {
    const { id, kind, bmp, W, H, a, b } = e.data;
    try {
      const g = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, W, H).data, p = packData(d, W, H), keep = [p.a, p.r].filter(Boolean).map(x => x.buffer);
      if (kind === 'feather') {
        const f = new OffscreenCanvas(W, H), fg = f.getContext('2d'); if (!('filter' in fg)) throw new Error('nofilter');
        fg.filter = `blur(${a}px)`; fg.drawImage(bmp, 0, 0); bmp.close(); const out = f.transferToImageBitmap();
        return postMessage({ id, p, bmp: out }, [...keep, out]);
      }
      bmp.close();
      const r = kind === 'grow' ? growJob(d, W, H, a) : strokeJob(d, W, H, a, b);
      postMessage({ id, p, r }, [...keep, ...(r && r.px ? [r.px.buffer] : [])]);
    } catch (err) { postMessage({ id, err: String((err && err.message) || err) }); }
  };
}
function selWorker() {
  if (wk || wkBad) return wk;
  try {
    const src = `'use strict';\n${[rowPass, rowTwo, rowEnv, boxOf, regionOf, field, paintData, packData, growJob, strokeJob].map(String).join('\n')}\n(${selWorkerMain})(${packData.name}, ${growJob.name}, ${strokeJob.name});`;
    wk = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), { name: 'pote-select' });
    wk.onmessage = e => { const w = wkWait.get(e.data.id); if (!w) return; wkWait.delete(e.data.id); if (e.data.err) w.no(new Error(e.data.err)); else w.ok(e.data); };
    wk.onerror = e => { if (e && e.preventDefault) e.preventDefault(); wkBad = true; try { wk.terminate(); } catch (_) { /* 이미 멈춤 */ } wk = null; for (const w of wkWait.values()) w.no(new Error('worker')); wkWait.clear(); };
  } catch (_) { wkBad = true; wk = null; }
  return wk;
}
async function viaWorker(kind, a, b) {
  const w = selWorker(); if (!w) return null;
  const bmp = await createImageBitmap(sel.cv), id = ++wkSeq;
  return new Promise((ok, no) => { wkWait.set(id, { ok, no }); w.postMessage({ id, kind, bmp, W: sel.w, H: sel.h, a, b }, [bmp]); });
}
// 큰 그림판이면 일꾼에서, 아니면(또는 일꾼을 못 쓰면) 바로. now() = 바로 하는 길, use(m) = 일꾼 결과 쓰기
async function heavyJob(kind, a, b, now, use) {
  if (sel.w * sel.h < BIG_SEL) return now();
  const id = sel.id, rev = sel.rev; let m = null;
  try { m = await viaWorker(kind, a, b); } catch (_) { m = null; }
  if (sel.id !== id || sel.rev !== rev || !sel.cv) return 'stale';
  return m ? use(m) : now();
}
// 결과: true 바꿨어요 | false 할 게 없어요 | 'stale' 그사이 바뀌어서 하지 않았어요
export const selGrowAsync = px => later(() => {
  const r = Math.min(1000, Math.round(Math.abs(+px || 0))); if (!sel.cv || !sel.any || !r) return false;
  return heavyJob('grow', +px, 0, () => { const rev = sel.rev; selGrow(px); return sel.rev !== rev; }, m => { if (!m.r) return false; push(m.p); putSel(m.r); touched(); return true; });
});
export const selFeatherAsync = px => later(() => {
  const r = Math.min(250, Math.max(0, +px || 0)); if (!sel.cv || !sel.any || !r) return false;
  return heavyJob('feather', r / 2, 0, () => { selFeather(px); return true; }, m => { push(m.p); const s = ctx(); s.clearRect(0, 0, sel.w, sel.h); s.drawImage(m.bmp, 0, 0); m.bmp.close(); touched(); return true; });
});
// 결과: { x, y, cv } | null (선이 그림판 밖으로만 나가요) | 'stale'
export const selStrokeMaskAsync = (w, at = 'out') => later(() => {
  w = Math.max(1, Math.min(500, +w || 1)); if (!sel.cv || !sel.any) return null;
  return heavyJob('stroke', w, at, () => selStrokeMask(w, at), m => maskOut(m.r));
});

// ---- 셈 (바깥 것을 쓰지 않는 함수들: 화면 스레드와 일꾼이 같이 써요. 일꾼에는 이 함수들의 글을 그대로 보내요) ----
// 넓히기(+)·좁히기(-): 고른 곳 전체를 바꿀 결과 네모 (그 밖은 비워요). 고른 곳이 없으면 null
function growJob(d, SW, SH, px) {
  const r = Math.min(1000, Math.round(Math.abs(px))), up = px > 0, R = regionOf(d, SW, SH, up ? r + 1 : 1, up); if (!R) return null;
  const g = field(R, up, r + 1), rr = r * r;
  return paintData(R, i => ((up ? g[i] <= rr : g[i] > rr) ? 255 : 0), SW, SH, false) || { x: 0, y: 0, w: 0, h: 0, px: null };
}
// 테두리 선: 칠한 곳만 감싼 결과 네모 | null
function strokeJob(d, SW, SH, w, at) {
  const R = regionOf(d, SW, SH, Math.ceil(w) + 2, false); if (!R) return null;
  const cap = Math.ceil(w) + 2, dOut = field(R, true, cap), dIn = field(R, false, cap), a = at === 'in' ? -w : at === 'mid' ? -w / 2 : 0, b = a + w;
  // sd = 경계에서 잰 거리 (안쪽은 -). 고른 화소와 안 고른 화소 사이가 0이에요
  return paintData(R, i => { const sd = R.on[i] ? 0.5 - Math.sqrt(dIn[i]) : Math.sqrt(dOut[i]) - 0.5, v = Math.min(sd - a, b - sd) + 0.5; return v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255); }, SW, SH, true);
}

// ---- 거리 재기 (넓히기·좁히기·테두리 선) ----
// 제곱 거리 변환 (Felzenszwalb)의 가로 차례: 줄마다 g(세로 거리²)를 그 줄에서 가장 가까운 칸까지의 거리²로 제자리에서 바꿔요
function rowPass(g, W, H) {
  const f = new Float64Array(W), d = new Float64Array(W), v = new Int32Array(W), z = new Float64Array(W + 1);
  for (let o = 0, n = W * H; o < n; o += W) { if (!rowTwo(g, o, W)) rowEnv(g, o, W, f, d, v, z); }
}
// 0과 아주 먼 값(BIG)뿐인 줄(고른 곳 가운데 줄 등)은 가장 가까운 0까지 앞뒤로 한 번씩 훑기만 해요. 그런 줄이 아니면 false
function rowTwo(g, o, W) {
  const BIG32 = 1e10;   // field의 아주 먼 값 (1e10은 Float32Array에 담겨도 그대로 1e10이에요)
  for (let x = 0; x < W; x++) { const t = g[o + x]; if (t !== 0 && t !== BIG32) return false; }
  let at = -1; for (let x = 0; x < W; x++) { if (g[o + x] === 0) at = x; else if (at >= 0) g[o + x] = (x - at) * (x - at); }
  at = -1; for (let x = W - 1; x >= 0; x--) { const t = g[o + x]; if (t === 0) at = x; else if (at >= 0) { const r = (at - x) * (at - x); if (r < t) g[o + x] = r; } }
  return true;
}
// 한 줄의 포물선 아래 끝 (f·d·v·z는 줄마다 다시 쓰는 일감 자리)
function rowEnv(g, o, W, f, d, v, z) {
  for (let x = 0; x < W; x++) f[x] = g[o + x];
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < W; q++) {
    const fq = f[q] + q * q; let p = v[k], s = (fq - f[p] - p * p) / (2 * (q - p));
    while (s <= z[k]) { k--; p = v[k]; s = (fq - f[p] - p * p) / (2 * (q - p)); }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0; for (let q = 0; q < W; q++) { while (z[k + 1] < q) k++; const p = v[k], r = q - p; g[o + q] = r * r + f[p]; }
}
// lim보다 진하게 고른 화소를 감싸는 네모 (d = 고른 곳 화소)
function boxOf(d, lim, W, H) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0, i = 3; y < H; y++) {
    let a = -1, b = -1; for (let x = 0; x < W; x++, i += 4) if (d[i] > lim) { if (a < 0) a = x; b = x; }
    if (a >= 0) { if (a < x0) x0 = a; if (b > x1) x1 = b; if (y < y0) y0 = y; y1 = y; }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
// 고른 곳 둘레 네모를 pad만큼 넓힌 곳과 그 안의 고른 화소 표 on (1 = 반 넘게 고른 화소. 그런 화소가 없으면 조금이라도 고른 화소).
// clip이 아니면 그림판 밖까지 넓혀요 (그림판 밖 = 안 고른 곳). d = 고른 곳 화소 (SW × SH)
function regionOf(d, SW, SH, pad, clip) {
  let lim = 127, b = boxOf(d, lim, SW, SH); if (!b) { lim = 8; b = boxOf(d, lim, SW, SH); } if (!b) return null;
  let x0 = b.x - pad, y0 = b.y - pad, x1 = b.x + b.w + pad, y1 = b.y + b.h + pad;
  if (clip) { x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(SW, x1); y1 = Math.min(SH, y1); }
  const W = x1 - x0, H = y1 - y0, on = new Uint8Array(W * H);
  const sw = SW, ya = Math.max(0, y0), yb = Math.min(SH, y1), xa = Math.max(0, x0), xb = Math.min(sw, x1);
  for (let y = ya; y < yb; y++) for (let x = xa, s = (y * sw + xa) * 4 + 3, o = (y - y0) * W + xa - x0; x < xb; x++, s += 4, o++) if (d[s] > lim) on[o] = 1;
  return { x: x0, y: y0, W, H, on };
}
// on과 같은 크기의 거리² 표: toOn이면 고른 화소까지, 아니면 안 고른 화소까지
// 세로 거리는 위에서 아래로, 아래에서 위로 한 번씩 줄 차례대로 훑어 재요 (메모리를 차례로 읽어서, 세로로 한 칸씩 건너뛰며 읽던 때보다
// 긴 웹툰에서 훨씬 빨라요. 검수 67). 가로는 rowPass로 합쳐요.
// cap = 알고 싶은 가장 먼 거리(px): 세로로 그보다 먼 칸은 아주 먼 값(BIG)으로 둬요. cap 안쪽 거리는 그대로 정확해서 넓히기·좁히기·테두리 선 결과는 같고,
// 고른 곳 가운데 줄이 0과 BIG뿐이 되어 빨리 끝나요
function field(R, toOn, cap = Infinity) {
  const BIG = 1e10, { W, H, on } = R, n = W * H, g = new Float32Array(n), hit = toOn ? 1 : 0, far = Math.min(W + H + 2, cap + 1);
  for (let i = 0; i < W; i++) g[i] = on[i] === hit ? 0 : far;
  for (let i = W; i < n; i++) g[i] = on[i] === hit ? 0 : g[i - W] + 1;
  for (let i = n - W - 1; i >= 0; i--) { const b = g[i + W] + 1; if (b < g[i]) g[i] = b; }
  for (let i = 0; i < n; i++) { const t = g[i]; g[i] = t >= far ? BIG : t * t; }
  rowPass(g, W, H); return g;
}
// 네모 R 가운데 그림판(SW × SH) 안쪽을 흰색·투명도 a(i)로 칠한 결과 네모 { x, y, w, h, px: Uint32Array } (그림판 밖이면 null).
// crop이면 칠한 곳만 감싸게 잘라요 (칠한 곳이 없으면 null): 레이어 그림을 넓힐 때 선이 있는 곳만큼만 넓히게
function paintData(R, a, SW, SH, crop) {
  const x0 = Math.max(0, R.x), y0 = Math.max(0, R.y), x1 = Math.min(SW, R.x + R.W), y1 = Math.min(SH, R.y + R.H);
  if (x1 <= x0 || y1 <= y0) return null;
  const w = x1 - x0, d = new Uint32Array(w * (y1 - y0)), RW = R.W, RX = R.x, RY = R.y; let q = 0, bx0 = x1, by0 = y1, bx1 = -1, by1 = -1;   // 흰색 + 투명도 v를 한 번에 적어요 (화소 하나 = 4바이트, 투명도가 맨 끝)
  for (let y = y0; y < y1; y++) for (let x = x0, i = (y - RY) * RW + x0 - RX; x < x1; x++, i++, q++) { const v = a(i); if (v) { d[q] = (v << 24 | 0xffffff) >>> 0; if (crop) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; } } }
  if (!crop) return { x: x0, y: y0, w, h: y1 - y0, px: d };
  if (bx1 < 0) return null;
  const cw = bx1 - bx0 + 1, ch = by1 - by0 + 1, out = new Uint32Array(cw * ch);
  for (let y = 0; y < ch; y++) { const s = (y + by0 - y0) * w + bx0 - x0; out.set(d.subarray(s, s + cw), y * cw); }
  return { x: bx0, y: by0, w: cw, h: ch, px: out };
}
// 고른 곳을 감싸는 네모: 반 넘게 고른 곳으로 재요. 아주 가늘거나 흐린 고른 곳(반 넘게 고른 곳이 없어도 고른 곳은 있는 것)은 조금이라도 고른 곳으로
export function selBounds() {
  if (!sel.cv || !sel.any) return null;
  const d = ctx().getImageData(0, 0, sel.w, sel.h).data;
  return boxOf(d, 127, sel.w, sel.h) || boxOf(d, 8, sel.w, sel.h);
}

// ---- 그림을 보고 고르기 (비슷한 색, 마법 붓) ----
// 계산은 긴 쪽 1280까지 줄인 그림으로 해요. img = 그림판을 그대로 그린 캔버스
function work(img, max = 1280) {
  const s = Math.min(1, max / Math.max(img.width, img.height)), W = Math.max(1, Math.round(img.width * s)), H = Math.max(1, Math.round(img.height * s));
  const c = mk(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H);
  return { s, W, H, d: g.getImageData(0, 0, W, H).data };
}
function maskFrom(on, W, H) {
  const c = mk(W, H), g = c.getContext('2d'), id = g.createImageData(W, H), d = id.data;
  for (let i = 0; i < on.length; i++) if (on[i]) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = 255; }
  g.putImageData(id, 0, 0);
  // 줄인 크기에서 만든 가림막을 키울 때 계단이 지지 않게 살짝 번졌다가 다시 또렷하게
  return c;
}
const diff = (d, i, r, g, b, a) => Math.max(Math.abs(d[i] - r), Math.abs(d[i + 1] - g), Math.abs(d[i + 2] - b), Math.abs(d[i + 3] - a));

// 비슷한 색: 누른 곳과 색이 비슷한 곳. tol 0~100, contiguous면 이어진 곳만
export function selWand(op, img, x, y, tol = 20, contiguous = true) { selMask(op, wandMask(img, x, y, tol, contiguous)); }
// 누른 곳과 비슷한 색인 곳을 흰 가림 그림(캔버스)으로. max = 찾을 때 쓰는 가장 긴 쪽 (채우기는 더 크게 봐서 가장자리가 또렷해요)
export function wandMask(img, x, y, tol = 20, contiguous = true, max = 1280) {
  const { s, W, H, d } = work(img, max), X = Math.min(W - 1, Math.max(0, Math.round(x * s))), Y = Math.min(H - 1, Math.max(0, Math.round(y * s)));
  const j = (Y * W + X) * 4, r = d[j], g = d[j + 1], b = d[j + 2], a = d[j + 3], T = tol * 2.55, on = new Uint8Array(W * H);
  if (!contiguous) { for (let i = 0; i < W * H; i++) if (diff(d, i * 4, r, g, b, a) <= T) on[i] = 1; }
  else {
    const st = [Y * W + X]; on[Y * W + X] = 1;
    while (st.length) {
      const p = st.pop(), px = p % W, py = (p - px) / W;
      for (const [nx, ny] of [[px - 1, py], [px + 1, py], [px, py - 1], [px, py + 1]]) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const q = ny * W + nx; if (on[q] || diff(d, q * 4, r, g, b, a) > T) continue;
        on[q] = 1; st.push(q);
      }
    }
  }
  return maskFrom(on, W, H);
}

const NB = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [1, 1, 1.414]];
// 마법 붓: 그은 자리에서 옆으로 번지되, 색이 확 바뀌는 곳(선·경계)은 넘지 못해요.
// pts = 그은 점들(그림판 좌표), size = 붓 굵기(그림판 px), spread 0~100 = 얼마나 멀리 번질지
export function selMagic(op, img, pts, size = 28, spread = 35) {
  const { s, W, H, d } = work(img), N = W * H, rw = Math.max(1.5, size / 2 * s), t = spread / 100;
  // 선 지도: 이웃과의 색 차이
  const edge = new Float32Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = (y * W + x) * 4; let m = 0;
    for (let k = 0; k < 4; k++) { const gx = Math.abs(d[i + 4 + k] - d[i - 4 + k]), gy = Math.abs(d[i + W * 4 + k] - d[i - W * 4 + k]); if (gx > m) m = gx; if (gy > m) m = gy; }
    edge[y * W + x] = Math.min(1, Math.max(0, (m - 18) / 110));
  }
  // 그은 선을 씨앗으로, 그은 곳의 색들을 '고를 색'으로
  const sc = mk(W, H), sg = sc.getContext('2d', { willReadFrequently: true });
  sg.strokeStyle = sg.fillStyle = '#fff'; sg.lineCap = sg.lineJoin = 'round'; sg.lineWidth = rw * 2;
  sg.beginPath(); pts.forEach((p, i) => i ? sg.lineTo(p.x * s, p.y * s) : sg.moveTo(p.x * s, p.y * s));
  if (pts.length === 1) { sg.arc(pts[0].x * s, pts[0].y * s, rw, 0, Math.PI * 2); sg.fill(); } else sg.stroke();
  const sd = sg.getImageData(0, 0, W, H).data, proto = [];
  for (const p of pts) {
    const X = Math.min(W - 1, Math.max(0, Math.round(p.x * s))), Y = Math.min(H - 1, Math.max(0, Math.round(p.y * s))), i = (Y * W + X) * 4;
    if (proto.length < 24 && proto.every(q => diff(d, i, q[0], q[1], q[2], q[3]) > 14)) proto.push([d[i], d[i + 1], d[i + 2], d[i + 3]]);
  }
  const far = i => { let m = 255; for (const q of proto) { const v = diff(d, i * 4, q[0], q[1], q[2], q[3]); if (v < m) m = v; } return m; };
  // 가까운 것부터 번지기 (값이 작은 칸부터). 한 칸 값 = 기본 + 선을 넘는 값 + 고른 색과 다른 정도
  const budget = rw * (2.5 + 9 * t) + (0.03 + 0.4 * t * t) * Math.max(W, H), colTol = 26 + 60 * t;
  const dist = new Float32Array(N).fill(Infinity), B = Math.ceil(budget) + 2, bk = Array.from({ length: B }, () => []);
  for (let i = 0; i < N; i++) if (sd[i * 4 + 3] > 127) { dist[i] = 0; bk[0].push(i); }
  for (let b = 0; b < B; b++) {
    const q = bk[b];
    for (let k = 0; k < q.length; k++) {
      const p = q[k]; if (Math.floor(dist[p]) !== b) continue;
      const px = p % W, py = (p - px) / W;
      for (const [ox, oy, step] of NB) {
        const nx = px + ox, ny = py + oy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx, e = edge[n], f = far(n);
        if (f > colTol * 1.6) continue;
        const nd = dist[p] + step + e * e * budget * 1.4 + Math.max(0, f - colTol * 0.4) / colTol * 3;
        if (nd < dist[n] && nd <= budget) { dist[n] = nd; const bi = Math.floor(nd); if (bi < B) (bi === b ? q : bk[bi]).push(n); }
      }
    }
  }
  const on = new Uint8Array(N); for (let i = 0; i < N; i++) if (dist[i] <= budget) on[i] = 1;
  selMask(op, maskFrom(on, W, H));
}
