// 상태 줄의 이번 달 API 금액 칸과 한 달 예산 창 (제미나이 요금표로 어림한 금액)
import { NS } from '../core/brand.js';
import { h } from './dom.js';
import { emit } from '../core/store.js';
import { addCmd, run } from '../core/cmd.js';
import { settings } from '../core/settings.js';
import { dialog, toast } from './overlay.js';
import { statusChips } from './aitools.js';
import { aiHooks } from '../core/ai.js';
import { usageLog } from '../api/gemini.js';
import { monthOf, budget, krw } from '../core/cost.js';

// 이번 달 API 금액: 제미나이 요금표로 어림한 원. 예산을 넘으면 빨갛게, 그달에 한 번 알려요
// 상태 줄은 마우스를 움직일 때마다 다시 그려서, 기록은 바뀌었을 때만 다시 세요 (새 줄은 맨 앞에 붙어요. 달이 바뀌면 다시)
let memo = { k: '', M: null };
const won = usd => Math.round(usd * krw()).toLocaleString('ko-KR') + '원';
function monthNow() { let raw = ''; try { raw = localStorage.getItem(NS + '.usage') || ''; } catch (_) { /* 저장 공간이 막혀 있음 */ } const k = raw.length + '|' + raw.slice(0, 48) + '|' + new Date().getMonth(); if (memo.k !== k) memo = { k, M: monthOf(usageLog()) }; return memo.M; }
function costChip() {
  const gem = !!String(settings.get('apiKey') || '').trim(), M = monthNow(), b = budget(), over = b > 0 && M.usd * krw() > b;
  if (!gem && !M.usd && !b) return null;   // 제미나이 키가 없고 이번 달에 쓴 것도 없으면 숨겨요
  if (over && settings.get('apiBudgetWarned') !== M.key) { settings.set('apiBudgetWarned', M.key); setTimeout(() => toast(`이번 달 API 금액이 예산(${b.toLocaleString('ko-KR')}원)을 넘었어요: ${won(M.usd)}. 상태 줄의 API를 눌러 예산을 바꿀 수 있어요.`, 'err'), 300); }
  return h('button.st-cell.st-btn.st-api', { title: `이번 달 제미나이 API 금액(요금표로 어림)${b ? ` / 예산 ${b.toLocaleString('ko-KR')}원` : ''}. 눌러서 예산 정하기`, style: 'min-width:0;overflow:hidden' + (over ? ';color:var(--bad)' : ''), onclick: budgetDialog },   // 좁은 창에서는 줄여 보여요
    h('span', { style: 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, `API ${won(M.usd)}${b ? ' / ' + b.toLocaleString('ko-KR') + '원' : ''}`));
}
export function budgetDialog() {
  const M = monthOf(usageLog());
  const inp = h('input.num', { type: 'number', min: 0, step: 1000, value: budget() || '', placeholder: '없음', 'aria-label': '이번 달 예산 (원)', style: 'width:110px' });
  dialog({ title: 'API 금액과 예산',
    body: h('div.vid-form', null,
      h('table.plan', null, h('tbody', null, [['이번 달 제미나이', `${won(M.usd)} ($${M.usd.toFixed(2)})`]].map(([a, v]) => h('tr', null, h('th', { scope: 'row' }, a), h('td', null, v))))),
      h('label.field', null, h('span.field-name.w', null, '한 달 예산'), inp, h('span.field-unit', null, '원')),
      h('p.dlg-text', null, '제미나이 금액이 예산을 넘으면 상태 줄의 금액이 빨개지고 그달에 한 번 알려 드려요. 비우면 예산 없이 금액만 보여요. 제미나이 금액은 요금표로 어림한 값이에요. 실제 청구는 구글이 정해요.')),
    buttons: [{ label: '기록 보기', run: () => { run('help.usage'); } }, { label: '닫기' }, { label: '정하기', primary: true, run: () => { const v = Math.max(0, Math.round(+inp.value || 0)); settings.set('apiBudget', v); if (settings.get('apiBudgetWarned') === M.key && !(v > 0 && M.usd * krw() > v)) settings.set('apiBudgetWarned', ''); emit(); toast(v ? `한 달 예산을 ${v.toLocaleString('ko-KR')}원으로 정했어요.` : '예산을 없앴어요.'); } }] });
}

export function registerApiCost() {
  statusChips.push(costChip);
  aiHooks.apiCost = { budgetDialog };   // 시험용
  addCmd({ id: 'app.apiBudget', title: 'API 금액과 한 달 예산…', menu: '도움말', words: '예산 비용 요금 금액 budget 제미나이', run: budgetDialog });
}
