// 내 움직임: 바깥(움직임 재는 스킬, 영상에서 따오기)에서 만든 움직임을 받아 '나타날 때 · 있는 동안 · 사라질 때' 목록에 더해요.
// 움직임 하나 = { id, rev, name, kind('in'|'loop'|'out'), data }. data는 Animate.css 움직임과 같은 모양 { kf, ease?, origin?, dur? }에
// 새 칸(bl 흐림, cp 드러내기, ls 자간, gw 후광, rgb 색 번짐, col 채움색)을 더할 수 있어요.
// 움직임 엔진(fx.gen.js)은 이름으로 계산을 기억해 두어서, 고치면 판(rev)을 올려 새 이름 'my:<id>@<rev>'로 다시 넣어요.
// 작업에 쓴 움직임은 작업(state.project.motions)에도 한 벌 담아서, 내 움직임이 없는 다른 컴퓨터에서 열어도 그대로 움직여요.
import { settings } from './settings.js';
import { state, uid } from './store.js';

export const MOTIONS_MAX = 100;
export const myMotions = () => settings.get('videoMotions') || [];
export const nameOf = m => `my:${m.id}@${m.rev}`;
export const isMy = n => typeof n === 'string' && n.startsWith('my:');
const idOfName = n => (isMy(n) ? n.slice(3).split('@')[0] : null);
export const motionOf = n => { const id = idOfName(n); return id ? myMotions().find(m => m.id === id) || null : null; };
// 지금 판의 이름 (예전 판 이름으로 저장된 꾸밈·글자도 지금 판을 가리키게)
export const liveName = n => { const m = motionOf(n); return m ? nameOf(m) : n; };
export const KINDS = { in: '나타날 때', loop: '있는 동안', out: '사라질 때' };
export const SLOT = { in: 'ain', loop: 'aloop', out: 'aout' };

// ---- 키프레임 칸 ----
const OLD = ['tx', 'ty', 'sx', 'sy', 'r', 'rx', 'ry', 'kx', 'ky', 'op'];
export const NEW = ['bl', 'cp', 'ls', 'gw', 'rgb', 'col'];
const ID = { tx: 0, ty: 0, sx: 1, sy: 1, r: 0, rx: 0, ry: 0, kx: 0, ky: 0, op: 1, bl: 0, cp: 1, ls: 0, gw: 1, rgb: 0, col: null };
const KF_KEYS = new Set([...OLD, ...NEW, 'ease', '_t']);
const DATA_KEYS = new Set(['kf', 'ease', 'origin', 'dur', 'cpDir', 'cpSoft', 'name', 'kind']);
const isEase = e => Array.isArray(e) && e.length === 4 && e.every(Number.isFinite);
const isLen = v => Array.isArray(v) && v.length === 2 && Number.isFinite(v[0]) && (v[1] === 'px' || v[1] === '%');
const HEX = /^#[0-9a-f]{6}$/i;
// 받은 움직임을 고르게 다듬어요: 모르는 칸은 빼고, 뺀 이름을 dropped에 모아요. 쓸 수 없으면 null
export function cleanMotion(d, dropped = new Set()) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.kf) || !d.kf.length) return null;
  const out = {};
  for (const k of Object.keys(d)) if (!DATA_KEYS.has(k)) dropped.add(k);
  out.kf = [];
  for (const row of d.kf) {
    if (!Array.isArray(row) || !Number.isFinite(row[0]) || !row[1] || typeof row[1] !== 'object') continue;
    const f = {}, t = Math.min(1, Math.max(0, row[0]));
    for (const [k, v] of Object.entries(row[1])) {
      if (!KF_KEYS.has(k)) { dropped.add(k); continue; }
      if (k === 'ease') { if (isEase(v)) f.ease = v.slice(); continue; }
      if (k === '_t') { f._t = !!v; continue; }
      if (k === 'tx' || k === 'ty') { if (isLen(v)) f[k] = [v[0], v[1]]; else if (Number.isFinite(v)) f[k] = [v, 'px']; continue; }
      if (k === 'col') { if (HEX.test(v)) f.col = v.toLowerCase(); continue; }
      if (Number.isFinite(v)) f[k] = v;
    }
    if (f._t === undefined && ['tx', 'ty', 'sx', 'sy', 'r', 'rx', 'ry', 'kx', 'ky'].some(k => f[k] !== undefined)) f._t = true;   // 변형 값이 있으면 변형 칸으로
    out.kf.push([t, f]);
  }
  if (!out.kf.length) return null;
  out.kf.sort((a, b) => a[0] - b[0]);
  if (isEase(d.ease)) out.ease = d.ease.slice();
  if (typeof d.origin === 'string') out.origin = d.origin.slice(0, 40);
  if (Number.isFinite(d.dur) && d.dur > 0) out.dur = d.dur;
  if (['ltr', 'rtl', 'ttb', 'btt', 'center'].includes(d.cpDir)) out.cpDir = d.cpDir;
  if (Number.isFinite(d.cpSoft)) out.cpSoft = Math.min(1, Math.max(0, d.cpSoft));
  return out;
}
export const hasNew = d => !!d && (d.kf || []).some(([, f]) => NEW.some(k => f[k] !== undefined));

