// 제미나이로 하는 일: 더빙(대사 → 목소리), AI 영상(그림 → 움직이는 영상). 요청은 모두 api/gemini.js의 통로를 지나요.
import { h, icon } from './dom.js';
import { imgOnly } from './aicut.js';
import { state, idb, uid, canvasOf, layerOf, emit, commit, withProject, editClosed } from '../core/store.js';
import { logErr } from '../core/errlog.js';
import { settings } from '../core/settings.js';
import { addCmd, run } from '../core/cmd.js';
import { speak, animate, generate } from '../api/gemini.js';
import { estDub, estVid, estText, money, costRun, spentText } from '../core/cost.js';
import { runJob, stopJob } from '../core/ai.js';
import { flatten, layerPic, layerFromBlob } from '../rooms/image.js';
import { download, saveFiles, clearStealth } from '../core/files.js';
import { dialog, toast, busy, confirmBox } from './overlay.js';

export const DUB_MODELS = [['gemini-3.8-flash-tts', '3.8 Flash (연기력 좋음)'], ['gemini-3.8-flash-lite-tts', '3.8 Flash-Lite (빠르고 쌈)']];
const VOICES = [['Charon', '남', '또렷한'], ['Puck', '남', '밝은'], ['Fenrir', '남', '들뜬'], ['Orus', '남', '단단한'], ['Enceladus', '남', '숨소리 섞인'], ['Iapetus', '남', '맑은'], ['Umbriel', '남', '느긋한'], ['Algieba', '남', '부드러운'], ['Algenib', '남', '거친'], ['Rasalgethi', '남', '차분히 설명하는'], ['Alnilam', '남', '단호한'], ['Schedar', '남', '고른'], ['Achird', '남', '친근한'], ['Zubenelgenubi', '남', '편한'], ['Sadachbia', '남', '생기 있는'], ['Sadaltager', '남', '지적인'],
  ['Kore', '여', '단단한'], ['Zephyr', '여', '밝은'], ['Leda', '여', '앳된'], ['Aoede', '여', '산뜻한'], ['Callirrhoe', '여', '느긋한'], ['Autonoe', '여', '밝은'], ['Despina', '여', '부드러운'], ['Erinome', '여', '맑은'], ['Laomedeia', '여', '경쾌한'], ['Achernar', '여', '여린'], ['Gacrux', '여', '성숙한'], ['Pulcherrima', '여', '당찬'], ['Vindemiatrix', '여', '다정한'], ['Sulafat', '여', '따뜻한']];
const EMO = [['', '말투 없음'], ['calm and composed', '차분하게'], ['warm and affectionate', '다정하게'], ['cheerful and bright', '기쁘게'], ['excited and energetic', '신나게'], ['angry, sharp', '화내며'], ['suppressing anger, tense and low', '화를 참으며'], ['cold and curt', '차갑게'], ['sad and subdued', '슬프게'], ['tearful, voice trembling', '울먹이며'], ['whispering softly', '속삭이듯'], ['languid, drowsy, slow', '나른하게'], ['shy and hesitant', '수줍게'], ['playful, teasing', '장난스럽게'], ['surprised, startled', '놀라서'], ['frightened, shaky voice', '겁먹은'], ['out of breath', '숨차게'], ['low, husky, intimate', '낮게 깔아서'], ['mocking, sneering', '비웃듯'], ['firm and commanding', '단호하게'], ['exhausted, weary', '지친'], ['neutral narrator', '내레이션']];
const SPEED = [['', '보통 빠르기'], ['very slow pace', '아주 천천히'], ['slightly slow pace', '조금 천천히'], ['slightly fast pace', '조금 빠르게'], ['very fast pace', '아주 빠르게']];

// 컷 작업실에서 고른 말풍선·글자의 대사 (위에서 아래로)
const pickedLines = () => { const P = state.project.pages || [], pg = P.find(p => p.id === state.project.activePage) || P[0]; if (!pg || !cutSel) return []; const ids = cutSel(); return pg.els.filter(e => ids.includes(e.id) && (e.type === 'bubble' || e.type === 'text') && clean(e.text)).sort((a, b) => a.y - b.y || a.x - b.x).map(e => ({ text: clean(e.text) })); };
let cutSel = null; import('../rooms/cut.js').then(m => { cutSel = m.selected; }).catch(() => {});
const TAGS = [['웃음', '<laugh>'], ['한숨', '<sigh>'], ['짧은 쉼', '<short pause>'], ['긴 쉼', '<long pause>'], ['기침', '<cough>']];
const SAMPLE = '안녕하세요. 이 목소리로 읽어 드릴게요.';
// ---- AI 더빙 (8.x 창을 옮김) ----
// 대사를 줄마다 적고 줄마다 목소리·말투를 골라요. 캐릭터 목소리(이름·목소리·기본 말투)를 저장해 두고 골라 써요.
// 컷 작업실 말풍선·영상 작업실 글자에서 대사를 가져오고, 만든 소리는 듣고·다시 만들고·저장하고, 영상 작업실 소리 줄에 바로 넣어요.
// 대사와 캐릭터는 이 컴퓨터 설정에, 만든 소리는 저장 공간에 남아요 (새로 고쳐도 그대로). line = { id, who(캐릭터), voice, style, text, t(영상 글자의 시각), sig, dur }
const D = (() => { const o = settings.get('dub') || {}, d = { model: DUB_MODELS[0][0], voice: 'Charon', speed: '', gap: 0.4, into: 'one', lines: [], chars: [], charsOpen: false, ...o };
  if (!Array.isArray(d.lines)) d.lines = []; if (!Array.isArray(d.chars)) d.chars = [];
  if (!d.lines.length && o.text) d.lines = String(o.text).split('\n').map(t => t.trim()).filter(Boolean).map(text => ({ id: uid('d'), who: '', voice: o.voice || 'Charon', style: o.emo || '', text }));   // 예전 판(한 칸에 여러 줄)에서 옮겨요
  delete d.text; delete d.emo; return d; })();
