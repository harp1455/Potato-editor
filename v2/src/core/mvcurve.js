// Smooth curve through measured samples: monotone cubic (Fritsch–Carlson). It passes every sample, never overshoots
// between two samples, and keeps flat stretches flat, so measured values stay exact while the motion has no corners.
export function curve(keys, f) {
  const n = keys.length;
  if (f <= keys[0][0]) return keys[0][1];
  if (f >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 1; while (f > keys[i][0]) i++;
  const [x0, y0] = keys[i - 1], [x1, y1] = keys[i], h = x1 - x0, d = (y1 - y0) / h;
  const slope = j => {   // tangent at sample j
    if (j <= 0) return (keys[1][1] - keys[0][1]) / (keys[1][0] - keys[0][0]);
    if (j >= n - 1) return (keys[n - 1][1] - keys[n - 2][1]) / (keys[n - 1][0] - keys[n - 2][0]);
    const ha = keys[j][0] - keys[j - 1][0], hb = keys[j + 1][0] - keys[j][0];
    const da = (keys[j][1] - keys[j - 1][1]) / ha, db = (keys[j + 1][1] - keys[j][1]) / hb;
    if (da * db <= 0) return 0;
    const wa = 2 * hb + ha, wb = hb + 2 * ha;
    return (wa + wb) / (wa / da + wb / db);
  };
  let m0 = slope(i - 1), m1 = slope(i);
  if (d === 0) { m0 = 0; m1 = 0; }
  const t = (f - x0) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
}
// Frame drop: hold each pose for `step` frames of 24 (2 → 12 poses a second, 3 → 8, 4 → 6).
export const DROPS = [['', '끔 · 매끄럽게'], ['2', '1초 12장 (2프레임씩)'], ['3', '1초 8장 (3프레임씩)'], ['4', '1초 6장 (4프레임씩)']];
export function dropTime(o, age) {
  const s = Math.round(Number(o && o.mvDrop) || 0);
  return s > 1 && age > 0 ? Math.floor(age * 24 / s + 1e-6) * s / 24 : age;
}
