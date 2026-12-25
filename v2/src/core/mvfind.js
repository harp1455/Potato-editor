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
  ['fx', '효과', '눈·하트·번쩍 같은 화면 효과와 빠른 묶음 (지금 시각부터 넣어요)'],
  ['mine', '내 것', '내가 저장한 꾸밈과 MV 프리셋'],
];
// 종류 이름 (섞인 칸에서 그림 위에 작게)
export const KIND = { cue: '연출', pre: '빠른 꾸미기', mine: '내 꾸밈', studio: 'MV 프리셋', shot: '카메라', look: '장면 색감', grade: 'MV 색감', frame: '화면 장식', fx: '효과', fxpre: '효과 묶음' };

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
// 영어로 찾는 말 (검수 34: 'neon'·'glitch'로 찾으면 0개이던 것)
const EN = {
  glide: 'parallax slide', letters: 'cross beat', paper: 'paper band open', star: 'star split', settle: 'shrink underline', dust: 'dust fade', film: 'film roll', tape: 'tape band',
  duet: 'merge cross', tiles: 'tiles type', bloom: 'stretch vertical', badge: 'badge star sticker', fan: 'stretch horizontal', rise: 'rise up slide', type: 'typewriter typing cursor', pop: 'pop bounce cute',
  drop: 'drop bounce fall', flip: 'flip turn card', swing: 'swing hang', gather: 'focus blur gather', marker: 'highlight marker', stamp: 'stamp impact', wave: 'wave', jitter: 'jitter shake hand drawn',
  glitch: 'glitch noise digital rgb', slice: 'slice cut', wipe: 'wipe reveal', iris: 'iris circle', blinds: 'blinds curtain', shutter: 'shutter puzzle', punch: 'zoom punch impact', strobe: 'strobe neon flash blink',
  beat: 'beat pulse', drift: 'drift float', polaroid: 'polaroid photo frame', stairs: 'stairs steps', spread: 'spread', squash: 'squash stretch jelly', converge: 'converge gather', weave: 'weave cross',
  popleave: 'pop exit leave', brush: 'brush handwriting calligraphy', float: 'float up', counter: 'counter', cross: 'cross plus', chips: 'chips color type', boxstar: 'box star', typebar: 'type bar band',
  tag: 'tag label sticker', mirror: 'mirror reflect', shift: 'shift glow', ring: 'ring circle', nibble: 'nibble exit', lead: 'lead big letter', framestack: 'frame stack box', snap: 'snap', underline: 'underline line',
  bend: 'bend curve', halo: 'halo scatter', breathe: 'breathe',
};
export const cueKnown = id => id in CUE;
// row = 연출 표 한 줄 [id, 이름, 길이, 대상, 설명, 표시]
export function cueTags(row) {
  const t = new Set((CUE[row[0]]?.[0] || '').split(' ').filter(Boolean));
  if (String(row[5] || '').includes('L')) t.add('live');
  if (row[3] !== 'text') t.add('pic');
  return [...t];
}
export const cueWords = id => [CUE[id]?.[1] || '', EN[id] || ''].join(' ').trim();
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
const TFX_W = { shiver: '떨림 덜덜 shake', wave: '물결 wave', neon: '네온 빛 neon glow', rainbow: '무지개 색 rainbow', glitch: '글리치 지지직 glitch', float: '둥실 떠다니기 float' };
const PER_W = { type: '타자기 한 글자씩 typing', each: '한 글자씩', drop: '떨어지기 drop', blur: '번짐 흐림 잔광 blur' };
// 효과(효과 넣기 창과 같은 것)의 찾는 말 (검수 23: 모음 창에서 '하트'·'눈'·'glitch'를 찾지 못하던 것)
const FX_W = {
  snow: '눈 겨울 하얀 snow winter', rain: '비 빗줄기 우울 rain', sakura: '벚꽃 꽃잎 봄 sakura petal flower', hearts: '하트 사랑 설렘 고백 로맨스 심쿵 연애 bl heart love romance',
  sparkle: '반짝이 반짝 sparkle glitter', stars: '별 별빛 밤 star', confetti: '색종이 축하 파티 confetti party', bubbles: '비눗방울 거품 bubble', embers: '불티 불꽃 불 ember fire', bokeh: '빛망울 보케 bokeh',
  focus: '집중선 만화 강조 focus manga', speed: '속도선 빠르게 달리기 speed', shake: '흔들림 진동 충격 shake', zoom: '줌 펀치 확대 쾅 zoom punch', flash: '번쩍 섬광 하얗게 flash',
  invert: '반전 색 번쩍 invert', glitch: '글리치 지지직 노이즈 glitch noise', vhs: 'vhs 비디오 옛날 노이즈 레트로 retro', grain: '필름 질감 노이즈 옛날 grain film', leak: '빛 번짐 라이트 따뜻 light leak',
  vignette: '비네팅 가장자리 어둡게 vignette', bw: '흑백 회상 mono black white',
  'cam-rec': '캠코더 녹화 rec', 'cam-phone': '폰 휴대폰 촬영 phone', 'cam-vf': '뷰파인더 viewfinder', 'cam-vhs': 'vhs 비디오 레트로 retro', 'cam-cctv': 'cctv 감시 카메라', 'cam-film': '필름 프레임 film', 'cam-letterbox': '레터박스 영화 시네마 letterbox cinema',
};
const FX_G = { p: '떠다니는 것 파티클 particle', s: '화면 효과 screen', c: '카메라 화면 camera' };
const FXPRE_W = { '설렘': '하트 사랑 고백 로맨스 심쿵 bl romance love', '충격': '놀람 쾅 shock', '공포': '무서운 호러 horror', '회상': '과거 기억 옛날 flashback', '벚꽃 엔딩': '봄 spring', '옛날 비디오': '레트로 retro', '축하 파티': 'party', '눈 오는 밤': 'winter' };
export const fxWords = (k, g) => [FX_W[k] || '', FX_G[g] || '', '효과 fx effect'].join(' ');
export const fxPreWords = (n, ks) => [FXPRE_W[n] || '', ...ks.map(k => FX_W[k] || ''), '효과 묶음 fx effect'].join(' ');
export const lookWords = P => [P.glow ? '후광 빛 반짝 glow' : '', P.box ? '상자 배경 자막 box' : '', PER_W[P.per] || '', TFX_W[P.tfx] || '', nm(P.aloop) ? '계속 반복' : ''].filter(Boolean).join(' ');

