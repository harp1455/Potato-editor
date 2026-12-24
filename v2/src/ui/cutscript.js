// 대사 한꺼번에 넣기 창 (컷 작업실): 붙여넣은 대본을 읽어 말하는 사람마다 말풍선 모양을 정하고, 컷을 읽는 차례대로 나눠 넣어요.
// 넣기 전에 어느 컷에 어떤 대사가 들어가는지 미리 보여 주고, 넣는 것은 되돌리기 한 번이에요. 컷 작업실의 도구는 K로 받아요 (서로 불러 쓰는 고리를 피해서)
import { h, clamp } from './dom.js';
import { settings } from '../core/settings.js';
import { state } from '../core/store.js';
import { dialog, toast } from './overlay.js';
import { parseScript, readOrder, assign, stackIn } from '../core/script.js';

const MAX = 150;   // 한 번에 넣는 대사
const STY0 = ['def', 'p2', 'p1', 'p8'];   // 말하는 사람 차례대로 처음 고르는 종류: 기본 → 둥근 네모 → 각진 대사 → 스케치
const NAR_ST = 'p10';   // 해설 (네모 상자, 꼬리 없음)
const THINK = { shape: 'cloud', tailKind: 'dots', tail: true };   // 괄호 대사는 그 사람 모양 그대로 구름 말풍선으로
const DOTS = ['#4b9fe8', '#e0458f', '#2fae6a', '#e8862a', '#8a63d2', '#c9a227', '#3fb7c4', '#9b6b3d'];
const saved = () => ({ alt: true, names: true, dir: 'ltr', who: {}, ...(settings.get('cutScript') || {}) });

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
  const P = parseScript(raw, { names: O.names }), items = P.items.slice(0, MAX), W = who || whoOf(K, P, O), start = O.dir === 'rtl' ? 'r' : 'l', end = start === 'l' ? 'r' : 'l';
  const order = new Map(P.speakers.filter(s => !s.nar).map((s, i) => [s.key, i]));
  const bubbles = items.map(it => { const c = W[it.who] || W[''], b = K.newBubble(pg, { x: 0, y: 0, w: Math.round(pg.w * 0.3), h: Math.round(pg.w * 0.174) });
    Object.assign(b, lookOf(K, pg, c.st || 'def')); if (it.kind === 'think') Object.assign(b, THINK);
    if (c.font != null && c.font !== 'keep') b.font = c.font; if (c.color) b.color = c.color; b.text = it.text; b.auto = true; return b; });
  const sideOf = (it, q) => (!O.alt ? 'c' : it.kind === 'nar' ? start : order.has(it.who) ? (order.get(it.who) % 2 ? end : start) : q % 2 ? end : start);
  const tailOf = b => (b.tail ? Math.round(Math.min(b.h * 0.3, pg.w * 0.06)) : 0);
  const aim = (b, side) => { const tl = tailOf(b); b.tx = Math.round(b.x + b.w * (side === 'r' ? 0.7 : side === 'c' ? 0.5 : 0.3)); b.ty = Math.round(b.y + b.h + Math.max(tl, 1)); };
  const ps = pg.els.filter(e => e.type === 'panel' && !e.hide && e.w >= 40 && e.h >= 40), boxes = ps.map(e => boxOf(K, e)), ord = readOrder(boxes, O.dir);
  const panels = ord.map(i => ({ el: ps[i], box: boxes[i] })), where = assign(items, panels.length, P.cut), warn = [], small = []; let grow = null;
  if (P.items.length > MAX) warn.push(`대사가 ${P.items.length}줄이라 앞의 ${MAX}줄만 넣어요.`);
  if (!panels.length) {   // 컷이 없으면 예전처럼: 화면에 보이는 곳부터 아래로 (좌우 번갈아)
    const gap = Math.round(pg.w * 0.03); let y = Math.round(Math.max(0, K.viewTop()) + gap);
    bubbles.forEach((b, i) => { K.fitText(b); const side = sideOf(items[i], i), cx = side === 'c' ? pg.w / 2 : side === 'r' ? pg.w * 0.72 : pg.w * 0.28;
      b.x = Math.round(clamp(cx - b.w / 2, 4, Math.max(4, pg.w - b.w - 4))); b.y = y; aim(b, side); y += b.h + gap + Math.round(pg.w * 0.05); });
    if (y > pg.h && pg.h > pg.w * 1.8) grow = y + gap;   // 긴 페이지(웹툰)는 모자라면 아래로 늘려요
    else if (y > pg.h && bubbles.length) warn.push('페이지 아래로 넘치는 말풍선이 있어요. 컷을 만들어 두면 컷 안에 나눠 넣어요.');
  } else {
    if (P.cut && P.blocks > panels.length) warn.push(`대사 덩어리가 ${P.blocks}개인데 이 페이지의 컷은 ${panels.length}개라서, 남는 덩어리는 마지막 컷에 같이 넣어요.`);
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
      mine.forEach((i, q) => { const b = bubbles[i]; b.x = Math.round(r.pos[q].x); b.y = Math.round(r.pos[q].y); aim(b, sides[q]); });
      if (k < 1) small.push(j + 1);
      if (!r.fits) warn.push(`${j + 1}번 컷에는 대사가 다 들어가지 않아 컷 밖으로 조금 넘쳐요. 컷을 키우거나 대사를 다른 컷으로 나눠 주세요.`);
    });
    if (small.length) warn.push(`${small.join(', ')}번 컷은 대사가 많아서 글자를 조금 줄였어요.`);
  }
  return { P, items, bubbles, panels, where, warn, grow, who: W };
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
  const O = saved(), ta = h('textarea.text.area', { rows: 10, 'aria-label': '대사들', spellcheck: false, placeholder: '민수: 안녕?\n지은: 오랜만이야.\n\n(빈 줄이나 --- 를 넣으면 다음 컷으로 넘어가요)\nN: 그날 밤.\n민수: (뭐라고 하지…)' });
  const who = {}, prev = h('div', { 'aria-live': 'polite' });   // who: 이 창에서 고른 모양 (말하는 사람 열쇠 → { st, font, color })
  const check = (label, k, title) => h('label.check', { title }, h('input', { type: 'checkbox', checked: !!O[k], onchange: ev => { O[k] = ev.target.checked; paint(); } }), label);
  const fonts = () => [['keep', '글꼴 그대로'], ...K.FONTS, ...(state.project.fonts || []).map(f => [`"${f.name}"`, f.name])];
  const plan = () => { const P = parseScript(ta.value, { names: O.names }), W = whoOf(K, P, O); for (const k of Object.keys(who)) if (W[k]) Object.assign(W[k], who[k]); return scriptPlan(K, pg, ta.value, O, W); };
  const paint = () => {
    const R = plan(), keys = R.P.speakers.map(s => s.key), opts = choices(K), noName = R.items.some(it => !it.who);
    if (!R.items.length) { prev.replaceChildren(h('p.panel-note', null, '대사를 적으면 어느 컷에 어떻게 들어가는지 여기에 보여요.')); return; }
    const row = key => { const s = R.P.speakers.find(x => x.key === key), c = R.who[key], set = (k, v) => { (who[key] || (who[key] = {}))[k] = v; paint(); }, label = s ? s.name : '이름 없는 대사';
      return h('div.cs-who', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:2px 0' },
        h('span', { style: `min-width:96px;font-weight:600;color:${s ? DOTS[keys.indexOf(key) % DOTS.length] : 'inherit'}` }, `${label} (${s ? s.n : R.items.filter(it => !it.who).length})`),
        h('select.text', { 'aria-label': `${label} 말풍선 종류`, style: 'flex:1;min-width:120px', onchange: ev => set('st', ev.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: c.st === v }, t))),
        h('select.text', { 'aria-label': `${label} 글꼴`, style: 'flex:1;min-width:100px', onchange: ev => set('font', ev.target.value) }, fonts().map(([v, t]) => h('option', { value: v, selected: (c.font ?? 'keep') === v }, t))),
        h('input', { type: 'color', 'aria-label': `${label} 글자색`, title: '글자색', value: c.color || lookOf(K, pg, c.st || 'def').color || '#111111', onchange: ev => set('color', ev.target.value) })); };
    const groups = R.panels.length ? R.panels.map((_, j) => [j, R.items.map((it, i) => [it, i]).filter(([, i]) => R.where[i] === j)]).filter(([, l]) => l.length) : [[-1, R.items.map((it, i) => [it, i])]];
    const tag = it => (it.kind === 'nar' ? ' · 해설' : it.kind === 'think' ? ' · 생각' : '');
    prev.replaceChildren(
      R.P.speakers.length ? h('h3.sec', null, '말하는 사람과 말풍선') : '', ...(R.P.speakers.length ? [...keys, ...(noName ? [''] : [])].map(row) : []),
      h('h3.sec', null, R.panels.length ? `미리 보기 · 컷 ${R.panels.length}개에 대사 ${R.items.length}개` : `미리 보기 · 대사 ${R.items.length}개`),
      h('div', { style: 'display:flex;gap:10px;align-items:flex-start' }, miniMap(pg, R),
        h('div.el-list', { role: 'list', 'aria-label': '넣을 대사', style: 'flex:1;max-height:260px;overflow:auto' }, groups.flatMap(([j, l]) => [
          h('div', { style: 'padding:4px 6px;font-weight:600;opacity:.8' }, j < 0 ? '컷이 없어서 화면에 보이는 곳부터 아래로 놓아요' : `${j + 1}번 컷`),
          ...l.map(([it]) => h('div.cs-line', { role: 'listitem', style: 'padding:2px 6px 2px 14px;white-space:pre-wrap' }, h('small', { style: `color:${it.who ? DOTS[keys.indexOf(it.who) % DOTS.length] : 'inherit'};opacity:.9` }, (it.name || '이름 없음') + tag(it)), ' ' + it.text))]))),
      ...R.warn.map(w => h('p.panel-note', { style: 'color:#e8862a' }, w)));
  };
  let t = 0; ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(paint, 220); });
  const dirSel = h('label.field', { title: '컷을 읽는 차례예요. 일본 만화처럼 오른쪽부터 읽으면 첫 대사가 오른쪽 위 컷에 들어가요.' }, h('span.field-name.w', null, '읽는 차례'), h('select.text', { 'aria-label': '읽는 차례', onchange: ev => { O.dir = ev.target.value; paint(); } }, [['ltr', '왼쪽부터 (웹툰·한국 만화)'], ['rtl', '오른쪽부터 (일본 만화)']].map(([v, tt]) => h('option', { value: v, selected: O.dir === v }, tt))));
  dialog({ title: '대사 한꺼번에 넣기', wide: true, body: h('div.vid-form', null,
    h('p.dlg-text', null, '대사를 한 줄에 하나씩 적거나 붙여넣으세요. 줄마다 말풍선이 하나씩 생겨요. "민수: 안녕"처럼 앞에 이름을 붙이면 이름은 빼고 대사만 넣고, 말하는 사람마다 말풍선 모양을 정할 수 있어요.'),
    ta,
    h('p.panel-note', null, "빈 줄이나 '---'를 넣으면 다음 컷으로 넘어가요. 없으면 컷마다 고르게 나눠요. 'N:'이나 '내레이션:'은 해설 상자, 괄호로 감싼 대사는 생각 말풍선이 돼요. 한 말풍선에 두 줄을 넣으려면 다음 줄을 띄어쓰기로 들여 써요."),
    h('div.field-row', { style: 'flex-wrap:wrap;gap:4px 14px' }, check('좌우로 번갈아 놓기 (끄면 가운데에 한 줄로)', 'alt'), check('줄 앞의 이름을 말하는 사람으로 읽기', 'names', "끄면 '민수:' 같은 앞부분도 대사로 넣어요")), dirSel,
    prev),
    buttons: [{ label: '취소' }, { label: '말풍선으로 넣기', primary: true, run: () => {
      const R = plan(); if (!R.items.length) { toast('대사를 적어 주세요.'); return false; }
      const mem = { ...O.who }; for (const s of R.P.speakers) mem[s.key] = R.who[s.key]; const ks = Object.keys(mem); for (const k of ks.slice(0, Math.max(0, ks.length - 80))) delete mem[k];   // 사람마다 고른 모양은 다음에도 (최근 80명)
      settings.set('cutScript', { alt: O.alt, names: O.names, dir: O.dir, who: mem });
      pg.els.push(...R.bubbles); if (R.grow) pg.h = R.grow;
      K.setSel(R.bubbles.map(b => b.id)); K.commit(`대사 ${R.bubbles.length}개 넣기`);
      toast(`말풍선 ${R.bubbles.length}개를 ${R.panels.length > 1 ? `컷 ${new Set(R.where).size}개에 나눠 ` : ''}넣었어요. 끌어서 자리를 잡고, 꼬리의 노란 점을 말하는 사람 쪽으로 돌려 주세요.`);
    } }] });
  paint(); setTimeout(() => ta.focus(), 30);
}
