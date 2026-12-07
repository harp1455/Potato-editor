// 내 리깅 모델 견주기: 확정한 시험용(test) 샘플로 기본 모델과 내 모델을 같은 코드(캐릭터 움직이기·사람별로 나누기와 똑같은 전처리)로 돌려 점수를 견줘요.
//   찾기(person·eye·detP·detH·detN): 상자 AP50, 재현율, 정밀도, 사람 수 맞힌 그림 / 관절 점(pose): OKS·OKS AP·묶음별 PCK@0.05·좌우 바뀜·오차 / 인물 윤곽(isnet): 전경 IoU·경계 F
//   지표 정의는 학습 도구 bench.py와 똑같아요 (같은 그림이면 같은 숫자). 결과는 자료 지문(datasetHash)과 함께 저장해요.
import { h } from './dom.js';
import { dialog, toast } from './overlay.js';
import { runJob, check, charMask, detectBoxes, fileIdOf, aiErrText } from '../core/ai.js';
import { download } from '../core/files.js';
import * as T from '../core/tsdata.js';
import * as K from '../core/kp133.js';
import * as X from '../core/tsexport.js';
import * as rle from '../core/rle.js';
import * as M from '../core/mymodels.js';
import { rigYolo, rigPose } from '../legacy/shim.js';
import { ensureModels } from './aitools.js';
import { openStudio } from './tstudio.js';

export const BENCH_SLOTS = ['person', 'eye', 'pose', 'detP', 'detH', 'detN', 'isnet'];
export const THR = { person: 0.4, eye: 0.25, detP: 0.25, detH: 0.35, detN: 0.33 };
const BOX_OF = { person: 'person', eye: 'eye', detP: 'person', detH: 'head', detN: 'hand' };

