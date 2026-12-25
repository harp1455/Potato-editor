// R2에서 받은 것을 이 PC에 잠깐 두는 곳 (작은 미리보기와 원본). 같은 그림을 또 받지 않게 해요.
// 작업 저장 공간과는 다른 곳(브라우저 저장소 'pote-r2cache')이라, 지워도 작업·보관함은 그대로예요.
// 열쇠 = 종류|연결|버킷|경로|ETag: R2에서 그림이 바뀌면(ETag가 달라지면) 옛것은 안 쓰이고, 오래 안 쓴 것부터 밀려 나가요.
import { settings } from './settings.js';
import { NS } from './brand.js';

const DB = NS + '-r2cache', ST = 'o';
let dbp = null;
const open = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => { const s = r.result.createObjectStore(ST, { keyPath: 'k' }); s.createIndex('at', 'at'); };
  r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; r.result.onversionchange = () => { r.result.close(); dbp = null; }; res(r.result); };
  r.onerror = () => { dbp = null; rej(r.error); };
}));
async function tx(mode, f) {
  const d = await open(), t = d.transaction(ST, mode);
  return new Promise((res, rej) => { const q = f(t.objectStore(ST)); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error || new Error('임시 저장 공간이 모자라요')); });
}
export const cacheKey = (kind, pf, bucket, key, etag) => [kind, pf, bucket, key, etag || ''].join('|');
export const limitMB = () => Math.max(64, +settings.get('r2CacheMB') || 1024);
export const limitBytes = () => limitMB() * 1e6;   // 앱의 크기 글(mbText)과 같은 셈 (1MB = 1,000,000바이트): 꽉 차도 한도를 넘은 듯 보이지 않게 (검수 98번)
let sinceTrim = 0;
export async function cacheGet(k) {
  try { const v = await tx('readonly', s => s.get(k)); if (!v) return null; tx('readwrite', s => s.put({ ...v, at: Date.now() })).catch(() => {}); return v.blob; } catch (_) { return null; }
}
export async function cachePut(k, blob) {
  try { await tx('readwrite', s => s.put({ k, blob, size: blob.size, at: Date.now() })); sinceTrim += blob.size; if (sinceTrim > 32e6) { sinceTrim = 0; cacheTrim().catch(() => {}); } } catch (_) { /* 못 넣어도 다음에 또 받으면 돼요 */ }
}
export async function cacheUsage() {
  try { const all = await tx('readonly', s => s.getAll()); return { n: all.length, bytes: all.reduce((a, x) => a + (x.size || 0), 0) }; } catch (_) { return { n: 0, bytes: 0 }; }
}
// 정해 둔 크기를 넘으면 오래 안 쓴 것부터 지워요
export async function cacheTrim(limit = limitBytes()) {
  const all = await tx('readonly', s => s.getAll()); let total = all.reduce((a, x) => a + (x.size || 0), 0), n = 0;
  if (total <= limit) return 0;
  all.sort((a, b) => a.at - b.at);
  for (const x of all) { if (total <= limit * 0.9) break; await tx('readwrite', s => s.delete(x.k)); total -= x.size || 0; n++; }
  return n;
}
export async function cacheClear() { try { await tx('readwrite', s => s.clear()); } catch (_) { /* 건너뜀 */ } }
