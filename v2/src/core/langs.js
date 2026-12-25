// 말마다 대사 보관 (컷 작업실): 말풍선·글자에 원문과 번역을 말마다 따로 두고, 보는 말을 바꾸면 그 말의 대사로 바꿔 보여요.
//  - e.text는 늘 '지금 보이는 말'의 대사예요 (그리기·내보내기·글자에 맞추기는 예전 그대로 e.text만 봐요)
//  - e.tv = 지금 e.text가 어느 말인지 ('src' = 원문, 없으면 원문). e.tr = { src: 원문, ja: …, en: … } 지금 안 보이는 말들
//  - e.trf = 1: 그 말 번역이 아직 없어서 원문을 빌려 보여 주는 중 (안 고치고 떠나면 번역으로 남기지 않아요)
//  - e.trb = { 말: [넓이, 높이, 가운데 x, 가운데 y, 꼬리 끝 x, 꼬리 끝 y] }: 말풍선은 말마다 크기와 자리를 따로 기억해요 (검수 22).
//    자리는 지금 보이는 말풍선에서 떨어진 거리라서, 컷을 옮기거나 원문에서 옮기면 모든 언어가 같이 따라와요. [넓이, 높이]만 있으면 예전처럼 자리를 같이 써요.
//    다른 언어로 보며 옮기거나(moveHere) 크기·꼬리를 바꾸면(holdHidden) 그 언어 자리만 바뀌어요
//  - e.trs = { 말: 그 번역을 만들 때의 원문 }: 원문을 고친 뒤 남은 옛 번역을 알아봐요 (검수 11)
//  - 페이지 pg.lv = 보는 말 (없으면 원문). 그림 속 글자 번역 덮개는 ln = 그 말이고, 다른 말로 볼 때는 pg.trOv에 넣어 둬요
//  - 예전 작업(이런 칸이 하나도 없는 것)은 지금 대사가 원문이라 예전과 똑같이 열리고 그려져요
export const SRC = 'src';
// [코드, 화면 이름, 제미나이에 보내는 이름]
export const LANGS = [['ko', '한국어', 'Korean'], ['en', '영어', 'English'], ['ja', '일본어', 'Japanese'], ['zh-CN', '중국어 (간체)', 'Simplified Chinese'], ['zh-TW', '중국어 (번체)', 'Traditional Chinese'], ['es', '스페인어', 'Spanish']];
export const codeOf = api => (LANGS.find(l => l[2] === api || l[0] === api) || [])[0] || null;
export const nameKo = c => (c === SRC || !c ? '원문' : (LANGS.find(l => l[0] === c) || [])[1] || c);
export const isOverEl = e => e.type === 'bubble' && e.from != null;   // 그림 속 글자 번역 덮개
// 말마다 대사를 두는 요소: 말풍선·글자. 말이 정해진 번역 덮개는 그 말에서만 보여서 빼요 (예전 덮개는 보통 말풍선처럼)
export const isMine = e => !!e && (e.type === 'bubble' || e.type === 'text') && !(isOverEl(e) && e.ln);
const tvOf = e => e.tv || SRC;
export const viewOf = pages => ((pages || []).find(p => p.lv) || {}).lv || SRC;
// 원문 대사 (지금 다른 말로 보고 있어도)
export const srcText = e => (tvOf(e) !== SRC && e.tr && e.tr.src != null ? e.tr.src : e.text);
// 그 말 대사가 있는지 (원문은 늘 있어요)
export const hasLang = (e, L) => L === SRC || (tvOf(e) === L ? !(e.trf && e.text === (e.tr || {}).src) : !!(e.tr && e.tr[L] != null));   // 원문을 빌려 보여 주다가 고쳐 쓴 것도 번역으로 쳐요
export const textIn = (e, L) => (tvOf(e) === L ? e.text : e.tr && e.tr[L] != null ? e.tr[L] : srcText(e));
// 옛 번역: 번역한 뒤에 원문이 바뀌었어요 (번역할 때의 원문을 적어 둔 것만 알아요)
export const isOld = (e, L) => L !== SRC && !!(e.trs && e.trs[L] != null) && hasLang(e, L) && e.trs[L] !== srcText(e);

