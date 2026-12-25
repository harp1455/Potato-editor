// 제미나이로 가는 요청은 전부 이 파일 하나를 지나요.
// 여기서 안전 설정 5가지를 모두 꺼요. 따로 덧붙이는 안내문은 없어요 (성인 인증을 마친 사람만 받는 곳에서 배포).
// 번역·더빙·영상 같은 기능은 이 통로만 부르면 되고, 따로 챙길 필요가 없어요.
import { NS } from '../core/brand.js';
import { noteDetail } from '../core/errlog.js';
import { settings } from '../core/settings.js';
import { geminiKey, loadKey } from '../core/gkey.js';   // 키는 설치판이면 이 PC의 보안 저장소에서 와요

const API = 'https://generativelanguage.googleapis.com/v1beta';

export const SAFETY_CATEGORIES = [
  'HARM_CATEGORY_HARASSMENT',
  'HARM_CATEGORY_HATE_SPEECH',
  'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT',
  'HARM_CATEGORY_CIVIC_INTEGRITY',
];
export const safetyOff = (threshold = 'OFF') => SAFETY_CATEGORIES.map(category => ({ category, threshold }));

// 사용 기록: 요청마다 언제·무엇을·얼마나(토큰) 썼는지 이 컴퓨터에 남겨요 (가장 새것 500개).
// 500개에서 밀려난 것은 버리지 않고 날짜·모델별 합계(OLD)로 모아 둬요. 그래야 많이 쓴 달에도 이번 달 금액과 예산이 줄지 않아요
const USE = NS + '.usage', OLD = NS + '.usageOld', KEEP = 500;
export function usageLog() { try { return JSON.parse(localStorage.getItem(USE) || '[]'); } catch (_) { return []; } }
// 기록마다 그때 열려 있던 작업 이름을 붙여요 (API 기록의 '작업별 합계'용). 앱이 켜질 때 알려 줘요
let useTag = () => '';
export const setUseTag = fn => { useTag = fn; };
const oldSum = () => { try { const o = JSON.parse(localStorage.getItem(OLD) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (_) { return {}; } };
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
function keepSum(rows) {
  const O = oldSum();
  for (const r of rows) { if (String(r.kind).startsWith('nai')) continue; const D = O[dayKey(r.t)] || (O[dayKey(r.t)] = {}), a = D[r.model] || (D[r.model] = [0, 0, 0, 0]); a[0] += r.in || 0; a[1] += r.out || 0; a[2] += r.th || 0; a[3] += r.img ?? (/image|banana/.test(r.model) ? r.out || 0 : 0); }
  localStorage.setItem(OLD, JSON.stringify(O));
}
// 금액을 셀 때 쓰는 기록 모두: 최근 500개 + 그 앞의 날짜·모델별 합계 (한 줄 = 그날 그 모델)
export function usageAll() {
  const old = []; for (const [day, D] of Object.entries(oldSum())) { const [y, m, d] = day.split('-').map(Number), t = new Date(y, m - 1, d).getTime(); for (const [model, a] of Object.entries(D)) old.push({ t, model, in: a[0], out: a[1], th: a[2], img: a[3], sum: true }); }
  return [...usageLog(), ...old];
}
export const usageRaw = () => { try { return [localStorage.getItem(USE) || '', localStorage.getItem(OLD) || '']; } catch (_) { return ['', '']; } };   // 바뀌었는지 보는 용
// 받은 것 중 그림 토큰 수 (그림은 요금이 글과 달라요)
const imgTok = u => (u.candidatesTokensDetails || []).filter(d => d && d.modality === 'IMAGE').reduce((a, d) => a + (d.tokenCount || 0), 0);
export function logUse(kind, model, usage, extra) {
  const u = usage || {}, row = { t: Date.now(), proj: (() => { try { return useTag() || ''; } catch (_) { return ''; } })(), kind, model, in: u.promptTokenCount ?? u.total_input_tokens ?? u.input_tokens ?? 0, out: u.candidatesTokenCount ?? u.total_output_tokens ?? u.output_tokens ?? 0, th: u.thoughtsTokenCount ?? u.total_thought_tokens ?? u.total_reasoning_tokens ?? 0, ...(imgTok(u) ? { img: imgTok(u) } : {}), ...(extra || {}) };
  const L = [row, ...usageLog()];
  try { if (L.length > KEEP) keepSum(L.splice(KEEP)); localStorage.setItem(USE, JSON.stringify(L)); } catch (_) { /* 저장 공간이 막혀 있으면 건너뜀 */ }
}
export const usageClear = () => { try { localStorage.removeItem(USE); localStorage.removeItem(OLD); } catch (_) { /* 없음 */ } };

export class ApiError extends Error {
  constructor(code, message, detail) { super(message); this.code = code; this.detail = detail || ''; noteDetail(code, message, detail); }
}

// 요청 모양을 만드는 곳. 시험에서 이 함수만 따로 확인해요. 보낸 내용은 그대로 두고 안전 설정만 붙여요
export function buildBody(kind, body = {}, { threshold = 'OFF' } = {}) {
  return { ...body, safetySettings: safetyOff(threshold) };
}

const WHY = {
  SAFETY: '구글의 안전 거름막이 막았어요. 안전 설정은 모두 끄고 보냈지만, 이 모델에는 끌 수 없는 거름막이 따로 있어요.',
  PROHIBITED_CONTENT: '구글이 어떤 설정으로도 허용하지 않는 내용으로 판단했어요.',
  BLOCKLIST: '구글이 금지어로 정한 말이 들어 있어요.',
  RECITATION: '이미 있는 글과 너무 비슷해서 막혔어요.',
  IMAGE_SAFETY: '구글의 그림 거름막이 막았어요. 그림 거름막은 안전 설정으로 끌 수 없어요.',
  SPII: '개인 정보로 보이는 내용이 있어서 막혔어요.',
  LANGUAGE: '이 모델이 지원하지 않는 언어예요.',
  NO_IMAGE: '모델이 그림을 만들지 않았어요.',
  IMAGE_PROHIBITED_CONTENT: '구글이 어떤 설정으로도 허용하지 않는 그림으로 판단했어요.',
  IMAGE_OTHER: '구글이 그림을 만들다가 이유를 밝히지 않고 멈췄어요.',
  OTHER: '구글이 이유를 밝히지 않고 막았어요.',
};
// 모르는 이유는 구글이 준 이름을 그대로 붙여 보여 줘요 (무엇 때문인지 찾을 수 있게)
const why = r => WHY[r] || `구글이 준 이유: ${r}`;

export function ready() {
  if (!settings.get('adult')) throw new ApiError('adult', '성인 확인을 마친 뒤에 쓸 수 있어요. 설정 > AI와 API에서 확인해 주세요.');
  if (!geminiKey()) throw new ApiError('key', 'API 키가 없어요. 설정 > AI와 API에 제미나이 키를 넣어 주세요.');
}

// ---- 보내기: 잠깐 바쁘거나 끊긴 것은 스스로 다시 해요 ----
// waits = 다시 하기 전에 쉬는 시간(ms), limit = 답 하나를 기다리는 가장 긴 시간(ms). 시험에서 줄여 써요
export const RETRY = { waits: [3000, 10000, 25000], limit: 300000 };
const stopped = () => new ApiError('stop', '멈췄어요.');
const sleep = (ms, signal) => new Promise((res, rej) => { if (signal && signal.aborted) return rej(stopped()); const off = () => { clearTimeout(t); rej(stopped()); }, t = setTimeout(() => { if (signal) signal.removeEventListener('abort', off); res(); }, ms); if (signal) signal.addEventListener('abort', off, { once: true }); });   // 기다리기 전에 이미 멈췄어도 알아봐요
// 한 번 보내고 읽기까지. 멈추거나(signal) 너무 오래 걸리면(limit) 바로 끊어요
function once(url, init, read, signal) {
  if (signal && signal.aborted) return Promise.reject(stopped());
  const ctl = new AbortController(); let t = 0, off = null;
  const cut = new Promise((_, rej) => {
    const end = e => { rej(e); ctl.abort(); };
    t = setTimeout(() => end(new ApiError('time', `${Math.round(RETRY.limit / 60000)}분이 지나도 답이 오지 않아서 멈췄어요. 잠시 뒤에 다시 해 주세요.`)), RETRY.limit);
    if (signal) { off = () => end(stopped()); signal.addEventListener('abort', off, { once: true }); }
  });
  const work = (async () => { const res = await fetch(url, { ...init, signal: ctl.signal }); return [res, await read(res)]; })();
  return Promise.race([work, cut]).finally(() => { clearTimeout(t); if (off) signal.removeEventListener('abort', off); });
}
// 구글이 '이만큼 뒤에 다시'라고 알려 준 시간(ms). 하루 한도면 Infinity (기다려도 안 풀려요)
function waitHint(res, j) {
  const D = ((j && j.error && j.error.details) || []).filter(Boolean);
  if (D.some(d => (d.violations || []).some(v => /PerDay/i.test(v.quotaId || '')))) return Infinity;
  const s = D.map(d => parseFloat(d.retryDelay)).find(n => n > 0) || parseFloat(res.headers.get('retry-after')) || 0; return s * 1000;
}
// 상태 번호 → 쉬운 말 (다시 해도 안 됐을 때)
function failOf(res, j, day) {
  const msg = String((j && j.error && j.error.message) || '');
  if (res.status === 400 && /API key|API_KEY/i.test(msg)) return Object.assign(new ApiError('key', 'API 키가 맞지 않아요. 키를 다시 확인해 주세요.'), { wrongKey: true });   // 키 자체가 틀림 (모델과 상관없어요: 자동 자막이 '이 키로 못 쓰는 모델'로 기억하지 않게)
  if (res.status === 401 || res.status === 403) return new ApiError('key', '이 API 키로는 쓸 수 없어요. 권한이 없거나 막힌 키예요.');
  if (res.status === 429) return new ApiError('quota', day ? '오늘 쓸 수 있는 사용량 한도를 다 썼어요. 내일 다시 하거나 다른 모델을 골라 주세요.' : '지금은 사용량 한도에 걸렸어요. 잠시 뒤에 다시 해 주세요.', msg);
  if (res.status === 404) return new ApiError('model', '이 모델을 찾지 못했어요. 설정에서 다른 모델을 골라 주세요.', msg);
  if (res.status >= 500) return new ApiError('http', '구글 서버가 바쁘거나 문제가 생겼어요. 잠시 뒤에 다시 해 주세요.', `${res.status} ${msg}`);
  return new ApiError(res.status === 400 ? 'bad' : 'http', msg || `요청이 실패했어요 (${res.status})`, msg);
}
// o.signal = 멈추기, o.onRetry(글) = 다시 하려고 쉬는 동안 보여 줄 말('' = 다시 보냈어요), o.retry = false면 다시 하지 않아요 (스스로 다시 하는 일).
// o.costly = 한 번에 비싼 일(영상): 서버가 받지 않은 것이 확실할 때(429·503)만 다시 보내요. 받았는지 모르면 두 번 만들어질 수 있어서 그대로 알려요
async function send(url, init, read, { signal, onRetry, retry = true, costly = false } = {}) {
  const tell = t => { if (onRetry) onRetry(t); }, W = RETRY.waits, free = (init.method || 'GET') === 'GET';
  for (let n = 0; ; n++) {
    let res, j, err = null; const t0 = Date.now();
    try { [res, j] = await once(url, init, read, signal); if (res.ok) return j; }
    catch (e) { if (e instanceof ApiError) throw e; err = e; }
    const left = retry && n < W.length; let wait = W[n], why;
    if (err) {   // 연결하지 못함. 보내자마자 끊긴 것만 다시 (오래 있다 끊겼으면 서버가 이미 만들었을 수 있어요)
      why = '인터넷 연결이 끊겼어요.';
      if (!left || (!free && (costly || n >= 2 || Date.now() - t0 > 15000)) || navigator.onLine === false) throw new ApiError('net', '인터넷에 연결하지 못했어요.');
    } else {
      const hint = waitHint(res, j), again = res.status === 429 || res.status === 503 || (res.status >= 500 && (free || !costly));
      if (!left || !again || hint > 60000) throw failOf(res, j, hint === Infinity);
      wait = Math.max(wait, hint); why = res.status === 429 ? '사용량 한도에 걸렸어요.' : '구글 서버가 바빠요.';
    }
    const end = Date.now() + wait; for (let ms = wait; ms > 0; ms = end - Date.now()) { tell(`${why} ${Math.max(1, Math.ceil(ms / 1000))}초 뒤에 다시 해요 (${n + 1}/${W.length})`); await sleep(Math.min(1000, ms), signal); }
    tell('');
  }
}
const http = (method, path, body, opt) => send(API + path, { method, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey() }, body: body ? JSON.stringify(body) : undefined }, async res => { try { return (await res.json()) || {}; } catch (_) { return {}; } }, opt);   // 본문이 비어 있을 수 있어요

// 글을 만들어 달라는 요청 (번역·다듬기·대사 초안 등). opt에 signal(멈추기)·onRetry(다시 하는 중이라는 글)·retry를 넣을 수 있어요 (위 send)
export async function generate(kind, model, body, opt = {}) {
  await loadKey(); ready();
  const path = `/models/${encodeURIComponent(model)}:generateContent`;
  let j;
  try { j = await http('POST', path, buildBody(kind, body, opt), opt); }
  catch (e) {
    // 오래된 모델은 '끔(OFF)'을 몰라서 거절해요. 그때는 가장 느슨한 값으로 한 번 더 보내요.
    if (e.code === 'bad' && /threshold|OFF|safety_?settings/i.test(e.detail)) j = await http('POST', path, buildBody(kind, body, { ...opt, threshold: 'BLOCK_NONE' }), opt);
    else throw e;
  }
  if (j.usageMetadata) logUse(kind, model, j.usageMetadata);   // 막히거나 잘린 답도 구글이 요금을 받아서, 답을 살피기 전에 적어요
  const fb = j.promptFeedback && j.promptFeedback.blockReason;
  if (fb) throw new ApiError('blocked', '보낸 내용이 막혔어요. ' + why(fb), fb);
  const c = (j.candidates || [])[0];
  if (!c) throw new ApiError('empty', '제미나이가 아무것도 돌려주지 않았어요.');
  const text = ((c.content && c.content.parts) || []).map(p => p.text || '').join('');
  // 길이 제한에 걸린 것은 막힌 게 아니에요 (생각하는 모델은 생각에 쓴 만큼도 길이에 들어가요)
  if (!text && c.finishReason === 'MAX_TOKENS') { if (opt.allowCut) return { text: '', finish: 'MAX_TOKENS', usage: j.usageMetadata || null, raw: j }; throw new ApiError('cut', '답이 길이 제한에 걸려 나오지 못했어요. 한 번에 보내는 양을 줄여서 다시 해 주세요.', 'MAX_TOKENS'); }
  const pic = ((c.content && c.content.parts) || []).some(p => p.inlineData);
  if (!text && !pic && c.finishReason && c.finishReason !== 'STOP') throw new ApiError('blocked', '답을 만들다가 막혔어요. ' + why(c.finishReason), c.finishReason);
  if (!j.usageMetadata) logUse(kind, model, null);
  return { text, finish: c.finishReason || '', usage: j.usageMetadata || null, raw: j };
}

// 설정 창의 '연결 확인': 키가 맞는지, 안전 설정을 끈 요청을 서버가 받아 주는지 한 번에 봐요.
export async function check() {
  await loadKey(); ready();
  // 길이 제한을 걸지 않아요: 생각하는 모델은 생각만으로 제한을 다 써서 답이 비어 버려요 (답이 비면 '막혔어요'로 잘못 보일 수 있어요)
  const r = await generate('write', settings.get('textModel'), { contents: [{ role: 'user', parts: [{ text: 'Reply with the single word: ok' }] }] }, { allowCut: true, retry: false });   // 확인은 바로 답을 봐야 해서 다시 하지 않아요
  return r.text.trim() || 'ok';
}

// ---- Interactions API (목소리·영상처럼 새 모델이 쓰는 길) ----
// 여기도 똑같이: 안전 설정 5가지(혐오·위험·괴롭힘·성적 내용·탈옥 판정)를 모두 꺼요.
export const SAFETY_TYPES = ['hate_speech', 'dangerous_content', 'harassment', 'sexually_explicit', 'jailbreak'];
export function buildInteraction(kind, body = {}, { safety = true } = {}) {
  return safety ? { ...body, safety_settings: SAFETY_TYPES.map(type => ({ type, threshold: 'off' })) } : { ...body };
}
// 답 어디에 있든 원하는 종류(audio·video)의 조각과 글을 찾아요
function find(o, type, out = { hits: [], texts: [] }, d = 0) {
  if (!o || d > 8 || typeof o !== 'object') return out;
  if (Array.isArray(o)) { for (const x of o) find(x, type, out, d + 1); return out; }
  if (o.type === type && (o.data || o.uri)) out.hits.push(o); else if (o.type === 'text' && typeof o.text === 'string') out.texts.push(o.text);
  for (const k in o) if (o[k] && typeof o[k] === 'object') find(o[k], type, out, d + 1);
  return out;
}
// 보내고, 오래 걸리면 끝날 때까지 물어봐요 (영상·목소리·받아쓰기가 같이 써요). bodies = 서버가 안 받으면 차례로 해 볼 요청 모양들
async function post(kind, bodies, opt, { signal, onWait, pollMs = 3000 } = {}) {
  let j = null, first = null, note = '';
  // 모델이 안전 설정 칸을 모르면(400) 그 칸만 빼고 다시 보내요. 뺐으면 note로 알려요
  const tries = [{}, { safety: false }];
  outer: for (const body of [].concat(bodies)) {
    for (const t of tries) {
      try { j = await http('POST', '/interactions', buildInteraction(kind, body, t), opt); note = t.safety === false ? '이 모델은 안전 설정을 받지 않아 빼고 보냈어요.' : ''; break outer; }
      catch (e) {
        if (e.code !== 'bad') throw e;
        if (/block|polic|prohibit|violat/i.test(e.detail) && !/safety_settings/i.test(e.detail)) throw new ApiError('blocked', '제미나이가 이 요청을 거절했어요. ' + WHY.SAFETY, e.detail);
        first = first || e;
        if (!/safety_settings|threshold/i.test(e.detail)) break;   // 안전 설정 탓이 아니면 다음 요청 모양으로
      }
    }
  }
  if (!j) throw first || new ApiError('bad', '요청이 실패했어요.');
  for (let n = 0; j && j.id && /^(in_progress|queued|pending|running|requires_action)$/.test(j.status || '') && n < 200; n++) {
    if (onWait) onWait(n); await sleep(pollMs, signal);
    j = await http('GET', `/interactions/${encodeURIComponent(j.id)}`, null, opt);
  }
  return { j, note };
}
// 요청을 보내고, 오래 걸리면 끝날 때까지 물어본 뒤, 결과 파일(Blob)을 돌려줘요
export async function interact(kind, type, bodies, { signal, onWait, onRetry, pollMs = 3000 } = {}) {
  await loadKey(); ready(); const opt = { signal, onRetry, costly: kind === 'video' };
  const { j, note } = await post(kind, bodies, opt, { signal, onWait, pollMs });
  const F = find(j, type), hit = F.hits[0];
  if (!hit) { const why = F.texts.join(' ').slice(0, 200) || (j && ((j.error && j.error.message) || j.status)) || ''; throw new ApiError('blocked', '제미나이가 결과를 만들지 않았어요. 사용 정책에 걸렸을 수 있어요. ' + why, why); }
  let u8, mime = String(hit.mime_type || hit.mimeType || '');
  if (hit.data) { const bin = atob(String(hit.data).replace(/-/g, '+').replace(/_/g, '/')); u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); }
  else {
    let url = hit.uri; const m = /files\/([^:/?]+)/.exec(url); if (m) url = `${API}/files/${m[1]}:download?alt=media`;
    u8 = await send(url, { headers: { 'x-goog-api-key': geminiKey() } }, async res => (res.ok ? new Uint8Array(await res.arrayBuffer()) : null), opt);   // 이미 만든 것이라 받는 길이 끊겨도 다시 받아요
  }
  logUse(kind, (j && j.model) || [].concat(bodies)[0].model, j && j.usage);
  return { u8, mime, note, usage: (j && j.usage) || null, id: (j && j.id) || '' };   // id = 이 대화(interaction)의 번호: 이어서 고칠 때 써요
}
// ---- 받아쓰기 (자동 자막): gemini-transcribe-1 ----
// 구글 문서(받아쓰기, Interactions API)대로 보내요: 소리를 base64로 싣고, 낱말마다 시각(word)과 말하는 사람(speaker)을 달라고 해요.
// 서버가 말하는 사람 나누기를 받지 않으면(400) 그것만 빼고, 그래도 안 되면 오류를 그대로 넘겨요 (부르는 쪽이 예전 방식으로 물러나요)
// o = { lang: 'ko-KR' 같은 말 (없으면 알아서), speakers: false면 사람 나누기 없이 }. 돌려주는 것: { text, words: [{ t, s, e, spk, lang }] } (s·e는 초)
export const STT_LANG = { ko: 'ko-KR', ja: 'ja-JP', en: 'en-US', zh: 'cmn-Hans-CN' };   // 중국어(보통화)는 구글 받아쓰기 언어표의 cmn-Hans-CN
export function sttBodies(model, b64, mime, o = {}) {
  const cfg = mode => ({ model, input: [{ type: 'audio', data: b64, mime_type: mime || 'audio/wav' }], generation_config: { transcription_config: { ...(o.lang ? { language_codes: [o.lang] } : {}), mode } } });
  const L = [];
  if (o.speakers !== false) L.push(cfg({ type: 'verbatim', timestamp_granularities: ['word'], diarization_mode: 'speaker' }));
  L.push(cfg({ type: 'verbatim', timestamp_granularities: ['word'] }));
  return L;
}
// '1.250s' · 1.25 · { seconds, nanos } → 초
const offSec = v => (v && typeof v === 'object' ? (+v.seconds || 0) + (+v.nanos || 0) / 1e9 : parseFloat(String(v ?? '').replace(/s$/, '')));
// 답 어디에 있든 낱말(시작·끝 시각이 붙은 것)과 받아 적은 글을 모아요 (Interactions: steps[].content[].annotations[] 의 word_info, generateContent: audioTranscription.words[])
export function sttRead(o, out = { words: [], texts: [] }, spk = '', d = 0) {
  if (!o || d > 12 || typeof o !== 'object') return out;
  if (Array.isArray(o)) { for (const x of o) sttRead(x, out, spk, d + 1); return out; }
  const s = o.start_offset ?? o.startOffset, e = o.end_offset ?? o.endOffset, w = o.text ?? o.word;
  if (s != null && typeof w === 'string') { const S = offSec(s), E = offSec(e ?? s); if (isFinite(S)) out.words.push({ t: w.trim(), s: S, e: isFinite(E) ? Math.max(S, E) : S, spk: String(o.speaker ?? o.speakerLabel ?? o.speaker_label ?? spk ?? ''), lang: String(o.language_code || o.languageCode || '') }); return out; }
  if (o.type === 'text' && typeof o.text === 'string') out.texts.push(o.text);
  const sp = String(o.speakerLabel ?? o.speaker_label ?? spk ?? '');
  for (const k in o) if (o[k] && typeof o[k] === 'object') sttRead(o[k], out, sp, d + 1);
  return out;
}
export async function transcribe(kind, model, b64, mime, o = {}, opt = {}) {
  await loadKey(); ready();
  const { j } = await post(kind, sttBodies(model, b64, mime, o), { signal: opt.signal, onRetry: opt.onRetry }, { signal: opt.signal, pollMs: 2000 });
  logUse(kind, (j && j.model) || model, j && (j.usage || j.usageMetadata));
  if (j && /^(failed|cancelled|incomplete)$/.test(j.status || '')) throw new ApiError('blocked', '받아쓰기를 끝내지 못했어요. ' + String((j.error && j.error.message) || j.status), String((j.error && j.error.message) || j.status));
  const R = sttRead(j && (j.steps || j.outputs || j.candidates || j)); R.words = R.words.filter(w => w.t).sort((a, b) => a.s - b.s);
  if (!R.words.length && !R.texts.length && !(j && (j.steps || j.outputs))) throw new ApiError('empty', '받아쓰기 모델이 알 수 없는 답을 보냈어요.', JSON.stringify(j || {}).slice(0, 300));   // 말이 없을 때도 빈 결과(steps)는 와요
  return { text: R.texts.join(' ').trim(), words: R.words };
}
function pcmWav(u8, sr) {
  const b = new ArrayBuffer(44 + u8.length), v = new DataView(b), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + u8.length, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, u8.length, true);
  new Uint8Array(b, 44).set(u8); return new Blob([b], { type: 'audio/wav' });
}

