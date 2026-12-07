// 그림판 위의 말풍선·도형·카메라 틀·효과음 그림·집중선 (8.x 이미지 편집처럼): 컷 작업실과 같은 그리기로 레이어 그림을 구워요.
// l.el = 요소 (컷 작업실의 요소와 같은 모양). 자리는 '요소 자리'로 적고, 레이어 그림의 화소 = 요소 자리 × l.ek 예요.
// l.elm = 마지막에 구운 그림. 지우개·AI·뒤틀기 따위가 그림을 바꾸면 l.mediaId가 달라져서 그때부터는 보통 그림 레이어예요 (글자 레이어처럼).
// 옮기기·돌리기·뒤집기는 레이어 값 그대로 쓰고, 모서리로 키운 만큼은 요소 크기에 넣어 또렷하게 다시 구워요.
import { h, clamp, drag } from '../ui/dom.js';
import { state, commit, emit, canvasOf, addMedia, ensureBitmap, uid, pendRec, dropBitmap, tidyMedia } from '../core/store.js';
import { settings } from '../core/settings.js';
import { keysOf } from '../core/cmd.js';
import { toast, showMenu, askText } from '../ui/overlay.js';
import { PRESETS, SHAPES as BUB_SHAPES, LINES, TAILS } from '../core/bubble.js';
import { SFX_PRESETS, textLayout } from '../core/lettering.js';
import { renderEl, fitText, loadProjectFonts, SHAPE_KINDS, FRAME_KINDS, GDIRS, lastOf, defLook, styles, aiTextDialog } from './cut.js';
import { view, draw, drawSoon, moveStart, moveEnd, viewCenter, viewWrap, textEditor, fontSel, flatten, bgOn, exportGuard, picked } from './image.js';
import { addText, textLook, presetPatch, isText, textScale, moveMask, retext } from './paint.js';
import { sfxOf, switchSfx, VAR as SFX_VAR, showSfxTab } from '../ui/sfxpanel.js';

// 틀·집중선·색 화면은 빈 곳이 많아서, 진하게 칠해진 곳(글·띠·선)을 눌렀을 때만 골라져요 (밑의 그림을 고르기 쉽게)
export const seeThru = l => isEl(l) && (l.el.type === 'frame' || l.el.type === 'lines' || !!l.el.screen);
export const isEl = l => !!(l && l.el && typeof l.el === 'object' && l.elm && l.elm === l.mediaId);
export const elScale = l => (l.scale || 1) * (l.ek || 1);   // 요소 자리 한 칸이 그림판 몇 px로 보이는지 (모서리로 키우면 1보다 커요)
const media = id => state.project.media.find(m => m.id === id);
const U = c => Math.max(64, Math.min(c.w, c.h));   // 새 요소 크기의 기준 (컷 작업실의 페이지 폭처럼)
const r3 = v => Math.round(v * 1000) / 1000, rd = v => Math.round(v * 100) / 100;
const clone = o => JSON.parse(JSON.stringify(o));
const mid = e => ({ x: e.x + e.w / 2, y: e.y + e.h / 2 });
const shift = (e, dx, dy) => { e.x += dx; e.y += dy; if (typeof e.tx === 'number') { e.tx += dx; e.ty += dy; } };
export const FRAME_TEXT = ['viewfinder', 'rec', 'vhs', 'cctv', 'phone', 'polaroid'];   // 글이 적히는 카메라 틀
const hasText = e => e.type === 'bubble' || (e.type === 'frame' && FRAME_TEXT.includes(e.kind));
export const elHasText = l => isEl(l) && hasText(l.el);   // 그 자리에서 고칠 글이 있는 요소 (말풍선·글이 적힌 틀)
// 붓·지우개·뒤틀기로 그림을 바꾸면 요소 레이어는 보통 그림이 돼요 (다시 구우면 바꾼 것이 사라지니까요). 바꿨으면 true
export function elToPic(l) { if (!l || !l.el) return false; delete l.el; delete l.elm; delete l.ek; return true; }
export const EL_PIC = '말풍선·도형의 일부를 바꿔서 이제 그림이 됐어요. 다시 고치려면 Ctrl+Z로 되돌려요.';
const kindName = (list, k) => (list.find(x => x[0] === k) || [])[1];
export const EL_ICON = { bubble: 'bubble', shape: 'shape', frame: 'video', pic: 'text', lines: 'lines' };
export const EL_NAME = { bubble: '말풍선', shape: '도형', frame: '카메라 틀', pic: '효과음', lines: '집중선' };
export function elName(e) {
  if (e.type === 'bubble') return (String(e.text || '').split('\n').find(x => x.trim()) || '말풍선').trim().slice(0, 20);
  if (e.type === 'shape') return e.screen ? (e.grad ? '그라디언트 화면' : '색 화면') : kindName(SHAPE_KINDS, e.kind) || '도형';
  if (e.type === 'frame') return (kindName(FRAME_KINDS, e.kind) || '카메라 틀').replace(/ \(.*\)$/, '');
  if (e.type === 'pic') return e.word ? '효과음 ' + e.word : '효과음';
  return EL_NAME[e.type] || '요소';
}

// ---- 자리 바꾸기: 요소 자리 ↔ 그림판 자리 (옮기기·키우기·돌리기·뒤집기를 따라요) ----
function boxOf(l) { const m = media(l.mediaId); return m ? { w: m.w * l.scale, h: m.h * l.scale } : { w: 0, h: 0 }; }
export function elToCanvas(l, p) {
  const s = boxOf(l), f = elScale(l), a = (l.rot || 0) * Math.PI / 180; let x = p.x * f, y = p.y * f;
  if (l.flipX) x = s.w - x; if (l.flipY) y = s.h - y;
  const dx = x - s.w / 2, dy = y - s.h / 2;
  return { x: l.x + s.w / 2 + dx * Math.cos(a) - dy * Math.sin(a), y: l.y + s.h / 2 + dx * Math.sin(a) + dy * Math.cos(a) };
}
export function canvasToEl(l, p) {
  const s = boxOf(l), f = elScale(l), a = -(l.rot || 0) * Math.PI / 180, dx = p.x - (l.x + s.w / 2), dy = p.y - (l.y + s.h / 2);
  let x = dx * Math.cos(a) - dy * Math.sin(a) + s.w / 2, y = dx * Math.sin(a) + dy * Math.cos(a) + s.h / 2;
  if (l.flipX) x = s.w - x; if (l.flipY) y = s.h - y;
  return { x: x / f, y: y / f };
}

