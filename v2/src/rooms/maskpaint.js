// 가림막 붓: 고른 레이어의 가림막을 붓으로 고쳐요. 칠한 곳이 가려지고, '다시 보이기'로 칠하면 가린 곳이 돌아와요.
// 레이어 그림은 그대로 두고 가림막 그림(l.maskId)만 새로 만들어 바꿔 끼워요. 가림막이 없던 레이어는 첫 붓질에 생겨요.
import { state, commit, emit, layerOf, canvasOf, addMediaFast, ensureBitmap, dropBitmap, pendRec } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd } from '../core/cmd.js';
import { h, clamp } from '../ui/dom.js';
import { view, layerPic, moveStart, moveEnd, drawSoon } from './image.js';

export const MASK_TOOL = { id: 'mask', title: '가림막 붓', key: 'Q', icon: 'brush', d: 'M2 3h12v10H2z M5.2 10.8l4.6-4.6 M9 5.4l1.6 1.6 M4.4 11.6l.9-.3-.6-.6z', hint: '칠한 곳이 가려져요. 지우는 게 아니라서 위에서 \'다시 보이기\'를 고르고 칠하면 돌아와요. Alt를 누른 채 칠하면 잠깐 반대로 해요. [ ]로 굵기를 바꿔요.' };
const O = () => ({ size: 40, soft: 30, show: false, ...(settings.get('maskBrush') || {}) });
export const maskOpt = O, setMask = (k, v) => settings.set('maskBrush', { ...O(), [k]: v });
export const maskR = () => O().size / 2;
export function maskSize(d) { const v = O().size; setMask('size', clamp(d > 0 ? Math.max(v + 1, Math.round(v * 1.2)) : Math.min(v - 1, Math.round(v / 1.2)), 4, 400)); }
const mkc = (w, hh) => { const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(w)); t.height = Math.max(1, Math.round(hh)); return t; };
const say = async (t, kind) => (await import('../ui/overlay.js')).toast(t, kind);
const ok = l => !!(l && !l.locked && l.visible && !l.adjLayer);

