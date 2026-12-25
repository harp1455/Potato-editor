// 일괄 처리의 보정·워터마크·용량 맞추기 (batch.js가 불러요). '한 일 따라 하기'를 녹화하지 않아도 여러 장에 색 보정과 워터마크를 얹어요.
// 값은 'batch' 설정에 adj·wm·cap 묶음으로 남아요 (내 방법에도). 옛 설정·옛 방법에는 없어서 꺼진 채로 열리고, 읽을 때마다 처음 값과 합쳐요.
// 차례(batch.js의 makeOne): … 크기 → 보정 → 흰칠 얹기 → 워터마크 → (JPG면 흰 바탕) → 굽기(용량 맞추기).
//   보정을 흰칠보다 먼저 입혀서 흰칠은 정한 색 그대로예요. 워터마크는 맨 위에 얹어요.
// 크기·여백은 그림의 짧은 쪽에 견준 %라서, 크기가 다른 그림에도 같은 비율로 얹혀요 (미리 보기도 작은 그림으로 똑같이).
import { h, clamp } from '../ui/dom.js';
import { state, mediaBlob, ensureBitmap, addMedia, pinRefs, emit } from '../core/store.js';
import { settings } from '../core/settings.js';
import { toast, dialog } from '../ui/overlay.js';
import { isImage } from '../core/files.js';
import { isApp } from '../core/cmd.js';
import { fontStr } from '../core/lettering.js';
import { fitOf, FIT0, FIT_PNG, MIN_Q } from '../core/fitsize.js';
import { ADJ_LOOKS, myAdjLooks, cleanAdj, adjBase, fontSel } from './image.js';
import { advOn, advRun, cubeOf, glOk, glMax, parseCube, cubePng, CM_KEYS } from './adjfx.js';
import { myLuts } from './adjmore.js';
import { loadProjectFonts } from './cut.js';
import { loadMyFonts } from '../ui/fontstore.js';

// ---- 값 ----
// adj: on, bright·contrast·sat·temp(-100~100)·sharp(선명하게 0~100), look(프리셋 이름)·lookV(그 값, 프리셋을 지워도 그대로 써요), lut·lutN·lutA(필터 파일 id·이름·세기)
// wm: on, kind(text 글자 / img 그림), text·font·bold·ts(글자 크기 %)·color·line(테두리), img·imgN(그림 id·이름)·is(그림 폭 %), op(진하기 %), pos(9곳), margin(여백 %), tile(바둑판)
export const ADJ0 = Object.freeze({ on: false, bright: 0, contrast: 0, sat: 0, temp: 0, sharp: 0, look: '', lookV: null, lut: '', lutN: '', lutA: 100 });
export const WM0 = Object.freeze({ on: false, kind: 'text', text: '', font: '', bold: true, ts: 4, color: '#ffffff', line: true, img: '', imgN: '', is: 20, op: 60, pos: 'br', margin: 3, tile: false });
export { FIT0 };
const pick = (o, k, D) => ({ ...D, ...(o && o[k] && typeof o[k] === 'object' ? o[k] : {}) });
export const adjOf = o => pick(o, 'adj', ADJ0);
export const wmOf = o => pick(o, 'wm', WM0);
const BASIC = [['bright', '밝기'], ['contrast', '대비'], ['sat', '채도'], ['temp', '색온도'], ['sharp', '선명하게', 0]];   // 이미지 작업실 보정의 기본 다섯 가지와 같아요 (검수 64번). [값, 이름, 가장 작은 값(없으면 -100)]
// 그릴 보정 값 (이미지 작업실의 보정과 같은 모양). 켜지 않았거나 바꾼 게 없으면 null. 색 맞추기·흐림은 그 그림에만 맞는 값이라 빼요
export function adjValue(o) {
  const A = adjOf(o); if (!A.on) return null;
  const a = { ...(A.lookV && typeof A.lookV === 'object' ? A.lookV : {}) };
  for (const [k, , lo = -100] of BASIC) if (+A[k]) a[k] = clamp((+a[k] || 0) + clamp(+A[k], lo, 100), lo, 100);
  if (A.lut) { a.lut = A.lut; a.lutN = A.lutN; a.lutA = clamp(+A.lutA || 0, 0, 100); }
  for (const k of CM_KEYS) delete a[k]; delete a.blur;
  return cleanAdj(a, true);
}
export const fxOn = o => !!adjValue(o) || wmOf(o).on;
// 시작하기 전에 볼 것: 워터마크를 켰는데 얹을 것이 없으면 그 까닭 ('' = 괜찮아요)
export function fxCheck(o) {
  const W = wmOf(o); if (!W.on) return '';
  if (W.kind === 'img') return W.img ? '' : '워터마크로 얹을 그림을 골라 주세요. 아니면 워터마크를 꺼 주세요.';
  return String(W.text || '').trim() ? '' : '워터마크 글자를 적어 주세요. 아니면 워터마크를 꺼 주세요.';
}
pinRefs(() => JSON.stringify(wmOf(settings.get('batch')).img));   // 워터마크 그림은 저장 공간을 정리할 때 남겨요 (내 방법에 담긴 것은 batch.js가 남겨요)

