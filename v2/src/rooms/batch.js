// 일괄 처리 작업실: 보관함의 그림 여러 장에 같은 처리를 하고, 폴더 모양 그대로 파일로 저장하거나 보관함의 새 폴더에 넣어요. 원래 그림은 바뀌지 않아요.
// 자주 쓰는 설정은 '내 방법'으로 이름 붙여 두고 다음에도 써요 (따라 할 그림판까지 함께, 8.x의 '내 동작'처럼).
// 할 일: 따라 하기·자동 흰칠·배경 지우기·선화·화질 키우기·크기. 자동 흰칠은 저장하기 전에 한 장씩 보고 고쳐요 (8.x의 '여러 장 한꺼번에 흰칠·저장' 창처럼). 확인 창 대신 그림판(탭)으로 열어
// 이미지 작업실의 검토 줄에서 볼 수도 있어요. 그때는 다 본 뒤 '일괄 처리 마저 하기'로 나머지 일(배경·크기·형식·이름·받을 곳)을 해요.
import { logErr } from '../core/errlog.js';
import { jo } from '../core/josa.js';
import { h, clamp, fmtKeys } from '../ui/dom.js';
import { state, emit, commit, hold, uid, folders, folderById, folderPath, mediaBlob, addMedia, ensureFolder, pinRefs, newCanvas, addLayer, patchMedia, onChange } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd, keyName, keysOf } from '../core/cmd.js';
import { mediaIn, usedIds } from '../core/library.js';
import { stripMeta, saveFiles, canvasBlob, hasMeta, pngText, withPngText } from '../core/files.js';
import { clearStealth } from '../core/files.js';   // 용량 맞추기: 숨은 정보는 한 번만 지워요
import { runJob, charMask, upscale, check } from '../core/ai.js';
import { ensurePacks, censorMask, censorCfg, lineArt, lineDialog } from '../ui/aitools.js';
import { censorTabs, czFinish, isAuto, RV, czBusy, czRunning } from '../ui/czreview.js';
import { picked, shown } from '../ui/bin.js';
import { toast, dialog, askText, confirmBox } from '../ui/overlay.js';
import { ADJ0, WM0, FIT0, fxOn, fxCheck, adjApply, wmDraw, fxFlow, fitFlow, fxRows, fitRows } from './batchfx.js';   // 보정·워터마크·용량 맞추기
import { fitOf, fitMax, fitEncode, fitTail, fitFail, WEBP_MAX } from '../core/fitsize.js';
import { imgInfo, blobHead } from '../core/r2prep.js';
import { editedOf, editedIds, flatMedia, _t as edT } from './edited.js';   // 그림판에서 고친(흰칠한) 그림은 고친 대로 (검수 1번)

// AI 도구: 시험에서는 가짜로 바꿔 끼워요 (__potato.batch.AI)
export const AI = { packs: ensurePacks, cz: (c, job, say) => censorMask(c, job, say), mask: charMask, up: upscale, line: lineArt };   // 자동 흰칠은 이미지 작업실과 같은 찾기·설정이에요

// ---- 설정 ----
// size: long 긴 쪽 / wide 폭 / high 높이 / pct 배율, sv = 그 값, grow = 작은 그림도 키우기, revIn: 자동 흰칠 확인을 dlg 확인 창 / tabs 그림판(탭)으로 열어서
// meta: strip 지우기 / keep 남기기, name: 이름 규칙 ('' = 원래 이름), out: file 파일로 / bin 보관함 새 폴더 / both 둘 다, flat: 폴더 나누지 않기
// follow + src: live 지금 그림판 / snap 저장해 둔 그림판(snap), recipe: 불러온 '내 방법'
// line: 선화 ('' 안 함 / replace 흰 바탕 선화 / layer 투명 바탕 선만 / over 그림 위에 선 얹기), lineM: F 가는 선 / C 굵은 선, lineG: 진하기 (선화 창과 같아요)
// edits: 그림판에서 고친 그림을 canvas 고친 대로 / orig 보관함 원래 그림으로 ('내 방법'에는 담지 않아요: 불러오면 늘 고친 대로예요)
// adj 보정 · wm 워터마크 · cap 용량 맞추기 = 묶음 값 (batchfx.js). 옛 설정에는 없어서 처음 값(꺼짐)으로 열려요 (fit은 옛 '긴 쪽 줄이기' 이름이라 안 써요)
const L0 = settings.get('lineArt') || {};
const DEF = { from: 'all', follow: false, src: 'live', snap: null, cz: false, review: true, revIn: 'dlg', bg: false, line: '', lineM: L0.model === 'C' ? 'C' : 'F', lineG: +L0.gain || 1.4, up: 0, size: '', sv: 0, grow: false, fmt: 'same', q: 92, meta: '', name: '', custom: false, flat: false, out: 'file', recipe: '', adj: ADJ0, wm: WM0, cap: FIT0, edits: 'canvas' };
const OPT = ['follow', 'src', 'snap', 'cz', 'review', 'revIn', 'bg', 'line', 'lineM', 'lineG', 'up', 'size', 'sv', 'grow', 'fmt', 'q', 'meta', 'name', 'flat', 'out', 'adj', 'wm', 'cap'];   // '내 방법'에 담는 것 (어떤 그림을은 그때그때 골라요)
const LINES = [['replace', '흰 바탕 선화', '그림을 흰 바탕 선화로 바꿔 저장해요 (투명한 곳은 그대로 투명)', '흰 바탕 선화'], ['layer', '투명 바탕 선만', '선만 투명 바탕으로 저장해요 (색칠할 밑그림). JPG는 PNG로 바뀌어요', '선만'], ['over', '그림 위에 선 얹기', '원래 그림 위에 딴 선을 얹어 선을 또렷하게 해요', '그림 + 선']];   // [값, 이름, 설명, 선화 창의 짧은 이름]
const B = {}; let mine = null;
function load(v) {
  const o = { ...DEF, ...(v || {}) };
  if (o.fit && !o.size) { o.size = 'long'; o.sv = o.fit; }   // 옛 설정 (긴 쪽 줄이기, NAI 정보 지우기 체크)
  if (!o.meta) o.meta = o.strip === false ? 'keep' : 'strip';   // 처음에는 지우기 (다른 곳에서 고른 '남기기'를 따라가지 않아요)
  delete o.fit; delete o.strip;
  for (const k of Object.keys(B)) delete B[k];
  Object.assign(B, o);
}
load(settings.get('batch'));
const keep = () => { mine = { ...B }; settings.set('batch', mine); };
settings.on((k, v) => { if (k === 'batch' && v !== mine) load(v); });   // 보관함 우클릭('이 폴더 일괄 처리') 같은 곳에서 바꾼 것도 따라가요
const RK = 'batchRecipes', recipes = () => settings.get(RK) || [];
pinRefs(() => JSON.stringify([B.snap, recipes()]));   // 담아 둔 그림판이 쓰는 그림 파일은 정리할 때 남겨요

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const mk = (w, hh) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; return c; };
const toBlob = (c, type = 'image/png', q) => new Promise(r => c.toBlob(r, type, q));
const clone = x => JSON.parse(JSON.stringify(x));

function targets(o = B) { return targets0(o).filter(m => m.type !== 'video' && m.type !== 'audio'); }   // 영상·소리 파일은 일괄 처리에서 빼요
function targets0(o) {
  const P = state.project;
  if (o.from !== 'all' && o.from !== 'picked' && !folderById(o.from)) o.from = 'all';   // 다른 작업의 폴더나 지운 폴더를 가리키면 전체로
  if (o.from === 'picked') return [...picked].map(id => P.media.find(m => m.id === id)).filter(m => m && !m.hidden);   // 고른 차례 (썸네일의 번호)
  const fid = o.from === 'all' ? null : o.from, out = shown(fid), seen = new Set(out.map(m => m.id));   // 보관함에 보이는 차례
  return out.concat(mediaIn(fid).filter(m => !seen.has(m.id)));
}

// ---- 따라 하기 ----
const activeCanvas = () => { const P = state.project; return (P.canvases || []).find(c => c.id === P.activeCanvas) || (P.canvases || [])[0] || null; };
// 따라 할 그림판을 떼어 둬요: 맨 아래 레이어 자리는 비우고 그 그림의 크기만 기억해요. 다른 그림이 그 자리에 같은 폭으로 들어가요
function snapOf(c) {
  const b = c && c.layers[0]; if (!b) return null;
  const m = state.project.media.find(x => x.id === b.mediaId), bm = state.bitmaps.get(b.mediaId), bw = m ? m.w : bm && bm.width, bh = m ? m.h : bm && bm.height; if (!bw) return null;
  const s = clone(c); delete s.id; s.layers[0] = { ...s.layers[0], mediaId: '' }; delete s.layers[0].maskId;
  s.layers = s.layers.filter((l, i) => !i || !isAuto(l)); delete s.czr; delete s.from;   // 자동 흰칠은 그 그림에만 맞아서 따라 하지 않아요 (그림마다 새로 찾아요). 검토 표시·컷에서 연 표시도 빼요
  return { c: s, bw, bh, name: c.name, at: Date.now() };
}
const refOf = o => !o.follow ? null : o.src === 'snap' && o.snap ? o.snap : snapOf(activeCanvas());
const baseOf = (R, m) => { const b = R.c.layers[0], k = b.scale * R.bw / m.w, cy = b.y + R.bh * b.scale / 2; return { ...b, mediaId: m.id, scale: k, y: Math.round(cy - m.h * k / 2) }; };
// 그림판에서 한 일을 글로: 보정·뒤집기·돌리기·자르기·위 레이어
function snapText(R) {
  const c = R.c, b = c.layers[0], out = [], adj = a => a && Object.values(a).some(v => v && (!Array.isArray(v) || v.some((x, i) => Math.abs(x - i / 4) > 1e-3)));
  if (adj(b.adj) || adj(c.adj)) out.push('보정'); if (b.flipX || b.flipY) out.push('뒤집기'); if (b.rot) out.push('돌리기');
  if (Math.abs(c.w - R.bw * b.scale) > 1 || Math.abs(c.h - R.bh * b.scale) > 1) out.push(`자르기 ${c.w}×${c.h}`);
  if (c.layers.length > 1) out.push(`위 레이어 ${c.layers.length - 1}개`);
  return out.join('·') || '그대로';
}
// 이번 일로만 읽어 둔 그림은 메모리에서 내려요 (수백 장이어도 쌓이지 않게)
function drop(id, had) { if (had || usedIds().has(id)) return; const b = state.bitmaps.get(id); if (b) { if (b.close) b.close(); state.bitmaps.delete(id); } }
// 처리할 바탕: 따라 하기면 그림판을 그대로 합친 것, 아니면 그림 그대로
async function prep(R, m, blob) {
  if (R) { const had = state.bitmaps.has(m.id), { flatten } = await import('./image.js'); try { return await flatten({ ...R.c, layers: R.c.layers.map((l, i) => (i ? l : baseOf(R, m))) }); } finally { drop(m.id, had); } }
  const bmp = await createImageBitmap(blob), c = mk(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); bmp.close(); return c;
}
// 그림판에서 고친 그림 (검수 1번): 이미지 작업실에서 흰칠·가리기 붓으로 고친 그림판이 있으면 보관함 원본 대신 그 그림판 그대로를 바탕으로 써요
// (R2 배포가 고친 그림판을 쓰는 것과 같아요). 결과 { base, cover(자동 흰칠 레이어만, 맨 끝에 얹어요), pc } 또는 null
// 따라 하기면 고친 그림판을 한 장으로 만들어 맨 아래 레이어 자리에 넣어요. 따라 할 그림판이 바로 그 그림판이면 그 그림판 그대로예요
// (따라 하기는 자동 흰칠을 빼고 떼어 와서, 따라 하기로 하면 그 그림판의 자동 흰칠이 빠진 원본이 나갔어요)
const selfOf = (o, R, pc) => !!(pc && R && o.src !== 'snap' && activeCanvas() === pc);
async function edPre(o, R, m) {
  if (o.edits === 'orig') return null;
  const pc = editedOf(m); if (!pc) return null;
  if (!R || selfOf(o, R, pc)) return { ...(await preOf(pc)), pc };
  // 고친 그림판을 보관함에 안 보이는 그림으로 만들어 써요 (그림판으로 열어 검토하기·컷에 놓기와 같아요). 그림판 합치기는 보관함 목록에서 그림 크기를 읽어서,
  // 목록에 없는 임시 그림을 넣으면 크기가 0이 되어 빈 그림이 나왔어요
  const id = await flatMedia(pc, m), fm = state.project.media.find(x => x.id === id), { flatten } = await import('./image.js');
  if (!fm) throw new Error('그림판을 한 장으로 만들지 못했어요');
  try { return { base: await flatten({ ...R.c, layers: R.c.layers.map((l, i) => (i ? l : baseOf(R, fm))) }), cover: null, pc }; }
  finally { drop(id, false); }
}
// 일괄 처리의 자동 흰칠이 켜져 있으면 그림마다 새로 찾되, 그림판에 있던 자동 흰칠(손으로 고쳤을 수 있어요)도 함께 가려요
const mergeCz = (ed, r) => { const M = r && r.found ? r.canvas : null; return ed && ed.cover ? (M ? withCover(ed.cover, M) : ed.cover) : M; };
const withCover = (c, M) => { if (!M) return c; const d = mk(c.width, c.height), g = d.getContext('2d'); g.drawImage(c, 0, 0); g.drawImage(M, 0, 0, d.width, d.height); return d; };
// 움직이는 그림인지 (움직이는 WebP·PNG, 여러 장 GIF): 처리하면 첫 장만 남아서 손대지 않아요 (검수 4번)
async function animated(blob) {
  try {
    const info = imgInfo(await blobHead(blob)); if (info.fmt !== 'gif') return !!info.anim;
    if (typeof ImageDecoder === 'undefined') return true;   // 장 수를 셀 수 없으면 움직이는 그림으로 봐요
    const d = new ImageDecoder({ data: await blob.arrayBuffer(), type: 'image/gif' });
    try { await d.tracks.ready; await d.completed.catch(() => {}); return (d.tracks.selectedTrack ? d.tracks.selectedTrack.frameCount : 1) > 1; } finally { d.close(); }
  } catch (_) { return false; }
}
const ANIM = '움직이는 그림이라 손대지 않았어요 (처리하면 첫 장만 남아요)';
const animErr = () => Object.assign(new Error(ANIM), { anim: true });

