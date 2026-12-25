// 설정 한 벌 더, 닫기 전에 다 적기 (검수 55·122)
//   - 설정(localStorage)을 저장 공간(IndexedDB)에도 한 벌 적어 둬요. 켤 때 그 한 벌이 설정보다 새것이면 그것으로 되살려요.
//     설치판을 닫을 때 막 바꾼 설정이 디스크에 덜 써졌거나, 설정 칸이 꽉 차서 못 적은 경우에 마지막 설정이 예전으로 돌아가지 않게 해요.
//   - 설치판은 창을 닫으려 하면 src-tauri/src/lib.rs가 닫기를 잠깐 멈추고 알려 줘요. 설정·기록·작업 저장을 다 끝낸 뒤에 닫혀요
//     (오래 걸려도 몇 초 안에는 닫혀요. 한 번 더 누르면 바로 닫혀요).
import { settings } from './settings.js';
import { idb, saveNow, state } from './store.js';

const MIRROR = 'settings:mirror';
// 비밀(HTML판 제미나이 키 등)은 한 벌 더 적지 않아요: 키를 지운 바로 뒤 창이 갑자기 끝나도 지운 키가 저장 공간에 남지 않게. 예전 판이 적어 둔 한 벌에서도 읽지 않아요
const secret = k => /secret|token|password|apikey/i.test(k);
const noSecret = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !secret(k)));
const wait = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);

// 닫기 전에 끝나야 하는 저장 (내 흰칠 모델 기록 등). 받은 Promise를 그대로 돌려줘요
const pend = new Set();
export function track(p) { const q = Promise.resolve(p).catch(() => {}); pend.add(q); q.finally(() => pend.delete(q)); return p; }

// 켤 때 한 번 (이 파일을 읽자마자 시작해요): 한 벌 더 적어 둔 것이 켤 때의 설정 칸보다 새것이면 그것으로 → 되살린 칸 이름들.
// 설정 칸에 적은 때(__at)가 없는 것(예전 판이 적은 설정)은 그대로 믿어요. 설정 칸이 아예 없으면 한 벌 더 적어 둔 것으로 채워요.
// 바뀐 칸은 settings.on으로 알려서 화면(테마 등)이 따라가요. 다 되살린 뒤에야 한 벌 더 적기를 시작해요
export const restored = (async () => {
  let m = null; try { m = await wait(idb.get('blobs', MIRROR), 1500); } catch (_) { return []; }
  if (!m || !m.data || typeof m.data !== 'object') return [];
  const local = settings.diskAt();
  if (!(local === -1 || (local > 0 && (+m.at || 0) > local))) return [];
  return settings.adopt(noSecret(m.data));
})().catch(() => []).finally(() => settings.mirrorTo(o => idb.put('blobs', MIRROR, { at: +o.__at || 0, data: noSecret(o) })));
export const restoreSettings = () => restored;

// 닫기 전에: 설정을 두 곳에 다 적고, 기록 저장과 작업 저장이 끝날 때까지 기다려요 (오래 걸려도 ms까지만)
export async function beforeClose(ms = 3500) {
  const t0 = Date.now();
  const all = [settings.flush(), ...pend];
  if (state && state.project && !state.saved) all.push(saveNow().catch(() => false));
  await wait(Promise.allSettled(all), ms);
  await wait(settings.flush(), Math.max(300, ms - (Date.now() - t0)));   // 저장하는 사이에 바뀐 설정까지
}

// 설치판: 닫기 전에 lib.rs가 'pote-before-close'를 보내요. 다 적은 뒤 'close_ready'로 닫아요.
// 듣기를 붙인 다음에야 'close_guard'로 '닫기 전에 알려 주세요'라고 해요 (못 붙였으면 예전처럼 바로 닫혀요). onClosing = 저장하는 동안 보여 줄 것 (main.js의 알림)
export function guardClose(onClosing) {
  const T = typeof window !== 'undefined' ? window.__TAURI__ : null;
  if (!T || !T.event || !T.event.listen || !T.core || !T.core.invoke) return;
  let going = false;
  T.event.listen('pote-before-close', async () => {
    if (going) return; going = true;
    try { if (onClosing) onClosing(); } catch (_) { /* 못 보여도 닫아요 */ }
    try { await beforeClose(); } finally { T.core.invoke('close_ready').catch(() => {}); }
  }).then(() => T.core.invoke('close_guard')).catch(() => { /* 예전 앱 껍데기: 바로 닫혀요 */ });
}