// ---- 보정 입히기 ----
const mk = (w, hh) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, hh); return c; };
const said = {};   // 같은 알림은 한 번에 한 번만 (수백 장이어도)
const warn = (k, t) => { if (Date.now() - (said[k] || 0) < 15000) return; said[k] = Date.now(); toast(t, 'err'); };
// 새 보정(필터 파일·프리셋의 분할 톤·색 바램 등)은 그래픽카드로. 그래픽카드가 한 번에 못 받는 큰 그림(긴 웹툰)은 조각조각 계산해 이어 붙여요
function advTiles(src, a, seed, px) {
  const W = src.width, H = src.height, M = Math.min(glMax(), 4096), ref = Math.min(W, H);
  const run = (t, x, y) => advRun(null, () => t, t.width, t.height, a, { px, ref, org: [x, y], seed });
  if (W <= M && H <= M) return run(src, 0, 0);
  const pad = a.clarity ? Math.min(M >> 3, Math.ceil(ref * 0.02) * 3 + 4) : 0, step = M - pad * 2, out = mk(W, H), g = out.getContext('2d');   // 또렷하게는 둘레를 보고 계산해서 조각 가장자리를 겹쳐요
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    const x0 = Math.max(0, x - pad), y0 = Math.max(0, y - pad), w = Math.min(W, x + step + pad) - x0, hh = Math.min(H, y + step + pad) - y0;
    const t = mk(w, hh); t.getContext('2d').drawImage(src, -x0, -y0);
    const r = run(t, x0, y0); if (!r) return null;
    const cw = Math.min(step, W - x), ch = Math.min(step, H - y); g.drawImage(r, x - x0, y - y0, cw, ch, x, y, cw, ch);
  }
  return out;
}
// 보정한 새 캔버스 (보정이 없으면 c 그대로). px = 이 그림 1칸이 다 된 그림 몇 칸인지 (미리 보기에서 필름 알갱이 굵기를 맞춰요)
export async function adjApply(c, o, seed = 'batch', px = 1) {
  const a = adjValue(o); if (!a) return c;
  if (a.lut) { await ensureBitmap(a.lut); if (!cubeOf(a.lut)) { warn('lut', `'${a.lutN || '필터'}' 필터 파일을 찾지 못해서 빼고 보정했어요. 보정 칸에서 다시 골라 주세요.`); delete a.lut; delete a.lutA; delete a.lutN; } }
  let out = adjBase(c, a);   // 밝기·대비·채도·색온도 같은 것은 그릴 때 필터로
  if (advOn(a)) { const r = glOk() ? advTiles(out, a, seed, px) : null; if (r) out = r; else warn('gl', `이 컴퓨터에서는 필터 파일·프리셋의 일부 효과를 쓸 수 없어서 빼고 보정했어요. ${isApp() ? '그래픽 드라이버를 업데이트해 보세요.' : '브라우저 설정에서 하드웨어 가속을 켜 보세요.'}`); }   // 어려운 말 없이 (검수 93번)
  return out;
}

