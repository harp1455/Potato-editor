// 글꼴 모음: 깃허브 릴리스(fonts-N)에 따로 올려 둔 상업용 무료 글꼴을 골라 받아 포테 안에 설치해요.
//   설치판 → 깃허브에서 바로 받아요 (AI 팩과 같은 길)
//   HTML판 → 브라우저는 깃허브 파일을 직접 못 받아요: 받는 곳에서 zip을 받아 '받은 zip 넣기'로 넣어요
// 설치한 글꼴은 이 컴퓨터의 모든 작업에서 글꼴 목록 '받은 글꼴'에 나와요. 굵기마다 글꼴 이름이 따로예요 (예: "프리텐다드 Bold").
import { h } from './dom.js';
import { idb, emit } from '../core/store.js';
import { settings } from '../core/settings.js';
import { unzipAll } from '../core/files.js';
import { dialog, toast, confirmBox } from './overlay.js';
import { FONT_TAG, FONT_GROUPS, FONT_CAT } from '../core/fontcat.js';

export const FONT_PAGE = 'https://github.com/harp1455/Potato-editor/releases/tag/' + FONT_TAG;
export const FONT_URL = 'https://github.com/harp1455/Potato-editor/releases/download/' + FONT_TAG + '/';
const WEN = { 100: 'Thin', 200: 'ExtraLight', 250: 'Thin', 260: 'ExtraLight', 275: 'ExtraLight', 300: 'Light', 350: 'DemiLight', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black', 950: 'ExtraBlack' };
const WKO = { 100: '아주 가늘게', 200: '더 가늘게', 300: '가늘게', 400: '보통', 500: '중간', 600: '조금 굵게', 700: '굵게', 800: '더 굵게', 900: '아주 굵게', 950: '가장 굵게' };
const near = (T, w) => T[Object.keys(T).map(Number).reduce((a, b) => Math.abs(b - w) < Math.abs(a - w) ? b : a)];
const mb = n => (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + 'MB';
const tauri = () => (window.__TAURI__ && window.__TAURI__.fs && window.__TAURI__.upload) ? window.__TAURI__ : null;
export const fontById = id => FONT_CAT.find(f => f.id === id);
const base = p => String(p).split('/').pop();

// 한 글꼴(묶음)의 파일마다 붙는 글꼴 이름. 같은 굵기 이름이 겹치면(가는 것 두 개 등) 파일 이름으로 구별해요
export function facesOf(f) {
  const seen = new Map();
  return f.files.map(([file, w, it]) => {
    let style = (WEN[w] || near(WEN, w)) + (it ? ' Italic' : '');
    if (f.files.length === 1) style = '';
    let fam = (f.name + (style ? ' ' + style : '')).trim();
    if (seen.has(fam)) fam = f.name + ' ' + base(file).replace(/\.[a-z0-9]+$/i, '').replace(/^[^-]*-/, '');
    seen.set(fam, 1);
    return { file: base(file), fam, w, it: !!it, label: f.files.length === 1 ? f.name : `${f.name} · ${near(WKO, w)}${it ? ' 기울임' : ''}` };
  }).sort((a, b) => a.it - b.it || a.w - b.w);   // 가는 것부터, 기울임은 뒤에
}

// ---- 설치한 글꼴 목록과 불러오기 ----
const mine = () => settings.get('myFonts') || {};   // { 글꼴 id: [파일 이름, …] }
export const isInstalled = id => !!(mine()[id] || []).length;
const faceSet = new Map();   // 글꼴 이름 → FontFace (한 번만 올려요)
async function addFace(fam, blob, w, it) {
  if (faceSet.has(fam)) return;
  // 주소로 올린 글꼴은 쓸 때 읽어요: 많이 설치해도 켤 때 무겁지 않아요
  const ff = new FontFace(fam, `url(${URL.createObjectURL(blob)})`, { style: it ? 'italic' : 'normal' });
  faceSet.set(fam, ff); document.fonts.add(ff);
}
let booted = null;
export function loadMyFonts() {
  if (booted) return booted;
  booted = (async () => {
    for (const [id, files] of Object.entries(mine())) {
      const f = fontById(id); if (!f) continue;
      for (const fc of facesOf(f)) if (files.includes(fc.file)) { const b = await idb.get('blobs', 'myfont:' + id + '/' + fc.file).catch(() => null); if (b) await addFace(fc.fam, b, fc.w, fc.it); }
    }
    emit();
  })().catch(() => {});
  return booted;
}
// 글꼴 고르는 칸에 넣을 '받은 글꼴' 묶음들
export function myFontGroups(cur) {
  const m = mine(), out = [];
  for (const [gid, gname] of FONT_GROUPS) {
    const opts = [];
    for (const f of FONT_CAT) if (f.g === gid && (m[f.id] || []).length) for (const fc of facesOf(f)) if (m[f.id].includes(fc.file)) opts.push(h('option', { value: `"${fc.fam}"`, selected: cur === `"${fc.fam}"` }, fc.label));
    if (opts.length) out.push(h('optgroup', { label: '받은 글꼴 · ' + gname }, opts));
  }
  return out;
}
export const isMyFont = cur => { if (!cur) return false; const m = mine(); return FONT_CAT.some(f => (m[f.id] || []).length && facesOf(f).some(fc => `"${fc.fam}"` === cur)); };
export const STORE_OPT = '\u0000store';
export const storeOption = () => h('option', { value: STORE_OPT }, '글꼴 모음에서 받기…');

// ---- 받기·설치·지우기 ----
async function installZip(f, u8) {
  const ents = await unzipAll(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)), want = facesOf(f), got = [];
  for (const fc of want) {
    // 가변 글꼴 폴더보다 굵기별 파일을 먼저 (같은 이름이면)
    const e = ents.filter(x => base(x.name) === fc.file).sort((a, b) => a.name.includes('variable') - b.name.includes('variable'))[0];
    if (!e) continue;
    const blob = new Blob([e.data], { type: /\.otf$/i.test(fc.file) ? 'font/otf' : 'font/ttf' });
    await idb.put('blobs', 'myfont:' + f.id + '/' + fc.file, blob); got.push(fc.file);
    await addFace(fc.fam, blob, fc.w, fc.it);
  }
  if (!got.length) throw new Error('zip 안에서 ' + f.name + ' 글꼴 파일을 찾지 못했어요');
  settings.set('myFonts', { ...mine(), [f.id]: got }); emit();
  return got.length;
}
async function fetchZip(f, onProg, signal) {
  const T = tauri();
  if (T) {
    const dir = await T.path.join(await T.path.appDataDir(), 'fonts-dl'), p = await T.path.join(dir, f.asset);
    await T.fs.mkdir(dir, { recursive: true }).catch(() => {});
    let got = 0;
    await T.upload.download(FONT_URL + f.asset, p, x => { got = x.progressTotal || got + (x.progress || 0); onProg(got, f.size); });
    const u8 = new Uint8Array(await T.fs.readFile(p)); T.fs.remove(p).catch(() => {});
    return u8;
  }
  const res = await fetch(FONT_URL + f.asset, { signal }); if (!res.ok) throw new Error('HTTP ' + res.status);
  const rd = res.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onProg(n, f.size); }
  const u8 = new Uint8Array(n); let o = 0; for (const q of parts) { u8.set(q, o); o += q.length; }
  return u8;
}
export async function removeFont(id) {
  const f = fontById(id), files = mine()[id] || [];
  for (const file of files) await idb.del('blobs', 'myfont:' + id + '/' + file).catch(() => {});
  if (f) for (const fc of facesOf(f)) { const ff = faceSet.get(fc.fam); if (ff) { document.fonts.delete(ff); faceSet.delete(fc.fam); } }
  const m = { ...mine() }; delete m[id]; settings.set('myFonts', m); emit();
}
const flying = new Map();   // 받고 있는 글꼴 id → { done, total }
export async function getFont(id, onTick) {
  const f = fontById(id); if (!f || flying.has(id)) return;
  const st = { done: 0, total: f.size }; flying.set(id, st);
  try { const u8 = await fetchZip(f, (d, t) => { st.done = d; st.total = t || f.size; onTick && onTick(); }); await installZip(f, u8); }
  finally { flying.delete(id); onTick && onTick(); }
}
const errText = (f, e) => {
  const m = String((e && e.message) || e || '');
  const why = /space|ENOSPC|quota|os error 112/i.test(m) ? '저장할 자리가 모자라요.' : /찾지 못했어요/.test(m) ? m : '인터넷 연결을 확인해 주세요. 계속 안 되면 받는 곳에서 zip을 받아 [받은 zip 넣기]로 넣어 주세요.';
  return `'${f.name}' 글꼴을 받지 못했어요. ${why}`;
};

