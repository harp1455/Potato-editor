// Cloudflare R2 화면: 연결 설정, R2 그림 탐색기(가져오기), R2로 배포.
// 가져온 그림은 보통 보관함 그림이 돼요(m.r2 = 어디서 왔는지). 그래서 이미지 작업실·자동 흰칠·일괄 처리·검토를 그대로 써요. R2만을 위한 편집기는 없어요.
// R2와 이야기하는 일은 core/r2.js, 키 보관은 core/r2vault.js, 임시 저장은 core/r2cache.js, 배포 계획·올리기는 core/r2deploy.js.
import { h } from './dom.js';
import { toast, dialog, confirmBox } from './overlay.js';
import { state, commit, hold, ensureFolder, patchMedia, mediaBlob } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd } from '../core/cmd.js';
import { addFile } from '../core/library.js';
import { byName } from '../core/files.js';
import { logErr } from '../core/errlog.js';
import { r2Client, pool, IMG_EXT, extOfKey, TYPES, endpointOf } from '../core/r2.js';
import { profiles, profileById, currentProfile, setCurrent, saveProfile, removeProfile, setSecret, getSecret, hasVault, clientOf } from '../core/r2vault.js';
import { cacheKey, cacheGet, cachePut, cacheUsage, cacheClear, cacheTrim, limitMB } from '../core/r2cache.js';
import { normPrefix, clashWithSource, freeTarget, planDeploy, planCount, runDeploy, retryFailed, verifyDeploy } from '../core/r2deploy.js';

const fmtSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : (n || 0) + ' B';
const fmtDate = s => { if (!s) return ''; const d = new Date(s); return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const baseOf = k => k.split('/').pop(), dirOf = k => k.split('/').slice(0, -1).join('/');
const say = e => (e && e.message) || 'R2와 이야기하지 못했어요.';
const copyText = async t => { try { await navigator.clipboard.writeText(t); return true; } catch (_) { const a = h('textarea', { style: 'position:fixed;opacity:0' }); a.value = t; document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (_) { /* 못 함 */ } a.remove(); return ok; } };

// ---- 연결 설정 ----
export function r2Settings(onDone) {
  let cur = (currentProfile() || {}).id || '', busyNow = false;
  const body = h('div.r2-set');
  const F = {};
  const field = (k, label, ph, type = 'text') => h('label.field', null, h('span.field-name.r2-w', null, label), F[k] = h('input.text', { type, placeholder: ph || '', 'data-k': k, autocomplete: 'off', spellcheck: 'false' }));
  const note = h('p.dlg-text.r2-note'), status = h('p.dlg-text.r2-status', { role: 'status' }), cacheLine = h('span');
  const list = h('div.r2-plist', { role: 'listbox', 'aria-label': 'R2 연결' });
  const form = h('div.r2-form', null,
    field('name', '이름', '예: 캐릭터챗 에셋'),
    field('account', 'Account ID', 'Cloudflare 계정 ID (32글자)'),
    field('bucket', '버킷', '버킷 이름'),
    field('endpoint', '주소(Endpoint)', '비우면 Account ID로 만들어요'),
    field('publicUrl', '공개 주소', '예: https://pub-xxxx.r2.dev 또는 내 도메인 (없으면 비워요)'),
    field('ak', 'Access Key ID', ''),
    field('sk', 'Secret Access Key', '', 'password'),
    note,
    h('div.r2-row', null,
      h('button.btn', { 'data-act': 'test', onclick: () => test() }, '연결 시험'),
      h('button.btn.primary', { 'data-act': 'save', onclick: () => save() }, '저장'),
      h('span.grow'),
      h('button.btn.small', { 'data-act': 'del', onclick: () => del() }, '이 연결 지우기')),
    status);
  const cacheBox = h('div.r2-cache', null, h('b', null, '임시 저장'), cacheLine,
    h('button.btn.small', { onclick: async () => { await cacheClear(); drawCache(); toast('R2에서 받아 둔 임시 파일을 비웠어요. 보관함과 작업은 그대로예요.'); } }, '비우기'));
  body.append(h('div.r2-set-main', null, h('div.r2-set-left', null, list, h('button.btn.small', { 'data-act': 'new', onclick: () => { cur = ''; fill(); } }, '+ 새 연결')), form), cacheBox);
  const drawCache = async () => { const u = await cacheUsage(); cacheLine.textContent = ` 미리보기와 받은 원본 ${u.n}개, ${fmtSize(u.bytes)} (한도 ${limitMB()} MB. 넘으면 오래 안 쓴 것부터 지워요) `; };
  async function fill() {
    const p = profileById(cur) || {}, sec = cur ? await getSecret(cur) : null;
    for (const k of ['name', 'account', 'bucket', 'endpoint', 'publicUrl']) F[k].value = p[k] || '';
    F.ak.value = ''; F.sk.value = '';
    F.ak.placeholder = sec ? '저장돼 있어요 (바꿀 때만 새로 적어요)' : 'R2 API 토큰의 Access Key ID';
    F.sk.placeholder = sec ? '저장돼 있어요 (바꿀 때만 새로 적어요)' : 'R2 API 토큰의 Secret Access Key';
    note.textContent = hasVault()
      ? '키는 이 PC의 보안 저장소(윈도우 자격 증명 관리자)에만 넣어요. 작업 파일·백업·오류 기록에는 들어가지 않아요. 토큰은 이 버킷의 \'개체 읽기 및 쓰기\' 권한만 있으면 돼요.'
      : 'HTML판(브라우저)에는 키를 안전하게 둘 곳이 없어서, 이 창을 닫을 때까지만 기억해요. 다시 열면 한 번 더 적어요. 키를 PC에 안전하게 넣어 두려면 설치판을 써요. 그리고 HTML판은 버킷의 CORS 설정에서 허용해 줘야 R2에 닿아요.';
    status.textContent = ''; status.className = 'dlg-text r2-status';
    list.replaceChildren(...profiles().map(x => h('button.r2-pitem' + (x.id === cur ? '.on' : ''), { role: 'option', 'aria-selected': String(x.id === cur), onclick: () => { cur = x.id; fill(); } }, h('b', null, x.name || x.bucket || '이름 없는 연결'), h('small', null, x.bucket || ''))));
    if (!profiles().length) list.append(h('p.dlg-text', null, '아직 연결이 없어요. 오른쪽에 적고 저장해요.'));
    form.querySelector('[data-act=del]').hidden = !cur;
  }
  const vals = () => Object.fromEntries(Object.keys(F).map(k => [k, F[k].value.trim()]));
  const tell = (t, kind = '') => { status.textContent = t; status.className = 'dlg-text r2-status' + (kind ? ' ' + kind : ''); };
  async function secretNow(v) { if (v.ak && v.sk) return { ak: v.ak, sk: v.sk }; if ((v.ak || v.sk) && !(v.ak && v.sk)) throw new Error('Access Key ID와 Secret을 둘 다 적어 주세요.'); return cur ? getSecret(cur) : null; }
  async function test() {
    if (busyNow) return; busyNow = true; tell('연결을 시험하는 중이에요.');
    try {
      const v = vals(), c = r2Client(v, await secretNow(v), { tries: 1 });
      await c.test();
      tell(`연결됐어요. '${v.bucket}' 버킷의 목록을 읽을 수 있어요.`, 'ok');
    } catch (e) { tell(say(e), 'err'); }
    busyNow = false;
  }
  async function save() {
    const v = vals();
    if (!v.bucket || !(v.account || v.endpoint)) { tell('버킷 이름과 Account ID(또는 주소)를 적어 주세요.', 'err'); return; }
    if (v.endpoint && !endpointOf(v)) { tell('주소(Endpoint)를 읽지 못했어요. https://… 모양으로 적어 주세요.', 'err'); return; }
    if (v.publicUrl && !/^https?:\/\//i.test(v.publicUrl)) { tell('공개 주소는 https://… 모양으로 적어 주세요.', 'err'); return; }
    let sec; try { sec = await secretNow(v); } catch (e) { tell(e.message, 'err'); return; }
    if (!sec) { tell('Access Key ID와 Secret Access Key를 적어 주세요.', 'err'); return; }
    const p = saveProfile({ id: cur, name: v.name || v.bucket, account: v.account, bucket: v.bucket, endpoint: v.endpoint, publicUrl: v.publicUrl });
    cur = p.id; setCurrent(p.id);
    const where = v.ak && v.sk ? await setSecret(p.id, v.ak, v.sk) : null;
    await fill();
    tell(where === 'os' ? '저장했어요. 키는 이 PC의 보안 저장소에 넣었어요.' : where === 'session' ? '저장했어요. 키는 이 창을 닫을 때까지만 기억해요.' : '저장했어요.', 'ok');
  }
  async function del() {
    const p = profileById(cur); if (!p) return;
    if (!await confirmBox('R2 연결 지우기', `'${p.name}' 연결과 이 PC에 넣어 둔 키를 지울까요? R2에 있는 파일과 보관함의 그림은 그대로예요.`, '지우기', true)) return;
    await removeProfile(cur); cur = (currentProfile() || {}).id || ''; fill();
  }
  const d = dialog({ title: 'R2 연결 설정', wide: true, body, buttons: [{ label: '닫기', primary: true }], onClose: () => { if (onDone) onDone(); } });
  d.el.classList.add('r2-dlg');
  fill(); drawCache();
  return d;
}

// 그 연결로 R2와 이야기할 것. 키가 없으면 연결 설정을 열어 줘요
async function getClient(pfId) {
  try { return await clientOf(pfId); }
  catch (e) { toast(say(e), 'err'); if (!pfId || e.kind === 'nosecret' || e.kind === 'cfg') r2Settings(); return null; }
}

// ---- 받기 (임시 저장을 먼저 봐요) ----
// 원본 받기: 같은 ETag로 받아 둔 것이 있으면 그것을 써요
async function fetchObject(client, pf, o, signal) {
  const k = cacheKey('f', pf.id, client.bucket, o.key, o.etag), had = o.etag ? await cacheGet(k) : null;
  if (had) return { blob: had, etag: o.etag, lastModified: o.lastModified, size: had.size, cached: true };
  const r = await client.get(o.key, { signal });
  cachePut(cacheKey('f', pf.id, client.bucket, o.key, r.etag || o.etag), r.blob);
  return r;
}
// 작은 미리보기 (긴 쪽 200)
async function thumbOf(client, pf, o, signal) {
  const k = cacheKey('t', pf.id, client.bucket, o.key, o.etag), had = await cacheGet(k); if (had) return had;
  const r = await fetchObject(client, pf, o, signal), bmp = await createImageBitmap(r.blob);
  const s = Math.min(1, 200 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  const t = await new Promise(res => c.toBlob(res, 'image/webp', 0.8)); if (t) cachePut(k, t);
  return t || r.blob;
}

// ---- 보관함에 넣기 ----
const r2Of = m => (m && m.r2) || null;
export const r2Media = () => state.project.media.filter(m => !m.hidden && m.r2);
// objects = [{ key, etag, size, lastModified }] → 보관함에 R2의 폴더 모양 그대로. 이미 가져온 것(같은 경로·같은 ETag)은 건너뛰어요.
// 결과 { made: [그림], same: 이미 있던 수, failed: [이름], stopped }
export async function importObjects(pfId, objects, { signal, onStep, client } = {}) {
  const pf = profileById(pfId); client = client || await clientOf(pfId);
  const have = new Map(r2Media().filter(m => m.r2.pf === pfId && m.r2.b === client.bucket).map(m => [m.r2.k, m]));
  const list = objects.filter(o => IMG_EXT.test(o.key)).sort((a, b) => byName(a.key, b.key)), todo = list.filter(o => !(have.has(o.key) && have.get(o.key).r2.et === o.etag));
  const made = [], failed = [], free = hold('R2에서 가져오기'); let done = 0;
  try {
    for (let i = 0; i < todo.length && !(signal && signal.aborted); i += 6) {   // 여섯 장씩 같이 받고, 이름 차례대로 넣어요 (받아 둔 그림이 메모리에 쌓이지 않게)
      const part = todo.slice(i, i + 6), got = new Array(part.length);
      await pool(part, 4, async (o, j) => { try { got[j] = await fetchObject(client, pf, o, signal); } catch (e) { if (e.kind !== 'stop') { failed.push(baseOf(o.key)); logErr('R2 가져오기', `${o.key}: ${say(e)}`); } } }, signal);
      for (let j = 0; j < part.length; j++) {
        const o = part[j], r = got[j]; if (!r) continue;
        try {
          const ext = extOfKey(o.key), file = new File([r.blob], baseOf(o.key), { type: TYPES[ext] || r.blob.type || 'image/png' });
          const m = await addFile(file, ensureFolder(dirOf(o.key)), { r2: { pf: pfId, b: client.bucket, k: o.key, et: r.etag || o.etag || '', lm: o.lastModified || r.lastModified || '', sz: o.size || r.size || 0, at: Date.now() } });
          const old = have.get(o.key); if (old) m.r2.prev = old.id;   // R2에서 바뀐 그림을 새로 가져온 것 (옛 그림은 보관함에 그대로 있어요)
          made.push(m);
        } catch (e) { failed.push(baseOf(o.key)); logErr('R2 가져오기', `${o.key}: 그림으로 읽지 못했어요`, e.message || ''); }
        done++; if (onStep) onStep(done, todo.length);
      }
    }
  } finally { free(); if (made.length) commit(`R2에서 그림 ${made.length}장 가져오기`); }
  return { made, same: list.length - todo.length, failed, stopped: !!(signal && signal.aborted) };
}

// ---- 탐색기 ----
const PAGE = 200;
export function r2Explorer() {
  if (!profiles().length) { toast('먼저 R2 연결을 만들어 주세요.'); r2Settings(() => { if (profiles().length) r2Explorer(); }); return null; }
  let pf = currentProfile(), client = null, prefix = '', items = [], subs = [], next = '', loading = false, seq = 0, q = '', sort = settings.get('r2Sort') || 'name', mode = settings.get('r2View') || 'grid', lastAt = -1, work = null;
  const sel = new Map();   // key → object
  const tree = new Map();  // prefix → { open, kids: [prefix] | null }
  const urls = new Map();  // key → 미리보기 주소
  const ac = new AbortController();
  const treeEl = h('div.r2-tree', { role: 'tree', 'aria-label': 'R2 폴더' }), grid = h('div.r2-grid', { role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'R2 그림' }), crumbs = h('div.r2-crumbs'), foot = h('div.r2-foot', { role: 'status' }), more = h('div.r2-more');
  const pfSel = h('select.text', { 'aria-label': 'R2 연결', 'data-k': 'pf', onchange: e => { setCurrent(e.target.value); pf = profileById(e.target.value); start(); } });
  const qIn = h('input.text', { type: 'search', placeholder: '이 폴더에서 이름으로 찾기', 'aria-label': '이름으로 찾기', 'data-k': 'q', oninput: e => { q = e.target.value.trim().toLowerCase(); draw(); } });
  const sortSel = h('select.text', { 'aria-label': '차례', 'data-k': 'sort', onchange: e => { sort = e.target.value; settings.set('r2Sort', sort); draw(); } }, [['name', '이름 차례 (1, 2, 10)'], ['new', '새로 바뀐 것부터'], ['old', '오래된 것부터'], ['big', '큰 것부터'], ['small', '작은 것부터']].map(([v, t]) => h('option', { value: v, selected: sort === v }, t)));
  const modeBtn = h('button.btn.small', { 'data-act': 'mode', onclick: () => { mode = mode === 'grid' ? 'list' : 'grid'; settings.set('r2View', mode); draw(); } });
  const openChk = h('input', { type: 'checkbox', checked: settings.get('r2Open') === true, onchange: e => settings.set('r2Open', e.target.checked) });
  const importBtn = h('button.btn.primary', { 'data-act': 'import', onclick: () => doImport([...sel.values()]) });
  const bar = h('div.r2-bar', null, pfSel, h('button.btn.small', { onclick: () => r2Settings(() => { fillPf(); if (!profileById(pf && pf.id)) { pf = currentProfile(); } start(); }) }, '연결 설정…'), h('span.grow'), qIn, sortSel, modeBtn);
  const acts = h('div.r2-acts', null,
    h('button.btn.small', { 'data-act': 'all', title: '지금 보이는 그림을 모두 골라요 (Ctrl+A)', onclick: () => pickAll() }, '모두 고르기'),
    h('button.btn.small', { 'data-act': 'none', onclick: () => { sel.clear(); mark(); } }, '고르기 풀기'),
    h('button.btn.small', { 'data-act': 'folder', title: '이 폴더와 그 아래 폴더의 그림을 모두 가져와요', onclick: () => importFolder() }, '이 폴더 통째로 가져오기'),
    h('button.btn.small', { 'data-act': 'url', title: '고른 그림의 공개 주소를 복사해요', onclick: () => copyUrls() }, '공개 주소 복사'),
    h('span.grow'), h('label.check', { title: '가져온 그림마다 이미지 작업실의 그림판(탭)으로 바로 열어요' }, openChk, '가져온 뒤 그림판으로 열기'));
  const body = h('div.r2-ex', null, bar, crumbs, h('div.r2-main', null, treeEl, h('div.r2-pane', null, grid, more)), acts, foot);
  const d = dialog({ title: 'R2에서 그림 가져오기', wide: true, body, buttons: [{ label: '닫기' }, { label: '', run: () => false }], onClose: () => { ac.abort(); if (work) work.abort(); io.disconnect(); urls.forEach(u => URL.revokeObjectURL(u)); document.removeEventListener('keydown', onKey, true); } });
  d.el.classList.add('r2-dlg', 'r2-big');
  d.el.querySelector('.dlg-foot .btn:last-child').replaceWith(importBtn);
  const fillPf = () => pfSel.replaceChildren(...profiles().map(p => h('option', { value: p.id, selected: pf && p.id === pf.id }, `${p.name} (${p.bucket})`)));

  // 미리보기: 화면에 들어온 것만, 네 장씩
  const thumbQ = []; let thumbN = 0;
  const pump = () => {
    while (thumbN < 4 && thumbQ.length) {
      const { o, img } = thumbQ.shift(); if (!img.isConnected) continue;
      thumbN++;
      thumbOf(client, pf, o, ac.signal).then(b => { const u = URL.createObjectURL(b); urls.set(o.key, u); if (img.isConnected) { img.src = u; img.classList.add('ready'); } }, () => { if (img.isConnected) img.classList.add('bad'); }).finally(() => { thumbN--; pump(); });
    }
  };
  const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); const o = e.target.r2o; if (urls.has(o.key)) { e.target.src = urls.get(o.key); e.target.classList.add('ready'); } else { thumbQ.push({ o, img: e.target }); pump(); } } }, { root: grid, rootMargin: '200px' });

  const shownItems = () => {
    let L = q ? items.filter(o => baseOf(o.key).toLowerCase().includes(q)) : items.slice();
    const t = o => Date.parse(o.lastModified) || 0;
    L.sort(sort === 'new' ? (a, b) => t(b) - t(a) : sort === 'old' ? (a, b) => t(a) - t(b) : sort === 'big' ? (a, b) => b.size - a.size : sort === 'small' ? (a, b) => a.size - b.size : (a, b) => byName(baseOf(a.key), baseOf(b.key)));
    return L;
  };
  let shownNow = [];
  function tile(o, i) {
    const img = IMG_EXT.test(o.key), name = baseOf(o.key), info = `${extOfKey(o.key).toUpperCase() || '파일'} · ${fmtSize(o.size)} · ${fmtDate(o.lastModified)}`;
    const pic = img ? h('img.r2-thumb', { alt: '', draggable: 'false' }) : h('span.r2-file', null, extOfKey(o.key).toUpperCase() || '파일');
    if (img) { pic.r2o = o; io.observe(pic); }
    return h('button.r2-item' + (sel.has(o.key) ? '.on' : '') + (img ? '' : '.other'), { role: 'option', 'aria-selected': String(sel.has(o.key)), 'data-key': o.key, title: `${name}\n${info}` + (img ? '' : '\n그림이 아니라서 가져오지 않아요 (배포할 때는 그대로 복사해요)'), onclick: e => pick(o, i, e) },
      h('span.r2-pic', null, pic), h('span.r2-name', null, name), h('span.r2-info', null, mode === 'list' ? info : fmtSize(o.size)));
  }
  function draw() {
    io.disconnect(); thumbQ.length = 0;
    shownNow = shownItems();
    grid.className = 'r2-grid' + (mode === 'list' ? ' list' : '');
    modeBtn.textContent = mode === 'grid' ? '목록으로 보기' : '썸네일로 보기';
    const folders = q ? [] : subs.map(p => h('button.r2-item.dir', { title: p, ondblclick: () => go(p), onclick: e => { if (e.detail === 0) go(p); } }, h('span.r2-pic', null, h('span.r2-file.dir', null, '폴더')), h('span.r2-name', null, p.slice(prefix.length).replace(/\/$/, '')), h('span.r2-info', null, '두 번 눌러 열기')));
    grid.replaceChildren(...folders, ...shownNow.map(tile));
    if (!folders.length && !shownNow.length && !loading) grid.append(h('p.dlg-text.r2-empty', null, q ? '찾는 이름의 파일이 없어요.' + (next ? ' 아직 다 불러오지 않았어요. 아래 \'더 불러오기\'를 눌러 보세요.' : '') : '이 폴더는 비어 있어요.'));
    more.replaceChildren(...(next ? [h('button.btn.small', { 'data-act': 'more', disabled: loading, onclick: () => load(false) }, loading ? '불러오는 중…' : `더 불러오기 (지금 ${items.length}개)`), h('button.btn.small', { 'data-act': 'moreAll', disabled: loading, onclick: () => loadAll() }, '끝까지 불러오기')] : []));
    drawCrumbs(); mark();
  }
  function mark() {
    for (const b of grid.querySelectorAll('.r2-item[data-key]')) { const on = sel.has(b.dataset.key); b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    const n = [...sel.values()].filter(o => IMG_EXT.test(o.key)).length, imgs = items.filter(o => IMG_EXT.test(o.key)).length;
    importBtn.textContent = n ? `그림 ${n}장 가져오기` : '가져오기'; importBtn.disabled = !n || !!work;
    if (!work) foot.textContent = loading ? '목록을 불러오는 중이에요.' : `이 폴더: 폴더 ${subs.length}개, 그림 ${imgs}장${items.length > imgs ? `, 다른 파일 ${items.length - imgs}개` : ''}${next ? ' (더 있어요)' : ''}${n ? ` · ${n}장 고름 (${fmtSize([...sel.values()].reduce((a, o) => a + o.size, 0))})` : ''}`;
  }
  function pick(o, i, e) {
    if (!IMG_EXT.test(o.key)) return;
    if (e.shiftKey && lastAt >= 0) { const [a, b] = [Math.min(lastAt, i), Math.max(lastAt, i)]; for (const x of shownNow.slice(a, b + 1)) if (IMG_EXT.test(x.key)) sel.set(x.key, x); }
    else { if (sel.has(o.key)) sel.delete(o.key); else sel.set(o.key, o); lastAt = i; }
    mark();
  }
  const pickAll = () => { for (const o of shownNow) if (IMG_EXT.test(o.key)) sel.set(o.key, o); mark(); };
  function drawCrumbs() {
    const parts = prefix.split('/').filter(Boolean), out = [h('button.r2-crumb', { onclick: () => go('') }, client ? client.bucket : '버킷')];
    parts.forEach((p, i) => out.push(h('span.r2-sep', null, '›'), h('button.r2-crumb', { onclick: () => go(parts.slice(0, i + 1).join('/') + '/') }, p)));
    crumbs.replaceChildren(...out);
  }
  function drawTree() {
    const row = (p, depth) => {
      const n = tree.get(p) || { open: false, kids: null }, name = p ? p.slice(0, -1).split('/').pop() : (client ? client.bucket : '버킷');
      const out = [h('div.r2-node' + (p === prefix ? '.on' : ''), { role: 'treeitem', 'aria-expanded': String(!!n.open), style: `padding-left:${4 + depth * 12}px` },
        h('button.r2-tw', { 'aria-label': n.open ? '접기' : '펼치기', onclick: () => toggle(p) }, n.kids && !n.kids.length ? '' : n.open ? '▾' : '▸'),
        h('button.r2-tn', { title: p || '맨 위', onclick: () => go(p) }, name))];
      if (n.open && n.kids) for (const k of n.kids) out.push(...row(k, depth + 1));
      return out;
    };
    treeEl.replaceChildren(...row('', 0));
  }
  async function kidsOf(p) {
    const n = tree.get(p) || { open: false, kids: null }; tree.set(p, n);
    if (n.kids) return n.kids;
    const out = []; let token = '';
    do { const r = await client.list({ prefix: p, token, signal: ac.signal }); out.push(...r.folders); token = r.next; } while (token && out.length < 5000);
    n.kids = out.sort(byName); return n.kids;
  }
  async function toggle(p) { const n = tree.get(p) || { open: false, kids: null }; tree.set(p, n); n.open = !n.open; if (n.open) { try { await kidsOf(p); } catch (e) { if (e.kind !== 'stop') toast(say(e), 'err'); n.open = false; } } drawTree(); }
  async function go(p) {
    prefix = p; sel.clear(); lastAt = -1; q = ''; qIn.value = '';
    // 나무에서 그 폴더까지 펼쳐요
    const parts = p.split('/').filter(Boolean); let at = '';
    (tree.get('') || tree.set('', { open: true, kids: null }).get('')).open = true;
    for (const s of parts.slice(0, -1)) { at += s + '/'; const n = tree.get(at) || { open: true, kids: null }; n.open = true; tree.set(at, n); }
    if (pf) settings.set('r2Last', { ...(settings.get('r2Last') || {}), [pf.id]: prefix });   // 다음에 열면 보던 폴더부터
    await load(true);
  }
  async function load(fresh) {
    if (!client) return;
    const my = ++seq; loading = true;
    if (fresh) { items = []; subs = []; next = ''; }
    draw();
    try {
      const r = await client.list({ prefix, token: fresh ? '' : next, max: PAGE, signal: ac.signal });
      if (my !== seq) return;
      items.push(...r.items); for (const f of r.folders) if (!subs.includes(f)) subs.push(f); next = r.next;
      if (fresh) { const n = tree.get(prefix) || { open: false, kids: null }; tree.set(prefix, n); if (!r.next) n.kids = subs.slice().sort(byName); drawTree(); }
    } catch (e) { if (my === seq && e.kind !== 'stop') { foot.textContent = say(e); toast(say(e), 'err'); if (e.kind === 'nosecret') r2Settings(() => start()); } }
    if (my === seq) { loading = false; draw(); }
  }
  async function loadAll() { while (next && !ac.signal.aborted && items.length < 20000) await load(false); }
  grid.addEventListener('scroll', () => { if (next && !loading && grid.scrollTop + grid.clientHeight > grid.scrollHeight - 300) load(false); });
  async function copyUrls() {
    const L = [...sel.values()]; if (!L.length) { toast('주소를 복사할 그림을 먼저 골라 주세요.'); return; }
    if (!client.publicUrl('x')) { toast('이 연결에 공개 주소가 없어요. 연결 설정에서 공개 주소(예: https://pub-….r2.dev)를 적어 주세요.', 'err'); return; }
    if (await copyText(L.map(o => client.publicUrl(o.key)).join('\n'))) toast(`공개 주소 ${L.length}개를 복사했어요.`); else toast('복사하지 못했어요.', 'err');
  }
  async function importFolder() {
    if (!prefix) { if (!await confirmBox('버킷 통째로 가져오기', '맨 위에서 누르면 버킷의 그림을 모두 가져와요. 그림이 많으면 오래 걸려요. 계속할까요?', '모두 가져오기')) return; }
    foot.textContent = '이 폴더 아래의 그림을 세는 중이에요.';
    let all; try { all = (await client.listAll(prefix, { signal: ac.signal, onPage: n => { foot.textContent = `이 폴더 아래의 그림을 세는 중이에요. ${n}개`; } })).filter(o => IMG_EXT.test(o.key)); } catch (e) { if (e.kind !== 'stop') toast(say(e), 'err'); mark(); return; }
    if (!all.length) { toast('이 폴더 아래에 그림이 없어요.'); mark(); return; }
    if (all.length > 300 && !await confirmBox('많은 그림 가져오기', `그림 ${all.length}장(${fmtSize(all.reduce((a, o) => a + o.size, 0))})을 보관함에 가져와요. 계속할까요?`, `${all.length}장 가져오기`)) { mark(); return; }
    doImport(all);
  }
  async function doImport(list) {
    list = list.filter(o => IMG_EXT.test(o.key)); if (!list.length || work) return;
    work = new AbortController(); const stopBtn = h('button.btn.small', { onclick: () => work && work.abort() }, '멈추기');
    const line = h('span', null, `그림 ${list.length}장을 가져오는 중이에요.`); foot.replaceChildren(line, ' ', stopBtn); importBtn.disabled = true;
    let r = null;
    try { r = await importObjects(pf.id, list, { client, signal: work.signal, onStep: (a, b) => { line.textContent = `그림을 가져오는 중이에요. ${a} / ${b}`; } }); }
    catch (e) { toast(say(e), 'err'); }
    work = null;
    if (!r) { mark(); return; }
    const msg = [r.made.length ? `그림 ${r.made.length}장을 보관함에 가져왔어요 (R2의 폴더 모양 그대로).` : '', r.same ? `${r.same}장은 이미 가져온 그대로라 건너뛰었어요.` : '', r.failed.length ? `${r.failed.length}장은 가져오지 못해 오류 기록에 남겼어요.` : '', r.stopped ? '도중에 멈췄어요.' : ''].filter(Boolean).join(' ');
    toast(msg || '가져올 그림이 없어요.', r.failed.length ? 'err' : '');
    if (r.made.length && !r.stopped && !r.failed.length) {
      d.close();
      if (openChk.checked) { const { openMedias } = await import('../rooms/image.js'); openMedias(r.made.map(m => m.id)); }
    } else { sel.clear(); mark(); }
  }
  const onKey = e => {
    if ([...document.querySelectorAll('.dlg-back')].at(-1) !== d.el.parentNode) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && document.activeElement !== qIn) { e.preventDefault(); e.stopPropagation(); pickAll(); }
  };
  document.addEventListener('keydown', onKey, true);
  async function start() {
    fillPf(); tree.clear(); sel.clear(); urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); items = []; subs = []; next = ''; prefix = '';
    client = pf ? await getClientQuiet(pf.id) : null;
    if (!client) { draw(); drawTree(); foot.textContent = '이 연결의 키가 없어요. \'연결 설정…\'에서 Access Key ID와 Secret을 적어 주세요.'; return; }
    tree.set('', { open: true, kids: null }); drawTree();
    const last = (settings.get('r2Last') || {})[pf.id];
    await go(typeof last === 'string' ? last : '');
  }
  const getClientQuiet = async id => { try { return await clientOf(id); } catch (_) { return null; } };
  start();
  return d;
}

