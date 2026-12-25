// 대사 한꺼번에 넣기 창 (컷 작업실): 붙여넣은 대본을 읽어 말하는 사람마다 말풍선 모양을 정하고, 컷을 읽는 차례대로 나눠 넣어요.
// 넣기 전에 어느 컷에 어떤 대사가 들어가는지 미리 보여 주고, 넣는 것은 되돌리기 한 번이에요. 컷 작업실의 도구는 K로 받아요 (서로 불러 쓰는 고리를 피해서)
import { h, clamp } from './dom.js';
import { settings } from '../core/settings.js';
import { state, uid, emit } from '../core/store.js';
import { dialog, toast } from './overlay.js';
import { jo } from '../core/josa.js';
import { parseScript, readOrder, assign, stackIn } from '../core/script.js';

const MAX = 150;   // 한 번에 넣는 대사
const STY0 = ['def', 'p2', 'p1', 'p8'];   // 말하는 사람 차례대로 처음 고르는 종류: 기본 → 둥근 네모 → 각진 대사 → 스케치
const NAR_ST = 'p10';   // 해설 (네모 상자, 꼬리 없음)
const THINK = { shape: 'cloud', tailKind: 'dots', tail: true };   // 괄호 대사는 그 사람 모양 그대로 구름 말풍선으로
const DOTS = ['#4b9fe8', '#e0458f', '#2fae6a', '#e8862a', '#8a63d2', '#c9a227', '#3fb7c4', '#9b6b3d'];   // 말하는 사람 표시 점 (글자는 보통 글자색)
const saved = () => ({ alt: true, names: true, dir: 'ltr', who: {}, even: false, ...(settings.get('cutScript') || {}) });
// 꼬리 방향 (말하는 사람마다 고르고 기억해요). auto = 예전처럼 아래로, 놓인 쪽으로 조금
const TAILS = [['auto', '꼬리 아래로'], ['dl', '꼬리 왼쪽 아래'], ['dr', '꼬리 오른쪽 아래'], ['l', '꼬리 왼쪽'], ['r', '꼬리 오른쪽'], ['u', '꼬리 위로']];
const TAIL_DIR = { dl: [-0.75, 0.66], dr: [0.75, 0.66], l: [-1, 0.2], r: [1, 0.2], u: [0, -1] };
let draft = '';   // 창을 닫아도 적던 대본은 남겨 둬요 (다음에 열면 그대로). 넣고 나면 못 넣은 나머지 줄만
let keep = { plain: [], says: [], heads: [] };   // 적던 대본과 함께 남기는 이 창의 고름 ('이름 아니에요', 줄마다 고른 '대사로 넣기'·'제목으로 빼기')
// 150줄 넘게 넣은 뒤: { ids: 넣은 말풍선, full: 넣기 전 대본 전체, rest: 못 넣은 나머지, n: 넣은 수, left: 남은 대사 수 }
// 넣은 것을 되돌렸으면(말풍선이 하나도 없으면) 다음에 열 때 대본 전체를 다시 넣어 둬요
let cont = null, live = null;   // live: 지금 열린 이 창 ('남은 줄 이어서 넣기'를 창이 열린 채 누르면 창을 다음 페이지로 옮겨요)
const holds = p => !!(cont && p && p.els.some(e => cont.ids.has(e.id)));   // 이 페이지에 앞부분 대사가 들어 있는지
// 다음 페이지로 가요. 없으면 같은 컷 모양(그림은 빼고)의 새 페이지를 바로 뒤에 만들어요
function nextPage(K, pg) {
  const all = K.pages(), i = all.indexOf(pg), n = all[i + 1];
  if (n) { state.project.activePage = n.id; K.setSel([]); emit(); return false; }
  const blank = e => { const c = JSON.parse(JSON.stringify(e)); for (const k of ['layers', 'ir', 'ifx', 'io', 'fromCv', 'sent', 'gid']) delete c[k]; return Object.assign(c, { id: uid('e'), mediaId: null, ix: 0, iy: 0, is: 1 }); };
  const np = { id: uid('g'), name: `${all.length + 1}쪽`, w: pg.w, h: pg.h, bg: pg.bg || '#ffffff', els: pg.els.filter(e => e.type === 'panel').map(blank) };
  all.splice(i + 1, 0, np); state.project.activePage = np.id; K.setSel([]); K.commit('새 페이지 (대사 이어 넣기)');
  return true;   // 새로 만들었어요
}
const warnInk = () => (document.documentElement.dataset.theme === 'light' ? '#8a4500' : '#e8862a');   // 주의 글: 밝은 화면에서는 짙은 주황
const dot = col => h('span', { 'aria-hidden': 'true', style: `display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:baseline;flex:none;background:${col}` });
// 이름이 아니라 문장일 수도 있는 이름: 한 번만 나오고 두 낱말 ('그러니까 결론은: …', '잘 들어: …'), 앞 말풍선 아래로 들여 쓴 줄에서만 읽은 이름 ('  준비물: 물, 수건')
const doubtful = s => !s.nar && (s.ind || (s.n === 1 && /\s/.test(s.name)));   // 들여 쓴 줄의 이름은 여러 번 나와도
// 글자 파일(.txt) 읽기: UTF-8이 아니면 윈도 메모장의 옛 한글(EUC-KR)로, UTF-16 표시가 있으면 그것으로
async function readText(f) {
  const b = new Uint8Array(await f.arrayBuffer());
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (_) { return new TextDecoder('euc-kr').decode(b); }
}
const isText = f => /^text\//.test(f.type) || /\.(txt|text|md|markdown)$/i.test(f.name);

