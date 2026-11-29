// 이미지 작업실: 그림판에 레이어를 올리고, 옮기고, 고르고, 고쳐요.
import { PAINT_TOOLS, SHAPES, COVERS, COVER_SHAPES, COVER_HINT, paintDown, paintOpt, setPaint, drawPaintDraft } from './paint.js';
import { h, icon, clamp, drag } from '../ui/dom.js';
import { state, commit, emit, tick, canvasOf, layerOf, newCanvas, addLayer, addMedia, uid, ensureBitmap, history, jump, held, setRoomUndo, mediaBlob, canRedo, redo } from '../core/store.js';
import { settings } from '../core/settings.js';
import { importItems } from '../core/library.js';
import { fromDrop, isImage } from '../core/files.js';
import { sel, selFor, selRect, selEllipse, selPoly, selWand, selMagic, selNone, selAll, selInvert, selGrow, selBounds, selUndo, selRedo, selUndoAt, selRedoAt, selSoft, selShift } from '../core/select.js';
import { addCmd, run, keyName, keysOf } from '../core/cmd.js';
import { toast, showMenu, confirmBox, dialog } from '../ui/overlay.js';

export const view = { tool: 'move', zoom: 1, ox: 0, oy: 0, fitted: null, space: false, mouse: null, draft: null };
let cv = null, ctx = null, wrap = null, checker = null, ring = null;

const TOOLS = [
  { id: 'move', title: '옮기기', key: 'V', icon: 'move', hint: '레이어를 끌어 옮겨요. 모서리 점은 크기, 위쪽 동그라미는 돌리기예요. Ctrl을 누르고 누르면 겹친 아래 레이어가 골라지고, 화살표 키로는 1px씩(Shift는 10px) 움직여요.' },
  { id: 'rect', title: '사각형으로 고르기', key: 'M', icon: 'selRect', sel: 1, hint: '끌어서 사각형으로 골라요. Shift를 누르면 더하고, Alt를 누르면 빼요.' },
  { id: 'ellipse', title: '타원으로 고르기', key: 'E', icon: 'selEllipse', sel: 1, hint: '끌어서 타원으로 골라요. Shift를 누르면 더하고, Alt를 누르면 빼요.' },
  { id: 'lasso', title: '올가미', key: 'L', icon: 'lasso', sel: 1, hint: '원하는 모양을 따라 그리면 그 안이 골라져요. Shift를 누르면 더하고, Alt를 누르면 빼요.' },
  { id: 'wand', title: '비슷한 색 고르기', key: 'W', icon: 'wand', sel: 1, hint: '누른 곳과 비슷한 색이 이어진 곳을 골라요. 위의 허용 범위로 넓이를 정해요.' },
  { id: 'magic', title: '마법 붓', key: 'B', icon: 'magic', sel: 1, hint: '펜처럼 그으면 그 둘레의 비슷한 곳을 선(경계)까지 골라요. Shift를 누르면 더하고, Alt를 누르면 빼요.' },
  { id: 'sam', title: 'AI로 고르기', key: 'A', icon: 'aiSel', sel: 1, hint: '고르고 싶은 것을 누르면 AI가 외곽선을 따요. Shift를 누르고 누르면 같은 것에 점을 더하고, Alt를 누르고 누르면 그 자리는 빼요. 끌면 그 상자 안에서 찾아요.' },
  ...PAINT_TOOLS,
  { id: 'hand', title: '화면 옮기기', key: 'H', icon: 'hand', hint: '끌어서 화면을 옮겨요. 다른 도구를 쓰는 중에도 Space를 누르고 끌면 돼요.' },
  { id: 'zoom', title: '확대', key: 'Z', icon: 'zoom', hint: '눌러서 확대, Alt를 누르고 눌러서 축소해요. 마우스 휠로도 돼요.' },
];
const toolOf = () => TOOLS.find(t => t.id === view.tool) || TOOLS[0];
const opt = (k, d) => { const o = settings.get('selOpt') || {}; return o[k] === undefined ? d : o[k]; };
const setOpt = (k, v) => settings.set('selOpt', { ...(settings.get('selOpt') || {}), [k]: v });

// ---- 좌표 ----
const toDoc = (px, py) => ({ x: (px - view.ox) / view.zoom, y: (py - view.oy) / view.zoom });
const mediaOf = l => state.project.media.find(m => m.id === l.mediaId);
function layerSize(l) { const m = mediaOf(l); return m ? { w: m.w * l.scale, h: m.h * l.scale } : { w: 0, h: 0 }; }
function toLocal(l, p) {
  const s = layerSize(l), cx = l.x + s.w / 2, cy = l.y + s.h / 2, a = -l.rot * Math.PI / 180;
  const dx = p.x - cx, dy = p.y - cy;
  return { x: dx * Math.cos(a) - dy * Math.sin(a) + s.w / 2, y: dx * Math.sin(a) + dy * Math.cos(a) + s.h / 2, w: s.w, h: s.h };
}
const inBox = (l, p) => { const q = toLocal(l, p); return q.x >= 0 && q.y >= 0 && q.x <= q.w && q.y <= q.h ? q : null; };
// 누른 자리가 그 레이어에서 실제로 그려진 곳인지: 붓·흰칠 레이어처럼 거의 투명한 레이어는 비친 곳을 지나 아래 그림이 골라져요.
// 화면에서 몇 px 둘레까지 봐서 가는 선도 잘 잡혀요. 글자 레이어는 글자 사이도 그 레이어예요
let probe = null;
function solidAt(l, q) {
  const bmp = state.bitmaps.get(l.mediaId); if (l.text || !bmp || !q.w || !q.h) return true;   // 그림을 아직 못 읽었으면 상자로만
  const kx = bmp.width / q.w, ky = bmp.height / q.h, r = Math.max(1, Math.min(24, Math.round((l.paint ? 5 : 8) / view.zoom * kx))), S = r * 2 + 1;
  if (!probe) { probe = document.createElement('canvas'); probe.width = probe.height = 49; }
  const g = probe.getContext('2d', { willReadFrequently: true }), bx = (l.flipX ? q.w - q.x : q.x) * kx, by = (l.flipY ? q.h - q.y : q.y) * ky;
  g.clearRect(0, 0, S, S); g.drawImage(l.maskId ? masked(l, bmp) : bmp, Math.round(bx) - r, Math.round(by) - r, S, S, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data; let m = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > m) m = d[i];
  return m * (l.opacity == null ? 1 : l.opacity) >= 10;
}
function hit(c, p) {
  for (let i = c.layers.length - 1; i >= 0; i--) {
    const l = c.layers[i]; if (!l.visible || l.locked) continue;
    const q = inBox(l, p); if (q && solidAt(l, q)) return l;
  }
  return null;
}
// Ctrl을 누르고 누르기: 그 자리에 겹친 레이어 가운데 지금 고른 것의 바로 아래 것 (맨 아래 다음은 다시 맨 위)
function hitBelow(c, p) {
  const all = c.layers.filter(l => l.visible && !l.locked && inBox(l, p)).reverse(); if (!all.length) return null;
  return all[(all.findIndex(l => l.id === state.project.sel) + 1) % all.length];
}
// AI 그림 도구가 다룰 레이어: 붓 자국·흰칠 레이어가 골라져 있으면 그 아래의 그림 레이어 (자동 흰칠·선화 따위가 빈 레이어를 보지 않게)
// 아무것도 안 골랐어도 그림 레이어가 하나뿐이면 그 그림이에요 (8.x처럼 탭마다 그림 한 장인 흐름)
export function picLayer() {
  const c = canvasOf(), l = layerOf(), pic = x => !x.paint && !x.cover && !x.text && x.visible; if (!c) return l;
  if (!l) { const ps = c.layers.filter(pic); return ps.length === 1 ? ps[0] : null; }
  if (!(l.paint || l.cover)) return l;
  const i = c.layers.indexOf(l);
  return [...c.layers.slice(0, i)].reverse().find(pic) || c.layers.slice(i + 1).find(pic) || l;
}
function cornerHit(l, p) {
  const q = toLocal(l, p), r = 7 / view.zoom;
  for (const [cx, cy, n] of [[0, 0, 'nw'], [q.w, 0, 'ne'], [0, q.h, 'sw'], [q.w, q.h, 'se']]) if (Math.abs(q.x - cx) <= r && Math.abs(q.y - cy) <= r) return n;
  return null;
}

export function fit() {
  const c = canvasOf(); if (!c || !wrap) return;
  const W = wrap.clientWidth, H = wrap.clientHeight, pad = 48;
  view.zoom = clamp(Math.min((W - pad) / c.w, (H - pad) / c.h), 0.02, 32);
  view.ox = (W - c.w * view.zoom) / 2; view.oy = (H - c.h * view.zoom) / 2;
  view.fitted = c.id; draw();
}
export function zoomAt(f, px, py) {
  if (!wrap) return;
  if (px == null) { px = wrap.clientWidth / 2; py = wrap.clientHeight / 2; }
  const z = clamp(view.zoom * f, 0.02, 32), d = toDoc(px, py);
  view.zoom = z; view.ox = px - d.x * z; view.oy = py - d.y * z; draw(); tick();
}

