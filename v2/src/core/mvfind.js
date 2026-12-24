// MV 꾸미기 모음(ui/mvdeck.js)의 묶음·찾는 말·즐겨찾기 목록. 그리기·계산은 하지 않아요.
// 연출 값은 mvbeats·mvmoves·mvhd 그대로 두고, 여기는 이름표(묶음)와 찾는 말만 더해요.

// 왼쪽 묶음 [id, 이름, 설명]. 'cue'는 예전 '연출 둘러보기' 창과 같은 칸(끔 + 고를 수 있는 연출 전부)
export const TABS = [
  ['all', '전체', '고를 수 있는 것 모두'],
  ['fav', '★ 즐겨찾기', '★를 누른 것'],
  ['recent', '최근', '최근에 고른 것'],
  ['cue', '프레임 연출', '프레임 연출 전부 (예전 연출 둘러보기)'],
  ['in', '글자 등장', '나타나는 움직임'],
  ['out', '글자 퇴장', '사라지거나 떠나는 움직임'],
  ['live', '잔움직임', '클립 내내 살랑살랑 이어지는 움직임'],
  ['shape', '도형·띠', '띠·상자·밑줄·동그라미·틀이 함께 나오는 것'],
  ['pic', '그림·화면', '얹은 그림에도 쓰는 연출 (글자에도 돼요)'],
  ['look', '글자 꾸밈', '빠른 꾸미기와 내 꾸밈 (색·테두리·움직임을 한 번에)'],
  ['studio', 'MV 프리셋', '장면 색감·카메라·글꼴을 묶은 MV 프리셋'],
  ['cam', '카메라', 'MV 공간 카메라 경로'],
  ['color', '색·장식', '장면 색감·MV 색감·화면 장식'],
  ['mine', '내 것', '내가 저장한 꾸밈과 MV 프리셋'],
];
// 종류 이름 (섞인 칸에서 그림 위에 작게)
export const KIND = { cue: '연출', pre: '빠른 꾸미기', mine: '내 꾸밈', studio: 'MV 프리셋', shot: '카메라', look: '장면 색감', grade: 'MV 색감', frame: '화면 장식' };

