// 영상에서 따오기: 영상 속 자막(글자)의 움직임을 재서 '내 움직임'과 꾸밈으로 만들어요.
// 움직임 재는 스킬(.claude/skills/text-motion-clone, 파이썬)과 같은 방법을 그대로 옮겼어요. AI는 쓰지 않아요.
// 화면·설정을 안 써서 일꾼(Worker)에서 돌아요. 프레임은 { n, W, H, F: [Uint8Array(W*H*3) RGB] }.
import { prepData, atPrepped, matrixOf } from './motioncalc.js';
import { textMask } from './textmask.js';

const K_GLYPH = 0.922;          // 한글 글자 잉크 높이 / 글자 크기 (테두리 빼고)
const CY_OFF = 0.04;            // 잉크 가운데가 요소 가운데보다 위인 정도 (글자 크기 배수)
export const CH = ['tx', 'ty', 'sx', 'sy', 'r', 'op', 'bl', 'cp', 'ls', 'gw', 'rgb', 'cr', 'cg', 'cb'];
const REST0 = { tx: 0, ty: 0, sx: 1, sy: 1, r: 0, op: 1, bl: 0, cp: 1, ls: 0, gw: 1, rgb: 0, cr: 1, cg: 1, cb: 1 };
const GEO = ['tx', 'ty', 'sx', 'sy', 'r', 'bl'];

// ================= 작은 셈 도구 (numpy 대신) =================
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export function pct(vals, q) {        // numpy.percentile (선형)
  const s = Float64Array.from(vals).sort(), n = s.length; if (!n) return NaN;
  const pos = (n - 1) * q / 100, lo = Math.floor(pos), hi = Math.min(n - 1, lo + 1);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
const median = v => pct(v, 50);
const sum = a => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; };
const maxOf = a => { let m = -Infinity; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; };
const argmax = a => { let k = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[k]) k = i; return k; };
const argmin = a => { let k = 0; for (let i = 1; i < a.length; i++) if (a[i] < a[k]) k = i; return k; };
const interp = (x, xp, fp, left, right) => {      // numpy.interp
  const n = xp.length; if (!n) return NaN;
  if (x <= xp[0]) return left === undefined ? fp[0] : (x < xp[0] ? left : fp[0]);
  if (x >= xp[n - 1]) return right === undefined ? fp[n - 1] : (x > xp[n - 1] ? right : fp[n - 1]);
  let i = 0; while (i < n - 2 && x > xp[i + 1]) i++;
  const d = xp[i + 1] - xp[i]; return d ? fp[i] + (fp[i + 1] - fp[i]) * (x - xp[i]) / d : fp[i];
};
const hexc = c => '#' + c.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
const fromHex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
// 2×2 대칭 행렬 [[a,b],[b,c]]의 고유값(작은 것부터)과 고유벡터(열, 오른손 좌표)
function eigh2(a, b, c) {
  const tr = (a + c) / 2, d = Math.hypot((a - c) / 2, b), l0 = tr - d, l1 = tr + d;
  let vx, vy;
  if (Math.abs(b) > 1e-14 * (Math.abs(a) + Math.abs(c) + 1e-300)) {
    const p = [b, l0 - a], q = [l0 - c, b]; const u = Math.hypot(p[0], p[1]) >= Math.hypot(q[0], q[1]) ? p : q;
    const nn = Math.hypot(u[0], u[1]); vx = u[0] / nn; vy = u[1] / nn;
  } else if (a <= c) { vx = 1; vy = 0; } else { vx = 0; vy = 1; }
  return { ev: [l0, l1], Q: [[vx, -vy], [vy, vx]] };
}
const mm2 = (A, B) => [[A[0][0] * B[0][0] + A[0][1] * B[1][0], A[0][0] * B[0][1] + A[0][1] * B[1][1]], [A[1][0] * B[0][0] + A[1][1] * B[1][0], A[1][0] * B[0][1] + A[1][1] * B[1][1]]];
const tr2 = A => [[A[0][0], A[1][0]], [A[0][1], A[1][1]]];
// 2개 미지수 최소제곱 (numpy lstsq처럼 계수가 모자라면 가장 작은 답)
function lstsq2(A0, A1, r) {
  let a = 0, b = 0, c = 0, u = 0, v = 0;
  for (let i = 0; i < r.length; i++) { a += A0[i] * A0[i]; b += A0[i] * A1[i]; c += A1[i] * A1[i]; u += A0[i] * r[i]; v += A1[i] * r[i]; }
  const { ev, Q } = eigh2(a, b, c), tol = Math.max(Math.abs(ev[1]), 1e-300) * 1e-12;
  let x0 = 0, x1 = 0;
  for (let k = 0; k < 2; k++) { const l = ev[k]; if (Math.abs(l) <= tol) continue; const q0 = Q[0][k], q1 = Q[1][k], t = (q0 * u + q1 * v) / l; x0 += q0 * t; x1 += q1 * t; }
  return [x0, x1];
}

// ================= 그림 도구 =================
const lumOf = (fr, N) => { const y = new Float32Array(N); for (let i = 0, j = 0; i < N; i++, j += 3) y[i] = (0.299 * fr[j] + 0.587 * fr[j + 1] + 0.114 * fr[j + 2]) / 255; return y; };
function edgeE(y, W, H) {
  let s = 0;
  for (let r = 0; r < H; r++) { const o = r * W; for (let x = 0; x < W - 1; x++) s += Math.abs(y[o + x + 1] - y[o + x]); }
  for (let r = 0; r < H - 1; r++) { const o = r * W; for (let x = 0; x < W; x++) s += Math.abs(y[o + W + x] - y[o + x]); }
  return s;
}
// 프레임들(Uint8)의 화소마다 가운데 값 → Float32 0~1
function medU8(Fs, idx, len) {
  const out = new Float32Array(len), cnt = new Uint16Array(256), m = idx.length, k1 = Math.floor((m - 1) / 2), k2 = Math.ceil((m - 1) / 2);
  for (let i = 0; i < len; i++) {
    cnt.fill(0); for (const f of idx) cnt[Fs[f][i]]++;
    let acc = 0, v1 = -1, v2 = -1;
    for (let v = 0; v < 256; v++) { acc += cnt[v]; if (v1 < 0 && acc > k1) v1 = v; if (acc > k2) { v2 = v; break; } }
    out[i] = (v1 + v2) / 2 / 255;
  }
  return out;
}
function medF32(As, N) {        // Float32 프레임들의 화소마다 가운데 값
  const out = new Float32Array(N), n = As.length, t = new Float32Array(n), k1 = Math.floor((n - 1) / 2), k2 = Math.ceil((n - 1) / 2);
  for (let i = 0; i < N; i++) { for (let f = 0; f < n; f++) t[f] = As[f][i]; t.sort(); out[i] = (t[k1] + t[k2]) / 2; }
  return out;
}
// 가장자리를 늘여 붙인 상자 흐림 (반지름 r)
function boxBlur(a, W, H, r) {
  if (r <= 0) return a;
  const k = 2 * r + 1, t = new Float32Array(W * H), o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { const b = y * W; let s = 0; for (let j = -r; j <= r; j++) s += a[b + clamp(j, 0, W - 1)]; for (let x = 0; x < W; x++) { t[b + x] = s / k; s += a[b + clamp(x + r + 1, 0, W - 1)] - a[b + clamp(x - r, 0, W - 1)]; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let j = -r; j <= r; j++) s += t[clamp(j, 0, H - 1) * W + x]; for (let y = 0; y < H; y++) { o[y * W + x] = s / k; s += t[clamp(y + r + 1, 0, H - 1) * W + x] - t[clamp(y - r, 0, H - 1) * W + x]; } }
  return o;
}
// 가우스 흐림 (가장자리를 늘여 붙임, 표준편차 s 화소)
export function gauss(a, W, H, s) {
  if (s < 0.3) return a;
  const r = Math.ceil(s * 3), k = new Float64Array(2 * r + 1); let ks = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-i * i / (2 * s * s)); ks += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= ks;
  const t = new Float32Array(W * H), o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { const b = y * W; for (let x = 0; x < W; x++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * a[b + clamp(x + i, 0, W - 1)]; t[b + x] = v; } }
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * t[clamp(y + i, 0, H - 1) * W + x]; o[y * W + x] = v; }
  return o;
}
// 바깥이 0인 가우스 흐림 (큰 흐림은 상자 흐림 세 번으로 빠르게)
function gaussZero(a, W, H, s) {
  if (s < 0.3) return a;
  if (s < 3) {
    const r = Math.ceil(s * 3), k = new Float64Array(2 * r + 1); let ks = 0;
    for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-i * i / (2 * s * s)); ks += k[i + r]; }
    for (let i = 0; i < k.length; i++) k[i] /= ks;
    const t = new Float32Array(W * H), o = new Float32Array(W * H);
    for (let y = 0; y < H; y++) { const b = y * W; for (let x = 0; x < W; x++) { let v = 0; for (let i = Math.max(-r, -x); i <= Math.min(r, W - 1 - x); i++) v += k[i + r] * a[b + x + i]; t[b + x] = v; } }
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) { let v = 0; for (let i = Math.max(-r, -y); i <= Math.min(r, H - 1 - y); i++) v += k[i + r] * t[(y + i) * W + x]; o[y * W + x] = v; }
    return o;
  }
  const n = 3, wI = Math.sqrt(12 * s * s / n + 1); let wl = Math.floor(wI); if (wl % 2 === 0) wl--; const wu = wl + 2;
  const m = Math.round((12 * s * s - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  let cur = a;
  for (let p = 0; p < n; p++) {
    const r = ((p < m ? wl : wu) - 1) / 2, k = 2 * r + 1, t = new Float32Array(W * H), o = new Float32Array(W * H);
    for (let y = 0; y < H; y++) { const b = y * W; let v = 0; for (let j = 0; j <= Math.min(r, W - 1); j++) v += cur[b + j]; for (let x = 0; x < W; x++) { t[b + x] = v / k; if (x + r + 1 < W) v += cur[b + x + r + 1]; if (x - r >= 0) v -= cur[b + x - r]; } }
    for (let x = 0; x < W; x++) { let v = 0; for (let j = 0; j <= Math.min(r, H - 1); j++) v += t[j * W + x]; for (let y = 0; y < H; y++) { o[y * W + x] = v / k; if (y + r + 1 < H) v += t[(y + r + 1) * W + x]; if (y - r >= 0) v -= t[(y - r) * W + x]; } }
    cur = o;
  }
  return cur;
}
// 한 칸 넓히기 (8방향, 파이썬 np.roll처럼 끝은 반대쪽과 이어져요)
function grow(m, W, H) {
  const o = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!m[y * W + x]) continue;
    for (let dy = -1; dy <= 1; dy++) { const yy = (y + dy + H) % H; for (let dx = -1; dx <= 1; dx++) o[yy * W + (x + dx + W) % W] = 1; }
  }
  return o;
}
const roll2 = (a, W, H, dy, dx) => { const o = new Float32Array(W * H); for (let y = 0; y < H; y++) { const yy = (((y + dy) % H) + H) % H; for (let x = 0; x < W; x++) o[yy * W + (((x + dx) % W) + W) % W] = a[y * W + x]; } return o; };
// 프레임 한 장의 가로 구간 [x0, x1) 잘라내기
const cut = (a, W, H, x0, x1) => { if (x0 === 0 && x1 === W) return a; const w = x1 - x0, o = new Float32Array(w * H); for (let y = 0; y < H; y++) o.set(a.subarray(y * W + x0, y * W + x1), y * w); return o; };

