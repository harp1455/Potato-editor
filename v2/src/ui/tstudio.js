// Training Studio(학습 데이터 만들기) — 정답 고치기 창.
// AI가 처음 낸 값(사람 마스크·관절 점 133개·눈)을 보며 틀린 곳을 고쳐 정답으로 모아요. AI 처음 값은 그대로 두고 고친 것은 따로 저장해요(core/tsdata.js).
// 탭: 사람 / 부위 / 관절 / 앞뒤 / 검수. 그림과 정답은 이 컴퓨터에만 저장돼요. 무대는 Canvas 2D (리깅 창과 동시에 띄우지 않아요).
import { h } from './dom.js';
import { dialog, toast, confirmBox, askText, busy } from './overlay.js';
import { baseKey } from '../core/cmd.js';
import { samMask, samIds, aiErrText } from '../core/ai.js';
import * as T from '../core/tsdata.js';
import * as rle from '../core/rle.js';
import * as K from '../core/kp133.js';

const PCOL = ['#ff5a5a', '#4b9fe8', '#3ccf7a', '#f2b33d', '#b77cf2', '#2ec4c4', '#f27ab8', '#9fd14b'];
const PARTCOL = T.PARTS.map((_, i) => `hsl(${(i * 137.5) % 360} 78% 58%)`);
const rgb = c => { const t = document.createElement('canvas').getContext('2d'); t.fillStyle = c; const s = t.fillStyle; if (s[0] === '#') return [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)); return s.match(/\d+/g).slice(0, 3).map(Number); };
const SIDECOL = { l: '#3b82f6', r: '#f97316', c: '#22c55e' };
const TABS = [['person', '사람'], ['parts', '부위'], ['kp', '관절'], ['order', '앞뒤'], ['review', '검수']];
const UNDO_MAX = 60;
const mk = (w, hh) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); return c; };
const partKey = k => (k < 10 ? '' : 'Shift+') + ((k % 10) + 1) % 10;   // 1–9, 0 = 부위 0–9, Shift와 함께 = 10–19

let cur = null;   // 지금 열린 창 (하나만)
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(k => k != null && k !== false));   // 빈 자리(null)는 건너뛰어요
export const studioOpen = () => !!cur;

