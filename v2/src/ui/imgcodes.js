// 이미지 코드 폴더 정리 화면: 폴더 나누기 → 확정 → R2에 올리기 → 프롬프트 복사. R2 올리기(배포) 기능의 연장이에요.
// 계산은 core/imgcodes.js, R2와 이야기하는 일은 기존 R2 코드(core/r2*.js, ui/r2.js)를 그대로 써요. 지침서: docs/pote-studio-image-folder-spec.md
import { h } from './dom.js';
import { jo } from '../core/josa.js';
import { toast, dialog, confirmBox } from './overlay.js';
import { state } from '../core/store.js';
import { settings } from '../core/settings.js';
import { NS } from '../core/brand.js';
import { download, makeZip, saveFiles, fromPicker, fromDrop, appApi, stripMeta, extFor } from '../core/files.js';
import * as C from '../core/imgcodes.js';
import { profiles, profileById, currentProfile } from '../core/r2vault.js';
import { normPrefix } from '../core/r2deploy.js';
import { getClient, checkPublic, mediaOut, r2Media, fetchObject } from './r2.js';
import { prepNow, prepKeep, prepFields, codesPrep, sizeText, estimate, prepBlob, prepDecide, mixedKinds, prepOn } from './r2prep.js';
import { prepSig, grew, noWebp, GREW } from '../core/r2prep.js';
import { picked } from './bin.js';

// ---- 작품 코드표 저장 (이 PC에만. 키는 들어가지 않아요) ----
const IDX = NS + '.codes';
const readJ = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } };
export const tableList = () => readJ(IDX) || [];
export const loadTable = id => readJ(IDX + '.' + id);
export function saveTable(t, backup = false) {
  try {
    if (backup) { const was = localStorage.getItem(IDX + '.' + t.id); if (was) localStorage.setItem(IDX + '.' + t.id + '.bak', was); }
    localStorage.setItem(IDX + '.' + t.id, JSON.stringify(t));
    const L = tableList().filter(x => x.id !== t.id); L.unshift({ id: t.id, name: t.name, at: Date.now() }); localStorage.setItem(IDX, JSON.stringify(L));
    return true;
  } catch (_) { toast('코드표를 저장하지 못했어요. 저장 공간이 막혀 있어요. \'코드표 파일로 저장\'으로 따로 남겨 주세요.', 'err'); return false; }
}
export function removeTable(id) { localStorage.removeItem(IDX + '.' + id); localStorage.removeItem(IDX + '.' + id + '.bak'); localStorage.setItem(IDX, JSON.stringify(tableList().filter(x => x.id !== id))); }

const rulesNow = () => settings.get('codeRules') || C.RULES0, emoNow = () => settings.get('codeEmo') || C.EMO0, frameNow = () => settings.get('codeFrame') || C.FRAME0;
const copyText = async t => { try { await navigator.clipboard.writeText(t); return true; } catch (_) { const a = h('textarea', { style: 'position:fixed;opacity:0' }); a.value = t; document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (_) { /* 못 함 */ } a.remove(); return ok; } };
const clone = o => JSON.parse(JSON.stringify(o));
const STEPS = [['edit', '① 폴더 나누기'], ['files', '② 그림 맞추기'], ['up', '③ R2에 올리기'], ['prompt', '④ 프롬프트 복사']];

