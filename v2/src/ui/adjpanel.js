// 속성 탭의 고급 보정 칸 (8.x 고급 보정처럼): 곡선·레벨(RGB·빨강·초록·파랑), 색깔별(HSL 8색), 효과(또렷하게·필름 알갱이·색 바램·분할 톤),
// 필터 파일(.cube LUT), 다른 그림 색에 맞추기. 끄는 동안은 그림만 다시 그리고, 손을 떼면 한 번 기록해요
import { h, drag, clamp } from './dom.js';
import { state, commit, emit } from '../core/store.js';
import { settings } from '../core/settings.js';
import { run, canRun, cmd, isApp } from '../core/cmd.js';
import { drawSoon, adjQuick, putAdj, adjThumbSrc, adjBase } from '../rooms/image.js';
import { CURVE0, curveAt, BANDS, CHS, LV0, curveKey, ST0, GRAIN0, histOf, glOk, cubeOf, lvSame, cuSame, hslSame } from '../rooms/adjfx.js';
import { myLuts, useLut, forgetLut, matchMenu } from '../rooms/adjmore.js';

let ch = '', band = 0;   // 곡선·레벨 채널 ('' = RGB), 색깔별에서 고른 색
const isCv = t => !!(t && Array.isArray(t.layers));
const set = (t, k, v) => { (t.adj || (t.adj = {}))[k] = v; };
const done = (t, label) => { adjQuick(false); putAdj(t, t.adj); commit(label); };   // 처음 값과 같은 것은 빼고 기록해요
const draw = () => { adjQuick(true); drawSoon(); };   // 끄는 동안: 한 틀에 한 번만, 작게 계산해 빠르게 다시 그려요
const css = k => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
const CH_COL = { R: '#e5484d', G: '#46a758', B: '#3e63dd' };
// 곡선·레벨 칸을 끄는 동안: 패널을 다시 그리지 않아요 (저장 알림 등으로 새로 그려지면 끌던 칸이 사라져 끌기가 끊겨요)
let busy = false; export const adjBusy = () => busy;
const hold = (e, onMove, onUp) => {   // 손을 떼면 어디서든 풀어요 (끌던 칸이 사라져 놓기를 못 받아도 패널이 멈춰 있지 않게)
  const off = () => { busy = false; for (const t of ['pointerup', 'pointercancel']) removeEventListener(t, off, true); };
  busy = true; for (const t of ['pointerup', 'pointercancel']) addEventListener(t, off, true);
  drag(e, onMove, ev => { off(); onUp(ev); });
};
const btn = (label, id, title) => h('button.btn.small', { title, disabled: !canRun(cmd(id)), onclick: () => run(id) }, label);
// 접는 칸: 열고 닫은 것을 기억해요. 바뀐 값이 있으면 제목 옆에 '켜짐'
function fold(id, title, on, kids, def = false) {
  const o = settings.get('adjFold') || {}, open = o[id] ?? def;
  return h('details.sec-fold', { open, 'data-adj': id, ontoggle: e => { if (e.target.open !== open) settings.set('adjFold', { ...(settings.get('adjFold') || {}), [id]: e.target.open }); } },
    h('summary', null, title, on ? h('span', { style: 'color:var(--potato);font-weight:400;margin-left:6px' }, '● 켜짐') : null), ...kids.filter(Boolean));
}
function slider(t, pre, k, label, min, max, { step = 1, def = 0, aria, tip } = {}) {
  const v = t.adj && t.adj[k] != null ? t.adj[k] : def, out = h('span.field-unit', null, String(v));
  return h('label.field', { title: tip }, h('span.field-name.w', null, label), h('input.range', { type: 'range', min, max, step, value: v, 'aria-label': pre + (aria || label),
    oninput: e => { set(t, k, +e.target.value); out.textContent = e.target.value; draw(); }, onchange: () => done(t, (pre ? '전체 보정: ' : '보정: ') + (aria || label)) }), out);
}
// 히스토그램: 새 보정에 들어가는 그림(예전 보정까지 입힌 것)의 밝기 분포. 작은 견본으로 재요
async function histFor(t) { const src = await adjThumbSrc(t); return src ? histOf(adjBase(src, t.adj)) : null; }
function drawHist(g, H, c, x0, w, y0, hh, col) {
  const a = H && H[c]; if (!a || !H.n) return; let mx = 0; for (let i = 2; i < 254; i++) mx = Math.max(mx, a[i]); mx = mx || 1;
  g.save(); g.fillStyle = col; g.globalAlpha = 0.45; g.beginPath(); g.moveTo(x0, y0 + hh);
  for (let i = 0; i < 256; i++) g.lineTo(x0 + i / 255 * w, y0 + hh - Math.min(1, a[i] / mx) * hh * 0.95);
  g.lineTo(x0 + w, y0 + hh); g.closePath(); g.fill(); g.restore();
}

