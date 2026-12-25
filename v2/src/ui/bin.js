// 보관함 패널: 폴더 나무, 끌어서 옮기기, 폴더째 넣기·저장, NAI 정보 지우기, 찾기(이름·폴더·프롬프트)와 거르기
// 두 번 누르기·Enter·우클릭은 지금 작업실에 맞게 해요 (이미지: 레이어로, 컷: 컷으로, 영상: 장면으로)
import { h, icon, fmtKeys } from './dom.js';
import { jo } from '../core/josa.js';
import { state, emit, onChange, folders, folderById, folderPath, commit, isAvMedia } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd, run, cmd, canRun, keyName, keysOf } from '../core/cmd.js';
import { fromDrop, fromPicker, saveFiles, expandItems } from '../core/files.js';
import { importItems, mediaIn, moveMedia, moveFolder, newFolder, renameFolder, deleteFolder, removeMedia, mediaUses, usedIds, usedAmong, useText, useHow, renameMedia, sortMedia, collectFiles, stripMedia, sharedIds, checkMeta, metaChecked, promptsLeft } from '../core/library.js';
import { placeMedias, openMedias } from '../rooms/image.js';
import { editedIds } from '../rooms/edited.js';
import { showMenu, toast, busy, askText, confirmBox, dialog } from './overlay.js';

const closed = new Set();
// 찾기·거르기 (작업을 바꾸면 풀려요): text 찾을 말(이름·폴더·프롬프트), nai NAI 정보 있는 그림만, use 'used' 사용 중 / 'unused' 안 쓰는 그림
const Q0 = { text: '', nai: false, use: '' }, Q = { ...Q0 };
const shutF = new Set();   // 찾는 동안 접은 폴더 (찾는 동안에는 모든 폴더를 펴서 보여요. 찾을 말을 바꾸면 다시 펴요)
const finding = () => !!(Q.text.trim() || Q.nai || Q.use);
const folds = () => (finding() ? shutF : closed);
export const picked = new Set();   // 고른 그림들 (넣은 차례가 곧 놓는 차례예요. 2장 넘으면 썸네일에 번호가 붙어요)
let anchor = null, lastClick = { id: null, t: 0 }, lastFold = null;   // lastFold: 마지막으로 누른 그림·폴더가 있는 폴더
// 다른 작업으로 바꾸면 고른 것을 풀어요 (앞 작업의 그림이 '장면 위에 얹기'·'스티커로 넣기' 같은 명령에 섞여 들어가지 않게. 보관함이 접혀 있어도)
let pidNow = null;
onChange(() => { const id = state.project && state.project.id; if (id !== pidNow) { pidNow = id; picked.clear(); anchor = null; lastFold = null; Object.assign(Q, Q0); } });   // 찾기·거르기도 풀어요
const MEDIA = 'application/x-potato-media', MEDIAS = 'application/x-potato-medias', FOLDER = 'application/x-potato-folder';
const mediaOf = id => state.project.media.find(m => m.id === id) || null;
// 고른 것 가운데 그림만 (영상·소리 파일은 그림판·컷·스티커에 못 써요)
export const picOnly = ids => [].concat(ids).filter(id => { const m = mediaOf(id); return m && !isAvMedia(m); });
export const pics = () => picOnly([...picked]);
const avOnly = ids => [].concat(ids).filter(id => isAvMedia(mediaOf(id)));
const durText = d => (d >= 60 ? `${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, '0')}` : `${(+d || 0).toFixed(1)}초`);
const room = () => settings.get('room');
let CUT = null, VID = null;   // 컷·영상 작업실 (서로 불러 쓰는 고리를 피해 나중에 붙여요)
const rooms = () => Promise.all([CUT || import('../rooms/cut.js').then(m => (CUT = m)), VID || import('../rooms/video.js').then(m => (VID = m))]);

// 넣은 그림들을 돌려줘요. 작업 파일(백업·8.x)만 놓았으면 그쪽에서 열어 주니 '넣을 그림이 없어요'라고 하지 않아요
export async function importInto(items, base = null) {
  items = await (await import('../rooms/imgpsd.js')).psdTake(items, room() !== 'image');   // PSD: 이미지 작업실에서는 레이어째 새 그림판으로, 다른 작업실에서는 합친 그림 한 장으로
  if (items.bad) toast(`풀지 못한 ZIP ${items.bad}개는 건너뛰었어요. 망가졌거나 암호가 걸린 ZIP일 수 있어요.`, 'err');
  if (!items.length) { if (!items.jobs && !items.bad) toast('넣을 파일이 없어요. 그림(PNG, JPG, WebP), 영상(MP4, WebM, MOV), 소리(MP3, WAV, M4A) 파일이나 그림이 든 ZIP을 넣어 주세요.', 'err'); return []; }
  const b = items.length > 3 ? busy(`파일을 넣는 중이에요. 0 / ${items.length}`) : null;
  const { made, failed } = await importItems(items, base, (i, n) => b && b.set(`파일을 넣는 중이에요. ${i} / ${n}`), 'skip');   // 보관함에 이미 있는 그림은 한 번 물어요
  const nv = made.filter(m => m.type === 'video').length, na = made.filter(m => m.type === 'audio').length, np = made.length - nv - na;
  const what = [np && `그림 ${np}장`, nv && `영상 ${nv}개`, na && `소리 ${na}개`].filter(Boolean).join(', ');
  if (made.length) commit(made.length > 1 ? `${what} 넣기` : nv ? '영상 넣기' : na ? '소리 넣기' : '그림 넣기');
  const dirs = new Set(items.map(i => i.dir).filter(Boolean)).size;
  const msg = made.length ? `${what}${jo(what, '을/를')} 보관함에 넣었어요.` + (dirs ? ` 폴더 ${dirs}개 모양 그대로예요.` : '') + ((nv || na) && room() !== 'video' ? ' 영상·소리는 영상 작업실에서 두 번 누르거나 끌어 놓으면 들어가요.' : '') : '';
  if (b) b.done(msg); else if (failed.length === 0 && (made.length > 1 || nv || na)) toast(msg);
  if (failed.length) toast(`열 수 없는 파일 ${failed.length}개는 건너뛰었어요.`, 'err');
  return made;
}
function pick(dir) {
  const i = h('input', { type: 'file', accept: 'image/*,video/*,audio/*,.zip,.mkv,.mov,.m4v,.mp3,.wav,.m4a,.flac,.ogg', multiple: true });   // ZIP도 골라요 (풀어서 'ZIP 이름' 폴더로)
  if (dir) { i.webkitdirectory = true; i.removeAttribute('accept'); }
  i.onchange = async () => importInto(dir ? fromPicker(i.files) : await expandItems([...i.files].map(file => ({ file, dir: '' }))));
  i.click();
}

