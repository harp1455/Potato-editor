// 여러 그림판 자동 흰칠과 검토 (8.x의 '모든 그림 자동 흰칠'과 흰칠 화면을 이미지 작업실 안으로 옮겼어요):
// 열린 그림판(탭)마다 가릴 곳을 찾아 흰칠 레이어를 얹고, 위쪽 검토 줄에서 한 장씩 넘기며 보고 고친 뒤 '확인 끝'을 눌러요. 다 보면 한꺼번에 내보내요.
// 그림판의 검토 상태는 c.czr = { ok: 확인 끝, hit: 흰칠을 얹었는지, missed: 윤곽을 못 딴 곳 수(있을 때만) }로 작업에 같이 저장돼요 (다시 열어도 이어서 봐요).
// 일괄 처리의 '그림판으로 열어서 검토하기'도 이 흐름을 써요 (찾는 법과 설정은 자동 흰칠 하나와 같아요).
import { h, icon } from './dom.js';
import { state, commit, emit, onChange, canvasOf, folderById, folderDesc, recording, history } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd, run } from '../core/cmd.js';
import { runJob, check, jobs } from '../core/ai.js';
import { toast, dialog, showMenu } from './overlay.js';
import { flatten, layerPic, layerFromBlob, view, draw, showCanvas, showRect, exportGuard, originOf, setUndoPre, picked } from '../rooms/image.js';
import { setPaint } from '../rooms/paint.js';
import { censorMask, censorCfg, ensurePacks, overlay, showJobs, job, ready, layerOf as picLayer } from './aitools.js';
import { toLayerFrac, fromLayerFrac } from './czlearn.js';
import { coverFitRow, shapeNow } from './coverfit.js';   // picLayer: AI가 다룰 그림 레이어 (붓 자국·흰칠·글자 레이어를 골랐으면 그 아래 그림)

const mk = (w, hh) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; return c; };
const png = c => new Promise(r => c.toBlob(r, 'image/png'));
const mediaOf = l => state.project.media.find(m => m.id === l.mediaId);
const inImg = () => settings.get('room') === 'image';