// ---- 엔진에 넣기 ----
let F = null;
const projMotions = () => (state.project && state.project.motions) || {};
// fxLib()이 처음 만들어질 때와 내 움직임·작업이 바뀔 때 불러요
export function registerMotions(lib) {
  if (lib) F = lib; if (!F) return;
  const put = (n, data, label) => { if (!F.ANIM_CSS[n]) F.ANIM_CSS[n] = data; if (label && !F.AN_KO[n]) F.AN_KO[n] = label; };
  for (const m of myMotions()) put(nameOf(m), m.data, m.name);
  for (const [n, x] of Object.entries(projMotions())) if (x && x.data) put(n, x.data, x.name);
}
settings.on(k => { if (k === 'videoMotions') registerMotions(); });
// 글자에 내 움직임을 걸 때 작업에도 한 벌 담아요 (다른 컴퓨터에서 열어도 움직이게)
export function keepInProject(n) {
  if (!isMy(n) || !state.project) return; const m = motionOf(n); if (!m) return;
  const P = state.project.motions || (state.project.motions = {}); const cur = nameOf(m);
  if (!P[cur]) P[cur] = { name: m.name, kind: m.kind, data: JSON.parse(JSON.stringify(m.data)) };
}

// ---- 계산 (fx.gen.js의 animPrep·animAt과 똑같은 방법 + 새 칸) ----
const bezC = new Map();
function bezier(e) {
  const k = e.join(','); if (bezC.has(k)) return bezC.get(k);
  const [x1, y1, x2, y2] = e, cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = t => ((ax * t + bx) * t + cx) * t, Y = t => ((ay * t + by) * t + cy) * t, dX = t => (3 * ax * t + 2 * bx) * t + cx;
  const f = x => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x; for (let i = 0; i < 8; i++) { const d = dX(t); if (Math.abs(d) < 1e-6) break; t -= (X(t) - x) / d; }
    if (t < 0 || t > 1 || Math.abs(X(t) - x) > 1e-3) { let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { t = (lo + hi) / 2; if (X(t) < x) lo = t; else hi = t; } }
    return Y(t);
  };
  bezC.set(k, f); return f;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const stops = new Map();