// ---- 크기와 이름 ----
const SIZE = { long: ['긴 쪽 맞추기', [2048, 1536, 1280, 1024, 768], 2048], wide: ['폭 맞추기', [690, 720, 800, 1080], 800], high: ['높이 맞추기', [1280, 1600, 1920], 1280], pct: ['배율 (%)', [25, 50, 75, 150, 200], 50] };   // [이름, 자주 쓰는 값, 처음 값]
const sized = o => !!SIZE[o.size] && +o.sv > 0;
function sizeK(o, w, hh) {
  if (!sized(o)) return 1; const v = +o.sv, k = o.size === 'long' ? v / Math.max(w, hh) : o.size === 'wide' ? v / w : o.size === 'high' ? v / hh : v / 100;
  return o.size === 'pct' || o.grow ? k : Math.min(1, k);   // 작은 그림은 그대로 (키우기를 켜면 맞춰 키워요)
}
function resize(c, k) {
  if (Math.abs(k - 1) < 1e-3) return c;
  const W = Math.max(1, Math.round(c.width * k)), H = Math.max(1, Math.round(c.height * k));
  while (c.width > W * 2 && c.height > H * 2) { const d = mk(Math.ceil(c.width / 2), Math.ceil(c.height / 2)), g = d.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, d.width, d.height); c = d; }   // 많이 줄일 때는 반씩 (선이 깨지지 않게)
  const d = mk(W, H), g = d.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, W, H); return d;
}
const NAMES = [['', '원래 이름 그대로'], ['{폴더}_{번호:03}', '폴더 이름_001'], ['{이름}_{번호:03}', '원래 이름_001'], ['{번호:03}', '001, 002, 003 …']];
// 이름 규칙: {이름} 원래 이름, {폴더} 그림이 든 폴더 이름(맨 위면 작업 이름), {번호} 폴더마다 1부터({번호:03} = 001)
function nameOf(o, m, n) {
  const base = m.name.replace(/\.[a-z0-9]+$/i, ''); if (!o.name) return base;
  const f = m.folder && folderById(m.folder);
  return o.name.replace(/\{(이름|폴더|번호)(?::(\d{1,2}))?\}/g, (_, k, p) => k === '이름' ? base : k === '폴더' ? (f ? f.name : state.project.name) : String(n).padStart(+p || 1, '0')).replace(/[\\/:*?"<>|]+/g, ' ').trim() || base;
}

// ---- 한 장 만들기 ----
// 결과 = { blob, ext, found }. cover: 확인 창에서 본 흰칠(그림) / null(흰칠 안 함) / undefined(여기서 AI가 찾아요). pre: 그림판에서 검토한 것 { base: 흰칠 뺀 그림, cover: 흰칠만 }
// 차례: 따라 하기 → 자동 흰칠 찾기 → 배경 지우기 → 선화 → 화질 키우기 → 크기 → 보정 → 흰칠 얹기 → 워터마크 → (JPG면 흰 바탕) → 굽기(용량 맞추기)
//   흰칠과 인물 윤곽은 흰칠하기 전 원래 그림에서 찾아요 (흰칠한 그림으로 윤곽을 따면 흰칠 자리에 구멍이 나고, 선화는 흰칠 테두리를 선으로 그려요).
//   흰칠은 맨 끝에 다 된 그림 크기에 맞춰 얹어요. 그 사이 크기는 같은 비율로만 바뀌어서 자리가 그대로 맞고, 키우거나 줄여도 흰칠 테두리가 번지지 않아요.
//   배경을 지웠으면 인물 밖으로 나간 흰칠은 잘라요 (투명한 바탕에 흰 얼룩이 남지 않게)
const onWhite = c => { const d = mk(c.width, c.height), g = d.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, d.width, d.height); g.drawImage(c, 0, 0); return d; };
// 흰 바탕의 검은 선 → 투명 바탕의 검은 선 (투명 바탕 선만을 화질 키우기 모델에 흰 바탕으로 보낸 뒤 되돌려요)
function inkAlpha(c) { const g = c.getContext('2d', { willReadFrequently: true }), id = g.getImageData(0, 0, c.width, c.height), d = id.data; for (let i = 0; i < d.length; i += 4) { const a = 255 - Math.min(d[i], d[i + 1], d[i + 2]); d[i] = d[i + 1] = d[i + 2] = 0; d[i + 3] = a * d[i + 3] / 255; } g.putImageData(id, 0, 0); return c; }
async function makeOne(o, R, m, job, say, cover, pre) {
  const src = await mediaBlob(m.id); if (!src) throw new Error('그림 파일이 없어요');
  const ed = pre ? null : await edPre(o, R, m), P0 = pre || ed, anim = !P0 && await animated(src);   // 고친 그림판이 있으면 그 그림판 그대로 (검수 1번)
  let type = o.fmt === 'same' ? (EXT[src.type] ? src.type : 'image/png') : o.fmt, found = 0, missed = 0, tall = false;
  const ext0 = (m.name.match(/\.([a-z0-9]{2,4})$/i) || [])[1];
  if (!P0 && !(o.follow || o.cz || o.bg || o.line || o.up || sized(o) || (type !== src.type && !(anim && o.fmt === 'same')) || fxOn(o))) {   // 손대지 않는 그림은 파일 그대로 (지우기면 'NAI 정보 있음' 표시와 상관없이 살펴서 정보만 빼요. 투명도에 숨은 정보까지)
    const blob = o.meta === 'keep' ? src : await stripMeta(src);
    if (!fitMax(o.cap) || blob.size <= fitMax(o.cap)) return { blob, ext: blob.type !== src.type && EXT[blob.type] ? EXT[blob.type] : ext0 || EXT[type], found };   // 용량 맞추기: 넘는 그림만 다시 구워요
  }
  if (anim) throw animErr();   // 움직이는 그림은 다시 구우면 첫 장만 남아요 (검수 4번)
  let c = P0 ? P0.base : await prep(R, m, src), M = P0 ? P0.cover : null;
  if (o.cz && !pre) {
    M = cover;
    if (M === undefined) { const r = await AI.cz(c, job); found = r.found; missed = r.missed || 0; M = mergeCz(ed, r); }   // 그림판에 자동 흰칠이 벌써 있으면 새로 찾은 것과 합쳐요
    if (M) found = found || 1;
  }
  check(job);
  const mask = o.bg ? await AI.mask(c, job) : null;   // 인물 윤곽도 원래 그림에서 (멈추기는 AI 안에서 봐요)
  if (o.line) { c = await AI.line(c, o.lineM, +o.lineG || 1.4, o.line, job, (t, p) => say(t, p)); check(job); if (o.line === 'layer' && type === 'image/jpeg') type = 'image/png'; }
  if (mask) { const g = c.getContext('2d'); g.globalCompositeOperation = 'destination-in'; g.drawImage(mask, 0, 0, c.width, c.height); g.globalCompositeOperation = 'source-over'; if (type === 'image/jpeg') type = 'image/png'; }
  if (o.up) { const ink = o.line === 'layer'; c = await AI.up(ink ? onWhite(c) : c, o.up, 'sr6', job, (t, p) => say('화질 키우는 중', p)); if (ink) c = inkAlpha(c); }
  c = resize(c, sizeK(o, c.width, c.height));
  c = await adjApply(c, o, m.id);   // 보정: 흰칠보다 먼저 (흰칠은 정한 색 그대로)
  if (M) {   // 흰칠 얹기: 다 된 그림 크기에 맞춰서
    let cv = M; if (mask) { cv = mk(c.width, c.height); const g = cv.getContext('2d'); g.drawImage(M, 0, 0, c.width, c.height); g.globalCompositeOperation = 'destination-in'; g.drawImage(mask, 0, 0, c.width, c.height); }
    const g = c.getContext('2d'); g.save(); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.drawImage(cv, 0, 0, c.width, c.height);   // 앞 단계가 남긴 그리기 방식과 상관없이 위에
    if (mask) { g.globalCompositeOperation = 'source-atop'; g.drawImage(M, 0, 0, c.width, c.height); }   // 인물 가장자리처럼 반쯤 비치는 곳도 흰칠 색으로 (자른 흰칠만 얹으면 그 아래 그림이 비쳐 보여요)
    g.restore(); found = found || 1;
  }
  await wmDraw(c, o);   // 워터마크: 맨 위에
  if (type === 'image/webp' && Math.max(c.width, c.height) > WEBP_MAX) { type = src.type === 'image/jpeg' ? src.type : 'image/png'; tall = true; }   // WebP로 못 만드는 긴 그림은 R2 배포처럼 원래 형식으로 (검수 46번)
  if (type === 'image/jpeg') { const d = mk(c.width, c.height), g = d.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, d.width, d.height); g.drawImage(c, 0, 0); c = d; }   // JPG는 투명이 없어서 흰 바탕
  // NAI 정보: 지우기면 투명도 끝 비트에 숨은 정보까지 지워요. 남기기면 투명도는 그대로, PNG면 글자 칸도 옮겨 담아요
  // 용량 맞추기를 켰으면 넘지 않을 때까지 화질 → 크기 차례로 줄여 다시 구워요 (PNG는 고른 대로 크기를 줄이거나 형식을 바꿔요)
  let tx = null; const keepN = o.meta === 'keep', F = fitOf(o.cap), once = !keepN && !!fitMax(o.cap) && type !== 'image/jpeg';
  if (once) { const d = mk(c.width, c.height); d.getContext('2d').drawImage(c, 0, 0); clearStealth(d); c = d; }   // 용량을 맞추며 여러 번 구울 때마다 지우지 않게, 굽기 전에 한 번만 지운 그림으로 (검수 66번)
  const enc = async (t, q, k) => {
    let cc = k < 1 ? resize(c, k) : c; if (t === 'image/jpeg' && type !== 'image/jpeg') cc = onWhite(cc);
    let b = await canvasBlob(cc, t, q / 100, keepN || once); if (!b) throw new Error('그림을 만들지 못했어요 (너무 커요)');
    if (keepN && t === 'image/png') b = await withPngText(b, tx || (tx = await pngText(src)));
    return b;
  };
  const r = await fitEncode(enc, type, o.q, { max: fitMax(o.cap), png: F.png, w: c.width, h: c.height });
  if (!r.fit) throw Object.assign(new Error(fitFail(r, F.mb)), { tall: r.why === 'tall' });   // tall: 끝 알림에 고르는 법을 덧붙여요 (검수 46번)
  return { blob: r.blob, ext: EXT[r.type], found, missed, fit: fitMax(o.cap) ? r : null, tall, ed: !!ed };
}
// 그림판에서 검토한 그림판 → 흰칠을 뺀 그림과 흰칠만 (흰칠은 맨 끝에 얹어요. 전체 보정은 화면처럼 흰칠에도 입혀요)
async function preOf(pc) {
  const { flatten } = await import('./image.js'), auto = pc.layers.filter(isAuto);
  return { base: await flatten({ ...pc, layers: pc.layers.filter(l => !isAuto(l)) }), cover: auto.length ? await flatten({ ...pc, layers: auto, bg: '' }) : null };
}