// ---- 찾고 얹기 ----
// 자동 흰칠 레이어: 원래 레이어에 이어진 것(link.kind 'censor') 또는 그림판 전체에서 찾은 것(cz = 자기 id). 복제한 레이어는 자동 흰칠이 아니에요
export const isAuto = l => !!l && ((!!l.link && l.link.kind === 'censor' && l.link.me === l.id) || l.cz === l.id);
export const autoIn = c => (c ? c.layers.filter(isAuto) : []);
const isPic = l => !l.paint && !l.cover && !l.text && !isAuto(l);
// 그림판의 바탕 그림: 그 그림판을 연 그림, 없으면 가장 크게 보이는 그림 레이어
const area = l => { const m = mediaOf(l); return m.w * m.h * l.scale * l.scale; }, picsOf = c => c.layers.filter(l => isPic(l) && l.visible && mediaOf(l));
export function basePic(c) {
  const ps = picsOf(c);
  return ps.find(l => l.mediaId === c.src) || ps.sort((a, b) => area(b) - area(a))[0] || null;
}
// 찾은 흰칠(M, 그림판 좌표)을 이을 그림: 그 그림판을 연 그림이 없고 비슷한 크기의 그림이 여럿이면 (인물과 배경 나누기·사람별로 나누기 뒤)
// 흰칠 자리를 실제로 그린 그림에 이어요. 그래야 인물 레이어를 옮길 때 흰칠이 따라가요 (배경에 이어 두면 인물만 움직여 가린 곳이 드러나요)
async function baseFor(c, M) {
  const ps = picsOf(c), b = basePic(c); if (!b || b.mediaId === c.src) return b;
  const big = ps.filter(l => !l.link && area(l) >= area(b) * 0.8); if (big.length < 2) return b;
  const k = Math.min(1, 256 / Math.max(c.w, c.h)), W = Math.max(1, Math.ceil(c.w * k)), Hh = Math.max(1, Math.ceil(c.h * k)), ink = [];
  for (const l of big) {
    const t = mk(W, Hh), g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(await flatten({ ...c, layers: [l], bg: '' }), 0, 0, W, Hh);
    g.globalCompositeOperation = 'destination-in'; g.drawImage(M, 0, 0, W, Hh); const d = g.getImageData(0, 0, W, Hh).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i]; ink.push([s, l]);
  }
  ink.sort((x, y) => y[0] - x[0]); return ink[0][0] > 0 ? ink[0][1] : b;
}
// 찾는 일 (시험에서는 가짜로 바꿔 끼워요: __potato.ai.aiHooks.czr.CZ.mask)
export const CZ = { mask: (src, j, say) => censorMask(src, j, say) };
export const czPacks = (k = censorCfg()) => ['deep', 'deepn', k.model === 'precise' ? 'segM' : 'segN', 'samE', 'samD'];
// 찾기: l을 주면 그 레이어 그림만, 없으면 보이는 그대로 (다른 레이어·글자·보정까지 합친 그림. 예전 자동 흰칠은 빼고 봐요)
export async function findCz(c, l, j, say, mask = CZ.mask) {
  if (l) return { ...(await mask(await layerPic(l), j, say)), space: 'layer' };
  return { ...(await mask(await flatten({ ...c, layers: c.layers.filter(x => !isAuto(x)) }), j, say)), space: 'cv' };
}
// 그림판 좌표의 흰칠(M)이 레이어 l 바깥에도 칠해졌는지 (작게 줄여서 봐요)
function outside(c, l, M) {
  const m = mediaOf(l), k = Math.min(1, 512 / Math.max(c.w, c.h)), t = mk(Math.max(1, Math.ceil(c.w * k)), Math.max(1, Math.ceil(c.h * k))), g = t.getContext('2d', { willReadFrequently: true }), w = m.w * l.scale, hh = m.h * l.scale, e = 2 / k;
  g.drawImage(M, 0, 0, t.width, t.height); g.globalCompositeOperation = 'destination-out';
  g.setTransform(k, 0, 0, k, 0, 0); g.translate(l.x + w / 2, l.y + hh / 2); g.rotate((l.rot || 0) * Math.PI / 180); g.fillRect(-w / 2 - e, -hh / 2 - e, w + 2 * e, hh + 2 * e);
  const d = g.getImageData(0, 0, t.width, t.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) return true;
  return false;
}
// 그림판 좌표의 흰칠을 레이어 그림 좌표로 옮겨요 (옮기기·크기·돌리기·뒤집기를 거꾸로). 그래야 원래 그림을 옮기거나 뒤집어도 흰칠이 따라가요.
// 그 레이어 바깥에 칠한 곳이 있으면(다른 레이어에서 찾은 곳) 옮기지 않고 null (그림판 좌표 그대로 얹어요)
function toLayer(c, l, M) {
  const m = mediaOf(l); if (!m || outside(c, l, M)) return null;
  const k = Math.min(1, 4096 / Math.max(m.w, m.h)), out = mk(Math.max(1, Math.round(m.w * k)), Math.max(1, Math.round(m.h * k))), g = out.getContext('2d'), s = l.scale;
  g.setTransform(new DOMMatrix().scale(out.width / m.w, out.height / m.h).translate(m.w / 2, m.h / 2).scale((l.flipX ? -1 : 1) / s, (l.flipY ? -1 : 1) / s).rotate(-(l.rot || 0)).translate(-(l.x + m.w * s / 2), -(l.y + m.h * s / 2)));
  g.imageSmoothingEnabled = false;   // 가장자리가 반쯤 비치지 않게
  g.drawImage(M, 0, 0, c.w, c.h); return out;
}
// 찾은 흰칠(r)을 그림판에 얹어요. 이 그림판의 예전 자동 흰칠은 새것으로 바꿔요 (겹겹이 쌓이지 않게).
// 레이어만 보고 찾았으면 그 레이어에 이어진 예전 것만 바꾸고 (다른 그림 레이어의 흰칠은 그대로), 보이는 그대로 찾았으면 이 그림판의 자동 흰칠을 모두 바꿔요
export async function putCz(c, l, r) {
  const olds = c.layers.filter(x => isAuto(x) && (r.space === 'cv' || x.cz === x.id || (x.link && x.link.of === l.id)));
  let base = l, pic = r.canvas;
  if (r.space === 'cv') { base = await baseFor(c, r.canvas); pic = base && toLayer(c, base, r.canvas); if (!pic) base = null; }
  const keep = base && olds.find(x => x.link && x.link.of === base.id);   // 같은 그림에 이어진 예전 것은 그 자리(레이어 차례·이름)를 그대로 써요
  c.layers = c.layers.filter(x => !olds.includes(x) || x === keep);
  let n;
  if (base) { n = await overlay(c, base, pic, base.name + ' 흰칠', 'censor', { fresh: true }); delete n.cz; }   // fresh: 따로 움직이던 예전 흰칠이어도 새 흰칠은 원래 그림 자리에 (예전 자리에 두면 찾은 곳이 드러나요)
  else { const s0 = state.project.sel; n = await layerFromBlob(c, await png(r.canvas), c.name + ' 흰칠', { hidden: true, scale: c.w / r.canvas.width }); n.cz = n.id; state.project.sel = state.project.activeCanvas === c.id ? n.id : s0; }
  n.paint = true; n.czAi = n.mediaId;   // 지우개와 가리기 붓으로 고칠 수 있게. czAi = AI가 얹은 그대로의 그림 (손으로 고쳤는지 알려고)
  // 흰칠 덩어리마다 찾은 부위를 이 레이어 그림 위의 점으로 적어 둬요 (레이어를 옮겨도 따라가게). 흰칠 모델 가르치기의 학습 자료에 써요 (czlearn.js)
  const parts = (r.parts || []).filter(p => p.c);
  if (parts.length) n.czCls = parts.map(p => ({ c: p.c, ...toLayerFrac(n, ...(r.space === 'layer' && l ? fromLayerFrac(l, p.u, p.v) : [p.u * c.w, p.v * c.h])) })); else delete n.czCls;
  return n;
}
// 이 그림판의 자동 흰칠을 손으로 고쳤는지 (검토 줄의 칠하기·지우기, 가리기 붓): 다시 찾으면 고친 것이 새 결과로 바뀌어서 알려 줘요
const handEdited = c => autoIn(c).some(x => x.czAi && x.mediaId !== x.czAi);
const EDITED = '예전 흰칠에 손으로 고친 곳이 있었는데 새 결과에는 들어 있지 않아요. 모자란 곳이 없는지 꼭 봐 주세요.';
export const MISSED = n => `가릴 곳 ${n}군데는 크기와 자리를 바꿔 다시 봐도 윤곽을 따지 못해서 칠하지 않았어요. 그곳은 가리기 붓으로 직접 칠해 주세요.`;
// spots: 못 딴 곳의 자리 (그림판 좌표 [x, y, w, h]). 레이어만 보고 찾았으면 레이어 비율을 그림판 자리로 옮겨요 (돌린 레이어는 네 귀퉁이를 감싸는 네모)
const spotsOf = (r, c, l) => (r.spots || []).map(([u, v, w, hh]) => {
  const pts = r.space === 'layer' && l ? [[u, v], [u + w, v], [u, v + hh], [u + w, v + hh]].map(([a, b]) => fromLayerFrac(l, a, b)) : [[u * c.w, v * c.h], [(u + w) * c.w, (v + hh) * c.h]];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y].map(Math.round);
});
const reviewResult = (r, c, l) => ({ ok: false, hit: !!r.found, ...(r.missed > 0 ? { missed: r.missed, ...(c && r.spots && r.spots.length ? { spots: spotsOf(r, c, l) } : {}) } : {}) });
const srcText = l => (l ? `'${l.name}' 레이어에서` : '보이는 그대로(모든 레이어를 합친 그림)에서');
// 자동 흰칠 하나 (AI 메뉴, Alt+W): 설정의 '찾을 그림'에 따라 보이는 그대로 또는 고른 레이어에서 찾아요
export function censorHere() {
  const k = censorCfg(), one = k.src === 'layer';
  return job('자동 흰칠', czPacks(k), async (j, say, c, l) => {
    const r = await findCz(c, one ? l : null, j, say); ready(j, c, one ? l : null);
    const had = autoIn(c).length, rv = !!c.czr;
    if (!r.found) {
      if (rv || r.missed) { c.czr = reviewResult(r, c, one ? l : null); commit('자동 흰칠 · ' + c.name); }
      if (r.missed) { toast(MISSED(r.missed) + (had ? ' 예전 자동 흰칠은 그대로 두었어요.' : ''), 'err'); return; }
      toast(had ? '이번에는 가릴 곳을 찾지 못해서 예전 자동 흰칠을 그대로 두었어요. 직접 보고 모자란 곳은 가리기 붓으로 칠해 주세요.' : '가릴 곳을 찾지 못했어요. 수동 흰칠(가리기 붓)로 직접 가릴 수 있어요. 다른 레이어에 그려진 곳까지 보려면 자동 흰칠 설정에서 \'보이는 그대로\'를 골라요.');
      return;
    }
    if (r.retried) toast('처음에는 못 찾아서 더 꼼꼼히 찾았어요. 가린 자리가 맞는지 확인해 주세요.');
    if (r.missed) toast(MISSED(r.missed), 'err');
    const ed = handEdited(c), n = await putCz(c, one ? l : null, r); if (rv || r.missed) c.czr = reviewResult(r, c, one ? l : null);
    commit('자동 흰칠'); toast(had ? `예전 자동 흰칠 레이어를 새 결과로 바꿨어요.${ed ? ' ' + EDITED : ''} 예전 것이 나으면 Ctrl+Z로 되돌려요.` : `${srcText(one && l)} 찾아 '${n.name}' 레이어로 가렸어요. ${n.link ? '원래 그림을 옮기거나 뒤집으면 흰칠도 함께 따라가요.' : ''}`);
  });
}

