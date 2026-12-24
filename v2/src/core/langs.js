// 말마다 대사 보관 (컷 작업실): 말풍선·글자에 원문과 번역을 말마다 따로 두고, 보는 말을 바꾸면 그 말의 대사로 바꿔 보여요.
//  - e.text는 늘 '지금 보이는 말'의 대사예요 (그리기·내보내기·글자에 맞추기는 예전 그대로 e.text만 봐요)
//  - e.tv = 지금 e.text가 어느 말인지 ('src' = 원문, 없으면 원문). e.tr = { src: 원문, ja: …, en: … } 지금 안 보이는 말들
//  - e.trf = 1: 그 말 번역이 아직 없어서 원문을 빌려 보여 주는 중 (안 고치고 떠나면 번역으로 남기지 않아요)
//  - e.trb = { 말: [넓이, 높이] }: 말풍선은 말마다 크기를 따로 기억해요 (자리·꼬리 끝은 같이 써요)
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

const tidy = e => { for (const k of ['tr', 'trb']) if (e[k] && !Object.keys(e[k]).length) delete e[k]; };
// 가운데를 그대로 두고 크기만 (반올림하지 않아서 오가도 자리가 밀리지 않아요)
const sizeAt = (e, w, hh) => { const cx = e.x + e.w / 2, cy = e.y + e.h / 2; e.w = w; e.h = hh; e.x = cx - w / 2; e.y = cy - hh / 2; };
// 꼬리 끝이 말풍선 몸통 안으로 들어갔는지 (돌린 말풍선은 돌리기 전 방향으로)
const tipIn = e => { if (e.tx == null || e.ty == null) return false; const a = -(e.rot || 0) * Math.PI / 180, dx = e.tx - (e.x + e.w / 2), dy = e.ty - (e.y + e.h / 2), x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a); return (x / (e.w / 2)) ** 2 + (y / (e.h / 2)) ** 2 <= 1; };

// 요소 하나를 L 말로. fit(e) = 글자에 맞춰 크기 바꾸기 (말풍선의 글자에 맞춰 크기 자동 조절이 켜졌을 때, 그 말 크기를 아직 모를 때만)
export function switchEl(e, L, fit) {
  const cur = tvOf(e); if (cur === L || !isMine(e)) return false;
  const bub = e.type === 'bubble', tr = e.tr || (e.tr = {}), trb = bub ? e.trb || (e.trb = {}) : null;
  // 떠나는 말: 빌려 보여 주던 원문을 안 고쳤으면 남기지 않아요
  if (!(e.trf && e.text === tr.src)) { tr[cur] = e.text; if (bub) trb[cur] = [e.w, e.h]; }
  delete e.trf;
  if (L !== SRC && tr[L] == null) {   // 아직 번역이 없으면 원문을 빌려 보여요 (크기도 원문 것)
    e.text = tr.src ?? e.text; e.trf = 1; if (bub && trb.src) sizeAt(e, trb.src[0], trb.src[1]);
  } else {
    e.text = tr[L] ?? e.text; delete tr[L];
    if (bub) { if (trb[L]) { sizeAt(e, trb[L][0], trb[L][1]); delete trb[L]; } else if (e.auto && fit) { const t0 = [e.tx, e.ty], cx = e.x + e.w / 2, cy = e.y + e.h / 2; fit(e); e.x = cx - e.w / 2; e.y = cy - e.h / 2; if (!tipIn({ ...e, tx: t0[0], ty: t0[1] })) [e.tx, e.ty] = t0; } }   // 꼬리 끝은 몸통에 묻힐 때만 밀어내요
  }
  if (L === SRC) delete e.tv; else e.tv = L;
  if (bub && L === SRC) delete trb.src;
  tidy(e); return true;
}
// 페이지를 L 말로: 대사를 바꾸고, 말이 정해진 번역 덮개는 그 말 것만 보이게 넣고 빼요. 바뀐 요소 수
export function switchPage(pg, L, fit) {
  let n = 0; const st = pg.trOv || {}, out = [];
  pg.els.forEach((e, i) => { if (isOverEl(e) && e.ln && e.ln !== L) out.push([i, e]); });
  if (out.length) { pg.els = pg.els.filter(e => !out.some(o => o[1] === e)); for (const [at, el] of out) (st[el.ln] || (st[el.ln] = [])).push({ at, el }); n += out.length; }
  if (st[L]) { for (const { at, el } of st[L].sort((a, b) => a.at - b.at)) pg.els.splice(Math.min(at, pg.els.length), 0, el); n += st[L].length; delete st[L]; }
  if (Object.keys(st).length) pg.trOv = st; else delete pg.trOv;
  for (const e of pg.els) if (switchEl(e, L, fit)) n++;
  if (L === SRC) delete pg.lv; else pg.lv = L;
  return n;
}
export const switchAll = (pages, L, fit) => pages.reduce((n, p) => n + switchPage(p, L, fit), 0);
// 번역 결과를 그 말 칸에 넣어요: 지금 그 말로 보는 요소면 보이는 대사를, 아니면 숨은 칸을 바꿔요 (그 말 크기는 다시 맞추게 비워요)
export function putLang(e, L, text, fit) {
  if (tvOf(e) === L) { e.text = text; delete e.trf; if (fit) fit(e); return; }
  (e.tr || (e.tr = {}))[L] = text; if (e.trb) { delete e.trb[L]; tidy(e); }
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
// L 말로 번역한 대사 수 / 대사가 있는 요소 수
export function langCount(pages, L) {
  let n = 0, all = 0; for (const p of pages || []) for (const e of p.els) if (isMine(e) && String(srcText(e) || '').trim()) { all++; if (hasLang(e, L)) n++; }
  return { n, all };
}
// L 말 번역 지우기: 그 말 칸과 크기, 덮개를 모두 빼요. 지금 그 말로 보는 요소는 원문을 빌려 보여요
export function clearLang(pages, L, fit) {
  let n = 0;
  for (const p of pages || []) {
    if (p.trOv && p.trOv[L]) { n += p.trOv[L].length; delete p.trOv[L]; if (!Object.keys(p.trOv).length) delete p.trOv; }
    const ov = p.els.filter(e => isOverEl(e) && e.ln === L); if (ov.length) { n += ov.length; p.els = p.els.filter(e => !ov.includes(e)); }
    for (const e of p.els) {
      if (!isMine(e)) continue;
      if (e.tr && e.tr[L] != null) { delete e.tr[L]; n++; } if (e.trb && e.trb[L]) delete e.trb[L];
      if (tvOf(e) === L && !e.trf) { n++; e.text = srcText(e); e.trf = 1; if (e.type === 'bubble' && e.trb && e.trb.src) sizeAt(e, e.trb.src[0], e.trb.src[1]); else if (e.auto && fit) fit(e); }
      tidy(e);
    }
  }
  return n;
}
