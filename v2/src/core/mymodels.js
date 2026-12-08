// 내 모델: 직접 가르친 모델(.onnx)을 기본 모델 대신 끼워 써요. 흰칠(내 검열 모델, czlearn.js)과 캐릭터 움직이기(내 리깅 모델)가 같이 써요.
//   - 모델 자리(slot)마다 3판까지 기억해요. 지금 판(cur)을 켜고 끄기(기본 ↔ 내 모델), 이전 판으로, 판 지우기.
//   - 넣을 때 한 번 돌려 보고(빈 그림으로) 입력·출력 모양과 이름표가 기본 모델과 맞는지 봐요. 안 맞으면 넣지 않고 까닭을 우리말로.
//   - 모델팩(.potatomodel = ZIP: manifest.json + .onnx들): 모두 맞아야 한 번에 넣어요. '팩 넣기 전으로' 한 번에 되돌리기.
//   - 바꿀 때마다 AI 일꾼이 올려 둔 모델을 내려놓아요 (다음 AI 일부터 바뀐 모델로).
//   - modelSource.about(key): 학습 샘플의 '어떤 모델로 만든 값인지'(Training Studio)에 내 모델 판·지문을 적어요.
import { idb } from './store.js';
import { settings } from './settings.js';
import { aiProbe, aiReset, modelSource, jobs, samBig } from './ai.js';
import { unzipAll, makeZip } from './files.js';

// ---- 여러 묶음(흰칠·리깅)을 한 modelSource로 ----
const groups = [];
export function registerSource(g) { groups.push(g); }   // g = { mine(key) → Promise<ArrayBuffer>|null, about(key) → {}|null, label(key) → { what, where }|null }
modelSource.mine = key => { for (const g of groups) { const r = g.mine && g.mine(key); if (r) return r; } return null; };
modelSource.about = key => { for (const g of groups) { const r = g.about && g.about(key); if (r) return r; } return null; };
modelSource.label = key => { for (const g of groups) { const r = g.label && g.label(key); if (r) return r; } return null; };

// ---- 리깅 자리 ----
// kind: yolo1 = 캐릭터 움직이기의 찾기(입력 아무 이름, 첫 결과 [1,4+종류,A]), det = 사람별로 나누기의 찾기(입력 images, 결과 output0),
//       pose = DWPose 133점, isnet = 인물 윤곽, people = 인물별 나누기, samD = 윤곽 따기 디코더(실험)
export const RIG = [
  { slot: 'person', key: 'person', label: '사람 찾기 (캐릭터 움직이기)', kind: 'yolo1', names: ['person'] },
  { slot: 'eye', key: 'eye', label: '눈 찾기', kind: 'yolo1', names: ['eye'] },
  { slot: 'pose', key: 'pose', label: '관절 점 찾기 (133점)', kind: 'pose' },
  { slot: 'detP', key: 'detP', label: '사람 찾기 (사람별로 나누기)', kind: 'det', names: ['person'] },
  { slot: 'detH', key: 'detH', label: '머리 찾기', kind: 'det', names: ['head'] },
  { slot: 'detN', key: 'detN', label: '손 찾기', kind: 'det', names: ['hand'] },
  { slot: 'isnet', key: 'isnet', label: '인물 윤곽', kind: 'isnet' },
  { slot: 'people', key: 'people', label: '인물별 나누기', kind: 'people' },
  { slot: 'samD', key: 'samD', label: '윤곽 따기 디코더 (실험)', kind: 'samD', exp: true },
];
export const rigSlot = s => RIG.find(r => r.slot === s) || null;
const slotOfKey = key => RIG.find(r => r.key === key) || null;
export const KEEP = 3;   // 자리마다 기억하는 판 수
const blobKey = (slot, ver) => `mymodel:${slot}:${ver}`;
export const all = () => settings.get('myModels') || {};
const save = m => settings.set('myModels', m);
export const slotState = s => all()[s] || null;
export const curOf = s => { const x = slotState(s); return x && x.hist.find(v => v.ver === x.cur) || null; };
// 견주기 동안만: 자리마다 기본(base)·내 모델(mine)을 억지로 골라요
const force = {};
export const useMine = slot => {
  const x = slotState(slot); if (!x || !curOf(slot)) return false;
  if (slot === 'samD' && samBig()) return false;   // 큰 윤곽 모델(SAM 2.1)을 쓸 때는 디코더를 바꿔 끼우지 않아요 (모양이 달라요)
  return force[slot] ? force[slot] === 'mine' : !!x.on;
};
registerSource({
  mine: key => { const r = slotOfKey(key); if (!r || !useMine(r.slot)) return null; const v = curOf(r.slot); return idb.get('blobs', blobKey(r.slot, v.ver)).then(b => { if (!b) throw new Error(`내 리깅 모델(${r.label}) 파일이 없어요. 설정 > AI 팩 > 내 리깅 모델에서 다시 넣어 주세요.`); return b.arrayBuffer(); }); },
  about: key => { const r = slotOfKey(key); if (!r || !useMine(r.slot)) return null; const v = curOf(r.slot); return { group: 'rig', slot: r.slot, ver: v.ver, name: v.name, sha256: v.sha256, datasetHash: (v.meta && v.meta.dataset_hash) || null }; },
  label: key => { const r = slotOfKey(key); return r && useMine(r.slot) ? { what: `내 리깅 모델(${r.label})`, where: '내 리깅 모델' } : null; },
});

