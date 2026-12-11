// 영상에서 움직임 따오기: 영상 속 자막(글자)의 움직임을 재서 '내 움직임'(원하면 '내 꾸밈'까지)으로 저장해요.
// AI를 쓰지 않아요. 영상을 이 컴퓨터에서 읽고(mediabunny), 재기는 일꾼(Worker)에서 해요(core/mclone.js, 스킬 text-motion-clone과 같은 방법).
import * as MB from 'mediabunny';
import { h } from './dom.js';
import { dialog, toast } from './overlay.js';
import { addCmd } from '../core/cmd.js';
import { addMotion, KINDS, SLOT, keepInProject } from '../core/motion.js';
import { prepData, atPrepped, matrixOf } from '../core/motioncalc.js';
import { drawFx } from '../core/motionfx.js';
import { settings } from '../core/settings.js';
import { idb, commit, emit, uid } from '../core/store.js';

const MAX_SEC = 10, LOOKS_MAX = 40;
const matchWord = iou => (iou >= 0.9 ? '아주 비슷해요' : iou >= 0.75 ? '대체로 비슷해요' : '많이 달라요');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), r2 = v => Math.round(v * 100) / 100;
let R = null;   // 영상 작업실 안쪽 것 (video.js가 건네요)
export function registerCloneCmds(api) {
  R = api;
  addCmd({ id: 'video.motionClone', title: '영상에서 움직임 따오기…', menu: '영상', group: 'add', sub: '더 얹기·자막', words: '자막 움직임 복제 따라 하기 뮤직비디오 mv 내 움직임 모션 따오기 재기', enabled: () => R.inRoom(), run: () => openClone() });
}

// ---- 영상 읽기 ----
async function trackOf(blob) {
  const input = new MB.Input({ source: new MB.BlobSource(blob), formats: MB.ALL_FORMATS });
  const tr = await input.getPrimaryVideoTrack(); if (!tr) throw new Error('영상이 들어 있지 않은 파일이에요.');
  if (!(await tr.canDecode())) throw new Error('이 컴퓨터에서 읽을 수 없는 영상 형식이에요.');
  const st = await tr.computePacketStats(120).catch(() => null);
  return { input, tr, w: tr.displayWidth, h: tr.displayHeight, fps: st && st.averagePacketRate > 0 && st.averagePacketRate < 240 ? st.averagePacketRate : 30, t00: await tr.getFirstTimestamp().catch(() => 0) };
}
// 구간 [t0, t1)의 모든 프레임을 원본 fps 그대로, 자른 영역만 긴 쪽 maxside 이하로 (스킬의 read_frames와 같게)
async function readFrames(T, t0, t1, box, maxside, onFrame, stopped) {
  let [x, y, w, h] = box || [0, 0, T.w, T.h];
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y)); w = Math.floor(Math.min(w, T.w - x)); h = Math.floor(Math.min(h, T.h - y)); w -= w % 2; h -= h % 2;
  const k = Math.min(1, maxside / Math.max(w, h)), ow = Math.max(2, Math.round(w * k / 2) * 2), oh = Math.max(2, Math.round(h * k / 2) * 2);
  const sink = new MB.CanvasSink(T.tr, { width: ow, height: oh, fit: 'fill', crop: { left: x, top: y, width: w, height: h }, poolSize: 2 });
  let n = 0;
  for await (const wc of sink.canvases(T.t00 + t0, T.t00 + t1)) {
    if (stopped()) break;
    const g = wc.canvas.getContext('2d', { willReadFrequently: true }), d = g.getImageData(0, 0, ow, oh).data, rgb = new Uint8Array(ow * oh * 3);
    for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2]; }
    await onFrame(rgb, wc.timestamp - T.t00, wc.canvas); n++;
  }
  return { box: [x, y, w, h], k: ow / w, W: ow, H: oh, n };
}
const newWorker = () => new Worker(URL.createObjectURL(new Blob([__MCLONE_WORKER__], { type: 'text/javascript' })), { name: 'pote-motion-clone' });   // eslint-disable-line no-undef

