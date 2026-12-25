// 영상 작업실: 장면 색 보정. 장면마다 보정 값(x.adj)을 숫자로만 남기고 그릴 때 입혀요 (원본 그림·영상은 그대로).
// 값의 모양과 그리는 법은 이미지 작업실의 보정과 같아요 (밝기·대비·채도·색온도·곡선·색깔별·효과·필터 파일). 그래서 이미지 작업실에서 복사한 보정도 붙여 넣을 수 있어요.
// 그림 장면·움직임 장면·영상 클립 모두, 미리보기와 내보내기가 같은 길(video.js의 drawScene → drawAdj)로 그려요.
import { h } from '../ui/dom.js';
import { commit, emit, ensureBitmap, ensureBitmapQuiet, addMedia, pendRec } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd } from '../core/cmd.js';
import { toast, showMenu } from '../ui/overlay.js';
import { ADJ, TONE, ADJ_LOOKS, myAdjLooks, cleanAdj, adjBase, adjClipboard } from './image.js';
import { advOn, advRun, cubeWait, cubeOf, glOk, glMax, parseCube, cubePng, CM_KEYS } from './adjfx.js';
import { myLuts } from './adjmore.js';

let C = null, clipA = null;   // C = video.js가 넘겨주는 것, clipA = 복사해 둔 보정 값
export const adjOf = x => (x && x.adj && Object.keys(x.adj).length ? x.adj : null);
// 장면에 넣을 수 있는 값만: 0인 값과 '다른 그림 색에 맞추기'(그 그림에만 맞는 값)는 빼요
const clean = a => { const o = { ...(a || {}) }; for (const k of CM_KEYS) delete o[k]; return cleanAdj(o, false); };
export function putAdj(x, a) { const v = clean(a); if (v) x.adj = v; else delete x.adj; }
const mk = (w, hh) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; return c; };
// 보정을 입힌 그림 (W×H). px = 이 그림 1칸이 1080p 화면에서 몇 칸인지 (필름 알갱이가 미리보기와 내보낸 영상에서 같은 굵기로 보이게)
function make(pic, W, H, a, seed, px) {
  const t = mk(W, H), tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high'; tg.drawImage(pic, 0, 0, W, H);
  let out = adjBase(t, a);   // 밝기·대비·채도·색조·톤(노출·색온도·곡선 …)
  if (advOn(a) && !cubeWait(a)) { const r = advRun(null, () => out, W, H, a, { px, ref: Math.min(W, H), seed }); if (r) out = r; }   // 색깔별·효과·필터 파일 (그래픽카드 계산)
  return out;
}
// 그림 장면은 보정한 그림을 몇 장 들고 있어요 (같은 그림을 장마다 다시 계산하지 않게). 영상 클립은 장마다 화면이 달라서 매번 계산해요
const DONE = new Map(), KEEP = 6;
// drawScene이 그림을 그리는 자리에서 불러요 (g는 그림 가운데로 옮겨져 있어요). 보정이 없으면 false를 돌려줘서 원래대로 그려요
export function drawAdj(g, x, b, G, w, hh) {
  const a = adjOf(x); if (!a) return false;
  const pic = b.pic || b, sw = b.width, sh = b.height, dw = G.hw * 2, dh = G.hh * 2; if (!(sw > 0 && sh > 0 && dw > 0.5 && dh > 0.5)) return false;
  // 그려지는 크기로만 계산해요 (원본보다 크게는 안 해요)
  const k = Math.min(1, dw / sw, Math.min(glMax(), 2600) / Math.max(sw, sh)), W = Math.max(1, Math.round(sw * k)), H = Math.max(1, Math.round(sh * k)), still = !b.pic;
  const key = W + 'x' + H + '|' + JSON.stringify(a); let hit = still ? DONE.get(pic) : null, c = hit && hit.key === key ? hit.c : null;
  if (hit && c) { DONE.delete(pic); DONE.set(pic, hit); }
  if (!c) {
    c = make(pic, W, H, a, x.id, dw / W * 1080 / Math.max(1, Math.min(w, hh)));
    if (cubeWait(a)) cubeOf(a.lut);   // 필터 파일을 읽는 중: 다 읽으면 다시 그려져요
    else if (still) { DONE.delete(pic); DONE.set(pic, { key, c }); while (DONE.size > KEEP) DONE.delete(DONE.keys().next().value); }
  }
  if (a.blur) g.filter = `blur(${(a.blur * dw / sw).toFixed(2)}px)`;   // 흐림은 그림 크기에 견줘서 (미리보기와 내보낸 영상이 같게)
  g.imageSmoothingQuality = 'high'; g.drawImage(c, -G.hw, -G.hh, dw, dh); if (a.blur) g.filter = 'none';
  return true;
}
// 내보내기 전에: 장면이 쓰는 필터 파일을 올려 둬요 (첫 장이 필터 없이 나오지 않게)
export const adjLoad = s => Promise.all([...new Set((s.scenes || []).map(x => x.adj && x.adj.lut).filter(Boolean))].map(id => ensureBitmapQuiet(id).then(() => cubeOf(id))));