// ---- 지표 (bench.py와 같아요) ----
export const iou = (a, b) => { const iw = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])), ih = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1])), it = iw * ih; return it / (a[2] * a[3] + b[2] * b[3] - it + 1e-6); };
// preds = [[점수, 맞음]] 모든 그림 합친 것. COCO처럼 101점 보간
export function ap50(preds, nGt) {
  if (!nGt) return null;
  const p = preds.slice().sort((a, b) => b[0] - a[0]), rec = [], prec = []; let tp = 0, fp = 0;
  for (const [, ok] of p) { if (ok) tp++; else fp++; rec.push(tp / nGt); prec.push(tp / (tp + fp)); }
  for (let i = prec.length - 2; i >= 0; i--) prec[i] = Math.max(prec[i], prec[i + 1]);
  let s = 0, j = 0;
  for (let k = 0; k <= 100; k++) { const r = k / 100; while (j < rec.length && rec[j] < r - 1e-12) j++; s += j < rec.length ? prec[j] : 0; }
  return s / 101;
}
// 점수 차례로, IoU 0.5 이상인 남은 정답 중 가장 많이 겹치는 것과 짝 → [[점수, 맞음]]. pred = [x, y, w, h, 점수]
export function match(pred, gt) {
  const used = new Set(), out = [];
  for (const p of pred.slice().sort((a, b) => b[4] - a[4])) {
    let best = 0.5, bi = -1;
    gt.forEach((g, j) => { if (used.has(j)) return; const v = iou(p, g); if (v >= best) { best = v; bi = j; } });
    if (bi >= 0) used.add(bi); out.push([p[4], bi >= 0]);
  }
  return out;
}
export function detMetrics(per, thr) {
  let all = [], ngt = 0, tp = 0, np = 0, cnt = 0; const perImg = [];
  for (const [pred, gt] of per) {
    const m = match(pred, gt); all = all.concat(m); ngt += gt.length;
    const hi = m.filter(([s]) => s >= thr).map(([, ok]) => ok), t = hi.filter(Boolean).length;
    tp += t; np += hi.length; if (hi.length === gt.length) cnt++;
    const r = gt.length ? t / gt.length : (hi.length ? 0 : 1), p = hi.length ? t / hi.length : (gt.length ? 0 : 1);
    perImg.push(p + r ? Math.round(2 * p * r / (p + r) * 1e4) / 1e4 : 0);
  }
  return [{ ap50: ap50(all, ngt), recall: ngt ? tp / ngt : null, precision: np ? tp / np : null, count: per.length ? cnt / per.length : null, images: per.length, gt: ngt }, perImg];
}
export function oks(pred, gt, area) {
  let s = 0, n = 0;
  gt.forEach(([x, y, v], i) => { if (v <= 0) return; const d2 = (pred[i][0] - x) ** 2 + (pred[i][1] - y) ** 2; s += Math.exp(-d2 / (2 * (area + 1e-9) * (2 * K.SIGMAS[i]) ** 2)); n++; });
  return n ? s / n : null;
}
// rows = [[pred 133×3, gt 133×3, area, bbox]]
export function poseMetrics(rows) {
  const ol = [], pck = Object.fromEntries(K.GROUP_IDS.map(g => [g, [0, 0]])), sw = [0, 0], ev = [], eo = [];
  for (const [pred, gt, area, bb] of rows) {
    const o = oks(pred, gt, area); if (o == null) continue; ol.push(o);
    const dg = Math.hypot(bb[2], bb[3]) || 1;
    for (const g of K.GROUP_IDS) { const [a, b] = K.GROUPS[g]; for (let i = a; i <= b; i++) if (gt[i][2] > 0) { const d = Math.hypot(pred[i][0] - gt[i][0], pred[i][1] - gt[i][1]); if (d <= 0.05 * dg) pck[g][0]++; pck[g][1]++; } }
    gt.forEach(([x, y, v], i) => {
      if (v <= 0) return; const d0 = Math.hypot(pred[i][0] - x, pred[i][1] - y); (v === 2 ? ev : eo).push(d0 / dg);
      if (K.FLIP[i] !== i) { const j = K.FLIP[i], d1 = Math.hypot(pred[j][0] - x, pred[j][1] - y); if (d1 + 0.02 * dg < d0) sw[0]++; sw[1]++; }
    });
  }
  const th = Array.from({ length: 10 }, (_, k) => 0.5 + 0.05 * k), mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return [{ persons: ol.length, oks: mean(ol), oks_ap: ol.length ? mean(th.map(t => ol.filter(o => o >= t).length / ol.length)) : null,
    pck: Object.fromEntries(K.GROUP_IDS.map(g => [g, pck[g][1] ? pck[g][0] / pck[g][1] : null])), lr_swap: sw[1] ? sw[0] / sw[1] : null, err_visible: mean(ev), err_occluded: mean(eo) }, ol];
}
const boundary = (m, W, H) => { const b = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!m[i]) continue; if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || !m[i - 1] || !m[i + 1] || !m[i - W] || !m[i + W]) b[i] = 1; } return b; };
// 네모(체스판 거리) r만큼 넓히기: bench.py의 np.roll과 같게 가로·세로 따로 (끝은 감아 돌아요)
const dilate = (m, W, H, r) => {
  let o = m.slice();
  const a = new Uint8Array(W * H); a.set(o); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (!o[y * W + x]) continue; for (let k = 1; k <= r; k++) { a[((y + k) % H) * W + x] = 1; a[((y - k + H * r) % H) * W + x] = 1; } } o = a;
  const b = new Uint8Array(W * H); b.set(o); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (!o[y * W + x]) continue; for (let k = 1; k <= r; k++) { b[y * W + (x + k) % W] = 1; b[y * W + (x - k + W * r) % W] = 1; } }
  return b;
};
// pairs = [[pred(0/1), gt(0/1), W, H]] → 전경 IoU 평균, 경계 F(3px) 평균
export function maskMetrics(pairs) {
  const ious = [], fs = [];
  for (const [p, g, W, H] of pairs) {
    let it = 0, un = 0; for (let i = 0; i < p.length; i++) { if (p[i] && g[i]) it++; if (p[i] || g[i]) un++; }
    ious.push(un ? it / un : 1);
    const bp = boundary(p, W, H), bg = boundary(g, W, H), sp = bp.reduce((a, v) => a + v, 0), sg = bg.reduce((a, v) => a + v, 0);
    if (!sp && !sg) { fs.push(1); continue; }
    const dg = dilate(bg, W, H, 3), dp = dilate(bp, W, H, 3); let a1 = 0, a2 = 0; for (let i = 0; i < bp.length; i++) { if (bp[i] && dg[i]) a1++; if (bg[i] && dp[i]) a2++; }
    const pr = sp ? a1 / sp : 0, rc = sg ? a2 / sg : 0; fs.push(pr + rc ? 2 * pr * rc / (pr + rc) : 0);
  }
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return [{ iou: mean(ious), boundary_f: mean(fs), images: pairs.length }, ious];
}

