// 흰칠 모델 직접 가르치기: 검토하며 고친 흰칠을 학습 자료로 내보내고, 그 자료로 가르친 '내 흰칠 모델'을 자동 흰칠에 끼워 써요.
//   1) 학습 자료 내보내기 (이미지 작업실 > AI 메뉴): 확인 끝난 그림판의 흰칠 레이어가 정답이에요. 그림은 흰칠을 뺀 원래 그림(원래 크기, NAI 정보 없이).
//      YOLO 자료 두 벌(찾기 = 상자, 모양 = 윤곽 다각형)과 학습 도구(학습하기.bat·train.py·코랩 노트)를 ZIP 하나(또는 폴더)에 담아요.
//   2) 내 흰칠 모델 (설정 > AI 팩): 가르쳐 만든 .onnx를 넣으면 기본 모델 대신 써요. 넣을 때 한 번 돌려 보고 모양이 맞는지 봐요. 기본/내 모델은 언제든 바꿔요.
//   3) 기본 모델과 비교하기: 지금 그림판을 다른 쪽 모델로 한 번 더 찾아 나란히 보여 줘요.
import { h } from './dom.js';
import { jo } from '../core/josa.js';
import { state, canvasOf, idb } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd, dropped } from '../core/cmd.js';
import { runJob, jobs, aiReset, aiProbe, aiErrText } from '../core/ai.js';
import { registerSource } from '../core/mymodels.js';
import { dialog, toast, confirmBox } from './overlay.js';
import { flatten, originOf } from '../rooms/image.js';
import { appApi, writeInto, download, makeZip, canvasBlob, pickFolder } from '../core/files.js';
import { isAuto, czPacks, findCz } from './czreview.js';
import { blobs, trace, simplify } from '../core/poly.js';
import { ensureModels, ensurePacks, censorCfg } from './aitools.js';
import { track, restored } from '../core/setkeep.js';
import KIT_PY from '../../tools/czkit/train.py';
import KIT_BAT from '../../tools/czkit/train.bat';
import KIT_NB from '../../tools/czkit/colab.ipynb';
import KIT_README from '../../tools/czkit/readme.txt';

const mk = (w, hh) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; return c; };
const mediaOf = l => state.project.media.find(m => m.id === l.mediaId);
const inImg = () => settings.get('room') === 'image';

// ---- 부위 ----
// 학습 자료의 부위 차례는 원래 모델과 똑같아야 해요 (차례가 다르면 가르친 모델이 엉뚱한 부위로 알아요)
export const DET_NAMES = ['nipple_f', 'penis', 'pussy'];   // deepghs/anime_censor_detection
export const SEG_NAMES = ['anus', 'nipple', 'penis', 'vagina', 'female face', 'male face', 'pubic hair'];   // 01miku/anime-nsfw-segm-yolo26
const DET_ID = { nipple: 0, penis: 1, vagina: 2 }, SEG_ID = { anus: 0, nipple: 1, penis: 2, vagina: 3 };   // 찾기 모델에는 항문이 없어요 (항문 흰칠은 모양 모델에만 들어가요)
export const PARTS = [['penis', '성기(남)'], ['anus', '항문'], ['nipple', '젖꼭지'], ['vagina', '성기(여)']];

// ---- 레이어 그림 위의 점 ↔ 그림판 좌표 (그림판에 그릴 때와 같은 차례: 가운데로 옮기기 → 돌리기 → 뒤집기) ----
// 흰칠 레이어에 적어 둔 부위 점(czCls)은 레이어 그림 비율(u, v)이라, 레이어를 옮기거나 돌려도 따라가요
export function fromLayerFrac(l, u, v) {
  const m = mediaOf(l); if (!m) return [u, v];
  const w = m.w * l.scale, hh = m.h * l.scale, a = (l.rot || 0) * Math.PI / 180, dx = (u - 0.5) * w * (l.flipX ? -1 : 1), dy = (v - 0.5) * hh * (l.flipY ? -1 : 1);
  return [l.x + w / 2 + dx * Math.cos(a) - dy * Math.sin(a), l.y + hh / 2 + dx * Math.sin(a) + dy * Math.cos(a)];
}
export function toLayerFrac(l, x, y) {
  const m = mediaOf(l); if (!m) return { u: 0.5, v: 0.5 };
  const w = m.w * l.scale, hh = m.h * l.scale, a = -(l.rot || 0) * Math.PI / 180, ox = x - (l.x + w / 2), oy = y - (l.y + hh / 2);
  const dx = (ox * Math.cos(a) - oy * Math.sin(a)) * (l.flipX ? -1 : 1), dy = (ox * Math.sin(a) + oy * Math.cos(a)) * (l.flipY ? -1 : 1), r = v => Math.round(v * 1e5) / 1e5;
  return { u: r(dx / w + 0.5), v: r(dy / hh + 0.5) };
}

