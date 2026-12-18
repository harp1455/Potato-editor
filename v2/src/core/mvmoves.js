// Designed frame motions (not measured from captures). Same clock as mvbeats: f is 24 Hz frames,
// fractional at 30/60 fps. Everything is a pure function of f: no per-frame state, no changing seeds.
// Row: [id, name, nominal length, target, note, flags]
// flags: a 이동 거리 · p 바탕 색 · c 강조 색 · s 글자 간격 · o 글자 순서 · L 끝없이 이어지는 동작
import { HD, hdIds, hdLength, hdBox, drawHd, useRank } from './mvhd.js';
export const MOVES = [
  ['rise','글자 · 줄 밑에서 올라오기',19,'text','글자가 보이지 않는 선 아래에서 한 자씩 올라와요. 가사 한 줄에 두루 어울려요.','so'],
  ['type','글자 · 타자기와 커서',34,'text','두 프레임에 한 자씩 찍히고 커서가 따라가요. 다 찍으면 커서가 깜빡이다 사라져요.','soc'],
  ['pop','글자 · 통통 튀어나오기',23,'text','작은 점에서 살짝 넘치게 커졌다가 제 크기로 돌아와요.','so'],
  ['drop','글자 · 떨어져 튕기기',25,'text','위에서 떨어져 두 번 튕기고 멈춰요. 닿는 순간 살짝 눌려요.','aso'],
  ['flip','글자 · 옆으로 돌아 나오기',19,'text','얇은 옆면에서 정면으로 한 자씩 돌아 나와요.','so'],
  ['swing','글자 · 매달려 흔들리기',39,'text','위쪽을 축으로 흔들리다 잦아들어요. 굵은 글꼴에 잘 어울려요.','aso'],
  ['gather','글자 · 자간이 모이며 또렷이',20,'text','넓게 퍼진 잔상이 제자리로 모이며 진해져요.','aso'],
  ['marker','글자 · 형광펜 긋기',24,'text','강조 색 띠가 지나가며 글자가 나타나고, 띠는 밑줄로 줄어들어요.','c'],
  ['stamp','글자 · 도장 찍기',16,'text','크게 다가와 꽝 찍히고 테두리가 한 번 퍼져요. 짧은 단어에 쓰세요.','c'],
  ['wave','글자 · 물결 타기',24,'text','1초에 한 번 물결이 지나가요. 클립이 끝날 때까지 이어져요.','aL'],
  ['jitter','글자 · 손그림 떨림',24,'text','세 프레임마다 자세가 조금씩 달라져 손으로 그린 듯 떨려요.','aL'],
  ['glitch','공통 · 어긋나는 신호',28,'both','가로 줄이 어긋나고 색이 갈라졌다가 맞춰져요. 26프레임에 한 번 더 튀어요.','ac'],
  ['slice','공통 · 위아래가 맞물리기',16,'both','위쪽 절반은 왼쪽에서, 아래쪽 절반은 오른쪽에서 와서 맞물려요.','ac'],
  ['wipe','공통 · 사선으로 닦아 열기',16,'both','기울어진 선이 왼쪽에서 오른쪽으로 지나가며 드러나요.','c'],
  ['iris','공통 · 원으로 열기',18,'both','가운데에서 원이 커지며 드러나요.','c'],
  ['blinds','공통 · 블라인드로 열기',20,'both','세로 조각 여덟 개가 차례로 열려요.',''],
  ['shutter','공통 · 조각 맞추기',20,'both','다섯 조각이 위아래에서 번갈아 들어와 한 장이 돼요.','a'],
  ['punch','공통 · 줌 펀치',12,'both','크게 번쩍 나타나 제 크기로 조여져요. 박자의 첫머리에 두세요.','a'],
  ['strobe','공통 · 깜빡이며 켜지기',16,'both','네온처럼 몇 번 깜빡이다 켜져요.',''],
  ['beat','공통 · 박자 맥박',12,'both','반 초마다 한 번 커졌다 돌아와요. 박자 맞추기와 함께 쓰세요.','aL'],
  ['drift','공통 · 느리게 떠다니기',96,'both','아주 천천히 떠다녀요. 배경 소품이나 제목에 숨을 넣어요.','aL'],
  ['polaroid','그림 · 사진처럼 내려놓기',22,'image','흰 틀을 두른 사진이 위에서 내려와 살짝 흔들리다 멈춰요.','ap'],
  // Measured on the 1080p captures (native 24 Hz, lettering mostly animated on twos). See docs/mv-hd-notes.md.
  ['stairs','04 · 계단처럼 내려앉기',34,'text','글자가 4·2프레임 간격으로 번갈아 나타나, 아래로 미끄러지며 자리를 잡아요.','ao'],
  ['spread','04 · 가운데에서 벌어지기',16,'text','글자 크기는 그대로 두고 자리만 가운데에서 바깥으로 벌어져요.','a'],
  ['squash','04 · 길게 늘었다 눌려 앉기',10,'both','세로로 길게 늘어난 채 나타나 눌리듯 제 모양이 돼요.','a'],
  ['converge','04 · 흩어진 자리에서 모이기',10,'text','글자마다 다른 방향에서 와서 줄을 맞춰요.','a'],
  ['weave','04 · 줄마다 엇갈려 흐르기',16,'text','홀수 줄과 짝수 줄이 서로 반대쪽에서 미끄러져 와요. 두 줄 이상에 쓰세요.','a'],
  ['popleave','04 · 튀어나왔다 위로 떠나기',12,'text','크게 튀어나와 줄어들고, 클립이 끝나기 반 초 전부터 점점 빠르게 위로 떠나요.','ao'],
  ['brush','04 · 붓으로 써 나가기',22,'text','왼쪽부터 획이 써지듯 드러나요.',''],
  ['float','04 · 벌어지며 떠오르기',32,'text','글자 사이가 천천히 벌어지면서 위로 떠올라요. 클립 내내 이어져요.','aL'],
  ...HD,
];
export const ENDS = [['','끝 모습으로 멈춤'],['mirror','끝에서 거꾸로 나가기'],['exit','나갈 때만 (처음엔 다 보임)'],['loop','처음부터 반복'],['bounce','갔다가 돌아오기 반복']];
export const ORDERS = [['','앞에서부터'],['back','뒤에서부터'],['center','가운데부터'],['edges','양 끝부터'],['random','섞어서']];