// ---- 시험용 샘플 ----
// 확정 샘플 가운데 시험용(test)만, 내보내기와 같은 정답(지운 사람 빼기, 짐작·안 본 점 빼기, 같은 상자 규칙)
export async function testSet() {
  const P = X.plan(await T.list()), items = P.items.filter(it => it.split === 'test');
  return { items, datasetHash: await X.datasetHash(items), all: P.items.length };
}
const kpRows = k => Array.from({ length: K.N }, (_, i) => [k.x[i], k.y[i], k.v[i]]);

// 한 모델(지금 끼운 것)로 시험용 샘플을 돌려 지표를 내요. → { metrics, per: { 샘플 id: 점수 } }
async function evalSlot(slot, items, j, say, frac) {
  if (BOX_OF[slot]) {
    const per = [], ids = [];
    for (const [n, it] of items.entries()) {
      check(j); say(null, frac(n / items.length));
      const gt = X.imageBoxes(it)[BOX_OF[slot]]; if (gt == null) continue;   // 눈 상자를 안 본 그림은 눈 견주기에서 빼요
      const bmp = await T.img(it.s.id), W = bmp.width, H = bmp.height; let pred = [];
      try {
        if (slot === 'person') pred = (await rigYolo('person', bmp, W, H, { x: 0, y: 0, w: W, h: H }, j)).map(b => [b.x, b.y, b.w, b.h, b.s]);
        else if (slot === 'eye') for (const { p } of it.persons) { const bb = rle.bbox(p.gt.mask.visible); pred.push(...(await rigYolo('eye', bmp, W, H, { x: bb[0], y: bb[1], w: bb[2], h: bb[3] }, j)).map(b => [b.x, b.y, b.w, b.h, b.s])); }
        else pred = (await detectBoxes(bmp, { detP: 'person', detH: 'head', detN: 'hand' }[slot], j)).map(b => [b.box[0], b.box[1], b.box[2] - b.box[0], b.box[3] - b.box[1], b.score]);
      } finally { bmp.close && bmp.close(); }
      per.push([pred, gt]); ids.push(it.s.id);
    }
    const [m, pi] = detMetrics(per, THR[slot]); return { metrics: m, per: Object.fromEntries(ids.map((id, i) => [id, pi[i]])) };
  }
  if (slot === 'pose') {
    const rows = [], ids = [];
    for (const [n, it] of items.entries()) {
      check(j); say(null, frac(n / items.length));
      const bmp = await T.img(it.s.id), W = bmp.width, H = bmp.height;
      try {
        for (const { p, k } of it.persons) {
          if (!k.v.some(v => v > 0)) continue;
          const bb = rle.bbox(p.gt.mask.visible), pred = await rigPose(bmp, W, H, { x: bb[0], y: bb[1], w: bb[2], h: bb[3] }, j);
          rows.push([pred, kpRows(k), rle.area(p.gt.mask.visible), bb]); ids.push(it.s.id);
        }
      } finally { bmp.close && bmp.close(); }
    }
    const [m, ol] = poseMetrics(rows), per = {}; ids.forEach((id, i) => { (per[id] = per[id] || []).push(ol[i]); });
    return { metrics: m, per: Object.fromEntries(Object.entries(per).map(([id, v]) => [id, Math.round(v.reduce((a, b) => a + b, 0) / v.length * 1e4) / 1e4])) };
  }
  if (slot === 'isnet') {
    const pairs = [], ids = [];
    for (const [n, it] of items.entries()) {
      check(j); say(null, frac(n / items.length));
      const bmp = await T.img(it.s.id), W = bmp.width, H = bmp.height, g = new Uint8Array(W * H);
      for (const { p } of it.persons) { const m = rle.decode(p.gt.mask.visible); for (let i = 0; i < m.length; i++) if (m[i]) g[i] = 1; }
      let c; try { c = await charMask(bmp, j); } finally { bmp.close && bmp.close(); }
      const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, pr = new Uint8Array(W * H); for (let i = 0; i < pr.length; i++) pr[i] = d[i * 4 + 3] > 127 ? 1 : 0;
      pairs.push([pr, g, W, H]); ids.push(it.s.id);
    }
    const [m, ious] = maskMetrics(pairs); return { metrics: m, per: Object.fromEntries(ids.map((id, i) => [id, Math.round(ious[i] * 1e4) / 1e4])) };
  }
  throw new Error(`${(M.rigSlot(slot) || {}).label || slot}은 아직 견주기가 없어요.`);
}

