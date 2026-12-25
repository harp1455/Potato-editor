// 뒤틀기: 붓으로 그림을 밀고, 부풀리고, 오므리고, 돌려요. 결과는 새 그림으로 바꿔 끼우고 원본은 보관함에 남아요.
// 창 안에서는 8.x처럼 Ctrl+Z로 한 획씩 되돌리고, '원래 그림 보기'를 누르고 있으면 고치기 전 그림이 보여요.
import { h } from './dom.js';
import { state, commit, layerOf, addMedia, ensureBitmap, pendRec } from '../core/store.js';
import { addCmd, baseKey } from '../core/cmd.js';
import { dialog, toast, busy } from './overlay.js';
import { picLayer } from '../rooms/image.js';
import { isText } from '../rooms/paint.js';

const STEP = 4;   // 밀린 정도를 적어 두는 격자 간격 (그림 픽셀)
// 밀린 정도 표: 결과의 (x, y)는 원본의 (x + dx, y + dy)에서 색을 가져와요
export function makeField(W, H) { const gw = Math.ceil(W / STEP) + 1, gh = Math.ceil(H / STEP) + 1; return { W, H, gw, gh, dx: new Float32Array(gw * gh), dy: new Float32Array(gw * gh) }; }
const samp = (a, F, gx, gy) => { gx = Math.min(F.gw - 1.001, Math.max(0, gx)); gy = Math.min(F.gh - 1.001, Math.max(0, gy)); const x = gx | 0, y = gy | 0, fx = gx - x, fy = gy - y, i = y * F.gw + x; return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + F.gw] * (1 - fx) + a[i + F.gw + 1] * fx) * fy; };
// 붓질 한 번: (px, py)에서 반지름 R 안을 mode대로 바꿔요. (mx, my)는 붓이 움직인 만큼, ccw = 돌리기를 반대 방향으로
export function stroke(F, mode, px, py, R, k, mx, my, ccw) {
  const x0 = Math.max(0, Math.floor((px - R) / STEP)), x1 = Math.min(F.gw - 1, Math.ceil((px + R) / STEP)), y0 = Math.max(0, Math.floor((py - R) / STEP)), y1 = Math.min(F.gh - 1, Math.ceil((py + R) / STEP));
  if (x1 < x0 || y1 < y0) return;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, nx = new Float32Array(bw * bh), ny = new Float32Array(bw * bh);
  for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
    const i = gy * F.gw + gx, j = (gy - y0) * bw + (gx - x0), X = gx * STEP, Y = gy * STEP, d2 = ((X - px) ** 2 + (Y - py) ** 2) / (R * R);
    if (d2 >= 1) { nx[j] = F.dx[i]; ny[j] = F.dy[i]; continue; }
    const w = (1 - d2) * (1 - d2) * k;
    if (mode === 'restore') { nx[j] = F.dx[i] * (1 - w); ny[j] = F.dy[i] * (1 - w); continue; }
    // 이 자리가 색을 가져올 곳을 (sx, sy)만큼 옮겨요. 이미 밀린 것 위에 겹쳐지게 옮긴 자리의 값을 읽어 와요
    let sx, sy;
    if (mode === 'push') { sx = -mx * w; sy = -my * w; }
    else if (mode === 'twirl') { const a = -w * 0.1 * (ccw ? -1 : 1), cs = Math.cos(a), sn = Math.sin(a), ex = X - px, ey = Y - py; sx = ex * cs - ey * sn - ex; sy = ex * sn + ey * cs - ey; }   // 가운데로 갈수록 많이 돌아요
    else { const s = (mode === 'bloat' ? -1 : 1) * w * 0.18; sx = (X - px) * s; sy = (Y - py) * s; }
    nx[j] = samp(F.dx, F, (X + sx) / STEP, (Y + sy) / STEP) + sx; ny[j] = samp(F.dy, F, (X + sx) / STEP, (Y + sy) / STEP) + sy;
  }
  for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) { const i = gy * F.gw + gx, j = (gy - y0) * bw + (gx - x0); F.dx[i] = nx[j]; F.dy[i] = ny[j]; }
}
// 밀린 정도 표대로 그림을 다시 그려요. out과 src는 같은 비율이면 크기가 달라도 돼요 (미리 보기는 작게)
export function warp(F, src, out) {
  const sw = src.width, sh = src.height, ow = out.width, oh = out.height, S = src.data, O = out.data, kx = F.W / ow, ky = F.H / oh, rx = sw / F.W, ry = sh / F.H;
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const X = (x + 0.5) * kx, Y = (y + 0.5) * ky, gx = X / STEP, gy = Y / STEP;
    let u = (X + samp(F.dx, F, gx, gy)) * rx - 0.5, v = (Y + samp(F.dy, F, gx, gy)) * ry - 0.5;
    u = Math.min(sw - 1.001, Math.max(0, u)); v = Math.min(sh - 1.001, Math.max(0, v));
    const ux = u | 0, vy = v | 0, fx = u - ux, fy = v - vy, a = (vy * sw + ux) * 4, b = a + 4, c = a + sw * 4, d = c + 4, o = (y * ow + x) * 4;
    const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
    // 투명한 가장자리에서 색이 번지지 않게 알파를 곱해서 섞어요
    const A = S[a + 3] * w00 + S[b + 3] * w10 + S[c + 3] * w01 + S[d + 3] * w11;
    if (A < 0.5) { O[o] = O[o + 1] = O[o + 2] = O[o + 3] = 0; continue; }
    for (let ch = 0; ch < 3; ch++) O[o + ch] = (S[a + ch] * S[a + 3] * w00 + S[b + ch] * S[b + 3] * w10 + S[c + ch] * S[c + 3] * w01 + S[d + ch] * S[d + 3] * w11) / A;
    O[o + 3] = A;
  }
  return out;
}

