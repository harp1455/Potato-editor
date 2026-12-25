// 이미지 작업실: 그림판에 레이어를 올리고, 옮기고, 고르고, 고쳐요.
import { PAINT_TOOLS, HIDE_MODES, isFixMode, SHAPES, shapeAsEl, COVERS, COVER_SHAPES, COVER_HINT, paintDown, coverFill, fillCover, fillAt, fillAll, gradDown, paintOpt, setPaint, drawPaintDraft, isText, textLook, setTextLook, presetPatch, textScale, addText, retext, textToPic, TEXT_PIC, splitText } from './paint.js';
import { TEXT_STYLES, SFX_PRESETS, textLayout, drawLettering, glyphPieces } from '../core/lettering.js';
import { FONTS, addFontFile, loadLocalFonts, localFonts, loadProjectFonts } from './cut.js';
import { openFontStore, myFontGroups, isMyFont, storeOption, STORE_OPT } from '../ui/fontstore.js';
import { h, icon, clamp, drag, fmtKeys } from '../ui/dom.js';
import { foldText } from '../ui/dom.js';
import { state, commit, emit, onChange, tick, canvasOf, layerOf, newCanvas, addLayer, addMedia, addMediaFast, uid, ensureBitmap, dropBitmap, history, jump, heldSay, heldWhat, setRoomUndo, mediaBlob, canRedo, redo, folderById, folderPath, folderDesc, pendRec, stamp, marked, putCanvas, keepFuture, wholeStep, wholeMove, areasOf, awayText, setFutureBusy } from '../core/store.js';
import { settings } from '../core/settings.js';
import { importItems } from '../core/library.js';
import { fromDrop, fromPicker, isImage, isAvFile, clearStealth, download, saveFiles, hasMeta, appApi } from '../core/files.js';
import { logErr } from '../core/errlog.js';
import { sel, selFor, selRect, selEllipse, selPoly, selWand, selMagic, selNone, selAll, selInvert, selGrow, selBounds, selUndo, selRedo, selUndoAt, selRedoAt, selSoft, selShift } from '../core/select.js';
import { addCmd, run, keyName, keysOf, baseKey, cmds, roomOf, cmd, canRun } from '../core/cmd.js';
import { CURVE0, curveAt, advOn, advRun, advCached, keyOf as advKey, preKey, cmOn, cubeWait, glMax, tidyAdv, CM_KEYS } from './adjfx.js';
import { lutLoad, matchMenu, matchAll, matchOff, refitCm, glNote } from './adjmore.js';
export * as els from './imgels.js';   // 시험용: __potato.image.els
export * as adv from './adjfx.js';   // 시험용: __potato.image.adv
export * as save from './imgsave.js';   // 시험용: __potato.image.save
import { isChanged, unsavedChip, saveCanvases, saveChanged, saveDialog, watchSaves } from './imgsave.js';
import { psdTake, psdRow, psdCmds } from './imgpsd.js';   // PSD 열기·PSD로 내보내기
import { fitBake, fitField } from './imgfit.js';   // 용량 맞추기
import { fitTail, fitMax, WEBP_MAX, tooBig } from '../core/fitsize.js';
export * as psd from './imgpsd.js';   // 시험용: __potato.image.psd
import { isEl, elHasText, elToPic, EL_PIC, seeThru, drawElLive, drawTail, tailDown, editEl, reEl, flipEl, addBubble, addShape, bubbleMenu, sfxMenu, shapeMenu, frameMenu, insertMenu, menuXY, toCutPage, aiTextLayers, txLayers } from './imgels.js';
import { toast, showMenu, confirmBox, dialog, busy, askText } from '../ui/overlay.js';
import { showPanel } from '../ui/dock.js';
import { MASK_TOOL, maskDown, maskBar, maskR, maskSize, maskCmds } from './maskpaint.js';   // 가림막 붓
import { warpDraw, warpOverlay, warpCmds } from './warp.js';   // 자유 변형
import { fillBar, fillCmds } from './fillplus.js';   // 채우기: 틈 막기·참고할 곳
import { aidBar, aidOverlay, aidCmds } from './rulers.js';   // 좌우 대칭·자
export * as warp from './warp.js';   // 시험용: __potato.image.warp
export * as fillplus from './fillplus.js';   // 시험용: __potato.image.fillplus
export { coverFill } from './paint.js';   // 시험용
import { brushOpts, gradOpts } from './paintx.js';   // 붓 종류·내 붓·여러 색 그라디언트 칸
import { selCmds, selMenuBtn } from './selmore.js';   // 고른 곳 넓히기·좁히기·번지게(px), 저장·불러오기, 테두리 선
export * as selmore from './selmore.js';   // 시험용: __potato.image.selmore
import { colorBtn } from '../ui/colorpanel.js';   // 색 고르기 창

// live = 고치는 중인 글자 (구운 그림 대신 바로 그려요), hover = 화면 속 마우스 자리 (붓 크기 원), pick = 스포이트로 색을 뽑을 도구, optRev = 위쪽 줄을 다시 만들 때 올려요
// bare = 보정을 빼고 보기 (원본 비교), moving = 끌고 있는 레이어 id들 (그동안 나머지 레이어는 그려 둔 것을 써요)
export const view = { tool: 'move', zoom: 1, ox: 0, oy: 0, fitted: null, fitSize: null, space: false, mouse: null, draft: null, live: null, hover: null, pick: null, optRev: 0, bare: false, moving: null, quick: false };
let cv = null, ctx = null, wrap = null, checker = null, ring = null, ringCv = null;

const TOOLS = [
  { id: 'move', title: '옮기기', key: 'V', icon: 'move', hint: '레이어를 끌어 옮겨요. 모서리 점은 크기, 위쪽 동그라미는 돌리기예요. Shift를 누르고 누르면 여러 레이어를 함께 골라 같이 옮기고, Ctrl을 누르고 누르면 겹친 아래 레이어가 골라져요. 화살표 키로는 1px씩(Shift는 10px) 움직여요. 글자·말풍선은 두 번 누르면 고쳐요. 말풍선 꼬리 끝의 노란 점을 끌면 꼬리가 돌아가요.' },
  { id: 'crop', title: '자르기', key: 'C', icon: 'crop', d: 'M4.5 1.5v10h10 M1.5 4.5h10v10', hint: '남길 곳을 끌어서 골라요. 가장자리를 끌면 크기, 안쪽을 끌면 자리가 바뀌어요. 위에서 4:5·1:1 같은 비율을 고르고 Enter로 잘라요. Esc는 그만두기예요. 레이어는 잘리지 않고 자리만 옮겨져요.' },
  { id: 'rect', title: '사각형으로 고르기', key: 'M', icon: 'selRect', sel: 1, hint: '끌어서 사각형으로 골라요. Shift를 누르면 더하고, Alt를 누르면 빼요.' },
  { id: 'ellipse', title: '타원으로 고르기', key: 'E', icon: 'selEllipse', sel: 1, hint: '끌어서 타원으로 골라요. Shift를 누르면 더하고, Alt를 누르면 빼요.' },
  { id: 'lasso', title: '올가미', key: 'L', icon: 'lasso', sel: 1, hint: '원하는 모양을 따라 그리면 그 안이 골라져요. Shift를 누르면 더하고, Alt를 누르면 빼요.' },
  { id: 'wand', title: '비슷한 색 고르기', key: 'W', icon: 'wand', sel: 1, hint: '누른 곳과 비슷한 색이 이어진 곳을 골라요. 위의 허용 범위로 넓이를 정해요.' },
  { id: 'magic', title: '마법 붓', key: 'B', icon: 'magic', sel: 1, hint: '펜처럼 그으면 그 둘레의 비슷한 곳을 선(경계)까지 골라요. Shift를 누르면 더하고, Alt를 누르면 빼요. [ ]로 붓 굵기를 바꿔요.' },
  { id: 'sam', title: 'AI로 고르기', key: 'A', icon: 'aiSel', sel: 1, hint: '고르고 싶은 것을 누르면 AI가 외곽선을 따요. Shift를 누르고 누르면 같은 것에 점을 더하고, Alt를 누르고 누르면 그 자리는 빼요. 끌면 그 상자 안에서 찾아요.' },
  ...PAINT_TOOLS.filter(t => t.id === 'brush' || t.id === 'cover'),
  { id: 'cfill', title: '흰칠 채우기', key: 'Shift+K', icon: 'cover', d: 'M2.5 5.5a5.5 4 0 0 1 11 0v5a5.5 4 0 0 1-11 0z M8 5v5 M5.5 7.5h5', hint: '테두리 안을 누르면 한 번에 가려요. 가리기 붓으로 테두리를 그리거나 그림의 선을 테두리로 써요. 안쪽 가장자리까지 꽉 차게 메워서 틈이 비치지 않아요.' },
  ...PAINT_TOOLS.filter(t => t.id === 'eraser'),
  { id: 'fix', title: '고치기 붓', key: 'J', icon: 'brush', as: 'cover', d: 'M3 13l6.5-6.5 M8 4.5l3.5 3.5 M9.5 3l3.5 3.5-2 2-3.5-3.5z M2 14l1.5-.5L3 13z', hint: '칠한 곳을 고쳐요. 지우기, 도장, 잡티 지우기, 밝게, 어둡게, 문지르기, AI 지우개 중에서 골라요. [ ]로 굵기를 바꿔요.' },
  MASK_TOOL,
  { id: 'fill', title: '채우기 (페인트통)', key: 'G', icon: 'brush', d: 'M3 8.5l5-5 5 5-4.3 4.3a1 1 0 0 1-1.4 0z M8 3.5l-2-2 M13.6 10.6s1.1 1.5 1.1 2.3a1.1 1.1 0 0 1-2.2 0c0-.8 1.1-2.3 1.1-2.3z', hint: '누른 곳과 비슷한 색이 이어진 곳을 지금 색으로 채워요. 채운 색은 그리기 레이어에 들어가서 원래 그림은 그대로예요. 위에서 허용 범위를 정하고, Alt를 누르고 누르면 그 자리 색을 뽑아요.' },
  { id: 'gradient', title: '그라디언트', key: 'Shift+G', icon: 'brush', d: 'M2 3h12v10H2z M5 3v10 M8 3v10 M11 3v10 M2 13L14 3', hint: '끌면 시작한 곳의 색에서 손을 뗀 곳의 색으로 서서히 바뀌게 칠해요. 고른 곳이 있으면 그곳만 칠해요. 그리기 레이어에 들어가서 원래 그림은 그대로예요. Shift를 누르면 반듯한 방향으로 끌려요.' },
  ...PAINT_TOOLS.filter(t => t.id === 'text' || t.id === 'shape'),
  { id: 'eyedrop', title: '스포이트', key: 'I', icon: 'brush', d: 'M11.3 1.6a2 2 0 0 1 2.9 2.9l-1.7 1.7.8.8-1.4 1.4-.8-.8-5.9 5.9H2.6v-2.6l5.9-5.9-.8-.8 1.4-1.4.8.8z', hint: '그림을 누르면 그 자리 색을 뽑아 붓·도형·글자 색으로 써요. 다른 도구에서는 Alt를 누른 채 눌러도 돼요.' },
  { id: 'hand', title: '화면 옮기기', key: 'H', icon: 'hand', hint: '끌어서 화면을 옮겨요. 다른 도구를 쓰는 중에도 Space를 누르고 끌면 돼요.' },
  { id: 'zoom', title: '확대', key: 'Z', icon: 'zoom', hint: '눌러서 확대, Alt를 누르고 눌러서 축소해요. 마우스 휠로도 돼요.' },
];
const GROUP = { move: 0, crop: 0, rect: 1, ellipse: 1, lasso: 1, wand: 1, magic: 1, sam: 1, brush: 2, eraser: 2, cover: 2, cfill: 2, fix: 2, fill: 2, text: 3, shape: 3, eyedrop: 3, hand: 4, zoom: 4 };
GROUP.mask = 2;   // 가림막 붓은 붓 무리에
// 가리기 붓과 고치기 붓은 같은 붓(cover)이에요. 지금 방식이 고치는 쪽이면 도구 줄에서 '고치기 붓'이 켜져요
const shownTool = () => (view.tool === 'cover' && isFixMode(paintOpt().cover) ? 'fix' : view.tool);
const toolOf = () => TOOLS.find(t => t.id === view.tool) || TOOLS[0];   // 실제 도구 (고치기 붓도 가리기 붓의 옵션을 써요)
const toolIcon = (t, n) => { const s = icon(t.icon, n); if (t.d) s.querySelector('path').setAttribute('d', t.d); return s; };   // 그림 글자 목록에 없는 것(자르기)은 여기서 그려요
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
  return m * (l.opacity == null ? 1 : l.opacity) >= (seeThru(l) ? 128 : 10);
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
  const c = canvasOf(), l = layerOf(), pic = x => !x.paint && !x.cover && !x.text && !isEl(x) && x.visible; if (!c) return l;   // 말풍선·도형 같은 요소 레이어는 직접 골랐을 때만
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

// 위쪽 줄이 좁을 때만 빼는 글자: '가장자리 부드럽게' → '부드럽게', '가리기 붓 (수동 흰칠)' → '가리기 붓'
const CUTS = { '가장자리 부드럽게': '가장자리 ', '경계로 볼 것': '로 볼 것', '경계 넘치기': '경계 ', '손떨림 보정': ' 보정' };
function cutName(e) {
  const t = e.textContent, x = CUTS[t] || (t.match(/ \(.*\)$/) || [])[0]; if (!x) return;
  const i = t.indexOf(x); e.replaceChildren(t.slice(0, i), h('span.opt-cut', null, x), t.slice(i + x.length));
}
export function fit() {
  const c = canvasOf(); if (!c || !wrap) return;
  const W = wrap.clientWidth, H = wrap.clientHeight, pad = 48; if (!W || !H) return;   // 화면에 자리 잡은 뒤에 맞춰요 (크기를 알면 ResizeObserver가 다시 불러요)
  view.zoom = clamp(Math.min((W - pad) / c.w, (H - pad) / c.h), 0.02, 32);
  view.ox = (W - c.w * view.zoom) / 2; view.oy = Math.max(32, (H - c.h * view.zoom) / 2);   // 위쪽은 돌리기 손잡이가 보일 만큼 비워요
  view.fitted = c.id; view.fitSize = c.w + 'x' + c.h; draw();
}
// 그림판의 한 자리(x, y, w, h)를 화면 가운데에 크게 보여 줘요 (자동 흰칠이 못 딴 곳 보기)
export function showRect(x, y, w, h) {
  if (!wrap) return; const W = wrap.clientWidth, H = wrap.clientHeight; if (!W || !H) return;
  view.zoom = clamp(Math.min(W * 0.4 / Math.max(1, w), H * 0.4 / Math.max(1, h)), 0.02, 8);
  view.ox = W / 2 - (x + w / 2) * view.zoom; view.oy = H / 2 - (y + h / 2) * view.zoom; draw(); tick();
}
// 자동 흰칠이 윤곽을 못 따서 칠하지 않은 자리: 확인 끝 전까지 주황 점선 네모로 보여요
function spotOverlay(c) {
  const S = c.czr && !c.czr.ok && c.czr.spots; if (!S || !S.length || view.bare) return;
  ctx.save(); ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.strokeStyle = '#ff8a1f'; ctx.font = '600 12px sans-serif'; ctx.textBaseline = 'bottom';
  for (const [x, y, w, h] of S) {
    const sx = view.ox + x * view.zoom, sy = view.oy + y * view.zoom, sw = Math.max(8, w * view.zoom), sh = Math.max(8, h * view.zoom);
    ctx.strokeRect(sx - 3, sy - 3, sw + 6, sh + 6);
    const t = '못 딴 곳', tw = ctx.measureText(t).width; ctx.fillStyle = '#ff8a1f'; ctx.fillRect(sx - 3, sy - 21, tw + 10, 18); ctx.fillStyle = '#1a1a1a'; ctx.fillText(t, sx + 2, sy - 5);
  }
  ctx.restore();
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
// 곡선(다섯 점)과 새 보정(색깔별·레벨·채널 곡선·효과·필터 파일·색 맞추기)은 adjfx.js에 있어요
export { CURVE0, curveAt };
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
// 그림판 바탕색: 새 그림판은 'transparent'(깔지 않아요)
export const bgOn = c => !!(c && c.bg && c.bg !== 'transparent');
// ---- 레이어 묶음 (8.x처럼): l.group = 묶음 id, c.groups = [{ id, name, op(묶음 불투명도) }]. 묶음 안 레이어는 목록에서 늘 붙어 있어요 ----
export const grpOf = (c, l) => (l && l.group && c && c.groups && c.groups.find(g => g.id === l.group)) || null;
const grpOp = (c, l) => { const g = grpOf(c, l); return g && g.op != null && g.op < 1 ? Math.max(0, g.op) : 1; };
const mkCv = (w, hh) => { const t = document.createElement('canvas'); t.width = w; t.height = hh; return t; };
// bare = '원본 보기'를 누르고 있는 동안: 화면에서만 보정을 빼고 그려요 (내보내기·AI 도구는 그대로)
export function paint(g, c, only) {
  const scr = g === ctx, bare = view.bare && scr;
  if (bgOn(c) && !only) { g.save(); g.fillStyle = c.bg; g.fillRect(0, 0, c.w, c.h); g.restore(); }   // 바탕색 (그림판을 넓혀 생긴 곳 등)
  if (scr && view.moving && !only) paintMoving(g, c, bare); else drawRange(g, c, 0, c.layers.length, bare, scr, only);
  // 전체 보정: 지금까지 그린 것(그림판 안쪽) 전체에 한 번 더 입혀요. 레이어를 하나만 볼 때는 안 입혀요
  if (c.adj && !only && !bare) adjOver(g, c, c.adj, 1);
}
// 지금까지 그린 것(그림판 안쪽)에 보정을 입혀요. op = 진하기 (보정 레이어의 불투명도)
function adjOver(g, c, a, op) {
  if (!g.canvas.width || !g.canvas.height || !(op > 0)) return;   // 크기가 0인 캔버스(화면이 아직 자리 잡기 전)는 건너뛰어요: 그렇지 않으면 오류로 프로그램이 켜지지 않아요
  const f = filterOf({ adj: { ...a, blur: 0 }, scale: 1 });
  if (advOn(a) && advWhole(g, c, a, f, op)) return;   // 새 보정(색깔별·효과 등)까지 한 번에
  if (f === 'none') return;
  const t = document.createElement('canvas'); t.width = g.canvas.width; t.height = g.canvas.height; t.getContext('2d').drawImage(g.canvas, 0, 0);
  g.save(); g.beginPath(); g.rect(0, 0, c.w, c.h); g.clip(); g.setTransform(1, 0, 0, 1, 0, 0); if (op >= 1) g.globalCompositeOperation = 'copy'; else g.globalAlpha = op; g.filter = f; g.drawImage(t, 0, 0); g.restore();
}
// 보정 레이어 넣기: 고른 레이어 바로 위에 (없으면 맨 위). 그림판 크기의 빈 그림이라 눌러도 아래 그림이 골라져요
async function addAdjLayer() {
  const c = canvasOf(); if (!c) return; const under = layerOf(), t = mkCv(c.w, c.h);
  const l = await layerFromBlob(c, await toBlob(t), '보정 레이어', { hidden: true }); l.adjLayer = true; l.adj = {};
  if (under && c.layers.includes(under)) { c.layers.splice(c.layers.indexOf(l), 1); c.layers.splice(c.layers.indexOf(under) + 1, 0, l); if (under.group) l.group = under.group; }
  state.project.sel = l.id; commit('보정 레이어 넣기'); showPanel('adjust');
  toast('보정 레이어를 넣었어요. 보정 탭의 값이 이 레이어 아래 전체에 입혀져요. 불투명도로 진하기를 바꿔요.');
}
// ---- 보정 레이어 (8.x처럼): 그림은 없고, 아래에 있는 레이어 전체에 보정을 입혀요. 불투명도 = 진하기. 묶음 안에 두면 그 묶음에만 ----
export const isAdjLayer = l => !!(l && l.adjLayer);
function drawAdjLayer(g, c, l, bare, only) { if (!bare && !only && l.adj) adjOver(g, c, l.adj, l.opacity == null ? 1 : l.opacity); return true; }
// 레이어 하나 (그림을 아직 못 읽었으면 false)
function drawOne(g, l, bare, scr, only) {
  if (scr && view.hide && view.hide.has(l.id)) return true;   // hide = 화면에서만 잠깐 빼는 레이어 (자동 흰칠 검토의 '원래 그림 보기')
  if (scr && view.live && view.live.id === l.id) { drawLive(g, l); return true; }   // 고치는 중인 글자는 화면에서만 바로 그려요
  if (scr && view.warp && view.warp.id === l.id) return warpDraw(g, l);   // 자유 변형 중인 레이어는 지금 끄는 모양으로
  const bmp = state.bitmaps.get(l.mediaId); if (!bmp) { ensureBitmap(l.mediaId); return false; }
  const s = layerSize(l); let img = l.maskId ? masked(l, bmp) : bmp, f = bare ? 'none' : filterOf(l);
  if (!bare && advOn(l.adj)) { const r = advLayer(g, l, img, scr, bmp instanceof HTMLCanvasElement); if (r) { img = r; f = l.adj.blur ? `blur(${l.adj.blur * l.scale}px)` : 'none'; } else glNote(); }   // 새 보정은 계산해 둔 그림으로 (흐림만 그릴 때)
  g.save(); g.globalAlpha = l.opacity; g.filter = f; if (l.blend && !only) g.globalCompositeOperation = l.blend;
  g.translate(l.x + s.w / 2, l.y + s.h / 2); g.rotate(l.rot * Math.PI / 180);
  g.imageSmoothingQuality = 'high';
  if (l.flipX || l.flipY) g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  if (fxOn(l) && !bare) drawFx(g, l, l.maskId ? masked(l, bmp) : bmp, s);
  g.drawImage(img, -s.w / 2, -s.h / 2, s.w, s.h);
  g.restore(); return true;
}
// ---- 레이어 효과 (8.x처럼): 그림 모양을 따라 외곽선·그림자·빛. l.fx = { line: { w, c }, shadow: { d, a(각도), b(흐림), c, o }, glow: { r, c, o } } ----
// 길이 값은 그림판 px예요. 그림자는 그림판이 돌아가도 늘 같은 쪽(빛이 오는 쪽의 반대)으로 떨어져요
export const fxOn = l => !!(l && l.fx && (l.fx.line || l.fx.shadow || l.fx.glow));
const fxCache = new Map();   // 레이어 id → { key, cv, pad }: 외곽선을 붙인 실루엣 (값이 바뀔 때만 다시 만들어요)
const hexA = (c, a) => { const n = parseInt(String(c || '#000000').slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
function silhouette(img, col, pad) {   // 그림 모양 그대로 한 색으로 (pad만큼 둘레를 비워 둬요)
  const t = mkCv(img.width + pad * 2, img.height + pad * 2), tg = t.getContext('2d'); tg.drawImage(img, pad, pad); tg.globalCompositeOperation = 'source-in'; tg.fillStyle = col; tg.fillRect(0, 0, t.width, t.height); return t;
}
function fxBody(l, img) {   // 외곽선이 있으면 그림 둘레를 그 굵기만큼 두른 한 색 그림, 없으면 null
  const L = l.fx.line; if (!L || !(L.w > 0)) return null;
  const k = img.width / Math.max(1, layerSize(l).w), w = Math.max(1, L.w * k), pad = Math.ceil(w) + 2, key = [l.mediaId, l.maskId || '', img.width, img.height, L.w, L.c].join('|');
  const hit = fxCache.get(l.id); if (hit && hit.key === key) return hit;
  const sil = silhouette(img, L.c || '#ffffff', 0), t = mkCv(img.width + pad * 2, img.height + pad * 2), tg = t.getContext('2d'), n = Math.max(12, Math.min(48, Math.round(w * 3)));
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; tg.drawImage(sil, pad + Math.cos(a) * w, pad + Math.sin(a) * w); }
  for (let r = w * 0.5; r > 0.75; r *= 0.5) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; tg.drawImage(sil, pad + Math.cos(a) * r, pad + Math.sin(a) * r); }   // 안쪽 빈틈 메우기
  tg.drawImage(sil, pad, pad);
  const out = { key, cv: t, pad }; fxCache.set(l.id, out); if (fxCache.size > 40) fxCache.delete(fxCache.keys().next().value); return out;
}
function drawFx(g, l, img, s) {
  const F = l.fx, T = g.getTransform(), zk = Math.hypot(T.a, T.b) || 1, body = fxBody(l, img), sx = s.w / img.width, sy = s.h / img.height;
  const put = (src, pad) => g.drawImage(src, -s.w / 2 - pad * sx, -s.h / 2 - pad * sy, src.width * sx, src.height * sy);
  const shape = body ? body.cv : img, pad = body ? body.pad : 0, FAR = 20000;
  g.save(); g.filter = 'none';
  // 그림자·빛은 아주 먼 곳에 그리고 그림자만 제자리로 돌려 와요 (그림 자체가 두 번 그려지지 않게)
  const cast = (col, blur, dx, dy) => {
    g.save(); const inv = g.getTransform(); g.setTransform(1, 0, 0, 1, 0, 0); g.shadowColor = col; g.shadowBlur = blur * zk; g.shadowOffsetX = FAR + dx * zk; g.shadowOffsetY = dy * zk; g.setTransform(inv);
    const back = new DOMMatrix([1, 0, 0, 1, -FAR, 0]).multiply(inv); g.setTransform(back); put(shape, pad); g.restore();
  };
  if (F.glow && F.glow.r > 0) { const col = hexA(F.glow.c || '#ffe08a', F.glow.o ?? 0.9); cast(col, F.glow.r, 0, 0); cast(col, F.glow.r * 0.5, 0, 0); }
  if (F.shadow) { const d = F.shadow.d ?? 8, a = (F.shadow.a ?? 45) * Math.PI / 180; cast(hexA(F.shadow.c || '#000000', F.shadow.o ?? 0.6), F.shadow.b ?? 8, Math.cos(a) * d, Math.sin(a) * d); }
  if (body) put(body.cv, body.pad);
  g.restore();
}
// ---- 새 보정 그리기 (색 맞추기 → 예전 보정(필터) → 레벨·채널 곡선·색깔별·필터 파일·분할 톤·색 바램·또렷하게·필름 알갱이) ----
// 그림 크기는 그려지는 크기에 맞춰 계산해요: 화면에서는 보이는 만큼만(√2배 단위), 내보낼 때는 그림판에 들어가는 크기로
const fitCv = (img, W, H) => { const t = mkCv(W, H), g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, W, H); return t; };
function advInput(img, W, H, a, f, src) {   // 새 보정에 넣는 그림: 색 맞추기를 먼저 하고 예전 보정(필터)을 입혀요
  let cur = img;
  if (cmOn(a)) cur = advRun(src ? src + '#' + W + 'x' + H : null, () => fitCv(img, W, H), W, H, a, { pre: true }) || img;
  const t = mkCv(W, H), g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.filter = f; g.drawImage(cur, 0, 0, W, H); return t;
}
// 새 보정에 들어가는 그림 (작은 견본으로): 레벨·곡선 칸의 히스토그램에 써요
export const adjBase = (src, a) => advInput(src, src.width, src.height, a || {}, filterOf({ adj: { ...(a || {}), blur: 0 }, scale: 1 }), null);
function advLayer(g, l, img, scr, live) {   // live = 붓으로 그리는 중인 그림 (그리는 동안 바뀌어서 계산해 둔 것을 안 써요)
  const a = l.adj, T = g.getTransform(); if (cubeWait(a)) return null;   // 필터 파일을 읽는 중이면 다 읽은 뒤에 다시 그려요
  let k = Math.min(1, Math.hypot(T.a, T.b) * l.scale);   // 그림 1칸이 그려지는 칸 수
  if (scr) k = Math.min(1, Math.pow(2, Math.ceil(Math.log2(Math.max(1e-3, k)) * 2) / 2));   // 화면에서는 √2배씩만 바꿔요 (확대·축소할 때마다 다시 계산하지 않게)
  if (scr && view.quick) k = Math.min(k, Math.sqrt(1e6 / (img.width * img.height)));   // 보정 막대를 끄는 동안은 작게(100만 칸까지) 계산해 빠르게 보여 줘요
  k = Math.min(k, glMax() / Math.max(img.width, img.height));
  const W = Math.max(1, Math.round(img.width * k)), H = Math.max(1, Math.round(img.height * k)), f = filterOf({ adj: { ...a, blur: 0 }, scale: l.scale }), src = live ? null : l.mediaId + '|' + (l.maskId || '');
  const inKey = live ? null : [src, W, H, f, preKey(a)].join('#'), px = l.scale * img.width / W;
  const make = () => advRun(inKey, () => advInput(img, W, H, a, f, src), W, H, a, { px, ref: Math.min(W, H), seed: l.id });
  return live ? make() : advCached(l.id + (scr ? ':s' : ':x'), [inKey, advKey(a), px.toFixed(4)].join('|'), make);   // 레이어마다 화면용·내보내기용 하나씩 남겨 둬요
}
// 그림판 전체 보정: 지금까지 그린 것 가운데 그림판이 보이는 곳만 계산해요
function advWhole(g, c, a, f, op = 1) {
  if (cubeWait(a)) return false;
  const T = g.getTransform(), x0 = Math.max(0, Math.floor(T.e)), y0 = Math.max(0, Math.floor(T.f)), x1 = Math.min(g.canvas.width, Math.ceil(T.e + c.w * T.a)), y1 = Math.min(g.canvas.height, Math.ceil(T.f + c.h * T.d)), W = x1 - x0, H = y1 - y0;
  if (W < 1 || H < 1) return true;
  if (W > glMax() || H > glMax()) return false;
  const snap = mkCv(W, H); snap.getContext('2d').drawImage(g.canvas, x0, y0, W, H, 0, 0, W, H);
  const out = advRun(null, () => advInput(snap, W, H, a, f, null), W, H, a, { px: 1 / T.a, ref: Math.min(c.w, c.h) * T.a, org: [x0 - T.e, y0 - T.f], seed: c.id });
  if (!out) { glNote(); return false; }
  g.save(); g.beginPath(); g.rect(0, 0, c.w, c.h); g.clip(); g.setTransform(1, 0, 0, 1, 0, 0); if (op >= 1) g.globalCompositeOperation = 'copy'; else g.globalAlpha = op; g.drawImage(out, x0, y0); g.restore();
  return true;
}
// 레이어 from부터 to 앞까지 차례로. 묶음 불투명도가 있는 묶음은 따로 그린 뒤 한 번에 얹어요 (묶음 속 레이어가 겹친 곳이 두 번 비치지 않게)
let grpCv = null;   // 화면에서 묶음을 따로 그리는 캔버스 (다시 써요)
// ---- 클리핑: l.clip인 레이어는 바로 아래의 (클리핑이 아닌) 레이어가 그려진 곳에만 보여요. 아래 레이어를 숨기면 같이 안 보여요 ----
export const clipBase = (L, k) => { if (!L[k] || !L[k].clip) return null; let j = k - 1; while (j >= 0 && L[j].clip) j--; return j >= 0 && !L[j].adjLayer ? L[j] : null; };
let clipA = null, clipB = null;
function drawClip(g, l, base, bare, scr) {
  if (!base.visible) return true;
  const W = g.canvas.width, H = g.canvas.height, T = g.getTransform(), get = cur => (cur && cur.width === W && cur.height === H ? cur : mkCv(W, H));
  const a = scr ? (clipA = get(clipA)) : mkCv(W, H), b = scr ? (clipB = get(clipB)) : mkCv(W, H), ag = a.getContext('2d'), bg = b.getContext('2d');
  for (const x of [ag, bg]) { x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.filter = 'none'; x.clearRect(0, 0, W, H); x.setTransform(T); }
  let ok = drawOne(bg, l, bare, scr, 'clip'); ok = drawOne(ag, base, bare, scr, 'clip') && ok;
  bg.setTransform(1, 0, 0, 1, 0, 0); bg.globalCompositeOperation = 'destination-in'; bg.drawImage(a, 0, 0);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); if (l.blend) g.globalCompositeOperation = l.blend; g.drawImage(b, 0, 0); g.restore(); return ok;
}
function drawRange(g, c, from, to, bare, scr, only) {
  const L = c.layers; let ok = true;
  const one = (tg, k) => { const l = L[k]; if (l.adjLayer) return drawAdjLayer(tg, c, l, bare, only); const b = only ? null : clipBase(L, k); return b ? drawClip(tg, l, b, bare, scr) : drawOne(tg, l, bare, scr, only); };
  for (let i = from; i < to; i++) {
    const l = L[i], op = only ? 1 : grpOp(c, l);
    if (op < 1) {
      let j = i; while (j + 1 < to && L[j + 1].group === l.group) j++;
      const W = g.canvas.width, H = g.canvas.height, t = scr ? (grpCv && grpCv.width === W && grpCv.height === H ? grpCv : (grpCv = mkCv(W, H))) : mkCv(W, H), tg = t.getContext('2d');
      tg.setTransform(1, 0, 0, 1, 0, 0); tg.clearRect(0, 0, W, H); tg.setTransform(g.getTransform());
      for (let k = i; k <= j; k++) if (L[k].visible) ok = one(tg, k) && ok;
      if (op > 0) { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = op; g.drawImage(t, 0, 0); g.restore(); }
      i = j; continue;
    }
    if (l.visible && (l.adjLayer || !only || l.id === only)) ok = one(g, i) && ok;
  }
  return ok;
}
// ---- 끄는 동안 가볍게 (레이어가 30장 넘어도 부드럽게): 옮기는 레이어(view.moving)의 아래·위 레이어는 한 번만 그려 두고 다시 써요 ----
// 화면 틀(프레임)마다 한 번만 그리고, 패널은 손을 뗄 때 기록하면서 다시 그려요
let mc = null, soon = 0;   // mc = { key, below, above }: 아래·위 레이어를 화면 크기로 그려 둔 것
// 보정 막대·곡선을 끄는 동안(on): 새 보정을 작게 계산해 빠르게 보여 주고, 손을 떼면(off) 제 크기로 다시 그려요
export function adjQuick(on) { on = !!on; if (view.quick === on) return; view.quick = on; if (on) addEventListener('pointerup', () => adjQuick(false), { once: true, capture: true }); else drawSoon(); }
export function drawSoon() { if (!soon) soon = requestAnimationFrame(() => { soon = 0; draw(); }); }
export const moveStart = ids => { view.moving = new Set(ids); mc = null; };
export const moveEnd = () => { view.moving = null; mc = null; };
function paintMoving(g, c, bare) {
  const L = c.layers, idx = L.flatMap((l, i) => (view.moving.has(l.id) ? [i] : []));
  if (!idx.length || (view.live && !view.moving.has(view.live.id))) return drawRange(g, c, 0, L.length, bare, true);   // 고치는 중인 다른 글자가 있으면 그려 둔 것을 쓰지 않아요
  let i0 = idx[0], i1 = idx[idx.length - 1] + 1;
  while (i0 > 0 && L[i0].clip) i0--; while (i1 < L.length && L[i1].clip) i1++;   // 클리핑한 레이어는 받침 레이어와 함께 다시 그려요
  while (i0 > 0 && grpOp(c, L[i0]) < 1 && L[i0 - 1].group === L[i0].group) i0--;   // 불투명도가 있는 묶음은 가르지 않아요
  while (i1 < L.length && grpOp(c, L[i1 - 1]) < 1 && L[i1].group === L[i1 - 1].group) i1++;
  // 위 레이어를 한 장으로 두려면 모두 보통으로 섞여야 해요 (아래와 섞는 레이어는 옮기는 레이어와도 섞이니까요)
  // 아래 레이어도 마찬가지: 섞는 법이 있는 레이어는 바탕색·바둑판과 섞여 보이니 따로 그려 두면 끄는 동안만 달라 보여요
  const upOk = L.slice(i1).every(l => !l.visible || (!l.blend && !l.adjLayer)), downOk = L.slice(0, i0).every(l => !l.visible || !l.blend), T = g.getTransform(), W = g.canvas.width, H = g.canvas.height;
  const key = [c.id, T.a, T.b, T.c, T.d, T.e, T.f, W, H, i0, i1, upOk, downOk, bare, L.length].join();
  if (!mc || mc.key !== key) mc = { key, below: null, above: null };
  const keep = (from, to) => { const t = mkCv(W, H), tg = t.getContext('2d'); tg.setTransform(T); return drawRange(tg, c, from, to, bare, true) ? t : null; };   // 못 읽은 그림이 있으면 다음 틀에 다시
  const put = t => { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(t, 0, 0); g.restore(); };
  if (i0 > 0) { if (downOk && !mc.below) mc.below = keep(0, i0); if (downOk && mc.below) put(mc.below); else drawRange(g, c, 0, i0, bare, true); }
  drawRange(g, c, i0, i1, bare, true);
  if (i1 < L.length) { if (upOk && !mc.above) mc.above = keep(i1, L.length); if (upOk && mc.above) put(mc.above); else drawRange(g, c, i1, L.length, bare, true); }
}
// 글자를 고치는 동안: 구운 그림의 가운데에 지금 적는 글자를 그대로 그려요 (돌리기·뒤집기·보이는 배율도 따라요)
function drawLive(g, l) {
  if (view.live.el) return drawElLive(g, l, view.live.el);   // 고치는 중인 말풍선·틀은 요소 그대로
  const s = layerSize(l), lv = view.live; g.save(); g.globalAlpha = l.opacity; if (l.blend) g.globalCompositeOperation = l.blend;
  g.translate(l.x + s.w / 2, l.y + s.h / 2); g.rotate(l.rot * Math.PI / 180); g.scale((l.flipX ? -1 : 1) * lv.f, (l.flipY ? -1 : 1) * lv.f);
  drawLettering(g, lv.e, 0, 0); g.restore();
}
// 가림막: 레이어 그림과 같은 크기의 그림. 불투명한 곳만 레이어가 보여요. 원본 그림은 그대로예요.
// 레이어마다 지금 가림막 하나만 들고 있어요 (가림막을 고칠 때마다 제 크기 그림이 쌓이지 않게). 모두 합쳐 6천만 화소(약 240 MB)가 넘으면 오래된 것부터 내려요
const maskCache = new Map(), MASK_PX = 6e7;
function masked(l, bmp) {
  const mb = state.bitmaps.get(l.maskId); if (!mb) { ensureBitmap(l.maskId).then(() => emit()); return bmp; }
  const key = l.mediaId + '|' + l.maskId, hit = maskCache.get(l.id); let c = hit && hit.key === key ? hit.c : null;
  if (hit) maskCache.delete(l.id);
  if (c) maskCache.set(l.id, hit);   // 막 쓴 것을 맨 뒤로
  if (!c) { c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(mb, 0, 0, c.width, c.height);
    let px = c.width * c.height; for (const v of maskCache.values()) px += v.c.width * v.c.height;
    for (const [k, v] of maskCache) { if (px <= MASK_PX) break; px -= v.c.width * v.c.height; maskCache.delete(k); }   // 그 그림을 아직 쓰는 AI 일이 있을 수 있어서 비우지는 않아요
    maskCache.set(l.id, { key, c }); }
  return c;
}
// 레이어의 '보이는' 그림: 가림막이 있으면 가린 그림을 돌려줘요 (AI 도구가 가린 곳을 건드리지 않게)
// 고른 곳을 레이어 그림의 자리로 옮긴 마스크 (레이어 그림과 같은 크기)
export async function selInLayer(l) {
  const bmp = await ensureBitmap(l.mediaId), s = layerSize(l), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); g.scale(c.width / s.w, c.height / s.h); g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1); g.rotate(-l.rot * Math.PI / 180); g.translate(-(l.x + s.w / 2), -(l.y + s.h / 2)); g.drawImage(sel.cv, 0, 0); return c;
}
export async function layerPic(l) { const bmp = await ensureBitmap(l.mediaId); if (!l.maskId) return bmp; await ensureBitmap(l.maskId); return masked(l, bmp); }
const rec = f => (...a) => pendRec(f(...a));   // 그림을 구운 뒤에 기록하는 일: 그사이 누른 Ctrl+Z는 기록된 뒤에 해요 (앞의 일까지 되돌려지지 않게)
const maskFromSel = rec(async invert => {
  const l = layerOf(), bmp = await ensureBitmap(l.mediaId), s = layerSize(l), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); g.scale(c.width / s.w, c.height / s.h); g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1); g.rotate(-l.rot * Math.PI / 180); g.translate(-(l.x + s.w / 2), -(l.y + s.h / 2)); g.drawImage(selSoft(feather()), 0, 0);
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (invert) { g.globalCompositeOperation = 'source-out'; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); }
  if (l.maskId) { const old = await ensureBitmap(l.maskId); g.globalCompositeOperation = 'destination-in'; g.drawImage(old, 0, 0, c.width, c.height); }   // 이미 가린 곳은 계속 가려요
  const m = await addMedia(new File([await toBlob(c)], `${l.name} 가림막.png`, { type: 'image/png' }), null, { hidden: true });
  const was = l.maskId; await ensureBitmap(m.id); l.maskId = m.id; selNone(); commit(invert ? '고른 곳 가리기' : '고른 곳만 보이기'); if (was) dropBitmap(was);   // 바뀐 예전 가림막은 메모리에서 내려도 돼요 (되돌리면 다시 읽어요)
});
// 그림판을 한 장으로 합친 캔버스 (only = 그 레이어만)
export async function flatten(c, only, k = 1) {   // k = 배율 (작게 보려고 할 때)
  await Promise.all([...c.layers.flatMap(l => l.maskId ? [l.mediaId, l.maskId] : [l.mediaId]), ...[c, ...c.layers].flatMap(t => (t.adj && t.adj.lut ? [t.adj.lut] : []))].map(ensureBitmap));   // 가림막 그림과 필터 파일도 (안 본 탭을 내보낼 때 빠지지 않게)
  const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(c.w * k)); t.height = Math.max(1, Math.round(c.h * k));
  const g = t.getContext('2d'); if (k !== 1) g.scale(t.width / c.w, t.height / c.h); paint(g, c, only); return t;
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
  const l = layerOf(); if (!l || !l.visible || toolOf().sel || view.tool === 'crop') return;
  if (view.live && view.live.id === l.id) return drawTail(g, l);   // 고치는 동안은 상자 없이 꼬리 점만
  const s = layerSize(l), px = 1 / view.zoom;
  for (const o of picked()) if (o !== l && o.visible) { const so = layerSize(o); g.save(); g.translate(o.x + so.w / 2, o.y + so.h / 2); g.rotate(o.rot * Math.PI / 180); g.lineWidth = px; g.strokeStyle = '#4b9fe8'; g.setLineDash([5 * px, 3 * px]); g.strokeRect(-so.w / 2, -so.h / 2, so.w, so.h); g.restore(); }   // 함께 고른 레이어는 점선 상자
  g.save(); g.translate(l.x + s.w / 2, l.y + s.h / 2); g.rotate(l.rot * Math.PI / 180);
  g.lineWidth = px; g.strokeStyle = '#4b9fe8'; g.strokeRect(-s.w / 2, -s.h / 2, s.w, s.h);
  g.fillStyle = '#fff';
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const r = 3.5 * px; g.fillRect(x * s.w / 2 - r, y * s.h / 2 - r, r * 2, r * 2); g.strokeRect(x * s.w / 2 - r, y * s.h / 2 - r, r * 2, r * 2); }
  // 돌리기 손잡이: 위쪽 가운데의 동그라미
  g.beginPath(); g.moveTo(0, -s.h / 2); g.lineTo(0, -s.h / 2 - 22 * px); g.stroke(); g.beginPath(); g.arc(0, -s.h / 2 - 22 * px, 4.5 * px, 0, Math.PI * 2); g.fill(); g.stroke();
  g.restore(); drawTail(g, l);   // 말풍선 꼬리 끝 (노란 점)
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
  if (view.draft && ['shape', 'cover', 'grad'].includes(view.draft.kind)) return drawPaintDraft(g, view.draft);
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
  if (soon) { cancelAnimationFrame(soon); soon = 0; }   // 기다리던 틀 그리기는 지금 그리니 그만둬요
  if (!cv) return;
  const dpr = devicePixelRatio || 1, W = wrap.clientWidth, H = wrap.clientHeight; if (!W || !H) return;   // 아직 화면에 자리 잡기 전 (작업을 열자마자 등)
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
  paint(ctx, c); if (view.live && view.live.id === 'new') drawLettering(ctx, view.live.e, view.live.x, view.live.y);   // 새로 적는 글자
  ctx.restore();
  drawSel(dpr);
  ctx.save(); ctx.translate(view.ox, view.oy); ctx.scale(view.zoom, view.zoom); drawLines(ctx); guides(ctx); drawDraft(ctx); ctx.restore();
  drawCrop(c);
  warpOverlay(ctx); aidOverlay(ctx, c, view); spotOverlay(c);   // 자유 변형 손잡이, 좌우 대칭 거울 선
  if (view.bare) { ctx.save(); ctx.font = '600 12px sans-serif'; const t = '보정 전 원본', tw = ctx.measureText(t).width; ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(12, 24, tw + 16, 22); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(t, 20, 35); ctx.restore(); }   // 원본 비교 중이라고 알려요
  drawRulers(cv.width / dpr, cv.height / dpr); drawRing();
}
// 붓 크기 원 (8.x처럼): 붓·지우개·가리기 붓·마법 붓을 쓸 때 마우스 자리에 칠할 넓이를 보여요. 그림판 위에 겹친 투명한 캔버스에 그려서 움직일 때 가벼워요
function brushR() {
  const t = view.tool, o = paintOpt(); if (view.space || view.pick || !canvasOf()) return 0;
  if (t === 'brush' || t === 'eraser') return o.size / 2 * view.zoom;
  if (t === 'mask') return maskR() * view.zoom;
  if (t === 'cover') return o.cshape === 'brush' || o.cover === 'smudge' || o.cover === 'clone' ? o.csize / 2 * view.zoom : 0;
  return t === 'magic' ? opt('size', 28) / 2 : 0;
}
function drawRing() {
  if (!ringCv || !wrap) return; const dpr = devicePixelRatio || 1, W = wrap.clientWidth, H = wrap.clientHeight;
  if (ringCv.width !== Math.round(W * dpr) || ringCv.height !== Math.round(H * dpr)) { ringCv.width = Math.round(W * dpr); ringCv.height = Math.round(H * dpr); }
  const g = ringCv.getContext('2d'), m = view.hover, r = brushR(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); if (!m || r <= 0) return;
  const er = view.tool === 'eraser' || (view.tool === 'cover' && paintOpt().cover === 'erase');
  g.beginPath(); g.arc(m.x, m.y, Math.max(1.5, r), 0, Math.PI * 2); g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.5)'; g.stroke();
  g.lineWidth = 1.2; g.strokeStyle = er ? '#ff8ab8' : '#ffffff'; if (er) g.setLineDash([5, 4]); g.stroke();
}
// 마우스 모양: 그리고 고르는 도구는 십자, 글자는 글자 커서, 옮기기는 화살표 (Space·손 도구·확대는 CSS가 정해요)
function setCursor() {
  if (!cv) return; cv.dataset.tool = view.space ? 'hand' : view.tool;
  cv.style.cursor = view.space || view.tool === 'hand' || view.tool === 'zoom' ? '' : view.pick || view.tool === 'eyedrop' ? 'crosshair' : view.tool === 'text' ? 'text' : view.tool === 'move' ? '' : view.tool === 'crop' && view.mouse && canvasOf() ? cropCursor((h => h && h.move && cropWhole(canvasOf(), cropOf(canvasOf()).r) ? null : h)(cropHit(cropOf(canvasOf()).r, view.mouse))) : 'crosshair';   // 그림판 전체를 남기는 동안 안쪽은 새로 고르기(십자)
}

