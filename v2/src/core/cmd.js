// 명령: 모든 기능은 여기에 이름을 올려요. 메뉴·우클릭·명령 찾기·단축키가 전부 이 목록에서 만들어져서
// '메뉴에 없어서 못 찾는 기능'이 생기지 않아요.
import { settings } from './settings.js';

const list = new Map();

// ---- 포테 스튜디오: 뺀 기능과 실험실 ----
// 정식판에서 뺀 명령(알파 전용): 등록하지 않아요. 메뉴·명령 찾기·단축키 어디에도 없어요
const DROP = new Set([
  'char.train', 'char.trainList', 'char.trainExport', 'ai.czLearn', 'ai.czCompare', 'ai.rigBench', 'ai.rigPackIn',   // Training Studio, 흰칠 모델 가르치기, 내 리깅 모델
  'view.rooms', 'view.single', 'view.resetLayout', 'view.foldBottom', 'help.plan',   // '한 화면에 모두', 패널 옮기기, 알파 안내
]);
export const dropped = id => DROP.has(id);   // 뺀 기능의 안내·단추도 함께 감춰요 (목록에서 빼면 안내까지 같이 돌아와요)
// 실험실: 설정 › 실험실에서 켜야 보이고 들어요. 꺼 두면 화면 어디에도 없어요
export const LAB = [
  { id: 'omni', title: 'AI 영상 만들기 (제미나이 Omni)', about: '그림 한 장과 글로 몇 초짜리 영상을 만들어요. 유료 키가 필요해요.', ids: ['ai.video', 'video.aiVideo', 'video.aiBridge'] },
  { id: 'dub', title: 'AI 더빙 (제미나이)', about: '대사를 목소리로 읽어 주고 영상에 얹어요.', ids: ['ai.dub', 'ai.dubPick', 'panel.dub'] },
  { id: 'vsub', title: '영상 자막 번역 (제미나이)', about: '영상 화면에 박힌 자막 글자를 읽어 번역해요. 말소리는 듣지 않아요. 번역한 자막은 영상 위에 보여 주고 SRT·ASS 자막 파일이나 자막을 입힌 MP4로 저장해요.', ids: ['ai.vsub'] },
  { id: 'character', title: '캐릭터 움직이기', about: '켜면 작업실 줄에 \'캐릭터\'가 생겨요. 부위별·사람별 나누기, 부위 서버, IOPaint 잇기, 입체 움짤도 함께 켜져요.', ids: ['room.character', 'char.rigLayer', 'char.rigCanvas', 'video.rig', 'ai.parts', 'help.parts', 'ai.iopaint', 'help.iopaint', 'ai.parallax'] },
  { id: 'draft', title: '대사 초안 (제미나이)', about: '컷 장면을 보고 대사 초안을 지어 줘요.', ids: ['cut.draft'] },
  { id: 'editByText', title: '말로 그림 고치기 (제미나이)', about: '바꾸고 싶은 것을 글로 적으면 그림을 고쳐 줘요.', ids: ['ai.editByText'] },
];
const LAB_OF = new Map(LAB.flatMap(l => l.ids.map(id => [id, l.id])));
export const labOn = k => !!((settings.get('lab') || {})[k] || (globalThis.__poteLab || {})[k]);   // __poteLab: 시험이 저장 공간을 건드리지 않고 실험실을 켤 때
export const labOfCmd = id => LAB_OF.get(id) || null;
const hidden = c => { const k = LAB_OF.get(c.id) || c.lab; return !!k && !labOn(k); };