// ---- 흰칠 → 덩어리 → 상자·다각형 ----
// 흰칠로 보는 레이어: 자동 흰칠, 가리기 붓의 도형 흰칠(cover), (고르면) 그리기 레이어(가리기 붓·검토 줄의 칠하기가 들어가는 곳)
const isCover = (l, o) => isAuto(l) || !!l.cover || (!!o.paint && !!l.paint);
// 그림판 하나 → { pic(흰칠을 뺀 그림, 원래 크기), objs: [{ c(부위), box: [x0,y0,x1,y1](0~1), poly: [[x,y]…](0~1) }] }
// 부위 정하기 (가장 단순하고 튼튼한 방법): 흰칠을 모두 합친 뒤 이어진 덩어리로 나누고, 자동 흰칠이 덩어리마다 적어 둔 부위 점(czCls)이
// 그 덩어리 안에 있으면 그 부위(여럿이면 많은 쪽), 없으면(손으로 칠한 흰칠·예전 흰칠) 내보내기 창에서 고른 기본 부위로 해요.
// 손으로 고쳐서 두 덩어리가 하나로 붙으면 하나로, 하나를 둘로 나누면 둘로 나가요 (점이 없는 쪽은 기본 부위)
export async function sample(c, o) {
  const cov = c.layers.filter(l => isCover(l, o)), vis = cov.filter(l => l.visible);
  const pic = await flatten({ ...c, layers: c.layers.filter(l => !cov.includes(l)) });
  const k = Math.min(1, 4096 / Math.max(c.w, c.h)), objs = [];
  if (vis.length) {
    const mc = await flatten({ ...c, bg: '', adj: undefined, layers: vis.map(l => ({ ...l, opacity: 1, blend: '', adj: undefined })) }, null, k);
    const W = mc.width, H = mc.height, d = mc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, M = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) M[i] = d[i * 4 + 3] >= 128 ? 1 : 0;   // 반 넘게 덮은 곳만 (부드러운 가장자리의 옅은 곳은 빼요)
    const B = blobs(M, W, H, Math.max(9, W * H * 0.00001)), votes = B.list.map(() => ({}));
    for (const l of vis) for (const p of l.czCls || []) {
      const [x, y] = fromLayerFrac(l, p.u, p.v), px = Math.round(x * k - 0.5), py = Math.round(y * k - 0.5); let id = -1;
      for (let r = 0; r <= 2 && id < 0; r++) for (let dy = -r; dy <= r && id < 0; dy++) for (let dx = -r; dx <= r && id < 0; dx++) { const X = px + dx, Y = py + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) id = B.lab[Y * W + X]; }   // 가장자리 점은 둘레 2화소까지 봐요
      if (id >= 0) votes[id][p.c] = (votes[id][p.c] || 0) + 1;
    }
    const eps = Math.max(1, Math.max(W, H) / 800);
    for (const b of B.list) {
      if (!b.ok) continue;
      const v = Object.entries(votes[b.id]).sort((x, y) => y[1] - x[1])[0], part = v ? v[0] : o.cls;
      let poly = simplify(trace(B.lab, W, H, b.id, b.s), eps).map(([x, y]) => [x + 0.5, y + 0.5]);
      if (poly.length < 3) { const [x0, y0, x1, y1] = b.box; poly = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; }   // 한 줄짜리 가는 덩어리는 상자로
      objs.push({ c: part, box: [b.box[0] / W, b.box[1] / H, b.box[2] / W, b.box[3] / H], poly: poly.map(([x, y]) => [Math.min(1, Math.max(0, x / W)), Math.min(1, Math.max(0, y / H))]) });
    }
  }
  return { pic, objs };
}
const f6 = v => (Math.round(v * 1e6) / 1e6).toString();
export const detLine = ob => { const [x0, y0, x1, y1] = ob.box; return `${DET_ID[ob.c]} ${f6((x0 + x1) / 2)} ${f6((y0 + y1) / 2)} ${f6(x1 - x0)} ${f6(y1 - y0)}`; };
export const segLine = ob => `${SEG_ID[ob.c]} ${ob.poly.map(([x, y]) => f6(x) + ' ' + f6(y)).join(' ')}`;