// 더빙: 대사 한 줄 → 소리 파일. style = 말투(영어로), voice = 목소리 이름
export async function speak(model, text, style, voice, opt) {
  const part = { type: 'text', text }; if (style) part.annotations = [{ type: 'speech_metadata', style }];
  const r = await interact('dub', 'audio', [
    { model, response_format: { type: 'audio' }, input: [{ type: 'user_input', content: [part] }], generation_config: { speech_config: [{ voice }] } },
    { model, response_format: { type: 'audio' }, input: [part], generation_config: { speech_config: [{ voice }] } },
    { model, response_format: { type: 'audio' }, input: [{ type: 'user_input', content: [part] }], generation_config: { speech_config: { voice } } },
  ], { pollMs: 2000, ...opt });
  const riff = r.u8.length > 12 && r.u8[0] === 0x52 && r.u8[1] === 0x49 && r.u8[2] === 0x46 && r.u8[3] === 0x46;
  const blob = riff ? new Blob([r.u8], { type: 'audio/wav' }) : (!r.mime || /l16|pcm|raw/i.test(r.mime)) ? pcmWav(r.u8, +(/rate=(\d+)/.exec(r.mime) || [])[1] || 24000) : new Blob([r.u8], { type: r.mime.split(';')[0] });
  return { blob, note: r.note };
}
// AI 영상: 그림 한 장(jpeg base64)을 첫 장면으로 움직이는 영상
export async function animate(model, jpegB64, prompt, ratio, resolution, opt) {
  const text = `Animate this image into a short video. Keep the art style, characters, colors and composition of the image exactly; start from this image as the first frame.\n${prompt}`;
  const base = { model, input: [{ type: 'image', data: jpegB64, mime_type: 'image/jpeg' }, { type: 'text', text }], response_format: { type: 'video', aspect_ratio: ratio, resolution } };
  const r = await interact('video', 'video', [{ ...base, generation_config: { video_config: { task: 'image_to_video' } } }, base], { pollMs: 5000, ...opt });
  return { blob: new Blob([r.u8], { type: r.mime || 'video/mp4' }), note: r.note };
}

