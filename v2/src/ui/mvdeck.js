// MV 꾸미기 모음: 빠른 꾸미기·내 꾸밈·프레임 연출 60가지·MV 프리셋·공간 카메라·색감을 한 창에서 찾고, 움직이는 미리보기로 보고 골라요.
// 고르면 예전 자리(오른쪽 칸 단추·목록)와 똑같이 입혀요: 같은 대상, 되돌리기 한 번. 연출 계산은 건드리지 않고 그리기(renderSeq)만 빌려 써요.
import { h, clamp } from './dom.js';
import { dialog, toast } from './overlay.js';
import { settings } from '../core/settings.js';
import { CUES, cueLength } from '../core/mvbeats.js';
import { STUDIO, GRADE_KINDS, FRAME_KINDS, PARTS, TEXT_PARTS, recipeValue, applyParts } from '../core/mvstudio.js';
import { SHOTS, shot, LOOKS as SCENE_LOOKS } from '../core/mvcamera.js';
import { TABS, KIND, cueTags, cueWords, lookTags, lookWords, inTab, listed, search, toggleIn, pushRecent } from '../core/mvfind.js';

let A = null;   // 영상 작업실 안쪽 것 (video.js가 건네요)
export const registerDeck = api => { A = api; };
// 즐겨찾기·최근: 이 컴퓨터에 남아요 (작업과 따로, 내 꾸밈처럼)
const keys = v => (Array.isArray(v) ? v.filter(k => typeof k === 'string') : []), favs = () => keys(settings.get('mvFavs')), recents = () => keys(settings.get('mvRecent'));   // 깨진 값이면 빈 목록으로
export const noteUse = key => { if (key && !key.endsWith(':')) settings.set('mvRecent', pushRecent(recents(), key)); };
export const toggleFav = key => settings.set('mvFavs', toggleIn(favs(), key));

const LAYER = new Set(['cue', 'pre', 'mine']), SCENE = new Set(['studio', 'shot', 'look', 'grade', 'frame']);
const SHOT_NOTE = { still: ['카메라를 세워 두고 오른쪽 칸에서 점을 직접 넣어 움직여요.', '직접 고정'], push: ['장면 내내 천천히 앞으로 다가가요.', '줌인 다가가기 전진'], truck: ['옆으로 지나가며 앞뒤 거리 차이(시차)가 보여요.', '시차 패럴랙스 옆으로'], lift: ['아래에서 위로 올라가며 살짝 다가가요.', '틸트 위로 올라가기'], accent: ['박자에 맞춰 확 다가갔다가 반동하며 자리를 잡아요.', '줌 반동 박자 강조'], arc: ['살짝 기울어진 채 가로질러요.', '기울기 회전 롤'] };
const LOOK_NOTE = { mono: '장면을 흑백으로 바꾸고 흰 액자 두 줄을 둘러요.', plum: '보랏빛으로 물들이고 가장자리를 어둡게 해요.', duo: '분홍과 민트로 나눠 물들여요.' };
const ALL_PARTS = new Set(PARTS.map(p => p[0])), TEXT_ONLY = new Set(Object.keys(TEXT_PARTS));

