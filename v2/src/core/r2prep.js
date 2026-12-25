// R2에 올릴 그림 한 번에 준비: WebP로 바꾸기, 긴 쪽 줄이기 (NAI 정보 지우기는 기존 'NAI 정보' 설정을 따라요).
// 'R2로 배포'와 '이미지 코드 폴더 정리'의 ③ R2에 올리기가 같이 써요. 화면과 따로인 계산만 여기 있어요. 지키는 것:
// - 투명한 곳은 그대로예요 (WebP는 투명도를 담아요). JPG로 바꾸는 일은 없어요.
// - 움직이는 그림(GIF·움직이는 WebP·움직이는 PNG)은 다시 구우면 첫 장만 남아서 손대지 않고 그대로 올려요.
// - 손볼 것이 없으면(이미 WebP이고 정한 크기보다 작으면) 원래 파일을 그대로 써요. 다시 구우면 화질만 떨어져요.
// - 설정 값이 없거나 옛 값이면 '원래 형식·크기 그대로'예요. 예전 배포·프리셋은 전처럼 돌아요.
import { clearStealth, stealthSig, stealthCols } from './files.js';

export const PREP_MAX = [0, 2048, 1536, 1024];
// WebP는 한 변이 16383px까지예요. 크롬은 더 긴 그림을 알리지 않고 잘라 버려서(아래가 사라져요) 그보다 길면 WebP로 바꾸지 않아요 (cut.js와 같아요)
export const WEBP_MAX = 16383;
const TALL = `WebP는 긴 쪽이 ${WEBP_MAX}px까지라 원래 형식 그대로 올려요`;
export const WEBP_TALL = `그림이 너무 길어서(긴 쪽 ${WEBP_MAX}px 넘음) WebP로 바꾸지 못했어요. 올릴 그림 형식을 '원래 형식 그대로'로 골라 주세요`;
export const PREP0 = { to: 'keep', q: 90, max: 0 };
// 아주 긴 그림(긴 쪽이 좁은 쪽의 3배 이상: 세로 웹툰·가로로 긴 그림)은 '긴 쪽 줄이기'를 좁은 쪽(웹툰은 폭)에 맞춰요.
// 긴 쪽으로 줄이면 800×18000 웹툰이 91×2048 막대가 돼요. 좁은 쪽이 정한 크기보다 작으면 줄이지 않아요
export const LONG_K = 3;
export const isLong = (w, h) => Math.min(w, h) > 0 && Math.max(w, h) >= LONG_K * Math.min(w, h);
export const prepScale = (w, h, max) => { if (!max || !(w > 0) || !(h > 0)) return 1; const side = isLong(w, h) ? Math.min(w, h) : Math.max(w, h); return side > max ? max / side : 1; };
const LONG_KEEP = '아주 긴 그림이라 좁은 쪽 기준으로 봐서 줄이지 않아요';
// 저장된 값 다듬기: 모르는 값은 기본으로
export const normPrep = p => {
  p = p && typeof p === 'object' ? p : {};
  const q = Math.round(+p.q);
  return { to: p.to === 'webp' ? 'webp' : 'keep', q: q >= 50 && q <= 100 ? q : PREP0.q, max: PREP_MAX.includes(+p.max) ? +p.max : 0 };
};
export const prepOn = p => { p = normPrep(p); return p.to === 'webp' || p.max > 0; };
// 처리본이 같은지 견줄 표시 (바뀐 것만 다시 올릴 때 설정이 달라졌으면 다시 올려요)
export const prepSig = p => { p = normPrep(p); return `p${p.to === 'webp' ? 'w' + p.q : 'k'}m${p.max}`; };
// 원본 덮어쓰기는 주소가 바뀌면 안 돼서 형식은 그대로 두고 줄이기만 해요
export const prepOver = p => ({ ...normPrep(p), to: 'keep' });
const TYPE = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/avif': 'avif' };
export const normFmt = s => { s = String(s || '').toLowerCase().replace(/^\./, ''); return s === 'jpeg' ? 'jpg' : s; };

