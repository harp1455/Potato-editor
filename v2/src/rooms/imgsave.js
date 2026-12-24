// 이미지 작업실의 '저장': 한 번 골라 둔 폴더(저장할 곳)에 그림판을 원래 이름으로 바로 써요. 같은 이름은 덮어써서 고친 것이 그 자리에 바로 반영돼요.
// 내보내기(Ctrl+E)는 다른 곳에 따로 만드는 사본이고, 저장은 '고친 그림판'을 기억해 두었다가 Ctrl+S 한 번에 그 폴더로 반영해요.
// 고친 그림판: 그림판 내용(크기·바탕·레이어 값)의 짧은 서명이 마지막으로 저장한 때(저장한 적 없으면 연 때)와 다른 그림판. 서명은 작업에 남아서 다시 켜도 이어져요
import { h, fmtKeys } from '../ui/dom.js';
import { state, emit, onChange, patchMedia, history, heldWhat, idb, folderPath } from '../core/store.js';
import { settings } from '../core/settings.js';
import { keysOf } from '../core/cmd.js';
import { appApi, writeInto, download, saveFiles } from '../core/files.js';
import { toast, dialog, busy } from '../ui/overlay.js';
import { flatten, originOf, extOf, fileSafe, naiTail, exportGuard, pickField, FW, metaOpts } from './image.js';
import { fitBake, fitField } from './imgfit.js';   // 용량 맞추기
import { fitTail } from '../core/fitsize.js';

// ---- 고친 그림판 알아보기 ----
// 서명: 픽셀이 아니라 그림판 값(크기·바탕·레이어 목록)의 글을 짧게 줄인 것. 이름·검토 표시·안내선은 빼요 (이름만 바꾼 것은 고친 게 아니에요)
const fnv = s => { let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36) + '.' + s.length.toString(36); };
export const sigOf = c => fnv(JSON.stringify([c.w, c.h, c.bg || '', c.layers]));
const sigs = () => state.project.fileSig || {};
// 되돌리기 기록과 상관없이 작업에 남겨요 (저장한 뒤 되돌려도 '저장했다'는 사실은 그대로). 늘 새 묶음으로 바꿔 끼워요
const putSigs = add => patchMedia(null, { fileSig: { ...sigs(), ...add } });
// 기록 한 칸마다 한 번만 세요 (그림판이 많아도 다시 그릴 때마다 글을 만들지 않게). 처음 보는 그림판(방금 연 것)은 지금 모양을 '안 고친 것'으로 적어 둬요
let memo = { it: null, pid: null, fs: null, n: -1, ids: new Set() }, baseQ = null;
function changedIds() {
  const p = state.project, it = history.items[history.at] || null;
  if (memo.it === it && memo.pid === p.id && memo.fs === p.fileSig && memo.n === p.canvases.length) return memo.ids;
  const fs = sigs(), ids = new Set(), fresh = {};
  for (const c of p.canvases) { const s = sigOf(c); if (!(c.id in fs)) fresh[c.id] = s; else if (fs[c.id] !== s) ids.add(c.id); }
  memo = { it, pid: p.id, fs: p.fileSig, n: p.canvases.length, ids };
  if (Object.keys(fresh).length) { baseQ = { ...(baseQ || {}), ...fresh }; queueMicrotask(() => { const q = baseQ; baseQ = null; if (q) putSigs(Object.fromEntries(Object.entries(q).filter(([id]) => !(id in sigs())))); }); }
  return ids;
}
export const isChanged = c => !!c && changedIds().has(c.id);
export const changedList = () => { const ids = changedIds(); return state.project.canvases.filter(c => ids.has(c.id)); };

