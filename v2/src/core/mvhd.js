import { curve } from './mvcurve.js';
// 6차: 1080p 원본에서 장면 단위로 잰 고급 글자 연출. 모든 값은 24 Hz 프레임 기준이며 docs/mv-hd-notes.md에 출처가 있다.
// 이 파일의 연출은 글자 하나하나의 그림(glyph)과 도형(띠·칩·별·고리·× 표)을 함께 그린다.

const TAU = Math.PI * 2, deg = Math.PI / 180;
const bound = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = t => { t = bound(t); return t * t * (3 - 2 * t); };
function hash(x, y) { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); }
// Measured keys, linear between samples (the captures mostly change every 2 frames).
export const line = curve;
const steps = (vals, every = 2) => vals.map((v, i) => [i * every, v]);
// After the measured part ends, keep a very slow creep so nothing freezes (the captures still move 1–3 px per step at the cut).
const creep = (f, from, per = 1) => Math.max(0, f - from) * per / (1 + Math.max(0, f - from) / 90);

export const HD = [
  ['counter','05 · 위아래로 엇갈려 눌려 들기',18,'text','글자가 번갈아 위·아래에서 세로로 늘어난 채 들어와 눌리듯 자리를 잡아요. 큰 글자 두세 개에 잘 어울려요.','a'],
  ['cross','05 · 곱하기 짝',16,'text','같은 글자를 양쪽에 두고, 가운데 + 표가 돌아 × 가 되는 동안 두 묶음이 위아래에서 한 줄로 모여요.','a'],
  ['chips','05 · 색 칩 타자',24,'text','글자마다 색 칩이 붙어 위에서 툭 떨어지듯 한 글자씩 놓여요. 칩 높이와 줄이 조금씩 어긋나요.','apo'],
  ['boxstar','05 · 상자에서 별로',44,'text','검은 상자 속 큰 글자가, 상자가 돌며 네 꼭지 별로 바뀌는 순간 작은 글자로 넓게 펼쳐져요.','ap'],
  ['typebar','05 · 띠를 늘이며 타자',24,'text','네모난 띠가 오른쪽으로 늘어나는 만큼 글자가 드러나요.','ap'],
  ['tag','05 · 띠 붙이기',14,'text','글자 위에 띠가 반쯤 붙었다가 바로 끝까지 펴지고, 띠 안에 글자가 비쳐요. 큰 글자 위에 작은 글자로 겹쳐 쓰세요.','ap'],
  ['mirror','05 · 거꾸로 비친 두 줄',40,'text','줄 아래에 거꾸로 뒤집힌 같은 줄이 생기고, 두 줄이 서로 반대쪽에서 미끄러져 가운데로 모여요.','a'],
  ['shift','05 · 빛나며 찍히고 어긋나기',12,'text','한 프레임에 한 글자씩 빛나며 찍히고, 끝나기 직전 글자들이 번갈아 위아래로 확 어긋나요.','a'],
  ['ring','05 · 동그라미로 짚기',24,'text','글자가 잠깐 겹쳐 흔들리며 나타나고, 둘레의 동그라미가 커지면서 옅어져요.','a'],
  ['nibble','05 · 하나씩 비쳐 들고 갉아먹히듯 사라지기',16,'text','글자가 제각각 옅게 비쳐 나타나고, 끝날 때 가로 조각이 빠지면서 사라져요.','a'],
  ['lead','05 · 큰 첫 글자와 늘어나는 작은 줄',22,'text','첫 글자는 크게, 나머지는 그 아래 작은 세로 줄로 놓여 줄이 아래로 늘어나요. 큰 글자는 옆으로 조금 비켜나요.','a'],
  ['framestack','05 · 틀 쌓기',22,'text','같은 글자를 가는 틀에 담아 두 칸으로 쌓고, 아래 칸이 내려가며 사이에 작은 × 가 생겨요.','a'],
  ['snap','05 · 비스듬히 붙기',8,'text','비스듬히 놓인 글자들이 잔상을 남기며 멀리서 한 번에 붙어요. 두세 글자에 잘 어울려요.','a'],
  ['underline','05 · 선을 그으며 쓰기',40,'text','밑줄이 왼쪽부터 그어지는 동안 윗줄 글자가 하나씩 써지고, 둘째 줄은 들여 써져요. 두 줄로 쓰면 원본과 같아요.','a'],
  ['bend','05 · 휘었다 펴지기',6,'text','줄이 활처럼 휜 채 나타나 곧게 펴지고, 끝나기 직전엔 반대로 휘며 무너져요. 세로 쓰기에 잘 어울려요.','a'],
  ['halo','05 · 둘레에 흩뿌리기',30,'text','글자들이 가운데를 둘러싸고 바깥을 향해 하나씩 흩뿌려져요. 인물 머리 둘레에 쓰세요.','a'],
  ['breathe','05 · 모였다 벌어지기',14,'text','넓게 벌어진 글자들이 확 모였다가 다시 천천히 벌어져요.','a'],
];
export const hdIds = new Set(HD.map(r => r[0]));
const hdMap = new Map(HD.map(r => [r[0], r]));

