// 흰칠 모양 다듬기: 흰칠(가린 곳) 그림의 바깥 여유를 넓히고, 바깥 경계를 부드럽게 흐려요.
// 안쪽(이미 가린 곳)은 그대로 두고 바깥으로만 넓히고 흐려서, 부드럽게 해도 가린 곳이 비쳐 보이지 않아요.
// 넓힌 곳의 색은 가장 가까운 가린 곳의 색이에요 (모자이크·흐림 흰칠도 가장자리 색이 이어져요).

// 1차원 거리 변환 (Felzenszwalb): f[i] = 그 칸까지의 거리 제곱(없으면 INF) → d[i] = 가장 가까운 것까지의 거리 제곱, a[i] = 그 칸 번호
const INF = 1e20;
function edt1(f, n, d, a, v, z) {
  let k = -1;
  for (let q = 0; q < n; q++) {
    if (f[q] >= INF) continue;
    if (k < 0) { k = 0; v[0] = q; z[0] = -INF; z[1] = INF; continue; }
    let s;
    for (;;) { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k]) k--; else break; }   // z[0]은 -INF라서 k는 0 아래로 안 내려가요
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  if (k < 0) { for (let q = 0; q < n; q++) { d[q] = INF; a[q] = -1; } return; }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k], dq = q - p; d[q] = dq * dq + f[p]; a[q] = p; }
}

// img: 그림(캔버스·ImageBitmap), pad: 넓힐 여유(그림 화소), soft: 흐리게 할 폭(그림 화소), grow: 그림을 사방으로 m칸 키울지(true면 넓힌 곳이 잘리지 않게)
// → { cv: 새 캔버스, m: 사방으로 늘어난 칸 수 }
export function reshapeCover(img, pad, soft, grow = false) {
  pad = Math.max(0, pad || 0); soft = Math.max(0, soft || 0);
  const R = pad + soft, m = grow ? Math.ceil(R) + 2 : 0, W = img.width + m * 2, H = img.height + m * 2;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, m, m);
  if (!(R > 0)) return { cv, m };
  const D = g.getImageData(0, 0, W, H), px = D.data;
  // 가린 곳이 있는 둘레만 계산해요 (흰칠은 보통 그림의 일부라서 훨씬 빨라요)
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) { const r = y * W * 4; for (let x = 0; x < W; x++) if (px[r + x * 4 + 3] >= 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (x1 < 0) return { cv, m };
  const e = Math.ceil(R) + 1; x0 = Math.max(0, x0 - e); y0 = Math.max(0, y0 - e); x1 = Math.min(W - 1, x1 + e); y1 = Math.min(H - 1, y1 + e);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, N = w * h, col = new Float64Array(N), cy = new Int32Array(N);
  // 1) 세로줄마다: 같은 줄에서 가장 가까운 가린 칸
  { const n = h, f = new Float64Array(n), d = new Float64Array(n), a = new Int32Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < n; y++) f[y] = px[((y + y0) * W + x + x0) * 4 + 3] >= 128 ? 0 : INF;
      edt1(f, n, d, a, v, z);
      for (let y = 0; y < n; y++) { col[y * w + x] = d[y]; cy[y * w + x] = a[y]; }
    } }
  // 2) 가로줄마다: 1)의 결과로 가장 가까운 가린 칸 (진짜 거리)
  const out = new Uint8ClampedArray(px);
  { const n = w, f = new Float64Array(n), d = new Float64Array(n), a = new Int32Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < n; x++) f[x] = col[y * w + x];
      edt1(f, n, d, a, v, z);
      for (let x = 0; x < n; x++) {
        const i = ((y + y0) * W + x + x0) * 4; if (px[i + 3] >= 128 || a[x] < 0) continue;
        const dist = Math.sqrt(d[x]); if (dist > R + 1) continue;
        let k;   // 이 칸을 얼마나 가릴지
        if (soft > 0) { const t = Math.min(1, Math.max(0, (dist - pad) / soft)); k = dist <= pad ? 1 : 1 - t * t * (3 - 2 * t); }
        else k = Math.min(1, Math.max(0, pad + 0.5 - dist));   // 가장자리 한 칸은 반쯤 (계단이 지지 않게)
        if (k <= 0) continue;
        const sx = a[x], sy = cy[y * w + sx], j = ((sy + y0) * W + sx + x0) * 4, A = Math.round(255 * k);
        if (A <= px[i + 3]) continue;   // 원래 반쯤 비치던 가장자리가 더 진하면 그대로
        out[i] = px[j]; out[i + 1] = px[j + 1]; out[i + 2] = px[j + 2]; out[i + 3] = A;
      }
    } }
  D.data.set(out); g.putImageData(D, 0, 0);
  return { cv, m };
}
