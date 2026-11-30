// NovelAI로 가는 요청이 지나는 통로: 연결 확인, 글로 그림 만들기, 그림 바탕으로 다시 그리기, 고른 곳만 다시 그리기(인페인트).
// NovelAI 서버는 브라우저에서 바로 부르는 것을 허용해서(CORS *), 설치판과 HTML판 모두에서 돼요.
// 요청 모양은 공개된 구현들(DNT-LAB/NAIA_novel_ai_entrypoint, sunho/SDStudio — MIT)과 NAIS3·NAIA2.0의 설명을 참고해 새로 썼어요.
import { settings } from '../core/settings.js';
import { unzipFirst, unzipAll, stealthBit, stealthBytes, stealthCols, stealthSig } from '../core/files.js';
import { ApiError, logUse } from './gemini.js';

const HOST = 'https://image.novelai.net';
const TIERS = ['구독 없음', 'Tablet', 'Scroll', 'Opus'];

export const NAI_MODELS = [
  ['nai-diffusion-4-5-full', 'V4.5 Full'],
  ['nai-diffusion-4-5-curated', 'V4.5 Curated'],
  ['nai-diffusion-5-full', 'V5 Full'],
  ['nai-diffusion-5-curated', 'V5 Curated'],
  ['nai-diffusion-4-full', 'V4 Full'],
];
export const NAI_SAMPLERS = [['k_euler_ancestral', 'Euler Ancestral'], ['k_euler', 'Euler'], ['k_dpmpp_2m', 'DPM++ 2M'], ['k_dpmpp_2s_ancestral', 'DPM++ 2S Ancestral'], ['k_dpmpp_sde', 'DPM++ SDE'], ['k_dpmpp_2m_sde', 'DPM++ 2M SDE']];
export const NAI_SIZES = [[832, 1216, '세로'], [1216, 832, '가로'], [1024, 1024, '정사각형'], [1024, 1536, '세로 크게'], [1536, 1024, '가로 크게'], [512, 768, '세로 작게'], [768, 512, '가로 작게']];
const QUALITY = ', very aesthetic, masterpiece, no text';
const UC_HEAVY = 'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page';
const UC = { heavy: UC_HEAVY, light: 'lowres, artistic error, scan artifacts, worst quality, bad quality, jpeg artifacts, multiple views, very displeasing, too many watermarks, negative space, blank page', human: UC_HEAVY + ', @_@, mismatched pupils, glowing eyes, bad anatomy', none: '' };
export const NAI_UC = [['heavy', '강하게'], ['light', '가볍게'], ['human', '사람 중심'], ['none', '없음']];
const UC_INDEX = { heavy: 0, light: 1, human: 3, none: 4 }, UC_HINT = { heavy: 2, light: 3, human: 4, none: 0 };

// NovelAI는 64의 배수 크기만 받아요. 넓이는 maxArea(기본 1024×1024)를 넘지 않게 맞춰요.
export function fitSize(w, h, maxArea = 1024 * 1024) {
  const k = Math.min(1, Math.sqrt(maxArea / (w * h)));
  let W = Math.max(64, Math.round(w * k / 64) * 64), H = Math.max(64, Math.round(h * k / 64) * 64);
  while (W * H > maxArea) { if (W >= H) W -= 64; else H -= 64; }
  return { w: W, h: H };
}
export const randomSeed = () => Math.floor(Math.random() * 4294967295);

