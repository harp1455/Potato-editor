// 고급 보정 도우미 (8.x 고급 보정처럼): 필터 파일(.cube) 불러오기·고르기, 다른 그림 색에 맞추기 (기준 고르기 창·다른 그림판 모두),
// 보정을 붙여 넣을 때 색 맞추기 다시 계산, 그래픽카드를 못 쓸 때 알림
import { h } from '../ui/dom.js';
import { state, commit, emit, canvasOf, addMedia, ensureBitmap, pendRec, pinRefs } from '../core/store.js';
import { settings } from '../core/settings.js';
import { toast, dialog } from '../ui/overlay.js';
import { isImage } from '../core/files.js';
import { parseCube, cubePng, labStats, cmMake, glOk, CM_KEYS } from './adjfx.js';
import { adjTargets, putAdj, cleanAdj, flatten, adjThumbSrc, mainPic, keepRedo } from './image.js';
import { isEl } from './imgels.js';
import { isApp } from '../core/cmd.js';   // 그래픽 문제 안내: 설치판은 드라이버, 브라우저는 하드웨어 가속 (검수 93번)

// ---- 필터 파일 (.cube 3D LUT) ----
// 불러온 필터는 이 컴퓨터의 '내 필터 목록'에 남아서 다른 그림판·다른 작업에서도 골라 써요 (그림은 보관함에 숨겨 둬요)
export const myLuts = () => settings.get('adjLuts') || [];
pinRefs(() => JSON.stringify([myLuts(), settings.get('adjLooks') || []]));   // 내 필터·내 프리셋이 쓰는 그림은 저장 공간을 정리할 때 남겨요
export function lutLoad() {
  if (!adjTargets().length) return;
  const inp = h('input', { type: 'file', accept: '.cube,text/plain' });
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) pendRec(lutAdd(f)); };
  inp.click();
}
async function lutAdd(file) {
  let L; try { L = parseCube(await file.text()); } catch (e) { toast(e && e.message === '1d' ? '이 필터 파일은 쓸 수 없는 종류예요. 보정 프로그램에서 색 보정용으로 내보낸 다른 .cube 파일을 넣어 주세요.' : `'${file.name}' 파일을 필터로 읽지 못했어요. 보정 프로그램에서 내보낸 .cube 필터 파일인지 봐 주세요.`, 'err'); return; }
  const name = file.name.replace(/\.cube$/i, '').trim().slice(0, 30) || '필터';
  const m = await addMedia(new File([await cubePng(L)], name + '.cube.png', { type: 'image/png' }), null, { hidden: true, lut: L.n });
  await ensureBitmap(m.id);
  settings.set('adjLuts', [{ id: m.id, name }, ...myLuts().filter(x => x.name !== name)].slice(0, 40));
  useLut(m.id, name);
  toast(`'${name}' 필터를 넣었어요. 다음부터는 필터 목록에서 바로 골라요. 세기로 정도를 바꿔요.`);
}
// 고른 것(레이어들, 없으면 그림판 전체)에 필터를 넣거나(id) 빼요(id 없이)
export function useLut(id, name) {
  const ts = adjTargets(); if (!ts.length) return;
  ts.forEach(t => { const a = { ...(t.adj || {}) }; if (id) { if (a.lut !== id) delete a.lutA; a.lut = id; a.lutN = name; } else { delete a.lut; delete a.lutN; delete a.lutA; } putAdj(t, a); });
  commit(id ? '필터 파일: ' + name : '필터 파일 빼기');
}
export function forgetLut(id) { const x = myLuts().find(v => v.id === id); settings.set('adjLuts', myLuts().filter(v => v.id !== id)); emit(); if (x) toast(`'${x.name}' 필터를 목록에서 지웠어요. 이미 넣은 그림은 그대로예요.`); }

