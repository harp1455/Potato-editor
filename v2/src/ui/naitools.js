// NovelAI 디렉터 도구: 고른 레이어를 보내서 선화·스케치·색·표정·군더더기 지우기 결과를 새 레이어로 받아요
// 그림 정보: 그림에 든 NAI 프롬프트·설정 보기·복사·패널 채우기, 프롬프트로 보관함 그림 찾기. 상태 줄의 NAIS3 잇기·이번 달 API 금액 칸
import { h } from './dom.js';
import { imgOnly } from './aicut.js';
import { state, commit, emit, hold, withProject, addMediaClosed, canvasOf, layerOf, ensureBitmap, addMedia, ensureFolder, mediaBlob } from '../core/store.js';
import { addCmd, run } from '../core/cmd.js';
import { settings } from '../core/settings.js';
import { NAI_TOOLS, NAI_EMOTIONS, NAI_SAMPLERS, NAI_SPOTS, naiAugment, naiUpscale, upscaleCost, NAI_UP_MAX } from '../api/nai.js';
import { layerPic } from '../rooms/image.js';
import { dialog, toast, confirmBox, showMenu } from './overlay.js';
import { overlay, grown, statusChips, layerOf as picOf } from './aitools.js';   // picOf: AI가 다룰 그림 레이어 (글자·붓 자국·흰칠 레이어를 골랐으면 그 아래 그림)
import { aiHooks, runJob, jobs } from '../core/ai.js';
import { fillFrom, pictureInfo, mediaInfo, copyText, NO_INFO } from './naipanel.js';
import { linkState, startWatch, stopWatch, resumeWatch, resumeClick, sendFileOut } from '../core/link.js';
import { usageLog } from '../api/gemini.js';
import { monthOf, budget, krw } from '../core/cost.js';
import { picked } from './bin.js';
import { hasMeta } from '../core/files.js';

const MAX = 1536 * 1024;   // 이보다 크면 줄여서 보내요 (Anlas가 크기에 따라 들어요)
const b64 = async c => { const b = await new Promise(r => c.toBlob(r, 'image/png')), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };

// NovelAI 디렉터 도구·화질 2배도 Anlas를 쓰는 일이에요. 그래서 다른 작업으로 바꿔도 멈추지 않고(그 작업의 되돌리기만 쉬어요), 받은 그림은 시작한 작업에 넣어요.
// 그림판·레이어는 받을 때 id로 다시 찾고, 시작한 작업이 닫혀 있으면 그 작업의 보관함 NovelAI 폴더에 넣어요. 상태 줄 AI 칸·AI 작업 패널에서 멈추고 다시 해요.
// fn(j, say, c, l, from) — from = { pid, pname }(시작한 작업). at = { c, l } (다시 하기·화질 2배: 그 그림판·레이어를 id로)
async function naiJob(title, fn, at) {
  let c, l;
  if (at) { c = (at.c && state.project.canvases.find(x => x.id === at.c.id)) || null; l = (c && at.l && c.layers.find(x => x.id === at.l.id)) || null; if (!c || !l) { toast(`${title}: 할 그림판이나 레이어가 없어졌어요. 레이어를 골라서 다시 해 주세요.`, 'err'); return; } }
  else { c = canvasOf(); l = layerOf(); const k = l && l.link && !l.link.free && l.link, under = k && k.kind === 'censor' && c && c.layers.find(x => x.id === k.of); if (under) l = under; }   // 흰칠 덮개를 골랐으면 그 아래 그림으로 (다른 AI 도구처럼)
  if (!c || !l) return;
  const key = title + ':' + l.id;
  if (jobs.some(o => o.state === 'run' && o.key === key)) { toast(`'${title}' 작업이 벌써 돌고 있어요. 진행은 아래 상태 줄이나 AI 작업 패널에서 봐요.`); return; }
  const from = { pid: state.project.id, pname: state.project.name }, free = hold({ keep: true, title });
  try { await runJob(title, (j, say) => { j.keep = true; j.m0 = l.mediaId; return fn(j, say, c, l, from); }, { hold: false, ai: false, key, retry: () => naiJob(title, fn, { c, l }) }); }
  catch (e) { toast(`${title}: ${e.message || 'NovelAI 요청이 실패했어요.'}`, 'err'); }
  finally { free(); }
}
// 받은 그림을 시작한 작업(닫혀 있음)의 보관함 NovelAI 폴더에 넣어요. 그 작업이 지워졌으면 false (지금 작업에 넣어요)
async function toClosed(from, file, label) {
  const r = await addMediaClosed(from.pid, [file], 'NovelAI', { meta: await hasMeta(file) }, 'NovelAI 그림 받기');
  if (r) toast(`${label}: 그리는 사이 다른 작업으로 바꿔서, 받은 그림은 '${r.name}' 작업의 보관함 NovelAI 폴더에 넣었어요.`);
  return !!r;
}

