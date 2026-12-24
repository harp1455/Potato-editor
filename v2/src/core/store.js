// 작업 하나 = 보관함(그림·영상·소리) + 그림판들 + 영상 시퀀스들 + 캐릭터들.
// 8.x처럼 '컷 작업 / 이미지 작업 / 영상 작업'으로 미리 가르지 않아요.
// 되돌리기도 여기 하나뿐이라, 어느 작업실에서 고쳤든 같은 기록에 쌓여요.

import { NS } from './brand.js';
import { stealthIn } from './files.js';
import { settings } from './settings.js';

const DB = NS;
let dbp = null;
function db() {
  if (dbp) return dbp;
  const p = dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('projects'); r.result.createObjectStore('blobs'); };
    // 브라우저가 연결을 끊으면(저장 공간 오류, 다른 창의 판 올리기 등) 다음 저장 때 새로 열어요. 끊긴 연결을 계속 쓰면 그 뒤의 저장·그림 넣기가 모두 실패해요
    r.onsuccess = () => { const d = r.result, drop = () => { if (dbp === p) dbp = null; }; d.onclose = drop; d.onversionchange = () => { drop(); d.close(); }; res(d); };
    r.onerror = () => { dbp = null; rej(r.error); };   // 다음에 다시 열어 볼 수 있게
  });
  return dbp;
}
async function tx(store, mode, f) {
  let d = await db(), t;
  // 연결이 끊겨 있으면 한 번 새로 열어서 다시 해요
  try { t = d.transaction(store, mode); } catch (e) { if (!e || e.name !== 'InvalidStateError') throw e; if (dbp) { const p0 = dbp; if (await p0 === d && dbp === p0) dbp = null; } d = await db(); t = d.transaction(store, mode); }
  return new Promise((res, rej) => {
    const rq = f(t.objectStore(store));
    t.oncomplete = () => res(rq && rq.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('저장 공간이 모자라거나 저장이 중단됐어요.'));   // 공간이 모자라면 오류 없이 중단만 돼요
  });
}
export const idbCut = async () => (await db()).close();   // 시험용: 브라우저가 연결을 끊은 것처럼
export const idb = {
  get: (s, k) => tx(s, 'readonly', o => o.get(k)),
  put: (s, k, v) => tx(s, 'readwrite', o => o.put(v, k)),
  del: (s, k) => tx(s, 'readwrite', o => o.delete(k)),
  keys: s => tx(s, 'readonly', o => o.getAllKeys()),
  all: s => tx(s, 'readonly', o => o.getAll()),
};

export const uid = (p = 'x') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
// 작업을 통째로 복사해요 (되돌리기 기록·저장). 그림마다 적어 둔 찾기용 프롬프트(m.prompt)는 글을 새로 만들지 않고 같은 것을 같이 써요
// (그림이 수천 장이고 기록이 200칸이어도 메모리를 덜 먹고 기록도 빨라요). 칸의 차례는 그대로예요
const clone = o => {
  if (!o || !Array.isArray(o.media) || !o.media.some(m => m && m.prompt)) return JSON.parse(JSON.stringify(o));
  const c = JSON.parse(JSON.stringify({ ...o, media: o.media.map(m => (m && m.prompt ? { ...m, prompt: 1 } : m)) }));
  o.media.forEach((m, i) => { if (m && m.prompt) c.media[i].prompt = m.prompt; });
  return c;
};

function blank(name) {
  return { v: 2, id: uid('p'), name: name || '새 작업', at: Date.now(), media: [], canvases: [], sequences: [], characters: [], folders: [], activeCanvas: null, sel: null, metaV: 2 };   // metaV 2 = 그림마다 투명도에 숨은 NAI 정보까지 살펴봤어요
}

export const state = {
  project: blank(),
  bitmaps: new Map(),   // 보관함 그림을 화면에 그릴 수 있게 풀어 둔 것 (mediaId → ImageBitmap)
  thumbs: new Map(),    // mediaId → 작은 미리보기 주소
  saved: true,
};

// ---- 알림 ----
const subs = new Set();
export const onChange = f => { subs.add(f); return () => subs.delete(f); };
let queued = false;
export function emit() {
  if (queued) return; queued = true;
  queueMicrotask(() => { queued = false; subs.forEach(f => f()); });
}

// 마우스 좌표처럼 자주 바뀌는 값은 상태 줄만 다시 그려요
const ticks = new Set();
export const onTick = f => { ticks.add(f); };
export const tick = () => ticks.forEach(f => f());

// ---- 되돌리기 ----
const hist = { items: [], at: -1 };
const MAX = 200;
export const history = hist;

// 기록마다 바뀐 그림판 id(cv)를 남겨요. 이미지 작업실의 Ctrl+Z가 지금 그림판에 생긴 변경만 되돌리게 (8.x처럼)
// mark = { cu: 그림판 id } 그 그림판만 되돌린 기록, { cr: id } 그 그림판만 다시 한 기록
let seq = 0;
export const stamp = () => ++seq;   // 고른 곳 바꾸기와 기록 가운데 무엇이 나중인지 견줄 때 써요
const cvStr = it => it.cs || (it.cs = Object.fromEntries(it.snap.canvases.map(c => [c.id, JSON.stringify(c)])));
// 보관함 목록이 앞 기록과 같으면 그 목록을 같이 써요 (그림이 수천 장이어도 되돌리기 한 칸마다 목록을 통째로 복사하지 않게). 기록 속 목록은 고치지 않고 바꿔 끼우기만 해요
const mediaText = ms => JSON.stringify((ms || []).map(m => (m && m.prompt ? { ...m, prompt: m.prompt.length } : m)));
// 그림판은 하나씩 글로 바꿔 보고, 앞 기록과 같은 그림판은 앞 기록의 것을 그대로 같이 써요 (기록 속 그림판은 고치지 않아요).
// 그림판이 천 개여도 붓질 한 번에 바뀐 그림판 하나만 새로 복사해요 (예전에는 기록할 때마다 작업 전체를 통째로 복사해서 그림판이 많을수록 손이 밀렸어요)
function snapOf(p, prev) {
  const ms = mediaText(p.media), pc = prev ? cvStr(prev) : null, po = prev ? new Map(prev.snap.canvases.map(c => [c.id, c])) : null, cs = {};
  const canvases = (p.canvases || []).map(c => { const t = JSON.stringify(c), same = pc && pc[c.id] === t && po.get(c.id); cs[c.id] = same ? pc[c.id] : t; return same || JSON.parse(t); });
  const snap = JSON.parse(JSON.stringify({ ...p, media: [], canvases: [] })); snap.canvases = canvases;
  snap.media = prev && prev.ms === ms && Array.isArray(prev.snap.media) ? prev.snap.media : clone({ media: p.media || [] }).media;
  return [snap, ms, cs];
}
export function commit(label, mark) {
  const prev = hist.items[hist.at];
  hist.items.length = hist.at + 1;
  const [snap, ms, cs] = snapOf(state.project, prev), it = { label, snap, ms, cs, t: Date.now(), s: stamp(), ...(mark || {}) }, now = cs, old = prev ? cvStr(prev) : {};
  it.cv = [...new Set([...Object.keys(now), ...Object.keys(old)])].filter(id => now[id] !== old[id] || id === it.cu || id === it.cr);
  hist.items.push(it);
  if (hist.items.length > MAX) hist.items.shift();
  hist.at = hist.items.length - 1;
  state.saved = false; scheduleSave(); emit();
}
// 그림 파일에 대한 사실(NAI 정보가 들었는지, 파일 크기)을 고쳐요: 지금 작업과 되돌리기 기록 모두. 편집이 아니라서 기록을 새로 쌓지 않고,
// 되돌려도 다시 틀려지지 않아요 (그림을 넣은 뒤에 알게 된 'NAI 정보 있음'이 되돌리기·다시 열기에 사라지지 않게). id가 없으면 작업 자체(p)를 고쳐요
// id 대신 Map(그림 id → 고칠 것)을 주면 여러 장을 한 번에 고쳐요 (수천 장이어도 기록을 한 번만 훑어요). 값이 undefined인 칸은 지워요
const put = (o, x) => { for (const k in x) { if (x[k] === undefined) delete o[k]; else o[k] = x[k]; } };
export function patchMedia(id, patch) {
  const many = id instanceof Map ? id : null; if (many && !many.size) return;
  for (const p of [state.project, ...hist.items.map(x => x.snap)]) {
    if (many) { for (const m of p.media || []) { const x = many.get(m.id); if (x) put(m, x); } }
    else if (!id) put(p, patch); else for (const m of p.media || []) if (m.id === id) put(m, patch);
  }
  if (id) for (const x of hist.items) delete x.ms;   // 기록 속 목록이 바뀌었으니 다음 기록은 새로 복사해요
  state.saved = false; scheduleSave(); emit();
}
// 그림에서 NAI 정보를 지우면 찾기용 프롬프트도 지워요: 그 그림 파일을 함께 쓰는 다른 작업(복제한 작업)과 맡겨 둔 되돌리기 기록에서도 (지금 작업은 patchMedia로)
// fixed = 파일을 바꾼 그림 id → { size }: 같은 파일을 쓰는 다른 작업에서도 'NAI 정보 있음' 표시를 끄고 크기를 맞춰요
export async function forgetPrompts(ids, fixed = new Map()) {
  const set = new Set(ids), drop = p => {
    let n = 0;
    for (const m of (p && p.media) || []) {
      if (set.has(m.id) && m.prompt != null) { delete m.prompt; n++; }
      const x = fixed.get(m.id); if (x && (m.meta || (x.size && m.size !== x.size))) { m.meta = false; if (x.size) m.size = x.size; n++; }
    }
    return n;
  };
  if (!set.size) return;
  for (const s of stash.values()) for (const x of s.hist.items) drop(x.snap);
  for (const p of await idb.all('projects')) if (p.id !== state.project.id && drop(p)) { await idb.put('projects', p.id, p); const s = stash.get(p.id); if (s) s.sig = sig(p); announce(p.id); }
}
// 오래 걸리는 일(AI 작업, 내보내기)이 도는 동안에는 되돌리기를 쉬어요.
// 되돌리면 작업 전체가 새것으로 바뀌어서, 끝난 결과가 사라진 레이어에 들어가 버리거든요.
// label = 하는 일 이름(되돌리기를 쉬는 까닭으로 보여 줘요). 잊고 풀지 않아도 15분 뒤에 저절로 풀리는데, alive()가 참이면(아주 긴 AI 일이 아직 나아가는 중) 15분을 더 기다려요
const holds = new Set(); let onHeld = () => {};
export const setHeldHandler = f => { onHeld = f; };
// label = 하는 일 이름, 또는 { title(무슨 일), stop(멈추는 함수), keep(true면 작업을 바꿔도 되는 일: 끝난 결과를 시작한 작업에 넣어요) }
export function hold(label = '', alive = null) {
  const k = { pid: state.project.id, ...(label && typeof label === 'object' ? label : { title: label }) }; if (alive) k.alive = alive;
  holds.add(k); queueMicrotask(tick);   // 상태 줄도 바로 새로
  let t = 0; const arm = () => { t = setTimeout(() => { if (k.alive && k.alive()) arm(); else if (holds.delete(k)) { tick(); emit(); } }, 15 * 60000); }; arm();
  return () => { clearTimeout(t); if (holds.delete(k)) queueMicrotask(tick); emit(); };
}
// 되돌리기를 쉬게 하는 일: 작업을 바꿔도 되는 일(keep)은 그 일을 시작한 작업이 열려 있을 때만
const stays = () => [...holds].filter(k => !k.keep || k.pid === state.project.id);
export const held = () => [...holds].some(k => !k.keep);   // 다른 작업으로 바꾸면 안 되는 일이 도는 중인지 (바꾸기 전에 물어요)
export const heldWhat = () => stays().map(k => k.title || '');   // 되돌리기를 쉬게 하는 일들의 이름 (이름 없이 잡은 것은 '')
export const holdList = () => [...holds];   // 도는 일들 { pid, title, stop, keep }
const keepsFor = pid => [...holds].some(k => k.keep && k.pid === pid);   // 이 작업으로 결과가 돌아올 일이 있는지
export function jump(i) {
  if (i < 0 || i >= hist.items.length || i === hist.at) return;
  if (stays().length) { onHeld(); return; }
  hist.at = i; state.project = clone(hist.items[i].snap);
  state.saved = false; scheduleSave(); emit();
}
// 작업실이 되돌리기를 따로 다룰 수 있게: f(dir)가 true를 돌려주면 그 작업실이 처리한 거예요 (이미지 작업실: 지금 그림판 것만)
let roomUndo = null;
export const setRoomUndo = o => { roomUndo = o; };
export const heldSay = () => { if (!stays().length) return false; onHeld(); return true; };   // held()와 같고, 도는 중이면 '끝난 뒤에…' 알림도 띄워요 (작업실 되돌리기용)
// 손을 뗀 뒤 조금 있다가 기록되는 일(붓질·글자 굽기·합치기 등): 그사이 누른 되돌리기·다시 하기는 그 일이 기록된 다음에 차례로 해요
// (먼저 되돌리면 앞의 일까지 되돌려지고, 방금 한 일은 사라졌거든요). p는 꼭 끝나는 일만 (창을 띄워 기다리는 일은 빼요)
const pend = new Set();
export function pendRec(p) { pend.add(p); const out = () => pend.delete(p); p.then(out, out); return p; }
const later = f => { if (!pend.size) return f(); Promise.allSettled([...pend]).then(() => later(f)); };
export const recording = () => pend.size > 0;   // 아직 기록되지 않은 일이 있는지
export const undo = () => later(() => { if (!(roomUndo && roomUndo.run(-1)) && !areaUndo(-1)) jump(hist.at - 1); });
export const redo = () => later(() => { if (!(roomUndo && roomUndo.run(1)) && !areaUndo(1)) jump(hist.at + 1); });
export const canUndo = () => { if (pend.size) return true; const r = roomUndo && roomUndo.can(-1); return r == null ? hist.at > 0 : r; };
export const canRedo = () => { const r = roomUndo && roomUndo.can(1); return r == null ? hist.at < hist.items.length - 1 || areaRedoable() : r; };