// 요청 모양을 만드는 곳 (시험에서 이 함수만 따로 확인해요)
//   o = { model, prompt, negative, width, height, steps, scale, sampler, seed, quality, uc, cfgRescale, variety, chars, charPos, charUc, n }
//   src = { image(base64), mask(base64), strength, noise } — image만 있으면 다시 그리기, mask도 있으면 고른 곳만
export const NAI_SPOTS = { lt: ['왼쪽 위', 0.1, 0.1], t: ['위', 0.5, 0.1], rt: ['오른쪽 위', 0.9, 0.1], l: ['왼쪽', 0.1, 0.5], c: ['가운데', 0.5, 0.5], r: ['오른쪽', 0.9, 0.5], lb: ['왼쪽 아래', 0.1, 0.9], b: ['아래', 0.5, 0.9], rb: ['오른쪽 아래', 0.9, 0.9] };
export function buildNai(o, src = null) {
  const v5 = o.model.startsWith('nai-diffusion-5-'), infill = !!(src && src.mask);
  const prompt = o.prompt.trim() + (o.quality ? QUALITY : '');
  let neg = [UC[o.uc] ?? '', (o.negative || '').trim()].filter(Boolean).join(', ');
  // Full 모델은 프롬프트에 nsfw가 없으면 서버 쪽 웹 화면이 원치 않는 내용 칸 맨 앞에 nsfw를 넣어요
  if (o.uc !== 'none' && /-full$/.test(o.model) && !/\bnsfw\b/i.test(prompt)) neg = 'nsfw, ' + neg;
  const seed = o.seed > 0 ? o.seed : randomSeed();
  const p = {
    params_version: v5 ? 4 : 3, width: o.width, height: o.height, scale: o.scale, sampler: o.sampler, steps: o.steps, n_samples: src ? 1 : Math.max(1, Math.min(4, o.n | 0 || 1)),
    ucPreset: UC_INDEX[o.uc] ?? 4, qualityToggle: !!o.quality, autoSmea: false, dynamic_thresholding: false, controlnet_strength: 1, legacy: false,
    add_original_image: true, cfg_rescale: o.cfgRescale || 0, noise_schedule: v5 ? 'karras' : 'karras', legacy_v3_extend: false,
    skip_cfg_above_sigma: o.variety ? (o.model.includes('4-5') ? 58 : 19) * Math.sqrt(o.width * o.height / (832 * 1216)) : null,
    use_coords: false, normalize_reference_strength_multiple: true, legacy_uc: false, seed, extra_noise_seed: seed,
    v4_prompt: { caption: { base_caption: prompt, char_captions: [] }, use_coords: false, use_order: true },
    v4_negative_prompt: { caption: { base_caption: neg, char_captions: [] }, legacy_uc: false },
    characterPrompts: [], negative_prompt: neg, deliberate_euler_ancestral_bug: false, prefer_brownian: true, image_format: 'png',
  };
  if (v5) { p.tag_hint_qt = o.quality ? 1 : 0; p.tag_hint_uc_preset = UC_HINT[o.uc] ?? 0; }
  if (infill) Object.assign(p, { image: src.image, mask: src.mask, noise: 0, request_type: 'NativeInfillingRequest', inpaintImg2ImgStrength: src.strength ?? 1 });
  else if (src) Object.assign(p, { image: src.image, strength: src.strength ?? 0.5, noise: src.noise ?? 0, color_correct: true });
  // 인물별 설명: 한 줄에 한 명 (여섯 명까지). 자리는 정하지 않고 가운데로 보내요
  // 자리를 하나라도 정하면(charPos) 모두 그 자리로 보내요. 안 정한 인물은 가운데
  // 인물별 빼고 싶은 것(charUc)도 한 줄에 한 명, 같은 차례예요
  const pos = o.charPos || [], ucs = String(o.charUc || '').split('\n'), coords = String(o.chars || '').split('\n').map((t, i) => [t.trim(), pos[i], (ucs[i] || '').trim()]).filter(x => x[0]).slice(0, 6);
  const chars = coords.map(([t, k, u]) => ({ prompt: t, uc: u, center: NAI_SPOTS[k] ? { x: NAI_SPOTS[k][1], y: NAI_SPOTS[k][2] } : { x: 0.5, y: 0.5 } }));
  if (chars.length) {
    if (coords.some(x => NAI_SPOTS[x[1]])) { p.use_coords = true; p.v4_prompt.use_coords = true; }
    p.characterPrompts = chars;
    p.v4_prompt.caption.char_captions = chars.map(c => ({ char_caption: c.prompt, centers: [c.center] }));
    p.v4_negative_prompt.caption.char_captions = chars.map(c => ({ char_caption: c.uc, centers: [c.center] }));
  }
  // 분위기 참고(바이브): 미리 바꿔 둔 참고 그림과 세기. V5는 받지 않아요
  if (o.vibes && o.vibes.length && !v5) { p.reference_image_multiple = o.vibes.map(v => v.data); p.reference_strength_multiple = o.vibes.map(v => v.strength); }
  return { action: infill ? 'infill' : src ? 'img2img' : 'generate', input: prompt, model: infill && !o.model.includes('inpainting') ? o.model + '-inpainting' : o.model, parameters: p };
}

