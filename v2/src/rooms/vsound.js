// 영상 작업실의 소리: 장면(영상 클립) 소리 끄기 · 전체 소리 크기 · 소리 막대의 서서히 표시 · 박자 찾기와 박자에 장면 맞추기.
// 영상 작업실(video.js)은 여기 함수를 한 줄씩만 불러요. 재생 막대·고른 것 같은 작업실 안쪽 것은 soundInit으로 건네받아요 (서로 불러들이지 않게).
import { h, clamp } from '../ui/dom.js';
import { state, commit, idb } from '../core/store.js';
import { addCmd, run } from '../core/cmd.js';
import { dialog, toast, busy } from '../ui/overlay.js';
import { withJo } from '../core/josa.js';

let R = null;   // 작업실이 건네준 것 { V, inRoom, seqOf, total, picks, curItem, audioBuffer, focusItem, maxDur, tracksOf, ownTracks }
export const soundInit = api => { R = api; };

// ---- 끄기와 전체 크기 ----
// 장면 x.mute = 이 영상 장면의 소리를 꺼요 (크기 값은 그대로 남겨서 다시 켜면 예전 크기로). 소리 a.mute = 이 소리를 꺼요. 영상 s.mvol = 전체 소리 크기 (없으면 1)
export const masterOf = s => clamp((s && s.mvol) ?? 1, 0, 2);
const sceneOfTrack = (s, a) => (String(a.id).startsWith('ca:') ? (s.scenes || []).find(x => 'ca:' + x.id === a.id) : null);
export function soundOff(s, a) { if (a.mute) return true; const x = s && sceneOfTrack(s, a); return !!(x && (x.mute || s.smute)); }   // s.smute = 장면 줄 이름표의 '장면 소리 모두 끄기'
// 미리 볼 때의 크기: 소리 크기 × 서서히(0~1) × 전체 크기. 브라우저는 1보다 크게 틀지 못해서 1에서 멈춰요 (내보낼 때는 그대로 곱해요)
export const liveVol = (s, a, fade) => (soundOff(s, a) ? 0 : clamp((a.vol ?? 1) * clamp(fade, 0, 1) * masterOf(s), 0, 1));
// ---- 넣기 전에 한 번 풀어 보기 (검수 36: 열 수 없는 소리 파일을 아무 말 없이 받아 빈 막대만 남던 것) ----
// 풀리면 { len(초), peaks(파형 800칸) }, 안 풀리면 null. 파형은 소리 줄에 처음 그릴 때 그대로 써요 (같은 파일을 두 번 풀지 않게)
export const PEAKS = new Map();   // 소리 id → { len, peaks }
export async function soundCheck(blob) {
  try {
    const ac = new OfflineAudioContext(1, 1, 48000), buf = await ac.decodeAudioData(await blob.arrayBuffer());
    if (!buf || !buf.length) return null;
    const d = buf.getChannelData(0), N = 800, st = Math.max(1, Math.floor(d.length / N)), peaks = new Float32Array(N);
    for (let k = 0; k < N; k++) { let m = 0; for (let q = k * st, e = Math.min(d.length, q + st); q < e; q += 8) { const v = Math.abs(d[q]); if (v > m) m = v; } peaks[k] = m; }
    return { len: buf.duration, peaks };
  } catch (_) { return null; }
}
// 열 수 없는 소리 파일 알림 (오류 기록에도 남아요)
export const badSounds = L => L.length && toast(`${withJo(`${L.slice(0, 3).map(x => `'${x}'`).join(', ')}${L.length > 3 ? ` 외 ${L.length - 3}개` : ''}`, '은/는')} 열 수 없는 소리 파일이라 넣지 않았어요. 고장 났거나 이 컴퓨터가 모르는 형식이에요. mp3·wav·m4a 파일로 다시 넣어 주세요.`, 'err');
// MP4로 내보낸 뒤 알림 끝에 붙는 소리 말 (검수 14: 실제로 섞인 소리가 없어도 '소리도 넣었어요'라고 하던 것)
// mix = 섞을 때 센 것 { n(섞인 소리 수), bad(열 수 없던 소리 파일 이름) }, audio = 섞은 소리(없으면 null), noAudio = 저장 도구가 소리를 못 넣었는지
export function soundNote(mix, audio, noAudio) {
  const bad = (mix && mix.bad) || [], badT = bad.length ? `${withJo(`'${bad[0]}'${bad.length > 1 ? ` 외 ${bad.length - 1}개` : ''}`, '은/는')} 열 수 없는 소리 파일이라 빠졌어요.` : '';
  if (!audio) return ' 소리 없이 화면만 저장했어요.' + (badT ? ' ' + badT : ' (소리를 꺼 두었거나, 넣은 영상에 소리가 없어요.)');
  if (noAudio) return ' 이 컴퓨터에서는 소리를 넣지 못해서 화면만 저장했어요.';
  return ' 소리도 넣었어요.' + (badT ? ' ' + badT : '');
}
// 내보낼 때: 다 섞은 소리에 전체 크기를 곱해요
export function masterMix(s, buf) { const k = masterOf(s); if (!buf || k === 1) return buf; for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= k; } return buf; }