// ---------- measured channels ----------
// counter — clip 2 f418–430, two glyphs about 680 px tall. Offsets in glyph heights, stretch as height ratio.
export const counterTop = f => line(steps([-.30, -.19, -.11, -.065, -.035, -.018, -.0095, -.004, 0]), f);
export const counterBottom = f => line(steps([.266, .141, .082, .05, .029, .015, .008, .003, 0]), f);
export const counterStretch = f => line(steps([1.12, 1.10, 1.06, 1.035, 1.018, 1.008, 1.003, 1]), f);
// cross — clip 2 f432–446. Pair height 489,416,391,373,364,362; centres 212 px off and closing; + turns to ×.
export const crossLeft = f => line(steps([1, .396, .236, .141, .075, .038, .014, 0]), f);
export const crossStagger = f => line(steps([1, .425, .228, .087, .016, 0]), f);
export const crossAngle = f => line(steps([0, 27, 34.5, 38.2, 41.4, 43.2, 45]), f);
// chips — clip 2 f470–499. Drop in chip heights: 95,41,19,8,2 px of a 150 px chip, then the line creeps upward.
export const chipDrop = t => line(steps([-.63, -.27, -.12, -.053, -.013, 0]), t);
export const chipOnset = j => 2 * j;
// star — clip 2 f670–716. Box 393→614 px wide, then (from f22) a quarter turn to 45° and concave sides.
export const starBox = f => line(steps([.64, .773, .88, 1]), f) + creep(f, 6, .0008);
// From f692 the box tilts with its big text; at f694 it starts bending into a star (solidity 1 → .51) that is upright by f704,
// stretching sideways and then upward on the way (bounding box 747×695, 746×758, 728×815, 803×777 …).
export const starTurn = t => line(steps([0, 6.4, 18.7, 30, 38, 43, 45]), t);
export const starBend = t => line(steps([0, 0, .12, .3, .4, .45, .47, .48]), t);
export const starStretch = t => line(steps([1, 1.07, 1, .9, 1.03, 1.06, 1.055, 1.05]), t);
export const STAR_AT = 22;
// typebar — clip 2 f308–328. Bar width 54,140,246,344,432,507,564,614,650,686,704 px (2-frame steps).
const BAR = [54, 140, 246, 344, 432, 507, 564, 614, 650, 686, 704].map(v => v / 704);
export const barWidth = u => line(BAR.map((v, i) => [i / (BAR.length - 1), v]), u);
// tag — clip 2 f638–650. Half the bar first, the whole bar one step later; its width keeps creeping 120→142 px.
// The bar is full length from the start: a hairline first (f636–637), then it opens sideways and keeps widening a little.
export const tagWidth = f => line(steps([.03, .845, .9, .937, .965, .979, .993, 1]), f);
// mirror — clip 1 f224–262, every frame. Row centre offset and letter pitch, both in final pitches.
export const mirrorSlide = f => line([[0,1.05],[1,.744],[2,.644],[3,.572],[4,.511],[5,.465],[6,.421],[7,.386],[8,.353],[9,.322],[10,.3],[12,.256],[14,.22],[16,.19],[18,.164],[20,.142],[22,.135],[26,.088],[30,.052],[34,.026],[38,.008],[40,0]], f) - creep(f, 40, .0012);
export const mirrorPitch = f => line([[0,1.29],[1,1.2],[2,1.175],[3,1.159],[4,1.14],[6,1.117],[10,1.085],[16,1.056],[22,1.038],[30,1.024],[38,1.01],[40,1]], f);
export const mirrorExit = left => line([[0,.9],[1,.967],[2,.983],[3,.994],[4,1]], left);
// shift — clip 1 f522–532. One letter per frame with a glow that dies fast; just before the cut the letters split up and down.
export const shiftGlow = t => line([[0,1],[1,.3],[2,.17],[3,.1],[4,.05],[6,0]], t);
export const shiftSplit = left => line([[0,.52],[1,.18],[2,.10],[3,.064],[4,.036],[5,.02],[6,.01],[8,0]], left);
// ring — clip 2 f126–147. Radius in starting radii, stroke in em, alpha.
export const ringRadius = f => line([[0,1],[2,1.07],[4,1.15],[6,1.23],[8,1.31],[10,1.37],[12,1.43],[14,1.49],[16,1.55],[20,1.6]], f) + creep(f, 20, .004);
export const ringAlpha = f => line([[0,1],[2,.85],[4,.7],[8,.5],[14,.35],[20,.27],[40,.12]], f);
export const ringStroke = f => line([[0,.055],[4,.035],[10,.022],[20,.014]], f);
// nibble — clip 2 f246–286. Letters fade in over 3 frames at scattered times in 14 frames; the last 16 frames eat them in slices.
export const nibbleIn = (i, n) => Math.floor(hash(i + 1, n + 7) * 12);
export const nibbleFade = t => line([[0,.35],[1,.7],[2,1]], t);