// 결과는 고른 레이어와 같은 자리(옮기기·크기·돌리기·뒤집기)의 새 레이어로 올라가고, 원래 레이어와 함께 움직여요. 진행과 멈추기는 상태 줄에 보여요
function send(tool, extra = {}) {
  const label = NAI_TOOLS.find(t => t[0] === tool)[1];
  return naiJob('NovelAI ' + label, async (j, say, c, l, from) => {
    say('NovelAI에 보내는 중', 0.1);
    const bmp = await layerPic(l), k = Math.min(1, Math.sqrt(MAX / (bmp.width * bmp.height)));
    const w = Math.max(64, Math.round(bmp.width * k)), hh = Math.max(64, Math.round(bmp.height * k));
    const t = document.createElement('canvas'); t.width = w; t.height = hh; t.getContext('2d').drawImage(bmp, 0, 0, w, hh);
    const blob = await naiAugment({ tool, image: await b64(t), width: w, height: hh, ...extra }, j.signal), out = await createImageBitmap(blob), ow = out.width; out.close();
    const lname = l.name, file = new File([blob], `${lname} ${label}.png`, { type: 'image/png' });
    say('받은 그림을 넣는 중', 0.95);
    await withProject(from.pid, async here => {
      if (!here && await toClosed(from, file, label)) return;
      // 멈추기를 누르기 전에 이미 받았거나, 그 사이 그림판이나 레이어가 없어졌으면: Anlas를 쓴 그림이라 버리지 않고 보관함의 NovelAI 폴더에 넣어 둬요
      // 그림판과 레이어는 id로 다시 찾아요 (시작할 때 잡아 둔 것이 낡았어도 지금 작업의 것에 넣게)
      c = (here && state.project.canvases.find(x => x.id === c.id)) || null; l = (c && c.layers.find(x => x.id === l.id)) || null;
      if (j.stop || !c || !l) { await addMedia(file, ensureFolder('NovelAI'), { meta: await hasMeta(blob) }); commit('NovelAI 그림 받기'); toast(`${label}: ${j.stop ? '멈추기 전에 이미 그림이 와서' : !here ? `그리는 사이 '${from.pname}' 작업이 지워져서` : '그 사이 레이어가 바뀌어서'}, 받은 그림은 ${here ? '보관함의 NovelAI 폴더에만' : '지금 작업의 보관함 NovelAI 폴더에'} 넣어 뒀어요.`); return; }
      const nl = await overlay(c, l, blob, `${l.name} ${label}`, 'nai.' + tool, { keep: true, hidden: false, w: ow }), away = state.project.activeCanvas !== c.id;
      if (!away) state.project.sel = nl.id;   // 그리는 사이 다른 그림판(탭)으로 갔으면 보던 레이어 고르기는 그대로
      commit('NovelAI ' + label);
      toast(`${label}: ${away ? `'${c.name}' 그림판에 ` : ''}새 레이어로 올렸어요.${k < 1 ? ' 그림이 커서 줄여 보냈어요.' : ''}`);
    });
  });
}

