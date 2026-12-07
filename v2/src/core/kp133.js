// 관절 점 133개 (COCO-WholeBody 차례 = 뼈대 찾기 AI가 내는 차례 그대로). 이름·묶음·좌우 짝·뼈대 선을 여기 하나에 둬요.
// 왼쪽(left, _l) = 캐릭터의 왼쪽이에요(COCO 규칙). 그림에서는 보통 오른쪽에 보여요. 리깅의 a* 관절이 이쪽이에요.
export const N = 133;
const BODY = ['nose', 'left_eye', 'right_eye', 'left_ear', 'right_ear', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];
const FOOT = ['left_big_toe', 'left_small_toe', 'left_heel', 'right_big_toe', 'right_small_toe', 'right_heel'];
const FINGERS = ['thumb', 'forefinger', 'middle_finger', 'ring_finger', 'pinky_finger'];
const hand = s => [s + '_hand_root', ...FINGERS.flatMap(f => [1, 2, 3, 4].map(k => `${s}_${f}${k}`))];
export const NAMES = [...BODY, ...FOOT, ...Array.from({ length: 68 }, (_, i) => 'face-' + i), ...hand('left'), ...hand('right')];

// 묶음: [처음, 끝] (끝 포함)
export const GROUPS = { body: [0, 16], foot: [17, 22], face: [23, 90], lhand: [91, 111], rhand: [112, 132] };
export const GROUP_IDS = ['body', 'foot', 'face', 'lhand', 'rhand'];
export const GROUP_KO = { body: '몸', foot: '발', face: '얼굴', lhand: '왼손', rhand: '오른손' };
export const groupOf = i => GROUP_IDS.find(g => i >= GROUPS[g][0] && i <= GROUPS[g][1]);
export const idsOf = g => { const [a, b] = GROUPS[g], o = []; for (let i = a; i <= b; i++) o.push(i); return o; };

// 좌우 짝 (뒤집기·좌우 바꾸기). FLIP[i] = 짝 번호 (가운데 점은 자기 자신)
const PAIRS = [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 20], [18, 21], [19, 22]];
const FACE = [];   // iBUG 68점 (0부터, 실제 번호는 +23)
for (let i = 0; i < 8; i++) FACE.push([i, 16 - i]);
FACE.push([17, 26], [18, 25], [19, 24], [20, 23], [21, 22], [31, 35], [32, 34], [36, 45], [37, 44], [38, 43], [39, 42], [40, 47], [41, 46], [48, 54], [49, 53], [50, 52], [55, 59], [56, 58], [60, 64], [61, 63], [65, 67]);
for (const [a, b] of FACE) PAIRS.push([a + 23, b + 23]);
for (let i = 0; i < 21; i++) PAIRS.push([91 + i, 112 + i]);
export const FLIP = Array.from({ length: N }, (_, i) => i);
for (const [a, b] of PAIRS) { FLIP[a] = b; FLIP[b] = a; }
export const FLIP_PAIRS = PAIRS;
// 어느 쪽 점인지: 'l'(캐릭터 왼쪽) · 'r'(오른쪽) · 'c'(가운데)
export const SIDE = NAMES.map((n, i) => (FLIP[i] === i ? 'c' : /^left|^face/.test(n) ? (i >= 23 && i <= 90 ? (faceSide(i - 23)) : 'l') : 'r'));
// 얼굴 점은 이름에 좌우가 없어서 iBUG 차례로 정해요: 짝의 앞 번호가 보통 캐릭터의 오른쪽(그림 왼쪽)이에요. 아랫입술(55·56·65)만 반대로 돌아요
function faceSide(k) {
  const pair = FACE.find(p => p[0] === k || p[1] === k); if (!pair) return 'c';
  const firstIsRight = ![55, 56, 65].includes(pair[0]);
  return (pair[0] === k) === firstIsRight ? 'r' : 'l';
}

