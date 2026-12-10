// Training Studio(학습 데이터 만들기)의 저장소: 그림 한 장 = 샘플 하나 (스키마 potato-ts/1).
// AI가 처음 낸 값(ai)과 사용자가 고친 정답(gt)을 따로 담아요. ai는 한 번 쓰면 다시 바뀌지 않아요(put이 막아요).
// 작업(pote)과 따로 'pote-train' 저장소에 둬서, 작업을 지워도 학습 데이터는 남아요. 그림과 정답은 이 컴퓨터에만 있어요.
import { NS } from './brand.js';
import * as rle from './rle.js';
import { N as KN, GROUP_IDS, idsOf, FLIP, GROUPS } from './kp133.js';

export const SCHEMA = 'potato-ts/1';
export const TAXONOMY = 'parts-v1';
const APP = typeof __VERSION__ === 'string' ? __VERSION__ : 'dev';

// 부위 분류 parts-v1 (한 사람의 보이는 곳을 빈틈·겹침 없이 나눠요). _l = 캐릭터의 왼쪽. 번호는 바꾸지 않아요(바꾸려면 parts-v2로)
export const PARTS = ['hair', 'head', 'neck', 'torso', 'upper_arm_l', 'lower_arm_l', 'hand_l', 'upper_arm_r', 'lower_arm_r', 'hand_r', 'thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r', 'loose_cloth', 'tail', 'wings', 'prop'];
export const PARTS_KO = ['머리카락', '머리(얼굴·귀)', '목', '몸통', '왼쪽 위팔', '왼쪽 아래팔', '왼손', '오른쪽 위팔', '오른쪽 아래팔', '오른손', '왼쪽 허벅지', '왼쪽 정강이', '왼발', '오른쪽 허벅지', '오른쪽 정강이', '오른발', '따로 흔들리는 옷', '꼬리', '날개', '든 물건·소품'];
// 검수 상태: 미검수(AI 값만) → 검수중(하나라도 고침) → 확정 | 제외(까닭 필수). 확정한 것을 고치면 검수중으로 내려가요
export const STATUS = ['unreviewed', 'in_review', 'confirmed', 'excluded'];
export const STATUS_KO = { unreviewed: '미검수', in_review: '검수중', confirmed: '확정', excluded: '제외' };
// 고를 수 있는 엔진(리깅) 오류: 학습 자료에는 안 들어가고 '엔진 고칠 목록'으로만 나가요
export const RIG_ERRORS = { 'rig.map': '관절 자리 옮기기(목·머리 끝·손끝·발끝)가 틀려요', 'rig.weight': '움직이면 다른 곳이 딸려 가거나 찢어져요', 'rig.order': '앞뒤 순서가 틀려요', 'rig.mouth': '입 자리가 틀려요' };
export const AUTO_ERRORS_KO = { 'det.person.miss': 'AI가 사람을 놓쳤어요', 'det.person.extra': 'AI가 사람이 아닌 것을 사람으로 봤어요', 'pose.lr_swap': 'AI가 좌우를 바꿔 봤어요', 'pose.point': 'AI 관절 자리가 많이 틀렸어요', 'seg.instance': '사람 경계가 많이 틀렸어요' };

