// API 금액 어림: 제미나이 요금표(100만 토큰당 달러, 2026-11-11에 확인한 값)로 계산해요. 실제 청구는 구글이 정해요.
import { settings } from './settings.js';
// [모델 이름, [[이날까지(그날 포함), 입력, 출력] …]] 마지막 칸은 그 뒤로 계속
const PRICES = [
  [/^gemini-4-carbon/, [['2026-11-30', 2, 10], [null, 4, 20]]],
  [/^gemini-4-argon/, [['2026-11-30', 2, 10], [null, 4, 20]]],
  [/^gemini-3\.8-flash-lite-tts/, [['2026-12-31', 0.5, 6], [null, 1, 12]]],
  [/^gemini-3\.8-flash-tts/, [['2026-12-31', 0.5, 9], [null, 1, 18]]],
  [/^gemini-3\.[678]-flash(?!-lite)/, [['2026-12-31', 0.75, 3.75], [null, 1.5, 7.5]]],
  [/^gemini-3\.1-pro/, [[null, 2, 12]]],
  [/^gemini-3\.5-flash-lite/, [[null, 0.3, 2.5]]],
  [/^gemini-3\.5-flash/, [[null, 1.5, 9]]],
  [/^gemini-2\.5-pro/, [[null, 1.25, 10]]],
  [/^gemini-2\.5-flash-lite/, [[null, 0.1, 0.4]]],
  [/^gemini-2\.5-flash/, [[null, 0.3, 2.5]]],
  [/^gemini-omni/, [[null, 1.5, 17.5]]],
];
const dayOf = t => { const d = new Date(t || Date.now()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// 기록 한 줄 → 달러 (요금을 모르는 모델이나 NovelAI는 null)
export function costOf(row) {
  const P = PRICES.find(p => p[0].test(String(row.model || ''))); if (!P) return null;
  const day = dayOf(row.t), r = P[1].find(x => !x[0] || day <= x[0]) || P[1].at(-1);
  return ((row.in || 0) * r[1] + ((row.out || 0) + (row.th || 0)) * r[2]) / 1e6;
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
// AI 영상: 영상 1초당 받는 토큰 (720p 1초 = 5,792토큰)
const VID_TOK = { '360p': 5792 / 3, '720p': 5792, '1080p': 5792 * 1.5 };
export const estVid = (model, res, sec = 8) => costOf({ model, in: 1500, out: sec * (VID_TOK[res] || 5792) });
export const estText = (usd, extra) => (usd == null ? '예상 금액: 이 모델은 요금을 몰라요' : `예상 금액 약 ${money(usd)}`) + (extra ? ` · ${extra}` : '');
// t0 뒤로 그 종류(kind, 없으면 모두)에 쓴 금액 (달러, 요금을 아는 것만)
export const spentSince = (log, t0, kind) => log.filter(r => r.t >= t0 && (!kind || r.kind === kind)).reduce((a, r) => a + (costOf(r) || 0), 0);
// 이번 달: 제미나이 금액(달러)과 NovelAI에 쓴 Anlas (쓴 양을 확인한 요청만), NovelAI 요청 수
export function monthOf(log) {
  const now = new Date(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), M = log.filter(r => r.t >= m0), nai = M.filter(r => String(r.kind).startsWith('nai'));
  return { usd: M.reduce((a, r) => a + (costOf(r) || 0), 0), anlas: nai.reduce((a, r) => a + (+r.anlas || 0), 0), nai: nai.length, key: `${now.getFullYear()}-${now.getMonth() + 1}` };
}
// 예산(원, 0이면 없음)
export const budget = () => Math.max(0, +settings.get('apiBudget') || 0);
