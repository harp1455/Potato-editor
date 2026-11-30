// NovelAI 패널: 글로 그림 만들기, 지금 그림 바탕으로 다시 그리기, 고른 곳만 다시 그리기, 그림에 든 NAI 정보로 칸 채우기
import { h } from './dom.js';
import { state, commit, emit, hold, onChange, patchMedia, pinRefs, withProject, addMediaClosed, canvasOf, layerOf, newCanvas, addLayer, addMedia, ensureFolder, ensureBitmap, mediaBlob } from '../core/store.js';
import { settings } from '../core/settings.js';
import { sel, selBounds } from '../core/select.js';
import { flatten, layerFromBlob } from '../rooms/image.js';
import { NAI_MODELS, NAI_SAMPLERS, NAI_SIZES, NAI_UC, NAI_SPOTS, fitSize, naiGenerate, naiAccount, naiVibe, naiNow, naiCost, naiMeta, naiFields } from '../api/nai.js';
import { run } from '../core/cmd.js';
import { useOutside } from '../core/library.js';
import { toast, showMenu } from './overlay.js';
import { linkState, startWatch, stopWatch, sendOut, resumeClick } from '../core/link.js';
import { aiHooks, runJob, stopJob } from '../core/ai.js';

// place: '그림 만들기' 결과를 넣을 곳 (new = 새 그림판, layer = 지금 그림판에 레이어로, bin = 보관함에만). n = 한 번에 뽑을 장수. custom = 목록에 없는 크기 [가로, 세로]
const DEF = { model: 'nai-diffusion-4-5-full', prompt: '', negative: '', chars: '', charPos: [], charUc: '', vibe: null, size: 0, custom: null, steps: 28, scale: 5, sampler: 'k_euler_ancestral', seed: 0, quality: true, uc: 'heavy', cfgRescale: 0, variety: false, strength: 0.5, noise: 0, inStrength: 1, more: false, place: 'new', n: 1 };
const F = { ...DEF, ...(settings.get('nai') || {}) };
let saveT = 0;
const keep = () => { clearTimeout(saveT); saveT = setTimeout(() => settings.set('nai', { ...F }), 400); };
const job = { on: false, text: '', j: null, pid: '', pname: '', told: false, last: '', asked: '' };   // j = AI 작업 줄의 일 (상태 줄에서도 멈춰요)
// 분위기 참고 그림도 그 그림을 쓰는 곳이에요: 보관함에서 뺄 때 세어 알려 주고, '안 쓰는 그림 정리'에서도 남겨요
useOutside(set => ({ vibe: F.vibe && set.has(F.vibe.id) ? 1 : 0 }), () => (F.vibe ? [F.vibe.id] : [])); pinRefs(() => (F.vibe ? `"${F.vibe.id}"` : ''));
const recent = [];   // 방금 만든 그림 { id(보관함 그림), seed } (이번에 켠 동안, 새것이 앞)
naiNow.ping = () => emit();   // 쓴 Anlas를 확인하면 패널을 다시 그려요

