// PSD 열기와 PSD로 내보내기 (이미지 작업실). 바이트를 읽고 쓰는 일은 core/psd.js, 여기는 그림판·레이어로 옮겨요.
// 열기: PSD 하나가 그림판 하나. 레이어 그림은 보관함 목록에 안 보이는 레이어 전용 그림으로 넣어요 (레이어가 수십 장이어도 보관함이 어지럽지 않게).
// 내보내기: 레이어마다 그림판 자리에 맞춰 구워서 (돌리기·보정·가림막·효과까지 보이는 그대로) 불투명도·섞는 법·클리핑·묶음을 PSD 값으로 담아요.
import { h } from '../ui/dom.js';
import { state, commit, canvasOf, newCanvas, addLayer, addMedia, uid, pendRec } from '../core/store.js';
import { settings } from '../core/settings.js';
import { download, saveFiles, clearStealth } from '../core/files.js';
import { toast, busy } from '../ui/overlay.js';
import { readPsd, writePsd, isPsdName, blendOf, blendKey } from '../core/psd.js';
import { flatten, keepRedo, bgOn, fixGroups, fileSafe, clipBase, exportGuard, importList, originOf, dlWhere } from './image.js';

export const isPsd = f => !!f && isPsdName(f.name);
const baseName = n => String(n).replace(/\.[a-z0-9]+$/i, '');
const mkCv = (w, hh) => { const t = document.createElement('canvas'); t.width = w; t.height = hh; return t; };
const pngOf = (data, w, hh) => { const t = mkCv(w, hh); t.getContext('2d').putImageData(new ImageData(data, w, hh), 0, 0); return new Promise(r => t.toBlob(r, 'image/png')); };
const tick = () => new Promise(r => setTimeout(r, 0));   // 알림이 먼저 보이게 한 박자 쉬어요
const WHY = {
  psb: n => `'${n}' 파일은 아주 큰 그림용 포토샵 파일(PSB)이라 열 수 없어요. 포토샵에서 PSD로 다시 저장해 주세요.`,
  depth: n => `'${n}' 파일은 색을 16비트나 32비트로 담은 PSD라 열 수 없어요. 포토샵의 이미지 › 모드에서 8비트로 바꿔 저장해 주세요.`,
  mode: n => `'${n}' 파일은 인쇄용 색(CMYK 등)으로 된 PSD라 열 수 없어요. 포토샵의 이미지 › 모드에서 RGB 색상으로 바꿔 저장해 주세요.`,
  bad: n => `'${n}' 파일은 PSD 파일이 아니거나 망가져서 열 수 없어요.`,
};
const whyNot = (name, e) => (WHY[e && e.code] || (n => `'${n}' 파일을 열지 못했어요. 파일이 너무 크면 포토샵에서 레이어를 줄여 다시 저장해 주세요.`))(name);
async function parse(file) { const buf = await file.arrayBuffer(); await tick(); return readPsd(buf); }