// 받은 zip 파일을 직접 넣기 (HTML판, 또는 인터넷이 안 될 때). 파일 이름으로 어느 글꼴인지 알아봐요
async function addZips(files) {
  let n = 0; const bad = [];
  for (const file of files) {
    const nm = file.name.replace(/\s*\(\d+\)(?=\.zip$)/i, ''), f = FONT_CAT.find(x => x.asset === nm) || FONT_CAT.find(x => nm.includes(x.id));
    if (/^bundle-/.test(nm)) {   // 묶음 zip: 안에 든 글꼴을 모두
      const ents = await unzipAll(await file.arrayBuffer());
      for (const g of FONT_CAT) {
        const names = new Set(facesOf(g).map(fc => fc.file)), mineEnts = ents.filter(e => names.has(base(e.name)));
        if (!mineEnts.length) continue;
        const z = await rezip(mineEnts); await installZip(g, z); n++;
      }
      continue;
    }
    if (!f) { bad.push(file.name); continue; }
    try { await installZip(f, new Uint8Array(await file.arrayBuffer())); n++; } catch (_) { bad.push(file.name); }
  }
  return { n, bad };
}
// 묶음 zip에서 꺼낸 것들을 installZip이 읽게 다시 담아요 (압축하지 않고)
async function rezip(ents) {
  const { makeZip } = await import('../core/files.js');
  const b = await makeZip(ents.map(e => ({ name: e.name, blob: new Blob([e.data]) })));
  return new Uint8Array(await b.arrayBuffer());
}