// 말풍선 종류 고르는 칸의 목록: 기본, 견본 종류들, 내 모양
const choices = K => [['def', '기본 말풍선 (★ 기본이나 마지막에 쓴 모양)'], ...K.PRESETS.map((p, i) => ['p' + i, p.name]), ...K.styles().filter(s => s.type === 'bubble').map(s => ['m:' + s.name, '내 모양 · ' + s.name])];
function lookOf(K, pg, st) {
  if (/^p\d+$/.test(st)) { const p = K.PRESETS[+st.slice(1)]; return p ? { ...p.props, bw: Math.round(p.props.bw * K.lineUnit(pg) * 2) / 2 } : {}; }   // 선 굵기는 페이지 크기에 맞춰요 (새 말풍선처럼)
  if (st.startsWith('m:')) { const s = K.styles().find(x => x.type === 'bubble' && x.name === st.slice(2)); return s ? { ...s.props } : {}; }
  return {};
}
// 말하는 사람마다 정한 모양: 기억해 둔 것 → 없으면 차례대로 기본 종류 (해설은 네모 상자)
function whoOf(K, P, O) {
  const out = {}; let i = 0;
  for (const s of P.speakers) { const mem = O.who[s.key], def = s.nar ? NAR_ST : (STY0[i] || 'def'); if (!s.nar) i++; out[s.key] = { st: def, ...(mem || {}) }; if (!choices(K).some(c => c[0] === out[s.key].st)) out[s.key].st = def; }
  out[''] = { st: 'def', ...(O.who[''] || {}) };
  return out;
}
const boxOf = (K, e) => { const pts = K.cornersOf(e), xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }; };

