// R2로 배포하기: 무엇을 어디로 올릴지 정하고(계획), 차례로 올려요. 화면과 따로라서 시험하기 쉬워요.
// 배포 방식 (mode):
//   new  = 새 폴더로 (DH → DH2). 기본값. 원본 폴더에는 아무것도 쓰지 않아요 (대상이 원본과 같거나 그 안이면 계획 단계에서 막아요).
//   over = 원본 덮어쓰기 (DH/01.webp → DH/01.webp). 고친 그림만, 원본이 가져온 그대로일 때만(ETag), 원하면 백업 폴더에 먼저 복사해 두고.
// 범위 (only): all = 모두, changed = 바뀐 것만 (지난번에 올린 뒤로 원본·처리본이 그대로이고 대상에 그대로 있으면 건너뛰어요)
// 지키는 것:
// - 고친 그림은 처리본을 올리고, 손대지 않은 것은 R2 안에서 복사만 해요 (받았다 다시 올리지 않아요).
// - 처리 실패·검수 대기 그림은 보류해요. 모르는 사이에 원본 그대로 나가지 않아요.
// - 여러 파일이 '한 번에 모두' 올라간다고 믿지 않아요: 파일마다 됐는지 따로 적고, 안 된 것만 다시 할 수 있어요.
// - ETag는 내용 지문(MD5)과 같다고 믿지 않아요: '그대로인지' 견줄 때만 쓰고, 내용 지문은 SHA-256으로 따로 적어요.
import { pool, extOfKey, TYPES, R2Error, blobHash, IMG_EXT } from './r2.js';