// ---- AI 영상: 제미나이 Omni 1.2 ----
// 영상 요청의 모양은 모두 여기 한 곳에 모아 뒀어요. 구글 문서가 바뀌면 여기만 고치면 돼요 (2026-12-07에 구글 문서로 확인).
// (?) 표시는 문서로 다 확인하지 못한 칸이에요. 서버가 그 칸을 모르면(400) 그 칸을 뺀 모양으로 한 번 더 보내요.
export const OMNI = {
  model: 'gemini-omni-1.2-flash',
  old: /^gemini-omni-1\.1/,   // 구글이 2026-12-03부터 1.1 요청도 1.2로 보내고 1.2 요금으로 받아요
  res: ['360p', '720p', '1080p', '4k'], draft: ['360p', '720p'], final: ['1080p', '4k'],   // 1080p·4K는 늘려 만든(업스케일) 화질
  min: 3, max: 15, pairMax: 10,   // 길이(초): 첫→끝 잇기는 10초까지
  addMin: 3, addMax: 10, total: 30, editMax: 15,   // 이어 만들기는 한 번에 3~10초, 모두 30초까지. 고칠 수 있는 영상은 15초까지
  refMax: 6, refPer: 3,   // 참고 그림은 모두 6장, 인물 한 명에 3장까지 (인물은 둘까지)
  // (?) generation_config.video_config.task
  task: { image: 'image_to_video', pair: 'image_to_video', ref: 'reference_to_video', text: 'text_to_video', edit: 'edit', up: 'edit', extend: 'extend' },
};
// 방식마다 고를 수 있는 길이로 맞춰요 (정수 초)
export function omniSec(mode, sec) {
  const hi = mode === 'pair' ? OMNI.pairMax : mode === 'extend' ? OMNI.addMax : OMNI.max;
  return Math.min(hi, Math.max(OMNI.min, Math.round(+sec || 8)));
}
const SOUND_TEXT = {
  sfx: d => `Audio: natural sound effects that match the action${d ? ` (${d})` : ''}. No background music.`,
  music: d => `Audio: background music${d ? `: ${d}` : ' that fits the mood'}.`,
  both: d => `Audio: sound effects that match the action and background music${d ? ` (${d})` : ''}.`,
  none: () => 'Audio: completely silent. No speech, no music, no sound effects.',
};
// 앱이 영어로 써서 보내는 글. o = { mode, prompt, refs: [{ g: 'A'|'B'|'M', label }], names: { A, B }, lines: [{ who, text, tone }], sound, soundText, add(이어 붙일 초) }
export function omniPrompt(o = {}) {
  const out = [], P = String(o.prompt || '').trim();
  if (o.mode === 'image') out.push('Animate this image into a short video. Keep the art style, characters, colors and composition of the image exactly; start from this image as the first frame.');
  else if (o.mode === 'pair') out.push('Make a short video that starts exactly on the first image and ends exactly on the second image. Keep the art style, characters and colors of both images, and move smoothly and naturally from the first frame to the last frame.');
  else if (o.mode === 'ref') out.push('Make a new short video using the reference images below. Do not use any reference image as a frame; use them only to know how the characters and the setting look.');
  else if (o.mode === 'text') out.push('Make a short video of this scene.');
  else if (o.mode === 'edit') out.push('Edit the previous video. Keep the characters, art style, framing, timing and everything that is not mentioned exactly the same. Change:');
  else if (o.mode === 'extend') out.push(`Extend the previous video by ${o.add || 5} seconds. Continue seamlessly from its last frame with the same characters, art style, camera and sound.`);
  else if (o.mode === 'up') out.push('Re-render the previous video exactly as it is: the same motion, timing, framing, characters and sound, only at a higher resolution with finer detail. Do not change anything else.');
  if (o.mode === 'ref') out.push(...refSentences(o.refs || [], o.names || {}));
  if (P) out.push(P);
  const L = (o.lines || []).filter(l => String(l.text || '').trim());
  if (L.length && o.sound !== 'none') out.push('Spoken dialogue (say these exact words in the language they are written in, one speaker at a time, with accurate lip sync):\n' + L.map(l => `- ${String(l.who || '').trim() || 'A character'}${l.tone ? ` (${l.tone})` : ''}: "${String(l.text).trim().replace(/"/g, "'")}"`).join('\n'));
  const S = SOUND_TEXT[o.sound], d = String(o.soundText || '').trim();
  if (S) out.push(S(d)); else if (d) out.push(`Audio: ${d}.`);
  return out.join('\n');
}
// 참고 그림의 역할을 말로 적어요 (구글은 <IMAGE_REF_0> 같은 표시 대신 말로 적으라고 해요). 그림은 이 차례대로 보내요
export function refSentences(refs, names = {}) {
  const n = i => `image ${i + 1}`, list = ix => ix.length === 1 ? n(ix[0]) : ix.slice(0, -1).map(n).join(', ') + ' and ' + n(ix.at(-1));
  const out = [], at = g => refs.map((r, i) => (r.g === g ? i : -1)).filter(i => i >= 0);
  for (const g of ['A', 'B']) {
    const ix = at(g); if (!ix.length) continue;
    const nm = String(names[g] || '').trim(), who = `Character ${g}${nm ? ` (${nm})` : ''}`;
    out.push(`${list(ix).replace(/^i/, 'I')} ${ix.length > 1 ? 'show the same person' : 'shows'}: ${who}. Keep ${who}'s face, hair, outfit, body proportions and art style consistent with ${ix.length > 1 ? 'these images' : 'this image'}.`);
  }
  for (const i of at('M')) { const l = String(refs[i].label || '').trim(); out.push(`${n(i).replace(/^i/, 'I')} is a reference for the mood, setting, lighting and props${l ? ` (${l})` : ''}.`); }
  return out;
}
// 보낼 요청 모양들 (앞의 것을 서버가 모르면 뒤의 것으로). o = { model, mode, images: [{ data(base64), mime }], text, ratio, res, sec, prev(이어서 고칠 대화 번호) }
export function omniBodies(o) {
  const input = [...(o.images || []).map(i => ({ type: 'image', data: i.data, mime_type: i.mime || 'image/jpeg' })), { type: 'text', text: o.text }];
  const base = { model: o.model, input, response_format: { type: 'video', aspect_ratio: o.ratio, resolution: o.res, duration: `${o.sec}s` } };
  if (o.prev) base.previous_interaction_id = o.prev;   // (?) 앞서 만든 영상을 이어서 고치기·이어 만들기·고화질로
  return [{ ...base, generation_config: { video_config: { task: OMNI.task[o.mode] || 'image_to_video' } } }, base];
}
// 이어서 고치는 요청이 왜 안 됐는지: gone = 구글 서버에서 그 대화가 사라짐, nofollow = 이어서 고치는 칸을 받지 않음
export function followFail(e) {
  const d = String((e && e.detail) || (e && e.message) || '');
  if (/unknown (name|field)[^.]*previous_interaction|previous_interaction[^.]*(not supported|unsupported|unknown field)/i.test(d)) return 'nofollow';
  if ((e && e.code === 'model' && !/model/i.test(d)) || /interaction[^.]*(not found|expired|unknown|does not exist|no longer)|(not found|expired|unknown)[^.]*interaction/i.test(d)) return 'gone';
  return '';
}
export async function omni(o, opt) {
  try {
    const r = await interact('video', 'video', omniBodies(o), { pollMs: 5000, ...opt });
    return { blob: new Blob([r.u8], { type: r.mime || 'video/mp4' }), note: r.note, id: r.id, usage: r.usage };
  } catch (e) {
    const f = o.prev ? followFail(e) : '';
    if (f === 'gone') throw new ApiError('gone', '이 영상을 만든 기록이 구글 서버에서 사라져서 이어서 고칠 수 없어요 (기록은 얼마 뒤 지워져요). 같은 설정으로 새로 만들 수는 있어요.', e.detail || e.message);
    if (f === 'nofollow') throw new ApiError('nofollow', '이 모델은 만든 영상을 이어서 고치는 요청을 받지 않았어요. 같은 설정으로 새로 만들 수는 있어요.', e.detail || e.message);
    throw e;
  }
}