// 재기: 상자가 없으면 먼저 글자 자리를 찾아요. 돌려주는 것: 결과(+ 화면에 보여 줄 프레임 그림)
async function run(blob, opt, onProg, stopped) {
  const T = await trackOf(blob), t0 = Math.max(0, opt.t0), t1 = Math.min(opt.t1, t0 + MAX_SEC), W = newWorker();
  const ask = (msg, tr) => new Promise((res, rej) => { W.onmessage = e => { const m = e.data; if (m.t === 'progress') onProg(0.3 + 0.7 * m.p); else if (m.t === 'error') rej(new Error(m.msg)); else res(m); }; W.onerror = e => { e.preventDefault(); rej(new Error(e.message || '계산이 멈췄어요')); }; W.postMessage(msg, tr || []); });
  const killer = setInterval(() => { if (stopped()) W.terminate(); }, 100);
  try {
    const info = { w: T.w, h: T.h, fps: T.fps };
    let box = opt.box;
    if (!box) {   // 글자 자리 찾기: 전체 화면을 작게 읽어서 (긴 쪽 480)
      W.postMessage({ t: 'reset' });
      const rd = await readFrames(T, t0, t1, null, 480, rgb => { W.postMessage({ t: 'frame', buf: rgb.buffer }, [rgb.buffer]); }, stopped);
      if (stopped()) throw new Error('stopped');
      if (rd.n < 4) throw new Error('고른 구간에 프레임이 너무 적어요. 구간을 조금 넓혀 주세요.');
      const m = await ask({ t: 'box', W: rd.W, H: rd.H, k: rd.k, info });
      if (!m.box) throw new Error('글자를 찾지 못했어요. 글자 둘레에 상자를 끌어 주세요.');
      box = m.box;
    }
    onProg(0.1); W.postMessage({ t: 'reset' });
    const pics = [], ts = []; let est = Math.max(1, Math.round((t1 - t0) * T.fps));
    const rd = await readFrames(T, t0, t1, box, 640, async (rgb, t, cv) => { pics.push(await createImageBitmap(cv)); ts.push(t); W.postMessage({ t: 'frame', buf: rgb.buffer }, [rgb.buffer]); onProg(0.1 + 0.2 * Math.min(1, pics.length / est)); }, stopped);
    if (stopped()) throw new Error('stopped');
    if (rd.n < 4) throw new Error('고른 구간에 프레임이 너무 적어요. 구간을 조금 넓혀 주세요.');
    const t00 = ts[0], m = await ask({ t: 'measure', W: rd.W, H: rd.H, k: rd.k, box: rd.box, info, ts: ts.map(t => t - t00), opt: { kind: opt.kind || 'auto', start: t00 } });
    return { ...m.r, pics, src: { t0: t00, t1, box: rd.box, info } };
  } finally { clearInterval(killer); W.terminate(); T.input.dispose && T.input.dispose(); }
}

