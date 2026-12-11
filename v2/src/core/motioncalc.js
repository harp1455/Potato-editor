// 움직임 계산 (fx.gen.js의 animPrep·animAt과 똑같은 방법 + 새 칸). 화면·설정을 안 써서 일꾼(Worker)에서도 써요
export const NEW = ['bl', 'cp', 'ls', 'gw', 'rgb', 'col'];
const ID = { tx: 0, ty: 0, sx: 1, sy: 1, r: 0, rx: 0, ry: 0, kx: 0, ky: 0, op: 1, bl: 0, cp: 1, ls: 0, gw: 1, rgb: 0, col: null };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const bezC = new Map();
function bezier(e) {
  const k = e.join(','); if (bezC.has(k)) return bezC.get(k);
  const [x1, y1, x2, y2] = e, cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = t => ((ax * t + bx) * t + cx) * t, Y = t => ((ay * t + by) * t + cy) * t, dX = t => (3 * ax * t + 2 * bx) * t + cx;
  const f = x => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x; for (let i = 0; i < 8; i++) { const d = dX(t); if (Math.abs(d) < 1e-6) break; t -= (X(t) - x) / d; }
    if (t < 0 || t > 1 || Math.abs(X(t) - x) > 1e-3) { let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { t = (lo + hi) / 2; if (X(t) < x) lo = t; else hi = t; } }
    return Y(t);
  };
  bezC.set(k, f); return f;
}
// 움직임 데이터 → 계산에 쓰는 모양 (칸마다 [진행도, 값, 이징])
export function prepData(A) {
  const def = A.ease || [0.25, 0.1, 0.25, 1], easeAt = new Map();
  for (const [o, f] of A.kf) if (f.ease) easeAt.set(o, f.ease);
  const idv = p => (p === 'tx' || p === 'ty' ? [0, 'px'] : ID[p]), S = {};
  const T = ['tx', 'ty', 'sx', 'sy', 'r', 'rx', 'ry', 'kx', 'ky'];
  for (const p of [...T, 'op', ...NEW]) {
    const plain = !T.includes(p);   // 진하기·새 칸은 적힌 칸에서만, 변형은 변형 칸(_t)에서만 (빠진 값은 처음 값)
    if (NEW.includes(p) && !A.kf.some(([, f]) => f[p] !== undefined)) continue;
    const st = [];
    for (const [o, f] of A.kf) {
      if (plain ? f[p] === undefined : !f._t) continue;
      const v = f[p] === undefined ? idv(p) : f[p], e = easeAt.get(o) || def;
      if (st.length && st[st.length - 1][0] === o) st[st.length - 1] = [o, v, e]; else st.push([o, v, e]);
    }
    if (p === 'col') { if (!st.length) continue; if (st[0][0] > 0) st.unshift([0, st[0][1], easeAt.get(0) || def]); if (st[st.length - 1][0] < 1) st.push([1, st[st.length - 1][1], def]); S[p] = st; continue; }   // 색은 처음·끝을 가장 가까운 색으로
    if (!st.length || st[0][0] > 0) st.unshift([0, idv(p), easeAt.get(0) || def]);
    if (st[st.length - 1][0] < 1) st.push([1, idv(p), def]);
    S[p] = st;
  }
  const o = String(A.origin || 'center').split(/\s+/);
  const R = { S, ox: o.includes('left') ? -0.5 : o.includes('right') ? 0.5 : 0, oy: o.includes('top') ? -0.5 : o.includes('bottom') ? 0.5 : 0, dur: A.dur || 1, cpDir: A.cpDir || 'ltr', cpSoft: A.cpSoft ?? 0.15 };
  return R;
}
const rgbOf = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const hex2 = v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');
// 진행도 p(0~1)의 모양. animAt과 같은 값 + 새 칸(있을 때만)
export function atPrepped(R, p, w, h, base) {
  const o = { tx: 0, ty: 0, sx: 1, sy: 1, r: 0, rx: 0, ry: 0, kx: 0, ky: 0, op: 1, ox: 0, oy: 0 }; if (!R) return o;
  for (const k in R.S) {
    const st = R.S[k]; let i = 0; while (i < st.length - 2 && p > st[i + 1][0]) i++;
    const a = st[i], b = st[i + 1] || a, span = b[0] - a[0], q = span > 0 ? bezier(a[2])(clamp((p - a[0]) / span, 0, 1)) : 1;
    if (k === 'col') { const A = rgbOf(a[1]), B = rgbOf(b[1]); o.col = '#' + A.map((v, j) => hex2(v + (B[j] - v) * q)).join(''); continue; }
    const val = v => (Array.isArray(v) ? v[0] * (v[1] === '%' ? (k === 'tx' ? w : h) / 100 : base) : v);
    o[k] = val(a[1]) + (val(b[1]) - val(a[1])) * q;
  }
  if (o.bl != null) o.bl *= base; if (o.rgb != null) o.rgb *= base;   // 흐림·색 번짐은 px (화면 짧은 쪽 1000 기준)
  if (o.cp != null) { o.cpDir = R.cpDir; o.cpSoft = R.cpSoft; }
  o.ox = R.ox * w; o.oy = R.oy * h; return o;
}

// animApply가 거는 변환을 2×3 행렬 [a, b, c, d, e, f] (캔버스 setTransform 순서)로. 요소 가운데가 (0,0)
export function matrixOf(o) {
  const D = Math.PI / 180, mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  let m = [1, 0, 0, 1, o.tx + o.ox, o.ty + o.oy];
  if (o.r) { const c = Math.cos(o.r * D), s = Math.sin(o.r * D); m = mul(m, [c, s, -s, c, 0, 0]); }
  if (o.kx || o.ky) m = mul(m, [1, Math.tan(o.ky * D), Math.tan(o.kx * D), 1, 0, 0]);
  let sx = o.sx * Math.cos(o.ry * D), sy = o.sy * Math.cos(o.rx * D);
  if (Math.abs(sx) < 1e-3) sx = 1e-3; if (Math.abs(sy) < 1e-3) sy = 1e-3;
  m = mul(m, [sx, 0, 0, sy, 0, 0]);
  return mul(m, [1, 0, 0, 1, -o.ox, -o.oy]);
}