// ---- 파일 ----
// 그림 넣기: asNew = 그림마다 새 그림판(탭), toCanvas = 지금 그림판의 레이어로, lib = 보관함에만.
// 그림판이 하나도 없으면 그림마다 탭이 열려요 (8.x처럼 여러 장을 열어 PageUp·PageDown으로 넘기며 고치게)
export const MAX_TABS = 1000;   // 한 번에 여는 그림판 수. 그림은 볼 때 풀고, 멀리 있는 그림판의 그림은 메모리에서 내려요 (store.js의 trimBitmaps)
const byName = fs => [...fs].filter(isImage).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
export async function importFiles(files, o) { return importList(byName(files).map(file => ({ file, dir: '' })), o); }
// 넣는 사이에 누른 Ctrl+Z는 다 넣고 기록한 뒤에 해요 (넣던 그림이 보관함에 들어간 채 기록 전이라, 먼저 되돌리면 그 그림들을 잃어요)
export const importList = (items, o) => pendRec(importList0(items, o));
async function importList0(items, { toCanvas = false, asNew = false, lib = false } = {}) {
  items = await psdTake(items, lib); if (!items.length && items.jobs) return;   // PSD는 레이어째 새 그림판으로 (보관함에만 넣을 때는 합친 그림 한 장으로)
  const av = items.filter(i => isAvFile(i.file) && !isImage(i.file)); if (av.length) { const keep = items.filter(i => !av.includes(i)); const r = await importItems(av, null, null, 'skip'); if (r.made.length) { commit(`영상·소리 ${r.made.length}개 넣기`); toast(`영상·소리 파일 ${r.made.length}개는 보관함에 넣었어요. 영상 작업실에서 써요.`); } items = Object.assign(keep, { jobs: items.jobs }); if (!items.length) return; }
  if (!items.length) { toast('그림 파일(PNG, JPG, WebP 등)만 넣을 수 있어요.', 'err'); return; }
  if (!toCanvas || !canvasOf()) keepRedo(state.project.activeCanvas);   // 새 탭·보관함에만 넣으면 지금 그림판은 그대로라 다시 하기도 남겨요 (보관함에 그림이 들어가기 전에)
  const b = items.length > 3 ? busy(`그림을 여는 중이에요. 0 / ${items.length}`) : null;
  let { made, failed } = await importItems(items, null, b && ((i, n) => b.set(`그림을 여는 중이에요. ${i} / ${n}`)), lib ? 'skip' : 'reuse');   // 보관함에 이미 있는 그림: 보관함에만 넣을 때는 물어서 건너뛰고, 열 때는 그 그림으로 열어요
  if (b) b.done('');
  if (failed.length) toast(`'${failed[0]}'${failed.length > 1 ? ` 등 ${failed.length}개` : ''} 파일은 그림 파일이 아니거나 망가져서 열 수 없어요. 다른 파일을 골라 주세요.`, 'err');
  if (!made.length) return;
  if (!lib && made.some(m => tooBig(m.w, m.h))) { const n0 = made.length; made = await bigOpen(made); if (!made.length) { commit(n0 > 1 ? `그림 ${n0}장 넣기` : '그림 넣기'); return; } }   // 너무 큰 그림은 줄여서 열지 물어요 (열지 않은 그림도 보관함에는 있어요)
  const label = made.length > 1 ? `그림 ${made.length}장 넣기` : '그림 넣기';
  if (lib) { commit(label); toast(made.length > 1 ? `그림 ${made.length}장을 보관함에 넣었어요.` : `'${made[0].name}' 그림을 보관함에 넣었어요.`); return; }
  if (asNew || !canvasOf()) {   // 같은 그림이 벌써 그림판으로 열려 있으면 탭을 또 만들지 않고 그 그림판으로 가요 (검수 52번)
    const P = state.project, open = new Map(made.map(m => [m.id, P.canvases.find(c => c.src === m.id)]).filter(x => x[1])), fresh = made.filter(m => !open.has(m.id));
    if (fresh.length) openTabs(fresh, fresh.length > 1 ? `그림 ${fresh.length}장 열기` : '그림 열기'); else showCanvas([...open.values()][0].id);
    if (open.size) toast(open.size > 1 ? `그림판으로 열려 있는 그림 ${open.size}장은 새로 열지 않았어요. 위쪽 탭에서 골라요.` : `'${[...open.values()][0].name}' 그림판이 이미 열려 있어서 ${fresh.length ? '새로 열지 않았어요. 위쪽 탭에서 골라요.' : '그 그림판으로 갔어요.'}`);
    return;
  }
  if (toCanvas) return putLayers(made, label);
  commit(label);
}
const mediaById = id => state.project.media.find(m => m.id === id && m.type !== 'video' && m.type !== 'audio');   // 보관함의 영상·소리 파일은 그림판에 못 올려요
// 너무 큰 그림(브라우저가 그릴 수 있는 크기를 넘는 것): 열면 보이기는 해도 붓이 먹지 않고 저장·내보내기도 안 돼요. 열기 전에 줄여서 열지 물어요.
// 줄이면 긴 쪽 32767px, 넓이 1억 4천4백만 화소(12000 × 12000) 안으로 줄인 새 그림('… (줄임)')을 보관함에 넣어 그것으로 열어요. 원래 그림은 보관함에 그대로예요
const BIG_OK = 144e6, bigK = m => Math.min(1, Math.sqrt(BIG_OK / (m.w * m.h)), 32767 / Math.max(m.w, m.h));
async function bigOpen(ms) {
  const big = ms.filter(m => tooBig(m.w, m.h)), f = big[0], k = bigK(f), w = Math.max(1, Math.round(f.w * k)), hh = Math.max(1, Math.round(f.h * k));
  const v = await new Promise(res => { let out = null; dialog({ title: '너무 큰 그림이에요', onClose: () => res(out), body: h('p.dlg-text', null, `${big.length > 1 ? `너무 큰 그림이 ${big.length}장 있어요 ('${f.name}' 등). 이렇게 큰 그림은` : `'${f.name}' 그림(${f.w} × ${f.h})은 너무 커서`} 이 앱에서 고치거나 저장할 수 없어요 (붓이 먹지 않고, 내보내기도 안 돼요). 줄여서 열까요? 줄이면 ${big.length > 1 ? '첫 그림은 ' : ''}${w} × ${hh} 크기가 되고, 원래 그림은 보관함에 그대로 남아요.`),
    buttons: [{ label: '열지 않기' }, { label: '그대로 열기 (보기만)', run: () => { out = 'as'; } }, { label: '줄여서 열기', primary: true, run: () => { out = 'small'; } }] }); });
  if (v === 'as') return ms;
  if (v !== 'small') { toast(big.length > 1 ? `너무 큰 그림 ${big.length}장은 열지 않았어요. 보관함에 있어요.` : `'${f.name}' 그림은 열지 않았어요. 보관함에 있어요.`); return ms.filter(m => !big.includes(m)); }
  const b = busy('큰 그림을 줄이는 중이에요.'), out = [];
  for (const m of ms) {
    if (!big.includes(m)) { out.push(m); continue; }
    try {
      const kk = bigK(m), W = Math.max(1, Math.round(m.w * kk)), H = Math.max(1, Math.round(m.h * kk)), nm = baseName(m.name) + ' (줄임).png';
      const had = state.project.media.find(x => x.name === nm && (x.folder || null) === (m.folder || null) && x.w === W && x.h === H && !x.hidden && x.type !== 'video' && x.type !== 'audio'); if (had) { out.push(had); continue; }   // 전에 줄여 둔 그림이 보관함에 있으면 그것으로 열어요 (같은 그림을 또 만들지 않게)
      const bmp = await createImageBitmap(await mediaBlob(m.id), { resizeWidth: W, resizeHeight: H, resizeQuality: 'high' }), t = document.createElement('canvas'); t.width = W; t.height = H; t.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
      const blob = await new Promise(r => t.toBlob(r, 'image/png')); if (!blob) throw new Error('줄인 그림을 만들지 못했어요.');
      out.push(await addMedia(new File([blob], nm, { type: 'image/png' }), m.folder || null));
    } catch (e) { logErr('이미지 작업실', `'${m.name}' 그림을 줄여서 열지 못했어요. (${String((e && e.message) || e).slice(0, 120)})`); }
  }
  b.done(out.length < ms.length ? '큰 그림 몇 장은 줄이지 못해서 열지 않았어요. 보관함에 있어요. 자세한 것은 오류 기록에 있어요.' : '', out.length < ms.length ? 'err' : '');
  return out;
}
const baseName = n => n.replace(/\.[a-z0-9]+$/i, '');
// 그림마다 새 그림판(탭)으로 열고 첫 그림판을 보여요. c.src = 그 그림판을 연 그림 (내보낼 때 이름·폴더·원래 형식을 따라요)
function openTabs(ms, label) {
  keepRedo(state.project.activeCanvas); ms = ms.map(m => mediaById(m.id) || m);   // 보던 그림판의 다시 하기는 남겨요 (작업 모양이 바뀌었을 수 있어서 다시 읽어요)
  const p = state.project, list = ms.slice(0, MAX_TABS); let first = null;
  for (const m of list) { const c = newCanvas(baseName(m.name), m.w, m.h); c.src = m.id; addLayer(c, m); first = first || c; }
  if (!first) return;
  p.activeCanvas = first.id; p.sel = first.layers[0].id; commit(label);
  if (ms.length > list.length) toast(`그림판은 한 번에 ${MAX_TABS}개까지 열어요. 나머지 ${ms.length - list.length}장은 보관함에 있어요. 보관함에서 골라 오른쪽 단추 → '새 그림판으로 열기'로 열어요.`);
  else if (list.length > 1) toast(`그림판 ${list.length}개를 열었어요. PageUp·PageDown으로 앞뒤 그림판을 넘겨요.`);
}
// 지금 그림판에 레이어로 (한 번에 12장까지)
function putLayers(ms, label) {
  let c = canvasOf(); if (!c) { c = newCanvas(baseName(ms[0].name), ms[0].w, ms[0].h); c.src = ms[0].id; }
  ms.slice(0, 12).forEach(m => addLayer(c, m)); commit(label);
  if (ms.length > 12) toast(`레이어는 한 번에 12장까지 올려요. 나머지 ${ms.length - 12}장은 보관함에 있어요.`);
}
// 그림 열기 (Ctrl+O): 이미지 작업실에서는 그림마다 새 그림판(탭)으로, 다른 작업실에서는 보관함에만 넣어요
// place = 지금 그림판에 레이어로 넣기
function pickFiles(place) {
  const i = h('input', { type: 'file', accept: 'image/*', multiple: true });
  i.accept += ',.psd,.psb';   // PSD도 골라요 (PSB는 못 연다고 알려 줘요)
  i.onchange = () => importFiles(i.files, place ? { toCanvas: true } : settings.get('room') === 'image' ? { asNew: true } : { lib: true });
  i.click();
}
// 폴더째 열기: 하위 폴더까지 보관함에 같은 모양으로 넣고, 그림마다 새 그림판으로 (내보낼 때 그 폴더 모양 그대로 저장돼요)
function pickDir() {
  const i = h('input', { type: 'file', multiple: true }); i.webkitdirectory = true;
  i.onchange = () => { const items = fromPicker(i.files); items.sort((a, b) => a.dir.localeCompare(b.dir) || a.file.name.localeCompare(b.file.name, undefined, { numeric: true })); importList(items, { asNew: true }); };
  i.click();
}
const toBlob = c => new Promise(r => c.toBlob(r, 'image/png'));

