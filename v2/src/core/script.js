// 대사 한꺼번에 넣기의 셈 (화면 없이): 붙여넣은 대본을 읽고, 컷을 읽는 차례로 늘어놓고, 컷 안에 말풍선 자리를 잡아요.
//  - 줄마다 말풍선 하나. 'A: 안녕', '민수 : 안녕', '민수：안녕', '[민수] 안녕'의 이름은 떼어 말하는 사람으로 기억해요
//  - AI가 쓴 꼴의 줄머리('- 민수:', '1. 민수:', '**민수:**')는 떼고 이름을 읽어요
//  - 'N:'·'내레이션:'은 해설 상자, 괄호로 감싼 '(…)'는 생각 말풍선. '민수(속마음):', '(속마음) 민수:', '민수: (속마음) …', '(생각) …'도 생각 말풍선
//  - 빈 줄이나 '---'(또는 '#2', '2컷')은 다음 컷. '# 1화'·'1화'·'S#3' 같은 제목·회차 줄도 말풍선으로 넣지 않고 다음 컷으로 읽어요
//    ('씬 2'·'1화'·'제2화 만남'처럼 헷갈리는 꼴은 대본 맨 앞이나 빈 줄·나누기 바로 뒤에 올 때만. 앞 대사에 이어진 줄과 '민수:' 다음 줄은 대사)
//  - 다음 줄을 더 들여 쓰면 앞 말풍선에 이어지는 줄이에요 (이름이 붙은 줄은 들여 써도 새 말풍선)
//  - 대사 없이 '[문이 열린다]'만 있는 줄은 이름이 아니라 지문이라 해설 상자로 넣어요