// ---- 워터마크 ----
export const POS = [['tl', '왼쪽 위'], ['tc', '가운데 위'], ['tr', '오른쪽 위'], ['ml', '왼쪽 가운데'], ['mc', '한가운데'], ['mr', '오른쪽 가운데'], ['bl', '왼쪽 아래'], ['bc', '가운데 아래'], ['br', '오른쪽 아래']];
const pics = new Map();   // 워터마크 그림 (id → 그림), 몇 장만
async function wmPic(id) {
  if (pics.has(id)) return pics.get(id);
  const b = await mediaBlob(id).catch(() => null); if (!b) return null;
  const bmp = await createImageBitmap(b); pics.set(id, bmp);
  while (pics.size > 3) { const k = pics.keys().next().value; const x = pics.get(k); if (x && x.close) x.close(); pics.delete(k); }
  return bmp;
}
const fontsOk = new Set();
async function wmFont(W, text) {
  const f = fontStr({ font: W.font, bold: W.bold, size: 40 }); if (fontsOk.has(f + text)) return;
  try { await loadMyFonts(); await loadProjectFonts(); await document.fonts.load(f, text); } catch (_) { /* 글꼴을 못 불러오면 기본 글꼴로 */ }
  fontsOk.add(f + text);
}
const lum = hex => { const n = parseInt(String(hex || '#fff').replace('#', ''), 16) || 0; return (0.2126 * (n >> 16 & 255) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255; };
// 한 번 얹을 도장(진하기 없이 또렷하게): 글자는 테두리까지, 그림은 정한 폭으로
async function stamp(W, S) {
  if (W.kind === 'img') {
    const pic = W.img && await wmPic(W.img); if (!pic) throw new Error('워터마크 그림을 찾지 못했어요. 워터마크 칸에서 다시 골라 주세요.');
    const w = Math.max(1, Math.round(S * clamp(+W.is || WM0.is, 1, 100) / 100)), t = mk(w, Math.max(1, Math.round(w * pic.height / pic.width))), g = t.getContext('2d');
    g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, t.width, t.height); return t;
  }
  const text = String(W.text || '').trim(); if (!text) return null;
  await wmFont(W, text);
  const px = Math.max(4, S * clamp(+W.ts || WM0.ts, 0.5, 40) / 100), lw = W.line ? Math.max(1, px * 0.08) : 0, font = fontStr({ font: W.font, bold: W.bold, size: px });
  const mg = mk(1, 1).getContext('2d'); mg.font = font; const m = mg.measureText(text);
  const asc = m.actualBoundingBoxAscent || px * 0.8, desc = m.actualBoundingBoxDescent || px * 0.2, left = m.actualBoundingBoxLeft || 0, right = m.actualBoundingBoxRight || m.width;
  const t = mk(Math.ceil(left + right + lw + 2), Math.ceil(asc + desc + lw + 2)), g = t.getContext('2d'), x = lw / 2 + 1 + left, y = lw / 2 + 1 + asc;
  g.font = font; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  if (lw) { g.lineWidth = lw; g.lineJoin = 'round'; g.strokeStyle = lum(W.color) > 0.5 ? 'rgba(0,0,0,.7)' : 'rgba(255,255,255,.8)'; g.strokeText(text, x, y); }   // 밝은 글자는 어두운 테두리, 어두운 글자는 밝은 테두리 (어느 바탕에서도 읽히게)
  g.fillStyle = W.color || '#ffffff'; g.fillText(text, x, y); return t;
}
// c 위에 워터마크를 얹어요 (c를 고쳐요). S0 = 크기를 셀 짧은 쪽 (미리 보기에서 긴 그림의 한 조각에 얹을 때 온 그림의 짧은 쪽을 줘요)
export async function wmDraw(c, o, S0 = 0) {
  const W = wmOf(o); if (!W.on) return c;
  const S = S0 || Math.min(c.width, c.height), st = await stamp(W, S); if (!st) return c;
  const g = c.getContext('2d'), pw = st.width, ph = st.height, mg = S * clamp(+W.margin || 0, 0, 30) / 100;
  g.save(); g.globalAlpha = clamp(+W.op || 0, 1, 100) / 100; g.globalCompositeOperation = 'source-over'; g.filter = 'none';
  if (W.tile) {   // 바둑판: 비스듬히(30°) 줄마다 반 칸씩 엇갈려요. 그림 밖에 떨어지는 것은 그리지 않아요 (긴 웹툰도 빨리)
    const a = -Math.PI / 6, cs = Math.cos(a), sn = Math.sin(a), sx = pw + Math.max(pw * 0.6, S * 0.06), sy = ph + Math.max(ph * 2.2, S * 0.06), cx = c.width / 2, cy = c.height / 2, R = Math.max(pw, ph);
    const uv = [[-cx, -cy], [cx, -cy], [-cx, cy], [cx, cy]].map(([x, y]) => [x * cs + y * sn, -x * sn + y * cs]), u0 = Math.min(...uv.map(p => p[0])), u1 = Math.max(...uv.map(p => p[0])), v0 = Math.min(...uv.map(p => p[1])), v1 = Math.max(...uv.map(p => p[1]));
    g.translate(cx, cy); g.rotate(a); let n = 0, row = 0;
    for (let v = v0 - sy / 2; v < v1 + sy && n < 40000; v += sy, row++) for (let u = u0 - sx + (row % 2) * sx / 2; u < u1 + sx && n < 40000; u += sx) {
      const x = cx + u * cs - v * sn, y = cy + u * sn + v * cs; if (x < -R || y < -R || x > c.width + R || y > c.height + R) continue;
      g.drawImage(st, u - pw / 2, v - ph / 2); n++;
    }
  } else {
    const p = POS.some(x => x[0] === W.pos) ? W.pos : 'br', x = p[1] === 'l' ? mg : p[1] === 'r' ? c.width - mg - pw : (c.width - pw) / 2, y = p[0] === 't' ? mg : p[0] === 'b' ? c.height - mg - ph : (c.height - ph) / 2;
    g.drawImage(st, Math.round(x), Math.round(y));
  }
  g.restore(); return c;
}

