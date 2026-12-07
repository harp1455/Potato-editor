// 오른쪽 'AI' 칸: AI는 이 칸 한 곳에만 있어요 (AI 메뉴는 없어요). 지금 작업실에서 쓰는 것만, 묶음으로 보여요.
// 진행 중인 일(진행 막대·멈추기)은 칸 아래에 붙어요. 번역의 모델 고르기·예상 금액은 번역 창에서 보여요.
import { h, fmtKeys } from './dom.js';
import { run, canRun, keysOf, cmd, awayRoom } from '../core/cmd.js';
import { settings } from '../core/settings.js';
import { jobs } from '../core/ai.js';
import { jobsPanel } from './aitools.js';
import { aiCmds } from './menus.js';

// 이미지 작업실의 '가리기' 묶음 맨 앞에는 가리기 붓(수동 흰칠) 도구 단추도 둬요 (도구 줄 아이콘만으로는 알아보기 어려워서)
const EXTRA = { image: { '가리기': ['tool.cover'] } };

export const aiPanel = {
  title: 'AI',
  render(el) {
    const room = settings.get('room');
    const secs = aiCmds(room, c => !awayRoom(c));
    if (!secs.length) el.append(h('p.empty', null, '이 작업실에서 쓰는 AI 기능이 없어요.'));
    for (const s of secs) {
      const extra = ((EXTRA[room] || {})[s.title] || []).map(id => cmd(id)).filter(Boolean);
      const list = [...extra, ...s.list];
      el.append(h('div.ai-sec', null, h('h3.sec', null, s.title),
        h('div.ai-list', null, list.map(c => {
          const k = keysOf(c.id);
          return h('button.ai-item', { disabled: !canRun(c), title: c.hint || c.title, 'data-cmd': c.id, onclick: () => run(c.id) },
            h('span.grow', null, c.title.replace(/…$/, '')), k ? h('kbd', null, fmtKeys(k)) : null);
        }))));
    }
    if (jobs.length) { const box = h('div.ai-jobs', null, h('h3.sec', null, '진행 중인 일')); jobsPanel.render(box); el.append(box); }
  },
};