// lead / framestack — clip 2 f448–468. Small column 426 → 567 px long, big glyph 70 px aside, lower frame 155 px up at first.
export const leadK = f => line(steps([1, .64, .46, .33, .23, .17, .11, .07, .03, .014, 0]), f);
export const columnK = f => line(steps([1, .65, .47, .34, .26, .19, .13, .09, .06, .035, .02, 0]), f);
export const stackK = f => line(steps([1, .46, .33, .24, .17, .12, .08, .05, .03, .013, 0]), f);
// snap — clip 2 f518–527: pair 345 px apart, 193 one step later, settling at 186.
export const snapPitch = f => line(steps([1.85, 1.04, .985, 1]), f);
// underline — clip 1 f433–470, every frame. Line length as a share of its final length.
export const underLength = f => line([[0,.124],[1,.183],[2,.253],[3,.329],[4,.404],[5,.472],[6,.533],[7,.587],[8,.634],[9,.677],[10,.712],[11,.746],[12,.774],[13,.801],[14,.824],[15,.846],[16,.864],[17,.881],[18,.898],[19,.911],[20,.923],[24,.962],[28,.98],[32,.991],[38,1]], f);
export const underSlide = t => line(steps([.3, .12, .05, .02, 0]), t);
// bend — clip 1 f553–558. Bottom of a column about .8 em aside on its first frame, straight two frames later.
export const bendIn = f => line([[0,1],[1,.14],[2,.03],[4,0]], f);
export const bendOut = left => line([[0,1],[1,.4],[2,.17],[3,.06],[5,0]], left);
// halo — clip 2 f206–236: glyphs turned to face outward, about one new glyph every 1.4 frames.
export const haloIn = t => line([[0,.35],[1,1],[2,.6],[3,1]], t);
// breathe — clip 2 f376–388: pitch 437,316,272,257,264,283,316 px.
export const breathePitch = f => line(steps([1.6, 1.16, 1, .94, .97, 1.04, 1.16]), f) + (f > 12 ? .006 * Math.pow(f - 12, .7) : 0);
const haloCount = n => Math.max(n, 14);

