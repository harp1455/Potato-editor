// 다른 프로그램과 잇기 (NAIS3 등): 그 프로그램의 저장 폴더를 지켜보다가 새 그림을 보관함으로 가져오고,
// 반대로 지금 그림을 '보낼 폴더'에 PNG로 내보내요. 프로그램 안쪽을 건드리지 않고 폴더만 같이 써요.
import { state, idb, emit, commit, ensureFolder, canvasOf, layerOf, withProject, mediaBlob } from './store.js';
import { settings } from './settings.js';
import { byName, canvasBlob, pngText, withPngText } from './files.js';
import { addFile } from './library.js';
import { toast } from '../ui/overlay.js';

const L = { dir: null, out: null, seen: new Set(), timer: 0, busy: false, on: false, got: 0, resume: false, fresh: [] };
// 설치판(Tauri)은 폴더를 길(path)로 다뤄요. 폴더 고르는 창에서 고른 폴더만 읽고 쓸 수 있어서, 편집기를 새로 켠 뒤 처음 한 번은 폴더를 다시 확인해요
const app = () => { const T = window.__TAURI__; return T && T.dialog && T.fs && T.path ? T : null; };
const base = p => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop();
// resume: 지난번에 지켜보다가 껐어요(편집기를 닫음). 한 번 눌러 이어서 지켜봐요. fresh: 이번에 켠 뒤 들어온 그림 id들
export const linkState = () => ({ on: L.on, name: app() ? base(L.path || settings.get('linkPath')) : L.dir ? L.dir.name : (settings.get('linkName') || ''), out: app() ? base(L.outPath || settings.get('linkOutPath')) : L.out ? L.out.name : (settings.get('linkOutName') || ''), got: L.got, can: !!app() || !!window.showDirectoryPicker, resume: !L.on && L.resume, fresh: L.fresh });
// 가져온 그림을 넣을 보관함 폴더: 'NAIS3에서 온 그림'(설정에서 이름을 바꿀 수 있어요), 날짜별로 고르면 그 안의 '2026-11-29' 같은 폴더
const day = () => { const d = new Date(), p2 = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const inFolder = () => ensureFolder((settings.get('linkFolder') || 'NAIS3에서 온 그림').replace(/\//g, ' ') + (settings.get('linkInto') === 'date' ? '/' + day() : ''));
async function listPicsApp(T, dir, depth = 2, rel = '') {
  const out = [];
  for (const e of await T.fs.readDir(dir)) { const p = await T.path.join(dir, e.name); if (e.isFile && isPic(e.name)) out.push({ key: rel + e.name, path: p, name: e.name }); else if (e.isDirectory && depth > 0) out.push(...await listPicsApp(T, p, depth - 1, rel + e.name + '/')); }
  return out;
}
async function tickApp(T) {
  const fresh = (await listPicsApp(T, L.path)).filter(p => !L.seen.has(p.key)).sort(keyOrder); if (!fresh.length) return [];
  const folder = inFolder(), added = [];
  for (const p of fresh) {
    try { const st = await T.fs.stat(p.path); if (st.mtime && Date.now() - new Date(st.mtime).getTime() < 700) continue; } catch (_) { /* 시각을 못 읽어도 가져와요 */ }
    L.seen.add(p.key);
    try { const u = await T.fs.readFile(p.path), ext = p.name.split('.').pop().toLowerCase(); const f = new File([u], p.name, { type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext) }); added.push(await addFile(f, folder, { fresh: 1 })); } catch (_) { /* 깨진 파일은 건너뜀 */ }
  }
  return added;
}
const isPic = n => /\.(png|webp|jpe?g)$/i.test(n);
// 한 번에 여러 장이 들어오면 이름의 숫자 차례로 넣어요 (폴더 읽는 차례는 그때그때 달라요). key = '2026-11/그림 10.png'
const keyOrder = (a, b) => { const A = a.key.split('/'), B = b.key.split('/'); for (let i = 0; i < Math.min(A.length, B.length) - 1; i++) { const c = byName(A[i], B[i]); if (c) return c; } return A.length - B.length || byName(A.at(-1), B.at(-1)); };
// 폴더 안의 그림 파일들 (하위 폴더 두 단계까지: NAIS3의 '2026-11' 같은 달 폴더)
async function listPics(dir, depth = 2, path = '') {
  const out = [];
  for await (const [name, hnd] of dir.entries()) {
    if (hnd.kind === 'file' && isPic(name)) out.push({ key: path + name, hnd });
    else if (hnd.kind === 'directory' && depth > 0) out.push(...await listPics(hnd, depth - 1, path + name + '/'));
  }
  return out;
}
async function allow(h, mode) { if (!h) return false; const o = { mode }; return (await h.queryPermission(o)) === 'granted' || (await h.requestPermission(o)) === 'granted'; }

// 가져오기는 작업 바꾸기와 한 줄로 차례차례 해요 (바꾸는 사이에 넣은 그림이 떠나는 작업에 들어가 사라지지 않게)
async function tick() {
  if (!L.on || L.busy || !(L.dir || L.path)) return; L.busy = true;
  try { await withProject(state.project.id, tick0); } finally { L.busy = false; }
}
async function tick0() {
  const t0 = Date.now();
  try {
    const T = app(), added = T ? await tickApp(T) : [];
    const fresh = T ? [] : (await listPics(L.dir)).filter(p => !L.seen.has(p.key)).sort(keyOrder); if (!T && !fresh.length) return;
    const folder = T ? null : inFolder();
    for (const p of fresh) {
      const f = await p.hnd.getFile(); if (Date.now() - f.lastModified < 700) continue;   // 아직 쓰는 중일 수 있어요. 다음 번에
      L.seen.add(p.key);
      try { added.push(await addFile(f, folder, { fresh: 1 })); } catch (_) { /* 그림이 아니거나 깨진 파일은 건너뜀 */ }
    }
    if (!added.length) return;
    settings.set('linkAt', t0);   // 여기까지 봤어요. 다음에 켤 때 이보다 나중에 생긴 그림은 닫혀 있던 동안 생긴 것이에요
    L.got += added.length; L.fresh = [...added.map(m => m.id), ...L.fresh].slice(0, 50);
    const put = settings.get('linkToCanvas') ? await placeHere(added.map(m => m.id)) : '';
    commit(`가져오기: 그림 ${added.length}장`); toast(`${linkState().name}에서 새 그림 ${added.length}장을 보관함에 넣었어요.${put}`);
    flash(added.map(m => m.id));
  } catch (e) { halt(); L.resume = true; toast('지켜보던 폴더를 읽지 못해서 멈췄어요. 상태 줄의 NAIS3를 눌러 다시 켜 주세요.', 'err'); }
}
// 가져온 그림을 지금 작업실에 바로 놓기: 이미지 작업실은 지금 그림판에 레이어로, 컷 작업실은 고른 컷에(없으면 새 컷으로). 놓은 곳을 알려 주는 글을 돌려줘요
async function placeHere(ids) {
  const room = settings.get('room');
  if (room === 'cut') { const { placeInCut } = await import('../rooms/cut.js'); return placeInCut(ids) ? ' 지금 페이지에도 놓았어요.' : ''; }
  if ((room === 'image' || room === 'character') && canvasOf()) { const { placeMedia } = await import('../rooms/image.js'); for (const id of ids) placeMedia(id); return ' 지금 그림판에도 올렸어요.'; }
  return '';
}
// 보관함에서 새로 들어온 그림을 보이게 해요: 접힌 폴더를 펴고 그 자리로 굴리고 잠깐 빛나요 (보관함을 만지는 중이면 굴리지 않고, 초점도 옮기지 않아요)
const flash = ids => import('../ui/bin.js').then(b => b.showNew(ids)).catch(() => {});
// 지켜보기 시작: pick = 폴더를 새로 고름. 이미 있는 그림은 가져오지 않고, 켠 뒤에 생기는 그림만 가져와요
// resume = 지난번에 지켜보던 폴더를 이어서 (상태 줄의 '이어서 지켜보기'): 닫혀 있던 동안 생긴 그림도 가져와요
export async function startWatch(pick, resume) {
  const T = app();
  if (T) {
    try {
      if (pick || !L.path) { const d = await T.dialog.open({ directory: true, recursive: true, defaultPath: settings.get('linkPath') || undefined, title: 'NAIS3의 메인 저장 폴더 고르기' }); if (!d) return false; L.path = d; settings.set('linkPath', d); }
      const r = await seenOf(await listPicsApp(T, L.path), mtimeApp(T), resume && !pick); L.seen = r.seen; begin();
      toast(resume && !pick ? `'${base(L.path)}' 폴더를 다시 지켜봐요.${lateText(r)}` : `'${base(L.path)}' 폴더를 지켜보기 시작했어요. 이제부터 새로 생기는 그림이 보관함에 들어와요.`); return true;
    } catch (e) { toast('폴더를 읽지 못했어요. (' + String((e && e.message) || e).slice(0, 80) + ')', 'err'); return false; }
  }
  if (!window.showDirectoryPicker) { toast('이 브라우저에서는 폴더를 지켜볼 수 없어요. 설치판이나 크롬·엣지에서 써 주세요.', 'err'); return false; }
  try {
    if (pick || !L.dir) L.dir = pick ? await window.showDirectoryPicker({ id: 'potato-link-in', mode: 'read' }) : (await idb.get('blobs', 'link:dir')) || await window.showDirectoryPicker({ id: 'potato-link-in', mode: 'read' });
    if (!await allow(L.dir, 'read')) { toast('폴더를 읽어도 된다고 허락해 주셔야 해요.', 'err'); return false; }
    await idb.put('blobs', 'link:dir', L.dir); settings.set('linkName', L.dir.name);
    const r = await seenOf(await listPics(L.dir), mtimeWeb, resume && !pick); L.seen = r.seen; begin();
    toast(resume && !pick ? `'${L.dir.name}' 폴더를 다시 지켜봐요.${lateText(r)}` : `'${L.dir.name}' 폴더를 지켜보기 시작했어요. 이제부터 새로 생기는 그림이 보관함에 들어와요.`);
    return true;
  } catch (e) { if (e && e.name !== 'AbortError') toast('폴더를 열지 못했어요.', 'err'); return false; }
}
// 켜짐을 기억해 두고, 다음에 편집기를 켜면 이어서 지켜봐요 (브라우저는 허락을 다시 받아야 해서 상태 줄의 단추를 한 번 눌러요)
function begin() { L.on = true; L.got = 0; L.fresh = []; L.resume = L.repick = false; clearInterval(L.timer); L.timer = setInterval(tick, 2000); settings.set('linkOn', true); settings.set('linkAt', Date.now()); emit(); }
// 이어서 지켜볼 때: 지난번에 본 시각(linkAt)보다 나중에 생긴 그림(편집기가 닫혀 있던 동안 NAIS3가 만든 것)은 '안 본 것'으로 남겨서 곧 가져와요.
// 너무 많으면(60장 넘게) 한꺼번에 가져오지 않고 알려요. → { seen, late(나중에 생긴 장 수), many(너무 많아서 안 가져옴) }
const LATE_MAX = 60;
async function seenOf(list, mtimeOf, late) {
  const t = late ? +settings.get('linkAt') || 0 : 0, seen = new Set(), miss = [];
  if (!t) return { seen: new Set(list.map(p => p.key)), late: 0, many: false };
  for (let i = 0; i < list.length; i += 32) {   // 그림이 수천 장인 폴더도 빨리: 32개씩 한꺼번에 시각을 읽어요
    const ms = await Promise.all(list.slice(i, i + 32).map(p => mtimeOf(p).catch(() => 0)));   // 시각을 모르면 본 것으로
    ms.forEach((m, k) => { const key = list[i + k].key; if (m > t) miss.push(key); else seen.add(key); });
  }
  const many = miss.length > LATE_MAX; if (many) miss.forEach(k => seen.add(k));
  return { seen, late: miss.length, many };
}
const lateText = r => (!r.late ? ' 지금부터 생기는 그림을 가져와요.' : r.many ? ` 닫혀 있던 동안 생긴 그림이 ${r.late}장이라 한꺼번에 가져오지 않았어요. 필요하면 파일 메뉴의 폴더째 넣기로 넣어 주세요.` : ` 닫혀 있던 동안 생긴 그림 ${r.late}장도 가져와요.`);
const mtimeApp = T => async p => { const st = await T.fs.stat(p.path); return st.mtime ? new Date(st.mtime).getTime() : 0; };
const mtimeWeb = async p => (await p.hnd.getFile()).lastModified;
function halt() { L.on = false; clearInterval(L.timer); emit(); }
export function stopWatch() { halt(); L.resume = false; settings.set('linkOn', false); }
// 편집기를 켤 때: 지난번에 켜 둔 채 닫았으면 이어서 지켜봐요. 허락이 필요하면 상태 줄에 '이어서 지켜보기'를 띄워요
export async function resumeWatch() {
  if (L.on || !settings.get('linkOn')) return false;
  const T = app();
  try {
    if (T) {
      L.path = L.path || settings.get('linkPath'); if (!L.path) return false;
      const r = await seenOf(await listPicsApp(T, L.path), mtimeApp(T), true); L.seen = r.seen; begin();
      toast(`'${base(L.path)}' 폴더를 다시 지켜봐요.${lateText(r)} 끄려면 상태 줄의 NAIS3를 눌러요.`); return true;
    }
    const d = L.dir || await idb.get('blobs', 'link:dir'); if (!d || !d.queryPermission) return false;
    L.dir = d;
    if ((await d.queryPermission({ mode: 'read' })) !== 'granted') { L.resume = true; emit(); return false; }
    const r = await seenOf(await listPics(L.dir), mtimeWeb, true); L.seen = r.seen; begin();
    toast(`'${L.dir.name}' 폴더를 다시 지켜봐요.${lateText(r)} 끄려면 상태 줄의 NAIS3를 눌러요.`); return true;
  } catch (_) { L.resume = true; L.repick = !!T; emit(); return false; }   // 설치판에서 폴더를 읽지 못하면 단추를 눌러 폴더를 다시 골라요
}
// 상태 줄의 '이어서 지켜보기': 브라우저는 그 폴더에 허락만 다시 받고, 설치판에서 읽지 못했던 폴더는 고르는 창을 그 자리에서 열어요
export const resumeClick = () => startWatch(!!L.repick, true);
// 보내기: 그림판 전체(only면 고른 레이어만)를 '보낼 폴더'에 PNG로 저장해요. 그 폴더를 탐색기에 띄워 두고 상대 프로그램으로 끌어다 놓으면 돼요
// (붓질 뒤에 투명한 '그리기' 레이어가 골라져 있어도 보이는 그림 그대로 나가게 전체가 기본이에요)
// 보낼 PNG 굽기: 다른 내보내기처럼 그림판 내보내기 창의 NAI 정보를 따라요 (처음엔 지우기: 글자 칸도 투명도에 숨은 정보도 지워요).
// 남기기를 골랐으면 그림판을 연 그림의 글자 칸까지 넣어서 NAIS3가 설정을 읽을 수 있게 해요. 자동 흰칠 검토가 남았으면 내보내기처럼 먼저 물어요
async function sendPng(c, only) {
  const { flatten, originOf, exportGuard } = await import('../rooms/image.js');
  if (exportGuard.ask && !await exportGuard.ask([c])) return null;
  const l = only ? layerOf() : null, flat = await flatten(c, l ? l.id : null), keep = settings.get('meta') === 'keep', src = originOf(c);
  let blob = await canvasBlob(flat, 'image/png', undefined, keep);
  if (keep && src && src.meta) { const ob = await mediaBlob(src.id).catch(() => null); if (ob) blob = await withPngText(blob, await pngText(ob)); }
  const d = new Date(), p2 = n => String(n).padStart(2, '0'), name = `${(l ? l.name : c.name).replace(/[\\/:*?"<>|]/g, ' ').slice(0, 40)} ${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.png`;
  return { blob, name, tail: src && src.meta ? (keep ? ' NAI 정보는 남겼어요.' : ' NAI 정보는 지웠어요.') : '' };
}
export async function sendOut(pickDir, only) {
  const T = app();
  if (T) {
    const c = canvasOf(); if (!c) return null;
    try {
      if (pickDir || !L.outPath) { const d = await T.dialog.open({ directory: true, recursive: true, defaultPath: settings.get('linkOutPath') || undefined, title: '보낼 폴더 고르기 (여기에 PNG로 저장해요)' }); if (!d) return null; L.outPath = d; settings.set('linkOutPath', d); }
      const o = await sendPng(c, only); if (!o) return null;
      await T.fs.writeFile(await T.path.join(L.outPath, o.name), new Uint8Array(await o.blob.arrayBuffer()));
      if (L.on && L.path === L.outPath) L.seen.add(o.name);
      toast(`'${base(L.outPath)}' 폴더에 '${o.name}'으로 저장했어요.${o.tail} 그 파일을 상대 프로그램 창에 끌어다 놓으면 돼요.`); emit(); return o.name;
    } catch (e) { toast('보내지 못했어요. (' + String((e && e.message) || e).slice(0, 80) + ')', 'err'); return null; }
  }
  if (!window.showDirectoryPicker) { toast('이 브라우저에서는 폴더로 보낼 수 없어요. PNG로 내보내기를 써 주세요.', 'err'); return null; }
  const c = canvasOf(); if (!c) return null;
  try {
    if (pickDir || !L.out) L.out = pickDir ? await window.showDirectoryPicker({ id: 'potato-link-out', mode: 'readwrite' }) : (await idb.get('blobs', 'link:out')) || await window.showDirectoryPicker({ id: 'potato-link-out', mode: 'readwrite' });
    if (!await allow(L.out, 'readwrite')) { toast('폴더에 저장해도 된다고 허락해 주셔야 해요.', 'err'); return null; }
    await idb.put('blobs', 'link:out', L.out); settings.set('linkOutName', L.out.name);
    const o = await sendPng(c, only); if (!o) return null;
    const w = await (await L.out.getFileHandle(o.name, { create: true })).createWritable(); await w.write(o.blob); await w.close();
    if (L.on && L.dir && await L.dir.isSameEntry(L.out)) L.seen.add(o.name);   // 같은 폴더를 쓰면 내가 보낸 그림을 다시 가져오지 않게
    toast(`'${L.out.name}' 폴더에 '${o.name}'으로 저장했어요.${o.tail} 그 파일을 상대 프로그램 창에 끌어다 놓으면 돼요.`); emit();
    return o.name;
  } catch (e) { if (e && e.name !== 'AbortError') toast('보내지 못했어요. ' + (e.message || ''), 'err'); return null; }
}
// 보관함 그림 파일을 그대로(NAI 정보까지) '보낼 폴더'에 저장해요. NAIS3에 끌어다 놓으면 그 그림의 프롬프트·설정을 불러올 수 있어요
export async function sendFileOut(blob, name, pickDir) {
  name = String(name || '그림.png').replace(/[\\/:*?"<>|]/g, ' ');
  const T = app();
  try {
    if (T) {
      if (pickDir || !(L.outPath || settings.get('linkOutPath'))) { const d = await T.dialog.open({ directory: true, recursive: true, defaultPath: settings.get('linkOutPath') || undefined, title: '보낼 폴더 고르기 (여기에 그림 파일을 저장해요)' }); if (!d) return null; L.outPath = d; settings.set('linkOutPath', d); }
      L.outPath = L.outPath || settings.get('linkOutPath');
      await T.fs.writeFile(await T.path.join(L.outPath, name), new Uint8Array(await blob.arrayBuffer()));
      if (L.on && L.path === L.outPath) L.seen.add(name);
    } else {
      if (!window.showDirectoryPicker) { toast('이 브라우저에서는 폴더로 보낼 수 없어요. 보관함 우클릭의 파일로 저장을 써 주세요.', 'err'); return null; }
      if (pickDir || !L.out) L.out = pickDir ? await window.showDirectoryPicker({ id: 'potato-link-out', mode: 'readwrite' }) : (await idb.get('blobs', 'link:out')) || await window.showDirectoryPicker({ id: 'potato-link-out', mode: 'readwrite' });
      if (!await allow(L.out, 'readwrite')) { toast('폴더에 저장해도 된다고 허락해 주셔야 해요.', 'err'); return null; }
      await idb.put('blobs', 'link:out', L.out); settings.set('linkOutName', L.out.name);
      const w = await (await L.out.getFileHandle(name, { create: true })).createWritable(); await w.write(blob); await w.close();
      if (L.on && L.dir && await L.dir.isSameEntry(L.out)) L.seen.add(name);
    }
    toast(`'${linkState().out}' 폴더에 '${name}'을 그대로 저장했어요. NAIS3 창에 끌어다 놓으면 그림의 설정을 불러올 수 있어요.`); emit(); return name;
  } catch (e) { if (e && e.name !== 'AbortError') toast('보내지 못했어요. (' + String((e && e.message) || e).slice(0, 80) + ')', 'err'); return null; }
}
