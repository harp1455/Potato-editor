// 그림 용량 맞추기 (정지 그림): 정한 용량 안에 들어가게 화질을 찾고, 가장 낮은 화질로도 넘으면 크기를 조금씩 줄여요. 넘는 파일은 내지 않아요.
// JPG·WebP: 처음 화질로 만들어 보고 넘을 때만 가장 낮은 화질(50)을 봐요. 그래도 넘으면 크기 줄이기로, 들어가면 그 사이를 반씩 좁혀 가장 높은 화질을 찾아요 (많아야 9번 만들어요)
// PNG는 화질로는 줄지 않아요: png = shrink(크기를 줄여 PNG 그대로) / webp / jpg(그 형식으로 바꿔 화질부터 맞추기)
// 영상·움짤의 용량 맞추기는 encode.js의 encodeFit이에요.

export const MB = 1e6;   // 올리는 곳마다 MB 셈이 달라서(100만·약 105만 바이트) 작은 쪽으로 맞춰요. 어느 셈으로 봐도 넘지 않아요
export const MIN_Q = 50;   // 이보다 낮은 화질은 뭉개져 보여서, 차라리 크기를 살짝 줄여요
// 브라우저가 그릴 수 있는 그림판 크기: 한 변 65535px, 넓이 16384 × 16384 화소까지. 넘으면 붓질·저장·내보내기가 말없이 안 돼요
export const CANVAS_MAX = Object.freeze({ side: 65535, area: 16384 * 16384 });
export const tooBig = (w, h) => w > CANVAS_MAX.side || h > CANVAS_MAX.side || w * h > CANVAS_MAX.area;
export const WEBP_MAX = 16383;   // WebP는 한 변이 16383px까지예요. 크롬은 더 긴 그림을 알리지 않고 잘라 버려요 (cut.js와 같아요)
const TALL = `그림이 너무 길어서(긴 쪽 ${WEBP_MAX}px 넘음) WebP로 만들 수 없어요. 크기를 줄이거나 PNG·JPG로 저장해 주세요.`;
export const FIT0 = Object.freeze({ on: false, mb: 5, png: 'shrink' });
export const FIT_PNG = [['shrink', '크기를 줄여서 PNG 그대로'], ['webp', 'WebP로 바꿔서 맞추기'], ['jpg', 'JPG로 바꿔서 맞추기 (투명한 곳은 흰색)']];
const TYPES = { webp: 'image/webp', jpg: 'image/jpeg' };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// 저장해 둔 값(설정의 cap 칸)을 늘 같은 모양으로: { on, mb(0.05~500), png }. 옛 설정에 없으면 꺼진 채예요
// (일괄 처리의 옛 설정에는 fit이 '긴 쪽 줄이기' 숫자로 남아 있어서 이름을 cap으로 했어요)
export function fitOf(v) {
  const f = { ...FIT0, ...(v && typeof v === 'object' ? v : {}) };
  f.on = !!f.on; f.mb = Math.round(clamp(+f.mb || FIT0.mb, 0.05, 500) * 100) / 100;
  if (!FIT_PNG.some(x => x[0] === f.png)) f.png = FIT0.png;
  return f;
}
export const fitMax = v => { const f = fitOf(v); return f.on ? Math.floor(f.mb * MB) : 0; };   // 바이트 (꺼졌으면 0)
// 파일 크기 글: 앱 어디서나 이것 하나로 (1MB = 1,000,000바이트, 숫자와 단위는 붙여 써요: 25KB, 1.23MB, 2.4GB)
export const mbText = b => (b < 1000 ? `${Math.max(0, Math.round(b || 0))}B` : b < 0.1 * MB ? `${Math.max(1, Math.round(b / 1000))}KB` : b < 1000 * MB ? `${(b / MB).toFixed(b < 10 * MB ? 2 : 1)}MB` : `${(b / (1000 * MB)).toFixed(1)}GB`);