// ---- 다른 그림 색에 맞추기 ----
// 기준 그림의 밝기·색 분위기(Lab 평균·퍼짐)를 고른 레이어(없으면 그림판 전체)에 옮겨요. 값(6개 숫자)만 남아서 세기를 바꾸거나 언제든 없애요
// 대상의 색은 보정 전 그림으로 재요 (맞춘 뒤에 다른 보정이 그 위에 그대로 입혀져요)
const isCv = t => !!(t && Array.isArray(t.layers));
async function rawStats(t) { const src = await adjThumbSrc(t); return src ? labStats(src) : null; }
const smallK = c => Math.min(1, 320 / Math.max(c.w, c.h));
// 기준 후보: { kind, id, name, look() → 보이는 그대로의 작은 그림 }
function refsFor(ts) {
  const c0 = canvasOf(), out = [], tl = ts.filter(t => !isCv(t));
  if (c0 && tl.length) for (const l of [...c0.layers].reverse()) if (!tl.includes(l) && l.visible && !l.text && !isEl(l) && !l.paint && !l.cover) out.push({ kind: '이 그림판의 레이어', id: 'l:' + l.id, name: l.name, look: () => flatten(c0, l.id, smallK(c0)) });
  const others = out.length > 0;   // 지금 그림판 전체는 고른 레이어 말고 다른 그림이 있을 때만 (그림이 하나뿐이면 제 색에 다시 맞춰 보정이 겹쳐요)
  for (const c of state.project.canvases) if (c !== c0 || others) out.push({ kind: '그림판', id: 'c:' + c.id, name: c.name + (c === c0 ? ' (지금 그림판 전체)' : ''), look: () => flatten(c, null, smallK(c)) });
  for (const m of state.project.media) if (m.type === 'image' && !m.hidden) out.push({ kind: '보관함 그림', id: 'm:' + m.id, name: m.name, thumb: state.thumbs.get(m.id), look: () => ensureBitmap(m.id) });
  return out;
}
// 기준 그림의 색 통계 ref로 대상들을 맞춰요
async function matchTo(ts, ref, name) {
  let n = 0;
  for (const t of ts) { const tg = await rawStats(t); if (!tg) continue; putAdj(t, { ...(t.adj || {}), cm: cmMake(ref, tg), cmA: 100, cmRef: name, cmS: ref }); n++; }
  if (!n) { toast('그림이 거의 투명해서 색을 맞출 수 없어요.'); return 0; }
  commit('다른 그림 색에 맞추기: ' + name); return n;
}
const matchRef = (ts, r) => pendRec((async () => {
  const img = await r.look(), st = img && labStats(img); if (!st) { toast('기준 그림의 색을 읽지 못했어요. 다른 그림을 골라 주세요.', 'err'); return; }
  if (await matchTo(ts, st, r.name)) toast(`'${r.name}'의 색에 맞췄어요. 속성 탭의 '다른 그림 색에 맞추기'에서 세기를 바꿔요.`);
})());
// 기준 고르기 창: 이 그림판의 다른 레이어·다른 그림판·보관함 그림을 그림으로 보여 줘요. 파일에서도 골라요
export function matchMenu(arg) {
  const ts = adjTargets(); if (!ts.length) return;
  if (arg && arg.media) { const m = state.project.media.find(x => x.id === arg.media); if (m) matchRef(ts, { name: m.name, look: () => ensureBitmap(m.id) }); return; }   // 보관함 그림을 끌어다 놓았을 때
  const rs = refsFor(ts), who = isCv(ts[0]) ? '그림판 전체' : ts.length > 1 ? `고른 레이어 ${ts.length}개` : `'${ts[0].name}' 레이어`;
  let d = null;
  const pick = r => { d.close(); matchRef(ts, r); };
  const card = r => {
    const pic = r.thumb ? h('img', { src: r.thumb, alt: '', style: 'width:100%;height:74px;object-fit:contain;display:block;pointer-events:none' }) : h('canvas', { width: 120, height: 74, style: 'width:100%;height:74px;display:block' });
    if (!r.thumb) r.look().then(img => { if (!img || !pic.isConnected) return; const g = pic.getContext('2d'), k = Math.min(120 / img.width, 74 / img.height); g.drawImage(img, (120 - img.width * k) / 2, (74 - img.height * k) / 2, img.width * k, img.height * k); }).catch(() => {});
    return h('button.bub-pre', { title: r.name, 'aria-label': r.name + ' 색에 맞추기', style: 'background:var(--well);color:var(--dim)', onclick: () => pick(r) }, pic, h('span', { style: 'display:block;font-size:calc(11px*var(--fs,1));line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 3px' }, r.name));
  };
  const groups = ['이 그림판의 레이어', '그림판', '보관함 그림'].map(k => [k, rs.filter(r => r.kind === k)]).filter(([, v]) => v.length);
  const file = h('button.btn', { onclick: () => { const inp = h('input', { type: 'file', accept: 'image/*' }); inp.onchange = () => { const f = inp.files && inp.files[0]; if (f && isImage(f)) pick({ name: f.name, look: () => createImageBitmap(f) }); }; inp.click(); } }, '파일에서 고르기…');
  const body = h('div', { style: 'display:grid;gap:10px;max-height:64vh;overflow:auto' },
    h('p.dlg-text', null, `고른 그림의 밝기·색 분위기를 ${who}에 옮겨요. 같은 캐릭터를 여러 장 그렸을 때 색감을 맞추거나, 합성한 레이어를 배경 색에 맞춰요.`),
    ...groups.flatMap(([k, v]) => [h('h3.sec', null, k), h('div.bub-grid', { style: 'grid-template-columns:repeat(4,1fr)' }, v.map(card))]),
    groups.length ? null : h('p.empty', null, '맞출 다른 그림이 없어요. 보관함에 그림을 넣거나 파일에서 골라 주세요.'));
  d = dialog({ title: '다른 그림 색에 맞추기', body, wide: true, buttons: [] });
  d.el.querySelector('.dlg-body').append(h('div.btn-row', { style: 'margin-top:10px' }, file));
}
// 이 그림(고른 레이어, 없으면 그림판 전체)이 보이는 색에 다른 그림판 모두를 맞춰요. 레이어면 그림판마다 바탕 그림에
export const matchAll = () => pendRec((async () => {
  keepRedo(state.project.activeCanvas);   // 이 그림판은 그대로라 다시 하기도 남겨요
  const c0 = canvasOf(), t0 = adjTargets()[0]; if (!c0 || !t0) return;
  const img = isCv(t0) ? await flatten(c0, null, smallK(c0)) : await flatten(c0, t0.id, smallK(c0)), st = img && labStats(img);
  if (!st) { toast('이 그림의 색을 읽지 못했어요.', 'err'); return; }
  const ts = state.project.canvases.filter(c => c !== c0).map(c => (isCv(t0) ? c : mainPic(c))).filter(Boolean);
  if (!ts.length) { toast('맞출 다른 그림판이 없어요.'); return; }
  let n = 0; const name = isCv(t0) ? c0.name : `${c0.name} · ${t0.name}`;
  for (const t of ts) { const tg = await rawStats(t); if (!tg) continue; putAdj(t, { ...(t.adj || {}), cm: cmMake(st, tg), cmA: 100, cmRef: name, cmS: st }); n++; }
  if (!n) { toast('맞출 다른 그림판이 없어요.'); return; }
  commit(`그림판 ${n}개를 이 그림 색에 맞추기`);
  toast(`그림판 ${n}개의 색을 '${name}'에 맞췄어요. 그 그림판에서 Ctrl+Z를 누르면 그 그림판에서만 빠져요.`);
})());
export function matchOff() { const ts = adjTargets().filter(t => t.adj && t.adj.cm); if (!ts.length) return; ts.forEach(t => putAdj(t, { ...t.adj, ...Object.fromEntries(CM_KEYS.map(k => [k, 0])) })); commit('색 맞추기 없애기'); }
// 붙여넣기·다른 그림판에도 같은 보정: 색 맞추기는 받는 그림의 색으로 다시 계산해요 (같은 기준 그림에 맞춰요)
export async function refitCm(t, a) {
  const v = cleanAdj(a, false) || {}; if (!v.cm) return v;
  const tg = v.cmS && await rawStats(t);
  if (tg) return { ...v, cm: cmMake(v.cmS, tg) };
  CM_KEYS.forEach(k => delete v[k]); return v;
}
// 그래픽카드(WebGL2)를 못 쓰면 새 보정은 그리지 못해요: 한 번만 알려요
let noted = false;
export function glNote() { if (noted || glOk()) return; noted = true; setTimeout(() => toast(`이 컴퓨터에서는 색깔별·레벨·효과·필터 파일·색 맞추기를 쓸 수 없어서 그림에 안 보여요. ${isApp() ? '그래픽 드라이버를 업데이트해 보세요.' : '브라우저 설정에서 하드웨어 가속을 켜 보세요.'}`, 'err'), 0); }
