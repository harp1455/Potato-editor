// 하던 일이 도는 동안 작업을 바꾸려 할 때 묻는 창 (작업 열기·새 작업·Ctrl+Tab·최근 작업·작업 목록·백업 들여오기)
// 바꾸면 끝난 결과가 엉뚱한 작업에 들어가거나 사라질 수 있어서, 무엇이 도는지 보여 주고 '기다리기 / 멈추고 바꾸기'를 골라요.
// NovelAI 그림(Anlas를 이미 쓴 것)은 멈추지 않아요: 다 그려지면 그 일을 시작한 작업의 보관함에 넣어요 (store의 keep 일)
import { h } from './dom.js';
import { state, held, holdList, onChange } from '../core/store.js';
import { jobs, stopJob } from '../core/ai.js';
import { dialog, toast } from './overlay.js';

// 지금 도는 일: 바꾸면 안 되는 일(block)과 시작한 작업으로 결과를 돌려줄 일(keep)
// AI 작업 줄의 일 가운데 작업 바꾸기를 막는 것만 세고 멈춰요. AI 영상·더빙·AI 팩 받기처럼 바꿔도 되는 일(시작한 작업에 넣거나 작업과 상관없는 일)은 그대로 둬요
function running() {
  const hs = holdList(), block = hs.filter(k => !k.keep), keep = hs.filter(k => k.keep && k.pid === state.project.id);
  const ai = jobs.filter(j => j.state === 'run' && !j.keep && j.holds !== false);   // AI 작업 줄의 일 (멈추기가 돼요)
  const named = block.filter(k => k.title && !ai.some(j => j.title === k.title)), unnamed = block.filter(k => !k.title).length;   // AI 일이 제 이름으로 잡은 것은 두 번 세지 않아요
  // 이름 없는 일은 아래에 떠 있는 '…하는 중이에요' 알림 글로 보여 줘요 (번역·내보내기 등). 알림이 없는 일(영상 내보내기 창 등)은 '내보내기·저장 같은 일'로.
  // AI 일과 함께 잡힌 이름 없는 일(그 AI 일 자신, 영상 중간 장면의 저장 등)은 따로 세지 않고, 알림이 떠 있는 일만 더해요
  const said = [...document.querySelectorAll('.toast.busy')].map(t => t.textContent.trim()).filter(Boolean).slice(0, unnamed), rest = ai.length ? said.length : unnamed, more = rest - said.length;
  const names = [...ai.map(j => `${j.title} (${j.stop ? '멈추는 중' : Math.round(j.p * 100) + '%'})`), ...named.map(k => k.title), ...said, ...(more > 0 ? [more > 1 ? `내보내기·저장 같은 일 ${more}개` : '내보내기·저장 같은 일'] : [])];
  return { block, keep, ai, named, rest, names, allAi: !rest && !named.length };
}
const wait = (ok, ms) => new Promise(res => { const t0 = Date.now(), go = () => (ok() ? res(true) : Date.now() - t0 > ms ? res(false) : setTimeout(go, 80)); go(); });
let tellDone = null;   // '기다리기'를 고른 뒤 다 끝나면 한 번 알려요
onChange(() => { if (tellDone && !held()) { const t = tellDone; tellDone = null; toast(`하던 일이 끝났어요. 이제 ${t}.`); } });
// 결과: true면 바꿔도 돼요 (멈출 일을 멈추고 다 끝났어요). act = 하려던 일 ('다른 작업으로 바꾸기' 등, 끝 알림에 써요)
export async function askLeave(act = '다른 작업으로 바꿀 수 있어요') {
  if (!held()) return true;
  const R = running(), n = R.ai.length + R.named.length + R.rest || 1, canStop = R.ai.some(j => j.canStop && !j.stop) || R.named.some(k => k.stop);
  const what = R.allAi ? `AI 작업 ${n}개가 도는 중이에요` : `하던 일 ${n}개가 아직 도는 중이에요`;
  const v = await new Promise(res => dialog({ title: what, onClose: x => res(x || null),
    body: h('div', null,
      h('p.dlg-text', null, h('b', null, '지금 도는 일: '), `${R.names.slice(0, 4).join(', ')}${R.names.length > 4 ? ` 외 ${R.names.length - 4}개` : ''}`),
      h('p.dlg-text', null, `지금 바꾸면 끝난 결과가 엉뚱한 작업에 들어갈 수 있어요. 기다리면 끝났을 때 알려 드려요.${canStop ? ' 멈추고 바꾸면 하던 일을 멈춘 뒤 바로 바꿔요.' : ''} 진행은 아래 상태 줄의 AI 칸에서 봐요.`),
      R.keep.length ? h('p.dlg-text', null, `${R.keep.length > 1 ? `NovelAI 그림 ${R.keep.length}건은` : 'NovelAI 그림은'} Anlas를 이미 썼으니 멈추지 않아요. 다 그려지면 '${state.project.name}' 작업의 보관함 NovelAI 폴더에 넣어요.`) : null,
      canStop ? null : h('p.dlg-text', null, '이 일은 중간에 멈출 수 없어요. 끝나면 바로 바꿀 수 있어요.')),
    buttons: [{ label: '기다리기', primary: !canStop, value: 'wait' }, ...(canStop ? [{ label: '멈추고 바꾸기', primary: true, value: 'stop' }] : [])] }));
  if (v !== 'stop') { if (v === 'wait') { if (held()) tellDone = act; else toast(`하던 일이 벌써 끝났어요. 이제 ${act}.`); } return false; }   // 창을 보는 사이 끝났으면 바로 알려요. 창을 그냥 닫으면 알리지 않아요
  R.ai.forEach(stopJob); R.named.forEach(k => { try { if (k.stop) k.stop(); } catch (_) { /* 이미 끝났어요 */ } });
  if (await wait(() => !held(), 600)) return true;
  toast('멈추는 중이에요. 멈추면 바로 바꿔요.');
  if (await wait(() => !held(), 20000)) return true;
  tellDone = act; toast('아직 끝나지 않은 일이 있어서 바꾸지 않았어요. 끝나면 알려 드릴게요.', 'err'); return false;
}
