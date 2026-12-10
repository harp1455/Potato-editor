// PSD(포토샵 파일) 읽고 쓰기: 화면·작업과 상관없는 순수한 바이트 일만 해요 (그림판으로 옮기는 일은 rooms/imgpsd.js).
// 읽기: 8비트 RGB(·회색), 레이어 화소(안 줄인 것·RLE), 이름(유니코드 luni), 자리, 불투명도, 보이기, 섞는 법, 클리핑, 묶음(lsct), 가림막(화소에 합쳐요), 합친 그림.
// 쓰기: 같은 것들을 RLE로. 합친 그림도 같이 넣어서 다른 프로그램의 미리보기에 보여요.
// 못 여는 것은 PsdError(code)로 알려요: psb(큰 문서 형식) · depth(16·32비트) · mode(CMYK 등) · bad(PSD가 아니거나 망가짐) · big(쓸 때 2GB를 넘음)
export class PsdError extends Error { constructor(code, more) { super('psd:' + code); this.code = code; this.more = more; } }
export const isPsdName = n => /\.ps[db]$/i.test(String(n || ''));
// 섞는 법: PSD의 네 글자 ↔ 캔버스의 이름 ('' = 보통). 짝이 없는 것은 보통으로 읽어요
const BLEND = { norm: '', 'mul ': 'multiply', scrn: 'screen', over: 'overlay', sLit: 'soft-light', hLit: 'hard-light', dark: 'darken', lite: 'lighten', 'div ': 'color-dodge', idiv: 'color-burn', diff: 'difference', 'hue ': 'hue', 'sat ': 'saturation', colr: 'color', 'lum ': 'luminosity' };
const BLEND_KEY = Object.fromEntries(Object.entries(BLEND).map(([k, v]) => [v, k]));
export const blendOf = key => (key in BLEND ? BLEND[key] : null);   // null = 짝이 없어요
export const blendKey = name => BLEND_KEY[name || ''] || 'norm';
// 화소 없이 설정만 든 레이어를 알아보는 꼬리표: 글자 · 스마트 오브젝트 · 보정 · 채우기
const KIND = { TySh: 'text', tySh: 'text', SoLd: 'smart', SoLE: 'smart', PlLd: 'smart', PlLD: 'smart', SoCo: 'fill', GdFl: 'fill', PtFl: 'fill' };
for (const k of ['levl', 'curv', 'hue ', 'hue2', 'brit', 'blnc', 'expA', 'vibA', 'selc', 'mixr', 'grdm', 'phfl', 'clrL', 'blwh', 'nvrt', 'post', 'thrs', 'CgEd']) KIND[k] = 'adjust';