export async function naiFetch(path, init = {}) {
  const token = settings.get('naiToken').trim();
  if (!token) throw new ApiError('key', 'NovelAI 토큰이 없어요. 설정 > AI와 API에 넣어 주세요.');
  let res;
  try { res = await fetch(HOST + path, { ...init, headers: { Authorization: 'Bearer ' + token, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } }); }
  catch (e) { if (e && e.name === 'AbortError') throw new ApiError('stop', '멈췄어요.'); throw new ApiError('net', 'NovelAI에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'); }
  if (res.ok) return res;
  let msg = ''; try { msg = String((await res.json()).message || ''); } catch (_) { /* 본문이 없을 수 있음 */ }
  if (res.status === 401) throw new ApiError('key', 'NovelAI 토큰이 맞지 않아요. 계정 설정에서 토큰을 다시 받아 주세요.');
  if (res.status === 402) throw new ApiError('quota', 'Anlas가 모자라거나 구독이 끝났어요.');
  if (res.status === 429) throw new ApiError('quota', '다른 그림을 만드는 중이거나 요청이 너무 많아요. 잠시 뒤에 다시 해 주세요.');
  if (res.status === 400) throw new ApiError('bad', 'NovelAI가 요청을 받아들이지 않았어요. ' + (msg || '설정 값을 확인해 주세요.'), msg);
  throw new ApiError('http', `NovelAI 요청이 실패했어요 (${res.status}). ${msg}`, msg);
}

// 마지막으로 확인한 구독·남은 Anlas, 방금 요청에 쓴 Anlas. ping은 값이 바뀌면 부르는 곳 (패널이 다시 그려요)
export const naiNow = { tier: '', opus: null, anlas: null, spent: null, at: 0, ping: null };
export async function naiAccount() {
  const j = await (await naiFetch('/user/subscription')).json();
  const steps = j.trainingStepsLeft || {}, a = { tier: TIERS[j.tier || 0] || TIERS[0], anlas: (steps.fixedTrainingStepsLeft || 0) + (steps.purchasedTrainingSteps || 0), opus: (j.tier || 0) >= 3 };
  Object.assign(naiNow, { tier: a.tier, opus: a.opus, anlas: a.anlas, at: Date.now() });
  return a;
}
// 드는 Anlas 어림 (NovelAI 웹과 같은 셈): 화소 수와 스텝으로 한 장 값을 내고, 다시 그리기는 바꾸는 정도만큼만.
// Opus 구독은 1024×1024 이하·28스텝 이하면 한 장이 무료예요 (여러 장이면 나머지는 내요). 실제로 드는 양은 NovelAI가 정해요
export function naiCost(w, h, steps, n = 1, strength = 1, opus = false) {
  const px = w * h, one = Math.max(2, Math.ceil(Math.ceil(2.951823174884865e-6 * px + 5.753298233447344e-7 * px * steps) * strength));
  return one * Math.max(0, n - (opus && px <= 1048576 && steps <= 28 ? 1 : 0));
}
const within = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
// Anlas가 드는 요청: 앞뒤로 남은 Anlas를 확인해서 쓴 만큼 사용 기록에 남겨요 (뒤쪽 확인은 결과를 돌려준 다음에 해요)
async function spend(kind, model, extra, req) {
  const before = await within(naiAccount().then(a => a.anlas, () => null), 1500);
  const r = await req();
  (async () => {
    const a = before == null ? null : await within(naiAccount().catch(() => null), 6000), used = a && before != null ? Math.max(0, before - a.anlas) : null;
    naiNow.spent = used; logUse(kind, model, null, { ...extra, ...(used != null ? { anlas: used } : {}) }); if (naiNow.ping) naiNow.ping();
  })();
  return r;
}

