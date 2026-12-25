// 보관함에서 하는 일: 넣기, 폴더 옮기기, 지우기, 폴더째 꺼내기, NAI 정보 지우기
import { state, commit, emit, onChange, patchMedia, forgetPrompts, addMedia, addAvMedia, isAvMedia, ensureFolder, folders, folderById, folderDesc, folderPath, mediaBlob, replaceMediaBlob, idb } from './store.js';
import { hasMeta, metaQuick, stripMeta, sortItems, byName, extFor, isAvFile, avKind } from './files.js';
import { settings } from './settings.js';
import { naiPrompt } from './naimeta.js';

// 넣을 때 알아 두는 것: NAI 정보가 들었는지(meta), 들었으면 보관함 찾기용으로 줄인 프롬프트(prompt: 태그만, 1500글자까지). addMedia에 바로 넘겨요:
// 파일 머리(글자 칸·EXIF)만으로 모르면 meta는 null이고, addMedia가 미리보기를 만들려고 그림을 풀 때 투명도 끝 비트를 함께 봐요 (그림을 두 번 풀지 않아 수천 장도 빨리).
// 그렇게 알게 된 그림의 프롬프트는 쉬는 틈에 읽어 적어요
export async function fileInfo(file) {
  const meta = await metaQuick(file).catch(() => null), o = { meta };
  if (meta) { const t = await naiPrompt(file).catch(() => null); if (t != null) o.prompt = t; }   // 못 읽었으면 나중에 쉬는 틈에 다시 읽어요
  return o;
}
// 파일 하나를 보관함에 넣어요 (extra = 더 적어 둘 것). 투명도 끝 비트에서 NAI 정보를 알게 된 그림도 프롬프트를 바로 적어요 (넣자마자 찾을 수 있게)
export async function addFile(file, folder, extra = {}) {
  if (isAvFile(file) && !/^image\//.test(file.type || '')) return addAvMedia(file, folder, avKind(file), extra);   // 영상·소리는 미리보기만 만들어 넣어요
  const m = await addMedia(file, folder, { ...await fileInfo(file), ...extra });
  if (m.meta && m.prompt == null) { const t = await naiPrompt(file).catch(() => null); if (t != null) m.prompt = t; }
  return m;
}
// items = [{ file, dir }] → 폴더 모양 그대로 보관함에. onStep(끝난 수, 전체)
// 고른 차례와 상관없이 이름의 숫자 차례로 넣어요 (1, 2, 10). 자동 배치·장면 차례가 이 차례를 따라가요
// how = 보관함에 이미 같은 그림이 있을 때 (ui/dupes.js): 'skip' 한 번 묻고 건너뛰기(보관함에 넣기) | 'reuse' 묻지 않고 있는 그림을 made에 대신 넣기(열기·놓기) | 'off' 보지 않기
export async function importItems(items, base = null, onStep, how = 'reuse') {
  const made = [], failed = []; items = sortItems(items);
  const dup = how === 'off' || !items.length ? null : await import('../ui/dupes.js').then(d => d.askDupes(items, how, base)).catch(() => null);
  const pairs = [], got = new Map();   // 이름만 달라 새로 넣은 같은 그림 [새 그림, 보관함의 그림 | 함께 넣은 앞 그림] (알림에서 '보관함 것 쓰기'·'하나만 남기기'로 바꿀 수 있게)
  for (let i = 0; i < items.length; i++) {
    const { file, dir } = items[i], old = dup && dup.have.get(file);
    if (old) { if (how === 'reuse') made.push(old); }
    else if (dup && dup.self && dup.self.has(file)) { /* 함께 넣는 것과 똑같아서 건너뛰어요 */ }
    else try {
      const m = await addFile(file, ensureFolder(dir, base)); made.push(m); got.set(file, m);
      if (dup && dup.near && dup.near.has(file)) pairs.push([m, dup.near.get(file)]);
    }
    catch (_) { failed.push(file.name); }
    if (onStep) onStep(i + 1, items.length);
  }
  if (dup && dup.twin) for (const [f, k] of dup.twin) if (got.has(f) && got.has(k)) pairs.push([got.get(f), got.get(k)]);   // 함께 넣은 똑같은 것 [뺄 것, 남길 것]
  if (dup) dup.after(pairs);
  return { made, failed, same: dup ? dup.have.size + (dup.self ? dup.self.size : 0) : 0 };
}

export const mediaIn = (fid, deep = true) => { const set = fid ? (deep ? folderDesc(fid) : new Set([fid])) : null; return state.project.media.filter(m => !m.hidden && (set ? set.has(m.folder) : deep || !m.folder)); };

export function moveMedia(ids, to) {
  const p = state.project; let n = 0;
  for (const m of p.media) if (ids.includes(m.id) && (m.folder || null) !== to) { m.folder = to; n++; }
  if (n) commit(to ? `'${folderById(to).name}' 폴더로 옮기기` : '폴더에서 빼기');
  return n;
}
export function moveFolder(id, to) {
  const f = folderById(id); if (!f || id === to || (f.parent || null) === to) return 'same';
  if (to && folderDesc(id).has(to)) return 'inside';
  f.parent = to; commit('폴더 옮기기'); return 'ok';
}
export function newFolder(name, parent = null) { const id = ensureFolder(name.replace(/\//g, ' '), parent); commit('새 폴더'); return id; }
export function renameFolder(id, name) { const f = folderById(id); if (f && name.trim()) { f.name = name.replace(/\//g, ' ').trim(); commit('폴더 이름 바꾸기'); } }
// 폴더만 지우고 안에 있던 그림과 폴더는 한 칸 위로
export function deleteFolder(id) {
  const p = state.project, f = folderById(id); if (!f) return;
  const up = f.parent || null;
  p.media.forEach(m => { if (m.folder === id) m.folder = up; });
  folders().forEach(x => { if (x.parent === id) x.parent = up; });
  p.folders = folders().filter(x => x.id !== id); commit('폴더 지우기');
}
// 그림이 쓰이는 곳: 그림판 레이어, 컷(바탕 그림·겹친 그림), 스티커(자동 흰칠 포함), 영상 장면(움직임 장면의 장까지), 장면 위에 얹은 그림,
// 움직임 장면의 원본(캐릭터 움직이기로 다시 고칠 때 여는 그림). f(그림 id, 어디, 그것)
function eachUse(f) {
  const p = state.project;
  for (const c of p.canvases || []) for (const l of c.layers || []) f(l.mediaId, 'layers', l);
  for (const pg of p.pages || []) for (const e of pg.els || []) { if (e.mediaId) f(e.mediaId, e.type === 'pic' ? 'pics' : 'cuts', e); for (const l of e.layers || []) f(l.mediaId, 'cuts', e); }
  for (const s of p.sequences || []) {
    for (const x of s.scenes || []) { if (x.mediaId) f(x.mediaId, 'scenes', x); for (const id of x.seq || []) f(id, 'frames', x); if (x.rig && typeof x.rig.src === 'string') f(x.rig.src, 'rigs', x); }
    for (const o of s.overs || []) if (o.mediaId) f(o.mediaId, 'overs', o);
  }
}
// 어디에든 쓰이는 그림 id들 (보관함의 '사용 중' 표시, '안 쓰는 그림' 거르기)
export function usedIds() { const s = new Set(); eachUse(id => id && s.add(id)); return s; }
// 작업 밖에서 그림을 가리키는 것 (일괄 처리의 '내 방법'): f(그림 id Set) → { 칸: 수 }
// keep() = 보관함에서만 빼도 감춰서 남겨 둘 그림 id들 (이 작업의 그림 목록에서 찾아 쓰는 것)
const outside = [];
export const useOutside = (f, keep) => { outside.push({ f, keep }); };
// 일괄 처리의 '내 방법'과 담아 둔 그림판: 위 레이어로 올린 그림(로고 등). 보관함에서 빼도 그 방법에서는 계속 써요 (그림 파일을 지우지 않고 남겨 둬요)
// 글로 바꾼 방법 안의 따옴표 글자를 한 번 훑어서 찾아요 (그림 수천 장을 한꺼번에 빼도 방법마다 한 번만)
const has = (o, set) => { if (!o || !set.size) return false; for (const x of JSON.stringify(o).matchAll(/"([^"\\]*(?:\\.[^"\\]*)*)"/g)) if (set.has(x[1])) return true; return false; };
useOutside(set => ({ recipes: (settings.get('batchRecipes') || []).filter(r => has(r, set)).length, snap: has((settings.get('batch') || {}).snap, set) ? 1 : 0 }));
const KEYS = ['layers', 'cuts', 'pics', 'scenes', 'overs', 'rigs'];
const outUses = set => { const u = {}; for (const { f } of outside) { try { for (const [k, v] of Object.entries(f(set) || {})) u[k] = (u[k] || 0) + (+v || 0); } catch (_) { /* 세지 못한 곳은 빼요 */ } } return u; };
const outKeep = () => { const s = new Set(); for (const { keep } of outside) { try { for (const id of (keep && keep()) || []) s.add(id); } catch (_) { /* 못 읽은 곳은 빼요 */ } } return s; };
// 고른 그림들이 쓰이는 곳의 수 { layers, cuts, pics, scenes(움직임 장면 포함), frames(그 가운데 움직임 장면), overs, rigs, recipes, snap, n(모두), inside(이 작업 안) }.
// 컷·장면 하나에 여러 번 쓰여도 하나로 세요
export function mediaUses(ids) {
  const set = new Set(ids), seen = Object.fromEntries([...KEYS, 'frames'].map(k => [k, new Set()]));
  eachUse((id, k, o) => { if (set.has(id)) seen[k].add(o); });
  seen.frames.forEach(x => seen.scenes.add(x));
  const u = { ...Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.size])), ...outUses(set) };
  u.inside = KEYS.reduce((a, k) => a + u[k], 0); u.n = u.inside + (u.recipes || 0) + (u.snap || 0); return u;
}
const USE_TEXT = [['layers', '그림판 레이어'], ['cuts', '컷'], ['pics', '스티커'], ['scenes', '영상 장면'], ['overs', '장면 위에 얹은 그림'], ['rigs', '움직임 장면의 원본'], ['recipes', "일괄 처리 '내 방법'"], ['snap', '일괄 처리에 담아 둔 그림판']];
export const useText = u => USE_TEXT.filter(([k]) => u[k]).map(([k, t]) => (k === 'snap' ? t : `${t} ${u[k]}개`)).join(', ');
// 보관함에서 빼기 창의 풀이: 쓰는 곳에서도 지우면 무엇이 어떻게 되는지 (쓰는 곳에 맞춰서만)
const eun = w => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 ? '은' : '는'; };   // 받침이 있으면 '은'
export function useHow(u) {
  const gone = [u.layers && '레이어', u.pics && '스티커', u.scenes > u.frames && '장면', u.overs && '얹은 그림'].filter(Boolean);
  // [이어 쓸 때, 끝낼 때]
  const out = [gone.length && [`${gone.join('·')}${eun(gone.at(-1))} 빠지고`, `${gone.join('·')}${eun(gone.at(-1))} 빠져요`], u.cuts && ['컷은 그림 없는 빈 컷이 되고', '컷은 그림 없는 빈 컷이 돼요'],
    u.frames && ['움직임 장면에서는 그 장만 빠지고', '움직임 장면에서는 그 장만 빠져요']].filter(Boolean);
  const keep = [u.rigs && '움직임 장면은 원본이 없어도 그대로 움직여요', (u.recipes || u.snap) && '일괄 처리 방법은 어느 쪽이든 그 그림을 그대로 써요'].filter(Boolean);
  return [out.length && `쓰는 곳에서도 지우면 ${[...out.slice(0, -1).map(x => x[0]), out.at(-1)[1]].join(', ')}.`, ...keep.map(t => t + '.')].filter(Boolean).join(' ');
}
export const layersUsing = ids => mediaUses(ids).layers;
// 보관함 목록에서만 감춰도 남겨 둬야 하는 그림: 이 작업에서 쓰는 것
const keptIds = () => { const s = usedIds(); outKeep().forEach(id => s.add(id)); return s; };
// ids 가운데 이 작업에서 쓰는 그림 (빼기 창의 'N장 가운데 K장'. 한 번에 세어서 수천 장이어도 빨라요)
export const usedAmong = ids => { const s = keptIds(); return ids.filter(id => s.has(id)); };
// 움직임 장면의 장 길이 목록과 전체 길이
const seqDurs = x => (Array.isArray(x.sd) ? x.sd : x.seq.map(() => x.sd || 0.1)), seqLen = x => seqDurs(x).reduce((a, d) => a + d, 0);
// 보관함에서 빼기. how = 'all': 쓰는 곳에서도 지워요(레이어·스티커·장면·얹은 그림은 빠지고, 움직임 장면은 그 장만 빠지고, 컷은 빈 컷으로 남아요)
// how = 'keep': 쓰는 곳은 그대로 두고 보관함 목록에서만 감춰요(안 쓰게 되면 '안 쓰는 그림 정리'가 지워요)
export function removeMedia(ids, how = 'all') {
  const p = state.project, set = new Set(ids), used = how === 'keep' ? keptIds() : null;
  if (used) { p.media.forEach(m => { if (set.has(m.id) && used.has(m.id)) m.hidden = true; }); p.media = p.media.filter(m => !set.has(m.id) || used.has(m.id)); }
  else {
    p.media = p.media.filter(m => !set.has(m.id));
    p.canvases.forEach(c => { c.layers = c.layers.filter(l => !set.has(l.mediaId)); });
    for (const pg of p.pages || []) {
      pg.els = pg.els.filter(e => !(e.type === 'pic' && set.has(e.mediaId)));
      for (const e of pg.els) { if (e.layers) e.layers = e.layers.filter(l => !set.has(l.mediaId)); if (set.has(e.mediaId)) { const L = e.layers && e.layers.shift(); Object.assign(e, L ? { mediaId: L.mediaId, ix: L.ix || 0, iy: L.iy || 0, is: L.is || 1 } : { mediaId: null }); } }   // 바탕 그림이 빠지면 겹친 그림이 바탕이 돼요
    }
    for (const s of p.sequences || []) {
      s.scenes = (s.scenes || []).filter(x => x.clip || !set.has(x.mediaId));
      for (const x of s.scenes) {   // 움직임 장면(묶은 움짤 등)에서는 그 장만 빼요. 되풀이하지 않는 장면은 남은 장 길이에 맞춰요
        if (!x.seq || !x.seq.some(id => set.has(id))) continue;
        const k = x.seq.map(id => !set.has(id)); if (Array.isArray(x.sd)) x.sd = x.sd.filter((_, i) => k[i]); x.seq = x.seq.filter((_, i) => k[i]);
        if (x.seq.length && !x.loop) { const L = seqLen(x); if (x.from) x.from = Math.min(x.from, Math.max(0, L - 0.02)); x.dur = Math.max(0.02, Math.min(x.dur, L - (x.from || 0))); }
      }
      s.scenes = s.scenes.filter(x => !x.seq || x.seq.length);
      if (s.overs) s.overs = s.overs.filter(o => !set.has(o.mediaId));
    }
  }
  if (p.sel && !p.canvases.some(c => c.layers.some(l => l.id === p.sel))) p.sel = null;
  commit(ids.length > 1 ? `그림 ${ids.length}장 빼기` : '그림 빼기', used ? null : { whole: true });   // whole = 그림판·컷·장면에 걸친 한 일: 어느 작업실에서든 Ctrl+Z 한 번에 모두 돌아와요
}
// 그림 이름 바꾸기: 확장자를 안 적으면 원래 것을 붙여요
export function renameMedia(id, name) {
  const m = state.project.media.find(x => x.id === id), n = String(name || '').replace(/[\\/]/g, ' ').trim(); if (!m || !n || n === m.name) return false;
  // 그림 확장자(.png 등)를 적었을 때만 그대로 둬요. 'ep1.25'처럼 점 뒤가 숫자인 이름에도 원래 확장자를 붙여요
  const ext = (m.name.match(/\.[a-z0-9]+$/i) || [''])[0]; m.name = /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(n) ? n : n + ext; commit('그림 이름 바꾸기'); return true;
}
// 보관함 차례 바꾸기: name 이름(숫자 차례), time 넣은 차례, size 큰 그림부터
const bornOf = id => parseInt(String(id).slice(1, 9), 36) || 0;   // 그림 id 앞부분이 넣은 때예요
export function sortMedia(how) {
  const p = state.project, key = { name: (a, b) => byName(a.name, b.name), time: (a, b) => bornOf(a.id) - bornOf(b.id), size: (a, b) => b.w * b.h - a.w * a.h }[how]; if (!key) return;
  const next = [...p.media].sort(key); if (next.every((m, i) => m === p.media[i])) return false;
  p.media = next; commit({ name: '보관함 이름 차례로', time: '보관함 넣은 차례로', size: '보관함 큰 그림부터' }[how]); return true;
}

// 꺼낼 파일 목록: 폴더 모양을 이름에 담아요 ('캐릭터A/표정/01.png'). fid가 있으면 그 폴더를 맨 위로.
// strip(지우고 저장)이면 'NAI 정보 있음' 표시와 상관없이 모든 그림을 살펴 지워요 (표시가 늦거나 빠진 그림도 프롬프트가 새지 않게)
export async function collectFiles(list, { strip = true, root = null, onStep } = {}) {
  const out = [], rootPath = root ? folderPath(folderById(root).parent) : '';
  for (let i = 0; i < list.length; i++) {
    const m = list[i]; let blob = await mediaBlob(m.id), name = m.name; if (!blob) continue;
    if (strip) { blob = await stripMeta(blob); name = extFor(name, blob.type); }
    let dir = folderPath(m.folder);
    if (rootPath && dir.startsWith(rootPath + '/')) dir = dir.slice(rootPath.length + 1);
    out.push({ name: (dir ? dir + '/' : '') + name, blob });
    if (onStep) onStep(i + 1, list.length);
  }
  return out;
}

// ---- 'NAI 정보 있음' 다시 살펴보기 ----
// 예전 판은 PNG 글자 칸만 보고 표시해서, 글자 칸 없이 투명도 끝 비트에만 정보가 숨은 그림(다른 프로그램을 거친 NAI 그림)을 놓쳤어요.
// 그런 작업(metaV가 2가 아닌 작업)을 열면 쉬는 틈에 조금씩 다시 살펴서 표시를 고쳐요. 표시는 되돌리기 기록에도 함께 고쳐져서 사라지지 않아요
// 살펴본 결과는 그림 id마다 기억해요 (복제한 작업도 같은 파일을 쓰니 그 작업을 열 때 다시 풀지 않고 결과를 그대로 써요).
// 찾은 표시는 몇십 장씩 모아 한 번에 고쳐요 (그림이 수천 장이어도 한 장마다 보관함을 다시 그리지 않게)
const seen = new Map();   // 그림 id → NAI 정보가 들었는지 (이번에 켠 동안)
const metaOf = async id => { if (!seen.has(id) && isAvMedia(state.project.media.find(x => x.id === id))) seen.set(id, false); if (!seen.has(id)) { const b = await mediaBlob(id).catch(() => null); seen.set(id, !!(b && await hasMeta(b).catch(() => false))); } return seen.get(id); };
export const metaChecked = () => state.project.metaV === 2;
// 보관함에 보이는 그림을 모두 살펴봤는지 (숨긴 그림은 보관함에서 꺼내 저장하지 않아요. 내보낼 때는 늘 지워요)
const allSeen = () => state.project.media.every(m => m.meta || m.hidden || isAvMedia(m) || seen.has(m.id));
const idle = ms => new Promise(r => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: ms }) : setTimeout(r, 30)));
// list 가운데 아직 살펴보지 않은 그림을 지금 살펴요 (저장 창·NAI 정보 지우기 앞에서). onStep(끝난 수, 전체). 결과: 새로 찾은 장 수
export async function checkMeta(list, onStep) {
  if (metaChecked()) return 0;
  const pid = state.project.id, todo = list.filter(m => !m.meta), got = new Map();
  for (let i = 0; i < todo.length; i++) {
    if (await metaOf(todo[i].id)) got.set(todo[i].id, { meta: true });
    if (onStep) onStep(i + 1, todo.length);
  }
  if (state.project.id !== pid) return 0;   // 그사이 다른 작업을 열었으면 그 작업은 열 때 따로 살펴요
  if (got.size) patchMedia(got);
  if (!metaChecked() && allSeen()) patchMedia(null, { metaV: 2 });
  return got.size;
}
// 작업을 열면(옛 작업만) 쉬는 틈에 한 장씩 살펴요. 다른 작업으로 바꾸면 그만두고, 돌아오면 이어서 해요
let scanning = null;
onChange(() => {
  const p = state.project; if (!p || metaChecked() || scanning === p.id || !p.media.length) return;
  const id = scanning = p.id, got = new Map(); let t = Date.now();
  const flush = () => { if (got.size && state.project.id === id) patchMedia(new Map(got)); got.clear(); t = Date.now(); };
  (async () => {
    for (const mid of p.media.filter(m => !m.hidden && !m.meta).map(m => m.id)) {
      if (state.project.id !== id || metaChecked()) break;
      if (!seen.has(mid)) await idle(400);
      const m = state.project.id === id && state.project.media.find(x => x.id === mid); if (!m || m.meta) continue;
      if (await metaOf(mid)) got.set(mid, { meta: true });
      if (got.size >= 40 || (got.size && Date.now() - t > 1500)) flush();
    }
    flush();
    if (state.project.id === id && !metaChecked() && allSeen()) patchMedia(null, { metaV: 2 });   // 다 봤으면 이 작업은 다 살펴본 것으로
  })().catch(() => {}).finally(() => { if (scanning === id) scanning = null; });
});

// 보관함에 든 파일 자체에서 NAI 정보를 지워요 (되돌리기로는 돌아오지 않아요)
// 다른 작업(복제한 작업 등)도 함께 쓰는 그림 id: 그 파일을 바꾸면 그 작업의 그림도 같이 바뀌어요
export async function sharedIds(ids) { const want = new Set(ids), out = new Set(); if (!want.size) return out; for (const p of await idb.all('projects')) if (p.id !== state.project.id) for (const m of p.media || []) if (want.has(m.id)) out.add(m.id); return out; }
// 파일이 바뀌는 일이라 되돌리기 기록에도 'NAI 정보 없음'과 새 크기를 함께 고쳐요 (되돌려도 다시 '있음'으로 보이지 않게).
// 찾기용으로 적어 둔 프롬프트도 지워요: 이 작업, 되돌리기 기록, 그 그림을 함께 쓰는 다른 작업까지 (지운 뒤에 작업 파일에 프롬프트가 남지 않게)
export async function stripMedia(list, onStep) {
  let n = 0; const got = new Map(), fixed = new Map(), flush = () => { patchMedia(new Map(got)); got.clear(); };   // 20장마다 한 번에 고쳐요 (수천 장이어도 빨리). fixed = 파일을 바꾼 그림 (같은 파일을 쓰는 다른 작업에도 알려요)
  try {
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (m.meta) { const b = await mediaBlob(m.id); if (b) { const nb = await stripMeta(b); await replaceMediaBlob(m.id, nb); seen.set(m.id, false); fixed.set(m.id, { size: nb.size }); got.set(m.id, { meta: false, prompt: undefined, size: nb.size, ...(nb.type !== b.type ? { name: extFor(m.name, nb.type) } : {}) }); n++; } }
      else if (m.prompt != null) got.set(m.id, { prompt: undefined });
      if (got.size >= 20) flush();
      if (onStep) onStep(i + 1, list.length);
    }
  } finally { flush(); await forgetPrompts(list.map(m => m.id), fixed).catch(() => {}); }
  return n;
}