// ---- 열기 ----
// 아래→위로 적힌 레이어 줄을 묶음 나무로: 'end'에서 묶음이 시작되고 그 위의 'open'(묶음 머리)에서 닫혀요
function treeOf(layers) {
  const root = { kids: [] }, st = [root];
  for (const L of layers) {
    if (L.kind === 'end') st.push({ kids: [] });
    else if (L.kind === 'open') { if (st.length > 1) { const g = st.pop(); st[st.length - 1].kids.push({ ...g, group: L }); } }
    else st[st.length - 1].kids.push(L);
  }
  while (st.length > 1) { const g = st.pop(); st[st.length - 1].kids.push(...g.kids); }   // 머리가 없는 묶음은 풀어서
  return root;
}
const KIND_SAY = { text: '글자', smart: '스마트 오브젝트', adjust: '보정', fill: '채우기' };
// PSD 파일 하나를 새 그림판으로. 열었으면 true
async function openOne(file) {
  let doc; try { doc = await parse(file); } catch (e) { toast(whyNot(file.name, e), 'err'); return false; }
  const base = baseName(file.name), plan = [], groups = [], note = { skip: {}, bad: 0, blend: 0, nest: 0, mask: 0, raster: 0 };
  // 묶음 속 묶음은 맨 바깥 묶음 하나로 펴요 (안쪽 묶음의 불투명도·숨김은 레이어에 옮겨 담아요)
  const walk = (node, g, op, vis, deep) => {
    for (const k of node.kids) {
      if (k.kids) {
        const G = k.group; let to = g;
        if (!to) { to = { id: uid('g'), name: String(G.name || '묶음').slice(0, 30) }; if (G.opacity < 255) to.op = Math.round(G.opacity / 255 * 100) / 100; groups.push(to); walk(k, to, op, vis && G.visible, deep + 1); }
        else { note.nest++; walk(k, to, op * G.opacity / 255, vis && G.visible, deep + 1); }
        continue;
      }
      if (k.bad) { note.bad++; continue; }
      if (!k.data) { const s = KIND_SAY[k.type] || '빈'; note.skip[s] = (note.skip[s] || 0) + 1; continue; }
      if (k.type !== 'pixel') note.raster++;
      if (k.masked) note.mask++;
      let blend = blendOf(k.blend); if (blend == null) { blend = ''; note.blend++; }
      plan.push({ L: k, g, opacity: Math.round(k.opacity / 255 * op * 100) / 100, visible: k.visible && vis, blend });
    }
  };
  walk(treeOf(doc.layers), null, 1, true, 0);
  // 그림부터 다 넣은 뒤에 그림판을 한 번에 만들어요 (넣다가 멈춰도 반쯤 만든 그림판이 남지 않게)
  const b = busy(`'${file.name}' 파일을 여는 중이에요.`), ms = []; let flat = null;
  try {
    for (const [i, x] of plan.entries()) { const L = x.L; ms.push(await addMedia(new File([await pngOf(L.data, L.w, L.h)], `${String(L.name || '레이어').slice(0, 60)}.png`, { type: 'image/png' }), null, { hidden: true })); L.data = null; if (plan.length > 3) b.set(`'${file.name}' 파일을 여는 중이에요. ${i + 1} / ${plan.length}`); }
    if (!plan.length) { if (!doc.composite) throw new Error('empty'); flat = await addMedia(new File([await pngOf(doc.composite, doc.w, doc.h)], base + '.png', { type: 'image/png' })); }   // 레이어가 없는 PSD는 그림 한 장으로
  } catch (e) { b.done(e && e.message === 'empty' ? `'${file.name}'에는 열 수 있는 그림이 없어요.` : whyNot(file.name, e), 'err'); return false; }
  b.done('');
  keepRedo(state.project.activeCanvas);
  const p = state.project, c = newCanvas(base, doc.w, doc.h); let top = null;
  if (flat) { c.src = flat.id; top = addLayer(c, flat); }
  plan.forEach((x, i) => {
    const l = addLayer(c, ms[i]), L = x.L; l.name = String(L.name || `레이어 ${i + 1}`).slice(0, 60); l.x = L.left; l.y = L.top; l.scale = 1; l.opacity = x.opacity; l.visible = x.visible;
    if (x.blend) l.blend = x.blend; if (L.clip) l.clip = true; if (L.locked) l.locked = true; if (x.g) l.group = x.g.id; top = l;
  });
  if (groups.length) { c.groups = groups; fixGroups(c); }
  p.activeCanvas = c.id; p.sel = top.id; commit('PSD 열기');
  const skips = Object.entries(note.skip).map(([k, n]) => `${k} 레이어 ${n}개`), more = [];
  if (skips.length) more.push(`그림이 들어 있지 않은 ${skips.join(', ')}는 건너뛰었어요.`);
  if (note.bad) more.push(`읽지 못한 레이어 ${note.bad}개는 건너뛰었어요.`);
  if (note.raster) more.push(`글자·스마트 오브젝트 레이어 ${note.raster}개는 그림으로 들어왔어요.`);
  if (note.blend) more.push(`여기에 없는 섞는 법을 쓴 레이어 ${note.blend}개는 '보통'으로 바꿨어요.`);
  if (note.nest) more.push('묶음 속 묶음은 바깥 묶음 하나로 합쳤어요.');
  if (note.mask) more.push(`가림막(레이어 마스크) ${note.mask}개는 그림에 합쳤어요.`);
  toast((flat ? `'${file.name}' 파일을 그림 한 장으로 열었어요.` : `'${file.name}' 파일을 레이어 ${plan.length}개${groups.length ? `, 묶음 ${groups.length}개` : ''}로 열었어요.`) + (more.length ? ' ' + more.join(' ') : ''));
  return true;
}
// 그림을 넣는 곳의 고리: 목록에서 PSD를 꺼내요. flat = 보관함에만 넣는 곳(다른 작업실): 합친 그림 한 장(PNG)으로 바꿔 목록에 남겨요. 아니면 PSD마다 새 그림판으로 열어요.
// 돌려주는 목록의 .jobs에 가져간 수를 더해요 (PSD만 놓았을 때 '넣을 그림이 없어요'라고 하지 않게)
export function psdTake(items, flat = false) {
  if (!items || !items.some(it => isPsd(it.file))) return items;
  return pendRec((async () => {   // 여는 사이에 누른 Ctrl+Z는 다 열고 기록한 뒤에 해요 (그림 열기와 같아요)
    const rest = []; let took = 0;
    for (const it of items) {
      if (!isPsd(it.file)) { rest.push(it); continue; }
      took++;
      if (!flat) { await openOne(it.file); continue; }
      try { const doc = await parse(it.file); if (!doc.composite) throw new Error('empty'); rest.push({ ...it, file: new File([await pngOf(doc.composite, doc.w, doc.h)], baseName(it.file.name) + '.png', { type: 'image/png' }) }); }
      catch (e) { toast(whyNot(it.file.name, e), 'err'); }
    }
    return Object.assign(rest, { jobs: (items.jobs || 0) + took, bad: items.bad || 0 });
  })());
}
function pickPsd() {
  const i = h('input', { type: 'file', accept: '.psd,.psb', multiple: true });
  i.onchange = () => importList([...i.files].filter(isPsd).map(file => ({ file, dir: '' })), { asNew: true });
  i.click();
}

