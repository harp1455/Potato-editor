// 컷 작업실의 말마다 대사 (보는 말 바꾸기, 언어별로 한꺼번에 내보내기). 셈은 core/langs.js, 컷 작업실의 도구는 K로 받아요
import { h } from './dom.js';
import { settings } from '../core/settings.js';
import { state } from '../core/store.js';
import { saveFiles } from '../core/files.js';
import { dialog, toast, busy, confirmBox } from './overlay.js';
import { SRC, LANGS, nameKo, viewOf, langsIn, langCount, switchAll, clearLang, srcText, isMine, isOld, crowd, resettle } from '../core/langs.js';

export const viewNow = K => viewOf(K.pages());
// 보는 말 바꾸기: 모든 페이지가 함께 바뀌고, 되돌리기 한 번이에요
export function setView(K, L) {
  K.flush(); if (!L || L === viewOf(K.pages())) return false;
  switchAll(K.pages(), L, K.fit); K.commit(L === SRC ? '원문으로 보기' : `${nameKo(L)}로 보기`); return true;
}
// 보는 말 고르는 칸: 원문 · 번역이 있는 말(번역한 대사 수) · 다른 말로 직접 쓰기
export function langPick(K, style) {
  const P = K.pages(), cur = viewOf(P), have = langsIn(P), rest = LANGS.map(l => l[0]).filter(c => !have.includes(c));
  const opt = c => { const { n, all, old } = langCount(P, c); return h('option', { value: c, selected: c === cur }, `${nameKo(c)}${all ? ` (${n}/${all}${old ? ` · 옛 번역 ${old}` : ''})` : ''}`); };   // 옛 번역 = 번역한 뒤에 원문을 고친 대사 (검수 11)
  return h('select.text', { 'aria-label': '보는 언어', style, title: "말풍선·글자를 어느 언어로 볼지 골라요. 원문(처음 쓴 대사)은 그대로 남고, 고른 언어로 보는 동안 고쳐 쓰면 그 언어 번역이 돼요. '옛 번역'은 번역한 뒤에 원문을 고친 대사예요.", onchange: ev => setView(K, ev.target.value) },
    [h('option', { value: SRC, selected: cur === SRC }, '원문 (처음 쓴 대사)'), ...have.map(opt), rest.length ? h('optgroup', { label: '다른 언어로 직접 쓰기' }, rest.map(c => h('option', { value: c }, nameKo(c)))) : null]);
}
// 위쪽 줄: 번역이 있는 작업에서만 보여요 (처음 쓰는 사람에게는 칸이 늘지 않게)
export function langTop(K) {
  const P = K.pages(); if (!P.length || (!langsIn(P).length && viewOf(P) === SRC)) return '';
  return h('label.field.cut-lang', { title: '보는 언어' }, h('span.field-name', null, '언어'), langPick(K, 'max-width:150px'));
}
// 페이지 칸: 보는 말, 언어별로 한꺼번에 내보내기, 이 말 번역 지우기
export function langRow(K) {
  const P = K.pages(), cur = viewOf(P);
  return [h('label.field', null, h('span.field-name.w', null, '보는 언어'), langPick(K)),
    h('div.btn-row', null, h('button.btn.small', { title: '고른 언어마다 모든 페이지를 폴더를 나눠 한 번에 저장해요', onclick: () => langExport(K) }, '언어별로 한꺼번에 내보내기…'),
      cur !== SRC ? h('button.btn.small', { title: `모든 페이지에서 ${nameKo(cur)} 번역을 지워요. 원문은 그대로예요`, onclick: async () => { if (!await confirmBox('번역 지우기', `모든 페이지의 ${nameKo(cur)} 번역을 지울까요? 원문은 그대로 남아요. 되돌리기로 돌아올 수 있어요.`, '지우기', true)) return; K.flush(); const n = clearLang(K.pages(), cur, K.fit); K.commit(`${nameKo(cur)} 번역 지우기`); toast(n ? `${nameKo(cur)} 번역을 지웠어요. 그 자리에는 원문이 보여요.` : `지울 ${nameKo(cur)} 번역이 없어요.`); } }, `${nameKo(cur)} 번역 지우기`) : null)];
}
// 말풍선·글자 칸 위의 안내: 지금 어느 말 대사인지, 원문은 무엇인지
export function langNote(K, e) {
  if (!isMine(e)) return '';
  const tv = e.tv || SRC, others = Object.keys(e.tr || {}).filter(k => k !== SRC);
  const olds = others.filter(k => isOld(e, k)).map(nameKo);
  if (tv === SRC) return others.length ? h('p.panel-note', null, `원문이에요. 번역: ${others.map(nameKo).join(' · ')} (보는 언어를 바꾸면 그 언어로 보여요)` + (olds.length ? ` 원문을 고친 뒤라서 ${olds.join(' · ')} 번역은 옛 대사 그대로예요.` : '')) : '';
  const n = nameKo(tv), src = String(srcText(e) || '');
  return h('p.panel-note.cut-lang-note', null, (e.trf ? `아직 ${n} 번역이 없어서 원문을 보여 주고 있어요. 여기에 고쳐 쓰면 ${n} 번역이 돼요.` : `${n} 대사예요.`) + (src && !e.trf ? ` 원문: ${src.replace(/\n/g, ' ')}` : '') + (isOld(e, tv) ? ` 번역한 뒤에 원문이 바뀌었어요. 여기서 고쳐 쓰거나 대사 번역으로 다시 옮겨요.` : ''));
}