// 'NAI 정보 있음'을 아직 다 살펴보지 않은 옛 작업이면, 창을 띄우기 전에 그 그림들을 살펴요 (투명도 끝 비트에만 정보가 숨은 그림도 세게)
async function metaReady(list) {
  if (metaChecked()) return;
  const b = list.length > 8 ? busy(`그림에 숨은 NAI 정보를 살펴보는 중이에요. 0 / ${list.length}`) : null;
  try { await checkMeta(list, (i, n) => b && b.set(`그림에 숨은 NAI 정보를 살펴보는 중이에요. ${i} / ${n}`)); } finally { if (b) b.done(''); }
}
// 메뉴의 'NAI 정보 지우기'를 켤지: 정보가 든 그림이 있거나, 아직 다 살펴보지 않았으면 (눌렀을 때 살펴요)
const mayMeta = list => list.some(m => m.meta) || (!metaChecked() && list.length > 0);
// 저장 창: 무엇을(전체·폴더·고른 것), NAI 정보를 지울지
// '지우고 저장'은 'NAI 정보 있음' 표시와 상관없이 그림마다 다시 살펴 글자 칸과 투명도 끝 비트에 숨은 정보를 모두 지워요
export async function saveDialog(list, { title, root = null, zipName }) {
  if (!list.length) { toast('저장할 그림이 없어요.', 'err'); return; }
  await metaReady(list);
  let strip = settings.get('binMeta') !== 'keep';   // 이 창의 고른 것은 이 창에서만 기억해요 (그림판 Ctrl+E·일괄 처리의 NAI 정보는 그쪽에서 따로 골라요)
  const withMeta = list.filter(m => m.meta).length;
  const opt = (v, t, d) => h('label.choice-item' + (strip === v ? '.on' : ''), null, h('input', { type: 'radio', name: 'meta', checked: strip === v, onchange: () => { strip = v; draw(); } }), h('span', null, h('b', null, t), h('small', null, d)));
  const box = h('div');
  const draw = () => box.replaceChildren(
    h('p.dlg-text', null, `그림 ${list.length}장을 원래 이름과 폴더 모양 그대로 저장해요. ` + (window.showDirectoryPicker ? '저장할 폴더를 고르면 그 안에 바로 만들어요.' : '이 브라우저에서는 ZIP 파일 하나로 묶어 드려요.')),
    h('p.dlg-text', null, h('b', null, '보관함에 넣은 원래 그림 파일이에요. '), "그림판에서 고친 그림은 파일 메뉴의 '그림판 내보내기…'로 저장해요."),
    h('h3.dlg-sub', null, 'NAI 정보'),
    h('div.choice', { role: 'radiogroup' }, opt(true, '지우고 저장', (withMeta ? `${withMeta}장에 든 프롬프트·설정 정보를 지워요.` : '정보가 든 그림은 못 찾았지만, 저장하면서 그림마다 한 번 더 살펴 숨은 정보가 있으면 지워요.') + ' 보관함의 그림은 그대로 둬요.'), opt(false, '남기고 저장', withMeta ? `원래 파일 그대로 저장해요. ${withMeta}장에는 프롬프트가 그대로 남아요.` : '원래 파일 그대로 저장해요.')));
  draw();
  dialog({ title, body: box, buttons: [{ label: '취소' }, { label: '저장', primary: true, run: () => {
    settings.set('binMeta', strip ? 'strip' : 'keep');
    (async () => {
      const b = busy(`저장할 파일을 준비하는 중이에요. 0 / ${list.length}`);
      try {
        const files = await collectFiles(list, { strip, root, onStep: (i, n) => b.set(`저장할 파일을 준비하는 중이에요. ${i} / ${n}`) });
        b.set('저장하는 중이에요.');
        const r = await saveFiles(files, zipName), tail = strip ? ' NAI 정보는 지웠어요.' : withMeta ? ' NAI 정보는 남겼어요.' : '';
        b.done(r === 'dir' ? `그림 ${files.length}장을 고른 폴더에 저장했어요.${tail}` : r === 'zip' ? `그림 ${files.length}장을 '${zipName}'으로 묶어 저장했어요.${tail}` : '');
      } catch (e) { b.done('저장하지 못했어요. ' + (e.message || ''), 'err'); }
    })();
  } }] });
}
async function stripAsk(list, what) {
  await metaReady(list);
  const n = list.filter(m => m.meta).length;
  if (!n) { toast('NAI 정보가 든 그림이 없어요. 글자 칸과 투명도에 숨은 정보까지 살펴봤어요.'); return; }
  const sh = (await sharedIds(list.filter(m => m.meta).map(m => m.id)).catch(() => new Set())).size;   // 복제한 작업과 함께 쓰는 그림
  if (!await confirmBox('NAI 정보 지우기', `${what} 그림 ${n}장에서 프롬프트·설정 정보를 지워요. 글자 칸과 투명도에 숨은 정보를 모두 지우고, 그림의 모습은 그대로예요. 보관함에 든 파일 자체를 바꾸기 때문에 되돌리기로 돌아오지 않아요.` + (sh ? ` 이 가운데 ${sh}장은 복제한 다른 작업도 함께 쓰는 그림이라, 그 작업에서도 정보가 지워져요. 원본 정보를 남기려면 '폴더째 저장'의 '지우고 저장'을 쓰세요.` : ''), '지우기')) return;
  const b = busy(`NAI 정보를 지우는 중이에요. 0 / ${list.length}`);
  try { const done = await stripMedia(list, (i, t) => b.set(`NAI 정보를 지우는 중이에요. ${i} / ${t}`)); b.done(`그림 ${done}장에서 NAI 정보를 지웠어요.`); }
  catch (e) { b.done('NAI 정보를 지우다가 멈췄어요. ' + (e.message || ''), 'err'); }
}
// 보관함에서 빼기: 컷·장면·레이어에서 쓰는 그림이면 어떻게 할지 물어요. 뺀 뒤에는 다음 그림을 골라 두어서 Delete를 또 눌러도 엉뚱한 것이 지워지지 않아요
async function removeAsk(ids, inBin = false) {
  ids = ids.filter(mediaOf); if (!ids.length) return;
  const u = mediaUses(ids), all = [...document.querySelectorAll('.bin-tree .media')].map(x => x.dataset.id), last = Math.max(...ids.map(id => all.indexOf(id)));
  const next = all.slice(last + 1).find(id => !ids.includes(id)) || all.slice(0, last).reverse().find(id => !ids.includes(id)) || null;
  let how = 'all';
  // 이 작업 안에서 쓰면(그림판·컷·스티커·영상 장면·움직임 장면·얹은 그림) 물어요. 일괄 처리 '내 방법'에만 든 그림은 빼도 그 방법이 그대로 써서 묻지 않아요
  if (u.inside || u.vibe) {
    const k = ids.length < 2 ? 1 : usedAmong(ids).length;
    how = await new Promise(res => dialog({ title: '보관함에서 빼기', onClose: v => res(v || null),
      body: h('div', null, h('p.dlg-text', null, `${ids.length < 2 ? '이 그림을' : k < ids.length ? `고른 그림 ${ids.length}장 가운데 ${k}장을` : `고른 그림 ${k}장을`} ${useText(u)}에서 쓰고 있어요.`),
        h('p.dlg-text', null, `보관함에서만 빼면 놓아 둔 그림은 그대로 남아요. ${useHow(u)} 어느 쪽이든 되돌리기로 다시 살릴 수 있어요.`)),
      buttons: [{ label: '취소' }, { label: '쓰는 곳에서도 지우기', danger: true, value: 'all' }, { label: '보관함에서만 빼기', primary: true, value: 'keep' }] }));
    if (!how) return;
  }
  ids.forEach(id => picked.delete(id)); removeMedia(ids, how);
  if (inBin) {   // 보관함에서 뺐으면 초점은 보관함에 남아요 (다음 그림, 없으면 보관함 자체)
    picked.clear(); if (next) { picked.add(next); anchor = next; } emit();
    setTimeout(() => { const el = (next && document.querySelector(`.bin-tree .media[data-id="${next}"]`)) || document.querySelector('.bin-tree'); if (el) el.focus({ preventScroll: true }); });
  }
  toast(`${ids.length > 1 ? `그림 ${ids.length}장을` : '그림을'} 보관함에서 뺐어요. 되돌리기(Ctrl + Z)로 다시 살릴 수 있어요.`);
}
// 일괄 처리 작업실에서 이 그림들(picked)·폴더·보관함 전체(all)를 대상으로 (일괄 처리가 설정을 따라가요)
const batchOn = from => { settings.set('batch', { ...(settings.get('batch') || {}), from }); settings.set('room', 'batch'); };
// 그림마다 새 그림판(탭)으로 열고 이미지 작업실로 가요 (한 번에 열 수 있는 수는 이미지 작업실이 정해요)
function openNew(ids) { const ms = picOnly(ids).map(mediaOf).filter(Boolean); if (!ms.length && avOnly(ids).length) { toast('영상·소리 파일은 이미지 작업실에서 열 수 없어요. 영상 작업실에서 써 주세요.'); return 0; } if (ms.length) openMedias(ms.map(m => m.id)); return ms.length; }
// 지금 작업실에 놓기: 이미지·캐릭터 → 지금 그림판에 레이어로, 컷 → 페이지에(고른 컷이 있으면 그 컷에), 영상 → 장면으로(고른 장면 뒤나 재생 막대 자리에),
// 일괄 처리 → 이미지 작업실에서 새 그림판으로
export async function place(ids) {
  ids = [].concat(ids).filter(mediaOf); if (!ids.length) return;
  const r = room(); await rooms();
  if (r === 'video') return VID.placeFromBin(ids);   // 고른 장면 뒤나 재생 막대 자리에 끼우고 그 장면으로 가요 (영상은 클립으로, 소리는 소리 줄에)
  const av = avOnly(ids); ids = picOnly(ids);
  if (av.length) toast(`영상·소리 파일 ${av.length}개는 영상 작업실에서만 쓸 수 있어요.` + (ids.length ? ' 그림만 놓았어요.' : ' 위쪽 영상 탭으로 가서 두 번 누르거나 아래 줄로 끌어 놓아 주세요.'));
  if (!ids.length) return;
  if (r === 'cut') return CUT.placeInCut(ids);
  if (r === 'batch') { if (openNew(ids) === 1) toast('이미지 작업실에서 열었어요.'); return; }   // 여러 장이면 이미지 작업실이 '그림판 N개를 열었어요'라고 알려 줘요
  placeMedias(ids);   // 한 번에 12장까지는 이미지 작업실이 정하고, 남은 장수도 알려 줘요
}
const selPanel = () => { try { const pg = CUT && CUT.pageOf(), e = pg && pg.els.find(x => x.id === CUT.sel()); return e && e.type === 'panel' ? e : null; } catch (_) { return null; } };
async function renameAsk(id) { const m = mediaOf(id); if (!m) return; const n = await askText('그림 이름 바꾸기', m.name, '바꾸기'); if (n) renameMedia(id, n); }
async function folderRenameAsk(f) { const n = await askText('폴더 이름 바꾸기', f.name, '바꾸기'); if (n) renameFolder(f.id, n); }
async function folderDelAsk(f, inBin) {
  if (!await confirmBox('폴더 지우기', `'${f.name}' 폴더만 지워요. 안에 있던 그림과 폴더는 ${f.parent ? `'${folderById(f.parent).name}' 폴더` : '맨 위'}로 옮겨져요.`, '지우기')) return;
  deleteFolder(f.id); if (inBin) setTimeout(() => { const t = document.querySelector('.bin-tree'); if (t && !t.contains(document.activeElement)) t.focus({ preventScroll: true }); });   // 초점은 보관함에 남겨요
}
// 다른 폴더로 옮기기: 폴더 나무에서 골라요
function moveAsk(ids) {
  const rows = [], walk = (pid, d) => folders().filter(f => (f.parent || null) === pid).forEach(f => { rows.push([f, d]); walk(f.id, d + 1); });
  walk(null, 0);
  const go = to => { moveMedia(ids, to); dlg.close(); };
  const dlg = dialog({ title: ids.length > 1 ? `그림 ${ids.length}장을 다른 폴더로` : '다른 폴더로', body: h('div.fold-pick', null,
    h('button.btn.small', { onclick: () => go(null) }, '맨 위 (폴더 밖)'),
    ...rows.map(([f, d]) => h('button.btn.small', { style: `margin-left:${d * 16}px`, onclick: () => go(f.id) }, icon('folder', 14), f.name)),
    h('button.btn.small', { onclick: async () => { dlg.close(); const n = await askText('새 폴더 이름', '새 폴더', '만들어 옮기기'); if (n) moveMedia(ids, newFolder(n)); } }, icon('folderPlus', 14), '새 폴더 만들어 옮기기…')),
    buttons: [{ label: '닫기' }] });
}