// ---- 돌리기 ----
let RUN = null;   // 도는 일 { job, phase: find | review | make, at, of }
const stopRun = () => { if (!RUN) return; RUN.stop = true; if (RUN.job && RUN.job.state === 'run') { RUN.job.stop = true; RUN.job.text = '멈추는 중'; } emit(); };   // AI 팩을 준비하는 중에 눌러도 멈춰요
// 한 바퀴: 그림마다 fn. 한 장이 안 돼도 다음 그림으로. 결과 { got, fails, stopped } (전체가 안 되면 null)
async function pass(title, list, fn) {
  const got = [], failed = [], why = new Map(); let fails = 0, job = null;   // why: 그림 id → { t: 까닭, anim: 움직이는 그림 } (끝 알림에 이름과 까닭을 적어요, 검수 46번)
  try {
    await runJob(`${title} (${list.length}장)`, async (j, say) => {
      job = RUN.job = j; RUN.of = list.length; if (RUN.stop) j.stop = true;
      for (let i = 0; i < list.length; i++) {
        check(j); const m = list[i], line = `${i + 1} / ${list.length}: ${m.name}`; RUN.at = i; say(line, i / list.length);
        try { const r = await fn(m, j, (t, p) => say(`${line} (${t})`, (i + (p || 0)) / list.length)); if (r) got.push(r); }
        catch (e) { if (j.stop || e.message === 'stop') throw e; fails++; failed.push(m); why.set(m.id, { t: e.message || '실패', anim: !!e.anim, tall: !!e.tall }); logErr('일괄 처리', `${m.name}: ${e.message || '실패'}`, e.detail || ''); }
      }
      say('마무리하는 중', 1);
    });
  } catch (e) { toast('일괄 처리를 끝내지 못했어요. ' + (e.message || ''), 'err'); return null; }
  return { got, fails, failed, why, stopped: !!job && job.state === 'stop' };
}
// 멈췄을 때: 처리한 것만 이어서 할지 물어요
const askPart = (title, text, ok) => new Promise(res => dialog({ title, body: h('p.dlg-text', null, text), onClose: v => res(!!v), buttons: [{ label: '버리기' }, { label: ok, primary: true, value: true }] }));
const label = o => { const r = o.recipe && recipes().find(x => x.id === o.recipe); return r && !changed(r, o) ? r.name : ''; };
const changed = (r, o = B) => OPT.some(k => JSON.stringify(r.opts[k] ?? DEF[k]) !== JSON.stringify(o[k] ?? DEF[k]));

// '보관함의 원래 그림으로'는 한 번 쓰면 '그림판에서 고친 대로'로 돌아가요 (검수 1번: 다음 일괄 처리·R2 배포에 흰칠 전 원본이 모르게 나가지 않게)
function origOnce(o) { if (o.edits !== 'orig' || B.edits !== 'orig') return; B.edits = 'canvas'; keep(); emit(); }
async function start() {
  if (RUN) { toast('일괄 처리가 이미 돌고 있어요. 멈추려면 \'멈추기\'를 눌러요.'); return; }
  const o = clone(B), all = targets(o), R = refOf(o), name = label(o);   // 도는 동안 설정을 바꿔도 이번 일은 처음 설정대로
  if (!all.length) { toast('처리할 그림이 없어요.', 'err'); return; }
  if (o.follow && !R) { toast('따라 할 그림판이 없어요. 이미지 작업실에서 그림 한 장을 먼저 손봐 주세요.', 'err'); return; }
  if (fxCheck(o)) { toast(fxCheck(o), 'err'); return; }   // 워터마크를 켰는데 얹을 것이 없으면
  const need = [o.bg && 'isnet', o.line && 'line' + o.lineM, o.up && 'sr6', ...(o.cz ? ['deep', 'deepn', censorCfg().model === 'precise' ? 'segM' : 'segN', 'samE', 'samD'] : [])].filter(Boolean);
  const pid = state.project.id; let items = null, found = null;
  RUN = { job: null, phase: 'prep', at: 0, of: all.length }; emit();
  try {
    if (need.length && !await AI.packs(need)) return;
    if (RUN.stop) { toast('멈췄어요. 저장한 그림은 없어요.'); return; }
    let list = all, covers = null;
    if (o.cz && o.review && o.revIn === 'tabs') { RUN = null; emit(); await startTabs(o, all, R, name, pid); origOnce(o); return; }   // 그림판으로 열어서 검토하기 (찾기는 이미지 작업실의 AI 일로 돌아요)
    if (o.cz && o.review) {   // 자동 흰칠을 먼저 모두 찾고, 확인 창에서 보고 고친 뒤 만들어요
      RUN.phase = 'find';
      const r = await pass('자동 흰칠 찾기', all, (m, job) => findOne(o, R, m, job)); if (!r) return;
      items = r.got; found = r;   // 찾다가 못 한 그림도 끝 알림에 적어요
      if (!items.length && !r.stopped) { toast('흰칠을 찾지 못했어요. 오류 기록을 봐 주세요.', 'err'); return; }
      if (r.stopped && !(items.length && await askPart('찾기를 멈췄어요', `${all.length}장 가운데 ${items.length}장을 찾았어요. 찾은 ${items.length}장만 확인하고 저장할까요?`, `${items.length}장만 확인하기`))) { if (!items.length) toast('멈췄어요. 저장한 그림은 없어요.'); return; }
      RUN.phase = 'review'; emit();
      if (!await review(items, R, o)) { toast('흰칠 확인을 그만뒀어요. 저장한 그림은 없어요.'); return; }
      list = items.filter(x => !x.skip).map(x => x.m); covers = new Map(items.map(x => [x.m.id, x]));
      if (!list.length) { toast('저장할 그림이 없어요. 모두 저장에서 뺐어요.'); return; }
    }
    RUN.phase = 'make'; RUN.stop = false; emit();   // 찾기를 멈춘 뒤 이어서 하기로 했으면 여기서는 새로 돌아요
    if (o.edits === 'orig') o.edOnce = list.filter(m => editedOf(m)).length;   // '보관함의 원래 그림으로'는 이번 한 번만 (끝 알림에 적어요)
    if (await makeAll(o, R, list, { name, pid, covers, before: found })) origOnce(o);
  } finally { RUN = null; if (items) items.forEach(x => URL.revokeObjectURL(x.thumb)); emit(); }
}
// 만들어서 내보내기: 그림마다 makeOne. covers = 확인 창에서 본 흰칠, pres = 그림판에서 검토한 그림판 (mediaId → 그림판)
async function makeAll(o, R, list, { name, pid, covers, pres, before = null }) {
  const count = new Map(), taken = new Set();
  const r = await pass(name || '일괄 처리', list, async (m, job, say) => {
    const it = covers && covers.get(m.id), cv = it ? (it.mask ? await createImageBitmap(it.mask) : null) : undefined, pc = pres && pres.get(m.id);
    if (pc && !state.project.canvases.includes(pc)) throw new Error('검토하던 그림판을 지웠어요');
    let x; try { x = await makeOne(o, R, m, job, say, cv, pc ? await preOf(pc) : undefined); } finally { if (cv) cv.close(); }
    const dir = o.flat ? '' : folderPath(m.folder), n = (count.get(dir) || 0) + 1; count.set(dir, n);
    const base = nameOf(o, m, n); let file = base + '.' + x.ext;
    for (let k = 2; taken.has(dir + '/' + file.toLowerCase()); k++) file = `${base} (${k}).${x.ext}`;   // 같은 이름이면 (2), (3)
    taken.add(dir + '/' + file.toLowerCase());
    return { dir, name: file, blob: x.blob, ext: x.ext, m, found: pc ? pc.layers.some(isAuto) : x.found, missed: x.missed || 0, fit: x.fit, tall: x.tall, ed: x.ed || !!pc };
  });
  if (!r) return false;
  if (before) { r.failed = [...before.failed, ...r.failed]; r.fails += before.fails; before.why.forEach((v, k) => r.why.set(k, v)); }
  if (!r.got.length && !r.stopped) { toast(`하나도 처리하지 못했어요.${failText(r.failed, r.why)}`, 'err'); return false; }
  if (r.stopped && !(r.got.length && await askPart('일괄 처리를 멈췄어요', `${list.length}장 가운데 ${r.got.length}장을 처리했어요. 처리한 ${r.got.length}장만 ${o.out === 'r2' ? 'R2로 배포할' : o.out === 'bin' ? '보관함에 넣을' : '저장할'}까요?`, `${r.got.length}장만 ${o.out === 'r2' ? '배포' : o.out === 'bin' ? '넣기' : '저장'}`))) { if (!r.got.length) toast('멈췄어요. 저장한 그림은 없어요.'); return false; }
  // 검토를 끈 경우에도 윤곽 실패를 이미 아는 그림은 내보내기 전에 알려요.
  if (!covers && !pres && !await confirmMissed(r.got)) return false;
  await deliver(pres ? { ...o, cz: true } : o, r.got, { pid, name, fails: r.fails, failed: r.failed, why: r.why, left: r.stopped ? list.filter(m => !r.got.some(x => x.m === m) && !r.failed.includes(m)) : [], touched: !!(pres || o.follow || o.bg || o.line || o.up || sized(o) || o.fmt !== 'same' || fxOn(o) || fitOf(o.cap).on) });
  return true;
}

