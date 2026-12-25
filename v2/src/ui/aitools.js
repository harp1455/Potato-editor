// AI 도구: 인물만 고르기, 배경 지우기, 인물·배경 나누기, 화질 키우기. 팩이 없으면 받는 법을 안내해요.
import { h } from './dom.js';
import { state, commit, emit, onChange, history, canvasOf, layerOf as selLayer, addMedia, ensureBitmap, uid } from '../core/store.js';   // selLayer: 실제로 고른 레이어 (AI 결과 레이어 자체를 다룰 때)
import { addCmd, run, cmd, labOn } from '../core/cmd.js';
import { MAN, PACK_PAGE, PACK_URL, canDownload, missingFiles, packGet, packAdd, packState, packDel, packDrop, packErrText, packsInFlight, idsOfPack, mb, packDirOf, movePacks } from '../core/packs.js';
import { runJob, stopJob, check, aiErrText, takeAiNote, aiDevice, charMask, upscale, samMask, jobs, aiReset, aiFree, aiHeld, fileIdOf, peopleMasks, splitPieces, aiHooks } from '../core/ai.js';
import { openSplit } from './peoplesplit.js';
import PARTS_SERVER from '../../tools/potato_parts_server.py';
import { download, zipList } from '../core/files.js';
import { sel, selFor, selMask, selBounds } from '../core/select.js';
import { fillHole, legacyAi, aiLine } from '../legacy/shim.js';
import { settings } from '../core/settings.js';
import { showPanel } from './dock.js';
import { h as H } from './dom.js';
import { flatten, samPick, layerFromBlob, layerPic, selInLayer, fit, picLayer } from '../rooms/image.js';
import { dialog, toast, busy, confirmBox } from './overlay.js';
import { jo } from '../core/josa.js';
import { registerCzCmds, censorHere, basePic } from './czreview.js';
import { registerCoverFit } from './coverfit.js';
import { registerCutAi } from './aicut.js';
import { syncMine, registerCzLearn, minePane, mineReady } from './czlearn.js';
import { rigPane, registerRigModels } from './rigmodels.js';

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// 미리 보기에 그릴 때 레이어처럼 뒤집어요 (보이는 그대로)
const flipped = (g, l, w, hh, f) => { g.save(); g.translate(l.flipX ? w : 0, l.flipY ? hh : 0); g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1); f(); g.restore(); };
const png = c => new Promise(r => c.toBlob(r, 'image/png'));
const mediaOf = l => state.project.media.find(m => m.id === l.mediaId);
const base = n => n.replace(/\.[a-z0-9]+$/i, '');
// AI 그림 도구가 다룰 레이어 (picLayer): 붓 자국·흰칠 레이어가 골라져 있으면 그 아래 그림을 다뤄요.
// 글자 레이어도 그래요: 글자는 다시 고치면 글자 모양대로 새로 그려져서 AI 결과(화질·배경 지우기·선화)가 사라져요. 8.x도 AI는 그림에만 했어요.
// 글자 위·아래에 그림 레이어가 없으면 없음 (AI 명령이 꺼져요)
// 대신 고를 때는 AI 결과 레이어(선화·거리 흐림 등)보다 원래 그림을 먼저 골라요: 그림·선화·흰칠·글자 차례에서 글자를 고른 채 배경 지우기를 누르면 선화가 아니라 그림에 해요
const textLike = l => !!(l && l.text), aiRes = x => !!(x.link && x.link.me === x.id);
export function layerOf() {
  const s = selLayer(), l = picLayer(), c = canvasOf(); if (!c || !l || !s || (l === s && !textLike(l))) return l;   // 그림 레이어를 직접 골랐으면 그것
  const i = c.layers.indexOf(s), pic = x => !x.paint && !x.cover && !textLike(x) && x.visible;
  const near = [...c.layers.slice(0, i)].reverse().concat(c.layers.slice(i + 1)).filter(pic);   // 가까운 아래부터, 그다음 위
  return near.find(x => !aiRes(x)) || near[0] || null;
}

function pickPackFiles() {
  return new Promise(res => { const i = h('input', { type: 'file', multiple: true, accept: '.gz,.zip' }); i.onchange = () => res([...i.files]); i.oncancel = () => res([]); i.click(); });
}
// 받은 팩 파일을 ZIP 하나로 묶어 놓아도 돼요: ZIP 속 .gz 파일을 꺼내요 (검수 54). ZIP이 아닌 것은 그대로
async function unpackZips(fs) {
  const out = [];
  for (const f of fs) {
    if (!/\.zip$/i.test(f.name)) { out.push(f); continue; }
    try { for (const e of await zipList(f)) { const n = e.name.split('/').pop(); if (/\.gz$/i.test(n)) out.push(new File([await e.blob()], n)); } } catch (_) { out.push(f); }   // 못 읽는 ZIP은 맞지 않는 파일로 알려요
  }
  return out;
}
// 팩 받기: AI 작업 줄(상태 줄)에 진행이 보이고, 거기서 멈출 수 있어요. 받는 동안에도 되돌리기와 다른 일은 그대로 돼요
async function fetchPacks(ids, label) {
  try {
    const r = await runJob('AI 팩 받기', async (j, say) => {
      say(`${label}${jo(label, '을/를')} 받는 중`, 0);
      await packGet(ids, (n, t) => say(`${label}: ${mb(n)} / ${mb(t)}`, t ? n / t : 1), j.signal);
      return true;
    }, { hold: false, ai: false, errText: packErrText, retry: () => fetchPacks(ids, label) });
    if (!r) { toast('AI 팩 받기를 멈췄어요.' + (window.__TAURI__ ? ' 받던 파일 하나는 뒤에서 마저 받아 둬요.' : '')); return false; }
  } catch (e) { toast(e.message || packErrText(e), 'err'); return false; }
  return !(await missingFiles(ids)).length;
}
// 받기 창 첫 문장의 앞: '모델을 살펴보려면 '처럼 '…려면'으로 끝나면 그대로, 아니면 '이 기능에는'을 붙여요 (검수 53: '…려면 이 기능에는'이 어색했어요)
const lead = why => (/려면 $/.test(why) ? why : `${why}이 기능에는 `);
// 필요한 팩이 다 있는지 보고, 없으면 받거나 넣게 해요. 준비되면 true
export const ensurePacks = (models, why) => ensureModels(['czWasm', ...models.map(fileIdOf)], why);
// packs = 모델 파일 이름(id)들, why = 받기 창 앞에 붙일 까닭 (깨진 팩을 지웠을 때 등), own = 설정의 팩 칸에서 바로 연 것
export async function ensureModels(packs, why = '', own = false) {
  let miss = await missingFiles(packs);
  if (!miss.length) return true;
  const names = [...new Set(miss.map(f => MAN.packs[f.pack].label))].join(', '), size = mb(miss.reduce((a, f) => a + f.size, 0));
  if (canDownload()) {
    // 다른 기능이 벌써 받고 있으면 다시 묻지 않고 같이 기다려요
    const busyNow = packsInFlight(miss.map(f => f.id)).length === miss.length;
    if (!busyNow && !await confirmBox('AI 팩 받기', `${lead(why)}${names}(${size})${jo(names, '이/가')} 필요해요. 한 번 받아 두면 계속 쓸 수 있어요. 받는 동안에도 다른 일을 할 수 있어요.`, '받기')) return false;
    if (busyNow) toast(`${names}${jo(names, '을/를')} 벌써 받고 있어요. 다 받으면 이어서 해요.`);
    if (await fetchPacks(packs, names)) return true;
    if (window.__TAURI__) return false;
    miss = await missingFiles(packs); if (!miss.length) return true;
  }
  // 직접 넣기: 브라우저는 깃허브의 큰 파일을 바로 받을 수 없어서, 내려받은 파일을 넣어 줘야 해요
  return new Promise(res => {
    const list = h('ul.pack-files'), note = h('p.set-note', { role: 'status' });
    // 파일 이름을 누르면 그 파일만 바로 받아져요 (릴리스 페이지에서 25개 중에 찾지 않아도 돼요)
    const draw = () => list.replaceChildren(...miss.map(f => h('li', null, h('a', { href: PACK_URL + f.file, target: '_blank', rel: 'noopener', title: '눌러서 이 파일 받기' }, h('code', null, f.file)), h('span', null, mb(f.size)))));
    draw();
    // 팩 파일을 묶은 ZIP 하나가 릴리스에 있으면(packs.json 팩의 "zip": 파일 이름, "zipSize": 크기) 그것 하나만 받으면 돼요 (검수 54). 받은 ZIP은 풀지 않고 그대로 넣어요
    const zips = (ps => ps.every(p => p && p.zip) ? ps : [])([...new Set(miss.map(f => f.pack))].map(p => MAN.packs[p]));
    const one = zips.length ? h('div.btn-row', null, ...zips.map(p => h('a.btn.primary', { href: PACK_URL + p.zip, target: '_blank', rel: 'noopener', 'data-act': 'packZip' }, `${p.label} 한 번에 받기 (ZIP 하나${p.zipSize ? ', ' + mb(p.zipSize) : ''})`))) : null;
    const add = async fs => {
      fs = (await unpackZips(fs)).filter(f => /\.gz$/i.test(f.name)); if (!fs.length) { note.textContent = '.gz로 끝나는 팩 파일이나, 그 파일들을 묶은 ZIP을 넣어 주세요.'; return; }
      note.textContent = '파일을 확인하는 중이에요.';
      const r = await packAdd(fs); miss = await missingFiles(packs); draw();
      note.textContent = (r.added.length ? `${r.added.length}개를 넣었어요. ` : '') + (r.bad.length ? `${r.bad.join(', ')}${jo(r.bad.at(-1), '은/는')} 맞는 팩 파일이 아니거나 덜 받아진 파일이에요. ` : '') + (miss.length ? '' : '모두 준비됐어요.');
      if (!miss.length) setTimeout(() => d.close(), 700);
    };
    const box = h('div.pack-drop', {
      ondragover: e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); box.style.outline = '2px dashed var(--potato)'; } },
      ondragleave: e => { if (!box.contains(e.relatedTarget)) box.style.outline = ''; },
      ondrop: e => { e.preventDefault(); e.stopPropagation(); box.style.outline = ''; add([...e.dataTransfer.files]); } },
      h('p.dlg-text', null, `${own ? `${names}${jo(names, '을/를')} 넣어요.` : `${lead(why)}${names}${jo(names, '이/가')} 필요해요.`} HTML판은 팩을 스스로 받을 수 없어서 파일을 직접 받아 넣어야 해요. 한 번 넣으면 이 브라우저에 보관돼요. 설치판에서는 단추 하나로 받아져요.`),
      one ? h('ol.set-note', { style: 'margin:4px 0 8px;padding-left:20px' }, h('li', null, `'한 번에 받기'를 눌러 ZIP 하나를 받아요. 풀지 않아도 돼요.`), h('li', null, "받은 ZIP을 이 창에 끌어다 놓거나 '받은 파일 넣기'로 넣어요. 파일을 하나씩 받으려면 아래 이름을 눌러요.")) : null, one,
      one ? null : h('ol.set-note', { style: 'margin:4px 0 8px;padding-left:20px' }, h('li', null, miss.length > 1 ? `아래 파일 이름 ${miss.length}개를 하나씩 눌러 모두 받아요. 이름은 어려워도 바꾸지 마세요.` : '아래 파일 이름을 눌러 받아요. 이름은 바꾸지 마세요.'),
        h('li', null, miss.length > 1 ? `받은 파일 ${miss.length}개를 한꺼번에 골라 이 창에 끌어다 놓거나 '받은 파일 넣기'로 넣어요. 하나씩 넣지 않아도 돼요. ZIP 하나로 묶어 넣어도 돼요.` : "받은 파일을 이 창에 끌어다 놓거나 '받은 파일 넣기'로 넣어요.")),
      list,
      h('div.btn-row', null, h('a.btn', { href: PACK_PAGE, target: '_blank', rel: 'noopener' }, '팩 받는 곳 열기'),
        h('button.btn.primary', { onclick: async () => { const fs = await pickPackFiles(); if (fs.length) add(fs); } }, '받은 파일 넣기')),
      note);
    const d = dialog({ title: 'AI 팩 넣기', wide: true, onClose: async () => res(!(await missingFiles(packs)).length), body: box, buttons: [{ label: '닫기' }] });
  });
}

