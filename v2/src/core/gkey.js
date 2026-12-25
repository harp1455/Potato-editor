// 제미나이 API 키 보관.
// - 설치판에서는 이 PC의 보안 저장소(윈도우 자격 증명 관리자·맥 키체인)에 두고, 설정(apiKey)에는 남기지 않아요. R2 키와 같은 금고(r2_secret_*)를 이름 'gemini-key'로 써요.
// - 보안 저장소가 없거나(HTML판·리눅스) 안 되면 예전처럼 설정에 둬요. 키 칸 아래에 그 사실을 알려요.
// - HTML판은 '이 브라우저에 저장'(설정)과 '이 창에만 기억'(메모리, 창을 닫거나 새로 고치면 잊어요) 가운데 골라요 (설정 keyKeep: 'save' | 'tab').
//   파일로 연 다른 HTML 파일도 같은 브라우저 저장 공간을 읽을 수 있어서, 그 사실을 키 칸 아래에 솔직하게 적어요.
// - 금고에 넣지 못했거나 키를 지울 때는 금고의 옛 키도 지워요 (다시 켤 때 지운 키가 되살아나지 않게). 못 지우면 표시(geminiKeyDrop)해 두고 다음에 켤 때 금고 값을 쓰지 않아요.
// - 예전 판이 설정에 둔 키는 금고에 넣고 다시 읽어 같을 때만 설정에서 지워요 (못 넣으면 그대로 둬요: 키를 잃지 않게).
// - 처음 한 번 읽은 키는 메모리에 두고 써요 (요청마다 금고를 열지 않게). 키는 기록·백업·오류 기록·내보내는 설정 어디에도 쓰지 않아요.
import { settings } from './settings.js';

const ID = 'gemini-key', DROP = 'geminiKeyDrop';
let mem = '', where = '', why = '', loading = null;   // where: 'os' 금고 | 'plain' 설정 | 'tab' 이 창에만 (HTML판에서 고름). why: 설정에 둔 까닭 'web' HTML판 | 'none' 이 PC에 금고 없음 | 'store' 금고에 넣기 실패 | 'read' 금고를 열지 못함
const invoke = () => { const T = typeof window !== 'undefined' ? window.__TAURI__ : null; return T && T.core && T.core.invoke ? T.core.invoke : null; };
const plain = () => String(settings.get('apiKey') || '').trim();
const tabOnly = () => !invoke() && settings.get('keyKeep') === 'tab';   // HTML판에서 '이 창에만 기억'을 골랐는지
const whyOf = e => (/none/.test(String((e && e.message) || e || '')) ? 'none' : 'store');   // 리눅스판은 'none', 그 밖의 금고 오류는 'store'
// 금고에 넣고 다시 읽어서 같은지까지 봐요
async function put(call, v) { await call('r2_secret_set', { id: ID, value: v }); if ((await call('r2_secret_get', { id: ID })) !== v) throw new Error('store'); }
// 금고의 키를 지워요. 못 지우면 표시해 두고, 다음에 켤 때 금고에 남은 값을 쓰지 않고 한 번 더 지워 봐요
async function forget(call) { try { await call('r2_secret_del', { id: ID }); if (settings.get(DROP)) settings.set(DROP, false); } catch (_) { settings.set(DROP, true); } }