function dropOn(e, fid) {
  const dt = e.dataTransfer;
  const f = dt.getData(FOLDER);
  if (f) { const r = moveFolder(f, fid); if (r === 'inside') toast('폴더를 자기 안쪽 폴더로는 옮길 수 없어요.', 'err'); return; }
  const ids = dt.getData(MEDIAS);
  if (ids) { moveMedia(JSON.parse(ids), fid); return; }
  if (dt.files && dt.files.length) fromDrop(dt).then(items => importInto(items, fid));
}
const target = (el, fid) => {
  el.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); el.classList.add('over'); });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('over'); });
  el.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); el.classList.remove('over'); dropOn(e, fid); });
  return el;
};

// 썸네일 표시: 고른 차례 번호(2장 넘게 골랐을 때), '사용 중'(그림판·컷·장면에서 쓰는 그림), '투명'(배경이 투명한 그림)
let USED = new Set(), EDITED = new Set(), ORDER = new Map(), HIT = null;   // EDITED: 이미지 작업실 그림판에서 고친 그림 (검수 1번: 컷·일괄 처리에 원래 그림이 나가지 않게 알아보도록)   // HIT: 찾기·거르기에 맞는 그림 id (찾지 않으면 null)
const tag = (t, cls, title) => h('span.media-tag' + (cls ? '.' + cls : ''), { title }, t);
// '투명' 알아보기: 작은 미리보기로 한 번만, 쉬는 틈에 몇 장씩 (수백 장이어도 화면이 멈추지 않게)
const alpha = new Map(), alphaQ = new Set(); let alphaOn = false;
function alphaOf(id) {
  if (!alpha.has(id) && state.thumbs.get(id)) { alphaQ.add(id); if (!alphaOn) { alphaOn = true; setTimeout(alphaWork, 60); } }
  return alpha.get(id);
}
async function alphaWork() {
  for (const id of alphaQ) {
    alphaQ.delete(id); const u = state.thumbs.get(id); if (!u || alpha.has(id)) continue;
    let t = false;
    try {
      const im = new Image(); im.src = u; await im.decode();
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.min(64, im.naturalWidth)); c.height = Math.max(1, Math.round(c.width * im.naturalHeight / im.naturalWidth));
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data; let k = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 250) k++;
      t = k > d.length / 400;   // 1% 넘게 비치면 '투명' (NAI가 숨긴 정보의 254는 비치는 것으로 치지 않아요)
    } catch (_) { /* 못 읽으면 표시만 안 해요 */ }
    alpha.set(id, t);
    if (t) document.querySelectorAll(`.media[data-id="${id}"] .media-tags`).forEach(x => x.append(tag('투명', 'alpha', '배경이 투명한 그림이에요')));
    await new Promise(r => setTimeout(r, 0));
  }
  alphaOn = false;
}
// 컷 작업실에서 '한 번 누르면 놓기'(8.x 방식)를 켰는지 (설정 → 화면)
const quickPlace = () => room() === 'cut' && settings.get('binClick') === 'place';
function mediaEl(m, siblings) {
  const on = picked.has(m.id), no = ORDER.get(m.id), ed = EDITED.has(m.id), used = USED.has(m.id), r = room(), isA = isAvMedia(m) ? false : m.alpha != null ? m.alpha : alphaOf(m.id);   // 넣을 때 알아 둔 '투명'(m.alpha)이 먼저, 예전 그림은 미리보기로
  const av = isAvMedia(m), kindWord = m.type === 'audio' ? '소리' : '영상';
  const twiceHint = av ? (r === 'video' ? (m.type === 'audio' ? '두 번 누르면 재생 막대 자리에 소리로 들어가요' : '두 번 누르면 영상 클립으로 들어가요') : '영상 작업실에서 두 번 누르거나 끌어 놓으면 들어가요') : r === 'cut' ? (quickPlace() ? '누르면 컷으로 놓여요' : '두 번 누르면 컷으로 놓여요') : r === 'video' ? '두 번 누르면 장면으로 들어가요' : r === 'batch' ? '두 번 누르면 이미지 작업실에서 열어요' : '두 번 누르면 레이어로 올라가요';
  return h('button.media' + (on ? '.on' : ''), {
    draggable: 'true', 'data-id': m.id, 'aria-pressed': String(on), title: `${m.name}\n${av ? `${kindWord} ${durText(m.dur)}${m.w ? ` · ${m.w} × ${m.h}` : ''}` : `${m.w} × ${m.h}`}` + (m.meta ? '\nNAI 정보가 들어 있어요' : '') + (used ? '\n그림판·컷·장면에서 쓰는 중이에요' : '') + (ed ? '\n이미지 작업실 그림판에서 고쳤어요 (흰칠 등). 보관함의 원래 그림에는 고친 것이 없어요' : '') + (isA ? '\n배경이 투명한 그림이라 컷 위에 놓으면 그 컷에 겹쳐져요' : '') + `\n${twiceHint}. F2 이름 바꾸기, Delete 보관함에서 빼기`,
    onclick: e => {
      const twice = lastClick.id === m.id && Date.now() - lastClick.t < 450, mod = e.shiftKey || e.ctrlKey || e.metaKey; lastClick = { id: m.id, t: Date.now() }; lastFold = m.folder || null;
      if (twice && !mod) { lastClick = { id: null, t: 0 }; if (!quickPlace()) place([m.id]); return; }   // 세 번째 누르기는 새로 세요
      if (e.shiftKey && anchor && siblings.some(s => s.id === anchor)) { const a = siblings.findIndex(s => s.id === anchor), b = siblings.indexOf(m); siblings.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(s => picked.add(s.id)); }
      else if (e.ctrlKey || e.metaKey) { picked.has(m.id) ? picked.delete(m.id) : picked.add(m.id); anchor = m.id; }
      else { picked.clear(); picked.add(m.id); anchor = m.id; if (quickPlace()) place([m.id]); }
      emit();
    },
    ondragstart: e => {
      const ids = picked.has(m.id) ? [...picked] : [m.id];
      e.dataTransfer.setData(MEDIA, m.id); e.dataTransfer.setData(MEDIAS, JSON.stringify(ids)); e.dataTransfer.effectAllowed = 'copyMove';
    },
    oncontextmenu: e => {
      e.preventDefault(); e.stopPropagation();
      if (!picked.has(m.id)) { picked.clear(); picked.add(m.id); anchor = m.id; emit(); }
      const ids = [...picked], list = ids.map(mediaOf).filter(Boolean), many = ids.length > 1, r = room(), pc = !many && r === 'cut' && selPanel();
      const here = r === 'cut' ? [
        { label: pc ? '고른 컷에 담기' : many ? `컷 ${ids.length}개로 놓기` : '컷으로 놓기', keys: 'Enter', run: () => place(ids) },
        { label: many ? `스티커 ${ids.length}개로 넣기` : '스티커로 넣기', disabled: !cmd('cut.addPic') || !canRun(cmd('cut.addPic')), run: () => run('cut.addPic') },
        many && { label: `고른 ${ids.length}장을 번호 차례로 세로로 쌓기…`, disabled: !cmd('cut.stack') || !canRun(cmd('cut.stack')), run: () => run('cut.stack') },
      ] : r === 'video' ? [
        { label: avOnly(ids).length === ids.length ? (many ? `${ids.length}개를 영상 줄에 넣기` : m.type === 'audio' ? '재생 막대 자리에 소리로 넣기' : '영상 클립으로 넣기') : many ? `장면 ${ids.length}개로 넣기` : '장면으로 넣기', keys: 'Enter', run: () => place(ids) },
        { label: avOnly(ids).length ? '지금 시각에 위 레이어로 얹기' : '지금 장면 위에 얹기', disabled: !cmd('video.addOver') || !canRun(cmd('video.addOver')), run: () => run('video.addOver') },
      ] : r === 'batch' ? [] : [{ label: many ? `레이어 ${Math.min(12, ids.length)}개로 올리기` : '레이어로 올리기', keys: 'Enter', run: () => place(ids) }];
      const inImage = r === 'image' || r === 'character';
      showMenu([
        { head: many ? `그림 ${ids.length}장` : m.name },
        ...here.filter(Boolean),
        { label: inImage ? (many ? `그림마다 새 그림판으로 열기 (${ids.length}장)` : '새 그림판으로 열기') : '이미지 작업실에서 열기', run: () => openNew(ids) },
        '-',
        { label: '이름 바꾸기…', keys: 'F2', disabled: many, run: () => renameAsk(m.id) },
        { label: '다른 폴더로…', run: () => moveAsk(ids) },
        { label: '폴더에서 빼기', disabled: !list.some(x => x.folder), run: () => moveMedia(ids, null) },
        '-',
        { label: 'NAI 정보 지우기', disabled: !mayMeta(list), run: () => stripAsk(list, '고른') },
        { label: '그림 정보 (NAI 프롬프트)…', disabled: many, run: () => run('nai.info', m.id) },
        { label: many ? '고른 그림 저장…' : '파일로 저장…', run: () => saveDialog(list, { title: '그림 저장', zipName: '포테 스튜디오 그림.zip' }) },
        { label: many ? `고른 ${ids.length}장 일괄 처리…` : '이 그림 일괄 처리…', run: () => batchOn('picked') },
        '-',
        { label: '보관함에서 빼기', keys: 'Delete', run: () => removeAsk(ids, true) },
      ], e.clientX, e.clientY);
    },
  }, h('span.media-pic', null, h('img', { src: state.thumbs.get(m.id) || '', alt: '', loading: 'lazy' }),
    no && h('span.media-order', { 'aria-label': `${no}번째로 고름` }, String(no)),
    h('span.media-tags', null, av && tag(`${kindWord} ${durText(m.dur)}`, 'av', `${kindWord} 파일이에요. 영상 작업실에서 써요`), used && tag('사용 중', 'used', '그림판·컷·장면에서 쓰는 그림이에요'), ed && tag('그림판에서 고침', 'edited', '이미지 작업실 그림판에서 고친 그림이에요. 컷에 놓거나 일괄 처리할 때 고친 대로 쓸 수 있어요'), !av && isA && tag('투명', 'alpha', '배경이 투명한 그림이에요. 그림이 든 컷 위에 놓으면 그 컷에 겹쳐져요'))),
  m.meta && h('span.media-meta', { 'aria-label': 'NAI 정보 있음' }), h('span.media-name', null, m.name));
}
const grid = list => { if (HIT) list = list.filter(m => HIT.has(m.id)); return list.length ? h('div.media-grid', null, list.map(m => mediaEl(m, list))) : null; };
// 보관함에 보이는 차례: 폴더마다 하위 폴더 먼저, 그다음 그 폴더의 그림 (fid가 없으면 맨 위 폴더들, 그다음 폴더 밖 그림)
export function shown(fid = null) { const out = [], walk = id => { folders().filter(x => (x.parent || null) === id).forEach(k => walk(k.id)); out.push(...mediaIn(id, false)); }; walk(fid); return out; }
// 여러 장을 한꺼번에 놓는 창(세로로 자동 배치 등)의 '어떤 그림을': 고른 N장 / 폴더 / 보관함 전체.
// list(배열)를 고른 것으로 그 자리에서 채워요. 기본은 2장 넘게 골랐으면 고른 차례, 한 장만 눌러 둔 것이면 그 그림의 폴더나 보관함 전체예요 (8.x처럼)
export function sourcePick(list, onPick) {
  const ps = [...picked].map(mediaOf).filter(m => m && !m.hidden), f = (lastFold && folderById(lastFold) ? lastFold : null) || (ps[0] && ps[0].folder) || null;
  const opts = [...(ps.length ? [['picked', `고른 ${ps.length}장`, ps.length > 1 ? '고른 차례대로 (보관함 썸네일의 번호)' : '고른 그림만', () => ps]] : []),
    ...(f ? [['folder', `'${folderPath(f, ' › ')}' 폴더 ${shown(f).length}장`, '보관함에 보이는 차례대로', () => shown(f)]] : []),
    ['all', `보관함 전체 ${shown(null).length}장`, '보관함에 보이는 차례대로', () => shown(null)]];
  let cur = ps.length > 1 ? 'picked' : f && shown(f).length ? 'folder' : 'all';
  const box = h('div.choice', { role: 'radiogroup', 'aria-label': '놓을 그림' });
  const draw = () => {
    list.splice(0, list.length, ...opts.find(o => o[0] === cur)[3]()); if (onPick) onPick(list);
    box.replaceChildren(...opts.map(([v, t, d]) => h('label.choice-item' + (v === cur ? '.on' : ''), null, h('input', { type: 'radio', name: 'binSrc', value: v, checked: v === cur, onchange: () => { cur = v; draw(); } }), h('span', null, h('b', null, t), h('small', null, d)))));
  };
  draw(); return box;
}