// 넣을 모양 셈: 말풍선을 만들고 컷마다 자리를 잡아요 (페이지에는 아직 안 넣어요)
export function scriptPlan(K, pg, raw, O, who) {
  const P = parseScript(raw, { names: O.names, plain: O.plain, titles: O.titles, says: O.says, heads: O.heads }), items = P.items.slice(0, MAX), W = who || whoOf(K, P, O), start = O.dir === 'rtl' ? 'r' : 'l', end = start === 'l' ? 'r' : 'l';
  const order = new Map(P.speakers.filter(s => !s.nar).map((s, i) => [s.key, i]));
  const bubbles = items.map(it => { const c = it.kind === 'nar' && !it.who ? { st: NAR_ST } : W[it.who] || W[''], b = K.newBubble(pg, { x: 0, y: 0, w: Math.round(pg.w * 0.3), h: Math.round(pg.w * 0.174) });
    Object.assign(b, lookOf(K, pg, c.st || 'def')); if (it.kind === 'think') Object.assign(b, THINK);
    if (c.font != null && c.font !== 'keep') b.font = c.font; if (c.color) b.color = c.color; b.text = it.text; b.auto = true; return b; });
  const sideOf = (it, q) => (!O.alt ? 'c' : it.kind === 'nar' ? start : order.has(it.who) ? (order.get(it.who) % 2 ? end : start) : q % 2 ? end : start);
  const tailOf = b => (b.tail ? Math.round(Math.min(b.h * 0.3, pg.w * 0.06)) : 0);
  // 꼬리 끝: 기본은 아래로(놓인 쪽으로 조금). 말하는 사람마다 고른 방향이 있으면 말풍선 가장자리에서 그쪽으로 꼬리 길이만큼
  const aim = (b, side, it) => { const tl = Math.max(tailOf(b), 1), d = TAIL_DIR[(W[it.who] || {}).tail];
    if (!d) { b.tx = Math.round(b.x + b.w * (side === 'r' ? 0.7 : side === 'c' ? 0.5 : 0.3)); b.ty = Math.round(b.y + b.h + tl); return; }
    const L = Math.hypot(d[0], d[1]), dx = d[0] / L, dy = d[1] / L, rx = b.w / 2, ry = b.h / 2;   // 말풍선 둘레의 그쪽 자리에서 바깥으로 (납작한 말풍선도 '왼쪽'은 왼쪽 끝에서)
    b.tx = Math.round(b.x + rx + dx * (rx + tl)); b.ty = Math.round(b.y + ry + dy * (ry + tl)); };
  const ps = pg.els.filter(e => e.type === 'panel' && !e.hide && e.w >= 40 && e.h >= 40), boxes = ps.map(e => boxOf(K, e)), ord = readOrder(boxes, O.dir);
  const panels = ord.map(i => ({ el: ps[i], box: boxes[i] })), where = assign(items, panels.length, P.cut, O.even), warn = [], small = []; let grow = null;
  const used = new Set(where.filter(j => j >= 0)).size, left = P.items.length - items.length;
  // 못 넣는 나머지 줄: 앞에서 이어받은 이름이 있으면 그 이름 줄을 앞에 붙여서, 이어서 넣어도 같은 사람 말이 돼요
  const rest = left > 0 ? (P.items[MAX].hd ? P.items[MAX].hd + '\n' : '') + String(raw).replace(/\r\n?/g, '\n').split('\n').slice(P.items[MAX].line).join('\n') : '';
  if (left > 0) warn.push(`대사가 ${P.items.length}줄이라 앞의 ${MAX}줄만 넣어요. 남은 ${left}줄은 넣은 뒤에 이어서 넣을 수 있어요.`);
  if (!panels.length) {   // 컷이 없으면 예전처럼: 화면에 보이는 곳부터 아래로 (좌우 번갈아)
    const gap = Math.round(pg.w * 0.03); let y = Math.round(Math.max(0, K.viewTop()) + gap);
    bubbles.forEach((b, i) => { K.fitText(b); const side = sideOf(items[i], i), cx = side === 'c' ? pg.w / 2 : side === 'r' ? pg.w * 0.72 : pg.w * 0.28;
      b.x = Math.round(clamp(cx - b.w / 2, 4, Math.max(4, pg.w - b.w - 4))); b.y = y; aim(b, side, items[i]); y += b.h + gap + Math.round(pg.w * 0.05); });
    if (y > pg.h && pg.h > pg.w * 1.8) grow = y + gap;   // 긴 페이지(웹툰)는 모자라면 아래로 늘려요
    else if (y > pg.h && bubbles.length) warn.push('페이지 아래로 넘치는 말풍선이 있어요. 컷을 만들어 두면 컷 안에 나눠 넣어요.');
  } else {
    if (P.cut && P.blocks > panels.length) warn.push(`대사 덩어리가 ${P.blocks}개인데 이 페이지의 컷은 ${panels.length}개라서, 남는 덩어리는 마지막 컷에 같이 넣어요.`);
    else if (items.length && used < panels.length) warn.push(`컷 ${panels.length}개 가운데 ${used}개에만 대사가 들어가고 ${panels.length - used}개는 비어요.` + (P.cut && !O.even && P.blocks < panels.length ? " 아래 '빈 컷 없이 나눠 넣기'를 켜면 덩어리를 여러 컷에 나눠요." : ''));
    const gap = Math.max(6, Math.round(pg.w * 0.015));
    panels.forEach(({ box }, j) => {
      const mine = items.map((_, i) => i).filter(i => where[i] === j); if (!mine.length) return;
      const pad = Math.max(6, Math.min(40, Math.min(box.w, box.h) * 0.05)), maxW = (box.w - pad * 2) * (O.alt ? 0.8 : 1), size0 = mine.map(i => bubbles[i].size || 32), sides = mine.map((i, q) => sideOf(items[i], q));
      let r = null, k = 1;
      for (let t = 0; t < 6; t++) {   // 다 안 들어가면 글자를 조금씩 줄여 봐요 (처음 크기의 절반쯤까지)
        mine.forEach((i, q) => { const b = bubbles[i]; b.size = Math.max(8, Math.round(size0[q] * k)); K.fitText(b, maxW); });
        r = stackIn(box, mine.map((i, q) => ({ w: bubbles[i].w, h: bubbles[i].h, tail: tailOf(bubbles[i]), side: sides[q] })), { pad, gap });
        if (r.fits) break; k *= 0.88;
      }
      mine.forEach((i, q) => { const b = bubbles[i]; b.x = Math.round(r.pos[q].x); b.y = Math.round(r.pos[q].y); aim(b, sides[q], items[i]); });
      if (k < 1) small.push(j + 1);
      if (!r.fits) warn.push(`${j + 1}번 컷에는 대사가 다 들어가지 않아 컷 밖으로 조금 넘쳐요. 컷을 키우거나 대사를 다른 컷으로 나눠 주세요.`);
    });
    if (small.length) warn.push(`${small.join(', ')}번 컷은 대사가 많아서 글자를 조금 줄였어요.`);
  }
  return { P, items, bubbles, panels, where, used, warn, grow, who: W, rest, left };
}