// ---- 저장할 곳과 설정 ----
// 설정(이 컴퓨터에 남아요): 형식·화질·크기·NAI 정보·뒤에 붙일 말·같은 이름이면·하위 폴더·바로 저장. 저장할 곳은 작업마다 (작업에 이름·경로, 브라우저 폴더 허락은 저장 공간에)
export const saveOpt = () => ({ fmt: 'same', q: 92, k: 1, meta: 'strip', suffix: '', clash: 'over', dirs: false, auto: false, ...(settings.get('imgSave') || {}) });
export const target = () => state.project.saveTo || null;   // { name, path(설치판) }
const canDir = () => !!appApi() || !!window.showDirectoryPicker;   // 폴더에 바로 쓸 수 있는지 (아니면 내려받기)
const handles = new Map();   // 작업 id → 브라우저가 준 폴더 (저장 공간에도 'save:작업 id'로 남겨요)
const leafOf = p => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p);
export async function pickTarget() {
  const T = appApi(), pid = state.project.id;
  if (T) {
    let dir = null; try { dir = await T.dialog.open({ directory: true, title: '그림을 저장할 폴더 고르기', defaultPath: (target() || {}).path || undefined }); } catch (e) { toast('폴더 고르는 창을 열지 못했어요. (' + String((e && e.message) || e).slice(0, 80) + ')', 'err'); return false; }
    if (!dir || Array.isArray(dir)) return false;
    patchMedia(null, { saveTo: { name: leafOf(dir), path: dir } }); return true;
  }
  if (!window.showDirectoryPicker) return false;
  let d = null;
  try { d = await window.showDirectoryPicker({ id: 'potato-save', mode: 'readwrite' }); }
  catch (e) { if (!e || e.name !== 'AbortError') toast('폴더를 고르지 못했어요. 이 폴더는 브라우저가 막아 둔 곳일 수 있어요. 다른 폴더를 골라 주세요.', 'err'); return false; }
  handles.set(pid, d); try { await idb.put('blobs', 'save:' + pid, d); } catch (_) { /* 이번 실행 동안만 기억해요 */ }
  patchMedia(null, { saveTo: { name: d.name } }); return true;
}
// 저장할 곳에 쓸 수 있는지. gesture = 사람이 누른 때라 허락을 다시 물어도 돼요. 결과 { to } 또는 { why: none | perm | gone }
async function access(gesture) {
  const t = target(), T = appApi(), pid = state.project.id; if (!t) return { why: 'none' };
  if (T) { if (!t.path) return { why: 'none' }; let ok = false; try { ok = await T.fs.exists(t.path); } catch (_) { /* 없다고 봐요 */ } return ok ? { to: { path: t.path } } : { why: 'gone' }; }
  let d = handles.get(pid); if (!d) { try { d = await idb.get('blobs', 'save:' + pid); } catch (_) { /* 없어요 */ } if (d) handles.set(pid, d); }
  if (!d || !d.queryPermission) return { why: 'none' };   // 복제한 작업이거나 브라우저 저장 공간을 비웠어요: 다시 골라요
  const o = { mode: 'readwrite' }; let q = 'prompt'; try { q = await d.queryPermission(o); } catch (_) { /* 물어봐요 */ }
  if (q !== 'granted' && gesture) try { q = await d.requestPermission(o); } catch (_) { /* 못 받았어요 */ }
  return q === 'granted' ? { to: { handle: d } } : { why: 'perm' };
}
const again = then => ({ label: '다른 폴더 고르기', run: async () => { if (await pickTarget()) then(); } });

