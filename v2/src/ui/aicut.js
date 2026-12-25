// 작업실에 맞는 AI 명령: AI 메뉴는 어느 작업실에서나 보이지만, 그림판(이미지 작업실)을 고치는 명령이 보이지 않는 그림판을 몰래 고치지 않게 해요.
// 컷 작업실에서는 고른 컷의 그림에 해요 (8.x처럼: 배경 지우기는 같은 컷의 겹친 그림으로, 화질 키우기는 보이는 자리 그대로 그림을 바꿔서, 선화는 겹친 그림이나 선화로).
// 컷에서 못 하는 것은 꺼 두고 이름 끝에 어디서 하는지 붙여요. 무엇이든 '이미지 작업실에서 고치기 → 컷으로 돌려보내기'로 고칠 수 있어요.
import { h } from './dom.js';
import { state, commit, emit, onChange, canvasOf, addMedia, ensureBitmap, newCanvas, addLayer } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd } from '../core/cmd.js';
import { runJob, check, charMask, upscale, aiErrText, takeAiNote, jobs } from '../core/ai.js';
import { toast, confirmBox, dialog } from './overlay.js';
import { jo } from '../core/josa.js';
import { flatten, showCanvas, exportGuard } from '../rooms/image.js';
import { aiPanel, aiAlive, aiLayer, aiSwap, aiCensor, aiPics, aiCover, aiFrom, aiShow, aiMap, aiEls, aiSig, aiClash } from '../rooms/cut.js';
import { isEl, elsToCut, moveEls } from '../rooms/imgels.js';
import { isText } from '../rooms/paint.js';
import { ensurePacks, showJobs, lineDialog, cut as maskCut } from './aitools.js';

const room = () => settings.get('room');
const png = c => new Promise(r => c.toBlob(r, 'image/png'));
const base = n => n.replace(/\.[a-z0-9]+$/i, '');
const titleOf = (c, d) => { const v = d.get ? d.get.call(c) : d.value; return v; };
// 이미지 작업실에서만 하는 명령 (rooms: 함께 해도 되는 작업실): 다른 작업실에서는 꺼 두고 이름 끝에 '(이미지 작업실에서)'를 붙여요
export function imgOnly(c, rooms = ['image']) {
  const d = Object.getOwnPropertyDescriptor(c, 'title'), en = c.enabled, here = () => rooms.includes(room());
  Object.defineProperty(c, 'title', { configurable: true, enumerable: true, get: () => { const v = titleOf(c, d); return here() || !v ? v : v + ' (이미지 작업실에서)'; } });
  c.enabled = () => here() && (!en || !!en()); c.homes = rooms; return c;   // homes = 이 명령을 하는 작업실 (다른 작업실 메뉴에서는 끝의 '○○ 작업실에서 ▸'로 접어요)
}
// 컷 작업실에서는 고른 컷의 그림에 하는 명령: cutRun = 컷에서 할 일, ok = 컷에서 할 수 있는지, cutTitle = 컷에서 보이는 이름
export function cutToo(c, cutRun, ok = () => !!aiPanel(), cutTitle) {
  const d = Object.getOwnPropertyDescriptor(c, 'title'), en = c.enabled, run0 = c.run;
  Object.defineProperty(c, 'title', { configurable: true, enumerable: true, get: () => { const v = titleOf(c, d); return room() === 'cut' ? cutTitle || v + ' (고른 컷 그림)' : room() === 'image' ? v : v + ' (이미지·컷 작업실에서)'; } });
  c.enabled = () => (room() === 'cut' ? !!ok() : room() === 'image' && (!en || !!en()));
  c.run = a => (room() === 'cut' ? cutRun(a) : run0(a)); c.homes = ['image', 'cut']; return c;
}