let keepT = 0; const keep = () => { clearTimeout(keepT); keepT = setTimeout(() => settings.set('dub', { ...D }), 400); };
const lineNew = o => ({ id: uid('d'), who: '', voice: D.voice, style: '', text: '', ...o });
const charOf = id => D.chars.find(c => c.id === id);
const joinStyle = (...a) => a.map(x => String(x || '').trim()).filter(Boolean).join(', ');
const voiceOf = l => (charOf(l.who) || {}).voice || l.voice || 'Charon';
const styleOf = l => joinStyle((charOf(l.who) || {}).style, l.style, D.speed);
const sigOf = l => [D.model, voiceOf(l), styleOf(l), String(l.text || '').trim()].join('\u0001');
const isReady = l => !!l.dur && l.sig === sigOf(l);
const DUB = { busy: new Set(), errs: new Map(), run: false, stop: false, now: null, nodes: [], tok: 0, focus: null, ctl: null, job: null, prev: new Map() };   // 만드는 중인 줄, 실패한 까닭, 지금 소리 나는 것('all'·줄 id·'c:'캐릭터 id)
const hosts = new Set();   // 더빙 칸이 그려진 곳 (패널·큰 창)
let actx = null; const ac = () => actx || (actx = new (window.AudioContext || window.webkitAudioContext)());
const BUF = new Map();   // 줄 id → [sig, AudioBuffer] (들을 때·이어 붙일 때)
const dubBlob = l => idb.get('blobs', 'dub:' + l.id);
async function bufOf(l) { const c = BUF.get(l.id); if (c && c[0] === l.sig) return c[1]; const b = await dubBlob(l); if (!b) return null; const buf = await ac().decodeAudioData(await b.arrayBuffer()); BUF.set(l.id, [l.sig, buf]); return buf; }
// 여러 소리를 쉼을 두고 한 WAV로 (한 줄 소리)
function joinWav(bufs, gap) {
  const sr = bufs[0].sampleRate, g = Math.round(Math.max(0, gap) * sr); let n = 0; bufs.forEach((b, i) => { n += Math.round(b.duration * sr) + (i < bufs.length - 1 ? g : 0); });
  const out = new Float32Array(n); let p = 0;
  for (const b of bufs) { const ch = b.numberOfChannels, k = b.sampleRate / sr, len = Math.round(b.duration * sr); for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); for (let i = 0; i < len && p + i < n; i++) out[p + i] += (d[Math.min(d.length - 1, Math.round(i * k))] || 0) / ch; } p += len + g; }
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), w = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const x = Math.max(-1, Math.min(1, out[i])); v.setInt16(44 + i * 2, x < 0 ? x * 32768 : x * 32767, true); }
  return new Blob([buf], { type: 'audio/wav' });
}
function dubStop() { DUB.tok++; for (const s of DUB.nodes) { try { s.onended = null; s.stop(); } catch (_) { /* 이미 멈춤 */ } } DUB.nodes = []; DUB.now = null; }
function dubPlay(bufs, gap, what) {
  dubStop(); if (!bufs.length) return; const c = ac(), tok = DUB.tok; let at = c.currentTime + 0.05; DUB.now = what; if (c.state === 'suspended') c.resume();
  bufs.forEach((b, i) => { const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(at); at += b.duration + gap; DUB.nodes.push(s); if (i === bufs.length - 1) s.onended = () => { if (tok === DUB.tok) { DUB.nodes = []; DUB.now = null; paintDub(); } }; });
  paintDub();
}
// 한 줄 만들기 (같은 대사·목소리·말투로 이미 만들었으면 그대로)
async function makeLine(l, force) {
  const text = String(l.text || '').trim(); if (!text) throw new Error('empty');
  if (!force && isReady(l)) return l; if (DUB.busy.has(l.id)) return null;
  DUB.errs.delete(l.id); DUB.busy.add(l.id); paintDub();
  try {
    const sig = sigOf(l), r = await speak(D.model, text, styleOf(l), voiceOf(l), { signal: DUB.ctl && DUB.ctl.signal });
    const buf = await ac().decodeAudioData(await r.blob.arrayBuffer()); await idb.put('blobs', 'dub:' + l.id, r.blob); BUF.set(l.id, [sig, buf]);
    l.sig = sig; l.dur = +buf.duration.toFixed(3); keep(); if (r.note) toast(r.note); return l;
  } catch (e) { if (e.name !== 'AbortError') DUB.errs.set(l.id, /block|거절|정책|safety/i.test(e.message || '') ? '거절됨' : '못 만듦'); throw e; }
  finally { DUB.busy.delete(l.id); paintDub(); }
}
async function makeAll() {
  if (DUB.run) { DUB.stop = true; if (DUB.ctl) DUB.ctl.abort(); if (DUB.job) stopJob(DUB.job); return; }   // 더빙 칸의 멈추기도 상태 줄의 멈추기와 같아요
  const todo = D.lines.filter(l => String(l.text || '').trim() && !isReady(l)); if (!todo.length) return;
  DUB.run = true; DUB.stop = false; DUB.ctl = new AbortController(); paintDub(); let ok = 0, bad = 0, setup = null; const cr = costRun('dub', D.model, dubEst(todo), 'dub');   // 쓴 금액을 재서 다음 어림을 보정해요
  try {
    await runJob('더빙', async (job, say) => {
      DUB.job = job; job.signal.addEventListener('abort', () => { DUB.stop = true; if (DUB.ctl) DUB.ctl.abort(); }, { once: true });   // 상태 줄의 멈추기: 읽고 있던 대사도 바로 끊어요
      for (let i = 0; i < todo.length && !DUB.stop; i++) {
        if (job.stop) { DUB.stop = true; DUB.ctl.abort(); break; }
        say(`${i + 1} / ${todo.length}번째 대사를 읽는 중`, i / todo.length);
        try { await makeLine(todo[i]); ok++; } catch (e) {
          if (DUB.stop || e.name === 'AbortError') break;
          if (/^(adult|key|quota|model)$/.test(e.code || '')) { DUB.errs.delete(todo[i].id); setup = e; break; }   // 성인 확인·API 키·한도·모델 같은 설정 문제: 대사 줄은 빨갛게 하지 않고 고칠 설정만 한 번 알려요
          bad++; if (bad === 1) toast(e.message || '소리를 만들지 못했어요.', 'err'); if (/키|key|quota|한도|model|모델/i.test(e.message || '')) break; }
      }
      if (setup) throw setup;   // 설정 문제나 하나도 못 만들었으면 AI 작업에도 '안 됐어요'로 남아요 ('끝났어요'가 아니라)
      if (bad && !ok) throw Object.assign(new Error('대사를 하나도 만들지 못했어요.'), { quiet: true });
      if (DUB.stop) throw new Error('stop');   // 멈췄으면 상태 줄·AI 작업 목록에도 '멈췄어요'로 남아요 ('멈추기 전에 끝났어요'가 아니라)
    }, { hold: false, ai: false });   // 작업 내용을 건드리지 않아서 도는 동안에도 되돌리기가 돼요
  } catch (e) { if (!DUB.stop && !e.quiet) toast(e.code === 'key' || e.code === 'adult' ? `${e.message} 그런 다음 '모두 만들기'를 다시 눌러요.` : e.message || '소리를 만들지 못했어요.', 'err'); }
  const stopped = DUB.stop; DUB.run = false; DUB.stop = false; DUB.ctl = null; DUB.job = null; const used = spentText(cr.end(!stopped && !bad && ok === todo.length)), u = used ? ` ${used}.` : ''; paintDub(true);
  if (stopped) toast(`멈췄어요. ${ok}개는 만들어 뒀어요.${u}`); else if (!bad && ok) toast(`대사 ${ok}개를 만들었어요.${u} '이어서 듣기'로 들어 보거나 '영상에 넣기'로 소리 줄에 넣어요.`); else if (bad && !setup) toast(`${ok}개 만들었고 ${bad}개는 못 만들었어요. 빨간 줄을 고쳐서 다시 해 보세요.${u}`, 'err');
}
const doneLines = () => D.lines.filter(isReady);
const safeName = t => String(t || '').replace(/<[^>]*>/g, '').replace(/[\\/:*?"<>|\n]+/g, ' ').trim().slice(0, 24).replace(/[.\s]+$/, '') || '대사';
const lineName = l => `${String(D.lines.indexOf(l) + 1).padStart(2, '0')} ${charOf(l.who) && charOf(l.who).name ? charOf(l.who).name + ' ' : ''}${safeName(l.text)}`;
// 대사 가져오기: 컷 작업실 말풍선·글자(위에서 아래로, 같은 줄이면 왼쪽부터), 영상 작업실 글자·자막(나오는 때와 함께)
const clean = t => String(t || '').replace(/\s*\n+\s*/g, ' ').trim();
function fromPages(all) {
  const P = state.project.pages || [], cur = P.find(p => p.id === state.project.activePage) || P[0], out = [];
  for (const p of all ? P : cur ? [cur] : []) { const row = Math.max(40, (p.h || 1000) / 14), T = (p.els || []).filter(e => !e.hide && (e.type === 'bubble' || e.type === 'text') && clean(e.text)); T.sort((a, b) => Math.round((a.y + a.h / 2) / row) - Math.round((b.y + b.h / 2) / row) || a.x - b.x); T.forEach(e => out.push({ text: clean(e.text) })); }
  return out;
}
function fromVideo() { const s = (state.project.sequences || []).find(q => q.id === state.project.activeSeq) || (state.project.sequences || [])[0]; if (!s) return []; return [...(s.overs || []).filter(o => o.text != null), ...(s.caps || [])].filter(o => clean(o.text)).sort((a, b) => (a.t0 || 0) - (b.t0 || 0)).map(o => ({ text: clean(o.text), t: +(o.t0 || 0).toFixed(2) })); }
function addLines(items) {
  if (D.lines.length === 1 && !String(D.lines[0].text || '').trim()) D.lines.length = 0;
  const last = D.lines[D.lines.length - 1]; let n = 0;
  for (const it of items) { if (D.lines.some(l => clean(l.text) === it.text && (l.t ?? null) === (it.t ?? null))) continue; D.lines.push(lineNew({ who: last ? last.who : '', voice: last ? last.voice : D.voice, ...it })); n++; }   // 이미 있는 대사(같은 글·같은 때)는 또 넣지 않아요
  keep(); return n;
}
// 남은 대사 예상 금액: 대사마다 (지시 + 대사 + 말투) 보내고, 읽는 시간만큼 소리를 받아요 (AI 영상·번역과 같은 어림으로)
function estimate() {
  const left = D.lines.filter(l => String(l.text || '').trim() && !isReady(l)); if (!left.length) return D.lines.some(isReady) ? '만들 대사가 모두 준비됐어요.' : '';
  return estText(dubEst(left), `남은 대사 ${left.length}개`, 'dub', D.model);
}
function dubEst(lines) { const each = lines.map(l => estDub(D.model, [String(l.text)], styleOf(l))); return each.some(x => x == null) ? null : each.reduce((a, x) => a + x, 0); }   // 보정 전 어림 (달러)
// 영상 작업실 소리 줄에 넣기: 한 덩어리로 / 대사마다 따로(쉼을 두고 이어서) / 글자 나오는 때에 맞춰. 재생 막대 자리부터 넣어요
export async function dubIntoVideo(how = D.into) {
  const L = doneLines(); if (!L.length) { toast('먼저 대사를 만들어 주세요.'); return 0; }
  dubStop(); const V = await import('../rooms/video.js'), s = V.seqOf(), t0 = s ? V.view().t : 0, gap = +D.gap || 0, items = [];
  if (how === 'one' || L.length === 1) { const bufs = []; for (const l of L) { const b = await bufOf(l); if (b) bufs.push(b); } if (!bufs.length) { toast('만든 소리를 찾지 못했어요. 다시 만들어 주세요.', 'err'); return 0; } items.push({ blob: L.length === 1 ? await dubBlob(L[0]) : joinWav(bufs, gap), name: L.length === 1 ? lineName(L[0]) + '.wav' : '더빙.wav', t0 }); }
  else { let t = t0; for (const l of L) { const b = await dubBlob(l); if (!b) continue; const at = how === 'sync' && l.t != null ? l.t : t; items.push({ blob: b, name: lineName(l) + '.wav', t0: at }); t = +(at + l.dur + gap).toFixed(2); } }
  const n = await V.addSounds(items, how === 'one' ? '더빙 넣기' : `더빙 ${items.length}개 넣기`); if (!n) return 0;
  if (settings.get('room') !== 'video') settings.set('room', 'video');
  toast(`더빙${n > 1 ? ` ${n}개` : ''}를 영상 작업실 소리 줄에 넣었어요${s && s.scenes.length ? '' : '. 장면을 넣으면 같이 들려요'}. MP4로 내보내면 같이 들어가요.`); return n;
}
// 그리기: 칸 모양이 바뀔 때만 통째로(render), 만드는 중·다 됨 같은 상태는 그 자리만(paintDub) 고쳐요 (적던 칸·한글 조합이 그대로)
// (패널 자리에 다른 탭이 그려졌으면 손대지 않아요)
function paintDub(full) { for (const H of [...hosts]) { if (!H.el.isConnected || !H.el.querySelector(':scope > .dub')) { hosts.delete(H); continue; } const a = document.activeElement; if (full && !(a && H.el.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName))) dubRender(H); else dubState(H); } }
function dubState(H) {
  const el = H.el; let n = 0, T = 0;
  D.lines.forEach((l, i) => { const r = el.querySelector(`.dub-line[data-id="${l.id}"]`); if (!r) return; const ready = isReady(l), busyL = DUB.busy.has(l.id), err = DUB.errs.get(l.id);
    const st = r.querySelector('.dub-st'); st.textContent = busyL ? '만드는 중…' : ready ? `${l.dur.toFixed(1)}초` : err || (l.sig ? '바뀌었어요' : ''); st.className = 'dub-st' + (busyL ? ' busy' : ready ? ' ok' : err ? ' err' : '');
    r.querySelector('.dub-no').textContent = i + 1; r.classList.toggle('on', l.id === DUB.focus);
    const pb = r.querySelector('[data-a="play"]'); pb.textContent = DUB.now === l.id ? '■' : '▶'; pb.disabled = busyL; r.querySelector('[data-a="redo"]').disabled = busyL || !String(l.text || '').trim(); r.querySelector('[data-a="save"]').disabled = !ready;
    if (ready) { n++; T += l.dur; } });
  const all = D.lines.filter(l => String(l.text || '').trim()).length, q = k => el.querySelector(`[data-dub="${k}"]`);
  if (q('sum')) q('sum').textContent = DUB.run ? '만드는 중이에요…' : n ? `만든 대사 ${n} / ${all}개 · ${(T + Math.max(0, n - 1) * (+D.gap || 0)).toFixed(1)}초` : '';
  if (q('est')) q('est').textContent = estimate();
  if (q('go')) { q('go').textContent = DUB.run ? '멈추기' : all && n === all ? '모두 만들었어요' : '모두 만들기'; q('go').disabled = !DUB.run && (!all || n === all); }
  for (const k of ['all', 'each', 'one', 'into']) if (q(k)) q(k).disabled = !n || (DUB.run && k !== 'all');
  if (q('all')) q('all').textContent = DUB.now === 'all' ? '■ 멈추기' : '이어서 듣기';
  const sync = q('how') && q('how').querySelector('option[value="sync"]'); if (sync) sync.disabled = !D.lines.some(l => l.t != null);
}
const VOPTS = cur => [...(VOICES.some(v => v[0] === cur) || !cur ? [] : [h('option', { value: cur, selected: true }, cur)]), h('optgroup', { label: '남자 목소리' }, VOICES.filter(v => v[1] === '남').map(([v, , t]) => h('option', { value: v, selected: v === cur }, `${v} · ${t}`))), h('optgroup', { label: '여자 목소리' }, VOICES.filter(v => v[1] === '여').map(([v, , t]) => h('option', { value: v, selected: v === cur }, `${v} · ${t}`)))];
function dubRender(H) {
  const { el, wide } = H, ready = settings.get('adult') && String(settings.get('apiKey') || '').trim();
  const sel = (label, val, list, on, cls = '') => h('label.field' + cls, null, h('span.field-name' + (wide ? '' : '.w'), null, label), h('select.text', { 'aria-label': label, onchange: e => on(e.target.value) }, list.map(([v, t]) => h('option', { value: v, selected: String(val) === String(v) }, t))));
  const lineRow = (l, i) => h('div.dub-line', { 'data-id': l.id, onfocusin: () => { if (DUB.focus !== l.id) { DUB.focus = l.id; el.querySelectorAll('.dub-line').forEach(r => r.classList.toggle('on', r.dataset.id === l.id)); } } },
    h('div.dub-lh', null, h('b.dub-no', null, String(i + 1)),
      D.chars.length ? h('select.text.dub-who', { 'aria-label': `${i + 1}번 대사 캐릭터`, title: '저장해 둔 캐릭터 목소리', onchange: e => { l.who = e.target.value; DUB.errs.delete(l.id); keep(); dubRender(H); } }, [h('option', { value: '' }, '목소리 직접'), ...D.chars.map(c => h('option', { value: c.id, selected: c.id === l.who }, c.name || '이름 없음'))]) : null,
      l.who ? null : h('select.text.dub-voice', { 'aria-label': `${i + 1}번 대사 목소리`, title: '목소리', onchange: e => { l.voice = e.target.value; D.voice = l.voice; DUB.errs.delete(l.id); keep(); dubState(H); } }, VOPTS(l.voice)),
      h('span.dub-st'), h('span.grow'),
      h('button.icon-btn.dub-b', { 'data-a': 'play', title: '듣기 (아직 안 만들었으면 만들어서 들려줘요)', 'aria-label': `${i + 1}번 대사 듣기`, onclick: () => linePlay(l) }, '▶'),
      h('button.btn.small', { 'data-a': 'redo', title: '같은 대사를 다시 만들어요 (만들 때마다 연기가 조금씩 달라요)', onclick: () => linePlay(l, true) }, '다시'),
      h('button.btn.small', { 'data-a': 'save', title: '이 대사만 WAV로 저장', onclick: async () => { const b = await dubBlob(l); if (b && await download(b, lineName(l) + '.wav')) toast('WAV로 저장했어요.'); } }, '저장'),
      h('button.icon-btn.dub-b', { title: '위로', 'aria-label': `${i + 1}번 대사 위로`, disabled: !i, onclick: () => { D.lines.splice(i, 1); D.lines.splice(i - 1, 0, l); keep(); paintDub(true); } }, '↑'),
      h('button.icon-btn.dub-b', { title: '아래로', 'aria-label': `${i + 1}번 대사 아래로`, disabled: i === D.lines.length - 1, onclick: () => { D.lines.splice(i, 1); D.lines.splice(i + 1, 0, l); keep(); paintDub(true); } }, '↓'),
      h('button.icon-btn.dub-b', { title: '이 줄 지우기', 'aria-label': `${i + 1}번 대사 지우기`, onclick: () => { D.lines.splice(i, 1); idb.del('blobs', 'dub:' + l.id).catch(() => {}); BUF.delete(l.id); if (!D.lines.length) D.lines.push(lineNew()); keep(); paintDub(true); } }, '×')),
    h('input.text.dub-style', { type: 'text', value: l.style || '', 'aria-label': `${i + 1}번 대사 말투`, placeholder: l.who ? '더할 말투 (캐릭터 기본 말투에 더해요)' : '말투·감정 (예: 화를 참으며 낮게, whispering)', spellcheck: 'false', oninput: e => { l.style = e.target.value; DUB.errs.delete(l.id); keep(); dubState(H); } }),
    h('textarea.text.area.dub-text', { rows: 2, 'aria-label': `${i + 1}번 대사`, value: l.text || '', placeholder: '대사를 적어 주세요', spellcheck: 'false', oninput: e => { l.text = e.target.value; DUB.errs.delete(l.id); keep(); dubState(H); } }),
    l.t != null ? h('small.dub-t', { title: '영상 글자가 나오는 때 (글자 나오는 때에 맞춰 넣을 때 써요)' }, `영상 ${l.t}초`) : null);
  const charRows = () => [...D.chars.map(c => h('div.dub-char', null,
      h('input.text', { type: 'text', value: c.name, placeholder: '캐릭터 이름', 'aria-label': '캐릭터 이름', spellcheck: 'false', oninput: e => { c.name = e.target.value; keep(); }, onchange: () => paintDub(true) }),
      h('select.text', { 'aria-label': `${c.name || '캐릭터'} 목소리`, onchange: e => { c.voice = e.target.value; keep(); dubState(H); } }, VOPTS(c.voice)),
      h('input.text', { type: 'text', value: c.style || '', placeholder: '기본 말투 (예: 낮고 무뚝뚝한 30대 남자)', 'aria-label': `${c.name || '캐릭터'} 기본 말투`, spellcheck: 'false', oninput: e => { c.style = e.target.value; keep(); dubState(H); } }),
      h('button.btn.small', { title: '이 목소리와 말투로 짧은 문장을 들어 봐요', onclick: () => charPlay(c) }, DUB.now === 'c:' + c.id ? '■' : '미리 듣기'),
      h('button.icon-btn.dub-b', { title: '캐릭터 지우기', 'aria-label': `${c.name || '캐릭터'} 지우기`, onclick: () => { D.chars = D.chars.filter(x => x !== c); D.lines.forEach(l => { if (l.who === c.id) { l.who = ''; l.voice = c.voice; } }); keep(); paintDub(true); } }, '×'))),
    h('div.btn-row', null, h('button.btn.small', { onclick: () => { const last = D.chars[D.chars.length - 1]; D.chars.push({ id: uid('v'), name: '', voice: last ? last.voice : D.voice, style: '' }); keep(); paintDub(true); const ins = el.querySelectorAll('.dub-char input[aria-label="캐릭터 이름"]'); if (ins.length) ins[ins.length - 1].focus(); } }, '+ 캐릭터 더하기'), h('span.panel-note', null, '캐릭터를 고른 대사는 그 목소리와 기본 말투에 줄마다 적은 말투가 더해져요.'))];
  const focusLine = () => D.lines.find(l => l.id === DUB.focus) || D.lines[0];
  const pages = (state.project.pages || []).length, vid = fromVideo().length;
  el.replaceChildren(h('div.dub' + (wide ? '.wide' : ''), null,
    !ready ? h('p.empty', null, settings.get('adult') ? '제미나이 API 키를 넣으면 대사를 목소리로 만들 수 있어요.' : '성인 확인을 마치고 제미나이 API 키를 넣으면 쓸 수 있어요.') : null,
    !ready ? h('button.btn', { onclick: () => run('app.settings') }, '설정 열기') : null,
    h('div.dub-top', null, sel('모델', D.model, DUB_MODELS, v => { D.model = v; keep(); dubState(H); }), sel('빠르기', D.speed, SPEED, v => { D.speed = v; keep(); dubState(H); }),
      h('label.field', { title: '이어서 듣거나 이어 붙일 때 대사와 대사 사이에 두는 쉼' }, h('span.field-name' + (wide ? '' : '.w'), null, '대사 사이 쉼'), h('input.num', { type: 'number', min: 0, max: 5, step: 0.1, value: +D.gap || 0, 'aria-label': '대사 사이 쉼 (초)', onchange: e => { D.gap = Math.max(0, Math.min(5, +e.target.value || 0)); keep(); dubState(H); } }), h('span.field-unit', null, '초')),
      h('button.btn.small', { 'aria-expanded': String(!!D.charsOpen), title: '캐릭터마다 목소리와 기본 말투를 저장해 두고 대사에서 골라 써요', onclick: () => { D.charsOpen = !D.charsOpen; if (D.charsOpen && !D.chars.length) D.chars.push({ id: uid('v'), name: '', voice: D.voice, style: '' }); keep(); paintDub(true); } }, `캐릭터 목소리${D.chars.length ? ` (${D.chars.length})` : ''}`)),
    D.charsOpen ? h('div.dub-chars', null, charRows()) : null,
    h('div.dub-lines', null, D.lines.map(lineRow)),
    h('div.btn-row.wrap', null,
      h('button.btn.small', { onclick: () => { const last = D.lines[D.lines.length - 1], l = lineNew({ who: last ? last.who : '', voice: last ? last.voice : D.voice }); D.lines.push(l); DUB.focus = l.id; keep(); paintDub(true); const t = el.querySelector(`.dub-line[data-id="${l.id}"] textarea`); if (t) t.focus(); } }, '+ 대사 더하기'),
      pages ? h('button.btn.small', { title: '컷 작업실 지금 페이지의 말풍선·글자를 위에서부터 가져와요', onclick: () => imp(fromPages(false), '가져올 말풍선·글자가 없어요.') }, '말풍선에서 가져오기') : null,
      pages > 1 ? h('button.btn.small', { onclick: () => imp(fromPages(true), '가져올 말풍선·글자가 없어요.') }, '모든 페이지에서') : null,
      vid ? h('button.btn.small', { title: '영상 작업실의 얹은 글자·자막을 나오는 순서대로, 나오는 때와 함께 가져와요', onclick: () => imp(fromVideo(), '영상에 글자가 없어요.') }, '영상 글자·자막에서') : null,
      h('button.btn.small', { title: '대사 줄을 모두 지워요', disabled: DUB.run, onclick: async () => { if (D.lines.some(l => String(l.text || '').trim()) && !await confirmBox('대사 모두 지우기', '적은 대사와 만든 소리를 모두 지워요.', '지우기', true)) return; dubStop(); D.lines.forEach(l => idb.del('blobs', 'dub:' + l.id).catch(() => {})); BUF.clear(); D.lines = [lineNew()]; DUB.errs.clear(); keep(); paintDub(true); } }, '모두 지우기')),
    h('div.dub-chips', null, h('span.field-name', null, '감정'), EMO.filter(([v]) => v).map(([v, t]) => h('button.btn.small', { title: '고른 줄(마지막에 누른 줄)의 말투 칸에 더해요', onclick: () => { const l = focusLine(); if (!l) return; if (!String(l.style || '').includes(v)) l.style = joinStyle(l.style, v); DUB.errs.delete(l.id); keep(); const inp = el.querySelector(`.dub-line[data-id="${l.id}"] .dub-style`); if (inp) inp.value = l.style; dubState(H); } }, t))),
    h('div.dub-chips', null, h('span.field-name', null, '소리'), TAGS.map(([t, tag]) => h('button.btn.small', { title: `대사의 커서 자리에 ${tag}를 넣어요`, onclick: () => { const l = focusLine(); if (!l) return; const ta = el.querySelector(`.dub-line[data-id="${l.id}"] textarea`); if (!ta) return; const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a, pre = ta.value.slice(0, a), add = (pre && !/\s$/.test(pre) ? ' ' : '') + tag + ' '; ta.value = pre + add + ta.value.slice(b); l.text = ta.value; keep(); ta.focus(); ta.selectionStart = ta.selectionEnd = a + add.length; dubState(H); } }, t))),
    h('p.panel-note.dub-est.api-est', { 'data-dub': 'est' }),
    h('div.dub-foot', null, h('span.panel-note', { 'data-dub': 'sum' }), h('span.grow'),
      h('button.btn.small', { 'data-dub': 'all', title: '만들어 둔 대사를 순서대로 들어요', onclick: async () => { if (DUB.now === 'all') { dubStop(); paintDub(); return; } const bufs = []; for (const l of doneLines()) { const b = await bufOf(l); if (b) bufs.push(b); } dubPlay(bufs, +D.gap || 0, 'all'); } }, '이어서 듣기'),
      h('button.btn.small', { 'data-dub': 'each', title: '대사마다 WAV 파일 하나씩 (여러 개면 ZIP 하나로)', onclick: async () => { const L = doneLines(), files = []; for (const l of L) { const b = await dubBlob(l); if (b) files.push({ name: lineName(l) + '.wav', blob: b }); } if (!files.length) return; const r = files.length === 1 ? await download(files[0].blob, files[0].name) : await saveFiles(files, '더빙.zip'); if (r) toast(files.length === 1 ? 'WAV로 저장했어요.' : `대사 ${files.length}개를 저장했어요.`); } }, '따로 저장'),
      h('button.btn.small', { 'data-dub': 'one', title: '모든 대사를 쉼을 두고 이어 붙인 WAV 파일 하나', onclick: async () => { const bufs = []; for (const l of doneLines()) { const b = await bufOf(l); if (b) bufs.push(b); } if (bufs.length && await download(joinWav(bufs, +D.gap || 0), '더빙.wav')) toast(`대사 ${bufs.length}개를 이어 붙여 저장했어요.`); } }, '이어 붙여 저장'),
      h('span.dub-into', null, h('select.text', { 'data-dub': 'how', 'aria-label': '영상에 넣는 방식', title: '영상 작업실 소리 줄에 넣는 방식', onchange: e => { D.into = e.target.value; keep(); } }, [['one', '한 덩어리로'], ['each', '대사마다 따로'], ['sync', '글자 나오는 때에 맞춰']].map(([v, t]) => h('option', { value: v, selected: D.into === v }, t))),
        h('button.btn.small', { 'data-dub': 'into', title: '영상 작업실 소리 줄의 재생 막대 자리에 넣어요 (MP4로 내보내면 같이 들어가요)', onclick: () => dubIntoVideo(D.into) }, '영상에 넣기')),
      h('button.btn.small.primary', { 'data-dub': 'go', onclick: makeAll }, '모두 만들기')),
    h('p.panel-note', null, '웃음은 <laugh>, 한숨은 <sigh>처럼 대사 안에 적을 수 있어요. 대사는 구글로 보내지고 글자 수만큼 API 요금이 들어요. 수위 높은 대사는 거절될 수 있어요.'),
    wide ? null : h('button.btn.small', { onclick: () => dubOpen() }, '크게 열기')));
  const imp = (L, none) => { if (!L.length) { toast(none); return; } const n = addLines(L); paintDub(true); toast(n ? `대사 ${n}개를 가져왔어요. 줄마다 목소리와 말투를 골라 주세요.` : '가져올 대사가 이미 다 있어요.'); };
  dubState(H);
}
async function linePlay(l, force) {
  if (!force && DUB.now === l.id) { dubStop(); paintDub(); return; }
  if (!String(l.text || '').trim()) { toast('대사를 먼저 적어 주세요.'); return; }
  try { DUB.ctl = DUB.ctl || new AbortController(); const r = await makeLine(l, force); if (!DUB.run) DUB.ctl = null; if (r) { const b = await bufOf(l); if (b) dubPlay([b], 0, l.id); } }
  catch (e) { if (!DUB.run) DUB.ctl = null; if (e.message !== 'empty' && e.name !== 'AbortError') toast(e.message || '소리를 만들지 못했어요.', 'err'); }
}
async function charPlay(c) {
  if (DUB.now === 'c:' + c.id) { dubStop(); paintDub(true); return; }
  const style = joinStyle(c.style, D.speed), sig = [D.model, c.voice, style].join('\u0001');
  try { let buf = DUB.prev.get(sig); if (!buf) { toast('목소리를 만드는 중이에요.'); const r = await speak(D.model, SAMPLE, style, c.voice); buf = await ac().decodeAudioData(await r.blob.arrayBuffer()); DUB.prev.set(sig, buf); } dubPlay([buf], 0, 'c:' + c.id); paintDub(true); }
  catch (e) { toast(e.message || '소리를 만들지 못했어요.', 'err'); }
}
// 더빙 창 (크게). opts.add = 더할 대사 [{ text, t }]
export function dubOpen(opts = {}) {
  if (opts.add && opts.add.length) addLines(opts.add.map(x => (typeof x === 'string' ? { text: clean(x) } : { ...x, text: clean(x.text) })));
  if (!D.lines.length) D.lines.push(lineNew());
  const body = h('div'), H = { el: body, wide: true }; hosts.add(H);
  dialog({ title: 'AI 더빙 (제미나이)', wide: true, body, onClose: () => { hosts.delete(H); if (DUB.now && DUB.now !== 'all') dubStop(); }, buttons: [{ label: '닫기', primary: true }] });
  dubRender(H);
  if (opts.add && opts.add.length) { const r = body.querySelectorAll('.dub-line'); const last = r[r.length - 1]; if (last) { DUB.focus = last.dataset.id; last.querySelector('textarea').focus(); } }
}

export const dubData = () => D;   // 시험용: 대사 줄·캐릭터
export const dubPanel = {
  title: '더빙',
  render(el) {
    if (!D.lines.length) D.lines.push(lineNew());
    let H = [...hosts].find(x => x.el === el); if (!H) { H = { el, wide: false }; hosts.add(H); }
    dubRender(H);
  },
};

// 영상 모델이 받는 화면 비율은 가로(16:9)와 세로(9:16) 둘뿐이에요. 그림은 보내기 전에 이 비율로 다듬어요
const RATIOS = [['16:9', 16 / 9], ['9:16', 9 / 16]];
const FITS = [['crop', '잘라서 맞추기 (가운데 기준)'], ['blur', '안 자르고, 남는 곳은 흐린 그림으로 채우기'], ['black', '안 자르고, 남는 곳은 검정으로 채우기']];
// 그림을 고른 비율의 첫 장면으로 다듬어요 (긴 쪽 1280까지)
export function firstFrame(flat, k, fit) {
  const W = k >= 1 ? 1280 : Math.round(1280 * k), H = k >= 1 ? Math.round(1280 / k) : 1280, f = document.createElement('canvas'); f.width = W; f.height = H; const g = f.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const cover = Math.max(W / flat.width, H / flat.height), inside = Math.min(W / flat.width, H / flat.height), put = z => g.drawImage(flat, (W - flat.width * z) / 2, (H - flat.height * z) / 2, flat.width * z, flat.height * z);
  if (fit === 'crop') put(cover); else { if (fit === 'blur') { g.filter = 'blur(28px) brightness(0.75)'; put(cover * 1.12); g.filter = 'none'; } put(inside); }
  return f;
}
const IDEAS = [['카메라가 천천히 다가가요', 'Slow cinematic push-in toward the subject.'], ['머리카락과 옷이 바람에 흔들려요', 'Hair and clothes sway gently in the wind; subtle natural motion.'], ['숨 쉬고 눈을 깜빡여요', 'The character breathes softly and blinks; minimal idle motion.'], ['카메라가 옆으로 천천히 움직여요', 'Slow lateral camera pan with gentle parallax.']];
// AI 영상 작업 창: 왼쪽에서 만들고, 오른쪽에 만드는 중인 것과 다 만든 영상이 쌓여요.
// 창을 닫아도 만들기는 계속되고, 다 된 영상은 작업에 저장돼서 언제든 다시 열어 보고, 저장하고, 영상 작업실로 보낼 수 있어요.
const RUN = [];   // 만드는 중이거나 실패한 것 (이 창을 켠 동안만)
let vidPaint = null;
const vids = () => state.project.videos || (state.project.videos = []);
async function makeVideo(c, V, ratio) {
  const it = { id: uid('v'), prompt: V.prompt, model: V.model, res: V.res, ratio: ratio[0], t0: Date.now(), status: 'run', text: '그림을 준비하는 중이에요.', name: c.name, scene: V.swap ? c.scene : null, pj: state.project.id }; RUN.unshift(it); if (vidPaint) vidPaint();
  const ctl = new AbortController(), cr = costRun('video', V.model, estVid(V.model, V.res, 8), 'video'); it.stop = () => ctl.abort();   // 쓴 금액을 재서 다음 어림을 보정해요 (8초 기준 어림과 견줘요)
  try {
    const r = await runJob('AI 영상', async (job, say) => {
      job.signal.addEventListener('abort', () => ctl.abort(), { once: true });
      const f = firstFrame(c.flat || await flatten(c), ratio[1], V.fit || 'crop');
      it.text = '제미나이에 보냈어요. 보통 1~3분 걸려요.'; say('제미나이가 영상을 만드는 중', 0.1); if (vidPaint) vidPaint();
      return animate(V.model, f.toDataURL('image/jpeg', 0.93).split(',')[1], V.prompt, ratio[0], V.res, { signal: ctl.signal, onWait: n => { if (job.stop) ctl.abort(); say(`제미나이가 영상을 만드는 중 (${(n + 1) * 5}초째)`, Math.min(0.95, 0.1 + n * 0.02)); } });
    }, { hold: false, ai: false });   // 다 되면 그때의 작업에 넣어요. 만드는 1~3분 동안에도 되돌리기가 돼요
    if (!r) throw new Error('만들기를 멈췄어요.');
    await idb.put('blobs', 'vid:' + it.id, r.blob);
    const usd = cr.end(true) || 0;   // 이번 영상에 쓴 금액 (제미나이가 알려 준 토큰으로). 쓴 금액을 재서 다음 어림을 보정해요
    // 만든 영상은 시작한 작업에 넣어요 (만드는 사이 다른 작업으로 바꿨으면 그 작업을 열지 않고 목록에만 더해요)
    const v = { id: it.id, name: it.name, prompt: it.prompt, model: it.model, res: it.res, ratio: it.ratio, at: Date.now(), size: r.blob.size, type: r.blob.type, note: r.note || '', usd };
    RUN.splice(RUN.indexOf(it), 1);
    const away = await withProject(it.pj, async here => { if (here) { vids().unshift(v); commit('AI 영상 만들기'); return null; } const p = await editClosed(it.pj, q => { (q.videos || (q.videos = [])).unshift(v); }, 'AI 영상 만들기'); if (p) return p.name; vids().unshift(v); commit('AI 영상 만들기'); return null; });
    if (away) { toast(`AI 영상이 다 됐어요(쓴 금액 약 ${money(usd)}). 만드는 사이 작업을 바꿔서 '${away}' 작업의 AI 영상 목록에 넣었어요.`); if (vidPaint) vidPaint(); return; }
    // 영상 작업실 장면에서 시작했으면 그 장면을 이 영상으로 바꿔요 (같은 작업이 열려 있을 때만)
    if (it.scene && state.project.id === it.pj) (await import('../rooms/video.js')).addClip(new File([r.blob], `${it.name} AI 영상.mp4`, { type: r.blob.type || 'video/mp4' }), { drop: it.scene, label: 'AI 영상으로 바꾸기' });
    if (vidPaint) vidPaint(it.id); else toast(`AI 영상이 다 됐어요(방금 쓴 금액 약 ${money(usd)}). AI 메뉴의 AI 영상에서 보고 저장할 수 있어요.`);
  } catch (e) {
    const used = spentText(cr.end(false)); it.status = 'fail'; it.text = (e.message || '영상을 만들지 못했어요.') + (used ? ` (${used})` : ''); logErr('AI 영상', it.text, (e.code || '') + (e.detail ? ' / ' + e.detail : ''));
    if (vidPaint) vidPaint(); else toast('AI 영상을 만들지 못했어요. AI 메뉴의 AI 영상에서 이유를 볼 수 있어요.', 'err');
  }
}
// from = { pic(첫 장면 그림), name, scene(영상 작업실 장면 id: 다 되면 그 장면을 이 영상으로 바꿔요) }. 없으면 이미지 작업실 그림판
function videoDialog(from) {
  const c = from ? { name: from.name, w: from.pic.width, h: from.pic.height, flat: from.pic, scene: from.scene } : canvasOf(), okKey = settings.get('adult') && settings.get('apiKey').trim();
  const V = { model: 'gemini-omni-1.1-flash', res: '720p', prompt: '', fit: 'crop', ...(settings.get('vid') || {}), ratio: '', swap: !!(from && from.scene) };
  const auto = c ? RATIOS.reduce((a, b) => Math.abs(Math.log(b[1] / (c.w / c.h))) < Math.abs(Math.log(a[1] / (c.w / c.h))) ? b : a) : RATIOS[0];
  const ratioNow = () => RATIOS.find(r => r[0] === V.ratio) || auto;
  // 보낼 첫 장면 미리 보기: 비율과 맞추는 법을 바꾸면 바로 다시 그려요
  const pre = h('canvas.aiv-pre', { 'aria-label': '보낼 첫 장면 미리 보기' }); let flatNow = null;
  const drawPre = async () => { if (!c) return; flatNow = flatNow || c.flat || await flatten(c); const f = firstFrame(flatNow, ratioNow()[1], V.fit), k = 300 / Math.max(f.width, f.height); pre.width = Math.round(f.width * k); pre.height = Math.round(f.height * k); pre.getContext('2d').drawImage(f, 0, 0, pre.width, pre.height); };
  const ta = h('textarea.text.area', { rows: 4, 'aria-label': '어떻게 움직일지', placeholder: '영어로 적으면 더 잘 알아들어요', value: V.prompt });
  const vEst = () => estText(estVid(V.model, V.res, 8), `8초 기준, 길이에 따라 ${money(estVid(V.model, V.res, 4) || 0)}~${money(estVid(V.model, V.res, 10) || 0)}`, 'video', V.model), est = h('p.dlg-text.api-est', null, vEst());   // 만들기 전에 드는 금액 어림
  const list = h('div.aiv-list'), urls = new Map(); let open = (vids()[0] || {}).id || null;
  const urlOf = async v => { if (!urls.has(v.id)) { const b = await idb.get('blobs', 'vid:' + v.id); urls.set(v.id, b ? URL.createObjectURL(b) : ''); } return urls.get(v.id); };
  const when = t => new Date(t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });
  const paint = async focus => {
    if (focus) open = focus;
    const rows = [];
    for (const it of RUN) rows.push(h('div.aiv-item' + (it.status === 'fail' ? '.fail' : '.run'), null,
      h('div.aiv-head', null, h('b', null, it.status === 'fail' ? '만들지 못했어요' : `만드는 중 (${Math.round((Date.now() - it.t0) / 1000)}초째)`), h('span.grow'), it.status === 'fail' ? h('button.btn.small', { onclick: () => { ta.value = it.prompt; RUN.splice(RUN.indexOf(it), 1); paint(); } }, '같은 말로 다시 쓰기') : h('button.btn.small', { onclick: () => it.stop && it.stop() }, '멈추기'), it.status === 'fail' ? h('button.icon-btn', { title: '목록에서 지우기', 'aria-label': '실패한 것 지우기', onclick: () => { RUN.splice(RUN.indexOf(it), 1); paint(); } }, icon('close', 12)) : null),
      it.status === 'run' ? h('div.job-bar.wait', null, h('span')) : null, h('p.aiv-text', null, it.text), h('p.aiv-prompt', null, it.prompt || '(움직임 설명 없음)')));
    for (const v of vids()) {
      const on = v.id === open, src = on ? await urlOf(v) : '';
      rows.push(h('div.aiv-item' + (on ? '.on' : ''), null,
        h('div.aiv-head', null, h('button.aiv-name', { 'aria-expanded': String(on), onclick: () => { open = on ? null : v.id; paint(); } }, v.name), h('span.aiv-meta', null, when(v.at)), h('span.grow'), h('span.aiv-meta', null, `${v.ratio}, ${v.res}, ${(v.size / 1048576).toFixed(1)}MB${v.usd ? `, 약 ${money(v.usd)}` : ''}`)),
        on ? (src ? h('video.vid-out', { src, controls: true, loop: true, autoplay: true, muted: true, playsinline: true }) : h('p.aiv-text', null, '영상 파일을 찾지 못했어요.')) : null,
        on ? h('p.aiv-prompt', null, v.prompt || '(움직임 설명 없음)') : null, on && v.note ? h('p.aiv-text', null, v.note) : null,
        on ? h('div.btn-row', null,
          h('button.btn.small.primary', { disabled: !src, onclick: async () => download(await idb.get('blobs', 'vid:' + v.id), `${v.name} 영상 ${v.id.slice(-4)}.mp4`) }, 'MP4로 저장'),
          h('button.btn.small', { disabled: !src, title: '영상을 클립 하나(장면 한 칸)로 영상 작업실에 넣어요. 거기서 자막·소리·효과를 더하고 다시 내보낼 수 있어요.', onclick: async () => { const b = await idb.get('blobs', 'vid:' + v.id), { clipToScenes } = await import('../rooms/video.js'); d.close(); settings.set('room', 'video'); clipToScenes(new File([b], `${v.name} AI 영상.mp4`, { type: b.type || 'video/mp4' })); } }, '영상 작업실로 보내기'),
          h('button.btn.small', { onclick: () => { ta.value = v.prompt; ta.focus(); } }, '이 말로 다시 쓰기'), h('span.grow'),
          h('button.icon-btn', { title: '이 영상 지우기', 'aria-label': `${v.name} 영상 지우기`, onclick: async () => { if (!await confirmBox('AI 영상 지우기', `'${v.name}' 영상을 지워요. 영상 파일까지 지워서 되돌리기로 돌아오지 않아요.`, '지우기', true)) return; state.project.videos = vids().filter(x => x !== v); await idb.del('blobs', 'vid:' + v.id); if (urls.get(v.id)) URL.revokeObjectURL(urls.get(v.id)); urls.delete(v.id); commit('AI 영상 지우기'); paint(); } }, icon('trash'))) : null));
    }
    if (!rows.length) rows.push(h('p.empty', null, '아직 만든 영상이 없어요. 왼쪽에서 움직임을 적고 영상 만들기를 누르면, 만드는 과정과 결과가 여기에 나와요.'));
    list.replaceChildren(...rows);
  };
  const go = () => {
    if (!c) { toast('먼저 이미지 작업실에서 그림을 열어 주세요.', 'err'); return; }
    if (!okKey) { toast('성인 확인과 제미나이 API 키가 필요해요. 설정 > AI와 API에서 넣어 주세요.', 'err'); return; }
    V.prompt = ta.value.trim(); settings.set('vid', { ...V, ratio: undefined, swap: undefined }); makeVideo(c, { ...V }, ratioNow());
  };
  const tick = setInterval(() => { if (RUN.some(r => r.status === 'run')) paint(); }, 1000);
  const d = dialog({ title: 'AI 영상', wide: true, onClose: () => { clearInterval(tick); vidPaint = null; urls.forEach(u => u && URL.revokeObjectURL(u)); },
    body: h('div.aiv', null,
      h('div.aiv-form', null,
        h('p.dlg-text', null, c && c.scene ? `영상 작업실의 '${c.name}' 장면 그림을 첫 장면으로 삼아 짧은 영상을 만들어요. 영상은 가로(16:9)나 세로(9:16)로만 만들 수 있어서, 그림을 그 비율로 다듬어 보내요.` : c ? `지금 그림판(${c.name})을 첫 장면으로 삼아 짧은 영상을 만들어요. 영상은 가로(16:9)나 세로(9:16)로만 만들 수 있어서, 그림을 그 비율로 다듬어 보내요. 아래 그림이 보낼 첫 장면이에요.` : '이미지 작업실에서 그림을 열면 그 그림으로 영상을 만들 수 있어요. 전에 만든 영상은 오른쪽에서 볼 수 있어요.'),
        c ? pre : null,
        c ? h('label.field', null, h('span.field-name.w', null, '화면 비율'), h('select.text', { 'aria-label': '화면 비율', onchange: e => { V.ratio = e.target.value; drawPre(); } }, [['', `알아서 (${auto[0] === '16:9' ? '가로' : '세로'} ${auto[0]})`], ['16:9', '가로 16:9'], ['9:16', '세로 9:16']].map(([v, t]) => h('option', { value: v }, t)))) : null,
        c ? h('label.field', null, h('span.field-name.w', null, '맞추는 법'), h('select.text', { 'aria-label': '맞추는 법', onchange: e => { V.fit = e.target.value; drawPre(); } }, FITS.map(([v, t]) => h('option', { value: v, selected: V.fit === v }, t)))) : null,
        c && c.scene ? h('label.check', { title: '창을 닫아도 다 되면 바뀌어요. 되돌리기로 돌아갈 수 있어요.' }, h('input', { type: 'checkbox', checked: V.swap, 'aria-label': '다 되면 이 장면을 영상으로 바꾸기', onchange: e => { V.swap = e.target.checked; } }), '다 되면 이 장면을 이 영상으로 바꾸기') : null,
        h('label.stack', null, h('span.field-name', null, '어떻게 움직일지'), ta),
        h('div.btn-row.wrap', null, IDEAS.map(([t, p]) => h('button.btn.small', { onclick: () => { ta.value = (ta.value.trim() + ' ' + p).trim(); } }, t))),
        h('label.field', null, h('span.field-name.w', null, '화질'), h('select.text', { 'aria-label': '화질', onchange: e => { V.res = e.target.value; est.textContent = vEst(); } }, ['720p', '1080p'].map(r => h('option', { value: r, selected: V.res === r }, r)))),
        h('label.field', null, h('span.field-name.w', null, '모델'), h('input.text', { type: 'text', value: V.model, 'aria-label': '영상 모델', onchange: e => { V.model = e.target.value.trim(); est.textContent = vEst(); } })), est,
        h('button.btn.primary', { disabled: !c, onclick: go }, '영상 만들기'),
        h('p.dlg-text', null, '영상은 결제를 연결한 키에서만 만들 수 있고 요금이 커요. 만드는 동안 이 창을 닫아도 계속 만들어지고, 다 되면 알려 드려요. 구글의 영상 거름막은 끌 수 없어서 수위 있는 그림은 거절될 수 있어요.')),
      h('div.aiv-side', null, h('h3.sec', null, '만든 영상'), list)),
    buttons: [{ label: '닫기' }] });
  vidPaint = paint; paint(); drawPre();
}

