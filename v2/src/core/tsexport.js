// Training Studio 내보내기: 확정한 샘플의 정답만 표준 학습 자료로 만들어요 (계획 문서 4장).
//   COCO 사람 윤곽(instances)·부위(parts)·가려진 모양(amodal) · COCO 관절 17점 · COCO-WholeBody 133점(DWPose 차례 그대로)
//   YOLO 윤곽(person·parts) · YOLO 상자(person·head·hand·eye, deepghs 탐지 모델 다시 가르치기용) · 그림(NAI 정보 없이) · info.json · engine-issues.json
// 지키는 것: 확정(confirmed)만, 지운 사람(removed)은 빼고, 짐작한 점(est)·'다 봤어요' 안 한 묶음의 점은 (0, 0, 0) = 정답 없음으로,
// 가려진 모양은 '모양을 확실히 알아요'일 때만 따로, 나누기는 확정할 때 잠근 그대로(비슷한 그림 묶음은 한 곳으로). 같은 자료면 몇 번을 내보내도 같은 파일이 나와요(info.json의 만든 때만 빼고).
import * as rle from './rle.js';
import * as K from './kp133.js';
import * as T from './tsdata.js';
import { maskPolys, mergeSegments } from './poly.js';
import KIT_PY from '../../tools/rigkit/train.py';
import KIT_POSE from '../../tools/rigkit/potato_pose.py';
import KIT_EXPORT from '../../tools/rigkit/export_onnx.py';
import KIT_BENCH from '../../tools/rigkit/bench.py';
import KIT_BAT from '../../tools/rigkit/train.bat';
import KIT_NB from '../../tools/rigkit/colab.ipynb';
import KIT_README from '../../tools/rigkit/readme.txt';

export const FORMAT = 'potato-ts-export/1';
export const ROOT = '포테리깅학습';
export const SPLITS = ['train', 'val', 'test'];
export const SPLIT_KO = { train: '학습용', val: '검증용', test: '시험용' };
const APP = typeof __VERSION__ === 'string' ? __VERSION__ : 'dev';
export const LICENSE = '이 자료의 그림은 내가 만든(또는 가진) 그림이고, 정답은 내가 고친 것이에요. 원작 캐릭터 저작권·초상·성인 묘사는 따로 따져야 해서 공개 배포는 하지 말아 주세요. ' +
  '그림은 PNG(또는 JPG)로 다시 구워서 NAI 정보(프롬프트, 숨은 정보)는 들어 있지 않아요. 이 자료로 가르친 모델의 라이선스는 바탕 모델을 따라요: DWPose Apache-2.0, deepghs person·head MIT(학습 도구 Ultralytics AGPL-3.0이라 개인용 권장), deepghs eye·hand OpenRAIL(사용 제한이 따라가요, 개인용만).';
const r2 = v => Math.round(v * 100) / 100;
const f6 = v => (Math.round(Math.min(1, Math.max(0, v)) * 1e6) / 1e6).toString();
const nameOf = s => (s.image.origin && s.image.origin.name) || s.id;
export const stamp = (d = new Date()) => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const datasetHash = async items => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(items.map(it => it.s.id + ':' + (it.s.revision || 1)).sort().join('\n'))));

// ---- 관절 점: 정답으로 내보낼 것만 ----
// 묶음이 '다 봤어요'(checked)이고, 짐작(est)이 아니고, v > 0이고, 그림 안에 있는 점만. 나머지는 (0, 0, 0)
export function kpOut(p, W, H) {
  const g = p.gt, x = [], y = [], v = []; let outside = 0;
  for (let i = 0; i < K.N; i++) {
    let ok = g.kpGroups[K.groupOf(i)] === 'checked' && !g.kp.est[i] && g.kp.v[i] > 0;
    if (ok && !(g.kp.x[i] >= 0 && g.kp.y[i] >= 0 && g.kp.x[i] < W && g.kp.y[i] < H)) { ok = false; outside++; }
    x.push(ok ? r2(g.kp.x[i]) : 0); y.push(ok ? r2(g.kp.y[i]) : 0); v.push(ok ? g.kp.v[i] : 0);
  }
  return { x, y, v, outside };
}
const flat = (k, a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(k.x[i], k.y[i], k.v[i]); return o; };
// 묶음 점들을 감싸는 상자 + 여유(pad = 한 변 길이에 대한 비율, 양쪽에). 점이 없으면 null
function kpBox(k, a, b, pad, W, H) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
  for (let i = a; i <= b; i++) if (k.v[i] > 0) { n++; x0 = Math.min(x0, k.x[i]); y0 = Math.min(y0, k.y[i]); x1 = Math.max(x1, k.x[i]); y1 = Math.max(y1, k.y[i]); }
  if (!n) return null;
  const px = (x1 - x0) * pad, py = (y1 - y0) * pad; x0 = Math.max(0, x0 - px); y0 = Math.max(0, y0 - py); x1 = Math.min(W, x1 + px); y1 = Math.min(H, y1 + py);
  return { box: [r2(x0), r2(y0), r2(x1 - x0), r2(y1 - y0)], n };
}