// ---- 할 일 차례 글 (batch.js의 flowText) ----
const sign = v => (v > 0 ? '+' + v : String(v));
export function fxFlow(o) {
  const out = [], A = adjOf(o), W = wmOf(o);
  if (adjValue(o)) out.push('보정 (' + [...BASIC.filter(([k]) => +A[k]).map(([k, t]) => `${t} ${sign(+A[k])}`), A.look && A.lookV ? A.look : '', A.lut ? `필터 ${A.lutN || ''}${+A.lutA !== 100 ? ' ' + A.lutA + '%' : ''}` : ''].filter(Boolean).join('·') + ')');
  if (W.on) out.push(fxCheck(o) ? '워터마크 (아직 비었어요)' : `워터마크 (${W.kind === 'img' ? `그림 ${W.imgN || ''}` : `'${String(W.text).trim()}'`}, ${W.tile ? '바둑판' : (POS.find(x => x[0] === W.pos) || POS[8])[1]})`);
  return out;
}
export const fitFlow = o => { const F = fitOf(o.cap); return F.on ? [`${F.mb}MB 이하`] : []; };

// ---- 화면 ----
// x = { B, keep(), update(), row(이름, 설명, …칸), first() 처리할 첫 그림, ref() 따라 할 그림판, prep(R, m, blob) 처리할 바탕 }
const put = (x, k, D, patch, save) => { x.B[k] = { ...pick(x.B, k, D), ...patch }; if (save) { x.keep(); x.update(); } else pv(x); };   // 끄는 동안(oninput)은 미리 보기만, 놓으면 저장
function slide(x, k, D, key, name, min, max, step = 1, unit = '', w = 120) {
  const v = +pick(x.B, k, D)[key], f = n => (unit === '%' ? n + '%' : key in ADJ0 && min < 0 ? sign(n) : String(n)), out = h('span.batch-qv', null, f(v));
  return [h('input.batch-q', { type: 'range', min, max, step, value: v, style: `width:${w}px`, 'aria-label': name, 'data-k': k + '.' + key, oninput: e => { put(x, k, D, { [key]: +e.target.value }); out.textContent = f(+e.target.value); }, onchange: () => { x.keep(); x.update(); } }), out];
}
const toggle = (x, k, D, label, note) => h('label.batch-row', null, h('input', { type: 'checkbox', checked: pick(x.B, k, D).on, 'data-k': k + '.on', onchange: e => put(x, k, D, { on: e.target.checked }, true) }), h('span', null, h('b', null, label), h('small', null, note)), h('span'));
export function fxRows(x) { return [...adjRows(x), ...wmRows(x), previewRow(x)].filter(Boolean); }