// 페이지 그림에 컷 번호와 놓일 말풍선을 작게 그려 보여요
function miniMap(pg, R) {
  const k = Math.min(150 / pg.w, 260 / pg.h), c = h('canvas', { 'aria-label': '놓일 자리 미리 보기', style: 'border:1px solid var(--edge, #555);border-radius:4px;background:#fff;flex:none' }); c.width = Math.max(30, Math.round(pg.w * k)); c.height = Math.max(30, Math.round(pg.h * k));
  const g = c.getContext('2d'), keys = R.P.speakers.map(s => s.key), col = it => (it.who ? DOTS[keys.indexOf(it.who) % DOTS.length] : '#888');
  g.scale(k, k); g.fillStyle = '#fff'; g.fillRect(0, 0, pg.w, pg.h); g.lineWidth = 2 / k; g.strokeStyle = '#999'; g.fillStyle = '#ececec';
  R.panels.forEach(({ box }, j) => { g.fillRect(box.x, box.y, box.w, box.h); g.strokeRect(box.x, box.y, box.w, box.h); g.save(); g.fillStyle = '#666'; g.font = `700 ${Math.round(14 / k)}px sans-serif`; g.textBaseline = 'top'; g.fillText(String(j + 1), box.x + 4 / k, box.y + 3 / k); g.restore(); g.fillStyle = '#ececec'; });
  R.bubbles.forEach((b, i) => { g.fillStyle = col(R.items[i]) + 'cc'; g.beginPath(); g.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2); g.fill(); });
  return c;
}