// AI 작업 패널 보이기 (없으면 붙이고, 있으면 그 탭으로)
export function showJobs() { showPanel('jobs'); }   // 작업 칸이 없는 작업실에서는 AI 칸 안의 작업 목록을 보여요
// 결과를 넣기 직전: 멈췄으면 그만두고, 그 사이 그림판·레이어가 없어졌거나 다른 작업을 열었으면 넣지 않아요 (엉뚱한 곳에 들어가지 않게)
// swap: 레이어 그림을 바꿔 끼우는 일. 그 사이 다른 일(배경 지우기·화질 키우기 등)이 이 레이어 그림을 먼저 바꿨으면, 옛 그림으로 만든 결과로 덮어쓰지 않아요
export const ready = (j, c, l, swap) => {
  check(j); if (!c || !state.project.canvases.includes(c) || (l && !c.layers.includes(l))) throw new Error('그 사이 그림판이나 레이어가 바뀌어서 결과를 넣지 않았어요. 다시 해 주세요.');
  if (swap && l && j.m0 && l.mediaId !== j.m0) throw new Error('그 사이 다른 일이 이 레이어 그림을 먼저 바꿔서, 예전 그림으로 만든 결과는 넣지 않았어요. 다시 해 주세요.');
};
// 팩을 기다리는 중인 일 (받는 사이 같은 명령을 또 눌러도 두 번 돌지 않게)
const waiting = new Set();
// AI 일 하나: 팩 확인 → 작업 줄에서 돌리기. 같은 대상에 같은 일이 도는 중이면 다시 시작하지 않고 그 작업을 보여 줘요
// fn(j, say, c, l): c·l은 명령을 누른 때의 그림판과 레이어예요 (팩을 받는 사이 다른 레이어를 골라도 처음 것에 해요)
// at: 정해 둔 대상 { c, l } ('다시 하기', 창에서 고른 레이어). 되돌리기로 작업이 새로 읽혔어도 같은 id로 찾고, 없어졌으면 다른 레이어에 하지 않아요
// many: 겹쳐 돌아도 되는 일 ('AI로 고르기'는 점을 찍을 때마다 새로 따고, 마지막 것이 남아요). packs가 null이면 AI 팩을 안 쓰는 일
// own: 이 일이 만드는 결과 레이어의 종류. 그 결과(또는 흰칠) 레이어를 고른 채 하면 그 아래 원래 그림에 해요 (다시 하면 그 결과를 바꿔요)
export async function job(title, packs, fn, at, many, own) {
  let c, l0;
  if (at) {
    c = (at.c && state.project.canvases.find(x => x.id === at.c.id)) || null; l0 = at.l ? (c && c.layers.find(x => x.id === at.l.id)) || null : null;
    if (!c || (at.l && !l0)) { toast(`${title}: 할 그림판이나 레이어가 없어졌어요. 레이어를 골라서 다시 해 주세요.`, 'err'); return; }
  } else { c = canvasOf(); l0 = layerOf(); }
  const k0 = !at && l0 && l0.link && !l0.link.free && l0.link, under = k0 && (k0.kind === 'censor' || k0.kind === own) && c.layers.find(x => x.id === k0.of);
  const l = under || l0, key = title + ':' + (l ? l.id : c ? c.id : ''), again = () => job(title, packs, fn, { c, l }, many);
  const now = !many && (jobs.find(o => o.state === 'run' && o.key === key) || waiting.has(key));
  if (now) { toast(`'${title}' 작업이 벌써 돌고 있어요. 진행은 아래 상태 줄이나 AI 작업 패널에서 봐요.`); showJobs(); return; }
  if (packs) { if (!many) waiting.add(key); try { if (!await ensurePacks(packs)) return; } finally { waiting.delete(key); } }
  try { await runJob(title, (j, say) => { j.m0 = l && l.mediaId; return fn(j, say, c, l); }, { key, retry: again, ai: !!packs }); const n = takeAiNote(); if (n) toast(n); }
  catch (e) {
    const code = String(e.orig || e.message || '');
    if (/memory|allocation/i.test(code)) aiReset();
    // 깨진 팩: 그 파일을 지우고 다시 받게 해요. 다 받으면 하던 일을 이어서 해요
    if (/^badpack:/.test(code)) { const id = code.slice(8); await packDrop(id); aiReset(); if (await ensureModels([id], `${e.message.replace(/ 지우고 다시 받아 주세요\.$/, '')} 깨진 파일은 지웠어요. `)) again(); return; }
    toast(`${title}: ${e.message || aiErrText(e) || '실패했어요'}`, 'err');
  }
}
// 레이어의 그림을 바꿔 끼워요 (원본은 보관함에 남아서 되돌릴 수 있어요)
// 글자 레이어였으면 이제 그림 레이어가 돼요 (image.js의 textToPic처럼): 글자 정보를 남기면 나중에 글자를 고칠 때 AI 결과를 덮어써요
async function swapImage(l, canvas, tag, { hidden = true, rescale = 1 } = {}) {
  const m = mediaOf(l), nm = await addMedia(new File([await png(canvas)], `${base(m.name)} ${tag}.png`, { type: 'image/png' }), m.folder || null, hidden ? { hidden: true } : {});
  l.mediaId = nm.id; l.scale /= rescale; delete l.text; await ensureBitmap(nm.id);
}
// 그림을 조각 레이어로 나눈 뒤: 원래 레이어에 이어진 자동 흰칠을 흰칠 자리를 가장 많이 그린 조각에 이어요 (인물을 옮기면 흰칠도 따라가게).
// parts = [[조각 레이어, 조각 윤곽(그림 크기)] …]. 조각들은 원래 레이어와 같은 자리·크기라서 흰칠 자리는 그대로예요. 어느 조각에도 안 걸치면 그대로 둬요
async function czTo(c, l, parts) {
  for (const x of c.layers) if (x.link && x.link.of === l.id && x.link.kind === 'censor' && x.link.me === x.id) {
    const b = await ensureBitmap(x.mediaId); if (!b) continue; let best = null, top = 0;
    for (const [n, m] of parts) { const t = mk(128, 128), g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(m, 0, 0, 128, 128); g.globalCompositeOperation = 'destination-in'; g.drawImage(b, 0, 0, 128, 128); const d = g.getImageData(0, 0, 128, 128).data; let v = 0; for (let i = 3; i < d.length; i += 4) v += d[i]; if (v > top) { top = v; best = n; } }
    if (best) x.link.of = best.id;
  }
}
export const cut = (bmp, mask, invert) => { const c = mk(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0); g.globalCompositeOperation = invert ? 'destination-out' : 'destination-in'; g.drawImage(mask, 0, 0, c.width, c.height); return c; };

// ---- AI 결과 레이어: 원래 레이어와 같은 자리(옮기기·크기·돌리기·뒤집기)에 올리고, 한 그림처럼 함께 움직여요 ----
// n을 l의 자리에 놓아요. w = n 그림의 가로 (n 그림은 l 그림과 같은 비율이에요). baked = 뒤집기를 그림에 이미 입힌 결과 (layerLook으로 만든 것)
export const placeLike = (n, l, w, baked) => Object.assign(n, { x: l.x, y: l.y, scale: l.scale * mediaOf(l).w / w, rot: l.rot || 0, flipX: !baked && !!l.flipX, flipY: !baked && !!l.flipY });
const geo = l => { const m = l && mediaOf(l); return m ? [l.x, l.y, m.w * l.scale, l.rot || 0, l.flipX ? 1 : 0, l.flipY ? 1 : 0, m.h / m.w] : null; };
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < (i === 6 ? 0.02 : 0.5));
// 결과를 원래 레이어 위에 같은 자리로 올려요 (원본은 그대로라 끄고 켜며 견줄 수 있어요). 같은 일(kind)의 예전 결과가 있으면 그 레이어를 새 결과로 바꿔요 (8.x처럼 겹겹이 쌓이지 않게)
// n.link = { of: 원래 레이어 id, kind, me: 결과 레이어 자기 id(복제한 레이어는 달라서 이어짐이 풀려요), at: 원래 레이어의 마지막 자리, free: 따로 움직이기 }
// o: keep(예전 결과를 두고 새로 쌓기), link(false면 함께 움직이지 않기), baked(뒤집기를 이미 입힌 그림), look(원래 레이어의 보정·투명도·섞는 법도 따르기: 원래 그림을 대신하는 결과),
//    hidden(보관함 목록에서 숨기기, 기본 true), folder, w(pic이 파일일 때 가로), fresh(예전 결과가 따로 움직였어도 원래 레이어 자리에 놓고 다시 함께 움직이기: 자동 흰칠)
export async function overlay(c, l, pic, name, kind, o = {}) {
  const blob = pic instanceof Blob ? pic : await png(pic), w = o.w || pic.width, hidden = o.hidden !== false;
  let n = !o.keep && c.layers.find(x => x.link && x.link.of === l.id && x.link.kind === kind && x.link.me === x.id);
  const was = !o.fresh && n && n.link.free && { x: n.x, y: n.y, rot: n.rot, flipX: n.flipX, flipY: n.flipY, wd: mediaOf(n).w * n.scale };
  if (n) { const m = await addMedia(new File([blob], name + '.png', { type: 'image/png' }), o.folder || null, hidden ? { hidden: true } : {}); await ensureBitmap(m.id); n.mediaId = m.id; n.name = name; n.visible = true; }
  else {
    const s0 = state.project.sel; n = await layerFromBlob(c, blob, name, { hidden, folder: o.folder || null }); c.layers.splice(c.layers.indexOf(n), 1);
    // 원래 그림을 대신하는 결과(look: 거리 흐림)는 원래 레이어 바로 위, 덧얹는 결과(선화 등)는 그 레이어의 결과들 위에 놓되 흰칠보다는 아래,
    // 흰칠은 맨 위예요: 흰칠한 뒤에 딴 선화가 흰칠 위로 올라가면 가린 곳의 선이 다시 보여요
    const cz = x => x.link.kind === 'censor';
    let at = c.layers.indexOf(l); if (!o.look) while (at + 1 < c.layers.length && c.layers[at + 1].link && c.layers[at + 1].link.of === l.id && (kind === 'censor' || !cz(c.layers[at + 1]))) at++;
    c.layers.splice(at + 1, 0, n); if (l.group) n.group = l.group; state.project.sel = state.project.activeCanvas === c.id ? n.id : s0;   // 묶음 속 레이어의 결과는 그 묶음에. 새 레이어를 골라요 (흰칠은 바로 가리기 붓·지우개로 고쳐요)
  }
  if (was) { const { wd, ...pos } = was; Object.assign(n, pos, { scale: wd / w }); }   // 따로 움직이던 결과는 놓아 둔 자리 그대로
  else placeLike(n, l, w, o.baked);
  if (o.link === false) delete n.link; else n.link = { of: l.id, kind, me: n.id, at: geo(l), ...(was ? { free: true } : {}) };
  if (o.look) { n.opacity = l.opacity; n.blend = l.blend || ''; if (l.adj) n.adj = JSON.parse(JSON.stringify(l.adj)); else delete n.adj; }
  return n;
}
// 함께 움직이기: 원래 레이어를 옮기거나 키우거나 돌리거나 뒤집으면 결과 레이어가 따라가고, 결과 레이어를 움직이면 원래 레이어도 같이 움직여요.
// (옮기기 도구는 맨 위 레이어를 잡아요. 흰칠 레이어만 옮겨져서 가린 곳이 드러나는 일이 없어요.) 따로 움직이려면 레이어 메뉴의 '원래 레이어와 함께 움직이기'를 꺼요
const GEO = ['x', 'y', 'scale', 'rot', 'flipX', 'flipY'];
function follow() {
  const c = canvasOf(); if (!c) return; let moved = false;
  for (const n of c.layers) {
    const k = n.link; if (!k) continue;
    if (k.me !== n.id) { delete n.link; continue; }   // 복제한 결과 레이어는 따로 움직여요
    const l = k.free ? null : c.layers.find(x => x.id === k.of), a = geo(l), b = geo(n); if (!a || !b) continue;
    if (Math.abs(a[6] - b[6]) > 0.02) { delete n.link; continue; }   // 한쪽 모양이 바뀌었으면(잘라 내기 등) 더는 함께 움직이지 않아요
    if (same(a, b)) { if (!same(k.at, a)) k.at = a; continue; }
    const [t, s] = same(k.at, a) && !l.locked ? [l, n] : [n, l];   // 결과만 움직였으면 원래 레이어가 따라오고, 그 밖에는 결과가 원래 레이어를 따라가요
    placeLike(t, s, mediaOf(t).w); k.at = geo(l); moved = true; amend(c, s, [t, n]);
  }
  if (moved) emit();
}
// 따라 움직인 것을 방금 쌓인 되돌리기 기록에도 넣어요 (뒤집기처럼 한 번에 끝나는 일은 기록이 먼저 쌓여서, 따라간 자리가 빠지지 않게).
// 끄는 중이면(기록에 있는 s의 자리가 지금과 다르면) 끝날 때 쌓이는 기록에 함께 들어가니 그대로 둬요
function amend(c, s, ls) {
  const it = history.items[history.at], sc = it && it.snap.canvases.find(x => x.id === c.id), ss = sc && sc.layers.find(x => x.id === s.id);
  if (!ss || !same(geo(ss), geo(s))) return;
  for (const t of ls) { const st = sc.layers.find(x => x.id === t.id); if (!st) continue; for (const f of GEO) st[f] = t[f]; if (t.link) st.link = JSON.parse(JSON.stringify(t.link)); }
}
// 바탕 그림(그림판을 다 덮는 레이어)의 화질을 k배로 키웠으면 그림판도 k배로 키워요 (8.x처럼). 다른 레이어와 안내선, 고른 곳도 같은 비율로 따라가요.
// 그래서 내보내는 그림이 실제로 커져요. 그림판을 다 덮지 않는 레이어면 레이어 그림만 키우고 false
export function growWith(c, l, k) {
  const m = mediaOf(l), r = l.rot || 0; if (!m || k <= 1 || r % 90) return false;
  const w = m.w * l.scale, hh = m.h * l.scale, [sw, sh] = r % 180 ? [hh, w] : [w, hh], cx = l.x + w / 2, cy = l.y + hh / 2;
  if (cx - sw / 2 > 1 || cy - sh / 2 > 1 || cx + sw / 2 < c.w - 1 || cy + sh / 2 < c.h - 1) return false;
  const nw = Math.round(c.w * k), nh = Math.round(c.h * k);
  c.layers.forEach(o => { o.x *= k; o.y *= k; o.scale *= k; });
  if (c.lines) c.lines = { v: (c.lines.v || []).map(x => x * k), h: (c.lines.h || []).map(y => y * k) };
  if (sel.id === c.id && sel.cv) { const t = mk(nw, nh); t.getContext('2d').drawImage(sel.cv, 0, 0, nw, nh); sel.cv = t; sel.w = nw; sel.h = nh; sel.rev++; }
  c.w = nw; c.h = nh; return true;
}
// 레이어가 '보이는 그대로'인 그림: 가림막·보정·뒤집기까지 입히고, 자리·크기·돌리기는 빼요 (레이어 그림 크기)
export async function layerLook(l) { const m = mediaOf(l); if (l.maskId) await ensureBitmap(l.maskId); return flatten({ w: m.w, h: m.h, layers: [{ ...l, x: 0, y: 0, scale: 1, rot: 0, opacity: 1, blend: '', visible: true }] }); }
// AI로 고르기(SAM)가 읽은 그림을 알아보는 이름: 그림판과 레이어 상태가 같으면 그림을 다시 읽지 않아요
const samKey = (c, ls) => 'v2:' + c.id + ':' + c.w + 'x' + c.h + ':' + JSON.stringify(c.adj || 0) + ':' + ls.map(l => [l.id, l.mediaId, l.maskId, l.x, l.y, l.scale, l.rot, l.flipX, l.flipY, l.visible, l.opacity, l.blend, JSON.stringify(l.adj || 0)].join(',')).join('|');
// 가리기 붓의 '끌어서 윤곽 따기': 흰칠·그리기 레이어는 빼고 읽어요. 칠할 때마다 그 레이어가 바뀌어도 그림을 다시 읽지 않아서, 여러 곳을 연달아 끌면 두 번째부터 바로 나와요
export async function outlineMask(c, box, j, say) { const ls = c.layers.filter(l => !l.paint && !l.cover); return samMask(await flatten({ ...c, layers: ls }), samKey(c, ls), [], box, j, say); }
// 명령을 누른 뒤 창을 연 채 기다리는 사이 그림판이나 레이어가 없어졌는지
const alive = (c, l) => !!c && state.project.canvases.includes(c) && (!l || c.layers.includes(l));