// ---- 그리기 ----
// 보정 값(밝기·대비·채도·색조·흐림)은 레이어에 숫자로만 남겨 두고 그릴 때 입혀요. 원본 그림은 그대로예요.
export const ADJ = [['bright', '밝기', -100, 100], ['contrast', '대비', -100, 100], ['sat', '채도', -100, 100], ['hue', '색조', -180, 180], ['blur', '흐림', 0, 40]];
// 톤 보정: 어두운 곳·밝은 곳의 끝점, 중간 밝기, 색온도. 색 단계표를 만들어 필터로 입혀요.
export const TONE = [['exposure', '노출', -100, 100], ['hl', '밝은 곳', -100, 100], ['sh', '어두운 곳', -100, 100], ['black', '어두운 끝 조이기', 0, 100], ['white', '밝은 끝 조이기', 0, 100], ['gamma', '중간 밝기', -100, 100], ['temp', '색온도', -100, 100], ['tint', '색조 (초록–자주)', -100, 100], ['vib', '활기', -100, 100], ['sharp', '선명하게', 0, 100]];
const luts = new Map();
// 곡선: 밝기 0, 25, 50, 75, 100%인 곳이 각각 얼마나 밝아질지 다섯 점으로 정해요. 점 사이는 부드럽게 이어요.
export const CURVE0 = [0, 0.25, 0.5, 0.75, 1];
export function curveAt(cu, v) {
  if (!cu) return v;
  const t = Math.min(3.9999, Math.max(0, v * 4)), i = Math.floor(t), f = t - i, p0 = cu[Math.max(0, i - 1)], p1 = cu[i], p2 = cu[i + 1], p3 = cu[Math.min(4, i + 2)];
  return Math.min(1, Math.max(0, 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f)));
}
function lutOf(a) {
  const cu = a.curve && a.curve.length === 5 ? a.curve : null, key = [a.black | 0, a.white | 0, a.gamma | 0, a.temp | 0, a.exposure | 0, a.hl | 0, a.sh | 0, a.tint | 0, a.vib | 0, a.sharp | 0].join('_') + (cu ? '_c' + cu.map(v => Math.round(v * 100)).join('x') : ''); if (/^0(_0)*$/.test(key)) return '';
  if (luts.has(key)) return luts.get(key);
  let svg = document.getElementById('adjLuts');
  if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'adjLuts'; svg.setAttribute('width', 0); svg.setAttribute('height', 0); svg.style.position = 'absolute'; document.body.append(svg); }
  const lo = (a.black || 0) / 200, hi = 1 - (a.white || 0) / 200, ex = Math.pow(2, -(a.gamma || 0) / 100), t = (a.temp || 0) / 100;
  // 고급 보정: 노출(전체 빛의 양), 밝은 곳·어두운 곳만 따로, 색조(초록–자주), 활기, 선명하게
  const ev = Math.pow(2, (a.exposure || 0) / 50), hl = (a.hl || 0) / 100, sh = (a.sh || 0) / 100, ti = (a.tint || 0) / 100;
  const tone = v => { v = Math.min(1, Math.max(0, v * ev)); v = Math.pow(Math.min(1, Math.max(0, (v - lo) / Math.max(0.02, hi - lo))), ex); v += sh * 0.3 * (1 - v) * (1 - v) * Math.min(1, v * 8) + hl * 0.3 * v * v * Math.min(1, (1 - v) * 8); return curveAt(cu, Math.min(1, Math.max(0, v))); };
  const table = gain => Array.from({ length: 33 }, (_, i) => Math.min(1, Math.max(0, tone(i / 32) * gain)).toFixed(4)).join(' ');
  const id = 'lut' + key.replace(/-/g, 'm').replace(/[^\w]/g, ''), NS = 'http://www.w3.org/2000/svg', f = document.createElementNS(NS, 'filter'), ct = document.createElementNS(NS, 'feComponentTransfer');
  f.id = id; f.setAttribute('color-interpolation-filters', 'sRGB');
  for (const [ch, gain] of [['R', (1 + t * 0.18) * (1 + ti * 0.06)], ['G', 1 - ti * 0.14], ['B', (1 - t * 0.18) * (1 + ti * 0.06)]]) { const fn = document.createElementNS(NS, 'feFunc' + ch); fn.setAttribute('type', 'table'); fn.setAttribute('tableValues', table(gain)); ct.append(fn); }
  f.append(ct);
  if (a.vib) { const m = document.createElementNS(NS, 'feColorMatrix'); m.setAttribute('type', 'saturate'); m.setAttribute('values', String(Math.max(0, 1 + a.vib / 100 * 0.6))); f.append(m); }
  if (a.sharp) { const k = a.sharp / 100 * 0.8, cm = document.createElementNS(NS, 'feConvolveMatrix'); cm.setAttribute('order', '3'); cm.setAttribute('preserveAlpha', 'true'); cm.setAttribute('kernelMatrix', `0 ${-k} 0 ${-k} ${1 + 4 * k} ${-k} 0 ${-k} 0`); f.append(cm); }
  svg.append(f); luts.set(key, `url(#${id})`);
  return luts.get(key);
}
function filterOf(l) {
  const a = l.adj; if (!a) return 'none';
  const f = [], lut = lutOf(a); if (lut) f.push(lut);
  if (a.bright) f.push(`brightness(${1 + a.bright / 100})`);
  if (a.contrast) f.push(`contrast(${1 + a.contrast / 100})`);
  if (a.sat) f.push(`saturate(${1 + a.sat / 100})`);
  if (a.hue) f.push(`hue-rotate(${a.hue}deg)`);
  if (a.blur) f.push(`blur(${a.blur * l.scale}px)`);
  return f.join(' ') || 'none';
}
export function paint(g, c, only) {
  for (const l of c.layers) {
    if (!l.visible || (only && l.id !== only)) continue;
    const bmp = state.bitmaps.get(l.mediaId); if (!bmp) { ensureBitmap(l.mediaId); continue; }
    const s = layerSize(l);
    g.save(); g.globalAlpha = l.opacity; g.filter = filterOf(l); if (l.blend && !only) g.globalCompositeOperation = l.blend;
    g.translate(l.x + s.w / 2, l.y + s.h / 2); g.rotate(l.rot * Math.PI / 180);
    g.imageSmoothingQuality = 'high';
    if (l.flipX || l.flipY) g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
    g.drawImage(l.maskId ? masked(l, bmp) : bmp, -s.w / 2, -s.h / 2, s.w, s.h);
    g.restore();
  }
  // 전체 보정: 지금까지 그린 것(그림판 안쪽) 전체에 한 번 더 입혀요. 레이어를 하나만 볼 때는 안 입혀요
  const f = c.adj && !only ? filterOf({ adj: { ...c.adj, blur: 0 }, scale: 1 }) : 'none';
  if (f !== 'none') {
    const t = document.createElement('canvas'); t.width = g.canvas.width; t.height = g.canvas.height; t.getContext('2d').drawImage(g.canvas, 0, 0);
    g.save(); g.beginPath(); g.rect(0, 0, c.w, c.h); g.clip(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'copy'; g.filter = f; g.drawImage(t, 0, 0); g.restore();
  }
}
// 가림막: 레이어 그림과 같은 크기의 그림. 불투명한 곳만 레이어가 보여요. 원본 그림은 그대로예요.
const maskCache = new Map();
function masked(l, bmp) {
  const mb = state.bitmaps.get(l.maskId); if (!mb) { ensureBitmap(l.maskId).then(() => emit()); return bmp; }
  const key = l.mediaId + '|' + l.maskId; let c = maskCache.get(key);
  if (!c) { c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(mb, 0, 0, c.width, c.height); if (maskCache.size > 24) maskCache.clear(); maskCache.set(key, c); }
  return c;
}
// 레이어의 '보이는' 그림: 가림막이 있으면 가린 그림을 돌려줘요 (AI 도구가 가린 곳을 건드리지 않게)
// 고른 곳을 레이어 그림의 자리로 옮긴 마스크 (레이어 그림과 같은 크기)
export async function selInLayer(l) {
  const bmp = await ensureBitmap(l.mediaId), s = layerSize(l), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); g.scale(c.width / s.w, c.height / s.h); g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1); g.rotate(-l.rot * Math.PI / 180); g.translate(-(l.x + s.w / 2), -(l.y + s.h / 2)); g.drawImage(sel.cv, 0, 0); return c;
}
export async function layerPic(l) { const bmp = await ensureBitmap(l.mediaId); if (!l.maskId) return bmp; await ensureBitmap(l.maskId); return masked(l, bmp); }
async function maskFromSel(invert) {
  const l = layerOf(), bmp = await ensureBitmap(l.mediaId), s = layerSize(l), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); g.scale(c.width / s.w, c.height / s.h); g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1); g.rotate(-l.rot * Math.PI / 180); g.translate(-(l.x + s.w / 2), -(l.y + s.h / 2)); g.drawImage(selSoft(feather()), 0, 0);
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (invert) { g.globalCompositeOperation = 'source-out'; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); }
  if (l.maskId) { const old = await ensureBitmap(l.maskId); g.globalCompositeOperation = 'destination-in'; g.drawImage(old, 0, 0, c.width, c.height); }   // 이미 가린 곳은 계속 가려요
  const m = await addMedia(new File([await toBlob(c)], `${l.name} 가림막.png`, { type: 'image/png' }), null, { hidden: true });
  await ensureBitmap(m.id); l.maskId = m.id; selNone(); commit(invert ? '고른 곳 가리기' : '고른 곳만 보이기');
}
// 그림판을 한 장으로 합친 캔버스 (only = 그 레이어만)
export async function flatten(c, only) {
  await Promise.all(c.layers.map(l => ensureBitmap(l.mediaId)));
  const t = document.createElement('canvas'); t.width = c.w; t.height = c.h;
  paint(t.getContext('2d'), c, only); return t;
}
// 안내선: 그림판에 세로(v)·가로(h) 선을 두고, 레이어를 옮길 때 가까우면 달라붙어요. 내보낼 때는 안 나와요
function drawLines(g) {
  const c = canvasOf(), L = c && c.lines; if (!L || settings.get('guides') === false) return;
  g.save(); g.lineWidth = 1 / view.zoom; g.strokeStyle = '#19c3d6'; g.beginPath();
  for (const x of L.v || []) { g.moveTo(x, 0); g.lineTo(x, c.h); } for (const y of L.h || []) { g.moveTo(0, y); g.lineTo(c.w, y); }
  g.stroke(); g.restore();
}
function snap(l, x, y) {
  const c = canvasOf(), s = layerSize(l), lim = 6 / view.zoom, L = (settings.get('guides') !== false && c.lines) || {};
  const near = (pos, size, marks) => { let best = null; for (const m of marks) for (const off of [0, size / 2, size]) { const d = m - (pos + off); if (Math.abs(d) <= lim && (best === null || Math.abs(d) < Math.abs(best))) best = d; } return best === null ? pos : pos + best; };
  return { x: Math.round(near(x, s.w, [0, c.w / 2, c.w, ...(L.v || [])])), y: Math.round(near(y, s.h, [0, c.h / 2, c.h, ...(L.h || [])])) };
}
// 자: 그림판 위쪽과 왼쪽에 픽셀 눈금을 보여요
function drawRulers(W, H) {
  const c = canvasOf(); if (!c || !settings.get('rulers')) return;
  const css = getComputedStyle(document.documentElement), R = 16, step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find(v => v * view.zoom >= 56) || 10000;
  ctx.save(); ctx.fillStyle = css.getPropertyValue('--strip'); ctx.fillRect(0, 0, W, R); ctx.fillRect(0, 0, R, H);
  ctx.strokeStyle = css.getPropertyValue('--faint'); ctx.fillStyle = css.getPropertyValue('--dim'); ctx.font = '9px sans-serif'; ctx.lineWidth = 1; ctx.beginPath();
  for (let v = Math.floor(-view.ox / view.zoom / step) * step; v * view.zoom + view.ox < W; v += step) { const x = Math.round(v * view.zoom + view.ox) + 0.5; if (x < R) continue; ctx.moveTo(x, R - 6); ctx.lineTo(x, R); ctx.fillText(String(v), x + 2, 9); }
  for (let v = Math.floor(-view.oy / view.zoom / step) * step; v * view.zoom + view.oy < H; v += step) { const y = Math.round(v * view.zoom + view.oy) + 0.5; if (y < R) continue; ctx.moveTo(R - 6, y); ctx.lineTo(R, y); ctx.save(); ctx.translate(9, y + 2); ctx.rotate(-Math.PI / 2); ctx.fillText(String(v), -ctx.measureText(String(v)).width, 0); ctx.restore(); }
  ctx.stroke(); ctx.fillStyle = css.getPropertyValue('--strip'); ctx.fillRect(0, 0, R, R); ctx.restore();
}
function guides(g) {
  const l = layerOf(); if (!l || !l.visible || toolOf().sel) return;
  const s = layerSize(l), px = 1 / view.zoom;
  g.save(); g.translate(l.x + s.w / 2, l.y + s.h / 2); g.rotate(l.rot * Math.PI / 180);
  g.lineWidth = px; g.strokeStyle = '#4b9fe8'; g.strokeRect(-s.w / 2, -s.h / 2, s.w, s.h);
  g.fillStyle = '#fff';
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const r = 3.5 * px; g.fillRect(x * s.w / 2 - r, y * s.h / 2 - r, r * 2, r * 2); g.strokeRect(x * s.w / 2 - r, y * s.h / 2 - r, r * 2, r * 2); }
  // 돌리기 손잡이: 위쪽 가운데의 동그라미
  g.beginPath(); g.moveTo(0, -s.h / 2); g.lineTo(0, -s.h / 2 - 22 * px); g.stroke(); g.beginPath(); g.arc(0, -s.h / 2 - 22 * px, 4.5 * px, 0, Math.PI * 2); g.fill(); g.stroke();
  g.restore();
}
// 고른 곳: 옅은 파랑으로 덮고 테두리를 그려요
let tintCv = null, tintRev = -1;
function tinted() {
  if (tintRev === sel.rev && tintCv) return tintCv;
  tintCv = document.createElement('canvas'); tintCv.width = sel.w; tintCv.height = sel.h;
  const g = tintCv.getContext('2d'); g.fillStyle = '#3d8ee6'; g.fillRect(0, 0, sel.w, sel.h); g.globalCompositeOperation = 'destination-in'; g.drawImage(sel.cv, 0, 0);
  tintRev = sel.rev; return tintCv;
}
function drawSel(dpr) {
  if (!sel.cv || !sel.any) return;
  if (!ring || ring.width !== cv.width || ring.height !== cv.height) { ring = document.createElement('canvas'); ring.width = cv.width; ring.height = cv.height; }
  const g = ring.getContext('2d'), k = dpr * view.zoom, put = (img, dx, dy) => { g.setTransform(k, 0, 0, k, dpr * (view.ox + dx), dpr * (view.oy + dy)); g.drawImage(img, 0, 0); };
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, ring.width, ring.height);
  for (const [dx, dy] of [[-1.2, 0], [1.2, 0], [0, -1.2], [0, 1.2]]) put(sel.cv, dx, dy);
  g.globalCompositeOperation = 'destination-out'; put(sel.cv, 0, 0);
  g.globalCompositeOperation = 'source-in'; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#eaf4ff'; g.fillRect(0, 0, ring.width, ring.height);
  g.globalCompositeOperation = 'destination-over'; g.globalAlpha = 0.25; put(tinted(), 0, 0);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(ring, 0, 0); ctx.restore();
}
function drawDraft(g) {
  if (view.draft && (view.draft.kind === 'shape' || view.draft.kind === 'cover')) return drawPaintDraft(g, view.draft);
  const d = view.draft; if (!d) return;
  g.save(); g.lineWidth = 1 / view.zoom; g.strokeStyle = '#eaf4ff'; g.setLineDash([4 / view.zoom, 3 / view.zoom]);
  const path = () => { g.beginPath(); d.pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); };
  if (d.kind === 'rect') g.strokeRect(d.x, d.y, d.w, d.h);
  else if (d.kind === 'ellipse') { g.beginPath(); g.ellipse(d.x + d.w / 2, d.y + d.h / 2, Math.abs(d.w / 2), Math.abs(d.h / 2), 0, 0, Math.PI * 2); g.stroke(); }
  else if (d.kind === 'lasso') { path(); g.stroke(); }
  else if (d.kind === 'magic') { g.setLineDash([]); g.lineCap = g.lineJoin = 'round'; g.lineWidth = d.size; g.strokeStyle = d.op === 'sub' ? 'rgba(224,112,95,.45)' : 'rgba(61,142,230,.45)'; path(); if (d.pts.length === 1) g.lineTo(d.pts[0].x + 0.01, d.pts[0].y); g.stroke(); }
  g.restore();
}
export function draw() {
  if (!cv) return;
  const dpr = devicePixelRatio || 1, W = wrap.clientWidth, H = wrap.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  const c = canvasOf(); if (!c) return;
  selFor(c);
  if (!checker) {
    const t = document.createElement('canvas'); t.width = t.height = 16; const g = t.getContext('2d');
    g.fillStyle = '#5a5a5a'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, 8, 8); g.fillRect(8, 8, 8, 8);
    checker = ctx.createPattern(t, 'repeat');
  }
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(view.ox + 2, view.oy + 3, c.w * view.zoom, c.h * view.zoom);
  ctx.fillStyle = checker; ctx.fillRect(view.ox, view.oy, c.w * view.zoom, c.h * view.zoom);
  ctx.save(); ctx.beginPath(); ctx.rect(view.ox, view.oy, c.w * view.zoom, c.h * view.zoom); ctx.clip();
  ctx.translate(view.ox, view.oy); ctx.scale(view.zoom, view.zoom);
  paint(ctx, c); ctx.restore();
  drawSel(dpr);
  ctx.save(); ctx.translate(view.ox, view.oy); ctx.scale(view.zoom, view.zoom); drawLines(ctx); guides(ctx); drawDraft(ctx); ctx.restore();
  drawRulers(cv.width / dpr, cv.height / dpr);
}