const dataOf = n => (F && F.ANIM_CSS[n]) || (motionOf(n) && n === nameOf(motionOf(n)) ? motionOf(n).data : null) || (projMotions()[n] || {}).data || null;
function prep(n) {
  if (stops.has(n)) return stops.get(n);
  const A = dataOf(n); if (!A) return null;
  const def = A.ease || [0.25, 0.1, 0.25, 1], easeAt = new Map();
  for (const [o, f] of A.kf) if (f.ease) easeAt.set(o, f.ease);
  const idv = p => (p === 'tx' || p === 'ty' ? [0, 'px'] : ID[p]), S = {};
  const T = ['tx', 'ty', 'sx', 'sy', 'r', 'rx', 'ry', 'kx', 'ky'];
  for (const p of [...T, 'op', ...NEW]) {
    const plain = !T.includes(p);   // 진하기·새 칸은 적힌 칸에서만, 변형은 변형 칸(_t)에서만 (빠진 값은 처음 값)
    if (NEW.includes(p) && !A.kf.some(([, f]) => f[p] !== undefined)) continue;
    const st = [];
    for (const [o, f] of A.kf) {
      if (plain ? f[p] === undefined : !f._t) continue;
      const v = f[p] === undefined ? idv(p) : f[p], e = easeAt.get(o) || def;
      if (st.length && st[st.length - 1][0] === o) st[st.length - 1] = [o, v, e]; else st.push([o, v, e]);
    }
    if (p === 'col') { if (!st.length) continue; if (st[0][0] > 0) st.unshift([0, st[0][1], easeAt.get(0) || def]); if (st[st.length - 1][0] < 1) st.push([1, st[st.length - 1][1], def]); S[p] = st; continue; }   // 색은 처음·끝을 가장 가까운 색으로
    if (!st.length || st[0][0] > 0) st.unshift([0, idv(p), easeAt.get(0) || def]);
    if (st[st.length - 1][0] < 1) st.push([1, idv(p), def]);
    S[p] = st;
  }
  const o = String(A.origin || 'center').split(/\s+/);
  const R = { S, ox: o.includes('left') ? -0.5 : o.includes('right') ? 0.5 : 0, oy: o.includes('top') ? -0.5 : o.includes('bottom') ? 0.5 : 0, dur: A.dur || 1, cpDir: A.cpDir || 'ltr', cpSoft: A.cpSoft ?? 0.15 };
  stops.set(n, R); return R;
}
const rgbOf = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const hex2 = v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');
// 진행도 p(0~1)의 모양. animAt과 같은 값 + 새 칸(있을 때만)
export function myAt(n, p, w, h, base) {
  const R = prep(n), o = { tx: 0, ty: 0, sx: 1, sy: 1, r: 0, rx: 0, ry: 0, kx: 0, ky: 0, op: 1, ox: 0, oy: 0 }; if (!R) return o;
  for (const k in R.S) {
    const st = R.S[k]; let i = 0; while (i < st.length - 2 && p > st[i + 1][0]) i++;
    const a = st[i], b = st[i + 1] || a, span = b[0] - a[0], q = span > 0 ? bezier(a[2])(clamp((p - a[0]) / span, 0, 1)) : 1;
    if (k === 'col') { const A = rgbOf(a[1]), B = rgbOf(b[1]); o.col = '#' + A.map((v, j) => hex2(v + (B[j] - v) * q)).join(''); continue; }
    const val = v => (Array.isArray(v) ? v[0] * (v[1] === '%' ? (k === 'tx' ? w : h) / 100 : base) : v);
    o[k] = val(a[1]) + (val(b[1]) - val(a[1])) * q;
  }
  if (o.bl != null) o.bl *= base; if (o.rgb != null) o.rgb *= base;   // 흐림·색 번짐은 px (화면 짧은 쪽 1000 기준)
  if (o.cp != null) { o.cpDir = R.cpDir; o.cpSoft = R.cpSoft; }
  o.ox = R.ox * w; o.oy = R.oy * h; return o;
}
// 판이 바뀌어 계산을 새로 해야 할 때 (같은 이름은 데이터가 같아서 보통은 필요 없어요)
export const forget = n => stops.delete(n);

// ---- 저장·고치기·지우기 ----
// 새 움직임: 이름을 돌려줘요. 꽉 찼으면 null
export function addMotion({ name, kind, data, id, rev }) {
  const L = myMotions(); if (L.length >= MOTIONS_MAX) return null;
  const m = { id: id || uid('m'), rev: rev || 1, name: String(name || '내 움직임').slice(0, 40), kind: KINDS[kind] ? kind : 'in', data };
  settings.set('videoMotions', [...L, m]); registerMotions(); return nameOf(m);
}
// 데이터를 고치면 판을 올려 새 이름으로 넣고, 그 움직임을 쓰는 꾸밈과 지금 작업의 글자도 새 이름으로 바꿔요
export function updateMotion(id, patch) {
  const m0 = myMotions().find(m => m.id === id); if (!m0) return null;
  const m = { ...m0, ...patch, rev: patch.data ? m0.rev + 1 : m0.rev };
  settings.set('videoMotions', myMotions().map(x => (x.id === id ? m : x)));
  if (patch.data) { registerMotions(); renameEverywhere(id, nameOf(m)); }
  else if (F) F.AN_KO[nameOf(m)] = m.name;
  return nameOf(m);
}
function renameEverywhere(id, to) {
  const fix = o => { for (const k of ['ain', 'aloop', 'aout']) if (o && o[k] && idOfName(o[k].n) === id) o[k].n = to; };
  const looks = (settings.get('videoLooks') || []).map(L => { const c = JSON.parse(JSON.stringify(L)); fix(c.look); return c; });
  settings.set('videoLooks', looks);
  let used = false;
  for (const s of (state.project && state.project.sequences) || []) for (const o of s.overs || []) { const b = JSON.stringify([o.ain, o.aloop, o.aout]); fix(o); if (b !== JSON.stringify([o.ain, o.aloop, o.aout])) used = true; }
  if (used) keepInProject(to);
}
// 이 움직임을 쓰는 내 꾸밈 이름들
export const looksUsing = id => (settings.get('videoLooks') || []).filter(L => ['ain', 'aloop', 'aout'].some(k => L.look && L.look[k] && idOfName(L.look[k].n) === id)).map(L => L.name);
export function dropMotion(id) { settings.set('videoMotions', myMotions().filter(m => m.id !== id)); }

