// 영상 작업실: 얹는 것 더하기. ① 섞는 법(곱하기·스크린·더하기 …: 빛·먼지·필름 무늬를 겹칠 때) ② 가리기(네모·둥근 네모·동그라미, 부드러운 가장자리)
// ③ 영상 위에 영상: 영상 파일을 장면 위에 얹어요. 자리·크기·움직임 점은 얹는 그림과 똑같이 다뤄요.
// 얹는 것 = { …, blend(섞는 법), mask: { k('rect'|'round'|'oval'), soft(부드러운 가장자리 %), inset(안으로 줄이기 %), r(둥글기 %) },
//            clip(영상 파일 id), name, from(파일의 몇 초부터), cd(파일 전체 길이), vw·vh(영상 크기), loop(짧으면 되풀이) }
// 얹은 영상의 소리는 이번에는 나오지 않아요 (그림만). 미리보기와 내보내기는 같은 길(video.js의 renderSeq)로 그려요.
import { h, clamp } from '../ui/dom.js';
import { state, commit, uid, idb, onChange } from '../core/store.js';
import { addCmd } from '../core/cmd.js';
import { toast, busy } from '../ui/overlay.js';

let C = null;   // video.js가 넘겨주는 것 { V, grabbing, draw, inRoom, seqOf, total }
// ---- 섞는 법 ----
export const OBLEND = [['', '보통'], ['multiply', '곱하기 (어둡게 겹치기)'], ['screen', '스크린 (밝게 겹치기)'], ['overlay', '오버레이'], ['lighter', '더하기 (빛 더하기)'], ['soft-light', '부드러운 빛'], ['hard-light', '강한 빛'], ['darken', '어둡게만'], ['lighten', '밝게만'], ['color-dodge', '색 닷지'], ['difference', '차이']];
const OPS = new Set(OBLEND.map(b => b[0]));
export const blendOp = o => (o.blend && OPS.has(o.blend) ? o.blend : 'source-over');

// ---- 가리기: 얹는 그림·영상을 모양대로 잘라 보여 줘요 ----
export const MASKS = [['', '없음'], ['rect', '네모'], ['round', '둥근 네모'], ['oval', '동그라미']];
const MDONE = new Map();   // 얹는 것 id → { key, src, c } (안 움직이는 그림은 다시 만들지 않아요)
function maskShape(g, m, W, H) {
  const S = Math.min(W, H), f = S * clamp(m.soft || 0, 0, 40) / 100, ins = S * clamp(m.inset || 0, 0, 45) / 100 + f, w = Math.max(1, W - ins * 2), hh = Math.max(1, H - ins * 2);
  g.save(); g.globalCompositeOperation = 'destination-in'; if (f > 0.3) g.filter = `blur(${(f / 2).toFixed(2)}px)`; g.fillStyle = '#000'; g.beginPath();   // 가장자리에서 f만큼 안쪽까지 서서히 옅어져요
  if (m.k === 'oval') g.ellipse(W / 2, H / 2, w / 2, hh / 2, 0, 0, Math.PI * 2);
  else if (m.k === 'round' && g.roundRect) g.roundRect(ins, ins, w, hh, Math.min(w, hh) * clamp(m.r ?? 12, 0, 50) / 100);
  else g.rect(ins, ins, w, hh);
  g.fill(); g.restore();
}
// renderSeq가 얹는 그림을 그리는 자리에서 불러요 (g는 그림 가운데로 옮겨져 있어요). 가리기가 없으면 false를 돌려줘서 원래대로 그려요
export function maskDraw(g, o, b, dw, dh) {
  const m = o.mask; if (!m || !m.k || o.text != null || !(dw > 0.5 && dh > 0.5)) return false;
  const k = Math.min(1, 4096 / Math.max(dw, dh)), W = Math.max(1, Math.round(dw * k)), H = Math.max(1, Math.round(dh * k)), still = !o.clip, key = W + 'x' + H + JSON.stringify(m);
  let e = MDONE.get(o.id); if (!e) { if (MDONE.size > 24) MDONE.clear(); e = { key: '', src: null, c: document.createElement('canvas') }; MDONE.set(o.id, e); }
  if (!still || e.key !== key || e.src !== b) {
    const c = e.c; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const cg = c.getContext('2d'); cg.clearRect(0, 0, W, H); cg.imageSmoothingQuality = 'high'; cg.drawImage(b, 0, 0, W, H); maskShape(cg, m, W, H);
    e.key = key; e.src = still ? b : null;
  }
  g.drawImage(e.c, -dw / 2, -dh / 2, dw, dh); return true;
}