// ---- 곡선·레벨 (채널별) ----
function toneBox(t, pre) {
  const ck = curveKey(ch), lk = 'lv' + ch, col = () => (ch ? CH_COL[ch] : css('--text')), hp = histFor(t).catch(() => null);
  const tabs = h('div.btn-row', { role: 'group', 'aria-label': pre + '곡선·레벨 채널' }, CHS.map(([c, n]) => {
    const on = ch === c, changed = !cuSame((t.adj || {})[curveKey(c)]) || !lvSame((t.adj || {})['lv' + c]);
    return h('button.btn.small', { 'aria-pressed': String(on), title: c ? `${n} 채널만 따로 (색이 한쪽으로 쏠렸을 때)` : '밝기 전체', style: on ? 'border-color:var(--potato);color:var(--potato)' : null, onclick: () => { ch = c; emit(); } }, n + (changed ? ' •' : ''));
  }));
  // 곡선: 다섯 점을 위아래로 끌어요. 왼쪽이 어두운 곳, 오른쪽이 밝은 곳
  const S = 132, cv = h('canvas.curve', { width: S, height: S, role: 'img', 'aria-label': pre + (ch ? CHS.find(x => x[0] === ch)[1] + ' 곡선' : '곡선 보정'), title: '점을 위아래로 끌어요. 왼쪽이 어두운 곳, 오른쪽이 밝은 곳이에요. 두 번 누르면 처음으로 돌아가요.' }), g = cv.getContext('2d');
  const cur = () => (t.adj && t.adj[ck]) || CURVE0;
  let hist = null;
  const paint = () => {
    const cu = cur(); g.clearRect(0, 0, S, S); if (hist) drawHist(g, hist, ch, 0, S, 0, S, ch ? CH_COL[ch] : css('--faint'));
    g.strokeStyle = css('--edge'); g.lineWidth = 1; g.beginPath(); for (let i = 1; i < 4; i++) { g.moveTo(i * S / 4 + .5, 0); g.lineTo(i * S / 4 + .5, S); g.moveTo(0, i * S / 4 + .5); g.lineTo(S, i * S / 4 + .5); } g.moveTo(0, S); g.lineTo(S, 0); g.stroke();
    g.strokeStyle = col(); g.lineWidth = 1.5; g.beginPath(); for (let x = 0; x <= S; x += 2) { const y = S - curveAt(cu, x / S) * S; if (x) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke();
    g.fillStyle = ch ? CH_COL[ch] : css('--potato'); cu.forEach((v, i) => { g.beginPath(); g.arc(Math.min(S - 4, Math.max(4, i * S / 4)), Math.min(S - 4, Math.max(4, S - v * S)), 4, 0, Math.PI * 2); g.fill(); });
  };
  cv.addEventListener('pointerdown', e => {
    const r = cv.getBoundingClientRect(), i = Math.round((e.clientX - r.left) / r.width * 4), cu = [...cur()]; let mv = false;
    hold(e, ev => { cu[i] = Math.round(clamp(1 - (ev.clientY - r.top) / r.height, 0, 1) * 1000) / 1000; set(t, ck, [...cu]); mv = true; paint(); draw(); }, () => mv && done(t, (pre ? '전체 보정: ' : '보정: ') + (ch ? CHS.find(x => x[0] === ch)[1] + ' ' : '') + '곡선'));
  });
  cv.addEventListener('dblclick', () => { if (t.adj && t.adj[ck]) { delete t.adj[ck]; done(t, (ch ? CHS.find(x => x[0] === ch)[1] + ' ' : '') + '곡선 처음으로'); } });
  paint();
  // 레벨: 위쪽 세모 = 입력 검정·중간·입력 흰색, 아래쪽 세모 = 출력 검정·흰색
  const W = 256, H = 86, HB = 52, lv = h('canvas.lvbox', { width: W, height: H, role: 'img', 'aria-label': pre + (ch ? CHS.find(x => x[0] === ch)[1] + ' ' : '') + '레벨', title: '위쪽 세모를 끌어 가장 어두운 곳·중간 밝기·가장 밝은 곳을 정해요. 아래쪽 세모는 나오는 밝기의 범위예요. 두 번 누르면 처음으로 돌아가요.', style: 'width:100%;height:auto;display:block;touch-action:none;cursor:ew-resize;background:var(--well);border:1px solid var(--line);border-radius:2px' });
  const lg = lv.getContext('2d'), getL = () => [...((t.adj && t.adj[lk]) || LV0)], X = v => 5 + v / 255 * (W - 10), V = x => clamp((x - 5) / (W - 10) * 255, 0, 255);
  const midOf = L => L[0] + (L[2] - L[0]) * Math.pow(0.5, L[1]);
  const tri = (x, y, up, fill) => { lg.beginPath(); lg.moveTo(x, y); lg.lineTo(x - 5, y + (up ? 9 : -9)); lg.lineTo(x + 5, y + (up ? 9 : -9)); lg.closePath(); lg.fillStyle = fill; lg.fill(); lg.strokeStyle = css('--dim'); lg.lineWidth = 1; lg.stroke(); };
  const lpaint = () => {
    const L = getL(); lg.clearRect(0, 0, W, H); if (hist) drawHist(lg, hist, ch, 5, W - 10, 0, HB, ch ? CH_COL[ch] : css('--faint'));
    lg.fillStyle = 'rgba(0,0,0,.28)'; lg.fillRect(0, 0, X(L[0]), HB); lg.fillRect(X(L[2]), 0, W - X(L[2]), HB);   // 밖으로 밀리는 곳
    tri(X(L[0]), HB + 1, true, '#111'); tri(X(midOf(L)), HB + 1, true, '#888'); tri(X(L[2]), HB + 1, true, '#fff');
    const gr = lg.createLinearGradient(5, 0, W - 5, 0); gr.addColorStop(0, '#000'); gr.addColorStop(1, ch ? CH_COL[ch] : '#fff'); lg.fillStyle = gr; lg.fillRect(5, HB + 14, W - 10, 8);
    tri(X(L[3]), H - 1, false, '#111'); tri(X(L[4]), H - 1, false, '#fff');
  };
  lv.addEventListener('pointerdown', e => {
    const r = lv.getBoundingClientRect(), pos = ev => ({ x: (ev.clientX - r.left) / r.width * W, y: (ev.clientY - r.top) / r.height * H }), p = pos(e), L0 = getL();
    const hs = p.y < HB + 12 ? [[0, X(L0[0])], [1, X(midOf(L0))], [2, X(L0[2])]] : [[3, X(L0[3])], [4, X(L0[4])]];
    const k = hs.reduce((b, q) => (Math.abs(q[1] - p.x) < Math.abs(b[1] - p.x) ? q : b))[0]; let mv = false;
    hold(e, ev => {
      const L = getL(), v = V(pos(ev).x);
      if (k === 0) L[0] = Math.round(Math.min(v, L[2] - 2)); else if (k === 2) L[2] = Math.round(Math.max(v, L[0] + 2));
      else if (k === 1) L[1] = Math.round(clamp(Math.log(clamp((v - L[0]) / Math.max(1, L[2] - L[0]), 0.01, 0.99)) / Math.log(0.5), 0.1, 9.99) * 100) / 100;
      else L[k] = Math.round(v);
      set(t, lk, L); mv = true; lpaint(); nums.forEach((n, i) => { n.value = L[i]; }); draw();
    }, () => mv && done(t, (pre ? '전체 보정: ' : '보정: ') + (ch ? CHS.find(x => x[0] === ch)[1] + ' ' : '') + '레벨'));
  });
  lv.addEventListener('dblclick', () => { if (t.adj && t.adj[lk]) { delete t.adj[lk]; done(t, '레벨 처음으로'); } });
  const NL = [['입력 검정', 0, 253, 1], ['중간', 0.1, 9.99, 0.01], ['입력 흰색', 2, 255, 1], ['출력 검정', 0, 255, 1], ['출력 흰색', 0, 255, 1]];
  const nums = NL.map(([n, lo, hi, st], i) => h('input.num', { type: 'number', min: lo, max: hi, step: st, value: getL()[i], 'aria-label': pre + (ch ? CHS.find(x => x[0] === ch)[1] + ' ' : '') + '레벨 ' + n, title: n, style: 'width:52px',
    onchange: e => { const L = getL(), v = parseFloat(e.target.value); if (isNaN(v)) return; L[i] = clamp(v, lo, hi); if (i === 0) L[0] = Math.min(L[0], L[2] - 2); if (i === 2) L[2] = Math.max(L[2], L[0] + 2); set(t, lk, L); done(t, (pre ? '전체 보정: ' : '보정: ') + '레벨 ' + n); } }));
  lpaint();
  hp.then(H0 => { hist = H0; if (cv.isConnected || lv.isConnected) { paint(); lpaint(); } });
  const curveOn = ['curve', 'cr', 'cg', 'cb'].some(k => !cuSame((t.adj || {})[k])) || ['lv', 'lvR', 'lvG', 'lvB'].some(k => !lvSame((t.adj || {})[k]));
  return fold('tone', '곡선·레벨', curveOn, [tabs,
    h('div.field', null, h('span.field-name.w', null, '곡선'), cv),
    h('div', { style: 'display:grid;gap:4px;align-self:stretch' }, h('span.field-name', null, '레벨 (밝기 범위)'), lv),
    h('div.field', { style: 'flex-wrap:wrap;gap:4px' }, h('span.field-name', null, '입력'), nums[0], nums[1], nums[2]),
    h('div.field', { style: 'flex-wrap:wrap;gap:4px' }, h('span.field-name', null, '출력'), nums[3], nums[4],
      h('button.btn.small', { disabled: cuSame((t.adj || {})[ck]) && lvSame((t.adj || {})[lk]), title: '이 채널의 곡선과 레벨을 처음으로', onclick: () => { delete t.adj[ck]; delete t.adj[lk]; done(t, (ch ? CHS.find(x => x[0] === ch)[1] + ' ' : '') + '곡선·레벨 처음으로'); } }, '이 채널 처음으로'))], true);
}

// ---- 색깔별 (HSL 8색): 빨강·주황·노랑·초록·청록·파랑·보라·자주마다 색조·채도·밝기 ----
function hslBox(t, pre) {
  const get = () => ((t.adj && t.adj.hsl && t.adj.hsl.length === 24) ? [...t.adj.hsl] : Array(24).fill(0)), v0 = get(), bn = BANDS[band][0];
  const dots = h('div', { role: 'group', 'aria-label': pre + '고칠 색', style: 'display:flex;gap:6px;flex-wrap:wrap;align-items:center' }, BANDS.map(([n, c], i) => {
    const on = band === i, changed = v0.slice(i * 3, i * 3 + 3).some(Boolean);
    return h('button', { 'aria-label': n + ' 고르기', 'aria-pressed': String(on), title: n + (changed ? ' (바뀜)' : ''), style: `width:22px;height:22px;padding:0;border-radius:50%;background:${c};cursor:pointer;border:2px solid ${on ? css('--text') : 'transparent'};box-shadow:${changed ? '0 0 0 2px ' + css('--potato') : 'none'}`, onclick: () => { band = i; emit(); } });
  }), h('span.field-unit', null, bn));
  const rows = [['색조', '색이 옆 색 쪽으로 돌아가요'], ['채도', '그 색만 진하게·옅게'], ['밝기', '그 색만 밝게·어둡게']].map(([n, tip], j) => {
    const out = h('span.field-unit', null, String(v0[band * 3 + j]));
    return h('label.field', { title: tip }, h('span.field-name.w', null, n), h('input.range', { type: 'range', min: -100, max: 100, value: v0[band * 3 + j], 'aria-label': `${pre}${bn} ${n}`,
      oninput: e => { const v = get(); v[band * 3 + j] = +e.target.value; set(t, 'hsl', v); out.textContent = e.target.value; draw(); }, onchange: () => done(t, `${pre ? '전체 보정' : '보정'}: ${bn} ${n}`) }), out);
  });
  return fold('hsl', '색깔별 (HSL)', !hslSame((t.adj || {}).hsl), [h('p.panel-note', { style: 'margin:0' }, '고칠 색을 누르고 그 색만 돌리거나 진하게·밝게 해요. 피부·머리·옷 색만 바꿀 때 좋아요.'), dots, ...rows,
    h('div.btn-row', null, h('button.btn.small', { disabled: hslSame(v0), onclick: () => { delete t.adj.hsl; done(t, '색깔별 처음으로'); } }, '색깔별 처음으로'))]);
}

// ---- 효과: 또렷하게·필름 알갱이·색 바램·분할 톤 ----
function fxBox(t, pre) {
  const a = t.adj || {}, on = !!(a.clarity || a.grain || a.fade || a.stA);
  const col = (k, label) => h('label.field', null, h('span.field-name.w', null, label), h('input', { type: 'color', value: a[k] || ST0[k], 'aria-label': pre + '분할 톤 ' + label,
    oninput: e => { set(t, k, e.target.value); if (!t.adj.stA) set(t, 'stA', 30); draw(); }, onchange: () => done(t, (pre ? '전체 보정: ' : '보정: ') + '분할 톤 ' + label) }));   // 색을 고르면 세기가 0이어도 바로 보이게
  return fold('fx', '효과', on, [
    slider(t, pre, 'clarity', '또렷하게', -100, 100, { tip: '가운데 밝기의 윤곽·질감을 또렷하게 (왼쪽은 뽀얗게)' }),
    slider(t, pre, 'grain', '필름 알갱이', 0, 100, { tip: '필름 사진 같은 고운 알갱이를 얹어요' }),
    a.grain ? slider(t, pre, 'grainSz', '알갱이 크기', 0.5, 4, { step: 0.1, def: GRAIN0 }) : null,
    slider(t, pre, 'fade', '색 바램', 0, 100, { tip: '검은 곳을 띄우고 흰 곳을 눌러 오래된 사진처럼' }),
    h('span.field-name', { style: 'margin-top:4px' }, '분할 톤 (어두운 곳·밝은 곳에 다른 색)'),
    slider(t, pre, 'stA', '세기', 0, 100, { aria: '분할 톤 세기' }),
    h('div.field-row', null, col('stSh', '어두운 곳 색'), col('stHi', '밝은 곳 색')),
    a.stA ? slider(t, pre, 'stBal', '균형', -100, 100, { aria: '분할 톤 균형', tip: '오른쪽으로 갈수록 어두운 곳 색이 넓게' }) : null]);
}

// ---- 필터 파일 (.cube LUT) ----
function lutBox(t, pre) {
  const a = t.adj || {}, L = myLuts(), cur = a.lut, known = L.some(x => x.id === cur), miss = cur && cubeOf(cur) === false;
  const pick = h('select.text', { 'aria-label': pre + '필터 파일', style: 'flex:1;min-width:0', onchange: e => { const v = e.target.value, x = L.find(y => y.id === v); useLut(v, x ? x.name : a.lutN); } },
    h('option', { value: '', selected: !cur }, '필터 없음'), ...L.map(x => h('option', { value: x.id, selected: x.id === cur }, x.name)), cur && !known ? h('option', { value: cur, selected: true }, (a.lutN || '필터') + ' (이 그림)') : null);
  return fold('lut', '필터 파일 (LUT)', !!cur, [h('p.panel-note', { style: 'margin:0' }, '사진 앱·영상 편집에서 쓰는 .cube 필터를 그대로 써요. 한 번 불러오면 목록에 남아요.'),
    h('label.field', null, h('span.field-name.w', null, '필터'), pick),
    cur ? slider(t, pre, 'lutA', '세기', 0, 100, { def: 100, aria: '필터 세기' }) : null,
    miss ? h('p.panel-note', { style: 'margin:0;color:var(--bad)' }, '필터 파일을 찾지 못했어요. 다시 불러와 주세요.') : null,
    h('div.btn-row', null, btn('.cube LUT 불러오기', 'layer.lutLoad', '컴퓨터에 있는 .cube 필터 파일을 불러와 바로 넣어요'), known ? h('button.btn.small', { title: '내 필터 목록에서만 지워요. 이미 넣은 그림은 그대로예요.', onclick: () => forgetLut(cur) }, '목록에서 지우기') : null)]);
}

// ---- 다른 그림 색에 맞추기 ----
function cmBox(t, pre) {
  const a = t.adj || {}, many = state.project.canvases.length > 1;
  const box = fold('cm', '다른 그림 색에 맞추기', !!a.cm, [h('p.panel-note', { style: 'margin:0' }, '다른 그림판·레이어·보관함 그림의 밝기와 색 분위기를 옮겨 와요. 보관함 그림을 여기로 끌어다 놓아도 돼요.'),
    a.cm ? h('p.panel-note', { style: 'margin:0;color:var(--text)' }, `기준: ${a.cmRef || '다른 그림'}`) : null,
    a.cm ? slider(t, pre, 'cmA', '세기', 0, 100, { def: 100, aria: '색 맞추기 세기' }) : null,
    h('div.btn-row', null, btn(a.cm ? '기준 다시 고르기…' : '다른 그림 색에 맞추기…', 'layer.colorMatch', '기준 그림을 골라 그 색에 맞춰요'), a.cm ? btn('색 맞추기 없애기', 'layer.colorMatchOff') : null),
    many ? h('div.btn-row', null, btn('다른 그림판 모두를 이 그림 색에 맞추기', 'layer.colorMatchAll', '열린 그림판마다 바탕 그림(그림판을 골랐으면 전체)을 지금 보이는 이 그림의 색에 맞춰요')) : null]);
  box.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('application/x-potato-media')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  box.addEventListener('drop', e => { const id = e.dataTransfer.getData('application/x-potato-media'); if (!id) return; e.preventDefault(); e.stopPropagation(); matchMenu({ media: id }); });
  return box;
}

// 보정 칸 아래쪽 (곡선 자리): 레이어면 pre = '', 그림판 전체면 pre = '전체 '
export function advBox(t, pre = '') {
  if (isCv(t) !== !!pre) pre = isCv(t) ? '전체 ' : '';
  return [toneBox(t, pre), hslBox(t, pre), fxBox(t, pre), lutBox(t, pre), cmBox(t, pre),
    glOk() ? null : h('p.panel-note', { style: 'color:var(--bad)' }, `이 컴퓨터에서는 곡선·레벨의 채널별 값, 색깔별, 효과, 필터 파일, 색 맞추기를 쓸 수 없어서 그림에 안 보여요. ${isApp() ? '그래픽 드라이버를 업데이트해 보세요.' : '브라우저 설정에서 하드웨어 가속을 켜 보세요.'}`)].filter(Boolean);   // 패널은 el.append로 붙여서 빈 칸(null)이 글자로 찍히지 않게
}