export function addCmd(c) {
  // c = { id, title, menu: '파일' | null, group, keys: 'Ctrl+O', run, enabled?, why?: 못 쓸 때 먼저 할 일, checked?, hint?, room?: 'image' | 'cut' | 'video', of?: 다른 키로 이어 주는 원래 명령 id, lab?: 실험실 이름 }
  if (DROP.has(c.id)) return c;
  list.set(c.id, c);
  return c;
}
export const cmds = () => [...list.values()].filter(c => !hidden(c));
export const cmd = id => { const c = list.get(id); return c && !hidden(c) ? c : undefined; };
// 예전에 저장한 키 이름(Shift와 누른 기호를 바뀐 글자로: 'Ctrl+Shift+{')도 지금 이름('Ctrl+Shift+[')으로 읽어요. 내가 정해 둔 키가 그대로 들게
const SHIFTED = { '{': '[', '}': ']', '|': '\\', '_': '-', '+': '=', '<': ',', '>': '.', '?': '/', ':': ';', '"': "'", '~': '`' };
const normKey = k => (k ? k.replace(/Shift\+(.)$/, (m, ch) => 'Shift+' + (SHIFTED[ch] || ch)) : k);
export const keysOf = id => { const k = settings.get('keys')[id]; return k === undefined ? (list.get(id) || {}).keys || '' : normKey(k); };
export const canRun = c => !!c && (!c.enabled || !!c.enabled());   // 없는 명령(꺼 둔 실험실 기능)은 못 해요
// 명령이 어느 작업실 것인지: c.room이 있으면 그것, 없으면 id 앞부분(tool.·layer.·sel.·canvas. → 이미지, video. → 영상, cut. → 컷)
const OWN = { tool: 'image', layer: 'image', sel: 'image', canvas: 'image', video: 'video', cut: 'cut' };
// id 앞부분과 쓰는 작업실이 다른 명령: 컷·레이어 메뉴의 '영상 작업실로 보내기'는 컷·이미지 작업실에서 눌러요 (단축키를 주면 그 작업실에서 들게).
// 보기 메뉴의 안내선·자·확대는 그림판 화면 것이에요. 색 견본은 어느 작업실에서나 써요(null)
const HOME = { 'video.sendCut': 'cut', 'video.sendImage': 'image', 'tool.swatches': null, 'view.guideCenter': 'image', 'view.guideThirds': 'image', 'view.guideAt': 'image', 'view.guideShow': 'image', 'view.guideClear': 'image', 'view.rulers': 'image', 'view.fit': 'image', 'view.100': 'image', 'view.in': 'image', 'view.out': 'image' };
export const roomOf = c => c.room || (c.id in HOME ? HOME[c.id] : OWN[c.id.split('.')[0]]) || null;
export const ROOM_NAMES = { image: '이미지', cut: '컷', video: '영상', character: '캐릭터', batch: '일괄 처리' };
// 지금 작업실에서는 보이지 않는 것을 고치는 명령인지: 다른 작업실 명령(이미지 그림판·컷 페이지·영상 장면)을 메뉴·명령 찾기에서 누르면
// 보이지 않는 곳이 몰래 바뀌고, 그 작업실의 되돌리기로만 돌아와요. 그런 명령은 메뉴 끝의 '○○ 작업실에서 ▸'로 접고 꺼요 (단축키는 원래 그 작업실에서만 들어요).
// ANY = 어느 작업실에서나 해도 되는 명령 (도는 일괄 처리 멈추기)
const ANY = new Set(['batch.stop']);
export const blind = c => { const r = roomOf(c); return !!r && r !== settings.get('room') && !ANY.has(c.id); };
export const canUse = c => !blind(c) && canRun(c);
// 지금 못 쓰는 까닭 한 줄 (흐린 메뉴 줄·명령 찾기 줄에 마우스를 올리거나 골랐을 때 보여요). c.why = 먼저 할 일(글이나 함수). 다른 작업실 명령은 그 작업실을 알려요
// c.why가 없으면 whyMore(c)가 지금 상태(그림판·보관함·페이지·장면이 비었는지 등)를 보고 알려요 (ui/whynot.js가 넣어요)
let whyMore = null;
export const setWhyMore = f => { whyMore = f; };
export const whyNot = c => { if (!c || canUse(c)) return ''; if (blind(c)) { const r = roomOf(c); return `${ROOM_NAMES[r] || r} 작업실에서 할 수 있어요`; } const w = typeof c.why === 'function' ? c.why() : c.why; return w || (whyMore && whyMore(c)) || ''; };
// 이 작업실에서는 못 하고 다른 작업실에서 하는 명령이면 그 작업실 (메뉴 끝의 '○○ 작업실에서 ▸'와 명령 찾기에 써요). c.homes = 하는 작업실 목록 (AI 명령 등)
export const awayRoom = c => { const here = settings.get('room'), r = roomOf(c); if (r) return r !== here && !canUse(c) ? r : null; return c.homes && !c.homes.includes(here) ? c.homes[0] : null; };
// 이름 없이 숨은 명령은 원래 명령의 '다른 키'예요 (Ctrl+Y = 다시 하기). 단축키 창은 원래 명령 줄에 함께 보여 줘요
const ALIAS = { 'edit.redoY': 'edit.redo', 'sel.eraseKey': 'sel.erase', 'canvas.nextTab': 'canvas.next', 'canvas.prevTab': 'canvas.prev', 'canvas.nextPg': 'canvas.next', 'canvas.prevPg': 'canvas.prev', 'file.openNew': 'file.open' };
export const aliasOf = c => (c && (c.of || ALIAS[c.id])) || null;
export const nameOf = c => { if (!c) return ''; if (c.title) return c.title; const p = list.get(aliasOf(c)); return p ? p.title : c.id; };
// 이 키를 함께 쓰면 부딪치는 명령: 같은 작업실 것끼리, 또는 어느 한쪽이 모든 작업실에서 듣는 명령일 때 (서로 다른 작업실 전용이면 같은 키여도 괜찮아요).
// 처음부터 같은 키를 나눠 쓰는 짝은 겹침이 아니에요: 고른 것이 있을 때만 드는 쪽이 먼저예요 (Delete: 고른 곳 지우기·레이어 지우기, Ctrl+D: 자막 복제·장면 복제)
export const clashOf = (id, k) => { const c = list.get(id) || { id }, r = roomOf(c); return k ? cmds().filter(o => o.id !== id && keysOf(o.id) === k && (!r || !roomOf(o) || roomOf(o) === r) && !(k === c.keys && k === o.keys)) : []; };