// ---- 영상 위에 영상 ----
// 얹은 영상마다 영상 틀을 하나씩 둬요 (같은 파일을 장면과 얹는 것이 서로 다른 때로 함께 써도 엇갈리지 않게)
const OV = new Map();   // 얹는 것 id → { el(video), ok, file, used, wait }
let tickN = 0, pid = null;
const letGo = el => { el.pause(); URL.revokeObjectURL(el.src); el.removeAttribute('src'); el.load(); };
function ovOf(o) {
  let e = OV.get(o.id); if (e && e.file === o.clip) return e; if (e && e.el) letGo(e.el);
  e = { el: null, ok: false, file: o.clip, used: -1, wait: null }; OV.set(o.id, e);
  e.wait = idb.get('blobs', 'clip:' + o.clip).then(b => new Promise(res => {
    if (!b || OV.get(o.id) !== e) return res(false);
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; e.el = v;
    v.addEventListener('loadeddata', () => { e.ok = true; v.width = v.videoWidth; v.height = v.videoHeight; res(true); if (C && !C.grabbing()) C.draw(); }, { once: true });   // width·height를 적어 둬서 얹는 그림처럼 크기를 재요
    v.addEventListener('error', () => res(false), { once: true });
    v.addEventListener('seeked', () => { if (C && !C.grabbing() && !C.V.playing) C.draw(); });
    v.src = URL.createObjectURL(b);
  })).catch(() => false);
  return e;
}
// t초에 얹은 영상의 몇 초를 보여 줄지: 파일 끝을 넘으면 마지막 화면에 머물고, 되풀이를 켰으면 처음부터 다시
export function overSrcT(o, t, len) {
  const f = o.from || 0, L = Math.max(0.05, (len || o.cd || 0) - f), lt = Math.max(0, t - o.t0);
  return clamp(f + (o.loop ? lt % L : Math.min(lt, L)), 0, Math.max(0, (len || o.cd || 1e9) - 0.02));
}
export const overClipSize = o => ({ width: o.vw || 16, height: o.vh || 9 });   // 테두리·누른 곳을 잴 때 (영상을 아직 못 올렸어도)
// 그릴 화면: 미리 볼 때는 재생에 맞춰 같이 틀고(어긋나면 맞추고), 멈춰 있으면 그 시각을 찾아 둬요. 내보낼 때는 overPrep이 맞춰 둔 화면 그대로
export function overClipPic(o, t) {
  const e = ovOf(o); if (!e.ok) return null; const v = e.el, at = overSrcT(o, t, v.duration); e.used = tickN;
  if (!C || C.grabbing()) return v;
  if (C.V.playing && C.V.rate === 1) { if (v.paused) { v.currentTime = at; v.play().catch(() => {}); } else if (Math.abs(v.currentTime - at) > 0.3) v.currentTime = at; }
  else { if (!v.paused) v.pause(); if (!v.seeking && Math.abs(v.currentTime - at) > 0.02) v.currentTime = at; }
  return v;
}
// 한 장을 그린 뒤: 이번에 안 그린(보이지 않게 된) 얹은 영상은 멈춰요
export function overTick() { const play = !!(C && C.V.playing); for (const e of OV.values()) if (e.el && !e.el.paused && (e.used !== tickN || !play)) e.el.pause(); tickN++; }
const seekEl = (v, t) => new Promise(res => { if (Math.abs(v.currentTime - t) < 0.001 && !v.seeking) return res(); let done = false; const ok = () => { if (!done) { done = true; res(); } }; v.addEventListener('seeked', ok, { once: true }); setTimeout(ok, 4000); v.currentTime = t; });
// 내보낼 때(지금 화면 저장·예상 용량도): t초에 보이는 얹은 영상을 정확히 그 화면에 맞춰 둬요
export async function overPrep(s, t) {
  for (const o of s.overs || []) { if (!o.clip || t < o.t0 || t >= o.t0 + o.dur) continue; const e = ovOf(o); await e.wait; if (!e.ok) continue; e.el.pause(); await seekEl(e.el, overSrcT(o, t, e.el.duration)); }
}
// 다른 작업을 열면 영상 틀을 놓아주고, 지운 얹은 영상의 틀도 놓아줘요 (내보내는 중이면 끝난 뒤에)
onChange(() => {
  const p = state.project, id = p && p.id; if (!OV.size) { pid = id; return; } if (C && C.grabbing()) return;
  const live = id === pid ? new Set((p.sequences || []).flatMap(q => (q.overs || []).filter(o => o.clip).map(o => o.id))) : new Set(); pid = id;
  for (const [k, e] of OV) if (!live.has(k)) { if (e.el) letGo(e.el); OV.delete(k); MDONE.delete(k); }
});
export const overCache = () => OV.size;   // 시험용
// 영상 파일을 지금 시각에 얹어요. 파일은 보관 공간에 두고(장면 클립과 같은 자리), 길이는 영상 끝을 넘지 않게
export async function addOverClip(f) {
  const s = C.seqOf(), P0 = state.project; if (!s || !s.scenes.length) { toast('장면을 먼저 넣어 주세요. 그 위에 영상을 얹어요.'); return null; }
  const b = busy('영상을 얹는 중이에요.'), v = document.createElement('video'), url = URL.createObjectURL(f);
  try {
    v.muted = true; v.preload = 'auto'; v.src = url;
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('이 영상은 열 수 없어요. MP4(H.264)나 WebM으로 바꿔서 넣어 주세요.')); setTimeout(() => rej(new Error('영상을 여는 데 너무 오래 걸려요.')), 30000); });
    if (!v.videoWidth || !isFinite(v.duration) || v.duration <= 0) throw new Error('이 영상은 열 수 없어요. MP4(H.264)나 WebM으로 바꿔서 넣어 주세요.');
    const D = +v.duration.toFixed(3), id = uid('c'); await idb.put('blobs', 'clip:' + id, f);
    if (state.project !== P0) return null;   // 그사이 다른 작업을 열었으면 넣지 않아요
    const T = C.total(s), t0 = +(C.V.t >= T - 0.05 ? 0 : C.V.t).toFixed(2);
    const o = { id: uid('o'), clip: id, name: f.name, from: 0, cd: D, vw: v.videoWidth, vh: v.videoHeight, t0, dur: +Math.min(D, Math.max(0.5, T - t0)).toFixed(2), x: 50, y: 50, size: 40, opacity: 1 };
    (s.overs || (s.overs = [])).push(o); C.V.focus = { k: 'over', id: o.id }; ovOf(o); commit('영상 얹기');
    b.done(`영상 '${f.name}' 파일을 장면 위에 얹었어요 (${D.toFixed(1)}초). 미리 보기에서 끌어 옮기고 모서리로 크기를 바꿔요. 영상의 소리도 같이 나와요 (레이어 줄의 스피커 단추로 꺼요).`); return o;
  } catch (e) { b.done(e.message || '영상을 얹지 못했어요.', 'err'); return null; }
  finally { URL.revokeObjectURL(url); }
}
function pickOverClip() { const inp = h('input', { type: 'file', accept: 'video/*,.mkv,.mov,.m4v' }); inp.onchange = () => { if (inp.files[0]) addOverClip(inp.files[0]); }; inp.click(); }