// ---- 파일 이름과 나누기 ----
// 이름은 그림을 연 파일 이름에서 만들어요 (같은 그림을 다시 내보내면 같은 이름 → 학습 도구가 나중 것만 써요). 영문·숫자만 남기고 짧은 서명을 붙여요
const fnv = s => { let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
const nameKey = c => { const m = originOf(c); return (m && m.name) || c.name || c.id; };
export const fileBase = c => { const key = nameKey(c), a = key.replace(/\.[a-z0-9]+$/i, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40); return (a || 'img') + '-' + fnv(key).toString(16).padStart(8, '0'); };
// 확인용(val) 15%: 이름의 서명으로 정해서 몇 번을 내보내도 같은 그림은 같은 쪽이에요. 확인용이 하나도 없으면 서명이 가장 작은 것 하나를 확인용으로
export function splitOf(names) {
  const sc = names.map(n => fnv('split:' + n) % 100), sp = sc.map(v => (v < 15 ? 'val' : 'train'));
  if (names.length > 1 && !sp.includes('val')) sp[sc.indexOf(Math.min(...sc))] = 'val';
  if (names.length > 1 && !sp.includes('train')) sp[sc.indexOf(Math.max(...sc))] = 'train';
  return sp;
}
const yaml = (what, names) => `# 포테 스튜디오 흰칠 학습 자료 (${what}). 부위 차례는 원래 모델과 같아요\ntrain: images/train\nval: images/val\nnc: ${names.length}\nnames: [${names.map(n => `'${n}'`).join(', ')}]\n`;
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
export const ROOT = '포테흰칠학습';
const crlf = s => s.replace(/\r?\n/g, '\r\n');
// 학습 도구: 윈도우에서 두 번 눌러 켜는 .bat은 CRLF, 메모장용 읽어보기는 BOM을 붙여요 (.bat에 BOM이 붙으면 첫 줄이 깨져요)
export const kitFiles = () => [
  { name: '학습하기.bat', blob: new Blob([crlf(KIT_BAT)], { type: 'text/plain' }) },
  { name: 'train.py', blob: new Blob([KIT_PY], { type: 'text/x-python' }) },
  { name: '코랩에서-학습하기.ipynb', blob: new Blob([KIT_NB], { type: 'application/json' }) },
  { name: '읽어보기.txt', blob: new Blob(['﻿' + crlf(KIT_README)], { type: 'text/plain' }) },
];

// 그림판들 → 자료 파일들 [{ name: 'data-…/detect/images/train/x.jpg', blob }]과 요약. o = { cls, paint, fmt, scope }
export async function learnFiles(list, o, say = () => {}, job = null) {
  const dir = 'data-' + stamp(), used = new Map(), rows = [];
  for (const [i, c] of list.entries()) {
    if (job && job.stop) throw new Error('stop');
    say(`${i + 1} / ${list.length}: ${c.name}`, i / list.length);
    let base = fileBase(c); const n = (used.get(base) || 0) + 1; used.set(base, n); if (n > 1) base += '-' + n;   // 같은 파일에서 연 그림판이 둘이면
    const r = await sample(c, o), type = o.fmt === 'png' ? 'image/png' : 'image/jpeg';
    rows.push({ base, ext: o.fmt === 'png' ? 'png' : 'jpg', blob: await canvasBlob(r.pic, type, 0.95, false), objs: r.objs, name: c.name });   // NAI 정보(글자 칸·숨은 끝 비트)는 새로 구운 그림이라 남지 않아요
  }
  const sp = splitOf(rows.map(r => r.base)), files = [], count = { images: rows.length, empty: 0, train: 0, val: 0, parts: {} };
  rows.forEach((r, i) => {
    const splits = rows.length === 1 ? ['train', 'val'] : [sp[i]];   // 한 장뿐이면 학습용·확인용 둘 다에
    if (!r.objs.length) count.empty++;
    for (const ob of r.objs) count.parts[ob.c] = (count.parts[ob.c] || 0) + 1;
    for (const s of splits) {
      count[s]++;
      for (const [task, line, ids] of [['detect', detLine, DET_ID], ['segment', segLine, SEG_ID]]) {
        files.push({ name: `${dir}/${task}/images/${s}/${r.base}.${r.ext}`, blob: r.blob });
        files.push({ name: `${dir}/${task}/labels/${s}/${r.base}.txt`, blob: new Blob([r.objs.filter(ob => ob.c in ids).map(line).join('\n') + (r.objs.some(ob => ob.c in ids) ? '\n' : '')], { type: 'text/plain' }) });   // 흰칠 없는 그림은 빈 글 파일 (찾지 말아야 할 그림)
      }
    }
  });
  files.push({ name: `${dir}/detect/data.yaml`, blob: new Blob([yaml('찾기 모델: 상자', DET_NAMES)]) }, { name: `${dir}/segment/data.yaml`, blob: new Blob([yaml('모양 모델: 윤곽', SEG_NAMES)]) });
  const info = { app: '포테 스튜디오 ' + (typeof __VERSION__ === 'string' ? __VERSION__ : ''), made: new Date().toISOString(), scope: o.scope, defaultPart: o.cls, paint: !!o.paint, format: o.fmt, ...count,
    files: rows.map((r, i) => ({ file: r.base + '.' + r.ext, split: rows.length === 1 ? 'train+val' : sp[i], parts: r.objs.map(ob => ob.c) })) };
  files.push({ name: `${dir}/info.json`, blob: new Blob([JSON.stringify(info, null, 1)], { type: 'application/json' }) });
  return { dir, files, count };
}

// ---- 내보내기 창 ----
const LOPT = () => ({ scope: 'ok', cls: 'penis', paint: true, fmt: 'jpg', ...(settings.get('czLearn') || {}) });
const reviewed = () => state.project.canvases.filter(c => c.czr && c.czr.ok);
const listOf = o => (o.scope === 'all' ? state.project.canvases.slice() : reviewed());
const canDir = () => !!appApi() || !!window.showDirectoryPicker;
function learnDialog() {
  const O = LOPT(), note = h('p.set-note', { role: 'status' }), body = h('div.vid-form');
  const keep = () => settings.set('czLearn', { scope: O.scope, cls: O.cls, paint: !!O.paint, fmt: O.fmt });
  const sel = (label, k, opts, title) => h('label.field', { title }, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: e => { O[k] = e.target.value; keep(); show(); } }, opts.map(([v, t]) => h('option', { value: v, selected: O[k] === v }, t))));
  const show = () => {
    const L = listOf(O), bare = L.filter(c => !c.layers.some(l => isCover(l, O) && l.visible)).length;
    note.textContent = L.length ? `그림판 ${L.length}개를 넣어요. 흰칠 있는 그림 ${L.length - bare}장, 흰칠 없는 그림 ${bare}장이에요. 흰칠 없는 그림도 '여기는 찾지 마' 하고 가르치는 좋은 자료라 같이 넣어요.`
      : O.scope === 'ok' ? '확인 끝난 그림판이 없어요. 자동 흰칠 검토에서 다 고친 그림판에 확인 끝(Enter)을 누르거나, 위에서 열린 그림판 모두를 골라요.' : '열린 그림판이 없어요.';
  };
  body.append(
    h('p.dlg-text', null, '자동 흰칠이 놓치거나 삐뚤게 칠한 곳을 고친 그림판으로, 흰칠 모델을 내 그림에 맞게 더 가르칠 자료를 만들어요. 고친 흰칠이 정답이 되고, 그림은 흰칠을 뺀 원래 그림(원래 크기, NAI 정보 없이)으로 들어가요. 학습 도구도 함께 넣어서, 풀고 학습하기.bat을 두 번 누르면 돼요.'),
    sel('넣을 그림판', 'scope', [['ok', `확인 끝난 그림판만 (${reviewed().length}개, 추천)`], ['all', `열린 그림판 모두 (${state.project.canvases.length}개)`]], '확인 끝을 누른 그림판은 흰칠을 다 보고 고친 것이라 정답으로 믿을 수 있어요'),
    sel('손으로 칠한 흰칠', 'cls', PARTS.map(([v, t]) => [v, t]), '자동 흰칠이 아니라 가리기 붓으로 칠한 곳은 어느 부위인지 몰라서, 여기서 고른 부위로 넣어요. 자동 흰칠이 찾은 곳은 찾은 부위 그대로예요'),
    h('label.check', { title: '가리기 붓으로 칠한 흰칠과 검토 줄의 칠하기는 그리기 레이어에 들어가요. 그리기 레이어에 흰칠이 아닌 그림(낙서 등)을 그렸으면 꺼 주세요' }, h('input', { type: 'checkbox', checked: !!O.paint, onchange: e => { O.paint = e.target.checked; keep(); show(); } }), '그리기 레이어도 흰칠로 보기'),
    sel('그림 형식', 'fmt', [['jpg', 'JPG (용량이 작아요, 화질 95)'], ['png', 'PNG (가장 깨끗해요, 용량이 커요)']]),
    note,
    h('p.set-note', null, `처음이면 ZIP을 풀어 '${ROOT}' 폴더를 원하는 곳(예: D 드라이브)에 두세요. 다음에 또 내보내면 새 ZIP 속 data-로 시작하는 폴더만 그 폴더 안에 넣으면 앞의 자료와 합쳐서 가르쳐요. 폴더에 넣기로 그 폴더를 고르면 바로 더해져요.`));
  show();
  const go = how => { const L = listOf(O); if (!L.length) { toast(note.textContent); return false; } learnExport(L, O, how); };
  dialog({ title: '흰칠 모델 가르칠 자료 내보내기', wide: true, body, buttons: [{ label: '취소' }, ...(canDir() ? [{ label: '폴더에 넣기…', run: () => go('dir') }] : []), { label: 'ZIP으로 받기', primary: true, run: () => go('zip') }] });
}
// 폴더 고르기: 고른 폴더가 학습 폴더가 아니면 그 안에 학습 폴더를 만들어요
const pickDir = () => pickFolder('potato-czlearn', '학습 폴더 고르기 (처음이면 아무 폴더나)');
async function learnExport(list, o, how) {
  let dest = null; if (how === 'dir') { dest = await pickDir(); if (!dest) return; }
  try {
    const r = await runJob('흰칠 학습 자료 내보내기', async (j, say) => {
      const out = await learnFiles(list, o, say, j), kit = kitFiles();
      say('파일로 묶는 중', 0.95);
      if (dest) {
        const pre = dest.leaf === ROOT ? '' : ROOT + '/';
        for (const f of kit) await writeInto(dest.to, pre + f.name, f.blob, true);   // 학습 도구는 새것으로 덮어써요
        for (const f of out.files) await writeInto(dest.to, pre + f.name, f.blob, false);
      } else await download(await makeZip([...kit, ...out.files].map(f => ({ name: ROOT + '/' + f.name, blob: f.blob }))), `흰칠학습자료-${out.dir.slice(5)}.zip`);
      return out;
    }, { ai: false, hold: false });
    if (!r) return;
    const c = r.count, parts = Object.entries(c.parts).map(([k, n]) => `${(PARTS.find(p => p[0] === k) || [k, k])[1]} ${n}곳`).join(', ');
    toast(`학습 자료를 ${dest ? `'${dest.leaf}' 폴더에 넣었어요` : 'ZIP으로 만들었어요'}: 그림 ${c.images}장 (학습용 ${c.train}, 확인용 ${c.val}, 흰칠 없는 그림 ${c.empty})${parts ? ', ' + parts : ''}. 학습하기.bat을 두 번 눌러 가르쳐요.`);
  } catch (e) { toast('학습 자료를 만들지 못했어요. ' + (e.message || ''), 'err'); }
}