// ---- 컷·영상·일괄 처리·캐릭터 작업실의 되돌리기: 그 작업실에서 보이는 일만 (8.x처럼 작업실마다 따로) ----
// 이미지 작업실 그림판의 일(자동 흰칠·뒤집기…)은 다른 작업실의 Ctrl+Z로 보이지 않게 되돌아가지 않아요. 그 너머의 이 작업실 일을 되돌리고,
// 이 작업실 일이 없으면 어디서 되돌리는지 알려요. 보관함·작업 이름처럼 어느 작업실에서나 보이는 일은 그대로 한 칸씩 되돌려요.
// 이 작업실 것만 되돌린 기록 = { ru: 작업실 }, 다시 한 기록 = { rr: 작업실 } (이미지 작업실의 cu·cr과 같은 방식)
// 쓰는 곳에서도 뺀 일(whole)을 맨 위가 아닐 때 한꺼번에 되돌린 기록 = { wu: 그 일의 s }, 다시 한 기록 = { wr: 그 일의 s }
const AREA = { cut: 'pages', video: 'sequences' }, ROOM_KO = { image: '이미지', cut: '컷', video: '영상' };
// 작업실 → 제 일로 치는 칸. 일괄 처리·캐릭터 작업실은 제 칸이 없어서 보관함 일만 되돌려요 ('자세를 레이어로'는 이미지 작업실에서).
// 이미지 작업실은 그림판이 하나도 없을 때만 여기로 와요 (그림판을 닫은 일·보관함 일은 되돌리고, 컷·영상 일은 그 작업실에서)
const OWNS = { cut: 'cut', video: 'video', batch: null, character: null, image: 'image' };
export const marked = it => !!(it && (it.cu || it.cr || it.ru || it.rr || it.wu || it.wr));   // 작업실·그림판 하나만(또는 쓰는 곳까지 뺀 일만) 되돌리거나 다시 한 기록
let tell = () => {};
export const setTellHandler = f => { tell = f; };
// 기록 i가 바꾼 작업실들 (앞 기록과 견줘서 한 번만 세고 기록에 적어 둬요). 'whole' = 여러 작업실에 걸친 한 일 (보관함에서 쓰는 곳까지 빼기)
let areaLast = null;   // 바로 앞에 글로 바꾼 기록 (차례로 훑을 때 기록마다 한 번만 글로 바꿔요)
const none = v => v == null || (Array.isArray(v) && !v.length);   // 아직 안 만든 칸과 빈 칸은 같아요 (컷 작업실을 열기만 해도 빈 페이지 목록이 생겨요)
const areaJson = (q, k) => JSON.stringify(none(q[k]) ? null : q[k]);
const areaText = q => { if (areaLast && areaLast.q === q) return areaLast.t; const t = Object.fromEntries(Object.values(AREA).map(k => [k, areaJson(q, k)])); areaLast = { q, t }; return t; };
export function areasOf(i) {
  const it = hist.items[i]; if (!it || i < 1) return [];
  if (!it.ar) { const a = areaText(hist.items[i - 1].snap), b = areaText(it.snap); it.ar = [...((it.cv || []).length || it.cu || it.cr ? ['image'] : []), ...Object.entries(AREA).filter(([, k]) => a[k] !== b[k]).map(([r]) => r)]; }
  return it.ar;
}
// 다른 작업실에서만 보이는 일인지 (r이 제 일로 치는 칸은 안 건드리고, 다른 작업실 칸만 바꾼 일)
const foreign = (i, r) => { const it = hist.items[i], A = areasOf(i); return !it.whole && A.length > 0 && !A.includes(OWNS[r]); };
// 쓰는 곳까지 뺀 일을 한꺼번에 되돌리거나(wu) 다시 한(wr) 기록: 그 일을 줄에서 찾아 옮겨요 (맨 위가 아니어도). 줄 = 기록 번호 목록, at = 줄 칸에서 번호 꺼내기
export function wholeMove(it, undo, redo, at = x => x, mk = x => x) {
  const [from, to, s] = it.wu ? [undo, redo, it.wu] : [redo, undo, it.wr], k = from.findLastIndex(x => hist.items[at(x)].s === s);
  if (k >= 0) to.push(mk(from.splice(k, 1)[0]));
}
export function areaStack(r) {
  const undo = [], redo = [];
  for (let i = 1; i <= hist.at; i++) {
    const it = hist.items[i];
    if (it.ru === r) { const e = undo.pop(); if (e) redo.push(e); }
    else if (it.rr === r) { const e = redo.pop(); if (e) undo.push(e); }
    else if (it.wu || it.wr) wholeMove(it, undo, redo);
    else if (AREA[r] && !marked(it) && areasOf(i).includes(OWNS[r])) { undo.push(i); redo.length = 0; }
  }
  return { undo, redo };
}
// 이 작업실 칸만 기록 속 모양으로 (다른 작업실 것은 그대로). 그사이 보관함에서 지운 그림이면 다시 넣어요
function putArea(r, from, p = state.project) {
  const k = AREA[r], ak = { cut: 'activePage', video: 'activeSeq' }[r];
  p[k] = JSON.parse(JSON.stringify(from[k] || []));
  if (ak && !p[k].some(x => x.id === p[ak])) p[ak] = from[ak];
  const have = new Set(p.media.map(m => m.id)), want = quoted(JSON.stringify(p[k]));
  for (const m of from.media || []) if (want.has(m.id) && !have.has(m.id)) p.media.push({ ...m });
}
// 그림판 하나만 기록(from = 그 기록의 작업 모양) 속 모양으로 바꿔요 (다른 그림판은 그대로). 그사이 보관함에서 지운 그림이면 다시 넣어요
export function putCanvas(from, id, p = state.project) {
  const k = p.canvases.findIndex(x => x.id === id), was = from.canvases.find(x => x.id === id); if (k < 0 || !was) return;
  const n = JSON.parse(JSON.stringify(was)); p.canvases[k] = n;
  const have = new Set(p.media.map(m => m.id));
  for (const l of n.layers) for (const mid of [l.mediaId, l.maskId]) if (mid && !have.has(mid)) { const m = from.media.find(m => m.id === mid); if (m) { p.media.push({ ...m }); have.add(mid); } }
  if (!n.layers.some(l => l.id === p.sel)) p.sel = n.layers.some(l => l.id === from.sel) ? from.sel : null;
}
const whereKo = i => ROOM_KO[areasOf(i)[0]] || '';
const eun = w => { const c = String(w).trim().slice(-1).charCodeAt(0) - 0xac00; return c >= 0 && c < 11172 && !(c % 28) ? '는' : '은'; };   // 받침이 없으면 '는'
// 다른 작업실에서 한 일이라 여기서는 안 되돌린다는 말 (dir < 0 = 마지막 일, 아니면 다음 일)
export const awayText = (i, dir) => { const l = hist.items[i].label; return `${dir < 0 ? '마지막' : '다음'} 일 '${l}'${eun(l)} ${whereKo(i)} 작업실에서 한 일이라 그 작업실에서 ${dir < 0 ? '되돌려요' : '다시 해요'}.`; };
const eul = w => { const c = String(w).trim().slice(-1).charCodeAt(0) - 0xac00; return c >= 0 && c < 11172 && !(c % 28) ? '를' : '을'; };