// ---- 오른쪽 칸: 얹는 그림·영상에만 (글자는 빼요). U = video.js의 칸 만드는 도구 ----
export function overRows(U, s, o) {
  if (o.text != null) return [];
  const m = o.mask || null, what = o.clip ? '얹는 영상' : '얹는 그림', setM = (k, v) => { o.mask = { ...(o.mask || {}), [k]: v }; commit(what + ' 가리기'); };
  return [
    ...(o.clip ? [h('div.field-row', null, U.num('앞 자르기', +(o.from || 0).toFixed(2), 0.1, 0, v => { o.from = +clamp(v, 0, Math.max(0, (o.cd || 36000) - 0.05)).toFixed(3); commit('얹는 영상 시작 자리'); }, '초', '앞 자르기 (얹는 영상의 몇 초부터 쓸지)'),   // '초부터'는 단위 칸을 넘쳐 옆 글자를 덮어요 (검수 80). 아래 '시간'의 '시작'(언제 나타날지)과 헷갈리지 않게 다른 이름
        U.tick('짧으면 되풀이', o.loop, v => { if (v) o.loop = true; else delete o.loop; commit('얹는 영상 되풀이'); }, '얹은 시간이 영상보다 길면 처음부터 다시 틀어요 (먼지·빛 같은 무늬 영상에 좋아요)')),
      h('div.btn-row', null, U.btn('영상 길이에 맞추기', () => { o.dur = +Math.max(0.1, (o.cd || 1) - (o.from || 0)).toFixed(2); commit('얹는 영상 길이'); }, '영상이 한 번 끝나는 길이로 맞춰요')),
      h('p.panel-note', null, `영상 '${o.name || ''}' (전체 ${(o.cd || 0).toFixed(1)}초). 얹은 영상의 소리도 같이 나와요 (레이어 줄의 스피커 단추로 꺼요). 영상보다 길게 두면 마지막 화면에 머물러요.`)] : []),
    U.pickOne('섞는 법', o.blend || '', OBLEND, v => { if (v) o.blend = v; else delete o.blend; commit(what + ' 섞는 법'); }),
    o.blend ? h('p.panel-note', null, '검은 바탕의 빛·먼지·불꽃은 스크린이나 더하기, 흰 바탕의 종이·얼룩은 곱하기가 잘 어울려요.') : null,
    U.pickOne('가리기', (m && m.k) || '', MASKS, v => { if (v) o.mask = { ...(o.mask || {}), k: v }; else delete o.mask; commit(what + ' 가리기'); }),
    m && m.k ? h('div.field-row', null, U.num('부드럽게', m.soft || 0, 1, 0, v => setM('soft', clamp(v, 0, 40)), '%', '부드러운 가장자리'), U.num('안으로', m.inset || 0, 1, 0, v => setM('inset', clamp(v, 0, 45)), '%', '안으로 줄이기')) : null,
    m && m.k === 'round' ? U.num('둥글기', m.r ?? 12, 1, 0, v => setM('r', clamp(v, 0, 50)), '%') : null,
    m && m.k ? h('p.panel-note', null, '모양 밖은 보이지 않아요. \'부드럽게\'를 올리면 가장자리가 서서히 옅어져요.') : null];
}
export function trackInit(ctx) {
  C = ctx;
  addCmd({ id: 'video.addOverClip', title: '영상 파일을 장면 위에 얹기… (영상 위에 영상)', menu: '영상', group: 'add', sub: '더 얹기·자막', words: '영상 위에 영상 pip 화면 속 화면 오버레이 겹치기 빛 먼지 필름 mp4', enabled: () => C.inRoom() && !!C.seqOf() && C.seqOf().scenes.length > 0, run: pickOverClip });
}
