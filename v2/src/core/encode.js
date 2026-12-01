// 장면들을 영상·움짤 파일로: MP4, GIF, WebP. 저장 도구는 8.x 것을 그대로 가져와 써요(legacy/enc.gen.js).
import { makeEnc } from '../legacy/enc.gen.js';
import { clearStealth } from './files.js';

const set = { loop: true, dither: true, q: 90 };
let enc = null;
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const load = () => enc || (enc = makeEnc({ newCanvas: mk, gs: { set }, uiSet: { hw: 'no-preference' }, Mp4Muxer: window.Mp4Muxer }));
export const canMp4 = () => typeof VideoEncoder !== 'undefined' && !!window.Mp4Muxer;
// 화질(40~100) → MP4 비트레이트 (8.x와 같은 셈: 초당 장 수가 늘면 덜 늘게)
export const mp4Rate = (W, H, fps, q) => Math.min(150e6, Math.round(W * H * Math.pow(fps, 0.75) * 2.2 * (0.04 + (q / 100) * 0.22)));
// 만들 크기: size = 긴 쪽 (줄일 때만, 0이면 그대로)
export const outSize = (W, H, size) => { const k = Math.min(1, (size || 1e9) / Math.max(W, H)); return [Math.max(2, Math.round(W * k)), Math.max(2, Math.round(H * k))]; };
// 움짤의 초당 장 수: GIF는 50까지(그보다 짧은 간격은 브라우저가 느리게 틀어요), WebP는 60까지
export const animFps = (fmt, fps) => (fmt === 'gif' ? Math.min(50, fps) : Math.min(60, fps));
const fpsOf = (src, fmt, o) => (fmt === 'mp4' ? src.fps : animFps(fmt, o.fps || src.fps));
const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
const pixels = (g, w, h) => new Uint32Array(g.getImageData(0, 0, w, h).data.buffer);
const idle = () => new Promise(r => setTimeout(r, 0));

// 같은 화면이 이어지면 한 장으로 합쳐요 (8.x처럼 안 움직이는 구간은 한 장만 넣고 그만큼 오래 보여요. 그림 몇 장짜리 움짤이 수십 배 가벼워져요)
// 한 장을 그릴 때 다음 장들을 미리 그려 보고, 똑같으면 지금 장의 길이를 늘리고, 다르면 그 장을 다음 차례로 목록에 넣어요.
// (8.x 저장 도구는 목록을 앞에서부터 하나씩 꺼내 그리고, 그린 뒤에 길이를 읽어요. 그래서 그리는 동안 목록을 늘리고 길이를 고칠 수 있어요)
function merged(n, fps, W, H, draw, onProg) {
  const iv = 1000 / fps, at = i => ({ t: i * iv, s: i * iv, dur: iv }), list = [at(0)], c = mk(W, H), cg = c.getContext('2d', { willReadFrequently: true });
  let k = 0, i = 0, cur = null, ahead = null;   // ahead = 미리 그려 둔 다음 장의 화소 (c에 그려져 있어요)
  const render = async (g, _t, w, h) => {
    const f = list[k++];
    if (ahead) { cur = ahead; ahead = null; } else { await draw(cg, f.t / 1000, w, h); cur = pixels(cg, w, h); }
    g.save(); g.globalCompositeOperation = 'copy'; g.drawImage(c, 0, 0); g.restore();
    while (++i < n) {
      await draw(cg, i / fps, w, h); const d = pixels(cg, w, h);
      if (!same(cur, d)) { list.push(at(i)); ahead = d; break; }
      f.dur = (i + 1) * iv - f.s; if (i % 12 === 0) { onProg(i / n); await idle(); }
    }
    onProg(Math.min(i, n) / n);
  };
  return { list, render };
}