function adjRows(x) {
  const A = adjOf(x.B), out = [toggle(x, 'adj', ADJ0, '보정', '밝기·대비·채도·색온도·선명하게를 모든 그림에 똑같이 바꿔요. 보정 프리셋이나 필터 파일(.cube)도 골라요. 크기를 맞춘 뒤 입히고, 흰칠은 그 위에 얹어서 하얀 그대로예요.')];
  if (!A.on) return out;
  const grid = h('span', { style: 'display:grid;grid-template-columns:auto auto auto;gap:4px 8px;align-items:center' }, BASIC.flatMap(([k, t, lo = -100]) => [h('span', { style: 'font-size:calc(12px*var(--fs,1));color:var(--dim)' }, t), ...slide(x, 'adj', ADJ0, k, t, lo, 100)]));
  out.push(x.row('밝기·대비·채도·색온도·선명하게', '0이 그대로예요 (선명하게는 0에서 올려요). 프리셋을 골랐으면 그 위에 더해요.', grid, h('button.btn.small', { title: '다섯 가지를 모두 0으로', onclick: () => put(x, 'adj', ADJ0, { bright: 0, contrast: 0, sat: 0, temp: 0, sharp: 0 }, true) }, '0으로')));
  const looks = ADJ_LOOKS.map(([n, v]) => ({ n, v })), mine = myAdjLooks().map(l => ({ n: l.name, v: l.v })), known = !A.look || [...looks, ...mine].some(l => l.n === A.look);
  const lookSel = h('select.text', { 'aria-label': '보정 프리셋', 'data-k': 'adj.look', onchange: e => { const [g, i] = e.target.value.split(':'), L = g === 'b' ? looks[+i] : g === 'm' ? mine[+i] : null; if (g === 'k') return; put(x, 'adj', ADJ0, { look: L ? L.n : '', lookV: L ? JSON.parse(JSON.stringify(L.v)) : null }, true); } },
    h('option', { value: '' }, '안 써요'), known ? null : h('option', { value: 'k:', selected: true }, `${A.look} (저장해 둔 값)`),
    h('optgroup', { label: '기본 프리셋' }, looks.map((l, i) => h('option', { value: 'b:' + i, selected: A.look === l.n && !mine.some(m => m.n === l.n) }, l.n))),
    mine.length ? h('optgroup', { label: '내 프리셋' }, mine.map((l, i) => h('option', { value: 'm:' + i, selected: A.look === l.n }, l.n))) : null);
  out.push(x.row('보정 프리셋', '이미지 작업실 보정 탭의 프리셋과 같아요. 고를 때의 값을 담아 두어서, 나중에 프리셋을 지워도 이 방법은 그대로예요.', lookSel));
  const L = myLuts(), lutSel = h('select.text', { 'aria-label': '필터 파일', 'data-k': 'adj.lut', onchange: e => { const v = e.target.value; if (v === '+file') { e.target.value = A.lut; lutFile(x); return; } const f = L.find(l => l.id === v); put(x, 'adj', ADJ0, { lut: f ? f.id : '', lutN: f ? f.name : '', lutA: 100 }, true); } },
    h('option', { value: '' }, '안 써요'), L.map(l => h('option', { value: l.id, selected: A.lut === l.id }, l.name)), A.lut && !L.some(l => l.id === A.lut) ? h('option', { value: A.lut, selected: true }, A.lutN || '필터') : null, h('option', { value: '+file' }, '필터 파일 넣기… (.cube)'));
  out.push(x.row('필터 파일', A.lut ? '세기로 얼마나 입힐지 정해요.' : '내 필터 목록(이미지 작업실과 같아요)에서 골라요.', lutSel, ...(A.lut ? slide(x, 'adj', ADJ0, 'lutA', '필터 세기', 0, 100, 1, '%', 100) : [])));
  return out;
}
// .cube 필터 파일을 내 필터 목록에 넣고 바로 골라요 (이미지 작업실의 필터 넣기와 같은 목록)
function lutFile(x) {
  const inp = h('input', { type: 'file', accept: '.cube,text/plain' });
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return; let L;
    try { L = parseCube(await f.text()); } catch (e) { toast(e && e.message === '1d' ? '이 필터 파일은 쓸 수 없는 종류예요. 보정 프로그램에서 색 보정용으로 내보낸 다른 .cube 파일을 넣어 주세요.' : `'${f.name}' 파일을 필터로 읽지 못했어요. 보정 프로그램에서 내보낸 .cube 필터 파일인지 봐 주세요.`, 'err'); return; }   // 어려운 말 없이 (검수 93번)
    const name = f.name.replace(/\.cube$/i, '').trim().slice(0, 30) || '필터';
    const m = await addMedia(new File([await cubePng(L)], name + '.cube.png', { type: 'image/png' }), null, { hidden: true, lut: L.n });
    settings.set('adjLuts', [{ id: m.id, name }, ...myLuts().filter(v => v.name !== name)].slice(0, 40)); emit();
    put(x, 'adj', ADJ0, { lut: m.id, lutN: name, lutA: 100 }, true); toast(`'${name}' 필터를 넣었어요. 이미지 작업실의 필터 목록에도 나와요.`);
  };
  inp.click();
}

