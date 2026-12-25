// 같은 그림 알림: 넣으려는 파일이 보관함에 이미 있는지 파일 내용(SHA-256 지문)으로 알아봐요. 이름이 달라도 내용이 같으면 같은 그림이에요.
// 크기(바이트)가 같은 그림하고만 지문을 견줘서, 수천 장을 넣어도 거의 그대로 빨라요. 예전에 넣은 그림은 지문이 없어서,
// 크기가 같은 파일이 들어올 때만 그 그림을 읽어 세고 적어 둬요 (다음부터는 다시 세지 않아요). 묻는 창은 ui/dupes.js
import { state, patchMedia, mediaBlob, shaOf, shaKnown, SHA_MAX } from './store.js';
import { isAvFile, avKind } from './files.js';

const kindOf = f => (isAvFile(f) && !/^image\//.test(f.type || '') ? avKind(f) : 'image');   // 보관함에 들어갈 종류 (library.js의 addFile과 같게)
const POOL = 4;   // 한 번에 같이 세는 파일 수
// files = [File] → Map(파일 → 보관함에 이미 있는 같은 그림). 보관함에 안 보이는 그림(붓질·흰칠로 생긴 것)은 빼요. onStep(끝난 수, 셀 수)
export async function findDupes(files, onStep) {
  const p = state.project, by = new Map(), out = new Map();
  for (const m of p.media || []) if (m && !m.hidden && m.size > 0) { const a = by.get(m.size); if (a) a.push(m); else by.set(m.size, [m]); }
  const todo = files.filter(f => f && f.size > 0 && f.size <= SHA_MAX && by.has(f.size)); if (!todo.length) return out;
  const got = new Map(), had = new Map();   // got = 새로 센 보관함 그림의 지문 (작업에 적어요), had = 세는 중인 것 (같은 그림을 두 번 읽지 않게)
  const shaM = m => {
    const k = shaKnown(m); if (k) return k;
    if (!had.has(m.id)) had.set(m.id, mediaBlob(m.id).then(b => (b && b.size === m.size ? shaOf(b) : '')).catch(() => '').then(s => { if (s) got.set(m.id, { sha: s, shaN: m.size }); return s; }));
    return had.get(m.id);
  };
  const one = async f => {
    const k = kindOf(f), ms = by.get(f.size).filter(m => (m.type || 'image') === k); if (!ms.length) return;
    const s = await shaOf(f); if (!s) return;
    // 내용이 같은 그림이 여러 장이면 이름까지 같은 것을 먼저 짝지어요 (검수 31번: 'char_A_01.png'이 '복사본'과 짝지어져 열 때 세 번째 사본이 생기지 않게)
    let hit = null; for (const m of ms) if (await shaM(m) === s) { if (m.name === f.name) { hit = m; break; } if (!hit) hit = m; }
    if (hit) out.set(f, hit);
  };
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(POOL, todo.length) }, async () => { while (next < todo.length) { const f = todo[next++]; await one(f).catch(() => {}); done++; if (onStep) onStep(done, todo.length); } }));
  if (got.size && state.project === p) patchMedia(got);   // 그사이 다른 작업을 열었으면 적지 않아요 (다음에 다시 세요)
  return out;
}
// 한 번에 넣는 파일끼리 똑같은 것 (검수 31번): files = [File] (넣는 차례) → Map(파일 → 남길 같은 내용의 파일). 크기가 같은 것끼리만 지문을 세요.
// 남길 것은 이름이 가장 짧은 것이에요 ('다.png'과 '다 사본.png'이면 '다.png')
export async function findSelfDupes(files) {
  const by = new Map(), out = new Map();
  for (const f of files) if (f && f.size > 0 && f.size <= SHA_MAX) { const k = f.size + '|' + kindOf(f), a = by.get(k); if (a) a.push(f); else by.set(k, [f]); }
  for (const g of by.values()) {
    if (g.length < 2) continue;
    const same = new Map();
    for (const f of g) { const s = await shaOf(f).catch(() => ''); if (!s) continue; if (same.has(s)) same.get(s).push(f); else same.set(s, [f]); }
    for (const fs of same.values()) { if (fs.length < 2) continue; const keep = fs.reduce((a, f) => (f.name.length < a.name.length ? f : a)); for (const f of fs) if (f !== keep) out.set(f, keep); }
  }
  return out;
}
// R2에서 가져올 것 가운데 보관함에 이미 있는 그림: objects = [{ key, size }], fetch(o) → 그 파일(Blob). 크기가 같은 것만 미리 받아요
// (받은 것은 R2 임시 저장에 남아서, 이어서 가져올 때 다시 받지 않아요). 결과 Map(o → 보관함의 그림)
export async function findDupesR2(objects, fetch) {
  const sizes = new Set((state.project.media || []).filter(m => m && !m.hidden && m.size > 0).map(m => m.size)), out = new Map();
  const cand = objects.filter(o => o && o.size > 0 && sizes.has(o.size)); if (!cand.length) return out;
  for (let at = 0; at < cand.length; at += 24) {   // 스물네 장씩 받아 견주고 놓아줘요 (같은 크기 그림이 수백 장이어도 받은 그림이 메모리에 쌓이지 않게)
    const part = cand.slice(at, at + 24), files = new Map(); let next = 0;
    const one = async o => { try { const b = await fetch(o); if (b && b.size) files.set(new File([b], String(o.key).split('/').pop() || '그림', { type: /^image\//.test(b.type || '') ? b.type : 'image/png' }), o); } catch (_) { /* 못 받은 것은 가져올 때 다시 해요 */ } };
    await Promise.all(Array.from({ length: Math.min(POOL, part.length) }, async () => { while (next < part.length) await one(part[next++]); }));
    for (const [f, m] of await findDupes([...files.keys()])) out.set(files.get(f), m);
  }
  return out;
}