// 기본 모델과 내 모델을 차례로 (GTX 1650: 한 번에 하나씩, 끝나면 내려놓아요). → 저장한 결과
export async function runBench(slot, opts = {}) {
  const R = M.rigSlot(slot), cur = M.curOf(slot);
  if (!R || !BENCH_SLOTS.includes(slot)) throw new Error('이 자리는 견주기가 없어요.');
  if (!cur) throw new Error(`${R.label}에 넣은 내 모델이 없어요.`);
  const set = opts.set || await testSet();
  if (!set.items.length) throw new Error('확정한 시험용(test) 샘플이 없어요. 샘플을 더 확정하면 약 15%가 시험용이 돼요.');
  if (!opts.noPacks && !await ensureModels(['czWasm', fileIdOf(slot)], '기본 모델과 견주려면 ')) return null;
  const r = await runJob(`${R.label} 견주기`, async (j, say) => {
    const out = {};
    for (const [i, which] of ['base', 'mine'].entries()) {
      say(`${which === 'base' ? '기본 모델' : '내 모델'}로 시험용 ${set.items.length}장 보는 중`, i / 2);
      out[which] = await M.withVariant(slot, which, () => evalSlot(slot, set.items, j, (t, p) => say(t, p), f => (i + f) / 2));
    }
    return out;
  }, { ai: true, key: 'tsbench:' + slot });
  if (!r) return null;
  const at = Date.now(), rec = { format: 'potato-bench/1', at, slot, datasetHash: set.datasetHash, samples: set.items.map(it => it.s.id), base: { file: fileIdOf(slot) },
    mine: { ver: cur.ver, name: cur.name, sha256: cur.sha256, datasetHash: cur.meta.dataset_hash || null }, metrics: { base: r.base.metrics, mine: r.mine.metrics }, per: { base: r.base.per, mine: r.mine.per } };
  await T.metaPut('bench:' + X.stamp(new Date(at)) + ':' + slot, rec);
  return rec;
}

// ---- 표 ----
export function rows(slot, a, b) {
  const pct = v => (v == null ? '-' : (v * 100).toFixed(1)), keys = [];
  if (BOX_OF[slot]) keys.push(['ap50', '상자 AP50', 1], ['recall', '재현율 (놓치지 않은 비율)', 1], ['precision', '정밀도 (맞게 찾은 비율)', 1], ...(slot === 'person' || slot === 'detP' ? [['count', '사람 수 맞힌 그림', 1]] : []));
  else if (slot === 'pose') keys.push(['oks', 'OKS 평균', 1], ['oks_ap', 'OKS AP (0.50~0.95)', 1], ...K.GROUP_IDS.map(g => [['pck', g], `PCK@0.05 ${K.GROUP_KO[g]}`, 1]), ['lr_swap', '좌우 바뀜 (낮을수록 좋아요)', -1], ['err_visible', '보이는 점 오차 (낮을수록)', -1], ['err_occluded', '가려진 점 오차 (낮을수록)', -1]);
  else keys.push(['iou', '전경 IoU', 1], ['boundary_f', '경계 F (3px)', 1]);
  const get = (m, k) => (Array.isArray(k) ? m[k[0]][k[1]] : m[k]);
  return keys.map(([k, t, dir]) => { const x = get(a, k), y = get(b, k), d = x == null || y == null ? null : (y - x) * 100; return { key: Array.isArray(k) ? k.join('.') : k, label: t, base: pct(x), mine: pct(y), diff: d == null ? '-' : (d >= 0 ? '+' : '') + d.toFixed(1), better: d == null || Math.abs(d) < 0.05 ? 0 : Math.sign(d) * dir }; });
}
export function csv(rec) {
  const ids = rec.samples, q = s => `"${String(s).replace(/"/g, '""')}"`;
  return '﻿' + [['샘플', '기본', '내 모델', '차이'].map(q).join(','), ...ids.filter(id => rec.per.base[id] != null || rec.per.mine[id] != null).map(id => [q(id), rec.per.base[id] ?? '', rec.per.mine[id] ?? '', rec.per.base[id] != null && rec.per.mine[id] != null ? Math.round((rec.per.mine[id] - rec.per.base[id]) * 1e4) / 1e4 : ''].join(','))].join('\r\n') + '\r\n';
}
// 내 모델이 기본보다 가장 많이 나빠진 샘플 (차이 작은 차례)
export const worst = (rec, n = 10) => rec.samples.filter(id => rec.per.base[id] != null && rec.per.mine[id] != null).map(id => ({ id, d: rec.per.mine[id] - rec.per.base[id] })).sort((a, b) => a.d - b.d).slice(0, n);