function wmRows(x) {
  const W = wmOf(x.B), out = [toggle(x, 'wm', WM0, '워터마크', '모든 그림에 글자나 로고 그림을 얹어요. 흰칠과 크기 맞추기까지 다 한 뒤 맨 위에 얹어요. 크기와 여백은 그림 크기에 맞춰 같은 비율로 얹혀요.')];
  if (!W.on) return out;
  const set = (patch, save = true) => put(x, 'wm', WM0, patch, save);
  out.push(x.row('얹을 것', W.kind === 'img' ? '보관함의 그림이나 파일에서 로고를 골라요. 투명한 PNG가 가장 깔끔해요.' : '글자를 적어요. 예: @내닉네임, 사이트 주소', h('select.text', { 'aria-label': '워터마크 종류', 'data-k': 'wm.kind', onchange: e => set({ kind: e.target.value }) }, [['text', '글자'], ['img', '그림 (로고)']].map(([v, t]) => h('option', { value: v, selected: W.kind === v }, t)))));
  if (W.kind === 'img') {
    const th = W.img && state.thumbs.get(W.img);
    out.push(x.row('워터마크 그림', W.img ? `'${W.imgN || '고른 그림'}' 그림을 얹어요.` : '아직 고르지 않았어요.', th ? h('img', { src: th, alt: '', style: 'width:40px;height:40px;object-fit:contain;background:var(--well);border-radius:3px' }) : null,
      h('button.btn.small', { 'data-k': 'wm.pickBin', onclick: () => pickFromBin(x) }, '보관함에서…'), h('button.btn.small', { 'data-k': 'wm.pickFile', onclick: () => pickFile(x) }, '파일에서…')));
    out.push(x.row('그림 폭', '그림의 짧은 쪽에 견준 폭이에요.', ...slide(x, 'wm', WM0, 'is', '워터마크 그림 폭', 2, 100, 1, '%')));
  } else {
    out.push(x.row('글자', '', h('input.text.batch-name', { type: 'text', value: W.text, maxlength: 80, spellcheck: 'false', placeholder: '@내닉네임', 'aria-label': '워터마크 글자', 'data-k': 'wm.text', oninput: e => set({ text: e.target.value }, false), onchange: () => { x.keep(); x.update(); } })));
    out.push(x.row('글꼴·굵기', '', fontSel(W.font, v => set({ font: v }), 'width:180px'), h('label.check', null, h('input', { type: 'checkbox', checked: !!W.bold, 'data-k': 'wm.bold', onchange: e => set({ bold: e.target.checked }) }), '굵게')));
    out.push(x.row('글자 크기·색', '크기는 그림의 짧은 쪽에 견준 %예요. 테두리를 켜면 밝은 바탕·어두운 바탕 어디서나 읽혀요.', ...slide(x, 'wm', WM0, 'ts', '워터마크 글자 크기', 1, 20, 0.5, '%', 100),
      h('input', { type: 'color', value: W.color, 'aria-label': '워터마크 글자색', 'data-k': 'wm.color', oninput: e => set({ color: e.target.value }, false), onchange: () => { x.keep(); x.update(); } }),
      h('label.check', null, h('input', { type: 'checkbox', checked: !!W.line, 'data-k': 'wm.line', onchange: e => set({ line: e.target.checked }) }), '테두리')));
  }
  out.push(x.row('진하기', '낮출수록 비쳐 보여요.', ...slide(x, 'wm', WM0, 'op', '워터마크 진하기', 5, 100, 1, '%')));
  const posGrid = h('span.batch-chips', { role: 'group', 'aria-label': '워터마크 자리', style: 'display:grid;grid-template-columns:repeat(3,24px);gap:3px' }, POS.map(([p, t]) => h('button.btn.small' + (W.pos === p && !W.tile ? '.on' : ''), { title: t, 'aria-label': t, 'aria-pressed': String(W.pos === p && !W.tile), 'data-k': 'wm.pos.' + p, disabled: !!W.tile, style: 'width:24px;height:24px;padding:0;min-width:0', onclick: () => set({ pos: p }) }, W.pos === p ? '●' : '')));
  out.push(x.row('자리', W.tile ? '바둑판처럼 그림 전체에 비스듬히 여러 번 얹어요. 퍼 가기를 막을 때 좋아요.' : `${(POS.find(p => p[0] === W.pos) || POS[8])[1]}에 얹어요. 여백은 그림의 짧은 쪽에 견준 %예요.`, posGrid, ...(W.tile ? [] : slide(x, 'wm', WM0, 'margin', '워터마크 여백', 0, 20, 0.5, '%', 90)),
    h('label.check', null, h('input', { type: 'checkbox', checked: !!W.tile, 'data-k': 'wm.tile', onchange: e => set({ tile: e.target.checked }) }), '바둑판')));
  return out;
}
// 보관함의 그림에서 고르기
function pickFromBin(x) {
  const ms = state.project.media.filter(m => m.type === 'image' && !m.hidden);
  if (!ms.length) { toast('보관함에 그림이 없어요. \'파일에서…\'로 골라 주세요.'); return; }
  let d = null;
  const card = m => h('button.bub-pre', { title: m.name, 'aria-label': m.name, style: 'background:var(--well);color:var(--dim)', onclick: () => { d.close(); put(x, 'wm', WM0, { img: m.id, imgN: m.name }, true); } },
    h('img', { src: state.thumbs.get(m.id) || '', alt: '', style: 'width:100%;height:74px;object-fit:contain;display:block;pointer-events:none' }), h('span', { style: 'display:block;font-size:calc(11px*var(--fs,1));line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 3px' }, m.name));
  d = dialog({ title: '워터마크로 얹을 그림 고르기', wide: true, body: h('div', { style: 'display:grid;gap:10px;max-height:64vh;overflow:auto' }, h('p.dlg-text', null, '투명한 바탕의 로고 그림이 가장 깔끔해요.'), h('div.bub-grid', { style: 'grid-template-columns:repeat(5,1fr)' }, ms.map(card))), buttons: [{ label: '닫기' }] });
}
// 파일에서 고르기: 보관함에 숨겨 넣어 두고 이 컴퓨터에서 계속 써요 (필터 파일처럼)
function pickFile(x) {
  const inp = h('input', { type: 'file', accept: 'image/*' });
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f || !isImage(f)) return;
    try { const m = await addMedia(f, null, { hidden: true, meta: false }); emit(); put(x, 'wm', WM0, { img: m.id, imgN: f.name }, true); }
    catch (_) { toast('그림을 열지 못했어요. PNG·JPG·WebP 그림인지 봐 주세요.', 'err'); }
  };
  inp.click();
}