// 연출 60가지: [묶음(in 등장 · out 퇴장 · shape 도형·띠), 찾는 말]. 잔움직임(L)과 그림·화면(글자 전용이 아닌 것)은 연출 표에서 바로 읽어요
const CUE = {
  glide: ['', '시차 패럴랙스 옆으로 흐르기 방향 전환 의자 소품 중경'],
  letters: ['in', '교차 위아래 합류 세 박자 박자 가사'],
  paper: ['in shape', '띠 종이 위에서 열기 펼치기 고정'],
  star: ['in shape', '별 네 모서리 나뉘기 갈라지기 가운데 반짝'],
  settle: ['in shape', '축소 줄어들기 밑줄 왼쪽으로 뻗기'],
  dust: ['in out', '점등 켜지기 흩어짐 먼지 사라짐 획 부서짐'],
  film: ['', '필름 반복 아래로 흐르기 가속 배경 롤'],
  tape: ['in shape', '테이프 띠 검은 띠 오른쪽으로 열기'],
  duet: ['in', '양쪽 합류 모이기 왼쪽 오른쪽 교차 획'],
  tiles: ['in shape', '활자판 판 타일 네모 어긋남 하나씩'],
  bloom: ['in', '세로로 펴기 펼치기 늘이기'],
  badge: ['in shape', '배지 사각형 별 강조 세 줄 스티커'],
  fan: ['in', '가로로 펴기 펼치기 늘이기 부채'],
  rise: ['in', '올라오기 아래에서 위로 가사 한 줄'],
  type: ['in', '타자기 타이핑 커서 깜빡 한 자씩 찍기'],
  pop: ['in', '팝 통통 튀어나오기 커지기 점에서 귀여운'],
  drop: ['in', '떨어지기 튕기기 바운스 낙하 눌림'],
  flip: ['in', '돌기 회전 옆면 뒤집기 카드'],
  swing: ['in', '흔들기 매달리기 그네 진자 잦아들기'],
  gather: ['in', '모이기 자간 잔상 또렷 초점 퍼진'],
  marker: ['in shape', '형광펜 강조 밑줄 띠 긋기 하이라이트'],
  stamp: ['in shape', '도장 꽝 찍기 쾅 테두리 충격 짧은 단어'],
  wave: ['', '물결 웨이브 출렁 파도 계속'],
  jitter: ['', '떨림 손그림 흔들림 지글 손떨림 애니메이션'],
  glitch: ['in', '글리치 지지직 신호 어긋남 노이즈 색 갈라짐 디지털'],
  slice: ['in', '맞물리기 반으로 자르기 위아래 슬라이스'],
  wipe: ['in', '닦기 사선 드러나기 와이프 밝혀지기'],
  iris: ['in shape', '원 동그라미 열기 아이리스 가운데'],
  blinds: ['in', '블라인드 세로 조각 차례로 열기 커튼'],
  shutter: ['in', '조각 맞추기 셔터 번갈아 퍼즐'],
  punch: ['in', '줌 펀치 번쩍 확대 박자 첫머리 쾅 강조'],
  strobe: ['in', '깜빡 깜빡이기 네온 점멸 켜지기 스트로브'],
  beat: ['', '박자 맥박 쿵쿵 두근 비트 커졌다 펄스'],
  drift: ['', '떠다니기 둥실 느리게 숨 배경 소품 부유'],
  polaroid: ['in shape', '사진 폴라로이드 흰 틀 내려놓기 액자'],
  stairs: ['in', '계단 내려앉기 번갈아 미끄러지기'],
  spread: ['in', '벌어지기 가운데에서 퍼지기 자간 넓어짐'],
  squash: ['in', '늘었다 눌리기 쭉 스쿼시 탄성 젤리'],
  converge: ['in', '모이기 흩어진 사방에서 줄 맞추기'],
  weave: ['in', '엇갈리기 두 줄 반대쪽 미끄러지기 교차'],
  popleave: ['in out', '튀어나오기 떠나기 위로 사라지기 퇴장'],
  brush: ['in', '붓 써 나가기 손글씨 획 캘리그라피 왼쪽부터'],
  float: ['', '떠오르기 벌어지기 둥실 위로 계속'],
  counter: ['in', '엇갈려 위아래 눌림 큰 글자 번갈아'],
  cross: ['in shape', '곱하기 × + 표 짝 돌기 두 묶음'],
  chips: ['in shape', '색 칩 타자 네모 놓이기 알록달록 떨어지기'],
  boxstar: ['in shape', '상자 별 검은 상자 네 꼭지 펼쳐지기'],
  typebar: ['in shape', '띠 타자 늘이기 바 네모 드러나기'],
  tag: ['in shape', '띠 붙이기 태그 라벨 스티커 비치기 겹쳐'],
  mirror: ['in', '거울 거꾸로 반사 뒤집힌 두 줄 비침'],
  shift: ['in', '빛나며 찍기 어긋나기 번쩍 한 글자씩'],
  ring: ['in shape', '동그라미 원 짚기 강조 둘레 퍼짐'],
  nibble: ['in out', '갉아먹기 사라지기 비쳐 들기 조각 빠짐 퇴장'],
  lead: ['in', '큰 첫 글자 세로 줄 작은 글자 늘어나기'],
  framestack: ['in shape', '틀 쌓기 × 칸 두 칸 상자'],
  snap: ['in', '비스듬히 붙기 잔상 한 번에 휙'],
  underline: ['in shape', '밑줄 선 긋기 두 줄 들여쓰기 써지기'],
  bend: ['in out', '휘기 활 무너지기 펴지기 세로 쓰기 곡선'],
  halo: ['in', '흩뿌리기 둘레 머리 후광 둥글게 바깥'],
  breathe: ['in', '모였다 벌어지기 숨 호흡 확 모이기'],
};
export const cueKnown = id => id in CUE;
// row = 연출 표 한 줄 [id, 이름, 길이, 대상, 설명, 표시]
export function cueTags(row) {
  const t = new Set((CUE[row[0]]?.[0] || '').split(' ').filter(Boolean));
  if (String(row[5] || '').includes('L')) t.add('live');
  if (row[3] !== 'text') t.add('pic');
  return [...t];
}
export const cueWords = id => CUE[id]?.[1] || '';
// 빠른 꾸미기·내 꾸밈은 담긴 값으로 묶어요 (움직임: [이름, 초] 또는 { n, d })
const nm = a => (Array.isArray(a) ? a[0] : a && a.n) || '';
export function lookTags(P) {
  const t = new Set();
  if (nm(P.ain) || P.per || P.mvCue) t.add('in');
  if (nm(P.aout) && nm(P.aout) !== 'fadeOut') t.add('out');
  if (nm(P.aloop) || P.tfx) t.add('live');
  if (P.box) t.add('shape');
  return [...t];
}
const TFX_W = { shiver: '떨림 덜덜', wave: '물결', neon: '네온 빛', rainbow: '무지개 색', glitch: '글리치 지지직', float: '둥실 떠다니기' };
const PER_W = { type: '타자기 한 글자씩', each: '한 글자씩', drop: '떨어지기', blur: '번짐 흐림 잔광' };
export const lookWords = P => [P.glow ? '후광 빛 반짝' : '', P.box ? '상자 배경 자막' : '', PER_W[P.per] || '', TFX_W[P.tfx] || '', nm(P.aloop) ? '계속 반복' : ''].filter(Boolean).join(' ');