// ---- 그림판으로 열어서 검토하기 ----
// 그림마다 그림판(탭)을 열고(따라 하기면 그 그림판 모양대로) 보이는 그대로 자동 흰칠을 얹은 뒤, 이미지 작업실의 검토 줄에서 봐요.
// 다 보면 검토 줄의 '모두 확인했어요 → 일괄 처리 마저 하기'(또는 여기의 같은 단추)로 그림판 그대로 나머지 일을 해요. PARK = 기다리는 일
// 기다리는 일은 작업에 같이 저장해요 (p.batchPark = { o, name, items }): 창을 닫았다 켜거나 다른 작업에 다녀와도 '마저 하기'가 선화·크기·이름·받을 곳까지 그대로 해요.
// 따라 하기 그림판은 열어 둔 그림판에 이미 들어 있어서 담지 않아요. 되돌리기 기록에도 같이 고쳐서, 되돌려도 기다리는 일이 엇갈리지 않아요
const parkGet = () => { const k = state.project.batchPark; return k && Array.isArray(k.items) ? { ...k, pid: state.project.id } : null; };
function parkSet(v) { patchMedia(null, { batchPark: v ? { o: { ...v.o, snap: null }, name: v.name || '', items: v.items } : undefined }); park(); }
onChange(() => { if (!!parkGet() !== !!czFinish.run) park(); });   // 작업을 열면 그 작업의 기다리는 일로 검토 줄 단추를 맞춰요
const MAX_OPEN = 30;   // 이미지 작업실이 한 번에 여는 그림판 수와 같아요 (메모리)
async function startTabs(o, all, R, name, pid) {
  if (czRunning()) { toast('이미지 작업실에서 열린 그림판 모두 자동 흰칠이 돌고 있어요. 끝난 뒤에 다시 시작해 주세요.', 'err'); return; }   // 그림판만 열리고 흰칠 없이 남지 않게
  let list = all;
  if (list.length > MAX_OPEN && !await confirmBox('그림판으로 열어서 검토하기', `그림판은 한 번에 ${MAX_OPEN}개까지 열어요. 앞의 ${MAX_OPEN}장만 열어서 검토할까요? 나머지 ${list.length - MAX_OPEN}장은 다음에 하거나, '확인 창에서'로 한꺼번에 볼 수 있어요.`, `${MAX_OPEN}장 열기`)) return;
  list = list.slice(0, MAX_OPEN);
  if (parkGet() && !await confirmBox('검토하던 일괄 처리', '그림판에서 검토하던 일괄 처리가 있어요. 그것은 그만두고 새로 열까요? 열어 둔 그림판은 그대로 남아요.', '새로 열기')) return;
  const P = state.project, made = [], base = n => n.replace(/\.[a-z0-9]+$/i, ''), fmOf = new Map();
  if (R) for (const m of list) { const pc = o.edits !== 'orig' && editedOf(m); if (pc && !selfOf(o, R, pc)) fmOf.set(m.id, await flatMedia(pc, m)); }   // 따라 하기: 고친 그림판을 한 장으로 만들어 맨 아래에
  for (const m of list) {
    let c;
    const pc = o.edits !== 'orig' && editedOf(m), self = selfOf(o, R, pc);   // 그림판에서 고친 그림은 그 그림판 그대로 (검수 1번). 따라 할 그림판이 바로 그 그림판이면 자동 흰칠까지 그대로
    if (R && !self) { const fm = pc ? P.media.find(x => x.id === fmOf.get(m.id)) : null; c = clone(R.c); c.id = uid('c'); c.layers = c.layers.map((l, i) => ({ ...(i ? l : baseOf(R, fm || m)), id: uid('l') })); P.canvases.push(c); }   // 따라 하기: 그 그림판 모양에 이 그림을 맨 아래로
    else if (pc) { c = clone(pc); c.id = uid('c'); c.layers = c.layers.map(l => ({ ...l, id: uid('l') })); delete c.czr; delete c.from; P.canvases.push(c); }
    else { c = newCanvas('', m.w, m.h); addLayer(c, m); }
    c.name = base(m.name); c.src = m.id; made.push({ cid: c.id, mid: m.id });
  }
  P.activeCanvas = made[0].cid; P.sel = null; commit(`일괄 처리: 그림 ${made.length}장을 그림판으로 열기`);
  parkSet({ o, name, items: made }); settings.set('room', 'image');
  const r = await censorTabs(made.map(x => x.cid), { src: 'view', mask: (c, j, say) => AI.cz(c, j, say), title: `자동 흰칠 (일괄 처리 ${made.length}장)` });
  if (!r) {   // 찾지 못했으면 연 그림판을 '아직 찾지 않음'으로 남겨요: 검토 줄에 나오고, 마저 하기 전에 물어봐요 (흰칠 없이 그냥 저장되지 않게)
    const P1 = state.project, cs = made.map(x => P1.canvases.find(c => c.id === x.cid)).filter(c => c && !c.czr); cs.forEach(c => { c.czr = { ok: false, hit: false, none: true }; });
    if (cs.length && P1 === P) { RV.on = true; commit('일괄 처리: 흰칠을 찾지 않은 그림판 표시'); }
    toast('흰칠을 찾지 않았어요. 열어 둔 그림판에서 AI 칸의 \'열린 그림판 모두 자동 흰칠\'로 다시 하거나, 가리기 붓으로 직접 가린 뒤 \'일괄 처리 마저 하기\'를 눌러요.');
  }
}
// 검토 줄의 마지막 단추를 '일괄 처리 마저 하기'로 (기다리는 일이 없으면 보통 내보내기로 돌아가요)
function park() { const K = parkGet(); Object.assign(czFinish, K ? { label: '일괄 처리 마저 하기', ids: new Set(K.items.map(x => x.cid)), run: finishTabs } : { label: '', ids: null, run: null }); emit(); }
const parkTabs = () => { const P = state.project, K = parkGet(); return !K ? [] : K.items.map(x => ({ c: P.canvases.find(c => c.id === x.cid), m: P.media.find(m => m.id === x.mid) })).filter(x => x.c && x.m); };
// 검토한 그림판 그대로 나머지 일을 해요 (흰칠·따라 하기는 그림판에 이미 들어 있어요)
async function finishTabs() {
  const K = parkGet(); if (!K) return; if (RUN) { toast('일괄 처리가 이미 돌고 있어요.'); return; }
  const its = parkTabs(); if (!its.length) { toast('검토하던 그림판이 없어요. 모두 지웠나요?', 'err'); parkSet(null); return; }
  if (czBusy(its.map(x => x.c)).length) { toast('아직 자동 흰칠을 찾는 중이에요. 다 찾은 뒤에 검토 줄에서 확인하고 눌러 주세요.'); return; }   // 흰칠 없이 저장되지 않게
  const { exportGuard } = await import('./image.js'); if (exportGuard.ask && !await exportGuard.ask(its.map(x => x.c))) return;   // 확인하지 않은 그림판이 있으면 물어요
  const { o, name, pid } = K, o2 = { ...o, cz: false, follow: false };
  const need = [o2.bg && 'isnet', o2.line && 'line' + o2.lineM, o2.up && 'sr6'].filter(Boolean); if (need.length && !await AI.packs(need)) return;
  RUN = { job: null, phase: 'make', at: 0, of: its.length }; emit();
  let ok = false;
  try { ok = await makeAll(o2, null, its.map(x => x.m), { name, pid, pres: new Map(its.map(x => [x.m.id, x.c])) }); } finally { RUN = null; emit(); }
  if (!ok) return;
  const ids = new Set(its.map(x => x.c.id)); if (state.project.id === pid) parkSet(null);
  if (await confirmBox('검토한 그림판 닫기', `저장을 마쳤어요. 검토에 쓴 그림판 ${ids.size}개를 닫을까요? 보관함의 원래 그림은 그대로예요. 되돌리기로 다시 열 수 있어요.`, '닫기')) {
    const P = state.project, keep = P.canvases.filter(c => !ids.has(c.id)), gone = P.canvases.filter(c => ids.has(c.id)); P.canvases = keep; if (!keep.some(c => c.id === P.activeCanvas)) { P.activeCanvas = (keep[0] || {}).id || null; P.sel = null; }
    if (!keep.some(c => c.czr)) RV.on = false; commit(`검토한 그림판 ${ids.size}개 닫기`);
    (await import('./image.js')).freePics(gone);   // 닫은 그림판의 그림(바탕·흰칠)도 메모리에서 내려요 (다른 그림판 모두 지우기처럼. 30장씩 검토해도 판마다 쌓이지 않게)
  }
}
// 결과를 내보내요: 파일로(ZIP·폴더) / 보관함의 새 폴더에(원래 폴더 모양 그대로) / 둘 다
// 끝 알림의 못 한 그림: 이름과 까닭(첫 문장)을 두 장까지. 움직이는 그림은 따로 알려요 (검수 4·46번)
const why1 = t => { const s = String(t || '실패').split(/(?<=요)[.!]?\s+|(?<=[.!])\s+/)[0].replace(/[.!]$/, '').replace(/\s*\([^()]*\)/g, ''); return s.length > 70 ? s.slice(0, 68) + '…' : s; };   // 괄호 안에 넣으니 까닭 속 괄호는 빼요 (자세한 것은 오류 기록에)
function failText(failed = [], why = new Map()) {
  const an = failed.filter(m => (why.get(m.id) || {}).anim), rest = failed.filter(m => !an.includes(m)), names = L => L.slice(0, 2).map(m => `'${m.name}'`).join(', ') + (L.length > 2 ? ` 외 ${L.length - 2}장` : '');
  return (an.length ? ` 움직이는 그림 ${an.length}장(${names(an)})은 처리하면 첫 장만 남아서 손대지 않았어요.` : '')
    + (rest.length ? ` ${rest.length}장은 하지 못했어요: ${rest.slice(0, 2).map(m => `'${m.name}'(${why1((why.get(m.id) || {}).t)})`).join(', ')}${rest.length > 2 ? ` 외 ${rest.length - 2}장` : ''}. 오류 기록에도 남겼어요.` : '')
    + (rest.some(m => (why.get(m.id) || {}).tall) ? " 아주 긴 그림은 용량 맞추기의 'PNG가 넘을 때'에서 '크기를 줄여서 PNG 그대로'나 'JPG로 바꿔서 맞추기'를 골라 주세요." : '');
}
async function deliver(o, out, { pid, name, fails, failed = [], why = new Map(), left = [], touched = true }) {
  const n = out.length, hits = out.filter(x => x.found).length, msg = [];
  let to = o.out;
  if (to === 'r2') {   // R2로 배포: 처리본은 올리고, 손대지 않은 것은 R2 안에서 복사해요. 실패한 그림은 보류돼요 (ui/r2.js)
    if (state.project.id !== pid) { toast('도는 동안 다른 작업으로 바뀌어서 R2로 배포하지 못했어요. 그 작업에서 다시 해 주세요.', 'err'); return; }
    (await import('../ui/r2.js')).deployBatch({ out, failed, left, name, preset: o.r2Preset || '', plain: x => !touched && !x.found && !x.ed, cap: fitMax(o.cap), why });   // plain = 흰칠할 곳이 없어서 원본 그대로인 그림 (그림판에서 고친 그림은 처리본을 올려요). cap = 용량 맞추기 한도 (배포가 다시 굽지 않게)
    return;
  }
  if (to !== 'file' && state.project.id !== pid) { toast('도는 동안 다른 작업으로 바뀌어서, 보관함 대신 파일로 저장해요.', 'err'); to = 'file'; }
  if (to !== 'file') { const f = await toBin(out, name); msg.push(`보관함의 '${f}' 폴더에 ${n}장을 넣었어요.`); }
  if (to !== 'bin') {
    const r = await saveFiles(out.map(x => ({ name: (x.dir ? x.dir + '/' : '') + x.name, blob: x.blob })), `${state.project.name} ${name || '일괄 처리'}.zip`);
    if (r) msg.push(r === 'dir' ? `그림 ${n}장을 고른 폴더에 저장했어요.` : `그림 ${n}장을 ZIP으로 묶어 저장했어요.`);
  }
  const talls = out.filter(x => x.tall), eds = out.filter(x => x.ed).length;
  if (msg.length) toast(msg.join(' ') + (o.cz ? ` 자동 흰칠은 ${hits}장에 들어갔어요.` : '') + (eds ? ` 그림판에서 고친 ${eds}장은 고친 대로 했어요.` : '') + (o.edOnce ? ` 그림판에서 고친 ${o.edOnce}장은 보관함의 원래 그림으로 했어요. 다음 일괄 처리는 다시 '그림판에서 고친 대로'예요.` : '') + fitTail(out, o.cap)
    + (talls.length ? ` 너무 길어서 WebP로 만들 수 없는 그림 ${talls.length}장(${talls.slice(0, 2).map(x => `'${x.m.name}'`).join(', ')}${talls.length > 2 ? ' 등' : ''})은 원래 형식으로 저장했어요. WebP는 긴 쪽 ${WEBP_MAX}px까지예요.` : '') + (fails ? failText(failed, why) : ''));
}
async function toBin(out, name) {
  const base = (name || '일괄 처리') + ' 결과'; let fname = base;
  for (let i = 2; folders().some(f => !f.parent && f.name === fname); i++) fname = `${base} ${i}`;
  const root = ensureFolder(fname, null), free = hold(); let n = 0;   // 넣는 동안은 되돌리기를 쉬어요
  try { for (const x of out) { try { await addMedia(new File([x.blob], x.name, { type: x.blob.type }), ensureFolder(x.dir, root), { meta: await hasMeta(x.blob) }); n++; } catch (e) { logErr('일괄 처리', `${x.name}: 보관함에 넣지 못했어요`, e.message || ''); } } }
  finally { free(); commit(`일괄 처리 결과 ${n}장 넣기`); }
  return fname;
}