// ---- 다시 하기 남기기 ----
// 한 칸씩 뒤로 간 기록(다시 할 일)이 모두 한 곳만 바꾼 일(그림판 하나, 컷, 영상)이면, 뒤에 쌓일 기록에 잘려 나가지 않게 '되돌리기 · …' 기록으로 바꿔 둬요
// (그림판 것은 { cu: 그림판 }, 컷·영상 것은 { ru: 작업실 }). 그러면 다시 하기는 그 작업실·그림판에서 그대로 돼요 (8.x처럼 작업실·그림판마다 따로).
// 여러 곳에 걸친 일(쓰는 곳에서도 빼기, 컷으로 돌려보내기, 그림판 열기·닫기, 보관함 일)이 하나라도 있으면 아무것도 바꾸지 않아요
// (그 일을 한 곳만 되돌린 것으로 적으면 나머지 곳에는 다시 해진 채 남아요). 아직 기록하지 않은 것이 있거나 되돌리기를 쉬는 동안에도 그대로 둬요.
// 작업실·그림판 것만 되돌리기 전에 불러요 (all). 그림판 탭을 바꿀 때는 그림판 일만 바꿔 둬요 (all = false: 컷·영상 일까지 표시 기록으로 덮으면
// 그 밑의 보관함 일을 Ctrl+Z로 못 돌려요)
const VIEW = ['sel', 'activeCanvas', 'activePage', 'activeSeq'];
const SKIP = new Set([...VIEW, 'at', 'media', 'pages', 'sequences', 'canvases']);
const restText = q => JSON.stringify([Object.keys(q).filter(k => !SKIP.has(k) && !none(q[k])).sort().map(k => [k, q[k]]), (q.canvases || []).map(c => c.id)]);   // 그림판은 차례만
const sameMedia = (a, b) => a.media === b.media || mediaText(a.media) === mediaText(b.media);
// 그 일이 보관함에 그림을 더하기만 했는지 (붓질·가림막·AI 결과처럼 그 그림판·컷이 가리키는 그림). 있던 그림을 빼거나 고친 일은 보관함 일이에요
const grows = (a, b) => { if (a.media === b.media) return true; const ids = new Set(a.media.map(m => m.id)); return mediaText(a.media) === mediaText(b.media.filter(m => ids.has(m.id))); };
function scopeOf(i) {
  const it = hist.items[i], a = hist.items[i - 1].snap, b = it.snap, A = areasOf(i);
  if (marked(it) || it.whole || A.length !== 1 || restText(a) !== restText(b) || !grows(a, b)) return null;
  if (A[0] === 'image') return it.cv.length === 1 ? { cv: it.cv[0] } : null;
  return AREA[A[0]] ? { r: A[0] } : null;
}
let busyNow = () => false;
export const setFutureBusy = f => { busyNow = f; };   // 작업실이 따로 바쁜 때 (이미지 작업실: 글자를 고치는 중)
export function keepFuture(all = true) {
  const H = hist, from = H.at, end = H.items.length - 1;
  if (from < 0 || from >= end || end - from > 100 || busyNow() || pend.size || stays().length) return false;
  const steps = [];
  for (let i = from + 1; i <= end; i++) { const s = scopeOf(i); if (!s || (!all && !s.cv)) return false; steps.push({ ...s, snap: H.items[i - 1].snap, label: H.items[i].label }); }
  // 아직 기록하지 않은 것(그림을 넣는 중 등)이 있으면 기록째 옮기다 잃을 수 있어서 그대로 둬요 (보는 곳·저장한 때는 빼고 견줘요)
  const p = state.project, q = H.items[from].snap, cs = cvStr(H.items[from]);
  if (restText(p) !== restText(q) || !sameMedia(p, q) || Object.values(AREA).some(k => areaJson(p, k) !== areaJson(q, k)) || p.canvases.some(c => JSON.stringify(c) !== cs[c.id])) return false;
  const view = Object.fromEntries(VIEW.map(k => [k, p[k]]));
  jump(end); if (H.at !== end) return false;
  const n = state.project; Object.assign(n, view);   // 보던 탭·페이지·영상은 그대로
  for (const s of steps.reverse()) { if (s.cv) putCanvas(s.snap, s.cv); else putArea(s.r, s.snap); commit('되돌리기 · ' + s.label, s.cv ? { cu: s.cv } : { ru: s.r }); }
  Object.assign(n, view); return true;
}