// ---- 보관함 찾기용 짧은 프롬프트 (m.prompt) ----
// 넣을 때 적어 두지 못한 그림(예전 작업, 다른 곳에서 받은 그림, 나중에 'NAI 정보 있음'이 된 그림)은 쉬는 틈에 몇 장씩 읽어 적어요.
// 다른 작업으로 바꾸면 그만두고, 돌아오면 이어서 해요. 남은 장 수는 보관함 찾기 줄에 보여요
const askedP = new Set(); let pScan = null, pLeft = 0;
const needP = m => m.meta && !m.hidden && m.prompt == null && !askedP.has(m.id);
export const promptsLeft = () => pLeft;
onChange(() => {
  const p = state.project; if (!p || pScan === p.id || !p.media.some(needP)) return;
  const id = pScan = p.id, todo = p.media.filter(needP).map(m => m.id), got = new Map();
  const flush = () => { if (got.size && state.project.id === id) patchMedia(new Map(got)); else got.forEach((_, k) => askedP.delete(k)); got.clear(); };
  (async () => {
    let t = Date.now(); pLeft = todo.length;
    for (const mid of todo) {
      if (state.project.id !== id) break;
      askedP.add(mid);
      await new Promise(r => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 300 }) : setTimeout(r, 20)));
      const m = state.project.id === id && state.project.media.find(x => x.id === mid);
      if (m && m.meta && m.prompt == null) { const b = await mediaBlob(mid).catch(() => null), t2 = b ? await naiPrompt(b).catch(() => null) : null; if (t2 != null) got.set(mid, { prompt: t2 }); }
      pLeft--;
      if (got.size >= 40 || (got.size && Date.now() - t > 1200)) { flush(); t = Date.now(); }
    }
  })().catch(() => {}).finally(() => { flush(); pLeft = 0; if (pScan === id) pScan = null; if (state.project.id === id && state.project.media.some(needP)) setTimeout(emit, 0); });   // 하던 사이 새로 생긴 그림도 이어서 읽게 한 번 더 깨워요
});
