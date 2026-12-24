// 대사 한꺼번에 넣기의 셈 (화면 없이): 붙여넣은 대본을 읽고, 컷을 읽는 차례로 늘어놓고, 컷 안에 말풍선 자리를 잡아요.
//  - 줄마다 말풍선 하나. 'A: 안녕', '민수 : 안녕', '민수：안녕', '[민수] 안녕'의 이름은 떼어 말하는 사람으로 기억해요
//  - 'N:'·'내레이션:'은 해설 상자, 괄호로 감싼 '(…)'는 생각 말풍선
//  - 빈 줄이나 '---'(또는 '#2', '2컷')은 다음 컷. 다음 줄을 더 들여 쓰면 앞 말풍선에 이어지는 줄이에요

const NAR = /^(n|na|nar|narr|narration|narrator|내레이션|나레이션|해설|자막|설명)$/i;   // 해설 상자로 넣을 이름
const THINK = /^(독백|생각|속마음|마음의 ?소리)$/;   // 이름 자리에 이것이 오면 생각 말풍선
const NOTE_THINK = /생각|속마음|독백|마음/;   // '민수(속마음): …'
const SEP = /^\s*(?:-{3,}|={3,}|—{2,}|_{3,}|\*{3,}|#\s*\d+\s*|\[?\s*(?:컷|panel|Panel|PANEL)\s*\d+\s*\]?|\[?\s*\d+\s*(?:컷|번\s*컷)\s*\]?)\s*$/;
const BAD = '\\s:：\\[\\]【】()（）「」『』"\'“”‘’<>/';
const WORD = `[^${BAD}]{1,12}`;
// 이름: 대사 (이름은 한두 낱말, 쌍점 뒤는 비어도 돼요: '민수:' 다음 줄부터 민수의 대사)
const CO = new RegExp(`^(${WORD}(?: ${WORD})?)\\s*(?:[(（]\\s*([^)）\\n]{1,10}?)\\s*[)）])?\\s*[:：]\\s*(.*)$`);
const BR = /^[[【]\s*([^\]】\n]{1,16}?)\s*[\]】]\s*[:：]?\s*(.*)$/;   // [민수] 대사
const QUOTES = [['"', '"'], ['“', '”'], ['\'', '\''], ['‘', '’'], ['「', '」'], ['『', '』']];
const unquote = t => { for (const [a, b] of QUOTES) if (t.length > 1 && t.startsWith(a) && t.endsWith(b) && !t.slice(1, -1).includes(b)) return t.slice(1, -1).trim(); return t; };
// 통째로 괄호에 싸인 대사만 생각이에요 ('(웃음) 그래?'는 아니에요)
const thought = t => { const m = /^[(（]([\s\S]*)[)）]$/.exec(t); return m && !/[)）]/.test(m[1]) ? m[1].trim() : null; };
const keyOf = n => n.replace(/\s+/g, ' ').trim().toLowerCase();
const indent = s => (/^[\t \u3000]*/.exec(s)[0].replace(/\t/g, '    ').length);