const tidy = e => { for (const k of ['tr', 'trb', 'trs']) if (e[k] && !Object.keys(e[k]).length) delete e[k]; };
// 말풍선의 자리 [넓이, 높이, 가운데 x, 가운데 y, 꼬리 끝 x, 꼬리 끝 y]. 반올림하지 않아서 오가도 자리가 밀리지 않아요
const placeOf = e => [e.w, e.h, e.x + e.w / 2, e.y + e.h / 2, e.tx ?? null, e.ty ?? null];
const boxOf = p => [p[2] - p[0] / 2, p[3] - p[1] / 2, p[0], p[1]];   // 자리 → 상자 [x, y, 넓이, 높이]
const putPlace = (e, p) => { e.w = p[0]; e.h = p[1]; e.x = p[2] - p[0] / 2; e.y = p[3] - p[1] / 2; if (p[4] != null && e.tx != null) { e.tx = p[4]; e.ty = p[5]; } };
// trb 한 칸(보이는 자리에서 떨어진 거리) ↔ 절대 자리
const absOf = (r, live) => (r.length < 4 ? [r[0], r[1], ...live.slice(2)] : [r[0], r[1], live[2] + r[2], live[3] + r[3], live[4] == null ? null : live[4] + (r[4] || 0), live[5] == null ? null : live[5] + (r[5] || 0)]);
const relOf = (p, live) => { const d = [p[2] - live[2], p[3] - live[3], p[4] == null || live[4] == null ? 0 : p[4] - live[4], p[5] == null || live[5] == null ? 0 : p[5] - live[5]].map(v => (Math.abs(v) < 1e-6 ? 0 : v)); return d.some(v => v) ? [p[0], p[1], ...d] : [p[0], p[1]]; };
// 보이는 자리를 p로 바꾸고, 숨은 언어들의 자리는 제자리에 두어요
function moveLive(e, p) { const trb = e.trb || {}, old = placeOf(e), A = {}; for (const k of Object.keys(trb)) A[k] = absOf(trb[k], old); putPlace(e, p); const now = placeOf(e); for (const k of Object.keys(A)) trb[k] = relOf(A[k], now); }
// 다른 언어로 보는 중에 보이는 말풍선의 크기·꼬리를 바꿀 때(글자에 맞추기·대사 고치기·손잡이·꼬리 끌기) 숨은 언어 자리는 제자리에 두어요 (검수 22).
// 바꾸기 전에 불러서 숨은 언어 자리를 절대 자리로 받아 두고, 돌려준 함수를 바꾼 뒤에 불러 새 자리에서 다시 재요. 원문으로 보거나 원문을 빌려 보여 주는 중이면 예전처럼 모든 언어가 따라와요
export function holdHidden(e) {
  if (!e || e.type !== 'bubble' || tvOf(e) === SRC || e.trf || !e.trb) return () => {};
  const trb = e.trb, old = placeOf(e), A = {}; for (const k of Object.keys(trb)) A[k] = absOf(trb[k], old);
  return () => { if (e.trb !== trb) return; const now = placeOf(e); for (const k of Object.keys(A)) if (trb[k]) trb[k] = relOf(A[k], now); };
}
export const pinHidden = (e, fn) => { const done = holdHidden(e), r = fn(); done(); return r; };
// 다른 언어로 보는 중에 말풍선만 옮기면(컷은 빼고) 그 언어 자리만 옮겨요: 원문과 다른 언어 자리는 제자리에 두어요. 컷과 함께 옮기거나 원문을 빌려 보여 주는 말풍선이면 모든 언어가 같이 옮겨져요
export function moveHere(list, dx, dy) {
  if ((!dx && !dy) || list.some(o => o.type === 'panel')) return;
  for (const e of list) if (e.type === 'bubble' && tvOf(e) !== SRC && !e.trf && e.trb) for (const k of Object.keys(e.trb)) { const r = e.trb[k]; e.trb[k] = relOf([r[0], r[1], (r[2] || 0) - dx, (r[3] || 0) - dy, (r[4] || 0) - dx, (r[5] || 0) - dy], [0, 0, 0, 0, 0, 0]); }
}