// ---- 내 흰칠 모델 (예전 이름 '내 검열 모델': 저장 이름 czMine·czmine:은 그대로예요) ----
// 자리: 찾기 모델(기본 deep·deepn을 같이 바꿔요), 빠른 모양 모델(segN), 정밀 모양 모델(segM). 파일은 브라우저 저장 공간(IndexedDB)에 두어서 설치판·HTML판 모두 돼요
// 화면 이름에 괄호를 넣지 않아요: 알림 문장 속 괄호 안에 또 괄호가 들어가 읽기 어려웠어요 (검수 86·103)
export const SLOTS = [['det', '찾기 모델', ['deep', 'deepn']], ['segN', '빠른 모양 모델', ['segN']], ['segM', '정밀 모양 모델', ['segM']]];
const slotOf = key => SLOTS.find(s => s[2].includes(key));
const labelOf = slot => (SLOTS.find(s => s[0] === slot) || [slot, slot])[1];
export const mine = () => settings.get('czMine') || {};
let flip = false;   // 비교하기 동안에만 켜고 끄기를 거꾸로 봐요
export const useMine = slot => { const m = mine()[slot]; return !!m && !!m.on !== flip; };
// 넣은 기록은 설정(localStorage)과 저장 공간(IndexedDB, 'czmine:info') 두 곳에 같이 적어요.
// 설치판을 닫을 때 설정에 막 적은 것이 디스크에 덜 써진 채 끝나거나 저장 공간이 차서 설정이 안 써지면, 다시 켰을 때 모델 파일은 남았는데
// 기록만 사라져 세 모델을 모두 다시 넣어야 했어요. 이제 켤 때 두 기록 가운데 새것을 쓰고, 기록이 없는 모델 파일도 되살려요 (healMine)
// 모델 파일은 이름과 넣은 때를 함께 적은 파일로 둬요. 지운 자리는 지운 때(gone)를 기록에 남겨요: 기록에 없는 파일이 지우다 남은 것인지
// (지운 때가 파일보다 나중), 다른 탭이 넣었는데 기록만 덮인 것인지 가려서, 지운 것만 정리하고 나머지는 되살려요 (검수 9)
const INFO = 'czmine:info', BLOB = slot => 'czmine:' + slot;
let gone = {};
const addGone = g => { for (const [k, v] of Object.entries(g || {})) gone[k] = Math.max(+gone[k] || 0, +v || 0); };
async function saveMine(m) {
  const at = Date.now();
  settings.set('czMine', m); settings.set('czMineAt', at);
  try { await track(idb.put('blobs', INFO, { at, m, gone: { ...gone } })); } catch (_) { /* 설정에는 적었어요 */ }
}
// 기록을 고치기 전에 가장 새 기록을 다시 읽어요. 다른 탭에서 그사이 모델을 넣었으면 이 탭이 기억한 옛 기록이 아니라 그 위에 고쳐요 (검수 9)
async function latest() {
  settings.fresh('czMine', 'czMineAt');
  let info = null; try { info = await idb.get('blobs', INFO); } catch (_) { /* 설정 것으로 */ }
  if (info) addGone(info.gone);
  const newer = info && info.m && typeof info.m === 'object' && (+info.at || 0) > (+settings.get('czMineAt') || 0);
  return { ...(newer ? info.m : mine()) };
}
let healed = null;
export const mineReady = () => healed || Promise.resolve();
// 켤 때 한 번: 기록 두 곳을 맞추고, 파일이 없는 자리는 기본 모델로, 기록이 없는 파일은 다시 이어요. 돌려주는 값 = { back: 되살린 자리, lost: 파일이 없어 뺀 자리 }
// 되살렸다는 알림은 한 번만 해요: 설정 칸이 꽉 차서 설정에 다시 못 적어도 켤 때마다 같은 알림이 뜨지 않게 (검수 55)
export function healMine() {
  return (healed = (async () => {
    await restored;   // 설정 한 벌 더에서 되살릴 것이 있으면 그 뒤에 맞춰요
    let info = null, keys = [];
    try { [info, keys] = await Promise.all([idb.get('blobs', INFO), idb.keys('blobs')]); } catch (_) { return { back: [], lost: [] }; }
    if (info) addGone(info.gone);
    const have = new Set(SLOTS.map(([s]) => s).filter(s => keys.includes(BLOB(s)))), localAt = +settings.get('czMineAt') || 0, local = mine();
    const fromInfo = !!(info && info.m && typeof info.m === 'object' && (+info.at || 0) > localAt);
    const m = { ...(fromInfo ? info.m : local) }, back = [], lost = [];
    for (const [s] of SLOTS) {
      if (m[s] && !have.has(s)) { delete m[s]; lost.push(s); }
      else if (!m[s] && have.has(s)) {
        let b = null; try { b = await idb.get('blobs', BLOB(s)); } catch (_) { /* 크기·이름만 몰라요 */ }
        const t = (b && +b.lastModified) || 0;
        if (+gone[s] && +gone[s] >= t) { try { await idb.del('blobs', BLOB(s)); } catch (_) { /* 다음에 다시 */ } continue; }   // 지운 뒤에 남은 파일
        m[s] = { name: (b && b.name) || '전에 넣은 모델', size: (b && b.size) || 0, at: t || Date.now(), on: true, imgsz: '' }; back.push(s);
      }
    }
    const gained = SLOTS.map(([s]) => s).filter(s => m[s] && JSON.stringify(m[s]) !== JSON.stringify(local[s]));   // 되살리거나 새 기록으로 바뀐 자리
    if (back.length || lost.length) await saveMine(m);   // 기록을 고쳤어요
    else if (fromInfo) { settings.set('czMine', m); settings.set('czMineAt', +info.at); }   // 설정 쪽이 뒤처졌어요: 저장 공간의 기록을 그대로 (같은 때로)
    else if (!info || +info.at !== localAt) { try { await track(idb.put('blobs', INFO, { at: localAt, m, gone: { ...gone } })); } catch (_) { /* 다음에 */ } }   // 저장 공간 쪽을 설정에 맞춰요
    if (JSON.stringify(m) !== JSON.stringify(local)) aiReset();
    const say = [];
    const told = fromInfo && !back.length && info.told === +info.at;   // 이 기록으로 벌써 알렸어요
    if (gained.length && !told) {
      say.push(fromInfo && !back.length && settings.failed() ? `설정 칸이 꽉 차서 내 흰칠 모델 기록을 다른 저장 공간에서 읽었어요. 넣은 모델은 그대로 써요.`
        : `다시 켜면서 사라졌던 내 흰칠 모델 ${gained.length}개(${gained.map(labelOf).join(', ')})를 되살렸어요. 다시 넣지 않아도 돼요.`);
      if (fromInfo && !back.length) try { await idb.put('blobs', INFO, { ...info, told: +info.at }); } catch (_) { /* 다음에 한 번 더 알려요 */ }
    }
    if (lost.length) say.push(`내 ${lost.map(labelOf).join(', ')} 파일이 저장 공간에 없어서 기본 모델로 돌렸어요. 설정 > AI 팩 > 내 흰칠 모델에서 다시 넣어 주세요.`);
    if (say.length) toast(say.join(' '), lost.length ? 'err' : '');
    return { back, lost, gained, from: fromInfo ? 'info' : 'settings' };
  })());
}
registerSource({   // 내 모델 묶음 하나로 (core/mymodels.js): 흰칠 자리는 예전 저장 그대로(czMine, czmine:자리)
  mine: key => { const s = slotOf(key); if (!s || !useMine(s[0])) return null; return idb.get('blobs', BLOB(s[0])).then(b => { if (!b) throw Object.assign(new Error(`내 ${s[1]} 파일이 저장 공간에 없어요. 설정 > AI 팩 > 내 흰칠 모델에서 다시 넣거나 기본 모델로 바꿔 주세요.`), { mineMissing: true }); return b.arrayBuffer(); }); },
  about: key => { const s = slotOf(key); if (!s || !useMine(s[0])) return null; const x = mine()[s[0]]; return { group: 'censor', slot: s[0], name: x.name, at: x.at }; },
  label: key => { const s = slotOf(key); return s && useMine(s[0]) ? { what: `내 ${s[1]}`, where: '내 흰칠 모델', again: '자동 흰칠을 한 번 더 눌러 보고' } : null; },
});
// 찾기 모델: 기본은 큰 모델·작은 모델을 그대로·뒤집어 네 번 본 평균이에요. 내 찾기 모델을 쓰면 그 모델 하나로 그대로·뒤집어 두 번 봐요
export function syncMine(A) {
  const D = A && A.CZ_MODELS && A.CZ_MODELS.deep; if (!D) return;
  if (!D.views0) D.views0 = D.views;
  D.views = useMine('det') ? [['deep', false], ['deep', true]] : D.views0;
}
const aiBusy = () => jobs.some(j => j.state === 'run' && j.ai);
const busyNote = () => { if (!aiBusy()) return false; toast('AI 일이 도는 중이에요. 끝난 뒤에 바꿔 주세요.'); return true; };