// 붓 자국 하나: 가운데는 또렷하고 가장자리(soft %)는 부드러워요
function dabOf(r, soft) {
  const R = Math.max(1, Math.ceil(r)), t = mkc(R * 2, R * 2), g = t.getContext('2d'), gr = g.createRadialGradient(R, R, R * clamp(1 - soft / 100, 0, 0.98), R, R, R);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, R * 2, R * 2); return t;
}
// image.js의 pointerdown에서 불러요. api = { at, drag }
export function maskDown(e, c, p, api) {
  const l = layerOf(), o = O(), show = !!o.show !== !!e.altKey;
  if (!ok(l)) { say(l ? '잠겼거나 숨긴 레이어는 가릴 수 없어요.' : '가릴 레이어를 먼저 골라 주세요.'); return; }
  if (show && !l.maskId) { say('아직 가린 곳이 없어요. 먼저 가릴 곳을 칠해 주세요.'); return; }
  const pts = [p]; let S = null, n = 0, last = null;
  // 누르는 순간부터 지나간 점을 모아 두고, 그림이 준비되면 밀린 점까지 한꺼번에 칠해요
  const flush = () => {
    if (!S) return;
    const put = q => { S.g.drawImage(S.dab, q.x - S.dab.width / 2, q.y - S.dab.height / 2); };
    for (; n < pts.length; n++) {
      const q = S.toLayer(pts[n]); if (!last) { put(q); last = q; continue; }
      const L = Math.hypot(q.x - last.x, q.y - last.y), step = Math.max(1, S.r * 0.25); if (L < step && n < pts.length - 1) continue;
      for (let d = step; d <= L; d += step) put({ x: last.x + (q.x - last.x) * d / L, y: last.y + (q.y - last.y) * d / L });
      const f = L >= step ? Math.floor(L / step) * step / L : 0; last = { x: last.x + (q.x - last.x) * f, y: last.y + (q.y - last.y) * f };
    }
    S.sync(); drawSoon();
  };
  const ready = (async () => {
    const bmp = await ensureBitmap(l.mediaId), oldId = l.maskId || null, old = oldId ? await ensureBitmap(oldId) : null; if (!bmp) return;
    const w = mkc(bmp.width, bmp.height), g = w.getContext('2d');
    if (old) g.drawImage(old, 0, 0, w.width, w.height); else { g.fillStyle = '#000'; g.fillRect(0, 0, w.width, w.height); }
    g.globalCompositeOperation = show ? 'source-over' : 'destination-out';
    // 그림판 좌표 → 레이어 그림 좌표 (옮기기·크기·돌리기·뒤집기를 거꾸로 풀어요. paint.js의 begin과 같아요)
    const M = new DOMMatrix().translate(w.width / 2, w.height / 2).scale((l.flipX ? -1 : 1) / l.scale, (l.flipY ? -1 : 1) / l.scale).rotate(-(l.rot || 0)).translate(-(l.x + w.width * l.scale / 2), -(l.y + w.height * l.scale / 2));
    const toLayer = q => { const t = M.transformPoint(new DOMPoint(q.x, q.y)); return { x: t.x, y: t.y }; }, r = Math.max(0.5, o.size / 2 / l.scale);
    // 긋는 동안의 미리 보기: 가림막이 있던 레이어는 가려 둔 그림(image.js가 들고 있는 것)을, 없던 레이어는 레이어 그림 자리에 잠깐 끼운 그림을 그때그때 다시 만들어요
    const kept = old ? await layerPic(l) : null, own = !(kept instanceof HTMLCanvasElement) || kept === bmp, disp = own ? mkc(w.width, w.height) : kept, dg = disp.getContext('2d');
    const sync = from => { dg.save(); dg.setTransform(1, 0, 0, 1, 0, 0); dg.globalAlpha = 1; dg.globalCompositeOperation = 'copy'; dg.drawImage(bmp, 0, 0, disp.width, disp.height); dg.globalCompositeOperation = 'destination-in'; dg.drawImage(from || w, 0, 0, disp.width, disp.height); dg.restore(); };
    if (old) state.bitmaps.set(oldId, w); if (own) { sync(); state.bitmaps.set(l.mediaId, disp); }
    const back = () => { if (old) state.bitmaps.set(oldId, old); if (own) state.bitmaps.set(l.mediaId, bmp); };
    S = { g, w, toLayer, r, dab: dabOf(r, o.soft), sync, back, old, oldId }; moveStart([l.id]); flush();
  })();
  api.drag(e, ev => { const q = api.at(ev), z = pts[pts.length - 1]; if (Math.hypot(q.x - z.x, q.y - z.y) * view.zoom < 1) return; pts.push(q); flush(); },
    () => pendRec((async () => {   // 손을 떼자마자 누른 Ctrl+Z는 이 붓질이 기록된 뒤에
      await ready; if (!S) return; flush(); moveEnd(); S.back();
      const still = canvasOf() === c && c.layers.includes(l) && (l.maskId || null) === S.oldId; if (!still) { if (S.old) S.sync(S.old); emit(); return; }   // 그사이 레이어가 바뀌었으면 그만둬요
      const m = addMediaFast(S.w, `${l.name} 가림막.png`, { hidden: true }); l.maskId = m.id; commit(show ? '가린 곳 다시 보이기' : '가림막 붓'); if (S.oldId) dropBitmap(S.oldId);
    })()));
}
// 가림막 뒤집기: 가린 곳과 보이는 곳을 서로 바꿔요
const invert = () => pendRec((async () => {
  const l = layerOf(), old = l && l.maskId ? await ensureBitmap(l.maskId) : null; if (!old) return;
  const t = mkc(old.width, old.height), g = t.getContext('2d'); g.drawImage(old, 0, 0); g.globalCompositeOperation = 'source-out'; g.fillStyle = '#000'; g.fillRect(0, 0, t.width, t.height);
  const was = l.maskId, m = addMediaFast(t, `${l.name} 가림막.png`, { hidden: true }); l.maskId = m.id; commit('가림막 뒤집기'); dropBitmap(was);
})());
// 위쪽 줄 (가림막 붓을 골랐을 때)
export function maskBar() {
  const o = O(), rg = (label, k, min, max, unit) => { const out = h('span.opt-val', null, o[k] + unit); return h('label.opt', null, h('span', null, label), h('input.range', { type: 'range', min, max, value: o[k], 'aria-label': label, oninput: e => { setMask(k, +e.target.value); out.textContent = e.target.value + unit; } }), out); };
  return [h('select.text', { 'aria-label': '가림막 붓 방식', style: 'width:auto;flex:none', onchange: e => { setMask('show', e.target.value === 'show'); view.optRev++; emit(); } }, [['hide', '가리기'], ['show', '다시 보이기']].map(([v, s]) => h('option', { value: v, selected: (o.show ? 'show' : 'hide') === v }, s))),
    rg('굵기', 'size', 4, 400, 'px'), rg('가장자리 부드럽게', 'soft', 0, 100, '%'),
    h('button.btn.small', { title: '가린 곳과 보이는 곳을 서로 바꿔요', onclick: () => invert() }, '뒤집기'),
    h('button.btn.small', { title: '가림막을 없애서 레이어가 다시 다 보이게 해요', onclick: () => { if (layerOf() && layerOf().maskId) { delete layerOf().maskId; commit('가림막 없애기'); } } }, '가림막 없애기'),
    h('span.opt-hint', null, o.show ? '칠한 곳이 다시 보여요.' : '칠한 곳이 가려져요. 그림은 지워지지 않아요.')];
}
export function maskCmds() {
  const inImage = () => settings.get('room') === 'image';
  addCmd({ id: 'layer.maskBrush', title: '가림막 붓으로 고치기', menu: '레이어', group: 'mask', words: '마스크 mask 붓 브러시 가리기 숨기기 칠하기', enabled: () => inImage() && ok(layerOf()), run: () => { view.tool = 'mask'; view.pick = null; emit(); } });
  addCmd({ id: 'layer.maskInvert', title: '가림막 뒤집기', menu: '레이어', group: 'mask', words: '마스크 mask 반전 반대로', enabled: () => inImage() && !!(layerOf() && layerOf().maskId), run: invert });
  addCmd({ id: 'tool.maskFlip', title: '가림막 붓: 가리기·다시 보이기 바꾸기', menu: null, room: 'image', words: '마스크 mask 붓 보이기 가리기', enabled: () => inImage() && view.tool === 'mask', run: () => { setMask('show', !O().show); view.optRev++; emit(); } });
}