// ---- 저장소 ----
const DB = NS + '-train';
let dbp = null;
function db() {
  if (dbp) return dbp;
  const p = dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { for (const s of ['samples', 'images', 'thumbs', 'meta']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    // 브라우저가 연결을 끊으면(저장 공간 오류, 다른 창의 판 올리기 등) 다음 저장 때 새로 열어요. 끊긴 연결을 계속 쓰면 그 뒤의 저장·그림 넣기가 모두 실패해요
    r.onsuccess = () => { const d = r.result, drop = () => { if (dbp === p) dbp = null; }; d.onclose = drop; d.onversionchange = () => { drop(); d.close(); }; res(d); };
    r.onerror = () => { dbp = null; rej(r.error); };
  });
  return dbp;
}
async function tx(stores, mode, f) {
  let d = await db(), t;
  // 연결이 끊겨 있으면 한 번 새로 열어서 다시 해요
  try { t = d.transaction(stores, mode); } catch (e) { if (!e || e.name !== 'InvalidStateError') throw e; if (dbp) { const p0 = dbp; if (await p0 === d && dbp === p0) dbp = null; } d = await db(); t = d.transaction(stores, mode); }
  return new Promise((res, rej) => {
    const os = Array.isArray(stores) ? stores.map(s => t.objectStore(s)) : t.objectStore(stores), rq = f(os);
    t.oncomplete = () => res(rq && rq.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('저장 공간이 모자라거나 저장이 중단됐어요.'));
  });
}
const sget = (s, k) => tx(s, 'readonly', o => o.get(k));
export const uid = () => 'ts_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---- 그림 ----
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const blobOf = (c, type, q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('그림을 만들지 못했어요'))), type, q));
// 캐릭터 움직이기가 AI에 보여 주는 작업 그림과 똑같이 만들어요: 긴 쪽 ≤ 2048, 흰 바탕 (같은 그림인지 미리 알아보는 데 써요)
export function workImage(src) {
  const sw = src.width, sh = src.height, k = Math.min(1, 2048 / Math.max(sw, sh)), W = Math.max(8, Math.round(sw * k)), H = Math.max(8, Math.round(sh * k));
  const c = mk(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, W, H);
  return c;
}
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
// 같은 그림 알아보기: sha256 = 화소(RGBA) 전체, dhash = 9×8 회색 차이 64비트, ahash = 8×8 평균 64비트 (16진 16자)
export async function hashes(c) {
  const g = c.getContext('2d', { willReadFrequently: true }), d = g.getImageData(0, 0, c.width, c.height).data;
  const sha256 = hex(await crypto.subtle.digest('SHA-256', d));
  const gray = (w, h) => { const t = mk(w, h), tg = t.getContext('2d', { willReadFrequently: true }); tg.imageSmoothingQuality = 'high'; tg.drawImage(c, 0, 0, w, h); const p = tg.getImageData(0, 0, w, h).data, o = []; for (let i = 0; i < w * h; i++) o.push(p[i * 4] * 0.299 + p[i * 4 + 1] * 0.587 + p[i * 4 + 2] * 0.114); return o; };
  const bits = b => { let s = ''; for (let i = 0; i < 64; i += 4) s += ((b[i] << 3) | (b[i + 1] << 2) | (b[i + 2] << 1) | b[i + 3]).toString(16); return s; };
  const d9 = gray(9, 8), db_ = []; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) db_.push(d9[y * 9 + x] > d9[y * 9 + x + 1] ? 1 : 0);
  const a8 = gray(8, 8), mean = a8.reduce((a, b) => a + b, 0) / 64;
  return { sha256, dhash: bits(db_), ahash: bits(a8.map(v => (v > mean ? 1 : 0))) };
}
export const hamming = (a, b) => { let n = 0; for (let i = 0; i < 16; i++) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { n += x & 1; x >>= 1; } } return n; };