export const aiBusy = () => jobs.some(j => j.state === 'run' && j.ai);
export const changed = () => aiReset();   // 올려 둔 모델을 내려놓아요

// ---- 판정: 넣은 모델을 한 번 돌려 보고 자리에 맞는지 ----
// .onnx 머리의 metadata_props만 읽어요. ONNX 파일이 아니면 null
export function onnxMeta(u8) {
  let i = 0; const out = {}, dec = new TextDecoder();
  const vint = () => { let v = 0, s = 1, b; do { if (i >= u8.length) throw new Error('끝'); b = u8[i++]; v += (b & 127) * s; s *= 128; } while (b & 128); return v; };
  try {
    let seen = 0;
    while (i < u8.length) {
      const tag = vint(), f = Math.floor(tag / 8), wt = tag & 7;
      if (wt === 0) vint(); else if (wt === 1) i += 8; else if (wt === 5) i += 4;
      else if (wt === 2) {
        const n = vint(), a = i; i += n; if (i > u8.length) return null;
        if (f === 14) { let j = a, k = '', v = ''; while (j < a + n) { const t = u8[j++]; let len = 0, s = 1, b; do { b = u8[j++]; len += (b & 127) * s; s *= 128; } while (b & 128); const str = dec.decode(u8.subarray(j, j + len)); j += len; if (t === 10) k = str; else if (t === 18) v = str; } if (k) out[k] = v; }
      } else return null;
      seen |= f === 7 ? 1 : f === 8 ? 2 : 0;
    }
    return seen === 3 ? out : null;   // 그래프(7)와 opset(8)이 있어야 ONNX 모델이에요
  } catch (_) { return null; }
}
export const namesOf = s => { const out = []; for (const m of String(s || '').matchAll(/(\d+)\s*:\s*['"]([^'"]*)['"]/g)) out[+m[1]] = m[2]; return out; };
export const PROBE = [1, 3, 320, 416], ANCH = 40 * 52 + 20 * 26 + 10 * 13;   // 길쭉한 크기로: 크기가 고정된 모델이면 여기서 걸려요
const SAMD_FEEDS = { image_embeddings: { dims: [1, 256, 64, 64] }, point_coords: { dims: [1, 2, 2], data: [100, 120, 0, 0] }, point_labels: { dims: [1, 2], data: [1, -1] },
  mask_input: { dims: [1, 1, 256, 256], data: 0 }, has_mask_input: { dims: [1], data: [0] }, orig_im_size: { dims: [2], data: [512, 768] } };
