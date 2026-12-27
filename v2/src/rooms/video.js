// 영상 작업실 (첫 판): 장면을 이어 붙여 영상·움짤로 내보내요.
// 장면 = 보관함 그림 + 보여 줄 시간. 글자·넘김 효과·소리·AI 중간 장면은 다음에 옮겨 와요.
import { PLANES, planeOf, CAM_FIELDS, SHOTS, shot, cameraAt, cameraPoint, cameraSlice, projectPlane, worldDelta, LOOKS as MV_LOOKS, paintLook } from '../core/mvcamera.js';
import { STUDIO, FONT_PRESETS, PARTS, SCENE_PARTS, TEXT_PARTS, FRAME_KINDS, GRADE_KINDS, recipeValue, captureParts, applyParts, paintGrade, paintFrame, textPhase } from '../core/mvstudio.js';
import {dropTime, CUES, cueAt, cueBox, drawCue, paperColor, accentColor, cueLength, rateForBeats } from '../core/mvbeats.js';
import { ENDS, ORDERS } from '../core/mvmoves.js';
import { customLayout, textLayout } from '../core/mvline.js';
import { hosts } from '../ui/hosts.js';
import { logErr } from '../core/errlog.js';
import { makeFx } from '../legacy/fx.gen.js';
import { mergeFx, fxOn, lookOf as fxLook, rankOf, maxRank, drawFx, cpForGlyph } from '../core/motionfx.js';   // 내 움직임의 새 칸(흐림·드러내기·자간·후광·색·색 번짐)과 글자 순서
import { registerMotions, myAt, isMy, keepInProject, myMotions, nameOf as motionName, KINDS as MKINDS, SLOT as MSLOT, liveName, lookFile, readLookFile, takeMotions, LOOK_EXT, looksUsing, dropMotion, updateMotion } from '../core/motion.js';   // 내 움직임 (바깥에서 만든 움직임, 꾸밈 파일)
import { h, icon, drag, clamp } from '../ui/dom.js';
import { state, commit, emit, uid, ensureBitmap, ensureBitmapQuiet, addMedia, idb, hold, canvasOf, onChange, pendRec, history, pinRefs, isAvMedia, mediaBlob } from '../core/store.js';
import { runJob, aiLoad } from '../core/ai.js';
import { ensurePacks } from '../ui/aitools.js';
import { legacyAi } from '../legacy/shim.js';
import { addCmd, run, cmd, canRun, keysOf as keyOf, labOn } from '../core/cmd.js';
import { encodeFit, estimate, canMp4, mp4Rate, outSize, animFps } from '../core/encode.js';
import { openClipReader, within, LIMIT as clipLimit } from '../core/clipread.js';   // 내보낼 때 클립을 차례로 풀어 쓰기 (검수 25)
export { clipLimit };   // 시험용: 풀기 기다림 한도를 줄여 봐요
import { download, canvasBlob, byName } from '../core/files.js';
import { importItems } from '../core/library.js';
import { picked, pics } from '../ui/bin.js';
import { dialog, toast, busy, showMenu, confirmBox, askText, cmdItem } from '../ui/overlay.js';
import { settings } from '../core/settings.js';
import { FONTS, addFontFile, loadLocalFonts, loadProjectFonts } from './cut.js';
import { openFontStore, myFontGroups, isMyFont, storeOption, STORE_OPT } from '../ui/fontstore.js';
import { srtOf, srtParse } from '../ui/vsub.js';
import { registerSoundCmds, liveVol, soundOff, masterMix, sceneSoundRows, soundRows, masterRow, laneSound, soundCheck, badSounds, soundNote, PEAKS } from './vsound.js';   // 소리 끄기·전체 크기·박자 (vsound.js)
import { registerAutocapCmds } from '../ui/vautocap.js';   // 자동 자막
import { registerCloneCmds } from '../ui/vclone.js';   // 영상에서 움직임 따오기
import { registerDeck, openDeck, noteUse } from '../ui/mvdeck.js';   // MV 꾸미기 모음 (연출·꾸밈·프리셋·카메라를 한 창에서)
import { jo } from '../core/josa.js';
import { mbText, MB } from '../core/fitsize.js';   // 크기 글·MB 셈 (앱 어디서나 하나로, 검수 98)
export * as mvdeck from '../ui/mvdeck.js';   // 시험용
export * as vsound from './vsound.js';   // 시험용
export * as vautocap from '../ui/vautocap.js';   // 시험용
import { vpicInit, picPrep, drawAdj, colorRows, rampSrc, rampMax, rampSplit, rampFrame, speedRows, blendOp, maskDraw, overClipPic, overClipSize, overTick, overRows, addOverClip, rampOn, rampV, setRamp } from './vpic.js';   // 그림 쪽 더하기: 장면 색 보정·서서히 바뀌는 빠르기·섞는 법·가리기·영상 위에 영상
export * as vpic from './vpic.js';
import { swapEdited } from './edited.js';   // 그림판에서 고친(흰칠한) 그림은 고친 대로 넣을지 물어요 (검수 1번, 컷과 같아요)

const SIZES = [[1920, 1080, '가로 1080p'], [1280, 720, '가로 720p'], [1080, 1920, '세로 1080p (쇼츠·릴스)'], [720, 1280, '세로 720p'], [1080, 1350, '세로 4:5'], [1080, 1080, '정사각형 1080'], [3840, 2160, '가로 4K']];
const even = v => Math.max(16, Math.min(4096, Math.round(v / 2) * 2));
// 첫 장면으로 영상 크기 정하기 (8.x의 '첫 장면 비율 · 긴 쪽 1080'처럼): 작은 그림·움짤이 먼저 들어와도 영상이 손톱만 해지지 않게 긴 쪽을 1080까지 키우고, 큰 그림은 그대로 두되 1920까지만
const firstSize = (s, w, h) => { const L = Math.max(w, h) || 1, k = Math.min(1920, Math.max(1080, L)) / L; s.w = even(w * k); s.h = even(h * k); };
// 첫 장면 그림의 가로·세로 (영상 클립은 넣을 때 적어 둔 크기, 예전 것은 불러온 영상에서)
function firstDims(s) {
  const x = s.scenes[0]; if (!x) return null;
  if (x.clip) { const v = CLIP.get(x.clip); return x.vw ? [x.vw, x.vh] : v && v.el && v.el.videoWidth ? [v.el.videoWidth, v.el.videoHeight] : null; }
  const m = state.project.media.find(q => q.id === picId(x)); return m && m.w ? [m.w, m.h] : null;
}
// 영상 크기 직접 넣기: 가로·세로 (짝수, 16~4096)
function sizeDialog(s) {
  const F = { w: s.w, h: s.h }, ok = () => { const w = even(F.w), hh = even(F.h); if (w === s.w && hh === s.h) return; s.w = w; s.h = hh; commit('영상 크기'); };
  const box = (label, k) => h('label.field', null, h('span.field-name.w', null, label), h('input.num', { type: 'number', min: 16, max: 4096, step: 2, value: F[k], 'aria-label': label, oninput: e => { F[k] = +e.target.value || F[k]; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); d.close(); ok(); } } }), h('span.field-unit', null, 'px'));
  const d = dialog({ title: '영상 크기 직접 넣기', body: h('div', null, h('p.dlg-text', null, '가로와 세로를 적어 주세요 (16~4096, 짝수로 맞춰요). 장면 그림은 새 크기에 맞춰 다시 놓여요.'), h('div.field-row', { style: 'margin-top:10px' }, box('가로', 'w'), box('세로', 'h'))), buttons: [{ label: '취소' }, { label: '바꾸기', primary: true, run: ok }] });
}
const FPS = [12, 24, 30, 60];
// pps = 시간 막대에서 1초가 몇 px인지 (확대·축소), rate = 재생 빠르기 (J·L로 거꾸로·빨리, 1이면 보통)
// focus = 고른 자막·얹는 것·효과·소리 { k: 'cap'|'over'|'fx'|'aud', id } (오른쪽 칸에 그것만 보여요). stopAt = 여기까지만 재생하고 멈춰요
const V = { t: 0, playing: false, sel: new Set(), raf: 0, last: 0, pps: 80, rate: 1, focus: null, stopAt: null, open: new Map() };
let cv = null, wrap = null, UI = null;   // UI = 아래 시간 막대 (작업실이 떠 있을 때만)

export const seqOf = () => { const p = state.project; return (p.sequences || []).find(s => s.id === p.activeSeq) || (p.sequences || [])[0] || null; };
export function ensureSeq(w, h, fps) {
  const p = state.project; let s = seqOf();
  if (!s) { s = { id: uid('q'), name: '영상 1', w: w || 1920, h: h || 1080, fps: fps || 24, bg: '#000000', scenes: [] }; (p.sequences || (p.sequences = [])).push(s); p.activeSeq = s.id; }
  return s;
}
const total = s => s.scenes.reduce((a, x) => a + x.dur, 0);
function sceneAt(s, t) { let a = 0; for (const x of s.scenes) { if (t + 1e-9 < a + x.dur) return x; a += x.dur; } return s.scenes[s.scenes.length - 1] || null; }
const startOf = (s, id) => { let a = 0; for (const x of s.scenes) { if (x.id === id) return a; a += x.dur; } return 0; };
let fadeCv = null;
// 움직임 점: 처음 값(base)에서 시작해, 점마다 적힌 시각(t초)에 그 값이 되도록 부드럽게 이어 가요. 점은 몇 개든 둘 수 있어요
export const keysOf = o => (o.keys && o.keys.length ? [...o.keys].sort((a, b) => a.t - b.t) : o.to ? [{ t: o.dur, ...o.to }] : []);
// 점마다 '이 점까지 어떻게 갈지'를 골라요 (8.x처럼). 정하지 않으면 천천히 시작해 천천히 멈춰요
export const EASES = [['', '부드럽게'], ['linear', '일정하게'], ['in', '점점 빠르게'], ['out', '점점 느리게'], ['hold', '뚝 끊어서']];
const EASE = { linear: p => p, in: p => p * p * p, out: p => 1 - Math.pow(1 - p, 3), hold: () => 0 }, smooth = p => p * p * (3 - 2 * p);
export function valAt(base, keys, t, k) {
  let a = { t: 0, [k]: base }, v = base;
  for (const q of keys) { if (q[k] == null) continue; if (t >= q.t) { a = q; v = q[k]; continue; } const p = clamp((t - a.t) / Math.max(1e-6, q.t - a.t), 0, 1), e = (EASE[q.e] || smooth)(p); return a[k] + (q[k] - a[k]) * e; }
  return v;
}
const DEG = Math.PI / 180;
// 화면 움직임: 장면이 이어지는 동안 그림이 천천히 다가오거나 멀어지거나 옆으로 흘러요 (p = 장면 안에서 0~1)
export const MOVES = [['', '없음'], ['in', '천천히 다가가기'], ['out', '천천히 멀어지기'], ['left', '왼쪽으로 흐르기'], ['right', '오른쪽으로 흐르기'], ['up', '위로 흐르기'], ['down', '아래로 흐르기']];
// 영상 클립: 영상 파일 하나가 장면 하나예요 (한 장씩 풀지 않아요). 파일은 보관 공간에 두고, 그릴 때 그 시각의 화면을 가져와요.
// 장면 = { clip(파일 id), name, from(파일의 몇 초부터), dur, cd(파일 전체 길이), thumb, vol }
const CLIP = new Map();   // 파일 id → { el(video), ok }
let EXPORTING = false, GRAB = 0, drawN = 0;   // GRAB = 내보내기 말고도 클립 화면을 직접 찾는 중 (예상 용량·AI 중간 장면): 그동안 미리보기가 클립을 다른 자리로 옮기지 않게
const grabbing = () => EXPORTING || GRAB > 0;
function clipOf(id) {
  let o = CLIP.get(id); if (o) return o;
  o = { el: null, ok: false, used: 0, wait: null }; CLIP.set(id, o);
  o.wait = idb.get('blobs', 'clip:' + id).then(b => new Promise(res => {
    if (!b || CLIP.get(id) !== o) return res(false);   // 그사이 다른 작업을 열어 놓아줬어요
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; o.el = v;
    v.addEventListener('loadeddata', () => { o.ok = true; res(true); if (!EXPORTING) draw(); }, { once: true });
    v.addEventListener('error', () => res(false), { once: true });
    v.addEventListener('seeked', () => { if (!grabbing() && !V.playing) draw(); });
    v.src = URL.createObjectURL(b);
  }));
  return o;
}
// 미리 보기: 재생 중이면 영상을 같이 틀고(어긋나면 맞추고), 멈춰 있으면 그 시각의 화면을 찾아 둬요
function clipFrame(x, p) {
  const o = clipOf(x.clip); if (!o.ok) return null;
  if (o.pic && o.picAt === PREP && grabbing()) { o.used = drawN; return o.pic; }   // 내보낼 때 차례로 풀어 둔 그 시각의 장면 (clipPrep)
  if (x.ramp) return rampFrame(x, p, o, drawN);   // 서서히 바뀌는 빠르기 (vspeed.js)
  const v = o.el, at = clamp((x.from || 0) + p * x.dur, 0, Math.max(0, (v.duration || 1e9) - 0.02)); o.used = drawN;
  if (v.playbackRate !== 1) v.playbackRate = 1;   // 빠르기가 바뀌는 장면이 쓰던 영상이면 보통 빠르기로
  if (grabbing()) return v;
  if (V.playing && V.rate === 1 && p < 1) { if (v.paused) { v.currentTime = at; v.play().catch(() => {}); } else if (Math.abs(v.currentTime - at) > 0.3) v.currentTime = at; }
  else { if (!v.paused) v.pause(); if (!v.seeking && Math.abs(v.currentTime - at) > 0.02) v.currentTime = at; }
  return v;
}
// 내보낼 때: 클립 파일을 처음부터 차례로 풀어 그 시각의 장면을 o.pic에 둬요 (장마다 <video>를 옮기면 기준 장면부터 다시 풀어서 아주 느렸어요, 검수 25).
// 고르는 장면은 <video>를 옮겼을 때와 같아요. 이 컴퓨터가 못 푸는 형식이거나 풀다 막히면 예전처럼 <video>를 옮겨 찾아요
let PREP = 0, CLIP_FAST = true;   // PREP = 지금 그리는 장 번호 (o.pic은 그 장에만 써요)
export const clipFast = v => { CLIP_FAST = !!v; };   // 시험용: false면 예전처럼 장마다 옮겨 찾아요
// 풀기가 멈춰 정한 시간 안에 장이 안 오면(clipread.js LIMIT) 그 클립만 예전처럼 옮겨 찾아요. halt = 멈추기를 눌렀는지 (기다리지 않고 멈춰요)
async function fastPic(o, id, st, tok, halt) {
  if (!CLIP_FAST || o.rd === false) return false;
  try {
    if (!o.rd) { const b = await idb.get('blobs', 'clip:' + id); o.rd = (b && await within(openClipReader(b), clipLimit.open, r => { if (r) r.close(); }, halt)) || false; if (!o.rd) return false; }
    const c = await o.rd.at(st, halt); if (!c) return false;
    o.pic = c; o.picAt = tok; return true;
  } catch (e) { if (o.rd) o.rd.close(); o.rd = false; if (e && e.message === 'stopped') throw e; return false; }
}
function closeReaders() { for (const o of CLIP.values()) { if (o.rd) o.rd.close(); o.rd = null; o.pic = null; } PREP++; }
const clipSeek = (v, t) => new Promise(res => { if (Math.abs(v.currentTime - t) < 0.001 && !v.seeking) return res(); let done = false; const ok = () => { if (!done) { done = true; res(); } }; v.addEventListener('seeked', ok, { once: true }); setTimeout(ok, 4000); v.currentTime = t; });
// 내보낼 때: t초에 보이는 클립 장면(겹쳐 바뀌는 중이면 앞 장면도)을 정확히 그 화면에 맞춰 둬요
async function clipPrep(s, t, halt) {
  await picPrep(s, t);   // 얹은 영상·장면 필터 파일 (vpic.js)
  let a = 0, i = 0; for (; i < s.scenes.length - 1 && t + 1e-9 >= a + s.scenes[i].dur; i++) a += s.scenes[i].dur;
  const x = s.scenes[i], prev = s.scenes[i - 1], tok = ++PREP; if (!x) return;
  const go = async (y, lt) => { const o = clipOf(y.clip); await o.wait; if (!o.ok) return; o.el.pause(); const st = clamp(rampSrc(y, lt / y.dur), 0, Math.max(0, (o.el.duration || 1e9) - 0.02)); if (!await fastPic(o, y.clip, st, tok, halt)) await clipSeek(o.el, st); };
  if (x.clip) await go(x, clamp(t - a, 0, x.dur));
  if (prev && prev.clip && prev.clip !== x.clip && t - a < Math.min(x.fade || 0, x.dur)) await go(prev, prev.dur);
}
// 장면 그림의 자리: zoom(크기 %), px·py(가운데에서 민 정도, 화면 폭·높이의 %), rot(돌린 각도), flip(좌우 뒤집기), op(진하기)
// 움직임 점이 있으면 이 값에서 시작해 점대로 움직이고, 없으면 이 자리에 화면 움직임(다가가기·흐르기)을 얹어요
const sceneBase = x => ({ zoom: x.zoom ?? 100, x: x.px ?? 0, y: x.py ?? 0, rot: x.rot ?? 0 });
// 움직임 장면: 장들을 장면 한 칸으로 묶은 것 (캐릭터 움직임·입체 움짤·묶은 움짤). 장 그림은 보관함에 보이지 않게 두어요
// 장면 = { seq(장 그림 id 목록), sd(한 장 길이, 또는 장마다의 길이 목록), from(몇 초부터), dur, loop(길게 늘이면 되풀이), name, rig(캐릭터 움직이기로 다시 고칠 때 { key, src }) }
const seqDurs = x => (Array.isArray(x.sd) ? x.sd : x.seq.map(() => x.sd || 0.1));
export const seqLen = x => seqDurs(x).reduce((a, d) => a + d, 0);
// p(0~1) 때 보이는 장의 그림 id
function seqAt(x, p) {
  const D = seqDurs(x), L = seqLen(x); let t = (x.from || 0) + p * x.dur;
  if (x.ramp) t = rampSrc(x, p);   // 서서히 바뀌는 빠르기
  if (x.loop && L > 0 && t > L) t -= Math.floor((t - 1e-6) / L) * L;
  t = clamp(t, 0, Math.max(0, L - 1e-6)); let a = 0;
  for (let i = 0; i < D.length; i++) { a += D[i]; if (t < a) return x.seq[i]; }
  return x.seq[x.seq.length - 1];
}
// 움직임 장면은 보이는 장부터 다음 몇 장만 미리 풀어요 (재생할 때 비는 장이 없게. 수백 장을 한꺼번에 풀면 메모리가 몇 GB씩 차요)
const WARM = 24, warmAt = new Map();
function warmSeq(x, id) { const i = x.seq.indexOf(id); if (i < 0 || warmAt.get(x.id) === i) return; warmAt.set(x.id, i); for (let k = 0; k < Math.min(WARM, x.seq.length); k++) { const j = x.loop ? (i + k) % x.seq.length : i + k; if (j >= x.seq.length) break; if (!state.bitmaps.has(x.seq[j])) picLoad(x.seq[j]); } }
// 장면 그림을 조용히 풀고 다 되면 미리보기만 다시 그려요 (재생 중이면 재생이 그려요). 시간 막대·패널은 그대로라 장면이 수백 개여도 가벼워요
let picRaf = 0;
const picLoad = id => ensureBitmapQuiet(id).then(b => { if (b && !picRaf && !EXPORTING) picRaf = requestAnimationFrame(() => { picRaf = 0; if (!V.playing && !EXPORTING) draw(); }); return b; });
// 풀어 둔 장면 그림이 많아지면 재생 막대(내보낼 때는 그 시각)에서 먼 것부터 내려요. 그림판·컷·얹은 그림이 쓰는 그림은 그대로 둬요.
// AI 중간 장면이나 예상 용량 재기처럼 그림을 들고 기다리는 일이 도는 동안에는 내리지 않아요 (내린 그림은 보일 때 다시 풀어요)
// 재생 막대(내보낼 때는 그 시각 t) 다음 장면 n개도 미리 풀어 둬요 (재생하다 장면이 바뀔 때 빈 화면이 끼지 않게, 내보낼 때 장면마다 풀기를 기다리지 않게).
// span = 그 시각부터 몇 초 안에 시작하는 장면까지만 (긴 장면이면 바로 다음 하나만. 짧은 장면이 많을 때만 여럿을 함께 풀어요)
function warmAhead(s, t = V.t, n = 2, span = Infinity) {
  let a = 0, i = 0; for (; i < s.scenes.length - 1 && t + 1e-9 >= a + s.scenes[i].dur; i++) a += s.scenes[i].dur;
  a += (s.scenes[i] || { dur: 0 }).dur;
  for (const x of s.scenes.slice(i + 1, i + 1 + n)) { const id = x.clip ? null : picId(x); if (id && !state.bitmaps.has(id)) picLoad(id); if ((a += x.dur) - t > span) break; }
}
const PIC_BUDGET = 384 * 1048576; let trimT = 0;
function trimPics(t = V.t, force) {
  if (interpBusy || GRAB > 0) return; const now = Date.now(); if (!force && now - trimT < 400) return; trimT = now;
  const p = state.project, s = seqOf(); if (!s) return;
  const keep = new Set(); for (const c of p.canvases || []) for (const l of c.layers || []) { keep.add(l.mediaId); if (l.maskId) keep.add(l.maskId); }
  for (const pg of p.pages || []) for (const e of pg.els || []) { if (e.mediaId) keep.add(e.mediaId); for (const l of e.layers || []) keep.add(l.mediaId); }
  for (const q of p.sequences || []) for (const o of q.overs || []) if (o.mediaId) keep.add(o.mediaId);
  const far = new Map(), near = (id, a, b) => { const d = t < a ? a - t : t > b ? t - b : 0; if (!far.has(id) || d < far.get(id)) far.set(id, d); };
  for (const q of p.sequences || []) if (q !== s) for (const x of q.scenes || []) for (const id of x.seq || [x.mediaId]) if (id) far.set(id, 1e9);
  let a = 0; for (const x of s.scenes) { if (x.seq) { const D = seqDurs(x), L = seqLen(x) || 1; let c = 0; x.seq.forEach((id, k) => { let u = c - (x.from || 0); if (x.loop && u < 0) u += L; near(id, a + Math.max(0, u), a + Math.max(0, u) + D[k]); c += D[k]; }); } else if (x.mediaId) near(x.mediaId, a, a + x.dur); a += x.dur; }
  const L = [...state.bitmaps].filter(([id, b]) => far.has(id) && !keep.has(id) && b && b.width).map(([id, b]) => [id, b, far.get(id), b.width * b.height * 4]);
  let bytes = L.reduce((n, x) => n + x[3], 0); if (bytes <= PIC_BUDGET) return;
  for (const [id, b, d, n] of L.sort((x, y) => y[2] - x[2])) { if (bytes <= PIC_BUDGET * 0.75 || d < 0.5) break; if (b.close) b.close(); state.bitmaps.delete(id); bytes -= n; }
}
// 장면을 얼마까지 늘릴 수 있는지: 영상 클립은 파일 끝까지, 움직임 장면은 되풀이하지 않으면 마지막 장까지
const maxDur = x => rampMax(x, x.clip ? Math.max(0.02, (x.cd || 36000) - (x.from || 0)) : x.seq && !x.loop ? Math.max(0.02, seqLen(x) - (x.from || 0)) : 600);
const picId = x => (x.seq ? x.seq[0] : x.mediaId);   // 장면의 (첫) 그림
const thumbOf = x => (x.clip ? x.thumb : state.thumbs.get(picId(x))) || '';
function scenePic(x, p) {
  if (x.clip) { const v = clipFrame(x, p); return v && v.videoWidth ? { width: v.videoWidth, height: v.videoHeight, pic: v.pic || v } : null; }   // 내보낼 때는 차례로 풀어 둔 장면 { videoWidth, videoHeight, pic } (clipread.js)
  if (x.seq) { const id = seqAt(x, p), b = state.bitmaps.get(id); warmSeq(x, id); if (!b) picLoad(id); return b || x.seq.map(i => state.bitmaps.get(i)).find(Boolean) || null; }   // 아직 안 풀린 장은 풀린 장으로 대신 (검게 깜빡이지 않게)
  const b = state.bitmaps.get(x.mediaId); if (!b) picLoad(x.mediaId); return b || null;
}
// 장면의 p 때 그림을 풀어 둬요 (AI 중간 장면처럼 바로 그려야 할 때)
const sceneLoad = (x, p) => (x.clip ? clipOf(x.clip).wait : ensureBitmap(x.seq ? seqAt(x, p) : x.mediaId));
// p = 장면 안에서 0~1. 돌려주는 것: 가운데 자리, 그림 반폭·반높이(크기까지 곱한 것), 각도
function sceneGeo(x, b, w, h, p) {
  const k = (x.fit === 'cover' ? Math.max : Math.min)(w / b.width, h / b.height), B = sceneBase(x);
  const m = x.move, amt = (x.moveAmt ?? 12) / 100, e = p * p * (3 - 2 * p);   // 처음과 끝은 부드럽게
  const z = m === 'in' ? 1 + amt * e : m === 'out' ? 1 + amt * (1 - e) : m ? 1 + amt : 1, sh = amt / 2 * (1 - 2 * e);
  const ox = m === 'left' ? sh * w : m === 'right' ? -sh * w : 0, oy = m === 'up' ? sh * h : m === 'down' ? -sh * h : 0;
  // 점으로 직접 정한 움직임이 있으면 그것을 써요 (zoom = 확대 %, x·y = 화면 크기에 견준 밀기 %, rot = 각도)
  const K = keysOf(x), tt = p * x.dur, on = K.length > 0, zz = on ? valAt(B.zoom, K, tt, 'zoom') / 100 : B.zoom / 100 * z;
  return projectPlane({ cx: w / 2 + (on ? valAt(B.x, K, tt, 'x') : B.x) / 100 * w + (on ? 0 : ox), cy: h / 2 + (on ? valAt(B.y, K, tt, 'y') : B.y) / 100 * h + (on ? 0 : oy), hw: b.width * k * zz / 2, hh: b.height * k * zz / 2, rot: on ? valAt(B.rot, K, tt, 'rot') : B.rot }, cameraAt(x.mvCam, p), 150, w, h);
}
function drawScene(g, x, w, h, p = 0) {
  const b = scenePic(x, p); if (!b) return;
  const G = sceneGeo(x, b, w, h, p);
  g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip(); g.translate(G.cx, G.cy); if (G.rot) g.rotate(G.rot * DEG); if (x.flip) g.scale(-1, 1);
  if (x.op != null && x.op < 1) g.globalAlpha *= clamp(x.op, 0, 1);
  if (!x.adj || !drawAdj(g, x, b, G, w, h)) {
    g.imageSmoothingQuality = 'high'; g.drawImage(b.pic || b, -G.hw, -G.hh, G.hw * 2, G.hh * 2);
  }
  g.restore();
  if (x.mvGrade) paintGrade(g, x.mvGrade, w, h); else paintLook(g, x.mvLook, w, h);   // 장면 넘김 전에 적용. 얹은 그림과 가사는 원래 색으로.

}
// 움짤 연출(8.x에서 가져온 것): 움직임 97가지, 장면 넘김 196가지, 입자·화면 효과. 처음 쓸 때 한 번 준비해요
let FXM = null;
export const fxLib = () => FXM || (registerMotions(FXM = makeFx({ newCanvas: (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, clamp, uid: () => uid('f'), gsTotal: () => (seqOf() ? total(seqOf()) : 0), gs: { get set() { return { bg: (seqOf() || {}).bg || '#000000' }; } } })), FXM);
// 움직임 한 칸의 모양: 내 움직임(my:)은 새 칸까지 계산하는 myAt, 나머지는 엔진 그대로
export const animVal = (F, n, p, w, h, base) => (isMy(n) ? myAt(n, p, w, h, base) : F.animAt(n, p, w, h, base));
const frac = v => v - Math.floor(v), strHash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
let glA = null, glB = null;
function glTrans(g, s, prev, x, k, p, w, h) {
  const F = fxLib(), bad = F.glt().bad, name = x.trans === 'gl:*' ? F.GLT_TOP.filter(n => !bad.has(n))[strHash(x.id) % Math.max(1, F.GLT_TOP.length)] : String(x.trans).slice(3); if (!name || bad.has(name)) return false;
  if (!glA || glA.width !== w || glA.height !== h) { glA = document.createElement('canvas'); glB = document.createElement('canvas'); glA.width = glB.width = w; glA.height = glB.height = h; }
  const ga = glA.getContext('2d'), gb = glB.getContext('2d'); ga.fillStyle = gb.fillStyle = s.bg || '#000'; ga.fillRect(0, 0, w, h); gb.fillRect(0, 0, w, h); drawScene(ga, prev, w, h, 1); drawScene(gb, x, w, h, p);
  let out = null; try { out = F.gltRender(name, glA, glB, k, w, h); } catch (_) { bad.add(name); }
  if (!out) return false; g.drawImage(out, 0, 0, w, h); return true;
}
// ---- 장면 넘김: x.trans = 없음(서서히) · push · up · flash · 'gl:이름'(특수) · 'gl:*'(무작위), x.fade = 넘기는 시간(초, 0이면 바로 넘김) ----
const TR2 = { push: '옆으로 밀기', up: '위로 밀기', flash: '번쩍' };
// 8.x에 한글 이름이 없던 특수 넘김 86가지 (미리보기 없이도 어떤 모양인지 알게)
const GLT_KO2 = { ApertureWipe: '조리개 닦기', ArrowWipe: '화살표 닦기', BandWipe: '띠 닦기', BlockSlide: '블록 미끄럼', BloomDissolve: '빛 퍼지며 바뀜', BowTie: '나비넥타이 (세로)', BowTieHorizontal: '나비넥타이 (가로)', ButterflyWaveScrawler: '나비 물결', CellDissolve: '세포 번짐', Clothesline: '빨랫줄',
  ColorCoords: '색 좌표', ColorDistance: '색 차이로 바뀜', ColorPanelWipe: '색 판 닦기', ColorWrap: '색 감싸기', Comb: '빗살', CrazyParametricFun: '요란한 곡선', Crosshatch: '빗금 번짐', CurvedWipe: '곡선 닦기', CylinderRoll: '원통 굴리기', DefocusBlur: '초점 흐리며',
  DirectionalEased: '부드럽게 밀기', DirectionalScaled: '작아지며 밀기', DirectionalWipe: '비스듬히 닦기', DitherDissolve: '점 무늬 번짐', Drape: '천 드리우기', FacetedGlass: '깎은 유리', FallOver: '앞으로 넘어지기', FilmDissolve: '필름 번짐', FlowerWipe: '꽃 모양 닦기', FlyEye: '겹눈',
  FrostWipe: '성에 닦기', Funnel: '깔때기', GlintDissolve: '반짝 번짐', GlitchFlicker: '글리치 깜빡', GlowDissolve: '빛나며 번짐', GridFlip: '격자 뒤집기', HorizontalClose: '가로로 닫기', HorizontalOpen: '가로로 열기', HsvFade: '색상 돌며 바뀜', InsetWipe: '안쪽 네모 닦기',
  LeftRight: '좌우로 나뉘기', LightStreaks: '빛 줄무늬', LightWipe: '빛으로 닦기', LissajousTiles: '리사주 타일', LuminanceMelt: '밝기대로 녹기', MultiplyBlend: '곱해 섞기', NoiseDissolve: '잡티 번짐', PlasmaDissolve: '플라스마 번짐', PlusWipe: '더하기 모양 닦기', PowerKaleido: '강한 만화경',
  PuzzleCube: '퍼즐 큐브', RectangleCover: '네모 덮기', RectangleIris: '네모 조리개', Revolve: '빙 돌기', RingsWipe: '고리 닦기', Rolls: '말아 넘기기', RotateScaleVanish: '돌며 작아지기', SawtoothWipe: '톱니 닦기', SimpleFlip: '뒤집기', SlideAwayRight: '오른쪽으로 빠지기',
  Slides: '슬라이드', SnakeBlockWipe: '뱀 블록 닦기', SpiralBlockWipe: '나선 블록 닦기', SpiralWipe: '나선 닦기', SplitSlideInHorizontal: '가로로 갈라 들어오기', SplitSlideInOutHorizontal: '가로로 갈라 드나들기', SplitSlideInOutVertical: '세로로 갈라 드나들기', SplitSlideInVertical: '세로로 갈라 들어오기',
  SplitSlideOutHorizontal: '가로로 갈라 나가기', SplitSlideOutVertical: '세로로 갈라 나가기', StaticFade: '지직거리며 바뀜', StaticWipe: '지직 닦기', StretchSlide: '늘이며 밀기', StripDatamoshGlitch: '데이터 깨짐', TangentMotionBlur: '잔상 밀기', TopBottom: '위아래로 나뉘기', TvLostSignal: 'TV 신호 끊김',
  TvRoll: 'TV 화면 말림', UndulatingBurnOut: '일렁이며 타기', VerticalClose: '세로로 닫기', VerticalOpen: '세로로 열기', WaveWipe: '물결 닦기', WedgeWipe: '쐐기 닦기', WhipTilt: '휙 기울기', ZoomWipeLeft: '확대하며 왼쪽으로', ZoomWipeRight: '확대하며 오른쪽으로' };
export const trName = v => (v === 'none' ? '바로 넘기기' : !v ? '서서히 바뀌기' : TR2[v] || (v === 'gl:*' ? '특수 넘김 무작위' : fxLib().GLT_KO[v.slice(3)] || GLT_KO2[v.slice(3)] || v.slice(3)));
// 고를 수 있는 넘김 모두: [값, 이름]. 이 컴퓨터에서 못 그리는 특수 넘김은 빼요
const trList = () => { const F = fxLib(), bad = F.glt().bad; return [['none'], [''], ['push'], ['up'], ['flash'], ['gl:*'], ...F.GLT_TOP.map(n => ['gl:' + n]), ...F.GL_TRANS.filter(x => !F.GLT_KO[x.name]).map(x => ['gl:' + x.name])].filter(([v]) => !v.startsWith('gl:') || v === 'gl:*' || !bad.has(v.slice(3))).map(([v]) => [v, trName(v)]); };
// 장면 x로 넘어올 때의 넘김 [값, 시간]
const trOf = x => (x.fade > 0 ? [x.trans || '', x.fade] : ['none', 0]);
function setTr(x, v, d) { if (v === 'none' || !(d > 0)) { delete x.trans; delete x.fade; return; } if (v) x.trans = v; else delete x.trans; x.fade = +(+d).toFixed(3); }
// 새로 넣는 장면에 들어갈 넘김 (영상마다 정해요. 정하지 않았으면 8.x처럼 서서히 0.4초)
export const ntrOf = s => ({ k: '', d: 0.4, ...((s && s.ntr) || {}) });
function newTr(s, list) { const N = ntrOf(s); if (N.k !== 'none') list.forEach(x => setTr(x, N.k, N.d)); }
const noFirst = (s, list) => { const x = s.scenes[0]; if (x && list.includes(x)) setTr(x, 'none'); };   // 맨 앞 장면은 앞 장면이 없어서 넘김을 빼요
const trWord = x => { const [v, d] = trOf(x); return v === 'none' ? '바로 넘기기' : `${trName(v)} ${+d.toFixed(2)}초`; };
// 글자 얹기: 글자를 그림으로 만들어 두고 얹는 그림처럼 다뤄요
// 크기(fs) = 글자 높이가 영상 짧은 쪽의 몇 %인지예요. 글자 수가 늘어도 같은 크기로 보여요 (그림 스티커만 폭 %)
const PIC_FS = 160, BASE_FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const fontStr = (o, fs = PIC_FS) => `${o.mvWeight || (o.bold === false ? 500 : 800)} ${fs}px ${o.font || BASE_FONT}`;
// 글꼴 파일이 아직 안 올라왔으면 올라온 뒤 다시 그려요 (그 사이 기본 글꼴로 그린 것은 기억해 두지 않아요)
const fontWait = new Set();
function fontReady(o) {
  if (!o.font || !document.fonts) return true; const f = fontStr(o, 40); let ok = true; try { ok = document.fonts.check(f); } catch (_) { /* 모르는 글꼴 이름 */ }
  if (!ok && !fontWait.has(f)) { fontWait.add(f); document.fonts.load(f).catch(() => {}).finally(() => { textCache.clear(); glyphCache.clear(); if (!EXPORTING) draw(); }); }
  return ok;
}
// 글자 한 줄 그리기: 후광 → 테두리 → 글자 (x·y = 줄 가운데)
const textPattern=new Map();
function inkText(g, l, x, y, o, color, fs) {
  const sw = fs * (o.sw ?? 12) / 100, gl = fs * (o.glow || 0) / 100;
  if (gl > 0) { g.save(); g.shadowColor = o.glowColor || '#ffe25c'; g.shadowBlur = gl; g.fillStyle = o.glowColor || '#ffe25c'; g.fillText(l, x, y); g.fillText(l, x, y); g.restore(); }
  if (sw > 0) { g.strokeStyle = o.sc || '#000000'; g.lineWidth = sw; g.strokeText(l, x, y); }
  const a = clamp(o.mvFill ?? 1, 0, 1);
  if(a>0){g.save();g.globalAlpha *= a;g.fillStyle = color;g.fillText(l,x,y);g.restore();}
  if (o.mvPattern==='hatch') {
    const id=String(color), tile=textPattern.get(id) || document.createElement('canvas');
    if(!textPattern.has(id)){
      tile.width=tile.height=13;const pg=tile.getContext('2d');pg.strokeStyle=color;pg.lineWidth=3;pg.beginPath();
      pg.moveTo(-3,3);pg.lineTo(3,-3);pg.moveTo(-3,16);pg.lineTo(16,-3);pg.moveTo(10,16);pg.lineTo(16,10);pg.stroke();
      if(textPattern.size>=24)textPattern.clear();textPattern.set(id,tile);
    }
    g.fillStyle=g.createPattern(tile,'repeat')||color;g.fillText(l,x,y);
  }
}
const padOf = (o, fs) => fs * (o.sw ?? 12) / 100 + fs * (o.glow || 0) / 100 + (o.box ? fs * 0.3 : 0) + 4;
const hexA = (c, a) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); if (!m) return c || '#000'; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
// 글자 뒤 상자: 글자를 다 덮는 둥근 네모
function boxBehind(g, o, x, y, w, h, fs) { if (!o.box) return; const r = fs * 0.22; g.fillStyle = hexA(o.boxColor || '#000000', (o.boxA ?? 60) / 100); g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); g.fill(); }
const textStyleKey = o => [o.mvFlow,o.mvSpacing,o.mvLeading,o.mvFill,o.mvPattern,o.mvWeight];
const textCache = new Map();
function textPic(o) {
  const key = JSON.stringify([o.text, o.color, o.sc, o.sw, o.bold, o.font, o.glow, o.glowColor, o.box, o.boxColor, o.boxA,textStyleKey(o)]); let c = textCache.get(key); if (c) return c;
  const ok = fontReady(o), fs = PIC_FS, lines = String(o.text || ' ').split('\n'), font = fontStr(o), pad = padOf(o, fs), sw = fs * (o.sw ?? 12) / 100;
  c = document.createElement('canvas'); let g = c.getContext('2d'); g.font = font;
  const layout=customLayout(o) ? textLayout(o,String(o.text || ' '),fs,pad,l=>g.measureText(l).width) : null;
  const tw=layout?0:Math.max(1,...lines.map(l=>g.measureText(l).width));
  c.width=layout?.W||Math.ceil(tw+pad*2); c.height=layout?.H||Math.ceil(lines.length*fs*1.25+pad*2);
  g = c.getContext('2d'); g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const bx = pad - fs * 0.3 - sw / 2 - 2; boxBehind(g, o, bx, bx, c.width - bx * 2, c.height - bx * 2, fs);
  if (layout) for (const q of layout.list) inkText(g,q.ch,q.x,q.y,o,o.color || '#ffffff',fs);
  else lines.forEach((l, i) => inkText(g, l, c.width / 2, pad + fs * 0.62 + i * fs * 1.25, o, o.color || '#ffffff', fs));
  if (ok) { if (textCache.size > 60) textCache.clear(); textCache.set(key, c); } return c;
}
// 예전 작업의 글자 크기(영상 폭에 견준 그림 폭 %)를 그때 보이던 글자 높이(짧은 쪽 %)로 바꾸는 배율
const legacyK = (o, w, h) => PIC_FS * w / 100 / textPic(o).width / Math.min(w, h) * 100;
// t초에 그릴 크기(px): 글자는 글자 높이, 그림은 영상 폭 기준
function overSize(o, b, K, lt, w, h) {
  if (o.text == null) { const dw = w * valAt(o.size ?? 30, K, lt, 'size') / 100; return [dw, dw * b.height / b.width]; }
  const fs = o.fs != null ? valAt(o.fs, K, lt, 'fs') : valAt(o.size ?? 30, K, lt, 'size') * legacyK(o, w, h), k = Math.min(w, h) * fs / 100 / PIC_FS;
  return [b.width * k, b.height * k];
}
// 예전 작업의 글자를 새 크기(fs)로 옮겨요. 보이는 크기는 그대로예요
export function upText(o, s) {
  if (o.text == null || o.fs != null) return;
  if (o.to && !o.keys) { o.keys = [{ t: o.dur, ...o.to }]; delete o.to; }
  const k = legacyK(o, s.w, s.h); o.fs = +((o.size ?? 30) * k).toFixed(2);
  for (const q of o.keys || []) if (q.size != null) { q.fs = +(q.size * k).toFixed(2); delete q.size; }
  delete o.size;
}
// 한 글자씩: 글자마다 따로 그림을 만들어 두고, 글자마다 시간 차를 두어 움직여요
export const PER = [['', '한꺼번에'], ['each', '한 글자씩 (나타날 때 움직임을 글자마다)'], ['type', '타자기 (한 글자씩 찍기)'], ['blur', '흐릿하다 또렷하게'], ['drop', '위에서 툭 떨어지기']];
export const TFX = [['', '없음'], ['wave', '물결'], ['float', '둥실둥실'], ['shiver', '덜덜 떨기'], ['rainbow', '무지개 색'], ['flicker', '깜빡임'], ['neon', '네온 숨쉬기'], ['glitch', '지지직 (글리치)']];
const glyphCache = new Map(), hash1 = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
function glyphsOf(o, color) {
  const key = JSON.stringify([o.text, color, o.sc, o.sw, o.bold, o.font, o.glow, o.glowColor, o.box,textStyleKey(o)]); let G = glyphCache.get(key); if (G) return G;
  const ok = fontReady(o), fs = PIC_FS, lines = String(o.text || ' ').split('\n'), font = fontStr(o), pad = padOf(o, fs), m = document.createElement('canvas').getContext('2d'); m.font = font;
  if(customLayout(o)){
    const {W,H,list:cells}=textLayout(o,String(o.text||' '),fs,pad,l=>m.measureText(l).width), cnt=[];
    const list=cells.map((q,i)=>{
      const c=document.createElement('canvas');c.width=Math.ceil(q.w+pad*2);c.height=Math.ceil(fs*1.25+pad*2);
      const g=c.getContext('2d');g.font=font;g.textAlign='center';g.textBaseline='middle';g.lineJoin='round';
      inkText(g,q.ch,c.width/2,c.height/2,o,color,fs);cnt[q.li]=(cnt[q.li]||0)+1;
      return {...q,c,i};
    });
    G={W,H,list,cnt};if(ok){if(glyphCache.size>40)glyphCache.clear();glyphCache.set(key,G);}return G;
  }
  const rows = lines.map(l => { const seg = window.Intl && Intl.Segmenter ? [...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(l)].map(x => x.segment) : Array.from(l); return seg.map(ch => ({ ch, w: m.measureText(ch).width })); });
  const W = Math.ceil(Math.max(1, ...rows.map(r => r.reduce((a, x) => a + x.w, 0))) + pad * 2), H = Math.ceil(lines.length * fs * 1.25 + pad * 2), list = []; let i = 0;
  rows.forEach((r, li) => { let x = (W - r.reduce((a, q) => a + q.w, 0)) / 2; let j = 0; for (const q of r) { if (q.ch.trim()) { const c = document.createElement('canvas'); c.width = Math.ceil(q.w + pad * 2); c.height = Math.ceil(fs * 1.25 + pad * 2); const g = c.getContext('2d'); g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; inkText(g, q.ch, c.width / 2, c.height / 2, o, color, fs); list.push({ c, w: q.w, x: x + q.w / 2, y: pad + fs * 0.62 + li * fs * 1.25, i: i++, li, j: j++ }); } x += q.w; } });
  const cnt = []; for (const q of list) cnt[q.li] = (cnt[q.li] || 0) + 1;
  G = { W, H, list, cnt }; if (ok) { if (glyphCache.size > 40) glyphCache.clear(); glyphCache.set(key, G); } return G;
}
// k = 글자 그림 1px이 화면에서 몇 px인지
// X = 줄 전체에 걸린 내 움직임의 새 칸 (있는 동안·사라질 때), 글자마다의 새 칸은 나타날 때 움직임에서
function drawGlyphs(g, o, lt, k, w, h, X) {
  const rainbow = o.tfx === 'rainbow', L = fxLook(o, X), G = glyphsOf(L, rainbow ? '#ff4040' : (L.color || '#ffffff')), F = fxLib(), gap = o.gap ?? 0.07, base = Math.min(w, h) / 1000, ad = (o.ain && o.ain.d) || 0.6, n = G.list.length, ls0 = (X && X.ls) || 0;
  if (o.box) { const sw = PIC_FS * (o.sw ?? 12) / 100, bx = padOf(o, PIC_FS) - PIC_FS * 0.3 - sw / 2 - 2; boxBehind(g, o, (bx - G.W / 2) * k, (bx - G.H / 2) * k, (G.W - bx * 2) * k, (G.H - bx * 2) * k, PIC_FS * k); }
  for (const q of G.list) {
    const d = rankOf(o.order, q.i, n, o.text) * gap, gw = q.c.width * k, gh = q.c.height * k; let a = 1, blur = 0, dy = 0, dx = 0, rot = 0, Xg = X ? cpForGlyph(X, q.x - q.c.width / 2, q.c.width, G.W) : null;
    if (o.per === 'type') { if (lt < d) continue; }
    else if (o.per === 'blur') { const p = clamp((lt - d) / 0.45, 0, 1); if (p <= 0) continue; a = p; blur = (1 - p) * 14 * k * 4; }
    else if (o.per === 'drop') { const p = clamp((lt - d) / 0.4, 0, 1); if (p <= 0) continue; const e = 1 - Math.pow(1 - p, 3); a = Math.min(1, p * 2); dy = -(1 - e) * G.H * k * 0.9; }
    if (o.tfx === 'wave') dy += Math.sin(lt * 5 - q.i * 0.55) * G.H * k * 0.1; else if (o.tfx === 'float') { dy += Math.sin(lt * 2 + q.i * 0.9) * G.H * k * 0.05; rot = Math.sin(lt * 1.6 + q.i) * 0.06; }
    else if (o.tfx === 'shiver') { const f = Math.floor(lt * 24); dx += (hash1(f, q.i) - 0.5) * gw * 0.08; dy += (hash1(q.i, f) - 0.5) * gw * 0.08; } else if (o.tfx === 'flicker') a *= hash1(Math.floor(lt * 12), q.i) > 0.22 ? 1 : 0.3;
    const neon = o.tfx === 'neon' ? (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(lt * Math.PI * 2))) * 16 * base : 0, j = o.tfx === 'glitch' ? hash1(Math.floor(lt * 12), 7.7) : 1, gl = j < 0.35 ? (j - 0.17) * gh * 0.5 : 0;
    g.save(); g.translate((q.x - G.W / 2) * k + dx, (q.y - G.H / 2) * k + dy); if (rot) g.rotate(rot); g.globalAlpha *= a;
    if (o.per === 'each' && o.ain && F.ANIM_CSS[o.ain.n]) { const p = (lt - d) / ad; if (p < 0) { g.restore(); continue; } if (p < 1) { const v = animVal(F, o.ain.n, p, gw, gh, base); F.animApply(g, v); Xg = mergeFx(Xg, v); } }
    const ls = ls0 + (Xg && Xg !== X && Xg.ls != null ? Xg.ls - ls0 : 0); if (ls) g.translate(ls * PIC_FS * (q.j - ((G.cnt[q.li] || 1) - 1) / 2) * k, 0);   // 자간 (em)
    if (blur > 0.3 || rainbow || neon) g.filter = `${blur > 0.3 ? `blur(${blur.toFixed(1)}px) ` : ''}${rainbow ? `hue-rotate(${Math.round((lt * 140 + q.i * 32) % 360)}deg) ` : ''}${neon ? `drop-shadow(0 0 ${neon.toFixed(1)}px ${o.glowColor || '#ff3fa4'})` : ''}`.trim();
    if (fxOn(Xg)) { const Lq = fxLook(o, Xg), c = Lq === L ? q.c : (glyphsOf(Lq, rainbow ? '#ff4040' : (Lq.color || '#ffffff')).list[G.list.indexOf(q)] || q).c, s2 = c.width / q.c.width; drawFx(g, c, -gw * s2 / 2, -gh * (c.height / q.c.height) / 2, gw * s2, gh * (c.height / q.c.height), Xg); }
    else g.drawImage(q.c, -gw / 2, -gh / 2, gw, gh);
    if (gl) { g.globalAlpha *= 0.55; g.filter = 'hue-rotate(160deg) saturate(3)'; g.drawImage(q.c, -gw / 2 + gl, -gh / 2, gw, gh); g.filter = 'hue-rotate(260deg) saturate(3)'; g.drawImage(q.c, -gw / 2 - gl * 0.6, -gh / 2 + gl * 0.15, gw, gh); }   // 지지직: 색이 어긋난 그림자가 잠깐씩
    g.restore();
  }
}
// 자막 한 개의 자리: 크기 = 영상 높이의 %, 자리 = 아래·가운데·위
function capLay(c, w, h) {
  const size = h * (c.size || 5) / 100, lines = String(c.text || '').split('\n'), lh = size * 1.3;
  // 끌어서 옮긴 자막은 x·y(영상 폭·높이의 %, 글 덩어리의 가운데)를 따르고, 아니면 위·가운데·아래 자리를 따라요
  const y0 = c.y != null ? h * c.y / 100 - (lines.length - 1) * lh / 2 : c.pos === 'top' ? size * 1.2 : c.pos === 'middle' ? h / 2 - (lines.length - 1) * lh / 2 : h - size * 1.2 - (lines.length - 1) * lh;
  return { size, lines, lh, y0, cx: c.x != null ? w * c.x / 100 : w / 2, font: `700 ${size}px ${c.font || BASE_FONT}` };
}
export function renderSeq(g, s, t, w, h) {
  g.fillStyle = s.bg || '#000'; g.fillRect(0, 0, w, h);
  let a = 0, i = 0; for (; i < s.scenes.length - 1 && t + 1e-9 >= a + s.scenes[i].dur; i++) a += s.scenes[i].dur;
  const x = s.scenes[i]; if (!x) return;
  const f = Math.min(x.fade || 0, x.dur), prev = s.scenes[i - 1], on = f > 0 && prev && t - a < f;
  if (on && x.trans && x.trans.startsWith('gl:') && glTrans(g, s, prev, x, (t - a) / f, (t - a) / x.dur, w, h)) { /* 특수 넘김으로 그렸어요 */ }
  else if (on && TR2[x.trans]) {   // 옆으로 밀기·위로 밀기·번쩍 (8.x 기본 넘김)
    const k = smooth((t - a) / f), p = (t - a) / x.dur, at = (y, q, dx, dy) => { g.save(); g.translate(dx, dy); g.fillStyle = s.bg || '#000'; g.fillRect(0, 0, w, h); drawScene(g, y, w, h, q); g.restore(); };
    if (x.trans === 'push') { at(prev, 1, -w * k, 0); at(x, p, w * (1 - k), 0); }
    else if (x.trans === 'up') { at(prev, 1, 0, -h * k); at(x, p, 0, h * (1 - k)); }
    else { const u = (t - a) / f; at(u < 0.5 ? prev : x, u < 0.5 ? 1 : p, 0, 0); g.fillStyle = `rgba(255,255,255,${(1 - Math.abs(u * 2 - 1)).toFixed(3)})`; g.fillRect(0, 0, w, h); }   // 하얗게 번쩍했다가 다음 장면으로
  }
  else if (on) {   // 앞 장면 위에 이 장면을 (바탕까지 그린 뒤) 점점 진하게
    drawScene(g, prev, w, h, 1);
    if (!fadeCv || fadeCv.width !== w || fadeCv.height !== h) { fadeCv = document.createElement('canvas'); fadeCv.width = w; fadeCv.height = h; }
    const fg = fadeCv.getContext('2d'); fg.fillStyle = s.bg || '#000'; fg.fillRect(0, 0, w, h); drawScene(fg, x, w, h, (t - a) / x.dur);
    g.save(); g.globalAlpha = (t - a) / f; g.drawImage(fadeCv, 0, 0); g.restore();
  }
  else drawScene(g, x, w, h, Math.min(1, (t - a) / x.dur));
  // 얹는 그림: 장면 위, 자막 아래. 자리는 가운데 기준 %, 크기는 글자면 글자 높이(짧은 쪽 %), 그림이면 영상 너비의 %
  const camera = cameraAt(x.mvCam, Math.min(1, (t - a) / x.dur));
  const live = (s.fxOff ? [] : s.fx || []).filter(f => t >= (f.t0 || 0) && t <= (f.t1 == null ? 1e9 : f.t1) + 1e-6), kindOf = f => (fxLib().FXK[f.kind] || [])[2];
  for (const f of live) if (kindOf(f) === 'p') fxLib().fxParticles(g, f, t, w, h);
  for (const o of s.overs || []) {
    if (o.hide || t + 1e-9 < o.t0 || t + 1e-9 >= o.t0 + o.dur) continue;   // 숨긴 레이어는 미리보기·내보내기 모두 빠져요
    const phase=o.text!=null ? textPhase(o,t-o.t0,fpsOf(s)) : null, ink=phase?.ink||o;
    const b = o.text != null ? textPic(ink) : o.clip ? overClipPic(o, t) : state.bitmaps.get(o.mediaId); if (!b) { if (!o.clip) ensureBitmap(o.mediaId); continue; }
    // 움직임 점이 있으면 처음 값에서 점마다의 값으로 바뀌어요
    const K = keysOf(o), lt = dropTime(o, t - o.t0), at = (k, def) => valAt(o[k] ?? def, K, lt, k), [dw, dh] = overSize(o, b, K, lt, w, h), r = at('rot', 0);
    const cue=o.mvCue ? cueAt(o,lt,fpsOf(s)) : null;
    const box=cueBox({cx:w*at('x',50)/100,cy:h*at('y',50)/100,hw:dw/2,hh:dh/2,rot:r},cue,w,h);
    const G = projectPlane(box, camera, planeOf(o), w, h);
    g.save(); g.globalAlpha = clamp(at('opacity', 1), 0, 1); g.imageSmoothingQuality = 'high';
    g.translate(G.cx, G.cy); if (G.rot) g.rotate(G.rot * DEG); if (G.view) g.scale(G.view.k, G.view.k); if (o.flip) g.scale(-1, 1);
    if (o.blend) g.globalCompositeOperation = blendOp(o);   // 섞는 법 (vtrack.js)
    // Keep the previous animation values stored. One movement path owns each active cue.
    if (cue && drawCue(g,ink,cue,b,box.hw*2,box.hh*2,w,h,dw/b.width*PIC_FS,
        ()=>glyphsOf(ink,ink.color||'#ffffff'), text=>textPic({...ink,text,box:false}))) {
      g.restore();continue;
    }
    // 나타날 때 · 있는 동안 · 사라질 때의 움직임
    let X = null;   // 내 움직임의 새 칸 (흐림·드러내기·자간·후광·색·색 번짐)
    if (o.ain || o.aloop || o.aout) { const F = fxLib(), age=phase?.age??lt, left = o.dur - age, base = Math.min(w, h) / 1000, on = (n, p) => { if (!F.ANIM_CSS[n]) return; const v = animVal(F, n, clamp(p, 0, 1), dw, dh, base); F.animApply(g, v); X = mergeFx(X, v); };
      if (o.aloop) on(o.aloop.n, frac(age / Math.max(0.1, o.aloop.d || 1)));
      if (o.ain && !o.per && age < (o.ain.d || 0.6)) on(o.ain.n, age / (o.ain.d || 0.6)); else if (o.aout && left < (o.aout.d || 0.6)) on(o.aout.n, 1 - left / (o.aout.d || 0.6)); }
    if (o.mask && maskDraw(g, o, b, dw, dh)) { g.restore(); continue; }   // 가리기 (vtrack.js)
    if (o.text != null && (o.per || o.tfx || (X && Math.abs(X.ls || 0) > 1e-3))) drawGlyphs(g, ink, phase.age, dw / b.width, w, h, X);
    else if (fxOn(X)) { const L = o.text != null ? fxLook(ink, X) : o, bb = L !== ink ? textPic(L) : b, kk = dw / b.width; drawFx(g, bb, -bb.width * kk / 2, -bb.height * kk / 2, bb.width * kk, bb.height * kk, X); }
    else g.drawImage(b, -dw / 2, -dh / 2, dw, dh);
    g.restore();
  }
  for (const f of live) if (kindOf(f) === 's') fxLib().fxScreen(g, f, t, w, h);
  paintFrame(g, x.mvFrame, w, h);   // 화면에 고정. 자막·녹화 HUD 아래.
  // 자막: 영상 높이에 맞춰 크기를 정해요
  for (const c of s.capOff ? [] : s.caps || []) {
    if (t < c.t0 || t >= c.t0 + c.dur || !String(c.text || '').trim()) continue;
    const L = capLay(c, w, h); fontReady(c); g.font = L.font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    if (c.box) L.lines.forEach((ln, k) => { const tw = g.measureText(ln).width; g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(L.cx - tw / 2 - L.size * 0.35, L.y0 + k * L.lh - L.lh / 2, tw + L.size * 0.7, L.lh); });
    const sw = L.size * (c.sw ?? (c.box ? 0 : 16)) / 100;
    L.lines.forEach((ln, k) => { if (sw > 0) { g.strokeStyle = c.sc || '#000000'; g.lineWidth = sw; g.strokeText(ln, L.cx, L.y0 + k * L.lh); } g.fillStyle = c.color || '#ffffff'; g.fillText(ln, L.cx, L.y0 + k * L.lh); });
  }
  for (const f of live) if (kindOf(f) === 'c') fxLib().fxScreen(g, f, t, w, h);   // 카메라 화면은 맨 위에
}
// 보관함 그림들을 장면으로. 영상이 비어 있으면 첫 그림 크기에 맞춰요. dur은 한 값이거나 장면마다의 길이 목록
// at = 넣을 자리(장면 번호, 없으면 맨 뒤). 새 장면에는 영상의 '새 장면 넘김'이 들어가요 (8.x처럼 처음엔 서서히 0.4초)
export function addScenes(mediaIds, dur, label, at) {
  const p = state.project, ms = mediaIds.map((id, i) => [p.media.find(m => m.id === id), Array.isArray(dur) ? dur[i] : dur]).filter(x => x[0]); if (!ms.length) return 0;
  const fresh = !seqOf() || !seqOf().scenes.length, s = ensureSeq(), m0 = ms[0][0];
  if (fresh) firstSize(s, m0.w, m0.h);
  const made = ms.map(([m, d]) => ({ id: uid('s'), mediaId: m.id, dur: d || 2, fit: 'contain' }));   // 그림은 보일 때 풀어요 (수백 장을 넣어도 메모리가 차지 않게)
  newTr(s, made); s.scenes.splice(at == null ? s.scenes.length : clamp(at, 0, s.scenes.length), 0, ...made); noFirst(s, made);
  V.sel = new Set(made.map(x => x.id)); V.focus = null;   // 넣은 장면을 골라 둬요 (다음에 넣는 것은 그 뒤에 이어 붙어요)
  commit(label || (ms.length > 1 ? `장면 ${ms.length}개 넣기` : '장면 넣기')); return ms.length;
}
// 넣을 자리 (보관함 두 번 누르기·Enter·오른쪽 메뉴·'고른 그림 넣기'·미리보기에 놓기·Ctrl+O): 고른 장면 바로 뒤, 고른 장면이 없으면 재생 막대에서 가까운 장면 경계
// (재생 막대가 맨 처음에 있으면 맨 뒤), 장면이 없으면 맨 뒤(null). 장면 줄에 끌어 놓으면 놓은 자리에서 가까운 경계예요
export function insAt() {
  const s = seqOf(); if (!s || !s.scenes.length) return null;
  let i = -1; s.scenes.forEach((x, j) => { if (V.sel.has(x.id)) i = j; }); if (i >= 0) return i + 1;
  if (V.t < 1e-3) return null;
  const st = startsOf(s); return st.reduce((b, v, j) => (Math.abs(v - V.t) < Math.abs(st[b] - V.t) ? j : b), 0);
}
let follow = false;   // 다음에 그릴 때 시간 막대를 재생 막대 자리로 넘겨요 (가운데에 끼운 장면이 화면 밖이면 보이게)
// 넣은(고른) 장면이 다 나타난 때로 재생 막대를 옮겨요 (서서히 바뀌는 넘김이 있으면 장면 첫머리에는 앞 장면이 보여서, 넘김이 끝난 뒤로)
function showMade() { const s = seqOf(), x = s && s.scenes.find(y => V.sel.has(y.id)); if (!x) return; if (V.playing) play(false); const a = startOf(s, x.id); V.t = clamp(a > 0 ? a + Math.min(x.fade || 0, x.dur * 0.9) : 0, 0, Math.max(0, total(s) - 1e-4)); follow = true; emit(); }
// 보관함 그림들을 지금 영상에 넣어요 (보관함에서 두 번 누르기·Enter·오른쪽 메뉴, '고른 그림 넣기'). 맨 끝이 아니면 몇 번째에 들어갔는지 알려 줘요
export function placeScenes(ids, at = insAt()) {
  const n0 = seqOf() ? seqOf().scenes.length : 0, n = addScenes(ids, undefined, undefined, at); if (!n) return 0;
  showMade(); const w = placeWord(n0);
  if (n > 1 || (w && w !== '맨 끝에 ')) toast(`${n > 1 ? `장면 ${n}개를` : '장면을'} ${w}넣었어요.`);   // 한 장을 맨 끝에 붙이면 보이는 그대로라 알리지 않아요
  return n;
}
// 보관함에서 고른 것들을 차례대로: 그림은 장면, 영상 파일은 클립 하나, 소리 파일은 소리 줄(t초, 없으면 재생 막대 자리)에
// 보관함의 파일은 그대로 두고 영상 쪽에 한 벌 담아요 (보관함에서 빼도 영상에서는 그대로 나와요)
const binFile = async m => { const b = await mediaBlob(m.id); return b ? new File([b], m.name, { type: b.type || (m.type === 'audio' ? 'audio/mpeg' : 'video/mp4') }) : null; };
export async function placeFromBin(ids, at = insAt(), t) {
  ids = await swapEdited([].concat(ids)); if (!ids) return 0;   // 흰칠한 그림이 가리기 전 원본으로 장면에 들어가지 않게 (검수 1번)
  const L = ids.map(id => state.project.media.find(m => m.id === id)).filter(Boolean); if (!L.length) return 0;
  if (!L.some(isAvMedia)) return placeScenes(L.map(m => m.id), at);
  const n0 = seqOf() ? seqOf().scenes.length : 0; let pos = at, n = 0, a = 0, bad = 0;
  for (let i = 0; i < L.length; i++) {
    const m = L[i];
    if (!isAvMedia(m)) { const run = []; while (i < L.length && !isAvMedia(L[i])) run.push(L[i++].id); i--; const k = addScenes(run, undefined, undefined, pos); n += k; if (pos != null) pos += k; continue; }
    const f = await binFile(m); if (!f) { bad++; continue; }
    if (m.type === 'audio') a += await addSounds([{ blob: f, name: m.name, t0: t ?? V.t }], '소리 넣기');
    else { const k = await clipToScenes(f, false, pos) || 0; n += k; if (pos != null) pos += k; }
  }
  if (bad) toast(`보관함 파일 ${bad}개를 찾지 못했어요.`, 'err');
  if (n) { showMade(); const w = placeWord(n0); if (n > 1 || a) toast(`${n ? `장면 ${n}개를 ${w}` : ''}${n && a ? ', ' : ''}${a ? `소리 ${a}개를 소리 줄에` : ''} 넣었어요.`); }
  else if (a) toast(a > 1 ? `소리 ${a}개를 재생 막대 자리에 넣었어요.` : '소리를 재생 막대 자리에 넣었어요. 재생하면 같이 들려요.');
  return n + a;
}
// 넣은(골라 둔) 장면이 들어간 자리: '맨 끝에 ', '맨 앞에 ', '3번째 자리에 ', 빈 영상에 처음 넣었으면 ''. n0 = 넣기 전 장면 수
let lastWhere = '';
export const placedWhere = () => lastWhere;   // 마지막으로 넣은 움직임 장면의 자리 ('3번째 자리에 ' 등, 알림에 써요)
function placeWord(n0) { const s = seqOf(), i = s ? s.scenes.findIndex(y => V.sel.has(y.id)) : -1; return !n0 || i < 0 ? '' : i + V.sel.size >= s.scenes.length ? '맨 끝에 ' : !i ? '맨 앞에 ' : `${i + 1}번째 자리에 `; }
// 캐릭터 움직임처럼 이미 그려진 장면들을 받아요. fps = 초당 장 수 하나, 또는 장마다의 길이(초) 목록
export const addFrames = (frames, fps, name, onStep) => framesIn(frames.length, i => frames[i], fps, name, onStep, { label: '장면 넣기' });
// 장들을 장면으로 넣어요. 장마다 그림은 보관함에 '보이지 않는 그림'으로 두어요 (움짤·영상 한 장 한 장이 보관함을 수백 장으로 채우지 않게.
// 장면을 지워서 안 쓰게 되면 '안 쓰는 그림 정리'로 지워져요). 한 번에 넣은 장면들은 한 묶음(grp)이라 '같은 움짤 장면 모두 고르기'·AI 중간 장면에서 함께 다뤄요
// get(i) = i번째 장(캔버스). 하나씩 만들어 바로 저장해서 메모리를 아껴요 (예전에는 수백 장을 다 들고 있었어요)
// durs = 초당 장 수, 또는 장마다의 길이(초) 목록 (움짤은 장마다 머무는 시간이 달라요. get이 채워 가도 돼요)
// o = { drop(이 장면 자리에 바꿔 넣기), type('image/png' | 'image/webp'), stop(), label, prep(s, 넣은 장 수: 같은 기록에 함께 넣을 일) }
export async function framesIn(n, get, durs, name, onStep, o = {}) {
  const ids = [], type = o.type || 'image/png', ext = type === 'image/webp' ? 'webp' : 'png', P0 = state.project;
  for (let i = 0; i < n && !(o.stop && o.stop()) && state.project === P0; i++) {
    const c = await get(i); if (!c) break;
    const blob = await new Promise(r => c.toBlob(r, type, 0.92)); if (!blob || state.project !== P0) break;
    ids.push((await addMedia(new File([blob], `${name} ${String(i + 1).padStart(3, '0')}.${ext}`, { type }), null, { hidden: true })).id);
    if (onStep) onStep(i + 1, n);
  }
  if (!ids.length || state.project !== P0) return 0;   // 도는 사이 다른 작업을 열었으면 넣지 않아요 (그림이 다른 작업에 들어가 장면이 비지 않게)
  const D = Array.isArray(durs) ? durs.slice(0, ids.length) : null, fresh = !seqOf() || !seqOf().scenes.length, s = ensureSeq(), m0 = state.project.media.find(m => m.id === ids[0]), grp = uid('g');
  if (fresh) { firstSize(s, m0.w, m0.h); s.fps = D ? fitFps(D) : durs; }
  const made = ids.map((id, i) => ({ id: uid('s'), mediaId: id, dur: D ? D[i] : 1 / durs, fit: 'contain', grp }));
  let at = o.at == null ? s.scenes.length : clamp(o.at, 0, s.scenes.length), old = null; if (o.drop) { const j = s.scenes.findIndex(x => x.id === o.drop); if (j >= 0) { old = s.scenes.splice(j, 1)[0]; at = j; } }
  if (old && old.fade > 0) { made[0].fade = old.fade; if (old.trans) made[0].trans = old.trans; } else if (!old) newTr(s, [made[0]]);   // 장들 사이는 바로 넘기고, 첫 장만 앞 장면에서 넘어와요 (8.x처럼)
  s.scenes.splice(at, 0, ...made); noFirst(s, made); V.sel = new Set(made.map(x => x.id)); V.focus = null;   // 넣은 장면을 골라 둬요 (바로 빠르기·솎기 등을 한꺼번에)
  if (o.prep) o.prep(s, made.length);
  commit(o.label || `장면 ${made.length}개 넣기`); return made.length;
}
// 같은 움짤·영상·캐릭터 움직임에서 나온 장면 묶음: 한 번에 넣은 장면(grp), 같은 영상 클립을 나눈 조각.
// 예전 작업은 '영상 장면/…'·'캐릭터 움직임/…' 폴더로 알아봐요. M = 그림 id → 그림 (여러 번 찾을 때 빠르게)
const FRAME_DIRS = ['영상 장면', '캐릭터 움직임'];
const mediaMap = () => new Map(state.project.media.map(m => [m.id, m]));
function grpOf(x, M = mediaMap()) {
  if (x.grp) return x.grp; if (x.clip) return 'c:' + x.clip;
  const m = x.mediaId && M.get(x.mediaId), F = state.project.folders || [], f = m && m.folder && F.find(q => q.id === m.folder), up = f && F.find(q => q.id === f.parent);
  return up && !up.parent && FRAME_DIRS.includes(up.name) ? 'f:' + f.id : null;
}
const grpScenes = (s, x) => { const M = mediaMap(), g = x && grpOf(x, M); return g ? s.scenes.filter(y => grpOf(y, M) === g) : []; };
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
// 예전 판은 빠르기를 바꾼 영상 클립의 소리를 저절로 껐어요(vol 0, 끄기 전 크기는 rampVol). 이제는 소리도 빠르기를 따라가서 그 크기로 되살려요
const clipVol = x => (x.rampVol != null && x.vol === 0 ? x.rampVol : x.vol ?? 1);
// 빠르기가 바뀌는 장면(sc)의 소리: 원본에서 쓰는 길이는 rampSrc가, 그때그때 빠르기는 rampV가 알려 줘요
const clipTracks = s => s.scenes.filter(x => x.clip && clipVol(x) > 0).map(x => ({ id: 'ca:' + x.id, clip: x.clip, name: x.name, vol: clipVol(x), t0: startOf0(s, x.id), from: x.from || 0, dur: x.dur, ...(rampOn(x) ? { sc: x } : {}) }));
// 위 레이어에 얹은 영상의 소리 (예전에는 나오지 않았어요). 짧아서 되풀이하면 소리도 되풀이해요
const overTracks = s => (s.overs || []).filter(o => o.clip && !o.hide && (o.vol ?? 1) > 0).map(o => { const f = o.from || 0, L = Math.max(0.05, (o.cd || 36000) - f);
  return { id: 'oa:' + o.id, clip: o.clip, name: o.name, vol: o.vol ?? 1, mute: !!o.mute, t0: o.t0, from: f, ...(o.loop && o.dur > L + 0.01 ? { dur: L, loop: true, span: o.dur } : { dur: Math.min(o.dur, L) }) }; });
const allTracks = s => [...tracksOf(s), ...clipTracks(s), ...overTracks(s)];
function ownTracks(s) { if (!s.audios) { s.audios = tracksOf(s).map(a => ({ ...a })); delete s.audio; } return s.audios; }
const AUD = new Map();   // id → { el, len, peaks }
const AUDBAD = new Set();   // 파일을 찾지 못한 소리
const AUDP = new Map();   // 불러오는 중인 것 (같은 소리를 두 번 만들지 않게: 겹쳐 만들면 먼저 튼 것이 멈추지 않아요)
function audOf(a) { let p = AUDP.get(a.id); if (!p) { p = audLoad(a); AUDP.set(a.id, p); } return p; }
// 소리를 못 불러왔거나 소리 요소가 고장 나면(저장 공간이 잠깐 막힘, 브라우저가 쉬던 요소를 놓아 버림 등) 잊고 조금 뒤 다시 불러요 (예전에는 한 번 실패하면 그 작업을 닫을 때까지 소리가 사라졌어요)
const AUDTRY = new Map();   // 소리 id → 다시 해 볼 수 있는 때
function audForget(id) { const o = AUD.get(id); if (o) { try { letGo(o.el); } catch (_) { /* 이미 놓았어요 */ } } AUD.delete(id); AUDP.delete(id); AUDBAD.delete(id); AUDTRY.set(id, performance.now() + 1500); }
async function audLoad(a) {
  let o = AUD.get(a.id); if (o) return o; const gen = cacheGen;
  let b = null; for (let k = 0; k < 3 && !b; k++) { b = await idb.get('blobs', a.clip ? 'clip:' + a.clip : 'aud:' + a.id).catch(() => null); if (!b && k < 2) await new Promise(r => setTimeout(r, 300)); }   // 저장 공간이 잠깐 막혀도 두 번 더 해 봐요
  if (!b || gen !== cacheGen) return null;
  o = { el: new Audio(URL.createObjectURL(b)), len: 0, peaks: null }; o.el.preservesPitch = false; AUD.set(a.id, o);   // 빠르기를 바꾸면 테이프처럼 높낮이도 같이 (내보낼 때와 같게)
  o.el.addEventListener('loadedmetadata', () => { if (!o.len && isFinite(o.el.duration)) o.len = o.el.duration; }, { once: true });   // 파형을 못 그리는 파일도 길이는 알아 둬요
  if (a.clip) return o;   // 클립 소리는 파형을 그리지 않아요 (긴 영상을 통째로 풀지 않으려고)
  const pre = PEAKS.get(a.id); if (pre) { PEAKS.delete(a.id); o.len = pre.len; o.peaks = pre.peaks; return o; }   // 넣을 때 풀어 본 파형 (vsound.js soundCheck)
  try {   // 파형: 800칸으로 줄여서 가장 큰 값만 남겨요
    const ac = new (window.AudioContext || window.webkitAudioContext)(), buf = await ac.decodeAudioData(await b.arrayBuffer()), d = buf.getChannelData(0), N = 800, st = Math.max(1, Math.floor(d.length / N)); o.len = buf.duration; o.peaks = new Float32Array(N);
    for (let k = 0; k < N; k++) { let m = 0; for (let q = k * st, e = Math.min(d.length, q + st); q < e; q += 8) { const v = Math.abs(d[q]); if (v > m) m = v; } o.peaks[k] = m; }
    ac.close();
  } catch (_) { /* 파형을 못 그려도 소리는 나요 */ }
  return o;
}
// 다른 작업을 열면 앞 작업의 영상·소리 파일을 놓아줘요 (메모리와 임시 주소를 돌려줘요). 내보내는 중이면 끝난 뒤 다음 변화 때 놓아줘요
let cachePid = null, cacheGen = 0;
const letGo = el => { el.pause(); URL.revokeObjectURL(el.src); el.removeAttribute('src'); el.load(); };
onChange(() => {
  if (FXM && state.project.motions) registerMotions();   // 작업에 담긴 내 움직임 (다른 컴퓨터에서 만든 것도)
  const id = state.project && state.project.id; if (id === cachePid || grabbing()) return; cachePid = id; cacheGen++;
  // 앞 작업의 재생 막대·고른 장면·고른 글자는 새 작업에 맞지 않아요 (넣는 자리가 엉뚱한 곳이 되지 않게 처음부터)
  if (V.playing) { V.playing = false; cancelAnimationFrame(V.raf); } V.rate = 1; V.stopAt = null; V.t = 0; V.sel = new Set(); V.focus = null;
  closeReaders(); for (const o of CLIP.values()) if (o.el) letGo(o.el); for (const o of AUD.values()) letGo(o.el);
  CLIP.clear(); AUD.clear(); AUDP.clear(); AUDBAD.clear(); AUDTRY.clear(); warmAt.clear();
});
export const mediaCache = () => ({ clips: CLIP.size, sounds: AUD.size });   // 시험용
// 시험용: 내보낼 때와 똑같이 t초마다 그린 화면 (fast = 클립을 차례로 풀어 쓰기, false면 예전처럼 장마다 옮겨 찾기). 돌려주는 것 = 장마다 화소(ImageData)
export async function exportFrames(times, w, h, fast = true) {
  const s = seqOf(); if (!s) return []; await loadAll(s); const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }), src = exportSrc(s), out = [];
  GRAB++; CLIP_FAST = fast;
  try { for (const t of times) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); await src.render(g, t, w, h); out.push(g.getImageData(0, 0, w, h)); } }
  finally { GRAB--; CLIP_FAST = true; if (!grabbing()) closeReaders(); }
  return out;
}
// 파일에서 쓰는 부분의 길이 (양 끝을 자른 것). 되풀이하면 이 부분을 되풀이해요
const lenOf = (a, o) => Math.max(0.05, a.dur ?? ((o && o.len) || 0) - (a.from || 0));
// 시간 막대에서 차지하는 길이: 되풀이하면 정한 만큼(정하지 않으면 영상 끝까지), 아니면 쓰는 부분만큼
const loops = (a, o) => !!a.loop && lenOf(a, o) > 0.1 && (a.dur != null || !!(o && o.len));
const spanOf = (a, o, T) => (loops(a, o) ? Math.max(0.1, a.span ?? (T - (a.t0 || 0))) : lenOf(a, o));
// 미리 보기: 지금 시각에 나와야 할 소리만 틀어요. 점점 크게·작게는 내보낼 때처럼 영상 끝에서 잘린 길이로 재요
function syncAudio(s, restart) {
  const live = new Set(), T = s ? total(s) : 0;
  for (const a of s ? allTracks(s) : []) {
    live.add(a.id); let o = AUD.get(a.id);
    if (o && o.el.error) { audForget(a.id); o = null; }   // 고장 난 소리 요소는 새로 만들어요
    if (!o) { if (AUDBAD.has(a.id) && performance.now() > (AUDTRY.get(a.id) || 0)) { AUDBAD.delete(a.id); AUDP.delete(a.id); } if (!AUDBAD.has(a.id)) audOf(a).then(() => { if (AUD.get(a.id)) syncAudio(seqOf()); else { AUDBAD.add(a.id); AUDP.delete(a.id); AUDTRY.set(a.id, performance.now() + 3000); } }).catch(() => { AUDBAD.add(a.id); AUDP.delete(a.id); AUDTRY.set(a.id, performance.now() + 3000); }); continue; }   // 소리 파일을 못 찾으면 그 소리만 잠깐 건너뛰고 3초 뒤 다시 찾아요
    const L = Math.min(spanOf(a, o, T), T - a.t0), q = V.t - a.t0, on = V.playing && V.rate === 1 && q >= 0 && q < L;   // 거꾸로·빨리 감을 때는 소리를 쉬어요
    o.el.volume = liveVol(s, a, Math.min(1, a.fin ? q / a.fin : 1, a.fout ? (L - q) / a.fout : 1));   // 꺼 둔 소리·전체 소리 크기까지 (vsound.js)
    const lp = loops(a, o), sc = a.sc, p = sc ? clamp(q / sc.dur, 0, 1) : 0, want = sc ? rampSrc(sc, p) : (a.from || 0) + (lp ? q % lenOf(a, o) : q);
    const rate = sc ? clamp(rampV(sc.ramp, p), 0.0625, 16) : 1; if (Math.abs(o.el.playbackRate - rate) > 0.01) o.el.playbackRate = rate;   // 빠르기가 바뀌는 영상 클립은 소리도 같이 빨라지고 느려져요
    if (on && (o.el.paused || restart)) { o.el.currentTime = want; o.el.play().catch(() => {}); }
    else if (on && !o.el.seeking && Math.abs(o.el.currentTime - want) > (lp ? Math.min(0.3, lenOf(a, o) / 3) : 0.3 * Math.max(1, rate))) o.el.currentTime = want;   // 되풀이할 때 처음으로 돌아가고, 많이 어긋나면 맞춰요
    else if (!on && !o.el.paused) o.el.pause();
  }
  for (const [id, o] of AUD) if (!live.has(id)) o.el.pause();
}
const DEC = new WeakMap();   // 같은 파일은 한 번만 풀어요
export const mixAudio = (s, secs, info) => audioBuffer(s, secs, info);   // 시험용: 내보낼 때 섞이는 소리
// info = { n(섞인 소리 수), bad(열 수 없던 소리 파일 이름) }를 채워요 (내보낸 뒤 알림에 써요)
async function audioBuffer(s, secs, info = {}) {
  const T = allTracks(s); info.n = 0; info.bad = []; if (!T.length) return null;
  const ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 }), n = Math.max(1, Math.round(secs * 48000)), out = ac.createBuffer(2, n, 48000); let any = false;
  for (const a of T) {
    if (soundOff(s, a)) continue;   // 꺼 둔 소리·장면 소리는 섞지 않아요 (vsound.js)
    const b = await idb.get('blobs', a.clip ? 'clip:' + a.clip : 'aud:' + a.id); if (!b) continue;
    let src = DEC.get(b); if (src === undefined) { try { src = await ac.decodeAudioData(await b.arrayBuffer()); } catch (_) { src = null; /* 소리가 없는 영상 */ } DEC.set(b, src); } if (!src) { if (!a.clip) info.bad.push(a.name || '소리'); continue; }
    const r = src.sampleRate, f0 = Math.round((a.from || 0) * r), len = Math.round((a.dur ?? (src.duration - (a.from || 0))) * r), o0 = Math.round(a.t0 * 48000), vol = a.vol ?? 1; any = true; info.n++;
    // 되풀이: 쓰는 부분을 처음부터 다시 이어 붙여 정한 길이(없으면 영상 끝)까지 채워요
    if (a.sc) {   // 빠르기가 바뀌는 영상 클립: 장면 안 시각마다 원본의 어느 자리인지(rampSrc) 따라가며 읽어요 (빨라지면 높아지고 느려지면 낮아져요)
      const sc = a.sc, m = Math.min(n - o0, Math.floor(sc.dur * 48000));
      for (let c = 0; c < 2; c++) { const d = out.getChannelData(c), f = src.getChannelData(Math.min(c, src.numberOfChannels - 1)); for (let q = Math.max(0, -o0); q < m; q++) { const u = rampSrc(sc, q / 48000 / sc.dur) * r, j = Math.floor(u), w = u - j; if (j < 0 || j + 1 >= f.length) continue; d[o0 + q] += (f[j] * (1 - w) + f[j + 1] * w) * vol; } }
      continue;
    }
    for (let c = 0; c < 2; c++) { const d = out.getChannelData(c), f = src.getChannelData(Math.min(c, src.numberOfChannels - 1)), k = r / 48000, seg = Math.min(len, f.length - f0); if (seg < 1) continue; const lp = a.loop && seg / r > 0.1, m = Math.min(n - o0, lp ? Math.floor((a.span ?? (secs - a.t0)) * 48000) : Math.floor(seg / k)); const fi = (a.fin || 0) * 48000, fo = (a.fout || 0) * 48000; for (let q = Math.max(0, -o0); q < m; q++) { const g = Math.min(1, fi ? q / fi : 1, fo ? (m - q) / fo : 1), j = Math.floor(q * k); d[o0 + q] += f[f0 + (lp ? j % seg : j)] * vol * g; } }
  }
  masterMix(s, out);   // 전체 소리 크기 (vsound.js)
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
  const s = seqOf(); if (!cv || !wrap) return; if (!EXPORTING && s) { trimPics(); warmAhead(s); }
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
  if (!V.playing) { g.save(); try { drawSel(g, s, cv.width, cv.height); } catch (_) { /* 고른 테두리만 못 그려요 */ } g.restore(); }
  for (const o of CLIP.values()) if (o.el && !o.el.paused && (o.used !== drawN || !V.playing)) o.el.pause();
  overTick();   // 안 보이게 된 얹은 영상도 멈춰요
}
// ---- 고른 것: 자막·얹는 것·효과·소리 하나 ----
export const KINDS = { cap: '자막', over: '얹는 것', fx: '효과', aud: '소리' };
function itemOf(s, k, id) { const L = k === 'cap' ? s.caps : k === 'over' ? s.overs : k === 'fx' ? s.fx : k === 'aud' ? (s.audios || s.audio ? ownTracks(s) : null) : null; return (L || []).find(x => x.id === id) || null; }
const focusOf = s => (V.focus && s ? itemOf(s, V.focus.k, V.focus.id) : null);
// 시간 막대에서 차지하는 [시작, 끝]
function spanItem(s, k, o) { const T = total(s), a = o.t0 || 0; return [a, k === 'fx' ? (o.t1 == null ? T : o.t1) : k === 'aud' ? a + spanOf(o, AUD.get(o.id), T) : a + o.dur]; }
// 얹은 것이 다 나타난 때 (나타나는 움직임이 끝난 뒤). 넣은 직후 바로 보이게 재생 막대를 여기로 옮겨요
function shownAt(o) {
  const n = [...String(o.text || '')].filter(c => c.trim()).length, gap = o.gap ?? 0.07, d = (o.ain && o.ain.d) || 0, m = gap * (o.per === 'each' ? maxRank(o.order, n) : Math.max(0, n - 1));
  const inT = o.per === 'type' ? gap * n : o.per === 'blur' ? m + 0.45 : o.per === 'drop' ? m + 0.4 : o.per === 'each' ? m + d : d;
  return o.t0 + Math.max(0, Math.min(inT + 0.02, o.dur - (o.aout ? (o.aout.d || 0.6) : 0) - 0.02));
}
// a부터 b까지만 재생하고 멈춰요 (고른 글자·효과가 어떻게 나오는지 한 번 보기)
function playSpan(a, b) { const s = seqOf(); if (!s) return; play(false); V.t = clamp(a, 0, Math.max(0, total(s) - 1e-4)); play(true); V.stopAt = Math.min(b, total(s)); }
// 얹는 것의 자리·크기·각도 (t초에, 나타나기 움직임은 빼고). 미리보기에서 누른 곳과 고른 테두리에 써요
function overGeo(s, o, t, w, h) {
  const b = o.text != null ? textPic(o) : o.clip ? overClipSize(o) : state.bitmaps.get(o.mediaId); if (!b) return null;
  const K = keysOf(o), lt = clamp(t - o.t0, 0, o.dur), at = (k, d) => valAt(o[k] ?? d, K, lt, k), [dw, dh] = overSize(o, b, K, lt, w, h);
  const n = sceneNow(s);
  const box=cueBox({cx:w*at('x',50)/100,cy:h*at('y',50)/100,hw:dw/2,hh:dh/2,rot:at('rot',0)},
    o.mvCue?cueAt(o,lt,fpsOf(s)):null,w,h);
  return projectPlane(box,n && cameraAt(n.x.mvCam, n.lt / n.x.dur), planeOf(o), w, h);
}
const measure = document.createElement('canvas').getContext('2d');
export const capBox = c => cv ? capGeo(c, cv.width, cv.height) : null;   // 시험용: 미리보기에서 자막이 차지하는 자리
function capGeo(c, w, h) { const L = capLay(c, w, h); measure.font = L.font; const tw = Math.max(1, ...L.lines.map(l => measure.measureText(l).width)); return { cx: L.cx, cy: L.y0 + (L.lines.length - 1) * L.lh / 2, hw: tw / 2 + L.size * 0.2, hh: L.lines.length * L.lh / 2, rot: 0 }; }
// 지금 시각에 보이는 장면과 그 안에서의 시각
function sceneNow(s) { let a = 0; for (const x of s.scenes) { if (V.t + 1e-9 < a + x.dur) return { x, lt: V.t - a }; a += x.dur; } const x = s.scenes[s.scenes.length - 1]; return x ? { x, lt: x.dur } : null; }
// 미리보기에 테두리를 그릴 것: 고른 얹는 것·자막, 아니면 고른 장면(지금 보이는 것)의 그림
function selGeo(s, w, h) {
  const u = w / Math.max(1, cv ? cv.clientWidth : w), f = focusOf(s), k = V.focus && V.focus.k;
  if (f && k === 'over') { const G = overGeo(s, f, V.t, w, h); return G && { ...G, k, o: f, m: 4 * u, live: V.t >= f.t0 && V.t < f.t0 + f.dur }; }
  if (f && k === 'cap') return { ...capGeo(f, w, h), k, o: f, m: 4 * u, fixed: true, live: V.t >= f.t0 && V.t < f.t0 + f.dur };
  if (V.focus) return null;
  const n = sceneNow(s); if (!n || !V.sel.has(n.x.id)) return null;
  const b = scenePic(n.x, n.lt / n.x.dur); return b && { ...sceneGeo(n.x, b, w, h, n.lt / n.x.dur), k: 'scene', o: n.x, lt: n.lt, m: 0 };
}
// 돌리기 손잡이 자리(테두리 안쪽 기준 y): 보통은 위쪽 바깥. 화면 밖으로 나가면(꽉 찬 장면 그림 등) 아래쪽 바깥, 그것도 밖이면 위쪽 안에 둬요
function knobY(G, u, w, h) {
  const e = G.hh + G.m, c = Math.cos((G.rot || 0) * DEG), sn = Math.sin((G.rot || 0) * DEG), inside = ly => { const x = G.cx - ly * sn, y = G.cy + ly * c; return x > 6 * u && x < w - 6 * u && y > 6 * u && y < h - 6 * u; };
  return [-e - 28 * u, e + 28 * u].find(inside) ?? -e + 28 * u;
}
// 한 장면에 카메라 한 대. 가로·세로는 화면 크기 대비 %, Z는 중경 거리 100 기준.
function cameraPanel(PU, s, x) {
  const { fold, pickOne, tick, btn, num } = PU, points = x.mvCam, a = startOf(s, x.id);
  const go = t => seekTo(a + Math.min(x.dur - 1e-5, Math.max(0, t * x.dur)));
  const setPath = id => {
    if (id) x.mvCam = shot(id); else { delete x.mvCam; V.cameraEdit = null; }
    commit('MV 카메라 경로');
    if (id && id !== 'still') playSpan(a, a + x.dur);
  };
  const rows = [
    pickOne('장면 색감', x.mvLook || '', MV_LOOKS, v => { delete x.mvGrade; if (v) x.mvLook = v; else delete x.mvLook; commit('MV 장면 색감'); }),
    pickOne('카메라 경로', points ? 'loaded' : '', [['', '사용 안 함'], ...(points ? [['loaded', '편집 중 · 경로 교체']] : []),
      ...SHOTS.map(([k, label]) => [k, label])], v => { if (v !== 'loaded') setPath(v); }),
    h('p.panel-note', null, '색감은 바탕에만 적용돼요. 카메라를 쓰면 얹은 그림은 더 크게 움직여요. 얹은 글자는 기본으로 고정되고, 각각 ‘카메라 깊이’를 바꿀 수 있어요.'),
    h('div.btn-row', null, deckBtn(btn, 'cam', { scene: x })),
  ];
  if (points) {
    const change = () => commit('MV 카메라 점'), add = () => {
      const n = sceneNow(s);
      if (n?.x !== x) { toast('먼저 이 장면 안으로 재생 막대를 옮겨 주세요.'); return; }
      const count = points.length;
      editPoint(n, s);
      if (points.length === count) toast('이미 이 시각에 카메라 점이 있어요.'); else change();
    };
    rows.push(
      tick('미리 보기에서 카메라 조작', V.cameraEdit === x.id, yes => {
        V.cameraEdit = yes ? x.id : null;
        if (yes && sceneNow(s)?.x !== x) go(.5);
        draw();
      }),
      h('p.panel-note', null, '조작을 켜면 드래그로 화면 이동, 휠로 전진·후진, Shift+휠로 회전해요. 현재 시각에 점이 기록돼요. 경로를 다시 고르면 기존 점을 교체해요.'),
      h('div.btn-row', null, btn('카메라 점 추가', add), btn('한 번 보기', () => playSpan(a, a + x.dur))),
    );
    for (const q of points) {
      const outside = q.t < 0 || q.t > 1;
      const controls = CAM_FIELDS.map(([k, label, lo, hi, unit]) =>
        num(label, +q[k].toFixed(2), .5, lo, v => { q[k] = clamp(v, lo, hi); go(q.t); change(); }, unit, '카메라 ' + label));
      rows.push(h('div.key' + (outside ? '.out' : ''), null,
        h('div.btn-row', null, btn((q.t * x.dur).toFixed(2) + '초로', () => go(q.t), '이 시각 보기', outside),
          btn('점 삭제', () => { x.mvCam = points.filter(z => z !== q); change(); }, '이 카메라 점 지우기', points.length <= 1)),
        outside ? h('p.panel-note', null, '나눈 경로를 이어 주는 장면 밖 점이에요.') :
          num('때', +(q.t * x.dur).toFixed(3), .01, 0, v => {
            const t = clamp(v / x.dur, 0, 1);
            if (points.some(z => z !== q && Math.abs(z.t - t) < 1e-6)) { toast('겹치는 점이 있어요.'); emit(); return; }
            q.t = t; points.sort((a, b) => a.t - b.t); go(t); change();
          }, '초', '카메라 점 시각'),
        h('div.field-row', null, ...controls.slice(0, 2)), h('div.field-row', null, ...controls.slice(2)),
        pickOne('점까지', q.e || '', EASES, v => { q.e = v; change(); })));
    }
  }
  return fold('mvCam', 'MV 공간 카메라 · 2.5D', rows, !!points);
}

function activeCamera(s) {
  const n = V.cameraEdit && !V.focus && V.sel.size === 1 && V.sel.has(V.cameraEdit) && sceneNow(s);
  return n && n.x.id === V.cameraEdit && n.x.mvCam ? n : null;
}
function editPoint(n, s) {
  return cameraPoint(n.x.mvCam, n.lt / n.x.dur, Math.min(.025, .5 / (fpsOf(s) * n.x.dur)));
}

// 각 항목에 수치가 남아요. 적용 범위를 고르는 창은 프로젝트를 바꾸지 않아요.
function mvPresetDialog(s, scene, layer) {
  const P = state.project, touchScene = scene || sceneNow(s)?.x, lyric = layer?.text != null ? layer : null;
  if (V.playing) play(false);
  const catalog = () => [...STUDIO.map(p=>({id:p.id,name:p.name,note:p.note,value:recipeValue(p)})), ...(settings.get('mvStudioPresets') || [])];
  let options = catalog(), current = options[Math.max(0, options.findIndex(p=>p.id===V.mvPreset))];
  const box = h('div.mv-preset-dialog'), choose = h('select.text', {'aria-label':'MV 프리셋', onchange:()=>{current=options.find(p=>p.id===choose.value);V.mvPreset=choose.value;refresh();}});
  const partBox = h('div.mv-part-grid'), note = h('p.dlg-text'), target = h('select.text', {'aria-label':'글자 적용 대상', onchange:()=>refresh(true)},
    h('option',{value:'skip'},'글자 적용 안 함'),
    lyric ? h('option',{value:'selected'},'선택한 글자 수정') : null,
    h('option',{value:'new'},'새 글자 얹기'));
  // Scene entry defaults to scene-only; text entry defaults to the chosen text only.
  target.value = lyric ? 'selected' : 'skip';
  const check = new Set(lyric ? Object.keys(TEXT_PARTS) : Object.keys(SCENE_PARTS));
  if (!lyric && !touchScene) return;
  const sceneLabel = touchScene ? (s.scenes.indexOf(touchScene)+1)+'번 장면' : '장면 없음';
  const rebuild = () => { choose.replaceChildren(...options.map(p=>h('option',{value:p.id,selected:current.id===p.id},p.name))); refresh(); };
  const available = part => part in SCENE_PARTS ? !!(touchScene && current.value.scene) : !!(target.value!=='skip' && current.value.text);
  function refresh(activateText=false) {
    if (activateText) Object.keys(TEXT_PARTS).forEach(p=>target.value==='skip'?check.delete(p):check.add(p));
    note.textContent=current.note || '저장한 내 프리셋. 글꼴 이름만 재사용하고 파일은 포함하지 않아요.';
    partBox.replaceChildren(...PARTS.map(([p,label])=>h('label.check', null, h('input',{type:'checkbox',checked:check.has(p)&&available(p),disabled:!available(p),'aria-label':'프리셋 '+label,onchange:e=>e.target.checked?check.add(p):check.delete(p)}),label)));
  }
  const safe = () => state.project===P && seqOf()===s && (!touchScene || s.scenes.includes(touchScene)) && (!lyric || (s.overs||[]).includes(lyric));
  const addMine = async () => {
    if(!safe()) return toast('작업이 바뀌었어요. 프리셋 창을 다시 열어 주세요.');
    const name=(await askText('MV 프리셋 이름','내 MV','저장'))?.slice(0,60); if(!name || !safe())return;
    const value=captureParts(touchScene,lyric);
    const old=(settings.get('mvStudioPresets')||[]), dup=old.find(p=>p.name===name);
    if (dup && !await confirmBox('프리셋 교체', name+'의 저장된 설정을 교체할까요?','교체'))return;
    if(!safe())return;
    current={id:dup?.id || uid('mvp'),name,value};
    if(old.length>=50&&!dup){ toast('내 프리셋 50개를 채웠어요. 먼저 일부를 지워 주세요.');current=options[0];return; }
    settings.set('mvStudioPresets', [...old.filter(p=>p.id!==current.id),current]);
    options=catalog();V.mvPreset=current.id;rebuild();toast('이 컴퓨터에 MV 프리셋을 저장했어요.');
  };
  const del = async () => {
    const p=current; if(STUDIO.some(x=>x.id===p.id)){toast('기본 프리셋은 지울 수 없어요.');return;}
    if(!await confirmBox('내 프리셋 지우기',p.name+' 프리셋을 지울까요?','지우기',true))return;
    settings.set('mvStudioPresets',(settings.get('mvStudioPresets')||[]).filter(x=>x.id!==p.id));
    options=catalog();current=options[0];V.mvPreset=current.id;rebuild();
  };
  box.append(h('label.field',null,h('span.field-name',null,'프리셋'),choose), note, h('label.field',null,h('span.field-name',null,'글자 대상'),target),
    h('p.panel-note',null,'장면 적용 위치: '+sceneLabel+'. 체크한 항목만 바꿔요. 원래 그림·문구·있던 글자의 위치와 크기는 그대로 둬요.'),
    partBox, h('div.btn-row',null,
      h('button.btn.small',{onclick:()=>{PARTS.forEach(([p])=>available(p)&&check.add(p));refresh();}},'가능한 항목 모두'),
      h('button.btn.small',{onclick:()=>{check.clear();refresh();}},'선택 해제'),
      h('button.btn.small',{onclick:addMine},'현재 값을 내 프리셋으로…'),
      h('button.btn.small',{onclick:del},'내 프리셋 지우기…')));
  rebuild();
  dialog({title:'MV 프리셋 · 부분 적용',body:box,wide:true,buttons:[{label:'취소'},{label:'선택 항목 적용',primary:true,run:()=>{
    if(!safe()){toast('대상이 바뀌었어요. 프리셋 창을 다시 열어 주세요.');return;}
    const selected=new Set([...check].filter(available));if(!selected.size){toast('어떤 항목을 입힐지 골라 주세요.');return false;}
    const existing=target.value==='selected'?lyric:null;
    if(existing)upText(existing,s);
    if(target.value==='new' && [...selected].some(p=>p in TEXT_PARTS)) {
      seekTo(startOf(s,touchScene.id)); const dur=touchScene.dur;
      addTextOver({dur,ain:undefined},'MV 프리셋 · 글자 추가',o=>applyParts(current.value,touchScene,o,selected));
    } else if(applyParts(current.value,touchScene,existing,selected)) {
      if(!existing && touchScene)seekTo(startOf(s,touchScene.id));
      commit('MV 프리셋 · 선택 항목 적용');
    }
  }}]});
}

function mvSceneRows(PU,s,x) {
  const {num,pickOne,paint,fold,btn}=PU, g=x.mvGrade || {}, f=x.mvFrame || {};
  const set=(key,base,k,v,msg)=>{x[key]={...base,[k]:v};if(key==='mvGrade')delete x.mvLook;commit(msg);};
  return fold('mvStudio','MV 프리셋 · 장면 편집',[
    h('div.btn-row',null,btn('MV 프리셋 불러오기…',()=>mvPresetDialog(s,x,null)),deckBtn(btn,'studio',{scene:x})),
    pickOne('MV 색감',g.look || '',GRADE_KINDS,v=>set('mvGrade',g,'look',v,'MV 색감')),
    ...(g.look?[
      num('색감 강도',Math.round((g.amount??1)*100),1,0,v=>set('mvGrade',g,'amount',clamp(v,0,100)/100,'MV 색감 강도'),'%'),
      paint('색감 기본색',g.tone||'#222030',v=>set('mvGrade',g,'tone',v,'MV 색감 기본색')),
      g.look==='split' ? h('div.field-row',null,paint('분할 오른쪽 색',g.other||'#1eae8e',v=>set('mvGrade',g,'other',v,'MV 색감')),
        num('분할 위치',Math.round((g.split??.5)*100),1,0,v=>set('mvGrade',g,'split',clamp(v,0,100)/100,'MV 분할 위치'),'%')):null,
      g.look==='iris' ? num('광원 반경',g.radius||10,1,1,v=>set('mvGrade',g,'radius',clamp(v,1,20),'MV 광원 반경'),'%'):null,
    ]:[]),
    pickOne('MV 화면 장식',f.kind||'',FRAME_KINDS,v=>set('mvFrame',f,'kind',v,'MV 화면 장식')),
    ...(f.kind?[
      h('div.field-row',null,paint('장식 색',f.color||'#ffffff',v=>set('mvFrame',f,'color',v,'MV 장식 색')),
        num('장식 진하기',Math.round((f.amount??1)*100),1,0,v=>set('mvFrame',f,'amount',clamp(v,0,100)/100,'MV 장식 진하기'),'%')),
      num(f.kind==='dots'?'오른쪽 여백':'장식 여백',f.margin??5,1,1,v=>set('mvFrame',f,'margin',clamp(v,1,20),'MV 장식 여백'),'%'),
    ]:[]),
  ],!!g.look||!!f.kind);
}

const CUE_KEYS=['mvDelay','mvRate','mvPaper','mvAmount','mvEnd','mvRest','mvOrder','mvStep','mvAccent','mvAlive'];
const DROP_CHOICES=[['','끔 · 매끄럽게'],['2','1초 12장 (2프레임씩)'],['3','1초 8장 (3프레임씩)'],['4','1초 6장 (4프레임씩)']];
const cueChoices=o=>CUES.filter(r=>r[3]==='both'||r[3]===(o.text!=null?'text':'image'));
function pickCue(o,v) {
  if(v) o.mvCue=v; else delete o.mvCue;
  for(const k of CUE_KEYS)delete o[k];
  commit('프레임 연출 선택'); if(v)noteUse('cue:'+v);   // MV 꾸미기 모음의 '최근'에
}
// 다섯 곳(빠른 꾸미기·내 꾸밈·프레임 연출·MV 프리셋·공간 카메라)에서 같은 모음 창을 그 칸으로 열어요
const deckBtn=(btn,tab,more)=>btn('MV 꾸미기 모음…',()=>openDeck({tab,...more}),'빠른 꾸미기·내 꾸밈·프레임 연출·MV 프리셋·카메라·효과를 한 창에서 찾아 골라요 (즐겨찾기·최근)');
const songBpm=s=>s.mvBpm||Math.round((tracksOf(s)||[]).find(a=>a.beats&&a.beats.bpm)?.beats.bpm||0)||120;
function beatRows(PU,s,o) {
  const {fold,pickOne,num,paint,btn}=PU;
  const choices=cueChoices(o);
  const row=choices.find(r=>r[0]===o.mvCue), id=row?.[0], has=c=>row[5].includes(c), endless=row&&has('L');
  const set=(key,val)=>{if(val===''||val==null)delete o[key];else o[key]=val;commit('프레임 연출 조정');};
  const select=v=>pickCue(o,v);
  const len=row?cueLength(o):0, again=o.mvEnd==='loop'||o.mvEnd==='bounce';
  const seconds=row?((o.mvDelay||0)+len*100/(o.mvRate||100))/24:0;
  const end=!endless&&seconds>o.dur+.001, bpm=songBpm(s);
  const fit=n=>set('mvRate',rateForBeats(o,bpm,n));
  return fold('beat','프레임 연출 · 객체와 글자',[
    pickOne('프레임 연출',id||'',[['','끔 · 기존 움직임'],...choices.map(r=>r.slice(0,2))],select),
    h('div.btn-row',null,btn('연출 둘러보기…',()=>openDeck({tab:'cue',layer:o}),'MV 꾸미기 모음에서 움직이는 미리 보기를 보면서 골라요')),
    pickOne('프레임 드랍',o.mvDrop?String(o.mvDrop):'',DROP_CHOICES,v=>set('mvDrop',v?+v:'')),
    o.mvDrop?h('p.panel-note',null,'움직임(연출·움직임 점)을 '+o.mvDrop+'프레임마다 한 번씩만 바꿔 손으로 그린 애니메이션처럼 끊어 보여요.'):null,
    ...(row ? [
      h('p.panel-note',null,row[4]),
      h('div.field-row',null,
        num('재생 속도',o.mvRate??100,5,10,v=>set('mvRate',clamp(Math.round(v),10,400)),'%'),
        num('시작 지연',o.mvDelay??0,1,0,v=>set('mvDelay',clamp(Math.round(v),0,2400)),'f')),
      has('a')||!(endless||has('S'))?h('div.field-row',null,
        has('a')?num('이동 거리',o.mvAmount??100,5,0,v=>set('mvAmount',clamp(Math.round(v),0,300)),'%'):null,
        endless||has('S')?null:num('잔움직임',o.mvAlive??100,10,0,v=>set('mvAlive',clamp(Math.round(v),0,400)),'%')):null,
      has('s')||has('o')?h('div.field-row',null,
        has('o')?pickOne('글자 순서',o.mvOrder||'',ORDERS,v=>set('mvOrder',v)):null,
        has('s')?num('글자 간격',o.mvStep??100,10,0,v=>set('mvStep',clamp(Math.round(v),0,500)),'%'):null):null,
      has('p')||has('c')?h('div.field-row',null,
        has('p')?paint('바탕 색',id==='polaroid'?(o.mvPaper||'#fffaf3'):paperColor(o,id),v=>set('mvPaper',v)):null,
        has('c')?paint('강조 색',accentColor(o),v=>set('mvAccent',v)):null):null,
      endless?null:pickOne('끝 처리',o.mvEnd||'',ENDS,v=>set('mvEnd',v)),
      !endless&&again?num('반복 사이 쉼',o.mvRest??12,1,0,v=>set('mvRest',clamp(Math.round(v),0,2400)),'f'):null,
      h('div.field-row',null,
        num('곡 빠르기',bpm,1,30,v=>{s.mvBpm=clamp(Math.round(v),30,300);commit('곡 빠르기');},'BPM'),
        h('div.btn-row',null,[1,2,4].map(n=>btn(n+'박',()=>fit(n),(endless||again?'한 번 도는 길이':'연출 길이')+'를 '+n+'박에 맞춰요')))),
      endless?null:h('div.btn-row',null,btn('클립 길이에 맞추기',()=>set('mvRate',clamp(Math.round(len/Math.max(1,(o.dur*24-(o.mvDelay||0)))*100),10,400)),'연출이 클립이 끝날 때 딱 끝나도록 속도를 바꿔요')),
      h('p.panel-note',null,endless?'24fps 기준 '+row[2]+'프레임마다 되풀이돼요 · 현재 영상 '+fpsOf(s)+'fps.':
        '24fps 기준 '+(+len.toFixed(1))+'프레임 · 지연 포함 '+seconds.toFixed(2)+'초 · 현재 영상 '+fpsOf(s)+'fps. '+(end?'클립이 더 짧아 뒷부분이 잘려요.':'시작 지연 1f는 1/24초예요.')),
      h('div.btn-row',null,btn('이 구간 재생',()=>playSpan(o.t0,o.t0+o.dur)),btn('연출 끄기',()=>select(''))),
      h('p.panel-note',null,'연출을 켜면 기존 등장·반복·퇴장 효과는 잠시 쉬어요. 위치·크기 키와 카메라는 그대로예요.'+(endless||has('S')?'':' 연출이 끝나면 마지막 움직임 그대로(퍼지던 글자는 더 퍼지고, 내려앉던 글자는 아래로) 아주 천천히 이어 가요. 완전히 세우려면 잔움직임을 0으로 두세요.'))
    ]:[h('p.panel-note',null,'처음과 끝을 다르게 움직여요. 24fps 기준 동작을 영상 설정에 따라 30·60fps로 사이를 메워 움직여요.')])
  ],!!row);
}

function mvTextRows(PU,s,o) {
  const {num,pickOne,fold,btn}=PU;
  const set=(k,v)=>{o[k]=v;commit('MV 글자 편집');};
  const fontPick=FONT_PRESETS.find(row=>row[2]===o.font)?.[0]||'';
  return fold('mvType','MV 프리셋 · 글자 편집',[
    h('div.btn-row',null,btn('MV 프리셋 불러오기…',()=>mvPresetDialog(s,null,o)),deckBtn(btn,'studio',{layer:o})),
    pickOne('폰트 프리셋',fontPick,[['','바꾸지 않음'],...FONT_PRESETS.map(r=>r.slice(0,2))],v=>{
      const row=FONT_PRESETS.find(r=>r[0]===v); if(row){o.font=row[2];set('mvWeight',row[3]);}
    }),
    h('p.panel-note',null,'설치된 글꼴을 순서대로 사용해요. 다른 컴퓨터에서도 같은 글꼴이 필요하면 글꼴 파일을 직접 넣어 주세요.'),
    pickOne('글자 굵기',o.mvWeight||'', [['','기존 굵기'],...[300,400,500,600,700,800,900].map(a=>[a,String(a)])],v=>{if(!v){delete o.mvWeight;commit('MV 글자 편집');}else set('mvWeight',+v);}),
    pickOne('글 쓰는 방향',o.mvFlow||'horizontal',[['horizontal','가로'],['vertical','세로 · 오른쪽 열부터']],v=>set('mvFlow',v)),
    h('div.field-row',null,num('자간',Math.round((o.mvSpacing??0)*100),1,-18,v=>set('mvSpacing',clamp(v,-18,80)/100),'%'),
      num('줄·열 간격',Math.round((o.mvLeading??1.25)*100),1,85,v=>set('mvLeading',clamp(v,85,200)/100),'%')),
    pickOne('글자 채움 무늬',o.mvPattern||'',[['','단색'],['hatch','대각선']],v=>set('mvPattern',v)),
    num('글자 채움 진하기',Math.round((o.mvFill??1)*100),1,0,v=>set('mvFill',clamp(v,0,100)/100),'%'),
    num('글자 모션 프레임 간격',o.mvCadence??1,1,1,v=>set('mvCadence',clamp(Math.round(v),1,12)),'프레임'),
    PU.tick('짧은 채움 강조',o.mvInkBeat,v=>set('mvInkBeat',v),'외곽선·빗금에서 밝은 채움으로 바뀌었다 돌아오는 한 번의 강조예요.'),
    o.mvInkBeat?h('div.field-row',null,
      num('채움 강조 시작',o.mvBeatAt??6,1,0,v=>set('mvBeatAt',clamp(Math.round(v),0,3600)),'장'),
      num('채움 강조 길이',o.mvBeatFrames??8,1,1,v=>set('mvBeatFrames',clamp(Math.round(v),1,3600)),'장')):null,
    h('p.panel-note',null,'프레임은 글자 클립 시작과 작업의 FPS가 기준이에요. 모션 간격은 글자 애니메이션에만 쓰여요.'),
  ],!!o.mvFlow||!!o.mvWeight);
}

function drawSel(g, s, w, h) {
  if (activeCamera(s)) {
    const k = w / Math.max(1, cv.clientWidth);
    g.fillStyle = '#151122d9'; g.fillRect(0, 0, k * 139, k * 24);
    g.fillStyle = '#fff'; g.font = 'bold ' + (12 * k) + 'px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText('MV · 카메라 조작 중', k * 9, k * 12); return;
  }
  const G = selGeo(s, w, h); if (!G) return;
  const u = w / Math.max(1, cv.clientWidth), m = G.m, col = G.live === false ? 'rgba(47,123,255,.5)' : '#2f7bff';
  const ky = G.fixed ? 0 : knobY(G, u, w, h);
  g.translate(G.cx, G.cy); if (G.rot) g.rotate(G.rot * DEG);
  g.lineWidth = 1.5 * u; g.setLineDash([6 * u, 4 * u]); g.strokeStyle = col; g.strokeRect(-G.hw - m, -G.hh - m, (G.hw + m) * 2, (G.hh + m) * 2); g.setLineDash([]);
  if (!G.fixed) {
    g.fillStyle = '#fff'; for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.beginPath(); g.rect(sx * (G.hw + m) - 4 * u, sy * (G.hh + m) - 4 * u, 8 * u, 8 * u); g.fill(); g.stroke(); }
    const ey = Math.sign(ky) * (G.hh + m); g.beginPath(); g.moveTo(0, ey); g.lineTo(0, ky - Math.sign(ky - ey) * 6 * u); g.lineWidth = 1.2 * u; g.stroke(); g.beginPath(); g.arc(0, ky, 6 * u, 0, Math.PI * 2); g.fill(); g.lineWidth = 1.5 * u; g.stroke();
  }
  if (G.live === false) { g.fillStyle = col; g.font = `${12 * u}px sans-serif`; g.textAlign = 'center'; g.fillText(`${G.o.t0.toFixed(1)}초부터 보여요`, 0, G.hh + m + 18 * u); }
}
// 테두리의 어디를 눌렀는지: 'rot'(위 동그라미) · 'scale'(모서리) · 'move'(안) · null
function handleAt(G, px, py, u) {
  const dx = px - G.cx, dy = py - G.cy, a = -(G.rot || 0) * DEG, lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a), hw = G.hw + G.m, hh = G.hh + G.m;
  if (!G.fixed && cv && Math.hypot(lx, ly - knobY(G, u, cv.width, cv.height)) < 10 * u) return 'rot';
  if (!G.fixed && Math.abs(Math.abs(lx) - hw) < 8 * u && Math.abs(Math.abs(ly) - hh) < 8 * u) return 'scale';
  return Math.abs(lx) <= hw + 2 * u && Math.abs(ly) <= hh + 2 * u ? 'move' : null;
}
// 끌어서 바꾼 값을 넣어요: 움직임 점이 있으면 지금 시각의 점에(가까운 점이 없으면 새로), 없으면 처음 값에
// names = { 점에 쓰는 이름: 처음 값 이름 }, defs = 점에 담을 값들의 기본값
function putPose(o, lt, vals, names, defs) {
  if (!(o.keys && o.keys.length)) { for (const k in vals) o[names[k] || k] = vals[k]; return; }
  const t = +clamp(lt, 0, o.dur).toFixed(2); let q = o.keys.find(z => Math.abs(z.t - t) < 0.02);
  if (!q) { const K = keysOf(o); q = { t }; for (const k in defs) q[k] = +valAt(o[names[k] || k] ?? defs[k], K, t, k).toFixed(3); o.keys.push(q); }
  Object.assign(q, vals);
}
const SCENE_NAMES = { zoom: 'zoom', x: 'px', y: 'py', rot: 'rot' }, SCENE_DEFS = { zoom: 100, x: 0, y: 0, rot: 0 };
const overDefs = o => ({ x: 50, y: 50, [o.text != null ? 'fs' : 'size']: o.text != null ? 8 : 30, opacity: 1, rot: 0 });
// 장면 그림의 지금 모습 (움직임 점이 있으면 lt초의 값, 없으면 정해 둔 자리)
function poseOf(x, lt) { const B = sceneBase(x), K = keysOf(x); return K.length ? { zoom: valAt(B.zoom, K, lt, 'zoom'), x: valAt(B.x, K, lt, 'x'), y: valAt(B.y, K, lt, 'y'), rot: valAt(B.rot, K, lt, 'rot') } : B; }
// 돌리기: Shift를 누르면 15°씩, 아니면 0·90·180° 가까이에서 붙어요
// 시간 막대 자석 (8.x처럼 S로 켜고 끄기). 끄면 장면·글자·소리 끝이 재생 막대와 다른 끝에 달라붙지 않아요. Alt를 누르고 끌어도 잠깐 꺼져요
const snapOn = () => settings.get('vidSnap') !== false;
const cmdItemOf = id => { const c = cmd(id); return c ? cmdItem(c) : null; };
const snapAng = (a, e) => { a = ((a + 180) % 360 + 360) % 360 - 180; if (e.shiftKey) return Math.round(a / 15) * 15; const r9 = Math.round(a / 90) * 90; return Math.abs(a - r9) < 4 ? r9 : Math.round(a * 10) / 10; };

// ---- 둘째 줄(자막·얹는 것·효과·소리 막대) ----
const firstLine = v => String(v || '').split('\n')[0].trim();
export function nameOf(k, o) {
  if (k === 'cap') return firstLine(o.text) || '(빈 자막)';
  if (k === 'over' && o.clip) return o.name || '영상';   // 얹은 영상
  if (k === 'over') return o.text != null ? firstLine(o.text) || '(빈 글자)' : ((state.project.media.find(m => m.id === o.mediaId) || {}).name || '그림');
  if (k === 'fx') return (fxLib().FXK[o.kind] || [0, o.kind])[1];
  return o.name || '소리';
}
const kindName = (k, o) => (k === 'over' ? (o.text != null ? '글자' : o.clip ? '얹는 영상' : '얹는 그림') : KINDS[k]);
const listOf = (s, k) => (k === 'cap' ? s.caps || (s.caps = []) : k === 'over' ? s.overs || (s.overs = []) : k === 'fx' ? s.fx || (s.fx = []) : ownTracks(s));
// 같은 종류끼리 시간이 겹치면 줄을 나눠요 (서로 가리지 않게). 돌려주는 것: [막대 { k, o, a, b, row }, 줄 수]
export const ROW = 24;   // 레이어 한 줄 높이(px)
// 레이어 줄 나누기 (애프터 이펙트·프리미어처럼): 위 레이어 칸은 자막(겹치면 줄을 더) → 얹은 글자·그림·영상(하나에 한 줄, 위 줄이 화면 앞) → 효과,
// 아래 소리 칸은 소리 하나에 한 줄. 돌려주는 것 = [막대들 { k, o, a, b, row(그 칸 안의 줄), lane('top'|'aud'), y }, 모든 줄 수, { top: 줄 머리들, aud: 줄 머리들 }]
export function laneRows(s) {
  const out = [], heads = { top: [], aud: [] };
  const pack = (k, L, label) => { const ends = [], rows = [];
    for (const it of L.map(o => { const [a, b] = spanItem(s, k, o); return { k, o, a, b }; }).sort((p, q) => p.a - q.a)) { let r = ends.findIndex(e => e <= it.a + 1e-6); if (r < 0) { r = ends.length; ends.push(0); } ends[r] = it.b; it.lr = r; rows.push(it); }
    const base = heads.top.length; ends.forEach((_, r) => heads.top.push({ k, first: r === 0, label: r ? `${label} ${r + 1}` : label }));
    for (const it of rows) { it.row = base + it.lr; it.lane = 'top'; it.y = it.row * ROW; out.push(it); } };
  pack('cap', s.caps || [], '자막');
  const ov = s.overs || [], b0 = heads.top.length; for (let j = ov.length - 1; j >= 0; j--) heads.top.push({ k: 'over', o: ov[j] });   // 배열 뒤쪽 = 화면 앞 = 위 줄
  ov.forEach((o, j) => { const [a, b] = spanItem(s, 'over', o), row = b0 + ov.length - 1 - j; out.push({ k: 'over', o, a, b, row, lane: 'top', y: row * ROW }); });   // 막대는 넣은 차례대로 (줄 자리만 거꾸로)
  pack('fx', s.fx || [], '효과');
  for (const o of tracksOf(s)) { const [a, b] = spanItem(s, 'aud', o), row = heads.aud.length; heads.aud.push({ k: 'aud', o }); out.push({ k: 'aud', o, a, b, row, lane: 'aud', y: row * ROW }); }
  return [out, heads.top.length + heads.aud.length, heads];
}
// 자막·얹는 것·효과·소리 하나를 골라요. 재생 막대가 그 바깥이면 그것이 보이는 때로 옮겨요 (얹는 것은 다 나타난 때)
export function focusItem(k, id, seek = true) {
  const s = seqOf(); if (!s) return; if (k === 'aud') ownTracks(s);   // 예전 한 줄 소리도 고칠 수 있게 목록으로 바꿔 둬요
  const o = itemOf(s, k, id); if (!o) return;
  if (k === 'over') upText(o, s);
  V.focus = { k, id };
  if (seek) { const [a, b] = spanItem(s, k, o); if (V.t < a - 1e-6 || V.t >= b) { if (V.playing) play(false); V.t = clamp(k === 'over' ? shownAt(o) : a, 0, Math.max(0, total(s) - 1e-4)); paintTime('near'); } }
  emit();
}
const curItem = () => { const s = seqOf(), f = V.focus, o = s && f ? itemOf(s, f.k, f.id) : null; return o ? { s, k: f.k, o } : null; };
function delItem() { nudgeNow(); const c = curItem(); if (!c) return; const L = listOf(c.s, c.k); L.splice(L.indexOf(c.o), 1); V.focus = null; commit(`${kindName(c.k, c.o)} 지우기`); }
// 복제: 얹는 것은 조금 비켜서 바로 위에, 소리는 파일도 따로 한 벌
async function dupItem() {
  const c = curItem(); if (!c) return; const { s, k, o } = c, y = { ...JSON.parse(JSON.stringify(o)), id: uid({ cap: 'k', over: 'o', fx: 'f', aud: 'a' }[k]) };
  if (k === 'aud') { const b = await idb.get('blobs', 'aud:' + o.id); if (!b) { toast('소리 파일을 찾지 못했어요.', 'err'); return; } await idb.put('blobs', 'aud:' + y.id, b); }
  if (k === 'over') { y.x = Math.min(95, (o.x ?? 50) + 3); y.y = Math.min(95, (o.y ?? 50) + 3); }
  const L = listOf(s, k); L.splice(L.indexOf(o) + 1, 0, y); V.focus = { k, id: y.id }; commit(`${kindName(k, o)} 복제`);
}
// 얹는 것 순서: 뒤에 있을수록 화면에서 위에 그려요
// 고른 얹는 것을 한 칸 앞(d = 1, 위 레이어 쪽)이나 뒤로
function zStep(d) { const c = curItem(); if (!c || c.k !== 'over') return; const L = c.s.overs, i = L.indexOf(c.o), j = clamp(i + d, 0, L.length - 1); if (i === j) return; L.splice(i, 1); L.splice(j, 0, c.o); commit(d > 0 ? '레이어 한 칸 앞으로' : '레이어 한 칸 뒤로'); }
function zItem(up) { const c = curItem(); if (!c || c.k !== 'over') return; const L = c.s.overs; L.splice(L.indexOf(c.o), 1); if (up) L.push(c.o); else L.unshift(c.o); commit(up ? '맨 위로' : '맨 아래로'); }
// 화살표로 고른 얹는 것(글자·그림)을 0.5%씩, Shift와 함께면 5%씩 옮겨요. 움직임 점이 있으면 지금 시각의 점을 옮겨요. 누르기를 멈추면 한 번만 기록해요
// 기록하기 전에 누른 되돌리기는 옮긴 것을 기록한 뒤에 해요 (pendRec: 앞의 일까지 되돌려지지 않게). 그사이 다른 일이 같이 기록했으면 따로 남기지 않아요
// 재생 막대 자리에서 안 보이는 것은 옮기지 않아요 (보이지 않는 글자가 몰래 움직이지 않게. 그때 화살표는 한 장씩·장면 경계로 가요)
let nudgeT = 0, nudgeEnd = null;
function nudgeOver(key, big) {
  const c = curItem(); if (!c || c.k !== 'over' || V.t < (c.o.t0 || 0) - 1e-6 || V.t >= (c.o.t0 || 0) + c.o.dur) return false; if (V.playing) play(false);
  const o = c.o, d = big ? 5 : 0.5, lt = clamp(V.t - o.t0, 0, o.dur), K = keysOf(o), at = (k, df) => valAt(o[k] ?? df, K, lt, k);
  const dx = key === 'ArrowLeft' ? -d : key === 'ArrowRight' ? d : 0, dy = key === 'ArrowUp' ? -d : key === 'ArrowDown' ? d : 0;
  putPose(o, lt, { x: +clamp(at('x', 50) + dx, -50, 150).toFixed(2), y: +clamp(at('y', 50) + dy, -50, 150).toFixed(2) }, {}, overDefs(o)); draw();
  clearTimeout(nudgeT); const P0 = state.project; if (!nudgeEnd) pendRec(new Promise(r => { nudgeEnd = r; }));
  nudgeDone = () => { clearTimeout(nudgeT); const end = nudgeEnd; nudgeEnd = null; nudgeDone = null;
    const last = history.items[history.at], was = last && (last.snap.sequences || []).flatMap(q => q.overs || []).find(z => z.id === o.id);
    if (state.project === P0 && (state.project.sequences || []).some(q => (q.overs || []).includes(o)) && JSON.stringify(was) !== JSON.stringify(o)) commit(`${kindName('over', o)} 옮기기`);   // 그사이 작업이 통째로 바뀌었거나 지웠거나 이미 기록됐으면 넘어가요
    if (end) end(); };
  nudgeT = setTimeout(nudgeDone, 450);
  return true;
}
let nudgeDone = null;   // 아직 기록하지 않은 화살표 옮기기를 지금 기록해요 (옮기자마자 지우면 되돌렸을 때 옮긴 자리로 돌아오게)
const nudgeNow = () => { if (nudgeDone) nudgeDone(); };
// 고른 것이 나오는 부분만 한 번 재생해요
function playItem() { const c = curItem(); if (!c) return; const [a, b] = spanItem(c.s, c.k, c.o); playSpan(a, b); }
// 꾸민 뒤 보여 주기: 처음부터 다 나타나고 조금 더까지 재생하고, 글자가 보이는 채로 멈춰요
function showOver(o) { const d = shownAt(o), out = o.aout ? (o.aout.d || 0.6) : 0; playSpan(o.t0, Math.max(d, Math.min(o.t0 + o.dur - out - 0.02, d + 1.2))); }
const menuItem = (label, id) => ({ label, keys: keyOf(id), run: () => run(id), disabled: !canRun(cmd(id)) });
// 레이어 이름 바꾸기: 글자·자막은 글자를 바로 고쳐 적고, 그림·영상·소리는 이름만 바꿔요
async function renameItem(k, o) {
  if (k === 'cap' || (k === 'over' && o.text != null)) { wantFocus = o.id; focusItem(k, o.id, false); emit(); return; }
  if (k === 'fx') return;
  const n = await askText('레이어 이름 바꾸기', nameOf(k, o), '바꾸기'); if (n && n.trim()) { o.name = n.trim(); commit('레이어 이름 바꾸기'); }
}
function itemMenu(k, o) {
  return [{ label: '이 부분 재생', run: playItem }, menuItem('복제', 'video.dupItem'), ...(k === 'over' ? [{ label: '맨 앞으로 (맨 위 레이어)', keys: 'Ctrl+Shift+]', run: () => zItem(true) }, { label: '한 칸 앞으로', keys: 'Ctrl+]', run: () => zStep(1) }, { label: '한 칸 뒤로', keys: 'Ctrl+[', run: () => zStep(-1) }, { label: '맨 뒤로 (맨 아래 레이어)', keys: 'Ctrl+Shift+[', run: () => zItem(false) }] : []),
    ...(k === 'over' || k === 'aud' ? [{ label: o.hide ? '보이기' : '숨기기', run: () => { if (o.hide) delete o.hide; else o.hide = true; commit(o.hide ? '레이어 숨기기' : '레이어 보이기'); }, disabled: k === 'aud' }, { label: o.lock ? '잠금 풀기' : '잠그기', run: () => { if (o.lock) delete o.lock; else o.lock = true; commit(o.lock ? '레이어 잠그기' : '레이어 잠금 풀기'); } }, { label: '이름 바꾸기…', run: () => renameItem(k, o) }].filter(x => !(k === 'aud' && x.disabled)) : []),
    ...(k === 'aud' ? [menuItem('전체 길이에 깔기', 'video.audFit')] : []), ...((k === 'over' && o.text != null) || k === 'cap' ? [{ label: '글자 고치기', run: () => { wantFocus = o.id; emit(); } }, { label: '이 글자를 AI 더빙…', run: () => dubThis(o) }] : []), ...(k === 'over' && o.text != null ? [menuItem('내 꾸밈으로 저장…', 'video.saveLook')] : []), '-', { label: '지우기', keys: 'Delete', run: delItem }];
}

// ---- 효과 넣기 (8.x '효과' 탭처럼): 그림 단추와 빠른 묶음 12가지 ----
const FX_ICON = { snow: '❄️', rain: '🌧️', sakura: '🌸', hearts: '💗', sparkle: '✨', stars: '⭐', confetti: '🎊', bubbles: '🫧', embers: '🔥', bokeh: '🟡', focus: '✳️', speed: '💨', shake: '〰️', zoom: '🔍', flash: '⚡', invert: '◐', glitch: '📺', vhs: '📼', grain: '🎞️', leak: '☀️', vignette: '⭕', bw: '◑', 'cam-rec': '🔴', 'cam-phone': '📱', 'cam-vf': '🎯', 'cam-vhs': '📼', 'cam-cctv': '📹', 'cam-film': '🎞️', 'cam-letterbox': '🎬' };
// 빠른 묶음: [이름, [[효과, 바꿀 값]…]] (8.x anim.js의 FX_PRESETS)
export const FX_PRE = [
  ['눈 오는 밤', [['snow', { n: 120 }], ['vignette', { amt: 0.55 }]]], ['축하 파티', [['confetti', { n: 130 }], ['sparkle', { n: 40 }], ['flash', { amt: 0.7 }]]],
  ['설렘', [['hearts', { n: 30 }], ['bokeh', { n: 20, color: '#ffc4dc' }], ['leak', { color: '#ff8fc0', amt: 0.7 }]]], ['충격', [['zoom', {}], ['shake', {}], ['flash', {}], ['focus', { n: 110 }]]],
  ['공포', [['glitch', { amt: 0.8 }], ['vhs', {}], ['vignette', { amt: 0.9 }]]], ['회상', [['grain', {}], ['bw', { amt: 0.85 }], ['vignette', { amt: 0.6 }]]],
  ['벚꽃 엔딩', [['sakura', { n: 70 }], ['leak', { color: '#ffb3c8', amt: 0.6 }]]], ['비 오는 날', [['rain', { n: 220 }], ['vignette', { amt: 0.5, color: '#0a1428' }]]],
  ['반짝반짝', [['stars', { n: 80 }], ['sparkle', { n: 30 }]]], ['속도감', [['speed', { n: 60 }], ['shake', { amt: 0.4, t1: null }]]],
  ['불꽃', [['embers', { n: 80 }], ['leak', { color: '#ff6a00', amt: 0.7 }]]], ['옛날 비디오', [['vhs', {}], ['grain', { amt: 0.7 }]]],
];
const FX_COL = new Set(['snow', 'rain', 'sakura', 'hearts', 'sparkle', 'stars', 'confetti', 'bubbles', 'embers', 'bokeh', 'focus', 'speed', 'flash', 'leak', 'vignette']);   // 색을 바꿀 수 있는 효과
const LB = [['0', '없음'], ['2.39', '시네마 2.39 : 1'], ['2', '2 : 1'], ['1.85', '1.85 : 1'], ['1.78', '16 : 9'], ['1.33', '4 : 3'], ['1', '1 : 1'], ['0.8', '4 : 5'], ['0.5625', '9 : 16']];
const today = () => { const d = new Date(); return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`; };
// 효과 하나 만들기 (카메라 화면 날짜는 오늘로). ex = 바꿀 값 (t1: null이면 끝까지)
function fxNew(kind, t0, ex = {}) { const f = fxLib().FX_DEF(kind, t0); if (kind.startsWith('cam-')) f.date = today(); const e = { ...ex }; if ('t1' in e) { f.t1 = e.t1; delete e.t1; } return Object.assign(f, e); }
const fxT0 = s => +(V.t >= total(s) - 0.05 ? 0 : V.t).toFixed(2);
function addFx(kind) { const s = seqOf(); if (!s || !s.scenes.length) return null; if (V.playing) play(false); const f = fxNew(kind, fxT0(s)); (s.fx || (s.fx = [])).push(f); V.focus = { k: 'fx', id: f.id }; commit('효과 넣기'); playSpan(f.t0, Math.min(f.t1 ?? total(s), f.t0 + 2.5)); return f; }
function addFxPre(i) { const s = seqOf(); if (!s || !s.scenes.length || !FX_PRE[i]) return null; if (V.playing) play(false); const t0 = fxT0(s), L = FX_PRE[i][1].map(([k, ex]) => fxNew(k, t0, ex)); (s.fx || (s.fx = [])).push(...L); V.focus = { k: 'fx', id: L[L.length - 1].id }; commit(`효과 묶음: ${FX_PRE[i][0]}`); playSpan(t0, Math.min(total(s), t0 + 2.5)); return L; }
function fxDialog() {
  const s = seqOf(); if (!s || !s.scenes.length) return; const L = fxLib();
  const b = (label, icon2, title, on, cls = '') => h('button.vid-fxb' + cls, { title, onclick: () => { d.close(); on(); } }, icon2 ? h('span', { 'aria-hidden': 'true' }, icon2) : null, label);
  const d = dialog({ title: '효과 넣기', wide: true, body: h('div.vid-fxd', null,
    h('p.dlg-text', null, `지금 시각(${fxT0(s).toFixed(1)}초)부터 넣고 한 번 재생해 보여 줘요. 넣은 뒤 오른쪽 칸에서 양·크기·색·시간을 바꿔요.`),
    h('h3.sec', null, '빠른 묶음 (여러 효과를 한 번에)'), h('div.vid-fxg', null, FX_PRE.map(([n, X], i) => b(n, null, X.map(([k]) => (L.FXK[k] || [0, k])[1]).join(' + '), () => addFxPre(i), '.pre'))),
    ...[['p', '떠다니는 것'], ['s', '화면 효과'], ['c', '카메라 화면 (녹화 점·시간이 움직여요)']].flatMap(([g2, label]) => [h('h3.sec', null, label), h('div.vid-fxg', null, L.FX_KINDS.filter(x => x[2] === g2).map(([k, n]) => b(n, FX_ICON[k] || '·', `${n}: 지금 시각부터 넣어요`, () => addFx(k))))])),
    buttons: [{ label: '닫기' }] });
}
// 고른 글자·자막을 더빙 창으로 (나오는 때를 같이 보내서 '글자 나오는 때에 맞춰' 넣을 수 있어요)
async function dubThis(o) { if (!String(o.text || '').trim()) { toast('대사가 적힌 글자를 골라 주세요.'); return; } (await import('../ui/geminitools.js')).dubOpen({ add: [{ text: o.text, t: +(o.t0 || 0).toFixed(2) }] }); }
// 글자 얹기: 지금 시각에 넣고, 넣자마자 보이게 재생 막대를 다 나타난 때로 옮겨요 (나타나는 움직임 때문에 넣은 순간에는 투명했어요)
// prep(o) = 기록하기 전에 할 꾸미기 (꾸민 글자 얹기: 기록한 뒤에 꾸미면 다시 하기·다음 되돌리기에서 꾸밈이 빠져요)
export function addTextOver(extra = {}, label = '글자 얹기', prep) {
  const s = seqOf(); if (!s || !s.scenes.length) return null; if (V.playing) play(false);
  const T = total(s), t0 = +(V.t >= T - 0.05 ? 0 : V.t).toFixed(2);
  const o = { id: uid('o'), text: '글자를 적어 주세요', color: '#ffffff', sc: '#000000', sw: 12, t0, dur: +Math.min(3, Math.max(0.5, T - t0)).toFixed(2), x: 50, y: 50, fs: 8, opacity: 1, ain: { n: 'bounceIn', d: 0.6 }, ...extra };
  if (prep) prep(o); (s.overs || (s.overs = [])).push(o); V.focus = { k: 'over', id: o.id }; if (cv) wantFocus = o.id;
  V.t = clamp(shownAt(o), 0, Math.max(0, T - 1e-4)); commit(label); return o;
}
// 빠른 꾸미기 (8.x에서 옮김): 모양과 움직임을 한 번에. [이름, 꾸밈] — 움직임은 [이름, 초]
export const TPRE = [
  ['MV · 흰 잔광', { color: '#ffffff', sw: 0, bold: false, glow: 12, glowColor: '#ffe6fb', per: 'blur', gap: .025, aout: ['fadeOut', .35] }],
  ['MV · 교차 가사', { color: '#ffffff', sc: '#42142e', sw: 3, per: 'each', gap: .035, ain: ['fadeInUp', .25], aout: ['fadeOutDown', .2] }],
  ['예능 자막', { color: '#ffe94d', sc: '#1a1a1a', sw: 12, ain: ['bounceIn', 0.6], aout: ['fadeOut', 0.3] }],
  ['쾅! 충격', { color: '#ff3b3b', sc: '#ffffff', sw: 14, ain: ['zoomIn', 0.35], tfx: 'shiver' }],
  ['타자기 자막', { color: '#ffffff', sw: 0, bold: false, box: true, boxColor: '#000000', boxA: 60, per: 'type', gap: 0.08, aout: ['fadeOut', 0.4] }],
  ['한 글자씩 통통', { color: '#ffffff', sc: '#ff5c8a', sw: 11, per: 'each', gap: 0.07, ain: ['bounceInDown', 0.7], aloop: ['bounce', 1.4] }],
  ['물결 글자', { color: '#bff4ff', sc: '#0b4b8c', sw: 10, per: 'each', gap: 0.05, ain: ['fadeInUp', 0.5], tfx: 'wave', aout: ['fadeOut', 0.4] }],
  ['네온 사인', { color: '#ffffff', sc: '#ff3fa4', sw: 4, glow: 40, glowColor: '#ff3fa4', ain: ['fadeIn', 0.5], tfx: 'neon', aout: ['fadeOut', 0.4] }],
  ['무지개', { color: '#ff4d4d', sc: '#ffffff', sw: 10, per: 'each', gap: 0.04, ain: ['bounceIn', 0.6], tfx: 'rainbow' }],
  ['글리치', { color: '#ffffff', sc: '#111111', sw: 8, per: 'blur', gap: 0.02, tfx: 'glitch', aout: ['fadeOut', 0.2] }],
  ['심쿵', { color: '#ff5c8a', sc: '#ffffff', sw: 12, glow: 30, glowColor: '#ffb3c8', ain: ['zoomIn', 0.4], aloop: ['heartBeat', 1.3], aout: ['zoomOut', 0.4] }],
  ['오싹', { color: '#d90000', sc: '#000000', sw: 8, glow: 38, glowColor: '#000000', per: 'blur', gap: 0.1, tfx: 'shiver', aout: ['fadeOut', 0.8] }],
  ['둥실둥실', { color: '#ffffff', sc: '#5a6cff', sw: 10, per: 'each', gap: 0.05, ain: ['fadeInUp', 0.6], tfx: 'float', aout: ['fadeOutUp', 0.6] }],
  ['툭 떨어지기', { color: '#ffffff', sc: '#222222', sw: 11, per: 'drop', gap: 0.08, aout: ['fadeOutDown', 0.4] }],
  ['빛처럼 휙', { color: '#fff3b0', sc: '#5a3a00', sw: 6, glow: 25, glowColor: '#ffd24d', ain: ['lightSpeedInLeft', 0.6], aout: ['lightSpeedOutRight', 0.5] }],
  ['영화 엔딩', { color: '#ffffff', sw: 0, bold: false, glow: 14, glowColor: '#000000', ain: ['fadeIn', 1.2], aout: ['fadeOut', 1] }],
  ['짜잔!', { color: '#ffffff', sc: '#ff8a00', sw: 12, ain: ['jackInTheBox', 0.8], aloop: ['tada', 1.5], aout: ['bounceOut', 0.6] }],
  ['경첩 퇴장', { color: '#ffffff', sc: '#111111', sw: 10, ain: ['rollIn', 0.8], aout: ['hinge', 1.6] }],
];
export const LOOKS = ['color', 'sc', 'sw', 'bold', 'glow', 'glowColor', 'box', 'boxColor', 'boxA', 'per', 'gap', 'order', 'tfx', 'ain', 'aloop', 'aout'];
export function applyPre(o, P) { for (const k of LOOKS) delete o[k]; for (const [k, v] of Object.entries(P)) o[k] = Array.isArray(v) ? { n: v[0], d: v[1] } : v; }
// 내 꾸밈 (8.x '내 스타일'처럼): 글자의 색·테두리·후광·상자·움직임·글꼴을 이름 붙여 이 컴퓨터에 저장하고, 다른 글자·다른 작업에서 한 번에 입혀요 (글·크기·자리는 빼요)
export const myLooks = () => settings.get('videoLooks') || [];
// 이 작업에 넣은 글꼴 파일을 쓰면 그 파일 이름표(ff)도 같이 담아서, 다른 작업에서 입힐 때 글꼴 파일도 따라가요
const MINE = [...LOOKS, 'font', 'mvWeight', 'mvFlow', 'mvSpacing', 'mvLeading', 'mvFill', 'mvPattern', 'mvCadence','mvInkBeat','mvBeatAt','mvBeatFrames','mvCue','mvRate','mvDelay','mvAmount','mvPaper','mvEnd','mvRest','mvOrder','mvStep','mvAccent','mvAlive','mvDrop'], lookOf = o => { const L = JSON.parse(JSON.stringify(Object.fromEntries(MINE.filter(k => o[k] != null).map(k => [k, o[k]])))), f = (state.project.fonts || []).find(x => `"${x.name}"` === o.font); if (f) L.ff = { id: f.id, name: f.name }; return L; };
pinRefs(() => JSON.stringify(myLooks()));   // 내 꾸밈이 쓰는 글꼴 파일은 그 작업을 지워도 정리하지 않고 남겨요
export function wearLook(o, L) {
  const P = L.look || {}; for (const k of MINE) { delete o[k]; if (P[k] != null) o[k] = JSON.parse(JSON.stringify(P[k])); }
  for (const k of ['ain', 'aloop', 'aout']) if (o[k] && isMy(o[k].n)) { o[k].n = liveName(o[k].n); keepInProject(o[k].n); }   // 내 움직임은 작업에도 한 벌
  // 다른 작업에 넣은 글꼴 파일("이름" 하나): 꾸밈에 담아 둔 파일을 이 작업에도 넣어요. 담아 두지 않았으면(내 컴퓨터 글꼴 등) 없다고 알려 줘요
  const f = o.font, here = !/^"[^"]+"$/.test(f || '') || FONTS.some(x => x[0] === f) || (settings.get('localFonts') || []).some(n => `"${n}"` === f) || (state.project.fonts || []).some(x => `"${x.name}"` === f);
  if (here) return;
  if (P.ff && `"${P.ff.name}"` === f) { (state.project.fonts || (state.project.fonts = [])).push({ id: P.ff.id, name: P.ff.name }); loadProjectFonts().then(() => { textCache.clear(); glyphCache.clear(); draw(); }); toast(`'${P.ff.name}' 글꼴 파일도 이 작업에 넣었어요.`); return; }
  toast(`'${f.replace(/"/g, '')}' 글꼴은 이 작업에 없어서 기본 글꼴로 보일 수 있어요. 오른쪽 칸 글꼴에서 '글꼴 파일 넣기…'로 이 작업에도 넣어 주세요.`);
}
const LOOKS_MAX = 40;
async function saveLook(o) {
  const look = lookOf(o), L0 = myLooks(); let k = L0.length + 1; while (L0.some(x => x.name === `내 꾸밈 ${k}`)) k++;   // 묻는 사이 글자가 바뀌어도 누른 때의 모양으로
  const name = String(await askText('내 꾸밈 이름', `내 꾸밈 ${k}`, '저장') || '').trim().slice(0, 30); if (!name) return;
  const old = myLooks().find(x => x.name === name);
  if (old) { if (!await confirmBox('내 꾸밈 바꾸기', `'${name}' 꾸밈이 이미 있어요. 지금 모양으로 바꿀까요?`, '바꾸기')) return; }   // 8.x처럼 물어보고, 자리는 그대로
  else if (myLooks().length >= LOOKS_MAX) { toast(`내 꾸밈은 ${LOOKS_MAX}가지까지 저장해요. 안 쓰는 꾸밈을 지우고 다시 저장해 주세요.`, 'err'); return; }
  settings.set('videoLooks', old ? myLooks().map(x => (x.id === old.id ? { ...x, look } : x)) : [...myLooks(), { id: uid('l'), name, look }]); emit();
  toast(old ? `'${name}' 꾸밈을 지금 모양으로 바꿨어요.` : `'${name}' 꾸밈을 저장했어요. 다른 글자를 고르고 '내 꾸밈'에서 누르면 같은 모양이 돼요.`);
}
// 지우면 이 컴퓨터의 모든 작업에서 사라지고 되돌리기로 돌아오지 않아서 먼저 물어봐요 (8.x처럼)
async function dropLook(L) {
  if (!await confirmBox('내 꾸밈 지우기', `'${L.name}' 꾸밈을 지울까요? 이 컴퓨터의 모든 작업에서 사라져요. 이미 입힌 글자는 그대로예요.`, '지우기', true)) return;
  settings.set('videoLooks', myLooks().filter(x => x.id !== L.id)); emit(); toast(`'${L.name}' 꾸밈을 지웠어요.`);
}
// 움직임 고르는 목록의 '내 움직임' 묶음 (그 칸에 맞는 것만: 나타날 때 / 있는 동안 / 사라질 때)
function myAnimOpts(o, key) {
  const kind = Object.keys(MSLOT).find(k => MSLOT[k] === key), L = myMotions().filter(m => m.kind === kind), cur = o[key] && isMy(o[key].n) ? o[key].n : null;
  const opts = L.map(m => h('option', { value: motionName(m), selected: cur === motionName(m) }, m.name));
  if (cur && !L.some(m => motionName(m) === cur)) opts.push(h('option', { value: cur, selected: true }, `${fxLib().AN_KO[cur] || '내 움직임'} (이 작업에 담긴 것)`));
  return opts.length ? [h('optgroup', { label: '내 움직임' }, opts)] : [];
}
// 꾸밈 파일(.potelook.json): 꾸밈과 그 꾸밈이 쓰는 내 움직임을 한 파일로 주고받아요
async function lookExport(L) {
  const name = `${String(L.name).replace(/[\\/:*?"<>|]/g, '_')}${LOOK_EXT}`;
  if (await download(new Blob([JSON.stringify(lookFile(L, LOOKS), null, 2)], { type: 'application/json' }), name)) toast(`'${name}' 파일로 저장했어요. 다른 컴퓨터의 포테 스튜디오에서 '꾸밈 파일 불러오기'로 넣어요.`);
}
export function lookImport(files) {
  const go = async f => {
    let R; try { R = readLookFile(JSON.parse(await f.text()), LOOKS); } catch (e) { toast(`'${f.name}' 파일을 불러오지 못했어요. ${e instanceof SyntaxError ? '꾸밈 파일 모양이 아니에요.' : e.message}`, 'err'); return; }
    const had = myLooks().find(x => x.name === R.name); let mode = 'add';
    if (had) { mode = await new Promise(res => dialog({ title: '같은 이름의 꾸밈', body: h('p.dlg-text', null, `'${R.name}' 꾸밈이 이미 있어요. 불러온 꾸밈으로 바꿀까요, 둘 다 둘까요?`), buttons: [{ label: '그만두기', run: () => res(null) }, { label: '둘 다 두기', run: () => res('both') }, { label: '바꾸기', primary: true, run: () => res('swap') }], onClose: () => res(null) })); if (!mode) return; }
    if (mode !== 'swap' && myLooks().length >= LOOKS_MAX) { toast(`내 꾸밈은 ${LOOKS_MAX}가지까지 저장해요. 안 쓰는 꾸밈을 지우고 다시 불러와 주세요.`, 'err'); return; }
    let look; try { look = takeMotions(R); } catch (e) { toast(e.message, 'err'); return; }
    let name = R.name; if (mode === 'both') { let k = 2; while (myLooks().some(x => x.name === `${R.name} (${k})`)) k++; name = `${R.name} (${k})`; }
    settings.set('videoLooks', mode === 'swap' ? myLooks().map(x => (x.id === had.id ? { ...x, look } : x)) : [...myLooks(), { id: uid('l'), name, look }]); emit();
    const n = R.motions.length;
    toast(`'${name}' 꾸밈을 불러왔어요.${n ? ` 움직임 ${n}가지도 '내 움직임'에 넣었어요.` : ''}${R.dropped.length ? ` 이 판에서 모르는 칸은 빼고 넣었어요: ${R.dropped.join(', ')}` : ''}`, '');
  };
  if (files) { (async () => { for (const f of files) await go(f); })(); return; }
  const i = h('input', { type: 'file', accept: '.json,application/json', multiple: true }); i.onchange = async () => { for (const f of i.files) await go(f); }; i.click();
}
// 내 움직임 지우기: 쓰는 꾸밈이 있으면 알려 주고 물어봐요 (이미 입힌 글자와 작업은 작업에 담긴 것으로 그대로 움직여요)
async function motionDrop(m) {
  const by = looksUsing(m.id);
  const msg = by.length ? `'${m.name}' 움직임을 이 꾸밈이 써요: ${by.join(', ')}. 지우면 이 꾸밈을 새로 입힐 때 그 움직임이 빠져요. 이미 입힌 글자는 그대로 움직여요. 지울까요?` : `'${m.name}' 움직임을 지울까요? 이 컴퓨터의 움직임 목록에서 사라져요. 이미 입힌 글자는 그대로 움직여요.`;
  if (!await confirmBox('내 움직임 지우기', msg, '지우기', true)) return;
  dropMotion(m.id); emit(); toast(`'${m.name}' 움직임을 지웠어요.`);
}
async function motionRename(m) { const n = String(await askText('움직임 이름', m.name, '바꾸기') || '').trim().slice(0, 40); if (!n || n === m.name) return; updateMotion(m.id, { name: n }); emit(); }
// 내 꾸밈 단추 앞의 작은 견본: 글자 색·테두리·후광을 '가' 한 글자로 보여 줘요
function lookChip(L) {
  const p = L.look || {}, col = (v, d) => (/^#[0-9a-f]{3,8}$/i.test(v || '') ? v : d), sc = col(p.sc, '#000000'), out = (p.sw ?? 12) > 0 ? [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => `${x}px ${y}px 0 ${sc}`) : [];
  if (p.glow > 0) out.push(`0 0 4px ${col(p.glowColor, '#ffffff')}`);
  return h('span', { 'aria-hidden': 'true', style: `display:inline-block;margin-right:5px;padding:0 3px;font-weight:800;color:${col(p.color, '#ffffff')};${out.length ? `text-shadow:${out.join(',')};` : ''}${p.box ? `background:${col(p.boxColor, '#000000')};border-radius:2px;` : ''}` }, '가');
}
// 장면마다 자막 한 줄씩: 아주 짧은 장면(움짤 한 장 등)이 이어지면 한 자막으로 묶어요. 고른 자막이 있으면 그 모양을 따라요
function capsPerScene() {
  const s = seqOf(); if (!s || !s.scenes.length) return;
  const f = V.focus && V.focus.k === 'cap' ? itemOf(s, 'cap', V.focus.id) : null, look = f ? JSON.parse(JSON.stringify(f)) : { pos: 'bottom', size: 5 }, spans = []; let a = 0, run0 = null;
  for (const x of s.scenes) { if (x.dur < 0.5) { if (run0 == null) run0 = a; } else { if (run0 != null) { spans.push([run0, a]); run0 = null; } spans.push([a, a + x.dur]); } a += x.dur; }
  if (run0 != null) spans.push([run0, a]);
  const made = spans.filter(([p, q]) => q - p >= 0.2).map(([p, q], i) => ({ ...look, id: uid('k'), text: `자막 ${i + 1}`, t0: +p.toFixed(3), dur: +(q - p).toFixed(3) }));
  if (!made.length) return;
  (s.caps || (s.caps = [])).push(...made); V.focus = { k: 'cap', id: made[0].id }; if (cv) wantFocus = made[0].id; V.t = made[0].t0;
  commit(`장면마다 자막 ${made.length}개`); toast(`자막 ${made.length}개를 장면마다 하나씩 만들었어요. 아래 줄에서 하나씩 눌러 글자를 바꿔요.`);
}
// SRT 자막 파일 불러오기·저장 (번역한 자막을 넣거나, 만든 자막을 따로 쓰려고)
function srtIn() {
  const i = h('input', { type: 'file', accept: '.srt,.vtt,text/plain' }); i.onchange = async () => { const f = i.files[0]; if (!f) return;
    const L = srtParse(await f.text()); if (!L.length) { toast('자막을 찾지 못했어요. SRT 파일인지 봐 주세요.', 'err'); return; }
    const s = ensureSeq(), c0 = V.focus && V.focus.k === 'cap' ? itemOf(s, 'cap', V.focus.id) : null, look = c0 ? JSON.parse(JSON.stringify(c0)) : { pos: 'bottom', size: 5 }, T = total(s);
    const made = L.map(l => ({ ...look, id: uid('k'), text: l.text, t0: +l.t0.toFixed(3), dur: +Math.max(0.1, l.t1 - l.t0).toFixed(3) })); (s.caps || (s.caps = [])).push(...made);
    V.focus = { k: 'cap', id: made[0].id }; commit('SRT 자막 불러오기'); const late = made.filter(c => c.t0 >= T).length;
    toast(`자막 ${made.length}개를 넣었어요.` + (late ? ` 영상이 끝난 뒤에 나오는 ${late}개는 장면을 늘리면 보여요.` : '')); }; i.click();
}
async function srtOut() {
  const s = seqOf(), L = ((s && s.caps) || []).filter(c => String(c.text || '').trim()).sort((p, q) => p.t0 - q.t0); if (!L.length) { toast('저장할 자막이 없어요.'); return; }
  const name = `${outName(s)}.srt`; if (await download(new Blob(['﻿' + srtOf(L.map(c => ({ t0: c.t0, t1: c.t0 + c.dur, text: c.text })))], { type: 'text/plain;charset=utf-8' }), name)) toast(`'${name}'로 저장했어요.`);
}
// 소리를 영상 처음부터 끝까지 깔아요. 영상보다 짧으면 되풀이를 켜요 (8.x처럼)
async function audFit() {
  const c = curItem(); if (!c || c.k !== 'aud') return; const a = c.o, o = await audOf(a).catch(() => null); if (!o) { toast('소리 파일을 찾지 못했어요.', 'err'); return; }
  if (!o.len && isFinite(o.el.duration)) o.len = o.el.duration;
  a.t0 = 0; delete a.span; const short = lenOf(a, o) < total(c.s) - 0.05; if (short) a.loop = true; else delete a.loop;
  commit('전체 길이에 깔기'); if (short) toast('소리가 영상보다 짧아서 되풀이하게 했어요.');
}
// 장면 그림 자리: 가운데로·원래대로·모든 장면에 같게 (고른 장면, 없으면 지금 보이는 장면)
const picTargets = () => { const s = seqOf(); if (!s) return []; const L = s.scenes.filter(x => V.sel.has(x.id)); if (L.length) return L; const n = sceneNow(s); return n ? [n.x] : []; };
const PIC_KEYS = ['px', 'py', 'zoom', 'rot', 'flip', 'op'];
function picSet(how) {
  const L = picTargets(); if (!L.length) return; const s = seqOf();
  if (how === 'center') L.forEach(x => { delete x.px; delete x.py; });
  else if (how === 'reset') L.forEach(x => { for (const k of PIC_KEYS) delete x[k]; });
  else { const src = L[0]; s.scenes.forEach(x => { if (x === src) return; for (const k of PIC_KEYS) { if (src[k] == null) delete x[k]; else x[k] = src[k]; } }); }
  commit(how === 'center' ? '그림 가운데로' : how === 'reset' ? '그림 원래대로' : '그림 자리 모든 장면에');
}
function tickPlay(now) {
  const s = seqOf(); if (!V.playing || !s) return;
  V.t += (now - V.last) / 1000 * V.rate; V.last = now;
  if (V.stopAt != null && V.t >= V.stopAt) { V.t = clamp(V.stopAt, 0, Math.max(0, total(s) - 1e-4)); play(false); draw(); paintTime(); return; }   // 보기만 하던 부분이 끝났어요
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
  V.playing = on; V.rate = on ? rate : 1; V.stopAt = null; cancelAnimationFrame(V.raf); const s = seqOf();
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
// 내보내기에서 고른 것은 형식마다 기억해요 (다음에 열면 그대로). size = 긴 쪽(0이면 그대로), fps = 움짤 초당 장 수(0이면 영상과 같게), mb = 용량 맞추기(0이면 안 맞춰요)
const EXP0 = { mp4: { size: 0, q: 75, mb: 0 }, webp: { size: 800, fps: 0, q: 90, loop: true, mb: 0 }, gif: { size: 800, fps: 0, colors: 256, dither: true, loop: true, mb: 0 } };
const expSet = () => { const v = settings.get('videoExport') || {}; return { fmt: v.fmt, mp4: { ...EXP0.mp4, ...v.mp4 }, webp: { ...EXP0.webp, ...v.webp }, gif: { ...EXP0.gif, ...v.gif } }; };
const mbOf = b => mbText(b);   // 크기 글은 앱 어디서나 하나로 (1MB = 1,000,000바이트, 검수 98)
// 내보낼 때 그리는 법: 영상 클립은 그 시각의 화면을 찾은 뒤에 그려요
const exportSrc = (s, stop) => ({ W: s.w, H: s.h, fps: s.fps, total: total(s), render: async (g, t, w, hh) => { if (stop && stop()) throw new Error('stopped'); const now = loadAt(s, t); warmAhead(s, t, 6, 2); await now; await clipPrep(s, t, stop); renderSeq(g, s, t, w, hh); PREP++; trimPics(t); } });   // 그 시각에 보이는 그림만 올리고 지나간 것은 내려요 (수백 장면도 메모리가 차지 않게). 2초 안에 시작하는 다음 장면(여섯까지)은 만드는 사이에 미리 풀어요
// 내보내기 전에 다 올려 둬요: 장면 그림·영상 클립·얹는 그림, 그리고 글자·자막에 쓴 글꼴 파일 (처음 몇 장이 기본 글꼴로 나오지 않게)
async function fontsLoad(s) {
  const L = [...(s.overs || []).filter(o => o.text != null && o.font), ...(s.caps || []).filter(c => c.font)]; if (!L.length || !document.fonts) return;
  await loadProjectFonts().catch(() => {});
  await Promise.all([...new Set(L.map(o => fontStr(o, 40)))].map(f => document.fonts.load(f).catch(() => {})));
  textCache.clear(); glyphCache.clear();   // 기본 글꼴로 그려 둔 것이 남지 않게
}
// t초에 보이는 것만 올려 둬요 (지금 화면 저장·내보내기): 그 장면과 넘어오는 중인 앞 장면, 그때 얹은 그림, 글꼴.
// 조용히 풀어요: 부르는 쪽이 바로 그려서, 장면마다 화면 전체(시간 막대 수백 칸)를 다시 그리라고 알리지 않아요 (내보내는 동안 멈칫하지 않게)
const quietLoad = (x, p) => (x.clip ? clipOf(x.clip).wait : ensureBitmapQuiet(x.seq ? seqAt(x, p) : x.mediaId));
function loadAt(s, t) {
  let a = 0, i = 0; for (; i < s.scenes.length - 1 && t + 1e-9 >= a + s.scenes[i].dur; i++) a += s.scenes[i].dur;
  const x = s.scenes[i], L = x ? [[x, clamp((t - a) / x.dur, 0, 1)], ...(i > 0 ? [[s.scenes[i - 1], 1]] : [])] : [];
  return Promise.all([...L.map(([y, p]) => quietLoad(y, p)), ...(s.overs || []).filter(o => o.mediaId && t >= o.t0 && t < o.t0 + o.dur).map(o => ensureBitmapQuiet(o.mediaId)), fontsLoad(s)]);
}
// 내보내기 전에: 영상 클립·얹는 그림·글꼴만 미리 올려요. 장면 그림은 장마다 그 시각에 올려요 (loadAt)
const loadAll = s => Promise.all([...s.scenes.filter(x => x.clip).map(x => clipOf(x.clip).wait), ...(s.overs || []).filter(o => o.mediaId).map(o => ensureBitmap(o.mediaId)), fontsLoad(s)]);
function exportDialog() {
  const s = seqOf(); if (!s || !s.scenes.length) return;
  const S = expSet(), F = { fmt: S.fmt && (S.fmt !== 'mp4' || canMp4()) ? S.fmt : canMp4() ? 'mp4' : 'webp', name: outName(s), many: false }, box = h('div'); let dlg = null, ask = 0;
  const T = total(s), big = Math.max(s.w, s.h), snd = allTracks(s).length > 0, O = () => S[F.fmt], anim = () => F.fmt !== 'mp4';
  const opts = () => ({ size: O().size && O().size < big ? O().size : 0, quality: F.fmt === 'gif' ? 90 : O().q, fps: anim() ? O().fps || 0 : 0, colors: O().colors, dither: O().dither, loop: O().loop });
  const save = () => settings.set('videoExport', { fmt: F.fmt, mp4: S.mp4, webp: S.webp, gif: S.gif });
  const fpsNow = () => (anim() ? animFps(F.fmt, O().fps || s.fps) : s.fps), dims = () => outSize(s.w, s.h, opts().size);
  const est = h('span.panel-note.vid-est', { 'aria-live': 'polite' }), sum = h('p.panel-note');
  // 아래 줄: 만들 크기·빠르기·장 수, MP4는 예상 용량도 바로 (움짤은 '예상 용량 보기'를 눌러 재요)
  const info = () => { const [W, H] = dims(), f = fpsNow(), n = Math.round(T * f); ask++;
    sum.textContent = `${W} × ${H} · 초당 ${f}장 · ${T.toFixed(1)}초 · ${anim() ? `많아야 ${n}장 (안 움직이는 곳은 한 장으로 합쳐요)` : `${n}장`}`;
    est.textContent = anim() ? '' : `예상 약 ${mbOf((mp4Rate(W, H, f, O().q) + (snd ? 160000 : 0)) * T / 8)} · ${(mp4Rate(W, H, f, O().q) / 1e6).toFixed(1)}Mbps${O().mb ? ` · ${O().mb}MB에 맞춰요` : ''}`; };
  const set = (k, v, redraw) => { O()[k] = v; save(); if (redraw) drawBox(); else info(); };
  const row = (label, ...kids) => h('label.field', null, h('span.field-name.w', null, label), ...kids);
  const pickRow = (label, k, list) => row(label, h('select.text', { 'aria-label': label, onchange: e => set(k, +e.target.value, true) }, list.map(([v, t]) => h('option', { value: v, selected: String(O()[k] ?? '') === String(v) }, t))));
  const range = (label, k, min, max) => { const out = h('span.field-unit', null, String(O()[k])); return row(label, h('input.range', { type: 'range', min, max, step: 1, value: O()[k], 'aria-label': label, oninput: e => { O()[k] = +e.target.value; out.textContent = e.target.value; info(); }, onchange: save }), out); };
  const tickRow = (label, k, title) => h('label.check', { title }, h('input', { type: 'checkbox', checked: O()[k] !== false, 'aria-label': label, onchange: e => set(k, e.target.checked) }), label);
  const sizes = [[0, `그대로 (${s.w} × ${s.h})`], [2160, '긴 쪽 2160'], [1440, '긴 쪽 1440'], [1080, '긴 쪽 1080'], [800, anim() ? '긴 쪽 800 (추천)' : '긴 쪽 800'], [640, '긴 쪽 640'], [480, '긴 쪽 480 (가볍게)'], [360, '긴 쪽 360']].filter(([v]) => !v || v < big);
  // 예상 용량: 작게 그려 보며 실제로 들어갈 장 수를 세고, 세 장만 만들어 재요 (값을 바꾸면 다시 눌러요)
  const guess = async () => {
    const my = ++ask, o = opts(); est.textContent = '재는 중이에요…';
    try {
      await loadAll(s); GRAB++; let r = null; try { r = await estimate(exportSrc(s), F.fmt, o, () => my !== ask || !box.isConnected, p => { if (my === ask) est.textContent = `재는 중이에요… ${Math.round(p * 100)}%`; }); } finally { GRAB--; if (!grabbing()) closeReaders(); draw(); } if (!r || my !== ask) return;
      const mb = (+O().mb || 0) * MB;   // 그림 용량 맞추기와 같은 셈 (1MB = 1,000,000바이트: 올리는 곳이 어느 셈을 써도 넘지 않아요)
      est.textContent = `예상 약 ${mbOf(r.bytes)} (${r.frames}장)` + (mb && r.bytes > mb ? ` · ${O().mb}MB보다 커서 저장할 때 줄여요` : '');
    } catch (e) { if (my === ask) est.textContent = '재지 못했어요.'; }
  };
  const drawBox = () => {
    const f = F.fmt, [W, H] = dims();
    box.replaceChildren(
      h('p.dlg-text', null, `${s.w} × ${s.h}, 초당 ${s.fps}장, ${T.toFixed(1)}초예요.`),
      h('label.field.vid-fname', { style: 'margin:10px 0' }, h('span.field-name.w', null, '파일 이름'), h('input.text', { type: 'text', value: F.name, 'aria-label': '파일 이름', spellcheck: 'false', oninput: e => { F.name = e.target.value; }, onkeydown: e => { if (e.key === 'Enter' && !e.isComposing && dlg) { e.preventDefault(); dlg.el.querySelector('.dlg-foot .btn.primary').click(); } } }), h('span.field-unit', null, '.' + f)),
      h('div.choice', { role: 'radiogroup' }, fmts.map(([v, t, d]) => h('label.choice-item' + (f === v ? '.on' : ''), null, h('input', { type: 'radio', name: 'vfmt', checked: f === v, onchange: () => { F.fmt = v; save(); drawBox(); } }), h('span', null, h('b', null, t), h('small', null, d))))),
      h('div.vid-exp', null,
        row('크기', h('select.text', { 'aria-label': '크기', onchange: e => set('size', +e.target.value, true) }, sizes.map(([v, t]) => h('option', { value: v, selected: opts().size === v }, t))), h('span.field-unit', null, `${W} × ${H}`)),
        ...(f === 'mp4' ? [range('화질', 'q', 40, 100)] : [
          pickRow('초당 장 수', 'fps', [[0, `영상과 같게 (${animFps(f, s.fps)}장)`], ...[8, 10, 12, 15, 20, 24, 25, 30, 50, 60].filter(v => f !== 'gif' || v <= 50).map(v => [v, `${v}장`])]),
          f === 'gif' ? pickRow('색 수', 'colors', [[256, '256색 (선명)'], [128, '128색'], [64, '64색 (가볍게)'], [32, '32색']]) : range('화질', 'q', 40, 100),
          h('div.btn-row', null, f === 'gif' ? tickRow('색 경계 부드럽게', 'dither', '색이 바뀌는 곳을 점으로 섞어 계단 무늬를 줄여요 (끄면 조금 가벼워요)') : null, tickRow('계속 되풀이', 'loop'))]),
        row('용량 맞추기', h('input.num', { type: 'number', min: 0, max: 2000, step: 0.5, value: O().mb || 0, 'aria-label': '용량 맞추기 (MB 이하, 0이면 안 맞춰요)', title: '0이면 안 맞춰요', onchange: e => set('mb', clamp(+e.target.value || 0, 0, 2000)) }), h('span.field-unit', null, 'MB 이하')),
        h('p.panel-note', null, `0이면 맞추지 않아요. 넘으면 ${f === 'mp4' ? '비트레이트' : f === 'gif' ? '색 수·크기' : '화질·크기'}를 줄여 다시 만들어요 (커뮤니티·SNS 용량 제한에 맞출 때).`),
        h('div.btn-row', null, anim() ? h('button.btn.small', { onclick: guess, title: '몇 장이 들어가는지 세고, 세 장을 만들어 보고 재요' }, '예상 용량 보기') : null, est),
        snd && anim() ? h('p.panel-note.warn', null, '소리는 움짤에 들어가지 않아요. 소리까지 넣으려면 MP4로 내보내세요.') : null,
        f === 'gif' && s.fps > 50 ? h('p.panel-note', null, 'GIF는 초당 50장까지만 돼요(그보다 빠르면 브라우저가 느리게 틀어요). 60장 움짤은 WebP로 저장하세요.') : null,
        sum));
    info();
  };
  const fmts = [['mp4', '영상 (MP4)', '어디서나 열리고 용량이 작아요. 소리도 들어가요.', canMp4()], ['webp', '움짤 (WebP)', 'GIF보다 선명하고 가벼워요. 초당 60장도 돼요.', true], ['gif', '움짤 (GIF)', '어디에나 올릴 수 있지만 256색이라 사진은 조금 거칠어요.', true]].filter(x => x[3]);
  drawBox();
  dlg = dialog({ title: '영상 내보내기', wide: true, body: box, onClose: () => { ask++; }, buttons: [{ label: '취소' }, { label: '내보내기', primary: true, run: () => {
    if (EXPORTING) { toast('이미 내보내는 중이에요. 끝난 뒤에 다시 해 주세요.'); return false; }
    const n = Math.round(T * fpsNow());
    if (anim() && n > (F.fmt === 'gif' ? 1500 : 3000) && !F.many) {   // 8.x처럼: 아주 긴 움짤은 먼저 물어봐요
      confirmBox('장 수가 많아요', `움직이는 곳이 많으면 ${n}장까지 들어가서 오래 걸리고 파일이 아주 커져요. '초당 장 수'를 낮추거나 길이를 줄여 보세요. 긴 것은 MP4가 좋아요. 그래도 만들까요?`, '그래도 만들기').then(ok => { if (ok && dlg) { F.many = true; dlg.el.querySelector('.dlg-foot .btn.primary').click(); } });
      return false;
    }
    (async () => {
      // AI 중간 장면을 만드는 중이면 물어요: 다 그린 장면은 끝에 한꺼번에 들어가서, 지금 내보내면 중간 장면 없이 저장돼요
      if (interpBusy && !await confirmBox('AI 중간 장면을 만드는 중이에요', 'AI 중간 장면이 아직 영상에 들어가지 않았어요. 지금 내보내면 중간 장면 없이 저장돼요. 다 된 뒤에 내보내려면 취소하고, 다 만든 뒤 다시 내보내기를 눌러 주세요.', '지금 모습대로 내보내기')) return;
      // 이름을 바꿨으면 이 영상에 기억해 둬요 (작업 이름과 같으면 따로 두지 않아요)
      const fmt = F.fmt, name = cleanName(F.name) || outName(s), file = `${name}.${fmt}`, o = opts(), max = (+O().mb || 0) * MB, want = outSize(s.w, s.h, o.size);
      if (name !== outName(s)) { if (name === cleanName(state.project.name)) delete s.out; else s.out = name; commit('내보낼 파일 이름'); }
      // 진행 창이 떠 있는 동안에는 장면을 고칠 수 없어요 (만드는 도중에 장면이 바뀌지 않게). 멈추기를 누르면 그만둬요
      play(false); EXPORTING = true; let stop = false; const free = hold(), msg = h('p.dlg-text', null, '파일을 만드는 중이에요.'), bar = h('progress', { max: 100, value: 0, style: 'width:100%', 'aria-label': '내보내기 진행' });
      const pd = dialog({ title: '영상 내보내기', dismiss: false, body: h('div', null, msg, bar), buttons: [{ label: '멈추기', run: () => { stop = true; msg.textContent = '멈추는 중이에요.'; return false; } }] });
      try {
        await loadAll(s);
        const mix = {}, audio = fmt === 'mp4' ? await audioBuffer(s, T, mix).catch(() => null) : null;
        const blob = await encodeFit(exportSrc(s, () => stop), fmt, { ...o, audio }, max, (p, tries) => { if (stop) return; bar.value = Math.round(p * 100); msg.textContent = (tries ? `용량에 맞추려고 줄여서 다시 만드는 중이에요 (${tries + 1}번째). ` : '파일을 만드는 중이에요. ') + `${Math.round(p * 100)}%`; });
        if (stop) throw new Error('stopped');
        pd.close(); const ok = await download(blob, file); if (!ok) return;
        const less = [blob.tries > 0 && Math.max(blob.W, blob.H) < Math.max(...want) - 2 && `크기를 ${blob.W} × ${blob.H}${jo(blob.H, '으로/로')}`, fmt === 'gif' && blob.colors && blob.colors < (o.colors || 256) && `색 수를 ${blob.colors}색으로`, fmt === 'webp' && blob.quality && blob.quality < o.quality && `화질을 ${blob.quality}${jo(blob.quality, '으로/로')}`].filter(Boolean);
        const au = !allTracks(s).length ? '' : fmt !== 'mp4' ? ' 움짤에는 소리가 들어가지 않아요.' : soundNote(mix, audio, blob.noAudio);   // 실제로 섞인 소리를 보고 알려요 (vsound.js)
        toast(`'${file}'로 내보냈어요 (${mbOf(blob.size)}${fmt !== 'mp4' ? `, ${blob.frames}장` : ''}).` + (less.length ? ` 용량에 맞추려고 ${less.join(', ')} 줄였어요.` : '') + (max && blob.size > max ? ` 그래도 ${O().mb}MB보다 커요. ${fmt === 'mp4' ? '크기(해상도)를 낮추거나 영상 길이를 줄여 보세요.' : '크기나 초당 장 수를 낮춰 보세요.'}` : '') + au);
      } catch (e) { pd.close(); const m = String(e && e.message); if (stop || m === 'stopped') toast('내보내기를 멈췄어요.'); else toast(m === 'nomp4' ? '이 컴퓨터에서는 MP4를 만들 수 없어요. WebP나 GIF로 저장해 주세요.' : '파일을 만들지 못했어요. ' + ((e && e.message) || ''), 'err'); }
      finally { free(); EXPORTING = false; if (!grabbing()) closeReaders(); draw(); }
    })();
  } }] });
}

// 재생 단추·시간 막대에 쓰는 작은 그림 (16칸 선 그림)
const IC = { start: 'M3.5 3.5v9 M8.5 4l-4 4l4 4 M13 4l-4 4l4 4', back: 'M10 4l-4 4l4 4', play: 'M5 3.2l8 4.8l-8 4.8z', pause: 'M5.5 3.5v9 M10.5 3.5v9', fwd: 'M6 4l4 4l-4 4', end: 'M12.5 3.5v9 M7.5 4l4 4l-4 4 M3 4l4 4l-4 4', minus: 'M3.5 8h9', plus: 'M8 3.5v9 M3.5 8h9' };
const vicon = d => { const s = icon('', 16); s.firstChild.setAttribute('d', d); return s; };
let wantFocus = null;   // 다음에 오른쪽 칸을 그릴 때 바로 적을 수 있게 초점을 줄 칸 (방금 넣은 글자·자막)
export const videoRoom = {
  id: 'video', title: '영상', icon: 'video',
  mount(el) {
    cv = h('canvas.vid-view', { 'aria-label': '미리 보기' });
    wrap = h('div.vid-stage', null, cv);
    const bar = h('div.vid-bar'), strip = h('div.vid-strip'), side = h('div.vid-side.docked'), lane = h('div.vid-lane', { 'aria-label': '위 레이어: 자막, 얹는 글자·그림·영상, 효과가 나오는 때' }), alane = h('div.vid-lane.vid-alane', { 'aria-label': '소리 레이어' });
    const hTop = h('div.vid-hdr', { 'aria-label': '위 레이어 이름표' }), hMain = h('div.vid-hdr.main'), hAud = h('div.vid-hdr', { 'aria-label': '소리 레이어 이름표' }), tbody = h('div.vid-tbody');
    const ruler = h('canvas.vid-ruler', { 'aria-label': '시간 눈금', title: '누르거나 끌면 그 시각으로 가요. Ctrl+휠로 크게·작게 봐요.' });
    // 시간 막대 크기: 눈금 줄 오른쪽 끝에 (재생 줄이 좁아도 내보내기 단추가 가려지지 않게)
    const zb = (d, label, keys, id) => h('button.icon-btn.small', { title: `${label} (${keys})`, 'aria-label': label, onclick: () => run(id) }, typeof d === 'string' ? vicon(d) : d);
    const zoom = h('div.vid-zoom', { role: 'group', 'aria-label': '시간 막대 크기' }, zb(IC.minus, '시간 막대 작게 보기', '-', 'video.zoomOut'), zb(icon('fit', 14), '영상 전체가 한눈에 보이게', '\\', 'video.zoomFit'), zb(IC.plus, '시간 막대 크게 보기', '+, Ctrl+휠', 'video.zoomIn'));
    hosts.vidProps = side; hosts.vn = (hosts.vn || 0) + 1;   // 설정은 오른쪽 '속성' 탭에
    tbody.append(h('div.vid-row.vtop', null, hTop, lane), h('div.vid-row.vmain', null, hMain, strip), h('div.vid-row.vaud', null, hAud, alane));
    const tlH = () => clamp(+settings.get('vidTlH') || 250, 150, 900), tl = h('div.vid-tl', { style: `height:${tlH()}px` }, h('div.vid-rulerbox', null, h('div.vid-hcorner', { title: '위 줄일수록 화면 앞에 보여요. 이름표를 위아래로 끌면 앞뒤 순서가 바뀌어요.' }, '레이어'), h('div.vid-rulerin', null, ruler, zoom)), tbody);
    // 미리보기와 시간 막대 사이 손잡이: 위아래로 끌면 시간 막대 높이가 바뀌어요 (기억해 둬요). 두 번 누르면 처음 높이로
    const split = h('div.vid-split', { role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': '시간 막대 높이', title: '위아래로 끌면 시간 막대 높이가 바뀌어요. 두 번 누르면 처음 높이로 돌아가요.', ondblclick: () => { settings.set('vidTlH', 250); tl.style.height = '250px'; draw(); drawRuler(); } });
    split.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); const h0 = tl.getBoundingClientRect().height, y0 = e.clientY, max = Math.max(160, room.getBoundingClientRect().height - 160);
      drag(e, ev => { tl.style.height = clamp(h0 - (ev.clientY - y0), 150, max) + 'px'; draw(); drawRuler(); }, () => { settings.set('vidTlH', Math.round(tl.getBoundingClientRect().height)); }); });
    const room = h('div.vid-room', null, h('div.vid-top', null, wrap), split, bar, tl);
    el.append(room);
    strip.addEventListener('scroll', () => { lane.scrollLeft = alane.scrollLeft = strip.scrollLeft; drawRuler(); });
    // 창이나 패널 크기가 바뀌면 미리 보기와 눈금을 그 크기에 맞춰 다시 그려요
    const ro = new ResizeObserver(() => { draw(); drawRuler(); }); ro.observe(wrap); ro.observe(ruler);
    // 끌어 놓기: 보관함 그림이나 컴퓨터의 그림·영상·움짤·소리 파일. 장면 줄·둘째 줄에 놓으면 놓은 자리에서 가까운 장면 경계에 끼워 넣고, 소리는 놓은 시각에
    // (미리보기에 놓으면 보관함에서 두 번 누를 때처럼 고른 장면 뒤나 재생 막대 자리에, 소리는 재생 막대 자리에)
    const onLine = e => strip.contains(e.target) || lane.contains(e.target) || alane.contains(e.target);
    const dropAt = e => { const s = seqOf(); if (!s || !s.scenes.length) return null; if (!onLine(e)) return insAt(); const st = startsOf(s), t = tAt(e); return st.reduce((b, v, j) => (Math.abs(v - t) < Math.abs(st[b] - t) ? j : b), 0); };
    const dropT = e => { const s = seqOf(); return s && onLine(e) ? clamp(tAt(e), 0, Math.max(0, total(s) - 0.05)) : V.t; };
    const drop = e => { e.preventDefault(); strip.classList.remove('over'); mark(null); const at = dropAt(e), fs = [...(e.dataTransfer.files || [])];
      if (fs.length) { e.stopPropagation(); addFiles(fs, at, dropT(e)); return; }
      let ids = []; try { ids = JSON.parse(e.dataTransfer.getData('application/x-potato-medias')) || []; } catch (_) { /* 보관함 그림이 아님 */ } if (ids.length) placeFromBin(ids, at, dropT(e)); };
    const sndDrag = e => { const L = [...(e.dataTransfer.items || [])].filter(i => i.kind === 'file'); return L.length > 0 && L.every(i => /^audio\//.test(i.type)); };   // 소리 파일만 끌고 있어요
    strip.addEventListener('dragover', e => { e.preventDefault(); strip.classList.add('over'); const at = dropAt(e), s = seqOf(); mark(!s || !s.scenes.length ? null : sndDrag(e) ? dropT(e) : at == null ? total(s) : startsOf(s)[at]); });
    strip.addEventListener('dragleave', e => { if (!strip.contains(e.relatedTarget)) { strip.classList.remove('over'); mark(null); } }); strip.addEventListener('drop', drop);
    wrap.addEventListener('dragover', e => e.preventDefault()); wrap.addEventListener('drop', drop);
    UI = { room, strip, lane, alane, side, ruler, clock: null, frame: null, paint: () => { paintStrip(); paintLane(); } };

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
        h('button.btn.small', { onclick: () => run('video.import'), title: '영상 파일은 클립 하나로, 움짤(GIF·WebP)은 장면들로 넣어요. 영상을 한 장씩 풀려면 메뉴 영상 > 종류별로 불러오기 > 영상을 한 장씩 장면으로 풀어 불러오기' }, '영상 불러오기'),
        h('button.btn.small', { onclick: () => run('video.addPicked'), title: '보관함에서 고른 그림을 장면으로 넣어요. 보관함 그림을 아래 줄로 끌어도 돼요.' }, '고른 그림 넣기'),
        h('button.btn.small.primary', { disabled: !T, onclick: () => run('video.export'), title: `MP4, WebP, GIF로 저장해요 (${keyOf('video.export') || 'Ctrl+E'})` }, '내보내기'));
    };
    // ---- 둘째 줄: 얹는 것·자막·효과·소리가 언제 나오는지 막대로 보여요. 누르면 골라요, 끌면 시각이, 양 끝을 끌면 길이가 바뀌어요 ----
    const xOf = tt => X0 + tt * V.pps, laneWait = new Set();
    const SPK = 'M2.5 6h2.5l3.5-3v10l-3.5-3h-2.5z M11 5.5q2 2.5 0 5', SPKOFF = 'M2.5 6h2.5l3.5-3v10l-3.5-3h-2.5z M10.5 6l4 4 M14.5 6l-4 4';
    const chipEl = ({ k, o, a, b, y }) => { const on = !!V.focus && V.focus.id === o.id, name = nameOf(k, o);
      return h('button.vid-chip.' + k + (on ? '.on' : '') + (o.hide ? '.hid' : '') + (o.lock ? '.lk' : '') + (k === 'over' && o.clip ? '.vclip' : ''), { 'data-k': k, 'data-id': o.id, 'aria-pressed': String(on), style: `top:${y + 3}px;left:${xOf(a)}px;width:${Math.max(6, (b - a) * V.pps)}px`, title: `${kindName(k, o)}: ${name}, ${a.toFixed(2)}~${b.toFixed(2)}초. 누르면 골라요.${o.lock ? ' 잠겨 있어서 옮길 수 없어요 (왼쪽 자물쇠로 풀어요).' : ' 끌면 시각이, 양 끝을 끌면 길이가 바뀌어요.'}${k === 'cap' || o.text != null ? ' 두 번 누르면 글자를 고쳐 적어요.' : ''}`, onclick: e => { if (!e.detail) focusItem(k, o.id); } }, name); };
    const fillLane = (L, s, items, n, empty) => {
      const H = Math.max(1, n) * ROW + 2; L.style.height = H + 'px';
      L.replaceChildren(h('div.vid-lane-in', { style: `width:${s ? X0 * 2 + Math.ceil(total(s) * V.pps) + 48 : 0}px;height:${H}px` }, !n && empty ? h('span.vid-lane-empty', { style: `left:${X0 + 4}px` }, empty) : null, items.map(chipEl),
        h('div.vid-head', { style: `left:${headX()}px` }), h('div.vid-ins', { hidden: true }), h('div.vid-tip', { hidden: true })));
      L.scrollLeft = strip.scrollLeft;
    };
    // 이름표 단추: 보이기(눈) · 잠그기(자물쇠) · 소리(스피커). 누르면 바로 바뀌고 되돌리기로 돌아와요
    const hb = (on, label, ic, fn, cls = '') => h('button.vid-hb' + cls + (on ? '.on' : ''), { title: label, 'aria-label': label, 'aria-pressed': String(!!on), onpointerdown: e => e.stopPropagation(), onclick: e => { e.stopPropagation(); fn(); } }, typeof ic === 'string' ? vicon(ic) : ic);
    const flip = (o, key, label) => { if (o[key]) delete o[key]; else o[key] = true; commit(label); };
    const kIcon = (k, o) => (k === 'cap' ? '자' : k === 'fx' ? '✦' : k === 'aud' ? '♪' : o.text != null ? 'T' : o.clip ? '▶' : '▣');
    const headEl = (r, s) => {
      const { k, o } = r, sel = !!o && !!V.focus && V.focus.id === o.id;
      if (!o) {   // 자막·효과 줄: 첫 줄에 '모두 보이기·숨기기'
        const key = k === 'cap' ? 'capOff' : 'fxOff', off = !!s[key];
        return h('div.vid-hrow.group' + (off ? '.hid' : ''), { 'data-k': k }, h('span.vid-hk', null, kIcon(k)), h('span.vid-hn', null, r.label),
          r.first ? hb(!off, off ? `${r.label} 모두 보이기` : `${r.label} 모두 숨기기 (내보낼 때도 빠져요)`, icon(off ? 'eyeOff' : 'eye', 14), () => flip(s, key, off ? `${r.label} 보이기` : `${r.label} 숨기기`)) : null);
      }
      const name = nameOf(k, o), clip = k === 'over' && !!o.clip, snd = k === 'aud' || clip;
      return h('div.vid-hrow' + (sel ? '.on' : '') + (o.hide ? '.hid' : '') + (o.lock ? '.lk' : ''), { 'data-k': k, 'data-id': o.id, title: `${kindName(k, o)}: ${name}. 누르면 골라요. ${k === 'over' ? '위아래로 끌면 앞뒤 순서가 바뀌어요 (위 줄이 화면 앞). ' : ''}두 번 누르면 이름을 바꿔요.` },
        h('span.vid-hk', null, kIcon(k, o)), h('span.vid-hn', null, name),
        k === 'over' ? hb(!o.hide, o.hide ? '보이기' : '숨기기 (내보낼 때도 빠져요)', icon(o.hide ? 'eyeOff' : 'eye', 14), () => flip(o, 'hide', o.hide ? '레이어 보이기' : '레이어 숨기기')) : null,
        snd ? hb(!o.mute, o.mute ? '소리 켜기' : '소리 끄기', o.mute ? SPKOFF : SPK, () => flip(o, 'mute', o.mute ? '소리 켜기' : '소리 끄기')) : null,
        hb(!!o.lock, o.lock ? '잠금 풀기' : '잠그기 (실수로 옮기지 않게)', icon('lock', 13), () => flip(o, 'lock', o.lock ? '레이어 잠금 풀기' : '레이어 잠그기'), '.lock'));
    };
    const paintLane = () => {
      const s = seqOf(), on = !!(s && s.scenes.length), [items, , heads] = on ? laneRows(s) : [[], 0, { top: [], aud: [] }];
      for (const it of items) if (it.k === 'aud' && !AUD.get(it.o.id) && !laneWait.has(it.o.id)) { laneWait.add(it.o.id); audOf(it.o).then(() => { if (UI) paintLane(); }).catch(() => {}); }   // 소리 길이를 알면 막대를 다시 그려요
      const top = items.filter(it => it.lane === 'top'), aud = items.filter(it => it.lane === 'aud');
      for (const x of [lane, alane, hTop, hMain, hAud]) x.hidden = !on;
      if (!on) return;
      fillLane(lane, s, top, heads.top.length, '글자·그림·영상을 얹거나 자막·효과를 넣으면 여기에 레이어 줄이 생겨요');
      fillLane(alane, s, aud, heads.aud.length, '소리 파일을 여기에 끌어다 놓으면 놓은 시각에 들어가요');
      hTop.replaceChildren(...(heads.top.length ? heads.top.map(r => headEl(r, s)) : [h('div.vid-hrow.group', null, h('span.vid-hn.dim', null, '위 레이어'))]));
      hAud.replaceChildren(...(heads.aud.length ? heads.aud.map(r => headEl(r, s)) : [h('div.vid-hrow.group', null, h('span.vid-hk', null, '♪'), h('span.vid-hn.dim', null, '소리'))]));
      hMain.replaceChildren(h('div.vid-hrow.main', { title: '장면 줄: 영상의 바탕이에요. 장면을 끌어 순서를, 오른쪽 끝을 끌어 길이를 바꿔요.' }, h('span.vid-hk', null, '▦'), h('span.vid-hn', null, '장면'),
        s.scenes.some(x => x.clip) ? hb(!s.smute, s.smute ? '장면 소리 모두 켜기' : '장면(영상 클립) 소리 모두 끄기', s.smute ? SPKOFF : SPK, () => flip(s, 'smute', s.smute ? '장면 소리 켜기' : '장면 소리 끄기')) : null));
      laneSound(alane, s, aud, xOf);   // 소리 막대에 서서히 구간·꺼 둔 표시·박자 눈금 (vsound.js)
    };
    // 이름표: 누르면 고르고, 두 번 누르면 이름 바꾸기, 얹은 것의 이름표를 위아래로 끌면 앞뒤 순서 (위 줄 = 화면 앞)
    const headDown = (H, e) => {
      const row = e.target.closest('.vid-hrow'); if (!row || e.button !== 0 || !row.dataset.id) return; const s = seqOf(); if (!s) return;
      const k = row.dataset.k, id = row.dataset.id, o = itemOf(s, k, id); if (!o) return;
      if (e.detail === 2) { e.preventDefault(); renameItem(k, o); return; }
      focusItem(k, id, false); if (k !== 'over' || o.lock) return;
      const rowsNow = () => [...H.querySelectorAll('.vid-hrow[data-k="over"]')], i0 = rowsNow().findIndex(r => r.dataset.id === id); let to = i0, moved = false;   // 고르면 이름표를 새로 그려서, 늘 지금 있는 줄로 재요
      const mk = h('div.vid-hmark'); H.append(mk); mk.hidden = true;
      drag(e, ev => { if (!moved && Math.abs(ev.clientY - e.clientY) < 5) return; moved = true; H.classList.add('moving');
        const rows = rowsNow(), ys = rows.map(r => r.getBoundingClientRect()); to = ys.reduce((b, r, j) => (ev.clientY > r.top + r.height / 2 ? j + 1 : b), 0); to = clamp(to, 0, rows.length);
        const ref = rows[Math.min(to, rows.length - 1)], hr = H.getBoundingClientRect(), y = to >= rows.length ? ys[rows.length - 1].bottom : ys[to].top; mk.hidden = false; mk.style.top = (y - hr.top + H.scrollTop - 1) + 'px'; void ref; },
        () => { mk.remove(); H.classList.remove('moving'); if (!moved) return; let d = to > i0 ? to - 1 : to; if (d === i0) return;
          const L = s.overs, n = L.length, from = n - 1 - i0; L.splice(from, 1); L.splice(n - 1 - d, 0, o); commit('레이어 앞뒤 순서'); });
    };
    for (const H of [hTop, hAud]) H.addEventListener('pointerdown', e => headDown(H, e));
    const chipMode = (chip, e) => { const r = chip.getBoundingClientRect(), edge = Math.min(7, r.width / 3); return e.clientX - r.left < edge ? 'l' : r.right - e.clientX < edge ? 'r' : 'm'; };
    // ---- 장면 줄: 장면 폭 = 길이. 누르면 고르고 그 자리로, 끌면 순서, 오른쪽 끝을 끌면 길이 ----
    const pick = (i, e) => { const s = seqOf(), x = s.scenes[i]; V.focus = null; if (e.shiftKey && V.sel.size) { const a = s.scenes.findIndex(y => V.sel.has(y.id)); s.scenes.slice(Math.min(a, i), Math.max(a, i) + 1).forEach(y => V.sel.add(y.id)); } else if (e.ctrlKey || e.metaKey) { if (V.sel.has(x.id)) V.sel.delete(x.id); else V.sel.add(x.id); } else V.sel = new Set([x.id]); };
    const mi = (label, id) => ({ label, keys: keyOf(id), run: () => run(id), disabled: !canRun(cmd(id)) });
    const sceneMenu = (e, x, i) => {
      e.preventDefault(); if (!V.sel.has(x.id) || V.focus) { if (!V.sel.has(x.id)) V.sel = new Set([x.id]); V.focus = null; emit(); }
      const at = clamp(tAt(e), 0, total(seqOf()));
      const L = picks(seqOf()), multi = L.length > 1, gN = grpScenes(seqOf(), x).length;
      showMenu([{ label: '누른 자리에서 나누기', run: () => splitAt(at) }, mi('재생 막대 자리에서 나누기', 'video.split'), ...(x.clip && !multi ? [mi('이 영상 장면을 한 장씩 풀기…', 'video.explode')] : []), ...(x.mediaId && !multi ? [mi('AI 영상으로 바꾸기…', 'video.aiVideo')] : []), ...(bridgePair() ? [mi('앞뒤 장면 잇기… (AI 영상)', 'video.aiBridge')] : []),
        '-', mi('넘김 고르기…', 'video.trans'), ...(x.rig || x.mediaId ? [mi(x.rig ? '캐릭터 움직이기로 고치기…' : '캐릭터 움직이기…', 'video.rig')] : []), ...(x.seq ? [mi('한 장씩 풀기', 'video.explode')] : []), ...(multi ? [mi('한 장면으로 묶기', 'video.bundle')] : []),
        '-', mi('복제', 'video.dup'), mi('앞으로 옮기기', 'video.left'), mi('뒤로 옮기기', 'video.right'),
        '-', mi('모두 고르기', 'video.selectAll'), ...(gN > 1 ? [{ label: `같은 움짤·영상 장면 모두 고르기 (${gN}장)`, run: () => run('video.selectGroup') }] : []),
        ...(multi ? ['-', { head: `고른 장면 ${L.length}개 한꺼번에` }, mi('빠르기 바꾸기…', 'video.speed'), mi('거꾸로', 'video.reverse'), mi('부메랑', 'video.boomerang'), mi('반으로 솎기', 'video.thin'), mi('효과 없이', 'video.plain')] : []),
        mi('AI 중간 장면…', 'video.interp'), '-', { label: '장면 지우기', keys: 'Delete', run: () => run('video.delete') }], e.clientX, e.clientY);
    };
    const paintStrip = () => {
      const s = seqOf();
      if (!s || !s.scenes.length) { strip.replaceChildren(h('p.empty', null, '보관함의 그림이나 영상 파일을 이 줄로 끌어다 놓으면 장면이 돼요.' + (labOn('character') ? ' 캐릭터 작업실에서 만든 움직임도 여기로 보낼 수 있어요.' : ''))); return; }
      const st = startsOf(s), pps = V.pps;
      strip.classList.toggle('item', !!V.focus);   // 자막·글자를 고르고 있으면 장면 테두리는 흐리게
      strip.replaceChildren(h('div.vid-track', { style: `width:${Math.ceil(st[st.length - 1] * pps) + 48}px` }, s.scenes.map((x, i) => { const w = Math.max(2, x.dur * pps), on = V.sel.has(x.id);
        return h('button.vid-scene' + (on ? '.on' : ''), { style: `left:${st[i] * pps}px;width:${w}px`, 'data-i': i, 'aria-pressed': String(on),
          title: `${i + 1}번 장면${x.clip ? `, 영상 '${x.name}'` : x.seq ? `, 움직임 '${x.name || ''}' ${x.seq.length}장${x.loop ? ' (늘이면 되풀이)' : ''}` : ''}, ${x.dur.toFixed(2)}초. 끌어서 순서를, 오른쪽 끝을 끌어서 길이를 바꿔요. 아래 ◇는 넘김이에요.`,
          onclick: e => { if (e.detail) return; pick(i, e); V.t = st[i]; emit(); },   // 키보드(Enter)로 누를 때만. 마우스는 아래 pointerdown이 맡아요
          oncontextmenu: e => sceneMenu(e, x, i) },
          h('img', { src: thumbOf(x), alt: '', draggable: 'false' }), (x.clip || x.seq) && h('span.vid-clipname' + (x.seq ? '.seq' : ''), null, (x.seq ? (x.loop ? '⟳ ' : '▶ ') : '') + (x.name || '움직임')),
          w > 26 && h('span.vid-sn', null, String(i + 1)), w > 84 && !x.clip && h('span.vid-sd', null, x.dur < 1 ? x.dur.toFixed(2) + '초' : x.dur.toFixed(1) + '초')); }),
          // 장면 사이 ◇: 누르면 넘김을 골라요 (넘김이 있으면 감자색). 아주 좁은 장(움짤 한 장 등) 사이는 넘김이 있을 때만
          s.scenes.map((x, i) => { const on = x.fade > 0; if (!i || (!on && (s.scenes[i - 1].dur * pps < 22 || x.dur * pps < 22))) return null;
            return h('button.vid-trm' + (on ? '.on' : ''), { style: `left:${st[i] * pps}px`, 'data-tr': i, 'aria-label': `${i}번과 ${i + 1}번 장면 사이 넘김: ${trWord(x)}`, title: `${i + 1}번 장면으로 넘어갈 때: ${trWord(x)}. 누르면 넘김을 골라요.`, onclick: e => { if (!e.detail) { V.focus = null; V.sel = new Set([x.id]); emit(); transDialog([x.id]); } } }); })),   // 키보드(Enter)로 누를 때. 마우스는 아래 pointerdown이 맡아요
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
      els.forEach((el, i) => { el.style.left = st[i] * V.pps + 'px'; el.style.width = Math.max(2, s.scenes[i].dur * V.pps) + 'px'; }); tr.style.width = Math.ceil(st[st.length - 1] * V.pps) + 48 + 'px';
      strip.querySelectorAll('.vid-trm').forEach(m => { m.style.left = st[+m.dataset.tr] * V.pps + 'px'; }); };
    strip.addEventListener('pointerdown', e => {
      const s = seqOf(); if (!s || e.button !== 0) return;
      const tm = e.target.closest('.vid-trm'); if (tm) { e.preventDefault(); const x = s.scenes[+tm.dataset.tr]; if (!x) return; if (V.playing) play(false); V.focus = null; V.sel = new Set([x.id]); emit(); transDialog([x.id]); return; }   // 장면 사이 ◇: 넘김 고르기
      const el = e.target.closest('.vid-scene'); if (!el) { scrub(e); return; }   // 빈 곳: 그 시각으로 (끌면 따라가요)
      if (V.playing) play(false);
      const ti = edgeOf(el, e);
      if (ti >= 0 && s.scenes[ti]) {   // 경계: 끌어서 앞 장면 길이 바꾸기. 재생 막대 가까이 가면 거기에 붙어요 (Alt를 누르면 안 붙어요)
        const i = ti, x = s.scenes[i], a = startsOf(s)[i], d0 = x.dur, max = maxDur(x);
        if (!V.sel.has(x.id) || V.focus) { if (!V.sel.has(x.id)) V.sel = new Set([x.id]); V.focus = null; emit(); }
        strip.classList.add('trim');
        drag(e, ev => { let d = clamp(d0 + (ev.clientX - e.clientX) / V.pps, 0.02, max); const snap = !ev.altKey && snapOn() && Math.abs(a + d - V.t) * V.pps < 8 && V.t - a >= 0.02 && V.t - a <= max; if (snap) d = V.t - a; x.dur = +d.toFixed(d < 1 ? 3 : 2); relayout(); paintTime(); tip(ev, `${i + 1}번 장면 ${x.dur.toFixed(2)}초${snap ? ' · 재생 막대에 붙음' : ''}`); nudge(ev); },
          () => { strip.classList.remove('trim'); tip(); if (x.dur !== d0) commit('장면 길이'); else emit(); });
        return;
      }
      const i = +el.dataset.i, x = s.scenes[i]; if (!x) return;
      const keep = !e.shiftKey && !e.ctrlKey && !e.metaKey && V.sel.has(x.id) && V.sel.size > 1;   // 여러 개 고른 것 중 하나를 누르면 그대로 두고 같이 끌어요
      if (!keep) pick(i, e); else V.focus = null;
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
    // 둘째 줄 막대: 누르면 고르고, 가운데를 끌면 시각이, 양 끝을 끌면 길이가 바뀌어요. 재생 막대·장면 경계·다른 막대 끝에 붙어요 (Alt를 누르면 안 붙어요)
    // 소리는 왼쪽 끝을 끌면 소리의 시작 자리도 같이 밀려서, 들리는 내용은 제자리에 있어요
    let tap = {};   // 막대를 마지막으로 누른 것 (두 번 누르기)
    // 위 레이어 칸(lane)과 소리 칸(alane)이 같은 방법으로 움직여요
    const bindLane = LN => {
    const laneTip = (ev, text) => { const m = LN.querySelector('.vid-tip'); if (!m) return; m.hidden = !text; if (text) { m.textContent = text; m.style.left = (ev.clientX - LN.getBoundingClientRect().left + LN.scrollLeft + 12) + 'px'; m.style.top = (ev.clientY - LN.getBoundingClientRect().top + LN.scrollTop - 22) + 'px'; } };
    const laneMark = t => { const m = LN.querySelector('.vid-ins'); if (m) { m.hidden = t == null; if (t != null) m.style.left = t * V.pps + 'px'; } };
    LN.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const chip = e.target.closest('.vid-chip'); if (!chip) { scrub(e); return; }
      const s = seqOf(); if (!s) return; const k = chip.dataset.k, id = chip.dataset.id, mode = chipMode(chip, e);
      if (V.playing) play(false);
      focusItem(k, id, false);   // 재생 막대는 그대로 (거기에 붙일 수 있게). 끌지 않고 놓으면 그것이 보이는 때로 가요
      const o = itemOf(s, k, id); if (!o) return;
      if (o.lock) { toast('잠긴 레이어예요. 왼쪽 이름표의 자물쇠를 눌러 풀면 옮길 수 있어요.'); return; }
      const T = total(s), [a0, b0] = spanItem(s, k, o), len = b0 - a0, A = AUD.get(o.id), file = A && A.len ? A.len : 0, from0 = o.from || 0, dur0 = o.dur, span0 = o.span;
      const pts = [V.t, 0, T, ...startsOf(s), ...laneRows(s)[0].filter(it => it.o !== o).flatMap(it => [it.a, it.b])];
      const snap = (t, ev) => { if (ev.altKey || !snapOn()) return null; let best = null, d = 8 / V.pps; for (const p of pts) if (Math.abs(p - t) < d) { d = Math.abs(p - t); best = p; } return best; };
      const r2 = v => Math.round(v * 100) / 100; let moved = false;
      drag(e, ev => {
        const dx = ev.clientX - e.clientX; if (!moved && Math.abs(dx) < 3) return; moved = true;
        const dt = dx / V.pps; let a = a0, b = b0, sn = null;
        if (mode === 'm') {
          const hi = k === 'aud' ? Math.max(0, T - 0.1) : Math.max(0, T - len); let na = clamp(a0 + dt, 0, hi); const s1 = snap(na, ev), s2 = s1 == null ? snap(na + len, ev) : null;
          if (s1 != null) { na = s1; sn = s1; } else if (s2 != null) { na = s2 - len; sn = s2; } a = clamp(na, 0, hi); b = a + len;
        } else if (mode === 'l') {
          const lo = k === 'aud' ? Math.max(0, a0 - from0) : 0; a = clamp(a0 + dt, lo, b0 - 0.1); const s1 = snap(a, ev); if (s1 != null && s1 >= lo && s1 <= b0 - 0.1) { a = s1; sn = s1; }
        } else {
          const hi = k === 'aud' && !o.loop ? (file ? a0 + file - from0 : b0) : Math.max(T, b0); b = clamp(b0 + dt, a0 + 0.1, hi); const s1 = snap(b, ev); if (s1 != null && s1 >= a0 + 0.1 && s1 <= hi) { b = s1; sn = s1; }
        }
        a = r2(a); b = r2(b);
        if (k === 'cap' || k === 'over') { o.t0 = a; o.dur = Math.max(0.1, r2(b - a)); }
        else if (k === 'fx') { o.t0 = a; o.t1 = b >= T - 0.005 ? null : b; }
        else {
          const d = r2(a - a0); o.t0 = a;
          if (mode === 'l') { o.from = Math.max(0, r2(from0 + d)); if (dur0 != null) o.dur = Math.max(0.05, r2(dur0 - d)); if (o.loop && span0 != null) o.span = Math.max(0.1, r2(span0 - d)); }
          else if (mode === 'r') { if (o.loop) { if (b >= T - 0.005) delete o.span; else o.span = r2(b - a); } else o.dur = Math.max(0.05, r2(b - a)); }
        }
        const el = LN.querySelector(`.vid-chip[data-id="${id}"]`); if (el) { el.style.left = xOf(a) + 'px'; el.style.width = Math.max(6, (b - a) * V.pps) + 'px'; }   // 끄는 동안에는 이 막대만 옮겨요 (자막이 수백 개여도 부드럽게)
        laneMark(sn); laneTip(ev, `${KINDS[k]} ${a.toFixed(2)} ~ ${b.toFixed(2)}초${sn != null ? ' · 붙음' : ''}`); draw();
        const r = LN.getBoundingClientRect(); if (ev.clientX > r.right - 30) strip.scrollLeft += 16; else if (ev.clientX < r.left + 30) strip.scrollLeft -= 16;
      }, () => { laneMark(null); laneTip(); if (moved) { tap = {}; commit(`${KINDS[k]} ${mode === 'm' ? '시각' : '길이'}`); return; }
        const twice = tap.id === id && performance.now() - tap.at < 450; tap = { id, at: performance.now() };   // 두 번 누르면 글자를 바로 고쳐 적게 (끌기 때문에 dblclick이 막대에 오지 않아서 직접 세요)
        if (twice && (k === 'cap' || o.text != null)) { wantFocus = o.id; tap = {}; } focusItem(k, id, !twice); });
    });
    LN.addEventListener('pointermove', e => { if (e.buttons) return; const c = e.target.closest && e.target.closest('.vid-chip'); if (c) c.style.cursor = chipMode(c, e) === 'm' ? 'grab' : 'ew-resize'; });
    LN.addEventListener('contextmenu', e => { const c = e.target.closest('.vid-chip'), s = seqOf(); if (!c && s) { e.preventDefault(); const t = Math.max(0, tAt(e)); showMenu([{ label: '재생 막대를 여기로', run: () => seekTo(t) }, { label: '여기에 글자 얹기', run: () => { seekTo(t); run('video.addText'); } }, '-', cmdItemOf('video.open'), cmdItemOf('video.snap')].filter(Boolean), e.clientX, e.clientY); return; }   // 빈 곳: 이 시각에서 할 일
      if (!c || !s) return; e.preventDefault(); focusItem(c.dataset.k, c.dataset.id, false); const o = itemOf(s, c.dataset.k, c.dataset.id); if (o) showMenu(itemMenu(c.dataset.k, o), e.clientX, e.clientY); });
    LN.addEventListener('dragover', e => { e.preventDefault(); const at = dropAt(e), s = seqOf(); laneMark(!s || !s.scenes.length ? null : sndDrag(e) || LN === alane ? dropT(e) : at == null ? total(s) : startsOf(s)[at]); });   // 소리는 놓는 시각, 그 밖은 끼울 장면 경계를 보여 줘요
    LN.addEventListener('dragleave', e => { if (!LN.contains(e.relatedTarget)) laneMark(null); }); LN.addEventListener('drop', e => { laneMark(null); drop(e); });
    };
    bindLane(lane); bindLane(alane);

    // ---- 미리보기에서 바로 고치기: 글자·그림을 끌어 옮기고, 모서리로 크기, 위 동그라미로 돌려요 (Shift = 15°씩). 빈 곳을 끌면 장면 그림을 옮겨요 ----
    const viewAt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height, cv.width / Math.max(1, r.width)]; };
    // 누른 곳에 있는 것: 고른 것의 손잡이 → 자막 → 얹는 것(위에 그린 것부터) → 장면 그림
    const hitView = (s, px, py, u) => {
      const w = cv.width, hh = cv.height, G = selGeo(s, w, hh);
      if (G && G.k !== 'scene' && !(G.o && G.o.lock)) { const how = handleAt(G, px, py, u); if (how) return { ...G, how }; }
      for (const c of [...(s.capOff ? [] : s.caps || [])].reverse()) { if (c.lock || V.t < c.t0 || V.t >= c.t0 + c.dur || !String(c.text || '').trim()) continue; const g = { ...capGeo(c, w, hh), m: 4 * u, fixed: true }; if (handleAt(g, px, py, u)) return { ...g, k: 'cap', o: c, how: 'move' }; }
      for (const o of [...(s.overs || [])].reverse()) { if (o.hide || o.lock || V.t < o.t0 || V.t >= o.t0 + o.dur) continue; const g = overGeo(s, o, V.t, w, hh); if (g && handleAt({ ...g, m: 4 * u, fixed: true }, px, py, u)) return { ...g, m: 4 * u, k: 'over', o, how: 'move' }; }
      if (G && G.k === 'scene') return { ...G, how: handleAt(G, px, py, u) || 'move' };
      const n = sceneNow(s); if (!n) return null; const b = scenePic(n.x, n.lt / n.x.dur);
      return { ...(b ? sceneGeo(n.x, b, w, hh, n.lt / n.x.dur) : { cx: w / 2, cy: hh / 2 }), k: 'scene', o: n.x, lt: n.lt, m: 0, how: 'move', fresh: true };   // 아직 고르지 않은 장면: 누르면 골라요
    };
    // 휠로 바꾼 크기는 굴리기를 멈춘 뒤 한 번만 기록해요. 그사이 되돌렸으면(작업이 통째로 바뀜) 기록하지 않아요 (다시 하기 목록이 지워지지 않게)
    let wheelT = 0; const later = label => { clearTimeout(wheelT); const P0 = state.project; wheelT = setTimeout(() => { if (state.project === P0) commit(label); }, 400); };
    cv.addEventListener('pointerdown', e => {
      const s = seqOf(); if (!s || !s.scenes.length || e.button !== 0) return;
      if (V.playing) play(false);
      const n = activeCamera(s);
      if (n) {
        e.preventDefault();
        const [px, py, u] = viewAt(e), c = cameraAt(n.x.mvCam, n.lt / n.x.dur);
        const angle = -c.roll * DEG, view = { c: Math.cos(angle), s: Math.sin(angle), k: 150 / (150 - c.z) };
        let q;
        drag(e, ev => {
          const [mx, my] = viewAt(ev); if (!q && Math.hypot(mx - px, my - py) < 2 * u) return;
          const [dx, dy] = worldDelta(view, mx - px, my - py);
          q = q || editPoint(n, s);
          q.x = +clamp(c.x - dx * 150 / cv.width, -50, 50).toFixed(3);
          q.y = +clamp(c.y - dy * 150 / cv.height, -50, 50).toFixed(3);
          draw();
        }, () => { if (q) commit('MV 카메라 이동'); });
        return;
      }
      const [px, py, u] = viewAt(e), H = hitView(s, px, py, u); if (!H) return; e.preventDefault();
      const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur();   // 막은 누르기 때문에 초점이 보관함 등에 남지 않게 (그 뒤 Delete는 여기서 고른 것 몫이에요)
      if (H.k === 'scene') { if (V.focus || !V.sel.has(H.o.id)) { V.focus = null; if (!V.sel.has(H.o.id)) V.sel = new Set([H.o.id]); emit(); } }
      else if (!V.focus || V.focus.id !== H.o.id) focusItem(H.k, H.o.id, false);
      const w = cv.width, hh = cv.height, d0 = Math.max(1, Math.hypot(px - H.cx, py - H.cy)), a0 = Math.atan2(py - H.cy, px - H.cx), far = ev => { const [qx, qy] = viewAt(ev); return Math.hypot(qx - px, qy - py) >= 3 * u; };
      let moved = false; const turn = (ev, r0) => { const [qx, qy] = viewAt(ev); return snapAng(r0 + (Math.atan2(qy - H.cy, qx - H.cx) - a0) / DEG, ev); }, grow = ev => { const [qx, qy] = viewAt(ev); return Math.hypot(qx - H.cx, qy - H.cy) / d0; };
      if (H.k === 'cap') {   // 자막: 끄는 대로 옮겨요. 가로 가운데와 처음 자리(아래·가운데·위)에 붙고, Alt를 누르면 안 붙어요
        const c = H.o, x0 = c.x, y0 = c.y, [sx, sy] = viewAt(e), gx = H.cx, gy = H.cy, L0 = capLay(c, w, hh);
        const homes = [hh - L0.size * 1.2 - (L0.lines.length - 1) * L0.lh / 2, hh / 2, L0.size * 1.2 + (L0.lines.length - 1) * L0.lh / 2];   // 아래·가운데·위에 놓였을 때의 가운데 높이
        drag(e, ev => {
          if (!moved && !far(ev)) return; moved = true; const [qx, qy] = viewAt(ev), near = 8 * u;
          let nx = gx + qx - sx, ny = gy + qy - sy;
          if (!ev.altKey) { if (Math.abs(nx - w / 2) < near) nx = w / 2; for (const y of homes) if (Math.abs(ny - y) < near) ny = y; }
          c.x = +clamp(nx / w * 100, -20, 120).toFixed(2); c.y = +clamp(ny / hh * 100, -20, 120).toFixed(2);
          if (c.x === 50) delete c.x;
          draw();
        }, () => { if (moved && (c.x !== x0 || c.y !== y0)) commit('자막 옮기기'); });
      } else if (H.k === 'over') {
        const o = H.o, lt = clamp(V.t - o.t0, 0, o.dur), K = keysOf(o), sk = o.text != null ? 'fs' : 'size', at = (k, d) => valAt(o[k] ?? d, K, lt, k), P0 = { x: at('x', 50), y: at('y', 50), rot: at('rot', 0), sz: at(sk, sk === 'fs' ? 8 : 30) };
        drag(e, ev => {
          if (!moved && !far(ev)) return; moved = true; let v;
          if (H.how === 'rot') v = { rot: turn(ev, P0.rot) };
          else if (H.how === 'scale') v = { [sk]: +clamp(P0.sz * grow(ev), 0.5, sk === 'fs' ? 100 : 400).toFixed(2) };
          else { const [qx, qy] = viewAt(ev), [dx, dy] = worldDelta(H.view, qx - px, qy - py); let nx = P0.x + dx / w * 100, ny = P0.y + dy / hh * 100; if (!ev.altKey) { if (Math.abs(nx - 50) < 1.2) nx = 50; if (Math.abs(ny - 50) < 1.2) ny = 50; } v = { x: +clamp(nx, -50, 150).toFixed(2), y: +clamp(ny, -50, 150).toFixed(2) }; }   // 가운데에 붙어요
          putPose(o, lt, v, {}, overDefs(o)); draw();
        }, () => { if (moved) commit(H.how === 'rot' ? '얹는 것 돌리기' : H.how === 'scale' ? '얹는 것 크기' : '얹는 것 옮기기'); });
      } else {   // 장면 그림: 여러 장면을 골랐으면 (움직임 점이 없는 것들은) 같이 움직여요
        const x = H.o, lt = H.lt ?? 0, P0 = poseOf(x, lt), others = V.sel.has(x.id) && V.sel.size > 1 ? s.scenes.filter(y => y !== x && V.sel.has(y.id) && !(y.keys && y.keys.length)).map(y => [y, sceneBase(y)]) : [];
        drag(e, ev => {
          if (!moved && !far(ev)) return; moved = true; let v;
          if (H.how === 'rot') { v = { rot: turn(ev, P0.rot) }; others.forEach(([y, B]) => { y.rot = +(B.rot + v.rot - P0.rot).toFixed(1); }); }
          else if (H.how === 'scale') { const f = grow(ev); v = { zoom: +clamp(P0.zoom * f, 5, 2000).toFixed(2) }; others.forEach(([y, B]) => { y.zoom = +clamp(B.zoom * f, 5, 2000).toFixed(2); }); }
          else { const [qx, qy] = viewAt(ev), [dx, dy] = worldDelta(H.view, qx - px, qy - py); let nx = P0.x + dx / w * 100, ny = P0.y + dy / hh * 100; if (!ev.altKey) { if (Math.abs(nx) < 1.2) nx = 0; if (Math.abs(ny) < 1.2) ny = 0; } v = { x: +clamp(nx, -200, 200).toFixed(2), y: +clamp(ny, -200, 200).toFixed(2) }; others.forEach(([y, B]) => { y.px = +(B.x + v.x - P0.x).toFixed(2); y.py = +(B.y + v.y - P0.y).toFixed(2); }); }
          putPose(x, lt, v, SCENE_NAMES, SCENE_DEFS); draw();
        }, () => { if (moved) commit(H.how === 'rot' ? '그림 돌리기' : H.how === 'scale' ? '그림 크기' : '그림 옮기기'); });
      }
    });
    cv.addEventListener('pointermove', e => { if (e.buttons) return; const s = seqOf(); if (!s || !s.scenes.length || V.playing) { cv.style.cursor = ''; return; } const [px, py, u] = viewAt(e), H = hitView(s, px, py, u); cv.style.cursor = activeCamera(s) ? 'grab' : !H || H.fresh ? '' : H.how === 'rot' ? 'grab' : H.how === 'scale' ? 'nwse-resize' : H.k === 'cap' ? 'ns-resize' : 'move'; });
    // 휠: 고른 글자·그림 위에서 굴리면 크기, 고른 장면 그림 위에서 굴리면 확대
    cv.addEventListener('wheel', e => {
      const s = seqOf(); if (!s || !s.scenes.length || V.playing) return;
      const n = activeCamera(s);
      if (n) {
        e.preventDefault(); const q = editPoint(n, s), step = clamp(e.deltaY / 50, -5, 5);
        if (e.shiftKey) q.roll = +clamp(q.roll - step, -180, 180).toFixed(2);
        else q.z = +clamp(q.z - step, -40, 45).toFixed(2);
        draw(); later('MV 카메라 거리·회전'); return;
      }
      const [px, py, u] = viewAt(e), H = hitView(s, px, py, u); if (!H) return;
      const f = Math.pow(1.1, -e.deltaY / 100);
      if (H.k === 'over' && V.focus && V.focus.id === H.o.id) { e.preventDefault(); const o = H.o, lt = clamp(V.t - o.t0, 0, o.dur), k = o.text != null ? 'fs' : 'size'; putPose(o, lt, { [k]: +clamp(valAt(o[k] ?? (k === 'fs' ? 8 : 30), keysOf(o), lt, k) * f, 0.5, k === 'fs' ? 100 : 400).toFixed(2) }, {}, overDefs(o)); draw(); later('얹는 것 크기'); }
      else if (H.k === 'scene' && !V.focus && V.sel.has(H.o.id)) { e.preventDefault(); const x = H.o, lt = H.lt ?? 0; putPose(x, lt, { zoom: +clamp(poseOf(x, lt).zoom * f, 5, 2000).toFixed(2) }, SCENE_NAMES, SCENE_DEFS); draw(); later('그림 크기'); }
    }, { passive: false });
    cv.addEventListener('dblclick', () => { const s = seqOf(), o = focusOf(s); if (o && (V.focus.k === 'cap' || (V.focus.k === 'over' && o.text != null))) { const t = side.querySelector(`[data-k="${o.id}"]`); if (t) { t.focus(); t.select(); } } });
    cv.addEventListener('contextmenu', e => {
      const s = seqOf(); if (!s || !s.scenes.length) return; e.preventDefault(); if (V.playing) play(false);
      const [px, py, u] = viewAt(e), H = hitView(s, px, py, u);
      if (H && H.k !== 'scene') { focusItem(H.k, H.o.id, false); showMenu(itemMenu(H.k, H.o), e.clientX, e.clientY); return; }
      if (H) { V.focus = null; if (!V.sel.has(H.o.id)) V.sel = new Set([H.o.id]); emit(); }
      const xp = +clamp(px / cv.width * 100, 0, 100).toFixed(1), yp = +clamp(py / cv.height * 100, 0, 100).toFixed(1);
      showMenu([{ label: '여기에 글자 얹기', keys: 'T', run: () => addTextOver({ x: xp, y: yp }) }, mi('꾸민 글자 얹기…', 'video.addStyled'), mi('이모지 얹기…', 'video.addEmoji'), mi('지금 시각에 자막 넣기', 'video.addCap'), '-', mi('그림 가운데로', 'video.picCenter'), mi('그림 원래대로', 'video.picReset'), mi('이 그림 자리를 모든 장면에', 'video.picAll')], e.clientX, e.clientY);
    });
    // 휠: Ctrl과 함께면 확대·축소, 그냥 굴리면 옆으로 넘겨요
    const wheel = e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomTo(V.pps * Math.pow(1.0015, -e.deltaY), e.clientX); } else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); strip.scrollLeft += e.deltaY; } };
    for (const x of [strip, lane, alane, ruler]) x.addEventListener('wheel', wheel, { passive: false });

    // ---- 오른쪽 칸: 영상·장면·자막·얹는 것·효과·소리 설정 ----
    // 적는 중인 칸은 다시 그리지 않아요 (저장·AI 작업 알림이 와도 초점과 한글 조합이 그대로). 바뀐 것이 있을 때만 다시 그리고, 초점은 같은 칸에 돌려줘요
    let sig = '', sigOf = null, typed = null, pending = false, force = false;
    const fieldOf = a => (a && a !== side && side.contains(a) && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(a.tagName) ? a : null);
    const labelOf = x => x && (x.getAttribute('aria-label') || x.textContent);
    side.addEventListener('input', e => { typed = e.target; }, true);
    side.addEventListener('change', () => { typed = null; force = true; }, true);
    side.addEventListener('focusout', () => setTimeout(() => { if (pending) paintSide(); }));
    side.addEventListener('keydown', e => { if (e.key === 'Escape' && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); e.stopPropagation(); e.target.blur(); } });   // Esc = 다 적었어요
    let lastFocus = '';
    const paintSide = () => {
      const s = seqOf(), now = JSON.stringify([s, [...V.sel], V.focus, picked.size, state.project.media.length, (state.project.fonts || []).length, (settings.get('localFonts') || []).length, myLooks().map(L => L.id), myMotions().map(m => m.id + m.rev + m.name), (state.project.pages || []).length, state.project.canvases.length]);
      if (!force && !pending && !wantFocus && now === sig && s === sigOf) return;
      const f = fieldOf(document.activeElement);
      if (f && f === typed) { pending = true; return; }   // 칸을 떠나면(focusout) 다시 그려요
      pending = false; force = false; typed = null; sig = now; sigOf = s;
      const all = f ? [...side.querySelectorAll('input, textarea, select, button')] : [], at = all.indexOf(f), lab = labelOf(f), fk = JSON.stringify([V.focus, [...V.sel]]), same = fk === lastFocus, top = same ? side.scrollTop : 0;   // 다른 것을 고르면 맨 위부터 보여요
      let range = null; try { if (f && typeof f.selectionStart === 'number') range = [f.selectionStart, f.selectionEnd]; } catch (_) { /* 고르기 범위가 없는 칸 */ }
      side.replaceChildren(...sideKids(s)); side.scrollTop = top; lastFocus = fk;
      if (wantFocus) { const g = side.querySelector(`[data-k="${wantFocus}"]`); wantFocus = null; if (g) { g.focus(); if (g.select) g.select(); return; } }
      if (!f || !same) return;
      const now2 = [...side.querySelectorAll('input, textarea, select, button')], g = labelOf(now2[at]) === lab ? now2[at] : now2.find(x => labelOf(x) === lab);
      if (g) { g.focus({ preventScroll: true }); if (range) try { g.setSelectionRange(range[0], range[1]); } catch (_) { /* 숫자 칸 */ } }
    };
    // ---- 칸 만드는 작은 도구 ----
    const num = (label, val, step, min, on, unit, aria) => { const i = h('input.num', { type: 'number', value: val, step, min, 'aria-label': aria || label, onchange: () => { const v = parseFloat(i.value); if (!isNaN(v)) on(v); else emit(); } }); return h('label.field', null, label && h('span.field-name.w', null, label), i, unit && h('span.field-unit', null, unit)); };
    const pickOne = (label, val, opts, on) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: e => on(e.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: String(val ?? '') === String(v) }, t))));
    const tick = (label, val, on, title) => h('label.check', { title }, h('input', { type: 'checkbox', checked: !!val, 'aria-label': label, onchange: e => on(e.target.checked) }), label);
    const paint = (label, val, on) => h('label.field', null, h('span.field-name', null, label), h('input', { type: 'color', value: val, 'aria-label': label, onchange: e => on(e.target.value) }));
    const btn = (label, on, title, dis) => h('button.btn.small', { onclick: on, title, disabled: !!dis }, label);
    const cbtn = (label, id) => { const c = cmd(id), k = keyOf(id); if (!c) return null; return btn(label, () => run(id), c ? c.title + (k ? ` (${k})` : '') : '', !canRun(c)); };
    // 접는 칸: 열고 닫은 것을 기억해요 (다시 그려도 그대로)
    const fold = (key, title, kids, open) => { const d = h('details.sec-fold.vid-fold', { open: V.open.has(key) ? V.open.get(key) : open }, h('summary', { onclick: () => setTimeout(() => V.open.set(key, d.open)) }, title), ...kids); return d; };   // 사람이 열고 닫은 것만 기억해요
    const PU = { num, pickOne, tick, btn, cbtn, fold, paint, draw };   // vpic.js의 칸들이 쓰는 도구
    const fontSel = (o, what) => { const loc = settings.get('localFonts') || [], pf = state.project.fonts || [], cur = o.font || '', known = !cur || FONTS.some(f => f[0] === cur) || loc.some(n => `"${n}"` === cur) || pf.some(f => `"${f.name}"` === cur) || isMyFont(cur);
      return h('label.field', null, h('span.field-name.w', null, '글꼴'), h('select.text', { 'aria-label': '글꼴', onchange: e => { const v = e.target.value; if (v === STORE_OPT) { e.target.value = cur; openFontStore(fam => { o.font = fam; commit(what + ' 글꼴'); }); return; } if (v === '\u0000file') { e.target.value = cur; addFontFile(fam => { o.font = fam; commit(what + ' 글꼴'); }); return; } if (v === '\u0000load') { e.target.value = cur; loadLocalFonts(); return; } if (v) o.font = v; else delete o.font; commit(what + ' 글꼴'); } },
        FONTS.map(([v, t]) => h('option', { value: v, selected: cur === v }, t)), pf.length ? h('optgroup', { label: '이 작업에 넣은 글꼴' }, pf.map(f => h('option', { value: `"${f.name}"`, selected: cur === `"${f.name}"` }, f.name))) : null,
        ...myFontGroups(cur), known ? null : h('option', { value: cur, selected: true }, cur.replace(/"/g, '').split(',')[0]), loc.length ? h('optgroup', { label: '내 컴퓨터 글꼴' }, loc.map(n => h('option', { value: `"${n}"`, selected: cur === `"${n}"` }, n))) : null,
        storeOption(), h('option', { value: '\u0000file' }, '글꼴 파일 넣기… (TTF·OTF·WOFF)'), h('option', { value: '\u0000load' }, loc.length ? '컴퓨터 글꼴 다시 불러오기…' : '내 컴퓨터 글꼴 불러오기…'))); };
    // 움직임 점 목록: 점마다 시각, 값, 이어지는 방식. '지금 시각에 점 넣기'는 그때의 모습을 그대로 점으로 남겨요
    // fields = [이름, 이름표, 최소, 최대, 기본, 단위], now = 장면(얹는 것) 안에서의 지금 시각, base(k) = 점이 없을 때의 값, prep = 점을 넣기 전에 할 일
    const keyRows = (o, fields, what, now, base, prep) => {
      if (o.to && !o.keys) { o.keys = [{ t: o.dur, ...o.to }]; delete o.to; }
      const K = o.keys || [], kk = keysOf(o), pct = k => k === 'opacity', shown = (k, v) => (pct(k) ? Math.round(v * 100) : +(+v).toFixed(1)), stored = (k, v) => (pct(k) ? v / 100 : v);
      return [...[...K].sort((a, b) => a.t - b.t).map(q => { const out = q.t < -1e-6 || q.t > o.dur + 1e-6; return h('div.key' + (out ? '.out' : ''), out ? { title: '장면을 나눌 때 움직임이 끊기지 않게 장면 밖에 남긴 점이에요. 지우면 움직임이 달라져요.' } : null,
        h('div.field-row', null, num('때', +q.t.toFixed(2), 0.1, 0.05, v => { q.t = clamp(v, 0.05, o.dur); commit(what + ' 움직임 점'); }, '초'), h('button.icon-btn', { title: '이 점 지우기', 'aria-label': `${q.t.toFixed(2)}초 점 지우기`, onclick: () => { o.keys = o.keys.filter(z => z !== q); if (!o.keys.length) delete o.keys; commit(what + ' 움직임 점 지우기'); } }, icon('trash'))),
        h('div.field-row.k3', null, fields.map(([k, label, min, max, , unit]) => num(label, shown(k, q[k] ?? valAt(base(k), kk, q.t, k)), 1, min, v => { q[k] = stored(k, clamp(v, min, max)); commit(what + ' 움직임 점'); }, unit))),
        pickOne('이어지는 방식', q.e || '', EASES, v => { if (v) q.e = v; else delete q.e; commit(what + ' 움직임 점'); })); }),
        h('button.btn.small', { title: '지금 재생 막대가 있는 시각에, 그때의 모습 그대로 점을 넣어요. 그다음 값을 바꾸거나 미리 보기에서 끌면 그 시각에 그 모습이 돼요.', onclick: () => { if (prep) prep(); const t = +clamp(now(), 0.05, o.dur).toFixed(2), k2 = keysOf(o), q = { t }; fields.forEach(([k]) => { q[k] = +valAt(base(k), k2, t, k).toFixed(3); }); o.keys = [...(o.keys || []).filter(z => Math.abs(z.t - t) > 0.01), q]; commit(what + ' 움직임 점 넣기'); } }, '지금 시각에 움직임 점 넣기')];
    };
    // 시작·길이 (지금부터·지금까지·끝까지)
    const timeRows = (s, o, what) => [h('div.field-row', null, num('시작', +(o.t0 || 0).toFixed(2), 0.1, 0, v => { o.t0 = Math.max(0, v); commit(what + ' 시작'); }, '초'), num('길이', +o.dur.toFixed(2), 0.1, 0.1, v => { o.dur = Math.max(0.1, v); commit(what + ' 길이'); }, '초')),
      h('div.btn-row', null, btn('지금부터', () => { o.t0 = +V.t.toFixed(2); commit(what + ' 시작'); }, '재생 막대가 있는 시각부터 나오게 해요'), btn('지금까지', () => { if (V.t > o.t0 + 0.1) { o.dur = +(V.t - o.t0).toFixed(2); commit(what + ' 길이'); } else toast('재생 막대를 시작보다 뒤에 두고 눌러 주세요.'); }, '재생 막대가 있는 시각에 끝나게 해요'), btn('끝까지', () => { o.dur = Math.max(0.1, +(total(s) - o.t0).toFixed(2)); commit(what + ' 길이'); }, '영상 끝까지 나오게 해요'))];
    // ---- 영상 ----
    const seqRows = s => [
      // 크기: 흔한 크기, 첫 장면 비율(긴 쪽 N), 직접 넣기 (8.x처럼). 한 번 바꿔도 첫 장면 비율로 돌아갈 수 있어요
      h('label.field', null, h('span.field-name.w', null, '크기'), h('select.text', { 'aria-label': '영상 크기', onchange: e => { const v = e.target.value, fd = firstDims(s);
        if (v === 'custom') { e.target.value = '-1'; sizeDialog(s); return; }
        const [w, hh] = v[0] === 'f' && fd ? [even(fd[0] * +v.slice(1) / Math.max(...fd)), even(fd[1] * +v.slice(1) / Math.max(...fd))] : SIZES[+v] || [s.w, s.h];
        if (w !== s.w || hh !== s.h) { s.w = w; s.h = hh; commit('영상 크기'); } else emit(); } },
        [h('option', { value: -1, selected: true }, `${s.w} × ${s.h}`), firstDims(s) ? h('optgroup', { label: '첫 장면 비율' }, [720, 1080, 1440, 1920].map(n => h('option', { value: 'f' + n }, `첫 장면 비율 · 긴 쪽 ${n}`))) : null,
          h('optgroup', { label: '흔한 크기' }, SIZES.map(([w, hh, t], i) => h('option', { value: i }, `${t} (${w} × ${hh})`))), h('option', { value: 'custom' }, '직접 넣기…')])),
      h('label.field', null, h('span.field-name.w', null, '빠르기'), h('select.text', { 'aria-label': '초당 장 수', onchange: e => { s.fps = +e.target.value; commit('초당 장 수'); } }, [...new Set([...FPS, s.fps])].sort((a, b) => a - b).map(f => h('option', { value: f, selected: s.fps === f }, `초당 ${f}장`)))),
      h('label.field', null, h('span.field-name.w', null, '바탕'), h('input', { type: 'color', value: s.bg || '#000000', 'aria-label': '바탕색', onchange: e => { s.bg = e.target.value; commit('바탕색'); } })),
      masterRow(s, { num }),   // 전체 소리 크기 (vsound.js)
      h('label.field', null, h('span.field-name.w', null, '새 장면 넘김'), h('button.btn.small.vid-trbtn', { 'aria-label': '새 장면 넘김', title: '새로 넣는 장면에 들어갈 넘김이에요 (움짤·영상의 장 사이는 빼요)', onclick: () => transDialog([]) }, (n => n.k === 'none' ? '바로 넘기기' : `${trName(n.k)} ${n.d}초`)(ntrOf(s))))];
    // ---- 여러 장면 한꺼번에 (8.x처럼): 빠르기 · 거꾸로 · 부메랑 · 반으로 솎기 · 효과 없이 · AI 중간 장면 ----
    const batchRows = (s, L) => { const tot = L.reduce((a, x) => a + x.dur, 0), gN = grpScenes(s, L[0]).length;
      return [h('p.panel-note', null, `모두 ${tot.toFixed(2)}초. Shift+클릭으로 범위, Ctrl+클릭으로 하나씩 더 골라요 (Ctrl+A는 모두).`),
        h('div.vid-brow', null, h('span.field-name', null, '빠르기'), h('div.btn-row', null, SPEEDS.map(([v, t]) => btn(t, () => speedScenes(v), v < 1 ? `${v}배 느리게: 장면마다 길어져요 (서로 다른 길이는 비율대로)` : `${v}배 빠르게: 장면마다 짧아져요 (서로 다른 길이는 비율대로)`)))),
        h('div.btn-row', null, cbtn('거꾸로', 'video.reverse'), cbtn('부메랑', 'video.boomerang'), cbtn('반으로 솎기', 'video.thin'), cbtn('효과 없이', 'video.plain'), cbtn('한 장면으로 묶기', 'video.bundle')),
        h('div.vid-brow', null, h('span.field-name', null, 'AI 중간'), h('div.btn-row', null, [2, 4, 8].map(m => btn(`${m}배`, () => interpDialog(m, 'pick'), `고른 장면 사이마다 AI가 ${m - 1}장씩 그려 넣어요. 다음 창에서 '느리게'(슬로모션)도 골라요.`)))),
        gN > L.length ? btn(`같은 움짤 장면 모두 고르기 (${gN}장)`, () => run('video.selectGroup'), '이 장면들과 같은 움짤·영상에서 나온 장면을 모두 골라요') : null];
    };
    // 장면 하나: 같은 움짤·영상에서 나온 장면이 더 있으면 한 번에 고르는 단추
    const grpRow = (s, x) => { const n = x ? grpScenes(s, x).length : 0; return n > 1 ? [h('div.btn-row', null, btn(`같은 움짤 장면 모두 고르기 (${n}장)`, () => run('video.selectGroup'), '같은 움짤·영상에서 나온 장면을 모두 골라 빠르기·거꾸로·솎기를 한꺼번에 해요'))] : []; };
    // ---- 장면 (여러 개를 고르면 한꺼번에) ----
    const SCENE_KF = [['zoom', '확대', 5, 2000, 100, '%'], ['x', '가로 밀기', -200, 200, 0, '%'], ['y', '세로 밀기', -200, 200, 0, '%'], ['rot', '회전', -360, 360, 0, '°']];
    const scenePanel = (s, one, many) => { const x0 = many[0], all = (fn, label) => { many.forEach(fn); commit(label); };
      return [
        h('h3.sec', null, many.length > 1 ? `장면 ${many.length}개` : `${s.scenes.indexOf(one) + 1}번 장면`),
        ...(many.length > 1 ? batchRows(s, many) : grpRow(s, one)),
        num(many.length > 1 ? '한 장 길이' : '길이', +(one ? one.dur : x0.dur).toFixed(3), 0.1, 0.02, v => all(x => { x.dur = clamp(v, 0.02, maxDur(x)); }, '장면 길이'), '초'),
        one && one.clip ? h('div.field-row', null, num('시작', +(one.from || 0).toFixed(2), 0.1, 0, v => { one.from = +clamp(v, 0, Math.max(0, (one.cd || 36000) - 0.05)).toFixed(3); one.dur = Math.min(one.dur, +((one.cd || 36000) - one.from).toFixed(3)); commit('영상 시작 자리'); }, '초'), num('소리', Math.round((one.vol ?? 1) * 100), 5, 0, v => { one.vol = clamp(v, 0, 200) / 100; commit('영상 소리 크기'); }, '%')) : null,
        ...sceneSoundRows(s, one, many, { num, tick, btn }),   // 이 장면 소리 끄기 (vsound.js)
        one && one.clip ? h('p.panel-note', null, `영상 '${one.name}' (전체 ${(one.cd || 0).toFixed(1)}초). '시작'은 영상의 몇 초부터 쓸지예요. Ctrl+B로 지금 시각에서 나눌 수 있어요.`) : null,
        // 움직임 장면: 어디서부터 쓸지, 길게 늘이면 되풀이할지
        ...(one && one.seq ? [h('div.field-row', null, num('시작', +(one.from || 0).toFixed(2), 0.1, 0, v => { one.from = +clamp(v, 0, Math.max(0, seqLen(one) - 0.02)).toFixed(3); one.dur = Math.min(one.dur, maxDur(one)); commit('움직임 시작 자리'); }, '초'),
            tick('늘이면 되풀이', one.loop, v => { if (v) one.loop = true; else { delete one.loop; one.dur = +Math.min(one.dur, maxDur(one)).toFixed(3); } commit('움직임 되풀이'); }, '장면을 움직임보다 길게 늘이면 처음부터 다시 움직여요')),
          h('p.panel-note', null, `움직임 '${one.name || ''}' (${one.seq.length}장, 한 번에 ${seqLen(one).toFixed(2)}초). 장면 끝을 끌어 길이를 바꿔요. 장 그림은 보관함에 쌓이지 않아요.`),
          h('div.btn-row', null, btn('한 번 길이로', () => { one.dur = +Math.max(0.02, seqLen(one) - (one.from || 0)).toFixed(3); commit('장면 길이'); }, '움직임이 한 번 끝나는 길이로 맞춰요'), cbtn('한 장씩 풀기', 'video.explode'))] : []),
        pickOne('맞춤', x0.fit, [['contain', '다 보이게'], ['cover', '꽉 채우게']], v => all(x => { x.fit = v; }, '장면 맞춤')),
        pickOne('화면 움직임', x0.move || '', MOVES, v => all(x => { if (v) x.move = v; else delete x.move; }, '화면 움직임')),
        x0.move ? num('움직이는 정도', x0.moveAmt ?? 12, 1, 1, v => all(x => { x.moveAmt = clamp(v, 1, 60); }, '움직이는 정도'), '%') : null,
        one ? mvSceneRows(PU, s, one) : null,
        one ? cameraPanel(PU, s, one) : null,
        ...speedRows(PU, s, one, many),
        ...colorRows(PU, s, one, many),
        // 넘김: 앞 장면에서 이 장면으로 넘어오는 모양 (누르면 움직이는 미리보기로 골라요)
        h('h3.sec', null, '넘김'),
        h('button.btn.small.vid-trbtn', { onclick: () => transDialog(many.map(x => x.id)), title: '앞 장면에서 이 장면으로 넘어오는 모양을 움직이는 미리 보기로 골라요. 장면 줄의 ◇를 눌러도 돼요.' }, many.length > 1 && many.some(x => trWord(x) !== trWord(x0)) ? '여러 가지 · 바꾸기…' : trWord(x0) + ' · 바꾸기…'),
        num('넘김 길이', +(x0.fade || 0).toFixed(2), 0.1, 0, v => all(x => { if (v > 0) x.fade = +clamp(v, 0.05, 10).toFixed(3); else { delete x.fade; delete x.trans; } }, '넘김 길이'), '초'),
        one && s.scenes[0] === one ? h('p.panel-note', null, '첫 장면은 앞 장면이 없어서 넘김이 보이지 않아요.') : null,
        h('div.btn-row', null, cbtn('모든 장면 사이에 같게', 'video.transAll'), cbtn('넘김 없애기', 'video.transNone')),
        // 그림 자리: 미리보기에서 끌어도 돼요
        h('h3.sec', null, '그림 자리'),
        h('div.field-row', null, num('가로', +(x0.px ?? 0).toFixed(1), 1, -200, v => all(x => { x.px = clamp(v, -200, 200); }, '그림 자리'), '%'), num('세로', +(x0.py ?? 0).toFixed(1), 1, -200, v => all(x => { x.py = clamp(v, -200, 200); }, '그림 자리'), '%')),
        h('div.field-row', null, num('크기', +(x0.zoom ?? 100).toFixed(1), 5, 5, v => all(x => { x.zoom = clamp(v, 5, 2000); }, '그림 크기'), '%'), num('회전', +(x0.rot ?? 0).toFixed(1), 1, -360, v => all(x => { x.rot = clamp(v, -360, 360); }, '그림 돌리기'), '°')),
        h('div.field-row', null, num('진하기', Math.round((x0.op ?? 1) * 100), 5, 0, v => all(x => { if (v >= 100) delete x.op; else x.op = clamp(v, 0, 100) / 100; }, '그림 진하기'), '%'), tick('좌우 뒤집기', x0.flip, v => all(x => { if (v) x.flip = true; else delete x.flip; }, '좌우 뒤집기'))),
        h('div.btn-row', null, cbtn('가운데로', 'video.picCenter'), cbtn('원래대로', 'video.picReset'), cbtn('모든 장면에 같게', 'video.picAll')),
        h('p.panel-note', null, '미리 보기에서 그림을 끌면 옮겨지고, 모서리를 끌거나 휠을 돌리면 크기, 위쪽 동그라미로 돌려요(Shift를 누르면 15°씩).'),
        ...(one ? [h('h3.sec', null, '움직임 점'), h('p.panel-note', null, '점이 있으면 위의 화면 움직임 대신 점대로 움직여요. 점을 넣은 뒤 미리 보기에서 그림을 끌어도 그 시각의 점이 바뀌어요.'), ...keyRows(one, SCENE_KF, '장면', () => V.t - startOf(s, one.id), k => sceneBase(one)[k], () => movesToKeys(one))] : []),
        h('div.btn-row', null, btn('AI 중간 장면 넣기…', () => run('video.interp'), '고른 장면과 다음 장면 사이에 AI가 중간 장면을 그려 넣어 부드럽게 이어요 (2·4·8배, 느리게)'), one && one.clip ? cbtn('한 장씩 풀기…', 'video.explode') : null,
          one && (one.rig || one.mediaId) ? btn(one.rig ? '캐릭터 움직이기로 고치기…' : '캐릭터 움직이기…', () => run('video.rig'), one.rig ? '만들었던 움직임을 이어서 고쳐요. 다 고치면 이 장면이 바뀌어요.' : '이 장면 그림에 뼈대를 넣어 움직이고, 만든 움직임으로 이 장면을 바꿔요') : null,
          one && one.mediaId ? btn('AI 영상으로…', () => run('video.aiVideo'), '이 장면 그림을 첫 장면으로 제미나이가 짧은 영상을 만들고, 다 되면 이 장면을 그 영상으로 바꿔요') : null),
        h('div.btn-row', null, h('button.icon-btn', { title: '앞으로 옮기기', 'aria-label': '앞으로 옮기기', onclick: () => run('video.left') }, icon('up')), h('button.icon-btn', { title: '뒤로 옮기기', 'aria-label': '뒤로 옮기기', onclick: () => run('video.right') }, icon('down')), h('span.grow'), h('button.icon-btn', { title: '장면 지우기 (Delete)', 'aria-label': '장면 지우기', onclick: () => run('video.delete') }, icon('trash')))];
    };
    // ---- 고른 것 하나 ----
    const anim = (o, label, key, list) => h('div.field-row.anim', null, h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: e => { if (e.target.value) { o[key] = { n: e.target.value, d: (o[key] && o[key].d) || (key === 'aloop' ? 1.2 : 0.6) }; keepInProject(e.target.value); } else delete o[key]; commit('얹는 것 움직임'); } }, [h('option', { value: '' }, '없음'), ...list.map(n => h('option', { value: n, selected: !!o[key] && o[key].n === n }, fxLib().AN_KO[n] || n)), ...myAnimOpts(o, key)])), o[key] ? num('', o[key].d, 0.1, 0.1, v => { o[key].d = clamp(v, 0.1, 20); commit('얹는 것 움직임 길이'); }, '초', `${label} 걸리는 시간`) : null);
    const capPanel = (s, c) => [
      h('textarea.text.area', { rows: 2, 'aria-label': '자막', 'data-k': c.id, value: c.text, oninput: e => { c.text = e.target.value; draw(); }, onchange: () => commit('자막 고치기') }),
      ...timeRows(s, c, '자막'),
      h('div.field-row', null, pickOne('자리', c.y != null ? 'free' : c.pos || 'bottom', [...(c.y != null ? [['free', '끌어 옮긴 자리']] : []), ['bottom', '아래'], ['middle', '가운데'], ['top', '위']], v => { if (v === 'free') return; c.pos = v; delete c.x; delete c.y; commit('자막 자리'); }), num('크기', c.size || 5, 0.5, 1, v => { c.size = clamp(v, 1, 30); commit('자막 크기'); }, '%')),
      fontSel(c, '자막'),
      h('div.field-row', null, paint('글자', c.color || '#ffffff', v => { c.color = v; commit('자막 색'); }), paint('테두리', c.sc || '#000000', v => { c.sc = v; commit('자막 테두리 색'); })),
      h('div.field-row', null, num('굵기', c.sw ?? (c.box ? 0 : 16), 1, 0, v => { c.sw = clamp(v, 0, 40); commit('자막 테두리 굵기'); }, '%'), tick('뒤에 상자', c.box, v => { if (v) c.box = true; else delete c.box; commit('자막 상자'); }, '글자 뒤에 반투명 검은 상자를 깔아요')),
      h('p.panel-note', null, '크기는 영상 높이에 견준 %예요. 미리 보기에서 자막을 끌면 원하는 곳으로 옮겨져요(가운데와 아래·위 자리에 붙고, Alt를 누르면 안 붙어요). 자리 단추를 누르면 그 자리로 돌아가요.')];
    const overPanel = (s, o) => { const T = o.text != null, m = !T && (o.clip ? { name: o.name || '영상' } : state.project.media.find(x => x.id === o.mediaId)), what = T ? '글자' : o.clip ? '얹는 영상' : '얹는 그림';
      return [
        T ? h('textarea.text.area', { rows: 2, 'aria-label': '얹는 글자', 'data-k': o.id, value: o.text, oninput: e => { o.text = e.target.value; draw(); }, onchange: e => { o.text = e.target.value; commit('얹는 글자'); } }) : h('p.clip-text', { title: m ? m.name : '' }, m ? m.name : '지워진 그림'),
        T ? fold('pre', `빠른 꾸미기 ${TPRE.length}가지`, [h('div.vid-pre', null, TPRE.map(([n, P]) => btn(n, () => { applyPre(o, P); commit('빠른 꾸미기'); showOver(o); }, '모양과 움직임을 한 번에 바꾸고 한 번 재생해 보여 줘요'))), h('div.btn-row', null, deckBtn(btn, 'look'))], false) : null,
        T ? fold('mine', myLooks().length ? `내 꾸밈 ${myLooks().length}가지` : '내 꾸밈', [h('div.vid-pre', null, myLooks().map(L => h('span.btn-row', { oncontextmenu: e => { e.preventDefault(); showMenu([{ label: '입히기', run: () => { wearLook(o, L); commit('내 꾸밈 입히기'); showOver(o); } }, { label: '파일로 내보내기…', run: () => lookExport(L) }, { label: '꾸밈 파일 불러오기…', run: () => lookImport() }, '-', { label: '지우기', run: () => dropLook(L) }], e.clientX, e.clientY); } }, btn([lookChip(L), L.name], () => { wearLook(o, L); commit('내 꾸밈 입히기'); showOver(o); }, `'${L.name}' 꾸밈(색·테두리·후광·상자·움직임·글꼴)을 입히고 한 번 재생해 보여 줘요. 우클릭하면 파일로 내보내기`),
          h('button.icon-btn', { title: `'${L.name}' 꾸밈 지우기`, 'aria-label': `${L.name} 꾸밈 지우기`, onclick: () => dropLook(L) }, icon('trash'))))),
          h('div.btn-row', null, cbtn('지금 모양 저장…', 'video.saveLook'), cbtn('꾸밈 파일 불러오기…', 'video.lookImport'), deckBtn(btn, 'mine')), h('p.panel-note', null, '이 글자의 꾸밈을 이 컴퓨터에 저장해 두고 다른 글자·다른 작업에서 다시 써요. 글·크기·자리는 그대로 둬요. 꾸밈을 우클릭하면 파일로 내보내요.'),
          myMotions().length ? [h('h3.sec', null, `내 움직임 ${myMotions().length}가지`), h('div.vid-pre', null, myMotions().map(m => h('span.btn-row', null, h('span', { style: 'font-size:calc(12px*var(--fs,1));padding:0 4px', title: `${MKINDS[m.kind]} 목록에 있어요` }, `${m.name} · ${MKINDS[m.kind]}`), h('button.icon-btn', { title: `'${m.name}' 이름 바꾸기`, 'aria-label': `${m.name} 움직임 이름 바꾸기`, onclick: () => motionRename(m), style: 'font-size:calc(11px*var(--fs,1));width:auto;padding:0 5px' }, '이름'), h('button.icon-btn', { title: `'${m.name}' 움직임 지우기`, 'aria-label': `${m.name} 움직임 지우기`, onclick: () => motionDrop(m) }, icon('trash')))))] : null], false) : null,
        !o.clip ? beatRows(PU,s,o) : null,
        T ? mvTextRows(PU,s,o) : null,
        T ? fontSel(o, '글자') : null,
        h('div.field-row', null, T ? num('글자 크기', +(o.fs ?? 8).toFixed(2), 0.5, 0.5, v => { o.fs = clamp(v, 0.5, 100); commit('글자 크기'); }, '%') : num('크기', o.size ?? 30, 1, 1, v => { o.size = clamp(v, 1, 400); commit('얹는 그림 크기'); }, '%'), num('진하기', Math.round((o.opacity ?? 1) * 100), 5, 0, v => { o.opacity = clamp(v, 0, 100) / 100; commit(what + ' 진하기'); }, '%')),
        T ? h('div.field-row', null, paint('색', o.color || '#ffffff', v => { o.color = v; commit('글자 색'); }), tick('굵게', o.mvWeight ? o.mvWeight >= 700 : o.bold !== false, v => { delete o.mvWeight; if (v) delete o.bold; else o.bold = false; commit('글자 굵기'); })) : null,
        T ? h('div.field-row', null, paint('테두리', o.sc || '#000000', v => { o.sc = v; commit('테두리 색'); }), num('굵기', o.sw ?? 12, 1, 0, v => { o.sw = clamp(v, 0, 40); commit('테두리 굵기'); }, '%')) : null,
        T ? h('div.field-row', null, paint('후광', o.glowColor || '#ffe25c', v => { o.glowColor = v; if (!o.glow) o.glow = 30; commit('후광'); }), num('번짐', o.glow || 0, 5, 0, v => { if (v > 0) o.glow = clamp(v, 0, 150); else delete o.glow; commit('후광'); }, '%')) : null,
        T ? h('div.field-row', null, tick('뒤에 상자', o.box, v => { if (v) o.box = true; else delete o.box; commit('글자 상자'); }), o.box ? paint('상자', o.boxColor || '#000000', v => { o.boxColor = v; commit('글자 상자'); }) : h('span')) : null,
        T && o.box ? num('상자 진하기', o.boxA ?? 60, 5, 0, v => { o.boxA = clamp(v, 0, 100); commit('글자 상자'); }, '%') : null,
        T ? h('p.panel-note', null, '글자 크기는 영상 짧은 쪽에 견준 글자 높이 %예요. 글자 수가 늘어도 크기는 그대로예요.') : null,
        pickOne('카메라 깊이', planeOf(o), PLANES, v => { o.mvPlane = +v; commit('카메라 깊이'); }),
        ...overRows(PU, s, o),
        h('h3.sec', null, '자리'),
        h('div.field-row', null, num('가로', +(o.x ?? 50).toFixed(1), 1, -50, v => { o.x = clamp(v, -50, 150); commit(what + ' 자리'); }, '%'), num('세로', +(o.y ?? 50).toFixed(1), 1, -50, v => { o.y = clamp(v, -50, 150); commit(what + ' 자리'); }, '%')),
        h('div.field-row', null, num('회전', +(o.rot || 0).toFixed(1), 1, -360, v => { if (v) o.rot = clamp(v, -360, 360); else delete o.rot; commit(what + ' 돌리기'); }, '°'), !T ? tick('좌우 뒤집기', o.flip, v => { if (v) o.flip = true; else delete o.flip; commit('좌우 뒤집기'); }) : h('span')),
        h('div.btn-row', null, [['위', 15], ['가운데', 50], ['아래', 85]].map(([n, y]) => btn(n, () => { o.x = 50; o.y = y; commit(what + ' 자리'); }, `가로 가운데, 화면 ${n}에 놓아요`))),
        h('p.panel-note', null, '미리 보기에서 끌어 옮기고, 모서리를 끌거나 휠로 크기, 위쪽 동그라미로 돌려요. 보이는 동안은 화살표 키로 조금씩(Shift와 함께면 크게) 옮겨요.'),
        h('h3.sec', null, '움직임'),
        ...(T ? [pickOne('글자마다', o.per || '', PER, v => { if (v) o.per = v; else delete o.per; commit('글자 움직임'); }), o.per ? num('글자 사이', o.gap ?? 0.07, 0.01, 0, v => { o.gap = clamp(v, 0, 2); commit('글자 사이 시간'); }, '초') : null, pickOne('글자 효과', o.tfx || '', TFX, v => { if (v) o.tfx = v; else delete o.tfx; commit('글자 효과'); })] : []),
        anim(o, '나타날 때', 'ain', fxLib().AN_IN), anim(o, '있는 동안', 'aloop', fxLib().AN_LOOP), anim(o, '사라질 때', 'aout', fxLib().AN_OUT),
        T ? h('div.btn-row', null, btn('영상에서 따오기…', () => run('video.motionClone'), 'MV 같은 영상 속 자막의 움직임을 재서 내 움직임으로 만들어요')) : null,
        h('h3.sec', null, '시간'), ...timeRows(s, o, what),
        h('h3.sec', null, '움직임 점'),
        ...keyRows(o, [['x', '가로', -50, 150, 50, '%'], ['y', '세로', -50, 150, 50, '%'], T ? ['fs', '글자 크기', 0.5, 100, 8, '%'] : ['size', '크기', 1, 400, 30, '%'], ['opacity', '진하기', 0, 100, 1, '%'], ['rot', '회전', -360, 360, 0, '°']], what, () => V.t - o.t0, k => o[k] ?? overDefs(o)[k])];
    };
    // 효과: 시간, 양·크기·빠르기·세기·색, 되풀이(번쩍·줌 펀치·색 반전). 카메라 화면은 이름·시작 시간·날짜·격자·레터박스 (8.x처럼)
    const txt = (label, val, on, ph) => h('label.field', null, h('span.field-name.w', null, label), h('input.text', { type: 'text', value: val ?? '', placeholder: ph || '', 'aria-label': label, spellcheck: 'false', onchange: e => on(e.target.value) }));
    const fxPanel = (s, f) => { const K = fxLib().FXK[f.kind] || [f.kind, f.kind, 's'], T = total(s), g2 = K[2], tk = f.kind.slice(4), many = g2 === 'p' || f.kind === 'focus' || f.kind === 'speed';
      return [
        h('div.field-row', null, num('시작', +(f.t0 || 0).toFixed(2), 0.1, 0, v => { f.t0 = Math.max(0, v); commit('효과 시작'); }, '초'), num('끝', f.t1 == null ? +T.toFixed(2) : +f.t1.toFixed(2), 0.1, 0, v => { f.t1 = v >= T - 0.01 ? null : Math.max((f.t0 || 0) + 0.1, v); commit('효과 끝'); }, '초')),
        h('div.btn-row', null, btn('지금부터', () => { f.t0 = +V.t.toFixed(2); if (f.t1 != null && f.t1 <= f.t0) f.t1 = null; commit('효과 시작'); }), btn('지금까지', () => { if (V.t > (f.t0 || 0) + 0.1) { f.t1 = +V.t.toFixed(2); commit('효과 끝'); } }), btn('끝까지', () => { f.t1 = null; commit('효과 끝'); })),
        ...(g2 === 'c' ? [
          tk !== 'letterbox' && tk !== 'film' ? paint('글자색', f.color || '#ffffff', v => { f.color = v; commit('효과 색'); }) : null,
          ['rec', 'cctv', 'vhs', 'film'].includes(tk) ? txt('이름', f.txt, v => { f.txt = v; commit('카메라 이름'); }, 'REC') : null,
          ['vf', 'rec', 'cctv', 'vhs', 'phone'].includes(tk) ? txt('시작 시간', f.time, v => { f.time = /^\d{1,2}:\d{2}(:\d{2})?$/.test(v.trim()) ? v.trim() : '00:00:00'; commit('카메라 시간'); }, '00:00:00') : null,
          ['rec', 'cctv', 'vhs'].includes(tk) ? h('div.field-row', { style: 'grid-template-columns: minmax(0, 1fr) auto' }, txt('날짜', f.date, v => { f.date = v; commit('카메라 날짜'); }, '2026.11.30'), btn('오늘', () => { f.date = today(); commit('카메라 날짜'); }, '오늘 날짜로 바꿔요')) : null,
          tk === 'vf' ? tick('3분할 격자', f.grid, v => { f.grid = v; commit('뷰파인더 격자'); }) : null,
          pickOne('레터박스', String(f.lb ?? '0'), LB, v => { f.lb = v; commit('레터박스'); }),
          tk !== 'letterbox' ? num('시간 빠르기', Math.round((f.speed ?? 1) * 100), 10, 10, v => { f.speed = clamp(v, 10, 1000) / 100; commit('효과 빠르기'); }, '%') : null,
          h('p.panel-note', null, '녹화 점이 깜빡이고 시간이 흘러가요. 이름·날짜·시작 시간을 바꿔 장면마다 다른 화면을 만들어요.')] : [
          h('div.field-row', null, many ? num('양', f.n ?? 50, 5, 1, v => { f.n = clamp(v, 1, f.kind === 'rain' ? 400 : 600); commit('효과 양'); }, '') : num('세기', Math.round((f.amt ?? 1) * 100), 10, 0, v => { f.amt = clamp(v, 0, 400) / 100; commit('효과 세기'); }, '%'), num('빠르기', Math.round((f.speed ?? 1) * 100), 10, 10, v => { f.speed = clamp(v, 10, 500) / 100; commit('효과 빠르기'); }, '%')),
          g2 === 'p' ? num('크기', Math.round((f.size ?? 1) * 100), 10, 30, v => { f.size = clamp(v, 30, 400) / 100; commit('효과 크기'); }, '%') : many ? num('세기', Math.round((f.amt ?? 1) * 100), 10, 0, v => { f.amt = clamp(v, 0, 400) / 100; commit('효과 세기'); }, '%') : null,
          FX_COL.has(f.kind) ? h('div.field-row', null, paint('색', f.color || '#ffffff', v => { f.color = v; commit('효과 색'); }), f.kind === 'confetti' ? btn(f.color ? '여러 색으로' : '여러 색이에요', () => { f.color = ''; commit('효과 색'); }, '색종이를 여러 색으로 날려요', !f.color) : h('span')) : null,
          ['flash', 'invert', 'zoom'].includes(f.kind) ? num('되풀이', f.every || 0, 0.1, 0, v => { f.every = clamp(v, 0, 10); if (f.every > 0 && f.t1 != null && f.t1 - (f.t0 || 0) < f.every * 2) f.t1 = null; commit('효과 되풀이'); }, '초마다') : null,
          ['flash', 'invert', 'zoom'].includes(f.kind) ? h('p.panel-note', null, '0이면 한 번만 해요. 초를 적으면 그 간격으로 되풀이해요 (끝까지).') : null])];
    };
    const audPanel = (s, a) => { const T = total(s), o = AUD.get(a.id);
      return [
        h('p.clip-text', { title: a.name }, a.name), waveBox(a),
        h('div.field-row', null, num('시작', +(a.t0 || 0).toFixed(2), 0.1, 0, v => { a.t0 = Math.max(0, v); commit('소리 시작'); }, '초', '영상의 몇 초부터 나올지 (초)'), num('크기', Math.round((a.vol ?? 1) * 100), 5, 0, v => { a.vol = clamp(v, 0, 200) / 100; commit('소리 크기'); }, '%')),
        h('div.field-row', null, num('점점 크게', a.fin || 0, 0.1, 0, v => { a.fin = clamp(v, 0, 30); commit('소리 서서히'); }, '초'), num('점점 작게', a.fout || 0, 0.1, 0, v => { a.fout = clamp(v, 0, 30); commit('소리 서서히'); }, '초')),
        tick('소리가 짧으면 되풀이', a.loop, v => { if (v) a.loop = true; else { delete a.loop; delete a.span; } commit('소리 되풀이'); }, '밝은 부분을 처음부터 다시 이어 붙여 정한 길이(정하지 않으면 영상 끝)까지 채워요'),
        a.loop ? num('깔리는 길이', +(a.span ?? Math.max(0.1, T - (a.t0 || 0))).toFixed(2), 0.5, 0.1, v => { if (v >= T - (a.t0 || 0) - 0.01) delete a.span; else a.span = clamp(v, 0.1, 36000); commit('소리 되풀이 길이'); }, '초') : null,
        ...soundRows(s, a, { num, tick, btn }),   // 이 소리 끄기·박자 찾기·자동 자막 (vsound.js)
        h('div.btn-row', null, btn('지금 시각부터 나오게', () => { a.t0 = +V.t.toFixed(2); commit('소리 시작'); }), cbtn('전체 길이에 깔기', 'video.audFit')),
        h('p.panel-note', null, `${o && o.len ? `파일 길이 ${o.len.toFixed(1)}초. ` : ''}아래 줄의 소리 막대를 끌면 시작이, 양 끝을 끌면 길이가 바뀌어요. 소리는 MP4로 내보낼 때만 들어가요. 여러 개를 넣으면 겹쳐서 나와요.`)];
    };
    const itemPanel = (s, k, o) => [
      h('div.vid-fhead', null, h('button.btn.small', { title: '고른 것을 풀고 장면·영상 설정으로 돌아가요 (Esc)', onclick: () => { V.focus = null; emit(); } }, '‹ 돌아가기'), h('b.clip-text', null, `${kindName(k, o)}: ${nameOf(k, o)}`)),
      ...(k === 'cap' ? capPanel(s, o) : k === 'over' ? overPanel(s, o) : k === 'fx' ? fxPanel(s, o) : audPanel(s, o)),
      (k === 'over' && o.text != null) || k === 'cap' ? h('div.btn-row', null, btn('이 글자를 AI 더빙…', () => dubThis(o), '이 대사를 더빙 창으로 보내요. 만든 목소리는 이 글자가 나오는 때에 맞춰 소리 줄에 넣을 수 있어요.')) : null,
      h('div.btn-row', null, btn('이 부분 재생', playItem, '이것이 나오는 부분만 한 번 재생해요'), cbtn('복제', 'video.dupItem'), k === 'over' ? [btn('맨 위로', () => zItem(true), '다른 얹는 것보다 위에 그려요'), btn('맨 아래로', () => zItem(false), '다른 얹는 것보다 아래에 그려요')] : null,
        h('span.grow'), h('button.icon-btn', { title: '지우기 (Delete)', 'aria-label': `${kindName(k, o)} 지우기`, onclick: delItem }, icon('trash')))];
    // ---- 넣기: 어디를 고르고 있어도 늘 아래에 있어요 ----
    const addPanel = s => [h('h3.sec', null, '넣기'),
      h('div.btn-row', null, cbtn('지금 시각에 자막 넣기', 'video.addCap'), cbtn('글자 얹기', 'video.addText'), cbtn('꾸민 글자', 'video.addStyled'), cbtn('이모지 얹기', 'video.addEmoji'),
        h('button.btn.small', { disabled: !picked.size || !s.scenes.length, title: picked.size ? '보관함에서 고른 그림을 지금 시각에 장면 위에 얹어요' : '보관함에서 얹을 그림을 먼저 골라 주세요', onclick: () => run('video.addOver') }, '고른 그림 얹기')),
      h('div.btn-row', null, cbtn('영상 얹기… (영상 위에 영상)', 'video.addOverClip')),
      // 효과: 자주 쓰는 빠른 묶음 몇 개는 바로, 나머지는 창에서 그림 단추로 골라요
      h('div.btn-row', null, cbtn('효과 넣기…', 'video.addFx'), ...[0, 3, 5].map(i => btn(FX_PRE[i][0], () => addFxPre(i), `빠른 묶음: ${FX_PRE[i][1].map(([k]) => (fxLib().FXK[k] || [0, k])[1]).join(' + ')}. 지금 시각부터 넣고 한 번 재생해요`, !s.scenes.length))),
      h('div.btn-row', null, cbtn('소리 파일 넣기', 'video.audio'), cbtn('AI 더빙…', 'ai.dub'), cbtn('장면마다 자막', 'video.capsPerScene'), cbtn('SRT 불러오기', 'video.srtIn'), cbtn('SRT로 저장', 'video.srtOut')),
      h('div.btn-row', null, cbtn('파일 넣기…', 'video.open'), cbtn('컷 페이지를 장면으로…', 'video.fromCut'), cbtn('그림판을 장면으로', 'video.fromImage'))];
    // ---- 넣은 것 모두: 한 줄씩, 누르면 골라요 ----
    const allList = (s, open) => { const [items] = laneRows(s); if (!items.length) return [];
      const rows = [...items].sort((p, q) => p.a - q.a).map(({ k, o, a }) => h('button.vid-item' + (V.focus && V.focus.id === o.id ? '.on' : ''), { onclick: () => focusItem(k, o.id), title: '누르면 골라서 오른쪽 칸에 보여요' }, h('span.vid-ik.' + k, null, kindName(k, o)), h('span.vid-in', null, nameOf(k, o)), h('span.vid-it', null, a.toFixed(1) + '초')));
      return [fold('all', `넣은 것 ${items.length}개 (자막·글자·효과·소리)`, [h('div.vid-items', null, rows)], open)];
    };
    const sideKids = s => {
      if (!s) return [h('p.empty', null, '장면을 넣으면 영상 설정이 여기 보여요.')];
      const f = focusOf(s), many = s.scenes.filter(x => V.sel.has(x.id)), one = many.length === 1 ? many[0] : null;
      if (f && V.focus.k === 'over') upText(f, s);   // 예전 작업의 글자 크기를 새 기준으로 (보이는 크기는 그대로)
      const head = f ? itemPanel(s, V.focus.k, f) : many.length ? scenePanel(s, one, many) : [h('h3.sec', null, '영상'), ...seqRows(s), !s.scenes.length ? null : h('p.panel-note', null, '아래 줄에서 장면을 누르면 길이와 그림 자리를, 둘째 줄의 막대나 미리 보기의 글자를 누르면 그것만 고칠 수 있어요. Shift나 Ctrl로 장면을 여러 개 골라요.')];
      return [...head, ...addPanel(s), ...allList(s, !f && !many.length), ...(f || many.length ? [fold('seq', `영상 설정 · ${s.w} × ${s.h} · 초당 ${s.fps}장`, seqRows(s), false)] : [])].filter(Boolean);
    };
    const update = () => {
      const s = seqOf();
      if (s) { [...V.sel].forEach(id => { if (!s.scenes.some(x => x.id === id)) V.sel.delete(id); }); V.t = clamp(V.t, 0, Math.max(0, total(s) - 0.0001)); }
      if (V.focus && !focusOf(s)) V.focus = null;   // 지웠거나 되돌려서 없어진 것
      paintBar(); paintLane(); paintStrip();
      // 오른쪽 칸을 고치던 중이면(Tab으로 다음 칸으로 가는 중 등) 초점이 다 옮겨 간 뒤에 그려요
      const f = fieldOf(document.activeElement); if (force || (f && f.tagName !== 'BUTTON')) setTimeout(paintSide); else paintSide();
      paintTime(follow ? 'near' : undefined); follow = false; draw();
    };
    loadProjectFonts();   // 이 작업에 넣은 글꼴 파일을 올려 둬요 (컷 작업실을 열지 않았어도)
    update();
    return { update, destroy: () => { play(false); ro.disconnect(); cv = null; wrap = null; UI = null; } };
  },
  status() { const s = seqOf(); return s ? [`${s.w} × ${s.h}`, `초당 ${s.fps}장`, `장면 ${s.scenes.length}개`] : []; },
  hint: () => '장면과 둘째 줄 막대는 끌어 옮기고 끝을 끌어 길이를 바꿔요. 미리 보기의 글자·그림도 끌어 옮기고 모서리로 크기, 동그라미로 돌려요. ←·→ 한 장씩, 내보내기는 Ctrl+E예요.',
};

// 영상 파일 → 클립 하나. 움짤(GIF·WebP)만 장면들로 풀어요. frames = true면 영상도 구간을 골라 한 장씩 풀어요 (움짤처럼 장면마다 손볼 때)
function importClip(frames) { const inp = h('input', { type: 'file', accept: frames === true ? 'video/*' : 'video/*,.mkv,.mov,.m4v,image/gif,image/webp' }); inp.onchange = () => { if (inp.files[0]) clipToScenes(inp.files[0], frames === true, insAt()).then(n => { if (n) showMade(); }); }; inp.click(); }   // 넣는 자리는 Ctrl+O와 같아요 (고른 장면 뒤나 재생 막대 자리)
// 영상 파일을 통째로 장면 하나(클립)로 넣어요. 소리도 같이 따라와요
// o = { at(넣을 자리), after(이 장면 바로 뒤에: 앞뒤 장면 잇기), drop(이 장면을 바꿔 넣기: AI 영상으로 바꾼 장면 등), label }. 넣은 장면 수를 돌려줘요
export async function addClip(f, o = {}) {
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
    if (fresh) { firstSize(s, W, H); s.fps = 30; }
    const x = { id: uid('s'), clip: id, name: f.name, from: 0, dur: D, cd: D, vw: W, vh: H, fit: 'contain', thumb: tc.toDataURL('image/jpeg', 0.7) };
    const j = o.drop ? s.scenes.findIndex(y => y.id === o.drop) : -1, ai = o.after ? s.scenes.findIndex(y => y.id === o.after) : -1; if (ai >= 0) o = { ...o, at: ai + 1 };
    if (j >= 0) { const y = s.scenes[j]; if (y.fade > 0) setTr(x, y.trans || '', y.fade); s.scenes.splice(j, 1, x); }   // 바꿔 넣으면 넘김은 그대로
    else { newTr(s, [x]); s.scenes.splice(o.at == null ? s.scenes.length : clamp(o.at, 0, s.scenes.length), 0, x); noFirst(s, [x]); }
    V.sel = new Set([x.id]); V.focus = null; clipOf(id); commit(o.label || '영상 넣기');
    b.done(j >= 0 ? `장면을 영상 '${f.name}' 파일로 바꿨어요 (${D.toFixed(1)}초).` : `영상 '${f.name}' 파일을 클립 하나로 넣었어요 (${D.toFixed(1)}초).`); return 1;
  } catch (e) { b.done(e.message || '영상을 넣지 못했어요.', 'err'); return 0; }
  finally { URL.revokeObjectURL(url); }
}
// 영상은 클립 하나로, 움짤 파일(GIF·WebP)은 장면들로 넣어요. frames = true면 영상도 구간·초당 장 수를 물어본 뒤 장면들로 풀어요
export async function clipToScenes(f, frames, at) {
  if (at === undefined) at = insAt();   // 자리를 안 정했으면 고른 장면 바로 뒤에 (AI 영상 보내기·종류별로 불러오기도 다른 길과 같게)
  const anim = /^image\//.test(f.type) || /\.(gif|webp)$/i.test(f.name), gif = /gif/i.test(f.type) || /\.gif$/i.test(f.name), name = f.name.replace(/\.[a-z0-9]+$/i, '');
  if (!anim) return frames ? framesFromVideo(f, name, undefined, { at }) : addClip(f, { at });
  const b = busy('파일에서 장면을 꺼내는 중이에요.');
  try {   // 움짤: 장마다 머무는 시간을 그대로 지켜요 (마지막 장 1초 멈춤 같은 맛이 살아요)
    if (!window.ImageDecoder) throw new Error('이 브라우저는 움짤 파일을 장면으로 풀 수 없어요');
    const dec = new ImageDecoder({ data: await f.arrayBuffer(), type: f.type || (gif ? 'image/gif' : 'image/webp') }); await dec.tracks.ready; try { await dec.completed; } catch (_) { /* 끝까지 못 읽어도 읽은 데까지 써요 */ }
    const all = dec.tracks.selectedTrack ? dec.tracks.selectedTrack.frameCount : 1;
    if (all < 2) { dec.close(); b.done(); return addStill(f, at); }   // 한 장뿐이면 보통 그림처럼 넣어요
    const n = Math.min(FRAMES_MAX, all), durs = [];
    const got = await framesIn(n, async i => { const r = await dec.decode({ frameIndex: i }), c = grabFrame(r.image, r.image.displayWidth, r.image.displayHeight, 1280); durs.push(frameDur(r.image.duration, gif)); r.image.close(); b.set(`파일에서 장면을 꺼내는 중이에요. ${i + 1} / ${n}`); return c; }, durs, name, null, { at });
    dec.close();
    b.done(`장면 ${got}개를 넣었어요. 넣은 장면은 골라 둬서 빠르기·거꾸로·솎기를 바로 할 수 있어요. 한 칸으로 다루려면 '한 장면으로 묶기'를 눌러요.` + (all > n ? ` 장이 너무 많아서 뒤의 ${all - n}장은 넣지 않았어요.` : '')); return got;
  } catch (e) { b.done(e.message || '파일을 읽지 못했어요.', 'err'); return 0; }
}
// 한 장을 긴 쪽 max까지 줄여 캔버스로 (max = 0이면 그대로)
function grabFrame(src, w, hh, max, c) {
  const k = max ? Math.min(1, max / Math.max(w, hh)) : 1, W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(hh * k));
  if (!c || c.width !== W || c.height !== H) { c = document.createElement('canvas'); c.width = W; c.height = H; }
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.clearRect(0, 0, W, H); g.drawImage(src, 0, 0, W, H); return c;
}
const FRAMES_MAX = 900, ASK_FPS = [6, 8, 10, 12, 15, 20, 24, 25, 30, 50, 60];   // 한 번에 풀 수 있는 장 수 (8.x처럼), 고를 수 있는 초당 장 수
// 오래 걸리는 일의 진행 창: 멈추기를 누를 수 있고, 도는 동안 되돌리기를 쉬어요
function progressBox(title, text) {
  let stop = false; const free = hold(), msg = h('p.dlg-text', null, text), bar = h('progress', { max: 100, value: 0, style: 'width:100%', 'aria-label': title + ' 진행' });
  const d = dialog({ title, dismiss: false, body: h('div', null, msg, bar), buttons: [{ label: '멈추기', run: () => { stop = true; msg.textContent = '멈추는 중이에요.'; return false; } }] });
  return { set: (p, t) => { if (stop) return; bar.value = Math.round(p * 100); if (t) msg.textContent = t; }, stopped: () => stop, close: () => { free(); d.close(); } };
}
// 영상을 한 장씩 풀기 전에 물어봐요 (8.x처럼): 쓸 구간(시작·끝, 위 영상에서 멈춘 '지금 자리'), 초당 장 수, 크기(긴 쪽), 몇 장이 되는지
// pre = { start, end } (클립 장면을 풀 때 그 장면이 쓰던 구간). 돌려주는 것 = { start, end, fps, max } 또는 null(취소)
function framesAsk(v, name, pre = {}) {
  return new Promise(res => {
    const D = v.duration, W = v.videoWidth, H = v.videoHeight, big = Math.max(W, H), s = seqOf(), used = !!(s && s.scenes.length), r2 = x => +(+x).toFixed(2);
    const F = { start: clamp(pre.start || 0, 0, D), end: 0, fps: used ? ASK_FPS.reduce((b, f) => (Math.abs(f - s.fps) < Math.abs(b - s.fps) ? f : b)) : 24, max: big > 1080 ? 1080 : 0 }; F.end = pre.end ? clamp(pre.end, F.start, D) : Math.min(D, F.start + FRAMES_MAX / F.fps);
    const note = h('p.panel-note', { 'aria-live': 'polite' }), count = () => Math.round(Math.max(0, F.end - F.start) * F.fps);
    const upd = () => { const n = count(); note.textContent = F.end - F.start < 0.05 ? '끝을 시작보다 뒤로 해 주세요.' : n > FRAMES_MAX ? `${n}장이 돼요. 한 번에 ${FRAMES_MAX}장까지라 앞에서부터 ${FRAMES_MAX}장(${(FRAMES_MAX / F.fps).toFixed(1)}초)만 넣어요. 끝을 당기거나 초당 장 수를 낮춰 보세요.` : `${Math.max(1, n)}장이 장면으로 들어가요 (${(F.end - F.start).toFixed(2)}초).`; };
    const timeRow = (label, k) => { const i = h('input.num', { type: 'number', min: 0, max: r2(D), step: 0.05, value: r2(F[k]), 'aria-label': `${label} (초)`, oninput: e => { F[k] = clamp(+e.target.value || 0, 0, D); upd(); } });
      return h('div.vid-trow', null, h('label.field', null, h('span.field-name.w', null, label), i, h('span.field-unit', null, '초')), h('button.btn.small', { title: '위 영상을 멈춘 자리를 넣어요', onclick: () => { F[k] = r2(v.currentTime); i.value = F[k]; upd(); } }, '지금 자리'), h('button.btn.small', { title: '위 영상을 이 자리로 옮겨 보여 줘요', onclick: () => { v.pause(); v.currentTime = F[k]; } }, '보기')); };
    v.controls = true; v.muted = false; v.className = 'vid-ask-v'; v.currentTime = F.start;
    let out = null;
    dialog({ title: '영상을 한 장씩 장면으로', wide: true, onClose: () => { v.pause(); res(out); }, body: h('div.vid-ask', null,
      h('p.dlg-text', null, `'${name}' · ${W} × ${H} · ${D.toFixed(2)}초. 쓸 구간과 초당 장 수를 골라 주세요. 위 영상을 틀다가 멈추고 '지금 자리'를 눌러도 돼요.`),
      v, timeRow('시작', 'start'), timeRow('끝', 'end'),
      h('div.field-row', null,
        h('label.field', null, h('span.field-name.w', null, '초당 장 수'), h('select.text', { 'aria-label': '초당 장 수', onchange: e => { F.fps = +e.target.value; upd(); } }, ASK_FPS.map(f => h('option', { value: f, selected: f === F.fps }, `${f}장${used && f === s.fps ? ' (지금 영상과 같게)' : ''}`)))),
        h('label.field', null, h('span.field-name.w', null, '크기'), h('select.text', { 'aria-label': '크기 (긴 쪽)', onchange: e => { F.max = +e.target.value; } }, [[0, `원래 크기 (긴 쪽 ${big})`], ...[2160, 1440, 1080, 800, 640, 480, 360].filter(x => x < big).map(x => [x, `긴 쪽 ${x}`])].map(([x, t]) => h('option', { value: x, selected: x === F.max }, t))))),
      note, h('p.panel-note', null, '풀어 낸 장은 보관함에 따로 쌓이지 않아요. 영상을 그대로 쓰려면 \'영상·움짤 파일 불러오기\'로 클립 하나로 넣는 것이 가볍고 소리도 같이 와요.')),
      buttons: [{ label: '취소' }, { label: '불러오기', primary: true, run: () => { if (F.end - F.start < 0.05) { toast('끝을 시작보다 뒤로 해 주세요.'); return false; } out = { ...F }; } }] });
    upd();
  });
}
// 영상의 한 구간을 한 장씩 장면으로 (구간·초당 장 수·크기는 먼저 물어봐요). o = { drop(바꿔 넣을 클립 장면), label, prep, sound(소리를 소리 줄로 옮길 때 그 이름·크기) }
async function framesFromVideo(src, name, pre, o = {}) {
  const url = URL.createObjectURL(src), v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('이 영상은 열 수 없어요. MP4(H.264)나 WebM으로 바꿔서 넣어 주세요.')); setTimeout(() => rej(new Error('영상을 여는 데 너무 오래 걸려요.')), 30000); });
    if (!v.videoWidth || !isFinite(v.duration)) throw new Error('이 영상은 열 수 없어요. MP4(H.264)나 WebM으로 바꿔서 넣어 주세요.');
    const F = await framesAsk(v, name, pre); if (!F) return 0;
    v.controls = false; v.muted = true; v.pause();
    const n = Math.max(1, Math.min(FRAMES_MAX, Math.round((F.end - F.start) * F.fps))), P = progressBox('영상을 한 장씩 장면으로', '장면을 꺼내는 중이에요.'); let c = null, aid = null;
    // 클립 장면을 풀면 마지막 장 길이를 맞춰 풀기 전 장면 길이와 딱 같게 해요 (뒤 장면·자막이 밀리지 않고, 옮긴 소리가 다음 조각 소리와 겹치지 않게)
    const span = F.end - F.start, durs = o.drop && n === Math.round(span * F.fps) ? Array.from({ length: n }, (_, i) => (i < n - 1 ? fine(1 / F.fps) : fine(Math.max(0.02, span - (n - 1) * fine(1 / F.fps))))) : F.fps, lenOf = k => (Array.isArray(durs) ? durs.slice(0, k).reduce((a, d) => a + d, 0) : k / F.fps);
    try {
      // 클립 소리는 소리 줄로 옮겨요 (그 구간만 들리게). 소리가 없는 영상이면 넣지 않아요
      if (o.sound && await hasSound(src)) { aid = uid('a'); await idb.put('blobs', 'aud:' + aid, src); }
      const got = await framesIn(n, async i => { await clipSeek(v, Math.min(F.start + (i + 0.5) / F.fps, v.duration - 0.001)); c = grabFrame(v, v.videoWidth, v.videoHeight, F.max, c); return c; }, durs, name, (i, t) => P.set(i / t, `장면을 꺼내는 중이에요. ${i} / ${t}`), {
        type: 'image/webp', stop: P.stopped, drop: o.drop, at: o.at, label: o.label,
        prep: (s, k) => { if (aid) ownTracks(s).push({ id: aid, name: o.sound.name, vol: o.sound.vol, t0: +o.sound.t0.toFixed(3), from: +F.start.toFixed(3), dur: +lenOf(k).toFixed(3) }); } });
      P.close();
      if (!got && aid) await idb.del('blobs', 'aud:' + aid);
      if (!got) { toast('장면을 꺼내지 못했어요.'); return 0; }
      toast((P.stopped() ? `멈췄어요. 꺼낸 ${got}장은 장면으로 넣었어요.` : `장면 ${got}개를 넣었어요.`) + (n < Math.round((F.end - F.start) * F.fps) ? ` 한 번에 ${FRAMES_MAX}장까지라 뒤는 넣지 않았어요.` : '') + (aid ? ' 영상 소리는 아래 소리 줄로 옮겼어요.' : ''));
      return got;
    } catch (e) { P.close(); if (aid) await idb.del('blobs', 'aud:' + aid); throw e; }
  } catch (e) { toast(e.message || '영상을 풀지 못했어요.', 'err'); return 0; }
  finally { URL.revokeObjectURL(url); }
}
// 영상 파일에 소리가 들어 있는지 (풀어 봐서). 아주 큰 파일은 있다고 봐요
async function hasSound(b) {
  if (b.size > 300 * 1048576) return true;
  try { const ac = new (window.AudioContext || window.webkitAudioContext)(), buf = await ac.decodeAudioData(await b.arrayBuffer()); ac.close(); return buf.duration > 0; } catch (_) { return false; }
}
// 클립 장면 하나를 한 장씩 장면으로 풀어요: 그 장면이 쓰던 구간으로 시작하고, 그 자리에 바꿔 넣어요. 클립 소리는 소리 줄로 옮겨서 그대로 들려요
async function explodeClip(x) {
  const s = seqOf(), b = await idb.get('blobs', 'clip:' + x.clip); if (!b) { toast('영상 파일을 찾지 못했어요.', 'err'); return; }
  const vol = x.vol ?? 1;
  return framesFromVideo(b, (x.name || '영상').replace(/\.[a-z0-9]+$/i, ''), { start: x.from || 0, end: (x.from || 0) + x.dur }, { drop: x.id, label: '영상 장면을 한 장씩 풀기', sound: vol > 0 ? { name: x.name || '영상 소리', vol, t0: startOf(s, x.id) } : null });
}
// 움직이지 않는 그림 파일(한 장짜리 WebP·GIF 등)은 보관함에 그대로 넣고 보통 길이의 장면 하나로
async function addStill(f, at) {
  const { made, failed } = await importItems([{ file: f, dir: '' }]);
  if (!made.length) { toast(`'${failed[0] || f.name}' 파일은 그림 파일이 아니거나 망가져서 열 수 없어요. 다른 파일을 골라 주세요.`, 'err'); return 0; }
  return addScenes(made.map(m => m.id), 0, '장면 넣기', at);
}
// ---- 움직임 장면: 캐릭터 움직임·입체 움짤을 장면 한 칸으로 (장 그림은 보관함에 쌓이지 않아요) ----
const toCanvas = b => { if (b.toBlob) return b; const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); return c; };
const blobOf = (c, type, q) => new Promise(r => toCanvas(c).toBlob(r, type, q));
// frames = 캔버스들, fps = 초당 장 수(또는 장마다의 길이 목록). o = { rig: { key, src(원본 그림: 다시 고칠 때) }, drop(이 장면을 바꿔 넣기), at, label, loop }
// 돌려주는 값 = 넣은 장 수. 바꿔 넣으면 넘김·그림 자리·되풀이로 늘린 길이는 그대로 둬요 (8.x '장면 바꾸기'처럼)
export async function addMotion(frames, fps, name, onStep, o = {}) {
  const ids = [], N = frames.length, D = Array.isArray(fps) ? fps.slice(0, N) : null, nm = String(name || '움직임').replace(/\.[a-z0-9]+$/i, ''), P0 = state.project;
  for (let i = 0; i < N && state.project === P0; i++) {
    const b = await blobOf(frames[i], 'image/webp', 0.95); if (!b || state.project !== P0) break;   // 투명한 곳도 그대로 (WebP)
    ids.push((await addMedia(new File([b], `${nm} 움직임 ${String(i + 1).padStart(3, '0')}.webp`, { type: 'image/webp' }), null, { hidden: true })).id); if (onStep) onStep(i + 1, N);
  }
  if (!ids.length || state.project !== P0) return 0;   // 도는 사이 다른 작업을 열었으면 넣지 않아요
  let src = null;
  if (o.rig && o.rig.src) { const hit = [...state.bitmaps].find(([, b]) => b === o.rig.src); src = hit ? hit[0] : (await addMedia(new File([await blobOf(o.rig.src, 'image/png')], `${nm} 원본.png`, { type: 'image/png' }), null, { hidden: true })).id; }
  const sd = D ? D.slice(0, ids.length).map(d => fine(d)) : fine(1 / fps), L = D ? sd.reduce((a, d) => a + d, 0) : ids.length / fps;
  const n0 = seqOf() ? seqOf().scenes.length : 0, at = o.at !== undefined || o.drop ? o.at : insAt();   // 자리를 안 정했으면 보관함에서 넣을 때처럼 고른 장면 바로 뒤에
  const fresh = !seqOf() || !seqOf().scenes.length, s = ensureSeq(), m0 = state.project.media.find(m => m.id === ids[0]);
  if (fresh) { firstSize(s, m0.w, m0.h); s.fps = D ? fitFps(D) : Math.round(fps); }
  const j = o.drop ? s.scenes.findIndex(y => y.id === o.drop) : -1, old = j >= 0 ? s.scenes[j] : null;
  const keep = old ? Object.fromEntries(['fit', 'trans', 'fade', 'px', 'py', 'zoom', 'rot', 'flip', 'op'].filter(k => old[k] != null).map(k => [k, old[k]])) : {};
  const x = { id: uid('s'), seq: ids, sd, from: 0, dur: fine(L), fit: 'contain', name: nm, ...(o.loop === false ? {} : { loop: true }), ...keep, ...(src ? { rig: { key: o.rig.key, src } } : {}) };
  if (old && old.seq && old.loop && old.dur > L) x.dur = old.dur;   // 되풀이로 길게 늘려 둔 길이는 그대로
  if (old) s.scenes.splice(j, 1, x); else { newTr(s, [x]); s.scenes.splice(at == null ? s.scenes.length : clamp(at, 0, s.scenes.length), 0, x); noFirst(s, [x]); }
  V.sel = new Set([x.id]); V.focus = null; lastWhere = old ? '' : placeWord(n0);
  commit(o.label || (old ? '움직임 장면으로 바꾸기' : '움직임 장면 넣기')); return ids.length;
}
// 움직임 장면 → 한 장씩 장면들로 (장마다 길이·자리를 따로 고칠 때). 쓰던 구간만, 되풀이하던 만큼 풀어요. 움직임 점은 장마다 이어지게 나눠요
function explodeSeq(x) {
  const s = seqOf(), i = s.scenes.indexOf(x); if (i < 0) return 0;
  const D = seqDurs(x), L = seqLen(x), grp = uid('g'), end = (x.from || 0) + x.dur, out = [], y0 = JSON.parse(JSON.stringify(x));
  if (y0.move) movesToKeys(y0); const K = keysOf(y0), B = sceneBase(y0), look = Object.fromEntries(['fit', ...PIC_KEYS].filter(k => y0[k] != null).map(k => [k, y0[k]]));
  for (let t = x.from || 0, n = 0; t < end - 1e-6 && n < 5000; n++) {
    const lt = x.loop && L > 0 ? t % L : Math.min(t, L - 1e-6); let a = 0, k = 0; while (k < D.length - 1 && lt >= a + D[k] - 1e-9) { a += D[k]; k++; }
    const d = Math.max(0.001, Math.min(k === D.length - 1 && !x.loop ? end - t : a + D[k] - lt, end - t)), o0 = t - (x.from || 0);
    out.push({ id: uid('s'), mediaId: x.seq[k], dur: fine(d), grp, ...look,
      ...(x.mvCam ? { mvCam: cameraSlice(x.mvCam, o0 / x.dur, (o0 + d) / x.dur) } : {}),
      ...(x.mvLook ? { mvLook: x.mvLook } : {}),
      ...(x.mvGrade ? { mvGrade: {...x.mvGrade} } : {}),
      ...(x.mvFrame ? { mvFrame: {...x.mvFrame} } : {}), ...(K.length ? { keys: [{ t: fine(-o0), ...B }, ...K.map(q => ({ ...q, t: fine(q.t - o0) }))] } : {}) }); t += d;
  }
  if (!out.length) return 0;
  if (x.fade > 0) setTr(out[0], x.trans || '', x.fade);
  s.scenes.splice(i, 1, ...out); V.sel = new Set(out.map(y => y.id)); V.focus = null; commit('움직임 장면을 한 장씩 풀기');
  toast(`장면 ${out.length}개로 풀었어요. 다시 한 칸으로 다루려면 '한 장면으로 묶기'를 눌러요.`); return out.length;
}
// 고른 그림 장면들(붙어 있는 것) → 움직임 장면 하나로 (움짤 장들을 한 칸으로 옮기고 늘이고 되풀이하게)
function bundleScenes() {
  const s = seqOf(), L = picks(s); if (L.length < 2) { toast('묶을 장면을 두 개 이상 골라 주세요.'); return 0; }
  if (L.some(x => !x.mediaId)) { toast('영상 클립·움직임 장면은 묶을 수 없어요. 그림 장면만 골라 주세요.'); return 0; }
  const i0 = s.scenes.indexOf(L[0]); if (L.some((x, k) => s.scenes[i0 + k] !== x)) { toast('붙어 있는 장면만 묶을 수 있어요. 사이에 다른 장면이 없게 골라 주세요.'); return 0; }
  if (L.some(x => x.mvCam || x.mvLook || x.mvGrade?.look || x.mvFrame?.kind)) { toast('묶기 전에 MV 카메라·색감·화면 장식을 해제해 주세요.'); return 0; }
  const x0 = L[0], m = state.project.media.find(q => q.id === x0.mediaId), lost = L.slice(1).some(x => x.move || (x.keys && x.keys.length) || x.fade > 0 || PIC_KEYS.some(k => x[k] !== x0[k]));
  const x = { id: uid('s'), seq: L.map(y => y.mediaId), sd: L.map(y => fine(y.dur)), from: 0, dur: fine(L.reduce((a, y) => a + y.dur, 0)), fit: x0.fit || 'contain', loop: true, name: m ? m.name.replace(/(\s*\d+)?\.[a-z0-9]+$/i, '') : '움직임', ...Object.fromEntries(PIC_KEYS.filter(k => x0[k] != null).map(k => [k, x0[k]])) };
  if (x0.fade > 0) setTr(x, x0.trans || '', x0.fade);
  s.scenes.splice(i0, L.length, x); V.sel = new Set([x.id]); V.focus = null; commit(`장면 ${L.length}개를 한 장면으로 묶기`);
  toast(`장면 ${L.length}개를 움직임 장면 하나로 묶었어요. 끝을 끌어 늘이면 되풀이해요.` + (lost ? ' 장마다 따로 바꾼 자리·움직임·넘김은 첫 장 것으로 맞췄어요.' : '')); return L.length;
}
// 장면 그림(또는 움직임 장면의 원본)을 캐릭터 움직이기 창으로 열고, 만든 움직임으로 그 장면을 바꿔요 (8.x '장면 바꾸기'처럼 다시 열면 이어서 고쳐요)
async function rigScene(x) {
  const src = x.rig ? x.rig.src : x.mediaId, bmp = src ? await ensureBitmap(src) : null; if (!bmp) { toast(x.clip ? '영상 클립 장면은 캐릭터 움직이기로 열 수 없어요.' : '이 장면의 원래 그림을 찾지 못했어요.', 'err'); return; }
  const m = state.project.media.find(q => q.id === src), name = x.name || (m ? m.name.replace(/\.[a-z0-9]+$/i, '') : '장면'), key = x.rig ? x.rig.key : state.project.id + ':m' + src, id = x.id;
  const { rigOpen } = await import('./character.js');
  rigOpen(bmp, name, key, null, null, async (frames, fps) => {
    const b = busy(`장면을 움직임으로 바꾸는 중이에요. 0 / ${frames.length}`);
    try { const n = await addMotion(frames, fps, name, (i, t) => b.set(`장면을 움직임으로 바꾸는 중이에요. ${i} / ${t}`), { rig: { key, src: bmp }, drop: id, label: '캐릭터 움직임으로 바꾸기' }); b.done(n ? `장면을 움직임 ${n}장으로 바꿨어요. 다시 고치려면 이 장면에서 '캐릭터 움직이기로 고치기'를 눌러요.` : ''); }
    catch (e) { b.done('장면을 바꾸지 못했어요. ' + ((e && e.message) || ''), 'err'); }
  });
}
// ---- 컴퓨터 파일을 장면·소리로 (Ctrl+O, 장면 줄·미리보기에 끌어 놓기) ----
const fileKind = f => (/^audio\//.test(f.type) || /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus)$/i.test(f.name) ? 'aud' : /^image\/(gif|webp)$/.test(f.type) || /\.(gif|webp)$/i.test(f.name) ? 'anim' : /^video\//.test(f.type) || /\.(mp4|mkv|mov|m4v|webm|avi)$/i.test(f.name) ? 'vid' : /^image\//.test(f.type) || /\.(png|jpe?g|bmp|avif)$/i.test(f.name) ? 'pic' : null);
// 한 장짜리 WebP인지 머리(32바이트)만 읽어 봐요: VP8X의 움직임 표시가 없으면 보통 그림이에요 (NAI 그림처럼 WebP로 받은 것들)
async function stillWebp(f) {
  if (!/^image\/webp$/.test(f.type) && !/\.webp$/i.test(f.name)) return false;
  try { const u = new Uint8Array(await f.slice(0, 32).arrayBuffer()), tag = i => String.fromCharCode(...u.slice(i, i + 4)); return u.length >= 21 && tag(0) === 'RIFF' && tag(8) === 'WEBP' && (tag(12) !== 'VP8X' || !(u[20] & 2)); } catch (_) { return false; }
}
// 그림은 보관함에 넣고 장면으로, 영상은 클립 하나로, 움짤은 장면들로, 소리는 소리 줄에. at = 넣을 자리(장면 번호), t = 소리를 놓을 시각
// 한 장짜리 WebP는 PNG·JPG와 함께 한 번에 넣어요 (되돌리기 한 번, 알림 한 번)
export async function addFiles(files, at, t) {
  const L = await Promise.all([...files].sort((x, y) => byName(x.name, y.name)).map(async f => { const k = fileKind(f); return [f, k === 'anim' && await stillWebp(f) ? 'pic' : k]; }));
  const bad = L.filter(x => !x[1]).map(x => x[0].name), n0 = seqOf() ? seqOf().scenes.length : 0; let pos = at, n = 0, a = 0;
  const step = k => { n += k; if (pos != null) pos += k; };
  for (let i = 0; i < L.length; i++) {
    const [f, k] = L[i]; if (!k) continue;
    if (k === 'pic') {   // 붙어 있는 그림은 한 번에 (되돌리기 한 번으로)
      const run = []; while (i < L.length && L[i][1] === 'pic') run.push(L[i++][0]); i--;
      const { made, failed } = await importItems(run.map(file => ({ file, dir: '' }))); bad.push(...failed);
      if (made.length) step(addScenes(made.map(m => m.id), 0, made.length > 1 ? `그림 ${made.length}장을 장면으로` : '그림을 장면으로', pos));
    } else if (k === 'aud') a += await addSounds([{ blob: f, name: f.name, t0: t ?? V.t }], '소리 넣기');
    else step(await clipToScenes(f, false, pos) || 0);
  }
  if (bad.length) toast(`넣을 수 없는 파일이 있어요: ${bad.slice(0, 3).map(x => `'${x}'`).join(', ')}${bad.length > 3 ? ` 외 ${bad.length - 3}개` : ''}. 그림·영상·움짤·소리 파일을 넣어 주세요.`, 'err');
  else if (n && !a && L.every(x => x[1] === 'pic')) toast(`그림 ${n}장을 장면으로 ${placeWord(n0)}넣었어요. 보관함에도 들어갔어요.`);   // 맨 끝이 아니면 몇 번째에 들어갔는지도
  if (n) showMade();   // 넣은 장면이 미리보기에 보이게
  return n + a;
}
// 소리 여러 개를 소리 줄에 (더빙·끌어 놓은 소리 파일). list = [{ blob, name, t0, vol }]. 마지막 것을 골라 둬요
export async function addSounds(list, label = '소리 넣기') {
  const made = [], bad = [];
  for (const it of list) { const w = await soundCheck(it.blob); if (!w) { bad.push(it.name || '소리'); continue; } const id = uid('a'); PEAKS.set(id, w); await idb.put('blobs', 'aud:' + id, it.blob); made.push({ id, name: it.name || '소리', vol: it.vol ?? 1, t0: +Math.max(0, it.t0 || 0).toFixed(3), from: 0 }); }   // 열 수 없는 파일은 넣지 않고 알려요
  badSounds(bad); if (!made.length) return 0;
  const s = ensureSeq(); ownTracks(s).push(...made); V.focus = { k: 'aud', id: made[made.length - 1].id }; commit(label); return made.length;
}
// ---- 컷·이미지 작업실에서 만든 것을 장면으로 (8.x '지금 페이지'처럼, 말풍선·글자까지 보이는 그대로) ----
// 컷 작업실 그림: 페이지의 한 부분(x0, y0, w, h)을 그려서 보이지 않는 그림으로 (긴 쪽 1920까지, 작은 컷은 두 배까지 선명하게)
async function pageShot(pg, r, name) {
  const { renderPage, loadProjectFonts: lf } = await import('./cut.js');
  await Promise.all(pg.els.filter(e => e.mediaId).map(e => ensureBitmap(e.mediaId))); await lf(); try { await document.fonts.ready; } catch (_) { /* 글꼴 기다리기를 못 해도 그려요 */ }
  const k = Math.min(2, 1920 / Math.max(r.w, r.h)), c = document.createElement('canvas'); c.width = Math.max(2, Math.round(r.w * k)); c.height = Math.max(2, Math.round(r.h * k));
  const g = c.getContext('2d'); g.setTransform(k, 0, 0, k, -r.x * k, -r.y * k); renderPage(g, pg);
  return (await addMedia(new File([await canvasBlob(c, 'image/png', 0.92, true)], name + '.png', { type: 'image/png' }), null, { hidden: true })).id;
}
const boxOf = L => { const x = Math.min(...L.map(e => e.x)), y = Math.min(...L.map(e => e.y)); return { x, y, w: Math.max(...L.map(e => e.x + e.w)) - x, h: Math.max(...L.map(e => e.y + e.h)) - y }; };
// 컷마다 장면 하나: 컷 안에 가운데가 들어온 말풍선·글자도 함께 (위에서 아래로, 같은 줄이면 왼쪽부터)
function panelBoxes(pg) {
  const P = pg.els.filter(e => e.type === 'panel' && !e.hide), row = Math.max(40, pg.w / 14), T = pg.els.filter(e => !e.hide && (e.type === 'bubble' || e.type === 'text'));
  P.sort((a, b) => Math.round((a.y + a.h / 2) / row) - Math.round((b.y + b.h / 2) / row) || a.x - b.x);
  return P.map(p => { const L = [p, ...T.filter(e => { const cx = e.x + e.w / 2, cy = e.y + e.h / 2; return cx >= p.x && cx <= p.x + p.w && cy >= p.y && cy <= p.y + p.h; })], b = boxOf(L); const x = Math.max(0, b.x), y = Math.max(0, b.y); return { x, y, w: Math.min(pg.w, b.x + b.w) - x, h: Math.min(pg.h, b.y + b.h) - y }; }).filter(b => b.w > 4 && b.h > 4);
}
async function fromCutDialog() {
  const C = await import('./cut.js'), pages = state.project.pages || [], pg = C.pageOf(); if (!pg) { toast('컷 작업실에 페이지가 없어요. 먼저 페이지를 만들어 주세요.'); return; }
  const ids = settings.get('room') === 'cut' ? C.selected() : [], sel = pg.els.filter(e => ids.includes(e.id) && !e.hide), boxes = panelBoxes(pg), tall = pg.h > pg.w * 1.8, mem = settings.get('videoFromCut') || {};
  const kinds = [...(sel.length ? [['sel', `고른 것만 (${sel.length}개를 한 장면으로)`]] : []), ...(boxes.length ? [['panels', `컷마다 장면 하나 (${boxes.length}컷, 말풍선 포함)`]] : []), ['page', `지금 페이지 한 장 (${pg.name || '페이지'})`], ...(pages.length > 1 ? [['all', `모든 페이지 (${pages.length}쪽, 쪽마다 장면 하나)`]] : [])];
  const F = { kind: sel.length ? 'sel' : tall && boxes.length ? 'panels' : mem.kind && kinds.some(k => k[0] === mem.kind) ? mem.kind : kinds[0][0], dur: mem.dur || 2 }, note = h('p.panel-note');
  const upd = () => { note.textContent = F.kind === 'page' && tall ? '세로로 아주 긴 페이지라 한 장면에 넣으면 아주 작게 보여요. 컷마다 장면 하나를 추천해요.' : '말풍선·글자·효과음까지 보이는 그대로 장면이 돼요. 보관함에는 쌓이지 않아요.'; };
  dialog({ title: '컷 작업실 페이지를 장면으로', body: h('div.vid-ask', null,
    h('div.choice', { role: 'radiogroup', 'aria-label': '무엇을' }, kinds.map(([v, t]) => h('label.choice-item' + (F.kind === v ? '.on' : ''), null, h('input', { type: 'radio', name: 'vcut', checked: F.kind === v, onchange: e => { F.kind = v; e.target.closest('.choice').querySelectorAll('.choice-item').forEach(x => x.classList.toggle('on', x.contains(e.target))); upd(); } }), h('span', null, h('b', null, t))))),
    h('label.field', null, h('span.field-name.w', null, '한 장면 길이'), h('input.num', { type: 'number', min: 0.2, max: 60, step: 0.5, value: F.dur, 'aria-label': '한 장면 길이 (초)', oninput: e => { F.dur = clamp(+e.target.value || 2, 0.1, 600); } }), h('span.field-unit', null, '초')), note),
    buttons: [{ label: '취소' }, { label: '장면으로 넣기', primary: true, run: () => { settings.set('videoFromCut', { kind: F.kind, dur: F.dur }); sendCut(F.kind, F.dur, pg, sel, boxes); } }] });
  upd();
}
async function sendCut(kind, dur, pg, sel, boxes) {
  const list = kind === 'sel' ? [[pg, boxOf(sel)]] : kind === 'panels' ? boxes.map(b => [pg, b]) : kind === 'all' ? (state.project.pages || []).map(p => [p, { x: 0, y: 0, w: p.w, h: p.h }]) : [[pg, { x: 0, y: 0, w: pg.w, h: pg.h }]];
  const b = busy('페이지를 장면으로 그리는 중이에요.'), ids = [];
  try {
    for (let i = 0; i < list.length; i++) { const [p, r] = list[i]; b.set(`페이지를 장면으로 그리는 중이에요. ${i + 1} / ${list.length}`); ids.push(await pageShot(p, r, `${p.name || '페이지'}${list.length > 1 ? ' ' + (i + 1) : ''}`)); }
    const n0 = seqOf() ? seqOf().scenes.length : 0, n = addScenes(ids, dur, kind === 'panels' ? `컷 ${ids.length}개를 장면으로` : kind === 'all' ? `페이지 ${ids.length}쪽을 장면으로` : '페이지를 장면으로', insAt()); if (!n) throw new Error('그리는 사이 다른 작업을 열었어요.');
    if (settings.get('room') !== 'video') settings.set('room', 'video'); showMade(); const w = placeWord(n0); b.done(`장면 ${n}개를 영상 작업실${w ? '의 ' + w : '에 '}넣었어요.`);   // 보관함에서 넣을 때처럼 고른 장면 뒤나 재생 막대 자리에
  } catch (e) { b.done('장면으로 넣지 못했어요. ' + ((e && e.message) || ''), 'err'); }
}
// 이미지 작업실 그림판(흰칠·글자 레이어까지 보이는 그대로)을 장면 하나로
async function sendImage() {
  const c = canvasOf(); if (!c) { toast('이미지 작업실에 열린 그림판이 없어요.'); return; }
  const b = busy('그림판을 장면으로 넣는 중이에요.');
  try {
    const { flatten } = await import('./image.js'), f = await flatten(c), m = await addMedia(new File([await canvasBlob(toCanvas(f), 'image/png', 0.92, true)], (c.name || '그림판') + '.png', { type: 'image/png' }), null, { hidden: true });
    const n0 = seqOf() ? seqOf().scenes.length : 0; if (!addScenes([m.id], 0, '그림판을 장면으로', insAt())) throw new Error('그리는 사이 다른 작업을 열었어요.');
    if (settings.get('room') !== 'video') settings.set('room', 'video'); showMade(); const w = placeWord(n0); b.done(`'${c.name}' 그림판을 영상 작업실${w ? '의 ' + w : '에 '}장면으로 넣었어요.`);
  } catch (e) { b.done('장면으로 넣지 못했어요. ' + ((e && e.message) || ''), 'err'); }
}
// ---- AI 중간 장면 (RIFE): 두 장면 사이에 새 장면을 그려 넣어 부드럽게 이어요. 8.x처럼 2·4·8배, 슬로모션, 그림이 확 바뀌는 곳은 건너뛰기 ----
// 두 장면이 서로 다른 그림(장면 전환)인지: 작게 줄여 평균 차이와 밝기 모양이 닮은 정도를 봐요 (8.x와 같은 셈)
export function cutBetween(a, b) {
  const S = 32, c = document.createElement('canvas'); c.width = S * 2; c.height = S; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
  g.drawImage(a, 0, 0, S, S); g.drawImage(b, S, 0, S, S);
  const d = g.getImageData(0, 0, S * 2, S).data, n = S * S, ga = new Float32Array(n), gb = new Float32Array(n); let md = 0, ma = 0, mb = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * S * 2 + x) * 4, j = i + S * 4, k = y * S + x; md += Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]); ga[k] = d[i] + d[i + 1] + d[i + 2]; gb[k] = d[j] + d[j + 1] + d[j + 2]; ma += ga[k]; mb += gb[k]; }
  md /= n * 3; ma /= n; mb /= n; let sab = 0, saa = 0, sbb = 0;
  for (let k = 0; k < n; k++) { const x = ga[k] - ma, y = gb[k] - mb; sab += x * y; saa += x * x; sbb += y * y; }
  return md > 24 || (md > 9 && sab / (Math.sqrt(saa * sbb) + 1e-6) < 0.5);
}
// 어느 사이를 이을지 → [앞 장면, 뒤 장면] 목록. one = 이 장면과 다음, pick = 고른 장면끼리 붙은 사이, grp = 같은 움짤·영상 장면들, all = 모든 사이 (같은 그림끼리는 빼요)
function interpPairs(s, kind, x0) {
  const S = s.scenes, M = mediaMap(), g0 = kind === 'grp' && x0 ? grpOf(x0, M) : null, out = [];
  for (let i = 0; i + 1 < S.length; i++) {
    const a = S[i], b = S[i + 1]; if (a.mediaId && a.mediaId === b.mediaId) continue;
    if (kind === 'one' ? a === x0 : kind === 'pick' ? V.sel.has(a.id) && V.sel.has(b.id) : kind === 'grp' ? !!g0 && grpOf(a, M) === g0 && grpOf(b, M) === g0 : true) out.push([a, b]);
  }
  return out;
}
// 장면 그림을 그대로 써도 되는 사이: 둘 다 같은 크기의 그림이고 자리·크기·움직임을 바꾸지 않았어요. 아니면 영상 화면 그대로 그려서 이어요
const plainOf = x => !!x.mediaId && !x.mvCam && !x.mvLook && !x.mvGrade?.look && !x.mvFrame?.kind && !x.move && !x.flip && !x.px && !x.py && !x.rot && (x.zoom ?? 100) === 100 && (x.op ?? 1) === 1 && !(x.keys && x.keys.length);
function rawPair(x, y) { const M = mediaMap(), a = M.get(x.mediaId), b = M.get(y.mediaId); return plainOf(x) && plainOf(y) && a && b && a.w === b.w && a.h === b.h && (x.fit || 'contain') === (y.fit || 'contain') ? [a.w, a.h] : null; }
// 장면의 p(0~1) 때 모습: 그대로 쓰면 그림 자체, 아니면 W×H 화면에 그 순간을 그려요 (영상 클립은 그 화면을 찾은 뒤에)
async function shotOf(s, x, p, raw, W, H) {
  if (raw) return ensureBitmap(x.mediaId);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = s.bg || '#000'; g.fillRect(0, 0, W, H);
  if (!x.clip) { await sceneLoad(x, p); drawScene(g, x, W, H, p); return c; }
  const o = clipOf(x.clip); await o.wait; if (!o.ok) return null;
  GRAB++; try { o.el.pause(); await clipSeek(o.el, clamp((x.from || 0) + p * x.dur, 0, Math.max(0, (o.el.duration || 1e9) - 0.02))); drawScene(g, x, W, H, p); } finally { GRAB--; }
  return c;
}
let interpBusy = false;
// 설정 창: 어디를 · 몇 배로 · 길이 · 확 바뀌는 곳도 이을지. kind0·mult0 = 처음 고른 것 (여러 장면 칸의 2배·4배·8배 단추)
function interpDialog(mult0, kind0) {
  const s = seqOf(); if (!s || s.scenes.length < 2) { toast('장면이 두 개 넘게 있어야 그 사이를 이을 수 있어요.'); return; }
  if (interpBusy) { toast('AI 중간 장면을 이미 만드는 중이에요. 끝난 뒤에 다시 해 주세요.'); return; }
  const S = s.scenes, sel = S.filter(x => V.sel.has(x.id)), at = sel[0] || (sceneNow(s) || {}).x || S[0], x0 = S[S.indexOf(at) + 1] ? at : S[S.indexOf(at) - 1], i0 = S.indexOf(x0);
  const nG = grpScenes(s, x0).length, nP = interpPairs(s, 'pick').length, mem = settings.get('videoInterp') || {};
  const kinds = [['one', `${i0 + 1}번 → ${i0 + 2}번 장면 사이`], ...(nG > 2 ? [['grp', `이 움짤·영상 장면들 (${nG}장)`]] : []), ...(nP ? [['pick', `고른 장면들 (${sel.length}장)`]] : []), ['all', `모든 장면 사이 (${S.length}장)`]];
  const F = { kind: kinds.some(k => k[0] === kind0) ? kind0 : nP ? 'pick' : 'one', mult: mult0 || mem.mult || 2, slow: !!mem.slow, force: false }, info = h('p.panel-note', { 'aria-live': 'polite' }); let dlg = null, ask = 0;
  const upd = async () => {
    const P = interpPairs(s, F.kind, x0), my = ++ask, M = mediaMap(), m = P[0] && (P[0][0].mediaId ? M.get(P[0][0].mediaId) : null), px = Math.min(m ? m.w * m.h : s.w * s.h, 1920 * 1080);
    const go = dlg && dlg.el.querySelector('.dlg-foot .btn.primary'); if (go) go.disabled = !P.length;
    const base = P.length ? `이을 곳 ${P.length}곳 → 새 장면 약 ${P.length * (F.mult - 1)}장${F.slow ? ' (늘어난 만큼 길어져요)' : ' (길이는 그대로)'} · CPU로 한 장에 약 ${Math.max(1, Math.round(px / 518400 * 0.8))}초 (그래픽카드면 더 빨라요)` : '이을 수 있는 장면 사이가 없어요. 붙어 있는 장면 두 개 이상을 골라 주세요.';
    info.textContent = base; if (!P.length || F.force) return;
    // 그림이 확 바뀌는 곳 세기 (앞 60곳, 그림 장면만)
    let cut = 0; for (const [x, y] of P.slice(0, 60)) { if (!x.mediaId || !y.mediaId) continue; const a = await ensureBitmap(x.mediaId), b = await ensureBitmap(y.mediaId); if (my !== ask) return; if (a && b && cutBetween(a, b)) cut++; }
    if (my === ask && cut) info.textContent = base + ` · 그림이 확 바뀌는 ${cut}곳은 건너뛰어요 (아래에서 켜면 이어요)`;
  };
  const sel1 = (label, list, k) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: e => { F[k] = k === 'kind' ? e.target.value : k === 'slow' ? e.target.value === '1' : +e.target.value; upd(); } }, list.map(([v, t]) => h('option', { value: v, selected: String(F[k] === true ? 1 : F[k] === false ? 0 : F[k]) === String(v) }, t))));
  dlg = dialog({ title: 'AI 중간 장면', onClose: () => { ask++; }, body: h('div.vid-ask', null,
    h('p.dlg-text', null, '두 장면 사이에 AI가 새 장면을 그려 넣어 부드럽게 이어요. 조금씩 움직이는 장면(영상·움짤 장, 같은 그림의 살짝 다른 자세)에 잘 맞아요.'),
    sel1('어디를', kinds, 'kind'), sel1('몇 배로', [2, 4, 8].map(m => [m, `${m}배 (사이에 ${m - 1}장)`]), 'mult'),
    sel1('길이', [[0, '그대로 두고 더 부드럽게'], [1, '늘어난 만큼 느리게 (슬로모션)']], 'slow'),
    h('label.check', null, h('input', { type: 'checkbox', 'aria-label': '그림이 확 바뀌는 곳도 잇기', onchange: e => { F.force = e.target.checked; upd(); } }), '그림이 확 바뀌는 곳도 잇기 (서로 다른 그림이면 겹쳐 녹아들듯 바뀌어요)'), info),
    buttons: [{ label: '취소' }, { label: '만들기', primary: true, run: () => { const P = interpPairs(s, F.kind, x0); if (!P.length) return false; settings.set('videoInterp', { mult: F.mult, slow: F.slow }); interpRun(s, P, F.mult, F.slow, F.force); } }] });
  upd();
}
// 만들기: 사이마다 그린 장을 다 만든 뒤에 한꺼번에 넣어요 (멈춰도 반쯤 들어간 사이가 없게). 도는 동안 되돌리기를 쉬어요 (되돌리면 결과가 사라진 작업에 들어가서)
// 길이 그대로면 앞 장면 길이를 나눠 쓰고(클립은 끝을 그만큼 당겨요), 느리게면 새 장마다 앞 장면 길이(클립은 한 장 길이)만큼 늘어나요
async function interpRun(s, pairs, mult, slow, force) {
  if (interpBusy) return; if (!await ensurePacks(['rife'])) return;
  const P0 = state.project, fps = fpsOf(s), skipped = [], plan = []; let made = 0, stopped = false, gone = false, err = null;
  interpBusy = true; const free = hold();
  try {
    await runJob(`AI 중간 장면 (${pairs.length}곳)`, async (job, say) => {
      say('모델을 불러오는 중'); await aiLoad('rife');
      const all = pairs.length * (mult - 1), t0 = performance.now(), M = mediaMap(); let done = 0;
      const halt = () => { if (state.project !== P0) { gone = true; job.stop = true; throw new Error('stop'); } if (job.stop) { stopped = true; throw new Error('stop'); } };   // 다른 작업을 열었으면 작업 목록에도 '멈췄어요'로 (영어 'stop'이 보이지 않게)
      for (const [x, y] of pairs) {
        halt(); const i = s.scenes.indexOf(x); if (i < 0 || s.scenes[i + 1] !== y) continue;   // 그사이 옮기거나 지웠으면 건너뛰어요
        const vid = !!(x.clip || x.seq), here = slow || (vid && x.dur - (mult - 1) / fps < 0.1), step = vid ? 1 / fps : here ? x.dur : x.dur / mult, endP = vid && !here ? (x.dur - (mult - 1) / fps) / x.dur : 1;   // 영상·움직임 장면은 끝을 당겨요
        const raw = rawPair(x, y), W = raw ? raw[0] : even(s.w * Math.min(1, 1920 / Math.max(s.w, s.h))), H = raw ? raw[1] : even(s.h * Math.min(1, 1920 / Math.max(s.w, s.h)));
        const A = await shotOf(s, x, endP, raw, W, H), B = await shotOf(s, y, 0, raw, W, H); if (!A || !B) continue;
        if (!force && cutBetween(A, B)) { skipped.push([x, y]); continue; }
        const add = [], g = grpOf(x, M), name = raw ? (M.get(x.mediaId) || {}).name || '장면' : `${i + 1}번 장면`;
        for (let k = 1; k < mult; k++) {
          halt(); const c = await legacyAi().riRun(A, B, k / mult, W, H);
          const m = await addMedia(new File([await new Promise(r => c.toBlob(r, 'image/png'))], `${name.replace(/\.[a-z0-9]+$/i, '')} AI 중간 ${k}.png`, { type: 'image/png' }), null, { hidden: true });
          add.push({ id: uid('s'), mediaId: m.id, dur: step, fit: raw ? x.fit || 'contain' : 'contain', ...(g && g === grpOf(y, M) ? { grp: g } : {}) });
          done++; const per = (performance.now() - t0) / done; say(`${done} / ${all}장 · 남은 시간 약 ${Math.ceil(per * Math.max(0, all - done - skipped.length * (mult - 1)) / 1000)}초`, done / all);
        }
        halt(); plan.push({ x: x.id, y: y.id, add, dur: here ? null : vid ? x.dur - (mult - 1) / fps : step });   // 다 그린 사이는 모아 뒀다가 끝에 한꺼번에 넣어요
      }
    });
  } catch (e) { err = e; }
  finally { free(); interpBusy = false; }
  if (gone) { toast('다른 작업을 열어서 중간 장면 넣기를 그만뒀어요.'); return; }
  // 그린 사이를 한꺼번에 넣고 한 번만 기록해요: 도는 동안 글자를 얹는 등 다른 일을 해도, 되돌리기 한 번에 AI 장면만 모두 빠져요.
  // 그사이 장면을 옮기거나 지웠으면 id로 다시 찾고, 두 장면이 더는 붙어 있지 않은 사이는 넣지 않아요
  for (const it of plan) {
    const x = s.scenes.find(z => z.id === it.x), i = s.scenes.indexOf(x), y = s.scenes[i + 1]; if (!x || !y || y.id !== it.y) continue;
    if (it.dur != null) x.dur = it.dur;
    delete y.trans; delete y.fade;   // 이어지는 움직임이 되니 뒤 장면의 넘김 효과는 빼요 (8.x처럼)
    s.scenes.splice(i + 1, 0, ...it.add); made += it.add.length; it.add.forEach(z => V.sel.add(z.id));
  }
  if (made) commit(`AI 중간 장면 ${made}장`);
  if (err) { toast(`중간 장면을 ${made ? `${made}장까지 넣고 ` : ''}더 만들지 못했어요. ` + (err.message || ''), 'err'); return; }
  if (stopped) { toast(made ? `멈췄어요. 그때까지 만든 ${made}장은 넣었어요 (다 그리지 못한 사이는 넣지 않았어요).` : '멈췄어요. 다 그리지 못한 사이는 넣지 않았어요.'); return; }
  if (!made && skipped.length) { if (await confirmBox('그림이 확 바뀌어요', '고른 곳은 그림이 확 바뀌어서(서로 다른 그림) 건너뛰었어요. 그래도 이을까요? 두 그림이 겹쳐 녹아들듯 바뀌어요.', '그래도 잇기')) interpRun(s, skipped, mult, slow, true); return; }
  if (made) toast(`중간 장면 ${made}장을 넣었어요${slow ? ' (느리게)' : ' (길이는 그대로)'}.` + (skipped.length ? ` 그림이 확 바뀌는 ${skipped.length}곳은 건너뛰었어요('확 바뀌는 곳도 잇기'를 켜면 이어요).` : ''));
  else toast('이을 장면 사이가 없었어요.');
}
// ---- 여러 장면 한꺼번에 (8.x처럼): 빠르기, 거꾸로, 부메랑, 반으로 솎기, 효과 없이, 같은 움짤 장면 모두 고르기 ----
const picks = s => s.scenes.filter(x => V.sel.has(x.id));
// 앞뒤 장면 잇기: 고른 그림 장면과 바로 뒤 그림 장면 (또는 붙어 있는 그림 장면 둘을 고른 것). 없으면 null
function bridgePair() {
  const s = seqOf(); if (!s) return null;
  const ix = picks(s).map(x => s.scenes.indexOf(x)).sort((a, b) => a - b);
  if (!(ix.length === 1 || (ix.length === 2 && ix[1] === ix[0] + 1))) return null;
  const a = s.scenes[ix[0]], b = s.scenes[ix[0] + 1];
  return a && b && a.mediaId && b.mediaId ? [a, b] : null;
}
const fine = v => +(+v).toFixed(6);
// 빠르기: 장면마다 길이를 f로 나눠요 (서로 다른 길이는 비율대로). 움직임 점·겹쳐 바뀜도 같이 빨라져요. 영상 클립은 길이를 줄이면 뒤가 잘려서 그대로 둬요
export function speedScenes(f) {
  const s = seqOf(), L = s ? picks(s) : []; if (!L.length || !(f > 0) || f === 1) return 0;
  const K = L.filter(x => !x.clip), CL = L.filter(x => x.clip);
  for (const x of CL) { const r = x.ramp || { a: 1, m: 1, b: 1 }; setRamp(x, { a: r.a * f, m: r.m * f, b: r.b * f, ...(r.k != null ? { k: r.k } : {}) }); }   // 영상 클립은 빠르기로 (소리도 같이 따라가요)
  for (const x of K) { x.dur = Math.max(0.02, fine(x.dur / f)); if (x.fade) x.fade = fine(x.fade / f); for (const q of x.keys || []) q.t = fine(q.t / f); if (x.seq) { x.sd = Array.isArray(x.sd) ? x.sd.map(d => fine(d / f)) : fine(x.sd / f); if (x.from) x.from = fine(x.from / f); } }   // 움직임 장면은 장 길이도 같이
  commit(f < 1 ? `${f}배 느리게` : `${f}배 빠르게`);
  toast(`장면 ${L.length}개를 ${f < 1 ? `${f}배 느리게` : `${f}배 빠르게`} 했어요 (모두 ${L.reduce((a, x) => a + x.dur, 0).toFixed(2)}초).` + (CL.length ? ' 영상 클립은 소리도 같이 빨라지고 느려져요 (8배까지).' : ''));
  return L.length;
}
// 거꾸로: 고른 자리끼리 순서를 뒤집어요
function reverseScenes() {
  const s = seqOf(), idx = s.scenes.map((x, i) => (V.sel.has(x.id) ? i : -1)).filter(i => i >= 0); if (idx.length < 2) return;
  const rev = idx.map(i => s.scenes[i]).reverse(); idx.forEach((i, k) => { s.scenes[i] = rev[k]; }); commit('장면 거꾸로');
}
// 부메랑: 갔다가 거꾸로 돌아와요. 양 끝을 뺀 장면을 거꾸로 복사해서 마지막 고른 장면 뒤에 붙여요 (되풀이하면 끊김 없이 왔다 갔다)
function boomerang() {
  const s = seqOf(), L = picks(s); if (L.length < 3) { toast('부메랑은 장면을 세 개 이상 골라 주세요.'); return; }
  const back = L.slice(1, -1).reverse().map(x => { const y = { ...JSON.parse(JSON.stringify(x)), id: uid('s') }; delete y.trans; delete y.fade; return y; });
  s.scenes.splice(s.scenes.indexOf(L[L.length - 1]) + 1, 0, ...back); back.forEach(y => V.sel.add(y.id));
  commit('부메랑'); toast(`거꾸로 돌아오는 장면 ${back.length}개를 뒤에 붙였어요.` + (L.some(x => x.clip || x.seq) ? ' 영상·움직임 장면은 거꾸로 틀 수 없어서 앞으로 다시 나와요.' : ''));
}
// 반으로 솎기: 한 장 걸러 하나씩 빼고, 뺀 장의 길이는 앞 장에 더해요 (장 수는 반, 전체 길이는 그대로). 영상 클립 장면은 그대로 둬요
function thinScenes() {
  const s = seqOf(), L = picks(s).filter(x => !x.clip && !x.seq), drop = new Set(); if (L.length < 2) { toast('그림 장면을 두 개 이상 골라 주세요.'); return; }
  for (let k = 0; k + 1 < L.length; k += 2) { L[k].dur = fine(L[k].dur + L[k + 1].dur); drop.add(L[k + 1].id); }
  s.scenes = s.scenes.filter(x => !drop.has(x.id)); drop.forEach(id => V.sel.delete(id)); commit(`반으로 솎기 (${drop.size}장 빼기)`); toast(`${drop.size}장을 빼고 길이는 앞 장에 더했어요.`);
}
// 효과 없이: 화면 움직임과 넘김(겹쳐 바뀜·특수 넘김)을 빼요 (움짤·영상 장에 붙은 효과를 한 번에 지울 때)
function plainScenes() { const L = picks(seqOf()); L.forEach(x => { delete x.move; delete x.moveAmt; delete x.trans; delete x.fade; }); commit('효과 없이'); }
// 같은 움짤·영상에서 나온 장면 모두 고르기 (고른 장면, 없으면 지금 보이는 장면의 묶음)
function selectGroup() {
  const s = seqOf(), x = picks(s)[0] || (sceneNow(s) || {}).x, L = grpScenes(s, x);
  if (L.length < 2) { toast('같은 움짤·영상에서 나온 장면이 없어요.'); return; }
  V.focus = null; V.sel = new Set(L.map(y => y.id)); emit(); toast(`같은 묶음의 장면 ${L.length}개를 골랐어요.`);
}
// 빠르기 바꾸기 창 (명령 찾기에서): 0.5배 ~ 3배, 직접 넣기
function speedDialog() {
  const s = seqOf(), L = s ? picks(s) : []; if (!L.length) return; let f = 2;
  const d = dialog({ title: '고른 장면 빠르기', body: h('div', null, h('p.dlg-text', null, `고른 장면 ${L.length}개의 길이를 한꺼번에 바꿔요. 서로 다른 길이는 비율대로 바뀌어요.`),
    h('div.btn-row', { style: 'margin:10px 0' }, SPEEDS.map(([v, t]) => h('button.btn.small', { title: v < 1 ? '느리게 (길어져요)' : '빠르게 (짧아져요)', onclick: () => { d.close(); speedScenes(v); } }, t))),
    h('label.field', null, h('span.field-name.w', null, '직접'), h('input.num', { type: 'number', min: 0.1, max: 20, step: 0.05, value: f, 'aria-label': '몇 배 빠르게', oninput: e => { f = +e.target.value; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); d.close(); speedScenes(clamp(f || 1, 0.05, 20)); } } }), h('span.field-unit', null, '배 빠르게'))),
    buttons: [{ label: '취소' }, { label: '바꾸기', primary: true, run: () => { speedScenes(clamp(f || 1, 0.05, 20)); } }] });
}
const SPEEDS = [[0.5, '0.5배'], [0.75, '0.75배'], [1.5, '1.5배'], [2, '2배'], [3, '3배']];

// ---- 넘김 고르기 창 (8.x '넘김' 탭처럼): 앞뒤 장면으로 움직이는 미리보기 칸, 한글 이름, 찾기, 위에서 크게 보기 ----
// ids = 넘김을 넣을 장면들(그 장면으로 넘어올 때). 비어 있으면 '새 장면 넘김'(앞으로 넣을 장면)을 정해요. 칸을 누르면 바로 들어가요 (되돌리기 됨)
const sameGrp = (a, b) => { const g = a && grpOf(a); return !!g && g === grpOf(b); };
const trTargets = s => s.scenes.filter((x, i) => i > 0 && !sameGrp(s.scenes[i - 1], x));   // 모든 장면 사이 (같은 움짤·영상의 장 사이는 빼요)
function transAll(v, d) {
  const s = seqOf(), L = s ? trTargets(s) : []; if (!L.length) { toast('장면이 두 개 넘게 있어야 사이에 넘김을 넣어요.'); return 0; }
  L.forEach(x => setTr(x, v, d)); s.ntr = { k: v, d }; commit(v === 'none' ? '모든 넘김 없애기' : '모든 장면 사이 넘김');
  toast(v === 'none' ? `장면 사이 ${L.length}곳의 넘김을 없앴어요.` : `장면 사이 ${L.length}곳에 '${trName(v)} ${d}초'를 넣었어요. 새로 넣는 장면에도 들어가요.`); return L.length;
}
function transDialog(ids) {
  const s = seqOf(); if (!s) return;
  const onlyNew = !ids.length, S = () => s.scenes, x0 = S().find(x => ids.includes(x.id)), i0 = x0 ? S().indexOf(x0) : -1, N = ntrOf(s);
  const F = { v: x0 ? trOf(x0)[0] : N.k, d: (x0 ? trOf(x0)[1] : N.d) || 0.4, nw: false };
  const sam = (w, hh, x, p, alt) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'); g.fillStyle = s.bg || '#000'; g.fillRect(0, 0, w, hh);
    if (x) drawScene(g, x, w, hh, p); else { const gr = g.createLinearGradient(0, 0, w, hh); gr.addColorStop(0, alt ? '#ff8a5b' : '#4b7bec'); gr.addColorStop(1, alt ? '#ffd166' : '#a55eea'); g.fillStyle = gr; g.fillRect(0, 0, w, hh); g.fillStyle = '#fff'; g.font = `bold ${hh * 0.5}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(alt ? 'B' : 'A', w / 2, hh / 2); }
    return c; };
  const a = x0 ? S()[i0 - 1] : S()[0], b = x0 || S()[1], TW = 112, TH = clamp(Math.round(TW * s.h / s.w), 40, 84), BW = 300, BH = clamp(Math.round(BW * s.h / s.w), 120, 260);
  const A = sam(TW, TH, a, 1), B = sam(TW, TH, b, 0, true), A2 = sam(BW, BH, a, 1), B2 = sam(BW, BH, b, 0, true);
  // 칸 하나 그리기 (p = 0~1)
  const paintTr = (c, v, p, P, Q) => { const g = c.getContext('2d'), w = c.width, hh = c.height, k = smooth(clamp(p, 0, 1)); g.save(); g.clearRect(0, 0, w, hh);
    if (v === 'none') g.drawImage(p < 0.5 ? P : Q, 0, 0);
    else if (!v) { g.drawImage(P, 0, 0); g.globalAlpha = k; g.drawImage(Q, 0, 0); }
    else if (v === 'push') { g.drawImage(P, -w * k, 0); g.drawImage(Q, w * (1 - k), 0); }
    else if (v === 'up') { g.drawImage(P, 0, -hh * k); g.drawImage(Q, 0, hh * (1 - k)); }
    else if (v === 'flash') { g.drawImage(p < 0.5 ? P : Q, 0, 0); g.fillStyle = `rgba(255,255,255,${(1 - Math.abs(p * 2 - 1)).toFixed(3)})`; g.fillRect(0, 0, w, hh); }
    else { const L = fxLib(), n = v === 'gl:*' ? L.GLT_TOP[Math.floor(performance.now() / 1600) % L.GLT_TOP.length] : v.slice(3); let out = null; try { out = L.gltRender(n, P, Q, clamp(p, 0, 1), w, hh); } catch (_) { L.glt().bad.add(n); } if (out) g.drawImage(out, 0, 0, w, hh); else { const t = c.closest('.vid-trt'); if (t) t.hidden = true; } }
    g.restore(); };
  const big = h('canvas.vid-trbig', { width: BW, height: BH, 'aria-label': '고른 넘김 크게 보기' }), nameEl = h('b'), list = trList();
  const dur = h('input.num', { type: 'number', min: 0.1, max: 5, step: 0.1, value: F.d, 'aria-label': '넘김 길이 (초)', onchange: e => { F.d = +clamp(+e.target.value || 0.4, 0.1, 5).toFixed(2); e.target.value = F.d; if (F.v !== 'none') apply('넘김 길이'); } });
  const tiles = list.map(([v, t]) => h('button.vid-trt', { 'data-v': v, 'data-q': (t + ' ' + v).toLowerCase(), title: t, 'aria-pressed': String(v === F.v), onclick: () => pick(v), ondblclick: () => d.close() }, h('canvas', { width: TW, height: TH }), h('span', null, t)));
  const grid = h('div.vid-trg', { role: 'group', 'aria-label': '넘김 모양' }, tiles);
  const q = h('input.text', { type: 'search', placeholder: '찾기 (예: 밀기, 하트, 큐브, 글리치)', 'aria-label': '넘김 찾기', oninput: () => { const k = q.value.trim().toLowerCase(); tiles.forEach(t => { t.hidden = !!k && !t.dataset.q.includes(k); }); } });
  const mark = () => { tiles.forEach(t => { const on = t.dataset.v === F.v; t.classList.toggle('on', on); t.setAttribute('aria-pressed', String(on)); }); nameEl.textContent = trName(F.v) + (F.v === 'none' ? '' : ` · ${F.d}초`); };
  function apply(label) {
    const L = onlyNew ? [] : S().filter(x => ids.includes(x.id)), was = JSON.stringify([L.map(trOf), s.ntr]);
    L.forEach(x => setTr(x, F.v, F.d)); if (onlyNew || F.nw) s.ntr = { k: F.v, d: F.d };
    mark(); if (JSON.stringify([L.map(trOf), s.ntr]) === was) return;   // 같은 것을 또 누르면(두 번 누르기) 기록을 더 쌓지 않아요
    commit(label || (onlyNew ? '새 장면 넘김' : '장면 넘김'));
    if (F.v !== 'none' && L.some(x => x.dur < F.d)) toast('장면이 넘김보다 짧아서 넘김이 다 보이지 않아요. 장면을 늘리거나 넘김 길이를 줄여 주세요.');
  }
  function pick(v) { F.v = v; if (v.startsWith('gl:') && F.d < 0.6) { F.d = 0.8; dur.value = F.d; } apply(); t0 = performance.now(); }   // 특수 넘김은 짧으면 잘 안 보여서 0.8초로 (8.x처럼)
  // 크게 보기: 고른 넘김을 실제 길이로 되풀이 (앞뒤로 0.5초 쉬어요). 칸은 마우스를 올린 것만 움직여요
  let t0 = performance.now(), hov = null, raf = 0;
  const loop = now => { if (!big.isConnected) return; raf = requestAnimationFrame(loop);
    const D = F.v === 'none' ? 0.6 : F.d, u = ((now - t0) / 1000) % (D + 1); paintTr(big, F.v, (u - 0.5) / D, A2, B2);
    if (hov) paintTr(hov.firstChild, hov.dataset.v, ((now / 1000) % 1.6) / 1.2, A, B); };
  grid.addEventListener('pointerover', e => { const t = e.target.closest('.vid-trt'); if (t === hov) return; if (hov) paintTr(hov.firstChild, hov.dataset.v, 0.42, A, B); hov = t; });
  grid.addEventListener('pointerleave', () => { if (hov) paintTr(hov.firstChild, hov.dataset.v, 0.42, A, B); hov = null; });
  const queue = [...tiles], first = () => { if (!grid.isConnected && queue.length < tiles.length) return; const st = performance.now(); while (queue.length && performance.now() - st < 20) { const t = queue.shift(); paintTr(t.firstChild, t.dataset.v, 0.42, A, B); } if (queue.length) setTimeout(first, 0); };   // 칸 그림은 조금씩 (창이 바로 떠요)
  const d = dialog({ title: onlyNew ? '새 장면 넘김 고르기' : '장면 넘김 고르기', wide: true, onClose: () => cancelAnimationFrame(raf), body: h('div.vid-trd', null,
    h('div.vid-trtop', null, big, h('div.vid-trside', null,
      h('p.dlg-text', null, onlyNew ? '앞으로 넣는 장면에 들어갈 넘김이에요. 움짤·영상의 장 사이에는 넣지 않아요.' : x0 && i0 > 0 ? `${i0}번 장면에서 ${i0 + 1}번 장면으로 넘어가는 모양이에요${ids.length > 1 ? ` (고른 장면 ${ids.length}개에 함께)` : ''}. 칸을 누르면 바로 들어가고, 왼쪽에서 크게 움직여 봐요.` : '첫 장면은 앞 장면이 없어서 넘김이 보이지 않아요. 다른 장면을 골라 주세요.'),
      nameEl, h('label.field', null, h('span.field-name.w', null, '넘김 길이'), dur, h('span.field-unit', null, '초')),
      onlyNew ? null : h('label.check', { title: '앞으로 넣는 장면에도 이 넘김이 들어가요' }, h('input', { type: 'checkbox', 'aria-label': '새로 넣는 장면에도', onchange: e => { F.nw = e.target.checked; if (F.nw) apply('새 장면 넘김'); } }), '새로 넣는 장면에도'))),
    q, grid),
    buttons: [{ label: '넘김 없애기', run: () => { pick('none'); return false; } }, ...(onlyNew ? [] : [{ label: '모든 장면 사이에 같게', run: () => { transAll(F.v, F.d); mark(); return false; } }]), { label: '닫기', primary: true }] });
  mark(); first(); raf = requestAnimationFrame(loop); q.focus();
}

export const cues = () => CUES;   // 시험용: 프레임 연출 목록
export const seek = t => { V.t = t; emit(); };   // 재생 막대를 옮겨요
// 시험용: 지금 시각·고른 장면·고른 것·시간 막대 크기, 미리보기의 고른 테두리(화면 px: 가운데·반폭·반높이·각도·여백)
export const view = () => { const s = seqOf(), r = cv && cv.getBoundingClientRect(), G = s && cv ? selGeo(s, cv.width, cv.height) : null, k = r ? r.width / cv.width : 1;
  return { t: V.t, sel: [...V.sel], focus: V.focus, pps: V.pps, playing: V.playing, rate: V.rate, box: G && { x: r.left + G.cx * k, y: r.top + G.cy * k, hw: G.hw * k, hh: G.hh * k, rot: G.rot || 0, m: (G.m || 0) * k, knob: G.fixed ? null : knobY(G, 1 / k, cv.width, cv.height) * k } }; };
// 장면의 화면 움직임(다가가기·흐르기)을 같은 모양의 움직임 점 두 개로 바꿔요. 나눌 때 움직임이 이어지게 쓰여요
function movesToKeys(x) {
  if ((x.keys && x.keys.length) || !x.move) return;
  const a = (x.moveAmt ?? 12) / 100, z = 100 * (1 + a), m = a * 50, B = sceneBase(x);   // 그림 자리(옮기기·크기·각도)를 바꿔 둔 장면은 그 자리에서 움직여요
  const P = { in: [[100, 0, 0], [z, 0, 0]], out: [[z, 0, 0], [100, 0, 0]], left: [[z, m, 0], [z, -m, 0]], right: [[z, -m, 0], [z, m, 0]], up: [[z, 0, m], [z, 0, -m]], down: [[z, 0, -m], [z, 0, m]] }[x.move];
  if (!P) return;
  x.keys = P.map(([zoom, kx, ky], i) => ({ t: i ? x.dur : 0, zoom: +(B.zoom * zoom / 100).toFixed(3), x: B.x + kx, y: B.y + ky, rot: B.rot })); delete x.move; delete x.moveAmt;
}
// 장면을 d1초에서 둘로: 뒤 조각은 앞 조각이 끝난 모습에서 그대로 이어서 움직여요 (처음부터 다시 시작하지 않게)
// 점은 같은 곡선을 쓰도록 나눠 가져요. 앞 조각은 다음 점 하나를, 뒤 조각은 바로 앞 점 하나를 장면 밖에 남겨요
function splitKeys(x, y, d1) {
  const K = keysOf(x); if (!K.length) return;
  const base = sceneBase(x), next = K.find(q => q.t > d1 + 1e-6), sh = K.map(q => ({ ...q, t: +(q.t - d1).toFixed(4) }));
  x.keys = [...K.filter(q => q.t <= d1 + 1e-6), ...(next ? [next] : [])].map(q => ({ ...q }));
  const before = sh.filter(q => q.t < -1e-6), anchor = before.length ? before[before.length - 1] : { t: -d1, ...base };
  for (const k of ['zoom', 'x', 'y', 'rot']) if (anchor[k] == null) anchor[k] = +valAt(base[k], K, anchor.t + d1, k).toFixed(3);
  y.keys = [anchor, ...sh.filter(q => q.t >= -1e-6)];
}
function splitAt(t) {
  const s = seqOf(); if (!s) return false; let a = 0;
  for (const x of s.scenes) {
    if (t + 1e-9 < a + x.dur) {
      const d1 = +(t - a).toFixed(3); if (d1 < 0.05 || x.dur - d1 < 0.05) { toast('장면 경계와 너무 가까워서 나누지 않았어요.'); return false; }
      movesToKeys(x);
      const i = s.scenes.indexOf(x), y = { ...JSON.parse(JSON.stringify(x)), id: uid('s'), dur: +(x.dur - d1).toFixed(3), fade: 0 }; delete y.trans;
      splitKeys(x, y, d1); if (x.clip || x.seq) y.from = +((x.from || 0) + d1).toFixed(3); if (x.seq && x.loop && y.from >= seqLen(x)) y.from = +(y.from % seqLen(x)).toFixed(3);
      if (x.mvCam) {
        const at = d1 / x.dur;
        y.mvCam = cameraSlice(x.mvCam, at, 1); x.mvCam = cameraSlice(x.mvCam, 0, at);
      }
      if (x.ramp) rampSplit(x, y, d1);   // 빠르기 그래프도 나눠 가져요
      x.dur = d1; s.scenes.splice(i + 1, 0, y); V.sel = new Set([y.id]); commit('장면 나누기'); return true;
    }
    a += x.dur;
  }
  return false;
}
// MV 꾸미기 모음(ui/mvdeck.js)에 건네는 것: 입히는 법은 예전 자리(오른쪽 칸 단추·목록)와 같아요 (같은 대상, 같은 되돌리기 이름, 한 번)
const deckApi = () => ({
  seqOf, curItem, picks, sceneNow, startOf, total, renderSeq, textPic, overClipSize, PIC_FS, CUE_KEYS, TPRE, myLooks, showOver, addTextOver, applyPre, wearLook, pickCue,
  fxKinds: () => fxLib().FX_KINDS, FX_PRE, FX_ICON, fxNew, addFx, addFxPre,   // 효과 넣기 창과 같은 효과 (검수 23)
  t: () => V.t, pause: () => { if (V.playing) play(false); }, bitmap: id => state.bitmaps.get(id),
  dress: (o, L) => { const P = L.look || {}; for (const k of MINE) { delete o[k]; if (P[k] != null) o[k] = JSON.parse(JSON.stringify(P[k])); } for (const k of ['ain', 'aloop', 'aout']) if (o[k] && isMy(o[k].n)) o[k].n = liveName(o[k].n); return o; },   // 미리보기용 wearLook 앞부분 (작업·글꼴은 건드리지 않아요)
  pre: (o, P) => { applyPre(o, P); commit('빠른 꾸미기'); },
  mine: (o, L) => { wearLook(o, L); commit('내 꾸밈 입히기'); },
  studio: (s, x, o, id) => { V.mvPreset = id; mvPresetDialog(s, x, o); },   // 부분 적용 창을 그 프리셋으로
  cam: (s, x, id) => { if (id) x.mvCam = shot(id); else { delete x.mvCam; V.cameraEdit = null; } commit('MV 카메라 경로'); },   // cameraPanel의 setPath와 같게 (재생은 창 안 큰 화면으로)
  look: (s, x, v) => { delete x.mvGrade; if (v) x.mvLook = v; else delete x.mvLook; commit('MV 장면 색감'); },
  grade: (s, x, v) => { x.mvGrade = { ...(x.mvGrade || {}), look: v }; delete x.mvLook; commit('MV 색감'); },   // mvSceneRows의 set과 같게
  frame: (s, x, v) => { x.mvFrame = { ...(x.mvFrame || {}), kind: v }; commit('MV 화면 장식'); },
});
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
  // 영상 메뉴는 넣기 → 글자·자막 → 재생 → 장면 → 내보내기 순서예요 (자주 쓰는 '파일 넣기'가 맨 위에).
  // 덜 쓰는 것은 sub 이름끼리 옆으로 펼치는 작은 메뉴에 모아요 (720p 화면에서도 메뉴가 넘치지 않게). 명령 찾기(Ctrl+K)에는 모두 그대로 있어요
  // 컴퓨터 파일·다른 작업실에서 장면으로 (8.x '사진·움짤·영상 넣기', '지금 페이지'처럼)
  const pickFiles = () => { if (settings.get('room') !== 'video') settings.set('room', 'video'); const i = h('input', { type: 'file', multiple: true, accept: 'image/*,video/*,audio/*,.gif,.webp,.mkv,.mov,.m4v,.mp3,.wav,.m4a' }); i.onchange = () => { if (i.files.length) addFiles([...i.files], insAt()); }; i.click(); };
  addCmd({ id: 'video.open', title: '파일을 장면으로 넣기… (그림·영상·움짤·소리)', menu: '영상', group: 'in', keys: 'Ctrl+O', words: '열기 불러오기 추가 png jpg 사진 mp4 gif mp3 소리', run: pickFiles });
  const overOn = () => inRoom() && !!curItem() && curItem().k === 'over';
  addCmd({ id: 'video.layerTop', title: '고른 레이어 맨 앞으로', menu: null, group: 'item', keys: 'Ctrl+Shift+]', words: '맨 위 순서 앞으로 가져오기', enabled: overOn, run: () => zItem(true) });
  addCmd({ id: 'video.layerUp', title: '고른 레이어 한 칸 앞으로', menu: null, group: 'item', keys: 'Ctrl+]', words: '위로 순서', enabled: overOn, run: () => zStep(1) });
  addCmd({ id: 'video.layerDown', title: '고른 레이어 한 칸 뒤로', menu: null, group: 'item', keys: 'Ctrl+[', words: '아래로 순서', enabled: overOn, run: () => zStep(-1) });
  addCmd({ id: 'video.layerBottom', title: '고른 레이어 맨 뒤로', menu: null, group: 'item', keys: 'Ctrl+Shift+[', words: '맨 아래 순서 뒤로 보내기', enabled: overOn, run: () => zItem(false) });
  addCmd({ id: 'video.addPicked', title: '보관함에서 고른 것을 장면으로 (영상은 클립, 소리는 소리 줄)', menu: '영상', group: 'in', enabled: () => picked.size > 0, run: () => placeFromBin([...picked]) });
  addCmd({ id: 'video.import', title: '영상·움짤 파일 불러오기… (영상은 클립 하나로)', menu: '영상', group: 'in', sub: '종류별로 불러오기', words: 'mp4 gif webp 불러오기 클립', run: () => importClip() });
  addCmd({ id: 'video.importFrames', title: '영상을 한 장씩 장면으로 풀어 불러오기…', menu: '영상', group: 'in', sub: '종류별로 불러오기', words: 'mp4 프레임 움짤처럼 장면 나누기', run: () => importClip(true) });
  addCmd({ id: 'video.audio', title: '소리 파일 넣기…', menu: '영상', group: 'in', sub: '종류별로 불러오기', words: '음악 배경음 더빙 mp3 wav', run: () => { const i = h('input', { type: 'file', accept: 'audio/*' }); i.onchange = async () => { const f = i.files[0]; if (!f) return; const w = await soundCheck(f); if (!w) return badSounds([f.name]); const s = ensureSeq(), id = uid('a'); PEAKS.set(id, w); await idb.put('blobs', 'aud:' + id, f); ownTracks(s).push({ id, name: f.name, vol: 1, t0: ownTracks(s).length ? +V.t.toFixed(2) : 0, from: 0 }); V.focus = { k: 'aud', id }; commit('소리 넣기'); toast(`'${f.name}' 파일을 넣었어요. 재생하면 같이 들려요.`); }; i.click(); } });
  addCmd({ id: 'video.fromCut', title: '컷 작업실 페이지를 장면으로 넣기…', menu: '영상', group: 'in', words: '지금 페이지 컷마다 말풍선 웹툰 홍보 쇼츠', enabled: () => (state.project.pages || []).length > 0, run: fromCutDialog });
  addCmd({ id: 'video.fromImage', title: '이미지 작업실 그림판을 장면으로 넣기', menu: '영상', group: 'in', words: '지금 그림 캔버스 흰칠 글자 레이어 합쳐서', enabled: () => !!canvasOf(), run: sendImage });
  addCmd({ id: 'video.addText', title: '지금 시각에 글자 얹기', menu: '영상', group: 'add', keys: 'T', words: '자막 스티커 타이틀 텍스트', enabled: () => !!seqOf() && seqOf().scenes.length > 0, run: () => addTextOver() });
  addCmd({ id: 'video.addStyled', title: `꾸민 글자 얹기… (빠른 꾸미기 ${TPRE.length}가지)`, menu: '영상', group: 'add', words: '예능 자막 네온 타자기 프리셋 스타일', enabled: () => !!seqOf() && seqOf().scenes.length > 0, run: () => openDeck({ tab: 'look', mode: 'new' }) });   // MV 꾸미기 모음의 '글자 꾸밈' 칸에서 새 글자로
  addCmd({ id: 'video.mvDeck', title: 'MV 꾸미기 모음… (연출·꾸밈·프리셋·카메라·효과 한곳에서)', menu: '영상', group: 'add', words: '프레임 연출 둘러보기 빠른 꾸미기 내 꾸밈 mv 프리셋 공간 카메라 색감 장식 즐겨찾기 최근 찾기 모션 효과 애니메이션', enabled: () => inRoom() && !!seqOf() && (seqOf().scenes.length > 0 || !!curItem()), run: () => openDeck() });
  addCmd({ id:'video.mvStudio',title:'MV 프리셋 불러오기…',menu:'영상',group:'add',words:'부분 프리셋 색감 카메라 글꼴 폰트 세로 조판',enabled:any,run:()=>{const s=seqOf(), f=curItem();if(s)mvPresetDialog(s,picks(s)[0],f?.k==='over'?f.o:null);} });
  addCmd({ id: 'video.addFx', title: '효과 넣기… (눈·번쩍·카메라 화면·빠른 묶음)', menu: '영상', group: 'add', words: '파티클 눈 비 벚꽃 하트 번쩍 흔들림 캠코더 cctv 레터박스 fx 효과 묶음', enabled: any, run: fxDialog });
  addCmd({ id: 'video.addCap', title: '지금 시각에 자막 넣기', menu: '영상', group: 'add', words: '자막 subtitle caption', enabled: () => !!seqOf(), run: () => { const s = seqOf(), id = uid('k'), T = total(s), t0 = +(V.t >= T - 0.05 ? 0 : V.t).toFixed(2); (s.caps || (s.caps = [])).push({ id, text: '자막', t0, dur: +Math.max(0.5, Math.min(2, T - t0 || 2)).toFixed(2), pos: 'bottom', size: 5 }); V.focus = { k: 'cap', id }; if (cv) wantFocus = id; commit('자막 넣기'); } });
  addCmd({ id: 'video.addEmoji', title: '지금 시각에 이모지 얹기…', menu: '영상', group: 'add', sub: '더 얹기·자막', words: '스티커 하트 emoji', enabled: () => !!seqOf() && seqOf().scenes.length > 0, run: () => { const d = dialog({ title: '이모지 얹기', body: h('div.emoji-grid', null, fxLib().EMOJIS.map(em => h('button.emoji', { 'aria-label': em, onclick: () => { d.close(); addTextOver({ text: em, sw: 0, bold: false, y: 40, fs: 14, aloop: { n: 'pulse', d: 1.2 } }, '이모지 얹기'); wantFocus = null; } }, em))), buttons: [{ label: '닫기' }] }); } });
  addCmd({ id: 'video.addOver', title: '보관함에서 고른 그림을 장면 위에 얹기', menu: '영상', group: 'add', sub: '더 얹기·자막', words: '로고 스티커 워터마크 오버레이', enabled: () => picked.size > 0 && !!seqOf() && seqOf().scenes.length > 0, run: async () => { const s = seqOf(), T = total(s), t0 = +(V.t >= T - 0.05 ? 0 : V.t).toFixed(2); let last = null;
    const ps = await swapEdited(pics()); if (!ps) return;   // 흰칠한 그림이 가리기 전 원본으로 얹히지 않게 장면 놓기처럼 한 번 물어요 (검수 1번)
    for (const id of [...picked]) { const m = state.project.media.find(q => q.id === id); if (!isAvMedia(m)) continue; const f = await binFile(m); if (!f) continue; if (m.type === 'audio') await addSounds([{ blob: f, name: m.name, t0: V.t }], '소리 넣기'); else await addOverClip(f); }   // 영상은 위 레이어 영상으로, 소리는 소리 줄로
    ps.forEach((id, i) => { last = { id: uid('o'), mediaId: id, t0, dur: +Math.min(2, Math.max(0.5, T - t0)).toFixed(2), x: 50 + i * 3, y: 50 + i * 3, size: 30, opacity: 1 }; (s.overs || (s.overs = [])).push(last); ensureBitmap(id); }); if (last) { V.focus = { k: 'over', id: last.id }; commit('그림 얹기'); } } });
  vpicInit({ V, grabbing, draw, inRoom, seqOf, total, picTargets });   // 그림 쪽 더하기의 명령 (영상 얹기·색 보정·서서히 바뀌는 빠르기)
  addCmd({ id: 'video.capsPerScene', title: '장면마다 자막 한 줄씩 만들기', menu: '영상', group: 'cap', sub: '더 얹기·자막', words: '자막 한꺼번에 장면별', enabled: any, run: capsPerScene });
  addCmd({ id: 'video.srtIn', title: 'SRT 자막 파일 불러오기…', menu: '영상', group: 'cap', sub: '더 얹기·자막', words: 'srt vtt 자막 파일 열기', enabled: () => inRoom() || !!seqOf(), run: srtIn });
  addCmd({ id: 'video.srtOut', title: '자막을 SRT 파일로 저장', menu: '영상', group: 'cap', sub: '더 얹기·자막', words: 'srt 자막 파일 내보내기', enabled: () => !!seqOf() && (seqOf().caps || []).length > 0, run: srtOut });
  addCmd({ id: 'video.play', title: '재생·멈춤', menu: '영상', group: 'play', keys: 'Space', enabled: () => inRoom() && !!seqOf() && noForm(), run: () => play(!V.playing) });
  addCmd({ id: 'video.home', title: '처음으로', menu: '영상', group: 'play', sub: '재생 막대 옮기기', keys: 'Home', enabled: keyOk, run: () => seekTo(0) });
  addCmd({ id: 'video.end', title: '끝으로 (마지막 장)', menu: '영상', group: 'play', sub: '재생 막대 옮기기', keys: 'End', enabled: keyOk, run: () => seekTo(lastFrameT(seqOf())) });
  addCmd({ id: 'video.stepBack', title: '한 장 뒤로', menu: '영상', group: 'play', sub: '재생 막대 옮기기', keys: 'ArrowLeft', words: '프레임 이전', enabled: keyOk, run: () => step(-1) });
  addCmd({ id: 'video.stepFwd', title: '한 장 앞으로', menu: '영상', group: 'play', sub: '재생 막대 옮기기', keys: 'ArrowRight', words: '프레임 다음', enabled: keyOk, run: () => step(1) });
  addCmd({ id: 'video.stepBack5', title: '다섯 장 뒤로', menu: null, keys: 'Shift+ArrowLeft', words: '프레임 5', enabled: keyOk, run: () => step(-5) });
  addCmd({ id: 'video.stepFwd5', title: '다섯 장 앞으로', menu: null, keys: 'Shift+ArrowRight', words: '프레임 5', enabled: keyOk, run: () => step(5) });
  addCmd({ id: 'video.prevCut', title: '앞 장면 경계로', menu: '영상', group: 'play', sub: '재생 막대 옮기기', keys: 'ArrowUp', words: '이전 장면 처음', enabled: keyOk, run: () => cutTo(-1) });
  addCmd({ id: 'video.nextCut', title: '다음 장면 경계로', menu: '영상', group: 'play', sub: '재생 막대 옮기기', keys: 'ArrowDown', words: '다음 장면 처음', enabled: keyOk, run: () => cutTo(1) });
  addCmd({ id: 'video.shuttleBack', title: '거꾸로 감기 (또 누르면 더 빨리)', menu: null, keys: 'J', words: '되감기 jkl', enabled: any, run: () => shuttle(-1) });
  addCmd({ id: 'video.shuttleStop', title: '멈추기', menu: null, keys: 'K', words: 'jkl 정지', enabled: any, run: () => shuttle(0) });
  addCmd({ id: 'video.shuttleFwd', title: '빨리 감기 (또 누르면 더 빨리)', menu: null, keys: 'L', words: '재생 jkl 2배', enabled: any, run: () => shuttle(1) });
  addCmd({ id: 'video.zoomIn', title: '시간 막대 크게 보기', menu: null, keys: '=', words: '확대 타임라인', enabled: any, run: () => zoomTo(V.pps * 1.5) });
  addCmd({ id: 'video.zoomOut', title: '시간 막대 작게 보기', menu: null, keys: '-', words: '축소 타임라인', enabled: any, run: () => zoomTo(V.pps / 1.5) });
  addCmd({ id: 'video.zoomFit', title: '시간 막대 전체 보기', menu: null, group: 'view', keys: '\\', words: '맞추기 타임라인', enabled: any, run: () => { zoomTo(fitPps()); if (UI) UI.strip.scrollLeft = 0; } });
  addCmd({ id: 'video.split', title: '지금 시각에서 장면 나누기', menu: '영상', group: 'scene', keys: 'Ctrl+B', words: '자르기 컷 split ctrl+k', enabled: () => { const s = seqOf(); return !!s && V.t > 0.05 && V.t < total(s) - 0.05; }, run: () => splitAt(V.t) });
  // 넘김: 고른 장면(없으면 재생 막대가 있는 장면)으로 넘어올 때
  const trIds = () => { const s = seqOf(), L = picks(s); if (L.length) return L.map(x => x.id); const n = sceneNow(s), i = n ? s.scenes.indexOf(n.x) : -1; return i > 0 ? [n.x.id] : s.scenes[1] ? [s.scenes[1].id] : []; };
  addCmd({ id: 'video.trans', title: '장면 넘김 고르기…', menu: '영상', group: 'scene', words: '전환 트랜지션 페이드 서서히 밀기 번쩍 특수 넘기기', enabled: any, run: () => transDialog(trIds()) });
  addCmd({ id: 'video.transAll', title: '모든 장면 사이에 같은 넘김', menu: null, group: 'trans', words: '전환 한꺼번에 페이드 서서히', enabled: () => any() && seqOf().scenes.length > 1, run: () => { const s = seqOf(), x = picks(s)[0], [v, d] = x && x.fade > 0 ? trOf(x) : [ntrOf(s).k, ntrOf(s).d]; transAll(v, d || 0.4); } });
  addCmd({ id: 'video.transNone', title: '고른 장면 넘김 없애기', menu: null, group: 'trans', words: '전환 없애기 바로 넘기기 컷', enabled: () => has() && picks(seqOf()).some(x => x.fade > 0), run: () => { picks(seqOf()).forEach(x => setTr(x, 'none')); commit('넘김 없애기'); } });
  addCmd({ id: 'video.aiVideo', title: '고른 장면을 AI 영상으로 바꾸기… (제미나이)', menu: null, group: 'scene', words: '움직이는 영상 omni 장면 바꾸기', enabled: () => { const L = inRoom() && seqOf() ? picks(seqOf()) : []; return L.length === 1 && !!L[0].mediaId; }, run: async () => { const x = picks(seqOf())[0], b = await ensureBitmap(x.mediaId); if (!b) return; const m = state.project.media.find(q => q.id === x.mediaId); (await import('../ui/geminitools.js')).videoFrom({ pic: toCanvas(b), name: m ? m.name.replace(/\.[a-z0-9]+$/i, '') : '장면', scene: x.id }); } });
  const picName = id => { const m = state.project.media.find(q => q.id === id); return m ? m.name.replace(/\.[a-z0-9]+$/i, '') : '장면'; };
  addCmd({ id: 'video.aiBridge', title: '앞뒤 장면 잇기… (AI 영상, 제미나이)', menu: null, group: 'scene', words: '첫 장면 끝 장면 이어 주기 사이 영상 omni 연결 전환', enabled: () => inRoom() && !!bridgePair(), run: async () => { const [a, b] = bridgePair(), A = await ensureBitmap(a.mediaId), B = await ensureBitmap(b.mediaId); if (!A || !B) return; (await import('../ui/geminitools.js')).videoFrom({ pic: toCanvas(A), name: picName(a.mediaId), mode: 'pair', end: { pic: toCanvas(B), name: picName(b.mediaId) }, bridge: { a: a.id, b: b.id } }); } });
  const item = () => inRoom() && !!curItem();
  addCmd({ id: 'video.dupItem', title: '고른 자막·글자·효과·소리 복제', menu: null, group: 'item', keys: 'Ctrl+D', words: '얹는 것 복사', enabled: item, run: dupItem });
  addCmd({ id: 'video.delItem', title: '고른 자막·글자·효과·소리 지우기', menu: null, group: 'item', words: '얹는 것 빼기 삭제 delete', enabled: item, run: delItem });
  addCmd({ id: 'video.playItem', title: '고른 것이 나오는 부분만 재생', menu: null, group: 'item', words: '미리 보기 한 번', enabled: item, run: playItem });
  addCmd({ id: 'video.lookImport', title: '꾸밈 파일 불러오기…', menu: null, words: '내 꾸밈 스타일 프리셋 불러오기 가져오기 파일 potelook 움직임', enabled: () => inRoom(), run: () => lookImport() });
  addCmd({ id: 'video.saveLook', title: '고른 글자 꾸밈을 내 꾸밈으로 저장…', menu: null, group: 'item', words: '내 스타일 프리셋 저장 글자 모양', enabled: () => inRoom() && !!curItem() && V.focus.k === 'over' && curItem().o.text != null, run: () => saveLook(curItem().o) });
  addCmd({ id: 'video.audFit', title: '고른 소리를 전체 길이에 깔기', menu: null, group: 'item', words: '배경음 반복 되풀이 bgm loop', enabled: () => inRoom() && !!curItem() && V.focus.k === 'aud', run: audFit });
  const soundApi = { V, inRoom, seqOf, total, picks, curItem, audioBuffer, focusItem, maxDur, tracksOf, ownTracks };   // 소리·자동 자막 쪽에 건네는 작업실 안쪽 것
  registerSoundCmds(soundApi);   // 소리 끄기·서서히·박자에 장면 맞추기 (vsound.js)
  registerAutocapCmds(soundApi);   // 자동 자막 (ui/vautocap.js)
  registerCloneCmds(soundApi);   // 영상에서 움직임 따오기 (ui/vclone.js)
  registerDeck(deckApi());   // MV 꾸미기 모음 (ui/mvdeck.js)
  addCmd({ id: 'video.dup', title: '장면 복제', menu: '영상', group: 'scene', keys: 'Ctrl+D', enabled: () => has() && !V.focus, run: () => { const s = seqOf(), made = []; [...s.scenes].forEach(x => { if (!V.sel.has(x.id)) return; const y = { ...JSON.parse(JSON.stringify(x)), id: uid('s') }; s.scenes.splice(s.scenes.indexOf(x) + 1, 0, y); made.push(y.id); }); V.sel = new Set(made); commit(made.length > 1 ? `장면 ${made.length}개 복제` : '장면 복제'); } });   // 움직임 점까지 따로 복사해요 (복제본을 고쳐도 원본은 그대로)
  addCmd({ id: 'video.picCenter', title: '장면 그림 가운데로', menu: null, group: 'pic', words: '위치 가운데 정렬', enabled: any, run: () => picSet('center') });
  addCmd({ id: 'video.picReset', title: '장면 그림 원래대로 (자리·크기·회전)', menu: null, group: 'pic', words: '초기화 위치 크기 회전 뒤집기', enabled: any, run: () => picSet('reset') });
  addCmd({ id: 'video.picAll', title: '장면 그림 자리를 모든 장면에 같게', menu: null, group: 'pic', words: '위치 크기 회전 한꺼번에', enabled: any, run: () => picSet('all') });
  addCmd({ id: 'video.delete', title: '장면 지우기', menu: '영상', group: 'scene', enabled: has, run: () => { const s = seqOf(); s.scenes = s.scenes.filter(x => !V.sel.has(x.id)); V.sel.clear(); commit('장면 지우기'); } });
  addCmd({ id: 'video.interp', title: 'AI 중간 장면 넣기…', menu: '영상', group: 'scene', words: '보간 부드럽게 rife 2배 4배 8배 슬로모션 프레임', enabled: () => any() && seqOf().scenes.length > 1, run: () => interpDialog() });
  // 여러 장면 한꺼번에 (메뉴가 길어지지 않게 명령 찾기·장면 오른쪽 단추 메뉴·오른쪽 칸에 둬요)
  const many = () => has() && V.sel.size > 1;
  addCmd({ id: 'video.speed', title: '고른 장면 빠르기 바꾸기…', menu: null, group: 'batch', words: '속도 배속 느리게 빠르게 0.5배 2배 슬로모션', enabled: has, run: speedDialog });
  addCmd({ id: 'video.reverse', title: '고른 장면 거꾸로 (순서 뒤집기)', menu: null, group: 'batch', words: '역재생 뒤집기 reverse', enabled: many, run: reverseScenes });
  addCmd({ id: 'video.boomerang', title: '부메랑 (갔다가 거꾸로 돌아오기)', menu: null, group: 'batch', words: '왕복 핑퐁 boomerang 되돌아오기', enabled: many, run: boomerang });
  addCmd({ id: 'video.thin', title: '반으로 솎기 (장 수는 반, 길이는 그대로)', menu: null, group: 'batch', words: '프레임 줄이기 솎아내기 가볍게', enabled: many, run: thinScenes });
  addCmd({ id: 'video.plain', title: '고른 장면 효과 없이 (화면 움직임·넘김 빼기)', menu: null, group: 'batch', words: '움직임 넘김 지우기 초기화', enabled: has, run: plainScenes });
  addCmd({ id: 'video.explode', title: '이 영상·움직임 장면을 한 장씩 풀기…', menu: null, group: 'scene', words: '클립 프레임 나누기 풀기 장면들로 움직임', enabled: () => { const L = inRoom() && seqOf() ? picks(seqOf()) : []; return L.length === 1 && !!(L[0].clip || L[0].seq); }, run: () => { const x = picks(seqOf())[0]; return x.seq ? explodeSeq(x) : explodeClip(x); } });
  addCmd({ id: 'video.bundle', title: '고른 장면을 한 장면으로 묶기 (움직임 장면)', menu: null, group: 'batch', words: '움짤 프레임 합치기 묶음 하나로 gif', enabled: many, run: bundleScenes });
  addCmd({ id: 'video.rig', title: '고른 장면을 캐릭터 움직이기로 고치기…', menu: '영상', group: 'scene', sub: '장면 더', words: '리깅 뼈대 움직임 캐릭터 애니메이션 장면 바꾸기', enabled: () => { const L = inRoom() && seqOf() ? picks(seqOf()) : []; return L.length === 1 && !!(L[0].rig || L[0].mediaId); }, run: () => rigScene(picks(seqOf())[0]) });
  addCmd({ id: 'video.selectAll', title: '장면 모두 고르기', menu: '영상', group: 'pick', sub: '장면 더', keys: 'Ctrl+A', enabled: any, run: () => { V.focus = null; V.sel = new Set(seqOf().scenes.map(x => x.id)); emit(); } });
  addCmd({ id: 'video.deselect', title: '고르기 풀기', menu: '영상', group: 'pick', sub: '장면 더', keys: 'Escape', words: '선택 해제', enabled: () => inRoom() && (V.sel.size > 0 || !!V.focus), run: () => { if (V.focus) V.focus = null; else V.sel = new Set(); emit(); } });   // 자막·글자를 고르고 있으면 그것부터 풀어요
  addCmd({ id: 'video.selectGroup', title: '같은 움짤·영상 장면 모두 고르기', menu: '영상', group: 'pick', sub: '장면 더', words: 'gif 묶음 프레임 고르기 선택', enabled: () => { const s = seqOf(); return any() && grpScenes(s, picks(s)[0] || (sceneNow(s) || {}).x).length > 1; }, run: selectGroup });
  addCmd({ id: 'video.left', title: '장면을 앞으로', menu: '영상', group: 'order', sub: '장면 더', enabled: has, run: () => shift(-1) });
  addCmd({ id: 'video.right', title: '장면을 뒤로', menu: '영상', group: 'order', sub: '장면 더', enabled: has, run: () => shift(1) });
  // 장면이 있는데 흐린 장면·소리 명령의 까닭 (검수 57: 장면을 안 골랐거나 자막·글자를 고른 동안). 장면이 없으면 ''라서 ui/whynot.js가 먼저 장면을 넣으라고 알려요
  const PICK = '먼저 장면 줄에서 장면을 눌러 골라 주세요', SND = '먼저 아래 소리 줄에서 소리를 눌러 골라 주세요';
  const vWhy = { 'video.dup': () => (V.focus ? '자막·글자·효과·소리를 고른 동안에는 장면을 복제하지 않아요. 장면 줄에서 장면을 눌러 골라 주세요' : PICK),
    'video.left': () => PICK, 'video.right': () => PICK, 'video.deselect': () => '고른 장면·자막·글자가 없어요',
    'video.selectGroup': () => '지금 장면은 움짤·영상을 여러 장면으로 풀어 넣은 것이 아니에요 (그런 장면을 골랐을 때 같은 것끼리 모두 골라요)',
    'video.muteScene': () => (!seqOf().scenes.some(x => x.clip) ? (tracksOf(seqOf()).length ? '장면 줄에 영상 장면이 없어요 (그림 장면에는 소리가 없어요)' : "영상 장면도 소리 파일도 없어요. 영상을 장면으로 넣거나 소리 파일을 넣으면 써요 (장면 메뉴의 '종류별로 불러오기 ▸')")
      : V.focus ? '자막·글자·효과·소리를 고른 동안에는 장면 소리를 바꾸지 않아요. 장면 줄에서 영상 장면을 눌러 골라 주세요' : '먼저 장면 줄에서 영상 장면을 골라 주세요'),
    'video.beatSync': () => "먼저 소리 파일을 넣어 주세요 (장면 메뉴의 '종류별로 불러오기 ▸ 소리 파일 넣기…')" };
  for (const id of ['video.muteSound', 'video.fadeIn', 'video.fadeOut', 'video.beatFind']) vWhy[id] = () => (tracksOf(seqOf()).length ? SND : vWhy['video.beatSync']());
  for (const [id, f] of Object.entries(vWhy)) { const c = cmd(id); if (c && !c.why) c.why = () => (any() ? f() : ''); }
  addCmd({ id: 'video.export', title: '영상 내보내기…', menu: '영상', group: 'out', keys: 'Ctrl+E', words: 'mp4 gif webp 저장 export', enabled: () => !!seqOf() && seqOf().scenes.length > 0, run: exportDialog });
  addCmd({ id: 'video.exportM', title: '', room: 'video', keys: 'Ctrl+M', of: 'video.export', enabled: () => !!seqOf() && seqOf().scenes.length > 0, run: () => run('video.export') });   // 8.x의 Ctrl+M도 같이
  addCmd({ id: 'video.snap', title: '시간 막대 자석', menu: '영상', group: 'play', keys: 'S', words: '자석 달라붙기 스냅 snap', checked: snapOn, run: () => { settings.set('vidSnap', !snapOn()); toast(snapOn() ? '자석을 켰어요. 끌면 재생 막대와 다른 끝에 달라붙어요.' : '자석을 껐어요. 끌어도 달라붙지 않아요 (S로 다시 켜요).'); } });
  addCmd({ id: 'video.frame', title: '지금 화면을 PNG로 저장', menu: '영상', group: 'out', enabled: () => !!seqOf() && seqOf().scenes.length > 0, run: async () => { const s = seqOf(), c = document.createElement('canvas'); c.width = s.w; c.height = s.h; await loadAt(s, V.t); GRAB++; try { await clipPrep(s, V.t); renderSeq(c.getContext('2d'), s, V.t, s.w, s.h); } finally { GRAB--; if (!grabbing()) closeReaders(); draw(); } const name = `${outName(s)} ${V.t.toFixed(2)}초.png`; if (await download(await canvasBlob(c, 'image/png'), name)) toast(`'${name}'로 저장했어요.`); } });
  addCmd({ id: 'video.sendCut', title: '영상 작업실로 보내기… (페이지·컷을 장면으로)', menu: '컷', group: 'send', words: '영상 장면 움짤 쇼츠 홍보', enabled: () => (state.project.pages || []).length > 0, run: fromCutDialog });
  addCmd({ id: 'video.sendImage', title: '그림판을 영상 작업실 장면으로 보내기', menu: '레이어', group: 'send', words: '영상 장면 움짤', enabled: () => !!canvasOf(), run: sendImage });
  addEventListener('keydown', e => {
    if (!cv || document.querySelector('.dlg-back, #modalRoot .modal-bg')) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyM') { stop(); run('video.export'); return; }   // 8.x의 내보내기 키도 그대로 받아요
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || (e.target.closest && e.target.closest('.menu'))) return;   // 메뉴를 고르는 중이면 Space·Delete도 메뉴 몫이에요
    const here = e.target === document.body || !!(UI && UI.room.contains(e.target));   // 보관함·기록 같은 옆 패널을 만지는 중이면 Delete는 그 패널 몫이에요 (보관함 그림 지우기)
    if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && keyOf('video.play') === 'Space') { stop(); if (seqOf()) play(!V.playing); }
    else if (e.key === 'Delete' && here && V.focus && curItem()) { stop(); delItem(); }   // 자막·글자를 고르고 있으면 그것을 지워요
    else if (e.key === 'Delete' && here && V.sel.size) { stop(); run('video.delete'); }
    else if (/^Arrow/.test(e.key) && here && !e.ctrlKey && !e.metaKey && !e.altKey && nudgeOver(e.key, e.shiftKey)) stop();   // 글자·얹는 그림을 고르고 있으면 화살표로 조금씩 옮겨요 (8.x처럼. 아니면 한 장씩·장면 경계로)
    else if (e.key === '+' && !e.ctrlKey && !e.metaKey && !e.altKey) { stop(); run('video.zoomIn'); }
  }, true);
}