function ask(tool) {
  const o = { emotion: 'happy', prompt: '', weaken: 0, ...(settings.get('naiTool_' + tool) || {}) }, keep = () => settings.set('naiTool_' + tool, o);
  const emo = tool === 'emotion';
  dialog({ title: emo ? '표정 바꾸기' : '색 입히기',
    body: h('div.vid-form', null,
      h('p.dlg-text', null, emo ? '고른 레이어의 인물 표정을 바꿔 새 레이어로 올려요. 얼굴이 크게 보이는 그림일수록 잘 돼요.' : '선화나 흑백 그림에 색을 입혀 새 레이어로 올려요.'),
      emo && h('label.field', null, h('span.field-name.w', null, '표정'), h('select.text', { 'aria-label': '표정', onchange: e => { o.emotion = e.target.value; } }, NAI_EMOTIONS.map(([v, t]) => h('option', { value: v, selected: o.emotion === v }, t)))),
      h('label.field', null, h('span.field-name.w', null, emo ? '덧붙일 말' : '색 설명'), h('input.text', { type: 'text', value: o.prompt, 'aria-label': emo ? '덧붙일 말' : '색 설명', placeholder: emo ? 'tears, blush (비워도 돼요)' : 'red hair, blue eyes (비워도 돼요)', oninput: e => { o.prompt = e.target.value; } })),
      h('label.field', null, h('span.field-name.w', null, '원본 지키기'), h('input.range', { type: 'range', min: 0, max: 5, step: 1, value: o.weaken, 'aria-label': '원본 지키기', oninput: e => { o.weaken = +e.target.value; e.target.nextSibling.textContent = o.weaken; } }), h('span.field-unit', null, String(o.weaken))),
      h('p.dlg-text', null, '숫자가 클수록 원본에서 덜 바뀌어요. 한 번 보낼 때마다 Anlas가 들어요.')),
    buttons: [{ label: '취소' }, { label: '보내기', primary: true, run: () => { keep(); send(tool, o); } }] });
}

// 화질 2배: 레이어의 그림을 2배 큰 그림으로 바꿔 끼워요 (원본은 보관함에 남아요). 바탕 그림이면 그림판도 2배로 커져서 내보내는 그림이 커져요
async function up2() {
  const l0 = picOf(); if (!l0) return;   // 다른 AI 도구처럼 글자·흰칠 레이어를 골랐으면 그 아래 그림을 키워요 (글자를 쓴 뒤 바로 눌러도 글자에 Anlas를 쓰지 않게)
  const b0 = await layerPic(l0), cost = upscaleCost(b0.width, b0.height);
  if (!cost) { toast(`NovelAI 화질 키우기는 ${NAI_UP_MAX.toLocaleString()}픽셀까지만 받아요 (예: 2048 × 1536). 이 그림은 ${b0.width} × ${b0.height}이에요. AI 메뉴의 '화질 2배로 키우기'는 크기 제한이 없어요.`, 'err'); return; }
  if (!await confirmBox('NovelAI로 화질 2배 키우기', `${b0.width} × ${b0.height} 그림을 ${b0.width * 2} × ${b0.height * 2}로 키워요. Anlas가 ${cost}쯤 들어요. 실제로 드는 양은 NovelAI가 정해요.`, '키우기')) return;
  return naiJob('NovelAI 화질 키우기', async (j, say, c, l, from) => {
    say('NovelAI가 화질을 키우는 중', 0.2);
    const m = state.project.media.find(x => x.id === l.mediaId) || { name: l.name, folder: null };   // 받는 사이 다른 작업을 열어도 이름·폴더를 알게 미리
    const bmp = await layerPic(l), t = document.createElement('canvas'); t.width = bmp.width; t.height = bmp.height; t.getContext('2d').drawImage(bmp, 0, 0);
    const blob = await naiUpscale(await b64(t), bmp.width, bmp.height, j.signal), file = new File([blob], `${m.name.replace(/\.[a-z0-9]+$/i, '')} NAI 2배.png`, { type: 'image/png' });
    say('받은 그림을 넣는 중', 0.95);
    await withProject(from.pid, async here => {
      if (!here && await toClosed(from, file, '화질 키우기')) return;
      c = (here && state.project.canvases.find(x => x.id === c.id)) || null; l = (c && c.layers.find(x => x.id === l.id)) || null;   // 낡은 것 대신 지금 작업의 그림판·레이어를 id로
      const nm = await addMedia(file, c ? m.folder || null : ensureFolder('NovelAI'), { meta: await hasMeta(blob) }), nb = await ensureBitmap(nm.id);
      // 멈추기 전에 이미 받았거나 그 사이 레이어가 바뀌었으면 Anlas를 쓴 그림이라 보관함에 남겨 둬요. 다른 일이 이 레이어 그림을 먼저 바꿨으면 덮어쓰지 않아요
      if (j.stop || !c || !l || l.mediaId !== j.m0) { commit('NovelAI 그림 받기'); toast(j.stop ? '멈추기 전에 이미 키운 그림이라, 보관함에 넣어 뒀어요.' : !here ? `키우는 사이 '${from.pname}' 작업이 지워져서, 키운 그림은 지금 작업의 보관함 NovelAI 폴더에 넣어 뒀어요.` : '그 사이 레이어가 바뀌어서, 키운 그림은 보관함에만 넣어 뒀어요.'); return; }
      const k = nb.width / bmp.width; l.scale /= k; l.mediaId = nm.id; grown(c, l, k, 'NovelAI 화질 2배', nb);
    });
  }, { c: canvasOf(), l: l0 });
}