const hasCanvas = () => !!canvasOf(), hasLayer = () => !!layerOf() && !layerOf().locked;
export function registerAiCmds(openPacks) {
  addCmd({ id: 'ai.bgSelect', title: '인물만 고르기', menu: 'AI', words: '누끼 배경 선택 캐릭터', enabled: hasCanvas, run: () => job('인물만 고르기', ['isnet'], async (j, say, c, l) => {
    const mask = await charMask(await flatten(c, l ? l.id : null), j, say);
    ready(j, c); selFor(c); selMask('new', mask);
  }) });
  // 'AI로 고르기' 도구가 부르는 명령: 찍어 둔 점·상자로 외곽선을 따서 고른 곳으로
  addCmd({ id: 'sel.sam', title: '', run: () => job('AI로 고르기', ['samE', 'samD'], async (j, say, c) => {
    const pick = samPick; if (!c || !pick) return;
    const m = await samMask(await flatten(c), samKey(c, c.layers), pick.pts, pick.box, j, say); ready(j, c); selFor(c); selMask('new', m);
  }, null, true) });
  // AI 지우개: 고른 곳을 둘레에 어울리게 메워요. 고른 곳 둘레만 잘라서 처리하니 큰 그림에서도 또렷해요
  addCmd({ id: 'ai.erase', title: '고른 곳을 AI로 지우기', menu: 'AI', group: 'erase', words: '지우개 메우기 인페인트 lama', enabled: () => !!canvasOf() && sel.any, run: () => job('AI로 지우기', ['lama'], async (j, say, c) => {
    const b = selBounds(); if (!b) return;
    const pad = Math.max(48, Math.round(Math.max(b.w, b.h) * 0.6)), x0 = Math.max(0, b.x - pad), y0 = Math.max(0, b.y - pad), x1 = Math.min(c.w, b.x + b.w + pad), y1 = Math.min(c.h, b.y + b.h + pad), W = x1 - x0, H = y1 - y0;
    const img = mk(W, H), g = img.getContext('2d', { willReadFrequently: true }); g.drawImage(await flatten(c), -x0, -y0);
    const m = mk(W, H), mg = m.getContext('2d', { willReadFrequently: true }); mg.filter = `blur(${Math.max(1, Math.round(Math.max(W, H) / 300))}px)`; mg.drawImage(sel.cv, -x0, -y0);
    const px = g.getImageData(0, 0, W, H).data, md = mg.getImageData(0, 0, W, H).data, hole = new Float32Array(W * H);
    for (let i = 0; i < hole.length; i++) hole[i] = Math.min(1, md[i * 4 + 3] / 255 * 2.2);   // 가장자리를 조금 넉넉하게
    say('둘레에 어울리게 메우는 중', 0.3);
    const r = await fillHole(px, hole, W, H, j);
    const out = new ImageData(new Uint8ClampedArray(r.px), W, H); for (let i = 0; i < hole.length; i++) out.data[i * 4 + 3] = Math.round(hole[i] * 255);
    g.clearRect(0, 0, W, H); g.putImageData(out, 0, 0);
    ready(j, c); await layerFromBlob(c, await png(img), '지운 자리', { x: x0, y: y0, hidden: true }); commit('AI로 지우기');
  }) });
  addCmd({ id: 'ai.bgCut', title: '배경 지우기', menu: 'AI', words: '누끼 투명', enabled: hasLayer, run: () => job('배경 지우기', ['isnet'], async (j, say, c, l) => {
    const bmp = await layerPic(l), mask = await charMask(bmp, j, say);
    ready(j, c, l, true); await swapImage(l, cut(bmp, mask), '배경 지움'); commit('배경 지우기');
  }) });
  addCmd({ id: 'ai.people', title: '사람별로 나누기 (조각 골라서)…', menu: 'AI', words: '사람 캐릭터 분리 두 명 여러 명 인물 겹친', enabled: hasLayer, run: () => job('사람별로 나누기', ['isnet', 'samE', 'samD', 'detP', 'detH', 'detN'], async (j, say, c, l) => {
    const bmp = await layerPic(l), name = l.name, S = await splitPieces(bmp, j, say);
    if (!S.pieces.length) { toast('인물을 찾지 못했어요.'); return; }
    ready(j, c, l);
    openSplit(S, '사람별로 나누기', async masks => {
      if (!state.project.canvases.includes(c) || !c.layers.includes(l) || l.mediaId !== j.m0) { toast('그 사이 그림판이나 레이어가 바뀌어서 나누지 않았어요. 다시 해 주세요.', 'err'); return; }
      const all = document.createElement('canvas'); all.width = S.W; all.height = S.H; const ag = all.getContext('2d'); let at = c.layers.indexOf(l);
      for (const [i, m] of masks.entries()) { ag.drawImage(m, 0, 0); const n = { ...l, ...(l.adj ? { adj: { ...l.adj } } : {}), id: uid('l'), name: `${name} 사람 ${i + 1}` }; await swapImage(n, cut(bmp, m), '사람'); c.layers.splice(++at, 0, n); }
      await swapImage(l, cut(bmp, all, true), '배경'); l.name = name + ' 배경'; await czTo(c, l, masks.map((m, i) => [c.layers[c.layers.indexOf(l) + 1 + i], m])); commit('사람별로 나누기'); toast(`사람 ${masks.length}명을 따로 레이어로 나눴어요.`);
    });
  }) });
  addCmd({ id: 'ai.peopleAuto', title: '인물별로 레이어 나누기 (전신 그림, 자동)', menu: 'AI', words: '사람 캐릭터 분리 두 명 여러 명 인스턴스', enabled: hasLayer, run: () => job('인물별로 나누기', ['isnet', 'people'], async (j, say, c, l) => {
    const bmp = await layerPic(l), name = l.name, ppl = await peopleMasks(bmp, j, say);
    ready(j, c, l, true);
    if (ppl.length < 2) { toast('인물을 두 명 이상 찾지 못했어요. 몸 전체가 보이는 그림에서 잘 되고, 얼굴이나 몸 일부만 크게 나온 그림은 못 찾는 일이 많아요.'); return; }
    const all = document.createElement('canvas'); all.width = bmp.width; all.height = bmp.height; const ag = all.getContext('2d'); let at = c.layers.indexOf(l);
    for (const [i, p] of ppl.entries()) { ag.drawImage(p.mask, 0, 0); const n = { ...l, ...(l.adj ? { adj: { ...l.adj } } : {}), id: uid('l'), name: `${name} 인물 ${i + 1}` }; await swapImage(n, cut(bmp, p.mask), '인물'); c.layers.splice(++at, 0, n); }
    await swapImage(l, cut(bmp, all, true), '배경'); l.name = name + ' 배경'; await czTo(c, l, ppl.map((p, i) => [c.layers[c.layers.indexOf(l) + 1 + i], p.mask])); commit('인물별로 나누기'); toast(`인물 ${ppl.length}명을 따로 레이어로 나눴어요. 왼쪽 사람부터 차례예요.`);
  }) });
  addCmd({ id: 'ai.bgSplit', title: '인물과 배경을 레이어로 나누기', menu: 'AI', words: '누끼 분리 캐릭터', enabled: hasLayer, run: () => job('인물과 배경 나누기', ['isnet'], async (j, say, c, l) => {
    const bmp = await layerPic(l), mask = await charMask(bmp, j, say), name = l.name;
    ready(j, c, l, true);
    const front = { ...l, ...(l.adj ? { adj: { ...l.adj } } : {}), id: uid('l'), name: name + ' 인물' };
    await swapImage(front, cut(bmp, mask), '인물'); await swapImage(l, cut(bmp, mask, true), '배경'); l.name = name + ' 배경';
    c.layers.splice(c.layers.indexOf(l) + 1, 0, front);
    await czTo(c, l, [[front, mask]]);   // 흰칠은 인물을 가린 것이라 인물 레이어에 이어요
    state.project.sel = front.id; commit('인물과 배경 나누기');
  }) });
  for (const [k, model, label] of [[2, 'sr6', '화질 2배로 키우기'], [4, 'sr6', '화질 4배로 키우기'], [2, 'sr4', '화질 2배로 키우기 (빠르게)']]) {
    addCmd({ id: `ai.up${k}${model === 'sr4' ? 'f' : ''}`, title: label, menu: 'AI', group: 'sr', words: '업스케일 해상도 선명', enabled: hasLayer, run: () => job(label, [model], async (j, say, c, l) => {
      const bmp = await layerPic(l), up = await upscale(bmp, k, model, j, say);
      ready(j, c, l, true); await swapImage(l, up, `${k}배`, { hidden: false, rescale: k }); grown(c, l, k, label, up);
    }) });
  }
  // ---- 8.x에서 가져온 계산을 쓰는 도구들 ----
  addCmd({ id: 'ai.iopaint', title: '고른 곳을 IOPaint로 그려 넣기…', menu: 'AI', group: 'erase', words: '채우기 가려진 곳 이어 그리기 인페인트 stable diffusion sd brushnet powerpaint iopaint', enabled: () => !!canvasOf() && sel.any, run: () => iopaintDialog() });
  addCmd({ id: 'ai.parts', title: '부위별로 레이어 나누기 (부위 서버)…', menu: 'AI', words: '머리카락 얼굴 팔 다리 옷 부위 나누기 see-through 리깅', enabled: hasLayer, run: () => partsDialog() });
  addCmd({ id: 'help.parts', title: '부위 서버 켜는 법', menu: '도움말', words: 'see-through 부위 설치', run: () => partsHelp() });
  addCmd({ id: 'help.iopaint', title: 'IOPaint 켜는 법', menu: '도움말', words: '채우기 그려 넣기 설치', run: () => iopHelp() });
  // 자동 흰칠: 설정의 '찾을 그림'에 따라 보이는 그대로(그림판 전체) 또는 고른 레이어에서 찾아요. 다시 하면 이 그림판의 예전 자동 흰칠을 새것으로 바꿔요 (czreview.js)
  addCmd({ id: 'ai.censor', title: '자동 흰칠', menu: 'AI', group: 'cz', keys: 'Alt+W', words: '가리기 모자이크 검열 성기', enabled: () => (censorCfg().src === 'layer' ? hasLayer() : !!canvasOf() && !!basePic(canvasOf())), run: censorHere });
  addCmd({ id: 'ai.censorCfg', title: '자동 흰칠 설정…', menu: 'AI', group: 'cz', run: censorDialog });
  addCmd({ id: 'ai.line', title: '선화 추출…', menu: 'AI', group: 'fx', words: '라인 스케치 lineart 굵은 선 가는 선 진하기', enabled: hasLayer, run: () => lineDialog() });
  addCmd({ id: 'ai.censorManual', title: '수동 흰칠 (가리기 붓)', menu: 'AI', group: 'cz', words: '모자이크 블러 가리기 직접 칠하기 흰칠', enabled: () => !!canvasOf(), run: () => { if (settings.get('room') !== 'image') settings.set('room', 'image'); run('tool.cover'); toast('가리기 붓이에요. 위쪽 줄에서 흰칠·모자이크·흐리게와 붓·타원·네모를 고른 뒤, 그림 위를 칠하거나 끌어 주세요.'); } });
  // 입체 움짤(8.x에서 옮김): 깊이를 재서 인물과 배경을 따로 움직여요. 미리 본 뒤 영상 작업실로 보내요. 기본은 보이는 그대로(흰칠·글자·보정 포함)
  addCmd({ id: 'ai.parallax', title: '입체 움짤 만들기…', menu: 'AI', group: 'fx', words: '패럴랙스 3d 깊이 depth 움직이는 사진', enabled: hasCanvas, run: () => parallax() });
  // 거리에 따라 흐리게 (8.x 창): 미리 보며 누른 곳에 초점을 맞춰요. 결과는 같은 자리의 새 레이어로
  addCmd({ id: 'ai.dof', title: '거리에 따라 흐리게…', menu: 'AI', group: 'fx', words: '배경 흐리게 아웃포커스 깊이 심도 depth 초점', enabled: hasLayer, run: dofDialog });
  for (const [amt, label] of [[30, '배경 흐리게 (약하게)'], [60, '배경 흐리게 (보통)'], [95, '배경 흐리게 (강하게)']]) addCmd({ id: 'ai.dof' + amt, title: label, words: '아웃포커스 깊이 심도 depth 바로', enabled: hasLayer, run: () => job(label, ['depth'], async (j, say, c, l) => {
    const bmp = await layerPic(l), A = legacyAi(), k = Math.min(1, 900 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), hh = Math.round(bmp.height * k), src = mk(w, hh); src.getContext('2d').drawImage(bmp, 0, 0, w, hh);
    say('거리를 재는 중', 0.1); const D = await A.dpDepth(src, w, hh, null, j); check(j);
    await dofApply(j, say, c, l, { ...dofCfg(), amt, focus: dofFocus(D, null), useSubj: false });
  }, null, false, 'dof') });
  addCmd({ id: 'layer.aiLink', title: '원래 레이어와 함께 움직이기', menu: '레이어', group: 'flip', words: 'AI 결과 흰칠 선화 이어짐 따로 링크 link', checked: () => !!(selLayer() && selLayer().link && !selLayer().link.free), enabled: () => !!(selLayer() && selLayer().link),
    run: () => { const c = canvasOf(), n = selLayer(), k = n.link, l = c.layers.find(x => x.id === k.of); if (k.free) { if (!l) { toast('원래 레이어가 없어요.'); return; } delete k.free; placeLike(n, l, mediaOf(n).w); k.at = geo(l); commit('원래 레이어와 함께 움직이기'); toast('원래 레이어 자리로 돌아가서, 이제 같이 움직여요.'); } else { k.free = true; commit('원래 레이어와 따로 움직이기'); toast('이제 이 레이어만 따로 움직여요.'); } } });
  onChange(follow); Object.assign(aiHooks, { overlay, growWith, layerLook, outlineMask, czr: registerCzCmds(), cfit: registerCoverFit(), czl: registerCzLearn(), rig: registerRigModels() });
  addCmd({ id: 'ai.packs', title: 'AI 팩 관리…', menu: 'AI', group: 'packs', run: openPacks });
  addCmd({ id: 'ai.free', title: 'AI 메모리 비우기', menu: 'AI', group: 'packs', words: '메모리 램 느림 모델 내리기 정리', enabled: () => aiHeld() && !jobs.some(j => j.state === 'run' && j.ai), run: () => { if (aiFree()) toast('AI 모델을 메모리에서 내렸어요. 다음 AI 일은 모델을 다시 올리느라 몇 초 더 걸려요. 쉬는 동안(1분 반)이나 작업을 바꾸면 저절로도 내려요.'); } });   // 메모리가 모자랄 때 손으로
  registerCutAi(cmd);   // 컷 작업실에서는 고른 컷의 그림에, 그 밖의 작업실에서는 꺼 두기 (보이지 않는 그림판을 고치지 않게)
}