// ---- 파일 ----
// 그림판 쪽으로 넣기: 그림판이 없으면 첫 그림 크기로 만들고, toCanvas면 레이어로도 올려요
export async function importFiles(files, o) { return importList([...files].filter(isImage).map(file => ({ file, dir: '' })), o); }
export async function importList(items, { toCanvas = false, asNew = false } = {}) {
  if (!items.length) { toast('그림 파일(PNG, JPG, WebP 등)만 넣을 수 있어요.', 'err'); return; }
  const { made, failed } = await importItems(items);
  failed.forEach(n => toast(`'${n}'은 열 수 없는 그림이에요.`, 'err'));
  if (!made.length) return;
  if (asNew) made.slice(0, 12).forEach(m => addLayer(newCanvas(m.name.replace(/\.[a-z0-9]+$/i, ''), m.w, m.h), m));   // 그림마다 새 그림판(탭)으로
  else if (!canvasOf()) { const m = made[0]; addLayer(newCanvas(m.name.replace(/\.[a-z0-9]+$/i, ''), m.w, m.h), m); if (toCanvas) made.slice(1, 12).forEach(m => addLayer(canvasOf(), m)); }
  else if (toCanvas) made.slice(0, 12).forEach(m => addLayer(canvasOf(), m));
  commit(made.length > 1 ? `그림 ${made.length}장 넣기` : '그림 넣기');
}
function pickFiles() {
  const i = h('input', { type: 'file', accept: 'image/*', multiple: true });
  i.onchange = () => importFiles(i.files);
  i.click();
}
const toBlob = c => new Promise(r => c.toBlob(r, 'image/png'));
export async function exportPng() {
  const c = canvasOf(); if (!c) return;
  const blob = await toBlob(await flatten(c));
  const a = h('a', { href: URL.createObjectURL(blob), download: c.name + '.png' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`'${c.name}.png'로 내보냈어요.`);
}
// 여러 크기·형식으로 한 번에 내보내기
function exportSet() {
  const c = canvasOf(), O = { png: true, jpg: false, webp: false, sizes: '100, 50', q: 90, ...(settings.get('exportSet') || {}) };
  const chk = (k, label) => h('label.check', null, h('input', { type: 'checkbox', checked: !!O[k], onchange: e => { O[k] = e.target.checked; } }), label);
  const go = async () => {
    const fmts = [['png', 'image/png'], ['jpg', 'image/jpeg'], ['webp', 'image/webp']].filter(f => O[f[0]]), sizes = [...new Set(String(O.sizes).split(/[,\s]+/).map(Number).filter(v => v >= 1 && v <= 400))];
    if (!fmts.length || !sizes.length) { toast('형식과 크기를 하나 이상 골라 주세요.', 'err'); return false; }
    settings.set('exportSet', O);
    const flat = await flatten(c), files = [];
    for (const pct of sizes) {
      const w = Math.max(1, Math.round(c.w * pct / 100)), hh = Math.max(1, Math.round(c.h * pct / 100)), t = document.createElement('canvas'); t.width = w; t.height = hh; const g = t.getContext('2d'); g.imageSmoothingQuality = 'high';
      for (const [ext, type] of fmts) { g.clearRect(0, 0, w, hh); if (ext === 'jpg') { g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); } g.drawImage(flat, 0, 0, w, hh); files.push({ name: `${c.name}${sizes.length > 1 || pct !== 100 ? ` ${w}x${hh}` : ''}.${ext}`, blob: await new Promise(r => t.toBlob(r, type, O.q / 100)) }); }
    }
    const { saveFiles } = await import('../core/files.js'); await saveFiles(files, c.name + ' 묶음.zip'); toast(`그림 ${files.length}장을 내보냈어요.`);
  };
  dialog({ title: '여러 크기·형식으로 내보내기', body: h('div.vid-form', null,
    h('div.btn-row', null, chk('png', 'PNG'), chk('jpg', 'JPG'), chk('webp', 'WebP')),
    h('label.field', null, h('span.field-name.w', null, '크기 (%)'), h('input.text', { type: 'text', value: O.sizes, 'aria-label': '크기', oninput: e => { O.sizes = e.target.value; } })),
    h('label.field', null, h('span.field-name.w', null, '화질'), h('input.range', { type: 'range', min: 40, max: 100, value: O.q, 'aria-label': '화질', oninput: e => { O.q = +e.target.value; } })),
    h('p.dlg-text', null, `크기는 쉼표로 여러 개를 적어요. 100은 원래 크기(${c.w} × ${c.h})예요. 화질은 JPG와 WebP에만 쓰여요. JPG는 투명한 곳이 흰색이 돼요.`)),
    buttons: [{ label: '취소' }, { label: '내보내기', primary: true, run: () => { go(); } }] });
}
// 그림 파일(Blob)을 보관함에 넣고 레이어로 올려요. hidden이면 보관함 목록에는 안 보여요(레이어 전용)
export async function layerFromBlob(c, blob, name, { x = 0, y = 0, scale = 1, hidden = false, folder = null } = {}) {
  const m = await addMedia(new File([blob], name + '.png', { type: 'image/png' }), folder, hidden ? { hidden: true } : {});
  const l = addLayer(c, m); l.x = Math.round(x); l.y = Math.round(y); l.scale = scale; l.name = name;
  return l;
}