// ---- 나란히 보기: 위 원본 / 아래 재현 (기준 프레임의 글자를 잰 움직임대로 옮겨 그려요) ----
function viewer(r) {
  const v = r.view, W = v.W, H = v.H, n = r.pics.length;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const bg = mk(), bgd = bg.getContext('2d').createImageData(W, H);
  for (let i = 0, j = 0; j < W * H; i += 4, j++) { bgd.data[i] = v.B[j * 3] * 255; bgd.data[i + 1] = v.B[j * 3 + 1] * 255; bgd.data[i + 2] = v.B[j * 3 + 2] * 255; bgd.data[i + 3] = 255; }
  bg.getContext('2d').putImageData(bgd, 0, 0);
  // 글자 그림(기준 프레임 색 + 잉크만큼 보이게)을 부분(글자마다면 글자마다)·요소 상자 크기로 잘라 둬요
  const refC = mk(), rg = refC.getContext('2d', { willReadFrequently: true }); rg.drawImage(r.pics[v.ref], 0, 0);
  const rd = rg.getImageData(0, 0, W, H); let amx = 0; for (const a of v.refA) if (a > amx) amx = a;
  for (let j = 0; j < W * H; j++) rd.data[j * 4 + 3] = clamp(v.refA[j] / (0.5 * amx || 1), 0, 1) * 255;
  rg.putImageData(rd, 0, 0);
  const parts = v.parts.map(p => {
    const bx = Math.round(p.cx - p.gw / 2), by = Math.round(p.cy - p.gh / 2), bw = Math.max(1, Math.round(p.gw)), bh = Math.max(1, Math.round(p.gh)), c = document.createElement('canvas'); c.width = bw; c.height = bh;
    const g = c.getContext('2d'); g.beginPath(); g.rect(p.win[0] - bx, 0 - by, p.win[1] - p.win[0], H); g.clip(); g.drawImage(refC, -bx, -by); return { ...p, c, bx, by, bw, bh };
  });
  const Rm = prepData(r.motion), base = Math.min(r.src.info.w, r.src.info.h) / 1000 * v.k;
  const pAt = (t, dl) => { if (r.kind === 'in') { const p = (t - v.placeT0 - dl) / v.dur; return p < 0 ? null : Math.min(p, 1); } if (r.kind === 'out') { const p = (t - v.fa) / v.dur; return p >= 1 ? null : Math.max(p, 0); } return (((t - v.placeT0) / v.dur) % 1 + 1) % 1; };
  const top = mk(), bot = mk(); top.className = bot.className = 'vclone-pic';
  const show = i => {
    i = clamp(i | 0, 0, n - 1); top.getContext('2d').drawImage(r.pics[i], 0, 0);
    const g = bot.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.drawImage(bg, 0, 0);
    for (const p of parts) {
      const q = pAt(v.ts[i], p.dl); if (q == null) continue;
      const o = atPrepped(Rm, q, p.gw, p.gh, base), [a, b, c, d, e, f] = matrixOf(o);
      g.save(); g.setTransform(a, b, c, d, p.cx + e - (a * p.cx + c * p.cy), p.cy + f - (b * p.cx + d * p.cy)); g.globalAlpha = clamp(o.op, 0, 1);
      drawFx(g, p.c, p.bx, p.by, p.bw, p.bh, o); g.restore();
    }
  };
  const slider = h('input', { type: 'range', min: 0, max: n - 1, value: v.ref, 'aria-label': '프레임', oninput: e => show(+e.target.value) });
  let raf = 0; const play = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; pb.textContent = '재생'; return; } pb.textContent = '멈춤'; const t00 = performance.now(), i0 = +slider.value >= n - 1 ? 0 : +slider.value, f0 = v.ts[i0];
    const tick = () => { const t = f0 + (performance.now() - t00) / 1000; let i = i0; while (i < n - 1 && v.ts[i + 1] <= t) i++; slider.value = i; show(i); if (i >= n - 1) { raf = 0; pb.textContent = '재생'; return; } raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); };
  const pb = h('button.btn', { onclick: play }, '재생');
  show(v.ref);
  return { el: h('div.vclone-view', null, h('div.vclone-pair', null, h('figure', null, top, h('figcaption', null, '영상')), h('figure', null, bot, h('figcaption', null, '따온 움직임'))), h('div.field-row', { style: 'grid-template-columns:auto 1fr' }, pb, slider)), stop: () => { if (raf) cancelAnimationFrame(raf); } };
}