function folderEl(f, depth) {
  const kids = folders().filter(x => x.parent === f.id), own = mediaIn(f.id, false), deep = mediaIn(f.id), total = HIT ? deep.filter(m => HIT.has(m.id)).length : deep.length, shut = folds().has(f.id);
  if (HIT && !total) return null;   // 찾는 동안에는 찾은 그림이 든 폴더만 보여요
  const headEl = target(h('div.fold' + (shut ? '.closed' : ''), {
    draggable: 'true', role: 'button', tabindex: '0', 'data-fold': f.id, 'data-id': 'fold:' + f.id, 'aria-expanded': String(!shut), style: `--d:${depth}`, title: '눌러서 접고 펴기. 그림이나 폴더를 여기로 끌면 이 폴더에 들어가요. F2 이름 바꾸기, Delete 폴더 지우기',
    onclick: () => { lastFold = f.id; shut ? folds().delete(f.id) : folds().add(f.id); emit(); },
    ondragstart: e => { e.dataTransfer.setData(FOLDER, f.id); e.dataTransfer.effectAllowed = 'move'; },
    oncontextmenu: e => {
      e.preventDefault(); e.stopPropagation(); lastFold = f.id;
      const list = mediaIn(f.id);
      showMenu([
        { head: folderPath(f.id, ' › ') },
        { label: finding() ? '이 폴더에서 찾은 그림 모두 고르기' : '이 폴더 그림 모두 고르기', disabled: !list.length, run: () => { picked.clear(); shownNow(f.id).forEach(m => picked.add(m.id)); emit(); } },
        { label: '하위 폴더 만들기…', run: async () => { const n = await askText(`'${f.name}' 안에 새 폴더`, '새 폴더', '만들기'); if (n) { closed.delete(f.id); newFolder(n, f.id); } } },
        { label: '이름 바꾸기…', keys: 'F2', run: () => folderRenameAsk(f) },
        '-',
        { label: '이 폴더째 저장…', disabled: !list.length, run: () => saveDialog(list, { title: `'${f.name}' 폴더 저장`, root: f.id, zipName: f.name + '.zip' }) },
        { label: '이 폴더의 NAI 정보 지우기', disabled: !mayMeta(list), run: () => stripAsk(list, `'${f.name}' 폴더의`) },
        { label: '이 폴더 일괄 처리…', disabled: !list.length, run: () => batchOn(f.id) },
        '-',
        { label: '맨 위로 꺼내기', disabled: !f.parent, run: () => moveFolder(f.id, null) },
        { label: '폴더 지우기', keys: 'Delete', run: () => folderDelAsk(f) },
      ], e.clientX, e.clientY);
    },
  }, h('span.fold-arrow', null, icon('chevron', 12)), icon('folder', 14), h('span.fold-name', null, f.name), h('span.fold-count', HIT ? { title: `찾은 그림 ${total}장 (모두 ${deep.length}장)` } : null, String(total))), f.id);
  const body = shut ? null : h('div.fold-body', { style: `--d:${depth + 1}` }, kids.map(k => folderEl(k, depth + 1)), grid(own), !HIT && !kids.length && !own.length && h('p.fold-empty', null, '비어 있어요'));
  return h('div.fold-wrap', null, headEl, body);
}