// ---- 고른 곳으로 하는 일 ----
// 고른 곳을 새 레이어로: 레이어를 골랐으면 그 레이어에서만, 아니면 보이는 그대로
// 섞는 법: 아래 레이어와 색을 어떻게 섞을지
export const BLENDS = [['', '보통'], ['multiply', '곱하기 (어둡게)'], ['screen', '스크린 (밝게)'], ['overlay', '오버레이'], ['soft-light', '부드러운 빛'], ['hard-light', '강한 빛'], ['darken', '어둡게만'], ['lighten', '밝게만'], ['color-dodge', '색 닷지'], ['color-burn', '색 번'], ['difference', '차이'], ['hue', '색조만'], ['saturation', '채도만'], ['color', '색만'], ['luminosity', '밝기만']];
// 고른 곳에 효과를 입힌 조각을 새 레이어로 올려요 (원본은 그대로). kind = blur | mosaic | fill
// 경계 흐림(px): 고른 곳으로 하는 일의 가장자리를 부드럽게. 0이면 딱 고른 곳만
const feather = () => +opt('feather', 0) || 0;
// 고른 곳의 네모를 경계 흐림만큼 넓혀요 (번진 가장자리가 잘리지 않게)
const softBounds = (c, f) => { const b = selBounds(); if (!b || !f) return b; const e = Math.ceil(f * 2.5), x = Math.max(0, b.x - e), y = Math.max(0, b.y - e); return { x, y, w: Math.min(c.w, b.x + b.w + e) - x, h: Math.min(c.h, b.y + b.h + e) - y }; };
async function selEffect(kind, color) {
  const c = canvasOf(), f = feather(), b = c && softBounds(c, f); if (!c || !b) return;
  const src = await flatten(c), t = document.createElement('canvas'); t.width = b.w; t.height = b.h; const g = t.getContext('2d'), size = Math.max(4, Math.round(Math.max(b.w, b.h) / (kind === 'mosaic' ? 18 : 28)));
  if (kind === 'fill') { g.fillStyle = color || '#ffffff'; g.fillRect(0, 0, b.w, b.h); }
  else if (kind === 'mosaic') { const sw = Math.max(1, Math.round(b.w / size)), sh = Math.max(1, Math.round(b.h / size)), sm = document.createElement('canvas'); sm.width = sw; sm.height = sh; sm.getContext('2d').drawImage(src, b.x, b.y, b.w, b.h, 0, 0, sw, sh); g.imageSmoothingEnabled = false; g.drawImage(sm, 0, 0, b.w, b.h); }
  else { g.filter = `blur(${size}px)`; g.drawImage(src, -b.x, -b.y); g.filter = 'none'; }
  g.globalCompositeOperation = 'destination-in'; g.drawImage(selSoft(f), -b.x, -b.y);
  const name = { blur: '흐리게', mosaic: '모자이크', fill: '색 채우기' }[kind];
  await layerFromBlob(c, await toBlob(t), name, { x: b.x, y: b.y }); commit('고른 곳 ' + name);
}
// 고른 곳의 네모로 그림판을 잘라요. 레이어는 그대로 두고 자리만 옮겨요(되돌릴 수 있어요)
function cropToSel() {
  const c = canvasOf(), b = selBounds(); if (!c || !b) return;
  c.layers.forEach(l => { l.x -= b.x; l.y -= b.y; }); if (c.lines) c.lines = { v: (c.lines.v || []).map(x => x - b.x), h: (c.lines.h || []).map(y => y - b.y) };
  c.w = b.w; c.h = b.h; selNone(); commit('고른 곳으로 자르기'); fit();
}
// 고른 곳의 그림 조각 (레이어를 골랐으면 그 레이어에서만, 아니면 보이는 그대로). 복사·새 레이어로가 같이 써요
async function selPiece(c) {
  const f = feather(), b = softBounds(c, f); if (!b) return null;
  const cur = layerOf(), src = await flatten(c, cur ? cur.id : null);
  const t = document.createElement('canvas'); t.width = b.w; t.height = b.h; const g = t.getContext('2d');
  g.drawImage(src, -b.x, -b.y); g.globalCompositeOperation = 'destination-in'; g.drawImage(selSoft(f), -b.x, -b.y);
  return { t, b, name: cur ? cur.name + ' 조각' : '고른 곳' };
}
async function selToLayer() {
  const c = canvasOf(), P = c && await selPiece(c); if (!P) return;
  await layerFromBlob(c, await toBlob(P.t), P.name, { x: P.b.x, y: P.b.y });
  commit('고른 곳을 새 레이어로');
}
// 고른 곳 지우기: 고른 레이어의 그림에서 그 자리만 투명하게. 원본 그림은 보관함에 그대로 남아요
async function selErase(label = '고른 곳 지우기') {
  const c = canvasOf(), l = layerOf(); if (!c || !sel.any) return;
  if (!l) { toast('지울 레이어를 먼저 골라 주세요.', 'err'); return; }
  if (l.locked) { toast('잠긴 레이어예요.', 'err'); return; }
  const m = mediaOf(l), bmp = await ensureBitmap(l.mediaId), s = layerSize(l);
  const t = document.createElement('canvas'); t.width = m.w; t.height = m.h; const g = t.getContext('2d');
  g.drawImage(bmp, 0, 0); g.globalCompositeOperation = 'destination-out';
  g.translate(m.w / 2, m.h / 2); g.scale(1 / l.scale, 1 / l.scale); g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1); g.rotate(-l.rot * Math.PI / 180); g.translate(-(l.x + s.w / 2), -(l.y + s.h / 2));
  g.drawImage(selSoft(feather()), 0, 0);
  const nm = await addMedia(new File([await toBlob(t)], m.name.replace(/\.[a-z0-9]+$/i, '') + ' 고침.png', { type: 'image/png' }), m.folder || null, { hidden: true });
  l.mediaId = nm.id; await ensureBitmap(nm.id);
  commit(label);
}