export function scriptDialog(K) {
  const pg = K.pageOf(); if (!pg) return;
  const O = saved(), twin = innerWidth >= 1100;   // twin: 넓은 화면은 대본 칸과 미리 보기를 나란히 (낮은 화면에서도 미리 보기가 보이게)
  // 처음 넣어 둘 글: 적던 대본, 150줄 넘게 넣고 남은 줄, 그것을 되돌렸으면 대본 전체
  let back0 = draft, how = draft.trim() ? 'draft' : '';
  if (cont) {
    if (draft !== cont.rest) cont = null;   // 남은 줄을 고쳐 적었으면 그냥 적던 대본이에요
    else if (!K.pages().some(holds)) { back0 = cont.full; how = 'undone'; cont = null; }   // 넣은 말풍선이 없어졌으면(되돌리기) 대본 전체를 다시
    else how = 'rest';
  }
  O.plain = back0.trim() ? keep.plain.slice() : [];   // 이 창에서 '이름 아니에요'를 누른 이름 (그 줄은 통째로 대사). 적던 대본과 함께 남아요
  O.says = back0.trim() ? keep.says.slice() : []; O.heads = back0.trim() ? keep.heads.slice() : [];   // 줄마다 고른 '대사로 넣기'·'제목으로 빼기' (줄 글 그대로)
  const kept = () => ({ plain: O.plain.slice(), says: O.says.slice(), heads: O.heads.slice() });
  let moving = false;   // '다음 페이지에서 넣기'로 닫는 중 (알림 없이)
  const ta = h('textarea.text.area', { rows: twin || innerHeight >= 820 ? 10 : 6, 'aria-label': '대사들', spellcheck: false, value: back0, placeholder: '민수: 안녕?\n지은: 오랜만이야.\n\n(빈 줄이나 --- 를 넣으면 다음 컷으로 넘어가요)\nN: 그날 밤.\n민수(속마음): 뭐라고 하지…' });
  const who = {}, prev = h('div', { 'aria-live': 'polite' });   // who: 이 창에서 고른 모양 (말하는 사람 열쇠 → { st, font, color, tail })
  let done = false;
  const check = (label, k, title) => h('label.check', { title }, h('input', { type: 'checkbox', checked: !!O[k], onchange: ev => { O[k] = ev.target.checked; paint(); } }), label);
  const fonts = () => [['keep', '글꼴 그대로'], ...K.FONTS, ...(state.project.fonts || []).map(f => [`"${f.name}"`, f.name])];
  const plan = () => { const P = parseScript(ta.value, { names: O.names, plain: O.plain, says: O.says, heads: O.heads }), W = whoOf(K, P, O); for (const k of Object.keys(who)) if (W[k]) Object.assign(W[k], who[k]); return scriptPlan(K, pg, ta.value, O, W); };
  const paint = () => {
    const R = plan(), keys = R.P.speakers.map(s => s.key), opts = choices(K), bare = it => !it.who && it.kind !== 'nar', noName = R.items.some(bare), col = key => DOTS[keys.indexOf(key) % DOTS.length];
    const named = new Set(parseScript(ta.value, { names: O.names, says: O.says, heads: O.heads }).speakers.map(s => s.key));   // 지금 대본에 나오는 이름만 보여요
    const plainRows = O.plain.filter(n => named.has(n.replace(/\s+/g, ' ').trim().toLowerCase())).map(n => h('p.panel-note', { style: 'margin:2px 0' }, `'${n}: …' 줄은 이름 없이 통째로 대사로 넣어요. `, h('button.btn.small', { onclick: () => { O.plain = O.plain.filter(x => x !== n); paint(); } }, '이름으로 읽기')));
    // 제목·회차 줄과 제목처럼 보이지만 대사로 넣는 줄: 줄마다 '대사로 넣기'·'제목으로 빼기' ('#'로 시작하는 줄이 많으면 한 줄로 묶어요)
    const flip = (ts, say) => { const [from, to] = say ? [O.heads, O.says] : [O.says, O.heads]; for (const t of ts) { const i = from.indexOf(t); if (i >= 0) from.splice(i, 1); else if (!to.includes(t)) to.push(t); } paint(); };
    const counts = a => [...a.reduce((m, t) => m.set(t, (m.get(t) || 0) + 1), new Map())];
    const lineRow = (label, ts, say) => h('div.cs-head', { role: 'listitem', style: 'display:flex;gap:6px;align-items:center;margin:1px 0' }, h('span', { style: 'flex:1;min-width:0;overflow-wrap:anywhere;font-size:calc(12px*var(--fs,1))' }, label),
      h('button.btn.small', { style: 'flex:none', title: say ? '이 줄이 대사라면 눌러요. 말풍선으로 넣어요' : '이 줄이 제목이나 회차 줄이라면 눌러요. 말풍선으로 넣지 않고 다음 컷으로 넘겨요', onclick: () => flip(ts, say) }, say ? '대사로 넣기' : '제목으로 빼기'));
    const q = ([t, n]) => `'${t}'${n > 1 ? ` (${n}줄)` : ''}`;
    const rowsOf = (list, say) => { const c = counts(list), md = c.filter(([t]) => t.startsWith('#')), one = md.length > 3;
      return [...(one ? [lineRow(`${md.slice(0, 2).map(q).join(', ')} 등 '#'로 시작하는 줄 ${md.reduce((n, [, k]) => n + k, 0)}줄`, md.map(([t]) => t), say)] : []), ...c.filter(e => !one || !e[0].startsWith('#')).map(e => lineRow(q(e), [e[0]], say))]; };
    const headRows = rowsOf(R.P.heads, true), alikeRows = rowsOf(R.P.alike, false);
    const lineBox = (label, rows) => h('div', { role: 'list', 'aria-label': label, style: 'max-height:120px;overflow:auto;margin:0 0 4px' }, ...rows);
    const lineNotes = [...(headRows.length ? [h('p.panel-note', { style: 'margin-bottom:2px' }, `제목·회차 줄 ${R.P.heads.length}개는 말풍선으로 넣지 않고 다음 컷으로 넘겨요. 대사인 줄은 '대사로 넣기'를 눌러요.`), lineBox('제목·회차 줄', headRows)] : []),
      ...(alikeRows.length ? [h('p.panel-note', { style: 'margin-bottom:2px' }, `제목처럼 보이지만 대사로 넣는 줄 ${R.P.alike.length}개예요. 제목이나 회차 줄이면 '제목으로 빼기'를 눌러요.`), lineBox('제목처럼 보이는 대사 줄', alikeRows)] : [])];
    if (!R.items.length) { prev.replaceChildren(h('p.panel-note', null, '대사를 적으면 어느 컷에 어떻게 들어가는지 여기에 보여요.'), ...plainRows, ...lineNotes); return; }   // 모두 제목 줄로 읽혀도 고를 수 있게
    const row = key => { const s = R.P.speakers.find(x => x.key === key), c = R.who[key], set = (k, v) => { (who[key] || (who[key] = {}))[k] = v; paint(); }, label = s ? s.name : '이름 없는 대사';
      return h('div.cs-who', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:2px 0' },
        h('span', { style: 'min-width:96px;font-weight:600;font-size:calc(12px*var(--fs,1));display:inline-flex;align-items:center' }, s ? dot(col(key)) : '', `${label} (${s ? s.n : R.items.filter(bare).length})`),
        h('select.text', { 'aria-label': `${label} 말풍선 종류`, style: 'flex:1 1 0;min-width:110px', onchange: ev => set('st', ev.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: c.st === v }, t))),
        h('select.text', { 'aria-label': `${label} 글꼴`, style: 'flex:1 1 0;min-width:90px', onchange: ev => set('font', ev.target.value) }, fonts().map(([v, t]) => h('option', { value: v, selected: (c.font ?? 'keep') === v }, t))),
        s && s.nar ? '' : h('select.text', { 'aria-label': `${label} 꼬리 방향`, title: '말풍선 꼬리가 향할 쪽이에요. 이 사람이 컷의 어느 쪽에 있는지에 맞춰 고르면 다음에도 기억해요', style: 'flex:0 0 auto;width:auto;min-width:0', onchange: ev => set('tail', ev.target.value) }, TAILS.map(([v, t]) => h('option', { value: v, selected: (c.tail || 'auto') === v }, t))),
        h('input', { type: 'color', 'aria-label': `${label} 글자색`, title: '글자색', value: c.color || lookOf(K, pg, c.st || 'def').color || '#111111', onchange: ev => set('color', ev.target.value) }),
        s && doubtful(s) ? h('button.btn.small', { title: s.ind ? `'${s.name}'${jo(s.name, '이/가')} 사람 이름이 아니면 눌러요. 그 들여 쓴 줄을 위 말풍선에 이어 붙여요` : `'${s.name}'${jo(s.name, '이/가')} 사람 이름이 아니라 문장의 앞부분이면 눌러요. 그 줄을 통째로 앞 사람의 대사로 넣어요`, onclick: () => { O.plain.push(s.name); paint(); } }, '이름 아니에요') : ''); };
    const groups = R.panels.length ? R.panels.map((_, j) => [j, R.items.map((it, i) => [it, i]).filter(([, i]) => R.where[i] === j)]).filter(([, l]) => l.length) : [[-1, R.items.map((it, i) => [it, i])]];
    const tag = it => (it.kind === 'nar' ? ' · 해설' : it.kind === 'think' ? ' · 생각' : '');
    const row0 = 'background:var(--panel);';
    prev.replaceChildren(
      R.P.speakers.length ? h('h3.sec', null, '말하는 사람과 말풍선') : '', ...(R.P.speakers.length ? [...keys, ...(noName ? [''] : [])].map(row) : []), ...plainRows,
      h('h3.sec', null, R.panels.length ? `미리 보기 · 대사 ${R.items.length}개를 컷 ${R.used}개에 넣어요${R.used < R.panels.length ? ` (이 페이지 컷 ${R.panels.length}개)` : ''}` : `미리 보기 · 대사 ${R.items.length}개`),
      h('div', { style: 'display:flex;gap:10px;align-items:flex-start' }, miniMap(pg, R),
        h('div.el-list', { role: 'list', 'aria-label': '넣을 대사', style: 'flex:1;max-height:260px;overflow:auto' }, groups.flatMap(([j, l]) => [
          h('div', { style: row0 + 'padding:4px 6px;font-weight:600' }, j < 0 ? '컷이 없어서 화면에 보이는 곳부터 아래로 놓아요' : `${j + 1}번 컷`),
          ...l.map(([it]) => h('div.cs-line', { role: 'listitem', style: row0 + 'padding:2px 6px 2px 14px;white-space:pre-wrap' }, h('span', { style: 'font-size:calc(12px*var(--fs,1));font-weight:600;display:inline-flex;align-items:center' }, it.who ? dot(col(it.who)) : '', (it.name || (it.kind === 'nar' ? '지문' : '이름 없음')) + tag(it)), ' ' + it.text))]))),
      ...lineNotes,
      ...R.warn.map(w => h('p.panel-note', { style: `color:${warnInk()}` }, w)),
      R.panels.length > 1 && R.P.cut && R.P.blocks < R.panels.length ? check('빈 컷 없이 나눠 넣기 (대사가 많은 덩어리를 여러 컷에 고르게)', 'even', '빈 줄·---로 나눈 차례는 그대로 두고, 남는 컷에도 대사를 나눠 넣어요') : '');
  };
  // 대본 파일(.txt): '대본 파일 열기…'로 고르거나 이 창에 끌어다 놓으면 읽어서 칸에 넣어요
  const loadFile = async f => {
    if (!f) return;
    if (!isText(f)) { toast('글자로 된 대본 파일(.txt)만 넣을 수 있어요.'); return; }
    if (f.size > 2e6) { toast('대본 파일이 너무 커요. 2MB까지 넣을 수 있어요.'); return; }
    let t; try { t = await readText(f); } catch (_) { toast('대본 파일을 읽지 못했어요.', 'err'); return; }
    const old = ta.value; ta.value = t.replace(/\r\n?/g, '\n'); paint(); ta.focus();
    toast(`'${f.name}' 대본을 넣었어요.`, '', old.trim() && old !== ta.value ? { label: '되돌리기', run: () => { if (ta.isConnected) { ta.value = old; paint(); } } } : null);
  };
  const fileBtn = h('button.btn.small', { type: 'button', style: 'flex:none', title: '컴퓨터에 있는 대본 파일(.txt)을 골라 칸에 넣어요', onclick: () => { const i = h('input', { type: 'file', accept: '.txt,.text,.md,text/plain' }); i.onchange = () => loadFile(i.files[0]); i.click(); } }, '대본 파일 열기…');
  const said = { draft: '지난번에 적던 대본을 그대로 두었어요. ', rest: `지난번에 넣지 못한 남은 대사 ${cont ? cont.left : 0}줄이에요. `, undone: '앞에서 넣은 말풍선이 페이지에 없어서(되돌리기 등), 대본 전체를 다시 넣어 두었어요. ' }[how];
  const restored = said && back0.trim() ? h('p.panel-note', null, said, h('button.btn.small', { onclick: ev => { ta.value = ''; O.plain = []; O.says = []; O.heads = []; ev.currentTarget.parentNode.remove(); paint(); ta.focus(); } }, '비우기')) : '';
  // 남은 줄을 앞부분이 들어 있는 같은 페이지에 넣으려 하면: 같은 컷에 겹쳐 들어가니 다음 페이지로 가자고 알려요
  const goNext = () => { moving = true; draft = ta.value; keep = kept(); d.close(); nextPage(K, pg); scriptDialog(K); };
  const mine = () => (holds(pg) ? goNext() : ta.focus());   // 창이 열린 채 알림의 '남은 줄 이어서 넣기'를 누르면
  const crowded = how === 'rest' && holds(pg) ? h('p.panel-note', { style: `color:${warnInk()}` }, `이 페이지에는 앞부분 대사 ${cont.n}개가 이미 들어 있어요. 여기에 넣으면 같은 컷에 겹쳐 들어가요. `,
    h('button.btn.small', { title: '다음 페이지로 가서 이 창을 다시 열어요. 다음 페이지가 없으면 같은 컷 모양의 새 페이지를 만들어요', onclick: () => goNext() }, '다음 페이지에서 넣기')) : '';
  let t = 0; ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(paint, 220); });
  const dirSel = h('label.field', { title: '컷을 읽는 차례예요. 일본 만화처럼 오른쪽부터 읽으면 첫 대사가 오른쪽 위 컷에 들어가요.' }, h('span.field-name.w', null, '읽는 차례'), h('select.text', { 'aria-label': '읽는 차례', onchange: ev => { O.dir = ev.target.value; paint(); } }, [['ltr', '왼쪽부터 (웹툰·한국 만화)'], ['rtl', '오른쪽부터 (일본 만화)']].map(([v, tt]) => h('option', { value: v, selected: O.dir === v }, tt))));
  const left = h('div.vid-form', null,
    h('p.dlg-text', null, '대사를 한 줄에 하나씩 적거나 붙여넣으세요. 줄마다 말풍선이 하나씩 생겨요. "민수: 안녕"처럼 앞에 이름을 붙이면 이름은 빼고 대사만 넣고, 말하는 사람마다 말풍선 모양을 정할 수 있어요.'),
    crowded, restored, ta,
    h('div', { style: 'display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center' }, fileBtn, h('span.panel-note', null, '대본 파일(.txt)을 이 창에 끌어다 놓아도 돼요.')),
    h('p.panel-note', null, "빈 줄이나 '---'를 넣으면 다음 컷으로 넘어가요. 없으면 컷마다 고르게 나눠요. '# 1화' 같은 제목 줄은 넣지 않아요. 'N:'이나 '내레이션:'은 해설 상자, 괄호로 감싼 대사와 '민수(속마음): …'·'(속마음) 민수: …'는 생각 말풍선이 돼요. 한 말풍선에 두 줄을 넣으려면 다음 줄을 띄어쓰기로 들여 써요. 문장 속 쌍점(:) 앞이 이름으로 읽히면 '이름 아니에요'를 누르거나 줄 앞에 말하는 사람 이름을 붙여요."),
    h('div.field-row', { style: 'flex-wrap:wrap;gap:4px 14px' }, check('좌우로 번갈아 놓기 (끄면 가운데에 한 줄로)', 'alt'), check('줄 앞의 이름을 말하는 사람으로 읽기', 'names', "끄면 '민수:' 같은 앞부분도 대사로 넣어요")), dirSel);
  const d = dialog({ title: '대사 한꺼번에 넣기', wide: true, body: twin ? h('div', { style: 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:18px;align-items:start' }, left, prev) : h('div.vid-form', null, left, prev),
    onClose: () => { if (live === mine) live = null; if (done || moving) return; draft = ta.value; keep = kept(); if (ta.value.trim() && ta.value !== back0) toast('적던 대본은 남겨 뒀어요. 다시 열면 그대로 있어요.'); },   // Esc·창 바깥·취소로 닫아도 적던 것은 안 사라져요
    buttons: [{ label: '취소' }, { label: '말풍선으로 넣기', primary: true, run: () => {
      const R = plan(); if (!R.items.length) { toast('대사를 적어 주세요.'); return false; }
      const mem = { ...O.who }; for (const s of R.P.speakers) mem[s.key] = R.who[s.key]; const ks = Object.keys(mem); for (const k of ks.slice(0, Math.max(0, ks.length - 80))) delete mem[k];   // 사람마다 고른 모양은 다음에도 (최근 80명)
      settings.set('cutScript', { alt: O.alt, names: O.names, dir: O.dir, even: O.even, who: mem });
      pg.els.push(...R.bubbles); if (R.grow) pg.h = R.grow;
      K.setSel(R.bubbles.map(b => b.id)); K.commit(`대사 ${R.bubbles.length}개 넣기`);
      done = true; draft = R.rest;   // 못 넣은 나머지 줄은 다음에 열 때 들어 있어요
      cont = R.left > 0 ? { ids: new Set(R.bubbles.map(b => b.id)), full: ta.value, rest: R.rest, n: R.bubbles.length, left: R.left } : null;
      keep = R.left > 0 ? kept() : { plain: [], says: [], heads: [] };
      const into = R.used > 1 ? `컷 ${R.used}개에 나눠 ` : '';
      // '남은 줄 이어서 넣기': 앞부분을 넣은 페이지에 있으면 다음 페이지로 가서(없으면 같은 컷 모양으로 새로 만들어) 창을 열어요
      if (R.left > 0) toast(`말풍선 ${R.bubbles.length}개를 ${into}넣었어요. 남은 ${R.left}줄은 넣지 않았어요. '남은 줄 이어서 넣기'를 누르면 다음 페이지에서 이어서 넣어요.`, '', { label: '남은 줄 이어서 넣기', run: () => { if (live) { live(); return; } const at = K.pageOf(); if (holds(at)) nextPage(K, at); scriptDialog(K); } });
      else toast(`말풍선 ${R.bubbles.length}개를 ${into}넣었어요. 끌어서 자리를 잡고, 꼬리의 노란 점을 말하는 사람 쪽으로 돌려 주세요.`);
    } }] });
  if (twin) d.el.style.width = 'min(1180px, calc(100vw - 48px))';
  live = mine;
  const back = d.el.parentNode || d.el;   // 창 둘레의 어두운 바탕에 놓아도 돼요
  back.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  back.addEventListener('drop', e => { const fs = e.dataTransfer ? [...e.dataTransfer.files] : []; if (!fs.length) return; e.preventDefault(); e.stopPropagation(); loadFile(fs.find(isText) || fs[0]); });
  paint(); setTimeout(() => ta.focus(), 30);
}