// 화질 키우기 뒤: 바탕 그림이면 그림판도 함께 커져서, 내보내는 그림이 실제로 커져요 (8.x처럼)
// 레이어 그림을 키운 그림으로 바꾼 뒤 (AI 화질 키우기). 글자 레이어였으면 이제 그림 레이어예요 (글자를 고쳐도 키운 그림을 덮어쓰지 않게)
export function grown(c, l, k, label, up) {
  delete l.text; const big = growWith(c, l, k), dof = c.layers.find(x => x.link && x.link.of === l.id && x.link.kind === 'dof' && x.visible); commit(label); if (big && canvasOf() === c) fit();
  toast((big ? `화질을 키웠어요. 그림판도 ${c.w} × ${c.h}${jo(c.h, '으로/로')} 커져서, 내보내면 이 크기로 나가요.` : `화질을 키웠어요. 이 레이어 그림이 ${up.width} × ${up.height}${jo(up.height, '이/가')} 됐어요. 보이는 크기는 그대로예요.`)
    + (dof ? ` 위에 덮인 '${dof.name}' 레이어는 예전 그림으로 만든 것이라, 거리 흐림을 다시 하면 키운 그림으로 바꿔요.` : ''));
}
const seg = (items, cur, pick, label) => h('div.seg', { role: 'group', 'aria-label': label, style: `grid-template-columns:repeat(${items.length},1fr)` }, items.map(([v, t, tip]) => h('button' + (cur() === v ? '.on' : ''), { type: 'button', title: tip || '', 'aria-pressed': String(cur() === v), onclick: e => { pick(v); for (const b of e.target.parentNode.children) { const on = b === e.target; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } } }, t)));
const slider = (label, min, max, step, val, set, show = v => v) => { const out = h('span.field-unit', null, show(val)); return h('label.field', null, h('span.field-name.w', null, label), h('input.range', { type: 'range', min, max, step, value: val, 'aria-label': label, oninput: e => { set(+e.target.value); out.textContent = show(+e.target.value); } }), out); };

// ---- 선화 추출 (8.x처럼 선 종류·진하기·넣는 방식을 골라요) ----
const lineCfg = () => ({ model: 'F', gain: 1.4, mode: 'layer', ...(settings.get('lineArt') || {}) });
// 선 진하기(진하기 1)를 그림 크기 캔버스로: 검은 선, 투명 바탕
async function lineRaw(bmp, model, j, say) { say && say(model === 'C' ? '굵은 선을 따는 중' : '가는 선을 따는 중', 0.3); aiLine.model = model; aiLine.gain = 1; return legacyAi().aiLineArt({ im: bmp, W: bmp.width, H: bmp.height }, j); }
// 진하기를 입힌 선화. replace면 흰 바탕 (원래 그림에서 투명한 곳은 그대로 투명), over면 원래 그림 위에 선을 얹은 것 (일괄 처리), layer면 투명 바탕 선만
function lineOut(raw, gain, mode, bmp) {
  const w = raw.width, hh = raw.height, c = mk(w, hh), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(raw, 0, 0);
  const id = g.getImageData(0, 0, w, hh), d = id.data; for (let i = 3; i < d.length; i += 4) d[i] = d[i] * gain; g.putImageData(id, 0, 0);
  if (mode === 'replace') { g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); g.globalCompositeOperation = 'destination-in'; g.drawImage(bmp, 0, 0, w, hh); }
  if (mode === 'over') { g.globalCompositeOperation = 'destination-over'; g.drawImage(bmp, 0, 0, w, hh); }
  g.globalCompositeOperation = 'source-over'; return c;   // 돌려준 캔버스에 이어 그리는 곳(일괄 처리의 흰칠 얹기)이 보통으로 그리게
}
// 일괄 처리의 선화: 그림(캔버스) → 선화 그림 (같은 크기). 선화 창과 같은 선 종류·진하기·넣는 방식이에요
export async function lineArt(src, model, gain, mode, j, say) { return lineOut(await lineRaw(src, model, j, say), gain, mode, src); }
// ct = 컷 속 그림에 할 때 (aicut.js): { run(title, packs, body), pic(), flip, key, check(j), put(out, mode, L) }
//   일괄 처리의 미리 보기는 ct.modes(넣는 방식 목록)·ct.cfg(처음 값)·ct.ok(단추 이름)도 줘요. 그때는 고른 값을 이미지 작업실 선화 설정에 남기지 않아요
export function lineDialog(ct) {
  const L = { ...lineCfg(), ...((ct && ct.cfg) || {}) }, modes = ct && ct.modes;
  const body = async (j, say, c, l) => {
    const bmp = ct ? await ct.pic() : await layerPic(l), raws = { [L.model]: await lineRaw(bmp, L.model, j, say) }, small = {};
    if (ct) ct.check(j); else ready(j, c, l);
    const k = Math.min(1, 560 / Math.max(bmp.width, bmp.height)), pw = Math.max(1, Math.round(bmp.width * k)), ph = Math.max(1, Math.round(bmp.height * k));
    const pv = h('canvas.liq-view', { width: pw, height: ph, 'aria-label': '선화 미리 보기', style: 'cursor:default' }), g = pv.getContext('2d'), note = h('p.dlg-text', { role: 'status' });
    const draw = () => {
      const r = raws[L.model]; if (!r) return;
      if (!small[L.model]) { small[L.model] = mk(pw, ph); const sg = small[L.model].getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(r, 0, 0, pw, ph); }
      g.clearRect(0, 0, pw, ph); if (L.mode === 'layer') { g.fillStyle = '#fff'; g.fillRect(0, 0, pw, ph); } flipped(g, ct ? ct.flip || {} : l, pw, ph, () => g.drawImage(lineOut(small[L.model], L.gain, L.mode, bmp), 0, 0));
    };
    const setModel = async v => {
      L.model = v; draw(); if (raws[v]) { note.textContent = ''; return; }
      if (!await ensurePacks(['line' + v])) return;
      note.textContent = v === 'C' ? '굵은 선을 따는 중이에요. 진행은 아래 상태 줄에 보여요.' : '가는 선을 따는 중이에요.';
      try { const r = await runJob('선화 추출', (j2, say2) => lineRaw(bmp, v, j2, say2), { key: '선화 추출:' + (ct ? ct.key : l.id) + ':' + v }); if (r) { raws[v] = r; if (L.model === v) { note.textContent = ''; draw(); } } else note.textContent = '멈췄어요.'; }
      catch (e) { note.textContent = e.message || '선을 따지 못했어요.'; }
    };
    const put = async () => {
      if (!modes) settings.set('lineArt', { model: L.model, gain: L.gain, mode: L.mode });
      if (ct) return ct.put(modes ? null : lineOut(raws[L.model], L.gain, L.mode, bmp), L.mode, L);
      if (!alive(c, l)) { toast('그 사이 그림판이나 레이어가 바뀌어서 넣지 않았어요. 다시 해 주세요.', 'err'); return; }
      if (L.mode === 'replace' && l.mediaId !== j.m0) { toast('그 사이 다른 일이 이 레이어 그림을 바꿔서, 예전 그림으로 딴 선화로 바꾸지 않았어요. 선화 레이어로 넣거나 다시 해 주세요.', 'err'); return; }
      const out = lineOut(raws[L.model], L.gain, L.mode, bmp);
      if (L.mode === 'replace') { await swapImage(l, out, '선화'); commit('그림을 선화로'); toast('그림을 흰 바탕 선화로 바꿨어요. 원래 그림은 Ctrl+Z로 돌아와요.'); }
      else { const n = await overlay(c, l, out, l.name + ' 선화', 'line'); commit('선화 추출'); toast(`'${n.name}' 레이어로 넣었어요. 아래 그림을 끄면 선만 보여요.`); }
    };
    draw();
    dialog({ title: '선화 추출', wide: true, body: h('div.liq', null, h('div.liq-stage', null, pv), h('div.liq-side', null,
      h('b', null, '선'), seg([['F', '가는 선', '가늘고 깔끔한 선, 음영 선도 조금'], ['C', '굵은 선', '굵은 윤곽 위주, 연필 느낌']], () => L.model, setModel, '선 종류'),
      slider('진하기', 0.6, 3, 0.1, L.gain, v => { L.gain = v; draw(); }, v => v.toFixed(1)),
      h('b', null, modes ? '저장할 그림' : '넣는 방식'), seg(modes || [['layer', ct ? '겹친 그림으로' : '선화 레이어로', ct ? '원래 그림은 두고, 투명 바탕 선화를 같은 컷에 겹친 그림으로' : '원래 그림은 두고, 투명 바탕 선화를 위에 새 레이어로'], ['replace', '그림을 선화로', '그림을 흰 바탕 선화로 바꿔요']], () => L.mode, v => { L.mode = v; draw(); }, modes ? '저장할 그림' : '넣는 방식'),
      note, h('p.dlg-text', null, (ct && ct.note) || '진하기는 미리 보기에 바로 보여요. 굵은 선은 처음 고를 때 한 번 더 따요.'))),
      buttons: [{ label: '취소' }, { label: (ct && ct.ok) || '넣기', primary: true, run: () => { if (!raws[L.model]) { note.textContent = '선을 다 딸 때까지 기다려 주세요.'; return false; } put(); } }] });
  };
  return ct ? ct.run('선화 추출', ['line' + L.model], body) : job('선화 추출', ['line' + L.model], body, null, false, 'line');
}

// ---- 입체 움짤: 기본은 보이는 그대로(흰칠·글자·보정·뒤집기 포함, 8.x처럼), '고른 레이어만'도 골라요 ----
function parallax() {
  const O = { move: 'orbit', amt: 50, base: 'subj', secs: 2, fps: 15, src: 'view', ...(settings.get('parallax') || {}) };
  return job('입체 움짤 준비', ['depth', 'isnet', 'lama'], async (j, say, c, l) => {
    const one = O.src === 'layer' && l, bmp = one ? await layerLook(l) : await flatten(c), name = (one ? l.name : c.name) + ' 입체';
    const k = Math.min(1, 720 / Math.max(bmp.width, bmp.height)), W = Math.round(bmp.width * k), Hh = Math.round(bmp.height * k), A = legacyAi(), src = mk(W, Hh); src.getContext('2d').drawImage(bmp, 0, 0, W, Hh);
    const P = await A.dpPrepare(src, W, Hh, null, { set: (t, p) => say(String(t).replace('…', ''), p), get stop() { return j.stop; } });
    check(j);
    const cv = h('canvas.liq-view', { width: W, height: Hh, 'aria-label': '입체 움짤 미리 보기' }), g = cv.getContext('2d'), buf = g.createImageData(W, Hh);
    let raf = 0, last = 0; const t0 = performance.now(), loop = now => { if (!cv.isConnected) return; raf = requestAnimationFrame(loop); if (now - last < 1000 / O.fps - 2) return; last = now; A.dpFrame(P, ((now - t0) / 1000 / O.secs) % 1, O, buf); g.putImageData(buf, 0, 0); };
    const sel = (label, key, list, num) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: e => { O[key] = num ? +e.target.value : e.target.value; } }, list.map(([v, t]) => h('option', { value: v, selected: String(O[key]) === String(v) }, t))));
    const send = async () => { settings.set('parallax', O); const b = busy('입체 움짤을 만드는 중이에요.'); try { const n = Math.max(2, Math.round(O.secs * O.fps)), frames = [], kk = Math.min(1, (O.size || 720) / Math.max(bmp.width, bmp.height)), W2 = Math.round(bmp.width * kk), H2 = Math.round(bmp.height * kk); let Q = P;
      if (W2 !== W || H2 !== Hh) { const s2 = mk(W2, H2); s2.getContext('2d').drawImage(bmp, 0, 0, W2, H2); Q = await A.dpPrepare(s2, W2, H2, null, { set: t => b.set(`고른 크기로 다시 준비하는 중이에요. ${String(t || '').replace('…', '')}`), stop: false }); }   // 미리보기와 다른 크기면 그 크기로 다시 재요 (8.x처럼)
      for (let i = 0; i < n; i++) { const c = mk(W2, H2), id = c.getContext('2d').createImageData(W2, H2); A.dpFrame(Q, i / n, O, id); c.getContext('2d').putImageData(id, 0, 0); frames.push(c); if (i % 4 === 0) { b.set(`입체 움짤을 만드는 중이에요. ${i + 1} / ${n}`); await new Promise(r => setTimeout(r)); } }
      const { addMotion, placedWhere } = await import('../rooms/video.js'); await addMotion(frames, O.fps, name, (i, t) => b.set(`영상 작업실로 보내는 중이에요. ${i} / ${t}`)); const w = placedWhere(); b.done(`입체 움짤 ${n}장을 영상 작업실${w ? '의 ' + w : '에 '}장면 하나로 넣었어요. 영상 작업실에서 늘이면 되풀이하고, MP4·GIF·WebP로 내보내요.`); } catch (e) { b.done(e.message || '만들지 못했어요.', 'err'); } };
    const big = Math.max(bmp.width, bmp.height), SZ = [...[360, 480, 640, 720, 960, 1080].filter(v => v < big), ...(big <= 1080 ? [big] : [])]; if (!SZ.includes(O.size)) O.size = Math.min(720, big);   // 고를 수 있는 크기만 (보이는 칸과 실제 크기가 같게)
    // 그림을 바꾸면 깊이를 새로 재야 해서, 창을 닫고 그 그림으로 다시 준비해요
    const from = h('label.field', null, h('span.field-name.w', null, '그림'), h('select.text', { 'aria-label': '움직일 그림', onchange: e => { O.src = e.target.value; settings.set('parallax', O); d.close(); parallax(); } },
      [['view', '보이는 그대로 (흰칠·글자·보정 포함)'], ...(l ? [['layer', `고른 레이어만 (${l.name})`]] : [])].map(([v, t]) => h('option', { value: v, selected: (one ? 'layer' : 'view') === v }, t))));
    const d = dialog({ title: '입체 움짤', wide: true, onClose: () => cancelAnimationFrame(raf), body: h('div.liq', null, h('div.liq-stage', null, cv), h('div.liq-side', null, from,
      sel('움직임', 'move', [['orbit', '빙글'], ['sway', '좌우'], ['nod', '위아래'], ['zoom', '다가가기']]), sel('기준', 'base', [['subj', '인물 고정 (배경이 움직임)'], ['bg', '배경 고정 (인물이 움직임)']]),
      h('label.field', null, h('span.field-name.w', null, '세기'), h('input.range', { type: 'range', min: 10, max: 100, value: O.amt, 'aria-label': '세기', oninput: e => { O.amt = +e.target.value; } })),
      sel('길이', 'secs', [[1.5, '1.5초'], [2, '2초'], [3, '3초'], [4, '4초']], true), sel('빠르기', 'fps', [[10, '초당 10장'], [12, '초당 12장'], [15, '초당 15장'], [24, '초당 24장']], true),
      sel('크기 (긴 쪽)', 'size', SZ.map(v => { const t = [v === big ? '원래 크기' : '', v === Math.min(720, big) ? '미리 보기 크기' : ''].filter(Boolean).join('·'); return [v, `${v}px${t ? ` (${t})` : ''}`]; }), true),
      h('p.dlg-text', null, /lama/.test(P.by) ? '인물 뒤 배경은 AI가 메웠어요. 세기가 크면 메운 자리가 흐릿하게 보일 수 있어요.' : '세기가 크면 가장자리가 어색해질 수 있어요.'))),
      buttons: [{ label: '닫기' }, { label: '영상 작업실로 보내기', primary: true, run: () => { send(); } }] });
    raf = requestAnimationFrame(loop);
  });
}