export function showBench(rec) {
  const R = M.rigSlot(rec.slot), rs = rows(rec.slot, rec.metrics.base, rec.metrics.mine), n = rec.samples.length;
  const tbl = h('table.ts-bench', null, h('thead', null, h('tr', null, h('th', null, '지표 (100점 만점)'), h('th', null, '기본 모델'), h('th', null, '내 모델'), h('th', null, '차이'))),
    h('tbody', null, rs.map(r => h('tr', { 'data-key': r.key }, h('td', null, r.label), h('td', null, r.base), h('td', null, r.mine), h('td', { style: r.better > 0 ? 'color:var(--ok, #2a8)' : r.better < 0 ? 'color:var(--err, #d33)' : '' }, r.diff)))));
  const W = worst(rec);
  const body = h('div.vid-form', null,
    h('p.dlg-text', null, `${R ? R.label : rec.slot}: 확정한 시험용 샘플 ${n}장으로 견줬어요. 학습에 쓰지 않은 그림이에요. ${n < 20 ? '샘플이 20장보다 적어서 점수가 들쭉날쭉할 수 있어요. ' : ''}내 모델: ${rec.mine.name} (${rec.mine.ver}판)`),
    tbl,
    h('p.set-note', null, `자료 지문 ${String(rec.datasetHash).slice(0, 12)} · 내 모델을 가르친 자료 ${rec.mine.datasetHash ? String(rec.mine.datasetHash).slice(0, 12) : '모름'}. 같은 시험용 그림이면 학습 도구의 bench.py도 같은 숫자를 내요.`),
    W.length ? h('div.ts-box', null, h('b', null, '내 모델이 더 못한 샘플'), ...W.filter(x => x.d < 0).map(x => h('div.ts-row', null, h('button.link', { onclick: () => { d.close(); openStudio(x.id); } }, x.id), h('span', null, ` ${(x.d * 100).toFixed(1)}점`)))) : null);
  const d = dialog({ title: '내 리깅 모델 견주기', wide: true, body, buttons: [{ label: 'CSV로 받기', run: () => { download(new Blob([csv(rec)], { type: 'text/csv' }), `견주기-${rec.slot}.csv`); return false; } }, { label: '닫기', primary: true }] });
  d.el.classList.add('ts-bench-dlg');
  return d;
}

// 견줄 자리 고르기: 내 모델이 있는 자리만
export async function benchDialog() {
  const slots = BENCH_SLOTS.filter(s => M.curOf(s));
  if (!slots.length) { toast('견줄 내 리깅 모델이 없어요. 설정 > AI 팩 > 내 리깅 모델에서 먼저 넣어 주세요.', 'err'); return null; }
  const set = await testSet();
  if (!set.items.length) { toast('확정한 시험용(test) 샘플이 없어요. 학습 데이터 모음에서 샘플을 더 확정하면 약 15%가 시험용이 돼요.', 'err'); return null; }
  let pick = slots[0];
  const body = h('div.vid-form', null, h('p.dlg-text', null, `확정한 시험용 샘플 ${set.items.length}장으로 기본 모델과 내 모델을 차례로 돌려 견줘요. 그림 수에 따라 몇 분 걸려요.`),
    h('div.choice', { role: 'radiogroup' }, slots.map(s => h('label.check', null, h('input', { type: 'radio', name: 'tsb', checked: s === pick, onchange: () => { pick = s; } }), M.rigSlot(s).label))));
  return new Promise(res => {
    dialog({ title: '내 리깅 모델 견주기', body, buttons: [{ label: '취소', run: () => res(null) }, { label: '견주기', primary: true, run: async () => {
      try { const rec = await runBench(pick, { set }); if (rec) showBench(rec); res(rec); } catch (e) { toast('견주지 못했어요. ' + (e.message || aiErrText(e)), 'err'); res(null); }
    } }] });
  });
}