// ---- 내보내기 (8.x '그림으로 저장하기'처럼): 범위·형식·화질·크기·NAI 정보를 골라 원래 파일 이름으로 ----
// NAI 정보는 기본으로 지워요: 글자 칸은 새로 구우면 빠지고, 투명도 끝 비트에 숨은 것은 clearStealth로 지워요
const TYPE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
// 그림판을 연 그림: 이름·폴더·원래 형식·NAI 정보를 이 그림에서 따요 (지우개 등으로 바뀐 그림이 아니라 처음 그림)
export function originOf(c) { const by = id => id && mediaById(id); return by(c.src) || c.layers.map(l => by(l.mediaId)).find(m => m && !m.hidden) || null; }
export const extOf = m => ((m && m.name.match(/\.(png|jpe?g|webp)$/i)) || [])[1];
const folderOfCv = c => { const m = originOf(c); return (m && m.folder) || null; };
export const fileSafe = s => String(s).replace(/[\\/:*?"<>|]/g, '_').trim() || '그림';
// 내보낼 그림판들: cur = 지금 그림판, fold = 지금 그림판과 같은 폴더(하위 폴더까지)의 그림판, all = 열린 그림판 모두
function scopeList(sc) {
  const p = state.project, c = canvasOf();
  if (sc === 'all') return p.canvases.slice();
  const f = sc === 'fold' && c && folderOfCv(c);
  if (f) { const set = folderDesc(f); return p.canvases.filter(x => set.has(folderOfCv(x))); }
  return c ? [c] : [];
}
// 원래 PNG의 글자 칸(tEXt·iTXt·zTXt)을 새 PNG의 IHDR 바로 뒤에 옮겨 담아요 (NAI 정보 남기기)
async function withText(blob, m) {
  const o = await mediaBlob(m.id); if (!o) return blob;
  const u = new Uint8Array(await o.arrayBuffer()), dv = new DataView(u.buffer), chunks = []; if (u[1] !== 0x50 || u[2] !== 0x4e) return blob;
  for (let p = 8; p + 12 <= u.length;) { const len = dv.getUint32(p), t = String.fromCharCode(u[p + 4], u[p + 5], u[p + 6], u[p + 7]); if (t === 'tEXt' || t === 'iTXt' || t === 'zTXt') chunks.push(u.slice(p, p + 12 + len)); if (t === 'IEND') break; p += 12 + len; }
  if (!chunks.length) return blob;
  const b = new Uint8Array(await blob.arrayBuffer()), at = 8 + 12 + new DataView(b.buffer).getUint32(8);
  return new Blob([b.subarray(0, at), ...chunks, b.subarray(at)], { type: 'image/png' });
}
// 바탕 그림을 옮기거나 키우지 않았으면 원래 그림의 투명도 값(숨은 정보가 든 곳)을 그대로 옮겨요. 둘 다 거의 불투명한 곳만 (지운 곳은 그대로 투명하게)
async function sameAlpha(c, out, m) {
  const l = c.layers.find(l => l.mediaId === m.id);
  if (!l || l.x || l.y || l.scale !== 1 || l.rot || l.flipX || l.flipY || c.w !== m.w || c.h !== m.h || out.width !== m.w || out.height !== m.h) return;
  const bmp = await ensureBitmap(m.id); if (!bmp) return;
  const t = document.createElement('canvas'); t.width = m.w; t.height = m.h; const tg = t.getContext('2d', { willReadFrequently: true }); tg.drawImage(bmp, 0, 0);
  const a = tg.getImageData(0, 0, m.w, m.h).data, g = out.getContext('2d', { willReadFrequently: true }), id = g.getImageData(0, 0, m.w, m.h), d = id.data;
  for (let i = 3; i < d.length; i += 4) if (d[i] >= 250 && a[i] >= 250) d[i] = a[i];
  g.putImageData(id, 0, 0);
}
// 합친 그림(flat) 한 장을 파일로 굽기: k = 배율, q = 화질(JPG·WebP), keep = NAI 정보 남기기, pre = flat의 숨은 정보를 이미 지웠어요(용량 맞추기). 결과 { blob, n(지운 숨은 정보 화소 수), w, h }
export async function bake(c, flat, ext, k, q, keep, pre = false) {
  const type = TYPE[ext] || 'image/png', jpg = type === 'image/jpeg', w = Math.max(1, Math.round(c.w * k)), hh = Math.max(1, Math.round(c.h * k));
  let out = flat, n = 0;
  if (type === 'image/webp' && Math.max(w, hh) > WEBP_MAX) throw new Error(`'${c.name}' 그림은 너무 길어서(긴 쪽 ${WEBP_MAX}px 넘음) WebP로 만들 수 없어요. 크기를 줄이거나 PNG·JPG로 저장해 주세요.`);   // 크롬은 더 긴 WebP를 알리지 않고 잘라요
  if (w !== flat.width || hh !== flat.height || jpg) { out = document.createElement('canvas'); out.width = w; out.height = hh; const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; if (jpg) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); } g.drawImage(flat, 0, 0, w, hh); }   // JPG는 투명한 곳이 흰색
  const src = keep && !jpg ? originOf(c) : null;
  if (keep) { if (src) await sameAlpha(c, out, src); } else if (!jpg && !pre) n = clearStealth(out);
  let blob = await new Promise(r => out.toBlob(r, type, q / 100));
  if (!blob) throw new Error(`'${c.name}' 그림은 너무 커서 만들지 못했어요. 크기를 줄여 주세요.`);
  if (src && src.meta && type === 'image/png') blob = await withText(blob, src);
  return { blob, n, w, h: hh };
}
// 저장: 한 장이면 파일 하나(설치판은 저장 창), 여러 장이면 고른 폴더나 ZIP. 저장했을 때만 알려요 (tail = NAI 정보 알림)
// HTML판의 내려받기는 브라우저가 정한 다운로드 폴더로 가요 (설치판은 고른 곳을 따로 알려요)
export const dlWhere = () => (appApi() ? '' : ' 브라우저의 다운로드 폴더에 있어요 (Ctrl+J로 볼 수 있어요).');
async function saveOut(files, zipName, tail = '') {
  if (files.length === 1) { const f = files[0], name = f.name.split('/').pop(); if (await download(f.blob, name)) { toast(`'${name}'로 내보냈어요.` + dlWhere() + tail); return true; } return false; }
  const r = await saveFiles(files, zipName);
  if (r) toast((r === 'dir' ? `그림 ${files.length}장을 고른 폴더에 저장했어요.` : `그림 ${files.length}장을 '${zipName}'으로 묶어 저장했어요.` + dlWhere()) + tail);
  return !!r;
}
// 알림 끝말: 남기기를 골랐으면 남겼다고(JPG만 나갔으면 빼고), 지웠으면 정보가 있던 그림일 때만 지웠다고 (n = 지운 투명도 화소 수).
// 남기기인데 WebP·JPG가 되어 프롬프트가 빠진 그림(files[i].lost)은 남겼다고 하지 않고 따로 알려요
const KIND_NAME = { webp: 'WebP', jpg: 'JPG', jpeg: 'JPG' };
export function naiTail(list, files, keep, n) {
  if (!keep) return n || list.some(c => (originOf(c) || {}).meta) ? ' NAI 정보는 지웠어요.' : '';
  const lost = files.filter(f => f.lost), kept = files.filter(f => !f.lost && !/\.jpe?g$/i.test(f.name)).length;
  if (!lost.length) return kept ? ' NAI 정보는 남겼어요.' : '';
  if (kept) return ` NAI 정보는 남겼어요. 다만 PNG가 아닌 그림 ${lost.length}장(WebP·JPG)에는 프롬프트가 남지 않았어요.`;
  if (files.length > 1) return ' PNG가 아닌 그림(WebP·JPG)이라 NAI 정보(프롬프트)가 남지 않았어요.';
  const f = lost[0], t = KIND_NAME[((f.name.match(/\.([a-z]+)$/i) || [])[1] || '').toLowerCase()] || 'PNG가 아닌';
  return f.fit && f.fit.type !== f.fit.type0 ? ` ${t}로 바뀐 그림이라 NAI 정보(프롬프트)는 남지 않았어요.` : ` ${t} 그림이라 NAI 정보(프롬프트)는 남지 않았어요. 남기려면 PNG로 저장해요.`;
}
// 남기기를 골랐는데 형식(WebP·JPG) 때문에 NAI 정보가 빠졌는지: 정보가 있던 그림일 때만 다 된 파일을 살펴봐요 (WebP는 투명도 끝 비트가 남았으면 남은 거예요)
export const naiLost = async (c, blob, keep) => { if (!keep || !blob || blob.type === 'image/png') return false; const m = originOf(c); return !!(m && m.meta) && !await hasMeta(blob).catch(() => false); };
// 막힌 그림판만 빼고 나머지는 내보내요. 막힌 것은 까닭과 함께 알려요 (첫 까닭은 알림에, 나머지는 오류 기록에). verb = '내보내' | '저장하'
export const skipWhy = (c, e, verb) => { const m = String((e && e.message) || e || ''); return /[가-힣]/.test(m) ? (m.includes(`'${c.name}'`) ? m : `'${c.name}' 그림판: ${m}`) : `'${c.name}' 그림판을 ${verb}지 못했어요. (${m.slice(0, 120)})`; };
export function tellSkipped(skipped, verb) {
  if (!skipped.length) return;
  const [a, ...rest] = skipped; rest.forEach(x => logErr('이미지 작업실', x));
  toast(skipped.length === 1 ? a : `그림판 ${skipped.length}개는 ${verb}지 못했어요. ${a} 다른 ${rest.length}개의 까닭은 오류 기록에 남겼어요.`, 'err');
}
const exportOpt = () => ({ scope: 'cur', fmt: 'same', q: 92, k: 1, ...(settings.get('imgExport') || {}), meta: settings.get('meta') === 'keep' ? 'keep' : 'strip' });
// 그림판들을 원래 이름으로 내보내요. 여러 장이면 그림판을 연 그림의 폴더 모양 그대로
export const exportGuard = { ask: null };   // 내보내기 전에 물어볼 것 (자동 흰칠 검토: 확인하지 않은 그림판이 있으면). false면 내보내지 않아요
let exporting = false;   // 내보내는 동안 또 누르면 두 번 만들지 않고 기다려 달라고 해요
async function exportCanvases(list, o) {
  if (!list.length) return false;
  if (exporting) { toast('그림판을 내보내는 중이에요. 다 되면 알려 드릴게요.'); return false; }
  exporting = true; try { return await exportRun(list, o); } finally { exporting = false; }
}
async function exportRun(list, o) {
  if (exportGuard.ask && !await exportGuard.ask(list)) return false;
  const many = list.length > 1, b = many || fitMax(o.cap) ? busy(many ? `그림판을 내보내는 중이에요. 0 / ${list.length}` : '그림을 용량에 맞추는 중이에요. 큰 그림은 조금 걸려요.') : null, files = [], outs = [], skipped = []; let n = 0;   // 용량 맞추기는 한 장이어도 몇 초 걸릴 수 있어서 알려요
  for (const [i, c] of list.entries()) {
    try {
      const src = originOf(c), ext = o.fmt === 'same' ? (extOf(src) || 'png').toLowerCase() : o.fmt, dir = many && src && src.folder ? folderPath(src.folder).split('/').map(fileSafe).join('/') + '/' : '';
      const r = await fitBake(c, await flatten(c), ext, o.k, o.q, o.meta === 'keep', o.cap); n += r.n;   // 용량 맞추기를 켰으면 화질·크기를 찾아요 (PNG를 바꿨으면 끝말도)
      files.push({ name: dir + fileSafe(c.name) + '.' + r.ext, blob: r.blob, fit: r.fit, lost: r.lost }); outs.push(c);
    } catch (e) { skipped.push(skipWhy(c, e, '내보내')); }   // 이 그림판만 빼고 나머지는 내보내요
    if (b && many) b.set(`그림판을 내보내는 중이에요. ${i + 1} / ${list.length}`);
  }
  if (b) b.done('');
  tellSkipped(skipped, '내보내');
  if (!files.length) return false;
  return saveOut(files, fileSafe(state.project.name) + ' 그림판.zip', naiTail(outs, files, o.meta === 'keep', n) + fitTail(files, o.cap));
}
// Ctrl+E: 지금 그림판을 마지막에 고른 형식·크기·NAI 정보로 바로 내보내요 (처음에는 원래 형식, 원래 크기, NAI 정보 지우기)
export const exportPng = () => exportCanvases(scopeList('cur'), exportOpt());
export const FW = { style: 'min-width:58px' };   // 내보내기 창의 칸 이름 너비 (가장 긴 'NAI 정보'에 맞춰 고르는 칸이 한 줄로 서게)
export const pickField = (O, label, k, opts, num, on) => h('label.field', null, h('span.field-name.w', FW, label), h('select.text', { 'aria-label': label, onchange: e => { O[k] = num ? +e.target.value : e.target.value; if (on) on(); } }, opts.filter(Boolean).map(([v, t]) => h('option', { value: v, selected: String(O[k]) === String(v) }, t))));
const scopeOpts = c => { const f = folderOfCv(c), nf = f ? scopeList('fold').length : 0, na = state.project.canvases.length; return [['cur', `지금 그림판 ('${c.name}')`], nf > 1 && ['fold', `'${folderById(f).name}' 폴더의 그림판 (${nf}개)`], na > 1 && ['all', `열린 그림판 모두 (${na}개)`]]; };
export const metaOpts = [['strip', '지우기 (프롬프트·설정이 안 남아요)'], ['keep', '남기기 (PNG·WebP만)']];
// 내보내기 창: 범위·형식·화질·크기·NAI 정보. 고른 값은 다음 Ctrl+E에도 그대로 써요
function exportDialog(scope) {
  const c = canvasOf(); if (!c) return; const O = exportOpt(), so = scopeOpts(c); if (scope) O.scope = scope;
  if (!so.some(x => x && x[0] === O.scope)) O.scope = 'cur';
  const oe = extOf(originOf(c)), qv = h('span.field-unit', null, String(O.q)), qi = h('input.range', { type: 'range', min: 50, max: 100, value: O.q, 'aria-label': '화질', oninput: e => { O.q = +e.target.value; qv.textContent = e.target.value; } }), qrow = h('label.field', null, h('span.field-name.w', FW, '화질'), qi, qv);
  const fit = fitField(O, () => O.fmt === 'png' || (O.fmt === 'same' && (O.scope !== 'cur' || !/^(jpe?g|webp)$/i.test(oe || ''))));   // 용량 맞추기 (PNG로 나갈 수 있으면 넘을 때 할 일도)
  const lossy = () => { const on = O.fmt === 'jpg' || O.fmt === 'webp' || (O.fmt === 'same' && O.scope === 'cur' && /^(jpe?g|webp)$/i.test(oe || '')) || (O.fmt === 'same' && O.scope !== 'cur'); qi.disabled = !on; qrow.style.opacity = on ? '' : '.45'; qrow.title = on ? '' : 'PNG는 화질을 낮추지 않아요'; fit.sync(); };
  const body = h('div.vid-form', null,
    pickField(O, '범위', 'scope', so, false, () => lossy()),
    h('div.field-row', null, pickField(O, '형식', 'fmt', [['same', `원래 형식${oe ? ` (${oe.toUpperCase()})` : ''}`], ['png', 'PNG (가장 깨끗함)'], ['jpg', 'JPG (작은 용량)'], ['webp', 'WebP (작고 선명)']], false, () => lossy()), pickField(O, '크기', 'k', [[0.5, '절반'], [1, '원래 크기'], [2, '2배']], true)),
    qrow, fit,
    pickField(O, 'NAI 정보', 'meta', metaOpts),
    psdRow(() => scopeList(O.scope), () => O.meta),   // 레이어째 PSD로 내보내기 (NAI 정보 칸을 따라요)
    h('p.dlg-text', null, foldText('내보내기는 고른 곳에 따로 만드는 사본이에요(고친 그림판 표시 ●는 그대로예요).', '고친 그림을 저장할 곳에 바로 반영하려면 저장(' + (fmtKeys(keysOf('file.saveChanged')) || '파일 메뉴') + ')을 써요. 그림판 이름으로 저장해요. 여러 장이면 보관함의 폴더 모양 그대로 고른 폴더나 ZIP 하나에 담아요. 화질은 JPG·WebP에만 쓰여요. NAI 정보는 그림 속에 숨은 프롬프트·설정값이에요. JPG는 늘 지워지고, 남기기는 그림을 옮기거나 키우지 않았을 때 가장 잘 남아요.')));
  dialog({ title: '그림판 내보내기', body, buttons: [{ label: '취소' }, { label: '내보내기', primary: true, run: () => {
    settings.set('imgExport', { scope: O.scope, fmt: O.fmt, q: O.q, k: O.k, cap: O.cap }); settings.set('meta', O.meta); exportCanvases(scopeList(O.scope), O);
  } }] });
  lossy();
}
// 여러 크기·형식으로 한 번에 내보내기
function exportSet() {
  const c = canvasOf(); if (!c) return; const O = { png: true, jpg: false, webp: false, sizes: '100, 50', q: 90, scope: 'cur', ...(settings.get('exportSet') || {}), meta: settings.get('meta') === 'keep' ? 'keep' : 'strip' }, so = scopeOpts(c);
  if (!so.some(x => x && x[0] === O.scope)) O.scope = 'cur';
  const chk = (k, label) => h('label.check', null, h('input', { type: 'checkbox', checked: !!O[k], onchange: e => { O[k] = e.target.checked; } }), label);
  const fmtsOf = () => ['png', 'jpg', 'webp'].filter(f => O[f]), sizesOf = () => [...new Set(String(O.sizes).split(/[,\s]+/).map(Number).filter(v => v >= 1 && v <= 400))];
  const go = async () => {
    const fmts = fmtsOf(), sizes = sizesOf(), { meta, ...rest } = O; settings.set('exportSet', rest); settings.set('meta', meta);
    const list = scopeList(O.scope); if (exportGuard.ask && !await exportGuard.ask(list)) return;
    const many = list.length > 1, b = busy(`그림을 만드는 중이에요. 0 / ${list.length}`), files = [], outs = [], skipped = []; let n = 0;
    const skip = (cv, e) => { const w = skipWhy(cv, e, '내보내'); if (!skipped.includes(w)) skipped.push(w); };
    for (const [i, cv] of list.entries()) {   // 막힌 것(너무 길어서 WebP가 안 되는 크기 등)만 빼고 나머지 그림판·크기·형식은 만들어요 (검수 45)
      try {
        const flat = await flatten(cv), src = originOf(cv), dir = many && src && src.folder ? folderPath(src.folder).split('/').map(fileSafe).join('/') + '/' : ''; let made = 0;
        for (const pct of sizes) for (const ext of fmts) { try { const r = await bake(cv, flat, ext, pct / 100, O.q, meta === 'keep'); n += r.n; files.push({ name: `${dir}${fileSafe(cv.name)}${sizes.length > 1 || pct !== 100 ? ` ${r.w}x${r.h}` : ''}.${ext}`, blob: r.blob, lost: await naiLost(cv, r.blob, meta === 'keep') }); made++; } catch (e) { skip(cv, e); } }
        if (made) outs.push(cv);
      } catch (e) { skip(cv, e); }
      b.set(`그림을 만드는 중이에요. ${i + 1} / ${list.length}`);
    }
    b.done(''); tellSkipped(skipped, '내보내'); if (!files.length) return;
    saveOut(files, fileSafe(many ? state.project.name : c.name) + ' 묶음.zip', naiTail(outs, files, meta === 'keep', n));
  };
  dialog({ title: '여러 크기·형식으로 내보내기', body: h('div.vid-form', null,
    pickField(O, '범위', 'scope', so),
    h('div.btn-row', null, chk('png', 'PNG'), chk('jpg', 'JPG'), chk('webp', 'WebP')),
    h('label.field', null, h('span.field-name.w', FW, '크기 (%)'), h('input.text', { type: 'text', value: O.sizes, 'aria-label': '크기', oninput: e => { O.sizes = e.target.value; } })),
    h('label.field', null, h('span.field-name.w', FW, '화질'), h('input.range', { type: 'range', min: 40, max: 100, value: O.q, 'aria-label': '화질', oninput: e => { O.q = +e.target.value; e.target.nextSibling.textContent = e.target.value; } }), h('span.field-unit', null, String(O.q))),
    pickField(O, 'NAI 정보', 'meta', metaOpts),
    h('p.dlg-text', null, `크기는 쉼표로 여러 개를 적어요. 100은 원래 크기(${c.w} × ${c.h})예요. 화질은 JPG와 WebP에만 쓰여요. JPG는 투명한 곳이 흰색이 돼요.`)),
    buttons: [{ label: '취소' }, { label: '내보내기', primary: true, run: () => { if (!fmtsOf().length || !sizesOf().length) { toast('형식과 크기를 하나 이상 골라 주세요.', 'err'); return false; } go(); } }] });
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
const selEffect = rec(async (kind, color) => {
  const c = canvasOf(), f = feather(), b = c && softBounds(c, f); if (!c || !b) return;
  const src = await flatten(c), t = document.createElement('canvas'); t.width = b.w; t.height = b.h; const g = t.getContext('2d'), size = Math.max(4, Math.round(Math.max(b.w, b.h) / (kind === 'mosaic' ? 18 : 28)));
  if (kind === 'fill') { g.fillStyle = color || '#ffffff'; g.fillRect(0, 0, b.w, b.h); }
  else if (kind === 'mosaic') { const sw = Math.max(1, Math.round(b.w / size)), sh = Math.max(1, Math.round(b.h / size)), sm = document.createElement('canvas'); sm.width = sw; sm.height = sh; sm.getContext('2d').drawImage(src, b.x, b.y, b.w, b.h, 0, 0, sw, sh); g.imageSmoothingEnabled = false; g.drawImage(sm, 0, 0, b.w, b.h); }
  else { g.filter = `blur(${size}px)`; g.drawImage(src, -b.x, -b.y); g.filter = 'none'; }
  g.globalCompositeOperation = 'destination-in'; g.drawImage(selSoft(f), -b.x, -b.y);
  const name = { blur: '흐리게', mosaic: '모자이크', fill: '색 채우기' }[kind];
  await layerFromBlob(c, await toBlob(t), name, { x: b.x, y: b.y }); commit('고른 곳 ' + name);
});
// 그림판을 네모 r로 잘라요. 레이어는 그대로 두고 자리만 옮겨요(되돌릴 수 있어요)
function cropRect(c, r, sels = true) {
  const x = Math.round(r.x), y = Math.round(r.y), w = Math.max(1, Math.round(r.w)), hh = Math.max(1, Math.round(r.h));
  if (sels) (c.sels || []).forEach(s => { s.x = (s.x || 0) - x; s.y = (s.y || 0) - y; s.cw = w; s.ch = hh; });   // 저장한 고른 곳도 같은 자리에 (selmore.js)
  c.layers.forEach(l => { l.x -= x; l.y -= y; }); if (c.lines) c.lines = { v: (c.lines.v || []).map(v => v - x).filter(v => v > 0 && v < w), h: (c.lines.h || []).map(v => v - y).filter(v => v > 0 && v < hh) };
  c.w = w; c.h = hh;
}
// 고른 곳의 네모로 그림판을 잘라요
function cropToSel() {
  const c = canvasOf(), b = selBounds(); if (!c || !b) return;
  cropRect(c, b); selNone(); commit('고른 곳으로 자르기'); fit();
}

// ---- 자르기 도구 (8.x처럼): 남길 곳을 끌어서 고르고 Enter. 비율을 고르면 그 비율로만 끌려요. 그림판마다 따로, 탭을 넘기면 새로 시작해요 ----
const CROP_RATIOS = [['0', '자유'], ['img', '원래 비율'], ['1:1', '1:1'], ['4:5', '4:5'], ['3:4', '3:4'], ['2:3', '2:3'], ['9:16', '9:16'], ['16:9', '16:9']];
let crop = null, cropPrev = 'move', cropIns = null;   // crop = { id: 그림판, w, h: 그때 그림판 크기, r: 남길 곳 }, cropIns = 위쪽 줄의 가로·세로 칸
const cropOpt = () => ({ ratio: '0', turn: false, ...(settings.get('crop') || {}) });
// 고른 비율 (가로 ÷ 세로). 0 = 자유. 원래 비율 = 그림판을 연 그림의 비율. turn = 가로세로를 바꿔서
function cropR(c) {
  const o = cropOpt(); let R = 0;
  if (o.ratio === 'img') { const m = originOf(c); R = m && m.w && m.h ? m.w / m.h : c.w / c.h; } else { const [a, b] = String(o.ratio).split(':').map(Number); R = a && b ? a / b : 0; }
  return R && o.turn ? 1 / R : R;
}
function cropOf(c) {
  if (!crop || crop.id !== c.id || crop.w !== c.w || crop.h !== c.h) {   // 처음이거나 다른 그림판: 고른 곳이 있으면 그 네모에서, 없으면 그림판 전체에서 시작해요
    const b = sel.any && sel.id === c.id && sel.w === c.w && sel.h === c.h ? selBounds() : null;
    crop = { id: c.id, w: c.w, h: c.h, r: b ? { ...b } : { x: 0, y: 0, w: c.w, h: c.h } }; cropFit(c);
  }
  return crop;
}
// 고른 비율로 다시 맞춰요: 넓이는 지금과 비슷하게, 가운데는 그대로 (비율을 여러 번 바꿔도 점점 작아지지 않게)
function cropFit(c) {
  const R = cropR(c), r = crop.r; if (!R) return;
  const area = Math.max(64, r.w * r.h); let w = Math.sqrt(area * R), hh = w / R; const k = Math.min(1, c.w / w, c.h / hh); w *= k; hh *= k;
  crop.r = { x: clamp(r.x + r.w / 2 - w / 2, 0, c.w - w), y: clamp(r.y + r.h / 2 - hh / 2, 0, c.h - hh), w, h: hh };
}
// 누른 자리: 가장자리·모서리(hx, hy = -1·0·1)인지, 안쪽(move)인지
function cropHit(r, p) {
  const t = 9 / view.zoom, nx = Math.abs(p.x - r.x) < t ? -1 : Math.abs(p.x - (r.x + r.w)) < t ? 1 : 0, ny = Math.abs(p.y - r.y) < t ? -1 : Math.abs(p.y - (r.y + r.h)) < t ? 1 : 0;
  if ((nx || ny) && p.x > r.x - t && p.x < r.x + r.w + t && p.y > r.y - t && p.y < r.y + r.h + t) return { hx: nx, hy: ny };
  return p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h ? { move: true } : null;
}
const cropCursor = h => !h ? 'crosshair' : h.move ? 'move' : h.hx && h.hy ? (h.hx === h.hy ? 'nwse-resize' : 'nesw-resize') : h.hx ? 'ew-resize' : 'ns-resize';
// 남길 곳이 아직 그림판 전체면 안쪽을 끌어도 옮길 데가 없어요: 그때는 끈 만큼 새로 골라요 ('남길 곳을 끌어서 골라요'대로)
const cropWhole = (c, r) => Math.round(r.x) <= 0 && Math.round(r.y) <= 0 && Math.round(r.w) >= c.w && Math.round(r.h) >= c.h;
function cropDown(e, c, p, at) {
  const C = cropOf(c), o = { ...C.r }, hit = cropHit(o, p), R = cropR(c), kind = !hit || (hit.move && cropWhole(c, o)) ? 'new' : hit.move ? 'move' : 'size', sx = clamp(p.x, 0, c.w), sy = clamp(p.y, 0, c.h);
  drag(e, ev => {
    const q = at(ev), X = clamp(q.x, 0, c.w), Y = clamp(q.y, 0, c.h);
    if (kind === 'move') { C.r = { ...o, x: clamp(o.x + q.x - p.x, 0, c.w - o.w), y: clamp(o.y + q.y - p.y, 0, c.h - o.h) }; drawSoon(); tick(); return; }
    let ax, ay, bx, by;   // a = 그대로 있는 모서리, b = 끄는 모서리
    if (kind === 'new') { ax = sx; ay = sy; bx = X; by = Y; }
    else { ax = hit.hx > 0 ? o.x : o.x + o.w; bx = hit.hx ? X : o.x; ay = hit.hy > 0 ? o.y : o.y + o.h; by = hit.hy ? Y : o.y; if (!hit.hx) { ax = o.x; bx = o.x + o.w; } if (!hit.hy) { ay = o.y; by = o.y + o.h; } }
    if (R && kind === 'size' && !(hit.hx && hit.hy)) {   // 비율을 지키며 가장자리를 끌면 다른 쪽은 가운데를 지켜요
      if (hit.hx) { let w = Math.abs(bx - ax), hh = w / R; if (hh > c.h) { hh = c.h; w = hh * R; } C.r = { x: bx >= ax ? ax : ax - w, y: clamp(o.y + o.h / 2 - hh / 2, 0, c.h - hh), w, h: hh }; }
      else { let hh = Math.abs(by - ay), w = hh * R; if (w > c.w) { w = c.w; hh = w / R; } C.r = { x: clamp(o.x + o.w / 2 - w / 2, 0, c.w - w), y: by >= ay ? ay : ay - hh, w, h: hh }; }
      drawSoon(); tick(); return;
    }
    if (R) {
      let w = Math.abs(bx - ax), hh = Math.abs(by - ay); if (w / Math.max(hh, 1e-6) > R) hh = w / R; else w = hh * R;
      const dx = bx >= ax ? 1 : -1, dy = by >= ay ? 1 : -1, lim = Math.min(1, (dx > 0 ? c.w - ax : ax) / Math.max(w, 1e-6), (dy > 0 ? c.h - ay : ay) / Math.max(hh, 1e-6));
      w *= lim; hh *= lim; bx = ax + dx * w; by = ay + dy * hh;
    }
    C.r = { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) }; drawSoon(); tick();
  }, () => { if (kind === 'new' && (C.r.w * view.zoom < 4 || C.r.h * view.zoom < 4)) C.r = o; draw(); tick(); });   // 그냥 눌렀으면 그대로
}
// 가로·세로 칸에 적은 크기로 (가운데는 그대로, 비율을 골랐으면 다른 쪽이 따라와요)
function cropSize(c, k, v) {
  const C = cropOf(c), r = C.r, R = cropR(c); if (!(v >= 1)) return;
  let w = k === 'w' ? v : R ? v * R : r.w, hh = k === 'h' ? v : R ? v / R : r.h; const f = Math.min(1, c.w / w, c.h / hh); w *= f; hh *= f;
  C.r = { x: clamp(r.x + r.w / 2 - w / 2, 0, c.w - w), y: clamp(r.y + r.h / 2 - hh / 2, 0, c.h - hh), w, h: hh }; draw(); tick();
}
function drawCrop(c) {
  if (view.tool !== 'crop') return;
  if (lvOn) return drawLevel(c);   // 수평 맞추기: 자를 곳 대신 격자와 그은 선
  const r = cropOf(c).r, z = view.zoom, x = view.ox + r.x * z, y = view.oy + r.y * z, w = r.w * z, hh = r.h * z;
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.rect(view.ox, view.oy, c.w * z, c.h * z); ctx.rect(x, y, w, hh); ctx.fill('evenodd');
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, w, hh);
  ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 1; ctx.beginPath();   // 삼등분 선
  for (const k of [1, 2]) { ctx.moveTo(x + w * k / 3, y); ctx.lineTo(x + w * k / 3, y + hh); ctx.moveTo(x, y + hh * k / 3); ctx.lineTo(x + w, y + hh * k / 3); }
  ctx.stroke(); ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.5)';
  for (const [a, b] of [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]]) { ctx.fillRect(x + w * a - 4, y + hh * b - 4, 8, 8); ctx.strokeRect(x + w * a - 4, y + hh * b - 4, 8, 8); }
  const t = `${Math.round(r.w)} × ${Math.round(r.h)}`; ctx.font = '600 12px sans-serif'; const tw = ctx.measureText(t).width, ty = Math.max(0, y - 24);
  ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(x, ty, tw + 14, 20); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(t, x + 7, ty + 10);
  ctx.restore();
  if (cropIns) { const [wi, hi] = cropIns; if (document.activeElement !== wi) wi.value = Math.round(r.w); if (document.activeElement !== hi) hi.value = Math.round(r.h); }
}
// 다른 그림판에도 같은 자리로: 가운데 자리는 비율대로, 크기는 고른 비율로 들어가는 가장 큰 네모에 견준 만큼
function cropLike(c0, r0, c) {
  if (c === c0) return r0;
  const R = cropR(c), fx = (r0.x + r0.w / 2) / c0.w, fy = (r0.y + r0.h / 2) / c0.h; let w, hh;
  if (R) { const big = cc => Math.min(cc.w, cc.h * R), k = r0.w / Math.max(1, Math.min(c0.w, c0.h * cropR(c0))); w = clamp(k, 0, 1) * big(c); hh = w / R; }
  else { w = r0.w / c0.w * c.w; hh = r0.h / c0.h * c.h; }
  return { x: clamp(fx * c.w - w / 2, 0, c.w - w), y: clamp(fy * c.h - hh / 2, 0, c.h - hh), w, h: hh };
}
function cropApply(all) {
  const c = canvasOf(); if (!c || view.tool !== 'crop') return;
  const r = cropOf(c).r, list = all ? state.project.canvases.slice() : [c];
  if (r.w < 8 || r.h < 8) { toast('남길 곳이 너무 작아요. 그림판을 끌어서 다시 골라 주세요.'); return; }
  if (cropWhole(c, r)) { toast('남길 곳을 끌어서 골라 주세요. 지금은 그림판 전체예요.'); return; }   // 모두 자르기도 (아무것도 안 바뀌는 기록이 남지 않게)
  const rs = list.map(cc => cropLike(c, r, cc)); selNone();
  list.forEach((cc, i) => cropRect(cc, rs[i])); crop = null;
  commit(all ? `그림판 ${list.length}개 자르기` : '자르기'); fit();
  toast(all ? `그림판 ${list.length}개를 같은 자리로 잘랐어요. 그림판마다 Ctrl+Z로 그 그림판만 되돌릴 수 있어요.` : `${c.w} × ${c.h} 크기로 잘랐어요. 되돌리기(Ctrl+Z)로 돌릴 수 있어요.`);
}
// ---- 보정 도우미 (8.x 고급 보정처럼): 프리셋, 자동 보정, 보정 복사·붙여넣기, 다른 그림판에도 같은 보정, 누르고 원본 보기 ----
// 기본 프리셋: 8.x의 보정 프리셋을 2.0 보정 값(노출·밝은 곳·어두운 곳·색온도·활기·선명하게·곡선)과 새 보정(또렷하게·필름 알갱이·색 바램·분할 톤·색깔별)으로 옮겼어요
export const ADJ_LOOKS = [
  ['선명한 애니', { vib: 28, sharp: 30, sh: 12, contrast: 6, clarity: 20 }],
  ['살짝 선명하게', { sharp: 45, vib: 10, clarity: 10 }],
  ['따뜻하게', { temp: 30, vib: 8, hl: 4, stA: 18, stSh: '#5a3a2a', stHi: '#ffb35c' }],
  ['차갑게', { temp: -30, tint: 4, vib: 6 }],
  ['영화 느낌', { temp: -6, vib: 8, contrast: 6, fade: 8, stA: 38, stSh: '#1c6b8a', stHi: '#ffa85c', curve: [0.04, 0.2, 0.5, 0.8, 0.97] }],
  ['필름', { vib: -12, temp: 8, fade: 30, grain: 28, grainSz: 1.6, curve: [0.06, 0.24, 0.5, 0.77, 0.95] }],
  ['빈티지', { temp: 22, vib: -28, sat: -6, fade: 40, grain: 18, stA: 30, stSh: '#3b2a5c', stHi: '#ffd08a' }],
  ['파스텔', { exposure: 8, hl: -20, sh: 30, vib: -18, fade: 22, curve: [0.1, 0.32, 0.56, 0.78, 0.97] }],
  ['밤 분위기', { exposure: -22, temp: -36, tint: 8, hl: -20, vib: -6, stA: 30, stSh: '#0b1a4a', stHi: '#9fb6ff' }],
  ['흑백 진하게', { sat: -100, contrast: 18, clarity: 30, curve: [0, 0.2, 0.5, 0.82, 1] }],
  ['뽀얗게', { exposure: 12, sh: 25, hl: -10, vib: -6, temp: 6, contrast: -10, clarity: -30 }],
  ['강렬하게', { vib: 40, sat: 8, contrast: 14, black: 10, clarity: 32, curve: [0, 0.21, 0.5, 0.8, 1] }],
];
export const myAdjLooks = () => settings.get('adjLooks') || [];
const isCv = t => !!(t && Array.isArray(t.layers));
// 보정을 받을 곳: 고른 레이어들(잠긴 것은 빼고), 아무것도 안 골랐으면 그림판 전체 보정
export function adjTargets() { const c = canvasOf(); if (!c) return []; return layerOf() ? picked().filter(l => !l.locked) : [c]; }
// 쓸데없는 0 값을 뺀 보정 값 (전체 보정에는 흐림이 없어요). 비었으면 null. 필터 파일·색 맞추기의 세기 0은 남겨요
export function cleanAdj(a, cvWide) {
  const o = {}; for (const [k, v] of Object.entries(a || {})) if ((v || (v === 0 && (k === 'lutA' || k === 'cmA'))) && !(cvWide && k === 'blur')) o[k] = Array.isArray(v) ? [...v] : v;
  if (o.curve && (o.curve.length !== 5 || o.curve.every((v, i) => Math.abs(v - CURVE0[i]) < 1e-3))) delete o.curve;
  tidyAdv(o);
  return Object.keys(o).length ? o : null;
}
export function putAdj(t, a) { const v = cleanAdj(a, isCv(t)); if (v) t.adj = v; else delete t.adj; }
const cmPart = a => Object.fromEntries(CM_KEYS.filter(k => a && a[k] != null).map(k => [k, a[k]]));   // 다른 그림 색에 맞추기 값 (그림마다 따로 계산한 것)
export function applyLook(a, name) {
  const ts = adjTargets(); if (!ts.length) { if (layerOf()) toast('잠긴 레이어예요. 잠금을 풀고 다시 해 주세요.', 'err'); return; }
  ts.forEach(t => putAdj(t, { ...a, blur: t.adj && t.adj.blur, ...cmPart(t.adj) }));   // 흐림과 색 맞추기는 그대로 두고 색감만 바꿔요
  commit('보정 프리셋: ' + name);
}
export async function saveLook() {
  const t = adjTargets()[0], a = t && cleanAdj({ ...t.adj, ...Object.fromEntries(CM_KEYS.map(k => [k, 0])) }, true); if (!t) return;   // 색 맞추기는 그 그림에만 맞는 값이라 빼요
  if (!a) { toast('저장할 보정이 없어요. 먼저 보정을 바꿔 주세요.'); return; }
  const name = await askText('보정 프리셋 이름', '내 보정 ' + (myAdjLooks().length + 1), '저장'); if (!name || !name.trim()) return;
  const n = name.trim().slice(0, 20); settings.set('adjLooks', [...myAdjLooks().filter(x => x.name !== n), { name: n, v: a }]); emit();
  toast(`'${n}' 프리셋을 저장했어요. 다른 그림판과 다른 작업에서도 쓸 수 있어요.`);
}
export function dropLook(i) { const L = myAdjLooks().slice(), x = L.splice(i, 1)[0]; if (!x) return; settings.set('adjLooks', L); emit(); toast(`'${x.name}' 프리셋을 지웠어요.`); }
let adjClip = null;   // 보정 복사: 값만 들고 있어요
export const adjClipboard = () => adjClip;
function copyAdj() {
  const t = adjTargets()[0], a = t && cleanAdj(t.adj, false); if (!t) return;
  if (!a) { toast('복사할 보정이 없어요. 먼저 보정을 바꿔 주세요.'); return; }
  adjClip = a; emit(); toast('보정을 복사했어요. 다른 레이어나 그림판을 고르고 붙여 넣어요.');
}
// 붙여넣기: 다른 그림 색에 맞추기는 받는 그림마다 같은 기준으로 다시 계산해요 (그림마다 색이 달라서요)
const pasteAdj = rec(async () => { const ts = adjTargets(), a = adjClip; if (!a || !ts.length) return; for (const t of ts) putAdj(t, await refitCm(t, a)); commit('보정 붙여넣기'); });
// 다른 그림판에서 같은 보정을 받을 그림: 그 그림판을 연 그림, 없으면 맨 아래의 보이는 그림 레이어
export const mainPic = c => c.layers.find(l => l.mediaId === c.src && !l.locked) || c.layers.find(l => !l.paint && !l.cover && !l.text && !isEl(l) && l.visible && !l.locked) || null;
const adjToCanvases = rec(async scope => {
  keepRedo(state.project.activeCanvas);   // 이 그림판은 그대로라 다시 하기도 남겨요 (그 뒤에 작업을 다시 읽어요)
  const c0 = canvasOf(), t0 = adjTargets()[0], list = scope === 'fold' ? sameFolder() : state.project.canvases; if (!c0 || !t0) return;
  const a = cleanAdj(t0.adj, false), ts = list.filter(c => c !== c0).map(c => (isCv(t0) ? c : mainPic(c))).filter(Boolean), vs = [];
  for (const t of ts) vs.push(await refitCm(t, a));   // 색 맞추기는 그림판마다 다시 계산해요
  let n = 0; ts.forEach((t, i) => { putAdj(t, vs[i]); n++; });
  if (!n) { toast('같은 보정을 넣을 다른 그림판이 없어요.'); return; }
  commit(`보정을 그림판 ${n}개에 넣기`);
  toast(`그림판 ${n}개에 같은 보정을 넣었어요${isCv(t0) ? ' (전체 보정)' : ' (그림판마다 바탕 그림에)'}. 그 그림판에서 Ctrl+Z를 누르면 그 그림판에서만 빠져요.`);
});
// 자동 보정 (8.x처럼): 가장 어두운 곳·밝은 곳을 찾아 끝을 맞추고 중간 밝기를 고르게. 그림마다 따로 계산해요
function levelsOf(img) {
  const k = Math.min(1, 400 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), hh = Math.max(1, Math.round(img.height * k));
  const t = document.createElement('canvas'); t.width = w; t.height = hh; const g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, hh);
  const d = g.getImageData(0, 0, w, hh).data, H = new Uint32Array(256); let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { H[Math.round(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114)]++; n++; }
  if (n < 16) return null;
  const pct = q => { let s = 0; for (let i = 0; i < 256; i++) { s += H[i]; if (s >= n * q) return i; } return 255; };
  let lo = Math.min(pct(0.004), 60), hi = Math.max(pct(0.996), 195); if (hi - lo < 40) { lo = 0; hi = 255; }
  const cur = clamp((pct(0.5) - lo) / Math.max(1, hi - lo), 0.05, 0.95), ex = clamp(Math.log(0.48) / Math.log(cur), 0.625, 1.6);
  return { black: Math.round(lo / 255 * 200), white: Math.round((255 - hi) / 255 * 200), gamma: Math.round(-100 * Math.log2(ex)) };
}
async function autoAdj() {
  const ts = adjTargets(); let n = 0; if (!ts.length) return;
  for (const t of ts) {
    const a = levelsOf(isCv(t) ? await flatten({ ...t, adj: null }) : await layerPic(t)); if (!a) continue;
    putAdj(t, { ...(t.adj || {}), ...a, vib: t.adj && t.adj.vib != null ? t.adj.vib : 8 }); n++;
  }
  if (!n) { toast('그림이 거의 투명해서 맞출 수 없어요.'); return; }
  commit('자동 보정'); toast('자동으로 맞췄어요. 끝 조이기·중간 밝기·활기 값을 더 다듬을 수 있어요.');
}
// 원본 비교: 누르고 있는 동안 화면에서만 보정을 빼요
export function bareView(on) { on = !!on; if (view.bare === on) return; view.bare = on; draw(); }
// 프리셋 견본 그림: 레이어면 그 그림, 그림판이면 보정 전의 합친 그림 (작게, 바뀔 때만 다시 만들어요)
const lookSrc = new Map();
export async function adjThumbSrc(t) {
  const key = isCv(t) ? JSON.stringify([t.w, t.h, t.bg, t.layers.map(l => [l.mediaId, l.maskId, l.x, l.y, l.scale, l.rot, l.visible, l.opacity, l.blend, l.adj, l.flipX, l.flipY, l.clip])]) : t.mediaId + '|' + (t.maskId || '');
  const k0 = isCv(t) ? 'c' + t.id : 'l' + t.id, hit = lookSrc.get(k0); if (hit && hit.key === key) return hit.cv;
  const img = isCv(t) ? await flatten({ ...t, adj: null }, null, Math.min(1, 320 / Math.max(t.w, t.h))) : await layerPic(t); if (!img) return null;   // 그림판은 작게 합쳐요 (큰 그림판에서 레이어를 바꿀 때마다 제 크기로 합치면 몇 초씩 멈춰요)
  const f = Math.min(1, 160 / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(img.width * f)); cv.height = Math.max(1, Math.round(img.height * f));
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); if (lookSrc.size > 40) lookSrc.clear(); lookSrc.set(k0, { key, cv }); return cv;
}
// 견본 하나: 가운데를 채워 그려요. 패널을 다시 그릴 때마다 보정을 새로 입히지 않게 그린 것을 들고 있어요
const lookDone = new WeakMap();
export function adjThumb(cv, src, a) {
  const W = cv.width, H = cv.height, key = W + 'x' + H + JSON.stringify(a); let m = lookDone.get(src); if (!m) lookDone.set(src, m = new Map());
  let t = m.get(key);
  if (!t) {
    t = document.createElement('canvas'); t.width = W; t.height = H; const g = t.getContext('2d'), k = Math.max(W / src.width, H / src.height), w = src.width * k, hh = src.height * k;
    g.filter = filterOf({ adj: { ...a, blur: 0 }, scale: 1 }); g.drawImage(src, (W - w) / 2, (H - hh) / 2, w, hh);
    if (advOn(a)) { const r = advRun(null, () => t, W, H, a, { px: 3, ref: Math.min(W, H), seed: 'look' }); if (r) t = r; }   // 새 보정(효과·분할 톤 등)까지 (견본은 작아서 알갱이를 줄인 그림처럼)
    if (!cubeWait(a)) { if (m.size > 60) m.clear(); m.set(key, t); }   // 필터 파일을 읽는 중이면 다음에 다시
  }
  const g = cv.getContext('2d'); g.clearRect(0, 0, W, H); g.drawImage(t, 0, 0);
}
// ---- 그림판 크기 (8.x '크기 바꾸기'): 그림 크기 = 레이어까지 같이 키우고 줄이기, 캔버스 크기 = 기준 자리에 맞춰 여백을 붙이거나 잘라내기 ----
// 레이어는 배율만 바뀌고 원본 그림은 그대로라 언제든 되돌릴 수 있어요
const r2 = v => Math.round(v * 100) / 100;
function scaleCanvas(c, k) {
  c.layers.forEach(l => { l.x = r2(l.x * k); l.y = r2(l.y * k); l.scale *= k; });
  if (c.lines) c.lines = { v: (c.lines.v || []).map(v => Math.round(v * k)), h: (c.lines.h || []).map(v => Math.round(v * k)) };
  c.w = Math.max(1, Math.round(c.w * k)); c.h = Math.max(1, Math.round(c.h * k));
}
// 새 크기 nw × nh, (ax, ay) = 기준 자리 (0 왼쪽·위, 0.5 가운데, 1 오른쪽·아래). bg = 넓어질 때 바탕색 (null이면 투명하게)
function padCanvas(c, nw, nh, ax, ay, bg) {
  const dx = Math.round((nw - c.w) * ax), dy = Math.round((nh - c.h) * ay), grow = nw > c.w || nh > c.h;
  c.layers.forEach(l => { l.x += dx; l.y += dy; });
  if (c.lines) c.lines = { v: (c.lines.v || []).map(v => v + dx).filter(v => v > 0 && v < nw), h: (c.lines.h || []).map(v => v + dy).filter(v => v > 0 && v < nh) };
  c.w = nw; c.h = nh; if (grow) c.bg = bg || 'transparent';
}
const IMG_K = [[0.5, '절반'], [0.75, '75%'], [1.5, '1.5배'], [2, '2배']], IMG_PX = [['long', 1080, '긴 쪽 1080'], ['long', 1920, '긴 쪽 1920'], ['wid', 1080, '가로 1080']], PAD_R = ['1:1', '4:5', '3:4', '9:16', '16:9'];
// 비율에 맞춰 그림이 다 보이게 여백을 붙인 크기
const padTo = (c, v) => { const [a, b] = v.split(':').map(Number); return [Math.max(c.w, Math.round(c.h * a / b)), Math.max(c.h, Math.round(c.w * b / a))]; };
function sizeDialog(mode) {
  const c0 = canvasOf(); if (!c0) return;
  // 늘어난 곳: 바탕색을 깔아 둔 그림판이면 그 색으로, 아니면 지난번에 고른 대로
  const so = scopeOpts(c0), S = { mode, w: c0.w, h: c0.h, how: null, anchor: 4, fill: bgOn(c0) || settings.get('padFill') === 'color' ? 'color' : 'none', color: bgOn(c0) ? c0.bg : settings.get('padColor') || '#ffffff', scope: 'cur' }, body = h('div.vid-form');
  const on = b => b ? 'border-color:var(--potato);color:var(--potato)' : '';
  const pick = (how, w, hh) => { S.how = how; S.w = w; S.h = hh; render(); };
  const numIn = k => h('input.num', { type: 'number', min: 1, max: 16000, value: Math.round(S[k]), style: 'width:84px', 'aria-label': k === 'w' ? '가로' : '세로', oninput: e => {
    const v = +e.target.value; if (!(v > 0)) return; S.how = null; S[k] = v;
    if (S.mode === 'img') { const o = k === 'w' ? 'h' : 'w', f = k === 'w' ? c0.h / c0.w : c0.w / c0.h; S[o] = Math.max(1, Math.round(v * f)); body.querySelector(`input[aria-label="${o === 'w' ? '가로' : '세로'}"]`).value = S[o]; }   // 그림 크기는 비율 그대로
    pct.textContent = info(); body.querySelectorAll('[data-how]').forEach(b => { b.style.cssText = ''; });
  } });
  const info = () => S.mode === 'img' ? `${Math.round(S.w / c0.w * 1000) / 10}%` : `지금 ${c0.w} × ${c0.h}`;
  let pct = null;
  const render = () => {
    pct = h('span.field-unit', null, info());
    const how = S.how ? S.how.join(':') : '', pre = (key, label, title, run) => h('button.btn.small', { 'data-how': key, style: on(how === key), title, onclick: run }, label);
    body.replaceChildren(...[
      h('div.btn-row', { role: 'radiogroup', 'aria-label': '바꿀 것' }, [['img', '그림 크기 (레이어도 같이)', '그림과 위에 올린 것을 같이 키우거나 줄여요. 비율은 그대로예요.'], ['cv', '캔버스 크기 (여백·잘라내기)', '그림은 그대로 두고 둘레에 여백을 붙이거나 잘라내요.']].map(([v, t, tip]) => h('button.btn.small', { role: 'radio', 'aria-checked': String(S.mode === v), style: on(S.mode === v), title: tip, onclick: () => { S.mode = v; S.how = null; S.w = c0.w; S.h = c0.h; render(); } }, t))),
      h('div.field-row', null, h('label.field', null, h('span.field-name', null, '가로'), numIn('w'), h('span.field-unit', null, 'px')), h('label.field', null, h('span.field-name', null, '세로'), numIn('h'), h('span.field-unit', null, 'px'))),
      h('p.dlg-text', { style: 'margin:0' }, pct),
      ...(S.mode === 'img' ? [
        h('div.btn-row', null, ...IMG_K.map(([k, t]) => pre('k:' + k, t, `가로·세로를 ${t === '절반' ? '절반으로' : t + '로'}`, () => pick(['k', k], Math.round(c0.w * k), Math.round(c0.h * k)))),
          ...IMG_PX.map(([kind, v, t]) => pre(kind + ':' + v, t, kind === 'long' ? `긴 쪽이 ${v}px가 되게` : `가로가 ${v}px가 되게`, () => { const k = kind === 'long' ? v / Math.max(c0.w, c0.h) : v / c0.w; pick([kind, v], Math.round(c0.w * k), Math.round(c0.h * k)); }))),
        h('p.dlg-text', null, '레이어도 같은 배율로 키우거나 줄여요. AI 없이 키우면 흐려질 수 있어요. 또렷하게 키우려면 AI 칸의 화질 키우기를 써요.')] : [
        h('div.field', null, h('span.field-name', { style: 'min-width:58px' }, '기준 자리'), h('div', { role: 'radiogroup', 'aria-label': '기준 자리', style: 'display:grid;grid-template-columns:repeat(3,20px);gap:3px' }, [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => h('button', { role: 'radio', 'aria-checked': String(S.anchor === i), 'aria-label': ['왼쪽 위', '위', '오른쪽 위', '왼쪽', '가운데', '오른쪽', '왼쪽 아래', '아래', '오른쪽 아래'][i], title: '그림을 이 자리에 두고 나머지 쪽으로 넓히거나 잘라요', style: `width:20px;height:20px;border:1px solid var(--edge);border-radius:3px;cursor:pointer;background:${S.anchor === i ? 'var(--potato)' : 'var(--raise)'}`, onclick: () => { S.anchor = i; render(); } })))),
        h('label.field', null, h('span.field-name', { style: 'min-width:58px' }, '늘어난 곳'), h('select.text', { 'aria-label': '늘어난 곳', style: 'width:auto', onchange: e => { S.fill = e.target.value; render(); } }, h('option', { value: 'none', selected: S.fill === 'none' }, '투명하게'), h('option', { value: 'color', selected: S.fill === 'color' }, '바탕색으로 채우기')),
          S.fill === 'color' && h('input', { type: 'color', value: S.color, 'aria-label': '바탕색', onchange: e => { S.color = e.target.value; } })),
        h('div.btn-row', null, h('span', { style: 'align-self:center;color:var(--dim)' }, '비율 맞추기'), ...PAD_R.map(v => pre('ratio:' + v, v, `그림이 다 보이게 ${v} 비율로 여백을 붙여요`, () => { const [w, hh] = padTo(c0, v); S.anchor = 4; pick(['ratio', v], w, hh); }))),
        h('p.dlg-text', null, '그림 크기는 그대로예요. 넓히면 여백이 생기고, 좁히면 바깥이 잘려요 (레이어는 지워지지 않아요). 비율 맞추기는 인스타·X에 올릴 때처럼 그림이 다 보이게 여백을 붙여요.')]),
      so.filter(Boolean).length > 1 ? pickField(S, '범위', 'scope', so, false, render) : null,
      S.scope !== 'cur' ? h('p.dlg-text', null, S.mode === 'img' ? '배율 단추는 그림판마다 따로 계산해요 (긴 쪽 1080이면 모두 긴 쪽이 1080). 숫자를 적었으면 같은 배율로 바꿔요.' : '비율 맞추기는 그림판마다 따로 계산해요. 숫자를 적었으면 그림판마다 같은 만큼 넓히거나 좁혀요.') : null].filter(Boolean));
  };
  const go = () => {
    const W = Math.round(S.w), H = Math.round(S.h);
    if (!(W >= 1 && H >= 1 && W <= 16000 && H <= 16000)) { toast('크기는 1~16000 px 사이로 적어 주세요.', 'err'); return false; }
    const list = scopeList(S.scope), texts = [], ax = (S.anchor % 3) / 2, ay = Math.floor(S.anchor / 3) / 2; let n = 0, big = 0;
    for (const c of list) {
      if (S.mode === 'img') {
        const [kind, v] = S.how || ['abs'], k = kind === 'k' ? v : kind === 'long' ? v / Math.max(c.w, c.h) : kind === 'wid' ? v / c.w : W / c0.w;
        if (Math.abs(k - 1) < 1e-4) continue; if (c.w * k > 16000 || c.h * k > 16000) { big++; continue; }
        scaleCanvas(c, k); n++; texts.push(...c.layers.filter(l => (k > 1.01 && isText(l)) || isEl(l)));   // 키운 글자는 그 크기로 다시 구워 또렷하게 (말풍선·도형은 글자 크기·선 굵기도 같이)
      } else {
        const [nw, nh] = S.how && S.how[0] === 'ratio' ? padTo(c, S.how[1]) : c === c0 ? [W, H] : [Math.max(1, c.w + W - c0.w), Math.max(1, c.h + H - c0.h)];
        if (nw === c.w && nh === c.h) continue; if (nw > 16000 || nh > 16000) { big++; continue; }
        padCanvas(c, nw, nh, ax, ay, S.fill === 'color' ? S.color : null); n++;
      }
    }
    if (S.mode === 'cv') { settings.set('padFill', S.fill); settings.set('padColor', S.color); }
    if (big) toast(`그림판 ${big}개는 16000 px보다 커져서 그대로 두었어요.`);
    if (!n) { if (!big) toast('바뀐 것이 없어요.'); return; }
    const label = S.mode === 'img' ? (n > 1 ? `그림판 ${n}개 그림 크기 바꾸기` : '그림 크기 바꾸기') : (n > 1 ? `그림판 ${n}개 크기 바꾸기` : '그림판 크기 바꾸기');
    const done = () => { commit(label); fit(); const c = canvasOf(); toast(n > 1 ? `그림판 ${n}개의 크기를 바꿨어요. 그림판마다 Ctrl+Z로 따로 되돌릴 수 있어요.` : `${c.w} × ${c.h} 크기로 바꿨어요. 되돌리기(Ctrl+Z)로 돌릴 수 있어요.`); };
    if (texts.length) pendRec(Promise.all(texts.map(t => refold(t, label))).then(done)); else done();
  };
  render();
  dialog({ title: '그림판 크기', body, buttons: [{ label: '취소' }, { label: '바꾸기', primary: true, run: go }] });
}
function cropQuit() { crop = null; lvOn = false; lvLine = null; view.tool = cropPrev && cropPrev !== 'crop' ? cropPrev : 'move'; emit(); }