// ---- 찾기: 띄어쓰기·가운뎃점·문장부호는 빼고, 여러 낱말은 모두 들어 있어야 해요. 'ㅌㅌ'처럼 자음만 적으면 첫소리로 ----
export const norm = s => String(s || '').toLowerCase().replace(/[\s·・,.\-_/()'"…!?~:]+/g, '');
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export const cho = s => [...String(s || '')].map(c => { const k = c.charCodeAt(0) - 0xac00; return k >= 0 && k < 11172 ? CHO[Math.floor(k / 588)] : c; }).join('');
const onlyCho = w => /^[ㄱ-ㅎ]+$/.test(w);
// item = { name, note, words, tags, kind }
export function hay(item) {
  const tabs = (item.tags || []).map(t => (TABS.find(x => x[0] === t) || [])[1] || '').join(' ');
  return norm([item.name, item.note, item.words, KIND[item.kind], tabs].join(' '));
}
export function matches(item, q) {
  const ws = String(q || '').trim().split(/\s+/).map(norm).filter(Boolean); if (!ws.length) return true;
  const H = item._hay || (item._hay = hay(item)), C = item._cho || (item._cho = norm(cho([item.name, item.words].join(' '))));
  return ws.every(w => (onlyCho(w) ? C.includes(w) : H.includes(w)));
}
// 앞쪽에 이름이 맞는 것부터 (같으면 원래 차례)
export function search(items, q) {
  const w = norm(q), byName = it => (norm(it.name).includes(w) ? 0 : 1);
  return items.map((it, i) => [it, i]).filter(([it]) => !it.off && matches(it, q)).sort((a, b) => byName(a[0]) - byName(b[0]) || a[1] - b[1]).map(x => x[0]);
}

// ---- 묶음에 드는지 ----
export function inTab(item, tab) {
  switch (tab) {
    case 'all': return !item.off;
    case 'cue': return item.kind === 'cue';
    case 'look': return item.kind === 'pre' || item.kind === 'mine';
    case 'studio': return item.kind === 'studio';
    case 'cam': return item.kind === 'shot';
    case 'color': return item.kind === 'look' || item.kind === 'grade' || item.kind === 'frame';
    case 'mine': return item.kind === 'mine' || (item.kind === 'studio' && !!item.my);
    default: return !item.off && (item.tags || []).includes(tab);
  }
}
// 즐겨찾기·최근은 그 목록 차례대로 (없어진 것은 빼고)
export function listed(items, keys) { const m = new Map(items.filter(it => !it.off).map(it => [it.key, it])); return (keys || []).map(k => m.get(k)).filter(Boolean); }

// ---- 즐겨찾기·최근 목록 (새것이 앞) ----
export const FAV_MAX = 200, RECENT_MAX = 16;
export const toggleIn = (list, key, max = FAV_MAX) => ((list || []).includes(key) ? list.filter(k => k !== key) : [key, ...(list || [])].slice(0, max));
export const pushRecent = (list, key, max = RECENT_MAX) => [key, ...(list || []).filter(k => k !== key)].slice(0, max);
