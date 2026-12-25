// 그리는 도구: 붓, 지우개, 도형, 글자. 그린 것은 '그리기' 레이어에 들어가서 원래 그림은 그대로예요.
import { state, commit, emit, layerOf, addMedia, addMediaFast, addLayer, ensureBitmap, tidyMedia, dropBitmap, pendRec } from '../core/store.js';
import { LOOK_KEYS, textLayout, fontStr, drawLettering, glyphPieces } from '../core/lettering.js';
import { settings } from '../core/settings.js';
import { renderEl } from './cut.js';
import { fillMask, leaked } from '../core/fillmask.js';   // 흰칠 채우기의 셈
import { fillPlusOn, fillPlus } from './fillplus.js';   // 채우기: 틈 막기·참고할 곳
import { symWrap, aidApi } from './rulers.js';   // 좌우 대칭·자
import { xWants, xStroke, gradStops } from './paintx.js';   // 붓 종류·부드러운 지우개·여러 색 그라디언트
import { tooBig } from '../core/fitsize.js';
import { toast } from '../ui/overlay.js';

export const PAINT_TOOLS = [
  { id: 'brush', title: '붓', key: 'P', icon: 'brush', hint: '끌어서 그려요. 그린 것은 그리기 레이어에 들어가요. Shift를 누르고 누르면 앞서 찍은 곳에서 곧은 선으로 이어져요. [ ]로 굵기를 바꾸고, Alt를 누르고 누르면 그 자리 색을 뽑아요.' },
  { id: 'cover', title: '가리기 붓 (수동 흰칠)', key: 'K', icon: 'cover', hint: '칠하거나 끌어서 가리고 고쳐요. 흰칠, 모자이크, 흐리게, 지우기, 도장, 잡티 지우기, 밝게, 어둡게, 문지르기, AI 지우개 중에서 고르고, 붓으로 칠하거나 타원이나 네모로 끌거나 끌어서 윤곽을 딸 수 있어요. 지우기만 빼고는 그리기 레이어에 들어가서 원래 그림은 그대로예요. [ ]로 붓 굵기를 바꾸고, 흰칠은 Alt를 누르고 누르면 그 자리 색으로 칠해요.' },
  { id: 'eraser', title: '지우개', key: 'X', icon: 'eraser', hint: '그리기 레이어에 그린 것을 지워요. 원래 그림은 지워지지 않아요. [ ]로 굵기를 바꿔요.' },
  { id: 'shape', title: '도형', key: 'U', icon: 'shape', hint: '끌어서 네모·동그라미·별·하트·폭발·둥근 네모·선·화살표를 그려요. 선과 화살표 말고는 도형 레이어가 되어 나중에 모양·색·테두리를 고쳐요. Shift를 누르면 반듯한 모양이 돼요. Alt를 누르고 누르면 그 자리 색을 뽑아요.' },
  { id: 'text', title: '글자', key: 'T', icon: 'text', hint: '누른 자리에 바로 글자를 적어요. 넣은 글자를 누르거나 두 번 누르면(Enter도) 그 자리에서 고치고, 끌면 옮겨요. 글꼴·테두리·후광 같은 모양은 위쪽 줄과 속성 탭에서 바꿔요.' },
];
// 가리기 붓(K)은 흰칠·모자이크·흐리게, 고치기 붓(J)은 그 밖의 방식이에요. 둘 다 같은 붓(cover)이고, 도구 줄에서 둘로 나눠 보여요
export const HIDE_MODES = ['white', 'mosaic', 'blur'];
export const isFixMode = m => !HIDE_MODES.includes(m);
export const COVERS = [['white', '흰칠'], ['mosaic', '모자이크'], ['blur', '흐리게'], ['erase', '지우기'], ['clone', '도장'], ['heal', '잡티 지우기'], ['dodge', '밝게'], ['burn', '어둡게'], ['smudge', '문지르기'], ['aierase', 'AI 지우개']];
export const COVER_SHAPES = [['brush', '붓으로 칠하기'], ['ellipse', '타원으로 끌기'], ['rect', '네모로 끌기'], ['outline', '끌어서 윤곽 따기']];
export const COVER_HINT = { erase: '고른 레이어의 그림을 지워서 비워요.', clone: 'Alt를 누른 채 복사해 올 곳을 먼저 누르고, 칠하면 그곳의 그림이 옮겨져요.', heal: '칠한 곳을 둘레 색으로 매끈하게 메워요.', dodge: '칠한 곳만 밝게 해요.', burn: '칠한 곳만 어둡게 해요.', smudge: '붓이 지나간 방향으로 그림을 끌고 가요.', aierase: '칠한 곳의 물건을 AI가 둘레에 맞게 지워요. AI 지우개 팩이 필요해요.' };
const COVER_LABEL = { white: '흰칠', mosaic: '모자이크로 가리기', blur: '흐리게 가리기', erase: '지우기 붓', clone: '도장', heal: '잡티 지우기', dodge: '밝게 칠하기', burn: '어둡게 칠하기', smudge: '문지르기' };
let cloneSrc = null;
export const SHAPES = [['rect', '네모'], ['ellipse', '동그라미'], ['round', '둥근 네모'], ['tri', '세모'], ['diamond', '마름모'], ['star', '별'], ['burst', '폭발'], ['heart', '하트'], ['barrow', '굵은 화살표'], ['line', '선'], ['arrow', '화살표 (선)']];
// 도형 레이어(컷 작업실의 도형)가 되는 모양: 네모·동그라미는 '나중에 고칠 수 있게'를 끄면 예전처럼 그리기 레이어에 구워요
const EL_KIND = { rect: 'rect', ellipse: 'ellipse', round: 'round', tri: 'tri', diamond: 'diamond', star: 'star', burst: 'burst', heart: 'heart', barrow: 'arrow' };
export const shapeAsEl = o => !!EL_KIND[o.shape] && (o.shapeEl !== false || !['rect', 'ellipse'].includes(o.shape));
const shapeBox = d => ({ x: Math.round(Math.min(d.a.x, d.b.x)), y: Math.round(Math.min(d.a.y, d.b.y)), w: Math.round(Math.abs(d.b.x - d.a.x)), h: Math.round(Math.abs(d.b.y - d.a.y)) });
const shapeLook = o => ({ fill: o.fill ? o.color : '', bc: o.color, bw: o.fill ? 0 : o.size, op: o.alpha / 100 });
const P = () => ({ cfmode: 'pic', cftol: 30, cfgap: 2, cfgrow: 2, ftol: 20, fcontig: true, smooth: 0, gcolor2: '#ffffff', gclear: false, gshape: 'line', color: '#111111', size: 12, alpha: 100, shape: 'rect', fill: false, cover: 'white', cshape: 'brush', csize: 40, ccolor: '#ffffff', csoft: 20, cstr: 50, csep: true, ...(settings.get('paint') || {}) });
export const paintOpt = P, setPaint = (k, v) => settings.set('paint', { ...P(), [k]: v });
let lastPt = null, strokes = 0;

