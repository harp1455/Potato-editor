// 파일 다루기: 폴더째 읽기, 폴더째 저장(폴더에 바로 또는 ZIP), NAI 정보 찾기·지우기

const IMG = /\.(png|jpe?g|webp|gif|bmp|avif|ps[db])$/i;   // psd: 이미지 작업실이 레이어째 열어요, psb는 못 연다고 알려요 (rooms/imgpsd.js)
export const isImage = f => /^image\//.test(f.type) || IMG.test(f.name);
// 영상·소리 파일: 보관함에 넣어 두었다가 영상 작업실에서 클립·소리로 써요
const AVX = /\.(mp4|m4v|mov|webm|mkv|avi|mp3|wav|m4a|aac|ogg|oga|opus|flac)$/i;
export const isAvFile = f => !!f && (/^(video|audio)\//.test(f.type || '') || AVX.test(f.name || ''));
export const avKind = f => (/^audio\//.test(f.type || '') || /\.(mp3|wav|m4a|aac|oga|opus|flac)$/i.test(f.name || '') || (/\.ogg$/i.test(f.name || '') && !/^video\//.test(f.type || '')) ? 'audio' : 'video');
const canTake = f => isImage(f) || isAvFile(f);

// ---- 읽기 ----
// 이름은 숫자 차례로 견줘요 (1, 2, 10 / ep1, ep2, ep10). 8.x와 같아요
export const byName = (a, b) => String(a || '').localeCompare(String(b || ''), 'ko', { numeric: true });
// [{ file, dir }]을 탐색기에서 보던 차례로: 폴더 단계마다 숫자 차례, 한 폴더 안에서는 그 폴더 그림 먼저(그다음 하위 폴더), 파일 이름 차례
export function sortItems(items) {
  return [...items].sort((a, b) => {
    const A = a.dir ? a.dir.split('/') : [], B = b.dir ? b.dir.split('/') : [];
    for (let i = 0; i < Math.min(A.length, B.length); i++) { const c = byName(A[i], B[i]); if (c) return c; }
    return A.length - B.length || byName(a.file && a.file.name, b.file && b.file.name);
  });
}
// 폴더 고르기 창(webkitdirectory)에서 온 파일들 → [{ file, dir }]
export const fromPicker = files => [...files].filter(canTake).map(f => ({ file: f, dir: (f.webkitRelativePath || '').split('/').slice(0, -1).join('/') }));

async function walkHandle(h, dir, out) {
  for await (const [name, child] of h.entries()) {
    if (child.kind === 'directory') await walkHandle(child, dir ? dir + '/' + name : name, out);
    else { const f = await child.getFile(); if (canTake(f) || isZip(f)) out.push({ file: f, dir }); }
  }
}
function walkEntry(en, dir, out) {
  return new Promise(res => {
    if (en.isFile) return en.file(f => { if (canTake(f) || isZip(f)) out.push({ file: f, dir }); res(); }, () => res());
    const rd = en.createReader(), sub = dir ? dir + '/' + en.name : en.name;
    const more = () => rd.readEntries(async list => { if (!list.length) return res(); for (const e of list) await walkEntry(e, sub, out); more(); }, () => res());
    more();
  });
}
// 끌어다 놓은 것(파일·폴더 섞여도 됨) → [{ file, dir }]. 하위 폴더까지 읽어요. ZIP은 풀어서 그 안의 그림을, 작업 파일(백업 ZIP)은 열어 줘요
// 놓는 순간에만 읽을 수 있어서, drop 이벤트 안에서 기다리지 않고 바로 불러야 해요.
export function fromDrop(dt) {
  const items = [...(dt.items || [])].filter(i => i.kind === 'file');
  const got = items.map(i => ({ file: i.getAsFile(), en: i.webkitGetAsEntry ? i.webkitGetAsEntry() : null, h: i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : null }));
  return (async () => {
    const out = [];
    for (const g of got) {
      const h = g.h ? await g.h : null;
      if (h && h.kind === 'directory') { await walkHandle(h, h.name, out); continue; }   // 파일로 연 편집기(file://)에서도 되는 방식
      if (g.en && g.en.isDirectory) { await walkEntry(g.en, '', out); continue; }
      if (g.file && (canTake(g.file) || isZip(g.file) || isJob(g.file))) out.push({ file: g.file, dir: '' });
    }
    return expandItems(out);
  })();
}

// ---- ZIP과 작업 파일 ----
export const isZip = f => /\.zip$/i.test(f.name || '') || /^application\/(x-)?zip/.test(f.type || '');
export const isJob = f => /\.json$/i.test(f.name || '');   // 그림이 아닌 .json: 작업 파일 길로 보내 '열 수 없어요'를 알려요
// 작업 파일(백업 ZIP, 8.x 작업 파일)을 여는 곳: main.js가 정해요. 그림을 넣는 곳 어디에 놓든 같은 길로 가요
let opener = null;
export const setOpener = f => { opener = f; };
// ZIP 속 그림 → [{ file, dir }]. 폴더는 'ZIP 이름/안쪽 폴더' 모양 그대로 (다른 프로그램이 묶어 내려 준 ZIP)
export async function zipImages(f, dir = '', list = null) {
  const base = [dir, f.name.replace(/\.zip$/i, '').trim() || 'ZIP'].filter(Boolean).join('/'), out = [];
  for (const e of list || await zipList(f)) {
    const segs = e.name.split('/'), leaf = segs.pop();
    if (!IMG.test(leaf) || leaf.startsWith('._') || segs.includes('__MACOSX')) continue;
    out.push({ file: new File([await e.blob()], leaf, { type: 'image/' + leaf.split('.').pop().toLowerCase().replace('jpg', 'jpeg') }), dir: [base, ...segs.filter(okSeg)].join('/') });   // '.'·'..' 폴더 이름은 버려요 (저장할 때 고른 폴더 밖을 가리키지 않게)
  }
  return out;
}
// 폴더 이름 한 칸으로 써도 되는지: 빈 칸과 '.'·'..'(지금 폴더·위 폴더라는 뜻)은 안 돼요
export const okSeg = s => { const t = String(s || '').trim(); return !!t && t !== '.' && t !== '..'; };
// 고르거나 놓은 [{ file, dir }]에서 ZIP은 풀고 작업 파일은 opener로 보내요 → 그림만 남은 [{ file, dir }] (숫자 차례)
// 돌려준 목록의 .jobs = 열어 준 작업 파일 수, .bad = 풀지 못한 ZIP 수
export async function expandItems(items) {
  const out = [], jobs = []; let bad = 0;
  for (const it of items) {
    const f = it.file; if (!f) continue;
    if (isZip(f)) {
      let list = null; try { list = await zipList(f); } catch (_) { bad++; continue; }
      if (list.some(e => e.name === 'potato2-backup.json')) jobs.push(f); else out.push(...await zipImages(f, it.dir, list).catch(() => { bad++; return []; }));
    } else if (isJob(f)) { if (!it.dir) jobs.push(f); }
    else if (canTake(f)) out.push(it);
  }
  if (jobs.length && opener) opener(jobs);
  return Object.assign(sortItems(out), { jobs: jobs.length, bad });
}

// ---- NAI 정보 ----
// NAI는 그림을 만든 설정(프롬프트 등)을 두 군데에 넣어요: PNG의 글자 칸, 그리고 투명도 값의 맨 끝 비트(눈에 안 보임).
async function head(blob, n = 1 << 20) { return new Uint8Array(await blob.slice(0, n).arrayBuffer()); }
const isPng = u => u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47;
const isJpg = u => u[0] === 0xff && u[1] === 0xd8;
const isWebp = u => u[0] === 0x52 && u[1] === 0x49 && u[8] === 0x57 && u[9] === 0x45;

// ---- 끝 비트에 숨은 정보(stealth) ----
// 투명도(또는 빨강·초록·파랑)의 맨 끝 비트에 왼쪽 세로줄부터 위에서 아래로 적혀 있어요. 첫머리 15글자가 서명이고, 그다음 32비트가 길이예요
export const STEALTH = ['stealth_pnginfo', 'stealth_pngcomp', 'stealth_rgbinfo', 'stealth_rgbcomp'];
// d = RGBA 화소(가로 w, 세로 h: 그림의 왼쪽 몇 줄만 읽어 왔어도 돼요). i번째 끝 비트. rgb면 빨강·초록·파랑을 차례로
export const stealthBit = (d, w, h, rgb, i) => { if (rgb) { const j = (i / 3) | 0; return d[((j % h) * w + ((j / h) | 0)) * 4 + i % 3] & 1; } return d[((i % h) * w + ((i / h) | 0)) * 4 + 3] & 1; };
export const stealthBytes = (d, w, h, rgb, from, n) => { const o = new Uint8Array(n); for (let k = 0; k < n; k++) { let v = 0; for (let b = 0; b < 8; b++) v = (v << 1) | stealthBit(d, w, h, rgb, from + k * 8 + b); o[k] = v; } return o; };
// 앞에서부터 bits만큼 읽는 데 필요한 왼쪽 세로줄 수 (H = 그림 세로)
export const stealthCols = (H, bits, rgb) => Math.ceil((rgb ? Math.ceil(bits / 3) : bits) / H) + 1;
// 화소에서 서명 찾기 → { sig, rgb } | null (w = 읽어 온 줄 수, W = 그림 가로)
export function stealthSig(d, w, h, W = w) {
  for (const rgb of [0, 1]) {
    if (W * h * (rgb ? 3 : 1) < 152 || Math.min(W, stealthCols(h, 152, rgb)) > w) continue;
    const sig = String.fromCharCode(...stealthBytes(d, w, h, rgb, 0, 15));
    if (STEALTH.includes(sig) && !!rgb === sig.includes('rgb')) return { sig, rgb };
  }
  return null;
}
// 이미 푼 그림(ImageBitmap)의 왼쪽 몇 줄에서 끝 비트 서명을 찾아요 (보관함에 넣을 때 미리보기를 만들려고 푼 그림을 그대로 써서 두 번 풀지 않게)
export function stealthIn(bmp) {
  try {
    const W = bmp.width, H = bmp.height, w = Math.min(W, stealthCols(H, 152, 0)); if (W * H < 152) return false;
    const c = document.createElement('canvas'); c.width = w; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    return !!stealthSig(g.getImageData(0, 0, w, H).data, w, H, W);
  } catch (_) { return false; }
}
// 그림 파일에 끝 비트 정보가 숨어 있는지: 그림을 풀어 왼쪽 몇 줄만 읽어요 (값을 그대로 읽게 미리 곱하지 않고, 색 공간도 바꾸지 않아요)
export async function hasStealth(blob) {
  let bmp; try { bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } catch (_) { return false; }
  try { return stealthIn(bmp); } finally { bmp.close(); }
}
// 투명도 없는 손실 WebP('VP8 '): 끝 비트가 남지 않고 정보 칸도 없어요
const webpPlain = u => String.fromCharCode(...u.subarray(12, 16)) === 'VP8 ';
const isGif = u => u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46;
// 파일의 칸들을 보고: true(글자 칸·EXIF에 정보) | false(정보를 숨길 수 없는 파일) | null(투명도 끝 비트를 봐야 알아요)
// 파일 끝까지 봐요 (검수 16): PNG는 그림 칸(IDAT) 뒤에도 글자 칸을 둘 수 있고, WebP는 EXIF·XMP 칸이 그림 칸 뒤 맨 끝에 붙어요
function metaHead(u) {
  if (isPng(u)) {
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
    for (let p = 8; p + 12 <= u.length;) {
      const len = dv.getUint32(p), type = String.fromCharCode(u[p + 4], u[p + 5], u[p + 6], u[p + 7]);
      if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt' || type === 'eXIf') return true;
      if (type === 'IEND') break;
      p += 12 + len;
    }
    return null;
  }
  if (isJpg(u)) { for (let p = 2; p + 4 <= u.length && u[p] === 0xff;) { const m = u[p + 1]; if ((m === 0xe1 && !orientOnly(u, p)) || m === 0xed || m === 0xfe) return true; if (m === 0xda) break; p += 2 + (u[p + 2] << 8 | u[p + 3]); } return false; }   // JPG는 끝 비트가 남지 않아요. 지울 때 남긴 사진 방향 칸은 정보가 아니에요
  if (isWebp(u)) {   // 칸마다 넘어가며 EXIF·XMP 칸을 찾아요. 머리(VP8X)에 EXIF·XMP가 있다는 표시만 있어도 있는 것으로 봐요
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
    for (let p = 12; p + 8 <= u.length;) {
      const t = String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]), n = dv.getUint32(p + 4, true);
      if (t === 'EXIF' || t === 'XMP ' || (t === 'VP8X' && p + 8 < u.length && (u[p + 8] & 0x0c))) return true;
      p += 8 + n + (n & 1);
    }
    return webpPlain(u) ? false : null;
  }
  if (isGif(u)) return false;
  return null;   // BMP·AVIF 같은 것도 투명도가 있을 수 있어요
}
// NAI 정보가 들었는지: 글자 칸(EXIF)과 투명도 끝 비트(stealth)를 모두 봐요. 글자 칸이 지워져도 끝 비트에 남은 그림이 많아요
// 파일 끝까지 읽어요 (아주 큰 파일만 앞 1MB)
const whole = blob => head(blob, blob.size <= 256 << 20 ? Math.max(1, blob.size) : 1 << 20);
export async function hasMeta(blob) { const r = metaHead(await whole(blob)); return r === null ? hasStealth(blob) : r; }
// 그림을 풀지 않고 빨리: true | false | null(그림을 풀어 투명도 끝 비트를 봐야 알아요. 보관함에 넣을 때는 addMedia가 미리보기를 만들며 함께 봐요)
export const metaQuick = async blob => metaHead(await whole(blob));

