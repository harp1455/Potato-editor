// 명령: 모든 기능은 여기에 이름을 올려요. 메뉴·우클릭·명령 찾기·단축키가 전부 이 목록에서 만들어져서
// '메뉴에 없어서 못 찾는 기능'이 생기지 않아요.
import { settings } from './settings.js';

const list = new Map();

export function addCmd(c) {
  // c = { id, title, menu: '파일' | null, group, keys: 'Ctrl+O', run, enabled?, checked?, hint?, room?: 'image' | 'cut' | 'video', of?: 다른 키로 이어 주는 원래 명령 id }
  list.set(c.id, c);
  return c;
}
export const cmds = () => [...list.values()];
export const cmd = id => list.get(id);
export const keysOf = id => { const k = settings.get('keys')[id]; return k === undefined ? (list.get(id) || {}).keys || '' : k; };
export const canRun = c => !c.enabled || !!c.enabled();
// 명령이 어느 작업실 것인지: c.room이 있으면 그것, 없으면 id 앞부분(tool.·layer.·sel. → 이미지, video. → 영상, cut. → 컷)
const OWN = { tool: 'image', layer: 'image', sel: 'image', video: 'video', cut: 'cut' };
export const roomOf = c => c.room || OWN[c.id.split('.')[0]] || null;
// 이름 없이 숨은 명령은 원래 명령의 '다른 키'예요 (Ctrl+Y = 다시 하기). 단축키 창은 원래 명령 줄에 함께 보여 줘요
const ALIAS = { 'edit.redoY': 'edit.redo', 'sel.eraseKey': 'sel.erase', 'canvas.nextTab': 'canvas.next', 'canvas.prevTab': 'canvas.prev', 'canvas.nextPg': 'canvas.next', 'canvas.prevPg': 'canvas.prev', 'file.openNew': 'file.open' };
export const aliasOf = c => (c && (c.of || ALIAS[c.id])) || null;
export const nameOf = c => { if (!c) return ''; if (c.title) return c.title; const p = list.get(aliasOf(c)); return p ? p.title : c.id; };
// 이 키를 함께 쓰면 부딪치는 명령: 같은 작업실 것끼리, 또는 어느 한쪽이 모든 작업실에서 듣는 명령일 때 (서로 다른 작업실 전용이면 같은 키여도 괜찮아요)
export const clashOf = (id, k) => { const r = roomOf(list.get(id) || { id }); return k ? cmds().filter(o => o.id !== id && keysOf(o.id) === k && (!r || !roomOf(o) || roomOf(o) === r)) : []; };

// 설치판(감자 편집기 2 앱)인지. HTML판은 브라우저 안에서 돌아서, 브라우저가 먼저 가져가는 키가 있어요
export const isApp = () => typeof window !== 'undefined' && !!window.__TAURI__;
// 크롬·엣지가 먼저 가져가서 페이지까지 오지 않는 키: 탭·창 닫기(Ctrl+Shift+W는 창 전체!), 새 탭·창, 닫은 탭 열기, 탭 넘기기, 끝내기
const RESERVED = /^(Ctrl\+(Shift\+)?(W|N|T|Q|Tab|F4|PageUp|PageDown)|Alt\+F4)$/;
export const browserTakes = k => !!k && !isApp() && RESERVED.test(k);

export function run(id, arg) {
  const c = list.get(id);
  if (!c || !canRun(c)) return false;
  try { const r = c.run(arg); if (r && r.catch) r.catch(reportErr); } catch (e) { reportErr(e); }
  return true;
}

let onErr = e => console.error(e);
export const setErrHandler = f => { onErr = f; };
function reportErr(e) { onErr(e); }

// 글쇠 하나의 이름 (Ctrl·Shift 없이): 'V', '[', 'Enter', 'ArrowLeft'.
// 한글 자판으로 둔 채 누르면 e.key가 'ㅍ'(자모)나 'Process'로 와요. 그때는 자판의 자리(e.code)로 읽어서 V·B·[ 같은 단축키가 그대로 들어요.
// Shift와 함께 누른 기호도 자리로 읽어요 (Ctrl+Shift+[가 '{'로 바뀌지 않게)
const CODE = { BracketLeft: '[', BracketRight: ']', Backslash: '\\', IntlBackslash: '\\', IntlYen: '\\', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`', NumpadEnter: 'Enter', NumpadAdd: '+', NumpadSubtract: '-' };
const NAMED = /^(Arrow(Left|Right|Up|Down)|Enter|Escape|Backspace|Delete|Tab|Home|End|PageUp|PageDown|Insert|F\d{1,2})$/;
const IGNORE = /^(Control|Shift|Alt|Meta|AltGraph|OS|Fn|CapsLock|NumLock|ScrollLock|HangulMode|HanjaMode|KanaMode|Hangul|Hanja|KanjiMode|Lang\d|(Control|Shift|Alt|Meta|OS)(Left|Right))$/;
export function baseKey(e) {
  const k = e.key || '', c = e.code || '';
  if (IGNORE.test(k) || IGNORE.test(c)) return '';
  if (c === 'Space') return 'Space';
  if (/^Digit\d$/.test(c)) return c.slice(5);   // 숫자는 Shift·Alt와 함께여도 숫자로 (Alt+1)
  if (e.shiftKey && CODE[c] && k.length === 1) return CODE[c];
  if (k.length === 1 && k > ' ' && k <= '~') return k.toUpperCase();   // 보통 영문 자판
  if (k.length > 1 && !/^(Process|Unidentified|Dead)$/.test(k)) return k;   // Enter, ArrowLeft, F2 같은 이름 있는 글쇠
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);   // 한글 자판: ㅍ → V
  if (/^Numpad\d$/.test(c)) return c.slice(6);
  return CODE[c] || (NAMED.test(c) ? c : k.length === 1 ? k.toUpperCase() : '');
}
// 키 이름을 한 가지 모양으로: 'Ctrl+Shift+Z'
export function keyName(e) {
  const k = baseKey(e); if (!k) return '';
  return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + k;
}

export function handleKey(e) {
  const t = e.target;
  // 글자를 적는 칸에서만 단축키를 쉬어요. 슬라이더·체크 상자·고르는 칸을 만진 뒤에도 단축키는 그대로 들어요
  const typing = t && (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !/^(range|checkbox|radio|color|button|file)$/.test(t.type)));
  if (typing && (e.isComposing || e.keyCode === 229)) return false;   // 글자 칸에서 한글을 조합하는 중이면 어떤 키도 가로채지 않아요
  const name = keyName(e);
  if (!name) return false;
  if (typing && !/^Ctrl\+|^F\d/.test(name)) return false;
  if (typing && /^Ctrl\+(Z|Y|A|C|V|X|Shift\+Z)$/.test(name)) return false;
  const room = settings.get('room');
  // 같은 키가 여러 명령에 있으면 지금 작업실 전용 명령이 먼저예요 (컷 작업실의 Ctrl+E는 페이지 내보내기)
  for (const pass of [1, 2]) for (const c of list.values()) {
    const r = roomOf(c); if (r && r !== room) continue;   // 작업실 전용 단축키는 그 작업실에서만
    if ((pass === 1) !== !!r) continue;
    if (keysOf(c.id) === name && canRun(c)) { e.preventDefault(); run(c.id); return true; }
  }
  return false;
}
