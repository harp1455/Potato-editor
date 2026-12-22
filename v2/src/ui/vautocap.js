// 자동 자막: 영상에 넣은 소리(하나를 고르거나, 다 섞은 소리의 한 구간)의 말을 제미나이가 받아 적어 시간에 맞춘 자막으로 넣어요.
// 보내는 것은 소리뿐이에요 (한 줄로 합치고 작게 줄인 WAV). 요청은 다른 제미나이 기능처럼 api/gemini.js 하나만 지나요.
import { h, clamp } from './dom.js';
import { state, commit, uid } from '../core/store.js';
import { addCmd } from '../core/cmd.js';
import { settings } from '../core/settings.js';
import { generate, ready } from '../api/gemini.js';
import { costOf, estText, costRun, spentText } from '../core/cost.js';
import { dialog, toast, busy } from './overlay.js';

let R = null;   // 영상 작업실이 건네준 것 (vsound.js와 같은 것)
const RATE = 16000, CHUNK = 300, LN = { ko: 'Korean', ja: 'Japanese', en: 'English', zh: 'Chinese' };
const SRC = [['', '자동으로 알아내기'], ['ko', '한국어'], ['ja', '일본어'], ['en', '영어'], ['zh', '중국어']];
const DST = [['', '들리는 말 그대로'], ['ko', '한국어로 번역'], ['en', '영어로 번역'], ['ja', '일본어로 번역'], ['zh', '중국어로 번역']];
const SCHEMA = { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { s: { type: 'NUMBER' }, e: { type: 'NUMBER' }, t: { type: 'STRING' } }, required: ['s', 'e', 't'] } } }, required: ['items'] };
const noSchema = {};   // 이 모델이 답 모양 지정을 받지 않으면 빼고 보내요