const fmtDims = o => (o ? o.dims.join('×') : '없음');
export async function judgeRig(u8, slot) {
  const R = rigSlot(slot); if (!R) throw new Error('모르는 모델 자리예요: ' + slot);
  const meta = onnxMeta(u8); if (!meta) throw new Error('ONNX 모델 파일(.onnx)이 아니에요. 학습 도구가 결과 폴더에 만든 .onnx 파일을 넣어 주세요.');
  if (meta.potato_slot && meta.potato_slot !== slot) { const o = rigSlot(meta.potato_slot); throw new Error(`이 모델은 '${o ? o.label : meta.potato_slot}' 자리용이에요. 그 자리에 넣어 주세요.`); }
  const feed = { yolo1: PROBE, det: PROBE, pose: { input: { dims: [1, 3, 384, 288] } }, isnet: [1, 3, 1024, 1024], people: { image: { dims: [1, 3, 640, 640] } }, samD: SAMD_FEEDS }[R.kind];
  let r;
  try { r = await aiProbe(u8.slice().buffer, [feed]); }
  catch (e) {
    const m = String((e && e.message) || e);
    if (/input name|Invalid Feed|not found|Missing Input/i.test(m)) throw new Error(`입력 이름이 기본 모델과 달라요. (${m.slice(0, 100)})`);
    throw new Error(/height|width|dimension|shape|Got invalid dimensions|index: 2|index: 3/i.test(m) ? '그림 크기가 고정된 모델이에요. 학습 도구로 다시 내보내 주세요 (dynamic=True). (' + m.slice(0, 80) + ')' : '이 모델을 열거나 돌리지 못했어요. (' + m.slice(0, 120) + ')');
  }
  const outs = r.runs[0], by = n => outs.find(o => o.name === n), names = namesOf(meta.names).filter(x => x != null);
  if (R.kind === 'yolo1' || R.kind === 'det') {
    if (R.kind === 'det' && r.inputs[0] !== 'images') throw new Error(`입력 이름이 images가 아니에요 (${r.inputs[0]}).`);
    const o0 = R.kind === 'det' ? by('output0') : outs[0];
    if (!o0) throw new Error('결과 이름 output0이 없어요.');
    const d = o0.dims, e2e = R.kind === 'det' && d.length === 3 && d[2] === 6;
    if (!e2e) {
      if (d.length !== 3 || d[2] !== ANCH) throw new Error('결과 모양이 달라요. NMS를 넣었거나(end2end) 다른 방식으로 내보낸 모델이에요. 학습 도구로 내보낸 .onnx를 넣어 주세요. (' + d.join('×') + ')');
      if (d[1] !== 4 + R.names.length) throw new Error(`이 자리는 종류가 ${R.names.length}가지(${R.names.join(', ')})여야 해요. 이 모델은 ${d[1] - 4}가지예요.`);
    }
    if (names.length && names.join('|') !== R.names.join('|')) throw new Error(`이름표가 달라요 (${names.join(', ')}). ${R.label} 자리는 ${R.names.join(', ')} 모델이어야 해요.`);
  } else if (R.kind === 'pose') {
    if (r.inputs[0] !== 'input') throw new Error(`입력 이름이 input이 아니에요 (${r.inputs[0]}).`);
    const x = by('simcc_x'), y = by('simcc_y');
    if (!x || !y || x.dims.join(',') !== '1,133,576' || y.dims.join(',') !== '1,133,768') throw new Error(`관절 점 모델은 결과가 simcc_x 1×133×576, simcc_y 1×133×768이어야 해요. (이 모델: ${fmtDims(x)}, ${fmtDims(y)})`);
  } else if (R.kind === 'isnet') {
    if (outs[0].dims.join(',') !== '1,1,1024,1024') throw new Error(`인물 윤곽 모델은 결과가 1×1×1024×1024여야 해요. (이 모델: ${fmtDims(outs[0])})`);
  } else if (R.kind === 'people') {
    if (r.inputs[0] !== 'image') throw new Error(`입력 이름이 image가 아니에요 (${r.inputs[0]}).`);
    const k = by('kernels'), f = by('mask_feat');
    if (!by('scores') || !by('boxes') || !k || k.dims[k.dims.length - 1] !== 169 || !f || f.dims.join(',') !== '1,8,80,80') throw new Error('인물별 나누기 모델은 결과가 scores·boxes·kernels(…×169)·mask_feat 1×8×80×80이어야 해요.');
  } else if (R.kind === 'samD') {
    const ms = by('masks'), io = by('iou_predictions');
    if (!ms || !io || io.dims.join(',') !== '1,4' || ms.dims[0] !== 1 || ms.dims[1] !== 4) throw new Error(`윤곽 따기 디코더는 후보 4개(masks 1×4×…, iou_predictions 1×4)를 내야 해요. (이 모델: ${fmtDims(ms)}, ${fmtDims(io)})`);
  }
  return { slot, meta, inputs: r.inputs, outputs: r.outputs };
}