// ---- 파일 앞부분으로 그림 알아보기 ----
// u = 파일 앞부분(64KB면 넉넉해요). 결과 { fmt: 'png'·'jpg'·'webp'·'gif'·'bmp'·'avif'·'', w, h(모르면 0), anim(움직이는 그림인지) }
export function imgInfo(u) {
  const n = u.length, s = (i, k) => (i + k <= n ? String.fromCharCode(...u.subarray(i, i + k)) : '');
  const be32 = i => (u[i] << 24 >>> 0) + (u[i + 1] << 16) + (u[i + 2] << 8) + u[i + 3], be16 = i => (u[i] << 8) | u[i + 1];
  const le16 = i => u[i] | (u[i + 1] << 8), le24 = i => u[i] | (u[i + 1] << 8) | (u[i + 2] << 16), le32 = i => (u[i] | (u[i + 1] << 8) | (u[i + 2] << 16)) + (u[i + 3] << 24 >>> 0);
  const out = (fmt, w = 0, h = 0, anim = false) => ({ fmt, w: w || 0, h: h || 0, anim });
  if (n < 12) return out('');
  if (u[0] === 0x89 && s(1, 3) === 'PNG') {
    let anim = false;   // 움직이는 PNG는 그림 칸(IDAT) 앞에 acTL 칸이 있어요
    for (let p = 8; p + 8 <= n;) { const len = be32(p), t = s(p + 4, 4); if (t === 'acTL') { anim = true; break; } if (t === 'IDAT' || t === 'IEND') break; p += 12 + len; }
    return out('png', n >= 24 ? be32(16) : 0, n >= 24 ? be32(20) : 0, anim);
  }
  if (u[0] === 0xff && u[1] === 0xd8) {
    for (let p = 2; p + 9 <= n && u[p] === 0xff;) {
      const m = u[p + 1]; if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return out('jpg', be16(p + 7), be16(p + 5));
      if (m === 0xda) break; p += 2 + be16(p + 2);
    }
    return out('jpg');
  }
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') {
    const t = s(12, 4);
    if (t === 'VP8X' && n >= 30) return out('webp', 1 + le24(24), 1 + le24(27), !!(u[20] & 0x02));
    if (t === 'VP8L' && n >= 25) { const b = le32(21); return out('webp', (b & 0x3fff) + 1, ((b >>> 14) & 0x3fff) + 1); }
    if (t === 'VP8 ' && n >= 30) return out('webp', le16(26) & 0x3fff, le16(28) & 0x3fff);
    return out('webp');
  }
  if (s(0, 4) === 'GIF8') return out('gif', le16(6), le16(8), true);   // GIF는 늘 그대로 올려요 (한 장짜리라도 색 수·투명이 달라질 수 있어요)
  if (s(0, 2) === 'BM' && n >= 26) return out('bmp', le32(18), Math.abs(le32(22) | 0));
  if (s(4, 4) === 'ftyp' && (s(8, 4) === 'avif' || s(8, 4) === 'avis')) return out('avif', 0, 0, s(8, 4) === 'avis');
  return out('');
}
export const blobHead = async (blob, n = 65536) => new Uint8Array(await blob.slice(0, n).arrayBuffer());