// ---- 그림 정보 ----
const KIND = { PromptGenerateRequest: '글로 그림 만들기', Img2ImgRequest: '그림 바탕으로 다시 그리기', NativeInfillingRequest: '고른 곳만 다시 그리기' };
const spotName = c => { const k = Object.entries(NAI_SPOTS).find(([, v]) => Math.abs(v[1] - c.x) < 0.05 && Math.abs(v[2] - c.y) < 0.05); return k ? k[1][0] : `x ${c.x}, y ${c.y}`; };
const eul = w => { const c = String(w).charCodeAt(String(w).length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? '을' : '를'; };   // 받침이 있으면 '을'
const long = (t, label) => h('div', { style: 'display:flex;gap:6px;align-items:flex-start' }, h('div.nai-text', { style: 'flex:1;white-space:pre-wrap;word-break:break-word;max-height:9.5em;overflow:auto;user-select:text', tabindex: '0', 'aria-label': label }, t || '(비어 있어요)'), t ? h('button.btn.small', { title: label + ' 복사', onclick: () => copyText(t, `${label}${eul(label)} 복사했어요.`) }, '복사') : null);
// 그림 정보 창: id = 보관함 그림 (없으면 고른 레이어 → 그림판의 다른 그림)
export async function infoDialog(id) {
  const r = await pictureInfo(id);
  if (!r) { toast('정보를 볼 그림이 없어요. 레이어를 고르거나 보관함 그림을 우클릭해 주세요.', 'err'); return; }
  const { m, I } = r; if (!I) { toast(NO_INFO, 'err'); return; }
  let seed = !!settings.get('naiFillSeed');
  const rows = [['프롬프트', long(I.prompt, '프롬프트')], ['빼고 싶은 것', long(I.negative, '빼고 싶은 것')],
    ...I.chars.map((c, i) => [`${i + 1}번째 인물`, h('div', null, long(c.prompt, `${i + 1}번째 인물 설명`), c.uc ? h('p.dlg-text', { style: 'margin:4px 0 0' }, '빼고 싶은 것: ' + c.uc) : null, I.coords && c.center ? h('p.dlg-text', { style: 'margin:4px 0 0' }, '자리: ' + spotName(c.center)) : null)]),
    ['씨앗', h('div', { style: 'display:flex;gap:6px;align-items:center' }, h('span', { style: 'user-select:text' }, I.seed != null ? String(I.seed) : '모름'), I.seed ? h('button.btn.small', { onclick: () => copyText(String(I.seed), '씨앗을 복사했어요.') }, '복사') : null)],
    ['설정', [I.width && `${I.width} × ${I.height}`, I.steps && `${I.steps}스텝`, I.scale != null && `따르는 정도 ${I.scale}`, I.cfgRescale && `리스케일 ${I.cfgRescale}`, I.sampler && ((NAI_SAMPLERS.find(x => x[0] === I.sampler) || [0, I.sampler])[1]), I.variety && '다양하게'].filter(Boolean).join(', ') || '모름'],
    ['종류', (KIND[I.request] || I.request || '모름') + (/img2img/i.test(I.request) && I.strength != null ? ` (바꾸는 정도 ${Math.round(I.strength * 100)}%)` : '')],
    ['모델', [I.source, I.time ? `${I.time.toFixed(1)}초 걸림` : ''].filter(Boolean).join(', ') || '모름']];
  dialog({ title: '그림 정보', wide: true,
    body: h('div.vid-form', null,
      h('p.dlg-text', null, `${m.name} (${m.w} × ${m.h})` + (I.from === 'stealth' ? '. 글자 칸은 지워졌지만 그림 속 숨은 정보에서 읽었어요.' : '')),
      h('table.plan', null, h('tbody', null, rows.map(([a, b]) => h('tr', null, h('th', { scope: 'row', style: 'white-space:nowrap' }, a), h('td', null, b))))),
      h('label.check', null, h('input', { type: 'checkbox', checked: seed, onchange: e => { seed = e.target.checked; settings.set('naiFillSeed', seed); } }), '패널에 채울 때 씨앗도 같게 (같은 구도로 조금씩 바꿔 뽑을 때)')),
    buttons: [{ label: '설정 전부 복사', run: () => { copyText(JSON.stringify(I.raw, null, 1), '그림의 설정(JSON)을 복사했어요.'); return false; } },
      { label: 'NAIS3로 보내기', run: () => { mediaBlob(m.id).then(b => b && sendFileOut(b, m.name)); return false; } },
      { label: '닫기' }, { label: 'NovelAI 패널에 채우기', primary: true, run: () => fillFrom(I, seed) }] });
}
async function fillCmd(id) {
  const r = await pictureInfo(id);
  if (!r) { toast('채울 그림이 없어요. 레이어를 고르거나 보관함 그림을 우클릭해 주세요.', 'err'); return; }
  if (!r.I) { toast(NO_INFO, 'err'); return; }
  fillFrom(r.I, !!settings.get('naiFillSeed'));
}
// 프롬프트로 보관함 그림 찾기: 그림마다 든 NAI 정보를 한 번 읽어 두고(이번에 켠 동안), 이름·프롬프트·인물별 설명에서 찾아요
function findDialog() {
  const all = state.project.media.filter(m => !m.hidden && m.type !== 'video'), info = new Map();
  let q = settings.get('naiFind') || '', only = false, done = 0, stop = false;
  const status = h('p.dlg-text', { role: 'status' }), grid = h('div.nai-find', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px;max-height:50vh;overflow:auto;margin-top:8px' });
  const hits = () => { const terms = q.toLowerCase().split(/[,\n]+/).map(t => t.trim()).filter(Boolean);
    return all.filter(m => { const I = info.get(m.id); if (only && !I && !m.prompt) return false; const txt = (m.name + '\n' + (I ? I.prompt + '\n' + I.chars.map(c => c.prompt).join('\n') : m.prompt || '')).toLowerCase(); return terms.every(t => txt.includes(t)); }); };   // 아직 못 읽은 그림은 보관함에 적어 둔 짧은 프롬프트로
  const paint = () => {
    const list = hits(); status.textContent = (done < all.length ? `그림 ${all.length}장 중 ${done}장의 정보를 읽었어요. ` : '') + (q.trim() || only ? `찾은 그림 ${list.length}장` : `그림 ${all.length}장`) + (done >= all.length ? `, NAI 정보가 든 그림 ${info.size}장` : '');
    grid.replaceChildren(...list.slice(0, 300).map(m => { const I = info.get(m.id);
      return h('button.media', { style: 'display:flex;flex-direction:column;gap:2px;padding:4px;height:auto', title: `${m.name}${I ? '\n' + I.prompt.slice(0, 300) : '\nNAI 정보 없음'}\n눌러서 보관함에서 고르기, 두 번 눌러 그림 정보`, 'aria-label': m.name, onclick: () => pickIn([m.id]), ondblclick: () => infoDialog(m.id) },
        h('img', { src: state.thumbs.get(m.id) || '', alt: '', style: 'width:100%;aspect-ratio:1;object-fit:cover' }), h('span.media-name', { style: 'font-size:11px' }, m.name)); }));
  };
  const input = h('input.text', { type: 'search', value: q, 'aria-label': '찾을 말', placeholder: '예: smile, ep3 (쉼표로 나누면 모두 들어간 그림)', oninput: e => { q = e.target.value; settings.set('naiFind', q); paint(); } });
  const d = dialog({ title: '프롬프트로 그림 찾기', wide: true, onClose: () => { stop = true; },
    body: h('div.vid-form', null, h('p.dlg-text', null, '보관함 그림의 이름과, 그림에 든 NAI 프롬프트·인물별 설명에서 찾아요. 누르면 보관함에서 골라져요.'), input,
      h('label.check', null, h('input', { type: 'checkbox', onchange: e => { only = e.target.checked; paint(); } }), 'NAI 정보가 든 그림만'), status, grid),
    buttons: [{ label: '닫기' }, { label: '찾은 그림 모두 고르기', primary: true, run: () => { const ids = hits().map(m => m.id); if (!ids.length) { toast('찾은 그림이 없어요.'); return false; } pickIn(ids); } }] });
  paint(); setTimeout(() => input.focus(), 30);
  (async () => { let t = 0; for (const m of all) { if (stop) return; const I = await mediaInfo(m); if (I) info.set(m.id, I); done++; if (Date.now() - t > 250) { t = Date.now(); paint(); } } paint(); })();
  return d;
}
// 보관함에서 그 그림들을 골라 두고 보이게 해요
function pickIn(ids) {
  picked.clear(); ids.forEach(id => picked.add(id)); emit();
  setTimeout(() => { const el = document.querySelector(`.bin-tree .media[data-id="${ids[0]}"]`); if (el) el.scrollIntoView({ block: 'nearest' }); }, 60);
  toast(ids.length > 1 ? `보관함에서 그림 ${ids.length}장을 골랐어요.` : '보관함에서 골랐어요.');
}

// ---- 상태 줄 칸 ----
// NAIS3 잇기: 켜져 있으면 '● NAIS3 12장'(누르면 메뉴), 지난번에 켠 채로 닫았으면 '이어서 지켜보기'
function linkMenu(e) {
  const K = linkState(), into = settings.get('linkInto') || 'one';
  showMenu([{ head: `'${K.name}' 지켜보는 중 (가져온 그림 ${K.got}장)` },
    { label: '방금 들어온 그림 고르기', disabled: !K.fresh.length, run: () => pickIn(K.fresh.filter(id => state.project.media.some(m => m.id === id))) },
    { label: '새로 온 그림 모두 봤어요 (NEW 표시 지우기)', disabled: !state.project.media.some(m => m.fresh), run: () => run('bin.seenAll') },
    '-',
    { label: `'${settings.get('linkFolder') || 'NAIS3에서 온 그림'}' 한 곳에 넣기`, checked: into !== 'date', run: () => settings.set('linkInto', 'one') },
    { label: '그 안에 날짜별 폴더로 넣기', checked: into === 'date', run: () => settings.set('linkInto', 'date') },
    { label: '지금 작업실에 바로 놓기 (레이어·고른 컷)', checked: !!settings.get('linkToCanvas'), run: () => settings.set('linkToCanvas', !settings.get('linkToCanvas')) },
    '-',
    { label: '다른 폴더 지켜보기…', run: () => startWatch(true) },
    { label: '지켜보기 멈추기', run: () => stopWatch() }], e.clientX, e.clientY - 4, e.currentTarget);
}
function linkChip() {
  const K = linkState();
  if (K.on) return h('button.st-cell.st-btn.st-link', { title: `NAIS3의 '${K.name}' 폴더를 지켜보는 중이에요. 이번에 그림 ${K.got}장을 가져왔어요. 눌러서 메뉴`, onclick: linkMenu }, h('span', { style: 'color:#4caf50;margin-right:5px', 'aria-hidden': 'true' }, '●'), `NAIS3 ${K.got}장`);
  if (K.resume) return h('button.st-cell.st-btn.st-link', { title: `지난번에 '${K.name}' 폴더를 지켜보던 채로 닫았어요. 눌러서 이어서 지켜봐요. 우클릭하면 그만 묻기`, onclick: () => resumeClick(), oncontextmenu: e => { e.preventDefault(); showMenu([{ label: '이어서 지켜보기', run: () => resumeClick() }, { label: '그만 지켜보기 (다음에 묻지 않기)', run: () => stopWatch() }], e.clientX, e.clientY - 4); } }, 'NAIS3 이어서 지켜보기');
  return null;
}
// 이번 달 API 금액: 제미나이는 요금표로 어림한 원, NovelAI는 확인한 Anlas. 예산을 넘으면 빨갛게, 그달에 한 번 알려요
// 상태 줄은 마우스를 움직일 때마다 다시 그려서, 기록은 바뀌었을 때만 다시 세요 (새 줄은 맨 앞에 붙어요. 달이 바뀌면 다시)
let memo = { k: '', M: null };
const won = usd => Math.round(usd * krw()).toLocaleString('ko-KR') + '원';
function monthNow() { let raw = ''; try { raw = localStorage.getItem('potato2.usage') || ''; } catch (_) { /* 저장 공간이 막혀 있음 */ } const k = raw.length + '|' + raw.slice(0, 48) + '|' + new Date().getMonth(); if (memo.k !== k) memo = { k, M: monthOf(usageLog()) }; return memo.M; }
function costChip() {
  const gem = !!String(settings.get('apiKey') || '').trim(), M = monthNow(), b = budget(), over = b > 0 && M.usd * krw() > b;
  if (!gem && !M.usd && !M.anlas && !b) return null;   // 제미나이 키가 없고 이번 달에 쓴 것도 없으면 숨겨요
  if (over && settings.get('apiBudgetWarned') !== M.key) { settings.set('apiBudgetWarned', M.key); setTimeout(() => toast(`이번 달 API 금액이 예산(${b.toLocaleString('ko-KR')}원)을 넘었어요: ${won(M.usd)}. 상태 줄의 API를 눌러 예산을 바꿀 수 있어요.`, 'err'), 300); }
  return h('button.st-cell.st-btn.st-api', { title: `이번 달 제미나이 API 금액(요금표로 어림)${b ? ` / 예산 ${b.toLocaleString('ko-KR')}원` : ''}${M.nai ? `, NovelAI ${M.nai}번 요청에 ${M.anlas.toLocaleString('ko-KR')} Anlas` : ''}. 눌러서 예산 정하기`, style: 'min-width:0;overflow:hidden' + (over ? ';color:var(--bad)' : ''), onclick: budgetDialog },   // 좁은 창에서는 줄여 보여요
    h('span', { style: 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, [gem || M.usd || b ? `API ${won(M.usd)}${b ? ' / ' + b.toLocaleString('ko-KR') + '원' : ''}` : '', M.anlas ? `${M.anlas.toLocaleString('ko-KR')} Anlas` : ''].filter(Boolean).join(' · ')));
}
export function budgetDialog() {
  const M = monthOf(usageLog());
  const inp = h('input.num', { type: 'number', min: 0, step: 1000, value: budget() || '', placeholder: '없음', 'aria-label': '이번 달 예산 (원)', style: 'width:110px' });
  dialog({ title: 'API 금액과 예산',
    body: h('div.vid-form', null,
      h('table.plan', null, h('tbody', null, [['이번 달 제미나이', `${won(M.usd)} ($${M.usd.toFixed(2)})`], ['이번 달 NovelAI', M.nai ? `${M.nai}번 요청, ${M.anlas.toLocaleString('ko-KR')} Anlas` : '쓰지 않았어요']].map(([a, v]) => h('tr', null, h('th', { scope: 'row' }, a), h('td', null, v))))),
      h('label.field', null, h('span.field-name.w', null, '한 달 예산'), inp, h('span.field-unit', null, '원')),
      h('p.dlg-text', null, '제미나이 금액이 예산을 넘으면 상태 줄의 금액이 빨개지고 그달에 한 번 알려 드려요. 비우면 예산 없이 금액만 보여요. 제미나이 금액은 요금표로 어림한 값이고, NovelAI는 요청 앞뒤로 남은 Anlas를 확인해 센 값이에요.')),
    buttons: [{ label: '기록 보기', run: () => { run('help.usage'); } }, { label: '닫기' }, { label: '정하기', primary: true, run: () => { const v = Math.max(0, Math.round(+inp.value || 0)); settings.set('apiBudget', v); if (settings.get('apiBudgetWarned') === M.key && !(v > 0 && M.usd * krw() > v)) settings.set('apiBudgetWarned', ''); emit(); toast(v ? `한 달 예산을 ${v.toLocaleString('ko-KR')}원으로 정했어요.` : '예산을 없앴어요.'); } }] });
}

export function registerNaiTools() {
  statusChips.push(linkChip, costChip);
  aiHooks.link = { resumeWatch, resumeClick, sendFileOut }; aiHooks.naiInfo = { infoDialog, findDialog, budgetDialog };   // 시험용
  // 지난번에 NAIS3 폴더를 지켜보던 채로 닫았으면 이어서 지켜봐요 (작업을 다 연 다음에)
  const later = () => (state.project ? setTimeout(() => resumeWatch().catch(() => {}), 1200) : setTimeout(later, 300)); later();
  addCmd({ id: 'nai.info', title: '그림 정보 보기 (NAI 프롬프트·씨앗)…', menu: 'AI', group: 'naiinfo', words: '메타데이터 metadata 프롬프트 씨앗 시드 seed 설정 정보 노벨 nai 복사', run: id => infoDialog(typeof id === 'string' ? id : null) });
  addCmd({ id: 'nai.fill', title: '그림의 NAI 정보로 NovelAI 패널 채우기', menu: 'AI', group: 'naiinfo', words: '메타데이터 metadata 프롬프트 불러오기 씨앗 시드 노벨 nai 인페인트', run: id => fillCmd(typeof id === 'string' ? id : null) });
  addCmd({ id: 'nai.find', title: '프롬프트로 보관함 그림 찾기…', menu: 'AI', group: 'naiinfo', words: '찾기 검색 태그 search 보관함 프롬프트 nai', enabled: () => state.project.media.length > 0, run: findDialog });
  addCmd({ id: 'app.apiBudget', title: 'API 금액과 한 달 예산…', menu: '도움말', words: '예산 비용 요금 금액 budget 제미나이 anlas', run: budgetDialog });
  const ok = () => !!picOf() && !!settings.get('naiToken');
  addCmd(imgOnly({ id: 'nai.up2', title: 'NovelAI: 화질 2배로 키우기…', menu: 'AI', group: 'nai', words: '업스케일 해상도 선명 upscale 노벨 nai', enabled: () => ok() && !picOf().locked, run: up2 }));   // 그림판의 레이어에 해요 (다른 작업실에서는 꺼요)
  for (const [tool, label] of NAI_TOOLS) {
    const form = tool === 'colorize' || tool === 'emotion';
    addCmd(imgOnly({ id: 'nai.' + tool, title: `NovelAI: ${label}${form ? '…' : ''}`, menu: 'AI', group: 'nai', words: '디렉터 director 노벨 nai', enabled: ok, run: () => (form ? ask(tool) : send(tool)) }));
  }
}
