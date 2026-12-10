// 영상 작업실: 서서히 바뀌는 빠르기. 장면 하나 안에서 빠르기가 처음 → 가운데 → 끝으로 곧게 이어지며 바뀌어요.
// 장면 = { …, ramp: { a(처음 배수), m(가운데 배수), b(끝 배수), k(가운데가 놓인 자리 0~1, 없으면 0.5) }, rampVol(끄기 전 클립 소리 크기) }
// 영상 클립과 움직임 장면(움짤 묶음)에 들어요. 장면 길이 = 쓰는 원본 길이 ÷ 평균 빠르기라서, 빠르기를 바꿔도 원본의 같은 구간이 끝까지 다 나와요.
// 그림 장면 여러 개(한 장씩 푼 움짤)는 장면마다의 길이를 한 번에 바꿔서 같은 느낌을 내요.
import { h, clamp } from '../ui/dom.js';
import { commit } from '../core/store.js';
import { addCmd } from '../core/cmd.js';
import { toast, dialog } from '../ui/overlay.js';

let C = null;   // video.js가 넘겨주는 것 { V, grabbing, picTargets, inRoom, seqOf … }
const MIN = 0.1, MAX = 8, kOf = r => clamp(r.k ?? 0.5, 0.02, 0.98);
export const RAMPS = [['up', '서서히 빨라지기', { a: 0.5, m: 1, b: 2 }], ['down', '서서히 느려지기', { a: 2, m: 1, b: 0.5 }], ['slowMid', '가운데만 느리게', { a: 1.5, m: 0.4, b: 1.5 }], ['fastMid', '가운데만 빠르게', { a: 0.6, m: 2.5, b: 0.6 }]];
const canRamp = x => !!(x && (x.clip || x.seq));
export const rampOn = x => !!(x && x.ramp && canRamp(x));
// p(장면 안에서 0~1) 때의 빠르기 (배수)
export function rampV(r, p) { const k = kOf(r); p = clamp(p, 0, 1); return p <= k ? r.a + (r.m - r.a) * (p / k) : r.m + (r.b - r.m) * ((p - k) / (1 - k)); }
// 처음부터 p까지 빠르기를 더한 것 (그래프 아래 넓이). 이만큼의 '장면 길이 몫'이 원본에서 지나가요
export function rampI(r, p) { const k = kOf(r); p = clamp(p, 0, 1); return p <= k ? p * (r.a + rampV(r, p)) / 2 : k * (r.a + r.m) / 2 + (p - k) * (r.m + rampV(r, p)) / 2; }
export const rampAvg = r => rampI(r, 1);   // 평균 빠르기
// p 때 원본(영상 파일·움직임)의 몇 초를 보여 줄지
export const rampSrc = (x, p) => (x.from || 0) + x.dur * (rampOn(x) ? rampI(x.ramp, p) : p);
// 장면을 얼마까지 늘릴 수 있는지: 빨라진 만큼 원본을 빨리 써요 (d = 보통 빠르기일 때의 한도)
export const rampMax = (x, d) => (rampOn(x) && (x.clip || !x.loop) ? Math.max(0.02, d / rampAvg(x.ramp)) : d);
const tidy = r => { const f = v => +clamp(+v || 1, MIN, MAX).toFixed(3), o = { a: f(r.a), m: f(r.m), b: f(r.b) }; if (r.k != null && Math.abs(r.k - 0.5) > 1e-3) o.k = +kOf(r).toFixed(4); return o; };
const flat = r => Math.abs(r.a - 1) < 1e-3 && Math.abs(r.m - 1) < 1e-3 && Math.abs(r.b - 1) < 1e-3;
// 길이가 바뀌면 움직임 점도 같은 비율로 옮겨요 (장면 안에서 같은 때에 같은 모습이 되게)
function stretch(x, d) { const f = d / x.dur; for (const q of x.keys || []) q.t = +(q.t * f).toFixed(3); x.dur = +d.toFixed(3); }
// 빠르기 넣기·바꾸기·빼기(r 없이). 쓰는 원본 구간은 그대로 두고 장면 길이를 맞춰요. 영상 클립의 소리는 빠르기를 따라가지 못해서 꺼 두고, 빼면 되돌려요
export function setRamp(x, r) {
  if (!canRamp(x)) return false;
  const src = x.dur * (rampOn(x) ? rampAvg(x.ramp) : 1), R = r && !flat(tidy(r)) ? tidy(r) : null;
  if (R) { x.ramp = R; if (x.clip && x.rampVol == null) { x.rampVol = x.vol ?? 1; x.vol = 0; } }
  else { delete x.ramp; if (x.rampVol != null) { if (x.rampVol === 1) delete x.vol; else x.vol = x.rampVol; delete x.rampVol; } }
  stretch(x, clamp(src / (R ? rampAvg(R) : 1), 0.02, 36000)); return true;
}
// 장면을 d1초에서 나눌 때: 두 조각이 이어서 틀면 나누기 전과 똑같이 나오게 빠르기 그래프와 원본 자리를 나눠 가져요 (x.dur은 아직 나누기 전 길이)
export function rampSplit(x, y, d1) {
  if (!rampOn(x)) return; const r = x.ramp, k = kOf(r), p = clamp(d1 / x.dur, 0, 1), v = rampV(r, p);
  y.from = +((x.from || 0) + x.dur * rampI(r, p)).toFixed(3);
  if (x.seq && x.loop) { const L = Array.isArray(x.sd) ? x.sd.reduce((a, d) => a + d, 0) : x.seq.length * (x.sd || 0.1); if (L > 0 && y.from >= L) y.from = +(y.from % L).toFixed(3); }
  if (p <= k) { x.ramp = tidy({ a: r.a, m: (r.a + v) / 2, b: v }); y.ramp = tidy({ a: v, m: r.m, b: r.b, k: (k - p) / (1 - p) }); }
  else { x.ramp = tidy({ a: r.a, m: r.m, b: v, k: k / p }); y.ramp = tidy({ a: v, m: (v + r.b) / 2, b: r.b }); }
}
// 그림 장면 여러 개(한 장씩 푼 움짤 등)에 한 번에: 차례대로 이어 틀 때 r처럼 빨라지고 느려지게 장면마다의 길이를 바꿔요. 전체 길이 = 원래 길이 ÷ 평균 빠르기
export function rampMany(L, r) {
  r = tidy(r); const T = L.reduce((a, x) => a + x.dur, 0), avg = rampAvg(r); if (!L.length || !(T > 0)) return 0;
  const inv = u => { let lo = 0, hi = 1; for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (rampI(r, mid) / avg < u) lo = mid; else hi = mid; } return (lo + hi) / 2; };   // 원본의 u(0~1)가 나오는 때
  let acc = 0, p0 = 0; for (const x of L) { acc += x.dur; const p1 = acc >= T - 1e-9 ? 1 : inv(acc / T); stretch(x, Math.max(0.02, T / avg * (p1 - p0))); p0 = p1; }
  return L.length;
}
// 미리 보기에서 빠르기가 바뀌는 클립: 그 순간의 빠르기로 틀고, 어긋나면 맞춰요 (video.js의 clipFrame과 같은 일)
export function rampFrame(x, p, o, n) {
  const v = o.el, at = clamp(rampSrc(x, p), 0, Math.max(0, (v.duration || 1e9) - 0.02)), sp = clamp(rampV(x.ramp, p), 0.07, 15), V = C && C.V; o.used = n;
  if (!C || C.grabbing()) return v;
  if (V.playing && V.rate === 1 && p < 1) { if (Math.abs(v.playbackRate - sp) > 0.02) v.playbackRate = sp; if (v.paused) { v.currentTime = at; v.play().catch(() => {}); } else if (Math.abs(v.currentTime - at) > 0.3 * Math.max(1, sp)) v.currentTime = at; }
  else { if (!v.paused) v.pause(); if (!v.seeking && Math.abs(v.currentTime - at) > 0.02) v.currentTime = at; }
  return v;
}
const same = (r, q) => !!r && Math.abs(r.a - q.a) < 1e-3 && Math.abs(r.m - q.m) < 1e-3 && Math.abs(r.b - q.b) < 1e-3 && Math.abs(kOf(r) - kOf(q)) < 1e-3;
const nameOfRamp = r => (!r ? '' : (RAMPS.find(([, , q]) => same(r, q)) || ['own'])[0]);
// 빠르기 그래프 (가로 = 장면의 처음~끝, 세로 = 빠르기. 점선이 보통 빠르기)
function graph(r) {
  const W = 232, H = 46, c = h('canvas.vid-ramp', { width: W, height: H, role: 'img', 'aria-label': '빠르기 그래프', title: '왼쪽이 장면의 처음, 오른쪽이 끝이에요. 위로 갈수록 빨라요. 점선이 보통 빠르기예요.' }), g = c.getContext('2d'), css = getComputedStyle(document.documentElement);
  const top = Math.max(2, r.a, r.m, r.b) * 1.1, Y = v => H - 3 - v / top * (H - 6);
  g.strokeStyle = css.getPropertyValue('--faint') || '#888'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(0, Y(1)); g.lineTo(W, Y(1)); g.stroke(); g.setLineDash([]);
  g.strokeStyle = css.getPropertyValue('--potato') || '#e0a030'; g.lineWidth = 2; g.beginPath(); g.moveTo(1, Y(r.a)); g.lineTo(kOf(r) * W, Y(r.m)); g.lineTo(W - 1, Y(r.b)); g.stroke();
  return c;
}
const apply = (L, r, label) => { L.forEach(x => setRamp(x, r)); commit(label); };
// 오른쪽 칸: 영상·움직임 장면이면 빠르기 그래프, 그림 장면 여러 개면 한 번에 길이 바꾸기. U = video.js의 칸 만드는 도구
export function speedRows(U, s, one, many) {
  const R = many.filter(canRamp), stills = many.filter(x => !canRamp(x));
  if (!R.length) return many.length > 2 && stills.length === many.length ? [h('h3.sec', null, '서서히 바뀌는 빠르기'), h('div.btn-row', null, RAMPS.map(([, n, r]) => U.btn(n, () => { rampMany(many, r); commit('서서히 바뀌는 빠르기'); }, `고른 장면 ${many.length}개를 이어 틀 때 '${n}'가 되게 장면마다 길이를 바꿔요. 전체 길이도 그만큼 달라져요. 되돌리기(Ctrl+Z)로 돌려요.`))),
    h('p.panel-note', null, '움짤처럼 한 장씩 이어지는 장면을 골라 누르면 점점 빨라지거나 느려져요.')] : [];
  const x0 = R[0], r = x0.ramp || null, cur = nameOfRamp(r), put = (k, v) => apply(R, { ...(r || { a: 1, m: 1, b: 1 }), [k]: clamp(v, MIN * 100, MAX * 100) / 100 }, '서서히 바뀌는 빠르기');
  return [h('h3.sec', null, '서서히 바뀌는 빠르기'),
    U.pickOne('빠르기 모양', cur, [['', '일정하게 (보통)'], ...RAMPS.map(([v, n]) => [v, n]), ...(cur === 'own' ? [['own', '직접 정한 빠르기']] : [])], v => { const P = RAMPS.find(q => q[0] === v); apply(R, P ? P[2] : null, P ? '빠르기: ' + P[1] : '빠르기 일정하게'); }),
    h('div.field-row.k3', null, U.num('처음', Math.round((r ? r.a : 1) * 100), 10, MIN * 100, v => put('a', v), '%', '처음 빠르기'), U.num('가운데', Math.round((r ? r.m : 1) * 100), 10, MIN * 100, v => put('m', v), '%', '가운데 빠르기'), U.num('끝', Math.round((r ? r.b : 1) * 100), 10, MIN * 100, v => put('b', v), '%', '끝 빠르기')),
    r ? graph(r) : null,
    h('p.panel-note', null, r ? `100%가 보통 빠르기예요. 지금 평균 ${Math.round(rampAvg(r) * 100)}%라서 장면 길이가 ${x0.dur.toFixed(2)}초로 맞춰졌어요.${x0.clip ? ' 빠르기가 바뀌는 동안은 영상 소리가 맞지 않아서 꺼 뒀어요. 일정하게로 돌리면 소리도 돌아와요.' : ''}` : '장면 안에서 빠르기가 서서히 바뀌어요. 모양을 고르거나 처음·가운데·끝 빠르기를 적어 주세요. 장면 길이는 빠르기에 맞춰 저절로 바뀌어요.')];
}
// 명령 찾기·오른쪽 단추 메뉴에서: 모양을 골라 넣는 창
function rampDialog() {
  const L = C.picTargets(), R = L.filter(canRamp), many = !R.length && L.length > 2; if (!R.length && !many) return;
  const d = dialog({ title: '서서히 바뀌는 빠르기', body: h('div', null, h('p.dlg-text', null, many ? `고른 장면 ${L.length}개를 이어 틀 때 점점 빨라지거나 느려지게 장면마다 길이를 바꿔요.` : '장면 안에서 빠르기가 서서히 바뀌어요. 장면 길이는 빠르기에 맞춰 저절로 바뀌어요.'),
    h('div.btn-row', { style: 'margin:10px 0;flex-wrap:wrap' }, RAMPS.map(([, n, r]) => h('button.btn.small', { onclick: () => { d.close(); if (many) { rampMany(L, r); commit('서서히 바뀌는 빠르기'); } else apply(R, r, '빠르기: ' + n); } }, n)),
      many ? null : h('button.btn.small', { disabled: !R.some(rampOn), onclick: () => { d.close(); apply(R, null, '빠르기 일정하게'); } }, '일정하게 (없애기)'))), buttons: [{ label: '닫기' }] });
}
export function speedInit(ctx) {
  C = ctx; const tg = () => (C.inRoom() && C.seqOf() ? C.picTargets() : []);
  addCmd({ id: 'video.ramp', title: '서서히 바뀌는 빠르기… (점점 빠르게·느리게)', menu: null, group: 'batch', words: '속도 램프 스피드 ramp 슬로모션 점점 빨라지기 느려지기 가운데만 배속 곡선', enabled: () => { const L = tg(); return L.some(canRamp) || L.length > 2; }, run: rampDialog });
  addCmd({ id: 'video.rampOff', title: '빠르기 일정하게 (서서히 바뀌는 빠르기 없애기)', menu: null, group: 'batch', words: '속도 램프 없애기 보통 빠르기 원래대로', enabled: () => tg().some(rampOn), run: () => { apply(tg().filter(rampOn), null, '빠르기 일정하게'); toast('빠르기를 일정하게 돌렸어요.'); } });
}