// 지금 대상에 쓸 수 있는 것만: 글자면 글자·공통 연출과 글자 꾸밈, 그림이면 그림·공통 연출. 프리셋·카메라·색은 장면이 있으면
export function deckItems(c) {
  const L = [], lay = c.mode === 'layer' ? c.lay : null, text = c.mode === 'new' || (lay && lay.text != null);
  if (c.mode === 'new' || lay) {
    if (lay) L.push({ key: 'cue:', kind: 'cue', id: '', name: '끔 · 기존 움직임', note: '연출을 쓰지 않고 기존 등장·반복·퇴장 움직임을 그대로 써요.', off: true });
    for (const r of CUES) if (r[3] === 'both' || r[3] === (text ? 'text' : 'image')) L.push({ key: 'cue:' + r[0], kind: 'cue', id: r[0], name: r[1], note: r[4], tags: cueTags(r), words: cueWords(r[0]), row: r });
  }
  if (text) {
    for (const [n, P] of A.TPRE) L.push({ key: 'pre:' + n, kind: 'pre', id: n, name: n, note: '모양과 움직임을 한 번에 바꿔요.', P, tags: lookTags(P), words: lookWords(P) });
    for (const M of A.myLooks()) L.push({ key: 'mine:' + M.id, kind: 'mine', id: M.id, name: M.name, note: '저장해 둔 꾸밈(색·테두리·후광·상자·움직임·글꼴)을 입혀요. 글·크기·자리는 그대로예요.', L: M, tags: lookTags(M.look || {}), words: '저장 ' + lookWords(M.look || {}) });
  }
  if (c.sceneId) {
    for (const p of STUDIO) L.push({ key: 'studio:' + p.id, kind: 'studio', id: p.id, name: p.name, note: p.note, value: recipeValue(p), words: '장면 색감 카메라 글꼴 묶음' });
    for (const p of settings.get('mvStudioPresets') || []) if (p && p.value) L.push({ key: 'studio:' + p.id, kind: 'studio', id: p.id, name: p.name, note: '저장한 내 MV 프리셋이에요. 글꼴 이름만 다시 쓰고 파일은 담지 않아요.', value: p.value, my: true, words: '저장' });
    L.push({ key: 'shot:', kind: 'shot', id: '', name: '카메라 경로 없음', note: '이 장면의 카메라 경로를 지워요.', off: true });
    for (const [id, name] of SHOTS) L.push({ key: 'shot:' + id, kind: 'shot', id, name, note: (SHOT_NOTE[id] || [''])[0], words: '카메라 이동 2.5D 공간 깊이 ' + ((SHOT_NOTE[id] || [])[1] || '') });
    for (const [id, name] of SCENE_LOOKS) L.push({ key: 'look:' + id, kind: 'look', id, name: id ? name : '장면 색감 없음', note: id ? LOOK_NOTE[id] || '' : '장면 색감을 빼요.', off: !id, words: '색감 필터 톤' });
    for (const [id, name] of GRADE_KINDS) L.push({ key: 'grade:' + id, kind: 'grade', id, name: id ? name : 'MV 색감 없음', note: id ? '장면 바탕의 색을 바꿔요. 강도·색은 오른쪽 칸 \'MV 프리셋 · 장면 편집\'에서 바꿔요.' : 'MV 색감을 빼요.', off: !id, words: '색감 필터 톤' });
    for (const [id, name] of FRAME_KINDS) L.push({ key: 'frame:' + id, kind: 'frame', id, name: id ? name : '화면 장식 없음', note: id ? '화면 가장자리에 고정된 장식을 둘러요. 색·여백은 오른쪽 칸에서 바꿔요.' : '화면 장식을 빼요.', off: !id, words: '장식 테두리 프레임' });
  }
  return L;
}
// 칸 안의 묶음 (섞인 칸·찾기는 종류별로 나눠 보여요)
const SECS = {
  all: [['cue', '프레임 연출'], ['pre', '빠른 꾸미기'], ['mine', '내 꾸밈'], ['studio0', 'MV 프리셋'], ['studio1', '내 MV 프리셋'], ['shot', '공간 카메라'], ['look', '장면 색감'], ['grade', 'MV 색감'], ['frame', '화면 장식']],
  look: [['pre', '빠른 꾸미기'], ['mine', '내 꾸밈']],
  studio: [['studio0', 'MV 프리셋'], ['studio1', '내 MV 프리셋']],
  color: [['look', '장면 색감'], ['grade', 'MV 색감'], ['frame', '화면 장식']],
  mine: [['mine', '내 꾸밈'], ['studio1', '내 MV 프리셋']],
};
const secOf = it => (it.kind === 'studio' ? (it.my ? 'studio1' : 'studio0') : it.kind);
const NOTE = {
  out: '다른 연출도 오른쪽 칸 \'끝 처리\'를 \'끝에서 거꾸로 나가기\'로 두면 사라질 때 써요.',
  live: '클립이 끝날 때까지 계속 움직여요.',
  studio: '누르면 부분 적용 창이 열려요. 바꿀 항목만 골라 입혀요.',
};
const EMPTY = {
  fav: '아직 즐겨찾기가 없어요. 칸 오른쪽 위의 ☆를 누르면 여기에 모여요.',
  recent: '아직 고른 것이 없어요. 고르면 여기에 새것부터 쌓여요.',
  look: '글자를 고르거나 위의 \'넣을 곳\'을 \'새 글자 얹기\'로 바꾸면 보여요.',
  mine: '아직 저장한 것이 없어요. 글자를 꾸민 뒤 오른쪽 칸 \'내 꾸밈\'의 \'지금 모양 저장…\'으로, MV 프리셋은 MV 프리셋 창의 \'현재 값을 내 프리셋으로…\'로 저장해요.',
};
const letters = q => [...String(q.text || '')].filter(ch => ch.trim()).length;
const cueSpan = (q, r) => (!r ? 1 : (r[5].includes('L') ? Math.max(48, r[2]) : cueLength(q)) / 24);   // 연출 둘러보기와 같은 길이 (초)
// 꾸밈 하나를 다 보여 주는 길이와 다 나타난 때 (shownAt과 같은 셈)
function lookTime(q) {
  if (q.mvCue) { const sp = cueSpan(q, CUES.find(r => r[0] === q.mvCue)); return { D: sp + .9, still: sp * .55 }; }
  const n = letters(q), gap = q.gap ?? 0.07, d = (q.ain && q.ain.d) || 0, m = gap * Math.max(0, n - 1);
  const inT = q.per === 'type' ? gap * n : q.per === 'blur' ? m + .45 : q.per === 'drop' ? m + .4 : q.per === 'each' ? m + d : d, out = q.aout ? (q.aout.d || .6) : 0, D = clamp(inT + 1.1 + out, 1.4, 4.5);
  return { D, still: clamp(inT + .15, 0, D - out - .05) };
}

