// 6차: 1080p 원본에서 장면 단위로 잰 고급 글자 연출. 모든 값은 24 Hz 프레임 기준이며 docs/mv-hd-notes.md에 출처가 있다.
// 이 파일의 연출은 글자 하나하나의 그림(glyph)과 도형(띠·칩·별·고리·× 표)을 함께 그린다.

const TAU = Math.PI * 2, deg = Math.PI / 180;
const bound = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = t => { t = bound(t); return t * t * (3 - 2 * t); };
function hash(x, y) { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); }
// Measured keys, linear between samples (the captures mostly change every 2 frames).
export const line = (keys, f) => {
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (f <= keys[i][0]) return mix(keys[i - 1][1], keys[i][1], (f - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
  return keys[keys.length - 1][1];
};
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
export const crossAngle = f => f < 2 ? 0 : line(steps([0, 27, 34.5, 38.2, 41.4, 43.2, 45]), f);
// chips — clip 2 f470–499. Drop in chip heights: 95,41,19,8,2 px of a 150 px chip, then the line creeps upward.
export const chipDrop = t => line(steps([-.63, -.27, -.12, -.053, -.013, 0]), t);
export const chipOnset = j => 2 * j;
// star — clip 2 f670–716. Box 393→614 px wide, then (from f22) a quarter turn to 45° and concave sides.
export const starBox = f => line(steps([.64, .773, .88, 1]), f) + creep(f, 6, .0008);
export const starTurn = t => line(steps([0, 6.4, 18.7, 28.3, 32, 39, 40, 41, 42.5, 45]), t);
export const starBend = t => line(steps([0, .115, .21, .275, .32, .33, .35, .37, .38]), t);
export const STAR_AT = 22;
// typebar — clip 2 f308–328. Bar width 54,140,246,344,432,507,564,614,650,686,704 px (2-frame steps).
const BAR = [54, 140, 246, 344, 432, 507, 564, 614, 650, 686, 704].map(v => v / 704);
export const barWidth = u => line(BAR.map((v, i) => [i / (BAR.length - 1), v]), u);
// tag — clip 2 f638–650. Half the bar first, the whole bar one step later; its width keeps creeping 120→142 px.
export const tagLength = f => f < 2 ? .3 : 1;
export const tagWidth = f => line(steps([.845, .9, .937, .965, .979, .993, 1]), f) + creep(f, 12, .0006);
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

export function hdLength(id, n) {
  if (id === 'chips') return chipOnset(Math.max(0, n - 1)) + 12;
  if (id === 'shift') return Math.max(4, n) + 6;
  if (id === 'typebar') return Math.max(10, 3 * n) + 2;
  return hdMap.get(id)?.[2] ?? 0;
}

// The area these cues cover differs from the plain text, so the selection box follows.
export function hdBox(geo, cue) {
  const { id } = cue, res = { ...geo };
  if (id === 'chips') res.hw *= 1.25;
  else if (id === 'counter') { res.hw *= 1.9; res.hh *= 1.3; }
  else if (id === 'typebar') res.hw = res.hw * 1.9 + geo.hh * .6;
  else if (id === 'cross') { res.hw = geo.hw * 2 + geo.hh * 2; res.hh = geo.hh * 2; }
  else if (id === 'mirror') { res.hh = geo.hh * 3.3; res.cy += geo.hh * 2.3; res.hw *= 2.6; }
  else if (id === 'boxstar') { const s = Math.max(geo.hw, geo.hh) * 1.35; res.hw = res.hh = s; }
  else if (id === 'ring') { res.hw += geo.hh * 2; res.hh *= 3; }
  return res;
}

// A glyph picture recoloured once and kept.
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
    const L = Math.max(H, pitch * (n - 1) + H) * .89, ang = (crossAngle(f) + creep(f, 12, .03)) * deg;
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
    const box = S * starBox(f);
    g.save(); g.fillStyle = paper;
    if (t < 0) { g.beginPath(); g.rect(-box / 2, -box / 2, box, box); }
    else starPath(g, box, starBend(t) * A + creep(t, 16, .0006), -(starTurn(t) + creep(t, 18, .02)) * deg);
    g.fill(); g.restore();
    if (t < 0) {   // big text first
      const z = Math.min(2.4, Math.max(1, box * .72 / Math.max(W, H)));
      g.save(); g.beginPath(); g.rect(-box / 2, -box / 2, box, box); g.clip(); g.scale(z, z); list.forEach(q => at(q, 0, 0, () => put(q))); g.restore();
    } else {       // then the full text, small and widely spaced
      const sp = 1 + .9 * smooth(t / 3), z = Math.min(1, box * .62 / Math.max(1, W * sp));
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
    const paper = ctx.paperSet ? ctx.paper : '#ffffff', ink = lightOf(paper) > 139 ? '#1a1520' : '#ffffff';
    const along = (vertical ? H : W) + em * .9, across = ((vertical ? W : H) + em * .3) * tagWidth(f), len = along * tagLength(f);
    const top = -along / 2;   // the half bar starts at the head of the text
    g.save(); g.fillStyle = paper;
    if (vertical) g.fillRect(-across / 2, top, across, len); else g.fillRect(top, -across / 2, len, across);
    g.beginPath(); if (vertical) g.rect(-across / 2, top, across, len); else g.rect(top, -across / 2, len, across); g.clip();
    list.forEach(q => at(q, 0, 0, () => put(q, tinted(q.c, ink))));
    g.restore();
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