// ---- 마스크 → YOLO 다각형 한 줄 (덩어리가 여럿이면 폭 0 다리로 이어요). 상자만큼 잘라서 계산해요(큰 그림도 빠르게) ----
function polyLine(r, W, H) {
  const [bx, by, bw, bh] = rle.bbox(r); if (!bw || !bh) return null;
  const m = rle.decode(r), x0 = Math.max(0, bx - 1), y0 = Math.max(0, by - 1), w = Math.min(W, bx + bw + 1) - x0, h = Math.min(H, by + bh + 1) - y0, c = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) c.set(m.subarray((y + y0) * W + x0, (y + y0) * W + x0 + w), y * w);
  const polys = maskPolys(c, w, h, 4); if (!polys.length) return null;
  const pts = polys.length > 1 ? mergeSegments(polys) : polys[0];
  return pts.map(([x, y]) => f6((x + x0) / W) + ' ' + f6((y + y0) / H)).join(' ');
}
// 사람 하나의 정답 상자(그림 픽셀 [x, y, w, h]): 사람 = 보이는 곳, 머리 = 머리카락+머리 부위, 손 = 손 부위(없으면 '다 봤어요'인 손 점 상자 + 15%),
// 눈 = 보이는 눈(v=2). 눈 상자를 아직 안 봤으면(eyeCheck todo) eyes = null (이 그림은 눈 찾기 자료에서 빠져요), '안 보여요'(na)면 []
export function personBoxes(p, k, W, H) {
  const g = p.gt, pbox = {};
  for (const name of T.PARTS) { const q = g.parts[name]; if (q && q.visible && !rle.empty(q.visible)) pbox[name] = rle.bbox(q.visible); }
  const hands = [];
  for (const [part, a, b] of [['hand_l', 91, 111], ['hand_r', 112, 132]]) {
    let hb = pbox[part] || null;
    if (!hb) { const kb = kpBox(k, a, b, 0.075, W, H); if (kb && kb.n >= 2 && kb.box[2] > 0 && kb.box[3] > 0) hb = kb.box; }
    if (hb) hands.push(hb);
  }
  const ec = g.eyeCheck || 'todo';
  return { person: rle.bbox(g.mask.visible), head: unionBox([pbox.hair, pbox.head]), hands,
    eyes: ec === 'todo' ? null : ec === 'na' ? [] : (g.eyes || []).filter(e => e.v === 2 && e.box[2] > 0 && e.box[3] > 0).map(e => e.box) };
}
// 그림 하나의 정답 상자 묶음 (견주기도 같은 것을 써요). eye = null이면 눈 정답이 없는 그림
export function imageBoxes(it) {
  const W = it.s.image.w, H = it.s.image.h, out = { person: [], head: [], hand: [], eye: [] };
  for (const { p, k } of it.persons) { const b = personBoxes(p, k, W, H); out.person.push(b.person); if (b.head) out.head.push(b.head); out.hand.push(...b.hands); if (out.eye && b.eyes) out.eye.push(...b.eyes); else out.eye = null; }
  return out;
}
const boxLine = (cls, [x, y, w, h], W, H) => `${cls} ${f6((x + w / 2) / W)} ${f6((y + h / 2) / H)} ${f6(w / W)} ${f6(h / H)}`;
const unionBox = bs => { const v = bs.filter(b => b && b[2] > 0 && b[3] > 0); if (!v.length) return null; const x0 = Math.min(...v.map(b => b[0])), y0 = Math.min(...v.map(b => b[1])), x1 = Math.max(...v.map(b => b[0] + b[2])), y1 = Math.max(...v.map(b => b[1] + b[3])); return [x0, y0, x1 - x0, y1 - y0]; };

