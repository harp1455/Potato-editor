// 마스크를 COCO 압축 RLE 글로 담고 풀어요 (pycocotools의 rleToString·rleFrString과 똑같은 모양).
//   { size: [h, w], counts: '…' }  · 화소를 열 우선(세로로 먼저)으로 훑어 0이 이어진 길이, 1이 이어진 길이 … 를 번갈아 적어요.
// 편집하는 동안의 마스크는 행 우선 Uint8Array(W×H, 0 또는 1)예요. 이 파일이 둘 사이를 오가요.

// 길이 목록 → 글 (pycocotools rleToString)
function toStr(cnts) {
  let s = '';
  for (let i = 0; i < cnts.length; i++) {
    let x = cnts[i]; if (i > 2) x -= cnts[i - 2];
    let more = true;
    while (more) {
      let c = x & 0x1f; x >>= 5;
      more = (c & 0x10) ? x !== -1 : x !== 0;
      if (more) c |= 0x20;
      s += String.fromCharCode(c + 48);
    }
  }
  return s;
}
// 글 → 길이 목록 (pycocotools rleFrString)
function fromStr(s) {
  const cnts = []; let p = 0;
  while (p < s.length) {
    let x = 0, k = 0, more = true, c = 0;
    while (more) {
      c = s.charCodeAt(p) - 48; x |= (c & 0x1f) << (5 * k); more = !!(c & 0x20); p++; k++;
      if (!more && (c & 0x10)) x |= -1 << (5 * k);
    }
    if (cnts.length > 2) x += cnts[cnts.length - 2];
    cnts.push(x);
  }
  return cnts;
}

// 행 우선 마스크(0이 아니면 칠한 곳) → RLE
export function encode(m, w, h) {
  const cnts = []; let prev = 0, run = 0;
  for (let x = 0; x < w; x++) for (let y = 0, i = x; y < h; y++, i += w) {
    const v = m[i] ? 1 : 0;
    if (v !== prev) { cnts.push(run); run = 0; prev = v; }
    run++;
  }
  cnts.push(run);
  return { size: [h, w], counts: toStr(cnts) };
}
// RLE → 행 우선 Uint8Array (0·1). out을 주면 거기에 써요
export function decode(r, out) {
  const [h, w] = r.size, n = w * h, m = out || new Uint8Array(n), cnts = fromStr(r.counts);
  if (out) m.fill(0);
  let pos = 0, v = 0;
  for (const c of cnts) {
    if (v) for (let k = pos; k < pos + c && k < n; k++) { const x = (k / h) | 0, y = k - x * h; m[y * w + x] = 1; }
    pos += c; v ^= 1;
  }
  return m;
}
// 칠한 넓이 (풀지 않고)
export function area(r) { const c = fromStr(r.counts); let a = 0; for (let i = 1; i < c.length; i += 2) a += c[i]; return a; }
// 칠한 곳을 감싸는 상자 [x, y, w, h] (없으면 [0, 0, 0, 0])
export function bbox(r) {
  const [h] = r.size, c = fromStr(r.counts); let pos = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0; i < c.length; i++) {
    if (i & 1 && c[i] > 0) {
      const a = pos, b = pos + c[i] - 1, xa = (a / h) | 0, xb = (b / h) | 0;
      x0 = Math.min(x0, xa); x1 = Math.max(x1, xb);
      if (xa === xb) { y0 = Math.min(y0, a - xa * h); y1 = Math.max(y1, b - xb * h); } else { y0 = 0; y1 = h - 1; }
    }
    pos += c[i];
  }
  return x1 < 0 ? [0, 0, 0, 0] : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}
// 빈 마스크인지
export const empty = r => !r || area(r) === 0;
// 부위 지도(행 우선, 0 = 없음, 1..n = 부위 번호+1) → 부위마다 RLE를 한 번에 (지도를 한 번만 훑어요)
export function encodeLabels(lab, w, h, n) {
  const cnts = Array.from({ length: n + 1 }, () => []), last = new Int32Array(n + 1); let pos = 0, prev = 0;
  for (let x = 0; x < w; x++) for (let y = 0, i = x; y < h; y++, i += w, pos++) {
    const v = lab[i];
    if (v !== prev) { if (prev) { cnts[prev].push(pos - last[prev]); last[prev] = pos; } if (v) { cnts[v].push(pos - last[v]); last[v] = pos; } prev = v; }
  }
  const out = [];
  for (let k = 1; k <= n; k++) { cnts[k].push(w * h - last[k]); out.push({ size: [h, w], counts: toStr(cnts[k]) }); }
  return out;
}
// 0~255 알파(또는 0/1) 배열 → 0/1 (t보다 크면 1)
export function bin(a, t = 127) { const m = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) m[i] = a[i] > t ? 1 : 0; return m; }
export const counts = r => fromStr(r.counts);