// ---- 굽기 ----
async function ready(e) {
  if (e.type === 'pic' && e.mediaId) await ensureBitmap(e.mediaId);
  if (hasText(e)) { try { await loadProjectFonts(); if (e.type === 'bubble') await document.fonts.load(`${e.bold ? '700 ' : ''}${e.size || 32}px ${e.font || '"Malgun Gothic", sans-serif'}`, e.text || '가'); } catch (_) { /* 글꼴을 못 불러오면 기본 글꼴로 */ } }
}
// 요소가 그려질 수 있는 곳 (넉넉히). 말풍선은 꼬리·그림자·번짐·넘친 대사까지
function roomOf(e) {
  let x0 = e.x, y0 = e.y, x1 = e.x + e.w, y1 = e.y + e.h, m = 0;
  if (e.type === 'bubble') { if (e.tail && Number.isFinite(e.tx)) { x0 = Math.min(x0, e.tx); y0 = Math.min(y0, e.ty); x1 = Math.max(x1, e.tx); y1 = Math.max(y1, e.ty); } m = Math.max(e.w, e.h) * 0.15 + (e.bw || 0) * 3 + Math.abs(e.sh || 0) + (e.soft || 0) * 3 + (e.size || 32) * 2 + 8; }
  else if (e.type === 'shape') m = e.bw ? e.bw / 2 + 2 : 0;
  else if (e.type === 'pic' && e.ol) m = Math.max(e.w, e.h) * 0.07 + 2;
  return [Math.floor(x0 - m), Math.floor(y0 - m), Math.ceil(x1 + m), Math.ceil(y1 + m)];
}
// 그림에서 실제로 칠해진 곳 [x0, y0, x1, y1] (화소). 하나도 없으면 null
function inked(cv) {
  const W = cv.width, H = cv.height, d = new Uint32Array(cv.getContext('2d').getImageData(0, 0, W, H).data.buffer); let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) { const o = y * W; let a = -1, b = -1; for (let x = 0; x < W; x++) if (d[o + x] >>> 24) { a = x; break; } if (a < 0) continue; for (let x = W - 1; x >= a; x--) if (d[o + x] >>> 24) { b = x; break; } if (a < x0) x0 = a; if (b > x1) x1 = b; if (y < y0) y0 = y; y1 = y; }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}