// ---- 내보내기 ----
// 레이어 하나를 그림판 자리에 맞춰 구운 화소 (불투명도·섞는 법·클리핑은 빼고: 그것들은 PSD 값으로 따로 담아요). 그려진 곳만 잘라서 { left, top, w, h, data, n }
// strip = NAI 정보 지우기: 투명도 끝 비트 등에 숨은 프롬프트를 지워요 (n = 지운 화소 수)
async function bakeLayer(c, l, strip = false) {
  const cv = await flatten({ id: c.id, name: c.name, w: c.w, h: c.h, bg: 'transparent', layers: [{ ...l, opacity: 1, blend: '', clip: false, visible: true, group: undefined }] }), n = strip ? clearStealth(cv) : 0;
  const W = c.w, H = c.h, d = cv.getContext('2d').getImageData(0, 0, W, H).data, a32 = new Uint32Array(d.buffer, d.byteOffset, W * H);
  let y0 = 0, y1 = H - 1, x0 = W, x1 = -1;
  const rowHas = y => { for (let i = y * W, e = i + W; i < e; i++) if (a32[i] >>> 24) return true; return false; };   // 화소 한 칸의 맨 윗바이트가 투명도 (작은 끝 먼저인 컴퓨터)
  while (y0 < H && !rowHas(y0)) y0++; if (y0 >= H) return { left: 0, top: 0, w: 0, h: 0, data: null, n };
  while (y1 > y0 && !rowHas(y1)) y1--;
  for (let y = y0; y <= y1; y++) { const r = y * W; let x = 0; while (x < x0 && !(a32[r + x] >>> 24)) x++; x0 = Math.min(x0, x); x = W - 1; while (x > x1 && !(a32[r + x] >>> 24)) x--; x1 = Math.max(x1, x); }
  const w = x1 - x0 + 1, hh = y1 - y0 + 1, out = new Uint8ClampedArray(w * hh * 4);
  for (let y = 0; y < hh; y++) out.set(d.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + w) * 4), y * w * 4);
  return { left: x0, top: y0, w, h: hh, data: out, n };
}
// 그림판 하나 → { blob, adj(레이어로 담지 못한 보정 수), n(지운 숨은 정보 화소 수) }. strip = NAI 정보 지우기 (레이어마다와 합친 그림 모두). 시험에서도 써요
export async function psdOf(c, onStep, strip = false) {
  const L = c.layers, out = [], lit = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1; let adj = c.adj ? 1 : 0, gid = null, n = 0;
  if (!lit) throw new Error('이 컴퓨터에서는 PSD를 만들 수 없어요.');
  const shut = () => { if (gid) { const g = (c.groups || []).find(x => x.id === gid) || {}; out.push({ kind: 'open', name: g.name || '묶음', opacity: g.op != null && g.op < 1 ? Math.max(0, g.op) * 255 : 255, visible: true, shut: (settings.get('layerFold') || []).includes(gid) }); gid = null; } };
  if (bgOn(c)) { const t = mkCv(c.w, c.h), g = t.getContext('2d'); g.fillStyle = c.bg; g.fillRect(0, 0, c.w, c.h); out.push({ kind: 'layer', name: '바탕색', left: 0, top: 0, w: c.w, h: c.h, data: g.getImageData(0, 0, c.w, c.h).data, opacity: 255, visible: true }); }
  for (let i = 0; i < L.length; i++) {
    const l = L[i]; if (onStep) onStep(i, L.length);
    if (l.adjLayer) { adj++; continue; }   // 보정 레이어는 화소가 없어요: 합친 그림에만 들어가요
    const g = l.group && (c.groups || []).some(x => x.id === l.group) ? l.group : null;
    if (g !== gid) { shut(); if (g) { out.push({ kind: 'end' }); gid = g; } }
    const px = await bakeLayer(c, l, strip); n += px.n;
    out.push({ kind: 'layer', name: l.name || `레이어 ${i + 1}`, ...px, opacity: Math.round((l.opacity == null ? 1 : l.opacity) * 255), visible: l.visible !== false, clip: !!clipBase(L, i), blend: blendKey(l.blend), locked: !!l.locked, lockA: !!l.lockA });
    await tick();
  }
  shut();
  const flat = await flatten(c); if (strip) n += clearStealth(flat);
  const parts = writePsd({ w: c.w, h: c.h, layers: out, composite: flat.getContext('2d').getImageData(0, 0, c.w, c.h).data });
  return { blob: new Blob(parts, { type: 'image/vnd.adobe.photoshop' }), adj, n };
}
// list = 내보낼 그림판들 (없으면 지금 그림판). 한 장이면 파일 하나, 여러 장이면 고른 폴더나 ZIP.
// meta = NAI 정보 'strip' | 'keep' (없으면 그림판 내보내기의 마지막 선택, 처음에는 지우기)
export async function exportPsd(list, meta) {
  const strip = (meta || (settings.get('meta') === 'keep' ? 'keep' : 'strip')) !== 'keep';
  list = (Array.isArray(list) && list.length ? list : [canvasOf()]).filter(Boolean); if (!list.length) { toast('열린 그림판이 없어요.'); return false; }
  if (exportGuard.ask && !await exportGuard.ask(list)) return false;
  const b = busy('PSD를 만드는 중이에요.'), files = []; let adj = 0, n = 0;
  try {
    for (const [i, c] of list.entries()) {
      const say = list.length > 1 ? ` (그림판 ${i + 1} / ${list.length})` : '', r = await psdOf(c, (k, m) => b.set(`PSD를 만드는 중이에요. 레이어 ${k + 1} / ${m}${say}`), strip); adj += r.adj; n += r.n;
      let name = fileSafe(c.name) + '.psd', k = 2; while (files.some(f => f.name.toLowerCase() === name.toLowerCase())) name = `${fileSafe(c.name)}(${k++}).psd`;
      files.push({ name, blob: r.blob });
    }
  } catch (e) { b.done(e && e.code === 'big' ? 'PSD로 담기에는 그림이 너무 커요. 그림판 크기나 레이어 수를 줄여 주세요.' : `PSD를 만들지 못했어요. (${String((e && e.message) || e).slice(0, 80)})`, 'err'); return false; }
  b.done('');
  const nai = strip ? (n || list.some(c => (originOf(c) || {}).meta) ? ' NAI 정보는 지웠어요.' : '') : list.some(c => (originOf(c) || {}).meta) ? ' PSD에는 프롬프트 글 칸이 담기지 않아요.' : '';
  const tail = nai + (adj ? ' 보정 레이어와 전체 보정은 레이어로 담지 못해서 미리 보기 그림에만 들어 있어요.' : '');
  if (files.length === 1) { if (!await download(files[0].blob, files[0].name)) return false; toast(`'${files[0].name}'로 내보냈어요.${dlWhere()} 포토샵·클립 스튜디오 같은 프로그램에서 레이어째 열려요.` + tail); return true; }
  const r = await saveFiles(files, fileSafe(state.project.name) + ' PSD.zip'); if (!r) return false;
  toast((r === 'dir' ? `PSD ${files.length}개를 고른 폴더에 저장했어요.` : `PSD ${files.length}개를 ZIP으로 묶어 저장했어요.` + dlWhere()) + tail); return true;
}
// 내보내기 창에 넣는 줄: 고른 범위 그대로 PSD로 (창은 닫아요). getMeta() = 창의 NAI 정보 칸 ('strip'이면 숨은 프롬프트도 지워요)
export const psdRow = (getList, getMeta) => h('div.field', null, h('span.field-name.w', { style: 'min-width:58px' }, 'PSD'),
  h('button.btn.small', { title: '레이어를 합치지 않고 그대로 담아요. 포토샵·클립 스튜디오 같은 프로그램에서 이어서 고칠 수 있어요. 위의 형식·크기·화질과는 상관없이 원래 크기로 만들고, NAI 정보 칸은 따라요.', onclick: e => { const list = getList(), meta = getMeta && getMeta(), d = e.target.closest('.dlg'), x = d && [...d.querySelectorAll('button')].find(n => n.textContent === '취소'); if (x) x.click(); exportPsd(list, meta); } }, '레이어째 PSD로 내보내기'), h('span.field-unit', null, 'PSD = 포토샵 파일 (레이어를 그대로 담아요)'));   // 어려운 말 풀이 (검수 105)
// 명령은 image.js가 파일 메뉴의 내보내기 명령들 바로 뒤에 올려요 (메뉴 차례가 등록 차례라서)
export function psdCmds(addCmd) {
  const inImage = () => settings.get('room') === 'image';
  addCmd({ id: 'file.exportPsd', title: 'PSD로 내보내기 (레이어째)', menu: '파일', group: 'out', room: 'image', words: '포토샵 photoshop 클립 스튜디오 csp 레이어 저장 export psd', enabled: () => !!canvasOf() && inImage(), run: () => exportPsd() });
  addCmd({ id: 'file.openPsd', title: 'PSD 열기… (레이어째 새 그림판)', menu: '파일', group: 'out', room: 'image', words: '포토샵 photoshop 클립 스튜디오 csp 레이어 불러오기 가져오기 import psd', enabled: inImage, run: pickPsd });
}