// ---- 미리 보기: 처리할 첫 그림에 보정·워터마크만 입혀 봐요 (AI 일은 빼고). 막대를 끄는 동안에도 바로 바뀌어요 ----
// 미리 볼 그림은 앞·뒤 단추로 골라요 (PV.at = 대상 안의 차례). 아주 긴 그림은 다 줄이면 가는 띠가 돼서, 폭에 맞춰 워터마크가 얹히는 쪽만 잘라 보여요 (검수 47번)
const PV = { cv: null, cap: null, nav: null, seq: 0, key: '', base: null, full: [1, 1], crop: null, at: 0, t: 0 };
const LONG = 2.2;   // 긴 쪽이 짧은 쪽의 이만큼 넘으면 조각으로 보여요
function previewRow(x) {
  if (!adjOf(x.B).on && !wmOf(x.B).on) return null;
  if (!PV.cv) { PV.cv = h('canvas', { width: 1, height: 1, 'data-k': 'fxPreview', 'aria-label': '보정·워터마크 미리 보기', style: 'display:block;max-width:100%;margin-top:6px;border-radius:3px;background:repeating-conic-gradient(#8883 0 25%, transparent 0 50%) 0 0/16px 16px' }); PV.cap = h('small'); }
  const L = x.list ? x.list() : [x.first()].filter(Boolean), n = L.length; PV.at = Math.max(0, Math.min(PV.at, n - 1));
  const go = d => { PV.at = (PV.at + d + n) % n; PV.nav.querySelector('[data-k="fxPvAt"]').textContent = `${PV.at + 1} / ${n}`; pv(x, 0); };
  PV.nav = n > 1 ? h('span.batch-chips', { role: 'group', 'aria-label': '미리 볼 그림' }, h('button.btn.small', { title: '앞 그림으로 미리 보기', 'aria-label': '앞 그림으로 미리 보기', 'data-k': 'fxPvPrev', onclick: () => go(-1) }, '◀'),
    h('span', { 'data-k': 'fxPvAt', style: 'font-size:calc(12px*var(--fs,1));color:var(--dim);min-width:44px;text-align:center' }, `${PV.at + 1} / ${n}`), h('button.btn.small', { title: '다음 그림으로 미리 보기', 'aria-label': '다음 그림으로 미리 보기', 'data-k': 'fxPvNext', onclick: () => go(1) }, '▶')) : null;
  pv(x, 0);
  return h('div.batch-row', null, h('span'), h('span', null, h('b', null, '미리 보기'), PV.cap, PV.cv), PV.nav || h('span'));
}
// 긴 그림에서 볼 조각 [x, y, w, h]: 폭(또는 높이) 그대로 짧은 쪽의 0.75배 길이만큼. 워터마크가 위면 위, 아래면 아래, 가운데·바둑판이면 가운데
function cropOf(w, hh, W) {
  const tall = hh >= w, S = Math.min(w, hh), L = Math.round(S * 0.75), p = W.on && !W.tile ? W.pos : 'mc', at = (tall ? p[0] : p[1]), len = tall ? hh : w;
  const o = at === 't' || at === 'l' ? 0 : at === 'b' || at === 'r' ? len - L : Math.round((len - L) / 2);
  return tall ? [0, o, w, L] : [o, 0, L, hh];
}
function pv(x, ms = 50) { clearTimeout(PV.t); PV.t = setTimeout(() => paintPv(x), ms); }
const shrinkTo = (c, W, H) => { const k = Math.min(1, W / c.width, H / c.height), t = mk(Math.round(c.width * k), Math.round(c.height * k)), g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, t.width, t.height); return t; };
export const previewState = () => ({ busy: !!PV.t, key: PV.key, w: PV.cv ? PV.cv.width : 0, h: PV.cv ? PV.cv.height : 0, seq: PV.seq, text: PV.cap ? PV.cap.textContent : '' });   // 시험용
async function paintPv(x) {
  PV.t = 0; const tok = ++PV.seq; if (!PV.cv || !PV.cv.isConnected) return;
  const B = x.B, L = x.list ? x.list() : [x.first()].filter(Boolean), m = L[Math.max(0, Math.min(PV.at, L.length - 1))]; if (!m) { PV.cap.textContent = '처리할 그림이 없어요.'; return; }
  const R = B.follow ? x.ref() : null, W = wmOf(B), key = m.id + '|' + (R ? JSON.stringify(R.c) : '') + '|' + (x.edKey ? x.edKey(m) : '') + '|' + (W.on && !W.tile ? W.pos : 'mc');
  try {
    if (PV.key !== key) {
      const blob = await mediaBlob(m.id); if (!blob) throw new Error('그림 파일이 없어요.'); let full = await x.prep(R, m, blob); if (tok !== PV.seq) return;
      PV.full = [full.width, full.height]; PV.crop = null;
      if (Math.max(full.width, full.height) > LONG * Math.min(full.width, full.height)) { const [cx, cy, cw, ch] = PV.crop = cropOf(full.width, full.height, W), t = mk(cw, ch); t.getContext('2d').drawImage(full, -cx, -cy); full = t; }
      PV.base = shrinkTo(full, 440, 300); PV.key = key;
    }
    let c = mk(PV.base.width, PV.base.height); c.getContext('2d').drawImage(PV.base, 0, 0);
    const k = (PV.crop ? PV.crop[2] : PV.full[0]) / c.width;   // 조각 1칸이 다 된 그림 몇 칸인지
    c = await adjApply(c, B, 'batch', k); await wmDraw(c, B, PV.crop ? Math.min(...PV.full) / k : 0);
    if (tok !== PV.seq) return;
    PV.cv.width = c.width; PV.cv.height = c.height; PV.cv.getContext('2d').drawImage(c, 0, 0);
    PV.cap.textContent = `'${m.name}'에 입혀 본 모습이에요. 보정과 워터마크만 보여요 (배경 지우기·선화 같은 AI 일은 빼고).` + (PV.crop ? ' 아주 긴 그림이라 워터마크가 얹히는 쪽만 잘라 보여요.' : '');
  } catch (e) { if (tok === PV.seq) PV.cap.textContent = e.message || '미리 보지 못했어요.'; }
}