const moveMap = new Map(MOVES.map(r => [r[0], r]));
const TAU = Math.PI * 2, deg = Math.PI / 180;
const bound = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = t => { t = bound(t); return t * t * (3 - 2 * t); };
const outCubic = t => 1 - (1 - bound(t)) ** 3;
const outQuart = t => 1 - (1 - bound(t)) ** 4;
const outExpo = t => t >= 1 ? 1 : 1 - 2 ** (-10 * bound(t));
const inOut = t => { t = bound(t); return t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; };
const outBack = t => { t = bound(t); return 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2; };
function bounceOut(t) {
  t = bound(t); const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375;
  return n * (t -= 2.625 / d) * t + .984375;
}
function hash(x, y) { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); }

// Letter order. rank() is the place in the queue, maxRank() the last place.
const shuffles = new Map();
function shuffled(n) {
  let p = shuffles.get(n); if (p) return p;
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => hash(a + 1, n) - hash(b + 1, n));
  p = new Array(n); idx.forEach((i, place) => { p[i] = place; });
  if (shuffles.size > 24) shuffles.clear(); shuffles.set(n, p); return p;
}
export function rank(i, n, mode) {
  if (mode === 'back') return n - 1 - i;
  if (mode === 'center') return Math.floor(Math.abs(i - (n - 1) / 2));
  if (mode === 'edges') return Math.min(i, n - 1 - i);
  if (mode === 'random') return shuffled(n)[i];
  return i;
}
useRank((i, n, mode) => rank(i, n, mode));
export const maxRank = (n, mode) => n < 2 ? 0 : mode === 'center' || mode === 'edges' ? Math.floor((n - 1) / 2) : n - 1;

