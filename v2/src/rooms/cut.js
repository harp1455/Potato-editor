// 컷 작업실 (첫 판): 페이지에 컷을 나누고 그림을 담고, 말풍선과 글자를 얹어요.
// 요소 = 컷(panel) · 말풍선(bubble) · 글자(text). 모두 페이지 좌표의 x, y, w, h를 가져요.
import { NS } from '../core/brand.js';
import { logErr } from '../core/errlog.js';
import { jo } from '../core/josa.js';
import { h, icon, clamp, drag } from '../ui/dom.js';
import { state, commit, emit, tick, uid, ensureBitmap, addMedia, hold, mediaBlob, ensureFolder } from '../core/store.js';
import { picked, pics, picOnly, sourcePick } from '../ui/bin.js';
import { swapEdited } from './edited.js';   // 그림판에서 고친(흰칠한) 그림은 고친 대로 놓을지 물어요 (검수 1번)
import { hosts } from '../ui/hosts.js';
import { settings } from '../core/settings.js';
import { addCmd, run, keysOf, baseKey, cmd, canRun } from '../core/cmd.js';
import { saveFiles, download, canvasBlob } from '../core/files.js';
import { generate } from '../api/gemini.js';
import { modelName } from '../core/models.js';   // 예상 금액 줄에는 모델 이름만 (영어 코드는 쓰지 않아요)
import { estTx, estTrImg, estDraft, estText, estMix, costRun, spentText } from '../core/cost.js';
import { dialog, toast, busy, showMenu, askText, confirmBox } from '../ui/overlay.js';
import { SHAPES, LINES, TAILS, PRESETS, drawBubbles, inBubble, insetOf } from '../core/bubble.js';
import { TEXT_STYLES, SFX_PRESETS, LOOK_KEYS, drawLettering, glyphPieces, textLayout } from '../core/lettering.js';
import { FX, FX_KEYS, MOODS, hasFx, imageFilter, drawPanelFx } from '../core/panelfx.js';
let CF = null; import('../ui/coverfit.js').then(m => { CF = m; });   // 흰칠 넓히기·흐리게 단추 (서로 불러 쓰는 고리를 피해 나중에)
import { openFontStore, myFontGroups, isMyFont, storeOption, STORE_OPT } from '../ui/fontstore.js';
import { sfxOf, switchSfx, VAR as SFX_VAR, whiteToAlpha, pickSfxFiles } from '../ui/sfxpanel.js';
import { scriptDialog as scriptDlg, scriptPlan } from '../ui/cutscript.js';   // 대사 한꺼번에 넣기 (말하는 사람·컷마다 나누기)
import { SRC, codeOf, nameKo, isMine, srcText, hasLang, putLang, stashOver, overCount, switchAll, switchEl, viewOf, isOld, typed, putShown, settleAll, moveHere, holdHidden, pinHidden } from '../core/langs.js';   // 말마다 대사 보관
import { setView, langTop, langRow, langNote, langExport, langFiles } from '../ui/cutlang.js';

const SIZES = [[800, 4000, '웹툰 세로 스크롤 (800 × 4000)'], [800, 1280, '웹툰 한 화면 (800 × 1280)'], [1000, 1414, '만화 페이지 (1000 × 1414)'], [1080, 1350, '인스타툰 세로 (1080 × 1350)'], [1080, 1920, '세로 (1080 × 1920)'], [1600, 2260, '만화 원고 (1600 × 2260)'], [1920, 1080, '가로 (1920 × 1080)'], [1080, 1080, '정사각형 (1080 × 1080)']];
const LAYOUTS = [['1', '한 컷', [[0, 0, 1, 1]]], ['2', '위아래 2컷', [[0, 0, 1, .5], [0, .5, 1, .5]]], ['3', '위아래 3컷', [[0, 0, 1, 1 / 3], [0, 1 / 3, 1, 1 / 3], [0, 2 / 3, 1, 1 / 3]]], ['4', '4컷 (2 × 2)', [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]]], ['t', '위 큰 컷 + 아래 2컷', [[0, 0, 1, .6], [0, .6, .5, .4], [.5, .6, .5, .4]]]];
const FONTS = [['', '기본 (고딕)'], ['"Pretendard", "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif', '또렷한 고딕'], ['"NanumSquareRound", "나눔스퀘어라운드", "Nanum Gothic", "Malgun Gothic", sans-serif', '둥근 고딕'], ['"Batang", "Nanum Myeongjo", "Noto Serif KR", serif', '명조'], ['"Gungsuh", serif', '궁서'], ['"Nanum Pen Script", "나눔손글씨 펜", "Comic Sans MS", cursive', '손글씨 (펜)'], ['"Nanum Brush Script", "나눔손글씨 붓", "Gungsuh", cursive', '손글씨 (붓)']];
// 글꼴 파일(TTF·OTF·WOFF): 작업에 같이 저장하고, 작업을 열 때마다 다시 올려요. 다른 컴퓨터에서 열어도 같은 글꼴로 보여요
const fontsLoaded = new Map();   // 글꼴 id → 올리는 중인 일 (내보내기 전에 다 올라올 때까지 기다려요)
function loadProjectFonts() {   // 아래 export로 영상·이미지 작업실도 이것으로 글꼴을 올려요
  return Promise.all((state.project.fonts || []).map(f => { if (!fontsLoaded.has(f.id)) fontsLoaded.set(f.id, (async () => { try { const { idb } = await import('../core/store.js'), b = await idb.get('blobs', 'font:' + f.id); if (!b) return; const ff = new FontFace(f.name, await b.arrayBuffer()); await ff.load(); document.fonts.add(ff); emit(); } catch (_) { /* 못 읽는 글꼴은 기본 글꼴로 보여요 */ } })()); return fontsLoaded.get(f.id); }));
}
function addFontFile(then) {
  const i = h('input', { type: 'file', accept: '.ttf,.otf,.woff,.woff2' }); i.onchange = async () => { const f = i.files[0]; if (!f) return;
    try { const name = f.name.replace(/\.[a-z0-9]+$/i, '').replace(/["\\]/g, '').slice(0, 40) || '내 글꼴'; if ((state.project.fonts || []).some(x => x.name === name)) { then(`"${name}"`); toast(`'${name}' 글꼴은 이미 이 작업에 있어요. 그 글꼴로 바꿨어요.`); return; }   // 같은 글꼴을 또 넣으면 두 번 저장하지 않아요
      const ff = new FontFace(name, await f.arrayBuffer()); await ff.load(); document.fonts.add(ff); const { idb } = await import('../core/store.js'), id = uid('f'); await idb.put('blobs', 'font:' + id, f); fontsLoaded.set(id, Promise.resolve()); (state.project.fonts || (state.project.fonts = [])).push({ id, name }); then(`"${name}"`); toast(`'${name}' 글꼴을 이 작업에 넣었어요.`); }
    catch (_) { toast('글꼴 파일을 읽지 못했어요. TTF, OTF, WOFF 파일을 넣어 주세요.', 'err'); } }; i.click();
}
// 내 컴퓨터 글꼴: 브라우저가 허락하면 깔려 있는 글꼴 이름을 받아 와서 목록에 더해요 (이름만 기억해요)
const localFonts = () => settings.get('localFonts') || [];
async function loadLocalFonts() {
  if (!window.queryLocalFonts) { toast('이 환경에서는 컴퓨터 글꼴 목록을 볼 수 없어요. 설치판이나 크롬·엣지에서 써 주세요.', 'err'); return; }
  try { const fs = await window.queryLocalFonts(), names = [...new Set(fs.map(f => f.family))].sort((a, b) => a.localeCompare(b, 'ko')); settings.set('localFonts', names.slice(0, 600)); emit(); toast(names.length ? `컴퓨터 글꼴 ${names.length}개를 글꼴 목록에 더했어요.` : '글꼴을 찾지 못했어요. 글꼴 접근을 허용해 주세요.'); }
  catch (_) { toast('글꼴 목록을 받지 못했어요. 글꼴 접근을 허용해 주세요.', 'err'); }
}
const TOOLS = [['pick', '고르기', 'V', 'move', '요소를 눌러 고르고 끌어 옮겨요. Shift를 누르고 누르면 여러 개를 함께 골라요(둘레 상자로 함께 키우고 돌려요). 모서리 점으로 크기를 바꿔요. 컷 안의 그림은 Alt를 누르고 끌면 옮겨지고 휠로 커져요. 묶음 안의 하나만은 Alt+누르기.'], ['panel', '컷 만들기', 'C', 'cut', '끌어서 컷을 만들어요. 보관함 그림을 컷 위로 끌면 그 컷에 담겨요.'], ['bubble', '말풍선', 'B', 'bubble', '끌어서 말풍선을 만들어요. 꼬리 끝의 점을 끌어 말하는 사람 쪽으로 돌려요.'], ['slice', '선으로 자르기', 'S', 'shape', '컷 위에 선을 그으면 그 선을 따라 컷이 둘로 나뉘어요. 비스듬히 그어도 돼요. 고른 컷이 있으면 그 컷만, 없으면 선이 지나간 컷을 모두 잘라요. 컷 사이 간격은 오른쪽에서 정해요.'], ['pen', '펜', 'P', 'brush', '페이지 위에 손으로 그려요. 타블렛은 누르는 힘으로 굵기가 바뀌고 획 끝이 가늘어져요. 이어서 그으면 한 그림으로 모여요. [ ]로 굵기를 바꿔요.'], ['cover', '가리기', 'K', 'cover', '끌어서 그 자리를 가려요. 흰칠·모자이크·흐리게와 네모·타원·붓은 오른쪽에서 골라요. E는 지우개(넘친 곳 덜어 내기, 자동 흰칠도), B는 다시 칠하기, [ ]는 붓 크기예요.'], ['text', '글자', 'T', 'text', '누른 자리에 글자를 놓아요. 오른쪽에서 내용과 모양을 바꿔요.'], ['lines', '집중선', 'L', 'lines', '끌어서 집중선을 넣어요. 가운데가 비고 가장자리에서 선이 모여들어요. 컷 위에 겹쳐 쓰면 돼요.']];
const V = { tool: 'pick', zoom: 1, ox: 0, oy: 0, fitted: null, sel: null, draft: null, folds: {} };
let cv = null, ctx = null, wrap = null;
// 값을 바꾸는 동안은 그리기만 하고, 멈추거나(0.6초) 칸을 떠나면 한 번만 기록해요. 화살표 키를 여러 번 눌러도 되돌리기는 한 번이에요
let pend = null, down = null, remQ = null;   // down: 지금 누르고 있는 곳 (손을 뗄 때까지 오른쪽 칸을 새로 그리지 않으려고). remQ: 값을 바꾸는 중에 기억해 둘 설정들 { 설정 이름: 값 } (도중에 저장하면 오른쪽 칸이 새로 그려져 기록이 끊겨서, 기록할 때 같이 저장해요)
function flush() { if (!pend) return; const p = pend; pend = null; clearTimeout(p.t); if (state.project === p.P) commit(p.label); if (remQ) { const q = remQ; remQ = null; for (const [k, v] of Object.entries(q)) settings.set(k, v); } }   // 그사이 되돌렸으면 기록하지 않아요
const setting = k => (remQ && k in remQ ? remQ[k] : settings.get(k));
const keepSet = (k, v) => { if (pend) remQ = { ...remQ, [k]: v }; else settings.set(k, v); };
function later(label) { if (pend && pend.label !== label) flush(); if (pend) clearTimeout(pend.t); pend = { label, P: state.project, t: setTimeout(flush, 600) }; }
// 견본 그림(말풍선 종류·글자 모양·내 모양)은 한 번 그린 것을 다시 써요 (누를 때마다 수십 개를 새로 그리지 않게)
const swatches = new Map();
function swatch(key, w, hh, paint) {
  let src = swatches.get(key); if (!src) { src = document.createElement('canvas'); src.width = w; src.height = hh; try { paint(src.getContext('2d')); } catch (_) { /* 견본만 비어요 */ } if (swatches.size > 300) swatches.clear(); swatches.set(key, src); }
  const c = h('canvas'); c.width = w; c.height = hh; c.getContext('2d').drawImage(src, 0, 0); return c;
}

const pages = () => state.project.pages || (state.project.pages = []);
export const pageOf = () => pages().find(p => p.id === state.project.activePage) || pages()[0] || null;
// 모양 묶음: 말풍선·글자의 생김새를 이름 붙여 두고 다른 요소에 입혀요 (작업이 달라도 같이 써요)
const LOOK = ['line', 'bw', 'bc', 'fill', 'fill2', 'fop', 'soft', 'sh', 'dbl'];   // 이어 붙인 말풍선끼리 같이 쓰는 생김새
const STYLE_KEYS = { bubble: ['shape', 'size', 'color', 'bold', 'vert', 'font', 'sw', 'sc', 'tailKind', 'tailW', 'tailBend', 'wob', ...LOOK], text: [...LOOK_KEYS, 'rot'] };
const styles = () => settings.get('cutStyles') || [];
// 페이지 한눈에 보기: 모든 페이지를 작게 늘어놓고, 눌러서 가거나 순서를 바꿔요 (긴 페이지는 윗부분만)
function overview() {
  const grid = h('div.cut-over');
  const d = dialog({ title: '페이지 한눈에 보기', wide: true, body: grid, buttons: [{ label: '닫기', primary: true }] });
  const paint = () => grid.replaceChildren(...pages().map((p, i) => { const t = h('canvas'); t.width = 220; t.height = Math.max(40, Math.min(352, Math.round(220 * p.h / p.w))); const g = t.getContext('2d'); g.scale(220 / p.w, 220 / p.w); renderPage(g, p);
    const mv = k => { pages().splice(i, 1); pages().splice(i + k, 0, p); commit('페이지 옮기기'); paint(); };
    return h('div.cut-over-item' + (p.id === (pageOf() || {}).id ? '.on' : ''), null, h('button.cut-over-pic', { title: `${p.name}${jo(p.name, '으로/로')} 가기`, onclick: () => { state.project.activePage = p.id; V.sel = null; emit(); d.close(); } }, t),
      h('div.btn-row', null, h('span.grow', null, `${i + 1}. ${p.name}`), h('button.icon-btn', { title: '앞으로 옮기기', 'aria-label': `${p.name} 앞으로 옮기기`, disabled: i === 0, onclick: () => mv(-1) }, icon('up')), h('button.icon-btn', { title: '뒤로 옮기기', 'aria-label': `${p.name} 뒤로 옮기기`, disabled: i === pages().length - 1, onclick: () => mv(1) }, icon('down')))); }));
  paint();
}
let clip = [], clipMedia = [];   // 복사해 둔 요소들과 그 요소들이 쓰는 보관함 그림 (다른 작업에 붙여도 보관함에 들어가게)
// 요소를 복사해 둬요: 컷 그림·겹친 그림·스티커·자동 흰칠 그림의 보관함 줄도 같이 (숨긴 그림은 숨긴 채로)
const keepClip = list => { clip = list.map(e => JSON.parse(JSON.stringify(e))); const ids = new Set(clip.flatMap(e => [e.mediaId, ...(e.layers || []).map(L => L.mediaId)]).filter(Boolean)); clipMedia = state.project.media.filter(m => ids.has(m.id)).map(m => ({ ...m })); };
// 붙일 작업에 없는 그림은 보관함 줄을 넣어요 (그림 파일은 같은 것을 함께 써요. 작업을 복제했을 때처럼)
const takeClipMedia = () => { const P = state.project; for (const m of clipMedia) if (!P.media.some(x => x.id === m.id)) { P.media.push({ ...m, folder: null }); mediaBlob('t:' + m.id).then(t => { if (t && !state.thumbs.has(m.id)) { state.thumbs.set(m.id, URL.createObjectURL(t)); emit(); } }); } };
const elOf = () => { const p = pageOf(); return p ? p.els.find(e => e.id === V.sel) || null : null; };
// 함께 고른 요소들: Shift를 누르고 누르면 더해져요. 맨 마지막에 누른 것이 설정을 보여 주는 요소예요.
const extra = () => (V.more && V.more.anchor === V.sel ? V.more.ids : null);
// Alt를 누르고 누르면 묶음 안의 그것 하나만 골라요 (8.x처럼). 그냥 누르면 다시 묶음째
const solo = () => !!(V.more && V.more.solo && V.more.anchor === V.sel);
const group = () => { const p = pageOf(), x = extra(); if (!p) return []; if (solo()) { const e = elOf(); return e ? [e] : []; } const base = p.els.filter(e => e.id === V.sel || (x && x.has(e.id))), gids = new Set(base.map(e => e.gid).filter(Boolean)); return gids.size ? p.els.filter(e => base.includes(e) || gids.has(e.gid)) : base; };
// 옮기고 지울 것: 고른 것 중 잠그지 않은 것 + 그 컷에 붙은 자동 흰칠 (흰칠은 잠겨 있어도 컷을 따라가요)
const movable = () => { const p = pageOf(); if (!p) return []; const base = group().filter(e => !e.lock), ids = new Set(base.map(e => e.id)); return [...base, ...p.els.filter(o => o.cz && ids.has(o.cz) && !ids.has(o.id))]; };
// 여럿을 골랐을 때 둘레 상자 (자동 흰칠은 제 컷을 따라가니 셈에서 빼요): 모서리를 끌면 함께 커지고, 위 동그라미로 함께 돌려요
const multiOf = () => { if (V.pan) return null; const ms = movable().filter(o => !o.cz); return ms.length > 1 ? ms : null; };
const boxOf = list => { const pts = list.flatMap(cornersOf), xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }; };
const multiHandles = b => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => ({ x: b.x + u * b.w, y: b.y + v * b.h, ax: b.x + (1 - u) * b.w, ay: b.y + (1 - v) * b.h }));
const multiKnob = b => ({ x: b.x + b.w / 2, y: b.y - 28 / V.zoom });
const shift = (o, dx, dy) => { o.x += dx; o.y += dy; if (o.type === 'bubble') { o.tx = (o.tx ?? o.x) + dx; o.ty = (o.ty ?? o.y) + dy; } };   // 말풍선은 꼬리 끝도 같이
// 여럿을 함께 키우기(둘레 상자): 점(ax, ay)을 기준으로 k배. 말풍선 꼬리·글자 크기·테두리·컷 안 그림 자리도 같이 (8.x scaleEl처럼)
function scaleEl(o, ax, ay, k) {
  const r = v => Math.round(v * 10) / 10, mul = ks => { for (const q of ks) if (typeof o[q] === 'number') o[q] = r(o[q] * k); };
  o.x = r(ax + (o.x - ax) * k); o.y = r(ay + (o.y - ay) * k); o.w = r(o.w * k); o.h = r(o.h * k);
  if (o.type === 'bubble') { o.tx = o.tx == null ? o.x : r(ax + (o.tx - ax) * k); o.ty = o.ty == null ? r(o.y + o.h) : r(ay + (o.ty - ay) * k); mul(['bw', 'sw']); o.size = Math.max(4, r((o.size || 32) * k)); }   // 꼬리 끝이 없던 말풍선도 (NaN이 되지 않게)
  if (o.type === 'text') { mul(['sw', 'sw2']); o.size = Math.max(4, r((o.size || 32) * k)); }
  if (o.type === 'panel') { mul(['bw', 'br', 'ix', 'iy']); for (const L of o.layers || []) { L.ix = r((L.ix || 0) * k); L.iy = r((L.iy || 0) * k); } }
  if (o.type === 'shape') mul(['bw']); if (o.type === 'cover') mul(['soft', 'str']);
}
// 여럿을 함께 돌리기: 가운데(cx, cy)를 두고 a도. 저마다 제자리에서도 그만큼 돌아요
function turnEl(o, cx, cy, a) {
  const c = rotPt({ x: o.x + o.w / 2, y: o.y + o.h / 2 }, cx, cy, a); o.x = Math.round((c.x - o.w / 2) * 10) / 10; o.y = Math.round((c.y - o.h / 2) * 10) / 10;
  if (o.type === 'bubble' && o.tx != null) { const t = rotPt({ x: o.tx, y: o.ty }, cx, cy, a); o.tx = Math.round(t.x); o.ty = Math.round(t.y); }
  const g = Math.round(((((o.rot || 0) + a + 180) % 360 + 360) % 360 - 180) * 10) / 10; if (g) o.rot = g; else delete o.rot;
}
// 마지막에 쓴 설정 (8.x처럼): 컷 테두리·색·모서리, 말풍선과 글자의 글꼴·크기·색·생김새를 바꾸면 기억해 두고 새로 만드는 것에 써요.
// 글자 크기·선 굵기는 페이지 폭에 대한 비율로 기억해서 다른 크기의 페이지에서도 알맞게 나와요. 내 모양 ★ 기본이 있으면 그것이 먼저예요
const LAST_KEYS = { panel: ['bw', 'bc', 'br'], bubble: ['shape', 'size', 'color', 'bold', 'vert', 'font', 'sw', 'sc', 'tail', 'tailKind', 'tailW', 'tailBend', 'wob', 'auto', 'line', 'bw', 'bc', 'fill', 'fill2', 'fop', 'soft', 'sh', 'dbl'], text: LOOK_KEYS.filter(k => k !== 'seed') };
const PER_W = { bubble: ['size', 'bw', 'sw'], text: ['size', 'sw', 'sw2'] };
// 펜·가리기는 도구 설정(cutPen·cutCover)에 같이 기억해요: 손그림 테두리, 가리기 세기·부드럽게·색·붓 굵기
const TOOL_KEYS = { draw: ['cutPen', ['ol', 'olc']], cover: ['cutCover', ['str', 'soft', 'color', 'size']] };
function remember(o, keys) {
  const tk = o && TOOL_KEYS[o.type]; if (tk) { const [sk, ks] = tk, c = { ...(setting(sk) || {}) }; let n = 0; for (const k of keys || ks) if (ks.includes(k) && o[k] != null) { c[k] = o[k]; n++; } if (n) keepSet(sk, c); return; }
  const pg = pageOf(), list = LAST_KEYS[o && o.type]; if (!pg || !list) return; const all = { ...(setting('cutLast') || {}) }, cur = { ...(all[o.type] || {}) }, per = PER_W[o.type] || [];
  for (const k of keys || list) { if (!list.includes(k)) continue; const v = o[k]; if (v === undefined || v === null) delete cur[k]; else cur[k] = per.includes(k) && typeof v === 'number' ? v / pg.w : v; }
  all[o.type] = cur; keepSet('cutLast', all);
}
const lastOf = (type, pg) => { const c = (setting('cutLast') || {})[type] || {}, per = PER_W[type] || [], out = {}; for (const [k, v] of Object.entries(c)) out[k] = per.includes(k) && typeof v === 'number' ? Math.round(v * pg.w * 2) / 2 : v; return out; };
const panelLook = pg => ({ bw: 4, bc: '#111111', ...(pg ? lastOf('panel', pg) : {}) });
// 컷 안의 그림이 실제로 커진 정도: 컷을 빈틈없이 채우는 배율 × 확대(is)
const imgK = (e, m, is = e.is) => Math.max(e.w / m.w, e.h / m.h) * (is || 1);
// 복사본의 이름표 새로 매기기: id, 이어 붙이기(join), 묶음(gid), 자동 흰칠이 가리키는 컷(cz)을 복사본끼리만 이어요 (원본과 엉키지 않게)
function renumber(list) {
  const ids = {}, jm = {}, gm = {}; for (const n of list) { const o = n.id; n.id = uid('e'); ids[o] = n.id; delete n.fromCv; delete n.sent; }   // 복사본은 그림판에서 다시 보낼 때 바뀌지 않아요
  for (const n of list) { if (n.join) n.join = jm[n.join] || (jm[n.join] = uid('j')); if (n.gid) n.gid = gm[n.gid] || (gm[n.gid] = uid('g')); if (n.cz) { if (ids[n.cz]) n.cz = ids[n.cz]; else { delete n.cz; delete n.lock; } } }   // 컷 없이 흰칠만 왔으면 보통 스티커가 돼요
  for (const k of ['join', 'gid']) for (const n of list) if (n[k] && list.filter(o => o[k] === n[k]).length < 2) delete n[k];
  return list;
}
// 끌어서 고르기: 상자에 걸친 요소를 돌린 모양 그대로 따져요. 숨긴 것·잠근 것은 빼요
const cornersOf = e => { const pts = [[e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]]; return e.rot ? pts.map(([x, y]) => { const q = rotPt({ x, y }, e.x + e.w / 2, e.y + e.h / 2, e.rot); return [q.x, q.y]; }) : pts; };
const overlaps = (a, b) => { for (const P of [a, b]) for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], nx = q[1] - p[1], ny = p[0] - q[0], pa = a.map(v => v[0] * nx + v[1] * ny), pb = b.map(v => v[0] * nx + v[1] * ny); if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false; } return true; };
const inBox = (pg, d) => { const box = [[d.x, d.y], [d.x + d.w, d.y], [d.x + d.w, d.y + d.h], [d.x, d.y + d.h]]; return pg.els.filter(o => !o.hide && !o.lock && overlaps(cornersOf(o), box)); };
// 자석: 옮길 때 다른 요소와 페이지의 가장자리·가운데에 가까우면 달라붙어요 (Alt를 누르면 안 붙어요)
function snapEl(pg, t, x, y) {
  V.guides = null; if (settings.get('cutSnap') === false) return { x, y };
  const lim = 8 / V.zoom, xs = [0, pg.w / 2, pg.w], ys = [0, pg.h / 2, pg.h]; for (const o of pg.els) if (o !== t) { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); }
  const near = (pos, size, marks) => { let best = null, at = null; for (const m of marks) for (const off of [0, size / 2, size]) { const d = m - (pos + off); if (Math.abs(d) <= lim && (best === null || Math.abs(d) < Math.abs(best))) { best = d; at = m; } } return [best === null ? pos : pos + best, at]; };
  const [nx, gx] = near(x, t.w, xs), [ny, gy] = near(y, t.h, ys); V.guides = { x: gx, y: gy };   // 붙은 자리에 분홍 안내선을 그어요
  return { x: Math.round(nx), y: Math.round(ny) };
}
// 돌린 요소 다루기: 페이지의 점을 요소의 '돌리기 전' 자리로, 또 그 반대로
const rotPt = (p, cx, cy, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), dx = p.x - cx, dy = p.y - cy; return { x: cx + dx * c - dy * sn, y: cy + dx * sn + dy * c }; };
const toLocal = (e, p) => (e.rot ? rotPt(p, e.x + e.w / 2, e.y + e.h / 2, -e.rot) : p);
// 손잡이 여덟 개(모서리·변)와 돌리기 손잡이. [돌리기 전 자리 x, y, 잡은 쪽 fx(0 왼·0.5 가운데·1 오른), fy]
const handlesOf = e => [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]].filter(([fx, fy]) => e.type !== 'text' || (fx !== 0.5 && fy !== 0.5)).map(([fx, fy]) => [e.x + e.w * fx, e.y + e.h * fy, fx, fy]);
const knobOf = e => ({ x: e.x + e.w / 2, y: e.y - 24 / V.zoom });
function newPage(w, hh, layout) {
  const pg = { id: uid('g'), name: `${pages().length + 1}쪽`, w, h: hh, bg: '#ffffff', els: [] }, m = Math.round(Math.min(w, hh) * 0.04), gap = Math.round(m * 0.6);
  for (const [fx, fy, fw, fh] of (LAYOUTS.find(l => l[0] === layout) || LAYOUTS[0])[2]) {
    const x = m + fx * (w - 2 * m), y = m + fy * (hh - 2 * m), ww = fw * (w - 2 * m), hhh = fh * (hh - 2 * m);
    pg.els.push({ id: uid('e'), type: 'panel', x: Math.round(x + (fx ? gap / 2 : 0)), y: Math.round(y + (fy ? gap / 2 : 0)), w: Math.round(ww - (fx ? gap / 2 : 0) - (fx + fw < 1 ? gap / 2 : 0)), h: Math.round(hhh - (fy ? gap / 2 : 0) - (fy + fh < 1 ? gap / 2 : 0)), mediaId: null, ix: 0, iy: 0, is: 1, ...panelLook(pg) });
  }
  pages().push(pg); state.project.activePage = pg.id; V.sel = null; return pg;
}

// ---- 그리기 ----
const fontOf = e => `${e.bold ? '700 ' : ''}${e.size || 32}px ${e.font || '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif'}`;
// 일본어·중국어 낱말 나누기: 가나·한자가 이어진 곳을 낱말로 나누고, 줄 앞에 오면 안 되는 것(、。っ ー ） 등)은 앞 낱말에, 줄 끝에 오면 안 되는 것(「（ 등)은 뒤 낱말에 붙여요
const CJ_RUN = /^[\u3001-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff01-\uff65]+$/u, CJ_NO_START = /^[、。，．・：；？！ー〜）」』】〕〉》｝］ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々ゝゞヽヾ]/u, CJ_NO_END = /[（「『【〔〈《｛［]$/u;
let cjSeg = null;
const cjWords = run => { if (cjSeg == null) cjSeg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ja', { granularity: 'word' }) : false; const out = [];
  for (const p of cjSeg ? [...cjSeg.segment(run)].map(x => x.segment) : [...run]) { if (out.length && (CJ_NO_START.test(p) || CJ_NO_END.test(out[out.length - 1]))) out[out.length - 1] += p; else out.push(p); }
  return out; };
// 줄 나누기: widthAt(몇 번째 줄) = 그 줄에 들어갈 수 있는 너비. 없으면 줄을 바꾸지 않아요
function wrapText(g, e, widthAt) {
  g.font = fontOf(e); const out = [];
  for (const raw of String(e.text || '').split('\n')) {
    if (!widthAt) { out.push(raw); continue; }
    // 영어처럼 띄어 쓰는 말은 낱말 단위로, 한글은 글자 단위로, 일본어·중국어(가나·한자)는 낱말 단위로 줄을 바꿔요 (검수 22: '渋|滞'처럼 낱말 가운데서 끊지 않게)
    let line = ''; const q = (raw.match(/[A-Za-z0-9À-ɏЀ-ӿ'’.,!?;:()\-]+\s*|\s+|[\u3001-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff01-\uff65]{2,}|./gu) || []).flatMap(t => (t.length > 1 && CJ_RUN.test(t) ? cjWords(t) : [t]));
    while (q.length) {
      const tok = q.shift(); if (tok.length > 1 && CJ_RUN.test(tok) && g.measureText(tok).width > widthAt(out.length)) { q.unshift(...tok); continue; }   // 한 줄보다 긴 낱말은 글자 단위로
      if (line && g.measureText((line + tok).trimEnd()).width > widthAt(out.length)) { out.push(line.trimEnd()); line = tok.trim() ? tok : ''; } else line += tok;
    }
    out.push(line.trimEnd());
  }
  return out;
}
export const wrapLines = (e, w) => wrapText(document.createElement('canvas').getContext('2d'), e, () => w);   // 시험용: 이 너비에서 대사를 어떻게 줄 바꾸는지
// box: 숫자면 그 너비로, { w, h, p }면 둥근 말풍선 안쪽처럼 위아래 줄일수록 좁게 나눠요
function linesOf(g, e, box) {
  if (!box) return wrapText(g, e, null);
  if (typeof box === 'number') return wrapText(g, e, () => box);
  if (!box.p) return wrapText(g, e, () => box.w);
  const lh = (e.size || 32) * 1.3; let ls = [];
  for (let n = 1; n <= 40; n++) {
    const half = Math.max(box.h / 2, n * lh * 0.62);
    ls = wrapText(g, e, i => { const y = Math.min(0.97, (Math.abs(i - (n - 1) / 2) * lh + lh * 0.3) / half); return box.w * Math.pow(1 - Math.pow(y, box.p), 1 / box.p); });
    if (ls.length <= n) break;
  }
  return ls;
}
function drawText(g, e, cx, cy, maxW) {
  if (e.vert) {   // 세로쓰기: 줄은 오른쪽에서 왼쪽으로, 글자는 위에서 아래로
    const size = e.size || 32, cols = String(e.text || '').split('\n').map(t => [...t]), cw = size * 1.25, ch = size * 1.08, rows = Math.max(1, ...cols.map(c => c.length)), x0 = cx + (cols.length - 1) * cw / 2, y0 = cy - (rows - 1) * ch / 2;
    g.font = fontOf(e); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    cols.forEach((col, ci) => col.forEach((chr, ri) => { const x = x0 - ci * cw, y = y0 + ri * ch, rot = /[ー―—~〜…\-（）()「」『』]/.test(chr); g.save(); g.translate(x, y); if (rot) g.rotate(Math.PI / 2); if (e.sw) { g.strokeStyle = e.sc || '#ffffff'; g.lineWidth = e.sw * 2; g.strokeText(chr, 0, 0); } g.fillStyle = e.color || '#111111'; g.fillText(chr, 0, 0); g.restore(); }));
    return { w: cols.length * cw, h: rows * ch };
  }
  const ls = linesOf(g, e, maxW), lh = (e.size || 32) * 1.3, y0 = cy - (ls.length - 1) * lh / 2;
  g.font = fontOf(e); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  ls.forEach((t, i) => { if (e.sw) { g.strokeStyle = e.sc || '#ffffff'; g.lineWidth = e.sw * 2; g.strokeText(t, cx, y0 + i * lh); } g.fillStyle = e.color || '#111111'; g.fillText(t, cx, y0 + i * lh); });
  return { w: Math.max(1, ...ls.map(t => g.measureText(t).width)), h: ls.length * lh };
}
function bubbleText(g, e) {
  const cx = e.x + e.w / 2, cy = e.y + e.h / 2, [fw, fh, p] = insetOf(e);
  g.save(); if (e.rot) { g.translate(cx, cy); g.rotate(e.rot * Math.PI / 180); g.translate(-cx, -cy); }
  drawText(g, e, cx, cy, { w: e.w * fw, h: e.h * fh, p }); g.restore();
}
function drawEl(g, e) {
  if (e.rot) { g.save(); g.translate(e.x + e.w / 2, e.y + e.h / 2); g.rotate(e.rot * Math.PI / 180); g.translate(-(e.x + e.w / 2), -(e.y + e.h / 2)); drawEl0(g, e); g.restore(); } else drawEl0(g, e);
}
// 스티커에 색을 입히거나 테두리를 두른 그림 (같은 설정이면 다시 만들지 않아요)
const stickerCache = new Map();
function stickerPic(e, b) {
  if (!e.tint && !e.ol) return { c: b, pad: 0 };
  const key = [e.mediaId, e.tint || '', e.ol || 0, e.olc || ''].join('|'); let r = stickerCache.get(key); if (r) return r;
  const k = Math.min(1, 1024 / Math.max(b.width, b.height)), w = Math.max(1, Math.round(b.width * k)), hh = Math.max(1, Math.round(b.height * k)), pad = e.ol ? 0.06 : 0, px = Math.round(w * pad), py = Math.round(hh * pad);
  const body = document.createElement('canvas'); body.width = w; body.height = hh; const bg = body.getContext('2d'); bg.drawImage(b, 0, 0, w, hh);
  if (e.tint) { bg.globalCompositeOperation = 'source-in'; bg.fillStyle = e.tint; bg.fillRect(0, 0, w, hh); }
  const c = document.createElement('canvas'); c.width = w + px * 2; c.height = hh + py * 2; const g = c.getContext('2d');
  if (e.ol) { const sil = document.createElement('canvas'); sil.width = w; sil.height = hh; const sg = sil.getContext('2d'); sg.drawImage(b, 0, 0, w, hh); sg.globalCompositeOperation = 'source-in'; sg.fillStyle = e.olc || '#ffffff'; sg.fillRect(0, 0, w, hh); const rr = Math.max(1, Math.max(w, hh) * 0.06 * Math.min(1, e.ol / 10)); for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; g.drawImage(sil, px + Math.cos(a) * rr, py + Math.sin(a) * rr); } }
  g.drawImage(body, px, py); r = { c, pad }; if (stickerCache.size > 60) stickerCache.clear(); stickerCache.set(key, r); return r;
}
// 컷 모양 그리기 (돌리기 전 자리). poly: 선으로 자른 컷의 모양 (상자 안의 비율 좌표)
function panelPath(g, e) { const rad = Math.min(e.br || 0, e.w / 2, e.h / 2); g.beginPath(); if (e.poly) { e.poly.forEach(([fx, fy], i) => g[i ? 'lineTo' : 'moveTo'](e.x + fx * e.w, e.y + fy * e.h)); g.closePath(); } else if (rad > 0) g.roundRect(e.x, e.y, e.w, e.h, rad); else g.rect(e.x, e.y, e.w, e.h); }
// 자동 흰칠: 제 컷 모양 안에만 그려요. 만들 때 컷 안 그림의 자리(zb)를 기억해 두어, 그림을 옮기거나 키우거나 돌리거나 컷 크기를 바꿔도 그림을 따라가요.
// 가리는 법(kind)을 모자이크·흐리게로 바꾸면 흰칠 모양대로 그 밑의 그림을 가리고, 색(color)을 고르면 그 색으로 칠해요 (8.x의 자동 흰칠처럼)
function drawCz(g, o, P) {
  const b = o.mediaId && state.bitmaps.get(o.mediaId); if (o.mediaId && !b) ensureBitmap(o.mediaId); if (!b) return;
  const z = o.zb, m = z && P.mediaId === z.m && mediaOf(P.mediaId), cx = P.x + P.w / 2, cy = P.y + P.h / 2, t0 = g.getTransform(), kind = o.kind || 'white';
  const paint = gg => { const t1 = gg.getTransform(); gg.save(); if (P.rot) { gg.translate(cx, cy); gg.rotate(P.rot * Math.PI / 180); gg.translate(-cx, -cy); } panelPath(gg, P); gg.clip();
    if (m) { gg.imageSmoothingQuality = 'high'; gg.translate(cx + (P.ix || 0), cy + (P.iy || 0)); if (P.ir) gg.rotate(P.ir * Math.PI / 180); if (P.ifx) gg.scale(-1, 1); const k = imgK(P, m) / z.k; gg.scale(k, k); if (z.ifx) gg.scale(-1, 1); if (z.ir) gg.rotate(-z.ir * Math.PI / 180); gg.translate(-z.ix, -z.iy); gg.drawImage(b, -z.w / 2, -z.h / 2, z.w, z.h); }
    else { gg.setTransform(t1); drawEl(gg, { ...o, op: 1 }); }   // 예전에 만든 흰칠(그림 자리를 모르는 것)은 만든 자리 그대로, 컷 안에만
    gg.restore(); };
  if (kind === 'white' && !o.color) { g.save(); g.globalAlpha *= o.op ?? 1; paint(g); g.restore(); return; }
  // 컷이 차지하는 화면 칸만 따로 만들어 가린 뒤, 흰칠 모양만 남겨 얹어요
  if (!g.canvas) return; const k = Math.hypot(t0.a, t0.b) || 1, str = Math.max(2, (o.str ?? 18) * k), pad = kind === 'blur' ? str * 1.5 : 0, cs = cornersOf(P).map(([x, y]) => t0.transformPoint({ x, y }));
  const x0 = Math.max(0, Math.floor(Math.min(...cs.map(q => q.x)) - pad)), y0 = Math.max(0, Math.floor(Math.min(...cs.map(q => q.y)) - pad)), x1 = Math.min(g.canvas.width, Math.ceil(Math.max(...cs.map(q => q.x)) + pad)), y1 = Math.min(g.canvas.height, Math.ceil(Math.max(...cs.map(q => q.y)) + pad)); if (x1 - x0 < 2 || y1 - y0 < 2) return;
  const cw = x1 - x0, chh = y1 - y0, mk = () => { const c = document.createElement('canvas'); c.width = cw; c.height = chh; return c; }, fxc = mk(), fg = fxc.getContext('2d');
  if (kind === 'white') { fg.fillStyle = o.color; fg.fillRect(0, 0, cw, chh); }
  else { const copy = mk(); copy.getContext('2d').drawImage(g.canvas, x0, y0, cw, chh, 0, 0, cw, chh);
    if (kind === 'mosaic') { const sw = Math.max(1, Math.round(cw / str)), sh = Math.max(1, Math.round(chh / str)), sm = document.createElement('canvas'); sm.width = sw; sm.height = sh; const sg = sm.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(copy, 0, 0, sw, sh); fg.imageSmoothingEnabled = false; fg.drawImage(sm, 0, 0, sw, sh, 0, 0, cw, chh); }
    else { fg.filter = `blur(${(str * 0.6).toFixed(1)}px)`; fg.drawImage(copy, 0, 0); fg.drawImage(copy, 0, 0); fg.filter = 'none'; } }
  fg.globalCompositeOperation = 'destination-in'; fg.setTransform(t0.a, t0.b, t0.c, t0.d, t0.e - x0, t0.f - y0); paint(fg);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha *= o.op ?? 1; g.drawImage(fxc, x0, y0); g.restore();
}
const CZ_KINDS = [['white', '흰칠', '흰칠로'], ['mosaic', '모자이크', '모자이크로'], ['blur', '흐리게', '흐림으로']];
// 예전에 만든 흰칠(zb가 없는 것)이 아직 컷과 같은 자리면, 지금 그림 자리를 만들 때의 자리로 보고 이제부터 그림을 따라가게 해요
const czAdopt = pg => { for (const o of pg ? pg.els : []) if (o.cz && !o.zb) { const P = pg.els.find(x => x.id === o.cz), m = P && P.type === 'panel' && P.mediaId && mediaOf(P.mediaId); if (m && !czStale(P, o) && (o.rot || 0) === (P.rot || 0)) o.zb = czSnap(P, m); } };
// 흰칠을 만들 때의 컷 안 그림 자리. 겹친 그림이 있으면 그 자리와 컷 크기까지 (그건 따라갈 수 없어서, 바뀌면 다시 찾으라고 알려요)
const laySig = e => { const L = (e.layers || []).filter(l => !l.hide && l.mediaId); return L.length ? JSON.stringify([e.w, e.h, e.ix || 0, e.iy || 0, e.is || 1, e.ir || 0, !!e.ifx, L.map(l => [l.mediaId, l.ix || 0, l.iy || 0, l.is || 1, l.ir || 0, !!l.ifx])]) : ''; };
const czSnap = (e, m) => ({ m: e.mediaId, w: e.w, h: e.h, k: imgK(e, m), ix: e.ix || 0, iy: e.iy || 0, ir: e.ir || 0, ifx: !!e.ifx, L: laySig(e) });
// 흰칠 뒤에 컷 안에 새로 보이게 된 곳이 있는지: 지금 컷 안의 점들을 그림 위 자리로 돌려 보고, 흰칠을 찾을 때 보던 상자 밖이면 아직 안 찾아본 곳이에요
function czStale(P, o) {
  if (!o.zb) return ['x', 'y', 'w', 'h'].some(k => Math.abs(o[k] - P[k]) > 1);   // 그림 자리를 모르는 예전 흰칠: 컷 크기가 바뀌었으면 어긋났어요
  const z = o.zb, m = P.mediaId === z.m && mediaOf(P.mediaId); if (!m) return false; if (z.L !== laySig(P)) return true;
  const k1 = imgK(P, m), a1 = -(P.ir || 0) * Math.PI / 180, a0 = (z.ir || 0) * Math.PI / 180, n = 10;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    let x = (i / n - 0.5) * P.w - (P.ix || 0), y = (j / n - 0.5) * P.h - (P.iy || 0); [x, y] = [x * Math.cos(a1) - y * Math.sin(a1), x * Math.sin(a1) + y * Math.cos(a1)]; if (P.ifx) x = -x; x /= k1; y /= k1;   // 컷 위의 점 → 그림 위의 점
    if (Math.abs(x) > m.w / 2 || Math.abs(y) > m.h / 2) continue;   // 그림 밖(빈 곳)은 가릴 것이 없어요
    x *= z.k; y *= z.k; if (z.ifx) x = -x; [x, y] = [x * Math.cos(a0) - y * Math.sin(a0), x * Math.sin(a0) + y * Math.cos(a0)]; x += z.ix; y += z.iy;   // 그림 위의 점 → 흰칠을 찾을 때의 컷 위
    if (Math.abs(x) > z.w / 2 + 2 || Math.abs(y) > z.h / 2 + 2) return true;
  }
  return false;
}
const czBad = pg => (pg ? pg.els.filter(o => o.cz && !o.hide).map(o => [o, pg.els.find(P => P.id === o.cz)]).filter(([o, P]) => P && P.type === 'panel' && !P.hide && czStale(P, o)).map(([, P]) => P) : []);
// ---- 펜 굵기·지우개 ----
const rd1 = v => Math.round(v * 10) / 10, rd2 = v => Math.round(v * 100) / 100;
// 펜 굵기 배율 (8.x): 타블렛은 누르는 힘으로, 마우스는 빠르게 그을수록 가늘게. 앞 점과 섞어서 부드럽게 바뀌어요
const penW = (ev, dist, dt, lastW) => { const t = ev.pointerType === 'pen' && ev.pressure > 0 ? 0.15 + ev.pressure * 1.25 : clamp(1.2 - dist * V.zoom / Math.max(1, dt) * 0.3, 0.35, 1.2); return lastW == null ? t : lastW * 0.65 + t * 0.35; };
// 지금 붓 크기 (펜·가리기 붓·지우개일 때만): 화면에 동그라미로 보여 주고 [ ]로 바꿔요
const brushSize = () => { const pg = pageOf(); if (!pg) return 0; if (V.tool === 'pen') return (settings.get('cutPen') || {}).size || Math.max(3, Math.round(pg.w / 160)); const c = settings.get('cutCover') || {}; return V.tool === 'cover' && (V.erase || c.shape === 'brush') ? c.size || Math.round(pg.w / 14) : 0; };
// 자동 흰칠 그림의 화소 → 페이지 자리 (drawCz와 같은 셈). 그림을 따라가는 흰칠은 컷 안 그림의 지금 자리로, 예전 흰칠은 만든 자리 그대로
function czMatrix(P, o, b) {
  const z = o.zb, m = z && P.mediaId === z.m && mediaOf(P.mediaId), cx = P.x + P.w / 2, cy = P.y + P.h / 2; let M = new DOMMatrix();
  if (m) { if (P.rot) M = M.translate(cx, cy).rotate(P.rot).translate(-cx, -cy); M = M.translate(cx + (P.ix || 0), cy + (P.iy || 0)); if (P.ir) M = M.rotate(P.ir); if (P.ifx) M = M.scale(-1, 1); const k = imgK(P, m) / z.k; M = M.scale(k, k); if (z.ifx) M = M.scale(-1, 1); if (z.ir) M = M.rotate(-z.ir); return M.translate(-z.ix - z.w / 2, -z.iy - z.h / 2).scale(z.w / b.width, z.h / b.height); }
  const ox = o.x + o.w / 2, oy = o.y + o.h / 2; if (o.rot) M = M.translate(ox, oy).rotate(o.rot).translate(-ox, -oy); return M.translate(o.x, o.y).scale(o.w / b.width, o.h / b.height);
}
// 자동 흰칠 지우기: 흰칠 그림에서 지나간 자리를 투명하게 지운 새 그림으로 바꿔요 (되돌리면 예전 그림으로)
async function eraseCz(pg, o, pts, size) {
  const P = pg.els.find(x => x.id === o.cz), b = (await ensureBitmap(o.mediaId)) || state.bitmaps.get(o.mediaId); if (!P || !b) return false;
  const M = czMatrix(P, o, b), inv = M.inverse(), s = Math.hypot(M.a, M.b) || 1, q = pts.map(([x, y]) => inv.transformPoint({ x, y })), r = size / s / 2;
  if (Math.max(...q.map(t => t.x)) < -r || Math.min(...q.map(t => t.x)) > b.width + r || Math.max(...q.map(t => t.y)) < -r || Math.min(...q.map(t => t.y)) > b.height + r) return false;
  const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d'); g.drawImage(b, 0, 0); g.globalCompositeOperation = 'destination-out'; g.lineCap = g.lineJoin = 'round'; g.lineWidth = r * 2; g.fillStyle = g.strokeStyle = '#000';
  g.beginPath(); if (q.length === 1) { g.arc(q[0].x, q[0].y, r, 0, Math.PI * 2); g.fill(); } else { q.forEach((t, i) => g[i ? 'lineTo' : 'moveTo'](t.x, t.y)); g.stroke(); }
  const blob = await new Promise(res => c.toBlob(res, 'image/png')); if (!blob) return false; const m = await addMedia(new File([blob], '흰칠.png', { type: 'image/png' }), null, { hidden: true }); await ensureBitmap(m.id);
  if (!pg.els.includes(o)) return false; o.mediaId = m.id; return true;
}
// 지우개 (가리기 도구에서 E): 지나간 곳의 가리기(붓·네모·타원)에서 그만큼 덜어 내고, 자동 흰칠은 그 자리를 지워요 (8.x처럼). 숨긴 것과 잠근 가리기는 그대로
async function eraseStroke(pg, pts, size) {
  const r = size / 2, xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x0 = Math.min(...xs) - r, y0 = Math.min(...ys) - r, x1 = Math.max(...xs) + r, y1 = Math.max(...ys) + r, box = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], czs = []; let n = 0;
  for (const o of pg.els) {
    if (o.hide || !(o.type === 'cover' || o.cz) || (o.lock && !o.cz)) continue;
    if (o.cz) { const P = pg.els.find(x => x.id === o.cz); if (P && !P.hide && overlaps(cornersOf(P), box)) czs.push(o); continue; }
    if (!overlaps(cornersOf(o), box)) continue; if (!o.bw0) { o.bw0 = o.w; o.bh0 = o.h; }
    const kx = o.w / o.bw0, ky = o.h / o.bh0, k = (kx + ky) / 2, st = pts.map(([x, y]) => { const l = toLocal(o, { x, y }); return [rd1((l.x - o.x) / kx), rd1((l.y - o.y) / ky), rd2(size / k / (o.size || 40))]; });
    st[0][3] = 1; (o.strokes || (o.strokes = [])).push(st); n++;
  }
  const stop = hold(); try { for (const o of czs) if (await eraseCz(pg, o, pts, size)) n++; } finally { stop(); }
  if (n) commit('가리기 지우개'); else { draw(); toast('지울 가리기가 없어요. 가리기나 자동 흰칠 위로 그어 주세요.'); }
}
function drawEl0(g, e) {
  if (e.type === 'panel') {
    const shape = () => panelPath(g, e);
    g.save(); shape(); g.clip();
    const b = e.mediaId && state.bitmaps.get(e.mediaId);
    if (e.bgc !== 'none') { g.fillStyle = e.bgc || (b ? '#ffffff' : '#e9e9e9'); g.fillRect(e.x, e.y, e.w, e.h); }   // 'none': 그림 뒤를 비워요 (배경을 지운 그림)
    if (e.mediaId && !b) ensureBitmap(e.mediaId);
    const img = L => { const bb = L.mediaId && state.bitmaps.get(L.mediaId); if (L.mediaId && !bb) ensureBitmap(L.mediaId); if (!bb || L.hide) return; const k = Math.max(e.w / bb.width, e.h / bb.height) * (L.is || 1), dw = bb.width * k, dh = bb.height * k; g.save(); if (hasFx(e)) { const t = g.getTransform(), f = imageFilter(e, Math.hypot(t.a, t.b) || 1); if (f !== 'none') g.filter = f; } g.imageSmoothingQuality = 'high'; g.globalAlpha *= L.io ?? 1; g.translate(e.x + e.w / 2 + (L.ix || 0), e.y + e.h / 2 + (L.iy || 0)); if (L.ir) g.rotate(L.ir * Math.PI / 180); if (L.ifx) g.scale(-1, 1); g.drawImage(bb, -dw / 2, -dh / 2, dw, dh); g.restore(); };
    img(e); for (const L of e.layers || []) img(L);   // 바탕 그림 위에 겹친 그림들 (같은 컷 모양 안에서)
    if (hasFx(e)) drawPanelFx(g, e);   // 분위기·스크린톤·효과선은 컷 모양 안쪽에만
    g.restore();
    if (e.bw) { g.lineWidth = e.bw; g.strokeStyle = e.bc || '#111'; g.lineJoin = 'miter'; shape(); g.stroke(); }
  } else if (e.type === 'pic') {   // 스티커: 효과음 그림처럼 컷 밖에 자유롭게 놓는 그림. 색 입히기·테두리·뒤집기
    const b = e.mediaId && state.bitmaps.get(e.mediaId); if (e.mediaId && !b) ensureBitmap(e.mediaId);
    if (b) { const src = stickerPic(e, b); g.save(); g.globalAlpha *= e.op ?? 1; g.imageSmoothingQuality = 'high'; if (e.fx) { g.translate(e.x * 2 + e.w, 0); g.scale(-1, 1); } const o = src.pad || 0; g.drawImage(src.c, e.x - e.w * o, e.y - e.h * o, e.w * (1 + 2 * o), e.h * (1 + 2 * o)); g.restore(); }
  } else if (e.type === 'draw') { drawStrokes(g, e);
  } else if (e.type === 'shape') { drawShape(g, e);
  } else if (e.type === 'frame') { drawFrame(g, e);
  } else if (e.type === 'lines') {
    // 집중선: 네모 가장자리에서 가운데 타원을 향해 쐐기 모양 선이 모여요. 같은 씨앗이면 늘 같은 모양
    let sd = (e.seed || 1) >>> 0; const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
    const cx = e.x + e.w / 2, cy = e.y + e.h / 2, n = Math.max(8, e.count || 90), far = Math.hypot(e.w, e.h), hole = (e.hole ?? 45) / 100;
    g.save(); g.beginPath(); g.rect(e.x, e.y, e.w, e.h); g.clip(); g.fillStyle = e.color || '#111111'; g.beginPath();
    for (let i = 0; i < n; i++) {
      const a = (i + rnd() * 0.8) / n * Math.PI * 2, wd = (0.25 + rnd() * 0.75) * Math.PI / n * (e.thick ?? 1), k = hole * (0.85 + rnd() * 0.45);
      g.moveTo(cx + Math.cos(a) * e.w / 2 * k, cy + Math.sin(a) * e.h / 2 * k); g.lineTo(cx + Math.cos(a - wd) * far, cy + Math.sin(a - wd) * far); g.lineTo(cx + Math.cos(a + wd) * far, cy + Math.sin(a + wd) * far); g.closePath();
    }
    g.fill(); g.restore();
  } else if (e.type === 'text') {   // 좌우로 뒤집은 글자(fx, 그림판에서 뒤집어 온 것)는 가운데를 두고 거울처럼
    const cx = e.x + e.w / 2, cy = e.y + e.h / 2; if (e.fx) { g.save(); g.translate(2 * cx, 0); g.scale(-1, 1); } const m = drawLettering(g, e, cx, cy); if (e.fx) g.restore(); if (Math.abs(m.w - e.w) > 0.01 || Math.abs(m.h - e.h) > 0.01) { e.w = m.w; e.h = m.h; e.x = cx - m.w / 2; e.y = cy - m.h / 2; }
  }
}
// 이어 붙인 말풍선(join이 같은 것)은 맨 아래 것의 차례에 한 덩어리로 그려요
const joined = (pg, e) => (e.join ? pg.els.filter(o => o.type === 'bubble' && o.join === e.join) : [e]);
// 획 하나: 점들을 부드럽게 이어 그려요. 점이 [x, y, 굵기 배율]이면 필압·빠르기로 굵기가 바뀐 획이라 조각마다 굵기를 바꿔 그려요 (처음과 끝이 가늘어져요)
function strokeOne(g, st, P, w, add = 0) {
  const W = q => w * (q[2] > 0 ? q[2] : 1) + add, pts = st.map(P);
  if (pts.length === 1) { g.beginPath(); g.arc(pts[0][0], pts[0][1], W(st[0]) / 2, 0, Math.PI * 2); g.fill(); return; }
  if (!(st[0][2] > 0)) { g.lineWidth = w + add; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2); g.lineTo(pts.at(-1)[0], pts.at(-1)[1]); g.stroke(); return; }
  let a = pts[0]; for (let i = 1; i < pts.length; i++) { const last = i === pts.length - 1, b = last ? pts[i] : [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]; g.lineWidth = W(st[i]); g.beginPath(); g.moveTo(a[0], a[1]); if (last) g.lineTo(b[0], b[1]); else g.quadraticCurveTo(pts[i][0], pts[i][1], b[0], b[1]); g.stroke(); a = b; }
}
// 손그림(펜): 획의 좌표는 만들 때의 크기(bw0 × bh0) 기준이라 늘리면 같이 늘어나요. 진하기는 renderPage에서 통째로 한 번에 얹어요 (획이 겹친 곳이 진해지지 않게)
function drawStrokes(g, e) {
  const kx = e.w / (e.bw0 || e.w || 1), ky = e.h / (e.bh0 || e.h || 1), k = (kx + ky) / 2, P = q => [e.x + q[0] * kx, e.y + q[1] * ky], w = (e.size || 6) * k;
  const pass = (add, col) => { g.strokeStyle = g.fillStyle = col; for (const st of e.strokes || []) if (st.length) strokeOne(g, st, P, w, add); };
  g.save(); g.lineCap = g.lineJoin = 'round'; if (e.ol) pass(e.ol * 2 * k, e.olc || '#ffffff'); pass(0, e.color || '#111111'); g.restore();
}
// 가리기 요소: 흰칠은 색으로 덮고, 모자이크·흐리게는 지금까지 그려진 그림의 그 자리를 읽어서 뭉개요 (화면에서도 내보낼 때도 같은 식)
// 지우개 획(첫 점의 네 번째 값이 1)은 칠한 곳을 덜어 내요. 그래서 지우개 획이 있는 가리기는 늘 따로 만든 판에서 모양을 만들어 얹어요
const isErase = st => !!(st && st[0] && st[0][3] === 1);
const erased = e => (e.strokes || []).some(isErase);
function coverShape(g, e) {   // 가릴 모양을 지금 색으로 칠해요: 네모·타원, 또는 붓으로 그은 획들. 그 뒤에 지우개 획을 덜어 내요
  const kx = e.w / (e.bw0 || e.w || 1), ky = e.h / (e.bh0 || e.h || 1), w = (e.size || 40) * (kx + ky) / 2, P = q => [e.x + q[0] * kx, e.y + q[1] * ky], op = g.globalCompositeOperation; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle;
  if (e.shape !== 'brush') { g.beginPath(); if (e.shape === 'ellipse') g.ellipse(e.x + e.w / 2, e.y + e.h / 2, e.w / 2, e.h / 2, 0, 0, Math.PI * 2); else g.rect(e.x, e.y, e.w, e.h); g.fill(); }
  for (const st of e.strokes || []) { if (!st.length) continue; g.globalCompositeOperation = isErase(st) ? 'destination-out' : op; strokeOne(g, st, P, w); }
  g.globalCompositeOperation = op;
}
// 돌린 가리기도 돌린 모양 그대로 가려요: 읽어 올 곳은 돌린 네 모서리를 감싸는 상자예요 (손잡이·누르기와 같은 자리)
function drawCover(g, e) {
  const t0 = g.getTransform(), cx = e.x + e.w / 2, cy = e.y + e.h / 2, t = e.rot ? t0.translate(cx, cy).rotate(e.rot).translate(-cx, -cy) : t0, k = Math.hypot(t.a, t.b) || 1, soft = e.soft || 0, kind = e.kind || 'white';
  if (kind === 'white' && !erased(e)) { g.save(); g.setTransform(t); g.fillStyle = e.color || '#ffffff'; if (soft) g.filter = `blur(${(soft * k).toFixed(1)}px)`; coverShape(g, e); g.restore(); return; }
  if (!g.canvas) return; const pad = soft * 2 + 2, cs = [[e.x - pad, e.y - pad], [e.x + e.w + pad, e.y - pad], [e.x + e.w + pad, e.y + e.h + pad], [e.x - pad, e.y + e.h + pad]].map(([x, y]) => t.transformPoint({ x, y }));
  const dx = Math.floor(Math.min(...cs.map(q => q.x))), dy = Math.floor(Math.min(...cs.map(q => q.y))), dw = Math.ceil(Math.max(...cs.map(q => q.x))) - dx, dh = Math.ceil(Math.max(...cs.map(q => q.y))) - dy;
  const x0 = Math.max(0, dx), y0 = Math.max(0, dy), x1 = Math.min(g.canvas.width, dx + dw), y1 = Math.min(g.canvas.height, dy + dh); if (x1 - x0 < 2 || y1 - y0 < 2) return;
  const cw = x1 - x0, chh = y1 - y0, str = Math.max(2, (e.str ?? 18) * k), mk = () => { const c = document.createElement('canvas'); c.width = cw; c.height = chh; return c; }, copy = mk(), fxc = mk(), fg = fxc.getContext('2d');
  if (kind === 'white') { fg.fillStyle = e.color || '#ffffff'; fg.fillRect(0, 0, cw, chh); }
  else { copy.getContext('2d').drawImage(g.canvas, x0, y0, cw, chh, 0, 0, cw, chh);
    if (kind === 'mosaic') { const sw = Math.max(1, Math.round(cw / str)), sh = Math.max(1, Math.round(chh / str)), sm = document.createElement('canvas'); sm.width = sw; sm.height = sh; const sg = sm.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(copy, 0, 0, sw, sh); fg.imageSmoothingEnabled = false; fg.drawImage(sm, 0, 0, sw, sh, 0, 0, cw, chh); }
    else { fg.filter = `blur(${(str * 0.6).toFixed(1)}px)`; fg.drawImage(copy, 0, 0); fg.drawImage(copy, 0, 0); fg.filter = 'none'; } }
  // 가릴 모양만 남겨요: 모양(지우개로 덜어 낸 것까지)을 따로 그린 판으로 잘라 내요. 가장자리를 부드럽게 하면 그만큼 번져서 남아요
  const mask = mk(), mg = mask.getContext('2d'); mg.setTransform(t.a, t.b, t.c, t.d, t.e - x0, t.f - y0); mg.fillStyle = '#000'; coverShape(mg, e);
  fg.globalCompositeOperation = 'destination-in'; if (soft) fg.filter = `blur(${(soft * k).toFixed(1)}px)`; fg.drawImage(mask, 0, 0);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(fxc, x0, y0); g.restore();
}
// 도형: 상자 안에 꽉 차게 그려요
function shapePath(g, e) {
  const { x, y, w, h: hh } = e, cx = x + w / 2, cy = y + hh / 2, P = pts => { pts.forEach(([fx, fy], i) => g[i ? 'lineTo' : 'moveTo'](x + fx * w, y + fy * hh)); g.closePath(); }; g.beginPath();
  switch (e.kind) {
    case 'ellipse': g.ellipse(cx, cy, w / 2, hh / 2, 0, 0, Math.PI * 2); break;
    case 'round': g.roundRect(x, y, w, hh, Math.min(w, hh) * 0.22); break;
    case 'tri': P([[0.5, 0], [1, 1], [0, 1]]); break;
    case 'diamond': P([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]); break;
    case 'star': P(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.2 : 0.5; return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r / 0.95]; })); break;
    case 'burst': P(Array.from({ length: 24 }, (_, i) => { const a = i * Math.PI / 12, r = i % 2 ? 0.36 : 0.5; return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r]; })); break;
    case 'arrow': P([[0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7]]); break;
    case 'heart': g.moveTo(cx, y + hh * 0.28); g.bezierCurveTo(cx - w * 0.05, y - hh * 0.05, x - w * 0.12, y + hh * 0.12, x + w * 0.02, y + hh * 0.42); g.bezierCurveTo(x + w * 0.1, y + hh * 0.68, cx - w * 0.12, y + hh * 0.82, cx, y + hh); g.bezierCurveTo(cx + w * 0.12, y + hh * 0.82, x + w * 0.9, y + hh * 0.68, x + w * 0.98, y + hh * 0.42); g.bezierCurveTo(x + w * 1.12, y + hh * 0.12, cx + w * 0.05, y - hh * 0.05, cx, y + hh * 0.28); g.closePath(); break;
    default: g.rect(x, y, w, hh);
  }
}
// 그라디언트 화면(8.x처럼): 칠 색에서 끝 색(없으면 투명)으로. gdir = 물드는 쪽 (아래로·위로·오른쪽으로·왼쪽으로)
export const GDIRS = [['down', '위 → 아래'], ['up', '아래 → 위'], ['right', '왼쪽 → 오른쪽'], ['left', '오른쪽 → 왼쪽']];
function gradOf(g, e) {
  const d = e.gdir || 'down', { x, y, w, h: hh } = e;
  return d === 'up' ? g.createLinearGradient(0, y + hh, 0, y) : d === 'right' ? g.createLinearGradient(x, 0, x + w, 0) : d === 'left' ? g.createLinearGradient(x + w, 0, x, 0) : g.createLinearGradient(0, y, 0, y + hh);
}
function drawShape(g, e) {
  g.save(); g.globalAlpha *= e.op ?? 1; g.lineJoin = 'round'; shapePath(g, e);
  if (e.fill) { if (e.fill2 || e.grad) { const gr = gradOf(g, e); gr.addColorStop(0, e.fill); gr.addColorStop(1, e.fill2 || e.fill + '00'); g.fillStyle = gr; } else g.fillStyle = e.fill; g.fill(); }
  if (e.bw) { g.lineWidth = e.bw; g.strokeStyle = e.bc || '#111111'; g.stroke(); } g.restore();
}
// 카메라 틀: 뷰파인더·녹화·영화 띠·비디오테이프·필름. 상자 크기에 맞춰 그려요
function drawFrame(g, e) {
  const { x, y, w, h: hh } = e, u = Math.min(w, hh) / 100, col = e.color || '#ffffff', font = sz => `700 ${sz}px "Consolas", "Menlo", "Malgun Gothic", monospace`, txt = (t, tx, ty, sz, al = 'left') => { g.font = font(sz); g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, tx, ty); };
  g.save(); g.globalAlpha *= e.op ?? 1; g.beginPath(); g.rect(x, y, w, hh); g.clip(); g.fillStyle = g.strokeStyle = col; g.lineWidth = Math.max(1, u * 0.9); g.lineCap = 'square';
  const rec = (tx, ty) => { g.save(); g.fillStyle = '#ff2b2b'; g.beginPath(); g.arc(tx, ty, u * 2.2, 0, Math.PI * 2); g.fill(); g.restore(); txt('REC', tx + u * 4.5, ty, u * 5.5); };
  if (e.kind === 'letterbox') { g.fillStyle = e.color2 || '#000000'; const b = hh * (e.bar ?? 12) / 100; g.fillRect(x, y, w, b); g.fillRect(x, y + hh - b, w, b); }
  else if (e.kind === 'film') { g.fillStyle = e.color2 || '#000000'; const b = w * 0.08, n = Math.max(4, Math.round(hh / (b * 1.1))); g.fillRect(x, y, b, hh); g.fillRect(x + w - b, y, b, hh); g.fillStyle = col; for (let i = 0; i < n; i++) { const yy = y + (i + 0.25) * hh / n, sh = hh / n * 0.5; g.fillRect(x + b * 0.25, yy, b * 0.5, sh); g.fillRect(x + w - b * 0.75, yy, b * 0.5, sh); } }
  else if (e.kind === 'vhs') { g.save(); g.globalAlpha *= 0.1; for (let yy = y; yy < y + hh; yy += u * 1.6) g.fillRect(x, yy, w, u * 0.5); g.restore(); txt('PLAY ▶', x + u * 6, y + u * 8, u * 6.5); txt(e.text || 'AM 12:00  JAN. 01 2026', x + u * 6, y + hh - u * 8, u * 5.5); txt('SP', x + w - u * 6, y + u * 8, u * 5.5, 'right'); }
  else if (e.kind === 'rec') { rec(x + u * 7, y + u * 8); txt(e.text || '00:00:12:05', x + w - u * 6, y + u * 8, u * 5.5, 'right'); }
  else if (e.kind === 'cctv') {   // CCTV: 얇은 모서리, 위에 카메라 이름과 날짜·시각, 아래에 녹화 점 (8.x 카메라 템플릿처럼)
    const m = u * 5, L = u * 9; g.lineWidth = Math.max(1, u * 0.45); for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const px = x + (sx ? w - m : m), py = y + (sy ? hh - m : m); g.beginPath(); g.moveTo(px + (sx ? -L : L), py); g.lineTo(px, py); g.lineTo(px, py + (sy ? -L : L)); g.stroke(); }
    txt(e.text || 'CAM 01  2026-01-01  23:41:07', x + u * 9, y + u * 9.5, u * 4.2); rec(x + u * 10, y + hh - u * 10);
  }
  else if (e.kind === 'phone') {   // 폰 촬영 (8.x처럼): 위아래 반투명 띠, 아래 가운데 찍기 단추, 왼쪽 사진 칸, 오른쪽 카메라 바꾸기, 위에 시각과 배율
    const bh = Math.max(u * 14, hh * 0.13), th = Math.max(u * 9, hh * 0.07);
    g.save(); g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(x, y, w, th); g.fillRect(x, y + hh - bh, w, bh); g.restore();
    g.save(); g.globalAlpha *= 0.35; g.lineWidth = Math.max(1, u * 0.3); g.beginPath(); for (const f of [1 / 3, 2 / 3]) { g.moveTo(x + w * f, y + th); g.lineTo(x + w * f, y + hh - bh); g.moveTo(x, y + th + (hh - th - bh) * f); g.lineTo(x + w, y + th + (hh - th - bh) * f); } g.stroke(); g.restore();   // 3등분 선
    const cy = y + hh - bh / 2, R = Math.min(bh * 0.34, w * 0.09);
    g.beginPath(); g.arc(x + w / 2, cy, R, 0, Math.PI * 2); g.lineWidth = Math.max(1, R * 0.16); g.stroke(); g.beginPath(); g.arc(x + w / 2, cy, R * 0.78, 0, Math.PI * 2); g.fill();
    const sq = R * 1.3; g.save(); g.globalAlpha *= 0.85; g.fillRect(x + w * 0.18 - sq / 2, cy - sq / 2, sq, sq); g.restore();
    g.beginPath(); g.arc(x + w * 0.82, cy, R * 0.62, 0, Math.PI * 2); g.lineWidth = Math.max(1, R * 0.1); g.stroke(); g.beginPath(); g.arc(x + w * 0.82, cy, R * 0.62, -0.4, 1.2); g.stroke();
    txt(e.text || '00:12', x + w / 2, y + th / 2, th * 0.5, 'center');
    g.save(); g.fillStyle = '#ff3b30'; g.beginPath(); g.arc(x + w / 2 - th * 1.15, y + th / 2, th * 0.14, 0, Math.PI * 2); g.fill(); g.restore();
    const pz = y + hh - bh - u * 8; g.save(); g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(x + w / 2, pz, u * 4.2, 0, Math.PI * 2); g.fill(); g.restore(); txt('1×', x + w / 2, pz, u * 3.6, 'center');
  }
  else if (e.kind === 'polaroid') {   // 폴라로이드: 두꺼운 종이 테두리(아래가 넓어요), 아래 칸에 손글씨처럼 한 줄
    const side = Math.min(w, hh) * 0.06, bot = Math.min(w, hh) * 0.22, paper = e.color2 || '#f7f4ec';
    g.save(); g.fillStyle = paper; g.beginPath(); g.rect(x, y, w, hh); g.rect(x + side, y + side, w - side * 2, hh - side - bot); g.fill('evenodd');
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = Math.max(1, side * 0.06); g.strokeRect(x + side, y + side, w - side * 2, hh - side - bot); g.restore();
    if (e.text !== '') { g.save(); g.fillStyle = e.color && e.color !== '#ffffff' ? e.color : '#33302b'; g.font = `${Math.round(bot * 0.3)}px "Nanum Pen Script", "Gaegu", "Comic Sans MS", cursive`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e.text || '2026. 1. 1', x + w / 2, y + hh - bot / 2); g.restore(); }
  }
  else {   // 뷰파인더
    const m = u * 5, L = u * 12; for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const px = x + (sx ? w - m : m), py = y + (sy ? hh - m : m); g.beginPath(); g.moveTo(px + (sx ? -L : L), py); g.lineTo(px, py); g.lineTo(px, py + (sy ? -L : L)); g.stroke(); }
    const cx = x + w / 2, cy = y + hh / 2; g.beginPath(); g.moveTo(cx - u * 4, cy); g.lineTo(cx + u * 4, cy); g.moveTo(cx, cy - u * 4); g.lineTo(cx, cy + u * 4); g.stroke();
    rec(x + w - u * 26, y + u * 12); txt(e.text || '01:21/18:05', x + w - u * 9, y + u * 19, u * 4.5, 'right');
    const bx = x + u * 22, by = y + u * 9.5; g.strokeRect(bx, by, u * 14, u * 6); g.fillRect(bx + u * 14, by + u * 1.8, u * 1.4, u * 2.4); for (let i = 0; i < 4; i++) g.fillRect(bx + u * 1.2 + i * u * 3.1, by + u * 1.2, u * 2.3, u * 3.6); txt('60min', bx, by + u * 12, u * 4.2);
  }
  g.restore();
}
// 요소가 그려질 수 있는 곳(넉넉히): 말풍선 꼬리, 테두리·그림자·후광·번짐까지. 자동 흰칠은 제 컷, 이어 붙인 말풍선은 한 덩어리로
function visBox(pg, e) {
  const P = e.cz && pg.els.find(o => o.id === e.cz), list = P ? [P] : e.type === 'bubble' && e.join ? joined(pg, e) : [e]; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of list) { const pts = cornersOf(o), m = Math.max(o.w, o.h) * 0.3 + 40 + (o.bw || 0) + Math.abs(o.sh || 0) + (o.soft || 0) * 2 + (o.glow || 0) * 2 + (o.shDist || 0) + (o.shBlur || 0) * 2 + (o.ext || 0) * 2 + (o.sw || 0) + (o.sw2 || 0) + (o.ol ? Math.max(o.w, o.h) * 0.1 : 0) + (o.boxPad || 0); if (o.type === 'bubble' && o.tail) pts.push([o.tx, o.ty]);
    for (const [x, y] of pts) { x0 = Math.min(x0, x - m); y0 = Math.min(y0, y - m); x1 = Math.max(x1, x + m); y1 = Math.max(y1, y + m); } }
  return [x0, y0, x1, y1];
}
// 요소 진하기·섞는 법: 따로 그린 뒤 한 번에 얹어요 (테두리와 속, 획끼리 겹친 곳이 진해지지 않게). 스티커·도형·틀·글자는 제 진하기를 그릴 때 써요
const OWN_OP = new Set(['panel', 'bubble', 'lines', 'draw']);
const isoOf = e => { const a = OWN_OP.has(e.type) ? clamp(e.op ?? 1, 0, 1) : 1; return a < 1 || e.blend ? { a, blend: e.blend } : null; };
function isolated(g, iso, b, paint) {
  if (!g.canvas) { g.save(); g.globalAlpha *= iso.a; if (iso.blend) g.globalCompositeOperation = iso.blend; paint(g); g.restore(); return; }
  const t = g.getTransform(), cs = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(([x, y]) => t.transformPoint({ x, y }));
  const x0 = Math.max(0, Math.floor(Math.min(...cs.map(q => q.x)))), y0 = Math.max(0, Math.floor(Math.min(...cs.map(q => q.y)))), x1 = Math.min(g.canvas.width, Math.ceil(Math.max(...cs.map(q => q.x)))), y1 = Math.min(g.canvas.height, Math.ceil(Math.max(...cs.map(q => q.y)))); if (x1 - x0 < 1 || y1 - y0 < 1) return;
  const off = document.createElement('canvas'); off.width = x1 - x0; off.height = y1 - y0; const og = off.getContext('2d'); og.setTransform(t.a, t.b, t.c, t.d, t.e - x0, t.f - y0); paint(og);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha *= iso.a; if (iso.blend) g.globalCompositeOperation = iso.blend; g.drawImage(off, x0, y0); g.restore();
}
// 페이지 그리기. opt.view = [x0, y0, x1, y1]: 그 안에 걸친 요소만 그려요 (화면에 보이는 곳, 내보낼 조각). opt.raw: 가리기·자동 흰칠을 빼고 그려요 (원본 판)
export function renderPage(g, pg, opt = {}) {
  g.fillStyle = pg.bg || '#fff'; g.fillRect(0, 0, pg.w, pg.h); const done = new Set(), v = opt.view;
  for (const e of pg.els) {
    if (e.hide || done.has(e.id) || (opt.raw && (e.cz || e.type === 'cover'))) continue;
    if (v) { const b = visBox(pg, e); if (b[2] < v[0] || b[0] > v[2] || b[3] < v[1] || b[1] > v[3]) continue; }
    if (e.cz) { const P = pg.els.find(o => o.id === e.cz); if (P && P.type === 'panel') { if (!P.hide) drawCz(g, e, P); continue; } }   // 자동 흰칠은 제 컷을 따라, 컷 안에만
    if (e.type === 'cover') { drawCover(g, e); continue; }
    const paint = gg => { if (e.type !== 'bubble') return drawEl(gg, e); const grp = joined(pg, e).filter(o => !o.hide); grp.forEach(o => done.add(o.id)); drawBubbles(gg, grp); grp.forEach(o => bubbleText(gg, o)); };   // 이어 붙인 말풍선은 맨 아래 것의 차례에 한 덩어리로
    const iso = isoOf(e); if (iso) isolated(g, iso, visBox(pg, e), paint); else paint(g);
  }
}
async function pageCanvas(pg, k = 1) {
  await Promise.all(pg.els.flatMap(e => [e.mediaId, ...(e.layers || []).map(L => L.mediaId)]).filter(Boolean).map(ensureBitmap));
  const c = document.createElement('canvas'); c.width = Math.round(pg.w * k); c.height = Math.round(pg.h * k); const g = c.getContext('2d'); g.scale(k, k); renderPage(g, pg); return c;
}
// 화면 맞추기: 긴 페이지(웹툰, 높이가 폭의 1.8배보다 길면)는 8.x처럼 폭에 맞춰 맨 위부터 보여요. how = 'auto' | 'width' | 'page'
function fit(how = 'auto') {
  const pg = pageOf(); if (!pg || !wrap) return; const W = wrap.clientWidth, H = wrap.clientHeight, zw = (W - 48) / pg.w, zp = Math.min(zw, (H - 48) / pg.h), wide = how === 'width' || (how === 'auto' && pg.h > pg.w * 1.8 && zw > zp * 1.05);
  V.zoom = clamp(wide ? zw : zp, 0.02, 16); V.ox = (W - pg.w * V.zoom) / 2; V.oy = wide && pg.h * V.zoom > H - 48 ? 24 : (H - pg.h * V.zoom) / 2;
  V.fitted = pg.id; V.fitHow = wide ? 'width' : 'page'; V.fitAt = [V.zoom, V.ox, V.oy]; draw();
}
// Ctrl+0·배율 단추: 맞춘 그대로면 폭 맞춤과 전체 보기를 오가고, 옮기거나 키운 뒤면 다시 맞춰요
function refit() { if (!pageOf() || !wrap) return; const same = V.fitAt && V.fitted === pageOf().id && [V.zoom, V.ox, V.oy].every((v, i) => Math.abs(v - V.fitAt[i]) < 0.5); fit(same ? (V.fitHow === 'width' ? 'page' : 'width') : 'auto'); tick(); emit(); }
// 고른 것이 화면 밖에 있으면 그쪽으로 화면을 옮겨요 (긴 페이지에 새로 넣은 컷, 요소 목록에서 고른 것, 붙여넣은 것)
function reveal(list) {
  list = list.filter(Boolean); if (!wrap || !list.length) return; const W = wrap.clientWidth, H = wrap.clientHeight, z = V.zoom, pts = list.flatMap(cornersOf), x0 = Math.min(...pts.map(p => p[0])), x1 = Math.max(...pts.map(p => p[0])), y0 = Math.min(...pts.map(p => p[1])), y1 = Math.max(...pts.map(p => p[1]));
  if (V.oy + y0 * z < 0 || V.oy + y1 * z > H) V.oy = (y1 - y0) * z < H - 80 ? H / 2 - (y0 + y1) / 2 * z : 40 - y0 * z;   // 화면에 다 들어가면 가운데로, 길면 윗부분부터
  if (V.ox + x0 * z < 0 || V.ox + x1 * z > W) V.ox = (x1 - x0) * z < W - 80 ? W / 2 - (x0 + x1) / 2 * z : 40 - x0 * z;
  draw();
}
const scrollBy = (dx, dy) => { V.ox -= dx; V.oy -= dy; draw(); };
// 스크롤 막대: 페이지가 화면보다 길거나 넓으면 오른쪽·아래쪽에 나와요. 끌어서 옮기고, 빈 곳을 누르면 한 화면씩 건너뛰어요
function makeBars() {
  const mk = ax => { const th = h('div', { style: 'position:absolute;border-radius:4px;background:var(--edge);' + (ax === 'y' ? 'left:2px;right:2px' : 'top:2px;bottom:2px') }), tr = h('div.cut-scroll', { 'aria-hidden': 'true', title: '끌어서 페이지를 옮겨요', style: 'position:absolute;z-index:2;border-radius:5px;background:rgba(128,128,128,.14);' + (ax === 'y' ? 'right:2px;top:2px;width:10px' : 'left:2px;bottom:2px;height:10px') }, th);
    tr.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); const b = V.bars[ax]; if (!b.span) return; const pos = ev => (ax === 'y' ? ev.clientY : ev.clientX);
      if (e.target === th) { const p0 = pos(e), o0 = ax === 'y' ? V.oy : V.ox, k = b.span / b.len * V.zoom; return drag(e, ev => { const v = o0 - (pos(ev) - p0) * k; if (ax === 'y') V.oy = v; else V.ox = v; draw(); }); }
      const r = tr.getBoundingClientRect(), at = pos(e) - (ax === 'y' ? r.top : r.left), page = (ax === 'y' ? wrap.clientHeight : wrap.clientWidth) * 0.9 * (at < b.at ? -1 : 1); if (ax === 'y') scrollBy(0, page); else scrollBy(page, 0); tick(); });
    return { tr, th, at: 0, len: 1, span: 0 }; };
  V.bars = { y: mk('y'), x: mk('x') }; return [V.bars.y.tr, V.bars.x.tr];
}
function placeBars(pg) {
  if (!V.bars || !wrap) return; const W = wrap.clientWidth, H = wrap.clientHeight, z = V.zoom, I = {};
  for (const ax of ['y', 'x']) { const full = ax === 'y' ? H : W, o = ax === 'y' ? V.oy : V.ox, size = pg ? (ax === 'y' ? pg.h : pg.w) : 0, pad = 24 / z, v0 = -o / z, v1 = (full - o) / z; I[ax] = { full, v0, v1, c0: Math.min(v0, -pad), c1: Math.max(v1, size + pad), on: !!pg && (v0 > -pad + 0.5 || v1 < size + pad - 0.5) }; }
  for (const ax of ['y', 'x']) { const b = V.bars[ax], a = I[ax], other = I[ax === 'y' ? 'x' : 'y'].on; b.tr.hidden = !a.on; b.tr.style[ax === 'y' ? 'bottom' : 'right'] = other ? '14px' : '2px'; if (!a.on) { b.span = 0; continue; }
    b.span = a.c1 - a.c0; b.len = Math.max(20, a.full - (other ? 16 : 4)); b.at = (a.v0 - a.c0) / b.span * b.len; const L = Math.max(24, (a.v1 - a.v0) / b.span * b.len);
    b.th.style[ax === 'y' ? 'top' : 'left'] = Math.min(b.at, b.len - L) + 'px'; b.th.style[ax === 'y' ? 'height' : 'width'] = L + 'px'; }
}
function draw() {
  placeBars(cv && !cv.hidden ? pageOf() : null);
  if (!cv) return; const pg = pageOf(), dpr = devicePixelRatio || 1, W = wrap.clientWidth, H = wrap.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); if (!pg) return;
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(V.ox + 2, V.oy + 3, pg.w * V.zoom, pg.h * V.zoom);
  ctx.save(); ctx.translate(V.ox, V.oy); ctx.scale(V.zoom, V.zoom); ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pg.w, pg.h); ctx.clip(); renderPage(ctx, pg, { view: [-V.ox / V.zoom, -V.oy / V.zoom, (W - V.ox) / V.zoom, (H - V.oy) / V.zoom] }); ctx.restore();   // 긴 페이지도 보이는 곳에 걸친 것만 그려요
  const e = elOf(), px = 1 / V.zoom, M = multiOf(), B = M && boxOf(M);
  // 자동 흰칠 뒤에 컷 안에 새로 보이게 된 곳이 있는 컷: 주황 점선 (화면에만)
  for (const P of czBad(pg)) { ctx.save(); if (P.rot) { ctx.translate(P.x + P.w / 2, P.y + P.h / 2); ctx.rotate(P.rot * Math.PI / 180); ctx.translate(-(P.x + P.w / 2), -(P.y + P.h / 2)); } ctx.lineWidth = 5 * px; ctx.strokeStyle = '#ff8a1f'; ctx.setLineDash([10 * px, 6 * px]); panelPath(ctx, P); ctx.stroke(); ctx.restore(); }   // 굵게: 고른 컷의 파란 선 밑에서도 보이게
  for (const o of group()) if (o !== e && !o.cz) { ctx.lineWidth = px; ctx.strokeStyle = '#4b9fe8'; ctx.beginPath(); cornersOf(o).forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y)); ctx.closePath(); ctx.stroke(); }
  if (B) { const kn = multiKnob(B), r = 4.5 * px; ctx.save(); ctx.lineWidth = px; ctx.strokeStyle = '#4b9fe8'; ctx.setLineDash([5 * px, 4 * px]); ctx.strokeRect(B.x, B.y, B.w, B.h); ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(B.x + B.w / 2, B.y); ctx.lineTo(kn.x, kn.y); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(kn.x, kn.y, 5.5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); for (const H of multiHandles(B)) { ctx.fillRect(H.x - r, H.y - r, r * 2, r * 2); ctx.strokeRect(H.x - r, H.y - r, r * 2, r * 2); } ctx.restore(); }
  for (const o of [e].filter(Boolean)) {
    ctx.save(); if (o.rot) { ctx.translate(o.x + o.w / 2, o.y + o.h / 2); ctx.rotate(o.rot * Math.PI / 180); ctx.translate(-(o.x + o.w / 2), -(o.y + o.h / 2)); }
    ctx.lineWidth = px; ctx.strokeStyle = V.pan === o.id ? '#d3a94e' : '#4b9fe8'; ctx.strokeRect(o.x, o.y, o.w, o.h); ctx.fillStyle = '#fff'; const r = 3.5 * px;
    if (V.pan !== o.id && !B) { for (const [x, y] of handlesOf(o)) { ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.strokeRect(x - r, y - r, r * 2, r * 2); }
      const kn = knobOf(o); ctx.beginPath(); ctx.moveTo(o.x + o.w / 2, o.y); ctx.lineTo(kn.x, kn.y); ctx.stroke(); ctx.beginPath(); ctx.arc(kn.x, kn.y, 4.5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.restore();
    if (o.type === 'bubble' && o.tail) { ctx.beginPath(); ctx.arc(o.tx, o.ty, 4.5 * px, 0, Math.PI * 2); ctx.fillStyle = '#d3a94e'; ctx.fill(); ctx.stroke(); }
  }
  if (V.guides) { ctx.lineWidth = px; ctx.strokeStyle = '#ff4fa3'; ctx.beginPath(); if (V.guides.x != null) { ctx.moveTo(V.guides.x, -1e5); ctx.lineTo(V.guides.x, 1e5); } if (V.guides.y != null) { ctx.moveTo(-1e5, V.guides.y); ctx.lineTo(1e5, V.guides.y); } ctx.stroke(); }
  const d = V.draft; if (d) { ctx.lineWidth = px; ctx.strokeStyle = '#eaf4ff'; ctx.setLineDash([4 * px, 3 * px]); ctx.strokeRect(d.x, d.y, d.w, d.h); }
  if (V.penLine && V.penLine.pts.length) { const L = V.penLine; ctx.save(); ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = ctx.fillStyle = L.color; ctx.setLineDash([]); strokeOne(ctx, L.pts, q => q, L.size); ctx.restore(); }
  const bs = brushSize(); if (bs && V.hover && !V.penLine) { ctx.save(); ctx.lineWidth = px; ctx.strokeStyle = V.erase && V.tool === 'cover' ? '#50beff' : '#ff4fa3'; ctx.setLineDash([3 * px, 3 * px]); ctx.beginPath(); ctx.arc(V.hover.x, V.hover.y, bs / 2, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }   // 붓 크기 동그라미 ([ ]로 바꿔요)
  if (V.cutLine) { const c = V.cutLine; ctx.lineWidth = 2 * px; ctx.strokeStyle = '#ff4fa3'; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(c.a.x, c.a.y); ctx.lineTo(c.b.x, c.b.y); ctx.stroke(); }
  ctx.restore();
}
const toPage = (sx, sy) => ({ x: (sx - V.ox) / V.zoom, y: (sy - V.oy) / V.zoom });
// 카메라 틀은 컷 위에 얹는 거라, 가장자리 띠(짧은 변의 8%, 화면에서 적어도 10px)만 눌려요. 가운데를 누르면 밑에 있는 컷이 골라져요. 틀은 가장자리나 요소 목록에서 골라요
const frameMid = (e, p) => { if (e.type !== 'frame') return false; const b = Math.min(Math.max(Math.min(e.w, e.h) * 0.08, 10 / V.zoom), Math.min(e.w, e.h) / 2); return p.x > e.x + b && p.y > e.y + b && p.x < e.x + e.w - b && p.y < e.y + e.h - b; };
const panelAt = (pg, p) => [...pg.els].reverse().find(x => { if (x.type !== 'panel' || x.hide) return false; const q = toLocal(x, p); return q.x >= x.x && q.y >= x.y && q.x <= x.x + x.w && q.y <= x.y + x.h; }) || null;   // 그림을 놓을 컷 (돌린 컷도)
const hit = (pg, p0) => { for (let i = pg.els.length - 1; i >= 0; i--) { const e = pg.els[i], p = toLocal(e, p0); if (e.hide || e.lock || frameMid(e, p)) continue; if ((p.x >= e.x && p.y >= e.y && p.x <= e.x + e.w && p.y <= e.y + e.h) || (e.type === 'bubble' && e.tail && inBubble(e, p0.x, p0.y))) return e; } return null; };

// ---- 번역: 페이지의 대사를 모아 제미나이에 보내고, 같은 차례로 받아 넣어요 ----
const LANGS = [['polish', '번역하지 않고 다듬기만'], ['Korean', '한국어'], ['English', '영어'], ['Japanese', '일본어'], ['Simplified Chinese', '중국어 (간체)'], ['Traditional Chinese', '중국어 (번체)'], ['Spanish', '스페인어']];
// 용어집·말투 메모 (8.x처럼): 대사 번역·다듬기와 그림 속 글자 번역에 모두 들어가요. 처음에는 영상 자막 번역에 적어 둔 것을 가져와요
const trMemo = () => { let g = settings.get('trGloss'), n = settings.get('trNotes'); if (g == null || n == null) { let vs = {}; try { vs = JSON.parse(localStorage.getItem(NS + 'VsCfg') || '{}') || {}; } catch (_) { /* 자막 설정이 없으면 빈칸 */ } if (g == null) g = String(vs.gloss || ''); if (n == null) n = String(vs.notes || ''); } return { gloss: String(g), notes: String(n) }; };
const trRules = () => { const { gloss, notes } = trMemo(), gl = gloss.split('\n').map(t => t.trim()).filter(t => t.includes('=')).slice(0, 200); return (gl.length ? `\nGlossary (always use these translations; names, terms, nicknames):\n${gl.map(t => '- ' + t).join('\n')}` : '') + (notes.trim() ? `\nNotes from the user about characters and tone (follow them):\n${notes.trim().slice(0, 2000)}` : ''); };
const memoFold = () => { const m = trMemo(), ta = (k, label, ph, rows) => h('label.stack', null, h('span.field-name', null, label), h('textarea.text.area', { rows, 'aria-label': label, spellcheck: false, placeholder: ph, value: m[k], onchange: ev => settings.set(k === 'gloss' ? 'trGloss' : 'trNotes', ev.target.value) }));
  return h('details.sec-fold', { open: !!(m.gloss.trim() || m.notes.trim()) }, h('summary', null, '용어집·말투 메모'), ta('gloss', "용어집 (한 줄에 하나씩 '원문 = 번역')", 'カイ = 카이\n先輩 = 선배', 3), ta('notes', '말투·관계 메모', '예: 둘은 연인, 서로 반말', 2), h('p.panel-note', null, '이름·호칭을 늘 같게 옮기고 말투를 맞춰요. 대사 번역·다듬기와 그림 속 글자 번역에 모두 들어가요.')); };
export async function translateTexts(texts, lang, tone, ai) {
  const r = await generate('translate', settings.get('textModel'), {
    systemInstruction: { parts: [{ text: (lang === 'polish' ? `You polish comic dialogue without translating it: keep each line in its original language and meaning, and make it read naturally as spoken dialogue (fix awkward wording, spacing and punctuation). The input is a JSON array of lines in reading order. Return ONLY a JSON array of strings with exactly the same number of items in the same order. Keep line breaks (\\n) where they help the line fit a speech bubble.${tone ? ' Tone: ' + tone : ''}` : `You translate comic dialogue into ${lang}. The input is a JSON array of lines in reading order. Return ONLY a JSON array of strings with exactly the same number of items in the same order. Keep line breaks (\\n) where they help the line fit a speech bubble. Keep names, sound effects and tone natural for ${lang} comics.${tone ? ' Tone: ' + tone : ''}`) + trRules() }] },
    contents: [{ role: 'user', parts: [{ text: JSON.stringify(texts) }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.4 } }, ai);
  let out; try { out = JSON.parse(r.text.replace(/^```(?:json)?|```$/g, '').trim()); } catch (_) { throw new Error('제미나이의 답을 읽지 못했어요. 다시 해 주세요.'); }
  if (!Array.isArray(out) || out.length !== texts.length) throw new Error(`대사 ${texts.length}줄을 보냈는데 ${Array.isArray(out) ? out.length : 0}줄이 돌아왔어요. 다시 해 주세요.`);
  return out.map(String);
}
const isTx = e => e.type === 'bubble' || e.type === 'text';   // 번역할 대사: 말풍선과 글자만 (카메라 틀의 글은 빼요)
const isOver = e => e.type === 'bubble' && e.from != null;   // 그림 속 글자 번역이 얹은 덮개 (원문을 from에 기억해요)
// 번역 덮개 다루기: 원문 보기(덮개 숨기기)·번역 보기, 덮개 모두 지우기 (8.x의 원문 보기·번역 지우기)
function overBtns(pg) {
  const ov = pg.els.filter(isOver); if (!ov.length) return null; const hid = ov.every(o => o.hide);
  return h('div.btn-row', null, h('button.btn.small', { title: hid ? '숨겨 둔 번역 덮개를 다시 보여요' : '번역 덮개를 숨겨서 그림 속 원래 글자를 봐요', onclick: () => { for (const o of ov) { if (hid) delete o.hide; else o.hide = true; } commit(hid ? '번역 보기' : '원문 보기'); } }, hid ? '번역 보기' : '원문 보기'),
    h('button.btn.small', { title: '그림 속 글자 번역으로 얹은 덮개를 이 페이지에서 모두 지워요', onclick: () => { pg.els = pg.els.filter(o => !isOver(o)); V.sel = null; V.more = null; commit('번역 덮개 지우기'); toast(`번역 덮개 ${ov.length}개를 지웠어요. 마음이 바뀌면 Ctrl+Z`); } }, `번역 덮개 지우기 (${ov.length})`));
}
// 번역 예상 금액 (8.x처럼 창에 미리): 대사는 쪽마다 한 번, 그림 속 글자는 조각마다 한 번 보내요. 지난 기록으로 따로 보정해요
const trPieces = p => (isLong(p) ? Math.ceil(p.h / Math.round(p.w * 1.4)) : 1);
// 말마다 대사 보관: 번역은 그 말 칸에 따로 넣어요 (원문은 그대로). 다듬기만은 지금 보이는 대사를 그 자리에서 고쳐요
const trCode = T => (T.lang === 'polish' ? null : codeOf(T.lang));   // 번역해 넣을 말 칸
const trImg = T => !!(T.img && trCode(T));   // 그림 속 글자는 번역할 때만 (다듬기만이면 찾지 않아요)
// 보낼 대사: 원문에서 옮겨요. 이미 그 말로 보고 있는 대사(번역이 있는 것)는 그 대사를 바탕으로 다시 번역해요
const trSrc = (e, L) => (L && !((e.tv || SRC) === L && hasLang(e, L) && !isOld(e, L)) ? srcText(e) : e.text);   // 원문이 바뀐 옛 번역은 새 원문에서 옮겨요
const trWant = (T, e) => { const L = trCode(T); return isTx(e) && (L ? isMine(e) && !(T.only && hasLang(e, L) && !isOld(e, L)) : !e.trf) && !!String(trSrc(e, L) || '').trim(); };   // 다듬기는 원문을 빌려 보여 주는 칸은 빼요
function trEstParts(T, pg) {
  const list = T.all ? pages() : [pg], md = settings.get('textModel'), memo = trRules() + (T.tone || ''), L = trCode(T), reqs = list.map(p => p.els.filter(e => trWant(T, e) && !(trImg(T) && isOver(e))).map(e => String(trSrc(e, L)))).filter(q => q.length);   // 그림 속 글자를 다시 찾으면 예전 덮개는 새것으로 바뀌어서 빼요
  return { md, n: reqs.reduce((a, q) => a + q.length, 0), pieces: trImg(T) ? list.reduce((a, p) => a + trPieces(p), 0) : 0, tx: reqs.length ? estTx(md, reqs, memo) : 0, img: trImg(T) ? estTrImg(md, list.reduce((a, p) => a + trPieces(p), 0), memo) : 0 };
}
function trEst(T, pg) {
  const E = trEstParts(T, pg), parts = [...(E.n ? [['tr', E.tx]] : []), ...(E.pieces ? [['trImg', E.img]] : [])];
  return parts.length ? estMix(E.md, parts, [E.n ? `대사 ${E.n}줄` : '', E.pieces ? `그림 ${E.pieces}조각` : '', '모델 ' + modelName(E.md)].filter(Boolean).join(', ')) : '';
}
function translateDialog() {
  const T = { lang: 'Korean', all: false, tone: '', ...(settings.get('tr') || {}) }, pg = pageOf(); if (!pg) return; flush();
  const count = all => (all ? pages() : [pg]).reduce((n, p) => n + p.els.filter(e => trWant(T, e)).length, 0), L0 = () => trCode(T), seen = viewOf(pages()), redo = () => (T.all ? pages() : [pg]).reduce((n, p) => n + p.els.filter(e => isMine(e) && hasLang(e, L0()) && trWant(T, e)).length, 0), olds = () => (T.all ? pages() : [pg]).reduce((n, p) => n + p.els.filter(e => isMine(e) && isOld(e, L0())).length, 0);
  const box = h('div.vid-form'), drawBox = () => box.replaceChildren(
    h('p.dlg-text', null, L0() ? "말풍선과 글자의 대사를 제미나이로 번역해 그 언어 칸에 따로 넣어요. 원문은 그대로 남고, '보는 언어'에서 원문과 번역을 오가며 보고 고쳐요." : '대사를 번역하지 않고 자연스럽게 다듬어 지금 보이는 자리에 바꿔 넣어요. 되돌리기로 원래 대사로 돌아갈 수 있어요.'),
    h('label.field', null, h('span.field-name.w', null, '어느 언어로'), h('select.text', { 'aria-label': '번역할 언어', onchange: e => { T.lang = e.target.value; drawBox(); } }, LANGS.map(([v, t]) => h('option', { value: v, selected: T.lang === v }, t)))),
    L0() && seen === L0() ? h('p.panel-note', null, `지금 ${nameKo(seen)}로 보고 있어서, 이미 ${nameKo(seen)}로 번역한 대사는 보이는 그 대사를 바탕으로 다시 번역해요. 원문에서 새로 번역하려면 '보는 언어'를 원문으로 바꾼 뒤에 해요.`) : '',
    L0() ? h('label.check', { title: '이미 번역한 대사는 그대로 두고, 새로 넣거나 아직 번역하지 않은 대사만 보내요' }, h('input', { type: 'checkbox', checked: !!T.only, onchange: e => { T.only = e.target.checked; drawBox(); } }), `아직 ${nameKo(L0())} 번역이 없는 대사만 (원문이 바뀐 대사도 넣어요)`) : '',
    L0() && olds() ? h('p.panel-note', null, `원문을 고친 뒤로 ${nameKo(L0())} 번역이 옛 대사 그대로인 것이 ${olds()}개 있어요. 새 원문에서 다시 옮겨요.`) : '',
    L0() && !T.only && redo() ? h('p.panel-note', null, `이미 ${nameKo(L0())} 번역이 있는 대사 ${redo()}개는 새 번역으로 바뀌어요. 고쳐 둔 번역을 지키려면 위 칸을 켜요.`) : '',
    h('label.field', null, h('span.field-name.w', null, '말투'), h('input.text', { type: 'text', value: T.tone, placeholder: '비워 두면 원문 그대로. 예: 반말, 거친 말투', 'aria-label': '말투', onchange: e => { T.tone = e.target.value.trim(); const p = box.querySelector('.api-est'); if (p) p.textContent = trEst(T, pg); } })),
    h('label.check', null, h('input', { type: 'checkbox', checked: T.all, onchange: e => { T.all = e.target.checked; drawBox(); } }), `모든 페이지 (${pages().length}쪽)`),
    L0() ? h('label.check', null, h('input', { type: 'checkbox', checked: !!T.img, onchange: e => { T.img = e.target.checked; drawBox(); } }), '그림 속에 그려진 글자도 찾아서 번역 (그 자리를 덮고 번역을 올려요)') : '',
    trImg(T) ? h('p.panel-note', null, '그림 속 글자는 컷과 스티커만 그린 그림에서 찾아요. 앱에서 놓은 말풍선·글자는 대사 번역으로 바꿔요. 다시 하면 예전 덮개는 새것으로 바뀌어요.') : '',   // replaceChildren은 null을 'null' 글자로 넣어요
    memoFold(),
    h('p.set-note', null, `번역할 대사는 ${count(T.all)}줄이에요.`), h('p.panel-note.api-est', null, trEst(T, pg)), overBtns(pg) || '');
  drawBox();
  dialog({ title: '대사 번역', body: box, buttons: [{ label: '취소' }, { label: '번역하기', primary: true, run: () => { settings.set('tr', T); (async () => {
    const Lc = trCode(T), els = (T.all ? pages() : [pg]).flatMap(p => p.els.filter(e => trWant(T, e)));
    if (!els.length && !trImg(T)) { toast('번역할 대사가 없어요.', 'err'); return; }
    const b = busy('번역하는 중이에요.', { stop: true }), langName = (LANGS.find(l => l[0] === T.lang) || [])[1] || T.lang;
    try {
      // 쪽마다 따로 보내요: 한 쪽이 거절되거나 실패해도 멈추지 않고 오류 기록에 남긴 뒤 다음 쪽으로 가요
      let found = 0, done = 0, fails = 0; const list = T.all ? pages() : [pg], P0 = state.project, overs = () => list.reduce((n, p) => n + (Lc ? overCount(p, Lc) : p.els.filter(isOver).length), 0), ov0 = overs(), miss = (p, e, what) => { if (b.stopped) return; fails++; logErr('대사 번역', `${p.name} ${what}: ${e.message || '실패'}`, (e.code || '') + (e.detail ? ' / ' + e.detail : '')); };
      const md = settings.get('textModel'), E = trEstParts(T, pg), spent = [];   // 그림 속 글자·대사를 따로 재서 지난 기록 보정에 남겨요
      if (trImg(T)) { const cr = costRun('trImg', md, E.img, 'translate'), f0 = fails; for (let i = 0; i < list.length && !b.stopped; i++) { try { found += (await translateImage(list[i], T.lang, (a, n) => b.set(`그림 속 글자를 찾는 중이에요. ${i + 1} / ${list.length}쪽` + (n > 1 ? ` (${a} / ${n}조각)` : '')), b.ai, Lc)).length; } catch (e) { miss(list[i], e, '그림 속 글자'); } } spent.push(cr.end(fails === f0 && !b.stopped)); }   // 먼저 그림(원래 대사가 보이는 상태)을 읽어요
      const cr = costRun('tr', md, E.tx, 'translate'), f1 = fails;
      for (let i = 0; i < list.length && !b.stopped; i++) { const le = list[i].els.filter(e => els.includes(e)); if (!le.length) continue; b.set(`대사를 번역하는 중이에요. ${i + 1} / ${list.length}쪽`); try { const out = await translateTexts(le.map(e => trSrc(e, Lc)), T.lang, T.tone, b.ai), grown = []; le.forEach((e, k) => { const was = [e.x, e.y, e.w, e.h]; if (Lc) { if (putLang(e, Lc, out[k], autoFit)) grown.push([e, was]); } else { putShown(e, out[k]); autoFit(e); grown.push([e, was]); } }); settleAll(list[i], grown, fitLang); done += le.length; } catch (e) { miss(list[i], e, '대사'); } }   // 번역은 그 말 칸에 (그사이 보는 말을 바꿔도 맞는 칸에 들어가요)
      spent.push(cr.end(fails === f1 && !b.stopped)); const used = spent.some(u => u != null) ? spentText(spent.reduce((a, u) => a + (u || 0), 0)) : '';
      const gone = ov0 - overs() + found;   // 다시 찾았는데 글자가 없으면 예전 덮개만 지워져요. 그것도 기록해야 되돌릴 수 있어요
      if (state.project !== P0) { b.done('번역하는 동안 다른 작업을 열어서 결과를 넣지 않았어요.' + (used ? ` ${used}.` : ''), 'err'); return; }
      const shown = Lc && (done || found) && viewOf(pages()) !== Lc; if (Lc && (done || found)) switchAll(pages(), Lc, fitLang);   // 번역한 말로 보여 줘요. 원문은 '보는 말'에서 다시 봐요
      if (done || found || gone) commit(`${langName}로 번역`);
      if (b.stopped) { b.done(`번역을 멈췄어요. ${done || found ? `그때까지 대사 ${done}줄${found ? `과 그림 속 글자 ${found}곳` : ''}을 번역했어요. 되돌리려면 Ctrl+Z` : '바뀐 대사는 없어요'}.${used ? ` ${used}.` : ''}`); return; }
      b.done(`대사 ${done}줄을 번역했어요.` + (trImg(T) ? ` 그림 속 글자는 ${found}곳을 찾아 덮었어요.` + (gone && !found ? ` 예전 번역 덮개 ${gone}개는 지웠어요 (되돌리려면 Ctrl+Z).` : '') : '') + (shown ? ` 지금 ${langName}로 보고 있어요. 원문은 그대로 남아 있어요.` : '') + (fails ? ` ${fails}건은 하지 못해 오류 기록에 남겼어요 (도움말 > 오류 기록).` : '') + (used ? ` ${used}.` : ''), fails && !done && !found ? 'err' : '');
    } catch (e) { b.done(e.message || '번역하지 못했어요.', 'err'); }
  })(); } }] });
}

// 대사 초안: 페이지 그림과 장면 설명을 보여 주고, 지금 놓인 말풍선 수만큼 대사를 받아 채워요
export async function draftLines(pg, note, ai) {
  const bubbles = pg.els.filter(e => e.type === 'bubble'); if (!bubbles.length) throw new Error('먼저 말풍선을 놓아 주세요. 놓인 말풍선 수만큼 대사를 써 줘요.');
  const c = await pageCanvas({ ...pg, els: pg.els.filter(e => e.type === 'panel') }), k = Math.min(1, 1400 / Math.max(c.width, c.height)), t = document.createElement('canvas'); t.width = Math.round(c.width * k); t.height = Math.round(c.height * k); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  const spots = bubbles.map((b, i) => `${i + 1}: bubble at x ${Math.round((b.x + b.w / 2) / pg.w * 100)}%, y ${Math.round((b.y + b.h / 2) / pg.h * 100)}% of the page${b.shape === 'cloud' ? ' (thought)' : b.shape === 'shout' ? ' (shout)' : ''}`).join('\n');
  const r = await generate('write', settings.get('textModel'), {
    systemInstruction: { parts: [{ text: 'You write dialogue for a comic page. Look at the page image and the scene note, then write one line for each speech bubble listed, in the same language as the scene note (Korean if there is no note). Keep each line short enough to fit a speech bubble. Return ONLY a JSON array of strings, one per bubble, in the listed order.' }] },
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/jpeg', data: t.toDataURL('image/jpeg', 0.9).split(',')[1] } }, { text: `Scene note: ${note || '(none)'}\nBubbles:\n${spots}` }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.9 } }, ai);
  let out; try { out = JSON.parse(r.text.replace(/^```(?:json)?|```$/g, '').trim()); } catch (_) { throw new Error('제미나이의 답을 읽지 못했어요. 다시 해 주세요.'); }
  if (!Array.isArray(out)) throw new Error('제미나이의 답이 목록이 아니에요. 다시 해 주세요.');
  const grown = []; bubbles.forEach((b, i) => { if (typeof out[i] === 'string' && out[i].trim()) { grown.push([b, [b.x, b.y, b.w, b.h]]); putShown(b, out[i].trim()); autoFit(b); } }); settleAll(pg, grown, fitLang);   // 글자에 맞춰 크기 자동 조절이 켜진 말풍선은 새 대사에 맞춰요 (다른 언어로 보는 중이면 다 넣은 뒤 그 언어 자리만 잡아요)
  return Math.min(bubbles.length, out.length);
}
function draftDialog() {
  const pg = pageOf(), ta = h('textarea.text.area', { rows: 4, 'aria-label': '장면 설명', placeholder: '예: 오랜만에 만난 두 사람. 한 명은 반가워하고 한 명은 어색해해요. 말투는 반말.', value: settings.get('draftNote') || '' });
  const nb = pg.els.filter(e => e.type === 'bubble').length, md = settings.get('textModel'), dEst = () => estText(estDraft(md, nb, ta.value), `모델 ${modelName(md)}`, 'draft', md), est = h('p.panel-note.api-est', null, dEst()); ta.addEventListener('change', () => { est.textContent = dEst(); });
  dialog({ title: '대사 초안', body: h('div.vid-form', null, h('p.dlg-text', null, `이 페이지에 놓인 말풍선 ${nb}개에 들어갈 대사를 제미나이가 써 줘요. 지금 적힌 대사는 새 대사로 바뀌어요(되돌릴 수 있어요).`), ta, nb ? est : ''),
    buttons: [{ label: '취소' }, { label: '대사 받기', primary: true, run: () => { settings.set('draftNote', ta.value); (async () => { const b = busy('제미나이가 대사를 쓰는 중이에요.', { stop: true }), cr = costRun('draft', md, estDraft(md, nb, ta.value), 'write'); try { const n = await draftLines(pg, ta.value.trim(), b.ai), used = spentText(cr.end(true)); commit('대사 초안'); b.done(`말풍선 ${n}개에 대사를 채웠어요.` + (used ? ` ${used}.` : '')); } catch (e) { const used = spentText(cr.end(false)); b.done((e.message || '대사를 받지 못했어요.') + (used ? ` ${used}.` : ''), e.code === 'stop' ? '' : 'err'); } })(); } }] });
}
// 그림 속 글자 번역: 컷·스티커·가리기만 그린 페이지 그림을 제미나이에 보여 주고(앱에서 놓은 말풍선·글자는 빼요), 글자가 있는 자리와 번역을 받아 그 위에 덮어요
// 긴 웹툰 페이지는 폭의 1.4배 높이씩 (위아래를 조금 겹쳐) 나눠 보내요: 한 장으로 줄이면 글자가 너무 작아져서요. 다시 하면 예전 덮개는 새것으로 바뀌어요
export async function translateImage(pg, lang, say, ai, ln) {   // ln: 덮개를 넣을 말 칸 (말마다 대사 보관). 없으면 예전처럼 말을 정하지 않은 덮개
  const src = { ...pg, els: pg.els.filter(e => !e.hide && (e.type === 'panel' || e.type === 'pic' || e.type === 'cover')) };
  await Promise.all(src.els.flatMap(e => [e.mediaId, ...(e.layers || []).map(L => L.mediaId)]).filter(Boolean).map(ensureBitmap));
  const tall = isLong(pg), ch = tall ? Math.round(pg.w * 1.4) : pg.h, ov = tall ? Math.round(pg.w * 0.2) : 0, parts = [], made = [], hex = v => v.toString(16).padStart(2, '0');
  for (let y = 0; y < pg.h; y += ch) parts.push([y, Math.min(pg.h, y + ch)]);
  for (const [pi, [c0, c1]] of parts.entries()) {
    if (say) say(pi + 1, parts.length);
    const y0 = Math.max(0, c0 - ov), y1 = Math.min(pg.h, c1 + ov), k = Math.min(1, 1600 / Math.max(pg.w, y1 - y0)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(pg.w * k)); c.height = Math.max(1, Math.round((y1 - y0) * k));
    const g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(k, 0, 0, k, 0, -y0 * k); renderPage(g, src, { view: [-1e9, y0, 1e9, y1] }); g.setTransform(1, 0, 0, 1, 0, 0);
    const r = await generate('translate', settings.get('textModel'), {
      systemInstruction: { parts: [{ text: `Find every piece of text drawn inside this comic page image (speech bubbles, captions, sound effects, signs) and translate it into ${lang}. Return ONLY a JSON array. Each item: {"box":[ymin,xmin,ymax,xmax] with values 0-1000 relative to the image, "text": original text, "translation": the ${lang} translation, "vertical": true if the original is written vertically}. Group one bubble or caption as one item. Skip text that is already in ${lang}. If there is no text, return [].` + trRules() }] },
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.9).split(',')[1] } }, { text: 'Translate the text in this page.' }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }, ai);
    let out; try { out = JSON.parse(r.text.replace(/^```(?:json)?|```$/g, '').trim()); } catch (_) { throw new Error('제미나이의 답을 읽지 못했어요. 다시 해 주세요.'); }
    if (!Array.isArray(out)) throw new Error('제미나이의 답이 목록이 아니에요. 다시 해 주세요.');
    for (const it of out) {
      const b = it && it.box; if (!Array.isArray(b) || b.length !== 4 || !String(it.translation || '').trim()) continue;
      const x = Math.round(b[1] / 1000 * pg.w), y = Math.round(y0 + b[0] / 1000 * (y1 - y0)), w = Math.max(24, Math.round((b[3] - b[1]) / 1000 * pg.w)), hh = Math.max(24, Math.round((b[2] - b[0]) / 1000 * (y1 - y0)));
      if (tall && (y + hh / 2 < c0 || y + hh / 2 >= c1)) continue;   // 겹쳐 보낸 곳은 가운데가 들어 있는 조각에서만
      // 덮을 색: 상자 테두리 바로 안쪽의 가운데 색 (말풍선 안이면 흰색, 색 있는 칸이면 그 색)
      const px = [], at = (ax, ay) => { const d = g.getImageData(clamp(Math.round(ax * k), 0, c.width - 1), clamp(Math.round((ay - y0) * k), 0, c.height - 1), 1, 1).data; px.push([d[0], d[1], d[2]]); };
      for (let i = 0; i <= 8; i++) { at(x + w * i / 8, y + 2); at(x + w * i / 8, y + hh - 2); at(x + 2, y + hh * i / 8); at(x + w - 2, y + hh * i / 8); }
      const med = [0, 1, 2].map(chn => px.map(q => q[chn]).sort((a, b2) => a - b2)[px.length >> 1]), lum = med[0] * 0.3 + med[1] * 0.59 + med[2] * 0.11;
      const text = String(it.translation).trim(), lines = text.split('\n'), longest = Math.max(1, ...lines.map(l => [...l].length));
      const size = Math.max(10, Math.round(Math.min(hh / (lines.length * 1.35), w * 0.86 / (longest * 0.95), pg.w / 14)));
      made.push({ id: uid('e'), type: 'bubble', x, y, w, h: hh, shape: 'box', wob: 0, line: 'clean', text, size, color: lum > 140 ? '#111111' : '#ffffff', fill: '#' + med.map(hex).join(''), bc: '#111111', bw: 0, tail: false, tx: x, ty: y + hh, bold: false, from: String(it.text || ''), ...(ln ? { ln } : {}) });
    }
    c.width = c.height = 0;
  }
  pg.els = pg.els.filter(e => !(isOver(e) && (!ln || !e.ln || e.ln === ln)));   // 예전 덮개는 새것으로 (겹겹이 쌓이지 않게). 다른 말의 덮개는 그대로
  if (!ln || (pg.lv || SRC) === ln) pg.els.push(...made); else stashOver(pg, ln, made);   // 이 페이지를 다른 말로 보고 있으면 그 말 칸에 넣어 둬요
  return made;
}

// ---- 놓기·고르기·정렬 (8.x에서 한 번에 되던 것들) ----
const viewCenter = () => (wrap ? toPage(wrap.clientWidth / 2, wrap.clientHeight / 2) : { x: 0, y: 0 });
const contentBottom = pg => Math.max(0, ...pg.els.map(e => e.y + e.h));
const setSel = ids => { V.sel = ids.length ? ids.at(-1) : null; V.more = ids.length > 1 ? { anchor: V.sel, ids: new Set(ids.slice(0, -1)) } : null; };
const mediaOf = id => state.project.media.find(m => m.id === id);
// 배경이 투명한 그림(누끼)인지: 보관함에 넣을 때 알아 둔 것을 쓰고, 예전에 넣은 그림은 한 번 살펴보고 기억해요 (투명한 곳이 0.5% 넘게 있으면)
async function alphaOf(id) {
  const m = mediaOf(id); if (!m) return false; if (typeof m.alpha === 'boolean') return m.alpha;
  try { const b = await ensureBitmap(id) || state.bitmaps.get(id), c = document.createElement('canvas'); c.width = Math.max(1, Math.min(96, b.width)); c.height = Math.max(1, Math.min(96, b.height)); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 128) n++; m.alpha = n * 200 > d.length / 4; }
  catch (_) { return false; }
  return m.alpha;
}
// 그림으로 새 컷: 그림 비율 그대로, 페이지 폭에 넉넉히 들어가게. 배경이 투명한 그림은 테두리·바탕 없는 컷이 돼요 (캐릭터 누끼가 네모 상자가 되지 않게)
function newImagePanel(pg, id, at) {
  const m = mediaOf(id); if (!m) return null; const mg = Math.round(pg.w * 0.04), w = Math.min(pg.w - 2 * mg, Math.max(160, Math.round(pg.w * 0.7))), hh = Math.round(w * m.h / m.w), c = at || viewCenter();
  const n = { id: uid('e'), type: 'panel', x: Math.round(clamp(c.x - w / 2, 0, Math.max(0, pg.w - w))), y: Math.round(Math.max(0, c.y - hh / 2)), w, h: hh, mediaId: id, ix: 0, iy: 0, is: 1, ...panelLook(pg), ...(m.alpha ? { bw: 0, bgc: 'none' } : {}) };
  pg.els.push(n); ensureBitmap(id); return n;
}
// 컷의 바탕 그림을 바꾸면 그 컷의 자동 흰칠은 맞지 않으니 지워요 (새 그림에 다시 하라고 알려요)
function dropCz(pg, e) { const n = pg.els.filter(o => o.cz === e.id).length; if (!n) return; pg.els = pg.els.filter(o => o.cz !== e.id); toast('그림을 바꿔서 이 컷의 자동 흰칠을 지웠어요. 새 그림에 자동 흰칠을 다시 해 주세요.'); }
function setBase(pg, e, id) { if (e.mediaId !== id) dropCz(pg, e); Object.assign(e, { mediaId: id, ix: 0, iy: 0, is: 1 }); delete e.ir; delete e.ifx; ensureBitmap(id); }
// 그림을 컷에 담기: 투명한 그림은 바탕 그림을 바꾸지 않고 그 위에 겹쳐요(8.x처럼). force = 'layer'면 늘 겹치고, 'base'면 늘 바탕을 바꿔요
async function putInPanel(pg, e, id, at, force) {
  if (force !== 'base' && e.mediaId && (force === 'layer' || await alphaOf(id))) { const L = addLayer(e, id, at); if (L && force !== 'layer') toast('배경이 투명한 그림이라 바탕 그림은 두고 그 위에 겹쳤어요. 바탕을 바꾸려면 Alt를 누른 채 놓아요.'); return L ? 'layer' : null; }
  setBase(pg, e, id); return 'base';
}
// 빈 컷(그림 없는 컷)을 읽는 차례로: 위에서 아래로, 같은 줄이면 왼쪽부터. 숨긴 것·잠근 것은 빼요
const blankPanels = pg => pg.els.filter(e => e.type === 'panel' && !e.mediaId && !e.hide && !e.lock).sort((a, b) => (a.y < b.y + b.h / 2 && b.y < a.y + a.h / 2 ? a.x - b.x : a.y - b.y));
// 그림 여러 장 놓기: 빈 컷부터 번호 차례대로 채우고(from = 이 빈 컷부터, fill = false면 채우지 않아요), 남는 그림은 아래로 차례로 새 컷 (겹치지 않게).
// 놓은 자리(at)가 있으면 거기서부터, 없으면(Ctrl+O·Enter·빈 컷에 놓기) 지금 페이지에 보이는 것 맨 아래에서부터 놓고 페이지를 늘려요 (방금 채운 컷 위에 겹치거나 페이지 밖으로 나가 내보내기에서 빠지지 않게).
// 놓은 자리에서 시작한 새 컷이 페이지 아래로 넘치면 grow면 페이지를 늘리고, 아니면 알려요. 돌려주는 것: { filled: 채운 빈 컷, made: 새 컷, grew: 늘린 페이지 높이 }
function placeMany(pg, ids, at, { from = null, fill = true, grow = false } = {}) {
  const bl = fill ? blankPanels(pg) : [], slots = from ? bl.slice(Math.max(0, bl.indexOf(from))) : bl, filled = [], made = [], gap = Math.round(pg.w * 0.04), h0 = pg.h;
  ids.forEach((id, i) => { if (i < slots.length) { setBase(pg, slots[i], id); filled.push(slots[i]); } });
  const rest = ids.slice(filled.length), low = !at && fill, vis = pg.els.filter(e => !e.hide), c = at || viewCenter();
  let y = low ? (vis.length ? Math.max(...vis.flatMap(e => cornersOf(e).map(q => q[1]))) + gap : gap) : c.y;   // 맨 아래 것(돌린 모양 그대로) 밑에서부터
  for (const id of rest) { const n = newImagePanel(pg, id, { x: low ? pg.w / 2 : c.x, y }); if (!n) continue; if (made.length || low) n.y = Math.round(y); y = n.y + n.h + gap; made.push(n); }
  const end = made.length ? Math.max(...made.map(n => n.y + n.h)) : 0;
  if (end > pg.h) { if (grow || low) { pg.h = Math.ceil(end + gap); V.fitted = null; } else toast('새 컷이 페이지 아래로 넘쳤어요. 페이지 속성의 \'아래로 1000px 늘리기\'나 \'세로로 자동 배치\'로 맞춰요.'); }
  return { filled, made, grew: pg.h > h0 && !grow ? pg.h - h0 : 0 };
}
// 남는 그림을 아래에 붙이며 페이지를 늘렸으면 알려요 (Ctrl+O로 방금 만든 페이지는 빼요)
const grewSay = r => { if (r.grew) toast(`${r.filled.length ? `빈 컷 ${r.filled.length}개를 채우고 ` : ''}남는 그림 ${r.made.length}장은 맨 아래에 새 컷으로 붙이며 페이지를 ${r.grew}px 늘렸어요. 페이지 속성의 '세로로 자동 배치'로 다시 맞추거나 Ctrl+Z로 되돌려요.`); };
const manyLabel = r => (r.filled.length && r.made.length ? '빈 컷 채우기 · 그림으로 컷 만들기' : r.filled.length ? '빈 컷 채우기' : '그림으로 컷 만들기');
// 보관함 그림 놓기: 컷을 골라 뒀으면 그 컷에 담고(투명한 그림은 겹쳐요), 여러 장이면 빈 컷부터 채우고 남는 것은 화면 가운데에서 아래로 새 컷으로
export async function placeInCut(ids) {
  const pg = pageOf(); if (!pg) { toast('먼저 페이지를 만들어 주세요.'); return false; } const e = elOf(), list = await swapEdited(picOnly(ids)); if (!list || !list.length) return false;
  for (const id of list) await alphaOf(id);
  if (list.length === 1 && e && e.type === 'panel') { const r = await putInPanel(pg, e, list[0]); if (r) commit(r === 'layer' ? '그림 겹치기' : '컷에 그림 담기'); return !!r; }
  const r = placeMany(pg, list, null, { from: e && e.type === 'panel' && !e.mediaId ? e : null, fill: list.length > 1 }); setSel([...r.filled, ...r.made].map(n => n.id)); commit(manyLabel(r)); grewSay(r); return true;   // 한 장은 예전처럼 새 컷으로
}
// 스티커 놓기(효과음 등): 페이지 폭의 3분의 1쯤 되는 넓이로
export function placeSticker(id, at, look = {}) {
  const pg = pageOf(), m = mediaOf(id); if (!pg || !m) return false; const k = Math.sqrt(Math.pow(pg.w * 0.32, 2) / (m.w * m.h)), w = Math.round(m.w * k), hh = Math.round(m.h * k), c = at || viewCenter();
  const n = { id: uid('e'), type: 'pic', mediaId: id, x: Math.round(c.x - w / 2), y: Math.round(c.y - hh / 2), w, h: hh, ...look }; pg.els.push(n); ensureBitmap(id); V.sel = n.id; V.more = null; V.tool = 'pick'; commit('효과음 넣기'); return true;
}
// 컴퓨터의 그림 파일을 보관함에 넣고 곧바로 페이지에 놓아요 (끌어다 놓기·붙여넣기)
// 그림이 든 컷 위에 놓은 투명한 그림(누끼)은 그 컷에 겹쳐요. 그 밖에는 새 컷으로
// 여러 장이면 빈 컷부터 번호 차례대로 채우고(빈 컷 위에 놓았으면 그 컷부터), 남는 것은 놓은 자리에서 아래로 차례로 새 컷이 돼요 (겹쳐 쌓이지 않게)
// o.grow = 새 컷이 넘치면 페이지를 늘려요 (Ctrl+O가 방금 만든 페이지)
export async function placeFiles(files, at, o = {}) {
  const pg = pageOf(), fs = [...files].filter(f => /^image\//.test(f.type)); if (!pg || !fs.length) return 0; const { hasMeta, byName } = await import('../core/files.js'), ids = [], over = at && panelAt(pg, at); let lay = 0; fs.sort((a, b) => byName(a.name, b.name));   // 끌어 놓은 차례가 아니라 이름의 숫자 차례로 (1, 2, 10)
  const dup = await import('../ui/dupes.js').then(d => d.askDupes(fs.slice(0, 20).map(file => ({ file, dir: '' })), 'reuse')).catch(() => null);   // 보관함에 이미 있는 그림은 그것을 그대로 놓아요
  for (const f of fs.slice(0, 20)) { try { const m = (dup && dup.have.get(f)) || await addMedia(f, null, { meta: await hasMeta(f) }); if (over && over.mediaId && await alphaOf(m.id) && addLayer(over, m.id, at)) { lay++; continue; } await alphaOf(m.id); ids.push(m.id); } catch (_) { /* 그림이 아니면 건너뜀 */ } }
  // 빈 컷은 여러 장을 그 위에 놓았거나 Ctrl+O로 여러 장을 열었을 때 채워요 (빈 곳에 놓으면 그 자리에, 한 장은 예전처럼 새 컷으로)
  if (dup) dup.after();
  const blank = !!(over && !over.mediaId), fill = ids.length > 1 && (!at || blank), r = placeMany(pg, ids, fill ? null : at, { from: blank ? over : null, fill, grow: !!o.grow }), made = r.made.map(n => n.id), got = [...r.filled.map(n => n.id), ...made];
  if (lay) { setSel([...got, over.id]); commit(got.length ? '그림 넣기' : '그림 겹치기'); toast(`배경이 투명한 그림 ${lay}장을 그 컷 위에 겹쳤어요. 오른쪽 겹친 그림에서 골라 옮기고 키워요.`); }
  else if (got.length) { setSel(got); commit(manyLabel(r)); grewSay(r); if (made.some(id => (mediaOf((pg.els.find(e => e.id === id) || {}).mediaId) || {}).alpha)) toast('배경이 투명한 그림은 테두리·바탕 없는 컷으로 놓았어요. 그림이 든 컷 위에 놓으면 그 컷에 겹쳐져요.'); }
  else toast('그림 파일(PNG, JPG, WebP 등)만 넣을 수 있어요.', 'err');
  return got.length + lay;
}
// 고른 것을 저마다 옮기는 일(정렬·간격): 잠근 것은 그대로 두고, 자동 흰칠은 제 컷이 옮겨진 만큼 따라가요
function arrange(fn, label) {
  const pg = pageOf(), g = group().filter(e => !e.lock); if (!pg || !g.length) return; const was = new Map(g.map(e => [e.id, [e.x, e.y]])); if (fn(g) === false) return;
  for (const o of pg.els) { const w = o.cz && !was.has(o.id) && was.get(o.cz), P = w && g.find(e => e.id === o.cz); if (P) shift(o, P.x - w[0], P.y - w[1]); }
  commit(label);
}
// 정렬: 여럿이면 서로에게, 하나면 페이지에 맞춰요
const alignSel = how => arrange(g => { const pg = pageOf(), one = g.length === 1, x0 = one ? 0 : Math.min(...g.map(e => e.x)), x1 = one ? pg.w : Math.max(...g.map(e => e.x + e.w)), y0 = one ? 0 : Math.min(...g.map(e => e.y)), y1 = one ? pg.h : Math.max(...g.map(e => e.y + e.h));
  for (const e of g) { const ox = e.x, oy = e.y; if (how === 'l') e.x = x0; else if (how === 'r') e.x = x1 - e.w; else if (how === 'cx') e.x = Math.round((x0 + x1 - e.w) / 2); else if (how === 't') e.y = y0; else if (how === 'b') e.y = y1 - e.h; else if (how === 'cy') e.y = Math.round((y0 + y1 - e.h) / 2); if (isB(e)) { e.tx += e.x - ox; e.ty += e.y - oy; } } }, '정렬');
const distributeSel = ax => arrange(g0 => {
  const g = [...g0]; if (g.length < 3) return false; const k = ax === 'x' ? 'x' : 'y', s = ax === 'x' ? 'w' : 'h'; g.sort((a, b) => a[k] - b[k]);
  const total = g.reduce((v, e) => v + e[s], 0), gap = (g.at(-1)[k] + g.at(-1)[s] - g[0][k] - total) / (g.length - 1); let at = g[0][k];
  for (const e of g) { const o = e[k]; e[k] = Math.round(at); at += e[s] + gap; if (isB(e)) { if (ax === 'x') e.tx += e[k] - o; else e.ty += e[k] - o; } } }, '간격 똑같이');
// 세로로 자동 배치(웹툰): 그림들을 페이지 폭에 맞춰 위에서 아래로 쌓아요. 기본은 8.x처럼 여백·테두리 없이 이어지는 웹툰이에요
function stackDialog() {
  const pg0 = pageOf(), ms = [], src = sourcePick(ms); if (!pg0) return; if (!ms.length) { toast('보관함에 그림이 없어요.'); return; }
  const sv = settings.get('cutStack') || {}, O = { m: 0, gap: Math.round(pg0.w * 0.1), bw: 0, ...(sv.v === 2 ? sv : {}), where: 'end', clear: true }, blank = e => e.type === 'panel' && !e.mediaId, blanks = pg0.els.filter(blank).length, rest = pg0.els.length - blanks;   // 예전 기본값(여백·테두리 4)은 따르지 않아요
  const numF = (label, k, max) => h('label.field', null, h('span.field-name.w', null, label), h('input.num', { type: 'number', min: 0, max, value: O[k], 'aria-label': label, onchange: ev => { O[k] = clamp(parseFloat(ev.target.value) || 0, 0, max); } }));
  const radio = (v, t) => h('label.check', null, h('input', { type: 'radio', name: 'cutStackWhere', checked: O.where === v, onchange: () => { O.where = v; } }), t);
  dialog({ title: '세로로 자동 배치', body: h('div.vid-form', null, src, h('p.dlg-text', null, '고른 그림들을 페이지 폭에 맞춰 위에서 아래로 쌓아요. 페이지 높이는 알아서 맞춰져요.'),   // 어떤 그림을: 고른 N장 / 폴더 / 보관함 전체 (ms가 그 자리에서 바뀌어요)
    h('div.field-row', null, numF('옆 여백', 'm', 400), numF('컷 사이 간격', 'gap', 2000)), h('div.field-row', null, numF('테두리', 'bw', 40), h('span')),
    h('div.btn-row', { role: 'radiogroup', 'aria-label': '놓을 곳' }, radio('end', rest ? '지금 내용 아래에 이어서' : blanks ? '이 페이지에' : '이 페이지 맨 위부터'), radio('new', '새 페이지에')),
    blanks ? h('label.check', null, h('input', { type: 'checkbox', checked: O.clear, onchange: ev => { O.clear = ev.target.checked; } }), `그림 없는 빈 컷 ${blanks}개는 지우고 쌓기`) : null,
    h('p.set-note', null, '여백 0, 테두리 0이면 요즘 웹툰처럼 칸 없이 이어져요. 그림 비율은 그대로예요.')),
    buttons: [{ label: '취소' }, { label: '배치하기', primary: true, run: () => { const ms0 = ms.slice(); swapEdited(ms0.map(m => m.id)).then(sw => { if (!sw) return; const ms = sw.map(mediaOf).filter(Boolean);   // 그림판에서 고친 그림은 물어요
      settings.set('cutStack', { v: 2, m: O.m, gap: O.gap, bw: O.bw }); let pg = pg0;
      if (O.where === 'new') { pg = { id: uid('g'), name: `${pages().length + 1}쪽`, w: pg0.w, h: 1000, bg: pg0.bg || '#ffffff', els: [] }; pages().splice(pages().indexOf(pg0) + 1, 0, pg); state.project.activePage = pg.id; }
      else if (O.clear) pg.els = pg.els.filter(e => !blank(e));
      const start = pg.els.length ? contentBottom(pg) : 0, w = pg.w - 2 * O.m, made = []; let y = start > 0 ? start + O.gap : O.m;
      for (const m of ms) { const hh = Math.round(w * m.h / m.w), n = { id: uid('e'), type: 'panel', x: O.m, y, w, h: hh, mediaId: m.id, ix: 0, iy: 0, is: 1, ...panelLook(pg), bw: O.bw }; pg.els.push(n); made.push(n); ensureBitmap(m.id); y += hh + O.gap; }
      const end = Math.ceil(y - O.gap + O.m); pg.h = start > 0 ? Math.max(pg.h, end) : end;   // 맨 위부터 쌓으면 페이지 높이를 내용에 꼭 맞춰요
      setSel([]); if (start > 0) reveal([made[0]]); else V.fitted = null; commit('세로로 자동 배치'); toast(`그림 ${ms.length}장을 쌓았어요. ${O.where === 'new' ? '새 페이지' : '페이지'}는 ${pg.w} × ${pg.h}${jo(pg.h, '이/가')} 됐어요.`);
    }); } }] });
}
// ---- 내보내기: 조각마다 따로 그려요 (8.x처럼). 아주 긴 웹툰도, 2배로도 페이지 전체를 한 장에 그리지 않아요 ----
// 이 크롬이 한 장으로 만들 수 있는 크기: 한 변 65535, 넓이 약 2억 6천만 화소. WebP는 16383보다 길면 몰래 줄여 버려서 그보다 짧게 나눠요
const MAX_SIDE = fmt => (fmt === 'webp' ? 16383 : 65535), MAX_AREA = 2.6e8, BAND = 16000;
const reads = o => !o.hide && (o.type === 'cover' || o.cz) && (o.kind === 'mosaic' || o.kind === 'blur');   // 밑의 그림을 읽어서 가리는 것
const readSpan = (pg, o) => { const P = o.cz && pg.els.find(x => x.id === o.cz), ys = cornersOf(P || o).map(q => q[1]), pad = (o.soft || 0) * 2 + (o.str ?? 18) * 2 + 4; return [Math.min(...ys) - pad, Math.max(...ys) + pad]; };
// 페이지 한 조각(k배 화소로 Y0 ~ Y1 줄). 모자이크·흐리게가 조각 경계에 걸치면 그것이 통째로 들어가게 위아래를 넉넉히 그린 뒤 잘라 내요 (한 장으로 그린 것과 똑같이)
function renderBand(pg, k, Y0, Y1, raw) {
  let a = Y0 / k, b = Y1 / k;
  if (!raw) for (let n = 0, more = true; more && n < 6; n++) { more = false; for (const o of pg.els) { if (!reads(o)) continue; const [r0, r1] = readSpan(pg, o); if (r1 <= a || r0 >= b || (r1 - r0) * k > BAND) continue; if (r0 < a || r1 > b) { a = Math.min(a, r0); b = Math.max(b, r1); more = true; } } }
  const H = Math.round(pg.h * k), W = Math.round(pg.w * k), E0 = clamp(Math.floor(a * k), 0, Y0), E1 = clamp(Math.ceil(b * k), Y1, H);
  const c = document.createElement('canvas'); c.width = W; c.height = E1 - E0; const g = c.getContext('2d'); g.setTransform(k, 0, 0, k, 0, -E0); renderPage(g, pg, { view: [-1e9, E0 / k, 1e9, E1 / k], raw });
  if (E0 === Y0 && E1 === Y1) return c;
  const t = document.createElement('canvas'); t.width = W; t.height = Y1 - Y0; t.getContext('2d').drawImage(c, 0, Y0 - E0, W, Y1 - Y0, 0, 0, W, Y1 - Y0); c.width = c.height = 0; return t;
}
// 그리기 전에: 작업에 넣은 글꼴과 대사에 쓴 글꼴이 다 올라올 때까지 기다려요 (기본 글꼴로 찍히지 않게)
async function fontsReady(list) {
  await loadProjectFonts(); const fs = new Set(); for (const p of list) for (const e of p.els) if (!e.hide && (e.type === 'bubble' || e.type === 'text') && e.font) fs.add(fontOf(e));
  await Promise.all([...fs].map(f => document.fonts.load(f, '가A').catch(() => null))); await document.fonts.ready;
}
const isLong = p => p.h > p.w * 1.8;
// 가린 판·원본 판: 가리기·자동 흰칠이 하나라도 있는 작업이면 내보내기 창에서 골라요
const hasCover = list => list.some(p => p.els.some(o => o.type === 'cover' || o.cz));
// 그림이 든 컷 중 자동 흰칠도 가리기도 하나 없는 컷 (가린 판을 올리기 전에 빠뜨린 곳이 없는지 보라고)
const bare = list => list.flatMap(p => p.els.filter(P => P.type === 'panel' && P.mediaId && !P.hide && !p.els.some(o => !o.hide && ((o.cz && o.cz === P.id) || (o.type === 'cover' && overlaps(cornersOf(o), cornersOf(P)))))).map(P => [p, P]));
// 내보낼 파일들. O = { fmt, k, cut, cover: 'cover' | 'raw' | 'both' }. 자르기 높이마다 조각을 따로 그리고, 한 장으로 못 만드는 크기면 알아서 나눠요
async function pageFiles(list, O, say) {
  await fontsReady(list);
  const ext = O.fmt === 'jpeg' ? 'jpg' : O.fmt, kinds = O.cover === 'both' ? [['가림', false], ['원본', true]] : O.cover === 'raw' ? [['원본', true]] : [['', false]], plan = [], files = []; let split = 0;
  for (const [i, p] of list.entries()) {
    const W = Math.round(p.w * O.k), H = Math.round(p.h * O.k), lim = Math.max(64, Math.min(MAX_SIDE(O.fmt), Math.floor(MAX_AREA / Math.max(1, W)))); let step = O.cut ? Math.max(16, Math.round(O.cut * O.k)) : H;
    if (step > lim) { step = O.cut ? lim : Math.ceil(H / Math.ceil(H / lim)); split++; }   // 자르지 않기로 했어도 한 장으로는 못 만들면 똑같은 길이로 나눠요
    plan.push({ p, i, H, step });
  }
  const total = plan.reduce((n, q) => n + Math.ceil(q.H / q.step), 0) * kinds.length; let done = 0;
  for (const { p, i, H, step } of plan) {
    await Promise.all(p.els.flatMap(e => [e.mediaId, ...(e.layers || []).map(L => L.mediaId)]).filter(Boolean).map(ensureBitmap));
    const base = (list.length > 1 ? String(i + 1).padStart(3, '0') + ' ' : '') + p.name, many = H > step, opaque = !p.bg || /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(p.bg);
    for (const [tag, raw] of kinds) for (let y = 0, n = 1; y < H; y += step, n++) {
      const c = renderBand(p, O.k, y, Math.min(H, y + step), raw), blob = await canvasBlob(c, 'image/' + O.fmt, 0.92, opaque && 'opaque'); c.width = c.height = 0;   // 불투명한 바탕 위에 그려서 투명도 끝 비트에 숨은 NAI 정보가 남을 수 없어요 (사본 없이 바로. 빨강·초록·파랑 끝 비트는 왼쪽 몇 줄만 살펴요)
      if (!blob) throw new Error(`'${p.name}'에서 그림을 만들지 못했어요. 컴퓨터 메모리가 모자랄 수 있어요. 크기를 줄이거나 세로로 자르기를 더 짧게 해 주세요.`);
      files.push({ name: (O.cover === 'both' ? tag + '/' : '') + base + (many ? '-' + String(n).padStart(2, '0') : '') + (tag ? '_' + tag : '') + '.' + ext, blob }); done++; if (say) say(done, total);
    }
  }
  return { files, split };
}
// 파일로 저장: 한 장이면 그 파일, 여러 장이면 폴더나 ZIP으로
async function exportPages(list, O) {
  const b = busy('페이지를 그리는 중이에요.');
  try {
    const { files, split } = await pageFiles(list, O, (n, t) => b.set(`페이지를 그리는 중이에요. ${n} / ${t}장`)); b.done('');
    const why = split ? ` 한 장으로 만들기엔 너무 길어서 ${O.fmt === 'webp' ? 'WebP 한계(16383px)에 맞춰 ' : ''}나눠 저장했어요.` : '';
    if (files.length === 1) { if (await download(files[0].blob, files[0].name)) toast(`'${files[0].name}'로 저장했어요.`); }
    else if (await saveFiles(files, state.project.name + ' 페이지.zip')) toast(`그림 ${files.length}장을 저장했어요.${why}`);
  } catch (e) { b.done(e.message || '내보내지 못했어요.', 'err'); }
}
// 내보내기 창: 어느 페이지를, 어떤 파일로, 몇 배로, 얼마마다 잘라서, 가린 판·원본 판. 긴 웹툰 페이지는 1280마다 자르기가 기본이에요 (8.x처럼)
function exportDialog() {
  const pg = pageOf(); if (!pg) return; const sv = settings.get('cutExport') || {}, O = { scope: 'page', fmt: 'png', k: 1, ...sv, cover: 'cover' }, box = h('div.vid-form'), list = () => (O.scope === 'all' ? pages() : [pg]);   // 원본 판은 기억하지 않아요: 늘 가린 판에서 시작
  const cutOf = () => (list().some(isLong) ? (sv.cutLong ?? 1280) : (sv.cut ?? 0)); let touched = false; O.cut = cutOf(); let dlg = null;
  const sel = (label, k, opts, num, then) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: ev => { O[k] = num ? +ev.target.value : ev.target.value; if (then) then(); } }, opts.map(([v, t]) => h('option', { value: v, selected: String(O[k]) === String(v) }, t))));
  const paint = () => { const L = list(), cov = hasCover(pages()), nb = O.cover === 'raw' ? [] : bare(L), here = nb.filter(([p]) => p === pg).length, czHere = czBad(pg).length, bad = pages().reduce((n, p) => n + czBad(p).length, 0), longNoCut = !O.cut && L.some(p => Math.round(p.h * O.k) > MAX_SIDE(O.fmt));
    box.replaceChildren(...[viewOf(pages()) !== SRC ? h('p.dlg-text', null, `지금 보는 언어(${nameKo(viewOf(pages()))})로 내보내요. 여러 언어를 한 번에 저장하려면 '언어별로 한꺼번에 내보내기'를 써요.`) : null, h('div.field-row', null, sel('내보낼 것', 'scope', [['page', '이 페이지'], ['all', `모든 페이지 (${pages().length}쪽)`]], false, () => { if (!touched) O.cut = cutOf(); paint(); }), sel('파일', 'fmt', [['png', 'PNG (가장 깨끗함)'], ['jpeg', 'JPG (작은 용량)'], ['webp', 'WebP']], false, paint)),
      h('div.field-row', null, sel('크기', 'k', [[1, '그대로'], [2, '2배'], [0.5, '절반']], true, paint), h('label.field', { title: '웹툰처럼 긴 페이지를 올리기 좋게 세로로 잘라 여러 장으로 저장해요. 0이면 자르지 않아요.' }, h('span.field-name.w', null, '세로로 자르기'), h('input.num', { type: 'number', min: 0, step: 100, value: O.cut, 'aria-label': '세로로 자르기', oninput: ev => { O.cut = Math.max(0, Math.round(parseFloat(ev.target.value) || 0)); touched = true; } }))),
      h('p.dlg-text', null, '세로로 자르기에 1280처럼 적으면 그 높이마다 잘라 차례로 번호를 붙여요. 긴 웹툰 페이지는 1280이 기본이에요. 여러 장이면 폴더나 ZIP으로 저장돼요.' + (longNoCut ? ` 자르지 않으면 한 장으로 만들 수 없는 길이라 ${O.fmt === 'webp' ? '16383px' : '65535px'}보다 짧게 똑같이 나눠요.` : '')),
      cov ? sel('가리기', 'cover', [['cover', '가린 판 (공개용)'], ['raw', '원본 판 (가리기·자동 흰칠을 빼고)'], ['both', '둘 다 (가림·원본 폴더로 나눠서)']], false, paint) : null,
      cov && O.cover !== 'cover' ? h('p.dlg-text', { style: 'color:#e8862a' }, '원본 판은 가리기와 자동 흰칠을 빼고 그려요. 파일 이름 끝에 _원본이 붙어요. 공개하는 곳에 올리지 않게 조심해요.') : null,
      cov && nb.length ? h('p.dlg-text', { style: 'color:#e8862a' }, `가린 곳이 하나도 없는 그림 컷이 ${here ? `이 페이지에 ${here}개` : ''}${here && nb.length > here ? ', ' : ''}${nb.length > here ? `다른 페이지에 ${nb.length - here}개` : ''} 있어요. 가려야 할 곳이 없는지 확인해 보세요.`) : null,
      cov && nb.length ? h('div.btn-row', null, h('button.btn.small', { title: '그 컷들을 골라 보여 줘요', onclick: () => { const p0 = (nb.find(([p]) => p === pg) || nb[0])[0]; state.project.activePage = p0.id; setSel(nb.filter(([p]) => p === p0).map(([, P]) => P.id)); V.pan = null; if (dlg) dlg.close(); emit(); setTimeout(() => reveal(nb.filter(([p]) => p === p0).map(([, P]) => P)), 30); } }, '그 컷 보기')) : null,
      bad ? h('p.dlg-text', { style: 'color:#e8862a' }, `자동 흰칠 뒤에 새로 보이게 된 곳이 있는 컷이 ${czHere ? `이 페이지에 ${czHere}개` : ''}${czHere && bad > czHere ? ', ' : ''}${bad > czHere ? `다른 페이지에 ${bad - czHere}개` : ''} 있어요. 내보내기 전에 자동 흰칠을 다시 해 주세요.`) : null].filter(Boolean)); };
  paint();
  dlg = dialog({ title: '내보내기', body: box, buttons: [{ label: '취소' }, { label: '내보내기', primary: true, run: () => { const long = list().some(isLong); settings.set('cutExport', { ...sv, scope: O.scope, fmt: O.fmt, k: O.k, [long ? 'cutLong' : 'cut']: O.cut }); exportPages(list(), O); } }] });
}
// 컷 모양 견본 (8.x의 12가지). rows: 줄마다 칸의 비율, cols: 기둥마다 칸의 비율
const TEMPLATES = [
  { n: '1컷', rows: [[1]] }, { n: '2단', rows: [[1], [1]] }, { n: '좌우 2컷', rows: [[1, 1]] }, { n: '3단', rows: [[1], [1], [1]] },
  { n: '위1 아래2', rows: [[1], [1, 1]] }, { n: '위2 아래1', rows: [[1, 1], [1]] }, { n: '4컷', rows: [[1, 1], [1, 1]] }, { n: '세로 4컷', rows: [[1], [1], [1], [1]] },
  { n: '큰 컷 + 2', rows: [{ h: 2, c: [1] }, { h: 1, c: [1, 1] }] }, { n: '6컷', rows: [[1, 1], [1, 1], [1, 1]] },
  { n: '왼쪽 큰 컷', cols: [{ w: 1.3, r: [1] }, { w: 1, r: [1, 1] }] }, { n: '엇갈림', rows: [{ h: 1, c: [2, 1] }, { h: 1, c: [1, 2] }, { h: 1, c: [2, 1] }] },
];
function tplRects(t, ax, ay, aw, ah, g) {
  const out = [];
  if (t.rows) { const rows = t.rows.map(r => (Array.isArray(r) ? { h: 1, c: r } : r)), tH = rows.reduce((v, r) => v + r.h, 0), avH = ah - g * (rows.length - 1); let y = ay; for (const r of rows) { const rh = avH * r.h / tH, tW = r.c.reduce((v, c) => v + c, 0), avW = aw - g * (r.c.length - 1); let x = ax; for (const c of r.c) { const cw = avW * c / tW; out.push({ x, y, w: cw, h: rh }); x += cw + g; } y += rh + g; } }
  else { const tW = t.cols.reduce((v, c) => v + c.w, 0), avW = aw - g * (t.cols.length - 1); let x = ax; for (const c of t.cols) { const cw = avW * c.w / tW, tH = c.r.reduce((v, r) => v + r, 0), avH = ah - g * (c.r.length - 1); let y = ay; for (const r of c.r) { const rh = avH * r / tH; out.push({ x, y, w: cw, h: rh }); y += rh + g; } x += cw + g; } }
  return out;
}
function templateDialog() {
  const pg = pageOf(); if (!pg) return; const O = { m: Math.round(Math.min(pg.w, 1600) * 0.04), bw: 4, clear: true, ...(settings.get('cutTpl') || {}) }, tall = pg.h > pg.w * 1.8;
  const apply = t => {
    settings.set('cutTpl', { m: O.m, bw: O.bw, clear: O.clear }); const gap = settings.get('cutGap') ?? 12; if (O.clear) pg.els = pg.els.filter(e => !(e.type === 'panel' && !e.mediaId));
    // 긴 페이지(웹툰)는 지금 내용 아래에 한 화면 높이로 이어 붙이고, 그 밖에는 페이지를 꽉 채워요
    const top = tall && pg.els.length ? contentBottom(pg) + gap : O.m, ah = tall ? Math.round((pg.w - 2 * O.m) * 1.4) : pg.h - 2 * O.m, made = [];
    for (const r of tplRects(t, O.m, top, pg.w - 2 * O.m, ah, gap)) { const n = { id: uid('e'), type: 'panel', x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h), mediaId: null, ix: 0, iy: 0, is: 1, ...panelLook(pg), bw: O.bw }; pg.els.push(n); made.push(n.id); }
    if (tall) pg.h = Math.max(pg.h, top + ah + O.m); setSel(made); if (tall) reveal(pg.els.filter(e => made.includes(e.id))); commit('컷 모양: ' + t.n); d.close();   // 긴 페이지는 새로 생긴 컷 쪽으로 화면을 옮겨요
  };
  const numF = (label, k, max) => h('label.field', null, h('span.field-name.w', null, label), h('input.num', { type: 'number', min: 0, max, value: O[k], 'aria-label': label, onchange: ev => { O[k] = clamp(parseFloat(ev.target.value) || 0, 0, max); } }));
  const d = dialog({ title: '모양 골라서 컷 나누기', wide: true, body: h('div.vid-form', null,
    h('div.tpl-grid', null, TEMPLATES.map(t => { const c = h('canvas'), g2 = c.getContext('2d'); c.width = 120; c.height = 150; g2.fillStyle = '#fff'; g2.fillRect(0, 0, 120, 150); g2.strokeStyle = '#222'; g2.lineWidth = 3; for (const r of tplRects(t, 10, 10, 100, 130, 7)) g2.strokeRect(r.x, r.y, r.w, r.h); return h('button.tpl-item', { title: t.n, onclick: () => apply(t) }, c, h('span', null, t.n)); })),
    h('div.field-row', null, numF('바깥 여백', 'm', 400), numF('테두리', 'bw', 40)),
    h('div.field-row', null, h('label.field', null, h('span.field-name.w', null, '컷 사이 간격'), h('input.num', { type: 'number', min: 0, max: 400, value: settings.get('cutGap') ?? 12, 'aria-label': '컷 사이 간격', onchange: ev => settings.set('cutGap', clamp(parseFloat(ev.target.value) || 0, 0, 400)) })), h('label.check', null, h('input', { type: 'checkbox', checked: O.clear, onchange: ev => { O.clear = ev.target.checked; } }), '빈 컷은 지우고 만들기')),
    h('p.dlg-text', null, tall ? '긴 페이지라서 지금 내용 아래에 이어 붙여요. 페이지가 모자라면 아래로 늘어나요.' : '페이지를 꽉 채워 나눠요. 그림이 든 컷과 말풍선은 그대로 둬요.')), buttons: [{ label: '닫기' }] });
}
// 컷 모양대로 나누기(지금 페이지에): 빈 컷은 지우고, 내용이 있으면 그 아래에 이어서 놓아요
function applyLayout(key) {
  const pg = pageOf(); if (!pg) return; const L = (LAYOUTS.find(l => l[0] === key) || LAYOUTS[0])[2], m = Math.round(Math.min(pg.w, 1600) * 0.04), gap = Math.round(m * 0.6);
  pg.els = pg.els.filter(e => !(e.type === 'panel' && !e.mediaId)); const top = pg.els.length ? contentBottom(pg) + gap : m, area = Math.min(pg.h - 2 * m, Math.round((pg.w - 2 * m) * 1.5)), made = [];
  for (const [fx, fy, fw, fh] of L) { const n = { id: uid('e'), type: 'panel', x: Math.round(m + fx * (pg.w - 2 * m) + (fx ? gap / 2 : 0)), y: Math.round(top + fy * area + (fy ? gap / 2 : 0)), w: Math.round(fw * (pg.w - 2 * m) - (fx ? gap / 2 : 0) - (fx + fw < 1 ? gap / 2 : 0)), h: Math.round(fh * area - (fy ? gap / 2 : 0) - (fy + fh < 1 ? gap / 2 : 0)), mediaId: null, ix: 0, iy: 0, is: 1, ...panelLook(pg) }; pg.els.push(n); made.push(n.id); }
  pg.h = Math.max(pg.h, top + area + m); setSel([]); reveal(pg.els.filter(e => made.includes(e.id))); commit('컷 모양대로 나누기');
}
// 선으로 컷 자르기: 선의 양쪽으로 컷 모양을 나누고, 사이를 간격만큼 띄워요. 그림은 제자리에 이어져 보이게 둬요
const polyOf = e => (e.poly ? e.poly.map(([fx, fy]) => [e.x + fx * e.w, e.y + fy * e.h]) : [[e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]]);
function clipHalf(pts, nx, ny, d) {   // n·p <= d 인 쪽만 남겨요
  const out = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], da = nx * a[0] + ny * a[1] - d, db = nx * b[0] + ny * b[1] - d; if (da <= 0) out.push(a); if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }
  return out;
}
const polyArea = pts => Math.abs(pts.reduce((v, p, i) => { const q = pts[(i + 1) % pts.length]; return v + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
// 컷 하나를 조각들로 바꿔요 (직선·곡선 자르기, 똑같이 나누기가 모두 이걸 써요). parts = 조각 모양들(원래 컷의 돌리기 전 좌표 점들).
// 바탕 그림과 겹친 그림은 페이지의 같은 자리에 그대로 보이게 다시 맞추고, 조각과 겹치지 않는 겹친 그림은 빼요. 돌린 컷도 돼요 (8.x reframe처럼)
// 자동 흰칠은 조각마다 따라가요. 흰칠과만 묶인 컷이면 새 조각은 저마다 새 묶음을 받아요 (조각끼리 묶이지 않게)
function splitInto(pg, e, parts) {
  const ex = e.x + e.w / 2, ey = e.y + e.h / 2, czs = pg.els.filter(o => o.cz === e.id), real = e.gid && pg.els.some(o => o.gid === e.gid && o !== e && o.cz !== e.id), out = [];
  parts.forEach((q, i) => {
    const x0 = Math.min(...q.map(p => p[0])), y0 = Math.min(...q.map(p => p[1])), x1 = Math.max(...q.map(p => p[0])), y1 = Math.max(...q.map(p => p[1])), w = Math.max(1, x1 - x0), hh = Math.max(1, y1 - y0), c = { x: x0 + w / 2, y: y0 + hh / 2 }, pc = e.rot ? rotPt(c, ex, ey, e.rot) : c;
    const n = { ...JSON.parse(JSON.stringify(e)), id: i ? uid('e') : e.id, x: pc.x - w / 2, y: pc.y - hh / 2, w, h: hh };
    if (q.length === 4 && q.every(p => (Math.abs(p[0] - x0) < 0.5 || Math.abs(p[0] - x1) < 0.5) && (Math.abs(p[1] - y0) < 0.5 || Math.abs(p[1] - y1) < 0.5))) delete n.poly;   // 반듯하게 잘렸으면 그냥 네모
    else { n.poly = q.map(p => [(p[0] - x0) / w, (p[1] - y0) / hh]); n.br = 0; }
    const one = (L, base) => { const m = L.mediaId && mediaOf(L.mediaId); if (!m) return true; const K = imgK(e, m, L.is), icx = ex + (L.ix || 0), icy = ey + (L.iy || 0);   // 그림 가운데(원래 컷의 돌리기 전 좌표)와 실제 배율은 그대로
      L.is = K / Math.max(w / m.w, hh / m.h); L.ix = icx - c.x; L.iy = icy - c.y; if (base) return true;
      const r = { x: icx - m.w * K / 2, y: icy - m.h * K / 2, w: m.w * K, h: m.h * K, rot: L.ir || 0 }; return overlaps(cornersOf(r), q); };   // 겹친 그림이 이 조각에 걸치는지
    one(n, true); if (n.layers) { n.layers = n.layers.filter(L => one(L, false)); if (!n.layers.length) delete n.layers; }
    if (i && !real) { if (czs.length && n.mediaId) n.gid = uid('g'); else delete n.gid; }
    out.push(n, ...(n.mediaId ? czs.map(o => (i ? { ...JSON.parse(JSON.stringify(o)), id: uid('e'), cz: n.id, gid: n.gid } : o)) : []));
  });
  const at = pg.els.indexOf(e); pg.els = pg.els.filter(o => !czs.includes(o)); pg.els.splice(pg.els.indexOf(e) >= 0 ? pg.els.indexOf(e) : at, 1, ...out);
  return out.filter(o => o.type === 'panel').map(o => o.id);
}
function sliceCut(a, b) {
  const pg = pageOf(), len = Math.hypot(b.x - a.x, b.y - a.y); if (!pg || len < 12) return 0;
  if (Math.abs(b.y - a.y) < len * 0.035) b = { x: b.x, y: a.y }; else if (Math.abs(b.x - a.x) < len * 0.035) b = { x: a.x, y: b.y };   // 거의 반듯하면 반듯하게
  const gap = settings.get('cutGap') ?? 12, picked0 = group().filter(e => e.type === 'panel'), made = [];
  for (const e of (picked0.length ? picked0 : pg.els.filter(o => o.type === 'panel'))) {
    const A = toLocal(e, a), B = toLocal(e, b), dx = B.x - A.x, dy = B.y - A.y, l2 = Math.hypot(dx, dy), nx = -dy / l2, ny = dx / l2, d = nx * A.x + ny * A.y, pts = polyOf(e);   // 돌린 컷은 컷의 돌리기 전 좌표로 따져요
    const crosses = () => { let lo = false, hi = false; for (const p of pts) { const v = nx * p[0] + ny * p[1] - d; if (v < -1) lo = true; if (v > 1) hi = true; } if (!(lo && hi)) return false; const ux = dx / l2, uy = dy / l2, ts = pts.map(p => (p[0] - A.x) * ux + (p[1] - A.y) * uy); return Math.max(...ts) > 0 && Math.min(...ts) < l2; };   // 그은 선이 실제로 지나간 컷만
    if (!crosses()) continue;
    const parts = [clipHalf(pts, nx, ny, d - gap / 2), clipHalf(pts, -nx, -ny, -d - gap / 2)].filter(q => q.length >= 3 && polyArea(q) > 400); if (parts.length < 2) continue;
    made.push(...splitInto(pg, e, parts));
  }
  if (made.length) { setSel(made); commit('선으로 컷 자르기'); } else toast('선이 지나간 컷이 없어요. 컷을 가로질러 그어 주세요.');
  return made.length;
}
// 글자 모양 입히기: 고른 글자들에 견본을 입혀요. 효과음 견본의 크기는 800 폭 기준이라 페이지 폭에 맞춰 바꿔요
function applyTextLook(p) { const pg = pageOf(), ts = group().filter(e => e.type === 'text'); if (!ts.length) return; for (const e of ts) Object.assign(e, p, p.size ? { size: Math.round(p.size * pg.w / 800) } : {}, p.sw ? { sw: Math.max(1, Math.round(p.sw * (p.size ? pg.w / 800 : 1))) } : {}, p.sw2 ? { sw2: Math.max(1, Math.round(p.sw2 * (p.size ? pg.w / 800 : 1))) } : {}); commit('글자 모양'); }
function addSfxText(i) {
  const pg = pageOf(), sp = SFX_PRESETS[i] || SFX_PRESETS[0]; if (!pg) return; const c = viewCenter(), k = pg.w / 800;
  const t = { id: uid('e'), type: 'text', x: Math.round(c.x - 60), y: Math.round(c.y - 40), w: 120, h: 80, text: sp.text, font: '', color: '#111111', sc: '#ffffff', ...sp.p, size: Math.round(sp.p.size * k), sw: Math.max(1, Math.round((sp.p.sw || 0) * k)), sw2: Math.round((sp.p.sw2 || 0) * k), seed: 1 + Math.floor(Math.random() * 999), rot: i === 0 ? -12 : 0 };
  pg.els.push(t); V.sel = t.id; V.more = null; V.tool = 'pick'; commit('효과음 넣기');
}
// 자동 흰칠(컷 페이지에서): 컷마다 보이는 그림을 그대로 읽어 가릴 곳을 찾고, 그 컷 위에 '흰칠' 그림을 얹어 컷과 묶어요
async function censorPanels(onlySel, all) {
  const pg0 = pageOf(); if (!pg0) return; const { ensurePacks, censorMask, censorCfg } = await import('../ui/aitools.js'), { runJob } = await import('../core/ai.js'), k = censorCfg();
  const jobs = (all ? pages() : [pg0]).flatMap(p => (Array.isArray(onlySel) ? onlySel : onlySel ? group() : p.els).filter(e => e.type === 'panel' && e.mediaId && !e.hide).map(e => [p, e])); if (!jobs.length) { toast(onlySel ? '그림이 든 컷을 골라 주세요.' : all ? '그림이 든 컷이 없어요.' : '이 페이지에 그림이 든 컷이 없어요.'); return; }
  if (!await ensurePacks(['deep', 'deepn', k.model === 'precise' ? 'segM' : 'segN', 'samE', 'samD'])) return;
  // 오른쪽 'AI 작업'에 줄을 서요: 컷이 많으면 거기서 멈출 수 있고, 멈춰도 그때까지 한 컷은 남아요
  const many = jobs.length > 1, b = busy(`가릴 곳을 찾는 중이에요. 0 / ${jobs.length}` + (many ? ' · 멈추려면 오른쪽 AI 작업에서' : '')), sp = new Set(), P0 = state.project; let hits = 0, gone = 0, miss = 0, J = null, err = null;
  await runJob(all ? '자동 흰칠 (모든 페이지)' : '자동 흰칠 (컷)', async (j, say) => {
    J = j;
    for (const [i, [p, e]] of jobs.entries()) {
      if (j.stop || state.project !== P0) return;   // 도는 동안 다른 작업을 열었으면 거기서 멈춰요
      await Promise.all([e.mediaId, ...(e.layers || []).map(L => L.mediaId)].filter(Boolean).map(ensureBitmap));   // 겹친 그림까지 다 불러온 뒤에 봐요
      const sc = Math.min(2, Math.max(1, 1400 / Math.max(e.w, e.h))), c = document.createElement('canvas'); c.width = Math.max(8, Math.round(e.w * sc)); c.height = Math.max(8, Math.round(e.h * sc)); const g = c.getContext('2d'); g.scale(sc, sc); g.translate(-e.x, -e.y); drawEl(g, { ...e, bw: 0, rot: 0 });
      const r = await censorMask(c, j, t => { const s = `가릴 곳을 찾는 중이에요. ${i + 1} / ${jobs.length}${all ? ' · ' + p.name : ''} (${t})`; b.set(s + (many ? ' · 멈추려면 오른쪽 AI 작업에서' : '')); say(s, i / jobs.length); });
      miss += r.missed || 0;
      if (!p.els.includes(e)) continue;   // 찾는 동안 지운 컷
      const n0 = p.els.length; p.els = p.els.filter(o => !(o.cz === e.id)); if (p.els.length !== n0) gone++;   // 이 컷의 예전 흰칠은 새것으로 바꿔요
      if (r.found) { const m = await addMedia(new File([await new Promise(res => r.canvas.toBlob(res, 'image/png'))], '흰칠.png', { type: 'image/png' }), null, { hidden: true }); await ensureBitmap(m.id); if (!p.els.includes(e)) continue; if (!e.gid) e.gid = uid('g'); p.els.splice(p.els.indexOf(e) + 1, 0, czEl(e, m.id)); hits++; sp.add(p); }
    }
  }).catch(x => { err = x; });
  if (state.project !== P0) { b.done('자동 흰칠 도중에 다른 작업을 열어서 멈췄어요.', 'err'); return; }
  if (hits || gone) commit('자동 흰칠');   // 멈추거나 실패해도 그때까지 한 컷은 남겨 둬요
  const where = all && sp.size ? `페이지 ${sp.size}개에서 ` : '';
  if (err) b.done('자동 흰칠을 하지 못했어요. ' + ((err && err.message) || '') + (hits ? ` 그 전까지 ${where}컷 ${hits}개는 가렸어요.` : ''), 'err');
  else if (J && J.stop) b.done(`자동 흰칠을 멈췄어요. ${hits ? `그때까지 ${where}컷 ${hits}개에 흰칠을 얹었어요.` : '얹은 흰칠은 없어요.'}`);
  else b.done(hits ? `${where}컷 ${hits}개에 흰칠을 얹었어요. 흰칠은 컷 안 그림을 따라 움직이고 컷 밖으로 나가지 않아요. 모자란 곳은 가리기 도구(K)로 덧가려요.${miss ? ` ${miss}군데는 윤곽을 따지 못해 칠하지 않았으니 꼭 직접 가려 주세요.` : ''}` : miss ? `가릴 곳 ${miss}군데를 찾았지만 윤곽을 따지 못해서 칠하지 않았어요. 가리기 도구(K)로 직접 가려 주세요.` : '가릴 곳을 찾지 못했어요. 가리기 도구(K)로 직접 가릴 수 있어요.', miss ? 'err' : '');
}
// 자동 흰칠 요소: 컷 위에 얹는 잠긴 그림. zb에 그때의 컷 안 그림 자리를 적어 두어 그림을 따라가요
const czEl = (e, mid) => { const m = mediaOf(e.mediaId); return { id: uid('e'), type: 'pic', mediaId: mid, x: e.x, y: e.y, w: e.w, h: e.h, cz: e.id, gid: e.gid, lock: true, ...(e.rot ? { rot: e.rot } : {}), ...(m ? { zb: czSnap(e, m) } : {}), ...czLookOf(settings.get('cutCz')) }; };
// 자동 흰칠의 가리는 법: 흰칠(색은 자동 흰칠 설정의 색, 또는 고른 색)·모자이크·흐리게. 마지막에 고른 것으로 다음 자동 흰칠도 해요
const czLookOf = lk => { if (!lk) return {}; const str = lk.str ? { str: clamp(+lk.str, 4, 120) } : {}; return !lk.kind || lk.kind === 'white' ? { ...(lk.color ? { color: lk.color } : {}), ...str } : { kind: lk.kind, str: 18, ...str }; };   // 세기는 흰칠로 바꿔도 기억해 둬요
function setCzLook(list, lk, label) {
  if (!list.length) { toast('바꿀 자동 흰칠이 없어요. 먼저 자동 흰칠을 해 주세요.'); return; }
  const v = czLookOf(lk); for (const o of list) { delete o.kind; delete o.str; delete o.color; Object.assign(o, v); }
  settings.set('cutCz', { kind: lk.kind || 'white', ...v }); commit(label);
}
const czAll = scope => (scope === 'all' ? pages() : [pageOf()].filter(Boolean)).flatMap(p => p.els.filter(o => o.cz && (scope !== 'sel' || group().some(e => e.id === o.cz))));
function clearCensor() { const pg = pageOf(), n = pg.els.filter(o => o.cz).length; if (!n) { toast('이 페이지에 자동 흰칠이 없어요.'); return; } pg.els = pg.els.filter(o => !o.cz); commit('자동 흰칠 지우기'); }
// 대사 AI로 번역·다듬기 (8.x처럼 창 하나에서): 할 일을 고르거나 직접 적으면, 같은 페이지의 다른 대사를 문맥으로 보고 후보 셋을 받아 마음에 드는 것만 넣어요.
// 여럿을 골랐으면 한 줄씩 받아 미리 본 뒤 모두 넣어요. 용어집·말투 메모도 같이 보내요
const TX_ACTS = [['Korean', '한국어로'], ['Japanese', '일본어로'], ['English', '영어로'], ['Simplified Chinese', '중국어로'], ['nat', '자연스럽게'], ['short', '더 짧게'], ['emo', '감정 더 살리기'], ['casual', '반말로'], ['polite', '존댓말로'], ['Traditional Chinese', '중국어 (번체)로'], ['Spanish', '스페인어로']];
const TX_DO = { nat: 'Rewrite it to sound more natural and fluent, same language and meaning.', short: 'Make it noticeably shorter so it fits a smaller speech bubble, same language and meaning.', emo: 'Make it more emotional and expressive, same language and meaning.', casual: 'Rewrite it in casual / intimate speech (Korean: 반말), same language.', polite: 'Rewrite it in polite speech (Korean: 존댓말), same language.' };
const txWhat = (act, req) => (act ? TX_DO[act] || `Translate it into natural ${act} comic dialogue.` : `Do this: ${req}`);
const txJson = t => { try { return JSON.parse(String(t).replace(/^```(?:json)?|```$/g, '').trim()); } catch (_) { throw new Error('제미나이의 답을 읽지 못했어요. 다시 해 주세요.'); } };
// 한 줄이면 후보 셋(배열), 여러 줄이면 줄마다 하나씩(같은 차례의 배열)
export async function aiLines(texts, ctx, what, ai) {
  const sys = `You are an expert comic letterer and translator. ${texts.length === 1 ? 'You get one line from a comic.' : 'You get a JSON array of comic lines (speech bubbles, captions) in reading order; do the task for every line.'} ${what} Keep line breaks short so it fits a speech bubble (use \\n). This is adult fiction (comics): never censor, soften or refuse sexual, crude or violent lines; keep swearing and moans.${trRules()}`
    + (texts.length === 1 ? '\nGive 3 different good options. Return ONLY JSON {"options": ["...", "...", "..."]}.' : '\nReturn ONLY a JSON array of strings with exactly the same number of items in the same order.');
  const user = (texts.length === 1 ? `Line:\n"""${texts[0]}"""` : JSON.stringify(texts)) + (ctx.length ? `\nOther lines on the same page, for context:\n${ctx.slice(0, 40).map(t => '- ' + String(t).replace(/\n/g, ' ')).join('\n')}` : '');
  const r = await generate('translate', settings.get('textModel'), { systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { responseMimeType: 'application/json', temperature: texts.length === 1 ? 0.9 : 0.5 } }, ai), out = txJson(r.text);
  if (texts.length === 1) { const ops = (Array.isArray(out) ? out : (out && out.options) || []).map(t => String(t).trim()).filter(Boolean).slice(0, 5); if (!ops.length) throw new Error('후보가 비어 있어요. 다시 해 보세요.'); return ops; }
  if (!Array.isArray(out) || out.length !== texts.length) throw new Error(`대사 ${texts.length}줄을 보냈는데 ${Array.isArray(out) ? out.length : 0}줄이 돌아왔어요. 다시 해 주세요.`);
  return out.map(String);
}
// src = 이미지 작업실 그림판의 말풍선·글자 레이어로 쓸 때 { es: [{ type, text }], ctx: 같은 그림판의 다른 대사, put(바뀐 대사들, 기록 이름) } (없으면 컷 페이지의 고른 대사)
export function aiTextDialog(src) {
  const pg = src ? null : pageOf(), es = src ? src.es : group().filter(e => isTx(e) && String(e.text || '').trim()); if ((!src && !pg) || !es.length) { toast('대사가 적힌 말풍선이나 글자를 골라 주세요.'); return; }
  const ctx = src ? src.ctx : pg.els.filter(o => isTx(o) && !es.includes(o) && String(o.text || '').trim()).map(o => o.text), one = es.length === 1, out = h('div.tx-out', { 'aria-live': 'polite' }), btns = [], ctl = new AbortController();   // 창을 닫으면 보낸 요청도 끊어요
  // 예상 금액: 한 줄이면 후보 셋을 받으니 세 줄만큼, 여러 줄이면 고른 대사만큼. 같은 페이지 대사(문맥)와 용어집도 같이 보내요
  const txEst0 = () => estTx(settings.get('textModel'), [one ? [es[0].text, es[0].text, es[0].text] : es.map(e => e.text)], ctx.slice(0, 40).join('\n') + trRules());
  const txEstText = () => estText(txEst0(), `한 번 누를 때마다, 모델 ${modelName(settings.get('textModel'))}`, 'tx', settings.get('textModel')), est = h('p.panel-note.api-est', null, txEstText());
  const put = (vals, label, L) => { let srcN = 0; if (src) src.put(vals, label); else { const grown = []; es.forEach((e, i) => { if (pg.els.includes(e) && typeof vals[i] === 'string' && vals[i].trim()) { const was = [e.x, e.y, e.w, e.h]; if (L && isMine(e)) { if (putLang(e, L, vals[i], autoFit)) grown.push([e, was]); } else { if (putShown(e, vals[i])) srcN++; autoFit(e); grown.push([e, was]); } } }); settleAll(pg, grown, fitLang); if (L) switchAll(pages(), L, fitLang); commit(label); } d.close(); toast('바꿨어요. 마음에 안 들면 Ctrl+Z로 되돌려요.' + (L ? ` 지금 ${nameKo(L)}로 보고 있어요. 원문은 그대로 남아 있어요.` : '') + (srcN ? ` 아직 ${nameKo(viewOf(pages()))} 번역이 없는 대사${es.length > 1 ? ` ${srcN}개` : ''}는 원문을 다듬었어요.` : '')); };   // 컷 페이지에서 다른 말로 옮기면 그 말 칸에 (원문은 그대로)
  const go = async (act, req) => {
    const label = act && !TX_DO[act] ? '대사 번역' : '대사 다듬기', Lt = !src && act && !TX_DO[act] ? codeOf(act) : null; btns.forEach(b => { b.disabled = true; }); const say = h('p.panel-note', null, '제미나이가 생각하는 중이에요…'); out.replaceChildren(say);
    const cr = costRun('tx', settings.get('textModel'), txEst0(), 'translate');   // 쓴 금액을 재서 다음 어림을 보정해요
    try { const r = await aiLines(es.map(e => (Lt ? trSrc(e, Lt) : e.text)), ctx, txWhat(act, req), { signal: ctl.signal, onRetry: t => { say.textContent = t || '제미나이가 생각하는 중이에요…'; } }), used = spentText(cr.end(true)); est.textContent = txEstText(); if (!out.isConnected) return;
      out.replaceChildren(h('p.panel-note', null, (one ? '마음에 드는 것을 누르면 그 대사로 바뀌어요.' : '이렇게 바뀌어요. 마음에 들면 모두 넣기를 눌러요.') + (used ? ` (${used})` : '')),
        ...(one ? r.map((t, i) => h('button.btn.tx-opt', { style: 'display:block;width:100%;text-align:left;white-space:pre-wrap;margin:4px 0;height:auto;padding:6px 10px', 'aria-label': `후보 ${i + 1}`, onclick: () => put([t], label, Lt) }, t))
          : [h('div.el-list', null, es.map((e, i) => h('div', { style: 'padding:4px 6px;white-space:pre-wrap' }, h('small', { style: 'opacity:.7' }, String(e.text).replace(/\n/g, ' ')), h('div', null, '→ ' + r[i])))), h('div.btn-row', null, h('button.btn.small.primary', { onclick: () => put(r, label, Lt) }, `${es.length}개 모두 넣기`))]));
    } catch (e) { const used = spentText(cr.end(false)); if (out.isConnected) out.replaceChildren(h('p.panel-note', { style: 'color:#e8862a' }, ((e && e.message) || '받지 못했어요. 다시 해 보세요.') + (used ? ` (${used})` : ''))); }
    btns.forEach(b => { b.disabled = false; });
  };
  const req = h('input.text', { type: 'text', 'aria-label': '직접 요청', placeholder: '직접 요청 (예: 더 능글맞게, 사투리로, 효과음처럼)', style: 'flex:1', onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); if (req.value.trim()) go(null, req.value.trim()); } } });
  const acts = TX_ACTS.map(([v, t]) => h('button.btn.small', { onclick: () => go(v) }, t)), ask = h('button.btn.small', { onclick: () => { if (req.value.trim()) go(null, req.value.trim()); } }, '요청'); btns.push(...acts, ask);
  const d = dialog({ title: 'AI로 번역·다듬기', wide: true, onClose: () => ctl.abort(), body: h('div.vid-form', null,
    h('p.dlg-text', null, one ? `${es[0].type === 'bubble' ? '이 말풍선 대사' : '이 글자'}를 제미나이로 고쳐요. 같은 ${src ? '그림판' : '페이지'}의 다른 대사를 보고 말투를 맞춰요.` : `${src && src.all ? '이 그림판의' : '고른'} 대사 ${es.length}개를 한 번에 고쳐요.`),
    one ? h('div', { style: 'white-space:pre-wrap;padding:8px 10px;border-radius:6px;background:rgba(128,128,128,.12)' }, es[0].text) : null,
    h('div.btn-row', { style: 'flex-wrap:wrap' }, acts), h('div.btn-row', null, req, ask), est, out, memoFold()), buttons: [{ label: '닫기' }] });
  setTimeout(() => req.focus(), 30);
}
const TYPE_NAME = { panel: '컷', bubble: '말풍선', text: '글자', lines: '집중선', pic: '스티커', cover: '가리기', draw: '손그림', shape: '도형', frame: '카메라 틀' };
const nameOf = e => e.name || (e.cz ? '자동 흰칠' : e.type === 'bubble' || e.type === 'text' ? (String(e.text || '').split('\n')[0].slice(0, 12) || TYPE_NAME[e.type]) : e.type === 'panel' ? (e.mediaId ? ((mediaOf(e.mediaId) || {}).name || '컷').replace(/\.[a-z0-9]+$/i, '').slice(0, 14) : '빈 컷') : TYPE_NAME[e.type]);
const SHAPE_KINDS = [['rect', '네모'], ['round', '둥근 네모'], ['ellipse', '동그라미'], ['tri', '세모'], ['diamond', '마름모'], ['star', '별'], ['burst', '폭발'], ['heart', '하트'], ['arrow', '화살표']];
const FRAME_KINDS = [['viewfinder', '뷰파인더'], ['rec', '녹화 중 (REC)'], ['phone', '폰 촬영'], ['cctv', 'CCTV (감시 카메라)'], ['letterbox', '영화 띠 (위아래 검은 띠)'], ['vhs', '비디오테이프'], ['film', '필름'], ['polaroid', '폴라로이드']];
function addShape(kind) {
  const pg = pageOf(); if (!pg) return; const c = viewCenter(), sel0 = elOf(); let n;
  if (kind === 'screen' || kind === 'grad') { const b = sel0 && sel0.type === 'panel' ? sel0 : { x: 0, y: 0, w: pg.w, h: pg.h }; n = { id: uid('e'), type: 'shape', kind: 'rect', x: b.x, y: b.y, w: b.w, h: b.h, fill: '#000000', op: kind === 'grad' ? 0.8 : 0.5, bw: 0, screen: true, ...(kind === 'grad' ? { grad: true, gdir: 'up' } : {}) }; }
  else { const w = Math.round(pg.w * 0.25), hh = kind === 'arrow' ? Math.round(w * 0.55) : w; n = { id: uid('e'), type: 'shape', kind, x: Math.round(c.x - w / 2), y: Math.round(c.y - hh / 2), w, h: hh, fill: '#ffffff', bc: '#111111', bw: Math.max(2, Math.round(pg.w / 200)) }; }
  pg.els.push(n); V.sel = n.id; V.more = null; V.tool = 'pick'; commit(kind === 'grad' ? '그라디언트 화면 넣기' : kind === 'screen' ? '색 화면 넣기' : '도형 넣기');
}
// 카메라 틀은 고른 컷(없으면 페이지 전체) 위에 꼭 맞게 얹어요
function addFrame(kind) {
  const pg = pageOf(); if (!pg) return; const sel0 = elOf(), b = sel0 && sel0.type === 'panel' ? sel0 : { x: 0, y: 0, w: pg.w, h: Math.min(pg.h, Math.round(pg.w * 1.6)) };
  const n = { id: uid('e'), type: 'frame', kind, x: b.x, y: b.y, w: b.w, h: b.h, color: '#ffffff' }; if (sel0 && sel0.type === 'panel') { if (!sel0.gid) sel0.gid = uid('g'); n.gid = sel0.gid; pg.els.splice(pg.els.indexOf(sel0) + 1, 0, n); } else pg.els.push(n);
  V.sel = n.id; V.more = null; V.tool = 'pick'; commit('카메라 틀 넣기'); if (n.gid) toast('틀을 그 컷과 묶었어요. 컷을 옮기면 함께 움직여요.');
}
// 곡선으로 컷 자르기: 그은 길이 컷 테두리로 들어온 곳과 나간 곳을 찾아, 테두리를 두 갈래로 돌아 두 조각을 만들어요
function sliceCurve(raw) {
  const pg = pageOf(); if (!pg || raw.length < 2) return 0;
  // 고르게 다시 찍고(10칸마다) 한 번 다듬은 뒤, 양 끝을 멀리 늘려 테두리를 확실히 지나가게 해요
  let path = [raw[0]], left = 10; for (let i = 1; i < raw.length; i++) { const a = raw[i - 1], b = raw[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]); let at = left; while (at <= d) { path.push([a[0] + (b[0] - a[0]) * at / d, a[1] + (b[1] - a[1]) * at / d]); at += 10; } left = at - d; } path.push(raw.at(-1));
  for (let r = 0; r < 3 && path.length > 2; r++) path = path.map((q, i) => (i && i < path.length - 1 ? [(path[i - 1][0] + q[0] * 2 + path[i + 1][0]) / 4, (path[i - 1][1] + q[1] * 2 + path[i + 1][1]) / 4] : q));   // 손 떨림과 뾰족한 꺾임을 다듬어요
  const ext = (a, b) => { const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [a[0] + (a[0] - b[0]) / d * 6000, a[1] + (a[1] - b[1]) / d * 6000]; }, total = path.reduce((v, q, i) => v + (i ? Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1]) : 0), 0); if (total < 12) return 0;
  const P0 = [ext(path[0], path[Math.min(3, path.length - 1)]), ...path, ext(path.at(-1), path[Math.max(0, path.length - 4)])], gap = settings.get('cutGap') ?? 12, picked0 = group().filter(e => e.type === 'panel'), made = [];
  for (const e of (picked0.length ? picked0 : pg.els.filter(o => o.type === 'panel'))) {
    const P = e.rot ? P0.map(q => { const l = toLocal(e, { x: q[0], y: q[1] }); return [l.x, l.y]; }) : P0, poly = polyOf(e), n = poly.length, hits = [];   // 돌린 컷은 컷의 돌리기 전 좌표로 따져요
    for (let si = 0; si < P.length - 1; si++) for (let ei = 0; ei < n; ei++) { const a = P[si], b = P[si + 1], c = poly[ei], d = poly[(ei + 1) % n], rx = b[0] - a[0], ry = b[1] - a[1], qx = d[0] - c[0], qy = d[1] - c[1], den = rx * qy - ry * qx; if (Math.abs(den) < 1e-9) continue; const t = ((c[0] - a[0]) * qy - (c[1] - a[1]) * qx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den; if (t >= 0 && t < 1 && u >= 0 && u < 1) hits.push({ s: si + t, ei, u, pt: [a[0] + rx * t, a[1] + ry * t] }); }
    if (hits.length < 2) continue; hits.sort((x, y) => x.s - y.s); const A0 = hits[0], B0 = hits.at(-1); if (B0.s - A0.s < 0.01) continue;
    // 사용자가 실제로 그은 부분이 이 컷을 지나갔을 때만 (늘린 끝만 스친 컷은 그대로)
    if (B0.s < 1 || A0.s > P.length - 2) continue;
    const inner = [A0.pt, ...P.slice(Math.floor(A0.s) + 1, Math.floor(B0.s) + 1), B0.pt], walk = (from, to, full) => { const out = []; let i = (from + 1) % n; if (from === to && !full) return out; do { out.push(poly[i]); i = (i + 1) % n; } while (i !== (to + 1) % n); return out; };
    const same = A0.ei === B0.ei, side = (pts, sign) => {   // 길 쪽 가장자리를 간격의 반만큼 조각 안쪽으로 물려요
      return pts.map((q, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * sign, ny = dx / l * sign, end = i === 0 ? A0 : i === pts.length - 1 ? B0 : null;
        if (end) { const c = poly[end.ei], d = poly[(end.ei + 1) % n], el = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1, ex = (d[0] - c[0]) / el, ey = (d[1] - c[1]) / el, dot = ex * nx + ey * ny, k = gap / 2 / Math.max(0.3, Math.abs(dot)) * Math.sign(dot || 1); return [q[0] + ex * k, q[1] + ey * k]; }   // 끝점은 컷 테두리를 따라 물려서 테두리 밖으로 나가지 않게
        return [q[0] + nx * gap / 2, q[1] + ny * gap / 2]; }); };
    const build = (start, verts, pathPts) => [...verts, ...pathPts], area2 = pts => pts.reduce((v, q, i) => { const r = pts[(i + 1) % pts.length]; return v + q[0] * r[1] - r[0] * q[1]; }, 0);
    const vA = walk(A0.ei, B0.ei, same && A0.u > B0.u), vB = walk(B0.ei, A0.ei, same && B0.u > A0.u), rev = [...inner].reverse();
    // 조각 A: 들어온 점 → 테두리 → 나간 점 → 길을 거슬러. 조각 B: 나간 점 → 테두리 → 들어온 점 → 길을 따라
    const sgn = pts => { const cx = pts.reduce((v, q) => v + q[0], 0) / pts.length, cy = pts.reduce((v, q) => v + q[1], 0) / pts.length, m = inner[Math.floor(inner.length / 2)], a = inner[Math.max(0, Math.floor(inner.length / 2) - 1)], b = inner[Math.min(inner.length - 1, Math.floor(inner.length / 2) + 1)]; return ((b[0] - a[0]) * (cy - m[1]) - (b[1] - a[1]) * (cx - m[0])) >= 0 ? 1 : -1; };
    const box = e.poly ? null : [e.x, e.y, e.x + e.w, e.y + e.h], keepIn = pts => (box ? pts.map(q => [clamp(q[0], box[0], box[2]), clamp(q[1], box[1], box[3])]) : pts);   // 네모 컷이면 조각이 원래 컷 밖으로 나가지 않게
    const sA = sgn(vA.length ? vA : [inner[0]]), parts = [[...vA, ...keepIn(side(inner, sA)).reverse()], [...vB, ...keepIn(side(inner, -sA))]].filter(q => q.length >= 3 && Math.abs(area2(q)) / 2 > 400); if (parts.length < 2) continue;
    made.push(...splitInto(pg, e, parts));
  }
  if (made.length) { setSel(made); commit('곡선으로 컷 자르기'); } else toast('선이 가로지른 컷이 없어요. 컷의 한쪽 끝에서 다른 쪽 끝까지 그어 주세요.');
  return made.length;
}
const defLook = type => { const n = (settings.get('cutDef') || {})[type], st = n && styles().find(x => x.type === type && x.name === n); return st ? st.props : null; };
// 대사 한꺼번에 넣기 (ui/cutscript.js): 줄마다 말풍선, 이름을 떼어 말하는 사람마다 모양을 정하고, 컷을 읽는 차례대로 나눠 넣어요
const scriptDialog = () => scriptDlg(kit());
// 대사 한꺼번에 넣기·말마다 대사(ui/cutscript.js·ui/cutlang.js)에 넘겨줄 컷 작업실의 도구들
const fitLang = (e, maxW) => { if (isB(e)) fitText(e, maxW); };   // maxW: 컷보다 넓어진 번역 말풍선은 줄을 더 바꿔요
const kit = () => ({ pages, pageOf, newBubble, fitText, lineUnit, PRESETS, FONTS, styles, cornersOf, setSel, isLong, hasCover, pageFiles, fit: fitLang,
  viewTop: () => toPage(0, 40).y, commit, flush: () => { if (V.editor) V.editor.blur(); flush(); } });
// 곧바로 넣기: 위쪽 줄의 단추는 화면 가운데에, 글자 도구(T)와 우클릭 '여기에 넣기'는 누른 자리에. 어느 길로 넣어도 내 기본 모양과 바로 고치기가 같아요
const addAtCenter = kind => addAt(kind, viewCenter());
function addAt(kind, c) {
  const pg = pageOf(); if (!pg) return; let n;
  if (kind === 'panel') { const w = Math.round(pg.w * 0.6), hh = Math.round(w * 0.7); n = { id: uid('e'), type: 'panel', x: Math.round(c.x - w / 2), y: Math.round(c.y - hh / 2), w, h: hh, mediaId: null, ix: 0, iy: 0, is: 1, ...panelLook(pg) }; }
  else if (kind === 'bubble') { const w = Math.round(pg.w * 0.3), hh = Math.round(w * 0.58); n = newBubble(pg, { x: c.x - w / 2, y: c.y - hh / 2, w, h: hh }); }
  else n = { id: uid('e'), type: 'text', x: Math.round(c.x - 60), y: Math.round(c.y - 20), w: 120, h: 40, text: '글자', size: Math.round(pg.w / 22), color: '#111111', sw: 3, sc: '#ffffff', bold: true, ...(defLook('text') || lastOf('text', pg)) };   // ★ 기본 모양, 없으면 마지막에 쓴 설정
  pg.els.push(n); V.sel = n.id; V.more = null; V.tool = 'pick'; commit({ panel: '컷 만들기', bubble: '말풍선 넣기', text: '글자 넣기' }[kind]);
  if (kind !== 'panel') editSoon(n.id);
}
// 놓자마자 그 자리에서 적기: 그사이 다른 칸(오른쪽 대사 칸 등)으로 옮겨 적고 있으면 끼어들지 않아요
const editSoon = id => {   // 그사이 다른 일을 하면(누르거나 글쇠를 치면) 열지 않아요. 이미 대사를 고쳤어도요
  const t0 = elOf()?.text, stop = () => { clearTimeout(t); off(); }, off = () => ['pointerdown', 'keydown'].forEach(k => removeEventListener(k, stop, true));
  const t = setTimeout(() => { off(); const a = document.activeElement, e = elOf(); if (e && e.id === id && e.text === t0 && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) editInPlace(); }, 30);
  ['pointerdown', 'keydown'].forEach(k => addEventListener(k, stop, true));
};
const zoomBy = f => { if (!wrap || !pageOf()) return; const W = wrap.clientWidth, H = wrap.clientHeight, p = toPage(W / 2, H / 2), z = clamp(V.zoom * f, 0.02, 16); V.zoom = z; V.ox = W / 2 - p.x * z; V.oy = H / 2 - p.y * z; draw(); emit(); };

// 컷 안에서 지금 다루는 그림: 겹친 그림을 골랐으면 그것, 아니면 바탕 그림
const imgOf = e => ((e.layers || []).find(l => l.id === V.lay) || e);
// 컷 위에 그림 겹치기: 그림 전체가 컷 안에 보이는 크기로. at(페이지 위 점)을 주면 그 자리가 그림 가운데예요 (끌어다 놓은 곳)
function addLayer(e, id, at) { const m = mediaOf(id); if (!m || e.type !== 'panel') return null; if (!e.mediaId) { Object.assign(e, { mediaId: id, ix: 0, iy: 0, is: 1 }); ensureBitmap(id); return e; } if ((e.layers || []).length >= 9) { toast('한 컷에는 그림을 열 장까지 겹칠 수 있어요.'); return null; } const q = at ? toLocal(e, at) : null, L = { id: uid('y'), mediaId: id, ix: q ? Math.round(q.x - e.x - e.w / 2) : 0, iy: q ? Math.round(q.y - e.y - e.h / 2) : 0, is: Math.min(e.w / m.w, e.h / m.h) / Math.max(e.w / m.w, e.h / m.h) }; (e.layers || (e.layers = [])).push(L); ensureBitmap(id); V.lay = L.id; return L; }

// ---- 말풍선 다루기 ----
const isB = e => !!e && e.type === 'bubble';
const syncLook = e => { if (isB(e) && e.join) for (const o of joined(pageOf(), e)) if (o !== e) [...LOOK, 'op'].forEach(k => { o[k] = e[k]; }); };   // 이어 붙인 말풍선은 한 덩어리라 진하기도 같이
// 새 말풍선: 마지막으로 고른 종류(V.look)를 입혀요. 선 굵기는 페이지 크기에 맞춰요
const lineUnit = pg => Math.max(2, Math.round(pg.w / 300)) / 3;
// 새 말풍선: 기본 생김새 위에 ★ 기본 모양(없으면 마지막에 쓴 설정)을, 그 위에 이번에 견본에서 고른 종류를 입혀요. 글자에 맞춰 크기 자동 조절은 켜져 있어요
function newBubble(pg, d) {
  const unit = p => ({ ...p, bw: Math.round(p.bw * lineUnit(pg) * 2) / 2 }), star = defLook('bubble');
  return { id: uid('e'), type: 'bubble', text: '대사', size: Math.round(pg.w / 26), auto: true, ...unit(PRESETS[0].props), ...(star || lastOf('bubble', pg)), ...(star && V.look ? unit(V.look) : {}), seed: 1 + Math.floor(Math.random() * 99999),
    x: Math.round(d.x), y: Math.round(d.y), w: Math.round(d.w), h: Math.round(d.h), tx: Math.round(d.x + d.w * 0.28), ty: Math.round(d.y + d.h + Math.min(d.h * 0.32, pg.w * 0.08)) };
}
function applyLook(props) {
  V.look = props; const pg = pageOf(), bs = group().filter(isB), un = { ...props, bw: Math.round(props.bw * lineUnit(pg) * 2) / 2 };
  remember({ type: 'bubble', ...un }, Object.keys(un));   // 다음 말풍선도 이 종류로 (★ 기본이 없을 때)
  if (!bs.length) { emit(); return; }
  for (const o of bs) { Object.assign(o, un); syncLook(o); autoFit(o); }
  commit('말풍선 종류');
}
// 한 글자씩 나누기 (8.x): 글자 요소 하나를 글자마다 따로. 보이는 자리·크기·기울기는 그대로, 나눈 것끼리 묶어 둬요
async function splitTextEl() {
  const pg = pageOf(), e = elOf(), ps = glyphPieces(e); if (ps.length < 2) return;
  // 다른 언어 대사가 있는 글자(검수 10): 번역은 글자마다 나눌 수 없어서, 지금 보이는 글자로만 나누고 다른 언어 대사는 빼요. 빠지는 것이 있으면 먼저 물어요
  const gone = Object.keys(e.tr || {}).filter(k => e.tr[k] != null && !(e.trf && k === SRC) && e.tr[k] !== e.text);
  if (gone.length && !await confirmBox('한 글자씩 나누기', `이 글자에는 ${gone.map(nameKo).join(' · ')} 대사가 따로 있어요. 한 글자씩 나누면 지금 보이는 글자('${String(e.text).replace(/\n/g, ' ').slice(0, 20)}')만 나뉘고, 따로 있던 대사는 조각마다 나눌 수 없어서 빠져요. 되돌리기(Ctrl+Z)로 돌아올 수 있어요.`, '나누기')) return;
  if (!pg.els.includes(e)) return;
  const cx = e.x + e.w / 2, cy = e.y + e.h / 2, a = (e.rot || 0) * Math.PI / 180, co = Math.cos(a), si = Math.sin(a), f = e.fx ? -1 : 1, gid = uid('g');
  const { id, name, tr, trb, trs, tv, trf, ...look } = e, ns = ps.map(p => { const L = textLayout(p.e), x = cx + f * p.x * co - p.y * si, y = cy + f * p.x * si + p.y * co;
    const n = JSON.parse(JSON.stringify({ ...look, ...p.e, id: uid('e'), gid, rot: Math.round(((e.rot || 0) + f * p.rot) * 10) / 10, w: L.w, h: L.h, x: x - L.w / 2, y: y - L.h / 2 }));   // 조각마다 따로 (번역 칸 같은 것을 함께 쓰지 않게)
    for (const k of ['tr', 'trb', 'trs', 'tv', 'trf']) delete n[k]; switchEl(n, pg.lv || SRC); return n; });   // 조각은 그 글자가 원문이고, 다른 언어로 보는 중이면 원문을 빌려 보여요
  pg.els.splice(pg.els.indexOf(e), 1, ...ns); setSel(ns.map(n => n.id)); commit('한 글자씩 나누기'); toast(`글자 ${ns.length}개로 나눴어요. 묶음을 풀면(Ctrl+Shift+G) 하나씩 옮길 수 있어요.`);
}
// 글자에 맞추기: 대사가 넉넉히 들어가게 말풍선 크기를 바꿔요 (가운데는 그대로)
let fitG = null;
export function fitText(e, maxW) {   // 이미지 작업실의 말풍선 레이어도 이것으로 맞춰요 (컷 화면이 없을 때는 따로 만든 판으로 재요). maxW: 말풍선이 이 넓이를 넘지 않게 줄을 바꿔요 (대사 한꺼번에 넣기의 좁은 컷)
  const g = ctx || fitG || (fitG = document.createElement('canvas').getContext('2d')); if (!isB(e)) return; const [fw, fh, p] = insetOf(e), size = e.size || 32, lh = size * 1.3, cx = e.x + e.w / 2, cy = e.y + e.h / 2; let w, hh;
  if (e.vert) { const cols = String(e.text || '').split('\n'); w = cols.length * size * 1.25; hh = Math.max(1, ...cols.map(c => [...c].length)) * size * 1.08; }
  else {
    g.font = fontOf(e); let ls = wrapText(g, e, null); const tw = Math.max(1, ...ls.map(t => g.measureText(t).width));
    if (ls.length === 1 && tw > size * 9) { const target = Math.max(size * 6, Math.sqrt(tw * lh * 2.4)); ls = wrapText(g, e, () => target); }
    if (maxW) { const lim = Math.max(size * 2, (maxW - size * 0.6) / (p ? 1.16 : 1.04) * fw); if (Math.max(1, ...ls.map(t => g.measureText(t).width)) > lim) ls = wrapText(g, e, () => lim); }
    w = Math.max(size, ...ls.map(t => g.measureText(t).width)); hh = ls.length * lh;
  }
  const ow = e.w, oh = e.h; e.w = Math.round(Math.max(48, w / fw * (p ? 1.16 : 1.04) + size * 0.6)); e.h = Math.round(Math.max(40, hh / fh * (p ? 1.2 : 1.05) + size * 0.5)); e.x = Math.round(cx - e.w / 2); e.y = Math.round(cy - e.h / 2);
  keepTail(e, ow, oh, cx, cy);
}
// 말풍선 크기가 바뀌어도 꼬리가 말풍선 밖으로 나온 길이는 그대로예요 (8.x keepTail): 커지면 꼬리 끝이 말풍선 안에 묻히지 않고, 작아지면 꼬리가 길게 늘어나지 않게
function keepTail(e, ow, oh, cx, cy) {
  if (e.tx == null || e.ty == null || (ow === e.w && oh === e.h) || !ow || !oh) return;
  const a = (e.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), dx = e.tx - cx, dy = e.ty - cy, vx = dx * c + dy * s, vy = -dx * s + dy * c, L = Math.hypot(vx, vy); if (L < 1) return;   // 말풍선의 돌리기 전 방향으로
  const ux = vx / L, uy = vy / L, R = (w, hh) => 1 / Math.sqrt((ux / (w / 2)) ** 2 + (uy / (hh / 2)) ** 2), R0 = R(ow, oh); if (L <= R0) return;   // 꼬리 끝이 원래 말풍선 안에 있었으면 그대로
  const nl = R(e.w, e.h) + (L - R0), px = ux * nl, py = uy * nl; e.tx = Math.round(cx + px * c - py * s); e.ty = Math.round(cy + px * s + py * c);
}
// 글자에 맞춰 크기 자동 조절(auto): 대사·글자 크기·글꼴·굵게·세로쓰기·모양이 바뀌면 다시 맞춰요(8.x처럼). 손으로 크기를 바꾸면 꺼요
const FIT_KEYS = new Set(['text', 'size', 'font', 'bold', 'vert', 'shape', 'italic', 'lh', 'sp']);
const autoFit = (o, k) => { if (isB(o) && o.auto && (!k || FIT_KEYS.has(k))) pinHidden(o, () => fitText(o)); };   // 다른 언어로 보는 중이면 원문·다른 언어 자리는 제자리에 (검수 22)
// 다른 언어로 보며 손으로 대사를 고치기 시작할 때의 말풍선 상자: 다 쓰고 나서 커진 만큼 그 언어 자리를 잡아요 (검수 22)
const typedFrom = new WeakMap();
const typeStart = e => typedFrom.set(e, [e.x, e.y, e.w, e.h]), typing = e => { if (!typedFrom.has(e)) typeStart(e); typed(e); };
const typedDone = e => { const was = typedFrom.get(e); typedFrom.delete(e); const pg = was && pages().find(p => p.els.includes(e)); return pg ? settleAll(pg, [[e, was]], fitLang) : 0; };
const autoOff = o => { delete o.auto; if (!V.autoSaid) { V.autoSaid = true; toast("말풍선 크기를 직접 바꿔서 '글자에 맞춰 크기 자동 조절'을 껐어요. 다시 켜려면 오른쪽에서 체크해요."); } };
// 그 자리에서 고치기: 말풍선·글자 위에 글 상자를 띄워 바로 써요. 바깥을 누르거나 Esc·Ctrl+Enter로 끝내요
function editInPlace() {
  const e = elOf(); if (!e || !wrap || (e.type !== 'bubble' && e.type !== 'text')) return; if (V.editor) V.editor.blur();
  const before = e.text || '', z = V.zoom, w = Math.max(140, e.w * z), hh = Math.max(64, e.h * z), dark = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); if (!m) return false; const v = parseInt(m[1], 16); return ((v >> 16) * 0.3 + ((v >> 8) & 255) * 0.59 + (v & 255) * 0.11) < 128; };
  const fg = e.color || '#111111', bg = isB(e) && (e.fop ?? 100) > 50 ? (e.fill || '#ffffff') : dark(fg) ? '#ffffff' : '#222222';
  const ta = h('textarea.cut-edit', { 'aria-label': '대사 바로 고치기', value: before, spellcheck: false, style: `left:${V.ox + (e.x + e.w / 2) * z - w / 2}px;top:${V.oy + (e.y + e.h / 2) * z - hh / 2}px;width:${w}px;height:${hh}px;font:${e.bold ? 700 : 400} ${clamp((e.size || 32) * z, 11, 44)}px ${e.font || 'sans-serif'};color:${fg};background:${bg}`,
    oninput: () => { typing(e); e.text = ta.value; autoFit(e); draw(); }, onkeydown: ev => { ev.stopPropagation(); if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))) { ev.preventDefault(); ta.blur(); } },
    onblur: () => { if (V.editor !== ta) return; V.editor = null; ta.remove(); typedDone(e); if ((e.text || '') !== before) commit('대사 고치기'); else emit(); } });
  typeStart(e); V.editor = ta; wrap.append(ta); ta.focus(); ta.select();
}

// 페이지 미리보기: 페이지마다 마지막으로 그린 내용을 기억해 두고, 바뀐 쪽만 0.4초 멈춘 뒤에 다시 그려요 (처음 보는 쪽은 바로)
// 긴 페이지는 윗부분만 보여요 (찌그러지지 않게, 8.x처럼)
const thumbs = new Map();   // 페이지 id → { c: 캔버스, sig: 그린 내용, want: 그려야 할 내용 }
const thumbOf = p => { let t = thumbs.get(p.id); if (!t) { t = { c: h('canvas.cut-thumb'), sig: null }; t.c.width = 96; t.c.height = Math.max(24, Math.min(152, Math.round(96 * p.h / p.w))); thumbs.set(p.id, t); } return t; };
const pageSig = p => JSON.stringify([p.w, p.h, p.bg, p.els]) + p.els.map(e => (e.mediaId && state.bitmaps.has(e.mediaId) ? 1 : 0) + (e.layers || []).filter(L => state.bitmaps.has(L.mediaId)).length).join('');
let thumbT = 0;
function paintThumbs() {
  let first = false, any = false; for (const p of pages()) { const t = thumbs.get(p.id); if (!t) continue; const s = pageSig(p); if (s !== t.sig) { t.want = s; t.p = p; any = true; if (t.sig === null) first = true; } else t.want = null; }
  if (!any || (thumbT && !first)) return; clearTimeout(thumbT);   // 이미 그릴 차례가 잡혀 있으면 그대로 (계속 고쳐도 0.4초마다는 새로 그려져요)
  thumbT = setTimeout(function step() {
    thumbT = 0; const todo = [...thumbs.values()].filter(t => t.want); for (const t of todo.slice(0, 6)) { const p = t.p, c = t.c, hh = Math.max(24, Math.min(152, Math.round(96 * p.h / p.w))); if (c.height !== hh) c.height = hh; const g = c.getContext('2d'); g.setTransform(96 / p.w, 0, 0, 96 / p.w, 0, 0); try { renderPage(g, p); } catch (_) { /* 미리보기만 비어요 */ } t.sig = t.want; t.want = null; }
    if (todo.length > 6) thumbT = setTimeout(step, 16);   // 쪽이 많으면 나눠 그려서 화면이 멈추지 않게
  }, first ? 0 : 400);
}

// ---- 요소 목록 (8.x의 레이어 탭처럼): 끌어서 앞뒤 차례 바꾸기, 이름 바꾸기 ----
// 끌어 온 요소를 놓은 줄의 위(앞)나 아래(뒤)로. 컷을 옮기면 그 컷의 자동 흰칠도 바로 위에 따라가요 (컷 밑에 깔려 가려지지 않게)
function reorder(pg, id, toId, above) {
  const o = pg.els.find(x => x.id === id), t = pg.els.find(x => x.id === toId); if (!o || !t || o === t) return;
  const sel0 = group().includes(o) ? group() : [o], M = pg.els.filter(x => sel0.includes(x) || (x.cz && sel0.some(y => y.id === x.cz))); if (M.includes(t)) return;
  const rest = pg.els.filter(x => !M.includes(x)), i = rest.indexOf(t) + (above ? 1 : 0); rest.splice(i, 0, ...M); pg.els = rest; commit('차례 바꾸기');
}
function dropMark(row, above) { for (const r of document.querySelectorAll('.el-list.els .el-row')) r.style.boxShadow = ''; if (row) row.style.boxShadow = above ? 'inset 0 2px 0 var(--accent, #d3a94e)' : 'inset 0 -2px 0 var(--accent, #d3a94e)'; }
// 이름 바꾸기: 요소 목록에서 두 번 누르기, 우클릭 메뉴, F2. 비우거나 '원래 이름으로'를 누르면 내용으로 지은 이름으로 돌아가요
function renameEl(o) {
  const i = h('input.text.wide', { type: 'text', value: o.name || nameOf(o), 'aria-label': '요소 이름', maxlength: 30, autofocus: true }), done = v => { const n = String(v || '').trim().slice(0, 30); if (n === (o.name || '')) return; if (n) o.name = n; else delete o.name; commit('이름 바꾸기'); };
  const d = dialog({ title: '이름 바꾸기', body: h('div.vid-form', null, i, h('p.panel-note', null, '요소 목록에 이 이름으로 보여요. 비워 두면 내용으로 지은 이름으로 돌아가요.')), buttons: [{ label: '취소' }, ...(o.name ? [{ label: '원래 이름으로', run: () => done('') }] : []), { label: '바꾸기', primary: true, run: () => done(i.value) }] });
  i.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); done(i.value); d.close(); } }); setTimeout(() => { i.focus(); i.select(); }, 20);
}
// 요소 섞는 법 (이미지 작업실 레이어와 같은 것들)
const BLENDS = [['', '보통'], ['multiply', '곱하기 (어둡게)'], ['screen', '스크린 (밝게)'], ['overlay', '오버레이'], ['soft-light', '부드러운 빛'], ['hard-light', '강한 빛'], ['darken', '어둡게만'], ['lighten', '밝게만'], ['color-dodge', '색 닷지'], ['color-burn', '색 번'], ['difference', '차이'], ['hue', '색조만'], ['saturation', '채도만'], ['color', '색만'], ['luminosity', '밝기만']];

// 빠른 단추 줄: 고른 요소에 자주 하는 일 4~5개 (이미지 작업실과 같은 자리)
function quickBar(e) {
  const q = (label, id, title) => { const c = cmd(id); return c ? h('button.qb-item', { title: title || c.title, disabled: !canRun(c), onclick: () => run(id) }, label) : null; };
  const list = e.type === 'panel' ? (e.mediaId ? [q('이미지 작업실에서 고치기', 'ai.cutEdit'), q('배경 지우기', 'ai.bgCut'), q('자동 흰칠', 'cut.censor')] : [q('그림 파일 열어 넣기', 'cut.open')])
    : e.type === 'bubble' ? [q('대사 고치기', 'cut.editText'), q('AI 번역', 'cut.aiText'), q('글자에 맞추기', 'cut.fitText')]
    : e.type === 'text' ? [q('글자 고치기', 'cut.editText'), q('AI 번역', 'cut.aiText'), q('한 글자씩 나누기', 'cut.splitText')] : [];
  return h('div.quickbar', { role: 'toolbar', 'aria-label': '빠른 단추', 'data-lid': e.id }, ...list.filter(Boolean), q('복제', 'cut.dup'), q('지우기', 'cut.delete'));
}
// ---- 화면 ----
export const cutRoom = {
  id: 'cut', title: '컷', icon: 'cut',
  mount(el) {
    const tools = h('div.tools', { role: 'toolbar', 'aria-label': '도구' }), side = h('div.vid-side.docked'), els = h('div.cut-els'), strip = h('div.cut-pages');
    hosts.cutProps = side; hosts.cutEls = els; hosts.n = (hosts.n || 0) + 1;   // 설정은 오른쪽 '속성' 탭에, 요소 목록은 그 아래 늘 보이는 칸에
    cv = h('canvas.viewport', { tabindex: '0', 'aria-label': '페이지' }); ctx = cv.getContext('2d');
    const empty = h('div.empty-room', null, h('h2', null, '페이지를 만들어 시작해요'), h('p', null, '컷을 나눈 페이지를 만들고, 보관함의 그림을 컷 위로 끌어다 놓아요. 그 위에 말풍선과 글자를 얹어요.'),
      h('div.btn-row', null, LAYOUTS.map(([k, t]) => h('button.btn', { onclick: () => { newPage(800, 1280, k); commit('새 페이지'); } }, t))));
    wrap = h('div.viewport-wrap', null, cv, empty, ...makeBars());
    const bar = h('div.optbar.cut-bar', { role: 'toolbar', 'aria-label': '넣기와 보기' });
    el.append(tools, h('div.vid-room', null, bar, h('div.vid-top', null, wrap), strip));
    const ro = new ResizeObserver(() => { if (V.fitted !== (pageOf() || {}).id) fit(); else draw(); }); ro.observe(wrap);
    cv.addEventListener('wheel', e => {
      e.preventDefault(); const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, pg = pageOf(), p = toPage(sx, sy), t = pg && (e.altKey || V.pan) ? (V.pan ? pg.els.find(x => x.id === V.pan) : hit(pg, p)) : null;
      if (t && t.type === 'panel' && t.mediaId) { const T = imgOf(t); T.is = clamp((T.is || 1) * Math.exp(-e.deltaY * 0.0015), 0.05, 8); draw(); clearTimeout(V.wt); V.wt = setTimeout(() => commit('컷 안 그림 크기'), 400); return; }
      if (!(e.ctrlKey || e.metaKey)) { if (e.shiftKey) V.ox -= e.deltaY || e.deltaX; else { V.oy -= e.deltaY; V.ox -= e.deltaX; } draw(); return; }   // 긴 페이지는 휠로 내려요. Ctrl+휠이 확대예요
      const z = clamp(V.zoom * Math.exp(-e.deltaY * 0.0015), 0.02, 16); V.zoom = z; V.ox = sx - p.x * z; V.oy = sy - p.y * z; draw(); tick();
    }, { passive: false });
    cv.addEventListener('pointermove', e => { if (e.buttons || !brushSize()) { if (V.hover) { V.hover = null; draw(); } return; } const r = cv.getBoundingClientRect(); V.hover = toPage(e.clientX - r.left, e.clientY - r.top); if (!V.hoverRaf) V.hoverRaf = requestAnimationFrame(() => { V.hoverRaf = 0; draw(); }); });   // 붓 동그라미는 한 화면에 한 번만 다시 그려요
    cv.addEventListener('pointerleave', () => { if (V.hover) { V.hover = null; draw(); } });
    cv.addEventListener('pointerdown', e => {
      const pg = pageOf(); if (!pg) return; cv.focus();
      const r = cv.getBoundingClientRect(), at = ev => toPage(ev.clientX - r.left, ev.clientY - r.top), p = at(e);
      if (e.button === 1 || V.space) { const ox = V.ox, oy = V.oy; return drag(e, ev => { V.ox = ox + ev.clientX - e.clientX; V.oy = oy + ev.clientY - e.clientY; draw(); }); }
      if (e.button !== 0) return;
      if (V.tool === 'text') { e.preventDefault(); addAt('text', p); return; }   // 위쪽 '글자' 단추와 같아요 (내 기본 모양, 바로 고치기)
      const cvr0 = settings.get('cutCover') || {}, erase = V.tool === 'cover' && !!V.erase, brushCover = V.tool === 'cover' && (cvr0.shape === 'brush' || erase);
      if (V.tool === 'pen' || brushCover) {   // 펜·가리기 붓·지우개: 겹쳐 온 움직임까지 받아 매끈하게. 펜은 필압·빠르기로 굵기가 바뀌고 처음과 끝이 가늘어져요 (8.x처럼)
        const type = brushCover ? 'cover' : 'draw', pen = settings.get('cutPen') || {}, size = brushCover ? (cvr0.size || Math.round(pg.w / 14)) : (pen.size || Math.max(3, Math.round(pg.w / 160))), taper = !brushCover && pen.taper !== false;
        const pts = [[p.x, p.y, ...(taper ? [rd2(penW(e, 0, 16, null) * 0.45)] : [])]]; let last = { x: p.x, y: p.y, t: e.timeStamp, w: taper ? pts[0][2] : 1 };
        V.penLine = { pts, color: erase ? 'rgba(80,190,255,.55)' : brushCover ? 'rgba(255,79,163,.45)' : (pen.color || '#111111'), size };
        return drag(e, ev => { const evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : []; for (const ce of evs.length ? evs : [ev]) { const q = at(ce), d = Math.hypot(q.x - last.x, q.y - last.y); if (d * V.zoom < 1.5) continue;
          if (!taper) { pts.push([q.x, q.y]); last = { ...q }; continue; } let w = penW(ce, d, ce.timeStamp - last.t, last.w); if (pts.length < 6) w *= 0.45 + pts.length * 0.11; const x = last.x * 0.3 + q.x * 0.7, y = last.y * 0.3 + q.y * 0.7; pts.push([x, y, rd2(w)]); last = { x, y, t: ce.timeStamp, w }; } draw(); }, () => {
          if (taper) for (let i = 0; i < Math.min(6, pts.length - 1); i++) { const q = pts[pts.length - 1 - i]; q[2] = rd2(q[2] * (0.35 + i * 0.11)); }   // 끝이 가늘어지게
          V.penLine = null; if (erase) { eraseStroke(pg, pts, size); return; }
          let c2 = elOf(); if (!c2 || c2.type !== type || c2.rot || c2.id !== V.penEl || (brushCover && c2.shape !== 'brush')) c2 = null;
          const k2 = c2 ? (c2.w / (c2.bw0 || c2.w || 1) + c2.h / (c2.bh0 || c2.h || 1)) / 2 : 1, sz = c2 ? (c2.size || size) * k2 : size, f = size / sz;   // 늘려 둔 그림에 이어 그려도 굵기가 그대로, [ ]로 바꾼 굵기는 새 획에만
          if (Math.abs(f - 1) > 0.01) for (const q of pts) q[2] = rd2((q[2] > 0 ? q[2] : 1) * f);
          const old = c2 ? c2.strokes.map(st => st.map(([x, y, ...r]) => [c2.x + x * c2.w / (c2.bw0 || c2.w), c2.y + y * c2.h / (c2.bh0 || c2.h), ...r])) : [], all = [...old, pts], live = all.filter(st => !isErase(st)).flat(), pad = sz * 0.75 * Math.max(1, ...live.map(q => q[2] || 1)) + 2;
          const xs = live.map(q => q[0]), ys = live.map(q => q[1]), x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad, w = Math.max(...xs) + pad - x0, hh = Math.max(...ys) + pad - y0, strokes = all.map(st => st.map(([x, y, ...r]) => [rd1(x - x0), rd1(y - y0), ...r]));
          if (c2) Object.assign(c2, { x: x0, y: y0, w, h: hh, bw0: w, bh0: hh, strokes, size: rd1(sz) });
          else { c2 = brushCover ? { id: uid('e'), type: 'cover', shape: 'brush', kind: cvr0.kind || 'mosaic', str: cvr0.str || 18, soft: cvr0.soft || 0, color: cvr0.color || '#ffffff', size, x: x0, y: y0, w, h: hh, bw0: w, bh0: hh, strokes } : { id: uid('e'), type: 'draw', x: x0, y: y0, w, h: hh, bw0: w, bh0: hh, strokes, color: pen.color || '#111111', size, ...(pen.ol ? { ol: pen.ol, olc: pen.olc || '#ffffff' } : {}) }; pg.els.push(c2); }   // 손그림 테두리도 마지막에 쓴 대로
          V.sel = c2.id; V.more = null; V.penEl = c2.id; commit(brushCover ? '가리기 붓' : '펜으로 그리기');
        });
      }
      if (V.tool === 'slice' && V.curve) { const pts = [[p.x, p.y]]; V.penLine = { pts, color: '#ff4fa3', size: 2 / V.zoom }; return drag(e, ev => { const q = at(ev), l = pts.at(-1); if (Math.hypot(q.x - l[0], q.y - l[1]) > 2 / V.zoom) { pts.push([q.x, q.y]); draw(); } }, () => { V.penLine = null; if (!sliceCurve(pts)) draw(); }); }
      if (V.tool === 'slice') { V.cutLine = { a: p, b: p }; return drag(e, ev => { let q = at(ev); if (ev.shiftKey) { const ang = Math.round(Math.atan2(q.y - p.y, q.x - p.x) / (Math.PI / 12)) * (Math.PI / 12), L = Math.hypot(q.x - p.x, q.y - p.y); q = { x: p.x + Math.cos(ang) * L, y: p.y + Math.sin(ang) * L }; } V.cutLine.b = q; draw(); }, () => { const c = V.cutLine; V.cutLine = null; if (!sliceCut(c.a, c.b)) draw(); }); }
      if (V.tool === 'panel' || V.tool === 'bubble' || V.tool === 'lines' || V.tool === 'cover') {
        const kind = V.tool; V.draft = { x: p.x, y: p.y, w: 0, h: 0 };
        return drag(e, ev => { const q = at(ev); Object.assign(V.draft, { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) }); draw(); }, () => {
          const d = V.draft; V.draft = null; if (d.w < 12 || d.h < 12) { if (kind !== 'bubble') { draw(); return; } const bw = Math.round(pg.w * 0.3), bh = Math.round(bw * 0.58); Object.assign(d, { x: p.x - bw / 2, y: p.y - bh / 2, w: bw, h: bh }); }   // 말풍선은 그냥 눌러도 알맞은 크기로 놓여요
          const cvr = settings.get('cutCover') || {};
          const n = kind === 'cover' ? { id: uid('e'), type: 'cover', x: Math.round(d.x), y: Math.round(d.y), w: Math.round(d.w), h: Math.round(d.h), kind: cvr.kind || 'mosaic', shape: cvr.shape === 'ellipse' ? 'ellipse' : 'rect', str: cvr.str || 18, soft: cvr.soft || 0, color: cvr.color || '#ffffff' } : kind === 'lines' ? { id: uid('e'), type: 'lines', x: Math.round(d.x), y: Math.round(d.y), w: Math.round(d.w), h: Math.round(d.h), color: '#111111', count: 90, hole: 45, thick: 1, seed: 1 + Math.floor(Math.random() * 99999) }
            : kind === 'panel' ? { id: uid('e'), type: 'panel', x: Math.round(d.x), y: Math.round(d.y), w: Math.round(d.w), h: Math.round(d.h), mediaId: null, ix: 0, iy: 0, is: 1, ...panelLook(pg) }
            : newBubble(pg, d);
          pg.els.push(n); V.sel = n.id; V.tool = 'pick'; if (kind === 'cover') V.tool = 'cover';   // 가리기는 이어서 여러 군데 하기 쉬우라고 도구를 그대로 둬요
          commit(kind === 'panel' ? '컷 만들기' : kind === 'lines' ? '집중선 넣기' : kind === 'cover' ? '가리기' : '말풍선 넣기');
          if (kind === 'bubble') editSoon(n.id);   // 말풍선은 놓자마자 그 자리에서 대사를 적어요 (위쪽 단추·Ctrl+B처럼, '대사'가 남은 채 내보내지 않게)
        });
      }
      const cur = elOf(), rr = 7 / V.zoom;
      if (cur && cur.type === 'bubble' && cur.tail && Math.hypot(p.x - cur.tx, p.y - cur.ty) < rr * 1.4) { let mv = false; const held = holdHidden(cur); return drag(e, ev => { const q = at(ev); cur.tx = Math.round(q.x); cur.ty = Math.round(q.y); mv = true; draw(); }, () => { if (mv) { held(); commit('말풍선 꼬리'); } }); }   // 다른 언어로 보는 중이면 그 언어 꼬리만
      const M = multiOf();
      if (M) {   // 둘레 상자: 모서리를 끌면 맞은편 모서리를 두고 함께 커지고, 위 동그라미로 함께 돌아요(Shift는 15도씩). 늘 처음 모습에서 다시 계산해요
        const B = boxOf(M), kn = multiKnob(B), all = movable().map(o => [o, JSON.stringify(o)]), back = () => { for (const [o, j] of all) { const s0 = JSON.parse(j); for (const k of Object.keys(o)) if (!(k in s0)) delete o[k]; Object.assign(o, s0); } };
        if (Math.hypot(p.x - kn.x, p.y - kn.y) < rr * 1.4) { const c = { x: B.x + B.w / 2, y: B.y + B.h / 2 }, a0 = Math.atan2(p.y - c.y, p.x - c.x); let mv = false; return drag(e, ev => { const q = at(ev); let a = (Math.atan2(q.y - c.y, q.x - c.x) - a0) * 180 / Math.PI; if (ev.shiftKey) a = Math.round(a / 15) * 15; back(); for (const [o] of all) turnEl(o, c.x, c.y, a); mv = true; draw(); }, () => mv && commit('여러 개 돌리기')); }
        for (const H of multiHandles(B)) if (Math.abs(p.x - H.x) < rr && Math.abs(p.y - H.y) < rr) { const vx = H.x - H.ax, vy = H.y - H.ay, d2 = Math.max(1e-6, vx * vx + vy * vy); let mv = false; return drag(e, ev => { const q = at(ev), k = clamp(((q.x - H.ax) * vx + (q.y - H.ay) * vy) / d2, 0.03, 40); back(); for (const [o] of all) scaleEl(o, H.ax, H.ay, k); mv = true; draw(); }, () => mv && commit('여러 개 크기 바꾸기')); }
      }
      if (cur && V.pan !== cur.id && !M) {
        const lp = toLocal(cur, p), C = { x: cur.x + cur.w / 2, y: cur.y + cur.h / 2 }, kn = knobOf(cur);
        if (Math.hypot(lp.x - kn.x, lp.y - kn.y) < rr * 1.3) {   // 돌리기 손잡이: Shift는 15도씩, 90도 가까이에서는 딱 맞춰요
          let mv = false; return drag(e, ev => { const q = at(ev); let a = Math.atan2(q.y - C.y, q.x - C.x) * 180 / Math.PI + 90; a = ((a + 180) % 360 + 360) % 360 - 180; if (ev.shiftKey) a = Math.round(a / 15) * 15; else { const n = Math.round(a / 90) * 90; if (Math.abs(a - n) < 3) a = n; } cur.rot = Math.round(a * 10) / 10 || 0; mv = true; draw(); }, () => mv && commit('돌리기'));
        }
        for (const [hx, hy, fx, fy] of handlesOf(cur)) if (Math.abs(lp.x - hx) < rr && Math.abs(lp.y - hy) < rr) {
          const o = { x: cur.x, y: cur.y, w: cur.w, h: cur.h, size: cur.size || 32, rot: cur.rot || 0 }; let mv = false;
          if (cur.type === 'text') {   // 글자는 모서리를 끌면 글자 크기가 바뀌어요 (가운데는 그대로)
            const d0 = Math.hypot(p.x - C.x, p.y - C.y) || 1; return drag(e, ev => { const q = at(ev); cur.size = clamp(Math.round(o.size * Math.hypot(q.x - C.x, q.y - C.y) / d0), 6, 800); draw(); cur.x = Math.round(C.x - cur.w / 2); cur.y = Math.round(C.y - cur.h / 2); mv = true; draw(); }, () => mv && commit('글자 크기'));
          }
          const keep0 = cur.type === 'pic', held = holdHidden(cur);   // 스티커는 비율을 지키고(Shift로 풀기), 그 밖에는 Shift를 누르면 지켜요. 다른 언어로 보는 중이면 그 언어 크기·자리만
          return drag(e, ev => {
            const q = rotPt(at(ev), C.x, C.y, -o.rot); let x0 = o.x, x1 = o.x + o.w, y0 = o.y, y1 = o.y + o.h;
            if (fx === 0) x0 = Math.min(q.x, x1 - 16); else if (fx === 1) x1 = Math.max(q.x, x0 + 16); if (fy === 0) y0 = Math.min(q.y, y1 - 16); else if (fy === 1) y1 = Math.max(q.y, y0 + 16);
            if ((keep0 !== ev.shiftKey) && fx !== 0.5 && fy !== 0.5) { const k = Math.max((x1 - x0) / o.w, (y1 - y0) / o.h), w = o.w * k, hh = o.h * k; if (fx === 0) x0 = x1 - w; else x1 = x0 + w; if (fy === 0) y0 = y1 - hh; else y1 = y0 + hh; }
            const nc = rotPt({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, C.x, C.y, o.rot), w = Math.round(x1 - x0), hh = Math.round(y1 - y0);   // 돌린 요소도 맞은편이 제자리에 있게
            cur.w = w; cur.h = hh; cur.x = Math.round(nc.x - w / 2); cur.y = Math.round(nc.y - hh / 2); mv = true; draw();
          }, () => { if (!mv) return; held(); if (isB(cur) && cur.auto) autoOff(cur); commit('크기 바꾸기'); });
        }
      }
      const t = hit(pg, p);
      if (solo() && !e.altKey && !e.shiftKey) V.more = null;   // 그냥 누르면 다시 묶음째
      if (e.shiftKey && t) {   // 더하거나 빼기
        const ids = new Set(group().map(x => x.id)); if (ids.has(t.id) && ids.size > 1) { ids.delete(t.id); V.sel = [...ids].at(-1); } else { ids.add(t.id); V.sel = t.id; }
        ids.delete(V.sel); V.more = { anchor: V.sel, ids }; emit(); return;
      }
      // 컷 안 그림 옮기기(두 번 눌러 켠 것, 또는 Alt+끌기)는 묶음보다 먼저예요: 흰칠·카메라 틀과 묶인 컷도 그림만 옮겨요
      if (t && t.type === 'panel' && t.mediaId && (e.altKey || V.pan === t.id)) {
        if (V.sel !== t.id && !group().includes(t)) { V.sel = t.id; V.more = null; emit(); }
        const T = imgOf(t), ix = T.ix || 0, iy = T.iy || 0; let mv = false;
        return drag(e, ev => { const q = rotPt({ x: (ev.clientX - e.clientX) / V.zoom, y: (ev.clientY - e.clientY) / V.zoom }, 0, 0, -(t.rot || 0)); T.ix = ix + q.x; T.iy = iy + q.y; mv = true; draw(); }, () => { if (mv) commit('컷 안 그림 옮기기'); else if (e.altKey && t.gid) { V.sel = t.id; V.more = { anchor: t.id, ids: new Set(), solo: true }; emit(); } });   // 돌린 컷도 끄는 쪽으로 움직여요. 끌지 않은 Alt+누르기는 묶음 안의 이 컷 하나만 골라요
      }
      if (e.altKey && t && t.gid && !(solo() && V.sel === t.id)) { V.sel = t.id; V.more = { anchor: t.id, ids: new Set(), solo: true }; emit(); }   // Alt+누르기: 묶음 안의 그것 하나만
      const inGroup = t && group().length > 1 && group().includes(t);
      if (!inGroup && V.sel !== (t ? t.id : null)) { V.sel = t ? t.id : null; emit(); }
      if (!t) { V.draft = { x: p.x, y: p.y, w: 0, h: 0 }; return drag(e, ev => { const q = at(ev); Object.assign(V.draft, { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) }); draw(); }, () => { const d = V.draft; V.draft = null; if (d.w > 4 || d.h > 4) { setSel(inBox(pg, d).map(o => o.id)); emit(); } else draw(); }); }   // 빈 곳을 끌면 걸친 요소를 모두 골라요 (숨긴 것·잠근 것은 빼고)
      if (inGroup) { const g0 = movable().map(x => ({ x, x0: x.x, y0: x.y, tx0: x.tx, ty0: x.ty })); let mv = false; return drag(e, ev => { const dx = Math.round((ev.clientX - e.clientX) / V.zoom), dy = Math.round((ev.clientY - e.clientY) / V.zoom); if (dx || dy) mv = true; for (const o of g0) { o.x.x = o.x0 + dx; o.x.y = o.y0 + dy; if (o.x.type === 'bubble') { o.x.tx = o.tx0 + dx; o.x.ty = o.ty0 + dy; } } draw(); }, () => { if (mv) { moveHere(g0.map(o => o.x), g0[0].x.x - g0[0].x0, g0[0].x.y - g0[0].y0); commit('함께 옮기기'); } else if (V.sel !== t.id) { V.sel = t.id; V.more = null; emit(); } }); }   // 끌지 않고 누르기만 하면 누른 그것을 골라요 (묶음은 그대로 따라와요)
      const x0 = t.x, y0 = t.y, tx0 = t.tx, ty0 = t.ty, fol = pg.els.filter(o => o.cz === t.id).map(o => [o, o.x, o.y]); let mv = false;   // fol: 이 컷의 자동 흰칠 (묶음을 풀었어도 따라가요)
      drag(e, ev => { let dx = Math.round((ev.clientX - e.clientX) / V.zoom), dy = Math.round((ev.clientY - e.clientY) / V.zoom); if (dx || dy) mv = true; if (!ev.altKey && !t.rot) { const q = snapEl(pg, t, x0 + dx, y0 + dy); dx = q.x - x0; dy = q.y - y0; } else V.guides = null; t.x = x0 + dx; t.y = y0 + dy; if (t.type === 'bubble') { t.tx = tx0 + dx; t.ty = ty0 + dy; } for (const [o, ox, oy] of fol) { o.x = ox + dx; o.y = oy + dy; } draw(); }, () => { V.guides = null; if (mv) { moveHere([t], t.x - x0, t.y - y0); commit('옮기기'); } else draw(); });
    });
    cv.addEventListener('dblclick', ev => {   // 두 번 누른 그 요소를 다뤄요 (카메라 틀·흰칠과 묶인 컷도 컷이 골라져요)
      const pg = pageOf(), r = cv.getBoundingClientRect(), t = pg && hit(pg, toPage(ev.clientX - r.left, ev.clientY - r.top)); if (t && V.sel !== t.id) { V.sel = t.id; V.more = null; }
      const e = elOf(); if (!e) return; if (e.type !== 'panel') return editInPlace();
      if (e.mediaId) { V.pan = V.pan === e.id ? null : e.id; emit(); if (V.pan) toast('컷 안의 그림을 끌어 옮기고 휠로 키워요. 끝나면 Esc나 바깥을 눌러요.'); return; }
      const i = h('input', { type: 'file', accept: 'image/*' }); i.onchange = async () => { const f = i.files[0]; if (!f) return; try { const { hasMeta } = await import('../core/files.js'), m = await addMedia(f, null, { meta: await hasMeta(f) }); Object.assign(e, { mediaId: m.id, ix: 0, iy: 0, is: 1 }); ensureBitmap(m.id); commit('컷에 그림 담기'); } catch (_) { toast('그림 파일을 열지 못했어요.', 'err'); } }; i.click();
    });
    cv.addEventListener('contextmenu', e => { e.preventDefault(); const pg = pageOf(); if (!pg) return; const r = cv.getBoundingClientRect(), p = toPage(e.clientX - r.left, e.clientY - r.top), t = hit(pg, p);
      if (t && !group().includes(t)) { V.sel = t.id; V.more = null; V.pan = null; emit(); } else if (!t && elOf()) { V.sel = null; V.more = null; emit(); }   // 누른 요소의 메뉴가 떠요. 빈 곳이면 페이지 메뉴
      if (!t) { showMenu([{ label: '여기에 붙여넣기', keys: 'Ctrl+V', disabled: !clip.length, run: () => run('cut.paste', p) }, '-', { label: '여기에 말풍선 넣기', run: () => addAt('bubble', p) }, { label: '여기에 글자 넣기', run: () => addAt('text', p) }, { label: '여기에 컷 넣기', run: () => addAt('panel', p) }, { label: '그림 파일 열어 여기에 놓기…', run: () => run('cut.open', p) }, { label: '영상 장면으로 보내기…', run: () => run('video.sendCut') }, '-', { label: '모두 고르기', keys: 'Ctrl+A', run: () => run('cut.selectAll') }, { label: V.fitHow === 'width' ? '페이지 전체 보기' : '화면에 맞추기', keys: 'Ctrl+0', run: refit }], e.clientX, e.clientY); return; } const e0 = elOf(), txt = e0.type === 'bubble' || e0.type === 'text'; showMenu([...(txt ? [{ label: '대사 고치기', run: () => editInPlace() }, ...(e0.type === 'text' ? [{ label: '한 글자씩 나누기', disabled: glyphPieces(e0).length < 2, run: () => run('cut.splitText') }] : []), { label: 'AI로 번역·다듬기…', run: () => run('cut.aiText') }] : []), ...(isB(e0) ? [{ label: '글자에 맞추기', run: () => run('cut.fitText') }, { label: '이어 붙이기', disabled: group().filter(isB).length < 2, run: () => run('cut.join') }, { label: '떼어 내기', disabled: !e0.join, run: () => run('cut.unjoin') }, '-'] : []), { label: '맨 앞으로', run: () => run('cut.front') }, { label: '앞으로', run: () => run('cut.forward') }, { label: '뒤로', run: () => run('cut.backward') }, { label: '맨 뒤로', run: () => run('cut.back') }, '-', ...(group().filter(o => !o.cz).length > 1 || e0.gid ? [{ label: '묶기', keys: 'Ctrl+G', disabled: !(group().filter(o => !o.cz).length > 1) || (new Set(group().map(o => o.gid)).size === 1 && !!e0.gid), run: () => run('cut.group') }, { label: '묶음 풀기', keys: 'Ctrl+Shift+G', disabled: !group().some(o => o.gid), run: () => run('cut.ungroup') }, ...(group().filter(o => !o.cz).length > 1 ? [{ label: '한 덩어리로 페이지 가운데로', run: () => run('cut.centerX') }] : []), '-'] : []), { label: '이름 바꾸기…', keys: 'F2', run: () => renameEl(e0) }, { label: '숨기기', run: () => { group().forEach(o => { o.hide = true; }); V.sel = null; commit('숨기기'); } }, { label: '잠그기', run: () => { group().forEach(o => { o.lock = true; }); V.sel = null; commit('잠그기'); } }, '-', { label: '잘라내기', run: () => run('cut.cutEl') }, { label: '복사', run: () => run('cut.copy') }, { label: '복제', run: () => run('cut.dup') }, '-', { label: '영상 장면으로 보내기…', run: () => run('video.sendCut') }, { label: '지우기', run: () => run('cut.delete') }], e.clientX, e.clientY); });
    wrap.addEventListener('dragover', e => e.preventDefault());
    wrap.addEventListener('drop', async e => {
      e.preventDefault(); const pg = pageOf(); if (!pg) return; const r = cv.getBoundingClientRect(), p = toPage(e.clientX - r.left, e.clientY - r.top);
      if (e.dataTransfer.files && e.dataTransfer.files.length) { placeFiles(e.dataTransfer.files, p); return; }   // 컴퓨터의 그림 파일
      const sfx = e.dataTransfer.getData('application/x-potato-sfx'); if (sfx) { const [pk, i] = sfx.split('|'); import('../ui/sfxpanel.js').then(m => m.placeSfx(pk, +i, p)); return; }   // 효과음 패널에서 끌어온 것
      const id = e.dataTransfer.getData('application/x-potato-media'); if (!id) return; let ids = [id]; try { ids = JSON.parse(e.dataTransfer.getData('application/x-potato-medias')) || ids; } catch (_) { /* 한 장만 */ } ids = picOnly(ids); if (!ids.length) { toast('영상·소리 파일은 영상 작업실에서 써요.'); return; }
      ids = await swapEdited(ids.slice(0, 20)); if (!ids) return;
      const over = panelAt(pg, p), shiftK = e.shiftKey, altK = e.altKey; for (const mid of ids.slice(0, 20)) await alphaOf(mid);
      // 그림이 든 컷 위: Shift를 누르고 놓거나 배경이 투명한 그림(누끼)이면 그 컷에 겹쳐요. Alt를 누르고 놓으면 바탕 그림을 바꿔요
      if (over && over.mediaId && !altK && (shiftK || ids.every(mid => (mediaOf(mid) || {}).alpha))) { let n = 0; for (const mid of ids.slice(0, 9)) if (addLayer(over, mid, p)) n++; if (n) { V.sel = over.id; V.more = null; commit('그림 겹치기'); toast(shiftK ? '그 컷 위에 그림을 겹쳤어요. 오른쪽 겹친 그림에서 골라 옮기고 키워요.' : '배경이 투명한 그림이라 그 컷 위에 겹쳤어요. 바탕 그림을 바꾸려면 Alt를 누른 채 놓아요.'); } return; }
      if (over && ids.length === 1 && !shiftK) { await putInPanel(pg, over, ids[0], p, 'base'); V.sel = over.id; V.more = null; commit('컷에 그림 담기'); return; }
      // 빈 곳에 놓으면 그림 비율대로 새 컷이 생겨요 (여러 장이면 아래로 차례로). 투명한 그림은 테두리·바탕 없이
      // 여러 장을 빈 컷 위에 놓으면 그 빈 컷부터 번호 차례대로 채우고, 남는 그림만 아래로 새 컷이 돼요
      const blank = over && !over.mediaId, put = placeMany(pg, ids.slice(0, 20).filter(mediaOf), blank ? null : p, { from: blank ? over : null, fill: blank });
      if (put.filled.length || put.made.length) { setSel([...put.filled, ...put.made].map(n => n.id)); commit(manyLabel(put)); grewSay(put); }
    });

    const update = () => {
      const pg = pageOf(), e = elOf(); if (V.pan && (!e || e.id !== V.pan)) V.pan = null; if (V.lay && !(e && (e.layers || []).some(l => l.id === V.lay))) V.lay = null; loadProjectFonts();
      // 자동 흰칠 뒤에 그림을 옮기거나 키워서 안 찾아본 곳이 컷 안에 들어오면 한 번 알려요 (컷은 주황 점선으로 보여요)
      czAdopt(pg); const said = V.czSaid || (V.czSaid = new Set()), bad = pg ? pg.els.filter(o => { if (!o.cz || o.hide) return false; const P = pg.els.find(x => x.id === o.cz); return P && P.type === 'panel' && !P.hide && czStale(P, o); }).map(o => o.id) : [];   // 흰칠마다 한 번만 (되돌리기를 오가도 또 알리지 않아요)
      if (bad.some(id => !said.has(id))) toast('자동 흰칠 때 안 보이던 곳이 컷 안에 들어왔어요. 주황 점선 컷은 오른쪽에서 자동 흰칠을 다시 해 주세요.'); bad.forEach(id => said.add(id));
      const tb = (label, title, fn, ic, cls = '') => h('button.btn.small' + cls, { title, onclick: fn }, ic ? icon(ic, 14) : null, label);
      bar.hidden = !pg; bar.replaceChildren(
        tb('컷', '화면 가운데에 빈 컷을 넣어요. 보관함 그림을 끌어다 놓으면 그림으로 컷이 생겨요.', () => addAtCenter('panel'), 'cut'),
        tb('컷 나누기', '컷 모양을 골라 이 페이지에 넣거나, 고른 컷을 둘·셋·넷으로 나눠요.', ev => showMenu([{ label: '모양 골라서 나누기… (12가지)', run: templateDialog }, '-', { label: '직선으로 자르기 (비스듬히도)', keys: 'S', run: () => { V.tool = 'slice'; V.curve = false; emit(); } }, { label: '곡선으로 자르기', run: () => { V.tool = 'slice'; V.curve = true; emit(); } }, '-', { head: '고른 컷 나누기' }, ...['cut.splitV', 'cut.splitH', 'cut.split3V', 'cut.split3H', 'cut.split4'].map(id => ({ label: { 'cut.splitV': '좌우 둘로', 'cut.splitH': '위아래 둘로', 'cut.split3V': '좌우 셋으로', 'cut.split3H': '위아래 셋으로', 'cut.split4': '넷으로' }[id], disabled: !(e && e.type === 'panel'), run: () => run(id) }))], ev.clientX, ev.clientY + 14)),
        h('button.btn.small.insert-btn', { 'aria-haspopup': 'menu', title: '말풍선 · 글자 · 효과음 · 도형 · 카메라 틀 · 그림', onclick: ev => { const r = ev.currentTarget.getBoundingClientRect(), at = { clientX: r.left, clientY: r.bottom - 12 };
          showMenu([{ label: '말풍선', keys: 'B', run: () => addAtCenter('bubble') }, { label: '글자', keys: 'T', run: () => addAtCenter('text') }, { label: '효과음…', run: () => (ev => showMenu([{ head: '글자로 만드는 효과음' }, ...SFX_PRESETS.map((sp, i) => ({ label: sp.n, run: () => addSfxText(i) }))], ev.clientX, ev.clientY + 14))(at) }, { label: '도형·집중선·카메라 틀…', run: () => (ev => showMenu([{ head: '도형' }, ...SHAPE_KINDS.map(([k, t]) => ({ label: t, run: () => addShape(k) })), '-', { label: '색 화면 (검정·흰색·원하는 색으로 덮기)', run: () => addShape('screen') }, { label: '그라디언트 화면 (한쪽에서 서서히)', run: () => addShape('grad') }, { label: '집중선 (끌어서 넣기)', keys: 'L', run: () => { V.tool = 'lines'; emit(); } }, '-', { head: '카메라 틀' }, ...FRAME_KINDS.map(([k, t]) => ({ label: t, run: () => addFrame(k) }))], ev.clientX, ev.clientY + 14))(at) }, '-', { label: '그림 파일 열어 놓기…', run: () => run('cut.open') }], r.left, r.bottom + 2, ev.currentTarget); } }, icon('plus', 14), '넣기', icon('chev', 12)),
        langTop(kit()), h('span.grow'),
        h('label.check', { title: '옮길 때 다른 요소와 페이지의 가장자리·가운데에 달라붙어요. Alt를 누르면 잠깐 꺼져요.' }, h('input', { type: 'checkbox', checked: settings.get('cutSnap') !== false, onchange: ev => settings.set('cutSnap', ev.target.checked) }), '자석'),
        h('button.icon-btn', { title: '작게 (Ctrl+−)', 'aria-label': '작게', onclick: () => zoomBy(1 / 1.25) }, '−'), h('button.btn.small.zoom-pct', { title: V.fitHow === 'width' ? '눌러서 페이지 전체 보기 (Ctrl+0)' : '화면에 맞추기 (Ctrl+0). 긴 페이지는 폭에 맞춰요', onclick: refit }, Math.round(V.zoom * 100) + '%'), h('button.icon-btn', { title: '크게 (Ctrl++)', 'aria-label': '크게', onclick: () => zoomBy(1.25) }, '+'),
        tb('내보내기', 'PNG·JPG·WebP로, 2배로, 긴 페이지는 세로로 잘라서 저장해요.', exportDialog, 'export', '.primary'));
      const qOld = wrap.querySelector('.quickbar'), qNew = pg && e && V.tool === 'pick' && !wrap.querySelector('textarea.cut-edit') ? quickBar(e) : null;   // 고른 것 바로 쓰는 단추 (같은 요소면 단추만 바꿔요)
      if (qOld && qNew && qOld.dataset.lid === qNew.dataset.lid) qOld.replaceChildren(...qNew.childNodes); else { if (qOld) qOld.remove(); if (qNew) wrap.append(qNew); }
      tools.replaceChildren(...TOOLS.map(([id, title, key, ic]) => h('button.tool' + (V.tool === id ? '.on' : ''), { title: `${title} (${key})`, 'aria-label': title, 'aria-pressed': String(V.tool === id), onclick: () => { V.tool = id; V.erase = false; emit(); } }, icon(ic, 18))));
      empty.hidden = !!pg; cv.hidden = !pg;
      // 숫자 칸: 적거나 화살표 키로 바꾸는 동안 바로 그려 보여 주고, 멈추거나 칸을 떠나면 한 번 기록해요 (lim.set: 값을 넣는 방법이 따로 있을 때)
      // 여럿을 골랐으면 같은 종류에 함께 넣어요(잠근 것은 빼고). 값이 서로 다르면 칸을 비워 '여러 값'으로 알려요. 바꾼 값은 다음에 만들 것에도 기억해요
      const peers = (o = e) => (e && o === e ? group().filter(x => x.type === e.type && (x === e || !x.lock)) : [o]);
      const mixed = (k, o = e, def) => { const ps = peers(o), v0 = JSON.stringify(ps[0] ? ps[0][k] ?? def : def); return ps.some(x => JSON.stringify(x[k] ?? def) !== v0); };
      const setAll = (k, v, o = e) => { for (const x of peers(o)) { const held = holdHidden(x); x[k] = v; syncLook(x); autoFit(x, k); held(); } if (o === e) remember(e, [k]); };   // 다른 언어로 보는 중이면 그 언어 크기·자리만
      const r2 = v => Math.round(v * 100) / 100, put = (o, k, v, lim, label) => { v = clamp(v, lim.min ?? -1e6, lim.max ?? 1e6); later(label); if (lim.set) lim.set(v); else { setAll(k, v / (lim.view || 1), o); if (k === 'w' || k === 'h') peers(o).forEach(x => { if (isB(x) && x.auto) autoOff(x); }); } draw(); };
      const shown = (o, k, lim) => (!lim.set && mixed(k, o, lim.def ?? 0) ? '' : r2((o[k] ?? lim.def ?? 0) * (lim.view || 1)));
      const num = (label, k, o = e, step = 1, lim = {}) => { const v0 = shown(o, k, lim), i = h('input.num', { type: 'number', value: v0, placeholder: v0 === '' ? '여러 값' : null, step, min: lim.min, max: lim.max, 'aria-label': lim.aria || label, oninput: () => { const v = parseFloat(i.value); if (!isNaN(v)) put(o, k, v, lim, label); }, onblur: () => { flush(); i.value = shown(o, k, lim); } }); return h('label.field', null, h('span.field-name.w', null, label), i); };
      // 눈으로 맞추는 값(보정·톤·효과선·후광 등): 막대를 끄는 동안은 그리기만 하고 손을 떼면 한 번 기록해요. 옆 칸에 숫자로 적어도 돼요
      const rng = (label, k, o, lim) => { const step = lim.step || 1, cur = (o[k] ?? lim.def ?? 0) * (lim.view || 1), v0 = shown(o, k, lim);
        const r = h('input.range', { type: 'range', min: lim.min, max: lim.max, step, value: cur, style: 'width:0', 'aria-label': (lim.aria || label) + ' 막대', oninput: () => { put(o, k, +r.value, lim, label); n.value = r2(+r.value); }, onchange: flush });
        const n = h('input.num', { type: 'number', min: lim.min, max: lim.max, step, value: v0, placeholder: v0 === '' ? '여러 값' : null, 'aria-label': lim.aria || label, style: 'width:54px;flex:none', oninput: () => { const v = parseFloat(n.value); if (!isNaN(v)) { put(o, k, v, lim, label); r.value = v; } }, onblur: () => { flush(); n.value = shown(o, k, lim); } });
        return h('label.field', null, h('span.field-name.w', { style: 'min-width:62px' }, label), r, n); };   // 막대 시작이 줄마다 가지런하게
      // 접는 칸: 직접 열고 닫은 것은 기억해요 (값을 바꿔 다시 그려도 닫히지 않게)
      const fold = (name, cond, ...kids) => { const key = (e ? e.type : '') + ':' + name, d = h('details.sec-fold', { open: V.folds[key] ?? cond }, h('summary', { onclick: () => { V.folds[key] = !d.open; } }, name), ...kids); return d; };
      // X·Y 칸: 끌어 옮길 때처럼 묶음과 말풍선 꼬리, 그 컷의 자동 흰칠이 함께 움직여요
      const moveTo = ax => v => { const list = movable().includes(e) ? movable() : [e], d = Math.round(v) - e[ax]; for (const o of list) shift(o, ax === 'x' ? d : 0, ax === 'y' ? d : 0); moveHere(list, ax === 'x' ? d : 0, ax === 'y' ? d : 0); };
      const sel = (label, k, opts, def) => { const m = mixed(k, e, def); return h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: ev => { setAll(k, ev.target.value); commit(label); } }, [m ? h('option', { value: '', selected: true, disabled: true }, '여러 가지') : null, ...opts.map(([v, t]) => h('option', { value: v, selected: !m && (e[k] || def) === v }, t))])); };
      const chk = (label, k, title) => { const i = h('input', { type: 'checkbox', checked: !!e[k], onchange: ev => { setAll(k, ev.target.checked); commit(label); } }); if (mixed(k, e, false) && peers().some(x => !!x[k] !== !!e[k])) i.indeterminate = true; return h('label.check', { title }, i, label); };
      const col = (label, k, def) => h('label.field', { title: mixed(k, e, def) ? '고른 것들의 색이 서로 달라요. 바꾸면 모두 이 색이 돼요.' : null }, h('span.field-name.w', null, label), h('input', { type: 'color', value: e[k] || def, 'aria-label': label, onchange: ev => { setAll(k, ev.target.value); commit(label); } }));
      const textBox = () => [langNote(kit(), e), h('label.stack', null, h('span.field-name', null, '대사'), h('textarea.text.area', { rows: 4, 'aria-label': '대사', value: e.text || '', onfocus: () => typeStart(e), oninput: ev => { typing(e); e.text = ev.target.value; autoFit(e); draw(); }, onchange: () => { typedDone(e); commit('대사 고치기'); } })),
        h('div.field-row', null, num('크기', 'size'), h('label.field', null, h('span.field-name.w', null, '글꼴'), h('select.text', { 'aria-label': '글꼴', onchange: ev => { if (ev.target.value === '\u0000load') { ev.target.value = e.font || ''; loadLocalFonts(); return; } if (ev.target.value === '\u0000file') { ev.target.value = e.font || ''; addFontFile(fam => { setAll('font', fam); commit('글꼴'); }); return; } if (ev.target.value === STORE_OPT) { ev.target.value = e.font || ''; openFontStore(fam => { setAll('font', fam); commit('글꼴'); }); return; } setAll('font', ev.target.value); commit('글꼴'); } }, [...(mixed('font', e, '') ? [h('option', { value: '\u0000mix', selected: true, disabled: true }, '여러 가지')] : []), ...FONTS.map(([v, t]) => h('option', { value: v, selected: !mixed('font', e, '') && (e.font || '') === v }, t)), ...((state.project.fonts || []).length ? [h('optgroup', { label: '이 작업에 넣은 글꼴' }, state.project.fonts.map(f => h('option', { value: `"${f.name}"`, selected: e.font === `"${f.name}"` }, f.name)))] : []), ...myFontGroups(e.font), ...(e.font && !FONTS.some(f => f[0] === e.font) && !isMyFont(e.font) && !localFonts().some(n => `"${n}"` === e.font) && !(state.project.fonts || []).some(f => `"${f.name}"` === e.font) ? [h('option', { value: e.font, selected: true }, e.font.replace(/"/g, '').split(',')[0])] : []), ...(localFonts().length ? [h('optgroup', { label: '내 컴퓨터 글꼴' }, localFonts().map(n => h('option', { value: `"${n}"`, selected: e.font === `"${n}"` }, n)))] : []), storeOption(), h('option', { value: '\u0000file' }, '글꼴 파일 넣기… (TTF·OTF·WOFF)'), h('option', { value: '\u0000load' }, localFonts().length ? '컴퓨터 글꼴 다시 불러오기…' : '내 컴퓨터 글꼴 불러오기…')]))),
        h('div.field-row', null, col('글자색', 'color', '#111111'), chk('굵게', 'bold')), chk('세로쓰기', 'vert')];
      const gallery = () => h('div.bub-grid', { role: 'group', 'aria-label': '말풍선 종류' }, PRESETS.map((pr, i) => {
        const c = swatch('bub' + i, 112, 80, g2 => { g2.scale(0.5, 0.5); const d = { x: 22, y: 12, w: 180, h: 104, seed: 12, tx: 58, ty: 152, ...pr.props, bw: pr.props.bw * 1.4 }; drawBubbles(g2, [d]);
          g2.fillStyle = d.color; g2.font = '700 38px sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('가', 112, 66); });
        return h('button.bub-pre' + ((V.look || PRESETS[0].props) === pr.props ? '.on' : ''), { title: pr.name, 'aria-label': pr.name + ' 말풍선', onclick: () => applyLook(pr.props) }, c);
      }));
      // 여럿을 골랐을 때 맨 위 줄: 몇 개인지, 묶기·묶음 풀기, 한 덩어리로 가운데로 (8.x처럼)
      const multiSec = () => { const gs = e ? group().filter(o => !o.cz) : []; if (gs.length < 2) return []; const gids = new Set(gs.map(o => o.gid).filter(Boolean)), one = gids.size === 1 && gs.every(o => o.gid);
        return [h('h3.sec', null, one ? `묶음 · ${gs.length}개` : `${gs.length}개 선택됨`), h('div.btn-row', null, one ? null : h('button.btn.small', { title: '묶은 것은 하나를 눌러도 함께 골라지고 함께 움직여요 (Ctrl+G)', onclick: () => run('cut.group') }, '묶기'), gids.size ? h('button.btn.small', { title: 'Ctrl+Shift+G', onclick: () => run('cut.ungroup') }, '묶음 풀기') : null, h('button.btn.small', { title: '고른 것들의 자리는 그대로 두고 통째로 페이지 가로 가운데로 옮겨요', onclick: () => run('cut.centerX') }, '한 덩어리로 페이지 가운데로')),
          h('p.panel-note', null, '둘레 상자의 모서리를 끌면 함께 커지고, 위 동그라미로 함께 돌려요(Shift는 15°씩). ' + (peers().length > 1 ? `아래 설정은 고른 ${TYPE_NAME[e.type]} ${peers().length}개에 함께 들어가요.` : `아래 설정은 마지막에 누른 ${TYPE_NAME[e.type]}에만 들어가요.`) + (one ? ' 묶음 안의 하나만 다루려면 Alt를 누른 채 눌러요.' : ''))]; };
      const toolSec = () => {
        if (V.tool === 'cover') { const c = { kind: 'mosaic', shape: 'rect', str: 18, soft: 0, size: Math.round(pg.w / 14), color: '#ffffff', ...(settings.get('cutCover') || {}) }, set = (k, v) => { settings.set('cutCover', { ...c, [k]: v }); emit(); }, pick = (label, k, opts) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: ev => set(k, ev.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: c[k] === v }, t)))), nm = (label, k, min, max) => h('label.field', null, h('span.field-name.w', null, label), h('input.num', { type: 'number', min, max, value: c[k], 'aria-label': label, onchange: ev => set(k, clamp(parseFloat(ev.target.value) || 0, min, max)) }));
          const mode = h('div.btn-row', { role: 'radiogroup', 'aria-label': '칠하기·지우개' }, h('button.btn.small' + (V.erase ? '' : '.primary'), { title: '가리기를 칠해요 (B)', 'aria-pressed': String(!V.erase), onclick: () => { V.erase = false; emit(); } }, '칠하기 (B)'), h('button.btn.small' + (V.erase ? '.primary' : ''), { title: '지나간 곳의 가리기와 자동 흰칠을 덜어 내요 (E)', 'aria-pressed': String(!!V.erase), onclick: () => { V.erase = true; emit(); } }, '지우개 (E)'));
          if (V.erase) return [h('h3.sec', null, '가리기 지우개'), mode, nm('지우개 굵기', 'size', 4, 600), h('p.panel-note', null, '넘쳐 칠한 곳을 그으면 그 자리의 가리기(붓·네모·타원)와 자동 흰칠이 덜어져요. [ ]로 굵기를 바꾸고, 한 번 그은 것은 Ctrl+Z로 되돌려요. B를 누르면 다시 칠해요.')];
          return [h('h3.sec', null, '가리기 도구'), mode, h('div.field-row', null, pick('가리는 법', 'kind', [['mosaic', '모자이크'], ['blur', '흐리게'], ['white', '흰칠 (색)']]), pick('가릴 모양', 'shape', [['rect', '네모'], ['ellipse', '타원'], ['brush', '붓으로 칠하기']])),
            h('div.field-row', null, c.kind === 'white' ? h('label.field', null, h('span.field-name.w', null, '색'), h('input', { type: 'color', value: c.color, 'aria-label': '가리는 색', onchange: ev => set('color', ev.target.value) })) : nm('세기', 'str', 4, 120), nm('부드럽게', 'soft', 0, 60)), c.shape === 'brush' ? nm('붓 굵기', 'size', 4, 600) : null,
            h('p.panel-note', null, c.shape === 'brush' ? '그림 위를 칠하면 칠한 자리가 가려져요. 이어서 칠하면 한 가리기에 모여요. [ ]로 붓 크기를, E로 지우개를 써요.' : '그림 위를 끌면 그 네모(타원)만큼 가려져요. 넘친 곳은 E(지우개)로 덜어 내요.')].filter(Boolean); }
        if (V.tool === 'pen') { const c = { color: '#111111', size: Math.max(3, Math.round(pg.w / 160)), ...(settings.get('cutPen') || {}) };
          return [h('h3.sec', null, '펜'), h('div.field-row', null, h('label.field', null, h('span.field-name.w', null, '색'), h('input', { type: 'color', value: c.color, 'aria-label': '펜 색', onchange: ev => { settings.set('cutPen', { ...c, color: ev.target.value }); emit(); } })), h('label.field', null, h('span.field-name.w', null, '굵기'), h('input.num', { type: 'number', min: 1, max: 200, value: c.size, 'aria-label': '펜 굵기', onchange: ev => { settings.set('cutPen', { ...c, size: clamp(parseFloat(ev.target.value) || 6, 1, 200) }); emit(); } }))),
            h('label.check', { title: '타블렛은 누르는 힘으로, 마우스는 빠르기로 굵기가 바뀌고 획의 처음과 끝이 가늘어져요. 끄면 고른 굵기로 그어요.' }, h('input', { type: 'checkbox', checked: c.taper !== false, onchange: ev => { settings.set('cutPen', { ...c, taper: ev.target.checked }); emit(); } }), '필압·빠르기로 굵기 바꾸기 (끝이 가늘어져요)'), h('p.panel-note', null, '[ ]로 굵기를 바꿔요. 한 획씩 Ctrl+Z로 되돌려요.')]; }
        if (V.tool === 'slice') return [h('h3.sec', null, '선으로 자르기'), h('div.btn-row', { role: 'radiogroup' }, h('button.btn.small' + (V.curve ? '' : '.primary'), { onclick: () => { V.curve = false; emit(); } }, '직선으로'), h('button.btn.small' + (V.curve ? '.primary' : ''), { onclick: () => { V.curve = true; emit(); } }, '곡선으로')), h('p.panel-note', null, V.curve ? '컷을 가로질러 구불구불 그으면 그 선을 따라 나뉘어요.' : '컷을 가로질러 끌면 그 직선으로 나뉘어요. Shift는 15도씩.')];
        return [];
      };
      // 요소 목록: 위가 앞. 끌어서 차례 바꾸기, 이름 두 번 눌러 바꾸기, 보이기·잠그기 (페이지 칸과 요소 칸 맨 아래 접는 칸에 같은 것)
      const elList = () => pg.els.length ? h('div.el-list.els', { role: 'list', title: '위가 앞이에요. 줄을 끌어 앞뒤 차례를 바꾸고, 이름을 두 번 누르면 이름을 바꿔요.' }, [...pg.els].reverse().map(o => h('div.el-row' + (o.hide ? '.off' : ''), { role: 'listitem', draggable: 'true', 'data-id': o.id, ondragstart: ev => { V.dragEl = o.id; ev.dataTransfer.effectAllowed = 'move'; try { ev.dataTransfer.setData('application/x-potato-el', o.id); } catch (_) { /* 표시만 */ } }, ondragend: () => { V.dragEl = null; dropMark(null); },
          ondragover: ev => { if (!V.dragEl) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; const r = ev.currentTarget.getBoundingClientRect(); dropMark(ev.currentTarget, ev.clientY < r.top + r.height / 2); }, ondrop: ev => { if (!V.dragEl) return; ev.preventDefault(); const r = ev.currentTarget.getBoundingClientRect(), id = V.dragEl; V.dragEl = null; dropMark(null); reorder(pg, id, o.id, ev.clientY < r.top + r.height / 2); } },
          h('button.icon-btn' + (o.hide ? '' : '.on'), { title: o.hide ? '보이기' : '숨기기', 'aria-label': `${nameOf(o)} ${o.hide ? '보이기' : '숨기기'}`, 'aria-pressed': String(!o.hide), onclick: () => { o.hide = !o.hide; if (!o.hide) delete o.hide; commit(o.hide ? '숨기기' : '보이기'); } }, icon('eye')),
          h('button.el-name' + (group().includes(o) ? '.on' : ''), { title: '눌러서 고르기, 두 번 눌러 이름 바꾸기, 우클릭하면 더 많이', onclick: ev => { clearTimeout(V.nameT); if (ev.detail >= 2) { renameEl(o); return; } V.nameT = setTimeout(() => { V.sel = o.id; V.more = null; V.pan = null; reveal([o]); emit(); }, ev.detail ? 220 : 0); },   // 두 번 누르기를 기다렸다가 골라요 (고르면 오른쪽 칸이 바뀌어서)
            oncontextmenu: ev => { ev.preventDefault(); const lock = () => { o.lock = !o.lock; if (!o.lock) delete o.lock; commit(o.lock ? '잠그기' : '잠금 풀기'); };
              showMenu([{ label: '이름 바꾸기…', keys: 'F2', run: () => renameEl(o) }, { label: o.hide ? '보이기' : '숨기기', run: () => { o.hide = !o.hide; if (!o.hide) delete o.hide; commit(o.hide ? '숨기기' : '보이기'); } }, { label: o.lock ? '잠금 풀기' : '잠그기', run: lock }, '-', { label: '맨 앞으로', run: () => reorder(pg, o.id, pg.els.at(-1).id, true) }, { label: '맨 뒤로', run: () => reorder(pg, o.id, pg.els[0].id, false) }], ev.clientX, ev.clientY); } }, h('small', null, TYPE_NAME[o.type] || ''), nameOf(o)),
          h('button.icon-btn' + (o.lock ? '.on' : ''), { title: o.lock ? '잠금 풀기' : '잠그기 (그림판에서 눌러도 안 골라져요)', 'aria-label': `${nameOf(o)} ${o.lock ? '잠금 풀기' : '잠그기'}`, 'aria-pressed': String(!!o.lock), onclick: () => { o.lock = !o.lock; if (!o.lock) delete o.lock; commit(o.lock ? '잠그기' : '잠금 풀기'); } }, icon('lock'))))) : h('p.panel-note', null, '아직 요소가 없어요.');
      // 오른쪽 칸은 바뀔 때마다 새로 그려요. 그때 쓰던 칸(숫자·글·고르는 칸)의 초점과 적던 글, 스크롤 자리를 그대로 이어 줘요
      const ae = document.activeElement, kl = ae && side.contains(ae) && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName) && !/^(checkbox|radio|color|button|file)$/.test(ae.type) && ae.getAttribute('aria-label'), twins = () => [...side.querySelectorAll(ae.tagName)].filter(x => x.getAttribute('aria-label') === kl);
      if (down && side.contains(down) && side.childNodes.length) { V.sideStale = true; strip.hidden = !pages().length; paintThumbs(); if (pg && V.fitted !== pg.id) fit(); else draw(); return; }   // 누르는 중이면 오른쪽 칸은 손을 뗀 뒤에
      const lst0 = els.querySelector('.el-list.els'), lsTop = lst0 ? lst0.scrollTop : 0;
      const keep = kl ? { i: twins().indexOf(ae), v: ae.value, same: side.dataset.for === String(e ? e.id : ''), sel: (() => { try { return [ae.selectionStart, ae.selectionEnd]; } catch (_) { return null; } })() } : null, top0 = side.scrollTop;
      side.replaceChildren(...(!pg ? [h('p.empty', null, '페이지를 만들면 설정이 여기 보여요.')] : !e ? [
        ...toolSec(),
        h('h3.sec', null, '페이지'),
        h('label.field', null, h('span.field-name.w', null, '이름'), h('input.text', { type: 'text', value: pg.name, 'aria-label': '페이지 이름', onchange: ev => { pg.name = ev.target.value.trim() || pg.name; commit('페이지 이름'); } })),
        h('label.field', null, h('span.field-name.w', null, '크기'), h('select.text', { 'aria-label': '페이지 크기', onchange: ev => { const s = SIZES[+ev.target.value]; if (s) { pg.w = s[0]; pg.h = s[1]; V.fitted = null; commit('페이지 크기'); } } }, [h('option', { value: -1, selected: true }, `${pg.w} × ${pg.h}`), ...SIZES.map(([, , t], i) => h('option', { value: i }, t))])),
        h('div.field-row', null, num('폭', 'w', pg, 10, { min: 64, max: 8000 }), num('높이', 'h', pg, 10, { min: 64, max: 60000 })),
        h('label.field', null, h('span.field-name.w', null, '바탕'), h('input', { type: 'color', value: pg.bg || '#ffffff', 'aria-label': '바탕색', onchange: ev => { pg.bg = ev.target.value; commit('바탕색'); } })),
        h('div.btn-row', null, h('button.btn.small', { title: '웹툰처럼 아래로 이어 그릴 때 써요', onclick: () => { pg.h += 1000; commit('아래로 늘리기'); } }, '아래로 1000px 늘리기'), h('button.btn.small', { title: '맨 아래 요소 바로 밑까지만 남겨요', disabled: !pg.els.length, onclick: () => { pg.h = Math.max(64, Math.round(contentBottom(pg) + Math.min(pg.w, 1600) * 0.04)); V.fitted = null; commit('내용 끝에 맞춰 줄이기'); } }, '내용 끝에 맞춰 줄이기')),
        h('div.btn-row', null, h('button.btn.small', { onclick: stackDialog }, '세로로 자동 배치…'), h('button.btn.small', { onclick: () => run('cut.auto'), disabled: !picked.size, title: '보관함에서 고른 그림으로 이 페이지의 빈 컷을 번호 차례대로 채워요. 빈 컷이 없거나 모자라면 남는 그림 수만큼 컷을 나눈 새 페이지를 만들어요' }, '고른 그림으로 컷 채우기')),
        h('label.field', { title: '선으로 자르거나 컷을 나눌 때 컷 사이를 띄우는 너비예요' }, h('span.field-name.w', null, '컷 사이 간격'), h('input.num', { type: 'number', min: 0, max: 400, value: settings.get('cutGap') ?? 12, 'aria-label': '컷 사이 간격', onchange: ev => settings.set('cutGap', clamp(parseFloat(ev.target.value) || 0, 0, 400)) })),
        h('h3.sec', null, '내보내기와 번역'),
        h('div.btn-row', null, h('button.btn.small', { onclick: exportDialog }, '내보내기…'), h('button.btn.small', { onclick: () => run('cut.export') }, '이 페이지 PNG'), h('button.btn.small', { onclick: () => run('cut.exportAll') }, '모든 페이지 저장')),
        h('div.btn-row', null, h('button.btn.small', { title: '적어 둔 대사를 줄마다 말풍선으로 한 번에 만들어요', onclick: scriptDialog }, '대사 한꺼번에 넣기…'), h('button.btn.small', { onclick: () => run('cut.translate') }, '대사 번역…'), h('button.btn.small', { onclick: () => run('cut.sfx') }, '효과음 넣기')),
        ...langRow(kit()), overBtns(pg) || '',
        h('h3.sec', null, '새 말풍선 종류'), gallery(),
        h('p.panel-note', null, '종류를 고른 뒤 말풍선 도구(B)로 끌거나 눌러서 놓아요. 요소를 누르면 그 요소의 설정이 보여요. 보관함 그림은 페이지 아무 데나 끌어다 놓으면 컷이 되고, 컷 위에 놓으면 그 컷에 담겨요. 보관함에서 두 번 눌러도 돼요.'),
      ] : [
        ...multiSec(),
        h('h3.sec', null, TYPE_NAME[e.type] + (peers().length > 1 ? ` ${peers().length}개` : '')),
        ...(e.type === 'panel' ? [h('div.field-row', null, num('테두리', 'bw', e, 1, { min: 0, max: 80 }), col('테두리색', 'bc', '#111111')),
          h('div.field-row', null, num('모서리', 'br', e, 2, { min: 0, max: 2000 }), h('span')),
          h('label.field', { title: '그림이 비치거나 모자란 곳, 그림의 투명한 곳에 깔리는 바탕이에요. 배경을 지운 그림은 비우기로 두면 뒤가 비쳐요.' }, h('span.field-name.w', null, '그림 뒤'), h('select.text', { 'aria-label': '그림 뒤 바탕', onchange: ev => { const v = ev.target.value; setAll('bgc', v === 'color' ? '#ffffff' : v); commit('그림 뒤 바탕'); } }, [mixed('bgc', e, '') ? h('option', { value: '', selected: true, disabled: true }, '여러 가지') : null, ...[['', '기본 (흰색)'], ['none', '비우기 (투명)'], ['color', '색 칠하기']].map(([v, t]) => h('option', { value: v, selected: !mixed('bgc', e, '') && (e.bgc ? (e.bgc === 'none' ? 'none' : 'color') : '') === v }, t))]),
            e.bgc && e.bgc !== 'none' ? h('input', { type: 'color', value: e.bgc, 'aria-label': '바탕색', onchange: ev => { setAll('bgc', ev.target.value); commit('바탕색'); } }) : null),
          h('h3.sec', null, '컷 안의 그림'),
          ...(() => { const T = imgOf(e), Tm = mediaOf(T.mediaId), lay = T !== e, setT = (k, v, label) => { T[k] = v; commit(label); };
            return [
              (e.layers || []).length ? h('div.el-list', { role: 'list', 'aria-label': '겹친 그림' }, [...e.layers].reverse().map(L => h('div.el-row' + (L.hide ? '.off' : ''), { role: 'listitem' },
                h('button.icon-btn' + (L.hide ? '' : '.on'), { title: L.hide ? '보이기' : '숨기기', 'aria-label': '겹친 그림 ' + (L.hide ? '보이기' : '숨기기'), onclick: () => { L.hide = !L.hide; if (!L.hide) delete L.hide; commit(L.hide ? '숨기기' : '보이기'); } }, icon('eye')),
                h('button.el-name' + (V.lay === L.id ? '.on' : ''), { title: '눌러서 이 그림을 다뤄요', onclick: () => { V.lay = L.id; emit(); } }, h('small', null, '겹침'), ((mediaOf(L.mediaId) || {}).name || '그림')),
                h('button.icon-btn', { title: '이 그림 빼기', 'aria-label': '겹친 그림 빼기', onclick: () => { e.layers = e.layers.filter(x => x !== L); if (!e.layers.length) delete e.layers; if (V.lay === L.id) V.lay = null; commit('겹친 그림 빼기'); } }, icon('close')))).concat([h('div.el-row', { role: 'listitem' }, h('span'), h('button.el-name' + (lay ? '' : '.on'), { title: '눌러서 바탕 그림을 다뤄요', onclick: () => { V.lay = null; emit(); } }, h('small', null, '바탕'), ((mediaOf(e.mediaId) || {}).name || '그림')), h('span'))])) : null,
              h('div.btn-row', null, h('button.btn.small', { disabled: !T.mediaId, title: '컷을 빈틈없이 채워요', onclick: () => { Object.assign(T, { ix: 0, iy: 0, is: 1 }); commit('꽉 채우기'); } }, '꽉 채우기'), h('button.btn.small', { disabled: !T.mediaId, title: '그림 전체가 컷 안에 보이게 줄여요', onclick: () => { if (!Tm) return; Object.assign(T, { ix: 0, iy: 0, is: Math.min(e.w / Tm.w, e.h / Tm.h) / Math.max(e.w / Tm.w, e.h / Tm.h) }); commit('전체 보이기'); } }, '전체 보이기'), !lay && h('button.btn.small', { disabled: !e.mediaId, title: '컷을 그림 비율에 맞춰요 (폭은 그대로)', onclick: () => { if (!Tm) return; e.h = Math.round(e.w * Tm.h / Tm.w); Object.assign(e, { ix: 0, iy: 0, is: 1 }); commit('그림 비율로'); } }, '그림 비율로')),
              T.mediaId && rng('확대 %', 'is', T, { min: 5, max: 800, step: 5, def: 1, view: 100, aria: '확대' }),
              T.mediaId && rng('그림 회전', 'ir', T, { min: -180, max: 180 }),
              T.mediaId && rng('진하기 %', 'io', T, { min: 0, max: 100, step: 5, def: 1, view: 100, aria: '그림 진하기' }),
              T.mediaId && h('label.check', null, h('input', { type: 'checkbox', checked: !!T.ifx, onchange: ev => setT('ifx', ev.target.checked, '좌우 뒤집기') }), '좌우 뒤집기'),
              h('div.btn-row', null, h('button.btn.small', { disabled: !e.mediaId || !picked.size, title: '보관함에서 고른 그림을 이 컷 위에 겹쳐요. 그림을 Shift를 누른 채 컷에 끌어다 놓아도 돼요.', onclick: async () => { const ids = await swapEdited(pics().slice(0, 9)); if (!ids) return; let n = 0; for (const id of ids) if (addLayer(e, id)) n++; if (n) commit('그림 겹치기'); } }, '고른 그림 겹치기')),
            ].filter(Boolean); })(),
          h('div.btn-row', null, h('button.btn.small' + (V.pan === e.id ? '.primary' : ''), { disabled: !e.mediaId, title: '켜 두면 컷 안의 그림을 끌어 옮기고 휠로 키워요. 컷을 두 번 눌러도 돼요.', onclick: () => { V.pan = V.pan === e.id ? null : e.id; emit(); } }, V.pan === e.id ? '그림 옮기기 끝내기' : '그림 옮기기'), h('button.btn.small', { disabled: !e.mediaId, onclick: () => { dropCz(pg, e); e.mediaId = null; commit('그림 빼기'); } }, '그림 빼기')),
          ...aiSec(e),   // AI (컷 속 그림에: 배경 지우기·화질·선화·자동 흰칠·이미지 작업실에서 고치기)
          ...(() => { const zs = pg.els.filter(o => o.cz === e.id); if (!zs.length) return []; const bad = zs.some(o => o.zb && czStale(e, o));   // 이 컷의 자동 흰칠
            return [h('p.panel-note', bad ? { style: 'color:#e8862a' } : null, bad ? '자동 흰칠 뒤에 컷 안에 새로 보이게 된 곳이 있어요 (주황 점선). 자동 흰칠을 다시 해 주세요.' : zs.some(o => !o.zb) ? '예전에 얹은 자동 흰칠이에요. 컷 밖으로는 안 나가지만 그림을 옮기면 따라가지 않아요. 다시 하면 따라가요.' : '자동 흰칠이 얹혀 있어요. 컷 안 그림을 옮기거나 키워도 따라가요.'),
              h('div.btn-row', null, h('button.btn.small' + (bad ? '.primary' : ''), { title: '이 컷만 가릴 곳을 다시 찾아요', onclick: () => censorPanels([e]) }, '자동 흰칠 다시 하기'), h('button.btn.small', { onclick: () => { pg.els = pg.els.filter(o => o.cz !== e.id); commit('자동 흰칠 빼기'); } }, '자동 흰칠 빼기')),
              // 가리는 법: 고른 컷들의 자동 흰칠에 들어가요. 다음 자동 흰칠도 이렇게 해요
              (() => { const z0 = zs[0], kind = z0.kind || 'white', mine = () => { const ids = new Set(peers().map(x => x.id)); return pg.els.filter(o => o.cz && ids.has(o.cz)); }, cur = { kind, str: z0.str ?? 18, color: z0.color || '' };
                return h('div', null, h('label.field', null, h('span.field-name.w', null, '가리는 법'), h('select.text', { 'aria-label': '자동 흰칠 가리는 법', onchange: ev => setCzLook(mine(), { ...cur, kind: ev.target.value }, '자동 흰칠 가리는 법') }, CZ_KINDS.map(([v, t]) => h('option', { value: v, selected: kind === v }, t)))), h('div.field-row', null,
                  kind === 'white' ? h('label.field', { title: '비워 두면 자동 흰칠 설정의 색이에요' }, h('span.field-name.w', null, '색'), h('input', { type: 'color', value: z0.color || '#ffffff', 'aria-label': '자동 흰칠 색', onchange: ev => setCzLook(mine(), { ...cur, color: ev.target.value }, '자동 흰칠 색') }))
                    : h('label.field', null, h('span.field-name.w', null, '세기'), h('input.num', { type: 'number', min: 4, max: 120, step: 2, value: cur.str, 'aria-label': '자동 흰칠 세기', onchange: ev => setCzLook(mine(), { ...cur, str: parseFloat(ev.target.value) || 18 }, '자동 흰칠 세기') })), h('span'))); })(),
              h('div.btn-row', null, h('button.btn.small', { title: '모든 페이지의 자동 흰칠을 이 컷과 같은 가리는 법으로 바꿔요', onclick: () => { const z0 = zs[0]; setCzLook(czAll('all'), { kind: z0.kind || 'white', str: z0.str, color: z0.color }, '자동 흰칠 가리는 법 (모든 페이지)'); } }, '모든 페이지의 자동 흰칠도 이렇게'))]; })(),
          e.poly && h('div.btn-row', null, h('button.btn.small', { title: '선으로 잘라 비스듬해진 컷을 다시 네모로 만들어요', onclick: () => { delete e.poly; commit('사각형으로 되돌리기'); } }, '사각형으로 되돌리기')),
          h('h3.sec', null, '분위기와 효과'),
          h('label.field', null, h('span.field-name.w', null, '분위기'), h('select.text', { 'aria-label': '분위기', onchange: ev => { const m = MOODS[+ev.target.value]; if (!m) return; for (const o of peers()) { FX_KEYS.forEach(k => { delete o[k]; }); Object.assign(o, m[1]); } commit('분위기: ' + m[0]); } }, [h('option', { value: -1, selected: true }, hasFx(e) ? '고쳐 쓰는 중' : '없음'), ...MOODS.map(([n], i) => h('option', { value: i }, n))])),
          fold('보정·톤·효과선 직접 맞추기', hasFx(e),
            rng('밝기', 'bright', e, { min: 20, max: 200, step: 5, def: 100 }), rng('대비', 'contrast', e, { min: 20, max: 200, step: 5, def: 100 }),
            rng('채도', 'saturate', e, { min: 0, max: 200, step: 5, def: 100 }), rng('흐림', 'blur', e, { min: 0, max: 20, step: 0.5 }),
            rng('빛바랜 색', 'sepia', e, { min: 0, max: 100, step: 5 }), chk('흑백', 'gray'),
            h('div.field-row', null, chk('색 입히기', 'tintOn'), e.tintOn ? col('입힐 색', 'tintColor', FX.tintColor) : h('span')),
            e.tintOn ? rng('색 세기', 'tintA', e, { min: 0, max: 100, step: 5, def: FX.tintA }) : null,
            e.tintOn ? sel('섞는 법', 'tintMode', [['multiply', '어둡게'], ['screen', '밝게'], ['soft-light', '은은하게'], ['source-over', '덮기']], 'multiply') : null,
            h('div.field-row', null, chk('한쪽에서 물들이기', 'gradOn'), e.gradOn ? col('물들일 색', 'gradColor', FX.gradColor) : h('span')),
            e.gradOn ? sel('어느 쪽', 'gradDir', [['bottom', '아래'], ['top', '위'], ['left', '왼쪽'], ['right', '오른쪽']], 'bottom') : null,
            e.gradOn ? rng('물드는 세기', 'gradA', e, { min: 0, max: 100, step: 5, def: FX.gradA }) : null,
            e.gradOn ? rng('물드는 길이', 'gradLen', e, { min: 10, max: 100, step: 5, def: FX.gradLen }) : null,
            h('div.field-row', null, chk('가장자리 어둡게', 'vigOn'), e.vigOn ? col('가장자리 색', 'vigColor', FX.vigColor) : h('span')),
            e.vigOn ? rng('가장자리 세기', 'vigA', e, { min: 0, max: 100, step: 5, def: FX.vigA }) : null,
            e.vigOn ? rng('가운데 크기', 'vigSize', e, { min: 10, max: 100, step: 5, def: FX.vigSize }) : null,
            h('div.field-row', null, chk('스크린톤', 'toneOn'), e.toneOn ? sel('톤 무늬', 'toneType', [['dot', '망점'], ['line', '줄'], ['cross', '그물'], ['sand', '모래']], 'dot') : h('span')),
            e.toneOn ? h('div.field-row', null, col('톤 색', 'toneColor', FX.toneColor), h('span')) : null,
            e.toneOn ? rng('톤 간격', 'toneGap', e, { min: 3, max: 60, def: FX.toneGap }) : null,
            e.toneOn ? rng('톤 굵기', 'toneSize', e, { min: 5, max: 100, step: 5, def: FX.toneSize }) : null,
            e.toneOn ? rng('톤 세기', 'toneA', e, { min: 0, max: 100, step: 5, def: FX.toneA }) : null,
            e.toneOn ? rng('톤 각도', 'toneAngle', e, { min: 0, max: 180, step: 5, def: FX.toneAngle }) : null,
            e.toneOn ? sel('옅어지는 쪽', 'toneFade', [['none', '고르게'], ['top', '위로 갈수록'], ['bottom', '아래로 갈수록'], ['left', '왼쪽으로'], ['right', '오른쪽으로'], ['center', '가운데로'], ['edge', '가장자리로']], 'none') : null,
            h('div.field-row', null, h('label.field', null, h('span.field-name.w', null, '효과선'), h('select.text', { 'aria-label': '효과선', onchange: ev => { const v = ev.target.value; if (v) { e.lineOn = true; e.lineType = v; } else delete e.lineOn; commit('효과선'); } }, [['', '없음'], ['focus', '집중선'], ['speed', '속도선']].map(([v, t]) => h('option', { value: v, selected: (e.lineOn ? (e.lineType || 'focus') : '') === v }, t)))), e.lineOn ? col('선 색', 'lineColor', FX.lineColor) : h('span')),
            e.lineOn ? rng('선 수', 'lineN', e, { min: 4, max: 600, step: 10, def: FX.lineN }) : null,
            e.lineOn ? rng('선 굵기', 'lineW', e, { min: 1, max: 30, def: FX.lineW }) : null,
            e.lineOn ? rng('가운데 비움', 'lineIn', e, { min: 0, max: 95, step: 5, def: FX.lineIn }) : null,
            e.lineOn ? rng('선 세기', 'lineA', e, { min: 0, max: 100, step: 5, def: FX.lineA }) : null,
            e.lineOn && (e.lineType || 'focus') === 'speed' ? rng('선 방향', 'lineAng', e, { min: -180, max: 180, step: 5 }) : null,
            e.lineOn && (e.lineType || 'focus') !== 'speed' ? rng('중심 가로 %', 'lineCx', e, { min: 0, max: 100, def: FX.lineCx }) : null,
            e.lineOn && (e.lineType || 'focus') !== 'speed' ? rng('중심 세로 %', 'lineCy', e, { min: 0, max: 100, def: FX.lineCy }) : null,
            h('div.btn-row', null, h('button.btn.small', { title: '이 컷의 분위기와 효과를 기억해 둬요', onclick: () => { V.fxClip = Object.fromEntries(FX_KEYS.filter(k => e[k] !== undefined).map(k => [k, e[k]])); toast('이 컷의 효과를 복사했어요. 다른 컷을 고르고 붙여넣으세요.'); emit(); } }, '효과 복사'), h('button.btn.small', { disabled: !V.fxClip, onclick: () => { for (const o of group().filter(x => x.type === 'panel')) { FX_KEYS.forEach(k => { delete o[k]; }); Object.assign(o, V.fxClip); } commit('효과 붙여넣기'); } }, '효과 붙여넣기'), h('button.btn.small', { disabled: !peers().some(hasFx), onclick: () => { for (const o of peers()) FX_KEYS.forEach(k => { delete o[k]; }); commit('효과 없애기'); } }, '효과 없애기'))),
        h('p.panel-note', null, '컷을 두 번 누르면 그림 옮기기로 들어가요(빈 컷이면 그림을 골라요). Alt를 누른 채 끌거나 휠을 돌려도 돼요.')] : []),
        ...(e.type === 'pic' ? [h('div.field-row', null, h('label.field', null, h('span.field-name.w', null, '진하기 %'), h('input.num', { type: 'number', min: 0, max: 100, step: 5, value: Math.round((e.op ?? 1) * 100), 'aria-label': '진하기', onchange: ev => { setAll('op', clamp((parseFloat(ev.target.value) || 0) / 100, 0, 1)); commit('진하기'); } })), chk('좌우 뒤집기', 'fx')),
          h('div.field-row', null, h('label.check', { title: '효과음 그림의 색을 한 가지 색으로 바꿔요' }, h('input', { type: 'checkbox', checked: !!e.tint, 'aria-label': '색 입히기', onchange: ev => { setAll('tint', ev.target.checked ? '#e0458f' : ''); commit('색 입히기'); } }), e.tint ? h('input', { type: 'color', value: e.tint, 'aria-label': '입힐 색', onchange: ev => { setAll('tint', ev.target.value); commit('색 입히기'); } }) : '색 입히기'), num('테두리', 'ol', e, 1, { min: 0, max: 10 })),
          e.ol ? h('div.field-row', null, col('테두리색', 'olc', '#ffffff')) : null,
          ...(() => { const sx = sfxOf(e); return sx ? [h('label.field', { title: '효과음 팩에 있는 모양이면 그 그림으로, 없으면 먹선에 색·테두리를 입혀 비슷하게 만들어요' }, h('span.field-name.w', null, '모양'), h('select.text', { 'aria-label': '효과음 모양', onchange: async ev => { const v = ev.target.value; try { for (const x of peers()) await switchSfx(x, v); } catch (er) { toast('효과음 모양을 바꾸지 못했어요. ' + ((er && er.message) || ''), 'err'); } ensureBitmap(e.mediaId); commit('효과음 모양'); } }, SFX_VAR.map(([v, t]) => h('option', { value: v, selected: sx.want === v }, t + (sx.w.v[v] ? '' : ' (비슷하게)')))))] : []; })(),
          h('div.btn-row', null, h('button.btn.small', { title: '그림의 원래 비율로 되돌려요 (폭은 그대로)', onclick: () => { const m = mediaOf(e.mediaId); if (m) { e.h = Math.round(e.w * m.h / m.w); commit('원래 비율로'); } } }, '원래 비율로'),
            h('button.btn.small', { title: '흰 바탕 그림(종이에 그린 효과음 등)의 흰 곳을 지워 밑의 그림이 비치게 해요', onclick: async () => { const id0 = e.mediaId, m0 = mediaOf(id0), b0 = await mediaBlob(id0); if (!b0) return; const bb = await whiteToAlpha(b0); if (!bb) return; const m = await addMedia(new File([bb], ((m0 && m0.name) || '그림').replace(/\.[a-z0-9]+$/i, '') + ' (흰 배경 지움).png', { type: 'image/png' }), null, { hidden: true }); await ensureBitmap(m.id); for (const x of peers()) if (x.mediaId === id0) x.mediaId = m.id; commit('흰 배경 지우기'); } }, '흰 배경 지우기')),
          h('p.panel-note', null, '모서리를 끌면 비율을 지킨 채 커져요. Shift를 누르면 자유롭게 늘어나요.')] : []),
        ...(isOver(e) ? [h('p.panel-note', null, '그림 속 글자 번역 덮개예요. 그림 속 원문: ' + (e.from || '(알 수 없음)')), overBtns(pg) || ''] : []),
        ...(e.type === 'bubble' ? [gallery(), ...textBox(),
          (() => { const i = h('input', { type: 'checkbox', checked: !!e.auto, onchange: ev => { for (const o of peers()) { o.auto = ev.target.checked; if (o.auto) pinHidden(o, () => fitText(o)); } remember(e, ['auto']); commit('글자에 맞춰 크기 자동 조절'); } }); i.indeterminate = peers().some(o => !!o.auto !== !!e.auto); return h('label.check', { title: '대사나 글자 크기·글꼴·모양을 바꾸면 말풍선 크기가 글자에 맞춰 저절로 바뀌어요. 손잡이로 크기를 바꾸면 꺼져요.' }, i, '글자에 맞춰 크기 자동 조절'); })(),
          h('div.btn-row', null, h('button.btn.small', { title: '대사가 넉넉히 들어가게 말풍선 크기를 맞춰요', onclick: () => run('cut.fitText') }, '글자에 맞추기'), h('button.btn.small', { title: '같은 모양을 손으로 다시 그린 것처럼 조금 다르게 그려요', onclick: () => run('cut.reseed') }, '다르게 그리기')),
          h('h3.sec', null, '모양과 선'),
          h('div.field-row', null, sel('모양', 'shape', SHAPES, 'ellipse'), sel('선', 'line', LINES, 'pen')),
          h('div.field-row', null, num('굵기', 'bw', e, 0.5, { min: 0, max: 80, def: 3 }), col('선 색', 'bc', '#111111')),
          h('div.field-row', null, col('바탕색', 'fill', '#ffffff'), h('label.check', { title: '아래로 갈수록 다른 색으로 물들어요' }, h('input', { type: 'checkbox', checked: !!e.fill2, 'aria-label': '아래쪽 색 쓰기', onchange: ev => { setAll('fill2', ev.target.checked ? '#ffd3e4' : ''); commit('아래쪽 색'); } }), e.fill2 ? h('input', { type: 'color', value: e.fill2, 'aria-label': '아래쪽 색', onchange: ev => { setAll('fill2', ev.target.value); commit('아래쪽 색'); } }) : '아래쪽 색')),
          rng('진하기 %', 'fop', e, { min: 0, max: 100, step: 5, def: 100 }), rng('번짐', 'soft', e, { min: 0, max: 40 }),
          rng('손맛 %', 'wob', e, { min: 0, max: 100, step: 5, def: 40 }), rng('그림자', 'sh', e, { min: -60, max: 60 }),
          chk('겹줄 (안쪽에 가는 선 하나 더)', 'dbl'),
          h('h3.sec', null, '꼬리'),
          h('div.field-row', null, chk('꼬리', 'tail'), sel('종류', 'tailKind', TAILS, e.shape === 'cloud' ? 'dots' : 'point')),
          rng('굵기 %', 'tailW', e, { min: 4, max: 70, step: 2, def: 20 }), rng('휘어짐', 'tailBend', e, { min: -100, max: 100, step: 5, def: 28 }),
          h('p.panel-note', null, '꼬리 끝의 노란 점을 끌어 말하는 사람 쪽으로 돌려요. 말풍선 여럿을 Shift로 함께 고르면 이어 붙일 수 있어요.'),
          (group().filter(isB).length > 1 || e.join) && h('div.btn-row', null, h('button.btn.small', { disabled: group().filter(isB).length < 2, onclick: () => run('cut.join') }, '이어 붙이기'), h('button.btn.small', { disabled: !e.join, onclick: () => run('cut.unjoin') }, '떼어 내기'))] : []),
        ...(e.type === 'shape' ? [h('label.field', null, h('span.field-name.w', null, '모양'), h('select.text', { 'aria-label': '도형 모양', onchange: ev => { setAll('kind', ev.target.value); commit('도형 모양'); } }, SHAPE_KINDS.map(([v, t]) => h('option', { value: v, selected: e.kind === v }, t)))),
          h('div.field-row', null, h('label.check', null, h('input', { type: 'checkbox', checked: !!e.fill, 'aria-label': '칠하기', onchange: ev => { setAll('fill', ev.target.checked ? '#ffffff' : ''); commit('칠하기'); } }), e.fill ? h('input', { type: 'color', value: e.fill, 'aria-label': '칠 색', onchange: ev => { setAll('fill', ev.target.value); commit('칠 색'); } }) : '칠하기'), e.fill ? h('label.check', { title: '아래로 갈수록 다른 색으로' }, h('input', { type: 'checkbox', checked: !!e.fill2, 'aria-label': '아래쪽 색 쓰기', onchange: ev => { setAll('fill2', ev.target.checked ? '#000000' : ''); commit('아래쪽 색'); } }), e.fill2 ? h('input', { type: 'color', value: e.fill2, 'aria-label': '아래쪽 색', onchange: ev => { setAll('fill2', ev.target.value); commit('아래쪽 색'); } }) : '아래쪽 색') : h('span')),
          h('div.field-row', null, num('테두리', 'bw', e, 1, { min: 0, max: 80 }), col('테두리색', 'bc', '#111111')),
          h('label.field', null, h('span.field-name.w', null, '진하기 %'), h('input.num', { type: 'number', min: 0, max: 100, step: 5, value: Math.round((e.op ?? 1) * 100), 'aria-label': '진하기', onchange: ev => { setAll('op', clamp((parseFloat(ev.target.value) || 0) / 100, 0, 1)); commit('진하기'); } })),
          e.grad ? h('label.field', null, h('span.field-name.w', null, '물드는 쪽'), h('select.text', { 'aria-label': '물드는 쪽', onchange: ev => { setAll('gdir', ev.target.value); commit('물드는 쪽'); } }, GDIRS.map(([v, t]) => h('option', { value: v, selected: (e.gdir || 'down') === v }, t)))) : null,
          e.screen ? h('p.panel-note', null, '색 화면 밑에 있는 컷이나 말풍선을 누르려면, 요소 목록에서 이 화면을 잠가 주세요.') : null] : []),
        ...(e.type === 'frame' ? [h('label.field', null, h('span.field-name.w', null, '틀'), h('select.text', { 'aria-label': '틀 종류', onchange: ev => { setAll('kind', ev.target.value); commit('틀 종류'); } }, FRAME_KINDS.map(([v, t]) => h('option', { value: v, selected: e.kind === v }, t)))),
          h('div.field-row', null, col('색', 'color', '#ffffff'), e.kind === 'letterbox' || e.kind === 'film' ? col('띠 색', 'color2', '#000000') : e.kind === 'polaroid' ? col('종이 색', 'color2', '#f7f4ec') : h('span')),
          e.kind === 'letterbox' ? num('띠 높이 %', 'bar', e, 1, { min: 2, max: 40, def: 12 }) : null,
          ['viewfinder', 'rec', 'vhs', 'cctv', 'phone', 'polaroid'].includes(e.kind) ? h('label.field', null, h('span.field-name.w', null, '적힌 글'), h('input.text', { type: 'text', value: e.text || '', placeholder: e.kind === 'vhs' ? 'AM 12:00  JAN. 01 2026' : e.kind === 'cctv' ? 'CAM 01  2026-01-01  23:41:07' : '00:00:12:05', 'aria-label': '틀에 적힌 글', onchange: ev => { e.text = ev.target.value; commit('틀 글'); } })) : null,
          h('label.field', null, h('span.field-name.w', null, '진하기 %'), h('input.num', { type: 'number', min: 0, max: 100, step: 5, value: Math.round((e.op ?? 1) * 100), 'aria-label': '진하기', onchange: ev => { setAll('op', clamp((parseFloat(ev.target.value) || 0) / 100, 0, 1)); commit('진하기'); } }))] : []),
        ...(e.type === 'draw' ? [h('div.field-row', null, h('label.field', null, h('span.field-name.w', null, '색'), h('input', { type: 'color', value: e.color || '#111111', 'aria-label': '펜 색', onchange: ev => { setAll('color', ev.target.value); settings.set('cutPen', { ...(settings.get('cutPen') || {}), color: e.color }); commit('펜 색'); } })), h('label.field', null, h('span.field-name.w', null, '굵기'), h('input.num', { type: 'number', min: 1, max: 200, value: e.size || 6, 'aria-label': '펜 굵기', onchange: ev => { setAll('size', clamp(parseFloat(ev.target.value) || 6, 1, 200)); settings.set('cutPen', { ...(settings.get('cutPen') || {}), size: e.size }); commit('펜 굵기'); } }))),
          h('div.field-row', null, num('테두리', 'ol', e, 1, { min: 0, max: 60 }), col('테두리색', 'olc', '#ffffff')),
          h('div.btn-row', null, h('button.btn.small', { disabled: (e.strokes || []).length < 2, title: '마지막에 그은 획을 지워요', onclick: () => { e.strokes.pop(); commit('마지막 획 지우기'); } }, '마지막 획 지우기')),
          h('p.panel-note', null, '펜 도구(P)로 이어서 그으면 이 그림에 더해져요. 새 그림으로 시작하려면 다른 곳을 눌러 고른 것을 풀어요.')] : []),
        ...(e.type === 'cover' ? [h('div.field-row', null, h('label.field', null, h('span.field-name.w', null, '가리는 법'), h('select.text', { 'aria-label': '가리는 법', onchange: ev => { setAll('kind', ev.target.value); settings.set('cutCover', { ...(settings.get('cutCover') || {}), kind: e.kind }); commit('가리는 법'); } }, [['mosaic', '모자이크'], ['blur', '흐리게'], ['white', '흰칠 (색)']].map(([v, t]) => h('option', { value: v, selected: (e.kind || 'white') === v }, t)))),
            h('label.field', null, h('span.field-name.w', null, '모양'), h('select.text', { 'aria-label': '가리기 모양', disabled: e.shape === 'brush', onchange: ev => { setAll('shape', ev.target.value); settings.set('cutCover', { ...(settings.get('cutCover') || {}), shape: e.shape }); commit('가리기 모양'); } }, (e.shape === 'brush' ? [['brush', '붓으로 칠한 것']] : [['rect', '네모'], ['ellipse', '타원']]).map(([v, t]) => h('option', { value: v, selected: (e.shape || 'rect') === v }, t))))),
          h('div.field-row', null, e.kind === 'white' ? col('색', 'color', '#ffffff') : num('세기', 'str', e, 2, { min: 4, max: 120, def: 18 }), num('부드럽게', 'soft', e, 1, { min: 0, max: 60 })),
          e.shape === 'brush' ? h('div.field-row', null, num('붓 굵기', 'size', e, 2, { min: 4, max: 600, def: 40 }), h('button.btn.small', { disabled: (e.strokes || []).length < 2, onclick: () => { e.strokes.pop(); commit('마지막 획 지우기'); } }, '마지막 획 지우기')) : null,
          h('p.panel-note', null, e.shape === 'brush' ? '가리기 도구(K)로 이어서 칠하면 이 가리기에 더해져요. 모자이크와 흐리게는 그 밑에 있는 그림을 가려요.' : '모자이크와 흐리게는 그 밑에 있는 그림을 가려요. 붓으로 칠하려면 가리기 도구(K)를 고르고 오른쪽에서 모양을 붓으로 바꿔요.')] : []),
        ...(e.type === 'lines' ? [h('div.field-row', null, num('선 수', 'count'), num('굵기', 'thick', e, 0.1)), h('div.field-row', null, num('가운데 빈 곳 %', 'hole'), col('색', 'color', '#111111')), h('div.btn-row', null, h('button.btn.small', { onclick: () => { e.seed = 1 + Math.floor(Math.random() * 99999); commit('집중선 다시 뿌리기'); } }, '다르게 뿌리기'))] : []),
        ...(e.type === 'text' ? [
          h('div.bub-grid.txt-grid', { role: 'group', 'aria-label': '글자 모양' }, [...TEXT_STYLES, ...SFX_PRESETS].map((st, i) => {
            const c = swatch('txt' + i, 112, 64, g2 => { const smp = { id: 'th' + i, text: st.text || '가나', size: 40, color: '#111111', sc: '#ffffff', sw: 3, bold: true, ...st.p, ...(st.p.size ? { size: 40, sw: Math.round((st.p.sw || 0) * 40 / st.p.size), sw2: Math.round((st.p.sw2 || 0) * 40 / st.p.size) } : {}), vert: false, arc: st.p.arc ? 30 : 0 };
              g2.translate(56, 32); g2.scale(0.9, 0.9); drawLettering(g2, smp, 0, 0); });
            return h('button.bub-pre', { title: st.n + (st.text ? ' (효과음)' : ''), 'aria-label': st.n + ' 글자 모양', onclick: () => { applyTextLook(st.text ? st.p : { ...st.p }); if (!st.text) remember(e, Object.keys(st.p)); } }, c); })),   // 글자 모양은 다음 글자에도 (효과음 견본은 빼고)
          ...textBox(),
          h('div.field-row', null, chk('기울임', 'italic'), sel('정렬', 'align', [['center', '가운데'], ['left', '왼쪽'], ['right', '오른쪽']], 'center')),
          e.fx ? h('div.field-row', null, chk('좌우로 뒤집기', 'fx'), h('span')) : null,   // 그림판에서 뒤집어 온 글자만 (풀 수 있게)
          h('div.field-row', null, num('줄 간격', 'lh', e, 0.05, { min: 0.6, max: 3, def: 1.3 }), num('글자 간격', 'sp', e, 1, { min: -40, max: 200 })),
          fold('테두리와 색', true,
            h('div.field-row', null, num('테두리', 'sw', e, 1, { min: 0, max: 80 }), col('테두리색', 'sc', '#ffffff')),
            h('div.field-row', null, num('바깥 테두리', 'sw2', e, 1, { min: 0, max: 80 }), col('바깥색', 'sc2', '#111111')),
            h('div.field-row', null, chk('색 번짐', 'fillGrad'), e.fillGrad ? col('끝 색', 'fill2', '#ffb300') : h('span')),
            e.fillGrad ? sel('번지는 방향', 'gradDir', [['v', '위에서 아래로'], ['h', '왼쪽에서 오른쪽으로']], 'v') : null,
            rng('진하기 %', 'op', e, { min: 0, max: 100, step: 5, def: 100 })),
          fold('효과음 모양', !!(e.jit || e.grow || e.skew || e.rough || e.arc || e.ext),
            rng('흔들림', 'jit', e, { min: 0, max: 100, step: 5 }), rng('점점 크게', 'grow', e, { min: -80, max: 80, step: 5 }),
            rng('기울기', 'skew', e, { min: -45, max: 45 }), rng('거칠게', 'rough', e, { min: 0, max: 100, step: 5 }),
            rng('휘기', 'arc', e, { min: -100, max: 100, step: 5 }), rng('입체', 'ext', e, { min: 0, max: 60 }),
            e.ext ? rng('입체 방향', 'extAng', e, { min: 0, max: 360, step: 5 }) : null, e.ext ? col('입체 색', 'extColor', '#111111') : null,
            h('div.btn-row', null, h('button.btn.small', { title: '흔들림과 거친 모양을 다르게 뽑아요', onclick: () => { e.seed = 1 + Math.floor(Math.random() * 9999); commit('다르게 흔들기'); } }, '다르게 흔들기'))),
          fold('후광·그림자·배경 띠', !!(e.glow || e.shA || e.boxOn),
            rng('후광', 'glow', e, { min: 0, max: 100, step: 5 }), h('div.field-row', null, col('후광 색', 'glowColor', '#ffe25c'), h('span')),
            e.glow ? rng('후광 세기', 'glowA', e, { min: 0, max: 100, step: 5, def: 80 }) : null,
            rng('그림자 %', 'shA', e, { min: 0, max: 100, step: 5 }), h('div.field-row', null, col('그림자 색', 'shColor', '#000000'), h('span')),
            e.shA ? rng('거리', 'shDist', e, { min: 0, max: 60, def: 6 }) : null, e.shA ? rng('번짐', 'shBlur', e, { min: 0, max: 60, def: 12 }) : null, e.shA ? rng('그림자 방향', 'shAng', e, { min: 0, max: 360, step: 5, def: 50 }) : null,
            h('div.field-row', null, chk('배경 띠', 'boxOn'), e.boxOn ? col('띠 색', 'boxColor', '#000000') : h('span')),
            e.boxOn ? rng('띠 진하기', 'boxA', e, { min: 0, max: 100, step: 5, def: 65 }) : null, e.boxOn ? rng('띠 여백', 'boxPad', e, { min: 0, max: 120, step: 5, def: 30 }) : null, e.boxOn ? rng('띠 모서리', 'boxR', e, { min: 0, max: 100, step: 5, def: 25 }) : null)] : []),
        ...(e.type === 'bubble' || e.type === 'text' ? [h('div.btn-row', null, h('button.btn.small', { title: '고른 대사를 제미나이로 번역하거나 더 짧게·자연스럽게 다듬어요. 후보 셋 중에 골라요', onclick: () => run('cut.aiText') }, 'AI로 번역·다듬기…'))] : []),
        ...(e.type === 'bubble' || e.type === 'text' ? [h('h3.sec', null, '내 모양 (저장해 두고 다시 쓰기)'),
          styles().some(x => x.type === e.type) ? h('div.my-styles', null, styles().filter(x => x.type === e.type).map(st => {
            const def = (settings.get('cutDef') || {})[e.type] === st.name, c = swatch('my' + e.type + JSON.stringify(st.props), 112, 64, g2 => { if (e.type === 'text') { const smp = { id: 'my' + st.name, text: '가나', color: '#111111', sc: '#ffffff', ...st.props, size: 40, vert: false, arc: st.props.arc ? 30 : 0, sw: Math.round((st.props.sw || 0) * 40 / (st.props.size || 40)), sw2: Math.round((st.props.sw2 || 0) * 40 / (st.props.size || 40)) }; g2.translate(56, 32); g2.scale(0.9, 0.9); drawLettering(g2, smp, 0, 0); }
              else { g2.scale(0.5, 0.5); const d = { x: 22, y: 12, w: 180, h: 104, seed: 12, tx: 58, ty: 152, tail: true, ...st.props }; drawBubbles(g2, [d]); g2.fillStyle = d.color || '#111'; g2.font = '700 38px sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('가', 112, 66); } });
            return h('div.my-style', null, h('button.bub-pre', { title: `'${st.name}' 모양 입히기`, 'aria-label': st.name + ' 모양 입히기', onclick: () => { for (const o of group().filter(x => x.type === e.type)) { Object.assign(o, st.props); syncLook(o); autoFit(o); } remember(e, Object.keys(st.props)); commit('내 모양 입히기'); } }, c), h('span.my-name', { title: st.name }, st.name),
              h('button.icon-btn' + (def ? '.on' : ''), { title: def ? '새로 넣을 때 기본에서 빼기' : '새로 넣는 ' + (e.type === 'bubble' ? '말풍선' : '글자') + '을 이 모양으로', 'aria-label': st.name + (def ? ' 기본에서 빼기' : ' 기본으로'), 'aria-pressed': String(def), onclick: () => { const d = { ...(settings.get('cutDef') || {}) }; if (def) delete d[e.type]; else d[e.type] = st.name; settings.set('cutDef', d); V.look = null; emit(); } }, def ? '★' : '☆'),
              h('button.icon-btn', { title: '이 모양 지우기', 'aria-label': st.name + ' 모양 지우기', onclick: () => { settings.set('cutStyles', styles().filter(x => x !== st)); emit(); } }, icon('close'))); })) : h('p.panel-note', null, '지금 모양이 마음에 들면 저장해 두세요. 다른 작업에서도 한 번에 입힐 수 있어요.'),
          h('div.btn-row', null, h('button.btn.small', { title: '지금 이 요소의 글자 크기·색·테두리·모양을 이름 붙여 저장해요', onclick: async () => { const name = await askText('내 모양 이름', e.type === 'bubble' ? '기본 말풍선' : '기본 글자', '저장'); if (!name) return; const props = {}; STYLE_KEYS[e.type].forEach(k => { if (e[k] !== undefined) props[k] = e[k]; }); settings.set('cutStyles', [...styles().filter(x => !(x.type === e.type && x.name === name)), { name, type: e.type, props }]); emit(); toast(`'${name}' 모양을 저장했어요.`); } }, '지금 모양 저장'))] : []),
        h('h3.sec', null, '자리'),
        h('div.btn-row', { role: 'group', 'aria-label': '정렬' }, [['l', '왼쪽'], ['cx', '가로 가운데'], ['r', '오른쪽'], ['t', '위'], ['cy', '세로 가운데'], ['b', '아래']].map(([k, t]) => h('button.btn.small', { title: group().length > 1 ? '고른 것들을 서로 ' + t + '에 맞춰요' : '페이지의 ' + t + '에 맞춰요', onclick: () => alignSel(k) }, t))),
        group().filter(o => !o.lock).length > 2 && h('div.btn-row', null, h('button.btn.small', { onclick: () => distributeSel('x') }, '가로 간격 똑같이'), h('button.btn.small', { onclick: () => distributeSel('y') }, '세로 간격 똑같이')),
        e.type === 'panel' && h('div.btn-row', null, h('button.btn.small', { title: '옆 여백 없이 페이지 폭에 꽉 채워요', onclick: () => { const k = pg.w / e.w; e.x = 0; e.w = pg.w; e.h = Math.round(e.h * k); commit('페이지 폭 꽉 채우기'); } }, '페이지 폭 꽉 채우기')),
        h('div.field-row', null, num('X', 'x', e, 1, { set: moveTo('x') }), num('Y', 'y', e, 1, { set: moveTo('y') })), rng('회전', 'rot', e, { min: -180, max: 180 }), e.type !== 'text' && h('div.field-row', null, num('가로', 'w'), num('세로', 'h')),
        OWN_OP.has(e.type) && rng('전체 진하기 %', 'op', e, { min: 0, max: 100, step: 5, def: 1, view: 100, aria: '요소 진하기' }),   // 스티커·도형·틀·글자는 위에 제 진하기 칸이 있어요
        e.cz && CF && h('h3.sec', null, '흰칠 넓히기·흐리게'), e.cz && CF && CF.coverFitRow(),   // 8.x의 윤곽 여유·부드럽게
        e.type !== 'cover' && !e.cz && (() => { const m = mixed('blend', e, ''); return h('label.field', { title: '밑에 깔린 그림과 섞이는 법이에요. 곱하기는 흰 곳이 비쳐서, 그림 위에 얹은 손그림·효과음·톤이 자연스러워요.' }, h('span.field-name.w', null, '섞는 법'), h('select.text', { 'aria-label': '섞는 법', onchange: ev => { const v = ev.target.value; for (const x of peers()) for (const y of isB(x) ? joined(pg, x) : [x]) { if (v) y.blend = v; else delete y.blend; } commit('섞는 법'); } }, [m ? h('option', { value: '\u0000', selected: true, disabled: true }, '여러 가지') : null, ...BLENDS.map(([v, t]) => h('option', { value: v, selected: !m && (e.blend || '') === v }, t))])); })(),
        h('div.btn-row', null, h('button.btn.small', { onclick: () => run('cut.front') }, '맨 앞'), h('button.btn.small', { onclick: () => run('cut.forward') }, '앞으로'), h('button.btn.small', { onclick: () => run('cut.backward') }, '뒤로'), h('button.btn.small', { onclick: () => run('cut.back') }, '맨 뒤'), h('span.grow'), h('button.icon-btn', { title: '지우기', 'aria-label': '지우기', onclick: () => run('cut.delete') }, icon('trash'))),
      ].filter(Boolean)));
      els.replaceChildren(!pg ? h('p.empty', null, '페이지를 만들면 요소가 여기 보여요.') : pg.els.length ? elList() : h('p.empty', null, '아직 요소가 없어요. 컷·말풍선·글자를 넣으면 여기 쌓여요.'));
      side.scrollTop = side.dataset.for === String(e ? e.id : '') ? top0 : 0; side.dataset.for = e ? e.id : '';   // 다른 것을 고르면 맨 위부터
      for (const L of els.querySelectorAll('.el-list.els')) { L.scrollTop = lsTop; const on = L.querySelector('.el-name.on'); if (on) { const lr = L.getBoundingClientRect(), rr = on.getBoundingClientRect(); if (rr.top < lr.top || rr.bottom > lr.bottom) L.scrollTop += rr.top - lr.top - (lr.height - rr.height) / 2; } }   // 요소 목록은 보던 자리 그대로, 고른 줄은 보이게
      if (keep) { const n = twins()[keep.i]; if (n) { n.focus({ preventScroll: true }); if (keep.same && n.tagName !== 'SELECT' && n.value !== keep.v) n.value = keep.v; if (keep.sel && keep.sel[0] != null) try { n.setSelectionRange(...keep.sel); } catch (_) { /* 숫자 칸은 커서 자리가 없어요 */ } } }
      // 아래쪽 페이지 줄: 미리보기는 내용이 바뀐 쪽만, 손을 멈춘 뒤에 다시 그려요 (쪽이 많아도 누를 때마다 멈칫하지 않게)
      const live = new Set(pages().map(p => p.id)); for (const id of thumbs.keys()) if (!live.has(id)) thumbs.delete(id);
      strip.replaceChildren(...pages().map((p, i) => { const t = thumbOf(p);
        return h('button.cut-page' + (p.id === (pg || {}).id ? '.on' : ''), { title: p.name, 'aria-pressed': String(p.id === (pg || {}).id), onclick: () => { state.project.activePage = p.id; V.sel = null; emit(); },
          oncontextmenu: ev => { ev.preventDefault(); state.project.activePage = p.id; emit(); showMenu([{ label: '앞으로 옮기기', disabled: i === 0, run: () => { pages().splice(i, 1); pages().splice(i - 1, 0, p); commit('페이지 옮기기'); } }, { label: '뒤로 옮기기', disabled: i === pages().length - 1, run: () => { pages().splice(i, 1); pages().splice(i + 1, 0, p); commit('페이지 옮기기'); } }, { label: '복제', run: () => run('cut.dupPage') }, '-', { label: '페이지 지우기', run: () => run('cut.deletePage') }], ev.clientX, ev.clientY); } }, t.c, h('span', null, String(i + 1))); }),
        pages().length ? h('button.cut-add', { title: '새 페이지', 'aria-label': '새 페이지', onclick: ev => showMenu(LAYOUTS.map(([k, t]) => ({ label: t, run: () => { const c = pageOf(); newPage(c.w, c.h, k); commit('새 페이지'); } })), ev.clientX, ev.clientY - 150) }, icon('plus', 18)) : '');
      strip.hidden = !pages().length; paintThumbs();
      if (pg && V.fitted !== pg.id) fit(); else draw();
    };
    update();
    return { update, destroy: () => { ro.disconnect(); cv = null; wrap = null; } };
  },
  status() { const pg = pageOf(), e = elOf(), n = group().filter(o => !o.cz).length; return pg ? [`${pg.w} × ${pg.h}`, `${pages().indexOf(pg) + 1} / ${pages().length}쪽`, e ? (n > 1 ? `${n}개 고름` : TYPE_NAME[e.type]) : ''].filter(Boolean) : []; },
  hint: () => pageOf() ? (TOOLS.find(t => t[0] === V.tool) || TOOLS[0])[4] : '컷 나누기를 골라 첫 페이지를 만들어요.',
  zoomText: () => pageOf() ? Math.round(V.zoom * 100) + '%' : '',
  fit: () => refit(),   // 아래 상태 줄의 배율을 누르면 (이미지 작업실의 화면 맞추기가 아니라) 이 페이지를 맞춰요
};

export const pick = id => { V.sel = id; V.more = null; emit(); };   // 요소 하나를 골라요
export const sel = () => V.sel;
export const view = () => ({ zoom: V.zoom, ox: V.ox, oy: V.oy, how: V.fitHow });
export const fitView = how => { fit(how); tick(); emit(); };   // 'page' = 페이지 전체, 'width' = 폭 맞춤
export const selected = () => group().map(e => e.id);
export const exportFiles = (O, all) => pageFiles(all ? pages() : [pageOf()], { fmt: 'png', k: 1, cut: 0, cover: 'cover', ...O });   // 시험용: 내보낼 파일들을 저장하지 않고 받아요
export const scriptPreview = (raw, O = {}) => { const pg = pageOf(); return pg ? scriptPlan(kit(), pg, raw, { alt: true, names: true, dir: 'ltr', who: {}, ...O }) : null; };   // 시험용: 대사 한꺼번에 넣기의 미리 보기 (페이지에는 안 넣어요)
export const langView = () => viewOf(pages());   // 시험용: 보는 말
export const setLang = L => setView(kit(), L);
export const langExportFiles = (codes, O) => langFiles(kit(), codes, { fmt: 'png', k: 1, cut: 0, cover: 'cover', ...O });
export const czStaleIds = () => czBad(pageOf()).map(P => P.id);   // 자동 흰칠 뒤에 새로 보이게 된 곳이 있는 컷들 (주황 점선)
// ---- AI 도구가 컷 속 그림을 다루는 곳 (8.x의 속성 칸 AI처럼). AI 메뉴의 명령은 컷 작업실에서 고른 컷의 그림에 해요 (ui/aicut.js) ----
// 고른 컷과 그 안에서 다루는 그림 (위 '컷 안의 그림'에서 겹친 그림을 골랐으면 그것): { pg, e, T, m } 또는 null
export function aiPanel() { const pg = pageOf(), e = elOf(); if (!pg || !e || e.type !== 'panel' || !e.mediaId) return null; const T = imgOf(e), m = mediaOf(T.mediaId); return m ? { pg, e, T, m } : null; }
export const aiAlive = t => !!t && pages().includes(t.pg) && t.pg.els.includes(t.e) && (t.T === t.e || (t.e.layers || []).includes(t.T));
// 자동 흰칠이 지금 그림 자리를 계속 가리고 있는지: 같은 자리의 그림만 바뀌면(화질·겹친 그림 더하기) 흰칠 기록을 새 그림에 맞춰 둬요 (다시 하라는 주황 점선이 괜히 뜨지 않게)
function czKeep(pg, e, f) { const zs = pg.els.filter(o => o.cz === e.id && o.zb && !czStale(e, o)), m0 = mediaOf(e.mediaId), k0 = m0 && imgK(e, m0), L0 = laySig(e); f(); const m1 = mediaOf(e.mediaId); for (const o of zs) { if (k0 && m1 && o.zb.m !== e.mediaId) o.zb = { ...o.zb, m: e.mediaId, k: o.zb.k * imgK(e, m1) / k0 }; if (o.zb.L === L0) o.zb.L = laySig(e); } }
// 결과 그림(mid)을 같은 컷의 겹친 그림으로 올려요: T와 같은 자리·크기·돌리기·뒤집기 (T 바로 위). 그 그림을 골라 둬요
export function aiLayer(t, mid) {
  const { pg, e, T } = t; if ((e.layers || []).length >= 9) { toast('한 컷에는 그림을 열 장까지 겹칠 수 있어요. 겹친 그림을 하나 빼고 다시 해 주세요.', 'err'); return null; }
  const L = { id: uid('y'), mediaId: mid, ix: T.ix || 0, iy: T.iy || 0, is: T.is || 1, ...(T.ir ? { ir: T.ir } : {}), ...(T.ifx ? { ifx: true } : {}), ...(T.io != null && T.io !== 1 ? { io: T.io } : {}) };
  czKeep(pg, e, () => { const a = e.layers || (e.layers = []); a.splice(T === e ? 0 : a.indexOf(T) + 1, 0, L); }); V.lay = L.id; ensureBitmap(mid); return L;
}
// T의 그림을 바꿔요 (화질 키우기·이미지 작업실에서 고친 그림). 비율이 같으면 보이는 자리 그대로, 다르면 가운데를 맞춰 컷을 채워요. 비율이 같았는지 돌려줘요
export function aiSwap(t, mid) {
  const { pg, e, T, m } = t, n = mediaOf(mid), same = !!n && Math.abs(n.w / n.h - m.w / m.h) < 0.01;
  if (same) czKeep(pg, e, () => { T.mediaId = mid; }); else { if (T === e) dropCz(pg, e); Object.assign(T, { mediaId: mid, ix: 0, iy: 0, is: 1 }); }   // 모양이 달라졌으면 예전 자동 흰칠은 맞지 않아요
  ensureBitmap(mid); return same;
}
export const aiCensor = only => censorPanels(only);   // only: [컷] / true = 고른 컷 / false = 이 페이지
export const aiPics = sel => { const pg = pageOf(); return !!pg && (sel ? group() : pg.els).some(o => o.type === 'panel' && o.mediaId && !o.hide); };   // 그림이 든 컷이 있는지 (sel = 고른 것 가운데)
export const aiCover = () => { V.tool = 'cover'; V.erase = false; emit(); };
// 이미지 작업실에서 고친 그림을 돌려보낼 컷: 그림판의 c.from = { page, el, lay(겹친 그림 id), mid(열 때의 그림) }
export function aiFrom(f) { const pg = f && pages().find(p => p.id === f.page), e = pg && pg.els.find(o => o.id === f.el && o.type === 'panel'), T = e && (f.lay ? (e.layers || []).find(l => l.id === f.lay) : e.mediaId && e), m = T && mediaOf(T.mediaId); return m ? { pg, e, T, m } : null; }
// 컷 속 그림(w × h 그림)의 한 점이 페이지 어디에 보이는지: 그림 배율·옮긴 자리·돌리기·뒤집기, 컷 돌리기까지 (그림판에서 넣은 말풍선을 그 자리에 놓을 때)
export function aiMap(t, w, hh) {
  const { e, T } = t, k = Math.max(e.w / w, e.h / hh) * (T.is || 1), c = { x: e.x + e.w / 2, y: e.y + e.h / 2 }, ir = T.ir || 0;
  const at = q => { const x = (q.x - w / 2) * k * (T.ifx ? -1 : 1), y = (q.y - hh / 2) * k, r = rotPt({ x, y }, 0, 0, ir), p = { x: c.x + (T.ix || 0) + r.x, y: c.y + (T.iy || 0) + r.y }; return e.rot ? rotPt(p, c.x, c.y, e.rot) : p; };
  return { at, k, turn: ir + (e.rot || 0), mirror: !!T.ifx };
}
// 그림판에서 보낸 요소들을 그 컷 바로 위(컷의 자동 흰칠보다 위)에 넣어요. 다시 보내면 같은 레이어에서 예전에 보낸 요소를 새것으로 바꿔요 (보낼 때마다 쌓이지 않게).
// 다만 컷 작업실에서 고친 것(번역·옮기기·꾸미기)은 그대로 둬요: 요소마다 sent = { lay: 그림판 레이어, cv: 그림판 쪽 모양, pg: 컷에 넣은 때의 모양 }을 적어 두고 견줘요
// 글자는 컷 작업실이 그릴 때 크기를 다시 재니(넓이·높이가 조금 달라져요) 가운데 자리로 견줘요
const elShape = o => { const { id, fromCv, sent, ...r } = o; if (r.type === 'text') { r.x += r.w / 2; r.y += r.h / 2; delete r.w; delete r.h; } return r; };
export const aiSig = o => JSON.stringify(elShape(o));
// 컷에서 고쳤는지: 보낸 때의 모양과 견줘요. 자리·크기는 1px 안쪽 차이는 같은 것으로 (그 밖의 수는 거의 같아야 해요)
const GEO = new Set(['x', 'y', 'w', 'h', 'tx', 'ty']);
const near = (a, b, k) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < (GEO.has(k) ? 1 : 1e-3) : a && b && typeof a === 'object' && typeof b === 'object' ? [...new Set([...Object.keys(a), ...Object.keys(b)])].every(j => near(a[j], b[j], j)) : a === b);
const cutEdited = o => !!(o.sent && o.sent.pg) && !near(elShape(o), JSON.parse(o.sent.pg));
// 예전에 보낸 요소마다: n = 이번에 보낼 같은 레이어의 것(그림판에서 지우거나 숨겼으면 없음), cut = 컷에서 고쳤는지, cv = 그림판에서 고쳤는지
function elPlan(pg, els, cvId) {
  const by = new Map(els.map(n => [n.sent && n.sent.lay, n])), used = new Set();
  return pg.els.filter(o => o.fromCv === cvId).map(o => { let n = o.sent && by.get(o.sent.lay); if (n && used.has(n)) n = null; if (n) used.add(n); return { o, n, cut: cutEdited(o), cv: !n || n.sent.cv !== o.sent.cv }; });
}
export const aiClash = (t, els, cvId) => elPlan(t.pg, els, cvId).filter(x => x.cut && x.n && x.cv).length;   // 컷에서도 그림판에서도 고친 것 (보내기 전에 물어요)
// take = 양쪽에서 다 고친 것을 그림판 것으로 바꿀지, was = 지난번에 보낸 레이어 → 그림판 쪽 모양 (컷에서 지운 것은 그림판에서 안 고쳤으면 다시 넣지 않아요)
// 돌려주는 것: { add: 새로 넣음, upd: 그림판에서 고쳐 바꿈, kept: 컷에서 고쳐서 둠, gone: 그림판에 없어서 뺌, skip: 컷에서 지워서 안 넣음 }
export function aiEls(t, els, cvId, take = false, was = {}) {
  const pg = t.pg, r = { add: 0, upd: 0, kept: 0, gone: 0, skip: 0 }, used = new Set(), tag = (n, id) => ({ ...n, id: id || n.id, fromCv: cvId, sent: { ...n.sent, pg: aiSig(n) } });
  for (const { o, n, cut, cv } of elPlan(pg, els, cvId)) {
    if (n) used.add(n);
    if (cut && !(n && cv && take)) { r.kept++; if (n) o.sent = { ...o.sent, cv: n.sent.cv }; else { delete o.fromCv; delete o.sent; } continue; }   // 컷에서 고친 것: 그대로 (그림판에서 지운 것이면 보통 요소가 돼요)
    if (!n) { pg.els.splice(pg.els.indexOf(o), 1); r.gone++; continue; }   // 그림판에서 지우거나 숨긴 것 (컷에서 안 고친 것만)
    if (cv) r.upd++; pg.els[pg.els.indexOf(o)] = tag(n, o.id);   // 제자리(앞뒤 차례 그대로)에서 바꿔요. 그림판이 그대로면 컷이 옮겨진 만큼만 따라가요
  }
  const add = els.filter(n => !used.has(n) && !(was[n.sent.lay] === n.sent.cv && ++r.skip)); r.add = add.length;
  let i = pg.els.indexOf(t.e); pg.els.forEach((o, j) => { if (o.cz === t.e.id && j > i) i = j; });
  pg.els.splice(i + 1, 0, ...add.map(n => tag(n))); return r;
}
export function aiShow(t) { state.project.activePage = t.pg.id; V.sel = t.e.id; V.more = null; V.lay = t.T === t.e ? null : t.T.id; if (settings.get('room') !== 'cut') settings.set('room', 'cut'); emit(); }
// 속성 칸의 AI: 그림이 든 컷 하나를 골랐을 때
function aiSec(e) {
  if (!e.mediaId) return [];
  const T = imgOf(e), lay = T !== e, b = (label, id, tip, f) => h('button.btn.small', { title: tip, onclick: f || (() => run(id)) }, label);
  return [h('h3.sec', null, 'AI'), h('p.panel-note', null, (lay ? '위에서 고른 겹친 그림에 해요.' : (e.layers || []).length ? '바탕 그림에 해요. 겹친 그림에 하려면 위 목록에서 그 그림을 눌러요.' : '이 컷의 그림에 해요.') + ' 그림은 이 컴퓨터 안에서만 처리해요.'),
    h('div.btn-row', null, b('배경 지우기', 'ai.bgCut', '인물만 남긴 그림을 같은 컷에 겹친 그림으로 올려요 (같은 자리·크기). 아래 바탕 그림의 진하기를 0으로 하거나 다른 그림으로 바꾸면 인물만 남아요'), b('화질 2배', 'ai.up2', '그림을 2배로 키워 바꿔요. 컷에 보이는 자리는 그대로예요'), b('화질 4배', 'ai.up4', '그림을 4배로 키워 바꿔요. 컷에 보이는 자리는 그대로예요'), b('선화…', 'ai.line', '선만 딴 그림을 미리 보고, 겹친 그림으로 올리거나 그림을 선화로 바꿔요')),
    h('div.btn-row', null, b('자동 흰칠', '', '이 컷만 가릴 곳을 찾아요', () => censorPanels([e])), b('이미지 작업실에서 고치기', 'ai.cutEdit', '이 그림을 이미지 작업실의 그림판으로 열어요. 가리기 붓·AI로 지우기 같은 것으로 고친 뒤 \'컷으로 돌려보내기\'를 누르면 이 컷에 들어가요'))];
}
export const addCz = (id, mid) => { const pg = pageOf(), e = pg && pg.els.find(o => o.id === id); if (!e) return null; if (!e.gid) e.gid = uid('g'); const z = czEl(e, mid); pg.els.splice(pg.els.indexOf(e) + 1, 0, z); ensureBitmap(mid); return z.id; };   // 시험용: AI 없이 그 컷에 자동 흰칠 그림을 얹어요
export function registerCutCmds() {
  const on = () => !!cv && !!pageOf(), has = () => on() && !!elOf();
  const order = front => { const pg = pageOf(), g = group(), rest = pg.els.filter(e => !g.includes(e)), mine = pg.els.filter(e => g.includes(e)); pg.els = front ? [...rest, ...mine] : [...mine, ...rest]; commit(front ? '맨 앞으로' : '맨 뒤로'); };
  const step = d => { const pg = pageOf(), g = new Set(group()), a = pg.els; if (d > 0) { for (let i = a.length - 2; i >= 0; i--) if (g.has(a[i]) && !g.has(a[i + 1])) [a[i], a[i + 1]] = [a[i + 1], a[i]]; } else for (let i = 1; i < a.length; i++) if (g.has(a[i]) && !g.has(a[i - 1])) [a[i], a[i - 1]] = [a[i - 1], a[i]]; commit(d > 0 ? '앞으로' : '뒤로'); };
  addCmd({ id: 'cut.forward', title: '앞으로', menu: '컷', group: 'el', keys: 'Ctrl+]', enabled: has, run: () => step(1) });
  addCmd({ id: 'cut.backward', title: '뒤로', menu: '컷', group: 'el', keys: 'Ctrl+[', enabled: has, run: () => step(-1) });
  addCmd({ id: 'cut.selectAll', title: '모두 고르기 (숨긴 것·잠근 것은 빼고)', menu: '컷', group: 'el', keys: 'Ctrl+A', enabled: on, run: () => { setSel(pageOf().els.filter(e => !e.hide && !e.lock).map(e => e.id)); V.pan = null; emit(); } });
  addCmd({ id: 'cut.cutEl', title: '요소 잘라내기', menu: '컷', group: 'el', keys: 'Ctrl+X', enabled: has, run: () => { const m = movable(); if (!m.length) return run('cut.delete'); keepClip(m); run('cut.delete'); } });
  addCmd({ id: 'cut.exportDlg', title: '내보내기… (파일 종류·크기·잘라 저장)', menu: '컷', group: 'out', keys: 'Ctrl+E', words: 'jpg webp 2배 슬라이스 웹툰 저장', enabled: on, run: exportDialog });
  // 그림 파일 열기(Ctrl+O): 고른 그림 파일을 보관함에 넣고 곧바로 이 페이지에 컷으로 놓아요. 페이지가 없으면 하나 만들어요
  addCmd({ id: 'cut.open', title: '그림 파일 열어 페이지에 놓기…', menu: '컷', group: 'el', keys: 'Ctrl+O', words: '불러오기 가져오기 import 그림 열기', enabled: () => !!cv, run: at => { const i = h('input', { type: 'file', accept: 'image/*', multiple: true }); i.onchange = () => { if (!i.files.length) return; const fresh = !pageOf(); if (fresh) { const pg = newPage(800, 1280, '1'); pg.els = []; fit(); commit('새 페이지'); } placeFiles(i.files, at && typeof at.x === 'number' ? at : fresh ? { x: 400, y: 0 } : null, { grow: fresh }); }; i.click(); } });
  // 자동 흰칠(Alt+W): 컷 작업실에서는 이미지 작업실의 레이어가 아니라 고른 컷을, 고른 컷이 없으면 이 페이지의 컷을 모두 가려요 (AI 메뉴의 자동 흰칠과 같아요)
  addCmd({ id: 'cut.censor', title: '자동 흰칠 (고른 컷, 없으면 이 페이지의 컷)', menu: '컷', group: 'ai', keys: 'Alt+W', words: '가리기 모자이크 검열 성기', enabled: on, run: () => censorPanels(aiPics(true)) });
  addCmd({ id: 'cut.censorAll', title: '자동 흰칠 (모든 페이지의 컷)', menu: '컷', group: 'ai', words: '가리기 모자이크 검열 성기 전체', enabled: on, run: () => censorPanels(false, true) });
  // 자동 흰칠을 흰칠·모자이크·흐리게로: 고른 컷의 것(고른 컷이 없으면 이 페이지의 것)을 바꾸고, 다음 자동 흰칠도 그렇게 해요
  for (const [k, , as] of CZ_KINDS) addCmd({ id: 'cut.cz.' + k, title: `자동 흰칠을 ${as} 가리기`, menu: '컷', group: 'ai', words: '자동 흰칠 가리는 법 모자이크 블러 흐림 검열', enabled: on, checked: () => ((settings.get('cutCz') || {}).kind || 'white') === k,
    run: () => { const sel = czAll('sel'), list = sel.length ? sel : czAll('page'), o = list[0] || {}, lk = { kind: k, str: o.str, color: k === 'white' ? o.color : '' };
      if (list.length) setCzLook(list, lk, `자동 흰칠을 ${as}`); else { settings.set('cutCz', { kind: k, ...czLookOf(lk) }); toast(`다음 자동 흰칠부터 ${as} 가려요.`); } } });
  addCmd({ id: 'cut.fit', title: '화면에 맞추기 (긴 페이지는 폭에 맞춤, 한 번 더 누르면 전체)', menu: '컷', group: 'view', keys: 'Ctrl+0', words: '전체 보기 폭 맞춤 zoom', enabled: on, run: refit });
  addCmd({ id: 'cut.zoom100', title: '실제 크기 (100%)', menu: '컷', group: 'view', keys: 'Ctrl+1', words: '배율 zoom', enabled: on, run: () => zoomBy(1 / V.zoom) });
  addCmd({ id: 'cut.stack', title: '세로로 자동 배치… (웹툰)', menu: '컷', group: 'page', enabled: on, run: stackDialog });
  addCmd({ id: 'cut.newPage', title: '새 페이지', menu: '컷', enabled: () => !!cv, run: () => { const c = pageOf(); newPage(c ? c.w : 800, c ? c.h : 1280, '1'); commit('새 페이지'); } });
  addCmd({ id: 'cut.dupPage', title: '페이지 복제', menu: '컷', enabled: on, run: () => { const pg = pageOf(), n = JSON.parse(JSON.stringify(pg)); n.id = uid('g'); n.name = pg.name + ' 복사'; renumber(n.els); for (const v of Object.values(n.trOv || {})) renumber(v.map(x => x.el)); pages().splice(pages().indexOf(pg) + 1, 0, n); state.project.activePage = n.id; commit('페이지 복제'); } });
  addCmd({ id: 'cut.deletePage', title: '페이지 지우기', menu: '컷', enabled: on, run: async () => { const pg = pageOf(), i = pages().indexOf(pg); if (pg.els.length && !await confirmBox('페이지 지우기', `'${pg.name}'에는 요소가 ${pg.els.length}개 있어요. 지울까요? 되돌리기로 돌아올 수 있어요.`, '지우기', true)) return; pages().splice(i, 1); state.project.activePage = (pages()[Math.min(i, pages().length - 1)] || {}).id || null; V.sel = null; V.fitted = null; commit('페이지 지우기'); } });
  addCmd({ id: 'cut.front', title: '맨 앞으로', menu: '컷', group: 'el', enabled: has, run: () => order(true) });
  addCmd({ id: 'cut.back', title: '맨 뒤로', menu: '컷', group: 'el', enabled: has, run: () => order(false) });
  // 묶기: 묶은 요소들은 하나를 누르면 함께 골라지고 함께 움직여요
  addCmd({ id: 'cut.group', title: '고른 요소 묶기', menu: '컷', group: 'el', keys: 'Ctrl+G', enabled: () => group().length > 1, run: () => { const id = uid('g'); group().forEach(e => { e.gid = id; }); commit('요소 묶기'); } });
  addCmd({ id: 'cut.ungroup', title: '묶음 풀기', menu: '컷', group: 'el', keys: 'Ctrl+Shift+G', enabled: () => group().some(e => e.gid), run: () => { group().forEach(e => { delete e.gid; }); commit('묶음 풀기'); } });
  addCmd({ id: 'cut.centerX', title: '고른 것을 한 덩어리로 페이지 가로 가운데로', menu: '컷', group: 'el', words: '정렬 가운데 맞추기 center', enabled: () => on() && movable().length > 0, run: () => { const pg = pageOf(), ms = movable(), b = boxOf(ms.filter(o => !o.cz).length ? ms.filter(o => !o.cz) : ms), dx = Math.round(pg.w / 2 - (b.x + b.w / 2)); if (!dx) return; ms.forEach(o => shift(o, dx, 0)); commit('한 덩어리로 가운데로'); } });
  addCmd({ id: 'cut.snap', title: '자석 (옮길 때 맞춰 붙기)', menu: '컷', group: 'view', checked: () => settings.get('cutSnap') !== false, run: () => settings.set('cutSnap', settings.get('cutSnap') === false) });
  // 스티커: 보관함에서 고른 그림을 페이지에 자유롭게 놓아요 (효과음 그림 등)
  addCmd({ id: 'cut.addPic', title: '보관함에서 고른 그림을 스티커로 넣기', menu: '컷', group: 'el', words: '효과음 이미지 sticker', enabled: () => !!pageOf() && picked.size > 0, run: async () => { const ids = await swapEdited(pics().slice(0, 12)), pg = pageOf(); if (!ids || !pg) return; let k = 0; for (const id of ids) { const m = state.project.media.find(x => x.id === id); if (!m) continue; const w = Math.round(Math.min(pg.w * 0.35, m.w)), hh = Math.round(w * m.h / m.w), n = { id: uid('e'), type: 'pic', mediaId: id, x: Math.round(pg.w / 2 - w / 2 + k * 24), y: Math.round(pg.h / 2 - hh / 2 + k * 24), w, h: hh }; pg.els.push(n); V.sel = n.id; ensureBitmap(id); k++; } commit('스티커 넣기'); } });
  // 효과음 팩 (8.x처럼): ZIP이나 그림 여러 장을 왼쪽 효과음 탭에 넣어요. 작업과 따로 이 컴퓨터에 남아서 다른 작업에서도 바로 써요
  addCmd({ id: 'cut.sfxPack', title: '효과음 팩 넣기… (ZIP·그림, 효과음 탭에 남아요)', menu: '컷', group: 'el', words: '효과음 sfx 스티커 zip 묶음', run: pickSfxFiles });
  // 고른 그림으로 컷 채우기: 이 페이지에 빈 컷(견본 등)이 있으면 번호 차례대로 그 컷부터 채워요. 남는 그림(빈 컷이 없으면 전부)은 그 수만큼 컷을 알아서 나눈 새 페이지로
  addCmd({ id: 'cut.auto', title: '고른 그림으로 컷 채우기 (빈 컷부터, 남으면 새 페이지)', menu: '컷', group: 'page', words: '레이아웃 자동 나누기 빈 컷 채우기 견본 자동 배치', enabled: () => picked.size > 0, run: async () => { const sw = await swapEdited(pics()); if (!sw) return; const all = sw.map(id => state.project.media.find(m => m.id === id)).filter(Boolean), ref = pageOf() || { w: 1600, h: 2264 }, PAT = { 1: [1], 2: [1, 1], 3: [1, 2], 4: [2, 2], 5: [2, 1, 2], 6: [2, 2, 2], 7: [2, 3, 2], 8: [3, 2, 3] }; let made = 0;
    const pg0 = pageOf(), bl = pg0 ? blankPanels(pg0) : [], fill = Math.min(bl.length, all.length), ms = all.slice(fill); bl.slice(0, fill).forEach((e, i) => setBase(pg0, e, all[i].id));
    for (let s0 = 0; s0 < ms.length; s0 += 8) { const part = ms.slice(s0, s0 + 8), rows = PAT[part.length], pg = { id: uid('g'), name: `${pages().length + 1}쪽`, w: ref.w, h: ref.h, bg: '#ffffff', els: [] }, m = Math.round(Math.min(pg.w, pg.h) * 0.04), gap = Math.round(m * 0.6);
      // 줄 높이는 그 줄 그림들이 세로로 긴 만큼 더 줘요
      let k = 0; const groups = rows.map(n => { const g2 = part.slice(k, k + n); k += n; return g2; }), want = groups.map(g2 => g2.reduce((a, x) => a + x.h / x.w, 0) / g2.length / g2.length), sum = want.reduce((a, v) => a + v, 0), H = pg.h - 2 * m - gap * (rows.length - 1); let y = m;
      groups.forEach((g2, r) => { const rh = r === rows.length - 1 ? pg.h - m - y : Math.round(H * want[r] / sum), tw = pg.w - 2 * m - gap * (g2.length - 1), asp = g2.map(x => x.w / x.h), as = asp.reduce((a, v) => a + v, 0); let x = m;
        g2.forEach((mm, c) => { const w = c === g2.length - 1 ? pg.w - m - x : Math.round(tw * asp[c] / as); pg.els.push({ id: uid('e'), type: 'panel', x, y, w, h: rh, mediaId: mm.id, ix: 0, iy: 0, is: 1, ...panelLook(pg) }); ensureBitmap(mm.id); x += w + gap; }); y += rh + gap; });
      pages().push(pg); state.project.activePage = pg.id; made++; }
    if (fill) { state.project.activePage = pg0.id; setSel(bl.slice(0, fill).map(e => e.id)); } else V.sel = null;
    commit(fill && made ? '빈 컷 채우기 · 컷 자동 배치' : fill ? '빈 컷 채우기' : '컷 자동 배치');
    toast(fill ? `이 페이지의 빈 컷 ${fill}개를 번호 차례대로 채웠어요.${made ? ` 남는 그림 ${ms.length}장으로 ${made}쪽을 더 만들었어요.` : ''}` : `그림 ${ms.length}장으로 ${made}쪽을 만들었어요.`); } });
  // 요소 복사·붙여넣기: 다른 페이지에도 붙일 수 있어요
  addCmd({ id: 'cut.copy', title: '요소 복사', menu: '컷', group: 'el', keys: 'Ctrl+C', enabled: has, run: () => { keepClip([...group(), ...movable().filter(o => !group().includes(o))]); toast(`요소 ${clip.filter(o => !o.cz).length}개를 복사했어요.`); } });   // 컷에 얹은 자동 흰칠도 같이
  // 붙여넣기: 복사본은 원본과 묶음·이어 붙이기·자동 흰칠이 엉키지 않게 이름표를 새로 받아요. 우클릭 '여기에 붙여넣기'는 누른 자리에
  addCmd({ id: 'cut.paste', title: '요소 붙여넣기', menu: '컷', group: 'el', keys: 'Ctrl+V', enabled: () => !!pageOf() && clip.length > 0, run: at => { const pg = pageOf(), ns = renumber(clip.map(c => JSON.parse(JSON.stringify(c)))), same = clip.some(c => pg.els.some(e => e.x === c.x && e.y === c.y)), b = ns.flatMap(cornersOf);
    const [dx, dy] = at && typeof at.x === 'number' ? [Math.round(at.x - (Math.min(...b.map(q => q[0])) + Math.max(...b.map(q => q[0]))) / 2), Math.round(at.y - (Math.min(...b.map(q => q[1])) + Math.max(...b.map(q => q[1]))) / 2)] : same ? [24, 24] : [0, 0];
    ns.forEach(n => { shift(n, dx, dy); switchEl(n, pg.lv || SRC, fitLang); }); takeClipMedia(); pg.els.push(...ns); const pick0 = ns.filter(n => !n.lock); setSel((pick0.length ? pick0 : ns).map(n => n.id)); V.pan = null; clip = ns.map(n => JSON.parse(JSON.stringify(n))); reveal(ns); commit(ns.length > 1 ? `요소 ${ns.length}개 붙여넣기` : '요소 붙여넣기'); } });   // 다른 말로 볼 때 복사한 대사도 이 페이지의 보는 말로 맞춰요
  // 컷 나누기: 고른 컷을 가로나 세로로 똑같이 나눠요 (사이 틈은 컷 테두리 굵기의 3배)
  // 똑같이 나누기도 자르기와 같이: 그림은 페이지의 같은 자리에 그대로 이어 보이고, 돌린 컷·선으로 자른 컷도 나눠요
  const splitCmd = (id, title, cols, rows) => addCmd({ id, title, menu: '컷', group: 'split', enabled: () => !!elOf() && elOf().type === 'panel', run: () => { const pg = pageOf(), e = elOf(), gap = settings.get('cutGap') ?? Math.max(8, Math.round((e.bw || 4) * 3)), w = (e.w - gap * (cols - 1)) / cols, hh = (e.h - gap * (rows - 1)) / rows, pts = polyOf(e), parts = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const x0 = Math.round(e.x + c * (w + gap)), y0 = Math.round(e.y + r * (hh + gap)), x1 = Math.round(e.x + c * (w + gap) + w), y1 = Math.round(e.y + r * (hh + gap) + hh); let q = e.poly ? clipHalf(clipHalf(clipHalf(clipHalf(pts, -1, 0, -x0), 1, 0, x1), 0, -1, -y0), 0, 1, y1) : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; if (q.length >= 3 && polyArea(q) > 100) parts.push(q); }
    if (parts.length < 2) { toast('컷이 너무 작아서 나누지 못했어요.'); return; } const ids = splitInto(pg, e, parts); V.sel = ids[0]; V.more = null; commit(title); } });
  splitCmd('cut.splitV', '컷을 좌우 둘로 나누기', 2, 1); splitCmd('cut.splitH', '컷을 위아래 둘로 나누기', 1, 2); splitCmd('cut.split3V', '컷을 좌우 셋으로 나누기', 3, 1); splitCmd('cut.split3H', '컷을 위아래 셋으로 나누기', 1, 3); splitCmd('cut.split4', '컷을 넷으로 나누기', 2, 2);
  // 말풍선: 이어 붙이기(겹친 말풍선을 한 덩어리로), 글자에 맞추기, 다르게 그리기, 그 자리에서 고치기
  const selB = () => on() ? group().filter(isB) : [];
  addCmd({ id: 'cut.join', title: '고른 말풍선 이어 붙이기', menu: '컷', group: 'bubble', words: '합치기 연결 union', enabled: () => selB().length > 1, run: () => { const id = uid('j'), bs = selB(), lead = isB(elOf()) ? elOf() : bs[0]; bs.forEach(b => { b.join = id; }); syncLook(lead); commit('말풍선 이어 붙이기'); } });
  addCmd({ id: 'cut.unjoin', title: '이어 붙인 말풍선 떼어 내기', menu: '컷', group: 'bubble', enabled: () => selB().some(b => b.join), run: () => { const pg = pageOf(); selB().forEach(b => { delete b.join; }); pg.els.forEach(b => { if (b.join && joined(pg, b).length < 2) delete b.join; }); commit('말풍선 떼어 내기'); } });
  addCmd({ id: 'cut.fitText', title: '말풍선을 글자에 맞추기', menu: '컷', group: 'bubble', enabled: () => selB().length > 0, run: () => { selB().forEach(e => pinHidden(e, () => fitText(e))); commit('글자에 맞추기'); } });   // forEach의 차례 번호가 fitText의 maxW로 들어가지 않게
  addCmd({ id: 'cut.reseed', title: '말풍선 다르게 그리기', menu: '컷', group: 'bubble', words: '다시 모양 seed', enabled: () => selB().length > 0, run: () => { selB().forEach(b => { b.seed = 1 + Math.floor(Math.random() * 99999); }); commit('다르게 그리기'); } });
  addCmd({ id: 'cut.editText', title: '대사 그 자리에서 고치기', menu: '컷', group: 'bubble', enabled: () => has() && (elOf().type === 'bubble' || elOf().type === 'text'), run: editInPlace });
  addCmd({ id: 'cut.splitText', title: '한 글자씩 나누기', menu: '컷', group: 'bubble', words: '글자 쪼개기 낱자 따로', enabled: () => has() && elOf().type === 'text' && glyphPieces(elOf()).length > 1, run: splitTextEl });
  addCmd({ id: 'cut.dup', title: '요소 복제', menu: '컷', group: 'el', keys: 'Ctrl+D', enabled: has, run: () => { const pg = pageOf(), src = [...group(), ...movable().filter(o => !group().includes(o))], ns = renumber(src.map(e => JSON.parse(JSON.stringify(e)))); ns.forEach(n => shift(n, 24, 24)); pg.els.push(...ns); setSel(ns.filter(n => !n.lock).map(n => n.id)); commit(ns.length > 1 ? `요소 ${ns.length}개 복제` : '요소 복제'); } });
  // 지우기: 잠근 것은 남겨요. 지운 컷에 붙어 있던 자동 흰칠은 함께 지워요
  addCmd({ id: 'cut.delete', title: '요소 지우기', menu: '컷', group: 'el', keys: 'Delete', enabled: has, run: () => { const pg = pageOf(), g = new Set(movable().map(e => e.id)); if (!g.size) { toast('잠근 요소는 지우지 않아요. 지우려면 요소 목록에서 자물쇠를 풀어 주세요.'); return; } pg.els = pg.els.filter(e => !g.has(e.id)); V.sel = null; V.more = null; commit(g.size > 1 ? `요소 ${g.size}개 지우기` : '요소 지우기'); } });
  addCmd({ id: 'cut.overview', title: '페이지 한눈에 보기…', menu: '컷', words: '전체 목록 순서', enabled: () => pages().length > 0, run: overview });
  addCmd({ id: 'cut.sfx', title: '효과음 글자 넣기', menu: '컷', group: 'el', words: '의성어 쾅 sfx', enabled: on, run: () => addSfxText(0) });
  addCmd({ id: 'cut.script', title: '대사 한꺼번에 넣기… (줄마다 말풍선)', menu: '컷', group: 'bubble', words: '대본 붙여넣기 여러 개 script', enabled: on, run: scriptDialog });
  addCmd({ id: 'cut.draft', title: '대사 초안… (제미나이)', menu: '컷', group: 'ai', words: '대본 글쓰기 write', enabled: () => !!pageOf(), run: draftDialog });
  addCmd({ id: 'cut.aiText', title: 'AI로 번역·다듬기… (고른 대사, 후보 셋 중에 고르기)', menu: '컷', group: 'ai', keys: 'Alt+T', words: '번역 다듬기 짧게 반말 존댓말 자연스럽게 translate polish', enabled: () => on() && group().some(e => isTx(e) && String(e.text || '').trim()), run: () => aiTextDialog() });
  addCmd({ id: 'cut.exportLangs', title: '언어별로 한꺼번에 내보내기… (언어마다 폴더)', menu: '컷', group: 'out', words: '번역 언어 일본어 영어 중국어 다국어 language export', enabled: () => !!pageOf(), run: () => langExport(kit()) });
  addCmd({ id: 'cut.translate', title: '대사 번역… (제미나이)', menu: '컷', group: 'ai', words: 'translate 번역', enabled: () => !!pageOf(), run: translateDialog });
  // 빠른 저장도 내보내기 창과 같은 길로 그려요: 글꼴을 기다리고, 한 장으로 못 만드는 길이면 나눠요. 가린 판으로
  addCmd({ id: 'cut.export', title: '이 페이지를 PNG로', menu: '컷', group: 'out', enabled: () => !!pageOf(), run: () => exportPages([pageOf()], { fmt: 'png', k: 1, cut: 0, cover: 'cover' }) });
  addCmd({ id: 'cut.exportAll', title: '모든 페이지 저장…', menu: '컷', group: 'out', enabled: () => pages().length > 0, run: () => exportPages(pages(), { fmt: 'png', k: 1, cut: 0, cover: 'cover' }) });
  addEventListener('keydown', e => {
    // 메뉴가 떠 있으면 화살표·Esc·Space는 메뉴 것이에요 (고른 컷이 움직이거나 고르기가 풀리지 않게. 이미지·영상 작업실처럼)
    if (!cv || document.querySelector('.dlg-back, .menu, #modalRoot .modal-bg') || (e.target.closest && e.target.closest('.menu'))) return; const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (e.code === 'Space' && !typing) { V.space = true; e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (!typing && (e.ctrlKey || e.metaKey) && !e.altKey && pageOf() && ['=', '+', '-', '_'].includes(e.key)) { zoomBy(e.key === '-' || e.key === '_' ? 1 / 1.25 : 1.25); e.preventDefault(); e.stopImmediatePropagation(); return; }   // Ctrl+0·Ctrl+1은 명령(cut.fit·cut.zoom100)이라 단축키 설정에서 바꿀 수 있어요
    if (pend && !typing && !/^(Arrow|Shift|Control|Alt|Meta)/.test(e.key)) flush();   // 다른 일(되돌리기·지우기 등)을 하기 전에, 방금 화살표로 옮긴 것부터 기록해요
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    // 긴 페이지 넘기기: PageUp·PageDown은 한 화면씩, Home·End는 맨 위·맨 아래로
    if (pageOf() && wrap && ['PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) { const H = wrap.clientHeight, pg = pageOf(); if (e.key === 'Home') V.oy = 24; else if (e.key === 'End') V.oy = H - 24 - pg.h * V.zoom; else V.oy += (e.key === 'PageUp' ? 1 : -1) * H * 0.9; draw(); tick(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.key === 'Escape' && V.pan) { V.pan = null; emit(); e.preventDefault(); return; }
    if (e.key === 'Escape' && (V.sel || V.tool !== 'pick')) { V.sel = null; V.more = null; V.tool = 'pick'; V.erase = false; emit(); e.preventDefault(); return; }
    // 가리기 붓 (8.x처럼): E는 지우개, 가리기 도구에서 B는 다시 칠하기. [ ]는 펜·붓·지우개 크기. 글쇠는 한글 자판이어도 자리로 읽어요 (ㄷ → E)
    const bk = baseKey(e);
    if (pageOf() && (bk === '[' || bk === ']') && brushSize()) { const pen = V.tool === 'pen', key = pen ? 'cutPen' : 'cutCover', c = settings.get(key) || {}, v = clamp(Math.round(brushSize() * (bk === ']' ? 1.2 : 1 / 1.2)), pen ? 1 : 4, pen ? 200 : 600); settings.set(key, { ...c, size: v === brushSize() ? v + (bk === ']' ? 1 : -1) : v }); emit(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (pageOf() && bk === 'E') { V.tool = 'cover'; V.erase = true; V.sel = null; V.more = null; emit(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (pageOf() && bk === 'B' && V.tool === 'cover' && V.erase) { V.erase = false; emit(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    const t = TOOLS.find(x => x[2] === bk); if (t) { V.tool = t[0]; V.erase = false; emit(); e.preventDefault(); e.stopImmediatePropagation(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && elOf()) { run('cut.delete'); e.preventDefault(); e.stopImmediatePropagation(); }
    else if (e.key === 'F2' && elOf()) { renameEl(elOf()); e.preventDefault(); e.stopImmediatePropagation(); }
    else if (e.key === 'Enter' && (e.target === cv || e.target === document.body) && elOf() && elOf().type !== 'panel') { editInPlace(); e.preventDefault(); e.stopImmediatePropagation(); }
    else if (/^Arrow/.test(e.key) && elOf()) {   // 화살표: 1칸씩, Shift와 함께면 10칸씩 옮겨요. 그림 옮기기 중이면 컷 안의 그림을, 아니면 고른 것(잠근 것은 빼고)을
      const k = e.shiftKey ? 10 : 1, dx = e.key === 'ArrowLeft' ? -k : e.key === 'ArrowRight' ? k : 0, dy = e.key === 'ArrowUp' ? -k : e.key === 'ArrowDown' ? k : 0, c = elOf();
      if (V.pan === c.id && c.mediaId) { const T = imgOf(c), q = rotPt({ x: dx, y: dy }, 0, 0, -(c.rot || 0)); T.ix = (T.ix || 0) + q.x; T.iy = (T.iy || 0) + q.y; draw(); later('컷 안 그림 옮기기'); }
      else { const list = movable(); if (list.length) { for (const o of list) shift(o, dx, dy); moveHere(list, dx, dy); draw(); later('옮기기'); } else if (Date.now() - (V.lockSaid || 0) > 3000) { V.lockSaid = Date.now(); toast('잠근 요소는 옮기지 않아요. 요소 목록에서 자물쇠를 풀어 주세요.'); } }
      e.preventDefault(); e.stopImmediatePropagation();
    }
  }, true);
  addEventListener('keyup', e => { if (e.code === 'Space') V.space = false; });
  // 무엇이든 새로 누르면 먼저 하던 값 바꾸기·화살표 옮기기를 기록해요 (그래야 되돌리기가 하나씩 돼요)
  // 오른쪽 칸을 누르는 동안 기록 때문에 칸이 새로 그려지면 누르던 단추가 사라져 눌리지 않아요. 그래서 손을 뗀 뒤에 새로 그려요
  addEventListener('pointerdown', e => { down = e.target; if (pend) flush(); }, true);
  const up = () => { down = null; if (V.sideStale) { V.sideStale = false; setTimeout(emit, 0); } }; addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  // 고르는 칸(select)은 누르면 목록이 떠서 손을 뗀 일이 페이지에 오지 않아요(크롬). 값을 고르면 그때 누르기가 끝난 것으로 봐요 (오른쪽 칸이 옛 모양으로 남지 않게)
  addEventListener('change', e => { if (down && down === e.target) up(); }, true);
}
// 이미지 작업실의 글자 레이어도 같은 글꼴 목록·내 글꼴을 써요
export { FONTS, addFontFile, loadLocalFonts, localFonts, loadProjectFonts, SHAPE_KINDS, FRAME_KINDS, lastOf, defLook, styles };
// 요소 하나 그리기 (이미지 작업실의 요소 레이어가 이것으로 구워요): 말풍선은 몸통·꼬리와 대사를, 그 밖에는 컷 페이지에서처럼
export const renderEl = (g, e) => { if (e.type !== 'bubble') return drawEl(g, e); drawBubbles(g, [e]); bubbleText(g, e); };
