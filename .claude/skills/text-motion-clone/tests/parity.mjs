// 앱 엔진(fx.gen.js)의 animAt 값을 뽑아 JSON으로 (파이썬으로 옮긴 계산과 비교용)
import { makeFx } from '../../../../v2/src/legacy/fx.gen.js';
const F = makeFx({ newCanvas: () => ({}), clamp: (v, a, b) => Math.min(b, Math.max(a, v)), uid: () => 'x', gsTotal: () => 0, gs: { set: { bg: '#000' } } });
const out = {};
for (const n of Object.keys(F.ANIM_CSS)) out[n] = { data: F.ANIM_CSS[n], at: Array.from({ length: 41 }, (_, i) => F.animAt(n, i / 40, 137, 53, 0.72)) };
process.stdout.write(JSON.stringify(out));
