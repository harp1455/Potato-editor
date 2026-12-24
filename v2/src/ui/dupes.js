// 같은 그림 알림 (화면): 보관함에 넣으려는 그림이 이미 보관함에 있으면 한 번만 물어요 ('건너뛰기'가 기본). 건너뛴 그림은 보관함에서 골라 보여 줘요.
// 그림을 열거나 컷에 놓을 때는 묻지 않고(일이 멈추지 않게) 이름까지 같은 보관함의 그림을 그대로 써요. 알림의 '그래도 새로 넣기'로 따로 넣을 수 있어요
import { h } from './dom.js';
import { dialog, toast, busy } from './overlay.js';
import { state, commit, folderPath, pendRec } from '../core/store.js';
import { findDupes, findDupesR2 } from '../core/dupes.js';
import { isImage } from '../core/files.js';
export { findDupes } from '../core/dupes.js';   // 시험용: __potato.dupes.findDupes

// 받침에 맞는 토씨: jo('3장', '이', '가') → '이'
const jo = (w, a, b) => { const c = String(w).trim().slice(-1).charCodeAt(0) - 0xac00; return c >= 0 && c < 11172 && !(c % 28) ? b : a; };
const unitOf = files => (files.every(isImage) ? ['그림', '장'] : ['파일', '개']);
// 오래 걸리면(예전 그림이 많아 지문을 세야 할 때) 진행 알림을 띄워요
async function look(f) {
  let b = null; const t = setTimeout(() => { b = busy('같은 그림이 보관함에 있는지 보는 중이에요.'); }, 500);
  try { return await f((i, n) => b && b.set(`같은 그림이 보관함에 있는지 보는 중이에요. ${i} / ${n}`)); } finally { clearTimeout(t); if (b) b.done(''); }
}
// 보관함에서 있는 그림을 골라 보여 줘요 (보관함 패널이 없으면 조용히 넘어가요)
const show = ms => import('./bin.js').then(b => b.showMedia && b.showMedia(ms.map(m => m.id))).catch(() => {});
// 한 번 묻기: 'skip' 건너뛰기 | 'add' 그래도 넣기. 창을 닫으면 건너뛰기
function ask(rows, total, what, cnt) {
  const n = rows.length, nn = `${n}${cnt}`;
  return new Promise(res => {
    const list = h('ul', { style: 'margin:6px 0 10px;padding-left:18px;font-size:12px;line-height:1.6;max-height:160px;overflow:auto' }, ...rows.slice(0, 6).map(([name, m]) => { const at = m.folder ? folderPath(m.folder) : ''; return h('li', null, `'${name}'`, h('span', { style: 'color:var(--faint)' }, ` → 보관함의 '${m.name}'${at ? ` (${at})` : ''}`)); }), n > 6 && h('li', { style: 'color:var(--faint)' }, `외 ${n - 6}${cnt}`));
    const body = h('div', null, h('p.dlg-text', null, `이미 보관함에 있는 ${what} ${nn}${jo(nn, '이', '가')} 있어요.` + (n < total ? ` 나머지 ${total - n}${cnt}${jo(cnt, '은', '는')} 그대로 들어가요.` : '')), list,
      h('p.dlg-text', null, `건너뛰면 그 ${what}${jo(what, '은', '는')} 넣지 않고, 보관함에 있는 것을 골라 보여 드려요. 이름이 달라도 내용이 똑같은 파일이에요.`));
    dialog({ title: '같은 그림이 있어요', body, onClose: v => res(v || 'skip'), buttons: [{ label: '그래도 넣기', value: 'add' }, { label: '건너뛰기', primary: true, value: 'skip' }] });
  });
}
// '그래도 새로 넣기': 쓰지 않은 파일들을 보관함에 넣어요 (같은 작업일 때만)
function addAnyway(items, base, pid, what, cnt) {
  if (state.project.id !== pid) { toast('그사이 다른 작업을 열어서 넣지 않았어요.', 'err'); return; }
  return pendRec((async () => {
    const { importItems } = await import('../core/library.js'), { made, failed } = await importItems(items, base, null, 'off');
    if (made.length) { commit(`${what} ${made.length}${cnt} 넣기`); toast(`${what} ${made.length}${cnt}${jo(cnt, '을', '를')} 보관함에 새로 넣었어요.`); }
    if (failed.length) toast(`열 수 없는 파일 ${failed.length}개는 건너뛰었어요.`, 'err');
  })());
}
// items = [{ file, dir }] (넣는 차례), how = 'skip'(보관함에 넣기: 한 번 물어요) | 'reuse'(열기·놓기: 있는 그림을 그대로 써요), base = 넣을 보관함 폴더
// 결과 { have: Map(파일 → 보관함의 그림) = 새로 넣지 않을 것, after() = 다 넣은 뒤 부르면 알리고 보관함에서 골라 보여요 }
export async function askDupes(items, how = 'skip', base = null) {
  const out = { have: new Map(), after: () => {} };
  const have = await look(step => findDupes(items.map(i => i.file), step));
  // 열기·놓기는 이름까지 같을 때만 있는 그림을 써요 (이름이 다르면 탭 이름·저장할 파일 이름이 달라져서 예전처럼 새로 넣어요)
  if (how === 'reuse') for (const [f, m] of have) if (f.name !== m.name) have.delete(f);
  if (!have.size) return out;
  const dups = items.filter(i => have.has(i.file)), olds = [...new Set(have.values())], [what, cnt] = unitOf(dups.map(i => i.file)), nn = `${dups.length}${cnt}`, pid = state.project.id;
  if (how === 'reuse') {
    out.have = have;
    out.after = () => { show(olds); toast(`이미 보관함에 있는 ${what} ${nn}${jo(nn, '은', '는')} 새로 넣지 않고 보관함의 것을 그대로 썼어요.`, '', { label: '그래도 새로 넣기', run: () => addAnyway(dups, base, pid, what, cnt) }); };
    return out;
  }
  if (await ask(dups.map(i => [i.file.name, have.get(i.file)]), items.length, what, cnt) === 'add') return out;
  out.have = have;
  out.after = () => { show(olds); toast(`이미 보관함에 있는 ${what} ${nn}${jo(nn, '은', '는')} 건너뛰었어요. 보관함에서 골라 두었어요.`); };
  return out;
}
// R2에서 가져오기: objects 가운데 보관함에 이미 있는 그림을 한 번 물어요. fetch(o) → Blob. 결과 { have: Map(o → 보관함의 그림) = 건너뛸 것, after() }
export async function askDupesR2(objects, fetch) {
  const out = { have: new Map(), after: () => {} };
  const have = await look(() => findDupesR2(objects, fetch)); if (!have.size) return out;
  const os = objects.filter(o => have.has(o));
  if (await ask(os.map(o => [String(o.key).split('/').pop(), have.get(o)]), objects.length, '그림', '장') === 'add') return out;
  out.have = have;
  out.after = () => { show([...new Set(have.values())]); };
  return out;
}