// NAI가 투명도 끝 비트에 숨긴 정보(stealth pnginfo) 지우기: 거의 불투명한 곳(250~254)을 완전히 불투명하게.
// 그래도 서명이 읽히면(반투명한 곳이나 빨강·초록·파랑 끝 비트에 숨긴 것) 그 끝 비트를 모두 고르게 해요 (색이 1만큼 바뀌어 눈에는 안 띄어요).
// canvas를 그 자리에서 고쳐요. 결과: 고친 화소 수
export function clearStealth(c) {
  if (!c || !c.width || !c.height) return 0;
  const W = c.width, H = c.height, g = c.getContext('2d', { willReadFrequently: true }), id = g.getImageData(0, 0, W, H), d = id.data; let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] >= 250 && d[i] < 255) { d[i] = 255; n++; }
  const left = stealthSig(d, W, H);
  if (left && left.rgb) { for (let i = 0; i < d.length; i += 4) { d[i] &= 0xfe; d[i + 1] &= 0xfe; d[i + 2] &= 0xfe; } n = n || 1; }
  else if (left) { for (let i = 3; i < d.length; i += 4) if (d[i]) d[i] |= 1; n = n || 1; }
  if (n) g.putImageData(id, 0, 0);
  return n;
}
// canvas → PNG·WebP·JPEG 파일. keepNai가 아니면 숨은 정보를 지운 사본으로 구워요(원래 canvas는 그대로)
// keepNai = 'opaque': 불투명한 바탕에 그린 것이라 투명도 끝 비트는 남지 않아요. 빨강·초록·파랑 끝 비트에 숨은 정보만 왼쪽 몇 줄로 살펴서, 있으면 지워요 (긴 페이지도 가볍게)
export function canvasBlob(c, type = 'image/png', q, keepNai = false) {
  let src = c;
  if (keepNai === 'opaque') { const H = c.height, w = Math.min(c.width, stealthCols(H, 152, 0)); let s = null; try { s = w && H ? stealthSig(c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, H).data, w, H, c.width) : null; } catch (_) { /* 못 읽으면 그대로 */ } keepNai = !(s && s.rgb); }
  if (!keepNai && type !== 'image/jpeg') { src = document.createElement('canvas'); src.width = c.width; src.height = c.height; src.getContext('2d').drawImage(c, 0, 0); clearStealth(src); }
  return new Promise(r => src.toBlob(r, type, q));
}