// ---- 수평 맞추기 (8.x처럼): 수평이어야 할 선(바닥·수평선·책상 모서리)을 따라 그으면 그만큼 그림을 돌려요 ----
// 그림과 그 위의 붓 자국·흰칠은 같이 돌고, 글자·말풍선은 수평 그대로 둬요. 돌려서 생기는 빈 모서리는 고른 대로:
// grow = 그림을 조금 키워 채우기(그림판 크기 그대로), crop = 그림판을 그만큼 잘라 내기(화질 그대로), none = 빈 곳 그대로(투명)
// 바로 앞의 수평 맞추기에 이어서 다시 하면(그 뒤로 바뀐 것이 없을 때) 처음 모양에서 합친 각도로 다시 돌려요 (키우거나 자른 것이 겹겹이 쌓이지 않게).
// c.lv = { deg, before(돌리기 전 모양), sum(돌린 뒤 모양의 지문) }: 그림판에 적어 둬서 되돌리기·다시 하기·다시 열기 뒤에도 이어서 다듬어요. 그 뒤에 무엇을 바꿨으면 지문이 달라 새로 시작해요
let lvOn = false, lvLine = null, lvBack = false, lvDone = null;   // lvOn = 선 긋기 차례, lvLine = 긋는 중인 선 { a, b }, lvBack = 끝내면 앞 도구로, lvDone = 막대를 끄기 전 각도 { id, deg }
const LV_FILL = [['grow', '그림을 키워 채우기'], ['crop', '그림판을 잘라 내기'], ['none', '빈 곳 그대로 (투명)']];
const lvOpt = () => ({ fill: 'grow', ...(settings.get('level') || {}) });
const lvSig = c => JSON.stringify([c.w, c.h, c.layers, c.lines || null]);
const lvSum = t => { let x = 2166136261; for (let i = 0; i < t.length; i++) x = Math.imul(x ^ t.charCodeAt(i), 16777619); return (x >>> 0).toString(36) + t.length; };
const lvBase = c => (c && c.lv && c.lv.sum === lvSum(lvSig(c)) ? c.lv : null);   // 지금 그림판이 수평 맞추기로 돌려 둔 그대로인지
const lvNow = c => { const b = lvBase(c); return b ? b.deg : 0; };   // 지금 그림판을 수평 맞추기로 돌려 둔 각도
const turnOf = (v, a) => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) });
const nearLevel = t => [0, 90, -90, 180, -180].reduce((p, v) => (Math.abs(t - v) < Math.abs(t - p) ? v : p), 0);   // 그은 선에 가장 가까운 수평·수직
// 바탕 그림 B를 그림판 가운데를 축으로 a만큼 돌렸을 때 그림판 네 모서리를 다 덮으려면 몇 배로 키워야 하는지 (못 덮으면 Infinity)
function coverK(c, B, a) {
  const s = layerSize(B), r0 = (B.rot || 0) * Math.PI / 180, D = turnOf({ x: B.x + s.w / 2 - c.w / 2, y: B.y + s.h / 2 - c.h / 2 }, -r0); let k = 0;
  for (const [x, y] of [[0, 0], [c.w, 0], [0, c.h], [c.w, c.h]]) {
    const A = turnOf({ x: x - c.w / 2, y: y - c.h / 2 }, -(r0 + a));
    for (const [v, d, hw] of [[A.x, D.x, s.w / 2], [A.y, D.y, s.h / 2]]) { const lim = v >= 0 ? hw + d : hw - d; if (Math.abs(v) < 1e-9) continue; if (lim <= 1e-9) return Infinity; k = Math.max(k, Math.abs(v) / lim); }
  }
  return k;
}
// 그림판을 deg만큼 돌려 수평을 맞춰요 (deg = 처음 모양에서 합친 각도, 0이면 처음 모양으로). live = 기울기 막대를 끄는 동안 (기록하지 않고 화면만)
function levelTo(deg, { how = lvOpt().fill, live = false } = {}) {
  const c = canvasOf(); if (!c) return;
  deg = clamp(Math.round((+deg || 0) * 10) / 10, -45, 45);
  const base = lvBase(c), w1 = c.w, h1 = c.h, done = lvDone && lvDone.id === c.id ? lvDone.deg : base ? base.deg : 0;   // done = 기록된 각도 (알림에 몇 도 돌렸는지)
  if (live && !(lvDone && lvDone.id === c.id)) lvDone = { id: c.id, deg: done }; else if (!live) lvDone = null;
  if (base) { const o = JSON.parse(base.before); c.w = o[0]; c.h = o[1]; c.layers = o[2]; if (o[3]) c.lines = o[3]; else delete c.lines; }
  const before = base ? base.before : lvSig(c), a = deg * Math.PI / 180, cx = c.w / 2, cy = c.h / 2;
  const turn = c.layers.filter(l => !isText(l) && !isEl(l)), B = c.layers.find(l => l.mediaId === c.src && turn.includes(l)) || turn.filter(l => !l.paint && !l.cover && l.visible).sort((p, q) => layerSize(q).w * layerSize(q).h - layerSize(p).w * layerSize(p).h)[0];
  // 키울 배율: 처음부터 그림판을 다 덮지 않던 그림(여백을 붙인 그림)은 덮던 만큼만 지켜요
  const g = !deg || how === 'none' || !B ? 1 : (k1 => isFinite(k1) ? Math.max(1, k1 / Math.max(1, coverK(c, B, 0))) : 1)(coverK(c, B, a)), k = how === 'grow' ? g : 1;
  if (deg) for (const l of turn) {
    const s = layerSize(l), p = turnOf({ x: l.x + s.w / 2 - cx, y: l.y + s.h / 2 - cy }, a);
    l.scale *= k; l.rot = Math.round((((l.rot || 0) + deg) % 360 + 360) % 360 * 10) / 10;
    const s2 = layerSize(l); l.x = r2(cx + p.x * k - s2.w / 2); l.y = r2(cy + p.y * k - s2.h / 2);
  }
  if (how === 'crop' && g > 1.0001) cropRect(c, { x: cx - c.w / g / 2, y: cy - c.h / g / 2, w: c.w / g, h: c.h / g }, false);   // 막대를 끄는 동안 여러 번 불려서, 저장한 고른 곳은 옮기지 않아요 (돌린 것까지는 못 따라가니 불러올 때 어긋난다고 알려요)
  if (deg || live) c.lv = { deg, before, sum: lvSum(lvSig(c)) }; else delete c.lv; lvLine = null; crop = null;
  if (live) { view.ox += (w1 - c.w) / 2 * view.zoom; view.oy += (h1 - c.h) / 2 * view.zoom; view.fitSize = c.w + 'x' + c.h; draw(); tick(); return; }   // 끄는 동안은 가운데를 그 자리에 두고 화면만 (놓으면 기록해요)
  const was = history.items[history.at] && history.items[history.at].snap.canvases.find(x => x.id === c.id);
  if (was && lvSig(was) + JSON.stringify(was.lv || null) === lvSig(c) + JSON.stringify(c.lv || null)) { fit(); return; }   // 기록된 모양 그대로면 (막대를 끌었다가 제자리에 놓았을 때) 기록하지 않아요
  selNone(); commit(deg ? '수평 맞추기' : '수평 되돌리기'); fit();
  if (!deg) { toast('수평 맞추기 전으로 돌렸어요.'); return; }
  const d = Math.round((deg - done) * 10) / 10;
  if (d) toast(`${Math.abs(d)}° ${d > 0 ? '오른쪽' : '왼쪽'}으로 돌려 맞췄어요${how === 'grow' && g > 1.0001 ? ' (빈 모서리가 안 보이게 조금 키웠어요)' : how === 'crop' && g > 1.0001 ? ` (빈 모서리만큼 잘라 ${c.w} × ${c.h})` : ''}. 위쪽 기울기 칸으로 더 다듬고, 되돌리기(Ctrl+Z)로 돌려요.`);
}
// 그은 선의 기울기로: 가장 가까운 수평이나 수직에 맞춰요 (선이 너무 짧으면 그만둬요)
function levelLine(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y; if (Math.hypot(dx, dy) * view.zoom < 12) { draw(); toast('수평이어야 할 선을 따라 조금 더 길게 그어 주세요.'); return; }
  const t = Math.atan2(dy, dx) * 180 / Math.PI, fix = nearLevel(t) - t;
  if (Math.abs(fix) < 0.05) { draw(); toast('이미 수평이에요.'); return; }
  levelTo(lvNow(canvasOf()) + fix);
}
// 수평 맞추기 시작: 자르기 도구에서 선을 긋는 차례로 (다른 도구에서 불렀으면 끝낼 때 그 도구로 돌아가요)
function levelStart() {
  const c = canvasOf(); if (!c) return;
  lvBack = view.tool !== 'crop'; if (lvBack) { cropPrev = view.tool; view.tool = 'crop'; }
  lvOn = true; lvLine = null; view.pick = null; view.optRev++; emit(); toast('수평이어야 할 선(바닥·수평선·책상 모서리)을 따라 그어 주세요. 세로로 그으면 수직에 맞춰요.');
}
function levelEnd() { lvOn = false; lvLine = null; if (lvBack) cropQuit(); else { view.optRev++; emit(); } }
// 긋는 동안 그림은 다시 그리지 않아요: 처음에 그린 화면을 들고 있다가 그 위에 선만 얹어요 (레이어가 많은 큰 그림판에서도 부드럽게)
function levelDown(e, p, at) {
  lvLine = null; draw(); const shot = mkCv(cv.width, cv.height); shot.getContext('2d').drawImage(cv, 0, 0); lvLine = { a: p, b: p }; let raf = 0;
  const quick = () => { raf = 0; const c = canvasOf(); if (!lvLine || !c) return; const dpr = devicePixelRatio || 1; ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(shot, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); lvLineDraw(lvLine); ctx.restore(); };
  quick(); drag(e, ev => { if (lvLine) { lvLine.b = at(ev); if (!raf) raf = requestAnimationFrame(quick); } }, () => { cancelAnimationFrame(raf); const L = lvLine; if (!L) return; lvLine = null; levelLine(L.a, L.b); });
}
// 선을 긋는 동안: 그림판에 옅은 격자와 그은 선, 몇 도 돌릴지를 보여요
function drawLevel(c) {
  const z = view.zoom, X = v => view.ox + v * z, Y = v => view.oy + v * z;
  ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let i = 1; i < 6; i++) { ctx.moveTo(X(c.w * i / 6), Y(0)); ctx.lineTo(X(c.w * i / 6), Y(c.h)); ctx.moveTo(X(0), Y(c.h * i / 6)); ctx.lineTo(X(c.w), Y(c.h * i / 6)); }
  ctx.stroke(); if (lvLine) lvLineDraw(lvLine);
  ctx.restore();
}
function lvLineDraw(L) {
  const z = view.zoom, X = v => view.ox + v * z, Y = v => view.oy + v * z;
  ctx.save(); ctx.beginPath(); ctx.moveTo(X(L.a.x), Y(L.a.y)); ctx.lineTo(X(L.b.x), Y(L.b.y)); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.stroke(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#ffd400'; ctx.stroke();
  const t = Math.atan2(L.b.y - L.a.y, L.b.x - L.a.x) * 180 / Math.PI, txt = `${Math.abs(Math.round((nearLevel(t) - t) * 10) / 10)}° 돌려요`;
  ctx.font = '600 12px sans-serif'; const tw = ctx.measureText(txt).width; ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(X(L.b.x) + 10, Y(L.b.y) - 22, tw + 14, 20); ctx.fillStyle = '#ffd400'; ctx.textBaseline = 'middle'; ctx.fillText(txt, X(L.b.x) + 17, Y(L.b.y) - 12); ctx.restore();
}
// 수평 맞추기의 위쪽 줄: 빈 모서리를 어떻게 할지, 기울기(막대·숫자), 처음대로, 다 했어요 (좁은 화면에서도 단추가 보이게 안내 글은 끝에)
function levelBar(c) {
  const o = lvOpt(), d = lvNow(c), val = h('input.num', { type: 'number', min: -45, max: 45, step: 0.1, value: d, style: 'width:58px', 'aria-label': '기울기 (도)', onchange: e => { levelTo(+e.target.value); }, onkeydown: e => { if (e.key === 'Enter') { e.target.blur(); cv.focus(); } } });
  return [
    h('label.opt', { title: '돌려서 생기는 빈 모서리를 어떻게 할지' }, h('span', null, '빈 모서리'), h('select.text', { 'aria-label': '빈 모서리', style: 'width:auto', onchange: e => { settings.set('level', { ...o, fill: e.target.value }); if (lvNow(c)) levelTo(lvNow(c), { how: e.target.value }); else { view.optRev++; emit(); } } }, LV_FILL.map(([v, t]) => h('option', { value: v, selected: o.fill === v }, t)))),
    h('label.opt', { title: '오른쪽(+)·왼쪽(-)으로 몇 도 돌릴지. 끄는 동안 바로 보여요' }, h('span', null, '기울기'), h('input.range', { type: 'range', min: -15, max: 15, step: 0.1, value: clamp(d, -15, 15), 'aria-label': '기울기', style: 'width:110px', oninput: e => { val.value = e.target.value; levelTo(+e.target.value, { live: true }); }, onchange: e => levelTo(+e.target.value) }), val, h('span', null, '°')),
    d ? h('button.btn.small', { title: '수평 맞추기 전으로 돌려요', onclick: () => levelTo(0) }, '처음대로') : null,
    h('button.btn.small.primary', { title: '수평 맞추기를 끝내요 (Enter·Esc)', onclick: levelEnd }, '다 했어요'),
    h('span.grow'),
    h('span.opt-hint', null, '수평이어야 할 선을 따라 그어요')];
}
// 위쪽 줄: 비율, 가로·세로, 가로세로 바꾸기, 그만두기, 자르기
function cropBar(c) {
  const o = cropOpt(), C = cropOf(c), set = patch => { settings.set('crop', { ...o, ...patch }); cropFit(c); view.optRev++; emit(); if (cv) cv.focus({ preventScroll: true }); };   // 비율을 누른 뒤 Enter가 바로 자르기가 되게
  const num = (k, label) => h('input.num', { type: 'number', min: 1, max: k === 'w' ? c.w : c.h, value: Math.round(C.r[k]), style: 'width:58px', 'aria-label': '자를 ' + label, title: '남길 곳의 ' + label + ' (px)', onchange: e => cropSize(c, k, Math.round(+e.target.value)), onkeydown: e => { if (e.key === 'Enter') { e.target.blur(); cv.focus(); } } });
  const wi = num('w', '가로'), hi = num('h', '세로'); cropIns = [wi, hi];
  return [
    h('span', { role: 'radiogroup', 'aria-label': '자를 비율', style: 'display:flex;gap:2px;flex:none' }, CROP_RATIOS.map(([v, t]) => h('button.btn.small', { role: 'radio', 'aria-checked': String(o.ratio === v), style: 'margin:0;padding:0 6px' + (o.ratio === v ? ';border-color:var(--potato);color:var(--potato)' : ''), title: v === 'img' ? '그림판을 연 그림과 같은 비율' : v === '0' ? '비율 없이 마음대로' : `가로 ${v.split(':')[0]} : 세로 ${v.split(':')[1]}`, onclick: () => set({ ratio: v }) }, t))),
    o.ratio !== '0' && o.ratio !== '1:1' && h('button.btn.small', { title: '가로와 세로 비율을 서로 바꿔요 (예: 4:5 ↔ 5:4)', 'aria-label': '가로세로 바꾸기', 'aria-pressed': String(!!o.turn), style: 'padding:0 6px' + (o.turn ? ';border-color:var(--potato);color:var(--potato)' : ''), onclick: () => set({ turn: !o.turn }) }, '⇄'),
    h('button.btn.small.primary', { title: '남길 곳만 남기고 잘라요 (Enter)', onclick: () => cropApply(false) }, '자르기'),
    h('button.btn.small', { title: '자르지 않고 그만둬요 (Esc)', onclick: cropQuit }, '그만두기'),
    h('button.btn.small', { title: `기울어진 그림을 똑바로: 수평이어야 할 선을 따라 그으면 그만큼 돌려요 (${fmtKeys(keysOf('canvas.level'))})`, onclick: levelStart }, '수평 맞추기'),
    state.project.canvases.length > 1 && h('button.btn.small', { title: `열린 그림판 ${state.project.canvases.length}개를 모두 같은 자리·같은 비율로 잘라요. 그림판마다 Ctrl+Z로 따로 되돌릴 수 있어요.`, onclick: () => cropApply(true) }, '모두 자르기'),
    h('span.grow'),
    h('label.opt', { style: 'gap:4px', title: '남길 곳의 크기를 숫자로 정해요' }, h('span', null, '크기'), wi, h('span', null, '×'), hi)];   // 좁은 화면에서도 자르기 단추가 보이게 크기 칸은 끝에
}
// 고른 곳의 그림 조각 (레이어를 골랐으면 그 레이어에서만, 아니면 보이는 그대로). 복사·새 레이어로가 같이 써요
async function selPiece(c) {
  const f = feather(), b = softBounds(c, f); if (!b) return null;
  const cur = layerOf(), src = await flatten(c, cur ? cur.id : null);
  const t = document.createElement('canvas'); t.width = b.w; t.height = b.h; const g = t.getContext('2d');
  g.drawImage(src, -b.x, -b.y); g.globalCompositeOperation = 'destination-in'; g.drawImage(selSoft(f), -b.x, -b.y);
  return { t, b, name: cur ? cur.name + ' 조각' : '고른 곳' };
}
const selToLayer = rec(async () => {
  const c = canvasOf(), P = c && await selPiece(c); if (!P) return;
  await layerFromBlob(c, await toBlob(P.t), P.name, { x: P.b.x, y: P.b.y });
  commit('고른 곳을 새 레이어로');
});
// 고른 곳 지우기: 고른 레이어의 그림에서 그 자리만 투명하게. 원본 그림은 보관함에 그대로 남아요
const selErase = rec(async (label = '고른 곳 지우기') => {
  const c = canvasOf(), l = layerOf(); if (!c || !sel.any) return;
  if (!l) { toast('지울 레이어를 먼저 골라 주세요.', 'err'); return; }
  if (l.locked) { toast('잠긴 레이어예요.', 'err'); return; }
  const m = mediaOf(l), bmp = await ensureBitmap(l.mediaId), s = layerSize(l);
  const t = document.createElement('canvas'); t.width = m.w; t.height = m.h; const g = t.getContext('2d');
  g.drawImage(bmp, 0, 0); g.globalCompositeOperation = 'destination-out';
  g.translate(m.w / 2, m.h / 2); g.scale(1 / l.scale, 1 / l.scale); g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1); g.rotate(-l.rot * Math.PI / 180); g.translate(-(l.x + s.w / 2), -(l.y + s.h / 2));
  g.drawImage(selSoft(feather()), 0, 0);
  const nm = await addMedia(new File([await toBlob(t)], m.name.replace(/\.[a-z0-9]+$/i, '') + ' 고침.png', { type: 'image/png' }), m.folder || null, { hidden: true });
  const wasEl = isEl(l); l.mediaId = nm.id; await ensureBitmap(nm.id); const wasText = textToPic(l); if (wasEl) elToPic(l);
  commit(label); if (wasText) toast(TEXT_PIC); else if (wasEl) toast(EL_PIC);
});

