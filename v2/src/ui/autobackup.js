// 자동 백업: 정해 둔 폴더에 하루 한 번, 지난번 뒤로 바뀐 작업만 작업마다 ZIP 하나로 남겨요. 작업마다 최근 몇 개만 두고 옛것은 지워요.
// ZIP은 '이 작업 백업'과 같은 것이라 '백업 들여오기'로 되살려요. 설치판은 파일로 바로, 브라우저는 허락받은 폴더에 써요.
// 지키는 것: 새 백업을 끝까지 쓴 뒤에만 옛것을 지워요. 지우는 것은 이 프로그램이 만든 이름(… [작업 id].zip)뿐이에요.
import { h } from './dom.js';
import { toast } from './overlay.js';
import { state, idb, held, isBlank, saveSure } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd } from '../core/cmd.js';
import { appApi, writeInto, pickFolder } from '../core/files.js';
import { jobs } from '../core/ai.js';
import { logErr } from '../core/errlog.js';
import { persisted } from '../core/persist.js';

const KEY = 'autoBackup', HANDLE = 'save:auto', SUB = '포테 자동 백업', DAY = 864e5, HOUR = 36e5, SET_ID = 'settings', MINE_ID = 'czmodels';
const cfg = () => ({ on: false, name: '', path: '', keep: 3, last: 0, tryAt: 0, askAt: 0, done: {}, ...(settings.get(KEY) || {}) });
const put = o => settings.set(KEY, { ...cfg(), ...o });
const canDir = () => !!appApi() || !!window.showDirectoryPicker;
const p2 = n => String(n).padStart(2, '0'), dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const stamp = t => { const d = new Date(t); return `${dayOf(t)} ${p2(d.getHours())}${p2(d.getMinutes())}`; };
const NAME = /^.* (\d{4}-\d{2}-\d{2} \d{4}) \[([A-Za-z0-9]+)\]\.zip(\.part)?$/;
const fileName = (p, t) => `${String(p.name || '이름 없음').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 60).trim()} ${stamp(t)} [${p.id}].zip`;
// 바뀌었는지 볼 지문: 저장한 때(at)만 달라진 것은 바뀐 것이 아니에요 (그림은 고치면 새 id가 되어서 작업 정보에 드러나요)
const mark = p => { const s = JSON.stringify({ ...p, at: 0 }); let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return s.length + ':' + (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const say = e => String((e && e.message) || e || '').slice(0, 120);

// ---- 폴더 ----
let handle = null;
// 쓸 수 있는 폴더. gesture = 사람이 누른 때라 브라우저 허락을 다시 물어도 돼요. 결과 { to } 또는 { why: none | perm | gone }
async function access(gesture) {
  const c = cfg(), T = appApi();
  if (T) { if (!c.path) return { why: 'none' }; let there = false; try { there = await T.fs.exists(c.path); } catch (_) { /* 없다고 봐요 */ } return there ? { to: { path: c.path } } : { why: 'gone' }; }
  if (!handle) try { handle = await idb.get('blobs', HANDLE); } catch (_) { /* 없어요 */ }
  if (!handle || !handle.queryPermission) return { why: 'none' };
  const o = { mode: 'readwrite' }; let q = 'prompt'; try { q = await handle.queryPermission(o); } catch (_) { /* 물어봐요 */ }
  if (q !== 'granted' && gesture) try { q = await handle.requestPermission(o); } catch (_) { /* 못 받았어요 */ }
  return q === 'granted' ? { to: { handle } } : { why: 'perm' };
}
export async function pickDir() {
  if (!canDir()) { toast('이 브라우저는 폴더에 바로 저장하지 못해요. 크롬·엣지나 설치판에서 자동 백업을 쓸 수 있어요.', 'err'); return false; }
  const r = await pickFolder('pote-backup', '자동 백업을 둘 폴더 고르기'); if (!r) return false;
  if (r.to.handle) { handle = r.to.handle; try { await idb.put('blobs', HANDLE, handle); } catch (_) { /* 이번 실행 동안만 기억해요 */ } }
  put({ on: true, name: r.leaf, path: r.to.path || '', done: {}, last: 0, tryAt: 0 });   // 새 폴더에는 모든 작업을 처음부터
  return true;
}
// 폴더 안에서 하는 일 (설치판과 브라우저를 같은 모양으로)
async function dirOps(to) {
  const T = to.path ? appApi() : null;
  if (T) {
    const base = await T.path.join(to.path, SUB), at = n => T.path.join(base, n);
    return {
      list: async () => (await T.fs.exists(base) ? (await T.fs.readDir(base)).filter(e => e.isFile !== false).map(e => e.name) : []),
      write: async (n, b) => { await writeInto(to, `${SUB}/${n}.part`, b, true); await T.fs.rename(await at(n + '.part'), await at(n)); },   // 쓰다가 꺼져도 반쪽 ZIP이 백업처럼 보이지 않게
      del: async n => T.fs.remove(await at(n)),
    };
  }
  const base = await to.handle.getDirectoryHandle(SUB, { create: true });
  return {
    list: async () => { const out = []; for await (const [n, x] of base.entries()) if (x.kind === 'file') out.push(n); return out; },
    // 브라우저는 끝까지 써야 내용이 들어가요. 쓰다 실패하면 0바이트 파일이 남아서, 그것이 백업으로 세어져 멀쩡한 옛 백업을 밀어내지 않게 지워요
    write: async (n, b) => { try { await writeInto(to, `${SUB}/${n}`, b, true); } catch (e) { try { await base.removeEntry(n); } catch (_) { /* 안 만들어졌어요 */ } throw e; } },
    del: n => base.removeEntry(n),
  };
}
// 그 작업의 옛 백업 지우기 (방금 쓴 fresh까지 keep개만. PC 시계가 뒤로 가도 방금 쓴 것은 지우지 않아요). 못 지워도 백업은 된 거예요
async function prune(ops, pid, keep, fresh) {
  const mine = (await ops.list()).map(n => [n, NAME.exec(n)]).filter(([n, m]) => m && m[2] === pid && n !== fresh), zips = mine.filter(([, m]) => !m[3]).sort((a, b) => (a[1][1] < b[1][1] ? 1 : -1));
  for (const [n] of [...zips.slice(keep - 1), ...mine.filter(([, m]) => m[3])]) try { await ops.del(n); } catch (_) { /* 다음에 다시 지워요 */ }
}

// ---- 백업하기 ----
let running = null;
// all = 바뀌지 않은 작업도, gesture = 사람이 누름. 결과 { n, lost } 또는 { why }
async function runOnce({ now = Date.now(), all = false, gesture = false, onStep } = {}) {
  const a = await access(gesture); if (!a.to) return a;
  const { backupZip } = await import('../core/backup.js'), ops = await dirOps(a.to), c = cfg(), done = { ...c.done };
  await saveSure();   // 지금 작업의 마지막 편집까지 저장한 뒤에 견줘요 (저장이 안 돼도 백업은 메모리에 있는 것으로 해요)
  const all0 = (await idb.all('projects')).filter(p => p && p.id && !isBlank(p)), marks = new Map(all0.map(p => [p.id, mark(p)])), list = all0.filter(p => all || (p.id === state.project.id && !state.saved) || marks.get(p.id) !== done[p.id]).map(p => ({ id: p.id, name: p.name })); let n = 0, lost = 0;
  for (const p of list) {
    if (onStep) onStep(n + 1, list.length, p.name);
    let r; try { r = await backupZip([p.id]); }
    catch (e) { if (!e.missing) throw e; r = await backupZip([p.id], null, true); lost += e.missing.length; logErr('자동 백업', `'${p.name}'에서 찾지 못한 파일 ${e.missing.length}개는 빼고 백업했어요.`, e.missing.slice(0, 20).map(x => x.name).join(', ')); }
    const name = fileName(p, now); await ops.write(name, r.blob); await prune(ops, p.id, Math.max(1, cfg().keep), name);
    done[p.id] = marks.get(p.id); n++; put({ done });
  }
  // 설정·이미지 코드 표·내 흰칠 모델은 바뀌었을 때만 '포테 설정 … [settings].zip' 하나로 (검수 15. 작업 ZIP마다 큰 모델을 넣지 않게)
  const { settingsFiles } = await import('../core/setpack.js');
  for (const [id, part, label] of [[SET_ID, 'settings', '포테 설정'], [MINE_ID, 'mine', '포테 내 흰칠 모델']]) {
    const sp = await settingsFiles(part); if (part === 'mine' && !sp.what.mine && !done[id]) continue;   // 넣은 모델이 없으면 남기지 않아요
    if (!all && sp.mark === done[id]) continue;
    const r = await backupZip([], null, false, { settings: part }), name = fileName({ id, name: label }, now);
    await ops.write(name, r.blob); await prune(ops, id, Math.max(1, cfg().keep), name); done[id] = sp.mark; put({ done });
  }
  const ids = new Set(all0.map(p => p.id));
  put({ last: now, tryAt: 0, done: Object.fromEntries(Object.entries(done).filter(([k]) => ids.has(k) || k === SET_ID || k === MINE_ID)) });
  return { n, lost };
}
export function backupNow(o) {
  if (running) return running;
  const go = () => runOnce(o), one = navigator.locks ? navigator.locks.request(NSLOCK, { ifAvailable: true }, l => (l ? go() : { why: 'busy' })) : go();   // 두 탭이 함께 하지 않게
  running = Promise.resolve(one).finally(() => { running = null; }); return running;
}
const NSLOCK = 'pote-auto-backup';
const permToast = () => toast('자동 백업을 하려면 브라우저에 폴더를 다시 허락해 주세요.', '', { label: '허락하고 백업하기', run: () => manual() });
// 때가 됐는지 보고, 됐으면 백업해요. 결과 = 'off'(안 켬) | 'wait'(아직·하는 일이 있음) | 'perm' | 'gone' | 'fail' | 'done'
export async function tick({ now = Date.now() } = {}) {
  const c = cfg();
  if (!c.on || !c.name) {
    if (settings.get(KEY)?.on === undefined && canDir() && !isBlank() && now - c.askAt > 14 * DAY) { put({ askAt: now, on: undefined }); toast('작업이 이 컴퓨터 한 곳에만 있어요. 하루 한 번 자동으로 백업할 폴더를 정해 두면 안전해요.', '', { label: '폴더 정하기', run: async () => { if (await pickDir()) manual(); } }); }
    return 'off';
  }
  if (dayOf(c.last) === dayOf(now) || now - c.tryAt < HOUR || running || held() || jobs.some(j => j.state === 'run')) return 'wait';
  put({ tryAt: now });
  try {
    const r = await backupNow({ now });
    if (r.why === 'busy') return 'wait';
    if (r.why) put({ tryAt: now + 5 * HOUR });   // 폴더를 못 쓰는 것은 자주 알리지 않아요 (여섯 시간 뒤에 다시)
    if (r.why === 'perm') { permToast(); return 'perm'; }
    if (r.why) { toast(`자동 백업 폴더 '${c.name}'${r.why === 'gone' ? '를 찾지 못했어요. 외장 드라이브가 빠졌는지 봐 주세요.' : '를 다시 골라 주세요.'}`, 'err', { label: '다른 폴더 고르기', run: async () => { if (await pickDir()) manual(); } }); return 'gone'; }
    if (r.n) toast(`바뀐 작업 ${r.n}개를 '${c.name}' 폴더에 자동으로 백업했어요.${r.lost ? ` 찾지 못한 파일 ${r.lost}개는 빠졌어요 (오류 기록에 남겼어요).` : ''}`, r.lost ? 'err' : '');
    return 'done';
  } catch (e) { toast(`자동 백업을 하지 못했어요. 폴더의 남은 공간을 봐 주세요. 예전 백업은 그대로 있어요. (${say(e)})`, 'err'); return 'fail'; }
}
// 사람이 눌러서 바로 백업
async function manual(after) {
  try {
    const r = await backupNow({ gesture: true, all: true });
    if (r.why) toast(r.why === 'busy' ? '이미 백업하는 중이에요.' : r.why === 'gone' ? '백업 폴더를 찾지 못했어요. 다른 폴더를 골라 주세요.' : r.why === 'none' ? '백업할 폴더를 먼저 골라 주세요.' : '폴더를 허락해야 백업할 수 있어요.', 'err');
    else toast(r.n ? `작업 ${r.n}개를 백업했어요.${r.lost ? ` 찾지 못한 파일 ${r.lost}개는 빠졌어요.` : ''}` : '백업할 작업이 없어요.', r.lost ? 'err' : '');
  } catch (e) { toast(`백업하지 못했어요. (${say(e)})`, 'err'); }
  if (after) after();
}
// 켜고 3분 뒤부터 10분마다 때가 됐는지 봐요
export function startAutoBackup() { const go = () => tick().catch(e => logErr('자동 백업', say(e))); setTimeout(() => { go(); setInterval(go, 6e5); }, 18e4); }

// ---- 설정 창의 '백업' 칸 ----
export function backupPane(again) {
  const c = cfg(), can = canDir(), safe = h('p.set-note', null, '\u00a0');
  persisted().then(v => { safe.textContent = v ? '저장 공간 보호가 켜져 있어요. PC 공간이 모자라도 이 프로그램의 작업이 먼저 지워지지 않아요.' : '저장 공간 보호는 브라우저가 아직 켜 주지 않았어요. PC 공간이 아주 모자라면 작업이 지워질 수 있으니 자동 백업을 꼭 켜 두세요.'; });
  const now = h('button.btn', { 'data-act': 'abNow', disabled: !c.name, onclick: () => { now.disabled = true; now.textContent = '백업하는 중이에요…'; manual(again); } }, '지금 백업하기');
  return [
    h('h3', null, '자동 백업'),
    h('p.set-note', null, '하루 한 번, 바뀐 작업을 작업마다 ZIP 하나로 이 폴더에 남겨요. 설정, 이미지 코드 표, 내 꾸밈은 \'포테 설정\' ZIP으로, 내 흰칠 모델은 \'포테 내 흰칠 모델\' ZIP으로 바뀌었을 때 함께 남겨요. 다른 드라이브나 클라우드 폴더(원드라이브·구글 드라이브)를 고르면 PC가 고장 나도 되살릴 수 있어요.'),
    h('p.set-note', null, '제미나이 키와 R2 열쇠는 백업에 넣지 않아요. 새 컴퓨터에서는 다시 적어 주세요. 받은 글꼴과 AI 팩도 넣지 않아서 다시 받으면 돼요.'),
    can ? h('label.check', null, h('input', { type: 'checkbox', 'data-k': 'abOn', checked: c.on && !!c.name, onchange: async e => { if (e.target.checked && !cfg().name) { if (!await pickDir()) e.target.checked = false; } else put({ on: e.target.checked }); again(); } }), '하루 한 번 자동으로 백업하기') : h('p.set-note', null, '이 브라우저는 폴더에 바로 저장하지 못해요. 크롬·엣지나 설치판에서 쓸 수 있어요.'),
    can && h('label.field', null, h('span.field-name', null, '백업할 폴더'), h('b', { 'data-k': 'abDir', title: c.path || c.name }, c.path || c.name || '아직 고르지 않았어요'), h('button.btn.small', { 'data-act': 'abPick', onclick: async () => { if (await pickDir()) again(); } }, c.name ? '바꾸기…' : '폴더 고르기…')),
    can && h('label.field', null, h('span.field-name', null, '작업마다 남길 개수'), h('select.text', { 'aria-label': '작업마다 남길 개수', 'data-k': 'abKeep', onchange: e => put({ keep: +e.target.value }) }, [2, 3, 5, 10].map(n => h('option', { value: n, selected: n === c.keep }, `최근 ${n}개`)))),
    can && h('div.btn-row', null, now, h('span.set-note', null, c.last ? `마지막 백업: ${new Date(c.last).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}` : '아직 백업하지 않았어요.')),
    h('p.set-note', null, `백업은 고른 폴더 안의 '${SUB}' 폴더에 있어요. 되살릴 때는 파일 메뉴의 '백업 들여오기'로 그 ZIP을 열어요. 설정과 내 흰칠 모델은 '포테 설정', '포테 내 흰칠 모델'로 시작하는 ZIP을 열면 물어본 뒤 되살려요. 지난번 뒤로 바뀌지 않은 작업은 건너뛰어요.`),
    h('h3', null, '저장 공간 보호'), safe,
    h('div.btn-row', null, h('button.btn.small', { 'data-act': 'lsView', title: '설정을 적는 브라우저의 작은 저장 칸이 얼마나 찼는지 보고, 다시 만들 수 있는 기록을 비워요', onclick: () => import('./lsview.js').then(f => f.openStoreView()) }, '설정 칸 보기…'),
      settings.failed() ? h('span.set-note', null, '설정 칸이 꽉 차서 설정을 다른 저장 공간에 적고 있어요.') : null),   // 검수 55
  ].filter(Boolean);
}
export function registerAutoBackup(open) {
  addCmd({ id: 'file.autoBackup', title: '자동 백업 설정…', menu: '파일', group: 'import', words: '저장 zip 폴더 날마다 하루 한 번 보호 안전', run: open });
}