// ---- 읽기 ----
const str4 = (u, p) => String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]);
// PackBits 풀기 (out의 o부터 n바이트를 채워요)
function unpack(u, p, end, out, o, n) {
  const stop = o + n;
  while (o < stop && p < end) {
    const c = u[p++];
    if (c < 128) { const k = Math.min(c + 1, stop - o, end - p); out.set(u.subarray(p, p + k), o); o += k; p += c + 1; }
    else if (c > 128) { const k = Math.min(257 - c, stop - o); out.fill(u[p++], o, o + k); o += k; }
  }
}
// 채널 하나 (압축 표시 2바이트부터). 모르는 압축(ZIP)이면 null
function readPlane(u, dv, p, end, w, h) {
  const out = new Uint8Array(w * h); if (!w || !h || p + 2 > end) return out;
  const comp = dv.getUint16(p); p += 2;
  if (comp === 0) { out.set(u.subarray(p, Math.min(end, p + w * h))); return out; }
  if (comp !== 1) return null;
  let q = p + h * 2;
  for (let y = 0; y < h; y++) { const n = dv.getUint16(p + y * 2); unpack(u, q, Math.min(end, q + n), out, y * w, w); q += n; }
  return out;
}
const utf16 = (dv, p, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = dv.getUint16(p + i * 2); if (c) s += String.fromCharCode(c); } return s; };
function oldName(b) {   // 유니코드 이름이 없는 옛 파일: UTF-8 → 한글 완성형 → 그대로
  for (const enc of ['utf-8', 'euc-kr']) try { return new TextDecoder(enc, { fatal: true }).decode(b); } catch (_) { /* 다음 것으로 */ }
  return String.fromCharCode(...b);
}
// buf(ArrayBuffer) → { w, h, layers(아래→위), composite(RGBA, 없으면 null), alpha(합친 그림에 투명한 곳이 있는지) }
// layers[i] = { kind: 'layer' | 'open'(묶음 머리: 그 아래 'end'까지가 한 묶음) | 'end', name, left, top, w, h, data(RGBA 또는 null), opacity(0–255), visible, clip, blend(네 글자), type, masked, locked, lockA, shut, bad }
export function readPsd(buf, { pixels = true } = {}) {
  const u = new Uint8Array(buf), dv = new DataView(u.buffer, u.byteOffset, u.byteLength), N = u.length;
  if (N < 30 || str4(u, 0) !== '8BPS') throw new PsdError('bad');
  const ver = dv.getUint16(4); if (ver === 2) throw new PsdError('psb'); if (ver !== 1) throw new PsdError('bad');
  const nch = dv.getUint16(12), h = dv.getUint32(14), w = dv.getUint32(18), depth = dv.getUint16(22), mode = dv.getUint16(24);
  if (depth !== 8) throw new PsdError('depth', depth);
  if (mode !== 3 && mode !== 1) throw new PsdError('mode', mode);
  if (!w || !h || w > 30000 || h > 30000) throw new PsdError('bad');
  const gray = mode === 1, nc = gray ? 1 : 3;   // 색 채널 수
  let p = 26;
  const skip = () => { if (p + 4 > N) throw new PsdError('bad'); p += 4 + dv.getUint32(p); if (p > N) throw new PsdError('bad'); };
  skip(); skip();   // 색 모드 자료, 이미지 자원
  if (p + 4 > N) throw new PsdError('bad');
  const lmLen = dv.getUint32(p), lmEnd = Math.min(N, p + 4 + lmLen); p += 4;
  const layers = []; let neg = false;
  if (lmLen >= 6) {
    const liLen = dv.getUint32(p); p += 4; const liEnd = Math.min(lmEnd, p + liLen);
    if (liLen >= 2) {
      let n = dv.getInt16(p); p += 2; if (n < 0) { n = -n; neg = true; }
      for (let i = 0; i < n; i++) {
        if (p + 34 > liEnd) throw new PsdError('bad');
        const top = dv.getInt32(p), left = dv.getInt32(p + 4), bottom = dv.getInt32(p + 8), right = dv.getInt32(p + 12), cn = dv.getUint16(p + 16); p += 18;
        const L = { kind: 'layer', name: '', left, top, w: Math.max(0, right - left), h: Math.max(0, bottom - top), data: null, ch: [], type: 'pixel', mask: null };
        for (let k = 0; k < cn; k++) { L.ch.push({ id: dv.getInt16(p), len: dv.getUint32(p + 2) }); p += 6; }
        if (p + 16 > liEnd || str4(u, p) !== '8BIM') throw new PsdError('bad');
        L.blend = str4(u, p + 4); L.opacity = u[p + 8]; L.clip = u[p + 9] === 1; const fl = u[p + 10]; L.visible = !(fl & 2); L.lockA = !!(fl & 1);
        const xLen = dv.getUint32(p + 12); p += 16; const xEnd = Math.min(liEnd, p + xLen);
        const mLen = dv.getUint32(p); p += 4;   // 가림막 자리
        if (mLen >= 18) { const mt = dv.getInt32(p), ml = dv.getInt32(p + 4), mb = dv.getInt32(p + 8), mr = dv.getInt32(p + 12), f = u[p + 17]; L.mask = { top: mt + (f & 1 ? top : 0), left: ml + (f & 1 ? left : 0), w: Math.max(0, mr - ml), h: Math.max(0, mb - mt), def: u[p + 16], off: !!(f & 2) }; }
        p += mLen; p += 4 + dv.getUint32(p);   // 섞는 범위는 건너뛰어요
        const nl = u[p]; L.name = oldName(u.subarray(p + 1, p + 1 + nl)); p += ((nl + 4) >> 2) << 2;
        while (p + 12 <= xEnd) {   // 덧붙은 꼬리표들. 길이 뒤에 채운 바이트가 있기도 없기도 해서 다음 표시를 찾아가요
          const sig = str4(u, p); if (sig !== '8BIM' && sig !== '8B64') { p++; continue; }
          const key = str4(u, p + 4), len = dv.getUint32(p + 8), d = p + 12; p = d + len;
          if (key === 'luni' && len >= 4) L.name = utf16(dv, d + 4, Math.min(dv.getUint32(d), (len - 4) >> 1));
          else if ((key === 'lsct' || key === 'lsdk') && len >= 4) { const t = dv.getUint32(d); if (t === 1 || t === 2) { L.kind = 'open'; L.shut = t === 2; } else if (t === 3) L.kind = 'end'; if (len >= 12) L.blend = str4(u, d + 8); }
          else if (key === 'lspf' && len >= 4) { const f = dv.getUint32(d); L.locked = !!(f & 0x80000004); L.lockA = L.lockA || !!(f & 1); }
          else if (KIND[key] && L.type === 'pixel') L.type = KIND[key];
        }
        p = xEnd; layers.push(L);
      }
      // 레이어 화소: 레이어 차례로, 채널 차례로
      for (const L of layers) {
        const n = L.w * L.h, planes = {}; let bad = false;
        for (const c of L.ch) {
          const end = Math.min(liEnd, p + c.len);
          if (pixels && L.kind === 'layer' && n && c.id >= -1 && c.id < nc) { const pl = readPlane(u, dv, p, end, L.w, L.h); if (pl) planes[c.id] = pl; else bad = true; }
          else if (pixels && L.kind === 'layer' && n && c.id === -2 && L.mask && !L.mask.off && L.mask.w * L.mask.h) { const pl = readPlane(u, dv, p, end, L.mask.w, L.mask.h); if (pl) planes.m = pl; }
          p = end;
        }
        delete L.ch;
        if (bad) { L.bad = true; continue; }
        if (!pixels || L.kind !== 'layer' || !n || !planes[0]) continue;
        const out = new Uint8ClampedArray(n * 4), r = planes[0], g = gray ? r : planes[1] || r, b = gray ? r : planes[2] || r, a = planes[-1];
        for (let i = 0, o = 0; i < n; i++, o += 4) { out[o] = r[i]; out[o + 1] = g[i]; out[o + 2] = b[i]; out[o + 3] = a ? a[i] : 255; }
        if (planes.m) {   // 가림막은 화소의 투명도에 합쳐요 (가림막 밖은 기본값대로)
          const M = L.mask, m = planes.m;
          for (let y = 0; y < L.h; y++) { const my = y + L.top - M.top; for (let x = 0; x < L.w; x++) { const mx = x + L.left - M.left, v = my >= 0 && my < M.h && mx >= 0 && mx < M.w ? m[my * M.w + mx] : M.def; if (v < 255) { const o = (y * L.w + x) * 4 + 3; out[o] = Math.round(out[o] * v / 255); } } }
          L.masked = true;
        }
        L.data = out;
      }
    }
  }
  layers.forEach(L => { delete L.mask; });
  // 합친 그림 (채널이 줄줄이: R 전체, G 전체, …). 투명도는 레이어 수가 음수일 때의 넷째 채널이에요. 포토샵은 투명한 곳을 흰색에 섞어 담아서 되돌려요
  let composite = null; const alpha = neg && nch > nc; p = lmEnd;
  if (pixels && p + 2 <= N) {
    const comp = dv.getUint16(p), n = w * h, use = Math.min(nch, nc + (alpha ? 1 : 0)), pl = []; p += 2;
    if (comp === 0) for (let c = 0; c < use; c++) { const o = new Uint8Array(n); o.set(u.subarray(Math.min(N, p + c * n), Math.min(N, p + (c + 1) * n))); pl.push(o); }
    else if (comp === 1 && p + nch * h * 2 <= N) {
      let q = p + nch * h * 2;
      for (let c = 0; c < nch; c++) { const o = c < use ? new Uint8Array(n) : null; for (let y = 0; y < h; y++) { const k = dv.getUint16(p + (c * h + y) * 2); if (o) unpack(u, q, Math.min(N, q + k), o, y * w, w); q += k; } if (o) pl.push(o); }
    }
    if (pl.length === use && use >= nc) {
      composite = new Uint8ClampedArray(n * 4); const r = pl[0], g = gray ? r : pl[1], b = gray ? r : pl[2], a = alpha ? pl[nc] : null;
      for (let i = 0, o = 0; i < n; i++, o += 4) {
        const A = a ? a[i] : 255;
        if (A === 255) { composite[o] = r[i]; composite[o + 1] = g[i]; composite[o + 2] = b[i]; }
        else if (A) { const k = 255 / A, m = 255 - A; composite[o] = Math.round((r[i] - m) * k); composite[o + 1] = Math.round((g[i] - m) * k); composite[o + 2] = Math.round((b[i] - m) * k); }
        composite[o + 3] = A;
      }
    }
  }
  return { w, h, layers, composite, alpha };
}