// 저장 설정 창. go = 처음 저장할 때 (다 고르면 저장까지 해요: 저장할 곳을 아직 안 골랐으면 그 단추에서 골라요). 결과 Promise<true면 그대로 저장>
export function saveDialog(go = false) {
  return new Promise(res => {
    const O = saveOpt(), can = canDir(); let ok = false;
    const where = h('b.save-where'), pickB = h('button.btn.small', { onclick: async () => { if (await pickTarget()) show(); } });
    const show = () => { const t = target(); where.textContent = !can ? '내려받기' : t ? t.name : '아직 고르지 않았어요'; pickB.textContent = t ? '바꾸기…' : '폴더 고르기…'; pickB.hidden = !can; };
    const qv = h('span.field-unit', null, String(O.q)), qi = h('input.range', { type: 'range', min: 50, max: 100, value: O.q, 'aria-label': '화질', oninput: e => { O.q = +e.target.value; qv.textContent = e.target.value; } }), qrow = h('label.field', null, h('span.field-name.w', FW, '화질'), qi, qv);
    const fit = fitField(O, () => O.fmt === 'png' || O.fmt === 'same');   // 용량 맞추기 (원래 형식이면 PNG일 수 있어요)
    const lossy = () => { const on = O.fmt !== 'png'; qi.disabled = !on; qrow.style.opacity = on ? '' : '.45'; qrow.title = on ? 'JPG·WebP에만 쓰여요' : 'PNG는 화질을 낮추지 않아요'; fit.sync(); };
    const chk = (k, label, title, off) => h('label.check', { title }, h('input', { type: 'checkbox', checked: !!O[k] && !off, disabled: !!off, 'aria-label': label, onchange: e => { O[k] = e.target.checked; } }), label);
    const body = h('div.vid-form', null,
      h('div.field', null, h('span.field-name.w', FW, '저장할 곳'), where, pickB),
      can ? null : h('p.dlg-text', null, '이 브라우저는 폴더에 바로 저장하지 못해서 내려받기(여러 장은 ZIP)로 저장해요. 크롬·엣지나 설치판은 고른 폴더에 바로, 같은 이름은 덮어써서 저장해요.'),
      h('div.field-row', null, pickField(O, '형식', 'fmt', [['same', '원래 형식'], ['png', 'PNG (가장 깨끗함)'], ['jpg', 'JPG (작은 용량)'], ['webp', 'WebP (작고 선명)']], false, lossy), pickField(O, '크기', 'k', [[0.5, '절반'], [1, '원래 크기'], [2, '2배']], true)),
      qrow, fit,
      pickField(O, 'NAI 정보', 'meta', metaOpts),
      h('label.field', null, h('span.field-name.w', FW, '파일 이름'), h('input.text', { type: 'text', value: O.suffix, placeholder: '그림판 이름 그대로 (뒤에 붙일 말: 예 _고침)', 'aria-label': '뒤에 붙일 말', maxlength: 40, oninput: e => { O.suffix = e.target.value; } })),
      can ? pickField(O, '같은 이름', 'clash', [['over', '덮어쓰기 (고친 것이 그 자리에 바로)'], ['num', '번호 붙여 새로 ((2), (3)…)']]) : null,
      chk('dirs', '보관함 폴더 모양대로 하위 폴더 만들기', '폴더째 연 그림은 보관함의 폴더 이름으로 하위 폴더를 만들어 그 안에 저장해요'),
      chk('auto', '고칠 때마다 바로 저장 (손을 멈추고 2초 뒤)', '저장할 폴더를 골랐을 때만 돼요. 고친 그림판을 한 장씩 조용히 저장해요. 자동 흰칠을 확인하지 않은 그림판과 AI 일이 도는 동안은 기다려요.', !can),
      h('p.dlg-text', null, `저장은 그림판 이름으로 고른 폴더에 바로 써요. 처음 그림을 연 폴더를 고르면 고친 그림이 원래 파일 자리에 그대로 반영돼요. 고친 그림판은 탭 이름 옆에 ●가 붙고, ${fmtKeys(keysOf('file.saveChanged')) || '고친 그림판 모두 저장'}로 한 번에 저장해요. 다른 곳에 따로 한 장 만들 때는 내보내기(${fmtKeys(keysOf('file.export')) || '파일 메뉴'})를 써요.`));
    const keep = () => settings.set('imgSave', { fmt: O.fmt, q: O.q, k: O.k, meta: O.meta, suffix: String(O.suffix || '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40), clash: O.clash, dirs: !!O.dirs, auto: !!O.auto && can, cap: O.cap });
    const d = dialog({ title: '그림 저장 설정', body, onClose: () => res(ok), buttons: [{ label: '취소' }, { label: go ? '저장하기' : '확인', primary: true, run: () => {
      keep(); armAuto();
      if (go && can && !target()) { pickTarget().then(p => { if (p) { ok = true; d.close(); } else show(); }); return false; }   // 저장할 곳을 아직 안 골랐으면 지금 골라요 (누른 그 자리에서)
      ok = true;
    } }] });
    show(); lossy();
  });
}

// ---- 저장하기 ----
let busyN = 0, queue = Promise.resolve();   // 한 번에 하나씩 (자동 저장과 Ctrl+S가 겹쳐도 차례로)
export const saving = () => busyN > 0;
// list = 저장할 그림판들. auto = 고칠 때마다 바로 저장 (묻지 않고 조용히). 결과 true면 저장했어요
export function saveCanvases(list, auto = false) { const r = queue.then(() => run1(list, auto)); queue = r.catch(() => {}); return r; }
async function run1(list, auto) {
  const now = () => list.map(c => state.project.canvases.find(x => x.id === c.id)).filter(Boolean);   // 그사이 되돌리기 등으로 바뀌었으면 지금 그림판으로 (지운 것은 빼요)
  list = now(); if (!list.length) return false;
  const can = canDir();
  if (!auto) {
    if (exportGuard.ask && !await exportGuard.ask(list, '그래도 저장하기')) return false;   // 자동 흰칠을 확인하지 않은 그림판이 있으면 내보낼 때처럼 물어요
    if (can ? !target() : !settings.get('imgSave')) {   // 처음: 저장할 곳과 설정을 고르고 바로 저장해요
      if (!await saveDialog(true)) return false;
      list = now(); if (!list.length) return false;
    }
  }
  return write(list, saveOpt(), auto);
}
async function write(list, O, quiet) {
  const can = canDir(), keep = O.meta === 'keep', t = target();
  let to = null;
  if (can) {
    const a = await access(!quiet);
    if (!a.to) {
      if (quiet) { autoStop = a.why; emit(); return false; }   // 자동 저장은 묻지 않아요: 표시만 하고 Ctrl+S를 기다려요
      const nm = t ? `'${t.name}'` : '저장할';
      if (a.why === 'none') { if (await pickTarget()) return write(list, O, quiet); return false; }
      toast(a.why === 'gone' ? `${nm} 폴더를 찾지 못했어요. 옮기거나 지웠을 수 있어요. 저장할 폴더를 다시 골라 주세요.` : `${nm} 폴더에 쓸 허락을 받지 못했어요. 다시 저장하면 허락을 또 물어요. 다른 폴더에 저장하려면 '다른 폴더 고르기'를 눌러요.`, 'err', again(() => saveCanvases(list)));
      return false;
    }
    to = a.to;
  }
  busyN++; emit();
  const b = !quiet && list.length > 1 ? busy(`그림을 저장하는 중이에요. 0 / ${list.length}`) : null, done = {}, files = [], used = new Set(); let n = 0, bumped = 0, err = null;
  try {
    for (const [i, c] of list.entries()) {
      const s = sigOf(c), src = originOf(c), ext = (O.fmt === 'same' ? extOf(src) || 'png' : O.fmt).toLowerCase();
      const dir = O.dirs && src && src.folder ? folderPath(src.folder).split('/').map(fileSafe).join('/') + '/' : '';
      const r = await fitBake(c, await flatten(c), ext, O.k, O.q, keep, O.cap); n += r.n;   // 용량 맞추기로 PNG를 바꿨으면 이름 끝도 바뀌어요
      let rel = dir + fileSafe(c.name + (O.suffix || '')) + '.' + r.ext, k = 2; const base = rel;
      while (used.has(rel.toLowerCase())) rel = base.replace(/(\.[^./]+)$/, m => `(${k++})${m}`);   // 한 번에 저장하는 그림판끼리 이름이 같으면 서로 덮지 않게
      used.add(rel.toLowerCase());
      if (to) { const got = await writeInto(to, rel, r.blob, O.clash !== 'num'); if (got !== rel) bumped++; files.push({ name: got, blob: r.blob, fit: r.fit }); used.add(got.toLowerCase()); }
      else files.push({ name: rel, blob: r.blob, fit: r.fit });
      done[c.id] = s; if (b) b.set(`그림을 저장하는 중이에요. ${i + 1} / ${list.length}`);
    }
  } catch (e) { err = e; }
  if (b) b.done('');
  let ok = !err;
  if (!to && files.length && !err) ok = files.length === 1 ? await download(files[0].blob, files[0].name.split('/').pop()) : !!await saveFiles(files, fileSafe(state.project.name) + ' 그림판.zip');   // 폴더에 못 쓰는 브라우저: 내려받기
  if (to || ok) putSigs(Object.fromEntries(Object.entries(done)));   // 쓴 것만 '저장함'으로 (그사이 또 고쳤으면 그대로 ● 이에요)
  busyN--; if (ok) autoStop = null; emit();
  const nm = to ? (t ? t.name : '') : '', saved = Object.keys(done).length;
  if (err) {
    const gone = err && (err.name === 'NotFoundError' || /not ?found|no such|cannot find|os error 2|os error 3/i.test(String(err.message || err)));
    const msg = (saved ? `그림 ${saved}장은 저장했지만 나머지는 저장하지 못했어요. ` : '그림을 저장하지 못했어요. ') + (gone ? `'${nm}' 폴더를 찾지 못했어요. 옮기거나 지웠다면 다시 골라 주세요.` : err.name === 'NotAllowedError' ? `'${nm}' 폴더에 쓸 허락이 없어요.` : `(${String(err.message || err).slice(0, 80)})`);
    if (quiet) { autoStop = 'err'; emit(); }
    toast(msg, 'err', to ? again(() => saveCanvases(list)) : null);
    return false;
  }
  if (!ok) return false;
  if (quiet) return true;   // 자동 저장은 탭의 ●가 사라지는 것으로 알려요
  const tail = naiTail(list, files, keep, n) + fitTail(files, O.cap) + (bumped ? ' 같은 이름이 있어서 번호를 붙였어요.' : '');
  const what = files.length === 1 ? `그림 1장('${files[0].name.split('/').pop()}')을` : `그림 ${files.length}장을`;
  if (to) toast(`${what} '${nm}'에 저장했어요.` + tail);
  else toast(`${what} 내려받기로 저장했어요.` + tail);
  return true;
}
export const saveChanged = () => { const L = changedList(); if (!L.length) { toast(state.project.canvases.length ? `고친 그림판이 없어요. 모두 저장돼 있어요.${target() ? ` (저장할 곳: '${target().name}')` : ''}` : '열린 그림판이 없어요.'); return Promise.resolve(false); } return saveCanvases(L); };

// ---- 고칠 때마다 바로 저장 ----
// 손을 멈추고 AUTO.ms 뒤에 고친 그림판을 한 장씩 저장해요. 큰 그림판도 멈추지 않게 한 장마다 쉬고, AI 일이 도는 동안(되돌리기를 쉬는 동안)과 누르고 있는 동안은 기다려요
export const AUTO = { ms: 2000 };
let autoT = 0, autoStop = null, down = false, lastIt = null;
addEventListener('pointerdown', () => { down = true; }, true); addEventListener('pointerup', () => { down = false; }, true); addEventListener('pointercancel', () => { down = false; }, true);
const autoOn = () => saveOpt().auto && canDir() && !!target();
function armAuto(ms = AUTO.ms) { clearTimeout(autoT); if (autoOn()) autoT = setTimeout(autoRun, ms); }
async function autoRun() {
  if (!autoOn() || autoStop) return;
  if (down || saving() || heldWhat().length || document.querySelector('.dlg-back')) { armAuto(); return; }
  const c = changedList().find(c => !(c.czr && !c.czr.ok)); if (!c) return;   // 자동 흰칠을 확인하지 않은 그림판은 직접 저장할 때까지 기다려요
  if (await saveCanvases([c], true)) armAuto(300);
}

// ---- 표시: 탭 줄의 '저장 안 한 그림판 N' ----
export function unsavedChip() {
  const n = changedIds().size, k = fmtKeys(keysOf('file.saveChanged')), t = target();
  if (!n && !saving()) return null;
  const stop = autoStop && autoOn() ? (autoStop === 'perm' ? ' 바로 저장이 폴더 허락을 기다려요. 한 번 눌러 주세요.' : ' 바로 저장을 쉬고 있어요. 눌러서 저장하면 다시 해요.') : '';
  return h('button.doc-unsaved', { title: `고친 뒤 저장하지 않은 그림판이에요. 눌러서 모두 저장해요${k ? ` (${k})` : ''}.${t ? ` 저장할 곳: '${t.name}'.` : ''}${stop}`, onclick: () => saveChanged() }, saving() ? '저장하는 중…' : `● 저장 안 한 그림판 ${n}${stop ? ' !' : ''}`);
}

// 작업을 바꿀 때: 두고 온 작업에 저장 안 한 그림판이 있으면 한 번만 가볍게 알려요 (다시 그 작업으로 가서 저장해요)
let seen = { pid: null, name: '', n: 0 };
export function watchSaves() {
  onChange(() => {
    const p = state.project, it = history.items[history.at] || null, ids = changedIds();
    if (seen.pid && seen.pid !== p.id && seen.n) toast(`'${seen.name}' 작업에 저장 안 한 그림판이 ${seen.n}개 있어요. 그 작업으로 돌아가 ${fmtKeys(keysOf('file.saveChanged')) || '고친 그림판 모두 저장'}로 저장해요.`);
    if (seen.pid !== p.id) { autoStop = null; lastIt = it; }
    seen = { pid: p.id, name: p.name, n: ids.size };
    if (it !== lastIt) { lastIt = it; if (ids.size) armAuto(); }   // 새로 고친 것이 있을 때만 (보기만 바꾼 것으로는 저장하지 않아요)
  });
}