// ---- 화면 ----
export const imageRoom = {
  id: 'image', title: '이미지', icon: 'image',
  mount(el) {
    const tools = h('div.tools', { role: 'toolbar', 'aria-label': '도구' });
    // 탭 줄: 탭이 많으면 옆으로 넘겨 보고(휠로도), 오른쪽 끝에 '‹ 3 / 12 ›'와 새 탭 단추가 늘 보여요
    const tabs = h('div.doc-tabs'), strip = h('div.doc-strip', { role: 'tablist', style: 'display:flex;flex:1 1 auto;min-width:0;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin' }), tabNav = h('div.doc-nav', { style: 'display:flex;align-items:center;gap:2px;flex:none;padding:0 4px;border-left:1px solid var(--line)' });
    tabs.append(strip, tabNav); let shownTab = null;
    strip.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { strip.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    const optbar = h('div.optbar');
    // 위쪽 줄이 화면보다 길면: 막대를 줄이고(t1) → 이름을 줄이고(t2) → 그래도 넘치면 오른쪽 끝에 넘기기 단추를 붙여요
    const more = h('button.opt-more', { 'aria-label': '가려진 칸 보기', title: '가려진 칸 보기', onclick: () => { optbar.scrollLeft = optEnd() ? 0 : optbar.scrollLeft + optbar.clientWidth - 60; } }, icon('chevron', 12));
    const optEnd = () => optbar.scrollLeft + optbar.clientWidth >= optbar.scrollWidth - 2;
    optbar.addEventListener('scroll', () => more.classList.toggle('end', optEnd()));
    const fitOpt = () => {
      more.remove(); optbar.classList.remove('t1', 't2'); if (!optbar.clientWidth) return;
      const over = () => optbar.scrollWidth > optbar.clientWidth + 1;
      for (const t of ['t1', 't2']) if (over()) optbar.classList.add(t);
      if (over()) { optbar.append(more); more.classList.toggle('end', optEnd()); }
    };
    let optW = 0; const optRo = new ResizeObserver(() => { if (optbar.clientWidth !== optW) { optW = optbar.clientWidth; fitOpt(); } }); optRo.observe(optbar);
    cv = h('canvas.viewport', { tabindex: '0', 'aria-label': '그림판' }); ctx = cv.getContext('2d'); checker = null;
    const empty = h('div.empty-room', null,
      h('h2', null, '그림을 여기에 끌어다 놓으세요'),
      h('p', null, '그림마다 그림판(탭)이 하나씩 열려요. PageUp·PageDown으로 앞뒤 그림판을 넘기며 고치고, 파일 메뉴의 내보내기로 한 번에 저장해요. 넣은 그림은 보관함에도 모여요.'),
      h('div.btn-row', null, h('button.btn.primary', { onclick: () => run('file.open') }, '그림 열기'), h('button.btn', { title: '하위 폴더까지 그대로 열어요. 내보낼 때도 그 폴더 모양으로 저장돼요.', onclick: () => run('file.openDir') }, '폴더째 열기')));
    ringCv = h('canvas', { 'aria-hidden': 'true', style: 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none' });   // 붓 크기 원
    wrap = h('div.viewport-wrap', null, cv, ringCv, empty);
    el.append(tools, h('div.doc', null, tabs, optbar, wrap));
    if (state.project.canvases.some(c => c.czr)) emit();   // 시작할 때 저장된 검토 상태를 읽은 뒤에야 검토 줄을 붙일 자리가 생겨요.

    const ro = new ResizeObserver(() => { if (view.fitted !== (canvasOf() || {}).id) fit(); else draw(); });
    ro.observe(wrap);

    cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    cv.addEventListener('pointerdown', e => {
      const c = canvasOf(); if (!c) return;
      const editing = !!editor; cv.focus(); if (view.moving) moveEnd();   // 앞의 끌기가 덜 끝났어도 새로 시작해요   // 글자를 적던 중이면 이 누르기는 적기를 끝내기만 해요 (글자 도구로 새 글자가 또 생기지 않게)
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      const at = ev => toDoc(ev.clientX - r.left, ev.clientY - r.top);
      const pan = view.space || view.tool === 'hand' || e.button === 1;
      if (pan) { const ox = view.ox, oy = view.oy; cv.classList.add('grabbing'); cv.style.cursor = ''; return drag(e, ev => { view.ox = ox + ev.clientX - e.clientX; view.oy = oy + ev.clientY - e.clientY; draw(); }, () => { cv.classList.remove('grabbing'); setCursor(); }); }
      if (e.button !== 0) return;
      if (view.tool === 'zoom') return zoomAt(e.altKey ? 1 / 1.5 : 1.5, sx, sy);
      const p = toDoc(sx, sy), tool = view.tool, op = e.altKey ? 'sub' : e.shiftKey ? 'add' : 'new';
      if (view.pick) { const k = view.pick; view.pick = null; setCursor(); return pickColor(c, p, k); }   // 스포이트 단추를 누른 뒤의 한 번
      if (editing && tool === 'text') return;
      if (tool === 'crop') return lvOn ? levelDown(e, p, at) : cropDown(e, c, p, at);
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
        if (tool === 'wand') { const k = Math.min(1, 1280 / Math.max(c.w, c.h)); return flatten(c, null, k).then(img => selWand(op, img, p.x * k, p.y * k, opt('tol', 20), opt('contig', true))); }   // 비슷한 색은 1280 크기에서 찾으니 처음부터 작게 합쳐요 (큰 그림판에서 1초씩 멈추지 않게)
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
      // Alt+누르기 = 스포이트 (붓·도형·글자, 흰칠 색). 도장은 지금처럼 Alt가 복사해 올 곳이에요
      if (e.altKey && (tool === 'brush' || tool === 'shape' || tool === 'text' || (tool === 'cover' && paintOpt().cover === 'white'))) return pickColor(c, p, tool);
      if (tool === 'text') {   // 글자 도구: 빈 곳은 새 글자, 넣은 글자·말풍선은 누르면 그 자리에서 고치고 끌면 옮겨요
        if (layerOf() && tailDown(e, layerOf(), p, at)) return;   // 말풍선 꼬리 끝
        const t = hit(c, p), bub = isEl(t) && t.el.type === 'bubble'; if (!isText(t) && !bub) return drag(e, () => {}, () => setTimeout(() => editText(null, p)));   // 누르기가 다 끝난 뒤에 글 상자를 띄워요 (그림판이 초점을 도로 가져가지 않게)
        pickLayer(t.id, 'one'); const x0 = t.x, y0 = t.y; let moved = false;
        return drag(e, ev => { if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return; if (!moved) moveStart([t.id]); moved = true; t.x = Math.round(x0 + (ev.clientX - e.clientX) / view.zoom); t.y = Math.round(y0 + (ev.clientY - e.clientY) / view.zoom); drawSoon(); }, () => { moveEnd(); if (moved) commit('레이어 옮기기'); else setTimeout(() => (bub ? editEl(t) : editText(t))); });   // 끄는 동안은 그림판만 (패널은 놓을 때)
      }
      if (tool === 'eyedrop') return pickColor(c, p, view.eyeFor || 'brush');
      if (tool === 'mask') return maskDown(e, c, p, { at, drag });   // 가림막 붓
      if (tool === 'cfill') { if (e.altKey) return pickColor(c, p, 'cover'); return coverFill(c, p, { flatten, layerFromBlob }); }   // 흰칠 채우기
      if (tool === 'fill') { if (e.altKey) return pickColor(c, p, 'brush'); return fillAt(c, p, { flatten }); }
      if (tool === 'gradient') { if (e.altKey) return pickColor(c, p, 'brush'); return gradDown(e, c, p, { view, at, draw, drag, mask: () => (sel.any ? sel.cv : null) }); }
      if (PAINT_TOOLS.some(t => t.id === tool)) return paintDown(e, c, p, tool, { view, at, draw, drawSoon, moveStart, moveEnd, drag, layerFromBlob, flatten, addShape });
      const cur = layerOf();
      if (cur && tool === 'move' && tailDown(e, cur, p, at)) return;   // 말풍선 꼬리 끝을 끌어 말하는 사람 쪽으로
      if (cur && !cur.locked && tool === 'move') { const q = toLocal(cur, p), r = 8 / view.zoom;
        if (Math.abs(q.x - q.w / 2) <= r && Math.abs(q.y + 22 / view.zoom) <= r) {   // 돌리기 손잡이. Shift를 누르면 15도씩
          const s0 = layerSize(cur), cx = cur.x + s0.w / 2, cy = cur.y + s0.h / 2; let moved = false;
          moveStart([cur.id]);
          return drag(e, ev => { const z = at(ev); let a = Math.atan2(z.y - cy, z.x - cx) * 180 / Math.PI + 90; if (ev.shiftKey) a = Math.round(a / 15) * 15; cur.rot = Math.round(((a % 360) + 360) % 360 * 10) / 10; moved = true; drawSoon(); }, () => { moveEnd(); if (moved) commit('돌리기'); else draw(); });
        } }
      const corner = cur && !cur.locked ? cornerHit(cur, p) : null;
      if (corner) {
        const s0 = layerSize(cur), sc0 = cur.scale, cx = cur.x + s0.w / 2, cy = cur.y + s0.h / 2;
        const d0 = Math.hypot(p.x - cx, p.y - cy) || 1; let moved = false; moveStart([cur.id]);
        return drag(e, ev => {
          const q = at(ev);
          cur.scale = clamp(sc0 * Math.hypot(q.x - cx, q.y - cy) / d0, 0.01, 50);
          const s = layerSize(cur); cur.x = cx - s.w / 2; cur.y = cy - s.h / 2; moved = true; drawSoon();
        }, () => { moveEnd(); if (!moved) return draw(); cur.x = Math.round(cur.x); cur.y = Math.round(cur.y); if (isText(cur)) retext(cur.id, {}, '글자 크기 바꾸기', true); else if (isEl(cur)) reEl(cur.id, {}, '크기 바꾸기', { fold: true }); else commit('크기 바꾸기'); });   // 글자·말풍선·도형은 키운 크기로 다시 구워 또렷하게
      }
      // 레이어 고르기: Shift를 누르고 누르면 함께 고르기에 넣고 빼요. 함께 고른 레이어를 끌면 다 같이 옮겨져요
      const l = e.ctrlKey || e.metaKey ? hitBelow(c, p) : hit(c, p), grp = picked();
      if (!l) { if (!e.shiftKey && state.project.sel) pickLayer(null); return; }
      const inGrp = grp.length > 1 && grp.includes(l), g0 = grpOf(c, l), gl = !e.altKey && g0, whole = gl && pickedGroup() === gl;   // 묶은 레이어는 묶음째 골라요 (Alt를 누르면 그 하나만)
      if (e.shiftKey) { if (gl) pickGroup(gl.id, 'add', l.id); else pickLayer(l.id, 'add'); if (!picked().includes(l)) return; }
      else if (e.altKey && g0 && (grp.length > 1 || state.project.sel !== l.id)) pickLayer(l.id, 'one');
      else if (!inGrp && state.project.sel !== l.id) { if (gl) pickGroup(gl.id, 'one', l.id); else pickLayer(l.id, 'one'); }
      const movers = (picked().includes(l) ? picked() : [l]).filter(x => !x.locked && x.visible), from = movers.map(x => [x.x, x.y]), x0 = l.x, y0 = l.y; let moved = false;
      drag(e, ev => {
        let dx = (ev.clientX - e.clientX) / view.zoom, dy = (ev.clientY - e.clientY) / view.zoom;
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        if (Math.abs(dx) + Math.abs(dy) > 0 && !moved) { moved = true; moveStart(movers.map(m => m.id)); }
        const q = ev.altKey || l.rot ? { x: Math.round(x0 + dx), y: Math.round(y0 + dy) } : snap(l, x0 + dx, y0 + dy);   // 누른 레이어가 달라붙은 만큼 다 같이
        movers.forEach((m, i) => { m.x = from[i][0] + q.x - x0; m.y = from[i][1] + q.y - y0; }); drawSoon();   // 끄는 동안은 그림판만 한 틀에 한 번 (패널은 놓을 때 다시 그려요)
      }, () => { moveEnd(); if (moved) commit(whole || pickedGroup() ? `묶음 '${(pickedGroup() || gl).name}' 옮기기` : movers.length > 1 ? `레이어 ${movers.length}개 옮기기` : '레이어 옮기기'); else if (inGrp && !e.shiftKey && !whole && !e.altKey) pickLayer(l.id, 'one'); });   // 다 고른 묶음은 눌러도 묶음 그대로
    });
    cv.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(), p = toDoc(e.clientX - r.left, e.clientY - r.top); view.mouse = { x: Math.round(p.x), y: Math.round(p.y) }; view.hover = { x: e.clientX - r.left, y: e.clientY - r.top }; if (view.tool === 'crop' && !e.buttons) setCursor(); drawRing(); tick(); });
    cv.addEventListener('pointerleave', () => { view.mouse = null; view.hover = null; drawRing(); tick(); });
    // 글자를 두 번 누르면 그 자리에서 고쳐요 (옮기기·글자 도구)
    cv.addEventListener('dblclick', e => { const c = canvasOf(); if (!c || (view.tool !== 'move' && view.tool !== 'text')) return; const r = cv.getBoundingClientRect(), l = hit(c, toDoc(e.clientX - r.left, e.clientY - r.top)); if (isText(l)) editText(l); else if (isEl(l)) { if (state.project.sel !== l.id) pickLayer(l.id, 'one'); editEl(l); } });
    cv.addEventListener('contextmenu', e => {
      e.preventDefault(); if (!canvasOf()) return;
      if (!sel.any && (view.tool === 'move' || view.tool === 'text')) { const r = cv.getBoundingClientRect(), l = hit(canvasOf(), toDoc(e.clientX - r.left, e.clientY - r.top)); if (l && !picked().includes(l)) pickLayer(l.id, 'one'); }   // 누른 자리의 레이어를 골라서
      const ids = view.tool === 'crop' ? (lvOn ? ['canvas.levelDone', 'canvas.level0', '-', 'view.fit'] : ['crop.apply', 'crop.all', 'canvas.level', 'crop.quit', '-', 'view.fit']) : sel.any ? ['sel.toLayer', 'layer.copy', 'layer.cut', 'sel.erase', 'sel.crop', 'sel.invert', 'sel.none', '-', 'view.fit', 'file.export'] : layerOf() ? [...layerMenuIds(), '-', 'sel.all', 'view.fit', 'file.export', 'video.sendImage'] : ['layer.paste', 'layer.showAll', '-', 'layer.colorMatch', '-', 'sel.all', 'view.fit', 'file.export', 'video.sendImage'];
      // 누른 자리에 바로 넣기 (8.x처럼): 말풍선·글자, 효과음 글자·도형
      const r = cv.getBoundingClientRect(), at = toDoc(e.clientX - r.left, e.clientY - r.top), x = e.clientX, y = e.clientY;
      const here = !sel.any && (view.tool === 'move' || view.tool === 'text') ? [{ label: '여기에 말풍선 넣기', keys: keysOf('layer.addBubble'), run: () => addBubble(at) }, { label: '여기에 글자 넣기', run: () => editText(null, at) }, { label: '여기에 효과음·도형 넣기…', run: () => insertMenu(x, y, at) }, '-'] : [];
      showMenu([...here, ...ids.map(id => id === '-' ? '-' : menuItem(id))], x, y);
    });
    // 탭 줄에 놓으면 언제나 새 그림판으로
    tabs.addEventListener('dragover', e => { e.preventDefault(); tabs.classList.add('drop'); }); tabs.addEventListener('dragleave', () => tabs.classList.remove('drop'));
    tabs.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); tabs.classList.remove('drop'); const mid = e.dataTransfer.getData('application/x-potato-media');
      if (mid) { let ids = [mid]; try { ids = JSON.parse(e.dataTransfer.getData('application/x-potato-medias')) || ids; } catch (_) { /* 한 장만 */ } return openMedias(ids); }
      if (e.dataTransfer.files.length) fromDrop(e.dataTransfer).then(items => importList(items, { asNew: true })); });
    wrap.addEventListener('dragover', e => { e.preventDefault(); wrap.classList.add('drop'); });
    wrap.addEventListener('dragleave', () => wrap.classList.remove('drop'));
    wrap.addEventListener('drop', e => {
      e.preventDefault(); wrap.classList.remove('drop');
      const sfx = e.dataTransfer.getData('application/x-potato-sfx');
      if (sfx && canvasOf()) { const r = cv.getBoundingClientRect(), [pk, i] = sfx.split('|'); import('../ui/sfxpanel.js').then(m => m.placeSfx(pk, +i, toDoc(e.clientX - r.left, e.clientY - r.top))); return; }   // 효과음 탭에서 끌어온 것은 놓은 자리에
      const mid = e.dataTransfer.getData('application/x-potato-media');
      // 설정의 '끌어다 놓으면'에 따라 지금 그림판의 레이어로, 또는 새 그림판(탭)으로. Shift를 누르고 놓으면 그 반대로. 그림판이 없으면 그림마다 탭으로
      // 레이어로 넣는 설정에서 여러 장을 놓으면 8.x처럼 어떻게 넣을지 물어요 (같은 크기 그림이 겹쳐 맨 위 한 장만 보이는 일이 없게)
      const asNew = !!settings.get('dropNew') !== e.shiftKey || !canvasOf(), ask = !asNew && !e.shiftKey, x = e.clientX, y = e.clientY;
      if (mid) { let ids = [mid]; try { ids = JSON.parse(e.dataTransfer.getData('application/x-potato-medias')) || ids; } catch (_) { /* 한 장만 */ } return asNew ? openMedias(ids) : ask && ids.length > 1 ? askDrop(ids.length, x, y, () => placeMedias(ids), () => openMedias(ids)) : placeMedias(ids); }
      if (e.dataTransfer.files.length) fromDrop(e.dataTransfer).then(items => {
        if (asNew || items.some(i => i.dir)) return importList(items, { asNew: true });   // 폴더를 놓으면 그림마다 탭으로
        if (ask && items.length > 1) return askDrop(items.length, x, y, () => importList(items, { toCanvas: true }), () => importList(items, { asNew: true }));
        importList(items, { toCanvas: true });
      });
    });

    const range = (label, key, min, max, def, unit) => { const out = h('span.opt-val', null, opt(key, def) + unit); return h('label.opt', null, h('span', null, label), h('input.range', { type: 'range', min, max, value: opt(key, def), 'aria-label': label, oninput: e => { out.textContent = e.target.value + unit; }, onchange: e => setOpt(key, +e.target.value) }), out); };
    let optKey = null;
    const update = () => {
      const p = state.project, c = canvasOf(), t = toolOf(); mc = null;   // 무엇이 바뀌었을지 모르니 끄는 동안 그려 둔 레이어는 버려요
      const pc = paintOpt().color || '#000000';
      // 도구 줄·탭 줄은 내용이 바뀔 때만 새로 만들어요 (그림판이 수백 개여도 붓질·값 바꾸기마다 탭 수백 개를 다시 만들지 않게. 단추 위의 움직임도 끊기지 않아요)
      const kk = JSON.stringify(settings.get('keys') || 0), toolKey = [shownTool(), pc, kk].join('|');
      if (toolKey !== tools.k0) { tools.k0 = toolKey; tools.replaceChildren(...TOOLS.flatMap((t, i) => [i && GROUP[t.id] !== GROUP[TOOLS[i - 1].id] ? h('span.tool-sep') : null, h('button.tool' + (shownTool() === t.id ? '.on' : ''), { 'data-tip': t.title, 'data-tipkey': fmtKeys(keysOf('tool.' + t.id)), 'aria-label': `${t.title} (${fmtKeys(keysOf('tool.' + t.id)) || '단축키 없음'})`, 'aria-pressed': String(shownTool() === t.id), 'data-tool': t.id, onclick: () => run('tool.' + t.id) }, toolIcon(t, 18))]).filter(Boolean),
        h('span.grow'), h('label.tool-color', { 'data-tip': '지금 색 (붓·도형)', style: `background:${pc}` }, h('input', { type: 'color', value: pc, 'aria-label': '지금 색', onchange: e => { setPaint('color', e.target.value); view.optRev++; emit(); } }))); }
      const at = p.canvases.findIndex(d => d.id === p.activeCanvas), nTab = p.canvases.length;
      const tabKey = p.id + '|' + p.activeCanvas + '|' + kk + '|' + p.canvases.map(d => d.id + '\u0001' + d.name + '\u0001' + (d.czr ? JSON.stringify(d.czr) : '') + (d.from ? 'f' : '') + (isChanged(d) ? '*' : '')).join('\u0002');
      if (tabKey !== strip.k0) { strip.k0 = tabKey; strip.replaceChildren(...p.canvases.map(d => h('div.doc-tab' + (d.id === p.activeCanvas ? '.on' : ''), { role: 'tab', 'aria-selected': String(d.id === p.activeCanvas), style: 'flex:none', oncontextmenu: e => { e.preventDefault(); showCanvas(d.id); showMenu([...(d.from ? ['ai.toCut', '-'] : []), 'canvas.rename', 'canvas.dup', '-', 'file.saveCur', 'file.saveChanged', 'file.saveCfg', '-', 'file.export', 'file.exportDlg', '-', 'canvas.close', 'canvas.closeOthers'].map(id => id === '-' ? '-' : menuItem(id)), e.clientX, e.clientY); } },
        h('button.doc-tab-name', { title: `${d.name} (두 번 눌러 이름 바꾸기, 오른쪽 단추로 저장·복제·내보내기)`, onclick: () => { const twice = tabClick.id === d.id && Date.now() - tabClick.t < 450; tabClick = { id: d.id, t: Date.now() }; if (twice) run('canvas.rename'); else showCanvas(d.id); } }, d.czr ? h('span.tab-cz', { style: 'margin-right:4px;font-weight:700;color:' + (d.czr.ok ? 'var(--potato)' : '#e8862a'), title: d.czr.ok ? '자동 흰칠 확인 끝' : d.czr.missed ? `자동 흰칠 미처리 ${d.czr.missed}곳 · 직접 확인해 주세요` : d.czr.hit ? '자동 흰칠 확인 전' : d.czr.none ? '자동 흰칠: 아직 찾지 않았어요. 꼭 직접 봐 주세요' : '자동 흰칠: 가릴 곳을 못 찾았어요. 꼭 직접 봐 주세요' }, d.czr.ok ? '✓' : d.czr.hit && !d.czr.missed ? '•' : '!') : null, d.name),   // 자동 흰칠 검토 표시
        isChanged(d) ? h('span.doc-tab-dirty', { title: `고친 뒤 아직 저장하지 않았어요 (${fmtKeys(keysOf('file.saveChanged')) || '고친 그림판 모두 저장'}로 저장)`, 'aria-label': '저장 안 함' }, '●') : null,   // 고친 그림판
        h('button.icon-btn.small', { title: '그림판 닫기', 'aria-label': `${d.name} 닫기`, onclick: () => closeCanvas(d) }, icon('close', 12))))); }
      tabNav.replaceChildren(...[unsavedChip(), nTab > 1 && h('button.doc-step', { style: STEP + (at <= 0 ? ';opacity:.35;cursor:default' : ''), title: `앞 그림판 (${fmtKeys(keysOf('canvas.prev'))})`, 'aria-label': '앞 그림판', disabled: at <= 0, onclick: () => run('canvas.prev') }, h('span', { style: 'display:inline-grid;transform:scaleX(-1)' }, icon('chevron', 12))),
        nTab > 1 && h('button.doc-count', { style: STEP + ';width:auto;min-width:44px;padding:0 4px;font-size:calc(12px*var(--fs,1));font-variant-numeric:tabular-nums', title: '그림판 목록 (눌러서 바로 가기)', 'aria-label': `그림판 ${nTab}개 가운데 ${at + 1}번째. 눌러서 목록 보기`,
          onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu([{ head: `그림판 ${nTab}개` }, ...p.canvases.map((d, i) => ({ label: `${i + 1}. ${d.name}`, checked: d.id === p.activeCanvas, run: () => showCanvas(d.id) }))], r.left, r.bottom + 2); } }, `${at + 1} / ${nTab}`),
        nTab > 1 && h('button.doc-step', { style: STEP + (at >= nTab - 1 ? ';opacity:.35;cursor:default' : ''), title: `다음 그림판 (${fmtKeys(keysOf('canvas.next'))})`, 'aria-label': '다음 그림판', disabled: at >= nTab - 1, onclick: () => run('canvas.next') }, icon('chevron', 12)),
        h('button.doc-tab-add', { title: '그림을 새 그림판(탭)으로 열어요. 여러 장을 고르면 그림마다 탭이 열려요. 그림을 탭 줄에 끌어다 놓아도 새 탭으로 열려요.', 'aria-label': '새 탭으로 그림 열기', onclick: () => run('file.open') }, icon('plus', 12))].filter(Boolean));
      tabs.hidden = !nTab;
      if (shownTab !== p.activeCanvas) { shownTab = p.activeCanvas; const on = strip.querySelector('.doc-tab.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      // 도구 옵션 줄: 고르는 도구일 때만. 값을 끄는 중에 다시 그려지지 않게 내용이 바뀔 때만 새로 만들어요
      // 가리기 붓은 방식·모양에 따라 칸이 달라서(모자이크 세기, 흰칠 색 등) 그것도 열쇠에 넣어요
      // 글자 도구는 고른 글자 레이어의 모양도 열쇠에 넣어요 (다른 글자를 고르거나 모양을 바꾸면 칸 값이 따라오게). optRev = [ ]·스포이트로 값이 바뀌었을 때
      const tl = t.id === 'text' && isText(layerOf()) ? layerOf() : null;
      if (t.id !== 'crop') { crop = null; cropIns = null; lvOn = false; lvLine = null; }   // 자르기를 그만두면 남길 곳도 잊어요 (다시 C를 누르면 그림판 전체에서)
      const key = !c ? '' : t.id + '|' + sel.any + '|' + view.optRev + (t.id === 'crop' ? '|' + c.id + ':' + c.w + 'x' + c.h + ':' + p.canvases.length + (lvOn ? '|lv' + lvNow(c) + lvOpt().fill : '') : '') + (t.id === 'cover' ? '|' + paintOpt().cover + '/' + paintOpt().cshape : '') + (t.id === 'cfill' ? '|' + fillCover(paintOpt()) + '/' + paintOpt().cfmode : '') + (t.id === 'shape' ? '|' + paintOpt().shape : '') + (t.id === 'text' ? '|' + (tl ? tl.id + JSON.stringify(tl.text) : JSON.stringify(textLook(c))) : '');   // 그림판이 있으면 늘 보여요 (도구를 바꿀 때 그림이 위아래로 밀리지 않게)
      if (key !== optKey) {
        optKey = key;
        optbar.replaceChildren(...(!key ? [] : [
          h('span.opt-name', null, t.id === 'crop' && lvOn ? '수평 맞추기' : (TOOLS.find(x => x.id === shownTool()) || t).title),
          t.id === 'eyedrop' && h('span.opt-hint', null, `누른 자리 색을 ${{ brush: '붓', shape: '도형', text: '글자', cover: '흰칠' }[view.eyeFor || 'brush']} 색으로 써요.`),
          t.id === 'wand' && range('허용 범위', 'tol', 1, 100, 20, ''),
          t.id === 'wand' && h('label.check', null, h('input', { type: 'checkbox', checked: opt('contig', true), onchange: e => setOpt('contig', e.target.checked) }), '이어진 곳만'),
          ...(t.id === 'fill' ? (() => { const o = paintOpt(), rg = (label, k, min, max, unit) => { const out = h('span.opt-val', null, o[k] + unit); return h('label.opt', null, h('span', null, label), h('input.range', { type: 'range', min, max, value: o[k], 'aria-label': label, oninput: e => { setPaint(k, +e.target.value); out.textContent = e.target.value + unit; } }), out); };
            return [h('label.opt', null, h('span', null, '색'), h('input', { type: 'color', value: o.color, 'aria-label': '채울 색', onchange: e => { setPaint('color', e.target.value); emit(); } })), rg('허용 범위', 'ftol', 0, 100, ''), rg('진하기', 'alpha', 5, 100, '%'),
              h('label.check', null, h('input', { type: 'checkbox', checked: o.fcontig !== false, onchange: e => setPaint('fcontig', e.target.checked) }), '이어진 곳만'),
              h('button.btn.small', { title: `고른 곳이 있으면 그곳만, 없으면 그림판 전체를 지금 색으로 채워요 (${fmtKeys(keysOf('layer.fillColor'))})`, onclick: () => run('layer.fillColor') }, '전체 채우기')]; })() : []),
          ...(t.id === 'fill' ? fillBar() : []),
          ...(t.id === 'gradient' ? (() => { const o = paintOpt(), col = (label, k) => h('label.opt', null, h('span', null, label), h('input', { type: 'color', value: o[k], 'aria-label': label, onchange: e => { setPaint(k, e.target.value); emit(); } })), out = h('span.opt-val', null, o.alpha + '%');
            return [col('시작 색', 'color'), o.gclear ? null : col('끝 색', 'gcolor2'),
              h('label.check', { title: '끝으로 갈수록 색이 사라져요' }, h('input', { type: 'checkbox', checked: !!o.gclear, onchange: e => { setPaint('gclear', e.target.checked); view.optRev++; emit(); } }), '끝을 투명하게'),
              h('label.opt', null, h('span', null, '모양'), h('select.text', { 'aria-label': '그라디언트 모양', onchange: e => setPaint('gshape', e.target.value) }, [['line', '곧게'], ['radial', '둥글게']].map(([v, s]) => h('option', { value: v, selected: o.gshape === v }, s)))),
              h('label.opt', null, h('span', null, '진하기'), h('input.range', { type: 'range', min: 5, max: 100, value: o.alpha, 'aria-label': '진하기', oninput: e => { setPaint('alpha', +e.target.value); out.textContent = e.target.value + '%'; } }), out)]; })() : []),
          t.id === 'magic' && range('붓 굵기', 'size', 6, 120, 28, 'px'),
          t.id === 'magic' && range('번짐', 'spread', 0, 100, 35, ''),
          ...(t.id === 'crop' ? (lvOn ? levelBar(c) : cropBar(c)) : []),
          (t.sel || sel.any) && t.id !== 'crop' && Object.assign(range('경계 흐림', 'feather', 0, 40, 0, 'px'), { title: '고른 곳으로 새 레이어·지우기·복사·모자이크·흐리게·가림막을 할 때 가장자리를 이만큼 부드럽게 해요' }),
          ...(t.id === 'cover' ? (() => { const o = paintOpt(), pick = (label, k, list) => h('select.text', { 'aria-label': label, style: 'width:auto;flex:none', onchange: e => { setPaint(k, e.target.value); emit(); } }, list.map(([v, tt]) => h('option', { value: v, selected: o[k] === v }, tt))), rg = (label, k, min, max, unit) => { const out = h('span.opt-val', null, o[k] + unit); return h('label.opt', null, h('span', null, label), h('input.range', { type: 'range', min, max, value: o[k], 'aria-label': label, oninput: e => { setPaint(k, +e.target.value); out.textContent = e.target.value + unit; } }), out); };
            const brushOnly = o.cover === 'smudge' || o.cover === 'clone', shaped = !brushOnly && (o.cshape === 'ellipse' || o.cshape === 'rect');
            const fixing = isFixMode(o.cover), modes = COVERS.filter(([v]) => isFixMode(v) === fixing);
            return [h('select.text', { 'aria-label': fixing ? '고치는 방식' : '가리는 방식', style: 'width:auto;flex:none', onchange: e => { setPaint('cover', e.target.value); setPaint(fixing ? 'fixMode' : 'hideMode', e.target.value); emit(); } }, modes.map(([v, tt]) => h('option', { value: v, selected: o.cover === v }, tt))), !brushOnly && pick('가리는 모양', 'cshape', COVER_SHAPES), o.cover === 'white' && h('label.opt', null, h('span', null, '색'), h('input', { type: 'color', value: o.ccolor, 'aria-label': '흰칠 색', onchange: e => setPaint('ccolor', e.target.value) })), o.cover === 'white' && eyeBtn('cover'), (brushOnly || o.cshape === 'brush') && rg('굵기', 'csize', 4, 400, 'px'),
              ['mosaic', 'blur', 'dodge', 'burn', 'smudge'].includes(o.cover) && rg('세기', 'cstr', 5, 100, ''), o.cover !== 'aierase' && rg('가장자리 부드럽게', 'csoft', 0, 100, '%'),
              o.cover === 'white' && shaped && h('label.check', { title: '끌 때마다 흰칠이 따로 레이어가 돼요. 옮기기 도구로 옮기고, 크기를 바꾸고, 지울 수 있어요.' }, h('input', { type: 'checkbox', checked: !!o.csep, onchange: e => setPaint('csep', e.target.checked) }), '나중에 옮길 수 있게'),
              h('button.btn.small', { title: '가린 곳을 다시 지워요 (X). 자동 흰칠로 가린 곳도 지워져요.', onclick: () => run('tool.eraser') }, '가린 곳 지우개'),
              h('button.btn.small', { title: `AI가 가릴 곳을 찾아 모양대로 가려요 (${fmtKeys(keysOf('ai.censor')) || '단축키 없음'})`, onclick: () => run('ai.censor') }, '자동 흰칠'),
              COVER_HINT[o.cover] && h('span.opt-hint', null, COVER_HINT[o.cover])]; })() : []),
          ...(t.id === 'cfill' ? (() => { const o = paintOpt(), kind = fillCover(o), rg = (label, k, min, max, unit, title) => { const out = h('span.opt-val', null, o[k] + unit); return h('label.opt', { title }, h('span', null, label), h('input.range', { type: 'range', min, max, value: o[k], 'aria-label': label, oninput: e => { setPaint(k, +e.target.value); out.textContent = e.target.value + unit; } }), out); };
            return [h('select.text', { 'aria-label': '가리는 방식', title: '가리기 붓과 같은 값이에요', style: 'width:auto;flex:none', onchange: e => { setPaint('cover', e.target.value); setPaint('hideMode', e.target.value); emit(); } }, COVERS.filter(([v]) => !isFixMode(v)).map(([v, tt]) => h('option', { value: v, selected: kind === v }, tt))),
              kind === 'white' && h('label.opt', null, h('span', null, '색'), h('input', { type: 'color', value: o.ccolor, 'aria-label': '흰칠 색', onchange: e => setPaint('ccolor', e.target.value) })),
              h('label.opt', { title: '흰칠 테두리만: 가리기 붓·자동 흰칠로 칠한 곳만 테두리로 봐요. 그림 선까지: 그림의 선과 색이 바뀌는 곳도 테두리로 봐요' }, h('span', null, '경계로 볼 것'), h('select.text', { 'aria-label': '경계로 볼 것', style: 'width:auto;flex:none', onchange: e => { setPaint('cfmode', e.target.value); emit(); } }, [['white', '흰칠 테두리만'], ['pic', '그림 선까지']].map(([v, tt]) => h('option', { value: v, selected: o.cfmode === v }, tt)))),
              o.cfmode !== 'white' && rg('허용 범위', 'cftol', 1, 100, '', '누른 곳과 색이 이만큼 다르면 테두리로 봐요. 크면 더 넓게 번져요'),
              rg('틈 메우기', 'cfgap', 0, 12, 'px', '테두리에 이만큼 작은 틈은 막힌 것으로 봐요. 바깥까지 번지면 올려요'),
              rg('경계 넘치기', 'cfgrow', 0, 8, 'px', '메운 곳을 테두리 밑으로 이만큼 더 덮어서 가장자리에 틈이 남지 않게 해요. 테두리 너머로는 번지지 않아요'),
              h('span.opt-hint', null, '테두리 안을 눌러요. Ctrl+Z 한 번이면 되돌아가요.')]; })() : []),
          ...(PAINT_TOOLS.some(x => x.id === t.id) && t.id !== 'text' && t.id !== 'cover' ? (() => { const o = paintOpt(), rg = (label, k, min, max, unit) => { const out = h('span.opt-val', null, o[k] + unit); return h('label.opt', null, h('span', null, label), h('input.range', { type: 'range', min, max, value: o[k], 'aria-label': label, oninput: e => { setPaint(k, +e.target.value); out.textContent = e.target.value + unit; } }), out); };
            return [t.id === 'shape' && h('select.text', { 'aria-label': '도형 모양', style: 'width:auto;flex:none', onchange: e => { setPaint('shape', e.target.value); emit(); } }, SHAPES.map(([v, tt]) => h('option', { value: v, selected: o.shape === v }, tt))),
              t.id !== 'eraser' && h('label.opt', null, h('span', null, '색'), h('input', { type: 'color', value: o.color, 'aria-label': '그리는 색', onchange: e => setPaint('color', e.target.value) })), t.id !== 'eraser' && eyeBtn(t.id),
              rg('굵기', 'size', 1, 200, 'px'), t.id !== 'eraser' && rg('진하기', 'alpha', 5, 100, '%'),
              t.id !== 'shape' && Object.assign(rg('손떨림 보정', 'smooth', 0, 100, ''), { title: '높일수록 선이 붓을 천천히 따라오며 매끈해져요. 펜 태블릿은 누르는 힘에 따라 굵기가 바뀌어요.' }),
              t.id === 'shape' && h('label.check', null, h('input', { type: 'checkbox', checked: !!o.fill, onchange: e => setPaint('fill', e.target.checked) }), '속 채우기'),
              t.id === 'shape' && ['rect', 'ellipse'].includes(o.shape) && h('label.check', { title: '끌 때마다 도형 레이어가 돼요. 나중에 모양·색·테두리를 속성에서 고쳐요. 끄면 그리기 레이어에 그려져요.' }, h('input', { type: 'checkbox', checked: o.shapeEl !== false, onchange: e => setPaint('shapeEl', e.target.checked) }), '나중에 고치기')]; })() : []),
          ...(t.id === 'brush' || t.id === 'eraser' ? aidBar() : []),
          ...(t.id === 'mask' ? maskBar() : []),
          ...(t.id === 'brush' || t.id === 'eraser' ? brushOpts(t.id, () => { view.optRev++; emit(); }) : []),
          ...(t.id === 'gradient' ? gradOpts(() => { view.optRev++; emit(); }) : []),
          ...(['brush', 'shape', 'fill', 'gradient'].includes(t.id) ? [colorBtn(() => { view.optRev++; emit(); })] : []),
          ...(t.id === 'text' ? textBar(c, tl) : []),
          t.id !== 'crop' && h('span.grow'),
          ...(t.id === 'move' && !sel.any ? [insertBtn()] : []),
          ...(sel.any && t.id !== 'crop' ? [h('button.btn.small', { onclick: () => run('sel.toLayer') }, '새 레이어로'),
            h('button.btn.small', { onclick: () => run('sel.erase') }, '지우기'),
            h('button.btn.small', { title: '고른 곳을 둘레에 어울리게 메워요', onclick: () => run('ai.erase') }, 'AI로 지우기'),
            h('button.btn.small', { title: '고른 곳을 감싸는 네모로 그림판을 잘라요', onclick: () => run('sel.crop') }, '자르기'),
            h('button.btn.small', { onclick: () => run('sel.invert') }, '반대로'),
            selMenuBtn(),
            h('button.btn.small', { onclick: () => run('sel.none') }, '고르기 풀기')] : []),
        ].filter(Boolean)));
        optbar.querySelectorAll('.opt-name, .opt > span:first-child').forEach(cutName);
        optbar.hidden = !key; optbar.scrollLeft = 0; fitOpt();
      }
      const qOld = wrap.querySelector('.quickbar'), qNew = c ? quickBar() : null;   // 같은 레이어면 단추만 바꿔요 (나타나는 움직임이 다시 돌지 않게)
      if (qOld && qNew && qOld.dataset.lid === qNew.dataset.lid) qOld.replaceChildren(...qNew.childNodes); else { if (qOld) qOld.remove(); if (qNew) wrap.append(qNew); }
      empty.hidden = !!c; cv.hidden = !c; ringCv.hidden = !c;
      setCursor();
      if (c && (view.fitted !== c.id || view.fitSize !== c.w + 'x' + c.h)) fit(); else draw();   // 그림판 크기가 바뀌면(자르기·크기를 되돌렸을 때 등) 다시 맞춰요
    };
    update();
    return { update, destroy: () => { ro.disconnect(); optRo.disconnect(); if (editor) editor.blur(); cv = null; wrap = null; ringCv = null; } };
  },
  status() {
    const c = canvasOf(), l = layerOf(), G = l && pickedGroup();
    return [c ? `${c.w} × ${c.h}` : '', c && view.tool === 'crop' ? (lvOn ? `수평 ${lvNow(c)}°` : `자를 크기 ${Math.round(cropOf(c).r.w)} × ${Math.round(cropOf(c).r.h)}`) : '', G ? `묶음 '${G.name}' (${picked().length}개)` : l ? l.name : '', c && sel.any ? '고른 곳 있음' : '', view.mouse ? `${view.mouse.x}, ${view.mouse.y}` : ''].filter(Boolean);
  },
  hint: () => canvasOf() ? (view.tool === 'crop' && lvOn ? '수평이어야 할 선(바닥·수평선·책상 모서리)을 따라 그으면 그만큼 그림이 돌아가요. 세로로 그으면 수직에 맞춰요. 기울기 칸으로 더 다듬고, Enter나 Esc로 끝내요.' : toolOf().hint) : '그림 파일을 끌어다 놓거나 Ctrl + O로 열어요.',
  zoomText: () => canvasOf() ? Math.round(view.zoom * 100) + '%' : '',
};

export let samPick = null;   // 'AI로 고르기'로 찍은 점들과 상자
const STEP = 'height:22px;width:22px;border:0;background:none;color:var(--dim);border-radius:3px;cursor:pointer;display:inline-grid;place-items:center';   // 탭 줄의 ‹ › 단추
let tabClick = { id: null, t: 0 };   // 탭 이름 두 번 누르기 (누를 때마다 탭 줄을 다시 그려서 시간으로 재요)
let menuItem = id => ({ label: id, run() {} });
export const setMenuItem = f => { menuItem = f; };

// 보관함 그림을 새 그림판(탭)으로 열어요. 여러 장이면 그림마다 탭 하나씩 (한 번에 MAX_TABS개까지)
export function openMedias(ids) {
  const ms = ids.map(mediaById).filter(Boolean); if (!ms.length) return;
  const go = L => { if (!L.length) return; openTabs(L, L.length > 1 ? `그림 ${L.length}장을 새 그림판으로 열기` : '새 그림판으로 열기'); if (settings.get('room') !== 'image') settings.set('room', 'image'); };   // 다른 작업실의 보관함에서 열었으면 연 그림판이 보이게
  if (ms.some(m => tooBig(m.w, m.h))) bigOpen(ms).then(go, e => logErr('이미지 작업실', String((e && e.message) || e)));   // 너무 큰 그림은 그림 열기처럼 줄여서 열지 물어요 (보관함에서 두 번 누르기·'새 그림판으로 열기'·끌어 놓기)
  else go(ms);
}
export const openMedia = mid => openMedias([mid]);
// 보관함 그림을 지금 그림판에 레이어로 (그림판이 없으면 그 그림 크기로 만들어요)
export function placeMedias(ids) { const ms = ids.map(mediaById).filter(Boolean), go = L => { if (L.length) putLayers(L, L.length > 1 ? `그림 ${L.length}장을 레이어로 올리기` : '레이어로 올리기'); }; if (ms.length && !canvasOf() && tooBig(ms[0].w, ms[0].h)) bigOpen(ms).then(go, e => logErr('이미지 작업실', String((e && e.message) || e))); else go(ms); }   // 그림판이 없어서 그 그림 크기로 만들 때도 너무 크면 물어요
export const placeMedia = mid => placeMedias([mid]);
// 여러 장을 지금 그림판에 놓았을 때 고르는 작은 메뉴 (Esc나 바깥을 누르면 아무것도 안 넣어요)
const askDrop = (n, x, y, layer, tabs) => showMenu([{ head: `그림 ${n}장을 어떻게 넣을까요?` }, { label: `그림마다 새 그림판으로 열기 (${n}장)`, run: tabs }, { label: `이 그림판에 레이어로 겹쳐 넣기 (${Math.min(n, 12)}장)`, run: layer }], x, y);
// 그림판(탭) 보기·넘기기: PageUp·PageDown, Ctrl+Tab (8.x처럼 앞뒤 그림으로). 끝에서는 멈춰요
export function showCanvas(id) { if (state.project.activeCanvas === id) return; nudgeDone(); keepRedo(state.project.activeCanvas); const p = state.project; p.activeCanvas = id; p.sel = null; emit(); }   // keepRedo가 작업 모양을 새로 바꿔 끼울 수 있어서 그 뒤에 다시 읽어요
function stepCanvas(d, wrap) {
  const L = state.project.canvases, i = L.findIndex(c => c.id === state.project.activeCanvas); if (L.length < 2) return;
  const j = wrap ? (i + d + L.length) % L.length : Math.max(0, Math.min(L.length - 1, i + d)); showCanvas(L[j].id);
}
// 그림판 복제: 레이어까지 그대로 새 탭으로 (그림은 보관함의 같은 것을 같이 써요)
function dupCanvas() {
  keepRedo(state.project.activeCanvas);   // 원래 그림판은 그대로라 다시 하기도 남겨요 (그 뒤에 작업을 다시 읽어요)
  const p = state.project, c = canvasOf(); if (!c) return;
  const n = { ...JSON.parse(JSON.stringify(c)), id: uid('c'), name: c.name + ' 복사' }; n.layers.forEach(l => { l.id = uid('l'); });
  p.canvases.splice(p.canvases.indexOf(c) + 1, 0, n); p.activeCanvas = n.id; p.sel = null; commit('그림판 복제');
}
async function renameCanvas() {
  const c = canvasOf(); if (!c) return; const v = await askText('그림판 이름 바꾸기', c.name, '바꾸기');
  if (v && v !== c.name) { c.name = v; commit('그림판 이름 바꾸기'); }
}
async function closeOthers() {
  const c0 = canvasOf(), n = state.project.canvases.length - 1; if (!c0 || n < 1) return;
  if (!await confirmBox('다른 그림판 닫기', `'${c0.name}'만 남기고 다른 그림판 ${n}개를 닫을까요? 보관함의 그림은 그대로 남고, 되돌리기로 다시 열 수 있어요.`, '모두 닫기', true)) return;
  keepRedo(state.project.activeCanvas);   // 남는 그림판의 다시 하기는 그대로 (그 뒤에 작업을 다시 읽어요)
  const p = state.project, c = canvasOf(); if (!c || p.canvases.length < 2) return;
  const gone = p.canvases.filter(x => x !== c), k = gone.length; p.canvases = [c]; commit(`다른 그림판 ${k}개 닫기`); freePics(gone);
}
// 고른 레이어를 다른 그림판에도 같은 자리에 넣어요 (8.x '다른 그림에도 넣기'). 그림판 크기가 다르면 비율에 맞춰 옮기고 줄이거나 키워요
// 서명·워터마크·흰칠을 여러 장에 한 번에 넣을 때 좋아요. 그림판마다 Ctrl+Z로 그 그림판 것만 뺄 수 있어요
function toCanvases(scope) {
  keepRedo(state.project.activeCanvas);   // 이 그림판은 그대로라 다시 하기도 남겨요. 그 뒤에 작업을 다시 읽어요 (그래서 그림판 목록 대신 범위를 받아요)
  const c0 = canvasOf(), l = layerOf(), list = scope === 'fold' ? sameFolder() : state.project.canvases; if (!c0 || !l) return;
  const s0 = layerSize(l), fx = (l.x + s0.w / 2) / c0.w, fy = (l.y + s0.h / 2) / c0.h, big = []; let n = 0;
  for (const c of list) {
    if (c === c0) continue;
    const k = Math.min(c.w / c0.w, c.h / c0.h), nl = { ...JSON.parse(JSON.stringify(l)), id: uid('l'), scale: l.scale * k }, s = layerSize(nl); delete nl.group;
    nl.x = Math.round(fx * c.w - s.w / 2); nl.y = Math.round(fy * c.h - s.h / 2); c.layers.push(nl); n++; if ((isText(nl) && k > 1.01) || (isEl(nl) && Math.abs(k - 1) > 0.01)) big.push(nl);
  }
  if (!n) { toast('넣을 다른 그림판이 없어요.'); return; }
  const label = `'${l.name}' 레이어를 그림판 ${n}개에 넣기`, done = () => { commit(label); toast(`그림판 ${n}개에 똑같이 넣었어요. 그림판마다 자리를 고칠 수 있고, 그 그림판에서 Ctrl+Z를 누르면 그 그림판에서만 빠져요.`); };
  if (big.length) pendRec(Promise.all(big.map(t => refold(t, label))).then(done)); else done();   // 큰 그림판에서 커진 글자는 그 크기로 다시 구워 또렷하게 (기록은 하나로)
}
const sameFolder = () => { const c = canvasOf(), f = c && folderOfCv(c); return f ? scopeList('fold') : []; };
const isPic = l => !!l && !l.text && !isEl(l) && !l.paint && !l.cover;   // 그림 레이어 (글자·말풍선·붓 자국·흰칠이 아닌 것)
// 레이어 우클릭 메뉴 (그림판과 레이어 목록이 같이 써요): 지금 할 수 있는 것만
export const layerMenuIds = () => { const l = layerOf(), n = picked().length; if (!l) return [];
  const g = grpOf(canvasOf(), l), G = pickedGroup(), grp = G ? ['layer.renameGroup', 'layer.ungroup'] : g ? ['layer.pickGroup', 'layer.ungroup'] : ['layer.group'];   // 묶기·묶음 풀기
  return [...(isText(l) ? ['layer.editText', 'layer.splitText', 'layer.aiText'] : elHasText(l) ? ['layer.editEl', ...(l.el.type === 'bubble' ? ['layer.aiText'] : [])] : []), ...(G ? [] : ['layer.rename']), 'layer.dup', 'layer.copy', 'layer.paste', ...(l.adj ? ['layer.copyAdj'] : []), ...(adjClip ? ['layer.pasteAdj'] : []), ...(isPic(l) ? ['layer.colorMatch'] : []), '-', ...grp, '-', 'layer.up', 'layer.down', 'layer.hide', 'layer.lock', '-', n > 1 ? 'layer.mergePicked' : 'layer.mergeDown', 'layer.mergeVisible', '-', 'layer.center', 'layer.fitCanvas', 'layer.fillCanvas', 'layer.natural', '-', ...shareIds(), 'layer.delete']; };