// ---- 거리에 따라 흐리게 (8.x 창): AI가 잰 거리대로 멀수록 더 흐리게. 그림을 누르면 그곳에 초점을 맞춰요 ----
const dofCfg = () => ({ amt: 50, band: 0.06, front: false, ...(settings.get('dof') || {}) });
// 초점: 인물 윤곽이 있으면 그 안의 거리, 없으면 앞쪽 덩어리의 거리
const dofFocus = (D, subj) => { const ot = legacyAi().dpOtsu(D); let s = 0, n = 0; for (let i = 0; i < D.length; i++) if (subj ? subj[i] > 0.5 : D[i] > ot) { s += D[i]; n++; } return n ? s / n : 0.7; };
function dofDialog() {
  return job('거리 흐림 준비', ['depth'], async (j, say, c, l) => {
    const bmp = await layerPic(l), A = legacyAi(), k = Math.min(1, 900 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), hh = Math.max(1, Math.round(bmp.height * k));   // 미리 보기는 작게
    const src = mk(w, hh); src.getContext('2d').drawImage(bmp, 0, 0, w, hh);
    say('거리를 재는 중', 0.1); const D = await A.dpDepth(src, w, hh, null, j); check(j);
    let subj = null; if (!(await missingFiles([fileIdOf('isnet')])).length) { say('인물을 찾는 중', 0.6); const r = await A.dpSubject(src, w, hh, D, j); if (r.by === 'isnet') subj = r.m; }
    ready(j, c, l);
    const st = { ...dofCfg(), useSubj: !!subj, view: 'fx' }; st.focus = dofFocus(D, subj);
    const cv = h('canvas.liq-view', { width: w, height: hh, 'aria-label': '거리 흐림 미리 보기. 누른 곳에 초점을 맞춰요' }), g = cv.getContext('2d');
    let T = 0;
    const draw = () => {
      if (!cv.isConnected && T) return; g.clearRect(0, 0, w, hh);
      let pic = src;
      if (st.view === 'd') { pic = mk(w, hh); const id = pic.getContext('2d').createImageData(w, hh); for (let i = 0; i < D.length; i++) { const v = D[i] * 255; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; } pic.getContext('2d').putImageData(id, 0, 0); }
      else if (st.view === 'fx') pic = A.dpDof(src, w, hh, D, { ...st, subj: st.useSubj ? subj : null });
      flipped(g, l, w, hh, () => g.drawImage(pic, 0, 0));
    };
    const soon = () => { clearTimeout(T); T = setTimeout(draw, 60); };
    const focusSeg = seg([...(subj ? [['subj', '인물', '인물 윤곽 그대로 또렷하게']] : []), ['pt', '누른 곳 거리', '그림을 누른 곳과 같은 거리를 또렷하게']], () => (st.useSubj ? 'subj' : 'pt'), v => { st.useSubj = v === 'subj'; soon(); }, '초점');
    cv.addEventListener('pointerdown', e => {
      const r = cv.getBoundingClientRect(), sx = Math.min(w - 1, Math.max(0, Math.round((e.clientX - r.left) / r.width * w))), sy = Math.min(hh - 1, Math.max(0, Math.round((e.clientY - r.top) / r.height * hh))), x = l.flipX ? w - 1 - sx : sx, y = l.flipY ? hh - 1 - sy : sy;   // 뒤집어 보여 주니 누른 곳도 거꾸로
      st.focus = D[y * w + x]; st.useSubj = false; for (const b of focusSeg.children) { const on = b.textContent === '누른 곳 거리'; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
      if (st.view !== 'fx') { st.view = 'fx'; for (const b of viewSeg.children) { const on = b.textContent === '결과'; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } } draw();
    });
    const viewSeg = seg([['fx', '결과'], ['d', '거리 지도', '밝을수록 가까워요'], ['o', '원래 그림']], () => st.view, v => { st.view = v; draw(); }, '보기');
    draw();
    dialog({ title: '거리에 따라 흐리게', wide: true, onClose: () => clearTimeout(T), body: h('div.liq', null, h('div.liq-stage', null, cv), h('div.liq-side', null,
      h('p.dlg-text', null, '멀수록 더 흐려요. 그림을 누르면 그곳에 초점을 맞춰요.'),
      slider('흐림 세기', 5, 100, 1, st.amt, v => { st.amt = v; soon(); }),
      slider('초점 폭', 0, 0.3, 0.01, st.band, v => { st.band = v; soon(); }, v => Math.round(v * 100)),
      h('b', null, '초점'), focusSeg,
      h('label.check', null, h('input', { type: 'checkbox', checked: !!st.front, onchange: e => { st.front = e.target.checked; soon(); } }), '초점보다 가까운 것도 흐리게'),
      h('b', null, '보기'), viewSeg,
      h('p.dlg-text', null, (subj ? '인물 윤곽은 배경 지우기 팩으로 땄어요. ' : '배경 지우기 팩을 받아 두면 인물 윤곽으로 초점을 맞출 수 있어요. ') + "결과는 이 레이어 위에 새 레이어 '거리 흐림'으로 들어가요."))),
      buttons: [{ label: '취소' }, { label: '넣기', primary: true, run: () => { settings.set('dof', { amt: st.amt, band: st.band, front: st.front }); job('거리에 따라 흐리게', ['depth', ...(st.useSubj ? ['isnet'] : [])], (j2, say2, c2, l2) => dofApply(j2, say2, c2, l2, st), { c, l }); } }] });
  }, null, false, 'dof');
}
// 원래 크기로(아주 큰 그림은 약 4백만 화소로 줄여) 흐린 결과를 같은 자리의 새 레이어로 올려요. 다시 하면 그 레이어를 바꿔요
async function dofApply(j, say, c, l, st) {
  const bmp = await layerPic(l), A = legacyAi(), k = Math.min(1, 3072 / Math.max(bmp.width, bmp.height), Math.sqrt(4.2e6 / (bmp.width * bmp.height))), W = Math.round(bmp.width * k), Hh = Math.round(bmp.height * k);
  const src = mk(W, Hh), sg = src.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(bmp, 0, 0, W, Hh);
  say('거리를 재는 중', 0.15); const D = await A.dpDepth(src, W, Hh, null, j); check(j);
  let subj = null; if (st.useSubj) { say('인물을 찾는 중', 0.5); subj = (await A.dpSubject(src, W, Hh, D, j)).m; check(j); }
  say('흐리게 하는 중', 0.8); await new Promise(r => setTimeout(r, 30));
  const out = A.dpDof(src, W, Hh, D, { ...st, subj });
  ready(j, c, l); const n = await overlay(c, l, out, l.name + ' 거리 흐림', 'dof', { look: true }); commit('거리에 따라 흐리게');
  toast(`'${n.name}' 레이어로 넣었어요. 끄고 켜며 원래 그림과 견줘 봐요.`);
}

// 작업 줄 패널: 진행을 보고 멈추고, 실패하거나 멈춘 것은 다시 해요
const jobBar = (j, style) => h('div.job-bar', { role: 'progressbar', 'aria-label': j.title + ' 진행', 'aria-valuenow': Math.round(j.p * 100), 'aria-valuemin': '0', 'aria-valuemax': '100', style }, h('span', { style: `width:${Math.round(j.p * 100)}%` }));
// 진행만 바뀌면 막대 폭과 글만 제자리에서 고쳐요 (목록을 통째로 다시 만들면 막대가 매번 처음부터 다시 차오르듯 보여요)
const jobsSig = () => jobs.map(j => [j.title, j.state, !!j.stop, !!j.canStop, !!j.retry].join(':')).join('|');
export const jobsPanel = {
  title: 'AI 작업',
  key: () => jobsSig() + '#' + jobs.map(j => Math.round(j.p * 100) + ':' + j.text).join('|'),
  patch(el) {
    const rows = [...el.querySelectorAll(':scope > .job')]; if (el.jobsSig !== jobsSig() || rows.length !== jobs.length) return false;
    rows.forEach((r, i) => { const j = jobs[i], bar = r.querySelector('.job-bar'), t = r.querySelector('.job-text'), v = Math.round(j.p * 100); if (bar) { bar.setAttribute('aria-valuenow', v); bar.firstChild.style.width = v + '%'; } if (t && t.textContent !== j.text) t.textContent = j.text; });
    return true;
  },
  render(el) {
    el.jobsSig = jobsSig();
    if (!jobs.length) return el.append(h('p.empty', null, '오래 걸리는 AI 작업이 여기 줄을 서요. 진행 상황을 보고 멈출 수 있어요. 도는 동안에는 아래 상태 줄에도 보여요.'));
    el.append(...jobs.map(j => h('div.job.' + j.state, null,
      h('div.job-head', null, h('b', null, j.title),
        j.state === 'run' && !j.stop && j.canStop && h('button.btn.small', { onclick: () => stopJob(j) }, '멈추기'),
        (j.state === 'err' || j.state === 'stop') && j.retry && h('button.btn.small', { title: '같은 일을 한 번 더 해요', onclick: () => { jobs.splice(jobs.indexOf(j), 1); emit(); j.retry(); } }, '다시 하기')),
      jobBar(j),
      h('p.job-text', null, j.text))),
      ...jobs.some(j => j.state !== 'run') ? [h('button.link', { onclick: () => { for (let i = jobs.length - 1; i >= 0; i--) if (jobs[i].state !== 'run') jobs.splice(i, 1); emit(); } }, '끝난 것 지우기')] : []);
  },
};
// 상태 줄의 '도는 AI 일': 어느 작업실에서든 보여요. 누르면 AI 작업 패널이 열리고, 옆 단추로 바로 멈춰요
// 상태 줄의 AI 칸들: 도는 AI 일, 그리고 다른 곳이 붙인 칸(이번 달 API 금액)
export const statusChips = [];
export function jobChip() {
  const more = statusChips.map(f => { try { return f(); } catch (_) { return null; } }).filter(Boolean), now = runChip();
  return now || more.length ? h('span.st-ai', { style: 'display:contents' }, now, ...more) : null;
}
function runChip() {
  const run0 = jobs.filter(j => j.state === 'run'); if (!run0.length) return null;
  const j = run0[0], more = run0.length > 1 ? ` 외 ${run0.length - 1}개` : '';
  return h('span.st-job', { style: 'display:flex;min-width:0' },
    // 좁은 창에서도 상태 줄이 넘치지 않게 긴 이름은 줄여 보여요 (전체는 풍선 도움말에)
    h('button.st-cell.st-btn', { title: `${j.title}${more}: ${j.text}. 눌러서 AI 작업 패널 열기`, style: 'color:var(--text);display:flex;align-items:center;min-width:0;overflow:hidden', onclick: showJobs }, h('span', { style: 'max-width:180px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, j.title + more), h('span', { style: 'margin-left:5px;white-space:nowrap' }, j.stop ? '멈추는 중' : Math.round(j.p * 100) + '%'), jobBar(j, 'width:56px;margin-left:8px;flex:none')),
    !j.stop && j.canStop && h('button.st-cell.st-btn', { title: `${j.title} 멈추기`, onclick: () => stopJob(j) }, '멈추기'));
}

// 팩 설명은 쉬운 말로 보여 주고, 모델 이름(skytnt/anime-seg, LaMa 같은 것)은 마우스를 올리면 보여요 (검수 105)
const PLAIN = { bg: '애니 캐릭터만 따내서 배경을 지워요', sr: '그림을 크게 키우면서 또렷하게 해요 (빠르게·고화질)', erase: '칠한 곳을 둘레에 맞게 메워서 지워요 (애니·만화용)',
  interp: '움짤 장면 사이를 새로 그려 부드럽게 해요', depth: '그림의 앞뒤 거리를 재요 (배경 흐림·입체 움짤)', text: '그림 속 글자 자리를 찾아요 (페이지 번역에서 글자 부분만 보낼 때)',
  outline: "옷, 팔, 다리 같은 부위와 물건의 윤곽을 더 정확하게 따는 큰 모델이에요. 설정의 고르기 윤곽 모델을 '큰 모델'로 바꾸면 써요", detect: '애니 그림에서 사람, 머리, 손의 자리를 찾아요. 사람별로 나누기에서 조각을 만들 때 써요' };
// 설정 창의 'AI 팩' 칸
export async function packsPane(redraw) {
  const st = await packState(), dl = canDownload();
  return [
    h('p.set-note', null, dl ? 'AI 도구가 쓰는 모델 묶음이에요. 필요한 것만 받아 두면 돼요. 그림은 이 컴퓨터 안에서만 처리해요.' : 'AI 도구가 쓰는 모델 묶음이에요. HTML판은 팩을 스스로 받을 수 없어서, 내려받은 파일을 넣어 줘야 해요. 그림은 이 컴퓨터 안에서만 처리해요.'),
    h('div.btn-row', null, h('a.btn', { href: PACK_PAGE, target: '_blank', rel: 'noopener' }, '팩 받는 곳 열기'),
      h('button.btn', { onclick: async () => { const fs = await pickPackFiles(); if (!fs.length) return; const b = busy('파일을 확인하는 중이에요.'); const r = await packAdd(await unpackZips(fs)); b.done(r.added.length ? `팩 파일 ${r.added.length}개를 넣었어요.` : '맞는 팩 파일이 없어요.', r.added.length ? '' : 'err'); redraw(); } }, '받은 파일 넣기')),
    window.__TAURI__ && window.__TAURI__.dialog && h('b', null, 'AI 팩 저장 폴더'),
    window.__TAURI__ && window.__TAURI__.dialog && h('div.disk-pick', null,
      h('p.set-note', null, packDirOf() ? h('code.disk-path', null, packDirOf()) : '기본 자리 (C 드라이브의 사용자 폴더 안)', ' 팩은 모두 합치면 1GB가 넘어요. 바꾸면 이미 받은 팩도 새 폴더로 옮겨요.'),
      h('div.btn-row', null,
        h('button.btn', { onclick: async () => { const T = window.__TAURI__, d = await T.dialog.open({ directory: true, title: 'AI 팩을 둘 폴더' }); if (!d) return; const to = await T.path.join(String(d), '포테 스튜디오 AI 팩'); if (to === packDirOf()) return; await moveTo(to); redraw(); } }, '다른 폴더 고르기'),
        packDirOf() && h('button.btn', { onclick: async () => { await moveTo(''); redraw(); } }, '기본 자리로'))),
    h('b', null, '처리 장치'),
    h('div.choice', { role: 'radiogroup', 'aria-label': '처리 장치' }, [['auto', '자동 (그래픽카드 먼저)', '그래픽카드를 쓸 수 있으면 그쪽으로 빠르게 해요. 안 되면 CPU(컴퓨터의 기본 계산 장치)로 해요.'], ['cpu', 'CPU만', '결과가 이상하거나(흰칠이 엉뚱한 곳에 찍히는 등) 멈추면 이걸로 바꿔 보세요. 느리지만 어느 PC에서나 같게 나와요.']].map(([v, t, d]) => h('label.choice-item' + ((settings.get('aiDevice') || 'auto') === v ? '.on' : ''), null, h('input', { type: 'radio', name: 'aidev', checked: (settings.get('aiDevice') || 'auto') === v, onchange: () => { settings.set('aiDevice', v); aiReset(null, true); redraw(); } }), h('span', null, h('b', null, t), h('small', null, d))))),
    h('p.set-note', null, aiDevice() ? `지금은 ${aiDevice()}로 처리하고 있어요.` : 'AI 도구를 처음 쓸 때 처리 장치를 골라요.' + (self.crossOriginIsolated ? ' CPU로 할 때는 여러 스레드로 나눠서 빨리 해요.' : '')),
    h('b', null, '고르기 윤곽 모델'),
    h('div.choice', { role: 'radiogroup' }, [['fast', '작은 모델', '금방 끝나고 기본 팩만 있으면 돼요.'], ['big', '큰 모델', '옷, 팔, 다리 같은 부위를 훨씬 잘 나눠요. 큰 윤곽 팩(약 300MB)이 필요하고, 그림을 처음 읽을 때 더 걸려요.']].map(([v, t, d]) => h('label.choice-item' + (settings.get('samModel') === v ? '.on' : ''), null, h('input', { type: 'radio', name: 'samm', checked: settings.get('samModel') === v, onchange: () => { settings.set('samModel', v); aiReset(); redraw(); } }), h('span', null, h('b', null, t), h('small', null, d))))),
    h('p.set-note', null, 'AI로 고르기, 캐릭터 움직이기의 부위 나누기, 자동 흰칠이 이 모델로 윤곽을 따요. 흰칠의 빠른·정밀 모양 모델은 자동 흰칠 창에서 따로 골라요.'),
    ...minePane(redraw),
    ...(labOn('character') ? rigPane(redraw) : []),
    h('div.packs', null, Object.entries(MAN.packs).map(([k, p]) => h('div.pack' + (st[k] ? '.on' : ''), null,
      h('div', { title: PLAIN[k] ? '모델: ' + p.desc : null }, h('b', null, p.label), h('small', null, PLAIN[k] || p.desc)),
      h('span.pack-size', null, mb(p.size)),
      st[k] ? h('button.btn.small', { onclick: async () => { await packDel(k); aiReset(); redraw(); } }, '지우기')
        : dl ? h('button.btn.small', { disabled: packsInFlight(idsOfPack(k)).length > 0, title: '받는 동안에도 다른 일을 할 수 있어요. 진행은 상태 줄에 보여요.', onclick: async () => { const p0 = fetchPacks(idsOfPack(k), p.label); redraw(); if (await p0) toast(`${p.label}${jo(p.label, '을/를')} 받았어요.`); redraw(); } }, packsInFlight(idsOfPack(k)).length ? '받는 중' : '받기')
          : h('button.btn.small', { title: '파일 이름을 눌러 받고, 받은 파일을 끌어다 놓는 창을 열어요', onclick: async () => { await ensureModels(idsOfPack(k), '', true); redraw(); } }, '넣기')))),
  ].filter(Boolean);   // 설치판에만 있는 칸은 HTML판에서 빼요
}

// ---- 자동 흰칠 ----
const CZ_DEF = { model: 'fast', shape: 'contour', pad: 3, sens: 50, male: true, female: true, anus: false, small: false, color: '#ffffff', src: 'view' };   // src: 이미지 작업실에서 찾을 그림 (view 보이는 그대로 / layer 고른 레이어)
export const censorCfg = () => ({ ...CZ_DEF, ...(settings.get('censor') || {}) });
// 그림(비트맵·캔버스) → { canvas(가릴 곳만 색칠, 나머지 투명), found }. 그림은 이 컴퓨터 안에서만 처리해요
export async function censorMask(src, job, say) {
  await mineReady();   // 켤 때 내 검열 모델 기록을 맞추는 중이면 기다려요
  const A = legacyAi(), k = censorCfg(), ds = Math.min(1, 4096 / Math.max(src.width, src.height)), W = Math.round(src.width * ds), Hh = Math.round(src.height * ds);
  syncMine(A);   // 내 찾기 모델을 켜 두었으면 그 모델로 보기 (czlearn.js)
  const cv = mk(W, Hh), g = cv.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, W, Hh); g.drawImage(src, 0, 0, W, Hh);
  const pass = async (sens, small) => {
    Object.assign(A.czCfg, { model: k.model, shape: 'contour', pad: k.pad, sens, male: k.male, female: k.female, anus: k.anus, small, color: k.color });
    const st = A.czNewState(W, Hh, k.pad * Math.max(W, Hh) / 1000);
    await A.czAnalyze(cv, st, job, t => say && say(String(t).replace('…', ''), 0.5));
    let M = A.czComposeMask(st); const pad = Math.round(k.pad * Math.max(W, Hh) / 1000); if (pad > 0) M = A.czDilate(M, W, Hh, pad);
    last = st; const ms = A.czMissed(st); missed = ms.length; spots = ms.map(b => [b.x / W, b.y / Hh, b.w / W, b.h / Hh].map(v => Math.round(v * 1e4) / 1e4)); return M;
  };
  const any = M => { for (let i = 0; i < M.length; i++) if (M[i]) return true; return false; };
  // 못 찾으면 한 번 더: 작게 나온 것까지 잘게 나눠 보고, 민감도도 올려서 찾아요 (손에 가려졌거나 멀리 그려진 것)
  let last = null, missed = 0, spots = [], M = await pass(k.sens, !!k.small), retried = false;
  if (!any(M) && !(job && job.stop) && (k.sens < 85 || !k.small)) { if (say) say('더 꼼꼼히 찾는 중', 0.6); M = await pass(Math.max(k.sens, 85), true); retried = any(M); }
  const out = mk(W, Hh), og = out.getContext('2d'), id = og.createImageData(W, Hh), col = [1, 3, 5].map(i => parseInt(k.color.slice(i, i + 2), 16)); let found = 0;
  for (let i = 0; i < M.length; i++) if (M[i]) { id.data[i * 4] = col[0]; id.data[i * 4 + 1] = col[1]; id.data[i * 4 + 2] = col[2]; id.data[i * 4 + 3] = 255; found++; }
  og.putImageData(id, 0, 0);
  // parts: 흰칠 덩어리마다 어느 부위로 찾았는지 ({ c, u, v }: 덩어리 안의 한 점, 그림 비율). 흰칠 모델 가르치기의 학습 자료에 써요 (czlearn.js)
  // missed: 찾기는 했는데 크기·자리를 바꿔 다시 봐도 윤곽을 못 따서 칠하지 않은 곳 수 (도형으로 대신 칠하지 않아요)
  // spots: 그 자리들 [x, y, w, h] (그림 비율 0~1). 검토할 때 그 자리를 보여 줘요
  return { canvas: out, found, retried, missed, spots, parts: found && last ? czParts(M, W, Hh, last, k) : [] };
}
// 흰칠 덩어리(4방향으로 이어진 곳)마다 부위 정하기: 분할 모델이 딴 조각과 겹친 만큼(점수를 곱해) 표를 주고, 가장 많은 부위로.
// 분할 조각과 안 겹치면 찾기 모델 상자(덩어리 가운데를 품은 것)의 부위 점수로. 그래도 모르면 남성 성기만 찾는 설정일 때만 남성 성기, 아니면 null (내보낼 때 고른 기본 부위로)
const CZ_ALIAS = { pussy: 'vagina' };
function czParts(M, W, Hh, st, k) {
  const N = W * Hh, lab = new Int32Array(N).fill(-1), comp = [], q = new Int32Array(N);
  for (let s0 = 0; s0 < N; s0++) {
    if (!M[s0] || lab[s0] >= 0) continue; const id = comp.length; let h0 = 0, t = 0, sx = 0, sy = 0; q[t++] = s0; lab[s0] = id;
    while (h0 < t) { const i = q[h0++], x = i % W; sx += x; sy += (i - x) / W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && M[j] && lab[j] < 0) { lab[j] = id; q[t++] = j; } }
    comp.push({ n: t, cx: sx / t, cy: sy / t, v: {}, best: 1e18, at: s0 });
  }
  const segs = [...Object.values(st.segi || {}).flat(), ...[...(st.zoom ? st.zoom.values() : [])].flat()].filter(o => o && o.data && o.s >= 0.1);
  for (const o of segs) { const c = CZ_ALIAS[o.c] || o.c; for (let y = 0; y < o.h; y++) { const gy = y + o.y; if (gy < 0 || gy >= Hh) continue; for (let x = 0; x < o.w; x++) { const gx = x + o.x; if (gx < 0 || gx >= W || !o.data[y * o.w + x]) continue; const L = lab[gy * W + gx]; if (L >= 0) comp[L].v[c] = (comp[L].v[c] || 0) + o.s; } } }
  const dets = Object.values(st.cands || {}).flat();
  for (let i = 0; i < N; i++) { const L = lab[i]; if (L < 0) continue; const C = comp[L], x = i % W, y = (i - x) / W, d = (x - C.cx) ** 2 + (y - C.cy) ** 2; if (d < C.best) { C.best = d; C.at = i; } }   // 가운데에 가장 가까운 덩어리 안의 점
  return comp.filter(C => C.n >= 12).map(C => {
    let c = Object.entries(C.v).sort((a, b) => b[1] - a[1])[0]; c = c ? c[0] : null;
    if (!c) { let bs = 0.1; for (const b of dets) if (b.sc && C.cx >= b.x && C.cx <= b.x + b.w && C.cy >= b.y && C.cy <= b.y + b.h) for (const [p, s] of Object.entries(b.sc)) if (s > bs && p !== 'anus') { bs = s; c = CZ_ALIAS[p] || p; } }
    if (!c && k.male && !k.female && !k.anus) c = 'penis';
    const x = C.at % W, y = (C.at - x) / W; return { c, u: (x + 0.5) / W, v: (y + 0.5) / Hh };
  });
}
// 성기 자리를 뼈로 쓸 선분들로: 찾기 모델이 가린 덩어리마다 길게 뻗은 방향의 양 끝을 돌려줘요 (캐릭터 움직이기의 '가슴·성기에 뼈 넣기')
// 돌려주는 값 = [{ a: {x, y}, b: {x, y}, name }] (그림 좌표)
export async function censorSegments(src, job) {
  if (!await ensurePacks(['deep', 'deepn', 'segN', 'samE', 'samD'])) throw new Error('AI 팩이 없어요');
  await mineReady();
  const A = legacyAi(), k = censorCfg(), ds = Math.min(1, 2048 / Math.max(src.width, src.height)), W = Math.round(src.width * ds), Hh = Math.round(src.height * ds);
  syncMine(A);
  const cv = mk(W, Hh), g = cv.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, W, Hh); g.drawImage(src, 0, 0, W, Hh);
  const pass = async (sens, small) => { Object.assign(A.czCfg, { model: 'fast', shape: 'contour', pad: 0, sens, male: true, female: false, anus: false, small, color: '#ffffff' }); const st = A.czNewState(W, Hh, 0); await A.czAnalyze(cv, st, job || {}, () => {}); return A.czComposeMask(st); };
  let M = await pass(k.sens, false); if (!M.some(v => v)) M = await pass(Math.max(k.sens, 85), true);
  // 이어진 덩어리마다 가운데와 긴 축을 구해요
  const seen = new Uint8Array(W * Hh), out = [], stack = [];
  for (let s0 = 0; s0 < M.length; s0++) {
    if (!M[s0] || seen[s0]) continue; let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0; const pts = []; stack.push(s0); seen[s0] = 1;
    while (stack.length) { const i = stack.pop(), x = i % W, y = (i / W) | 0; n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; if (n % 7 === 0) pts.push(x, y);
      if (x > 0 && M[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); } if (x < W - 1 && M[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); } if (y > 0 && M[i - W] && !seen[i - W]) { seen[i - W] = 1; stack.push(i - W); } if (y < Hh - 1 && M[i + W] && !seen[i + W]) { seen[i + W] = 1; stack.push(i + W); } }
    if (n < W * Hh * 0.0015) continue;
    const mx = sx / n, my = sy / n, cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my, th = 0.5 * Math.atan2(2 * cxy, cxx - cyy), ux = Math.cos(th), uy = Math.sin(th); let lo = 0, hi = 0;
    for (let i = 0; i < pts.length; i += 2) { const t = (pts[i] - mx) * ux + (pts[i + 1] - my) * uy; if (t < lo) lo = t; if (t > hi) hi = t; }
    out.push({ n, a: { x: (mx + ux * lo * 0.92) / ds, y: (my + uy * lo * 0.92) / ds }, b: { x: (mx + ux * hi * 0.92) / ds, y: (my + uy * hi * 0.92) / ds }, name: '성기' });
  }
  return out.sort((p, q) => q.n - p.n).slice(0, 3);
}
function censorDialog() {
  const k = censorCfg(), set = (key, v) => { k[key] = v; settings.set('censor', k); draw(); }, box = H('div.vid-form');
  const chk = (key, label) => H('label.check', null, H('input', { type: 'checkbox', checked: !!k[key], onchange: e => set(key, e.target.checked) }), label);
  const rng = (key, label, min, max, unit) => H('label.field', null, H('span.field-name.w', null, label), H('input.range', { type: 'range', min, max, value: k[key], 'aria-label': label, onchange: e => set(key, +e.target.value) }), H('span.field-unit', null, k[key] + unit));
  const draw = () => box.replaceChildren(
    H('p.dlg-text', null, '그림 속 성기를 찾아 그 윤곽대로 가려요. 윤곽이 잘 안 따지는 곳은 더 가까이, 더 넓게, 자리를 옮겨 가며 다시 봐요. 결과는 새 레이어로 올라가서 끄고 켜거나 지울 수 있어요. 그림은 이 컴퓨터 안에서만 처리해요.'),
    H('label.field', { title: '보이는 그대로는 그림판의 모든 레이어를 합친 그림에서 찾아서, 다른 레이어에 드러난 곳도 놓치지 않아요. 고른 레이어는 그 레이어 그림만 봐요 (열린 그림판 모두에서는 고른 레이어가 없는 그림판은 바탕 그림을 봐요). 일괄 처리와 컷 작업실은 늘 보이는 그대로 찾아요.' }, H('span.field-name.w', null, '찾을 그림'), H('select.text', { 'aria-label': '찾을 그림', onchange: e => set('src', e.target.value) }, [['view', '보이는 그대로 (그림판 전체)'], ['layer', '고른 레이어만']].map(([v, t]) => H('option', { value: v, selected: k.src === v }, t)))),
    H('div.choice', { role: 'radiogroup' }, [['fast', '빠른 모양 모델', '가벼운 모델로 모양을 따요. 대부분 이걸로 충분해요.'], ['precise', '정밀 모양 모델', '큰 모델이라 모양이 더 정확하고 항문도 잘 찾아요. 몇 배 느려요. 흰칠 정밀 팩이 필요해요.']].map(([v, t, d]) => H('label.choice-item' + (k.model === v ? '.on' : ''), null, H('input', { type: 'radio', name: 'czm', checked: k.model === v, onchange: () => set('model', v) }), H('span', null, H('b', null, t), H('small', null, d))))),
    H('div.btn-row', null, chk('male', '남성 성기'), chk('female', '여성 성기'), chk('anus', '항문')),
    H('label.check', { title: '멀리서 그린 장면이나 손에 가려 작게 나온 것을 더 잘 찾아요. 시간은 몇 배 걸려요. 꺼 두어도, 하나도 못 찾았을 때는 알아서 한 번 더 꼼꼼히 찾아요.' }, H('input', { type: 'checkbox', checked: !!k.small, onchange: e => set('small', e.target.checked) }), '작게 나온 것도 찾기 (느려요)'),
    rng('sens', '민감도', 0, 100, ''), rng('pad', '여유', 0, 12, ''),
    H('label.field', null, H('span.field-name.w', null, '색'), H('input', { type: 'color', value: k.color, 'aria-label': '가리는 색', onchange: e => set('color', e.target.value) })));
  draw();
  dialog({ title: '자동 흰칠 설정', body: box, buttons: [{ label: '닫기', primary: true }] });
}

// IOPaint 잇기: 사용자 PC에서 따로 켠 IOPaint(무료, 그림 채우기 프로그램)에 고른 곳을 보내 그려 넣어요.
// 애니 체크포인트(SD1.5)를 쓰면 가려졌던 팔, 다리 같은 것을 새로 그릴 수 있어요. 그림은 이 PC 밖으로 나가지 않아요
const iopCfg = () => ({ ...settings.defaults.iop, ...(settings.get('iop') || {}) });
const b64 = c => new Promise(r => c.toBlob(b => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }, 'image/png'));
async function iopFetch(path, opt = {}, ms = 8000, base = iopCfg().url, who = 'IOPaint') {
  const u = base.replace(/\/+$/, '') + path, ac = new AbortController(), t = setTimeout(() => ac.abort(), ms), us = opt.signal;   // us: AI 작업 줄의 멈추기
  if (us) { if (us.aborted) throw new Error('stop'); us.addEventListener('abort', () => ac.abort(), { once: true }); }
  // 설치판은 앱의 연결 기능으로 보내요 (웹 화면에서 이 PC 안 주소로 바로 보내는 것을 막는 경우가 있어서). 안 되면 보통 방식으로
  const T = window.__TAURI__, go = async () => { if (T && T.http && T.http.fetch) { try { return await T.http.fetch(u, { ...opt, signal: ac.signal }); } catch (e) { if (e.name === 'AbortError') throw e; } } return fetch(u, { ...opt, signal: ac.signal }); };
  try { const r = await go(); if (!r.ok) { let msg = 'HTTP ' + r.status; try { const j = await r.json(); msg += ' ' + (j.detail || j.errors || JSON.stringify(j)).toString().slice(0, 200); } catch { } throw new Error(msg); } return r; }
  catch (e) { if (us && us.aborted) throw new Error('stop'); if (e.name === 'AbortError') throw new Error(`${who}${jo(who, '이/가')} 제때 답하지 않았어요.`); if (e instanceof TypeError) throw new Error(`${who}에 연결하지 못했어요. 켜져 있는지, 주소가 맞는지 봐 주세요.`); throw e; }
  finally { clearTimeout(t); }
}
export const iopModel = async () => (await (await iopFetch('/api/v1/model')).json());
async function iopaintDialog() {
  const C = iopCfg(), c = canvasOf(), l = layerOf();
  const url = H('input.text', { value: C.url, 'aria-label': 'IOPaint 주소' }), state2 = H('span.iop-state', null, '확인하는 중');
  const prompt = H('textarea.text.area', { rows: 2, placeholder: '그려 넣을 것을 영어로. 예: muscular arm, bare shoulder', 'aria-label': '그려 넣을 것', value: C.prompt });
  const neg = H('input.text', { value: C.neg, 'aria-label': '빼고 싶은 것' });
  const steps = H('input.text.num', { type: 'number', min: 5, max: 60, value: C.steps, 'aria-label': '단계 수' });
  const mode = H('select.text', { 'aria-label': '보낼 그림' }, H('option', { value: 'layer', selected: C.mode === 'layer' }, '고른 레이어만 (가려졌던 곳을 레이어에 채워 넣기)'), H('option', { value: 'view', selected: C.mode === 'view' }, '보이는 그대로 (새 레이어로 얹기)'));
  let model = null;
  const check = async () => { settings.set('iop', { ...iopCfg(), url: url.value.trim() }); state2.textContent = '확인하는 중'; try { model = await iopModel(); state2.textContent = `연결됨: ${model.name}${model.model_type ? ` (${model.model_type})` : ''}`; } catch (e) { model = null; state2.textContent = e.message; } };
  url.addEventListener('change', check); check();
  dialog({ title: 'IOPaint로 그려 넣기', wide: true, body: H('div.form', null,
    H('p.set-note', null, '이 PC에 IOPaint를 켜 두면, 고른 곳을 거기로 보내 그려 넣어요. 그림은 이 PC 밖으로 나가지 않아요. 가려졌던 팔이나 다리를 이어 그리려면 애니 모델(예: Sanster/anything-4.0-inpainting)로 켜 주세요. 켜는 법은 도움말 > IOPaint 켜는 법에 있어요.'),
    H('label.field', null, H('span.field-name', null, '주소'), url, state2),
    H('label.field', null, H('span.field-name', null, '보낼 그림'), mode),
    H('label.field', null, H('span.field-name', null, '그려 넣을 것'), prompt),
    H('label.field', null, H('span.field-name', null, '빼고 싶은 것'), neg),
    H('label.field', null, H('span.field-name', null, '단계 수'), steps, H('small', null, '많을수록 꼼꼼하지만 오래 걸려요. 4GB 그래픽카드면 20~30이 알맞아요.'))),
    buttons: [{ label: '취소' }, { label: '그려 넣기', primary: true, run: () => {
      const cfg = { ...iopCfg(), url: url.value.trim(), prompt: prompt.value.trim(), neg: neg.value.trim(), steps: Math.max(5, Math.min(60, +steps.value || 25)), mode: mode.value };
      settings.set('iop', cfg);
      if (cfg.mode === 'layer' && (!l || l.locked)) { toast('채워 넣을 레이어를 먼저 골라 주세요.'); return false; }
      runIop(c, l, cfg).catch(e => toast('IOPaint로 그려 넣기: ' + (e.message || '실패했어요'), 'err'));
    } }] });
}
async function runIop(c, l, cfg) {
  await runJob('IOPaint로 그려 넣기', async (j, say) => {
    j.m0 = cfg.mode === 'layer' && l && l.mediaId; say('그림을 준비하는 중', 0.05);
    let src, M;
    if (cfg.mode === 'layer') { src = await layerPic(l); M = await selInLayer(l); }
    else { src = await flatten(c); M = sel.cv; }
    const W0 = src.width, H0 = src.height, md = (() => { const t = mk(W0, H0), g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(M, 0, 0, W0, H0); return g.getImageData(0, 0, W0, H0).data; })();
    let x0 = W0, y0 = H0, x1 = -1, y1 = -1;
    for (let y = 0; y < H0; y++) for (let x = 0; x < W0; x++) if (md[(y * W0 + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) throw new Error(cfg.mode === 'layer' ? '고른 곳이 이 레이어와 겹치지 않아요.' : '고른 곳이 없어요.');
    // 둘레를 넉넉히 함께 보내야 어울리게 그려요 (8의 배수로 맞춰요)
    const pad = Math.max(64, Math.round(Math.max(x1 - x0, y1 - y0) * 0.75)); x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W0, x1 + pad); y1 = Math.min(H0, y1 + pad);
    const W = Math.max(8, Math.floor((x1 - x0) / 8) * 8), H = Math.max(8, Math.floor((y1 - y0) / 8) * 8);
    const img = mk(W, H), g = img.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, W, H); g.drawImage(src, -x0, -y0);   // 투명한 곳은 회색으로 (그 자리도 함께 그려요)
    const m = mk(W, H), mg = m.getContext('2d', { willReadFrequently: true }); mg.drawImage(M, 0, 0, M.width, M.height, -x0 * M.width / W0, -y0 * M.height / H0, M.width * W0 / M.width, M.height * H0 / M.height);
    const mdd = mg.getImageData(0, 0, W, H); for (let i = 0; i < W * H; i++) { const v = mdd.data[i * 4 + 3] > 20 ? 255 : 0; mdd.data[i * 4] = mdd.data[i * 4 + 1] = mdd.data[i * 4 + 2] = v; mdd.data[i * 4 + 3] = 255; } mg.putImageData(mdd, 0, 0);
    const mi = await (await iopFetch('/api/v1/model', { signal: j.signal })).json(), isSd = mi.model_type && mi.model_type !== 'inpaint';
    say(isSd ? 'IOPaint가 그리는 중 (4GB 그래픽카드면 1~3분쯤 걸려요)' : 'IOPaint가 메우는 중', 0.2);
    const body = { image: await b64(img), mask: await b64(m), prompt: cfg.prompt, negative_prompt: cfg.neg, sd_steps: cfg.steps, sd_strength: cfg.strength, sd_seed: -1, sd_mask_blur: 8, sd_keep_unmasked_area: true, sd_match_histograms: false, hd_strategy: 'Crop', hd_strategy_crop_margin: 128, hd_strategy_crop_trigger_size: 800, hd_strategy_resize_limit: 1280 };
    const r = await iopFetch('/api/v1/inpaint', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: j.signal }, 30 * 60 * 1000);
    check(j);
    const out = await createImageBitmap(await r.blob()); say('받은 그림을 넣는 중', 0.9);
    // 고른 곳만 가져와요 (가장자리는 살짝 부드럽게)
    const piece = mk(W, H), pg = piece.getContext('2d'); pg.drawImage(out, 0, 0, W, H); out.close(); pg.globalCompositeOperation = 'destination-in'; pg.filter = 'blur(2px)'; pg.drawImage(m, 0, 0); pg.filter = 'none';
    { const t = mk(W, H), tg = t.getContext('2d', { willReadFrequently: true }); tg.drawImage(m, 0, 0); const d = tg.getImageData(0, 0, W, H); for (let i = 0; i < W * H; i++) d.data[i * 4 + 3] = d.data[i * 4]; tg.putImageData(d, 0, 0); pg.globalCompositeOperation = 'destination-in'; pg.filter = 'blur(2px)'; pg.drawImage(t, 0, 0); pg.filter = 'none'; }
    ready(j, c, cfg.mode === 'layer' ? l : null, true);
    if (cfg.mode === 'layer') {
      const full = mk(W0, H0), fg = full.getContext('2d'); fg.drawImage(src, 0, 0); fg.drawImage(piece, x0, y0);
      await swapImage(l, full, '채움', { hidden: true }); commit('IOPaint로 채우기');
    } else { await layerFromBlob(c, await png(piece), '그려 넣은 자리', { x: x0, y: y0, hidden: true }); commit('IOPaint로 그려 넣기'); }
  });
}