// ---- 쓰기 ----
class Out {   // 늘어나는 바이트 통 (큰 끝 먼저)
  constructor(n = 1024) { this.u = new Uint8Array(n); this.n = 0; }
  need(k) { if (this.n + k <= this.u.length) return; const b = new Uint8Array(Math.max(this.u.length * 2, this.n + k)); b.set(this.u.subarray(0, this.n)); this.u = b; }
  u8(v) { this.need(1); this.u[this.n++] = v; return this; }
  u16(v) { this.need(2); this.u[this.n++] = (v >> 8) & 255; this.u[this.n++] = v & 255; return this; }
  u32(v) { this.need(4); this.u[this.n++] = (v >>> 24) & 255; this.u[this.n++] = (v >>> 16) & 255; this.u[this.n++] = (v >>> 8) & 255; this.u[this.n++] = v & 255; return this; }
  str(s) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i) & 255); return this; }
  zero(k) { this.need(k); this.u.fill(0, this.n, this.n + k); this.n += k; return this; }
  bytes(b) { this.need(b.length); this.u.set(b, this.n); this.n += b.length; return this; }
  done() { return this.u.subarray(0, this.n); }
}
// 한 줄을 PackBits로 (out은 넉넉해야 해요: 가장 나쁠 때 n의 1.4배쯤). 쓴 뒤의 자리를 돌려줘요
function pack(row, n, out, o) {
  let i = 0;
  while (i < n) {
    let j = i + 1;
    if (j < n && row[j] === row[i]) { while (j < n && j - i < 128 && row[j] === row[i]) j++; out[o++] = 257 - (j - i); out[o++] = row[i]; }
    else { while (j < n && j - i < 128 && !(j + 1 < n && row[j] === row[j + 1])) j++; out[o++] = j - i - 1; for (let k = i; k < j; k++) out[o++] = row[k]; }
    i = j;
  }
  return o;
}
// RGBA의 한 채널(off)을 줄마다 RLE로: { counts(줄 길이들), data }. matte = 투명한 곳을 흰색에 섞어 담기 (합친 그림)
function packPlane(px, w, h, off, matte) {
  const row = new Uint8Array(w), tmp = new Uint8Array(w * 2 + 4), counts = new Uint16Array(h), out = new Out(Math.max(256, (w * h) >> 2));
  for (let y = 0; y < h; y++) {
    let s = y * w * 4;
    if (matte) for (let x = 0; x < w; x++, s += 4) { const a = px[s + 3]; row[x] = a === 255 ? px[s + off] : Math.round((px[s + off] * a + 255 * (255 - a)) / 255); }
    else for (let x = 0; x < w; x++, s += 4) row[x] = px[s + off];
    const k = pack(row, w, tmp, 0); counts[y] = k; out.bytes(tmp.subarray(0, k));
  }
  return { counts, data: out.done() };
}
const putCounts = (o, counts) => { for (let i = 0; i < counts.length; i++) o.u16(counts[i]); };
const block = (o, key, f) => { o.str('8BIM').str(key); const at = o.n; o.u32(0); f(); while ((o.n - at) & 3) o.u8(0); const len = o.n - at - 4; o.u[at] = len >>> 24; o.u[at + 1] = (len >>> 16) & 255; o.u[at + 2] = (len >>> 8) & 255; o.u[at + 3] = len & 255; };
// { w, h, layers(아래→위, readPsd와 같은 모양: kind · name · left · top · w · h · data(RGBA) · opacity(0–255) · visible · clip · blend(네 글자) · locked · lockA · shut), composite(RGBA w×h) } → Uint8Array 조각들 (Blob에 그대로 넣어요)
export function writePsd({ w, h, layers = [], composite }) {
  if (!(w > 0 && h > 0) || w > 30000 || h > 30000) throw new PsdError('big');
  let alpha = false; if (composite) for (let i = 3; i < composite.length; i += 4) if (composite[i] !== 255) { alpha = true; break; }
  const nch = alpha ? 4 : 3, head = new Out(64);
  head.str('8BPS').u16(1).zero(6).u16(nch).u32(h).u32(w).u16(8).u16(3).u32(0).u32(0);   // 머리 + 색 모드 자료(없음) + 이미지 자원(없음)
  const rec = new Out(4096), chans = []; let chLen = 0;
  for (const L of layers) {
    const pix = L.kind === 'layer' || !L.kind, has = pix && L.data && L.w > 0 && L.h > 0, lw = has ? L.w : 0, lh = has ? L.h : 0, left = has ? L.left : 0, top = has ? L.top : 0;
    rec.u32(top).u32(left).u32(top + lh).u32(left + lw).u16(4);
    for (const [id, off] of [[-1, 3], [0, 0], [1, 1], [2, 2]]) {
      if (!has) { rec.u16(id & 0xffff).u32(2); chans.push(new Uint8Array(2)); chLen += 2; continue; }
      const pl = packPlane(L.data, lw, lh, off, false), hd = new Out(2 + lh * 2); hd.u16(1); putCounts(hd, pl.counts);
      rec.u16(id & 0xffff).u32(hd.n + pl.data.length); chans.push(hd.done(), pl.data); chLen += hd.n + pl.data.length;
    }
    const group = L.kind === 'open', end = L.kind === 'end', name = end ? '</Layer group>' : String(L.name || '').slice(0, 255);
    rec.str('8BIM').str(group ? 'pass' : (L.blend || 'norm')).u8(L.opacity == null ? 255 : Math.max(0, Math.min(255, Math.round(L.opacity)))).u8(L.clip && pix ? 1 : 0).u8(8 | (L.visible === false ? 2 : 0) | (L.lockA ? 1 : 0) | (pix ? 0 : 16)).u8(0);
    const at = rec.n; rec.u32(0).u32(0).u32(0);   // 덧붙는 것의 길이(나중에), 가림막 없음, 섞는 범위 없음
    const an = [...name].map(ch => (ch.charCodeAt(0) < 128 && ch.length === 1 ? ch : '?')).join('').slice(0, 255);   // 옛 이름 칸은 영문만 (진짜 이름은 아래 유니코드 칸에)
    rec.u8(an.length).str(an); while ((rec.n - at) & 3) rec.u8(0);
    block(rec, 'luni', () => { rec.u32(name.length); for (let i = 0; i < name.length; i++) rec.u16(name.charCodeAt(i)); });
    if (group) block(rec, 'lsct', () => { rec.u32(L.shut ? 2 : 1).str('8BIM').str('pass'); });
    if (end) block(rec, 'lsct', () => { rec.u32(3); });
    if (L.locked) block(rec, 'lspf', () => { rec.u32(0x80000000); });
    const len = rec.n - at - 4; rec.u[at] = len >>> 24; rec.u[at + 1] = (len >>> 16) & 255; rec.u[at + 2] = (len >>> 8) & 255; rec.u[at + 3] = len & 255;
  }
  const parts = [head.done()];
  let liLen = 2 + rec.n + chLen; const pad = liLen & 1; liLen += pad;
  const lm = new Out(16); lm.u32(4 + liLen + 4).u32(liLen).u16((alpha ? -layers.length : layers.length) & 0xffff);
  parts.push(lm.done(), rec.done(), ...chans, new Uint8Array(pad + 4));   // 끝의 4바이트 = 전체 가림막 정보 없음
  // 합친 그림: 줄 길이를 채널마다 다 적은 뒤 화소를 채널 차례로
  const px = composite || new Uint8ClampedArray(w * h * 4).fill(255), pls = (alpha ? [0, 1, 2, 3] : [0, 1, 2]).map(off => packPlane(px, w, h, off, alpha && off < 3));
  const ch = new Out(2 + nch * h * 2); ch.u16(1); pls.forEach(pl => putCounts(ch, pl.counts)); parts.push(ch.done(), ...pls.map(pl => pl.data));
  let total = 0; for (const b of parts) total += b.length;
  if (total > 0x7fffffff || 4 + liLen + 4 > 0x7fffffff) throw new PsdError('big');
  return parts;
}
