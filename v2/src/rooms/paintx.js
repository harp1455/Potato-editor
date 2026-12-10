// 그리는 도구 더하기: 붓 종류(부드러운 붓·에어브러시), 누르는 힘으로 진하기, 부드러운 지우개, 여러 색 그라디언트, 내 붓·내 그라디언트.
// paint.js·image.js에는 한 줄짜리 고리만 걸고, 하는 일은 모두 여기에 있어요 (다른 기능과 같은 줄을 고치지 않게)
import { emit, pendRec } from '../core/store.js';
import { settings } from '../core/settings.js';
import { h, clamp } from '../ui/dom.js';
import { dialog, toast } from '../ui/overlay.js';

const PO = () => settings.get('paint') || {}, setP = (k, v) => settings.set('paint', { ...PO(), [k]: v });
export const BRUSH_KINDS = [['hard', '딱딱한 붓'], ['soft', '부드러운 붓'], ['air', '에어브러시']];
const kindOf = o => (BRUSH_KINDS.some(k => k[0] === o.kind) ? o.kind : 'hard'), softOf = o => clamp(o.soft ?? 60, 0, 100), flowOf = o => clamp(o.flow ?? 20, 2, 100), esoftOf = o => clamp(o.esoft ?? 0, 0, 100);

// ---- 붓질 ----
// 이 붓질을 여기서 맡을지: 딱딱한 붓을 마우스로 그을 때와 딱딱한 지우개는 예전 그대로(paint.js)예요
export const xWants = (tool, o, e) => (tool === 'brush' ? kindOf(o) !== 'hard' || (e.pointerType === 'pen' && (!!o.prOp || o.prSize === false)) : tool === 'eraser' ? esoftOf(o) > 0 : false);
// 붓 자국 하나: 가운데는 진하고 가장자리로 갈수록 옅어지는 동그라미 (hard = 진한 가운데의 넓이 0~1)
function dabOf(D, hard, color) {
  const t = document.createElement('canvas'); t.width = t.height = D; const g = t.getContext('2d'), r = D / 2, gr = g.createRadialGradient(r, r, 0, r, r, r), [R, G, B] = rgbOf(color);
  for (let i = 0; i <= 16; i++) { const u = i / 16, a = u <= hard ? 1 : (Math.cos(Math.PI * (u - hard) / Math.max(0.001, 1 - hard)) + 1) / 2; gr.addColorStop(u, `rgba(${R},${G},${B},${a.toFixed(4)})`); }
  g.fillStyle = gr; g.fillRect(0, 0, D, D); return t;
}
// paint.js의 paintDown에서 불러요. hk = { begin, eraseOn, from: Shift로 이을 앞 점, last: 마지막 점을 알려 줄 곳 }
// 선 전체를 따로(line) 찍어 두고 진하기만큼 한 번에 얹어요. 화면에는 바뀐 네모만 다시 그려서 큰 그림판에서도 붓이 밀리지 않아요
export function xStroke(e, c, p, tool, o, api, hk) {
  const { view, at, draw, drag } = api, er = tool === 'eraser', kind = er ? 'soft' : kindOf(o), soft = er ? esoftOf(o) : kind === 'hard' ? 0 : kind === 'air' ? 100 : softOf(o);
  const ratio = kind === 'air' ? 0.08 : 0.1, n = Math.max(1, (1 / ratio) * (1 - soft / 100 * 0.5)), flow = kind === 'air' ? flowOf(o) / 100 : 1;   // n = 선 한가운데에 겹쳐 찍히는 자국 수 (어림)
  const pen = ev => ev.pointerType === 'pen' && ev.pressure > 0, ps = ev => (pen(ev) && o.prSize !== false ? Math.max(0.15, Math.min(1, ev.pressure * 1.25)) : 1), po = ev => (pen(ev) && o.prOp && !er ? Math.max(0.04, Math.min(1, ev.pressure)) : 1);
  const dabA = q => { const a = Math.min(1, flow * q); return a >= 0.999 ? 1 : 1 - Math.pow(1 - a, 1 / n); };   // 겹쳐 찍혀도 선의 진하기가 누르는 힘·세기만큼만 되게
  p = { ...p, s: ps(e), q: po(e) }; let hold = { x: p.x, y: p.y };
  const lag = Math.max(0.08, 1 - (o.smooth || 0) / 100 * 0.92), pts = [p], from = e.shiftKey && hk.from ? hk.from : null;
  let S = null, g = null, lg = null, base = null, line = null, dab = null, i = 0, need = 0, bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9, spray = 0, movedAt = performance.now();
  const stamp = (x, y, s, q) => {
    const r = Math.max(0.35, o.size * S.k * s / 2); lg.globalAlpha = dabA(q);
    if (dab) lg.drawImage(dab, x - r, y - r, r * 2, r * 2); else { lg.beginPath(); lg.arc(x, y, r, 0, Math.PI * 2); lg.fill(); }
    bx0 = Math.min(bx0, x - r - 2); by0 = Math.min(by0, y - r - 2); bx1 = Math.max(bx1, x + r + 2); by1 = Math.max(by1, y + r + 2);
  };
  const seg = (a, b) => {   // a에서 b까지 붓 굵기에 맞춘 사이로 자국을 찍어요. need = 다음 자국까지 남은 길이
    const L = Math.hypot(b.x - a.x, b.y - a.y); if (!L) return; let t = need;
    while (t <= L) { const u = t / L, s = a.s + (b.s - a.s) * u; stamp(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, s, a.q + (b.q - a.q) * u); t += Math.max(0.5, o.size * S.k * s * ratio); }
    need = t - L;
  };
  const L = q => ({ ...S.toLayer(q), s: q.s, q: q.q });
  const show = () => {
    const x = Math.max(0, Math.floor(bx0)), y = Math.max(0, Math.floor(by0)), w = Math.min(S.w.width, Math.ceil(bx1)) - x, hh = Math.min(S.w.height, Math.ceil(by1)) - y; bx0 = by0 = 1e9; bx1 = by1 = -1e9;
    if (w > 0 && hh > 0) { g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(x, y, w, hh); g.drawImage(base, x, y, w, hh, x, y, w, hh); if (er) g.globalCompositeOperation = 'destination-out'; else g.globalAlpha = o.alpha / 100; g.drawImage(line, x, y, w, hh, x, y, w, hh); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    S.sync(); (api.drawSoon || draw)();
  };
  const flush = () => {
    if (!S) return;
    if (i === 0) { const a = L(pts[0]); if (from) { need = 0; seg({ ...S.toLayer(from), s: a.s, q: a.q }, a); } else { stamp(a.x, a.y, a.s, a.q); need = Math.max(0.5, o.size * S.k * a.s * ratio); } i = 1; }
    for (; i < pts.length; i++) seg(L(pts[i - 1]), L(pts[i]));
    show();
  };
  const ready = hk.begin(c, hk.eraseOn).then(s => {
    S = s; g = S.g; if (api.moveStart) api.moveStart([S.l.id]);
    const mk = () => { const b = document.createElement('canvas'); b.width = S.w.width; b.height = S.w.height; return b; };
    base = mk(); base.getContext('2d').drawImage(S.w, 0, 0); line = mk(); lg = line.getContext('2d'); lg.fillStyle = er ? '#000000' : o.color;
    if (soft > 0) dab = dabOf(Math.max(8, Math.min(512, Math.ceil(o.size * S.k))), 1 - soft / 100, er ? '#000000' : o.color);
    flush();
  });
  // 에어브러시: 한곳에 머물러 있으면 물감이 계속 쌓여요
  if (kind === 'air') spray = setInterval(() => { if (!S || performance.now() - movedAt < 80) return; const a = L(pts[pts.length - 1]); stamp(a.x, a.y, a.s, a.q); show(); }, 50);
  let mouse = null;
  drag(e, ev => { const m = at(ev); mouse = m; hold = { x: hold.x + (m.x - hold.x) * lag, y: hold.y + (m.y - hold.y) * lag }; const q = { ...hold, s: ps(ev), q: po(ev) }, last = pts[pts.length - 1]; if (Math.hypot(q.x - last.x, q.y - last.y) * view.zoom < 1) return; movedAt = performance.now(); pts.push(q); flush(); },
    () => pendRec((async () => { clearInterval(spray); await ready; if ((o.smooth || 0) > 0 && mouse) pts.push({ ...mouse, s: pts[pts.length - 1].s, q: pts[pts.length - 1].q });
      flush(); hk.last(pts[pts.length - 1]); if (api.moveEnd) api.moveEnd(); await S.done(er ? '지우개' : '붓'); })()));
  emit();
}

// ---- 색 ----
export const rgbOf = c => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '')); const v = m ? parseInt(m[1], 16) : 0; return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
const rgba = (c, a) => { const [r, g, b] = rgbOf(c); return `rgba(${r},${g},${b},${(clamp(a ?? 100, 0, 100) / 100).toFixed(3)})`; };