export const videoFrom = from => videoDialog(from);   // 영상 작업실 장면에서 AI 영상 만들기
export function registerGeminiCmds() {
  addCmd({ id: 'ai.dub', title: 'AI 더빙… (제미나이)', menu: 'AI', group: 'gemini', words: '목소리 대사 읽기 tts 성우 소리 dub', run: () => dubOpen() });
  addCmd({ id: 'ai.dubPick', title: '고른 말풍선·글자를 AI 더빙으로', menu: 'AI', group: 'gemini', words: '대사 목소리 tts 말풍선', enabled: () => settings.get('room') === 'cut' && pickedLines().length > 0, run: () => dubOpen({ add: pickedLines() }) });
  addCmd(imgOnly({ id: 'ai.editByText', title: '말로 그림 고치기… (제미나이)', menu: 'AI', group: 'gemini', words: '나노 바나나 편집 수정 edit', enabled: () => !!canvasOf(), run: editDialog }));   // 그림판을 고쳐요 (컷 그림은 '이미지 작업실에서 고치기'로)
  addCmd({ id: 'ai.video', title: 'AI 영상 만들기… (제미나이)', menu: 'AI', group: 'gemini', words: '움직이는 영상 omni 만든 영상 보기 저장', run: videoDialog });
}

// 말로 그림 고치기: 고른 레이어(없으면 그림판 전체)를 보내고, 고친 그림을 새 레이어로 받아요
export async function editByText(src, text, model) {
  const k = Math.min(1, 2048 / Math.max(src.width, src.height)), t = document.createElement('canvas'); t.width = Math.round(src.width * k); t.height = Math.round(src.height * k); t.getContext('2d').drawImage(src, 0, 0, t.width, t.height);
  clearStealth(t);   // 그림 속에 숨은 NAI 프롬프트가 밖(제미나이)으로 나가지 않게
  const r = await generate('edit', model, { contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/png', data: t.toDataURL('image/png').split(',')[1] } }, { text }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } });
  const part = (((r.raw.candidates || [])[0] || {}).content || { parts: [] }).parts.find(p => p.inlineData && p.inlineData.data);
  if (!part) throw new Error(r.text ? '그림 대신 글만 돌아왔어요: ' + r.text.slice(0, 120) : '고친 그림이 돌아오지 않았어요. 모델 이름이 그림을 만드는 모델인지 확인해 주세요.');
  return new Blob([Uint8Array.from(atob(part.inlineData.data), ch => ch.charCodeAt(0))], { type: part.inlineData.mimeType || 'image/png' });
}
function editDialog() {
  const O = { text: '', model: settings.get('imageModel'), ...(settings.get('editByText') || {}) };
  const ta = h('textarea.text.area', { rows: 4, 'aria-label': '어떻게 고칠지', placeholder: '예: 머리를 은색으로 바꿔 줘. 배경을 밤 바다로 바꿔 줘.', value: O.text, oninput: e => { O.text = e.target.value; } });
  const go = async () => {
    if (!O.text.trim()) { toast('어떻게 고칠지 적어 주세요.', 'err'); return false; }
    settings.set('editByText', O); const c = canvasOf(), l = layerOf(), b = busy('제미나이가 그림을 고치는 중이에요.');
    try {
      const src = l ? await layerPic(l) : await flatten(c), blob = await editByText(src, O.text.trim(), O.model.trim() || settings.get('imageModel')), bmp = await createImageBitmap(blob);
      const nl = await layerFromBlob(c, blob, (l ? l.name : c.name) + ' 고친 그림', l ? { x: l.x, y: l.y, scale: l.scale * src.width / bmp.width } : { scale: c.w / bmp.width }); bmp.close(); if (l) Object.assign(nl, { rot: l.rot || 0, flipX: !!l.flipX, flipY: !!l.flipY }); commit('말로 그림 고치기'); b.done('고친 그림을 새 레이어로 올렸어요.'); return nl;   // 원래 레이어처럼 돌리고 뒤집어요
    } catch (e) { b.done(e.message || '고치지 못했어요.', 'err'); }
  };
  dialog({ title: '말로 그림 고치기', body: h('div.vid-form', null,
    h('p.dlg-text', null, layerOf() ? '고른 레이어를 제미나이에 보내고, 고친 그림을 새 레이어로 받아요. 원래 레이어는 그대로 남아요.' : '그림판 전체를 제미나이에 보내고, 고친 그림을 새 레이어로 받아요.'),
    ta, h('label.field', null, h('span.field-name.w', null, '모델'), h('input.text', { type: 'text', value: O.model, 'aria-label': '그림 모델', oninput: e => { O.model = e.target.value; } })),
    h('p.dlg-text', null, '구글의 그림 거름막은 안전 설정으로 끌 수 없어서, 수위 있는 그림은 거절될 수 있어요. 그럴 때는 NovelAI의 고른 곳만 다시 그리기를 써 주세요.')),
    buttons: [{ label: '취소' }, { label: '고치기', primary: true, run: () => { go(); } }] });
}