// 보관함 차례 바꾸기 메뉴 (위쪽 단추·우클릭)
const sortItems = () => [{ label: '이름 차례로 (1, 2, 10)', run: () => run('bin.sortName') }, { label: '넣은 차례로', run: () => run('bin.sortTime') }, { label: '큰 그림부터', run: () => run('bin.sortSize') }];
const sortIcon = () => { const s = icon('down'); s.firstChild.setAttribute('d', 'M4.5 2.5v11 M2.3 11.3l2.2 2.2l2.2-2.2 M8.5 4h5 M8.5 8h4 M8.5 12h3'); return s; };
const funnel = () => { const s = icon('down'); s.firstChild.setAttribute('d', 'M2.5 3h11l-4.3 5.2v4.6l-2.4-1.3v-3.3z'); return s; };

// ---- 찾기·거르기 ----
// 그림 이름, 폴더 이름, 넣을 때 적어 둔 NAI 프롬프트(태그만 줄여 둔 것)에서 찾아요. 밑줄은 띄어쓰기로 봐요 (long_hair = long hair)
const norm = s => String(s || '').toLowerCase().replace(/_/g, ' ');
// 찾을 말: 쉼표가 있으면 쉼표로 나눈 말마다('blue eyes, smile'), 없으면 띄어 쓴 낱말마다('ep3 웃음'). 모두 들어간 그림만 보여요
const terms = () => { const t = norm(Q.text).trim(); return (t.includes(',') ? t.split(',') : t.split(/\s+/)).map(x => x.trim()).filter(Boolean); };
function hitSet() {
  if (!finding()) return null;
  const T = terms(), fp = new Map(), path = id => { if (!fp.has(id)) fp.set(id, norm(folderPath(id))); return fp.get(id); }, out = new Set();
  for (const m of state.project.media) {
    if (m.hidden || (Q.nai && !m.meta) || (Q.use && USED.has(m.id) !== (Q.use === 'used'))) continue;
    if (T.length) { const t = norm(m.name) + '\n' + (m.folder ? path(m.folder) : '') + '\n' + norm(m.prompt); if (!T.every(w => t.includes(w))) continue; }
    out.add(m.id);
  }
  return out;
}
// 보관함에 지금 보이는 그림 (찾는 중이면 찾은 것만, 보이는 차례대로)
const shownNow = (fid = null) => { const L = shown(fid); return finding() ? L.filter(m => (HIT || hitSet()).has(m.id)) : L; };
const setQ = o => { Object.assign(Q, o); shutF.clear(); emit(); };
// 보관함에서 그림들을 찾아 보여 줘요 (같은 그림 알림): 찾기에 가려졌으면 찾기를 풀고, 든 폴더를 펴고, 골라 두고 첫 그림으로 가서 잠깐 반짝여요.
// pick = false(그림을 열거나 놓을 때)면 보관함이 보일 때 반짝이기만 해요: 골라 둔 그림·찾기·접은 폴더·왼쪽 판은 그대로예요 (검수 21번)
export function showMedia(ids, { pick = true } = {}) {
  const ms = ids.map(mediaOf).filter(m => m && !m.hidden); if (!ms.length) return;
  const vis = () => { const el = document.querySelector('.bin-panel'); return !!(el && el.offsetParent); };
  if (pick) {
    if (finding()) { const H = hitSet(); if (ms.some(m => !H.has(m.id))) clearFind(); }   // 찾은 것 안에 다 보이면 찾기는 그대로
    for (const m of ms) for (let f = folderById(m.folder), n = 0; f && n < 50; f = folderById(f.parent), n++) closed.delete(f.id);
    picked.clear(); ms.forEach(m => picked.add(m.id)); anchor = ms[0].id; lastFold = ms[0].folder || null; emit();
    if (!vis()) { const t = document.querySelector('.zone-tab[data-panel="media"]'); if (t) t.click(); }
  } else if (!vis()) return;
  setTimeout(() => { const at = id => document.querySelector(`.bin-panel .media[data-id="${id}"]`), first = ms.map(m => at(m.id)).find(Boolean); if (!first) return; if (pick) first.scrollIntoView({ block: 'nearest' }); for (const m of ms) { const e = at(m.id); if (e) { e.classList.remove('dup-flash'); void e.offsetWidth; e.classList.add('dup-flash'); } } }, 120);
}
export function clearFind() { Object.assign(Q, Q0); shutF.clear(); emit(); const i = document.querySelector('.bin-find input'); if (i) i.value = ''; }
// 적는 동안에는 보관함 전체를 다시 그리지 않고 찾기 칸만 두고 나머지를 바꿔요 (잠깐 쉬었다가: 그림이 수천 장이어도 글자가 밀리지 않게)
let findT = 0, findQ = '';
function refind(now) { clearTimeout(findT); if (now) refind0(); else findT = setTimeout(refind0, 140); }
function refind0() {
  const el = document.querySelector('.bin-panel'), tree = el && el.querySelector('.bin-tree'), at = el && el.querySelector('.bin-find'); if (!tree || !at) return;
  const inp = at.querySelector('input'); if (inp && inp.value !== Q.text) inp.value = Q.text;   // 적는 사이 작업을 바꾸면 찾기가 풀리니 칸도 비워요
  [...picked].forEach(id => { if (!state.project.media.some(m => m.id === id && !m.hidden)) picked.delete(id); });
  USED = usedIds(); EDITED = editedIds(); HIT = hitSet(); ORDER = new Map(picked.size > 1 ? [...picked].map((id, i) => [id, i + 1]) : []);
  const all = mediaIn(null), foot = el.querySelector('.bin-foot');
  el.querySelectorAll('.bin-hits').forEach(x => x.remove()); at.after(...[hitsRow(all.length)].filter(Boolean));
  tree.replaceWith(treeEl()); if (foot) foot.remove(); if (all.length) el.append(footEl());
  const q = JSON.stringify(Q); if (q !== findQ) { findQ = q; el.scrollTop = 0; }   // 찾을 말이 바뀌었으면 맨 위부터
  el.binBase = baseKey(); el.panelKey = null;   // 패널 틀이 다음에 꼭 다시 견주게 (이 자리에서 바꾼 것을 모르니까요)
}
function findKey(e) {
  if (e.isComposing) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (e.target.value) { e.target.value = ''; Q.text = ''; shutF.clear(); refind(true); } else { e.target.blur(); const t = document.querySelector('.bin-tree'); if (t) t.focus({ preventScroll: true }); } }
  else if (e.key === 'ArrowDown' || e.key === 'Enter') {   // 찾은 첫 그림으로 가서 골라요 (Enter를 한 번 더 누르면 지금 작업실에 놓여요)
    e.preventDefault(); refind(true); const first = document.querySelector('.bin-tree .media'); if (!first) return;
    first.focus({ preventScroll: true }); first.scrollIntoView({ block: 'nearest' }); picked.clear(); picked.add(first.dataset.id); anchor = first.dataset.id; lastFold = (mediaOf(first.dataset.id) || {}).folder || null; emit();
  }
}
// 찾기 칸으로 (Ctrl+F): 보관함이 안 보이면 보여 줘요
function focusFind() {
  const go = () => { const i = document.querySelector('.bin-find input'); if (!i || !i.offsetParent) return false; i.focus(); i.select(); return true; };
  if (go()) return;
  const t = document.querySelector('.zone-tab[data-panel="media"]'); if (t) t.click(); else run('panel.media');   // 접힌 자리면 펴고, 없으면 제자리에 붙여요
  setTimeout(() => { if (!go()) setTimeout(go, 150); }, 30);
}
function filterMenu(e) {
  const r = e.currentTarget.getBoundingClientRect();
  showMenu([{ head: '보관함 거르기' },
    { label: 'NAI 정보 있는 그림만', checked: Q.nai, run: () => run('bin.filterNai') },
    { label: '사용 중인 그림만', checked: Q.use === 'used', run: () => run('bin.filterUsed') },
    { label: '안 쓰는 그림만', checked: Q.use === 'unused', run: () => run('bin.filterUnused') },
    '-',
    { label: '프롬프트 전체에서 찾기…', run: () => { if (Q.text.trim()) settings.set('naiFind', Q.text.trim()); run('nai.find'); } },
    { label: '찾기·거르기 모두 풀기', disabled: !finding(), run: clearFind }], r.left, r.bottom + 2, e.currentTarget);
}
function findRow(n) {
  const k = fmtKeys(keysOf('bin.find') || '');
  return h('div.bin-find', { style: 'flex:1 0 100%;min-width:0;display:flex;gap:2px;align-items:center;padding:1px 0 3px' },
    h('input.text', { type: 'search', value: Q.text, placeholder: '찾기: 이름·폴더·프롬프트', 'aria-label': '보관함에서 찾기', style: 'flex:1;height:26px',
      title: `그림 이름, 폴더 이름, 그림에 든 NAI 프롬프트에서 찾아요. 여러 낱말을 적으면 모두 들어간 그림만, 태그처럼 찾으려면 쉼표로 나눠요 (blue eyes, smile).${k ? ` ${k}로 여기에 와요.` : ''} ↓·Enter 찾은 첫 그림으로, Esc 지우기`,
      oninput: e => { Q.text = e.target.value; shutF.clear(); refind(); }, onkeydown: findKey }),
    h('button.icon-btn' + (Q.nai || Q.use ? '.on' : ''), { title: '거르기: NAI 정보 있음·사용 중·안 쓰는 그림', 'aria-label': '보관함 거르기', 'aria-pressed': String(!!(Q.nai || Q.use)), onclick: filterMenu }, funnel()),
    h('button.icon-btn', { title: '보관함 차례 바꾸기 (이름·넣은 차례·크기)', 'aria-label': '보관함 차례 바꾸기', disabled: n < 2, onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(sortItems(), r.left, r.bottom + 2, e.currentTarget); } }, sortIcon()));
}
// 찾는 중일 때 위쪽 줄: 찾은 수, 건 조건, 모두 고르기, 풀기
function hitsRow(n) {
  if (!finding()) return null;
  const k = HIT ? HIT.size : 0, left = Q.text.trim() ? promptsLeft() : 0, what = [Q.nai && 'NAI 정보 있음', Q.use === 'used' && '사용 중', Q.use === 'unused' && '안 쓰는 그림'].filter(Boolean);
  return h('div.bin-hits', { role: 'status', style: 'flex:1 0 100%;min-width:0;display:flex;gap:4px;align-items:center;padding:0 2px 3px;font-size:calc(11px*var(--fs,1));color:var(--faint)' },
    h('span', { style: 'flex:1;min-width:0;line-height:1.35' }, `${n}장 가운데 ${k}장` + (what.length ? ' · ' + what.join(' · ') : '') + (left ? ` · 프롬프트를 읽는 중 (${left}장 남음)` : '')),
    k ? h('button.btn.small', { title: '찾은 그림을 모두 골라요 (Ctrl+A). Enter로 지금 작업실에 놓아요', onclick: () => run('bin.pickAll') }, '모두 고르기') : null,
    h('button.icon-btn.small', { title: '찾기·거르기 풀기', 'aria-label': '찾기·거르기 풀기', onclick: clearFind }, icon('close', 12)));
}
// 아래 안내 줄: 2장 넘게 골랐으면 번호 차례와 '풀기', 아니면 지금 작업실에서 두 번 누르면 어떻게 되는지
function footEl() {
  const r = room(), how = r === 'cut' ? (quickPlace() ? '누르면 컷으로 놓여요.' : '두 번 누르면 컷으로 놓여요.') : r === 'video' ? '두 번 누르면 장면으로 들어가요.' : r === 'batch' ? '두 번 누르면 이미지 작업실에서 열어요.' : '두 번 누르면 레이어로 올라가요.';
  return h('div.bin-foot', null, picked.size > 1
    ? [h('span', null, `고른 ${picked.size}장은 번호 차례대로 놓여요.`), h('button.btn.small', { title: '고르기 풀기 (Esc)', onclick: () => run('bin.unpick') }, '풀기')]
    : h('span', null, how + ' Ctrl·Shift로 여러 장을 고르면 번호가 붙어요.'));
}
// 폴더 나무 (찾는 중이면 찾은 그림과 그 폴더만)
function treeEl() {
  const roots = folders().filter(f => !f.parent), loose = mediaIn(null, false), all = mediaIn(null);
  const tree = target(h('div.bin-tree', {
    tabindex: '-1', 'data-id': 'bin-tree',
    oncontextmenu: e => { e.preventDefault(); showMenu([{ label: '그림 넣기…', run: () => pick(false) }, { label: '폴더째 넣기…', run: () => pick(true) }, { label: '새 폴더…', run: () => run('bin.newFolder') }, '-', { label: '찾기…', keys: keysOf('bin.find'), run: focusFind }, { label: '거르기: NAI 정보 있는 그림만', checked: Q.nai, run: () => run('bin.filterNai') }, { label: '거르기: 안 쓰는 그림만', checked: Q.use === 'unused', run: () => run('bin.filterUnused') }, ...(finding() ? [{ label: '찾기·거르기 풀기', run: clearFind }] : []), '-', { label: finding() ? '찾은 그림 모두 고르기' : '모두 고르기', keys: 'Ctrl+A', disabled: !all.length, run: () => run('bin.pickAll') }, { label: '고르기 풀기', keys: 'Escape', disabled: !picked.size, run: () => run('bin.unpick') }, '-', ...sortItems().map(x => ({ ...x, label: '차례: ' + x.label, disabled: all.length < 2 })), '-', { label: '보관함 전체를 폴더째 저장…', disabled: !all.length, run: () => run('bin.saveAll') }, { label: '보관함 전체 일괄 처리…', disabled: !all.length, run: () => batchOn('all') }, { label: '모든 그림의 NAI 정보 지우기', disabled: !mayMeta(all), run: () => stripAsk(all, '보관함의 모든') }], e.clientX, e.clientY); },
    onclick: e => { if (e.target === tree && picked.size) { picked.clear(); emit(); } },
  }), null);
  if (!all.length && !roots.length) tree.append(h('p.empty', null, '그림이나 폴더를 여기로 끌어다 놓으세요. 폴더째 넣으면 하위 폴더까지 그 모양 그대로 들어와요. 영상·소리 파일도 넣어 두었다가 영상 작업실에서 써요.'));
  else if (HIT && !HIT.size) tree.append(h('p.empty', null, Q.text.trim() ? `'${Q.text.trim()}'${Q.nai || Q.use ? '(거르기와 함께)' : ''}에 맞는 그림이 없어요. ` : '거르기에 맞는 그림이 없어요. ', h('button.btn.small', { onclick: clearFind }, '찾기·거르기 풀기')));
  else tree.append(...roots.map(f => folderEl(f, 0)).filter(Boolean), grid(loose) || '');
  return tree;
}
// 보관함 모양을 정하는 값(고르기는 빼고). 이 값이 그대로면 다시 그리지 않고, 고른 것만 바뀌었으면 표시만 고쳐요
// 찾는 중이면 찾을 말·거르기와, 뒤에서 읽어 적은 프롬프트 수도 넣어요 (프롬프트가 더 적히면 찾은 것을 다시 맞춰요)
let lastBase = '';
const promptCount = () => state.project.media.reduce((a, m) => a + (m.prompt ? 1 : 0), 0);
// 보관함에 안 보이는 그림(붓질·흰칠로 생긴 것)은 빼고 봐요: 붓질할 때마다 보관함 목록 전체를 다시 그리지 않게 (그림이 천 장이면 그것만으로 손이 밀려요)
const baseKey = () => { const p = state.project, vis = p.media.filter(m => !m.hidden), vs = new Set(vis.map(m => m.id)); return JSON.stringify([p.id, room(), settings.get('binClick') || '', vis.map(m => [m.id, m.name, m.folder || 0, m.meta ? 1 : 0]), folders().map(f => [f.id, f.name, f.parent || 0]), [...closed], vis.reduce((a, m) => a + (state.thumbs.has(m.id) ? 1 : 0), 0), [...usedIds()].filter(id => vs.has(id)), [...editedIds()], finding() ? [Q, [...shutF], Q.text.trim() ? [promptCount(), promptsLeft() > 0] : 0] : 0]); };
// 찾기 칸에 초점이 있는 동안에는 패널 틀이 보관함을 다시 그리지 않아요 (적던 칸이 사라지지 않게). 그사이 그림이 들어오거나 빠지거나
// 뒤에서 프롬프트가 더 적히면 찾기 칸은 두고 나머지만 그 자리에서 다시 맞춰요
onChange(() => { const a = document.activeElement, el = a && a.closest && a.closest('.bin-find') && a.closest('.bin-panel'); if (el && state.project && el.binBase !== baseKey()) refind(); });
export const binPanel = {
  title: '보관함',
  // 레이어를 끄는 동안처럼 보관함과 상관없는 변화에는 그대로 둬요 (그림이 수백 장이어도 다른 일이 느려지지 않게)
  key() { lastBase = baseKey(); return lastBase + '|' + [...picked].join(','); },
  // 고른 것만 바뀌었으면 썸네일을 새로 만들지 않고 표시(골라짐·번호·아래 줄)만 고쳐요
  patch(el) {
    if (el.binBase !== lastBase || [...picked].some(id => !el.querySelector(`.media[data-id="${id}"]`))) return false;
    const order = new Map(picked.size > 1 ? [...picked].map((id, i) => [id, i + 1]) : []);
    for (const b of el.querySelectorAll('.media')) {
      const id = b.dataset.id, on = picked.has(id), no = order.get(id); let o = b.querySelector('.media-order');
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      if (no) { if (!o) { o = h('span.media-order'); b.querySelector('.media-pic').append(o); } o.textContent = String(no); o.setAttribute('aria-label', `${no}번째로 고름`); } else if (o) o.remove();
    }
    const f = el.querySelector('.bin-foot'); if (f) f.replaceWith(footEl());
    return true;
  },
  render(el) {
    const p = state.project, all = mediaIn(null);
    [...picked].forEach(id => { if (!p.media.some(m => m.id === id && !m.hidden)) picked.delete(id); });
    USED = usedIds(); EDITED = editedIds(); HIT = hitSet(); ORDER = new Map(picked.size > 1 ? [...picked].map((id, i) => [id, i + 1]) : []);
    const bar = h('div.bin-bar', { style: 'flex-wrap:wrap' },
      h('button.icon-btn', { title: '파일 넣기 (그림·영상·소리)', 'aria-label': '그림 넣기', onclick: () => pick(false) }, icon('imagePlus')),
      h('button.icon-btn', { title: '폴더째 넣기 (하위 폴더까지 그대로)', 'aria-label': '폴더째 넣기', onclick: () => pick(true) }, icon('folderIn')),
      h('button.icon-btn', { title: '새 폴더', 'aria-label': '새 폴더', onclick: () => run('bin.newFolder') }, icon('folderPlus')),
      h('button.icon-btn', { title: 'R2에서 그림 가져오기 (Cloudflare R2)', 'aria-label': 'R2에서 그림 가져오기', onclick: () => run('r2.open') }, icon('cloud')),
      h('span.grow'),
      h('button.icon-btn', { title: '보관함 전체를 폴더째 저장', 'aria-label': '폴더째 저장', disabled: !all.length, onclick: () => run('bin.saveAll') }, icon('folderOut')),
      findRow(all.length), hitsRow(all.length));
    el.classList.add('flush', 'bin-panel'); el.append(bar, treeEl());
    if (all.length) el.append(footEl());
    el.binBase = baseKey();
  },
};

