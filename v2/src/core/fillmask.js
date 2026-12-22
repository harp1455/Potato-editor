// 흰칠 채우기의 셈: 누른 곳에서 테두리(흰칠·그림 선)까지 번진 곳을 '틈 없이' 메울 모양으로 만들어요. 화면과 상관없는 셈만 있어요 (시험에서 바로 불러 봐요)
//   1) 테두리: 흰칠이 반쯤(알파 64) 넘게 덮은 곳, '그림 선까지'면 누른 곳 색과 허용 범위보다 다른 곳도
//   2) 틈 메우기: 테두리를 gap만큼 두껍게 보고 번진 뒤, 다시 gap만큼 되돌려 테두리에 붙여요 (작은 틈으로 새지 않게)
//   3) 테두리에 붙은 좁은 구석과 안쪽 구멍(작은 섬)을 메우고, 울퉁불퉁한 가장자리를 한 칸 다듬어요
//   4) 넘치기: 흰칠 테두리는 다 덮인 곳(알파 250)까지, 그리고 모든 테두리를 grow칸만큼 덮어요. 테두리 너머로는 번지지 않아요
//   결과는 0/1 모양이라 반투명한 가장자리가 없어요
const N4 = [[-1, 0], [1, 0], [0, -1], [0, 1]], N8 = [...N4, [-1, -1], [1, -1], [-1, 1], [1, 1]];
export const WHITE_EDGE = 64, WHITE_FULL = 250;

// 여러 곳에서 같이 번지기 (넓이 우선): from의 칸에서 시작해 ok(i)인 칸으로 steps번까지. 닿은 칸은 on에 1. 새로 닿은 칸 수
function spread(on, W, H, from, steps, ok, nb) {
  let q = from, n = 0;
  for (let s = 0; s < steps && q.length; s++) {
    const nx = [];
    for (const i of q) {
      const x = i % W, y = (i - x) / W;
      for (const [dx, dy] of nb) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X; if (on[j] || !ok(j)) continue;
        on[j] = 1; nx.push(j); n++;
      }
    }
    q = nx;
  }
  return n;
}
// 가장자리 칸 (안쪽인데 이웃 하나라도 바깥)
function rim(on, W, H) {
  const out = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!on[i]) continue;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || !on[i - 1] || !on[i + 1] || !on[i - W] || !on[i + W]) out.push(i);
  }
  return out;
}
// 이어진 덩어리 하나 (4이웃). 칸 목록
function blob(seed, W, H, ok, seen) {
  const st = [seed], out = [seed]; seen[seed] = 1;
  while (st.length) {
    const i = st.pop(), x = i % W, y = (i - x) / W;
    for (const [dx, dy] of N4) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const j = Y * W + X; if (seen[j] || !ok(j)) continue;
      seen[j] = 1; st.push(j); out.push(j);
    }
  }
  return out;
}

