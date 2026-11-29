// 영상 작업실 (첫 판): 장면을 이어 붙여 영상·움짤로 내보내요.
// 장면 = 보관함 그림 + 보여 줄 시간. 글자·넘김 효과·소리·AI 중간 장면은 다음에 옮겨 와요.
import { logErr } from '../core/errlog.js';
import { makeFx } from '../legacy/fx.gen.js';
import { h, icon, drag, clamp } from '../ui/dom.js';
import { state, commit, emit, uid, ensureBitmap, addMedia, ensureFolder, idb, hold } from '../core/store.js';
import { runJob, aiLoad } from '../core/ai.js';
import { ensurePacks } from '../ui/aitools.js';
import { legacyAi } from '../legacy/shim.js';
import { addCmd, run, cmd, canRun, keysOf as keyOf } from '../core/cmd.js';
import { encodeRender, canMp4 } from '../core/encode.js';
import { download, canvasBlob } from '../core/files.js';
import { importItems } from '../core/library.js';
import { picked } from '../ui/bin.js';
import { dialog, toast, busy, showMenu } from '../ui/overlay.js';

const SIZES = [[1920, 1080, '가로 1080p'], [1280, 720, '가로 720p'], [1080, 1920, '세로 1080p'], [720, 1280, '세로 720p'], [1080, 1080, '정사각형 1080'], [3840, 2160, '가로 4K']];
const FPS = [12, 24, 30, 60];
// pps = 시간 막대에서 1초가 몇 px인지 (확대·축소), rate = 재생 빠르기 (J·L로 거꾸로·빨리, 1이면 보통)
const V = { t: 0, playing: false, sel: new Set(), raf: 0, last: 0, pps: 80, rate: 1 };
let cv = null, wrap = null, UI = null;   // UI = 아래 시간 막대 (작업실이 떠 있을 때만)

