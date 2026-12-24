// R2에 올릴 그림 준비 화면 조각: 'R2로 배포'와 '이미지 코드 폴더 정리'가 같이 써요 (WebP로 바꾸기·긴 쪽 줄이기·크기 어림).
// 계산은 core/r2prep.js. 고른 값은 설정 'r2Prep'에 남아서 두 창이 같이 써요.
import { h } from './dom.js';
import { settings } from '../core/settings.js';
import { stripMeta } from '../core/files.js';
import { pool, isPic, picExt, isBare, extOfKey } from '../core/r2.js';
import { normPrep, prepOn, prepDecide, prepBlob, prepSig, prepOver, imgInfo, blobHead, estimate, mixedKinds, PREP_MAX, WEBP_TALL } from '../core/r2prep.js';

export const prepNow = () => normPrep(settings.get('r2Prep'));
export const prepKeep = p => settings.set('r2Prep', normPrep(p));
const fmtSize = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : (n || 0) + ' B');

// 고르는 칸 묶음. p = 지금 값, set(새 값), opt = { over(원본 덮어쓰기), lock('WebP로 못 바꾸는 까닭'), meta('keep'이면 NAI 정보 남기기), names(이름이 어떻게 되는지 한 줄) }
export function prepFields(p, set, opt = {}) {
  p = normPrep(p);
  const webp = p.to === 'webp' && !opt.over && !opt.lock, field = (label, ...el) => h('label.field', null, h('span.field-name.r2-w', null, label), ...el);
  const notes = [
    opt.over ? '원본 덮어쓰기에서는 주소가 바뀌지 않게 형식은 그대로 두고, 고친 그림의 크기만 줄여요.' : '',
    opt.lock || '',
    webp ? (opt.names || '이름의 확장자도 .webp로 바뀌어요 (01.png → 01.webp).') + ' 투명한 곳은 그대로 남아요.' : '',
    prepOn(p) ? '움직이는 그림(GIF·움직이는 WebP)은 바꾸지 않고 그대로 올려요.' : '',
    // 줄이기만 해도 다시 구워서 PNG의 글자 칸·투명도에 숨은 정보가 깨져요
    opt.meta === 'keep' && (webp || p.max) ? 'NAI 정보를 남기기로 했어도, WebP로 바꾸거나 줄인 그림에는 프롬프트가 남지 않을 수 있어요 (PNG에 글로 적힌 프롬프트는 따라가지 않아요).' : '',
  ].filter(Boolean);
  return h('div.r2-form.r2-prep', { 'data-k': 'prep' },
    field('올릴 그림 형식',
      h('select.text', { 'aria-label': '올릴 그림 형식', 'data-k': 'prepTo', disabled: !!(opt.over || opt.lock), title: '여러 형식이 섞인 그림을 한 번에 WebP로 맞춰요. 보통 PNG보다 훨씬 가벼워져요', onchange: e => set({ ...p, to: e.target.value }) },
        [['keep', '원래 형식 그대로 (기본)'], ['webp', 'WebP로 바꾸기']].map(([v, t]) => h('option', { value: v, selected: (opt.over || opt.lock ? 'keep' : p.to) === v }, t))),
      webp ? h('span.field-name', null, '화질') : null,
      webp ? h('input.num', { type: 'number', min: 50, max: 100, value: p.q, 'aria-label': 'WebP 화질', 'data-k': 'prepQ', title: '50~100. 높을수록 선명하고 무거워요. 보통 90이면 눈으로는 차이가 거의 없어요', onchange: e => set({ ...p, q: Math.max(50, Math.min(100, Math.round(+e.target.value || 90))) }) }) : null),
    field('긴 쪽 줄이기',
      h('select.text', { 'aria-label': '긴 쪽 줄이기', 'data-k': 'prepMax', title: '정한 크기보다 큰 그림만 비율을 지켜 줄여요. 작은 그림은 그대로예요', onchange: e => set({ ...p, max: +e.target.value }) },
        PREP_MAX.map(v => h('option', { value: v, selected: p.max === v }, v ? `긴 쪽이 ${v}px보다 크면 줄이기` : '원본 크기 그대로 (기본)')))),
    notes.length ? h('p.dlg-text.r2-note', { 'data-k': 'prepNote' }, notes.join(' ')) : null);
}