// ---- 창 ----
function sceneClip() {   // 지금 시각의 장면이 영상 클립이면 { id, from(파일의 몇 초) }
  const s = R.seqOf(); if (!s) return null; let a = 0;
  for (const x of s.scenes) { if (R.V.t < a + x.dur) return x.clip ? { id: x.clip, from: (x.from || 0) + (R.V.t - a), name: x.name } : null; a += x.dur; }
  return null;
}
export function openClone() {
  const S = { blob: null, name: '', box: null, t0: 0, t1: 3, kind: 'auto', busy: false, stop: false, res: null, url: '' };
  const body = h('div.vclone'), d = dialog({ title: '영상에서 움직임 따오기', wide: true, body, onClose: () => { S.stop = true; letGo(); if (S.url) { const u = S.url; setTimeout(() => URL.revokeObjectURL(u), 1000); } if (S.view) S.view.stop(); drop(); } });
  const letGo = () => { const v = S.vid; S.vid = null; if (v) { v.pause(); v.removeAttribute('src'); v.load(); } };   // 영상 칸을 바꾸거나 닫을 때 읽던 영상을 먼저 놓아줘요 (읽는 도중에 닫으면 창이 멈출 수 있어서)
  const drop = () => { if (S.res) for (const b of S.res.pics) b.close && b.close(); S.res = null; };   // 프레임 그림은 바로 놓아줘요 (메모리)
  const pickFile = () => { const i = h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.webm,.mkv' }); i.onchange = () => { const f = i.files[0]; if (f) setSrc(f, f.name, 0); }; i.click(); };
  const setSrc = (blob, name, from) => { S.blob = blob; S.name = name || '영상'; S.box = null; S.t0 = r2(from || 0); S.t1 = r2(S.t0 + 3); S.res = null; page(); };
  const clip = sceneClip();
  const page = () => {
    letGo(); body.replaceChildren();
    if (!S.blob) {
      body.append(h('p.dlg-text', null, 'MV처럼 글자가 멋지게 움직이는 영상에서, 그 글자의 움직임을 재서 \'내 움직임\'으로 만들어요. 인터넷 연결이나 AI는 쓰지 않아요.'),
        h('div.btn-row', null, clip ? h('button.btn.primary', { onclick: async () => { const b = await idb.get('blobs', 'clip:' + clip.id); if (!b) { toast('이 장면의 영상 파일을 찾지 못했어요.', 'err'); return; } setSrc(b, clip.name, clip.from); } }, '지금 장면의 영상 쓰기') : null, h('button.btn' + (clip ? '' : '.primary'), { onclick: pickFile }, '영상 파일 고르기…')),
        h('p.panel-note', null, '구간은 10초까지예요. 글자가 나타나기 직전부터 다 나타난 뒤 잠깐 멈출 때까지 고르면 가장 잘 재요.'));
      return;
    }
    if (S.res) return resultPage();
    if (!S.url) S.url = URL.createObjectURL(S.blob);
    const vid = S.vid = h('video', { src: S.url, muted: true, playsInline: true, preload: 'auto', 'aria-label': '영상' }), ov = h('canvas.vclone-box', { 'aria-hidden': 'true' }), wrap = h('div.vclone-stage', null, vid, ov);
    const seek = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: S.t0, 'aria-label': '재생 위치', oninput: e => { vid.currentTime = +e.target.value; } }), clock = h('span.unit', null, '0.00초');
    const playB = h('button.btn', { onclick: () => { if (vid.paused) vid.play().catch(() => {}); else vid.pause(); } }, '재생');
    vid.addEventListener('play', () => { playB.textContent = '멈춤'; }); vid.addEventListener('pause', () => { playB.textContent = '재생'; });
    vid.addEventListener('timeupdate', () => { seek.value = vid.currentTime; clock.textContent = vid.currentTime.toFixed(2) + '초'; });
    vid.addEventListener('loadedmetadata', () => { seek.max = vid.duration || 1; vid.currentTime = S.t0; ov.width = vid.videoWidth; ov.height = vid.videoHeight; paintBox(); }, { once: true });
    const paintBox = () => { const g = ov.getContext('2d'); g.clearRect(0, 0, ov.width, ov.height); if (!S.box) return; g.lineWidth = Math.max(2, ov.width / 400); g.strokeStyle = '#ffd400'; g.setLineDash([8, 6]); g.strokeRect(...S.box); };
    // 상자 끌기 (영상 화소 단위)
    const at = e => { const r = ov.getBoundingClientRect(), vw = vid.videoWidth || 1, vh = vid.videoHeight || 1, s = Math.min(r.width / vw, r.height / vh), ox = (r.width - vw * s) / 2, oy = (r.height - vh * s) / 2; return [clamp((e.clientX - r.left - ox) / s, 0, vw), clamp((e.clientY - r.top - oy) / s, 0, vh)]; };
    ov.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); ov.setPointerCapture(e.pointerId); const p0 = at(e); const mv = ev => { const p = at(ev); S.box = [Math.min(p0[0], p[0]), Math.min(p0[1], p[1]), Math.abs(p[0] - p0[0]), Math.abs(p[1] - p0[1])]; paintBox(); boxNote.textContent = boxText(); };
      const up = () => { ov.removeEventListener('pointermove', mv); ov.removeEventListener('pointerup', up); if (S.box && (S.box[2] < 8 || S.box[3] < 8)) S.box = null; paintBox(); boxNote.textContent = boxText(); }; ov.addEventListener('pointermove', mv); ov.addEventListener('pointerup', up); });
    const boxText = () => (S.box ? '글자 둘레 상자를 그렸어요. 다시 끌면 바뀌어요.' : '글자 자리는 저절로 찾아요. 다른 글자가 같이 보이면 재고 싶은 글자 둘레에 상자를 끌어 주세요.');
    const boxNote = h('p.panel-note', null, boxText());
    const tIn = (label, key) => h('label.field', null, h('span.field-name', null, label), h('input.num', { type: 'number', step: 0.1, min: 0, value: S[key], 'aria-label': label, onchange: e => { S[key] = Math.max(0, +e.target.value || 0); } }), h('span.unit', null, '초'));
    const kindSel = h('select', { 'aria-label': '움직임 종류', onchange: e => { S.kind = e.target.value; } }, [['auto', '저절로 알아내기'], ['in', KINDS.in], ['loop', KINDS.loop], ['out', KINDS.out]].map(([v, l]) => h('option', { value: v, selected: S.kind === v }, l)));
    const prog = h('progress', { max: 1, value: 0, hidden: true }), msg = h('p.panel-note', { role: 'status' });
    const goBtn = h('button.btn.primary', { onclick: () => go() }, '재기'), stopBtn = h('button.btn', { hidden: true, onclick: () => { S.stop = true; msg.textContent = '멈추는 중…'; } }, '멈추기');
    const go = async () => {
      if (S.busy) return; const t0 = Math.max(0, S.t0), t1 = S.t1;
      if (!(t1 > t0 + 0.2)) { toast('끝을 시작보다 뒤로 정해 주세요.', 'err'); return; }
      if (t1 - t0 > MAX_SEC + 1e-6) { toast(`구간은 ${MAX_SEC}초까지예요. 끝을 앞으로 당겨 주세요.`, 'err'); return; }
      S.busy = true; S.stop = false; goBtn.disabled = true; stopBtn.hidden = false; prog.hidden = false; prog.value = 0; msg.textContent = '영상을 읽고 재는 중이에요…';
      const t = performance.now();
      try {
        const res = await run(S.blob, { t0, t1, box: S.box, kind: S.kind }, p => { prog.value = p; }, () => S.stop);
        res.secs = (performance.now() - t) / 1000; S.res = res; window.__poteCloneLast = res; page();
      } catch (e) {
        if (S.stop || e.message === 'stopped') { msg.textContent = '멈췄어요. 아무것도 저장하지 않았어요.'; } else { msg.textContent = ''; toast(`재지 못했어요. ${e.message}`, 'err'); }
      } finally { S.busy = false; goBtn.disabled = false; stopBtn.hidden = true; prog.hidden = true; }
    };
    body.append(h('p.dlg-text', null, `${S.name} — 재생 막대로 구간을 찾고, 시작·끝을 정한 뒤 '재기'를 눌러요.`), wrap, h('div.field-row', { style: 'grid-template-columns:auto 1fr auto' }, playB, seek, clock), boxNote,
      h('div.field-row', null, tIn('시작', 't0'), tIn('끝', 't1')),
      h('div.btn-row', null, h('button.btn', { onclick: () => { S.t0 = r2(vid.currentTime); page(); } }, '지금부터'), h('button.btn', { onclick: () => { S.t1 = r2(vid.currentTime); page(); } }, '지금까지'), h('button.btn', { onclick: () => { S.box = null; paintBox(); boxNote.textContent = boxText(); } }, '상자 지우기'), h('button.btn', { onclick: () => { S.blob = null; S.url && URL.revokeObjectURL(S.url); S.url = ''; page(); } }, '다른 영상')),
      h('label.field', null, h('span.field-name', null, '종류'), kindSel),
      h('div.btn-row', null, goBtn, stopBtn), prog, msg);
  };
  const resultPage = () => {
    const r = S.res; if (S.view) S.view.stop(); S.view = viewer(r);
    const focus = R.curItem(), tgt = focus && focus.k === 'over' && focus.o.text != null ? focus.o : null;
    const nameIn = h('input.text', { type: 'text', value: (S.name || '따온 움직임').replace(/\.[a-z0-9]+$/i, '').slice(0, 30), maxlength: 40, 'aria-label': '움직임 이름' });
    const kindSel = h('select', { 'aria-label': '저장할 칸' }, ['in', 'loop', 'out'].map(k => h('option', { value: k, selected: r.kind === k }, KINDS[k])));
    const lookCk = h('input', { type: 'checkbox' }), wearCk = h('input', { type: 'checkbox', checked: !!tgt, disabled: !tgt });
    const notes = [...r.note]; if (r.iou < 0.75) notes.push('글자가 겹치거나 바탕이 화려하거나 아주 빠르게 번지는 움직임은 재기 어려워요. 상자를 글자에 꼭 맞게 그리거나 구간을 바꿔 다시 재 보세요.');
    const what = { in: '나타날 때', out: '사라질 때', loop: '있는 동안' }[r.kind], per = r.per === 'each' ? `, 글자마다 ${r.look.gap}초 차이` : '';
    body.replaceChildren(h('p.dlg-text', null, h('b', null, matchWord(r.iou)), ` (겹침 ${Math.round(r.iou * 100)}%) · ${what} 움직임 ${r.look[r.slot].d}초${per} · ${r.frames}장을 ${r.secs.toFixed(1)}초 동안 쟀어요`),
      S.view.el, ...notes.map(t => h('p.panel-note', null, t)),
      h('label.field', null, h('span.field-name', null, '이름'), nameIn), h('label.field', null, h('span.field-name', null, '저장할 칸'), kindSel),
      h('label.check', null, lookCk, ' 잰 색·테두리도 \'내 꾸밈\'으로 저장'), h('label.check', null, wearCk, tgt ? ' 고른 글자에 바로 입히기' : ' 고른 글자에 바로 입히기 (글자를 먼저 고르면 돼요)'),
      h('div.btn-row', null, h('button.btn', { onclick: () => { if (S.view) S.view.stop(); drop(); page(); } }, '다시 재기'), h('button.btn.primary', { onclick: () => save() }, '저장')));
    const save = () => {
      const name = nameIn.value.trim().slice(0, 40) || '따온 움직임', kind = kindSel.value, slot = SLOT[kind];
      const n = addMotion({ name, kind, data: JSON.parse(JSON.stringify(r.motion)) }); if (!n) { toast('내 움직임은 100가지까지 저장해요. 안 쓰는 움직임을 지우고 다시 저장해 주세요.', 'err'); return; }
      const look = JSON.parse(JSON.stringify(r.look)); for (const k of ['ain', 'aloop', 'aout']) delete look[k]; look[slot] = { n, d: r.look[r.slot].d };
      const bits = [`'${name}' 움직임을 '내 움직임'(${KINDS[kind]})에 넣었어요.`];
      if (lookCk.checked) {
        const L = settings.get('videoLooks') || [];
        if (L.length >= LOOKS_MAX) bits.push(`내 꾸밈은 ${LOOKS_MAX}가지까지라 꾸밈은 저장하지 못했어요.`);
        else { let nm = name, k = 2; while (L.some(x => x.name === nm)) nm = `${name} (${k++})`; settings.set('videoLooks', [...L, { id: uid('l'), name: nm, look }]); bits.push(`'${nm}' 꾸밈도 저장했어요.`); }
      }
      if (wearCk.checked && tgt) {
        tgt[slot] = { n, d: look[slot].d }; keepInProject(n);
        if (look.per) { tgt.per = look.per; tgt.gap = look.gap; tgt.order = look.order; } else if (kind === 'in') { delete tgt.per; delete tgt.order; }
        commit('영상에서 따온 움직임'); bits.push('고른 글자에 입혔어요.');
      } else emit();
      d.close(); toast(bits.join(' '));
    };
  };
  page();
}