// 'NAI 정보 남기기': PNG의 글자 칸(tEXt·iTXt·zTXt)을 떼어 두었다가 새로 구운 PNG에 다시 넣어요 (8.x처럼 IHDR 바로 뒤에)
export async function pngText(blob) {
  const u = await head(blob, 4 << 20), out = []; if (!isPng(u)) return out;
  const dv = new DataView(u.buffer);
  for (let p = 8; p + 12 <= u.length;) {
    const len = dv.getUint32(p), type = String.fromCharCode(u[p + 4], u[p + 5], u[p + 6], u[p + 7]);
    if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') out.push(u.slice(p, p + 12 + len));
    if (type === 'IDAT' || type === 'IEND') break; p += 12 + len;
  }
  return out;
}
export async function withPngText(blob, chunks) {
  if (!chunks || !chunks.length) return blob;
  const u = new Uint8Array(await blob.arrayBuffer()); if (!isPng(u)) return blob;
  const at = 8 + 12 + new DataView(u.buffer).getUint32(8);
  return new Blob([u.slice(0, at), ...chunks, u.slice(at)], { type: 'image/png' });
}

// 그림을 풀어 끝 비트에 정보가 숨을 만한 곳(거의 불투명한 곳 250~254, 남은 서명)을 지워 봐요. 지운 게 있으면 그 canvas, 없으면 null
// 숨은 정보의 첫머리(서명)가 읽힐 때만 다시 구워요: 가장자리가 부드러운 보통 그림(투명도 250~254)까지 다시 구우면 손실 WebP가 몇 배로 커지거든요
async function scrubbed(blob) {
  const bmp = await createImageBitmap(blob); if (!stealthIn(bmp)) { bmp.close(); return null; }
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0); bmp.close();
  return clearStealth(c) ? c : null;
}
// 손실 WebP인지 ('VP8 ' 칸이 든 것): 다시 구울 때도 손실로 (투명도는 손실 WebP에서도 그대로 남아요)
const webpLossy = u => { for (let p = 12; p + 8 <= u.length;) { const t = String.fromCharCode(...u.subarray(p, p + 4)); if (t === 'VP8 ') return true; if (t === 'VP8L') return false; const n = new DataView(u.buffer, u.byteOffset + p + 4, 4).getUint32(0, true); p += 8 + n + (n & 1); } return false; };
const bake = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
// PNG 안에 그 이름의 칸이 있는지 (그림 칸 앞까지)
const pngText0 = (u, name) => { const dv = new DataView(u.buffer, u.byteOffset, u.byteLength); for (let p = 8; p + 12 <= u.length;) { const t = String.fromCharCode(u[p + 4], u[p + 5], u[p + 6], u[p + 7]); if (t === name) return true; if (t === 'IDAT' || t === 'IEND') return false; p += 12 + dv.getUint32(p); } return false; };
// PNG에서 그림과 색에 필요한 칸만 남겨요 (글자 칸·EXIF·시각·이름 모를 칸은 빼요). 그림 부분은 그대로라 화질·용량이 그대로예요
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'mDCV', 'cLLI', 'sBIT', 'pHYs', 'bKGD', 'acTL', 'fcTL', 'fdAT']);
function stripPng(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), parts = [u.subarray(0, 8)];
  for (let p = 8; p + 12 <= u.length;) {
    const len = dv.getUint32(p), type = String.fromCharCode(u[p + 4], u[p + 5], u[p + 6], u[p + 7]);
    if (PNG_KEEP.has(type)) parts.push(u.subarray(p, p + 12 + len));
    p += 12 + len; if (type === 'IEND') break;
  }
  return new Blob(parts, { type: 'image/png' });
}
// WebP에서 EXIF·XMP 칸을 빼고 머리의 표시도 지워요 (그림 부분은 그대로)
function stripWebp(u) {
  const parts = []; let size = 4;
  for (let p = 12; p + 8 <= u.length;) {
    const t = String.fromCharCode(...u.subarray(p, p + 4)), n = new DataView(u.buffer, u.byteOffset + p + 4, 4).getUint32(0, true), end = Math.min(u.length, p + 8 + n + (n & 1));
    if (t !== 'EXIF' && t !== 'XMP ') { const c = u.slice(p, end); if (t === 'VP8X') c[8] &= ~0x0c; parts.push(c); size += c.length; }
    p = end;
  }
  const hd = u.slice(0, 12); new DataView(hd.buffer).setUint32(4, size, true);
  return new Blob([hd, ...parts], { type: 'image/webp' });
}
// JPG의 EXIF 칸(APP1, p = 칸의 처음)에 적힌 사진 방향(Orientation): 1~8, 없으면 0. 휴대폰 사진은 옆으로 찍힌 채 이 값으로 세워 보여요
function jpgOrient(u, p, len) {
  const s = p + 4; if (len < 26 || String.fromCharCode(u[s], u[s + 1], u[s + 2], u[s + 3]) !== 'Exif') return 0;
  try { const t = s + 6, le = u[t] === 0x49, dv = new DataView(u.buffer, u.byteOffset, u.byteLength), ifd = t + dv.getUint32(t + 4, le), n = dv.getUint16(ifd, le); for (let k = 0; k < n && k < 400; k++) { const e = ifd + 2 + k * 12; if (dv.getUint16(e, le) === 0x0112) { const v = dv.getUint16(e + 8, le); return v >= 1 && v <= 8 ? v : 0; } } } catch (_) { /* 깨진 EXIF */ }
  return 0;
}
// 방향 하나만 담은 작은 EXIF 칸 (프롬프트·GPS·기기 이름 같은 것은 없어요)
const orientSeg = v => new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, v, 0, 0, 0, 0, 0, 0]);
const orientOnly = (u, p) => { const o = orientSeg(u[p + 29] || 1); if (u.length < p + o.length) return false; for (let i = 0; i < o.length; i++) if (u[p + i] !== o[i]) return false; return true; };
// 정보 칸(EXIF·IPTC·주석)을 떼요. 사진 방향만은 작은 EXIF로 남겨서 휴대폰 사진이 옆으로 눕지 않아요
function stripJpeg(u) {
  const parts = [u.slice(0, 2)]; let p = 2, turned = false;
  while (p + 4 <= u.length && u[p] === 0xff) {
    const m = u[p + 1]; if (m === 0xda) break;
    const len = 2 + (u[p + 2] << 8 | u[p + 3]);
    if (!(m === 0xe1 || m === 0xed || m === 0xfe)) parts.push(u.slice(p, p + len));
    else if (m === 0xe1 && !turned) { const o = jpgOrient(u, p, len); if (o > 1) { parts.push(orientSeg(o)); turned = true; } }
    p += len;
  }
  parts.push(u.slice(p));
  return new Blob(parts, { type: 'image/jpeg' });
}
// 숨은 정보를 지운 새 파일을 돌려줘요. 글자 칸(EXIF)은 떼고, 투명도 끝 비트에 숨을 만한 곳이 있을 때만 그림을 다시 구워요.
// PNG는 화질 그대로, JPG는 그림 부분을 건드리지 않고 정보 칸만 떼요. BMP 같은 것에 숨은 정보가 있으면 PNG로 바꿔요(결과의 type을 보세요)
export async function stripMeta(blob) {
  const u = new Uint8Array(await blob.arrayBuffer());
  if (isJpg(u)) return stripJpeg(u);
  if (isGif(u)) return blob;
  // 움직이는 WebP·PNG는 다시 구우면 첫 장만 남아서 정보 칸만 떼요 (NAI는 움직이는 그림을 만들지 않아요). 단순 손실 WebP여도 뒤에 EXIF·XMP 칸이 붙었으면 떼요
  if (isWebp(u)) { if (webpPlain(u) && metaHead(u) === false) return blob; const b = stripWebp(u); if (String.fromCharCode(...u.subarray(12, 16)) === 'VP8X' && u[20] & 0x02) return b; const c = await scrubbed(b).catch(() => null); return c ? bake(c, 'image/webp', webpLossy(u) ? 0.95 : 1) : b; }
  if (isPng(u)) { const b = stripPng(u); if (pngText0(u, 'acTL')) return b; const c = await scrubbed(b); return c ? bake(c, 'image/png') : b; }
  const c = await scrubbed(blob).catch(() => null); return c ? bake(c, 'image/png') : blob;
}
// 파일 이름의 확장자를 파일 종류에 맞춰요 (stripMeta가 BMP 등을 PNG로 바꿨을 때)
export const extFor = (name, type) => { const e = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type]; return !e || new RegExp('\\.(' + (e === 'jpg' ? 'jpe?g' : e) + ')$', 'i').test(name) ? name : String(name).replace(/(\.(png|jpe?g|webp|gif|bmp|avif|tiff?))?$/i, '.' + e); };