// ---- AI 처음 값 → 샘플 ----
const r2 = v => Math.round(v * 100) / 100;
const alphaOf = c => { const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]; return a; };
const boxArr = b => [r2(b.x), r2(b.y), r2(b.w), r2(b.h), b.s == null ? null : r2(b.s)];
// trace(캐릭터 움직이기 준비가 적어 둔 것) → { ai, persons }. 사람 차례: 이름(왼쪽부터 캐릭터 1, 2…) 차례로 p1, p2…, order 0 = 맨 앞
export function fromTrace(t) {
  const { W, H } = t, enc = a => rle.encode(rle.bin(a), W, H);
  const ai = { fg: enc(t.A0raw), fgPolished: enc(t.A0), personBoxes: t.boxesRaw.map(boxArr), keptBoxes: t.kept.map(boxArr), bodyOnlyCut: t.bodyOnly == null ? null : r2(t.bodyOnly), trim: t.trim || 0, autoTwo: [] };
  const ppl = [...t.people].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko', { numeric: true })), front = [...t.people].sort((a, b) => b.cz - a.cz);
  const persons = ppl.map((p, i) => ({
    pid: 'p' + (i + 1), name: p.name || '캐릭터 ' + (i + 1), order: front.indexOf(p),
    ai: {
      box: [r2(p.box.x), r2(p.box.y), r2(p.box.w), r2(p.box.h)], mask: enc(p.A), fillBehind: p.fillM ? enc(p.fillM) : null,
      kp: p.K ? p.K.map(q => [r2(q[0]), r2(q[1]), Math.round(q[2] * 1000) / 1000]) : null,
      eyes: (p.eyes || []).map(e => [r2(e.x), r2(e.y), r2(e.w), r2(e.h), e.s == null ? null : r2(e.s)]),
      parts: t.autoParts.filter(q => q.cid === p.cid).map(q => ({ name: q.name, rle: rle.encode(rle.bin(alphaOf(q.tex), 128), W, H), from: 'autoParts' })),
    },
    gt: null,
  }));
  return { ai, persons };
}
const deepFreeze = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// 정답(gt)이 아직 없으면 AI 값을 옮겨 만들어요: 점은 '안 봄'(src 0), 점수 0.3 이상이면 보임(2) 아니면 정답 없음(0), 짐작 아님, 모든 묶음 '아직'
export function ensureGt(p, W, H) {
  if (p.gt) return p.gt;
  const a = p.ai || {}, kp = { x: new Array(KN).fill(0), y: new Array(KN).fill(0), v: new Array(KN).fill(0), est: new Array(KN).fill(0), src: new Array(KN).fill(0) };
  if (a.kp) a.kp.forEach((q, i) => { kp.x[i] = q[0]; kp.y[i] = q[1]; kp.v[i] = q[2] >= 0.3 && q[0] >= 0 && q[1] >= 0 && q[0] < W && q[1] < H ? 2 : 0; });
  // 눈: 왼쪽 눈(점 1)·오른쪽 눈(점 2)에 가까운 쪽으로 좌우를 정해요. 점이 없으면 그림 오른쪽에 있는 눈이 캐릭터의 왼쪽 눈
  const eyes = (a.eyes || []).map(e => { const cx = e[0] + e[2] / 2, cy = e[1] + e[3] / 2; let side;
    if (a.kp && a.kp[1][2] >= 0.3 && a.kp[2][2] >= 0.3) side = Math.hypot(a.kp[1][0] - cx, a.kp[1][1] - cy) <= Math.hypot(a.kp[2][0] - cx, a.kp[2][1] - cy) ? 'l' : 'r';
    else side = (a.eyes.length < 2 || cx >= Math.max(...a.eyes.map(q => q[0] + q[2] / 2))) ? 'l' : 'r';
    return { side, box: e.slice(0, 4), v: 2 }; });
  p.gt = { mask: { visible: a.mask || rle.encode(new Uint8Array(W * H), W, H), amodal: null, amodalSure: false }, parts: {}, partOrder: [], kp, kpGroups: Object.fromEntries(GROUP_IDS.map(g => [g, 'todo'])), eyes, eyeCheck: 'todo' };   // eyeCheck: 눈 상자를 다 봤는지 (todo 아직 / checked 다 봤어요 / na 안 보여요)
  return p.gt;
}