// Per-letter cues: [delay between letters, time one letter needs]
const LETTER = { rise:[1.2,10], type:[2,20], pop:[1.5,12], drop:[1.3,15], flip:[1.4,9], swing:[1.2,30], gather:[.5,16], popleave:[1.5,8] };
// --- Measured channels (24 Hz frames; the captures step every 2 frames, values between are interpolated) ---
const line = (keys, f) => {
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (f <= keys[i][0]) return mix(keys[i - 1][1], keys[i][1], (f - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
  return keys[keys.length - 1][1];
};
// Clip 2 f612–635: onsets 0,4,6,10,12; drop in em above the resting place (glyph height 324–344 px).
export const stairsOnset = j => 6 * Math.floor(j / 2) + 4 * (j % 2);
export const stairsDrop = t => line([[0,-.22],[2,-.125],[4,-.09],[6,-.064],[8,-.047],[10,-.034],[12,-.024],[14,-.016],[16,-.009],[18,-.005],[22,0]], t);
// Clip 2 f528–543: part of the final spread still missing. 468 px from the middle at first, about 606 px at rest.
export const spreadLeft = f => line([[0,1],[2,.418],[4,.261],[6,.168],[8,.107],[10,.065],[12,.037],[14,.02],[18,0]], f);
// Clip 2 f406–416: height 339,238,197,185,181 px and width 177,175,172,171,170 px.
export const squashY = f => line([[0,1.873],[2,1.315],[4,1.088],[6,1.022],[8,1]], f);
export const squashX = f => line([[0,1.041],[2,1.029],[4,1.012],[6,1.006],[8,1]], f);
// Clip 2 f660–668: distance still to go, 81,29,14.5,7.7,3.5 px.
export const convergeLeft = f => line([[0,1],[2,.36],[4,.18],[6,.095],[8,.043],[10,0]], f);
// Clip 2 f596–610: columns 80,49,33,23,15,10,6,3 px away, glyphs about 95 px wide.
export const weaveLeft = f => line([[0,.84],[2,.52],[4,.35],[6,.24],[8,.16],[10,.105],[12,.063],[14,.03],[16,0]], f);
// Clip 1 f381–390 (every frame): size of a letter after it pops in.
export const popSize = t => line([[0,1.5],[1,1.2],[2,1.1],[3,1.055],[4,1.03],[5,1.015],[7,1]], t);
// Clip 1 f390–402: rise in em, by frames left before the cut (glyph about 110 px).
export const leaveRise = left => line([[0,1.02],[1,.49],[2,.35],[3,.26],[4,.21],[5,.155],[6,.115],[7,.105],[8,.064],[9,.055],[10,.03],[11,.027],[12,.018],[14,0]], left);
// Clip 2 f730–750: share of the ink on screen, every 2 frames.
export const brushInk = f => line([[0,.05],[2,.13],[4,.31],[6,.31],[8,.44],[10,.59],[12,.72],[14,.82],[16,.9],[18,.91],[20,1]], f);
// Clip 1 f332–364: a steady drift. Past 40 frames the pace eases to about a third so long clips stay on screen.
const floatClock = f => f <= 40 ? Math.max(0, f) : 40 + .35 * (f - 40) + 13 * (1 - Math.exp(-(f - 40) / 20));
export const floatSpread = f => .0026 * floatClock(f);   // span 994 → 1076 px in 32 frames
export const floatRise = f => .0085 * floatClock(f);     // 34 px with 125 px letters
// Real length in 24 Hz frames for n letters. Used by the end modes and the panel.
export function moveLength(id, n, step = 1, mode) {
  if (hdIds.has(id)) return hdLength(id, Math.max(1, n));
  if (id === 'stairs') return stairsOnset(maxRank(Math.max(1, n), mode)) * step + 22;
  const q = LETTER[id]; if (!q) return moveMap.get(id)?.[2] ?? 0;
  return q[0] * step * maxRank(Math.max(1, n), mode) + q[1];
}
// j is the letter's place in the queue, i its place in the line (keeps the look stable when the order changes).
export function letterMove(id, j, i, n, f, step = 1, more = {}) {
  const q = LETTER[id], t = q ? f - j * q[0] * step : f, sign = i % 2 ? -1 : 1;
  if (id === 'stairs') { const u = f - stairsOnset(j) * step; return { a: u >= 0 ? 1 : 0, y: stairsDrop(u) }; }
  if (id === 'spread') return { a: f >= 0 ? 1 : 0, fan: -.228 * spreadLeft(f) };
  if (id === 'converge') {
    const ang = TAU * hash(i + 2, n + 5), far = .45 + .5 * hash(i + 9, n + 1), k = convergeLeft(f);
    return { a: f >= 0 ? 1 : 0, x: Math.cos(ang) * far * k, y: Math.sin(ang) * far * .8 * k };
  }
  if (id === 'weave') { const d = ((more.li || 0) % 2 ? -1 : 1) * weaveLeft(f); return { a: f >= 0 ? 1 : 0, along: d }; }
  if (id === 'popleave') {
    const left = more.left ?? 1e9, speed = .28 + .72 * hash(i + 4, n + 2);
    return { a: t >= 0 ? 1 : 0, z: popSize(t), y: -leaveRise(left) * speed };
  }
  if (id === 'float') return { a: 1, fan: floatSpread(f), y: -floatRise(f) };
  if (id === 'rise') return { a: t > 0 ? 1 : 0, lift: 1 - outQuart(t / 10) };
  if (id === 'type') return { a: t >= 0 ? 1 : 0 };
  if (id === 'pop') {
    const u = Math.max(0, t);
    return { a: bound(t / 1.4), z: Math.max(0, 1 - Math.exp(-u / 2.1) * Math.cos(u * .95)), angle: sign * 11 * Math.exp(-u / 2.6) };
  }
  if (id === 'drop') {
    const p = bounceOut(t / 15), hit = Math.exp(-((t - 5.45) ** 2) / 1.1) + .45 * Math.exp(-((t - 10.9) ** 2) / .8);
    return { a: bound(t / 1.6), y: -(1 - p) * 1.85, sy: 1 - .2 * hit, sx: 1 + .11 * hit, foot: .5 };
  }
  if (id === 'flip') { const p = outBack(t / 9); return { a: t > 0 ? 1 : 0, sx: Math.max(.02, p), y: -(1 - bound(p)) * .1 }; }
  if (id === 'swing') {
    const u = Math.max(0, t);
    return { a: smooth(t / 2.5), angle: sign * 34 * Math.exp(-u / 8.5) * Math.cos(u * .52), pivot: -.72 };
  }
  if (id === 'gather') { const p = outQuart(t / 16); return { a: smooth(t / 9), spread: 1 - p }; }
  if (id === 'wave') { const ph = TAU * (f / 24 - i * .13); return { a: 1, y: .15 * Math.sin(ph), angle: 5.5 * Math.cos(ph) }; }
  if (id === 'jitter') {
    const s = Math.floor(f / 3 + 1e-6);
    return { a: 1, x: (hash(i + 1, s) - .5) * .05, y: (hash(i + 7, s + 3) - .5) * .06, angle: (hash(i + 13, s + 5) - .5) * 5.5 };
  }
  return { a: 1 };
}

// Whole-object channels. Exported for tests.
export const punchScale = f => 1 + .3 * Math.exp(-Math.max(0, f) / 2.1) * Math.cos(Math.max(0, f) * .42);
export const beatScale = f => 1 + .085 * Math.exp(-(((f % 12) + 12) % 12) / 2.6);
export const stampScale = f => f < 5 ? mix(1.9, 1, bound(f / 5) ** 3) : 1 + .055 * Math.exp(-(f - 5) / 1.8) * Math.cos((f - 5) * 1.5);
export const strobeOn = f => f >= 14 || [1,0,0,1,0,0,1,1,0,1,1,1,0,1][Math.max(0, Math.floor(f + 1e-6))] === 1;
const settle = f => { const u = Math.max(0, f); return 1 - Math.exp(-u / 3) * Math.cos(u * .44); };

// Geometry that the selection box should follow.
export function moveBox(geo, cue, w, h) {
  const { id, f, amount: k } = cue, res = { ...geo };
  if (hdIds.has(id)) return hdBox(geo, cue);
  if (id === 'punch') { const s = 1 + (punchScale(f) - 1) * k; res.hw *= s; res.hh *= s; }
  else if (id === 'beat') { const s = 1 + (beatScale(f) - 1) * k; res.hw *= s; res.hh *= s; }
  else if (id === 'drift') {
    res.cx += Math.sin(TAU * f / 96) * .012 * w * k; res.cy += Math.sin(TAU * f / 72 + 1) * .017 * h * k;
    res.rot = (res.rot || 0) + Math.sin(TAU * f / 120) * 1.3 * k;
  } else if (id === 'polaroid') {
    res.cy -= (1 - settle(f)) * h * .85 * k;
    res.rot = (res.rot || 0) - 11 * Math.exp(-Math.max(0, f) / 4) * Math.cos(f * .5) * k;
  }
  return res;
}

let scratch;
// A flat-colored silhouette of the picture, at reduced size. Not cached: video frames reuse one canvas.
function silhouette(pic, color) {
  scratch ??= document.createElement('canvas');
  const s = Math.min(1, 640 / Math.max(pic.width, pic.height, 1)), W = Math.max(1, Math.round(pic.width * s)), H = Math.max(1, Math.round(pic.height * s));
  if (scratch.width !== W || scratch.height !== H) { scratch.width = W; scratch.height = H; }
  const c = scratch.getContext('2d'); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, W, H); c.drawImage(pic, 0, 0, W, H);
  c.globalCompositeOperation = 'source-in'; c.fillStyle = color; c.fillRect(0, 0, W, H);
  return scratch;
}
function glitch(g, pic, dw, dh, f, amount, accent) {
  const burst = f < 18 ? (1 - f / 18) ** 1.6 : f >= 26 && f < 28 ? .22 : 0;
  if (!burst) { g.drawImage(pic, -dw / 2, -dh / 2, dw, dh); return; }
  const s = Math.floor(f / 2 + 1e-6), amp = dh * .55 * burst * amount, n = 9;
  const bands = (src, dx, alpha) => {
    g.save(); g.globalAlpha *= alpha;
    for (let i = 0; i < n; i++) {
      const y0 = Math.round(src.height * i / n), y1 = Math.round(src.height * (i + 1) / n);
      const off = hash(i + 2, s) < .62 ? (hash(i + 11, s + 9) - .5) * 2 * amp : 0;
      g.drawImage(src, 0, y0, src.width, y1 - y0, -dw / 2 + off + dx, -dh / 2 + dh * y0 / src.height, dw, dh * (y1 - y0) / src.height);
    }
    g.restore();
  };
  const split = amp * .28 + dh * .012 * burst;
  bands(silhouette(pic, accent), -split, .7 * Math.min(1, burst * 3));
  bands(silhouette(pic, '#38e8ff'), split, .7 * Math.min(1, burst * 3));
  bands(pic, 0, hash(s, 77) < .16 * burst ? .35 : 1);
}

// Ink of one glyph ordered the way a brush would lay it: along the line, a little down the stroke, slightly uneven.
const pens = new WeakMap();
function penned(src, part, vertical) {
  let q = pens.get(src);
  if (!q) {
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0);
    const im = g.getImageData(0, 0, c.width, c.height), idx = [], order = [], alpha = [], counts = new Float64Array(512); let sum = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const p = 4 * (y * c.width + x) + 3, a = im.data[p]; if (!a) continue;
      const u = vertical ? (y + .3 * x) / (c.height + .3 * c.width) : (x + .3 * y) / (c.width + .3 * c.height);
      const s = Math.floor(511 * bound(.88 * u + .12 * hash(Math.floor(x / 7), Math.floor(y / 7))));
      idx.push(p); order.push(s); alpha.push(a); counts[s] += a; sum += a;
    }
    for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
    for (let i = 0; i < order.length; i++) order[i] = counts[order[i]] / sum;
    q = { c, g, im, idx, order, alpha, part: -1 }; pens.set(src, q);
  }
  if (q.part !== part) {
    for (let i = 0; i < q.idx.length; i++) q.im.data[q.idx[i]] = q.alpha[i] * smooth((part - q.order[i]) / .08 + .5);
    q.g.putImageData(q.im, 0, 0); q.part = part;
  }
  return q.c;
}
// Lines (or columns in vertical flow) of the laid-out text, in glyph units.
function linesOf(glyphs, vertical) {
  const rows = new Map();
  for (const q of glyphs.list) {
    const li = q.li ?? 0, r = rows.get(li) || { a: 1e9, b: -1e9, at: 0, n: 0, items: [] };
    const u = vertical ? q.y : q.x, half = vertical ? 80 : q.w / 2;
    r.a = Math.min(r.a, u - half); r.b = Math.max(r.b, u + half); r.at += vertical ? q.x : q.y; r.n++; r.items.push(q); rows.set(li, r);
  }
  return [...rows.values()].map(r => ({ ...r, at: r.at / r.n }));
}