// 우클릭 메뉴에 넣을 '다른 그림판에도 넣기' 줄 (그림판이 둘 이상일 때만)
export const shareIds = () => state.project.canvases.length > 1 && layerOf() ? ['layer.toAll', ...(sameFolder().length > 1 && sameFolder().length < state.project.canvases.length ? ['layer.toFolder'] : []), '-'] : [];
async function closeCanvas(d) {
  // 고친 것을 아직 파일로 저장하지 않았으면 '저장하고 닫기'도 있어요 (저장을 취소했거나 못 했으면 닫지 않아요)
  const ch = isChanged(d), v = await new Promise(res => { let out = null; dialog({ title: '그림판 닫기', onClose: () => res(out), body: h('p.dlg-text', null, `'${d.name}' 그림판을 닫을까요? 보관함의 그림은 그대로 남고, 되돌리기로 다시 열 수 있어요.${ch ? ' 고친 것을 아직 파일로 저장하지 않았어요.' : ''}`),
    buttons: [{ label: '취소' }, ...(ch ? [{ label: '저장하고 닫기', primary: true, run: () => { out = 'save'; } }] : []), { label: '그림판 닫기', danger: true, run: () => { out = 'close'; } }] }); });
  if (!v || (v === 'save' && !await saveCanvases([d]))) return;
  keepRedo(state.project.activeCanvas);   // 다른 탭을 지워도 보던 그림판의 다시 하기는 남겨요 (그 뒤에 작업을 다시 읽어요)
  const p = state.project, i = p.canvases.findIndex(c => c.id === d.id); if (i < 0) return; p.canvases = p.canvases.filter(c => c.id !== d.id);
  if (p.activeCanvas === d.id) { p.activeCanvas = (p.canvases[Math.min(i, p.canvases.length - 1)] || {}).id || null; p.sel = null; }   // 지운 탭 자리의 다음 그림판으로 (여러 장을 차례로 고치다 지워도 맨 앞으로 튀지 않게)
  commit('그림판 닫기'); freePics([d]);
}
// 지운 그림판(되돌린 붓질)의 그림은 메모리에서 내려요: 다른 그림판·페이지·장면이 아직 쓰면 그대로 두고, 다시 쓰이면 저장된 것을 읽어 와요
const picIds = c => (c && c.layers ? c.layers.flatMap(l => [l.mediaId, l.maskId]).filter(Boolean) : []);
export function freePics(cs) { const now = new Set(state.project.canvases.flatMap(picIds)); for (const id of new Set(cs.flatMap(picIds))) if (!now.has(id)) dropBitmap(id); }