const pngFile = async (t, name) => new File([await new Promise(r => t.toBlob(r, 'image/png'))], name, { type: 'image/png' });
// 그릴 레이어: 고른 레이어가 그리기 레이어면 거기에, 아니면 바로 위의 그리기 레이어에, 그것도 없으면 그 위에 새로 만들어요.
// 그림 레이어를 고른 채 칠하면 고른 레이어는 그대로예요 (자동 흰칠·AI 도구·지우기가 계속 그림을 다루게)
// 브라우저가 그릴 수 있는 크기를 넘는 그림판이면 붓질이 말없이 사라져요: 붓을 대는 곳마다 먼저 보고 알림 한 번으로 그쳐요 (오류를 던지지 않아요). true면 그리지 않아요
const bigWhy = c => `그림판이 너무 커서(${c.w} × ${c.h}) 그릴 수 없어요. 그림판 크기를 줄여 주세요.`;
const bigStop = c => { if (!c || !tooBig(c.w, c.h)) return false; toast(bigWhy(c), 'err'); return true; };
async function target(c) {
  if (tooBig(c.w, c.h)) throw new Error(bigWhy(c));   // 붓을 대는 곳(bigStop)을 지나쳐 온 길은 그 길의 오류로 알려요
  const cur = layerOf(), ok = x => x && x.paint && !x.locked && x.visible;
  const above = cur ? c.layers[c.layers.indexOf(cur) + 1] : c.layers[c.layers.length - 1], got = ok(cur) ? cur : ok(above) ? above : null;
  if (got && await cover(c, got)) return got;
  const t = document.createElement('canvas'); t.width = c.w; t.height = c.h;
  const m = await addMedia(await pngFile(t, '그리기.png'), null, { hidden: true });
  const l = addLayer(c, m); l.x = 0; l.y = 0; l.scale = 1; l.name = '그리기'; l.paint = true;
  if (cur) { const i = c.layers.indexOf(got || cur); c.layers.splice(c.layers.indexOf(l), 1); c.layers.splice(i + 1, 0, l); if (cur.group) l.group = cur.group; }   // 묶음 속 그림 위면 그 묶음에
  if (!cur || !cur.paint) state.project.sel = cur ? cur.id : null;
  await ensureBitmap(m.id); return l;
}
// 그리기 레이어가 그림판을 다 덮는지 보고, 모자라면 넓혀요 (그림판을 키웠거나 레이어가 밀렸을 때 그 바깥 붓질이 사라지지 않게).
// 돌리거나 크기를 바꾼 그리기 레이어는 넓히지 않고 false (새 그리기 레이어를 만들어요)
async function cover(c, l) {
  const old = await ensureBitmap(l.mediaId); if (!old) return false;
  const w = old.width * l.scale, h = old.height * l.scale, a = -(l.rot || 0) * Math.PI / 180, cx = l.x + w / 2, cy = l.y + h / 2;
  const inside = (x, y) => { const dx = x - cx, dy = y - cy, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) <= w / 2 + 0.5 && Math.abs(v) <= h / 2 + 0.5; };
  if ([[0, 0], [c.w, 0], [0, c.h], [c.w, c.h]].every(([x, y]) => inside(x, y))) return true;   // 그림판 네 모서리가 다 안에 있으면 다 덮어요 (돌린 레이어도)
  const x0 = Math.min(l.x, 0), y0 = Math.min(l.y, 0), x1 = Math.max(l.x + w, c.w), y1 = Math.max(l.y + h, c.h);
  if ((l.rot || 0) % 360 || l.scale !== 1 || l.flipX || l.flipY || (x1 - x0) * (y1 - y0) > 4096 * 4096) return false;
  const t = document.createElement('canvas'); t.width = Math.ceil(x1 - x0); t.height = Math.ceil(y1 - y0); t.getContext('2d').drawImage(old, Math.round(l.x - x0), Math.round(l.y - y0));
  const m = await addMedia(await pngFile(t, '그리기.png'), null, { hidden: true }); await ensureBitmap(m.id);
  l.mediaId = m.id; l.x = Math.floor(x0); l.y = Math.floor(y0); return true;   // 기록은 이어지는 붓질과 함께 남아요
}
// 작업용 그림(캔버스)을 잠시 레이어 그림 자리에 끼워 두고, 끝나면 새 그림으로 저장해요
async function begin(c, to) {
  const l = to || await target(c), old = await ensureBitmap(l.mediaId), w = document.createElement('canvas'); w.width = old.width; w.height = old.height; const g = w.getContext('2d'); g.drawImage(old, 0, 0);
  // 투명 잠금: 그리는 캔버스(w)는 그대로 두고, 보이는 그림(disp)은 '원래 그림 + 원래 그려져 있던 곳에만 얹은 새 칠'로 그때그때 다시 만들어요
  const lk = !!l.lockA, disp = lk ? mkc(w.width, w.height) : w, dg = lk ? disp.getContext('2d') : null;
  const sync = () => { if (!lk) return; dg.globalCompositeOperation = 'copy'; dg.drawImage(old, 0, 0); dg.globalCompositeOperation = 'source-atop'; dg.drawImage(w, 0, 0); };
  sync(); state.bitmaps.set(l.mediaId, disp);
  // 레이어가 옮겨졌거나 크기가 바뀌었어도 그림판 자리 그대로 그려지게
  // 그림판 좌표 → 레이어 그림 좌표: 옮기기·크기뿐 아니라 돌리기·뒤집기도 거꾸로 풀어요
  const M = new DOMMatrix().translate(w.width / 2, w.height / 2).scale((l.flipX ? -1 : 1) / l.scale, (l.flipY ? -1 : 1) / l.scale).rotate(-(l.rot || 0)).translate(-(l.x + w.width * l.scale / 2), -(l.y + w.height * l.scale / 2));
  const toLayer = p => { const q = M.transformPoint(new DOMPoint(p.x, p.y)); return { x: q.x, y: q.y }; }, fromCanvas = g2 => g2.setTransform(M);
  // 새 그림은 저장한 PNG를 다시 풀지 않고 그린 캔버스에서 바로 만들어요 (큰 그림판에서 손을 뗀 뒤 기록이 늦게 남지 않게)
  // 손을 떼면 곧바로 기록해요: 그린 캔버스를 그대로 새 그림으로 쓰고, 파일로 굽는 일은 뒤에서 해요 (빨리 여러 번 그어도 밀리지 않게)
  const done = async label => { sync(); const oldId = l.mediaId, m = addMediaFast(disp, '그리기.png', { hidden: true }); state.bitmaps.set(oldId, old); l.mediaId = m.id; commit(label); dropBitmap(oldId); if (++strokes % 20 === 0) tidyMedia(); };   // 스무 번 그을 때마다, 되돌리기로도 못 돌아가는 옛 그림을 치워요
  const cancel = () => { state.bitmaps.set(l.mediaId, old); };
  return { l, g, w, toLayer, fromCanvas, done, cancel, sync, k: 1 / l.scale };
}
function drawShape(g, kind, a, b, o, k = 1) {
  g.save(); g.lineWidth = o.size * k; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = o.color; g.globalAlpha = o.alpha / 100; g.beginPath();
  if (kind === 'rect') g.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  else if (kind === 'ellipse') g.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
  else { g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); }
  if (o.fill && (kind === 'rect' || kind === 'ellipse')) g.fill(); else g.stroke();
  if (kind === 'arrow') { const an = Math.atan2(b.y - a.y, b.x - a.x), L = Math.max(o.size * k * 3.2, 10 * k); g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - L * Math.cos(an - 0.45), b.y - L * Math.sin(an - 0.45)); g.lineTo(b.x - L * Math.cos(an + 0.45), b.y - L * Math.sin(an + 0.45)); g.closePath(); g.fill(); }
  g.restore();
}
// 도형을 끄는 동안의 미리 보기 (그림판 좌표)
export function drawPaintDraft(g, d) {
  if (d && d.kind === 'shape' && shapeAsEl(d.o)) { const { op, ...lk } = shapeLook(d.o); g.save(); g.globalAlpha = op; renderEl(g, { type: 'shape', kind: EL_KIND[d.shape], ...shapeBox(d), ...lk }); g.restore(); return; }   // 도형 레이어가 될 모양은 그대로 미리 보여요
  if (d && d.kind === 'grad') { g.save(); g.beginPath(); g.rect(0, 0, d.c.w, d.c.h); g.clip(); g.globalAlpha = d.o.alpha / 100; gradFill(g, d); g.restore(); g.save(); const t = g.getTransform(), z = Math.hypot(t.a, t.b) || 1; g.lineWidth = 1.5 / z; g.strokeStyle = '#eaf4ff'; g.beginPath(); g.moveTo(d.a.x, d.a.y); g.lineTo(d.b.x, d.b.y); g.stroke(); g.restore(); return; }
  if (d && d.kind === 'shape') return drawShape(g, d.shape, d.a, d.b, d.o);
  if (d && d.kind === 'cover') { g.save(); g.globalAlpha = 0.55; coverPath(g, d, d.o.cover === 'white' ? d.o.ccolor : '#4b9fe8'); g.restore(); }
}
// 가릴 곳의 모양을 칠해요 (붓 자국·타원·네모). 그림판 좌표
function coverPath(g, d, color) {
  if (d.maskCv) { const t = document.createElement('canvas'); t.width = d.maskCv.width; t.height = d.maskCv.height; const tg = t.getContext('2d'); tg.drawImage(d.maskCv, 0, 0); tg.globalCompositeOperation = 'source-in'; tg.fillStyle = color; tg.fillRect(0, 0, t.width, t.height); g.drawImage(t, 0, 0); return; }
  if (d.o.cshape === 'outline') { const a = d.pts[0], b = d.pts[d.pts.length - 1]; g.save(); g.strokeStyle = color; g.lineWidth = 2; g.setLineDash([6, 4]); g.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); g.restore(); return; }
  g.fillStyle = g.strokeStyle = color; g.lineCap = g.lineJoin = 'round'; g.lineWidth = d.o.csize;
  if (d.o.cshape === 'brush') { g.beginPath(); g.arc(d.pts[0].x, d.pts[0].y, d.o.csize / 2, 0, Math.PI * 2); g.fill(); g.beginPath(); g.moveTo(d.pts[0].x, d.pts[0].y); for (const q of d.pts) g.lineTo(q.x, q.y); g.stroke(); }
  else { const a = d.pts[0], b = d.pts[d.pts.length - 1]; g.beginPath(); if (d.o.cshape === 'ellipse') g.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2); else g.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); g.fill(); }
}
const mkc = (w, h) => { const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(w)); t.height = Math.max(1, Math.round(h)); return t; };
// 가림막을 새로 구운 그림(m) 크기로 옮겨요: 늘이지 않고 예전 그림이 있던 자리(x, y, w, hh = 새 그림의 화소)에 그대로 두고, 늘어난 곳은 보이게.
// 글자·말풍선을 고쳐 그림 크기가 바뀌어도 가린 곳이 그림판에서 그 자리에 남아요. 자리를 화소에 맞춰 이음매가 비치지 않게 해요. 새 가림막 id
export async function moveMask(id, m, x, y, w, hh, name) {
  const mb = await ensureBitmap(id); if (!mb) return null;
  const t = mkc(m.w, m.h), g = t.getContext('2d'), X = Math.round(x), Y = Math.round(y), W = Math.max(1, Math.round(x + w) - X), H = Math.max(1, Math.round(y + hh) - Y);
  g.fillRect(0, 0, t.width, t.height); g.clearRect(X, Y, W, H); g.drawImage(mb, X, Y, W, H);
  const mm = await addMedia(await pngFile(t, name + ' 가림막.png'), null, { hidden: true }); await ensureBitmap(mm.id); return mm.id;
}
// 투명한 곳(구멍)을 둘레 색으로 매끈하게 메워요: 절반씩 줄인 그림들을 밑에 차례로 깔아요
function fillHoles(cv) {
  const lv = [cv]; while (lv[lv.length - 1].width > 1 || lv[lv.length - 1].height > 1) { const a = lv[lv.length - 1], b = mkc(Math.max(1, a.width >> 1), Math.max(1, a.height >> 1)), g = b.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(a, 0, 0, b.width, b.height); lv.push(b); }
  const out = mkc(cv.width, cv.height), g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.globalCompositeOperation = 'destination-over';
  for (let i = 0; i < lv.length; i++) for (let r = 0; r < (i ? 3 : 1); r++) g.drawImage(lv[i], 0, 0, out.width, out.height);
  const t = mkc(cv.width, cv.height); t.getContext('2d').drawImage(out, 0, 0); for (let r = 0; r < 4; r++) g.drawImage(t, 0, 0);
  return out;
}
// 문지르기: 붓이 지나간 길을 따라 앞의 그림을 조금씩 끌고 가요
function smudge(work, pts, size, str, soft) {
  const gw = work.getContext('2d'), r = Math.max(2, Math.round(size / 2)), D = r * 2, dab = mkc(D, D), gd = dab.getContext('2d'), gr = gd.createRadialGradient(r, r, r * Math.min(0.95, Math.max(0.05, 1 - soft / 100)) * 0.9, r, r, r);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); gd.fillStyle = gr; gd.fillRect(0, 0, D, D);
  const T = mkc(D, D), gt = T.getContext('2d'), a = Math.min(0.95, Math.max(0.1, str / 100)), step = Math.max(1, r * 0.25); let px = pts[0].x, py = pts[0].y;
  for (let i = 1; i < pts.length; i++) {
    const qx = pts[i].x, qy = pts[i].y, L = Math.hypot(qx - px, qy - py); if (L < step) continue;
    for (let d = step; d <= L; d += step) {
      const cx = px + (qx - px) * d / L, cy = py + (qy - py) * d / L, sx = px + (qx - px) * (d - step) / L, sy = py + (qy - py) * (d - step) / L;
      gt.globalCompositeOperation = 'copy'; gt.drawImage(work, sx - r, sy - r, D, D, 0, 0, D, D); gt.globalCompositeOperation = 'destination-in'; gt.drawImage(dab, 0, 0);
      gw.globalAlpha = a; gw.drawImage(T, cx - r, cy - r); gw.globalAlpha = 1;
    }
    const f = Math.floor(L / step) * step / L; px += (qx - px) * f; py += (qy - py) * f;
  }
}
const coverBox = (c, d, pad) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const q of d.pts) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); } const e = (d.o.cshape === 'brush' ? d.o.csize / 2 : 0) + pad; x0 = Math.max(0, Math.floor(x0 - e)); y0 = Math.max(0, Math.floor(y0 - e)); x1 = Math.min(c.w, Math.ceil(x1 + e)); y1 = Math.min(c.h, Math.ceil(y1 + e)); return d.maskCv ? { x: 0, y: 0, w: c.w, h: c.h } : { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }; };
// 가리기·고치기: 모양대로 흰칠·모자이크·흐림·도장·메우기 따위를 만들어 그리기 레이어에 얹어요. 원래 그림은 그대로예요
async function applyCover(c, d, api) {
  const o = d.o, kind = o.cover, soft = !d.hard && o.csoft > 0 ? (o.cshape === 'brush' ? o.csize : 60) * o.csoft / 200 : 0;   // hard = 흰칠 채우기: 가장자리를 흐리지 않아요
  // solid = 가리는 방식(흰칠·모자이크·흐리게): 붓 동그라미 안쪽은 늘 다 가리고, 부드러운 가장자리는 동그라미 바깥에만 생겨요 (검수 3번: 가장자리에서 밑그림이 비치지 않게)
  const maskOf = (blur, solid) => { const m = mkc(c.w, c.h), mg = m.getContext('2d'); if (blur > 0) mg.filter = `blur(${blur.toFixed(1)}px)`; coverPath(mg, d, '#000'); if (blur > 0 && solid) { mg.filter = 'none'; coverPath(mg, d, '#000'); } return m; };
  if (kind === 'aierase') {   // 칠한 곳을 고른 곳으로 바꿔서 AI 지우개에 맡겨요
    // AI 작업이 끝날 때까지 칠한 곳을 고른 곳으로 빌려 두고, 끝나면 고르던 곳을 그대로 돌려놔요
    const S = await import('../core/select.js'), { cmd } = await import('../core/cmd.js'); S.selFor(c); const back = S.selBorrow(maskOf(0));
    try { await cmd('ai.erase').run(); } finally { back(); emit(); } return;
  }
  if (kind === 'erase') {   // 고른 레이어의 그림을 지워요 (그 레이어의 새 그림으로 바뀌고, 되돌릴 수 있어요)
    const l = layerOf(); if (!l || l.locked) { const { toast } = await import('../ui/overlay.js'); toast('지울 레이어를 먼저 골라 주세요.'); return; }
    if (l.lockA) { const { toast } = await import('../ui/overlay.js'); toast('투명 잠금이 켜진 레이어는 지울 수 없어요. 레이어 메뉴에서 투명 잠금을 풀어 주세요.'); return; }
    const wasEl = !!(l.el && l.elm === l.mediaId), S = await begin(c, l), wasText = textToPic(l); if (wasEl) { delete l.el; delete l.elm; delete l.ek; }   // 말풍선·도형도 지우면 그림이 돼요
    S.g.save(); S.g.globalCompositeOperation = 'destination-out'; S.fromCanvas(S.g); S.g.drawImage(maskOf(soft), 0, 0); S.g.restore(); await S.done(COVER_LABEL.erase);
    if (wasText || wasEl) { const { toast } = await import('../ui/overlay.js'); toast(wasText ? TEXT_PIC : '말풍선·도형의 일부를 바꿔서 이제 그림이 됐어요. 다시 고치려면 Ctrl+Z로 되돌려요.'); } return;
  }
  const m = maskOf(kind === 'heal' ? Math.max(soft, 2) : soft, HIDE_MODES.includes(kind)), out = mkc(c.w, c.h), g = out.getContext('2d'), k = Math.max(0.1, o.cstr / 50);
  if (kind === 'white') { g.fillStyle = o.ccolor; g.fillRect(0, 0, c.w, c.h); }
  else {
    const src = await api.flatten(c), size = Math.max(4, Math.round(Math.max(c.w, c.h) / (kind === 'mosaic' ? 60 : 50) * k));
    if (kind === 'mosaic') { const sm = mkc(c.w / size, c.h / size); sm.getContext('2d').drawImage(src, 0, 0, sm.width, sm.height); g.imageSmoothingEnabled = false; g.drawImage(sm, 0, 0, c.w, c.h); }
    else if (kind === 'blur') { g.filter = `blur(${size}px)`; g.drawImage(src, 0, 0); g.filter = 'none'; }
    else if (kind === 'dodge' || kind === 'burn') { const a = Math.min(1, Math.max(0.05, o.cstr / 100)); g.filter = kind === 'dodge' ? `brightness(${(1 + a * 0.8).toFixed(3)}) saturate(${(1 - a * 0.15).toFixed(3)})` : `brightness(${(1 - a * 0.55).toFixed(3)}) saturate(${(1 + a * 0.2).toFixed(3)})`; g.drawImage(src, 0, 0); g.filter = 'none'; }
    else if (kind === 'clone') g.drawImage(src, -d.off.x, -d.off.y);
    else if (kind === 'smudge') { g.drawImage(src, 0, 0); smudge(out, d.pts, o.csize, o.cstr, o.csoft); }
    else if (kind === 'heal') {   // 칠한 곳을 구멍으로 보고 둘레 색으로 메워요. 넓으면 줄여서 계산해요
      const b0 = coverBox(c, d, 0), b = coverBox(c, d, Math.max(8, Math.min(b0.w, b0.h) * 0.6 + 6)), q = Math.max(1, Math.max(b.w, b.h) / 640), part = mkc(b.w / q, b.h / q), pg = part.getContext('2d');
      pg.imageSmoothingQuality = 'high'; pg.drawImage(src, b.x, b.y, b.w, b.h, 0, 0, part.width, part.height); pg.globalCompositeOperation = 'destination-out'; pg.drawImage(maskOf(0), b.x, b.y, b.w, b.h, 0, 0, part.width, part.height);
      g.imageSmoothingQuality = 'high'; g.drawImage(fillHoles(part), b.x, b.y, b.w, b.h);
    }
  }
  g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0);
  if (kind === 'white' && o.csep && (o.cshape === 'ellipse' || o.cshape === 'rect')) {   // 도형 흰칠은 따로 레이어로: 나중에 옮기고 크기를 바꾸고 지울 수 있어요
    const b = coverBox(c, d, soft * 3 + 2), t = mkc(b.w, b.h), was = state.project.sel; t.getContext('2d').drawImage(out, -b.x, -b.y);
    const l = await api.layerFromBlob(c, await new Promise(r => t.toBlob(r, 'image/png')), '흰칠', { x: b.x, y: b.y, hidden: true }); if (l) { l.cover = true; await ensureBitmap(l.mediaId); }
    if (was && c.layers.some(x => x.id === was)) state.project.sel = was;   // 고른 그림은 그대로 (흰칠은 옮기기 도구로 누르면 골라져요)
    commit('흰칠'); return;
  }
  const S = await begin(c); S.g.save(); S.fromCanvas(S.g); if (d.hard) S.g.imageSmoothingEnabled = false; S.g.drawImage(out, 0, 0); S.g.restore();   // 채우기는 옮기거나 돌린 레이어에 얹을 때도 반투명한 가장자리가 생기지 않게
  await S.done(d.label || COVER_LABEL[kind]);
}
// ---- 흰칠 채우기: 테두리 안을 누르면 한 번에 가려요 ----
// 흰칠로 보는 레이어: 자동 흰칠(그리기 레이어로 표시돼요)·가리기 붓·도형 흰칠·그리기 레이어
const isWhiteout = l => !!l && (!!l.paint || !!l.cover);
const FILL_GRID = 2048;   // 이보다 큰 그림판은 줄여서 셈하고, 넘치기를 한 칸 더 해서 원래 크기로 돌려요
export const fillCover = o => (HIDE_MODES.includes(o.cover) ? o.cover : HIDE_MODES.includes(o.hideMode) ? o.hideMode : 'white');   // 가리는 방식은 가리기 붓에서 마지막에 고른 것 (고치기 붓을 쓰던 중이어도)
let filling = false;
// 그림판 c의 p(그림판 좌표)를 누르면: 테두리 안을 메울 모양을 셈하고 가리기 붓과 같은 그리기 레이어에 얹어요 (붓 자국과 한 그림이라 이음매가 없어요)
// 결과 { ok, ms, area, why } (시험용)
export const coverFill = (c, p, api) => pendRec(coverFill0(c, p, api));   // 누르자마자 누른 Ctrl+Z는 채운 것이 기록된 뒤에
async function coverFill0(c, p, api, o = P()) {
  if (filling) return { ok: false, why: 'busy' };
  if (bigStop(c)) return { ok: false, why: 'big' };
  filling = true; const t0 = performance.now();
  try {
    const { toast } = await import('../ui/overlay.js');
    if (p.x < 0 || p.y < 0 || p.x >= c.w || p.y >= c.h) return { ok: false, why: 'out' };
    const s = Math.min(1, FILL_GRID / Math.max(c.w, c.h)), W = Math.max(1, Math.round(c.w * s)), H = Math.max(1, Math.round(c.h * s)), wo = c.layers.filter(l => l.visible && isWhiteout(l));
    const read = cv => cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const wd = wo.length ? read(await api.flatten({ ...c, bg: '', adj: undefined, layers: wo.map(l => ({ ...l, opacity: 1, blend: '', adj: undefined, clip: undefined })) }, null, s)) : null, wa = new Uint8Array(W * H);
    if (wd) for (let i = 0; i < W * H; i++) wa[i] = wd[i * 4 + 3];
    const pic = o.cfmode === 'white' ? null : read(await api.flatten({ ...c, layers: c.layers.filter(l => !wo.includes(l)) }, null, s));
    const r = fillMask({ W, H, wa, rgba: pic, x: p.x * s - 0.5, y: p.y * s - 0.5, tol: o.cftol, gap: o.cfgap * s, grow: o.cfgrow * s, extra: s < 1 ? 1 : 0, cap: 48 * s });
    if (r.why === 'onWhite') { toast('여기는 벌써 흰칠돼 있어요. 테두리 안쪽의 빈 곳을 눌러 주세요.'); return { ok: false, why: r.why }; }
    if (!r.mask) return { ok: false, why: r.why };
    if (leaked(r, W, H)) { toast(`테두리에 틈이 있는 것 같아요. 그림 가장자리까지 번져서 채우지 않았어요. 위쪽 줄의 '틈 메우기'를 올리거나, 가리기 붓으로 테두리의 틈을 이어 그린 뒤 다시 눌러 주세요.${o.cfmode === 'white' ? " 그림의 선도 테두리로 쓰려면 '경계로 볼 것'을 '그림 선까지'로 바꿔요." : ''}`, 'err'); return { ok: false, why: 'leak', area: r.area }; }
    // 0/1 모양 → 그림판 크기의 가림막 (줄여서 셈했으면 칸을 그대로 키워요: 반투명한 가장자리 없이)
    const m = mkc(W, H), mg = m.getContext('2d'), id = mg.createImageData(W, H), dd = id.data;
    for (let i = 0; i < W * H; i++) if (r.mask[i]) dd[i * 4 + 3] = 255;
    mg.putImageData(id, 0, 0);
    let mask = m; if (W !== c.w || H !== c.h) { mask = mkc(c.w, c.h); const g2 = mask.getContext('2d'); g2.imageSmoothingEnabled = false; g2.drawImage(m, 0, 0, c.w, c.h); }
    const kind = fillCover(o), calc = Math.round(performance.now() - t0);
    await applyCover(c, { kind: 'cover', pts: [p], o: { ...o, cover: kind, cshape: 'fill', csoft: 0 }, maskCv: mask, hard: true, label: '흰칠 채우기' }, api);
    return { ok: true, calc, ms: Math.round(performance.now() - t0), area: Math.round(r.area / s / s), kind };
  } finally { filling = false; }
}
// 채우기(페인트통): 누른 곳과 비슷한 색이 이어진 곳을 지금 색으로. 보이는 그대로에서 찾고, 그리기 레이어에 칠해요 (원래 그림은 그대로)
export const fillAt = (c, p, api) => pendRec((async () => {
  if (bigStop(c)) return;
  if (p.x < 0 || p.y < 0 || p.x >= c.w || p.y >= c.h) return;
  const fp = fillPlusOn(); if (fp) return fillPlus(c, p, P(), fp, api, begin);   // 틈 막기·참고할 곳을 켰으면 fillplus.js가 채워요
  const o = P(), { wandMask } = await import('../core/select.js'), img = await api.flatten(c), m = wandMask(img, p.x, p.y, o.ftol, o.fcontig !== false, 4096);
  const out = mkc(c.w, c.h), g = out.getContext('2d'); g.imageSmoothingEnabled = m.width !== c.w;
  for (const [dx, dy] of [[0, 0], [-0.6, 0], [0.6, 0], [0, -0.6], [0, 0.6]]) g.drawImage(m, dx, dy, c.w, c.h);   // 가장자리 선 밑으로 반 화소쯤 더 들어가서 틈이 비치지 않게
  g.globalCompositeOperation = 'source-in'; g.fillStyle = o.color; g.fillRect(0, 0, c.w, c.h);
  const S = await begin(c); S.g.save(); S.fromCanvas(S.g); S.g.globalAlpha = o.alpha / 100; S.g.drawImage(out, 0, 0); S.g.restore(); await S.done('채우기');
})());
// 지금 색으로 채우기: mask(고른 곳 캔버스)가 있으면 그곳만, 없으면 그림판 전체
export const fillAll = (c, mask) => pendRec((async () => {
  if (bigStop(c)) return;
  const o = P(), out = mkc(c.w, c.h), g = out.getContext('2d'); g.fillStyle = o.color; g.fillRect(0, 0, c.w, c.h);
  if (mask) { g.globalCompositeOperation = 'destination-in'; g.drawImage(mask, 0, 0, c.w, c.h); }
  const S = await begin(c); S.g.save(); S.fromCanvas(S.g); S.g.globalAlpha = o.alpha / 100; S.g.drawImage(out, 0, 0); S.g.restore(); await S.done('색 채우기');
})());
// 그라디언트: 끈 선을 따라 시작 색에서 끝 색(또는 투명)으로. 고른 곳이 있으면 그곳만
function gradFill(g, d) {
  const o = d.o, a = d.a, b = d.b, L = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), gr = o.gshape === 'radial' ? g.createRadialGradient(a.x, a.y, 0, a.x, a.y, L) : g.createLinearGradient(a.x, a.y, b.x, b.y);
  if (gradStops(gr, o)) { g.fillStyle = gr; g.fillRect(0, 0, d.c.w, d.c.h); return; }   // 여러 색 그라디언트 (paintx.js)
  gr.addColorStop(0, o.color); gr.addColorStop(1, o.gclear ? o.color + '00' : o.gcolor2); g.fillStyle = gr; g.fillRect(0, 0, d.c.w, d.c.h);
}
export function gradDown(e, c, p, api) {
  if (bigStop(c)) return;
  const o = P(), d = api.view.draft = { kind: 'grad', a: p, b: p, o, c }; let moved = false;
  return api.drag(e, ev => { let q = api.at(ev); if (ev.shiftKey) { const dx = q.x - p.x, dy = q.y - p.y, an = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, L = Math.hypot(dx, dy); q = { x: p.x + Math.cos(an) * L, y: p.y + Math.sin(an) * L }; } d.b = q; moved = true; api.draw(); },
    () => { api.view.draft = null; api.draw(); if (!moved || Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) < 3) return;
      return pendRec((async () => { const out = mkc(c.w, c.h), g = out.getContext('2d'), mask = api.mask(); gradFill(g, d);
        if (mask) { g.globalCompositeOperation = 'destination-in'; g.drawImage(mask, 0, 0, c.w, c.h); }
        const S = await begin(c); S.g.save(); S.fromCanvas(S.g); S.g.globalAlpha = o.alpha / 100; S.g.drawImage(out, 0, 0); S.g.restore(); await S.done('그라디언트'); })()); });
}
// 끌어서 윤곽 따기: 끈 네모 안의 물건 모양을 AI가 따서 그 모양대로 가려요
async function outlineCover(c, d, api) {
  const a = d.pts[0], b = d.pts[d.pts.length - 1], box = [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
  const { ensurePacks, outlineMask } = await import('../ui/aitools.js'), ai = await import('../core/ai.js'), { toast } = await import('../ui/overlay.js');
  if (!await ensurePacks(['samE', 'samD'])) return;
  try { await ai.runJob('윤곽 따서 가리기', async (j, say) => { d.maskCv = await outlineMask(c, box, j, say); await applyCover(c, d, api); }); }   // 같은 그림이면 다시 읽지 않아요 (연달아 끌면 두 번째부터 바로)
  catch (e) { toast('윤곽을 따지 못했어요. ' + (e.message || ''), 'err'); }
}

// ---- 글자 레이어 (8.x처럼 넣은 뒤에도 고쳐요): l.text = 글자와 모양(lettering.js의 e). 레이어 그림은 그 값으로 구운 것이라, 값을 바꾸면 다시 구워요 ----
export const isText = l => !!(l && l.text && typeof l.text === 'object');   // 예전 판의 글자 레이어는 l.text = true (고칠 수 없는 그림)
// 글자 레이어의 그림 일부를 지우면 그림이 돼요 (글자를 다시 구우면 지운 곳이 되살아나니까요). 바꿨으면 true
export function textToPic(l) { if (!isText(l)) return false; delete l.text; return true; }
export const TEXT_PIC = '글자의 일부를 지워서 이제 그림이 됐어요. 글자로 고치려면 Ctrl+Z로 되돌려요.';
const lookOf = e => Object.fromEntries(LOOK_KEYS.filter(k => e[k] !== undefined).map(k => [k, e[k]]));
export const textName = t => (String(t || '').split('\n').find(x => x.trim()) || '글자').trim().slice(0, 20);
// 새 글자의 모양: 마지막에 고친 글자 모양 그대로. 처음에는 그림판에 맞는 크기의 검은 글자에 흰 테두리
export function textLook(c) {
  const s = Math.max(16, Math.min(400, Math.round(Math.min(c.w, c.h) / 14)));
  return { size: s, color: '#111111', sw: Math.max(2, Math.round(s / 14)), sc: '#ffffff', bold: true, ...(settings.get('imgText') || {}) };
}
export const setTextLook = (c, patch) => settings.set('imgText', lookOf({ ...textLook(c), ...patch }));
// 견본 모양 입히기 (컷 작업실과 같은 견본). 효과음 견본의 크기는 800 폭 기준이라 그림판 폭에 맞춰요
export function presetPatch(c, st) {
  const p = st.p || st.props || {}, k = st.p && p.size ? c.w / 800 : 1;
  return { ...p, ...(p.size ? { size: Math.max(8, Math.round(p.size * k)) } : {}), ...(p.sw ? { sw: Math.max(1, Math.round(p.sw * k)) } : {}), ...(p.sw2 ? { sw2: Math.max(1, Math.round(p.sw2 * k)) } : {}) };
}
// 레이어가 원래 글자 크기보다 몇 배로 보이는지 (모서리로 키운 만큼)
export function textScale(l) {
  const m = state.project.media.find(m => m.id === l.mediaId), L = textLayout(l.text), f = m ? m.w * l.scale / L.w : 1;
  return Math.abs(f - 1) < 0.005 ? 1 : f;
}
// 글자를 그림으로 구워요. 아주 크면 줄여서 굽고 레이어 배율로 되돌려요 (k = 구운 배율)
async function bakeText(e) {
  try { await (await import('./cut.js')).loadProjectFonts(); await document.fonts.load(fontStr(e), e.text || '가'); } catch (_) { /* 글꼴을 못 불러오면 기본 글꼴로 */ }
  const L = textLayout(e), k = Math.min(1, 8000 / L.w, 8000 / L.h), t = mkc(L.w * k, L.h * k), g = t.getContext('2d');
  g.scale(k, k); drawLettering(g, e, t.width / k / 2, t.height / k / 2);
  const m = await addMedia(await pngFile(t, textName(e.text) + '.png'), null, { hidden: true }); await ensureBitmap(m.id); return { m, k };
}
// 새 글자 레이어: 가운데가 (x, y)에 오게 맨 위에 올려요
export const addText = (c, e, x, y) => pendRec(addText0(c, e, x, y));   // 굽는 사이에 누른 Ctrl+Z는 글자가 들어간 뒤에
async function addText0(c, e, x, y) {
  const { m, k } = await bakeText(e); if (!state.project.canvases.includes(c)) return null;
  const l = addLayer(c, m); l.scale = 1 / k; l.x = Math.round(x - m.w / k / 2); l.y = Math.round(y - m.h / k / 2); l.name = textName(e.text); l.text = e;
  commit('글자 넣기'); return l;
}
// 한 글자씩 나누기 (8.x): 글자마다 따로 레이어로. 보이는 자리·크기·기울기 그대로
export const splitText = (c, l) => pendRec(splitText0(c, l));
async function splitText0(c, l) {
  const ps = isText(l) ? glyphPieces(l.text) : [], m0 = state.project.media.find(m => m.id === l.mediaId); if (!ps.length || !m0) return null;
  const f = textScale(l), w = m0.w * l.scale, h = m0.h * l.scale, cx = l.x + w / 2, cy = l.y + h / 2, a = (l.rot || 0) * Math.PI / 180, co = Math.cos(a), si = Math.sin(a), out = [];
  for (const p of ps) {
    const { m, k } = await bakeText(p.e); if (!state.project.canvases.includes(c) || !c.layers.includes(l)) return null;
    const n = addLayer(c, m); n.scale = f / k; n.rot = (l.rot || 0) + p.rot; n.opacity = l.opacity; n.name = p.e.text; n.text = p.e; if (l.group) n.group = l.group;
    const x = cx + f * (p.x * co - p.y * si), y = cy + f * (p.x * si + p.y * co); n.x = x - m.w * n.scale / 2; n.y = y - m.h * n.scale / 2; out.push(n);
  }
  for (const n of out) c.layers.splice(c.layers.indexOf(n), 1);
  c.layers.splice(c.layers.indexOf(l), 1, ...out); state.project.sel = out[0].id;
  commit('한 글자씩 나누기'); tidyMedia(); return out;
}
// 글자 레이어를 새 값으로 다시 구워요. 가운데 자리·돌리기·보이는 배율은 그대로예요.
// fold = 모서리로 키운 배율을 글자 크기에 넣어서 또렷하게 다시 구워요. 차례로 하나씩 (빨리 여러 번 바꿔도 앞의 것이 지워지지 않게)
// quiet = 기록하지 않아요 (여러 글자를 한 번에 고친 뒤 부른 쪽에서 한 번에 기록할 때)
let textQ = Promise.resolve();
export const retext = (id, patch, label, fold = false, quiet = false) => pendRec(textQ = textQ.then(() => retext0(id, patch, label, fold, quiet)).catch(e => { console.error(e); }));   // 굽는 사이에 누른 Ctrl+Z는 고친 것이 기록된 뒤에
async function retext0(id, patch, label, fold, quiet) {
  const c = state.project.canvases.find(c => c.layers.some(l => l.id === id)), l = c && c.layers.find(l => l.id === id); if (!isText(l)) return null;
  const old = l.text, m0 = state.project.media.find(m => m.id === l.mediaId), e = { ...old, ...patch }; let f = textScale(l);
  if (fold && f !== 1) { const s = Math.max(4, Math.min(1200, Math.round(e.size * f))), q = s / e.size; e.size = s; for (const k of ['sw', 'sw2']) if (e[k]) e[k] = Math.round(e[k] * q * 10) / 10; f = f / q; if (Math.abs(f - 1) < 0.005) f = 1; }
  if (JSON.stringify(e) === JSON.stringify(old)) { if (fold && !quiet) commit(label); return l; }   // 다시 구울 것이 없으면 (옮긴 것만 기록)
  const cx = l.x + (m0 ? m0.w : 0) * l.scale / 2, cy = l.y + (m0 ? m0.h : 0) * l.scale / 2, W0 = m0 ? m0.w * l.scale : 0, H0 = m0 ? m0.h * l.scale : 0, { m, k } = await bakeText(e), s1 = f / k;
  // 가림막은 새 그림 크기로 늘이지 않고, 가렸던 곳이 그림판에서 그 자리에 남게 옮겨요 (가운데가 같으니 가운데 맞춤, 늘어난 곳은 보이게). 바꿔 끼우기 전에 만들어 두어 잠깐이라도 늘어나 보이지 않게
  const mask0 = l.maskId, mask = mask0 && W0 && H0 ? await moveMask(mask0, m, (m.w - W0 / s1) / 2, (m.h - H0 / s1) / 2, W0 / s1, H0 / s1, textName(e.text)) : null;
  const l2 = c.layers.find(x => x.id === id); if (!state.project.canvases.includes(c) || l2 !== l) return null;   // 그사이 되돌렸으면 그만둬요
  if (l.name === textName(old.text)) l.name = textName(e.text);
  l.text = e; l.mediaId = m.id; l.scale = s1; l.x = Math.round(cx - m.w * l.scale / 2); l.y = Math.round(cy - m.h * l.scale / 2);
  if (mask && l.maskId === mask0) l.maskId = mask;
  if (!quiet) commit(label); if (m0) dropBitmap(m0.id); if (++strokes % 20 === 0) tidyMedia();
  if (LOOK_KEYS.some(k => patch[k] !== undefined) || fold) settings.set('imgText', lookOf(e));   // 다음 글자도 이 모양으로
  return l;
}

// image.js의 pointerdown에서 불러요. api = { view, at, draw, drag, layerFromBlob }
export async function paintDown(e, c, p, tool, api) {
  if (tool !== 'text' && bigStop(c)) return;
  api = aidApi(api, p, tool);   // 자를 켰으면 붓·지우개가 곧게 그어져요 (rulers.js)
  const o = P(), { view, at, draw, drag } = api;
  if (tool === 'cover') {
    if (o.cover === 'clone') {   // 도장: Alt를 누른 채 누르면 복사해 올 곳, 그냥 칠하면 그곳의 그림을 옮겨요
      const { toast } = await import('../ui/overlay.js');
      if (e.altKey) { cloneSrc = { x: p.x, y: p.y, id: c.id }; toast('복사해 올 곳을 정했어요. 이제 옮길 곳을 칠해 주세요.'); return; }
      if (!cloneSrc || cloneSrc.id !== c.id) { toast('먼저 Alt를 누른 채 복사해 올 곳을 눌러 주세요.'); return; }
    }
    const brushOnly = o.cover === 'smudge' || o.cover === 'clone'; if (brushOnly && o.cshape !== 'brush') o.cshape = 'brush';
    const d = view.draft = { kind: 'cover', pts: [p], o, off: cloneSrc ? { x: cloneSrc.x - p.x, y: cloneSrc.y - p.y } : null }; let moved = o.cshape === 'brush';
    return drag(e, ev => { const q = at(ev); d.pts.push(q); moved = true; draw(); }, async () => { view.draft = null; const a = d.pts[0], b = d.pts[d.pts.length - 1]; if (!moved || (o.cshape !== 'brush' && Math.hypot(b.x - a.x, b.y - a.y) < 3)) { draw(); return; } draw(); if (o.cshape === 'outline') await outlineCover(c, d, api); else if (o.cover === 'aierase') await applyCover(c, d, api); else await pendRec(applyCover(c, d, api)); });   // 손을 떼자마자 누른 Ctrl+Z는 이 칠이 기록된 뒤에 (AI 작업은 따로 기다려요)
  }
  if (tool === 'shape') {
    view.draft = { kind: 'shape', shape: o.shape, a: p, b: p, o }; let moved = false;
    return drag(e, ev => { let q = at(ev); if (ev.shiftKey) { const dx = q.x - p.x, dy = q.y - p.y; if (o.shape === 'line' || o.shape === 'arrow') { const an = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, L = Math.hypot(dx, dy); q = { x: p.x + Math.cos(an) * L, y: p.y + Math.sin(an) * L }; } else { const m = Math.max(Math.abs(dx), Math.abs(dy)); q = { x: p.x + Math.sign(dx || 1) * m, y: p.y + Math.sign(dy || 1) * m }; } } view.draft.b = q; moved = true; draw(); },
      () => { const d = view.draft; view.draft = null; if (!moved || Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) < 2) { draw(); return; }
        if (shapeAsEl(o)) { const b = shapeBox(d); if (b.w < 4 || b.h < 4) { draw(); return; } return api.addShape(EL_KIND[d.shape], null, b, shapeLook(o)); }   // 도형 레이어: 나중에 모양·색을 고쳐요
        return pendRec((async () => { const S = await begin(c); drawShape(S.g, d.shape, S.toLayer(d.a), S.toLayer(d.b), o, S.k); await S.done('도형 그리기'); })()); });
  }
  let eraseOn = null; const sl = layerOf();
  if (tool === 'eraser' && sl && sl.paint && sl.visible && !sl.locked) eraseOn = sl;   // 고른 그리기·흰칠 레이어에서 바로 지워요 (돌리거나 줄인 자동 흰칠 레이어에서도 새 빈 레이어가 생기지 않게)
  else if (tool === 'eraser' && !(sl && sl.paint)) {
    const cur = layerOf(), above = cur && c.layers[c.layers.indexOf(cur) + 1], ok = l => l && l.paint && l.visible && !l.locked;
    eraseOn = ok(above) ? above : [...c.layers].reverse().find(ok) || null;   // 고른 그림 바로 위의 그리기 레이어부터
    if (!eraseOn) { const { toast } = await import('../ui/overlay.js'); toast('지울 것이 없어요. 지우개는 가리기 붓과 자동 흰칠로 가린 곳, 붓으로 그린 곳을 지워요. 원래 그림을 지우려면 가리기 붓의 지우기를 써 주세요.'); return; }
  }
  if (eraseOn && eraseOn.lockA) { const { toast } = await import('../ui/overlay.js'); toast('투명 잠금이 켜진 레이어는 지울 수 없어요. 레이어 메뉴에서 투명 잠금을 풀어 주세요.'); return; }
  if (xWants(tool, o, e)) return xStroke(e, c, p, tool, o, api, { begin, eraseOn, from: lastPt, last: q => { lastPt = q; } });   // 부드러운 붓·에어브러시·누르는 힘으로 진하기·부드러운 지우개 (paintx.js)
  // 누르는 순간부터 지나간 점을 모아 두고, 그릴 레이어가 준비되면 밀린 점까지 한꺼번에 그려요 (준비하는 사이에 그은 선이 빠지지 않게)
  const pen = ev => (ev.pointerType === 'pen' && ev.pressure > 0 ? Math.max(0.15, Math.min(1, ev.pressure * 1.25)) : 1);   // 펜 태블릿: 누르는 힘 → 굵기
  p = { ...p, pr: pen(e) }; let hold = { x: p.x, y: p.y };   // hold = 손떨림 보정으로 붓이 실제로 있는 곳 (마우스를 천천히 따라와요)
  const lag = Math.max(0.08, 1 - (o.smooth || 0) / 100 * 0.92);
  const pts = [p], straight = e.shiftKey && lastPt ? lastPt : null; let S = null, lg = null, show = () => {}, n = 0;
  const flush = () => {
    if (!S) return;
    if (n === 0) { const a = S.toLayer(pts[0]); if (straight) { const b0 = S.toLayer(straight); lg.beginPath(); lg.moveTo(b0.x, b0.y); lg.lineTo(a.x, a.y); lg.stroke(); } else { lg.beginPath(); lg.arc(a.x, a.y, o.size * S.k * pts[0].pr / 2, 0, Math.PI * 2); lg.fill(); } n = 1; }
    for (; n < pts.length; n++) { const a = S.toLayer(pts[n - 1]), b = S.toLayer(pts[n]); lg.lineWidth = o.size * S.k * (pts[n - 1].pr + pts[n].pr) / 2; lg.beginPath(); lg.moveTo(a.x, a.y); lg.lineTo(b.x, b.y); lg.stroke(); }
    show();
  };
  const ready = begin(c, eraseOn).then(s => {
    S = s; const g = S.g; if (api.moveStart) api.moveStart([S.l.id]);   // 긋는 동안 다른 레이어는 그려 둔 것을 써요 (레이어가 많아도 붓이 밀리지 않게)
    // 반투명 붓은 한 번 그은 선 안에서 겹쳐 진해지지 않게, 선 전체를 따로 그린 뒤 한 번에 얹어요
    const soft = tool === 'brush' && o.alpha < 100, mk = () => { const b = document.createElement('canvas'); b.width = S.w.width; b.height = S.w.height; return b; };
    const base = soft ? mk() : null, line = soft ? mk() : null; if (soft) base.getContext('2d').drawImage(S.w, 0, 0);
    lg = soft ? line.getContext('2d') : g; lg.lineCap = lg.lineJoin = 'round'; lg.lineWidth = o.size * S.k; lg.strokeStyle = lg.fillStyle = o.color;
    lg = symWrap(lg, S, c, tool);   // 좌우 대칭을 켰으면 그리는 것마다 맞은편에도 그려요 (rulers.js)
    if (tool === 'eraser') g.globalCompositeOperation = 'destination-out';
    show = () => { if (soft) { g.clearRect(0, 0, S.w.width, S.w.height); g.globalAlpha = 1; g.drawImage(base, 0, 0); g.globalAlpha = o.alpha / 100; g.drawImage(line, 0, 0); } S.sync(); (api.drawSoon || draw)(); };
    flush();
  });
  let mouse = null;
  drag(e, ev => { const m = at(ev); mouse = m; hold = { x: hold.x + (m.x - hold.x) * lag, y: hold.y + (m.y - hold.y) * lag }; const q = { ...hold, pr: pen(ev) }, last = pts[pts.length - 1]; if (Math.hypot(q.x - last.x, q.y - last.y) * view.zoom < 1) return; pts.push(q); flush(); },
    () => pendRec((async () => { await ready; if ((o.smooth || 0) > 0 && mouse) pts.push({ ...mouse, pr: pts[pts.length - 1].pr });   // 손을 떼면 선이 마우스 자리까지 마저 와요
      flush(); lastPt = pts[pts.length - 1]; if (api.moveEnd) api.moveEnd(); await S.done(tool === 'eraser' ? '지우개' : '붓'); })()));   // 손을 떼자마자 누른 Ctrl+Z는 이 붓질이 기록된 뒤에 해요
  emit();
}