// ---- 열린 그림판 모두 ----
const RUNKEY = 'czTabs';
// 열린 그림판 모두 자동 흰칠이 아직 찾지 않은 그림판 id: 그동안은 내보내지 않아요 (흰칠 없이 나가지 않게). 일괄 처리의 '마저 하기'도 기다려요
const czWait = new Set();
export const czBusy = list => list.filter(c => c && czWait.has(c.id));
// ids의 그림판마다 찾아서 얹어요. 그림판 하나가 끝날 때마다 기록해서, 멈춰도 그때까지 한 것은 남아요 (그 그림판에서 Ctrl+Z로 하나씩 뺄 수 있어요).
// 찾을 그림판은 처음에 모두 '아직 찾지 않음'(czr.none)으로 표시해 둬요: 멈추거나 실패해서 못 찾은 그림판은 검토 목록에 남고, 내보낼 때 물어봐요
// o.src = 'view' | 'layer' (없으면 설정), o.mask = 찾는 일 (일괄 처리가 자기 것을 넘겨요), o.title = 작업 이름
export async function censorTabs(ids, o = {}) {
  if (jobs.some(x => x.state === 'run' && x.key === RUNKEY)) { toast('열린 그림판 자동 흰칠이 벌써 돌고 있어요. 진행은 아래 상태 줄이나 AI 작업 패널에서 봐요.'); showJobs(); return null; }
  const k = censorCfg(), one = (o.src || k.src) === 'layer', P0 = state.project, act = P0.activeCanvas, l0 = one ? picLayer() : null;
  if (!ids.length) { toast('흰칠할 그림판이 없어요.'); return null; }
  if (!await ensurePacks(czPacks(k))) return null;
  if (jobs.some(x => x.state === 'run' && x.key === RUNKEY)) { toast('열린 그림판 자동 흰칠이 벌써 돌고 있어요. 진행은 아래 상태 줄이나 AI 작업 패널에서 봐요.'); showJobs(); return null; }   // 팩을 받는 사이 또 눌렀으면
  let marked = false;
  for (const id of ids) { const c = P0.canvases.find(x => x.id === id); if (!c) continue; czWait.add(id); if (!c.czr) { c.czr = { ok: false, hit: false, none: true }; marked = true; } }
  RV.on = true; emit();   // 먼저 끝난 그림판부터 넘겨 보며 확인할 수 있게 검토 줄을 바로 띄워요
  const hit = [], miss = [], kept = [], eds = [], failed = []; let J = null, err = null, r = null;
  try {
    r = await runJob(o.title || `자동 흰칠 (그림판 ${ids.length}개)`, async (j, say) => {
      J = j;
      for (const [i, id] of ids.entries()) {
        check(j); const c = P0.canvases.find(x => x.id === id); if (!c) continue;   // 도는 사이 지운 그림판
        const l = one ? (id === act && l0 && c.layers.includes(l0) ? l0 : basePic(c)) : null, line = `${i + 1} / ${ids.length}: ${c.name}`;
        if (one && !l) { miss.push(c.name); c.czr = { ok: false, hit: false }; czWait.delete(id); commit('자동 흰칠 · ' + c.name); continue; }
        say(line, i / ids.length);
        const f = await findCz(c, l, j, (t, p) => say(`${line} (${String(t || '').replace('…', '')})`, (i + Math.min(0.95, p || 0.5)) / ids.length), o.mask);
        check(j); if (!P0.canvases.includes(c) || (l && !c.layers.includes(l))) continue;
        if (f.found) { if (handEdited(c)) eds.push(c.name); await putCz(c, l, f); hit.push(c.name); } else { (autoIn(c).length ? kept : miss).push(c.name); }
        if (f.missed) failed.push(c.name);
        c.czr = reviewResult(f, c, l); czWait.delete(id); commit('자동 흰칠 · ' + c.name);
      }
    }, { key: RUNKEY, ai: true });
  } catch (e) { err = e; } finally { ids.forEach(id => czWait.delete(id)); }
  const done = hit.length + miss.length + kept.length, names = a => a.slice(0, 6).join(', ') + (a.length > 6 ? ` 외 ${a.length - 6}개` : '');
  if (marked && !done && state.project === P0) commit('자동 흰칠 · 찾기 전에 멈춤');   // 아직 찾지 않은 표시도 기록에 남겨요 (다시 열어도 내보낼 때 물어보게)
  const warn = failed.length ? ` 윤곽 미처리 ${failed.length}개는 직접 확인해 주세요.` : '';
  const tail = warn + (miss.length ? ` 못 찾은 그림판 ${miss.length}개(${names(miss)})는 꼭 직접 봐 주세요.` : '') + (kept.length ? ` ${kept.length}개는 이번에 못 찾아서 예전 흰칠을 그대로 두었어요.` : '')
    + (eds.length ? ` ${names(eds)}: 손으로 고친 예전 흰칠이 새 결과로 바뀌었어요. 모자란 곳이 없는지 꼭 봐 주세요.` : '');
  const left = ids.map(id => P0.canvases.find(c => c.id === id)).filter(c => c && c.czr && c.czr.none).map(c => c.name);   // 멈추거나 실패해서 찾지 못한 그림판
  if (J) { J.text = (J.state === 'stop' ? '멈췄어요. ' : J.state === 'err' ? J.text + ' ' : '끝났어요. ') + `흰칠 ${hit.length}개` + warn + (miss.length ? ` · 못 찾음: ${names(miss)}` : '') + (left.length ? ` · 안 찾음: ${names(left)}` : ''); emit(); }   // AI 작업 패널에도 남겨요
  const rest = left.length ? ` 찾지 못한 그림판 ${left.length}개는 탭에 !로 남겨 두었어요. 내보내기 전에 다시 찾거나 직접 가려 주세요.` : '';
  if (err) toast(`자동 흰칠을 끝내지 못했어요. ${err.message || ''}${done ? ` 그 전까지 그림판 ${done}개는 했어요.` + tail : ''}${rest}`, 'err');
  else if (!r && J && J.state === 'stop') toast(`멈췄어요. ${done ? `그림판 ${done}개까지 했고 ${hit.length}개에 흰칠을 얹었어요.${tail} 그 그림판에서 Ctrl+Z로 뺄 수 있어요.` : '얹은 흰칠은 없어요.'}${rest}`);
  else toast(`그림판 ${done}개 가운데 ${hit.length}개에 흰칠을 얹었어요.${tail} 위쪽 검토 줄에서 ←/→로 넘기며 보고, 맞으면 Enter(확인 끝)를 눌러요.`);
  const cur = canvasOf(), first = ids.map(id => P0.canvases.find(c => c.id === id)).find(c => c && c.czr && !c.czr.ok);
  if (done && inImg() && first && !(cur && cur.czr && !cur.czr.ok)) goTo(first);   // 벌써 확인할 그림판을 보고 있으면 그대로 둬요
  return { hit, miss, kept, stopped: !!(J && J.state === 'stop'), err };
}
// '열린 그림판 모두 자동 흰칠'('같은 폴더 그림판'): 확인 끝난 그림판이 있으면 건너뛸지 물어요
async function censorAll(all = state.project.canvases) {
  const okd = all.filter(c => c.czr && c.czr.ok);
  let ids = all.map(c => c.id);
  if (okd.length) {
    const v = await new Promise(res => dialog({ title: '열린 그림판 모두 자동 흰칠', body: h('p.dlg-text', null, `벌써 확인 끝난 그림판이 ${okd.length}개 있어요. 그 그림판은 건너뛸까요? 다시 찾으면 그 그림판의 자동 흰칠(고친 것까지)이 새 결과로 바뀌어요.`), onClose: res,
      buttons: [{ label: '취소' }, { label: '모두 다시 찾기', value: 'all' }, { label: `확인 끝난 ${okd.length}개는 건너뛰기`, primary: true, value: 'skip' }] }));
    if (!v) return; if (v === 'skip') ids = all.filter(c => !(c.czr && c.czr.ok)).map(c => c.id);
    if (!ids.length) { toast('다시 찾을 그림판이 없어요.'); return; }
  }
  return censorTabs(ids);
}