// ================= 바탕과 잉크 =================
function background(V) {
  const { n, W, H, F } = V, N = W * H, e = F.map(fr => edgeE(lumOf(fr, N), W, H));
  const lo = Math.min(...e), hi = Math.max(...e);
  if (hi - lo > 0.15 * hi) {
    const pick = e.map((v, i) => (v <= lo + 0.03 * (hi - lo) ? i : -1)).filter(i => i >= 0);
    const B = medU8(F, pick, N * 3), eb = edgeE(lumF(B, N), W, H);
    if (eb < lo + 0.35 * (hi - lo) && eb < 0.5 * hi) return [B, 'empty-frames'];
  }
  return [medU8(F, [...Array(n).keys()], N * 3), 'median'];
}
const lumF = (B, N) => { const y = new Float32Array(N); for (let i = 0, j = 0; i < N; i++, j += 3) y[i] = 0.299 * B[j] + 0.587 * B[j + 1] + 0.114 * B[j + 2]; return y; };
function inkOf(fr, B, N) { const a = new Float32Array(N); for (let i = 0, j = 0; i < N; i++, j += 3) { const r = fr[j] / 255 - B[j], g = fr[j + 1] / 255 - B[j + 1], b = fr[j + 2] / 255 - B[j + 2]; a[i] = Math.sqrt(r * r + g * g + b * b); } return a; }
function chMedian(img, sel, N) { const out = [0, 0, 0]; for (let c = 0; c < 3; c++) { const v = []; for (let i = 0; i < N; i++) if (sel[i]) v.push(img[i * 3 + c]); out[c] = median(v); } return out; }
// 바탕을 못 구할 때(글자가 늘 보일 때): 글자 채움색에 가까운 정도를 잉크로
function keyInk(V, fill) {
  const { n, W, H, F } = V, N = W * H, Med = medU8(F, [...Array(n).keys()], N * 3);
  if (!fill) {
    const y = lumF(Med, N), Y = new Float32Array(N); for (let i = 0; i < N; i++) Y[i] = y[i] * 255;
    const sm = new Uint8Array(N), cnt = textMask(Y, W, H, 2, sm, { a: new Float32Array(N), b: new Float32Array(N) });
    if (cnt > 50) fill = chMedian(Med, sm, N);
    else { const t = pct(y, 99.5), sel = y.map(v => (v >= t ? 1 : 0)); fill = chMedian(Med, sel, N); }
  }
  const A0 = F.map(fr => { const a = new Float32Array(N); for (let i = 0, j = 0; i < N; i++, j += 3) { const r = fr[j] / 255 - fill[0], g = fr[j + 1] / 255 - fill[1], b = fr[j + 2] / 255 - fill[2]; a[i] = clamp(1 - Math.sqrt(r * r + g * g + b * b) / 0.35, 0, 1); } return a; });
  const md = medF32(A0, N), t = new Float32Array(N); let r0 = H, r1 = -1;
  for (let i = 0; i < N; i++) if (md[i] > 0.15) { t[i] = 1; const r = (i / W) | 0; if (r < r0) r0 = r; if (r > r1) r1 = r; }
  const rad = r1 >= 0 ? Math.max(3, Math.floor(0.45 * (r1 - r0 + 1))) : 3;
  const bb = boxBlur(t, W, H, rad), m = bb.map(v => clamp(v * 6, 0, 1)), inv = m.map(v => 1 - v), den = gauss(inv, W, H, 6), B = new Float32Array(N * 3);
  for (let c = 0; c < 3; c++) {
    const ch = new Float32Array(N); for (let i = 0; i < N; i++) ch[i] = Med[i * 3 + c] * inv[i];
    const num = gauss(ch, W, H, 6); for (let i = 0; i < N; i++) B[i * 3 + c] = den[i] > 0.05 ? num[i] / Math.max(den[i], 1e-6) : Med[i * 3 + c];
  }
  return [B, A0];
}
function prepare(V, fill) {
  const N = V.W * V.H; let [B, how] = background(V), A0;
  if (how === 'median') { [B, A0] = keyInk(V, fill); how = 'fill-key'; } else A0 = V.F.map(fr => inkOf(fr, B, N));
  // 문턱: 모든 잉크 값의 60번째 백분위 × 3 (값이 아주 많으면 고르게 뽑아서)
  const tot = A0.length * N, step = Math.max(1, Math.floor(tot / 2e6)), smp = new Float32Array(Math.ceil(tot / step)); let k = 0;
  for (let i = 0; i < tot; i += step) smp[k++] = A0[(i / N) | 0][i % N];
  const thr = Math.max(0.04, pct(smp.subarray(0, k), 60) * 3);
  const A = A0.map(a => a.map(v => (v > thr ? v - thr : 0)));
  return { B, A, how, A0 };
}

// ================= 기준 프레임과 글자 나누기 =================
function pickReference(A, N) {
  const n = A.length, mass = A.map(sum), mx = Math.max(...mass), d = [Infinity];
  for (let i = 1; i < n; i++) { let s = 0; const a = A[i], b = A[i - 1]; for (let j = 0; j < N; j++) s += Math.abs(a[j] - b[j]); d.push(s); }
  const fin = d.slice(1).map(v => v / Math.max(mx, 1e-9)), thr = fin.length ? Math.max(0.0015, 4 * pct(fin, 5)) : 0.01;
  const still = d.map((v, i) => v < thr * mx && mass[i] >= 0.5 * mx);
  let best = null, i = 0;
  while (i < n) { if (!still[i]) { i++; continue; } let j = i; while (j + 1 < n && still[j + 1]) j++; if (!best || j - i > best[1] - best[0]) best = [i, j]; i = j + 1; }
  if (!best || best[1] - best[0] < 2) { const k = argmax(mass); return [k, [k, k]]; }
  return [Math.max(best[0] - 1, 0), best];
}
function splitGlyphs(a, W, H, lineH) {
  const col = new Float64Array(W); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) col[x] += a[y * W + x];
  const thr = maxOf(col) * 0.02, segs = []; let i = 0;
  while (i < W) { if (!(col[i] > thr)) { i++; continue; } let j = i; while (j + 1 < W && col[j + 1] > thr) j++; segs.push([i, j + 1]); i = j + 1; }
  if (!segs.length) return [];
  const merged = [segs[0]];
  for (const s of segs.slice(1)) { const L = merged[merged.length - 1], g = s[0] - L[1], wn = s[1] - L[0]; if (g < 0.18 * lineH && wn <= 1.05 * lineH) L[1] = s[1]; else merged.push(s); }
  return merged;
}

// ================= 모멘트 =================
function moments(a, w, H, x0) {      // a: 잘라낸 [H, w], 좌표는 x0부터
  let m = 0, sx = 0, sy = 0, mx = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const v = a[y * w + x]; m += v; sx += v * (x + x0); sy += v * y; if (v > mx) mx = v; }
  if (m <= 1e-6) return null;
  const cx = sx / m, cy = sy / m; let cxx = 0, cxy = 0, cyy = 0, g2 = 0; const big = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, v = a[i], dx = x + x0 - cx, dy = y - cy; cxx += v * dx * dx; cxy += v * dx * dy; cyy += v * dy * dy;
    const gx = w < 2 ? 0 : x === 0 ? a[i + 1] - v : x === w - 1 ? v - a[i - 1] : (a[i + 1] - a[i - 1]) / 2;
    const gy = H < 2 ? 0 : y === 0 ? a[i + w] - v : y === H - 1 ? v - a[i - w] : (a[i + w] - a[i - w]) / 2;
    g2 += gx * gx + gy * gy; if (v > 0.05 * mx) big.push(v);
  }
  return { m, c: [cx, cy], C: [[cxx / m, cxy / m], [cxy / m, cyy / m]], g2, amp: big.length ? pct(big, 90) : 0 };
}
function solve(M, R, sig0 = 0.7, fix = null) {
  if (!M) return null;
  const { ev, Q } = eigh2(R.C[0][0], R.C[0][1], R.C[1][1]);
  let sig = fix == null ? 0 : fix, out = null;
  for (let it = 0; it < 6; it++) {
    const C = [[M.C[0][0] - sig * sig, M.C[0][1]], [M.C[1][0], M.C[1][1] - sig * sig]], C2 = mm2(mm2(tr2(Q), C), Q);
    const E = eigh2(C2[0][0], (C2[0][1] + C2[1][0]) / 2, C2[1][1]), lam = E.ev.map(v => Math.max(v, 1e-6)), Vv = E.Q;
    const longRef = ev[1] > 2 * ev[0]; let best = null;
    for (let perm of [[0, 1], [1, 0]]) {
      if (longRef && perm[0] !== 0) continue;
      if (!longRef && ev[1] < 1.3 * ev[0]) perm = [0, 1];
      const v = [Vv[0][perm[0]], Vv[1][perm[0]]]; let ang = Math.atan2(v[1], v[0]);
      ang = (((ang + Math.PI / 2) % Math.PI) + Math.PI) % Math.PI - Math.PI / 2;
      const s0 = Math.sqrt(lam[perm[0]] / Math.max(ev[0], 1e-6)), s1 = Math.sqrt(lam[perm[1]] / Math.max(ev[1], 1e-6));
      if (!best || Math.abs(ang) < Math.abs(best[0])) best = [ang, s0, s1];
    }
    const [ang, s0, s1] = best, horiz = Math.abs(Q[0][0]) >= Math.abs(Q[1][0]), [sx, sy] = horiz ? [s0, s1] : [s1, s0];
    const op = M.m / Math.max(R.m * sx * sy, 1e-9), sl = (sx + sy) / 2, st = op * op * sl * sig0 * R.g2 / Math.max(M.g2, 1e-12);
    const nsig = fix == null ? Math.min(40, Math.sqrt(Math.max(0, st * st - sig0 * sig0))) : fix;
    out = { tx: M.c[0] - R.c[0], ty: M.c[1] - R.c[1], sx, sy, r: ang * 180 / Math.PI, op, bl: nsig };
    if (Math.abs(nsig - sig) < 0.05) break;
    sig = nsig;
  }
  out.amp = M.amp / Math.max(R.amp, 1e-9);
  return out;
}
function fillColor(fr, a, B, N, W, H) {
  const mx = maxOf(a), hi = new Uint8Array(N); for (let i = 0; i < N; i++) hi[i] = a[i] > 0.85 * mx ? 1 : 0;
  const er = hi.slice(), at = (y, x) => hi[(((y % H) + H) % H) * W + (((x % W) + W) % W)];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (er[i]) er[i] = at(y - 1, x) & hi[i] & at(y + 1, x) & hi[i] & at(y, x - 1) & at(y, x + 1); }
  const pick = sum(er) > 20 ? er : hi, Fv = i => fr[i] / 255;
  const fill = [0, 1, 2].map(c => { const v = []; for (let i = 0; i < N; i++) if (pick[i]) v.push(Fv(i * 3 + c)); return median(v); });
  return fill;
}