// 정답 고치기 창 열기. ids = 이전·다음(PgUp·PgDn)으로 넘길 샘플 차례 (없으면 모든 샘플)
export async function openStudio(id, opts = {}) {
  if (cur) { await cur.go(id); return; }
  const ids = opts.ids || (await T.list()).map(s => s.id);
  const S = { ids, tab: 'person', view: 'gt', hide: false, tool: 'brush', size: 24, amodal: false, part: 0, showEmpty: false, group: 'body', shown: new Set(['body', 'foot', 'face', 'lhand', 'rhand']), pt: -1, eye: -1,
    undo: [], redo: [], dirty: false, saving: Promise.resolve(), view0: null, v: { k: 1, ox: 0, oy: 0 }, q: 2, mouse: null, space: false, click: null, aiHintAt: 0 };
  const stage = h('div.ts-stage', { tabindex: '0', 'aria-label': '그림 무대' }), cv = h('canvas.ts-canvas'), tip = h('div.ts-tip');
  stage.append(cv, tip);
  const side = h('div.ts-side'), head = h('div.ts-head'), tabsEl = h('div.ts-tabs', { role: 'tablist' });
  const saveNote = h('span.ts-save', { role: 'status' });
  const body = h('div.ts', null, head, h('div.ts-main', null, stage, h('div.ts-right', null, tabsEl, side)));
  const d = dialog({ title: 'AI 정답 고치기 (학습 데이터)', body, wide: true, onClose: () => { close(); } });
  d.el.classList.add('ts-dlg');
  const g = cv.getContext('2d');
  let OV = null, OVI = null;   // 덮개 (그림의 1/q 크기)

  // ---- 샘플 열기 ----
  async function load(id) {
    const s = await T.get(id); if (!s) { toast('샘플을 찾지 못했어요.', 'err'); return false; }
    const img = await T.img(id);
    Object.assign(S, { s, img, W: s.image.w, H: s.image.h, undo: [], redo: [], dirty: false, sel: 0, pt: -1, eye: -1, click: null });
    S.P = s.persons.filter(p => !p.removed).map(p => makeE(p));
    if (!s.depth.personOrder || !s.depth.personOrder.length) s.depth.personOrder = S.P.map(E => E.p.pid);
    S.q = 0; fit(); renderAll();
    return true;
  }
  function makeE(p, old) {
    const { W, H } = S, n = W * H, E = { p, ver: { vis: 0, am: 0, lab: 0 }, c: {} };
    const visR = p.gt ? p.gt.mask.visible : p.ai && p.ai.mask;
    E.vis = old && old.c.vis && visR && old.c.vis.counts === visR.counts ? old.vis : (visR ? rle.decode(visR) : new Uint8Array(n));
    E.c.vis = visR || rle.encode(E.vis, W, H); E.c.visV = 0;
    const amR = p.gt && p.gt.mask.amodal; E.am = amR ? rle.decode(amR) : null; E.c.am = amR || null; E.c.amV = 0;
    E.lab = new Uint8Array(n);
    if (p.gt) T.PARTS.forEach((name, k) => { const q = p.gt.parts[name]; if (q && q.visible) { const m = rle.decode(q.visible); for (let i = 0; i < n; i++) if (m[i]) E.lab[i] = k + 1; } });
    E.c.lab = null; E.c.labV = -1;
    return E;
  }
  const live = () => S.P;
  const E0 = () => S.P[S.sel] || null;
  const gtOf = E => T.ensureGt(E.p, S.W, S.H);
  const rVis = E => { if (E.c.visV !== E.ver.vis) { E.c.vis = rle.encode(E.vis, S.W, S.H); E.c.visV = E.ver.vis; } return E.c.vis; };
  const rAm = E => { if (!E.am) return null; if (E.c.amV !== E.ver.am || !E.c.am) { E.c.am = rle.encode(E.am, S.W, S.H); E.c.amV = E.ver.am; } return E.c.am; };
  const rLab = E => { if (E.c.labV !== E.ver.lab || !E.c.lab) { E.c.lab = rle.encodeLabels(E.lab, S.W, S.H, T.PARTS.length); E.c.labV = E.ver.lab; } return E.c.lab; };
  // AI 처음 값 마스크 (보기용, 처음 볼 때 한 번 풀어요)
  const aiVis = E => E.aiVis || (E.aiVis = E.p.ai && E.p.ai.mask ? rle.decode(E.p.ai.mask) : new Uint8Array(S.W * S.H));
  const aiLab = E => { if (E.aiLab) return E.aiLab; const L = new Uint8Array(S.W * S.H); ((E.p.ai && E.p.ai.parts) || []).forEach((q, k) => { const m = rle.decode(q.rle); for (let i = 0; i < m.length; i++) if (m[i]) L[i] = (k % T.PARTS.length) + 1; }); return (E.aiLab = L); };

  // ---- 지금 상태 모으기 (저장·되돌리기) ----
  function collect() {
    const s = S.s;
    for (const E of S.P) {
      if (!E.p.gt) continue;
      const gt = E.p.gt; gt.mask.visible = rVis(E); gt.mask.amodal = rAm(E); if (!gt.mask.amodal) gt.mask.amodalSure = false;
      const labs = rLab(E), parts = {};
      T.PARTS.forEach((name, k) => { if (!rle.empty(labs[k])) parts[name] = { ...(gt.parts[name] || {}), visible: labs[k] }; });
      gt.parts = parts;
      gt.partOrder = [...gt.partOrder.filter(n => parts[n]), ...T.PARTS.filter(n => parts[n] && !gt.partOrder.includes(n))];
    }
    s.depth.personOrder = s.depth.personOrder.filter(pid => S.P.some(E => E.p.pid === pid));
    for (const E of S.P) if (!s.depth.personOrder.includes(E.p.pid)) s.depth.personOrder.push(E.p.pid);
    for (const p of s.persons) { const k = s.depth.personOrder.indexOf(p.pid); if (k >= 0) p.order = k; }
    return s;
  }
  function snap() {
    collect();
    const s = S.s;
    return { persons: JSON.stringify(s.persons), depth: JSON.stringify(s.depth), review: JSON.stringify({ checks: s.review.checks, note: s.review.note }), errors: JSON.stringify(s.errors.filter(e => !e.auto)),
      masks: S.P.map(E => ({ pid: E.p.pid, vis: rVis(E), am: rAm(E), lab: rLab(E) })), sel: S.sel };
  }
  function restore(z) {
    const s = S.s, aiOf = new Map(s.persons.map(p => [p.pid, p.ai]));
    s.persons = JSON.parse(z.persons).map(p => ({ ...p, ai: aiOf.has(p.pid) ? aiOf.get(p.pid) : p.ai }));   // AI 값은 늘 처음 그것 그대로
    s.depth = JSON.parse(z.depth); const rv = JSON.parse(z.review); s.review.checks = rv.checks; s.review.note = rv.note;
    s.errors = [...s.errors.filter(e => e.auto), ...JSON.parse(z.errors)];
    S.P = s.persons.filter(p => !p.removed).map(p => ({ p }));
    for (const E of S.P) { const m = z.masks.find(x => x.pid === E.p.pid); E.vis = rle.decode(m.vis); E.am = m.am ? rle.decode(m.am) : null; E.lab = new Uint8Array(S.W * S.H); m.lab.forEach((r, k) => { if (!rle.empty(r)) { const q = rle.decode(r); for (let i = 0; i < q.length; i++) if (q[i]) E.lab[i] = k + 1; } });
      E.ver = { vis: 0, am: 0, lab: 0 }; E.c = { vis: m.vis, visV: 0, am: m.am, amV: 0, lab: m.lab, labV: 0 }; }
    S.sel = Math.min(z.sel, S.P.length - 1); S.pt = -1; S.eye = -1; S.click = null;
  }
  // 고치기 전에 부르기 (되돌리기 한 칸)
  function before() { S.undo.push(snap()); if (S.undo.length > UNDO_MAX) S.undo.shift(); S.redo.length = 0; }
  function changed(full = true) { T.touch(S.s); S.dirty = true; saveNote.textContent = '고친 것이 있어요'; clearTimeout(S.saveT); S.saveT = setTimeout(save, 1000); if (full) { ovAll(); renderSide(); } draw(); renderHead(); }
  function save() {
    clearTimeout(S.saveT); if (!S.dirty) return S.saving;
    S.dirty = false; const s = collect();
    S.saving = S.saving.then(() => T.put(s)).then(() => { saveNote.textContent = '저장했어요'; renderHead(); if (S.tab === 'review') renderSide(); }, e => { S.dirty = true; toast('저장하지 못했어요. ' + ((e && e.message) || ''), 'err'); });
    return S.saving;
  }
  function undo() { if (!S.undo.length) return; S.redo.push(snap()); restore(S.undo.pop()); changed(); }
  function redo() { if (!S.redo.length) return; S.undo.push(snap()); restore(S.redo.pop()); changed(); }

  // ---- 보기 ----
  function fit() {
    const r = stage.getBoundingClientRect(), w = Math.max(50, r.width), hh = Math.max(50, r.height), k = Math.min((w - 24) / S.W, (hh - 24) / S.H);
    S.v = { k, ox: (w - S.W * k) / 2, oy: (hh - S.H * k) / 2 }; ensureQ(); draw();
  }
  const toImg = (cx, cy) => { const r = cv.getBoundingClientRect(); return { x: (cx - r.left - S.v.ox) / S.v.k, y: (cy - r.top - S.v.oy) / S.v.k }; };
  const toScr = (x, y) => { const r = cv.getBoundingClientRect(); return { x: r.left + S.v.ox + x * S.v.k, y: r.top + S.v.oy + y * S.v.k }; };
  function ensureQ() { const q = S.v.k >= 0.75 ? 1 : 2; if (q !== S.q || !OV) { S.q = q; OV = mk(Math.ceil(S.W / q), Math.ceil(S.H / q)); OVI = OV.getContext('2d').createImageData(OV.width, OV.height); ovAll(); } }
  // 덮개 칠하기 (rect = 그림 좌표 [x0, y0, x1, y1], 없으면 전체)
  function ovAll() { ovRect(null); }
  function ovRect(rc) {
    if (!OV) return;
    const q = S.q, ow = OV.width, oh = OV.height, D = OVI.data, W = S.W;
    const x0 = rc ? Math.max(0, Math.floor(rc[0] / q)) : 0, y0 = rc ? Math.max(0, Math.floor(rc[1] / q)) : 0, x1 = rc ? Math.min(ow, Math.ceil(rc[2] / q) + 1) : ow, y1 = rc ? Math.min(oh, Math.ceil(rc[3] / q) + 1) : oh;
    if (x1 <= x0 || y1 <= y0) return;
    const L = live(), sel = E0(), si = L.indexOf(sel), pc = L.map((_, k) => rgb(PCOL[k % PCOL.length])), partc = PARTCOL.map(rgb), view = S.view, tab = S.tab;
    const ai = view !== 'gt' ? L.map(aiVis) : null, ail = view === 'ai' && tab === 'parts' && sel ? aiLab(sel) : null;
    for (let oy = y0; oy < y1; oy++) for (let ox = x0; ox < x1; ox++) {
      const i = Math.min(S.H - 1, oy * q) * W + Math.min(W - 1, ox * q), o = (oy * ow + ox) * 4; let r = 0, gg = 0, b = 0, a = 0;
      if (!S.hide) {
        if (view === 'diff') {
          for (let k = 0; k < L.length; k++) { const A = ai[k][i], G = L[k].vis[i]; if (A && !G) { r = 235; gg = 60; b = 60; a = 160; break; } if (G && !A) { r = 60; gg = 210; b = 90; a = 160; break; } if (A && G && !a) { r = gg = b = 255; a = 30; } }
        } else if (view === 'ai') {
          for (let k = 0; k < L.length; k++) if (ai[k][i]) { [r, gg, b] = pc[k]; a = L[k] === sel ? 110 : 70; break; }
          if (ail && ail[i]) { [r, gg, b] = partc[(ail[i] - 1) % partc.length]; a = 140; }
        } else if (tab === 'parts') {
          for (let k = 0; k < L.length; k++) { const E = L[k]; if (!E.vis[i]) continue; if (E === sel) { const lb = E.lab[i]; if (lb) { [r, gg, b] = partc[lb - 1]; a = 150; } else if (S.showEmpty) { r = 255; gg = 0; b = 220; a = 170; } else { r = gg = b = 255; a = 45; } } else { r = gg = b = 120; a = 50; } break; }
        } else {
          const strong = tab === 'person';
          for (let k = 0; k < L.length; k++) { const E = L[k]; if (E.vis[i]) { [r, gg, b] = pc[k]; a = strong ? (E === sel ? 120 : 70) : 45; break; } }
          if (strong && sel && sel.am && !a && sel.am[i] && ((ox + oy) & 3) < 2) { [r, gg, b] = pc[si % pc.length]; a = 150; }
        }
      }
      D[o] = r; D[o + 1] = gg; D[o + 2] = b; D[o + 3] = a;
    }
    OV.getContext('2d').putImageData(OVI, 0, 0, x0, y0, x1 - x0, y1 - y0);
  }
  let raf = 0;
  function draw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
  function paint() {
    const r = stage.getBoundingClientRect(), dpr = devicePixelRatio || 1, w = Math.round(r.width * dpr), hh = Math.round(r.height * dpr);
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px'; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, r.width, r.height);
    if (!S.img) return;
    const { k, ox, oy } = S.v;
    g.imageSmoothingEnabled = k < 2; g.drawImage(S.img, ox, oy, S.W * k, S.H * k);
    if (OV) { g.imageSmoothingEnabled = false; g.drawImage(OV, ox, oy, OV.width * S.q * k, OV.height * S.q * k); }
    if (!S.hide && (S.tab === 'kp' || S.view === 'diff')) drawKp();
    if (S.click && S.click.pts) for (const p of S.click.pts) { g.beginPath(); g.arc(ox + p[0] * k, oy + p[1] * k, 5, 0, 7); g.fillStyle = p[2] ? '#35c46a' : '#e5484d'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }
    if (S.mouse && (S.tab === 'person' || S.tab === 'parts') && S.tool !== 'click' && S.view === 'gt') { g.beginPath(); g.arc(ox + S.mouse.x * k, oy + S.mouse.y * k, Math.max(1, S.size / 2 * k), 0, 7); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1; g.stroke(); g.strokeStyle = 'rgba(0,0,0,.6)'; g.setLineDash([3, 3]); g.stroke(); g.setLineDash([]); }
  }
  function drawKp() {
    const E = E0(); if (!E) return; const { k, ox, oy } = S.v, X = x => ox + x * k, Y = y => oy + y * k;
    const ai = E.p.ai && E.p.ai.kp, gt = E.p.gt && E.p.gt.kp, show = i => S.shown.has(K.groupOf(i));
    const P = S.view === 'ai' || !gt ? (ai ? { x: ai.map(q => q[0]), y: ai.map(q => q[1]), v: ai.map(q => (q[2] >= 0.3 ? 2 : 0)), est: ai.map(() => 0) } : null) : gt;
    if (S.view === 'diff' && ai && gt) { g.strokeStyle = 'rgba(255,80,80,.8)'; g.lineWidth = 1; for (let i = 0; i < K.N; i++) if (show(i) && gt.v[i] > 0) { g.beginPath(); g.moveTo(X(ai[i][0]), Y(ai[i][1])); g.lineTo(X(gt.x[i]), Y(gt.y[i])); g.stroke(); g.beginPath(); g.arc(X(ai[i][0]), Y(ai[i][1]), 2.5, 0, 7); g.fillStyle = 'rgba(160,160,160,.9)'; g.fill(); } }
    if (!P) return;
    g.lineWidth = 1.5;
    for (const [a, b] of K.SKELETON) if (show(a) && show(b) && P.v[a] > 0 && P.v[b] > 0) { g.strokeStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.moveTo(X(P.x[a]), Y(P.y[a])); g.lineTo(X(P.x[b]), Y(P.y[b])); g.stroke(); }
    for (let i = 0; i < K.N; i++) {
      if (!show(i)) continue;
      const x = X(P.x[i]), y = Y(P.y[i]), rr = i < 23 ? 5 : 3, col = SIDECOL[K.SIDE[i]];
      if (P.v[i] === 0) { g.strokeStyle = '#9a9a9a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - rr, y - rr); g.lineTo(x + rr, y + rr); g.moveTo(x + rr, y - rr); g.lineTo(x - rr, y + rr); g.stroke(); }
      else { g.beginPath(); g.arc(x, y, rr, 0, 7); if (P.est[i]) { g.strokeStyle = col; g.lineWidth = 2; g.stroke(); } else { g.globalAlpha = P.v[i] === 1 ? 0.55 : 1; g.fillStyle = col; g.fill(); g.globalAlpha = 1; g.strokeStyle = '#111'; g.lineWidth = 1; g.stroke(); } }
      if (i === S.pt) { g.beginPath(); g.arc(x, y, rr + 4, 0, 7); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    }
    const eyes = S.view === 'ai' || !E.p.gt ? ((E.p.ai && E.p.ai.eyes) || []).map(e => ({ box: e, side: '?', v: 2 })) : E.p.gt.eyes;
    eyes.forEach((e, j) => { g.strokeStyle = e.side === 'l' ? SIDECOL.l : e.side === 'r' ? SIDECOL.r : '#ccc'; g.lineWidth = j === S.eye ? 3 : 1.5; g.setLineDash(e.v === 1 ? [4, 3] : []); g.strokeRect(X(e.box[0]), Y(e.box[1]), e.box[2] * k, e.box[3] * k); g.setLineDash([]); g.fillStyle = g.strokeStyle; g.font = '11px sans-serif'; g.fillText(e.side === 'l' ? '왼 눈' : e.side === 'r' ? '오른 눈' : '눈', X(e.box[0]), Y(e.box[1]) - 3); });
    if (S.pt >= 0 && P) { tip.hidden = false; tip.textContent = `${K.NAMES_KO[S.pt]} · ${K.V_KO(P.v[S.pt], P.est[S.pt])}`; tip.style.left = (X(P.x[S.pt]) + 12) + 'px'; tip.style.top = (Y(P.y[S.pt]) - 26) + 'px'; } else tip.hidden = true;
  }

  // ---- 칠하기 ----
  const target = () => (S.tab === 'parts' ? 'part' : S.amodal ? 'am' : 'vis');
  function noEdit() { if (S.view !== 'gt') { if (Date.now() - S.aiHintAt > 2500) { S.aiHintAt = Date.now(); toast("지금은 'AI 처음 값'이나 '차이'를 보고 있어요. 고치려면 위에서 '고친 값'을 골라 주세요."); } return true; } if (!E0()) { toast('먼저 사람을 더해 주세요.'); return true; } return false; }
  // 원 하나 찍기. add = 칠하기(true) / 지우기(false). 바뀐 그림 사각형을 돌려줘요
  function stamp(cx, cy, add) {
    const { W, H } = S, rr = S.size / 2, x0 = Math.max(0, Math.floor(cx - rr)), x1 = Math.min(W - 1, Math.ceil(cx + rr)), y0 = Math.max(0, Math.floor(cy - rr)), y1 = Math.min(H - 1, Math.ceil(cy + rr)), r2 = rr * rr, E = E0(), t = target(), part = S.part + 1, others = live().filter(o => o !== E);
    let hit = false; const touched = new Set();
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > r2) continue; const i = y * W + x;
      if (t === 'vis') {
        if (add) { if (!E.vis[i]) { E.vis[i] = 1; hit = true; } for (const o of others) if (o.vis[i]) { o.vis[i] = 0; o.lab[i] = 0; touched.add(o); } }   // 한 화소는 한 사람만
        else if (E.vis[i]) { E.vis[i] = 0; E.lab[i] = 0; hit = true; }
      } else if (t === 'am') { const v = add ? 1 : 0; if (E.am[i] !== v) { E.am[i] = v; hit = true; } }
      else if (add) { if (E.vis[i] && E.lab[i] !== part) { E.lab[i] = part; hit = true; } }   // 부위는 그 사람의 보이는 곳 안에서만
      else if (E.lab[i] === part) { E.lab[i] = 0; hit = true; }
    }
    if (hit || touched.size) { E.ver.vis++; E.ver.am++; E.ver.lab++; for (const o of touched) { gtOf(o); o.ver.vis++; o.ver.lab++; } }
    return [x0, y0, x1 + 1, y1 + 1];
  }
  function strokeStart(e, q) {
    if (noEdit()) return;
    const add = (S.tool === 'brush') !== e.altKey, E = E0();
    before(); gtOf(E); if (target() === 'am' && !E.am) { E.am = E.vis.slice(); }
    let last = q; ovRect(stamp(q.x, q.y, add)); draw();
    const mv = ev => { const p = toImg(ev.clientX, ev.clientY), dx = p.x - last.x, dy = p.y - last.y, n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(1, S.size / 4))); let rc = null;
      for (let j = 1; j <= n; j++) { const b = stamp(last.x + dx * j / n, last.y + dy * j / n, add); rc = rc ? [Math.min(rc[0], b[0]), Math.min(rc[1], b[1]), Math.max(rc[2], b[2]), Math.max(rc[3], b[3])] : b; }
      last = p; S.mouse = p; ovRect(rc); draw(); };
    const up = () => { stage.removeEventListener('pointermove', mv); stage.removeEventListener('pointerup', up); stage.removeEventListener('pointercancel', up); changed(); };
    stage.addEventListener('pointermove', mv); stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  }
  // 눌러서 고르기: 누른 점(들)로 윤곽 AI(MobileSAM)에 물어 그 모양을 칠해요. Alt를 누른 채 누르면 그 자리는 빼요
  async function clickPick(e, q) {
    if (noEdit()) return;
    const E = E0(), t = target(), key = t + ':' + E.p.pid + ':' + S.part;
    if (!S.click || S.click.key !== key) S.click = { key, pts: [], base: t === 'vis' ? E.vis.slice() : t === 'am' ? (E.am || E.vis).slice() : E.lab.slice() };
    S.click.pts.push([q.x, q.y, e.altKey ? 0 : 1]);
    if (!S.click.pts.some(p => p[2])) { S.click.pts.pop(); toast('먼저 고를 곳을 눌러 주세요. Alt를 누른 채 누르는 것은 빼고 싶은 자리예요.'); return; }
    const { ensureModels } = await import('./aitools.js');
    if (!(await ensureModels(['czWasm', ...samIds()]))) { S.click.pts.pop(); return; }
    const b = busy('AI가 누른 곳의 윤곽을 찾는 중이에요.');
    try {
      const M = await samMask(S.img, 'ts:' + S.s.id, S.click.pts, null), d0 = M.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, S.W, S.H).data;
      before(); gtOf(E); const n = S.W * S.H, base = S.click.base, part = S.part + 1, others = live().filter(o => o !== E);
      if (t === 'vis') { for (let i = 0; i < n; i++) { const v = base[i] || d0[i * 4 + 3] > 127 ? 1 : 0; if (v && !E.vis[i]) for (const o of others) if (o.vis[i]) { o.vis[i] = 0; o.lab[i] = 0; gtOf(o); o.ver.vis++; o.ver.lab++; } if (!v && E.vis[i]) E.lab[i] = 0; E.vis[i] = v; } }
      else if (t === 'am') { if (!E.am) E.am = E.vis.slice(); for (let i = 0; i < n; i++) E.am[i] = base[i] || d0[i * 4 + 3] > 127 ? 1 : 0; }
      else for (let i = 0; i < n; i++) E.lab[i] = d0[i * 4 + 3] > 127 && E.vis[i] ? part : E.vis[i] ? base[i] : 0;
      E.ver.vis++; E.ver.am++; E.ver.lab++; b.done(); changed();
    } catch (err) { S.click.pts.pop(); b.done('윤곽을 찾지 못했어요. ' + aiErrText(err), 'err'); draw(); }
  }

  // ---- 관절 점 ----
  const kpArr = () => { const E = E0(); return E && E.p.gt ? E.p.gt.kp : null; };
  const kpView = () => { const E = E0(); if (!E) return null; if (E.p.gt) return E.p.gt.kp; const a = E.p.ai && E.p.ai.kp; return a ? { x: a.map(q => q[0]), y: a.map(q => q[1]) } : null; };
  function hitPt(cx, cy) {
    const P = kpView(); if (!P) return -1; let best = -1, bd = 11;
    for (let i = 0; i < K.N; i++) { if (!S.shown.has(K.groupOf(i))) continue; const s = toScr(P.x[i], P.y[i]), dd = Math.hypot(s.x - cx, s.y - cy) - (K.groupOf(i) === S.group ? 2 : 0); if (dd < bd) { bd = dd; best = i; } }
    return best;
  }
  function hitEye(cx, cy) { const E = E0(); if (!E || !E.p.gt) return null; const q = toImg(cx, cy), m = 6 / S.v.k; for (let j = E.p.gt.eyes.length - 1; j >= 0; j--) { const b = E.p.gt.eyes[j].box; if (Math.abs(q.x - (b[0] + b[2])) < m && Math.abs(q.y - (b[1] + b[3])) < m) return { j, corner: true }; if (q.x >= b[0] && q.y >= b[1] && q.x <= b[0] + b[2] && q.y <= b[1] + b[3]) return { j, corner: false }; } return null; }
  function setPt(i, f) { const E = E0(); before(); const kp = gtOf(E).kp; f(kp, i); changed(false); renderSide(); }
  function cycleV() {
    if (S.pt < 0 || noEdit()) return;
    setPt(S.pt, (kp, i) => { const st = kp.v[i] === 2 ? 0 : kp.v[i] === 1 && !kp.est[i] ? 1 : kp.v[i] === 1 ? 2 : 3, nx = (st + 1) % 4; kp.v[i] = [2, 1, 1, 0][nx]; kp.est[i] = nx === 2 ? 1 : 0; kp.src[i] = 1; });
  }
  function setV(v, est) { if (S.pt < 0 || noEdit()) return; setPt(S.pt, (kp, i) => { kp.v[i] = v; kp.est[i] = est; kp.src[i] = 1; }); }
  // 좌우 바꾸기: 묶음 안의 짝끼리 (손 묶음은 두 손을 통째로), all = 사람 전체
  function swapLR(all) {
    if (noEdit()) return; const E = E0(); before(); const gt = gtOf(E), kp = gt.kp;
    const ids = all ? K.FLIP.map((_, i) => i) : (S.group === 'lhand' || S.group === 'rhand') ? [...K.idsOf('lhand'), ...K.idsOf('rhand')] : K.idsOf(S.group), done = new Set();
    for (const i of ids) { const j = K.FLIP[i]; if (j === i || done.has(i) || !ids.includes(j)) continue; done.add(i); done.add(j); for (const f of ['x', 'y', 'v', 'est', 'src']) { const t = kp[f][i]; kp[f][i] = kp[f][j]; kp[f][j] = t; } kp.src[i] = kp.src[j] = 1; }
    if (all) for (const e of gt.eyes) e.side = e.side === 'l' ? 'r' : 'l';
    if (all || S.group === 'lhand' || S.group === 'rhand') { const gs = gt.kpGroups; [gs.lhand, gs.rhand] = [gs.rhand, gs.lhand]; }   // 두 손을 통째로 바꾸면 '다 봤어요'도 따라가요
    changed(false); renderSide(); toast(all ? '이 사람의 좌우를 모두 바꿨어요.' : `${K.GROUP_KO[S.group]} 점의 좌우를 바꿨어요.`);
  }
  function setGroup(gid, st) {
    if (noEdit()) return; const E = E0(); before(); const gt = gtOf(E); gt.kpGroups[gid] = st;
    if (st === 'checked') for (const i of K.idsOf(gid)) if (gt.kp.src[i] === 0) gt.kp.src[i] = 2;   // 보고 그대로 둔 점
    changed(false); renderSide();
  }
  function stepPt(dir) {
    if (!S.shown.has(S.group)) return; const ids = K.idsOf(S.group);
    const k = ids.indexOf(S.pt); S.pt = ids[k < 0 ? (dir > 0 ? 0 : ids.length - 1) : (k + dir + ids.length) % ids.length]; draw(); renderSide();
  }

  // ---- 무대에서 누르기 ----
  stage.addEventListener('pointerdown', e => {
    stage.focus({ preventScroll: true });
    if (e.button === 1 || (e.button === 0 && S.space)) { e.preventDefault(); const sx = e.clientX, sy = e.clientY, o = { ...S.v }; stage.setPointerCapture(e.pointerId); const mv = ev => { S.v.ox = o.ox + ev.clientX - sx; S.v.oy = o.oy + ev.clientY - sy; draw(); }; const up = () => { stage.removeEventListener('pointermove', mv); stage.removeEventListener('pointerup', up); }; stage.addEventListener('pointermove', mv); stage.addEventListener('pointerup', up); return; }
    if (e.button !== 0) return;
    stage.setPointerCapture(e.pointerId);
    const q = toImg(e.clientX, e.clientY);
    if (S.tab === 'person' || S.tab === 'parts') { if (S.tool === 'click') clickPick(e, q); else strokeStart(e, q); return; }
    if (S.tab === 'kp') {
      const i = hitPt(e.clientX, e.clientY), eh = i < 0 ? hitEye(e.clientX, e.clientY) : null;
      if (i >= 0) {
        S.pt = i; S.group = K.groupOf(i); S.eye = -1; renderSide(); draw();
        if (noEdit()) return; let moved = false;
        const mv = ev => { const p = toImg(ev.clientX, ev.clientY); if (!moved) { moved = true; before(); gtOf(E0()); } const kp = E0().p.gt.kp; kp.x[i] = Math.round(Math.max(0, Math.min(S.W - 1, p.x)) * 100) / 100; kp.y[i] = Math.round(Math.max(0, Math.min(S.H - 1, p.y)) * 100) / 100; kp.src[i] = 1; if (kp.v[i] === 0) { kp.v[i] = 2; kp.est[i] = 0; } draw(); };
        const up = () => { stage.removeEventListener('pointermove', mv); stage.removeEventListener('pointerup', up); if (moved) { changed(false); renderSide(); } };
        stage.addEventListener('pointermove', mv); stage.addEventListener('pointerup', up);
      } else if (eh) {
        S.eye = eh.j; S.pt = -1; renderSide(); draw(); if (noEdit()) return;
        const b0 = E0().p.gt.eyes[eh.j].box.slice(), st = q; let moved = false;
        const mv = ev => { const p = toImg(ev.clientX, ev.clientY), dx = p.x - st.x, dy = p.y - st.y; if (!moved) { moved = true; before(); } const b = E0().p.gt.eyes[eh.j].box; if (eh.corner) { b[2] = Math.max(2, b0[2] + dx); b[3] = Math.max(2, b0[3] + dy); } else { b[0] = b0[0] + dx; b[1] = b0[1] + dy; } draw(); };
        const up = () => { stage.removeEventListener('pointermove', mv); stage.removeEventListener('pointerup', up); if (moved) { const b = E0().p.gt.eyes[eh.j].box; for (let k = 0; k < 4; k++) b[k] = Math.round(b[k] * 100) / 100; changed(false); } };
        stage.addEventListener('pointermove', mv); stage.addEventListener('pointerup', up);
      } else { S.pt = -1; S.eye = -1; renderSide(); draw(); }
    }
  });
  stage.addEventListener('pointermove', e => { S.mouse = toImg(e.clientX, e.clientY); if (S.tab === 'person' || S.tab === 'parts') draw(); });
  stage.addEventListener('pointerleave', () => { S.mouse = null; draw(); });
  stage.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, f = e.deltaY < 0 ? 1.15 : 1 / 1.15, k = Math.max(0.05, Math.min(16, S.v.k * f)); S.v.ox = mx - (mx - S.v.ox) * k / S.v.k; S.v.oy = my - (my - S.v.oy) * k / S.v.k; S.v.k = k; ensureQ(); draw(); }, { passive: false });
  const ro = new ResizeObserver(() => draw()); ro.observe(stage);

  // ---- 단축키 (한글 자판이어도 글쇠 자리로) ----
  const typing = t => t && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/.test(t.type)));
  const onKey = e => {
    if (!cur || [...document.querySelectorAll('.dlg-back')].at(-1) !== d.el.parentElement) return;   // 이 창이 맨 위일 때만
    const k = baseKey(e), c = e.ctrlKey || e.metaKey; if (!k || typing(e.target)) return;
    let used = true;
    if (k === 'Space') { S.space = true; stage.style.cursor = 'grab'; }
    else if (c && k === 'Z') e.shiftKey ? redo() : undo();
    else if (c && k === 'Y') redo();
    else if (c && k === 'Enter') confirmNext();
    else if (e.shiftKey && k === 'Delete') exclude();
    else if (k === 'PageDown' || k === 'PageUp') step(k === 'PageDown' ? 1 : -1);
    else if (c) used = false;
    else if (/^\d$/.test(k) && S.tab === 'parts' && !e.altKey) { const n = (+k + 9) % 10 + (e.shiftKey ? 10 : 0); S.part = n; S.click = null; renderSide(); }
    else if (/^[1-5]$/.test(k)) setTab(TABS[+k - 1][0]);
    else if (k === 'B') setTool('brush'); else if (k === 'E') setTool('erase'); else if (k === 'C') setTool('click');
    else if (k === '[') setSize(S.size / 1.25); else if (k === ']') setSize(S.size * 1.25);
    else if (k === 'H') { S.hide = !S.hide; ovAll(); draw(); renderHead(); }
    else if (k === 'D') setView(S.view === 'diff' ? 'gt' : 'diff');
    else if (k === 'V' && S.tab === 'kp') cycleV();
    else if (k === 'X' && S.tab === 'kp') swapLR(e.shiftKey);
    else if (k === 'G' && S.tab === 'kp') { const E = E0(); if (E) setGroup(S.group, E.p.gt && E.p.gt.kpGroups[S.group] === 'checked' ? 'todo' : 'checked'); }
    else if (k === 'Tab' && S.tab === 'kp') stepPt(e.shiftKey ? -1 : 1);
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  };
  const onKeyUp = e => { if (baseKey(e) === 'Space') { S.space = false; stage.style.cursor = ''; } };
  addEventListener('keydown', onKey, true); addEventListener('keyup', onKeyUp, true);

  // ---- 바꾸기 ----
  function setTab(t) { S.tab = t; S.click = null; S.pt = t === 'kp' ? S.pt : -1; ovAll(); renderAll(); }
  function setTool(t) { if (S.tab !== 'person' && S.tab !== 'parts') return; S.tool = t; S.click = null; renderSide(); draw(); }
  function setSize(v) { S.size = Math.max(2, Math.min(400, Math.round(v))); renderSide(); draw(); }
  function setView(v) { S.view = v; S.click = null; ovAll(); renderHead(); draw(); }
  function selPerson(k) { S.sel = k; S.pt = -1; S.eye = -1; S.click = null; ovAll(); renderSide(); draw(); }

  // ---- 사람 ----
  function addPerson() {
    before(); const s = S.s; let n = 1; while (s.persons.some(p => p.pid === 'p' + n)) n++;
    const p = { pid: 'p' + n, name: '캐릭터 ' + n, order: S.P.length, ai: null, gt: null }; s.persons.push(p);
    const E = makeE(p); S.P.push(E); gtOf(E); s.depth.personOrder.push(p.pid); S.sel = S.P.length - 1; changed(); toast(`'${p.name}'를 더했어요. 붓으로 이 사람이 보이는 곳을 칠해 주세요.`);
  }
  async function delPerson() {
    const E = E0(); if (!E) return;
    if (!(await confirmBox('사람 지우기', `'${E.p.name}'를 지울까요? AI가 처음 찾은 값은 기록으로 남고, 고친 정답만 빠져요.`, '지우기', true))) return;
    before(); const s = S.s;
    if (E.p.ai) E.p.removed = true; else s.persons = s.persons.filter(p => p !== E.p);
    S.P = S.P.filter(x => x !== E); s.depth.personOrder = s.depth.personOrder.filter(pid => pid !== E.p.pid); S.sel = Math.max(0, Math.min(S.sel, S.P.length - 1)); changed();
  }
  function mergeInto(other) {
    const E = E0(); if (!E || !other || other === E) return; before(); gtOf(E);
    const n = S.W * S.H; for (let i = 0; i < n; i++) if (other.vis[i]) { E.vis[i] = 1; if (!E.lab[i]) E.lab[i] = other.lab[i]; }
    if (other.am) { if (!E.am) E.am = E.vis.slice(); for (let i = 0; i < n; i++) if (other.am[i]) E.am[i] = 1; }
    E.ver.vis++; E.ver.lab++; E.ver.am++;
    const s = S.s; if (other.p.ai) other.p.removed = true; else s.persons = s.persons.filter(p => p !== other.p);
    S.P = S.P.filter(x => x !== other); s.depth.personOrder = s.depth.personOrder.filter(pid => pid !== other.p.pid); S.sel = S.P.indexOf(E); changed();
    toast(`'${other.p.name}'를 '${E.p.name}'에 합쳤어요.`);
  }
  function mergeDialog() {
    const E = E0(); const others = S.P.filter(x => x !== E); if (!E || !others.length) { toast('합칠 다른 사람이 없어요.'); return; }
    let pick = others[0]; const sel = h('select.text', { 'aria-label': '합칠 사람', onchange: e => { pick = others[+e.target.value]; } }, others.map((o, k) => h('option', { value: k }, o.p.name)));
    dialog({ title: '사람 합치기', body: h('div', null, h('p.dlg-text', null, `고른 사람을 '${E.p.name}'에 합쳐요. AI가 한 사람을 둘로 나눴을 때 써요.`), sel), buttons: [{ label: '취소' }, { label: '합치기', primary: true, run: () => mergeInto(pick) }] });
  }
  async function rename() { const E = E0(); if (!E) return; const v = await askText('사람 이름', E.p.name); if (!v) return; before(); E.p.name = v; changed(false); renderSide(); }
  function moveOrder(pid, dir) { before(); const o = S.s.depth.personOrder, i = o.indexOf(pid), j = i + dir; if (i < 0 || j < 0 || j >= o.length) { S.undo.pop(); return; } [o[i], o[j]] = [o[j], o[i]]; changed(false); renderSide(); }
  function movePart(name, dir) { const E = E0(); if (!E) return; collect(); before(); const o = gtOf(E).partOrder, i = o.indexOf(name), j = i + dir; if (i < 0 || j < 0 || j >= o.length) { S.undo.pop(); return; } [o[i], o[j]] = [o[j], o[i]]; changed(false); renderSide(); }
  function aiPartIn(q) { const E = E0(); if (!E || noEdit()) return; before(); gtOf(E); const m = rle.decode(q.rle), part = S.part + 1; for (let i = 0; i < m.length; i++) if (m[i] && E.vis[i]) E.lab[i] = part; E.ver.lab++; changed(); toast(`AI가 뗀 '${q.name}' 모양을 '${T.PARTS_KO[S.part]}'로 가져왔어요.`); }

  // ---- 검수 ----
  async function confirmNext() {
    if (S.view !== 'gt') setView('gt');
    collect(); const s = S.s, miss = [];
    if (!S.P.length) { toast('사람이 없어요. 사람이 없는 그림이면 제외(Shift+Delete)해 주세요.', 'err'); return; }
    const todo = new Set(); for (const E of S.P) { const gs = E.p.gt ? E.p.gt.kpGroups : null; for (const gid of K.GROUP_IDS) if (!gs || gs[gid] === 'todo') todo.add(gid); }
    if (todo.size) miss.push(`${[...todo].map(gid => K.GROUP_KO[gid]).join('·')} 점은 안 보신 것 같아요. 안 본 묶음은 정답 없이 나가요.`);
    const ch = s.review.checks || {}; if (!ch.count) miss.push("'사람 수가 맞아요'를 아직 체크하지 않았어요.");
    if (miss.length && !(await confirmBox('확정할까요?', miss.join(' ') + ' 그래도 확정할까요?', '그래도 확정'))) return;
    await save();
    try { S.s = await T.setStatus(collect(), 'confirmed'); for (const E of S.P) E.p = S.s.persons.find(p => p.pid === E.p.pid); S.dirty = false; }
    catch (e) { toast('확정하지 못했어요. ' + ((e && e.message) || ''), 'err'); return; }
    renderAll(); const k = S.ids.indexOf(S.s.id);
    if (k >= 0 && k < S.ids.length - 1) { toast('확정했어요. 다음 샘플로 넘어가요.'); await go(S.ids[k + 1]); } else toast('확정했어요. 마지막 샘플이에요.');
  }
  async function exclude() {
    const why = await askText('제외하는 까닭 (예: 사람이 너무 작아요, 그림이 깨졌어요)', S.s.review.excludeWhy || '', '제외하기'); if (!why) return;
    await save(); try { S.s = await T.setStatus(collect(), 'excluded', why); for (const E of S.P) E.p = S.s.persons.find(p => p.pid === E.p.pid); } catch (e) { toast('제외하지 못했어요. ' + ((e && e.message) || ''), 'err'); return; }
    renderAll(); toast('이 샘플을 학습에서 뺐어요. 다시 넣으려면 검수 탭에서 검수중으로 되돌려요.');
  }
  async function backToReview() { await save(); S.s = await T.setStatus(collect(), 'in_review'); for (const E of S.P) E.p = S.s.persons.find(p => p.pid === E.p.pid); renderAll(); }
  function setCheck(k, v) { before(); S.s.review.checks = { ...(S.s.review.checks || {}), [k]: v }; changed(false); }
  function setRigErr(code, on) { before(); const s = S.s; s.errors = s.errors.filter(e => !(e.code === code && !e.auto)); if (on) s.errors.push({ code, stage: 'rig', pid: E0() ? E0().p.pid : null, auto: false }); changed(false); }

  // ---- 넘기기·닫기 ----
  async function go(id) { if (id === (S.s && S.s.id)) return; if (!S.ids.includes(id)) S.ids.push(id); await save(); if (await load(id)) toast(`샘플 ${S.ids.indexOf(id) + 1} / ${S.ids.length}`); }
  async function step(dir) { const k = S.ids.indexOf(S.s.id) + dir; if (k < 0 || k >= S.ids.length) { toast(dir > 0 ? '마지막 샘플이에요.' : '첫 샘플이에요.'); return; } await go(S.ids[k]); }
  function close() { removeEventListener('keydown', onKey, true); removeEventListener('keyup', onKeyUp, true); ro.disconnect(); save(); const was = cur; cur = null; window.__tsDbg = null; if (opts.onClose) opts.onClose(); return was; }

  // ---- 그리기: 위 줄 ----
  const seg = (items, on, f) => h('div.ts-seg', { role: 'group' }, items.map(([v, t, tt]) => h('button.btn.small' + (v === on ? '.on' : ''), { title: tt || '', 'aria-pressed': String(v === on), onclick: () => f(v) }, t)));
  function renderHead() {
    if (!S.s) return; const s = S.s, k = S.ids.indexOf(s.id);
    head.replaceChildren(
      seg([['ai', 'AI 처음 값', 'AI가 처음 낸 값 (볼 수만 있어요)'], ['gt', '고친 값', '내가 고친 정답 (여기서 고쳐요)'], ['diff', '차이', '빨강 = AI에만 있는 곳, 초록 = 정답에만 있는 곳 (D)']], S.view, setView),
      h('label.check.ts-chk', null, h('input', { type: 'checkbox', checked: S.hide, onchange: e => { S.hide = e.target.checked; ovAll(); draw(); } }), '덮개 숨기기 (H)'),
      h('button.btn.small', { title: 'Ctrl+Z', disabled: !S.undo.length, onclick: undo }, '되돌리기'), h('button.btn.small', { title: 'Ctrl+Shift+Z', disabled: !S.redo.length, onclick: redo }, '다시 하기'),
      h('button.btn.small', { onclick: fit }, '화면 맞춤'), h('span.flex1'),
      h('span.ts-badge.' + s.review.status, null, T.STATUS_KO[s.review.status]), saveNote,
      h('button.btn.small', { title: 'PageUp', disabled: k <= 0, onclick: () => step(-1) }, '이전'), h('span.ts-count', null, `${k + 1} / ${S.ids.length}`), h('button.btn.small', { title: 'PageDown', disabled: k >= S.ids.length - 1, onclick: () => step(1) }, '다음'));
  }
  function renderTabs() { tabsEl.replaceChildren(...TABS.map(([v, t], i) => h('button.ts-tab' + (S.tab === v ? '.on' : ''), { role: 'tab', 'aria-selected': String(S.tab === v), title: String(i + 1), onclick: () => setTab(v) }, t))); }
  const tools = () => h('div.ts-tools', null, seg([['brush', '붓 (B)'], ['erase', '지우개 (E)'], ['click', '눌러서 고르기 (C)']], S.tool, setTool),
    h('label.ts-size', null, '크기', h('input', { type: 'range', min: 2, max: 200, value: S.size, 'aria-label': '붓 크기', oninput: e => { S.size = +e.target.value; draw(); } }), h('span', null, String(S.size))),
    h('p.ts-note', null, S.tool === 'click' ? '누르면 AI가 그 부분의 윤곽을 잡아 칠해요. 더 누르면 넓어지고, Alt를 누른 채 누르면 그 자리는 빠져요.' : 'Alt를 누른 채 칠하면 반대(붓 ↔ 지우개)로 돼요. 크기는 [ ]로 바꿔요. Space를 누른 채 끌면 화면이 움직이고, 휠로 확대해요.'));
  const personRows = (onPick, extra) => h('div.ts-people', null, S.P.map((E, k) => h('button.ts-person' + (k === S.sel ? '.on' : ''), { onclick: () => onPick(k) }, h('i.ts-sw', { style: `background:${PCOL[k % PCOL.length]}` }), h('b', null, E.p.name), h('small', null, E.p.pid + (E.p.ai ? '' : ' · 새로 더함')), extra ? extra(E, k) : null)));
  function renderSide() {
    if (!S.s) return; const E = E0(), s = S.s;
    if (S.tab === 'person') {
      fill(side, 
        h('p.ts-lead', null, '사람마다 보이는 곳을 칠해요. 한 화소는 한 사람에게만 들어가요(칠하면 다른 사람에게서는 빠져요).'),
        personRows(selPerson, (E2) => h('span.ts-area', null, (() => { let a = 0; for (let i = 0; i < E2.vis.length; i += 7) a += E2.vis[i]; return Math.round(a * 7 / E2.vis.length * 1000) / 10 + '%'; })())),
        h('div.btn-row', null, h('button.btn.small', { onclick: addPerson }, '사람 더하기'), h('button.btn.small', { disabled: !E, onclick: delPerson }, '지우기'), h('button.btn.small', { disabled: S.P.length < 2, onclick: mergeDialog }, '합치기…'), h('button.btn.small', { disabled: !E, onclick: rename }, '이름 바꾸기')),
        tools(),
        h('div.ts-box', null,
          h('label.check', null, h('input', { type: 'checkbox', checked: S.amodal, disabled: !E, onchange: e => { S.amodal = e.target.checked; S.click = null; ovAll(); draw(); } }), '가려진 부분 칠하기'),
          h('p.ts-note', null, '다른 것에 가려져 안 보이는 몸까지 그린 전체 모양이에요. 빗금으로 보여요. 짐작이면 아래를 체크하지 마세요. 짐작한 모양은 정답으로 쓰지 않아요.'),
          h('label.check', null, h('input', { type: 'checkbox', checked: !!(E && E.p.gt && E.p.gt.mask.amodalSure), disabled: !(E && E.am), onchange: e => { before(); gtOf(E).mask.amodalSure = e.target.checked; changed(false); } }), '모양을 확실히 알아요'),
          h('button.btn.small', { disabled: !(E && E.am), onclick: () => { before(); E.am = null; E.ver.am++; gtOf(E).mask.amodalSure = false; changed(); } }, '가려진 부분 지우기')));
    } else if (S.tab === 'parts') {
      const pairs = []; for (let k = 0; k < T.PARTS.length; k++) pairs.push(k);
      const btn = k => h('button.btn.small.ts-part' + (S.part === k ? '.on' : ''), { title: `${T.PARTS[k]} (${partKey(k)})`, onclick: () => { S.part = k; S.click = null; renderSide(); } }, h('i.ts-sw', { style: `background:${PARTCOL[k]}` }), T.PARTS_KO[k], h('kbd', null, partKey(k)));
      let empty = 0; if (E) for (let i = 0; i < E.vis.length; i += 5) if (E.vis[i] && !E.lab[i]) empty++;
      fill(side, 
        h('p.ts-lead', null, '고른 사람의 보이는 곳을 부위로 나눠요. 칠한 곳은 그 사람 안으로 잘려요. 왼쪽 = 캐릭터의 왼쪽(그림에서는 보통 오른쪽)이에요.'),
        personRows(selPerson),
        h('div.ts-parts', null, pairs.map(btn)),
        tools(),
        h('label.check', null, h('input', { type: 'checkbox', checked: S.showEmpty, onchange: e => { S.showEmpty = e.target.checked; ovAll(); draw(); } }), `빈 곳 보기 (부위가 없는 곳 약 ${E ? Math.round(empty * 5 / Math.max(1, E.vis.reduce((a, v) => a + v, 0)) * 100) : 0}%)`),
        E && E.p.ai && E.p.ai.parts && E.p.ai.parts.length ? h('div.ts-box', null, h('b', null, 'AI가 뗀 부위 (리깅이 자동으로 뗀 것)'), ...E.p.ai.parts.map(q => h('div.ts-row', null, h('span', null, q.name), h('button.btn.small', { onclick: () => aiPartIn(q) }, `'${T.PARTS_KO[S.part]}'로 가져오기`)))) : null);
    } else if (S.tab === 'kp') {
      const gt = E && E.p.gt, kp = gt ? gt.kp : null, P = kpView();
      const gst = gid => (gt ? gt.kpGroups[gid] : 'todo'), GS = { todo: '아직', checked: '다 봤어요', na: '안 보여요' };
      fill(side, 
        h('p.ts-lead', null, '점을 끌어 옮겨요. 파랑 = 캐릭터의 왼쪽(그림에서는 보통 오른쪽), 주황 = 오른쪽, 초록 = 가운데. 속 빈 원은 짐작, 회색 ×는 정답 없음이에요.'),
        personRows(selPerson),
        h('div.ts-groups', null, K.GROUP_IDS.map(gid => h('div.ts-group' + (S.group === gid ? '.on' : ''), null,
          h('input', { type: 'checkbox', checked: S.shown.has(gid), title: '보이기', 'aria-label': K.GROUP_KO[gid] + ' 보이기', onchange: e => { e.target.checked ? S.shown.add(gid) : S.shown.delete(gid); draw(); } }),
          h('button.btn.small', { onclick: () => { S.group = gid; S.pt = -1; renderSide(); draw(); } }, `${K.GROUP_KO[gid]} ${T.groupSize(gid)}`),
          h('span.ts-gst.' + gst(gid), null, GS[gst(gid)]),
          h('button.btn.small', { disabled: !E, title: 'G', onclick: () => setGroup(gid, gst(gid) === 'checked' ? 'todo' : 'checked') }, gst(gid) === 'checked' ? '다시 보기' : '다 봤어요'),
          h('button.btn.small', { disabled: !E, title: '이 묶음이 그림에 없거나 안 보여요', onclick: () => setGroup(gid, 'na') }, '안 보여요')))),
        S.pt >= 0 && P ? h('div.ts-box', null, h('b', null, `${K.NAMES_KO[S.pt]} (${S.pt})`), h('small', null, kp ? K.V_KO(kp.v[S.pt], kp.est[S.pt]) + (kp.src[S.pt] === 1 ? ' · 고침' : kp.src[S.pt] === 2 ? ' · 보고 그대로' : ' · AI 값') : 'AI 값'),
          h('div.btn-row', null, h('button.btn.small', { onclick: () => setV(2, 0) }, '보여요'), h('button.btn.small', { onclick: () => setV(1, 0) }, '가려짐·자리 확실'), h('button.btn.small', { onclick: () => setV(1, 1) }, '가려짐·짐작'), h('button.btn.small', { onclick: () => setV(0, 0) }, '정답 없음')),
          h('p.ts-note', null, 'V로 차례대로 바꿔요. Tab / Shift+Tab = 다음·이전 점.')) : h('p.ts-note', null, '점을 누르면 이름과 상태가 보여요. Tab으로 고른 묶음의 점을 차례로 골라요.'),
        h('div.btn-row', null, h('button.btn.small', { disabled: !E, onclick: () => swapLR(false) }, `${K.GROUP_KO[S.group]} 좌우 바꾸기 (X)`), h('button.btn.small', { disabled: !E, onclick: () => swapLR(true) }, '사람 전체 좌우 바꾸기 (Shift+X)')),
        h('div.ts-box', null, h('b', null, '눈 상자'), ...(gt ? gt.eyes : []).map((e, j) => h('div.ts-row' + (S.eye === j ? '.on' : ''), null, h('span', null, (e.side === 'l' ? '왼쪽 눈' : '오른쪽 눈') + (e.v === 1 ? ' (가려짐)' : '')),
          h('button.btn.small', { onclick: () => { before(); e.side = e.side === 'l' ? 'r' : 'l'; changed(false); renderSide(); } }, '좌우'), h('button.btn.small', { onclick: () => { before(); e.v = e.v === 2 ? 1 : 2; changed(false); renderSide(); } }, e.v === 2 ? '가려짐으로' : '보임으로'), h('button.btn.small', { onclick: () => { before(); gt.eyes.splice(j, 1); S.eye = -1; changed(false); renderSide(); } }, '지우기'))),
          h('button.btn.small', { disabled: !E || S.view !== 'gt', onclick: () => { const g2 = gtOf(E); before(); const c = kp && kp.v[0] ? [kp.x[0], kp.y[0]] : [S.W / 2, S.H / 3], w = Math.max(8, S.W / 30); g2.eyes.push({ side: 'l', box: [Math.round(c[0] - w / 2), Math.round(c[1] - w / 2), Math.round(w), Math.round(w * 0.7)], v: 2 }); changed(false); renderSide(); } }, '눈 상자 더하기'),
          h('p.ts-note', null, '상자 안을 끌면 옮겨지고, 오른쪽 아래 모서리를 끌면 크기가 바뀌어요.')));
    } else if (S.tab === 'order') {
      const order = s.depth.personOrder.map(pid => S.P.find(x => x.p.pid === pid)).filter(Boolean), gt = E && E.p.gt;
      const parts = gt ? (collect(), gt.partOrder) : [];
      const dragList = (items, label, move) => h('ol.ts-order', null, items.map((it, i) => h('li', { draggable: 'true', ondragstart: e => { e.dataTransfer.setData('text/plain', String(i)); }, ondragover: e => e.preventDefault(), ondrop: e => { e.preventDefault(); const from = +e.dataTransfer.getData('text/plain'); if (from !== i) move(it, i - from); } },
        h('span', null, label(it)), h('button.btn.small', { disabled: i === 0, title: '앞으로', onclick: () => move(it, -1) }, '↑'), h('button.btn.small', { disabled: i === items.length - 1, title: '뒤로', onclick: () => move(it, 1) }, '↓'))));
      fill(side, 
        h('p.ts-lead', null, '위에 있을수록 앞이에요. 끌거나 ↑↓로 옮겨요. 정답 기록일 뿐 캐릭터 움직이기는 바뀌지 않아요.'),
        h('b', null, '사람 앞뒤'), dragList(order, E2 => E2.p.name, (E2, dir) => { let st = Math.sign(dir), n = Math.abs(dir); while (n--) moveOrder(E2.p.pid, st); }),
        personRows(selPerson),
        h('b', null, E ? `'${E.p.name}'의 부위 앞뒤` : '부위 앞뒤'), parts.length ? dragList(parts, n => T.PARTS_KO[T.PARTS.indexOf(n)], (n, dir) => { let st = Math.sign(dir), c = Math.abs(dir); while (c--) movePart(n, st); }) : h('p.ts-note', null, '부위 탭에서 부위를 칠하면 여기에 나와요.'));
    } else {
      const errs = T.autoErrors(collect()).filter(e => e.auto), ch = s.review.checks || {}, mine = new Set(s.errors.filter(e => !e.auto).map(e => e.code));
      fill(side, 
        h('div.ts-box', null, h('b', null, '검수 상태: ', h('span.ts-badge.' + s.review.status, null, T.STATUS_KO[s.review.status])),
          s.review.status === 'excluded' ? h('p.ts-note', null, '제외한 까닭: ' + s.review.excludeWhy) : null,
          h('div.btn-row', null, h('button.btn.small.primary', { onclick: confirmNext }, '확정 후 다음 (Ctrl+Enter)'), h('button.btn.small', { onclick: exclude }, '제외… (Shift+Delete)'),
            s.review.status === 'confirmed' || s.review.status === 'excluded' ? h('button.btn.small', { onclick: backToReview }, '검수중으로 되돌리기') : null),
          h('p.ts-note', null, '확정한 샘플만 학습·견주기에 들어가요. 확정한 뒤 고치면 검수중으로 돌아가요.')),
        h('div.ts-box', null, h('b', null, '확인할 것'),
          ...[['count', '사람 수가 맞아요'], ['body', '몸 관절을 다 봤어요'], ['parts', '부위 빈 곳이 없어요 (선택)']].map(([k, t]) => h('label.check', null, h('input', { type: 'checkbox', checked: !!ch[k], onchange: e => setCheck(k, e.target.checked) }), t))),
        h('div.ts-box', null, h('b', null, 'AI가 틀린 곳 (저절로 붙어요)'), errs.length ? h('ul.ts-errs', null, errs.map(e => h('li', null, (T.AUTO_ERRORS_KO[e.code] || e.code) + (e.pid ? ` (${(s.persons.find(p => p.pid === e.pid) || {}).name || e.pid})` : '')))) : h('p.ts-note', null, '아직 없어요. 고친 것과 AI 값을 견줘서 붙여요.')),
        h('div.ts-box', null, h('b', null, '캐릭터 움직이기가 틀린 곳 (고를 수 있어요)'), h('p.ts-note', null, '학습 자료에는 안 들어가고, 프로그램을 고칠 목록으로만 모여요.'),
          ...Object.entries(T.RIG_ERRORS).map(([code, t]) => h('label.check', null, h('input', { type: 'checkbox', checked: mine.has(code), onchange: e => setRigErr(code, e.target.checked) }), t)),
          h('textarea.text.ts-memo', { rows: 2, placeholder: '메모 (예: 팔 들면 옆구리가 딸려와요)', 'aria-label': '메모', onchange: e => { before(); s.review.note = e.target.value; changed(false); } }, s.review.note || '')),
        h('div.ts-box.ts-info', null, h('b', null, '샘플 정보'), h('small', null, `${s.image.w} × ${s.image.h} (원래 그림의 ${Math.round(s.image.scale * 100)}%) · 판 ${s.revision} · ${s.split.locked ? '나눔: ' + s.split.set : '아직 안 나눔'}`),
          h('small', null, '출처: ' + ((s.image.origin && s.image.origin.name) || '알 수 없음') + ' · 만든 때: ' + new Date(s.created).toLocaleString()), h('small', null, 'id: ' + s.id)));
    }
  }
  function renderAll() { renderHead(); renderTabs(); renderSide(); ovAll(); draw(); }
  // 단추를 누른 뒤에는 무대로 초점을 돌려요 (Space·Enter가 단추를 또 누르지 않게)
  side.addEventListener('click', e => { if (e.target.closest('button')) setTimeout(() => { if (document.activeElement && document.activeElement.tagName === 'BUTTON') stage.focus({ preventScroll: true }); }, 0); });
  head.addEventListener('click', e => { if (e.target.closest('button')) setTimeout(() => stage.focus({ preventScroll: true }), 0); });

  cur = { go, S };
  window.__tsDbg = { S, E0, toScr, save, get cur() { return cur; }, ovAll, draw };   // 시험에서 들여다보는 곳
  await new Promise(r => requestAnimationFrame(r));
  if (!(await load(id))) { d.close(); return; }
  stage.focus({ preventScroll: true });
}

