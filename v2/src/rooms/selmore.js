// 고른 곳 다루기 (이미지 작업실): 넓히기·좁히기·번지게 하기를 px로 정하고(마지막 값을 기억해요), 고른 곳을 그림판마다 이름 붙여 저장·불러오기,
// 고른 곳 테두리에 선 긋기. 고른 곳 모양 셈은 core/select.js가 하고, 여기는 창과 명령이에요
import { h } from '../ui/dom.js';
import { jo } from '../core/josa.js';
import { state, commit, canvasOf, layerOf, addLayer, ensureBitmap, addMediaFast, pendRec, uid } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd, cmd } from '../core/cmd.js';
import { sel, selFor, selGrowAsync, selFeatherAsync, selMask, selCopy, selStrokeMaskAsync } from '../core/select.js';   // 큰 그림판은 일꾼에서 셈해요 (검수 67)
import { dialog, toast, confirmBox, askText, showMenu, cmdItem, busy } from '../ui/overlay.js';
import { isEl, elToPic, EL_PIC } from './imgels.js';
import { textToPic, moveMask, paintOpt } from './paint.js';

// 고르는 도구 값과 같은 묶음(selOpt)에 둬요: growPx·shrinkPx·featherPx = 마지막에 쓴 px, stroke = { w, color, at, layer }, loadHow = 불러오는 법
const opt = (k, d) => { const o = settings.get('selOpt') || {}; return o[k] === undefined ? d : o[k]; };
const setOpt = (k, v) => settings.set('selOpt', { ...(settings.get('selOpt') || {}), [k]: v });
const mk = (w, hh) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); return c; };
const mediaOf = id => state.project.media.find(m => m.id === id) || null;
const inImage = () => settings.get('room') === 'image';
// 지금 그림판의 고른 곳 (다른 그림판 것이면 비워요)
const here = () => { const c = canvasOf(); if (!c) return null; selFor(c); return c; };
const hasSel = () => { const c = canvasOf(); return !!c && sel.any && sel.id === c.id; };
export const savedOf = c => (c && Array.isArray(c.sels) ? c.sels : []);
const eul = w => jo(w, '을/를');   // 받침에 맞게 ('고른 곳 2'를, '고른 곳 1'을)
const fits = (c, s) => (s.cw || s.w) === c.w && (s.ch || s.h) === c.h;

// px 하나를 묻는 작은 창. 마지막에 쓴 값이 처음에 들어 있어요. 결과 px | null
function askPx(title, key, def, { hint = '', ok = '확인', max = 500 } = {}) {
  return new Promise(res => {
    const i = h('input.text', { type: 'number', min: 1, max, step: 1, value: opt(key, def), 'aria-label': title + ' (px)', style: 'width:96px' });
    let out = null; const take = () => { const v = Math.round(+i.value); if (!(v >= 1)) { i.focus(); i.select(); return false; } out = Math.min(max, v); setOpt(key, out); return true; };
    const d = dialog({ title, onClose: () => res(out), buttons: [{ label: '취소' }, { label: ok, primary: true, run: take }],
      body: h('div', null, h('label.field', null, h('span.field-name', null, '얼마나'), h('span', { style: 'display:flex;gap:6px;align-items:center' }, i, 'px (그림의 점 수)')), hint && h('p.dlg-text', { style: 'margin-top:8px' }, hint)) });
    i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (take()) d.close(); } });
    i.focus(); i.select();
  });
}
// 큰 그림판(400만 화소 넘게)은 셈하는 동안 알림을 띄워 둬요 (셈은 일꾼에서 해서 그동안 화면은 멈추지 않아요)
const STALE = '셈하는 동안 그림판이나 고른 곳이 바뀌어서 하지 않았어요. 다시 해 주세요.';
async function heavy(f) {
  const c = canvasOf(), b = c && c.w * c.h > 4e6 ? busy('고른 곳을 다듬는 중이에요.') : null; if (b) await new Promise(r => setTimeout(r, 40));
  try { return await f(); } finally { if (b) b.done(''); }
}
async function edge(kind) {
  if (!here() || !hasSel()) return;
  if (kind === 'feather') { const n = await askPx('고른 곳 가장자리 번지게', 'featherPx', 8, { ok: '번지게 하기', max: 250, hint: '고른 곳 가장자리가 안팎으로 이만큼 서서히 흐려져요. 위쪽 줄의 경계 흐림과 달리 고른 곳 모양이 바뀌어서, 저장하거나 다른 일을 해도 그대로예요. Ctrl+Z로 되돌려요.' }); if (n && hasSel() && await heavy(() => selFeatherAsync(n)) === 'stale') toast(STALE); return; }
  const up = kind === 'grow', n = await askPx(up ? '고른 곳 넓히기' : '고른 곳 좁히기', up ? 'growPx' : 'shrinkPx', 4, { ok: up ? '넓히기' : '좁히기', max: 1000, hint: up ? '고른 곳 가장자리를 바깥으로 이만큼 넓혀요.' : '고른 곳 가장자리를 안으로 이만큼 줄여요. 그림판 가장자리에 닿은 곳도 줄어요.' });
  if (n && hasSel()) { const r = await heavy(() => selGrowAsync(up ? n : -n)); if (r === 'stale') toast(STALE); else if (!sel.any) toast('너무 많이 좁혀서 고른 곳이 없어졌어요. Ctrl+Z로 되돌려요.'); }
}

