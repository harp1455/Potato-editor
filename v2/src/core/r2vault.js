// R2 연결 목록과 키 보관.
// - 연결 정보(이름·Account ID·버킷·주소·공개 주소)는 설정에 남아요. 키는 여기에 넣지 않아요.
// - 키(Access Key ID·Secret)는 설치판에서는 이 PC의 보안 저장소(윈도우 자격 증명 관리자·맥 키체인)에만 둬요.
//   HTML판(브라우저)에는 안전한 곳이 없어서, 창을 닫을 때까지만 기억해요 (다시 열면 한 번 더 적어요).
// - 그래서 키는 작업 파일·백업·오류 기록·설정 어디에도 들어가지 않아요.
import { settings } from './settings.js';
import { uid } from './store.js';
import { r2Client } from './r2.js';

const KEY = 'r2';
const read = () => { const v = settings.get(KEY) || {}; return { list: Array.isArray(v.list) ? v.list : [], cur: v.cur || '' }; };
const FIELDS = ['id', 'name', 'account', 'bucket', 'endpoint', 'publicUrl'];
const clean = p => Object.fromEntries(FIELDS.map(k => [k, String(p[k] || '').trim()]));   // 그 밖의 값(키 등)이 섞여 들어와도 설정에는 못 가요

export const profiles = () => read().list;
export const profileById = id => read().list.find(p => p.id === id) || null;
export const currentProfile = () => { const r = read(); return r.list.find(p => p.id === r.cur) || r.list[0] || null; };
export function setCurrent(id) { const r = read(); if (r.list.some(p => p.id === id)) settings.set(KEY, { ...r, cur: id }); }
export function saveProfile(p) {
  const r = read(), x = clean({ ...p, id: p.id || uid('r2') });
  settings.set(KEY, { list: r.list.some(o => o.id === x.id) ? r.list.map(o => (o.id === x.id ? x : o)) : [...r.list, x], cur: r.cur || x.id });
  return x;
}
export async function removeProfile(id) {
  const r = read(), list = r.list.filter(p => p.id !== id);
  settings.set(KEY, { list, cur: r.cur === id ? (list[0] || {}).id || '' : r.cur });
  await dropSecret(id);
}

// ---- 키 ----
const session = new Map();   // 이번에 열어 둔 동안만 (HTML판, 또는 보안 저장소가 안 될 때)
const invoke = () => { const T = typeof window !== 'undefined' ? window.__TAURI__ : null; return T && T.core && T.core.invoke ? T.core.invoke : null; };
export const hasVault = () => !!invoke();
// 결과: 'os'(보안 저장소에 넣음) | 'session'(이번에만 기억)
export async function setSecret(id, ak, sk) {
  const v = { ak: String(ak || '').trim(), sk: String(sk || '').trim() };
  const call = invoke();
  if (call) { try { await call('r2_secret_set', { id, value: JSON.stringify(v) }); session.delete(id); return 'os'; } catch (_) { /* 보안 저장소가 안 되면 이번에만 기억해요 */ } }
  session.set(id, v); return 'session';
}
export async function getSecret(id) {
  if (session.has(id)) return session.get(id);
  const call = invoke(); if (!call) return null;
  try { const s = await call('r2_secret_get', { id }); if (!s) return null; const v = JSON.parse(s); return v && v.ak && v.sk ? { ak: v.ak, sk: v.sk } : null; } catch (_) { return null; }
}
export async function dropSecret(id) { session.delete(id); const call = invoke(); if (call) { try { await call('r2_secret_del', { id }); } catch (_) { /* 이미 없어요 */ } } }
// 그 연결로 R2와 이야기할 것. 키가 없으면 R2Error('nosecret')
export async function clientOf(id) {
  const p = profileById(id); if (!p) throw new Error('R2 연결이 없어요. 연결 설정에서 먼저 만들어 주세요.');
  return r2Client(p, await getSecret(id));
}