// ---- 꾸밈 파일 (.potelook.json) ----
export const LOOK_EXT = '.potelook.json';
// 꾸밈 하나를 파일 내용으로: 쓰는 내 움직임을 함께 담아요
export function lookFile(L, lookKeys) {
  const look = {}; for (const k of [...lookKeys, 'font']) if (L.look && L.look[k] != null) look[k] = JSON.parse(JSON.stringify(L.look[k]));
  const motions = {};
  for (const k of ['ain', 'aloop', 'aout']) {
    const a = look[k]; if (!a || !isMy(a.n)) continue;
    const m = motionOf(a.n), n = m ? nameOf(m) : a.n, d = m ? m.data : (projMotions()[a.n] || {}).data; a.n = n;
    if (d) motions[n] = { name: m ? m.name : (projMotions()[n] || {}).name || '내 움직임', kind: m ? m.kind : k === 'ain' ? 'in' : k === 'aloop' ? 'loop' : 'out', ...JSON.parse(JSON.stringify(d)) };
  }
  return { format: 'pote-look', version: 1, name: L.name, look, motions, source: { tool: 'pote-studio' } };
}
// 파일 내용을 읽어 { name, look, motions: [{ key, name, kind, data }], dropped: [...] }로. 쓸 수 없으면 오류 글을 던져요
export function readLookFile(j, lookKeys) {
  if (!j || j.format !== 'pote-look') throw new Error('포테 꾸밈 파일이 아니에요.');
  const dropped = new Set(), look = {}, keys = new Set([...lookKeys, 'font']);
  for (const [k, v] of Object.entries(j.look || {})) { if (keys.has(k)) look[k] = v; else dropped.add(k); }
  for (const k of ['ain', 'aloop', 'aout']) { const a = look[k]; if (a == null) continue; if (!a || typeof a.n !== 'string') { delete look[k]; dropped.add(k); continue; } look[k] = { n: a.n, d: Number.isFinite(a.d) ? clamp(a.d, 0.1, 20) : 0.6 }; }
  const motions = [];
  for (const [key, x] of Object.entries(j.motions || {})) {
    const data = cleanMotion(x, dropped); if (!data) { dropped.add(key); continue; }
    for (const k of ['name', 'kind']) delete data[k];
    const slot = ['ain', 'aloop', 'aout'].find(k => look[k] && look[k].n === key), kind = KINDS[x.kind] ? x.kind : slot === 'aloop' ? 'loop' : slot === 'aout' ? 'out' : 'in';
    motions.push({ key, name: String(x.name || j.name || '내 움직임').slice(0, 40), kind, data });
  }
  for (const k of ['ain', 'aloop', 'aout']) if (look[k] && isMy(look[k].n) && !motions.some(m => m.key === look[k].n) && !dataOf(look[k].n)) { dropped.add(k); delete look[k]; }   // 파일에 없는 내 움직임
  if (j.version !== 1) dropped.add('version ' + j.version);
  return { name: String(j.name || '불러온 꾸밈').slice(0, 30), look, motions, dropped: [...dropped] };
}
// 읽은 움직임을 내 움직임에 넣고, 꾸밈 속 이름을 넣은 이름으로 바꿔요. 같은 아이디·같은 데이터면 있는 것을 그대로 써요
export function takeMotions(R) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const x of R.motions) {
    const want = x.key.match(/^my:([A-Za-z0-9_-]{1,40})@(\d+)$/), id = want && want[1], rev = want ? +want[2] : 1;
    const had = id && myMotions().find(m => m.id === id);
    let n;
    if (had && same(had.data, x.data)) n = nameOf(had);
    else if (had) n = addMotion({ name: x.name, kind: x.kind, data: x.data });   // 아이디는 같은데 내용이 다르면 새로
    else n = addMotion({ name: x.name, kind: x.kind, data: x.data, id: id || undefined, rev });
    if (!n) throw new Error(`내 움직임은 ${MOTIONS_MAX}가지까지예요. 안 쓰는 움직임을 지우고 다시 불러와 주세요.`);
    for (const k of ['ain', 'aloop', 'aout']) if (R.look[k] && R.look[k].n === x.key) R.look[k].n = n;
  }
  return R.look;
}