// ================= 프레임마다 재기 =================
const mat = r => { const a = r.r * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [[c * r.sx, -s * r.sy], [s * r.sx, c * r.sy]]; };
function findPivot(rows, cref, P0, lim) {
  let A = [[1e-3, 0], [0, 1e-3]], b = [1e-3 * P0[0], 1e-3 * P0[1]], wAll = 0;
  for (const r of rows) {
    if (!r.ok || r.m < 0.3) continue;
    const Mx = mat(r), Bm = [[Mx[0][0] - 1, Mx[0][1]], [Mx[1][0], Mx[1][1] - 1]], w = Math.min(1, r.m);
    const a = [r.tx - (Bm[0][0] * cref[0] + Bm[0][1] * cref[1]), r.ty - (Bm[1][0] * cref[0] + Bm[1][1] * cref[1])], BtB = mm2(tr2(Bm), Bm);
    A = [[A[0][0] + w * BtB[0][0], A[0][1] + w * BtB[0][1]], [A[1][0] + w * BtB[1][0], A[1][1] + w * BtB[1][1]]];
    b = [b[0] - w * (Bm[0][0] * a[0] + Bm[1][0] * a[1]), b[1] - w * (Bm[0][1] * a[0] + Bm[1][1] * a[1])];
    wAll += w * (Bm[0][0] ** 2 + Bm[0][1] ** 2 + Bm[1][0] ** 2 + Bm[1][1] ** 2);
  }
  if (wAll < 0.05) return P0.slice();
  const det = A[0][0] * A[1][1] - A[0][1] * A[1][0], P = [(A[1][1] * b[0] - A[0][1] * b[1]) / det, (-A[1][0] * b[0] + A[0][0] * b[1]) / det];
  const d = [P[0] - P0[0], P[1] - P0[1]], nn = Math.hypot(d[0], d[1]);
  return nn > lim ? [P0[0] + d[0] * lim / nn, P0[1] + d[1] * lim / nn] : P;
}
function pivotFix(rows, cref, P) {
  const d = [cref[0] - P[0], cref[1] - P[1]];
  for (const r of rows) { const Mx = mat(r), m = [Mx[0][0] * d[0] + Mx[0][1] * d[1], Mx[1][0] * d[0] + Mx[1][1] * d[1]]; r.tx += d[0] - m[0]; r.ty += d[1] - m[1]; }
}
// 이 프레임 잉크 ≈ 진하기 × 흐린(기준 잉크): 흐림 크기(px)와 진하기
function fitBlur(target, template, w, H, guess) {
  const pad = Math.floor(Math.min(60, 3 * Math.max(guess, 4))), W2 = w + 2 * pad, H2 = H + 2 * pad, t = new Float32Array(W2 * H2), m = new Float32Array(W2 * H2);
  for (let y = 0; y < H; y++) { t.set(target.subarray(y * w, y * w + w), (y + pad) * W2 + pad); m.set(template.subarray(y * w, y * w + w), (y + pad) * W2 + pad); }
  const err = s => { const b = gaussZero(m, W2, H2, s); let bb = 0, bt = 0; for (let i = 0; i < b.length; i++) { bb += b[i] * b[i]; bt += b[i] * t[i]; } if (bb <= 0) return [1e18, 0]; const op = bt / bb; let e = 0; for (let i = 0; i < b.length; i++) { const d = t[i] - op * b[i]; e += d * d; } return [e, op]; };
  const grid = [0, 1, 2, 3, 4, 6, 8, 11, 15, 20, 26, 34, 44], E = grid.map(s => err(s)[0]), i = argmin(E); let sg;
  if (i > 0 && i < grid.length - 1) { let lo = grid[i - 1], hi = grid[i + 1]; for (let k = 0; k < 8; k++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (err(a)[0] < err(b)[0]) hi = b; else lo = a; } sg = (lo + hi) / 2; } else sg = grid[i];
  return [sg, Math.max(0, err(sg)[1])];
}
function track(V, A, ref, { lo = 0.08, win = null, A0 = null, S = null } = {}) {
  const { W, H } = V, n = A.length, [x0, x1] = win || [0, W], w = x1 - x0, sub = i => cut(A[i], W, H, x0, x1);
  const R = moments(sub(ref), w, H, x0), rows = []; let Rr = null, tpl = null;
  for (let i = 0; i < n; i++) {
    const a = sub(i), Mi = moments(a, w, H, x0), m = Mi ? Mi.m : 0;
    let s = Mi && m > lo * R.m ? solve(Mi, R) : null;
    if (s && A0 && s.bl > 1.5) {
      const Z = S || A0;
      if (!Rr) { const z = cut(Z[ref], W, H, x0, x1), md = median(z); tpl = z.map(v => v - md); Rr = moments(tpl.map(Math.abs), w, H, x0); }
      const z = cut(Z[i], W, H, x0, x1), md = median(z), tg = z.map(v => v - md), sh = roll2(tpl, w, H, Math.round(s.ty), Math.round(s.tx));
      const [sg] = fitBlur(tg, sh, w, H, s.bl), Mr = moments(S ? tg.map(v => Math.max(v, 0)) : tg, w, H, x0);
      if (Mr && Rr) { const s2 = solve(Mr, Rr, 0.7, sg); s2.op = s.op; s = s2; }
    }
    rows.push({ m: m / R.m, ok: !!s, ...(s || {}) });
  }
  for (const rng of [[...Array(ref).keys()].reverse(), [...Array(n - ref - 1).keys()].map(k => k + ref + 1)]) {
    let prev = 0;
    for (const i of rng) { const r = rows[i]; if (!r.ok) continue; let a = r.r; while (a - prev > 90) a -= 180; while (a - prev < -90) a += 180; r.r = a; prev = a; }
  }
  const ok = rows.map((r, i) => (r.ok ? i : -1)).filter(i => i >= 0);
  rows.forEach((r, i) => {
    if (r.ok || !ok.length) return;
    const near = ok.slice().sort((p, q) => Math.abs(p - i) - Math.abs(q - i))[0];
    const side = ok.filter(j => (j > i) === (near > i)).sort((p, q) => Math.abs(p - i) - Math.abs(q - i)).slice(0, 2);
    for (const k of GEO) {
      let v;
      if (side.length === 2 && ['tx', 'ty', 'sx', 'sy', 'r'].includes(k)) { const [a, b] = side, va = rows[a][k], vb = rows[b][k]; v = va + (vb - va) * (i - a) / (b - a); } else v = rows[side[0]][k];
      if (k === 'sx' || k === 'sy') v = Math.max(0.02, v);
      r[k] = v;
    }
    r.op = Math.min(1.2, r.m / Math.max(r.sx * r.sy, 1e-3)); r.amp = 0;
  });
  if (A0) {
    const raw = A0.map(a => sum(cut(a, W, H, x0, x1))); let lo2 = Math.min(...raw); lo2 = lo2 < 0.2 * raw[ref] ? lo2 : 0; const den = Math.max(raw[ref] - lo2, 1e-9);
    rows.forEach((r, i) => { r.raw = (raw[i] - lo2) / den; r.op = Math.min(1.2, r.raw / Math.max(r.sx * r.sy, 0.02)); });
  }
  if (S) {
    const ss = S.map(a => sum(cut(a, W, H, x0, x1))), den = ss[ref];
    if (Math.abs(den) > 1e-6) rows.forEach((r, i) => { r.op = Math.min(1.2, Math.max(0, ss[i] / den / Math.max(r.sx * r.sy, 0.02))); });
  }
  return [R, rows];
}
function restSpan(A, N) { const [, best] = pickReference(A, N); if (best[1] - best[0] < 2) return null; return [Math.max(best[0] - 1, 0), best[1]]; }
function lagDiff(A, N, l) { const n = A.length; let s = 0; for (let f = l; f < n; f++) { const a = A[f], b = A[f - l]; for (let j = 0; j < N; j++) s += Math.abs(a[j] - b[j]); } return s / ((n - l) * N); }
function period(A, N) {
  const n = A.length; let best = null;
  for (let lag = 3; lag < Math.max(4, Math.floor(n / 2) + 1); lag++) { if (lag >= n) break; const d = lagDiff(A, N, lag); if (!best || d < best[1] - 1e-12) best = [lag, d]; }
  if (!best) return n;
  const lag = best[0], ds = [lag - 1, lag, lag + 1].map(l => (l >= 3 && l < n ? lagDiff(A, N, l) : null));
  if (!ds.includes(null)) { const den = ds[0] - 2 * ds[1] + ds[2]; if (den > 1e-12) return lag + 0.5 * (ds[0] - ds[2]) / den; }
  return lag;
}
function decide(A, N, kind = 'auto', A0 = null) {
  const n = A.length, mass = A.map(sum), mx = Math.max(...mass); let vis = mass.map(v => v > 0.005 * mx);
  if (A0) { const raw = A0.map(sum), lo = Math.min(...raw), hi = Math.max(...raw); vis = raw.map(v => (v - lo) / Math.max(hi - lo, 1e-9) > 0.004); }
  let rs = restSpan(A, N); const note = [];
  if (kind === 'auto') {
    const both = mass[0] > 0.5 * mx && mass[n - 1] > 0.5 * mx;
    if (rs && both && rs[1] - rs[0] < 0.4 * n) {
      const lag = Math.round(period(A, N));
      if (lag >= 3 && lag <= Math.floor(n / 2)) { const dT = lagDiff(A, N, lag), dH = lagDiff(A, N, Math.max(1, Math.floor(lag / 2))); if (dT < 0.35 * dH) rs = null; }
    }
    if (!rs) kind = 'loop';
    else {
      const pre = rs[0] > 1, post = rs[1] < n - 2; kind = post && !pre ? 'out' : 'in';
      if (pre && post) note.push('나타나기와 사라지기가 다 있어 나타나기만 쟀어요');
      if (!pre && !post) note.push('움직임이 거의 없어요');
    }
  }
  if ((kind === 'in' || kind === 'out') && !rs) { const k = argmax(mass); rs = [k, k]; note.push('멈춘 구간을 못 찾아 글자가 가장 진한 프레임을 기준으로 했어요'); }
  if (kind === 'in') { const f1 = Math.max(0, vis.indexOf(true)); return { kind, ref: Math.floor((rs[0] + rs[1] + 1) / 2), f1, fb: rs[0], note }; }
  if (kind === 'out') { const fl = vis.lastIndexOf(true) >= 0 ? vis.lastIndexOf(true) : n - 1; return { kind, ref: Math.floor((rs[0] + rs[1]) / 2), fl, fa: rs[1], note }; }
  const T = period(A, N), ref = mass[0] > 0.3 * mx ? 0 : argmax(mass.slice(0, Math.max(3, Math.ceil(T))));
  return { kind: 'loop', ref, T, fa: ref, note };
}
function onsetFrom(rows, f1, step) {
  const q = r => ('raw' in r ? r.raw / Math.max(r.sx * r.sy, 0.05) : r.m), pts = [];
  for (let k = 0; k < 3; k++) { const i = f1 + k * step; if (i >= 0 && i < rows.length) pts.push(q(rows[i])); }
  const a = pts[0];
  if (a > 0.6 || pts.length < 2) return step > 0 ? f1 : f1 + 1;
  let best = null;
  for (const g of [1, 1.5, 2]) { const r = pts.map(x => Math.max(x, 0) ** (1 / g)), curv = r.length === 3 ? Math.abs(r[2] - 2 * r[1] + r[0]) : 0; if (!best || curv < best[0] - 1e-9) best = [curv, r]; }
  const r = best[1], sl = r[1] - r[0]; let back = sl > 1e-6 ? r[0] / sl : 1; back = clamp(back, 0, 2);
  return step > 0 ? f1 - back : f1 + back;
}
function glyphWindows(A, W, H, ref, lineH) {
  const spans = splitGlyphs(A[ref], W, H, lineH); if (spans.length < 2) return [spans, []];
  const cuts = [0, ...spans.slice(0, -1).map((s, i) => Math.floor((s[1] + spans[i + 1][0]) / 2)), W];
  return [spans, spans.map((_, i) => [cuts[i], cuts[i + 1]])];
}
function glyphShift(curves, n, step = 0.05, span = null) {
  const base = curves[0], out = [0]; span = span || n / 2;
  const K = Math.floor((2 * span + 1e-9) / step + 1e-9);
  for (const c of curves.slice(1)) {
    let best = null;
    for (let k = 0; k <= K; k++) {
      const s = -span + k * step; let d = 0;
      for (let f = 0; f < n; f++) { const x = f - s; let b; if (x <= 0) b = base[0]; else if (x >= n - 1) b = base[n - 1]; else { const i = Math.floor(x); b = base[i] + (base[i + 1] - base[i]) * (x - i); } d += (c[f] - b) ** 2; }
      d /= n; if (!best || d < best[1]) best = [s, d];
    }
    out.push(best[0]);
  }
  return out;
}

