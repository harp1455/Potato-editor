// 8.x '캐릭터 움직이기'를 2.0에 이어 붙이는 곳. rig.js가 바깥에서 가져다 쓰던 것들을 2.0 것으로 내줘요.
import { makeRig } from './rig.gen.js';
import { makeAi2 } from './ai2.gen.js';
import { idb as store } from '../core/store.js';
import { aiLoad, aiCall, samState, aiDevice, charMask, samIds, aiErrText, fileIdOf, modelSource, samBig } from '../core/ai.js';
import { missingFiles, idsOfPack, MAN } from '../core/packs.js';
import { saveFiles } from '../core/files.js';
import { ensureModels } from '../ui/aitools.js';
import { toast as say } from '../ui/overlay.js';
import { baseKey } from '../core/cmd.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const root = () => { let r = $('#modalRoot'); if (!r) { r = document.createElement('div'); r.id = 'modalRoot'; document.body.append(r); } return r; };
const closeModal = () => { root().innerHTML = ''; };
function modal(html, opts = {}) {
  closeModal();
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  root().appendChild(bg);
  bg.addEventListener('pointerdown', e => { if (e.target === bg && !bg.firstElementChild.classList.contains('rg-modal')) closeModal(); });
  const m = bg.firstElementChild; $$('[data-close]', m).forEach(b => b.addEventListener('click', closeModal));
  return m;
}
function czProgress(title) {
  const tk = { stop: false };
  const m = modal(`<h2>${esc(title)}</h2><p class="sub" id="czPMsg">준비하는 중…</p><div class="czbar"><i id="czPBar"></i></div><p class="muted small" id="czPDev">처음 한 번은 모델을 푸느라 조금 더 걸려요.</p><div class="foot"><button class="btn" id="czPStop">멈추기</button></div>`);
  $('#czPStop', m).addEventListener('click', () => { tk.stop = true; closeModal(); });
  tk.set = (msg, f) => { if (!m.isConnected) { tk.stop = true; return; } if (msg) $('#czPMsg', m).textContent = msg; if (f !== undefined) $('#czPBar', m).style.width = Math.round(clamp(f, 0, 1) * 100) + '%'; const d = aiDevice(); if (d) $('#czPDev', m).textContent = d + '로 처리하고 있어요.'; };
  tk.done = () => { if (m.isConnected) closeModal(); };
  return tk;
}
// 오류 문구는 AI 도구 전체가 같은 말을 써요 (core/ai.js aiErrText)
const czErrText = e => { const t = aiErrText(e); return /^처리하지 못했어요\./.test(t) ? `(${String((e && e.message) || e).slice(0, 80)})` : t || '멈췄어요.'; };
const PACKS = ['bg', 'erase', 'rig'];
const NEED = () => ['czWasm', ...samIds(), ...PACKS.flatMap(idsOfPack)];

let rig = null;
function load() {
  if (!rig) rig = makeRig({
    $, $$, clamp, esc, uid: () => Math.random().toString(36).slice(2, 10),
    newCanvas: (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; },
    toast: msg => say(msg), modal, closeModal,
    czLoad: aiLoad, czCall: aiCall, cz: samState, czIsApp: () => true,
    czPacksReady: () => ensureModels(NEED()),
    czPackState: async () => ({ erase: !(await missingFiles(['czM_lama'])).length }),
    czProgress, czErrText,
    idb: { get: k => store.get('blobs', 'kv:' + k), set: async (k, v) => { await store.put('blobs', 'kv:' + k, v); return true; } },
    safeName: s => String(s).replace(/[\\/:*?"<>|]/g, '_').trim() || '그림',
    saveFiles, keyBase: baseKey,   // 단축키는 한글 자판이어도 글쇠 자리로 읽어요
  });
  return rig;
}
export const openRig = from => load().rgOpen(from);
// 구멍 메우기(AI 지우개): px = RGBA, hole = 0~1(메울 곳) → { px, by: 'lama' | 'blur' }
export const fillHole = (px, hole, W, H, tk) => load().dpFill(px, hole, W, H, tk);
export const rigSaved = async key => !!(await store.get('blobs', 'kv:rig:' + key));

// ---- Training Studio(학습 데이터 만들기)에서 쓰는 것 ----
// 리깅 창 없이 '캐릭터 움직이기'와 똑같이 준비해서(같은 코드 = 나중에 견줄 때의 기준), AI가 처음 낸 값(trace)을 돌려줘요.
// → { main, trace, models }. trace = { c(작업 그림), W, H, scale, A0raw, A0, boxesRaw, kept, people[{ cz, cid, name, box, K, A, fillM, eyes }], autoParts, bodyOnly, trim }
export const trainPacksReady = () => ensureModels(NEED());
export const trainProgress = title => czProgress(title);
export async function prepareForTrain(src, W, H, tk) {
  const main = await load().rgPrepare(src, W, H, tk);
  if (!main.trace) throw new Error('AI 처음 값을 적어 두지 못했어요');
  return { main, trace: main.trace, models: modelPrints() };
}
// 붙은 캐릭터 자동 나누기 후보 (리깅 창 ② 부위 나누기의 그것과 같아요)
export const autoTwo = (rig, tk) => load().rgAutoTwo(rig, tk);
// 이 준비에 쓴 모델의 지문: 어떤 팩 파일(sha256은 팩 파일 기준)이었는지, 내 모델로 바꿔 끼웠는지
export const TRAIN_KEYS = ['isnet', 'person', 'pose', 'samE', 'samD', 'eye'];
export function modelPrints() {
  const out = {};
  for (const key of TRAIN_KEYS) {
    const file = fileIdOf(key), f = MAN.files.find(x => x.id === file);
    out[key] = { file, sha256: f ? f.sha256 : null, mine: (modelSource.about && modelSource.about(key)) || null };
  }
  return out;
}
// 견주기(tsbench.js): 캐릭터 움직이기와 똑같은 전처리로 한 모델만 돌려요. key = 'person' | 'eye', box = { x, y, w, h } → [{ x, y, w, h, s }]
export const rigYolo = (key, src, W, H, box, tk) => load().rgYolo(key, src, W, H, box, tk);
// → [[x, y, 점수] × 133]
export const rigPose = (src, W, H, box, tk) => load().rgPoseRun(src, W, H, box, tk);
export const pipelineInfo = () => ({ rgMax: 2048, personThr: 0.4, skelThr: 0.3, samBig: samBig() });

// 8.x의 AI 계산들(자동 흰칠·선화·깊이·중간 장면). 설정은 czCfg, 선화 세기는 aiLine에 넣어요
export const aiLine = { model: 'F', gain: 1 };
let ai2 = null;
export const legacyAi = () => ai2 || (ai2 = makeAi2({
  newCanvas: (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; },
  clamp, czLoad: k => (window.__poteCzFake ? Promise.resolve() : aiLoad(k)), czCall: (m, tr) => (window.__poteCzFake ? window.__poteCzFake(m) : aiCall(m, tr)), cz: samState, aiLine,   // __poteCzFake: 시험에서 모델 없이 돌려 볼 때만
  // 입체 움짤이 쓰는 것: 팩은 시작하기 전에 받아 두므로 있다고 답하고, 인물 윤곽은 2.0의 것을 써요
  czPackState: async () => ({ bg: true, erase: true, depth: true }),
  aiMask: async (src, W, H, tk) => { const m = await charMask(src, tk), c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(m, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data, a = new Uint8ClampedArray(W * H); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]; return a; },
}));