// ---- 박자 찾기 (이 컴퓨터에서만 해요. 소리를 어디로도 보내지 않아요) ----
// 소리를 짧은 칸(약 0.01초)으로 나눠 칸마다 세기를 재고, 앞 칸보다 갑자기 세진 만큼을 '튀는 정도'로 봐요 (낮은 소리와 나머지를 따로 재서 북과 박수를 둘 다 잡아요)
function fluxOf(d, sr) {
  const hop = Math.max(64, Math.round(sr / 100)), n = Math.floor(d.length / hop), lo = new Float32Array(n), hi = new Float32Array(n), k = Math.exp(-2 * Math.PI * 180 / sr); let lp = 0;
  for (let i = 0; i < n; i++) { let a = 0, b = 0; for (let j = i * hop, e = j + hop; j < e; j++) { lp = lp * k + d[j] * (1 - k); const hv = d[j] - lp; a += lp * lp; b += hv * hv; } lo[i] = Math.log(1 + 400 * Math.sqrt(a / hop)); hi[i] = Math.log(1 + 400 * Math.sqrt(b / hop)); }
  const f = new Float32Array(n); for (let i = 1; i < n; i++) f[i] = Math.max(0, lo[i] - lo[i - 1]) + Math.max(0, hi[i] - hi[i - 1]);
  return { f, dt: hop / sr };
}
// 튀는 곳마다: 둘레 1초의 보통 값보다 뚜렷이 큰 꼭대기만, 서로 gap초 넘게 떨어진 것
function onsetsOf(f, dt, gap = 0.18) {
  const n = f.length, W = Math.max(4, Math.round(0.5 / dt)), out = []; let all = 0; for (let i = 0; i < n; i++) all += f[i]; all /= Math.max(1, n);
  let sum = 0; for (let i = 0; i < Math.min(n, W); i++) sum += f[i];
  for (let i = 1; i < n - 1; i++) {
    if (i + W < n) sum += f[i + W]; if (i - W - 1 >= 0) sum -= f[i - W - 1];
    const mean = sum / Math.min(n, 2 * W + 1), v = f[i];
    if (v > f[i - 1] && v >= f[i + 1] && v > mean * 1.8 + all * 0.5 + 0.02) { const last = out[out.length - 1]; if (last && (i - last.i) * dt < gap) { if (v > last.v) { last.i = i; last.v = v; } } else out.push({ i, v }); }
  }
  // 꼭대기 자리를 양옆 값으로 조금 더 곱게 (칸 사이)
  return out.map(({ i }) => { const a = f[i - 1], b = f[i], c = f[i + 1], den = a - 2 * b + c; return (i + (den ? clamp(0.5 * (a - c) / den, -0.5, 0.5) : 0)) * dt; });
}
// 고른 박자: 튀는 정도가 같은 간격으로 되풀이되는 빠르기(1분에 60~200번)를 찾고, 그 간격으로 걸어가며 박자마다 가까운 튀는 곳에 맞춰요
function gridOf(f, dt) {
  const n = f.length, lag0 = Math.round(60 / 200 / dt), lag1 = Math.min(Math.round(60 / 60 / dt), Math.floor(n / 2)); if (lag1 <= lag0 + 2) return null;
  let mean = 0; for (let i = 0; i < n; i++) mean += f[i]; mean /= n; const g = new Float32Array(n); let e0 = 0; for (let i = 0; i < n; i++) { g[i] = f[i] - mean; e0 += g[i] * g[i]; } if (e0 < 1e-9) return null;
  const ac = L => { let a = 0; for (let i = 0; i + L < n; i++) a += g[i] * g[i + L]; return a / e0 * n / (n - L); };
  let best = 0, bl = 0; const A = new Float32Array(lag1 + 2);
  for (let L = lag0; L <= lag1 + 1; L++) A[L] = ac(L);
  for (let L = lag0 + 1; L <= lag1; L++) { const bpm = 60 / (L * dt), w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2)), v = A[L] * w; if (A[L] >= A[L - 1] && A[L] >= A[L + 1] && v > best) { best = v; bl = L; } }
  if (!bl || A[bl] < 0.12) return null;   // 되풀이가 뚜렷하지 않아요
  const den = A[bl - 1] - 2 * A[bl] + A[bl + 1], per = (bl + (den ? clamp(0.5 * (A[bl - 1] - A[bl + 1]) / den, -0.5, 0.5) : 0));   // 간격(칸 수, 소수)
  // 첫 박자 자리: 간격마다 더한 값이 가장 큰 어긋남
  let ph = 0, pv = -1; for (let o = 0; o < Math.ceil(per); o++) { let a = 0; for (let t = o; t < n; t += per) a += f[Math.round(t)] || 0; if (a > pv) { pv = a; ph = o; } }
  let top = 0; for (let i = 0; i < n; i++) if (f[i] > top) top = f[i];
  const win = Math.max(1, Math.round(per * 0.12)), out = []; let t = ph;
  while (t < n) {
    let bi = -1, bv = top * 0.25; for (let i = Math.max(1, Math.round(t) - win); i <= Math.min(n - 2, Math.round(t) + win); i++) if (f[i] > bv && f[i] >= f[i - 1] && f[i] >= f[i + 1]) { bv = f[i]; bi = i; }
    if (bi >= 0) t = bi;   // 뚜렷이 튀는 곳이 가까이 있으면 거기로 (조금씩 어긋나는 것을 바로잡아요)
    out.push(t * dt); t += per;
  }
  return { at: out, bpm: 60 / (per * dt) };
}
// d = 한 줄로 합친 소리(Float32Array), sr = 1초의 칸 수. mode = 'auto'(고른 박자를 먼저, 없으면 튀는 곳) · 'grid' · 'onset'
// 돌려주는 것: { at: [초…], bpm(고른 박자일 때만), mode }
export function findBeats(d, sr, mode = 'auto') {
  const { f, dt } = fluxOf(d, sr), half = dt / 2;   // 튀는 정도는 칸 끝에서 재니까 반 칸 뒤로 맞춰요
  const G = mode !== 'onset' ? gridOf(f, dt) : null;
  if (G && G.at.length >= 2) return { at: G.at.map(t => +(t + half).toFixed(3)), bpm: +G.bpm.toFixed(1), mode: 'grid' };
  if (mode === 'grid') return { at: [], mode: 'grid' };
  return { at: onsetsOf(f, dt).map(t => +(t + half).toFixed(3)), mode: 'onset' };
}
const DECODED = new WeakMap();   // 같은 파일은 한 번만 풀어요
async function monoOf(a) {
  const b = await idb.get('blobs', 'aud:' + a.id); if (!b) return null; let m = DECODED.get(b); if (m) return m;
  const ac = new (window.AudioContext || window.webkitAudioContext)(); let buf; try { buf = await ac.decodeAudioData(await b.arrayBuffer()); } finally { ac.close(); }
  const n = buf.length, d = new Float32Array(n); for (let c = 0; c < buf.numberOfChannels; c++) { const s = buf.getChannelData(c); for (let i = 0; i < n; i++) d[i] += s[i] / buf.numberOfChannels; }
  m = { d, sr: buf.sampleRate, len: buf.duration }; DECODED.set(b, m); return m;
}
// 소리에 적어 두는 것: a.beats = { at: [파일의 몇 초…], len(파일 길이), bpm, mode }. 파일 시각으로 적어서 소리를 옮기거나 잘라도 박자가 따라와요
export async function detectBeats(a, mode = 'auto') {
  const m = await monoOf(a); if (!m) return null;
  const r = findBeats(m.d, m.sr, mode); return { at: r.at, len: +m.len.toFixed(3), mode: r.mode, ...(r.bpm ? { bpm: r.bpm } : {}) };
}
// 시간 막대의 박자 시각들 (소리의 시작·자른 곳·되풀이를 따져서). T = 영상 길이
export function beatTimes(a, T = Infinity) {
  const B = a && a.beats; if (!B || !B.at || !B.at.length) return [];
  const from = a.from || 0, seg = Math.max(0.05, a.dur ?? (B.len - from)), t0 = a.t0 || 0, loop = !!a.loop && seg > 0.1, span = loop ? (a.span ?? (T - t0)) : seg, out = [];
  const inSeg = B.at.filter(b => b >= from - 1e-6 && b < from + seg);
  for (let k = 0; k * seg < span && k < (loop ? 10000 : 1); k++) for (const b of inSeg) { const t = t0 + k * seg + (b - from); if (t - t0 < span && t <= T + 1e-6) out.push(+t.toFixed(3)); }
  return out;
}
// 박자가 적힌 소리 가운데 쓸 것: 고른 소리 → 박자가 적힌 첫 소리 → 첫 소리
function beatSound(s, id) { const L = R.tracksOf(s), c = R.curItem(); return (id && L.find(a => a.id === id)) || (c && c.k === 'aud' ? c.o : null) || L.find(a => a.beats) || L[0] || null; }
// 장면 경계를 박자에 맞춰요: 앞에서부터 장면마다 끝을 가장 가까운 박자로 옮겨요 (뒤 장면은 그만큼 밀리거나 당겨져요). every = 몇 박자마다
// 돌려주는 것: 길이가 바뀐 장면 수
export function snapScenes(s, beats, every = 1, only = null) {
  const B = beats.filter((_, i) => i % Math.max(1, every) === 0); if (!B.length) return 0; let t = 0, n = 0;
  for (const x of s.scenes) {
    if (!only || only.has(x.id)) {
      const lo = t + 0.05, hi = t + R.maxDur(x) + 1e-6, want = t + x.dur; let best = null;
      for (const b of B) if (b >= lo && b <= hi && (best == null || Math.abs(b - want) < Math.abs(best - want))) best = b;
      if (best != null && Math.abs(best - want) > 5e-4) { x.dur = +(best - t).toFixed(3); if (x.fade > x.dur) x.fade = x.dur; n++; }
    }
    t += x.dur;
  }
  return n;
}
// 박자 찾기 + 맞추기를 한 번에 (되돌리기 한 번). o = { id(소리), every, all(고른 장면이 있어도 모든 장면), mode, find(박자만 찾기) }
export async function beatSync(o = {}) {
  const s = R.seqOf(), P0 = state.project; if (!s) return 0; R.ownTracks(s);
  const a = beatSound(s, o.id); if (!a) { toast('먼저 소리 파일을 넣어 주세요. 박자는 넣은 소리에서 찾아요.'); return 0; }
  let found = false;
  if (!a.beats || (o.mode && a.beats.mode !== o.mode && o.mode !== 'auto') || o.again) {
    const b = busy('박자를 찾는 중이에요…'); let B = null;
    try { B = await detectBeats(a, o.mode || 'auto'); } catch (_) { B = null; }
    if (state.project !== P0 || R.seqOf() !== s || !R.tracksOf(s).includes(a)) { b.done(); return 0; }   // 그사이 다른 작업을 열었거나 소리를 지웠어요
    if (!B) { b.done('이 소리 파일은 읽을 수 없어서 박자를 찾지 못했어요.', 'err'); return 0; }
    if (!B.at.length) { b.done('박자를 찾지 못했어요. 북소리나 박수처럼 또렷이 튀는 소리가 있어야 해요.'); return 0; }
    b.done(); a.beats = B; found = true;
  }
  const T = R.total(s), beats = beatTimes(a, T + 60), word = a.beats.bpm ? `1분에 ${Math.round(a.beats.bpm)}번쯤, ` : '';
  if (o.find) { commit('박자 찾기'); toast(`박자를 ${a.beats.at.length}개 찾았어요 (${word}소리 막대에 눈금으로 보여요).`); return a.beats.at.length; }
  const sel = !o.all && R.V.sel.size ? new Set(R.V.sel) : null, n = s.scenes.length ? snapScenes(s, beats, o.every || 1, sel) : 0;
  if (!n && !found) { toast(s.scenes.length ? '이미 박자에 맞아 있거나, 맞출 박자가 가까이에 없어요.' : '맞출 장면이 없어요.'); return 0; }
  commit('박자에 장면 맞추기');
  toast(n ? `장면 ${n}개의 길이를 박자에 맞췄어요${(o.every || 1) > 1 ? ` (${o.every}박자마다)` : ''}. 마음에 안 들면 되돌리기(Ctrl+Z) 한 번이면 돼요.` : '박자는 찾았는데, 맞출 박자가 장면 가까이에 없어요.');
  return n;
}
const EVERY = [[1, '박자마다'], [2, '2박자마다'], [3, '3박자마다'], [4, '4박자마다'], [8, '8박자마다']];
const MODES = [['auto', '알아서 (고른 박자가 없으면 튀는 곳마다)'], ['grid', '고른 박자 (같은 간격으로)'], ['onset', '소리가 튀는 곳마다']];
function beatDialog() {
  const s = R.seqOf(); if (!s) return; const L = R.tracksOf(s); if (!L.length) { toast('먼저 소리 파일을 넣어 주세요. 박자는 넣은 소리에서 찾아요.'); return; }
  const a0 = beatSound(s), nSel = R.picks(s).length, F = { id: a0.id, every: 1, all: !nSel, mode: (a0.beats && a0.beats.mode) || 'auto' };
  const sel = (label, val, opts, on) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: e => on(e.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: String(val) === String(v) }, t))));
  const go = find => { beatSync({ ...F, find, again: find }); };
  dialog({ title: '박자에 장면 맞추기', body: h('div', null,
    h('p.dlg-text', null, '소리에서 박자를 찾아, 장면이 바뀌는 때를 가장 가까운 박자로 옮겨요. 앞 장면부터 차례로 맞춰서 뒤 장면은 그만큼 밀리거나 당겨져요.'),
    h('div', { style: 'display:grid;gap:8px;margin-top:10px' },
      sel('어느 소리', F.id, L.map(a => [a.id, (a.name || '소리') + (a.beats ? ` (박자 ${a.beats.at.length}개)` : '')]), v => { F.id = v; }),
      sel('맞추는 간격', F.every, EVERY, v => { F.every = +v; }),
      sel('맞출 장면', F.all ? 'all' : 'sel', [...(nSel ? [['sel', `고른 장면 ${nSel}개만`]] : []), ['all', '모든 장면']], v => { F.all = v === 'all'; }),
      sel('박자 찾는 법', F.mode, MODES, v => { F.mode = v; })),
    h('p.panel-note', { style: 'margin-top:10px' }, '박자는 이 컴퓨터에서 찾아요 (인터넷으로 보내지 않아요). 찾은 박자는 소리 막대에 눈금으로 보여요.')),
  buttons: [{ label: '취소' }, { label: '박자만 찾기', run: () => go(true) }, { label: '맞추기', primary: true, run: () => go(false) }] });
}
function beatClear() { const c = R.curItem(), s = R.seqOf(), L = c && c.k === 'aud' ? [c.o] : s ? R.tracksOf(s) : []; const had = L.filter(a => a.beats); if (!had.length) return; had.forEach(a => { delete a.beats; }); commit('박자 눈금 지우기'); }