// 한 줄에서 이름 떼기. 시각(10:30)·주소(http://)·숫자만인 이름은 이름이 아니에요
function nameOf(line) {
  const t = line.trim(); let m = BR.exec(t);
  if (m) return { name: m[1].trim(), note: '', text: m[2] };
  m = CO.exec(t); if (!m) return null;
  const name = m[1].trim(), text = m[3];
  if (/^\d+$/.test(name.replace(/\s/g, '')) || (/\d$/.test(name) && /^\d/.test(text)) || /^\/\//.test(text) || name.length > 14) return null;
  return { name, note: (m[2] || '').trim(), text };
}

// 대본 읽기. o.names = false면 이름을 떼지 않아요 (줄 전체가 대사).
// 돌려주는 것: { items: [{ text, who: 이름 열쇠('' = 이름 없음), name, kind: 'say' | 'nar' | 'think', blk: 몇 번째 덩어리 }], speakers: [{ key, name, n, nar }], blocks: 덩어리 수, cut: 컷 나누기를 적었는지 }
export function parseScript(raw, o = {}) {
  const names = o.names !== false, items = [], speakers = new Map(); let blk = 0, seen = false, last = 'none', cur = null, prev = null;
  const lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n');
  const brk = n => { if (seen) blk += n; };   // 첫 대사 앞의 나누기는 셈하지 않아요
  for (const L of lines) {
    if (!L.trim()) { if (last === 'text') { brk(1); last = 'blank'; } prev = null; continue; }   // 빈 줄 여러 개는 한 번만
    if (SEP.test(L)) { if (last !== 'blank') brk(1); last = 'sep'; prev = null; continue; }   // 빈 줄 바로 뒤의 '---'는 같은 나누기
    // 앞 말풍선보다 더 들여 쓴 줄은 그 말풍선의 다음 줄이에요
    if (prev && last === 'text' && indent(L) > prev.ind) { prev.it.text += '\n' + L.trim(); continue; }
    let text = L.trim(), who = cur, kind = 'say';
    const nm = names ? nameOf(L) : null;
    if (nm) {
      if (!nm.text.trim()) { cur = { name: nm.name, note: nm.note }; prev = null; continue; }   // '민수:'만 있는 줄: 다음 줄부터 민수
      who = { name: nm.name, note: nm.note }; cur = who; text = nm.text.trim();
    }
    text = unquote(text);
    const th = thought(text); if (th != null) { text = th; kind = 'think'; }
    if (who && (NOTE_THINK.test(who.note) || THINK.test(who.name))) kind = 'think';
    if (who && NAR.test(who.name)) kind = 'nar';
    if (!text) continue;
    const key = who && !THINK.test(who.name) ? keyOf(who.name) : '';
    if (key && !speakers.has(key)) speakers.set(key, { key, name: who.name, n: 0, nar: kind === 'nar' });
    if (key) speakers.get(key).n++;
    const it = { text, who: key, name: key ? speakers.get(key).name : '', kind, blk };
    items.push(it); prev = { it, ind: indent(L) }; seen = true; last = 'text';
  }
  return { items, speakers: [...speakers.values()], blocks: items.length ? items.at(-1).blk + 1 : 0, cut: items.some(i => i.blk > 0) };
}

// 컷을 읽는 차례로: 위에서 아래로 줄을 묶고(세로로 반 넘게 겹치면 같은 줄), 줄 안에서는 왼쪽부터(dir = 'rtl'이면 오른쪽부터).
// 왼쪽 큰 컷 + 오른쪽 두 컷처럼 키가 다른 컷도 같은 줄로 묶여서 큰 컷 → 오른쪽 위 → 오른쪽 아래 차례예요
// boxes: [{ x, y, w, h }] (돌린 컷은 둘레 상자). 돌려주는 것: 차례대로 늘어놓은 boxes의 번호
export function readOrder(boxes, dir = 'ltr') {
  const idx = boxes.map((_, i) => i).sort((a, b) => boxes[a].y - boxes[b].y || boxes[a].x - boxes[b].x), rows = [];
  for (const i of idx) {
    const b = boxes[i], row = rows.find(r => { const a = boxes[r[0]], ov = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return ov > Math.min(a.h, b.h) * 0.5; });
    if (row) row.push(i); else rows.push([i]);
  }
  rows.sort((r, q) => Math.min(...r.map(i => boxes[i].y)) - Math.min(...q.map(i => boxes[i].y)));
  const s = dir === 'rtl' ? -1 : 1;
  return rows.flatMap(r => r.sort((a, b) => s * ((boxes[a].x + boxes[a].w / 2) - (boxes[b].x + boxes[b].w / 2)) || boxes[a].y - boxes[b].y));
}

// 대사마다 몇 번째 컷에 들어갈지: 컷 나누기를 적었으면 덩어리 차례대로(컷보다 많으면 남는 것은 마지막 컷에), 아니면 컷마다 고르게 나눠요
export function assign(items, n, cut) {
  if (!n) return items.map(() => -1);
  if (cut) return items.map(it => Math.min(it.blk, n - 1));
  return items.map((_, i) => Math.min(n - 1, Math.floor(i * n / items.length)));
}

// 컷(region) 안에 위에서 아래로 겹치지 않게 놓기. items: [{ w, h, tail: 꼬리 길이, side: 'l' | 'r' | 'c' }]
// 먼저 한 줄씩 차례로 쌓아 보고, 모자라면 좌우가 겹치지 않는 것끼리 엇갈려 올려요 (그래도 읽는 차례는 위에서 아래로).
// 돌려주는 것: { pos: [{ x, y }], fits: 컷 안에 다 들어갔는지, bottom: 맨 아래 }
export function stackIn(region, items, o = {}) {
  const pad = o.pad ?? Math.max(6, Math.min(40, Math.min(region.w, region.h) * 0.05)), gap = o.gap ?? 12;
  const x0 = region.x + pad, x1 = region.x + region.w - pad, top = region.y + pad, bot = region.y + region.h - pad;
  const xOf = it => { if (it.w >= x1 - x0) return region.x + (region.w - it.w) / 2; return it.side === 'r' ? x1 - it.w : it.side === 'c' ? (x0 + x1 - it.w) / 2 : x0; };
  const foot = it => it.h + (it.tail || 0), wide = items.some(it => it.w > x1 - x0 + 0.5);
  // 1) 차례로 쌓기: 남는 곳이 있으면 사이를 조금 넓혀요
  const sum = items.reduce((a, it) => a + foot(it), 0) + gap * Math.max(0, items.length - 1);
  if (sum <= bot - top && !wide) {
    const g = gap + (items.length > 1 ? Math.min(gap * 1.5, (bot - top - sum) / items.length) : 0); let y = top;
    return { pos: items.map(it => { const p = { x: xOf(it), y }; y += foot(it) + g; return p; }), fits: true, bottom: top + sum };
  }
  // 2) 엇갈려 쌓기: 앞 것보다 조금이라도 아래, 좌우로 겹치는 것보다는 완전히 아래
  const pos = [];
  items.forEach((it, i) => {
    const x = xOf(it); let y = i ? pos[i - 1].y + items[i - 1].h * 0.35 : top;
    for (let j = 0; j < i; j++) if (x < pos[j].x + items[j].w + gap && pos[j].x < x + it.w + gap) y = Math.max(y, pos[j].y + foot(items[j]) + gap);
    pos.push({ x, y });
  });
  const bottom = Math.max(top, ...items.map((it, i) => pos[i].y + foot(it)));
  return { pos, fits: bottom <= bot + 0.5 && !wide, bottom };
}
