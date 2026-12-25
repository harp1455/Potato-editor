// 포테 스튜디오 메뉴: 메뉴는 6개예요. 파일 · 편집 · 보기 · [작업실 메뉴 2개] · 도움말.
// 명령은 예전처럼 저마다 c.menu를 적어 두고, 여기서 새 메뉴 자리로 옮겨 담아요 (명령 320개를 하나하나 고치지 않게).
// AI 메뉴는 없어요. AI 명령은 오른쪽 'AI' 칸에만 보여요 (aiCmds). 도구 메뉴도 없어요: 도구는 도구 줄에서 고르고, 단축키와 명령 찾기는 그대로예요.
import { cmds, roomOf } from '../core/cmd.js';

export const ROOM_MENUS = {
  image: ['레이어', '고르기'],
  cut: ['페이지', '요소'],
  video: ['장면', '자막·글자'],
  batch: [],
  character: [],
};
export const menusFor = room => ['파일', '편집', '보기', ...(ROOM_MENUS[room] || []), '도움말'];

// 원래 메뉴가 AI인 명령, 그리고 작업실 메뉴 안의 AI 묶음
const AI_GROUP = new Set(['ai']);
const AI_IDS = new Set(['video.interp', 'video.aiVideo', 'video.aiBridge', 'video.rig', 'layer.dub']);
export const isAi = c => c.menu === 'AI' || AI_IDS.has(c.id) || (c.menu === '컷' && AI_GROUP.has(c.group));
// 작업실 메뉴에 그대로 두면서 AI 칸에도 보이는 명령 (돈이 드는 제미나이 일인데 메뉴에서도 찾는 것: 자동 자막은 자막·글자 메뉴에도)
const AI_ALSO = new Set(['video.autoCap']);

// 명령 하나가 지금 작업실의 어느 메뉴에 들어가는지 (없으면 null: 명령 찾기와 단축키로만)
export function menuOf(c, room) {
  if (c.id.startsWith('nai.')) return '파일';   // NAI 정보 보기·프롬프트로 찾기는 보관함 일이라 파일 메뉴에도
  if (!c.menu || isAi(c)) return null;
  const m = c.menu;
  if (m === '파일' || m === '편집' || m === '도움말') return m;
  if (m === '보기' || m === '작업실') return '보기';
  if (m === '도구') return c.id === 'tool.swatches' ? '편집' : c.id.startsWith('crop.') ? '레이어' : null;
  if (m === '레이어' && c.group === 'clip') return null;   // 복사·잘라내기·붙여넣기는 편집 메뉴에 (같은 일을 두 곳에 두지 않아요)
  if (m === '레이어' || m === '고르기') return room === 'image' ? m : null;
  if (m === '컷') {
    if (room !== 'cut') return null;
    if (c.group === 'out') return '파일';
    if (c.group === 'view') return '보기';
    return ['el', 'bubble'].includes(c.group) ? '요소' : '페이지';
  }
  if (m === '영상') {
    if (room !== 'video') return null;
    if (c.group === 'out') return '파일';
    if (c.group === 'play') return '보기';
    return ['add', 'cap'].includes(c.group) ? '자막·글자' : '장면';
  }
  return null;
}

// 메뉴 안에서 옆으로 펼치는 작은 메뉴(▸)로 모을 것: 레이어 메뉴가 너무 길지 않게
export function subOf(c) {
  // 1280×720 화면에서도 파일 메뉴가 굴리지 않고 다 보이게: 보관함 일(찾기·새 폴더·폴더째 저장·NAI 정보 지우기·안 쓰는 그림 정리·차례 바꾸기)은 '보관함 관리 ▸'로
  // (보관함 칸 위에도 찾기 칸·차례·폴더째 저장 단추가 있어요), '바로 전 작업으로'는 최근 작업과 함께 '최근 작업 ▸'으로 (작업이 많아도 메뉴가 길어지지 않게)
  if (c.menu === '파일' && (c.group === 'bin' || c.group === 'binSort')) return '보관함 관리 (찾기·폴더째 저장·차례·정리)';
  if (c.id === 'file.nextProject') return '최근 작업';
  if (c.sub) return c.sub;
  if (c.menu === '레이어' && c.group === 'el') return '넣기';
  if (c.id.startsWith('crop.')) return '자르기';
  // 파일 메뉴가 화면(900px) 아래로 넘치지 않게 R2 일곱 줄, 그림판 관리 다섯 줄, 여러 크기·PSD 세 줄을 작은 메뉴 하나씩으로 묶어요 (명령 찾기·단축키는 그대로)
  if (c.menu === '파일' && c.group === 'r2') return 'R2 (가져오기·배포·폴더 정리)';
  if (c.menu === '파일' && c.group === 'canvas') return '그림판 관리 (새 빈 그림판·복제·닫기)';
  if (/^file\.(exportSet|exportPsd|openPsd)$/.test(c.id)) return 'PSD 열기·내보내기, 여러 크기로 내보내기';   // 열기도 들어 있다는 것을 이름에 (그림 열기 Ctrl+O로도 PSD가 열려요)
  return null;
}

// AI 칸에 보일 명령을 묶음으로: [{ title, list: [명령] }]. 지금 작업실에서 쓰는 것만
const SECTIONS = [
  ['가리기', /^(ai\.(censor|cz)|cut\.(censor|cz)|cover\.)/],   // cover. = 흰칠 넓히기·흐리게 (검수 79)
  ['번역', /(translate|aiText|trPage|tr[A-Z]|\.tr$|vsub|draft|autoCap)/, '번역·자막'],   // 셋째 = 영상 작업실에서 쓰는 이름 (자동 자막이 함께 들어가요)
  ['고르기·지우기', /^ai\.(bgSelect|erase|bgCut|people|peopleAuto|bgSplit|parts|iopaint)/],
  ['화질·효과', /^ai\.(up|line|dof|parallax)/],
  ['제미나이로 만들기', /(editByText|ai\.video|aiVideo|aiBridge|dub)/],
  ['움직임', /(rig|interp)/],
  ['정보', /^nai\./],
];
export function aiCmds(room, usable) {
  const titles = new Set(), list = cmds().filter(c => (isAi(c) || AI_ALSO.has(c.id)) && c.title && usable(c) && !(room === 'image' && c.id === 'ai.censorManual') && !titles.has(c.title) && titles.add(c.title)), out = [], seen = new Set();   // 같은 이름은 한 번만 (작업실마다 같은 일을 하는 명령)
  for (const [title, re, inVideo] of SECTIONS) {
    const l = list.filter(c => !seen.has(c.id) && re.test(c.id)); l.forEach(c => seen.add(c.id));
    if (l.length) out.push({ title: room === 'video' && inVideo ? inVideo : title, list: l });
  }
  const rest = list.filter(c => !seen.has(c.id));
  if (rest.length) out.push({ title: '그 밖의 AI', list: rest });
  return out;
}
export { roomOf };
