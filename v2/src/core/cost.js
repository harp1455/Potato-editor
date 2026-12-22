// API 금액 어림: 제미나이 요금표(100만 토큰당 달러, 2026-12-22에 확인한 값)로 계산해요. 실제 청구는 구글이 정해요.
import { NS } from './brand.js';
import { settings } from './settings.js';
import { usageLog } from '../api/gemini.js';
// [모델 이름, [[이날까지(그날 포함), 입력, 출력, 그림 출력] …]] 마지막 줄은 그 뒤로 계속. 그림을 만드는 모델만 그림 출력 요금이 따로 있어요. 위에서부터 맞는 첫 줄을 써요
const PRICES = [
  [/^gemini-nano-banana-3/, [[null, 1.5, 7.5, 30]]],   // 1K 한 장 $0.0336
  [/^gemini-3\.1-flash-lite-image/, [[null, 0.25, 1.5, 30]]],
  [/^gemini-3\.1-flash-image/, [[null, 0.5, 3, 60]]],   // 1K 한 장 $0.067
  [/^gemini-3-pro-image/, [[null, 2, 12, 120]]],   // 1K·2K 한 장 $0.134
  [/^gemini-2\.5-flash-image/, [[null, 0.3, 2.5, 30]]],   // 한 장 $0.039
  [/^gemini-2\.5-flash.*-tts/, [[null, 0.5, 10]]],
  [/^gemini-2\.5-pro.*-tts/, [[null, 1, 20]]],
  [/^gemini-transcribe-1/, [[null, 1.25, 7.5]]],
  [/^gemini-4-hydrogen/, [[null, 1.5, 7.5]]],
  [/^gemini-4-neon/, [[null, 3, 15]]],
  [/^gemini-4-carbon/, [['2026-11-30', 2, 10], [null, 4, 20]]],
  [/^gemini-4-argon/, [['2026-11-30', 2, 10], [null, 4, 20]]],
  [/^gemini-3\.8-flash-lite-tts/, [['2026-12-31', 0.5, 6], [null, 1, 12]]],
  [/^gemini-3\.8-flash-tts/, [['2026-12-31', 0.5, 9], [null, 1, 18]]],
  [/^gemini-3\.[678]-flash(?!-lite)/, [['2026-12-31', 0.75, 3.75], [null, 1.5, 7.5]]],
  [/^gemini-3\.1-flash-lite/, [[null, 0.25, 1.5]]],
  [/^gemini-3\.1-pro/, [[null, 2, 12]]],
  [/^gemini-3\.5-flash-lite/, [[null, 0.3, 2.5]]],
  [/^gemini-3\.5-flash/, [[null, 1.5, 9]]],
  [/^gemini-2\.5-pro/, [[null, 1.25, 10]]],
  [/^gemini-2\.5-flash-lite/, [[null, 0.1, 0.4]]],
  [/^gemini-2\.5-flash/, [[null, 0.3, 2.5]]],
  [/^gemini-omni-1\.2/, [[null, 1.5, 12]]],   // 2026-12-07에 확인: 영상 1초 360p $0.023, 720p $0.07, 1080p $0.104, 4K $0.209
  [/^gemini-omni/, [['2026-12-02', 1.5, 17.5], [null, 1.5, 12]]],   // 1.1: 12월 3일부터 구글이 1.2로 보내고 1.2 요금으로 받아요
];
const dayOf = t => { const d = new Date(t || Date.now()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// 기록 한 줄 → 달러 (요금을 모르는 모델은 null)
export function costOf(row) {
  const P = PRICES.find(p => p[0].test(String(row.model || ''))); if (!P) return null;
  const day = dayOf(row.t), r = P[1].find(x => !x[0] || day <= x[0]) || P[1].at(-1);
  const out = row.out || 0, pic = r[3] ? Math.min(out, row.img || (row.sum ? 0 : out)) : 0;   // 그림 토큰을 따로 안 적은 예전 기록은 받은 것을 모두 그림으로 봐요
  return ((row.in || 0) * r[1] + (out - pic + (row.th || 0)) * r[2] + pic * (r[3] || 0)) / 1e6;
}
export const krw = () => +settings.get('krw') || 1340;
export function money(usd) {
  if (usd == null) return '모름';
  const w = usd * krw();
  return `${w < 1 ? '1원 미만' : Math.round(w).toLocaleString('ko-KR') + '원'} ($${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)})`;
}
// 오늘, 이번 달, 전체 합계 (달러)
export function totals(log) {
  const now = new Date(), d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), sum = f => log.filter(f).reduce((a, r) => a + (costOf(r) || 0), 0);
  return { day: sum(r => r.t >= d0), month: sum(r => r.t >= m0), all: sum(() => true) };
}

// ---- 미리 어림 (8.x처럼 돌리기 전에 보여 줘요) ----
// 글 → 대략 토큰 수 (한글·일본어·한자는 한 글자에 약 1토큰, 나머지는 4글자에 1토큰)
export function tokOf(s) { s = String(s || ''); const c = (s.match(/[ᄀ-ᇿ぀-ヿ㄰-㆏㐀-鿿가-힯豈-﫿]/g) || []).length; return Math.ceil(c + (s.length - c) / 4); }
// 말하는 데 걸리는 시간 (초, 대략)
function speechSec(s) {
  s = String(s || '').replace(/<[^>]*>/g, ' '); const cjk = (s.match(/[぀-ヿ㐀-鿿가-힯]/g) || []).length, words = (s.replace(/[぀-ヿ㐀-鿿가-힯]/g, ' ').match(/[A-Za-z0-9']+/g) || []).length;
  return 0.5 + cjk / 6.5 + words / 2.6 + ((String(s).match(/<(short pause|long pause|laugh|sigh|cough)>/g) || []).length) * 0.6;
}
// 더빙: 대사마다 (지시 30 + 대사 + 말투) 보내고, 목소리 1초에 25토큰을 받아요
export const estDub = (model, lines, style = '') => costOf({ model, in: lines.reduce((a, t) => a + 30 + tokOf(t) + tokOf(style), 0), out: lines.reduce((a, t) => a + speechSec(t) * 25, 0) });
// 말로 그림 고치기: 그림 한 장(약 1,120토큰)과 글을 보내고 1K 그림 한 장을 받아요 (구글 요금표: 1K 한 장 1,120토큰)
export const estEdit = (model, text = '') => costOf({ model, in: 1120 + tokOf(text), out: 1120, img: 1120 });
// AI 영상: 영상 1초당 받는 토큰 (구글 요금표: 360p 1,931 · 720p 5,792 · 1080p 8,688 · 4K 17,376)
export const VID_TOK = { '360p': 1931, '720p': 5792, '1080p': 8688, '4k': 17376 };
// o = { imgs(보내는 그림 수, 기본 1), text(보내는 글), prevSec·prevRes(이어서 고칠 때 앞 영상: 다시 읽는 값은 어림) }
export const estVid = (model, res, sec = 8, o = {}) => costOf({ model, in: 300 + (o.imgs ?? 1) * 1100 + tokOf(o.text || '') + (o.prevSec || 0) * (VID_TOK[o.prevRes] || 0), out: sec * (VID_TOK[res] || 5792) });
// job·model을 주면 지난 기록으로 보정한 값을 보여요 (아래 calOf)
export const estText = (usd, extra, job, model) => estMix(model, [[job, usd]], extra);
// 여러 일을 한 번에 할 때 (예: 그림 속 글자 + 대사 번역): parts = [[일, 보정 전 달러] …]. 일마다 따로 보정해서 더해요
export function estMix(model, parts, extra) {
  let usd = 0, n = 0; const unk = !parts.length || parts.some(p => p[1] == null);
  if (!unk) for (const [job, u] of parts) { const c = job ? calOf(job, model) : { k: 1, n: 0 }; usd += u * c.k; n = Math.max(n, c.n); }
  return (unk ? '예상 금액: 이 모델은 요금을 몰라요' : `예상 금액 약 ${money(usd)}${n ? ` (지난 ${n}번 기록으로 보정)` : ''}`) + (extra ? ` · ${extra}` : '');
}
// t0 뒤로 그 종류(kind, 없으면 모두)에 쓴 금액 (달러, 요금을 아는 것만)
export const spentSince = (log, t0, kind) => log.filter(r => r.t >= t0 && (!kind || r.kind === kind)).reduce((a, r) => a + (costOf(r) || 0), 0);
// 이번 달 제미나이 금액(달러)
export function monthOf(log) {
  const now = new Date(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), M = log.filter(r => r.t >= m0);
  return { usd: M.reduce((a, r) => a + (costOf(r) || 0), 0), key: `${now.getFullYear()}-${now.getMonth() + 1}` };
}
// 예산(원, 0이면 없음)
export const budget = () => Math.max(0, +settings.get('apiBudget') || 0);

// ---- 글 일 어림 (8.x apiEstTx·apiEstTr처럼). 요청마다 앞에 붙는 안내문(약 180토큰)과 지시를 합쳐 약 350토큰이에요 ----
const PRE = 350;
// 대사 번역·다듬기: reqs = 요청마다 보낼 대사 목록. 보낸 대사의 약 1.9배를 받고, 생각하는 데 1,300토큰쯤 써요. memo = 용어집·말투 메모·문맥
export const estTx = (model, reqs, memo = '') => costOf({ model, in: reqs.reduce((a, L) => a + PRE + tokOf(memo) + tokOf(L.join('\n')) * 1.15 + L.length * 3, 0), out: reqs.reduce((a, L) => a + tokOf(L.join('\n')) * 1.9 + 1300, 0) });
// 그림 속 글자 번역: 조각마다 그림(약 1,120토큰)과 지시를 보내고, 찾은 글자와 번역(JSON)과 생각을 받아요 (조각당 약 2,600토큰)
export const estTrImg = (model, pieces, memo = '') => costOf({ model, in: pieces * (1120 + PRE + tokOf(memo)), out: pieces * 2600 });
// 대사 초안: 페이지 그림 한 장과 장면 설명을 보내고, 말풍선 수만큼 짧은 대사를 받아요
export const estDraft = (model, bubbles, note = '') => costOf({ model, in: 1120 + PRE + tokOf(note) + bubbles * 20, out: bubbles * 30 + 1300 });

// ---- 지난 기록으로 보정 (8.x처럼): 일을 마칠 때마다 처음 어림(보정 전)과 실제로 쓴 금액을 적어 두고,
// 같은 일·같은 모델의 최근 8번에서 (실제 ÷ 어림)의 가운데값을 다음 어림에 곱해요 (2번 이상 쌓이면, 0.3~4배 사이로)
// 보정 전 어림을 적어 둬서, 보정이 다시 보정되며 흔들리지 않아요
const CAL = NS + '.costCal';
const calLog = () => { try { const a = JSON.parse(localStorage.getItem(CAL) || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; } };
export function calOf(job, model) {
  const R = calLog().filter(r => r.job === job && r.model === model && r.est > 0 && r.usd > 0).slice(0, 8).map(r => r.usd / r.est).sort((a, b) => a - b);
  return R.length < 2 ? { k: 1, n: 0 } : { k: Math.min(4, Math.max(0.3, R[R.length >> 1])), n: R.length };
}
// 일 하나에 쓴 금액 재기: 시작할 때 부르고, 끝나면 end(잘 끝났는지)로 그동안 그 종류(kind)의 요청에 쓴 금액(달러)을 받아요.
// 요청이 하나도 없었으면 null. 잘 끝났고 금액을 알면 보정 기록에 남겨요
export function costRun(job, model, est, kind) {
  // 시작할 때 맨 위(가장 새) 기록을 기억해 두고, 그 위에 새로 쌓인 것만 세요. 시각(밀리초)으로만 가르면 바로 앞 일과 같은 밀리초에 끝난 요청이 두 번 세어졌어요
  const t0 = Date.now(), key = r => JSON.stringify(r), h0 = usageLog()[0], k0 = h0 ? key(h0) : null;
  return { t0, end(ok) {
    const all = usageLog(); let i = k0 == null ? all.length : all.findIndex(r => key(r) === k0); if (i < 0) i = all.filter(r => r.t >= t0).length;
    const L = all.slice(0, i).filter(r => !kind || r.kind === kind); if (!L.length) return null;
    const usd = L.reduce((a, r) => a + (costOf(r) || 0), 0);
    if (ok && est > 0 && usd > 0) try { localStorage.setItem(CAL, JSON.stringify([{ t: Date.now(), job, model, est, usd }, ...calLog()].slice(0, 120))); } catch (_) { /* 저장 공간이 막혀 있으면 건너뜀 */ }
    return usd;
  } };
}
// 끝난 알림에 붙일 말 (요청이 없었으면 빈칸)
export const spentText = usd => (usd == null ? '' : `방금 쓴 금액 약 ${money(usd)}`);