// 붓 종류 (8.x처럼 글쇠 하나로 바꿔요)
const MODES = [['push', '밀기', 'W', '끄는 쪽으로 그림을 밀어요.'], ['bloat', '부풀리기', 'B', '누르고 있는 곳이 커져요.'], ['pinch', '오므리기', 'S', '누르고 있는 곳이 작아져요.'], ['twirl', '돌리기', 'C', '누르고 있는 곳이 소용돌이처럼 돌아요.'], ['restore', '되돌리기', 'R', '문지른 곳을 원래대로 돌려요.']];
const O = { mode: 'push', size: 0, power: 60, ccw: false };   // 붓 값은 창을 다시 열어도 그대로예요 (크기는 그림마다 맞춰요)
// 고칠 레이어: 고른 레이어, 아무것도 안 골랐으면 하나뿐인 그림
const target = () => { const l = layerOf() || picLayer(); return l && !l.locked && state.project.media.some(m => m.id === l.mediaId) ? l : null; };
async function open() {
  const l = target(); if (!l) return;
  const bmp = await ensureBitmap(l.mediaId), W = bmp.width, H = bmp.height, m = state.project.media.find(x => x.id === l.mediaId);
  const full = document.createElement('canvas'); full.width = W; full.height = H; const fg = full.getContext('2d', { willReadFrequently: true }); fg.drawImage(bmp, 0, 0);
  const pk = Math.min(1, 720 / Math.max(W, H)), pw = Math.max(1, Math.round(W * pk)), ph = Math.max(1, Math.round(H * pk));
  const small = document.createElement('canvas'); small.width = pw; small.height = ph; const sg = small.getContext('2d', { willReadFrequently: true }); sg.imageSmoothingQuality = 'high'; sg.drawImage(bmp, 0, 0, pw, ph);
  const srcS = sg.getImageData(0, 0, pw, ph), F = makeField(W, H), maxR = Math.max(16, Math.round(Math.max(W, H) / 2));
  if (!O.size || O.size > maxR) O.size = Math.round(Math.max(W, H) / 8);
  // 레이어를 뒤집어 두었으면 창에서도 뒤집힌 그대로 보여요 (그림판에서 보던 모양대로 고치게)
  const fx = !!l.flipX, fy = !!l.flipY, view = h('canvas.liq-view', { width: pw, height: ph, 'aria-label': '뒤틀 그림', style: fx || fy ? `transform:scale(${fx ? -1 : 1},${fy ? -1 : 1})` : null }), vg = view.getContext('2d'), outS = vg.createImageData(pw, ph);
  // 한 번 되돌리기: 누를 때마다 밀린 정도 표를 적어 둬요 (8.x처럼 40번까지, 아주 큰 그림은 메모리에 맞게 덜)
  const cap = Math.max(8, Math.min(40, Math.floor(160e6 / (F.dx.length * 8)))), undo = [], redo = [];
  const snap = () => ({ dx: F.dx.slice(), dy: F.dy.slice() }), put = v => { F.dx.set(v.dx); F.dy.set(v.dy); };
  const remember = () => { undo.push(snap()); if (undo.length > cap) undo.shift(); redo.length = 0; };
  const changed = () => F.dx.some(v => Math.abs(v) > 0.01) || F.dy.some(v => Math.abs(v) > 0.01);
  let cursor = null, raf = 0, timer = 0, orig = false, down = false;
  const paint = () => {
    raf = 0; vg.putImageData(orig ? srcS : warp(F, srcS, outS), 0, 0);
    if (cursor && !orig) { const r = O.size * pk; vg.lineWidth = 1; vg.strokeStyle = '#fff'; vg.beginPath(); vg.arc(cursor.x * pk, cursor.y * pk, r, 0, Math.PI * 2); vg.stroke(); vg.strokeStyle = 'rgba(0,0,0,.6)'; vg.beginPath(); vg.arc(cursor.x * pk, cursor.y * pk, r + 1, 0, Math.PI * 2); vg.stroke(); }
    btnUndo.disabled = !undo.length; btnReset.disabled = !changed();
  };
  const ask = () => { if (!raf) raf = requestAnimationFrame(paint); };
  const at = e => { const r = view.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H; return { x: fx ? W - x : x, y: fy ? H - y : y }; };
  const ccw = () => O.ccw !== (fx !== fy);   // 뒤집힌 레이어는 도는 방향도 화면에 보이는 대로
  view.addEventListener('pointermove', e => { if (!e.buttons) { cursor = at(e); ask(); } });
  view.addEventListener('pointerleave', () => { cursor = null; ask(); });
  view.addEventListener('wheel', e => { if (!e.altKey && !e.ctrlKey) return; e.preventDefault(); setSize(O.size * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); cursor = at(e); ask(); }, { passive: false });   // Alt·Ctrl+휠로 붓 크기
  view.addEventListener('pointerdown', e => {
    if (e.button !== 0 || orig) return; e.preventDefault(); view.setPointerCapture(e.pointerId);
    remember(); down = true; let last = at(e); cursor = last;
    const hold = () => { if (O.mode !== 'push') { stroke(F, O.mode, last.x, last.y, O.size, O.power / 100, 0, 0, ccw()); ask(); } };
    hold(); timer = setInterval(hold, 40);
    const move = ev => { const p = at(ev); if (O.mode === 'push') stroke(F, 'push', p.x, p.y, O.size, O.power / 100, p.x - last.x, p.y - last.y); last = p; cursor = p; ask(); };
    const up = () => { down = false; clearInterval(timer); view.removeEventListener('pointermove', move); view.removeEventListener('pointerup', up); view.removeEventListener('pointercancel', up); ask(); };
    view.addEventListener('pointermove', move); view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  });
  const modes = h('div.seg', { role: 'radiogroup', 'aria-label': '붓 종류' });
  const setMode = v => { O.mode = v; drawModes(); ccwRow.hidden = v !== 'twirl'; };
  const drawModes = () => modes.replaceChildren(...MODES.map(([v, t, k, d]) => h('button' + (O.mode === v ? '.on' : ''), { title: `${d} (${k})`, role: 'radio', 'aria-checked': String(O.mode === v), onclick: () => setMode(v) }, t)));
  const sizeIn = h('input.range', { type: 'range', min: 8, max: maxR, value: O.size, 'aria-label': '붓 크기', title: '[ ] 글쇠나 Alt+휠로도 바꿔요', oninput: e => { O.size = +e.target.value; } });
  const setSize = v => { O.size = Math.round(Math.min(maxR, Math.max(8, v))); sizeIn.value = O.size; };
  const ccwRow = h('label.check', { hidden: O.mode !== 'twirl' }, h('input', { type: 'checkbox', checked: O.ccw, onchange: e => { O.ccw = e.target.checked; } }), '돌리기를 반대 방향으로');
  const doUndo = () => { if (down || !undo.length) return; redo.push(snap()); put(undo.pop()); ask(); };
  const doRedo = () => { if (down || !redo.length) return; undo.push(snap()); put(redo.pop()); ask(); };
  const btnUndo = h('button.btn.small', { title: '마지막 한 획을 되돌려요 (Ctrl+Z). 다시 하기는 Ctrl+Shift+Z예요.', disabled: true, onclick: doUndo }, '한 번 되돌리기');
  const btnReset = h('button.btn.small', { title: '고친 곳을 모두 원래대로 돌려요. 이것도 한 번 되돌리기로 살릴 수 있어요.', disabled: true, onclick: () => { if (!changed()) return; remember(); F.dx.fill(0); F.dy.fill(0); ask(); } }, '모두 되돌리기');
  const showO = on => { if (orig === on) return; orig = on; btnOrig.classList.toggle('on', on); ask(); };
  const btnOrig = h('button.btn.small', { title: '누르고 있는 동안 고치기 전 그림을 보여 줘요 (\\ 글쇠를 누르고 있어도 돼요)', onpointerdown: e => { e.preventDefault(); showO(true); }, onpointerup: () => showO(false), onpointerleave: () => showO(false), onpointercancel: () => showO(false) }, '원래 그림 보기');
  drawModes();
  // 창이 떠 있는 동안 글쇠: W·B·S·C·R 붓 종류, [ ] 붓 크기, Ctrl+Z 한 번 되돌리기, \ 원래 그림 보기
  const key = e => {
    if ([...document.querySelectorAll('.dlg-back')].at(-1) !== d.el.parentNode) return;
    const t = e.target; if (t && (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !/^(range|checkbox)$/.test(t.type)))) return;
    const c = e.ctrlKey || e.metaKey, bk = baseKey(e), k = bk.toLowerCase(), stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };   // 한글 자판이어도 자리로 읽어요 (ㅈ → W)
    if (c && k === 'z') { stop(); if (e.shiftKey) doRedo(); else doUndo(); return; }
    if (c && k === 'y') { stop(); doRedo(); return; }
    if (c || e.altKey) return;
    if (bk === '\\') { stop(); showO(true); return; }
    if (bk === '[' || bk === ']') { stop(); setSize(O.size * (bk === ']' ? 1.2 : 1 / 1.2)); ask(); return; }
    const md = MODES.find(q => q[2].toLowerCase() === k); if (md) { stop(); setMode(md[0]); }
  };
  const keyUp = e => { if (baseKey(e) === '\\') showO(false); };
  document.addEventListener('keydown', key, true); document.addEventListener('keyup', keyUp, true);
  const apply = async () => {
    if (!changed()) return;
    const b = busy('뒤튼 그림을 만드는 중이에요.');
    try {
      await new Promise(r => setTimeout(r, 30));
      const out = warp(F, fg.getImageData(0, 0, W, H), fg.createImageData(W, H)); fg.putImageData(out, 0, 0);
      const nm = await addMedia(new File([await new Promise(r => full.toBlob(r, 'image/png'))], `${m.name.replace(/\.[a-z0-9]+$/i, '')} 뒤틀기.png`, { type: 'image/png' }), m.folder || null, { hidden: true });
      await ensureBitmap(nm.id); l.mediaId = nm.id;
      const wasText = isText(l); if (wasText) delete l.text;   // 글자를 뒤틀면 그림이 돼요 (다시 구우면 뒤튼 모양이 사라지니까요)
      const wasEl = !!(l.el && l.elm === m.id); if (l.el) { delete l.el; delete l.elm; delete l.ek; }   // 말풍선·도형도 마찬가지 (이미 그림이 된 것은 알리지 않아요)
      commit('뒤틀기'); if (wasText || wasEl) toast(`${wasText ? '글자를' : '말풍선·도형을'} 뒤틀어서 이제 그림이 됐어요. 다시 고치려면 Ctrl+Z로 되돌려요.`);
    } catch (e) { toast('뒤틀기: ' + (e.message || '실패했어요'), 'err'); }
    finally { b.done(); }
  };
  const d = dialog({ title: '뒤틀기', wide: true, onClose: () => { clearInterval(timer); cancelAnimationFrame(raf); document.removeEventListener('keydown', key, true); document.removeEventListener('keyup', keyUp, true); },
    body: h('div.liq', null, h('div.liq-stage', null, view),
      h('div.liq-side', null, modes, ccwRow,
        h('label.field', null, h('span.field-name.w', null, '붓 크기'), sizeIn),
        h('label.field', null, h('span.field-name.w', null, '세기'), h('input.range', { type: 'range', min: 5, max: 100, value: O.power, 'aria-label': '세기', oninput: e => { O.power = +e.target.value; } })),
        h('div.btn-row', null, btnUndo, btnReset, btnOrig),
        h('p.dlg-text', null, '그림 위를 끌어서 모양을 바꿔요. 부풀리기·오므리기·돌리기는 누르고 있는 동안 계속 돼요. W·B·S·C·R로 붓을, [ ]로 크기를 바꾸고, Ctrl+Z로 한 획씩 되돌려요.'))),
    buttons: [{ label: '취소' }, { label: '이대로 바꾸기', primary: true, run: () => { pendRec(apply()); } }] });   // 만드는 사이에 누른 Ctrl+Z는 뒤틀기가 기록된 뒤에
  paint();
}

export function registerLiquify() {
  addCmd({ id: 'layer.liquify', title: '뒤틀기…', menu: '레이어', group: 'warp', keys: 'Ctrl+Shift+X', words: '리퀴파이 liquify 픽셀 유동화 변형 밀기 부풀리기 오므리기 돌리기', enabled: () => !!target(), run: open });
}
