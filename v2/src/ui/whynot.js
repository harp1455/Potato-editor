// 흐리게 꺼진 명령의 까닭 (검수 57): 명령마다 why를 따로 적지 않은 것은 여기서 지금 상태를 보고 먼저 할 일을 한 줄로 알려요.
// 메뉴 줄에 마우스를 올렸을 때와 명령 찾기에서 골라 Enter를 눌렀을 때 보여요 (core/cmd.js의 whyNot이 c.why 다음에 이것을 봐요).
// 까닭을 확실히 알 수 없으면 빈 글을 돌려줘요 (틀린 까닭을 말하지 않게)
import { state, canvasOf, layerOf } from '../core/store.js';
import { sel } from '../core/select.js';
import { mediaIn } from '../core/library.js';
import { picked } from './bin.js';
import { cmd, canRun, keysOf, roomOf, setWhyMore } from '../core/cmd.js';
import { fmtKeys } from './dom.js';

const K = id => { const k = keysOf(id); return k ? ` ${fmtKeys(k)}` : ''; };
const NO_CANVAS = () => `먼저 그림을 열어 주세요 (그림 열기${K('file.open')}, 또는 보관함 그림을 두 번 누르기)`;
const EMPTY_BIN = () => `보관함에 그림이 없어요. 먼저 그림을 넣어 주세요 (폴더째 넣기${K('file.openFolder')}나 창에 끌어다 놓기)`;
const NO_PICK = '먼저 보관함에서 그림을 골라 주세요 (눌러서 고르고, Ctrl·Shift를 누른 채 누르면 여러 장)';
const NO_PAGE = "먼저 페이지를 만들어 주세요 (컷 작업실 가운데의 컷 모양 단추나 페이지 메뉴의 '새 페이지')";
const NO_SCENE = "먼저 장면을 넣어 주세요 (보관함의 그림·영상을 아래 장면 줄로 끌어다 놓거나, 골라서 장면 메뉴의 '보관함에서 고른 것을 장면으로')";
const NO_SEL = `먼저 고를 곳을 정해 주세요 (고르기 도구로 끌거나 모두 고르기${K('sel.all')})`;
const NO_EL = '먼저 페이지에서 요소(그림·컷·말풍선·글자)를 눌러 골라 주세요';

let CUT = null; import('../rooms/cut.js').then(m => { CUT = m; });   // 컷 작업실에서 고른 요소 (늦게 읽어요: 서로 부르는 파일이라)
const binN = () => mediaIn(null).length;
const pages = () => state.project.pages || [];
const scenes = () => { const p = state.project, s = (p.sequences || []).find(x => x.id === p.activeSeq) || (p.sequences || [])[0]; return s ? s.scenes.length : 0; };
const canvases = () => state.project.canvases.length;
const running = () => { const s = cmd('batch.stop'); return !!s && canRun(s); };
const onPage = t => () => (pages().length ? t : NO_PAGE);   // 컷 작업실: 페이지부터
const CROP = "먼저 도구 줄에서 자르기 도구(C)를 골라 남길 곳을 정해 주세요";