// 화면에 보일 이름 (늘 '캐릭터의 왼쪽'으로 적어요)
const BODY_KO = ['코', '왼쪽 눈', '오른쪽 눈', '왼쪽 귀', '오른쪽 귀', '왼쪽 어깨', '오른쪽 어깨', '왼쪽 팔꿈치', '오른쪽 팔꿈치', '왼쪽 손목', '오른쪽 손목', '왼쪽 골반', '오른쪽 골반', '왼쪽 무릎', '오른쪽 무릎', '왼쪽 발목', '오른쪽 발목'];
const FOOT_KO = ['왼발 엄지발가락', '왼발 새끼발가락', '왼발 뒤꿈치', '오른발 엄지발가락', '오른발 새끼발가락', '오른발 뒤꿈치'];
const FINGER_KO = ['엄지', '검지', '중지', '약지', '새끼'];
const faceKo = k => (k <= 16 ? '턱선' : k <= 26 ? '눈썹' : k <= 35 ? '코' : k <= 47 ? '눈' : '입') + ' ' + (k + 1);
const handKo = s => [s + ' 손목 쪽 뿌리', ...FINGER_KO.flatMap(f => [1, 2, 3, 4].map(k => `${s} ${f} ${k}`))];
export const NAMES_KO = [...BODY_KO, ...FOOT_KO, ...Array.from({ length: 68 }, (_, k) => '얼굴 ' + faceKo(k)), ...handKo('왼손'), ...handKo('오른손')];

// 뼈대 선 (그리기용)
export const SKELETON = [[15, 13], [13, 11], [16, 14], [14, 12], [11, 12], [5, 11], [6, 12], [5, 6], [5, 7], [6, 8], [7, 9], [8, 10], [1, 2], [0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6],
  [15, 17], [15, 18], [15, 19], [16, 20], [16, 21], [16, 22], [9, 91], [10, 112]];
for (const r of [91, 112]) for (let f = 0; f < 5; f++) { const a = r + 1 + f * 4; SKELETON.push([r, a], [a, a + 1], [a + 1, a + 2], [a + 2, a + 3]); }
{ const line = (a, b, close) => { for (let k = a; k < b; k++) SKELETON.push([k + 23, k + 24]); if (close) SKELETON.push([b + 23, a + 23]); };
  line(0, 16); line(17, 21); line(22, 26); line(27, 30); line(31, 35); line(36, 41, true); line(42, 47, true); line(48, 59, true); line(60, 67, true); }

// 리깅 관절과 1:1인 점 (나머지 리깅 관절은 이 점들로 만든 것이라 133점 정답으로 되돌리지 않아요)
export const RIG = { aSho: 5, aElb: 7, aWri: 9, aHip: 11, aKnee: 13, aAnk: 15, bSho: 6, bElb: 8, bWri: 10, bHip: 12, bKnee: 14, bAnk: 16 };

// 점수 비교(OKS)에 쓰는 시그마 133개: COCO-WholeBody 값 (mmpose 1.3.2 configs/_base_/datasets/coco_wholebody.py에서 옮겼어요. 학습 도구 bench.py와 같아요)
export const SIGMAS = [0.026, 0.025, 0.025, 0.035, 0.035, 0.079, 0.079, 0.072, 0.072, 0.062, 0.062, 0.107, 0.107, 0.087, 0.087, 0.089, 0.089, 0.068, 0.066, 0.066,
  0.092, 0.094, 0.094, 0.042, 0.043, 0.044, 0.043, 0.04, 0.035, 0.031, 0.025, 0.02, 0.023, 0.029, 0.032, 0.037, 0.038, 0.043, 0.041, 0.045,
  0.013, 0.012, 0.011, 0.011, 0.012, 0.012, 0.011, 0.011, 0.013, 0.015, 0.009, 0.007, 0.007, 0.007, 0.012, 0.009, 0.008, 0.016, 0.01, 0.017,
  0.011, 0.009, 0.011, 0.009, 0.007, 0.013, 0.008, 0.011, 0.012, 0.01, 0.034, 0.008, 0.008, 0.009, 0.008, 0.008, 0.007, 0.01, 0.008, 0.009,
  0.009, 0.009, 0.007, 0.007, 0.008, 0.011, 0.008, 0.008, 0.008, 0.01, 0.008, 0.029, 0.022, 0.035, 0.037, 0.047, 0.026, 0.025, 0.024, 0.035,
  0.018, 0.024, 0.022, 0.026, 0.017, 0.021, 0.021, 0.032, 0.02, 0.019, 0.022, 0.031, 0.029, 0.022, 0.035, 0.037, 0.047, 0.026, 0.025, 0.024,
  0.035, 0.018, 0.024, 0.022, 0.026, 0.017, 0.021, 0.021, 0.032, 0.02, 0.019, 0.022, 0.031];   // COCO-WholeBody (mmpose coco_wholebody 설정과 같아요)

// 가시성 v (COCO): 0 = 정답 없음, 1 = 가려졌지만 자리를 앎, 2 = 보임. est = 1이면 자리를 짐작한 것 (정답으로 내보내지 않아요)
export const V_KO = (v, est) => (v === 2 ? '보여요' : v === 1 ? (est ? '가려졌어요 (자리는 짐작)' : '가려졌어요 (자리는 확실)') : '정답 없음');