// ---- 고른 곳 저장·불러오기 (그림판마다) ----
// c.sels = [{ id, name, mid: 고른 곳 그림(보관함에 안 보이는 그림), x, y: 그림판에서 그 그림 자리, cw, ch: 맞는 그림판 크기 }]
// 그림판을 자르면 자리(x, y)와 크기가 같이 따라가요 (image.js의 cropRect)
const nextName = list => { for (let n = list.length + 1; ; n++) if (!list.some(s => s.name === '고른 곳 ' + n)) return '고른 곳 ' + n; };
export async function saveSel(name) {
  const c = here(); if (!c || !hasSel()) return false;
  const list = savedOf(c); if (name == null) name = await askText('고른 곳 저장 (이 그림판에 이름을 붙여 남겨요)', nextName(list), '저장');
  name = String(name || '').trim().slice(0, 40); if (!name || canvasOf() !== c || !hasSel()) return false;
  const same = list.find(s => s.name === name);
  if (same && !await confirmBox('같은 이름이 있어요', `'${name}'에 지금 고른 곳을 덮어쓸까요?`, '덮어쓰기')) return false;
  const cv = selCopy(); if (!cv) return false;
  const m = addMediaFast(cv, `고른 곳 ${name}.png`, { hidden: true });
  c.sels = [...list.filter(s => s !== same), { id: uid('s'), name, mid: m.id, x: 0, y: 0, cw: c.w, ch: c.h }];
  commit(`고른 곳 저장: ${name}`); toast(`'${name}' 이름으로 저장했어요. 고르기 메뉴의 '저장한 고른 곳 불러오기'로 다시 골라요.`);
  return true;
}
// op: 'new' 새로 고르기 | 'add' 더하기 | 'sub' 빼기 | 'int' 겹친 곳만
export async function loadSel(id, op = 'new') {
  const c = here(), s = savedOf(c).find(x => x.id === id || x.name === id); if (!s) return false;
  const b = await ensureBitmap(s.mid); if (!b) { toast('저장한 고른 곳 그림을 찾지 못했어요.', 'err'); return false; }
  if (canvasOf() !== c) return false; selFor(c);
  const t = mk(c.w, c.h); t.getContext('2d').drawImage(b, s.x || 0, s.y || 0); selMask(op, t);
  if (!fits(c, s)) toast('그림판 크기가 저장할 때와 달라서 자리가 어긋날 수 있어요.');
  else if (!sel.any && op !== 'sub') toast(op === 'int' ? '겹친 곳이 없어서 고른 곳이 비었어요.' : '불러온 고른 곳이 비어 있어요.');
  return true;
}
export function dropSaved(id) {
  const c = canvasOf(), s = savedOf(c).find(x => x.id === id); if (!s) return false;
  const rest = savedOf(c).filter(x => x !== s); if (rest.length) c.sels = rest; else delete c.sels;
  commit(`저장한 고른 곳 지우기: ${s.name}`); return true;
}
const HOWS = [['new', '새로 고르기', '지금 고른 곳 대신'], ['add', '더하기', '지금 고른 곳에 보태요'], ['sub', '빼기', '지금 고른 곳에서 덜어요'], ['int', '겹친 곳만', '지금 고른 곳과 겹치는 곳만 남겨요']];
function loadDlg() {
  const c = here(), list = savedOf(c); if (!c) return;
  if (!list.length) { toast("이 그림판에 저장한 고른 곳이 없어요. 고른 뒤 고르기 메뉴의 '고른 곳 저장…'으로 남겨요."); return; }
  let pick = list[list.length - 1].id, how = sel.any ? opt('loadHow', 'new') : 'new';
  const mark = e => e.target.closest('.choice').querySelectorAll('.choice-item').forEach(x => x.classList.toggle('on', x.contains(e.target)));
  const body = h('div', null,
    h('h3.dlg-sub', null, '무엇을'),
    h('div.choice', { role: 'radiogroup', 'aria-label': '저장한 고른 곳' }, list.map(s => h('label.choice-item' + (s.id === pick ? '.on' : ''), null, h('input', { type: 'radio', name: 'selpick', value: s.id, checked: s.id === pick, onchange: e => { pick = s.id; mark(e); } }), h('span', null, h('b', null, s.name), !fits(c, s) && h('small', null, '그림판 크기가 저장할 때와 달라요'))))),
    h('h3.dlg-sub', null, '어떻게'),
    h('div.choice', { role: 'radiogroup', 'aria-label': '불러오는 법' }, HOWS.map(([v, t, d]) => h('label.choice-item' + (v === how ? '.on' : ''), null, h('input', { type: 'radio', name: 'selhow', value: v, checked: v === how, disabled: v !== 'new' && !sel.any, onchange: e => { how = v; mark(e); } }), h('span', null, h('b', null, t), h('small', null, d))))));
  dialog({ title: '저장한 고른 곳 불러오기', body, buttons: [
    { label: '지우기', danger: true, run: () => { const s = list.find(x => x.id === pick); confirmBox('저장한 고른 곳 지우기', `'${s.name}'${eul(s.name)} 지울까요? Ctrl+Z로 되돌릴 수 있어요.`, '지우기', true).then(y => { if (y) dropSaved(pick); }); } },
    { label: '취소' }, { label: '불러오기', primary: true, run: () => { if (sel.any) setOpt('loadHow', how); loadSel(pick, how); } }] });
}