// ---- 쓰는 곳에서도 뺀 일(whole)이 맨 위가 아닐 때 ----
// 그 일이 바꾼 곳(그림판들·컷·영상)이 그 뒤로 그대로면 그 일만 한꺼번에 되돌려요/다시 해요 (보관함·그림판·컷·장면 모두). 그 뒤에 그곳에서 한 일이 있으면
// 아무것도 바꾸지 않고, 어느 작업실에서 무엇을 먼저 되돌릴지 알려요 (한 곳만 돌아와서 보관함만 보고 다 돌아온 줄 알지 않게). 처리했으면 true
export function wholeStep(e, dir) {
  if (stays().length) { onHeld(); return true; }
  const H = hist, it = H.items[e], pre = H.items[e - 1].snap, post = it.snap, [want, base] = dir < 0 ? [pre, post] : [post, pre], p = state.project;
  const cvOf = (q, id) => JSON.stringify(q.canvases.find(c => c.id === id) || null), rs = areasOf(e).filter(r => AREA[r]);
  const moved = [...it.cv.filter(id => cvOf(p, id) !== cvOf(base, id)).map(id => x => (x.cv || []).includes(id)), ...rs.filter(r => areaJson(p, AREA[r]) !== areaJson(base, AREA[r])).map(r => (x, i) => areasOf(i).includes(r))];
  const what = `'${it.label}'${eun(it.label)} 그림판·컷·영상에 함께 걸친 일이라 한꺼번에 ${dir < 0 ? '되돌려요' : '다시 해요'}.`;
  if (moved.length) {
    let i = H.at; while (i > 0 && !(H.items[i] !== it && !marked(H.items[i]) && moved.some(f => f(H.items[i], i)))) i--;
    const later = i > e ? H.items[i] : null, cv = later && later.cv.length ? p.canvases.find(c => later.cv.includes(c.id)) : null;
    tell(what + (later ? ` 먼저 ${whereKo(i)} 작업실${cv ? ` '${cv.name}' 그림판` : ''}에서 그 뒤에 한 '${later.label}'${eul(later.label)} 되돌려 주세요.` : ' 그 뒤에 바뀐 곳을 먼저 되돌려 주세요.'));
    return true;
  }
  keepFuture();   // 한 칸씩 뒤로 간 다른 일은 다시 하기로 남겨요
  const q = state.project, n = JSON.parse(JSON.stringify({ ...q, media: [] })), kept = new Set(post.media.map(m => m.id)), gone = new Set(pre.media.filter(m => !kept.has(m.id)).map(m => m.id));
  n.media = q.media.slice();
  if (dir < 0) { const had = new Set(n.media.map(m => m.id)); pre.media.forEach((m, k) => { if (gone.has(m.id) && !had.has(m.id)) n.media.splice(Math.min(k, n.media.length), 0, { ...m }); }); }   // 뺀 그림을 보관함 원래 자리에
  for (const id of it.cv) putCanvas(want, id, n);
  for (const r of rs) putArea(r, want, n);
  if (dir > 0) {   // 다시 빼기: 그사이 다른 곳에서 쓰기 시작한 그림이면 빼지 않아요 (가리키는 것이 사라지지 않게)
    const still = quoted(JSON.stringify({ ...n, media: [] })), left = quoted(JSON.stringify({ ...post, media: [] }));   // 뺀 뒤에도 남던 이름표(그림판을 연 그림 등)는 괜찮아요
    if ([...gone].some(id => still.has(id) && !left.has(id))) { tell(`'${it.label}'에서 뺀 그림을 그 뒤에 다른 곳에서 쓰고 있어서 다시 빼지 않았어요. 보관함에서 다시 빼 주세요.`); return true; }
    n.media = n.media.filter(m => !gone.has(m.id));
  }
  if (n.sel && !n.canvases.some(c => c.layers.some(l => l.id === n.sel))) n.sel = null;
  state.project = n; commit((dir < 0 ? '되돌리기 · ' : '다시 하기 · ') + it.label, dir < 0 ? { wu: it.s } : { wr: it.s }); return true;
}
function areaUndo(dir) {
  const r = settings.get('room'); if (!(r in OWNS)) return false;
  if (stays().length) { onHeld(); return true; }
  const at = hist.at, top = hist.items[at];
  if (dir < 0) {
    if (at < 1) return false;
    if (!marked(top) && !foreign(at, r)) return false;   // 이 작업실 일이나 어디서나 보이는 일: 보통대로 한 칸
    const e0 = areaStack(r).undo.at(-1);
    if (e0 == null) { tell('이 작업실에서는 더 되돌릴 게 없어요.' + (foreign(at, r) ? ' ' + awayText(at, -1) : '')); return true; }
    if (hist.items[e0].whole) return wholeStep(e0, -1);
    const it = hist.items[e0], from = hist.items[e0 - 1].snap;
    keepFuture(); putArea(r, from); commit('되돌리기 · ' + it.label, { ru: r }); return true;   // 한 칸씩 뒤로 간 일(다른 작업실 것도)은 다시 하기로 남겨요
  }
  const next = at < hist.items.length - 1 ? at + 1 : -1; let e = areaStack(r).redo.at(-1);
  if (next >= 0 && !foreign(next, r)) return false;   // 한 칸씩 뒤로 간 이 작업실 일(또는 어디서나 보이는 일): 보통대로 한 칸 앞으로
  if (e == null && next >= 0 && AREA[r] && hist.items.some((x, i) => i > at && areasOf(i).includes(r)) && keepFuture()) e = areaStack(r).redo.at(-1);   // 한 칸씩 뒤로 간 일 가운데 이 작업실 일이 있으면 (다른 작업실 것 뒤에 있어도) 표시 기록으로 바꾼 뒤 그것부터
  if (e != null) {
    if (hist.items[e].whole) return wholeStep(e, 1);
    const it = hist.items[e]; keepFuture(); putArea(r, it.snap); commit('다시 하기 · ' + it.label, { rr: r }); return true;
  }
  if (next >= 0) { tell(awayText(next, 1)); return true; }
  return false;
}
const areaRedoable = () => { const r = settings.get('room'); return !!(AREA[r] && areaStack(r).redo.length); };

// ---- 저장 ----
let saveT = 0, revision = 0, saveLine = Promise.resolve();
// 저장이 실패하면 스스로 다시 해 봐요: 5초 → 15초 → 45초 → 2분마다 (저장 공간이 잠깐 막혔다 풀리는 경우). 성공하면 처음부터
let retryT = 0, retries = 0;
const RETRY = [5000, 15000, 45000, 120000];
// 저장 못 한 그림이 메모리에 이만큼 쌓일 때마다 한 번 알려요 (시험은 window.__poteHeavy로 바꿔요)
const HEAVY = () => (typeof window !== 'undefined' && window.__poteHeavy) || 512e6;
let heavyNext = 0;
export const failedHeld = () => { let n = 0; for (const it of failedBlobs.values()) n += it.file ? it.file.size : it.canvas ? it.canvas.width * it.canvas.height * 4 : 0; return n; };
function scheduleSave() { revision++; clearTimeout(saveT); saveT = setTimeout(saveNow, 600); }
export function saveNow() {
  clearTimeout(saveT); clearTimeout(retryT);
  // 저장 요청끼리 추월하지 않게 해요. 기다리는 동안 작업을 바꿨으면 새 작업을 대신 저장하지 않아요.
  const pid = state.project.id;
  const next = saveLine.then(() => saveProject(pid));
  saveLine = next.catch(() => {});
  return next;
}
async function saveProject(pid) {
  if (state.project.id !== pid) return false;
  try {
    // 처음 실패한 저장은 실패로 알리고, 다음 저장부터 남겨 둔 그림을 다시 써요.
    if (failedBlobs.size) {
      const refs = refsOf(state.project);
      for (const [id, item] of failedBlobs) if (item.reported && refs.has(id)) queueBlob(item);
    }
    while (pendBlobs.size) await flushBlobs();
    const p = state.project;
    if (p.id !== pid) return false;
    if (failedBlobs.size) {
      const refs = refsOf(p), live = liveIds();
      let bad = null;
      for (const [id, item] of failedBlobs) {
        if (refs.has(id)) { item.reported = true; bad = item; }
        else if (!live.has(id)) failedBlobs.delete(id);
      }
      if (bad) throw new Error(`'${bad.name}' 그림을 저장하지 못했어요. ${bad.error}`);
    }
    const at = revision;
    p.at = Date.now();
    await idb.put('projects', p.id, clone(p));
    if (state.project !== p || revision !== at) return false;
    state.saved = true; state.saveErr = ''; retries = 0; heavyNext = 0;
    try { localStorage.setItem(NS + '.last', p.id); } catch (_) { /* 마지막 작업 기억만 못 해요 */ }
    say({ type: 'saved', id: p.id });
  } catch (e) {
    if (state.project.id !== pid) return false;
    console.error(e); state.saved = false;
    const first = !state.saveErr;
    state.saveErr = (e && e.message) || '알 수 없는 까닭';
    if (first) onSaveErr(state.saveErr);
    retryT = setTimeout(() => { if (state.saveErr) saveNow(); }, RETRY[Math.min(retries++, RETRY.length - 1)]);
    // 저장 못 한 그림이 많이 쌓이면 지우지 않고(지우면 그림을 잃어요) 백업부터 하라고 알려요
    const held = failedHeld(); if (!heavyNext) heavyNext = HEAVY();
    if (held >= heavyNext) { heavyNext = held + HEAVY(); onHeavy(held); }
  }
  emit(); return state.saved;
}
// 꼭 저장된 뒤에 해야 하는 일(작업 바꾸기·복제·정리·백업·들여오기·업데이트)이 써요: 저장하는 사이에 새 편집이 들어와 saveNow가 false로 끝난 것은
// 저장 실패가 아니에요 (state.saveErr가 비어 있어요). 그때는 최신 내용으로 몇 번 더 저장해 보고, 진짜 실패일 때만 false를 돌려줘요
export async function saveSure() {
  for (let i = 0; i < 6; i++) { if (await saveNow()) return true; if (state.saveErr) return false; }
  return false;
}
// 탭끼리 알리기: 같은 작업을 두 탭에서 열면 알려 주고, 한쪽이 저장하면 다른 쪽은 그 내용을 다시 읽어요 (서로 덮어쓰지 않게)
const TAB = Math.random().toString(36).slice(2); let chan = null, onOther = () => {};
export const setOtherTabHandler = f => { onOther = f; };
function say(m) { try { if (chan) chan.postMessage({ ...m, tab: TAB }); } catch (_) { /* 알리지 못해도 저장은 됐어요 */ } }
try {
  chan = new BroadcastChannel(NS);
  chan.onmessage = async e => {
    const m = e.data || {}; if (m.tab === TAB || !state.project) return;
    if (m.type === 'gc?') { say({ type: 'gc!', q: m.q, ids: [...liveIds()] }); return; }   // 저장 공간 정리 전에 다른 탭이 묻는 것: 이 탭에서 아직 쓰는(되돌리기 포함) 조각들
    if (m.type === 'gc!') { const g = asks.get(m.q); if (g) g.push(...(m.ids || [])); return; }
    if (m.id !== state.project.id) return;
    if (m.type === 'opened') { say({ type: 'here', id: m.id }); onOther('opened'); }
    else if (m.type === 'here') onOther('here');
    else if (m.type === 'saved' && !stays().length && state.saved) { clearTimeout(saveT); try { await openProject(m.id, true); onOther('reloaded'); } catch (_) { /* 다음 저장 때 다시 맞춰져요 */ } }
  };
} catch (_) { /* 이 환경에는 탭끼리 알리는 길이 없어요 */ }
// 저장이 안 될 때 한 번 알려요 (다시 저장되면 다음 실패 때 또 알려요)
let onSaveErr = () => {}, onHeavy = () => {};
export const setHeavyHandler = f => { onHeavy = f; };
export const setSaveErrHandler = f => { onSaveErr = f; };

