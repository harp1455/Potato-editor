// 제미나이 모델 표: 이름·요금·쓰는 곳·종료를 한곳에 모아요. 요금 계산(cost.js)과 모델 고르기 목록(ui/modelpick.js)이 이 표 하나만 봐요.
// 요금은 100만 토큰당 달러 [[이날까지(그날 포함), 입력, 출력, 그림 출력] …], 마지막 줄은 그 뒤로 계속. 그림을 만드는 모델만 그림 출력 요금이 따로 있어요
// (구글 요금표 https://aistudio.google.com/docs/pricing 와 종료 일정 https://aistudio.google.com/docs/deprecations 를 2026-12-24에 확인)
// use = 고르기 목록에 나오는 곳 (text 글 일, image 그림 고치기, tts 더빙, video AI 영상, stt 받아쓰기). 없으면 목록에는 안 나오고 요금만 세요 (예전 기록용)
// gone = 구글이 끝낸 날: 목록에 안 나와요. route = 구글이 대신 보내는 모델 (요청은 되지만 그 모델이 답하고 그 요금을 받아요). 끝냈는데 route가 없으면 요청이 아예 안 돼요
// 위에서부터 맞는 첫 줄을 써요 (이름 앞부분이 같은 모델이 있어서 긴 이름을 먼저 적어요)
import { settings } from './settings.js';

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const M = (id, p, o = {}) => ({ id, re: o.re || new RegExp('^' + esc(id)), p, ...o });
export const MODELS = [
  M('gemini-nano-banana-3', [[null, 1.5, 7.5, 30]], { use: ['image'], name: '나노 바나나 3', tip: '2026년 12월 8일에 나온 새 모델' }),   // 1K 한 장 $0.0336
  M('gemini-nano-banana-2.1', [[null, 1.5, 7.5, 30]], { use: ['image'], name: '나노 바나나 2.1' }),
  M('gemini-3.1-flash-lite-image', [[null, 0.25, 1.5, 30]], { use: ['image'], name: '나노 바나나 2 라이트', tip: '빠르고, 보통 크기만 돼요' }),
  M('gemini-3.1-flash-image', [[null, 0.5, 3, 60]], { use: ['image'], name: '나노 바나나 2', tip: '예전 기본 모델' }),   // 1K 한 장 $0.067
  M('gemini-3-pro-image', [[null, 2, 12, 120]], { use: ['image'], name: '나노 바나나 프로', tip: '가장 꼼꼼하고 비싸요' }),   // 1K·2K 한 장 $0.134
  M('gemini-2.5-flash-image', [[null, 0.3, 2.5, 30]], { name: '나노 바나나 (예전)' }),   // 한 장 $0.039. 2027-03-15 종료 예정이라 목록에는 안 넣어요
  M('gemini-2.5-flash-tts', [[null, 0.5, 10]], { re: /^gemini-2\.5-flash.*-tts/, name: '2.5 Flash 음성 (예전)' }),
  M('gemini-2.5-pro-tts', [[null, 1, 20]], { re: /^gemini-2\.5-pro.*-tts/, name: '2.5 Pro 음성 (예전)' }),
  M('gemini-transcribe-1', [[null, 1.25, 7.5]], { use: ['stt'], name: 'Gemini Transcribe 1' }),   // 소리 1초 25토큰: 1분 약 $0.0032
  M('gemini-3.5-transcribe', [[null, 2, 12]], { name: '3.5 Transcribe (예전 받아쓰기)' }),
  M('gemini-helium', [[null, 1.5, 7.5]], { use: ['text'], name: 'Gemini Helium', tip: '2026년 12월 18일에 나온 새 모델' }),
  M('gemini-4-hydrogen', [[null, 1.5, 7.5]], { use: ['text'], name: 'Gemini 4 Hydrogen' }),
  M('gemini-4-neon', [[null, 3, 15]], { use: ['text'], name: 'Gemini 4 Neon' }),
  M('gemini-4-carbon', [['2026-11-30', 2, 10], [null, 4, 20]], { use: ['text'], name: 'Gemini 4 Carbon', tip: '번역이 매끄럽고 비싸요' }),
  M('gemini-4-argon', [['2026-11-30', 2, 10], [null, 4, 20]], { name: 'Gemini 4 Argon', gone: '2026-12-15', route: 'gemini-4-carbon' }),
  M('gemini-3.8-flash-lite-tts', [['2026-12-31', 0.5, 6], [null, 1, 12]], { use: ['tts'], name: '3.8 Flash-Lite 음성', tip: '빠르고 싸요' }),
  M('gemini-3.8-flash-tts', [['2026-12-31', 0.5, 9], [null, 1, 18]], { use: ['tts'], name: '3.8 Flash 음성', tip: '연기를 잘해요' }),
  M('gemini-3.8-flash', [['2026-12-31', 0.75, 3.75], [null, 1.5, 7.5]], { re: /^gemini-3\.8-flash(?!-lite)/, use: ['text'], name: 'Gemini 3.8 Flash', tip: '빠르고 싸요' }),   // 2027-01-01부터 두 배
  M('gemini-3.7-flash', [['2026-12-31', 0.75, 3.75], [null, 1.5, 7.5]], { re: /^gemini-3\.7-flash(?!-lite)/, name: 'Gemini 3.7 Flash', route: 'gemini-3.8-flash' }),
  M('gemini-3.6-flash', [['2026-12-31', 0.75, 3.75], [null, 1.5, 7.5]], { re: /^gemini-3\.6-flash(?!-lite)/, use: ['text'], name: 'Gemini 3.6 Flash' }),
  M('gemini-3.1-flash-lite', [[null, 0.25, 1.5]], { use: ['text'], name: 'Gemini 3.1 Flash-Lite', tip: '아주 싸요, 2027년 5월에 끝나요' }),
  M('gemini-3.1-pro-preview', [[null, 2, 12]], { re: /^gemini-3\.1-pro/, use: ['text'], name: 'Gemini 3.1 Pro', tip: '꼼꼼해요' }),
  M('gemini-3.5-flash-lite', [[null, 0.3, 2.5]], { use: ['text'], name: 'Gemini 3.5 Flash-Lite', tip: '싸요' }),
  M('gemini-3.5-flash', [[null, 1.5, 9]], { name: 'Gemini 3.5 Flash', route: 'gemini-3.6-flash' }),
  M('gemini-2.5-pro', [['2026-11-30', 1.25, 10], ['2026-12-31', 0.75, 3.75], [null, 1.5, 7.5]], { name: 'Gemini 2.5 Pro', gone: '2026-12-01', route: 'gemini-3.8-flash' }),   // 12월 1일부터 구글이 3.8 Flash로 보내고 그 요금을 받아요 (종료 안내에서 확인)
  M('gemini-2.5-flash-lite', [[null, 0.1, 0.4]], { use: ['text'], name: 'Gemini 2.5 Flash-Lite', tip: '가장 싸요' }),
  M('gemini-2.5-flash', [[null, 0.3, 2.5]], { name: 'Gemini 2.5 Flash', gone: '2026-12-01', route: 'gemini-3.5-flash-lite' }),   // 12월 1일부터 3.5 Flash-Lite로 보내요 (요금이 같아요)
  M('gemini-omni-1.2-flash', [[null, 1.5, 12]], { re: /^gemini-omni-1\.2/, use: ['video'], name: 'Gemini Omni 1.2' }),   // 영상 1초 360p $0.023, 720p $0.07, 1080p $0.104, 4K $0.209
  M('gemini-omni-1.1-flash', [['2026-12-02', 1.5, 17.5], [null, 1.5, 12]], { re: /^gemini-omni/, name: 'Gemini Omni 1.1', gone: '2026-12-10', route: 'gemini-omni-1.2-flash' }),   // 12월 3일부터 구글이 1.2로 보내고 1.2 요금으로 받아요
];
// 쓰는 곳마다 추천 모델 (목록 맨 위, 끝난 모델 대신 쓰는 것)
export const REC = { text: 'gemini-3.8-flash', image: 'gemini-nano-banana-3', tts: 'gemini-3.8-flash-tts', video: 'gemini-omni-1.2-flash', stt: 'gemini-transcribe-1' };
export const OLD_IMAGE = 'gemini-3.1-flash-image';   // beta.16까지 '말로 그림 고치기'의 기본 모델

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const infoOf = id => { const s = String(id || '').trim(); return s ? MODELS.find(m => m.re.test(s)) || null : null; };
// 구글이 끝낸 모델이면 그 줄 (아니면 null). dead = 요청이 아예 안 되는 것 (대신 보내 주지도 않아요)
export const goneOf = id => { const m = infoOf(id); return m && m.gone && today() >= m.gone ? m : null; };
export const deadOf = id => { const m = goneOf(id); return m && !m.route ? m : null; };
// 고르기 목록: 끝난 모델은 빼고, 추천을 맨 위에
export const modelsFor = use => { const L = MODELS.filter(m => m.use && m.use.includes(use) && !goneOf(m.id)); return [...L.filter(m => m.id === REC[use]), ...L.filter(m => m.id !== REC[use])]; };
export const modelName = id => { const m = infoOf(id); return m && m.id === String(id).trim() ? m.name : String(id || ''); };
// 요금을 셀 줄 (cost.js가 써요). 구글이 다른 모델로 보내는 모델(route)은 보내기 시작한 날(gone, 없으면 늘)부터 그 모델의 요금으로 세요.
// 예전에는 표의 제 요금으로 세서, 3.5 Flash처럼 대신 보내는 모델과 요금이 다른 줄은 금액이 어긋났어요. day = 'YYYY-MM-DD'
export function priceOf(id, day) { const m = infoOf(id); if (!m) return null; const r = m.route && (!m.gone || day >= m.gone) ? infoOf(m.route) : null; return (r || m).p; }