// 보관함에 초점이 있을 때의 키: Delete·Backspace 빼기, Enter 놓기, F2 이름 바꾸기, Ctrl+A 모두 고르기, Esc 고르기 풀기, 화살표·Home·End로 옮겨 다니기.
// 작업실의 같은 키(레이어·컷·장면 지우기, 컷 옮기기)보다 먼저 받아야 엉뚱한 것이 지워지지 않아요. 그래서 이 파일을 읽을 때 window에 맨 먼저 붙여요
function walkKey(tree, cur, e) {
  const items = [...tree.querySelectorAll('.fold, .media')], i = items.indexOf(cur), k = e.key, r = cur && cur.getBoundingClientRect(); let to = null;
  if (!cur || i < 0) to = items[0];
  else if (cur.classList.contains('fold') && (k === 'ArrowLeft' || k === 'ArrowRight')) {
    const fid = cur.dataset.fold, f = folderById(fid), shut = folds().has(fid);
    if (k === 'ArrowLeft' && !shut) { folds().add(fid); emit(); return; }
    if (k === 'ArrowRight' && shut) { folds().delete(fid); emit(); return; }
    to = k === 'ArrowLeft' ? (f && f.parent ? tree.querySelector(`.fold[data-fold="${f.parent}"]`) : null) : items[i + 1];
  }
  else if (k === 'ArrowLeft') to = items[i - 1];
  else if (k === 'ArrowRight') to = items[i + 1];
  else if (k === 'Home') to = items[0];
  else if (k === 'End') to = items.at(-1);
  else {   // 위·아래: 바로 위·아래 줄에서 가로 자리가 가장 가까운 것
    const down = k === 'ArrowDown', cx = r.left + r.width / 2, R = new Map(items.map(x => [x, x.getBoundingClientRect()]));
    const cand = items.filter(x => (down ? R.get(x).top >= r.bottom - 2 : R.get(x).bottom <= r.top + 2));
    if (cand.length) {
      const edge = down ? Math.min(...cand.map(x => R.get(x).top)) : Math.max(...cand.map(x => R.get(x).bottom));
      to = cand.filter(x => (down ? R.get(x).top - edge : edge - R.get(x).bottom) < 4).reduce((a, x) => { const d = Math.abs(R.get(x).left + R.get(x).width / 2 - cx); return !a || d < a[1] ? [x, d] : a; }, null)[0];
    }
  }
  if (!to) return;
  to.focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest' });
  if (!to.classList.contains('media')) return;
  const id = to.dataset.id, ms = [...tree.querySelectorAll('.media')].map(x => x.dataset.id), a = ms.indexOf(anchor);
  if (e.shiftKey && a >= 0) { const b = ms.indexOf(id); picked.clear(); (a <= b ? ms.slice(a, b + 1) : ms.slice(b, a + 1).reverse()).forEach(x => picked.add(x)); }
  else if (!(e.ctrlKey || e.metaKey)) { picked.clear(); picked.add(id); anchor = id; }
  lastFold = (mediaOf(id) || {}).folder || null; emit();
}
function binKey(e) {
  const t = e.target; if (!t || !t.closest || e.defaultPrevented || document.querySelector('.dlg-back')) return;   // 메뉴를 닫은 Esc 같은 것은 건너뛰어요
  const panel = t.closest('.bin-panel'); if (!panel || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
  const k = keyName(e), tree = t.closest('.bin-tree'), mEl = t.closest('.media'), fEl = t.closest('.fold'), id = mEl && mEl.dataset.id, f = fEl && folderById(fEl.dataset.fold);
  const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); }, sel = () => (picked.has(id) ? [...picked] : [id]);
  // 보관함 안의 Delete는 늘 보관함 것만. Shift·Ctrl·Alt를 함께 눌러도 컷·장면을 지우지 않아요 (컷·영상 작업실은 Shift+Delete도 지우기라서)
  if (e.key === 'Delete' || e.key === 'Backspace') { stop(); if (id) removeAsk(sel(), true); else if (f) folderDelAsk(f, true); else if (tree && picked.size) removeAsk([...picked], true); return; }
  if (!tree) return;   // 위쪽 단추 줄에서는 나머지 키를 그대로 둬요
  if (k === 'Enter' || (k === 'Space' && f)) { stop(); if (id) place(sel()); else if (f) { folds().has(f.id) ? folds().delete(f.id) : folds().add(f.id); emit(); } }
  else if (k === 'F2') { stop(); if (id) renameAsk(id); else if (f) folderRenameAsk(f); }
  else if (k === 'Ctrl+A') { stop(); run('bin.pickAll'); }
  else if (k === 'Escape' && picked.size) { stop(); run('bin.unpick'); }
  else if (/^(Ctrl\+)?(Shift\+)?(Arrow(Left|Right|Up|Down)|Home|End)$/.test(k)) { stop(); walkKey(tree, mEl || fEl, e); }
}
addEventListener('keydown', binKey, true);