// ---- 검사·이주 ----
export function migrate(s) {
  if (!s || typeof s !== 'object') throw new Error('샘플이 아니에요');
  if (!s.schema) s.schema = SCHEMA;
  if (s.schema !== SCHEMA) throw new Error(`모르는 샘플 형식이에요 (${s.schema})`);
  s.errors = s.errors || []; s.depth = s.depth || { personOrder: s.persons.filter(p => !p.removed).sort((a, b) => a.order - b.order).map(p => p.pid) };
  s.review = Object.assign({ status: 'unreviewed', at: null, note: '', excludeWhy: null, checks: {} }, s.review);
  s.split = Object.assign({ set: null, locked: false, by: 'hash' }, s.split);
  s.dup = Object.assign({ group: s.id, exact: [], near: [], notDup: [] }, s.dup);
  for (const p of s.persons) if (p.gt && !p.gt.eyeCheck) p.gt.eyeCheck = 'todo';   // 3단계 전 샘플: 눈 상자는 아직 안 본 것으로
  return s;
}
export function validate(s) {
  const bad = m => { throw new Error('샘플이 올바르지 않아요: ' + m); };
  if (s.schema !== SCHEMA) bad('형식');
  if (!/^ts_/.test(s.id || '')) bad('id');
  if (!STATUS.includes(s.review && s.review.status)) bad('검수 상태');
  if (s.review.status === 'excluded' && !String(s.review.excludeWhy || '').trim()) bad('제외한 까닭이 없어요');
  const { w, h } = s.image || {}; if (!(w > 0 && h > 0)) bad('그림 크기');
  const okR = r => r == null || (Array.isArray(r.size) && r.size[0] === h && r.size[1] === w && typeof r.counts === 'string');
  if (!Array.isArray(s.persons)) bad('사람 목록');
  const pids = new Set();
  for (const p of s.persons) {
    if (!p.pid || pids.has(p.pid)) bad('사람 id'); pids.add(p.pid);
    if (p.ai && (!okR(p.ai.mask) || !okR(p.ai.fillBehind) || (p.ai.kp && p.ai.kp.length !== KN))) bad('AI 값');
    const g = p.gt; if (!g) continue;
    if (!okR(g.mask.visible) || !okR(g.mask.amodal)) bad('사람 마스크');
    for (const k of ['x', 'y', 'v', 'est', 'src']) if (!Array.isArray(g.kp[k]) || g.kp[k].length !== KN) bad('관절 점');
    if (g.kp.v.some(v => v !== 0 && v !== 1 && v !== 2)) bad('가시성');
    for (const [name, q] of Object.entries(g.parts)) { if (!PARTS.includes(name)) bad('부위 이름 ' + name); if (!okR(q.visible) || !okR(q.amodal)) bad('부위 마스크'); }
    for (const gid of GROUP_IDS) if (!['todo', 'checked', 'na'].includes(g.kpGroups[gid])) bad('점 묶음 상태');
    if (g.eyeCheck != null && !['todo', 'checked', 'na'].includes(g.eyeCheck)) bad('눈 확인 상태');
    if (!Array.isArray(g.eyes || [])) bad('눈 상자');
  }
  return true;
}

// ---- 자동으로 붙는 오류 표시 (AI 값과 정답의 차이) ----
export function autoErrors(s) {
  const out = [], live = s.persons.filter(p => !p.removed), kept = (s.ai && s.ai.keptBoxes ? s.ai.keptBoxes.length : 0) || s.persons.filter(p => p.ai).length;
  if (s.review.checks && s.review.checks.count) {   // '사람 수가 맞아요'를 확인한 뒤에만 사람 수를 견줘요
    if (live.length > kept) out.push({ code: 'det.person.miss', stage: 'det', pid: null, auto: true });
    if (live.length < kept) out.push({ code: 'det.person.extra', stage: 'det', pid: null, auto: true });
  }
  for (const p of live) {
    if (!p.ai || !p.ai.kp || !p.gt) continue;
    const a = p.ai.kp, g = p.gt.kp, ids = GROUP_IDS.filter(gid => p.gt.kpGroups[gid] === 'checked').flatMap(idsOf).filter(i => g.v[i] > 0 && !g.est[i] && FLIP[i] !== i);
    if (ids.length >= 4) {
      let sw = 0, far = 0; const dg = Math.hypot(p.ai.box[2], p.ai.box[3]) || 1;
      for (const i of ids) { const d0 = Math.hypot(a[i][0] - g.x[i], a[i][1] - g.y[i]), d1 = Math.hypot(a[FLIP[i]][0] - g.x[i], a[FLIP[i]][1] - g.y[i]); if (d1 + dg * 0.02 < d0) sw++; if (d0 > dg * 0.1) far++; }
      if (sw / ids.length >= 0.5) out.push({ code: 'pose.lr_swap', stage: 'pose', pid: p.pid, auto: true });
      else if (far / ids.length >= 0.3) out.push({ code: 'pose.point', stage: 'pose', pid: p.pid, auto: true });
    }
  }
  return [...out, ...(s.errors || []).filter(e => !e.auto)];
}