// ---- 자동 흰칠 확인 ----
// 찾기: 그림마다 가린 곳(그림)과 미리보기만 남겨요. 바탕은 확인 창과 만들 때 다시 만들어요 (수백 장이어도 메모리가 넘치지 않게)
const needsCheck = x => x.missed > 0 && !x.skip && !x.checked;
function confirmMissed(items) {
  const left = items.filter(needsCheck);
  if (!left.length) return true;
  const n = left.reduce((s, x) => s + x.missed, 0);
  const names = left.slice(0, 3).map(x => x.m?.name || x.name).join(', ');
  return confirmBox('흰칠 미처리 확인', `${left.length}장(${names}${left.length > 3 ? ' 등' : ''})에서 자동으로 칠하지 못한 곳이 ${n}곳 있어요. 직접 확인하지 않은 채 저장할까요?`, '그래도 저장', true);
}
function reviewTag(it) {
  if (it.skip) return ['.skip', '저장 안 함'];
  if (it.checked) return ['.fix', '확인 끝'];
  if (it.missed) return ['.miss', (it.found ? '일부 미처리 ' : '윤곽 실패 ') + it.missed + '곳'];
  if (it.edited) return ['.fix', '고침'];
  return it.found ? ['', '가림'] : ['.miss', '못 찾음'];
}
async function findOne(o, R, m, job) {
  const src = await mediaBlob(m.id); if (!src) throw new Error('그림 파일이 없어요');
  const ed = await edPre(o, R, m); if (!ed && await animated(src)) throw animErr();   // 그림판에서 고친 그림은 그 그림판 그대로 (검수 1번)
  const c = ed ? ed.base : await prep(R, m, src), r = await AI.cz(c, job), M = mergeCz(ed, r), mask = M ? await toBlob(M) : null, mc = M || r.canvas || c;   // 그림판의 자동 흰칠은 새로 찾은 것과 합쳐요
  return { m, found: M ? r.found || 1 : 0, missed: r.missed || 0, spots: r.spots || [], checked: false, mw: mc.width, mh: mc.height, mask, orig: mask, thumb: await thumbOf(c, M), edited: false, skip: false };
}
async function thumbOf(c, M) {
  const k = Math.min(1, 240 / Math.max(c.width, c.height)), t = mk(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k))), g = t.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, t.width, t.height); if (M) g.drawImage(M, 0, 0, t.width, t.height);
  return URL.createObjectURL(await toBlob(t, 'image/webp', 0.85));
}
// 확인 창: 왼쪽 목록에서 그림을 고르고, 붓으로 더 칠하거나(B) 지워요(E). ←/→로 넘기고, 다 보면 '확인하고 저장'. 결과: true(저장) / false(그만두기)
function review(items, R, o = B) {
  return new Promise(res => {
    const col = censorCfg().color || '#ffffff';
    let at = 0, tool = 'paint', size = 28, tint = true, cur = null, seq = 0, hover = null, done = false;
    const list = h('div.czr-list', { role: 'listbox', 'aria-label': '흰칠한 그림' });
    const view = h('canvas.czr-canvas'), box = h('div.czr-view', null, view), info = h('span.czr-info');
    const tb = (id, t, k) => h('button.btn.small', { 'data-tool': id, title: `${t} (${k})`, onclick: () => setTool(id) }, t);
    const sizeIn = h('input', { type: 'range', min: 4, max: 160, value: size, 'aria-label': '붓 굵기', title: '붓 굵기 ([ ])', oninput: e => { size = +e.target.value; } });
    const skipIn = h('input', { type: 'checkbox', onchange: e => { items[at].skip = e.target.checked; drawList(); } });
    const checked = h('input', { type: 'checkbox', onchange: () => { items[at].checked = checked.checked; drawList(); draw(); } });
    const checkLabel = h('label.check', { title: 'AI가 칠하지 못한 곳을 직접 살펴본 뒤 표시해요.' }, checked, '직접 확인함');
    const nextMiss = h('button.btn.small', { onclick: () => {
      const i = items.findIndex((x, i) => i > at && needsCheck(x));
      const next = i < 0 ? items.findIndex(needsCheck) : i;
      if (next !== at) go(next);
    } }, '다음 미처리');
    const bar = h('div.czr-bar', null, tb('paint', '칠하기', 'B'), tb('erase', '지우기', 'E'), h('label.czr-size', null, '굵기', sizeIn), h('span.tool-vsep'),
      h('button.btn.small', { title: '방금 칠한 것 되돌리기 (Ctrl+Z)', onclick: () => undoStep() }, '되돌리기'),
      h('button.btn.small', { title: 'AI가 찾은 그대로', onclick: () => restore() }, '처음대로'),
      h('button.btn.small', { title: '이 그림의 흰칠을 모두 지워요', onclick: () => clearAll() }, '모두 지우기'), h('span.tool-vsep'),
      h('label.check', null, h('input', { type: 'checkbox', checked: tint, onchange: e => { tint = e.target.checked; draw(); } }), '가린 곳을 분홍으로 보기'),
      h('label.check', null, skipIn, '이 그림은 저장하지 않기'), checkLabel);
    const nav = h('div.czr-nav', null, h('button.btn.small', { title: '앞 그림 (←)', onclick: () => go(at - 1) }, '◀ 앞 그림'), nextMiss, info, h('button.btn.small', { title: '다음 그림 (→)', onclick: () => go(at + 1) }, '다음 그림 ▶'));
    const d = dialog({ title: `자동 흰칠 확인 (${items.length}장)`, dismiss: false, body: h('div.czr', null, list, h('div.czr-main', null, bar, box, nav)),
      buttons: [{ label: '그만두기', run: () => { cancel(); return false; } }, { label: '확인하고 저장', primary: true, run: () => { finish(); return false; } }] });
    d.el.classList.add('czr-dlg');
    const close = ok => { if (done) return; done = true; document.removeEventListener('keydown', onKey, true); ro.disconnect(); d.close(); res(ok); };
    const finish = async () => { await flush(); const n = items.filter(x => !x.skip).length; if (!n) { toast('저장할 그림이 없어요. \'이 그림은 저장하지 않기\'를 풀어 주세요.', 'err'); return; } if (await confirmMissed(items)) close(true); };
    const cancel = async () => { if (await confirmBox('흰칠 확인 그만두기', '찾은 결과를 버리고 그만둘까요? 아무것도 저장하지 않아요.', '그만두기', true)) close(false); };
    function setTool(t) { tool = t; bar.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t)); draw(); }
    function drawList() {
      list.replaceChildren(...items.map((it, i) => {
        const [cls, text] = reviewTag(it);
        return h('button.czr-item' + (i === at ? '.on' : '') + (it.skip ? '.skip' : ''), { role: 'option', 'aria-selected': String(i === at), title: it.m.name + ' · ' + text, onclick: () => go(i) },
          h('img', { src: it.thumb, alt: '' }), h('span.czr-name', null, it.m.name), h('span.czr-tag' + cls, null, text));
      }));
      const it = items[at];
      skipIn.checked = !!it.skip;
      checkLabel.hidden = !it.missed;
      checked.disabled = !!it.skip || cur?.it !== it;
      checked.checked = !!it.checked;
      const on = list.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
      const miss = items.filter(x => !x.found && !x.missed && !x.edited && !x.skip).length;
      const left = items.filter(needsCheck).length;
      nextMiss.hidden = !left;
      info.textContent = `${at + 1} / ${items.length}` + (left ? ` · 미처리 ${left}장` : '') + (miss ? ` · 못 찾은 그림 ${miss}장` : '') + ' · ' + it.m.name;
    }
    // 화면: 바탕(화면 크기로 줄인 것) 위에 가린 곳. 분홍으로 보기면 반투명 분홍
    function draw() {
      if (!cur) return; const g = view.getContext('2d'), W = view.width, H = view.height;
      g.clearRect(0, 0, W, H); g.drawImage(cur.bd, 0, 0);
      if (tint) { const t = cur.tt || (cur.tt = mk(W, H)), tg = t.getContext('2d'); tg.globalCompositeOperation = 'copy'; tg.drawImage(cur.mk, 0, 0, W, H); tg.globalCompositeOperation = 'source-in'; tg.fillStyle = '#ff3fa4'; tg.fillRect(0, 0, W, H); g.globalAlpha = 0.6; g.drawImage(t, 0, 0); g.globalAlpha = 1; }
      else g.drawImage(cur.mk, 0, 0, W, H);
      // 윤곽을 못 딴 자리: 주황 점선 네모 (직접 확인함을 누르기 전까지)
      if (cur.it.spots && cur.it.spots.length && !cur.it.checked) { g.save(); g.setLineDash([6, 4]); g.lineWidth = 2 * (devicePixelRatio || 1); g.strokeStyle = '#ff8a1f'; for (const [x, y, w, hh] of cur.it.spots) g.strokeRect(x * W - 4, y * H - 4, w * W + 8, hh * H + 8); g.restore(); }
      if (hover) { const k = W / cur.dw; g.beginPath(); g.arc(hover.x * k, hover.y * k, size * k / 2, 0, Math.PI * 2); g.strokeStyle = tool === 'erase' ? '#19c3d6' : '#ffd25a'; g.lineWidth = 1.5; g.stroke(); }
    }
    function fit() {
      if (!cur) return; const r = box.getBoundingClientRect(), c = cur.c, k = Math.min((r.width - 12) / c.width, (r.height - 12) / c.height, 2), dpr = devicePixelRatio || 1;
      cur.dw = Math.max(1, Math.round(c.width * k)); cur.dh = Math.max(1, Math.round(c.height * k));
      view.width = Math.round(cur.dw * dpr); view.height = Math.round(cur.dh * dpr); view.style.width = cur.dw + 'px'; view.style.height = cur.dh + 'px';
      cur.bd = mk(view.width, view.height); const g = cur.bd.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, view.width, view.height); cur.tt = null; draw();
    }
    // 고친 것을 담아 둬요 (가린 곳 그림과 목록의 미리보기)
    async function flush() {
      const c = cur; if (!c || !c.dirty) return; c.dirty = false;
      const s = mk(48, 48), sg = s.getContext('2d'); sg.drawImage(c.mk, 0, 0, 48, 48);
      const any = sg.getImageData(0, 0, 48, 48).data.some((v, i) => i % 4 === 3 && v > 0);
      c.it.mask = any ? await toBlob(c.mk) : null; c.it.edited = true;
      URL.revokeObjectURL(c.it.thumb); c.it.thumb = await thumbOf(c.bd, any && c.mk); drawList();
    }
    async function go(i) {
      if (i < 0 || i >= items.length || done) return;
      const tok = ++seq; await flush(); if (tok !== seq) return;
      at = i; drawList(); info.textContent += ' · 불러오는 중';
      const it = items[i], src = await mediaBlob(it.m.id); let c;
      try { const ed = await edPre(o, R, it.m); c = ed ? ed.base : await prep(R, it.m, src); } catch (e) { cur = null; view.getContext('2d').clearRect(0, 0, view.width, view.height); toast(`${it.m.name} 그림을 열지 못했어요.`, 'err'); return; }
      const M = mk(it.mw, it.mh); if (it.mask) { const b = await createImageBitmap(it.mask); M.getContext('2d').drawImage(b, 0, 0); b.close(); }
      if (tok !== seq) return;
      cur = { it, c, mk: M, undo: [], dirty: false }; fit(); drawList();
    }
    const mg = () => cur.mk.getContext('2d', { willReadFrequently: true });
    // 붓질 자체는 검토 완료가 아니에요. 확인 후 수정하거나 되돌리면 다시 확인해요.
    function uncheck() { if (cur.it.checked) { cur.it.checked = false; drawList(); draw(); } }
    const snap = () => { uncheck(); cur.undo.push(mg().getImageData(0, 0, cur.mk.width, cur.mk.height)); while (cur.undo.length > Math.max(2, Math.min(12, 160e6 / (cur.mk.width * cur.mk.height * 4)))) cur.undo.shift(); cur.dirty = true; };   // 큰 그림은 되돌리기 칸을 줄여요 (메모리)
    function undoStep() { if (!cur || !cur.undo.length) return; uncheck(); mg().putImageData(cur.undo.pop(), 0, 0); cur.dirty = true; draw(); }
    async function restore() { if (!cur) return; snap(); const g = mg(); g.clearRect(0, 0, cur.mk.width, cur.mk.height); if (cur.it.orig) { const b = await createImageBitmap(cur.it.orig); g.drawImage(b, 0, 0); b.close(); } draw(); await flush(); cur.it.edited = false; drawList(); }
    function clearAll() { if (!cur) return; snap(); mg().clearRect(0, 0, cur.mk.width, cur.mk.height); draw(); }
    // 붓: 화면 좌표 → 가린 곳 그림 좌표
    const at2 = e => { const r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    function dab(a, b) {
      const g = mg(), k = cur.mk.width / cur.dw; g.save(); g.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over'; g.fillStyle = g.strokeStyle = col; g.lineCap = g.lineJoin = 'round'; g.lineWidth = size * k;
      g.beginPath(); g.arc(b.x * k, b.y * k, size * k / 2, 0, Math.PI * 2); g.fill();
      if (a) { g.beginPath(); g.moveTo(a.x * k, a.y * k); g.lineTo(b.x * k, b.y * k); g.stroke(); }
      g.restore();
    }
    view.addEventListener('pointerdown', e => {
      if (!cur || e.button !== 0) return; e.preventDefault(); view.setPointerCapture(e.pointerId); snap();
      let last = at2(e); dab(null, last); hover = last; draw();
      const mv = ev => { const p = at2(ev); dab(last, p); last = hover = p; draw(); };
      const up = () => { view.removeEventListener('pointermove', mv); view.removeEventListener('pointerup', up); view.removeEventListener('pointercancel', up); };
      view.addEventListener('pointermove', mv); view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
    });
    view.addEventListener('pointermove', e => { if (e.buttons) return; hover = at2(e); draw(); });
    view.addEventListener('pointerleave', () => { hover = null; draw(); });
    view.addEventListener('wheel', e => { e.preventDefault(); size = clamp(Math.round(size * (e.deltaY < 0 ? 1.15 : 0.87)), 4, 160); sizeIn.value = size; draw(); }, { passive: false });
    const onKey = e => {
      if ([...document.querySelectorAll('.dlg-back')].at(-1) !== d.el.parentNode) return;   // 위에 다른 창(그만두기 확인)이 떠 있으면 그 창 차례
      const k = keyName(e), act = { Escape: cancel, ArrowRight: () => go(at + 1), PageDown: () => go(at + 1), ArrowLeft: () => go(at - 1), PageUp: () => go(at - 1), B: () => setTool('paint'), E: () => setTool('erase'),
        '[': () => { size = Math.max(4, size - 4); sizeIn.value = size; draw(); }, ']': () => { size = Math.min(160, size + 4); sizeIn.value = size; draw(); }, 'Ctrl+Z': undoStep, 'Ctrl+Enter': finish }[k];
      if (!act) return; e.preventDefault(); e.stopPropagation(); act();
    };
    document.addEventListener('keydown', onKey, true);
    const ro = new ResizeObserver(() => fit()); ro.observe(box);
    setTool('paint'); drawList(); go(0);
  });
}

