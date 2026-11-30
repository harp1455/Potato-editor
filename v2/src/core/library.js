// 보관함에서 하는 일: 넣기, 폴더 옮기기, 지우기, 폴더째 꺼내기, NAI 정보 지우기
import { state, commit, onChange, patchMedia, addMedia, ensureFolder, folders, folderById, folderDesc, folderPath, mediaBlob, replaceMediaBlob, idb } from './store.js';
import { hasMeta, stripMeta, sortItems, byName, extFor } from './files.js';

// items = [{ file, dir }] → 폴더 모양 그대로 보관함에. onStep(끝난 수, 전체)
// 고른 차례와 상관없이 이름의 숫자 차례로 넣어요 (1, 2, 10). 자동 배치·장면 차례가 이 차례를 따라가요
export async function importItems(items, base = null, onStep) {
  const made = [], failed = []; items = sortItems(items);
  for (let i = 0; i < items.length; i++) {
    const { file, dir } = items[i];
    try { made.push(await addMedia(file, ensureFolder(dir, base), { meta: await hasMeta(file) })); }
    catch (_) { failed.push(file.name); }
    if (onStep) onStep(i + 1, items.length);
  }
  return { made, failed };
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
// 그림이 쓰이는 곳: 그림판 레이어, 컷(바탕 그림·겹친 그림), 스티커, 영상 장면, 장면 위에 얹은 그림. f(그림 id, 어디, 그것)
function eachUse(f) {
  const p = state.project;
  for (const c of p.canvases || []) for (const l of c.layers || []) f(l.mediaId, 'layers', l);
  for (const pg of p.pages || []) for (const e of pg.els || []) { if (e.mediaId) f(e.mediaId, e.type === 'pic' ? 'pics' : 'cuts', e); for (const l of e.layers || []) f(l.mediaId, 'cuts', e); }
  for (const s of p.sequences || []) { for (const x of s.scenes || []) f(x.mediaId, 'scenes', x); for (const o of s.overs || []) f(o.mediaId, 'overs', o); }
}
// 어디에든 쓰이는 그림 id들 (보관함의 '사용 중' 표시)
export function usedIds() { const s = new Set(); eachUse(id => id && s.add(id)); return s; }
// 고른 그림들이 쓰이는 곳의 수 { layers, cuts, pics, scenes, overs, n }. 컷 하나에 여러 번 쓰여도 하나로 세요
export function mediaUses(ids) {
  const set = new Set(ids), seen = { layers: new Set(), cuts: new Set(), pics: new Set(), scenes: new Set(), overs: new Set() };
  eachUse((id, k, o) => { if (set.has(id)) seen[k].add(o); });
  const u = Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.size]));
  u.n = u.layers + u.cuts + u.pics + u.scenes + u.overs; return u;
}
export const useText = u => [['layers', '그림판 레이어'], ['cuts', '컷'], ['pics', '스티커'], ['scenes', '영상 장면'], ['overs', '장면 위에 얹은 그림']].filter(([k]) => u[k]).map(([k, t]) => `${t} ${u[k]}개`).join(', ');
export const layersUsing = ids => mediaUses(ids).layers;
// 보관함에서 빼기. how = 'all': 쓰는 곳에서도 지워요(레이어·스티커·장면·얹은 그림은 빠지고, 컷은 빈 컷으로 남아요)
// how = 'keep': 쓰는 곳은 그대로 두고 보관함 목록에서만 감춰요(안 쓰게 되면 '안 쓰는 그림 정리'가 지워요)
export function removeMedia(ids, how = 'all') {
  const p = state.project, set = new Set(ids), used = how === 'keep' ? usedIds() : null;
  if (used) { p.media.forEach(m => { if (set.has(m.id) && used.has(m.id)) m.hidden = true; }); p.media = p.media.filter(m => !set.has(m.id) || used.has(m.id)); }
  else {
    p.media = p.media.filter(m => !set.has(m.id));
    p.canvases.forEach(c => { c.layers = c.layers.filter(l => !set.has(l.mediaId)); });
    for (const pg of p.pages || []) {
      pg.els = pg.els.filter(e => !(e.type === 'pic' && set.has(e.mediaId)));
      for (const e of pg.els) { if (e.layers) e.layers = e.layers.filter(l => !set.has(l.mediaId)); if (set.has(e.mediaId)) { const L = e.layers && e.layers.shift(); Object.assign(e, L ? { mediaId: L.mediaId, ix: L.ix || 0, iy: L.iy || 0, is: L.is || 1 } : { mediaId: null }); } }   // 바탕 그림이 빠지면 겹친 그림이 바탕이 돼요
    }
    for (const s of p.sequences || []) { s.scenes = (s.scenes || []).filter(x => x.clip || !set.has(x.mediaId)); if (s.overs) s.overs = s.overs.filter(o => !set.has(o.mediaId)); }
  }
  if (p.sel && !p.canvases.some(c => c.layers.some(l => l.id === p.sel))) p.sel = null;
  commit(ids.length > 1 ? `그림 ${ids.length}장 빼기` : '그림 빼기');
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
const seen = new Set();   // 이번에 켠 동안 다시 살펴본 그림 id
export const metaChecked = () => state.project.metaV === 2;
// list 가운데 아직 살펴보지 않은 그림을 지금 살펴요 (저장 창·NAI 정보 지우기 앞에서). onStep(끝난 수, 전체). 결과: 새로 찾은 장 수
export async function checkMeta(list, onStep) {
  if (metaChecked()) return 0;
  const todo = list.filter(m => !m.meta && !seen.has(m.id)); let n = 0;
  for (let i = 0; i < todo.length; i++) {
    const m = todo[i]; seen.add(m.id);
    const b = await mediaBlob(m.id).catch(() => null);
    if (b && await hasMeta(b).catch(() => false)) { patchMedia(m.id, { meta: true }); n++; }
    if (onStep) onStep(i + 1, todo.length);
  }
  if (state.project.media.every(m => m.meta || m.hidden || seen.has(m.id))) patchMedia(null, { metaV: 2 });
  return n;
}
// 작업을 열면(옛 작업만) 뒤에서 한 장씩 살펴요. 다른 작업으로 바꾸면 그만두고, 돌아오면 이어서 해요
let scanning = null;
onChange(() => {
  const p = state.project; if (!p || metaChecked() || scanning === p.id || !p.media.length) return;
  const id = scanning = p.id;
  (async () => {
    for (const m of [...p.media]) {
      if (state.project.id !== id || metaChecked()) break;
      if (m.hidden || m.meta || seen.has(m.id)) continue;
      await new Promise(r => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 400 }) : setTimeout(r, 30)));
      if (state.project.id === id) await checkMeta([state.project.media.find(x => x.id === m.id) || m]);
    }
    if (state.project.id === id) await checkMeta([]);   // 다 봤으면 이 작업은 다 살펴본 것으로
    if (scanning === id) scanning = null;
  })().catch(() => { scanning = null; });
});

// 보관함에 든 파일 자체에서 NAI 정보를 지워요 (되돌리기로는 돌아오지 않아요)
// 다른 작업(복제한 작업 등)도 함께 쓰는 그림 id: 그 파일을 바꾸면 그 작업의 그림도 같이 바뀌어요
export async function sharedIds(ids) { const want = new Set(ids), out = new Set(); if (!want.size) return out; for (const p of await idb.all('projects')) if (p.id !== state.project.id) for (const m of p.media || []) if (want.has(m.id)) out.add(m.id); return out; }
// 파일이 바뀌는 일이라 되돌리기 기록에도 'NAI 정보 없음'과 새 크기를 함께 고쳐요 (되돌려도 다시 '있음'으로 보이지 않게)
export async function stripMedia(list, onStep) {
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (m.meta) { const b = await mediaBlob(m.id); if (b) { const nb = await stripMeta(b); await replaceMediaBlob(m.id, nb); patchMedia(m.id, { meta: false, size: nb.size, ...(nb.type !== b.type ? { name: extFor(m.name, nb.type) } : {}) }); n++; } }
    if (onStep) onStep(i + 1, list.length);
  }
  return n;
}