const mkc = (w, hh) => { const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(w)); t.height = Math.max(1, Math.round(hh)); return t; };
// 요소를 그림으로: { cv, k, x0, y0 } (x0, y0 = 그림 왼쪽 위의 요소 자리). 말풍선은 그려진 곳만 남겨요 (넘쳐서 잘렸으면 넓혀서 다시)
async function bake(e) {
  await ready(e); let [x0, y0, x1, y1] = roomOf(e), k = 1, cv = null, t = null;
  for (let grow = 0; ; grow++) {
    k = Math.min(1, 8000 / Math.max(1, x1 - x0), 8000 / Math.max(1, y1 - y0)); cv = mkc((x1 - x0) * k, (y1 - y0) * k);
    const g = cv.getContext('2d', { willReadFrequently: e.type === 'bubble' }); g.scale(k, k); g.translate(-x0, -y0); g.imageSmoothingQuality = 'high'; renderEl(g, e);
    if (e.type !== 'bubble') return { cv, k, x0, y0 };
    t = inked(cv); if (!t || grow >= 2 || !(t[0] <= 0 || t[1] <= 0 || t[2] >= cv.width || t[3] >= cv.height)) break;
    const m = Math.max(x1 - x0, y1 - y0); x0 -= m; y0 -= m; x1 += m; y1 += m;
  }
  if (!t) t = [0, 0, cv.width, cv.height];
  const lx0 = x0 + Math.floor(t[0] / k), ly0 = y0 + Math.floor(t[1] / k), lx1 = x0 + Math.ceil(t[2] / k), ly1 = y0 + Math.ceil(t[3] / k), out = mkc((lx1 - lx0) * k, (ly1 - ly0) * k);
  out.getContext('2d').drawImage(cv, -(lx0 - x0) * k, -(ly0 - y0) * k); return { cv: out, k, x0: lx0, y0: ly0 };
}
const pngOf = cv => new Promise(r => cv.toBlob(r, 'image/png'));
const saveCv = async (cv, name) => { const m = await addMedia(new File([await pngOf(cv)], name.replace(/[\\/:*?"<>|]/g, '_') + '.png', { type: 'image/png' }), null, { hidden: true }); await ensureBitmap(m.id); return m; };

// 새 요소 레이어: e는 그림판 자리로 받아요. 맨 위에 올리고 골라요
export const addEl = (c, e, label, o = {}) => pendRec(addEl0(c, e, label, o));   // 굽는 사이에 누른 Ctrl+Z는 레이어가 들어간 뒤에
async function addEl0(c, e, label, o) {
  e = clone(e); delete e.rot; const b = await bake(e), m = await saveCv(b.cv, elName(e)); if (!state.project.canvases.includes(c)) return null;
  shift(e, -b.x0, -b.y0);
  const l = { id: uid('l'), name: elName(e), mediaId: m.id, x: b.x0, y: b.y0, scale: 1 / b.k, ek: b.k, rot: 0, opacity: o.opacity ?? 1, visible: true, locked: false, el: e, elm: m.id };
  c.layers.push(l); if (state.project.activeCanvas === c.id) state.project.sel = l.id; commit(label); return l;
}
// 키운 만큼 요소를 키워요 (자리·크기·꼬리, 글자 크기와 선 굵기까지)
function growEl(e, f) {
  for (const k of ['x', 'y', 'w', 'h', 'tx', 'ty']) if (typeof e[k] === 'number') e[k] = r3(e[k] * f);
  for (const k of e.type === 'bubble' ? ['size', 'bw', 'sw', 'sh', 'soft'] : e.type === 'shape' ? ['bw'] : []) if (e[k]) e[k] = Math.round(e[k] * f * 10) / 10;
}
// 요소 레이어를 새 값으로 다시 구워요. 화면에서 몸통 가운데 자리·돌리기·뒤집기는 그대로예요.
// patch = 바꿀 값이나 요소를 고치는 함수. fold = 모서리로 키운 배율을 요소 크기에 넣어 또렷하게. quiet = 기록하지 않아요 (여럿을 고친 뒤 한 번에 기록할 때)
// 차례로 하나씩 (빨리 여러 번 바꿔도 앞의 것이 지워지지 않게)
let Q = Promise.resolve(), baked = 0;
export const reEl = (id, patch, label, o = {}) => pendRec(Q = Q.then(() => reEl0(id, patch, label, o)).catch(e => { console.error(e); }));
async function reEl0(id, patch, label, { fold = false, quiet = false } = {}) {
  const c = state.project.canvases.find(c => c.layers.some(l => l.id === id)), l = c && c.layers.find(l => l.id === id); if (!isEl(l)) return null;
  const old = l.el, e = clone(old); if (typeof patch === 'function') patch(e); else Object.assign(e, patch || {});
  const f0 = elScale(l), grow = fold && Math.abs(f0 - 1) > 0.005, fNew = grow ? 1 : f0; if (grow) growEl(e, f0);
  if (!grow && JSON.stringify(e) === JSON.stringify(old)) { if (fold && !quiet) commit(label); return l; }   // 다시 구울 것이 없으면 (옮긴 것만 기록)
  const b = await bake(e), m = await saveCv(b.cv, elName(e));
  // 가림막도 새 그림 자리에 맞춰 옮겨요 (늘어난 곳은 보이게). 바꿔 끼우기 전에 만들어 두어 잠깐이라도 어긋나 보이지 않게
  const M0 = media(l.mediaId), k0 = l.ek || 1, mask0 = l.maskId, k1 = grow ? f0 : 1;
  const off = { x: mid(e).x - mid(old).x * k1 - b.x0, y: mid(e).y - mid(old).y * k1 - b.y0 };   // 옛 요소 자리 p → 새 요소 자리 p × k1 + off
  const mask = mask0 && M0 ? await moveMask(mask0, m, off.x * b.k, off.y * b.k, M0.w / k0 * k1 * b.k, M0.h / k0 * k1 * b.k, elName(e)) : null;
  const l2 = c.layers.find(x => x.id === id); if (!state.project.canvases.includes(c) || l2 !== l || l.el !== old || !isEl(l)) return null;   // 그사이 되돌렸거나 다른 도구가 그림을 바꿨어요
  // 붙잡는 곳: 고치기 전 몸통 가운데가 지금 화면에 있는 자리에 새 몸통 가운데가 오게 (글자에 맞추기의 반올림으로 조금씩 밀리지 않게)
  const P = elToCanvas(l, mid(old)), m0 = l.mediaId;
  shift(e, -b.x0, -b.y0); l.el = e; l.mediaId = l.elm = m.id; l.ek = b.k; l.scale = fNew / b.k;
  const q = elToCanvas({ ...l, x: 0, y: 0 }, mid(e)); l.x = r3(P.x - q.x); l.y = r3(P.y - q.y);
  if (mask && l.maskId === mask0) l.maskId = mask;
  if (l.name === elName(old)) l.name = elName(e);
  if (!quiet) commit(label); dropBitmap(m0); if (++baked % 20 === 0) tidyMedia();
  return l;
}

// ---- 대사 번역·다듬기 (8.x 이미지 편집의 'AI로 번역·다듬기'·'페이지 번역'): 고른 말풍선·글자 레이어, 없으면 이 그림판의 대사 모두 ----
const txOf = l => (isText(l) ? String(l.text.text || '') : isEl(l) && l.el.type === 'bubble' ? String(l.el.text || '') : '');
export const txLayers = (c = canvasOf()) => { if (!c) return { ls: [], all: false }; const has = l => !!txOf(l).trim() && !l.locked, p = picked().filter(has); return p.length ? { ls: p, all: false } : { ls: c.layers.filter(l => l.visible && has(l)), all: true }; };
export function aiTextLayers() {
  const c = canvasOf(), { ls, all } = txLayers(c); if (!ls.length) { toast('대사가 적힌 말풍선이나 글자가 없어요.'); return; }
  const ctx = c.layers.filter(l => !ls.includes(l) && txOf(l).trim()).map(txOf);
  // 한 번에 다시 굽고 기록은 하나로 (말풍선은 '글자에 맞춰 크기 자동 조절'이 켜져 있으면 새 대사에 맞춰요)
  const put = (vals, label) => pendRec(Promise.all(ls.map((l, i) => { const v = vals[i]; if (typeof v !== 'string' || !v.trim()) return null; return isText(l) ? retext(l.id, { text: v }, label, false, true) : reEl(l.id, x => { x.text = v; if (x.auto) fitText(x); }, label, { quiet: true }); })).then(() => { if (state.project.canvases.includes(c)) commit(label); }));
  aiTextDialog({ es: ls.map(l => ({ type: isText(l) ? 'text' : 'bubble', text: txOf(l) })), ctx, all, put });
}

// ---- 화면에서 ----
// 고치는 동안 화면에서만 바로 그려요 (view.live = { id, el })
export function drawElLive(g, l, e) {
  const s = boxOf(l), f = elScale(l); g.save(); g.globalAlpha = l.opacity; if (l.blend) g.globalCompositeOperation = l.blend;
  g.translate(l.x + s.w / 2, l.y + s.h / 2); g.rotate((l.rot || 0) * Math.PI / 180); g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1); g.translate(-s.w / 2, -s.h / 2); g.scale(f, f);
  try { renderEl(g, e); } catch (_) { /* 그리다 만 값이면 구운 그림이 다음에 보여요 */ } g.restore();
}
const liveOf = l => (view.live && view.live.id === l.id && view.live.el) || l.el;
// 말풍선 꼬리 끝 (노란 점): 끌어서 말하는 사람 쪽으로
export function tailAt(l) { if (!isEl(l) || l.el.type !== 'bubble') return null; const e = liveOf(l); return e.tail && Number.isFinite(e.tx) ? elToCanvas(l, { x: e.tx, y: e.ty }) : null; }
export function drawTail(g, l) {
  const p = l && l.visible && !l.locked && tailAt(l); if (!p) return; const px = 1 / view.zoom;
  g.save(); g.beginPath(); g.arc(p.x, p.y, 5 * px, 0, Math.PI * 2); g.fillStyle = '#d3a94e'; g.fill(); g.lineWidth = 1.2 * px; g.strokeStyle = '#ffffff'; g.stroke(); g.restore();
}
export function tailDown(e, l, p, at) {
  const t = tailAt(l); if (!t || l.locked || Math.hypot(p.x - t.x, p.y - t.y) * view.zoom > 9) return false;
  const lv = view.live = { id: l.id, el: clone(l.el) }; let moved = false; moveStart([l.id]);   // 끄는 동안 다른 레이어는 그려 둔 것을 써요
  drag(e, ev => { const q = canvasToEl(l, at(ev)); lv.el.tx = r3(q.x); lv.el.ty = r3(q.y); moved = true; drawSoon(); }, async () => {
    moveEnd(); try { if (moved) await reEl(l.id, { tx: lv.el.tx, ty: lv.el.ty }, '말풍선 꼬리'); } finally { if (view.live === lv) view.live = null; draw(); emit(); }
  });
  return true;
}
// 그 자리에서 고치기 (두 번 누르기·Enter): 말풍선 대사와 카메라 틀의 글. 바깥을 누르거나 Esc·Ctrl+Enter로 끝내요
export function editEl(l) {
  const wrap = viewWrap(), c = canvasOf(); if (!isEl(l) || !wrap || !c) return false;
  if (!hasText(l.el)) { showProps(); return false; }
  if (l.locked) { toast('잠긴 레이어예요.', 'err'); return false; }
  const ed = textEditor; if (ed.get()) ed.get().blur();
  const e0 = l.el, lv = view.live = { id: l.id, el: clone(e0) }, z = view.zoom, f = elScale(l), W = wrap.clientWidth, H = wrap.clientHeight, bub = e0.type === 'bubble';
  const dark = v => { const m = /^#?([0-9a-f]{6})$/i.exec(v || ''); if (!m) return false; const n = parseInt(m[1], 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) < 128; };
  const fg = bub ? e0.color || '#111111' : e0.color || '#ffffff', bg = bub && (e0.fop ?? 100) > 50 ? e0.fill || '#ffffff' : dark(fg) ? '#ffffff' : '#222222';
  const place = () => { const e = lv.el, p = elToCanvas(l, bub ? mid(e) : { x: e.x + e.w / 2, y: e.y + e.h * 0.12 }), w = clamp((bub ? e.w : e.w * 0.6) * f * z, 160, Math.max(160, W - 16)), hh = clamp(bub ? e.h * f * z : 48, 48, Math.max(48, H - 16));
    Object.assign(ta.style, { width: w + 'px', height: hh + 'px', left: clamp(view.ox + p.x * z - w / 2, 8, Math.max(8, W - w - 8)) + 'px', top: clamp(view.oy + p.y * z - hh / 2, 8, Math.max(8, H - hh - 8)) + 'px' }); };
  const ta = h('textarea.cut-edit', { 'aria-label': bub ? '대사 바로 고치기' : '틀 글 바로 고치기', value: e0.text || '', spellcheck: false, placeholder: bub ? '대사를 적어요' : '틀에 적을 글',
    style: `font:${e0.bold ? 700 : 400} ${clamp((bub ? e0.size || 32 : 18) * (bub ? f * z : 1), 12, 44)}px ${(bub && e0.font) || 'sans-serif'};color:${fg};background:${bg}`,
    oninput: () => { lv.el.text = ta.value; if (bub && lv.el.auto) fitText(lv.el); place(); draw(); },
    onkeydown: ev => { ev.stopPropagation(); if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey || !bub))) { ev.preventDefault(); ta.blur(); } },
    onblur: async () => {
      if (ed.get() !== ta) return; ed.set(null); ta.remove(); const e = lv.el;
      try { if (c.layers.includes(l) && (e.text || '') !== (e0.text || '')) await reEl(l.id, { text: e.text, x: e.x, y: e.y, w: e.w, h: e.h, ...(bub ? { tx: e.tx, ty: e.ty } : {}) }, bub ? '대사 고치기' : '틀 글 고치기'); }
      finally { if (view.live === lv) view.live = null; emit(); draw(); const a = document.activeElement, cv = wrap.querySelector('canvas.viewport'); if (cv && (!a || a === document.body)) cv.focus({ preventScroll: true }); }
    } });
  place(); ed.set(ta); wrap.append(ta); ta.focus(); ta.select(); draw();
  return true;
}
function showProps() { const t = document.querySelector('.zone-tab[data-panel="props"]'); if (t) t.click(); }

// ---- 넣기 ----
// 새 말풍선: 기본 생김새 위에 ★ 기본 모양(없으면 마지막에 쓴 설정)을, 그 위에 고른 종류를 입혀요 (컷 작업실과 같은 설정을 같이 써요)
const lineUnit = c => Math.max(2, Math.round(U(c) / 300)) / 3;
const unitLook = (c, p) => ({ ...p, ...(typeof p.bw === 'number' ? { bw: Math.round(p.bw * lineUnit(c) * 2) / 2 } : {}) });
function newBubble(c, d, look, mine) {
  const u = U(c), star = defLook('bubble');
  return { type: 'bubble', text: '대사', size: Math.round(u / 26), auto: true, ...unitLook(c, PRESETS[0].props), ...(star || lastOf('bubble', { w: u })), ...(look ? unitLook(c, look) : {}), ...(mine || {}), seed: 1 + Math.floor(Math.random() * 99999),
    x: Math.round(d.x), y: Math.round(d.y), w: Math.round(d.w), h: Math.round(d.h), tx: Math.round(d.x + d.w * 0.28), ty: Math.round(d.y + d.h + Math.min(d.h * 0.32, u * 0.08)) };
}
const BUB_LAST = ['shape', 'size', 'color', 'bold', 'vert', 'font', 'sw', 'sc', 'tail', 'tailKind', 'tailW', 'tailBend', 'wob', 'auto', 'line', 'bw', 'bc', 'fill', 'fill2', 'fop', 'soft', 'sh', 'dbl'], PER_W = ['size', 'bw', 'sw'];
// 바꾼 말풍선 설정은 다음 말풍선에도 (컷 작업실과 같이 기억해요. 크기·굵기는 그림판 크기에 대한 비율로)
function remember(c, e, keys) {
  const all = { ...(settings.get('cutLast') || {}) }, cur = { ...(all.bubble || {}) }, u = U(c); let n = 0;
  for (const k of keys) { if (!BUB_LAST.includes(k)) continue; const v = e[k]; n++; if (v == null) delete cur[k]; else cur[k] = PER_W.includes(k) && typeof v === 'number' ? v / u : v; }
  if (n) settings.set('cutLast', { ...all, bubble: cur });
}
const where = at => (at && typeof at.x === 'number' ? at : viewCenter());
export async function addBubble(at, look, mine) {
  const c = canvasOf(); if (!c) { toast('먼저 그림을 열어 주세요.'); return null; }
  const u = U(c), p = where(at), w = Math.round(u * 0.3), hh = Math.round(w * 0.58), e = newBubble(c, { x: p.x - w / 2, y: p.y - hh / 2, w, h: hh }, look, mine);
  const l = await addEl(c, e, '말풍선 넣기'); if (l) setTimeout(() => { if (canvasOf() && canvasOf().layers.includes(l)) editEl(l); }, 30);
  return l;
}
// box = 끌어서 정한 자리 (도형 도구), look = 칠·테두리 (op는 레이어 불투명도로)
export function addShape(kind, at, box, look = {}) {
  const c = canvasOf(); if (!c) return null; const u = U(c), p = where(at), w = Math.round(u * 0.25), hh = kind === 'arrow' ? Math.round(w * 0.55) : w, { op, ...lk } = look;
  const e = { type: 'shape', kind, x: Math.round(p.x - w / 2), y: Math.round(p.y - hh / 2), w, h: hh, fill: '#ffffff', bc: '#111111', bw: Math.max(2, Math.round(u / 200)), ...(box || {}), ...lk };
  return addEl(c, e, '도형 넣기', op != null ? { opacity: op } : {});
}
export function addScreen() { const c = canvasOf(); if (!c) return null; return addEl(c, { type: 'shape', kind: 'rect', x: 0, y: 0, w: c.w, h: c.h, fill: '#000000', bw: 0, screen: true }, '색 화면 넣기', { opacity: 0.5 }); }
// 그라디언트 화면: 아래쪽부터 검게 서서히 (물드는 쪽·끝 색은 속성 칸에서)
export function addGradScreen() { const c = canvasOf(); if (!c) return null; return addEl(c, { type: 'shape', kind: 'rect', x: 0, y: 0, w: c.w, h: c.h, fill: '#000000', bw: 0, screen: true, grad: true, gdir: 'up' }, '그라디언트 화면 넣기', { opacity: 0.8 }); }
export function addFrame(kind) { const c = canvasOf(); if (!c) return null; return addEl(c, { type: 'frame', kind, x: 0, y: 0, w: c.w, h: c.h, color: '#ffffff' }, '카메라 틀 넣기'); }
export function addLines() { const c = canvasOf(); if (!c) return null; return addEl(c, { type: 'lines', x: 0, y: 0, w: c.w, h: c.h, color: '#111111', count: 90, hole: 45, thick: 1, seed: 1 + Math.floor(Math.random() * 99999) }, '집중선 넣기'); }
// 글자로 만드는 효과음: 글자 레이어로 (글자 도구로 넣은 것과 같아요)
export function addSfxText(i, at) {
  const c = canvasOf(), sp = SFX_PRESETS[i]; if (!c || !sp) return null; const p = where(at);
  return addText(c, { ...textLook(c), ...presetPatch(c, sp), text: sp.text, id: uid('t'), seed: 1 + Math.floor(Math.random() * 999) }, p.x, p.y);
}
// 효과음 탭의 그림 효과음: 그림판 짧은 쪽의 3분의 1쯤 되는 넓이로. 나중에 먹선·흰 테두리·흰펜으로 바꿔요
export function placeSfxPic(mediaId, look, at) {
  const c = canvasOf(), m = media(mediaId); if (!c || !m) return null; const k = Math.sqrt(Math.pow(U(c) * 0.32, 2) / (m.w * m.h)), w = Math.round(m.w * k), hh = Math.round(m.h * k), p = where(at);
  return addEl(c, { type: 'pic', mediaId, x: Math.round(p.x - w / 2), y: Math.round(p.y - hh / 2), w, h: hh, ...look }, '효과음 넣기');
}
export const openSfxTab = () => showSfxTab();

// 넣기 메뉴들 (위쪽 줄 단추, 레이어 메뉴, 우클릭이 같이 써요). at = 넣을 자리 (없으면 보이는 곳 가운데)
export function bubbleMenu(x, y, at) {
  const mine = styles().filter(s => s.type === 'bubble');
  showMenu([{ head: '말풍선' }, { label: '말풍선 (기본 모양)', keys: keysOf('layer.addBubble'), run: () => addBubble(at) }, ...PRESETS.slice(1).map(pr => ({ label: pr.name, run: () => addBubble(at, pr.props) })),
    ...(mine.length ? ['-', { head: '내 모양' }, ...mine.map(st => ({ label: st.name, run: () => addBubble(at, null, st.props) }))] : [])], x, y);
}
export function sfxMenu(x, y, at) { showMenu([{ head: '글자로 만드는 효과음' }, ...SFX_PRESETS.map((sp, i) => ({ label: sp.n, run: () => addSfxText(i, at) })), '-', { label: '그림 효과음 고르기 (효과음 탭)', run: openSfxTab }], x, y); }
export function shapeMenu(x, y, at) {
  showMenu([{ head: '도형 (나중에 고칠 수 있어요)' }, ...SHAPE_KINDS.map(([k, t]) => ({ label: t, run: () => addShape(k, at) })), '-', { label: '색 화면 (검정·흰색·원하는 색으로 덮기)', run: addScreen }, { label: '그라디언트 화면 (한쪽에서 서서히)', run: addGradScreen }, { label: '집중선', run: addLines }], x, y);
}
// 우클릭 '여기에 효과음·도형 넣기': 누른 자리에
export function insertMenu(x, y, at) {
  showMenu([{ head: '글자로 만드는 효과음' }, ...SFX_PRESETS.map((sp, i) => ({ label: sp.n, run: () => addSfxText(i, at) })), { label: '그림 효과음 고르기 (효과음 탭)', run: openSfxTab }, '-', { head: '도형' }, ...SHAPE_KINDS.map(([k, t]) => ({ label: t, run: () => addShape(k, at) }))], x, y);
}
export function frameMenu(x, y) { showMenu([{ head: '카메라 틀 (그림판 전체에)' }, ...FRAME_KINDS.map(([k, t]) => ({ label: t, run: () => addFrame(k) }))], x, y); }
// 메뉴 막대·명령 찾기에서 부르면: 마지막으로 누른 자리 근처에
let lastPtr = null; addEventListener('pointerdown', e => { lastPtr = [e.clientX, e.clientY]; }, true);
export const menuXY = () => { const w = viewWrap(), r = w && w.getBoundingClientRect(); return lastPtr || (r ? [r.left + r.width / 2 - 90, r.top + 40] : [innerWidth / 2, innerHeight / 3]); };

// ---- 속성 칸 (컷 작업실의 요소 칸과 같은 값들): 바꿀 때마다 다시 구워요. 막대를 끄는 동안은 그림판에 바로 보여요 ----
const FIT = new Set(['text', 'size', 'font', 'bold', 'vert', 'shape']);
const swatches = new Map();
function swatch(key, w, hh, paint) { let c = swatches.get(key); if (!c) { c = mkc(w, hh); try { paint(c.getContext('2d')); } catch (_) { /* 견본만 비어요 */ } if (swatches.size > 80) swatches.clear(); swatches.set(key, c); } return copyCv(c); }   // 견본은 한 번만 그리고 복사해서 써요
const copyCv = c => { const t = mkc(c.width, c.height); t.getContext('2d').drawImage(c, 0, 0); return t; };
const bubSample = (props, key) => swatch(key, 112, 80, g => { g.scale(0.5, 0.5); renderEl(g, { type: 'bubble', x: 22, y: 12, w: 180, h: 104, seed: 12, tx: 58, ty: 152, tail: true, text: '가', size: 38, bold: true, ...props, bw: (props.bw ?? 3) * 1.4 }); });
export function elSec(c, l) {
  const e = l.el, T = e.type;
  // mem = 다음 말풍선에도 기억할 값 (따로 안 주면 바꾼 값 그대로)
  // 구워지는 동안에도 바뀐 모양을 그림판에 바로 보여요
  // 함께 고른 같은 종류의 요소(말풍선 여럿 등)에도 같이 넣어요 (컷 작업실처럼). 대사는 이 말풍선만. 기록은 한 번에
  const peers = () => picked().filter(x => x !== l && isEl(x) && x.el.type === T && !x.locked && c.layers.includes(x));
  const set = (patch, label, mem) => {
    const fn = typeof patch === 'function', apply = x => { if (fn) patch(x); else Object.assign(x, patch); if (T === 'bubble' && x.auto && (fn || Object.keys(patch).some(k => FIT.has(k)))) fitText(x); };
    const pv = clone(l.el); apply(pv); const lv = view.live = { id: l.id, el: pv }; draw();
    mem = mem || (fn ? {} : patch); if (T === 'bubble') remember(c, mem, Object.keys(mem));
    const end = () => { if (view.live === lv) { view.live = null; draw(); } }, more = !fn && 'text' in patch ? [] : peers();
    if (!more.length) return reEl(l.id, apply, label).then(end);
    const ts = [l, ...more], was = ts.map(x => JSON.stringify(x.el)), now = () => ts.map(x => { const y = c.layers.find(z => z.id === x.id); return y && JSON.stringify(y.el); });
    return pendRec(Promise.all(ts.map(x => reEl(x.id, apply, label, { quiet: true }))).then(() => { if (now().some((j, i) => j && j !== was[i])) commit(`${label} (${ts.length}개)`); end(); }));
  };
  const live = patch => { const x = { ...clone(l.el), ...patch }; if (T === 'bubble' && x.auto && Object.keys(patch).some(k => FIT.has(k))) fitText(x); view.live = { id: l.id, el: x }; draw(); };
  const num = (label, k, step = 1, lim = {}) => h('label.field', null, h('span.field-name.w', null, label), h('input.num', { type: 'number', value: rd(e[k] ?? lim.def ?? 0), step, min: lim.min, max: lim.max, 'aria-label': lim.aria || label, onchange: ev => { const v = parseFloat(ev.target.value); if (!isNaN(v)) set(lim.put ? x => lim.put(x, clamp(v, lim.min ?? -1e6, lim.max ?? 1e6)) : { [k]: clamp(v, lim.min ?? -1e6, lim.max ?? 1e6) }, label); } }));
  const chk = (label, k, title, on) => h('label.check', { title }, h('input', { type: 'checkbox', checked: !!e[k], 'aria-label': label, onchange: ev => set(on ? x => on(x, ev.target.checked) : { [k]: ev.target.checked }, label, { [k]: ev.target.checked }) }), label);
  const col = (label, k, def) => h('label.field', null, h('span.field-name.w', null, label), h('input', { type: 'color', value: e[k] || def, 'aria-label': label, oninput: ev => live({ [k]: ev.target.value }), onchange: ev => set({ [k]: ev.target.value }, label) }));
  const sel = (label, k, opts, def) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: ev => set({ [k]: ev.target.value }, label) }, opts.map(([v, t]) => h('option', { value: v, selected: (e[k] ?? def) === v }, t))));
  const rng = (label, k, lim) => { const out = h('span.field-unit', null, String(e[k] ?? lim.def ?? 0)); return h('label.field', null, h('span.field-name.w', { style: 'min-width:62px' }, label), h('input.range', { type: 'range', min: lim.min, max: lim.max, step: lim.step || 1, value: e[k] ?? lim.def ?? 0, 'aria-label': label, oninput: ev => { live({ [k]: +ev.target.value }); out.textContent = ev.target.value; }, onchange: ev => set({ [k]: +ev.target.value }, label) }), out); };
  const btn = (label, title, fn) => h('button.btn.small', { title, onclick: fn }, label);
  const fill2 = (def, label = '아래쪽 색') => h('label.check', { title: '아래로 갈수록 다른 색으로 물들어요' }, h('input', { type: 'checkbox', checked: !!e.fill2, 'aria-label': label + ' 쓰기', onchange: ev => set({ fill2: ev.target.checked ? def : '' }, label) }), e.fill2 ? h('input', { type: 'color', value: e.fill2, 'aria-label': label, onchange: ev => set({ fill2: ev.target.value }, label) }) : label);
  const boxWH = () => { const put = k => (x, v) => { const m = mid(x); x[k] = v; if (k === 'w') x.x = m.x - v / 2; else x.y = m.y - v / 2; delete x.auto; }; return h('div.field-row', null, num('가로', 'w', 1, { min: 16, max: 20000, put: put('w') }), num('세로', 'h', 1, { min: 16, max: 20000, put: put('h') })); };
  const fitCanvas = () => btn('그림판에 꼭 맞추기', '그림판 전체를 덮게 자리와 크기를 맞춰요', () => fitToCanvas(c, l));
  const n = peers().length, out = [h('h3.sec', null, e.screen ? (e.grad ? '그라디언트 화면' : '색 화면') : EL_NAME[T] || '요소'), n ? h('p.panel-note', null, `아래 설정은 고른 ${EL_NAME[T] || '요소'} ${n + 1}개에 함께 들어가요${T === 'bubble' ? ' (대사는 이 말풍선만)' : ''}.`) : null];
  if (T === 'bubble') {
    const ta = h('textarea.text.area', { rows: 3, 'aria-label': '대사', value: e.text || '', oninput: () => live({ text: ta.value }), onchange: () => set({ text: ta.value }, '대사 고치기'), onblur: () => { if (ta.value === (e.text || '') && view.live && view.live.id === l.id) { view.live = null; draw(); } } });
    const mine = styles().filter(s => s.type === 'bubble');
    out.push(h('div.bub-grid', { role: 'group', 'aria-label': '말풍선 종류' }, PRESETS.map((pr, i) => h('button.bub-pre', { title: pr.name, 'aria-label': pr.name + ' 말풍선', onclick: () => set(unitLook(c, pr.props), '말풍선 종류') }, bubSample(pr.props, 'p' + i)))),
      h('label.stack', null, h('span.field-name', null, '대사'), ta),
      h('div.btn-row', null, btn('AI로 번역·다듬기…', `이 말풍선 대사를 제미나이로 번역하거나 더 짧게·자연스럽게 다듬어요. 후보 셋 중에 골라요 (${keysOf('layer.aiText') || '레이어 메뉴'})`, () => aiTextLayers())),
      h('div.btn-row', null, btn('그 자리에서 고치기', '그림판 위에서 바로 고쳐요 (Enter, 말풍선을 두 번 누르기)', () => editEl(l)), btn('글자에 맞추기', '대사가 넉넉히 들어가게 말풍선 크기를 맞춰요', () => set(x => fitText(x), '글자에 맞추기')), btn('다르게 그리기', '같은 모양을 손으로 다시 그린 것처럼 조금 다르게 그려요', () => set({ seed: 1 + Math.floor(Math.random() * 99999) }, '다르게 그리기'))),
      h('div.field-row', null, num('글자 크기', 'size', 1, { min: 4, max: 1200 }), h('label.field', null, h('span.field-name.w', null, '글꼴'), fontSel(e.font, v => set({ font: v }, '글꼴')))),
      h('div.field-row', null, col('글자색', 'color', '#111111'), chk('굵게', 'bold')),
      h('div.field-row', null, chk('세로쓰기', 'vert'), h('span')),
      chk('글자에 맞춰 크기 자동 조절', 'auto', '대사·글자 크기·글꼴·모양을 바꾸면 말풍선 크기가 글자에 맞춰 저절로 바뀌어요. 가로·세로를 손으로 바꾸면 꺼져요.', (x, v) => { x.auto = v; if (v) fitText(x); }),
      h('h3.sec', null, '모양과 선'),
      h('div.field-row', null, sel('모양', 'shape', BUB_SHAPES, 'ellipse'), sel('선', 'line', LINES, 'pen')),
      h('div.field-row', null, num('굵기', 'bw', 0.5, { min: 0, max: 80, def: 3 }), col('선 색', 'bc', '#111111')),
      h('div.field-row', null, col('바탕색', 'fill', '#ffffff'), fill2('#ffd3e4')),
      rng('진하기 %', 'fop', { min: 0, max: 100, step: 5, def: 100 }), rng('번짐', 'soft', { min: 0, max: 40 }), rng('손맛 %', 'wob', { min: 0, max: 100, step: 5, def: 40 }), rng('그림자', 'sh', { min: -60, max: 60 }),
      chk('겹줄 (안쪽에 가는 선 하나 더)', 'dbl'),
      h('h3.sec', null, '꼬리'),
      h('div.field-row', null, chk('꼬리', 'tail', null, (x, v) => { x.tail = v; if (v && !Number.isFinite(x.tx)) { x.tx = x.x + x.w * 0.28; x.ty = x.y + x.h * 1.3; } }), sel('종류', 'tailKind', TAILS, e.shape === 'cloud' ? 'dots' : 'point')),
      rng('굵기 %', 'tailW', { min: 4, max: 70, step: 2, def: 20 }), rng('휘어짐', 'tailBend', { min: -100, max: 100, step: 5, def: 28 }),
      h('p.panel-note', null, '꼬리 끝의 노란 점을 끌어 말하는 사람 쪽으로 돌려요. 대사는 말풍선을 두 번 누르거나 Enter를 눌러 그 자리에서 고쳐요.'),
      boxWH(),
      h('h3.sec', null, '내 모양 (컷 작업실과 같이 써요)'),
      mine.length ? h('div.bub-grid', { role: 'group', 'aria-label': '내 말풍선 모양' }, mine.map(st => h('button.bub-pre', { title: `'${st.name}' 모양 입히기`, 'aria-label': st.name + ' 모양 입히기', onclick: () => set({ ...st.props }, '내 모양 입히기') }, bubSample(st.props, 'my' + JSON.stringify(st.props))))) : null,
      h('div.btn-row', null, btn('지금 모양 저장', '지금 말풍선의 글자 크기·색·모양·선을 이름 붙여 저장해요. 컷 작업실의 말풍선에도 쓸 수 있어요.', async () => { const name = await askText('내 모양 이름', '기본 말풍선', '저장'); if (!name) return; const props = {}; ['shape', 'size', 'color', 'bold', 'vert', 'font', 'sw', 'sc', 'tailKind', 'tailW', 'tailBend', 'wob', 'line', 'bw', 'bc', 'fill', 'fill2', 'fop', 'soft', 'sh', 'dbl'].forEach(k => { if (e[k] !== undefined) props[k] = e[k]; }); settings.set('cutStyles', [...styles().filter(x => !(x.type === 'bubble' && x.name === name)), { name, type: 'bubble', props }]); emit(); toast(`'${name}' 모양을 저장했어요.`); })));
  } else if (T === 'shape') {
    out.push(e.screen ? null : sel('모양', 'kind', SHAPE_KINDS, 'rect'),
      h('div.field-row', null, h('label.check', null, h('input', { type: 'checkbox', checked: !!e.fill, 'aria-label': '칠하기', onchange: ev => set({ fill: ev.target.checked ? '#ffffff' : '' }, '칠하기') }), '칠하기'), e.fill ? h('input', { type: 'color', value: e.fill, 'aria-label': '칠 색', oninput: ev => live({ fill: ev.target.value }), onchange: ev => set({ fill: ev.target.value }, '칠 색') }) : h('span')),
      e.grad ? sel('물드는 쪽', 'gdir', GDIRS, 'down') : null,
      e.fill ? h('div.field-row', null, fill2(e.grad ? '#ffffff' : '#000000', e.grad ? '끝 색 (안 쓰면 투명)' : undefined), h('span')) : null,
      h('div.field-row', null, num('테두리', 'bw', 1, { min: 0, max: 200 }), col('테두리색', 'bc', '#111111')),
      boxWH(), e.screen ? h('div.btn-row', null, fitCanvas()) : null,
      h('p.panel-note', null, e.screen ? '그림 전체를 덮는 색이에요. 레이어 칸의 불투명도와 섞는 법(곱하기·스크린 등)으로 분위기를 바꿔요.' : '모서리를 끌면 통째로 커지고(테두리 굵기도 함께), 위 동그라미로 돌려요. 가로·세로 칸으로 비율을 바꿔요.'));
  } else if (T === 'frame') {
    out.push(sel('틀', 'kind', FRAME_KINDS, 'viewfinder'),
      h('div.field-row', null, col('색', 'color', '#ffffff'), e.kind === 'letterbox' || e.kind === 'film' ? col('띠 색', 'color2', '#000000') : e.kind === 'polaroid' ? col('종이 색', 'color2', '#f7f4ec') : h('span')),
      e.kind === 'letterbox' ? num('띠 높이 %', 'bar', 1, { min: 2, max: 40, def: 12 }) : null,
      FRAME_TEXT.includes(e.kind) ? h('label.field', null, h('span.field-name.w', null, '적힌 글'), h('input.text', { type: 'text', value: e.text || '', placeholder: { vhs: 'AM 12:00  JAN. 01 2026', cctv: 'CAM 01  2026-01-01  23:41:07', viewfinder: '01:21/18:05' }[e.kind] || '00:00:12:05', 'aria-label': '틀에 적힌 글', onchange: ev => set({ text: ev.target.value }, '틀 글 고치기') })) : null,
      h('div.btn-row', null, fitCanvas()),
      h('p.panel-note', null, '틀의 빈 곳을 누르면 밑의 그림이 골라져요. 틀은 레이어 칸에서 골라요. 글은 두 번 눌러(Enter) 그 자리에서도 고쳐요.'));
  } else if (T === 'pic') {
    const s = sfxOf(e);
    out.push(s ? h('label.field', { title: '먹선은 검은 글자, 흰 테두리는 어두운 그림 위에서도 보이게, 흰펜은 흰 글자예요' }, h('span.field-name.w', null, '모양'), h('select.text', { 'aria-label': '효과음 모양', onchange: async ev => { const want = ev.target.value, x = clone(e); try { if (!await switchSfx(x, want)) return; } catch (_) { toast('그 모양을 찾지 못했어요.', 'err'); return; } settings.set('sfxVar', want); set(y => { for (const k of Object.keys(y)) delete y[k]; Object.assign(y, x); }, '효과음 모양'); } }, SFX_VAR.map(([v, t]) => h('option', { value: v, selected: s.want === v }, t)))) : null,
      h('div.field-row', null, h('label.check', null, h('input', { type: 'checkbox', checked: !!e.tint, 'aria-label': '색 입히기', onchange: ev => set(x => { if (ev.target.checked) x.tint = '#ff3b5c'; else delete x.tint; }, '색 입히기') }), '색 입히기'), e.tint ? h('input', { type: 'color', value: e.tint, 'aria-label': '입힐 색', oninput: ev => live({ tint: ev.target.value }), onchange: ev => set({ tint: ev.target.value }, '입힐 색') }) : h('span')),
      h('div.field-row', null, num('테두리', 'ol', 1, { min: 0, max: 10 }), col('테두리색', 'olc', '#ffffff')),
      h('p.panel-note', null, '모서리를 끌면 비율을 지킨 채 커져요. 효과음 탭에서 다른 효과음을 눌러 더 넣어요.'));
  } else if (T === 'lines') {
    out.push(h('div.field-row', null, num('선 수', 'count', 5, { min: 8, max: 400 }), num('굵기', 'thick', 0.1, { min: 0.1, max: 5 })), h('div.field-row', null, num('가운데 빈 곳 %', 'hole', 1, { min: 0, max: 95 }), col('색', 'color', '#111111')),
      h('div.btn-row', null, btn('다르게 뿌리기', '선의 자리를 새로 뿌려요', () => set({ seed: 1 + Math.floor(Math.random() * 99999) }, '집중선 다시 뿌리기')), fitCanvas()));
  }
  out.push(h('div.btn-row', null, btn('그림으로 굳히기', '이 레이어를 보통 그림으로 바꿔요. 붓·지우개로 고칠 수 있지만 대사·모양은 더 못 고쳐요', () => { if (!c.layers.includes(l)) return; delete l.el; delete l.elm; delete l.ek; commit('그림으로 굳히기'); })));
  return out.filter(Boolean);
}
// 그림판 전체를 덮게 (카메라 틀·색 화면·집중선): 돌리기·뒤집기를 풀고 그림판 크기로 다시 구워요
export function fitToCanvas(c, l) {
  if (!isEl(l)) return null; l.rot = 0; l.flipX = false; l.flipY = false;
  return pendRec(reEl(l.id, x => { x.x = 0; x.y = 0; x.w = c.w / elScale(l); x.h = c.h / elScale(l); }, '', { fold: true, quiet: true }).then(() => { if (!c.layers.includes(l) || !isEl(l)) return; const q = elToCanvas(l, { x: l.el.x, y: l.el.y }); l.x = r3(l.x - q.x); l.y = r3(l.y - q.y); commit('그림판에 꼭 맞추기'); }));
}
// 뒤집기: 말풍선은 대사를 그대로 두고 꼬리만 반대쪽으로, 카메라 틀은 글이 거꾸로 되니 그대로 둬요. 그 밖에는 그림째로
export function flipEl(l, ax) {
  if (!isEl(l)) return false; const e = l.el;
  if (e.type === 'bubble') { reEl(l.id, x => { if (!Number.isFinite(x.tx)) return; const m = mid(x); if (ax === 'x') x.tx = r3(2 * m.x - x.tx); else x.ty = r3(2 * m.y - x.ty); }, ax === 'x' ? '꼬리 좌우로 뒤집기' : '꼬리 위아래로 뒤집기'); return true; }
  if (e.type === 'frame') { toast('카메라 틀은 글자가 거꾸로 되어서 뒤집지 않아요.'); return true; }
  return false;
}