// ---- 찾기: 띄어쓰기·가운뎃점·문장부호는 빼고, 여러 낱말은 모두 들어 있어야 해요. 'ㅌㅌ'처럼 자음만 적으면 첫소리로 ----
const SEP = /[\s·・,.\-_/()'"…!?~:]+/g;
export const norm = s => String(s || '').toLowerCase().replace(SEP, '');
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export const cho = s => [...String(s || '')].map(c => { const k = c.charCodeAt(0) - 0xac00; return k >= 0 && k < 11172 ? CHO[Math.floor(k / 588)] : c; }).join('');
const onlyCho = w => /^[ㄱ-ㅎ]+$/.test(w);
// 첫소리 찾기는 낱말 하나의 첫머리부터만 맞춰요 (검수 34: 찾는 말을 띄어쓰기 없이 붙여 '색감 필터 톤'이 'ㅌㅌ'에 걸리던 것).
// 이름은 낱말을 이어 적어도 돼요 ('ㄴㅇㅅㅇ' → 네온 사인)
const choWords = s => String(s || '').toLowerCase().split(SEP).filter(Boolean).map(cho);
function choHit(item, w, nameOnly) {
  const N = item._chn || (item._chn = choWords(item.name)), K = item._chk || (item._chk = choWords(item.words));
  for (let i = 0; i < N.length; i++) if (N.slice(i).join('').startsWith(w)) return true;
  return !nameOnly && K.some(k => k.startsWith(w));
}
// 한글을 치는 중이면 마지막 글자가 아직 덜 만들어졌어요 (검수 61: '네온'을 치다 '넹'·'네오'일 때 '맞는 것이 없어요'가 깜빡이던 것).
// 마지막 글자는 앞으로 될 수 있는 모양까지 맞춰 봐요: '넹' → 네 + ㅇ으로 시작하는 글자, '네오' → 네 + 오·온·와…, '네ㅇ' → 네 + ㅇ…·넹
const SYL = c => { const k = (c || '').charCodeAt(0) - 0xac00; return k >= 0 && k < 11172 ? [Math.floor(k / 588), Math.floor(k % 588 / 28), k % 28] : null; };
const JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
const J2C = j => CHO.indexOf(JONG[j]);   // 홑받침 → 첫소리 (겹받침이면 -1)
const JX = { 3: [1, 19], 5: [4, 22], 6: [4, 27], 9: [8, 1], 10: [8, 16], 11: [8, 17], 12: [8, 19], 13: [8, 25], 14: [8, 26], 15: [8, 27], 18: [17, 19] };   // 겹받침 = [앞 받침, 뒤 받침]
const VX = { 8: [9, 10, 11], 9: [10], 13: [14, 15, 16], 14: [15], 18: [19] };   // ㅗ → ㅘ·ㅙ·ㅚ, ㅜ → ㅝ·ㅞ·ㅟ, ㅡ → ㅢ
// w의 마지막 글자를 덜 만든 것으로 보고 H에 들어 있는지
function partHit(H, w) {
  if (H.includes(w)) return true;
  const c = w[w.length - 1], pre = w.slice(0, -1), S = SYL(c), alts = [];
  if (S) {
    const [L, V, T] = S;
    if (!T) alts.push([pre, (u, i) => { const x = SYL(u[i]); return !!x && x[0] === L && (x[1] === V || (VX[V] || []).includes(x[1])); }]);
    else alts.push([pre, (u, i) => { const x = SYL(u[i]); if (!x || x[0] !== L || x[1] !== V) return false; if ((JX[x[2]] || [])[0] === T) return true;   // 겹받침이 되는 중 (달 → 닭)
      const n = SYL(u[i + 1]), to = JX[T] ? (x[2] === JX[T][0] ? J2C(JX[T][1]) : -1) : x[2] === 0 ? J2C(T) : -1;   // 받침이 다음 글자 첫소리로 넘어가는 중 (넹 → 네온, 닭 → 달기)
      return to >= 0 && !!n && n[0] === to; }]);
  } else if (/[ㄱ-ㅎ]/.test(c) && pre) {
    const ci = CHO.indexOf(c), ji = JONG.indexOf(c), P = SYL(pre[pre.length - 1]);
    if (ci >= 0) alts.push([pre, (u, i) => { const x = SYL(u[i]); return !!x && x[0] === ci; }]);
    if (ji > 0 && P && !P[2]) alts.push([pre.slice(0, -1), (u, i) => { const x = SYL(u[i]); return !!x && x[0] === P[0] && x[1] === P[1] && (x[2] === ji || (JX[x[2]] || [])[0] === ji); }]);
  } else if (/[ㅏ-ㅣ]/.test(c) && pre) alts.push([pre, () => true]);
  for (const [p, ok] of alts) for (let i = H.indexOf(p); i >= 0; i = H.indexOf(p, i + 1)) { if (ok(H, i + p.length)) return true; if (!p) { for (let j = 1; j <= H.length; j++) if (ok(H, j)) return true; break; } }
  return false;
}
// item = { name, note, words, tags, kind }
export function hay(item) {
  const tabs = (item.tags || []).map(t => (TABS.find(x => x[0] === t) || [])[1] || '').join(' ');
  return norm([item.name, item.note, item.words, KIND[item.kind], tabs].join(' '));
}
const words = q => String(q || '').trim().split(/\s+/).map(norm).filter(Boolean);
// 낱말마다: 자음만이면 첫소리로, 아니면 글자로 (마지막 낱말은 치는 중일 수 있어요)
const every = (ws, H, chOk) => ws.every((w, k) => (onlyCho(w) ? chOk(w) : k === ws.length - 1 ? partHit(H, w) : H.includes(w)));
export function matches(item, q) {
  const ws = words(q); if (!ws.length) return true;
  return every(ws, item._hay || (item._hay = hay(item)), w => choHit(item, w, false));
}
// 이름에 맞는지 (찾은 것 중 맨 위 줄에 따로 보여요)
export function nameHit(item, q) {
  const ws = words(q); return ws.length > 0 && every(ws, item._nm || (item._nm = norm(item.name)), w => choHit(item, w, true));
}
// 이름이 맞는 것 중에서도 이름 첫머리부터 맞는 것을 앞에 ('글자 ·' 같은 앞머리는 빼고 봐요. 'ㄴㅇ'이면 '…돌아 나오기'보다 '네온 사인'이 먼저)
const HEAD = /^(글자|공통|그림)\s*·\s*/;
export function nameRank(item, q) {
  const ws = words(q); if (!ws.length) return 1;
  const n = String(item.name || '').replace(HEAD, ''), w = ws[0], H = norm(n);
  if (onlyCho(w)) return choWords(n).join('').startsWith(w) ? 0 : 1;
  return H.startsWith(w) || (ws.length === 1 && w.length > 1 && H.startsWith(w.slice(0, -1)) && partHit(H, w)) ? 0 : 1;
}
// 이름이 안 맞으면 찾는 말이 낱말 하나와 통째로 같은 것을 먼저 ('BL'로 찾으면 blur·blinds·blink보다 하트·설렘이 앞에)
export function wholeHit(item, q) {
  const ws = words(q), W = item._ws || (item._ws = new Set([item.name, item.words].join(' ').toLowerCase().split(SEP).filter(Boolean)));
  return ws.length > 0 && ws.every(w => W.has(w));
}
// 앞쪽에 이름이 맞는 것부터, 다음은 낱말이 통째로 맞는 것 (같으면 원래 차례)
export function search(items, q) {
  const byName = it => (nameHit(it, q) ? nameRank(it, q) : wholeHit(it, q) ? 2 : 3);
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
    case 'fx': return item.kind === 'fx' || item.kind === 'fxpre';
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