// ---- 내 방법 ----
async function saveRecipe() {
  const old = B.recipe && recipes().find(x => x.id === B.recipe);
  const name = await askText('지금 설정을 내 방법으로 저장', old ? old.name : `내 방법 ${recipes().length + 1}`, '저장'); if (!name) return;
  const o = clone(B);
  if (o.follow) {   // 따라 하기는 그림판을 떼어 담아 둬요. 그림판을 지워도, 다른 작업에서도 그대로 따라 해요
    const R = refOf(o); if (!R) { toast('따라 할 그림판이 없어요. 이미지 작업실에서 그림 한 장을 먼저 손봐 주세요.', 'err'); return; }
    o.snap = R; o.src = 'snap';
  }
  const all = recipes(), same = all.find(x => x.name === name);
  if (same && same.id !== B.recipe && !await confirmBox('내 방법 덮어쓰기', `'${name}' 방법이 이미 있어요. 지금 설정으로 바꿀까요?`, '바꾸기')) return;
  const r = { id: same ? same.id : uid('r'), name, at: Date.now(), opts: Object.fromEntries(OPT.map(k => [k, o[k]])) };
  settings.set(RK, same ? all.map(x => (x.id === same.id ? r : x)) : [...all, r]);
  Object.assign(B, { snap: o.snap, src: o.src, recipe: r.id }); keep();
  toast(`'${name}' 방법을 저장했어요. 다음에는 일괄 처리 작업실 위쪽의 '내 방법'에서 골라요.`);
}
function useRecipe(id) {
  const r = recipes().find(x => x.id === id); if (!r) return;
  Object.assign(B, DEF, { from: B.from, meta: B.meta }, clone(r.opts), { recipe: r.id }); keep();
}
function recipesDialog() {
  const body = h('div.vid-form');
  const draw = () => {
    const all = recipes();
    body.replaceChildren(all.length ? h('div.rcp-list', null, all.map(r => h('div.rcp-row' + (r.id === B.recipe ? '.on' : ''), null,
      h('span', null, h('b', null, r.name), h('small', null, flowText({ ...DEF, ...r.opts }))),
      h('button.btn.small', { onclick: () => { useRecipe(r.id); d.close(); toast(`'${r.name}' 방법을 불러왔어요.`); } }, '불러오기'),
      h('button.btn.small', { onclick: async () => { const n = await askText('방법 이름 바꾸기', r.name, '바꾸기'); if (n) { settings.set(RK, recipes().map(x => (x.id === r.id ? { ...x, name: n } : x))); draw(); } } }, '이름 바꾸기'),
      h('button.btn.small', { onclick: async () => { if (await confirmBox('내 방법 지우기', `'${r.name}' 방법을 지울까요?`, '지우기', true)) { settings.set(RK, recipes().filter(x => x.id !== r.id)); if (B.recipe === r.id) { B.recipe = ''; keep(); } draw(); } } }, '지우기'))))
      : h('p.dlg-text', null, '저장한 방법이 없어요. 일괄 처리 작업실에서 설정을 맞춘 뒤 \'저장…\'을 눌러요.'),
    h('p.dlg-text', null, '방법에는 할 일과 저장 설정이 들어가요. 따라 하기를 켠 방법은 그 그림판도 함께 담아 두어서, 그림판을 지우거나 다른 작업에서도 그대로 따라 해요. 이 컴퓨터에만 남아요.'));
  };
  const d = dialog({ title: '내 방법', wide: true, body, buttons: [{ label: '닫기', primary: true }] }); draw();
}
// 선화 미리 보기: 선화 창을 처리할 첫 그림으로 열어(따라 하기면 그 모양대로) 선 종류·진하기·저장할 그림을 정하고, 일괄 처리 설정으로 받아요
function linePreview() {
  const m = targets()[0]; if (!m) { toast('처리할 그림이 없어요.', 'err'); return; }
  const R = refOf(B); let pic = null;
  return lineDialog({
    run: async (title, packs, body) => { if (!await AI.packs(packs)) return; try { await runJob(title + ' 미리 보기', (j, say) => body(j, say), { key: '일괄 선화:' + m.id }); } catch (e) { toast(e.message || '선을 따지 못했어요.', 'err'); } },
    pic: async () => { if (!pic) { const b = await mediaBlob(m.id); if (!b) throw new Error('그림 파일이 없어요'); pic = await prep(R, m, b); } return pic; }, key: 'batch:' + m.id, check: j => check(j),
    modes: LINES.map(([v, , tip, sh]) => [v, sh, tip]), cfg: { model: B.lineM, gain: +B.lineG || 1.4, mode: B.line || 'replace' }, ok: '이대로 쓰기', note: `'${m.name}' 그림으로 미리 봐요. '이대로 쓰기'를 누르면 일괄 처리의 선화가 이 값으로 바뀌어요. 굵은 선은 처음 고를 때 한 번 더 따요.`,
    put: (_, mode, L) => { Object.assign(B, { line: mode, lineM: L.model, lineG: Math.round(L.gain * 10) / 10 }); keep(); emit(); toast(`일괄 처리의 선화를 '${(LINES.find(x => x[0] === mode) || ['', '선화'])[1]}', ${L.model === 'C' ? '굵은 선' : '가는 선'}, 진하기 ${L.gain.toFixed(1)}${jo(L.gain.toFixed(1), '으로/로')} 정했어요.`); },
  });
}
// 담아 둔 그림판을 이미지 작업실에서 열어 보고 고쳐요 (맨 아래에는 처리할 첫 그림을 넣어요). 고친 뒤 '저장…'하면 방법이 바뀌어요
function openSnap() {
  const R = B.snap, m = targets()[0] || state.project.media.find(x => !x.hidden); if (!R) return;
  if (!m) { toast('보관함에 그림이 있어야 열어 볼 수 있어요.', 'err'); return; }
  const c = clone(R.c); c.id = uid('c'); c.name = (R.name || '따라 할 그림판') + ' (따라 하기)';
  c.layers = c.layers.map((l, i) => ({ ...(i ? l : baseOf(R, m)), id: uid('l') }));
  const P = state.project; P.canvases.push(c); P.activeCanvas = c.id; P.sel = c.layers[0].id; commit('따라 할 그림판 열기');
  B.src = 'live'; keep(); settings.set('room', 'image');
  toast('이미지 작업실에서 열었어요. 고친 뒤 일괄 처리에서 \'저장…\'을 누르면 방법에도 들어가요.');
}