// ---- 끄기 ----
// 고른 영상 장면들의 소리를 끄거나 켜요 (하나라도 켜져 있으면 모두 끄고, 다 꺼져 있으면 모두 켜요)
export function muteScenes(on) {
  const s = R.seqOf(), L = s ? R.picks(s).filter(x => x.clip) : []; if (!L.length) { toast('소리가 든 영상 장면을 골라 주세요.'); return; }
  const v = on ?? !L.every(x => x.mute); L.forEach(x => { if (v) x.mute = true; else delete x.mute; }); commit(v ? '장면 소리 끄기' : '장면 소리 켜기');
}
function muteSound() { const c = R.curItem(); if (!c || c.k !== 'aud') return; if (c.o.mute) delete c.o.mute; else c.o.mute = true; commit(c.o.mute ? '소리 끄기' : '소리 켜기'); }
// 서서히 커지기·작아지기: 빠르게 1초로 켜고, 이미 켜져 있으면 꺼요 (정확한 초는 오른쪽 칸에서)
function fadeSound(k) { const c = R.curItem(); if (!c || c.k !== 'aud') return; const a = c.o; if (a[k] > 0) delete a[k]; else a[k] = 1; commit(k === 'fin' ? '소리 서서히 커지기' : '소리 서서히 작아지기'); }

