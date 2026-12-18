// MV 카메라: 장면의 0~1 구간을 따라 움직이는, 서로 평행한 2D 평면용 카메라.
// D는 기준 거리(중경 = 100). 처음 카메라가 원점이면 어느 깊이든 원래 구도가 유지된다.
// 그리는 순서는 타임라인 그대로. 자막·화면 효과는 이 계산에 들어오지 않는다.
export const PLANES = [['0', '화면에 고정'], ['150', '배경 · 멀리'], ['100', '중경 · 기본'], ['70', '전경 · 가까이']];
export const planeOf = o => o.mvPlane ?? (o.text != null ? 0 : 100);
export const CAM_FIELDS = [['x', '가로 X', -50, 50, '%'], ['y', '세로 Y', -50, 50, '%'], ['z', '전진 Z', -40, 45, ''], ['roll', '롤', -180, 180, '°']];
const limit = (v, lo, hi) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0;
const pose = (t, x = 0, y = 0, z = 0, roll = 0, e = '') => ({ t, x, y, z, roll, e });
export const SHOTS = [
  ['still', '직접 조절', () => [pose(0), pose(1)]],
  ['push', '천천히 다가가기', () => [pose(0), pose(1, 0, -3, 22)]],
  ['truck', '가로 시차 이동', () => [pose(0, -7, 0, 19), pose(1, 7, 0, 19)]],
  ['lift', '아래에서 위로', () => [pose(0, 0, 7, 18), pose(1, 0, -7, 21)]],
  ['accent', '빠른 줌 · 반동', () => [pose(0, 0, 0, 8), pose(.12, 0, 0, 33, -2, 'out'), pose(.33, 0, 0, 18, .8), pose(1, 0, 0, 22)]],
  ['arc', '기울여 가로지르기', () => [pose(0, -5, 0, 28, 4), pose(1, 5, 0, 23, -3)]],
];
export const shot = id => SHOTS.find(([k]) => k === id)?.[2]();
const ease = (t, e) => e === 'linear' ? t : e === 'in' ? t ** 3 : e === 'out' ? 1 - (1 - t) ** 3 :
  e === 'hold' ? 0 : t * t * (3 - 2 * t);

// 점은 시간순으로 저장. 나눈 장면 양쪽에는 구간 밖의 점도 남겨 가속 곡선을 그대로 잇는다.
export function cameraAt(points, t) {
  if (!points?.length) return null;
  const i = points.findIndex(q => q.t > t);
  const b = points[i < 0 ? points.length - 1 : i], a = i > 0 ? points[i - 1] : b;
  const k = a === b ? 0 : ease((t - a.t) / (b.t - a.t), b.e), out = { t };
  for (const [key, , lo, hi] of CAM_FIELDS) out[key] = limit(a[key] + (b[key] - a[key]) * k, lo, hi);
  return out;
}
export function cameraPoint(points, t, tolerance) {
  const match = points.find(q => q.t >= 0 && q.t <= 1 && Math.abs(q.t - t) <= tolerance);
  if (match) return match;
  const q = cameraAt(points, t);
  points.push(q); points.sort((a, b) => a.t - b.t);
  return q;
}
export const cameraSlice = (points, start, end) => points.map(q => ({ ...q, t: (q.t - start) / (end - start) }));

// x·y는 카메라가 이동하는 방향이며, 그림은 반대로 움직인다. D/(D-Z)로 거리별 원근을 계산한다.
export function projectPlane(box, cam, distance, w, h) {
  if (!cam || !distance) return box;
  const d = limit(+distance, 70, 150) || 100, k = d / (d - cam.z), angle = -cam.roll * Math.PI / 180;
  const u = (box.cx - w / 2 - cam.x * w / d) * k, v = (box.cy - h / 2 - cam.y * h / d) * k;
  const c = Math.cos(angle), s = Math.sin(angle);
  return { cx: w / 2 + u * c - v * s, cy: h / 2 + u * s + v * c, hw: box.hw * k, hh: box.hh * k,
    rot: box.rot - cam.roll, view: { k, c, s } };
}
// 화면상 이동량을 카메라 적용 전의 편집 좌표로 돌린다.
export const worldDelta = (view, dx, dy) => view ?
  [(dx * view.c + dy * view.s) / view.k, (dy * view.c - dx * view.s) / view.k] : [dx, dy];

export const LOOKS = [['', '없음'], ['mono', '흑백 · 이중 액자'], ['plum', '보랏빛 비네트'], ['duo', '로즈 · 민트 분할색']];
export function paintLook(g, id, w, h) {
  if (!id) return;
  g.save();
  const fill = (color, op) => { g.globalCompositeOperation = op; g.fillStyle = color; g.fillRect(0, 0, w, h); };
  if (id === 'mono') {
    fill('#000', 'saturation');
    g.globalCompositeOperation = 'source-over';
    const d = Math.min(w, h); g.strokeStyle = '#fff'; g.lineWidth = Math.max(1, d / 260);
    for (const margin of [.041, .057]) { const m = d * margin; g.strokeRect(m, m, w - 2 * m, h - 2 * m); g.lineWidth *= .45; }
  } else if (id === 'plum') {
    fill('rgba(86,36,164,.67)', 'color');
    g.scale(w, h);
    const v = g.createRadialGradient(.5, .5, .11, .5, .5, .7);
    v.addColorStop(0, 'rgba(17,2,35,0)'); v.addColorStop(1, 'rgba(12,2,27,.96)');
    g.globalCompositeOperation = 'source-over'; g.fillStyle = v; g.fillRect(0, 0, 1, 1);
  } else if (id === 'duo') {
    const v = g.createLinearGradient(0, 0, w, h * .25);
    v.addColorStop(.32, '#f04486'); v.addColorStop(.68, '#1fbea5');
    fill(v, 'color');
  }
  g.restore();
}