// 지금 쓸 키 (없으면 ''). 금고를 쓰는 중이어도 설정에 새로 적힌 키가 있으면 그것을 먼저 써요 (아래 settings.on이 곧 금고로 옮겨요)
export const geminiKey = () => plain() || (where === 'os' || where === 'tab' ? mem : '');
export const hasKey = () => !!geminiKey();
// 키 칸 아래에 보여 줄 것: { where: 'os'|'plain', why }
export const keyPlace = () => (invoke() ? { where, why } : { where: tabOnly() ? 'tab' : 'plain', why: 'web' });
// HTML판에서 키를 어디에 둘지 ('save' 이 브라우저에 저장 | 'tab' 이 창에만 기억). 설치판은 늘 보안 저장소라 고르지 않아요
export const keepMode = () => (settings.get('keyKeep') === 'tab' ? 'tab' : 'save');
export function setKeep(mode) { if (!invoke()) settings.set('keyKeep', mode === 'tab' ? 'tab' : 'save'); }   // 키를 옮기는 일은 아래 settings.on이 해요
// 고른 방식대로 지금 키를 옮겨요. 설정 칸 keyKeep이 바뀔 때마다 (키 칸의 고르기, 백업·한 벌 더에서 되살린 설정) 불러요
function keep(mode) {
  const k = geminiKey(); why = 'web';
  if (mode === 'tab') { mem = k; where = 'tab'; if (plain()) settings.set('apiKey', ''); }   // 브라우저에 저장해 둔 키는 지우고 이 창에만
  else { where = 'plain'; mem = ''; if (k && k !== plain()) settings.set('apiKey', k); }
}
// 앱을 켤 때 한 번 (요청 전에도 기다려요). 여러 번 불러도 한 번만 읽어요
export function loadKey() {
  return loading || (loading = (async () => {
    const call = invoke(); if (!call) { why = 'web'; if (tabOnly()) { where = 'tab'; if (plain()) { mem = plain(); settings.set('apiKey', ''); } } else where = 'plain'; return; }
    try {
      const s = await call('r2_secret_get', { id: ID }), old = plain();
      if (old) { if (s !== old) await put(call, old); mem = old; where = 'os'; why = ''; settings.set('apiKey', ''); if (settings.get(DROP)) settings.set(DROP, false); return; }   // 예전 판의 키를 금고로 옮겨요
      let k = String(s || '').trim(); if (settings.get(DROP)) { if (k) await forget(call); else settings.set(DROP, false); k = ''; }   // 지운 키가 금고에 남아 있으면 쓰지 않고 다시 지워요
      mem = k; where = 'os'; why = '';
    } catch (e) { where = 'plain'; why = whyOf(e) === 'none' ? 'none' : plain() ? 'store' : 'read'; mem = ''; }   // 금고가 안 되면 예전처럼 설정에 둔 키를 그대로 써요. 설정에 키가 없으면 금고를 열지 못한 것('read')
  })());
}
// 키 칸에서 바꿀 때. 돌려주는 것: 'os' | 'plain' | 'tab'
export async function setKey(v) {
  v = String(v || '').trim(); await loadKey();
  const call = invoke();
  if (!call && tabOnly()) { mem = v; where = 'tab'; if (plain()) settings.set('apiKey', ''); return 'tab'; }   // HTML판 '이 창에만 기억': 어디에도 적지 않아요
  if (call && where === 'os') {
    try { if (v) await put(call, v); else await call('r2_secret_del', { id: ID }); mem = v; if (plain()) settings.set('apiKey', ''); if (settings.get(DROP)) settings.set(DROP, false); return 'os'; }
    catch (e) { where = 'plain'; why = whyOf(e); mem = ''; await forget(call); }   // 금고가 안 되면 키를 잃지 않게 설정에 두고, 금고에 남은 옛 키는 지워요
  } else if (call && !v) await forget(call);   // 키를 지울 때는 지금 어디에 두었든 금고도 비워요
  settings.set('apiKey', v); return 'plain';
}
// 다른 곳(예전 코드·시험)이 설정에 키를 적으면, 금고를 쓰는 중일 때 금고로, '이 창에만 기억'일 때 메모리로 옮겨요
settings.on((k, v) => {
  if (k === 'keyKeep' && !invoke()) keep(v === 'tab' ? 'tab' : 'save');   // 되살린 설정이 '이 창에만 기억'을 가져와도 안내 글과 실제가 같게 (검수 17)
  if (k === 'apiKey' && (where === 'os' || where === 'tab') && String(v || '').trim()) setKey(v).catch(() => {});
});
// 키처럼 보이는 글자를 가려요 (오류 기록·알림에 섞여 들어가지 않게). 구글 키는 'AIza'로 시작해요
export const maskKey = s => { let t = String(s ?? ''); const k = geminiKey(); if (k && k.length >= 8) t = t.split(k).join('(API 키 가림)'); return t.replace(/AIza[0-9A-Za-z_-]{20,}/g, '(API 키 가림)'); };
// 키 칸 아래에 쓸 말 (어디에 두었는지, 무엇을 조심할지). '이 PC'와 '이 컴퓨터'를 섞지 않고 '이 컴퓨터'로 써요
export function keyNote() {
  const p = keyPlace();
  if (p.where === 'os') return '키는 이 컴퓨터의 보안 저장소(윈도우 자격 증명 관리자·맥 키체인)에 넣어 두었어요. 설정·백업·오류 기록에는 남지 않고, 구글 제미나이 서버로만 보내요.';
  // 설정 칸이 꽉 차서 키를 못 적었으면: 한 벌 더에는 키를 적지 않아서(core/setkeep.js) 다시 열면 키가 없어요. 그 사실을 먼저 알려요 (검수 55)
  if (p.where === 'plain' && plain() && settings.unsaved('apiKey')) return '설정 칸이 꽉 차서 키를 저장하지 못했어요. 지금은 쓸 수 있지만, 다시 열면 키를 잊어서 다시 넣어야 해요. 설정 > 백업의 \'설정 칸 보기\'에서 칸을 비우면 키도 제자리에 저장해요.';
  if (p.where === 'tab') return '키는 이 창에만 기억하고 어디에도 저장하지 않아요. 창을 닫거나 새로 고치면 잊어서, 다음에 쓸 때 다시 넣어야 해요. 구글 제미나이 서버로만 보내요. 보관함 그림은 그래도 이 브라우저 안에 저장돼서, 이 컴퓨터에서 파일로 연 다른 HTML 파일이 읽을 수 있어요. 그림까지 지키려면 설치판을 권해요.';
  if (p.why === 'web') return '키는 이 브라우저(크롬 등) 안에 저장되고, 구글 제미나이 서버로만 보내요. 백업과 오류 기록에는 들어가지 않아요. 다만 이 컴퓨터에서 파일로 연 다른 HTML 파일도 이 브라우저에 저장된 키와 보관함 그림을 읽을 수 있어요. 여러 사람이 쓰는 컴퓨터이거나 받은 HTML 파일을 열 때가 있다면 \'이 창에만 기억\'을 고르거나 설치판을 써 주세요.';
  if (p.why === 'none') return '이 컴퓨터에는 앱이 쓸 수 있는 보안 저장소가 없어서, 키를 예전처럼 앱 설정에 저장해요. 구글 제미나이 서버로만 보내고, 백업과 오류 기록에는 들어가지 않아요.';
  if (p.why === 'store') return '보안 저장소에 키를 넣지 못해서, 이번에는 예전처럼 앱 설정에 저장했어요. 앱을 다시 켜면 한 번 더 옮겨 봐요. 구글 제미나이 서버로만 보내요.';
  if (p.why === 'read') return '이 컴퓨터의 보안 저장소를 열지 못했어요. 키를 넣어 두었다면 앱을 다시 켜 보세요. 여기에 키를 넣으면 이번에는 예전처럼 앱 설정에 저장해요. 구글 제미나이 서버로만 보내요.';
  return '키를 읽는 중이에요.';
}