// ---- 화면 ----
export const imageRoom = {
  id: 'image', title: '이미지', icon: 'image',
  mount(el) {
    const tools = h('div.tools', { role: 'toolbar', 'aria-label': '도구' });
    const tabs = h('div.doc-tabs', { role: 'tablist' });
    const optbar = h('div.optbar');
    cv = h('canvas.viewport', { tabindex: '0', 'aria-label': '그림판' }); ctx = cv.getContext('2d'); checker = null;
    const empty = h('div.empty-room', null,
      h('h2', null, '그림을 여기에 끌어다 놓으세요'),
      h('p', null, '처음 넣은 그림 크기로 그림판이 만들어져요. 그 뒤에 넣는 그림은 보관함에 모이고, 보관함에서 두 번 누르면 레이어로 올라가요.'),
      h('button.btn.primary', { onclick: () => run('file.open') }, '그림 열기'));
    wrap = h('div.viewport-wrap', null, cv, empty);
    el.append(tools, h('div.doc', null, tabs, optbar, wrap));

    const ro = new ResizeObserver(() => { if (view.fitted !== (canvasOf() || {}).id) fit(); else draw(); });
    ro.observe(wrap);

    cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    cv.addEventListener('pointerdown', e => {
      const c = canvasOf(); if (!c) return;
      cv.focus();
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      const at = ev => toDoc(ev.clientX - r.left, ev.clientY - r.top);
      const pan = view.space || view.tool === 'hand' || e.button === 1;
      if (pan) { const ox = view.ox, oy = view.oy; cv.classList.add('grabbing'); return drag(e, ev => { view.ox = ox + ev.clientX - e.clientX; view.oy = oy + ev.clientY - e.clientY; draw(); }, () => cv.classList.remove('grabbing')); }
      if (e.button !== 0) return;
      if (view.tool === 'zoom') return zoomAt(e.altKey ? 1 / 1.5 : 1.5, sx, sy);
      const p = toDoc(sx, sy), tool = view.tool, op = e.altKey ? 'sub' : e.shiftKey ? 'add' : 'new';
      if (toolOf().sel) {
        selFor(c);
        if (tool === 'sam') {
          // 누르기 = 점 하나, 끌기 = 상자. Shift·Alt는 지금 고르던 것에 '이것'·'아님' 점을 더해요
          view.draft = { kind: 'rect', x: p.x, y: p.y, w: 0, h: 0 };
          return drag(e, ev => { const q = at(ev); Object.assign(view.draft, { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) }); draw(); }, () => {
            const d = view.draft; view.draft = null; draw();
            const isBox = d.w * view.zoom > 6 && d.h * view.zoom > 6;
            if (op === 'new' || isBox || !samPick || samPick.id !== c.id) samPick = { id: c.id, pts: [], box: null };
            if (isBox) samPick.box = [d.x, d.y, d.x + d.w, d.y + d.h]; else samPick.pts.push([p.x, p.y, op === 'sub' ? 0 : 1]);
            if (!samPick.pts.some(q => q[2] === 1) && !samPick.box) { samPick = null; return; }
            run('sel.sam');
          });
        }
        if (tool === 'wand') return flatten(c).then(img => selWand(op, img, p.x, p.y, opt('tol', 20), opt('contig', true)));
        if (tool === 'rect' || tool === 'ellipse') {
          view.draft = { kind: tool, x: p.x, y: p.y, w: 0, h: 0 };
          return drag(e, ev => { const q = at(ev); Object.assign(view.draft, { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) }); draw(); }, () => {
            const d = view.draft; view.draft = null;
            if (d.w < 2 / view.zoom && d.h < 2 / view.zoom) { if (op === 'new') selNone(); else draw(); return; }
            (tool === 'rect' ? selRect : selEllipse)(op, d.x, d.y, d.w, d.h);
          });
        }
        const size = tool === 'magic' ? opt('size', 28) / view.zoom : 0;
        view.draft = { kind: tool, pts: [p], size, op }; draw();
        return drag(e, ev => { const q = at(ev), last = view.draft.pts[view.draft.pts.length - 1]; if (Math.hypot(q.x - last.x, q.y - last.y) * view.zoom > 2) { view.draft.pts.push(q); draw(); } }, async () => {
          const d = view.draft; view.draft = null;
          if (tool === 'lasso') { if (d.pts.length > 2) selPoly(op, d.pts); else if (op === 'new') selNone(); else draw(); return; }
          selMagic(op, await flatten(c), d.pts, size, opt('spread', 35));
        });
      }
      if (PAINT_TOOLS.some(t => t.id === tool)) return paintDown(e, c, p, tool, { view, at, draw, drag, layerFromBlob, flatten });
      const cur = layerOf();
      if (cur && !cur.locked && tool === 'move') { const q = toLocal(cur, p), r = 8 / view.zoom;
        if (Math.abs(q.x - q.w / 2) <= r && Math.abs(q.y + 22 / view.zoom) <= r) {   // 돌리기 손잡이. Shift를 누르면 15도씩
          const s0 = layerSize(cur), cx = cur.x + s0.w / 2, cy = cur.y + s0.h / 2; let moved = false;
          return drag(e, ev => { const z = at(ev); let a = Math.atan2(z.y - cy, z.x - cx) * 180 / Math.PI + 90; if (ev.shiftKey) a = Math.round(a / 15) * 15; cur.rot = Math.round(((a % 360) + 360) % 360 * 10) / 10; moved = true; draw(); emit(); }, () => moved && commit('돌리기'));
        } }
      const corner = cur && !cur.locked ? cornerHit(cur, p) : null;
      if (corner) {
        const s0 = layerSize(cur), sc0 = cur.scale, cx = cur.x + s0.w / 2, cy = cur.y + s0.h / 2;
        const d0 = Math.hypot(p.x - cx, p.y - cy) || 1; let moved = false;
        return drag(e, ev => {
          const q = at(ev);
          cur.scale = clamp(sc0 * Math.hypot(q.x - cx, q.y - cy) / d0, 0.01, 50);
          const s = layerSize(cur); cur.x = cx - s.w / 2; cur.y = cy - s.h / 2; moved = true; draw(); emit();
        }, () => { if (moved) { cur.x = Math.round(cur.x); cur.y = Math.round(cur.y); commit('크기 바꾸기'); } });
      }
      const l = e.ctrlKey || e.metaKey ? hitBelow(c, p) : hit(c, p);
      if (state.project.sel !== (l ? l.id : null)) { state.project.sel = l ? l.id : null; emit(); draw(); }
      if (!l) return;
      const x0 = l.x, y0 = l.y; let moved = false;
      drag(e, ev => {
        let dx = (ev.clientX - e.clientX) / view.zoom, dy = (ev.clientY - e.clientY) / view.zoom;
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        if (Math.abs(dx) + Math.abs(dy) > 0) moved = true;
        const q = ev.altKey || l.rot ? { x: Math.round(x0 + dx), y: Math.round(y0 + dy) } : snap(l, x0 + dx, y0 + dy); l.x = q.x; l.y = q.y; draw(); emit();
      }, () => { if (moved) commit('레이어 옮기기'); });
    });
    cv.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); const p = toDoc(e.clientX - r.left, e.clientY - r.top); view.mouse = { x: Math.round(p.x), y: Math.round(p.y) }; tick(); });
    cv.addEventListener('pointerleave', () => { view.mouse = null; tick(); });
    cv.addEventListener('contextmenu', e => {
      e.preventDefault(); if (!canvasOf()) return;
      const ids = sel.any ? ['sel.toLayer', 'layer.copy', 'layer.cut', 'sel.erase', 'sel.invert', 'sel.none', '-', 'view.fit', 'file.export'] : ['layer.dup', 'layer.copy', 'layer.paste', 'layer.up', 'layer.down', '-', 'layer.delete', '-', 'sel.all', 'view.fit', 'file.export'];
      showMenu(ids.map(id => id === '-' ? '-' : menuItem(id)), e.clientX, e.clientY);
    });
    // 탭 줄에 놓으면 언제나 새 그림판으로
    tabs.addEventListener('dragover', e => { e.preventDefault(); tabs.classList.add('drop'); }); tabs.addEventListener('dragleave', () => tabs.classList.remove('drop'));
    tabs.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); tabs.classList.remove('drop'); const mid = e.dataTransfer.getData('application/x-potato-media');
      if (mid) { let ids = [mid]; try { ids = JSON.parse(e.dataTransfer.getData('application/x-potato-medias')) || ids; } catch (_) { /* 한 장만 */ } return ids.slice(0, 12).forEach(openMedia); }
      if (e.dataTransfer.files.length) fromDrop(e.dataTransfer).then(items => importList(items, { asNew: true })); });
    wrap.addEventListener('dragover', e => { e.preventDefault(); wrap.classList.add('drop'); });
    wrap.addEventListener('dragleave', () => wrap.classList.remove('drop'));
    wrap.addEventListener('drop', e => {
      e.preventDefault(); wrap.classList.remove('drop');
      const mid = e.dataTransfer.getData('application/x-potato-media');
      // 설정의 '끌어다 놓으면'에 따라 지금 그림판의 레이어로, 또는 새 그림판(탭)으로. Shift를 누르고 놓으면 그 반대로
      const asNew = !!settings.get('dropNew') !== e.shiftKey;
      if (mid) { let ids = [mid]; try { ids = JSON.parse(e.dataTransfer.getData('application/x-potato-medias')) || ids; } catch (_) { /* 한 장만 */ } return ids.slice(0, 12).forEach(id => (asNew ? openMedia(id) : placeMedia(id))); }
      if (e.dataTransfer.files.length) fromDrop(e.dataTransfer).then(items => importList(items, asNew ? { asNew: true } : { toCanvas: true }));
    });

    const range = (label, key, min, max, def, unit) => { const out = h('span.opt-val', null, opt(key, def) + unit); return h('label.opt', null, h('span', null, label), h('input.range', { type: 'range', min, max, value: opt(key, def), 'aria-label': label, oninput: e => { out.textContent = e.target.value + unit; }, onchange: e => setOpt(key, +e.target.value) }), out); };
    let optKey = null;
    const update = () => {
      const p = state.project, c = canvasOf(), t = toolOf();
      tools.replaceChildren(...TOOLS.flatMap((t, i) => [i && !!t.sel !== !!TOOLS[i - 1].sel ? h('span.tool-sep') : null, h('button.tool' + (view.tool === t.id ? '.on' : ''), { title: `${t.title} (${t.key})`, 'aria-label': t.title, 'aria-pressed': String(view.tool === t.id), onclick: () => run('tool.' + t.id) }, icon(t.icon, 18))]).filter(Boolean));
      tabs.replaceChildren(...p.canvases.map(d => h('div.doc-tab' + (d.id === p.activeCanvas ? '.on' : ''), { role: 'tab', 'aria-selected': String(d.id === p.activeCanvas) },
        h('button.doc-tab-name', { onclick: () => { p.activeCanvas = d.id; p.sel = null; emit(); } }, d.name),
        h('button.icon-btn.small', { title: '그림판 지우기', 'aria-label': `${d.name} 지우기`, onclick: () => closeCanvas(d) }, icon('close', 12)))));
      tabs.append(h('button.doc-tab-add', { title: '그림을 새 그림판(탭)으로 열어요. 그림을 이 줄에 끌어다 놓아도 새 탭으로 열려요.', 'aria-label': '새 탭으로 그림 열기', onclick: () => { const i = h('input', { type: 'file', accept: 'image/*', multiple: true }); i.onchange = () => importFiles(i.files, { asNew: true }); i.click(); } }, icon('plus', 12)));
      tabs.hidden = !p.canvases.length;
      // 도구 옵션 줄: 고르는 도구일 때만. 값을 끄는 중에 다시 그려지지 않게 내용이 바뀔 때만 새로 만들어요
      // 가리기 붓은 방식·모양에 따라 칸이 달라서(모자이크 세기, 흰칠 색 등) 그것도 열쇠에 넣어요
      const key = !c ? '' : t.id + '|' + sel.any + (t.id === 'cover' ? '|' + paintOpt().cover + '/' + paintOpt().cshape : '');   // 그림판이 있으면 늘 보여요 (도구를 바꿀 때 그림이 위아래로 밀리지 않게)
      if (key !== optKey) {
        optKey = key;
        optbar.replaceChildren(...(!key ? [] : [
          h('span.opt-name', null, t.title),
          t.id === 'wand' && range('허용 범위', 'tol', 1, 100, 20, ''),
          t.id === 'wand' && h('label.check', null, h('input', { type: 'checkbox', checked: opt('contig', true), onchange: e => setOpt('contig', e.target.checked) }), '이어진 곳만'),
          t.id === 'magic' && range('붓 굵기', 'size', 6, 120, 28, 'px'),
          t.id === 'magic' && range('번짐', 'spread', 0, 100, 35, ''),
          (t.sel || sel.any) && Object.assign(range('경계 흐림', 'feather', 0, 40, 0, 'px'), { title: '고른 곳으로 새 레이어·지우기·복사·모자이크·흐리게·가림막을 할 때 가장자리를 이만큼 부드럽게 해요' }),
          ...(t.id === 'cover' ? (() => { const o = paintOpt(), pick = (label, k, list) => h('select.text', { 'aria-label': label, style: 'width:auto;flex:none', onchange: e => { setPaint(k, e.target.value); emit(); } }, list.map(([v, tt]) => h('option', { value: v, selected: o[k] === v }, tt))), rg = (label, k, min, max, unit) => { const out = h('span.opt-val', null, o[k] + unit); return h('label.opt', null, h('span', null, label), h('input.range', { type: 'range', min, max, value: o[k], 'aria-label': label, oninput: e => { setPaint(k, +e.target.value); out.textContent = e.target.value + unit; } }), out); };
            const brushOnly = o.cover === 'smudge' || o.cover === 'clone', shaped = !brushOnly && (o.cshape === 'ellipse' || o.cshape === 'rect');
            return [pick('가리는 방식', 'cover', COVERS), !brushOnly && pick('가리는 모양', 'cshape', COVER_SHAPES), o.cover === 'white' && h('label.opt', null, h('span', null, '색'), h('input', { type: 'color', value: o.ccolor, 'aria-label': '흰칠 색', onchange: e => setPaint('ccolor', e.target.value) })), (brushOnly || o.cshape === 'brush') && rg('굵기', 'csize', 4, 400, 'px'),
              ['mosaic', 'blur', 'dodge', 'burn', 'smudge'].includes(o.cover) && rg('세기', 'cstr', 5, 100, ''), o.cover !== 'aierase' && rg('가장자리 부드럽게', 'csoft', 0, 100, '%'),
              o.cover === 'white' && shaped && h('label.check', { title: '끌 때마다 흰칠이 따로 레이어가 돼요. 옮기기 도구로 옮기고, 크기를 바꾸고, 지울 수 있어요.' }, h('input', { type: 'checkbox', checked: !!o.csep, onchange: e => setPaint('csep', e.target.checked) }), '나중에 옮길 수 있게'),
              h('button.btn.small', { title: '가린 곳을 다시 지워요 (X). 자동 흰칠로 가린 곳도 지워져요.', onclick: () => run('tool.eraser') }, '가린 곳 지우개'),
              h('button.btn.small', { title: 'AI가 가릴 곳을 찾아 모양대로 가려요 (Ctrl+Shift+W)', onclick: () => run('ai.censor') }, '자동 흰칠'),
              COVER_HINT[o.cover] && h('span.opt-hint', null, COVER_HINT[o.cover])]; })() : []),
          ...(PAINT_TOOLS.some(x => x.id === t.id) && t.id !== 'text' && t.id !== 'cover' ? (() => { const o = paintOpt(), rg = (label, k, min, max, unit) => { const out = h('span.opt-val', null, o[k] + unit); return h('label.opt', null, h('span', null, label), h('input.range', { type: 'range', min, max, value: o[k], 'aria-label': label, oninput: e => { setPaint(k, +e.target.value); out.textContent = e.target.value + unit; } }), out); };
            return [t.id === 'shape' && h('select.text', { 'aria-label': '도형 모양', style: 'width:auto;flex:none', onchange: e => { setPaint('shape', e.target.value); emit(); } }, SHAPES.map(([v, tt]) => h('option', { value: v, selected: o.shape === v }, tt))),
              t.id !== 'eraser' && h('label.opt', null, h('span', null, '색'), h('input', { type: 'color', value: o.color, 'aria-label': '그리는 색', onchange: e => setPaint('color', e.target.value) })),
              rg('굵기', 'size', 1, 200, 'px'), t.id !== 'eraser' && rg('진하기', 'alpha', 5, 100, '%'),
              t.id === 'shape' && h('label.check', null, h('input', { type: 'checkbox', checked: !!o.fill, onchange: e => setPaint('fill', e.target.checked) }), '속 채우기')]; })() : []),
          h('span.grow'),
          sel.any && h('button.btn.small', { onclick: () => run('sel.toLayer') }, '새 레이어로'),
          sel.any && h('button.btn.small', { onclick: () => run('sel.erase') }, '지우기'),
          sel.any && h('button.btn.small', { title: '고른 곳을 둘레에 어울리게 메워요', onclick: () => run('ai.erase') }, 'AI로 지우기'),
          sel.any && h('button.btn.small', { onclick: () => run('sel.invert') }, '반대로'),
          sel.any && h('button.btn.small', { onclick: () => run('sel.none') }, '고르기 풀기'),
        ].filter(Boolean)));
      }
      optbar.hidden = !key;
      empty.hidden = !!c; cv.hidden = !c;
      cv.dataset.tool = view.space ? 'hand' : view.tool;
      if (c && view.fitted !== c.id) fit(); else draw();
    };
    update();
    return { update, destroy: () => { ro.disconnect(); cv = null; wrap = null; } };
  },
  status() {
    const c = canvasOf(), l = layerOf();
    return [c ? `${c.w} × ${c.h}` : '', l ? l.name : '', c && sel.any ? '고른 곳 있음' : '', view.mouse ? `${view.mouse.x}, ${view.mouse.y}` : ''].filter(Boolean);
  },
  hint: () => canvasOf() ? toolOf().hint : '그림 파일을 끌어다 놓거나 Ctrl + O로 열어요.',
  zoomText: () => canvasOf() ? Math.round(view.zoom * 100) + '%' : '',
};