// 따로 설치하는 것(파이썬, IOPaint 모델, 부위 서버)을 둘 디스크와 폴더. 두 도움말이 함께 써요
const LETTERS = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
async function drivesHere() {   // 설치판은 실제로 있는 디스크만, HTML판은 알 수 없어서 흔한 글자들
  const T = window.__TAURI__; if (!(T && T.fs)) return null;
  const out = []; for (const L of LETTERS) { try { if (await T.fs.exists(L + ':\\')) out.push(L); } catch (_) { /* 없음 */ } } return out.length ? out : null;
}
const toolBase = () => settings.get('toolDir') || ((settings.get('packDir') || 'C:').slice(0, 2) + '\\PoteStudio');
function diskChooser(onChange) {
  const T = window.__TAURI__, set = v => { settings.set('toolDir', v); onChange(v); show.textContent = v; };
  const show = H('code.disk-path', null, toolBase());
  const sel = H('select.text', { 'aria-label': '저장할 디스크' }, ...LETTERS.slice(0, 6).map(L => H('option', { value: L, selected: toolBase()[0] === L }, L + ' 드라이브')));
  sel.addEventListener('change', () => set(sel.value + ':' + toolBase().slice(2)));
  drivesHere().then(ds => { if (!ds) return; sel.replaceChildren(...ds.map(L => H('option', { value: L, selected: toolBase()[0] === L }, L + ' 드라이브'))); if (!ds.includes(toolBase()[0])) set(ds[0] + ':' + toolBase().slice(2)); });
  const pick = T && T.dialog && H('button.btn.small', { onclick: async () => { const d = await T.dialog.open({ directory: true, title: '따로 설치하는 것을 둘 폴더' }); if (!d) return; if (/[^\x00-\x7f]/.test(String(d))) toast('한글이 들어간 폴더예요. 파이썬 설치가 실패할 수 있어서 영어 이름 폴더를 권해요.'); set(String(d)); sel.value = String(d)[0]; } }, '폴더 고르기');
  return H('div.disk-pick', null, H('label.field.disk-row', null, H('span', null, '저장할 곳'), sel, pick), H('p.set-note', null, '아래 명령에 들어가는 폴더: ', show), H('p.set-note', null, '폴더 이름은 영어와 숫자로만 지어 주세요. 한글이 들어간 폴더에 파이썬을 깔면 설치가 실패하는 일이 많아요. C 드라이브가 모자라면 다른 디스크를 골라 주세요.' + (T ? '' : ' HTML판은 이 PC에 어떤 디스크가 있는지 알 수 없어서, 실제로 있는 드라이브를 골라 주세요.')));
}
const iopCmd = b => `iopaint start --model=Sanster/anything-4.0-inpainting --device=cuda --low-mem --no-half --cpu-offload --disable-nsfw-checker --port=8080 --model-dir="${b}\\iopaint-models"`;
const PIP_TORCH = 'pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cu121';
const copyBtn = t => H('button.btn.small', { onclick: async () => { try { await navigator.clipboard.writeText(typeof t === 'function' ? t() : t); toast('복사했어요.'); } catch { toast('복사하지 못했어요. 직접 골라서 복사해 주세요.'); } } }, '복사');
const codeBox = t => { const c = H('code', null, typeof t === 'function' ? t() : t); return { el: H('div.iop-code', null, c, copyBtn(t)), redo: () => { c.textContent = typeof t === 'function' ? t() : t; } }; };
export function iopHelp() {
  const py = H('p', null), boxes = [codeBox(PIP_TORCH), codeBox('pip install --no-cache-dir iopaint'), codeBox(() => iopCmd(toolBase()))];
  const redo = () => { py.textContent = `python.org에서 Python 3.11을 받아 설치해요. 첫 화면에서 "Add python.exe to PATH"를 꼭 체크하고, "Customize installation" → 다음 → 설치 폴더(Customize install location)를 ${toolBase()}\\Python311로 바꿔 주세요.`; boxes.forEach(b => b.redo()); };
  redo();
  dialog({ title: 'IOPaint 켜는 법', wide: true, body: H('div.form.iop-help', null,
    H('p', null, 'IOPaint는 무료 그림 채우기 프로그램이에요. 이 PC에서 켜 두면 포테 스튜디오의 AI > 고른 곳을 IOPaint로 그려 넣기가 그림을 거기로 보내요. 처음 한 번만 설치하면 돼요.'),
    diskChooser(redo),
    H('b', null, '1. 파이썬 설치'), py,
    H('b', null, '2. IOPaint 설치'),
    H('p', null, '시작 메뉴에서 "cmd"를 찾아 명령 프롬프트를 열고, 아래 두 줄을 차례로 붙여 넣어요. 몇 GB를 받아서 10분쯤 걸려요. --no-cache-dir은 받은 파일 사본을 C 드라이브에 남기지 않게 해요.'),
    boxes[0].el, boxes[1].el,
    H('b', null, '3. 켜기 (쓸 때마다)'),
    H('p', null, '명령 프롬프트에 아래 줄을 붙여 넣어요. 처음 켤 때 애니 채우기 모델(약 2GB)을 위에서 고른 곳에 받아요. 창은 쓰는 동안 열어 두세요.'),
    boxes[2].el,
    H('p.set-note', null, '--disable-nsfw-checker를 빼면 성인 그림의 결과가 까맣게 나와요. --no-half는 GTX 16 계열에서 그림이 까맣게 나오는 것을 막지만 그래픽카드 메모리를 두 배로 써서, 4GB에서는 --cpu-offload(모델 일부를 컴퓨터 메모리에 두기)를 함께 써야 해요. 느리면 --no-half와 --cpu-offload를 둘 다 빼고 켜 보세요. 결과가 까맣게 나오면 다시 넣어 주세요.'),
    H('p.set-note', null, '그래픽카드에서 실제로 돌려 보지는 못했어요. 안 되면 명령 프롬프트에 나온 마지막 몇 줄을 알려 주세요.')),
    buttons: [{ label: '닫기', primary: true }] });
}

