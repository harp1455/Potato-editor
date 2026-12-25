// Cloudflare R2 화면: 연결 설정, R2 그림 탐색기(가져오기), R2로 배포.
// 가져온 그림은 보통 보관함 그림이 돼요(m.r2 = 어디서 왔는지). 그래서 이미지 작업실·자동 흰칠·일괄 처리·검토를 그대로 써요. R2만을 위한 편집기는 없어요.
// R2와 이야기하는 일은 core/r2.js, 키 보관은 core/r2vault.js, 임시 저장은 core/r2cache.js, 배포 계획·올리기는 core/r2deploy.js.
import { h } from './dom.js';
import { toast, dialog, confirmBox } from './overlay.js';
import { state, commit, hold, ensureFolder, patchMedia, mediaBlob, uid, folders, folderPath } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd } from '../core/cmd.js';
import { addFile, usedIds } from '../core/library.js';
import { byName, hasMeta, stripMeta } from '../core/files.js';
import { logErr } from '../core/errlog.js';
import { r2Client, pool, IMG_EXT, extOfKey, TYPES, endpointOf, blobHash, isPic, picExt, isBare, sniff } from '../core/r2.js';
import { profiles, profileById, currentProfile, setCurrent, saveProfile, removeProfile, setSecret, getSecret, hasVault, clientOf } from '../core/r2vault.js';
import { cacheKey, cacheGet, cachePut, cacheUsage, cacheClear, cacheTrim, limitBytes } from '../core/r2cache.js';
import { normPrefix, clashWithSource, freeTarget, planDeploy, planCount, runDeploy, retryFailed, verifyDeploy, fillEtags, buildManifest, backupStamp, restoreRows, runRestore, MANIFEST, BACKUP_ROOT } from '../core/r2deploy.js';
import { sigOf } from '../rooms/imgsave.js';
import { APP_NAME_EN, NS } from '../core/brand.js';
import { prepFields, prepKeep, deployPrep, keepSmaller, deployItems, deployKinds, doneSize, sizeText, renameNotes, skipSame, estimate } from './r2prep.js';
import { normPrep, prepBake, prepOver, prepOn } from '../core/r2prep.js';

import { mbText } from '../core/fitsize.js';   // 파일 크기 글은 앱 어디서나 같게 (용량 맞추기와 같은 MB 셈)
const fmtSize = n => mbText(n || 0);
const fmtDate = s => { if (!s) return ''; const d = new Date(s); return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const baseOf = k => k.split('/').pop(), dirOf = k => k.split('/').slice(0, -1).join('/');
const say = e => (e && e.message) || 'R2와 이야기하지 못했어요.';
const copyText = async t => { try { await navigator.clipboard.writeText(t); return true; } catch (_) { const a = h('textarea', { style: 'position:fixed;opacity:0' }); a.value = t; document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (_) { /* 못 함 */ } a.remove(); return ok; } };

// 이미지 코드 폴더 정리(ui/imgcodes.js)의 코드표에서, 이 연결·폴더의 작품에 아직 안 올린 에셋 수
function codesLeft(pfId, dir) {
  let n = 0;
  try { for (const x of JSON.parse(localStorage.getItem(NS + '.codes') || '[]')) { const t = JSON.parse(localStorage.getItem(NS + '.codes.' + x.id) || 'null'); if (t && t.r2 && t.r2.pf === pfId && normPrefix(t.r2.dir) === normPrefix(dir)) n += t.assets.filter(a => a.cur && !a.gone && a.up !== 'yes').length; } } catch (_) { /* 코드표가 없으면 0 */ }
  return n;
}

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
  const drawCache = async () => { const u = await cacheUsage(); cacheLine.textContent = ` 미리 보기와 받은 원본 ${u.n}개, ${fmtSize(u.bytes)} (한도 ${fmtSize(limitBytes())}. 넘으면 오래 안 쓴 것부터 지워요) `; };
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
  const list = objects.filter(isPic).sort((a, b) => byName(a.key, b.key)), todo0 = list.filter(o => !(have.has(o.key) && have.get(o.key).r2.et === o.etag));
  // 같은 그림 알림: 처음 가져오는 것(다른 경로) 가운데 내용이 보관함 그림과 똑같은 것은 한 번 물어서 건너뛰어요
  const dup = await import('./dupes.js').then(d => d.askDupesR2(todo0.filter(o => !have.has(o.key)), o => fetchObject(client, pf, o, signal).then(r => r.blob))).catch(() => null), todo = dup ? todo0.filter(o => !dup.have.has(o)) : todo0;
  const made = [], failed = [], free = hold('R2에서 가져오기'); let done = 0, fresh = 0;
  try {
    for (let i = 0; i < todo.length && !(signal && signal.aborted); i += 6) {   // 여섯 장씩 같이 받고, 이름 차례대로 넣어요 (받아 둔 그림이 메모리에 쌓이지 않게)
      const part = todo.slice(i, i + 6), got = new Array(part.length);
      await pool(part, 4, async (o, j) => { try { got[j] = await fetchObject(client, pf, o, signal); } catch (e) { if (e.kind !== 'stop') { failed.push(baseOf(o.key)); logErr('R2 가져오기', `${o.key}: ${say(e)}`); } } }, signal);
      for (let j = 0; j < part.length; j++) {
        const o = part[j], r = got[j]; if (!r) continue;
        try {
          const ext = extOfKey(o.key) || sniff(new Uint8Array(await r.blob.slice(0, 32).arrayBuffer())) || o.pic || '', file = new File([r.blob], baseOf(o.key), { type: TYPES[ext] || r.blob.type || 'image/png' });
          const m = await addFile(file, ensureFolder(dirOf(o.key)), { r2: { pf: pfId, b: client.bucket, k: o.key, et: r.etag || o.etag || '', lm: o.lastModified || r.lastModified || '', sz: o.size || r.size || 0, at: Date.now(), ...(isBare(o.key) && ext ? { x: ext } : {}) } });
          try { m.r2.h = await blobHash(r.blob); } catch (_) { /* 지문 없이 */ }   // 원본 내용 지문 (ETag와 따로)
          const old = have.get(o.key); if (old) { swapOld(old, m); fresh++; }
          made.push(m);
        } catch (e) { failed.push(baseOf(o.key)); logErr('R2 가져오기', `${o.key}: 그림으로 읽지 못했어요`, e.message || ''); }
        done++; if (onStep) onStep(done, todo.length);
      }
    }
  } finally { free(); if (made.length) commit(`R2에서 그림 ${made.length}장 가져오기`); if (dup) dup.after(); }
  return { made, same: list.length - todo0.length, dup: todo0.length - todo.length, fresh, failed, stopped: !!(signal && signal.aborted) };
}

