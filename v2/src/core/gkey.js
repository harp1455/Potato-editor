// 제미나이 API 키 보관.
// - 설치판에서는 이 PC의 보안 저장소(윈도우 자격 증명 관리자·맥 키체인)에 두고, 설정(apiKey)에는 남기지 않아요. R2 키와 같은 금고(r2_secret_*)를 이름 'gemini-key'로 써요.
// - 보안 저장소가 없거나(HTML판·리눅스) 안 되면 예전처럼 설정에 둬요. 키 칸 아래에 그 사실을 알려요.
// - 예전 판이 설정에 둔 키는 금고에 넣고 다시 읽어 같을 때만 설정에서 지워요 (못 넣으면 그대로 둬요: 키를 잃지 않게).
// - 처음 한 번 읽은 키는 메모리에 두고 써요 (요청마다 금고를 열지 않게). 키는 기록·백업·오류 기록·내보내는 설정 어디에도 쓰지 않아요.
import { settings } from './settings.js';

const ID = 'gemini-key';
let mem = '', where = '', why = '', loading = null;   // where: 'os' 금고 | 'plain' 설정. why: 설정에 둔 까닭 'web' HTML판 | 'none' 이 PC에 금고 없음 | 'store' 금고에 넣기 실패 | 'read' 금고를 열지 못함
const invoke = () => { const T = typeof window !== 'undefined' ? window.__TAURI__ : null; return T && T.core && T.core.invoke ? T.core.invoke : null; };
const plain = () => String(settings.get('apiKey') || '').trim();
const whyOf = e => (/none/.test(String((e && e.message) || e || '')) ? 'none' : 'store');   // 리눅스판은 'none', 그 밖의 금고 오류는 'store'
// 금고에 넣고 다시 읽어서 같은지까지 봐요
async function put(call, v) { await call('r2_secret_set', { id: ID, value: v }); if ((await call('r2_secret_get', { id: ID })) !== v) throw new Error('store'); }

// 지금 쓸 키 (없으면 ''). 금고를 쓰는 중이어도 설정에 새로 적힌 키가 있으면 그것을 먼저 써요 (아래 settings.on이 곧 금고로 옮겨요)
export const geminiKey = () => plain() || (where === 'os' ? mem : '');
export const hasKey = () => !!geminiKey();
// 키 칸 아래에 보여 줄 것: { where: 'os'|'plain', why }
export const keyPlace = () => ({ where: where || (invoke() ? '' : 'plain'), why: why || (invoke() ? '' : 'web') });
// 앱을 켤 때 한 번 (요청 전에도 기다려요). 여러 번 불러도 한 번만 읽어요
export function loadKey() {
  return loading || (loading = (async () => {
    const call = invoke(); if (!call) { where = 'plain'; why = 'web'; return; }
    try {
      const s = await call('r2_secret_get', { id: ID }), old = plain();
      if (old) { if (s !== old) await put(call, old); mem = old; where = 'os'; why = ''; settings.set('apiKey', ''); return; }   // 예전 판의 키를 금고로 옮겨요
      mem = String(s || '').trim(); where = 'os'; why = '';
    } catch (e) { where = 'plain'; why = whyOf(e) === 'none' ? 'none' : plain() ? 'store' : 'read'; mem = ''; }   // 금고가 안 되면 예전처럼 설정에 둔 키를 그대로 써요. 설정에 키가 없으면 금고를 열지 못한 것('read')
  })());
}
// 키 칸에서 바꿀 때. 돌려주는 것: 'os' | 'plain'
export async function setKey(v) {
  v = String(v || '').trim(); await loadKey();
  const call = invoke();
  if (call && where === 'os') {
    try { if (v) await put(call, v); else await call('r2_secret_del', { id: ID }); mem = v; if (plain()) settings.set('apiKey', ''); return 'os'; }
    catch (e) { where = 'plain'; why = whyOf(e); mem = ''; }   // 금고가 안 되면 키를 잃지 않게 설정에 둬요
  }
  settings.set('apiKey', v); return 'plain';
}
// 다른 곳(예전 코드·시험)이 설정에 키를 적으면, 금고를 쓰는 중일 때 금고로 옮겨요
settings.on((k, v) => { if (k === 'apiKey' && where === 'os' && String(v || '').trim()) setKey(v).catch(() => {}); });
// 키처럼 보이는 글자를 가려요 (오류 기록·알림에 섞여 들어가지 않게). 구글 키는 'AIza'로 시작해요
export const maskKey = s => { let t = String(s ?? ''); const k = geminiKey(); if (k && k.length >= 8) t = t.split(k).join('(API 키 가림)'); return t.replace(/AIza[0-9A-Za-z_-]{20,}/g, '(API 키 가림)'); };
// 키 칸 아래에 쓸 말 (어디에 두었는지)
export function keyNote() {
  const p = keyPlace();
  if (p.where === 'os') return '키는 이 PC의 보안 저장소(윈도우 자격 증명 관리자·맥 키체인)에 넣어 두었어요. 설정·백업·오류 기록에는 남지 않고, 구글 제미나이 서버로만 보내요.';
  if (p.why === 'web') return '키는 이 브라우저의 저장 공간에 저장되고, 구글 제미나이 서버로만 보내요. HTML판에는 보안 저장소가 없어서 예전과 같은 곳에 둬요. 백업과 오류 기록에는 들어가지 않아요.';
  if (p.why === 'none') return '이 PC에는 앱이 쓸 수 있는 보안 저장소가 없어서, 키를 예전처럼 앱 설정에 저장해요. 구글 제미나이 서버로만 보내고, 백업과 오류 기록에는 들어가지 않아요.';
  if (p.why === 'store') return '보안 저장소에 키를 넣지 못해서, 이번에는 예전처럼 앱 설정에 저장했어요. 앱을 다시 켜면 한 번 더 옮겨 봐요. 구글 제미나이 서버로만 보내요.';
  if (p.why === 'read') return '이 PC의 보안 저장소를 열지 못했어요. 키를 넣어 두었다면 앱을 다시 켜 보세요. 여기에 키를 넣으면 이번에는 예전처럼 앱 설정에 저장해요. 구글 제미나이 서버로만 보내요.';
  return '키를 읽는 중이에요.';
}