// ---- 저장해 둔 모델 옮기기 ----
// slot(칸 이름)마다 한 번씩: 끝난 모델이면 추천 모델로, old(예전 기본값)를 그대로 쓰던 칸이면 새 기본값으로 바꿔요.
// 바꾼 이름은 기억해 두고, 그 뒤에 일부러 다시 고른 것은 건드리지 않아요. 바꾼 까닭은 그 칸을 열 때 한 번 알려 줘요(movedNote)
// 돌려주는 것: 새 이름 (바꿀 것이 없으면 null)
export function moveSaved(slot, cur, use, old) {
  const all = { ...(settings.get('modelMig') || {}) }, seen = all[slot], was = String(cur || '').trim();
  const why = !seen && old && was === old ? 'old' : was && goneOf(was) && !(seen || []).includes(was) ? 'gone' : '';
  if (seen && !why) return null;
  all[slot] = [...(seen || []), ...(why ? [was] : [])]; settings.set('modelMig', all);
  if (!why) return null;
  settings.set('modelMoved', { ...(settings.get('modelMoved') || {}), [slot]: { from: was, to: REC[use], why } });
  return REC[use];
}
// 그 칸에서 바꾼 까닭 (아직 바꾼 모델을 쓰고 있을 때만). 다른 모델을 고르면 dropMoved로 지워요
export const movedNote = (slot, cur) => { const n = (settings.get('modelMoved') || {})[slot]; return n && n.to === String(cur || '').trim() ? n : null; };
export const dropMoved = slot => { const o = { ...(settings.get('modelMoved') || {}) }; if (!(slot in o)) return; delete o[slot]; settings.set('modelMoved', o); };
// 까닭을 쉬운 말로 (모델 이름 뒤에 '모델'을 붙여서 은·는, 로·으로가 늘 맞게). 화면에는 목록의 이름만 쓰고 'gemini-…' 같은 영어 코드는 쓰지 않아요
const dayText = g => `${+g.gone.slice(0, 4)}년 ${+g.gone.slice(5, 7)}월 ${+g.gone.slice(8)}일`;
export function movedText(n) {
  if (!n) return '';
  if (n.why === 'old') return `기본 모델을 더 싸고 새로운 ${modelName(n.to)} 모델로 바꿨어요. 예전 모델(${modelName(n.from)})도 목록에서 고를 수 있어요.`;
  const g = infoOf(n.from);
  return `예전에 고른 ${modelName(n.from)} 모델은 구글이 ${g && g.gone ? dayText(g) + '에 ' : ''}끝내서, 추천하는 ${modelName(n.to)} 모델로 바꿨어요.`;
}
// 끝났거나 구글이 다른 모델로 보내는 모델을 쓰고 있을 때 알려 줄 말 (아니면 빈칸)
export function goneText(id) {
  const g = goneOf(id), r = infoOf(id), n = modelName(id);
  if (!g) return r && r.route ? `${n} 모델은 구글이 ${modelName(r.route)} 모델로 대신 보내요. 그 모델이 답하고 그 요금을 받아요.` : '';
  return g.route ? `${n} 모델은 구글이 ${dayText(g)}에 끝냈어요. 지금은 구글이 ${modelName(g.route)} 모델로 대신 보내고 그 요금을 받아요.` : `${n} 모델은 구글이 ${dayText(g)}에 끝내서 요청이 되지 않아요.`;
}

// 앱을 켤 때 한 번: 글 모델, 그림 고치기 모델 (영상 자막 번역·AI 영상은 그 창이 열릴 때 따로 봐요)
export function moveModels() {
  const out = [];
  const t = moveSaved('textModel', settings.get('textModel'), 'text'); if (t) { out.push(['글 모델', settings.get('textModel'), t]); settings.set('textModel', t); }
  const i = moveSaved('imageModel', settings.get('imageModel'), 'image', OLD_IMAGE); if (i) settings.set('imageModel', i);
  const e = settings.get('editByText'), o = e && typeof e === 'object' ? e : null, m = moveSaved('editByText', o && o.model, 'image', OLD_IMAGE); if (m && o) settings.set('editByText', { ...o, model: m });   // 저장한 게 없어도 칸을 봤다고 적어요 (뒤에 일부러 고른 예전 모델을 다음에 바꾸지 않게)
  return out;   // 글 모델처럼 늘 쓰는 칸을 바꿨으면 알려 줄 것 [[칸, 예전, 새것]]
}