// o = { W, H, wa: 흰칠 알파(칸마다 0~255), rgba: 그림(RGBA, '그림 선까지'일 때) 또는 null, x, y: 누른 칸, tol 0~100, gap, grow, extra: 줄여서 셈할 때 더 넘칠 칸, cap: 흰칠 가장자리를 따라 덮을 최대 칸 }
// 결과 { mask(Uint8Array 0/1), area, box: [x0,y0,x1,y1], border: 그림 가장자리에 닿았는지, spill: 틈 메우기 전 번진 넓이 } 또는 { why: 'onWhite' | 'none' }
export function fillMask(o) {
  const { W, H, wa, rgba } = o, N = W * H, X0 = Math.min(W - 1, Math.max(0, Math.round(o.x))), Y0 = Math.min(H - 1, Math.max(0, Math.round(o.y))), s0 = Y0 * W + X0;
  if (wa[s0] >= WHITE_EDGE) return { why: 'onWhite' };
  // 1) 테두리
  const B = new Uint8Array(N), T = (o.tol == null ? 30 : o.tol) * 2.55;
  if (rgba) {
    const j = s0 * 4, r = rgba[j], g = rgba[j + 1], b = rgba[j + 2], a = rgba[j + 3];
    for (let i = 0, k = 0; i < N; i++, k += 4) B[i] = wa[i] >= WHITE_EDGE || Math.max(Math.abs(rgba[k] - r), Math.abs(rgba[k + 1] - g), Math.abs(rgba[k + 2] - b), Math.abs(rgba[k + 3] - a)) > T ? 1 : 0;
  } else for (let i = 0; i < N; i++) B[i] = wa[i] >= WHITE_EDGE ? 1 : 0;
  // 2) 테두리에서 얼마나 떨어졌는지 (gap+1까지만 셈, 4이웃 걸음): 누른 곳이 좁은 틈 안이면 그만큼 gap을 줄여요
  let gap = Math.max(0, Math.round(o.gap || 0));
  const D = new Uint8Array(N).fill(255);
  if (gap > 0) {
    const near = new Uint8Array(N), from = [];
    for (let i = 0; i < N; i++) if (B[i]) { near[i] = 1; D[i] = 0; }
    for (const i of rim(B, W, H)) from.push(i);
    let q = from;
    for (let s = 1; s <= gap && q.length; s++) {
      const nx = [];
      for (const i of q) { const x = i % W, y = (i - x) / W; for (const [dx, dy] of N4) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const j = Y * W + X; if (near[j]) continue; near[j] = 1; D[j] = s; nx.push(j); } }
      q = nx;
    }
    if (D[s0] <= gap) gap = Math.max(0, D[s0] - 1);
  }
  // 3) 번지기 (4이웃): 테두리와 gap 안쪽은 못 들어가요
  const R = new Uint8Array(N), seen = new Uint8Array(N), pass = gap > 0 ? i => D[i] > gap : i => !B[i];
  const R0 = blob(s0, W, H, pass, seen); for (const i of R0) R[i] = 1;
  let border = false; for (const i of R0) { const x = i % W, y = (i - x) / W; if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { border = true; break; } }
  // 다시 gap만큼 테두리 쪽으로 (테두리는 안 넘어요)
  if (gap > 0) spread(R, W, H, rim(R, W, H), gap, i => !B[i], N4);
  let spill = 0; for (let i = 0; i < N; i++) spill += R[i];
  // 좁은 구석: 테두리가 아닌데 못 닿은 곳 가운데, 모두 테두리 가까이(gap 안)에 있고 번진 곳에 붙은 덩어리는 메워요 (뾰족한 모서리 끝이 비지 않게)
  if (gap > 0) {
    const sn = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (R[i] || B[i] || sn[i] || D[i] > gap) continue;
      const part = blob(i, W, H, j => !R[j] && !B[j], sn);
      if (part.every(j => D[j] <= gap) && part.some(j => { const x = j % W, y = (j - x) / W; return (x > 0 && R[j - 1]) || (x < W - 1 && R[j + 1]) || (y > 0 && R[j - W]) || (y < H - 1 && R[j + W]); })) for (const j of part) R[j] = 1;
    }
  }
  // 상자 (한 칸 넓혀서)
  let bx0 = W, by0 = H, bx1 = -1, by1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (R[y * W + x]) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  if (bx1 < 0) return { why: 'none' };
  // 4) 안쪽 구멍(번진 곳에 둘러싸인 곳: 그림 속 잔선·작은 섬)을 메워요. 상자 테두리에서 닿는 곳은 바깥이에요. 번진 넓이의 반보다 큰 구멍은 그대로
  {
    const x0 = Math.max(0, bx0 - 1), y0 = Math.max(0, by0 - 1), x1 = Math.min(W - 1, bx1 + 1), y1 = Math.min(H - 1, by1 + 1), out = new Uint8Array(N), inBox = j => { const x = j % W, y = (j - x) / W; return x >= x0 && x <= x1 && y >= y0 && y <= y1; };
    const fr = [];
    for (let x = x0; x <= x1; x++) for (const y of [y0, y1]) { const i = y * W + x; if (!R[i] && !out[i]) { out[i] = 1; fr.push(i); } }
    for (let y = y0; y <= y1; y++) for (const x of [x0, x1]) { const i = y * W + x; if (!R[i] && !out[i]) { out[i] = 1; fr.push(i); } }
    spread(out, W, H, fr, N, j => !R[j] && inBox(j), N4);
    const sh = new Uint8Array(N), lim = Math.max(16, spill * 0.5);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x; if (R[i] || out[i] || sh[i]) continue;
      const hole = blob(i, W, H, j => !R[j] && !out[j], sh); if (hole.length <= lim) for (const j of hole) R[j] = 1;
    }
  }
  // 5) 한 칸 다듬기 (닫기: 넓혔다가 줄이기). 테두리 너머 바깥 칸은 이웃이 다 차지 않아서 생기지 않아요
  {
    const x0 = Math.max(0, bx0 - 2), y0 = Math.max(0, by0 - 2), x1 = Math.min(W - 1, bx1 + 2), y1 = Math.min(H - 1, by1 + 2), Dl = new Uint8Array(N), add = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * W + x; if (R[i]) { Dl[i] = 1; continue; } for (const [dx, dy] of N8) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && R[Y * W + X]) { Dl[i] = 1; break; } } }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x; if (R[i] || !Dl[i]) continue; let all = true;
      for (const [dx, dy] of N8) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && !Dl[Y * W + X]) { all = false; break; } }
      if (all) add.push(i);
    }
    for (const i of add) R[i] = 1;
  }
  // 6) 넘치기: 흰칠 테두리는 반투명한 안쪽 가장자리를 다 덮은 곳까지(cap칸까지), 그다음 모든 테두리를 grow(+extra)칸 덮어요. 테두리 칸만 들어가니 너머로 새지 않아요
  const cap = Math.max(0, Math.round(o.cap == null ? 48 : o.cap));
  if (cap > 0) spread(R, W, H, rim(R, W, H), cap, i => wa[i] >= WHITE_EDGE && wa[i] < WHITE_FULL, N8);
  const grow = Math.max(0, Math.round(o.grow || 0)) + Math.max(0, Math.round(o.extra || 0));
  if (grow > 0) spread(R, W, H, rim(R, W, H), grow, i => !!B[i], N8);
  let area = 0; bx0 = W; by0 = H; bx1 = -1; by1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (R[y * W + x]) { area++; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  return { mask: R, area, box: [bx0, by0, bx1 + 1, by1 + 1], border, spill };
}
// 틈이 있어 그림 밖으로 샌 것 같은지: 가장자리에 닿고 그림의 40%보다 넓으면
export const leaked = (r, W, H) => !!r && !!r.mask && r.border && r.spill > W * H * 0.4;