// ---- 검토 ----
export const RV = { on: false, peek: false };
// 일괄 처리가 그림판으로 열어 검토 중이면 마지막 단추가 '일괄 처리 마저 하기'가 돼요: { label, ids: 그 그림판 id들(Set), run }
export const czFinish = { label: '', ids: null, run: null };
const revTabs = () => state.project.canvases.filter(c => c.czr);
// 지금 그림판과 같은 폴더(하위 폴더까지)의 그림판들 (8.x의 '이 폴더 자동 흰칠'). 그림판을 연 그림이 든 폴더로 봐요
const foldOf = c => { const m = originOf(c); return (m && m.folder) || null; };
const sameFold = () => { const c = canvasOf(), f = c && foldOf(c); if (!f) return []; const set = folderDesc(f); return state.project.canvases.filter(x => set.has(foldOf(x))); };
// 이 그림판의 자동 흰칠 지우기 (8.x의 '이 그림 흰칠 지우기'): 손으로 칠한 그리기 레이어는 그대로예요
// 흰칠을 지워도 '윤곽을 못 딴 곳'(missed)은 그대로 남은 일이라 표시를 지우지 않아요
function clearHere() { const c = canvasOf(), a = autoIn(c); if (!a.length) { toast('이 그림판에 자동 흰칠이 없어요.'); return; } c.layers = c.layers.filter(l => !a.includes(l)); if (c.czr) c.czr = { ok: false, hit: false, ...(c.czr.missed > 0 ? { missed: c.czr.missed, ...(c.czr.spots ? { spots: c.czr.spots } : {}) } : {}) }; if (a.some(l => l.id === state.project.sel)) state.project.sel = null; commit('자동 흰칠 지우기'); toast(`자동 흰칠 레이어 ${a.length}개를 지웠어요. Ctrl+Z로 되돌려요.`); }
const running = () => jobs.find(x => x.state === 'run' && x.key === RUNKEY);
export const czRunning = () => !!running();   // 열린 그림판 모두 자동 흰칠이 도는 중인지 (일괄 처리가 그림판을 열기 전에 봐요)
// 그림판으로 가서 그 그림판의 자동 흰칠 레이어를 골라 둬요 (B·E로 바로 고치게)
function goTo(c) { RV.spot = -1; peek(false); showCanvas(c.id); const a = autoIn(c)[0]; if (a) state.project.sel = a.id; emit(); }
function step(d) {
  const L = revTabs(), c = canvasOf(), i = L.indexOf(c); if (!L.length) return;
  const t = i < 0 ? L[d > 0 ? 0 : L.length - 1] : L[i + d];
  if (!t) { toast(d > 0 ? '마지막 그림판이에요.' : '첫 그림판이에요.'); return; }
  goTo(t);
}
// 아직 확인하지 않은 다음 그림판 (지금 것 뒤에서 먼저, 없으면 앞에서)
const nextTodo = c => { const L = revTabs(), i = L.indexOf(c); return [...L.slice(i + 1), ...L.slice(0, Math.max(0, i))].find(x => !x.czr.ok) || null; };
// 흰칠이 하나도 없는지: 자동 흰칠도, 손으로 칠한 그리기 레이어도 없으면
const bare = c => !autoIn(c).length && !c.layers.some(l => (l.paint || l.cover) && l.visible);
let lastOk = null;   // 방금 누른 확인 끝 { it: 그 기록, from: 확인한 그림판, to: 저절로 넘어간 그림판 }
async function okHere() {
  while (recording()) await new Promise(r => setTimeout(r, 30));   // 방금 그은 붓질이 먼저 기록되게 (되돌리기 차례가 거꾸로 되지 않게)
  let c = canvasOf(); if (!c || !c.czr) return;
  if (czWait.has(c.id)) { toast('이 그림판은 아직 가릴 곳을 찾는 중이에요. 다 찾은 뒤에 확인해 주세요.'); return; }
  if (c.czr.ok) { const n = nextTodo(c); if (n) goTo(n); else toast('모두 확인했어요. 위 줄의 마지막 단추로 저장해요.'); return; }
  if (bare(c) && (c.czr.hit || c.czr.none)) {   // 찾은 흰칠을 지웠거나 되돌렸거나, 찾기 전에 멈춘 그림판: 안 가린 채 넘어가지 않게 한 번 물어요 (못 찾은 그림판은 줄에 이미 알려요)
    const id = c.id, v = await new Promise(res => dialog({ title: '흰칠 없이 확인할까요?', onClose: res,
      body: h('p.dlg-text', null, `'${c.name}'에는 지금 흰칠이 없어요${c.czr.none ? ' (찾기 전에 멈췄거나 되돌렸어요)' : ' (찾은 흰칠을 지웠거나 되돌렸어요)'}. 가릴 곳이 없는지 한 번 더 봐 주세요.`),
      buttons: [{ label: '다시 찾기', value: 'find' }, { label: '취소' }, { label: '흰칠 없이 확인 끝', primary: true, value: 'ok' }] }));
    if (v === 'find') run('ai.censor');
    c = canvasOf(); if (v !== 'ok' || !c || c.id !== id || !c.czr || c.czr.ok) return;
  }
  c.czr = { ...c.czr, ok: true }; commit('확인 끝 · ' + c.name);
  const n = nextTodo(c); lastOk = { it: history.items[history.at], from: c.id, to: n ? n.id : c.id };
  if (n) goTo(n); else toast(`그림판 ${revTabs().length}개를 모두 확인했어요. 위 줄의 '${finLabel()}'로 저장해요.`);
}
// 확인 끝 바로 뒤의 Ctrl+Z: 저절로 넘어간 그림판의 일(자동 흰칠 등)이 아니라 방금 누른 확인 끝을 풀어요. 그 그림판으로 돌아가서 보여 줘요
function undoOk() {
  const L = lastOk; lastOk = null; const c = canvasOf();
  if (!L || !RV.on || history.items[history.at] !== L.it || !c || c.id !== L.to || !state.project.canvases.some(x => x.id === L.from)) return;
  if (L.from !== c.id) showCanvas(L.from);
  toast(`'${canvasOf().name}' 그림판의 확인 끝을 풀었어요. 다시 보고 Enter를 눌러요.`);
}
function unOk() { const c = canvasOf(); if (!c || !c.czr || !c.czr.ok) return; c.czr = { ...c.czr, ok: false }; commit('확인 끝 풀기 · ' + c.name); }
// 칠하기(B): 가리기 붓의 흰칠로, 자동 흰칠 레이어에 더 칠해요 (없으면 그림 위에 새 그리기 레이어가 생겨요)
function paintMore() {
  const c = canvasOf(); if (!c) return; const a = autoIn(c)[0], b = basePic(c);
  state.project.sel = a ? a.id : b ? b.id : null; setPaint('cover', 'white'); run('tool.cover'); emit();
}
// 채우기(G): 흰칠 채우기 도구로, 테두리 안을 눌러 한 번에 메워요 (칠하기처럼 자동 흰칠 레이어에 더해요)
function fillMore() {
  const c = canvasOf(); if (!c) return; const a = autoIn(c)[0], b = basePic(c);
  state.project.sel = a ? a.id : b ? b.id : null; setPaint('cover', 'white'); run('tool.cfill'); emit();
}
// 지우기(E): 잘못 칠한 흰칠을 지워요. 그리기 레이어를 골라 두었으면 그것을, 아니면 자동 흰칠 레이어를
function eraseMore() {
  const c = canvasOf(); if (!c) return; const cur = c.layers.find(l => l.id === state.project.sel), a = cur && cur.paint ? cur : autoIn(c)[0];
  if (!a) { toast('지울 흰칠이 없어요. 모자란 곳은 칠하기(B)로 가려요.'); return; }
  state.project.sel = a.id; run('tool.eraser'); emit();
}
// 원래 그림 잠깐 보기(V를 누르고 있기): 화면에서만 흰칠·그리기 레이어를 빼고 그려요 (내보내기와 기록은 그대로)
function peek(on) {
  on = !!on; if (RV.peek === on) return; RV.peek = on; const c = canvasOf();
  view.hide = on && c ? new Set(c.layers.filter(l => isAuto(l) || l.paint || l.cover).map(l => l.id)) : null; draw(); renderBar(true);
}
const finLabel = () => (czFinish.run && revTabs().some(c => czFinish.ids && czFinish.ids.has(c.id)) ? `모두 확인했어요 → ${czFinish.label}` : '모두 확인했어요 → 내보내기');
function finish() {
  if (czFinish.run && revTabs().some(c => czFinish.ids && czFinish.ids.has(c.id))) return czFinish.run();
  run('file.exportDlg', 'all');   // 범위 '모두'로 내보내기 창 (확인하지 않은 그림판이 있으면 내보낼 때 물어요)
}
function reviewToggle(on = !RV.on) {
  if (!on) { RV.on = false; peek(false); emit(); return; }
  const P = state.project; if (!P.canvases.length) { toast('검토할 그림판이 없어요.'); return; }
  if (settings.get('room') !== 'image') settings.set('room', 'image');
  if (!revTabs().length) { for (const c of P.canvases) c.czr = { ok: false, hit: autoIn(c).length > 0 }; commit('자동 흰칠 검토 시작'); }   // 아직 자동 흰칠을 안 했으면 열린 그림판을 모두 검토해요
  RV.on = true; const c = canvasOf(); if (!c || !c.czr) goTo(revTabs().find(x => !x.czr.ok) || revTabs()[0]); else emit();
  toast('검토 줄을 띄웠어요. ←/→로 넘기고, V를 누르고 있으면 흰칠 없이 보여요. B로 더 칠하고, G로 테두리 안을 한 번에 메우고, E로 지운 뒤 Enter로 확인 끝을 눌러요.');
}
function clearMarks() { const L = revTabs(); if (!L.length) return; L.forEach(c => { delete c.czr; }); RV.on = false; peek(false); commit('자동 흰칠 검토 표시 지우기'); toast(`그림판 ${L.length}개의 검토 표시를 지웠어요.`); }
// 내보낼 때: 확인하지 않은 그림판이 있으면 물어요. true면 내보내요 (go = 그래도 할 때의 단추 이름: 컷 페이지로 열기 등)
async function askExport(list, go = '그래도 내보내기') {
  const nm = a => a.slice(0, 5).map(c => c.name).join(', ') + (a.length > 5 ? ` 외 ${a.length - 5}개` : '');
  const wait = czBusy(list);   // 아직 찾는 중: 흰칠 없이 나가지 않게 내보내지 않아요
  if (wait.length) {
    const v = await new Promise(res => dialog({ title: '자동 흰칠을 찾는 중이에요', onClose: res, body: h('p.dlg-text', null, `내보낼 그림판 가운데 ${wait.length}개(${nm(wait)})는 아직 자동 흰칠을 찾고 있어요. 다 찾은 뒤에 검토 줄에서 확인하고 내보내 주세요.`),
      buttons: [{ label: '진행 보기', value: 'jobs' }, { label: '닫기', primary: true }] }));
    if (v === 'jobs') showJobs();
    return false;
  }
  const left = list.filter(c => c.czr && !c.czr.ok); if (!left.length) return true;
  const none = left.filter(c => c.czr.none).length, miss = left.filter(c => !c.czr.hit && !c.czr.none && !c.czr.missed).length;
  const failed = left.filter(c => c.czr.missed);
  const v = await new Promise(res => dialog({ title: '확인하지 않은 그림판이 있어요', onClose: res,
    body: h('p.dlg-text', null, `자동 흰칠을 아직 확인하지 않은 그림판이 ${left.length}개 있어요 (${nm(left)}).${failed.length ? ` 윤곽 미처리 ${failed.length}개(${nm(failed)})를 직접 확인해 주세요.` : ''}${miss ? ` 그 가운데 ${miss}개는 가릴 곳을 못 찾은 그림판이에요.` : ''}${none ? ` ${none}개는 찾기 전에 멈춰서 흰칠이 없어요.` : ''} 놓친 곳이 그대로 나갈 수 있어요.`),
    buttons: [{ label: '검토하러 가기', value: 'go' }, { label: '취소' }, { label: go, primary: true, value: 'ok' }] }));
  if (v === 'go') { RV.on = true; if (settings.get('room') !== 'image') settings.set('room', 'image'); goTo(failed[0] || left[0]); }
  return v === 'ok';
}

