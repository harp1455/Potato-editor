// 내 움직임의 새 칸 그리기 (흐림 bl · 드러내기 cp · 자간 ls · 후광 gw · 채움색 col · 색 번짐 rgb) 와 글자 순서(order)
// 값이 없거나 0이면 아무것도 안 해서 예전 그리기와 똑같아요.
export const NEWK = ['bl', 'cp', 'ls', 'gw', 'col', 'rgb'];
// 여러 움직임(있는 동안 + 나타날·사라질 때)의 새 칸을 하나로: 흐림·자간·색 번짐은 더하고, 드러내기·후광은 곱하고, 색은 나중 것
export function mergeFx(A, v) {
  if (!v) return A;
  for (const k of NEWK) {
    if (v[k] == null) continue; A = A ? { ...A } : {};
    if (k === 'bl' || k === 'rgb' || k === 'ls') A[k] = (A[k] || 0) + v[k];
    else if (k === 'cp' || k === 'gw') A[k] = (A[k] ?? 1) * v[k];
    else A[k] = v[k];
    if (k === 'cp') { A.cpDir = v.cpDir || 'ltr'; A.cpSoft = v.cpSoft ?? 0.15; }
  }
  return A;
}
export const fxOn = X => !!X && ((X.bl || 0) > 0.3 || (X.cp ?? 1) < 0.999 || Math.abs(X.ls || 0) > 1e-3 || (X.gw ?? 1) !== 1 || !!X.col || (X.rgb || 0) > 0.3);
// 모양을 바꾸는 칸(채움색·후광)이 있으면 바꾼 모양 (글자 그림 캐시가 넘치지 않게 색은 8단계로 맞춰요)
const q8 = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); if (!m) return c; const n = parseInt(m[1], 16); return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.min(255, Math.round(v / 8) * 8).toString(16).padStart(2, '0')).join(''); };
export function lookOf(o, X) {
  if (!X || (!X.col && (X.gw ?? 1) === 1)) return o;
  const L = { ...o }; if (X.col) L.color = q8(X.col); if ((X.gw ?? 1) !== 1) L.glow = Math.round((o.glow || 0) * Math.max(0, X.gw) * 10) / 10; return L;
}
// 글자마다 순서: 몇 번째로 나오는지 (ltr 왼쪽부터 · rtl 오른쪽부터 · center 가운데부터 · random 정해진 뒤섞기)
const permCache = new Map();
export function rankOf(order, i, n, seedStr) {
  if (!order || order === 'ltr') return i;
  if (order === 'rtl') return n - 1 - i;
  if (order === 'center') return Math.floor(Math.abs(i - (n - 1) / 2));
  if (order === 'random') {
    const key = n + '|' + seedStr; let P = permCache.get(key);
    if (!P) { let s = 2166136261; for (const ch of String(seedStr)) s = Math.imul(s ^ ch.charCodeAt(0), 16777619); const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0) / 4294967296;
      P = Array.from({ length: n }, (_, k) => k); for (let k = n - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [P[k], P[j]] = [P[j], P[k]]; } if (permCache.size > 50) permCache.clear(); permCache.set(key, P); }
    return P[i] ?? i;
  }
  return i;
}
export const maxRank = (order, n) => (n <= 0 ? 0 : order === 'center' ? Math.floor((n - 1) / 2) : n - 1);
// 그림 b를 (x, y, dw, dh)에 새 칸을 넣어 그려요
let SCR = null;
function scratch(w, h) { if (!SCR) SCR = document.createElement('canvas'); if (SCR.width < w) SCR.width = w; if (SCR.height < h) SCR.height = h; return SCR; }
let SCR2 = null;
function tint(src, w, h, col) {
  if (!SCR2) SCR2 = document.createElement('canvas'); if (SCR2.width < w) SCR2.width = w; if (SCR2.height < h) SCR2.height = h;
  const q = SCR2.getContext('2d'); q.save(); q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = 'source-over'; q.clearRect(0, 0, w, h); q.drawImage(src, 0, 0, w, h, 0, 0, w, h);
  q.globalCompositeOperation = 'source-in'; q.fillStyle = col; q.fillRect(0, 0, w, h); q.restore(); return SCR2;
}
function wipe(q, ox, oy, W, H, cp, dir, soft) {   // (ox, oy, W, H) 상자 안에서 cp만큼 드러나는 가림막
  const horiz = dir !== 'ttb' && dir !== 'btt', s = Math.max(0.001, soft);
  const gr = horiz ? q.createLinearGradient(ox, 0, ox + W, 0) : q.createLinearGradient(0, oy, 0, oy + H), stop = (t, a) => gr.addColorStop(Math.min(1, Math.max(0, t)), `rgba(0,0,0,${a})`);
  if (dir === 'center') { const e = cp * (1 + s) * 0.5, a = 0.5 - e, b = a + s * 0.5; stop(0, 0); stop(a, 0); stop(b, 1); stop(1 - b, 1); stop(1 - a, 0); stop(1, 0); }
  else { const e = cp * (1 + s), rev = dir === 'rtl' || dir === 'btt', f = t => (rev ? 1 - t : t); if (rev) { stop(f(e), 0); stop(f(e - s), 1); } else { stop(e - s, 1); stop(e, 0); } }
  q.fillStyle = gr; q.fillRect(0, 0, q.canvas.width, q.canvas.height);
}
export function drawFx(g, b, x, y, dw, dh, X) {
  let src = b, sx = 0, sy = 0, sw = b.width, sh = b.height, X0 = x, Y0 = y, DW = dw, DH = dh;
  const cut = (X.cp ?? 1) < 0.999, bl = (X.bl || 0) > 0.3 ? X.bl : 0;
  if (cut && X.cp <= 0) return;
  if (cut || bl) {   // 흐림·드러내기는 글자 크기만 한 작은 그림에서 (화면 전체에 filter를 걸면 아주 느려요)
    const T = g.getTransform ? g.getTransform() : { a: 1, b: 0 }, k = Math.max(0.25, Math.min(4, Math.hypot(T.a, T.b))), M = bl ? Math.ceil(bl * k * 2.5) + 1 : 0;
    const w = Math.max(1, Math.ceil(dw * k)), h = Math.max(1, Math.ceil(dh * k)), W = w + 2 * M, H = h + 2 * M;
    const c = scratch(W, H), q = c.getContext('2d'); q.save(); q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = 'copy'; q.clearRect(0, 0, c.width, c.height); q.globalCompositeOperation = 'source-over';
    if (bl) q.filter = `blur(${(bl * k).toFixed(2)}px)`;
    q.drawImage(b, M, M, w, h); q.filter = 'none';
    if (cut) { q.globalCompositeOperation = 'destination-in'; wipe(q, M, M, w, h, X.cp, X.cpDir || 'ltr', X.cpSoft ?? 0.15); }
    q.restore(); src = c; sw = W; sh = H; X0 = x - M / k; Y0 = y - M / k; DW = dw * W / w; DH = dh * H / h;
  }
  g.drawImage(src, sx, sy, sw, sh, X0, Y0, DW, DH);
  if ((X.rgb || 0) > 0.3) {   // 색 번짐: 붉은 그림자는 왼쪽, 푸른 그림자는 오른쪽으로 어긋나게
    const a0 = g.globalAlpha, op0 = g.globalCompositeOperation; g.globalCompositeOperation = 'screen'; g.globalAlpha = a0 * 0.85;
    for (const [col, dx] of [['#ff2020', -X.rgb], ['#20e8ff', X.rgb]]) { const t = tint(src, sw, sh, col); g.drawImage(t, 0, 0, sw, sh, X0 + dx, Y0, DW, DH); }
    g.globalAlpha = a0; g.globalCompositeOperation = op0;
  }
}
// 줄 전체 드러내기를 글자 하나의 드러내기로 (글자가 줄에서 차지하는 자리에 맞춰 경계를 옮겨요)
export function cpForGlyph(X, x0, gw, W) {
  if (!X || (X.cp ?? 1) >= 0.999) return X;
  const dir = X.cpDir || 'ltr', s = X.cpSoft ?? 0.15;
  if (dir !== 'ltr' && dir !== 'rtl') return X;
  const e = X.cp * (1 + s) * W, el = dir === 'ltr' ? e - x0 : e - (W - x0 - gw), sl = s * W / gw;
  return { ...X, cp: Math.max(0, Math.min(1, el / ((1 + sl) * gw))), cpSoft: sl };
}