// 섞은 소리(AudioBuffer)의 a~b초를 한 줄로 합치고 1초 16000칸으로 줄여요 (말소리를 알아듣기에 넉넉하고 파일이 작아요)
export function monoOf(buf, a = 0, b = Infinity) {
  const sr = buf.sampleRate, i0 = Math.max(0, Math.round(a * sr)), i1 = Math.min(buf.length, Math.round(Math.min(b, buf.duration) * sr)), k = sr / RATE, n = Math.max(0, Math.floor((i1 - i0) / k)), out = new Float32Array(n), C = buf.numberOfChannels;
  const ch = []; for (let c = 0; c < C; c++) ch.push(buf.getChannelData(c));
  for (let i = 0; i < n; i++) { const p = i0 + Math.floor(i * k), q = Math.min(i1, i0 + Math.max(Math.floor((i + 1) * k), Math.floor(i * k) + 1)); let v = 0; for (let j = p; j < q; j++) for (let c = 0; c < C; c++) v += ch[c][j]; out[i] = v / ((q - p) * C); }
  return out;
}
export function wavOf(d, sr = RATE) {
  const b = new ArrayBuffer(44 + d.length * 2), v = new DataView(b), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + d.length * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, d.length * 2, true);
  for (let i = 0; i < d.length; i++) v.setInt16(44 + i * 2, Math.round(clamp(d[i], -1, 1) * 32767), true);
  return new Blob([b], { type: 'audio/wav' });
}
const b64Of = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(new Error('소리를 읽지 못했어요.')); r.readAsDataURL(blob); });
// 긴 소리는 5분쯤씩 나눠 보내요 (한 번에 보낼 수 있는 크기를 넘지 않게). 말 중간이 잘리지 않게 끝 15초 안에서 가장 조용한 곳에서 나눠요
export function cutsOf(d, sr = RATE, max = CHUNK) {
  const out = [], N = d.length, W = Math.round(sr * 0.2); let a = 0;
  while (N - a > max * sr) {
    let best = a + max * sr, bv = Infinity;
    for (let p = a + (max - 15) * sr; p + W <= a + max * sr; p += W) { let e = 0; for (let j = p; j < p + W; j += 4) e += d[j] * d[j]; if (e < bv) { bv = e; best = p + (W >> 1); } }
    out.push([a, best]); a = best;
  }
  if (N > a) out.push([a, N]); return out;
}
const peakOf = (d, a, b) => { let m = 0; for (let i = a; i < b; i += 2) { const v = Math.abs(d[i]); if (v > m) m = v; } return m; };
function jsonOf(t) {
  t = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch (_) { /* 아래에서 다시 */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (_) { /* 아래에서 다시 */ } }
  const m = t.lastIndexOf('},'); if (a >= 0 && m > a) { try { return JSON.parse(t.slice(a, m + 1) + ']}'); } catch (_) { /* 못 읽음 */ } }   // 길이 제한에 끝이 잘린 답: 온전한 줄까지만
  return null;
}
// '83.5' · 83.5 · '1:23.5' · '00:01:23,500' → 초
export function secOf(v) {
  if (typeof v === 'number') return isFinite(v) ? v : NaN;
  const p = String(v || '').trim().replace(',', '.').split(':').map(Number); if (!p.length || p.some(x => !isFinite(x))) return NaN;
  return p.reduce((a, x) => a * 60 + x, 0);
}
// 받은 줄을 다듬어요: 구간 안으로, 시간 순으로, 서로 겹치지 않게, 너무 짧은 줄은 조금 늘려서. off = 이 조각이 시작하는 시각, len = 조각 길이
export function linesOf(items, off = 0, len = Infinity) {
  const L = (items || []).map(x => ({ s: secOf(x && (x.s ?? x.start)), e: secOf(x && (x.e ?? x.end)), t: String((x && (x.t ?? x.text)) || '').replace(/\s*\n\s*/g, '\n').trim() })).filter(x => x.t && isFinite(x.s) && x.s < len + 0.5 && x.s >= -0.5).sort((p, q) => p.s - q.s);
  return L.map((x, i) => { const s = clamp(x.s, 0, Math.max(0, len - 0.1)), nx = L[i + 1] ? Math.max(s + 0.1, L[i + 1].s) : Infinity; let e = isFinite(x.e) && x.e > s ? x.e : s + clamp(x.t.length * 0.18, 1, 6); e = Math.max(s + 0.3, e); return { t0: +(off + s).toFixed(3), t1: +(off + Math.min(e, nx, Math.max(s + 0.1, len))).toFixed(3), text: x.t }; });
}
export function promptOf(o, len) {
  return ['Transcribe the speech in this audio as subtitle lines with timestamps.',
    o.src && LN[o.src] ? `The spoken language is ${LN[o.src]}.` : 'Detect the spoken language automatically.',
    o.dst && LN[o.dst] ? `Write every line translated into natural ${LN[o.dst]} (do not include the original words).` : 'Write every line in the language that is spoken, exactly as it is said.',
    'Rules: one short sentence or phrase per line (about 1 to 6 seconds each; at most about 40 characters for Korean, Japanese or Chinese, about 80 for other languages). Keep the lines in order and do not let them overlap. "s" is when the line starts and "e" is when it stops being spoken, both in seconds from the start of this audio as decimal numbers (for example 12.4). Sung lyrics count as speech. Do not describe music, noise or silence. If there is no speech, return an empty list.',
    `The audio is ${len.toFixed(1)} seconds long.`,
    'Return JSON only: {"items":[{"s":0.0,"e":1.8,"t":"..."}]}'].join('\n');
}
async function ask(model, wav, o, len, kind, ai) {
  const parts = [{ inlineData: { mimeType: 'audio/wav', data: await b64Of(wav) } }, { text: promptOf(o, len) }];
  for (let n = 0; ; n++) {
    const gc = { responseMimeType: 'application/json' }; if (!noSchema[model]) gc.responseSchema = SCHEMA;
    let r;
    try { r = await generate(kind, model, { contents: [{ role: 'user', parts }], generationConfig: gc }, ai); }
    catch (e) { if (e.code === 'bad' && !noSchema[model] && /schema|response_?mime/i.test(String(e.detail || e.message || ''))) { noSchema[model] = 1; continue; } throw e; }
    const j = jsonOf(r.text), items = Array.isArray(j) ? j : j && Array.isArray(j.items) ? j.items : null;
    if (items) return items;
    if (n < 1) continue;   // 답 모양이 틀리면 한 번만 더
    throw new Error('제미나이의 답을 읽지 못했어요. 다시 해 주세요.');
  }
}
// 예상 금액: 소리 1초에 32토큰쯤 보내고, 받아 적은 글을 받아요
const estOf = (model, sec) => costOf({ model, in: 250 * Math.ceil(sec / CHUNK) + sec * 32, out: sec * 8 + 300 });
// 어느 소리를 얼마나 들을지 → 섞을 것과 구간. o = { id(소리 하나, 없으면 영상 전체 소리), t0, t1 }
function planOf(s, o) {
  const T = R.total(s), a = o.id ? R.tracksOf(s).find(x => x.id === o.id) : null;
  if (o.id && !a) return null;
  // 소리 하나만: 그 소리를 제 크기로, 서서히·끄기 없이 들어요 (작게 깔아 둔 말소리도 잘 들리게)
  const src = a ? { audios: [{ ...a, vol: 1, fin: 0, fout: 0, mute: false }], scenes: [] } : { ...s, mvol: 1 };
  const t0 = clamp(o.t0 ?? 0, 0, T), t1 = clamp(o.t1 ?? T, t0, T);
  return { src, t0, t1, name: a ? a.name || '소리' : '' };
}
// 자동 자막 만들기. 돌려주는 것: 넣은 자막 수 (못 했으면 0). 넣기는 되돌리기 한 번이에요
export async function autoCaps(o = {}) {
  const s = R.seqOf(), P0 = state.project; if (!s) return 0;
  try { ready(); } catch (e) { toast(e.message, 'err'); return 0; }
  const P = planOf(s, o); if (!P) { toast('그 소리를 찾지 못했어요.', 'err'); return 0; }
  if (P.t1 - P.t0 < 0.3) { toast('자막을 만들 구간이 너무 짧아요.'); return 0; }
  const model = o.model || settings.get('textModel'), kind = o.dst ? 'translate' : 'write', b = busy('소리를 모으는 중이에요…', { stop: true }), cost = costRun('autocap', model, estOf(model, P.t1 - P.t0), kind);
  try {
    const buf = await R.audioBuffer(P.src, P.t1);
    if (!buf) { b.done('들을 소리가 없어요. 소리 파일이나 소리가 든 영상 장면을 먼저 넣어 주세요.'); return 0; }
    const d = monoOf(buf, P.t0, P.t1), cuts = cutsOf(d).filter(([p, q]) => q - p > RATE * 0.3 && peakOf(d, p, q) > 0.003);
    if (!cuts.length) { b.done('이 구간에서는 소리가 들리지 않아요.'); return 0; }
    const made = [];
    for (let i = 0; i < cuts.length; i++) {
      const [p, q] = cuts[i], len = (q - p) / RATE; b.set(`제미나이가 말을 받아 적는 중이에요…${cuts.length > 1 ? ` (${i + 1}/${cuts.length})` : ''}`);
      made.push(...linesOf(await ask(model, wavOf(d.subarray(p, q)), o, len, kind, b.ai), P.t0 + p / RATE, len));
    }
    if (state.project !== P0 || R.seqOf() !== s) { b.done('그사이 다른 작업을 열어서 자막을 넣지 않았어요.'); return 0; }
    const spent = spentText(cost.end(true));
    if (!made.length) { b.done('말소리를 찾지 못했어요. 음악이나 효과음만 있으면 자막이 만들어지지 않아요.' + (spent ? ` ${spent}` : '')); return 0; }
    // 자막 모양은 고르고 있던 자막을 따라가요 (없으면 아래 가운데, 보통 크기)
    const c0 = R.V.focus && R.V.focus.k === 'cap' ? (s.caps || []).find(c => c.id === R.V.focus.id) : null, look = c0 ? JSON.parse(JSON.stringify(c0)) : { pos: 'bottom', size: 5 };
    const caps = made.map(l => ({ ...look, id: uid('k'), text: l.text, t0: l.t0, dur: +Math.max(0.1, l.t1 - l.t0).toFixed(3) }));
    (s.caps || (s.caps = [])).push(...caps); R.V.focus = { k: 'cap', id: caps[0].id };
    commit(`자동 자막 ${caps.length}개`);
    b.done(`자막 ${caps.length}개를 넣었어요. 틀린 글자는 아래 줄에서 자막을 눌러 고쳐요. 되돌리기(Ctrl+Z) 한 번이면 모두 사라져요.${spent ? ` ${spent}` : ''}`);
    return caps.length;
  } catch (e) {
    const used = spentText(cost.end(false)); if (e.code === 'stop') { b.done('자동 자막을 멈췄어요. 넣은 자막은 없어요.' + (used ? ` ${used}.` : '')); return 0; }
    b.done(e.code === 'key' || e.code === 'adult' ? `${e.message} 그런 다음 자동 자막을 다시 눌러요.` : e.message || '자막을 만들지 못했어요.', 'err'); return 0;
  }
}
function autoCapDialog() {
  const s = R.seqOf(); if (!s) return; const T = R.total(s), L = R.tracksOf(s), c = R.curItem(), hasClip = s.scenes.some(x => x.clip);
  if (!L.length && !hasClip) { toast('들을 소리가 없어요. 소리 파일이나 소리가 든 영상 장면을 먼저 넣어 주세요.'); return; }
  const sel = R.picks(s), F = { id: c && c.k === 'aud' ? c.o.id : '', t0: 0, t1: +T.toFixed(2), ...(settings.get('autoCap') || {}) };
  if (F.id && !L.some(a => a.id === F.id)) F.id = ''; F.t0 = 0; F.t1 = +T.toFixed(2);
  const model = settings.get('textModel'), est = h('p.panel-note', { style: 'margin-top:10px' }), paint = () => { est.textContent = estText(estOf(model, Math.max(0, F.t1 - F.t0)), `${Math.max(0, F.t1 - F.t0).toFixed(1)}초 · 모델 ${model}`, 'autocap', model); };
  const pick = (label, val, opts, on) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: e => { on(e.target.value); paint(); } }, opts.map(([v, t]) => h('option', { value: v, selected: String(val ?? '') === String(v) }, t))));
  const num = (label, k) => { const i = h('input.num', { type: 'number', min: 0, max: +T.toFixed(2), step: 0.1, value: F[k], 'aria-label': label, oninput: () => { const v = parseFloat(i.value); if (!isNaN(v)) { F[k] = clamp(v, 0, T); paint(); } } }); return h('label.field', null, h('span.field-name.w', null, label), i, h('span.field-unit', null, '초')); };
  const a = num('어디부터', 't0'), bEl = num('어디까지', 't1'), setSpan = (p, q) => { F.t0 = +p.toFixed(2); F.t1 = +q.toFixed(2); a.querySelector('input').value = F.t0; bEl.querySelector('input').value = F.t1; paint(); };
  const span = () => { let t = 0, p = null, q = 0; for (const x of s.scenes) { if (R.V.sel.has(x.id)) { if (p == null) p = t; q = t + x.dur; } t += x.dur; } return [p || 0, q]; };
  paint();
  dialog({ title: '자동 자막', body: h('div', null,
    h('p.dlg-text', null, '영상에 넣은 소리의 말을 제미나이가 받아 적어, 말하는 때에 맞춘 자막으로 넣어요. 소리만 보내고 화면은 보내지 않아요.'),
    h('div', { style: 'display:grid;gap:8px;margin-top:10px' },
      pick('들을 소리', F.id, [['', '영상 전체 소리 (모두 섞어서)'], ...L.map(x => [x.id, x.name || '소리'])], v => { F.id = v; }),
      h('div.field-row', null, a, bEl),
      h('div.btn-row', null, h('button.btn.small', { onclick: () => setSpan(0, T) }, '처음부터 끝까지'), sel.length ? h('button.btn.small', { title: '고른 장면이 나오는 동안만 들어요', onclick: () => setSpan(...span()) }, `고른 장면 ${sel.length}개 동안만`) : null, h('button.btn.small', { title: '재생 막대가 있는 시각부터 들어요', onclick: () => setSpan(Math.min(R.V.t, Math.max(0, F.t1 - 0.3)), F.t1) }, '재생 막대부터')),
      pick('말하는 언어', F.src, SRC, v => { F.src = v; }),
      pick('자막 언어', F.dst, DST, v => { F.dst = v; })),
    est,
    h('p.panel-note', null, '자막 모양은 고르고 있던 자막을 따라가요. 긴 소리는 5분쯤씩 나눠 보내요. SRT로 저장하려면 영상 메뉴의 \'자막을 SRT 파일로 저장\'을 눌러요.')),
  buttons: [{ label: '취소' }, { label: '자막 만들기', primary: true, run: () => { settings.set('autoCap', { src: F.src || '', dst: F.dst || '' }); autoCaps({ id: F.id, t0: Math.min(F.t0, F.t1), t1: Math.max(F.t0, F.t1), src: F.src, dst: F.dst }); } }] });
}
export function registerAutocapCmds(api) {
  R = api;
  addCmd({ id: 'video.autoCap', title: '자동 자막… (말소리 받아 적기, 제미나이)', menu: '영상', group: 'cap', sub: '더 얹기·자막', words: '자막 자동 생성 음성 인식 받아쓰기 stt 캡션 caption subtitle 번역 자막', enabled: () => R.inRoom() && !!R.seqOf() && R.seqOf().scenes.length > 0, run: autoCapDialog });
}