// 크기 한 줄: est = estimate 결과(어림 중이면 'wait'), done = 다 올린 뒤 실제 크기
export function sizeText(est, p, done = null) {
  if (done) return `올린 그림 ${done.n}장, 모두 ${fmtSize(done.bytes)}` + (done.before && done.before !== done.bytes ? ` (원래 ${fmtSize(done.before)})` : '');
  if (est === 'wait') return '올릴 그림 크기를 어림하는 중이에요…';
  if (!est || !est.count) return '';
  if (!prepOn(p) || !est.all) return `올릴 그림 모두 약 ${fmtSize(est.before)}`;
  return `올릴 그림 크기: 지금 약 ${fmtSize(est.before)} → 준비 뒤 약 ${fmtSize(est.after)}` + (est.exact ? '' : ` (손볼 ${est.all}장 가운데 ${est.n}장을 미리 바꿔 보고 어림했어요)`);
}

// ---- R2로 배포 ----
// 계획 전에: 손볼 그림을 처리본(edited)으로 넣어요. 이미 고친 그림은 처리본을 만든 뒤 이어서 손봐요.
// a = { objects, edited, held, notes, p, over, copyRest, keepNai, src, local(o) → (() => Promise<Blob>) | null, remote(o) → Promise<Blob>, part(o) → Promise<Uint8Array>, probe(list), tell }
// 결과 { work(손볼 수), anim(움직여서 그대로 둔 수), remote(R2에서 받아 바꿀 수) }
export async function deployPrep(a) {
  const P = a.over ? prepOver(a.p) : normPrep(a.p), out = { work: 0, anim: 0, remote: 0 }; if (!prepOn(P)) return out;
  const list = a.objects.filter(o => o.key.startsWith(a.src) && !a.held.has(o.key) && (a.edited.has(o.key) || (!a.over && a.copyRest))), known = new Set(list.filter(isPic).map(o => o.key));
  await a.probe(list.filter(o => o.pic === undefined && isBare(o.key)));   // 확장자 없는 파일도 그림이면 알아봐요
  // 준비 값 표시에 NAI 정보 선택도 넣어요: 남기기로 올린 뒤 지우기로 바꾸면 '바뀐 것만'이 프롬프트가 남은 파일을 건너뛰지 않게
  const pics = list.filter(isPic), ps = prepSig(P) + (a.keepNai ? ':n' : ''); let n = 0;
  await pool(pics, 6, async o => {
    const e = a.edited.get(o.key), get = a.local(o); let info = null;
    a.tell(`올릴 그림을 살펴보는 중이에요. ${++n} / ${pics.length}`);
    // 고친 그림판·일괄 처리 결과는 늘 한 장짜리 그림이라 원본을 보지 않아요. 프롬프트만 지운 그림은 원본을 봐요 (움직이는 그림일 수 있어요)
    if (!e || e.strip) { try { info = imgInfo(get ? await blobHead(await get()) : await a.part(o)); } catch (err) { if (err && err.kind === 'stop') throw err; } }
    const d = prepDecide(info, P, (e && !e.strip && e.ext) || picExt(o));
    if (d.act === 'anim') { out.anim++; a.notes.set(o.key, [a.notes.get(o.key), d.label].filter(Boolean).join(' · ')); return; }
    if (d.act !== 'work') { if (d.label) a.notes.set(o.key, [a.notes.get(o.key), d.label].filter(Boolean).join(' · ')); return; }   // 너무 길어서 WebP로 못 바꾸는 그림 등
    out.work++;
    // 올린 파일에 원본 ETag와 준비 값을 붙여 둬요: 보관함에 없는 그림은 배포 기록이 없어서, '바뀐 것만'이 이것으로 지난번 그대로인지 봐요
    const mark = sig => ({ 'pote-src': o.etag || '', 'pote-prep': sig });
    // 이름을 .webp로 정했는데 열어 보니 WebP로 못 바꾸는 그림(아주 긴 그림)이면 다른 형식을 .webp 이름으로 올리지 않게 멈춰요
    const webpOnly = b => { if (d.webp && b && b.type !== 'image/webp') throw new Error(WEBP_TALL); return b; };
    if (e) { const sig = `${e.sig}:${ps}`; a.edited.set(o.key, { ...e, name: `${e.name} · ${d.label}`, ext: d.webp ? 'webp' : e.ext, sig, mark: mark(sig), prep: d, make: async () => webpOnly(await prepBlob(await e.make(), P, { keepNai: a.keepNai })) }); return; }
    const base = get || (() => a.remote(o)); if (!get && known.has(o.key)) out.remote++;   // 보관함에 없던 그림 (확장자 없는 파일은 원래 그림으로 세지 않았어요)
    const sig = `s:${o.etag}:${ps}`;
    a.edited.set(o.key, { name: d.label, ext: d.webp ? 'webp' : extOfKey(o.key) ? '' : o.pic || '', sig, mark: mark(sig), prep: d, remote: !get, make: async () => { const b = await base(); return webpOnly(await prepBlob(a.keepNai ? b : await stripMeta(b), P, { keepNai: a.keepNai })); } });
  });
  return out;
}
// 바뀐 것만 다시 배포: 보관함에 없어 R2에서 받아 바꾼 그림은, 대상 파일에 붙여 둔 표시(원본 ETag·준비 값)가 같으면 건너뛰어요.
// HTML판은 버킷의 CORS가 그 표시를 보여 주지 않으면 못 읽어서 다시 올려요 (틀리지는 않아요). head(key) → { meta } | null
export async function skipSame(rows, edited, head) {
  const todo = rows.filter(r => r.state === 'wait' && r.how === 'put' && r.clash && !r.mine && (edited.get(r.key) || {}).remote);
  await pool(todo, 6, async r => {
    let i = null; try { i = await head(r.to); } catch (_) { return; }
    if (i && i.meta && i.meta['pote-src'] === r.etag && i.meta['pote-prep'] === r.sig) { r.state = 'skip'; r.why = '지난번에 올린 그대로예요'; }
  });
  return todo.filter(r => r.state === 'skip').length;
}
// 지난번과 다른 이름으로 올라가면 알려요 (01.png → 01.webp: 옛 파일은 대상 폴더에 그대로 남아요). outOf(원본 key) = 그 그림의 배포 기록
export function renameNotes(rows, outOf, dst) {
  const stem = k => k.replace(/\.[a-z0-9]+$/i, '');
  for (const r of rows) {
    if (r.state === 'hold') continue;
    const old = Object.keys(outOf(r.key) || {}).find(k => k !== r.to && k.startsWith(dst) && stem(k) === stem(r.to));
    if (old) r.note = [r.note, `지난번에 올린 파일(${old.slice(dst.length)})은 대상 폴더에 그대로 남아요`].filter(Boolean).join(' · ');
  }
}
// 어림에 쓸 줄: 올릴 그림 줄만 (건너뛰는 것·보류는 빼요)
export const deployItems = (rows, edited) => rows.filter(r => r.img && r.state === 'wait').map(r => ({ size: r.size || 0, work: !!(edited.get(r.key) || {}).prep, make: r.make }));
// 올라갈 그림의 형식들 (섞였는지 보려고)
export const deployKinds = (rows, edited, objects) => { const by = new Map(objects.map(o => [o.key, o])); return mixedKinds(rows.filter(r => r.img && r.state !== 'hold').map(r => (edited.get(r.key) || {}).ext || (by.has(r.key) ? picExt(by.get(r.key)) : extOfKey(r.key)))); };
// 다 올린 뒤 실제 크기
export const doneSize = rows => { const ok = rows.filter(r => r.img && r.state === 'ok'); return ok.length ? { n: ok.length, bytes: ok.reduce((a, r) => a + (r.how === 'put' ? r.outSize || 0 : r.size || 0), 0), before: ok.reduce((a, r) => a + (r.size || 0), 0) } : null; };

// ---- 이미지 코드 폴더 정리 ----
// 'R2 안 복사' 줄 가운데 손볼 것은 R2에서 받아 바꿔 올리는 줄로 바꿔요 (r.r2src). 결과: 바꾼 줄 수
export async function codesPrep(rows, { p, part, tell = () => {} }) {
  if (!prepOn(p)) return 0;
  const cp = rows.filter(r => r.how === 'copy' && r.state === 'wait'); let n = 0, k = 0;
  await pool(cp, 6, async r => {
    tell(`R2의 그림을 살펴보는 중이에요. ${++n} / ${cp.length}`);
    let info = null; try { info = imgInfo(await part(r.from)); } catch (e) { if (e && e.kind === 'stop') throw e; }
    const d = prepDecide(info, p, extOfKey(r.from));
    if (d.act === 'anim') { r.note = d.label; return; }
    if (d.act !== 'work') { if (d.label) r.note = d.label; return; }
    r.how = 'put'; r.r2src = { key: r.from, etag: r.etag || '' }; r.note = d.label; k++;
  });
  return k;
}
export { estimate, prepOn, prepBlob, prepDecide, mixedKinds, normPrep };