// 그려 주는 함수로 만들기: src = { W, H, fps, total(초), render(g, t, w, h) }. fmt = 'mp4' | 'gif' | 'webp'
// o = { loop, size(긴 쪽), quality(MP4·WebP 화질 40~100), fps(움짤 초당 장 수, 없으면 영상과 같게), colors(GIF 색 수), dither(GIF 색 경계 부드럽게),
//       bitrate(MP4, 정하면 화질 대신), audio(AudioBuffer, MP4에만), merge(false면 같은 장도 따로) }
// 돌려주는 파일에 W·H(만든 크기), frames(움짤에 들어간 장 수), noAudio(MP4에 소리를 못 넣었으면)가 붙어요
export async function encodeRender(src, fmt, o, onProg) {
  const E = load(), [W, H] = outSize(src.W, src.H, o.size), fps = fpsOf(src, fmt, o), n = Math.max(1, Math.round(src.total * fps));
  set.loop = o.loop !== false; set.q = o.quality || 90; set.dither = o.dither !== false;
  const prog = (a, b) => onProg && onProg(a / b);
  if (fmt === 'mp4') {
    const out = await E.encodeMp4(W, H, fps, src.total, (g, t, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); return src.render(g, t, w, h); }, prog, o.bitrate || mp4Rate(W, H, fps, set.q), o.audio || null);
    return Object.assign(out, { W: W - (W % 2), H: H - (H % 2), frames: n });
  }
  // 그리기가 끝날 때까지 기다려요 (영상 클립은 그 장면을 찾은 뒤에 그려요). 화질 100 WebP는 손실 없이 저장돼서, 그림 화소의 끝 비트에 숨은 NAI 정보가 남지 않게 장마다 지워요
  const clean = fmt === 'webp' && set.q >= 100, draw = async (g, t, w, h) => { g.clearRect(0, 0, w, h); await src.render(g, t, w, h); if (clean && g.canvas) clearStealth(g.canvas); };
  const P = o.merge === false ? { list: Array.from({ length: n }, (_, i) => ({ t: i * 1000 / fps, s: i * 1000 / fps, dur: 1000 / fps })), render: draw, prog } : { ...merged(n, fps, W, H, draw, p => onProg && onProg(p)), prog: () => {} };
  const out = fmt === 'gif' ? await E.encodeGif(W, H, P.list, P.render, P.prog, o.colors || 256) : await E.encodeWebp(W, H, P.list, P.render, P.prog, set.q);
  return Object.assign(out, { W, H, frames: P.list.length });
}
// 용량 맞추기 (8.x처럼): 만들어 보고 max(바이트)보다 크면 화질 → 색 수 → 크기 순으로 줄여 다시 만들어요 (많아야 5번). MP4는 길이로 비트레이트를 정해요
// onProg(0~1, 몇 번째 다시 만드는지)
export async function encodeFit(src, fmt, o, max, onProg) {
  const O = { ...o }; let blob = null;
  if (fmt === 'mp4' && max) O.bitrate = Math.max(150e3, Math.round(max * 8 * 0.93 / Math.max(0.5, src.total)) - (o.audio ? 165000 : 0));   // 소리 몫은 빼고
  for (let tries = 0; tries < 5; tries++) {
    blob = await encodeRender(src, fmt, O, p => onProg && onProg(p, tries)); blob.tries = tries; blob.quality = O.quality; blob.colors = O.colors;
    if (!max || blob.size <= max || (fmt === 'mp4' && tries > 0)) break;
    const r = max / blob.size;
    if (fmt === 'webp' && (O.quality || 90) > 50) { O.quality = Math.max(45, Math.round((O.quality || 90) * (r > 0.6 ? 0.8 : 0.6))); continue; }
    if (fmt === 'gif' && (O.colors || 256) > 64 && r > 0.55) { O.colors = (O.colors || 256) > 128 ? 128 : 64; continue; }
    if (fmt === 'mp4') { O.bitrate = Math.round(O.bitrate * r * 0.85); continue; }
    O.size = Math.max(32, Math.round(Math.max(blob.W, blob.H) * Math.max(0.35, Math.min(0.95, Math.sqrt(r) * 0.93))));
  }
  return blob;
}
// 예상 용량: 작게 그려 보며 실제로 들어갈 장 수를 세고(같은 장은 합쳐지니까), 그중 세 장만 진짜 크기로 만들어 한 장 크기를 재요
// 돌려주는 것 = { bytes, frames, W, H, fps }. stop()이 참이면 그만둬요, onProg(0~1) = 세는 중 얼마나 했는지
export async function estimate(src, fmt, o, stop = () => false, onProg) {
  const [W, H] = outSize(src.W, src.H, o.size), fps = fpsOf(src, fmt, o), n = Math.max(1, Math.round(src.total * fps));
  if (fmt === 'mp4') return { bytes: ((o.bitrate || mp4Rate(W, H, fps, o.quality || 90)) + (o.audio ? 160000 : 0)) * src.total / 8, frames: n, W, H, fps };
  const k = Math.min(1, 200 / Math.max(W, H)), w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k)), g = mk(w, h).getContext('2d', { willReadFrequently: true }), starts = []; let prev = null;
  for (let i = 0; i < n; i++) {
    if (stop()) return null;
    g.clearRect(0, 0, w, h); await src.render(g, i / fps, w, h); const d = pixels(g, w, h);
    if (!prev || !same(prev, d)) starts.push(i); prev = d; if (i % 24 === 23) { if (onProg) onProg(i / n); await idle(); }
  }
  const iv = 1000 / fps, list = [...new Set([0, starts.length >> 1, starts.length - 1])].map((j, q) => ({ t: starts[j] * iv, s: q * iv, dur: iv }));
  set.loop = o.loop !== false; set.q = o.quality || 90; set.dither = o.dither !== false;
  const E = load(), draw = (gg, t, ww, hh) => { gg.clearRect(0, 0, ww, hh); return src.render(gg, t, ww, hh); };
  const b = fmt === 'gif' ? await E.encodeGif(W, H, list, draw, () => {}, o.colors || 256) : await E.encodeWebp(W, H, list, draw, () => {}, set.q);
  return stop() ? null : { bytes: b.size / list.length * starts.length, frames: starts.length, W, H, fps };
}
// frames = 같은 크기의 캔버스들. o.fps = 장면 빠르기
export function encodeFrames(frames, fmt, o, onProg) {
  const f0 = frames[0], at = t => frames[Math.min(frames.length - 1, Math.max(0, Math.round(t * o.fps)))];
  return encodeRender({ W: f0.width, H: f0.height, fps: o.fps, total: frames.length / o.fps, render: (g, t, w, h) => { g.imageSmoothingQuality = 'high'; g.drawImage(at(t), 0, 0, w, h); } }, fmt, o, onProg);
}