export let samPick = null;   // 'AI로 고르기'로 찍은 점들과 상자
let menuItem = id => ({ label: id, run() {} });
export const setMenuItem = f => { menuItem = f; };

// 보관함 그림을 새 그림판(탭)으로 열어요
export function openMedia(mid) { const m = state.project.media.find(m => m.id === mid); if (!m) return; addLayer(newCanvas(m.name.replace(/\.[a-z0-9]+$/i, ''), m.w, m.h), m); commit('새 그림판으로 열기'); }
export function placeMedia(mid) {
  const m = state.project.media.find(m => m.id === mid); if (!m) return;
  let c = canvasOf();
  if (!c) c = newCanvas(m.name.replace(/\.[a-z0-9]+$/i, ''), m.w, m.h);
  addLayer(c, m); commit('레이어로 올리기');
}
async function closeCanvas(d) {
  if (!await confirmBox('그림판 지우기', `'${d.name}' 그림판을 지울까요? 보관함의 그림은 그대로 남고, 되돌리기로 다시 살릴 수 있어요.`, '지우기', true)) return;
  const p = state.project; p.canvases = p.canvases.filter(c => c.id !== d.id);
  if (p.activeCanvas === d.id) { p.activeCanvas = (p.canvases[0] || {}).id || null; p.sel = null; }
  commit('그림판 지우기');
}

// ---- 되돌리기: 이미지 작업실의 Ctrl+Z는 지금 그림판에 생긴 일만 차례로 되돌려요 (8.x처럼) ----
// 다른 탭에서 한 일은 그 탭에서 되돌려요. 이 그림판의 일이 마지막 기록이면 기록 패널에서도 한 칸 뒤로 가고,
// 그 뒤에 다른 탭에서 한 일이 있으면 이 그림판만 되돌린 것을 '되돌리기 · …'로 기록해요 (저장이나 다른 작업실과 어긋나지 않게)
// 그림판 하나의 되돌리기·다시 하기 줄: 기록을 처음부터 따라가며 그 그림판 것만 모아요. i = 기록 번호, s = 그 일을 한(되돌린) 때
function cvStack(id) {
  const H = history, undo = [], redo = [];
  for (let i = 1; i <= H.at; i++) {
    const it = H.items[i]; if (!it.cv || !it.cv.includes(id)) continue;
    if (it.cu === id) { const e = undo.pop(); if (e) redo.push({ i: e.i, s: it.s }); }
    else if (it.cr === id) { const e = redo.pop(); if (e) undo.push({ i: e.i, s: it.s }); }
    else { undo.push({ i, s: it.s }); redo.length = 0; }
  }
  return { undo, redo };
}
const snapCv = (i, id) => history.items[i].snap.canvases.find(x => x.id === id) || null;
const plainOf = (it, id) => it && !it.cu && !it.cr && it.cv && it.cv.length === 1 && it.cv[0] === id;   // 그 그림판 하나만 바꾼 보통 기록
// 그림판 하나만 기록(from = 그 기록의 작업 모양) 속 모양으로 바꿔요 (다른 그림판은 그대로)
function putCanvas(from, id) {
  const p = state.project, k = p.canvases.findIndex(x => x.id === id), was = from.canvases.find(x => x.id === id); if (k < 0 || !was) return;
  const n = JSON.parse(JSON.stringify(was)); p.canvases[k] = n;
  const have = new Set(p.media.map(m => m.id));   // 그사이 보관함에서 지운 그림이면 다시 넣어요
  for (const l of n.layers) for (const mid of [l.mediaId, l.maskId]) if (mid && !have.has(mid)) { const m = from.media.find(m => m.id === mid); if (m) { p.media.push({ ...m }); have.add(mid); } }
  if (!n.layers.some(l => l.id === p.sel)) p.sel = n.layers.some(l => l.id === from.sel) ? from.sel : null;
}
// 기록째 옮기기: 보던 탭은 그대로 두고(그 탭이 남아 있으면), show를 주면 그 탭을 보여요 (지운 그림판을 살렸을 때 등)
function wholeJump(i, show) {
  const p0 = state.project, a = show || p0.activeCanvas, s = p0.sel;
  jump(i); const p = state.project, c = p.canvases.find(c => c.id === a); if (!c) return;
  const was = p.activeCanvas; p.activeCanvas = a;
  if (!c.layers.some(l => l.id === p.sel) || was !== a) p.sel = c.layers.some(l => l.id === s) ? s : null;
}
// 이미지 작업실에서 보이는 '그림판 밖의 것'(보관함·폴더·작업 이름)이 바뀌었는지
const outside = q => JSON.stringify([q.name, q.folders, q.media.filter(m => !m.hidden)]);
function roomUndo(dir) {
  const c = canvasOf(); if (settings.get('room') !== 'image' || !c) return false;
  nudgeDone(); if (held()) return true;
  const H = history, top = H.items[H.at], S = cvStack(c.id), p = state.project;
  if (dir < 0) {
    // 후보 셋 가운데 가장 나중에 한 것을 되돌려요: 고른 곳 바꾸기, 방금 한 보관함 일이나 그림판 지우기, 이 그림판의 마지막 일
    const plain = H.at > 0 && !top.cu && !top.cr, gone = plain ? H.items[H.at - 1].snap.canvases.filter(x => !p.canvases.some(y => y.id === x.id)) : [];
    const whole = plain && (gone.length || (!top.cv.length && outside(top.snap) !== outside(H.items[H.at - 1].snap))) ? top.s : 0;
    let e = S.undo[S.undo.length - 1]; if (e && !snapCv(e.i - 1, c.id) && e.i !== H.at) e = null;   // 이 그림판을 연 일은 바로 앞에 한 일일 때만 되돌려요
    const sAt = selUndoAt(), best = Math.max(sAt, whole, e ? e.s : 0);
    if (!best) { toast('이 그림판에서는 더 되돌릴 게 없어요. 다른 탭에서 한 일은 그 탭에서 되돌려요.'); return true; }
    if (best === sAt) { selUndo(); return true; }
    if (best === whole) { wholeJump(H.at - 1, gone.length ? gone[0].id : null); return true; }
    if (e.i === H.at && (plainOf(top, c.id) || !snapCv(e.i - 1, c.id))) { wholeJump(H.at - 1); return true; }   // 마지막 기록이 이 그림판 것: 기록에서 한 칸 뒤로
    // 앞서 한 칸씩 뒤로 간 이 그림판의 일이 있으면, 잘려 나가지 않게 '되돌리기' 기록으로 바꿔 둬요 (다시 하기로 살릴 수 있게)
    // (기록이 가득 차면 맨 앞 기록이 빠지며 번호가 밀리니, 번호 대신 기록 자체를 잡아 둬요)
    const fut = H.items.slice(H.at + 1), to = H.items[e.i - 1].snap, lab = H.items[e.i].label;
    if (fut.length && fut.every(it => plainOf(it, c.id))) {
      const steps = fut.map((it, k) => [H.items[H.at + k].snap, it.label]).reverse(); wholeJump(H.items.length - 1);
      for (const [from, l] of steps) { putCanvas(from, c.id); commit('되돌리기 · ' + l, { cu: c.id }); }
    }
    putCanvas(to, c.id); commit('되돌리기 · ' + lab, { cu: c.id }); return true;
  }
  const r = S.redo[S.redo.length - 1], last = H.items[H.items.length - 1], sAt = sel.redo.length && selRedoAt() > (last.s || 0) ? selRedoAt() : 0;   // 고른 곳 다시 하기는 그 뒤로 기록이 없을 때만
  if (sAt && sAt > (r ? r.s : 0)) { selRedo(); return true; }
  if (r) { putCanvas(H.items[r.i].snap, c.id); commit('다시 하기 · ' + H.items[r.i].label, { cr: c.id }); return true; }
  if (H.at < H.items.length - 1) {   // 한 칸씩 뒤로 간 기록 (기록 패널이나 다른 작업실에서 되돌린 것도)
    const next = H.items[H.at + 1], other = next.cv.length && !next.cv.includes(c.id) ? next.cv.find(id => snapCv(H.at + 1, id)) : null;
    wholeJump(H.at + 1, other); if (other) toast(`'${canvasOf().name}' 그림판에서 다시 했어요: ${next.label}`);
    return true;
  }
  toast('이 그림판에서는 다시 할 게 없어요.'); return true;
}
function roomCan(dir) {
  const c = canvasOf(); if (settings.get('room') !== 'image' || !c) return null;
  if (dir < 0) return history.at > 0 || sel.undo.length > 0;
  return sel.redo.length > 0 || history.at < history.items.length - 1 || cvStack(c.id).redo.length > 0;
}
setRoomUndo({ run: roomUndo, can: roomCan });