// 그림을 만들어 PNG Blob으로 돌려줘요. 여러 장(o.n)이면 blobs·seeds에 모두 (씨앗은 그림마다 든 정보에서 읽어요)
export async function naiGenerate(o, src, signal) {
  const body = buildNai(o, src), P = body.parameters, n = P.n_samples;
  return spend('nai ' + body.action, body.model, { size: P.width + ' × ' + P.height, steps: P.steps, ...(n > 1 ? { n } : {}) }, async () => {
    const res = await naiFetch('/ai/generate-image', { method: 'POST', body: JSON.stringify(body), signal });
    const files = (await unzipAll(await res.arrayBuffer())).filter(f => f.data[0] === 0x89 && f.data[1] === 0x50).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!files.length) throw new ApiError('bad', 'NovelAI가 그림을 돌려주지 않았어요. 잠시 뒤에 다시 해 주세요.');
    const seeds = await Promise.all(files.map(async (f, i) => { try { const c = JSON.parse((await pngTexts(f.data)).Comment); if (+c.seed > 0) return +c.seed; } catch (_) { /* 정보가 없으면 보낸 씨앗부터 차례로 */ } return P.seed + i; }));
    const blobs = files.map(f => new Blob([f.data], { type: 'image/png' }));
    return { blob: blobs[0], blobs, seed: seeds[0], seeds };
  });
}

// 디렉터 도구: 그림 한 장을 받아 선화·스케치·색 입히기·표정 바꾸기·군더더기 지우기를 해 줘요
export const NAI_TOOLS = [['lineart', '선화로 바꾸기'], ['sketch', '스케치로 바꾸기'], ['colorize', '색 입히기'], ['emotion', '표정 바꾸기'], ['declutter', '글자와 효과 지우기']];
export const NAI_EMOTIONS = [['neutral', '무표정'], ['happy', '기쁨'], ['sad', '슬픔'], ['angry', '화남'], ['scared', '겁먹음'], ['surprised', '놀람'], ['tired', '지침'], ['excited', '신남'], ['nervous', '긴장'], ['thinking', '생각 중'], ['confused', '어리둥절'], ['shy', '수줍음'], ['disgusted', '싫음'], ['smug', '우쭐'], ['bored', '지루함'], ['laughing', '웃음'], ['irritated', '짜증'], ['aroused', '달아오름'], ['embarrassed', '부끄러움'], ['worried', '걱정'], ['love', '사랑'], ['determined', '결심'], ['hurt', '다침'], ['playful', '장난기']];
export function buildAugment(o) {
  const b = { image: o.image, req_type: o.tool, width: o.width, height: o.height };
  if (o.tool === 'colorize' || o.tool === 'emotion') { b.defry = Math.max(0, Math.min(5, o.weaken | 0)); b.prompt = o.tool === 'emotion' ? `${o.emotion || 'neutral'};;${o.prompt || ''}` : (o.prompt || ''); }
  return b;
}
export async function naiAugment(o, signal) {
  return spend('nai ' + o.tool, 'director', { size: o.width + ' × ' + o.height }, async () => {
    const res = await naiFetch('/ai/augment-image', { method: 'POST', body: JSON.stringify(buildAugment(o)), signal });
    return new Blob([await unzipFirst(await res.arrayBuffer())], { type: 'image/png' });
  });
}

// 화질 2배로 키우기. 그림 한 장(3,145,728픽셀 이하)을 보내면 가로세로 2배인 PNG가 와요
export const NAI_UP_MAX = 3145728;
export const upscaleCost = (w, h) => { const p = w * h; return p > NAI_UP_MAX ? 0 : p <= 1048576 ? 1 : p <= 1747627 ? 2 : p <= 2446678 ? 3 : 4; };
export async function naiUpscale(image, w, h, signal) {
  return spend('nai upscale', 'upscale', { size: w + ' × ' + h }, async () => {
    const res = await naiFetch('/ai/upscale', { method: 'POST', body: JSON.stringify({ image, model: 'nai-diffusion-5-curated', declared_blur_sigma: 0 }), signal });
    const png = await unzipFirst(await res.arrayBuffer());
    if (![137, 80, 78, 71].every((v, i) => png[i] === v)) throw new ApiError('bad', 'NovelAI가 그림이 아닌 것을 돌려줬어요. 잠시 뒤에 다시 해 주세요.');
    return new Blob([png], { type: 'image/png' });
  });
}