export function registerBinCmds() {
  rooms().catch(() => {});
  addCmd({ id: 'file.openFolder', title: '폴더째 넣기…', menu: '파일', keys: 'Ctrl+Shift+I', words: '폴더 불러오기 import', run: () => pick(true) });
  addCmd({ id: 'bin.newFolder', title: '보관함에 새 폴더…', menu: '파일', group: 'bin', run: async () => { const n = await askText('새 폴더 이름', '새 폴더', '만들기'); if (n) newFolder(n); } });
  addCmd({ id: 'bin.saveAll', title: '보관함 전체를 폴더째 저장…', menu: '파일', group: 'bin', keys: 'Ctrl+Shift+S', words: '내보내기 export zip', enabled: () => mediaIn(null).length > 0, run: () => saveDialog(mediaIn(null), { title: '보관함 전체 저장', zipName: state.project.name + '.zip' }) });
  addCmd({ id: 'bin.strip', title: '모든 그림의 NAI 정보 지우기', menu: '파일', group: 'bin', words: '메타데이터 프롬프트 metadata', enabled: () => mayMeta(mediaIn(null)), run: () => stripAsk(mediaIn(null), '보관함의 모든') });
  // 보관함 고르기·놓기·빼기: 우클릭과 보관함 안의 키(Enter·Delete·F2·Ctrl+A·Esc)로도 해요
  const any = () => picked.size > 0, sortOk = () => mediaIn(null).length > 1;
  addCmd({ id: 'bin.place', title: '보관함에서 고른 그림을 지금 작업실에 놓기', menu: null, words: '레이어 컷 장면 넣기 올리기', enabled: any, run: () => place([...picked]) });
  addCmd({ id: 'bin.pickAll', title: '보관함 그림 모두 고르기 (찾는 중이면 찾은 그림만)', menu: null, words: '전체 선택', enabled: () => mediaIn(null).length > 0, run: () => { picked.clear(); shownNow(null).forEach(m => picked.add(m.id)); emit(); } });
  addCmd({ id: 'bin.unpick', title: '보관함 고르기 풀기', menu: null, words: '선택 해제', enabled: any, run: () => { picked.clear(); emit(); } });
  addCmd({ id: 'bin.rename', title: '보관함에서 고른 그림 이름 바꾸기…', menu: null, words: '이름 변경', enabled: () => picked.size === 1, run: () => renameAsk([...picked][0]) });
  addCmd({ id: 'bin.move', title: '보관함에서 고른 그림을 다른 폴더로…', menu: null, words: '옮기기 이동', enabled: any, run: () => moveAsk([...picked]) });
  addCmd({ id: 'bin.remove', title: '보관함에서 고른 그림 빼기…', menu: null, words: '지우기 삭제', enabled: any, run: () => removeAsk([...picked]) });
  addCmd({ id: 'bin.sortName', title: '보관함을 이름 차례로 (1, 2, 10)', menu: '파일', group: 'binSort', words: '정렬 숫자 순서', enabled: sortOk, run: () => { if (sortMedia('name') === false) toast('이미 이름 차례예요.'); } });
  addCmd({ id: 'bin.sortTime', title: '보관함을 넣은 차례로', menu: '파일', group: 'binSort', words: '정렬 순서 시간', enabled: sortOk, run: () => { if (sortMedia('time') === false) toast('이미 넣은 차례예요.'); } });
  addCmd({ id: 'bin.sortSize', title: '보관함을 큰 그림부터', menu: '파일', group: 'binSort', words: '정렬 순서 크기', enabled: sortOk, run: () => { if (sortMedia('size') === false) toast('이미 큰 그림부터예요.'); } });
  // 찾기·거르기: Ctrl+F는 어느 작업실에서든 보관함 찾기 칸으로 (작업실마다 쓰는 Ctrl+F는 없어요)
  addCmd({ id: 'bin.find', title: '보관함에서 찾기 (이름·폴더·프롬프트)', menu: '파일', group: 'bin', keys: 'Ctrl+F', words: '검색 찾기 search 프롬프트 태그 거르기 필터 filter', run: focusFind });
  const flt = (id, title, words, on, flip) => addCmd({ id, title, menu: null, words: '보관함 거르기 필터 filter ' + words, checked: on, enabled: () => mediaIn(null).length > 0 || on(), run: () => setQ(flip()) });
  flt('bin.filterNai', '보관함: NAI 정보 있는 그림만', '메타데이터 프롬프트 노벨', () => Q.nai, () => ({ nai: !Q.nai }));
  flt('bin.filterUsed', '보관함: 사용 중인 그림만', '쓰는 놓은', () => Q.use === 'used', () => ({ use: Q.use === 'used' ? '' : 'used' }));
  flt('bin.filterUnused', '보관함: 안 쓰는 그림만', '쓰지 않는 정리 안쓰는', () => Q.use === 'unused', () => ({ use: Q.use === 'unused' ? '' : 'unused' }));
  addCmd({ id: 'bin.findClear', title: '보관함 찾기·거르기 풀기', menu: null, words: '검색 필터 해제', enabled: finding, run: clearFind });
}