// ---- 학습 데이터 모음 (2단계 전까지는 간단한 목록) ----
export async function openTrainList() {
  const box = h('div.ts-list'), info = h('p.ts-note'); let filter = '';
  const draw = async () => {
    const all = await T.list(), shown = all.filter(s => !filter || s.review.status === filter), est = await T.estimate();
    const cnt = st => all.filter(s => s.review.status === st).length;
    info.textContent = `샘플 ${all.length}개 (확정 ${cnt('confirmed')}, 검수중 ${cnt('in_review')}, 미검수 ${cnt('unreviewed')}, 제외 ${cnt('excluded')})` + (est.usage ? ` · 이 편집기가 쓰는 저장 공간 약 ${(est.usage / 1e6).toFixed(0)}MB` : '');
    const items = await Promise.all(shown.map(async s => { const b = await T.thumb(s.id), url = b ? URL.createObjectURL(b) : '';
      return h('div.ts-item', null, h('button.ts-open', { title: '정답 고치기 창으로 열기', onclick: () => { d.close(); openStudio(s.id, { ids: shown.map(x => x.id) }); } }, h('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url) }), h('span.ts-badge.' + s.review.status, null, T.STATUS_KO[s.review.status]), h('small', null, (s.image.origin && s.image.origin.name) || s.id)),
        h('button.btn.small', { title: '이 샘플 지우기', onclick: async () => { if (await confirmBox('샘플 지우기', '이 샘플(그림과 정답)을 지울까요? 되돌릴 수 없어요.', '지우기', true)) { await T.remove(s.id); draw(); } } }, '지우기')); }));
    box.replaceChildren(...(items.length ? items : [h('p.ts-note', null, "아직 샘플이 없어요. 캐릭터 작업실에서 레이어 줄의 '정답 고치기'를 눌러 만들어요.")]));
  };
  const sel = h('select.text', { 'aria-label': '상태로 거르기', onchange: e => { filter = e.target.value; draw(); } }, [['', '모두'], ...T.STATUS.map(s => [s, T.STATUS_KO[s]])].map(([v, t]) => h('option', { value: v }, t)));
  const d = dialog({ title: '학습 데이터 모음', wide: true, body: h('div', null, h('p.dlg-text', null, 'AI가 틀린 곳을 고친 그림들이에요. 그림과 정답은 이 컴퓨터에만 저장돼요. 내보내기는 다음 판에서 더해져요.'), h('div.btn-row', null, sel, info), box), buttons: [{ label: '닫기', primary: true }] });
  d.el.classList.add('ts-list-dlg');
  await draw();
}