export async function sha256(buf) { const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf)); return [...d].map(b => b.toString(16).padStart(2, '0')).join(''); }
const LIC_WARN = /agpl|openrail|ultralytics|개인|혼자/i;
export const personalOnly = meta => LIC_WARN.test(String((meta && meta.license) || '')) || /yolo|ultralytics/i.test(String((meta && (meta.author || meta.description)) || ''));

// ---- 넣기·켜기·되돌리기 ----
// add: 판정이 끝난 바이트를 새 판으로. 4판째부터는 가장 오래된 판(지금 판이 아닌 것)을 지워요
export async function addVersion(slot, name, u8, judged, extra = {}) {
  const m = { ...all() }, x = m[slot] ? { ...m[slot], hist: [...m[slot].hist] } : { on: true, cur: 0, hist: [], next: 1 };
  const ver = x.next || (Math.max(0, ...x.hist.map(v => v.ver)) + 1);
  await idb.put('blobs', blobKey(slot, ver), new Blob([u8]));
  const meta = {}; for (const k of ['potato_slot', 'names', 'imgsz', 'dataset_hash', 'base_sha256', 'base_model', 'trained_at', 'license', 'trained_part']) if (judged.meta[k]) meta[k] = judged.meta[k];
  x.hist.push({ ver, name, size: u8.byteLength, sha256: await sha256(u8), at: Date.now(), meta, ...extra });
  x.cur = ver; x.on = true; x.next = ver + 1;
  while (x.hist.length > KEEP) { const old = x.hist.find(v => v.ver !== x.cur); x.hist.splice(x.hist.indexOf(old), 1); await idb.del('blobs', blobKey(slot, old.ver)); }
  m[slot] = x; save(m); changed();
  return ver;
}
export function setOn(slot, on) { const m = all(), x = m[slot]; if (!x || !!x.on === !!on) return false; save({ ...m, [slot]: { ...x, on: !!on } }); changed(); return true; }
export function useVersion(slot, ver) { const m = all(), x = m[slot]; if (!x || !x.hist.some(v => v.ver === ver)) return false; save({ ...m, [slot]: { ...x, cur: ver, on: true } }); changed(); return true; }
// 이전 판으로: 지금 판보다 앞에 넣은 판 (없으면 false)
export function rollback(slot) {
  const x = slotState(slot); if (!x) return false;
  const i = x.hist.findIndex(v => v.ver === x.cur); if (i <= 0) return false;
  return useVersion(slot, x.hist[i - 1].ver);
}
export async function dropVersion(slot, ver) {
  const m = { ...all() }, x = m[slot]; if (!x) return false;
  const hist = x.hist.filter(v => v.ver !== ver); await idb.del('blobs', blobKey(slot, ver));
  if (!hist.length) { delete m[slot]; save(m); changed(); return true; }
  m[slot] = { ...x, hist, cur: x.cur === ver ? hist[hist.length - 1].ver : x.cur }; save(m); changed(); return true;
}
export async function dropSlot(slot) { const x = slotState(slot); if (!x) return false; for (const v of x.hist) await idb.del('blobs', blobKey(slot, v.ver)); const m = { ...all() }; delete m[slot]; save(m); changed(); return true; }
export async function bytesOf(slot, ver) { const b = await idb.get('blobs', blobKey(slot, ver)); return b ? new Uint8Array(await b.arrayBuffer()) : null; }

// ---- 견주기: 기본 모델 또는 내 모델로 잠깐 바꿔서 fn을 돌려요 ----
export async function withVariant(slot, which, fn) {
  const was = force[slot]; force[slot] = which; changed();
  try { return await fn(); } finally { if (was) force[slot] = was; else delete force[slot]; changed(); }
}