// 요소 하나를 L 말로. fit(e) = 글자에 맞춰 크기 바꾸기 (말풍선의 글자에 맞춰 크기 자동 조절이 켜졌을 때, 그 말 크기를 아직 모를 때만)
// 돌려주는 값: 바뀌지 않았으면 false, 처음 보는 번역에 맞춰 말풍선 크기를 바꿨으면 바꾸기 전 상자 [x, y, 넓이, 높이] (컷 안으로 자리 잡기에 써요), 그 밖에는 true
export function switchEl(e, L, fit) {
  const cur = tvOf(e); if (cur === L || !isMine(e)) return false;
  const bub = e.type === 'bubble', tr = e.tr || (e.tr = {}), trb = bub ? e.trb || (e.trb = {}) : null, live = bub ? placeOf(e) : null, A = {};
  if (bub) for (const k of Object.keys(trb)) A[k] = absOf(trb[k], live);   // 숨은 언어들의 자리를 절대 자리로 바꿔 두고, 다 바꾼 뒤 새 자리에서 다시 재요
  // 떠나는 말: 빌려 보여 주던 원문을 안 고쳤으면 남기지 않아요
  if (!(e.trf && e.text === tr.src)) { tr[cur] = e.text; if (bub) A[cur] = live; }
  delete e.trf; let before = null;
  if (L !== SRC && tr[L] == null) {   // 아직 번역이 없으면 원문을 빌려 보여요 (크기·자리도 원문 것)
    e.text = tr.src ?? e.text; e.trf = 1; if (bub && A.src) putPlace(e, A.src);
  } else {
    e.text = tr[L] ?? e.text; delete tr[L];
    if (bub) {
      if (A[L]) putPlace(e, A[L]);
      else {
        if (A.src) putPlace(e, A.src);   // 처음 보는 번역은 원문 자리에서 시작해요
        if (e.auto && fit) { before = [e.x, e.y, e.w, e.h]; const cx = e.x + e.w / 2, cy = e.y + e.h / 2; fit(e); e.x = cx - e.w / 2; e.y = cy - e.h / 2; }   // 꼬리는 글자에 맞추기처럼 나온 길이 그대로 (꼬리 끝도 언어마다 따로 기억해서 원문 꼬리는 그대로예요)
      }
    }
  }
  if (L === SRC) delete e.tv; else e.tv = L;
  if (bub) { const now = placeOf(e); for (const k of Object.keys(trb)) delete trb[k]; for (const k of Object.keys(A)) if (k !== L) trb[k] = relOf(A[k], now); }
  tidy(e); return before || true;
}
// 번역으로 커진 말풍선 자리 잡기 (검수 22). 바꿨으면 true: 컷 밖으로 나가거나 다른 말풍선·글자와 겹치면 그 컷 안에서 가장 가까운 덜 겹치는 자리로 옮겨요.
// 이 언어 자리만 옮겨요 (원문은 그대로). was = 커지기 전 상자: 원문에서도 컷 밖으로 나가 있거나 겹쳐 있던 것은 일부러 그런 것으로 보고 그만큼은 그대로 둬요.
// fit(e, 최대 넓이)를 주면 컷보다 넓어진 말풍선(글자에 맞춰 크기 자동 조절)은 먼저 줄을 더 바꿔 컷 넓이에 맞춰요. wasOf = 함께 커진 다른 말풍선의 커지기 전 상자
// 겹침은 대강의 모양으로 재요: 네모 말풍선·글자는 상자 그대로, 둥근 말풍선은 가로·세로 띠 두 개 (상자 모서리는 비어 있어서)
const roundish = o => o.type === 'bubble' && o.shape !== 'box' && o.shape !== 'rect';
const partsOf = (o, x = o.x, y = o.y) => (roundish(o) ? [[x, y + o.h * 0.2, x + o.w, y + o.h * 0.8], [x + o.w * 0.2, y, x + o.w * 0.8, y + o.h]] : [[x, y, x + o.w, y + o.h]]);
const meet1 = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const meet = (A, B) => A.reduce((s, a) => s + B.reduce((t, b) => t + meet1(a, b), 0), 0);
// 꼬리 끝이 다른 말풍선·글자 안에 들어가면 꼬리가 그것에 닿아 보여요
const tipOf = (o, x = o.x, y = o.y) => (o.type === 'bubble' && o.tail !== false && o.tx != null && o.ty != null ? [o.tx + x - o.x, o.ty + y - o.y] : null);
const tipHit = (pt, P) => !!pt && P.some(r => pt[0] > r[0] && pt[0] < r[2] && pt[1] > r[1] && pt[1] < r[3]);
const panelOf = (pg, e) => { const cx = e.x + e.w / 2, cy = e.y + e.h / 2; return [...pg.els].reverse().find(o => o.type === 'panel' && !o.hide && !o.rot && cx >= o.x && cx <= o.x + o.w && cy >= o.y && cy <= o.y + o.h) || null; };
const talkers = (pg, e) => pg.els.filter(o => o !== e && !o.hide && (o.type === 'bubble' || o.type === 'text') && !(e.join && o.join === e.join) && String(o.text || '').trim());
export function settle(pg, e, was, fit, wasOf = new Map()) {
  if (e.type !== 'bubble' || e.rot || e.lock || e.hide) return false;
  const pn = panelOf(pg, e); if (!pn) return false;   // 컷 밖에 놓은 말풍선은 그대로
  let changed = false; const m = Math.max(4, Math.min(pn.w, pn.h) * 0.03), W = was ? { x: was[0], y: was[1], w: was[2], h: was[3] } : null;
  const lo = [Math.min(pn.x + m, W ? W.x : Infinity), Math.min(pn.y + m, W ? W.y : Infinity)], hi = [Math.max(pn.x + pn.w - m, W ? W.x + W.w : -Infinity), Math.max(pn.y + pn.h - m, W ? W.y + W.h : -Infinity)];
  if (fit && e.auto && e.w > hi[0] - lo[0]) { const p0 = placeOf(e); fit(e, hi[0] - lo[0]); e.x = p0[2] - e.w / 2; e.y = p0[3] - e.h / 2; const p1 = placeOf(e); putPlace(e, p0); moveLive(e, p1); changed = true; }
  const old = o => { const b = wasOf.get(o); return b ? partsOf({ ...o, w: b[2], h: b[3] }, b[0], b[1]) : partsOf(o); };
  const wb = W ? partsOf({ ...e, ...W }) : null, others = talkers(pg, e).filter(o => !(wb && meet(wb, old(o)) > 0) && meet1([o.x, o.y, o.x + o.w, o.y + o.h], [pn.x, pn.y, pn.x + pn.w, pn.y + pn.h]) > 0);
  const inside = (v, a, b, len) => (len > b - a ? a + (b - a - len) / 2 : Math.min(Math.max(v, a), b - len)), at = (x, y) => [inside(x, lo[0], hi[0], e.w), inside(y, lo[1], hi[1], e.h)];
  const pen = e.w * e.h * 0.15, clash = (x, y, o) => { const E = partsOf(e, x, y), O = partsOf(o); return meet(E, O) + (tipHit(tipOf(e, x, y), O) ? pen : 0) + (tipHit(tipOf(o), E) ? pen : 0); };
  const cost = ([x, y]) => others.reduce((s, o) => s + clash(x, y, o), 0), x0 = e.x, y0 = e.y, gap = m / 2;
  const mid = o => { const b = o === e ? was : wasOf.get(o); return b ? [b[0] + b[2] / 2, b[1] + b[3] / 2] : [o.x + o.w / 2, o.y + o.h / 2]; }, me = mid(e);
  const near = ([bx, by]) => { const cand = [[bx, by]]; for (const o of others) if (clash(bx, by, o) > 0) {
    const c = mid(o), t = tipOf(o); cand.push(at(me[0] <= c[0] ? o.x - gap - e.w : o.x + o.w + gap, by), at(bx, me[1] <= c[1] ? o.y - gap - e.h : o.y + o.h + gap));
    if (tipHit(t, partsOf(e, bx, by))) cand.push(at(me[0] <= c[0] ? t[0] - gap - e.w : t[0] + gap, by), at(bx, me[1] <= c[1] ? t[1] - gap - e.h : t[1] + gap));   // 다른 말풍선의 꼬리 끝도 비켜요
  } return cand; };   // 원문에서 위에 있던 것은 위로, 아래 있던 것은 아래로 비켜서 읽는 차례를 지켜요
  const top = L => L.map(c => [c, cost(c), Math.hypot(c[0] - x0, c[1] - y0)]).sort((a, b) => a[1] - b[1] || a[2] - b[2])[0];
  let pick = top(near(at(x0, y0)));
  for (let k = 0; k < 3 && pick[1] > 0; k++) { const nx = top(near(pick[0])); if (!(nx[1] < pick[1])) break; pick = nx; }   // 한 번 비켜서 또 다른 것에 닿으면 그 자리에서 한 번 더 비켜요 (두 방향을 함께 비켜야 할 때)
  const best = pick[0];
  if (Math.abs(best[0] - x0) < 0.5 && Math.abs(best[1] - y0) < 0.5) return changed;
  const p = placeOf(e), dx = best[0] - x0, dy = best[1] - y0, clip = (v, a, b) => Math.min(Math.max(v, a), b);
  p[2] += dx; p[3] += dy; if (p[4] != null) { const inPn = p[4] >= pn.x && p[4] <= pn.x + pn.w && p[5] >= pn.y && p[5] <= pn.y + pn.h; p[4] += dx; p[5] += dy; if (inPn) { p[4] = clip(p[4], pn.x, pn.x + pn.w); p[5] = clip(p[5], pn.y, pn.y + pn.h); } }   // 꼬리도 함께 옮겨요 (컷 안에 있던 꼬리 끝은 컷 안에서)
  moveLive(e, p); return true;
}
// 커진 말풍선 여럿의 자리를 한꺼번에 잡아요: 다 바꾼 뒤에(다른 말풍선도 새 크기일 때) 위에서 아래로, 읽는 차례대로. grown = [[말풍선, 커지기 전 상자 [x, y, 넓이, 높이]]]
// 원문으로 보거나 원문을 빌려 보여 주는 말풍선, 크기·자리가 그대로인 말풍선은 빼요 (원문 자리는 그대로). 자리를 옮긴 말풍선 수
export function settleAll(pg, grown, fit) {
  const g = grown.filter(([e, was]) => e && was && pg.els.includes(e) && tvOf(e) !== SRC && !e.trf && !(was[0] === e.x && was[1] === e.y && was[2] === e.w && was[3] === e.h)), wasOf = new Map(pg.els.filter(o => o.type === 'bubble' && tvOf(o) !== SRC && !o.trf && o.trb && o.trb.src).map(o => [o, boxOf(absOf(o.trb.src, placeOf(o)))]));   // 다른 말풍선도 원문 자리를 '커지기 전'으로 봐요 (원문에서 겹쳐 있던 것만 일부러 겹친 것으로)
  for (const [e, was] of g) wasOf.set(e, was);
  return g.sort((a, b) => (a[1][1] + a[1][3] / 2) - (b[1][1] + b[1][3] / 2) || (a[1][0] + a[1][2] / 2) - (b[1][0] + b[1][2] / 2)).reduce((n, [e, was]) => n + (settle(pg, e, was, fit, wasOf) ? 1 : 0), 0);
}
// 이미 그 언어로 써 둔 말풍선의 자리 다시 잡기 (언어별 내보내기 창의 단추): 원문 자리를 커지기 전 상자로 보고 L 언어 자리만 다시 잡아요.
// 원문 자리는 그대로이고, 보던 언어로 다시 돌아와요. 자리를 옮긴 말풍선 수
export function resettle(pages, L, fit) {
  let n = 0; if (!L || L === SRC) return 0;
  for (const pg of pages || []) {
    const back = pg.lv || SRC; if (back !== L) switchPage(pg, L, fit);
    const grown = pg.els.filter(e => e.type === 'bubble' && tvOf(e) === L && !e.trf).map(e => [e, boxOf(e.trb && e.trb.src ? absOf(e.trb.src, placeOf(e)) : placeOf(e))]);
    n += settleAll(pg, grown, fit);
    if (back !== L) switchPage(pg, back, fit);
  }
  return n;
}
// 내보내기 전에 살펴볼 곳: 컷 밖으로 나간 말풍선, 서로 겹친 말풍선·글자. 이름표 모음 (원문과 견줘 새로 생긴 것만 알려요)
export function crowd(pg) {
  const out = new Set(), list = pg.els.filter(o => !o.hide && (o.type === 'bubble' || o.type === 'text') && String(o.text || '').trim());
  for (const e of list) { if (e.type !== 'bubble' || e.rot) continue; const pn = panelOf(pg, e); if (pn && (e.x < pn.x - 2 || e.y < pn.y - 2 || e.x + e.w > pn.x + pn.w + 2 || e.y + e.h > pn.y + pn.h + 2)) out.add('out:' + e.id); }
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j]; if (a.join && a.join === b.join) continue; const A = partsOf(a), B = partsOf(b), s = Math.min(a.w * a.h, b.w * b.h);
    if (s > 0 && meet(A, B) > s * 0.02) out.add('ov:' + [a.id, b.id].sort().join(':'));
    if (tipHit(tipOf(a), B)) out.add('tip:' + a.id + ':' + b.id); if (tipHit(tipOf(b), A)) out.add('tip:' + b.id + ':' + a.id);
  }
  return out;
}
// 페이지를 L 말로: 대사를 바꾸고, 말이 정해진 번역 덮개는 그 말 것만 보이게 넣고 빼요. 바뀐 요소 수
export function switchPage(pg, L, fit) {
  let n = 0; const st = pg.trOv || {}, out = [];
  pg.els.forEach((e, i) => { if (isOverEl(e) && e.ln && e.ln !== L) out.push([i, e]); });
  if (out.length) { pg.els = pg.els.filter(e => !out.some(o => o[1] === e)); for (const [at, el] of out) (st[el.ln] || (st[el.ln] = [])).push({ at, el }); n += out.length; }
  if (st[L]) { for (const { at, el } of st[L].sort((a, b) => a.at - b.at)) pg.els.splice(Math.min(at, pg.els.length), 0, el); n += st[L].length; delete st[L]; }
  if (Object.keys(st).length) pg.trOv = st; else delete pg.trOv;
  const grown = []; for (const e of pg.els) { const r = switchEl(e, L, fit); if (r) n++; if (Array.isArray(r)) grown.push([e, r]); }
  if (L !== SRC) settleAll(pg, grown, fit);
  if (L === SRC) delete pg.lv; else pg.lv = L;
  return n;
}
export const switchAll = (pages, L, fit) => pages.reduce((n, p) => n + switchPage(p, L, fit), 0);
// 번역 결과를 그 말 칸에 넣어요: 지금 그 말로 보는 요소면 보이는 대사를, 아니면 숨은 칸을 바꿔요 (그 말 크기는 다시 맞추게 비워요).
// 어느 원문에서 옮겼는지 적어 둬요. 보이는 말풍선 크기를 바꿨으면 true (부른 쪽에서 settle로 자리를 잡아요)
export function putLang(e, L, text, fit) {
  (e.trs || (e.trs = {}))[L] = srcText(e);
  if (tvOf(e) === L) { e.text = text; delete e.trf; if (fit) fit(e); return !!fit && e.type === 'bubble'; }
  (e.tr || (e.tr = {}))[L] = text; if (e.trb) { delete e.trb[L]; tidy(e); }
  return false;
}
// 원문을 고치기 바로 전: 숨은 번역마다 그 번역이 나온 원문을 적어 둬요 (예전 번역은 그때 원문을 몰라서 지금 원문으로)
const keepBasis = (e, old) => { for (const k of Object.keys(e.tr || {})) if (k !== SRC && e.tr[k] != null && !(e.trs && e.trs[k] != null)) (e.trs || (e.trs = {}))[k] = old; };
// 손으로 대사를 고치기 바로 전에 불러요 (검수 11·29): 원문을 고치면 남은 번역이 옛 번역인 줄 알아보게 하고,
// 다른 언어로 보며 고치면 그 자리에서 그 언어 번역이 돼요 (빌려 보여 주는 중 표시를 바로 꺼서 안내·번역 수·번역 지우기가 맞아요)
export function typed(e) {
  if (!isMine(e)) return; const tv = tvOf(e);
  if (tv === SRC) { keepBasis(e, e.text); return; }
  delete e.trf; (e.trs || (e.trs = {}))[tv] = srcText(e);
}
// 같은 언어로 다듬기(AI 다듬기·대사 초안): 보이는 대사를 바꿔요. 원문을 빌려 보여 주는 중이면 번역이 아니라 원문을 고쳐요 (빌려 보여 주기는 그대로). 원문을 고쳤으면 true
export function putShown(e, text) {
  if (!isMine(e)) { e.text = text; return false; }
  const tv = tvOf(e);
  if (tv !== SRC && e.trf && e.tr && e.tr.src != null) { keepBasis(e, e.tr.src); e.tr.src = text; e.text = text; return true; }
  if (tv === SRC) keepBasis(e, e.text);
  e.text = text; return false;
}
// 덮개를 L 말 칸에 넣어 두기 (다른 말로 보고 있을 때). 그 말의 예전 덮개는 새것으로
export function stashOver(pg, L, list) {
  const st = pg.trOv || {}; if (list.length) st[L] = list.map(el => ({ at: 1e9, el })); else delete st[L];
  if (Object.keys(st).length) pg.trOv = st; else delete pg.trOv;
}
export const overCount = (pg, L) => pg.els.filter(isOverEl).length + ((pg.trOv || {})[L] || []).length;
// 작업에 들어 있는 말들 (보는 말 포함, 원문 빼고): LANGS 차례로
export function langsIn(pages) {
  const s = new Set();
  for (const p of pages || []) { if (p.lv) s.add(p.lv); for (const k of Object.keys(p.trOv || {})) s.add(k); for (const e of p.els) { if (e.tv) s.add(e.tv); if (e.ln) s.add(e.ln); for (const k of Object.keys(e.tr || {})) if (k !== SRC) s.add(k); } }
  return [...s].sort((a, b) => (LANGS.findIndex(l => l[0] === a) + 1 || 99) - (LANGS.findIndex(l => l[0] === b) + 1 || 99));
}
// L 말로 번역한 대사 수(원문이 바뀐 옛 번역은 빼고) / 대사가 있는 요소 수 / 옛 번역 수
export function langCount(pages, L) {
  let n = 0, all = 0, old = 0; for (const p of pages || []) for (const e of p.els) if (isMine(e) && String(srcText(e) || '').trim()) { all++; if (hasLang(e, L)) { if (isOld(e, L)) old++; else n++; } }
  return { n, all, old };
}
// L 말 번역 지우기: 그 말 칸과 크기, 덮개를 모두 빼요. 지금 그 말로 보는 요소는 원문을 빌려 보여요
export function clearLang(pages, L, fit) {
  let n = 0;
  for (const p of pages || []) {
    if (p.trOv && p.trOv[L]) { n += p.trOv[L].length; delete p.trOv[L]; if (!Object.keys(p.trOv).length) delete p.trOv; }
    const ov = p.els.filter(e => isOverEl(e) && e.ln === L); if (ov.length) { n += ov.length; p.els = p.els.filter(e => !ov.includes(e)); }
    for (const e of p.els) {
      if (!isMine(e)) continue;
      if (e.tr && e.tr[L] != null) { delete e.tr[L]; n++; } if (e.trb && e.trb[L]) delete e.trb[L]; if (e.trs) delete e.trs[L];
      if (tvOf(e) === L && !e.trf) { n++; e.text = srcText(e); e.trf = 1; if (e.type === 'bubble' && e.trb && e.trb.src) moveLive(e, absOf(e.trb.src, placeOf(e))); else if (e.auto && fit) fit(e); }
      tidy(e);
    }
  }
  return n;
}