// ---- 오른쪽 칸에 끼우는 줄 (작업실이 쓰는 칸 만들기 함수 P = { num, tick, btn }를 받아요) ----
// 영상 장면: 이 장면 소리 끄기 (여러 개를 골랐으면 고른 영상 장면 모두)
export function sceneSoundRows(s, one, many, P) {
  const L = many.filter(x => x.clip); if (!L.length) return [];
  return [P.tick(L.length > 1 ? `영상 장면 ${L.length}개 소리 끄기` : '이 장면 소리 끄기', L.every(x => x.mute), v => muteScenes(v), '이 영상 장면에 든 소리를 꺼요. 소리 크기는 그대로 남아서 다시 켜면 예전 크기로 나와요. (M)')];
}
// 소리: 끄기, 박자
export function soundRows(s, a, P) {
  const B = a.beats;
  return [
    P.tick('이 소리 끄기', a.mute, v => { if (v) a.mute = true; else delete a.mute; commit(v ? '소리 끄기' : '소리 켜기'); }, '지우지 않고 잠깐 꺼요. 미리 볼 때도, 내보낼 때도 나오지 않아요.'),
    h('div.btn-row', null, P.btn(B ? '박자 다시 찾기' : '박자 찾기', () => beatSync({ id: a.id, find: true, again: true }), '이 소리에서 박자를 찾아 소리 막대에 눈금으로 보여 줘요 (이 컴퓨터에서 찾아요)'), P.btn('박자에 장면 맞추기…', () => run('video.beatSync'), '장면이 바뀌는 때를 가까운 박자로 옮겨요 (Shift+B)'), B ? P.btn('눈금 지우기', beatClear, '찾아 둔 박자 눈금을 지워요') : null,
      P.btn('이 소리로 자동 자막…', () => run('video.autoCap'), '이 소리의 말을 받아 적어 자막으로 넣어요 (제미나이)')),
    B ? h('p.panel-note', null, `박자 ${B.at.length}개${B.bpm ? ` · 1분에 ${Math.round(B.bpm)}번쯤` : ' · 소리가 튀는 곳마다'}`) : null];
}
// 영상 설정: 전체 소리 크기
export const masterRow = (s, P) => P.num('전체 소리', Math.round(masterOf(s) * 100), 5, 0, v => { const k = clamp(v, 0, 200) / 100; if (k === 1) delete s.mvol; else s.mvol = k; commit('전체 소리 크기'); }, '%', '전체 소리 크기');