// 말마다 내보낼 파일: 작업은 그대로 두고, 사본 페이지를 말마다 바꿔 가며 그려요. codes = 내보낼 말들, O = 내보내기 설정
export async function langFiles(K, codes, O, say) {
  const copy = JSON.parse(JSON.stringify(K.pages())), files = []; let split = 0;
  for (const [i, c] of codes.entries()) {
    switchAll(copy, c, K.fit);
    const r = await K.pageFiles(copy, O, (n, t) => say && say(`${nameKo(c)} 페이지를 그리는 중이에요. ${n} / ${t}장` + (codes.length > 1 ? ` (언어 ${i + 1} / ${codes.length})` : '')));
    split += r.split; files.push(...r.files.map(f => ({ name: nameKo(c) + '/' + f.name, blob: f.blob })));
  }
  return { files, split };
}
async function exportLangs(K, codes, O) {
  const b = busy('언어마다 페이지를 그리는 중이에요.');
  try { const { files } = await langFiles(K, codes, O, s => b.set(s)); b.done(''); if (await saveFiles(files, state.project.name + ' 언어별.zip')) toast(`${codes.length}가지 언어로 그림 ${files.length}장을 저장했어요. 언어마다 폴더가 따로 있어요.`); }
  catch (e) { b.done(e.message || '내보내지 못했어요.', 'err'); }
}
// 언어마다 내보낼 때 새로 생기는 겹침·컷 밖으로 나감 (검수 22): 사본을 그 언어로 바꿔 보고(자리 잡기까지), 원문에는 없던 것만 셉니다. [[언어, 곳 수, 쪽 이름들]]
export function langCrowd(K, codes) {
  const copy = JSON.parse(JSON.stringify(K.pages())); switchAll(copy, SRC, K.fit); const base = copy.map(crowd), out = [];
  for (const c of codes) { if (c === SRC) continue; switchAll(copy, c, K.fit); let n = 0; const where = []; copy.forEach((p, i) => { const k = [...crowd(p)].filter(x => !base[i].has(x)).length; if (k) { n += k; where.push(p.name || `${i + 1}쪽`); } }); if (n) out.push([c, n, where]); }
  return out;
}
export function langExport(K) {
  const P = K.pages(); if (!P.length) return; K.flush();
  const have = langsIn(P), all = [SRC, ...have], sv = settings.get('cutExport') || {}, mem = settings.get('cutLangOut') || {}, long = P.some(K.isLong);
  const O = { fmt: sv.fmt || 'png', k: sv.k || 1, cut: long ? (sv.cutLong ?? 1280) : (sv.cut ?? 0), cover: 'cover' }, pick = new Set((mem.pick || all).filter(c => all.includes(c))); if (!pick.size) all.forEach(c => pick.add(c));
  const sel = (label, k, opts, num) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: ev => { O[k] = num ? +ev.target.value : ev.target.value; } }, opts.map(([v, t]) => h('option', { value: v, selected: String(O[k]) === String(v) }, t))));
  const line = c => { const { n, all: a, old } = langCount(P, c), left = a - n - old, why = [old ? `원문이 바뀐 ${old}개는 옛 번역으로` : '', left > 0 ? `나머지 ${left}개는 원문으로` : ''].filter(Boolean); return h('label.check', null, h('input', { type: 'checkbox', checked: pick.has(c), 'aria-label': nameKo(c) + ' 내보내기', onchange: ev => { if (ev.target.checked) pick.add(c); else pick.delete(c); } }), nameKo(c) + (c === SRC ? '' : ` · 번역 ${n} / ${a}` + (why.length ? ` (${why.join(', ')} 나가요)` : ''))); };
  const crowded = langCrowd(K, have);   // 번역해서 커진 말풍선이 겹치거나 컷 밖으로 나간 곳을 미리 알려요
  // 자리 다시 잡기: 그 언어들의 말풍선만 원문 자리를 기준으로 겹치지 않는 가까운 자리로 옮겨요 (원문은 그대로, 되돌리기 한 번)
  const fixAll = () => { K.flush(); const n = crowded.reduce((s, [c]) => s + resettle(K.pages(), c, K.fit), 0); if (n) K.commit(`${crowded.map(([c]) => nameKo(c)).join(' · ')} 말풍선 자리 다시 잡기`); d.close(); langExport(K); const left = langCrowd(K, have);
    toast(n ? `말풍선 ${n}개의 자리를 다시 잡았어요. 원문 자리는 그대로예요. 마음에 안 들면 Ctrl+Z로 되돌려요.` + (left.length ? ' 컷이 좁아서 아직 겹치는 곳은 창에 남아 있어요.' : '') : '더 옮길 자리가 없어요. 컷이 좁으면 그 언어로 보며 말풍선 크기·글자 크기를 줄여 주세요.'); };
  const d = dialog({ title: '언어별로 한꺼번에 내보내기', body: h('div.vid-form', null,
    h('p.dlg-text', null, `고른 언어마다 폴더를 따로 만들어 모든 페이지(${P.length}쪽)를 저장해요. 번역이 없는 대사는 원문으로 나가요.` + (have.length ? '' : ' 아직 번역한 언어가 없어서 원문만 있어요. 대사 번역이나 보는 언어에서 다른 언어로 직접 써 보세요.')),
    h('div.vid-form', { role: 'group', 'aria-label': '내보낼 언어' }, all.map(line)),
    crowded.length ? [h('p.panel-note.lang-crowd', { role: 'status' }, '번역해서 커진 말풍선이 서로 겹치거나, 꼬리가 다른 말풍선에 닿거나, 컷 밖으로 나가는 곳이 있어요: ' + crowded.map(([c, n, where]) => `${nameKo(c)} ${n}곳 (${where.slice(0, 4).join(', ')}${where.length > 4 ? ' 등' : ''})`).join(' · ') + '. 자리 다시 잡기를 누르거나, 보는 언어를 그 언어로 바꿔 말풍선 크기·자리를 고친 뒤 내보내면 깔끔해요. 그 언어에서 옮긴 자리는 그 언어에만 남아요.'),
      h('div.btn-row', null, h('button.btn.small', { title: '그 언어의 말풍선만 겹치지 않는 가까운 자리로 옮겨요. 원문 자리는 그대로예요', onclick: fixAll }, '자리 다시 잡기'))] : '',
    h('div.field-row', null, sel('파일', 'fmt', [['png', 'PNG (가장 깨끗함)'], ['jpeg', 'JPG (작은 용량)'], ['webp', 'WebP']]), sel('크기', 'k', [[1, '그대로'], [2, '2배'], [0.5, '절반']], true)),
    h('label.field', { title: '웹툰처럼 긴 페이지를 이 높이마다 잘라 여러 장으로 저장해요. 0이면 자르지 않아요.' }, h('span.field-name.w', null, '세로로 자르기'), h('input.num', { type: 'number', min: 0, step: 100, value: O.cut, 'aria-label': '세로로 자르기', oninput: ev => { O.cut = Math.max(0, Math.round(parseFloat(ev.target.value) || 0)); } })),
    K.hasCover(P) ? sel('가리기', 'cover', [['cover', '가린 판 (공개용)'], ['raw', '원본 판 (가리기·자동 흰칠을 빼고)'], ['both', '둘 다 (가림·원본 폴더로 나눠서)']]) : ''),
    buttons: [{ label: '취소' }, { label: '내보내기', primary: true, run: () => { const codes = all.filter(c => pick.has(c)); if (!codes.length) { toast('내보낼 언어를 하나 이상 골라 주세요.'); return false; } settings.set('cutLangOut', { pick: codes }); exportLangs(K, codes, O); } }] });
}