export const seqOf = () => { const p = state.project; return (p.sequences || []).find(s => s.id === p.activeSeq) || (p.sequences || [])[0] || null; };
export function ensureSeq(w, h, fps) {
  const p = state.project; let s = seqOf();
  if (!s) { s = { id: uid('q'), name: '영상 1', w: w || 1920, h: h || 1080, fps: fps || 24, bg: '#000000', scenes: [] }; (p.sequences || (p.sequences = [])).push(s); p.activeSeq = s.id; }
  return s;
}
const total = s => s.scenes.reduce((a, x) => a + x.dur, 0);
function sceneAt(s, t) { let a = 0; for (const x of s.scenes) { if (t < a + x.dur) return x; a += x.dur; } return s.scenes[s.scenes.length - 1] || null; }
const startOf = (s, id) => { let a = 0; for (const x of s.scenes) { if (x.id === id) return a; a += x.dur; } return 0; };
let fadeCv = null;
// 움직임 점: 처음 값(base)에서 시작해, 점마다 적힌 시각(t초)에 그 값이 되도록 부드럽게 이어 가요. 점은 몇 개든 둘 수 있어요
export const keysOf = o => (o.keys && o.keys.length ? [...o.keys].sort((a, b) => a.t - b.t) : o.to ? [{ t: o.dur, ...o.to }] : []);
export function valAt(base, keys, t, k) {
  let a = { t: 0, [k]: base }, v = base;
  for (const q of keys) { if (q[k] == null) continue; if (t >= q.t) { a = q; v = q[k]; continue; } const p = clamp((t - a.t) / Math.max(1e-6, q.t - a.t), 0, 1), e = p * p * (3 - 2 * p); return a[k] + (q[k] - a[k]) * e; }
  return v;
}
// 화면 움직임: 장면이 이어지는 동안 그림이 천천히 다가오거나 멀어지거나 옆으로 흘러요 (p = 장면 안에서 0~1)
export const MOVES = [['', '없음'], ['in', '천천히 다가가기'], ['out', '천천히 멀어지기'], ['left', '왼쪽으로 흐르기'], ['right', '오른쪽으로 흐르기'], ['up', '위로 흐르기'], ['down', '아래로 흐르기']];
// 영상 클립: 영상 파일 하나가 장면 하나예요 (한 장씩 풀지 않아요). 파일은 보관 공간에 두고, 그릴 때 그 시각의 화면을 가져와요.
// 장면 = { clip(파일 id), name, from(파일의 몇 초부터), dur, cd(파일 전체 길이), thumb, vol }
const CLIP = new Map();   // 파일 id → { el(video), ok }
let EXPORTING = false, drawN = 0;
function clipOf(id) {
  let o = CLIP.get(id); if (o) return o;
  o = { el: null, ok: false, used: 0, wait: null }; CLIP.set(id, o);
  o.wait = idb.get('blobs', 'clip:' + id).then(b => new Promise(res => {
    if (!b) return res(false);
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; o.el = v;
    v.addEventListener('loadeddata', () => { o.ok = true; res(true); if (!EXPORTING) draw(); }, { once: true });
    v.addEventListener('error', () => res(false), { once: true });
    v.addEventListener('seeked', () => { if (!EXPORTING && !V.playing) draw(); });
    v.src = URL.createObjectURL(b);
  }));
  return o;
}
// 미리 보기: 재생 중이면 영상을 같이 틀고(어긋나면 맞추고), 멈춰 있으면 그 시각의 화면을 찾아 둬요
function clipFrame(x, p) {
  const o = clipOf(x.clip); if (!o.ok) return null;
  const v = o.el, at = clamp((x.from || 0) + p * x.dur, 0, Math.max(0, (v.duration || 1e9) - 0.02)); o.used = drawN;
  if (EXPORTING) return v;
  if (V.playing && V.rate === 1 && p < 1) { if (v.paused) { v.currentTime = at; v.play().catch(() => {}); } else if (Math.abs(v.currentTime - at) > 0.3) v.currentTime = at; }
  else { if (!v.paused) v.pause(); if (!v.seeking && Math.abs(v.currentTime - at) > 0.02) v.currentTime = at; }
  return v;
}
const clipSeek = (v, t) => new Promise(res => { if (Math.abs(v.currentTime - t) < 0.001 && !v.seeking) return res(); let done = false; const ok = () => { if (!done) { done = true; res(); } }; v.addEventListener('seeked', ok, { once: true }); setTimeout(ok, 4000); v.currentTime = t; });
// 내보낼 때: t초에 보이는 클립 장면(겹쳐 바뀌는 중이면 앞 장면도)을 정확히 그 화면에 맞춰 둬요
async function clipPrep(s, t) {
  let a = 0, i = 0; for (; i < s.scenes.length - 1 && t >= a + s.scenes[i].dur; i++) a += s.scenes[i].dur;
  const x = s.scenes[i], prev = s.scenes[i - 1]; if (!x) return;
  const go = async (y, lt) => { const o = clipOf(y.clip); await o.wait; if (!o.ok) return; o.el.pause(); await clipSeek(o.el, clamp((y.from || 0) + lt, 0, Math.max(0, (o.el.duration || 1e9) - 0.02))); };
  if (x.clip) await go(x, clamp(t - a, 0, x.dur));
  if (prev && prev.clip && prev.clip !== x.clip && t - a < Math.min(x.fade || 0, x.dur)) await go(prev, prev.dur);
}
function drawScene(g, x, w, h, p = 0) {
  let b;
  if (x.clip) { const v = clipFrame(x, p); if (!v) return; b = { width: v.videoWidth, height: v.videoHeight, pic: v }; if (!b.width) return; }
  else { b = state.bitmaps.get(x.mediaId); if (!b) { ensureBitmap(x.mediaId); return; } }
  const k = (x.fit === 'cover' ? Math.max : Math.min)(w / b.width, h / b.height), dw = b.width * k, dh = b.height * k;
  const m = x.move, amt = (x.moveAmt ?? 12) / 100, e = p * p * (3 - 2 * p);   // 처음과 끝은 부드럽게
  const z = m === 'in' ? 1 + amt * e : m === 'out' ? 1 + amt * (1 - e) : m ? 1 + amt : 1, sh = amt / 2 * (1 - 2 * e);
  const ox = m === 'left' ? sh * w : m === 'right' ? -sh * w : 0, oy = m === 'up' ? sh * h : m === 'down' ? -sh * h : 0;
  // 점으로 직접 정한 움직임이 있으면 그것을 써요 (zoom = 확대 %, x·y = 화면 크기에 견준 밀기 %)
  const K = keysOf(x), tt = p * x.dur, zz = K.length ? valAt(100, K, tt, 'zoom') / 100 : z, kx = K.length ? valAt(0, K, tt, 'x') / 100 * w : ox, ky = K.length ? valAt(0, K, tt, 'y') / 100 * h : oy;
  g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip(); g.translate(w / 2 + kx, h / 2 + ky); g.scale(zz, zz);
  g.imageSmoothingQuality = 'high'; g.drawImage(b.pic || b, -dw / 2, -dh / 2, dw, dh); g.restore();
}
// 움짤 연출(8.x에서 가져온 것): 움직임 97가지, 장면 넘김 196가지, 입자·화면 효과. 처음 쓸 때 한 번 준비해요
let FXM = null;
export const fxLib = () => FXM || (FXM = makeFx({ newCanvas: (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, clamp, uid: () => uid('f'), gsTotal: () => (seqOf() ? total(seqOf()) : 0), gs: { get set() { return { bg: (seqOf() || {}).bg || '#000000' }; } } }));
const frac = v => v - Math.floor(v), strHash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
let glA = null, glB = null;
function glTrans(g, s, prev, x, k, p, w, h) {
  const F = fxLib(), bad = F.glt().bad, name = x.trans === 'gl:*' ? F.GLT_TOP.filter(n => !bad.has(n))[strHash(x.id) % Math.max(1, F.GLT_TOP.length)] : String(x.trans).slice(3); if (!name || bad.has(name)) return false;
  if (!glA || glA.width !== w || glA.height !== h) { glA = document.createElement('canvas'); glB = document.createElement('canvas'); glA.width = glB.width = w; glA.height = glB.height = h; }
  const ga = glA.getContext('2d'), gb = glB.getContext('2d'); ga.fillStyle = gb.fillStyle = s.bg || '#000'; ga.fillRect(0, 0, w, h); gb.fillRect(0, 0, w, h); drawScene(ga, prev, w, h, 1); drawScene(gb, x, w, h, p);
  let out = null; try { out = F.gltRender(name, glA, glB, k, w, h); } catch (_) { bad.add(name); }
  if (!out) return false; g.drawImage(out, 0, 0, w, h); return true;
}
// 글자 얹기: 글자를 그림으로 만들어 두고 얹는 그림처럼 다뤄요
const textCache = new Map();
function textPic(o) {
  const key = [o.text, o.color, o.sc, o.sw, o.bold].join('|'); let c = textCache.get(key); if (c) return c;
  const fs = 160, lines = String(o.text || ' ').split('\n'), font = `${o.bold === false ? 500 : 800} ${fs}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`, sw = fs * (o.sw ?? 12) / 100;
  c = document.createElement('canvas'); let g = c.getContext('2d'); g.font = font; const tw = Math.max(1, ...lines.map(l => g.measureText(l).width)); c.width = Math.ceil(tw + sw * 2 + 8); c.height = Math.ceil(lines.length * fs * 1.25 + sw * 2 + 8);
  g = c.getContext('2d'); g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  lines.forEach((l, i) => { const y = sw + 4 + fs * 0.62 + i * fs * 1.25; if (sw > 0) { g.strokeStyle = o.sc || '#000000'; g.lineWidth = sw; g.strokeText(l, c.width / 2, y); } g.fillStyle = o.color || '#ffffff'; g.fillText(l, c.width / 2, y); });
  if (textCache.size > 60) textCache.clear(); textCache.set(key, c); return c;
}
// 한 글자씩: 글자마다 따로 그림을 만들어 두고, 글자마다 시간 차를 두어 움직여요
export const PER = [['', '한꺼번에'], ['each', '한 글자씩 (나타날 때 움직임을 글자마다)'], ['type', '타자기 (한 글자씩 찍기)'], ['blur', '흐릿하다 또렷하게'], ['drop', '위에서 툭 떨어지기']];
export const TFX = [['', '없음'], ['wave', '물결'], ['float', '둥실둥실'], ['shiver', '덜덜 떨기'], ['rainbow', '무지개 색'], ['flicker', '깜빡임']];
const glyphCache = new Map(), hash1 = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
function glyphsOf(o, color) {
  const key = [o.text, color, o.sc, o.sw, o.bold].join('|'); let G = glyphCache.get(key); if (G) return G;
  const fs = 160, lines = String(o.text || ' ').split('\n'), font = `${o.bold === false ? 500 : 800} ${fs}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`, sw = fs * (o.sw ?? 12) / 100, pad = sw + 4, m = document.createElement('canvas').getContext('2d'); m.font = font;
  const rows = lines.map(l => { const seg = window.Intl && Intl.Segmenter ? [...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(l)].map(x => x.segment) : Array.from(l); return seg.map(ch => ({ ch, w: m.measureText(ch).width })); });
  const W = Math.ceil(Math.max(1, ...rows.map(r => r.reduce((a, x) => a + x.w, 0))) + pad * 2), H = Math.ceil(lines.length * fs * 1.25 + pad * 2), list = []; let i = 0;
  rows.forEach((r, li) => { let x = (W - r.reduce((a, q) => a + q.w, 0)) / 2; for (const q of r) { if (q.ch.trim()) { const c = document.createElement('canvas'); c.width = Math.ceil(q.w + pad * 2); c.height = Math.ceil(fs * 1.25 + pad * 2); const g = c.getContext('2d'); g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; if (sw > 0) { g.strokeStyle = o.sc || '#000000'; g.lineWidth = sw; g.strokeText(q.ch, c.width / 2, c.height / 2); } g.fillStyle = color; g.fillText(q.ch, c.width / 2, c.height / 2); list.push({ c, x: x + q.w / 2, y: pad + fs * 0.62 + li * fs * 1.25, i: i++ }); } x += q.w; } });
  G = { W, H, list }; if (glyphCache.size > 40) glyphCache.clear(); glyphCache.set(key, G); return G;
}
function drawGlyphs(g, o, lt, dw, w, h) {
  const rainbow = o.tfx === 'rainbow', G = glyphsOf(o, rainbow ? '#ff4040' : (o.color || '#ffffff')), k = dw / G.W, F = fxLib(), gap = o.gap ?? 0.07, base = Math.min(w, h) / 1000, ad = (o.ain && o.ain.d) || 0.6;
  for (const q of G.list) {
    const d = q.i * gap, gw = q.c.width * k, gh = q.c.height * k; let a = 1, blur = 0, dy = 0, dx = 0, rot = 0;
    if (o.per === 'type') { if (lt < d) continue; }
    else if (o.per === 'blur') { const p = clamp((lt - d) / 0.45, 0, 1); if (p <= 0) continue; a = p; blur = (1 - p) * 14 * k * 4; }
    else if (o.per === 'drop') { const p = clamp((lt - d) / 0.4, 0, 1); if (p <= 0) continue; const e = 1 - Math.pow(1 - p, 3); a = Math.min(1, p * 2); dy = -(1 - e) * G.H * k * 0.9; }
    if (o.tfx === 'wave') dy += Math.sin(lt * 5 - q.i * 0.55) * G.H * k * 0.1; else if (o.tfx === 'float') { dy += Math.sin(lt * 2 + q.i * 0.9) * G.H * k * 0.05; rot = Math.sin(lt * 1.6 + q.i) * 0.06; }
    else if (o.tfx === 'shiver') { const f = Math.floor(lt * 24); dx += (hash1(f, q.i) - 0.5) * gw * 0.08; dy += (hash1(q.i, f) - 0.5) * gw * 0.08; } else if (o.tfx === 'flicker') a *= hash1(Math.floor(lt * 12), q.i) > 0.22 ? 1 : 0.3;
    g.save(); g.translate((q.x - G.W / 2) * k + dx, (q.y - G.H / 2) * k + dy); if (rot) g.rotate(rot); g.globalAlpha *= a;
    if (o.per === 'each' && o.ain && F.ANIM_CSS[o.ain.n]) { const p = (lt - d) / ad; if (p < 0) { g.restore(); continue; } if (p < 1) F.animApply(g, F.animAt(o.ain.n, p, gw, gh, base)); }
    if (blur > 0.3 || rainbow) g.filter = `${blur > 0.3 ? `blur(${blur.toFixed(1)}px) ` : ''}${rainbow ? `hue-rotate(${Math.round((lt * 140 + q.i * 32) % 360)}deg)` : ''}`;
    g.drawImage(q.c, -gw / 2, -gh / 2, gw, gh); g.restore();
  }
}
export function renderSeq(g, s, t, w, h) {
  g.fillStyle = s.bg || '#000'; g.fillRect(0, 0, w, h);
  let a = 0, i = 0; for (; i < s.scenes.length - 1 && t >= a + s.scenes[i].dur; i++) a += s.scenes[i].dur;
  const x = s.scenes[i]; if (!x) return;
  const f = Math.min(x.fade || 0, x.dur), prev = s.scenes[i - 1];
  if (f > 0 && prev && t - a < f && x.trans && glTrans(g, s, prev, x, (t - a) / f, (t - a) / x.dur, w, h)) { /* 특수 넘김으로 그렸어요 */ }
  else if (f > 0 && prev && t - a < f) {   // 앞 장면 위에 이 장면을 (바탕까지 그린 뒤) 점점 진하게
    drawScene(g, prev, w, h, 1);
    if (!fadeCv || fadeCv.width !== w || fadeCv.height !== h) { fadeCv = document.createElement('canvas'); fadeCv.width = w; fadeCv.height = h; }
    const fg = fadeCv.getContext('2d'); fg.fillStyle = s.bg || '#000'; fg.fillRect(0, 0, w, h); drawScene(fg, x, w, h, (t - a) / x.dur);
    g.save(); g.globalAlpha = (t - a) / f; g.drawImage(fadeCv, 0, 0); g.restore();
  }
  else drawScene(g, x, w, h, Math.min(1, (t - a) / x.dur));
  // 얹는 그림: 장면 위, 자막 아래. 자리는 가운데 기준 %, 크기는 영상 너비의 %
  const live = (s.fx || []).filter(f => t >= (f.t0 || 0) && t <= (f.t1 == null ? 1e9 : f.t1) + 1e-6), kindOf = f => (fxLib().FXK[f.kind] || [])[2];
  for (const f of live) if (kindOf(f) === 'p') fxLib().fxParticles(g, f, t, w, h);
  for (const o of s.overs || []) {
    if (t < o.t0 || t >= o.t0 + o.dur) continue;
    const b = o.text != null ? textPic(o) : state.bitmaps.get(o.mediaId); if (!b) { ensureBitmap(o.mediaId); continue; }
    // 끝 값(to)이 있으면 나오는 동안 처음 값에서 끝 값으로 부드럽게 바뀌어요
    const K = keysOf(o), at = (k, def) => valAt(o[k] ?? def, K, t - o.t0, k);
    const dw = w * at('size', 30) / 100, dh = dw * b.height / b.width;
    g.save(); g.globalAlpha = clamp(at('opacity', 1), 0, 1); g.imageSmoothingQuality = 'high'; g.translate(w * at('x', 50) / 100, h * at('y', 50) / 100);
    // 나타날 때 · 있는 동안 · 사라질 때의 움직임
    if (o.ain || o.aloop || o.aout) { const F = fxLib(), lt = t - o.t0, left = o.dur - lt, base = Math.min(w, h) / 1000, on = (n, p) => F.ANIM_CSS[n] && F.animApply(g, F.animAt(n, clamp(p, 0, 1), dw, dh, base));
      if (o.aloop) on(o.aloop.n, frac(lt / Math.max(0.1, o.aloop.d || 1)));
      if (o.ain && !o.per && lt < (o.ain.d || 0.6)) on(o.ain.n, lt / (o.ain.d || 0.6)); else if (o.aout && left < (o.aout.d || 0.6)) on(o.aout.n, 1 - left / (o.aout.d || 0.6)); }
    if (o.text != null && (o.per || o.tfx)) drawGlyphs(g, o, t - o.t0, dw, w, h); else g.drawImage(b, -dw / 2, -dh / 2, dw, dh);
    g.restore();
  }
  for (const f of live) if (kindOf(f) === 's') fxLib().fxScreen(g, f, t, w, h);
  // 자막: 영상 높이에 맞춰 크기를 정해요
  for (const c of s.caps || []) {
    if (t < c.t0 || t >= c.t0 + c.dur || !String(c.text || '').trim()) continue;
    const size = h * (c.size || 5) / 100, lines = String(c.text).split('\n'), lh = size * 1.3, y0 = c.pos === 'top' ? size * 1.2 : c.pos === 'middle' ? h / 2 - (lines.length - 1) * lh / 2 : h - size * 1.2 - (lines.length - 1) * lh;
    g.font = `700 ${size}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    lines.forEach((ln, k) => { g.strokeStyle = c.sc || '#000000'; g.lineWidth = size * 0.16; g.strokeText(ln, w / 2, y0 + k * lh); g.fillStyle = c.color || '#ffffff'; g.fillText(ln, w / 2, y0 + k * lh); });
  }
  for (const f of live) if (kindOf(f) === 'c') fxLib().fxScreen(g, f, t, w, h);   // 카메라 화면은 맨 위에
}
// 보관함 그림들을 장면으로. 영상이 비어 있으면 첫 그림 크기에 맞춰요. dur은 한 값이거나 장면마다의 길이 목록
export function addScenes(mediaIds, dur, label) {
  const p = state.project, ms = mediaIds.map((id, i) => [p.media.find(m => m.id === id), Array.isArray(dur) ? dur[i] : dur]).filter(x => x[0]); if (!ms.length) return 0;
  const fresh = !seqOf() || !seqOf().scenes.length, s = ensureSeq(), m0 = ms[0][0];
  if (fresh) { const k = Math.min(1, 1920 / Math.max(m0.w, m0.h)); s.w = Math.round(m0.w * k / 2) * 2; s.h = Math.round(m0.h * k / 2) * 2; }
  ms.forEach(([m, d]) => { s.scenes.push({ id: uid('s'), mediaId: m.id, dur: d || 2, fit: 'contain' }); ensureBitmap(m.id); });
  commit(label || (ms.length > 1 ? `장면 ${ms.length}개 넣기` : '장면 넣기')); return ms.length;
}
// 캐릭터 움직임처럼 이미 그려진 장면들을 받아요
export const addFrames = (frames, fps, name, onStep) => addFramesTo('캐릭터 움직임/' + name, frames, fps, name, onStep);
// fps = 초당 장 수 하나, 또는 장마다의 길이(초) 목록 (움짤은 장마다 머무는 시간이 달라요)
async function addFramesTo(path, frames, fps, name, onStep) {
  const folder = ensureFolder(path), ids = [], durs = Array.isArray(fps) ? fps : null;
  for (let i = 0; i < frames.length; i++) { const blob = await new Promise(r => frames[i].toBlob(r, 'image/png')); ids.push((await addMedia(new File([blob], `${name} ${String(i + 1).padStart(3, '0')}.png`, { type: 'image/png' }), folder)).id); if (onStep) onStep(i + 1, frames.length); }
  const fresh = !seqOf() || !seqOf().scenes.length; const n = addScenes(ids, durs || 1 / fps, '장면 넣기');
  if (fresh) seqOf().fps = durs ? fitFps(durs) : fps;
  return n;
}
// 장마다 길이가 다른 움짤에 맞는 초당 장 수: 장 길이가 장 수에 딱 떨어지는 것을 골라요 (장이 빠지거나 들쭉날쭉하지 않게). 똑같이 맞으면 30 → 24 → 25 → 50 → 60 순
export function fitFps(durs) {
  const off = f => durs.reduce((a, d) => a + Math.abs(d - Math.max(1, Math.round(d * f)) / f), 0) / Math.max(1, durs.length);
  return [30, 24, 25, 50, 60].reduce((b, f) => (off(f) < off(b) - 1e-4 ? f : b), 30);
}
// 움짤 한 장의 길이(초): GIF가 0이나 0.01초로 적어 둔 장은 브라우저처럼 0.1초로 봐요
const frameDur = (us, gif) => (!us || (gif && us <= 10000) ? 0.1 : Math.max(0.02, us / 1e6));

// 소리(배경 음악·더빙): 파일은 보관 공간에 두고, 미리 볼 때 같이 틀고, MP4로 내보낼 때 같이 넣어요
// 소리 줄은 여러 개: { id, name, vol, t0(영상의 몇 초부터), from(파일의 몇 초부터), dur(얼마 동안, 없으면 끝까지) }
export const tracksOf = s => s.audios || (s.audio ? [{ t0: 0, from: 0, ...s.audio }] : []);
// 영상 클립에 들어 있는 소리: 장면 자리에서 저절로 나와요 (장면을 옮기거나 나누거나 지우면 소리도 같이)
const startOf0 = (s, id) => { let a = 0; for (const x of s.scenes) { if (x.id === id) return a; a += x.dur; } return 0; };
const clipTracks = s => s.scenes.filter(x => x.clip && (x.vol ?? 1) > 0).map(x => ({ id: 'ca:' + x.id, clip: x.clip, name: x.name, vol: x.vol ?? 1, t0: startOf0(s, x.id), from: x.from || 0, dur: x.dur }));
const allTracks = s => [...tracksOf(s), ...clipTracks(s)];
function ownTracks(s) { if (!s.audios) { s.audios = tracksOf(s).map(a => ({ ...a })); delete s.audio; } return s.audios; }
const AUD = new Map();   // id → { el, len, peaks }
const AUDBAD = new Set();   // 파일을 찾지 못한 소리
const AUDP = new Map();   // 불러오는 중인 것 (같은 소리를 두 번 만들지 않게: 겹쳐 만들면 먼저 튼 것이 멈추지 않아요)
function audOf(a) { let p = AUDP.get(a.id); if (!p) { p = audLoad(a); AUDP.set(a.id, p); } return p; }
async function audLoad(a) {
  let o = AUD.get(a.id); if (o) return o;
  const b = await idb.get('blobs', a.clip ? 'clip:' + a.clip : 'aud:' + a.id); if (!b) return null;
  o = { el: new Audio(URL.createObjectURL(b)), len: 0, peaks: null }; AUD.set(a.id, o);
  if (a.clip) return o;   // 클립 소리는 파형을 그리지 않아요 (긴 영상을 통째로 풀지 않으려고)
  try {   // 파형: 800칸으로 줄여서 가장 큰 값만 남겨요
    const ac = new (window.AudioContext || window.webkitAudioContext)(), buf = await ac.decodeAudioData(await b.arrayBuffer()), d = buf.getChannelData(0), N = 800, st = Math.max(1, Math.floor(d.length / N)); o.len = buf.duration; o.peaks = new Float32Array(N);
    for (let k = 0; k < N; k++) { let m = 0; for (let q = k * st, e = Math.min(d.length, q + st); q < e; q += 8) { const v = Math.abs(d[q]); if (v > m) m = v; } o.peaks[k] = m; }
    ac.close();
  } catch (_) { /* 파형을 못 그려도 소리는 나요 */ }
  return o;
}
const lenOf = (a, o) => Math.max(0.05, a.dur ?? ((o && o.len) || 0) - (a.from || 0));
// 미리 보기: 지금 시각에 나와야 할 소리만 틀어요
function syncAudio(s, restart) {
  const live = new Set();
  for (const a of s ? allTracks(s) : []) {
    live.add(a.id); const o = AUD.get(a.id); if (!o) { if (!AUDBAD.has(a.id)) audOf(a).then(() => { if (AUD.get(a.id)) syncAudio(seqOf()); else AUDBAD.add(a.id); }).catch(() => AUDBAD.add(a.id)); continue; }   // 소리 파일이 사라졌으면 그 소리만 건너뛰어요 (다시 찾느라 멈추지 않게)
    const on = V.playing && V.rate === 1 && V.t >= a.t0 && V.t < a.t0 + lenOf(a, o); { const L = lenOf(a, o), q = V.t - a.t0; o.el.volume = clamp((a.vol ?? 1) * Math.min(1, a.fin ? q / a.fin : 1, a.fout ? (L - q) / a.fout : 1), 0, 1); }   // 거꾸로·빨리 감을 때는 소리를 쉬어요
    if (on && (o.el.paused || restart)) { o.el.currentTime = (a.from || 0) + (V.t - a.t0); o.el.play().catch(() => {}); } else if (!on && !o.el.paused) o.el.pause();
  }
  for (const [id, o] of AUD) if (!live.has(id)) o.el.pause();
}
const DEC = new WeakMap();   // 같은 파일은 한 번만 풀어요
async function audioBuffer(s, secs) {
  const T = allTracks(s); if (!T.length) return null;
  const ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 }), n = Math.max(1, Math.round(secs * 48000)), out = ac.createBuffer(2, n, 48000); let any = false;
  for (const a of T) {
    const b = await idb.get('blobs', a.clip ? 'clip:' + a.clip : 'aud:' + a.id); if (!b) continue;
    let src = DEC.get(b); if (src === undefined) { try { src = await ac.decodeAudioData(await b.arrayBuffer()); } catch (_) { src = null; /* 소리가 없는 영상 */ } DEC.set(b, src); } if (!src) continue;
    const r = src.sampleRate, f0 = Math.round((a.from || 0) * r), len = Math.round((a.dur ?? (src.duration - (a.from || 0))) * r), o0 = Math.round(a.t0 * 48000), vol = a.vol ?? 1; any = true;
    for (let c = 0; c < 2; c++) { const d = out.getChannelData(c), f = src.getChannelData(Math.min(c, src.numberOfChannels - 1)), k = r / 48000, m = Math.min(n - o0, Math.floor(Math.min(len, f.length - f0) / k)); const fi = (a.fin || 0) * 48000, fo = (a.fout || 0) * 48000; for (let q = Math.max(0, -o0); q < m; q++) { const g = Math.min(1, fi ? q / fi : 1, fo ? (m - q) / fo : 1); d[o0 + q] += f[f0 + Math.floor(q * k)] * vol * g; } }
  }
  ac.close(); return any ? out : null;
}
// 파형과 자르는 손잡이: 밝은 구간이 영상에 들어가는 부분이에요. 양 끝을 끌어 잘라요
function waveBox(a) {
  const W = 236, H = 44, c = h('canvas.wave', { width: W, height: H, title: '밝은 부분만 영상에 들어가요. 양 끝을 끌어 잘라요.', 'aria-label': `${a.name} 파형` }), g = c.getContext('2d');
  const paint = () => { const o = AUD.get(a.id), css = getComputedStyle(document.documentElement), L = (o && o.len) || 0; g.clearRect(0, 0, W, H); if (!o || !o.peaks || !L) return;
    const x0 = (a.from || 0) / L * W, x1 = ((a.from || 0) + lenOf(a, o)) / L * W;
    for (let x = 0; x < W; x++) { const v = o.peaks[Math.floor(x / W * o.peaks.length)] * (H / 2 - 2); g.fillStyle = css.getPropertyValue(x >= x0 && x <= x1 ? '--potato' : '--faint'); g.fillRect(x, H / 2 - v, 1, Math.max(1, v * 2)); }
    g.fillStyle = css.getPropertyValue('--text'); g.fillRect(Math.round(x0), 0, 2, H); g.fillRect(Math.round(x1) - 2, 0, 2, H); };
  audOf(a).then(paint);
  c.addEventListener('pointerdown', e => { const o = AUD.get(a.id); if (!o || !o.len) return; const r = c.getBoundingClientRect(), L = o.len, at = ev => clamp((ev.clientX - r.left) / r.width, 0, 1) * L, end0 = (a.from || 0) + lenOf(a, o), left = Math.abs(at(e) - (a.from || 0)) < Math.abs(at(e) - end0); let mv = false;
    drag(e, ev => { const t = at(ev); if (left) { const f = clamp(t, 0, end0 - 0.05); a.dur = +(end0 - f).toFixed(3); a.from = +f.toFixed(3); } else a.dur = +clamp(t - (a.from || 0), 0.05, L - (a.from || 0)).toFixed(3); mv = true; paint(); }, () => mv && commit('소리 자르기')); });
  return c;
}

function draw() {
  const s = seqOf(); if (!cv || !wrap) return;
  const W = wrap.clientWidth, H = wrap.clientHeight, dpr = devicePixelRatio || 1;
  if (!s) { cv.width = cv.height = 1; return; }
  const k = Math.min((W - 32) / s.w, (H - 32) / s.h), w = Math.max(1, Math.round(s.w * k)), hh = Math.max(1, Math.round(s.h * k));
  cv.style.width = w + 'px'; cv.style.height = hh + 'px';
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hh * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); }
  // 한 장을 그리다 문제가 생겨도 다음 장이 밀리거나 틀어지지 않게, 매번 처음 상태에서 그리고 끝나면 되돌려요
  const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.save();
  drawN++;
  try { renderSeq(g, s, V.t, cv.width, cv.height); }
  catch (e) { if (!draw.said) { draw.said = true; logErr('영상 미리 보기', '화면을 그리다 문제가 생겼어요.', String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); } }
  finally { g.restore(); }
  for (const o of CLIP.values()) if (o.el && !o.el.paused && (o.used !== drawN || !V.playing)) o.el.pause();
}
function tickPlay(now) {
  const s = seqOf(); if (!V.playing || !s) return;
  V.t += (now - V.last) / 1000 * V.rate; V.last = now;
  if (V.rate < 0 && V.t <= 0) { V.t = 0; play(false); return; }   // 거꾸로 감다가 처음에 닿으면 멈춰요
  if (V.t >= total(s)) { V.t = 0; syncAudio(s, true); } else syncAudio(s);
  draw(); paintTime('page');
  V.raf = requestAnimationFrame(tickPlay);
}
// 시간 막대: 시각은 어디서나 같은 비율(1초 = V.pps px)로 놓여요. 장면 줄·위 눈금·얹는 것 줄이 다 같은 자를 써요
const X0 = 8;   // 장면 줄 안쪽 여백
const startsOf = s => s.scenes.reduce((a, x) => (a.push(a[a.length - 1] + x.dur), a), [0]);
const headX = () => V.t * V.pps;
const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const fpsOf = s => s.fps || 24;
const lastFrameT = s => Math.max(0, Math.ceil(total(s) * fpsOf(s) - 1e-6) - 1) / fpsOf(s);   // 마지막 장이 시작하는 시각
const frameNo = s => { const f = fpsOf(s), N = Math.max(1, Math.ceil(total(s) * f - 1e-6)); return [Math.min(N, Math.floor(V.t * f + 1e-6) + 1), N]; };
function play(on, rate = 1) {
  V.playing = on; V.rate = on ? rate : 1; cancelAnimationFrame(V.raf); const s = seqOf();
  if (on) { V.last = performance.now(); V.raf = requestAnimationFrame(tickPlay); }
  syncAudio(s, true);
  if (!on) { for (const o of AUD.values()) o.el.pause(); for (const c of CLIP.values()) if (c.el) c.el.pause(); }
  emit();
}
// 재생 막대 옮기기 (눌러서·키로 옮길 때는 재생을 멈춰요). 화면 밖으로 나가면 줄을 따라 넘겨요
function seekTo(t) {
  const s = seqOf(); if (!s) return;
  if (V.playing) play(false);
  V.t = clamp(t, 0, Math.max(0, total(s) - 1e-4)); draw(); paintTime('near');
}
// 시계·몇 번째 장·재생 막대·위 눈금을 지금 시각에 맞춰요 (장면 줄 전체를 다시 그리지 않고 가볍게)
function paintTime(follow) {
  const s = seqOf(); if (!UI || !s) return;
  const [n, N] = frameNo(s), T = total(s);
  if (UI.clock) UI.clock.textContent = fmt(V.t) + ' / ' + fmt(T);
  if (UI.frame) UI.frame.textContent = `${n} / ${N}장`;
  for (const hd of UI.room.querySelectorAll('.vid-head')) hd.style.left = headX() + 'px';
  if (follow) {
    const sc = UI.strip, x = X0 + headX(), v0 = sc.scrollLeft, w = sc.clientWidth;
    if (x < v0 + 4 || x > v0 + w - 24) sc.scrollLeft = Math.max(0, follow === 'page' || x < v0 + 4 ? x - 24 : x - w + 60);   // 재생 중에는 한 쪽씩 넘겨요
  }
  drawRuler();
}
// 위 눈금: 보이는 폭만큼만 그려요 (아무리 긴 영상도 가볍게). 끝 뒤는 어둡게, 재생 막대 머리는 감자색
function drawRuler() {
  if (!UI) return; const c = UI.ruler, s = seqOf(), dpr = devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight; if (!W || !H) return;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  const g = c.getContext('2d'), css = getComputedStyle(document.documentElement), col = k => css.getPropertyValue(k).trim();
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); if (!s || !s.scenes.length) return;
  const pps = V.pps, off = X0 - UI.strip.scrollLeft, T = total(s), X = t => off + t * pps;
  const steps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600], maj = steps.find(v => v * pps >= 72) || 600, mn = maj / (maj * pps >= 160 ? 10 : 5);
  const label = t => (t >= 60 ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}` : maj < 1 ? t.toFixed(maj < 0.1 ? 2 : 1) + '초' : Math.round(t * 10) / 10 + '초');
  g.fillStyle = col('--well'); g.fillRect(Math.max(0, X(T)), 0, W, H);
  g.strokeStyle = col('--faint'); g.fillStyle = col('--dim'); g.font = `10px ${getComputedStyle(document.body).fontFamily}`; g.textBaseline = 'top'; g.lineWidth = 1; g.beginPath();
  for (let k = Math.max(0, Math.floor(-off / pps / mn)); k * mn <= (W - off) / pps; k++) {
    const t = k * mn, x = Math.round(X(t)) + 0.5, M = Math.abs(t / maj - Math.round(t / maj)) < 1e-6;
    g.moveTo(x, H); g.lineTo(x, M ? 3 : H - 5); if (M) g.fillText(label(t), x + 3, 3);
  }
  g.stroke();
  const hx = Math.round(X(V.t)) + 0.5; g.fillStyle = col('--potato'); g.fillRect(hx - 0.5, 0, 1, H); g.beginPath(); g.moveTo(hx - 5, 0); g.lineTo(hx + 5, 0); g.lineTo(hx, 7); g.closePath(); g.fill();
}
// 확대·축소: 마우스가 있는 곳(없으면 재생 막대)의 시각이 제자리에 남게
function zoomTo(pps, clientX) {
  pps = clamp(pps, 4, 4000); if (!UI) { V.pps = pps; return; }
  const sc = UI.strip, r = sc.getBoundingClientRect(), ax = clientX != null ? clientX - r.left : clamp(X0 + headX() - sc.scrollLeft, 0, sc.clientWidth), ta = (sc.scrollLeft + ax - X0) / V.pps;
  V.pps = pps; UI.paint(); sc.scrollLeft = Math.max(0, ta * pps + X0 - ax); drawRuler();
}
const fitPps = () => { const s = seqOf(); return UI && s ? (UI.strip.clientWidth - X0 * 2 - 50) / Math.max(0.5, total(s)) : V.pps; };   // 장면 줄 끝의 빈칸(48px)까지 옆으로 넘기지 않고 다 보이게

// 내보낼 파일 이름: 정해 둔 것이 없으면 작업 이름을 써요 (8.x처럼). 파일 이름에 못 쓰는 글자는 빼요
const cleanName = v => String(v || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
export const outName = s => cleanName(s && s.out) || cleanName(state.project.name) || cleanName(s && s.name) || '영상';
function exportDialog() {
  const s = seqOf(); if (!s || !s.scenes.length) return;
  const F = { fmt: canMp4() ? 'mp4' : 'webp', size: 0, loop: true, name: outName(s) }, box = h('div'); let dlg = null;
  const fmts = [['mp4', '영상 (MP4)', '어디서나 열리고 용량이 작아요.', canMp4()], ['webp', '움짤 (WebP)', '화질이 좋아요.', true], ['gif', '움짤 (GIF)', '어디에나 올릴 수 있지만 256색이고 용량이 커요.', true]].filter(f => f[3]);
  const drawBox = () => box.replaceChildren(
    h('p.dlg-text', null, `${s.w} × ${s.h}, 초당 ${s.fps}장, ${total(s).toFixed(1)}초예요.`),
    h('label.field.vid-fname', { style: 'margin:10px 0' }, h('span.field-name.w', null, '파일 이름'), h('input.text', { type: 'text', value: F.name, 'aria-label': '파일 이름', spellcheck: 'false', oninput: e => { F.name = e.target.value; }, onkeydown: e => { if (e.key === 'Enter' && !e.isComposing && dlg) { e.preventDefault(); dlg.el.querySelector('.dlg-foot .btn.primary').click(); } } }), h('span.field-unit', null, '.' + F.fmt)),
    h('div.choice', { role: 'radiogroup' }, fmts.map(([v, t, d]) => h('label.choice-item' + (F.fmt === v ? '.on' : ''), null, h('input', { type: 'radio', name: 'vfmt', checked: F.fmt === v, onchange: () => { F.fmt = v; drawBox(); } }), h('span', null, h('b', null, t), h('small', null, d))))),
    h('div.field-row', { style: 'margin-top:12px' },
      h('label.field', null, h('span.field-name.w', null, '크기'), h('select.text', { 'aria-label': '크기', onchange: e => { F.size = +e.target.value; } }, [[0, '그대로'], [1080, '긴 쪽 1080'], [800, '긴 쪽 800'], [640, '긴 쪽 640'], [480, '긴 쪽 480']].filter(([v]) => !v || v < Math.max(s.w, s.h)).map(([v, t]) => h('option', { value: v, selected: F.size === v }, t)))),
      F.fmt !== 'mp4' ? h('label.check', null, h('input', { type: 'checkbox', checked: F.loop, onchange: e => { F.loop = e.target.checked; } }), '계속 되풀이') : h('span')));
  drawBox();
  dlg = dialog({ title: '영상 내보내기', body: box, buttons: [{ label: '취소' }, { label: '내보내기', primary: true, run: () => { (async () => {
    if (EXPORTING) { toast('이미 내보내는 중이에요. 끝난 뒤에 다시 해 주세요.'); return; }
    // 이름을 바꿨으면 이 영상에 기억해 둬요 (작업 이름과 같으면 따로 두지 않아요)
    const name = cleanName(F.name) || outName(s), file = `${name}.${F.fmt}`;
    if (name !== outName(s)) { if (name === cleanName(state.project.name)) delete s.out; else s.out = name; commit('내보낼 파일 이름'); }
    // 진행 창이 떠 있는 동안에는 장면을 고칠 수 없어요 (만드는 도중에 장면이 바뀌지 않게). 멈추기를 누르면 그만둬요
    play(false); EXPORTING = true; let stop = false; const free = hold(), msg = h('p.dlg-text', null, '파일을 만드는 중이에요.'), bar = h('progress', { max: 100, value: 0, style: 'width:100%', 'aria-label': '내보내기 진행' });
    const pd = dialog({ title: '영상 내보내기', dismiss: false, body: h('div', null, msg, bar), buttons: [{ label: '멈추기', run: () => { stop = true; msg.textContent = '멈추는 중이에요.'; return false; } }] });
    try {
      await Promise.all([...s.scenes.map(x => x.clip ? clipOf(x.clip).wait : ensureBitmap(x.mediaId)), ...(s.overs || []).filter(o => o.mediaId).map(o => ensureBitmap(o.mediaId))]);
      const audio = F.fmt === 'mp4' ? await audioBuffer(s, total(s)).catch(() => null) : null;
      const blob = await encodeRender({ W: s.w, H: s.h, fps: s.fps, total: total(s), render: async (g, t, w, hh) => { if (stop) throw new Error('stopped'); await clipPrep(s, t); renderSeq(g, s, t, w, hh); } }, F.fmt, { size: F.size, loop: F.loop, quality: 90, audio }, p => { if (stop) return; bar.value = Math.round(p * 100); msg.textContent = `파일을 만드는 중이에요. ${Math.round(p * 100)}%`; });
      if (stop) throw new Error('stopped');
      pd.close(); const ok = await download(blob, file); if (ok) toast(`'${file}'로 내보냈어요.`);
    } catch (e) { pd.close(); const m = String(e && e.message); if (stop || m === 'stopped') toast('내보내기를 멈췄어요.'); else toast(m === 'nomp4' ? '이 컴퓨터에서는 MP4를 만들 수 없어요. WebP나 GIF로 저장해 주세요.' : '파일을 만들지 못했어요. ' + ((e && e.message) || ''), 'err'); }
    finally { free(); EXPORTING = false; draw(); }
  })(); } }] });
}

// 재생 단추·시간 막대에 쓰는 작은 그림 (16칸 선 그림)
const IC = { start: 'M3.5 3.5v9 M8.5 4l-4 4l4 4 M13 4l-4 4l4 4', back: 'M10 4l-4 4l4 4', play: 'M5 3.2l8 4.8l-8 4.8z', pause: 'M5.5 3.5v9 M10.5 3.5v9', fwd: 'M6 4l4 4l-4 4', end: 'M12.5 3.5v9 M7.5 4l4 4l-4 4 M3 4l4 4l-4 4', minus: 'M3.5 8h9', plus: 'M8 3.5v9 M3.5 8h9' };
const vicon = d => { const s = icon('', 16); s.firstChild.setAttribute('d', d); return s; };
let wantFocus = null;   // 다음에 오른쪽 칸을 그릴 때 바로 적을 수 있게 초점을 줄 칸 (방금 넣은 글자·자막)
export const videoRoom = {
  id: 'video', title: '영상', icon: 'video',
  mount(el) {
    cv = h('canvas.vid-view', { 'aria-label': '미리보기' });
    wrap = h('div.vid-stage', null, cv);
    const bar = h('div.vid-bar'), strip = h('div.vid-strip'), side = h('div.vid-side'), lane = h('div.vid-lane', { 'aria-label': '얹는 그림과 자막이 나오는 때' });
    const ruler = h('canvas.vid-ruler', { 'aria-label': '시간 눈금', title: '누르거나 끌면 그 시각으로 가요. Ctrl+휠로 크게·작게 봐요.' });
    // 시간 막대 크기: 눈금 줄 오른쪽 끝에 (재생 줄이 좁아도 내보내기 단추가 가려지지 않게)
    const zb = (d, label, keys, id) => h('button.icon-btn.small', { title: `${label} (${keys})`, 'aria-label': label, onclick: () => run(id) }, typeof d === 'string' ? vicon(d) : d);
    const zoom = h('div.vid-zoom', { role: 'group', 'aria-label': '시간 막대 크기' }, zb(IC.minus, '시간 막대 작게 보기', '-', 'video.zoomOut'), zb(icon('fit', 14), '영상 전체가 한눈에 보이게', '\\', 'video.zoomFit'), zb(IC.plus, '시간 막대 크게 보기', '+, Ctrl+휠', 'video.zoomIn'));
    const room = h('div.vid-room', null, h('div.vid-top', null, wrap, side), bar, h('div.vid-rulerbox', null, ruler, zoom), lane, strip);
    el.append(room);
    strip.addEventListener('scroll', () => { lane.scrollLeft = strip.scrollLeft; drawRuler(); });
    // 창이나 패널 크기가 바뀌면 미리 보기와 눈금을 그 크기에 맞춰 다시 그려요
    const ro = new ResizeObserver(() => { draw(); drawRuler(); }); ro.observe(wrap); ro.observe(ruler);
    const isClip = f => /^video\//.test(f.type) || /\.(mp4|mkv|mov|m4v|webm|avi|gif|webp)$/i.test(f.name);
    const drop = e => { e.preventDefault(); strip.classList.remove('over'); const fs = [...(e.dataTransfer.files || [])].filter(isClip); if (fs.length) { e.stopPropagation(); (async () => { for (const f of fs) await clipToScenes(f); })(); return; } let ids = []; try { ids = JSON.parse(e.dataTransfer.getData('application/x-potato-medias')) || []; } catch (_) { /* 보관함 그림이 아님 */ } if (ids.length) addScenes(ids); };
    strip.addEventListener('dragover', e => { e.preventDefault(); strip.classList.add('over'); }); strip.addEventListener('dragleave', () => strip.classList.remove('over')); strip.addEventListener('drop', drop);
    wrap.addEventListener('dragover', e => e.preventDefault()); wrap.addEventListener('drop', drop);
    UI = { room, strip, lane, ruler, clock: null, frame: null, paint: () => { paintStrip(); paintLane(); } };

    // ---- 재생 줄: 처음 · 한 장 뒤 · 재생 · 한 장 앞 · 끝, 시계와 몇 번째 장, 시간 막대 크기 ----
    const paintBar = () => {
      const s = seqOf(), T = s ? total(s) : 0; zoom.hidden = !T;
      const ib = (d, label, keys, id) => h('button.icon-btn', { title: `${label} (${keys})`, 'aria-label': label, disabled: !T, onclick: () => run(id) }, vicon(d));
      const rate = V.playing && V.rate !== 1 ? (V.rate < 0 ? `거꾸로 ${-V.rate}배` : `${V.rate}배 빠르게`) : '';
      bar.replaceChildren(
        h('div.vid-tr', { role: 'group', 'aria-label': '재생' },
          ib(IC.start, '처음으로', 'Home', 'video.home'), ib(IC.back, '한 장 뒤로', '←, Shift+←는 5장', 'video.stepBack'),
          h('button.btn.small.vid-play', { disabled: !T, onclick: () => play(!V.playing), title: '재생·멈춤 (Space). J는 거꾸로, K는 멈춤, L은 빨리 감기예요. 한 번 더 누르면 더 빨라져요.' }, vicon(V.playing ? IC.pause : IC.play), V.playing ? '멈춤' : '재생'),
          ib(IC.fwd, '한 장 앞으로', '→, Shift+→는 5장', 'video.stepFwd'), ib(IC.end, '끝으로', 'End', 'video.end')),
        UI.clock = h('span.vid-clock', null, fmt(V.t) + ' / ' + fmt(T)),
        UI.frame = h('span.vid-frame', { title: '지금 보이는 장 / 전체 장 수 (초당 장 수 기준). ←·→로 한 장씩, ↑·↓로 장면 경계로 가요.' }, s ? frameNo(s).join(' / ') + '장' : ''),
        h('span.vid-rate', { hidden: !rate }, rate),
        h('span.grow'),
        h('button.btn.small', { onclick: () => run('video.import'), title: '영상 파일은 클립 하나로, 움짤(GIF·WebP)은 장면들로 넣어요. 영상을 한 장씩 풀려면 메뉴 영상 > 영상을 한 장씩 장면으로 풀어 불러오기' }, '영상 불러오기'),
        h('button.btn.small', { onclick: () => run('video.addPicked'), title: '보관함에서 고른 그림을 장면으로 넣어요. 보관함 그림을 아래 줄로 끌어도 돼요.' }, '고른 그림 넣기'),
        h('button.btn.small.primary', { disabled: !T, onclick: () => run('video.export'), title: `MP4, WebP, GIF로 저장해요 (${keyOf('video.export') || 'Ctrl+E'})` }, '내보내기'));
    };
    // ---- 둘째 줄: 얹는 그림과 자막이 언제 나오는지 막대로 보여요. 누르면 그 시각으로 가요 ----
    const xOf = tt => X0 + tt * V.pps;
    const paintLane = () => {
      const s = seqOf();
      const bars = s && s.scenes.length ? [...(s.overs || []).map(o => [o, 'over', o.text != null ? String(o.text).split('\n')[0] : (state.project.media.find(m => m.id === o.mediaId) || {}).name || '그림']), ...(s.fx || []).map(f => [{ t0: f.t0 || 0, dur: (f.t1 == null ? total(s) : f.t1) - (f.t0 || 0) }, 'fx', (fxLib().FXK[f.kind] || [0, f.kind])[1]]), ...(s.caps || []).map(c => [c, 'cap', String(c.text || '').split('\n')[0]]), ...tracksOf(s).map(a => [{ t0: a.t0 || 0, dur: lenOf(a, AUD.get(a.id)) || 1 }, 'aud', a.name])] : [];
      const rows = ['over', 'cap', 'fx', 'aud'].filter(k => bars.some(b => b[1] === k));   // 얹는 것·자막·효과·소리를 줄을 나눠 보여요 (겹쳐서 안 읽히지 않게)
      lane.hidden = !bars.length; lane.style.height = Math.max(1, rows.length) * 20 + 2 + 'px';
      lane.replaceChildren(h('div.vid-lane-in', { style: `width:${s ? X0 * 2 + Math.ceil(total(s) * V.pps) + 48 : 0}px` }, bars.map(([o, kind, name]) => h('button.vid-chip.' + kind, { style: `top:${rows.indexOf(kind) * 20 + 3}px;left:${xOf(o.t0)}px;width:${Math.max(10, o.dur * V.pps)}px`, title: `${{ over: '얹는 것', aud: '소리', fx: '효과' }[kind] || '자막'}: ${name}, ${o.t0.toFixed(2)}초부터 ${o.dur.toFixed(2)}초 동안`, onclick: () => seekTo(o.t0) }, name)), h('div.vid-head', { style: `left:${headX()}px` })));
      lane.scrollLeft = strip.scrollLeft;
    };
    // ---- 장면 줄: 장면 폭 = 길이. 누르면 고르고 그 자리로, 끌면 순서, 오른쪽 끝을 끌면 길이 ----
    const pick = (i, e) => { const s = seqOf(), x = s.scenes[i]; if (e.shiftKey && V.sel.size) { const a = s.scenes.findIndex(y => V.sel.has(y.id)); s.scenes.slice(Math.min(a, i), Math.max(a, i) + 1).forEach(y => V.sel.add(y.id)); } else if (e.ctrlKey || e.metaKey) { if (V.sel.has(x.id)) V.sel.delete(x.id); else V.sel.add(x.id); } else V.sel = new Set([x.id]); };
    const mi = (label, id) => ({ label, keys: keyOf(id), run: () => run(id), disabled: !canRun(cmd(id)) });
    const sceneMenu = (e, x, i) => {
      e.preventDefault(); if (!V.sel.has(x.id)) { V.sel = new Set([x.id]); emit(); }
      const at = clamp(tAt(e), 0, total(seqOf()));
      showMenu([{ label: '누른 자리에서 나누기', run: () => splitAt(at) }, mi('재생 막대 자리에서 나누기', 'video.split'), '-', mi('복제', 'video.dup'), mi('앞으로 옮기기', 'video.left'), mi('뒤로 옮기기', 'video.right'), '-', mi('모두 고르기', 'video.selectAll'), '-', { label: '장면 지우기', keys: 'Delete', run: () => run('video.delete') }], e.clientX, e.clientY);
    };
    const paintStrip = () => {
      const s = seqOf();
      if (!s || !s.scenes.length) { strip.replaceChildren(h('p.empty', null, '보관함의 그림이나 영상 파일을 이 줄로 끌어다 놓으면 장면이 돼요. 캐릭터 작업실에서 만든 움직임도 여기로 보낼 수 있어요.')); return; }
      const st = startsOf(s), pps = V.pps;
      strip.replaceChildren(h('div.vid-track', { style: `width:${Math.ceil(st[st.length - 1] * pps) + 48}px` }, s.scenes.map((x, i) => { const w = Math.max(2, x.dur * pps), on = V.sel.has(x.id);
        return h('button.vid-scene' + (on ? '.on' : ''), { style: `left:${st[i] * pps}px;width:${w}px`, 'data-i': i, 'aria-pressed': String(on),
          title: `${i + 1}번 장면${x.clip ? `, 영상 '${x.name}'` : ''}, ${x.dur.toFixed(2)}초. 끌어서 순서를, 오른쪽 끝을 끌어서 길이를 바꿔요.`,
          onclick: e => { if (e.detail) return; pick(i, e); V.t = st[i]; emit(); },   // 키보드(Enter)로 누를 때만. 마우스는 아래 pointerdown이 맡아요
          oncontextmenu: e => sceneMenu(e, x, i) },
          h('img', { src: (x.clip ? x.thumb : state.thumbs.get(x.mediaId)) || '', alt: '', draggable: 'false' }), x.clip && h('span.vid-clipname', null, x.name),
          w > 26 && h('span.vid-sn', null, String(i + 1)), w > 84 && !x.clip && h('span.vid-sd', null, x.dur < 1 ? x.dur.toFixed(2) + '초' : x.dur.toFixed(1) + '초')); })),
        h('div.vid-head', { style: `left:${headX()}px` }), h('div.vid-ins', { hidden: true }), h('div.vid-tip', { hidden: true }));
    };
    const tAt = ev => (ev.clientX - strip.getBoundingClientRect().left + strip.scrollLeft - X0) / V.pps;
    const mark = t => { const m = strip.querySelector('.vid-ins'); if (m) { m.hidden = t == null; if (t != null) m.style.left = t * V.pps + 'px'; } };
    const tip = (ev, text) => { const m = strip.querySelector('.vid-tip'); if (!m) return; m.hidden = !text; if (text) { m.textContent = text; m.style.left = (ev.clientX - strip.getBoundingClientRect().left + strip.scrollLeft + 12) + 'px'; } };
    const nudge = ev => { const r = strip.getBoundingClientRect(); if (ev.clientX > r.right - 30) strip.scrollLeft += 16; else if (ev.clientX < r.left + 30) strip.scrollLeft -= 16; };   // 끄는 중 가장자리에 가면 저절로 옆으로
    const scrub = e => { const s = seqOf(); if (!s || !s.scenes.length) return; if (V.playing) play(false); const go = ev => { V.t = clamp(tAt(ev), 0, Math.max(0, total(s) - 1e-4)); draw(); paintTime(); }; go(e); drag(e, ev => { go(ev); nudge(ev); }, () => emit()); };
    // 장면 경계 가까이(앞 장면의 오른쪽 끝 6px, 뒤 장면의 왼쪽 3px)를 누르면 앞 장면의 길이를 바꿔요. 몇 번 장면인지 돌려줘요 (아니면 -1)
    // 아주 좁은 장면(움짤 한 장 등)은 대부분을 누를 수 있게 남겨요
    const edgeOf = (el, e) => { const r = el.getBoundingClientRect(), i = +el.dataset.i; return r.right - e.clientX <= Math.min(6, r.width / 4) ? i : i > 0 && r.width >= 24 && e.clientX - r.left <= 3 ? i - 1 : -1; };
    // 길이를 끄는 동안에는 장면 줄을 새로 만들지 않고 자리와 폭만 고쳐요 (장면이 수백 개여도 부드럽게)
    const relayout = () => { const s = seqOf(), st = startsOf(s), els = strip.querySelectorAll('.vid-scene'), tr = strip.querySelector('.vid-track'); if (!tr || els.length !== s.scenes.length) { UI.paint(); return; }
      els.forEach((el, i) => { el.style.left = st[i] * V.pps + 'px'; el.style.width = Math.max(2, s.scenes[i].dur * V.pps) + 'px'; }); tr.style.width = Math.ceil(st[st.length - 1] * V.pps) + 48 + 'px'; };
    strip.addEventListener('pointerdown', e => {
      const s = seqOf(); if (!s || e.button !== 0) return;
      const el = e.target.closest('.vid-scene'); if (!el) { scrub(e); return; }   // 빈 곳: 그 시각으로 (끌면 따라가요)
      if (V.playing) play(false);
      const ti = edgeOf(el, e);
      if (ti >= 0 && s.scenes[ti]) {   // 경계: 끌어서 앞 장면 길이 바꾸기. 재생 막대 가까이 가면 거기에 붙어요 (Alt를 누르면 안 붙어요)
        const i = ti, x = s.scenes[i], a = startsOf(s)[i], d0 = x.dur, max = x.clip ? Math.max(0.02, (x.cd || 36000) - (x.from || 0)) : 600;
        if (!V.sel.has(x.id)) { V.sel = new Set([x.id]); emit(); }
        strip.classList.add('trim');
        drag(e, ev => { let d = clamp(d0 + (ev.clientX - e.clientX) / V.pps, 0.02, max); const snap = !ev.altKey && Math.abs(a + d - V.t) * V.pps < 8 && V.t - a >= 0.02 && V.t - a <= max; if (snap) d = V.t - a; x.dur = +d.toFixed(d < 1 ? 3 : 2); relayout(); paintTime(); tip(ev, `${i + 1}번 장면 ${x.dur.toFixed(2)}초${snap ? ' · 재생 막대에 붙음' : ''}`); nudge(ev); },
          () => { strip.classList.remove('trim'); tip(); if (x.dur !== d0) commit('장면 길이'); else emit(); });
        return;
      }
      const i = +el.dataset.i, x = s.scenes[i]; if (!x) return;
      const keep = !e.shiftKey && !e.ctrlKey && !e.metaKey && V.sel.has(x.id) && V.sel.size > 1;   // 여러 개 고른 것 중 하나를 누르면 그대로 두고 같이 끌어요
      if (!keep) pick(i, e);
      V.t = clamp(tAt(e), 0, Math.max(0, total(s) - 1e-4)); emit();
      if (!V.sel.has(x.id)) return;
      const ids = new Set(V.sel), rel = V.t - startOf(s, x.id); let to = null;
      drag(e, ev => { if (to == null && Math.abs(ev.clientX - e.clientX) < 6) return; const st = startsOf(seqOf()), t = tAt(ev); to = st.reduce((b, v, j) => (Math.abs(v - t) < Math.abs(st[b] - t) ? j : b), 0); strip.classList.add('moving'); mark(st[to]); tip(ev, `${to + 1}번째 자리로${ids.size > 1 ? ` (${ids.size}개)` : ''}`); nudge(ev); },
        () => { strip.classList.remove('moving'); mark(null); tip();
          if (to == null) { if (keep) { V.sel = new Set([x.id]); emit(); } return; }
          const q = seqOf(), S = q.scenes, moving = S.filter(y => ids.has(y.id)), rest = S.filter(y => !ids.has(y.id)); let k = to; for (let j = 0; j < to && j < S.length; j++) if (ids.has(S[j].id)) k--;
          rest.splice(k, 0, ...moving); if (rest.every((y, j) => y === S[j])) return;
          q.scenes = rest; V.t = clamp(startOf(q, x.id) + rel, 0, Math.max(0, total(q) - 1e-4)); commit(moving.length > 1 ? `장면 ${moving.length}개 옮기기` : '장면 옮기기'); });
    });
    strip.addEventListener('pointermove', e => { if (e.buttons) return; const el = e.target.closest && e.target.closest('.vid-scene'); strip.classList.toggle('edge', !!el && edgeOf(el, e) >= 0); });
    strip.addEventListener('pointerleave', () => strip.classList.remove('edge'));
    ruler.addEventListener('pointerdown', e => { if (e.button === 0) scrub(e); });
    lane.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.vid-chip')) scrub(e); });
    // 휠: Ctrl과 함께면 확대·축소, 그냥 굴리면 옆으로 넘겨요
    const wheel = e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomTo(V.pps * Math.pow(1.0015, -e.deltaY), e.clientX); } else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); strip.scrollLeft += e.deltaY; } };
    for (const x of [strip, lane, ruler]) x.addEventListener('wheel', wheel, { passive: false });

    // ---- 오른쪽 칸: 영상·장면·자막·얹는 것·효과·소리 설정 ----
    // 적는 중인 칸은 다시 그리지 않아요 (저장·AI 작업 알림이 와도 초점과 한글 조합이 그대로). 바뀐 것이 있을 때만 다시 그리고, 초점은 같은 칸에 돌려줘요
    let sig = '', sigOf = null, typed = null, pending = false, force = false;
    const fieldOf = a => (a && a !== side && side.contains(a) && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(a.tagName) ? a : null);
    const labelOf = x => x && (x.getAttribute('aria-label') || x.textContent);
    side.addEventListener('input', e => { typed = e.target; }, true);
    side.addEventListener('change', () => { typed = null; force = true; }, true);
    side.addEventListener('focusout', () => setTimeout(() => { if (pending) paintSide(); }));
    side.addEventListener('keydown', e => { if (e.key === 'Escape' && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); e.stopPropagation(); e.target.blur(); } });   // Esc = 다 적었어요
    const paintSide = () => {
      const s = seqOf(), now = JSON.stringify([s, [...V.sel], picked.size, state.project.media.length]);
      if (!force && !pending && !wantFocus && now === sig && s === sigOf) return;
      const f = fieldOf(document.activeElement);
      if (f && f === typed) { pending = true; return; }   // 칸을 떠나면(focusout) 다시 그려요
      pending = false; force = false; typed = null; sig = now; sigOf = s;
      const all = f ? [...side.querySelectorAll('input, textarea, select, button')] : [], at = all.indexOf(f), lab = labelOf(f), top = side.scrollTop;
      let range = null; try { if (f && typeof f.selectionStart === 'number') range = [f.selectionStart, f.selectionEnd]; } catch (_) { /* 고르기 범위가 없는 칸 */ }
      side.replaceChildren(...sideKids(s)); side.scrollTop = top;
      if (wantFocus) { const g = side.querySelector(`[data-k="${wantFocus}"]`); wantFocus = null; if (g) { g.focus(); if (g.select) g.select(); return; } }
      if (!f) return;
      const now2 = [...side.querySelectorAll('input, textarea, select, button')], g = labelOf(now2[at]) === lab ? now2[at] : now2.find(x => labelOf(x) === lab);
      if (g) { g.focus({ preventScroll: true }); if (range) try { g.setSelectionRange(range[0], range[1]); } catch (_) { /* 숫자 칸 */ } }
    };
    // 움직임 점 목록: 점마다 시각과 값. '지금 시각에 점 넣기'는 그때의 모습을 그대로 점으로 남겨요. now = 장면(얹는 것) 안에서의 지금 시각을 돌려주는 함수
    const keyRows = (o, fields, what, now) => {
      if (o.to && !o.keys) { o.keys = [{ t: o.dur, ...o.to }]; delete o.to; }
      const K = o.keys || [], pct = k => k === 'opacity', shown = (k, v) => (pct(k) ? Math.round(v * 100) : +(+v).toFixed(1)), stored = (k, v) => (pct(k) ? v / 100 : v);
      return [...[...K].sort((a, b) => a.t - b.t).map(q => { const out = q.t < -1e-6 || q.t > o.dur + 1e-6; return h('div.key' + (out ? '.out' : ''), out ? { title: '장면을 나눌 때 움직임이 끊기지 않게 장면 밖에 남긴 점이에요. 지우면 움직임이 달라져요.' } : null,
        h('div.field-row', null, num('때', +q.t.toFixed(2), 0.1, 0.05, v => { q.t = clamp(v, 0.05, o.dur); commit(what + ' 움직임 점'); }, '초'), h('button.icon-btn', { title: '이 점 지우기', 'aria-label': `${q.t.toFixed(2)}초 점 지우기`, onclick: () => { o.keys = o.keys.filter(z => z !== q); if (!o.keys.length) delete o.keys; commit(what + ' 움직임 점 지우기'); } }, icon('trash'))),
        h('div.field-row.wrap', null, fields.map(([k, label, min, max, def]) => num(label, shown(k, q[k] ?? def), 1, min, v => { q[k] = stored(k, clamp(v, min, max)); commit(what + ' 움직임 점'); }, '%')))); }),
        h('button.btn.small', { title: '지금 재생 막대가 있는 시각에, 그때의 모습 그대로 점을 넣어요. 그다음 값을 바꾸면 그 시각에 그 모습이 돼요.', onclick: () => { const t = +clamp(now(), 0.05, o.dur).toFixed(2), kk = keysOf(o), q = { t }; fields.forEach(([k, , , , def]) => { q[k] = valAt(o[k] ?? def, kk, t, k); }); o.keys = [...(o.keys || []).filter(z => Math.abs(z.t - t) > 0.01), q]; commit(what + ' 움직임 점 넣기'); } }, '지금 시각에 움직임 점 넣기')];
    };
    const num = (label, val, step, min, on, unit) => { const i = h('input.num', { type: 'number', value: val, step, min, 'aria-label': label, onchange: () => { const v = parseFloat(i.value); if (!isNaN(v)) on(v); else emit(); } }); return h('label.field', null, h('span.field-name.w', null, label), i, unit && h('span.field-unit', null, unit)); };
    const sideKids = s => {
      if (!s) return [h('p.empty', null, '장면을 넣으면 영상 설정이 여기 보여요.')];
      const one = V.sel.size === 1 ? s.scenes.find(x => V.sel.has(x.id)) : null, many = s.scenes.filter(x => V.sel.has(x.id));
      return [
        h('h3.sec', null, '영상'),
        h('label.field', null, h('span.field-name.w', null, '크기'), h('select.text', { 'aria-label': '영상 크기', onchange: e => { const v = SIZES[+e.target.value]; if (v) { s.w = v[0]; s.h = v[1]; commit('영상 크기'); } } }, [h('option', { value: -1, selected: true }, `${s.w} × ${s.h}`), ...SIZES.map(([w, hh, t], i) => h('option', { value: i }, `${t} (${w} × ${hh})`))])),
        h('label.field', null, h('span.field-name.w', null, '빠르기'), h('select.text', { 'aria-label': '초당 장 수', onchange: e => { s.fps = +e.target.value; commit('초당 장 수'); } }, [...new Set([...FPS, s.fps])].sort((a, b) => a - b).map(f => h('option', { value: f, selected: s.fps === f }, `초당 ${f}장`)))),
        h('label.field', null, h('span.field-name.w', null, '바탕'), h('input', { type: 'color', value: s.bg || '#000000', 'aria-label': '바탕색', onchange: e => { s.bg = e.target.value; commit('바탕색'); } })),
        h('h3.sec', null, many.length > 1 ? `장면 ${many.length}개` : '장면'),
        !many.length ? h('p.panel-note', null, '아래 줄에서 장면을 누르면 길이와 맞춤을 바꿀 수 있어요. Shift나 Ctrl로 여러 개를 골라요.') : num('길이', +(one ? one.dur : many[0].dur).toFixed(3), 0.1, 0.02, v => { many.forEach(x => { x.dur = clamp(v, 0.02, x.clip ? Math.max(0.02, (x.cd || 36000) - (x.from || 0)) : 600); }); commit('장면 길이'); }, '초'),
        one && one.clip ? h('div.field-row', null, num('시작', +(one.from || 0).toFixed(2), 0.1, 0, v => { one.from = +clamp(v, 0, Math.max(0, (one.cd || 36000) - 0.05)).toFixed(3); one.dur = Math.min(one.dur, +((one.cd || 36000) - one.from).toFixed(3)); commit('영상 시작 자리'); }, '초'), num('소리', Math.round((one.vol ?? 1) * 100), 5, 0, v => { one.vol = clamp(v, 0, 200) / 100; commit('영상 소리 크기'); }, '%')) : null,
        one && one.clip ? h('p.panel-note', null, `영상 '${one.name}' (전체 ${(one.cd || 0).toFixed(1)}초). '시작'은 영상의 몇 초부터 쓸지예요. Ctrl+B로 지금 시각에서 나눌 수 있어요.`) : null,
        many.length ? h('label.field', null, h('span.field-name.w', null, '맞춤'), h('select.text', { 'aria-label': '맞춤', onchange: e => { many.forEach(x => { x.fit = e.target.value; }); commit('장면 맞춤'); } }, [['contain', '다 보이게'], ['cover', '꽉 채우게']].map(([v, t]) => h('option', { value: v, selected: many[0].fit === v }, t)))) : null,
        many.length ? h('label.field', null, h('span.field-name.w', null, '화면 움직임'), h('select.text', { 'aria-label': '화면 움직임', onchange: e => { many.forEach(x => { if (e.target.value) x.move = e.target.value; else delete x.move; }); commit('화면 움직임'); } }, MOVES.map(([v, t]) => h('option', { value: v, selected: (many[0].move || '') === v }, t)))) : null,
        many.length && many[0].move ? num('움직이는 정도', many[0].moveAmt ?? 12, 1, 1, v => { many.forEach(x => { x.moveAmt = clamp(v, 1, 60); }); commit('움직이는 정도'); }, '%') : null,
        ...(one ? [h('p.panel-note', null, '움직임을 직접 정하려면 점을 넣어요. 점이 있으면 위의 화면 움직임 대신 점대로 움직여요.'), ...keyRows(one, [['zoom', '확대', 10, 800, 100], ['x', '가로 밀기', -100, 100, 0], ['y', '세로 밀기', -100, 100, 0]], '장면', () => V.t - startOf(s, one.id))] : []),
        many.length ? h('label.field', null, h('span.field-name.w', null, '넘김 모양'), h('select.text', { 'aria-label': '넘김 모양', onchange: e => { many.forEach(x => { if (e.target.value) { x.trans = e.target.value; if (!x.fade) x.fade = 0.6; } else delete x.trans; }); commit('넘김 모양'); } },
          [['', '겹쳐 바뀜 (기본)'], ['gl:*', '무작위 (장면마다 다르게)'], ...fxLib().GLT_TOP.map(n => ['gl:' + n, fxLib().GLT_KO[n] || n]), ...fxLib().GL_TRANS.filter(x => !fxLib().GLT_KO[x.name]).map(x => ['gl:' + x.name, x.name])].map(([v, t]) => h('option', { value: v, selected: (many[0].trans || '') === v }, t)))) : null,
        many.length ? num('겹쳐 바뀜', +(many[0].fade || 0).toFixed(2), 0.1, 0, v => { many.forEach(x => { x.fade = clamp(v, 0, 10); }); commit('겹쳐 바뀜'); }, '초') : null,
        many.length ? h('div.btn-row', null, h('button.btn.small', { title: '고른 장면과 다음 장면 사이에 AI가 중간 장면을 그려 넣어 부드럽게 이어요', onclick: () => run('video.interp') }, 'AI 중간 장면 넣기')) : null,
        many.length ? h('div.btn-row', null, h('button.icon-btn', { title: '앞으로 옮기기', 'aria-label': '앞으로 옮기기', onclick: () => run('video.left') }, icon('up')), h('button.icon-btn', { title: '뒤로 옮기기', 'aria-label': '뒤로 옮기기', onclick: () => run('video.right') }, icon('down')), h('span.grow'), h('button.icon-btn', { title: '장면 지우기', 'aria-label': '장면 지우기', onclick: () => run('video.delete') }, icon('trash'))) : null,
        h('h3.sec', null, '자막'),
        ...(s.caps || []).map(c => h('div.cap', null,
          h('textarea.text.area', { rows: 2, 'aria-label': '자막', 'data-k': c.id, value: c.text, oninput: e => { c.text = e.target.value; draw(); }, onchange: () => commit('자막 고치기') }),
          h('div.field-row', null, num('시작', +c.t0.toFixed(2), 0.1, 0, v => { c.t0 = Math.max(0, v); commit('자막 시작'); }, '초'), num('길이', +c.dur.toFixed(2), 0.1, 0.1, v => { c.dur = Math.max(0.1, v); commit('자막 길이'); }, '초')),
          h('div.btn-row', null, h('select.text', { 'aria-label': '자막 자리', style: 'width:auto', onchange: e => { c.pos = e.target.value; commit('자막 자리'); } }, [['bottom', '아래'], ['middle', '가운데'], ['top', '위']].map(([v, t]) => h('option', { value: v, selected: (c.pos || 'bottom') === v }, t))), h('span.grow'), h('button.icon-btn', { title: '자막 지우기', 'aria-label': '자막 지우기', onclick: () => { s.caps = s.caps.filter(x => x !== c); commit('자막 지우기'); } }, icon('trash'))))),
        h('button.btn.small', { onclick: () => { const id = uid('k'); (s.caps || (s.caps = [])).push({ id, text: '자막', t0: +V.t.toFixed(2), dur: 2, pos: 'bottom', size: 5 }); wantFocus = id; commit('자막 넣기'); } }, '지금 시각에 자막 넣기'),
        h('h3.sec', null, '얹는 그림과 글자'),
        ...(s.overs || []).map(o => { const m = state.project.media.find(x => x.id === o.mediaId); const anim = (label, key, list) => h('div.field-row', null, h('label.field', { style: 'flex:1' }, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: e => { if (e.target.value) o[key] = { n: e.target.value, d: (o[key] && o[key].d) || (key === 'aloop' ? 1.2 : 0.6) }; else delete o[key]; commit('얹는 것 움직임'); } }, [h('option', { value: '' }, '없음'), ...list.map(n => h('option', { value: n, selected: !!o[key] && o[key].n === n }, fxLib().AN_KO[n] || n))])), o[key] ? num('', o[key].d, 0.1, 0.1, v => { o[key].d = clamp(v, 0.1, 20); commit('얹는 것 움직임 길이'); }, '초') : null);
          return h('div.cap', null, o.text != null ? h('textarea.text.area', { rows: 2, 'aria-label': '얹는 글자', 'data-k': o.id, value: o.text, oninput: e => { o.text = e.target.value; draw(); }, onchange: e => { o.text = e.target.value; commit('얹는 글자'); } }) : h('p.clip-text', { title: m ? m.name : '' }, m ? m.name : '지워진 그림'),
          o.text != null ? h('div.field-row', null, h('label.field', null, h('span.field-name', null, '색'), h('input', { type: 'color', value: o.color || '#ffffff', 'aria-label': '글자 색', onchange: e => { o.color = e.target.value; commit('글자 색'); } })), h('label.field', null, h('span.field-name', null, '테두리'), h('input', { type: 'color', value: o.sc || '#000000', 'aria-label': '테두리 색', onchange: e => { o.sc = e.target.value; commit('테두리 색'); } })), num('굵기', o.sw ?? 12, 1, 0, v => { o.sw = clamp(v, 0, 40); commit('테두리 굵기'); }, '')) : null,
          ...(o.text != null ? [['글자마다', 'per', PER], ['글자 효과', 'tfx', TFX]].map(([label, key, list]) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: e => { if (e.target.value) o[key] = e.target.value; else delete o[key]; commit('글자 움직임'); } }, list.map(([v, tt]) => h('option', { value: v, selected: (o[key] || '') === v }, tt))))) : []),
          anim('나타날 때', 'ain', fxLib().AN_IN), anim('있는 동안', 'aloop', fxLib().AN_LOOP), anim('사라질 때', 'aout', fxLib().AN_OUT),
          h('div.field-row', null, num('시작', +o.t0.toFixed(2), 0.1, 0, v => { o.t0 = Math.max(0, v); commit('얹는 그림 시작'); }, '초'), num('길이', +o.dur.toFixed(2), 0.1, 0.1, v => { o.dur = Math.max(0.1, v); commit('얹는 그림 길이'); }, '초')),
          h('div.field-row', null, num('가로', o.x ?? 50, 1, -50, v => { o.x = clamp(v, -50, 150); commit('얹는 그림 자리'); }, '%'), num('세로', o.y ?? 50, 1, -50, v => { o.y = clamp(v, -50, 150); commit('얹는 그림 자리'); }, '%')),
          h('div.field-row', null, num('크기', o.size ?? 30, 1, 1, v => { o.size = clamp(v, 1, 400); commit('얹는 그림 크기'); }, '%'), num('진하기', Math.round((o.opacity ?? 1) * 100), 5, 0, v => { o.opacity = clamp(v, 0, 100) / 100; commit('얹는 그림 불투명도'); }, '%')),
          ...keyRows(o, [['x', '가로', -50, 150, 50], ['y', '세로', -50, 150, 50], ['size', '크기', 1, 400, 30], ['opacity', '진하기', 0, 100, 1]], '얹는 그림', () => V.t - o.t0),
          h('div.btn-row', null, h('span.grow'), h('button.icon-btn', { title: '얹는 그림 빼기', 'aria-label': '얹는 그림 빼기', onclick: () => { s.overs = s.overs.filter(x => x !== o); commit('얹는 그림 빼기'); } }, icon('trash')))); }),
        h('div.btn-row', null, h('button.btn.small', { disabled: !picked.size, title: picked.size ? '' : '보관함에서 얹을 그림을 먼저 골라 주세요', onclick: () => run('video.addOver') }, '고른 그림 얹기'), h('button.btn.small', { onclick: () => run('video.addText') }, '글자 얹기'), h('button.btn.small', { onclick: () => run('video.addEmoji') }, '이모지 얹기')),
        h('h3.sec', null, '효과'),
        ...(s.fx || []).map(f => { const K = fxLib().FXK[f.kind] || [f.kind, f.kind, 's']; return h('div.cap', null, h('p.clip-text', null, K[1]),
          h('div.field-row', null, num('시작', +(f.t0 || 0).toFixed(2), 0.1, 0, v => { f.t0 = Math.max(0, v); commit('효과 시작'); }, '초'), num('끝', f.t1 == null ? +total(s).toFixed(2) : +f.t1.toFixed(2), 0.1, 0, v => { f.t1 = v >= total(s) - 0.01 ? null : Math.max((f.t0 || 0) + 0.1, v); commit('효과 끝'); }, '초')),
          h('div.field-row', null, K[2] === 'p' ? num('양', f.n ?? 50, 5, 1, v => { f.n = clamp(v, 1, 600); commit('효과 양'); }, '') : num('세기', Math.round((f.amt ?? 1) * 100), 10, 0, v => { f.amt = clamp(v, 0, 400) / 100; commit('효과 세기'); }, '%'), num('빠르기', Math.round((f.speed ?? 1) * 100), 10, 10, v => { f.speed = clamp(v, 10, 500) / 100; commit('효과 빠르기'); }, '%')),
          h('div.btn-row', null, K[2] !== 'c' ? h('label.field', null, h('span.field-name', null, '색'), h('input', { type: 'color', value: f.color || '#ffffff', 'aria-label': '효과 색', onchange: e => { f.color = e.target.value; commit('효과 색'); } })) : null, h('span.grow'), h('button.icon-btn', { title: '효과 빼기', 'aria-label': `${K[1]} 빼기`, onclick: () => { s.fx = s.fx.filter(x => x !== f); commit('효과 빼기'); } }, icon('trash')))); }),
        h('select.text', { 'aria-label': '효과 넣기', onchange: e => { const k = e.target.value; if (!k) return; const f = fxLib().FX_DEF(k, +V.t.toFixed(2)); (s.fx || (s.fx = [])).push(f); commit('효과 넣기'); } }, [h('option', { value: '' }, '효과 넣기…'), ...[['p', '날리는 것'], ['s', '화면 효과'], ['c', '카메라 화면']].map(([g2, label]) => h('optgroup', { label }, fxLib().FX_KINDS.filter(x => x[2] === g2).map(x => h('option', { value: x[0] }, x[1]))))]),
        h('h3.sec', null, '소리'),
        ...tracksOf(s).map((a0, ti) => { const A = () => ownTracks(s)[ti]; return h('div.cap', null, h('p.clip-text', { title: a0.name }, a0.name), waveBox(new Proxy(a0, { set: (_, k, v) => { A()[k] = v; a0[k] = v; return true; } })),
          h('div.field-row', null, num('영상의', +(a0.t0 || 0).toFixed(2), 0.1, 0, v => { A().t0 = Math.max(0, v); commit('소리 시작'); }, '초부터'), num('크기', Math.round((a0.vol ?? 1) * 100), 5, 0, v => { A().vol = clamp(v, 0, 200) / 100; commit('소리 크기'); }, '%')),
          h('div.field-row', null, num('점점 크게', a0.fin || 0, 0.1, 0, v => { A().fin = clamp(v, 0, 30); commit('소리 서서히'); }, '초'), num('점점 작게', a0.fout || 0, 0.1, 0, v => { A().fout = clamp(v, 0, 30); commit('소리 서서히'); }, '초')),
          h('div.btn-row', null, h('button.btn.small', { onclick: () => { A().t0 = +V.t.toFixed(2); commit('소리 시작'); } }, '지금 시각부터 나오게'), h('span.grow'), h('button.icon-btn', { title: '소리 빼기', 'aria-label': `${a0.name} 빼기`, onclick: () => { ownTracks(s).splice(ti, 1); commit('소리 빼기'); } }, icon('trash')))); }),
        h('button.btn.small', { onclick: () => run('video.audio') }, '소리 파일 넣기'),
        tracksOf(s).length ? h('p.panel-note', null, '소리는 MP4로 내보낼 때만 들어가요. 여러 개를 넣으면 겹쳐서 나와요.') : null,
      ].filter(Boolean);
    };
    const update = () => {
      const s = seqOf();
      if (s) { [...V.sel].forEach(id => { if (!s.scenes.some(x => x.id === id)) V.sel.delete(id); }); V.t = clamp(V.t, 0, Math.max(0, total(s) - 0.0001)); }
      paintBar(); paintLane(); paintStrip();
      // 오른쪽 칸을 고치던 중이면(Tab으로 다음 칸으로 가는 중 등) 초점이 다 옮겨 간 뒤에 그려요
      const f = fieldOf(document.activeElement); if (force || (f && f.tagName !== 'BUTTON')) setTimeout(paintSide); else paintSide();
      paintTime(); draw();
    };
    update();
    return { update, destroy: () => { play(false); ro.disconnect(); cv = null; wrap = null; UI = null; } };
  },
  status() { const s = seqOf(); return s ? [`${s.w} × ${s.h}`, `초당 ${s.fps}장`, `장면 ${s.scenes.length}개`] : []; },
  hint: () => '장면을 누르면 그 자리로 가고, 끌면 순서를, 오른쪽 끝을 끌면 길이를 바꿔요. ←·→ 한 장씩, ↑·↓ 장면 경계, Ctrl+휠 확대. 내보내기는 Ctrl+E예요.',
};

