// Training Studio — 학습 데이터 모음(목록·검수 화면)과 내보내기 창.
//   썸네일 격자, 상태·나누기·문제로 거르기, 비슷한 그림 묶음 보기·'다른 그림이에요', 한꺼번에 제외·검수중으로 되돌리기·지우기, 통계, 저장 공간.
//   확정은 한꺼번에 하지 않아요: 샘플마다 정답 고치기 창에서 보고 확정해요(안 본 정답이 학습에 들어가지 않게).
import { h } from './dom.js';
import { dialog, toast, confirmBox, askText } from './overlay.js';
import { runJob } from '../core/ai.js';
import { settings } from '../core/settings.js';
import { appApi, writeInto, download, makeZip, pickFolder } from '../core/files.js';
import * as T from '../core/tsdata.js';
import * as K from '../core/kp133.js';
import * as X from '../core/tsexport.js';
import { openStudio } from './tstudio.js';

const nameOf = s => (s.image.origin && s.image.origin.name) || s.id;
const canDir = () => !!appApi() || !!window.showDirectoryPicker;
const MB = n => (n / 1e6 >= 1000 ? (n / 1e9).toFixed(1) + 'GB' : Math.round(n / 1e6) + 'MB');
const F = { status: '', split: '', problem: '' };   // 거르기 (창을 다시 열어도 그대로)

// 통계: 상태별, 확정한 것의 나누기별, 관절 묶음별 정답 점(보임·가려짐), 부위
export function stats(all) {
  const st = Object.fromEntries(T.STATUS.map(s => [s, 0])), sp = { train: 0, val: 0, test: 0 }, kp = Object.fromEntries(K.GROUP_IDS.map(g => [g, { persons: 0, checked: 0, visible: 0, occluded: 0 }]));
  let persons = 0;
  for (const s of all) {
    st[s.review.status]++;
    if (s.review.status !== 'confirmed') continue;
    if (sp[s.split.set] != null) sp[s.split.set]++;
    for (const p of s.persons) {
      if (p.removed || !p.gt) continue; persons++;
      const k = X.kpOut(p, s.image.w, s.image.h);
      for (const g of K.GROUP_IDS) { kp[g].persons++; if (p.gt.kpGroups[g] === 'checked') kp[g].checked++; const [a, b] = K.GROUPS[g]; for (let i = a; i <= b; i++) { if (k.v[i] === 2) kp[g].visible++; else if (k.v[i] === 1) kp[g].occluded++; } }
    }
  }
  return { status: st, split: sp, kp, persons, n: all.length };
}