// ================= 새 칸 재기 =================
function bbox(a, W, H, frac = 0.25) { const t = frac * maxOf(a); let x0 = W, x1 = -1, y0 = H, y1 = -1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[y * W + x] > t) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, x1 + 1, y0, y1 + 1]; }
function wipeScan(A, W, H, ref) {
  const n = A.length, ar = A[ref], [x0, x1, y0, y1] = bbox(ar, W, H), colOf = a => { const c = new Float64Array(x1 - x0); for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) c[x - x0] += a[y * W + x]; return c; };
  const rowOf = a => { const r = new Float64Array(H); for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) r[y] += a[y * W + x]; return r; };
  const colR = colOf(ar), rowR = rowOf(ar), mr = sum(ar), cx = (x1 - x0) / 2, out = [];
  for (let f = 0; f < n; f++) {
    const a = A[f], m = sum(a) / Math.max(mr, 1e-9);
    if (m < 0.02 || m > 0.98) { out.push(null); continue; }
    const col = colOf(a), row = rowOf(a); let best = null;
    for (const d of ['ltr', 'rtl', 'ttb', 'btt', 'center']) {
      let pf, pr, L;
      if (d === 'center') {
        const dist = [...col].map((_, i) => Math.floor(Math.abs(i + 0.5 - cx))); L = Math.max(...dist) + 1; pf = new Float64Array(L); pr = new Float64Array(L);
        dist.forEach((k, i) => { pf[k] += col[i]; pr[k] += colR[i]; });
      } else {
        [pf, pr] = d === 'ltr' || d === 'rtl' ? [col, colR] : [row, rowR];
        if (d === 'rtl' || d === 'btt') { pf = pf.slice().reverse(); pr = pr.slice().reverse(); }
        L = pf.length;
      }
      const tot = sum(pr), vis = Math.min(1, sum(pf) / Math.max(tot, 1e-9)), Cr = []; let acc = 0; for (let i = 0; i < L; i++) { acc += pr[i]; Cr.push(acc / Math.max(tot, 1e-9)); }
      const half = interp(vis, Cr, [...Array(L).keys()].map(i => i + 1)), pmx = maxOf(pr), sig = [...pr].map(v => v > 0.05 * pmx);
      let far = 0; for (let i = 0; i < L; i++) if (pf[i] > 0.05 * pmx && sig[i]) far = i + 1;
      const ramp = Math.max(0, 2 * (far - half)), reg = []; for (let i = 0; i < L; i++) if (sig[i] && i < half - ramp / 2 - 1) reg.push(pf[i] / pr[i]);
      const ratio = reg.length >= 2 ? sum(reg) / reg.length : vis < 0.25 ? 1 : 0, hid = (L - far) / L;
      if (ratio < 0.85 || ratio > 1.15 || hid < 0.04) continue;
      const cu = half - ramp / 2 - 1;
      if (cu >= 2) {
        const c = Math.floor(cu); let dd = 0, rs = 0;
        const add = (y, x) => { const i = y * W + x; dd += Math.abs(a[i] - ar[i]); rs += ar[i]; };
        if (d === 'ltr') { for (let y = 0; y < H; y++) for (let x = x0; x < Math.min(x0 + c, W); x++) add(y, x); }
        else if (d === 'rtl') { for (let y = 0; y < H; y++) for (let x = Math.max(x1 - c, 0); x < x1; x++) add(y, x); }
        else if (d === 'ttb') { for (let y = y0; y < Math.min(y0 + c, H); y++) for (let x = 0; x < W; x++) add(y, x); }
        else if (d === 'btt') { for (let y = Math.max(y1 - c, 0); y < y1; y++) for (let x = 0; x < W; x++) add(y, x); }
        else { for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) if (Math.abs(x - x0 + 0.5 - cx) < cu) add(y, x); }
        if (dd > 0.3 * Math.max(rs, 1e-9)) continue;
      }
      if (!best || hid > best[0]) best = [hid, d, half, ramp, L];
    }
    if (!best) { out.push(null); continue; }
    const [, d, half, ramp, L] = best;
    out.push({ dir: d, pos: half, ramp, len: L, lo: d === 'ltr' || d === 'rtl' || d === 'center' ? x0 : y0 });
  }
  return out;
}
function wipeDecide(Wp, A, ref) {
  const mr = sum(A[ref]), trans = A.filter(a => { const m = sum(a) / Math.max(mr, 1e-9); return m > 0.02 && m < 0.98; }).length, ds = Wp.filter(Boolean).map(w => w.dir);
  if (ds.length < 2 || !trans) return null;
  const cnt = {}; for (const d of ds) cnt[d] = (cnt[d] || 0) + 1;
  const best = Object.keys(cnt).sort((p, q) => cnt[q] - cnt[p])[0];
  return cnt[best] >= 0.6 * trans ? best : null;
}
function fillTrack(V, A, B, rows) {
  const N = V.W * V.H;
  return V.F.map((fr, f) => {
    const a = A[f], op = rows[f].op ?? 1, mx = maxOf(a);
    if (mx <= 0 || op < 0.35) return null;
    const pick = []; for (let i = 0; i < N; i++) if (a[i] >= 0.75 * mx) pick.push(i);
    if (pick.length < 6) return null;
    return [0, 1, 2].map(c => clamp(median(pick.map(i => B[i * 3 + c])) + median(pick.map(i => fr[i * 3 + c] / 255 - B[i * 3 + c])) / Math.max(op, 0.35), 0, 1));
  });
}
function chroma(V, B, A, ref, ops) {
  const { W, H, F } = V, N = W * H, ar = A[ref], mx = Math.max(maxOf(ar), 1e-9); let le = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W - 1; x++) le += Math.max(0, clamp(ar[y * W + x] / mx, 0, 1) - clamp(ar[y * W + x + 1] / mx, 0, 1));
  le = Math.max(le, 1e-6);
  const ex = f => { const fr = F[f]; let r = 0, c = 0; for (let i = 0, j = 0; i < N; i++, j += 3) { const dr = fr[j] / 255 - B[j], dg = fr[j + 1] / 255 - B[j + 1], db = fr[j + 2] / 255 - B[j + 2], k = dr - (dg + db) / 2; if (k > 0) r += k; else c -= k; } return [r / le, c / le]; };
  const [r0, c0] = ex(ref);
  return F.map((_, f) => { const [r, c] = ex(f), dr = r - r0, dc = c - c0, op = Math.max(0.3, ops ? ops[f] : 1); return dr > 0.15 && dc > 0.15 && Math.min(dr, dc) > 0.4 * Math.max(dr, dc) ? 0.5 * (dr + dc) / op : 0; });
}
function spacing(A, W, H, ref, ng, fs) {
  if (ng < 2) return null;
  const occ = a => { const c = new Float64Array(W); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) c[x] += a[y * W + x]; const t = 0.04 * Math.max(maxOf(c), 1e-9); let o = 0, x0 = -1, x1 = -1; for (let x = 0; x < W; x++) if (c[x] > t) { o++; if (x0 < 0) x0 = x; x1 = x; } return [o, x0 >= 0 ? x1 - x0 + 1 : 0]; };
  const [o0, e0] = occ(A[ref]), mref = maxOf(A[ref]);
  return A.map(a => { if (maxOf(a) <= 0.05 * mref) return null; const [o, e] = occ(a); return [(e - e0 - (o - o0)) / (fs * (ng - 1)), o / Math.max(o0, 1)]; });
}
const GLOW_G = [0, 4, 8, 12, 16, 24, 32, 40], GLOW_M = [0, 0.02, 0.094, 0.354, 0.58, 0.93, 1.33, 1.75];
function glowOf(mass, fs) { const m = mass * 50.4 / Math.max(fs, 1e-6); return m >= GLOW_M[GLOW_M.length - 1] ? GLOW_G[GLOW_G.length - 1] + (m - GLOW_M[GLOW_M.length - 1]) / 0.052 : interp(m, GLOW_M, GLOW_G); }
function halo(fr, B, a, W, H, rings = 40) {
  const N = W * H, mx = Math.max(maxOf(a), 1e-9); let inside = new Uint8Array(N); for (let i = 0; i < N; i++) inside[i] = a[i] > 0.25 * mx ? 1 : 0;
  const prof = [], colr = [];
  for (let k = 0; k < rings; k++) {
    const g = grow(inside, W, H), ring = []; for (let i = 0; i < N; i++) if (g[i] && !inside[i]) ring.push(i); inside = g;
    if (!ring.length) break;
    prof.push(median(ring.map(i => { const r = fr[i * 3] / 255 - B[i * 3], gg = fr[i * 3 + 1] / 255 - B[i * 3 + 1], b = fr[i * 3 + 2] / 255 - B[i * 3 + 2]; return Math.sqrt(r * r + gg * gg + b * b); })));
    colr.push([0, 1, 2].map(c => median(ring.map(i => fr[i * 3 + c] / 255))));
  }
  if (prof.length < 4) return null;
  const M = sum(prof.slice(2)); if (M < 0.05) return null;
  return { M, color: colr[2] };
}