// ---- 그림 하나를 어떻게 할지 ----
// info = imgInfo 결과(모르면 null), fmt = 이름으로 아는 형식. 결과 { act: 'keep'(그대로) | 'anim'(움직여서 그대로) | 'work'(손봐요), webp, small(줄임: true·false·null=크기를 몰라 올릴 때 봐요), label }
export function prepDecide(info, p, fmt = '') {
  p = normPrep(p); fmt = normFmt((info && info.fmt) || fmt);
  if ((info && info.anim) || fmt === 'gif') return { act: 'anim', webp: false, small: false, label: fmt === 'gif' ? 'GIF는 움직이는 그림일 수 있어서 그대로 올려요' : '움직이는 그림이라 그대로 올려요' };
  if (!/^(png|jpg|webp|bmp|avif)$/.test(fmt)) return { act: 'keep', webp: false, small: false, label: '' };
  const W = info ? info.w : 0, H = info ? info.h : 0, known = W > 0 && H > 0, k = known ? prepScale(W, H, p.max) : 1, long = known ? Math.max(W, H) : 0, lg = known && isLong(W, H);
  const tall = p.to === 'webp' && fmt !== 'webp' && Math.round(long * k) > WEBP_MAX;
  const webp = p.to === 'webp' && fmt !== 'webp' && !tall, small = !p.max ? false : known ? k < 1 : null;
  const keepLong = !!(p.max && lg && !small) && (fmt !== 'bmp' && fmt !== 'avif');   // 아주 긴 그림이라 줄이지 않았어요 (알려요)
  // BMP·AVIF는 같은 형식으로 다시 만들 수 없어서, WebP로 바꿀 때만 손봐요
  if (!webp && (fmt === 'bmp' || fmt === 'avif')) return { act: 'keep', webp: false, small: false, label: '' };
  if (!webp && small === false) return { act: 'keep', webp: false, small: false, label: [tall ? TALL : '', keepLong ? LONG_KEEP : ''].filter(Boolean).join(' · ') };
  // 줄인 뒤 크기도 적어요 (3000×2000 → 1024×683). 아주 긴 그림은 좁은 쪽을 맞춰요
  const cut = `${lg ? '좁은 쪽' : '긴 쪽'} ${p.max}px로 줄임` + (known && small ? ` (${lg ? '아주 긴 그림, ' : ''}${W}×${H} → ${Math.max(1, Math.round(W * k))}×${Math.max(1, Math.round(H * k))})` : '');
  return { act: 'work', webp, small, size: known ? [Math.max(1, Math.round(W * k)), Math.max(1, Math.round(H * k))] : null, label: webp && small ? `WebP로 바꾸고 ${cut}` : webp ? (small === null && p.max ? `WebP로 바꿈 (${p.max}px보다 크면 줄임)` : 'WebP로 바꿈' + (keepLong ? ` · ${LONG_KEEP}` : '')) : small ? cut : `${p.max}px보다 크면 줄임` };
}