// ---- 학습 데이터 모음 ----
export async function openTrainList() {
  let all = [], probs = new Map(), shown = [];
  const pick = new Set();
  const box = h('div.ts-list'), statsEl = h('div.tsl-stats', { role: 'status' }), selNote = h('span.tsl-sel');
  const opt = (v, t, cur) => h('option', { value: v, selected: v === cur }, t);
  const stSel = h('select.text', { 'aria-label': '상태로 거르기', onchange: e => { F.status = e.target.value; draw(); } }, [opt('', '상태: 모두', F.status), ...T.STATUS.map(s => opt(s, T.STATUS_KO[s], F.status))]);
  const spSel = h('select.text', { 'aria-label': '나누기로 거르기', onchange: e => { F.split = e.target.value; draw(); } }, [opt('', '나누기: 모두', F.split), ...X.SPLITS.map(s => opt(s, `${X.SPLIT_KO[s]} (${s})`, F.split)), opt('none', '아직 안 정함', F.split)]);
  const prSel = h('select.text', { 'aria-label': '문제로 거르기', onchange: e => { F.problem = e.target.value; draw(); } });
  const fillProblems = () => {
    const codes = [...new Set(all.flatMap(s => (s.errors || []).map(e => e.code)))].sort();
    prSel.replaceChildren(opt('', '문제: 모두', F.problem), opt('dup', '비슷한 그림이 있는 것', F.problem), opt('warn', '내보내기 문제가 있는 것', F.problem),
      ...codes.map(c => opt('err:' + c, (T.AUTO_ERRORS_KO[c] || T.RIG_ERRORS[c] || c) + ` (${c})`, F.problem)));
  };
  const match = s => (!F.status || s.review.status === F.status) && (!F.split || (F.split === 'none' ? !s.split.set : s.split.set === F.split))
    && (!F.problem || (F.problem === 'dup' ? (s.dup.near || []).length > 0 : F.problem === 'warn' ? probs.has(s.id) : (s.errors || []).some(e => 'err:' + e.code === F.problem)));
  const renderStats = async () => {
    const S = stats(all), est = await T.estimate(), cov = K.GROUP_IDS.map(g => { const k = S.kp[g]; return `${K.GROUP_KO[g]} ${k.checked}/${k.persons}명 (보임 ${k.visible}, 가려짐 ${k.occluded})`; }).join(' · ');
    statsEl.replaceChildren(
      h('div', null, h('b', null, `샘플 ${S.n}개`), ` 확정 ${S.status.confirmed} · 검수중 ${S.status.in_review} · 미검수 ${S.status.unreviewed} · 제외 ${S.status.excluded}`),
      h('div', null, `확정한 것: 학습용 ${S.split.train} · 검증용 ${S.split.val} · 시험용 ${S.split.test}, 사람 ${S.persons}명`),
      h('div', null, `관절 점 정답 ('다 봤어요' 한 사람 / 전체): ${cov}`),
      h('div', null, est.usage ? `이 편집기가 쓰는 저장 공간 약 ${MB(est.usage)}` + (est.quota ? ` (쓸 수 있는 곳 약 ${MB(est.quota)})` : '') : '저장 공간을 알 수 없어요'));
  };
  const renderSel = () => { selNote.textContent = pick.size ? `${pick.size}개 골랐어요` : '고른 것 없음'; for (const b of bulk) b.disabled = !pick.size; };
  const draw = async () => {
    shown = all.filter(match);
    for (const id of [...pick]) if (!all.some(s => s.id === id)) pick.delete(id);
    const items = await Promise.all(shown.map(async s => {
      const b = await T.thumb(s.id), url = b ? URL.createObjectURL(b) : '', near = s.dup.near || [], pr = probs.get(s.id) || [];
      return h('div.ts-item' + (pick.has(s.id) ? '.on' : ''), { 'data-id': s.id },
        h('label.tsl-pickrow', null, h('input.tsl-pick', { type: 'checkbox', checked: pick.has(s.id), 'aria-label': nameOf(s) + ' 고르기', onchange: e => { if (e.target.checked) pick.add(s.id); else pick.delete(s.id); e.target.closest('.ts-item').classList.toggle('on', e.target.checked); renderSel(); } }), h('small', null, nameOf(s))),
        h('button.ts-open', { title: '정답 고치기 창으로 열기', onclick: () => open(s.id) }, h('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url) }), h('span.ts-badge.' + s.review.status, null, T.STATUS_KO[s.review.status]),
          s.split.set ? h('span.tsl-split', null, X.SPLIT_KO[s.split.set]) : null),
        h('div.tsl-tags', null,
          near.length ? h('button.btn.small.tsl-dup', { title: '비슷한 그림 묶음 보기', onclick: () => dupDialog(s.id) }, `비슷한 그림 ${near.length}`) : null,
          pr.length ? h('span.tsl-warn', { title: pr.join('\n') }, `문제 ${pr.length}`) : null,
          (s.errors || []).length ? h('span.tsl-err', { title: (s.errors || []).map(e => T.AUTO_ERRORS_KO[e.code] || T.RIG_ERRORS[e.code] || e.code).join('\n') }, `오류 ${s.errors.length}`) : null));
    }));
    box.replaceChildren(...(items.length ? items : [h('p.ts-note', null, all.length ? '거른 조건에 맞는 샘플이 없어요.' : "아직 샘플이 없어요. 캐릭터 작업실에서 레이어 줄의 '정답 고치기'를 눌러 만들어요.")]));
    renderSel();
  };
  const reload = async () => {
    await T.refreshDups(); all = await T.list();
    probs = new Map(); for (const p of X.plan(all).problems) if (p.id && p.level !== 'info') { if (!probs.has(p.id)) probs.set(p.id, []); probs.get(p.id).push(p.msg); }
    fillProblems(); await renderStats(); await draw();
  };
  const ids = () => all.filter(s => pick.has(s.id));
  const bulkExclude = async () => {
    const L = ids(); if (!L.length) return;
    const why = await askText(`고른 ${L.length}개를 제외하는 까닭 (예: 사람이 너무 작아요)`, '', '제외하기'); if (!why) return;
    for (const s of L) await T.setStatus(s.id, 'excluded', why);
    pick.clear(); await reload(); toast(`${L.length}개를 학습에서 뺐어요.`);
  };
  const bulkBack = async () => {
    const L = ids().filter(s => s.review.status === 'confirmed' || s.review.status === 'excluded'); if (!L.length) { toast('확정하거나 제외한 샘플만 검수중으로 되돌려요.'); return; }
    for (const s of L) await T.setStatus(s.id, 'in_review');
    pick.clear(); await reload(); toast(`${L.length}개를 검수중으로 되돌렸어요. 다시 보고 확정해 주세요.`);
  };
  const bulkDel = async () => {
    const L = ids(); if (!L.length) return;
    if (!(await confirmBox('샘플 지우기', `고른 ${L.length}개(그림과 정답)를 지울까요? 되돌릴 수 없어요.`, '지우기', true))) return;
    for (const s of L) await T.remove(s.id);
    pick.clear(); await reload(); toast(`${L.length}개를 지웠어요.`);
  };
  const bulk = [h('button.btn.small', { onclick: bulkExclude }, '제외하기…'), h('button.btn.small', { onclick: bulkBack }, '검수중으로 되돌리기'), h('button.btn.small.danger', { onclick: bulkDel }, '지우기…')];
  // 비슷한 그림 묶음
  const dupDialog = id => {
    const s = all.find(x => x.id === id); if (!s) return;
    const mates = all.filter(x => x.id !== id && x.dup.group === s.dup.group);
    const rows = h('div.tsl-dups');
    const fill = async () => rows.replaceChildren(...await Promise.all([s, ...mates].map(async m => {
      const b = await T.thumb(m.id), url = b ? URL.createObjectURL(b) : '', d = T.hamming(s.image.dhash, m.image.dhash), direct = (s.dup.near || []).includes(m.id);
      return h('div.tsl-dup', null, h('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url) }),
        h('div', null, h('b', null, nameOf(m)), h('small', null, `${T.STATUS_KO[m.review.status]}${m.split.set ? ' · ' + X.SPLIT_KO[m.split.set] : ''}${m === s ? ' · 이 샘플' : ` · 차이 ${d}${d <= T.ALMOST ? ' (거의 같음)' : ''}`}`)),
        m !== s && direct ? h('button.btn.small', { title: '두 그림을 비슷한 그림으로 묶지 않아요', onclick: async () => { await T.markNotDup(s.id, m.id); dd.close(); await reload(); toast('다른 그림으로 표시했어요.'); } }, '다른 그림이에요') : null,
        h('button.btn.small', { onclick: () => { dd.close(); open(m.id, [s, ...mates].map(x => x.id)); } }, '열기'));
    })));
    const dd = dialog({ title: '비슷한 그림 묶음', wide: true, body: h('div', null, h('p.dlg-text', null, "비슷한 그림은 같은 나누기(학습·검증·시험)로 가서 시험 자료가 학습 자료로 새지 않아요. 거의 같은 그림은 내보낼 때 가장 최근에 확정한 하나만 들어가요. 서로 다른 그림이면 '다른 그림이에요'를 눌러요. 필요 없는 쪽은 열어서 제외해도 돼요."), rows), buttons: [{ label: '닫기', primary: true }] });
    dd.el.classList.add('tsl-dup-dlg'); fill();
  };
  // 정답 고치기 창으로 열고, 닫으면 목록으로 돌아와요
  const open = (id, order) => { d.close(); openStudio(id, { ids: order || shown.map(x => x.id), onClose: () => openTrainList() }); };
  const d = dialog({ title: '학습 데이터 모음', wide: true, body: h('div', null,
    h('p.dlg-text', null, 'AI가 틀린 곳을 고친 그림들이에요. 그림과 정답은 이 컴퓨터에만 저장돼요. 확정한 샘플만 학습 자료로 나가요. 확정은 한꺼번에 하지 않고, 샘플마다 열어서 보고 해요.'),
    statsEl, h('div.btn-row.tsl-filters', null, stSel, spSel, prSel),
    h('div.btn-row.tsl-bulk', null, h('button.btn.small', { onclick: () => { for (const s of shown) pick.add(s.id); draw(); } }, '보이는 것 모두 고르기'), h('button.btn.small', { onclick: () => { pick.clear(); draw(); } }, '고르기 풀기'), selNote, ...bulk),
    box), buttons: [{ label: '닫기' }, { label: '내보내기…', primary: true, run: () => { exportDialog(() => openTrainList()); } }] });
  d.el.classList.add('ts-list-dlg');
  window.__tslDbg = { get all() { return all; }, get shown() { return shown; }, pick, reload };
  await reload();
  return d;
}

// ---- 내보내기 창 ----
const EOPT = () => ({ fmt: 'png', yoloImages: false, ...(settings.get('tsExport3') || {}) });   // 3단계부터 기본은 그림 한 곳(images/)만 (예전 설정 tsExport는 그림 사본이 기본이라 이름을 바꿨어요)
const LV = { err: '막혀요', warn: '살펴볼 것', info: '알림' };
export async function exportDialog(back) {
  await T.refreshDups();
  const all = await T.list(), P = X.plan(all), O = EOPT(), keep = () => settings.set('tsExport3', { fmt: O.fmt, yoloImages: !!O.yoloImages });
  const n = P.items.length, sp = sp_ => P.items.filter(it => it.split === sp_).length, persons = P.items.reduce((a, it) => a + it.persons.length, 0);
  const groups = ['err', 'warn', 'info'].map(lv => [lv, P.problems.filter(p => p.level === lv)]).filter(([, l]) => l.length);
  const report = h('div.tsl-report', { role: 'list' }, groups.length ? groups.map(([lv, l]) => h('div.tsl-lv.' + lv, null, h('b', null, `${LV[lv]} ${l.length}`),
    h('ul', null, l.slice(0, 200).map(p => h('li', { role: 'listitem' }, p.id ? h('button.link', { title: '이 샘플 열기', onclick: () => { d.close(); openStudio(p.id, { onClose: back }); } }, p.name) : null, p.id ? ': ' : '', p.msg)), l.length > 200 ? h('li', null, `… ${l.length - 200}개 더`) : null))) : h('p.ts-note', null, '문제가 없어요.'));
  const sel = (label, k, opts) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: e => { O[k] = e.target.value; keep(); } }, opts.map(([v, t]) => h('option', { value: v, selected: O[k] === v }, t))));
  const body = h('div.vid-form', null,
    h('p.dlg-text', null, `확정한 샘플 ${n}장을 내보내요 (학습용 ${sp('train')}, 검증용 ${sp('val')}, 시험용 ${sp('test')}, 사람 ${persons}명). COCO(사람 윤곽·부위·관절 17점·133점)와 YOLO(윤곽·상자) 자료, 그림(NAI 정보 없이)이 한 폴더에 들어가요. 짐작한 점과 '다 봤어요'를 안 한 묶음의 점은 정답 없이 나가요.`),
    sel('그림 형식', 'fmt', [['png', 'PNG (깨끗해요, 추천)'], ['jpg', 'JPG (용량이 작아요, 화질 95)']]),
    h('label.check', { title: "꺼 두면 그림은 images/ 한 곳에만 들어가고, 함께 넣는 학습 도구(학습하기.bat)가 가르칠 때 종류마다 이어 붙여요. 다른 YOLO 도구에 바로 넣으려면 켜요" }, h('input', { type: 'checkbox', checked: !!O.yoloImages, onchange: e => { O.yoloImages = e.target.checked; keep(); } }), 'YOLO 폴더마다 그림 사본 넣기 (다른 도구에 바로 넣을 때만, 용량이 몇 배로 커져요)'),
    h('b', null, '내보내기 전 살펴보기'), report,
    h('p.set-note', null, `학습 도구(학습하기.bat, 코랩 노트)도 함께 들어가요. 두 번 누르면 사람·눈 찾기와 관절 점 모델을 내 그림으로 더 가르쳐요. ZIP을 풀면 '${X.ROOT}' 폴더 안에 data-날짜 폴더가 생겨요. 다음에 또 내보내면 새 data- 폴더만 그 안에 넣으면 돼요. 그림은 이 컴퓨터에만 있어요. 공개된 곳에 올리지 마세요.`));
  const go = how => { if (!n) { toast('내보낼 확정 샘플이 없어요. 샘플을 열어 보고 확정해 주세요.', 'err'); return false; } runExport(all, O, how); };
  const d = dialog({ title: '학습 자료 내보내기', wide: true, body, buttons: [{ label: '취소', run: () => { if (back) setTimeout(back, 0); } }, ...(canDir() ? [{ label: '폴더에 넣기…', run: () => go('dir') }] : []), { label: 'ZIP으로 받기', primary: true, run: () => go('zip') }] });
  d.el.classList.add('tsl-export-dlg');
  return d;
}
export async function runExport(all, o, how) {
  let dest = null; if (how === 'dir') { dest = await pickFolder('potato-tsexport', '학습 자료 폴더 고르기 (처음이면 아무 폴더나)'); if (!dest) return null; }
  try {
    const r = await runJob('학습 자료 내보내기', async (j, say) => {
      const out = await X.build(all, o, say, j);
      say('파일로 묶는 중', 0.96);
      const kit = X.kitFiles();   // 학습 도구: 폴더에 넣을 때는 새 판으로 덮어써요
      if (dest) { const pre = dest.leaf === X.ROOT ? '' : X.ROOT + '/'; for (const f of out.files) await writeInto(dest.to, pre + f.name, f.blob, false); for (const f of kit) await writeInto(dest.to, pre + f.name, f.blob, true); }
      else await download(await makeZip([...kit, ...out.files].map(f => ({ name: X.ROOT + '/' + f.name, blob: f.blob }))), `리깅학습자료-${out.dir.slice(5)}.zip`);
      await T.metaPut('exports:' + out.dir.slice(5), { dir: out.dir, at: Date.now(), datasetHash: out.info.datasetHash, count: out.count, how: dest ? 'dir' : 'zip' });
      return out;
    }, { ai: false, hold: false });
    if (!r) return null;
    const c = r.count;
    toast(`학습 자료를 ${dest ? `'${dest.leaf}' 폴더에 넣었어요` : 'ZIP으로 만들었어요'}: 그림 ${c.samples}장 (학습용 ${c.images.train}, 검증용 ${c.images.val}, 시험용 ${c.images.test}), 사람 ${c.persons}명${r.skipped.length ? `, 뺀 샘플 ${r.skipped.length}개` : ''}.`);
    return r;
  } catch (e) { toast('학습 자료를 만들지 못했어요. ' + ((e && e.message) || ''), 'err'); return null; }
}
