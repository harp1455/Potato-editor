// AI 팩: 모델 파일 묶음. 한 번 받아 두고 계속 써요.
//   설치판 → 깃허브에서 바로 받아 앱 데이터 폴더에 보관
//   HTML판 → 브라우저는 깃허브 파일을 직접 못 받아서(막혀 있음), 내려받은 팩 파일을 편집기에 넣어 주면 브라우저 저장 공간에 보관
import { idb } from './store.js';
import { settings } from './settings.js';

export const PACK_TAG = 'packs-7';
export const PACK_PAGE = 'https://github.com/harp1455/Potato-editor/releases/tag/' + PACK_TAG;
export const PACK_URL = 'https://github.com/harp1455/Potato-editor/releases/download/' + PACK_TAG + '/';   // 파일마다 바로 받는 주소 (HTML판 넣기 창의 링크)
export const MAN = typeof __PACKS__ === 'object' ? __PACKS__ : { packs: {}, files: [] };
const tauri = () => (window.__TAURI__ && window.__TAURI__.fs && window.__TAURI__.upload) ? window.__TAURI__ : null;
export const canDownload = () => !!tauri() || /^https?:/.test(location.protocol);
export const mb = n => (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + 'MB';
const sha = async u8 => [...new Uint8Array(await crypto.subtle.digest('SHA-256', u8))].map(b => b.toString(16).padStart(2, '0')).join('');

// 설치판: 설정의 'AI 팩 저장 폴더'(packDir)가 있으면 그 폴더, 없으면 앱 데이터 폴더(C 드라이브의 사용자 폴더) 안의 packs/files
export const packDirOf = () => settings.get('packDir') || '';
const store = (() => {
  const T = tauri();
  if (T) {
    const at = async f => { const d = packDirOf(); return d ? { p: f ? await T.path.join(d, f) : d, o: {} } : { p: f ? 'packs/files/' + f : 'packs/files', o: { baseDir: T.fs.BaseDirectory.AppData } }; };
    const abs = async f => { const d = packDirOf(); return d ? T.path.join(d, f) : T.path.join(await T.path.appDataDir(), 'packs', 'files', f); };
    const mkdir = async () => { const r = await at(''); await T.fs.mkdir(r.p, { recursive: true, ...r.o }); };
    const rm = async f => { const r = await at(f); try { await T.fs.remove(r.p, r.o); } catch (_) { /* 없으면 그만 */ } };
    return {
      async size(f) { try { const r = await at(f); if (!(await T.fs.exists(r.p, r.o))) return -1; return (await T.fs.stat(r.p, r.o)).size; } catch (_) { return -1; } },
      async read(f) { const r = await at(f); return new Uint8Array(await T.fs.readFile(r.p, r.o)); },
      async write(f, u8) { await mkdir(); const r = await at(f); await T.fs.writeFile(r.p, u8, r.o); },
      async fetch(f, onBytes) {
        await mkdir(); const part = f + '.part'; await rm(part);
        let got = 0;
        await T.upload.download(PACK_URL + f, await abs(part), p => { got = p.progressTotal || got + (p.progress || 0); onBytes(got); });
        const rp = await at(part), u8 = new Uint8Array(await T.fs.readFile(rp.p, rp.o));
        return { u8, keep: async () => { await rm(f); const a = await at(part), b = await at(f); await T.fs.rename(a.p, b.p, a.o.baseDir ? { oldPathBaseDir: a.o.baseDir, newPathBaseDir: b.o.baseDir } : {}); }, drop: () => rm(part) };
      },
      remove: rm,
    };
  }
  const key = f => 'pack:' + f, sizes = new Map();
  return {
    async size(f) { if (!sizes.has(f)) { const b = await idb.get('blobs', key(f)); sizes.set(f, b ? b.size : -1); } return sizes.get(f); },
    async read(f) { const b = await idb.get('blobs', key(f)); if (!b) throw new Error('nopack'); return new Uint8Array(await b.arrayBuffer()); },
    async write(f, u8) { await idb.put('blobs', key(f), new Blob([u8])); sizes.set(f, u8.length); },
    async fetch(f, onBytes, signal) {   // 편집기와 같은 자리에 packs/ 폴더가 있을 때 (웹 주소로 열었을 때·시험)
      const res = await fetch(new URL('packs/' + f, location.href), { cache: 'no-store', signal }); if (!res.ok) throw new Error('HTTP ' + res.status);
      const rd = res.body.getReader(), parts = []; let n = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes(n); }
      const u8 = new Uint8Array(n); let o = 0; for (const p of parts) { u8.set(p, o); o += p.length; }
      return { u8, keep: () => this.write(f, u8), drop: async () => {} };
    },
    async remove(f) { await idb.del('blobs', key(f)); sizes.set(f, -1); },
  };
})();