// ---- 화면 ----
// 그림판에서 검토하는 중인 일괄 처리: 몇 장을 봤는지와 이어서 하기
function parkRow() {
  const its = parkTabs(); if (!its.length) return null;
  const ok = its.filter(x => x.c.czr && x.c.czr.ok).length;
  return h('div.batch-row', { role: 'status' }, h('span'), h('span', null, h('b', null, `그림판 ${its.length}개에서 자동 흰칠을 검토하는 중이에요 (확인 끝 ${ok}개)`), h('small', null, '이미지 작업실 위쪽 검토 줄에서 넘기며 보고, 다 보면 \'일괄 처리 마저 하기\'를 눌러요. 확인하지 않은 그림판이 있으면 한 번 더 물어봐요.')),
    h('span.batch-ctl', null, h('button.btn.small', { onclick: () => { RV.on = true; settings.set('room', 'image'); } }, '그림판으로 가기'), h('button.btn.small' + (ok === its.length ? '.primary' : ''), { disabled: !!RUN || czBusy(its.map(x => x.c)).length > 0, title: czBusy(its.map(x => x.c)).length ? '아직 자동 흰칠을 찾는 중이에요' : '검토한 그림판으로 나머지 일을 해서 저장해요', onclick: finishTabs }, '일괄 처리 마저 하기'), h('button.btn.small', { title: '기다리는 일만 그만둬요. 열어 둔 그림판과 흰칠은 그대로 남아요.', onclick: () => { parkSet(null); toast('그림판에서 검토하던 일괄 처리를 그만뒀어요. 열어 둔 그림판은 그대로예요.'); } }, '그만두기')));
}
// 화면 읽기 프로그램이 읽는 칸 이름 (data-k는 시험이 칸을 찾는 이름)
const ARIA = { from: '대상', edits: '그림판에서 고친 그림', src: '따라 할 그림판', line: '선화', lineM: '선 종류', up: '화질 키우기', fmt: '파일 형식', meta: 'NAI 정보', out: '받을 곳', revIn: '확인하는 곳' };
const FMT = [['same', '원래대로'], ['image/png', 'PNG'], ['image/jpeg', 'JPG'], ['image/webp', 'WebP']];
const OUT = [['file', '파일로 저장 (ZIP이나 폴더)'], ['bin', '보관함의 새 폴더에 넣기'], ['both', '파일로 저장하고 보관함에도 넣기'], ['r2', 'R2로 배포 (R2에서 가져온 그림)']];
// 할 일을 차례대로 한 줄로
function flowText(o) {
  const R = o.follow && (o.src === 'snap' && o.snap ? o.snap : o === B ? refOf(o) : null), out = [];
  if (o.follow) out.push(R ? `따라 하기 (${snapText(R)})` : '따라 하기');
  if (o.cz) out.push(o.review ? (o.revIn === 'tabs' ? '자동 흰칠 (그림판으로 열어 확인)' : '자동 흰칠 (한 장씩 확인)') : '자동 흰칠'); if (o.bg) out.push('배경 지우기'); if (o.line) out.push(`선화 (${(LINES.find(x => x[0] === o.line) || ['', '선화'])[1]}, ${o.lineM === 'C' ? '굵은 선' : '가는 선'} ${(+o.lineG || 1.4).toFixed(1)})`); if (o.up) out.push(`화질 ${o.up}배`);
  if (sized(o)) out.push(o.size === 'pct' ? `크기 ${o.sv}%` : `${SIZE[o.size][0].replace(' 맞추기', '')} ${o.sv}`);
  out.push(...fxFlow(o));   // 보정·워터마크
  out.push((FMT.find(x => x[0] === o.fmt) || FMT[0])[1] + (o.fmt === 'image/jpeg' || o.fmt === 'image/webp' ? ` 화질 ${o.q}` : ''), ...fitFlow(o));
  out.push(o.meta === 'keep' ? 'NAI 정보 남기기' : 'NAI 정보 지우기'); if (o.name) out.push(`이름 ${o.name}`);
  out.push(o.out === 'r2' ? 'R2로 배포' : o.out === 'bin' ? '보관함 새 폴더로' : o.out === 'both' ? '파일·보관함으로' : '파일로');
  return out.join(' → ');
}
const progText = () => !RUN ? '' : RUN.phase === 'prep' ? 'AI 팩을 준비하는 중이에요.' : RUN.phase === 'review' ? '자동 흰칠 확인 창에서 보는 중이에요.' : `${RUN.phase === 'find' ? '자동 흰칠을 찾는 중' : '만드는 중'}: ${RUN.at + 1} / ${RUN.of}장. 오른쪽 AI 작업 칸에서도 보고 멈출 수 있어요.`;