// ---- 오른쪽 칸 ----
const MORE = [['clarity', '또렷하게', -100, 100], ['fade', '색 바램', 0, 100], ['grain', '필름 알갱이', 0, 100]];
const FIRST = ['bright', 'contrast', 'sat', 'temp', 'exposure', 'hl', 'sh'];
const allKeys = () => [...ADJ, ...TONE, ...MORE];
const targets = () => (C && C.inRoom() && C.seqOf() ? C.picTargets() : []);
function applyLook(L, a, name) { L.forEach(x => putAdj(x, { ...a, blur: x.adj && x.adj.blur })); commit('장면 색 보정: ' + name); }
// .cube 필터 파일 불러오기: 이미지 작업실과 같은 '내 필터 목록'에 남고, 고른 장면에 바로 넣어요
function lutPick(L) {
  const inp = h('input', { type: 'file', accept: '.cube,text/plain' });
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) pendRec(lutAdd(f, L)); };
  inp.click();
}
async function lutAdd(file, L) {
  let T; try { T = parseCube(await file.text()); } catch (e) { toast(e && e.message === '1d' ? '이 필터 파일은 쓸 수 없는 종류예요. 보정 프로그램에서 색 보정용으로 내보낸 다른 .cube 파일을 넣어 주세요.' : `'${file.name}' 파일을 필터로 읽지 못했어요. 보정 프로그램에서 내보낸 .cube 필터 파일인지 봐 주세요.`, 'err'); return; }
  const name = file.name.replace(/\.cube$/i, '').trim().slice(0, 30) || '필터';
  const m = await addMedia(new File([await cubePng(T)], name + '.cube.png', { type: 'image/png' }), null, { hidden: true, lut: T.n });
  await ensureBitmap(m.id);
  settings.set('adjLuts', [{ id: m.id, name }, ...myLuts().filter(x => x.name !== name)].slice(0, 40));
  useLut(L, m.id, name); toast(`'${name}' 필터를 넣었어요. 다음부터는 필터 목록에서 바로 골라요.`);
}
function useLut(L, id, name) {
  L.forEach(x => { const a = { ...(x.adj || {}) }; if (id) { if (a.lut !== id) delete a.lutA; a.lut = id; a.lutN = name; } else { delete a.lut; delete a.lutN; delete a.lutA; } putAdj(x, a); });
  commit(id ? '장면 필터 파일: ' + name : '장면 필터 파일 빼기');
}
// U = video.js의 칸 만드는 도구 { fold, btn, cbtn, draw }. 여러 장면을 골랐으면 한꺼번에 바꿔요
export function colorRows(U, s, one, many) {
  const x0 = many[0], a0 = x0.adj || {}, on = many.some(adjOf), ALL = allKeys();
  const slider = ([k, label, min, max], def = 0) => { const v = a0[k] ?? def, out = h('span.field-unit', null, String(v));
    return h('label.field', null, h('span.field-name.w', null, label), h('input.range', { type: 'range', min, max, step: 1, value: v, 'aria-label': '장면 ' + label,
      oninput: e => { many.forEach(x => { (x.adj || (x.adj = {}))[k] = +e.target.value; }); out.textContent = e.target.value; U.draw(); },   // 끄는 동안은 화면만 다시 그리고
      onchange: () => { many.forEach(x => putAdj(x, x.adj)); commit('장면 색 보정: ' + label); } }), out); };   // 손을 떼면 한 번 기록해요
  const looks = [...ADJ_LOOKS.map(([n, a]) => [n, a]), ...myAdjLooks().map(x => [x.name, x.v])], L = myLuts(), cur = a0.lut, known = L.some(x => x.id === cur);
  const lutSel = h('select.text', { 'aria-label': '장면 필터 파일', onchange: e => { const v = e.target.value, x = L.find(y => y.id === v); useLut(many, v, x ? x.name : a0.lutN); } },
    h('option', { value: '', selected: !cur }, '필터 없음'), ...L.map(x => h('option', { value: x.id, selected: x.id === cur }, x.name)), cur && !known ? h('option', { value: cur, selected: true }, a0.lutN || '필터') : null);
  const extra = Object.keys(a0).some(k => ['curve', 'cr', 'cg', 'cb', 'lv', 'lvR', 'lvG', 'lvB', 'hsl', 'stA'].includes(k));
  return [U.fold('color', '색 보정' + (on ? ' ● 켜짐' : ''), [
    h('label.field', null, h('span.field-name.w', null, '프리셋'), h('select.text', { 'aria-label': '장면 보정 프리셋', onchange: e => { const P = looks[+e.target.value]; if (P) applyLook(many, P[1], P[0]); } }, h('option', { value: -1, selected: true }, '골라서 한 번에 입히기…'), ...looks.map(([n], i) => h('option', { value: i }, n)))),
    ...ALL.filter(q => FIRST.includes(q[0])).sort((p, q) => FIRST.indexOf(p[0]) - FIRST.indexOf(q[0])).map(q => slider(q)),
    U.fold('colorMore', '더 많은 보정 (활기·선명하게·필름 알갱이·흐림 …)', ALL.filter(q => !FIRST.includes(q[0])).map(q => slider(q)), false),
    h('label.field', null, h('span.field-name.w', null, '필터'), lutSel),
    cur ? slider(['lutA', '필터 세기', 0, 100], 100) : null,
    h('div.btn-row', null, U.btn('.cube 필터 불러오기…', () => lutPick(many), '사진 앱·영상 편집에서 쓰는 .cube 필터(LUT) 파일을 불러와 고른 장면에 넣어요'), U.cbtn('보정 복사', 'video.adjCopy'), U.cbtn('붙여넣기', 'video.adjPaste')),
    h('div.btn-row', null, U.cbtn('보정을 모든 장면에 같게', 'video.adjAll'), U.cbtn('보정 없애기', 'video.adjReset')),
    extra ? h('p.panel-note', null, '이 장면에는 이미지 작업실에서 가져온 보정(곡선·색깔별·분할 톤)도 들어 있어요.') : null,
    glOk() ? null : h('p.panel-note', { style: 'color:var(--bad)' }, '이 컴퓨터에서는 그래픽카드 계산을 쓸 수 없어서 또렷하게·필름 알갱이·색 바램·필터 파일이 화면에 안 보여요.'),
    h('p.panel-note', null, '원본은 그대로 두고 이 장면에만 입혀요. 곡선·색깔별 같은 더 세밀한 보정은 이미지 작업실에서 보정을 복사해 와서 여기에 붙여 넣을 수 있어요.')], on)];
}
export function colorInit(ctx) {
  C = ctx; const src = () => targets().find(adjOf), pasteVal = () => clipA || adjClipboard();
  addCmd({ id: 'video.adjCopy', title: '장면 색 보정 복사', menu: null, group: 'pic', keys: 'Ctrl+Alt+C', words: '보정 값 복사 색감 필터 copy', enabled: () => !!src(), run: () => { clipA = JSON.parse(JSON.stringify(src().adj)); emit(); toast('색 보정을 복사했어요. 다른 장면을 고르고 붙여 넣어요.'); } });
  addCmd({ id: 'video.adjPaste', title: '장면 색 보정 붙여넣기', menu: null, group: 'pic', keys: 'Ctrl+Alt+V', words: '보정 값 붙여넣기 색감 필터 paste', enabled: () => !!pasteVal() && targets().length > 0, run: () => { const a = pasteVal(), L = targets(); L.forEach(x => putAdj(x, JSON.parse(JSON.stringify(a)))); commit('색 보정 붙여넣기'); toast(L.length > 1 ? `장면 ${L.length}개에 색 보정을 붙여 넣었어요.` : '색 보정을 붙여 넣었어요.'); } });
  addCmd({ id: 'video.adjAll', title: '장면 색 보정을 모든 장면에 같게', menu: null, group: 'pic', words: '보정 한꺼번에 전체 색감 통일 모든 장면', enabled: () => !!src() && C.seqOf().scenes.length > 1, run: () => { const s = C.seqOf(), a = src().adj; s.scenes.forEach(x => putAdj(x, JSON.parse(JSON.stringify(a)))); commit('색 보정 모든 장면에'); toast(`장면 ${s.scenes.length}개에 같은 색 보정을 입혔어요.`); } });
  addCmd({ id: 'video.adjReset', title: '장면 색 보정 없애기', menu: null, group: 'pic', words: '보정 초기화 원래 색 처음으로', enabled: () => targets().some(adjOf), run: () => { targets().forEach(x => { delete x.adj; }); commit('색 보정 없애기'); } });
  addCmd({ id: 'video.adjLooks', title: '장면 색 보정 프리셋…', menu: null, group: 'pic', words: '필터 색감 룩 look preset 영화 필름 빈티지 따뜻하게 흑백 장면 보정', enabled: () => targets().length > 0, run: () => { const L = targets(), mine = myAdjLooks();
    showMenu([{ head: '장면 색 보정 프리셋' }, ...ADJ_LOOKS.map(([n, a]) => ({ label: n, run: () => applyLook(L, a, n) })), ...(mine.length ? ['-', { head: '내 프리셋' }, ...mine.map(x => ({ label: x.name, run: () => applyLook(L, x.v, x.name) }))] : [])], innerWidth / 2 - 90, 120); } });
}
export const adjClipNow = () => clipA;   // 시험용