// 명령 하나하나 (먼저 볼 것)
const BY_ID = {
  'edit.undo': () => '되돌릴 것이 없어요',
  'edit.redo': () => '다시 할 것이 없어요',
  'bin.saveAll': () => (binN() ? '' : EMPTY_BIN()),
  'nai.find': () => (state.project.media.length ? '' : EMPTY_BIN()),
  'bin.strip': () => (binN() ? '보관함 그림에 지울 NAI 정보가 없어요' : EMPTY_BIN()),
  'bin.sortName': () => (binN() ? '보관함에 그림이 두 장 이상 있어야 차례를 바꿔요' : EMPTY_BIN()),
  'batch.run': () => (running() ? '일괄 처리가 도는 중이에요. 끝나거나 멈춘 뒤에 다시 시작해요' : !binN() ? EMPTY_BIN() : "고른 대상에 처리할 그림이 없어요. 가운데 '대상'에서 그림이 든 곳을 골라 주세요 (영상·소리 파일은 빼고 해요)"),
  'batch.stop': () => '도는 일괄 처리가 없어요',
  'batch.finishTabs': () => (running() ? '일괄 처리가 도는 중이에요' : "그림판으로 열어서 검토하는 일괄 처리가 없어요. 일괄 처리에서 확인하는 곳을 '그림판으로 열어서 검토하기'로 고르면 써요 (자동 흰칠이 도는 중이면 끝난 뒤에 써요)"),
  'cut.auto': () => (!binN() ? EMPTY_BIN() : !picked.size ? NO_PICK : !pages().length ? NO_PAGE : ''),
  'cut.addPic': () => (!pages().length ? NO_PAGE : !binN() ? EMPTY_BIN() : !picked.size ? NO_PICK : ''),
  'cut.paste': () => (!pages().length ? NO_PAGE : '붙여넣을 요소가 없어요. 먼저 요소를 복사해 주세요'),
  'cut.overview': () => (pages().length ? '' : NO_PAGE),
  'cut.exportLangs': () => (pages().length ? '' : NO_PAGE),
  'video.sendCut': () => (pages().length ? '' : NO_PAGE),
  'video.addPicked': () => (!binN() ? EMPTY_BIN() : !picked.size ? NO_PICK : ''),
  'video.addOver': () => (!scenes() ? NO_SCENE : !binN() ? EMPTY_BIN() : !picked.size ? NO_PICK : ''),
  'video.fromCut': () => (pages().length ? '' : '컷 작업실에 페이지가 없어요. 먼저 컷 작업실에서 페이지를 만들어 주세요'),
  'video.fromImage': () => (canvasOf() ? '' : '이미지 작업실에 연 그림판이 없어요. 먼저 이미지 작업실에서 그림을 열어 주세요'),
  'video.split': () => (!scenes() ? NO_SCENE : '재생 막대를 영상의 맨 처음과 맨 끝 사이로 옮겨 주세요'),
  'video.delete': () => (!scenes() ? NO_SCENE : '먼저 지울 장면을 골라 주세요'),
  'video.srtOut': () => '저장할 자막이 없어요. 먼저 자막을 넣어 주세요 (자막·글자 메뉴의 지금 시각에 자막 넣기)',
  'canvas.next': () => (!canvases() ? NO_CANVAS() : '그림판이 하나뿐이에요. 그림을 더 열면 넘겨 봐요'),
  'canvas.closeOthers': () => (!canvases() ? NO_CANVAS() : '열린 그림판이 하나뿐이에요'),
  'layer.paste': () => (!canvases() ? NO_CANVAS() : '붙여넣을 것이 없어요. 먼저 레이어나 고른 곳을 복사해 주세요'),
  'layer.aiText': () => (!canvases() ? NO_CANVAS() : layerOf() ? '' : '이 그림판에 번역할 말풍선·글자 레이어가 없어요'),
  'sel.none': () => (!canvases() ? NO_CANVAS() : '고른 곳이 없어요'),
  'canvas.level0': () => (!canvases() ? NO_CANVAS() : '수평을 맞춘 적이 없어서 되돌릴 것이 없어요'),
  'crop.apply': () => (!canvases() ? NO_CANVAS() : CROP),
  'crop.quit': () => (!canvases() ? NO_CANVAS() : '자르는 중이 아니에요'),
  'crop.all': () => (!canvases() ? NO_CANVAS() : canvases() < 2 ? '열린 그림판이 둘 이상일 때 써요' : CROP),
  'cut.join': onPage('이어 붙일 말풍선을 두 개 이상 골라 주세요'),
  'cut.unjoin': onPage('이어 붙인 말풍선을 골라 주세요'),
  'cut.fitText': onPage('먼저 말풍선을 골라 주세요'),
  'cut.reseed': onPage('먼저 말풍선을 골라 주세요'),
  'cut.editText': onPage('먼저 말풍선이나 글자를 골라 주세요'),
  'cut.splitText': onPage('두 글자 이상인 글자 요소를 골라 주세요'),
  'sel.load': () => (!canvases() ? NO_CANVAS() : "저장한 고른 곳이 없어요. 먼저 고르기 메뉴의 '고른 곳 저장…'으로 남겨 주세요"),
  'view.guideClear': () => (!canvases() ? NO_CANVAS() : '지울 안내선이 없어요'),
};
BY_ID['bin.sortTime'] = BY_ID['bin.sortSize'] = BY_ID['bin.sortName'];
BY_ID['canvas.prev'] = BY_ID['canvas.next'];

// 작업실마다 흔한 까닭: 그림판이 없음 · 페이지가 없음 · 장면이 없음, 그다음 고른 곳·레이어·요소
function byRoom(c) {
  const r = roomOf(c), id = c.id;
  if (r === 'image') {
    if (!canvases()) return NO_CANVAS();
    if (id.startsWith('sel.') && !sel.any) return NO_SEL;
    if (id.startsWith('layer.') && !layerOf()) return '먼저 레이어 칸에서 레이어를 골라 주세요';
    return '';
  }
  if (r === 'cut') {
    if (!pages().length) return NO_PAGE;
    if (CUT && !CUT.sel()) return NO_EL;   // 페이지는 있는데 꺼졌으면 거의 다 고른 요소가 있어야 하는 명령이에요 (컷 나누기·순서·묶기·말풍선 등)
    return '';
  }
  if (r === 'video') return scenes() ? '' : NO_SCENE;
  return '';
}

export function whyMore(c) {
  try { const f = BY_ID[c.id]; const w = f ? f() : ''; return w || byRoom(c); }
  catch (_) { return ''; }   // 까닭을 못 찾아도 메뉴는 그대로 열려요
}
setWhyMore(whyMore);
