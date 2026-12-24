// 이미지 작업실의 저장·내보내기 창에 붙는 '용량 맞추기' 칸과, 그 값으로 굽기 (화질·크기 찾기는 core/fitsize.js)
// 값은 창의 설정에 cap = { on, mb, png }로 남아요 (imgExport·imgSave). 옛 설정에는 없어서 꺼진 채로 열려요
import { h, clamp } from '../ui/dom.js';
import { fitOf, fitMax, fitEncode, fitFail, FIT_PNG, MIN_Q } from '../core/fitsize.js';
import { bake, FW } from './image.js';

const TYPE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }, EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
// bake와 같은데 용량을 맞춰요. 결과 = bake 결과 + { ext(형식을 바꿨으면 새 끝말), fit(맞춘 일, 안 켰으면 null) }. 맞추지 못하면 내지 않고 알려요
export async function fitBake(c, flat, ext, k, q, keep, F) {
  const max = fitMax(F); if (!max) return { ...(await bake(c, flat, ext, k, q, keep)), ext, fit: null };
  const r = await fitEncode((t, qq, kk) => bake(c, flat, EXT[t], k * kk, qq, keep), TYPE[ext] || 'image/png', q, { max, png: fitOf(F).png, w: c.w * k, h: c.h * k });
  if (!r.fit) throw new Error(fitFail(r, fitOf(F).mb, c.name));
  return { ...r.out, ext: r.type === r.type0 ? ext : EXT[r.type], fit: r };
}
// 창의 칸: O.cap을 고쳐요. pngNow() = PNG로 나갈 수 있는지 (그때만 'PNG면' 칸이 보여요). 형식·범위를 바꾸면 el.sync()
export function fitField(O, pngNow) {
  const F = O.cap = fitOf(O.cap);
  const mb = h('input.num', { type: 'number', min: 0.05, max: 500, step: 0.1, value: F.mb, style: 'width:76px', 'aria-label': '용량 (MB 이하)', onchange: e => { F.mb = Math.round(clamp(+e.target.value || F.mb, 0.05, 500) * 100) / 100; e.target.value = F.mb; } });
  const on = h('input', { type: 'checkbox', checked: F.on, 'aria-label': '용량 맞추기', onchange: e => { F.on = e.target.checked; sync(); } });
  const png = h('select.text', { 'aria-label': 'PNG가 넘을 때', onchange: e => { F.png = e.target.value; } }, FIT_PNG.map(([v, t]) => h('option', { value: v, selected: F.png === v }, t)));
  const pngRow = h('label.field', null, h('span.field-name.w', FW, 'PNG면'), png), note = h('p.dlg-text', { style: 'margin:0' });
  const el = h('div', { style: 'display:grid;gap:8px' },
    h('div.field', null, h('label.check', { title: '올리는 곳의 용량 제한에 맞춰요. 넘지 않게 조금 넉넉히 맞춰요.' }, on, '용량 맞추기'), mb, h('span.field-unit', null, 'MB 이하')), pngRow, note);
  function sync() {
    const p = F.on && pngNow(); mb.disabled = !F.on; pngRow.hidden = !p; note.hidden = !F.on;
    note.textContent = (p ? 'PNG는 화질로는 용량이 줄지 않아요. 넘을 때 크기를 줄일지, WebP·JPG로 바꿀지 골라요. 바꾸면 파일 이름 끝도 .webp·.jpg로 바뀌어요 (원래 PNG 파일은 덮지 않아요). ' : '') + `JPG·WebP는 넘을 때만 화질을 낮춰 맞추고, 화질 ${MIN_Q}으로도 넘으면 크기를 조금 줄여요. 다 되면 용량을 알려 드려요.`;
  }
  el.sync = sync; sync(); return el;
}