const NAR = /^(n|na|nar|narr|narration|narrator|내레이션|나레이션|해설|자막|설명|지문)$/i;   // 해설 상자로 넣을 이름
const THINK = /^(독백|생각|속마음|속으로|마음의 ?소리)$/;   // 이름 자리에 이것이 오면 생각 말풍선
const NOTE_THINK = /생각|속마음|속으로|독백|마음/;   // '민수(속마음): …', '민수 (속으로): …'
// 줄 앞이나 대사 앞에 붙인 생각 표시: '(속마음) 민수: …', '민수: (속마음) …', '[생각] …'
const THINK_TAG = /^[(（[【]\s*(?:독백|생각|속마음|속으로|마음의 ?소리|마음 ?속)\s*[)）\]】]\s*/;
const SEP = /^\s*(?:-{3,}|(?:- ){2,}-|={3,}|—{2,}|_{3,}|\*{3,}|(?:\* ){2,}\*|#\s*\d+\s*|\[?\s*(?:컷|panel|Panel|PANEL)\s*\d+\s*\]?|\[?\s*\d+\s*(?:컷|번\s*컷)\s*\]?)\s*$/;
// 제목·회차 줄: '# 1화', '#1화', '## 체육관', '1화', '제2화 만남', '1화. 만남', '<2화>', '[3화]', '(2화)', 'S#3', 'S#1. 체육관', '씬 2', 'EP.1', 'Chapter 1'
// 짧고 문장처럼 끝나지 않는 줄만이에요: '제 2화 같은 소리 하네', '장면 3 다시 찍자', '씬 3 다시 찍어 줘', '(1화에서 처음 만났을 때부터 좋아했어)'는 대사
const HEAD_MD = /^#{1,6}(?:\s+\S|\s*\d+\s*화(?=[\s.:：\-–—|]|$))/;   // 마크다운 제목 ('# 1화', 띄어 쓰지 않은 '#1화')
const HEAD = /^(?:S\s*#\s*\d+|제\s*\d+\s*화|\d+\s*화(?=\s*(?:[.:：\-–—|]|$))|(?:씬|장면|scene|ep|episode|에피소드|chapter|챕터)\s*[.#]?\s*\d+)(?=[\s.:：\-–—|]|$)(.*)$/i;
const BOX = /^[<〈《[【]([^<>〈〉《》[\]【】()（）]{0,30})[>〉》\]】]$/;   // '<2화>', '[3화 그날의 약속]' (괄호 '( )'는 생각 말풍선이라 빼요)
const PAREN = /^[(（]\s*(?:제\s*)?\d+\s*화\s*[)）]$/;   // '(2화)'처럼 회차만 괄호에 싼 줄
// 문장처럼 끝나는 말: 물음표·느낌표·말줄임, '~다·요·야·해·네·자·어·봐·줘…'로 끝나는 말, '좋더라·어때·하지 마·보러 가·하고 와·가자고·찍어라·다시 하면·찍을 때·했음' ('남자·바다·편지' 같은 낱말은 빼요)
const ENDS = /(?:[?!？！…~～]|\.{2,}|[다요야해네자지까냐니어아죠래걸군데게봐줘]\.?|더라|어때|거든|(?:^|\s)[가와마]|(?:들어|나|올라|내려|돌아|따라|넘어|다녀)[가와]|지 ?마|[자다라냐]고|[어아해여봐와줘거]라|(?:하|보|오|되|으|다)면|[을할볼갈될올] ?때|(?:했|봤|갔|왔|됐|였|었|았|겠|좋|있|없|싫)음)$/, NOUN_END = /(?:남자|여자|바다|편지|반지)$/;
const EN = /\b(?:i|you|we|he|she|they|is|was|are|were|am|do|does|did|don't|can't|won't|let's|it's|i'm|will|would|can|could|should)\b/i;   // 'Episode 5 was great'
const sentence = t => { t = t.trim(); return ENDS.test(t) && !NOUN_END.test(t); };
// 제목·회차 줄인지: 0 아니에요, 1 대본 맨 앞이나 빈 줄·나누기 바로 뒤일 때만 제목 ('씬 2', '1화', '제2화 만남' — 대답이나 이어지는 말일 수도 있어요),
// 2 어디서나 제목 ('# 1화', '<2화>', '(2화)', 'S#3', 'S#1. 체육관', '1화 - 첫 만남'처럼 대사로는 안 쓰는 꼴)
function titleKind(t) {
  t = t.trim(); if (HEAD_MD.test(t) || PAREN.test(t)) return 2;
  if (t.length > 32) return 0;
  let m = BOX.exec(t); if (m) return /\d+\s*화/.test(m[1]) && !sentence(m[1]) ? 2 : 0;
  m = HEAD.exec(t); if (!m || sentence(m[1])) return 0;
  const tail = m[1].trim(), cut = /^[.:：\-–—|]/.test(tail), rest = tail.replace(/^[.:：\-–—|]+\s*/, '');
  if (!cut && EN.test(tail)) return 0;
  if (/^S\s*#/i.test(t) && !tail) return 2;
  return cut && rest ? 2 : 1;   // 'S#2 체육관'·'씬 2 체육관'처럼 띄어 쓰기만 한 꼴은 1
}
const isTitle = t => titleKind(t) > 0;
const BAD = '\\s:：\\[\\]【】()（）「」『』"\'“”‘’<>/';
const WORD = `[^${BAD}]{1,12}`;
// 이름: 대사 (이름은 한두 낱말, 쌍점 뒤는 비어도 돼요: '민수:' 다음 줄부터 민수의 대사)
const CO = new RegExp(`^(${WORD}(?: ${WORD})?)\\s*(?:[(（]\\s*([^)）\\n]{1,10}?)\\s*[)）])?\\s*[:：]\\s*(.*)$`);
const BR = /^[[【]\s*([^\]】\n]{1,16}?)\s*[\]】]\s*[:：]?\s*(.*)$/;   // [민수] 대사
// AI가 쓴 대본의 줄머리: 목록 기호('- ', '* ', '• '), 번호('1. ', '2) ', '(3) ', '①'), 굵게('**민수:**', '**민수**:')
const LEAD = /^(?:[-*+•·▪◦‣–—]\s+|[•·▪◦‣]\s*|\d{1,3}\.\s+|\(?\d{1,3}\)\s*|[①-⑳]\s*)/;
const BOLD = /^\*\*([^*\n]{1,24}?)\*\*/;
const QUOTES = [['"', '"'], ['“', '”'], ['\'', '\''], ['‘', '’'], ['「', '」'], ['『', '』']];
const unquote = t => { for (const [a, b] of QUOTES) if (t.length > 1 && t.startsWith(a) && t.endsWith(b) && !t.slice(1, -1).includes(b)) return t.slice(1, -1).trim(); return t; };
// 통째로 괄호에 싸인 대사만 생각이에요 ('(웃음) 그래?'는 아니에요)
const thought = t => { const m = /^[(（]([\s\S]*)[)）]$/.exec(t); return m && !/[)）]/.test(m[1]) ? m[1].trim() : null; };
// 앞에 붙은 생각 표시를 떼요 (떼고 남는 글이 없으면 그대로)
const thinkTag = t => { const m = THINK_TAG.exec(t); return m && t.slice(m[0].length).trim() ? t.slice(m[0].length).trim() : null; };
const keyOf = n => n.replace(/\s+/g, ' ').trim().toLowerCase();
const indent = s => (/^[\t \u3000]*/.exec(s)[0].replace(/\t/g, '    ').length);
// 대괄호만 있는 줄이 이름보다 지문 같은지: 띄어 쓴 말, '~다'·'.'·'!'로 끝나는 말, 긴 말
const stagey = n => /\s/.test(n) || /[다요.!?…~]$/.test(n) || n.length > 8;

// 한 줄에서 이름 떼기. 시각(10:30)·주소(http://)·숫자만인 이름은 이름이 아니에요
// 줄머리(목록 기호·번호·굵게)와 줄 앞의 생각 표시는 떼고 읽어요. plain: 이름이 아니라고 고른 이름 열쇠 (그 줄은 통째로 대사)
function nameOf(line, plain) {
  let t = line.trim(), think = false;
  for (let k = 0; k < 3; k++) {   // '- **(속마음) 민수:**'처럼 겹쳐 붙어도
    let u = t.replace(LEAD, '').replace(BOLD, '$1').trim(); const th = thinkTag(u); if (th != null) { think = true; u = th; }
    if (u === t) break; t = u;
  }
  const no = n => plain && plain.has(keyOf(n));
  let m = BR.exec(t);
  if (m) return no(m[1]) ? null : { name: m[1].trim(), note: think ? '속마음' : '', text: m[2], br: true };
  m = CO.exec(t); if (!m) return null;
  const name = m[1].trim(), text = m[3];
  if (/^\d+$/.test(name.replace(/\s/g, '')) || (/\d$/.test(name) && /^\d/.test(text)) || /^\/\//.test(text) || name.length > 14 || no(name)) return null;
  return { name, note: (m[2] || '').trim() || (think ? '속마음' : ''), text };
}

// 대본 읽기. o.names = false면 이름을 떼지 않아요 (줄 전체가 대사). o.plain: 이름으로 읽지 않을 이름들 ('그러니까 결론은: …' 같은 문장)
// o.titles = false면 제목·회차 줄로 보이는 줄도 대사로 넣어요. o.says: 대사로 넣을 줄들, o.heads: 제목으로 뺄 줄들 (줄 글 그대로, 줄마다 고른 것)
// 돌려주는 것: { items: [{ text, who: 이름 열쇠('' = 이름 없음), name, kind: 'say' | 'nar' | 'think', blk: 몇 번째 덩어리, line: 대본의 몇 번째 줄(0부터), hd: 앞에서 이어받은 이름('민수:', 줄에 이름이 있으면 '') }],
//   speakers: [{ key, name, n, nar, ind: 앞 말풍선 아래로 들여 쓴 줄에서만 읽은 이름 }], blocks: 덩어리 수, cut: 컷 나누기를 적었는지,
//   heads: 말풍선으로 넣지 않은 제목·회차 줄, alike: 제목처럼 보이지만 대사로 넣은 줄 (앞 대사에 이어진 줄, '민수:' 다음 줄, '대사로 넣기'를 고른 줄) }
export function parseScript(raw, o = {}) {
  const names = o.names !== false, titles = o.titles !== false, plain = o.plain && o.plain.length ? new Set(o.plain.map(keyOf)) : null, items = [], speakers = new Map(), heads = [], alike = [];
  const says = new Set((o.says || []).map(t => String(t).trim())), force = new Set((o.heads || []).map(t => String(t).trim()));
  let blk = 0, seen = false, last = 'none', cur = null, prev = null, named = false;   // named: 앞 줄(빈 줄은 건너요)이 '민수:'만 있는 줄
  const lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n');
  const brk = n => { if (seen) blk += n; };   // 첫 대사 앞의 나누기는 셈하지 않아요
  const nameAt = L => (names ? nameOf(L, plain) : null);
  const isSep = L => SEP.test(L) || (titles && isTitle(L));
  // 다음 줄이 이름 없는 대사인지 (대괄호 이름 줄 '[민수]' 다음에 그 사람 대사가 오는지)
  const nextSays = ln => { for (let j = ln + 1; j < lines.length; j++) if (lines[j].trim()) return !isSep(lines[j]) && !nameAt(lines[j]); return false; };
  const add = (it, L) => { items.push(it); prev = { it, ind: indent(L) }; seen = true; last = 'text'; };
  for (let ln = 0; ln < lines.length; ln++) {
    const L = lines[ln];
    if (!L.trim()) { if (last === 'text') { brk(1); last = 'blank'; } prev = null; continue; }   // 빈 줄 여러 개는 한 번만
    const under = !!prev && last === 'text' && indent(L) > prev.ind;   // 앞 말풍선 아래로 더 들여 쓴 줄 ('  (2화 보고 와)'도 제목이 아니라 이어지는 말)
    // 제목·회차 줄은 말풍선이 아니라 다음 컷. 헷갈리는 꼴('씬 3 다시 찍어 줘', '12화')은 덩어리 첫 줄일 때만, '민수:' 다음 줄은 그 사람 대사
    const t = L.trim(), tk = titles && !under ? titleKind(t) : 0, after = named; named = false;
    const title = titles && !under && (force.has(t) || (tk > 0 && !says.has(t) && !after && (tk === 2 || last !== 'text')));
    if (title) heads.push(t); else if (tk && !SEP.test(L)) alike.push(t);
    if (SEP.test(L) || title) { if (last !== 'blank') brk(1); last = 'sep'; prev = null; continue; }   // 빈 줄 바로 뒤의 '---'는 같은 나누기
    const nm = nameAt(L);
    // 앞 말풍선보다 더 들여 쓴 줄은 그 말풍선의 다음 줄이에요 (이름이나 생각 표시가 붙은 줄은 들여 써도 새 말풍선)
    if (under && !nm && thinkTag(L.trim()) == null) { prev.it.text += '\n' + L.trim(); continue; }
    let text = L.trim(), who = cur, kind = 'say', own = false;
    if (nm) {
      if (!nm.text.trim()) {
        // 대사 없는 대괄호 줄 '[문이 열린다]'가 이름보다 지문 같으면 해설 상자로 넣어요 (다음 줄의 말하는 사람은 그대로)
        if (nm.br && !speakers.has(keyOf(nm.name)) && (stagey(nm.name) || !nextSays(ln))) { add({ text: nm.name, who: '', name: '', kind: 'nar', blk, line: ln, hd: '' }, L); continue; }
        cur = { name: nm.name, note: nm.note }; prev = null; named = true; continue;   // '민수:'만 있는 줄: 다음 줄부터 민수
      }
      who = { name: nm.name, note: nm.note }; cur = who; text = nm.text.trim(); own = true;
    }
    const tt = thinkTag(text); if (tt != null) { text = tt; kind = 'think'; }   // '민수: (속마음) …', '(생각) …'
    text = unquote(text);
    const th = thought(text); if (th != null) { text = th; kind = 'think'; }
    if (who && (NOTE_THINK.test(who.note) || THINK.test(who.name))) kind = 'think';
    if (who && NAR.test(who.name)) kind = 'nar';
    if (!text) continue;
    const key = who && !THINK.test(who.name) ? keyOf(who.name) : '';
    if (key && !speakers.has(key)) speakers.set(key, { key, name: who.name, n: 0, nar: kind === 'nar', ind: under && own });   // ind: '  준비물: 물'처럼 들여 쓴 줄에서 읽은 이름 ('이름 아니에요'로 앞 말풍선에 붙일 수 있어요)
    else if (key && !(under && own)) speakers.get(key).ind = false;
    if (key) speakers.get(key).n++;
    add({ text, who: key, name: key ? speakers.get(key).name : '', kind, blk, line: ln, hd: !own && who ? `${who.name}${who.note ? `(${who.note})` : ''}:` : '' }, L);
  }
  return { items, speakers: [...speakers.values()], blocks: items.length ? items.at(-1).blk + 1 : 0, cut: items.some(i => i.blk > 0), heads, alike };
}

// 컷을 읽는 차례로: 위에서 아래로 줄을 묶고(줄 안의 어느 컷과든 세로로 반 넘게 겹치면 같은 줄), 줄 안에서는 왼쪽부터(dir = 'rtl'이면 오른쪽부터).
// 줄 안에서 위아래로 쌓인 컷(가로로 반 넘게 겹치는 컷)은 한 칸으로 보고 위에서 아래로 먼저 읽어요.
// 그래서 '왼쪽 큰 컷 + 오른쪽 두 컷'은 큰 컷 → 오른쪽 위 → 오른쪽 아래, '왼쪽 두 컷 + 오른쪽 큰 컷'은 왼쪽 위 → 왼쪽 아래 → 큰 컷이에요
// boxes: [{ x, y, w, h }] (돌린 컷은 둘레 상자). 돌려주는 것: 차례대로 늘어놓은 boxes의 번호
export function readOrder(boxes, dir = 'ltr') {
  const idx = boxes.map((_, i) => i).sort((a, b) => boxes[a].y - boxes[b].y || boxes[a].x - boxes[b].x), rows = [];
  const vov = (a, b) => Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > Math.min(a.h, b.h) * 0.5, hov = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > Math.min(a.w, b.w) * 0.5;
  for (const i of idx) {
    const row = rows.find(r => r.some(j => vov(boxes[j], boxes[i])));
    if (row) row.push(i); else rows.push([i]);
  }
  rows.sort((r, q) => Math.min(...r.map(i => boxes[i].y)) - Math.min(...q.map(i => boxes[i].y)));
  const s = dir === 'rtl' ? -1 : 1, cx = i => boxes[i].x + boxes[i].w / 2;
  return rows.flatMap(r => {
    const cols = [];
    for (const i of r.sort((a, b) => s * (cx(a) - cx(b)) || boxes[a].y - boxes[b].y)) { const col = cols.find(c => c.some(j => hov(boxes[j], boxes[i]))); if (col) col.push(i); else cols.push([i]); }
    return cols.flatMap(c => c.sort((a, b) => boxes[a].y - boxes[b].y));
  });
}

// 대사마다 몇 번째 컷에 들어갈지: 컷 나누기를 적었으면 덩어리 차례대로(컷보다 많으면 남는 것은 마지막 컷에), 아니면 컷마다 고르게 나눠요.
// even = true면 덩어리가 컷보다 적을 때 빈 컷이 남지 않게, 대사가 많은 덩어리부터 컷을 더 줘서 덩어리 안에서 고르게 나눠요 (덩어리 차례와 경계는 그대로)
export function assign(items, n, cut, even = false) {
  if (!n) return items.map(() => -1);
  const B = items.length ? Math.max(...items.map(it => it.blk)) + 1 : 0;
  if (cut && even && B < n) {
    const c = Array(B).fill(0); for (const it of items) c[it.blk]++;
    const p = Array(B).fill(1); let extra = n - B;
    while (extra > 0) { let b = -1; for (let i = 0; i < B; i++) if (c[i] > p[i] && (b < 0 || c[i] / p[i] > c[b] / p[b])) b = i; if (b < 0) break; p[b]++; extra--; }
    const at = [], k = Array(B).fill(0); p.reduce((a, v, i) => { at[i] = a; return a + v; }, 0);
    return items.map(it => at[it.blk] + Math.floor(k[it.blk]++ * p[it.blk] / c[it.blk]));
  }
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