// ---- 글자를 그 자리에서 적고 고치기 (8.x처럼): 새 글자는 누른 자리에, 넣은 글자는 그 위에 글 상자를 띄워요. 바깥을 누르거나 Esc·Ctrl+Enter로 끝내요 ----
let editor = null;
const darkColor = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); if (!m) return false; const v = parseInt(m[1], 16); return ((v >> 16) * 0.3 + ((v >> 8) & 255) * 0.59 + (v & 255) * 0.11) < 128; };
export function editText(l, p) {
  const c = canvasOf(); if (!c || !wrap) return false;
  if (editor) editor.blur();
  if (l && !isText(l)) { if (l.text) toast('예전 판에서 넣은 글자라 그림으로 되어 있어요. 고치려면 지우고 글자 도구(T)로 새로 넣어 주세요.'); return false; }
  if (l && l.locked) { toast('잠긴 레이어예요.', 'err'); return false; }
  if (l && state.project.sel !== l.id) pickLayer(l.id, 'one');
  loadProjectFonts();   // 이 작업에 넣은 글꼴로 바로 보이게
  const s = l && layerSize(l), at = l ? { x: l.x + s.w / 2, y: l.y + s.h / 2 } : p, e0 = l ? { ...l.text } : { ...textLook(c), id: uid('t'), text: '' };
  const lv = view.live = { id: l ? l.id : 'new', e: e0, x: at.x, y: at.y, f: l ? textScale(l) : 1 };
  const z = view.zoom, W = wrap.clientWidth, H = wrap.clientHeight, fg = e0.color || '#111111';
  // 글 상자는 적는 글자를 다 덮을 만큼 커져요 (뒤에 그려지는 글자와 겹쳐 지저분하지 않게)
  const place = () => { const L = textLayout({ ...lv.e, text: lv.e.text || '가나다라' }), w = clamp(L.w * lv.f * z + 24, 160, Math.max(160, W - 16)), hh = clamp(L.h * lv.f * z + 12, 52, Math.max(52, H - 16));
    Object.assign(ta.style, { width: w + 'px', height: hh + 'px', left: clamp(view.ox + at.x * z - w / 2, 8, Math.max(8, W - w - 8)) + 'px', top: clamp(view.oy + at.y * z - hh / 2, 8, Math.max(8, H - hh - 8)) + 'px' }); };
  const ta = h('textarea.cut-edit', { 'aria-label': l ? '글자 바로 고치기' : '넣을 글자', placeholder: '여기에 글자를 적어요', value: e0.text, spellcheck: false,
    style: `font:${e0.bold ? 700 : 400} ${clamp(e0.size * lv.f * z, 12, 40)}px ${e0.font || 'sans-serif'};color:${fg};background:${darkColor(fg) ? '#ffffff' : '#222222'}`,
    oninput: () => { lv.e = { ...lv.e, text: ta.value }; place(); draw(); },
    onkeydown: ev => { ev.stopPropagation(); if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))) { ev.preventDefault(); ta.blur(); } },
    onblur: async () => {
      if (editor !== ta) return; editor = null; ta.remove(); const text = lv.e.text;
      try {   // 구워질 때까지 글자를 그대로 그려 둬요 (옛 글자가 잠깐 비치지 않게)
        if (!l) { if (text.trim()) await addText(c, lv.e, lv.x, lv.y); }
        else if (!c.layers.includes(l)) { /* 그사이 되돌렸어요 */ }
        else if (!text.trim()) { c.layers = c.layers.filter(x => x !== l); state.project.sel = null; commit('글자 지우기'); }
        else if (text !== l.text.text) await retext(l.id, { text }, '글자 고치기');
      } finally { if (view.live === lv) view.live = null; emit(); draw(); const a = document.activeElement; if (cv && (!a || a === document.body)) cv.focus({ preventScroll: true }); }   // 다른 칸을 눌러 끝냈으면 그 칸의 초점은 그대로
    } });
  place(); editor = ta; wrap.append(ta); ta.focus(); if (l) ta.select(); draw();
  return true;
}
// 옮기기 도구의 위쪽 줄 오른쪽: 말풍선·효과음·도형·카메라 틀 넣기 (8.x 위쪽 줄처럼)
// 가리기 붓을 처음 고르면 한 번 알려 줘요 (아이콘만으로는 알아보기 어렵다는 의견이 있었어요)
function coachCover() {
  if (settings.get('coachCover')) return;
  setTimeout(() => {
    const b = document.querySelector('.tool[data-tool="cover"]'); if (!b || view.tool !== 'cover' || document.querySelector('.coach')) return;
    const r = b.getBoundingClientRect(), box = h('div.coach', { role: 'dialog', 'aria-label': '가리기 붓 안내', style: `left:${r.right + 10}px;top:${Math.max(8, r.top - 8)}px` },
      h('b', null, '가리기 붓 (수동 흰칠)'),
      '칠하거나 끌어서 흰칠·모자이크·흐리게로 가려요. 위쪽 줄에서 가리는 방식과 모양을 골라요. 오른쪽 AI 칸의 \'가리기\' 묶음에도 같은 단추와 자동 흰칠이 있어요.',
      h('div.btn-row', null, h('button.btn.small.primary', { onclick: () => done() }, '알겠어요')));
    // 안내는 그림을 가리지 않아요(눌러도 아래로 지나가요). 다른 곳을 누르거나 Esc를 누르면 닫히고 다시 안 떠요
    const bye = () => { off(); box.remove(); removeEventListener('pointerdown', away, true); removeEventListener('keydown', esc, true); };
    const done = () => { settings.set('coachCover', true); bye(); };
    // 다른 작업실·도구로 가면 따라가지 않아요 (안 읽고 갔으면 다음에 가리기 붓을 고를 때 한 번 더)
    const off = onChange(() => { if (view.tool !== 'cover' || settings.get('room') !== 'image') bye(); });
    const away = e => { if (!box.contains(e.target)) done(); }, esc = e => { if (e.key === 'Escape') done(); };
    addEventListener('pointerdown', away, true); addEventListener('keydown', esc, true);
    document.body.append(box);
  }, 60);
}
// 고른 것 바로 아래 빠른 단추 줄: 자주 쓰는 것 몇 개 (배경 지우기, 뒤집기, 복제, 가림막, 더 보기)
function quickBar() {
  const l = layerOf(); if (!l || view.tool !== 'move' || view.moving) return null;
  const q = (label, id, title, alt) => { const c = cmd(id); return c ? h('button.qb-item', { title: title || c.title, disabled: !canRun(c) && !alt, onclick: () => (canRun(c) ? run(id) : alt && alt()) }, label) : null; };
  return h('div.quickbar', { role: 'toolbar', 'aria-label': '빠른 단추', 'data-lid': l.id },
    q('배경 지우기', 'ai.bgCut'), q('좌우 뒤집기', 'layer.flipX'), q('복제', 'layer.dup'),
    q('가림막', 'layer.maskKeep', '고른 곳만 보이게 가림막을 씌워요. 고른 곳이 없으면 먼저 고르는 도구로 바꿔요', () => { run('tool.rect'); toast('가림막으로 남길 곳을 먼저 골라 주세요.'); }),
    h('button.qb-item', { title: '이 레이어로 할 수 있는 일 모두', 'aria-label': '더 보기', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(layerMenuIds().map(x => (x === '-' ? '-' : menuItem(x))).filter(Boolean), r.left, r.top - 4); } }, '⋯'));
}
// '넣기' 단추 하나: 말풍선 · 효과음 · 도형 · 카메라 틀 · 그림
function insertBtn() {
  return h('button.btn.small.insert-btn', { 'aria-haspopup': 'menu', title: '말풍선 · 효과음 · 도형 · 카메라 틀 · 보정 레이어 · 그림', onclick: ev => { const r = ev.currentTarget.getBoundingClientRect(), x = r.left, y = r.bottom + 2;
    showMenu([{ label: '말풍선…', run: () => bubbleMenu(x, y) }, { label: '효과음…', run: () => sfxMenu(x, y) }, { label: '도형…', run: () => shapeMenu(x, y) }, { label: '카메라 틀…', run: () => frameMenu(x, y) }, '-', { label: '보정 레이어', run: () => run('layer.addAdj') }, { label: '그림 (레이어로)…', run: () => run('file.place') }], x, y, ev.currentTarget); } }, '+ 넣기', icon('chev', 12));
}
function insertBar() {
  const ib = (label, title, fn, ic) => h('button.btn.small', { title, 'aria-haspopup': 'menu', onclick: ev => { const r = ev.currentTarget.getBoundingClientRect(); fn(r.left, r.bottom + 2); } }, ic ? icon(ic, 14) : null, label + ' ▾');
  return [ib('말풍선', `말풍선을 넣고 바로 대사를 적어요. 종류와 내 모양을 골라요 (기본 모양은 ${fmtKeys(keysOf('layer.addBubble')) || '레이어 메뉴'})`, (x, y) => bubbleMenu(x, y), 'bubble'),
    ib('효과음', '글자로 만드는 효과음을 넣거나, 효과음 탭에서 그림 효과음을 골라요', (x, y) => sfxMenu(x, y)),
    ib('도형', '별·하트·폭발·둥근 네모 같은 도형, 색 화면, 집중선을 넣어요. 나중에 모양·색을 고쳐요', (x, y) => shapeMenu(x, y), 'shape'),
    ib('카메라 틀', '뷰파인더·녹화 중(REC)·CCTV·영화 띠·비디오테이프·필름 틀을 그림판 전체에 얹어요', (x, y) => frameMenu(x, y))];
}
// 요소 레이어(imgels.js)가 쓰는 것: 보이는 곳 가운데, 그림판 칸, 그 자리에서 적는 글 상자 (글자와 말풍선이 하나만 열리게)
export function viewCenter() { const c = canvasOf(); if (!c) return { x: 0, y: 0 }; if (!wrap || !wrap.clientWidth) return { x: c.w / 2, y: c.h / 2 }; const p = toDoc(wrap.clientWidth / 2, wrap.clientHeight / 2); return { x: clamp(p.x, 0, c.w), y: clamp(p.y, 0, c.h) }; }
export const viewWrap = () => wrap;
export const textEditor = { get: () => editor, set: ta => { editor = ta; } };
// 속성 탭을 앞으로 (글자의 후광·그림자 같은 꾸밈은 거기에 다 있어요)
function showProps() { const t = document.querySelector('.zone-tab[data-panel="props"]'); if (t) t.click(); else run('panel.props'); }
// 글꼴 고르는 칸 (컷 작업실과 같은 목록: 기본 글꼴, 이 작업에 넣은 글꼴, 내 컴퓨터 글꼴, 글꼴 파일 넣기)
export function fontSel(cur, on, style = '') {
  const pf = state.project.fonts || [], lf = localFonts(), known = !cur || FONTS.some(f => f[0] === cur) || lf.some(n => `"${n}"` === cur) || pf.some(f => `"${f.name}"` === cur) || isMyFont(cur);
  return h('select.text', { 'aria-label': '글꼴', style, onchange: ev => { const v = ev.target.value; if (v === STORE_OPT) { ev.target.value = cur || ''; openFontStore(on); return; } if (v === '\u0000load' || v === '\u0000file') { ev.target.value = cur || ''; if (v === '\u0000load') loadLocalFonts(); else addFontFile(on); return; } on(v); } },
    ...FONTS.map(([v, t]) => h('option', { value: v, selected: (cur || '') === v }, t)),
    pf.length ? h('optgroup', { label: '이 작업에 넣은 글꼴' }, pf.map(f => h('option', { value: `"${f.name}"`, selected: cur === `"${f.name}"` }, f.name))) : null,
    ...myFontGroups(cur),
    known ? null : h('option', { value: cur, selected: true }, cur.replace(/"/g, '').split(',')[0]),
    lf.length ? h('optgroup', { label: '내 컴퓨터 글꼴' }, lf.map(n => h('option', { value: `"${n}"`, selected: cur === `"${n}"` }, n))) : null,
    storeOption(), h('option', { value: '\u0000file' }, '글꼴 파일 넣기… (TTF·OTF·WOFF)'), h('option', { value: '\u0000load' }, lf.length ? '컴퓨터 글꼴 다시 불러오기…' : '내 컴퓨터 글꼴 불러오기…'));
}
// 글자 도구의 위쪽 줄: 고른 글자 레이어가 있으면 그 글자를, 없으면 새로 넣을 글자의 모양을 바꿔요
export const myTextLooks = () => (settings.get('cutStyles') || []).filter(x => x.type === 'text');   // 컷 작업실의 '내 모양'(글자)을 같이 써요
export function setText(c, tl, patch, label) { if (tl) return retext(tl.id, patch, label); setTextLook(c, patch); view.optRev++; emit(); }
function textBar(c, tl) {
  const e = tl ? tl.text : textLook(c), set = (k, v, label) => setText(c, tl, { [k]: v }, label), looks = [...TEXT_STYLES, ...SFX_PRESETS], mine = myTextLooks();
  const num = (label, k, min, max, w) => h('label.opt', null, h('span', null, label), h('input.num', { type: 'number', min, max, value: Math.round((e[k] || 0) * 10) / 10, style: `width:${w}px`, 'aria-label': label === '크기' ? '글자 크기' : '테두리 굵기', onchange: ev => { const v = parseFloat(ev.target.value); if (!isNaN(v)) set(k, clamp(v, min, max), label === '크기' ? '글자 크기' : '테두리'); } }));
  return [
    h('select.text', { 'aria-label': '글자 모양 견본', title: '네온·자막 띠·금빛·세로쓰기·효과음 같은 모양을 한 번에 입혀요', style: 'width:auto;flex:none', onchange: ev => { const v = ev.target.value, st = v[0] === 'm' ? mine[+v.slice(1)] : looks[+v]; ev.target.value = ''; if (st) setText(c, tl, presetPatch(c, st), '글자 모양'); } },
      h('option', { value: '' }, '모양 고르기…'), ...looks.map((st, i) => h('option', { value: i }, st.n + (st.text ? ' (효과음)' : ''))), mine.length ? h('optgroup', { label: '내 모양' }, mine.map((st, i) => h('option', { value: 'm' + i }, st.name))) : null),
    fontSel(e.font, v => set('font', v, '글꼴'), 'width:auto;max-width:132px;flex:none'),
    num('크기', 'size', 4, 1200, 58),
    h('label.opt', null, h('span', null, '색'), h('input', { type: 'color', value: e.color || '#111111', 'aria-label': '글자색', onchange: ev => set('color', ev.target.value, '글자색') })), eyeBtn('text'),
    num('테두리', 'sw', 0, 80, 50), h('label.opt', { title: '테두리 색' }, h('input', { type: 'color', value: e.sc || '#ffffff', 'aria-label': '테두리 색', onchange: ev => set('sc', ev.target.value, '테두리 색') })),
    h('label.check', null, h('input', { type: 'checkbox', checked: !!e.bold, onchange: ev => set('bold', ev.target.checked, '굵게') }), '굵게'),
    h('button.btn.small', { title: '후광·그림자·배경 띠·세로쓰기·휘기 같은 꾸밈은 속성 탭에서 바꿔요', onclick: showProps }, '더 꾸미기…'),
    h('span.opt-hint', null, tl ? `'${tl.name}' 글자를 고쳐요. 빈 곳을 누르면 새 글자예요.` : '그림을 누르면 그 자리에 바로 적어요.')];
}
// ---- 스포이트 (8.x처럼): 색 칸 옆 단추로 화면 어디서든, 그림판에서는 Alt를 누르고 눌러서 그 자리 색을 뽑아요 ----
const EYE = 'M11.3 1.6a2 2 0 0 1 2.9 2.9l-1.7 1.7.8.8-1.4 1.4-.8-.8-5.9 5.9H2.6v-2.6l5.9-5.9-.8-.8 1.4-1.4.8.8z';
function eyeIcon() { const s = icon('brush', 14); s.querySelector('path').setAttribute('d', EYE); return s; }
function eyeBtn(kind) {
  return h('button.icon-btn.small', { title: '스포이트: 화면에서 색 뽑기 (그림판에서는 Alt를 누른 채 눌러도 돼요)', 'aria-label': '스포이트', onclick: async () => {
    if (window.EyeDropper) { try { const r = await new window.EyeDropper().open(); setToolColor(kind, r.sRGBHex); } catch (_) { /* 그만뒀어요 */ } return; }
    view.pick = kind; setCursor(); drawRing(); toast('그림판에서 색을 뽑을 곳을 눌러 주세요.');   // 스포이트가 없는 환경: 그림판에서 한 번 눌러 뽑아요
  } }, eyeIcon());
}
function setToolColor(kind, hex) {
  const c = canvasOf(); hex = String(hex).toLowerCase();
  if (kind === 'cover') setPaint('ccolor', hex);
  else if (kind === 'text') { const t = layerOf(); if (c) setText(c, isText(t) ? t : null, { color: hex }, '글자색'); }
  else setPaint('color', hex);
  view.optRev++; emit(); toast(`색을 뽑았어요 (${hex}).`);
}
async function pickColor(c, p, kind) {
  const x = Math.floor(p.x), y = Math.floor(p.y); if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const d = (await flatten(c)).getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data;
  if (d[3] < 8) { toast('투명한 곳이라 색을 뽑지 못했어요.'); return; }
  setToolColor(kind, '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join(''));
}
// [ ]로 붓 크기 바꾸기 (8.x처럼 1.2배씩): 붓·지우개는 굵기, 가리기 붓은 가리기 굵기, 마법 붓은 붓 굵기
const SIZED = ['brush', 'eraser', 'cover', 'magic'];
SIZED.push('mask');
function sizeStep(d) {
  const t = view.tool, o = paintOpt(), nx = (v, lo, hi) => clamp(d > 0 ? Math.max(v + 1, Math.round(v * 1.2)) : Math.min(v - 1, Math.round(v / 1.2)), lo, hi);
  if (t === 'brush' || t === 'eraser') setPaint('size', nx(o.size, 1, 200));
  else if (t === 'cover') setPaint('csize', nx(o.csize, 4, 400));
  else if (t === 'magic') setOpt('size', nx(opt('size', 28), 6, 120));
  else if (t === 'mask') maskSize(d);
  else return;
  view.optRev++; emit(); drawRing();
}

// ---- 여러 레이어 고르기 (8.x처럼): 레이어 목록에서 Ctrl+누르기는 넣고 빼기, Shift+누르기는 이어서 고르기. 그림판에서는 Shift+누르기 ----
// state.project.sel = 마지막에 누른 레이어(속성이 보이는 것), more = 함께 고른 것들. 저장하지 않고, 고른 레이어가 바뀌면 저절로 풀려요
let more = null;
export function picked() {
  const c = canvasOf(), l = layerOf(); if (!c || !l) return [];
  const ids = more && more.anchor === l.id ? more.ids : null; return ids ? c.layers.filter(x => x === l || ids.has(x.id)) : [l];
}
export function pickLayer(id, how = 'one') {
  const c = canvasOf(), p = state.project; if (!c) return;
  if (!id) { p.sel = null; more = null; }
  else if (how === 'add') {
    const cur = picked().map(x => x.id), on = cur.includes(id), ids = on ? cur.filter(x => x !== id) : [...cur, id];
    p.sel = !ids.length ? null : on ? ids[ids.length - 1] : id; more = ids.length > 1 ? { anchor: p.sel, from: p.sel, ids: new Set(ids) } : null;
  } else if (how === 'range' && layerOf()) {
    const base = more && more.anchor === p.sel ? more.from : p.sel, a = c.layers.findIndex(x => x.id === base), b = c.layers.findIndex(x => x.id === id), [i, j] = a < b ? [a, b] : [b, a];
    p.sel = id; more = { anchor: id, from: base, ids: new Set(c.layers.slice(i, j + 1).map(x => x.id)) };
  } else { p.sel = id; more = null; }
  emit();   // 그림판은 emit이 다시 그려요 (여기서 또 그리면 레이어가 많을 때 누를 때마다 두 번 그려요)
}
// ---- 레이어 묶기 (8.x처럼 Ctrl+G): 고른 레이어를 한 묶음으로. 그림판에서 누르면 묶음째 골라져 같이 움직이고 (하나만은 Alt를 누르고 눌러요),
// 목록에서 접고 펴고, 묶음째 숨기기·잠그기·불투명도. 묶음 안 레이어는 늘 붙어 있어요. 접기·펴기는 이 컴퓨터에만 기억해요 (기록에 남지 않게) ----
export const members = (c, gid) => (c && gid ? c.layers.filter(l => l.group === gid) : []);
// 다 고른 묶음 (고른 레이어가 꼭 한 묶음의 레이어 전부일 때)
export function pickedGroup() { const c = canvasOf(), ps = picked(), g = ps.length && grpOf(c, ps[0]); return g && ps.every(l => l.group === g.id) && members(c, g.id).length === ps.length ? g : null; }
// 묶음 정리 (순서는 바꾸지 않아요): 없는 묶음 지우기, 같은 묶음 사이에 낀 레이어는 그 묶음으로 (묶음 속 레이어 위에 새로 생긴 레이어 등), 떨어진 묶음은 나누기, 빈 묶음 지우기
export function fixGroups(c) {
  if (!c) return; const L = c.layers, gs = c.groups || [];
  for (const l of L) if (l.group && !gs.some(g => g.id === l.group)) delete l.group;
  for (let i = 0; i < L.length; i++) if (!L[i].group) { let a = i - 1, b = i + 1; while (a >= 0 && !L[a].group) a--; while (b < L.length && !L[b].group) b++; if (a >= 0 && b < L.length && L[a].group === L[b].group) L[i].group = L[a].group; }
  const seen = new Set(); let run = null, to = null;
  for (let i = L.length - 1; i >= 0; i--) {   // 위에서부터: 위쪽 덩어리가 묶음을 이어받아요
    const gid = L[i].group; if (!gid) { run = null; continue; }
    if (gid !== run) { run = to = gid; if (seen.has(gid)) { const src = gs.find(g => g.id === gid), n = { ...src, id: uid('g'), name: src.name + ' 아래' }; gs.push(n); to = n.id; } seen.add(gid); }
    L[i].group = to;
  }
  c.groups = gs.filter(g => L.some(l => l.group === g.id)); if (!c.groups.length) delete c.groups;
}
// 묶음 고르기: how = one(그 묶음만) | add(지금 고른 것에 넣고 빼기). at = 속성에 보일 레이어 (그림판에서 누른 것)
export function pickGroup(gid, how = 'one', at) {
  const c = canvasOf(), p = state.project, ms = members(c, gid); if (!ms.length) return;
  let ids = ms.map(m => m.id);
  if (how === 'add') { const cur = picked().map(x => x.id), on = ids.every(id => cur.includes(id)); ids = on ? cur.filter(id => !ids.includes(id)) : [...new Set([...cur, ...ids])]; if (!ids.length) return pickLayer(null); }
  p.sel = at && ids.includes(at) ? at : ids.includes(p.sel) && how === 'add' ? p.sel : ids[ids.length - 1];
  more = ids.length > 1 ? { anchor: p.sel, from: ids[0], ids: new Set(ids) } : null; emit();
}
const groupName = c => { let n = 1; while ((c.groups || []).some(g => g.name === `묶음 ${n}`)) n++; return `묶음 ${n}`; };
function groupLayers() {
  const c = canvasOf(), ps = picked(); if (!c || !ps.length) { toast('묶을 레이어를 골라 주세요. 레이어 목록에서 Ctrl이나 Shift를 누르고 누르면 여러 개를 골라요.'); return; }
  if (pickedGroup()) { toast(`이미 '${pickedGroup().name}' 묶음이에요.`); return; }
  const g = { id: uid('g'), name: groupName(c) }; (c.groups || (c.groups = [])).push(g);
  // 고른 레이어를 맨 위 것의 자리로 모아요 (8.x처럼)
  const top = c.layers.indexOf(ps[ps.length - 1]), rest = c.layers.filter(l => !ps.includes(l)), at = c.layers.slice(0, top).filter(l => !ps.includes(l)).length;
  ps.forEach(l => { l.group = g.id; }); c.layers = [...rest.slice(0, at), ...ps, ...rest.slice(at)]; fixGroups(c);
  pickGroup(g.id, 'one', state.project.sel); commit('레이어 묶기');
  toast(`레이어 ${ps.length}개를 한 묶음('${g.name}')으로 묶었어요. 그림판에서 누르면 묶음째 골라지고 같이 움직여요. 하나만 고르려면 Alt를 누르고 눌러요.`);
}
function ungroup() {
  const c = canvasOf(), gids = new Set(picked().map(l => l.group).filter(Boolean)); if (!c || !gids.size) { toast('고른 것 가운데 묶음이 없어요.'); return; }
  c.layers.forEach(l => { if (gids.has(l.group)) delete l.group; }); fixGroups(c); commit(gids.size > 1 ? `묶음 ${gids.size}개 풀기` : '묶음 풀기'); toast('묶음을 풀었어요. 레이어는 그대로 있어요.');
}
export async function renameGroup(g) {
  const c = canvasOf(); if (!c || !g) return; const v = await askText('묶음 이름', g.name, '바꾸기'); const G = grpOf(canvasOf(), { group: g.id });
  if (v && v.trim() && G && v.trim() !== G.name) { G.name = v.trim().slice(0, 30); commit('묶음 이름 바꾸기'); }
}
// 묶음째 보이기·숨기기, 잠그기·풀기 (레이어 목록의 묶음 줄)
export function groupFlag(gid, k) {
  const ms = members(canvasOf(), gid); if (!ms.length) return;
  if (k === 'visible') { const v = !ms.some(m => m.visible); ms.forEach(m => { m.visible = v; }); commit(v ? '묶음 보이기' : '묶음 숨기기'); }
  else { const v = !ms.every(m => m.locked); ms.forEach(m => { m.locked = v; }); commit(v ? '묶음 잠그기' : '묶음 잠금 풀기'); }
}
// 접은 묶음 (이 컴퓨터에만)
export const groupShut = gid => (settings.get('layerFold') || []).includes(gid);
export function foldGroup(gid) { const L = settings.get('layerFold') || [], on = L.includes(gid); settings.set('layerFold', on ? L.filter(x => x !== gid) : [...L.slice(-199), gid]); emit(); }
// 레이어 목록에서 끌어 놓기: ids = 옮길 레이어 id들, refId = 놓은 줄의 레이어(묶음 줄이면 null), gid = 놓은 묶음 줄, up = 줄의 위쪽 절반
// (끄는 사이에 저장·되돌리기로 목록이 새로 그려져도 되게 id로 받아 지금 그림판에서 찾아요)
// 레이어는 놓은 자리의 묶음으로 들어가고(묶이지 않은 레이어 옆이면 묶음에서 나와요), 묶음째 옮길 때는 다른 묶음 안으로 들어가지 않고 그 묶음 바깥에 놓여요
export function dropLayers(ids, refId, gid, up) {
  const c = canvasOf(), moving = c ? c.layers.filter(x => ids.includes(x.id)) : [], ref = refId ? c.layers.find(x => x.id === refId) : null; if (!moving.length || (refId && !ref)) return;
  const wg = moving[0].group && members(c, moving[0].group).length === moving.length && moving.every(l => l.group === moving[0].group) ? moving[0].group : null;   // 묶음째 옮기기
  if (ref && moving.includes(ref)) return; if (gid && gid === wg) return;
  let at, join;   // at = 놓을 레이어 (그 위나 아래), join = 들어갈 묶음 ('' = 묶음 밖, undefined = 그대로)
  if (gid) { const ms = members(c, gid); if (!ms.length) return; if (up || wg) { at = up ? [ms[ms.length - 1], true] : [ms[0], false]; join = wg ? undefined : ''; } else { at = [ms[ms.length - 1], true]; join = gid; } }   // 묶음 줄의 아래쪽 절반 = 그 묶음 맨 위로 들어가기
  else if (wg && ref.group && ref.group !== wg) { const ms = members(c, ref.group); at = up ? [ms[ms.length - 1], true] : [ms[0], false]; }   // 묶음은 다른 묶음 바깥으로
  else { at = [ref, up]; if (!wg) join = ref.group || ''; }
  const rest = c.layers.filter(x => !moving.includes(x)), i = rest.indexOf(at[0]); if (i < 0) return;
  rest.splice(i + (at[1] ? 1 : 0), 0, ...moving);   // 목록의 위 = 배열의 뒤
  const sig = () => JSON.stringify([c.layers.map(l => l.id), c.layers.map(l => l.group || '')]), old = sig(), was = moving.map(l => l.group || '');
  if (join !== undefined) moving.forEach(l => { if (join) l.group = join; else delete l.group; });
  c.layers = rest; fixGroups(c); if (sig() === old) return;
  const into = join && moving.some((l, k) => was[k] !== l.group), out = join === '' && was.some(Boolean);
  commit(wg ? `묶음 '${(grpOf(c, moving[0]) || {}).name || ''}' 옮기기` : into ? `'${(grpOf(c, moving[0]) || {}).name || ''}' 묶음에 넣기` : out ? '묶음에서 빼기' : moving.length > 1 ? `레이어 ${moving.length}개 순서 바꾸기` : '레이어 순서 바꾸기');
}
// ---- 레이어 합치기 (8.x처럼): 고른 레이어들을 보이는 그대로 그림 한 장으로 (섞는 법·불투명도·보정·가림막까지). 그림판 밖으로 나간 곳도 담고,
// 줄여서 올린 큰 그림은 그 해상도를 살려요. 숨긴 레이어는 빼요 ----
const mergeLayers = rec(async (list, name, label) => {
  const c = canvasOf(); list = list.filter(l => l.visible); if (!c || list.length < 2) return;
  if (list.some(l => l.locked)) { toast('잠긴 레이어는 합칠 수 없어요. 잠금을 먼저 풀어 주세요.'); return; }
  await Promise.all(list.flatMap(l => [l.mediaId, ...(l.maskId ? [l.maskId] : []), ...(l.adj && l.adj.lut ? [l.adj.lut] : [])]).map(ensureBitmap));   // 가림막·필터 파일도
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of list) { const s = layerSize(l), cx = l.x + s.w / 2, cy = l.y + s.h / 2, a = (l.rot || 0) * Math.PI / 180, hw = (Math.abs(s.w * Math.cos(a)) + Math.abs(s.h * Math.sin(a))) / 2, hh = (Math.abs(s.w * Math.sin(a)) + Math.abs(s.h * Math.cos(a))) / 2; x0 = Math.min(x0, cx - hw); y0 = Math.min(y0, cy - hh); x1 = Math.max(x1, cx + hw); y1 = Math.max(y1, cy + hh); }
  x0 = Math.floor(x0); y0 = Math.floor(y0); x1 = Math.ceil(x1); y1 = Math.ceil(y1);
  const dense = Math.max(1, ...list.filter(l => !(l.paint || l.cover || isText(l))).map(l => 1 / l.scale)), k = Math.min(4, dense, Math.sqrt(60e6 / Math.max(1, (x1 - x0) * (y1 - y0))));
  const t = document.createElement('canvas'); t.width = Math.max(1, Math.round((x1 - x0) * k)); t.height = Math.max(1, Math.round((y1 - y0) * k));
  // 한 묶음의 일부만 합치면 합친 레이어도 그 묶음에 남으니 묶음 불투명도는 빼고 구워요 (두 번 입혀지지 않게). 묶음째 합치면 묶음 불투명도까지 구워요
  const g0 = list.every(l => l.group && l.group === list[0].group) && members(c, list[0].group).some(m => !list.includes(m)) ? list[0].group : null;
  const g = t.getContext('2d'); g.scale(k, k); g.translate(-x0, -y0); paint(g, { ...c, layers: list, groups: (c.groups || []).filter(x => x.id !== g0), adj: null, bg: 'transparent' });
  const b = t.width * t.height > 8e6 ? busy('레이어를 합치는 중이에요.') : null;   // 큰 그림은 몇 초 걸려요
  let m; try { m = await addMedia(new File([await toBlob(t)], name + '.png', { type: 'image/png' }), null, { hidden: true }); await ensureBitmap(m.id); } finally { if (b) b.done(''); }
  if (canvasOf() !== c || list.some(l => !c.layers.includes(l))) return;   // 그사이 되돌렸으면 그만둬요
  const n = { id: uid('l'), name, mediaId: m.id, x: x0, y: y0, scale: (x1 - x0) / t.width, rot: 0, opacity: 1, visible: true, locked: false, ...(list.every(l => l.paint) ? { paint: true } : {}), ...(g0 ? { group: g0 } : {}), ...(list[0].clip ? { clip: true } : {}) };
  c.layers.splice(c.layers.indexOf(list[list.length - 1]) + 1, 0, n); c.layers = c.layers.filter(l => !list.includes(l)); fixGroups(c); state.project.sel = n.id; more = null;
  commit(label); toast(`레이어 ${list.length}개를 '${name}' 하나로 합쳤어요. 되돌리려면 Ctrl+Z예요.`);
});
const below = () => { const c = canvasOf(), l = layerOf(); return c && l ? c.layers[c.layers.indexOf(l) - 1] || null : null; };
function mergeDown() {
  const l = layerOf(), b = below(); if (!l || !b) return;
  if (!l.visible || !b.visible) { toast('숨긴 레이어는 합칠 수 없어요. 먼저 보이게 해 주세요.'); return; }
  if (l.locked || b.locked) { toast('잠긴 레이어는 합칠 수 없어요. 잠금을 먼저 풀어 주세요.'); return; }
  return mergeLayers([b, l], b.name, '아래 레이어와 합치기');
}
// 글자·요소 레이어를 보이는 크기로 다시 구워요 (기록은 부른 쪽에서 한 번에)
const refold = (t, label) => (isText(t) ? retext(t.id, {}, label, true, true) : reEl(t.id, {}, label, { fold: true, quiet: true }));
// ---- 그림판에 맞추기 (8.x 자유 변형의 단추들): 가운데로, 다 보이게 맞추기, 꽉 채우기, 원래 크기. 돌린 레이어는 돌린 모양의 둘레로 재요 ----
function placeLayer(how) {
  const c = canvasOf(), ls = picked().filter(l => !l.locked); if (!c || !ls.length) return;
  for (const l of ls) {
    const m = mediaOf(l); if (!m) continue;
    if (how === 'natural') { l.rot = 0; l.scale = isText(l) ? l.scale / textScale(l) : isEl(l) ? 1 / (l.ek || 1) : 1; }
    else if (how !== 'center') { const a = (l.rot || 0) * Math.PI / 180, bw = Math.abs(m.w * Math.cos(a)) + Math.abs(m.h * Math.sin(a)), bh = Math.abs(m.w * Math.sin(a)) + Math.abs(m.h * Math.cos(a)); l.scale = clamp((how === 'fit' ? Math.min : Math.max)(c.w / bw, c.h / bh), 0.01, 50); }
    const s = layerSize(l); l.x = Math.round((c.w - s.w) / 2); l.y = Math.round((c.h - s.h) / 2);
  }
  const label = { center: '그림판 가운데로', fit: '그림판에 맞추기', fill: '그림판 채우기', natural: '원래 크기로' }[how], ts = how === 'fit' || how === 'fill' ? ls.filter(l => isText(l) || isEl(l)) : [];
  if (ts.length) pendRec(Promise.all(ts.map(t => refold(t, label))).then(() => commit(label))); else commit(label);   // 글자는 그 크기로 다시 구워 또렷하게 (기록은 하나로)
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
    else if (it.wu || it.wr) wholeMove(it, undo, redo, x => x.i, x => ({ i: x.i, s: it.s }));   // 쓰는 곳까지 뺀 일을 한꺼번에 되돌린(다시 한) 기록
    else if (marked(it)) continue;
    else { undo.push({ i, s: Math.max(it.s, it.rs || 0) }); redo.length = 0; }   // rs = 다시 하기로 살린 때 (그때가 그 일의 '한 때'예요)
  }
  return { undo, redo };
}
const snapCv = (i, id) => history.items[i].snap.canvases.find(x => x.id === id) || null;
const plainOf = (it, id) => it && !marked(it) && it.cv && it.cv.length === 1 && it.cv[0] === id;   // 그 그림판 하나만 바꾼 보통 기록 (그림판 하나만 바꾸기 putCanvas는 store.js에)
const areaOnly = i => { const A = areasOf(i); return !history.items[i].whole && A.length > 0 && !A.includes('image'); };   // 컷·영상 작업실에서만 보이는 일
// 기록째 옮기기: 보던 탭은 그대로 두고(그 탭이 남아 있으면), show를 주면 그 탭을 보여요 (지운 그림판을 살렸을 때 등)
function wholeJump(i, show) {
  const p0 = state.project, a = show || p0.activeCanvas, s = p0.sel;
  jump(i); const p = state.project, c = p.canvases.find(c => c.id === a); if (!c) return;
  const was = p.activeCanvas; p.activeCanvas = a;
  if (!c.layers.some(l => l.id === p.sel) || was !== a) p.sel = c.layers.some(l => l.id === s) ? s : null;
}
// 이미지 작업실에서 보이는 '그림판 밖의 것'(보관함·폴더·작업 이름)이 바뀌었는지
const outside = q => JSON.stringify([q.name, q.folders, q.media.filter(m => !m.hidden)]);
// 되돌리기 앞에 먼저 볼 것 (검토 줄: Enter로 확인 끝을 누르고 저절로 넘어간 바로 뒤의 Ctrl+Z는 그 그림판으로 돌아가서 확인 끝을 풀어요)
let undoPre = null; export const setUndoPre = f => { undoPre = f; };
function roomUndo(dir) {
  if (dir < 0 && undoPre && settings.get('room') === 'image' && !heldWhat().length) undoPre();
  const c = canvasOf(); if (settings.get('room') !== 'image' || !c) return false;
  nudgeDone(); if (heldSay()) return true;
  const H = history, top = H.items[H.at], S = cvStack(c.id), p = state.project;
  if (dir < 0) {
    // 후보 셋 가운데 가장 나중에 한 것을 되돌려요: 고른 곳 바꾸기, 방금 한 보관함 일이나 그림판 지우기, 이 그림판의 마지막 일
    const plain = H.at > 0 && !marked(top), gone = plain ? H.items[H.at - 1].snap.canvases.filter(x => !p.canvases.some(y => y.id === x.id)) : [];
    const whole = plain && (gone.length || top.whole || (!top.cv.length && !areasOf(H.at).length && outside(top.snap) !== outside(H.items[H.at - 1].snap))) ? Math.max(top.s, top.rs || 0) : 0;   // whole = 그림판·컷·장면에 걸친 보관함 일 (쓰는 곳에서도 빼기)
    // 이 그림판을 연 일은 그것이 정말 마지막에 한 일일 때만 되돌려요: 붓질 따위를 되돌린 뒤나 고른 곳을 되돌린 뒤에 Ctrl+Z를 더 눌러도
    // 함께 연 그림판들이 한꺼번에 닫히지 않게 (8.x처럼 '더 되돌릴 게 없어요')
    let e = S.undo[S.undo.length - 1]; if (e && !snapCv(e.i - 1, c.id) && (e.i !== H.at || H.at !== H.items.length - 1 || selRedoAt() > Math.max(top.s, top.rs || 0))) e = null;
    const sAt = selUndoAt(), best = Math.max(sAt, whole, e ? e.s : 0);
    if (!best) { toast('이 그림판에서는 더 되돌릴 게 없어요. ' + (plain && areaOnly(H.at) ? awayText(H.at, -1) : '다른 탭에서 한 일은 그 탭에서 되돌려요.')); return true; }
    if (best === sAt) { selUndo(); return true; }
    if (best === whole) { top.u = stamp(); wholeJump(H.at - 1, gone.length === 1 ? gone[0].id : null); return true; }   // u = 한 칸 뒤로 되돌린 때 (다시 하기 차례를 맞춰요)   // 지운 탭 하나면 그 탭을, 여럿이면(다른 그림판 모두 지우기) 보던 탭 그대로
    if (e.i === H.at && (plainOf(top, c.id) || !snapCv(e.i - 1, c.id))) {
      const opened = snapCv(e.i - 1, c.id) ? 0 : top.snap.canvases.filter(x => !H.items[H.at - 1].snap.canvases.some(y => y.id === x.id)).length;
      top.u = stamp(); wholeJump(H.at - 1);
      if (opened > 1) toast(`그림판 ${opened}개를 연 것을 되돌렸어요. 다시 하기(Ctrl+Shift+Z)로 다시 열려요.`);   // 여러 탭이 한꺼번에 닫혀 놀라지 않게
      return true;
    }   // 마지막 기록이 이 그림판 것: 기록에서 한 칸 뒤로
    // 다른 탭 일 너머의 이 그림판 일: 이 그림판만 되돌린 것을 기록해요 (앞서 한 칸씩 뒤로 간 일은 keepFuture가 먼저 다시 하기로 살려 둬요)
    if (H.items[e.i].whole) return wholeStep(e.i, -1);   // 쓰는 곳까지 뺀 일은 그림판·컷·장면을 한꺼번에 (못 하면 무엇부터 되돌릴지 알려요)
    const to = H.items[e.i - 1].snap, lab = H.items[e.i].label;
    keepFuture(); putCanvas(to, c.id); commit('되돌리기 · ' + lab, { cu: c.id }); return true;   // 한 칸씩 뒤로 간 일(다른 탭·컷·영상 것도)은 다시 하기로 남겨요
  }
  // 고른 곳 다시 하기는 그 뒤로 새로 한 일이 없을 때만 ('되돌리기 · …'·'다시 하기 · …' 기록은 새로 한 일이 아니에요)
  const last = H.items.findLast(it => !marked(it)) || {}, r = S.redo[S.redo.length - 1], sAt = sel.redo.length && selRedoAt() > (last.s || 0) ? selRedoAt() : 0;
  // 한 칸씩 뒤로 간 기록에 이 그림판 일이 있으면 그것이 먼저예요: 그 일은 '되돌리기 · …' 기록보다 나중에 한 일이라, 그걸 두고 앞의 것을 다시 하면 방금 되돌린 일이 사라져요
  const next = H.at < H.items.length - 1 ? H.items[H.at + 1] : null, away = !!next && areaOnly(H.at + 1), mine = !!(next && !away && (next.whole || (next.cv && (next.cv.includes(c.id) || !next.cv.length)))), rr = mine ? null : r;   // 보관함 일처럼 그림판 밖의 일도 먼저 (컷·영상에서만 한 일은 빼고)
  if (sAt && sAt > (rr ? rr.s : 0) && sAt > (next && next.u || 0)) { selRedo(); return true; }   // 되돌린 차례의 거꾸로: 고른 곳을 기록보다 나중에 되돌렸을 때만 고른 곳부터 (u = 그 기록을 되돌린 때)
  if (rr) {
    if (H.items[rr.i].whole) return wholeStep(rr.i, 1);
    const to = H.items[rr.i].snap, lab = H.items[rr.i].label; keepFuture(); putCanvas(to, c.id); commit('다시 하기 · ' + lab, { cr: c.id }); return true;   // 한 칸씩 뒤로 간 다른 곳의 일은 다시 하기로 남겨요
  }
  if (away && H.items.some((x, i) => i > H.at && (x.cv || []).includes(c.id)) && keepFuture()) return roomUndo(1);   // 컷·영상 일 너머에 이 그림판 일이 있으면 표시 기록으로 바꾼 뒤 그것부터
  if (away) { toast(awayText(H.at + 1, 1)); return true; }
  if (next) {   // 한 칸씩 뒤로 간 기록 (기록 패널이나 다른 작업실에서 되돌린 것도)
    const other = !next.whole && next.cv.length && !next.cv.includes(c.id) ? next.cv.find(id => snapCv(H.at + 1, id)) : null;
    next.rs = stamp(); wholeJump(H.at + 1, other); if (other) toast(`'${canvasOf().name}' 그림판에서 다시 했어요: ${next.label}`);
    return true;
  }
  toast('이 그림판에서는 다시 할 게 없어요.'); return true;
}
// 한 칸씩 뒤로 간 기록이 모두 그림판 하나씩만 바꾼 일이면, 다른 일에 잘려 나가지 않게 '되돌리기 · …' 기록으로 바꿔 둬요 (다시 하기로 살릴 수 있게).
// 다른 탭으로 넘어갈 때 불러요 (다른 탭에서 새로 한 일이 이 그림판의 다시 하기를 지우지 않게, 8.x처럼 그림마다 따로).
// 쓰는 곳까지 뺀 일·컷으로 돌려보내기·컷·영상 일이 있으면 그대로 둬요 (한 곳만 되돌린 것으로 적으면 컷·장면에 다시 해진 채 남아요). 하는 일은 store.js keepFuture
export function keepRedo() { keepFuture(false); }
setFutureBusy(() => !!view.live);   // 글자를 고치는 중이면 그대로 (기록째 옮기면 고치던 글자가 엉뚱한 곳에 들어가요)
function roomCan(dir) {
  const c = canvasOf(); if (settings.get('room') !== 'image' || !c) return null;
  if (dir < 0) return history.at > 0 || sel.undo.length > 0;
  return sel.redo.length > 0 || history.at < history.items.length - 1 || cvStack(c.id).redo.length > 0;
}
// 되돌리기·다시 하기로 그림판에서 빠진 그림(붓질 전후 그림 등)도 메모리에서 내려요 (큰 그림판에서 Ctrl+Z를 여러 번 눌러도 쌓이지 않게)
setRoomUndo({ run: dir => { const was = state.project.canvases.slice(), r = roomUndo(dir); if (r) freePics(was); return r; }, can: roomCan });

// ---- 화살표로 옮기기: 1px씩, Shift와 함께면 10px씩. 고르는 도구로 고른 곳이 있으면 고른 곳을 옮겨요. 잠깐 멈추면 한 번에 기록해요 ----
let nudgeT = 0, nudging = null, nudgeAt = null;   // nudgeAt = 옮기기 시작할 때의 마지막 기록
// 그사이 다른 일(붓질 등)이 기록됐으면 옮긴 것도 그 기록에 같이 들어갔으니, 빈 '레이어 옮기기' 기록을 또 남기지 않아요
function nudgeDone() { clearTimeout(nudgeT); const k = nudging; nudging = null; if (k === 'layer') { moveEnd(); if (history.items[history.at] === nudgeAt) commit('레이어 옮기기'); else emit(); } }
function nudge(dx, dy) {
  if (view.tool === 'crop') { const c = canvasOf(), C = cropOf(c), r = C.r; C.r = { ...r, x: clamp(r.x + dx, 0, c.w - r.w), y: clamp(r.y + dy, 0, c.h - r.h) }; draw(); tick(); return true; }   // 자르기: 남길 곳을 옮겨요
  const kind = toolOf().sel && sel.any ? 'sel' : 'layer', ls = picked().filter(l => !l.locked && l.visible);   // 함께 고른 레이어는 다 같이
  if (kind === 'layer' && !ls.length) return false;
  if (nudging && nudging !== kind) nudgeDone();
  if (!nudging) nudgeAt = history.items[history.at];
  if (kind === 'sel') selShift(dx, dy, nudging !== 'sel'); else { if (nudging !== 'layer') moveStart(ls.map(l => l.id)); ls.forEach(l => { l.x += dx; l.y += dy; }); drawSoon(); }   // 누르는 동안은 그림판만 (패널은 멈추면 기록하면서)
  nudging = kind; clearTimeout(nudgeT); nudgeT = setTimeout(nudgeDone, 400); return true;
}
// Esc: 스포이트 그만두기 → 고른 곳 풀기 → AI로 고르기 점 지우기 → 레이어 고르기 풀기 차례로
function escape() {
  if (view.pick) { view.pick = null; setCursor(); drawRing(); return true; }   // 스포이트 그만두기
  if (view.tool === 'crop' && lvOn) { levelEnd(); return true; }   // 수평 맞추기 끝내기 (자르기에서 시작했으면 자르기로)
  if (view.tool === 'crop') { cropQuit(); return true; }   // 자르기 그만두기
  if (sel.any) { selNone(); return true; }
  if (samPick) { samPick = null; return true; }
  if (state.project.sel) { pickLayer(null); return true; }
  return false;
}

// ---- 복사·잘라내기·붙여넣기 (8.x처럼): 고른 곳이 있으면 그 조각, 없으면 고른 레이어. 다른 탭(그림판)에 붙이면 같은 자리에 들어가요 ----
// 시스템 클립보드에는 표시 글만 남겨요: 그 뒤에 다른 곳에서 그림을 복사했으면 Ctrl+V가 그 그림을 넣어요
const CLIP_MARK = '[포테 스튜디오 레이어]';
let clip = null, markNext = false;
function copyNow(cutting) {
  const c = canvasOf(), l = layerOf(); if (!c) return;
  if (sel.any) clip = { pend: selPiece(c).then(async P => P && { kind: 'pix', blob: await toBlob(P.t), x: P.b.x, y: P.b.y, w: P.b.w, h: P.b.h, name: P.name, from: c.id }) };
  else if (l) { const ls = picked(), G = pickedGroup(), ids = new Set(ls.flatMap(x => [x.mediaId, x.maskId, x.el && x.el.mediaId]));   // 함께 고른 레이어 모두 (다 고른 묶음은 묶음째)
    clip = { pend: Promise.resolve({ kind: 'layer', ls: JSON.parse(JSON.stringify(ls)), grp: G ? { name: G.name, op: G.op } : null, media: state.project.media.filter(m => ids.has(m.id)).map(m => ({ ...m })), from: c.id }) }; }
  else return;
  markNext = true; setTimeout(() => { if (!markNext) return; markNext = false; try { navigator.clipboard.writeText(CLIP_MARK).catch(() => {}); } catch (_) { /* 표시를 못 남겨도 붙여넣기는 돼요 */ } });   // 메뉴로 불렀을 때
  if (!cutting) { toast(`${sel.any ? '고른 곳을' : pickedGroup() ? `'${pickedGroup().name}' 묶음을` : picked().length > 1 ? `레이어 ${picked().length}개를` : '레이어를'} 복사했어요. 다른 탭에 붙여 넣으면 같은 자리에 들어가요.`); return; }
  if (sel.any && !l) { toast('고른 곳을 복사했어요. 잘라 내려면 지울 레이어를 먼저 골라 주세요.'); return; }
  if (sel.any) return pendRec(clip.pend.then(() => selErase('고른 곳 잘라내기')));
  const ps = picked(); if (ps.some(x => x.locked)) { toast('잠긴 레이어예요.', 'err'); return; } c.layers = c.layers.filter(x => !ps.includes(x)); fixGroups(c); pickLayer(null); commit(ps.length > 1 ? `레이어 ${ps.length}개 잘라내기` : '레이어 잘라내기');
}
const pasteNow = rec(async () => {
  const x = clip && await clip.pend; if (!x) return;
  const p = state.project; let c = canvasOf();
  if (x.kind === 'pix') {
    if (!c) c = newCanvas('붙여넣기', x.w, x.h);
    const fits = x.x + x.w > 0 && x.y + x.h > 0 && x.x < c.w && x.y < c.h;   // 그림판 밖이면 가운데로
    await layerFromBlob(c, x.blob, x.name, { x: fits ? x.x : (c.w - x.w) / 2, y: fits ? x.y : (c.h - x.h) / 2, hidden: true }); commit('붙여넣기'); return;
  }
  const ns = [], moved = new Map();   // moved = 이 작업으로 옮겨 온 그림 (같은 그림을 쓰는 레이어끼리 한 번만)
  for (const l0 of x.ls || [x.l]) {
    const n = { ...JSON.parse(JSON.stringify(l0)), id: uid('l') }; delete n.group;
    for (const k of ['mediaId', 'maskId', 'elPic']) {   // 다른 작업에서 복사했으면 그림을 이 작업으로 옮겨 와요 (효과음 레이어의 원래 그림도)
      const o = k === 'elPic' ? n.el : n, kk = k === 'elPic' ? 'mediaId' : k, id = o && o[kk]; if (!id || p.media.some(m => m.id === id)) continue;
      if (moved.has(id)) { o[kk] = moved.get(id); if (k === 'mediaId' && n.elm === id) n.elm = o[kk]; continue; }
      const m = x.media.find(m => m.id === id), blob = m && await mediaBlob(id);
      if (!blob) { if (k === 'maskId') { delete n.maskId; continue; } if (k === 'elPic') { delete n.elm; continue; } toast('복사한 그림을 찾지 못했어요. 그 작업에서 그림이 지워졌을 수 있어요.', 'err'); return; }
      o[kk] = (await addMedia(new File([blob], m.name, { type: blob.type || 'image/png' }), null, { hidden: true })).id; moved.set(id, o[kk]); if (k === 'mediaId' && n.elm === id) n.elm = o[kk];   // 요소 레이어는 옮겨 온 그림으로도 계속 고쳐요
    }
    ns.push(n);
  }
  if (!c) {   // 그림판이 없으면 붙일 레이어들을 감싸는 크기로 만들어요
    const bx = ns.map(n => { const m = p.media.find(m => m.id === n.mediaId) || { w: 1, h: 1 }; return [n.x, n.y, n.x + m.w * n.scale, n.y + m.h * n.scale]; }), x0 = Math.min(...bx.map(b => b[0])), y0 = Math.min(...bx.map(b => b[1]));
    c = newCanvas(ns[0].name, Math.max(1, Math.round(Math.max(...bx.map(b => b[2])) - x0)), Math.max(1, Math.round(Math.max(...bx.map(b => b[3])) - y0))); ns.forEach(n => { n.x -= x0; n.y -= y0; });
  } else for (let k = 0; k < 50 && ns.some(n => c.layers.some(o => o.mediaId === n.mediaId && o.x === n.x && o.y === n.y)); k++) ns.forEach(n => { n.x += 20; n.y += 20; });   // 같은 자리에 똑같은 것이 있으면 비켜서 (또 붙이면 또 비켜서)
  // 묶음째 복사했으면 새 묶음으로 (다른 묶음 안이면 그 묶음 바로 위에). 아니면 고른 레이어의 묶음 안으로
  let cur = layerOf(); if (cur && !c.layers.includes(cur)) cur = null;
  if (x.grp) { const g = { id: uid('g'), name: x.grp.name + (x.from === c.id ? ' 복사' : ''), ...(x.grp.op != null ? { op: x.grp.op } : {}) }; (c.groups || (c.groups = [])).push(g); ns.forEach(n => { n.group = g.id; }); if (cur && cur.group) cur = members(c, cur.group).at(-1); }
  else if (cur && cur.group) ns.forEach(n => { n.group = cur.group; });
  c.layers.splice(cur ? c.layers.indexOf(cur) + 1 : c.layers.length, 0, ...ns); fixGroups(c);
  p.sel = ns[ns.length - 1].id; more = ns.length > 1 ? { anchor: p.sel, from: ns[0].id, ids: new Set(ns.map(n => n.id)) } : null;
  ns.forEach(n => { ensureBitmap(n.mediaId); if (n.maskId) ensureBitmap(n.maskId); });
  commit(x.grp ? `묶음 '${x.grp.name}' 붙여넣기` : ns.length > 1 ? `레이어 ${ns.length}개 붙여넣기` : '레이어 붙여넣기');
});

// ---- 명령 ----
const hasCanvas = () => !!canvasOf(), hasLayer = () => !!layerOf(), hasSel = () => !!canvasOf() && sel.any, inImage = () => settings.get('room') === 'image';
// 한 칸 위로·아래로 (함께 고른 레이어는 사이를 지키며 다 같이). 다 고른 묶음은 통째로, 옆의 묶음은 통째로 건너뛰고,
// 묶음 속 레이어는 묶음 안에서 움직이다가 끝에 닿으면 묶음 밖으로 나가요 (자리는 그대로)
function moveLayer(d) {
  const c = canvasOf(), ps = picked(), units = [], seen = new Set(); let n = 0, out = 0;
  for (const l of ps) { if (seen.has(l)) continue; const ms = members(c, l.group), whole = ms.length > 1 && ms.every(m => ps.includes(m)); (whole ? ms : [l]).forEach(m => seen.add(m)); units.push({ ls: whole ? ms : [l], whole }); }
  units.sort((a, b) => (c.layers.indexOf(b.ls[0]) - c.layers.indexOf(a.ls[0])) * d);   // 가는 쪽 끝의 것부터
  for (const u of units) {
    const L = c.layers, i0 = L.indexOf(u.ls[0]), i1 = L.indexOf(u.ls[u.ls.length - 1]), j = d > 0 ? i1 + 1 : i0 - 1, nb = L[j], g = u.whole ? null : u.ls[0].group;
    if (g && (!nb || nb.group !== g) && !(nb && ps.includes(nb))) { delete u.ls[0].group; n++; out++; continue; }   // 묶음 끝: 묶음 밖으로 (맨 위·맨 아래여도)
    if (!nb || ps.includes(nb)) continue;
    const span = nb.group && nb.group !== g ? members(c, nb.group) : [nb], rest = L.filter(x => !u.ls.includes(x));
    rest.splice(d > 0 ? rest.indexOf(span[span.length - 1]) + 1 : rest.indexOf(span[0]), 0, ...u.ls); c.layers = rest; n++;
  }
  if (n) { fixGroups(c); commit(out === n ? '묶음에서 빼기' : d > 0 ? '레이어 위로' : '레이어 아래로'); }
}
export function registerImageCmds() {
  // 그림 열기는 어느 작업실에서나 돼요 (이미지 작업실: 그림마다 새 탭, 그 밖: 보관함에만). 내보내기는 이미지 작업실 것이라 다른 작업실의 Ctrl+E와 겹치지 않아요
  addCmd({ id: 'file.open', get title() { return inImage() ? '그림 열기… (그림마다 새 그림판)' : '그림 열기… (보관함에 넣기)'; }, menu: '파일', keys: 'Ctrl+O', words: '불러오기 가져오기 import 탭 여러 장 보관함', run: () => pickFiles(false),
    showKeys: () => { const k = keysOf('file.open'), r = settings.get('room'); return k && cmds().some(o => o.id !== 'file.open' && roomOf(o) === r && keysOf(o.id) === k) ? '' : k; } });   // 이름도 작업실에 따라 하는 일대로. 메뉴의 키는 지금 작업실에서 정말 드는 것만 (컷 작업실의 Ctrl+O는 '그림 파일 열어 페이지에 놓기')
  addCmd({ id: 'file.openDir', title: '폴더째 열기… (그림마다 새 그림판)', menu: '파일', room: 'image', words: '폴더 불러오기 import 탭 여러 장', enabled: inImage, run: pickDir });
  addCmd({ id: 'file.place', title: '그림을 지금 그림판에 레이어로 넣기…', menu: '파일', room: 'image', words: '불러오기 가져오기 import 겹치기', enabled: inImage, run: () => pickFiles(true) });
  // 저장: 한 번 골라 둔 폴더에 원래 이름으로 바로 (같은 이름은 덮어써서 고친 것이 그 자리에 반영돼요). 내보내기는 다른 곳에 따로 만드는 사본이에요
  const SW = '저장 일괄 모두 덮어쓰기 save 바로 반영 고친 파일 폴더';
  addCmd({ id: 'file.saveChanged', title: '고친 그림판 모두 저장', menu: '파일', group: 'save', room: 'image', keys: 'Ctrl+S', words: SW, enabled: () => hasCanvas() && inImage(), run: saveChanged });
  addCmd({ id: 'file.saveCur', title: '지금 그림판 저장', menu: '파일', group: 'save', room: 'image', keys: 'Alt+S', words: SW + ' 한 장', enabled: () => hasCanvas() && inImage(), run: () => saveCanvases([canvasOf()]) });
  addCmd({ id: 'file.saveAll', title: '열린 그림판 모두 저장', menu: '파일', group: 'save', room: 'image', keys: 'Ctrl+Alt+S', words: SW + ' 전부 탭', enabled: () => hasCanvas() && inImage(), run: () => saveCanvases(state.project.canvases.slice()) });
  addCmd({ id: 'file.saveCfg', title: '그림 저장 설정… (저장할 곳·형식·NAI 정보)', menu: '파일', group: 'save', room: 'image', words: SW + ' 설정 저장할 곳 jpg webp 이름 번호 자동 nai 정보 메타', enabled: inImage, run: () => saveDialog(false) });
  watchSaves();
  addCmd({ id: 'file.export', title: '지금 그림판 바로 내보내기 (따로 한 장)', menu: '파일', group: 'out', room: 'image', keys: 'Ctrl+E', words: '저장 export png jpg 사본 다른 곳', enabled: () => hasCanvas() && inImage(), run: exportPng });
  addCmd({ id: 'file.exportDlg', title: '그림판 내보내기… (범위·형식·크기·NAI 정보)', menu: '파일', group: 'out', room: 'image', keys: 'Ctrl+Alt+E', words: '저장 export 모두 여러 장 폴더 zip jpg webp 2배 nai 정보 메타', enabled: () => hasCanvas() && inImage(), run: s => exportDialog(typeof s === 'string' ? s : undefined) });
  addCmd({ id: 'file.exportSet', title: '여러 크기·형식으로 내보내기…', menu: '파일', group: 'out', room: 'image', words: '묶음 jpg webp 저장 export', enabled: () => hasCanvas() && inImage(), run: exportSet });
  psdCmds(addCmd);   // file.exportPsd · file.openPsd
  const manyCv = () => inImage() && state.project.canvases.length > 1, cvHere = () => inImage() && hasCanvas();   // 그림판(탭) 다루기는 이미지 작업실에서만 (다른 작업실에서는 보이지 않는 탭이라서)
  addCmd({ id: 'canvas.next', title: '다음 그림판', menu: '보기', group: 'tab', room: 'image', keys: 'PageDown', words: '탭 넘기기 다음 그림', enabled: manyCv, run: () => stepCanvas(1) });
  addCmd({ id: 'canvas.prev', title: '앞 그림판', menu: '보기', group: 'tab', room: 'image', keys: 'PageUp', words: '탭 넘기기 이전 그림', enabled: manyCv, run: () => stepCanvas(-1) });
  addCmd({ id: 'canvas.nextTab', title: '', room: 'image', keys: 'Ctrl+Tab', enabled: manyCv, run: () => stepCanvas(1, true) });   // 설치판에서는 Ctrl+Tab으로도 (브라우저는 이 키를 먼저 가져가요)
  addCmd({ id: 'canvas.prevTab', title: '', room: 'image', keys: 'Ctrl+Shift+Tab', enabled: manyCv, run: () => stepCanvas(-1, true) });
  addCmd({ id: 'canvas.nextPg', title: '', room: 'image', keys: 'Ctrl+PageDown', enabled: manyCv, run: () => stepCanvas(1) });   // 설치판에서는 Ctrl+PageUp·PageDown도
  addCmd({ id: 'canvas.prevPg', title: '', room: 'image', keys: 'Ctrl+PageUp', enabled: manyCv, run: () => stepCanvas(-1) });
  addCmd({ id: 'canvas.rename', title: '그림판 이름 바꾸기…', menu: '파일', group: 'canvas', room: 'image', words: '탭 이름', enabled: cvHere, run: renameCanvas });
  addCmd({ id: 'canvas.dup', title: '그림판 복제', menu: '파일', group: 'canvas', room: 'image', words: '탭 복사', enabled: cvHere, run: dupCanvas });
  addCmd({ id: 'canvas.close', title: '그림판 닫기', menu: '파일', group: 'canvas', room: 'image', words: '탭 닫기 지우기', enabled: cvHere, run: () => closeCanvas(canvasOf()) });
  addCmd({ id: 'canvas.closeOthers', title: '다른 그림판 모두 닫기', menu: '파일', group: 'canvas', room: 'image', words: '탭 닫기 나머지 지우기', enabled: manyCv, run: closeOthers });
  // 그림 한 장에 바로 얹기 (8.x 이미지 편집처럼): 말풍선·효과음·도형·카메라 틀. 컷 작업실의 그리기와 내 모양을 같이 써요. 레이어 메뉴 맨 위에 (긴 메뉴에서 찾기 쉽게)
  const elOk = () => inImage() && hasCanvas();
  const at0 = a => (a && typeof a.x === 'number' ? a : null);
  addCmd({ id: 'layer.addBubble', title: '말풍선 넣기', menu: '레이어', group: 'el', keys: 'Ctrl+B', words: '대사 말풍선 bubble 만화 넣기 추가', enabled: elOk, run: a => addBubble(at0(a)) });
  addCmd({ id: 'layer.bubbleMenu', title: '말풍선 종류 골라 넣기…', menu: '레이어', group: 'el', words: '대사 생각 외침 해설 속삭임 충격 내 모양 말풍선', enabled: elOk, run: () => bubbleMenu(...menuXY()) });
  addCmd({ id: 'layer.sfxMenu', title: '효과음 넣기…', menu: '레이어', group: 'el', words: 'sfx 효과음 쾅 두근 의성어 의태어', enabled: elOk, run: () => sfxMenu(...menuXY()) });
  addCmd({ id: 'layer.addAdj', title: '보정 레이어 넣기 (아래 전체를 보정)', menu: '레이어', group: 'el', words: '조정 레이어 adjustment 보정 위에 전체 밝기 색', enabled: () => inImage() && hasCanvas(), run: addAdjLayer });
  addCmd({ id: 'layer.shapeMenu', title: '도형 넣기… (별·하트·폭발·둥근 네모)', menu: '레이어', group: 'el', words: '도형 별 하트 폭발 터짐 네모 동그라미 세모 마름모 화살표 색 화면 검은 화면 집중선', enabled: elOk, run: () => shapeMenu(...menuXY()) });
  addCmd({ id: 'layer.frameMenu', title: '카메라 틀 넣기… (REC·VHS·CCTV)', menu: '레이어', group: 'el', words: '카메라 템플릿 뷰파인더 녹화 rec vhs cctv 감시 레터박스 영화 필름 틀', enabled: elOk, run: () => frameMenu(...menuXY()) });
  // 대사 번역·다듬기 (8.x 이미지 편집처럼): 고른 말풍선·글자, 고른 것이 없으면 이 그림판의 대사 모두를 제미나이로
  addCmd({ id: 'layer.aiText', get title() { return txLayers().all ? 'AI로 번역·다듬기… (이 그림판의 대사 모두)' : 'AI로 번역·다듬기… (고른 말풍선·글자)'; }, menu: '레이어', group: 'el', room: 'image', keys: 'Alt+T', words: '번역 다듬기 대사 말풍선 글자 짧게 반말 존댓말 translate polish 제미나이 페이지 번역', enabled: () => elOk() && txLayers().ls.length > 0, run: aiTextLayers });
  addCmd({ id: 'canvas.toCut', title: '이 그림판을 컷 페이지로 열기', menu: '레이어', group: 'el', room: 'image', words: '컷 작업실 페이지 만화 보내기 넘기기', enabled: elOk, run: toCutPage });
  addCmd({ id: 'layer.toAll', title: '이 레이어를 다른 그림판 모두에 넣기', menu: '레이어', group: 'share', words: '서명 워터마크 복사 같은 자리 모든 그림 탭', enabled: () => hasLayer() && state.project.canvases.length > 1, run: () => toCanvases('all') });
  addCmd({ id: 'layer.toFolder', title: '이 레이어를 같은 폴더 그림판에 넣기', menu: '레이어', group: 'share', words: '서명 워터마크 복사 같은 자리 폴더', enabled: () => hasLayer() && sameFolder().length > 1, run: () => toCanvases('fold') });
  TOOLS.forEach(t => addCmd({ id: 'tool.' + t.id, title: t.title + ' 도구', menu: '도구', group: t.sel ? 'sel' : t.id === 'move' || t.id === 'crop' ? 'move' : 'view', keys: t.key, checked: () => shownTool() === t.id, run: () => {
    if (t.id === 'crop' && view.tool !== 'crop') cropPrev = view.tool;
    if (t.id === 'eyedrop') view.eyeFor = ['brush', 'shape', 'text'].includes(view.tool) ? view.tool : (view.tool === 'cover' && paintOpt().cover === 'white') || view.tool === 'cfill' ? 'cover' : view.eyeFor || 'brush';
    // 가리기 붓·고치기 붓: 각자 마지막에 쓴 방식으로
    const o = paintOpt();
    if (t.id === 'fix' && !isFixMode(o.cover)) setPaint('cover', o.fixMode && isFixMode(o.fixMode) ? o.fixMode : 'heal');
    if (t.id === 'cover' && isFixMode(o.cover)) setPaint('cover', HIDE_MODES.includes(o.hideMode) ? o.hideMode : 'white');
    view.tool = t.as || t.id; view.pick = null; emit();
    if (t.id === 'cover') coachCover();
  } }));   // 도구를 바꾸면 기다리던 스포이트도 그만둬요
  // 자르기 도구에서 (위쪽 줄의 단추와 같아요): Enter = 자르기, Esc = 그만두기
  const cropping = () => inImage() && hasCanvas() && view.tool === 'crop';
  addCmd({ id: 'crop.apply', title: '자르기 (남길 곳만 남기기)', menu: '도구', group: 'crop', room: 'image', words: '크롭 crop 비율 4:5 1:1 인스타', enabled: cropping, run: () => cropApply(false) });
  addCmd({ id: 'crop.all', title: '열린 그림판 모두 같은 자리로 자르기', menu: '도구', group: 'crop', room: 'image', words: '크롭 crop 모두 여러 장 탭', enabled: () => cropping() && state.project.canvases.length > 1, run: () => cropApply(true) });
  addCmd({ id: 'canvas.level', title: '수평 맞추기 (선을 그어 기울기 바로잡기)', menu: '레이어', group: 'canvas', room: 'image', keys: 'Shift+C', words: '수평 기울기 똑바로 회전 돌리기 straighten 지평선 바닥 삐뚤', enabled: cvHere, run: levelStart });
  addCmd({ id: 'canvas.level0', title: '수평 맞추기 되돌리기 (처음 각도로)', menu: '레이어', group: 'canvas', room: 'image', words: '수평 기울기 처음대로', enabled: () => cvHere() && !!lvNow(canvasOf()), run: () => levelTo(0) });
  addCmd({ id: 'canvas.levelDone', title: '수평 맞추기 끝내기', room: 'image', enabled: () => cropping() && lvOn, run: levelEnd });
  addCmd({ id: 'crop.quit', title: '자르기 그만두기', menu: '도구', group: 'crop', room: 'image', words: '크롭 취소', enabled: cropping, run: cropQuit });
  addCmd({ id: 'sel.all', title: '모두 고르기', menu: '고르기', keys: 'Ctrl+A', enabled: hasCanvas, run: () => { selFor(canvasOf()); selAll(); } });
  addCmd({ id: 'sel.none', title: '고르기 풀기', menu: '고르기', keys: 'Ctrl+D', enabled: hasSel, run: selNone });
  addCmd({ id: 'sel.invert', title: '반대로 고르기', menu: '고르기', keys: 'Ctrl+I', words: '반전', enabled: hasSel, run: selInvert });
  selCmds();   // 넓히기·좁히기·번지게(px를 정해요), 테두리 선 긋기, 고른 곳 저장·불러오기 (selmore.js)
  addCmd({ id: 'sel.toLayer', title: '고른 곳을 새 레이어로', menu: '고르기', group: 'do', keys: 'Ctrl+Shift+J', words: '복사 오려 누끼', enabled: hasSel, run: selToLayer });
  addCmd({ id: 'sel.erase', title: '고른 곳 지우기', menu: '고르기', group: 'do', keys: 'Backspace', enabled: () => hasSel() && hasLayer(), run: () => selErase() });
  // 고른 곳이 있을 때 Delete도 고른 곳만 지워요 (레이어가 통째로 지워지지 않게). 고른 곳이 없으면 아래 '레이어 지우기'가 받아요
  addCmd({ id: 'sel.eraseKey', title: '', keys: 'Delete', enabled: hasSel, run: () => selErase() });
  addCmd({ id: 'layer.copy', title: '복사 (고른 곳이나 레이어)', menu: '레이어', group: 'clip', keys: 'Ctrl+C', words: '카피 copy 클립보드', enabled: () => hasSel() || hasLayer(), run: () => copyNow(false) });
  addCmd({ id: 'layer.cut', title: '잘라내기 (고른 곳이나 레이어)', menu: '레이어', group: 'clip', keys: 'Ctrl+X', words: '오려 cut 클립보드', enabled: () => hasSel() || hasLayer(), run: () => copyNow(true) });
  addCmd({ id: 'layer.paste', title: '붙여넣기', menu: '레이어', group: 'clip', keys: 'Ctrl+V', words: 'paste 클립보드', enabled: () => !!clip, run: pasteNow });
  addCmd({ id: 'edit.redoY', title: '', keys: 'Ctrl+Y', enabled: canRedo, run: redo });   // 8.x처럼 Ctrl+Y로도 다시 하기
  const lineCmd = (id, title, make) => addCmd({ id, title, menu: '보기', group: 'guide', room: 'image', words: '가이드 guide 정렬', enabled: hasCanvas, run: () => { const c = canvasOf(), L = c.lines || { v: [], h: [] }, n = make(c); c.lines = { v: [...new Set([...(L.v || []), ...n.v])], h: [...new Set([...(L.h || []), ...n.h])] }; settings.set('guides', true); commit(title); } });
  lineCmd('view.guideCenter', '가운데 안내선 넣기', c => ({ v: [Math.round(c.w / 2)], h: [Math.round(c.h / 2)] }));
  lineCmd('view.guideThirds', '삼등분 안내선 넣기', c => ({ v: [Math.round(c.w / 3), Math.round(c.w * 2 / 3)], h: [Math.round(c.h / 3), Math.round(c.h * 2 / 3)] }));
  addCmd({ id: 'view.guideAt', title: '안내선을 자리 정해 넣기…', menu: '보기', group: 'guide', room: 'image', enabled: hasCanvas, run: async () => { const { askText } = await import('../ui/overlay.js'), t = await askText('안내선 자리 (예: 세로 300, 가로 120)', '세로 ', '넣기'); if (!t) return; const c = canvasOf(), L = c.lines || { v: [], h: [] }, v = [...(L.v || [])], hh = [...(L.h || [])]; for (const m of t.matchAll(/(세로|가로)\s*(-?\d+)/g)) (m[1] === '세로' ? v : hh).push(+m[2]); c.lines = { v: [...new Set(v)], h: [...new Set(hh)] }; settings.set('guides', true); commit('안내선 넣기'); } });
  addCmd({ id: 'view.guideShow', title: '안내선 보이기', menu: '보기', group: 'guide', checked: () => settings.get('guides') !== false, enabled: hasCanvas, run: () => { settings.set('guides', settings.get('guides') === false); draw(); } });
  addCmd({ id: 'view.guideClear', title: '안내선 모두 지우기', menu: '보기', group: 'guide', room: 'image', enabled: () => !!(canvasOf() && canvasOf().lines), run: () => { delete canvasOf().lines; commit('안내선 지우기'); } });
  addCmd({ id: 'view.rulers', title: '자 보이기', menu: '보기', group: 'guide', words: '눈금 ruler', checked: () => !!settings.get('rulers'), run: () => { settings.set('rulers', !settings.get('rulers')); draw(); } });
  addCmd({ id: 'view.fit', title: '화면에 맞추기', menu: '보기', keys: 'Ctrl+0', enabled: hasCanvas, run: fit });
  addCmd({ id: 'view.100', title: '실제 크기 (100%)', menu: '보기', keys: 'Ctrl+1', enabled: hasCanvas, run: () => zoomAt(1 / view.zoom) });
  addCmd({ id: 'view.in', title: '확대', menu: '보기', keys: 'Ctrl+=', enabled: hasCanvas, run: () => zoomAt(1.25) });
  addCmd({ id: 'view.out', title: '축소', menu: '보기', keys: 'Ctrl+-', enabled: hasCanvas, run: () => zoomAt(0.8) });
  addCmd({ id: 'file.openNew', title: '', room: 'image', run: () => pickFiles(false) });   // 예전 '새 그림판으로 열기': 이제 그림 열기가 그렇게 해요 (바꿔 둔 단축키가 그대로 듣게 남겨요)
  // 그림판 전체를 90도 돌리기: 그림판 크기를 바꾸고 레이어들을 그 자리에 맞게 옮겨 돌려요
  const turn = dir => { const c = canvasOf(), W = c.w, H = c.h; c.layers.forEach(l => { const s = layerSize(l), cx = l.x + s.w / 2, cy = l.y + s.h / 2, nx = dir > 0 ? H - cy : cy, ny = dir > 0 ? cx : W - cx; l.rot = (((l.rot || 0) + 90 * dir) % 360 + 360) % 360; l.x = Math.round(nx - s.w / 2); l.y = Math.round(ny - s.h / 2); }); c.w = H; c.h = W; delete c.lines; selNone(); commit(dir > 0 ? '그림판 오른쪽으로 돌리기' : '그림판 왼쪽으로 돌리기'); fit(); };
  addCmd({ id: 'canvas.size', title: '그림 크기 바꾸기… (레이어도 같이)', menu: '레이어', group: 'canvas', room: 'image', keys: 'Ctrl+Alt+I', words: '크기 리사이즈 resize 줄이기 키우기 1080 1920 절반 2배 해상도 이미지 크기', enabled: cvHere, run: () => sizeDialog('img') });
  addCmd({ id: 'canvas.extend', title: '그림판 크기 바꾸기… (여백 붙이기·잘라내기)', menu: '레이어', group: 'canvas', room: 'image', keys: 'Ctrl+Alt+C', words: '캔버스 크기 여백 비율 1:1 4:5 9:16 정사각형 바탕색 canvas 넓히기', enabled: cvHere, run: () => sizeDialog('cv') });
  // ---- 여느 그림 편집기에 다 있는 기본 기능 ----
  // 새 빈 레이어: 고른 레이어 바로 위에 투명한 그리기 레이어를 만들어요. 붓·채우기·가리기 붓은 고른 그리기 레이어에 그려요
  addCmd({ id: 'layer.new', title: '새 빈 레이어', menu: '레이어', group: 'el', room: 'image', keys: 'Alt+Shift+N', words: '레이어 추가 만들기 투명 new layer 빈 그리기', enabled: () => inImage() && hasCanvas(), run: () => {
    const c = canvasOf(), cur = layerOf(), t = mkCv(c.w, c.h), n = c.layers.filter(l => /^레이어 \d+$/.test(l.name || '')).length + 1;
    const m = addMediaFast(t, '레이어.png', { hidden: true }), l = addLayer(c, m); l.x = 0; l.y = 0; l.scale = 1; l.name = '레이어 ' + n; l.paint = true;
    if (cur && c.layers.includes(cur)) { c.layers.splice(c.layers.indexOf(l), 1); c.layers.splice(c.layers.indexOf(cur) + 1, 0, l); if (cur.group) l.group = cur.group; }
    state.project.sel = l.id; commit('새 빈 레이어');
  } });
  // 새 빈 그림판: 크기와 바탕을 정해 빈 그림판(탭)을 만들어요
  addCmd({ id: 'layer.newApp', title: '', room: 'image', keys: 'Ctrl+Shift+N', enabled: () => inImage() && hasCanvas(), run: () => run('layer.new') });   // 설치판에서는 포토샵처럼 Ctrl+Shift+N으로도 (브라우저는 이 키를 먼저 가져가요)
  addCmd({ id: 'canvas.new', title: '새 빈 그림판…', menu: '파일', group: 'canvas', room: 'image', keys: 'Alt+N', words: '새로 만들기 빈 캔버스 new 흰 바탕 투명 도화지', enabled: inImage, run: () => {
    const last = settings.get('newCanvas') || {}, cur = canvasOf(), W = h('input.num', { type: 'number', min: 16, max: 8192, value: last.w || (cur ? cur.w : 1024), 'aria-label': '폭' }), H = h('input.num', { type: 'number', min: 16, max: 8192, value: last.h || (cur ? cur.h : 1024), 'aria-label': '높이' });
    const bg = h('select.text', { 'aria-label': '바탕' }, [['white', '흰색'], ['clear', '투명'], ['black', '검은색'], ['color', '지금 색 (붓 색)']].map(([v, t]) => h('option', { value: v, selected: (last.bg || 'white') === v }, t)));
    const sizes = [['정사각형 1024', 1024, 1024], ['세로 832 × 1216', 832, 1216], ['가로 1216 × 832', 1216, 832], ['가로 1920 × 1080', 1920, 1080], ['세로 1080 × 1920', 1080, 1920], ...(cur ? [['지금 그림판과 같게', cur.w, cur.h]] : [])];
    dialog({ title: '새 빈 그림판', body: h('div.vid-form', null,
      h('label.field', null, h('span.field-name', null, '크기'), W, h('span', null, '×'), H),
      h('div.btn-row', { style: 'flex-wrap:wrap' }, sizes.map(([t, w, hh]) => h('button.btn.small', { type: 'button', onclick: () => { W.value = w; H.value = hh; } }, t))),
      h('label.field', null, h('span.field-name', null, '바탕'), bg)),
      buttons: [{ label: '취소' }, { label: '만들기', primary: true, run: () => {
        const w = clamp(Math.round(+W.value) || 1024, 16, 8192), hh = clamp(Math.round(+H.value) || 1024, 16, 8192); settings.set('newCanvas', { w, h: hh, bg: bg.value });
        keepRedo(state.project.activeCanvas);
        const n = state.project.canvases.filter(x => /^새 그림판/.test(x.name)).length + 1, c = newCanvas('새 그림판' + (n > 1 ? ' ' + n : ''), w, hh), t = mkCv(w, hh);
        if (bg.value !== 'clear') { const g = t.getContext('2d'); g.fillStyle = bg.value === 'white' ? '#ffffff' : bg.value === 'black' ? '#000000' : (paintOpt().color || '#ffffff'); g.fillRect(0, 0, w, hh); }
        const m = addMediaFast(t, bg.value === 'clear' ? '레이어.png' : '바탕.png', { hidden: true }), l = addLayer(c, m); l.x = 0; l.y = 0; l.scale = 1;
        if (bg.value === 'clear') { l.name = '레이어 1'; l.paint = true; } else {
          l.name = '바탕'; const t2 = mkCv(w, hh), m2 = addMediaFast(t2, '레이어.png', { hidden: true }), l2 = addLayer(c, m2); l2.x = 0; l2.y = 0; l2.scale = 1; l2.name = '레이어 1'; l2.paint = true;   // 바탕 위에 바로 그릴 빈 레이어도 함께
        }
        commit('새 빈 그림판'); fit();
      } }] });
  } });
  // 그림판 전체 뒤집기: 레이어마다 자리를 거울처럼 옮기고 뒤집어요. 글자·말풍선·틀은 읽을 수 있게 자리만 옮겨요
  const flipAll = ax => { const c = canvasOf(); for (const l of c.layers) { const s = layerSize(l); if (ax === 'x') l.x = Math.round(c.w - l.x - s.w); else l.y = Math.round(c.h - l.y - s.h); l.rot = ((-(l.rot || 0)) % 360 + 360) % 360; if (!isText(l) && !isEl(l)) { if (ax === 'x') l.flipX = !l.flipX; else l.flipY = !l.flipY; } }
    if (c.lines) { if (ax === 'x' && c.lines.v) c.lines.v = c.lines.v.map(x => c.w - x); if (ax === 'y' && c.lines.h) c.lines.h = c.lines.h.map(y => c.h - y); }
    selNone(); commit(ax === 'x' ? '그림판 좌우로 뒤집기' : '그림판 위아래로 뒤집기'); };
  addCmd({ id: 'canvas.flipX', title: '그림판 전체를 좌우로 뒤집기', menu: '레이어', group: 'canvas', room: 'image', words: '반전 flip 거울 캔버스 좌우 대칭', enabled: hasCanvas, run: () => flipAll('x') });
  addCmd({ id: 'canvas.flipY', title: '그림판 전체를 위아래로 뒤집기', menu: '레이어', group: 'canvas', room: 'image', words: '반전 flip 거울 캔버스 상하', enabled: hasCanvas, run: () => flipAll('y') });
  // 맨 위로·맨 아래로: 함께 고른 레이어는 차례 그대로. 묶음 속 레이어 하나만 보내면 묶음에서 빠져요
  const toEnd = d => { const c = canvasOf(), ps = picked().slice().sort((a, b) => c.layers.indexOf(a) - c.layers.indexOf(b)); if (!ps.length) return; const before = c.layers.map(l => l.id).join();
    for (const l of ps) if (l.group && !members(c, l.group).every(m => ps.includes(m))) delete l.group;
    const rest = c.layers.filter(l => !ps.includes(l)); c.layers = d > 0 ? [...rest, ...ps] : [...ps, ...rest];
    if (c.layers.map(l => l.id).join() !== before) { fixGroups(c); commit(d > 0 ? '레이어 맨 위로' : '레이어 맨 아래로'); } };
  addCmd({ id: 'layer.top', title: '레이어 맨 위로', menu: '레이어', keys: 'Ctrl+Shift+]', words: '맨 앞으로 순서', enabled: hasLayer, run: () => toEnd(1) });
  addCmd({ id: 'layer.bottom', title: '레이어 맨 아래로', menu: '레이어', keys: 'Ctrl+Shift+[', words: '맨 뒤로 순서', enabled: hasLayer, run: () => toEnd(-1) });
  // 지금 색으로 채우기: 고른 곳이 있으면 그곳만, 없으면 그림판 전체를 고른 그리기 레이어(없으면 새 레이어)에 채워요
  addCmd({ id: 'layer.fillColor', title: '지금 색으로 채우기 (고른 곳, 없으면 전체)', menu: '레이어', group: 'el', room: 'image', keys: 'Alt+Backspace', words: '색 채우기 fill 페인트 칠하기 전경색', enabled: () => inImage() && hasCanvas(), run: () => fillAll(canvasOf(), sel.any ? sel.cv : null) });
  addCmd({ id: 'canvas.turnR', title: '그림판을 오른쪽으로 90도 돌리기', menu: '레이어', group: 'canvas', room: 'image', words: '회전 rotate', enabled: hasCanvas, run: () => turn(1) });
  addCmd({ id: 'canvas.turnL', title: '그림판을 왼쪽으로 90도 돌리기', menu: '레이어', group: 'canvas', room: 'image', words: '회전 rotate', enabled: hasCanvas, run: () => turn(-1) });
  addCmd({ id: 'layer.flipX', title: '레이어 좌우로 뒤집기', menu: '레이어', group: 'flip', words: '반전 flip', enabled: hasLayer, run: () => { const l = layerOf(); if (flipEl(l, 'x')) return; l.flipX = !l.flipX; commit('좌우로 뒤집기'); } });   // 말풍선은 꼬리만 반대쪽으로
  addCmd({ id: 'layer.flipY', title: '레이어 위아래로 뒤집기', menu: '레이어', group: 'flip', words: '반전 flip', enabled: hasLayer, run: () => { const l = layerOf(); if (flipEl(l, 'y')) return; l.flipY = !l.flipY; commit('위아래로 뒤집기'); } });
  addCmd({ id: 'layer.rot90', title: '레이어 90도 돌리기', menu: '레이어', group: 'flip', enabled: hasLayer, run: () => { const l = layerOf(); l.rot = ((l.rot || 0) + 90) % 360; commit('90도 돌리기'); } });
  addCmd({ id: 'sel.crop', title: '고른 곳으로 그림판 자르기', menu: '고르기', group: 'fx', words: '크롭 crop 잘라내기', enabled: hasSel, run: cropToSel });
  addCmd({ id: 'sel.blur', title: '고른 곳 흐리게', menu: '고르기', group: 'fx', enabled: hasSel, run: () => selEffect('blur') });
  addCmd({ id: 'sel.mosaic', title: '고른 곳 모자이크', menu: '고르기', group: 'fx', enabled: hasSel, run: () => selEffect('mosaic') });
  addCmd({ id: 'sel.fill', title: '고른 곳 색 채우기…', menu: '고르기', group: 'fx', enabled: hasSel, run: () => { const i = h('input', { type: 'color', value: settings.get('fillColor') || '#ffffff', 'aria-label': '채울 색' }); dialog({ title: '고른 곳 색 채우기', body: h('div.vid-form', null, h('label.field', null, h('span.field-name', null, '색'), i), h('p.dlg-text', null, '고른 곳을 이 색으로 채운 조각을 새 레이어로 올려요.')), buttons: [{ label: '취소' }, { label: '채우기', primary: true, run: () => { settings.set('fillColor', i.value); selEffect('fill', i.value); } }] }); } });
  addCmd({ id: 'layer.dup', title: '레이어 복제', menu: '레이어', keys: 'Ctrl+J', enabled: hasLayer, run: () => {   // 함께 고른 레이어는 다 같이, 각자 바로 위에. 다 고른 묶음은 새 묶음으로 그 묶음 바로 위에
    const c = canvasOf(), ps = picked(), G = pickedGroup(), cp = l => ({ ...JSON.parse(JSON.stringify(l)), id: uid('l'), name: l.name + ' 복사', x: l.x + 20, y: l.y + 20 });
    let made;
    if (G) { const g = { ...G, id: uid('g'), name: G.name + ' 복사' }; c.groups.push(g); made = ps.map(l => ({ ...cp(l), group: g.id })); c.layers.splice(c.layers.indexOf(ps[ps.length - 1]) + 1, 0, ...made); }
    else made = ps.map(l => { const n = cp(l); c.layers.splice(c.layers.indexOf(l) + 1, 0, n); return n; });
    fixGroups(c); state.project.sel = made[made.length - 1].id; more = made.length > 1 ? { anchor: state.project.sel, from: made[0].id, ids: new Set(made.map(n => n.id)) } : null; commit(G ? `묶음 '${G.name}' 복제` : made.length > 1 ? `레이어 ${made.length}개 복제` : '레이어 복제'); } });
  addCmd({ id: 'layer.group', title: '레이어 묶기', menu: '레이어', group: 'grp', keys: 'Ctrl+G', words: '묶음 그룹 group 폴더 모으기', enabled: () => inImage() && hasLayer() && !pickedGroup(), run: groupLayers });
  addCmd({ id: 'layer.ungroup', title: '묶음 풀기', menu: '레이어', group: 'grp', keys: 'Ctrl+Shift+G', words: '묶음 그룹 해제 ungroup', enabled: () => inImage() && picked().some(l => l.group), run: ungroup });
  addCmd({ id: 'layer.pickGroup', title: '묶음 전체 고르기', menu: '레이어', group: 'grp', words: '묶음 그룹 고르기 선택', enabled: () => inImage() && !!grpOf(canvasOf(), layerOf()) && !pickedGroup(), run: () => pickGroup(layerOf().group, 'one', layerOf().id) });
  addCmd({ id: 'layer.renameGroup', title: '묶음 이름 바꾸기…', menu: '레이어', group: 'grp', words: '묶음 그룹 이름', enabled: () => inImage() && !!grpOf(canvasOf(), layerOf()), run: () => renameGroup(grpOf(canvasOf(), layerOf())) });
  addCmd({ id: 'layer.up', title: '레이어 위로', menu: '레이어', keys: 'Ctrl+]', enabled: hasLayer, run: () => moveLayer(1) });
  addCmd({ id: 'layer.down', title: '레이어 아래로', menu: '레이어', keys: 'Ctrl+[', enabled: hasLayer, run: () => moveLayer(-1) });
  addCmd({ id: 'layer.maskKeep', title: '고른 곳만 보이기 (가림막)', menu: '레이어', group: 'mask', words: '마스크 mask 가리기', enabled: () => hasLayer() && sel.any, run: () => maskFromSel(false) });
  addCmd({ id: 'layer.maskHide', title: '고른 곳 가리기 (가림막)', menu: '레이어', group: 'mask', words: '마스크 mask 숨기기', enabled: () => hasLayer() && sel.any, run: () => maskFromSel(true) });
  addCmd({ id: 'layer.maskOff', title: '가림막 없애기', menu: '레이어', group: 'mask', enabled: () => !!(layerOf() && layerOf().maskId), run: () => { delete layerOf().maskId; commit('가림막 없애기'); } });
  addCmd({ id: 'layer.resetAdj', title: '보정 처음으로', menu: '레이어', group: 'adj', enabled: () => !!(layerOf() && layerOf().adj), run: () => { delete layerOf().adj; commit('보정 처음으로'); } });
  // 보정 도우미: 레이어를 골랐으면 그 레이어(함께 고른 것까지), 아무것도 안 골랐으면 그림판 전체 보정에 해요
  const adjOk = () => inImage() && adjTargets().length > 0, hasAdj = () => adjOk() && !!adjTargets()[0].adj;
  addCmd({ id: 'layer.autoAdj', title: '자동 보정', menu: '레이어', group: 'adj', words: '레벨 자동 밝기 대비 맞추기 auto level', enabled: adjOk, run: autoAdj });
  addCmd({ id: 'layer.adjLooks', title: '보정 프리셋…', menu: '레이어', group: 'adj', words: '필터 색감 룩 look preset 영화 필름 빈티지 따뜻하게 흑백', enabled: adjOk, run: () => {
    const r = cv ? cv.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 3, width: 0 }, mine = myAdjLooks();
    showMenu([{ head: '보정 프리셋' }, ...ADJ_LOOKS.map(([n, a]) => ({ label: n, run: () => applyLook(a, n) })), ...(mine.length ? ['-', { head: '내 프리셋' }, ...mine.map(x => ({ label: x.name, run: () => applyLook(x.v, x.name) }))] : []), '-', { label: '지금 보정을 프리셋으로 저장…', run: saveLook }], r.left + r.width / 2 - 90, r.top + 40);
  } });
  addCmd({ id: 'layer.adjSave', title: '지금 보정을 프리셋으로 저장…', menu: '레이어', group: 'adj', words: '내 프리셋 저장 look preset', enabled: hasAdj, run: saveLook });
  addCmd({ id: 'layer.copyAdj', title: '보정 복사', menu: '레이어', group: 'adj', words: '보정 값 복사 색감 copy', enabled: hasAdj, run: copyAdj });
  addCmd({ id: 'layer.pasteAdj', title: '보정 붙여넣기', menu: '레이어', group: 'adj', words: '보정 값 붙여넣기 색감 paste', enabled: () => adjOk() && !!adjClip, run: pasteAdj });
  addCmd({ id: 'layer.adjToAll', title: '이 보정을 다른 그림판 모두에', menu: '레이어', group: 'adj', words: '같은 보정 모든 그림 탭 색감 맞추기 일괄', enabled: () => hasAdj() && state.project.canvases.length > 1, run: () => adjToCanvases('all') });
  addCmd({ id: 'layer.adjToFolder', title: '이 보정을 같은 폴더 그림판에', menu: '레이어', group: 'adj', words: '같은 보정 폴더 색감 맞추기 일괄', enabled: () => hasAdj() && sameFolder().length > 1 && sameFolder().length < state.project.canvases.length, run: () => adjToCanvases('fold') });
  // 고급 보정 (8.x처럼): 필터 파일(.cube), 다른 그림 색에 맞추기. 색깔별·레벨·채널 곡선·효과는 속성 탭의 보정 칸에서 바꿔요
  addCmd({ id: 'layer.lutLoad', title: '.cube LUT 불러오기…', menu: '레이어', group: 'adj', words: '필터 파일 lut cube 룩 색감 영화 3d 고급 보정', enabled: adjOk, run: lutLoad });
  addCmd({ id: 'layer.colorMatch', title: '다른 그림 색에 맞추기…', menu: '레이어', group: 'adj', keys: 'Ctrl+Alt+M', words: '색 맞추기 색감 맞추기 기준 그림 컷마다 같은 색 분위기 color match 합성 고급 보정', enabled: adjOk, run: () => matchMenu() });
  addCmd({ id: 'layer.colorMatchAll', title: '다른 그림판 모두를 이 그림 색에 맞추기', menu: '레이어', group: 'adj', words: '색 맞추기 색감 맞추기 모든 그림 탭 같은 색 일괄 color match', enabled: () => adjOk() && state.project.canvases.length > 1, run: matchAll });
  addCmd({ id: 'layer.colorMatchOff', title: '색 맞추기 없애기', menu: '레이어', group: 'adj', words: '색감 맞추기 빼기 지우기', enabled: () => adjOk() && adjTargets().some(t => t.adj && t.adj.cm), run: matchOff });
  addCmd({ id: 'view.bare', title: '보정 빼고 원본 보기', menu: '보기', group: 'bare', room: 'image', words: '원본 비교 전후 before after', checked: () => view.bare, enabled: hasCanvas, run: () => bareView(!view.bare) });
  // 레이어 정리 (8.x 레이어 탭처럼): 글자 고치기, 이름, 숨기기·잠그기, 합치기, 그림판에 맞추기
  const one = () => picked().length === 1, inCv = () => inImage() && hasCanvas();
  addCmd({ id: 'layer.splitText', title: '한 글자씩 나누기', menu: '레이어', group: 'text', words: '글자 쪼개기 낱자 따로', enabled: () => isText(layerOf()) && glyphPieces(layerOf().text).length > 1, run: async () => { const out = await splitText(canvasOf(), layerOf()); if (out) { pickLayer(out[0].id); out.slice(1).forEach(n => pickLayer(n.id, 'add')); toast(`글자 ${out.length}개로 나눴어요. 하나씩 옮기거나 돌릴 수 있어요.`); } } });
  addCmd({ id: 'layer.editText', title: '글자 고치기', menu: '레이어', group: 'text', words: '텍스트 수정 오타 대사 글자', enabled: () => isText(layerOf()), run: () => editText(layerOf()) });
  addCmd({ id: 'layer.editEl', title: '말풍선 대사·틀 글 고치기', menu: '레이어', group: 'text', words: '대사 수정 오타 말풍선 카메라 틀', enabled: () => elHasText(layerOf()), run: () => editEl(layerOf()) });
  addCmd({ id: 'layer.rename', title: '레이어 이름 바꾸기…', menu: '레이어', group: 'text', words: '이름', enabled: hasLayer, run: async () => { const l = layerOf(), v = await askText('레이어 이름', l.name, '바꾸기'); if (v && v.trim() && v.trim() !== l.name && canvasOf() && canvasOf().layers.includes(l)) { l.name = v.trim().slice(0, 40); commit('레이어 이름 바꾸기'); } } });
  addCmd({ id: 'layer.hide', get title() { const l = layerOf(); return l && !l.visible ? '레이어 보이기' : '레이어 숨기기'; }, menu: '레이어', group: 'show', words: '숨기기 보이기 눈', enabled: hasLayer, run: () => { const ps = picked(), v = !layerOf().visible; ps.forEach(l => { l.visible = v; }); commit(v ? '레이어 보이기' : '레이어 숨기기'); } });
  addCmd({ id: 'layer.lock', get title() { const l = layerOf(); return l && l.locked ? '레이어 잠금 풀기' : '레이어 잠그기'; }, menu: '레이어', group: 'show', words: '잠금 고정', enabled: hasLayer, run: () => { const ps = picked(), v = !layerOf().locked; ps.forEach(l => { l.locked = v; }); commit(v ? '레이어 잠그기' : '잠금 풀기'); } });
  addCmd({ id: 'layer.clip', get title() { const l = layerOf(); return l && l.clip ? '클리핑 풀기' : '아래 레이어에 맞춰 보이기 (클리핑)'; }, menu: '레이어', group: 'show', room: 'image', keys: 'Ctrl+Alt+G', words: '클리핑 clipping 마스크 아래 레이어 삐져나오지', checked: () => !!(layerOf() && layerOf().clip), enabled: () => inImage() && hasLayer() && !isAdjLayer(layerOf()),
    run: () => { const c = canvasOf(), ps = picked().filter(l => !l.adjLayer), v = !layerOf().clip; if (v && ps.every(l => c.layers.indexOf(l) === 0)) { toast('맨 아래 레이어는 맞출 아래 레이어가 없어요.'); return; } ps.forEach(l => { if (v) l.clip = true; else delete l.clip; }); commit(v ? '클리핑' : '클리핑 풀기'); if (v) toast('바로 아래 레이어가 그려진 곳에만 보여요. 다시 누르면 풀려요.'); } });
  addCmd({ id: 'layer.lockA', get title() { const l = layerOf(); return l && l.lockA ? '투명 잠금 풀기' : '투명한 곳 잠그기 (투명 잠금)'; }, menu: '레이어', group: 'show', room: 'image', keys: '/', words: '투명 잠금 투명 픽셀 잠그기 lock alpha transparency', checked: () => !!(layerOf() && layerOf().lockA), enabled: () => inImage() && hasLayer(),
    run: () => { const ps = picked(), v = !layerOf().lockA; if (v && !ps.some(l => l.paint)) { toast('투명 잠금은 그리기 레이어에서 써요. 그림 위에 색을 입히려면 새 빈 레이어를 만들고 클리핑을 켜 주세요.'); return; } ps.forEach(l => { if (v && l.paint) l.lockA = true; else delete l.lockA; }); commit(v ? '투명 잠금' : '투명 잠금 풀기'); if (v) toast('이제 이 레이어는 이미 그려진 곳에만 칠해져요. 다시 누르면 풀려요.'); } });
  addCmd({ id: 'layer.showAll', title: '숨긴 레이어 모두 보이기', menu: '레이어', group: 'show', enabled: () => inCv() && canvasOf().layers.some(l => !l.visible), run: () => { canvasOf().layers.forEach(l => { l.visible = true; }); commit('숨긴 레이어 모두 보이기'); } });
  addCmd({ id: 'layer.mergeDown', title: '아래 레이어와 합치기', menu: '레이어', group: 'merge', words: '합치기 병합 merge 굳히기', enabled: () => inImage() && one() && !!below(), run: mergeDown });
  addCmd({ id: 'layer.mergePicked', get title() { return `고른 레이어 합치기${picked().length > 1 ? ` (${picked().length}개)` : ''}`; }, menu: '레이어', group: 'merge', words: '합치기 병합 merge 여러', enabled: () => inImage() && picked().filter(l => l.visible).length > 1, run: () => { const ps = picked(), G = pickedGroup(); return mergeLayers(ps, G ? G.name : '합친 레이어', G ? `묶음 '${G.name}' 합치기` : `레이어 ${ps.filter(l => l.visible).length}개 합치기`); } });
  addCmd({ id: 'layer.mergeVisible', title: '보이는 레이어 모두 합치기', menu: '레이어', group: 'merge', words: '합치기 병합 merge 납작 flatten 전부', enabled: () => inCv() && canvasOf().layers.filter(l => l.visible).length > 1, run: () => mergeLayers(canvasOf().layers.slice(), '합친 그림', '보이는 레이어 합치기') });
  addCmd({ id: 'layer.center', title: '그림판 가운데로', menu: '레이어', group: 'place', words: '정렬 가운데 중앙 center', enabled: hasLayer, run: () => placeLayer('center') });
  addCmd({ id: 'layer.fitCanvas', title: '그림판에 맞추기 (다 보이게)', menu: '레이어', group: 'place', words: '맞추기 fit 크기', enabled: hasLayer, run: () => placeLayer('fit') });
  addCmd({ id: 'layer.fillCanvas', title: '그림판 꽉 채우기', menu: '레이어', group: 'place', words: '채우기 fill 크기', enabled: hasLayer, run: () => placeLayer('fill') });
  addCmd({ id: 'layer.natural', title: '원래 크기로 (돌리기 풀기)', menu: '레이어', group: 'place', words: '원래 크기 100% 초기화 reset', enabled: hasLayer, run: () => placeLayer('natural') });
  const sizeTool = () => inImage() && hasCanvas() && SIZED.includes(view.tool);
  addCmd({ id: 'tool.bigger', title: '붓 크게', menu: '도구', group: 'size', keys: ']', words: '붓 굵기 크기 브러시', enabled: sizeTool, run: () => sizeStep(1) });
  addCmd({ id: 'tool.smaller', title: '붓 작게', menu: '도구', group: 'size', keys: '[', words: '붓 굵기 크기 브러시', enabled: sizeTool, run: () => sizeStep(-1) });
  addCmd({ id: 'layer.delete', title: '레이어 지우기', menu: '레이어', group: 'del', keys: 'Delete', enabled: hasLayer, run: () => { const c = canvasOf(), ps = picked(), G = pickedGroup(); c.layers = c.layers.filter(l => !ps.includes(l)); fixGroups(c); pickLayer(null); commit(G ? `묶음 '${G.name}' 지우기` : ps.length > 1 ? `레이어 ${ps.length}개 지우기` : '레이어 지우기'); } });
  addEventListener('keydown', e => { if (e.code === 'Space' && !e.repeat && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) { view.space = true; setCursor(); drawRing(); e.preventDefault(); } });
  addEventListener('keyup', e => { if (e.code === 'Space') { view.space = false; setCursor(); drawRing(); } if (baseKey(e) === '\\') bareView(false); });
  addEventListener('blur', () => bareView(false));
  // \ 글쇠를 누르고 있는 동안 보정 전 원본을 보여요 (이미지 작업실에서, 글을 적는 칸 밖에서)
  addEventListener('keydown', e => { if (baseKey(e) === '\\' && !e.ctrlKey && !e.metaKey && !e.altKey && settings.get('room') === 'image' && canvasOf() && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.target.isContentEditable && !document.querySelector('.dlg-back')) { e.preventDefault(); if (!e.repeat) bareView(true); } });
  addEventListener('paste', e => {
    const fs = [...(e.clipboardData || {}).files || []], room = settings.get('room'); if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (room === 'cut') { if (fs.length) import('./cut.js').then(c => c.placeFiles(fs)); return; }   // 컷 작업실에서는 붙여넣은 그림이 곧바로 컷이 돼요
    // 이미지 작업실: 방금 복사한 레이어·조각이 먼저. 그 뒤에 다른 곳에서 그림을 복사했으면 그 그림 파일을 넣어요
    if (room === 'image' && clip && (!fs.length || e.clipboardData.getData('text/plain') === CLIP_MARK)) { e.preventDefault(); pasteNow(); return; }
    if (fs.length) importFiles(fs, room === 'image' ? { toCanvas: true } : { lib: true });   // 다른 작업실에서는 보이지 않는 그림판 대신 보관함에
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
    if (e.key === 'Enter' && view.tool === 'crop' && (e.target === cv || e.target === document.body)) { e.preventDefault(); if (lvOn) levelEnd(); else cropApply(false); return; }   // 8.x처럼 Enter로 자르기 (수평 맞추기 중이면 끝내기)
    if (e.key === 'Enter' && !e.shiftKey && (e.target === cv || e.target === document.body || e.target.closest('.layer')) && (isText(layerOf()) || isEl(layerOf()))) { e.preventDefault(); if (isText(layerOf())) editText(layerOf()); else editEl(layerOf()); return; }   // 8.x처럼 Enter로 글자·대사 고치기
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], k = e.shiftKey ? 10 : 1;
    if (d && nudge(d[0] * k, d[1] * k)) e.preventDefault();
  });
  maskCmds(); fillCmds(); warpCmds(); aidCmds();   // 가림막 붓, 선화 레이어, 자유 변형, 좌우 대칭·자
}
