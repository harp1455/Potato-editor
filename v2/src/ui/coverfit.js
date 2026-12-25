// 흰칠 넓히기·흐리게 (8.x의 '윤곽 여유'·'부드럽게'): 자동 흰칠이나 직접 칠한 흰칠을 단추로 넓히거나 바깥 경계를 부드럽게 해요.
// 처음 그림(base)을 기억해 두고 늘 거기서 다시 만들어서, 여러 번 눌러도 뭉개지지 않고 0으로 돌리면 처음 그대로예요.
// 다듬은 뒤에 손으로 고쳤으면(붓·지우개) 고친 그림이 새 처음 그림이 돼요.
// 이미지 작업실: 고른 흰칠 레이어 (없으면 이 그림판의 자동 흰칠 모두). 컷 작업실: 고른 자동 흰칠 (없으면 이 페이지의 자동 흰칠 모두)
import { h } from './dom.js';
import { state, commit, emit, canvasOf, addMediaFast, ensureBitmap, pendRec } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd, keysOf } from '../core/cmd.js';
import { fmtKeys } from './dom.js';
import { reshapeCover } from '../core/czshape.js';
import { isAuto } from './czreview.js';

export const STEP = 2, MAX = 60;   // 한 번 누를 때 늘어나는 값 (그림 긴 쪽의 1000분의 1 단위), 가장 큰 값
const room = () => settings.get('room');
const mediaOf = id => state.project.media.find(m => m.id === id);
export const isCoverLayer = l => !!l && (isAuto(l) || !!l.cover || !!l.paint) && !l.adjLayer;
let IMG = null, CUT = null;   // 작업실 모듈 (서로 불러 쓰는 고리를 피해 나중에 붙여요)
const mods = async () => { if (!IMG) IMG = await import('../rooms/image.js'); if (!CUT) CUT = await import('../rooms/cut.js'); };
import('../rooms/image.js').then(m => { IMG = m; }); import('../rooms/cut.js').then(m => { CUT = m; });

// 다룰 것들: [{ o, unit, grow }] — o = 레이어나 컷 요소, unit = 값 1이 그림 화소로 몇 칸인지, grow = 그림을 키워도 되는지
function targets() {
  if (room() === 'image') {
    const c = canvasOf(); if (!c || !IMG) return [];
    const ps = IMG.picked().filter(isCoverLayer), ls = ps.length ? ps : c.layers.filter(isAuto);
    return ls.filter(l => l.mediaId && !l.locked).map(l => ({ o: l, unit: Math.max(c.w, c.h) / 1000 / (l.scale || 1), grow: !(l.link && !l.link.free) && !l.maskId }));   // 원래 그림과 함께 움직이는 흰칠은 크기가 같아야 해서 키우지 않아요
  }
  if (room() === 'cut' && CUT) {
    const pg = CUT.pageOf(); if (!pg) return [];
    const ids = new Set(CUT.selected()), sel = pg.els.filter(e => e.cz && ids.has(e.id)), es = sel.length ? sel : pg.els.filter(e => e.cz && !e.hide);
    return es.filter(e => e.mediaId).map(e => { const m = mediaOf(e.mediaId), b = baseOf(e), bm = mediaOf(b.base) || m; return { o: e, unit: Math.max(bm ? bm.w : 1000, bm ? bm.h : 1000) / 1000, grow: false }; });   // 자동 흰칠은 컷 안에만 칠해져서 키울 필요가 없어요
  }
  return [];
}
// 지금 값: 마지막으로 다듬은 그림 그대로면 기억해 둔 값, 그 뒤에 손으로 고쳤으면 지금 그림이 새 처음 그림 (값 0)
const baseOf = o => (o.czShape && o.czShape.out === o.mediaId ? o.czShape : { base: o.mediaId, pad: 0, soft: 0 });
export const shapeNow = () => { const t = targets()[0]; return t ? baseOf(t.o) : null; };
export const canShape = () => targets().length > 0;

let Q = Promise.resolve();
// d = { pad: +STEP } 처럼 바꿀 양, 또는 reset: true
export const shapeCovers = (d, label) => pendRec(Q = Q.then(() => shape0(d, label)).catch(e => { console.error(e); }));
async function shape0(d, label) {
  await mods(); const ts = targets(); if (!ts.length) { (await import('./overlay.js')).toast(room() === 'cut' ? '다듬을 자동 흰칠이 없어요. 컷에 자동 흰칠을 먼저 해 주세요.' : '다듬을 흰칠이 없어요. 흰칠 레이어를 고르거나 자동 흰칠을 먼저 해 주세요.'); return; }
  let n = 0;
  for (const { o, unit, grow } of ts) {
    const b = baseOf(o), pad = d.reset ? 0 : Math.max(0, Math.min(MAX, b.pad + (d.pad || 0))), soft = d.reset ? 0 : Math.max(0, Math.min(MAX, b.soft + (d.soft || 0)));
    if (pad === b.pad && soft === b.soft) continue;
    const bmp = await ensureBitmap(b.base); if (!bmp) continue;
    const cur = mediaOf(o.mediaId), ai = o.czAi && (o.czAi === o.mediaId || o.czAi === b.base);   // AI가 얹은 그대로였으면 다듬은 것도 그대로로 봐요 (다시 찾을 때 '손으로 고쳤어요'라고 하지 않게)
    let id, w;
    if (!pad && !soft) { id = b.base; w = (mediaOf(b.base) || cur || bmp).w || bmp.width; delete o.czShape; }
    else {
      const { cv } = reshapeCover(bmp, pad * unit, soft * unit, grow), m = addMediaFast(cv, '흰칠.png', { hidden: true });
      id = m.id; w = cv.width; o.czShape = { base: b.base, pad, soft, out: id };
    }
    if (room() === 'image' && cur && w !== cur.w) { const s = o.scale || 1, cx = o.x + cur.w * s / 2, cy = o.y + cur.h * s / 2, hh = (mediaOf(id) || { h: bmp.height }).h; o.x = cx - w * s / 2; o.y = cy - hh * s / 2; }   // 가운데는 그대로 사방으로 넓어져요
    o.mediaId = id; if (ai) o.czAi = id; n++;
  }
  if (!n) return;
  commit(label); emit(); if (room() === 'image' && IMG) IMG.draw();
}