// .onnx 머리에서 적어 둔 정보(metadata_props: imgsz, names 등)만 읽어요. ONNX 파일이 아니면 null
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
const namesOf = s => { const out = []; for (const m of String(s || '').matchAll(/(\d+)\s*:\s*['"]([^'"]*)['"]/g)) out[+m[1]] = m[2]; return out; };
// 넣은 모델을 한 번 돌려 보고 어느 자리 모델인지 정해요. 맞지 않으면 알아듣기 쉬운 말로 오류
const PROBE = [1, 3, 320, 416], ANCH = 40 * 52 + 20 * 26 + 10 * 13;   // 길쭉한 크기로: 크기가 고정된 모델이면 여기서 걸려요 (포테 스튜디오는 그림 비율대로 넣어요)
export async function judge(u8) {
  const meta = onnxMeta(u8); if (!meta) throw new Error('ONNX 모델 파일(.onnx)이 아니에요. 학습 도구가 결과 폴더에 만든 .onnx 파일을 넣어 주세요.');
  let r;
  try { r = await aiProbe(u8.slice().buffer, [PROBE]); }
  catch (e) { const m = String((e && e.message) || e); throw new Error(/height|width|dimension|shape|Got invalid dimensions|index: 2|index: 3/i.test(m) ? '그림 크기가 고정된 모델이에요. 학습 도구로 다시 내보내 주세요 (dynamic=True). (' + m.slice(0, 80) + ')' : '이 모델을 열거나 돌리지 못했어요. (' + m.slice(0, 120) + ')'); }
  const outs = r.runs[0], o0 = outs.find(o => o.name === 'output0') || outs[0], o1 = outs.find(o => o.name === 'output1'), names = namesOf(meta.names);
  if (o0.dims.length !== 3 || o0.dims[2] !== ANCH) throw new Error('결과 모양이 달라요. NMS를 넣었거나(end2end) 다른 방식으로 내보낸 모델이에요. 학습 도구로 내보낸 .onnx를 넣어 주세요. (' + o0.dims.join('×') + ')');
  const want = (list, what) => { if (names.length && names.join('|') !== list.join('|')) throw new Error(`${what}의 부위 차례가 기본 모델과 달라요 (${names.join(', ')}). 포테 스튜디오가 내보낸 학습 자료로 가르친 모델만 써요.`); };
  if (!o1) {
    if (o0.dims[1] !== 4 + DET_NAMES.length) throw new Error(`찾기 모델은 부위가 ${DET_NAMES.length}가지(${DET_NAMES.join(', ')})여야 해요. 이 모델은 ${o0.dims[1] - 4}가지예요.`);
    want(DET_NAMES, '찾기 모델'); return { slot: 'det', meta };
  }
  if (r.inputs[0] !== 'images') throw new Error(`입력 이름이 images가 아니에요 (${r.inputs[0]}).`);
  if (o0.dims[1] !== 4 + SEG_NAMES.length + 32) throw new Error(`모양 모델은 부위가 ${SEG_NAMES.length}가지여야 해요. 이 모델은 ${o0.dims[1] - 36}가지예요.`);
  if (o1.dims.join(',') !== [1, 32, PROBE[2] / 4, PROBE[3] / 4].join(',')) throw new Error('모양 모델의 두 번째 결과 모양이 달라요 (' + o1.dims.join('×') + ').');
  want(SEG_NAMES, '모양 모델');
  const sz = Math.max(0, ...(String(meta.imgsz || '').match(/\d+/g) || []).map(Number));
  return { slot: sz >= 1024 ? 'segM' : 'segN', meta };
}
function pickOnnx() { return new Promise(res => { const i = h('input', { type: 'file', accept: '.onnx', multiple: true }); i.onchange = () => res([...i.files]); i.oncancel = () => res([]); i.click(); }); }
// 모델을 살펴보려면 기본 팩의 AI 실행 도구가 있어야 해요. 팩 확인은 넣을 때 한 번만, 창을 닫으면 넣지 않았다고 알려요 (검수 53)
async function packOk() {
  if (await ensureModels(['czWasm'], '모델을 살펴보려면 ')) return true;
  toast('기본 팩이 없어서 내 흰칠 모델을 넣지 않았어요. 기본 팩을 넣은 뒤 다시 넣어 주세요.', 'err');
  return false;
}
// 한 번 돌려 보고 어느 자리 모델인지 → { slot, meta } | { why } | null(멈춤)
async function look(file) {
  try { return await runJob('내 흰칠 모델 살펴보기', async (j, say) => { say('모델을 한 번 돌려 보는 중', 0.3); return judge(new Uint8Array(await file.arrayBuffer())); }, { ai: true, errText: e => e.message || aiErrText(e) }); }
  catch (e) { return { why: (e && e.message) || '' }; }
}
// 모양 모델 둘이 같은 자리로 갈 때 어느 쪽이 정밀한지: 그림 크기(1024 이상) → 파일 이름 → 파일 크기 (정밀 모델이 더 커요) 차례로 봐요 (검수 30)
const nameHint = n => { const w = String(n).toLowerCase().replace(/\.onnx$/, '').split(/[^a-z0-9가-힣]+/).filter(Boolean), t = w.join(' ');
  return /정밀|precise|medium|large|big/.test(t) || w.some(x => ['m', 'l', 'x'].includes(x)) ? 1 : /빠르|빠른|fast|nano|small|tiny/.test(t) || w.some(x => ['n', 's'].includes(x)) ? -1 : 0; };