// ---- 둘째 줄(소리 막대)에 덧그리기: 서서히 커지고 작아지는 구간, 꺼 둔 소리, 박자 눈금 ----
export function laneSound(lane, s, items, xOf) {
  const box = lane.querySelector('.vid-lane-in'); if (!box || !s) return; const T = R.total(s), pps = R.V.pps, marks = []; let left = 1500;   // 눈금은 1500개까지만 그려요
  for (const it of items) {
    if (it.k !== 'aud') continue; const a = it.o, chip = box.querySelector(`.vid-chip.aud[data-id="${a.id}"]`); if (!chip) continue;
    const w = Math.max(6, (it.b - it.a) * pps), L = Math.max(0.01, Math.min(it.b, T) - it.a);   // 서서히는 영상 끝에서 잘린 길이로 재요 (재생·내보내기와 같게)
    if (a.fin > 0) { chip.classList.add('fin'); chip.style.setProperty('--fin', Math.min(w, a.fin * pps).toFixed(1) + 'px'); }
    if (a.fout > 0) { chip.classList.add('fout'); chip.style.setProperty('--fout', Math.min(w, a.fout * pps).toFixed(1) + 'px'); chip.style.setProperty('--fend', Math.max(0, (it.b - it.a - L) * pps).toFixed(1) + 'px'); }
    if (a.mute) chip.classList.add('off');
    for (const t of beatTimes(a, T)) { if (t > T || left-- <= 0) break; marks.push(h('i.vid-beat', { style: `left:${xOf(t).toFixed(1)}px;top:${(it.y ?? it.row * 20) + 2}px` })); }
  }
  if (marks.length) box.append(...marks);
}