// 필요한 것은 모델 이름(id)으로 적어요. 팩 전체가 아니라 그 기능이 쓰는 파일만 받으면 돼요
export const filesOf = ids => MAN.files.filter(f => ids.includes(f.id));
export const idsOfPack = pack => MAN.files.filter(f => f.pack === pack).map(f => f.id);
// 팩마다 다 받아 두었는지 { base: true, bg: false, … }
export async function packState() {
  const st = {}; Object.keys(MAN.packs).forEach(k => { st[k] = true; });
  for (const f of MAN.files) if (await store.size(f.file) !== f.size) st[f.pack] = false;
  return st;
}
export async function missingFiles(ids) { const out = []; for (const f of filesOf(ids)) if (await store.size(f.file) !== f.size) out.push(f); return out; }
// 받기 (설치판, 또는 같은 자리에 packs/ 폴더가 있을 때). onProg(받은 바이트, 전체 바이트), signal로 그만 받아요
// 같은 파일은 한 번만 받아요: 다른 기능이 같은 파일을 기다리면 받던 것을 같이 기다려요 (따로 받으면 받던 .part를 서로 지워 버려요)
const inflight = new Map();   // 파일 이름 → { p, subs(진행을 듣는 것들), n(기다리는 수), ctl }
const abortErr = () => Object.assign(new Error('받기를 멈췄어요.'), { name: 'AbortError' });
function getFile(f, onBytes, signal) {
  let e = inflight.get(f.file);
  if (!e) {
    e = { subs: new Set(), n: 0, ctl: new AbortController() };
    e.p = (async () => {
      for (let tries = 0; tries < 2; tries++) {   // 깨져서 오면 한 번 더 받아요
        const t = await store.fetch(f.file, b => e.subs.forEach(s => s(b)), e.ctl.signal);
        if (t.u8.length === f.size && await sha(t.u8) === f.sha256) { await t.keep(); return; }
        await t.drop(); if (e.ctl.signal.aborted) throw abortErr();   // 그만 받았으면 깨진 파일을 다시 받지 않아요 (설치판은 받던 파일이 끝까지 와요)
      }
      throw new Error(f.file + ' 파일이 깨져서 왔어요');
    })();
    e.p.catch(() => {}).finally(() => inflight.delete(f.file));
    inflight.set(f.file, e);
  }
  e.subs.add(onBytes); e.n++;
  return new Promise((res, rej) => {
    let out = false; const end = (fn, v) => { if (out) return; out = true; e.subs.delete(onBytes); e.n--; if (signal) signal.removeEventListener('abort', ab); fn(v); };
    // 기다리던 것이 모두 그만두면 받기도 멈춰요 (설치판은 받던 파일 하나는 끝까지 받아 둬요)
    const ab = () => { end(rej, abortErr()); if (!e.n) e.ctl.abort(); };
    if (signal) { if (signal.aborted) return ab(); signal.addEventListener('abort', ab); }
    e.p.then(v => end(res, v), err => end(rej, err));
  });
}
export const packsInFlight = ids => filesOf(ids).filter(f => inflight.has(f.file));   // 지금 받고 있는 파일들
export async function packGet(ids, onProg, signal) {
  const todo = await missingFiles(ids), total = todo.reduce((a, f) => a + f.size, 0); let done = 0;
  for (const f of todo) {
    if (signal && signal.aborted) throw abortErr();
    await getFile(f, n => onProg && onProg(done + Math.min(n, f.size), total), signal);
    done += f.size; if (onProg) onProg(done, total);
  }
}
// 받기 실패를 알아듣기 쉬운 말로 (까닭에 따라 할 일이 달라요). 원래 글도 조금 붙여요
export function packErrText(e) {
  const m = String((e && e.message) || e || '');
  if (e && e.name === 'AbortError') return '받기를 멈췄어요.';
  const why = /깨져서 왔어요/.test(m) ? '받은 파일이 두 번 다 깨져서 왔어요. 잠시 뒤에 다시 받아 주세요.'
    : /space|ENOSPC|os error 112|disk full|quota|모자라/i.test(m) ? '저장할 자리가 모자라요. 디스크를 비우거나, 설정 > AI 팩에서 저장 폴더를 다른 디스크로 바꿔 주세요.'
    : /denied|permission|EACCES|EPERM|os error 5\b|not allowed|forbidden/i.test(m) ? '팩 폴더에 쓸 수 없어요. 설정 > AI 팩에서 저장 폴더를 바꾸거나, 프로그램을 다시 켜 주세요.'
    : /HTTP (4|5)\d\d/.test(m) ? '받는 곳이 파일을 주지 않았어요. 잠시 뒤 다시 받거나, 팩 받는 곳에서 파일을 직접 받아 넣어 주세요.'
    : '인터넷 연결을 확인해 주세요. 계속 안 되면 팩 받는 곳에서 파일을 직접 받아 넣어 주세요.';
  return `AI 팩을 받지 못했어요. ${why} (${m.slice(0, 80)})`;
}
// 내려받은 팩 파일을 직접 넣기 (HTML판). 이름과 내용이 맞는 파일만 받아요 → 넣은 파일 이름들
export async function packAdd(files) {
  const added = [], bad = [];
  for (const file of files) {
    const f = MAN.files.find(x => x.file === file.name);
    if (!f) { bad.push(file.name); continue; }
    const u8 = new Uint8Array(await file.arrayBuffer());
    if (u8.length !== f.size || await sha(u8) !== f.sha256) { bad.push(file.name); continue; }
    await store.write(f.file, u8); added.push(f.file);
  }
  return { added, bad };
}
export async function packDel(pack) { for (const f of MAN.files) if (f.pack === pack) await store.remove(f.file); }
// 파일 하나만 지우기 (깨진 것을 다시 받기 전에)
export async function packDrop(id) { const f = MAN.files.find(x => x.id === id); if (f) await store.remove(f.file); }
// 모델 하나의 원래 바이트 (팩 파일은 gzip으로 눌려 있어요)
export async function packBytes(id) {
  const f = MAN.files.find(x => x.id === id);
  if (!f || await store.size(f.file) !== f.size) throw new Error('nopack:' + (f ? f.pack : id));
  const gz = await store.read(f.file);
  // 풀다가 실패하면 내용이 깨진 팩이에요 (크기는 맞는데 디스크가 망가졌거나 다른 파일을 덮어쓴 경우)
  try { return await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }
  catch (e) { const m = String((e && e.message) || e); if (/memory|alloc/i.test(m)) throw e; throw Object.assign(new Error('badpack:' + id), { detail: m }); }   // 메모리가 모자란 것은 깨진 팩이 아니에요 (멀쩡한 팩을 지우지 않게)
}