// ---- 고른 컷의 그림에 하는 AI 일 ----
// 팩 확인 → AI 작업 줄에서 돌리기. 결과를 넣기 전에 그 사이 컷이나 컷 속 그림이 바뀌었으면 넣지 않아요 (t.check)
// 같은 컷 그림에 같은 일은 한 번만: 팩을 받는 사이나 단추를 두 번 눌러도 두 번 돌지 않게 (겹친 그림이 둘 생기지 않게)
const waiting = new Set();
export async function cutJob(title, packs, fn) {
  const t = aiPanel(); if (!t) { toast('그림이 든 컷을 하나 골라 주세요.'); return; }
  const key = title + ':' + t.e.id + ':' + (t.T === t.e ? '' : t.T.id), mid0 = t.T.mediaId;
  if (waiting.has(key) || jobs.some(o => o.state === 'run' && o.key === key)) { toast(`'${title}' 작업이 벌써 돌고 있어요. 진행은 아래 상태 줄이나 AI 작업 패널에서 봐요.`); showJobs(); return; }
  waiting.add(key);
  try {
    if (packs && !await ensurePacks(packs)) return;
    t.check = j => { check(j); if (!aiAlive(t) || t.T.mediaId !== mid0) throw new Error('그 사이 컷이나 컷 속 그림이 바뀌어서 결과를 넣지 않았어요. 다시 해 주세요.'); };
    await runJob(title, (j, say) => fn(j, say, t), { key, ai: !!packs }); const n = takeAiNote(); if (n) toast(n);
  } catch (e) { toast(`${title}: ${e.message || aiErrText(e) || '실패했어요'}`, 'err'); } finally { waiting.delete(key); }
}
const newPic = async (t, canvas, tag, hidden) => { const m = await addMedia(new File([await png(canvas)], `${base(t.m.name)} ${tag}.png`, { type: 'image/png' }), t.m.folder || null, hidden ? { hidden: true } : {}); await ensureBitmap(m.id); return m; };
// 배경 지우기: 인물만 남긴 그림을 같은 컷의 겹친 그림으로 (같은 자리·크기·돌리기·뒤집기). 원래 그림은 그 아래 그대로예요
export const bgCut = () => cutJob('배경 지우기', ['isnet'], async (j, say, t) => {
  const bmp = await ensureBitmap(t.T.mediaId), mask = await charMask(bmp, j, say); t.check(j);
  const m = await newPic(t, maskCut(bmp, mask), '배경 지움', true); t.check(j);
  if (!aiLayer(t, m.id)) return; commit('배경 지우기 (컷)');
  toast('인물만 남긴 그림을 같은 컷에 겹친 그림으로 올렸어요. 속성의 \'컷 안의 그림\'에서 바탕 그림의 진하기를 0으로 하거나 다른 그림으로 바꾸면 인물만 남아요.');
});
// 화질 키우기: 그림을 키운 것으로 바꿔요. 컷에 보이는 자리와 크기는 그대로예요 (8.x처럼)
export const upCut = (k, model, label) => cutJob(label, [model], async (j, say, t) => {
  const bmp = await ensureBitmap(t.T.mediaId), up = await upscale(bmp, k, model, j, say); t.check(j);
  const m = await newPic(t, up, `${k}배`, false); t.check(j);
  aiSwap(t, m.id); commit(label + ' (컷)'); toast(`화질을 키웠어요. 컷 속 그림이 ${up.width} × ${up.height}${jo(up.height, '이/가')} 됐어요. 컷에 보이는 자리는 그대로이고, 원래 그림은 보관함에 남아 있어요.`);
});
// 선화: 이미지 작업실과 같은 창에서 미리 보고, 겹친 그림으로 올리거나 그림을 선화로 바꿔요
export function lineCut() {
  const t0 = aiPanel(); if (!t0) { toast('그림이 든 컷을 하나 골라 주세요.'); return; }
  let t = null;
  return lineDialog({
    run: (title, packs, body) => cutJob(title, packs, (j, say, tt) => { t = tt; return body(j, say); }),
    pic: () => ensureBitmap(t0.T.mediaId), flip: { flipX: !!t0.T.ifx, flipY: false }, key: t0.e.id + ':' + (t0.T.id || ''), check: j => t.check(j),
    put: async (out, mode) => {
      if (!aiAlive(t) || t.T.mediaId !== t0.T.mediaId) { toast('그 사이 컷이나 컷 속 그림이 바뀌어서 넣지 않았어요. 다시 해 주세요.', 'err'); return; }
      const m = await newPic(t, out, '선화', mode !== 'replace');
      if (mode === 'replace') { aiSwap(t, m.id); commit('그림을 선화로 (컷)'); toast('컷 속 그림을 흰 바탕 선화로 바꿨어요. 원래 그림은 Ctrl+Z로 돌아와요.'); }
      else if (aiLayer(t, m.id)) { commit('선화 추출 (컷)'); toast('선화를 같은 컷에 겹친 그림으로 올렸어요. 아래 바탕 그림의 진하기를 0으로 하면 선만 보여요.'); }
    },
  });
}