export function hdLength(id, n) {
  if (id === 'halo') return Math.ceil(haloCount(n) * 1.4) + 4;
  if (id === 'underline') return Math.max(40, 15 + 2.3 * n);
  if (id === 'chips') return chipOnset(Math.max(0, n - 1)) + 12;
  if (id === 'shift') return Math.max(4, n) + 6;
  if (id === 'typebar') return Math.max(10, 3 * n) + 2;
  return hdMap.get(id)?.[2] ?? 0;
}

// The area these cues cover differs from the plain text, so the selection box follows.
export function hdBox(geo, cue) {
  const { id } = cue, res = { ...geo };
  if (id === 'chips') res.hw *= 1.25;
  else if (id === 'halo') { const r = Math.max(geo.hw, geo.hh * 4) + geo.hh * 3; res.hw = r; res.hh = r * .65; }
  else if (id === 'framestack') { res.hh = geo.hh * 2.6; res.cy += geo.hh * 1.2; res.hw *= 1.15; }
  else if (id === 'lead') { res.hh *= 2.5; res.hw *= .9; }
  else if (id === 'underline') { res.hw *= 2.4; }
  else if (id === 'counter') { res.hw *= 1.9; res.hh *= 1.3; }
  else if (id === 'typebar') res.hw = res.hw * 1.9 + geo.hh * .6;
  else if (id === 'cross') { res.hw = geo.hw * 2 + geo.hh * 2; res.hh = geo.hh * 2; }
  else if (id === 'mirror') { res.hh = geo.hh * 3.3; res.cy += geo.hh * 2.3; res.hw *= 2.6; }
  else if (id === 'boxstar') { const s = Math.max(geo.hw, geo.hh) * 1.35; res.hw = res.hh = s; }
  else if (id === 'tag') { res.hw = Math.max(res.hw * 1.7, res.hh * 2.3); res.hh *= 1.7; }
  else if (id === 'ring') { res.hw += geo.hh * 2; res.hh *= 3; }
  return res;
}

// A glyph picture recoloured once and kept.
let cut = null;
const tints = new WeakMap();
function tinted(src, color) {
  let m = tints.get(src); if (!m) { m = new Map(); tints.set(src, m); }
  let c = m.get(color);
  if (!c) {
    c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const g = c.getContext('2d'); g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
    m.set(color, c);
  }
  return c;
}
const lightOf = hex => { const n = parseInt(String(hex || '#ffffff').slice(1), 16); return (n >> 16) * .299 + ((n >> 8) & 255) * .587 + (n & 255) * .114; };

function starPath(g, S, m, turn) {
  const tip = mix(.7071, .65, m) * S, c = mix(.5, .08, m) * S;
  g.beginPath();
  for (let s = 0; s < 4; s++) {
    const a0 = s * Math.PI / 2 + Math.PI / 4 + turn, a1 = a0 + Math.PI / 2, am = (a0 + a1) / 2;
    const P0 = [tip * Math.cos(a0), tip * Math.sin(a0)], P1 = [tip * Math.cos(a1), tip * Math.sin(a1)];
    const Q = [2 * c * Math.cos(am) - (P0[0] + P1[0]) / 2, 2 * c * Math.sin(am) - (P0[1] + P1[1]) / 2];
    if (!s) g.moveTo(P0[0], P0[1]);
    g.quadraticCurveTo(Q[0], Q[1], P1[0], P1[1]);
  }
  g.closePath();
}

