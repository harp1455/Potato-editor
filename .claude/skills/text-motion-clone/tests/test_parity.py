"""파이썬으로 옮긴 animAt이 앱 엔진(fx.gen.js)과 같은 값을 내는지 (오차 1e-6, px 값은 0.01px 이내)."""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'scripts'))
from tmc.anim import anim_at, prep

ref = json.loads(subprocess.check_output(['node', os.path.join(HERE, 'parity.mjs')]))
worst = 0.0
for name, x in ref.items():
    R = prep(x['data'])
    for i, want in enumerate(x['at']):
        got = anim_at(x['data'], i / 40, 137, 53, 0.72, R)
        for k, v in want.items():
            d = abs(got[k] - v); lim = 0.01 if k in ('tx', 'ty', 'ox', 'oy') else 1e-6
            assert d <= lim, (name, i, k, v, got[k])
            worst = max(worst, d)
print('parity ok: %d motions, worst %.2e' % (len(ref), worst))