// ---- 이미지 작업실에서 고치기 → 컷으로 돌려보내기 ----
// 컷 속 그림(겹친 그림을 골랐으면 그것)을 그림 크기 그대로 새 그림판으로 열어요. 이미 연 그림판이 있으면 그리로 가요.
// 그 그림판을 연 뒤에 컷 속 그림이 바뀌었으면(화질 키우기 등) 물어요: 예전 그림판으로 돌려보내면 바뀐 그림을 예전 그림으로 덮어쓰거든요
export async function cutEdit() {
  const t = aiPanel(); if (!t) { toast('그림이 든 컷을 하나 골라 주세요.'); return; }
  const P = state.project, f = { page: t.pg.id, el: t.e.id, lay: t.T === t.e ? null : t.T.id }, of = x => x.from && x.from.page === f.page && x.from.el === f.el && (x.from.lay || null) === f.lay;
  let c = P.canvases.find(x => of(x) && x.from.mid === t.T.mediaId);
  const old = !c && P.canvases.find(of);
  if (old) {
    const v = await new Promise(res => dialog({ title: '이미지 작업실에서 고치기', onClose: res, body: h('p.dlg-text', null, `이 컷 그림으로 연 '${old.name}' 그림판이 있지만, 그 뒤에 컷 속 그림이 바뀌었어요 (화질 키우기 등). 지금 컷 그림으로 새로 열까요?`),
      buttons: [{ label: '취소' }, { label: '예전 그림판 보기', value: 'old' }, { label: '지금 그림으로 새로 열기', primary: true, value: 'new' }] }));
    if (!v || !aiAlive(t) || !state.project.canvases.includes(old)) return; if (v === 'old') c = old;
  }
  if (c) showCanvas(c.id);
  else { c = newCanvas(`${base(t.m.name)} (${t.pg.name} 컷)`, t.m.w, t.m.h); c.src = t.m.id; addLayer(c, t.m); c.from = { ...f, mid: t.T.mediaId }; commit('컷 그림을 그림판으로 열기'); }
  settings.set('room', 'image');
  toast(`이미지 작업실에서 열었어요. 가리기 붓, AI로 지우기 같은 것으로 고친 뒤 위 줄의 '컷으로 돌려보내기'(Ctrl+Shift+Enter)를 누르면 그 컷에 들어가요.`);
}
// 말풍선·글자·효과음 레이어는 그림에 굳히지 않고 컷 요소로 따로 넣어요 (컷 작업실에서 대사를 고치고 번역할 수 있게, 컷 그림과 함께 잘리거나 줄지 않게).
// 가림막을 쓴 것은 보이는 그대로 굳혀요 (컷 요소에는 가림막이 없어요)
const sepOf = c => c.layers.filter(l => l.visible && !l.maskId && (isText(l) || (isEl(l) && ['bubble', 'pic'].includes(l.el.type))));
// 그림판을 보이는 그대로 합쳐서 그 컷의 그림으로 바꿔요 (되돌리기 한 번으로 돌아와요). 그리고 컷 작업실에서 그 컷을 보여 줘요
export async function toCut() {
  const c = canvasOf(), f = c && c.from; if (!f) return;
  const t = aiFrom(f);
  if (!t) { toast('보낼 컷이 없어요. 그 컷이나 겹친 그림을 지웠나 봐요. 그림판은 그대로예요. 내보내거나 보관함에 넣어 컷에 다시 놓아 주세요.', 'err'); return; }
  if (t.T.mediaId !== f.mid && !await confirmBox('컷으로 돌려보내기', '이 그림판을 연 뒤에 컷 속 그림이 다른 그림으로 바뀌었어요. 그래도 이 그림판으로 바꿀까요?', '바꾸기')) return;
  if (exportGuard.ask && !await exportGuard.ask([c], '그래도 컷으로 보내기')) return;   // 자동 흰칠 검토를 마치지 않았으면 내보낼 때처럼 물어요 (컷에는 검토 표시가 없고 흰칠이 그림에 굳어요)
  const sep = sepOf(c), els = elsToCut(c, sep).map((e, i) => Object.assign(e, { sent: { lay: sep[i].id, cv: aiSig(e) } })), sent = f.sent;   // 어느 레이어에서 온 어떤 모양인지 (다시 보낼 때 견줘요)
  // 다시 보낼 때 컷 작업실에서 고친 말풍선을 그림판에서도 고쳤으면 어느 쪽을 둘지 물어요 (한쪽만 고친 것은 고친 쪽이 남아요)
  const clash = aiClash(t, els, c.id), take = clash ? await new Promise(res => dialog({ title: '컷으로 돌려보내기', onClose: res,
    body: h('p.dlg-text', null, `컷 작업실에서 고친(번역·옮기기 등) 말풍선·글자 ${clash}개를 그림판에서도 고쳤어요. 컷에는 어느 쪽을 둘까요? 그림은 어느 쪽이든 새것으로 바뀌어요.`),
    buttons: [{ label: '취소' }, { label: '그림판 것으로 바꾸기', value: 'cv' }, { label: '컷에서 고친 것 두기', primary: true, value: 'cut' }] })) : 'cut';
  if (!take) return;
  const m = await addMedia(new File([await png(await flatten({ ...c, layers: c.layers.filter(l => !sep.includes(l)) }))], `${base(t.m.name)} 고침.png`, { type: 'image/png' }), t.m.folder || null); await ensureBitmap(m.id);
  if (!aiAlive(t) || !state.project.canvases.includes(c)) { toast('그 사이 컷이나 그림판이 없어져서 보내지 않았어요.', 'err'); return; }
  const same = aiSwap(t, m.id); f.mid = m.id; f.sent = m.id;
  const P = state.project, old = sent && sent !== m.id && P.media.find(x => x.id === sent), used = old && JSON.stringify([P.pages, P.canvases, P.sequences]).includes('"' + old.id + '"');
  if (old && !old.hidden && !used) old.hidden = true;   // 예전에 보낸 '고침' 그림은 이제 아무 데도 안 쓰면 보관함에서 숨겨요 (보낼 때마다 쌓이지 않게. 되돌리면 다시 보여요)
  const r = aiEls(t, moveEls(els, aiMap(t, c.w, c.h)), c.id, take === 'cv', f.lays || {}); f.lays = Object.fromEntries(els.map(n => [n.sent.lay, n.sent.cv])); commit('컷으로 돌려보내기');
  // 말풍선·글자가 어떻게 됐는지 다 알려요 (컷에서 고친 것을 두었는지, 그림판에서 지운 것을 컷에서도 뺐는지)
  const said = [r.add && `말풍선·글자 ${r.add}개는 컷 요소로 따로 넣었어요. 컷 작업실에서 대사를 고치고 번역해요.`, r.upd && `그림판에서 고친 말풍선·글자 ${r.upd}개는 컷에서도 바꿨어요.`,
    r.kept && `컷 작업실에서 고친 말풍선·글자 ${r.kept}개는 그대로 두었어요.`, r.gone && `그림판에서 지우거나 숨긴 말풍선·글자 ${r.gone}개는 컷에서도 뺐어요.`, r.skip && `컷 작업실에서 지운 말풍선·글자 ${r.skip}개는 다시 넣지 않았어요.`].filter(Boolean).join(' ');
  toast(`'${t.pg.name}'의 컷에 넣었어요. ${same ? '컷에 보이는 자리는 그대로예요.' : '그림 모양이 바뀌어서 컷을 꽉 채우게 다시 맞췄어요.'}${said ? ' ' + said : ''} Ctrl+Z로 되돌려요. 그림판은 남겨 두었으니 더 고쳐서 또 보낼 수 있어요.`);
  aiShow(t);
}
// 컷에서 연 그림판이면 탭 줄 아래에 어디서 왔는지와 돌려보내기 단추를 보여요
let strip = null, sKey = '';
function renderStrip() {
  const host = document.querySelector('main.center[data-room="image"] .doc'), c = canvasOf(), f = c && c.from, t = f && aiFrom(f);
  if (room() !== 'image' || !host || !f) { if (strip) { strip.remove(); strip = null; sKey = ''; } return; }
  const key = JSON.stringify([c.id, !!t, t && t.pg.name, t && t.T.mediaId === f.mid]);
  if (strip && strip.parentNode === host && key === sKey) return; sKey = key;
  const ns = h('div.cut-from', { role: 'status', style: 'display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-height:32px;padding:2px 8px 2px 12px;background:var(--panel);border-bottom:1px solid var(--line);flex:none;font-size:calc(12px*var(--fs,1))' },
    h('span', { style: 'color:var(--dim)' }, t ? `'${t.pg.name}'의 컷 그림이에요.${t.T.mediaId === f.mid ? '' : ' 그 사이 컷 속 그림이 바뀌었어요.'} 고친 뒤 돌려보내면 그 컷에 보이는 자리 그대로 들어가요. 말풍선·글자는 컷 요소로 따로 들어가요.` : '이 그림판을 연 컷이 없어졌어요.'),
    h('span', { style: 'flex:1 0 8px' }),
    t && h('button.btn.small', { title: '그 컷을 컷 작업실에서 보여 줘요 (보내지 않아요)', onclick: () => aiShow(t) }, '컷 보기'),
    t && h('button.btn.small.primary', { title: '이 그림판을 보이는 그대로 합쳐 그 컷의 그림으로 바꿔요 (Ctrl+Shift+Enter)', onclick: toCut }, '컷으로 돌려보내기'));
  if (strip && strip.parentNode === host) strip.replaceWith(ns); else { if (strip) strip.remove(); host.insertBefore(ns, host.querySelector('.optbar')); }
  strip = ns;
}