// init = { pf(연결 id), dir(작품 폴더), id(열 작품) }
export function codesDialog(init = {}) {
  let T = null, tab = 'edit', filter = '', client = null, rows = null, run = null, phase = 'form', notes = [], errs = [], fixOff = new Set(), skipMissing = false, swapOut = '', lastPaste = '', dragId = '';
  const sel = new Set();          // 체크한 에셋
  const F = new Map();            // 에셋 id → [그림 { name, dir, get(), media, url }]
  const P = new Map();            // 에셋 id → 겹쳤을 때 고른 차례
  let lost = [];                  // 못 맞춘 그림
  let est = null;                 // 올릴 그림 크기 어림
  const urls = [];
  const U = { only: 'changed', clash: 'skip', backup: false, checkUrl: true, meta: 'strip', ...(settings.get('codeUp') || {}) };
  const body = h('div.ic'), stat = h('p.dlg-text.r2-status', { role: 'status' });
  // 올리는 중에만 닫기를 막아요. 그 밖에는 ×·Esc·'닫기'로 닫혀요 (바깥을 잘못 눌러 넣은 그림이 사라지지는 않게)
  const busyNow = () => { if (run) { toast('올리는 중이에요. 먼저 \'멈추기\'를 눌러 주세요.'); return false; } };
  const d = dialog({ title: '이미지 코드 폴더 정리', wide: true, outside: false, guard: busyNow, body, buttons: [{ label: '닫기', run: busyNow }], onClose: () => { urls.forEach(u => URL.revokeObjectURL(u)); } });
  d.el.classList.add('r2-dlg', 'r2-big', 'ic-dlg');
  const tell = (t, kind = '') => { stat.textContent = t; stat.className = 'dlg-text r2-status' + (kind ? ' ' + kind : ''); };
  const keep = () => { if (T) saveTable(T); };
  const modeName = () => (T.rounds.length ? '이어서 작업' : T.src ? '첫 정리' : '새 작품 처음 올리기');
  const dirNow = () => normPrefix(T.r2.dir) || C.dirOfPrefix(T.prefix);
  const pfNow = () => profileById(T.r2.pf);
  function autoPrefix(force) { const p = pfNow(), dir = normPrefix(T.r2.dir); if (p && p.publicUrl && dir && (force || !T.prefix)) T.prefix = p.publicUrl.replace(/\/+$/, '') + '/' + dir; }
  function open(t, first = false) {
    T = t; sel.clear(); F.clear(); P.clear(); lost = []; rows = null; phase = 'form'; notes = []; errs = []; filter = ''; fixOff = new Set();
    if (first && init.pf && !T.r2.pf) T.r2.pf = init.pf; if (first && init.dir && !T.r2.dir) T.r2.dir = normPrefix(init.dir);
    if (!T.r2.pf && currentProfile()) T.r2.pf = currentProfile().id;
    autoPrefix(false); tab = 'edit'; noExt = !T.suffix; draw();
  }

  // ---- 프롬프트 읽기 ----
  function readPrompt(text, how = null) {
    const p = C.parsePrompt(text); notes = []; errs = [];
    if (p.kind === 'none') { errs = ['코드 목록(01=무표정 같은 줄)을 찾지 못했어요.']; return draw(); }
    const dup = p.errors.filter(e => e.includes('두 번')); if (dup.length) { errs = dup; return draw(); }
    if (p.kind === 'flat') {
      if (T.rounds.length) { errs = ['이 작품은 이미 폴더로 정리돼 있어요. 정리된 프롬프트(# A 코드… 모양)를 붙여넣어 주세요.']; return draw(); }
      const nt = C.fromFlat(p, { rules: rulesNow(), emo: emoNow(), name: T.name }); nt.id = T.id; nt.r2 = T.r2; nt.src = text; if (!nt.prefix) nt.prefix = T.prefix; T = nt;
      notes = ['자동 제안이에요. 폴더 코드와 이름을 확인하고 고쳐 주세요. \'확정\'을 누르기 전까지는 번호가 고정되지 않아요.'];
    } else {
      const had = T.assets.length > 0, s = C.syncTidy(p, had ? clone(T) : null, T.name, how || {});
      if (s.errors.length) { errs = s.errors; return draw(); }
      if (had && !how && (s.diff.labels.length || s.diff.lost.length)) return askSync(text, s.diff);   // 이름이 다르거나 프롬프트에 없는 에셋이 있으면 먼저 물어요
      if (!had) { s.table.id = T.id; s.table.r2 = T.r2; if (!s.table.prefix) s.table.prefix = T.prefix; }
      T = s.table; T.src = text; notes = s.notes.length ? s.notes : [had ? '코드표와 프롬프트가 같아요. 바뀐 것은 0건이에요.' : ''];
    }
    if (!p.addr) notes.push('주소 형식 줄을 찾지 못했어요. \'③ R2에 올리기\'에서 주소 앞부분을 직접 적어 주세요.');
    if (!T.r2.dir && T.prefix) T.r2.dir = C.dirOfPrefix(T.prefix);
    sel.clear(); keep(); draw();
  }

  function askSync(text, diff) {
    const few = (l, f) => l.slice(0, 6).map(f).join(', ') + (l.length > 6 ? ' …' : '');
    const lab = h('select.text', { 'aria-label': '이름이 다를 때', 'data-k': 'syncLabels' }, [['prompt', '프롬프트의 이름으로 고치기'], ['table', '코드표의 이름 그대로 두기']].map(([v, x]) => h('option', { value: v }, x)));
    const mis = h('select.text', { 'aria-label': '프롬프트에 없을 때', 'data-k': 'syncMissing' }, [['keep', '그대로 두기 (목록에 다시 넣어요)'], ['drop', '삭제 예정으로 두기 (확정하면 번호가 비어요)']].map(([v, x]) => h('option', { value: v }, x)));
    dialog({ title: '코드표와 프롬프트가 달라요', body: h('div.r2-form.ic-ask', null,
      diff.labels.length ? h('p.dlg-text', null, `이름이 다른 에셋 ${diff.labels.length}개: ${few(diff.labels, x => `${x.addr} ${x.was} → ${x.now}`)}`) : null, diff.labels.length ? lab : null,
      diff.lost.length ? h('p.dlg-text', null, `코드표에는 있는데 프롬프트에 없는 에셋 ${diff.lost.length}개: ${few(diff.lost, x => `${x.addr} ${x.label}`)}`) : null, diff.lost.length ? mis : null),
      buttons: [{ label: '취소' }, { label: '이대로 읽기', primary: true, run: () => { readPrompt(text, { labels: lab.value, missing: mis.value }); } }] });
  }

  // ---- 그림 넣기 ----
  const srcOfFile = x => ({ name: x.file.name, dir: x.dir || '', get: async () => x.file, file: x.file });
  const srcOfMedia = m => ({ name: m.r2 ? m.r2.k.split('/').pop() : m.name, dir: m.r2 ? m.r2.k.split('/').slice(0, -1).join('/') : '', get: null, media: m });
  function addSources(list) {
    if (!list.length) { toast('그림이 없어요.'); return; }
    if (!T.assets.length) {   // 새 작품: 그림에서 시작
      const r = C.fromFiles(list, { rules: rulesNow(), name: T.name }); r.table.id = T.id; r.table.r2 = T.r2; r.table.prefix = T.prefix; T = r.table;
      for (const [id, f] of r.files) F.set(id, [f]);
      notes = ['그림에서 새 작품을 만들었어요. 이름과 폴더를 확인하고 고쳐 주세요. 숫자뿐인 파일 이름은 이름을 비워 뒀어요.']; tab = 'edit';
    } else {
      const m = C.matchFiles(T, list);
      for (const [id, fs] of m.by) F.set(id, [...(F.get(id) || []), ...fs]);
      lost.push(...m.lost);
      toast(`그림 ${list.length}장 가운데 ${list.length - m.lost.length}장을 맞췄어요.${m.lost.length ? ` 못 맞춘 ${m.lost.length}장은 아래에서 골라 주세요.` : ''}`);
    }
    keep(); draw();
  }
  const pickFiles = folder => { const i = h('input', { type: 'file', multiple: true, accept: 'image/*', style: 'display:none', ...(folder ? { webkitdirectory: '' } : {}) }); i.onchange = () => { addSources(fromPicker(i.files).map(srcOfFile)); i.remove(); }; document.body.append(i); i.click(); };
  const fromBin = () => { const ms = state.project.media.filter(m => picked.has(m.id) && !m.hidden && m.type !== 'video' && m.type !== 'audio'); if (!ms.length) { toast('보관함에서 그림을 먼저 골라 주세요.'); return; } addSources(ms.map(srcOfMedia)); };
  const fromR2Media = () => { const dir = dirNow(), ms = r2Media().filter(m => m.r2.pf === T.r2.pf && dir && m.r2.k.startsWith(dir)); if (!ms.length) { toast('이 작품 폴더에서 가져온 그림이 보관함에 없어요.'); return; } addSources(ms.map(srcOfMedia)); };
  const chosen = id => { const l = F.get(id) || []; return l.length === 1 ? l[0] : l.length > 1 && P.has(id) ? l[P.get(id)] : null; };
  const thumb = s => { if (!s.file) return null; if (!s.url) { s.url = URL.createObjectURL(s.file); urls.push(s.url); } return h('img.ic-th', { src: s.url, alt: '' }); };

  // ---- 그리기 ----
  function head() {
    const L = tableList();
    return h('div.ic-head', null,
      h('select.text', { 'aria-label': '작품', 'data-k': 'work', onchange: e => { const v = e.target.value; if (v === '+') open(C.newTable('새 작품')); else { const t = loadTable(v); if (t) open(t); } } },
        [...(L.some(x => x.id === T.id) ? [] : [h('option', { value: T.id, selected: true }, T.name + ' (저장 전)')]), ...L.map(x => h('option', { value: x.id, selected: x.id === T.id }, x.name)), h('option', { value: '+' }, '+ 새 작품')]),
      h('input.text', { type: 'text', value: T.name, 'aria-label': '작품 이름', 'data-k': 'name', placeholder: '작품 이름', onchange: e => { T.name = e.target.value.trim() || '새 작품'; keep(); draw(); } }),
      h('span.ic-mode', { 'data-k': 'mode' }, modeName()), h('span.grow'),
      h('button.btn.small', { 'data-act': 'rules', onclick: rulesDialog }, '내 코드 규칙…'),
      h('button.btn.small', { 'data-act': 'saveJson', title: '코드표를 파일로 남겨요. 다른 PC로 옮기거나 백업할 때 써요. 키는 들어가지 않아요', onclick: () => download(new Blob([JSON.stringify(T, null, 1)], { type: 'application/json' }), `${T.name}-코드표.json`) }, '코드표 파일로 저장'),
      h('button.btn.small', { 'data-act': 'loadJson', onclick: loadJson }, '코드표 파일 가져오기'),
      h('button.btn.small', { 'data-act': 'delWork', onclick: async () => { if (await confirmBox('이 작품의 코드표 지우기', `'${T.name}'의 코드표를 이 PC에서 지워요. R2의 파일과 프롬프트는 그대로예요. 빈 번호 기록도 함께 사라져요.`, '지우기', true)) { removeTable(T.id); open(C.newTable('새 작품')); } } }, '지우기'));
  }
  function loadJson() {
    const i = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
    i.onchange = async () => { try { const t = JSON.parse(await i.files[0].text()); if (!t || t.v !== 1 || !Array.isArray(t.folders) || !Array.isArray(t.assets)) throw 0; saveTable(t); open(t); toast('코드표를 가져왔어요.'); } catch (_) { toast('코드표 파일이 아니에요.', 'err'); } i.remove(); };
    document.body.append(i); i.click();
  }
  const stepBar = () => h('div.ic-steps', { role: 'tablist' }, STEPS.map(([k, t]) => h('button.ic-step' + (tab === k ? '.on' : ''), { role: 'tab', 'aria-selected': String(tab === k), 'data-tab': k, onclick: () => { if (run) return; tab = k; tell(''); draw(); } }, t)));
  const msgs = () => [errs.map(e => h('p.dlg-text.r2-status.err', { 'data-k': 'err' }, e)), notes.filter(Boolean).map(n => h('p.dlg-text.ic-note', { 'data-k': 'note' }, n))];
  function draw() {
    const pane = tab === 'edit' ? editPane() : tab === 'files' ? filesPane() : tab === 'up' ? upPane() : promptPane();
    body.replaceChildren(head(), stepBar(), h('div.ic-pane', { 'data-pane': tab }, [pane].flat(Infinity)), stat);
  }

  // ① 폴더 나누기
  function startPane() {
    const ta = h('textarea.text.ic-ta', { 'data-k': 'paste', 'aria-label': '프롬프트 붙여넣기', placeholder: '프롬프트를 통째로 붙여넣어 주세요. 01=무표정 같은 한 줄 번호 목록도, 이미 정리한 # A 코드(감정표현) 목록도 읽어요.', spellcheck: 'false' });
    return [
      h('p.dlg-text', null, '이미지 코드를 폴더(영문 코드)로 나누고, 그 구조에 맞는 프롬프트를 함께 만들어요. 한번 확정한 번호는 바뀌지 않고, 빈 번호는 비워 둬요.'),
      msgs(),
      h('h3.ic-h', null, '프롬프트에서 시작 (이미 쓰는 작품)'), ta,
      h('div.r2-row', null, h('button.btn.primary', { 'data-act': 'read', onclick: () => readPrompt(ta.value) }, '읽기')),
      h('h3.ic-h', null, '그림에서 시작 (새 작품 처음 올리기)'),
      h('p.dlg-text', null, '그림 하나가 에셋 하나가 돼요. 하위 폴더가 있으면 폴더 하나로 나눠요. 여기에 그림이나 폴더를 끌어다 놓아도 돼요.'),
      h('div.r2-row', null, h('button.btn', { 'data-act': 'pickFiles', onclick: () => pickFiles(false) }, '그림 고르기…'), h('button.btn', { 'data-act': 'pickDir', onclick: () => pickFiles(true) }, '폴더 고르기…'), h('button.btn', { 'data-act': 'fromBin', onclick: fromBin }, `보관함에서 고른 그림 ${picked.size}장으로`))];
  }
  function folderRow(f, i, pv) {
    const n = T.assets.filter(a => a.folder === f.id && !a.gone).length, bad = C.codeProblem(T, f.code, f);
    return h('div.ic-frow' + (filter === f.id ? '.on' : '') + (f.drop ? '.gone' : ''), { 'data-folder': f.code },
      h('input.text.ic-code' + (bad ? '.bad' : ''), { type: 'text', value: f.code, maxLength: 6, 'aria-label': '폴더 코드', title: bad || (f.ok && f.ok !== f.code ? `확정하면 이 폴더의 주소가 전부 바뀌어요 (${f.ok} → ${f.code})` : '영어 대문자로 시작, 6자까지'), spellcheck: 'false', onchange: e => { f.code = e.target.value.trim().toUpperCase(); keep(); draw(); } }),
      h('input.text.ic-fname', { type: 'text', value: f.name, 'aria-label': '폴더 이름', placeholder: '이름 (머리말 괄호 안)', onchange: e => { f.name = e.target.value.trim(); keep(); draw(); } }),
      h('span.ic-fn', { title: '에셋 수 · 다음에 줄 번호' }, `${n}개 · 다음 ${C.pad(Math.max(f.last, ...[...pv.values()].filter(x => x.code === f.code).map(x => x.n), 0) + 1)}`),
      h('button.btn.small', { title: '위로', 'aria-label': '위로', disabled: i === 0, onclick: () => { T.folders.splice(i - 1, 0, T.folders.splice(i, 1)[0]); keep(); draw(); } }, '▲'),
      h('button.btn.small', { title: '아래로', 'aria-label': '아래로', disabled: i === T.folders.length - 1, onclick: () => { T.folders.splice(i + 1, 0, T.folders.splice(i, 1)[0]); keep(); draw(); } }, '▼'),
      f.drop ? h('button.btn.small', { title: '지우려던 폴더를 되살려요', 'data-act': 'undelFolder', onclick: () => { f.drop = false; keep(); draw(); } }, '되살리기')
        : h('button.btn.small', { title: '폴더 지우기', 'aria-label': '폴더 지우기', 'data-act': 'delFolder', disabled: T.folders.filter(x => !x.drop).length < 2, onclick: () => delFolder(f) }, '✕'));
  }
  function delFolder(f) {
    const inside = T.assets.filter(a => a.folder === f.id && !a.gone), others = T.folders.filter(x => x !== f && !x.drop);
    const done = () => { if (f.ok) f.drop = true; else T.folders.splice(T.folders.indexOf(f), 1); if (filter === f.id) filter = ''; keep(); draw(); };
    if (!inside.length) return done();
    const s = h('select.text', { 'aria-label': '옮길 폴더' }, others.map(x => h('option', { value: x.id }, `${x.code} ${x.name}`)));
    dialog({ title: `'${f.code}' 폴더 지우기`, body: h('div.r2-form', null, h('p.dlg-text', null, `안에 있는 에셋 ${inside.length}개를 옮길 폴더를 골라 주세요. 옮긴 에셋은 그 폴더의 다음 번호를 받고, 원래 번호는 비게 돼요.`), s), buttons: [{ label: '취소' }, { label: '옮기고 지우기', primary: true, run: () => { C.moveAssets(T, inside.map(a => a.id), s.value); done(); } }] });
  }
  function addFolderRow() {
    const code = h('input.text.ic-code', { type: 'text', maxLength: 6, placeholder: '코드', 'aria-label': '새 폴더 코드', 'data-k': 'newCode', spellcheck: 'false' }), name = h('input.text.ic-fname', { type: 'text', placeholder: '이름 (예: 군인모드)', 'aria-label': '새 폴더 이름', 'data-k': 'newName' });
    const from = h('select.text', { 'aria-label': '이름 복사', 'data-k': 'copyFrom', title: '모드 폴더는 감정 이름을 되풀이하는 일이 많아요. 고르면 그 폴더의 에셋 이름을 새 에셋으로 복사해요' }, [h('option', { value: '' }, '빈 폴더로'), ...T.folders.map(x => h('option', { value: x.id }, `${x.code}의 이름 복사`))]);
    return h('div.ic-frow.new', null, code, name, from, h('button.btn.small', { 'data-act': 'addFolder', onclick: () => {
      const c = code.value.trim().toUpperCase(), bad = C.codeProblem(T, c); if (bad) { toast(bad, 'err'); return; }
      const f = C.addFolder(T, c, name.value.trim());
      if (from.value) for (const a of T.assets.filter(x => x.folder === from.value && !x.gone)) C.addAsset(T, f.id, a.label);
      filter = f.id; keep(); draw();
    } }, '폴더 추가'),
    (T.gone || []).length ? h('select.text.ic-back', { 'aria-label': '지운 폴더 되살리기', 'data-k': 'restore', title: '확정한 뒤 지운 폴더를 같은 코드로 되살려요. 번호는 쓰던 다음부터 이어져요', onchange: e => { const f = C.restoreFolder(T, e.target.value); if (f) { filter = f.id; toast(`'${f.code}' 폴더를 되살렸어요. 다음 번호는 ${C.pad(f.last + 1)}${jo(C.pad(f.last + 1), '이에요/예요')}.`); keep(); draw(); } } }, [h('option', { value: '' }, '지운 폴더 되살리기…'), ...T.gone.map(g => h('option', { value: g.code }, `${g.code} ${g.name}`))]) : null);
  }
  function assetRow(a, pv, uses) {
    const p = pv.get(a.id), f = C.folderOf(T, a.folder), was = a.hist.at(-1) || (a.old ? C.pad(a.old) : ''), moved = a.cur && f && a.cur.code !== (f.ok || f.code);
    const st = a.gone ? '삭제 예정' : !a.cur ? '추가' : moved ? '이동 예정' : f && f.ok && f.ok !== f.code ? '코드 바뀜' : '';
    const nf = (F.get(a.id) || []).length;
    const canDrag = !a.cur && !a.gone;
    return h('div.ic-arow' + (a.gone ? '.gone' : ''), { 'data-asset': a.label, 'data-id': a.id,
      ondragover: e => { if (dragId || [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.currentTarget.classList.add('over'); } },
      ondragleave: e => e.currentTarget.classList.remove('over'),
      ondrop: e => {
        e.currentTarget.classList.remove('over');
        if (dragId) { e.preventDefault(); e.stopPropagation(); const id = dragId; dragId = ''; if (C.reorder(T, id, a.id)) { keep(); draw(); } return; }
        const fs = [...(e.dataTransfer.files || [])].filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(f.name)); if (!fs.length || a.gone) return;
        e.preventDefault(); e.stopPropagation(); F.set(a.id, [...(F.get(a.id) || []), ...fs.map(f => srcOfFile({ file: f, dir: '' }))]); toast(`'${a.label || '이름 없는 에셋'}'에 그림 ${fs.length}장을 맞췄어요.`); draw();
      } },
      h('input', { type: 'checkbox', checked: sel.has(a.id), 'aria-label': '고르기', onchange: e => { e.target.checked ? sel.add(a.id) : sel.delete(a.id); foot(); } }),
      h('span.ic-was', { title: '지난 주소' }, canDrag ? h('span.ic-grip', { draggable: 'true', title: '끌어서 순서를 바꿔요 (확정 전인 에셋만)', 'data-grip': a.label, ondragstart: e => { dragId = a.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', a.id); }, ondragend: () => { dragId = ''; } }, '⠿') : null, moved ? C.addrOf(T, a) : was),
      h('input.text.ic-label' + (!a.label ? '.bad' : ''), { type: 'text', value: a.label, 'aria-label': '이름', placeholder: '이름 필요', disabled: a.gone, onchange: e => { a.label = e.target.value.trim(); e.target.classList.toggle('bad', !a.label); keep(); foot(); } }),
      h('select.text', { 'aria-label': '폴더', disabled: a.gone, onchange: e => { if (a.cur && e.target.value !== a.folder) toast('확정하면 주소가 바뀌고 원래 번호는 비게 돼요.'); a.folder = e.target.value; keep(); draw(); } }, uses.map(x => h('option', { value: x.id, selected: x.id === a.folder }, x.code))),
      h('span.ic-addr' + (p && p.temp ? '.temp' : ''), { 'data-k': 'addr', title: p && p.temp ? '예상 번호예요. 확정하면 고정돼요' : '확정된 주소' }, a.gone ? (a.cur ? C.addrOf(T, a) : '') : p ? p.code + '/' + C.pad(p.n) : ''),
      h('span.ic-st', { 'data-k': 'st' }, st),
      h('span.ic-file', { title: '맞춘 그림' }, nf > 1 && !P.has(a.id) ? `그림 ${nf}개 겹침` : nf ? '그림 있음' : ''),
      h('span.ic-up', { title: 'R2에 올렸는지' }, !a.cur || a.gone ? '' : a.up === 'yes' ? '올림' : a.up === 'redo' ? '다시 올려야 함' : '안 올림'));
  }
  function foot() {
    const el = body.querySelector('.ic-foot'); if (!el) return;
    const pend = C.pending(T), n = k => pend.filter(x => x.type === k).length, codeN = pend.filter(x => x.type === 'code').reduce((s, x) => s + x.n, 0);
    const first = !T.rounds.length, bak = loadTable(T.id + '.bak'), last = T.rounds.at(-1);
    const txt = pend.length ? `확정할 변경: 추가 ${n('add')}, 이동 ${n('move')}, 삭제 ${n('del')}${codeN ? `, 폴더 코드 바뀜 ${codeN}` : ''}` : '확정할 변경이 없어요.';
    el.replaceChildren(
      h('div.r2-row', null, h('span.dlg-text', null, `고른 에셋 ${sel.size}개`),
        h('select.text', { 'aria-label': '옮길 폴더', 'data-k': 'moveTo' }, T.folders.filter(x => !x.drop).map(x => h('option', { value: x.id }, `${x.code} ${x.name}`))),
        h('button.btn.small', { 'data-act': 'move', disabled: !sel.size, onclick: () => { const to = el.querySelector('[data-k=moveTo]').value, hit = T.assets.filter(a => sel.has(a.id) && a.cur && a.folder !== to).length; C.moveAssets(T, [...sel], to); sel.clear(); if (hit) toast(`확정하면 ${hit}개의 주소가 바뀌고 원래 번호는 비게 돼요.`); keep(); draw(); } }, '옮기기'),
        h('button.btn.small', { 'data-act': 'drop', disabled: !sel.size, onclick: () => { C.dropAssets(T, [...sel]); sel.clear(); keep(); draw(); } }, '지우기'), h('span.grow'),
        h('button.btn.small', { 'data-act': 'holes', onclick: showHoles }, '빈 번호 보기'),
        first ? h('button.btn.small', { 'data-act': 'reset', disabled: !T.src, title: '붙여넣은 프롬프트에서 자동 제안을 다시 만들어요', onclick: () => readPrompt(T.src) }, '처음 제안으로 되돌리기')
          : h('button.btn.small', { 'data-act': 'revert', disabled: !pend.length, onclick: () => { C.revert(T); sel.clear(); keep(); draw(); } }, '임시 변경 모두 취소'),
        bak && last && !last.out && !pend.length && bak.rounds.length === T.rounds.length - 1 && !T.assets.some(a => a.upAt && a.upAt > last.at) ? h('button.btn.small', { 'data-act': 'undoConfirm', title: '아직 올리지도 내보내지도 않은 직전 확정을 취소해요', onclick: async () => { if (await confirmBox('직전 확정 취소', '직전에 확정한 번호를 취소하고 확정 전으로 돌아가요.', '취소하기')) { localStorage.setItem(IDX + '.' + T.id, JSON.stringify(bak)); localStorage.removeItem(IDX + '.' + T.id + '.bak'); open(bak); } } }, '직전 확정 취소') : null),
      h('div.r2-row', null, h('span.dlg-text', { 'data-k': 'pend' }, txt), h('span.grow'), h('button.btn.primary', { 'data-act': 'confirm', disabled: !pend.length, onclick: doConfirm }, '확정 (번호 고정)')));
  }
  function showHoles() {
    const H = C.holes(T);
    dialog({ title: '빈 번호', body: H.length ? h('div.r2-rows', null, H.map(x => h('div.ic-hole', { 'data-hole': x.code + '/' + C.pad(x.n) }, h('b', null, x.code + '/' + C.pad(x.n)), ' ', x.label ? `예전: ${x.label}` : '')), h('p.dlg-text', null, '빈 번호는 다시 쓰지 않아요. 옛 대화의 이미지가 다른 그림으로 바뀌지 않게요.')) : h('p.dlg-text', null, '빈 번호가 없어요.'), buttons: [{ label: '닫기', primary: true }] });
  }
  async function doConfirm() {
    const pend = C.pending(T), n = k => pend.filter(x => x.type === k).length, codes = pend.filter(x => x.type === 'code');
    for (const f of T.folders) { const bad = C.codeProblem(T, f.code, f); if (bad) { toast(`폴더 '${f.code}': ${bad}`, 'err'); return; } }
    if (T.assets.some(a => !a.gone && !a.label)) { toast('이름이 빈 에셋이 있어요. 이름을 적은 뒤 확정해 주세요.', 'err'); return; }
    const redo = n('add') + n('move') + codes.reduce((s, x) => s + x.n, 0);
    const text = `추가 ${n('add')}개, 이동 ${n('move')}개, 삭제 ${n('del')}개${codes.length ? `, 폴더 코드 바뀜 ${codes.map(x => `${x.from} → ${x.to} (주소 ${x.n}개가 바뀝니다)`).join(', ')}` : ''}. 올려야 할 그림은 ${redo}개예요. 확정하면 번호가 고정되고, 그 뒤로는 바뀌지 않아요.`;
    if (!await confirmBox('확정 (번호 고정)', text, '확정')) return;
    saveTable(T, true);
    try { C.confirm(T); } catch (e) { toast(e.message, 'err'); return; }
    keep(); sel.clear(); notes = ['확정했어요. 이제 \'③ R2에 올리기\'로 올리고 \'④ 프롬프트 복사\'에서 새 프롬프트를 복사해 주세요.']; rows = null; phase = 'form'; draw();
  }
  function editPane() {
    if (!T.assets.length && !T.folders.length) return startPane();
    const pv = C.preview(T), uses = T.folders.filter(x => !x.drop), list = T.assets.filter(a => !filter || a.folder === filter);
    const ta = h('textarea.text.ic-add', { 'data-k': 'newLabels', 'aria-label': '새 에셋 이름', placeholder: '새 에셋 이름 (쉼표나 줄바꿈으로 여러 개)', rows: 1 });
    const addTo = h('select.text', { 'aria-label': '넣을 폴더', 'data-k': 'addTo' }, uses.map(x => h('option', { value: x.id, selected: x.id === filter }, `${x.code} ${x.name}`)));
    const paste = h('textarea.text.ic-ta.short', { 'data-k': 'paste', 'aria-label': '프롬프트 다시 붙여넣기', placeholder: '고친 프롬프트를 다시 붙여넣으면 코드표와 맞춰 봐요.', spellcheck: 'false' }); if (errs.length) paste.value = lastPaste;
    const pane = [
      msgs(),
      h('div.ic-main', null,
        h('div.ic-folders', null, h('h3.ic-h', null, `폴더 ${uses.length}개`), T.folders.map((f, i) => folderRow(f, i, pv)), addFolderRow()),
        h('div.ic-assets', null,
          h('div.ic-chips', null, h('button.ic-chip' + (!filter ? '.on' : ''), { 'data-chip': '', onclick: () => { filter = ''; draw(); } }, `모두 ${T.assets.filter(a => !a.gone).length}`), uses.map(x => h('button.ic-chip' + (filter === x.id ? '.on' : ''), { 'data-chip': x.code, onclick: () => { filter = x.id; draw(); } }, `${x.code} ${T.assets.filter(a => a.folder === x.id && !a.gone).length}`)),
            h('span.grow'), h('label.check', null, h('input', { type: 'checkbox', 'data-act': 'all', checked: list.length > 0 && list.every(a => sel.has(a.id)), onchange: e => { for (const a of list) e.target.checked ? sel.add(a.id) : sel.delete(a.id); draw(); } }), '보이는 것 모두 고르기')),
          h('div.ic-arow.head', null, h('span'), h('span', null, '지난 주소'), h('span', null, '이름'), h('span', null, '폴더'), h('span', null, '주소'), h('span', null, '상태'), h('span', null, '그림'), h('span', null, 'R2')),
          h('div.ic-list', null, list.map(a => assetRow(a, pv, uses))),
          h('div.r2-row', null, addTo, ta, h('button.btn.small', { 'data-act': 'addAssets', onclick: () => { const names = ta.value.split(/[,\n]/).map(s => s.trim()).filter(Boolean); if (!names.length) return; for (const nm of names) C.addAsset(T, addTo.value, nm); keep(); draw(); } }, '에셋 추가')))),
      h('div.ic-foot'),
      h('details.ic-more', { open: errs.length > 0 }, h('summary', null, '프롬프트 다시 붙여넣기'), paste, h('div.r2-row', null, h('button.btn.small', { 'data-act': 'read', onclick: () => { lastPaste = paste.value; readPrompt(paste.value); } }, '읽어서 맞춰 보기')))];
    queueMicrotask(foot);
    return pane;
  }

  // 넣은 그림의 확장자가 섞였거나 작품의 확장자와 다르면 알려요. 'WebP로 맞추기'를 누르면 올릴 때 모두 WebP로 바꿔요 (작품 확장자가 다른 형식이면 .webp로)
  function extWarn() {
    const names = T.assets.filter(a => !a.gone).map(a => chosen(a.id)).filter(Boolean).map(s => s.name), kinds = C.extKinds(names), want = T.suffix.replace(/^\./, '').toLowerCase().replace('jpeg', 'jpg');
    if (prepFor().to === 'webp') return mixedKinds(kinds).some(k => k !== 'webp') ? h('p.dlg-text.ic-note', { 'data-k': 'extWarn' }, `넣은 그림(${kinds.join(', ')})은 올릴 때 모두 WebP로 바꿔요. 움직이는 그림은 그대로예요.`) : null;
    const msg = kinds.length > 1 ? `넣은 그림의 확장자가 섞여 있어요 (${kinds.join(', ')}). 'WebP로 맞추기'를 누르면 올릴 때 모두 WebP로 바꿔요.` : want && kinds.length && kinds[0] !== want ? `작품의 확장자는 .${want}인데 넣은 그림은 .${kinds[0]}${jo(kinds[0], '이에요/예요')}. 이대로면 이름만 .${want}${jo(want, '으로/로')} 올라가고 형식은 바뀌지 않아요.` : '';
    return msg ? h('div.r2-row', null, h('p.dlg-text.ic-note', { 'data-k': 'extWarn' }, msg), h('button.btn.small', { 'data-act': 'toWebp', title: T.suffix && want !== 'webp' ? `작품의 확장자를 .webp로 바꾸고, 올릴 때 그림을 WebP로 바꿔요` : '올릴 때 그림을 모두 WebP로 바꿔요. 이름(주소)은 그대로예요', onclick: toWebp }, 'WebP로 맞추기')) : null;
  }
  async function toWebp() {
    if (T.suffix && !/^\.webp$/i.test(T.suffix)) { await setSuffix('.webp'); if (!/^\.webp$/i.test(T.suffix)) return; }   // 이미 올린 에셋이 있으면 주소가 바뀐다고 먼저 물어요
    prepKeep({ ...prepNow(), to: 'webp' }); toast('올릴 때 그림을 모두 WebP로 바꿔요.'); draw();
  }

  // ② 그림 맞추기
  function filesPane() {
    const live = T.assets.filter(a => !a.gone), have = live.filter(a => (F.get(a.id) || []).length), dup = live.filter(a => (F.get(a.id) || []).length > 1), none = live.filter(a => !(F.get(a.id) || []).length);
    const toFolder = h('select.text', { 'aria-label': '새 에셋을 넣을 폴더', 'data-k': 'lostTo' }, T.folders.filter(x => !x.drop).map(x => h('option', { value: x.id }, `${x.code} ${x.name}`)));
    return [
      h('p.dlg-text', null, '올릴 그림을 넣어 주세요. 예전에 내보낸 폴더(코드/번호)나 옛 번호가 든 파일 이름(01.webp, DH_01_v2.png)은 알아서 맞춰요. R2에 이미 있는 그림은 넣지 않아도 R2 안에서 복사해요.'),
      h('div.r2-row', null, h('button.btn', { 'data-act': 'pickFiles', onclick: () => pickFiles(false) }, '그림 고르기…'), h('button.btn', { 'data-act': 'pickDir', onclick: () => pickFiles(true) }, '폴더 고르기…'), h('button.btn', { 'data-act': 'fromBin', onclick: fromBin }, `보관함에서 고른 그림 ${picked.size}장`), h('button.btn', { 'data-act': 'fromR2', title: '이 작품 폴더에서 가져와 고친 그림을 보관함에서 찾아 넣어요', onclick: fromR2Media }, '보관함의 이 작품 그림'),
        h('span.grow'), h('button.btn.small', { 'data-act': 'clearFiles', disabled: !F.size && !lost.length, onclick: () => { F.clear(); P.clear(); lost = []; draw(); } }, '넣은 그림 비우기')),
      h('p.dlg-text.r2-sum', { 'data-k': 'fsum' }, h('span', null, `맞춘 에셋 ${have.length}개`), h('span' + (lost.length ? '.err' : ''), null, `못 맞춘 그림 ${lost.length}장`), h('span' + (dup.some(a => !P.has(a.id)) ? '.err' : ''), null, `겹친 에셋 ${dup.length}개`), h('span', null, `그림 없는 에셋 ${none.length}개`)),
      extWarn(),
      dup.length ? h('div.ic-box', null, h('h3.ic-h', null, '같은 에셋에 맞는 그림이 여러 개예요. 하나를 골라 주세요.'), dup.map(a => h('div.ic-dup', { 'data-dup': a.label }, h('b', null, `${C.addrOf(T, a) || '임시'} ${a.label}`), F.get(a.id).map((s, i) => h('label.check', null, h('input', { type: 'radio', name: 'dup' + a.id, checked: P.get(a.id) === i, onchange: () => { P.set(a.id, i); draw(); } }), thumb(s), s.name))))) : null,
      lost.length ? h('div.ic-box', null, h('h3.ic-h', null, '못 맞춘 그림'),
        h('div.r2-row', null, toFolder, h('button.btn.small', { 'data-act': 'lostNew', title: '파일 이름을 에셋 이름 초안으로 써요', onclick: () => { for (const s of lost) { const st = C.stem(s.name), a = C.addAsset(T, toFolder.value, /^\d+$/.test(st) ? '' : st); F.set(a.id, [s]); } lost = []; keep(); tab = 'edit'; notes = ['그림으로 새 에셋을 만들었어요. 이름을 확인하고 확정해 주세요.']; draw(); } }, `이 그림 ${lost.length}장으로 새 에셋 만들기`)),
        h('div.ic-list.short', null, lost.map((s, i) => h('div.ic-lost', { 'data-lost': s.name }, thumb(s), h('span.r2-rk', null, (s.dir ? s.dir + '/' : '') + s.name),
          h('select.text', { 'aria-label': '에셋 고르기', onchange: e => { if (!e.target.value) return; F.set(e.target.value, [...(F.get(e.target.value) || []), s]); lost.splice(i, 1); draw(); } }, [h('option', { value: '' }, '에셋 고르기…'), ...none.map(a => h('option', { value: a.id }, `${C.addrOf(T, a) || '임시'} ${a.label}`))]))))) : null,
      none.length && none.length <= 400 ? h('details.ic-more', null, h('summary', { 'data-k': 'noneList' }, `그림 없는 에셋 ${none.length}개 보기`), h('p.dlg-text', null, none.map(a => `${C.addrOf(T, a) || '임시'} ${a.label}`).join(', '))) : null];
  }

  // ③ R2에 올리기
  const keepU = () => settings.set('codeUp', { only: typeof U.only === 'number' ? 'changed' : U.only, clash: U.clash, backup: U.backup, checkUrl: U.checkUrl, meta: U.meta });
  // 올릴 그림 준비(WebP·줄이기). 작품 확장자가 .png 같은 다른 형식이면 이름과 형식이 어긋나서 WebP로는 바꾸지 않아요 (주소는 늘 코드표의 확장자를 따라요)
  const lockWhy = () => (T.suffix && !/^\.webp$/i.test(T.suffix) ? `작품의 확장자가 ${T.suffix}라서 WebP로 바꾸지 않아요. 확장자를 .webp로 하거나 '확장자 없이 올리기'를 켜면 바꿀 수 있어요.` : '');
  const prepFor = () => { const p = prepNow(); return lockWhy() ? { ...p, to: 'keep' } : p; };
  // 밖으로 나가는 그림: NAI가 그림 속에 적어 둔 프롬프트를 지워요 (남기기를 고르면 원본 그대로). 지우다 실패하면 그 그림은 올리지 않아요. 그다음 준비(WebP·줄이기)
  // WebP로 바꾸니 오히려 커지면 원래 형식으로 올려요 (검수 37. 확장자 없는 주소만: 주소에 .webp가 붙는 작품은 이름과 형식이 어긋나지 않게 WebP 그대로). r = 그 줄 (까닭을 적어요)
  const ready = async (b, r = null) => {
    if (!b) return b; const keepN = U.meta === 'keep', x = keepN ? b : await stripMeta(b), p = prepFor(), y = await prepBlob(x, p, { keepNai: keepN });
    if (T.suffix || !grew(x, y)) return y;
    const p2 = noWebp(p), z = p2 ? await prepBlob(x, p2, { keepNai: keepN }) : x; if (r) r.note = GREW; return z;
  };
  const outOf = async (s, r) => ready(await s.get(), r);
  // R2에 있던 그림을 받아서 준비해 올려요 (R2 안 복사 대신. 받은 것은 임시 저장에 남아 다시 받지 않아요)
  const outR2 = async r => ready((await fetchObject(client, pfNow(), { key: r.r2src.key, etag: r.r2src.etag })).blob, r);
  // 이미 올린 에셋이 지금 준비 값(WebP·줄이기·NAI 정보)과 다르게 올라갔을 수 있는지 (검수 7). R2의 그림을 받아 바꾸지는 않아서, 그림을 다시 넣어야 바뀌어요
  const upSig = () => prepSig(prepFor()) + (U.meta === 'keep' ? ':n' : '');
  const oldPrep = () => T.assets.filter(a => a.cur && !a.gone && a.up === 'yes' && (a.prep ? a.prep !== upSig() : prepOn(prepFor())));
  const OLD_PREP = '바꾸려면 \'② 그림 맞추기\'에서 그 그림을 다시 넣고, \'올릴 것: 전체\'와 \'같은 이름이 있으면: 덮어쓰기\'를 골라 주세요';
  async function makePlan() {
    if (C.pending(T).length) { toast('확정하지 않은 변경이 있어요. \'① 폴더 나누기\'에서 먼저 확정해 주세요.', 'err'); return; }
    const dir = normPrefix(T.r2.dir); if (!dir) { tell('작품 폴더를 적어 주세요.', 'err'); return; }
    client = await getClient(T.r2.pf); if (!client) return;
    tell('R2를 살펴보는 중이에요.');
    try {
      const remote = await client.listAll(dir, { onPage: n => tell(`R2를 살펴보는 중이에요. ${n}개`) }), local = new Map();
      for (const a of T.assets) {
        const l = F.get(a.id) || []; if (!l.length || a.gone) continue;
        const s = chosen(a.id); if (!s) { local.set(a.id, { many: l.length }); continue; }
        if (s.media) { const o = await mediaOut(s.media, U.meta === 'keep', prepFor()); s.get = o.make; local.set(a.id, { name: s.name + (o.edited ? ' (고친 그림)' : ''), held: o.held }); }
        else local.set(a.id, { name: s.name });
      }
      rows = C.planUpload(T, { dir, only: U.only, local, remote, clash: U.clash }); for (const r of rows) r.img = true;
      const old = new Set(oldPrep().map(a => a.id));   // 지금 준비 값과 다르게 올라간 에셋: 건너뛰는 줄에 까닭을 적어요
      for (const r of rows) if (r.state === 'skip' && old.has(r.id)) r.why += r.how === 'put' ? ' (덮어쓰기를 고르면 지금 준비 값으로 바꿔 올려요)' : ' (준비 값을 바꿔도 그대로예요. 바꾸려면 그림을 다시 넣어 주세요)';
      const pp = prepFor(), byKey = new Map(remote.map(o => [o.key, o])), mine0 = rows;
      await codesPrep(rows, { p: pp, part: k => client.part(k), tell });   // R2 안 복사 가운데 손볼 그림은 받아서 바꿔 올려요
      for (const r of rows) { const s = r.how === 'put' && !r.r2src ? chosen(r.id) : null; r.size = s ? (s.file ? s.file.size : (s.media && s.media.size) || 0) : (byKey.get(r.from) || {}).size || 0; }
      phase = 'plan'; tell(old.size && !rows.some(r => old.has(r.id) && r.state === 'wait') ? `이미 올린 에셋 ${old.size}개는 지금 준비 값과 다르게 올라갔을 수 있어요. ${OLD_PREP}.` : ''); est = 'wait'; draw();
      const items = rows.filter(r => r.state === 'wait').map(r => ({ size: r.size, work: !!r.r2src || (r.how === 'put' && prepDecide(null, pp, (r.from.match(/\.([A-Za-z0-9]{1,5})(?: |$)/) || [])[1]).act === 'work'), make: () => (r.r2src ? outR2(r) : outOf(chosen(r.id), r)) }));
      estimate(items, { stop: () => rows !== mine0 || phase !== 'plan' || !d.el.isConnected }).then(x => { if (rows === mine0) { est = x; drawRows(); } }).catch(() => { est = null; drawRows(); });   // 멈췄으면(올리기를 시작함) 어림 줄은 비워요
    } catch (e) { tell((e && e.message) || 'R2와 이야기하지 못했어요.', 'err'); }
  }
  async function goUpload() {
    const sum = C.planSum(rows);
    if (sum.over && !await confirmBox('덮어쓰기', `R2에 이미 있는 파일 ${sum.over}개를 덮어써요. 되돌릴 수 없어요.`, '덮어쓰기', true)) return;
    run = new AbortController(); phase = 'run'; draw();
    await C.runUpload(client, rows, { blobOf: r => (r.r2src ? outR2(r) : outOf(chosen(r.id), r)), signal: run.signal, onStep: () => drawRows() });
    const stopped = run.signal.aborted; run = null;
    const now = Date.now();
    const sigUp = upSig();   // 어떤 준비 값으로 올렸는지 적어 둬요 (나중에 준비 값을 바꾸면 알려 주려고)
    for (const r of rows) { const a = T.assets.find(x => x.id === r.id); if (!a) continue; if (r.state === 'ok') { a.up = 'yes'; a.upAt = now; a.prep = sigUp; } else if (r.state === 'skip' && r.have && a.up !== 'redo') a.up = 'yes'; }
    for (const rd of T.rounds) if (rd.changes.every(c => c.type === 'del' || (T.assets.find(a => a.id === c.id) || { up: 'yes' }).up === 'yes')) rd.out = true;
    const p = pfNow();
    if (U.backup && !stopped) { try { await client.put(normPrefix(T.r2.dir) + '_pote/codes.json', new Blob([JSON.stringify(T)], { type: 'application/json' }), { type: 'application/json' }); } catch (_) { toast('코드표 백업은 올리지 못했어요.', 'err'); } }
    keep(); phase = 'done'; draw();
    const ok = rows.filter(r => r.state === 'ok');
    if (U.checkUrl && p && p.publicUrl && ok.length && !stopped) { tell('공개 주소로 열리는지 확인하는 중이에요.'); await checkPublic(client, ok, null, () => {}); const bad = ok.filter(r => r.pub === 'no').length, unk = ok.filter(r => r.pub === '?').length; tell(bad ? `공개 주소로 열리지 않는 그림이 ${bad}개 있어요. 버킷의 공개 설정과 주소를 봐 주세요.` : unk ? '공개 주소는 확인하지 못했어요. 올리기는 됐어요.' : `공개 주소로 ${ok.length}개 모두 열려요.`, bad ? 'err' : 'ok'); drawRows(); }
  }
  const RST = { wait: '기다림', run: '올리는 중', ok: '올림', fail: '실패', skip: '건너뜀', hold: '보류' };
  function rowEls() {
    return rows.map(r => h('div.r2-rowi.s5', { 'data-to': r.to, 'data-state': r.state }, h('span.r2-rk', { title: r.to }, r.to), h('span.r2-rt' + (r.state === 'ok' ? '.ok' : r.state === 'fail' || r.state === 'hold' ? '.err' : r.state === 'run' ? '.run' : ''), null, RST[r.state] + (r.pub === 'no' ? ' · 주소 안 열림' : '')), h('span', null, r.how === 'copy' ? 'R2 안 복사' : r.how === 'put' ? '올리기' : ''), h('span.r2-rk', null, r.label), h('span.r2-rw', { title: r.why || r.from }, r.why || [r.from, r.note].filter(Boolean).join(' · '))));
  }
  function drawRows() { const box = body.querySelector('.ic-rows'); if (box) box.replaceChildren(h('div.r2-rowi.s5.head', null, h('span', null, '올라갈 이름'), h('span', null, '상태'), h('span', null, '방법'), h('span', null, '에셋'), h('span', null, '어디서 · 까닭')), ...rowEls()); const s = body.querySelector('[data-k=upsum]'); if (s) s.replaceChildren(...sumEls()); const z = body.querySelector('[data-k=prepSize]'); if (z) z.textContent = sizeText(est, prepFor(), phase === 'done' ? doneSize() : null); }
  const doneSize = () => { const ok = rows.filter(r => r.state === 'ok'); return ok.length ? { n: ok.length, bytes: ok.reduce((a, r) => a + (r.how === 'put' ? r.outSize || 0 : r.size || 0), 0), before: ok.reduce((a, r) => a + (r.size || 0), 0) } : null; };
  function sumEls() { const s = C.planSum(rows); return [h('span', null, `올리기 ${s.put}`), h('span', null, `R2 안 복사 ${s.copy}`), h('span', null, `건너뜀 ${s.skip}`), h('span' + (s.hold ? '.err' : ''), null, `보류 ${s.hold}`), h('span.ok', null, `올림 ${s.ok}`), h('span' + (s.fail ? '.err' : ''), null, `실패 ${s.fail}`)]; }
  async function exportFiles() {
    if (C.pending(T).length) { toast('확정하지 않은 변경이 있어요. 먼저 확정해 주세요.', 'err'); return; }
    const dir = dirNow(), local = new Map(); for (const a of T.assets) { const s = chosen(a.id); if (s && !a.gone) local.set(a.id, { name: s.name }); }
    const plan = C.planUpload(T, { dir, only: U.only, local, remote: [], clash: 'over' }).filter(r => r.how === 'put'), files = [];
    if (!plan.length) { toast('내보낼 그림이 없어요. \'② 그림 맞추기\'에서 그림을 넣어 주세요.'); return; }
    for (const r of plan) { const s = chosen(r.id); if (s.media) { const o = await mediaOut(s.media, U.meta === 'keep', prepFor()); if (o.held) continue; s.get = o.make; } const b = await outOf(s); if (b) files.push({ name: T.suffix ? r.to : extFor(r.to + (s.name.match(/\.[A-Za-z0-9]{1,5}$/) || [''])[0], b.type), blob: b }); }
    files.push({ name: `${T.name}-대응표.csv`, blob: new Blob([C.toCsv(T)], { type: 'text/csv' }) }, { name: `${T.name}-변경안내.txt`, blob: new Blob([C.changeNote(T, plan, dir)], { type: 'text/plain' }) });
    const how = appApi() ? await saveFiles(files, `${T.name}.zip`) : (await download(await makeZip(files), `${T.name}.zip`), 'zip');
    if (how) { for (const rd of T.rounds) rd.out = true; keep(); toast(`그림 ${plan.length}장과 대응표, 변경 안내문을 내보냈어요.`); }
  }
  let noExt = true;
  async function setSuffix(v) {
    if (v === T.suffix) return draw();
    const n = T.assets.filter(a => a.cur && !a.gone && a.up === 'yes').length;
    if (n && !await confirmBox('확장자 바꾸기', `이미 올린 에셋 ${n}개의 주소가 전부 바뀌어요. 모두 다시 올려야 해요.`, '바꾸기', true)) return draw();
    T.suffix = v; noExt = !v; if (n) for (const a of T.assets) if (a.up === 'yes') a.up = 'redo'; keep(); draw();
  }
  function upPane() {
    const pend = C.pending(T).length, p = pfNow(), left = T.assets.filter(a => a.cur && !a.gone && a.up !== 'yes').length;
    const field = (label, el, ...more) => h('label.field', null, h('span.field-name.r2-w', null, label), el, ...more);
    if (phase === 'form') return [
      h('p.dlg-text', null, '확정한 에셋을 R2에 올려요. 올라가는 이름은 \'작품 폴더/폴더 코드/번호\'예요. R2에서는 아무것도 지우지 않아요. 옛 주소의 그림은 그대로 남아요.'),
      pend ? h('p.dlg-text.r2-status.err', null, '확정하지 않은 변경이 있어요. \'① 폴더 나누기\'에서 먼저 확정해 주세요.') : null,
      h('div.r2-form', null,
        field('R2 연결', h('select.text', { 'aria-label': 'R2 연결', 'data-k': 'pf', onchange: e => { T.r2.pf = e.target.value; autoPrefix(false); keep(); draw(); } }, [h('option', { value: '' }, profiles().length ? '고르지 않음' : '연결이 없어요 (파일 → R2 ▸ R2 연결 설정)'), ...profiles().map(x => h('option', { value: x.id, selected: x.id === T.r2.pf }, `${x.name} (${x.bucket})`))])),
        field('작품 폴더', h('input.text', { type: 'text', value: T.r2.dir.replace(/\/$/, ''), placeholder: '예: DH', 'aria-label': '작품 폴더', 'data-k': 'dir', spellcheck: 'false', onchange: e => { T.r2.dir = normPrefix(e.target.value); autoPrefix(false); keep(); draw(); } })),
        field('주소 앞부분', h('input.text', { type: 'text', value: T.prefix, placeholder: '예: https://k7m.kr/DH/', 'aria-label': '주소 앞부분', 'data-k': 'prefix', spellcheck: 'false', onchange: e => { T.prefix = e.target.value.trim(); keep(); draw(); } }), h('button.btn.small', { 'data-act': 'autoPrefix', disabled: !(p && p.publicUrl && T.r2.dir), title: '연결의 공개 주소와 작품 폴더로 채워요', onclick: () => { autoPrefix(true); keep(); draw(); } }, '연결의 공개 주소로')),
        field('확장자', h('input.text', { type: 'text', value: T.suffix, placeholder: '예: .webp', 'aria-label': '확장자', 'data-k': 'suffix', spellcheck: 'false', disabled: !T.suffix && noExt, onchange: e => setSuffix(e.target.value.trim().replace(/^(?=[A-Za-z0-9])/, '.')) }),
          h('label.check', { title: '그림 이름에 확장자를 붙이지 않고 올려요 (DH/A/01). 파일 종류 정보는 그대로 붙어서 주소를 열면 그림으로 보여요' }, h('input', { type: 'checkbox', 'data-k': 'noExt', checked: !T.suffix && noExt, onchange: e => { noExt = e.target.checked; if (noExt) setSuffix(''); else draw(); } }), '확장자 없이 올리기')),
        extWarn(),
        field('NAI 정보', h('select.text', { 'aria-label': 'NAI 정보', 'data-k': 'meta', title: 'NAI는 그림 파일 속에 프롬프트를 적어 둬요. 남기고 올리면 그림을 내려받은 사람이 프롬프트를 볼 수 있어요', onchange: e => { U.meta = e.target.value; keepU(); draw(); } }, [['strip', '프롬프트를 지우고 올리기 (기본)'], ['keep', '남기고 올리기 (내려받은 누구나 볼 수 있어요)']].map(([v, t]) => h('option', { value: v, selected: U.meta === v }, t)))),
        prepFields(prepNow(), p => { prepKeep(p); draw(); }, { lock: lockWhy(), meta: U.meta, names: '주소(이름)는 그대로이고 그림 형식만 WebP가 돼요.' }),
        (() => {   // 이미 올린 에셋이 지금 준비 값과 다르게 올라갔으면 알려요 (그림을 다시 넣어야 바뀌어요)
          const old = oldPrep(), n = old.filter(a => !(F.get(a.id) || []).length).length; if (!old.length) return null;
          return h('div.r2-row', null, h('p.dlg-text.ic-note', { 'data-k': 'oldPrep' }, n ? `이미 올린 에셋 ${n}개는 R2에 올린 그대로예요. 지금 고른 준비 값(WebP·줄이기)은 새로 올리는 그림에만 들어가요. ${OLD_PREP}.` : `이미 올린 에셋 ${old.length}개의 그림을 다시 넣었어요. 지금 준비 값으로 바꿔 올리려면 '올릴 것: 전체'와 '같은 이름이 있으면: 덮어쓰기'를 골라 주세요.`),
            n ? h('button.btn.small', { 'data-act': 'toFiles', onclick: () => { tab = 'files'; tell(''); draw(); } }, '그림 다시 넣으러 가기') : null);
        })(),
        field('올릴 것', h('select.text', { 'aria-label': '올릴 것', 'data-k': 'only', onchange: e => { U.only = /^\d+$/.test(e.target.value) ? +e.target.value : e.target.value; keepU(); } }, [['changed', `바뀐 것만 (아직 안 올린 ${left}개)`], ['all', '전체'], ...T.rounds.map((r, i) => [String(i + 1), `${i + 1}회차 분 (${r.changes.length}건)`])].map(([v, t]) => h('option', { value: v, selected: String(U.only) === v }, t)))),
        field('같은 이름이 있으면', h('select.text', { 'aria-label': '같은 이름이 있으면', 'data-k': 'clash', onchange: e => { U.clash = e.target.value; keepU(); } }, [['skip', '건너뛰기 (있는 파일은 그대로 둬요)'], ['over', '덮어쓰기 (올리기 전에 한 번 더 물어요)']].map(([v, t]) => h('option', { value: v, selected: U.clash === v }, t)))),
        h('div.r2-row', null,
          p && p.publicUrl ? h('label.check', null, h('input', { type: 'checkbox', checked: U.checkUrl, onchange: e => { U.checkUrl = e.target.checked; keepU(); } }), '올린 뒤 공개 주소로 열리는지 확인하기') : null,
          h('label.check', { title: '코드표 파일을 작품 폴더/_pote/codes.json으로 올려요. 공개 버킷이면 누구나 볼 수 있어요. 키는 들어가지 않아요' }, h('input', { type: 'checkbox', 'data-k': 'backup', checked: U.backup, onchange: e => { U.backup = e.target.checked; keepU(); } }), '코드표도 R2에 백업하기 (공개 버킷이면 누구나 볼 수 있어요)'))),
      h('div.r2-row', null, h('button.btn', { 'data-act': 'export', title: 'R2 연결 없이 폴더 모양 그대로 내보내요. 대응표와 변경 안내문을 함께 넣어요', onclick: exportFiles }, appApi() ? '폴더로 내보내기…' : 'ZIP으로 내보내기'), h('span.grow'), h('button.btn.primary', { 'data-act': 'plan', disabled: !!pend, onclick: makePlan }, '무엇이 올라가는지 보기'))];
    const s = C.planSum(rows), failed = rows.filter(r => r.state === 'fail').length, missing = rows.filter(r => r.state === 'hold' || r.state === 'fail' || r.state === 'wait').length;
    const pane = [
      h('p.dlg-text.r2-sum', { 'data-k': 'upsum' }, sumEls()),
      h('p.dlg-text', { 'data-k': 'prepSize' }, sizeText(est, prepFor(), phase === 'done' ? doneSize() : null)),
      h('div.r2-rows.tall.ic-rows'),
      h('div.r2-row', null,
        phase !== 'run' ? h('button.btn.small', { 'data-act': 'back', onclick: () => { phase = 'form'; rows = null; draw(); } }, '설정으로 돌아가기') : null, h('span.grow'),
        phase === 'plan' ? h('button.btn.primary', { 'data-act': 'go', disabled: !(s.put + s.copy), onclick: goUpload }, `올리기 시작 (${s.put + s.copy}개)`) : null,
        phase === 'run' ? h('button.btn', { 'data-act': 'stop', onclick: () => run && run.abort() }, '멈추기') : null,
        phase === 'done' && failed ? h('button.btn', { 'data-act': 'retry', onclick: () => { for (const r of rows) if (r.state === 'fail') { r.state = 'wait'; r.why = ''; } goUpload(); } }, `실패한 ${failed}개만 다시`) : null,
        phase === 'done' ? h('button.btn.primary', { 'data-act': 'toPrompt', onclick: () => { tab = 'prompt'; draw(); } }, '프롬프트 복사하러 가기') : null),
      phase === 'done' ? h('div.ic-done', null, h('h3.ic-h', null, missing ? `올리기를 마쳤어요. 아직 R2에 없는 주소가 ${missing}개 있어요.` : '올리기를 마쳤어요. 아래 프롬프트를 복사해 주세요.'), promptPane(true)) : null];
    queueMicrotask(drawRows);
    return pane;
  }

  // ④ 프롬프트
  function promptPane(compact = false) {
    const pend = C.pending(T).length, confirmed = T.assets.some(a => a.cur && !a.gone);
    const out = C.outside(T), offLines = fixOff, on = new Set(out.hits.map(x => x.line).filter(l => !offLines.has(l)));
    const notUp = T.assets.filter(a => a.cur && !a.gone && a.up !== 'yes'), skip = skipMissing ? new Set(notUp.map(a => a.id)) : null;
    const text = confirmed ? C.buildPrompt(T, { frame: frameNow(), fix: on, skip }) : C.buildPrompt(T, { frame: frameNow(), draft: true, fix: false });
    const was = C.len16(T.src || ''), now = C.len16(text);
    const ta = h('textarea.text.ic-ta.out', { readOnly: true, 'data-k': 'out', 'aria-label': '새 프롬프트', spellcheck: 'false' }); ta.value = text;
    const swapIn = h('textarea.text.ic-ta.short', { 'data-k': 'swapIn', 'aria-label': '주소를 바꿀 글', placeholder: '첫 메시지나 예시 대화처럼 다른 칸에 쓰는 글을 붙여넣으면 옛 주소를 지금 주소로 바꿔 드려요.', spellcheck: 'false' });
    const swapRes = h('textarea.text.ic-ta.short', { readOnly: true, 'data-k': 'swapOut', 'aria-label': '주소를 바꾼 글' }); swapRes.value = swapOut;
    return [
      !confirmed ? h('p.dlg-text.r2-status.err', { 'data-k': 'draft' }, '아직 확정하지 않아서 예상 번호로 보여 드려요. 확정한 뒤에 복사할 수 있어요.') : pend ? h('p.dlg-text.r2-status.err', null, '확정하지 않은 변경은 프롬프트에 들어가지 않았어요.') : null,
      confirmed && notUp.length ? h('div.r2-row', null, h('span.dlg-text.r2-status.err', { 'data-k': 'notUp' }, `목록에는 있지만 아직 R2에 없는 주소 ${notUp.length}개`), h('label.check', null, h('input', { type: 'checkbox', 'data-k': 'skipMissing', checked: skipMissing, onchange: e => { skipMissing = e.target.checked; draw(); } }), '그 에셋은 빼고 복사하기')) : null,
      out.hits.length ? h('div.ic-box', { 'data-k': 'outside' }, h('h3.ic-h', null, `목록 밖의 옛 주소 ${out.hits.length}곳도 함께 바꿔요 (줄마다 끌 수 있어요)`), out.hits.map(x => h('label.check', null, h('input', { type: 'checkbox', 'data-line': x.line, checked: on.has(x.line), disabled: x.gone, onchange: e => { e.target.checked ? fixOff.delete(x.line) : fixOff.add(x.line); draw(); } }), `${x.line + 1}번째 줄: ${x.from} → ${x.gone ? '지운 에셋이라 바꾸지 않아요' : x.to}`))) : null,
      out.bare ? h('p.dlg-text.ic-note', { 'data-k': 'bare' }, `주소 없이 두 자리 숫자만 나오는 줄이 목록 밖에 ${out.bare}줄 있어요. 옛 코드를 가리키는지 직접 확인해 주세요.`) : null,
      ta,
      h('div.r2-row', null, h('span.dlg-text', { 'data-k': 'len' }, T.src ? `글자 수(UTF-16): 원본 ${was.toLocaleString()} → 새것 ${now.toLocaleString()} (${now - was >= 0 ? '+' : ''}${(now - was).toLocaleString()})` : `글자 수(UTF-16): ${now.toLocaleString()}`), h('span.grow'),
        h('button.btn.small', { 'data-act': 'csv', disabled: !confirmed, onclick: () => download(new Blob([C.toCsv(T)], { type: 'text/csv' }), `${T.name}-대응표.csv`) }, '대응표 CSV 저장'),
        h('button.btn.primary', { 'data-act': 'copy', disabled: !confirmed, onclick: async () => { if (await copyText(text)) toast('프롬프트를 복사했어요.'); else toast('복사하지 못했어요. 글을 직접 골라 복사해 주세요.', 'err'); } }, '프롬프트 복사')),
      compact ? null : h('div.r2-row', null,
        h('label.field', null, h('span.field-name', null, '머리말'), h('select.text', { 'aria-label': '머리말 단계', 'data-k': 'head', onchange: e => { T.head = e.target.value; keep(); draw(); } }, ['#', '##', '###'].map(v => h('option', { value: v, selected: T.head === v }, v + ' A 코드(…)')))),
        h('label.field', null, h('span.field-name', null, '폴더 자리 이름'), h('input.text', { type: 'text', value: T.slot, 'aria-label': '폴더 자리 이름', 'data-k': 'slot', onchange: e => { T.slot = e.target.value.trim() || '분류'; keep(); draw(); } }))),
      compact ? null : h('details.ic-more', { open: !!swapOut }, h('summary', null, '다른 글의 주소 바꾸기 (첫 메시지·예시 대화)'), swapIn,
        h('div.r2-row', null, h('button.btn.small', { 'data-act': 'swap', onclick: () => { const hits = C.findAddrs(swapIn.value, T); swapOut = C.applyAddrs(swapIn.value, hits); swapRes.value = swapOut; const gone = hits.filter(x => x.gone).length; toast(hits.length ? `주소 ${hits.length - gone}곳을 바꿨어요.${gone ? ` 지운 에셋의 주소 ${gone}곳은 그대로예요.` : ''}` : '바꿀 옛 주소가 없어요.'); } }, '주소 바꾸기'), h('button.btn.small', { 'data-act': 'swapCopy', onclick: async () => { if (await copyText(swapRes.value)) toast('복사했어요.'); } }, '바꾼 글 복사')), swapRes)];
  }

  // ---- 내 코드 규칙 ----
  function rulesDialog() {
    const r = h('textarea.text.ic-ta.short', { 'aria-label': '머리말 낱말과 코드', 'data-k': 'rules', spellcheck: 'false' }); r.value = rulesNow().map(x => `${x.words} => ${x.code}${x.name ? ' | ' + x.name : ''}`).join('\n');
    const e = h('textarea.text.ic-ta.short', { 'aria-label': '감정어 목록', 'data-k': 'emo', spellcheck: 'false' }); e.value = emoNow();
    const f = h('textarea.text.ic-ta.short', { 'aria-label': '새 작품의 프롬프트 틀', 'data-k': 'frame', spellcheck: 'false' }); f.value = frameNow();
    dialog({ title: '내 코드 규칙', wide: true, body: h('div.r2-form', null,
      h('p.dlg-text', null, '첫 정리 때 폴더 코드를 제안하는 규칙이에요. 한 줄에 \'낱말, 낱말 => 코드 | 이름\'으로 적어요. 위에서부터 먼저 맞는 것을 써요. 제안일 뿐이고, 작품마다 코드를 직접 고칠 수 있어요.'), r,
      h('p.dlg-text', null, '감정어 목록: 머리말 없는 첫 묶음에서 이 이름과 똑같은 것은 감정 폴더(A)로 나눠요.'), e,
      h('p.dlg-text', null, '새 작품의 프롬프트 틀: {주소} {분류} {상황} {자리} {목록} {범위}가 바뀌어 들어가요.'), f),
      buttons: [{ label: '기본값으로', run: () => { settings.set('codeRules', null); settings.set('codeEmo', null); settings.set('codeFrame', null); } }, { label: '취소' }, { label: '저장', primary: true, run: () => {
        const list = r.value.split('\n').map(l => l.match(/^(.*?)=>\s*([A-Za-z][A-Za-z0-9]{0,5})\s*(?:\|\s*(.*))?$/)).filter(Boolean).map(m => ({ words: m[1].trim(), code: m[2].toUpperCase(), name: (m[3] || '').trim() }));
        if (!list.length) { toast('규칙을 한 줄 이상 적어 주세요.', 'err'); return false; }
        if (!f.value.includes('{목록}')) { toast('틀에는 {목록}이 있어야 해요.', 'err'); return false; }
        settings.set('codeRules', list); settings.set('codeEmo', e.value.trim() || null); settings.set('codeFrame', f.value.trim() || null);
      } }] });
  }

  // 그림·폴더를 끌어다 놓기
  d.el.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  d.el.addEventListener('drop', e => { if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); fromDrop(e.dataTransfer).then(list => addSources(list.filter(x => x.file && /^image\//.test(x.file.type || '') || /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(x.file.name)).map(srcOfFile))); });

  const L = tableList(), want = init.id ? loadTable(init.id) : init.pf && init.dir ? L.map(x => loadTable(x.id)).find(t => t && t.r2 && t.r2.pf === init.pf && normPrefix(t.r2.dir) === normPrefix(init.dir)) : null;
  open(want || (init.pf || !L.length ? C.newTable(init.dir ? normPrefix(init.dir).replace(/\/$/, '').split('/').pop() : '새 작품') : loadTable(L[0].id) || C.newTable('새 작품')), true);
  { const f0 = body.querySelector('.ic-pane [data-k=paste], .ic-pane textarea, .ic-pane input.text') || body.querySelector('.ic-step.on'); if (f0) f0.focus(); }   // 처음 고른 칸은 '닫기'가 아니라 첫 입력 칸
  return { ...d, table: () => T, addSources, srcOfFile };
}