// ---- 내보내기 전에 살펴보기: 무엇이 들어가고 무엇이 빠지는지, 문제(한국어) ----
// 결과 { items: [{ s, split, persons: [{ p, order }] }], problems: [{ level: 'err'|'warn'|'info', id, name, msg }], skipped: [{ id, name, why }] }
export function plan(all) {
  const problems = [], skipped = [], say = (level, s, msg) => problems.push({ level, id: s ? s.id : null, name: s ? nameOf(s) : '', msg });
  const by = st => all.filter(s => s.review.status === st);
  const un = by('unreviewed').length, inr = by('in_review').length, ex = by('excluded').length;
  if (un + inr) say('info', null, `확정하지 않은 샘플 ${un + inr}개(미검수 ${un}, 검수중 ${inr})는 내보내지 않아요. 확정은 샘플마다 정답 고치기 창에서 보고 해요.`);
  if (ex) say('info', null, `제외한 샘플 ${ex}개는 내보내지 않아요.`);
  let conf = by('confirmed').slice().sort((a, b) => (a.id < b.id ? -1 : 1));
  // 비슷한 그림 묶음: 잠긴 나누기가 서로 다르면 먼저 확정한 쪽을 따르고 나중 것은 빼요. '거의 같음'(dHash ≤ 2)끼리는 가장 최근에 확정한 하나만
  const groups = new Map(); for (const s of conf) { const g = (s.dup && s.dup.group) || s.id; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s); }
  const drop = new Map();
  for (const [, mem] of groups) {
    if (mem.length < 2) continue;
    const order = mem.slice().sort((a, b) => (a.review.at || 0) - (b.review.at || 0) || (a.id < b.id ? -1 : 1)), set = order[0].split.set;
    for (const s of order.slice(1)) if (s.split.set && s.split.set !== set) drop.set(s.id, `비슷한 그림 묶음의 다른 샘플은 ${SPLIT_KO[set]}인데 이 샘플은 ${SPLIT_KO[s.split.set]}이라 이번 내보내기에서 뺐어요 (시험 자료가 학습 자료로 새지 않게).`);
    const live = order.filter(s => !drop.has(s.id)), par = new Map(live.map(s => [s.id, s.id])), find = x => { while (par.get(x) !== x) x = par.get(x); return x; };
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) if (T.hamming(live[i].image.dhash, live[j].image.dhash) <= T.ALMOST) par.set(find(live[j].id), find(live[i].id));
    const keep = new Map(); for (const s of live) { const r = find(s.id), k = keep.get(r); if (!k || (s.review.at || 0) >= (k.review.at || 0)) keep.set(r, s); }
    for (const s of live) if (keep.get(find(s.id)) !== s) drop.set(s.id, `거의 같은 그림(${nameOf(keep.get(find(s.id)))})이 있어서 가장 최근에 확정한 것만 넣었어요.`);
  }
  for (const s of conf) if (drop.has(s.id)) { say('warn', s, drop.get(s.id)); skipped.push({ id: s.id, name: nameOf(s), why: drop.get(s.id) }); }
  conf = conf.filter(s => !drop.has(s.id));
  const items = [];
  for (const s of conf) {
    const W = s.image.w, H = s.image.h, order = (s.depth && s.depth.personOrder) || [], persons = [];
    let split = s.split.locked && SPLITS.includes(s.split.set) ? s.split.set : null;
    if (!split) { split = T.splitOf((s.dup && s.dup.group) || s.id); say('warn', s, `나누기가 잠겨 있지 않아서 ${SPLIT_KO[split]}으로 정했어요.`); }
    const live = s.persons.filter(p => !p.removed);
    if (!(s.review.checks && s.review.checks.count)) say('warn', s, "'사람 수가 맞아요'를 체크하지 않았어요. 사람 수가 맞는지 다시 봐 주세요.");
    for (const p of live) {
      if (!p.gt) { say('warn', s, `${p.name}: 고친 정답이 없어서 뺐어요.`); continue; }
      if (rle.empty(p.gt.mask.visible)) { say('warn', s, `${p.name}: 보이는 곳 마스크가 비어 있어서 이 사람은 뺐어요.`); continue; }
      const k = kpOut(p, W, H);
      if (k.outside) say('warn', s, `${p.name}: 관절 점 ${k.outside}개가 그림 밖에 있어서 정답 없이 나가요.`);
      const todo = K.GROUP_IDS.filter(g => p.gt.kpGroups[g] === 'todo');
      if (todo.length) say('info', s, `${p.name}: ${todo.map(g => K.GROUP_KO[g]).join('·')} 점은 '다 봤어요'를 안 눌러서 정답 없이 나가요.`);
      const est = p.gt.kp.est.filter((e, i) => e && p.gt.kp.v[i] > 0).length;
      if (est) say('info', s, `${p.name}: 짐작한 점 ${est}개는 정답 없이 나가요.`);
      if ((p.gt.eyeCheck || 'todo') === 'todo') say('info', s, `${p.name}: 눈 상자를 '다 봤어요' 하지 않아서 이 그림은 눈 찾기 자료(yolo-det/eye)에서 빠져요.`);
      const oi = order.indexOf(p.pid);
      persons.push({ p, order: oi < 0 ? order.length : oi, k });
    }
    if (!persons.length) say('warn', s, '내보낼 사람이 없어서 사람이 없는 그림(빈 정답)으로 나가요.');
    persons.sort((a, b) => a.order - b.order || (a.p.pid < b.p.pid ? -1 : 1));
    persons.forEach((x, i) => { x.order = i; });   // 내보내는 사람끼리 0 = 맨 앞
    items.push({ s, split, persons });
  }
  if (!items.length) say('err', null, '내보낼 확정 샘플이 없어요. 정답 고치기 창에서 샘플을 보고 확정해 주세요.');
  else {
    if (!items.some(it => it.split === 'val')) say('warn', null, '검증용(val) 샘플이 없어요. 샘플이 늘면 저절로 생겨요(약 15%). 학습할 때 검증용이 없으면 학습 도구가 멈출 수 있어요.');
    if (!items.some(it => it.split === 'test')) say('info', null, '시험용(test) 샘플이 없어요. 기본 모델과 내 모델을 견줄 때 시험용을 써요(약 15%).');
  }
  return { items, problems, skipped };
}

