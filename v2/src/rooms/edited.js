// 그림판에서 고친 그림 (검수 1번): 이미지 작업실에서 흰칠·가리기 붓 따위로 고친 그림판이 있는 보관함 그림을
// 컷에 놓거나 일괄 처리할 때, 가리기 전 원본이 몰래 나가지 않게 고친 그림판을 따라가요 (R2 배포가 고친 그림판을 쓰는 것과 같은 셈이에요).
// 따라가는 그림판: 그 그림에서 연 그림판(c.src)이 연 그대로가 아니고(ui/r2.js의 pristine과 같아요), 가린 것이 있을 때. 여러 개면 맨 나중 것
//   가린 것 = 원래 그림이 아닌 레이어(그리기·흰칠·자동 흰칠·고른 곳 모자이크·흐리게·색 채우기·얹은 그림·글자 등)가 보이거나, 원래 그림 레이어에 가림막이 있거나,
//   원래 그림 레이어가 지우기·고치기 붓으로 바뀌었을 때 (뒤집기·보정만 한 그림판은 묻지 않아요)
import { h } from '../ui/dom.js';
import { state, addMedia, ensureBitmap } from '../core/store.js';
import { dialog } from '../ui/overlay.js';

const pristine = (c, m) => c.layers.length === 1 && c.layers[0].mediaId === m.id && !c.layers[0].maskId && !c.layers[0].adj && !c.adj && c.w === m.w && c.h === m.h
  && c.layers[0].x === 0 && c.layers[0].y === 0 && c.layers[0].scale === 1 && !c.layers[0].rot && !c.layers[0].flipX && !c.layers[0].flipY && c.layers[0].opacity === 1 && c.layers[0].visible !== false && (!c.bg || c.bg === 'transparent') && !c.layers[0].fx && !c.layers[0].blend;
const isAuto = l => !!l && ((!!l.link && l.link.kind === 'censor' && l.link.me === l.id) || l.cz === l.id);   // 자동 흰칠 레이어 (ui/czreview.js와 같아요)
const covered = (c, m) => c.layers.some(l => l.visible !== false && (l.paint || l.cover || isAuto(l) || l.mediaId !== m.id || !!l.maskId)) || !c.layers.some(l => l.mediaId === m.id);   // 고른 곳 모자이크·흐리게·색 채우기와 얹은 그림은 표시 없는 그림 레이어예요 (검수 1번 덜 된 곳)
const follows = (c, m) => c.src === m.id && c.layers && c.layers.length > 0 && !pristine(c, m) && covered(c, m);
// 보관함 그림 m을 고친(가린) 그림판 (없으면 null)
export function editedOf(m) {
  if (!m || !m.id) return null;
  const L = state.project.canvases || [];
  for (let i = L.length - 1; i >= 0; i--) if (follows(L[i], m)) return L[i];
  return null;
}
// 고친(가린) 그림판이 있는 보관함 그림 id들 (보관함 썸네일의 '그림판에서 고침' 표시)
export function editedIds() {
  const P = state.project, out = new Set(), byId = new Map((P.media || []).map(m => [m.id, m]));
  for (const c of P.canvases || []) { const m = byId.get(c.src); if (m && !m.hidden && follows(c, m)) out.add(m.id); }
  return out;
}
// 그림판 모양 그대로 한 장으로 (같은 모양이면 만든 그림을 다시 써요: 같은 그림을 여러 번 놓아도 보관함이 늘지 않게)
const made = new Map();   // 그림판 모양 글 → 만든 그림 id
const sigOf = c => JSON.stringify([c.w, c.h, c.bg || '', c.adj || null, c.layers]);
export async function flatMedia(c, m) {
  const sig = sigOf(c), had = made.get(sig);
  if (had && state.project.media.some(x => x.id === had)) return had;
  const { flatten } = await import('./image.js'), cv = await flatten(c);
  const blob = await new Promise(r => cv.toBlob(r, 'image/png')); if (!blob) throw new Error('그림판을 한 장으로 만들지 못했어요');
  const name = String(m.name || c.name || '그림').replace(/\.[a-z0-9]+$/i, '') + ' (그림판).png';
  const x = await addMedia(new File([blob], name, { type: 'image/png' }), null, { hidden: true, meta: false });   // 보관함에는 안 보여요 (컷이 쓰는 동안 남아요)
  await ensureBitmap(x.id); made.set(sig, x.id); return x.id;
}
// 컷에 놓기 전에: 고친 그림판이 있는 그림이면 한 번 물어요. 결과 = 놓을 그림 id들 (고친 것으로 고르면 그림판을 한 장으로 만든 그림), 그만두면 null
// 처음 단추는 '그림판에서 고친 대로' (흰칠한 그림이 가리기 전 원본으로 나가지 않게)
export async function swapEdited(ids) {
  const P = state.project, hits = ids.map(id => { const m = P.media.find(x => x.id === id); const c = m && editedOf(m); return c ? { id, m, c } : null; }).filter(Boolean);
  if (!hits.length) return ids;
  const n = hits.length, one = hits[0], say = n > 1 ? `고른 그림 가운데 ${n}장은` : `'${one.m.name}' 그림은`;
  const v = await new Promise(res => dialog({
    title: '그림판에서 고친 그림이 있어요',
    body: h('div', null, h('p.dlg-text', null, `${say} 이미지 작업실 그림판에서 고쳤어요 (흰칠·가리기 붓·모자이크·얹은 그림 등). 보관함의 원래 그림에는 고친 것이 없어요.`),
      h('p.dlg-text', null, n > 1 ? `그림판: ${hits.slice(0, 4).map(x => `'${x.c.name}'`).join(', ')}${n > 4 ? ` 외 ${n - 4}개` : ''}` : `그림판: '${one.c.name}'`),
      h('p.dlg-text', null, "'그림판에서 고친 대로'는 그림판에 보이는 그대로 한 장으로 만들어 놓아요. 그 뒤 그림판을 더 고치면 다시 놓아 주세요.")),
    onClose: x => res(x || null),
    buttons: [{ label: '그만두기' }, { label: '원래 그림으로', value: 'orig' }, { label: '그림판에서 고친 대로', primary: true, value: 'edit' }],
  }));
  if (!v) return null;
  if (v === 'orig') return ids;
  const { exportGuard } = await import('./image.js');
  if (exportGuard.ask && !await exportGuard.ask(hits.map(x => x.c), '그래도 놓기')) return null;   // 자동 흰칠을 찾는 중이거나 아직 확인하지 않은 그림판이면 한 번 더 물어요
  const map = new Map();
  for (const x of hits) map.set(x.id, await flatMedia(x.c, x.m));
  return ids.map(id => map.get(id) || id);
}
export const _t = { pristine, sigOf };