// ---- 창 ----
// onPick(글꼴 이름): 설치된 굵기를 누르면 그 글꼴을 바로 써요 (글꼴 칸에서 열었을 때)
export function openFontStore(onPick) {
  let tab = settings.get('fontStoreTab') || FONT_GROUPS[0][0], d = null;
  const canGet = !!tauri() || /^https?:/.test(location.protocol);
  const listEl = h('div.fst-list'), tabsEl = h('div.fst-tabs', { role: 'tablist' }), sum = h('p.fst-sum', { 'aria-live': 'polite' });
  const draw = () => {
    tabsEl.replaceChildren(...FONT_GROUPS.map(([id, name]) => h('button.fst-tab' + (id === tab ? '.on' : ''), { role: 'tab', 'aria-selected': String(id === tab), onclick: () => { tab = id; settings.set('fontStoreTab', id); draw(); } }, name, h('small', null, ` ${FONT_CAT.filter(f => f.g === id && isInstalled(f.id)).length}/${FONT_CAT.filter(f => f.g === id).length}`))));
    const [, , note] = FONT_GROUPS.find(g => g[0] === tab) || [];
    const items = FONT_CAT.filter(f => f.g === tab), left = items.filter(f => !isInstalled(f.id) && !flying.has(f.id));
    listEl.replaceChildren(
      h('div.fst-head', null, h('span', null, note || ''), left.length && canGet ? h('button.btn', { onclick: () => getMany(left) }, `이 묶음 모두 받기 (${left.length}개, ${mb(left.reduce((a, f) => a + f.size, 0))})`) : null),
      ...items.map(row));
    const all = Object.keys(mine()).length;
    sum.textContent = all ? `설치한 글꼴 ${all}개 · 글꼴 칸의 '받은 글꼴'에서 고를 수 있어요.` : '받은 글꼴은 이 컴퓨터의 모든 작업에서 글꼴 칸에 나와요.';
  };
  const row = f => {
    const on = isInstalled(f.id), fl = flying.get(f.id), faces = facesOf(f), have = mine()[f.id] || [];
    const prev = h('div.fst-prev', { style: on ? `font-family:"${(faces.find(x => x.w >= 600 && !x.it) || faces.find(x => !x.it) || faces[0]).fam}",sans-serif` : '' }, f.g === 'jp' ? '夜明けの歌 まあ' : f.g === 'latin' ? 'Midnight Music Video' : '밤하늘 아래 너의 노래');
    const act = fl ? h('span.fst-prog', null, `받는 중 ${Math.round(100 * fl.done / Math.max(1, fl.total))}%`)
      : on ? h('div.fst-act', null, h('span.fst-ok', null, '✓ 설치됨'), h('button.btn.small', { title: '이 글꼴 지우기', onclick: async () => { if (await confirmBox('글꼴 지우기', `'${f.name}'을(를) 포테에서 지울까요? 이미 쓴 글자는 기본 글꼴로 보여요. 다시 받을 수 있어요.`, '지우기', true)) { await removeFont(f.id); draw(); } } }, '지우기'))
      : canGet ? h('button.btn.primary', { onclick: () => getMany([f]) }, `받기 ${mb(f.size)}`) : h('a.btn', { href: FONT_URL + f.asset, target: '_blank', rel: 'noopener' }, `zip 받기 ${mb(f.size)}`);
    return h('div.fst-row' + (on ? '.on' : ''), null,
      h('div.fst-main', null,
        h('div.fst-name', null, h('b', null, f.name), h('small', null, ` ${f.en} · ${f.files.length === 1 ? '한 굵기' : f.files.filter(x => !x[2]).length + '굵기'}`)),
        prev,
        h('p.fst-why', null, f.why),
        h('p.fst-meta', null, `${f.maker} · ${f.lic === 'OFL-1.1' ? 'OFL' : '균 글꼴 라이선스'} · ${f.cover}`),
        on && onPick ? h('div.fst-weights', null, faces.filter(fc => have.includes(fc.file)).map(fc => h('button.btn.small', { style: `font-family:"${fc.fam}",sans-serif`, title: fc.label + ' 쓰기', onclick: () => { onPick(`"${fc.fam}"`); d && d.close(); } }, fc.label.split(' · ')[1] || f.name))) : null),
      act);
  };
  const getMany = async list => {
    for (const f of list) flying.set(f.id, flying.get(f.id) || { done: 0, total: f.size });   // 줄마다 바로 '받는 중'
    draw();
    let ok = 0;
    for (const f of list) {
      flying.delete(f.id);
      try { await getFont(f.id, draw); ok++; } catch (e) { toast(errText(f, e), 'err'); }
      if (!d || !d.el.isConnected) { /* 창을 닫아도 받기는 이어 가요 */ }
    }
    if (ok) toast(ok === 1 ? `'${list[0].name}' 글꼴을 설치했어요. 글꼴 칸의 '받은 글꼴'에서 고르세요.` : `글꼴 ${ok}개를 설치했어요.`);
    if (d && d.el.isConnected) draw();
  };
  const pickZip = () => { const i = h('input', { type: 'file', accept: '.zip', multiple: true }); i.onchange = async () => { const { n, bad } = await addZips([...i.files]); if (n) toast(`글꼴 ${n}개를 설치했어요.`); if (bad.length) toast(`글꼴 모음 zip이 아니라서 넣지 못했어요: ${bad.join(', ')}`, 'err'); draw(); }; i.click(); };
  const body = h('div.fst', null,
    canGet ? null : h('p.fst-note', null, '이 브라우저판은 깃허브에서 글꼴을 바로 받을 수 없어요. [zip 받기]로 받은 다음, 아래 [받은 zip 넣기]로 넣으면 설치돼요. 설치판에서는 [받기] 한 번이면 돼요.'),
    h('div.fst-top', null, h('a.btn', { href: FONT_PAGE, target: '_blank', rel: 'noopener' }, '받는 곳 열기 (깃허브)'), sum),
    tabsEl, listEl,
    h('p.fst-note', null, '모두 상업용 무료 글꼴이에요. 영상·만화·썸네일·인쇄물은 돈을 받고 팔아도 되지만, 글꼴 파일 자체를 파는 것은 안 돼요. 포테 안에 설치되므로, 다른 프로그램에서도 쓰려면 받는 곳에서 zip을 받아 글꼴 파일을 두 번 눌러 설치하세요.'));
  draw();
  d = dialog({ title: '글꼴 모음', body, wide: true, buttons: [{ label: '받은 zip 넣기…', run: () => { pickZip(); return false; } }, { label: '닫기', primary: true }] });
  d.el.classList.add('fst-dlg');
  return d;
}