// ---- 파일 만들기 ----
// o = { fmt: 'png'|'jpg', yoloImages: false(기본: 그림은 images/ 한 곳) | true(YOLO 폴더마다 그림 사본, 바로 Ultralytics에 넣을 수 있게) }. 결과 { dir, files: [{ name, blob }], count, problems, skipped, info }
export async function build(all, o = {}, say = () => {}, job = null) {
  o = { fmt: 'png', yoloImages: false, ...o };   // yoloImages: false = 그림은 images/ 한 곳에만 (학습 도구가 가르칠 때 종류마다 이어 붙여요)
  const P = plan(all), { items } = P; if (!items.length) throw Object.assign(new Error('내보낼 확정 샘플이 없어요.'), { code: 'empty', problems: P.problems });
  const dir = 'data-' + (o.stamp || stamp()), ext = o.fmt === 'jpg' ? 'jpg' : 'png', files = [], add = (name, data, type = 'application/json') => files.push({ name: dir + '/' + name, blob: data instanceof Blob ? data : new Blob([data], { type }) });
  const J = v => JSON.stringify(v);
  const cat1 = [{ id: 1, name: 'person', supercategory: 'person' }];
  const kpCat17 = [{ id: 1, name: 'person', supercategory: 'person', keypoints: K.NAMES.slice(0, 17), skeleton: K.SKELETON.slice(0, 19).map(([a, b]) => [a + 1, b + 1]) }];
  const kpCat133 = [{ id: 1, name: 'person', supercategory: 'person', keypoints: K.NAMES.slice(), skeleton: K.SKELETON.map(([a, b]) => [a + 1, b + 1]) }];
  const partCats = T.PARTS.map((n, i) => ({ id: i + 1, name: n, supercategory: 'person_part' }));
  const amCats = [{ id: 1, name: 'person', supercategory: 'person' }, ...T.PARTS.map((n, i) => ({ id: i + 2, name: n, supercategory: 'person_part' }))];
  const C = Object.fromEntries(SPLITS.map(sp => [sp, { images: [], inst: [], parts: [], amodal: [], kp17: [], wb: [] }]));
  const yolo = { segPerson: [], segParts: [], detPerson: [], detHead: [], detHand: [], detEye: [] };
  const count = { samples: items.length, persons: 0, images: Object.fromEntries(SPLITS.map(s => [s, 0])), personsBySplit: Object.fromEntries(SPLITS.map(s => [s, 0])), parts: Object.fromEntries(T.PARTS.map(n => [n, 0])), amodal: 0,
    kp: Object.fromEntries(K.GROUP_IDS.map(g => [g, { points: 0, visible: 0, occluded: 0, persons: 0 }])), boxes: { person: 0, head: 0, hand: 0, eye: 0 }, eyeImages: 0, eyeSkipped: 0 };
  let annId = 0, partId = 0, amId = 0;
  for (const [n, it] of items.entries()) {
    if (job && job.stop) throw new Error('stop');
    const s = it.s, W = s.image.w, H = s.image.h, imgId = n + 1, file = `${s.id}.${ext}`, sp = it.split, c = C[sp];
    say(`${n + 1} / ${items.length}: ${nameOf(s)}`, n / items.length);
    // 그림: 저장한 PNG(이미 다시 구운 것, 글자 칸 없음) 그대로, 또는 JPG로 다시 구워요
    let blob = await T.imgBlob(s.id); if (!blob) throw new Error(`샘플 그림이 없어요 (${nameOf(s)})`);
    if (ext === 'jpg') { const b = await createImageBitmap(blob), cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(b, 0, 0); b.close && b.close(); blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.95)); }
    add(`images/${sp}/${file}`, blob);
    count.images[sp]++;
    c.images.push({ id: imgId, file_name: file, width: W, height: H, potato_id: s.id, potato_revision: s.revision || 1 });
    const segP = [], segQ = [], dP = [], dHd = [], dHn = []; let dE = [];
    for (const { p, order, k } of it.persons) {
      const g = p.gt, vis = g.mask.visible, id = ++annId, bb = rle.bbox(vis), area = rle.area(vis);
      count.persons++; count.personsBySplit[sp]++;
      const base = { id, image_id: imgId, category_id: 1, segmentation: { size: vis.size, counts: vis.counts }, area, bbox: bb, iscrowd: 0, potato_pid: p.pid, depth_order: order };
      c.inst.push(base);
      const num = k.v.slice(0, 17).filter(v => v > 0).length;
      c.kp17.push({ ...base, keypoints: flat(k, 0, 16), num_keypoints: num });
      const box = (a, b) => kpBox(k, a, b, 0.1, W, H);
      const fb = box(23, 90), lb = box(91, 111), rb = box(112, 132);
      c.wb.push({ ...base, keypoints: flat(k, 0, 16), foot_kpts: flat(k, 17, 22), face_kpts: flat(k, 23, 90), lefthand_kpts: flat(k, 91, 111), righthand_kpts: flat(k, 112, 132),
        face_box: fb ? fb.box : [0, 0, 0, 0], lefthand_box: lb ? lb.box : [0, 0, 0, 0], righthand_box: rb ? rb.box : [0, 0, 0, 0],
        face_valid: !!fb, lefthand_valid: !!lb, righthand_valid: !!rb, foot_valid: k.v.slice(17, 23).some(v => v > 0), num_keypoints: num });
      for (const gid of K.GROUP_IDS) { const [a, b] = K.GROUPS[gid]; let any = false; for (let i = a; i <= b; i++) if (k.v[i] > 0) { any = true; count.kp[gid].points++; if (k.v[i] === 2) count.kp[gid].visible++; else count.kp[gid].occluded++; } if (any) count.kp[gid].persons++; }
      // 가려진 모양: 확실하다고 한 것만
      if (g.mask.amodal && g.mask.amodalSure && !rle.empty(g.mask.amodal)) { c.amodal.push({ id: ++amId, image_id: imgId, category_id: 1, segmentation: { size: g.mask.amodal.size, counts: g.mask.amodal.counts }, area: rle.area(g.mask.amodal), bbox: rle.bbox(g.mask.amodal), iscrowd: 0, visible_id: id, potato_pid: p.pid }); count.amodal++; }
      // 부위
      const po = (g.partOrder || []).filter(nm => g.parts[nm] && g.parts[nm].visible && !rle.empty(g.parts[nm].visible)), pbox = {};   // 내보내는 부위끼리 0 = 맨 앞
      T.PARTS.forEach((name, ci) => {
        const q = g.parts[name]; if (!q || !q.visible || rle.empty(q.visible)) return;
        const oi = po.indexOf(name); pbox[name] = rle.bbox(q.visible); count.parts[name]++;
        c.parts.push({ id: ++partId, image_id: imgId, category_id: ci + 1, segmentation: { size: q.visible.size, counts: q.visible.counts }, area: rle.area(q.visible), bbox: pbox[name], iscrowd: 0, person_id: id, potato_pid: p.pid, part_order: oi < 0 ? null : oi });
        const line = polyLine(q.visible, W, H); if (line) segQ.push(`${ci} ${line}`);
        if (q.amodal && q.amodalSure && !rle.empty(q.amodal)) { c.amodal.push({ id: ++amId, image_id: imgId, category_id: ci + 2, segmentation: { size: q.amodal.size, counts: q.amodal.counts }, area: rle.area(q.amodal), bbox: rle.bbox(q.amodal), iscrowd: 0, visible_id: id, potato_pid: p.pid }); count.amodal++; }
      });
      const pl = polyLine(vis, W, H); if (pl) segP.push(`0 ${pl}`);
      // 상자 (personBoxes): 사람·머리·손, 눈은 '다 봤어요'한 사람만
      const B = personBoxes(p, k, W, H);
      dP.push(boxLine(0, B.person, W, H)); count.boxes.person++;
      if (B.head) { dHd.push(boxLine(0, B.head, W, H)); count.boxes.head++; }
      for (const hb of B.hands) { dHn.push(boxLine(0, hb, W, H)); count.boxes.hand++; }
      if (B.eyes && dE) for (const e of B.eyes) { dE.push(boxLine(0, e, W, H)); count.boxes.eye++; }
      if (!B.eyes) dE = null;   // 한 사람이라도 눈 상자를 안 봤으면 이 그림은 눈 찾기에서 빼요 (빠진 눈을 '없음'으로 가르치지 않게)
    }
    if (dE) count.eyeImages++; else count.eyeSkipped++;
    const txt = a => (!a ? null : a.length ? a.join('\n') + '\n' : '');   // 사람이 없으면 빈 글 파일 (찾지 말아야 할 그림), null = 이 종류는 정답이 없어서 빼요
    for (const [key, lines] of [['segPerson', segP], ['segParts', segQ], ['detPerson', dP], ['detHead', dHd], ['detHand', dHn], ['detEye', dE]]) yolo[key].push({ sp, base: s.id, blob, txt: txt(lines) });
  }
  say('정답 파일 쓰는 중', 0.92);
  const info0 = { description: '포테 스튜디오 Training Studio 학습 자료', version: FORMAT, contributor: '포테 스튜디오 ' + APP };
  for (const sp of SPLITS) {
    const c = C[sp];
    add(`coco/instances_${sp}.json`, J({ info: info0, images: c.images, annotations: c.inst, categories: cat1 }));
    add(`coco/parts_${sp}.json`, J({ info: info0, images: c.images, annotations: c.parts, categories: partCats }));
    add(`coco/person_keypoints_${sp}.json`, J({ info: info0, images: c.images, annotations: c.kp17, categories: kpCat17 }));
    add(`coco/coco_wholebody_${sp}.json`, J({ info: info0, images: c.images, annotations: c.wb, categories: kpCat133 }));
  }
  if (count.amodal) for (const sp of SPLITS) add(`coco/amodal_${sp}.json`, J({ info: info0, images: C[sp].images, annotations: C[sp].amodal, categories: amCats }));
  // YOLO 폴더: images/<나누기>/<id>, labels/<나누기>/<id>.txt, data.yaml (이름 차례 고정)
  const YO = [['yolo-seg/person', 'segPerson', ['person'], '사람 윤곽'], ['yolo-seg/parts', 'segParts', T.PARTS, '부위 윤곽 (parts-v1)'], ['yolo-det/person', 'detPerson', ['person'], '사람 상자'], ['yolo-det/head', 'detHead', ['head'], '머리 상자'], ['yolo-det/hand', 'detHand', ['hand'], '손 상자'], ['yolo-det/eye', 'detEye', ['eye'], '눈 상자']];
  for (const [path, key, names, what] of YO) {
    for (const r of yolo[key]) { if (r.txt == null) continue; if (o.yoloImages) add(`${path}/images/${r.sp}/${r.base}.${ext}`, r.blob); add(`${path}/labels/${r.sp}/${r.base}.txt`, r.txt, 'text/plain'); }
    add(`${path}/data.yaml`, `# 포테 스튜디오 리깅 학습 자료 (${what}). 이름 차례를 바꾸지 마세요\n${o.yoloImages ? '' : '# 그림은 이 폴더에 없어요 (자료 폴더의 images/<나누기>/ 한 곳에 있어요). 학습 도구(train.py)가 가르칠 때 정답 글이 있는 그림만 이 모양으로 이어 붙여요.\n# 직접 쓸 때: python train.py --dry-run 을 켜면 작업/자료-<종류> 폴더에 Ultralytics가 바로 읽는 폴더를 만들어요 (또는 내보낼 때 "YOLO 폴더마다 그림 넣기"를 켜요).\n'}train: images/train\n${count.images.val ? 'val: images/val' : '# 검증용 그림이 없어서 학습용으로 검증해요 (샘플이 늘면 val이 생겨요)\nval: images/train'}\n${count.images.test ? 'test: images/test\n' : ''}nc: ${names.length}\nnames: [${names.map(n => `'${n}'`).join(', ')}]\n`, 'text/yaml');
  }
  // 표·설명
  add('kp133.json', J({ order: 'coco-wholebody-133 (DWPose와 같은 차례)', names: K.NAMES, names_ko: K.NAMES_KO, groups: K.GROUPS, flip_pairs: K.FLIP_PAIRS, side: K.SIDE, skeleton: K.SKELETON, sigmas: K.SIGMAS, rig: K.RIG, left_is: '캐릭터의 왼쪽 (COCO 규칙)' }));
  add('parts-v1.json', J({ taxonomy: T.TAXONOMY, names: T.PARTS, names_ko: T.PARTS_KO, left_is: '캐릭터의 왼쪽 (_l)', yolo_class: 'names 차례 = YOLO 번호, COCO category_id = 번호 + 1' }));
  const models = {}; for (const it of items) for (const [k, v] of Object.entries(it.s.models || {})) { models[k] = models[k] || []; if (!models[k].some(x => JSON.stringify(x) === JSON.stringify(v))) models[k].push(v); }
  const dh = await datasetHash(items);
  const info = { format: FORMAT, app: APP, made: new Date().toISOString(), sampleSchema: T.SCHEMA, taxonomy: T.TAXONOMY, keypoints: 'coco-wholebody-133', datasetHash: dh, options: { fmt: ext, yoloImages: !!o.yoloImages },
    count, amodalFiles: !!count.amodal, models, apps: [...new Set(items.map(it => (it.s.pipeline && it.s.pipeline.app) || ''))].sort(),
    samples: items.map(it => ({ id: it.s.id, file: `images/${it.split}/${it.s.id}.${ext}`, split: it.split, splitBy: it.s.split.by, revision: it.s.revision || 1, group: (it.s.dup && it.s.dup.group) || it.s.id, w: it.s.image.w, h: it.s.image.h, scale: it.s.image.scale, persons: it.persons.length })),
    skipped: P.skipped, problems: P.problems,
    layout: { images: 'images/{split}/<id>.' + ext, coco: 'coco/{instances,parts,person_keypoints,coco_wholebody' + (count.amodal ? ',amodal' : '') + '}_{split}.json (file_name은 images/{split}/ 기준)', yolo: 'yolo-seg/{person,parts}, yolo-det/{person,head,hand,eye}: images|labels/{split}, data.yaml' },
    rules: ['확정한 샘플만', '지운 사람은 빼요', "짐작한 점·'다 봤어요' 안 한 묶음의 점·그림 밖 점 = (0, 0, 0)", '가려진 모양(amodal)은 확실하다고 한 것만 amodal_*.json에', '보이는 곳(visible)과 가려진 모양(amodal)은 다른 파일', 'depth_order·part_order: 0 = 맨 앞', '나누기는 확정할 때 잠근 그대로, 비슷한 그림 묶음은 같은 나누기', 'AI 처음 값과 엔진(리깅) 오류는 학습 자료에 넣지 않아요(engine-issues.json)'],
    license: LICENSE };
  add('info.json', J(info));
  // 엔진(리깅) 오류: 학습이 아니라 프로그램을 고칠 목록 (상태와 상관없이, 제외한 것만 빼고)
  const issues = []; for (const s of all.slice().sort((a, b) => (a.id < b.id ? -1 : 1))) { if (s.review.status === 'excluded') continue; for (const e of s.errors || []) if (e.stage === 'rig') issues.push({ id: s.id, name: nameOf(s), status: s.review.status, pid: e.pid, person: ((s.persons.find(p => p.pid === e.pid) || {}).name) || null, code: e.code, text: T.RIG_ERRORS[e.code] || e.code, note: e.note || '' }); }
  add('engine-issues.json', J({ format: 'potato-engine-issues/1', app: APP, note: '학습 자료가 아니라 캐릭터 움직이기 엔진을 고칠 목록이에요.', items: issues }));
  const crlf = t => '﻿' + t.replace(/\r?\n/g, '\r\n');
  add('읽어보기.txt', crlf(`포테 스튜디오 Training Studio 학습 자료 (${dir})\n\n확정한 샘플 ${items.length}장 (학습용 ${count.images.train}, 검증용 ${count.images.val}, 시험용 ${count.images.test}), 사람 ${count.persons}명.\n\n` +
    'images/          그림 (NAI 정보 없이 다시 구운 것)\ncoco/            COCO 형식 정답: 사람 윤곽(instances), 부위(parts), 관절 17점(person_keypoints), 관절 133점(coco_wholebody), 가려진 모양(amodal, 있을 때만)\nyolo-seg/        YOLO 윤곽 자료 (사람, 부위 20가지)\nyolo-det/        YOLO 상자 자료 (사람, 머리, 손, 눈)\nkp133.json       관절 점 133개 이름·좌우 짝\nparts-v1.json    부위 20가지 이름\ninfo.json        자료 정보 (개수, 나누기, 만든 모델, 자료 지문)\nengine-issues.json  캐릭터 움직이기 엔진이 틀린 곳 (학습에는 안 써요)\n\n' +
    '정답 없음(0, 0, 0)인 관절 점은 짐작했거나 아직 안 본 점이에요. 학습할 때 빼고 봐요.\n시험용(test) 그림은 학습에 쓰지 마세요. 기본 모델과 내 모델을 견줄 때만 써요.\nYOLO 윤곽은 구멍을 나타내지 못해요(형식 한계). 구멍까지 맞는 정답은 coco/의 RLE 마스크예요.\n\n' + LICENSE + '\n'), 'text/plain');
  return { dir, files, count, problems: P.problems, skipped: P.skipped, info };
}

// ---- 학습 도구 (ZIP 맨 위 폴더에 같이 넣어요). .bat은 CRLF(BOM 없이), 읽어보기는 BOM+CRLF ----
export function kitFiles() {
  const crlf = t => t.replace(/\r?\n/g, '\r\n'), txt = (t, type = 'text/plain') => new Blob([t], { type });
  return [
    { name: '학습하기.bat', blob: txt(crlf(KIT_BAT)) },
    { name: 'train.py', blob: txt(KIT_PY, 'text/x-python') },
    { name: 'potato_pose.py', blob: txt(KIT_POSE, 'text/x-python') },
    { name: 'export_onnx.py', blob: txt(KIT_EXPORT, 'text/x-python') },
    { name: 'bench.py', blob: txt(KIT_BENCH, 'text/x-python') },
    { name: '코랩에서-학습하기.ipynb', blob: txt(KIT_NB, 'application/json') },
    { name: '읽어보기-학습도구.txt', blob: txt('\ufeff' + crlf(KIT_README)) },
  ];
}