// 설치판(감자 편집기 2 앱)인지. HTML판은 브라우저 안에서 돌아서, 브라우저가 먼저 가져가는 키가 있어요
export const isApp = () => typeof window !== 'undefined' && !!window.__TAURI__;
// 크롬·엣지가 먼저 가져가서 페이지까지 오지 않는 키: 탭·창 닫기(Ctrl+Shift+W는 창 전체!), 새 탭·창, 닫은 탭 열기, 탭 넘기기, 끝내기
const RESERVED = /^(Ctrl\+(Shift\+)?(W|N|T|Q|Tab|F4|PageUp|PageDown)|Alt\+F4)$/;
export const browserTakes = k => !!k && !isApp() && RESERVED.test(k);

export function run(id, arg) {
  const c = cmd(id);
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
  if (typing && /^Ctrl\+(Z|Y|A|C|V|X|D|Shift\+Z)$/.test(name)) return false;   // 글자 칸의 Ctrl+D는 요소·장면·레이어 복제가 아니에요
  const room = settings.get('room'), here = c => { const r = roomOf(c); return !r || r === room; };   // 작업실 전용 단축키는 그 작업실에서만
  // 같은 키가 여러 명령에 있으면 지금 작업실 전용 명령이 먼저예요 (컷 작업실의 Ctrl+E는 페이지 내보내기)
  const find = n => { for (const pass of [1, 2]) for (const c of cmds()) if (here(c) && (pass === 1) === !!roomOf(c) && keysOf(c.id) === n && canRun(c)) return c; return null; };
  const c = find(name) || (ZOOM[name] && find(ZOOM[name]));
  if (c) { e.preventDefault(); run(c.id); return true; }
  // 지금은 못 하는 명령의 Ctrl 키(그림판이 없을 때의 Ctrl+D·Ctrl+O 등)가 브라우저 일(즐겨찾기·파일 열기·인쇄)로 새지 않게 막아요.
  // 모두 고르기·복사·붙여넣기·찾기(Ctrl+A·C·V·X·F)는 브라우저 몫으로 둬요
  if (!typing && /^Ctrl\+(Alt\+)?(Shift\+)?[BDEG-UWYZ]$/.test(name) && cmds().some(o => here(o) && keysOf(o.id) === name)) e.preventDefault();
  if (!typing && /^Ctrl\+(Shift\+)?[-=+0]$/.test(name)) e.preventDefault();   // 확대·축소 키는 이 작업실에 맞는 명령이 없어도 브라우저 화면 확대로 새지 않게
  return false;
}
// 확대·축소 키는 Shift를 함께 눌러도(+ 글쇠는 Shift+=예요) 숫자판의 +·-로 눌러도 같아요 (브라우저 화면 확대로 새지 않게)
const ZOOM = { 'Ctrl+Shift+=': 'Ctrl+=', 'Ctrl++': 'Ctrl+=', 'Ctrl+Shift+-': 'Ctrl+-' };
