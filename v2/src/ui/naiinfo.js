// 그림에 든 NAI 정보: 프롬프트·씨앗·설정 보기와 복사, 프롬프트로 보관함 그림 찾기. 모두 이 컴퓨터 안에서 그림 파일을 읽어서 해요
import { h } from './dom.js';
import { state, emit, patchMedia, canvasOf, layerOf, mediaBlob } from '../core/store.js';
import { addCmd } from '../core/cmd.js';
import { settings } from '../core/settings.js';
import { NAI_SAMPLERS, NAI_SPOTS, naiMeta } from '../core/naimeta.js';
import { dialog, toast } from './overlay.js';
import { aiHooks } from '../core/ai.js';
import { picked } from './bin.js';

export const copyText = (t, ok = '복사했어요.') => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject(new Error('no clipboard'))).then(() => toast(ok), () => toast('복사하지 못했어요. 글을 직접 골라 복사해 주세요.', 'err'));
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
export const NO_INFO = '이 그림에는 NAI 정보가 없어요. NAI로 만든 PNG 원본이 아니거나, 정보를 지운 그림이에요.';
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
  const rows = [['프롬프트', long(I.prompt, '프롬프트')], ['빼고 싶은 것', long(I.negative, '빼고 싶은 것')],
    ...I.chars.map((c, i) => [`${i + 1}번째 인물`, h('div', null, long(c.prompt, `${i + 1}번째 인물 설명`), c.uc ? h('p.dlg-text', { style: 'margin:4px 0 0' }, '빼고 싶은 것: ' + c.uc) : null, I.coords && c.center ? h('p.dlg-text', { style: 'margin:4px 0 0' }, '자리: ' + spotName(c.center)) : null)]),
    ['씨앗', h('div', { style: 'display:flex;gap:6px;align-items:center' }, h('span', { style: 'user-select:text' }, I.seed != null ? String(I.seed) : '모름'), I.seed ? h('button.btn.small', { onclick: () => copyText(String(I.seed), '씨앗을 복사했어요.') }, '복사') : null)],
    ['설정', [I.width && `${I.width} × ${I.height}`, I.steps && `${I.steps}스텝`, I.scale != null && `따르는 정도 ${I.scale}`, I.cfgRescale && `리스케일 ${I.cfgRescale}`, I.sampler && ((NAI_SAMPLERS.find(x => x[0] === I.sampler) || [0, I.sampler])[1]), I.variety && '다양하게'].filter(Boolean).join(', ') || '모름'],
    ['종류', (KIND[I.request] || I.request || '모름') + (/img2img/i.test(I.request) && I.strength != null ? ` (바꾸는 정도 ${Math.round(I.strength * 100)}%)` : '')],
    ['모델', [I.source, I.time ? `${I.time.toFixed(1)}초 걸림` : ''].filter(Boolean).join(', ') || '모름']];
  dialog({ title: '그림 정보', wide: true,
    body: h('div.vid-form', null,
      h('p.dlg-text', null, `${m.name} (${m.w} × ${m.h})` + (I.from === 'stealth' ? '. 글자 칸은 지워졌지만 그림 속 숨은 정보에서 읽었어요.' : '')),
      h('table.plan', null, h('tbody', null, rows.map(([a, b]) => h('tr', null, h('th', { scope: 'row', style: 'white-space:nowrap' }, a), h('td', null, b)))))),
    buttons: [{ label: '설정 전부 복사', run: () => { copyText(JSON.stringify(I.raw, null, 1), '그림의 설정(JSON)을 복사했어요.'); return false; } },
      { label: '닫기', primary: true }] });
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


export function registerNaiInfo() {
  aiHooks.naiInfo = { infoDialog, findDialog };   // 시험용
  addCmd({ id: 'nai.info', title: '그림 정보 보기 (NAI 프롬프트·씨앗)…', menu: 'AI', group: 'naiinfo', words: '메타데이터 metadata 프롬프트 씨앗 시드 seed 설정 정보 노벨 nai 복사', run: id => infoDialog(typeof id === 'string' ? id : null) });
  addCmd({ id: 'nai.find', title: '프롬프트로 보관함 그림 찾기…', menu: 'AI', group: 'naiinfo', words: '찾기 검색 태그 search 보관함 프롬프트 nai', enabled: () => state.project.media.length > 0, run: findDialog });
}