// ---- 배포 ----
// 고쳤는지: 그 그림에서 연 그림판이 있고, 연 그대로가 아닐 때
const pristine = (c, m) => c.layers.length === 1 && c.layers[0].mediaId === m.id && !c.layers[0].maskId && !c.layers[0].adj && !c.adj && c.w === m.w && c.h === m.h
  && c.layers[0].x === 0 && c.layers[0].y === 0 && c.layers[0].scale === 1 && !c.layers[0].rot && !c.layers[0].flipX && !c.layers[0].flipY && c.layers[0].opacity === 1 && c.layers[0].visible !== false && (!c.bg || c.bg === 'transparent') && !c.layers[0].fx && !c.layers[0].blend;
// 원본 key → 그 그림을 고친 그림판 (여러 개면 맨 나중 것)
function editedCanvases(pfId, bucket, src) {
  const P = state.project, out = new Map(), byId = new Map(P.media.map(m => [m.id, m]));
  for (const c of P.canvases) {
    const m = byId.get(c.src); if (!m || !m.r2 || m.r2.pf !== pfId || m.r2.b !== bucket || !m.r2.k.startsWith(src)) continue;
    if (pristine(c, m)) continue;
    out.set(m.r2.k, { c, m });
  }
  return out;
}
// 배포할 수 있는 원본 폴더들: 가져온 그림이 든 맨 위 폴더와 그 아래 폴더
function sourceChoices(pfId, bucket) {
  const count = new Map();
  for (const m of r2Media()) { if (m.r2.pf !== pfId || m.r2.b !== bucket) continue; const parts = dirOf(m.r2.k).split('/').filter(Boolean); for (let i = 1; i <= parts.length; i++) { const p = parts.slice(0, i).join('/') + '/'; count.set(p, (count.get(p) || 0) + 1); } }
  return [...count.entries()].sort((a, b) => a[0].split('/').length - b[0].split('/').length || b[1] - a[1] || byName(a[0], b[0]));
}
export function r2Deploy() {
  const all = r2Media();
  if (!all.length) { toast('R2에서 가져온 그림이 없어요. 먼저 \'R2에서 그림 가져오기\'로 가져와 주세요.'); return null; }
  const pairs = [...new Set(all.map(m => m.r2.pf + '\n' + m.r2.b))].map(s => s.split('\n')).filter(([id]) => profileById(id));
  if (!pairs.length) { toast('가져온 그림의 R2 연결이 지워졌어요. 연결 설정에서 다시 만들어 주세요.', 'err'); return null; }
  const O = { pf: pairs[0][0], bucket: pairs[0][1], src: '', dst: '', clash: 'skip', meta: 'strip', q: 92, ...(settings.get('r2DeployOpt') || {}) };
  if (!pairs.some(([id, b]) => id === O.pf && b === O.bucket)) { O.pf = pairs[0][0]; O.bucket = pairs[0][1]; }
  let client = null, rows = null, run = null, phase = 'form', srcList = [], dstTouched = false, seq = 0, check = null;
  const body = h('div.r2-dep'), stat = h('p.dlg-text.r2-status', { role: 'status' });
  const goBtn = h('button.btn.primary', { 'data-act': 'go', onclick: () => step() });
  const d = dialog({ title: 'R2로 배포', wide: true, dismiss: false, body, buttons: [{ label: '닫기', run: () => { if (run) { toast('올리는 중이에요. 먼저 \'멈추기\'를 눌러 주세요.'); return false; } } }, { label: '', run: () => false }] });
  d.el.classList.add('r2-dlg'); d.el.querySelector('.dlg-foot .btn:last-child').replaceWith(goBtn);
  const tell = (t, kind = '') => { stat.textContent = t; stat.className = 'dlg-text r2-status' + (kind ? ' ' + kind : ''); };
  const keepOpt = () => settings.set('r2DeployOpt', { clash: O.clash, meta: O.meta, q: O.q });
  async function suggest() {
    const my = ++seq; if (!client || !O.src || dstTouched) return;
    try { const t = await freeTarget(client, O.src); if (my === seq && !dstTouched) { O.dst = t; const i = body.querySelector('[data-k=dst]'); if (i) i.value = t.slice(0, -1); } } catch (e) { if (my === seq) tell(say(e), 'err'); }
  }
  async function setPair(id, bucket) {
    O.pf = id; O.bucket = bucket; client = await getClient(id);
    srcList = sourceChoices(id, bucket); if (!srcList.some(([p]) => p === O.src)) O.src = (srcList[0] || [''])[0];
    dstTouched = false; O.dst = ''; draw(); suggest();
  }
  function draw() {
    if (phase === 'form') {
      const ed = O.src ? editedCanvases(O.pf, O.bucket, O.src) : new Map();
      body.replaceChildren(
        h('p.dlg-text', null, 'R2에서 가져와 고친 그림을 R2의 새 폴더로 올려요. 파일 이름과 하위 폴더 모양은 원본 그대로예요. 원본 폴더는 바꾸지 않아요.'),
        h('div.r2-form', null,
          pairs.length > 1 && h('label.field', null, h('span.field-name.r2-w', null, '연결'), h('select.text', { 'aria-label': '연결', onchange: e => { const [a, b] = e.target.value.split('\n'); setPair(a, b); } }, pairs.map(([id, b]) => h('option', { value: id + '\n' + b, selected: id === O.pf && b === O.bucket }, `${profileById(id).name} (${b})`)))),
          h('label.field', null, h('span.field-name.r2-w', null, '원본 폴더'), h('select.text', { 'aria-label': '원본 폴더', 'data-k': 'src', onchange: e => { O.src = e.target.value; dstTouched = false; O.dst = ''; draw(); suggest(); } }, srcList.map(([p, n]) => h('option', { value: p, selected: p === O.src }, `${p.slice(0, -1)} (가져온 그림 ${n}장)`)))),
          h('label.field', null, h('span.field-name.r2-w', null, '대상 폴더'), h('input.text', { type: 'text', value: O.dst.replace(/\/$/, ''), placeholder: '빈 번호 폴더를 찾는 중…', 'aria-label': '대상 폴더', 'data-k': 'dst', spellcheck: 'false', oninput: e => { dstTouched = true; O.dst = normPrefix(e.target.value); } }),
            h('button.btn.small', { title: 'DH2, DH3처럼 비어 있는 다음 번호 폴더를 찾아요', onclick: () => { dstTouched = false; suggest(); } }, '다음 빈 번호')),
          h('label.field', null, h('span.field-name.r2-w', null, '대상에 이미 있으면'), h('select.text', { 'aria-label': '대상에 이미 있으면', 'data-k': 'clash', onchange: e => { O.clash = e.target.value; keepOpt(); } }, [['skip', '건너뛰기 (있는 파일은 그대로 둬요)'], ['over', '덮어쓰기 (올리기 전에 한 번 더 물어요)']].map(([v, t]) => h('option', { value: v, selected: O.clash === v }, t)))),
          h('label.field', null, h('span.field-name.r2-w', null, 'NAI 정보'), h('select.text', { 'aria-label': 'NAI 정보', 'data-k': 'meta', onchange: e => { O.meta = e.target.value; keepOpt(); } }, [['strip', '고친 그림에서는 지우기'], ['keep', '고친 그림에도 남기기 (PNG·WebP)']].map(([v, t]) => h('option', { value: v, selected: O.meta === v }, t)))),
          h('label.field', null, h('span.field-name.r2-w', null, '화질 (JPG·WebP)'), h('input.num', { type: 'number', min: 50, max: 100, value: O.q, 'aria-label': '화질', 'data-k': 'q', onchange: e => { O.q = Math.max(50, Math.min(100, Math.round(+e.target.value || 92))); e.target.value = O.q; keepOpt(); } }))),
        h('p.dlg-text', null, `이 폴더에서 고친 그림은 지금 ${ed.size}장이에요 (그 그림에서 연 그림판을 손본 것). 고친 그림은 처리본을, 나머지는 R2 안에서 원본을 그대로 복사해서 폴더가 빠짐없이 만들어져요.`),
        stat);
      goBtn.textContent = '무엇이 올라가는지 보기'; goBtn.disabled = false;
    } else {
      const n = planCount(rows), doneAll = phase === 'done';
      const tag = r => r.state === 'ok' ? ['.ok', r.how === 'put' ? '올림' : '복사함'] : r.state === 'fail' ? ['.err', '실패'] : r.state === 'run' ? ['.run', '하는 중'] : r.state === 'skip' ? ['', '건너뜀'] : r.state === 'hold' ? ['.err', '보류'] : ['', r.how === 'put' ? (r.clash ? '덮어쓰기 (처리본)' : '처리본 올리기') : (r.clash ? '덮어쓰기 (복사)' : '원본 복사')];
      const order = { fail: 0, hold: 1, run: 2, wait: 3, skip: 4, ok: 5 };
      const view = rows.slice().sort((a, b) => order[a.state] - order[b.state] || (a.how === 'put' ? -1 : 1) - (b.how === 'put' ? -1 : 1) || byName(a.key, b.key)).slice(0, 400);
      body.replaceChildren(
        h('p.dlg-text', null, h('b', null, `${O.src} → ${O.dst}`), `  (${profileById(O.pf).name}, ${O.bucket})`),
        h('div.r2-sum', null,
          h('span', null, '처리본 올리기 ', h('b', null, String(n.put))), h('span', null, '원본 복사 ', h('b', null, String(n.copy))),
          n.over ? h('span.err', null, '덮어쓰기 ', h('b', null, String(n.over))) : null, n.skip ? h('span', null, '건너뜀 ', h('b', null, String(n.skip))) : null,
          n.hold ? h('span.err', null, '보류 ', h('b', null, String(n.hold))) : null, (phase !== 'plan') ? h('span.ok', null, '끝남 ', h('b', null, `${n.ok} / ${n.ok + n.fail + n.left}`)) : null, n.fail ? h('span.err', null, '실패 ', h('b', null, String(n.fail))) : null),
        h('div.r2-rows', { role: 'list' }, view.map(r => { const [cls, t] = tag(r); return h('div.r2-rowi', { role: 'listitem', 'data-state': r.state, title: r.why || '' }, h('span.r2-rk', null, r.key.slice(O.src.length)), h('span.r2-rt' + cls, null, t), h('span.r2-rw', null, r.why || (r.how === 'put' && r.name ? `그림판 '${r.name}'` : ''))); }), rows.length > view.length ? h('p.dlg-text', null, `… 그 밖에 ${rows.length - view.length}개`) : null),
        n.hold ? h('p.dlg-text.r2-status.err', null, `보류 ${n.hold}개는 올리지 않아요 (원본 그대로 나가지도 않아요). 까닭은 줄에 마우스를 올리면 보여요.`) : null,
        check ? h('p.dlg-text.r2-status' + (check.missing.length ? '.err' : '.ok'), { 'data-k': 'check' }, check.missing.length ? `맞춰 보니 대상 폴더에 ${check.missing.length}개가 없어요 (원본 ${check.src}개, 대상 ${check.dst}개): ${check.missing.slice(0, 5).join(', ')}${check.missing.length > 5 ? ' …' : ''}` : `맞춰 봤어요. 원본 ${check.src}개가 대상 폴더에 같은 이름으로 모두 있어요.${check.extra.length ? ` (대상에만 있는 파일 ${check.extra.length}개)` : ''}`) : null,
        doneAll && client.publicUrl('x') ? h('div.r2-row', null, h('span.dlg-text', null, '새 기본 주소: ', h('code', null, client.publicUrl(O.dst.slice(0, -1)) + '/')), h('button.btn.small', { onclick: async () => { if (await copyText(client.publicUrl(O.dst.slice(0, -1)) + '/')) toast('새 기본 주소를 복사했어요. 이미지 주소의 폴더 이름만 이것으로 바꾸면 파일 이름·상황코드는 그대로 쓸 수 있어요.'); } }, '복사')) : null,
        stat);
      goBtn.disabled = false;
      if (phase === 'plan') { goBtn.textContent = `배포 시작 (${n.put + n.copy}개)`; goBtn.disabled = !(n.put + n.copy); }
      else if (phase === 'run') goBtn.textContent = '멈추기';
      else { goBtn.textContent = n.fail ? `실패한 ${n.fail}개만 다시 하기` : n.left ? `남은 ${n.left}개 이어서 하기` : '다 됐어요'; goBtn.disabled = !(n.fail || n.left); }
    }
  }
  async function makePlan() {
    const bad = clashWithSource(O.src, O.dst); if (bad) { tell(bad, 'err'); return; }
    if (!client) { client = await getClient(O.pf); if (!client) return; }
    goBtn.disabled = true; tell('R2의 원본 폴더와 대상 폴더를 살펴보는 중이에요.');
    try {
      const [objects, there] = [await client.listAll(O.src, { onPage: n => tell(`원본 폴더를 살펴보는 중이에요. ${n}개`) }), await client.listAll(O.dst, { onPage: n => tell(`대상 폴더를 살펴보는 중이에요. ${n}개`) })];
      if (!objects.length) { tell('원본 폴더가 R2에 없거나 비어 있어요.', 'err'); goBtn.disabled = false; return; }
      const ed = editedCanvases(O.pf, O.bucket, O.src), edited = new Map(), held = new Map();
      const { flatten, bake } = await import('../rooms/image.js');
      const nowTag = new Map(objects.map(o => [o.key, o.etag]));
      for (const [key, { c, m }] of ed) {
        if (nowTag.has(key) && m.r2.et && nowTag.get(key) !== m.r2.et) held.set(key, 'R2의 원본이 가져온 뒤에 바뀌었어요. 다시 가져와서 고쳐 주세요');   // 옛 원본으로 만든 처리본이 새 원본 자리에 나가지 않게
        else if (c.czr && !c.czr.ok) held.set(key, `그림판 '${c.name}'의 자동 흰칠을 아직 확인하지 않았어요`);
        edited.set(key, { name: c.name, make: async () => { const now = state.project.canvases.find(x => x.id === c.id); if (!now) throw new Error('고친 그림판을 지웠어요'); return (await bake(now, await flatten(now), extOfKey(key), 1, O.q, O.meta === 'keep')).blob; } });
      }
      rows = planDeploy({ src: O.src, dst: O.dst, objects, edited, held, existing: new Map(there.map(o => [o.key, o])), clash: O.clash });
      check = null; phase = 'plan'; tell(there.length ? `대상 폴더에 이미 파일 ${there.length}개가 있어요. ${O.clash === 'over' ? '같은 이름은 덮어써요.' : '같은 이름은 건너뛰어요.'}` : '대상 폴더는 새로 만들어져요.'); draw();
    } catch (e) { tell(say(e), 'err'); goBtn.disabled = false; }
  }
  async function start(again) {   // again = 실패한 것만 다시 (덮어쓰기는 처음에 이미 물었어요)
    const n = planCount(rows);
    if (!again && n.over && !await confirmBox('R2 파일 덮어쓰기', `'${O.dst}' 폴더에 이미 있는 파일 ${n.over}개를 덮어써요. 덮어쓴 파일은 되돌릴 수 없어요. 계속할까요?`, `${n.over}개 덮어쓰기`, true)) return;
    run = new AbortController(); phase = 'run'; tell('올리는 중이에요.'); draw();
    let last = 0;
    try { await runDeploy(client, rows, { src: O.src, signal: run.signal, onStep: () => { const t = Date.now(); if (t - last > 150) { last = t; draw(); } } }); }
    catch (e) { tell(say(e), 'err'); }
    const stopped = run.signal.aborted; run = null; phase = 'done';
    const c = planCount(rows);
    record();
    if (!stopped && !c.fail && !c.left) { try { check = await verifyDeploy(client, { src: O.src, dst: O.dst }); } catch (_) { check = null; } }
    tell(stopped ? `멈췄어요. ${c.ok}개는 올라갔고 ${c.left}개가 남았어요.` : c.fail ? `${c.ok}개를 올렸고 ${c.fail}개는 실패했어요. 실패한 것만 다시 할 수 있어요.` : `다 올렸어요. 처리본 ${rows.filter(r => r.state === 'ok' && r.how === 'put').length}개, 원본 복사 ${rows.filter(r => r.state === 'ok' && r.how === 'copy').length}개.` + (c.hold ? ` 보류 ${c.hold}개는 올리지 않았어요.` : ''), c.fail || c.hold ? 'err' : 'ok');
    for (const r of rows) if (r.state === 'fail') logErr('R2 배포', `${r.key} → ${r.to}: ${r.why}`);
    draw();
  }
  // 올린 것을 그림마다 적어 둬요 (어디로, 언제, 처리본인지). 다음 단계의 '바뀐 것만 다시 배포'가 이것을 봐요
  function record() {
    const by = new Map(r2Media().filter(m => m.r2.pf === O.pf && m.r2.b === O.bucket).map(m => [m.r2.k, m])), patch = new Map();
    for (const r of rows) { if (r.state !== 'ok' || !r.at) continue; const m = by.get(r.key); if (!m) continue; patch.set(m.id, { r2: { ...m.r2, out: { ...(m.r2.out || {}), [r.to]: { at: r.at, how: r.how, et: r.outEtag || '' } } } }); }
    if (patch.size) patchMedia(patch);
  }
  async function step() {
    if (phase === 'form') return makePlan();
    if (phase === 'plan') return start();
    if (phase === 'run') { if (run) { run.abort(); tell('멈추는 중이에요.'); } return; }
    if (phase === 'done') { retryFailed(rows); return start(true); }
  }
  setPair(O.pf, O.bucket);
  return d;
}

export function registerR2Cmds() {
  addCmd({ id: 'r2.open', title: 'R2에서 그림 가져오기…', menu: '파일', group: 'r2', words: 'cloudflare 클라우드플레어 원격 버킷 불러오기 탐색 naip 에셋', run: () => r2Explorer() });
  addCmd({ id: 'r2.deploy', title: 'R2로 배포…', menu: '파일', group: 'r2', words: 'cloudflare 클라우드플레어 원격 버킷 올리기 업로드 재배포 naip 에셋', enabled: () => r2Media().length > 0, run: () => r2Deploy() });
  addCmd({ id: 'r2.settings', title: 'R2 연결 설정…', menu: '파일', group: 'r2', words: 'cloudflare 클라우드플레어 키 버킷 계정 access key secret', run: () => r2Settings() });
  cacheTrim().catch(() => {});
}
// 시험용
export const _t = { pristine, editedCanvases, sourceChoices, fetchObject, mediaBlob, r2Of };