const b64 = async blob => { const u = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const pngOf = c => new Promise(r => c.toBlob(r, 'image/png'));
function scaled(src, w, h) { const t = document.createElement('canvas'); t.width = w; t.height = h; const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, h); return t; }
// NovelAI 인페인트 가림막: 그림과 같은 크기, 8칸 단위로 흰색(다시 그릴 곳)·검정
function naiMask(w, h, r) {   // r = 그림판에서 잘라 볼 자리 { x, y, w, h } (없으면 전체)
  r = r || { x: 0, y: 0, w: sel.w, h: sel.h };
  const s = document.createElement('canvas'); s.width = Math.round(w / 8); s.height = Math.round(h / 8); const g = s.getContext('2d', { willReadFrequently: true }); g.drawImage(sel.cv, r.x, r.y, r.w, r.h, 0, 0, s.width, s.height);
  const id = g.getImageData(0, 0, s.width, s.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const on = d[i + 3] > 20 ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = on; d[i + 3] = 255; }
  g.putImageData(id, 0, 0);
  const t = document.createElement('canvas'); t.width = w; t.height = h; const tg = t.getContext('2d'); tg.imageSmoothingEnabled = false; tg.drawImage(s, 0, 0, w, h);
  return t;
}
// 고른 곳 둘레만 잘라 보낼 자리: 고른 곳보다 넉넉하게(주변을 보고 어울리게 그리도록), 그림판 안에서
function cropFor(c) {
  const b = selBounds(); if (!b) return { x: 0, y: 0, w: c.w, h: c.h };
  const pad = Math.max(96, Math.round(Math.max(b.w, b.h) * 0.6)), x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad), x1 = Math.min(c.w, b.x + b.w + pad), y1 = Math.min(c.h, b.y + b.h + pad);
  return (x1 - x) * (y1 - y) > c.w * c.h * 0.7 ? { x: 0, y: 0, w: c.w, h: c.h } : { x, y, w: x1 - x, h: y1 - y };
}
function cropOf(src, r) { const t = document.createElement('canvas'); t.width = r.w; t.height = r.h; t.getContext('2d').drawImage(src, -r.x, -r.y); return t; }
const sizeOf = () => (F.size === 'c' && F.custom ? F.custom : NAI_SIZES[F.size] || NAI_SIZES[0]);
const opts = () => { const [w, h] = sizeOf(); return { model: F.model, prompt: F.prompt, negative: F.negative, chars: F.chars, charPos: F.charPos || [], charUc: F.charUc || '', width: w, height: h, steps: +F.steps, scale: +F.scale, sampler: F.sampler, seed: +F.seed || 0, quality: F.quality, uc: F.uc, cfgRescale: +F.cfgRescale, variety: F.variety, n: +F.n || 1 }; };
// 드는 Anlas 어림 글: 구독을 모르면 둘 다 알려요
function costText(w, hh, n, strength = 1) {
  const a = naiCost(w, hh, +F.steps, n, strength, false), o = naiCost(w, hh, +F.steps, n, strength, true);
  if (naiNow.opus === true) return o ? `약 ${o} Anlas` : 'Opus 구독이라 무료';
  if (naiNow.opus === false || a === o) return `약 ${a} Anlas`;
  return `약 ${a} Anlas (Opus 구독이면 ${o ? '약 ' + o : '무료'})`;
}
const nameOf = m => m.name.replace(/\.[a-z0-9]+$/i, '');
const openNew = m => { addLayer(newCanvas(nameOf(m), m.w, m.h), m); };
// 방금 만든 그림 하나로 하는 일 (패널 아래 줄에서 눌러요)
function recentMenu(r, e) {
  const m = state.project.media.find(x => x.id === r.id); if (!m) return;
  showMenu([{ head: `${nameOf(m)} · 씨앗 ${r.seed}` },
    { label: '새 그림판으로 열기', run: () => { openNew(m); commit('새 그림판으로 열기'); } },
    { label: '지금 그림판에 레이어로 올리기', disabled: !canvasOf(), run: () => { addLayer(canvasOf(), m); commit('레이어로 올리기'); } },
    '-',
    { label: `이 씨앗으로 고정 (${r.seed})`, checked: +F.seed === r.seed, run: () => { F.seed = r.seed; keep(); emit(); toast(`씨앗을 ${r.seed}로 고정했어요. 프롬프트를 조금씩 바꿔 가며 같은 구도로 뽑을 수 있어요.`); } },
    { label: '씨앗 복사', run: () => copyText(String(r.seed), '씨앗을 복사했어요.') },
    { label: '그림 정보 보기…', run: () => run('nai.info', r.id) },
    { label: '목록에서 빼기', run: () => { recent.splice(recent.indexOf(r), 1); emit(); } },
  ], e.clientX, e.clientY);
}
export const copyText = (t, ok = '복사했어요.') => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject(new Error('no clipboard'))).then(() => toast(ok), () => toast('복사하지 못했어요. 글을 직접 골라 복사해 주세요.', 'err'));
// NovelAI 패널을 앞으로 (없으면 지금 배치에 붙여요)
export function showNaiPanel() { const t = document.querySelector('.zone-tab[data-panel="nai"]'); if (t) t.click(); else run('panel.nai'); }
// 그림에 든 NAI 정보로 패널 칸을 채워요. seed: 씨앗도 같게 (아니면 새로 뽑아요)
export function fillFrom(I, seed) {
  const { set, notes } = naiFields(I, F);
  Object.assign(F, set, { seed: seed && I.seed ? I.seed : 0 }); if (set.charUc) F.more = true;   // 인물별 빼고 싶은 것은 자세한 설정 안에 있어요
  keep(); emit(); showNaiPanel();
  const n = set.chars ? set.chars.split('\n').length : 0, got = ['프롬프트', (set.negative || set.uc !== 'none') && '빼고 싶은 것', n && `인물 ${n}명`, set.size != null && '크기', set.steps && '스텝·따르는 정도', seed && I.seed && `씨앗 ${I.seed}`].filter(Boolean);
  toast(`그림의 NAI 정보로 채웠어요: ${got.join(', ')}.${seed && I.seed ? '' : ' 씨앗은 새로 뽑아요.'}${notes.length ? ' ' + notes.join('. ') + '.' : ''}`);
}
// 보관함 그림의 NAI 정보 (같은 파일은 한 번만 읽어요). 글자 칸 없이 투명도에만 숨은 정보가 있던 그림도 'NAI 정보 있음'으로 표시해서, 저장할 때 지울 수 있게 해요
export async function mediaInfo(m) {
  const b = await mediaBlob(m.id), I = b ? await naiMeta(b, m.id + ':' + b.size) : null;
  if (I && !m.meta) patchMedia(m.id, { meta: true });   // 되돌리기 기록에도 함께 (되돌려도 표시가 사라지지 않게)
  return I;
}
// 정보를 읽을 그림: 고른 레이어 먼저, 없거나 정보가 없으면 그림판의 다른 그림(아래 바탕부터). → { m, I } (정보가 없으면 I = null)
export async function pictureInfo(mediaId) {
  if (mediaId) { const m = state.project.media.find(x => x.id === mediaId); return m ? { m, I: await mediaInfo(m) } : null; }
  const c = canvasOf(); if (!c) return null;
  const l = layerOf(), ids = [...new Set([l && l.mediaId, ...c.layers.map(x => x.mediaId)].filter(Boolean))], ms = ids.map(id => state.project.media.find(x => x.id === id)).filter(Boolean);
  for (const m of ms) { const I = await mediaInfo(m); if (I) return { m, I }; }
  return ms.length ? { m: ms[0], I: null } : null;
}
export const NO_INFO = '이 그림에는 NAI 정보가 없어요. NovelAI에서 받은 PNG 원본이 아니거나, 정보를 지운 그림이에요.';
async function fillFromPicture() {
  const r = await pictureInfo(); if (!r) { toast('그림판에 그림이 없어요. 보관함 그림을 우클릭해서 채울 수도 있어요.', 'err'); return; }
  if (!r.I) { toast(NO_INFO, 'err'); return; }
  fillFrom(r.I, !!settings.get('naiFillSeed'));
}

