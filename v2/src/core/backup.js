// 백업: 작업(설정, 레이어, 페이지, 영상)과 그 안의 그림·소리를 ZIP 하나로 내보내고, 다시 들여와요.
// 그림이 수천 장이어도 파일 내용을 한꺼번에 메모리에 올리지 않아요 (4GB가 넘으면 ZIP64로 만들고, 들여올 때도 필요한 조각만 읽어요)
import { idb, state, saveNow, blobKeys, uid, announce, guardRefs } from './store.js';
import { makeZip, zipList, sniff } from './files.js';
import { ALPHA_NS } from './brand.js';

// ids가 없으면 모든 작업. onStep(끝난 수, 전체, 무엇을)
export async function backupZip(ids, onStep) {
  await saveNow();
  const all = await idb.all('projects'), ps = ids ? all.filter(p => ids.includes(p.id)) : all, files = [{ name: 'potato2-backup.json', blob: new Blob([JSON.stringify({ kind: 'potato2-backup', v: 1, at: Date.now(), projects: ps.map(p => ({ id: p.id, name: p.name })) })]) }];
  let done = 0; const seen = new Set();
  for (const p of ps) {
    files.push({ name: `projects/${p.id}.json`, blob: new Blob([JSON.stringify(p)]) });
    for (const k of blobKeys(p)) { if (seen.has(k)) continue; seen.add(k); const b = await idb.get('blobs', k); if (b) files.push({ name: 'blobs/' + encodeURIComponent(k), blob: b }); }
    if (onStep) onStep(++done, ps.length, 'project');
  }
  return { blob: await makeZip(files, (a, n) => onStep && onStep(a, n, 'zip')), count: ps.length };
}

// 백업 ZIP을 먼저 훑어요: 어떤 작업이 들었고, 이미 있는 것은 무엇인지. 결과: { at, projects: [{ p, exists }], entries }
export async function readBackup(file) {
  let es; try { es = await zipList(file); } catch (_) { throw new Error('ZIP 파일을 읽지 못했어요. 포테 스튜디오나 알파(감자 편집기 2)의 백업 파일인지 확인해 주세요.'); }
  const head = es.find(e => e.name === 'potato2-backup.json'), txt = async e => JSON.parse(await (await e.blob()).text());
  const info = head ? await txt(head).catch(() => null) : null;
  if (!info || info.kind !== 'potato2-backup') throw new Error('포테 스튜디오나 알파(감자 편집기 2)의 백업 파일이 아니에요.');
  const have = new Set(await idb.keys('projects')), projects = [];
  for (const e of es.filter(e => /^projects\/[^/]+\.json$/.test(e.name))) { const p = await txt(e).catch(() => null); if (p && p.id && Array.isArray(p.media)) projects.push({ p, exists: have.has(p.id) }); }
  return { at: info.at || 0, projects, entries: new Map(es.filter(e => e.name.startsWith('blobs/')).map(e => [decodeURIComponent(e.name.slice(6)), e])) };
}

// 들여오기. 이미 있는 작업은 how에 따라: copy = 사본으로(새 작업), over = 백업 때 모습으로 덮어쓰기, skip = 그대로 두기
// 그림 파일은 이미 있으면 다시 쓰지 않아요(같은 그림). 덮어쓰기만 백업의 파일로 바꿔요. 결과: { added, copied, replaced, skipped, ids }
export async function restoreBackup(info, how = 'skip', onStep) {
  const keys = new Set(await idb.keys('blobs')), r = { added: 0, copied: 0, replaced: 0, skipped: 0, ids: [] }, day = info.at ? new Date(info.at) : new Date();
  const type = async (k, e) => { const t = k.startsWith('t:') ? 'image/webp' : k.startsWith('font:') ? 'font/ttf' : k.startsWith('vin:') ? 'application/json' : ''; if (t) return t; try { return sniff(new Uint8Array(await (await e.blob()).slice(0, 16).arrayBuffer()), k.startsWith('aud:') ? 'audio/mpeg' : k.startsWith('vid:') || k.startsWith('clip:') ? 'video/mp4' : 'image/png'); } catch (_) { return ''; } };
  let i = 0; const free = guardRefs(info.projects.map(x => x.p));   // 들여오는 동안 저장 공간 정리가 막 넣은 그림 파일을 지우지 않게 (작업이 아직 저장되기 전이에요)
  try {
  for (const { p, exists } of info.projects) {
    if (onStep) onStep(++i, info.projects.length);
    if (exists && how === 'skip') { r.skipped++; continue; }
    const over = exists && how === 'over';
    for (const k of blobKeys(p)) {
      const e = info.entries.get(k); if (!e || (keys.has(k) && !over)) continue;
      await idb.put('blobs', k, await e.blob(await type(k, e))); keys.add(k);
    }
    const q = exists && how === 'copy' ? { ...p, id: uid('p'), name: `${p.name} (백업 ${day.getMonth() + 1}월 ${day.getDate()}일)`, at: Date.now() } : p;
    await idb.put('projects', q.id, q); r.ids.push(q.id);
    const now = new Set(await idb.keys('blobs'));   // 그사이 다른 탭의 정리가 지운 조각이 있으면 한 번 더 넣어요 (이제는 작업이 가리켜서 남아요)
    for (const k of blobKeys(p)) { const e = info.entries.get(k); if (e && !now.has(k)) await idb.put('blobs', k, await e.blob(await type(k, e))); }
    if (over) { r.replaced++; announce(q.id); } else if (q !== p) r.copied++; else r.added++;
  }
  } finally { free(); }
  r.now = state.project.id;
  return r;
}

// 알파(감자 편집기 2) 작업 가져오기: 같은 브라우저(HTML판)에 알파의 저장 공간이 남아 있으면 바로 읽어요.
// 결과는 readBackup과 같은 모양이라 restoreBackup으로 들여와요. 알파 저장 공간이 없으면 null (설치판은 알파와 저장 공간이 따로라 백업 파일로 옮겨요)
export async function readAlphaDb(name = ALPHA_NS) {
  try { if (indexedDB.databases && !(await indexedDB.databases()).some(d => d.name === name)) return null; } catch (_) { /* 목록을 못 보면 열어 봐요 */ }
  const adb = await new Promise(res => {
    const r = indexedDB.open(name);
    r.onupgradeneeded = () => { r.transaction.abort(); };   // 없던 저장 공간을 새로 만들지 않아요
    r.onsuccess = () => res(r.result); r.onerror = () => res(null);
  });
  if (!adb) return null;
  try {
    if (!adb.objectStoreNames.contains('projects') || !adb.objectStoreNames.contains('blobs')) return null;
    const get = (s, f) => new Promise((res, rej) => { const q = f(adb.transaction(s, 'readonly').objectStore(s)); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    const ps = await get('projects', o => o.getAll()), keys = await get('blobs', o => o.getAllKeys());
    const have = new Set(await idb.keys('projects'));
    const projects = ps.filter(p => p && p.id && Array.isArray(p.media)).map(p => ({ p, exists: have.has(p.id) }));
    const entries = new Map(keys.map(k => [k, { blob: () => get('blobs', o => o.get(k)) }]));
    return { at: Date.now(), projects, entries, close: () => adb.close() };
  } catch (e) { adb.close(); throw e; }
}