// ---- 화살표로 옮기기: 1px씩, Shift와 함께면 10px씩. 고르는 도구로 고른 곳이 있으면 고른 곳을 옮겨요. 잠깐 멈추면 한 번에 기록해요 ----
let nudgeT = 0, nudging = null;
function nudgeDone() { clearTimeout(nudgeT); const k = nudging; nudging = null; if (k === 'layer') commit('레이어 옮기기'); }
function nudge(dx, dy) {
  const kind = toolOf().sel && sel.any ? 'sel' : 'layer', l = layerOf();
  if (kind === 'layer' && (!l || l.locked || !l.visible)) return false;
  if (nudging && nudging !== kind) nudgeDone();
  if (kind === 'sel') selShift(dx, dy, nudging !== 'sel'); else { l.x += dx; l.y += dy; emit(); }
  nudging = kind; clearTimeout(nudgeT); nudgeT = setTimeout(nudgeDone, 400); return true;
}
// Esc: 고른 곳 풀기 → AI로 고르기 점 지우기 → 레이어 고르기 풀기 차례로
function escape() {
  if (sel.any) { selNone(); return true; }
  if (samPick) { samPick = null; return true; }
  if (state.project.sel) { state.project.sel = null; emit(); return true; }
  return false;
}

// ---- 복사·잘라내기·붙여넣기 (8.x처럼): 고른 곳이 있으면 그 조각, 없으면 고른 레이어. 다른 탭(그림판)에 붙이면 같은 자리에 들어가요 ----
// 시스템 클립보드에는 표시 글만 남겨요: 그 뒤에 다른 곳에서 그림을 복사했으면 Ctrl+V가 그 그림을 넣어요
const CLIP_MARK = '[감자 편집기 2.0 레이어]';
let clip = null, markNext = false;
function copyNow(cutting) {
  const c = canvasOf(), l = layerOf(); if (!c) return;
  if (sel.any) clip = { pend: selPiece(c).then(async P => P && { kind: 'pix', blob: await toBlob(P.t), x: P.b.x, y: P.b.y, w: P.b.w, h: P.b.h, name: P.name, from: c.id }) };
  else if (l) clip = { pend: Promise.resolve({ kind: 'layer', l: JSON.parse(JSON.stringify(l)), media: state.project.media.filter(m => m.id === l.mediaId || m.id === l.maskId).map(m => ({ ...m })), from: c.id }) };
  else return;
  markNext = true; setTimeout(() => { if (!markNext) return; markNext = false; try { navigator.clipboard.writeText(CLIP_MARK).catch(() => {}); } catch (_) { /* 표시를 못 남겨도 붙여넣기는 돼요 */ } });   // 메뉴로 불렀을 때
  if (!cutting) { toast(`${sel.any ? '고른 곳을' : '레이어를'} 복사했어요. 다른 탭에 붙여 넣으면 같은 자리에 들어가요.`); return; }
  if (sel.any && !l) { toast('고른 곳을 복사했어요. 잘라 내려면 지울 레이어를 먼저 골라 주세요.'); return; }
  if (sel.any) return clip.pend.then(() => selErase('고른 곳 잘라내기'));
  if (l.locked) { toast('잠긴 레이어예요.', 'err'); return; }
  c.layers = c.layers.filter(x => x.id !== l.id); state.project.sel = null; commit('레이어 잘라내기');
}
async function pasteNow() {
  const x = clip && await clip.pend; if (!x) return;
  const p = state.project; let c = canvasOf();
  if (x.kind === 'pix') {
    if (!c) c = newCanvas('붙여넣기', x.w, x.h);
    const fits = x.x + x.w > 0 && x.y + x.h > 0 && x.x < c.w && x.y < c.h;   // 그림판 밖이면 가운데로
    await layerFromBlob(c, x.blob, x.name, { x: fits ? x.x : (c.w - x.w) / 2, y: fits ? x.y : (c.h - x.h) / 2, hidden: true }); commit('붙여넣기'); return;
  }
  const n = { ...JSON.parse(JSON.stringify(x.l)), id: uid('l') };
  for (const k of ['mediaId', 'maskId']) {   // 다른 작업에서 복사했으면 그림을 이 작업으로 옮겨 와요
    const id = n[k]; if (!id || p.media.some(m => m.id === id)) continue;
    const m = x.media.find(m => m.id === id), blob = m && await mediaBlob(id);
    if (!blob) { if (k === 'maskId') { delete n.maskId; continue; } toast('복사한 그림을 찾지 못했어요. 그 작업에서 그림이 지워졌을 수 있어요.', 'err'); return; }
    n[k] = (await addMedia(new File([blob], m.name, { type: blob.type || 'image/png' }), null, { hidden: true })).id;
  }
  if (!c) { const m = p.media.find(m => m.id === n.mediaId); c = newCanvas(n.name, Math.round(m.w * n.scale), Math.round(m.h * n.scale)); n.x = 0; n.y = 0; }
  else for (let k = 0; k < 50 && c.layers.some(o => o.mediaId === n.mediaId && o.x === n.x && o.y === n.y); k++) { n.x += 20; n.y += 20; }   // 같은 자리에 똑같은 것이 있으면 비켜서 (또 붙이면 또 비켜서)
  const cur = layerOf(); c.layers.splice(cur ? c.layers.indexOf(cur) + 1 : c.layers.length, 0, n); p.sel = n.id; ensureBitmap(n.mediaId); if (n.maskId) ensureBitmap(n.maskId);
  commit('레이어 붙여넣기');
}

