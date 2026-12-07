// 마스크 → 덩어리 → 윤곽 다각형 (학습 자료 내보내기가 같이 써요: 흰칠 학습 czlearn.js, Training Studio tsexport.js)
//   blobs: 8방향으로 이어진 덩어리, trace: 바깥 윤곽(무어 이웃), simplify: 점 줄이기(더글러스-포이커), mergeSegments: 여러 덩어리를 폭 0 다리로 한 줄에
// 8방향으로 이어진 덩어리들. 너무 작은 것(minA 화소 미만)은 부스러기라 빼요
export function blobs(M, W, H, minA) {
  const lab = new Int32Array(W * H).fill(-1), q = new Int32Array(W * H), out = [];
  for (let s = 0; s < W * H; s++) {
    if (!M[s] || lab[s] >= 0) continue; const id = out.length; let h0 = 0, t = 0, x0 = W, y0 = H, x1 = -1, y1 = -1; q[t++] = s; lab[s] = id;
    while (h0 < t) {
      const i = q[h0++], x = i % W, y = (i - x) / W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx; if (M[j] && lab[j] < 0) { lab[j] = id; q[t++] = j; } }
    }
    out.push({ id, n: t, s, box: [x0, y0, x1 + 1, y1 + 1], ok: t >= minA });
  }
  return { lab, list: out };
}
// 바깥 윤곽 따라가기 (무어 이웃, 8방향). s = 덩어리에서 화면 차례로 처음 만난 점 (왼쪽·위가 늘 바깥이라 거기서 시작해요). 구멍은 메운 셈이에요
export function trace(lab, W, H, id, s) {
  const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]], inn = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === id;
  const sx = s % W, sy = (s - sx) / W, pts = [[sx, sy]]; let cx = sx, cy = sy, bd = 4, first = null;
  for (let guard = 0; guard < 4 * W * H + 16; guard++) {
    let moved = false;
    for (let k = 1; k <= 8; k++) {
      const d = (bd + k) % 8, nx = cx + D[d][0], ny = cy + D[d][1]; if (!inn(nx, ny)) continue;
      const pd = (bd + k + 7) % 8, ox = cx + D[pd][0] - nx, oy = cy + D[pd][1] - ny; bd = D.findIndex(v => v[0] === ox && v[1] === oy); cx = nx; cy = ny; moved = true; break;
    }
    if (!moved || bd < 0) break;
    if (first === null) first = [cx, cy];
    else { const l = pts[pts.length - 1]; if (l[0] === sx && l[1] === sy && cx === first[0] && cy === first[1]) { pts.pop(); break; } }
    pts.push([cx, cy]);
  }
  return pts;
}
// 점 줄이기 (닫힌 도형, 더글러스-포이커): 윤곽에서 eps 화소보다 덜 벗어나는 점은 빼요
export function simplify(pts, eps) {
  const n = pts.length; if (n < 5) return pts;
  const P = pts.concat([pts[0]]), keep = new Uint8Array(n + 1); keep[0] = keep[n] = 1;
  let far = 1, fd = -1; for (let i = 1; i < n; i++) { const d = (P[i][0] - P[0][0]) ** 2 + (P[i][1] - P[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  keep[far] = 1; const st = [[0, far], [far, n]];
  while (st.length) {
    const [a, c] = st.pop(); if (c - a < 2) continue;
    const ax = P[a][0], ay = P[a][1], bx = P[c][0], by = P[c][1], L = Math.hypot(bx - ax, by - ay); let md = 0, mi = -1;
    for (let i = a + 1; i < c; i++) { const d = L > 1e-6 ? Math.abs((bx - ax) * (ay - P[i][1]) - (ax - P[i][0]) * (by - ay)) / L : Math.hypot(P[i][0] - ax, P[i][1] - ay); if (d > md) { md = d; mi = i; } }
    if (md > eps && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, c]); }
  }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(P[i]); return out;
}

// 마스크 하나 → 덩어리마다 다각형 [[x, y]…] (화소 모서리 좌표, 0~W·0~H). eps = 긴 쪽/800 (흰칠 학습과 같아요). 너무 작은 덩어리(minA 화소 미만)는 빼요
// 한 줄짜리 가는 덩어리는 상자로 바꿔요. 덩어리 차례 = 화면 차례(위·왼쪽부터)라 늘 같은 결과예요
export function maskPolys(M, W, H, minA = 4) {
  const B = blobs(M, W, H, minA), eps = Math.max(1, Math.max(W, H) / 800), out = [];
  for (const b of B.list) {
    if (!b.ok) continue;
    let poly = simplify(trace(B.lab, W, H, b.id, b.s), eps).map(([x, y]) => [x + 0.5, y + 0.5]);
    if (poly.length < 3) { const [x0, y0, x1, y1] = b.box; poly = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; }
    out.push(poly);
  }
  return out;
}
// 여러 덩어리를 가장 가까운 점끼리 폭 0 다리로 이어 한 다각형으로 (Ultralytics merge_multi_segment와 같은 방법). 한 사람이 별개 물체로 세지지 않게
export function mergeSegments(segs) {
  if (segs.length <= 1) return segs[0] ? segs[0].slice() : [];
  const S = segs.map(s => s.slice()), idx = S.map(() => []);
  const minIdx = (a, b) => { let best = Infinity, ia = 0, ib = 0; for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) { const d = (a[i][0] - b[j][0]) ** 2 + (a[i][1] - b[j][1]) ** 2; if (d < best) { best = d; ia = i; ib = j; } } return [ia, ib]; };
  for (let i = 1; i < S.length; i++) { const [a, b] = minIdx(S[i - 1], S[i]); idx[i - 1].push(a); idx[i].push(b); }
  const out = [], last = S.length - 1, roll = (a, k) => a.slice(k).concat(a.slice(0, k));
  for (let i = 0; i < S.length; i++) {
    let id = idx[i];
    if (id.length === 2 && id[0] > id[1]) { id = id.map(x => S[i].length - 1 - x); S[i] = S[i].slice().reverse(); }
    S[i] = roll(S[i], id[0]); S[i] = S[i].concat([S[i][0]]);
    if (i === 0 || i === last) out.push(...S[i]);
    else out.push(...S[i].slice(0, id[1] - id[0] + 1));
    idx[i] = id;
  }
  for (let i = last; i >= 0; i--) if (i !== 0 && i !== last) out.push(...S[i].slice(Math.abs(idx[i][1] - idx[i][0])));
  return out;
}