// ---- 바꾸기 ----
// 그림을 정한 대로 바꾼 새 파일. 손볼 것이 없거나 움직이는 그림이면 받은 파일을 그대로 돌려줘요.
// keepNai가 아니면 투명도·색의 끝 비트에 숨은 NAI 정보(서명)가 읽힐 때 지우고 구워요 (WebP는 투명도를 손실 없이 담아서 그대로 두면 남아요)
export async function prepBlob(blob, p, { keepNai = false } = {}) {
  p = normPrep(p); if (!blob || !prepOn(p)) return blob;
  const info = imgInfo(await blobHead(blob)), d = prepDecide(info, p, EXT[blob.type] || '');
  if (d.act !== 'work') return blob;
  let bmp; try { bmp = await createImageBitmap(blob); } catch (_) { throw new Error('그림을 열지 못해서 바꾸지 못했어요'); }
  try {
    const W0 = bmp.width, H0 = bmp.height, k = prepScale(W0, H0, p.max), want = d.webp ? 'webp' : normFmt(info.fmt);
    if (k === 1 && want === normFmt(info.fmt)) return blob;   // 열어 보니 이미 작았어요
    const W = Math.max(1, Math.round(W0 * k)), H = Math.max(1, Math.round(H0 * k)), c = document.createElement('canvas'); c.width = W; c.height = H;
    if (want === 'webp' && Math.max(W, H) > WEBP_MAX) throw new Error(WEBP_TALL);   // 크기를 몰라 WebP로 정했던 그림 (그대로 구우면 아래가 잘려요)
    const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    if (want === 'jpg') { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); }   // JPG를 줄일 때만 (JPG에는 투명이 없어요)
    g.drawImage(bmp, 0, 0, W, H);
    if (!keepNai && want !== 'jpg') { const w = Math.min(W, stealthCols(H, 152, 0)); let hit = null; try { hit = stealthSig(g.getImageData(0, 0, w, H).data, w, H, W); } catch (_) { /* 못 읽으면 지우는 쪽으로 */ hit = true; } if (hit) clearStealth(c); }
    const out = await new Promise(r => c.toBlob(r, TYPE[want], want === 'png' ? undefined : p.q / 100));
    if (!out) throw new Error('그림이 너무 커서 바꾸지 못했어요. 긴 쪽 줄이기를 골라 주세요');
    if (want === 'webp' && out.type !== 'image/webp') throw new Error('이 PC의 브라우저가 WebP를 만들지 못해요');
    return out;
  } finally { bmp.close(); }
}
// WebP로 바꾸니 오히려 커졌는지 (작은 그림·색이 적은 PNG는 WebP가 더 무거워요). before = 바꾸기 전 파일, after = prepBlob 결과
export const grew = (before, after) => !!(before && after && after !== before && after.type === 'image/webp' && before.type !== 'image/webp' && after.size > before.size);
// 그럴 때 쓸 준비 값: 줄이기만 해요 (줄이기도 없으면 null = 손대지 않아요)
export const noWebp = p => { p = normPrep(p); return p.max ? { ...p, to: 'keep' } : null; };
export const GREW = 'WebP로 바꾸면 오히려 커져서 원래 형식 그대로';
// 바꿀 형식의 확장자 (이름을 바꿔야 하면 'webp', 아니면 '')
export const prepExt = (d) => (d && d.act === 'work' && d.webp ? 'webp' : '');
// 고친 그림판을 구울 때 쓸 값: 형식·배율·화질. 한 번만 구워서 화질이 두 번 떨어지지 않게요
export function prepBake(p, w, h, ext, q) {
  p = normPrep(p); const long = Math.max(w || 0, h || 0), k = prepScale(w, h, p.max);
  if (p.to === 'webp' && long * k > WEBP_MAX + 0.5) throw new Error(WEBP_TALL);   // 이름은 이미 .webp로 정해서 원래 형식으로 굽지 않고 알려요
  return p.to === 'webp' ? { ext: 'webp', k, q: p.q } : { ext, k, q };
}

// ---- 크기 어림 ----
// items = [{ size(지금 크기), work(손볼지), make() → 바꾼 Blob }]. 손볼 것 가운데 몇 장만 실제로 바꿔 보고 그 비율로 나머지를 셈해요
// 결과 { before, after, n(바꿔 본 수), all(손볼 수), exact(모두 바꿔 봤는지), count(올릴 그림 수) }
export async function estimate(items, { sample = 4, stop = () => false } = {}) {
  const before = items.reduce((a, x) => a + (x.size || 0), 0), work = items.filter(x => x.work && x.size > 0).sort((a, b) => a.size - b.size);
  if (!work.length) return { before, after: before, n: 0, all: 0, exact: true, count: items.length };
  const pick = work.length <= sample ? work : [...new Set(Array.from({ length: sample }, (_, i) => Math.round(i * (work.length - 1) / (sample - 1))))].map(i => work[i]);
  let inB = 0, outB = 0, n = 0; const done = new Set();
  for (const x of pick) {
    if (stop()) return null;
    try { const b = await x.make(); if (b) { inB += x.size; outB += b.size; n++; done.add(x); } } catch (_) { /* 이 장은 빼고 어림해요 */ }
  }
  const rest = items.filter(x => !(x.work && x.size > 0)).reduce((a, x) => a + (x.size || 0), 0), left = work.filter(x => !done.has(x)).reduce((a, x) => a + x.size, 0);
  return { before, after: Math.round(rest + outB + (n ? outB / inB : 1) * left), n, all: work.length, exact: n === work.length, count: items.length };
}
// 섞인 형식 (움직이는 GIF는 늘 그대로라 빼요). list = 형식 이름들
export const mixedKinds = list => [...new Set(list.map(normFmt).filter(x => x && x !== 'gif'))].sort();