// 영상 파일 → 클립 하나. 움짤(GIF·WebP)만 장면들로 풀어요. frames = true면 영상도 한 장씩 풀어요 (움짤처럼 장면마다 손볼 때)
function importClip(frames) { const inp = h('input', { type: 'file', accept: frames === true ? 'video/*' : 'video/*,.mkv,.mov,.m4v,image/gif,image/webp' }); inp.onchange = () => { if (inp.files[0]) clipToScenes(inp.files[0], frames === true); }; inp.click(); }
// 영상 파일을 통째로 장면 하나(클립)로 넣어요. 소리도 같이 따라와요
export async function addClip(f) {
  const b = busy('영상을 넣는 중이에요.'), v = document.createElement('video'), url = URL.createObjectURL(f);
  try {
    v.muted = true; v.preload = 'auto'; v.src = url;
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('이 영상은 열 수 없어요. MP4(H.264)나 WebM으로 바꿔서 넣어 주세요.')); setTimeout(() => rej(new Error('영상을 여는 데 너무 오래 걸려요.')), 30000); });
    if (!v.videoWidth || !isFinite(v.duration) || v.duration <= 0) throw new Error('이 영상은 열 수 없어요. MP4(H.264)나 WebM으로 바꿔서 넣어 주세요.');
    const D = +v.duration.toFixed(3), W = v.videoWidth, H = v.videoHeight;
    v.currentTime = Math.min(D * 0.1, 3); await new Promise(res => { v.onseeked = res; setTimeout(res, 3000); });
    const tk = 150 / Math.max(W, H), tc = document.createElement('canvas'); tc.width = Math.max(2, Math.round(W * tk)); tc.height = Math.max(2, Math.round(H * tk)); tc.getContext('2d').drawImage(v, 0, 0, tc.width, tc.height);
    const id = uid('c'); await idb.put('blobs', 'clip:' + id, f);
    const fresh = !seqOf() || !seqOf().scenes.length, s = ensureSeq();
    if (fresh) { const k = Math.min(1, 1920 / Math.max(W, H)); s.w = Math.round(W * k / 2) * 2; s.h = Math.round(H * k / 2) * 2; s.fps = 30; }
    const x = { id: uid('s'), clip: id, name: f.name, from: 0, dur: D, cd: D, fit: 'contain', thumb: tc.toDataURL('image/jpeg', 0.7) };
    s.scenes.push(x); V.sel = new Set([x.id]); clipOf(id); commit('영상 넣기');
    b.done(`영상 '${f.name}'을 클립 하나로 넣었어요 (${D.toFixed(1)}초).`);
  } catch (e) { b.done(e.message || '영상을 넣지 못했어요.', 'err'); }
  finally { URL.revokeObjectURL(url); }
}
// 영상은 클립 하나로, 움짤 파일은 장면들로 넣어요. frames = true면 영상도 장면들로 풀어요 (긴 쪽 1280까지, 최대 600장)
export async function clipToScenes(f, frames) {
  const anim = /^image\//.test(f.type) || /\.(gif|webp)$/i.test(f.name), gif = /gif/i.test(f.type) || /\.gif$/i.test(f.name);
  if (!frames && !anim) return addClip(f);
  const b = busy('파일에서 장면을 꺼내는 중이에요.'), pics = []; let fps = 12, durs = null, left = 0;
  const grab = (src, w, hh) => { const k = Math.min(1, 1280 / Math.max(w, hh)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(hh * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c; };
  try {
    if (anim) {   // 움짤: 장마다 머무는 시간을 그대로 지켜요 (마지막 장 1초 멈춤 같은 맛이 살아요)
      if (!window.ImageDecoder) throw new Error('이 브라우저는 움짤 파일을 장면으로 풀 수 없어요');
      const dec = new ImageDecoder({ data: await f.arrayBuffer(), type: f.type || (gif ? 'image/gif' : 'image/webp') }); await dec.tracks.ready; try { await dec.completed; } catch (_) { /* 끝까지 못 읽어도 읽은 데까지 써요 */ }
      const all = dec.tracks.selectedTrack ? dec.tracks.selectedTrack.frameCount : 1;
      if (all < 2) { dec.close(); b.done(); return addStill(f); }   // 한 장뿐이면 보통 그림처럼 넣어요
      const n = Math.min(600, all); left = all - n; durs = [];
      for (let i = 0; i < n; i++) { const r = await dec.decode({ frameIndex: i }); pics.push(grab(r.image, r.image.displayWidth, r.image.displayHeight)); durs.push(frameDur(r.image.duration, gif)); r.image.close(); b.set(`파일에서 장면을 꺼내는 중이에요. ${i + 1} / ${n}`); }
      dec.close();
    } else {
      const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(f); await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('이 영상은 열 수 없어요')); });
      fps = Math.min(30, (seqOf() && seqOf().scenes.length ? seqOf().fps : 24)); const n = Math.min(600, Math.max(1, Math.floor(v.duration * fps)));
      for (let i = 0; i < n; i++) { v.currentTime = (i + 0.5) / fps; await new Promise(res => { v.onseeked = res; }); pics.push(grab(v, v.videoWidth, v.videoHeight)); b.set(`파일에서 장면을 꺼내는 중이에요. ${i + 1} / ${n}`); }
      URL.revokeObjectURL(v.src);
    }
    const name = f.name.replace(/\.[a-z0-9]+$/i, ''), n = await addFramesTo('영상 장면/' + name, pics, durs || fps, name, (i, t) => b.set(`장면을 보관함에 넣는 중이에요. ${i} / ${t}`));
    b.done(`장면 ${n}개를 넣었어요.` + (left ? ` 장이 너무 많아서 뒤의 ${left}장은 넣지 않았어요.` : ''));
  } catch (e) { b.done(e.message || '파일을 읽지 못했어요.', 'err'); }
}
// 움직이지 않는 그림 파일(한 장짜리 WebP·GIF 등)은 보관함에 그대로 넣고 보통 길이의 장면 하나로
async function addStill(f) {
  const { made, failed } = await importItems([{ file: f, dir: '' }]);
  if (!made.length) { toast(`'${failed[0] || f.name}'은 열 수 없는 그림이에요.`, 'err'); return 0; }
  return addScenes(made.map(m => m.id), 0, '장면 넣기');
}
// 고른 장면마다 다음 장면과의 사이에 중간 장면 하나를 그려 넣어요 (길이는 반씩 나눠 전체 길이는 그대로)
async function interp() {
  const s = seqOf(), pairs = s.scenes.map((x, i) => [x, s.scenes[i + 1]]).filter(([x, y]) => V.sel.has(x.id) && y && !x.clip && !y.clip && y.mediaId !== x.mediaId);
  if (!pairs.length) { toast('다음 장면이 있는 장면을 골라 주세요.', 'err'); return; }
  if (!await ensurePacks(['rife'])) return;
  try {
    await runJob(`AI 중간 장면 (${pairs.length}곳)`, async (job, say) => {
      say('모델을 불러오는 중'); await aiLoad('rife');
      const folder = ensureFolder('영상 장면/중간 장면');
      for (let i = 0; i < pairs.length; i++) {
        if (job.stop) throw new Error('stop'); say(`${i + 1} / ${pairs.length}번째 사이를 그리는 중`, i / pairs.length);
        const [x, y] = pairs[i], A = await ensureBitmap(x.mediaId), B = await ensureBitmap(y.mediaId), c = await legacyAi().riRun(A, B, 0.5, A.width, A.height);
        const m = await addMedia(new File([await new Promise(r => c.toBlob(r, 'image/png'))], `중간 ${Date.now().toString(36)}.png`, { type: 'image/png' }), folder);
        x.dur /= 2; s.scenes.splice(s.scenes.indexOf(x) + 1, 0, { id: uid('s'), mediaId: m.id, dur: x.dur, fit: x.fit }); await ensureBitmap(m.id);
      }
    });
    commit('AI 중간 장면'); toast(`중간 장면 ${pairs.length}개를 넣었어요.`);
  } catch (e) { toast('중간 장면을 만들지 못했어요. ' + (e.message || ''), 'err'); }
}