export const batchRoom = {
  id: 'batch', title: '일괄 처리', icon: 'batch',
  mount(el) {
    const box = h('div.char-room.batch-room'); el.append(box);
    let last = '', prog = null;
    const set = (k, v) => { B[k] = v; keep(); update(); };
    const chk = (k, label, note, extra) => h('label.batch-row', null, h('input', { type: 'checkbox', checked: !!B[k], onchange: e => set(k, e.target.checked) }), h('span', null, h('b', null, label), h('small', null, note)), extra || h('span'));
    const pick = (k, list, num) => h('select.text', { 'aria-label': ARIA[k] || k, 'data-k': k, onchange: e => set(k, num ? +e.target.value : e.target.value) }, list.map(([v, t]) => h('option', { value: v, selected: String(B[k]) === String(v) }, t)));
    const row = (label, note, ...ctl) => h('div.batch-row', null, h('span'), h('span', null, h('b', null, label), note && h('small', null, note)), h('span.batch-ctl', null, ...ctl));
    // 보정·워터마크·용량 맞추기 칸 (batchfx.js). 미리 보기도 그림판에서 고친 그림은 고친 대로 (자동 흰칠 레이어까지 얹어서)
    const fx = { B, keep, update: () => update(), row, first: () => targets()[0], list: () => targets(), ref: () => refOf(B), prep: async (R, m, blob) => { const ed = await edPre(B, R, m); return ed ? withCover(ed.base, ed.cover) : prep(R, m, blob); },
      edKey: m => { const c = B.edits !== 'orig' && editedOf(m); return c ? edT.sigOf(c) : ''; } };
    const render = () => {
      const list = targets(), n = list.length, EI = editedIds(), eds = list.filter(m => EI.has(m.id)).length, rs = recipes(), cur = B.recipe && rs.find(x => x.id === B.recipe), live = activeCanvas();
      const ex = list[0], exName = ex ? nameOf(B, ex, 1) + '.' + (B.fmt === 'same' ? ((ex.name.match(/\.([a-z0-9]{2,4})$/i) || [])[1] || 'png') : EXT[B.fmt]) : '';
      const custom = B.custom || !NAMES.some(x => x[0] === B.name);
      const sizeCtl = [h('select.text', { 'aria-label': '크기 맞추는 법', 'data-k': 'size', onchange: e => { const v = e.target.value; B.sv = SIZE[v] ? (v === B.size ? B.sv : SIZE[v][2]) : 0; set('size', v); } }, [['', '그대로'], ...Object.entries(SIZE).map(([v, [t]]) => [v, t])].map(([v, t]) => h('option', { value: v, selected: B.size === v }, t))),
        SIZE[B.size] && h('input.num.batch-num', { type: 'number', min: 1, max: B.size === 'pct' ? 400 : 16384, value: B.sv || '', 'aria-label': '크기 값', 'data-k': 'sv', oninput: e => { B.sv = Math.max(0, Math.round(+e.target.value || 0)); }, onchange: () => { keep(); update(); } })];
      const doneTo = B.out === 'r2' ? 'R2로 배포' : B.out === 'bin' ? '보관함에 넣기' : B.out === 'both' ? '저장하고 보관함에 넣기' : '저장';
      box.replaceChildren(
        h('h2', null, '일괄 처리'),
        h('p.lead', null, '보관함의 그림 여러 장에 같은 처리를 해요. 결과는 폴더 모양 그대로 파일로 저장하거나 보관함의 새 폴더에 넣어요. 원래 그림은 바뀌지 않아요.'),
        h('div.batch-recipe', null, h('b', null, '내 방법'),
          h('select.text', { 'aria-label': '내 방법', 'data-k': 'recipe', onchange: e => { if (e.target.value) useRecipe(e.target.value); else { B.recipe = ''; keep(); } update(); } },
            h('option', { value: '' }, cur ? `'${cur.name}'에서 바꾼 설정` : '저장하지 않은 설정'), rs.map(r => h('option', { value: r.id, selected: !!cur && r.id === cur.id && !changed(cur) }, r.name))),
          h('button.btn.small', { title: '지금 설정을 이름 붙여 저장해요. 같은 이름이면 바꿔 써요.', onclick: saveRecipe }, '저장…'),
          h('button.btn.small', { title: '저장한 방법 불러오기·이름 바꾸기·지우기', onclick: recipesDialog }, '관리…'),
          h('p.batch-flow', null, flowText(B))),
        h('h3.batch-h', null, '어떤 그림을'),
        h('div.char-steps', null, row('대상', `지금 고른 대상은 ${n}장이에요.` + (B.from === 'picked' ? ' 보관함에서 고른 차례대로 해요.' : ''), pick('from', [['all', '보관함 전체'], ['picked', `보관함에서 고른 그림 (${picked.size}장)`], ...folders().map(f => [f.id, '폴더: ' + folderPath(f.id, ' › ')])])),
          eds ? row('그림판에서 고친 그림', `대상 가운데 ${eds}장은 이미지 작업실 그림판에서 고쳤어요 (흰칠·가리기 붓 등). ` + (B.edits === 'orig' ? "보관함의 원래 그림으로 처리해서 그림판에서 가린 것은 빠져요. 이번 한 번만이고, 끝나면 '그림판에서 고친 대로'로 돌아가요." : '그림판에 보이는 그대로(가린 것까지) 처리해요.'), pick('edits', [['canvas', '그림판에서 고친 대로'], ['orig', '보관함의 원래 그림으로']])) : ''),   // 검수 1번
        h('h3.batch-h', null, '할 일'),
        h('div.char-steps', null,
          chk('follow', '지금 그림판에서 한 일 따라 하기', '이미지 작업실에서 한 장을 손본 뒤 켜면, 그 그림판의 보정·뒤집기·자르기·위에 얹은 레이어·그린 것을 다른 그림에도 똑같이 해요. 맨 아래 레이어 자리에 그림이 하나씩 들어가요.'),
          B.follow && row('따라 할 그림판', B.src === 'snap' && B.snap ? `저장해 둔 그림판이에요: ${snapText(B.snap)}` : live ? `'${live.name}' 그림판: ${(R => (R ? snapText(R) : '맨 아래 레이어가 없어요'))(snapOf(live))}` : '이미지 작업실에 그림판이 없어요.',
            pick('src', [['live', live ? `지금 그림판 '${live.name}'` : '지금 그림판 (없음)'], ...(B.snap ? [['snap', `저장해 둔 그림판 '${B.snap.name || ''}'`]] : [])]),
            B.src === 'snap' && B.snap && h('button.btn.small', { title: '이미지 작업실에서 열어 보고 고쳐요', onclick: openSnap }, '열어 보기')),
          chk('cz', '자동 흰칠', 'AI가 성기를 찾아 가려요. 모양과 민감도는 AI 칸의 자동 흰칠 설정을 따라요. 원래 그림에서 찾고, 배경·선화·화질·크기를 다 한 뒤 맨 끝에 얹어요.'),
          B.cz && chk('review', '저장하기 전에 한 장씩 확인하기', B.revIn === 'tabs' ? '그림마다 그림판(탭)을 열고 흰칠을 얹어요. 이미지 작업실 위쪽 검토 줄에서 넘기며 보고, 가리기 붓·지우개로 고친 뒤 저장해요. 끄면 윤곽을 못 딴 곳이 있을 때만 물어요.' : '모두 찾은 뒤 확인 창이 떠요. 그림마다 가린 곳을 보고 붓으로 더 칠하거나 지운 뒤 저장해요. 끄면 윤곽을 못 딴 곳이 있을 때만 물어요.'),
          B.cz && B.review && row('확인하는 곳', B.revIn === 'tabs' ? `한 번에 ${MAX_OPEN}장까지 열려요. 다 보면 검토 줄의 '모두 확인했어요 → 일괄 처리 마저 하기'로 나머지 일(배경·선화·화질·크기·형식·이름·받을 곳)을 해요. 그림판에서 고친 것(글자·보정 등)도 함께 들어가요.` : '이 창 안에서 왼쪽 목록을 보며 넘기고 고쳐요.', pick('revIn', [['dlg', '확인 창에서'], ['tabs', '그림판으로 열어서 검토하기']])),
          chk('bg', '배경 지우기', 'AI가 인물만 남기고 배경을 투명하게 해요. JPG는 PNG로 바뀌어요.'),
          row('선화', B.line ? (LINES.find(x => x[0] === B.line) || ['', '', ''])[2] : 'AI가 그림에서 선만 따요. 선화 창처럼 선 종류와 진하기를 골라요.', pick('line', [['', '안 함'], ...LINES.map(([v, t]) => [v, t])]),
            h('button.btn.small', { disabled: !n || !!RUN, title: '첫 그림으로 선화 창을 열어 선 종류·진하기·저장할 그림을 미리 보며 정해요', onclick: linePreview }, '미리 보기…')),
          B.line && row('선 종류·진하기', '가는 선은 깔끔하고 음영 선도 조금, 굵은 선은 윤곽 위주예요. 진하기는 선화 창과 같아요.', pick('lineM', [['F', '가는 선'], ['C', '굵은 선']]),
            h('input.batch-q', { type: 'range', min: 0.6, max: 3, step: 0.1, value: B.lineG, 'aria-label': '선 진하기', 'data-k': 'lineG', oninput: e => { B.lineG = +e.target.value; e.target.nextSibling.textContent = B.lineG.toFixed(1); }, onchange: () => { keep(); update(); } }), h('span.batch-qv', null, (+B.lineG || 1.4).toFixed(1))),
          row('화질 키우기', 'AI로 그림을 키워요. 장수가 많으면 오래 걸려요.', pick('up', [[0, '안 함'], [2, '2배'], [4, '4배']], true)),
          row('크기', B.size === 'wide' ? '폭을 이 값에 맞춰요. 웹툰 올리는 곳의 폭(690, 720, 800)에 맞출 때 써요.' : B.size === 'high' ? '높이를 이 값에 맞춰요.' : B.size === 'pct' ? '모든 그림을 이 배율로 바꿔요.' : B.size === 'long' ? '긴 쪽을 이 값에 맞춰요.' : '크기를 바꾸지 않아요.', ...sizeCtl),
          SIZE[B.size] && h('div.batch-row', null, h('span'), h('span.batch-chips', null, SIZE[B.size][1].map(v => h('button.btn.small' + (+B.sv === v ? '.on' : ''), { onclick: () => set('sv', v) }, B.size === 'pct' ? v + '%' : String(v)))),
            B.size !== 'pct' ? h('label.check', null, h('input', { type: 'checkbox', checked: !!B.grow, onchange: e => set('grow', e.target.checked) }), '더 작은 그림도 키워서 맞추기') : h('span')),
          ...fxRows(fx)),
        h('h3.batch-h', null, '저장'),
        h('div.char-steps', null,
          row('파일 형식', 'WebP는 같은 화질이면 JPG보다 훨씬 작아요.', pick('fmt', FMT)),
          row('화질', B.fmt === 'image/png' ? 'PNG는 화질과 상관없이 그대로 저장돼요.' : 'JPG·WebP에 써요. 낮출수록 파일이 작아져요.',
            h('input.batch-q', { type: 'range', min: 50, max: 100, value: B.q, 'aria-label': '화질', 'data-k': 'q', disabled: B.fmt === 'image/png', oninput: e => { B.q = +e.target.value; e.target.nextSibling.textContent = B.q; }, onchange: () => { keep(); update(); } }), h('span.batch-qv', null, String(B.q))),
          ...fitRows(fx, B.fmt === 'image/png' || B.fmt === 'same' || (B.fmt === 'image/jpeg' && (B.bg || B.line === 'layer'))),
          row('NAI 정보', B.meta === 'keep' ? '프롬프트·설정 정보를 남겨요. 글자 칸은 PNG로 저장할 때만 남고, 투명도에 숨은 정보는 크기를 바꾸면 깨져요.' : '프롬프트·설정 정보를 지워요. 투명도에 숨은 정보까지 지워서, 올려도 프롬프트가 남지 않아요.', pick('meta', [['strip', '지우기'], ['keep', '남기기']])),
          row('이름', ex ? `예: ${exName}` + (B.name ? ' · 번호는 폴더마다 1부터' + (B.flat ? '(한곳에 모으면 처음부터 끝까지)' : '') : '') : '',
            h('select.text', { 'aria-label': '이름', 'data-k': 'name', onchange: e => { if (e.target.value === '*') { B.name = B.name || '{폴더}_{번호:03}'; B.custom = true; } else { B.name = e.target.value; B.custom = false; } keep(); update(); } },
              NAMES.map(([v, t]) => h('option', { value: v, selected: !custom && B.name === v }, t)), h('option', { value: '*', selected: custom }, '직접 정하기…'))),
          custom && row('이름 규칙', '{이름} 원래 이름, {폴더} 폴더 이름, {번호} 번호({번호:03}은 001처럼 세 자리)를 써요.',
            h('input.text.batch-name', { type: 'text', value: B.name, spellcheck: 'false', 'aria-label': '이름 규칙', 'data-k': 'namePattern', oninput: e => { B.name = e.target.value; }, onchange: () => { keep(); update(); } })),
          row('받을 곳', B.out === 'r2' ? '처리가 끝나면 R2 배포 창이 떠요. 무엇이 올라가는지 보고 시작해요. 파일 이름은 R2의 원래 이름 그대로예요 (이름 규칙은 쓰지 않아요). 처리하지 못한 그림은 보류돼요.' : B.out === 'file' ? '보관함은 그대로예요.' : `보관함 맨 위에 '${(label(B) || '일괄 처리')} 결과' 폴더를 새로 만들어 원래 폴더 모양 그대로 넣어요. 되돌리기로 뺄 수 있어요.`, pick('out', OUT)),
          chk('flat', '폴더 나누지 않고 한곳에 모으기', '하위 폴더 없이 한 폴더에 모아요. 이름이 같으면 뒤에 (2)가 붙어요.')),
        h('p.lead', null, '진행 상황은 AI 작업 칸에서도 보고 멈출 수 있어요. 멈추면 처리한 것만 저장할지 물어봐요.'),
        parkRow() || '',   // 기다리는 일이 없으면 빈 칸 ('null' 글자가 찍히지 않게)
        h('div.btn-row.batch-go', null, RUN ? h('button.btn.danger', { onclick: stopRun, disabled: RUN.phase === 'review' }, '멈추기') : h('button.btn.primary', { disabled: !n, title: `일괄 처리 시작 (${fmtKeys(keysOf('batch.run'))})`, onclick: start }, `${n}장 처리해서 ${doneTo}`),
          prog = h('span.batch-prog', { role: 'status' }, progText())),);
    };
    const keyOf = () => JSON.stringify([[...editedIds()], parkTabs().map(x => [x.c.id, x.c.name, x.c.czr && x.c.czr.ok, czBusy([x.c]).length]), settings.get('batch') || B, targets().length, picked.size, folders(), (state.project.canvases || []).map(c => [c.id, c.name, c.w, c.h, c.layers.length]), state.project.activeCanvas, recipes().map(r => [r.id, r.name]), RUN && RUN.phase, state.project.media.length]);
    const update = () => { const k = keyOf(); if (k !== last) { last = k; render(); } else if (prog) prog.textContent = progText(); };
    update();
    return { update };
  },
  hint: () => '보관함의 그림 여러 장에 같은 처리를 하고, 파일로 저장하거나 보관함의 새 폴더에 넣어요.' + (keysOf('batch.run') ? ` 시작은 ${fmtKeys(keysOf('batch.run'))}.` : ''),
};

export function registerBatchCmds() {
  const go = () => { if (settings.get('room') !== 'batch') settings.set('room', 'batch'); start(); };
  addCmd({ id: 'batch.run', title: '일괄 처리 시작', menu: '파일', group: 'batch', room: 'batch', keys: 'Ctrl+Enter', words: '여러 장 한꺼번에 변환 저장 흰칠 크기', enabled: () => !RUN && targets().length > 0, run: go });
  addCmd({ id: 'batch.stop', title: '일괄 처리 멈추기', menu: '파일', group: 'batch', room: 'batch', words: '그만 취소', enabled: () => !!RUN && RUN.phase !== 'review', run: stopRun });
  addCmd({ id: 'batch.save', title: '일괄 처리 설정을 내 방법으로 저장…', menu: null, words: '동작 기록 레시피 내 동작', run: saveRecipe });
  addCmd({ id: 'batch.recipes', title: '일괄 처리 내 방법…', menu: null, words: '동작 기록 레시피 내 동작 불러오기 지우기', run: recipesDialog });
  addCmd({ id: 'batch.finishTabs', title: '일괄 처리 마저 하기 (그림판에서 검토한 것)', menu: '파일', group: 'batch', words: '자동 흰칠 검토 저장 이어서', enabled: () => !RUN && parkTabs().length > 0 && !czBusy(parkTabs().map(x => x.c)).length, run: finishTabs });
  addCmd({ id: 'batch.linePreview', title: '일괄 처리 선화 미리 보기…', menu: null, words: '선화 라인 스케치 lineart 진하기 가는 선 굵은 선', enabled: () => !RUN && targets().length > 0, run: () => { if (settings.get('room') !== 'batch') settings.set('room', 'batch'); linePreview(); } });
  addCmd({ id: 'batch.openSnap', title: '따라 할 그림판 열어 보기', menu: null, words: '일괄 처리 내 방법 그림판 고치기', enabled: () => !!B.snap, run: openSnap });
}