// AI 팩 저장 폴더 바꾸기 (설치판). 이미 받은 팩 파일은 새 폴더로 옮겨요(복사 → 확인 → 지우기). to가 ''이면 기본 자리로
export async function movePacks(to, onProg) {
  const T = tauri(); if (!T) throw new Error('설치판에서만 바꿀 수 있어요.');
  const from = packDirOf(), D = T.fs.BaseDirectory.AppData;
  const src = async f => from ? { p: await T.path.join(from, f), o: {} } : { p: 'packs/files/' + f, o: { baseDir: D } };
  const dst = async f => to ? { p: await T.path.join(to, f), o: {} } : { p: 'packs/files/' + f, o: { baseDir: D } };
  const d0 = await dst(''); await T.fs.mkdir(to || 'packs/files', to ? { recursive: true } : { recursive: true, baseDir: D });
  // 새 폴더에 쓸 수 있는지 먼저 봐요
  const probe = await dst('.potato-write-test'); await T.fs.writeFile(probe.p, new Uint8Array([1]), probe.o); await T.fs.remove(probe.p, probe.o);
  const have = []; for (const f of MAN.files) { const s = await src(f.file); try { if (await T.fs.exists(s.p, s.o) && (await T.fs.stat(s.p, s.o)).size === f.size) have.push(f); } catch (_) { /* 없음 */ } }
  const total = have.reduce((a, f) => a + f.size, 0); let done = 0;
  for (const f of have) {
    const s = await src(f.file), t = await dst(f.file);
    let ok = false; try { ok = await T.fs.exists(t.p, t.o) && (await T.fs.stat(t.p, t.o)).size === f.size; } catch (_) { /* 없음 */ }
    if (!ok) await T.fs.copyFile(s.p, t.p, { fromPathBaseDir: s.o.baseDir, toPathBaseDir: t.o.baseDir });
    if ((await T.fs.stat(t.p, t.o)).size !== f.size) throw new Error(f.file + '을 옮기지 못했어요.');
    done += f.size; onProg && onProg(done, total);
  }
  settings.set('packDir', to);
  for (const f of have) { const s = await src(f.file); try { await T.fs.remove(s.p, s.o); } catch (_) { /* 못 지워도 그만 */ } }
  void d0; return have.length;
}