export const MANIFEST = 'pote-manifest.json';   // 대상 폴더에 같이 올리는 목록 파일 (원하면). 에셋 수를 셀 때는 빼요
export const BACKUP_ROOT = '_pote_backup/';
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
const swapExt = (key, ext) => (ext && extOfKey(key) && extOfKey(key) !== ext ? key.replace(/\.[a-z0-9]+$/i, '') + '.' + ext : key);
const CAN = /^(png|jpe?g|webp)$/;
// 계획 세우기.
//   objects  = 원본 폴더 아래 R2의 모든 파일 [{ key, etag, size, pic(확장자 없는 그림이면 그 형식) }]
//   edited   = Map(원본 key → { make(): Promise<Blob>, name, sig(처리본이 같은지 견줄 표시), ext(형식을 바꿨으면) }) 고친 그림
//   held     = Map(원본 key → 까닭) 올리면 안 되는 그림 (처리 실패·검수 대기·원본이 바뀜)
//   notes    = Map(원본 key → 알림) 그대로 복사하지만 알려 둘 것 (흰칠할 곳을 못 찾음 등)
//   existing = Map(대상 key → { etag }) 대상 폴더에 이미 있는 것, clash = 'over' 덮어쓰기 | 'skip' 건너뛰기
//   last     = Map(원본 key → { et, srcEt, sig }) 이 대상에 지난번 올린 기록 (바뀐 것만 올릴 때 봐요)
//   last     값은 그 그림의 배포 기록 모두 { 대상 key: { et, srcEt, sig } }
//   noExt    = 그림 파일의 확장자를 떼고 올리기 (DH/01.webp → DH2/01). 새 폴더로 올릴 때만. 파일 종류(Content-Type)는 그대로 붙어요
//   copyRest = 손대지 않은 것도 복사해서 폴더를 빠짐없이 만들기 (new일 때)
// 결과 rows = [{ key, to, how: 'put' | 'copy' | 'hold', clash, state: 'wait' | 'skip' | 'hold', etag, size, why, note }]
export function planDeploy({ mode = 'new', only = 'all', src, dst, objects, edited = new Map(), held = new Map(), notes = new Map(), existing = new Map(), last = new Map(), clash = 'skip', copyRest = true, backup = '', noExt = false }) {
  src = normPrefix(src); dst = mode === 'over' ? src : normPrefix(dst); backup = mode === 'over' ? normPrefix(backup) : '';
  if (mode !== 'over') { const bad = clashWithSource(src, dst); if (bad) throw new Error(bad); }
  else { if (!src) throw new Error('원본 폴더가 없어요.'); if (backup && (backup.startsWith(src) || src.startsWith(backup))) throw new Error('백업 폴더는 원본 폴더 밖에 있어야 해요.'); }
  const rows = [], taken = new Map(), strip = noExt && mode !== 'over';
  const relOf = o => { const rel = o.key.startsWith(src) ? o.key.slice(src.length) : null; if (rel === null || rel === MANIFEST || o.key.startsWith(BACKUP_ROOT)) return null; const e = edited.get(o.key), isHeld = held.has(o.key); return (mode === 'over' && !e && !isHeld) || (mode !== 'over' && !e && !isHeld && !copyRest) ? null : rel; };
  const toOf = (o, rel) => { const e = edited.get(o.key), isHeld = held.has(o.key); return dst + (strip && IMG_EXT.test(rel) ? rel.replace(/\.[a-z0-9]+$/i, '') : e && !isHeld ? swapExt(rel, e.ext) : rel); };
  // 이름이 그대로인 파일이 그 자리를 먼저 가져요: WebP로 바꾼 01.png가 원래 있던 01.webp를 밀어내지 않게
  const plain = new Set(); for (const o of objects) { const rel = relOf(o); if (rel !== null && !held.has(o.key) && toOf(o, rel) === dst + rel) plain.add(dst + rel); }
  for (const o of objects) {
    const rel = relOf(o); if (rel === null) continue;   // 덮어쓰기는 고친 그림만, '고친 그림만 올리기'면 손대지 않은 것은 빼요
    const e = edited.get(o.key), isHeld = held.has(o.key);
    const ext = (e && !isHeld && e.ext) || extOfKey(rel) || o.pic || '';
    const to = toOf(o, rel);
    const row = { key: o.key, to, etag: o.etag || '', size: o.size || 0, how: e ? 'put' : 'copy', clash: mode === 'over' ? true : existing.has(to), state: 'wait', why: '', note: notes.get(o.key) || '', tries: 0, img: IMG_EXT.test(rel) || !!o.pic };
    if (isHeld) { row.state = 'hold'; row.how = 'hold'; row.why = held.get(o.key); }
    else if (e) {
      row.make = e.make; row.name = e.name || ''; row.sig = e.sig || ''; if (e.mark) row.mark = e.mark;
      row.type = TYPES[ext] || '';
      if (!CAN.test(ext)) { row.state = 'hold'; row.how = 'hold'; row.why = '이 형식은 고친 그림을 같은 이름으로 만들 수 없어요 (PNG·JPG·WebP만)'; }
      else if (mode === 'over' && to !== o.key) { row.state = 'hold'; row.how = 'hold'; row.why = '덮어쓰기에서는 파일 형식을 바꿀 수 없어요 (이름이 달라져요)'; }
      else if (mode === 'over') row.backup = backup ? backup + o.key : '';
    }
    const yield_ = to !== dst + rel && plain.has(to), other = taken.get(to) || (yield_ ? to.slice(dst.length) : '');   // yield_ = 이름이 그대로인 파일에 자리를 내줘요
    if (row.state === 'wait' && other) { row.state = 'hold'; row.how = 'hold'; row.why = strip ? '확장자를 떼면 이름이 같아지는 파일이 있어요' : `형식을 바꾸면 이름이 같아지는 파일이 있어요 (${other})`; }
    if (!taken.has(to) && !yield_) taken.set(to, rel);
    if (row.state === 'wait' && only === 'changed' && existing.has(to)) {
      const was = (last.get(o.key) || {})[to], now = existing.get(to).etag;
      row.mine = !!(was && was.et && was.et === now);   // 대상 파일이 지난번에 내가 올린 그대로인지 (남이 바꾼 파일을 모르고 덮지 않게)
      const same = row.how === 'copy' ? (now && now === o.etag) || (was && was.et === now && was.srcEt === o.etag) : was && was.et && was.et === now && was.srcEt === o.etag && was.sig && was.sig === row.sig;
      if (same) { row.state = 'skip'; row.why = '지난번에 올린 그대로예요'; }
    } else if (row.state === 'wait' && mode !== 'over' && row.clash && clash === 'skip') { row.state = 'skip'; row.why = '대상에 이미 있어요'; }
    rows.push(row);
  }
  return rows;
}
export const planCount = rows => ({
  all: rows.length, put: rows.filter(r => r.how === 'put' && r.state !== 'skip').length, copy: rows.filter(r => r.how === 'copy' && r.state !== 'skip').length,
  skip: rows.filter(r => r.state === 'skip').length, overOther: rows.filter(r => r.clash && r.state === 'wait' && !r.mine).length, hold: rows.filter(r => r.state === 'hold').length, over: rows.filter(r => r.clash && r.state === 'wait').length,
  ok: rows.filter(r => r.state === 'ok').length, fail: rows.filter(r => r.state === 'fail').length, left: rows.filter(r => r.state === 'wait').length,
});
// 올리기. 기다리는 줄(wait)만 해요. 안 된 줄은 fail로 남고, retryFailed(rows) 뒤 다시 부르면 그것만 해요.
//   mode·src = 계획과 같은 값 (잘못된 계획이 원본에 쓰지 못하게 다시 한 번 지켜요), onStep(row) = 줄 하나가 바뀔 때마다, conc = 같이 보내는 수
export async function runDeploy(client, rows, { mode = 'new', src, signal, onStep, conc = 3, cache = '' } = {}) {
  src = normPrefix(src);
  const todo = rows.filter(r => r.state === 'wait');
  for (const r of todo) {   // 계획이 잘못됐을 때의 마지막 문
    if (mode !== 'over' && src && (r.to === r.key || r.to.startsWith(src))) throw new Error('원본 폴더에 쓰려는 계획이라 멈췄어요.');
    if (mode === 'over' && (r.to !== r.key || r.how !== 'put' || (r.backup && r.backup.startsWith(src)))) throw new Error('덮어쓰기 계획이 잘못돼서 멈췄어요.');
  }
  await pool(todo, conc, async r => {
    if (signal && signal.aborted) return;
    r.state = 'run'; r.tries++; if (onStep) onStep(r);
    try {
      if (r.how === 'copy') { const x = await client.copy(r.key, r.to, { ifMatch: r.etag, signal }); r.outEtag = x.etag; }
      else {
        const blob = await r.make(); if (!blob) throw new Error('처리본을 만들지 못했어요');
        let info = null; try { info = await client.head(r.key, signal); } catch (e) { if (e.kind === 'stop') throw e; }   // NAIP가 붙여 둔 정보(덧붙인 값·보관 시간)를 따라가요
        if (mode === 'over') {
          if (info && r.etag && info.etag && info.etag !== r.etag) throw new R2Error('changed', '');
          if (r.backup && !r.backed) { await client.copy(r.key, r.backup, { ifMatch: r.etag, signal }); r.backed = true; }   // 덮어쓰기 전에 원본을 백업 폴더로
        }
        const x = await client.put(r.to, blob, { type: r.type || TYPES[extOfKey(r.to)] || blob.type, meta: { ...(info ? info.meta : {}), ...(r.mark || {}) }, cache: cache || (info && info.cache) || '', ifNone: !r.clash, ifMatch: mode === 'over' ? r.etag : '', signal });
        r.outEtag = x.etag; r.outSize = blob.size; r.hash = await blobHash(blob);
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
// 올린 파일의 ETag를 못 읽었으면(브라우저가 가려요) 대상 목록에서 채워요
export function fillEtags(rows, listed) { const by = new Map(listed.map(o => [o.key, o.etag])); for (const r of rows) if (r.state === 'ok' && !r.outEtag && by.has(r.to)) r.outEtag = by.get(r.to); }
// 다 올린 뒤 맞춰 보기: 원본의 파일 수·이름이 대상과 맞는지 (형식을 바꾼 것은 바뀐 이름으로). 결과 { missing: [대상에 없는 것], extra: [원본에 없는데 대상에 있는 것], listed }
export async function verifyDeploy(client, { src, dst, rows = [], signal }) {
  src = normPrefix(src); dst = normPrefix(dst);
  const renamed = new Map(rows.filter(r => r.how !== 'hold').map(r => [r.key.slice(src.length), r.to.slice(dst.length)]));
  const [a, b] = [await client.listAll(src, { signal }), await client.listAll(dst, { signal })];
  const A = new Set(a.map(o => o.key.slice(src.length)).filter(k => k !== MANIFEST).map(k => renamed.get(k) || k)), B = new Set(b.map(o => o.key.slice(dst.length)).filter(k => k !== MANIFEST));
  return { src: A.size, dst: B.size, missing: [...A].filter(k => !B.has(k)), extra: [...B].filter(k => !A.has(k)), listed: b };
}
// 에셋 목록 파일 (매니페스트). 다른 프로그램(NAIP 등)도 읽을 수 있게 단순한 JSON이에요. 키·비밀 값은 넣지 않아요. 규격: v2/docs/r2-manifest.md
export function buildManifest({ bucket, src, dst, rows, listed, app = '', preset = '' }) {
  src = normPrefix(src); dst = normPrefix(dst);
  const by = new Map(rows.map(r => [r.to, r]));
  const items = listed.filter(o => o.key.slice(dst.length) !== MANIFEST).map(o => {
    const r = by.get(o.key), file = o.key.slice(dst.length), name = file.split('/').pop();
    return { path: file, file: name, code: name.replace(/\.[a-z0-9]+$/i, ''), size: o.size, etag: o.etag, ...(r && r.hash ? { sha256: r.hash } : {}), processed: !!(r && r.how === 'put'), ...(r ? { source: { key: r.key, etag: r.etag } } : {}) };
  }).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { schema: 'pote-r2-manifest', version: 1, generatedAt: new Date().toISOString(), generator: app, bucket, prefix: dst, source: { bucket, prefix: src }, ...(preset ? { preset } : {}), count: items.length, items };
}
// 백업 폴더 이름: _pote_backup/20261212-153000-123/
export const backupStamp = (d = new Date()) => { const p = n => String(n).padStart(2, '0'); return `${BACKUP_ROOT}${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${String(d.getMilliseconds()).padStart(3, '0')}/`; };   // 같은 초에 두 번 해도 서로 덮지 않게 밀리초까지
// 백업 되돌리기 계획: 백업 폴더의 파일을 제자리로 복사해요 (지금 파일을 덮어써요)
export const restoreRows = (stamp, objects) => objects.filter(o => o.key.startsWith(stamp)).map(o => ({ key: o.key, to: o.key.slice(stamp.length), etag: o.etag, size: o.size, how: 'copy', clash: true, state: 'wait', why: '', note: '', tries: 0 }));
export async function runRestore(client, rows, { signal, onStep, conc = 3 } = {}) {
  await pool(rows.filter(r => r.state === 'wait'), conc, async r => {
    if (signal && signal.aborted) return; r.state = 'run'; if (onStep) onStep(r);
    try { const x = await client.copy(r.key, r.to, { ifMatch: r.etag, signal }); r.outEtag = x.etag; r.state = 'ok'; r.at = Date.now(); }
    catch (e) { if (e.kind === 'stop') r.state = 'wait'; else { r.state = 'fail'; r.why = (e && e.message) || '되돌리지 못했어요'; } }
    if (onStep) onStep(r);
  }, signal);
  return planCount(rows);
}
