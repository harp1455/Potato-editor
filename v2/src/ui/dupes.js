// 같은 그림 알림 (화면): 보관함에 넣으려는 그림이 이미 보관함에 있으면 한 번만 물어요 ('건너뛰기'가 기본). 건너뛴 그림은 보관함에서 골라 보여 줘요.
// 그림을 열거나 컷에 놓을 때는 묻지 않고(일이 멈추지 않게) 이름까지 같은 보관함의 그림을 그대로 써요. 알림의 '그래도 새로 넣기'로 따로 넣을 수 있어요
import { h } from './dom.js';
import { jo as josa } from '../core/josa.js';
import { dialog, toast, busy } from './overlay.js';
import { state, commit, folderPath, pendRec } from '../core/store.js';
import { findDupes, findDupesR2, findSelfDupes } from '../core/dupes.js';
import { isImage } from '../core/files.js';
import { sameLook } from '../rooms/imgsave.js';
export { findDupes } from '../core/dupes.js';   // 시험용: __potato.dupes.findDupes

// 받침에 맞는 토씨: jo('3장', '이', '가') → '이'
const jo = (w, a, b) => josa(w, a + '/' + b);   // 숫자·영어로 끝나도 읽는 소리로 (core/josa.js)
const unitOf = files => (files.every(isImage) ? ['그림', '장'] : ['파일', '개']);
// 오래 걸리면(예전 그림이 많아 지문을 세야 할 때) 진행 알림을 띄워요
async function look(f, what = '그림') {   // what: 소리·영상이 섞이면 '파일' (검수 97번)
  let b = null; const t = setTimeout(() => { b = busy(`같은 ${what}${jo(what, '이', '가')} 보관함에 있는지 보는 중이에요.`); }, 500);
  try { return await f((i, n) => b && b.set(`같은 ${what}${jo(what, '이', '가')} 보관함에 있는지 보는 중이에요. ${i} / ${n}`)); } finally { clearTimeout(t); if (b) b.done(''); }
}
// 보관함에서 있는 그림을 보여 줘요 (보관함 패널이 없으면 조용히 넘어가요). pick = 골라 두고 보관함을 펴서 보여 주기(보관함에 넣기를 건너뛰었을 때),
// 아니면 보관함이 보일 때 반짝이기만 해요 (열기·놓기: 골라 둔 그림·찾기·왼쪽 판은 그대로, 검수 21번)
const show = (ms, pick = true) => import('./bin.js').then(b => b.showMedia && b.showMedia(ms.map(m => m.id), { pick })).catch(() => {});
// 한 번 묻기: 'skip' 건너뛰기 | 'add' 그래도 넣기. 창을 닫으면 건너뛰기. rows = [[넣을 이름, 보관함의 그림 | { with: 함께 넣는 파일 이름 }]]
// r2 = R2에서 가져오기: '이 폴더 자리로 가져오기'가 처음 단추이고, 창을 닫아도 가져와요 (건너뛰면 그 폴더에서 배포할 때 빠져서, 검수 8번)
// rest = 나머지(겹치지 않은) 파일의 [이름, 세는 말] (소리·영상이 섞이면 '파일 N개', 검수 97번)
function ask(rows, total, what, cnt, r2 = false, rest = [what, cnt]) {
  const n = rows.length, nn = `${n}${cnt}`, inBin = rows.filter(([, m]) => !m.with).length;
  return new Promise(res => {
    const list = h('ul', { style: 'margin:6px 0 10px;padding-left:18px;font-size:calc(12px*var(--fs,1));line-height:1.6;max-height:160px;overflow:auto' }, ...rows.slice(0, 6).map(([name, m]) => { const at = m.folder ? folderPath(m.folder) : ''; return h('li', null, `'${name}'`, h('span', { style: 'color:var(--faint)' }, m.with ? ` → 함께 넣는 '${m.with}'` : ` → 보관함의 '${m.name}'${at ? ` (${at})` : ''}`)); }), n > 6 && h('li', { style: 'color:var(--faint)' }, `외 ${n - 6}${cnt}`));
    const head = inBin === n ? `이미 보관함에 있는 ${what} ${nn}${jo(nn, '이', '가')} 있어요.` : !inBin ? `함께 넣는 ${what} 가운데 똑같은 ${what} ${nn}${jo(nn, '이', '가')} 있어요.` : `이미 보관함에 있거나 함께 넣는 것과 똑같은 ${what} ${nn}${jo(nn, '이', '가')} 있어요.`;
    const tail = r2 ? `건너뛰면 R2의 그 ${what}${jo(what, '은', '는')} '아직 안 가져옴'으로 남고, 이 폴더에서 고쳐 배포할 때 빠져요. 가져오면 R2의 폴더 자리 그대로 보관함에 들어가요.`
      : `건너뛰면 그 ${what}${jo(what, '은', '는')} 넣지 않고${inBin ? ', 보관함에 있는 것을 골라 보여 드려요' : ' 하나만 넣어요'}. 이름이 달라도 내용이 똑같은 파일이에요.`;
    const body = h('div', null, h('p.dlg-text', null, head + (n < total ? ` 나머지 ${rest[1] === '장' ? '' : rest[0] + ' '}${total - n}${rest[1]}${jo(rest[1], '은', '는')} 그대로 들어가요.` : '')), list, h('p.dlg-text', null, tail));
    const buttons = r2 ? [{ label: '건너뛰기', value: 'skip' }, { label: '이 폴더 자리로 가져오기', primary: true, value: 'add' }] : [{ label: '그래도 넣기', value: 'add' }, { label: '건너뛰기', primary: true, value: 'skip' }];
    dialog({ title: what === '그림' ? '같은 그림이 있어요' : '같은 파일이 있어요', body, onClose: v => res(v || (r2 ? 'add' : 'skip')), buttons });   // 소리·영상이 섞이면 '같은 파일' (검수 97번)
  });
}
// '보관함 것 쓰기': 열면서 새로 넣은 그림 대신 내용이 같은 보관함의 그림을 써요 (그림판·컷·장면에서 바꿔 끼우고, 새로 넣은 것은 보관함에서 빼요. 되돌릴 수 있어요)
const baseName = n => String(n || '').replace(/\.[a-z0-9]+$/i, '');
export function useOld(pairs, pid, label = '보관함에 있던 그림으로 바꾸기') {
  const P = state.project; if (P.id !== pid) { toast('그사이 다른 작업을 열어서 바꾸지 않았어요.', 'err'); return 0; }
  const map = new Map(pairs.filter(([n, o]) => n && o && n !== o && P.media.includes(o)).map(([n, o]) => [n.id, o])); if (!map.size) return 0;
  const to = id => (map.has(id) ? map.get(id).id : id), names = new Map([...map].map(([id, o]) => [baseName((P.media.find(m => m.id === id) || {}).name), baseName(o.name)]));
  // 그림판 이름은 보관함 그림 이름을 따라가되, 같은 이름의 그림판이 이미 있으면 그대로 둬요 (탭 이름이 겹치면 저장할 때 서로 덮거나 번호 붙은 사본이 생겨서).
  // 고치지 않은 그림판은 바꿔 끼운 뒤에도 '고침(●)'이 붙지 않아요 (똑같은 그림이라 저장할 것이 없어요, rooms/imgsave.js sameLook)
  sameLook((P.canvases || []).filter(c => map.has(c.src) || (c.layers || []).some(l => map.has(l.mediaId))), () => {
    for (const c of P.canvases || []) {
      const was = c.src; if (map.has(c.src)) c.src = to(c.src);
      for (const l of c.layers || []) if (map.has(l.mediaId)) { if (names.has(l.name)) l.name = names.get(l.name); l.mediaId = to(l.mediaId); }
      if (was !== c.src && names.has(c.name) && !P.canvases.some(x => x !== c && x.name === names.get(c.name))) c.name = names.get(c.name);
    }
  });
  for (const pg of P.pages || []) for (const e of pg.els || []) { if (map.has(e.mediaId)) e.mediaId = to(e.mediaId); for (const l of e.layers || []) if (map.has(l.mediaId)) l.mediaId = to(l.mediaId); }
  for (const sq of P.sequences || []) { for (const x of sq.scenes || []) { if (map.has(x.mediaId)) x.mediaId = to(x.mediaId); if (Array.isArray(x.seq)) x.seq = x.seq.map(to); } for (const o of sq.overs || []) if (map.has(o.mediaId)) o.mediaId = to(o.mediaId); }
  P.media = P.media.filter(m => !map.has(m.id)); commit(label);
  return map.size;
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
// 결과 { have: Map(파일 → 보관함의 그림) = 새로 넣지 않을 것, self: Map(파일 → 함께 넣는 같은 파일) = 건너뛸 것(보관함에 넣기),
//   near: Map(파일 → 보관함의 그림) = 이름만 달라서 새로 넣되 알릴 것(열기·놓기), twin: Map(파일 → 함께 넣는 앞 파일) = 넣되 알릴 것(보관함에 넣기),
//   after(pairs) = 다 넣은 뒤 부르면 알리고 보관함에서 보여요 (pairs = [[새로 넣은 그림, 보관함의 그림 | 앞 파일로 넣은 그림]]) }
export async function askDupes(items, how = 'skip', base = null) {
  const out = { have: new Map(), self: new Map(), near: new Map(), twin: new Map(), after: () => {} };
  const have = await look(step => findDupes(items.map(i => i.file), step), unitOf(items.map(i => i.file))[0]), pid = state.project.id;
  // 열기·놓기는 이름까지 같을 때만 있는 그림을 써요 (이름이 다르면 탭 이름·저장할 파일 이름이 달라져서 예전처럼 새로 넣어요).
  // 이름만 다른 같은 그림은 멈추지 않는 알림으로 알리고 '보관함 것 쓰기'로 바꿀 수 있어요 (검수 52번). 알림은 그림판을 가리지 않아요(drop: 누름이 밑으로, 그림판을 누르면 사라져요)
  if (how === 'reuse') {
    for (const [f, m] of have) if (f.name !== m.name) { have.delete(f); out.near.set(f, m); }
    const dups = items.filter(i => have.has(i.file)), olds = [...new Set(have.values())], [what, cnt] = unitOf(dups.length ? dups.map(i => i.file) : [...out.near.keys()]), nn = `${dups.length}${cnt}`;
    out.have = have;
    out.after = (pairs = []) => {
      if (dups.length) { show(olds, false); toast(`이미 보관함에 있는 ${what} ${nn}${jo(nn, '은', '는')} 새로 넣지 않고 보관함의 것을 그대로 썼어요.`, '', { label: '그래도 새로 넣기', run: () => addAnyway(dups, base, pid, what, cnt), drop: true }); }
      const ps = pairs.filter(([n, o]) => n && o); if (!ps.length) return;
      const [n0, o0] = ps[0], more = ps.length > 1 ? ` 외 ${ps.length - 1}장` : '';
      toast(`보관함에 같은 그림이 있어요 ('${n0.name}' = 보관함의 '${o0.name}'${more}). 이름이 달라서 새로 넣었어요.`, '', { label: '보관함 것 쓰기', run: () => { const k = useOld(ps, pid); if (k) toast(`보관함에 있던 그림 ${k}장으로 바꿨어요. 새로 넣은 것은 보관함에서 뺐어요.`); }, drop: true });
    };
    return out;
  }
  const self = await findSelfDupes(items.map(i => i.file).filter(f => !have.has(f)));   // 한 번에 넣는 것끼리 똑같은 것 (검수 31번)
  if (!have.size && !self.size) return out;
  if (!have.size) {   // 함께 넣는 것끼리만 똑같으면 창으로 멈추지 않고 다 넣은 뒤 알려요. '하나만 남기기'로 뒤의 것을 뺄 수 있어요 (되돌릴 수 있어요)
    const [what, cnt] = unitOf([...self.keys()]); out.twin = self;
    out.after = (pairs = []) => {
      const ps = pairs.filter(([n, o]) => n && o); if (!ps.length) return;
      const [n0, o0] = ps[0], more = ps.length > 1 ? ` 외 ${ps.length - 1}${cnt}` : '';
      toast(`함께 넣은 ${what} 가운데 똑같은 것이 있어요 ('${n0.name}' = '${o0.name}'${more}). 둘 다 넣어 두었어요.`, '', { label: '하나만 남기기', run: () => { const k = useOld(ps, pid, '똑같은 그림 하나만 남기기'); if (k) toast(`똑같은 ${what} ${k}${cnt}${jo(`${k}${cnt}`, '을', '를')} 보관함에서 뺐어요.`); }, drop: true });
    };
    return out;
  }
  const dups = items.filter(i => have.has(i.file) || self.has(i.file)), olds = [...new Set(have.values())], [what, cnt] = unitOf(dups.map(i => i.file)), nn = `${dups.length}${cnt}`;
  if (await ask(dups.map(i => [i.file.name, have.get(i.file) || { with: self.get(i.file).name }]), items.length, what, cnt, false, unitOf(items.filter(i => !dups.includes(i)).map(i => i.file))) === 'add') return out;
  out.have = have; out.self = self;
  const lead = !self.size ? '이미 보관함에 있는' : !have.size ? '함께 넣는 것끼리 똑같은' : '이미 보관함에 있거나 함께 넣는 것과 똑같은';
  out.after = () => { if (olds.length) show(olds); toast(`${lead} ${what} ${nn}${jo(nn, '은', '는')} 건너뛰었어요.` + (olds.length ? ' 보관함에서 골라 두었어요.' : ` 같은 ${what}${jo(what, '은', '는')} 하나만 넣었어요.`)); };
  return out;
}
// R2에서 가져오기: objects 가운데 보관함에 이미 있는 그림을 한 번 물어요. fetch(o) → Blob. 결과 { have: Map(o → 보관함의 그림) = 건너뛸 것, after() }
// 보관함의 그림이 R2의 다른 폴더에서 가져온 것이면 묻지 않고 이 폴더 자리로 가져와요: 건너뛰면 이 폴더의 그 그림이 '아직 안 가져옴'으로 남아
// 이 폴더에서 고쳐 배포할 때 빠지거든요 (검수 8번). 보관함에 따로 넣은 그림과 같을 때만 묻고, 처음 단추는 '이 폴더 자리로 가져오기'예요
export async function askDupesR2(objects, fetch) {
  const out = { have: new Map(), after: () => {} };
  const have = await look(() => findDupesR2(objects, fetch));
  for (const [o, m] of have) if (m.r2) have.delete(o);
  if (!have.size) return out;
  const os = objects.filter(o => have.has(o));
  if (await ask(os.map(o => [String(o.key).split('/').pop(), have.get(o)]), objects.length, '그림', '장', true) === 'add') return out;
  out.have = have;
  out.after = () => { show([...new Set(have.values())]); };
  return out;
}