export const seek = t => { V.t = t; emit(); };   // 재생 막대를 옮겨요
export const view = () => ({ t: V.t, sel: [...V.sel], pps: V.pps, playing: V.playing, rate: V.rate });   // 시험용: 지금 시각·고른 장면·시간 막대 크기
// 장면의 화면 움직임(다가가기·흐르기)을 같은 모양의 움직임 점 두 개로 바꿔요. 나눌 때 움직임이 이어지게 쓰여요
function movesToKeys(x) {
  if ((x.keys && x.keys.length) || !x.move) return;
  const a = (x.moveAmt ?? 12) / 100, z = 100 * (1 + a), m = a * 50;
  const P = { in: [[100, 0, 0], [z, 0, 0]], out: [[z, 0, 0], [100, 0, 0]], left: [[z, m, 0], [z, -m, 0]], right: [[z, -m, 0], [z, m, 0]], up: [[z, 0, m], [z, 0, -m]], down: [[z, 0, -m], [z, 0, m]] }[x.move];
  if (!P) return;
  x.keys = P.map(([zoom, kx, ky], i) => ({ t: i ? x.dur : 0, zoom, x: kx, y: ky })); delete x.move; delete x.moveAmt;
}
// 장면을 d1초에서 둘로: 뒤 조각은 앞 조각이 끝난 모습에서 그대로 이어서 움직여요 (처음부터 다시 시작하지 않게)
// 점은 같은 곡선을 쓰도록 나눠 가져요. 앞 조각은 다음 점 하나를, 뒤 조각은 바로 앞 점 하나를 장면 밖에 남겨요
function splitKeys(x, y, d1) {
  const K = keysOf(x); if (!K.length) return;
  const base = { zoom: 100, x: 0, y: 0 }, next = K.find(q => q.t > d1 + 1e-6), sh = K.map(q => ({ ...q, t: +(q.t - d1).toFixed(4) }));
  x.keys = [...K.filter(q => q.t <= d1 + 1e-6), ...(next ? [next] : [])].map(q => ({ ...q }));
  const before = sh.filter(q => q.t < -1e-6), anchor = before.length ? before[before.length - 1] : { t: -d1, ...base };
  for (const k of ['zoom', 'x', 'y']) if (anchor[k] == null) anchor[k] = +valAt(base[k], K, anchor.t + d1, k).toFixed(3);
  y.keys = [anchor, ...sh.filter(q => q.t >= -1e-6)];
}
function splitAt(t) {
  const s = seqOf(); if (!s) return false; let a = 0;
  for (const x of s.scenes) {
    if (t < a + x.dur) {
      const d1 = +(t - a).toFixed(3); if (d1 < 0.05 || x.dur - d1 < 0.05) { toast('장면 경계와 너무 가까워서 나누지 않았어요.'); return false; }
      movesToKeys(x);
      const i = s.scenes.indexOf(x), y = { ...JSON.parse(JSON.stringify(x)), id: uid('s'), dur: +(x.dur - d1).toFixed(3), fade: 0 }; delete y.trans;
      splitKeys(x, y, d1); if (x.clip) y.from = +((x.from || 0) + d1).toFixed(3);
      x.dur = d1; s.scenes.splice(i + 1, 0, y); V.sel = new Set([y.id]); commit('장면 나누기'); return true;
    }
    a += x.dur;
  }
  return false;
}
export function registerVideoCmds() {
  const inRoom = () => !!cv, has = () => inRoom() && !!seqOf() && V.sel.size > 0, any = () => inRoom() && !!seqOf() && seqOf().scenes.length > 0;
  // Space·화살표 키는 고르는 칸(목록·슬라이더)을 만지는 중이면 그 칸에 양보해요
  const noForm = () => { const a = document.activeElement; return !(a && (a.tagName === 'SELECT' || (a.tagName === 'INPUT' && a.type === 'range'))); }, keyOk = () => any() && noForm();
  const shift = d => { const s = seqOf(), ids = s.scenes.filter(x => V.sel.has(x.id)); (d < 0 ? ids : ids.reverse()).forEach(x => { const i = s.scenes.indexOf(x), j = i + d; if (j >= 0 && j < s.scenes.length && !V.sel.has(s.scenes[j].id)) { s.scenes.splice(i, 1); s.scenes.splice(j, 0, x); } }); commit('장면 옮기기'); };
  const step = n => { const s = seqOf(), f = fpsOf(s); seekTo(clamp((Math.floor(V.t * f + 1e-6) + n) / f, 0, lastFrameT(s))); };
  const cutTo = d => { const s = seqOf(), st = startsOf(s); seekTo(d > 0 ? (st.find(v => v > V.t + 1e-3) ?? total(s)) : ([...st].reverse().find(v => v < V.t - 1e-3) ?? 0)); };
  // J·K·L: 거꾸로 감기·멈춤·빨리 감기. 같은 쪽을 또 누르면 2배, 4배로 빨라져요
  // (J·K·L과 크게·작게 보기는 메뉴가 길어지지 않게 명령 찾기·단축키·단추로만 둬요)
  const shuttle = d => { if (!d) { if (V.playing) play(false); return; } if (V.playing && Math.sign(V.rate) === d) { V.rate = d * Math.min(4, Math.abs(V.rate) * 2); syncAudio(seqOf(), true); emit(); } else play(true, d); };
  addCmd({ id: 'video.addOver', title: '보관함에서 고른 그림을 장면 위에 얹기', menu: '영상', words: '로고 스티커 워터마크 오버레이', enabled: () => picked.size > 0 && !!seqOf() && seqOf().scenes.length > 0, run: () => { const s = seqOf(); [...picked].forEach(id => { (s.overs || (s.overs = [])).push({ id: uid('o'), mediaId: id, t0: +V.t.toFixed(2), dur: 2, x: 50, y: 50, size: 30, opacity: 1 }); ensureBitmap(id); }); commit('그림 얹기'); } });
  addCmd({ id: 'video.addText', title: '지금 시각에 글자 얹기', menu: '영상', keys: 'T', words: '자막 스티커 타이틀 텍스트', enabled: () => !!seqOf() && seqOf().scenes.length > 0, run: () => { const s = seqOf(), id = uid('o'); (s.overs || (s.overs = [])).push({ id, text: '글자를 적어 주세요', color: '#ffffff', sc: '#000000', sw: 12, t0: +V.t.toFixed(2), dur: Math.min(3, Math.max(0.5, total(s) - V.t)), x: 50, y: 50, size: 50, opacity: 1, ain: { n: 'bounceIn', d: 0.6 } }); if (cv) wantFocus = id; commit('글자 얹기'); } });
  addCmd({ id: 'video.addEmoji', title: '지금 시각에 이모지 얹기…', menu: '영상', words: '스티커 하트 emoji', enabled: () => !!seqOf() && seqOf().scenes.length > 0, run: () => { const d = dialog({ title: '이모지 얹기', body: h('div.emoji-grid', null, fxLib().EMOJIS.map(em => h('button.emoji', { 'aria-label': em, onclick: () => { const s = seqOf(); (s.overs || (s.overs = [])).push({ id: uid('o'), text: em, color: '#ffffff', sw: 0, bold: false, t0: +V.t.toFixed(2), dur: Math.min(3, Math.max(0.5, total(s) - V.t)), x: 50, y: 40, size: 18, opacity: 1, ain: { n: 'bounceIn', d: 0.6 }, aloop: { n: 'pulse', d: 1.2 } }); commit('이모지 얹기'); d.close(); } }, em))), buttons: [{ label: '닫기' }] }); } });
  addCmd({ id: 'video.addPicked', title: '보관함에서 고른 그림을 장면으로', menu: '영상', enabled: () => picked.size > 0, run: () => { const n = addScenes([...picked]); if (n) toast(`장면 ${n}개를 넣었어요.`); } });
  addCmd({ id: 'video.export', title: '영상 내보내기…', menu: '영상', keys: 'Ctrl+E', words: 'mp4 gif webp 저장 export', enabled: () => !!seqOf() && seqOf().scenes.length > 0, run: exportDialog });
  addCmd({ id: 'video.play', title: '재생·멈춤', menu: '영상', group: 'play', keys: 'Space', enabled: () => inRoom() && !!seqOf() && noForm(), run: () => play(!V.playing) });
  addCmd({ id: 'video.home', title: '처음으로', menu: '영상', group: 'play', keys: 'Home', enabled: keyOk, run: () => seekTo(0) });
  addCmd({ id: 'video.end', title: '끝으로 (마지막 장)', menu: '영상', group: 'play', keys: 'End', enabled: keyOk, run: () => seekTo(lastFrameT(seqOf())) });
  addCmd({ id: 'video.stepBack', title: '한 장 뒤로', menu: '영상', group: 'play', keys: 'ArrowLeft', words: '프레임 이전', enabled: keyOk, run: () => step(-1) });
  addCmd({ id: 'video.stepFwd', title: '한 장 앞으로', menu: '영상', group: 'play', keys: 'ArrowRight', words: '프레임 다음', enabled: keyOk, run: () => step(1) });
  addCmd({ id: 'video.stepBack5', title: '다섯 장 뒤로', menu: null, keys: 'Shift+ArrowLeft', words: '프레임 5', enabled: keyOk, run: () => step(-5) });
  addCmd({ id: 'video.stepFwd5', title: '다섯 장 앞으로', menu: null, keys: 'Shift+ArrowRight', words: '프레임 5', enabled: keyOk, run: () => step(5) });
  addCmd({ id: 'video.prevCut', title: '앞 장면 경계로', menu: '영상', group: 'play', keys: 'ArrowUp', words: '이전 장면 처음', enabled: keyOk, run: () => cutTo(-1) });
  addCmd({ id: 'video.nextCut', title: '다음 장면 경계로', menu: '영상', group: 'play', keys: 'ArrowDown', words: '다음 장면 처음', enabled: keyOk, run: () => cutTo(1) });
  addCmd({ id: 'video.shuttleBack', title: '거꾸로 감기 (또 누르면 더 빨리)', menu: null, keys: 'J', words: '되감기 jkl', enabled: any, run: () => shuttle(-1) });
  addCmd({ id: 'video.shuttleStop', title: '멈추기', menu: null, keys: 'K', words: 'jkl 정지', enabled: any, run: () => shuttle(0) });
  addCmd({ id: 'video.shuttleFwd', title: '빨리 감기 (또 누르면 더 빨리)', menu: null, keys: 'L', words: '재생 jkl 2배', enabled: any, run: () => shuttle(1) });
  addCmd({ id: 'video.zoomIn', title: '시간 막대 크게 보기', menu: null, keys: '=', words: '확대 타임라인', enabled: any, run: () => zoomTo(V.pps * 1.5) });
  addCmd({ id: 'video.zoomOut', title: '시간 막대 작게 보기', menu: null, keys: '-', words: '축소 타임라인', enabled: any, run: () => zoomTo(V.pps / 1.5) });
  addCmd({ id: 'video.zoomFit', title: '시간 막대 전체 보기', menu: '영상', group: 'view', keys: '\\', words: '맞추기 타임라인', enabled: any, run: () => { zoomTo(fitPps()); if (UI) UI.strip.scrollLeft = 0; } });
  addCmd({ id: 'video.selectAll', title: '장면 모두 고르기', menu: '영상', group: 'scene', keys: 'Ctrl+A', enabled: any, run: () => { V.sel = new Set(seqOf().scenes.map(x => x.id)); emit(); } });
  addCmd({ id: 'video.deselect', title: '장면 고르기 풀기', menu: '영상', group: 'scene', keys: 'Escape', enabled: () => inRoom() && V.sel.size > 0, run: () => { V.sel = new Set(); emit(); } });
  addCmd({ id: 'video.left', title: '장면을 앞으로', menu: '영상', group: 'scene', enabled: has, run: () => shift(-1) });
  addCmd({ id: 'video.right', title: '장면을 뒤로', menu: '영상', group: 'scene', enabled: has, run: () => shift(1) });
  addCmd({ id: 'video.split', title: '지금 시각에서 장면 나누기', menu: '영상', group: 'scene', keys: 'Ctrl+B', words: '자르기 컷 split 8.x ctrl+k', enabled: () => { const s = seqOf(); return !!s && V.t > 0.05 && V.t < total(s) - 0.05; }, run: () => splitAt(V.t) });
  addCmd({ id: 'video.dup', title: '장면 복제', menu: '영상', group: 'scene', keys: 'Ctrl+D', enabled: has, run: () => { const s = seqOf(), made = []; [...s.scenes].forEach(x => { if (!V.sel.has(x.id)) return; const y = { ...JSON.parse(JSON.stringify(x)), id: uid('s') }; s.scenes.splice(s.scenes.indexOf(x) + 1, 0, y); made.push(y.id); }); V.sel = new Set(made); commit(made.length > 1 ? `장면 ${made.length}개 복제` : '장면 복제'); } });   // 움직임 점까지 따로 복사해요 (복제본을 고쳐도 원본은 그대로)
  addCmd({ id: 'video.delete', title: '장면 지우기', menu: '영상', group: 'scene', enabled: has, run: () => { const s = seqOf(); s.scenes = s.scenes.filter(x => !V.sel.has(x.id)); V.sel.clear(); commit('장면 지우기'); } });
  addCmd({ id: 'video.frame', title: '지금 화면을 PNG로 저장', menu: '영상', group: 'out', enabled: () => !!seqOf() && seqOf().scenes.length > 0, run: async () => { const s = seqOf(), c = document.createElement('canvas'); c.width = s.w; c.height = s.h; renderSeq(c.getContext('2d'), s, V.t, s.w, s.h); const name = `${outName(s)} ${V.t.toFixed(2)}초.png`; if (await download(await canvasBlob(c, 'image/png'), name)) toast(`'${name}'로 저장했어요.`); } });
  addCmd({ id: 'video.import', title: '영상·움짤 파일 불러오기… (영상은 클립 하나로)', menu: '영상', group: 'in', words: 'mp4 gif webp 불러오기 클립', run: () => importClip() });
  addCmd({ id: 'video.importFrames', title: '영상을 한 장씩 장면으로 풀어 불러오기…', menu: '영상', group: 'in', words: 'mp4 프레임 움짤처럼 장면 나누기', run: () => importClip(true) });
  addCmd({ id: 'video.audio', title: '소리 파일 넣기…', menu: '영상', group: 'in', words: '음악 배경음 더빙 mp3 wav', run: () => { const i = h('input', { type: 'file', accept: 'audio/*' }); i.onchange = async () => { const f = i.files[0]; if (!f) return; const s = ensureSeq(), id = uid('a'); await idb.put('blobs', 'aud:' + id, f); ownTracks(s).push({ id, name: f.name, vol: 1, t0: ownTracks(s).length ? +V.t.toFixed(2) : 0, from: 0 }); commit('소리 넣기'); toast(`'${f.name}'을 넣었어요. 재생하면 같이 들려요.`); }; i.click(); } });
  addCmd({ id: 'video.interp', title: 'AI 중간 장면 넣기', menu: '영상', group: 'scene', words: '보간 부드럽게 rife', enabled: has, run: interp });
  addEventListener('keydown', e => {
    if (!cv || document.querySelector('.dlg-back, #modalRoot .modal-bg')) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyM') { stop(); run('video.export'); return; }   // 8.x의 내보내기 키도 그대로 받아요
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && keyOf('video.play') === 'Space') { stop(); if (seqOf()) play(!V.playing); }
    else if (e.key === 'Delete' && V.sel.size) { stop(); run('video.delete'); }
    else if (e.key === '+' && !e.ctrlKey && !e.metaKey && !e.altKey) { stop(); run('video.zoomIn'); }
  }, true);
}