// ---- 여러 색 그라디언트 ----
// o.gstops = [{ p: 자리 0~100, c: '#색', a: 진하기 0~100 }] (없으면 예전처럼 시작 색 → 끝 색)
const okStops = v => (Array.isArray(v) && v.length >= 2 && v.every(s => s && /^#[0-9a-f]{6}$/i.test(s.c) && isFinite(s.p)) ? v : null);
// paint.js의 gradFill에서 불러요: 여러 색을 쓰는 중이면 그 색들을 넣고 true
export function gradStops(gr, o) {
  const st = okStops(o.gstops); if (!st) return false;
  for (const s of [...st].sort((a, b) => a.p - b.p)) gr.addColorStop(clamp(s.p / 100, 0, 1), rgba(s.c, s.a));
  return true;
}
const S3 = (...cs) => cs.map((c, i) => ({ p: Math.round(i * 100 / (cs.length - 1)), c, a: 100 }));
export const GRAD_PRESETS = [['무지개', S3('#ff3b30', '#ff9500', '#ffd60a', '#34c759', '#0a84ff', '#5e5ce6', '#bf5af2')], ['노을', S3('#2b1055', '#c2417a', '#ff8a4c', '#ffe29a')], ['바다', S3('#03045e', '#0096c7', '#90e0ef')], ['숲', S3('#0b3d2e', '#3a9d5d', '#e9f5a1')], ['불꽃', S3('#3d0000', '#e02401', '#f78812', '#fff3b0')], ['은빛', S3('#f5f5f5', '#8e9aa6', '#f0f2f4', '#6c7780', '#dfe3e6')]];
const gradCss = st => 'linear-gradient(90deg, ' + [...st].sort((a, b) => a.p - b.p).map(s => `${rgba(s.c, s.a)} ${clamp(s.p, 0, 100)}%`).join(', ') + ')';
const gradBg = st => `background:${gradCss(st)}, conic-gradient(#bbb 25%, #eee 0 50%, #bbb 0 75%, #eee 0) 0 0 / 12px 12px`;   // 투명한 곳이 보이게 바둑판 위에
const myGrads = () => (settings.get('myGrads') || []).filter(x => x && okStops(x.stops));
// 두 색 그라디언트에서 여러 색으로 넘어갈 때의 첫 모양: 지금 시작 색 · 가운데 · 끝 색
const startStops = o => { const a = o.color || '#111111', b = o.gclear ? a : o.gcolor2 || '#ffffff', [r1, g1, b1] = rgbOf(a), [r2, g2, b2] = rgbOf(b), mid = '#' + [(r1 + r2) >> 1, (g1 + g2) >> 1, (b1 + b2) >> 1].map(v => v.toString(16).padStart(2, '0')).join(''); return [{ p: 0, c: a, a: 100 }, { p: 50, c: mid, a: o.gclear ? 50 : 100 }, { p: 100, c: b, a: o.gclear ? 0 : 100 }]; };
export function gradDialog(re = emit) {
  let st = (okStops(PO().gstops) || startStops(PO())).map(s => ({ a: 100, ...s }));
  const bar = h('div.gx-bar'), rows = h('div.gx-rows'), mine = h('div.gx-list'), name = h('input.text', { type: 'text', placeholder: '이름 (예: 저녁 하늘)', 'aria-label': '내 그라디언트 이름', maxlength: 20 });
  const put = (rebuild = true) => { setP('gstops', st.map(s => ({ p: Math.round(s.p), c: s.c, a: Math.round(s.a) }))); bar.firstChild.style.background = gradCss(st); if (rebuild) drawRows(); re(); };
  const slider = (label, s, k, unit) => { const out = h('span.opt-val', null, Math.round(s[k]) + unit); return h('label.opt', null, h('span', null, label), h('input.range', { type: 'range', min: 0, max: 100, value: s[k], 'aria-label': label, oninput: e => { s[k] = +e.target.value; out.textContent = e.target.value + unit; put(false); } }), out); };
  const drawRows = () => rows.replaceChildren(...st.map((s, i) => h('div.gx-row', null,
    h('input', { type: 'color', value: s.c, 'aria-label': `색 ${i + 1}`, oninput: e => { s.c = e.target.value; put(false); } }), slider('자리', s, 'p', '%'), slider('진하기', s, 'a', '%'),
    h('button.btn.small', { disabled: st.length <= 2, title: '이 색 빼기', 'aria-label': `색 ${i + 1} 빼기`, onclick: () => { st.splice(i, 1); put(); } }, '빼기'))));
  const chip = (nm, stops, del) => h('span.gx-chip', null, h('button.gx-pick', { title: nm, 'aria-label': nm + ' 그라디언트 쓰기', style: gradBg(stops), onclick: () => { st = stops.map(s => ({ a: 100, ...s })); put(); } }), h('span.gx-name', null, nm), del && h('button.gx-del', { title: '지우기', 'aria-label': nm + ' 지우기', onclick: del }, '×'));
  const drawMine = () => { const m = myGrads(); mine.replaceChildren(...(m.length ? m.map((x, i) => chip(x.name, x.stops, () => { settings.set('myGrads', myGrads().filter((_, j) => j !== i)); drawMine(); })) : [h('span.opt-hint', null, '아직 없어요. 아래에서 이름을 적고 담아 두세요.')])); };
  const save = () => { const nm = name.value.trim(); if (!nm) { toast('이름을 적어 주세요.'); name.focus(); return; } settings.set('myGrads', [{ name: nm, stops: st.map(s => ({ p: Math.round(s.p), c: s.c, a: Math.round(s.a) })) }, ...myGrads().filter(x => x.name !== nm)].slice(0, 40)); name.value = ''; drawMine(); toast(`'${nm}' 그라디언트를 담아 뒀어요.`); };
  bar.append(h('div'));
  const d = dialog({ title: '여러 색 그라디언트', body: h('div.gx', null, bar, rows,
    h('div.btn-row', null, h('button.btn.small', { disabled: false, onclick: () => { if (st.length >= 12) { toast('색은 열두 개까지 넣을 수 있어요.'); return; } const so = [...st].sort((a, b) => a.p - b.p); let k = 0; for (let i = 1; i < so.length - 1; i++) if (so[i + 1].p - so[i].p > so[k + 1].p - so[k].p) k = i; st.push({ p: (so[k].p + so[k + 1].p) / 2, c: so[k + 1].c, a: 100 }); put(); } }, '색 더하기'),
      h('button.btn.small', { title: '색 차례를 거꾸로 뒤집어요', onclick: () => { st.forEach(s => { s.p = 100 - s.p; }); st.reverse(); put(); } }, '거꾸로')),
    h('div.dlg-sub', null, '미리 만든 것'), h('div.gx-list', null, GRAD_PRESETS.map(([nm, stops]) => chip(nm, stops))),
    h('div.dlg-sub', null, '내 그라디언트'), mine, h('div.field', null, name, h('button.btn.small', { onclick: save }, '지금 것 담아 두기'))),
  buttons: [{ label: '두 색으로 돌아가기', run: () => { setP('gstops', null); re(); } }, { label: '닫기', primary: true }] });
  name.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
  put(); drawMine(); return d;
}
// 그라디언트 도구의 위쪽 줄에 붙는 칸 (image.js). 여러 색을 쓰는 중이면 미리 보기와 '두 색으로'
export function gradOpts(re) {
  const st = okStops(PO().gstops);
  return [st && h('button.gx-on', { title: '지금 쓰는 여러 색 그라디언트예요. 누르면 고쳐요.', 'aria-label': '여러 색 그라디언트 고치기', style: gradBg(st), onclick: () => gradDialog(re) }),
    h('button.btn.small', { title: '색을 셋 넘게 넣거나, 담아 둔 그라디언트를 꺼내요', onclick: () => gradDialog(re) }, st ? '색 고치기…' : '여러 색…'),
    st && h('button.btn.small', { title: '시작 색과 끝 색만 쓰는 예전 모양으로 돌아가요', onclick: () => { setP('gstops', null); re(); } }, '두 색으로')].filter(Boolean);
}

// ---- 내 붓 ----
const BRUSH_KEYS = ['kind', 'size', 'alpha', 'soft', 'flow', 'smooth', 'prSize', 'prOp'];
const myBrushes = () => (settings.get('myBrushes') || []).filter(x => x && x.name && x.o);
const brushSay = b => `${(BRUSH_KINDS.find(k => k[0] === kindOf(b)) || BRUSH_KINDS[0])[1]} · ${b.size ?? 12}px · ${b.alpha ?? 100}%`;
export function useBrush(b, re = emit) { const cur = PO(), o = { ...cur }; for (const k of BRUSH_KEYS) if (b.o[k] !== undefined) o[k] = b.o[k]; else delete o[k]; settings.set('paint', o); re(); }
export function saveBrush(nm) { const o = PO(), b = {}; for (const k of BRUSH_KEYS) if (o[k] !== undefined) b[k] = o[k]; if (b.size === undefined) b.size = 12; if (b.alpha === undefined) b.alpha = 100; settings.set('myBrushes', [{ name: nm, o: b }, ...myBrushes().filter(x => x.name !== nm)].slice(0, 40)); }
// 붓 설정 창: 위쪽 줄의 '○○ 붓 ▾'을 누르면 그 아래에 열려요 (위쪽 줄이 길어지지 않게 붓 종류·부드럽기·펜 힘·내 붓을 여기에 모았어요). 바깥을 누르거나 Esc로 닫아요
let bpop = null;
export function closeBrushPop() { if (!bpop) return; removeEventListener('pointerdown', bpop.out, true); removeEventListener('keydown', bpop.key, true); bpop.el.remove(); bpop = null; }
export function brushPop(anchor, re = emit) {
  if (bpop) { closeBrushPop(); return null; }
  const el = h('div.bxp', { role: 'dialog', 'aria-label': '붓 설정' }), name = h('input.text', { type: 'text', placeholder: '이름 (예: 밑그림 연필)', 'aria-label': '내 붓 이름', maxlength: 20 });
  const rg = (label, k, v, min, max, unit, tip) => { const out = h('span.opt-val', null, v + unit); return h('label.opt', { title: tip }, h('span', null, label), h('input.range', { type: 'range', min, max, value: v, 'aria-label': label, oninput: e => { setP(k, +e.target.value); out.textContent = e.target.value + unit; } }), out); };
  const save = () => { const nm = name.value.trim(); if (!nm) { toast('이름을 적어 주세요.'); name.focus(); return; } saveBrush(nm); name.value = ''; draw(); toast(`'${nm}' 붓을 담아 뒀어요.`); };
  name.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
  const draw = () => { const o = PO(), kind = kindOf(o), m = myBrushes(); el.replaceChildren(...[
    h('div.bxp-kinds', { role: 'group', 'aria-label': '붓 종류' }, BRUSH_KINDS.map(([v, tt]) => h('button.btn.small' + (kind === v ? '.primary' : ''), { 'aria-pressed': String(kind === v), onclick: () => { setP('kind', v); re(); draw(); } }, tt))),
    h('p.bxp-say', null, { hard: '가장자리가 또렷해요.', soft: '가장자리가 부드럽게 흐려져요.', air: '지나갈수록, 머물수록 조금씩 쌓여요.' }[kind]),
    kind === 'soft' && rg('부드럽기', 'soft', softOf(o), 5, 100, '', '높일수록 선의 가장자리가 넓게 흐려져요.'),
    kind === 'air' && rg('세기', 'flow', flowOf(o), 2, 100, '%', '한 번 지나갈 때 묻는 양이에요. 같은 곳을 여러 번 지나가거나 머물러 있으면 점점 진해져요.'),
    h('div.cpx-sub', null, '펜 태블릿'),
    h('label.check', { title: '살짝 누르면 가늘게, 세게 누르면 굵게 그려져요' }, h('input', { type: 'checkbox', checked: o.prSize !== false, onchange: e => setP('prSize', e.target.checked) }), '누르는 힘으로 굵기'),
    h('label.check', { title: '살짝 누르면 옅게, 세게 누르면 진하게 그려져요' }, h('input', { type: 'checkbox', checked: !!o.prOp, onchange: e => setP('prOp', e.target.checked) }), '누르는 힘으로 진하기'),
    h('div.cpx-sub', null, '내 붓'),
    h('div.bx-list', null, m.length ? m.map((b, i) => h('div.bx-row', null, h('button.btn.small.bx-use', { title: `${brushSay(b.o)} · 누르면 이 붓으로 바꿔요`, onclick: () => { useBrush(b, re); draw(); } }, b.name), h('span.opt-hint', null, brushSay(b.o)), h('span.grow'),
      h('button.btn.small', { 'aria-label': b.name + ' 지우기', title: '담아 둔 붓 지우기', onclick: () => { settings.set('myBrushes', myBrushes().filter((_, j) => j !== i)); draw(); } }, '×'))) : h('span.cpx-none', null, '붓을 맞춘 뒤 이름을 적고 담아 두면 다음에 한 번에 꺼내 써요.')),
    h('div.field', null, name, h('button.btn.small', { onclick: save }, '지금 붓 담기'))].filter(Boolean)); };
  draw(); document.body.append(el);
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 300, bottom: 110 };
  el.style.left = clamp(r.left, 4, innerWidth - el.offsetWidth - 4) + 'px'; el.style.top = clamp(r.bottom + 6, 4, innerHeight - el.offsetHeight - 4) + 'px';
  const out = e => { if (!el.contains(e.target) && !(e.target.closest && e.target.closest('.bx-open'))) closeBrushPop(); };   // 그림판을 누르면 닫히고 그 누르기로 바로 그려져요
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeBrushPop(); } };   // 단추를 누른 뒤처럼 창 밖에 글쇠가 가 있어도 Esc로 닫혀요
  addEventListener('pointerdown', out, true); addEventListener('keydown', key, true); bpop = { el, out, key }; return el;
}
// 붓·지우개 도구의 위쪽 줄에 붙는 칸 (image.js)
export function brushOpts(tool, re) {
  const o = PO();
  if (tool === 'eraser') { const v = esoftOf(o), out = h('span.opt-val', null, String(v)); return [h('label.opt', { title: '높일수록 지운 자리의 가장자리가 부드럽게 흐려져요. 0이면 또렷하게 지워요.' }, h('span', null, '부드럽기'), h('input.range', { type: 'range', min: 0, max: 100, value: v, 'aria-label': '부드럽기', oninput: e => { setP('esoft', +e.target.value); out.textContent = e.target.value; } }), out)]; }
  return [h('button.btn.small.bx-open', { title: '붓 종류(딱딱한 붓·부드러운 붓·에어브러시), 펜 누르는 힘, 담아 둔 내 붓을 골라요', 'aria-haspopup': 'dialog', 'aria-label': '붓 설정: ' + BRUSH_KINDS.find(k => k[0] === kindOf(o))[1], onclick: e => brushPop(e.currentTarget, re) }, BRUSH_KINDS.find(k => k[0] === kindOf(o))[1] + ' ▾')];
}