// ctx: { o, em, getGlyphs, color, paper, paperSet, accent, order, left }
export function drawHd(g, cue, ctx) {
  const { id, f, amount: A } = cue, { em } = ctx;
  const glyphs = ctx.getGlyphs(), list = glyphs.list, k = em / 160, n = list.length;
  if (!n) return;
  const X = q => (q.x - glyphs.W / 2) * k, Y = q => (q.y - glyphs.H / 2) * k;
  const put = (q, c = q.c, dx = 0, dy = 0) => g.drawImage(c, -c.width * k / 2 + dx, -c.height * k / 2 + dy, c.width * k, c.height * k);
  const left = ctx.left ?? 1e9, W = glyphs.W * k, H = glyphs.H * k;
  const at = (q, dx, dy, fn) => { g.save(); g.translate(X(q) + dx, Y(q) + dy); fn(); g.restore(); };

  if (id === 'counter') {
    list.forEach((q, i) => {
      const up = i % 2 === 0, dy = (up ? counterTop(f) : counterBottom(f)) * em * 1.05 * A, s = 1 + (counterStretch(f) - 1) * A;
      const wide = n <= 3 ? X(q) * .9 : 0;   // two or three big letters stand far apart in the capture (1.9 em)
      at(q, wide, dy + (up ? -1 : 1) * creep(f, 16, .0015) * em, () => { g.scale(1, s); put(q); });
    });
    return;
  }
  if (id === 'cross') {
    const st = crossStagger(f), pitch = em * .95 * Math.min(1, 2 / Math.max(1, n - 1));
    const copyW = W, gap = H * .95 + em * .4, cx = copyW / 2 + gap, slide = crossLeft(f) * H * 1.2 * A;
    for (const side of [-1, 1]) {
      list.forEach((q, i) => {
        const lift = -(i - (n - 1) / 2) * pitch * (1 + .7 * st * A);
        at(q, side * cx, -side * slide + lift + side * creep(f, 14, .002) * em, () => put(q));
      });
    }
    // Cross: arms 1.78 × the pair height, turning from + to ×.
    const L = Math.max(H, pitch * (n - 1) + H) * .89 * (1 + .0009 * Math.pow(Math.max(0, f - 12), .8)), ang = crossAngle(f) * A * deg;
    g.save(); g.rotate(ang); g.strokeStyle = ctx.color; g.lineWidth = Math.max(1.2, em * .03); g.lineCap = 'butt';
    g.beginPath(); g.moveTo(-L, 0); g.lineTo(L, 0); g.moveTo(0, -L); g.lineTo(0, L); g.stroke(); g.restore();
    return;
  }
  if (id === 'chips') {
    const paper = ctx.paperSet ? ctx.paper : '#b0186a';
    list.forEach((q, i) => {
      const j = n > 1 ? rankLocal(i, n, ctx.order) : 0, t = f - chipOnset(j); if (t < 0) return;
      const hj = em * (1.02 + .2 * hash(i + 3, 11)), wj = Math.max(q.w * k, em * .55) + em * .2, base = (hash(i + 5, 2) - .5) * .24 * em;
      const dy = chipDrop(t) * hj * A + base - creep(t, 10, .0075) * em * (1 - .35 * j / Math.max(1, n));
      const apart = (i - (n - 1) / 2) * em * .22;   // the captured chips keep small gaps between them
      at(q, apart, dy, () => { g.fillStyle = paper; g.fillRect(-wj / 2, -hj / 2, wj, hj); put(q); });
    });
    return;
  }
  if (id === 'boxstar') {
    const paper = ctx.paperSet ? ctx.paper : '#0b0a0f', S = Math.max(W, H) * 1.25 + em * .4, t = f - STAR_AT;
    const box = S * starBox(f), turn = (t < 0 ? 0 : starTurn(t)) * A * deg, star = t >= 2;
    g.save();
    if (star) { const r = 1 + (starStretch(t) - 1) * A; g.scale(Math.sqrt(r), 1 / Math.sqrt(r)); }
    g.rotate(turn); g.fillStyle = paper;
    if (!star) { g.beginPath(); g.rect(-box / 2, -box / 2, box, box); }
    else starPath(g, box, starBend(t) * A, 0);
    g.fill();
    if (!star) {   // big text first, turning with its box
      const z = Math.min(2.4, Math.max(1, box * .72 / Math.max(W, H)));
      g.beginPath(); g.rect(-box / 2, -box / 2, box, box); g.clip(); g.scale(z, z); list.forEach(q => at(q, 0, 0, () => put(q)));
    }
    g.restore();
    if (star) {    // then the full text, small, level and widely spaced
      const sp = 1.9, z = Math.min(1, box * .62 / Math.max(1, W * sp));
      g.save(); g.scale(z, z); list.forEach(q => at(q, X(q) * (sp - 1), 0, () => put(q))); g.restore();
    }
    return;
  }
  if (id === 'typebar' || id === 'tag') {
    const vertical = ctx.o.mvFlow === 'vertical';
    if (id === 'typebar') {
      const tr = 1.9, paper = ctx.paperSet ? ctx.paper : '#0b0a0f', pad = em * .35, bh = H + em * .5, full = W * tr + 2 * pad;   // capture: letters spaced about two glyphs apart
      const dur = Math.max(10, 3 * n), u = bound(f / dur), bw = Math.max(bh * .9, full * barWidth(u)) + creep(f, dur, .002) * em;
      g.save(); g.fillStyle = paper; g.fillRect(-full / 2, -bh / 2, bw, bh); g.beginPath(); g.rect(-full / 2, -bh / 2, bw - pad * .5, bh); g.clip();
      list.forEach(q => { if (X(q) * tr + q.w * k / 2 <= -full / 2 + bw - pad * .4 || u >= 1) at(q, X(q) * (tr - 1), 0, () => put(q)); });
      g.restore();
      return;
    }
    // The letters are cut out of the bar, so whatever is behind shows through them.
    const paper = ctx.paperSet ? ctx.paper : '#ffffff';
    // capture: bar 2.8 glyphs thick and about twice as long as the words in it
    const along = (vertical ? H : W) * 1.7 + em * 1.6, across = em * 2.3 * tagWidth(f) * mix(1, 1.04, bound(f / 200));
    const bw = vertical ? across : along, bh = vertical ? along : across, T = g.getTransform(), sc = Math.max(.05, Math.hypot(T.a, T.b));
    const cw = Math.max(1, Math.ceil(bw * sc)), ch = Math.max(1, Math.ceil(bh * sc));
    if (!cut || cut.width < cw || cut.height < ch) { cut = document.createElement('canvas'); cut.width = Math.max(cw, cut?.width || 0); cut.height = Math.max(ch, cut?.height || 0); }
    const c = cut.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cut.width, cut.height);
    c.fillStyle = paper; c.fillRect(0, 0, cw, ch); c.globalCompositeOperation = 'destination-out';
    c.setTransform(sc, 0, 0, sc, cw / 2, ch / 2);
    for (const q of list) c.drawImage(q.c, X(q) - q.c.width * k / 2, Y(q) - q.c.height * k / 2, q.c.width * k, q.c.height * k);
    c.globalCompositeOperation = 'source-over'; c.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(cut, 0, 0, cw, ch, -bw / 2, -bh / 2, bw, bh);
    return;
  }
  if (id === 'mirror') {
    const track = 2.2, pitchK = track * mirrorPitch(f) * (left < 4 ? mirrorExit(left) : 1), slide = mirrorSlide(f) * A * track, gapY = em * 2.4;   // capture: pitch 3.6 glyphs, rows 2.5 glyphs apart
    const pitch = n > 1 ? W / n : em;
    for (const side of [1, -1]) {
      g.save();
      if (side < 0) { g.translate(0, gapY); g.rotate(Math.PI); }   // the lower row is the same line turned upside down
      g.translate(slide * pitch * 1.05, 0);
      list.forEach(q => {
        const x = X(q) * (track + (pitchK - track) * A);
        if (f < 2) at(q, x - X(q) + pitch * .35 * (2 - f) / 2, 0, () => { g.globalAlpha *= .25; put(q); });   // smear of the first frame
        at(q, x - X(q), 0, () => put(q));
      });
      g.restore();
    }
    return;
  }
  if (id === 'shift') {
    list.forEach((q, i) => {
      const t = f - i; if (t < 0) return;
      const sign = i % 2 ? -1 : 1, d = sign * (shiftSplit(left) * A * em + (f - n) * .0009 * em * (f > n ? 1 : 0));
      at(q, 0, d, () => {
        const glow = .25 + shiftGlow(t) * 1.4;
        g.save(); g.shadowColor = ctx.color; g.shadowBlur = em * .45 * glow; g.globalAlpha *= bound(.5 + glow * .5); put(q); g.restore();
        put(q);
      });
    });
    return;
  }
  if (id === 'ring') {
    // The ring marks the last letter, the way the capture marks the newest glyph.
    const key = list[n - 1];
    if (f < 3) at(key, em * .09 * (3 - f) / 3, 0, () => { g.globalAlpha *= .45; put(key); });
    list.forEach(q => at(q, 0, 0, () => put(q)));
    const r0 = em * 2.2, r = r0 * (1 + (ringRadius(f) - 1) * A), a = ringAlpha(f), lw = Math.max(1, em * ringStroke(f));
    g.save(); g.translate(X(key), Y(key)); g.lineWidth = lw;
    for (const [dx, col, al] of [[-lw * .8, '#ff3b6b', .55], [lw * .8, '#3bd8ff', .55], [0, ctx.color, 1]]) {
      g.globalAlpha = a * al; g.strokeStyle = col; g.beginPath(); g.arc(dx, 0, r, 0, TAU); g.stroke();
    }
    g.restore();
    return;
  }
  if (id === 'lead') {
    const Z = 1.9, z = .72, big = list[0], rest = list.slice(1), colLen = rest.length;
    const pitch = em * z * 1.5 * (1 - .25 * columnK(f) * A), bx = -em * .2 + leadK(f) * em * Z * .28 * A;
    const top = -em * colLen * z * .75;   // keep the whole thing near the layer's centre
    at(big, -X(big) + bx, -Y(big) + top, () => { g.scale(Z, Z); put(big); });
    rest.forEach((q, i) => at(q, -X(q) - em * Z * .3, -Y(q) + top + em * Z * .4 + pitch * (i + .5), () => { g.scale(z, z); put(q); }));
    return;
  }
  if (id === 'framestack') {
    const pad = em * .18, cw = W + pad * 2, chh = H * .8 + pad * 2, gap = em * .9, lw = Math.max(1, em * .025);
    const yB = chh + gap - em * 1.8 * stackK(f) * A;
    for (const y0 of [0, yB]) {
      g.save(); g.translate(0, y0 - yB / 2);
      g.strokeStyle = ctx.color; g.lineWidth = lw; g.strokeRect(-cw / 2, -chh / 2, cw, chh);
      list.forEach(q => at(q, 0, 0, () => put(q)));
      g.restore();
    }
    const mid = (chh / 2 + (yB - chh / 2)) / 2 - yB / 2, xs = em * .2 * (1 - stackK(f));
    if (xs > .5) { g.save(); g.translate(0, mid); g.strokeStyle = ctx.color; g.lineWidth = lw * 1.2; g.beginPath(); g.moveTo(-xs, -xs); g.lineTo(xs, xs); g.moveTo(xs, -xs); g.lineTo(-xs, xs); g.stroke(); g.restore(); }
    return;
  }
  if (id === 'snap') {
    const p = 1 + (snapPitch(f) - 1) * A, step = em * .8 * Math.min(1, 2 / Math.max(1, n - 1));
    list.forEach((q, i) => {
      const dy = (i - (n - 1) / 2) * step, dx = X(q) * (p - 1);
      if (f < 2) at(q, dx - Math.sign(X(q) || 1) * em * .3 * (2 - f) / 2, dy, () => { g.globalAlpha *= .5; put(q); });
      at(q, dx, dy, () => put(q));
    });
    return;
  }
  if (id === 'underline') {
    const rows = new Map(); list.forEach(q => { const li = q.li || 0; if (!rows.has(li)) rows.set(li, []); rows.get(li).push(q); });
    const lis = [...rows.keys()].sort((a, b) => a - b), indent = em * 2.5 * A, tr = 2;   // capture: letters about two glyphs apart
    let x0 = 1e9, x1 = -1e9;
    list.forEach(q => { const sh = (q.li || 0) > lis[0] ? indent : 0; x0 = Math.min(x0, X(q) * tr + sh - q.w * k / 2); x1 = Math.max(x1, X(q) * tr + sh + q.w * k / 2); });
    const y0 = rows.get(lis[0]).reduce((a, q) => a + Y(q), 0) / rows.get(lis[0]).length;
    const yLine = lis.length > 1 ? (y0 + rows.get(lis[1]).reduce((a, q) => a + Y(q), 0) / rows.get(lis[1]).length) / 2 : y0 + em * .66;
    const a0 = x0 - em * .5, len = (x1 - a0 + em * .9) * underLength(f);
    g.save(); g.fillStyle = ctx.color; g.fillRect(a0, yLine - Math.max(.6, em * .012), len, Math.max(1.2, em * .024)); g.restore();
    lis.forEach((li, r) => rows.get(li).forEach((q, j) => {
      const t = f - (r === 0 ? 3 + 2.3 * j : 15 + 1.4 * j + 2.3 * (r - 1) * 4); if (t < 0) return;
      at(q, X(q) * (tr - 1) + (r > 0 ? indent : 0) + underSlide(t) * em * A, 0, () => {
        if (t < 1) { const c = q.c, hh = c.height * (.35 + .3 * hash(j, r)); g.drawImage(c, 0, 0, c.width, hh, -c.width * k / 2, -c.height * k / 2, c.width * k, hh * k); }
        else put(q);
      });
    }));
    return;
  }
  if (id === 'bend') {
    const vertical = ctx.o.mvFlow === 'vertical', rows = new Map();
    list.forEach(q => { const li = q.li || 0; if (!rows.has(li)) rows.set(li, []); rows.get(li).push(q); });
    const inK = bendIn(f) * A, outK = left < 5 ? bendOut(left) * A : 0;
    [...rows.values()].forEach((row, r) => row.forEach((q, j) => {
      const u = row.length > 1 ? j / (row.length - 1) : 1, side = r % 2 ? -1 : 1;
      const off = em * (1.2 * inK * side * u * u + 1.4 * outK * u * u), rot = 25 * outK * u * u * deg;
      at(q, vertical ? off : 0, vertical ? 0 : off, () => { if (rot) g.rotate(rot); put(q); });
    }));
    return;
  }
  if (id === 'halo') {
    const P = haloCount(n), rx = Math.max(W / 2, em * 4) + em * 2, ry = rx * .62;
    for (let p = 0; p < P; p++) {
      const t = f - Math.floor(hash(p + 2, P) * P) * 1.4; if (t < 0) continue;
      const q = list[p % n], th = -Math.PI / 2 + (p + .5) / P * TAU * .92 + (hash(p, 7) - .5) * .35, rr = .85 + .3 * hash(p, 9);
      g.save(); g.translate(Math.cos(th) * rx * rr, Math.sin(th) * ry * rr); g.rotate(th + Math.PI / 2); g.globalAlpha *= haloIn(t);
      const sc = .7 + .45 * hash(p, 4); g.scale(sc, sc);
      g.save(); g.globalAlpha *= .45; put(q, tinted(q.c, '#ff3b6b'), -em * .03, 0); put(q, tinted(q.c, '#3bd8ff'), em * .03, 0); g.restore();
      put(q); g.restore();
    }
    return;
  }
  if (id === 'breathe') {
    const p = 1 + (breathePitch(f) - 1) * A;
    list.forEach(q => at(q, X(q) * (p - 1), 0, () => put(q)));
    return;
  }
  if (id === 'nibble') {
    const out = left < 16 ? bound(1 - left / 16) : 0;
    list.forEach((q, i) => {
      const t = f - nibbleIn(i, n); if (t < 0) return;
      at(q, 0, -creep(f, 14, .0012) * em, () => {
        g.globalAlpha *= nibbleFade(t);
        if (out <= 0) { put(q); return; }
        const c = q.c, rows = 14, sh = c.height / rows;
        for (let s = 0; s < rows; s++) {
          const gone = hash(i * 31 + s, 5) * .85 + .1;
          if (out > gone) continue;
          const dx = out > gone * .6 ? (hash(s, i) - .5) * em * .25 * out : 0;
          g.drawImage(c, 0, s * sh, c.width, sh, -c.width * k / 2 + dx, (-c.height / 2 + s * sh) * k, c.width * k, sh * k);
        }
      });
    });
  }
}

// Same orders as the other letter cues, without importing mvmoves (that file imports this one).
let rankLocal = (i) => i;
export const useRank = fn => { rankLocal = fn; };