// 그림판의 말풍선·글자·도형 따위 레이어를 컷 요소로 (그림판 자리 그대로). 보이는 배율·돌리기·뒤집기·불투명도·섞는 법까지
export function elsToCut(c, ls) {
  const els = [];
  for (const l of ls) {
    const g = l.group && (c.groups || []).find(x => x.id === l.group), o = l.opacity * (g && g.op != null ? g.op : 1);   // 묶음 불투명도도 곱해서
    // 뒤집기: 컷 작업실은 효과음 그림과 글자만 좌우로 뒤집어요(fx). 위아래 뒤집기는 좌우 뒤집기 + 반 바퀴, 좌우가 같은 도형은 뒤집어도 같아서 반 바퀴만 (화살표는 위아래가 같아요)
    const T0 = isText(l) ? 'text' : l.el.type, fy = !!l.flipY, fxl = !!l.flipX, mir = T0 === 'pic' || T0 === 'text';
    const half = mir ? fy : T0 === 'shape' ? (l.el.kind === 'arrow' ? fxl : fy) : false, fx = mir && fxl !== fy;
    const op = o < 1 ? { op: o } : {}, bl = l.blend ? { blend: l.blend } : {}, rot = ((l.rot || 0) + (half ? 180 : 0) + 540) % 360 - 180;
    // 글자: 보이는 배율 그대로 (크기를 반올림하면 키운 글자가 조금씩 어긋나요). 가운데를 같은 자리에 둬요
    if (isText(l)) { const L = textLayout(l.text), k = textScale(l), s = boxOf(l), cx = l.x + s.w / 2, cy = l.y + s.h / 2; els.push({ ...clone(l.text), id: uid('e'), type: 'text', name: l.name, size: r3(l.text.size * k), ...(l.text.sw ? { sw: l.text.sw * k } : {}), ...(l.text.sw2 ? { sw2: l.text.sw2 * k } : {}), x: cx - L.w * k / 2, y: cy - L.h * k / 2, w: L.w * k, h: L.h * k, ...(rot ? { rot } : {}), ...(fx ? { fx: true } : {}), ...op, ...bl }); continue; }
    const e = clone(l.el), P = elToCanvas(l, mid(e)), T = e.type === 'bubble' && Number.isFinite(e.tx) ? elToCanvas(l, { x: e.tx, y: e.ty }) : null; growEl(e, elScale(l)); const m2 = mid(e); shift(e, P.x - m2.x, P.y - m2.y);
    if (T) { e.tx = T.x; e.ty = T.y; }
    els.push({ ...e, id: uid('e'), name: l.name, ...(rot ? { rot } : {}), ...(fx ? { fx: !e.fx } : {}), ...op, ...bl });
  }
  return els;
}
// 그림판 자리의 컷 요소들을 컷 속 그림 자리로 옮겨요: at = 그림판 자리 → 페이지 자리, k = 배율, turn = 더 돌릴 각도, mirror = 컷 그림이 좌우로 뒤집혔는지
// (요소는 거울처럼 뒤집지 않아요: 대사가 거꾸로 읽히지 않게 자리와 꼬리만 따라가요)
export function moveEls(els, { at, k, turn = 0, mirror = false }) {
  for (const e of els) {
    const C = at(mid(e)), T = e.type === 'bubble' && Number.isFinite(e.tx) ? at({ x: e.tx, y: e.ty }) : null;
    if (e.type === 'text') { for (const q of ['size', 'sw', 'sw2']) if (e[q]) e[q] = r3(e[q] * k); e.w *= k; e.h *= k; } else growEl(e, k);
    e.x = C.x - e.w / 2; e.y = C.y - e.h / 2; if (T) { e.tx = T.x; e.ty = T.y; }
    const r = ((mirror ? -(e.rot || 0) : e.rot || 0) + turn + 540) % 360 - 180; if (Math.abs(r) > 0.01) e.rot = r3(r); else delete e.rot;
  }
  return els;
}
// ---- 이 그림판을 컷 페이지로 열기 (8.x에서 컷 편집으로 넘기던 것처럼): 그림은 꽉 찬 컷 하나로, 말풍선·글자 레이어는 컷 요소로 ----
// 자동 흰칠 검토를 마치지 않은 그림판이면 먼저 물어요: 컷 페이지에는 검토 표시가 없고 흰칠이 그림에 굳어서, 컷에서 내보낼 때는 다시 묻지 못하거든요
export async function toCutPage() {
  let c = canvasOf(); if (!c) return; const id = c.id;
  if (exportGuard.ask && !await exportGuard.ask([c], '그래도 컷 페이지로 열기')) return;
  c = canvasOf(); if (!c || c.id !== id) return; const vis = c.layers.filter(l => l.visible), plain = vis.filter(l => !isEl(l) && !isText(l));
  const flat = await flatten({ ...c, layers: plain }), m = await saveCv(flat, c.name + ' (컷)'), els = [{ id: uid('e'), type: 'panel', name: c.name, x: 0, y: 0, w: c.w, h: c.h, mediaId: m.id, ix: 0, iy: 0, is: 1, bw: 0, bgc: 'none' }];
  els.push(...elsToCut(c, vis.filter(l => isEl(l) || isText(l))));
  const p = state.project, pg = { id: uid('g'), name: c.name, w: c.w, h: c.h, bg: bgOn(c) ? c.bg : '#ffffff', els };
  (p.pages || (p.pages = [])).push(pg); p.activePage = pg.id; commit('그림판을 컷 페이지로 열기'); settings.set('room', 'cut');
  const masked = vis.some(l => (isEl(l) || isText(l)) && l.maskId);   // 컷 요소에는 가림막이 없어서 알려요
  toast('그림판을 컷 페이지로 열었어요. 그림은 꽉 찬 컷 하나로, 말풍선·글자·도형·틀은 컷 요소로 들어갔어요.' + (masked ? ' 가림막은 컷 요소에 없어서 가림막을 쓴 것은 다 보이게 들어갔어요.' : ''));
}
