// 설정 > AI 팩의 '내 리깅 모델' 칸과 명령: 넣기(자리마다 .onnx), 기본/내 모델, 이전 판으로, 판 고르기·지우기, 모델팩 넣기·만들기, 팩 넣기 전으로, 견주기.
import { h } from './dom.js';
import { toast, confirmBox } from './overlay.js';
import { jo, withJo } from '../core/josa.js';
import { addCmd, dropped } from '../core/cmd.js';
import { runJob, aiErrText } from '../core/ai.js';
import { download } from '../core/files.js';
import * as M from '../core/mymodels.js';
import { ensureModels } from './aitools.js';
import { benchDialog, BENCH_SLOTS } from './tsbench.js';

const day = t => { const d = new Date(t); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
const busyNote = () => { if (!M.aiBusy()) return false; toast('AI 일이 도는 중이에요. 끝난 뒤에 바꿔 주세요.'); return true; };
const PERSONAL = '혼자 쓰는 모델이에요. 남에게 나눠 주지 마세요.';
function pick(accept) { return new Promise(res => { const i = h('input', { type: 'file', accept }); i.onchange = () => res(i.files[0] || null); i.oncancel = () => res(null); i.click(); }); }

// 자리에 .onnx 하나 넣기 (한 번 돌려 보고 맞을 때만)
export async function addRig(slot, file, redraw) {
  if (!file || busyNote()) return false;
  const R = M.rigSlot(slot);
  if (!/\.onnx$/i.test(file.name)) { toast('.onnx로 끝나는 모델 파일을 넣어 주세요. 모델팩(.potatomodel)은 "모델팩 넣기…"로 넣어요.', 'err'); return false; }
  if (!await ensureModels(['czWasm'], '모델을 살펴보려면 ')) return false;
  let r; const u8 = new Uint8Array(await file.arrayBuffer());
  try { r = await runJob('내 리깅 모델 살펴보기', async (j, say) => { say('모델을 한 번 돌려 보는 중', 0.3); return M.judgeRig(u8, slot); }, { ai: true, errText: e => e.message || aiErrText(e) }); }
  catch (e) { toast(`내 ${R.label} 모델을 넣지 못했어요. ` + (e.message || ''), 'err'); return false; }
  if (!r) return false;
  const ver = await M.addVersion(slot, file.name, u8, r);
  if (redraw) redraw();
  toast(`'${file.name}' 파일을 ${R.label} 자리의 ${ver}판으로 넣고 켰어요.${M.personalOnly(r.meta) ? ' ' + PERSONAL : ''} 마음에 안 들면 "이전 판으로"나 "기본"을 눌러요.`);
  return true;
}
export async function importPackFile(file, redraw) {
  if (!file || busyNote()) return false;
  if (!await ensureModels(['czWasm'], '모델을 살펴보려면 ')) return false;
  let r; const buf = await file.arrayBuffer();
  try { r = await runJob('모델팩 넣기', (j, say) => M.importPack(file.name, buf, say), { ai: true, errText: e => e.message || aiErrText(e) }); }
  catch (e) { toast('모델팩을 넣지 못했어요. 아무것도 바꾸지 않았어요. ' + (e.message || ''), 'err'); return false; }
  if (!r) return false;
  if (redraw) redraw();
  toast(`모델팩 '${file.name}'에서 ${withJo(r.slots.map(s => M.rigSlot(s).label).join(', '), '을/를')} 넣고 켰어요.${r.personal ? ' ' + PERSONAL : ''} 되돌리려면 "팩 넣기 전으로"를 눌러요.`);
  return true;
}
export async function exportPackFile() {
  const b = await M.exportPack(); if (!b) { toast('넣은 내 리깅 모델이 없어요.', 'err'); return false; }
  await download(b, '내-리깅-모델.potatomodel'); toast('지금 판의 내 리깅 모델을 모델팩 하나로 만들었어요. ' + PERSONAL); return true;
}

export function rigPane(redraw) {
  const all = M.all(), packs = all.__packs || [];
  return [
    h('b', null, '내 리깅 모델'),
    h('p.set-note', null, "캐릭터 움직이기·사람별로 나누기가 쓰는 AI를 내 그림으로 더 가르친 모델(.onnx)로 바꿔요. " + (dropped('char.trainExport') ? '' : '학습 자료 내보내기 ZIP에 든 학습 도구로 만들어요. ') + '자리마다 3판까지 기억하고, 기본 모델로 언제든 돌릴 수 있어요.'),
    h('div.packs.rig-mine', null, M.RIG.map(R => {
      const x = all[R.slot], v = M.curOf(R.slot);
      return h('div.pack' + (x && x.on ? '.on' : ''), { 'data-slot': R.slot },
        h('div', null, h('b', null, R.label), h('small', null, v ? `${v.ver}판: ${v.name} (${(v.size / 1e6).toFixed(1)}MB, ${day(v.at)})${x.hist.length > 1 ? ` · 기억한 판 ${x.hist.map(q => q.ver).join(', ')}` : ''}${R.slot === 'samD' && M.useMine('samD') === false && x.on ? ' · 윤곽 모델이 "정밀하게"일 때는 쓰지 않아요' : ''}` : (R.exp ? '실험: 효과가 확실하지 않아요. 기본 모델을 써요.' : '넣은 모델이 없어요. 기본 모델을 써요.'))),
        x ? h('div.choice', { role: 'radiogroup', 'aria-label': R.label, style: 'display:flex;gap:4px' }, [[false, '기본'], [true, '내 모델']].map(([on, t]) => h('label.check', null, h('input', { type: 'radio', name: 'rigmine-' + R.slot, checked: !!x.on === on, onchange: () => { if (busyNote()) { redraw(); return; } M.setOn(R.slot, on); redraw(); } }), t))) : null,
        x && x.hist.length > 1 ? h('select.text', { 'aria-label': R.label + ' 판 고르기', onchange: e => { if (busyNote()) { redraw(); return; } M.useVersion(R.slot, +e.target.value); redraw(); } }, x.hist.map(q => h('option', { value: q.ver, selected: q.ver === x.cur }, `${q.ver}판`))) : null,
        x && x.hist.findIndex(q => q.ver === x.cur) > 0 ? h('button.btn.small', { onclick: () => { if (busyNote()) return; M.rollback(R.slot); toast(`${R.label}: 이전 판으로 돌렸어요.`); redraw(); } }, '이전 판으로') : null,
        h('button.btn.small', { onclick: async () => addRig(R.slot, await pick('.onnx'), redraw) }, '넣기…'),
        x ? h('button.btn.small', { onclick: async () => { if (busyNote()) return; if (await confirmBox('내 리깅 모델 지우기', `${R.label}의 ${v.ver}판(${v.name})을 지울까요? ${x.hist.length > 1 ? '남은 판 가운데 가장 나중 판을 써요.' : '기본 모델로 돌아가요.'} 학습 도구의 결과 폴더에 있는 파일은 그대로예요.`, '지우기', true)) { await M.dropVersion(R.slot, v.ver); redraw(); } } }, '지우기') : null);
    })),
    h('div.btn-row', null,
      h('button.btn', { onclick: async () => importPackFile(await pick('.potatomodel,.zip'), redraw) }, '모델팩 넣기…'),
      h('button.btn', { disabled: !M.RIG.some(R => M.curOf(R.slot)), onclick: exportPackFile }, '모델팩 만들기'),
      packs.length ? h('button.btn', { onclick: async () => { if (busyNote()) return; const p = await M.undoPack(); if (p) toast(`'${p.name}'${jo(p.name, '을/를')} 넣기 전으로 돌렸어요.`); redraw(); } }, '팩 넣기 전으로') : null,
      dropped('ai.rigBench') ? null : h('button.btn', { disabled: !BENCH_SLOTS.some(s => M.curOf(s)), onclick: () => benchDialog() }, '견주기…')),
  ];
}

export function registerRigModels() {
  addCmd({ id: 'ai.rigBench', title: '내 리깅 모델 견주기…', menu: 'AI', group: 'packs', words: '벤치마크 비교 기본 모델 내 모델 점수 시험용 test 리깅 캐릭터 움직이기', enabled: () => BENCH_SLOTS.some(s => M.curOf(s)), run: benchDialog });
  addCmd({ id: 'ai.rigPackIn', title: '내 리깅 모델팩 넣기…', menu: 'AI', group: 'packs', words: '모델팩 potatomodel 가르친 모델 넣기 리깅', run: async () => importPackFile(await pick('.potatomodel,.zip')) });
  return { M, addRig, importPackFile, exportPackFile, rigPane };
}