// ---- 읽고 쓰기 ----
let asked = false;
// 새 샘플: AI 처음 값(trace)과 그림을 저장해요. 같은 그림이 이미 있으면 { code: 'dup', id }인 오류를 던져요 → id
export async function create(trace, origin = {}, models = {}, pipeline = {}) {
  const c = trace.c, hs = await hashes(c), old = await sget('meta', 'sha:' + hs.sha256);
  if (old && await sget('samples', old)) throw Object.assign(new Error('같은 그림의 샘플이 이미 있어요'), { code: 'dup', id: old });
  const id = uid(), now = Date.now(), { ai, persons } = fromTrace(trace);
  const s = { schema: SCHEMA, id, created: now, updated: now, revision: 1,
    review: { status: 'unreviewed', at: null, note: '', excludeWhy: null, checks: {} }, split: { set: null, locked: false, by: 'hash' }, dup: { group: id, exact: [], near: [], notDup: [] },
    image: { key: id, w: c.width, h: c.height, scale: Math.round(trace.scale * 1e6) / 1e6, ...hs, origin }, models, pipeline: { app: APP, ...pipeline }, ai, persons,
    depth: { personOrder: [...persons].sort((a, b) => a.order - b.order).map(p => p.pid) }, errors: [] };
  validate(s);
  // 그림은 PNG로 다시 구워요: 무손실이고, 원래 파일의 글자 칸(NAI 프롬프트)은 따라오지 않아요. 흰 바탕에 얹은 그림이라 투명도에 숨은 정보도 없어요
  const png = await blobOf(c, 'image/png'), k = Math.min(1, 256 / Math.max(c.width, c.height)), t = mk(c.width * k, c.height * k), tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high'; tg.drawImage(c, 0, 0, t.width, t.height);
  const thumb = await blobOf(t, 'image/webp', 0.85);
  await tx(['samples', 'images', 'thumbs', 'meta'], 'readwrite', ([S, I, T, M]) => { S.put(s, id); I.put(png, id); T.put(thumb, id); M.put(id, 'sha:' + hs.sha256); });
  await dupAdd(s);
  if (!asked) { asked = true; try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) { /* 브라우저가 거절해도 그대로 써요 */ } }
  return id;
}
export const findBySha = async sha => { const id = await sget('meta', 'sha:' + sha); return id && (await sget('samples', id)) ? id : null; };
export async function get(id) {
  const s = await sget('samples', id); if (!s) return null;
  migrate(s); deepFreeze(s.ai); for (const p of s.persons) deepFreeze(p.ai);   // AI 처음 값은 읽기만
  return s;
}
// 저장: AI 처음 값이 바뀌었으면 막아요 (사람을 지울 때도 AI 값은 남겨요: removed 표시)
export async function put(s) {
  migrate(s); validate(s);
  const old = await sget('samples', s.id);
  if (old) {
    if (!same(old.ai, s.ai)) throw Object.assign(new Error('AI 처음 값은 바꿀 수 없어요'), { code: 'ai' });
    for (const o of old.persons) { if (!o.ai) continue; const n = s.persons.find(p => p.pid === o.pid); if (!n || !same(o.ai, n.ai)) throw Object.assign(new Error('AI 처음 값은 바꿀 수 없어요'), { code: 'ai' }); }
    if (old.created !== s.created || !same(old.image, s.image)) throw Object.assign(new Error('그림 정보는 바꿀 수 없어요'), { code: 'ai' });
    s.dup = Object.assign({ group: s.id, exact: [], near: [], notDup: [] }, old.dup);   // 비슷한 그림 묶음은 저장소가 따로 맞춰요 (열어 둔 창의 옛 값으로 덮지 않게)
  }
  for (const p of s.persons) if (!old || !old.persons.some(o => o.pid === p.pid)) { if (p.ai) throw Object.assign(new Error('새로 더한 사람에는 AI 값이 없어야 해요'), { code: 'ai' }); }
  s.errors = autoErrors(s); s.updated = Date.now();
  await tx('samples', 'readwrite', o => o.put(JSON.parse(JSON.stringify(s)), s.id));
  return s;
}
// 고쳤다는 표시: 미검수 → 검수중, 확정 → 검수중(판 +1). 제외한 것은 그대로
export function touch(s) {
  const st = s.review.status;
  if (st === 'confirmed') { s.review = { ...s.review, status: 'in_review', at: Date.now() }; s.revision = (s.revision || 1) + 1; }
  else if (st === 'unreviewed') s.review = { ...s.review, status: 'in_review', at: Date.now() };
  return s;
}
// 학습·검증·시험 나누기: 같은 묶음(비슷한 그림)은 같은 곳으로. 확정하는 순간 정해서 잠가요 (자료가 늘어도 시험 묶음이 안 흔들려요)
export const fnv1a = str => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; };
export const splitOf = group => { const v = fnv1a('ts-split-v1:' + group) % 100; return v < 70 ? 'train' : v < 85 ? 'val' : 'test'; };
// 상태 바꾸기 (sample 또는 id). 제외는 까닭이 꼭 있어야 해요. 미검수로는 손으로 되돌리지 않아요
export async function setStatus(x, status, why) {
  const s = typeof x === 'string' ? await get(x) : x; if (!s) throw new Error('샘플이 없어요');
  if (!STATUS.includes(status) || status === 'unreviewed') throw new Error('바꿀 수 없는 상태예요');
  if (status === 'excluded' && !String(why || '').trim()) throw Object.assign(new Error('제외하는 까닭을 적어 주세요'), { code: 'why' });
  const now = Date.now();
  if (status === 'confirmed') {
    for (const p of s.persons) if (!p.removed) ensureGt(p, s.image.w, s.image.h);
    if (!s.split.locked) s.split = await groupSplit(s);
  }
  s.review = { ...s.review, status, at: now, excludeWhy: status === 'excluded' ? String(why).trim() : null };
  return put(s);
}
export async function list({ status, split } = {}) {
  const all = await tx('samples', 'readonly', o => o.getAll());
  return all.map(migrate).filter(s => (!status || (Array.isArray(status) ? status.includes(s.review.status) : s.review.status === status)) && (!split || s.split.set === split)).sort((a, b) => a.created - b.created);
}
export const imgBlob = id => sget('images', id);
export async function img(id) { const b = await imgBlob(id); if (!b) throw new Error('샘플 그림이 없어요'); return createImageBitmap(b); }
export const thumb = id => sget('thumbs', id);
export async function remove(id) {
  const s = await sget('samples', id);
  await tx(['samples', 'images', 'thumbs', 'meta'], 'readwrite', ([S, I, T, M]) => { S.delete(id); I.delete(id); T.delete(id); if (s) M.delete('sha:' + s.image.sha256); });
  const ix = await dupIndex(); if (ix[id]) { delete ix[id]; for (const e of Object.values(ix)) e.nd = (e.nd || []).filter(x => x !== id); await syncDups(ix); }
}
export async function count() { return tx('samples', 'readonly', o => o.count()); }
// 저장 공간: 브라우저가 알려 주는 쓴 양·남은 양
export async function estimate() { try { const e = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : {}; return { usage: e.usage || 0, quota: e.quota || 0, n: await count() }; } catch (_) { return { usage: 0, quota: 0, n: await count() }; } }
export const metaGet = k => sget('meta', k);
export const metaPut = (k, v) => tx('meta', 'readwrite', o => o.put(v, k));