// '저장'의 용량 맞추기 칸. png = PNG로 나갈 수 있는지 (그때만 'PNG가 넘을 때' 칸이 나와요)
export function fitRows(x, png) {
  const F = fitOf(x.B.cap), set = patch => { x.B.cap = { ...F, ...patch }; x.keep(); x.update(); };
  return [h('label.batch-row', null, h('input', { type: 'checkbox', checked: F.on, 'data-k': 'cap.on', onchange: e => set({ on: e.target.checked }) }),
    h('span', null, h('b', null, '용량 맞추기'), h('small', null, F.on ? `JPG·WebP는 넘는 그림만 화질을 낮춰 맞추고, 화질 ${MIN_Q}으로도 넘으면 크기를 조금 줄여요. 넘는 파일은 만들지 않아요.` : '올리는 곳의 용량 제한에 맞춰요. 넘는 그림만 화질을 낮추거나 크기를 조금 줄여요.')),
    h('span.batch-ctl', null, h('input.num.batch-num', { type: 'number', min: 0.05, max: 500, step: 0.1, value: F.mb, disabled: !F.on, 'aria-label': '용량 (MB 이하)', 'data-k': 'cap.mb', onchange: e => set({ mb: Math.round(clamp(+e.target.value || F.mb, 0.05, 500) * 100) / 100 }) }), h('span', null, 'MB 이하'))),
  F.on && png && x.row('PNG가 넘을 때', 'PNG는 화질로는 용량이 줄지 않아요. 넘을 때 크기를 줄일지, WebP·JPG로 바꿀지 골라요. 바꾸면 파일 이름 끝도 .webp·.jpg로 바뀌어요.', h('select.text', { 'aria-label': 'PNG가 넘을 때', 'data-k': 'cap.png', onchange: e => set({ png: e.target.value }) }, FIT_PNG.map(([v, t]) => h('option', { value: v, selected: F.png === v }, t))))].filter(Boolean);
}