let openNow = null;   // 시험용: 지금 열린 창의 상태
export const deckNow = () => openNow;
// opt = { tab, layer(고른 글자·그림), scene, mode: 'new'(새 글자 얹기) }
export function openDeck(opt = {}) {
  if (!A) return null; const s = A.seqOf(); if (!s) return null;
  A.pause();
  const f = A.curItem(), fo = opt.layer || (f && f.k === 'over' && !f.o.clip ? f.o : null);
  const x0 = opt.scene || A.picks(s)[0] || (A.sceneNow(s) || {}).x || s.scenes[0] || null;
  if (!fo && !x0) { toast('먼저 장면을 넣어 주세요.'); return null; }
  const ctx = { s, layId: fo ? fo.id : null, sceneId: x0 ? x0.id : null, mode: opt.mode === 'new' || !fo ? 'new' : 'layer' };
  if (ctx.mode === 'new' && !s.scenes.length) ctx.mode = 'layer';
  const lay = () => (ctx.layId ? (s.overs || []).find(o => o.id === ctx.layId) || null : null), scene = () => (ctx.sceneId ? s.scenes.find(x => x.id === ctx.sceneId) || null : null);
  let tab = TABS.some(t => t[0] === opt.tab) ? opt.tab : settings.get('mvDeckTab') || 'all', items = [], cur = null, hov = null, peek = null, raf = 0, t0 = performance.now();
  if (!TABS.some(t => t[0] === tab)) tab = 'all';
  const remember = !opt.tab;   // 메뉴에서 열면 지난번 칸으로
  const TW = s.w >= s.h ? 200 : 112, TH = Math.round(TW * s.h / s.w), BH0 = Math.round(300 * s.h / s.w), BW = BH0 > 300 ? Math.round(300 * s.w / s.h) : 300, BH = Math.min(300, BH0);
  const cells = new Map(), queue = [];
  // ---- 미리보기 (예전 연출 둘러보기와 같은 방식: 어두운 바탕 가운데에 알맞은 크기로) ----
  const sample = () => ({ id: '_mvk', text: '글자 연출', color: '#ffffff', sc: '#000000', sw: 12, t0: 0, dur: 3, x: 50, y: 50, fs: 8, opacity: 1, ain: { n: 'bounceIn', d: 0.6 } });
  const tempText = it => { const T = A.total(s), a = +(A.t() >= T - 0.05 ? 0 : A.t()).toFixed(2), o = { ...sample(), t0: a, dur: +Math.min(3, Math.max(0.5, T - a)).toFixed(2) }; if (it && it.kind === 'cue') delete o.ain; return o; };
  const fit = q => {
    const b = q.text != null ? A.textPic(q) : q.clip ? A.overClipSize(q) : A.bitmap(q.mediaId), ar = b ? b.height / b.width : 1, fitW = Math.min(.74, .5 * (s.h / s.w) / ar);
    if (q.text != null) { q.fs = fitW * s.w / (b ? b.width : A.PIC_FS) * A.PIC_FS / Math.min(s.w, s.h) * 100; delete q.size; } else q.size = fitW * 100;
    return q;
  };
  const cueOf = (o, it) => { const q = { ...o, mvCue: it.id || undefined }; for (const k of A.CUE_KEYS) delete q[k]; const L = lay(); if (L && it.id && it.id === L.mvCue) for (const k of A.CUE_KEYS) if (L[k] != null) q[k] = L[k]; return q; };
  const lookOf = (o, it) => { const q = { ...o }; if (ctx.mode === 'new') q.text = it.name; if (it.kind === 'pre') A.applyPre(q, it.P); else A.dress(q, it.L); return q; };
  const layVar = (o, it) => (it.kind === 'cue' ? cueOf(o, it) : lookOf(o, it));
  const sceneVar = (x, it) => {
    const y = { ...x };
    if (it.kind === 'shot') { if (it.id) y.mvCam = shot(it.id); else delete y.mvCam; }
    else if (it.kind === 'look') { delete y.mvGrade; if (it.id) y.mvLook = it.id; else delete y.mvLook; }
    else if (it.kind === 'grade') { y.mvGrade = { ...(x.mvGrade || {}), look: it.id }; delete y.mvLook; }
    else if (it.kind === 'frame') y.mvFrame = { ...(x.mvFrame || {}), kind: it.id };
    else if (it.kind === 'studio') applyParts(it.value, y, null, ALL_PARTS);
    return y;
  };
  const one = (q, D, bg = '#17131d', y = { id: '_', dur: D }) => ({ w: s.w, h: s.h, fps: 60, bg, scenes: [y], overs: q ? [{ ...q, t0: 0, dur: D }] : [] });
  function miniOf(it) {
    if (it._m) return it._m;
    if (SCENE.has(it.kind)) {
      const x = scene(); if (!x) return (it._m = { seq: one(null, 1), loop: 1, still: 0 });
      const D = clamp(x.dur, 1.5, 3.5), y = { ...sceneVar(x, it), dur: D, fade: 0 }; delete y.trans;
      let q = null; if (it.kind === 'studio') { const L = lay(); q = { ...sample(), text: L && L.text != null ? L.text : '가사 한 줄', ain: undefined }; applyParts(it.value, null, q, TEXT_ONLY); fit(q); }
      return (it._m = { seq: one(q, D, s.bg || '#000', y), loop: D + .3, still: D * .6 });
    }
    const L = ctx.mode === 'layer' ? lay() : null, src = L || (it.kind === 'cue' ? tempText(it) : sample());
    const base = { ...src, t0: 0, x: 50, y: 50, rot: 0, opacity: 1, mvPlane: 0, flip: false, blend: undefined, mask: undefined }; delete base.keys; delete base.to;
    const q = fit(layVar(base, it));
    if (it.kind === 'cue') { const sp = cueSpan(q, it.row); return (it._m = { seq: one(q, sp + .9), loop: sp + .9, still: it.id ? sp * .55 : 0 }); }
    const T = lookTime(q); return (it._m = { seq: one(q, T.D), loop: T.D + .3, still: T.still });
  }
  const paintMini = (cell, t) => { const P = miniOf(cell._it); A.renderSeq(cell._cv.getContext('2d'), P.seq, t, cell._cv.width, cell._cv.height); };
  // 큰 화면: 실제 장면 위 제자리에서
  function paintBig(it, sec) {
    const g = big.getContext('2d'), byLayer = it ? LAYER.has(it.kind) : ctx.mode === 'layer';
    if (byLayer) {
      const o = ctx.mode === 'layer' ? lay() : tempText(it); if (!o) return;
      const q = it ? layVar(o, it) : o, d = it ? miniOf(it).loop : o.dur, L = Math.min(d, o.dur) + .35;
      const overs = ctx.mode === 'layer' ? (s.overs || []).map(z => (z.id === o.id ? q : z)) : [...(s.overs || []), q];
      A.renderSeq(g, { ...s, fps: 60, overs }, clamp(o.t0 + Math.min(sec % L, o.dur), o.t0, o.t0 + o.dur - 1e-4), big.width, big.height); return;
    }
    const x = scene(); if (!x) return;
    let overs = s.overs || [];
    if (it && it.kind === 'studio') { const o = lay(); if (ctx.mode === 'layer' && o && o.text != null) { const q = { ...o }; applyParts(it.value, null, q, TEXT_ONLY); overs = overs.map(z => (z === o ? q : z)); } }
    const a = A.startOf(s, x.id), L = Math.min(x.dur, 4) + .35;
    A.renderSeq(g, { ...s, fps: 60, scenes: s.scenes.map(z => (z === x && it ? sceneVar(x, it) : z)), overs }, clamp(a + sec % L, a, a + x.dur - 1e-4), big.width, big.height);
  }
  // ---- 칸 ----
  const isOn = it => {
    const o = lay(), x = scene();
    if (it.kind === 'cue') return ctx.mode === 'layer' && !!o && (o.mvCue || '') === it.id;
    if (it.kind === 'look') return !!x && (x.mvLook || '') === it.id && !(x.mvGrade && x.mvGrade.look);
    if (it.kind === 'grade') return !!x && ((x.mvGrade && x.mvGrade.look) || '') === it.id;
    if (it.kind === 'frame') return !!x && ((x.mvFrame && x.mvFrame.kind) || '') === it.id;
    if (it.kind === 'shot' && !it.id) return !!x && !x.mvCam;
    return cur === it.key;
  };
  const syncStar = cell => { const b = cell._star; if (!b) return; const on = favs().includes(cell._it.key); b.textContent = on ? '★' : '☆'; b.setAttribute('aria-pressed', String(on)); b.title = on ? '즐겨찾기에서 빼기' : '즐겨찾기에 넣기'; };
  function cellOf(it) {
    let c = cells.get(it.key); if (c) return c;
    const cv = h('canvas', { width: TW, height: TH }), tile = h('button.vid-trt', { type: 'button', 'data-k': it.key, 'data-v': it.id, title: it.note || it.name, onclick: () => choose(it) }, cv, h('span', null, it.name), h('i.mvk-kind', null, KIND[it.kind]));
    const star = it.off ? null : h('button.mvk-star', { type: 'button', 'aria-label': `${it.name} 즐겨찾기`, onclick: () => toggleFav(it.key) });
    c = h('div.mvk-cell', null, tile, star); c._it = tile._it = it; c._cv = cv; c._star = star; syncStar(c);
    cells.set(it.key, c); queue.push(c); return c;
  }
  // 칸 그림은 조금씩 나눠 그려요 (창이 바로 떠요)
  let painting = false;
  const drain = () => { const st = performance.now(); while (queue.length && performance.now() - st < 20) { const c = queue.shift(); if (c.isConnected) paintMini(c, miniOf(c._it).still); else c._wait = true; } if (queue.length) setTimeout(drain, 0); else painting = false; };
  const kick = () => { for (const c of cells.values()) if (c._wait && c.isConnected) { c._wait = false; queue.push(c); } if (!painting && queue.length) { painting = true; setTimeout(drain, 0); } };
  const grid = L => h('div.vid-trg.vid-cueg.vid-pre.mvk-grid', { role: 'group' }, L.map(cellOf));
  // ---- 창 ----
  const big = h('canvas.vid-trbig', { width: BW, height: BH, 'aria-label': '실제 장면 위에서 크게 보기' }), nameEl = h('b.mvk-name'), kindEl = h('span.mvk-where'), noteEl = h('p.panel-note'), sceneEl = h('p.panel-note');
  const starBtn = h('button.btn.small', { type: 'button', onclick: () => { const it = shown(); if (it && !it.off) toggleFav(it.key); } });
  const target = h('select.text', { 'aria-label': '넣을 곳', onchange: () => { ctx.mode = target.value; cur = null; build(); } });
  const q = h('input.text', { type: 'search', placeholder: '찾기: 이름이나 느낌 (예: 튀어나오기, 띠, 네온, 카메라, ㅌㅌ)', 'aria-label': '꾸미기 찾기', oninput: () => render(),
    onkeydown: e => { if (e.key === 'ArrowDown' || e.key === 'Enter') { const t = list.querySelector('.vid-trt'); if (t) { e.preventDefault(); t.focus(); } } } });   // ↓·Enter로 첫 칸에 (Enter를 한 번 더 누르면 들어가요)
  const countEl = h('span.mvk-count'), tabsEl = h('div.mvk-tabs', { role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': '꾸미기 묶음' }), list = h('div.mvk-list');
  const root = h('div.mvk', null, h('div.mvk-find', null, q, countEl), h('div.mvk-main', null, tabsEl, list,
    h('div.mvk-side', null, big, h('label.field', null, h('span.field-name', null, '넣을 곳'), target), sceneEl, h('div', null, nameEl, ' ', kindEl), noteEl, h('div.btn-row', null, starBtn))));
  const byKey = k => items.find(it => it.key === k) || null;
  // 오른쪽에 보여 줄 것: 올린 칸 → 마지막으로 올렸거나 고른 칸(오른쪽 단추를 누르러 가도 그대로) → (연출 칸이면) 지금 연출
  const shown = () => (hov ? hov._it : (peek && byKey(peek)) || (cur && byKey(cur)) || (tab === 'cue' && !q.value.trim() && ctx.mode === 'layer' && lay() ? byKey('cue:' + (lay().mvCue || '')) : null));
  function info() {
    const it = shown(), x = scene(), n = x ? s.scenes.indexOf(x) + 1 : 0, L = lay();
    nameEl.textContent = it ? it.name : '고를 것을 눌러 보세요';
    kindEl.textContent = it ? `${KIND[it.kind]} · ${LAYER.has(it.kind) ? (ctx.mode === 'new' ? '새 글자로 얹어요' : L && L.text != null ? '고른 글자에 들어가요' : '고른 그림에 들어가요') : `${n}번 장면에 들어가요`}` : '';
    noteEl.textContent = it ? it.note || '' : '칸에 마우스를 올리면 움직임을 보여 주고, 누르면 바로 들어가요. 위 큰 화면은 실제 장면 위의 모습이에요.';
    sceneEl.textContent = x ? `MV 프리셋·카메라·색은 ${n}번 장면에 들어가요.` : '';
    starBtn.hidden = !it || !!it.off; if (it && !it.off) { const on = favs().includes(it.key); starBtn.textContent = on ? '★ 즐겨찾기에서 빼기' : '☆ 즐겨찾기에 넣기'; }
  }
  const mark = () => { for (const c of cells.values()) c.firstChild.classList.toggle('on', isOn(c._it)); info(); };
  function tabsDraw() {
    tabsEl.replaceChildren(...TABS.map(([id, label, tip]) => {
      const n = id === 'fav' ? listed(items, favs()).length : id === 'recent' ? listed(items, recents()).length : items.filter(it => !it.off && inTab(it, id)).length;
      return h('button.mvk-tab' + (id === tab && !q.value.trim() ? '.on' : '') + (n ? '' : '.none') + (['cue', 'look'].includes(id) ? '.sep' : ''), { type: 'button', role: 'tab', 'aria-selected': String(id === tab), 'data-tab': id, title: tip, onclick: () => setTab(id) }, label, h('small', null, String(n)));
    }));
  }
  function render() {
    const k = q.value.trim(), its = k ? search(items, k) : tab === 'fav' ? listed(items, favs()) : tab === 'recent' ? listed(items, recents()) : items.filter(it => inTab(it, tab));
    const secs = k || tab === 'all' ? SECS.all : SECS[tab];
    list.classList.toggle('mixed', !secs && !['cue', 'cam'].includes(tab));   // 종류가 섞인 칸에만 그림 위에 종류 이름
    const blocks = secs ? secs.map(([sk, label]) => { const L = its.filter(it => secOf(it) === sk); return L.length ? [h('h3.mvk-sec', null, sk === 'pre' ? `${label} ${L.length}가지` : label), grid(L)] : null; }) : [grid(its)];
    list.replaceChildren(...(!k && NOTE[tab] ? [h('p.panel-note', null, NOTE[tab])] : []), ...(its.length ? blocks.flat().filter(Boolean) : [h('p.mvk-empty', null, k ? `'${k}'에 맞는 것이 없어요. 다른 말로 찾아보세요. (예: 튀어나오기, 띠, 네온, 카메라)` : EMPTY[tab] || '이 대상에 쓸 수 있는 것이 없어요.')]));
    countEl.textContent = k ? `찾은 것 ${its.length}가지 · 모든 묶음에서 찾아요` : '';
    list.scrollTop = 0; tabsDraw(); mark(); kick();
    d.el.setAttribute('aria-label', `MV 꾸미기 모음 · ${(TABS.find(t => t[0] === tab) || [])[1] || ''} 둘러보기`);   // 지금 칸 이름도 함께 읽어 줘요
  }
  function setTab(id) { tab = id; if (remember) settings.set('mvDeckTab', id); if (q.value) q.value = ''; hov = peek = null; render(); }
  function build() {
    const L = lay();
    target.replaceChildren(...[L ? h('option', { value: 'layer', selected: ctx.mode === 'layer' }, L.text != null ? `고른 글자 · ${String(L.text).replace(/\s+/g, ' ').slice(0, 14)}` : '고른 그림') : null, s.scenes.length ? h('option', { value: 'new', selected: ctx.mode === 'new' }, '새 글자 얹기 (지금 시각에)') : null].filter(Boolean));
    items = deckItems({ ...ctx, lay: L }); cells.clear(); queue.length = 0; hov = peek = null; render();
  }
  // ---- 고르기: 예전 자리와 같은 방법으로 (되돌리기 한 번) ----
  function choose(it) {
    if (A.seqOf() !== s) { toast('작업이 바뀌었어요. 창을 다시 열어 주세요.'); return; }
    const o = ctx.mode === 'layer' ? lay() : null, x = scene();
    if (LAYER.has(it.kind) && ctx.mode === 'layer' && !o) { toast('고른 글자·그림이 없어졌어요. 창을 다시 열어 주세요.'); return; }
    if (SCENE.has(it.kind) && !x) { toast('장면이 없어졌어요. 창을 다시 열어 주세요.'); return; }
    if (!it.off) noteUse(it.key);
    cur = peek = it.key; t0 = performance.now();
    if (ctx.mode === 'new' && LAYER.has(it.kind)) {   // 꾸민 글자 얹기: 지금 시각에 새 글자로 넣고 창을 닫은 뒤 한 번 재생해요
      d.close();
      const y = it.kind === 'cue' ? A.addTextOver({ ain: undefined }, '꾸민 글자 얹기', z => { z.mvCue = it.id; }) : A.addTextOver({ text: it.name }, '꾸민 글자 얹기', z => (it.kind === 'pre' ? A.applyPre(z, it.P) : A.wearLook(z, it.L)));
      if (y) A.showOver(y); return;
    }
    if (it.kind === 'cue') A.pickCue(o, it.id);
    else if (it.kind === 'pre') A.pre(o, it.P);
    else if (it.kind === 'mine') A.mine(o, it.L);
    else if (it.kind === 'studio') A.studio(s, x, o && o.text != null ? o : null, it.id);
    else A[it.kind === 'shot' ? 'cam' : it.kind](s, x, it.id);
    for (const c of cells.values()) { delete c._it._m; c._wait = true; }   // 글자·장면이 바뀌었으니 칸 그림도 새로 그려요
    mark(); kick();
  }
  // 마우스를 올리거나 키보드로 옮기면 그 칸을 움직여 보여요
  const over = t => { if (t === hov) return; if (hov && hov.isConnected) paintMini(hov.parentNode, miniOf(hov._it).still); hov = t; if (t) peek = t._it.key; t0 = performance.now(); info(); };
  list.addEventListener('pointerover', e => { const t = e.target.closest('.vid-trt'); if (t) over(t); });
  list.addEventListener('focusin', e => { const t = e.target.closest('.vid-trt'); if (t) over(t); });
  list.addEventListener('pointerleave', () => over(null));
  const loop = now => { if (!big.isConnected) return; raf = requestAnimationFrame(loop);
    const it = shown(), sec = (now - t0) / 1000;
    try { paintBig(it, sec); if (hov && hov.isConnected) paintMini(hov.parentNode, sec % miniOf(hov._it).loop); } catch (_) { /* 미리보기만 못 그려요 */ } };
  const off = settings.on(k => {
    if (k === 'mvFavs') { for (const c of cells.values()) syncStar(c); if (tab === 'fav' && !q.value.trim()) render(); else { tabsDraw(); info(); } }
    else if (k === 'mvRecent') tabsDraw();
    else if (k === 'videoLooks' || k === 'mvStudioPresets') build();   // 꾸밈·프리셋을 저장하거나 지우면 바로 보여요
  });
  const d = dialog({ title: 'MV 꾸미기 모음', wide: true, body: root, onClose: () => { cancelAnimationFrame(raf); off(); openNow = null; }, buttons: [{ label: '닫기', primary: true }] });
  d.el.classList.add('mvk-dlg');
  openNow = { ctx, tab: () => tab, items: () => items, close: d.close };
  build(); raf = requestAnimationFrame(loop);
  return d;
}