// 큰 그림은 그림판에 올라갔을 때만 풀어 두고, 보관함에는 작은 미리보기만 써요 (폴더째 수백 장을 넣어도 가볍게)
async function loadThumbs(p) {
  state.bitmaps.forEach(b => b.close && b.close());
  state.thumbs.forEach(u => URL.revokeObjectURL(u));
  state.bitmaps.clear(); state.thumbs.clear(); loading.clear();
  await Promise.all(p.media.map(async m => {
    const t = await idb.get('blobs', 't:' + m.id) || await idb.get('blobs', m.id);
    if (t) state.thumbs.set(m.id, URL.createObjectURL(t));
  }));
  // 보던 그림판만 미리 풀어요 (탭이 백 개여도 한꺼번에 풀지 않게. 다른 탭은 열 때 풀어요)
  const cv = p.canvases.find(c => c.id === p.activeCanvas) || p.canvases[0], used = new Set(cv ? cv.layers.flatMap(l => [l.mediaId, l.maskId]).filter(Boolean) : []);
  await Promise.all([...used].map(ensureBitmap));
}
const loadBitmaps = loadThumbs;
const loading = new Map();
// 붓질로 바뀌기 전의 옛 그림: 바로 앞 몇 장은 되돌리기가 곧바로 되게 들고 있고, 그보다 오래된 것은 메모리에서 내려요.
// 내린 그림도 되돌리기로 다시 쓰이면 저장된 것을 다시 읽어 와요
const oldPics = [];
// 여섯 장이 넘거나 모두 합쳐 6천만 화소(약 240 MB)가 넘으면 오래된 것부터 (아주 큰 그림판의 붓질 몇 번에 1 GB씩 쌓이지 않게)
const oldPx = () => oldPics.reduce((a, k) => { const b = state.bitmaps.get(k); return a + (b ? b.width * b.height : 0); }, 0);
export function dropBitmap(id) {
  if (!oldPics.includes(id)) oldPics.push(id);
  while (oldPics.length > 6 || (oldPics.length > 1 && oldPx() > 6e7)) {
    const k = oldPics.shift(), b = state.bitmaps.get(k); if (!b) continue;
    if (JSON.stringify({ ...state.project, media: [] }).includes('"' + k + '"')) continue;
    if (b.close) b.close(); state.bitmaps.delete(k);
  }
}
// 풀어 둔 그림이 너무 많이 쌓이면(약 2억 화소, 800 MB쯤) 멀리 있는 그림판의 그림부터 메모리에서 내려요. 그림판을 수백 장 열어 넘겨 보거나
// 열린 그림판 모두에 자동 흰칠을 돌려도 메모리가 끝없이 늘지 않아요. 내린 그림은 그 그림판을 다시 볼 때 저장된 것을 읽어 와요.
// 보고 있는 그림판과 앞뒤 두 장, 방금 푼 그림, 되돌리기용 옛 그림, 컷·영상이 쓰는 그림은 그대로 둬요
const BMP_BUDGET = 2e8, fresh = [];
export function trimBitmaps(budget = BMP_BUDGET) {
  const p = state.project; if (!p) return 0;
  let px = 0; for (const b of state.bitmaps.values()) px += (b.width || 0) * (b.height || 0);
  if (px <= budget) return 0;
  const cs = p.canvases || [], at = cs.findIndex(c => c.id === p.activeCanvas), near = new Set(), far = new Set();
  cs.forEach((c, i) => { const to = Math.abs(i - at) <= 2 ? near : far; for (const l of c.layers || []) { if (l.mediaId) to.add(l.mediaId); if (l.maskId) to.add(l.maskId); } });
  let rest = null, n = 0;
  for (const [id, b] of [...state.bitmaps]) {
    if (px <= budget * 0.6) break;
    if (!far.has(id) || near.has(id) || fresh.includes(id) || oldPics.includes(id) || pendBlobs.has(id) || failedBlobs.has(id) || !b.close) continue;
    if (rest === null) rest = JSON.stringify({ ...p, media: [], canvases: [] });
    if (rest.includes('"' + id + '"')) continue;
    px -= b.width * b.height; b.close(); state.bitmaps.delete(id); n++;
  }
  return n;
}
export const ensureBitmap = id => loadBitmap(id, true);
// 조용히 풀기: 다 풀려도 화면 전체를 다시 그리라고 알리지 않아요 (영상 작업실이 재생하며 장면 그림을 하나씩 풀 때, 시간 막대까지 매번 다시 그리지 않게).
// 같은 그림을 다른 곳이 알리며 풀어 달라고 했으면 알려요
export const ensureBitmapQuiet = id => loadBitmap(id, false);
const loud = new Set();
function loadBitmap(id, tell) {
  if (state.bitmaps.has(id)) return Promise.resolve(state.bitmaps.get(id));
  if (tell) loud.add(id);
  if (!loading.has(id)) loading.set(id, (async () => {
    try { const blob = await mediaBlob(id); if (!blob) return null; const b = await createImageBitmap(blob); state.bitmaps.set(id, b); fresh.push(id); if (fresh.length > 16) fresh.shift(); trimBitmaps(); if (loud.has(id)) emit(); return b; }
    catch (_) { return null; } finally { loading.delete(id); loud.delete(id); }
  })());
  return loading.get(id);
}
function reset(p, label) {
  state.project = p; hist.items = [{ label, snap: clone(p), t: Date.now() }]; hist.at = 0; state.saved = true; emit();
}
// ---- 작업 바꾸기 ----
// 작업을 오가도 되돌리기가 이어지게: 최근에 오간 작업 세 개의 기록을 이 창을 켜 둔 동안 들고 있어요 (8.x처럼).
// 돌아왔을 때 저장된 작업이 떠날 때와 같을 때만 이어 붙여요 (다른 탭에서 고쳤으면 '작업 열기'부터 새로)
const stash = new Map(), sig = p => JSON.stringify({ ...p, at: 0 });
function stashHist() {
  const p = state.project; stash.delete(p.id); stash.set(p.id, { hist: { ...hist }, sig: sig(p) });
  while (stash.size > 3) stash.delete(stash.keys().next().value);
}
function takeHist(p) {
  const s = stash.get(p.id); stash.delete(p.id);
  if (!s || s.sig !== sig(p)) return false;
  Object.assign(hist, s.hist); state.project = p; state.saved = true; emit(); return true;
}
// 아무것도 안 넣은 빈 작업인지: 새 작업을 만들 때 이 자리를 다시 쓰고, 다른 작업으로 떠날 때 이름도 안 바꾼 빈 작업은 남기지 않아요 (같은 이름의 빈 작업이 쌓이지 않게)
export const isBlank = (p = state.project) => !(p.media || []).length && !(p.canvases || []).length && !(p.pages || []).some(g => (g.els || []).length) && !(p.sequences || []).some(q => Object.values(q).some(v => Array.isArray(v) && v.length)) && !(p.characters || []).length && !(p.videos || []).length && !(p.fonts || []).length;
const plainName = n => /^새 작업( \d+)?$/.test(n || '');
// 최근에 연 차례 (Ctrl+Tab, 파일 메뉴의 최근 작업)
const RK = NS + '.recent';
export const recentIds = () => { try { return JSON.parse(localStorage.getItem(RK) || '[]'); } catch (_) { return []; } };
export function setRecentOrder(ids) { try { localStorage.setItem(RK, JSON.stringify([...ids, ...recentIds().filter(x => !ids.includes(x))].slice(0, 40))); } catch (_) { /* 차례만 못 기억해요 */ } }
function touchRecent(id, drop = false) { try { const r = recentIds().filter(x => x !== id); if (!drop) r.unshift(id); localStorage.setItem(RK, JSON.stringify(r.slice(0, 40))); } catch (_) { /* 차례만 못 기억해요 */ } }
// 지금 작업에서 떠나기 전에: 저장하고 되돌리기 기록을 맡겨 둬요. 손대지 않은 빈 작업은 지워요
// 손을 뗀 뒤 조금 있다가 기록되는 일(붓질·글자 굽기 등)이 남아 있으면 지금 작업에 다 기록될 때까지 기다려요 (다른 작업으로 바꾼 뒤에 엉뚱한 작업에 기록되거나 빠지지 않게)
const settle = async () => { while (pend.size) await Promise.allSettled([...pend]); };
async function leave() {
  if (!hist.items.length) return;   // 켜는 중 (아직 연 작업이 없음)
  await settle(); const p = state.project;
  if (isBlank(p) && plainName(p.name) && !keepsFor(p.id)) { stash.delete(p.id); touchRecent(p.id, true); await idb.del('projects', p.id).catch(() => {}); return; }
  // 저장하지 못했으면 떠나지 않아요 (떠나면 저장 못 한 내용이 사라져요)
  if (!await saveSure()) throw new Error('지금 작업을 저장하지 못해서 다른 작업으로 바꾸지 않았어요. 저장 공간을 비우거나 파일 메뉴의 \'이 작업 백업\'으로 먼저 파일로 남겨 두세요.');
  stashHist();
}
// 새 작업. 지금 작업이 비어 있으면 새로 만들지 않고 그 자리를 써요. init(p)으로 처음 모양(페이지 크기 등)을 정해요. 결과: { reused }
// 작업을 바꾸는 일(열기·새 작업)과 닫힌 작업에 결과를 넣는 일은 한 줄로 차례차례 해요 (바꾸는 사이에 넣은 그림이 엉뚱한 작업에 들어가거나 덮어써지지 않게)
let lineQ = Promise.resolve();
const inLine = f => { const r = lineQ.then(f, f); lineQ = r.catch(() => {}); return r; };
export const newProject = (name, init) => inLine(() => newNow(name, init));
export const openProject = (id, quiet) => inLine(() => openNow(id, quiet));
async function newNow(name, init) {
  await settle(); const reuse = hist.items.length && isBlank() && !keepsFor(state.project.id) ? state.project.id : null;   // 결과가 돌아올 일이 있는 빈 작업은 새 작업으로 쓰지 않아요
  if (reuse) stash.delete(reuse); else await leave();
  await loadBitmaps({ media: [], canvases: [] });
  const p = blank(name); if (reuse) p.id = reuse; if (init) init(p);
  reset(p, '새 작업'); touchRecent(p.id);
  await saveNow();
  return { reused: !!reuse };
}
async function openNow(id, quiet) {
  const p = await idb.get('projects', id);
  if (!p) return false;
  for (const k of ['media', 'folders', 'canvases']) if (!Array.isArray(p[k])) p[k] = [];   // 옛 판이나 깨진 기록에 빠진 칸은 비워서 열어요
  if (state.project.id !== id) await leave();
  await loadBitmaps(p); if (!takeHist(p)) reset(p, '작업 열기');
  try { localStorage.setItem(NS + '.last', id); } catch (_) { /* 기억만 못 해요 */ }
  touchRecent(id);
  if (!quiet) say({ type: 'opened', id });
  return true;
}
// ---- 시작한 작업으로 결과 돌려주기 ----
// 작업을 바꾸는 사이에 끝난 일(AI 영상 등)의 결과를 그 일을 시작한 작업(pid)에 넣어요. 작업 바꾸기와 겹치지 않게 차례를 기다렸다가
// f(true)면 그 작업이 지금 열려 있어서 바로 넣으면 되고, f(false)면 닫혀 있어서 addMediaClosed로 넣어요
export const withProject = (pid, f) => inLine(() => f(state.project.id === pid));
const foldIn = (list, path) => { let parent = null; for (const name of String(path || '').split('/').map(x => x.trim()).filter(Boolean)) { let f = list.find(f => f.parent === parent && f.name === name); if (!f) { f = { id: uid('f'), name, parent }; list.push(f); } parent = f.id; } return parent; };
// 닫혀 있는 작업 pid를 f(p)로 고쳐서 저장해요 (withProject 안에서 불러요). 맡겨 둔 되돌리기에도 한 칸(label)을 더해서, 돌아가면 이어져요.
// 결과: 고친 작업 p | null(그 작업이 지워졌어요)
export async function editClosed(pid, f, label) {
  const p = await idb.get('projects', pid); if (!p) return null;
  for (const k of ['media', 'folders', 'canvases']) if (!Array.isArray(p[k])) p[k] = [];
  await f(p); p.at = Date.now(); await idb.put('projects', pid, p);
  const s = stash.get(pid);
  if (s) { const H = s.hist, items = H.items.slice(0, H.at + 1); items.push({ label, snap: clone(p), t: Date.now(), s: stamp(), cv: [] }); H.items = items.slice(-MAX); H.at = H.items.length - 1; s.sig = sig(p); }
  announce(pid);   // 그 작업을 열어 둔 다른 탭은 다시 읽어요
  return p;
}
// 닫혀 있는 작업 pid의 보관함 path 폴더에 그림들을 넣어요 (withProject 안에서). 결과: { ms(넣은 그림들), name(작업 이름) } | null(그 작업이 지워졌어요)
export async function addMediaClosed(pid, files, path, info = {}, label = '그림 받기') {
  const ms = [];
  for (const file of files) {   // 그림 파일과 미리보기를 먼저 저장해 두고 작업에 붙여요
    const bmp = await createImageBitmap(file), m = { id: uid('m'), name: file.name || '그림', type: 'image', w: bmp.width, h: bmp.height, size: file.size, folder: null, ...info };
    const thumb = await makeThumb(bmp, m); bmp.close();
    await idb.put('blobs', m.id, file); if (thumb) await idb.put('blobs', 't:' + m.id, thumb);
    await putSha(m, shaOf(file), file.size); ms.push(m);
  }
  const p = await editClosed(pid, q => { const folder = foldIn(q.folders, path); for (const m of ms) { m.folder = folder; q.media.push(m); } }, label);
  return p ? { ms, name: p.name } : null;
}
// 작업 목록에 보일 것: 그림 수(보관함에 보이는 것), 페이지·장면·그림판 수, 그림 파일 크기
export const listProjects = async () => (await idb.all('projects')).sort((a, b) => b.at - a.at).map(p => ({ id: p.id, name: p.name, at: p.at, media: (p.media || []).filter(m => !m.hidden).length, canvases: (p.canvases || []).length, pages: (p.pages || []).length, scenes: (p.sequences || []).reduce((a, q) => a + (q.scenes || []).length, 0), bytes: (p.media || []).reduce((a, m) => a + (m.size || 0), 0), blank: isBlank(p) }));
// 다른 탭에 '이 작업이 바뀌었어요'를 알려요 (그 작업을 열어 둔 탭은 다시 읽어요)
export const announce = id => say({ type: 'saved', id });
// 작업 이름 바꾸기 (닫혀 있는 작업도)
export async function renameProject(id, name) {
  name = String(name || '').trim(); if (!name) return false;
  if (id === state.project.id) { if (state.project.name !== name) { state.project.name = name; commit('작업 이름 바꾸기'); } return true; }
  const p = await idb.get('projects', id); if (!p) return false;
  p.name = name; await idb.put('projects', id, p); announce(id);
  const s = stash.get(id); if (s) { for (const x of s.hist.items) x.snap.name = name; s.sig = sig(p); }   // 맡겨 둔 되돌리기도 새 이름으로
  return true;
}
// 작업 복제 (번역판·수정판 만들기). 그림 파일은 두 작업이 함께 써서 저장 공간을 더 쓰지 않아요
export async function copyProject(id, name) {
  if (id === state.project.id && !await saveSure()) return null;
  const p = await idb.get('projects', id); if (!p) return null;
  const q = { ...p, id: uid('p'), name: name || p.name + ' 사본', at: Date.now() };
  await idb.put('projects', q.id, q); return q;
}
// 안 쓰는 그림 정리: 붓질·AI 도구가 남긴 '보이지 않는 그림' 가운데, 지금 작업에서도 되돌리기 기록에서도 쓰지 않는 것을 지워요.
// 돌려주는 값 = { n(지운 장 수), bytes }
export async function tidyMedia() {
  const p = state.project; if (!p) return { n: 0, bytes: 0 };
  const strip = q => JSON.stringify({ ...q, media: [] }), used = strip(p) + hist.items.map(x => strip(x.snap)).join('') + pinned();
  const dead = p.media.filter(m => m.hidden && !used.includes('"' + m.id + '"')); if (!dead.length) return { n: 0, bytes: 0 };
  const ids = new Set(dead.map(m => m.id)); let bytes = 0;
  const fm = new Map(); p.media = p.media.filter(m => !ids.has(m.id)); for (const x of hist.items) { const a = x.snap.media; if (!fm.has(a)) fm.set(a, a.filter(m => !ids.has(m.id))); x.snap.media = fm.get(a); delete x.ms; }   // 같이 쓰던 목록은 고친 뒤에도 같이 써요
  state.saved = false; scheduleSave();
  // 마지막으로 저장된 작업이 참조하는 그림은 새 작업 정보가 저장된 다음에만 지워요.
  if (!await saveSure()) return { n: 0, bytes: 0 };
  // 복제한 작업·다른 탭·맡겨 둔 되돌리기가 함께 쓰는 그림 파일은 남겨요
  const keep = new Set(); for (const q of await idb.all('projects')) if (q.id !== p.id) refsOf(q, keep);
  for (const s of stash.values()) for (const x of s.hist.items) refsOf(x.snap, keep); for (const id of await askTabs()) keep.add(id); for (const g of guards) for (const id of g) keep.add(id);
  for (const m of dead) { const b = state.bitmaps.get(m.id), u = state.thumbs.get(m.id); if (b && b.close) b.close(); state.bitmaps.delete(m.id); if (u) { URL.revokeObjectURL(u); state.thumbs.delete(m.id); } if (keep.has(m.id)) continue; bytes += m.size || 0; await blobReady(m.id); await idb.del('blobs', m.id); await idb.del('blobs', 't:' + m.id); }
  return { n: dead.length, bytes };
}
// 작업 하나에 딸린 저장 조각들: 그림과 미리보기, 영상 작업실의 소리·클립, 영상
// 그림은 보관함 목록에 없어도 컷·장면·레이어가 아직 가리키는 것까지 넣어요 (예전에 보관함에서만 뺀 그림도 백업에 들어가게)
const born = id => parseInt(String(id).slice(1, 9), 36);   // uid의 앞부분 = 만든 때
const isMid = id => /^m[0-9a-z]{9,13}$/.test(id) && born(id) > 1.5e12 && born(id) < Date.now() + 864e5;
const quoted = (text, out = new Set()) => { for (const x of text.matchAll(/"([a-z][0-9a-z]{9,13})"/g)) out.add(x[1]); return out; };
const refMedia = p => [...quoted(JSON.stringify({ ...p, media: [] }))].filter(isMid);
// 작업(또는 기록 속 모양)이 가리키는 조각 id들: 보관함 목록은 글로 바꾸지 않고 id만 넣어요 (그림이 수천 장이고 프롬프트가 길어도 정리가 멈칫하지 않게)
const refsOf = (q, out = new Set()) => { if (!q) return out; quoted(JSON.stringify({ ...q, media: [] }), out); for (const m of q.media || []) if (m && m.id) out.add(m.id); return out; };
export const blobKeys = p => [...[...new Set([...(p.media || []).map(m => m.id), ...refMedia(p)])].flatMap(id => [id, 't:' + id]), ...(p.sequences || []).flatMap(s => [...(s.audio ? [s.audio] : []), ...(s.audios || [])].map(a => 'aud:' + a.id).concat([...new Set([...(s.scenes || []), ...(s.overs || [])].filter(x => x.clip).map(x => 'clip:' + x.clip))])), ...(p.videos || []).flatMap(v => ['vid:' + v.id, ...(v.inp ? ['vin:' + v.id] : [])]), ...(p.fonts || []).map(f => 'font:' + f.id)];
export async function deleteProject(id) {
  const p = await idb.get('projects', id);
  await idb.del('projects', id); stash.delete(id); touchRecent(id, true); await idb.del('blobs', 'pt:' + id).catch(() => {});   // pt: = 작업 목록의 미리보기
  if (p) await gcBlobs(blobKeys(p));
}
// ---- 저장 공간 정리 ----
// 보관함에서 뺀 그림은 되돌리기로 살릴 수 있게 바로 지우지 않아요. 대신 어느 작업에도, 되돌리기 기록에도, 열린 다른 탭에도 없는
// 조각(그림·미리보기·소리·클립·영상·글꼴)을 여기서 지워요. AI 팩·연결 폴더 같은 다른 조각은 건드리지 않아요.
// 방금(2분 안) 만든 조각은 아직 작업에 붙기 전일 수 있어서 남겨요. now = 나이와 상관없이 살펴볼 키들(지운 작업의 조각). 돌려주는 값 = { n, bytes }
const OWNED = /^(?:t:)?(m[0-9a-z]{9,13})$|^(?:aud|clip|vid|vin|font):([a-z][0-9a-z]{9,13})$/;
// 작업 밖에서 그림 파일을 가리키는 것(일괄 처리의 '내 방법'에 담아 둔 그림판 등): pinRefs(() => 글자)로 알려 주면 정리할 때 남겨요
const pins = []; export const pinRefs = f => { pins.push(f); };
const pinned = () => pins.map(f => { try { return f() || ''; } catch (_) { return ''; } }).join('');
// 들여오는 중(백업)이라 아직 작업에 붙지 않은 조각들: 그동안은 정리에서 빼요 (다른 탭의 정리가 물어 와도 같이 지켜요). 결과 = 다 들여온 뒤 부르는 풀기
const guards = new Set();
export function guardRefs(obj) { const s = quoted(JSON.stringify(obj)); guards.add(s); return () => { guards.delete(s); }; }
const liveIds = () => { const out = refsOf(state.project, quoted(pinned())); for (const g of guards) for (const id of g) out.add(id); for (const x of hist.items) refsOf(x.snap, out); for (const s of stash.values()) for (const x of s.hist.items) refsOf(x.snap, out); return out; };   // 맡겨 둔 다른 작업의 되돌리기까지
let gcRun = null; const asks = new Map();   // 물어본 것마다 따로 모아요 (정리 둘이 겹쳐도 대답이 섞이지 않게)
const askTabs = () => new Promise(res => { if (!chan) return res([]); const q = Math.random(), got = []; asks.set(q, got); say({ type: 'gc?', q }); setTimeout(() => { asks.delete(q); res(got); }, 400); });
export function gcBlobs(now = [], age = 120000) {
  const go = async () => {
    const keys = await idb.keys('blobs'), mine = keys.filter(k => OWNED.test(k)); if (!mine.length) return { n: 0, bytes: 0 };
    const keep = liveIds(); for (const p of await idb.all('projects')) refsOf(p, keep); for (const id of await askTabs()) keep.add(id);
    const force = new Set(now), old = Date.now() - age; let n = 0, bytes = 0;
    for (const k of mine) {
      const [, mid, other] = k.match(OWNED), id = mid || other; if (keep.has(id) || [...guards].some(g => g.has(id)) || (!force.has(k) && !(born(id) < old))) continue;   // 정리하는 사이에 들여오기가 시작됐어도 지켜요
      try { const b = await idb.get('blobs', k); bytes += (b && b.size) || 0; await idb.del('blobs', k); n++; } catch (_) { /* 다음 정리 때 다시 해요 */ }
      if (mid && !keep.has(mid)) { const u = state.thumbs.get(mid); if (u) { URL.revokeObjectURL(u); state.thumbs.delete(mid); } const b = state.bitmaps.get(mid); if (b) { if (b.close) b.close(); state.bitmaps.delete(mid); } }
    }
    return { n, bytes };
  };
  const r = (gcRun || Promise.resolve()).then(go, go); gcRun = r.catch(() => {}); return r;   // 한 번에 하나씩
}
export async function boot() {
  // 마지막 작업을 못 열어도 프로그램은 켜져야 해요: 빈 작업으로 시작하고 까닭을 돌려줘요
  let last = null; try { last = localStorage.getItem(NS + '.last'); } catch (_) { /* 저장 공간이 막힌 환경 */ }
  try { if (last && await openProject(last)) return null; } catch (e) { console.error(e); reset(blank(), '새 작업'); return (e && e.message) || '알 수 없는 까닭'; }
  reset(blank(), '새 작업'); return null;
}