// 분위기 참고 그림을 NovelAI가 쓰는 꼴로 바꿔요 (한 번 바꾸면 같은 그림·모델·정보량은 다시 안 바꿔요. Anlas가 들어요)
const vibeCache = new Map();
export async function naiVibe(key, image, model, info, signal) {
  const k = [key, model, info].join('|'); if (vibeCache.has(k)) return vibeCache.get(k);
  return spend('nai vibe', model, {}, async () => {
    const res = await naiFetch('/ai/encode-vibe', { method: 'POST', body: JSON.stringify({ image, model: model.replace(/-inpainting$/, ''), information_extracted: info }), signal });
    const u = new Uint8Array(await res.arrayBuffer()); let t = ''; for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    const data = btoa(t); vibeCache.set(k, data); return data;
  });
}

// ---- 그림에 든 NAI 정보 읽기 ----
// NAI가 만든 PNG에는 그림을 만든 설정이 글자 칸(tEXt의 Comment JSON, Description, Source …)에 들어 있고, 같은 것이 투명도 끝 비트에도 숨어 있어요(stealth).
// 글자 칸이 지워진 그림(다른 프로그램을 거친 것)도 투명도에 남아 있으면 읽어요.
const utf8 = new TextDecoder();
const inflate = async (u, fmt) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream(fmt))).arrayBuffer());
// PNG의 글자 칸들 → { 이름: 글 } (NAI는 tEXt에도 UTF-8로 적어요)
export async function pngTexts(u) {
  const out = {}; if (!(u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47)) return out;
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  for (let p = 8; p + 12 <= u.length;) {
    const len = dv.getUint32(p), t = String.fromCharCode(u[p + 4], u[p + 5], u[p + 6], u[p + 7]); if (t === 'IEND') break;
    const d = u.subarray(p + 8, p + 8 + len), z = /^[tzi][TE]Xt$/.test(t) ? d.indexOf(0) : -1;
    try {
      if (z > 0) {
        const k = utf8.decode(d.subarray(0, z));
        if (t === 'tEXt') out[k] = utf8.decode(d.subarray(z + 1));
        else if (t === 'zTXt') out[k] = utf8.decode(await inflate(d.subarray(z + 2), 'deflate'));
        else { const z2 = d.indexOf(0, z + 3), z3 = d.indexOf(0, z2 + 1), body = d.subarray(z3 + 1); out[k] = utf8.decode(d[z + 1] ? await inflate(body, 'deflate') : body); }   // iTXt
      }
    } catch (_) { /* 깨진 칸은 건너뛰어요 */ }
    p += 12 + len;
  }
  return out;
}
// 투명도(또는 빨강·초록·파랑) 끝 비트에 숨긴 정보: 왼쪽 세로줄부터 위에서 아래로 읽어요. 'stealth_pngcomp'면 gzip으로 묶여 있어요
// 끝 비트를 읽는 법은 files.js와 같이 써요 (보관함에 넣을 때 'NAI 정보 있음'을 알아보는 것과 똑같이 읽게)
async function stealthTexts(blob) {
  let bmp; try { bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } catch (_) { return null; }
  try {
    const W = bmp.width, H = bmp.height; let w = 0, d = null;
    const grab = cols => { cols = Math.min(W, cols); if (cols <= w) return; const c = document.createElement('canvas'); c.width = cols; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); d = g.getImageData(0, 0, cols, H).data; w = cols; };
    const room = rgb => W * H * (rgb ? 3 : 1);
    grab(stealthCols(H, 152, 0)); const s = stealthSig(d, w, H, W); if (!s) return null;
    const rgb = s.rgb; let len = 0; for (let b = 0; b < 32; b++) len = len * 2 + stealthBit(d, w, H, rgb, 120 + b);
    if (!len || 152 + len > room(rgb)) return null;
    grab(stealthCols(H, 152 + len, rgb)); let u = stealthBytes(d, w, H, rgb, 152, len >> 3);
    if (s.sig.endsWith('comp')) u = await inflate(u, 'gzip');
    return JSON.parse(utf8.decode(u));
  } catch (_) { return null; } finally { bmp.close(); }
}
const modelOfSource = s => { s = String(s || ''); const k = /curated/i.test(s) ? 'curated' : 'full'; return /V5\b/i.test(s) ? 'nai-diffusion-5-' + k : /V4\.5/i.test(s) ? 'nai-diffusion-4-5-' + k : /V4\b/i.test(s) ? 'nai-diffusion-4-full' : ''; };
const numOf = v => (v == null || v === '' || isNaN(+v) ? null : +v);
// 글자 칸들 → 정리한 정보 (NAI 그림이 아니면 null)
function infoOf(t, from) {
  if (!t) return null;
  let c = t.Comment; if (typeof c === 'string') { try { c = JSON.parse(c); } catch (_) { c = null; } }
  if (!c || typeof c !== 'object') { if (!t.Description || !/novelai/i.test(String(t.Software || '') + String(t.Source || ''))) return null; c = {}; }
  const cap = (c.v4_prompt || {}).caption || {}, neg = (c.v4_negative_prompt || {}).caption || {}, nc = neg.char_captions || [];
  let chars = (cap.char_captions || []).map((x, i) => ({ prompt: String(x.char_caption || ''), uc: String((nc[i] || {}).char_caption || ''), center: (x.centers || [])[0] || null }));
  if (!chars.length && Array.isArray(c.characterPrompts)) chars = c.characterPrompts.map(x => ({ prompt: String(x.prompt || ''), uc: String(x.uc || ''), center: x.center || null }));
  return { from, prompt: String(c.prompt ?? cap.base_caption ?? t.Description ?? ''), negative: String(c.uc ?? c.negative_prompt ?? neg.base_caption ?? ''), chars, coords: !!(c.v4_prompt && c.v4_prompt.use_coords),
    seed: numOf(c.seed), steps: numOf(c.steps), scale: numOf(c.scale), sampler: String(c.sampler || ''), cfgRescale: numOf(c.cfg_rescale), width: numOf(c.width), height: numOf(c.height), variety: c.skip_cfg_above_sigma != null,
    strength: numOf(c.strength), noise: numOf(c.noise), request: String(c.request_type || ''), source: String(t.Source || ''), software: String(t.Software || ''), time: numOf(t['Generation time'] ?? t.Generation_time), model: modelOfSource(t.Source), raw: c };
}
// 그림 파일 → NAI 정보 (없으면 null). key를 주면 같은 그림은 한 번만 읽어요 (보관함 그림 id와 파일 크기: 정보를 지우면 크기가 바뀌어요)
const metaCache = new Map();
export function naiMeta(blob, key) {
  if (key && metaCache.has(key)) return metaCache.get(key);
  const p = (async () => {
    if (!blob) return null;
    const u = new Uint8Array(await blob.arrayBuffer());
    // JPG와 투명도 없는 손실 WebP는 끝 비트가 남지 않아서 그림을 풀어 보지 않아요 (보관함 전체를 찾을 때 빨리)
    const lossy = (u[0] === 0xff && u[1] === 0xd8) || String.fromCharCode(...u.subarray(8, 16)) === 'WEBPVP8 ';
    return infoOf(await pngTexts(u), 'text') || (lossy ? null : infoOf(await stealthTexts(blob), 'stealth'));
  })().catch(() => null);
  if (key) metaCache.set(key, p);
  return p;
}
// 보관함 찾기용 짧은 프롬프트: 기본 프롬프트와 인물별 설명의 태그만 (세기 표시 '0.7::', '::', 괄호와 끝에 붙는 품질 태그, 겹친 태그는 빼요).
// NAI 프롬프트는 앞쪽이 그림체 태그(artist:…)로 길어서, 앞 300글자만 두면 'smile' 같은 내용 태그를 못 찾아요. 그래서 태그를 다 두되 1500글자에서 끊어요
const QUALITY_TAGS = new Set(QUALITY.split(',').map(t => t.trim()).filter(Boolean));
export function shortPrompt(I) {
  if (!I) return '';
  const seen = new Set(), out = [];
  for (const part of [I.prompt, ...(I.chars || []).map(c => c.prompt)]) for (let t of String(part || '').split(',')) {
    t = t.replace(/-?\d+(\.\d+)?::/g, '').replace(/::/g, '').replace(/[{}[\]]/g, '').replace(/\s+/g, ' ').trim();
    const k = t.toLowerCase(); if (!t || seen.has(k) || QUALITY_TAGS.has(k)) continue; seen.add(k); out.push(t);
  }
  const s = out.join(', '); return s.length > 1500 ? s.slice(0, 1500).replace(/,[^,]*$/, '') : s;
}
// 그림 파일 → 찾기용 짧은 프롬프트 ('' = NAI 정보가 아니에요). 읽어 둔 것을 남기지 않아요 (보관함 수천 장을 차례로 읽어도 메모리가 늘지 않게)
export const naiPrompt = async blob => shortPrompt(await naiMeta(blob));
const nearSpot = c => Object.entries(NAI_SPOTS).reduce((a, [k, v]) => { const d = (v[1] - c.x) ** 2 + (v[2] - c.y) ** 2; return !a || d < a[1] ? [k, d] : a; }, null)[0];
// 정보 → NovelAI 패널 칸들 { set, notes }. 품질 태그와 기본 제외 목록은 앞뒤에 붙은 글을 알아봐서 체크로 바꿔요 (보내는 글은 원래와 같게)
export function naiFields(I, cur = {}) {
  const set = {}, notes = [], one = s => String(s || '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
  set.model = NAI_MODELS.some(m => m[0] === I.model) ? I.model : cur.model;
  if (!I.model) notes.push('모델은 그림에 적혀 있지 않아서 그대로 뒀어요');
  let p = I.prompt.trim(); set.quality = p.endsWith(QUALITY); if (set.quality) p = p.slice(0, -QUALITY.length).trimEnd();
  set.prompt = p;
  const neg = I.negative.trim(), had = neg.startsWith('nsfw, '), will = /-full$/.test(set.model || '') && !/\bnsfw\b/i.test(p + (set.quality ? QUALITY : ''));
  set.uc = 'none'; set.negative = neg;
  if (had === will) for (const k of ['human', 'heavy', 'light']) { const body = had ? neg.slice(6) : neg; if (body === UC[k] || body.startsWith(UC[k] + ', ')) { set.uc = k; set.negative = body.slice(UC[k].length).replace(/^,\s*/, ''); break; } }
  const ch = I.chars.filter(x => one(x.prompt)).slice(0, 6);
  set.chars = ch.map(x => one(x.prompt)).join('\n'); set.charUc = ch.some(x => one(x.uc)) ? ch.map(x => one(x.uc)).join('\n') : '';
  set.charPos = ch.map(x => (I.coords && x.center ? nearSpot(x.center) : ''));
  if (I.chars.filter(x => one(x.prompt)).length > 6) notes.push('인물은 여섯 명까지만 넣었어요');
  if (I.width && I.height) { const i = NAI_SIZES.findIndex(s => s[0] === I.width && s[1] === I.height); if (i >= 0) { set.size = i; set.custom = null; } else { set.size = 'c'; set.custom = [I.width, I.height]; } }
  if (I.steps) set.steps = I.steps; if (I.scale != null) set.scale = I.scale; if (I.cfgRescale != null) set.cfgRescale = I.cfgRescale; set.variety = !!I.variety;
  if (NAI_SAMPLERS.some(x => x[0] === I.sampler)) set.sampler = I.sampler; else if (I.sampler) notes.push(`샘플러(${I.sampler})는 고를 수 없는 것이라 그대로 뒀어요`);
  if (/img2img/i.test(I.request) && I.strength != null) { set.strength = I.strength; set.noise = I.noise || 0; }
  return { set, notes };
}