// 점 묶음 정보 (화면에서 씀)
export const groupSize = g => GROUPS[g][1] - GROUPS[g][0] + 1;

// ---- 비슷한 그림 (중복) ----
// dHash 해밍 거리 ≤ NEAR(6)이면 '비슷한 그림 후보', ≤ ALMOST(2)이면 '거의 같음'. 이어진 것끼리 한 묶음(union-find)이고 묶음 이름 = 가장 먼저 만든 샘플 id.
// 같은 묶음은 늘 같은 나누기(학습·검증·시험)로 가요(시험 자료가 학습 자료로 새지 않게). '다른 그림이에요'(notDup)로 고른 둘은 잇지 않아요.
// 묶음 계산은 가벼운 색인(meta 'dupidx' = { id: { d: dhash, c: 만든 때, nd: 다른 그림 목록, g: 묶음, n: 가까운 것 } })으로 해서 샘플 전체를 읽지 않아요
export const NEAR = 6, ALMOST = 2;
async function dupIndex() {
  let ix = await sget('meta', 'dupidx');
  if (!ix) { ix = {}; for (const s of await list()) ix[s.id] = { d: s.image.dhash, c: s.created, nd: (s.dup && s.dup.notDup) || [], g: s.dup && s.dup.group, n: (s.dup && s.dup.near) || [] }; }
  return ix;
}
// 색인 → { id: { group, near: [id…] } }
export function dupGroups(ix) {
  const ids = Object.keys(ix).sort((a, b) => ix[a].c - ix[b].c || (a < b ? -1 : 1)), par = Object.fromEntries(ids.map(i => [i, i])), near = Object.fromEntries(ids.map(i => [i, []]));
  const find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = ids[i], b = ids[j]; if (!ix[a].d || !ix[b].d || (ix[a].nd || []).includes(b) || (ix[b].nd || []).includes(a)) continue;
    if (hamming(ix[a].d, ix[b].d) <= NEAR) { near[a].push(b); near[b].push(a); const ra = find(a), rb = find(b); if (ra !== rb) { if (ids.indexOf(ra) < ids.indexOf(rb)) par[rb] = ra; else par[ra] = rb; } }
  }
  return Object.fromEntries(ids.map(i => [i, { group: find(i), near: near[i].sort() }]));
}
// 묶음을 다시 계산해서 바뀐 샘플의 dup만 고쳐 써요 (고친 때·판은 그대로: 내용이 바뀐 게 아니에요)
async function syncDups(ix) {
  const G = dupGroups(ix), changed = Object.keys(G).filter(id => ix[id].g !== G[id].group || !same(ix[id].n, G[id].near));
  for (const id of changed) { ix[id].g = G[id].group; ix[id].n = G[id].near; }
  const recs = (await Promise.all(changed.map(id => sget('samples', id)))).filter(Boolean);
  await tx(['samples', 'meta'], 'readwrite', ([S, M]) => { for (const r of recs) { r.dup = { ...(r.dup || {}), exact: (r.dup && r.dup.exact) || [], group: G[r.id].group, near: G[r.id].near, notDup: ix[r.id].nd || [] }; S.put(r, r.id); } M.put(ix, 'dupidx'); });
  return G;
}
async function dupAdd(s) { const ix = await dupIndex(); ix[s.id] = { d: s.image.dhash, c: s.created, nd: [], g: s.id, n: [] }; await syncDups(ix); }
// 묶음 다시 맞추기 (목록 화면을 열 때·내보내기 전에). 결과: { id: { group, near } }
export async function refreshDups() { return syncDups(await dupIndex()); }
// '다른 그림이에요': 두 샘플을 비슷한 그림으로 잇지 않아요 (확정해서 잠긴 나누기는 그대로예요)
export async function markNotDup(a, b) {
  const ix = await dupIndex(); if (!ix[a] || !ix[b]) return;
  ix[a].nd = [...new Set([...(ix[a].nd || []), b])]; ix[b].nd = [...new Set([...(ix[b].nd || []), a])];
  ix[a].g = ix[b].g = null;   // 다시 써지게
  return syncDups(ix);
}
// 확정할 때 나누기: 같은 묶음에 이미 잠긴 샘플이 있으면 그 나누기를 따라요 (by: 'group'), 없으면 묶음 이름의 해시로 (by: 'hash')
async function groupSplit(s) {
  const ix = await dupIndex(), G = dupGroups(ix), group = (G[s.id] && G[s.id].group) || (s.dup && s.dup.group) || s.id;
  const mates = Object.keys(G).filter(id => id !== s.id && G[id].group === group), locked = [];
  for (const id of mates) { const o = await sget('samples', id); if (o && o.split && o.split.locked && o.split.set && o.review && o.review.status !== 'excluded') locked.push(o); }
  locked.sort((a, b) => (a.review.at || 0) - (b.review.at || 0));
  return locked.length ? { set: locked[0].split.set, locked: true, by: 'group' } : { set: splitOf(group), locked: true, by: 'hash' };
}
// 나누기를 손으로 바꾸기 (by: 'user'). 같은 묶음의 다른 샘플과 달라지면 내보낼 때 경고하고 나중에 확정한 쪽을 빼요
export async function setSplit(id, set) {
  if (!['train', 'val', 'test'].includes(set)) throw new Error('나누기는 train·val·test 중 하나예요');
  const s = await get(id); if (!s) throw new Error('샘플이 없어요');
  s.split = { set, locked: true, by: 'user' }; return put(s);
}