// ---- 보관함 ----
// 같은 그림 알림용 지문: 파일 내용의 SHA-256. 보관함에 보이는 그림은 넣을 때 지문(m.sha)과 그때 파일 크기(m.shaN)를 적어 둬요.
// 크기가 달라졌으면(NAI 정보를 지운 뒤 등) 그 지문은 쓰지 않아요. 예전 그림은 지문이 없어서 필요할 때 core/dupes.js가 세어 적어요
export const SHA_MAX = 256 * 1048576;   // 이보다 큰 파일(긴 영상)은 세지 않아요 (파일을 통째로 읽어야 해서)
const shaMemo = new WeakMap();   // 같은 파일을 두 번 세지 않게 (같은 그림을 찾을 때 센 것을 넣을 때 그대로)
export function shaOf(blob) {
  if (!blob || !blob.size || blob.size > SHA_MAX) return Promise.resolve('');
  let p = shaMemo.get(blob); if (p) return p;
  p = blob.arrayBuffer().then(b => crypto.subtle.digest('SHA-256', b)).then(d => Array.from(new Uint8Array(d), x => x.toString(16).padStart(2, '0')).join('')).catch(() => '');
  shaMemo.set(blob, p); return p;
}
export const shaKnown = m => (!m ? '' : m.sha && m.shaN === m.size ? m.sha : m.r2 && m.r2.h && m.r2.sz === m.size ? m.r2.h : '');   // R2에서 가져온 그림은 가져올 때 센 원본 지문도 써요
const putSha = async (m, sha, size) => { const s = sha && await sha; if (s) { m.sha = s; m.shaN = size; } };
async function makeThumb(bmp, m) {
  const k = Math.min(1, 192 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  if (m) try { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 128) n++; m.alpha = n * 200 > d.length / 4; } catch (_) { /* 모르면 보통 그림 */ }   // 배경이 투명한 그림(누끼): 컷 위에 놓으면 겹쳐져요
  return new Promise(r => c.toBlob(r, 'image/webp', 0.8));
}
// info.meta가 null·없음이면(파일 머리만으로는 모름, 편집기가 NAI 그림에서 만든 그림) 미리보기를 만들려고 푼 그림에서 투명도 끝 비트에 숨은 NAI 정보를 함께 봐요 (두 번 풀지 않게).
// '… 조각.png'·'… 고침.png'처럼 NAI 그림을 그대로 옮겨 만든 그림도 'NAI 정보 있음'이 붙어서 찾기·'모든 그림의 NAI 정보 지우기'에 들어가요. 보관함에 안 보이는 그림(붓질 등)은 빼요
export async function addMedia(file, folder = null, info = {}) {
  const sha = info.hidden ? null : shaOf(file);   // 그림을 푸는 사이에 같이 세요
  const bmp = await createImageBitmap(file);
  if (info.meta == null && !info.hidden) info = { ...info, meta: stealthIn(bmp) };
  const m = { id: uid('m'), name: file.name || '그림', type: 'image', w: bmp.width, h: bmp.height, size: file.size, folder, ...info };
  const thumb = await makeThumb(bmp, m); bmp.close();
  await idb.put('blobs', m.id, file);
  if (thumb) await idb.put('blobs', 't:' + m.id, thumb);
  await putSha(m, sha, file.size);
  state.thumbs.set(m.id, URL.createObjectURL(thumb || file));
  state.project.media.push(m);
  return m;
}
// 보관함의 영상·소리 파일 (type 'video' | 'audio'): 그림판·컷에는 못 쓰고 영상 작업실에서 클립·소리로 써요. 미리보기는 영상의 한 장면, 소리는 파형이에요
export const isAvMedia = m => !!m && (m.type === 'video' || m.type === 'audio');
const avWait = (el, ev, ms) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('열 수 없는 파일이에요.')), ms); el.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true }); el.addEventListener('error', () => { clearTimeout(t); rej(new Error('열 수 없는 파일이에요.')); }, { once: true }); });
async function videoThumb(file) {
  const url = URL.createObjectURL(file), v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await avWait(v, 'loadeddata', 30000); if (!v.videoWidth) throw new Error('열 수 없는 영상이에요.');
    const D = isFinite(v.duration) ? v.duration : 0, at = Math.min(1, D / 3);
    if (at > 0.05) { const p = avWait(v, 'seeked', 8000).catch(() => {}); v.currentTime = at; await p; }
    const k = Math.min(1, 192 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(v.videoWidth * k)); c.height = Math.max(1, Math.round(v.videoHeight * k));
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return { w: v.videoWidth, h: v.videoHeight, dur: +D.toFixed(3), thumb: await new Promise(r => c.toBlob(r, 'image/webp', 0.8)) };
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}
async function audioThumb(file) {
  const c = document.createElement('canvas'); c.width = 192; c.height = 108; const g = c.getContext('2d'); g.fillStyle = '#1d2230'; g.fillRect(0, 0, 192, 108);
  let D = 0, peaks = null;
  try { if (file.size < 80 * 1048576) { const ac = new (window.AudioContext || window.webkitAudioContext)(), b = await ac.decodeAudioData(await file.arrayBuffer()); ac.close(); D = b.duration; const d = b.getChannelData(0), N = 96, st = Math.max(1, Math.floor(d.length / N)); peaks = []; for (let k = 0; k < N; k++) { let m = 0; for (let q = k * st, e = Math.min(d.length, q + st); q < e; q += 16) m = Math.max(m, Math.abs(d[q])); peaks.push(m); } } } catch (_) { peaks = null; }
  if (!D) { const url = URL.createObjectURL(file), a = new Audio(); a.preload = 'metadata'; a.src = url; try { await avWait(a, 'loadedmetadata', 15000); D = isFinite(a.duration) ? a.duration : 0; } finally { a.removeAttribute('src'); URL.revokeObjectURL(url); } if (!D) throw new Error('열 수 없는 소리예요.'); }
  g.fillStyle = '#f0b44c'; const top = Math.max(1e-3, ...(peaks || [0.5]));
  for (let k = 0; k < 96; k++) { const v = peaks ? peaks[k] / top : 0.25 + 0.2 * Math.abs(Math.sin(k * 0.7)), hh = Math.max(2, v * 80); g.fillRect(k * 2, 54 - hh / 2, 1.4, hh); }
  return { w: 0, h: 0, dur: +D.toFixed(3), thumb: await new Promise(r => c.toBlob(r, 'image/webp', 0.85)) };
}
export async function addAvMedia(file, folder = null, kind = 'video', info = {}) {
  const sha = info.hidden ? null : shaOf(file), r = kind === 'audio' ? await audioThumb(file) : await videoThumb(file);
  const m = { id: uid('m'), name: file.name || (kind === 'audio' ? '소리' : '영상'), type: kind, w: r.w, h: r.h, dur: r.dur, size: file.size, folder, meta: false, ...info };
  await idb.put('blobs', m.id, file);
  if (r.thumb) await idb.put('blobs', 't:' + m.id, r.thumb);
  await putSha(m, sha, file.size);
  state.thumbs.set(m.id, URL.createObjectURL(r.thumb || new Blob()));
  state.project.media.push(m);
  return m;
}
// 보관함 그림의 파일을 바꿔요 (NAI 정보 지우기 등). 크기는 그대로라 미리보기는 안 바뀌어요
export async function replaceMediaBlob(id, blob) {
  await idb.put('blobs', id, blob);
  const b = state.bitmaps.get(id); if (b) { b.close && b.close(); state.bitmaps.delete(id); await ensureBitmap(id); }
  const m = state.project.media.find(m => m.id === id); if (m) { m.size = blob.size; delete m.sha; delete m.shaN; }   // 내용이 바뀌었으니 같은 그림 지문도 다시 세요
}