// ---- 검토 줄 (이미지 작업실의 탭 줄 바로 아래) ----
let bar = null, barKey = '';
const BTN = 'white-space:nowrap';
function renderBar(force) {
  const host = document.querySelector('main.center[data-room="image"] .doc'), L = revTabs();
  if (!RV.on || !inImg() || !host || !L.length) { if (bar) { bar.remove(); bar = null; barKey = ''; } return; }
  const c = canvasOf(), job0 = running(), key = JSON.stringify([c && c.id, L.map(x => [x.id, x.name, x.czr.ok, x.czr.hit, x.czr.missed, (x.czr.spots || []).length, !!x.czr.none, czWait.has(x.id)]), autoIn(c).map(x => x.id), RV.peek, view.tool, job0 && job0.text, finLabel(), shapeNow(), picked().map(l => l.id)]);
  if (!force && bar && bar.isConnected && bar.parentNode === host && key === barKey) return;
  barKey = key;
  const i = L.indexOf(c), n = L.length, ok = L.filter(x => x.czr.ok).length, cur = c && c.czr, miss = L.filter(x => !x.czr.ok && !x.czr.hit && !x.czr.missed && !czWait.has(x.id)), all = ok === n, nn = miss.filter(x => x.czr.none).length;
  const failed = L.filter(x => !x.czr.ok && x.czr.missed && !czWait.has(x.id));
  const b = (label, title, f, o = {}) => h('button.btn.small' + (o.primary ? '.primary' : '') + (o.on ? '.on' : ''), { title, style: BTN, disabled: !!o.off, onclick: f, ...(o.ev || {}) }, label);
  const status = !cur ? ['이 그림판은 검토 목록에 없어요', 'var(--dim)'] : cur.ok ? ['확인 끝', 'var(--potato)'] : czWait.has(c.id) ? ['가릴 곳을 찾는 중이에요', 'var(--dim)'] : cur.none ? [bare(c) ? '흰칠이 없어요. 찾기 전에 멈췄어요(되돌렸을 수도 있어요). 다시 찾기를 누르거나 직접 가려 주세요' : '찾기 전에 멈췄어요. 다시 찾기를 누르거나 직접 가려 주세요', '#e8862a'] : cur.missed ? [`${cur.hit ? '일부 미처리' : '윤곽 실패'} ${cur.missed}곳 · 직접 확인해 주세요`, '#e8862a'] : !cur.hit ? [autoIn(c).length ? '이번에 못 찾아서 예전 흰칠이에요. 꼭 직접 봐 주세요' : '가릴 곳을 못 찾았어요. 꼭 직접 봐 주세요', '#e8862a'] : ['확인 전', 'var(--text)'];
  const listMenu = e => { const r = e.currentTarget.getBoundingClientRect(); showMenu([{ head: `검토할 그림판 ${n}개 (확인 끝 ${ok}개)` }, ...L.map((x, k) => ({ label: `${k + 1}. ${x.czr.ok ? '✓ ' : x.czr.hit && !x.czr.missed ? '' : '! '}${x.name}`, checked: x === c, run: () => goTo(x) }))], r.left, r.bottom + 2); };
  const nb = h('div.czr-strip', { role: 'toolbar', 'aria-label': '자동 흰칠 검토', style: 'display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;min-height:34px;padding:3px 8px 3px 12px;background:var(--sel2);border-bottom:1px solid var(--line);flex:none;min-width:0' },   // 좁은 창에서는 두 줄로
    h('button.icon-btn.small', { title: '검토 줄 닫기 (확인 표시는 남아요. AI 칸의 자동 흰칠 검토로 다시 열어요)', 'aria-label': '검토 줄 닫기', onclick: () => reviewToggle(false) }, icon('close', 12)),
    h('b', { style: 'font-size:calc(12px*var(--fs,1));' + BTN }, '자동 흰칠 검토'),
    b(h('span', { style: 'display:inline-grid;transform:scaleX(-1)' }, icon('chevron', 12)), '앞 그림판 (←)', () => step(-1), { off: i === 0, ev: { 'aria-label': '앞 그림판' } }),
    b(`${ok} / ${n} 확인`, '검토할 그림판 목록 (눌러서 바로 가기)', listMenu, { ev: { 'aria-label': `그림판 ${n}개 가운데 ${ok}개 확인 끝. 눌러서 목록 보기` } }),
    b(icon('chevron', 12), '다음 그림판 (→)', () => step(1), { off: i >= n - 1, ev: { 'aria-label': '다음 그림판' } }),
    h('span', { role: 'status', style: `font-size:calc(12px*var(--fs,1));color:${status[1]};${BTN}` }, status[0]),
    cur && !cur.ok && cur.spots && cur.spots.length ? b(`못 딴 곳 보기${cur.spots.length > 1 ? ` (${cur.spots.length})` : ''}`, '윤곽을 못 딴 자리를 크게 보여 줘요. 다시 누르면 다음 자리로 가요', () => { const S = cur.spots, k = (RV.spot = ((RV.spot ?? -1) + 1) % S.length); showRect(...S[k]); }) : null,
    failed.length ? b(`미처리 ${failed.length}개`, '윤곽을 못 딴 곳이 있는 다음 그림판으로 가요', () => goTo(failed.find(x => L.indexOf(x) > i) || failed[0])) : null,
    miss.length ? b(nn ? `못 찾음·안 찾음 ${miss.length}개` : `못 찾음 ${miss.length}개`, '가릴 곳을 못 찾았거나 찾기 전에 멈춘 그림판으로 가요. 손에 가렸거나 작게 그려진 것은 AI가 놓칠 수 있어요', () => goTo(miss.find(x => L.indexOf(x) > i) || miss[0])) : null,
    job0 ? h('span', { style: `font-size:calc(12px*var(--fs,1));color:var(--dim);${BTN}` }, `찾는 중 ${Math.round(job0.p * 100)}%`) : null,
    h('span.tool-vsep'),
    b('칠하기', '흰칠을 더 칠해요: 가리기 붓의 흰칠 (B)', paintMore, { off: !cur, on: view.tool === 'cover' }),
    b('채우기', '테두리 안을 누르면 한 번에 흰칠로 메워요: 흰칠 채우기 (G)', fillMore, { off: !cur, on: view.tool === 'cfill' }),
    b('지우기', '잘못 칠한 흰칠을 지워요: 지우개 (E)', eraseMore, { off: !cur, on: view.tool === 'eraser' }),
    b('원래 그림', '누르고 있는 동안 흰칠 없이 원래 그림을 봐요 (V를 누르고 있기)', null, { off: !cur, on: RV.peek, ev: { onpointerdown: e => { e.preventDefault(); peek(true); }, onpointerup: () => peek(false), onpointerleave: () => peek(false) } }),
    h('span.tool-vsep'),
    cur ? coverFitRow() : null,
    cur ? h('span.tool-vsep') : null,
    cur && cur.ok ? b('확인 끝 ✓', '확인 끝을 풀어요', unOk, { on: true }) : b('확인 끝', '이 그림판은 다 봤어요. 다음 확인할 그림판으로 가요 (Enter)', okHere, { off: !cur, primary: !!cur }),
    b('다시 찾기', '이 그림판만 가릴 곳을 다시 찾아요. 이 그림판의 자동 흰칠이 새 결과로 바뀌어요', () => run('ai.censor'), { off: !c }),
    h('span', { style: 'flex:1 0 8px' }),
    b(finLabel(), all ? '확인 끝난 그림판을 모두 저장해요' : `아직 확인하지 않은 그림판이 ${n - ok}개 있어요. 저장할 때 한 번 더 물어봐요`, finish, { primary: all }));
  if (bar && bar.parentNode === host) bar.replaceWith(nb); else { if (bar) bar.remove(); host.insertBefore(nb, host.querySelector('.optbar')); }
  bar = nb;
}
const typingIn = t => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function registerCzCmds() {
  setUndoPre(undoOk);
  const many = () => state.project.canvases.length;
  const here = () => RV.on && inImg() && !!canvasOf() && !!canvasOf().czr;
  addCmd({ id: 'ai.censorAll', get title() { return `열린 그림판 모두 자동 흰칠${many() > 1 ? ` (${many()}개)` : ''}`; }, menu: 'AI', group: 'cz', room: 'image', keys: 'Ctrl+Alt+W', words: '가리기 모자이크 검열 성기 여러 장 모든 그림 탭 일괄 검토', enabled: () => inImg() && many() > 0, run: censorAll });
  addCmd({ id: 'ai.censorFolder', get title() { const c = canvasOf(), f = c && folderById(foldOf(c)); return f ? `'${f.name}' 폴더 그림판 자동 흰칠 (${sameFold().length}개)` : '같은 폴더 그림판 자동 흰칠'; }, menu: 'AI', group: 'cz', room: 'image', words: '가리기 검열 성기 폴더 여러 장', enabled: () => inImg() && sameFold().length > 1 && sameFold().length < many(), run: () => censorAll(sameFold()) });
  addCmd({ id: 'ai.censorClear', title: '이 그림판의 자동 흰칠 지우기', menu: 'AI', group: 'cz', room: 'image', words: '가리기 흰칠 없애기 빼기', enabled: () => inImg() && autoIn(canvasOf()).length > 0, run: clearHere });
  addCmd({ id: 'ai.czReview', get title() { return RV.on ? '자동 흰칠 검토 줄 닫기' : '자동 흰칠 검토 (그림판 넘기며 확인)'; }, menu: 'AI', group: 'cz', room: 'image', keys: 'Alt+Shift+W', words: '흰칠 확인 검토 넘기기 확인 끝 내보내기', checked: () => RV.on, enabled: () => inImg() && many() > 0, run: () => reviewToggle() });
  addCmd({ id: 'ai.czOk', title: '자동 흰칠 검토: 이 그림판 확인 끝 (Enter)', menu: null, room: 'image', words: '흰칠 확인', enabled: here, run: okHere });
  addCmd({ id: 'ai.czNext', title: '자동 흰칠 검토: 다음 그림판 (→)', menu: null, room: 'image', words: '흰칠 넘기기', enabled: () => RV.on && inImg() && revTabs().length > 0, run: () => step(1) });
  addCmd({ id: 'ai.czPrev', title: '자동 흰칠 검토: 앞 그림판 (←)', menu: null, room: 'image', words: '흰칠 넘기기', enabled: () => RV.on && inImg() && revTabs().length > 0, run: () => step(-1) });
  addCmd({ id: 'ai.czPaint', title: '자동 흰칠 검토: 흰칠 더 칠하기 (B)', menu: null, room: 'image', words: '흰칠 가리기 붓', enabled: here, run: paintMore });
  addCmd({ id: 'ai.czFill', title: '자동 흰칠 검토: 테두리 안 흰칠 채우기 (G)', menu: null, room: 'image', words: '흰칠 채우기 페인트 메우기', enabled: here, run: fillMore });
  addCmd({ id: 'ai.czErase', title: '자동 흰칠 검토: 흰칠 지우기 (E)', menu: null, room: 'image', words: '흰칠 지우개', enabled: here, run: eraseMore });
  addCmd({ id: 'ai.czPeek', title: '자동 흰칠 검토: 원래 그림 잠깐 보기 (V를 누르고 있기)', menu: null, room: 'image', words: '흰칠 원본 비교', enabled: here, run: () => { peek(true); setTimeout(() => peek(false), 1500); } });
  addCmd({ id: 'ai.czDone', title: '자동 흰칠 검토: 모두 확인했어요 → 내보내기', menu: null, room: 'image', words: '흰칠 저장 내보내기', enabled: () => inImg() && revTabs().length > 0, run: finish });
  addCmd({ id: 'ai.czClear', title: '자동 흰칠 검토 표시 지우기', menu: 'AI', group: 'cz', room: 'image', words: '흰칠 확인 끝 표시 없애기', enabled: () => revTabs().length > 0, run: clearMarks });
  exportGuard.ask = askExport;
  // 검토 줄의 키: 이미지 작업실에서 검토 줄이 떠 있을 때만, 다른 단축키보다 먼저 받아요 (8.x 흰칠 화면처럼 ←/→·V·B·E·Enter)
  addEventListener('keydown', e => {
    if (!RV.on || !inImg() || e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target) || document.querySelector('.dlg-back, .menu') || !revTabs().length) return;
    if (e.target.closest && e.target.closest('.zone-body')) return;   // 옆 패널(레이어·보관함·속성 등)에 초점이 있으면 그 패널의 ←/→·Enter예요
    const k = e.key, onC = !!(canvasOf() && canvasOf().czr), btn = e.target.closest && e.target.closest('button') && !e.target.closest('.czr-strip, .doc-tabs');
    const act = k === 'ArrowLeft' && !e.shiftKey ? () => step(-1) : k === 'ArrowRight' && !e.shiftKey ? () => step(1) : !onC ? null
      : e.code === 'KeyV' && !e.shiftKey ? () => { if (!e.repeat) peek(true); } : e.code === 'KeyB' && !e.shiftKey ? paintMore : e.code === 'KeyG' && !e.shiftKey ? fillMore : e.code === 'KeyE' && !e.shiftKey ? eraseMore
      : k === 'Enter' && !e.shiftKey && !btn && view.tool !== 'crop' ? okHere : null;   // 글쇠 자리로 봐요 (한글 입력 상태에서도). 자르기 도구의 Enter는 자르기예요
    if (!act) return; e.preventDefault(); e.stopImmediatePropagation(); act();
  }, true);
  addEventListener('keyup', e => { if (RV.peek && e.code === 'KeyV') peek(false); }, true);
  addEventListener('blur', () => peek(false));
  let pid = null;   // 작업을 열면(다시 켜도) 확인하지 않은 그림판이 있을 때 검토 줄을 다시 띄워요
  onChange(() => { if (state.project.id !== pid) { pid = state.project.id; RV.on = revTabs().some(c => !c.czr.ok); if (RV.peek) peek(false); } if (lastOk && state.project.activeCanvas !== lastOk.to) lastOk = null; renderBar(); });   // 다른 그림판으로 넘어가면 '바로 뒤'가 아니에요
  settings.on(k => { if (k === 'room' || k === 'layoutMode') { if (k === 'room' && !inImg()) peek(false); setTimeout(() => renderBar(true)); } });   // 작업실을 다시 붙인 뒤에
  return { CZ, RV, czFinish, censorTabs, isAuto, autoIn, basePic, putCz, findCz, peek, askExport, renderBar, czBusy };
}