// ================= 모양 =================
function lookOf(V, A, B, ref, fillHint) {
  const { W, H } = V, N = W * H, a = A[ref], fr = V.F[ref], mx = maxOf(a), on = new Uint8Array(N);
  let xs0 = W, xs1 = -1, ys0 = H, ys1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[y * W + x] > 0.25 * mx) { on[y * W + x] = 1; if (x < xs0) xs0 = x; if (x > xs1) xs1 = x; if (y < ys0) ys0 = y; if (y > ys1) ys1 = y; }
  const inkW = xs1 - xs0 + 1, inkH = ys1 - ys0 + 1;
  let fill = fillColor(fr, a, B, N, W, H); if (fillHint) fill = fromHex(fillHint);
  const dist = (i, c) => { const r = fr[i * 3] / 255 - c[0], g = fr[i * 3 + 1] / 255 - c[1], b = fr[i * 3 + 2] / 255 - c[2]; return Math.sqrt(r * r + g * g + b * b); };
  const dfill = new Float32Array(N), dbg = new Float32Array(N);
  for (let i = 0; i < N; i++) { dfill[i] = dist(i, fill); const r = fr[i * 3] / 255 - B[i * 3], g = fr[i * 3 + 1] / 255 - B[i * 3 + 1], b = fr[i * 3 + 2] / 255 - B[i * 3 + 2]; dbg[i] = Math.sqrt(r * r + g * g + b * b); }
  let fm = new Uint8Array(N); for (let i = 0; i < N; i++) fm[i] = on[i] && dfill[i] < 0.2 ? 1 : 0;
  if (sum(fm) < 20) fm = on.slice();
  let inside = fm; const rings = [];
  for (let d = 1; d < 26; d++) {
    const g = grow(inside, W, H), ring = []; for (let i = 0; i < N; i++) if (g[i] && !inside[i]) ring.push(i); inside = g;
    if (!ring.length) break;
    rings.push([median(ring.map(i => dbg[i])), [0, 1, 2].map(c => median(ring.map(i => fr[i * 3 + c] / 255))), median(ring.map(i => dfill[i]))]);
  }
  let stroke = null, w = 0;
  if (rings.length >= 2) {
    let cnt = 0;
    for (let k = 0; k < rings.length; k++) {
      const [db, col, df] = rings[k];
      if (db > 0.05 && (df > 0.25 || k > 0)) { if (k >= 2 && (Math.max(...col.map((v, j) => Math.abs(v - rings[1][1][j]))) > 0.15 || db < 0.6 * rings[1][0])) break; cnt++; } else break;
    }
    const cols = rings.slice(1, cnt).map(r => r[1]), cs = cols.length ? cols : [rings[0][1]], col = [0, 1, 2].map(j => median(cs.map(c => c[j])));
    if (cnt >= 1 && Math.hypot(col[0] - fill[0], col[1] - fill[1], col[2] - fill[2]) > 0.25) { stroke = col; w = cnt - 0.5; }
  }
  let other = stroke; if (!other) other = [0, 1, 2].map(c => { const v = []; for (let i = 0; i < N; i++) if (on[i]) v.push(B[i * 3 + c]); return median(v); });
  const den = Math.max(Math.hypot(fill[0] - other[0], fill[1] - other[1], fill[2] - other[2]), 0.1), prof = new Float64Array(H);
  for (let y = 0; y < H; y++) { let m = 0; for (let x = 0; x < W; x++) { const i = y * W + x; if (on[i]) m = Math.max(m, clamp(1 - dfill[i] / den, 0, 1)); } prof[y] = m; }
  const idx = []; for (let y = 0; y < H; y++) if (prof[y] >= 0.5) idx.push(y);
  const cross = (i, j) => { const pa = prof[i], pb = j >= 0 && j < H ? prof[j] : 0; return i + (j - i) * (pa - 0.5) / Math.max(pa - pb, 1e-6); };
  const fillH = idx.length ? cross(idx[idx.length - 1], idx[idx.length - 1] + 1) - cross(idx[0], idx[0] - 1) : inkH;
  const fs = Math.max(4, fillH / K_GLYPH), sw = stroke ? Math.round(Math.min(40, 2 * w / fs * 100)) : 0;
  let leftFree = true; if (xs0 > 0) for (let y = 0; y < H; y++) if (on[y * W + xs0 - 1]) leftFree = false;
  return { fill, stroke, fs, sw, inkW: inkW + (stroke && leftFree ? 2 * w : 0), inkH, cx: (xs0 + xs1 + 1) / 2, cy: (ys0 + ys1 + 1) / 2 };
}
function elemSize(L, inkw) { const fs = L.fs, swp = fs * L.sw / 100, pad = swp + 4 * fs / 160; return [Math.max(1, inkw - swp + 0.03 * fs) + 2 * pad, 1.25 * fs + 2 * pad]; }

// ================= 값 모으기 =================
function rowVec(r, ew, eh, REST) {
  const c = r.col;
  return [r.tx / ew * 100, r.ty / eh * 100, r.sx, r.sy, r.r, Math.min(1.2, Math.max(0, r.op)), r.bl ?? 0, r.cp ?? 1, r.ls ?? 0, r.gw ?? 1, r.rgb ?? 0, ...(c ? c : [REST.cr, REST.cg, REST.cb])];
}
function samplesIn(rows, tOf, t0, t1, ew, eh, gone, REST) {
  const P = [], Vv = [];
  rows.forEach((r, i) => { const p = (tOf(i) - t0) / (t1 - t0); if (p > 0 && p < 1 && r.m > 0) { P.push(p); Vv.push(rowVec(r, ew, eh, REST)); } });
  let v0;
  if (Vv.length >= 2) v0 = CH.map((_, c) => Vv[0][c] + (Vv[0][c] - Vv[1][c]) * P[0] / Math.max(P[1] - P[0], 1e-6));
  else v0 = Vv.length ? Vv[0].slice() : CH.map(c => REST[c]);
  v0[2] = Math.max(0.02, v0[2]); v0[3] = Math.max(0.02, v0[3]); v0[6] = Math.min(Math.max(0, v0[6]), 1.5 * Math.max(0, ...Vv.map(v => v[6]))); v0[7] = clamp(v0[7], 0, 1); v0[9] = Math.max(0, v0[9]); v0[10] = Math.max(0, v0[10]);
  for (const c of [11, 12, 13]) v0[c] = clamp(v0[c], 0, 1);
  if (gone) v0[5] = 0;
  v0[5] = clamp(v0[5], 0, 1.2);
  return [[0, ...P, 1], [v0, ...Vv, CH.map(c => REST[c])]];
}
function pool(P, Vv, n) {
  const g = [...Array(n).keys()].map(k => k / (n - 1)), outP = [], outV = [], h = 0.5 / (n - 1);
  g.forEach((q, k) => {
    let sel = P.map(p => Math.abs(p - q) <= h + 1e-9);
    if (k === 0 || k === n - 1) { const eq = P.map(p => p === q); if (eq.some(Boolean)) sel = eq; }
    const pick = Vv.filter((_, i) => sel[i]); if (!pick.length) return;
    outP.push(q); outV.push(pick[0].map((_, c) => sum(pick.map(v => v[c])) / pick.length));
  });
  return [outP, outV];
}

