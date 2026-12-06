// 그림에 든 NAI 정보(프롬프트·씨앗·설정) 읽기: 이 컴퓨터 안에서만 읽어요. 보관함 찾기, 그림 정보 창, 'NAI 정보 있음' 표시가 써요
import { stealthBit, stealthBytes, stealthCols, stealthSig } from './files.js';

// 그림 정보 창에서 이름으로 보여 줄 샘플러·인물 자리
export const NAI_SAMPLERS = [['k_euler_ancestral', 'Euler Ancestral'], ['k_euler', 'Euler'], ['k_dpmpp_2m', 'DPM++ 2M'], ['k_dpmpp_2s_ancestral', 'DPM++ 2S Ancestral'], ['k_dpmpp_sde', 'DPM++ SDE'], ['k_dpmpp_2m_sde', 'DPM++ 2M SDE']];
export const NAI_SPOTS = { lt: ['왼쪽 위', 0.1, 0.1], t: ['위', 0.5, 0.1], rt: ['오른쪽 위', 0.9, 0.1], l: ['왼쪽', 0.1, 0.5], c: ['가운데', 0.5, 0.5], r: ['오른쪽', 0.9, 0.5], lb: ['왼쪽 아래', 0.1, 0.9], b: ['아래', 0.5, 0.9], rb: ['오른쪽 아래', 0.9, 0.9] };
// NAI 웹이 '품질 태그'를 켜면 프롬프트 끝에 붙이는 글 (찾기용 짧은 프롬프트에서 빼요)
const QUALITY = ', very aesthetic, masterpiece, no text';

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