const LABEL = { padUp: '흰칠 여유 넓히기', padDown: '흰칠 여유 좁히기', softUp: '흰칠 가장자리 더 흐리게', softDown: '흰칠 가장자리 덜 흐리게', reset: '흰칠 넓히기·흐리게 처음으로' };
const HOMES = ['image', 'cut'];   // 이미지·컷 작업실에서만 보여요 (영상 작업실 AI 칸에 흐린 줄로 나오지 않게, 검수 79)
export function registerCoverFit() {
  const on = () => (room() === 'image' || room() === 'cut') && canShape();
  const W = '흰칠 여유 넓히기 부드럽게 흐리게 윤곽 가장자리 경계 패딩 feather';
  addCmd({ id: 'cover.padUp', title: LABEL.padUp, menu: 'AI', group: 'cz', homes: HOMES, keys: 'Alt+]', words: W, enabled: on, run: () => shapeCovers({ pad: STEP }, LABEL.padUp) });
  addCmd({ id: 'cover.padDown', title: LABEL.padDown, menu: 'AI', group: 'cz', homes: HOMES, keys: 'Alt+[', words: W, enabled: () => on() && (shapeNow() || {}).pad > 0, run: () => shapeCovers({ pad: -STEP }, LABEL.padDown) });
  addCmd({ id: 'cover.softUp', title: LABEL.softUp, menu: 'AI', group: 'cz', homes: HOMES, keys: 'Alt+Shift+]', words: W, enabled: on, run: () => shapeCovers({ soft: STEP }, LABEL.softUp) });
  addCmd({ id: 'cover.softDown', title: LABEL.softDown, menu: 'AI', group: 'cz', homes: HOMES, keys: 'Alt+Shift+[', words: W, enabled: () => on() && (shapeNow() || {}).soft > 0, run: () => shapeCovers({ soft: -STEP }, LABEL.softDown) });
  addCmd({ id: 'cover.shapeReset', title: LABEL.reset, menu: 'AI', group: 'cz', homes: HOMES, words: W, enabled: () => on() && !!((shapeNow() || {}).pad || (shapeNow() || {}).soft), run: () => shapeCovers({ reset: true }, LABEL.reset) });
}
// 단추 줄: 여유 [−] n [+]  흐리게 [−] n [+]  (검토 줄, 레이어 속성, 컷 요소 속성에서 같이 써요)
export function coverFitRow(o = {}) {
  const s = shapeNow() || { pad: 0, soft: 0 }, ok = canShape(), k = id => fmtKeys(keysOf(id)) || '단축키 없음';
  const b = (label, title, f, off) => h('button.btn.small', { title, 'aria-label': title, disabled: !ok || !!off, onclick: f, style: 'min-width:26px;padding:0 6px' }, label);
  const val = (v, what) => h('span', { style: 'font-size:calc(12px*var(--fs,1));min-width:18px;text-align:center;font-variant-numeric:tabular-nums', 'aria-label': `${what} ${v}` }, String(v));
  return h('div.cfit', { role: 'group', 'aria-label': '흰칠 넓히기·흐리게', style: 'display:flex;align-items:center;gap:4px;flex-wrap:wrap;' + (o.style || '') },
    h('span', { style: 'font-size:calc(12px*var(--fs,1));color:var(--dim)', title: '가린 곳 바깥으로 여유를 더 둬요. 모자라게 가려졌을 때 눌러요' }, '여유'),
    b('−', `흰칠 여유 좁히기 (${k('cover.padDown')})`, () => shapeCovers({ pad: -STEP }, LABEL.padDown), !s.pad), val(s.pad, '여유'), b('+', `흰칠 여유 넓히기 (${k('cover.padUp')})`, () => shapeCovers({ pad: STEP }, LABEL.padUp)),
    h('span', { style: 'font-size:calc(12px*var(--fs,1));color:var(--dim);margin-left:6px', title: '흰칠의 바깥 경계를 부드럽게 흐려요. 가린 안쪽은 그대로예요' }, '흐리게'),
    b('−', `흰칠 가장자리 덜 흐리게 (${k('cover.softDown')})`, () => shapeCovers({ soft: -STEP }, LABEL.softDown), !s.soft), val(s.soft, '흐리게'), b('+', `흰칠 가장자리 더 흐리게 (${k('cover.softUp')})`, () => shapeCovers({ soft: STEP }, LABEL.softUp)),
    (s.pad || s.soft) ? b('처음으로', '넓히고 흐리게 한 것을 처음 흰칠로 돌려요', () => shapeCovers({ reset: true }, LABEL.reset)) : null);
}
