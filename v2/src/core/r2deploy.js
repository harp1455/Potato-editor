// R2로 배포하기: 무엇을 어디로 올릴지 정하고(계획), 차례로 올려요. 화면과 따로라서 시험하기 쉬워요.
// 지키는 것:
// - 원본 폴더에는 아무것도 쓰지 않아요 (새 폴더로 배포할 때. 대상이 원본 폴더와 같거나 그 안이면 계획 단계에서 막아요).
// - 고친 그림은 처리본을 올리고, 손대지 않은 것은 R2 안에서 복사만 해요 (받았다 다시 올리지 않아요).
// - 여러 파일이 '한 번에 모두' 올라간다고 믿지 않아요: 파일마다 됐는지 따로 적고, 안 된 것만 다시 할 수 있어요.
// - 복사할 때는 원본이 그대로인지(ETag) 같이 확인해요. 그사이 바뀌었으면 올리지 않고 알려요.
import { pool, extOfKey, TYPES, R2Error } from './r2.js';

// 폴더 경로 다듬기: 앞의 / 는 빼고, 끝에는 / 하나. 빈 글이면 ''
export const normPrefix = s => { const p = String(s || '').trim().replace(/\\/g, '/').split('/').map(x => x.trim()).filter(Boolean).join('/'); return p ? p + '/' : ''; };
// 대상 폴더가 원본을 다치게 하는지: 같은 곳, 원본 안, 원본을 품는 곳
export function clashWithSource(src, dst) {
  src = normPrefix(src); dst = normPrefix(dst);
  if (!dst) return '대상 폴더 이름을 적어 주세요.';
  if (!src) return '원본 폴더가 없어요.';
  if (dst === src) return '대상 폴더가 원본 폴더와 같아요. 원본은 바꾸지 않아요. 다른 이름을 적어 주세요.';
  if (dst.startsWith(src)) return '대상 폴더가 원본 폴더 안에 있어요. 원본 폴더 밖의 이름을 적어 주세요.';
  if (src.startsWith(dst)) return '대상 폴더 안에 원본 폴더가 들어 있어요. 다른 이름을 적어 주세요.';
  if (/[\x00-\x1f]/.test(dst) || dst.length > 512) return '대상 폴더 이름에 쓸 수 없는 글자가 있거나 너무 길어요.';
  return '';
}
// DH/ → DH2/, DH3/ … (DH2/에서 시작해도 DH3/, DH4/ …). n번째 후보
export function numbered(src, n) {
  const parts = normPrefix(src).slice(0, -1).split('/'), last = parts.pop() || '', base = last.replace(/\d+$/, '') || last;
  return [...parts, base + n].join('/') + '/';
}
// 비어 있는 다음 번호 폴더를 찾아요
export async function freeTarget(client, src, signal) {
  const s = normPrefix(src);
  for (let n = 2; n < 1000; n++) { const c = numbered(s, n); if (c !== s && !await client.any(c, signal)) return c; }
  throw new Error('빈 번호 폴더를 찾지 못했어요. 대상 폴더 이름을 직접 적어 주세요.');
}
// 계획 세우기.
//   objects = 원본 폴더 아래 R2의 모든 파일 [{ key, etag, size }]
//   edited = Map(원본 key → { make(): Promise<Blob>, name }) 고친 그림 (처리본을 만드는 법)
//   held = Map(원본 key → 까닭) 올리면 안 되는 그림 (처리 실패·검수 대기 등). 원본 그대로 나가지 않게 보류해요
//   existing = Map(대상 key → { etag }) 대상 폴더에 이미 있는 것, clash = 'over' 덮어쓰기 | 'skip' 건너뛰기
// 결과 rows = [{ key, to, how: 'put' | 'copy' | 'hold', clash, state: 'wait' | 'skip' | 'hold', etag, size, why }]
export function planDeploy({ src, dst, objects, edited = new Map(), held = new Map(), existing = new Map(), clash = 'skip' }) {
  src = normPrefix(src); dst = normPrefix(dst);
  const bad = clashWithSource(src, dst); if (bad) throw new Error(bad);
  const rows = [];
  for (const o of objects) {
    if (!o.key.startsWith(src)) continue;
    const to = dst + o.key.slice(src.length);
    const row = { key: o.key, to, etag: o.etag || '', size: o.size || 0, how: edited.has(o.key) ? 'put' : 'copy', clash: existing.has(to), state: 'wait', why: '', tries: 0 };
    if (held.has(o.key)) { row.state = 'hold'; row.how = 'hold'; row.why = held.get(o.key); }
    else if (row.how === 'put') {
      const e = edited.get(o.key); row.make = e.make; row.name = e.name || '';
      if (!TYPES[extOfKey(o.key)] || !/^(png|jpe?g|webp)$/.test(extOfKey(o.key))) { row.state = 'hold'; row.how = 'hold'; row.why = '이 형식은 고친 그림을 같은 이름으로 만들 수 없어요 (PNG·JPG·WebP만)'; }
    }
    if (row.state === 'wait' && row.clash && clash === 'skip') { row.state = 'skip'; row.why = '대상에 이미 있어요'; }
    rows.push(row);
  }
  return rows;
}
export const planCount = rows => ({
  all: rows.length, put: rows.filter(r => r.how === 'put' && r.state !== 'skip').length, copy: rows.filter(r => r.how === 'copy' && r.state !== 'skip').length,
  skip: rows.filter(r => r.state === 'skip').length, hold: rows.filter(r => r.state === 'hold').length, over: rows.filter(r => r.clash && r.state === 'wait').length,
  ok: rows.filter(r => r.state === 'ok').length, fail: rows.filter(r => r.state === 'fail').length, left: rows.filter(r => r.state === 'wait').length,
});
// 올리기. 기다리는 줄(wait)만 해요. 안 된 줄은 fail로 남고, retryFailed(rows) 뒤 다시 부르면 그것만 해요.
//   src = 원본 폴더(다시 한 번 지켜요), onStep(row) = 줄 하나가 바뀔 때마다, conc = 같이 보내는 수
export async function runDeploy(client, rows, { src, signal, onStep, conc = 3, cache = '' } = {}) {
  src = normPrefix(src);
  const todo = rows.filter(r => r.state === 'wait');
  for (const r of todo) if (src && (r.to === r.key || r.to.startsWith(src))) throw new Error('원본 폴더에 쓰려는 계획이라 멈췄어요.');   // 계획이 잘못됐을 때의 마지막 문
  await pool(todo, conc, async r => {
    if (signal && signal.aborted) return;
    r.state = 'run'; r.tries++; if (onStep) onStep(r);
    try {
      if (r.how === 'copy') { const x = await client.copy(r.key, r.to, { ifMatch: r.etag, signal }); r.outEtag = x.etag; }
      else {
        const blob = await r.make(); if (!blob) throw new Error('처리본을 만들지 못했어요');
        let info = null; try { info = await client.head(r.key, signal); } catch (e) { if (e.kind === 'stop') throw e; }   // NAIP가 붙여 둔 정보(덧붙인 값·보관 시간)를 따라가요
        const x = await client.put(r.to, blob, { type: TYPES[extOfKey(r.to)] || blob.type, meta: info ? info.meta : {}, cache: cache || (info && info.cache) || '', ifNone: !r.clash, signal });
        r.outEtag = x.etag; r.outSize = blob.size;
      }
      r.state = 'ok'; r.why = ''; r.at = Date.now();
    } catch (e) {
      if (e instanceof R2Error && e.kind === 'stop') { r.state = 'wait'; r.tries--; }
      else { r.state = 'fail'; r.kind = (e && e.kind) || 'err'; r.why = e && e.kind === 'changed' ? 'R2의 원본이 가져온 뒤에 바뀌었어요' : e && e.kind === 'exists' ? '그사이 대상에 같은 이름이 생겼어요' : (e && e.message) || '올리지 못했어요'; }
    }
    if (onStep) onStep(r);
  }, signal);
  return planCount(rows);
}
export function retryFailed(rows) { let n = 0; for (const r of rows) if (r.state === 'fail') { r.state = 'wait'; r.why = ''; n++; } return n; }
// 다 올린 뒤 맞춰 보기: 원본의 파일 수·이름이 대상과 맞는지. 결과 { missing: [대상에 없는 것], extra: [원본에 없는데 대상에 있는 것] }
export async function verifyDeploy(client, { src, dst, signal }) {
  src = normPrefix(src); dst = normPrefix(dst);
  const [a, b] = [await client.listAll(src, { signal }), await client.listAll(dst, { signal })];
  const A = new Set(a.map(o => o.key.slice(src.length))), B = new Set(b.map(o => o.key.slice(dst.length)));
  return { src: A.size, dst: B.size, missing: [...A].filter(k => !B.has(k)), extra: [...B].filter(k => !A.has(k)) };
}