// ---- 쓰기 ----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u, c = 0xffffffff, last = true) { for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 0xff] ^ (c >>> 8); return last ? (c ^ 0xffffffff) >>> 0 : c; }
const part = async (b, a, z) => new Uint8Array(await b.slice(a, z).arrayBuffer());
// 큰 파일도 8MB씩 읽어 가며 재요 (한꺼번에 메모리에 올리지 않게)
async function crcOf(b) { let c = 0xffffffff; for (let p = 0; p < b.size; p += 1 << 23) c = crc32(await part(b, p, p + (1 << 23)), c, false); return (c ^ 0xffffffff) >>> 0; }
// ZIP64 덧붙임 칸: 4GB를 넘는 크기·자리를 8바이트로 적어요
const x64 = vals => { const d = new DataView(new ArrayBuffer(4 + vals.length * 8)); d.setUint16(0, 1, true); d.setUint16(2, vals.length * 8, true); vals.forEach((v, i) => d.setBigUint64(4 + i * 8, BigInt(v), true)); return d.buffer; };
// 압축하지 않고 묶기만 하는 ZIP (그림 파일은 이미 압축돼 있어서 더 줄지 않아요).
// 파일 내용은 Blob 그대로 이어 붙여서 그림이 수천 장이어도 메모리에 다 올리지 않아요. 4GB나 6만 5천 개를 넘으면 ZIP64로 만들어요 (z64 = 늘 ZIP64, 시험용)
export async function makeZip(files, onStep, z64 = false) {
  const enc = new TextEncoder(), parts = [], central = [], M = 0xffffffff, big = v => z64 || v >= M; let off = 0, i = 0;
  for (const f of files) {
    const name = enc.encode(f.name), size = f.blob.size, crc = await crcOf(f.blob), wide = big(size), far = big(off), lx = wide ? x64([size, size]) : null, cx = wide || far ? x64([...(wide ? [size, size] : []), ...(far ? [off] : [])]) : null;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, wide ? 45 : 20, true); lh.setUint16(6, 0x0800, true); lh.setUint32(14, crc, true); lh.setUint32(18, wide ? M : size, true); lh.setUint32(22, wide ? M : size, true); lh.setUint16(26, name.length, true); lh.setUint16(28, lx ? lx.byteLength : 0, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, cx ? 45 : 20, true); ch.setUint16(6, cx ? 45 : 20, true); ch.setUint16(8, 0x0800, true); ch.setUint32(16, crc, true); ch.setUint32(20, wide ? M : size, true); ch.setUint32(24, wide ? M : size, true); ch.setUint16(28, name.length, true); ch.setUint16(30, cx ? cx.byteLength : 0, true); ch.setUint32(42, far ? M : off, true);
    parts.push(lh.buffer, name, ...(lx ? [lx] : []), f.blob); central.push(ch.buffer, name, ...(cx ? [cx] : []));
    off += 30 + name.length + (lx ? lx.byteLength : 0) + size;
    if (onStep) onStep(++i, files.length);
  }
  const csize = central.reduce((n, b) => n + (b.byteLength || b.length), 0), n = files.length, wide = z64 || n >= 0xffff || off >= M || csize >= M, tail = [];
  if (wide) {   // ZIP64 끝 기록과 그 자리 안내
    const r = new DataView(new ArrayBuffer(56)), l = new DataView(new ArrayBuffer(20));
    r.setUint32(0, 0x06064b50, true); r.setBigUint64(4, 44n, true); r.setUint16(12, 45, true); r.setUint16(14, 45, true); r.setBigUint64(24, BigInt(n), true); r.setBigUint64(32, BigInt(n), true); r.setBigUint64(40, BigInt(csize), true); r.setBigUint64(48, BigInt(off), true);
    l.setUint32(0, 0x07064b50, true); l.setBigUint64(8, BigInt(off + csize), true); l.setUint32(16, 1, true);
    tail.push(r.buffer, l.buffer);
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, wide ? 0xffff : n, true); end.setUint16(10, wide ? 0xffff : n, true); end.setUint32(12, wide ? M : csize, true); end.setUint32(16, wide ? M : off, true);
  return new Blob([...parts, ...central, ...tail, end.buffer], { type: 'application/zip' });
}
// 파일 머리의 몇 바이트로 종류 알아내기 (백업을 들여올 때 그림·소리·영상의 MIME을 맞춰요)
export function sniff(u, fallback = '') {
  const s = (a, z) => String.fromCharCode(...u.slice(a, z));
  if (isPng(u)) return 'image/png'; if (isJpg(u)) return 'image/jpeg'; if (isWebp(u)) return 'image/webp';
  if (s(0, 4) === 'GIF8') return 'image/gif'; if (s(4, 8) === 'ftyp') return 'video/mp4'; if (s(0, 4) === 'OggS') return 'audio/ogg';
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return 'audio/wav'; if (s(0, 3) === 'ID3' || (u[0] === 0xff && (u[1] & 0xe0) === 0xe0)) return 'audio/mpeg'; if (s(0, 4) === 'fLaC') return 'audio/flac';
  if (u[0] === 0x1a && u[1] === 0x45 && u[2] === 0xdf && u[3] === 0xa3) return 'video/webm';
  return fallback;
}
// 설치판(Tauri)인지: 설치판은 브라우저식 내려받기가 먹지 않아서, 저장 창을 띄워 직접 파일을 써요
export const appApi = () => { const T = window.__TAURI__; return T && T.dialog && T.fs ? T : null; };
// 파일 하나 저장. 설치판: 저장할 곳을 묻는 창 → 그 자리에 저장. HTML판: 브라우저의 내려받기. 결과: true | false(취소·실패)
export async function download(blob, name) {
  const T = appApi();
  if (!T) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000); return true; }
  const { toast } = await import('../ui/overlay.js'), ext = (String(name).match(/\.([A-Za-z0-9]+)$/) || [])[1];
  let path = null;
  try { path = await T.dialog.save({ defaultPath: safe(name), filters: ext ? [{ name: ext.toUpperCase() + ' 파일', extensions: [ext] }] : [] }); }
  catch (e) { toast('저장 창을 열지 못했어요. (' + String((e && e.message) || e).slice(0, 80) + ')', 'err'); return false; }
  if (!path) return false;
  try { await writeBig(T, path, blob); toast(`저장했어요: ${path}`); return true; }
  catch (e) { toast('파일을 저장하지 못했어요. (' + String((e && e.message) || e).slice(0, 80) + ')', 'err'); return false; }
}
const safe = s => String(s).replace(/[\\:*?"<>|]/g, '_').trim() || '이름 없음';
// '폴더/하위/이름.png' → 쓸 칸들. 빈 칸·'.'·'..'은 빼요 (ZIP·보관함에서 온 이상한 폴더 이름이 고른 폴더 밖을 가리키지 않게)
const segsOf = rel => { const a = String(rel).split('/'), leaf = a.pop(); return [...a.filter(okSeg).map(safe), okSeg(leaf) ? safe(leaf) : '이름 없음']; };
// 설치판에서 파일 쓰기: 큰 파일(백업 ZIP 등)은 16MB씩 이어 붙여 써서 몇 GB여도 메모리에 다 올리지 않아요 (쓰기 권한은 writeFile 하나로)
async function writeBig(T, path, blob) {
  const CH = 16 << 20;
  if (blob.size <= 4 * CH) return T.fs.writeFile(path, new Uint8Array(await blob.arrayBuffer()));
  for (let p = 0; p < blob.size; p += CH) await T.fs.writeFile(path, await part(blob, p, p + CH), p ? { append: true } : undefined);
  const st = T.fs.stat ? await T.fs.stat(path).catch(() => null) : null;
  if (st && st.size !== blob.size) throw new Error('파일을 끝까지 쓰지 못했어요');
}
// ---- 저장할 곳에 바로 쓰기 (이미지 작업실의 그림 저장) ----
// to = { path } (설치판에서 고른 폴더) 또는 { handle } (브라우저가 허락한 폴더). rel = '하위 폴더/이름.png'.
// over = 같은 이름이 있으면 덮어쓰기 (아니면 이름 뒤에 (2), (3)…을 붙여 새로). 결과 = 실제로 쓴 이름 (rel 모양)
export async function writeInto(to, rel, blob, over) {
  const segs = segsOf(rel), leaf = segs.pop(), bump = n => leaf.replace(/(\.[^.]+)?$/, m => `(${n})${m}`);
  const T = to.path ? appApi() : null; let name = leaf, n = 2;
  if (T) {
    let sub = to.path; for (const s of segs) sub = await T.path.join(sub, s);
    if (segs.length) await T.fs.mkdir(sub, { recursive: true });
    if (!over) while (await T.fs.exists(await T.path.join(sub, name))) name = bump(n++);
    await writeBig(T, await T.path.join(sub, name), blob);
  } else {
    let dir = to.handle; for (const s of segs) dir = await dir.getDirectoryHandle(s, { create: true });
    if (!over) for (;;) { try { await dir.getFileHandle(name); name = bump(n++); } catch (e) { if (e && e.name === 'TypeMismatchError') { name = bump(n++); continue; } break; } }   // 같은 이름의 폴더가 있어도 비켜요
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(blob); await w.close();
  }
  return [...segs, name].join('/');
}
// 저장할 곳에 그 이름의 파일이 벌써 있는지 (덮어쓰기 전에 물어보려고). 하위 폴더가 아직 없으면 없는 거예요
export async function fileThere(to, rel) { return !!await fileInfo(to, rel); }
// 그 파일이 있으면 { size(바이트, 못 읽으면 null), blob()(내용, 못 읽으면 null) }, 없으면 null
export async function fileInfo(to, rel) {
  const segs = segsOf(rel), leaf = segs.pop(), T = to.path ? appApi() : null;
  try {
    if (T) {
      let p = to.path; for (const s of [...segs, leaf]) p = await T.path.join(p, s); if (!await T.fs.exists(p)) return null;
      let size = null; try { const st = T.fs.stat ? await T.fs.stat(p) : null; if (st && st.isDirectory) return null; if (st && isFinite(st.size)) size = st.size; } catch (_) { /* 크기를 몰라요 */ }
      return { size, blob: async () => { try { return new Blob([await T.fs.readFile(p)]); } catch (_) { return null; } } };
    }
    let dir = to.handle; for (const s of segs) dir = await dir.getDirectoryHandle(s);
    const fh = await dir.getFileHandle(leaf); let f = null; try { f = fh.getFile ? await fh.getFile() : null; } catch (_) { /* 크기를 몰라요 */ }
    return { size: f && isFinite(f.size) ? f.size : null, blob: async () => f };
  } catch (_) { return null; }   // 없거나(NotFound) 같은 이름의 폴더예요: 덮어쓰지 않아요
}
export const cleanRel = rel => segsOf(rel).join('/');   // 실제로 쓰는 이름 ('..'·빈 칸을 뺀 것): writeInto가 돌려주는 이름과 견줄 때
// 학습 자료 폴더 고르기: 설치판은 폴더 고르는 창, 브라우저는 폴더 허락. 결과 { to, leaf(고른 폴더 이름) } 또는 null(취소)
export async function pickFolder(id, title) {
  const T = appApi();
  if (T) { let d = null; try { d = await T.dialog.open({ directory: true, title }); } catch (_) { /* 취소로 봐요 */ } return d && !Array.isArray(d) ? { to: { path: String(d) }, leaf: String(d).split(/[\\/]/).filter(Boolean).pop() } : null; }
  try { const d = await window.showDirectoryPicker({ id, mode: 'readwrite' }); return { to: { handle: d }, leaf: d.name }; } catch (_) { return null; }
}
// files = [{ name: '폴더/하위/그림.png', blob }]. 폴더를 고를 수 있으면 그 안에 폴더 모양 그대로, 아니면 ZIP 하나로.
// 결과: 'dir' | 'zip' | false(취소)
export async function saveFiles(files, zipName) {
  const T = appApi();
  if (T) {   // 설치판: 폴더를 골라 그 안에 바로 (하위 폴더 그대로)
    let dir = null; try { dir = await T.dialog.open({ directory: true, recursive: true, title: '저장할 폴더 고르기' }); } catch (_) { /* 아래에서 취소로 봄 */ }
    if (!dir) return false;
    for (const f of files) {
      const segs = segsOf(f.name), leaf = segs.pop(); let sub = dir; for (const sg of segs) sub = await T.path.join(sub, sg);
      if (sub !== dir) await T.fs.mkdir(sub, { recursive: true });
      let p = await T.path.join(sub, leaf), n = 2; while (await T.fs.exists(p)) p = await T.path.join(sub, leaf.replace(/(\.[^.]+)?$/, m => `(${n++})${m}`));
      await T.fs.writeFile(p, new Uint8Array(await f.blob.arrayBuffer()));
    }
    return 'dir';
  }
  if (window.showDirectoryPicker) {
    let root;
    try { root = await window.showDirectoryPicker({ mode: 'readwrite' }); }
    catch (e) { if (e && e.name === 'AbortError') return false; root = null; }
    if (root) {
      for (const f of files) {
        const segs = segsOf(f.name), leaf = segs.pop(); let dir = root;
        for (const s of segs) dir = await dir.getDirectoryHandle(s, { create: true });
        let name = leaf, n = 2;
        for (;;) { try { await dir.getFileHandle(name); name = leaf.replace(/(\.[^.]+)?$/, m => `(${n++})${m}`); } catch (_) { break; } }
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(f.blob); await w.close();
      }
      return 'dir';
    }
  }
  // 같은 이름이 둘이면 뒤의 것에 (2), (3)…을 붙여요 (풀 때 덮어쓰이지 않게)
  const used = new Set(), uniq = name => { let out = name, n = 2; while (used.has(out.toLowerCase())) out = name.replace(/(\.[^./]+)?$/, m => `(${n++})${m}`); used.add(out.toLowerCase()); return out; };
  download(await makeZip(files.map(f => ({ name: uniq(segsOf(f.name).join('/')), blob: f.blob }))), zipName);
  return 'zip';
}

// ZIP 속 파일을 모두 풀어요 → [{ name, data(Uint8Array) }]
// ZIP 속 이름 읽기: UTF-8 표시(0x800)가 있으면 UTF-8. 없으면 ZIP 하나를 통째로 보고 정해요. UTF-8로 안 읽히는 이름이 하나라도 있거나
// CP949로 읽어야 한글이 되는 이름이면 한국어 윈도우의 CP949로 읽어요 (윈도우 탐색기·알집·반디집 옛 설정으로 묶은 '1화/표정' 같은 이름이 깨지지 않게)
const U8 = new TextDecoder('utf-8', { fatal: true }); let KR = null;
const HAN = s => (s.match(/[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f]/g) || []).length;
const strictU8 = b => { try { return U8.decode(b); } catch (_) { return null; } };
function nameReader(view, at, count) {   // view·at = 중앙 목록이 시작하는 곳, count = 파일 수
  let cp = false;
  for (let c = at, i = 0; i < count && c + 46 <= view.byteLength && view.getUint32(c, true) === 0x02014b50; i++) {
    const nl = view.getUint16(c + 28, true);
    if (!(view.getUint16(c + 8, true) & 0x800) && strictU8(new Uint8Array(view.buffer, view.byteOffset + c + 46, nl)) === null) { cp = true; break; }
    c += 46 + nl + view.getUint16(c + 30, true) + view.getUint16(c + 32, true);
  }
  return (b, flag) => {
    if (flag & 0x800) return new TextDecoder().decode(b);
    const u = strictU8(b); if (u !== null && !/[^\x00-\x7f]/.test(u)) return u;
    const k = (KR || (KR = new TextDecoder('euc-kr'))).decode(b), ok = !k.includes('\ufffd');
    if (u === null) return ok ? k : new TextDecoder().decode(b);
    return ok && (cp || HAN(k) > HAN(u)) ? k : u;
  };
}
export async function unzipAll(buf) {
  const u = new Uint8Array(buf), dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let e = u.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('ZIP이 아니에요');
  const n = dv.getUint16(e + 10, true), out = []; let c = dv.getUint32(e + 16, true); const nameOf = nameReader(dv, c, n);
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(c, true) !== 0x02014b50) break;
    const method = dv.getUint16(c + 10, true), size = dv.getUint32(c + 20, true), nl = dv.getUint16(c + 28, true), xl = dv.getUint16(c + 30, true), cl = dv.getUint16(c + 32, true), local = dv.getUint32(c + 42, true);
    const name = nameOf(u.subarray(c + 46, c + 46 + nl), dv.getUint16(c + 8, true)), start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true), raw = u.subarray(start, start + size);
    if (!name.endsWith('/')) out.push({ name, data: method === 0 ? raw.slice() : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) });
    c += 46 + nl + xl + cl;
  }
  return out;
}