// ctx: { o, pic, dw, dh, w, h, em, getGlyphs, color, paper, accent, order, step }
export function drawMove(g, cue, ctx) {
  const { id, f, amount } = cue, { pic, dw, dh, em } = ctx;
  if (hdIds.has(id)) { drawHd(g, cue, ctx); return; }
  const whole = () => g.drawImage(pic, -dw / 2, -dh / 2, dw, dh);
  if (id === 'punch') {
    g.globalAlpha *= bound(f / 1.2 + .25); whole();
    const flash = .55 * Math.exp(-f / 1.7);
    if (flash > .01) { g.globalCompositeOperation = 'lighter'; g.globalAlpha *= flash; whole(); }
    return;
  }
  if (id === 'beat' || id === 'drift') { whole(); return; }
  if (id === 'squash') { g.scale(1 + (squashX(f) - 1) * amount, 1 + (squashY(f) - 1) * amount); whole(); return; }
  if (id === 'polaroid') {
    const m = dw * .045, bottom = dw * .15;
    g.save(); g.shadowColor = '#0009'; g.shadowBlur = dw * .05; g.shadowOffsetY = dw * .018;
    g.fillStyle = ctx.paper; g.fillRect(-dw / 2 - m, -dh / 2 - m, dw + 2 * m, dh + m + bottom); g.restore();
    whole(); return;
  }
  if (id === 'strobe') {
    const on = strobeOn(f); g.globalAlpha *= on ? 1 : .12; whole();
    if (on && f < 14) { g.globalCompositeOperation = 'lighter'; g.globalAlpha *= .35; whole(); }
    return;
  }
  if (id === 'glitch') { glitch(g, pic, dw, dh, f, amount, ctx.accent); return; }
  if (id === 'slice') {
    const p = outExpo(f / 12), a = bound(f / 2.5), off = (1 - p) * dw * .38 * amount;
    for (const s of [-1, 1]) {
      g.save(); g.globalAlpha *= a; g.beginPath(); g.rect(-dw * 2, s < 0 ? -dh : 0, dw * 4, dh); g.clip();
      g.translate(s * off, 0); whole(); g.restore();
    }
    const line = smooth((f - 5) / 4) * (1 - smooth((f - 10) / 6));
    if (line > .01) { g.globalAlpha *= line; g.fillStyle = ctx.accent; g.fillRect(-dw * .55, -Math.max(1, dh * .008), dw * 1.1, Math.max(2, dh * .016)); }
    return;
  }
  if (id === 'wipe') {
    const p = inOut(f / 14), lean = dh * .36, x = mix(-dw / 2 - lean, dw / 2 + lean, p);
    if (p < 1) {
      g.save(); g.beginPath(); g.moveTo(-dw, -dh); g.lineTo(x + lean, -dh / 2 - 2); g.lineTo(x - lean, dh / 2 + 2); g.lineTo(-dw, dh); g.closePath(); g.clip();
      whole(); g.restore();
      g.save(); g.globalAlpha *= smooth(p * 9) * (1 - smooth((f - 10) / 4)); g.strokeStyle = ctx.accent; g.lineWidth = Math.max(1.5, em * .035);
      g.beginPath(); g.moveTo(x + lean, -dh / 2); g.lineTo(x - lean, dh / 2); g.stroke(); g.restore();
    } else whole();
    return;
  }
  if (id === 'iris') {
    const R = Math.hypot(dw, dh) / 2, r = R * inOut(f / 16);
    if (r < R) {
      g.save(); g.beginPath(); g.arc(0, 0, Math.max(.01, r), 0, TAU); g.clip(); whole(); g.restore();
      g.save(); g.globalAlpha *= .9 * (1 - smooth((f - 9) / 7)); g.strokeStyle = ctx.accent; g.lineWidth = Math.max(1.5, em * .03);
      g.beginPath(); g.arc(0, 0, r + g.lineWidth, 0, TAU); g.stroke(); g.restore();
    } else whole();
    return;
  }
  if (id === 'blinds') {
    const n = 8;
    if (f >= 20) { whole(); return; }
    g.save(); g.beginPath();
    for (let i = 0; i < n; i++) { const p = outCubic((f - i * 1.1) / 11); if (p > 0) g.rect(-dw / 2 + dw * i / n - .5, -dh / 2 - 1, dw / n * p + (p >= 1 ? 1 : 0), dh + 2); }
    g.clip(); whole(); g.restore(); return;
  }
  if (id === 'shutter') {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const p = outQuart((f - i * 1.6) / 12); if (p <= 0) continue;
      const sx = Math.round(pic.width * i / n), sw = Math.round(pic.width * (i + 1) / n) - sx, off = (i % 2 ? 1 : -1) * (1 - p) * dh * 1.15 * amount;
      g.save(); g.globalAlpha *= bound(p * 3);
      g.drawImage(pic, sx, 0, sw, pic.height, -dw / 2 + dw * sx / pic.width, -dh / 2 + off, dw * sw / pic.width + (i < n - 1 ? .6 : 0), dh); g.restore();
    }
    return;
  }
  if (id === 'stamp') {
    const s = stampScale(f), hit = f - 5;
    g.save();
    if (hit >= 0 && hit < 7) { const k = em * .05 * Math.exp(-hit / 2), q = Math.floor(hit + 1e-6); g.translate((hash(q, 3) - .5) * 2 * k, (hash(q, 8) - .5) * 2 * k); }
    g.rotate(9 * (1 - bound(f / 5)) ** 2 * deg); g.scale(s, s); g.globalAlpha *= bound(f / 2); whole(); g.restore();
    if (hit >= 0 && hit < 10) {
      const p = outCubic(hit / 10), bw = dw * (1 + .16 * p) - em * .5, bh = dh * (1 + .3 * p) - em * .45, r = em * .12;
      g.save(); g.globalAlpha *= .9 * (1 - p); g.strokeStyle = ctx.accent; g.lineWidth = Math.max(1.5, em * .045 * (1 - p * .6));
      g.beginPath(); if (g.roundRect) g.roundRect(-bw / 2, -bh / 2, bw, bh, r); else g.rect(-bw / 2, -bh / 2, bw, bh); g.stroke(); g.restore();
    }
    return;
  }
  // From here on: one picture per letter.
  const glyphs = ctx.getGlyphs(), list = glyphs.list, k = em / 160, n = list.length, vertical = ctx.o.mvFlow === 'vertical';
  const put = (q, dx = 0, dy = 0) => g.drawImage(q.c, -q.c.width * k / 2 + dx, -q.c.height * k / 2 + dy, q.c.width * k, q.c.height * k);
  const X = q => (q.x - glyphs.W / 2) * k, Y = q => (q.y - glyphs.H / 2) * k;
  if (id === 'marker') {
    const rows = linesOf(glyphs, vertical);
    rows.forEach((r, li) => {
      const t = f - li * 4, p = inOut(t / 9), thin = inOut((t - 13) / 9);
      const a = r.a * k - em * .12, len = (r.b - r.a) * k + em * .24, thick = em * mix(1.08, .09, thin), shift = em * .56 * thin;
      const c0 = (vertical ? glyphs.H : glyphs.W) / 2 * k, c1 = (r.at - (vertical ? glyphs.W : glyphs.H) / 2) * k;
      if (p > 0) {
        g.save(); g.fillStyle = ctx.accent; g.globalAlpha *= mix(.92, 1, thin);
        if (vertical) g.fillRect(c1 - thick / 2 - shift, a - c0, thick, len * p); else g.fillRect(a - c0, c1 - thick / 2 + shift, len * p, thick);
        g.restore();
      }
      for (const q of r.items) {
        const u = ((vertical ? q.y : q.x) * k - a) / len, v = smooth((p - u) * len / (em * .5) + .5);
        if (v <= 0) continue;
        g.save(); g.globalAlpha *= v; g.translate(X(q), Y(q)); put(q); g.restore();
      }
    });
    return;
  }
  if (id === 'brush') {
    const all = brushInk(f) * n;
    for (let i = 0; i < n; i++) {
      const q = list[i], part = bound(all - i); if (part <= 0) continue;
      g.save(); g.translate(X(q), Y(q));
      if (part >= 1) put(q); else { const c = penned(q.c, part, vertical); g.drawImage(c, -c.width * k / 2, -c.height * k / 2, c.width * k, c.height * k); }
      g.restore();
    }
    return;
  }
  let last = null, lastRank = -1;
  for (let i = 0; i < n; i++) {
    const q = list[i], j = rank(i, n, ctx.order), v = letterMove(id, j, i, n, f, ctx.step, { li: q.li, left: ctx.left });
    if (!v.a) continue;
    if (j > lastRank) { lastRank = j; last = q; }
    const z = v.z ?? 1;
    g.save();
    const fan = 1 + (v.fan || 0) * amount, slip = (v.along || 0) * em * amount;
    g.translate(X(q) * (1 + (v.spread || 0) * .85 * amount) * fan + (v.x || 0) * em * amount + (vertical ? 0 : slip),
      Y(q) * (vertical ? fan : 1) + (v.y || 0) * em * amount + (vertical ? slip : 0));
    if (v.lift != null) {   // 보이지 않는 선 아래에서 올라와요
      const cw = q.c.width * k, ch = q.c.height * k;
      g.beginPath(); g.rect(-cw / 2, -ch / 2, cw, ch); g.clip();
      if (vertical) g.translate(v.lift * cw, 0); else g.translate(0, v.lift * ch);
    }
    if (v.pivot) { g.translate(0, v.pivot * em); g.rotate((v.angle || 0) * amount * deg); g.translate(0, -v.pivot * em); }
    else if (v.angle) g.rotate(v.angle * deg);
    if (v.foot) g.translate(0, v.foot * em);
    g.scale(z * (v.sx ?? 1), z * (v.sy ?? 1));
    if (v.foot) g.translate(0, -v.foot * em);
    if (v.spread > .004) {   // 바깥쪽으로 옅은 잔상
      for (let s = 3; s >= 1; s--) {
        g.save(); g.globalAlpha *= v.a * .2 * (1 - s / 5);
        const d = X(q) * v.spread * .3 * s * amount; if (vertical) put(q, 0, Y(q) * v.spread * .3 * s * amount); else put(q, d, 0);
        g.restore();
      }
    }
    g.globalAlpha *= v.a; put(q); g.restore();
  }
  if (id === 'type') {
    const done = f - moveLength(id, n, ctx.step, ctx.order) + 20;   // 마지막 글자가 찍힌 뒤 지난 프레임
    const show = done < 0 ? true : done < 18 && Math.floor(done / 4.5) % 2 === 0;
    if (show && n) {
      const q = last || list.find((x, i) => rank(i, n, ctx.order) === 0), before = !last;
      g.save(); g.fillStyle = ctx.accent;
      const gap = (q.w / 2 + 160 * .09) * (before ? -1 : 1) * k;
      if (vertical) g.fillRect(X(q) - em * .42, Y(q) + (before ? -1 : 1) * em * .62, em * .84, em * .08);
      else g.fillRect(X(q) + gap - em * .035, Y(q) - em * .5, em * .07, em * 1.0);
      g.restore();
    }
  }
}
