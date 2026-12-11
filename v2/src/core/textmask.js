// 영상 속 자막 글자 찾기 (영상 자막 번역과 '영상에서 따오기'가 같이 써요)
// 밝고(165↑) 바로 옆(r칸 안)에 훨씬 어두운 곳이 있는 칸 = 테두리·그림자가 있는 글자 획. V = 밝기(색 있는 자막도 잡게 R·G·B 중 큰 값)
export function textMask(V, W, H, r, M, tmp) {
  const N = W * H, a = tmp.a, b = tmp.b;
  for (let y = 0; y < H; y++) { const o = y * W; for (let x = 0; x < W; x++) { let m = 255; const k1 = x + r >= W ? W - 1 : x + r; for (let k = x - r < 0 ? 0 : x - r; k <= k1; k++) { const v = V[o + k]; if (v < m) m = v; } a[o + x] = m; } }
  for (let y = 0; y < H; y++) { const k0 = y - r < 0 ? 0 : y - r, k1 = y + r >= H ? H - 1 : y + r, o = y * W; for (let x = 0; x < W; x++) { let m = 255; for (let k = k0; k <= k1; k++) { const v = a[k * W + x]; if (v < m) m = v; } b[o + x] = m; } }
  let n = 0; for (let i = 0; i < N; i++) { const v = V[i], on = v >= 165 && v - b[i] >= 85 ? 1 : 0; M[i] = on; n += on; }
  return n;
}