// NovelAI로 그리기. 상태 줄의 AI 칸과 AI 작업 패널에도 보이고 거기서도 멈춰요. 그리는 동안 이 작업의 되돌리기는 쉬어요.
// 다른 작업으로 바꿔도 돼요: Anlas를 이미 쓴 그림이라 버리지 않고, 시작한 작업에 넣어요 (그림판은 id로 다시 찾고, 그 작업이 닫혀 있으면 그 작업의 보관함 NovelAI 폴더에)
const TITLE = { new: 'NovelAI 그림 만들기', redo: 'NovelAI 전체 다시 그리기', fill: 'NovelAI 고른 곳 다시 그리기' };
async function go(kind) {
  if (job.on) { toast('NovelAI가 벌써 그리는 중이에요. 다 그린 뒤에 해 주세요.'); return; }   // AI 작업 패널의 '다시 하기'를 눌렀을 때 아무 일 없이 사라지지 않게
  if (!settings.get('adult')) { toast('성인 확인을 마친 뒤에 쓸 수 있어요.', 'err'); return run('app.settings'); }
  if (!settings.get('naiToken').trim()) { toast('NovelAI 토큰이 없어요. 설정 > AI와 API에 넣어 주세요.', 'err'); return run('app.settings'); }
  if (!F.prompt.trim()) { toast('무엇을 그릴지 프롬프트를 적어 주세요.', 'err'); return; }
  const c = canvasOf(), cid = c && c.id, o = opts(); if (kind !== 'new' && !c) { toast('다시 그릴 그림판이 없어요. 그림판을 연 뒤에 해 주세요.', 'err'); return; }   // AI 작업 패널의 '다시 하기'로 왔을 때
  const drawing = kind === 'new' && o.n > 1 ? `NovelAI가 그림 ${o.n}장을 그리는 중이에요.` : 'NovelAI가 그리는 중이에요.', title = kind === 'new' && o.n > 1 ? `NovelAI 그림 ${o.n}장 만들기` : TITLE[kind];
  Object.assign(job, { on: true, j: null, text: drawing, pid: state.project.id, pname: state.project.name, told: false }); emit();
  const free = hold({ keep: true, title });   // 이 작업의 되돌리기만 쉬어요 (되돌리면 결과가 사라진 그림판에 들어가요). 작업 바꾸기는 막지 않아요
  try {
    await runJob(title, async (j, say) => {
      j.keep = true; job.j = j; say('NovelAI에 보내는 중', 0.03);
      let src = null, fit = null, R = null, mask = null;
      if (kind !== 'new') {
        const flat = await flatten(c); R = kind === 'fill' ? cropFor(c) : { x: 0, y: 0, w: c.w, h: c.h };
        // 작은 자리는 키워서 보내요(최대 2배). 그래야 NovelAI가 세밀하게 그려요
        const up = Math.min(2, Math.sqrt(1024 * 1024 / (R.w * R.h))); fit = up > 1 ? fitSize(R.w * up, R.h * up) : fitSize(R.w, R.h); o.width = fit.w; o.height = fit.h;
        src = { image: await b64(await pngOf(scaled(cropOf(flat, R), fit.w, fit.h))), strength: kind === 'fill' ? +F.inStrength : +F.strength, noise: +F.noise };
        if (kind === 'fill') { src.mask = await b64(await pngOf(naiMask(fit.w, fit.h, R))); mask = naiMask(R.w, R.h, R); }   // 결과에 쓸 가림막도 지금 떠 둬요 (그리는 사이 고른 곳을 바꿔도 보낸 곳 그대로)
      }
      if (F.vibe && state.project.media.some(m => m.id === F.vibe.id) && !o.model.startsWith('nai-diffusion-5-')) {
        job.text = '분위기 참고 그림을 읽는 중이에요.'; say('분위기 참고 그림을 읽는 중', 0.05);
        const vb = await ensureBitmap(F.vibe.id), k = Math.min(1, 1024 / Math.max(vb.width, vb.height));
        o.vibes = [{ data: await naiVibe(F.vibe.id, await b64(await pngOf(scaled(vb, Math.round(vb.width * k), Math.round(vb.height * k)))), o.model, +F.vibe.info, j.signal), strength: +F.vibe.strength }];
        job.text = drawing; emit();
      }
      // NovelAI는 진행을 알려 주지 않아서 걸리는 시간으로 막대를 조금씩 채워요
      say('NovelAI가 그리는 중', 0.08); const tick = setInterval(() => say(null, j.p + (0.9 - j.p) * 0.06), 500);
      let got; try { got = await naiGenerate(o, src, j.signal); } finally { clearInterval(tick); }
      say('받은 그림을 넣는 중', 0.95);
      await deliver(kind, got, { cid, R, fit, mask, stopped: () => j.stop });
      job.last = got.blobs.length > 1 ? `씨앗 ${got.seeds.join(', ')}` : `씨앗 ${got.seed}`;
    }, { hold: false, ai: false, key: 'nai:' + kind, retry: () => go(kind), errText: e => (e && e.message) || 'NovelAI 요청이 실패했어요.' });
  } catch (e) { toast(e.message || 'NovelAI 요청이 실패했어요.', 'err'); }
  finally { free(); Object.assign(job, { on: false, j: null, text: '' }); emit(); }
}
// 받은 그림 넣기: 시작한 작업이 열려 있으면 그림판을 id로 다시 찾아 넣고(지웠으면 보관함에만), 닫혀 있으면 그 작업의 보관함 NovelAI 폴더에 넣어요.
// 작업 바꾸기와 겹치지 않게 store가 차례를 지켜 줘요. 멈추기를 누르기 전에 이미 받은 그림도 Anlas를 쓴 것이라 보관함에 남겨요
function deliver(kind, { blob, blobs, seed, seeds }, { cid, R, fit, mask, stopped }) {
  const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, ''), many = blobs.length > 1;
  const files = kind === 'new' ? blobs.map((b, i) => new File([b], `nai ${stamp} ${seeds[i]}.png`, { type: 'image/png' })) : [new File([blob], `nai ${stamp} ${seed} ${kind === 'redo' ? '다시 그림' : '다시 그린 곳'}.png`, { type: 'image/png' })];
  const got = many ? `받은 그림 ${files.length}장` : '받은 그림';
  return withProject(job.pid, async here => {
    if (!here) {
      const r = await addMediaClosed(job.pid, files, 'NovelAI', { meta: true }, many ? `NovelAI 그림 ${files.length}장 받기` : 'NovelAI 그림 받기');
      if (r) { if (kind === 'new') { recent.unshift(...r.ms.map((m, i) => ({ id: m.id, seed: seeds[i] }))); recent.splice(12); } toast(`그리는 사이 다른 작업으로 바꿔서, ${got}은 '${r.name}' 작업의 보관함 NovelAI 폴더에 넣었어요.` + (kind === 'new' ? " 그 작업을 열면 패널의 '방금 만든 그림'에도 있어요." : '')); return; }
      toast(`그리는 사이 '${job.pname}' 작업이 지워져서, ${got}은 지금 작업의 보관함 NovelAI 폴더에 넣었어요.`);
    }
    const cc = here && !stopped() && cid ? state.project.canvases.find(x => x.id === cid) || null : null;   // 시작할 때의 그림판 (되돌리기·다시 열기로 새것이 됐어도 같은 id로)
    const toBin = async () => { const folder = ensureFolder('NovelAI'), ms = []; for (const f of files) ms.push(await addMedia(f, folder, { meta: true })); if (kind === 'new') { recent.unshift(...ms.map((m, i) => ({ id: m.id, seed: seeds[i] }))); recent.splice(12); } return ms; };
    if (!here || stopped() || (kind !== 'new' && !cc)) {
      const ms = await toBin(); commit(many ? `NovelAI 그림 ${ms.length}장 받기` : 'NovelAI 그림 받기');
      if (here) toast(stopped() ? `멈추기 전에 이미 그림이 와서, ${got}은 보관함의 NovelAI 폴더에 넣어 뒀어요.` : '그리는 사이 그림판이 없어져서, 받은 그림은 보관함의 NovelAI 폴더에만 넣어 뒀어요.');
      return;
    }
    if (kind === 'new') {
      // 새 그림은 고치던 그림판에 쌓지 않고 따로 열어요 (넣을 곳은 패널에서 골라요). 모두 보관함 NovelAI 폴더와 '방금 만든 그림' 줄에도 남아요
      const ms = await toBin(), where = F.place || 'new', room = settings.get('room');
      if (where === 'bin') { commit(many ? `NovelAI 그림 ${ms.length}장 받기` : 'NovelAI 그림 받기'); toast(`보관함의 NovelAI 폴더와 패널의 '방금 만든 그림'에 넣었어요. 눌러서 열거나 레이어로 올려요.`); }
      else if (where === 'layer' && cid && !cc) { commit('NovelAI 그림 받기'); toast('그리는 사이 그림판이 없어져서, 만든 그림은 보관함의 NovelAI 폴더와 패널의 방금 만든 그림에만 넣었어요.'); }
      else if (where === 'layer') { const s0 = state.project.sel, cv = cc || newCanvas(nameOf(ms[0]), ms[0].w, ms[0].h); ms.forEach(m => addLayer(cv, m)); onto(cv, s0); commit(many ? `NovelAI로 그림 ${ms.length}장 만들기` : 'NovelAI로 그림 만들기'); }
      else { ms.forEach(openNew); commit(many ? `NovelAI로 그림 ${ms.length}장 만들기` : 'NovelAI로 그림 만들기'); if (many) toast(`그림 ${ms.length}장을 새 그림판으로 열었어요. 위쪽 탭으로 넘겨 봐요.`); }
      if (where !== 'bin' && room !== 'image' && room !== 'character') toast('이미지 작업실의 새 그림판에 열었어요. 보관함의 NovelAI 폴더에도 있어요.');
      return;
    }
    const s0 = state.project.sel;
    if (kind === 'redo') { const [m] = await toBin(), l = addLayer(cc, m); Object.assign(l, { x: 0, y: 0, scale: R.w / fit.w, name: '다시 그림' }); onto(cc, s0); commit('NovelAI로 다시 그리기'); return; }   // 다시 그린 그림은 보관함 NovelAI 폴더에도 남아요
    // 결과에서 고른 곳(가장자리는 부드럽게)만 남겨 레이어로 올려요. 나머지는 원래 그림 그대로예요
    const blur = Math.max(2, Math.round(Math.max(R.w, R.h) / 300));
    const m = document.createElement('canvas'); m.width = R.w; m.height = R.h; const mg = m.getContext('2d', { willReadFrequently: true });
    mg.filter = `blur(${blur}px)`; mg.drawImage(mask, 0, 0); mg.filter = 'none';
    const md = mg.getImageData(0, 0, R.w, R.h), d = md.data; for (let i = 0; i < d.length; i += 4) d[i + 3] = d[i];   // 밝기를 투명도로
    mg.putImageData(md, 0, 0);
    const bmp = await createImageBitmap(blob), t = document.createElement('canvas'); t.width = R.w; t.height = R.h; const g = t.getContext('2d');
    g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, R.w, R.h); bmp.close();
    g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0);
    await layerFromBlob(cc, await pngOf(t), '다시 그린 곳', { x: R.x, y: R.y, hidden: true }); onto(cc, s0); commit('NovelAI로 고른 곳 다시 그리기');
  });
}
// 결과를 올린 그림판이 지금 보는 그림판이 아니면(그리는 사이 다른 탭으로 갔으면) 보던 레이어 고르기를 그대로 두고 알려요
function onto(cv, s0) { if (state.project.activeCanvas === cv.id) return; state.project.sel = s0; toast(`'${cv.name}' 그림판에 결과를 올렸어요. 위쪽 탭에서 그 그림판을 열어 봐요.`); }
// 그리는 사이 다른 작업으로 바꾸면 한 번 알려요: 결과는 시작한 작업으로 가요
onChange(() => { if (job.on && !job.told && state.project.id !== job.pid) { job.told = true; toast(`NovelAI는 계속 그려요. 다 그린 그림은 '${job.pname}' 작업에 넣어요 (그 작업이 닫혀 있으면 그 작업의 보관함 NovelAI 폴더에).`); } });