// ---- 테두리 선 긋기 ----
// o = { w: 굵기 px, color, at: 'out' 바깥쪽 | 'mid' 가운데 | 'in' 안쪽, layer: 새 레이어에 }. 고른 레이어(없으면 새 레이어)에 그어요. 되돌리기 한 번이면 돌아가요
export const strokeSel = o => pendRec((async () => {
  const c = here(); if (!c || !hasSel()) return false;
  let l = layerOf();
  if (l && !o.layer) {
    if (l.locked) { toast('잠긴 레이어예요. 잠금을 풀거나 새 레이어에 그어 주세요.', 'err'); return false; }
    if (l.adjLayer) { toast('보정 레이어에는 선을 그을 수 없어요. 그림 레이어를 고르거나 새 레이어에 그어 주세요.', 'err'); return false; }
    if (!l.visible) { toast('숨긴 레이어예요. 레이어를 보이게 하거나 새 레이어에 그어 주세요.', 'err'); return false; }   // 숨긴 레이어에 그으면 아무것도 안 보여요
  }
  const M = await heavy(() => selStrokeMaskAsync(o.w, o.at)); if (M === 'stale' || canvasOf() !== c || (l && !c.layers.includes(l))) { toast(STALE); return false; }   // 셈하는 동안 바뀌었으면 긋지 않아요
  if (!M) { toast('선이 그림판 밖으로만 나가요.', 'err'); return false; }
  const g = M.cv.getContext('2d'); g.globalCompositeOperation = 'source-in'; g.fillStyle = o.color || '#000000'; g.fillRect(0, 0, M.cv.width, M.cv.height);
  if (!l || o.layer) {   // 새 그리기 레이어 (고른 레이어 바로 위): 원래 그림은 그대로예요
    const t = mk(c.w, c.h); t.getContext('2d').drawImage(M.cv, M.x, M.y);
    const cur = l, m = addMediaFast(t, '테두리 선.png', { hidden: true }); l = addLayer(c, m); l.x = 0; l.y = 0; l.scale = 1; l.name = '테두리 선'; l.paint = true;
    if (cur && c.layers.includes(cur)) { c.layers.splice(c.layers.indexOf(l), 1); c.layers.splice(c.layers.indexOf(cur) + 1, 0, l); if (cur.group) l.group = cur.group; }
    state.project.sel = l.id; commit('고른 곳 테두리 선 긋기'); return true;
  }
  const m = mediaOf(l.mediaId), old = await ensureBitmap(l.mediaId); if (!m || !old) { toast('레이어 그림을 읽지 못했어요.', 'err'); return false; }
  // 선이 레이어 그림 밖으로 나가면 그림을 넓혀요 (돌리거나 뒤집지 않은 레이어만. 돌린 레이어는 그림 안쪽만 그어요)
  const k = l.scale || 1, plain = !((l.rot || 0) % 360) && !l.flipX && !l.flipY; let ox = 0, oy = 0, W = old.width, H = old.height;
  if (plain) {
    const x0 = Math.min(0, Math.floor((M.x - l.x) / k)), y0 = Math.min(0, Math.floor((M.y - l.y) / k)), x1 = Math.max(W, Math.ceil((M.x + M.cv.width - l.x) / k)), y1 = Math.max(H, Math.ceil((M.y + M.cv.height - l.y) / k));
    if ((x1 - x0) * (y1 - y0) <= 8192 * 8192 && x1 - x0 <= 16384 && y1 - y0 <= 16384) { ox = -x0; oy = -y0; W = x1 - x0; H = y1 - y0; }
  }
  const lx = l.x - ox * k, ly = l.y - oy * k, t = mk(W, H), tg = t.getContext('2d'); tg.drawImage(old, ox, oy);
  // 그림판 좌표 → 레이어 그림 좌표 (옮기기·크기·돌리기·뒤집기를 거꾸로). 투명 잠금이면 그려진 곳에만
  tg.setTransform(new DOMMatrix().translate(W / 2, H / 2).scale((l.flipX ? -1 : 1) / k, (l.flipY ? -1 : 1) / k).rotate(-(l.rot || 0)).translate(-(lx + W * k / 2), -(ly + H * k / 2)));
  if (l.lockA) tg.globalCompositeOperation = 'source-atop';
  tg.drawImage(M.cv, M.x, M.y);
  const wasEl = isEl(l), nm = addMediaFast(t, m.name.replace(/\.[a-z0-9]+$/i, '') + ' 테두리.png', { hidden: true });
  if (l.maskId && (ox || oy || W !== old.width || H !== old.height)) l.maskId = (await moveMask(l.maskId, nm, ox, oy, old.width, old.height, l.name)) || l.maskId;   // 가림막도 같은 자리에 남게
  l.mediaId = nm.id; l.x = lx; l.y = ly;
  const wasText = textToPic(l); if (wasEl) elToPic(l);
  commit('고른 곳 테두리 선 긋기'); if (wasText) toast(TEXT_LINE); else if (wasEl) toast(EL_PIC);
  return true;
})());
const TEXT_LINE = '글자 레이어에 선을 그어서 이제 그림이 됐어요. 글자로 고치려면 Ctrl+Z로 되돌려요.';   // TEXT_PIC은 '지워서'라고 해서 따로
const AT = [['out', '바깥쪽', '고른 곳 밖에 그어요'], ['mid', '가운데', '경계에 반씩 걸쳐요'], ['in', '안쪽', '고른 곳 안에 그어요']];
function strokeDlg() {
  const c = here(); if (!c || !hasSel()) return;
  const O = { w: 4, color: paintOpt().color || '#000000', at: 'out', layer: false, ...opt('stroke', {}) }, cur = layerOf(), noLayer = !cur || cur.locked || cur.adjLayer || !cur.visible;
  const wi = h('input.text', { type: 'number', min: 1, max: 500, step: 1, value: O.w, 'aria-label': '선 굵기 (px)', style: 'width:96px' });
  const mark = e => e.target.closest('.choice').querySelectorAll('.choice-item').forEach(x => x.classList.toggle('on', x.contains(e.target)));
  const body = h('div', null,
    h('label.field', null, h('span.field-name', null, '굵기'), h('span', { style: 'display:flex;gap:6px;align-items:center' }, wi, 'px')),
    h('label.field', null, h('span.field-name', null, '색'), h('input', { type: 'color', value: O.color, 'aria-label': '선 색', onchange: e => { O.color = e.target.value; } })),
    h('h3.dlg-sub', null, '자리'),
    h('div.choice', { role: 'radiogroup', 'aria-label': '선 자리' }, AT.map(([v, t, d]) => h('label.choice-item' + (O.at === v ? '.on' : ''), null, h('input', { type: 'radio', name: 'selat', value: v, checked: O.at === v, onchange: e => { O.at = v; mark(e); } }), h('span', null, h('b', null, t), h('small', null, d))))),
    h('label.check', { style: 'margin-top:8px', title: '고른 레이어 바로 위에 투명한 레이어를 만들어 거기에 그어요. 원래 그림은 그대로예요.' }, h('input', { type: 'checkbox', checked: noLayer || !!O.layer, disabled: noLayer, onchange: e => { O.layer = e.target.checked; } }), noLayer ? '새 레이어에 긋기 (그을 수 있는 레이어를 고르지 않았어요)' : '새 레이어에 긋기 (원래 그림은 그대로)'));
  const go = () => { const v = Math.round(+wi.value); if (!(v >= 1)) { wi.focus(); wi.select(); return false; } O.w = Math.min(500, v); setOpt('stroke', { w: O.w, color: O.color, at: O.at, layer: !!O.layer }); strokeSel({ ...O, layer: noLayer || O.layer }); };
  const d = dialog({ title: '고른 곳 테두리 선 긋기', body, buttons: [{ label: '취소' }, { label: '선 긋기', primary: true, run: go }] });
  wi.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (go() !== false) d.close(); } });
  wi.focus(); wi.select();
}