// R2에서 원본이 바뀐 그림을 다시 가져왔을 때: 그 그림을 쓰던 그림판은 새 원본으로 바꿔 끼우고(고친 것은 그대로), 자동 흰칠은 다시 확인하게 해요.
// 배포 기록은 새 그림으로 옮겨요 (원본이 바뀌었으니 '갱신 필요'로 보여요). 옛 그림은 쓰는 곳이 없으면 보관함에서 빼요.
function swapOld(old, m) {
  const P = state.project;
  if (old.r2.out) m.r2.out = old.r2.out;
  m.r2.prev = old.r2.et || '';
  for (const c of P.canvases) {
    let hit = false;
    for (const l of c.layers) if (l.mediaId === old.id) { l.mediaId = m.id; hit = true; if (old.w !== m.w || old.h !== m.h) l.scale = (l.scale || 1) * old.w / m.w; }
    if (c.src === old.id) { c.src = m.id; hit = true; }
    if (hit && c.czr) c.czr = { ...c.czr, ok: false };   // 흰칠 자리가 새 그림과 안 맞을 수 있어요
  }
  if (usedIds().has(old.id)) old.hidden = true; else P.media = P.media.filter(x => x.id !== old.id);
  m.folder = old.folder;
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
    h('button.btn.small', { 'data-act': 'codes', title: '한 폴더에 몰려 있는 이미지 코드를 폴더(영문 코드)로 나누고, 프롬프트도 함께 맞춰요', onclick: async () => { if (!prefix) { toast('먼저 작품 폴더를 열어 주세요.'); return; } const dir = prefix, id = pf.id; d.close(); (await import('./imgcodes.js')).codesDialog({ pf: id, dir }); } }, '이 폴더 코드별로 정리…'),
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
    const img = isPic(o), name = baseOf(o.key), info = `${picExt(o).toUpperCase() || '파일'} · ${fmtSize(o.size)} · ${fmtDate(o.lastModified)}`;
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
    const n = [...sel.values()].filter(isPic).length, imgs = items.filter(isPic).length;
    importBtn.textContent = n ? `그림 ${n}장 가져오기` : '가져오기'; importBtn.disabled = !n || !!work;
    if (!work) foot.textContent = loading ? '목록을 불러오는 중이에요.' : `이 폴더: 폴더 ${subs.length}개, 그림 ${imgs}장${items.length > imgs ? `, 다른 파일 ${items.length - imgs}개` : ''}${next ? ' (더 있어요)' : ''}${n ? ` · ${n}장 고름 (${fmtSize([...sel.values()].reduce((a, o) => a + o.size, 0))})` : ''}`;
  }
  function pick(o, i, e) {
    if (!isPic(o)) return;
    if (e.shiftKey && lastAt >= 0) { const [a, b] = [Math.min(lastAt, i), Math.max(lastAt, i)]; for (const x of shownNow.slice(a, b + 1)) if (isPic(x)) sel.set(x.key, x); }
    else { if (sel.has(o.key)) sel.delete(o.key); else sel.set(o.key, o); lastAt = i; }
    mark();
  }
  const pickAll = () => { for (const o of shownNow) if (isPic(o)) sel.set(o.key, o); mark(); };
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
      const r = await client.list({ prefix, token: fresh ? '' : next, max: PAGE, signal: ac.signal }); await client.probe(r.items, { signal: ac.signal });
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
    let all; try { all = (await client.probe(await client.listAll(prefix, { signal: ac.signal, onPage: n => { foot.textContent = `이 폴더 아래의 그림을 세는 중이에요. ${n}개`; } }), { signal: ac.signal, onStep: (n, all) => { foot.textContent = `확장자 없는 파일이 그림인지 보는 중이에요. ${n}/${all}`; } })).filter(isPic); } catch (e) { if (e.kind !== 'stop') toast(say(e), 'err'); mark(); return; }
    if (!all.length) { toast('이 폴더 아래에 그림이 없어요.'); mark(); return; }
    if (all.length > 300 && !await confirmBox('많은 그림 가져오기', `그림 ${all.length}장(${fmtSize(all.reduce((a, o) => a + o.size, 0))})을 보관함에 가져와요. 계속할까요?`, `${all.length}장 가져오기`)) { mark(); return; }
    doImport(all);
  }
  async function doImport(list) {
    list = list.filter(isPic); if (!list.length || work) return;
    work = new AbortController(); const stopBtn = h('button.btn.small', { onclick: () => work && work.abort() }, '멈추기');
    const line = h('span', null, `그림 ${list.length}장을 가져오는 중이에요.`); foot.replaceChildren(line, ' ', stopBtn); importBtn.disabled = true;
    let r = null;
    try { r = await importObjects(pf.id, list, { client, signal: work.signal, onStep: (a, b) => { line.textContent = `그림을 가져오는 중이에요. ${a} / ${b}`; } }); }
    catch (e) { toast(say(e), 'err'); }
    work = null;
    if (!r) { mark(); return; }
    const msg = [r.made.length ? `그림 ${r.made.length}장을 보관함에 가져왔어요 (R2의 폴더 모양 그대로).` : '', r.fresh ? `그 가운데 ${r.fresh}장은 R2에서 바뀐 그림이라 새 원본으로 바꿔 끼웠어요 (고친 그림판은 다시 확인해 주세요).` : '', r.same ? `${r.same}장은 이미 가져온 그대로라 건너뛰었어요.` : '', r.dup ? `${r.dup}장은 보관함에 이미 있는 그림이라 건너뛰었어요.` : '', r.failed.length ? `${r.failed.length}장은 가져오지 못해 오류 기록에 남겼어요.` : '', r.stopped ? '도중에 멈췄어요.' : ''].filter(Boolean).join(' ');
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
// 보관함 그림 하나를 올릴 때 쓸 것 (폴더 나눠 올리기에서 써요): 고친 그림판이 있으면 처리본, 자동 흰칠을 확인하기 전이면 보류 까닭
// keepNai를 주면 배포 창의 'NAI 정보' 대신 그것을 따라요. prep = 올릴 그림 준비(WebP·줄이기)를 구울 때 한 번에 해요
export async function mediaOut(m, keepNai = null, prep = null) {
  const c = [...state.project.canvases].reverse().find(x => x.src === m.id && !pristine(x, m));
  if (!c) return { edited: false, held: '', make: () => mediaBlob(m.id) };
  if (c.czr && !c.czr.ok) return { edited: true, held: `그림판 '${c.name}'의 자동 흰칠을 아직 확인하지 않았어요 (검수 대기)`, make: null };
  const { flatten, bake } = await import('../rooms/image.js'), o = settings.get('r2DeployOpt') || {}, ext = extOfKey(m.name || '') || (m.r2 && m.r2.x) || 'png';
  if (!/^(png|jpe?g|webp)$/.test(prepBake(prep, 0, 0, ext).ext)) return { edited: true, held: '이 형식은 고친 그림을 올릴 수 없어요 (PNG·JPG·WebP만)', make: null };
  return { edited: true, held: '', make: async () => { const now = state.project.canvases.find(x => x.id === c.id); if (!now) throw new Error('고친 그림판을 지웠어요'); const b = prepBake(prep, now.w, now.h, ext, o.q || 92); return (await bake(now, await flatten(now), b.ext, b.k, b.q, keepNai === null ? o.meta === 'keep' : keepNai)).blob; } };
}
// 배포할 수 있는 원본 폴더들: 가져온 그림이 든 맨 위 폴더와 그 아래 폴더
function sourceChoices(pfId, bucket) {
  const count = new Map();
  for (const m of r2Media()) { if (m.r2.pf !== pfId || m.r2.b !== bucket) continue; const parts = dirOf(m.r2.k).split('/').filter(Boolean); for (let i = 1; i <= parts.length; i++) { const p = parts.slice(0, i).join('/') + '/'; count.set(p, (count.get(p) || 0) + 1); } }
  return [...count.entries()].sort((a, b) => a[0].split('/').length - b[0].split('/').length || b[1] - a[1] || byName(a[0], b[0]));
}
// R2의 원본이 가져온 그대로인지 (덮어쓰기로 내가 올린 것도 그대로로 봐요)
const sameAsRemote = (m, etag) => !m.r2.et || etag === m.r2.et || (m.r2.over && etag === m.r2.over.et);
// 공개 주소로 열리는지: 올린 것(R2 대답)과 따로 봐요. 결과 r.pub = 'ok' | 'stale'(옛 그림이 보여요) | 'no' | '?'(확인 못 함)
async function checkPublic(client, rows, signal, onStep) {
  const T = window.__TAURI__, f = globalThis.__poteR2PubFetch || (T && T.http && T.http.fetch);
  await pool(rows, 6, async r => {
    const u = client.publicUrl(r.to);
    try {
      if (f) {
        let res; try { res = await f(u, { method: 'GET', signal, cache: 'no-store' }); } catch (_) { r.pub = '?'; if (onStep) onStep(r); return; }   // 주소에 닿지도 못했으면 '확인 못 함' (안 열린다고 단정하지 않아요)
        if (!res.ok) r.pub = 'no'; else { const b = await res.blob(); r.pub = r.how === 'put' && r.outSize && b.size !== r.outSize ? 'stale' : 'ok'; }
      }
      else if (IMG_EXT.test(r.to) || r.img) r.pub = await new Promise(res => { const i = new Image(); i.onload = () => res('ok'); i.onerror = () => res('no'); i.src = u + '?pote=' + Date.now(); });
      else r.pub = '?';
    } catch (_) { r.pub = 'no'; }
    if (onStep) onStep(r);
  }, signal);
}
// 원본과 처리본을 나란히 보기
async function compare(client, pf, row) {
  const box = h('div.r2-cmp', null, h('p.dlg-text', null, '불러오는 중이에요.'));
  const urls = [], d = dialog({ title: `원본과 처리본: ${baseOf(row.key)}`, wide: true, body: box, buttons: [{ label: '닫기', primary: true }], onClose: () => urls.forEach(u => URL.revokeObjectURL(u)) });
  d.el.classList.add('r2-dlg', 'r2-big');
  try {
    const m = r2Media().find(x => x.r2.pf === pf.id && x.r2.b === client.bucket && x.r2.k === row.key);
    const a = (m && await mediaBlob(m.id)) || (await fetchObject(client, pf, { key: row.key, etag: row.etag })).blob, b = await row.make();
    const pane = (t, blob) => { const u = URL.createObjectURL(blob); urls.push(u); return h('figure.r2-cmp-pane', null, h('figcaption', null, `${t} · ${fmtSize(blob.size)}`), h('img', { src: u, alt: t })); };
    box.replaceChildren(pane('원본', a), pane('처리본', b));
  } catch (e) { box.replaceChildren(h('p.dlg-text', null, '보여 주지 못했어요. ' + say(e))); }
}

// ---- 배포 프리셋 ----
// 되풀이하는 일의 설정 묶음: 원본 폴더, 대상 폴더(또는 다음 번호), 배포 방식, 손대지 않은 그림 복사, 이미 있을 때, 출력 화질·NAI 정보,
// 검수 뒤 배포(기본)인지 처리 뒤 바로 배포인지, 그리고 함께 쓸 일괄 처리 '내 방법'과 자동 흰칠 설정(찾는 모델·민감도·모양).
const PK = 'r2Presets';
export const presets = () => settings.get(PK) || [];
const PRESET_KEYS = ['pf', 'bucket', 'src', 'dst', 'mode', 'only', 'copyRest', 'noExt', 'clash', 'meta', 'q', 'manifest', 'backup', 'checkUrl', 'when', 'prep'];   // prep이 없는 옛 프리셋은 '원래 형식·크기 그대로'로 돌아요
const DEP0 = { src: '', dst: '', mode: 'new', only: 'all', copyRest: true, noExt: false, clash: 'skip', meta: 'strip', q: 92, manifest: false, backup: true, checkUrl: true, when: 'review' };
const binFolderOf = src => { const p = normPrefix(src).slice(0, -1); return folders().find(f => folderPath(f.id) === p) || null; };
// 프리셋으로 돌리기: 자동 흰칠 설정과 일괄 처리 설정을 맞추고, 그 폴더를 일괄 처리해서 R2 배포 창까지 가요
export async function runPreset(id) {
  const p = presets().find(x => x.id === id); if (!p) return false;
  const f = binFolderOf(p.src);
  if (!f || !r2Media().some(m => m.r2.pf === p.pf && m.r2.b === p.bucket && m.r2.k.startsWith(p.src))) { toast(`'${p.src.slice(0, -1)}' 폴더의 그림이 보관함에 없어요. 먼저 'R2에서 그림 가져오기'로 그 폴더를 가져와 주세요.`, 'err'); return false; }
  if (p.cz) settings.set('censor', { ...(settings.get('censor') || {}), ...p.cz });
  const rc = p.recipe && (settings.get('batchRecipes') || []).find(x => x.id === p.recipe);
  if (p.recipe && !rc) toast('이 프리셋에 묶어 둔 일괄 처리 \'내 방법\'이 지워져서, 지금 일괄 처리 설정으로 해요.', 'err');
  const base = rc ? { ...rc.opts, recipe: rc.id } : { ...(settings.get('batch') || {}) };
  settings.set('batch', { ...base, from: f.id, out: 'r2', r2Preset: p.id, review: p.when !== 'auto' });
  settings.set('room', 'batch');
  const { run } = await import('../core/cmd.js'); setTimeout(() => run('batch.run'), 50);
  return true;
}
export function r2Presets() {
  const body = h('div.vid-form');
  const draw = () => {
    const all = presets();
    body.replaceChildren(all.length ? h('div.rcp-list', null, all.map(p => h('div.rcp-row', null,
      h('span', null, h('b', null, p.name), h('small', null, `${p.src} → ${p.mode === 'over' ? '원본 덮어쓰기' : p.dst || '다음 빈 번호 폴더'} · ${p.only === 'changed' ? '바뀐 것만' : '모두'} · ${p.when === 'auto' ? '처리 뒤 바로 배포' : '검수 뒤 배포'}${p.recipe ? ' · 내 방법 묶음' : ''}`)),
      h('button.btn.small.primary', { 'data-act': 'runPreset', title: '이 폴더를 일괄 처리하고 R2 배포 창까지 가요', onclick: async () => { d.close(); await runPreset(p.id); } }, '돌리기'),
      h('button.btn.small', { title: '일괄 처리 없이, 지금 고쳐 둔 그림판으로 배포 창을 열어요', onclick: () => { d.close(); r2Deploy({ preset: p.id }); } }, '배포 창 열기'),
      h('button.btn.small', { onclick: async () => { if (await confirmBox('프리셋 지우기', `'${p.name}' 프리셋을 지울까요?`, '지우기', true)) { settings.set(PK, presets().filter(x => x.id !== p.id)); draw(); } } }, '지우기'))))
      : h('p.dlg-text', null, '저장한 프리셋이 없어요. \'R2로 배포\' 창에서 설정을 맞춘 뒤 \'프리셋으로 저장…\'을 눌러요.'),
    h('p.dlg-text', null, '프리셋에는 원본·대상 폴더, 배포 방식, 화질, 검수 조건과 함께 그때의 자동 흰칠 설정(찾는 모델·민감도·모양)과 일괄 처리 \'내 방법\'이 들어가요. 키는 들어가지 않아요. 이 컴퓨터에만 남아요.'));
  };
  const d = dialog({ title: 'R2 배포 프리셋', wide: true, body, buttons: [{ label: '닫기', primary: true }] }); d.el.classList.add('r2-dlg'); draw();
  return d;
}

// init = { preset: 프리셋 id, batch: { edited, held, notes, label } (일괄 처리 결과로 배포), src, dst, only }
export function r2Deploy(init = {}) {
  const all = r2Media();
  if (!all.length) { toast('R2에서 가져온 그림이 없어요. 먼저 \'R2에서 그림 가져오기\'로 가져와 주세요.'); return null; }
  const pairs = [...new Set(all.map(m => m.r2.pf + '\n' + m.r2.b))].map(s => s.split('\n')).filter(([id]) => profileById(id));
  if (!pairs.length) { toast('가져온 그림의 R2 연결이 지워졌어요. 연결 설정에서 다시 만들어 주세요.', 'err'); return null; }
  const pre = init.preset ? presets().find(x => x.id === init.preset) : null, B = init.batch || null;
  const O = { pf: pairs[0][0], bucket: pairs[0][1], ...DEP0, ...(settings.get('r2DeployOpt') || {}), src: '', dst: '', mode: 'new', only: 'all', prep: settings.get('r2Prep') || null, ...(pre ? Object.fromEntries(PRESET_KEYS.map(k => [k, pre[k]])) : {}), ...(init.src ? { src: init.src } : {}), ...(init.dst ? { dst: init.dst } : {}), ...(init.only ? { only: init.only } : {}) };
  if (B && B.src && !init.preset) O.src = B.src;
  if (!pairs.some(([id, b]) => id === O.pf && b === O.bucket)) { O.pf = pairs[0][0]; O.bucket = pairs[0][1]; }
  let client = null, rows = null, run = null, phase = 'form', srcList = [], dstTouched = !!O.dst, seq = 0, check = null, presetId = pre ? pre.id : '', pubNote = '', auto = !!(pre && pre.when === 'auto' && B);
  let est = null, mix = [];   // 올릴 그림 크기 어림, 섞인 형식
  const body = h('div.r2-dep'), stat = h('p.dlg-text.r2-status', { role: 'status' });
  const goBtn = h('button.btn.primary', { 'data-act': 'go', onclick: () => step() });
  // 올리는 중에만 닫기를 막아요. 그 밖에는 ×·Esc·'닫기'로 닫혀요 (바깥을 잘못 눌러 계획이 사라지지는 않게)
  const busyNow = () => { if (run) { toast('올리는 중이에요. 먼저 \'멈추기\'를 눌러 주세요.'); return false; } };
  // 처리 뒤 바로 배포인데 계획을 세우는 중에 창을 닫으면 올리지 않고 멈춰요 (창이 없는데 몰래 올리지 않게), 그리고 그렇다고 알려요
  const onClose = () => { if (auto) { auto = false; toast('창을 닫아서 바로 배포를 멈췄어요. R2에는 아무것도 올리지 않았어요.'); } };
  const d = dialog({ title: B ? `R2로 배포 (${B.label || '일괄 처리 결과'})` : 'R2로 배포', wide: true, outside: false, guard: busyNow, onClose, body, buttons: [{ label: '닫기', run: busyNow }, { label: '', run: () => false }] });
  d.el.classList.add('r2-dlg'); d.el.querySelector('.dlg-foot .btn:last-child').replaceWith(goBtn); goBtn.focus();   // 처음 고른 단추는 주 단추
  const tell = (t, kind = '') => { stat.textContent = t; stat.className = 'dlg-text r2-status' + (kind ? ' ' + kind : ''); };
  const keepOpt = () => settings.set('r2DeployOpt', Object.fromEntries(['copyRest', 'noExt', 'clash', 'meta', 'q', 'manifest', 'backup', 'checkUrl'].map(k => [k, O[k]])));
  const pf = () => profileById(O.pf);
  async function suggest() {
    const my = ++seq; if (!client || !O.src || dstTouched || O.mode === 'over') return;
    try { const t = await freeTarget(client, O.src); if (my === seq && !dstTouched) { O.dst = t; const i = body.querySelector('[data-k=dst]'); if (i) i.value = t.slice(0, -1); } } catch (e) { if (my === seq) tell(say(e), 'err'); }
  }
  async function setPair(id, bucket, first) {
    O.pf = id; O.bucket = bucket; client = await getClient(id);
    srcList = sourceChoices(id, bucket); if (!srcList.some(([p]) => p === O.src)) O.src = (srcList[0] || [''])[0];
    if (!first) { dstTouched = false; O.dst = ''; }
    draw(); suggest();
    if (auto && client) makePlan();
  }
  async function savePreset() {
    const old = presets().find(x => x.id === presetId);
    const { askText } = await import('./overlay.js'), name = await askText('지금 설정을 프리셋으로 저장', old ? old.name : `${O.src.slice(0, -1)} 배포`, '저장'); if (!name) return;
    const L = presets(), same = L.find(x => x.name === name);
    const bt = settings.get('batch') || {}, cz = settings.get('censor') || null;
    const p = { id: same ? same.id : uid('rp'), name, at: Date.now(), ...Object.fromEntries(PRESET_KEYS.map(k => [k, O[k]])), dst: dstTouched || O.mode === 'over' ? O.dst : '', recipe: bt.recipe || '', cz: cz ? { ...cz } : null };
    settings.set(PK, same ? L.map(x => (x.id === same.id ? p : x)) : [...L, p]); presetId = p.id; draw();
    toast(`'${name}' 프리셋을 저장했어요. 파일 → R2 ▸ 'R2 배포 프리셋…'에서 돌려요.` + (p.dst ? '' : ' 대상 폴더는 돌릴 때마다 다음 빈 번호로 정해요.'));
  }
  const sel = (k, label, opts, on) => h('label.field', null, h('span.field-name.r2-w', null, label), h('select.text', { 'aria-label': label, 'data-k': k, onchange: e => { O[k] = e.target.value; keepOpt(); if (on) on(); } }, opts.map(([v, t]) => h('option', { value: v, selected: String(O[k]) === String(v) }, t))));
  const chk = (k, label, tip) => h('label.check', { title: tip || '' }, h('input', { type: 'checkbox', checked: !!O[k], 'data-k': k, onchange: e => { O[k] = e.target.checked; keepOpt(); } }), label);
  function draw() {
    if (phase === 'form') {
      const ed = B ? new Map([...B.edited].filter(([k]) => k.startsWith(O.src))) : O.src ? editedCanvases(O.pf, O.bucket, O.src) : new Map(), over = O.mode === 'over';
      body.replaceChildren(
        h('p.dlg-text', null, over ? '고친 그림을 R2의 원본과 같은 자리에 올려요. 공개 주소가 그대로 유지돼요. 원본이 가져온 뒤 바뀌지 않았을 때만 덮어써요.' : 'R2에서 가져와 고친 그림을 R2의 다른 폴더로 올려요. 파일 이름과 하위 폴더 모양은 원본 그대로예요. 원본 폴더는 바꾸지 않아요.'),
        h('div.r2-form', null,
          pairs.length > 1 && h('label.field', null, h('span.field-name.r2-w', null, '연결'), h('select.text', { 'aria-label': '연결', onchange: e => { const [a, b] = e.target.value.split('\n'); setPair(a, b); } }, pairs.map(([id, b]) => h('option', { value: id + '\n' + b, selected: id === O.pf && b === O.bucket }, `${profileById(id).name} (${b})`)))),
          h('label.field', null, h('span.field-name.r2-w', null, '원본 폴더'), h('select.text', { 'aria-label': '원본 폴더', 'data-k': 'src', onchange: e => { O.src = e.target.value; dstTouched = false; O.dst = ''; draw(); suggest(); } }, srcList.map(([p, n]) => h('option', { value: p, selected: p === O.src }, `${p.slice(0, -1)} (가져온 그림 ${n}장)`)))),
          sel('mode', '배포 방식', [['new', '다른 폴더로 (원본은 그대로. 기본)'], ['over', '원본 덮어쓰기 (같은 자리에. 주소 유지)']], () => { draw(); suggest(); }),
          !over && h('label.field', null, h('span.field-name.r2-w', null, '대상 폴더'), h('input.text', { type: 'text', value: O.dst.replace(/\/$/, ''), placeholder: '빈 번호 폴더를 찾는 중…', 'aria-label': '대상 폴더', 'data-k': 'dst', spellcheck: 'false', oninput: e => { dstTouched = true; O.dst = normPrefix(e.target.value); } }),
            h('button.btn.small', { title: 'DH2, DH3처럼 비어 있는 다음 번호 폴더를 찾아요', onclick: () => { dstTouched = false; suggest(); } }, '다음 빈 번호')),
          !over && sel('only', '올릴 것', [['all', '모두'], ['changed', '바뀐 것만 (지난번에 올린 그대로면 건너뛰어요)']], () => draw()),
          !over && O.only !== 'changed' && sel('clash', '대상에 이미 있으면', [['skip', '건너뛰기 (있는 파일은 그대로 둬요)'], ['over', '덮어쓰기 (올리기 전에 한 번 더 물어요)']]),
          sel('meta', 'NAI 정보', [['strip', '프롬프트를 지우고 올리기 (기본)'], ['keep', '남기기 (내려받은 누구나 볼 수 있어요)']], () => draw()),
          prepFields(O.prep, p => { O.prep = p; prepKeep(p); draw(); }, { over, meta: O.meta }),
          !B && !(normPrep(O.prep).to === 'webp' && !over) && h('label.field', null, h('span.field-name.r2-w', null, '화질 (JPG·WebP)'), h('input.num', { type: 'number', min: 50, max: 100, value: O.q, 'aria-label': '화질', 'data-k': 'q', onchange: e => { O.q = Math.max(50, Math.min(100, Math.round(+e.target.value || 92))); e.target.value = O.q; keepOpt(); } })),
          h('div.r2-row', null,
            !over && chk('copyRest', '손대지 않은 그림도 복사해서 폴더를 빠짐없이 만들기', '끄면 고친 그림만 올라가요'),
            !over && chk('noExt', '확장자 없이 올리기 (01.webp → 01)', '그림 파일의 이름에서 .webp·.png 같은 확장자를 떼고 올려요. 파일 종류 정보는 그대로 붙어서 그림으로 열려요. 그림이 아닌 파일은 이름 그대로예요'),
            over && chk('backup', '덮어쓰기 전에 원본을 백업 폴더에 복사해 두기', `R2의 ${BACKUP_ROOT} 아래에 날짜 폴더로 남겨요. 'R2 현황'에서 되돌릴 수 있어요`),
            !over && chk('manifest', `목록 파일(${MANIFEST})도 올리기`, '대상 폴더의 파일 목록·지문을 적은 JSON이에요. 키는 들어가지 않아요'),
            pf() && pf().publicUrl ? chk('checkUrl', '올린 뒤 공개 주소로 열리는지 확인하기') : null),
          !B && h('div.r2-row', null, h('button.btn.small', { 'data-act': 'codes', title: '그림을 폴더(영문 코드)로 나눠 올리고, 그 구조에 맞는 프롬프트를 함께 만들어 복사해요', onclick: async () => { d.close(); (await import('./imgcodes.js')).codesDialog({ pf: O.pf, dir: O.src }); } }, '폴더 나눠 올리기 (프롬프트 함께)…'), h('span.r2-note', null, '이미지 코드를 폴더로 나누고 프롬프트까지 맞춰요')),
          h('div.r2-row', null, h('span.dlg-text', null, '프리셋'), h('select.text', { 'aria-label': '프리셋', 'data-k': 'preset', onchange: e => { const p = presets().find(x => x.id === e.target.value); presetId = p ? p.id : ''; if (p) { Object.assign(O, Object.fromEntries(PRESET_KEYS.map(k => [k, p[k]]))); dstTouched = !!p.dst; setPair(O.pf, O.bucket, true); } } }, [h('option', { value: '' }, '고르지 않음'), ...presets().map(p => h('option', { value: p.id, selected: p.id === presetId }, p.name))]),
            h('button.btn.small', { 'data-act': 'savePreset', onclick: savePreset }, '프리셋으로 저장…'))),
        h('p.dlg-text', { 'data-k': 'edn' }, B ? `일괄 처리 결과 가운데 이 폴더의 처리본은 ${ed.size}장이에요.${B.held.size ? ` 처리하지 못한 ${B.held.size}장은 보류돼요.` : ''}${prepOn(O.prep) && [...ed.values()].some(e => e.cap) ? ' 일괄 처리에서 용량을 맞춘 그림은 WebP로 바꾸기·긴 쪽 줄이기를 하지 않고 맞춘 그대로 올려요 (다시 구우면 화질이 또 떨어지고 용량을 넘을 수 있어요).' : ''}` : `이 폴더에서 고친 그림은 지금 ${ed.size}장이에요 (그 그림에서 연 그림판을 손본 것).` + (over ? '' : ' 고친 그림은 처리본을, 나머지는 R2 안에서 원본을 복사해요. 나머지에 NAI 정보가 있으면 지운 그림을 올려요.')),
        stat);
      goBtn.textContent = '무엇이 올라가는지 보기'; goBtn.disabled = false;
    } else {
      const n = planCount(rows), doneAll = phase === 'done', dstNow = O.mode === 'over' ? O.src : O.dst;
      const PUB = { ok: '열림', stale: '옛 그림이 보여요', no: '안 열려요', '?': '' };
      const tag = r => r.state === 'ok' ? ['.ok', (r.how === 'put' ? '올림' : '복사함') + (r.pub ? ` · 공개 주소 ${PUB[r.pub] || '확인 못 함'}` : '')] : r.state === 'fail' ? ['.err', '실패'] : r.state === 'run' ? ['.run', '하는 중'] : r.state === 'skip' ? ['', '건너뜀'] : r.state === 'hold' ? ['.err', '보류'] : ['', r.how === 'put' ? (r.clash ? '덮어쓰기 (처리본)' : '처리본 올리기') : (r.clash ? '덮어쓰기 (복사)' : '원본 복사')];
      const order = { fail: 0, hold: 1, run: 2, wait: 3, skip: 5, ok: 4 };
      const view = rows.slice().sort((a, b) => order[a.state] - order[b.state] || (a.pub === 'ok' ? 1 : 0) - (b.pub === 'ok' ? 1 : 0) || (a.how === 'put' ? -1 : 1) - (b.how === 'put' ? -1 : 1) || byName(a.key, b.key)).slice(0, 400);
      body.replaceChildren(...[   // 빈 칸(null)이 화면에 'null' 글자로 나오지 않게 걸러요
        h('p.dlg-text', null, h('b', null, O.mode === 'over' ? `${O.src} (원본 덮어쓰기)` : `${O.src} → ${O.dst}`), `  (${pf().name}, ${O.bucket})` + (O.only === 'changed' && O.mode !== 'over' ? ' · 바뀐 것만' : '')),
        h('div.r2-sum', null,
          h('span', null, '처리본 올리기 ', h('b', null, String(n.put))), O.mode !== 'over' ? h('span', null, '원본 복사 ', h('b', null, String(n.copy))) : null,
          n.over ? h('span.err', null, '덮어쓰기 ', h('b', null, String(n.over))) : null, n.skip ? h('span', null, '건너뜀 ', h('b', null, String(n.skip))) : null,
          n.hold ? h('span.err', null, '보류 ', h('b', null, String(n.hold))) : null, (phase !== 'plan') ? h('span.ok', null, '끝남 ', h('b', null, `${n.ok} / ${n.ok + n.fail + n.left}`)) : null, n.fail ? h('span.err', null, '실패 ', h('b', null, String(n.fail))) : null),
        est || doneAll ? h('p.dlg-text', { 'data-k': 'prepSize' }, sizeText(est, O.prep, doneAll ? doneSize(rows) : null)) : null,
        mix.length > 1 && phase === 'plan' && O.mode !== 'over' && normPrep(O.prep).to !== 'webp' ? h('div.r2-row', null, h('span.dlg-text.r2-note', { 'data-k': 'extWarn' }, `올라갈 그림의 형식이 섞여 있어요 (${mix.join(', ')}).`), h('button.btn.small', { 'data-act': 'toWebp', title: '올릴 그림 형식을 WebP로 바꾸고 다시 살펴봐요', onclick: () => { O.prep = { ...normPrep(O.prep), to: 'webp' }; prepKeep(O.prep); makePlan(); } }, 'WebP로 맞추기')) : null,
        h('div.r2-rows', { role: 'list' }, view.map(r => { const [cls, t] = tag(r); return h('div.r2-rowi', { role: 'listitem', 'data-state': r.state, 'data-key': r.key, title: r.why || r.note || '' }, h('span.r2-rk', null, r.to.slice(dstNow.length)), h('span.r2-rt' + cls, null, t), h('span.r2-rw', null, r.why || r.note || (r.how === 'put' && r.name ? r.name : '')), r.make ? h('button.btn.small', { 'data-act': 'cmp', title: '원본과 처리본을 나란히 봐요', onclick: () => compare(client, pf(), r) }, '비교') : h('span')); }), rows.length > view.length ? h('p.dlg-text', null, `… 그 밖에 ${rows.length - view.length}개`) : null),
        n.hold ? h('div.r2-row', null, h('span.dlg-text.r2-status.err', null, `보류 ${n.hold}개는 올리지 않아요 (원본 그대로 나가지도 않아요). 까닭은 줄에 적혀 있어요.`), h('button.btn.small', { 'data-act': 'pickHeld', title: '보류된 그림을 보관함에서 골라 둬요. 일괄 처리의 대상을 \'보관함에서 고른 그림\'으로 하면 그것만 다시 처리해요', onclick: pickHeld }, '보류된 그림을 보관함에서 고르기')) : null,
        check ? h('p.dlg-text.r2-status' + (check.missing.length ? '.err' : '.ok'), { 'data-k': 'check' }, check.missing.length ? `맞춰 보니 대상 폴더에 ${check.missing.length}개가 없어요 (원본 ${check.src}개, 대상 ${check.dst}개): ${check.missing.slice(0, 5).join(', ')}${check.missing.length > 5 ? ' …' : ''}` : `맞춰 봤어요. 원본 ${check.src}개가 대상 폴더에 같은 이름으로 모두 있어요.${check.extra.length ? ` (대상에만 있는 파일 ${check.extra.length}개)` : ''}`) : null,
        pubNote ? h('p.dlg-text.r2-status' + (/안 열|옛 그림/.test(pubNote) ? '.err' : '.ok'), { 'data-k': 'pub' }, pubNote) : null,
        doneAll && client.publicUrl('x') && O.mode !== 'over' ? h('div.r2-row', null, h('span.dlg-text', null, '새 기본 주소: ', h('code', null, client.publicUrl(O.dst.slice(0, -1)) + '/')), h('button.btn.small', { onclick: async () => { if (await copyText(client.publicUrl(O.dst.slice(0, -1)) + '/')) toast('새 기본 주소를 복사했어요. 이미지 주소의 폴더 이름만 이것으로 바꾸면 파일 이름·상황코드는 그대로 쓸 수 있어요.'); } }, '복사')) : null,
        stat].filter(Boolean));
      goBtn.disabled = false;
      if (phase === 'plan') { goBtn.textContent = `배포 시작 (${n.put + n.copy}개)`; goBtn.disabled = !(n.put + n.copy); }
      else if (phase === 'run') goBtn.textContent = '멈추기';
      else if (phase === 'check') { goBtn.textContent = '확인하는 중…'; goBtn.disabled = true; }
      else { goBtn.textContent = n.fail ? `실패한 ${n.fail}개만 다시 하기` : n.left ? `남은 ${n.left}개 이어서 하기` : '다 됐어요'; goBtn.disabled = !(n.fail || n.left); }
    }
  }
  async function pickHeld() {
    const by = new Map(r2Media().filter(m => m.r2.pf === O.pf && m.r2.b === O.bucket).map(m => [m.r2.k, m])), { picked } = await import('./bin.js');
    picked.clear(); for (const r of rows) if (r.state === 'hold' && by.has(r.key)) picked.add(by.get(r.key).id);
    (await import('../core/store.js')).emit();
    toast(`보류된 그림 ${picked.size}장을 보관함에서 골랐어요. 일괄 처리의 대상을 '보관함에서 고른 그림'으로 하면 그것만 다시 처리해요.`);
  }
  async function makePlan() {
    // 창을 닫으면 계획 세우기도 멈춰요: 진행 글을 쓸 때마다 보고, 닫혔으면 멈춤 오류로 빠져나가요 (R2에서 받기·WebP로 바꿔 보기를 더 하지 않게)
    const live = () => { if (!d.el.isConnected) { const e = new Error('창을 닫았어요'); e.kind = 'stop'; throw e; } };
    const tell = (t, k = '') => { live(); stat.textContent = t; stat.className = 'dlg-text r2-status' + (k ? ' ' + k : ''); };
    if (O.mode !== 'over') { const bad = clashWithSource(O.src, O.dst); if (bad) { tell(bad, 'err'); auto = false; return; } }
    if (!client) { client = await getClient(O.pf); if (!client) return; }
    if (!d.el.isConnected) return;
    goBtn.disabled = true; tell('R2의 원본 폴더와 대상 폴더를 살펴보는 중이에요.');
    try {
      const objects = await client.listAll(O.src, { onPage: n => tell(`원본 폴더를 살펴보는 중이에요. ${n}개`) }), there = O.mode === 'over' ? objects : await client.listAll(O.dst, { onPage: n => tell(`대상 폴더를 살펴보는 중이에요. ${n}개`) });
      if (!objects.length) { tell('원본 폴더가 R2에 없거나 비어 있어요.', 'err'); goBtn.disabled = false; auto = false; return; }
      const edited = new Map(), held = new Map(), notes = new Map(B ? [...B.notes].filter(([k]) => k.startsWith(O.src)) : []), nowTag = new Map(objects.map(o => [o.key, o.etag]));
      const mine = new Map(r2Media().filter(m => m.r2.pf === O.pf && m.r2.b === O.bucket).map(m => [m.r2.k, m]));
      for (const o of objects) if (o.pic === undefined && mine.has(o.key) && mine.get(o.key).r2.x) o.pic = mine.get(o.key).r2.x;   // 가져올 때 알아 둔 형식 (확장자 없는 그림)
      const stale = key => { const m = mine.get(key); return m && nowTag.has(key) && !sameAsRemote(m, nowTag.get(key)); };
      if (B) {
        for (const [key, why] of B.held) if (key.startsWith(O.src)) held.set(key, why);
        for (const [key, e] of B.edited) { if (!key.startsWith(O.src)) continue; if (stale(key)) held.set(key, 'R2의 원본이 가져온 뒤에 바뀌었어요. 다시 가져와서 처리해 주세요'); edited.set(key, e); }
      } else {
        const { flatten, bake } = await import('../rooms/image.js');
        for (const [key, { c }] of editedCanvases(O.pf, O.bucket, O.src)) {
          if (stale(key)) held.set(key, 'R2의 원본이 가져온 뒤에 바뀌었어요. 다시 가져와서 고쳐 주세요');   // 옛 원본으로 만든 처리본이 새 원본 자리에 나가지 않게
          else if (c.czr && !c.czr.ok) held.set(key, `그림판 '${c.name}'의 자동 흰칠을 아직 확인하지 않았어요 (검수 대기)`);
          edited.set(key, { name: `그림판 '${c.name}'`, bake: true, ext: extOfKey(key) ? '' : (mine.get(key) || { r2: {} }).r2.x || '', sig: `c:${sigOf(c)}:${O.q}:${O.meta}`, make: async () => { const now = state.project.canvases.find(x => x.id === c.id); if (!now) throw new Error('고친 그림판을 지웠어요'); const b = prepBake(O.mode === 'over' ? prepOver(O.prep) : O.prep, now.w, now.h, extOfKey(key) || (mine.get(key) || { r2: {} }).r2.x || '', O.q); return (await bake(now, await flatten(now), b.ext, b.k, b.q, O.meta === 'keep')).blob; } });
        }
      }
      // 손대지 않은 그림도 NAI 정보가 들어 있으면 R2 안 복사 대신, 프롬프트를 지운 그림을 올려요. 가져오지 않은 그림은 볼 수 없어서 수만 알려요
      let blind = 0;
      if (O.meta !== 'keep' && O.mode !== 'over' && O.copyRest) {
        const rest = objects.filter(o => isPic(o) && !edited.has(o.key) && !held.has(o.key)); let n = 0;
        await pool(rest, 4, async o => {
          const m = mine.get(o.key); tell(`NAI 정보가 든 그림을 찾는 중이에요. ${++n} / ${rest.length}`);
          if (!m || !sameAsRemote(m, o.etag)) { blind++; return; }
          const b = await mediaBlob(m.id); if (!b || !await hasMeta(b)) return;
          edited.set(o.key, { name: 'NAI 정보 지움', strip: true, ext: extOfKey(o.key) ? '' : m.r2.x || '', sig: `s:${o.etag}`, make: async () => stripMeta(await mediaBlob(m.id)) });
        });
      }
      // 올릴 그림 준비 (WebP로 바꾸기·긴 쪽 줄이기): 손볼 그림은 처리본으로. 보관함에 없는 그림은 R2에서 받아서 (임시 저장을 먼저 봐요) 바꾸고 프롬프트도 지워요
      const pr = await deployPrep({ objects, edited, held, notes, p: O.prep, over: O.mode === 'over', copyRest: O.copyRest, keepNai: O.meta === 'keep', src: normPrefix(O.src), tell,
        local: o => { const m = mine.get(o.key); return m && sameAsRemote(m, o.etag) ? () => mediaBlob(m.id) : null; }, remote: async o => (await fetchObject(client, pf(), o)).blob, part: o => client.part(o.key), probe: list => client.probe(list) });
      blind = Math.max(0, blind - pr.remote);
      const dstNow = O.mode === 'over' ? O.src : O.dst;
      const last = new Map([...mine].filter(([, m]) => m.r2.out).map(([k, m]) => [k, m.r2.out]));
      const stamp = O.mode === 'over' && O.backup ? backupStamp() : '', plan = async () => {
        rows = planDeploy({ mode: O.mode, only: O.mode === 'over' ? 'all' : O.only, src: O.src, dst: O.dst, objects, edited, held, notes, existing: new Map(there.map(o => [o.key, o])), last, clash: O.only === 'changed' ? 'over' : O.clash, copyRest: O.copyRest, noExt: O.noExt, backup: stamp });
        if (O.only === 'changed' && O.mode !== 'over') await skipSame(rows, edited, k => client.head(k));
      };
      await plan();
      // WebP로 바꾸면 오히려 커지는 그림은 원래 형식으로 올려요 (검수 37): 올릴 줄만 미리 바꿔 보고, 되돌린 것이 있으면 계획을 다시 세워요
      if (await keepSmaller(rows, edited, notes, { tell, stop: () => !d.el.isConnected, head: O.only === 'changed' && O.mode !== 'over' ? k => client.head(k) : null })) await plan();
      renameNotes(rows, k => (mine.get(k) || { r2: {} }).r2.out, normPrefix(dstNow));
      check = null; pubNote = ''; phase = 'plan'; mix = deployKinds(rows, edited, objects);
      const c = planCount(rows);
      tell(O.mode === 'over' ? `고친 그림 ${c.put}장을 원본 자리에 덮어써요.${O.backup ? ' 덮어쓰기 전에 원본을 백업 폴더에 복사해 둬요.' : ' 백업을 꺼 두어서 덮어쓴 원본은 되돌릴 수 없어요.'}` : !(c.put + c.copy) ? '올릴 것이 없어요. 모두 지난번에 올린 그대로이거나 대상에 이미 있어요.' : there.length ? `대상 폴더에 이미 파일 ${there.length}개가 있어요. ${O.only === 'changed' ? '바뀐 것만 올려요.' : O.clash === 'over' ? '같은 이름은 덮어써요.' : '같은 이름은 건너뛰어요.'}` : '대상 폴더는 새로 만들어져요.');
      if (blind) stat.textContent += ` 보관함에 가져오지 않은 그림 ${blind}장은 R2 안에서 그대로 복사해서, 프롬프트가 들어 있으면 남아요.`;
      if (pr.anim) stat.textContent += ` 움직이는 그림 ${pr.anim}장은 형식·크기를 바꾸지 않고 그대로 올려요.`;
      if (pr.fit) stat.textContent += ` 일괄 처리에서 용량을 맞춘 그림 ${pr.fit}장은 WebP·줄이기를 하지 않고 맞춘 그대로 올려요.`;
      est = auto ? null : 'wait'; draw();
      if (!auto) { const mine0 = rows; estimate(deployItems(rows, edited), { stop: () => rows !== mine0 || phase !== 'plan' || !d.el.isConnected }).then(x => { if (rows === mine0) { est = x; draw(); } }).catch(() => { est = null; draw(); }); }   // 멈췄으면(올리기를 시작함) 어림 줄은 비워요
      if (auto) { auto = false; if (!c.hold && !c.overOther && O.mode !== 'over' && c.put + c.copy) start(true); else if (c.put + c.copy || c.hold) tell('바로 배포하지 않고 멈췄어요. 보류나 덮어쓰기가 있어서 한 번 보고 시작해 주세요.', 'err'); }   // 지난번에 내가 올린 파일을 새 처리본으로 바꾸는 것은 물어보지 않아요   // 처리 뒤 바로 배포: 걸리는 것이 없을 때만
    } catch (e) { if (!d.el.isConnected) { auto = false; return; } tell(say(e), 'err'); goBtn.disabled = false; auto = false; }   // 창을 닫아 멈췄으면 조용히 끝내요 (바로 배포도 하지 않아요)
  }
  async function start(again) {   // again = 실패한 것만 다시 (덮어쓰기는 처음에 이미 물었어요)
    const n = planCount(rows);
    if (!again && n.over && !await confirmBox('R2 파일 덮어쓰기', O.mode === 'over' ? `R2의 원본 ${n.over}개를 고친 그림으로 덮어써요. ${O.backup ? '덮어쓰기 전에 원본을 백업 폴더에 복사해 둬요.' : '백업을 꺼 두어서 되돌릴 수 없어요.'} 계속할까요?` : `'${O.dst}' 폴더에 이미 있는 파일 ${n.over}개를 덮어써요. 덮어쓴 파일은 되돌릴 수 없어요. 계속할까요?`, `${n.over}개 덮어쓰기`, true)) return;
    run = new AbortController(); phase = 'run'; tell('올리는 중이에요.'); draw();
    let last = 0;
    try { await runDeploy(client, rows, { mode: O.mode, src: O.src, signal: run.signal, onStep: () => { const t = Date.now(); if (t - last > 150) { last = t; draw(); } } }); }
    catch (e) { tell(say(e), 'err'); }
    const sig = run.signal, stopped = sig.aborted; phase = 'check';
    const c = planCount(rows), dstNow = O.mode === 'over' ? O.src : O.dst;
    try {
      if (!stopped) {
        tell('올린 것을 맞춰 보는 중이에요.'); draw();
        const v = await verifyDeploy(client, { src: O.src, dst: dstNow, rows }); fillEtags(rows, v.listed);
        if (O.mode !== 'over' && O.copyRest && !c.fail && !c.left) check = v;
        if (O.mode !== 'over' && O.manifest && !c.fail && !c.left) {
          const mf = buildManifest({ bucket: O.bucket, src: O.src, dst: O.dst, rows, listed: v.listed, app: APP_NAME_EN, preset: (presets().find(x => x.id === presetId) || {}).name || '' });
          await client.put(O.dst + MANIFEST, new Blob([JSON.stringify(mf, null, 1)], { type: 'application/json' }), { type: 'application/json' });
        }
        const okRows = rows.filter(r => r.state === 'ok');
        if (O.checkUrl && client.publicUrl('x') && okRows.length) {
          tell('공개 주소로 열리는지 확인하는 중이에요.'); await checkPublic(client, okRows, sig);
          const bad = okRows.filter(r => r.pub === 'no').length, old = okRows.filter(r => r.pub === 'stale').length, un = okRows.filter(r => r.pub === '?').length;
          pubNote = bad || old ? `공개 주소 확인: ${bad ? `${bad}개가 안 열려요 (버킷의 공개 설정·공개 주소를 봐 주세요). ` : ''}${old ? `${old}개는 아직 옛 그림이 보여요. 올리기는 됐고, 중간 저장(CDN 캐시)이 남아 있는 거예요. 조금 기다리거나 Cloudflare에서 캐시를 지워 주세요. 급하면 주소 끝에 ?v=2 를 붙여요.` : ''}` : (un === okRows.length ? '공개 주소는 확인하지 못했어요 (주소에 닿지 못했거나 그림이 아닌 파일이에요). 올리기는 끝났어요.' : `공개 주소 확인: ${okRows.length - un}개가 모두 열려요.${un ? ` ${un}개는 확인하지 못했어요.` : ''}`) + (O.mode === 'over' && !(globalThis.__poteR2PubFetch || (window.__TAURI__ && window.__TAURI__.http)) ? ' (브라우저에서는 옛 그림이 남아 보이는지까지는 알 수 없어요.)' : '');
        }
      }
    } catch (e) { if (e.kind !== 'stop') logErr('R2 배포', '올린 뒤 확인: ' + say(e)); }
    run = null; phase = 'done'; record();
    tell(stopped ? `멈췄어요. ${c.ok}개는 올라갔고 ${c.left}개가 남았어요.` : c.fail ? `${c.ok}개를 올렸고 ${c.fail}개는 실패했어요. 실패한 것만 다시 할 수 있어요.` : `다 올렸어요. 처리본 ${rows.filter(r => r.state === 'ok' && r.how === 'put').length}개, 원본 복사 ${rows.filter(r => r.state === 'ok' && r.how === 'copy').length}개.` + (c.hold ? ` 보류 ${c.hold}개는 올리지 않았어요.` : ''), c.fail || c.hold ? 'err' : 'ok');
    for (const r of rows) if (r.state === 'fail') logErr('R2 배포', `${r.key} → ${r.to}: ${r.why}`);
    draw();
  }
  // 올린 것을 그림마다 적어 둬요 (어디로, 언제, 원본·처리본이 무엇이었는지). '바뀐 것만 다시 배포'와 'R2 현황'이 이것을 봐요
  function record() {
    const by = new Map(r2Media().filter(m => m.r2.pf === O.pf && m.r2.b === O.bucket).map(m => [m.r2.k, m])), patch = new Map();
    for (const r of rows) {
      if (r.state !== 'ok' || !r.at || r.saved === r.at) continue; const m = by.get(r.key); if (!m) continue; r.saved = r.at;
      const r2 = { ...m.r2, out: { ...(m.r2.out || {}), [r.to]: { at: r.at, how: r.how, et: r.outEtag || '', srcEt: r.etag, ...(r.sig ? { sig: r.sig } : {}), ...(r.hash ? { hash: r.hash } : {}), ...(presetId ? { preset: presetId } : {}) } } };
      if (O.mode === 'over') r2.over = { et: r.outEtag || '', at: r.at, ...(r.backup ? { backup: r.backup } : {}) };
      patch.set(m.id, { r2 });
    }
    if (patch.size) patchMedia(patch);
  }
  async function step() {
    if (phase === 'form') return makePlan();
    if (phase === 'plan') return start();
    if (phase === 'run') { if (run) { run.abort(); tell('멈추는 중이에요.'); } return; }
    if (phase === 'done') { retryFailed(rows); return start(true); }
  }
  setPair(O.pf, O.bucket, true);
  return d;
}
// 일괄 처리 결과로 배포 창 열기 (rooms/batch.js의 받을 곳 'R2로 배포')
//   out = [{ m, blob, ext, found, missed }], failed·left = 처리하지 못한 그림, plain(x) = 손댄 것이 없어 원본 그대로인지, cap = 용량 맞추기 한도(바이트, 꺼졌으면 0)
export async function deployBatch({ out, failed = [], left = [], name = '', preset = '', plain = () => false, cap = 0, why = new Map() }) {   // why = 못 한 그림의 까닭 (그림 id → { t, anim })
  const edited = new Map(), held = new Map(), notes = new Map(); let other = 0;
  for (const x of out) {
    const r = x.m && x.m.r2; if (!r) { other++; continue; }
    if (plain(x)) { notes.set(r.k, '흰칠할 곳을 찾지 못해 원본 그대로예요'); continue; }
    const blob = x.blob, ext = x.ext === 'jpg' && /^jpe?g$/.test(extOfKey(r.k)) ? '' : x.ext !== extOfKey(r.k) ? x.ext : '';
    edited.set(r.k, { name: '일괄 처리' + (x.missed ? ` (윤곽 실패 ${x.missed}곳, 확인함)` : ''), sig: 'h:' + await blobHash(blob), ext, ...(cap ? { cap } : {}), make: async () => blob });   // cap: 용량을 맞춘 그림은 배포에서 다시 굽지 않아요
    if (!x.found && x.missed) notes.set(r.k, '자동으로 칠하지 못한 곳이 있었어요');
  }
  for (const m of failed) if (m.r2) held.set(m.r2.k, (why.get(m.id) || {}).anim ? '움직이는 그림이라 손대지 않았어요 (처리하면 첫 장만 남아요)' : '일괄 처리에서 실패했어요. 오류 기록을 보고 다시 처리해 주세요');   // 움직이는 그림은 까닭을 그대로 (검수 4번)
  for (const m of left) if (m.r2) held.set(m.r2.k, '일괄 처리를 멈춰서 처리하지 못했어요');
  if (!edited.size && !held.size && !notes.size) { toast('R2에서 가져온 그림이 없어서 배포할 것이 없어요. 대상을 R2에서 가져온 폴더로 골라 주세요.', 'err'); return null; }
  if (other) toast(`R2에서 온 그림이 아닌 ${other}장은 뺐어요.`);
  const keys = [...edited.keys(), ...held.keys(), ...notes.keys()], top = keys[0].split('/')[0] + '/';
  return r2Deploy({ preset, batch: { edited, held, notes, label: name || '일괄 처리 결과', src: keys.every(k => k.startsWith(top)) ? top : '' } });
}

// ---- R2 현황: 원본이 바뀌었는지, 처리·검수·배포 상태 ----
export function r2Status() {
  const all = r2Media(); if (!all.length) { toast('R2에서 가져온 그림이 없어요. 먼저 \'R2에서 그림 가져오기\'로 가져와 주세요.'); return null; }
  const pairs = [...new Set(all.map(m => m.r2.pf + '\n' + m.r2.b))].map(s => s.split('\n')).filter(([id]) => profileById(id));
  if (!pairs.length) { toast('가져온 그림의 R2 연결이 지워졌어요. 연결 설정에서 다시 만들어 주세요.', 'err'); return null; }
  let [pfId, bucket] = pairs[0], client = null, src = '', list = null, busyNow = false;
  const body = h('div.r2-dep'), stat = h('p.dlg-text.r2-status', { role: 'status' });
  const d = dialog({ title: 'R2 현황', wide: true, body, buttons: [{ label: '닫기', primary: true }] }); d.el.classList.add('r2-dlg', 'r2-big');
  const tell = (t, kind = '') => { stat.textContent = t; stat.className = 'dlg-text r2-status' + (kind ? ' ' + kind : ''); };
  const ST = { same: ['', '그대로'], changed: ['.err', 'R2에서 바뀜'], fresh: ['.run', '아직 안 가져옴'], gone: ['.err', 'R2에서 지워짐'] };
  async function scan() {
    if (busyNow) return; busyNow = true; tell('R2를 살펴보는 중이에요.');
    try {
      client = client || await getClient(pfId); if (!client) { busyNow = false; return; }
      const remote = (await client.probe(await client.listAll(src, { onPage: n => tell(`R2를 살펴보는 중이에요. ${n}개`) }))).filter(isPic), by = new Map(remote.map(o => [o.key, o]));
      const mine = r2Media().filter(m => m.r2.pf === pfId && m.r2.b === bucket && m.r2.k.startsWith(src)), have = new Map(mine.map(m => [m.r2.k, m])), ed = editedCanvases(pfId, bucket, src);
      list = [...remote.map(o => { const m = have.get(o.key); return { key: o.key, o, m, st: !m ? 'fresh' : sameAsRemote(m, o.etag) ? 'same' : 'changed' }; }), ...mine.filter(m => !by.has(m.r2.k)).map(m => ({ key: m.r2.k, o: null, m, st: 'gone' }))];
      for (const x of list) {
        const e = ed.get(x.key), outs = x.m && x.m.r2.out ? Object.entries(x.m.r2.out).sort((a, b) => b[1].at - a[1].at) : [];
        x.edit = e ? '고침' : x.m ? '그대로' : ''; x.rev = e && e.c.czr ? (e.c.czr.ok ? '확인 끝' : '확인 대기') : '';
        x.out = outs.length ? `${dirOf(outs[0][0]) || outs[0][0]} (${fmtDate(outs[0][1].at)})${outs.length > 1 ? ` 외 ${outs.length - 1}곳` : ''}` : '';
        x.need = !!(outs.length && x.o && outs.some(([, v]) => v.srcEt && v.srcEt !== x.o.etag && !(x.m.r2.over && x.m.r2.over.et === x.o.etag)));
      }
      const n = k => list.filter(x => x.st === k).length;
      tell(`그림 ${remote.length}장 가운데 바뀐 것 ${n('changed')}장, 아직 안 가져온 것 ${n('fresh')}장${n('gone') ? `, R2에서 지워진 것 ${n('gone')}장` : ''}이에요.`, n('changed') || n('gone') ? 'err' : 'ok');
    } catch (e) { tell(say(e), 'err'); }
    busyNow = false; draw();
  }
  async function pull(kind) {
    const objs = list.filter(x => x.st === kind).map(x => x.o); if (!objs.length || busyNow) return; busyNow = true;
    try { const r = await importObjects(pfId, objs, { client, onStep: (a, b) => tell(`가져오는 중이에요. ${a} / ${b}`) }); toast(kind === 'changed' ? `바뀐 그림 ${r.made.length}장을 새 원본으로 바꿔 끼웠어요. 고친 그림판은 그대로 남았으니 한 번씩 확인해 주세요.` : `새 그림 ${r.made.length}장을 가져왔어요.`, r.failed.length ? 'err' : ''); }
    catch (e) { toast(say(e), 'err'); }
    busyNow = false; await scan();
  }
  async function restore() {
    client = client || await getClient(pfId); if (!client) return;
    let stamps; try { stamps = (await client.list({ prefix: BACKUP_ROOT })).folders.sort().reverse(); } catch (e) { toast(say(e), 'err'); return; }
    if (!stamps.length) { toast('R2에 백업 폴더가 없어요. 백업은 \'원본 덮어쓰기\'로 배포할 때 만들어져요.'); return; }
    const pick = h('select.text', { 'aria-label': '백업', 'data-k': 'stamp' }, stamps.map(s => h('option', { value: s }, s.slice(BACKUP_ROOT.length, -1).replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(-\d+)?$/, '$1-$2-$3 $4:$5:$6'))));
    const ok = await new Promise(res => dialog({ title: '백업 되돌리기', body: h('div.r2-form', null, h('p.dlg-text', null, '덮어쓰기 전에 복사해 둔 원본을 제자리로 되돌려요. 지금 R2에 있는 그 파일들은 백업 때 모습으로 바뀌어요.'), h('label.field', null, h('span.field-name.r2-w', null, '백업한 때'), pick)), onClose: v => res(!!v), buttons: [{ label: '취소' }, { label: '무엇이 바뀌는지 보기', primary: true, value: true }] }));
    if (!ok) return;
    const stamp = pick.value; let rows;
    try { rows = restoreRows(stamp, await client.listAll(stamp)); } catch (e) { toast(say(e), 'err'); return; }
    if (!rows.length) { toast('그 백업은 비어 있어요.'); return; }
    if (!await confirmBox('백업 되돌리기', `R2의 파일 ${rows.length}개(${rows.slice(0, 3).map(r => r.to).join(', ')}${rows.length > 3 ? ' …' : ''})를 백업 때 모습으로 덮어써요. 계속할까요?`, `${rows.length}개 되돌리기`, true)) return;
    busyNow = true; tell('되돌리는 중이에요.');
    const c = await runRestore(client, rows, { onStep: () => tell(`되돌리는 중이에요. ${rows.filter(r => r.state === 'ok').length} / ${rows.length}`) });
    // 되돌린 파일은 다시 '가져온 그대로'가 돼요
    const by = new Map(r2Media().filter(m => m.r2.pf === pfId && m.r2.b === bucket).map(m => [m.r2.k, m])), patch = new Map();
    for (const r of rows) { const m = by.get(r.to); if (r.state === 'ok' && m && m.r2.over) { const r2 = { ...m.r2 }; delete r2.over; patch.set(m.id, { r2 }); } }
    if (patch.size) patchMedia(patch);
    busyNow = false; toast(c.fail ? `${c.ok}개를 되돌렸고 ${c.fail}개는 되돌리지 못했어요.` : `백업 ${c.ok}개를 제자리로 되돌렸어요.`, c.fail ? 'err' : ''); await scan();
  }
  function draw() {
    const srcs = sourceChoices(pfId, bucket); if (!srcs.some(([p]) => p === src)) src = (srcs[0] || [''])[0];
    const n = k => (list || []).filter(x => x.st === k).length, need = (list || []).filter(x => x.need || (x.st === 'same' && x.edit === '고침' && !x.out)).length;
    // 지난번 대상 폴더: 이름이 바뀌어 올라간 것(01.png → 01.webp, 01)도 폴더 깊이로 봐요
    const lastDst = (() => { const c = new Map(); for (const x of list || []) if (x.m && x.m.r2.out) for (const k of Object.keys(x.m.r2.out)) { const up = x.key.slice(src.length).split('/').length, parts = k.split('/'), dd = parts.length > up ? parts.slice(0, -up).join('/') + '/' : ''; if (dd && dd !== src) c.set(dd, (c.get(dd) || 0) + 1); } return [...c.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0])[0] || ''; })();
    body.replaceChildren(...[
      h('div.r2-row', null,
        pairs.length > 1 && h('select.text', { 'aria-label': '연결', onchange: e => { [pfId, bucket] = e.target.value.split('\n'); client = null; list = null; draw(); } }, pairs.map(([id, b]) => h('option', { value: id + '\n' + b, selected: id === pfId && b === bucket }, `${profileById(id).name} (${b})`))),
        h('select.text', { 'aria-label': '폴더', 'data-k': 'src', onchange: e => { src = e.target.value; list = null; draw(); } }, srcs.map(([p, c]) => h('option', { value: p, selected: p === src }, `${p.slice(0, -1)} (가져온 그림 ${c}장)`))),
        h('button.btn.primary', { 'data-act': 'scan', onclick: scan }, list ? '다시 살펴보기' : 'R2와 견줘 보기'), h('span.grow'),
        h('button.btn.small', { 'data-act': 'restore', title: '원본 덮어쓰기 때 복사해 둔 원본을 제자리로 되돌려요', onclick: restore }, '백업 되돌리기…')),
      list ? h('div.r2-rows.tall', { role: 'list' }, h('div.r2-rowi.s5.head', null, h('span', null, '파일'), h('span', null, 'R2 원본'), h('span', null, '처리'), h('span', null, '검수'), h('span', null, '마지막 배포')),
        list.slice().sort((a, b) => ({ changed: 0, gone: 1, fresh: 2, same: 3 })[a.st] - ({ changed: 0, gone: 1, fresh: 2, same: 3 })[b.st] || (b.need ? 1 : 0) - (a.need ? 1 : 0) || byName(a.key, b.key)).slice(0, 600).map(x => h('div.r2-rowi.s5', { role: 'listitem', 'data-key': x.key, 'data-st': x.st },
          h('span.r2-rk', { title: x.key }, x.key.slice(src.length)), h('span.r2-rt' + ST[x.st][0], null, ST[x.st][1]), h('span', null, x.edit), h('span' + (x.rev === '확인 대기' ? '.r2-rt.err' : ''), null, x.rev), h('span.r2-rw' + (x.need ? '.r2-rt.err' : ''), { title: x.out }, x.need ? `갱신 필요 · ${x.out}` : x.out))))
        : h('p.dlg-text', null, 'R2의 지금 파일과 가져온 그림을 견줘서, 원본이 바뀐 그림·새로 생긴 그림을 찾아요. 그림마다 고쳤는지, 자동 흰칠을 확인했는지, 어디로 배포했는지도 같이 보여요.'),
      list ? h('div.r2-row', null,
        h('button.btn.small', { 'data-act': 'pullChanged', disabled: !n('changed'), title: '원본이 바뀐 그림만 다시 받아서 새 원본으로 바꿔 끼워요. 고친 그림판은 남아요', onclick: () => pull('changed') }, `바뀐 ${n('changed')}장 다시 가져오기`),
        h('button.btn.small', { 'data-act': 'pullFresh', disabled: !n('fresh'), onclick: () => pull('fresh') }, `새 그림 ${n('fresh')}장 가져오기`),
        codesLeft(pfId, src) ? h('button.btn.small', { 'data-act': 'codesLeft', title: '폴더로 나눠 확정했지만 아직 R2에 올리지 않은 에셋이에요', onclick: async () => { d.close(); (await import('./imgcodes.js')).codesDialog({ pf: pfId, dir: src }); } }, `아직 안 올린 에셋 ${codesLeft(pfId, src)}개 올리기…`) : null, h('span.grow'),
        h('button.btn.small', { 'data-act': 'redeploy', disabled: !lastDst, title: lastDst ? `지난번에 올린 '${lastDst}' 폴더에, 그 뒤로 바뀐 것만 올려요` : '아직 배포한 적이 없어요', onclick: () => { d.close(); r2Deploy({ src, dst: lastDst, only: 'changed' }); } }, `바뀐 것만 다시 배포…${need ? ` (갱신 필요 ${need}장)` : ''}`)) : null,
      stat].filter(Boolean));
  }
  draw();
  return d;
}