// 그림과 가림막(흰 곳 = 다시 그릴 곳)을 받아 NovelAI 인페인트 결과를 그림 크기 캔버스로 돌려줘요. 캐릭터 작업실이 써요
// 패널의 '고른 곳만 다시 그리기'처럼 메울 자리 둘레만 잘라 보내고, 작은 자리는 2배까지 키워 보내서 큰 그림에서도 또렷해요. signal로 멈춰요
export async function infillCanvas(pic, maskCanvas, prompt, signal) {
  const W = pic.width, H = pic.height, mc = document.createElement('canvas'); mc.width = W; mc.height = H; const mg0 = mc.getContext('2d', { willReadFrequently: true }); mg0.drawImage(maskCanvas, 0, 0, W, H);
  const md = mg0.getImageData(0, 0, W, H).data; let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (md[i] > 24 && md[i + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  let R = { x: 0, y: 0, w: W, h: H };
  if (x1 >= 0) { const pad = Math.max(96, Math.round(Math.max(x1 - x0, y1 - y0) * 0.6)), a = Math.max(0, x0 - pad), b = Math.max(0, y0 - pad), r = Math.min(W, x1 + 1 + pad), t = Math.min(H, y1 + 1 + pad); if ((r - a) * (t - b) <= W * H * 0.7) R = { x: a, y: b, w: r - a, h: t - b }; }
  const up = Math.min(2, Math.sqrt(1024 * 1024 / (R.w * R.h))), fit = up > 1 ? fitSize(R.w * up, R.h * up) : fitSize(R.w, R.h), o = { ...opts(), prompt, width: fit.w, height: fit.h };
  const s = scaled(cropOf(mc, R), fit.w / 8, fit.h / 8), g = s.getContext('2d', { willReadFrequently: true }), id = g.getImageData(0, 0, s.width, s.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const on = d[i] > 24 && d[i + 3] > 24 ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = on; d[i + 3] = 255; }
  g.putImageData(id, 0, 0);
  const m = document.createElement('canvas'); m.width = fit.w; m.height = fit.h; const mg = m.getContext('2d'); mg.imageSmoothingEnabled = false; mg.drawImage(s, 0, 0, fit.w, fit.h);
  const { blob } = await naiGenerate(o, { image: await b64(await pngOf(scaled(cropOf(pic, R), fit.w, fit.h))), mask: await b64(await pngOf(m)), strength: 1 }, signal);
  const bmp = await createImageBitmap(blob), out = document.createElement('canvas'); out.width = W; out.height = H; const og = out.getContext('2d'); og.imageSmoothingQuality = 'high';
  og.drawImage(pic, 0, 0); og.drawImage(bmp, R.x, R.y, R.w, R.h); bmp.close();
  return out;
}
export const naiPrompt = () => F.prompt;
aiHooks.infillCanvas = infillCanvas;

export const naiPanel = {
  title: 'NovelAI',
  render(el) {
    const c = canvasOf(), ready = settings.get('adult') && settings.get('naiToken').trim();
    const bind = (k, num) => ({ value: F[k], oninput: e => { F[k] = num ? +e.target.value : e.target.value; keep(); if (k === 'steps') bits(); } });
    // 고르는 칸을 바꾸면 Anlas 어림과 단추 글을 그 자리에서 고쳐요 (칸을 붙잡은 동안에는 패널을 다시 그리지 않아서)
    const goText = () => (+F.n > 1 ? `그림 ${+F.n}장 만들기` : '그림 만들기'), costLine = () => { const [w, hh] = sizeOf(); return `${w} × ${hh}, ${+F.steps}스텝: ${costText(w, hh, +F.n || 1)}`; };
    const bits = () => { const a = el.querySelector('.nai-cost'), b = el.querySelector('.nai-go'); if (a) a.textContent = costLine(); if (b) b.textContent = goText(); };
    const pick = (label, k, list) => h('label.field', null, h('span.field-name', null, label), h('select.text', { 'aria-label': label, onchange: e => { F[k] = isNaN(+e.target.value) || k !== 'size' ? e.target.value : +e.target.value; keep(); bits(); emit(); } }, list.map(([v, t]) => h('option', { value: v, selected: String(F[k]) === String(v) }, t))));
    const numf = (label, k, min, max, step) => h('label.field', null, h('span.field-name', null, label), h('input.num', { type: 'number', min, max, step, 'aria-label': label, ...bind(k, true) }));
    const fit = c ? fitSize(c.w, c.h) : null, token = settings.get('naiToken').trim(), shots = recent.filter(r => state.project.media.some(m => m.id === r.id));
    if (ready && !naiNow.at && job.asked !== token) { job.asked = token; naiAccount().then(() => emit(), () => {}); }   // 구독을 알아야 Anlas를 어림해요 (한 번만)
    // NAIS3 같은 다른 프로그램과 잇기: 토큰이 없어도 쓸 수 있어요
    const K = linkState();
    el.append(h('div.link-box', null, h('h3.sec', null, 'NAIS3와 잇기'),
      h('p.panel-note', null, K.on ? `'${K.name}' 폴더를 지켜보는 중이에요. 새 그림 ${K.got}장을 가져왔어요. 상태 줄에서도 켜고 꺼요.` : K.resume ? `지난번에 '${K.name}' 폴더를 지켜보던 채로 닫았어요. 한 번 눌러 이어서 지켜봐요.` : 'NAIS3에서 뽑은 그림이 저절로 보관함에 들어오게 할 수 있어요. NAIS3 설정의 메인 저장 폴더를 골라 주세요.'),
      h('div.btn-row', null, K.on ? h('button.btn.small', { onclick: () => stopWatch() }, '지켜보기 멈추기') : h('button.btn.small.primary', { disabled: !K.can, onclick: () => (K.resume ? resumeClick() : startWatch(!K.name)) }, K.resume ? '이어서 지켜보기' : K.name ? `'${K.name}' 지켜보기` : '저장 폴더 고르고 지켜보기'), K.name && !K.on ? h('button.btn.small', { onclick: () => startWatch(true) }, '다른 폴더') : null),
      h('label.field', null, h('span.field-name', null, '넣을 폴더'), h('select.text', { 'aria-label': '가져온 그림을 넣을 폴더', onchange: e => settings.set('linkInto', e.target.value) }, [['one', `'${settings.get('linkFolder') || 'NAIS3에서 온 그림'}' 한 곳에`], ['date', '그 안에 날짜별 폴더로']].map(([v, t]) => h('option', { value: v, selected: (settings.get('linkInto') || 'one') === v }, t)))),
      h('label.check', null, h('input', { type: 'checkbox', checked: !!settings.get('linkToCanvas'), onchange: e => settings.set('linkToCanvas', e.target.checked) }), '가져온 그림을 지금 작업실에 바로 놓기 (이미지는 레이어로, 컷은 고른 컷에)'),
      h('div.btn-row', null, h('button.btn.small', { disabled: !c || !K.can, title: '고른 레이어(없으면 그림판 전체)를 PNG로 저장해요. 그 파일을 NAIS3의 인페인트·디렉터·메타데이터 칸에 끌어다 놓으면 돼요.', onclick: () => sendOut(!K.out) }, K.out ? `'${K.out}' 폴더로 보내기` : '지금 그림을 NAIS3로 보내기'), K.out ? h('button.btn.small', { onclick: () => sendOut(true) }, '다른 폴더') : null),
      !K.can ? h('p.panel-note', null, '이 브라우저는 폴더 잇기를 지원하지 않아요. 설치판이나 크롬·엣지에서 써 주세요.') : null));
    if (!ready) el.append(h('p.empty', null, settings.get('adult') ? 'NovelAI 토큰을 넣으면 편집기 안에서 바로 그림을 만들고 고칠 수 있어요.' : '성인 확인을 마치고 NovelAI 토큰을 넣으면 쓸 수 있어요.'), h('button.btn', { onclick: () => run('app.settings') }, '설정 열기'));
    el.append(...[
      h('div.btn-row', null, h('button.btn.small', { disabled: !c, title: '고른 레이어(정보가 없으면 그림판의 다른 그림)에 든 NAI 정보로 프롬프트, 빼고 싶은 것, 인물별 설명, 크기, 스텝을 채워요. 보관함 그림은 우클릭 > NovelAI 패널에 채우기로 해요.', onclick: fillFromPicture }, '그림의 NAI 정보 불러오기'), h('button.btn.small', { disabled: !c, title: '그림을 만든 프롬프트와 설정을 보고 복사해요', onclick: () => run('nai.info') }, '정보 보기')),
      h('label.stack', null, h('span.field-name', null, '프롬프트'), h('textarea.text.area', { rows: 5, placeholder: '1boy, solo, looking at viewer, …', 'aria-label': '프롬프트', ...bind('prompt') })),
      h('label.stack', null, h('span.field-name', null, '인물별 설명 (한 줄에 한 명)'), h('textarea.text.area', { rows: 2, 'aria-label': '인물별 설명', placeholder: '여러 명을 그릴 때만 적어요. 예: girl, long hair, red dress', ...bind('chars'), onchange: () => emit() })),
      ...F.chars.split('\n').map((t, i) => [t.trim(), i]).filter(x => x[0]).slice(0, 6).map(([t, i], n) => h('label.field', null, h('span.field-name', { title: t }, `${n + 1}번째 인물 자리`), h('select.text', { 'aria-label': `${n + 1}번째 인물 자리`, onchange: e => { F.charPos = F.charPos || []; F.charPos[i] = e.target.value; keep(); } }, [['', '알아서'], ...Object.entries(NAI_SPOTS).map(([k, v]) => [k, v[0]])].map(([v, tt]) => h('option', { value: v, selected: ((F.charPos || [])[i] || '') === v }, tt))))),
      h('label.stack', null, h('span.field-name', null, '빼고 싶은 것'), h('textarea.text.area', { rows: 2, 'aria-label': '빼고 싶은 것', ...bind('negative') })),
      pick('모델', 'model', NAI_MODELS),
      pick('크기', 'size', [...NAI_SIZES.map(([w, hh, t], i) => [i, `${t} ${w} × ${hh}`]), ...(F.custom ? [['c', `그림 크기 그대로 ${F.custom[0]} × ${F.custom[1]}`]] : [])]),
      pick('넣을 곳', 'place', [['new', '새 그림판(탭)으로 열기'], ['layer', '지금 그림판에 레이어로'], ['bin', '보관함에만 (아래에서 골라 쓰기)']]),
      pick('장수', 'n', [1, 2, 3, 4].map(n => [n, `한 번에 ${n}장`])),
      h('div.btn-row.wide', null,
        h('button.btn.primary.nai-go', { disabled: job.on, onclick: () => go('new') }, goText()),
        job.on && h('button.btn', { onclick: () => job.j && stopJob(job.j) }, '멈추기')),
      h('p.panel-note.nai-cost', { title: '크기·스텝·장수로 어림한 값이에요. 실제로 드는 양은 NovelAI가 정해요.' }, costLine()),
      +F.seed > 0 && h('p.panel-note', null, `씨앗을 ${F.seed}로 고정했어요. 같은 구도로 뽑혀요. `, h('button.link', { onclick: () => { F.seed = 0; keep(); emit(); } }, '고정 풀기')),
      job.on && h('p.nai-busy', { role: 'status' }, job.text + (state.project.id !== job.pid ? ` 다 그려지면 '${job.pname}' 작업에 넣어요.` : '')),
      shots.length && h('h3.sec', null, '방금 만든 그림'),
      shots.length && h('div.nai-shots', { style: 'display:flex;flex-wrap:wrap;gap:6px' }, shots.map(r => h('button.nai-shot', { style: 'width:54px;height:54px;padding:0;border:1px solid var(--line);border-radius:6px;overflow:hidden;background:var(--well);cursor:pointer', title: `씨앗 ${r.seed}. 눌러서 새 그림판으로 열기, 레이어로 올리기, 씨앗 고정`, 'aria-label': `방금 만든 그림 (씨앗 ${r.seed})`, onclick: e => recentMenu(r, e) }, h('img', { src: state.thumbs.get(r.id) || '', alt: '', style: 'width:100%;height:100%;object-fit:cover;display:block' })))),
      h('h3.sec', null, '지금 그림판으로'),
      !c ? h('p.panel-note', null, '그림판을 열면 그 그림을 바탕으로 다시 그리거나, 고른 곳만 다시 그릴 수 있어요.') : h('p.panel-note', null, `전체 다시 그리기는 그림판(${c.w} × ${c.h})을 ${fit.w} × ${fit.h}로 맞춰 보내요(${costText(fit.w, fit.h, 1, F.strength)}). 고른 곳만 다시 그리기는 그 둘레만 잘라 크게 보내서 더 세밀하게 그려요.`),
      h('label.field', null, h('span.field-name', null, '바꾸는 정도'), h('input.range', { type: 'range', min: 0.05, max: 0.99, step: 0.01, 'aria-label': '바꾸는 정도', value: F.strength, oninput: e => { F.strength = +e.target.value; keep(); e.target.nextSibling.textContent = Math.round(F.strength * 100) + '%'; } }), h('span.field-unit', null, Math.round(F.strength * 100) + '%')),
      h('div.btn-row.wide', null,
        h('button.btn', { disabled: job.on || !c, onclick: () => go('redo') }, '전체 다시 그리기'),
        h('button.btn', { disabled: job.on || !c || !sel.any, title: sel.any ? '' : '고르는 도구로 다시 그릴 곳을 먼저 골라 주세요', onclick: () => go('fill') }, '고른 곳만 다시 그리기')),
      c && !sel.any && h('p.panel-note', null, '고른 곳만 다시 그리려면 마법 붓이나 올가미로 그 자리를 먼저 골라 주세요.'),
      h('button.link.more', { 'aria-expanded': String(F.more), onclick: () => { F.more = !F.more; keep(); emit(); } }, F.more ? '자세한 설정 접기' : '자세한 설정 펴기'),
      ...(F.more ? [
        h('div.field-row', null, numf('스텝', 'steps', 1, 50, 1), numf('따르는 정도', 'scale', 0, 10, 0.1)),
        pick('샘플러', 'sampler', NAI_SAMPLERS),
        pick('기본 제외', 'uc', NAI_UC),
        F.chars.trim() && h('label.stack', null, h('span.field-name', null, '인물별 빼고 싶은 것 (한 줄에 한 명)'), h('textarea.text.area', { rows: 2, 'aria-label': '인물별 빼고 싶은 것', placeholder: '위 인물별 설명과 같은 차례로 적어요', ...bind('charUc') })),
        h('div.field-row', null, numf('씨앗', 'seed', 0, 4294967295, 1), numf('리스케일', 'cfgRescale', 0, 1, 0.01)),
        h('label.check', null, h('input', { type: 'checkbox', checked: F.quality, onchange: e => { F.quality = e.target.checked; keep(); } }), '품질 태그 붙이기'),
        h('label.check', null, h('input', { type: 'checkbox', checked: F.variety, onchange: e => { F.variety = e.target.checked; keep(); } }), '다양하게 (Variety+)'),
        h('h3.sec', null, '분위기 참고'),
        ...(() => { const vm = F.vibe && state.project.media.find(m => m.id === F.vibe.id), l = layerOf(); return [
          h('p.panel-note', null, vm ? `'${vm.name}'의 그림체와 분위기를 따라 그려요.` : '고른 레이어의 그림체와 분위기를 따라 그리게 할 수 있어요. 참고 그림을 처음 읽을 때 Anlas가 조금 들어요.'),
          h('div.btn-row', null, h('button.btn.small', { disabled: !l, onclick: () => { F.vibe = { id: l.mediaId, strength: 0.6, info: 1, ...(F.vibe ? { strength: F.vibe.strength, info: F.vibe.info } : {}) }; keep(); emit(); } }, vm ? '고른 레이어로 바꾸기' : '고른 레이어를 참고 그림으로'), vm && h('button.btn.small', { onclick: () => { F.vibe = null; keep(); emit(); } }, '참고 끄기')),
          vm && h('label.field', null, h('span.field-name', null, '따르는 세기'), h('input.range', { type: 'range', min: 0, max: 1, step: 0.05, value: F.vibe.strength, 'aria-label': '따르는 세기', oninput: e => { F.vibe.strength = +e.target.value; keep(); } })),
          vm && h('label.field', null, h('span.field-name', null, '가져올 정보'), h('input.range', { type: 'range', min: 0.1, max: 1, step: 0.05, value: F.vibe.info, 'aria-label': '가져올 정보', oninput: e => { F.vibe.info = +e.target.value; keep(); } })),
          vm && F.model.startsWith('nai-diffusion-5-') && h('p.panel-note', null, 'V5 모델은 분위기 참고를 받지 않아요. V4.5나 V4를 골라 주세요.'),
        ]; })(),
        h('p.panel-note', null, '씨앗이 0이면 매번 새로 뽑아요. 고른 곳만 다시 그릴 때는 모델의 인페인트판을 알아서 써요.'),
      ] : []),
      (job.last || naiNow.anlas != null) && h('p.panel-note', null, [job.last, job.last && naiNow.spent != null ? `쓴 Anlas ${naiNow.spent.toLocaleString('ko-KR')}` : '', naiNow.anlas != null ? `남은 Anlas ${naiNow.anlas.toLocaleString('ko-KR')}` : ''].filter(Boolean).join(', ')),
    ].filter(Boolean));
  },
};