// AI 명령을 작업실에 맞게 (aitools.js가 명령을 다 올린 뒤에 불러요)
export function registerCutAi(cmdOf) {
  const g = id => cmdOf(id);
  cutToo(g('ai.bgCut'), bgCut);
  [['ai.up2', 2, 'sr6'], ['ai.up4', 4, 'sr6'], ['ai.up2f', 2, 'sr4']].forEach(([id, k, model]) => { const c = g(id), t = c.title; cutToo(c, () => upCut(k, model, t)); });
  cutToo(g('ai.line'), lineCut);
  cutToo(g('ai.censor'), () => aiCensor(aiPics(true)), () => aiPics(false), '자동 흰칠 (고른 컷, 없으면 이 페이지의 컷)');
  cutToo(g('ai.censorManual'), aiCover, () => true, '수동 흰칠 (컷의 가리기 도구)');
  for (const id of ['ai.bgSelect', 'ai.erase', 'ai.people', 'ai.peopleAuto', 'ai.bgSplit', 'ai.iopaint', 'ai.parts', 'ai.parallax', 'ai.dof', 'ai.dof30', 'ai.dof60', 'ai.dof95', 'layer.aiLink',
    'ai.censorAll', 'ai.censorFolder', 'ai.censorClear', 'ai.czReview', 'ai.czClear']) { const c = g(id); if (c) imgOnly(c); }   // 여러 그림판 자동 흰칠과 검토도 그림판(탭)에 해요
  addCmd({ id: 'ai.cutEdit', title: '컷 그림을 이미지 작업실에서 고치기', menu: 'AI', group: 'cut', room: 'cut', keys: 'Ctrl+Shift+Enter', words: '컷 그림 고치기 그림판 열기 가리기 다시 그리기', enabled: () => room() === 'cut' && !!aiPanel(), run: cutEdit });
  addCmd(imgOnly({ id: 'ai.toCut', title: '컷으로 돌려보내기', menu: 'AI', group: 'cut', room: 'image', keys: 'Ctrl+Shift+Enter', words: '컷 그림 바꾸기 돌려놓기 넣기', enabled: () => room() === 'image' && !!(canvasOf() && canvasOf().from), run: toCut }));
  onChange(renderStrip); settings.on(k => { if (k === 'room' || k === 'layoutMode') setTimeout(renderStrip); });
}