// ---- 폴더: 나무 모양 { id, name, parent } ----
export const folders = () => state.project.folders || (state.project.folders = []);
export const folderById = id => folders().find(f => f.id === id) || null;
export function folderPath(id, sep = '/') { const out = []; for (let f = folderById(id), n = 0; f && n < 50; f = folderById(f.parent), n++) out.unshift(f.name); return out.join(sep); }
export function folderDesc(id) { const out = new Set([id]); let grew = true; while (grew) { grew = false; for (const f of folders()) if (f.parent && out.has(f.parent) && !out.has(f.id)) { out.add(f.id); grew = true; } } return out; }
export function ensureFolder(path, base = null) {
  let parent = base;
  for (const name of String(path || '').split('/').map(x => x.trim()).filter(Boolean)) {
    let f = folders().find(f => f.parent === parent && f.name === name);
    if (!f) { f = { id: uid('f'), name, parent }; folders().push(f); }
    parent = f.id;
  }
  return parent;
}
// 저장 공간이 막혀도 현재 작업을 백업하거나 되돌릴 수 있게, 실패한 PNG는 메모리에 남겨요.
const failedBlobs = new Map();
export const mediaBlob = async id => {
  await blobReady(id);
  return failedBlobs.get(id)?.file || idb.get('blobs', id);
};
// 붓질처럼 손으로 그린 그림: 그린 캔버스를 곧바로 그림으로 쓰고, 파일로 굽고 저장하는 일은 뒤에서 차례로 해요.
// (예전에는 손을 뗄 때마다 PNG로 굽고 다시 풀 때까지 기다려서, 빨리 여러 번 그으면 밀리고 앞의 획이 깜빡였어요)
// 저장이 끝나기 전에 그 그림 파일이 필요한 곳(되돌리기로 다시 읽기, 내보내기, 작업 저장, 백업)은 blobReady·flushBlobs로 기다려요
const pendBlobs = new Map(); let blobQ = Promise.resolve();
export const blobReady = id => pendBlobs.get(id) || Promise.resolve();
export const flushBlobs = async () => { while (pendBlobs.size) await Promise.all([...pendBlobs.values()]); };
function queueBlob(item) {
  const { id, pid, name } = item;
  if (pendBlobs.has(id)) return;
  const job = blobQ = blobQ.then(async () => {
    try {
      if (!item.file) {
        const blob = await new Promise(r => item.canvas.toBlob(r, 'image/png'));
        if (!blob || !blob.size) throw new Error('PNG 변환에 실패했어요.');
        item.file = new File([blob], name, { type: 'image/png' });
        item.canvas = null;
      }
      await idb.put('blobs', id, item.file);
      failedBlobs.delete(id);
      if (state.project.id === pid) {
        const cur = state.project.media.find(x => x.id === id);
        if (cur) cur.size = item.file.size;
      }
    } catch (e) {
      item.error = e?.message || '그림 쓰기 실패';
      failedBlobs.set(id, item);
      return;
    }
    // 미리보기는 다시 만들 수 있어요. 원본 저장 실패와 구분해요.
    try {
      const tb = await new Promise(r => item.thumb.toBlob(r, 'image/webp', 0.8));
      if (tb) await idb.put('blobs', 't:' + id, tb);
    } catch (e) { console.warn('미리보기 저장 실패', e); }
  }).finally(() => pendBlobs.delete(id));
  pendBlobs.set(id, job);
}
export function addMediaFast(canvas, name, info = {}) {
  const m = { id: uid('m'), name: name || '그림', type: 'image', w: canvas.width, h: canvas.height, size: 0, folder: null, ...info };
  // 작은 미리보기는 바로 (레이어 목록에 곧장 보이게)
  const k = Math.min(1, 192 / Math.max(canvas.width, canvas.height)), t = document.createElement('canvas');
  t.width = Math.max(1, Math.round(canvas.width * k)); t.height = Math.max(1, Math.round(canvas.height * k)); t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height);
  try { state.thumbs.set(m.id, t.toDataURL('image/webp', 0.8)); } catch (_) { /* 미리보기 없이 */ }
  state.bitmaps.set(m.id, canvas); state.project.media.push(m);
  // 잠깐 뒤에는 캔버스 대신 굳힌 그림으로 바꿔 둬요 (다른 곳이 여느 그림처럼 다루게)
  createImageBitmap(canvas).then(b => { if (state.bitmaps.get(m.id) === canvas) state.bitmaps.set(m.id, b); else b.close(); }).catch(() => {});
  queueBlob({ id: m.id, name: m.name, pid: state.project.id, canvas, thumb: t });
  return m;
}

// ---- 그림판 ----
export const canvasOf = () => state.project.canvases.find(c => c.id === state.project.activeCanvas) || null;
export const layerOf = () => { const c = canvasOf(); return c ? c.layers.find(l => l.id === state.project.sel) || null : null; };
export function newCanvas(name, w, h) {
  const c = { id: uid('c'), name, w, h, bg: 'transparent', layers: [] };
  state.project.canvases.push(c); state.project.activeCanvas = c.id; state.project.sel = null;
  return c;
}
export function addLayer(c, m) {
  const s = Math.min(1, c.w / m.w, c.h / m.h);
  const l = { id: uid('l'), name: m.name.replace(/\.[a-z0-9]+$/i, ''), mediaId: m.id, x: Math.round((c.w - m.w * s) / 2), y: Math.round((c.h - m.h * s) / 2), scale: s, rot: 0, opacity: 1, visible: true, locked: false };
  c.layers.push(l); state.project.sel = l.id; ensureBitmap(m.id);
  return l;
}