export function registerR2Cmds() {
  addCmd({ id: 'r2.open', title: 'R2에서 그림 가져오기…', menu: '파일', group: 'r2', words: 'cloudflare 클라우드플레어 원격 버킷 불러오기 탐색 naip 에셋', run: () => r2Explorer() });
  const NEED = '먼저 R2에서 그림을 가져와 주세요 (파일 → R2 ▸ R2에서 그림 가져오기…). 가져온 그림을 고치거나 그대로 올려요';
  addCmd({ id: 'r2.deploy', title: 'R2로 배포…', menu: '파일', group: 'r2', words: 'cloudflare 클라우드플레어 원격 버킷 올리기 업로드 재배포 덮어쓰기 naip 에셋', enabled: () => r2Media().length > 0, why: NEED, run: () => r2Deploy() });
  addCmd({ id: 'codes.open', title: '이미지 코드 폴더 정리… (폴더 나눠 올리기·프롬프트)', menu: '파일', group: 'r2', words: 'cloudflare 에셋 코드 폴더 분류 번호 넘버링 프롬프트 프로토콜 상황코드 감정 업로드 올리기', run: async () => (await import('./imgcodes.js')).codesDialog() });
  addCmd({ id: 'r2.status', title: 'R2 현황… (바뀐 원본·검수·배포 상태)', menu: '파일', group: 'r2', words: 'cloudflare 동기화 변경 감지 갱신 백업 되돌리기 복원 상태', enabled: () => r2Media().length > 0, why: NEED, run: () => r2Status() });
  addCmd({ id: 'r2.meta', title: 'R2에서 프롬프트가 남은 그림 찾기…', menu: '파일', group: 'r2', words: 'cloudflare nai 정보 메타데이터 지우기 유출 검사 exif', run: async () => (await import('./r2meta.js')).r2MetaDialog() });
  addCmd({ id: 'r2.presets', title: 'R2 배포 프리셋…', menu: '파일', group: 'r2', words: 'cloudflare 반복 자동 설정 묶음 preset', run: () => r2Presets() });
  addCmd({ id: 'r2.settings', title: 'R2 연결 설정…', menu: '파일', group: 'r2', words: 'cloudflare 클라우드플레어 키 버킷 계정 access key secret', run: () => r2Settings() });
  cacheTrim().catch(() => {});
}
// 시험용
export const _t = { pristine, editedCanvases, sourceChoices, fetchObject, checkPublic };
export { checkPublic, getClient, fetchObject };