// 부위 서버 잇기: 이 PC에서 켠 부위 서버(See-through 19부위 모델)에 레이어 그림을 보내고, 부위마다 레이어로 나눠요
const PART_KO = ['머리카락', '모자', '얼굴', '눈', '안경', '귀', '귀걸이', '코', '입', '목', '목 장식', '윗옷과 몸통', '팔과 손', '아랫도리', '다리', '신발', '꼬리', '날개', '물건'];
const FACE_IN = new Set([3, 4, 5, 6, 7, 8]);   // 눈, 안경, 귀, 귀걸이, 코, 입 → 얼굴에 합치기
const partsCfg = () => ({ ...settings.defaults.parts, ...(settings.get('parts') || {}) });
const partsFetch = (path, opt, ms) => iopFetch(path, opt, ms, partsCfg().url, '부위 서버');
function partsDialog() {
  const C = partsCfg(), l = layerOf(), url = H('input.text', { value: C.url, 'aria-label': '부위 서버 주소' }), st = H('span.iop-state', null, '확인하는 중');
  const merge = H('input', { type: 'checkbox', checked: C.mergeFace });
  const check = async () => { settings.set('parts', { ...partsCfg(), url: url.value.trim() }); st.textContent = '확인하는 중'; try { const i = await (await partsFetch('/info')).json(); st.textContent = `연결됨: ${i.device === 'cuda' ? '그래픽카드' : 'CPU'}로 돌아가요`; } catch (e) { st.textContent = e.message; } };
  url.addEventListener('change', check); check();
  dialog({ title: '부위별로 레이어 나누기', body: H('div.form', null,
    H('p.set-note', null, '고른 레이어를 이 PC의 부위 서버로 보내 머리카락, 얼굴, 윗옷과 몸통, 팔과 손, 다리 같은 부위로 나눠요. 두 사람이 겹친 그림은 먼저 사람별로 나누고 한 사람씩 하면 더 잘 돼요. 켜는 법은 도움말 > 부위 서버 켜는 법에 있어요.'),
    H('label.field', null, H('span.field-name', null, '주소'), url, st),
    H('label.check', null, merge, '눈, 코, 입, 귀는 얼굴에 합치기')),
    buttons: [{ label: '취소' }, { label: '나누기', primary: true, run: () => {
      settings.set('parts', { ...partsCfg(), url: url.value.trim(), mergeFace: merge.checked });
      runParts(canvasOf(), l, merge.checked).catch(e => toast('부위별로 나누기: ' + (e.message || '실패했어요'), 'err'));
    } }] });
}
async function runParts(c, l, mergeFace) {
  await runJob('부위별로 나누기', async (j, say) => {
    j.m0 = l.mediaId; const bmp = await layerPic(l), name = l.name, W = bmp.width, H0 = bmp.height, k = Math.min(1, 1600 / Math.max(W, H0));
    const send = mk(Math.round(W * k), Math.round(H0 * k)), sg = send.getContext('2d'); sg.fillStyle = '#ffffff'; sg.fillRect(0, 0, send.width, send.height); sg.drawImage(bmp, 0, 0, send.width, send.height);   // 투명한 곳은 흰 바탕으로
    say('부위 서버가 나누는 중 (그래픽카드면 수십 초, CPU면 몇 분 걸려요)', 0.2);
    const r = await (await partsFetch('/parts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: await b64(send) }), signal: j.signal }, 30 * 60 * 1000)).json();
    if (r.error) throw new Error(r.error); check(j);
    const labImg = await createImageBitmap(await (await fetch(r.labels)).blob()), lc = mk(W, H0), lg = lc.getContext('2d', { willReadFrequently: true });
    lg.imageSmoothingEnabled = false; lg.drawImage(labImg, 0, 0, W, H0); const ld = lg.getImageData(0, 0, W, H0).data;
    const ac = mk(W, H0), ag = ac.getContext('2d', { willReadFrequently: true }); ag.drawImage(bmp, 0, 0); const ad = ag.getImageData(0, 0, W, H0).data;
    const N = W * H0, groups = new Map();
    for (let i = 0; i < N; i++) { if (ad[i * 4 + 3] < 8) continue; let p = ld[i * 4] - 1; if (p >= 0 && mergeFace && FACE_IN.has(p)) p = 2; groups.set(p, (groups.get(p) || 0) + 1); }
    const keep = [...groups].filter(([p, n]) => p >= 0 && n > N * 0.002).map(([p]) => p).sort((a, b) => a - b);
    if (!keep.length) { toast('나눌 부위를 찾지 못했어요.'); return; }
    ready(j, c, l, true); say('레이어를 만드는 중', 0.9); let at = c.layers.indexOf(l); const made = [];
    for (const p of [...keep, -1]) {
      const m = mk(W, H0), mg = m.getContext('2d'), md = mg.createImageData(W, H0); let any = 0;
      for (let i = 0; i < N; i++) { let q = ld[i * 4] - 1; if (q >= 0 && mergeFace && FACE_IN.has(q)) q = 2; if (p === -1 ? (q < 0 || !keep.includes(q)) : q === p) { md.data[i * 4 + 3] = 255; any++; } }
      if (!any) continue; mg.putImageData(md, 0, 0);
      const n = { ...l, ...(l.adj ? { adj: { ...l.adj } } : {}), id: uid('l'), name: `${name} ${p === -1 ? '나머지' : PART_KO[p]}` }; await swapImage(n, cut(bmp, m), p === -1 ? '나머지' : PART_KO[p]); made.push(n);
    }
    // 그리는 순서: 다리·아랫도리가 아래, 머리카락이 위 (대략)
    const ORDER = [17, 16, 14, 15, 13, 11, 9, 10, 12, 2, 5, 6, 3, 4, 7, 8, 1, 0, 18];
    made.sort((a, b) => ORDER.indexOf(PART_KO.findIndex(t => a.name.endsWith(t))) - ORDER.indexOf(PART_KO.findIndex(t => b.name.endsWith(t))));
    c.layers.splice(at, 1, ...made); commit('부위별로 나누기'); toast(`부위 ${made.length}개로 나눴어요. 원래 레이어는 되돌리기로 돌아와요.`);
  });
}
export function partsHelp() {
  const where = H('p', null), boxes = [codeBox('pip install --no-cache-dir einops pillow numpy'), codeBox(() => `cd /d "${toolBase()}"`), codeBox('python potato_parts_server.py')];
  const redo = () => { where.textContent = `받은 파일을 ${toolBase()} 폴더에 넣어 주세요. 모델(약 1.3GB)은 그 옆의 potato-parts 폴더에 받아요.`; boxes.forEach(b => b.redo()); };
  redo();
  dialog({ title: '부위 서버 켜는 법', wide: true, body: H('div.form.iop-help', null,
    H('p', null, '부위 서버는 See-through의 부위 나누기 모델을 이 PC에서 돌리는 작은 프로그램이에요. 모델이 커서(약 1.3GB) 편집기 안에서는 못 돌리고, 따로 켜서 이어요. 그림은 이 PC 밖으로 나가지 않아요.'),
    diskChooser(redo),
    H('b', null, '1. 준비'),
    H('p', null, 'IOPaint 켜는 법의 1, 2번(파이썬과 torch 설치)을 먼저 해 주세요. 그다음 명령 프롬프트에 아래 줄을 붙여 넣어요.'),
    boxes[0].el,
    H('b', null, '2. 서버 파일 받기'),
    H('p', null, H('button.btn.small', { onclick: () => download(new Blob([PARTS_SERVER], { type: 'text/x-python' }), 'potato_parts_server.py') }, 'potato_parts_server.py 받기')), where,
    H('b', null, '3. 켜기 (쓸 때마다)'),
    H('p', null, '명령 프롬프트에 아래 두 줄을 차례로 붙여 넣어요. 처음 켤 때 모델을 받아요.'),
    boxes[1].el, boxes[2].el,
    H('p.set-note', null, '"준비됐어요"가 나오면 쓸 수 있어요. 그래픽카드 메모리가 모자라다고 나오면 python potato_parts_server.py --cpu로 켜 주세요. CPU로는 한 장에 몇 분 걸려요.'),
    H('p.set-note', null, '이 모델은 옷 입은 캐릭터로 배운 모델이라, 맨살인 팔은 "팔과 손", 다리는 "다리"로 나오고 몸통은 "윗옷과 몸통"으로 나와요. 시험해 보니 빨간 옷을 머리카락으로 착각하는 일도 있었어요.')),
    buttons: [{ label: '닫기', primary: true }] });
}

// AI 팩 저장 폴더 옮기기 (진행은 AI 작업 줄에 보여요)
async function moveTo(to) {
  try { await runJob('AI 팩 옮기기', async (j, say) => { say('옮기는 중', 0.02); const n = await movePacks(to, (d, t) => say(`옮기는 중 (${mb(d)} / ${mb(t)})`, t ? d / t : 1)); toast(n ? `팩 파일 ${n}개를 옮겼어요. 이제 ${to || '기본 자리'}에 저장해요.` : `이제 AI 팩을 ${to || '기본 자리'}에 저장해요.`); }, { hold: false, ai: false, stop: false, errText: e => String(e.message || e) }); }
  catch (e) { toast('AI 팩을 옮기지 못했어요. ' + (e.message || e), 'err'); }
}