// ================= 키프레임으로 줄이기 =================
const XG = [...Array(21).keys()].map(i => i / 20);
function tOfX(x1, x2, x) { const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx; let lo = 0, hi = 1; for (let k = 0; k < 40; k++) { const t = (lo + hi) / 2, X = ((ax * t + bx) * t + cx) * t; if (X < x) lo = t; else hi = t; } return (lo + hi) / 2; }
function easeEval(e, x) { const [x1, y1, x2, y2] = e, t = tOfX(x1, x2, clamp(x, 0, 1)); return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3; }
function fitEase(u, D, Y, w) {
  const C = D.length, sw = w.map(Math.sqrt);
  if (!u.length || D.every((d, c) => Math.abs(d) * sw[c] < 1e-9)) return [[0, 0, 1, 1], Y.map((y, i) => y.map((v, c) => v - D[c] * u[i]))];
  let best = null;
  for (const x1 of XG) for (const x2 of XG) {
    const t = u.map(x => tOfX(x1, x2, x)), b1 = t.map(v => 3 * (1 - v) ** 2 * v), b2 = t.map(v => 3 * (1 - v) * v * v), b3 = t.map(v => v ** 3);
    const A0 = [], A1 = [], r = [];
    for (let i = 0; i < u.length; i++) for (let c = 0; c < C; c++) { const s = sw[c] * D[c]; A0.push(b1[i] * s); A1.push(b2[i] * s); r.push((Y[i][c] - D[c] * b3[i]) * sw[c]); }
    let [y1, y2] = lstsq2(A0, A1, r); y1 = clamp(y1, -1.5, 2.5); y2 = clamp(y2, -1.5, 2.5);
    let cost = 1e-3 * ((x1 - y1) ** 2 + (x2 - y2) ** 2); const res = u.map((_, i) => { const E = b1[i] * y1 + b2[i] * y2 + b3[i]; return Y[i].map((v, c) => { const d = v - D[c] * E; cost += d * d * w[c]; return d; }); });
    if (!best || cost < best[0]) best = [cost, [x1, y1, x2, y2], res];   // 곧은 이징을 아주 조금 더 좋게 쳐요 (값이 몇 개 없을 때 늘 같은 답)
  }
  return [best[1], best[2]];
}
function keyframes(p, Vv, tol, maxKf = 12) {
  const w = tol.map(t => 1 / t ** 2), keys = new Map([[0, null], [p.length - 1, null]]), stack = [[0, p.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(), inner = []; for (let i = a + 1; i < b; i++) inner.push(i);
    const u = inner.map(i => (p[i] - p[a]) / Math.max(p[b] - p[a], 1e-9)), D = Vv[b].map((v, c) => v - Vv[a][c]), Y = inner.map(i => Vv[i].map((v, c) => v - Vv[a][c]));
    const [e, res] = fitEase(u, D, Y, w); keys.set(a, e);
    if (inner.length && keys.size < maxKf) {
      const err = res.map(r => Math.max(...r.map((v, c) => Math.abs(v) / tol[c]))), k = argmax(err);
      if (err[k] > 1) { const m = inner[k]; keys.set(m, null); stack.push([a, m], [m, b]); }
    }
  }
  return [...keys.entries()].sort((x, y) => x[0] - y[0]);
}
function maxError(p, Vv, kfs, tol) {
  let worst = 0;
  for (let j = 0; j < kfs.length - 1; j++) {
    const [a, e] = kfs[j], b = kfs[j + 1][0];
    for (let i = a; i <= b; i++) { const E = easeEval(e, (p[i] - p[a]) / Math.max(p[b] - p[a], 1e-9)); for (let c = 0; c < tol.length; c++) worst = Math.max(worst, Math.abs(Vv[a][c] + (Vv[b][c] - Vv[a][c]) * E - Vv[i][c]) / tol[c]); }
  }
  return worst;
}

// ================= 새 칸 (드러내기·채움색·색 번짐·자간·후광) =================
function measureNew(V, A, B, rows, ref, L, ew, eh, PY, Rc) {
  const { W, H, F } = V, N = W * H, n = F.length, out = {};
  const Wp = wipeScan(A, W, H, ref), wd = wipeDecide(Wp, A, ref);
  if (wd) {
    const softs = [];
    Wp.forEach((w, f) => {
      const r = rows[f];
      if (w && w.dir === wd) {
        let cp, s;
        if (wd !== 'center') {
          const [size, loE] = wd === 'ltr' || wd === 'rtl' ? [ew, L.cx - ew / 2] : [eh, PY - eh / 2];
          const half = w.lo + (wd === 'ltr' || wd === 'ttb' ? w.pos : w.len - w.pos), eHalf = wd === 'ltr' || wd === 'ttb' ? (half - loE) / size : (loE + size - half) / size;
          s = w.ramp / size; cp = (eHalf + s / 2) / (1 + s);
        } else { s = 2 * w.ramp / ew; const e = w.pos / ew + s / 4; cp = 2 * e / (1 + s); }
        softs.push(s); Object.assign(r, { tx: 0, ty: 0, sx: 1, sy: 1, r: 0, bl: 0, op: 1, cp: clamp(cp, 0, 1) });
      } else Object.assign(r, { tx: 0, ty: 0, sx: 1, sy: 1, r: 0, bl: 0, op: 1, cp: null });
    });
    const known = rows.map((r, f) => [f, r.cp]).filter(x => x[1] != null);
    rows.forEach((r, f) => { if (r.cp != null) return; const mm = r.m; r.cp = mm <= 0.02 || mm >= 0.98 || !known.length ? (mm >= 0.5 ? 1 : 0) : interp(f, known.map(x => x[0]), known.map(x => x[1])); });
    out.cpDir = wd; out.cpSoft = softs.length ? clamp(median(softs), 0.01, 1) : 0.15;
  }
  // 채움색
  const cols = fillTrack(V, A, B, rows), fref = cols[ref] || L.fill;
  const dev = cols.map((c, f) => (c && rows[f].op >= 0.6 && (rows[f].bl ?? 0) < 1 ? Math.max(...c.map((v, j) => Math.abs(v - fref[j]))) : null)).filter(v => v != null);
  if (dev.filter(d => d > 0.12).length >= 2) {
    const amx = maxOf(A[ref]), Bm = [0, 1, 2].map(c => { const v = []; for (let i = 0; i < N; i++) if (A[ref][i] > 0.25 * amx) v.push(B[i * 3 + c]); return median(v); });
    let last = fref;
    rows.forEach((r, f) => {
      const c = cols[f] || last; last = c; r.col = c;
      const cf = Math.hypot(c[0] - Bm[0], c[1] - Bm[1], c[2] - Bm[2]) / Math.max(Math.hypot(fref[0] - Bm[0], fref[1] - Bm[1], fref[2] - Bm[2]), 1e-6);
      if (cf > 0.2) r.op = Math.min(1.2, r.op / cf);
    });
  }
  // 색 번짐
  chroma(V, B, A, ref, rows.map(r => r.op)).forEach((v, f) => { rows[f].rgb = v; if (v > 1) rows[f].bl = 0; });
  // 자간
  const sp = spacing(A, W, H, ref, Math.max(2, Math.round(L.inkW / L.fs)), L.fs);
  if (sp && !wd) {
    const vals = sp.filter((s, f) => s && rows[f].op >= 0.6 && (rows[f].bl ?? 0) < 1), big = vals.filter(s => Math.abs(s[0]) > 0.03);
    if (big.length >= 2 && big.every(s => Math.abs(s[1] - 1) < 0.08)) {
      const amx = maxOf(A[ref]); let xa = W, xb = -1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (A[ref][y * W + x] > 0.25 * amx) { if (x < xa) xa = x; if (x > xb) xb = x; }
      const bias = Rc[0] - (xa + xb + 1) / 2;
      rows.forEach((r, f) => { const s = sp[f]; if (s) { r.ls = s[0]; r.sx = 1; r.tx -= r.ls * bias; } });
    }
  }
  // 후광
  const H0 = halo(F[ref], B, A[ref], W, H), g0 = H0 ? glowOf(H0.M, L.fs) : 0;
  if (g0 >= 3) {
    const bc = [0, 1, 2].map(c => { const v = new Float32Array(N); for (let i = 0; i < N; i++) v[i] = B[i * 3 + c]; return median(v); });
    const amx = maxOf(A[ref]); let core = new Uint8Array(N); for (let i = 0; i < N; i++) core[i] = A[ref][i] > 0.6 * amx ? 1 : 0;
    for (let k = 0; k < 2; k++) { const inv = core.map(v => 1 - v), g = grow(inv, W, H); core = core.map((v, i) => (v && !g[i] ? 1 : 0)); }
    const ops = {}; let u = null, c0 = 0;
    const proj = (f, i) => (F[f][i * 3] / 255 - bc[0]) * u[0] + (F[f][i * 3 + 1] / 255 - bc[1]) * u[1] + (F[f][i * 3 + 2] / 255 - bc[2]) * u[2];
    const cidx = []; for (let i = 0; i < N; i++) if (core[i]) cidx.push(i);
    if (cidx.length > 30) {
      u = [0, 1, 2].map(c => sum(cidx.map(i => F[ref][i * 3 + c] / 255)) / cidx.length - bc[c]); const nu = Math.max(Math.hypot(...u), 1e-6); u = u.map(v => v / nu);
      c0 = sum(cidx.map(i => proj(ref, i))) / cidx.length;
      if (c0 > 0.05) for (let f = 0; f < n; f++) ops[f] = clamp(sum(cidx.map(i => proj(f, i))) / cidx.length / c0, 0, 1);
    }
    const opf = f => ops[f] ?? rows[f].op, Hs = {};
    rows.forEach((r, f) => { if (opf(f) >= 0.35 && f !== ref && (r.bl ?? 0) < 1) Hs[f] = halo(F[f], B, A[f], W, H); });
    const gw = {}; for (const f in Hs) gw[f] = Hs[f] ? glowOf(Hs[f].M / Math.max(opf(+f), 0.2), L.fs) / g0 : 0;
    const gv = Object.values(gw);
    if (gv.length && Math.max(...gv) >= 1.5) {
      rows.forEach((r, f) => { if (f !== ref && f in ops) r.op = ops[f]; });
      const fm = (f, th) => { let k = 0, sx = 0, sy = 0, sxx = 0, syy = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (proj(f, y * W + x) > th) { k++; sx += x; sy += y; sxx += x * x; syy += y * y; } if (k < 30) return null; const mx = sx / k, my = sy / k; return [mx, my, Math.sqrt(Math.max(0, sxx / k - mx * mx)), Math.sqrt(Math.max(0, syy / k - my * my))]; };
      const m0 = u && Object.keys(ops).length ? fm(ref, 0.5 * c0) : null;
      rows.forEach((r, f) => { if (f !== ref && m0 && r.op >= 0.35 && Math.abs(r.r ?? 0) < 2) { const mf = fm(f, 0.5 * c0 * r.op); if (mf) { r.tx = mf[0] - m0[0]; r.ty = mf[1] - m0[1]; r.sx = mf[2] / m0[2]; r.sy = mf[3] / m0[3]; } } });
      for (const f in gw) rows[f].gw = gw[f];
      const known = Object.keys(gw).map(Number).sort((a, b) => a - b);
      rows.forEach((r, f) => { if (f !== ref && !(f in gw) && r.op > 0.02) { const near = known.reduce((p, q) => (Math.abs(q - f) < Math.abs(p - f) ? q : p)); r.gw = rows[near].gw; } });
      const top = [...Object.values(Hs).filter(Boolean), H0].reduce((p, q) => (q.M > p.M ? q : p)), d = top.color.map((v, i) => v - bc[i]);
      const al = Math.max(...[0, 1, 2].filter(i => d[i] > 1e-3).map(i => d[i] / (1 - bc[i])), ...[0, 1, 2].filter(i => d[i] < -1e-3 && bc[i] > 1e-3).map(i => -d[i] / bc[i]), 1e-3);
      out.glow = Math.round(Math.min(40, g0)); out.glowColor = hexc(bc.map((v, i) => clamp(v + d[i] / Math.max(al, 0.05), 0, 1)));
    }
  }
  return out;
}

// ================= 글자 영역 찾기 =================
// 작게 줄인 전체 화면 프레임들에서 글자가 지나가는 곳 → 원본 화소 상자 (x, y, w, h). k = 줄인 배율
export function autoBox(V, k, info) {
  const { A0 } = prepare(V, null), N = V.W * V.H, u = new Float32Array(N);
  for (const a of A0) for (let i = 0; i < N; i++) if (a[i] > u[i]) u[i] = a[i];
  const t = 0.15 * maxOf(u); let x0 = V.W, x1 = -1, y0 = V.H, y1 = -1;
  for (let y = 0; y < V.H; y++) for (let x = 0; x < V.W; x++) if (u[y * V.W + x] > t) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const X0 = x0 / k, X1 = (x1 + 1) / k, Y0 = y0 / k, Y1 = (y1 + 1) / k, mh = 1.5 * (Y1 - Y0) + 8, mw = 0.3 * (X1 - X0) + mh;
  const bx = Math.max(0, X0 - mw), by = Math.max(0, Y0 - mh);
  return [bx, by, Math.min(info.w, X1 + mw) - bx, Math.min(info.h, Y1 + mh) - by];
}

// ================= 주 흐름 =================
// V: 자른 프레임들, ts: 프레임마다 시각(초, 첫 프레임 0), info: { w, h, fps }(원본), box: [x, y, w, h](원본 화소), k: 줄인 배율
// opt: { kind, fill, name, start, progress(0~1), stop() → true면 그만 }
export function measure(V, ts, info, box, k, opt = {}) {
  const { n, W, H, F } = V, N = W * H, prog = opt.progress || (() => {}), halt = () => { if (opt.stop && opt.stop()) throw new Error('stopped'); };
  if (n < 4) throw new Error('프레임이 너무 적어요');
  const tOf = x => { const dt = n > 1 ? (ts[n - 1] - ts[0]) / (n - 1) : 1 / 30; if (x <= 0) return ts[0] + x * dt; if (x >= n - 1) return ts[n - 1] + (x - n + 1) * dt; const i = Math.floor(x); return ts[i] + (ts[i + 1] - ts[i]) * (x - i); };
  const fps = n > 1 && ts[n - 1] > ts[0] ? (n - 1) / (ts[n - 1] - ts[0]) : info.fps;
  const fill = opt.fill ? fromHex(opt.fill) : null;
  prog(0.05); const { B, A, how, A0 } = prepare(V, fill); halt(); prog(0.25);
  const D = decide(A, N, opt.kind || 'auto', A0), ref = D.ref;
  let u = [0, 0, 0], cnt = 0; { const amx = maxOf(A[ref]), us = [[], [], []]; for (let i = 0; i < N; i++) if (A[ref][i] > 0.5 * amx) for (let c = 0; c < 3; c++) us[c].push(F[ref][i * 3 + c] / 255 - B[i * 3 + c]); u = us.map(median); cnt = us[0].length; }
  const nu = Math.max(Math.hypot(...u), 1e-6); u = u.map(v => v / nu);
  const S = F.map(fr => { const s = new Float32Array(N); for (let i = 0, j = 0; i < N; i++, j += 3) s[i] = (fr[j] / 255 - B[j]) * u[0] + (fr[j + 1] / 255 - B[j + 1]) * u[1] + (fr[j + 2] / 255 - B[j + 2]) * u[2]; return s; });
  halt(); prog(0.35);
  const [R, rows] = track(V, A, ref, { A0, S }); halt(); prog(0.5);
  const L = lookOf(V, A, B, ref, opt.fill), [ew, eh] = elemSize(L, L.inkW); let PY = L.cy + CY_OFF * L.fs;
  const REST = { ...REST0, cr: L.fill[0], cg: L.fill[1], cb: L.fill[2] };
  const extra = measureNew(V, A, B, rows, ref, L, ew, eh, PY, R.c); halt(); prog(0.6);
  const wholePivot = () => { const PV = findPivot(rows, R.c, [L.cx, PY], 0.12 * L.fs); pivotFix(rows, R.c, PV); L.cx = PV[0]; PY = PV[1]; };
  const gpiv = [], note = [...D.note]; let per = null, gap = 0, gl = null, P, Vv, dur, ewM = ew, ehM = eh, placeT0, placeDur, spans = [], wins = [];
  if (D.kind === 'in') {
    let t0f = onsetFrom(rows, D.f1, 1), gone = rows[D.f1].raw <= 0.6, t0;
    [spans, wins] = glyphWindows(A, W, H, ref, L.inkH);
    if (wins.length >= 3 && !extra.cpDir) {
      const G = wins.map(w => track(V, A, ref, { win: w, A0, S })); halt();
      G.forEach((g, i) => { const sp = spans[i], pv = findPivot(g[1], g[0].c, [(sp[0] + sp[1]) / 2, PY], 0.12 * L.fs); pivotFix(g[1], g[0].c, pv); gpiv.push(pv); });
      const sh = glyphShift(G.map(g => g[1].map(r => Math.min(1.5, r.m))), n), ng = sh.length; let best = null;
      for (const order of ['ltr', 'rtl', 'center']) {
        const rk = [...Array(ng).keys()].map(i => (order === 'ltr' ? i : order === 'rtl' ? ng - 1 - i : Math.floor(Math.abs(i - (ng - 1) / 2))));
        if (Math.max(...rk) === Math.min(...rk)) continue;
        const mr = sum(rk) / ng, ms = sum(sh) / ng; let sxy = 0, sxx = 0; rk.forEach((x, i) => { sxy += (x - mr) * (sh[i] - ms); sxx += (x - mr) ** 2; });
        const slope = sxy / sxx, icpt = ms - slope * mr, res = Math.max(...sh.map((v, i) => Math.abs(v - (slope * rk[i] + icpt))));
        if (slope > 0 && (!best || res < best[0] - 1e-6)) best = [res, order, rk, slope];
      }
      const [res, order, rk, slope] = best || [9e9, 'ltr', [...Array(ng).keys()], 0];
      if (slope >= 0.4 && res <= Math.max(1, 0.35 * slope * Math.max(...rk) / 2)) { per = 'each'; gl = { G, slope, order, rk }; }
    }
    prog(0.75);
    if (per === 'each') {
      const { G, slope, rk } = gl, g0 = argmin(rk), f1g = Math.max(0, G[g0][1].findIndex(r => r.raw > 0.004)), gsec = slope / fps;
      gone = G[g0][1][f1g].raw <= 0.6;
      const st = []; G.forEach((g, gi) => { const fg = g[1].findIndex(r => r.raw > 0.004); if (fg >= 0) st.push(tOf(onsetFrom(g[1], fg, 1)) - rk[gi] * gsec); });
      t0 = st.length ? median(st) : tOf(onsetFrom(G[g0][1], f1g, 1));
      const tEnd0 = tOf(D.fb) - gsec * Math.max(...rk), ad = Math.max(tEnd0 - t0, 1.5 / fps), Pall = [], Vall = [];
      G.forEach((g, gi) => { const sp = spans[gi], [gw, gh] = elemSize(L, sp[1] - sp[0]), [p, v] = samplesIn(g[1], tOf, t0 + rk[gi] * gsec, t0 + rk[gi] * gsec + ad, gw, gh, gone, REST); Pall.push(...p); Vall.push(...v); });
      [P, Vv] = pool(Pall, Vall, Math.max(4, Math.round(ad * fps) + 1)); gap = gsec; dur = ad;
      [ewM, ehM] = elemSize(L, sum(spans.map(s => s[1] - s[0])) / spans.length);
    } else {
      wholePivot(); t0 = tOf(t0f); const t1 = tOf(D.fb); dur = Math.max(t1 - t0, 1.5 / fps);
      [P, Vv] = samplesIn(rows, tOf, t0, t0 + dur, ew, eh, gone, REST);
    }
    placeT0 = t0; placeDur = ts[n - 1] - t0 + 1;
  } else if (D.kind === 'out') {
    wholePivot();
    const tendF = onsetFrom(rows, D.fl, -1), fa = tOf(D.fa), tend = tOf(tendF); dur = Math.max(tend - fa, 1.5 / fps);
    const gone = rows[D.fl].raw <= 0.6 || tendF > D.fl, rv = rows.slice().reverse(), tr = i => -tOf(n - 1 - i);
    [P, Vv] = samplesIn(rv, tr, -tend, -fa, ew, eh, gone, REST); P = P.map(p => 1 - p).reverse(); Vv = Vv.reverse();
    placeT0 = ts[0]; placeDur = tend - ts[0];
  } else {
    wholePivot();
    const Tp = D.T, fa = tOf(D.fa); dur = Tp / fps;
    const pv = rows.map((r, i) => [(((tOf(i) - fa) / dur) % 1 + 1) % 1, rowVec(r, ew, eh, REST)]).sort((a, b) => a[0] - b[0]);
    [P, Vv] = pool([...pv.map(x => x[0]), 1], [...pv.map(x => x[1]), pv[0][1]], Math.max(4, Math.round(Tp) + 1));
    Vv[0] = CH.map((c, j) => (c !== 'op' ? REST[c] : Vv[0][j])); Vv[Vv.length - 1] = Vv[0];
    placeT0 = fa - Math.ceil((fa - ts[0]) / dur) * dur; placeDur = ts[n - 1] - placeT0 + 1;
  }
  halt(); prog(0.8);
  // 쓰는 칸만 남기기
  let tol = [0.6 / ewM * 100, 0.6 / ehM * 100, 0.012, 0.012, 0.6, 0.03, 0.4, 0.03, 0.01, 0.08, 0.5, 0.03, 0.03, 0.03];
  const rest = CH.map(c => REST[c]);
  if (Vv.length >= 5) tol = tol.map((t, c) => { const dd = []; for (let i = 1; i < Vv.length - 1; i++) dd.push(Math.abs(Vv[i + 1][c] - 2 * Vv[i][c] + Vv[i - 1][c])); return Math.max(t, 2 * median(dd)); });
  const act = CH.map((_, c) => Math.max(...Vv.map(v => Math.abs(v[c] - rest[c]))) > 1.5 * tol[c]);
  act[6] = act[6] && Math.max(...Vv.map(v => v[6])) > 1; act[7] = act[7] && !!extra.cpDir;
  if (act[11] || act[12] || act[13]) act[11] = act[12] = act[13] = true;
  CH.forEach((_, c) => { if (!act[c]) Vv.forEach(v => { v[c] = rest[c]; }); });
  if (act[2] && act[3] && Math.max(...Vv.map(v => Math.abs(v[2] - v[3]))) < tol[2]) Vv.forEach(v => { v[2] = v[3] = (v[2] + v[3]) / 2; });
  const kfs = keyframes(P, Vv, tol), ferr = maxError(P, Vv, kfs, tol), base = Math.min(info.w, info.h) / 1000, geo = act.slice(0, 5).some(Boolean), r2 = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
  const kf = kfs.map(([i, e]) => {
    const fr = {}, v = Vv[i];
    if (geo) { fr._t = true; if (act[0]) fr.tx = [r2(v[0], 2), '%']; if (act[1]) fr.ty = [r2(v[1], 2), '%']; if (act[2]) fr.sx = r2(v[2], 4); if (act[3]) fr.sy = r2(v[3], 4); if (act[4]) fr.r = r2(v[4], 2); }
    if (act[5]) fr.op = r2(clamp(v[5], 0, 1), 3); if (act[6]) fr.bl = r2(v[6] / k / base, 2); if (act[7]) fr.cp = r2(clamp(v[7], 0, 1), 3);
    if (act[8]) fr.ls = r2(v[8], 3); if (act[9]) fr.gw = r2(Math.max(0, v[9]), 2); if (act[10]) fr.rgb = r2(Math.max(0, v[10]) / k / base, 2); if (act[11]) fr.col = hexc(v.slice(11, 14));
    if (e) fr.ease = e.map(x => r2(x, 3));
    return [r2(P[i], 4), fr];
  });
  const motion = { origin: 'center', ease: [0.25, 0.1, 0.25, 1], kf };
  if (act[7]) { motion.cpDir = extra.cpDir; motion.cpSoft = r2(extra.cpSoft, 3); }
  const slot = { in: 'ain', loop: 'aloop', out: 'aout' }[D.kind];
  const look = { color: hexc(L.fill), sc: L.stroke ? hexc(L.stroke) : '#000000', sw: L.sw, bold: true, glow: extra.glow || 0, box: false, tfx: '' };
  if (extra.glowColor) look.glowColor = extra.glowColor;
  if (per) { look.per = per; look.gap = r2(gap, 3); look.order = gl.order; }
  look[slot] = { n: '', d: r2(dur, 3) };
  const place = { x: r2((box[0] + L.cx / k) / info.w * 100, 2), y: r2((box[1] + PY / k) / info.h * 100, 2), fs: r2(L.fs / k / Math.min(info.w, info.h) * 100, 2), t0: r2(placeT0 + (opt.start || 0), 3), dur: r2(placeDur, 3) };
  // ---- 검사: 기준 모습을 맞춘 값으로 옮겨 그려 견주기 ----
  const Rm = prepData(motion), amx = maxOf(A[ref]), onThr = 0.25 * amx;
  const parts = per === 'each' ? wins.map(([w0, w1], gi) => { const ga = new Float32Array(N); for (let y = 0; y < H; y++) for (let x = w0; x < w1; x++) ga[y * W + x] = A[ref][y * W + x]; const [gw, gh] = elemSize(L, spans[gi][1] - spans[gi][0]); return [ga, gpiv[gi][0], gpiv[gi][1], gw, gh, gl.rk[gi] * gap]; }) : [[A[ref], L.cx, PY, ew, eh, 0]];
  const pAt = (i, dl) => { const t = tOf(i); if (D.kind === 'in') { const p = (t - placeT0 - dl) / dur; return p < 0 ? null : Math.min(p, 1); } if (D.kind === 'out') { const p = (t - tOf(D.fa)) / dur; return p >= 1 ? null : Math.max(p, 0); } return (((t - placeT0) / dur) % 1 + 1) % 1; };
  const predict = i => {
    const acc = new Float32Array(N);
    for (const [ga, cx, cy, gw, gh, dl] of parts) {
      const p = pAt(i, dl); if (p == null) continue;
      const o = atPrepped(Rm, p, gw, gh, base * k), src = (o.cp ?? 1) < 0.999 ? wipeApply(ga, W, H, cx - gw / 2, cy - gh / 2, gw, gh, o) : ga, img = warp(src, W, H, matrixOf(o), cx, cy), bl = o.bl || 0, im2 = bl > 0.3 ? gauss(img, W, H, bl) : img;
      for (let j = 0; j < N; j++) acc[j] += im2[j] * o.op;
    }
    return acc;
  };
  const ious = [];
  for (let i = 0; i < n; i++) { const pa = predict(i); let I = 0, U = 0; for (let j = 0; j < N; j++) { const a = pa[j] > onThr, b = A[i][j] > onThr; if (a || b) U++; if (a && b) I++; } ious.push(U ? I / U : 1); if (i % 8 === 0) halt(); }
  prog(0.95);
  const iou = sum(ious) / n;
  return {
    look, motion, kind: D.kind, slot, place, iou, ious, ferr, fps, frames: n, how, note, per, gap, act: CH.filter((_, c) => act[c]),
    // 화면에서 나란히 보여 줄 때 쓰는 것
    view: { ref, W, H, k, box, ts, B, refA: A[ref], cx: L.cx, cy: PY, ew, eh, parts: parts.map(([, cx, cy, gw, gh, dl], i) => ({ cx, cy, gw, gh, dl, win: per === 'each' ? wins[i] : [0, W] })), placeT0, dur, fa: D.kind === 'out' ? tOf(D.fa) : 0 },
  };
}
// 드러내기 가림막 (motionfx.js의 wipe와 같은 기울기): 상자 (x0, y0, w, h) 안에서 cp만큼 보여요
export function wipeAt(t, cp, dir, soft) {
  const s = Math.max(0.001, soft), st = [], stop = (u, a) => st.push([Math.min(1, Math.max(0, u)), a]);
  if (dir === 'center') { const e = cp * (1 + s) * 0.5, a = 0.5 - e, b = a + s * 0.5; stop(0, 0); stop(a, 0); stop(b, 1); stop(1 - b, 1); stop(1 - a, 0); stop(1, 0); }
  else { const e = cp * (1 + s); if (dir === 'rtl' || dir === 'btt') { stop(1 - e, 0); stop(1 - (e - s), 1); } else { stop(e - s, 1); stop(e, 0); } }
  st.sort((p, q) => p[0] - q[0]);
  if (t <= st[0][0]) return st[0][1]; if (t >= st[st.length - 1][0]) return st[st.length - 1][1];
  for (let i = 0; i < st.length - 1; i++) { const [u0, a0] = st[i], [u1, a1] = st[i + 1]; if (t >= u0 && t <= u1) return u1 > u0 ? a0 + (a1 - a0) * (t - u0) / (u1 - u0) : a1; }
  return 0;
}
function wipeApply(a, W, H, x0, y0, w, h, o) {
  const out = new Float32Array(W * H), dir = o.cpDir || 'ltr', horiz = dir !== 'ttb' && dir !== 'btt';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!a[i]) continue; out[i] = a[i] * wipeAt(horiz ? (x + 0.5 - x0) / w : (y + 0.5 - y0) / h, o.cp, dir, o.cpSoft ?? 0.15); }
  return out;
}
// 양선형으로 옮긴 그림 (요소 가운데 (cx, cy) 기준 행렬 m)
function warp(img, W, H, m, cx, cy) {
  const [a, b, c, d, e, f] = m, det = a * d - b * c, out = new Float32Array(W * H); if (Math.abs(det) < 1e-9) return out;
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const u = X - cx - e, v = Y - cy - f, sx = (d * u - c * v) / det + cx, sy = (-b * u + a * v) / det + cy, x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
    let s = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const xi = x0 + dx, yi = y0 + dy; if (xi < 0 || xi >= W || yi < 0 || yi >= H) continue; s += img[yi * W + xi] * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy); }
    out[Y * W + X] = s;
  }
  return out;
}
// 맞은 정도 → 쉬운 말
export const matchWord = iou => (iou >= 0.9 ? '아주 비슷해요' : iou >= 0.75 ? '대체로 비슷해요' : '많이 달라요');
