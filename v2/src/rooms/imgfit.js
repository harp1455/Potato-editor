// 이미지 작업실의 저장·내보내기 창에 붙는 '용량 맞추기' 칸과, 그 값으로 굽기 (화질·크기 찾기는 core/fitsize.js)
// 값은 창의 설정에 cap = { on, mb, png }로 남아요 (imgExport·imgSave). 옛 설정에는 없어서 꺼진 채로 열려요
import { h, clamp } from '../ui/dom.js';
import { foldText } from '../ui/dom.js';
import { fitOf, fitMax, fitEncode, fitFail, FIT_PNG, MIN_Q } from '../core/fitsize.js';
import { bake, FW, naiLost } from './image.js';
import { clearStealth } from '../core/files.js';

const TYPE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }, EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
// 지난번에 맞춘 값 (그림판·형식·크기·화질·용량이 같을 때 먼저 해 봐요: 바로 저장이 손을 멈출 때마다 처음부터 다시 찾지 않게)
const hints = new Map();
// bake와 같은데 용량을 맞춰요. 결과 = bake 결과 + { ext(형식을 바꿨으면 새 끝말), fit(맞춘 일, 안 켰으면 null), lost(남기기인데 형식 때문에 NAI 정보가 빠졌는지) }. 맞추지 못하면 내지 않고 알려요
export async function fitBake(c, flat, ext, k, q, keep, F) {
  const max = fitMax(F); if (!max) { const r = await bake(c, flat, ext, k, q, keep); return { ...r, ext, fit: null, lost: await naiLost(c, r.blob, keep) }; }
  const f = fitOf(F), type = TYPE[ext] || 'image/png', key = [c.id, ext, k, q, max, f.png, keep].join('|');
  const n = keep || type === 'image/jpeg' ? 0 : clearStealth(flat);   // 숨은 정보는 굽기 전에 한 번만 지우고, 지운 그림으로 여러 번 구워요
  const r = await fitEncode((t, qq, kk) => bake(c, flat, EXT[t], k * kk, qq, keep, true), type, q, { max, png: f.png, w: c.w * k, h: c.h * k, hint: hints.get(key) });
  if (!r.fit) throw new Error(fitFail(r, f.mb, c.name));
  hints.delete(key); hints.set(key, { type: r.type, q: r.q, k: r.k }); if (hints.size > 300) hints.delete(hints.keys().next().value);
  return { ...r.out, n, ext: r.type === r.type0 ? ext : EXT[r.type], fit: r, lost: await naiLost(c, r.blob, keep) };
}
// 창의 칸: O.cap을 고쳐요. pngNow() = PNG로 나갈 수 있는지 (그때만 'PNG가 넘을 때' 칸이 보여요). 형식·범위를 바꾸면 el.sync(). save = 저장 창 (같은 이름에 덮어써요)
export function fitField(O, pngNow, save = false) {
  const F = O.cap = fitOf(O.cap);
  const mb = h('input.num', { type: 'number', min: 0.05, max: 500, step: 0.1, value: F.mb, style: 'width:76px', 'aria-label': '용량 (MB 이하)', onchange: e => { F.mb = Math.round(clamp(+e.target.value || F.mb, 0.05, 500) * 100) / 100; e.target.value = F.mb; } });
  const on = h('input', { type: 'checkbox', checked: F.on, 'aria-label': '용량 맞추기', onchange: e => { F.on = e.target.checked; sync(); } });
  const png = h('select.text', { 'aria-label': 'PNG가 넘을 때', onchange: e => { F.png = e.target.value; } }, FIT_PNG.map(([v, t]) => h('option', { value: v, selected: F.png === v }, t)));
  const pngRow = h('label.field', null, h('span.field-name.w', FW, 'PNG가 넘을 때'), png), note = h('p.dlg-text', { style: 'margin:0' });
  const el = h('div', { style: 'display:grid;gap:8px' },
    h('div.field', null, h('label.check', { title: '올리는 곳의 용량 제한에 맞춰요. 넘지 않게 조금 넉넉히 맞춰요.' }, on, '용량 맞추기'), mb, h('span.field-unit', null, 'MB 이하 (파일 용량)')), pngRow, note);
  function sync() {
    const p = F.on && pngNow(); mb.disabled = !F.on; pngRow.hidden = !p; note.hidden = !F.on;
    const jw = `JPG·WebP는 넘을 때만 화질을 낮춰 맞추고, 화질 ${MIN_Q}으로도 넘으면 크기를 조금 줄여요. 다 되면 용량을 알려 드려요.`;   // PNG일 때 긴 설명은 '자세히'로 (검수 105)
    note.replaceChildren(p ? foldText('PNG는 화질로는 용량이 줄지 않아요. 넘을 때 크기를 줄일지, WebP·JPG로 바꿀지 골라요. 바꾸면 NAI 정보(프롬프트 글)는 남지 않아요.', `바꾸면 파일 이름 끝도 .webp·.jpg로 바뀌어요.${save ? ' 크기를 줄이면 줄인 그림이 같은 이름으로 저장돼요 (원래 파일 자리에 덮어쓰기 전에 한 번 물어요).' : ''} ${jw}`) : jw);
  }
  el.sync = sync; sync(); return el;
}