// ---- 모델팩 ----
// manifest.json { format: 'potato-modelpack/1', slots: { slot: 파일 이름 }, dataset_hash, base: { slot: sha256 }, license, note }
export async function readPack(buf) {
  let ents;
  try { ents = await unzipAll(buf); } catch (_) { throw new Error('모델팩(.potatomodel) 파일이 아니에요. 학습 도구의 결과 폴더에 있는 내-리깅-모델.potatomodel을 골라 주세요.'); }
  const man = ents.find(e => e.name.replace(/^.*\//, '') === 'manifest.json');
  let M; try { M = JSON.parse(new TextDecoder().decode(man.data)); } catch (_) { throw new Error('모델팩 안내(manifest.json)가 없거나 깨졌어요.'); }
  if (M.format !== 'potato-modelpack/1' || !M.slots || typeof M.slots !== 'object') throw new Error('모델팩 형식을 몰라요 (' + (M.format || '?') + '). 포테 스튜디오를 새 판으로 바꾸거나 학습 도구로 다시 만들어 주세요.');
  const files = {};
  for (const [slot, f] of Object.entries(M.slots)) {
    if (!rigSlot(slot)) throw new Error(`모델팩에 모르는 자리(${slot})가 있어요.`);
    const e = ents.find(x => x.name === f || x.name.replace(/^.*\//, '') === f); if (!e) throw new Error(`모델팩에 ${f} 파일이 없어요.`);
    files[slot] = { name: f, data: e.data };
  }
  if (!Object.keys(files).length) throw new Error('모델팩에 든 모델이 없어요.');
  return { manifest: M, files };
}
// 모두 판정하고 하나라도 안 맞으면 아무것도 넣지 않아요. 넣으면 팩 기록(__packs)에 '넣기 전' 상태를 남겨요
export async function importPack(name, buf, say = () => {}) {
  const { manifest, files } = await readPack(buf), judged = {};
  const slots = Object.keys(files);
  for (const [i, slot] of slots.entries()) {
    say(`${rigSlot(slot).label} 살펴보는 중`, i / slots.length);
    try { judged[slot] = await judgeRig(files[slot].data, slot); } catch (e) { throw new Error(`${rigSlot(slot).label}(${files[slot].name}): ${e.message}`); }
  }
  const before = {}; for (const s of slots) { const x = slotState(s); before[s] = x ? { on: !!x.on, cur: x.cur } : null; }
  const vers = {};
  for (const s of slots) vers[s] = await addVersion(s, files[s].name, files[s].data, judged[s], { pack: name });
  const m = all(), packs = [...(m.__packs || []), { name, at: Date.now(), before, vers, license: manifest.license || '', dataset_hash: manifest.dataset_hash || null }].slice(-5);
  save({ ...m, __packs: packs });
  return { slots, manifest, personal: personalOnly({ license: manifest.license }) || slots.some(s => personalOnly(judged[s].meta)) };
}
// 팩 넣기 전으로: 마지막 팩이 바꾼 자리를 넣기 전 판(또는 기본 모델)으로. 팩이 넣은 판은 지워요
export async function undoPack() {
  const m = all(), packs = m.__packs || [], p = packs[packs.length - 1]; if (!p) return null;
  for (const [s, b] of Object.entries(p.before)) {
    const ver = p.vers[s];
    if (b && slotState(s) && slotState(s).hist.some(v => v.ver === b.cur)) { useVersion(s, b.cur); if (!b.on) setOn(s, false); }
    if (ver != null && slotState(s)) { if (b) await dropVersion(s, ver); else await dropSlot(s); }
  }
  const m2 = all(); save({ ...m2, __packs: (m2.__packs || []).slice(0, -1) }); changed();
  return p;
}
// 지금 켜 둔 내 모델(지금 판)을 모델팩 하나로
export async function exportPack() {
  const files = [], slots = {}, base = {}, lic = [];
  let dh = null;
  for (const R of RIG) {
    const v = curOf(R.slot); if (!v) continue;
    const u8 = await bytesOf(R.slot, v.ver); if (!u8) continue;
    const fn = `${R.slot}.onnx`; files.push({ name: fn, blob: new Blob([u8]) }); slots[R.slot] = fn;
    if (v.meta.base_sha256) base[R.slot] = v.meta.base_sha256; if (v.meta.license) lic.push(`${R.slot}: ${v.meta.license}`); dh = dh || v.meta.dataset_hash || null;
  }
  if (!files.length) return null;
  const man = { format: 'potato-modelpack/1', made: new Date().toISOString(), slots, dataset_hash: dh, base, license: '혼자 쓰는 모델이에요. 남에게 나눠 주지 마세요. ' + lic.join(' / '), note: '포테 스튜디오에서 만든 내 리깅 모델 묶음' };
  return makeZip([{ name: 'manifest.json', blob: new Blob([JSON.stringify(man, null, 1)]) }, ...files]);
}