const sizeOf = r => Math.max(0, ...(String(r.meta.imgsz || '').match(/\d+/g) || []).map(Number));
const preciseScore = r => (sizeOf(r) >= 1024 ? 1 : 0) * 4 + nameHint(r.f.name) * 2;
const askPrecise = (a, b) => new Promise(res => dialog({ title: '정밀 모양 모델 고르기', onClose: v => res(v || null), body: h('p.dlg-text', null, `모양 모델 두 개(${a.f.name}, ${b.f.name})가 어느 쪽이 정밀한지 알 수 없어요. 정밀 모양 모델로 쓸 파일을 골라 주세요. 다른 하나는 빠른 모양 모델이 돼요.`),
  buttons: [{ label: '취소' }, { label: a.f.name, value: 'a' }, { label: b.f.name, value: 'b', primary: true }] }));
// 살펴본 모델들을 자리에 나눠요 → { put: [{ slot, f, meta }], left: [[파일 이름, 까닭]] }. 한 자리에 하나만 들어가고, 남은 것은 넣지 않았다고 알려요
async function place(list) {
  const put = [], left = [], dets = list.filter(r => r.slot === 'det'), segs = list.filter(r => r.slot !== 'det');
  const extra = r => [r.f.name, '같은 자리에 들어갈 다른 파일을 먼저 골라서 넣지 않았어요.'];
  if (dets.length) { put.push(dets[0]); left.push(...dets.slice(1).map(extra)); }
  if (segs.length === 1) put.push(segs[0]);
  else if (segs.length > 1) {
    let [a, b] = segs; left.push(...segs.slice(2).map(extra));
    const d = preciseScore(a) - preciseScore(b) || Math.sign(a.f.size - b.f.size);
    let pick = d > 0 ? 'a' : d < 0 ? 'b' : await askPrecise(a, b);
    if (!pick) left.push(...[a, b].map(r => [r.f.name, '어느 쪽이 정밀한지 고르지 않아서 넣지 않았어요.']));
    else { if (pick === 'b') [a, b] = [b, a]; put.push({ ...b, slot: 'segN' }, { ...a, slot: 'segM' }); }   // a = 정밀
  }
  return { put, left };
}
// 모델 파일을 저장 공간에: 이름과 넣은 때를 함께 적어요 (기록이 사라져도 그 이름으로 되살려요)
async function store(slot, file) {
  try { await idb.put('blobs', BLOB(slot), new File([await file.arrayBuffer()], file.name, { lastModified: Date.now() })); return ''; }
  catch (e) { return `'${file.name}' 파일을 저장 공간에 넣지 못했어요. 저장할 자리가 모자랄 수 있어요. (${String((e && e.message) || e).slice(0, 60)})`; }
}
const rec = (file, meta) => ({ name: file.name, size: file.size, at: Date.now(), on: true, imgsz: (meta && meta.imgsz) || '' });
// 학습 도구의 결과 폴더에서 찾기·빠른 모양·정밀 모양 모델을 한 번에 골라 넣어요 (자리는 모델을 돌려 보고 알아서 정해요)
export async function addMany(files, redraw) {
  const L = [...(files || [])].filter(Boolean); if (!L.length) return 0;
  if (L.length === 1) return (await addMine(L[0], redraw)) ? 1 : 0;
  if (busyNote()) return 0;
  await mineReady();
  const ok = L.filter(f => /\.onnx$/i.test(f.name)), notOnnx = L.filter(f => !ok.includes(f)).map(f => f.name);
  if (!ok.length) { toast('.onnx로 끝나는 모델 파일을 넣어 주세요.', 'err'); return 0; }
  if (!await packOk()) return 0;
  const seen = [], bad = [];
  for (const f of ok) { const r = await look(f); if (!r) return 0; if (r.slot) seen.push({ ...r, f }); else bad.push([f.name, r.why]); }   // 살펴보기를 멈추면 하나도 넣지 않아요
  const { put, left } = await place(seen), done = [], was = [];
  let m = await latest();
  for (const r of put) {
    const why = await store(r.slot, r.f); if (why) { bad.push([r.f.name, why]); continue; }
    if (m[r.slot] && m[r.slot].name !== r.f.name) was.push(m[r.slot].name);
    m = { ...m, [r.slot]: rec(r.f, r.meta) }; done.push(r);
  }
  if (done.length) { await saveMine({ ...(await latest()), ...Object.fromEntries(done.map(r => [r.slot, m[r.slot]])) }); aiReset(); }
  if (redraw) redraw();
  const say = [];
  if (done.length) say.push(`내 흰칠 모델 ${done.length}개를 넣고 켰어요. ` + SLOTS.filter(([s]) => done.some(r => r.slot === s)).map(([s, t]) => `${t}은 ${done.find(r => r.slot === s).f.name}`).join(', ') + '예요. 다시 켜도 그대로 남아요.');
  if (was.length) say.push(`전에 넣은 ${was.join(', ')}${jo(was.at(-1), '은/는')} 새 모델로 바꿨어요.`);
  for (const [n, why] of left) say.push(`${n}${jo(n, '은/는')} ${why}`);
  for (const [n, why] of bad) say.push(`${n}${jo(n, '은/는')} 넣지 못했어요. ${why}`);
  if (notOnnx.length) say.push(`${notOnnx.join(', ')}${jo(notOnnx.at(-1), '은/는')} .onnx 모델 파일이 아니라서 뺐어요.`);
  if (say.length) toast(say.join(' '), bad.length || !done.length ? 'err' : '');
  return done.length;
}
export async function addMine(file, redraw, quiet) {
  if (!file || busyNote()) return false;
  await mineReady();
  if (!/\.onnx$/i.test(file.name)) { toast('.onnx로 끝나는 모델 파일을 넣어 주세요.', 'err'); return false; }
  if (!await packOk()) return false;
  const r = await look(file); if (!r) return false;
  if (!r.slot) { toast('내 흰칠 모델을 넣지 못했어요. ' + (r.why || ''), 'err'); return false; }
  const label = labelOf(r.slot), why = await store(r.slot, file);
  if (why) { toast(why, 'err'); return false; }
  await saveMine({ ...(await latest()), [r.slot]: rec(file, r.meta) });
  aiReset(); if (redraw) redraw();
  if (!quiet) toast(`'${file.name}' 파일을 내 ${label}${jo(label, '으로/로')} 넣고 켰어요. 이제 자동 흰칠이 이 모델로 찾아요. 다시 켜도 그대로 남아요. 기본 모델로 돌리려면 설정 > AI 팩 > 내 흰칠 모델에서 바꿔요.`);
  return true;
}
export async function setMine(slot, on, redraw) {
  if (busyNote()) return;
  const m = await latest(); if (!m[slot] || !!m[slot].on === on) { if (redraw) redraw(); return; }
  await saveMine({ ...m, [slot]: { ...m[slot], on } }); aiReset(); if (redraw) redraw();   // 올려 둔 모델을 내려놓아요 (다음 AI 일부터 바뀐 모델로)
}
export async function dropMine(slot, redraw) {
  if (busyNote()) return;
  const m = await latest(); if (!m[slot]) { if (redraw) redraw(); return; }
  delete m[slot]; gone[slot] = Date.now();
  await saveMine(m); try { await idb.del('blobs', BLOB(slot)); } catch (_) { /* 기록에서 뺐으니 켤 때 정리돼요 */ } aiReset(); if (redraw) redraw();   // 기록 먼저 빼고(지운 때도 남겨요) 파일을 지워요 (중간에 끊겨도 되살아나지 않게)
}
// 백업에서 되살린 내 흰칠 모델 넣기 (core/setpack.js, 검수 15) → 넣은 수. 돌려 보기는 넣을 때 이미 했어요
export async function putMineFiles(list) {
  await mineReady();
  let m = await latest(), n = 0;
  for (const { slot, rec: r, file } of list || []) {
    if (!SLOTS.some(([s]) => s === slot) || await store(slot, file)) continue;
    m = { ...m, [slot]: { ...(r || {}), name: file.name, size: file.size, at: Date.now(), on: !r || r.on !== false } }; n++;
  }
  if (n) { await saveMine(m); aiReset(); }
  return n;
}
// 설정 > AI 팩 칸에 들어가는 '내 흰칠 모델'
export function minePane(redraw) {
  const m = mine(), day = t => { const d = new Date(t); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
  return [
    h('b', null, '내 흰칠 모델'),
    h('p.set-note', null, '자동 흰칠이 쓰는 모델을 내 그림으로 더 가르쳐 만든 모델로 바꿔요. ' + (dropped('ai.czLearn') ? '' : "만드는 법은 사용법의 '흰칠 모델 직접 가르치기'에 있어요. ") + '기본 모델로 언제든 돌릴 수 있어요.'),
    h('div.packs.cz-mine', null, SLOTS.map(([slot, label]) => {
      const x = m[slot];
      return h('div.pack' + (x && x.on ? '.on' : ''), { 'data-slot': slot }, h('div', null, h('b', null, label), h('small', null, x ? `${x.name} (${(x.size / 1e6).toFixed(1)}MB, ${day(x.at)}에 넣음)` : '넣은 모델이 없어요. 기본 모델을 써요.')),
        x ? h('div.choice', { role: 'radiogroup', 'aria-label': label, style: 'display:flex;gap:4px' }, [[false, '기본'], [true, '내 모델']].map(([v, t]) => h('label.check', null, h('input', { type: 'radio', name: 'czmine-' + slot, checked: !!x.on === v, onchange: () => setMine(slot, v, redraw) }), t))) : null,
        x ? h('button.btn.small', { onclick: async () => { if (await confirmBox('내 흰칠 모델 지우기', `내 ${label}인 '${x.name}' 파일을 지울까요? 기본 모델로 돌아가요. 학습 도구의 결과 폴더에 있는 파일은 그대로예요.`, '지우기', true)) dropMine(slot, redraw); } }, '지우기') : null);
    })),
    h('div.btn-row', null, h('button.btn', { title: '학습 도구의 결과 폴더에서 찾기 모델, 빠른 모양 모델, 정밀 모양 모델 파일(.onnx)을 한꺼번에 골라도 돼요. 어느 자리 모델인지는 알아서 정해요.', onclick: async () => addMany(await pickOnnx(), redraw) }, '내 모델 넣기… (여러 개 한 번에)')),
  ];
}

// ---- 기본 모델과 비교하기 ----
const anyMine = () => SLOTS.some(([s]) => mine()[s]);
const otherName = () => (SLOTS.some(([s]) => mine()[s] && mine()[s].on) ? '기본 모델' : '내 모델');
async function compareHere() {
  const c = canvasOf(); if (!c || busyNote()) return;
  if (!await ensurePacks(czPacks())) return;
  const who = otherName();
  try {
    const r = await runJob(`${who}과 비교하기`, async (j, say) => {
      flip = true; aiReset();
      try { return await findCz(c, null, j, say); } finally { flip = false; aiReset(); }
    }, { ai: true });
    if (!r) return;
    const pic = await flatten({ ...c, layers: c.layers.filter(l => !isAuto(l)) }), now = await sample(c, { paint: true, cls: 'penis' });
    const k = Math.min(1, 460 / Math.max(c.w, c.h)), W = Math.max(1, Math.round(c.w * k)), H = Math.max(1, Math.round(c.h * k));
    const view = (mask, color) => { const v = mk(W, H), g = v.getContext('2d'); g.drawImage(pic, 0, 0, W, H); if (mask) { const t = mk(W, H), tg = t.getContext('2d'); tg.drawImage(mask, 0, 0, W, H); tg.globalCompositeOperation = 'source-in'; tg.fillStyle = color; tg.fillRect(0, 0, W, H); g.globalAlpha = 0.6; g.drawImage(t, 0, 0); } v.style.cssText = 'max-width:100%;border:1px solid var(--line)'; return v; };
    const cur = mk(W, H), cg = cur.getContext('2d'); cg.fillStyle = '#000';
    for (const ob of now.objs) { cg.beginPath(); ob.poly.forEach(([x, y], i) => (i ? cg.lineTo(x * W, y * H) : cg.moveTo(x * W, y * H))); cg.closePath(); cg.fill(); }
    dialog({ title: `${who}과 비교하기`, wide: true, buttons: [{ label: '닫기', primary: true }], body: h('div', null,
      h('p.dlg-text', null, `왼쪽은 지금 그림판의 흰칠(파랑), 오른쪽은 ${who}이 찾은 곳(빨강)이에요. ${r.found ? '' : `${who}은 가릴 곳을 찾지 못했어요. `}그림판은 바뀌지 않아요.`),
      h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:10px' }, h('figure', { style: 'margin:0' }, view(cur, '#2f7bff'), h('figcaption.set-note', null, '지금 흰칠')), h('figure', { style: 'margin:0' }, view(r.found ? r.canvas : null, '#ff3030'), h('figcaption.set-note', null, who)))) });
  } catch (e) { toast(`${who}과 비교하기: ${e.message || aiErrText(e) || '실패했어요'}`, 'err'); }
}

export function registerCzLearn() {
  addCmd({ id: 'ai.czLearn', title: '흰칠 모델 가르칠 자료 내보내기…', menu: 'AI', group: 'cz', room: 'image', words: '학습 자료 데이터셋 파인튜닝 fine-tune 가르치기 yolo 내 모델 흰칠 고친 것 학습하기', enabled: () => inImg() && state.project.canvases.length > 0, run: learnDialog });
  addCmd({ id: 'ai.czCompare', get title() { return `${otherName()}과 비교하기 (자동 흰칠)`; }, menu: 'AI', group: 'cz', room: 'image', words: '내 흰칠 모델 내 검열 모델 기본 모델 비교 흰칠 견주기', enabled: () => inImg() && !!canvasOf() && anyMine(), run: compareHere });
  healMine();   // 켤 때 넣은 기록 맞추기 (기록이 사라졌으면 되살려요)
  return { learnDialog, learnFiles, sample, splitOf, fileBase, kitFiles, onnxMeta, judge, addMine, addMany, putMineFiles, healMine, mineReady, setMine, dropMine, mine, useMine, syncMine, compareHere, fromLayerFrac, toLayerFrac };
}