// ZIP 속 목록을 읽어요. 파일을 통째로 메모리에 올리지 않고 필요한 조각만 잘라 읽어서, 몇 GB짜리 백업(ZIP64)도 열려요
// 결과: [{ name, size, blob(type) → 그 파일 내용(Blob) }]
export async function zipList(file) {
  const n = file.size, at0 = Math.max(0, n - 65557), tail = await part(file, at0, n), dv = new DataView(tail.buffer);
  let e = tail.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('ZIP이 아니에요');
  let count = dv.getUint16(e + 10, true), cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true);
  if ((count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) && e >= 20 && dv.getUint32(e - 20, true) === 0x07064b50) {   // ZIP64
    const at = Number(dv.getBigUint64(e - 12, true)), r = new DataView((await part(file, at, at + 56)).buffer);
    if (r.getUint32(0, true) === 0x06064b50) { count = Number(r.getBigUint64(32, true)); cdSize = Number(r.getBigUint64(40, true)); cdOff = Number(r.getBigUint64(48, true)); }
  }
  const cd = await part(file, cdOff, cdOff + cdSize), cv = new DataView(cd.buffer), out = [], nameOf = nameReader(cv, 0, count);
  for (let c = 0, i = 0; i < count && c + 46 <= cd.length && cv.getUint32(c, true) === 0x02014b50; i++) {
    const method = cv.getUint16(c + 10, true), nl = cv.getUint16(c + 28, true), xl = cv.getUint16(c + 30, true), cl = cv.getUint16(c + 32, true);
    let csize = cv.getUint32(c + 20, true), size = cv.getUint32(c + 24, true), local = cv.getUint32(c + 42, true);
    for (let x = c + 46 + nl; x + 4 <= c + 46 + nl + xl; x += 4 + cv.getUint16(x + 2, true)) {
      if (cv.getUint16(x, true) !== 1) continue; let q = x + 4;   // ZIP64 덧붙임 칸: 넘친 값만 차례로 들어 있어요
      if (size === 0xffffffff) { size = Number(cv.getBigUint64(q, true)); q += 8; }
      if (csize === 0xffffffff) { csize = Number(cv.getBigUint64(q, true)); q += 8; }
      if (local === 0xffffffff) local = Number(cv.getBigUint64(q, true));
    }
    const name = nameOf(cd.subarray(c + 46, c + 46 + nl), cv.getUint16(c + 8, true));
    if (!name.endsWith('/')) out.push({ name, size, blob: async (type = '') => {
      const lh = new DataView((await part(file, local, local + 30)).buffer), s = local + 30 + lh.getUint16(26, true) + lh.getUint16(28, true), raw = file.slice(s, s + csize);
      if (method === 0) return new Blob([raw], { type });
      if (method !== 8) throw new Error('풀 수 없는 ZIP이에요');
      const b = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob(); return type ? new Blob([b], { type }) : b;
    } });
    c += 46 + nl + xl + cl;
  }
  return out;
}