// ---- 명령 ----
const hasCanvas = () => !!canvasOf(), hasLayer = () => !!layerOf(), hasSel = () => !!canvasOf() && sel.any;
function moveLayer(d) {
  const c = canvasOf(), l = layerOf(), i = c.layers.indexOf(l), j = i + d;
  if (j < 0 || j >= c.layers.length) return;
  c.layers.splice(i, 1); c.layers.splice(j, 0, l); commit(d > 0 ? '레이어 위로' : '레이어 아래로');
}
export function registerImageCmds() {
  addCmd({ id: 'file.open', title: '그림 열기…', menu: '파일', keys: 'Ctrl+O', words: '불러오기 가져오기 import', run: pickFiles });
  addCmd({ id: 'file.export', title: 'PNG로 내보내기', menu: '파일', keys: 'Ctrl+E', words: '저장 export', enabled: hasCanvas, run: exportPng });
  TOOLS.forEach(t => addCmd({ id: 'tool.' + t.id, title: t.title + ' 도구', menu: '도구', group: t.sel ? 'sel' : t.id === 'move' ? 'move' : 'view', keys: t.key, checked: () => view.tool === t.id, run: () => { view.tool = t.id; emit(); } }));
  addCmd({ id: 'sel.all', title: '모두 고르기', menu: '고르기', keys: 'Ctrl+A', enabled: hasCanvas, run: () => { selFor(canvasOf()); selAll(); } });
  addCmd({ id: 'sel.none', title: '고르기 풀기', menu: '고르기', keys: 'Ctrl+D', enabled: hasSel, run: selNone });
  addCmd({ id: 'sel.invert', title: '반대로 고르기', menu: '고르기', keys: 'Ctrl+I', words: '반전', enabled: hasSel, run: selInvert });
  addCmd({ id: 'sel.grow', title: '고른 곳 넓히기 (4px)', menu: '고르기', group: 'edge', enabled: hasSel, run: () => selGrow(4) });
  addCmd({ id: 'sel.shrink', title: '고른 곳 좁히기 (4px)', menu: '고르기', group: 'edge', enabled: hasSel, run: () => selGrow(-4) });
  addCmd({ id: 'sel.toLayer', title: '고른 곳을 새 레이어로', menu: '고르기', group: 'do', keys: 'Ctrl+Shift+J', words: '복사 오려 누끼', enabled: hasSel, run: selToLayer });
  addCmd({ id: 'sel.erase', title: '고른 곳 지우기', menu: '고르기', group: 'do', keys: 'Backspace', enabled: () => hasSel() && hasLayer(), run: () => selErase() });
  // 고른 곳이 있을 때 Delete도 고른 곳만 지워요 (레이어가 통째로 지워지지 않게). 고른 곳이 없으면 아래 '레이어 지우기'가 받아요
  addCmd({ id: 'sel.eraseKey', title: '', keys: 'Delete', enabled: hasSel, run: () => selErase() });
  addCmd({ id: 'layer.copy', title: '복사 (고른 곳이나 레이어)', menu: '레이어', group: 'clip', keys: 'Ctrl+C', words: '카피 copy 클립보드', enabled: () => hasSel() || hasLayer(), run: () => copyNow(false) });
  addCmd({ id: 'layer.cut', title: '잘라내기 (고른 곳이나 레이어)', menu: '레이어', group: 'clip', keys: 'Ctrl+X', words: '오려 cut 클립보드', enabled: () => hasSel() || hasLayer(), run: () => copyNow(true) });
  addCmd({ id: 'layer.paste', title: '붙여넣기', menu: '레이어', group: 'clip', keys: 'Ctrl+V', words: 'paste 클립보드', enabled: () => !!clip, run: pasteNow });
  addCmd({ id: 'edit.redoY', title: '', keys: 'Ctrl+Y', enabled: canRedo, run: redo });   // 8.x처럼 Ctrl+Y로도 다시 하기
  addCmd({ id: 'link.sendLayer', title: '고른 레이어만 NAIS3로 보내기 (폴더에 저장)', menu: 'AI', group: 'link', words: '연동 nais 내보내기 레이어', enabled: hasLayer, run: () => import('../core/link.js').then(L => L.sendOut(!L.linkState().out, true)) });
  const lineCmd = (id, title, make) => addCmd({ id, title, menu: '보기', group: 'guide', words: '가이드 guide 정렬', enabled: hasCanvas, run: () => { const c = canvasOf(), L = c.lines || { v: [], h: [] }, n = make(c); c.lines = { v: [...new Set([...(L.v || []), ...n.v])], h: [...new Set([...(L.h || []), ...n.h])] }; settings.set('guides', true); commit(title); } });
  lineCmd('view.guideCenter', '가운데 안내선 넣기', c => ({ v: [Math.round(c.w / 2)], h: [Math.round(c.h / 2)] }));
  lineCmd('view.guideThirds', '삼등분 안내선 넣기', c => ({ v: [Math.round(c.w / 3), Math.round(c.w * 2 / 3)], h: [Math.round(c.h / 3), Math.round(c.h * 2 / 3)] }));
  addCmd({ id: 'view.guideAt', title: '안내선을 자리 정해 넣기…', menu: '보기', group: 'guide', enabled: hasCanvas, run: async () => { const { askText } = await import('../ui/overlay.js'), t = await askText('안내선 자리 (예: 세로 300, 가로 120)', '세로 ', '넣기'); if (!t) return; const c = canvasOf(), L = c.lines || { v: [], h: [] }, v = [...(L.v || [])], hh = [...(L.h || [])]; for (const m of t.matchAll(/(세로|가로)\s*(-?\d+)/g)) (m[1] === '세로' ? v : hh).push(+m[2]); c.lines = { v: [...new Set(v)], h: [...new Set(hh)] }; settings.set('guides', true); commit('안내선 넣기'); } });
  addCmd({ id: 'view.guideShow', title: '안내선 보이기', menu: '보기', group: 'guide', checked: () => settings.get('guides') !== false, enabled: hasCanvas, run: () => { settings.set('guides', settings.get('guides') === false); draw(); } });
  addCmd({ id: 'view.guideClear', title: '안내선 모두 지우기', menu: '보기', group: 'guide', enabled: () => !!(canvasOf() && canvasOf().lines), run: () => { delete canvasOf().lines; commit('안내선 지우기'); } });
  addCmd({ id: 'view.rulers', title: '자 보이기', menu: '보기', group: 'guide', words: '눈금 ruler', checked: () => !!settings.get('rulers'), run: () => { settings.set('rulers', !settings.get('rulers')); draw(); } });
  addCmd({ id: 'file.exportSet', title: '여러 크기·형식으로 내보내기…', menu: '파일', words: '묶음 jpg webp 저장 export', enabled: hasCanvas, run: exportSet });
  addCmd({ id: 'view.fit', title: '화면에 맞추기', menu: '보기', keys: 'Ctrl+0', enabled: hasCanvas, run: fit });
  addCmd({ id: 'view.100', title: '실제 크기 (100%)', menu: '보기', keys: 'Ctrl+1', enabled: hasCanvas, run: () => zoomAt(1 / view.zoom) });
  addCmd({ id: 'view.in', title: '확대', menu: '보기', keys: 'Ctrl+=', enabled: hasCanvas, run: () => zoomAt(1.25) });
  addCmd({ id: 'view.out', title: '축소', menu: '보기', keys: 'Ctrl+-', enabled: hasCanvas, run: () => zoomAt(0.8) });
  addCmd({ id: 'file.openNew', title: '그림을 새 그림판(탭)으로 열기…', menu: '파일', words: '새 탭 캔버스', run: () => { const i = h('input', { type: 'file', accept: 'image/*', multiple: true }); i.onchange = () => importFiles(i.files, { asNew: true }); i.click(); } });
  // 그림판 전체를 90도 돌리기: 그림판 크기를 바꾸고 레이어들을 그 자리에 맞게 옮겨 돌려요
  const turn = dir => { const c = canvasOf(), W = c.w, H = c.h; c.layers.forEach(l => { const s = layerSize(l), cx = l.x + s.w / 2, cy = l.y + s.h / 2, nx = dir > 0 ? H - cy : cy, ny = dir > 0 ? cx : W - cx; l.rot = (((l.rot || 0) + 90 * dir) % 360 + 360) % 360; l.x = Math.round(nx - s.w / 2); l.y = Math.round(ny - s.h / 2); }); c.w = H; c.h = W; delete c.lines; selNone(); commit(dir > 0 ? '그림판 오른쪽으로 돌리기' : '그림판 왼쪽으로 돌리기'); fit(); };
  addCmd({ id: 'canvas.turnR', title: '그림판을 오른쪽으로 90도 돌리기', menu: '레이어', group: 'canvas', words: '회전 rotate', enabled: hasCanvas, run: () => turn(1) });
  addCmd({ id: 'canvas.turnL', title: '그림판을 왼쪽으로 90도 돌리기', menu: '레이어', group: 'canvas', words: '회전 rotate', enabled: hasCanvas, run: () => turn(-1) });
  addCmd({ id: 'layer.flipX', title: '레이어 좌우로 뒤집기', menu: '레이어', group: 'flip', words: '반전 flip', enabled: hasLayer, run: () => { const l = layerOf(); l.flipX = !l.flipX; commit('좌우로 뒤집기'); } });
  addCmd({ id: 'layer.flipY', title: '레이어 위아래로 뒤집기', menu: '레이어', group: 'flip', words: '반전 flip', enabled: hasLayer, run: () => { const l = layerOf(); l.flipY = !l.flipY; commit('위아래로 뒤집기'); } });
  addCmd({ id: 'layer.rot90', title: '레이어 90도 돌리기', menu: '레이어', group: 'flip', enabled: hasLayer, run: () => { const l = layerOf(); l.rot = ((l.rot || 0) + 90) % 360; commit('90도 돌리기'); } });
  addCmd({ id: 'sel.crop', title: '고른 곳으로 그림판 자르기', menu: '고르기', group: 'fx', words: '크롭 crop 잘라내기', enabled: hasSel, run: cropToSel });
  addCmd({ id: 'sel.blur', title: '고른 곳 흐리게', menu: '고르기', group: 'fx', enabled: hasSel, run: () => selEffect('blur') });
  addCmd({ id: 'sel.mosaic', title: '고른 곳 모자이크', menu: '고르기', group: 'fx', enabled: hasSel, run: () => selEffect('mosaic') });
  addCmd({ id: 'sel.fill', title: '고른 곳 색 채우기…', menu: '고르기', group: 'fx', enabled: hasSel, run: () => { const i = h('input', { type: 'color', value: settings.get('fillColor') || '#ffffff', 'aria-label': '채울 색' }); dialog({ title: '고른 곳 색 채우기', body: h('div.vid-form', null, h('label.field', null, h('span.field-name', null, '색'), i), h('p.dlg-text', null, '고른 곳을 이 색으로 채운 조각을 새 레이어로 올려요.')), buttons: [{ label: '취소' }, { label: '채우기', primary: true, run: () => { settings.set('fillColor', i.value); selEffect('fill', i.value); } }] }); } });
  addCmd({ id: 'layer.dup', title: '레이어 복제', menu: '레이어', keys: 'Ctrl+J', enabled: hasLayer, run: () => { const c = canvasOf(), l = layerOf(), n = { ...l, ...(l.adj ? { adj: { ...l.adj } } : {}), id: uid('l'), name: l.name + ' 복사', x: l.x + 20, y: l.y + 20 }; c.layers.splice(c.layers.indexOf(l) + 1, 0, n); state.project.sel = n.id; commit('레이어 복제'); } });
  addCmd({ id: 'layer.up', title: '레이어 위로', menu: '레이어', keys: 'Ctrl+]', enabled: hasLayer, run: () => moveLayer(1) });
  addCmd({ id: 'layer.down', title: '레이어 아래로', menu: '레이어', keys: 'Ctrl+[', enabled: hasLayer, run: () => moveLayer(-1) });
  addCmd({ id: 'layer.maskKeep', title: '고른 곳만 보이기 (가림막)', menu: '레이어', group: 'mask', words: '마스크 mask 가리기', enabled: () => hasLayer() && sel.any, run: () => maskFromSel(false) });
  addCmd({ id: 'layer.maskHide', title: '고른 곳 가리기 (가림막)', menu: '레이어', group: 'mask', words: '마스크 mask 숨기기', enabled: () => hasLayer() && sel.any, run: () => maskFromSel(true) });
  addCmd({ id: 'layer.maskOff', title: '가림막 없애기', menu: '레이어', group: 'mask', enabled: () => !!(layerOf() && layerOf().maskId), run: () => { delete layerOf().maskId; commit('가림막 없애기'); } });
  addCmd({ id: 'layer.resetAdj', title: '보정 처음으로', menu: '레이어', group: 'adj', enabled: () => !!(layerOf() && layerOf().adj), run: () => { delete layerOf().adj; commit('보정 처음으로'); } });
  addCmd({ id: 'layer.delete', title: '레이어 지우기', menu: '레이어', group: 'del', keys: 'Delete', enabled: hasLayer, run: () => { const c = canvasOf(); c.layers = c.layers.filter(l => l.id !== state.project.sel); state.project.sel = null; commit('레이어 지우기'); } });
  addEventListener('keydown', e => { if (e.code === 'Space' && !e.repeat && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) { view.space = true; if (cv) cv.dataset.tool = 'hand'; e.preventDefault(); } });
  addEventListener('keyup', e => { if (e.code === 'Space') { view.space = false; if (cv) cv.dataset.tool = view.tool; } });
  addEventListener('paste', e => {
    const fs = [...(e.clipboardData || {}).files || []], room = settings.get('room'); if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (room === 'cut') { if (fs.length) import('./cut.js').then(c => c.placeFiles(fs)); return; }   // 컷 작업실에서는 붙여넣은 그림이 곧바로 컷이 돼요
    // 이미지 작업실: 방금 복사한 레이어·조각이 먼저. 그 뒤에 다른 곳에서 그림을 복사했으면 그 그림 파일을 넣어요
    if (room === 'image' && clip && (!fs.length || e.clipboardData.getData('text/plain') === CLIP_MARK)) { e.preventDefault(); pasteNow(); return; }
    if (fs.length) importFiles(fs, { toCanvas: true });
  });
  // Ctrl+C·X·V는 브라우저의 복사·붙여넣기가 일어나게 두고(기본 동작을 막지 않아요) 여기서 처리해요: 붙여넣기는 클립보드에 그림 파일이 있는지 봐야 하거든요
  const typingIn = t => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  addEventListener('keydown', e => {
    if (settings.get('room') !== 'image' || typingIn(e.target) || document.querySelector('.dlg-back')) return;
    const k = keyName(e), id = /^Ctrl\+[CXV]$/.test(k) && ['layer.copy', 'layer.cut', 'layer.paste'].find(id => keysOf(id) === k); if (!id) return;
    if (id === 'layer.copy' && String(getSelection() || '').trim()) return;   // 화면의 글을 끌어 골랐으면 그 글을 복사해요
    e.stopImmediatePropagation(); if (id !== 'layer.paste') run(id);
  }, true);
  const mark = e => { if (!markNext) return; markNext = false; e.clipboardData.setData('text/plain', CLIP_MARK); e.preventDefault(); };
  document.addEventListener('copy', mark); document.addEventListener('cut', mark);
  // 화살표로 옮기기, Esc로 고르기 풀기 (이미지 작업실에서, 글을 적는 칸 밖에서만)
  addEventListener('keydown', e => {
    if (settings.get('room') !== 'image' || !canvasOf() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target) || document.querySelector('.dlg-back, .menu')) return;
    if (e.key === 'Escape') { if (!view.draft && escape()) e.preventDefault(); return; }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], k = e.shiftKey ? 10 : 1;
    if (d && nudge(d[0] * k, d[1] * k)) e.preventDefault();
  });
}