export function registerSoundCmds(api) {
  soundInit(api);
  const aud = () => R.inRoom() && !!R.curItem() && R.V.focus.k === 'aud', hasSnd = () => R.inRoom() && !!R.seqOf() && R.tracksOf(R.seqOf()).length > 0;
  addCmd({ id: 'video.muteScene', title: '고른 영상 장면 소리 끄기·켜기', menu: '영상', group: 'snd', sub: '소리', keys: 'M', words: '음소거 무음 mute 클립 소리 없애기', enabled: () => R.inRoom() && !!R.seqOf() && !R.V.focus && R.picks(R.seqOf()).some(x => x.clip), run: () => muteScenes() });
  addCmd({ id: 'video.muteSound', title: '고른 소리 끄기·켜기', menu: '영상', group: 'snd', sub: '소리', words: '음소거 무음 mute 배경음', enabled: aud, checked: () => aud() && !!R.curItem().o.mute, run: muteSound });
  addCmd({ id: 'video.fadeIn', title: '고른 소리 서서히 커지기 (1초)', menu: '영상', group: 'snd', sub: '소리', words: '페이드 인 fade in 점점 크게', enabled: aud, checked: () => aud() && R.curItem().o.fin > 0, run: () => fadeSound('fin') });
  addCmd({ id: 'video.fadeOut', title: '고른 소리 서서히 작아지기 (1초)', menu: '영상', group: 'snd', sub: '소리', words: '페이드 아웃 fade out 점점 작게', enabled: aud, checked: () => aud() && R.curItem().o.fout > 0, run: () => fadeSound('fout') });
  addCmd({ id: 'video.beatSync', title: '박자에 장면 맞추기…', menu: '영상', group: 'beat', sub: '소리', keys: 'Shift+B', words: '비트 싱크 beat sync 음악 리듬 컷 편집 박자 맞춤', enabled: () => hasSnd(), run: beatDialog });
  addCmd({ id: 'video.beatFind', title: '고른 소리에서 박자 찾기', menu: '영상', group: 'beat', sub: '소리', words: '비트 beat 리듬 눈금 박자 표시', enabled: aud, run: () => beatSync({ id: R.curItem().o.id, find: true, again: true }) });
  addCmd({ id: 'video.beatClear', title: '박자 눈금 지우기', menu: null, group: 'beat', words: '비트 beat 눈금 없애기', enabled: () => hasSnd() && R.tracksOf(R.seqOf()).some(a => a.beats), run: beatClear });
}