// enc(type, q, k) → Blob 또는 { blob, … } (q = 화질 0~100, k = 배율 0~1, 1이면 그대로)
// o = { max(바이트, 0이면 한 번만 만들어요), png, w, h(처음 크기: 너무 작게 줄이지 않게), limit(만들어 보는 횟수, 기본 9), hint(지난번에 맞춘 { type, q, k }: 먼저 해 봐요) }
// 결과 { blob, out(enc가 준 것), type, q, k, tries, fit(넘지 않았는지), max, type0, q0 }
export async function fitEncode(enc, type, q, o = {}) {
  const max = o.max || 0, limit = o.limit || 9, long = Math.max(o.w || 0, o.h || 0); let tries = 0;
  const run = async (t, qq, k) => { if (t === 'image/webp' && long * k > WEBP_MAX + 0.5) throw Object.assign(new Error(TALL), { why: 'tall' });   // 잘린 WebP를 내지 않게
    tries++; const out = await enc(t, qq, k), blob = out && (out instanceof Blob ? out : out.blob); if (!blob) throw new Error('그림을 만들지 못했어요 (너무 커요)'); return { out, blob, type: t, q: qq, k }; };
  const done = (r, fit = true) => ({ ...r, tries, fit, max, type0: type, q0: q });
  const shrink = async last => {   // 넘친 만큼 넓이를 줄여요 (한 번에 적어도 10%). 화질은 그대로
    const long = Math.max(o.w || 0, o.h || 0), kMin = long ? Math.min(1, 16 / long) : 0.02; let k = 1, cur = last, kBad = 1, sBad = last.blob.size;   // kBad = 넘었던 가장 작은 배율, sBad = 그때 용량
    while (cur.blob.size > max) {
      if (k <= kMin || tries >= limit + 8) return done(cur, false);
      kBad = k; sBad = cur.blob.size; k = Math.max(kMin, Math.min(k * 0.9, k * Math.sqrt(max / cur.blob.size) * 0.95));
      cur = await run(cur.type, cur.q, k);
    }
    // 너무 많이 줄였으면 넘었던 배율과의 사이를 좁혀요: 목표의 90%를 넘거나 배율 차이가 1%보다 작아질 때까지 (많아야 5번).
    // 용량이 넓이(배율²)에 비례한다고 보고 목표의 95%가 될 배율을 어림해요 (반씩 좁히는 것보다 빨리 닿아요)
    for (let i = 0; i < 5 && cur.blob.size < max * 0.9 && kBad - cur.k > 0.01 && tries < limit + 8; i++) {
      const a = cur.k * cur.k, b = kBad * kBad, t = sBad > cur.blob.size ? (max * 0.95 - cur.blob.size) / (sBad - cur.blob.size) : 0.5;
      const m = await run(cur.type, cur.q, Math.sqrt(a + (b - a) * Math.min(0.9, Math.max(0.1, t))));
      if (m.blob.size <= max) cur = m; else { kBad = m.k; sBad = m.blob.size; }
    }
    return done(cur);
  };
  const hk = o.hint;   // 지난번 값이 이번에도 넉넉히 맞으면 그대로 (바로 저장처럼 같은 그림판을 거듭 맞출 때 처음부터 다시 찾지 않게)
  if (max && hk && (hk.type === type || (type === 'image/png' && hk.type === (TYPES[o.png] || type))) && !(hk.q === q && hk.k === 1 && hk.type === type)) {
    const h = await run(hk.type, hk.q, hk.k).catch(() => null);
    if (h && h.blob.size <= max && (h.blob.size >= max * 0.85 || (hk.q >= q && hk.k >= 1))) return done(h);   // 넉넉히 맞거나, 그 형식으로 가장 좋은 값(처음 화질·원래 크기)이면
  }
  let r = await run(type, q, 1);
  if (!max || r.blob.size <= max) return done(r);
  let t = type;
  if (t === 'image/png') {
    if (!TYPES[o.png]) return shrink(r);
    t = TYPES[o.png];
    if (t === 'image/webp' && Math.max(o.w || 0, o.h || 0) > WEBP_MAX) return { ...done(r, false), why: 'tall' };   // 바꾸면 아래가 잘린 WebP가 나와서, 맞췄다고 하지 않아요
    r = await run(t, q, 1); if (r.blob.size <= max) return done(r);
  }
  const lo0 = Math.min(MIN_Q, q), low = q > lo0 ? await run(t, lo0, 1) : r;
  if (low.blob.size > max) return shrink(low);
  let lo = lo0, hi = q, best = low;
  while (hi - lo > 2 && tries < limit) { const mid = Math.round((lo + hi) / 2), m = await run(t, mid, 1); if (m.blob.size <= max) { lo = mid; best = m; } else hi = mid; }
  return done(best);
}

const NAME = { 'image/png': 'PNG', 'image/jpeg': 'JPG', 'image/webp': 'WebP' };
// 맞추지 못한 까닭 (알림 글). name = 그림 이름 (없으면 '')
export const fitFail = (r, mb, name = '') => (r && r.why === 'tall' ? `${name ? `'${name}' 그림은 ` : ''}너무 길어서(긴 쪽 ${WEBP_MAX}px 넘음) WebP로 바꿀 수 없어요. 'PNG가 넘을 때'에서 '크기를 줄여서 PNG 그대로'나 'JPG로 바꿔서 맞추기'를 골라 주세요.` : `${name ? `'${name}' 그림은 ` : ''}${mb}MB 안으로 맞추지 못했어요. 용량을 조금 늘려 주세요.`);
// 맞춘 일을 한 줄로: 'WebP로 바꿈 · 화질 92 → 78 · 크기 90%로 줄임'. 바꾼 게 없으면 ''
export function fitHow(r) {
  if (!r || !r.max) return '';
  const out = [];
  if (r.type !== r.type0) out.push(`${NAME[r.type]}로 바꿈`);
  if (r.type !== 'image/png' && r.q < r.q0) out.push(`화질 ${r.q0} → ${r.q}`);
  if (r.k < 1) out.push(`크기 ${Math.round(r.k * 100)}%로 줄임`);
  return out.join(' · ');
}
// 알림 끝말: 다 된 용량. list = [{ blob, fit(fitEncode 결과, 손대지 않은 파일은 없음) }], v = 용량 맞추기 설정
export function fitTail(list, v) {
  const f = fitOf(v); if (!f.on || !list.length) return '';
  const big = Math.max(...list.map(x => x.blob.size)), lim = `${f.mb}MB 이하`;
  if (list.length === 1) { const how = fitHow(list[0].fit); return ` 용량은 ${mbText(big)}예요 (${lim}${how ? ' · ' + how : ''}).`; }
  const n = k => list.filter(x => x.fit && k(x.fit)).length, q = n(r => r.type !== 'image/png' && r.q < r.q0), k = n(r => r.k < 1), t = n(r => r.type !== r.type0);
  const more = [q && `화질을 낮춘 것 ${q}장`, k && `크기를 줄인 것 ${k}장`, t && `형식을 바꾼 것 ${t}장`].filter(Boolean);
  return ` 모두 ${lim}예요 (가장 큰 것 ${mbText(big)}${more.length ? '. ' + more.join(', ') : ''}).`;
}