// ---- 위쪽 줄 단추와 명령 ----
const IDS = ['sel.grow', 'sel.shrink', 'sel.feather', '-', 'sel.stroke', '-', 'sel.save', 'sel.load'];
export function selMenu(x, y, owner) {
  const c = canvasOf(), list = savedOf(c);
  showMenu([...IDS.map(id => (id === '-' ? '-' : cmd(id) ? cmdItem(cmd(id)) : null)).filter(Boolean), ...(list.length ? ['-', { head: '저장한 고른 곳 (새로 고르기)' }, ...list.map(s => ({ label: s.name, run: () => loadSel(s.id, 'new') }))] : [])], x, y, owner);
}
export const selMenuBtn = () => h('button.btn.small', { title: '고른 곳을 px만큼 넓히기·좁히기·번지게, 테두리 선 긋기, 이름 붙여 저장·불러오기', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); selMenu(r.left, r.bottom + 2, e.currentTarget); } }, '다듬기 ▾');
export function selCmds() {
  const can = () => inImage() && hasSel();
  addCmd({ id: 'sel.grow', title: '고른 곳 넓히기…', menu: '고르기', group: 'edge', words: '확장 키우기 크게 넓게 expand grow 픽셀 px', enabled: can, run: () => edge('grow') });
  addCmd({ id: 'sel.shrink', title: '고른 곳 좁히기…', menu: '고르기', group: 'edge', words: '축소 줄이기 작게 좁게 contract shrink 픽셀 px', enabled: can, run: () => edge('shrink') });
  addCmd({ id: 'sel.feather', title: '고른 곳 가장자리 번지게…', menu: '고르기', group: 'edge', words: '번짐 페더 feather 부드럽게 흐리게 경계 흐림 가장자리 픽셀 px', enabled: can, run: () => edge('feather') });
  addCmd({ id: 'sel.stroke', title: '고른 곳 테두리 선 긋기…', menu: '고르기', group: 'line', words: '테두리 외곽선 윤곽선 선 stroke 스트로크 아웃라인 굵기 바깥쪽 안쪽 가운데 누끼 흰 테두리', enabled: can, run: strokeDlg });
  addCmd({ id: 'sel.save', title: '고른 곳 저장…', menu: '고르기', group: 'keep', words: '저장 이름 기억 남기기 채널 알파 save selection 다시 고르기', enabled: can, run: () => saveSel() });
  addCmd({ id: 'sel.load', title: '저장한 고른 곳 불러오기…', menu: '고르기', group: 'keep', words: '불러오기 저장한 이름 채널 load 더하기 빼기 겹친 곳 교차 합치기 다시 고르기', enabled: () => inImage() && savedOf(canvasOf()).length > 0, run: loadDlg });
}
