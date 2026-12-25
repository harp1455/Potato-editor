// 모델 고르기: 이름을 쳐서 넣던 칸 대신, 요금이 함께 보이는 목록 + '직접 입력…'.
// 모델 이름·요금·종료는 core/models.js 표 하나에서 와요 (요금 계산과 같은 표). 끝난 모델은 목록에 없어요.
import { h } from './dom.js';
import { modelsFor, infoOf, deadOf, goneText, movedNote, movedText, dropMoved, modelName, REC } from '../core/models.js';
import { costOf, estTx, estEdit, estVid, estStt, krw } from '../core/cost.js';

export const CUSTOM = '__custom';
// 쓰는 곳마다 한 가지 일로 값을 견줘요 (오늘 요금으로: 1월 1일에 두 배가 되는 모델도 그날부터 맞게)
const SAMPLE = Array(20).fill('오늘은 날씨가 정말 좋네요. 같이 걸을래요?');
const UNIT = {
  text: ['대사 20줄 번역', m => estTx(m, [SAMPLE])],
  image: ['보통 크기 그림 한 장', m => estEdit(m, '')],   // 1K(긴 쪽 1024px쯤) 한 장
  tts: ['목소리 1분', m => costOf({ model: m, in: 400, out: 1500 })],   // 목소리 1초에 25토큰
  video: ['720p 8초', m => estVid(m, '720p', 8)],
  stt: ['소리 1분', m => estStt(60, m)],
};
export const wonText = usd => { if (usd == null) return '요금 모름'; const w = usd * krw(); return w < 1 ? '1원 미만' : `약 ${w < 10 ? String(Math.round(w * 10) / 10) : Math.round(w).toLocaleString('ko-KR')}원`; };
export const priceText = (use, id) => { const u = UNIT[use]; return u ? `${u[0]} ${wonText(u[1](id))}` : ''; };
// 목록 한 줄: '나노 바나나 3 (추천) · 보통 크기 그림 한 장 약 47원'
export const optLabel = (use, m) => `${m.name}${m.id === REC[use] ? ' (추천)' : m.tip ? ` (${m.tip})` : ''} · ${priceText(use, m.id)}`;
// 고른 모델의 값을 칸 아래 한 줄로 (칸이 좁으면 닫힌 칸에서 이름 끝의 값이 '약 1'처럼 잘려 보여서). 요금표에 없는 이름은 빈칸
export const priceLine = (use, id) => (infoOf(id) && UNIT[use] ? `고른 모델: ${priceText(use, String(id).trim())}` : '');
// 지금 이름에 붙일 알림 (끝난 모델, 구글이 다른 모델로 보내는 모델, 요금표에 없는 이름, 처음 바꿨을 때의 까닭)
export function noteOf(use, slot, cur) {
  const n = movedNote(slot, cur); if (n) return movedText(n);
  const g = goneText(cur); if (g) return g + ` 목록에서 다른 모델을 골라 주세요 (추천: ${modelName(REC[use])}).`;
  return cur && !infoOf(cur) ? '요금표에 없는 이름이에요. 이름이 맞는지 확인해 주세요. 예상 금액은 \'모름\'으로 나와요.' : '';
}
// HTML 글로 만드는 창(영상 자막 번역)용: <option>들. 목록에 없는 이름이면 '직접 입력…'에 그 이름을 붙여 골라 둬요
export function optionsHtml(use, cur, esc) {
  const L = modelsFor(use), mine = !L.some(m => m.id === cur);
  return L.map(m => `<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(optLabel(use, m))}</option>`).join('') + `<option value="${CUSTOM}" ${mine ? 'selected' : ''}>${mine && cur ? esc(`직접 입력: ${cur}`) : '직접 입력…'}</option>`;
}
// o = { use, slot(알림을 기억하는 칸 이름), label(칸 이름, aria-label), value, onChange(이름), nameCls(.field-name에 붙일 것, 예: '.w') }
// 고른 이름은 숨은 이름 칸(input, aria-label = label)에도 늘 들어 있어요. '직접 입력…'을 고르면 그 칸이 보여요
export function modelPick(o) {
  let cur = String(o.value || '').trim();
  const d = deadOf(cur); if (d) { cur = REC[o.use]; o.onChange(cur); }   // 요청이 아예 안 되는 모델은 바로 추천으로 (그 까닭은 아래에 적어요)
  const L = modelsFor(o.use), listed = id => L.some(m => m.id === id);
  let custom = !!cur && !listed(cur);
  const note = h('p.panel-note.model-note', { role: 'status', style: 'margin:2px 0 0' });
  const price = h('p.panel-note.model-price', { style: 'margin:2px 0 0' });
  const paintNote = () => { const t = d && cur === REC[o.use] ? `${goneText(d.id)} 그래서 추천하는 ${modelName(REC[o.use])} 모델로 바꿨어요.` : noteOf(o.use, o.slot, cur); note.textContent = t; note.hidden = !t; price.textContent = priceLine(o.use, cur); price.hidden = !price.textContent; };
  const set = v => { v = String(v || '').trim(); if (!v || v === cur) return; cur = v; dropMoved(o.slot); o.onChange(v); paintNote(); };
  const sel = h('select.text', { 'aria-label': o.label, title: '요금은 오늘 구글 요금표로 어림한 값이에요', style: 'field-sizing:content;min-width:0',   // 넓힐 수 있는 곳에서는 고른 이름이 다 보이게 (아주 긴 이름은 창 넓이까지만: 아래 div.model-pick의 max-width)
    onchange: () => { if (sel.value === CUSTOM) { custom = true; box.hidden = false; inp.focus(); inp.select(); return; } custom = false; box.hidden = true; inp.value = sel.value; set(sel.value); } },
    L.map(m => h('option', { value: m.id, selected: !custom && m.id === cur }, optLabel(o.use, m))), h('option', { value: CUSTOM, selected: custom }, '직접 입력…'));
  const inp = h('input.text', { type: 'text', value: cur, 'aria-label': o.label, placeholder: '모델 이름 (예: gemini-…)', spellcheck: 'false', autocomplete: 'off', oninput: () => set(inp.value) });
  const box = h('label.field', { hidden: !custom }, h('span.field-name' + (o.nameCls || ''), null, '모델 이름'), inp);
  paintNote();
  return h('div.model-pick', { style: 'max-width:100%;min-width:0' }, h('label.field', { style: 'width:auto;max-width:100%' }, h('span.field-name' + (o.nameCls || ''), null, o.label), sel), box, price, note);
}
