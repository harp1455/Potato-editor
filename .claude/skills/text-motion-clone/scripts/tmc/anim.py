"""포테 스튜디오 움직임 계산을 파이썬으로 옮긴 것.

v2/src/legacy/fx.gen.js 의 bezier · animPrep · animAt · animApply 와 같은 값을 내고,
v2/src/core/motion.js 의 myAt 처럼 새 칸(bl 흐림, cp 드러내기, ls 자간, gw 후광, rgb 색 번짐, col 채움색)도 계산해요.
"""
import math

T_KEYS = ['tx', 'ty', 'sx', 'sy', 'r', 'rx', 'ry', 'kx', 'ky']
NEW = ['bl', 'cp', 'ls', 'gw', 'rgb', 'col']
IDV = {'tx': 0, 'ty': 0, 'sx': 1, 'sy': 1, 'r': 0, 'rx': 0, 'ry': 0, 'kx': 0, 'ky': 0, 'op': 1,
       'bl': 0, 'cp': 1, 'ls': 0, 'gw': 1, 'rgb': 0, 'col': None}
DEF_EASE = [0.25, 0.1, 0.25, 1]
DEG = math.pi / 180

_bez = {}


def bezier(e):
    k = tuple(e)
    if k in _bez:
        return _bez[k]
    x1, y1, x2, y2 = e
    cx = 3 * x1; bx = 3 * (x2 - x1) - cx; ax = 1 - cx - bx
    cy = 3 * y1; by = 3 * (y2 - y1) - cy; ay = 1 - cy - by
    X = lambda t: ((ax * t + bx) * t + cx) * t
    Y = lambda t: ((ay * t + by) * t + cy) * t
    dX = lambda t: (3 * ax * t + 2 * bx) * t + cx

    def f(x):
        if x <= 0:
            return 0.0
        if x >= 1:
            return 1.0
        t = x
        for _ in range(8):
            d = dX(t)
            if abs(d) < 1e-6:
                break
            t -= (X(t) - x) / d
        if t < 0 or t > 1 or abs(X(t) - x) > 1e-3:
            lo, hi = 0.0, 1.0
            for _ in range(30):
                t = (lo + hi) / 2
                if X(t) < x:
                    lo = t
                else:
                    hi = t
        return Y(t)
    _bez[k] = f
    return f


def _idv(p):
    return [0, 'px'] if p in ('tx', 'ty') else IDV[p]


def prep(A):
    """움직임 데이터 → 칸마다 [(시점, 값, 이징)] 목록 (animPrep과 같은 규칙)."""
    default = A.get('ease') or DEF_EASE
    ease_at = {}
    for o, f in A['kf']:
        if f.get('ease'):
            ease_at[o] = f['ease']
    S = {}
    for p in T_KEYS + ['op'] + NEW:
        plain = p not in T_KEYS
        if p in NEW and not any(p in f for _, f in A['kf']):
            continue
        st = []
        for o, f in A['kf']:
            if (p not in f) if plain else (not f.get('_t')):
                continue
            v = f[p] if p in f else _idv(p)
            e = ease_at.get(o) or default
            if st and st[-1][0] == o:
                st[-1] = (o, v, e)
            else:
                st.append((o, v, e))
        if p == 'col':
            if not st:
                continue
            if st[0][0] > 0:
                st.insert(0, (0, st[0][1], ease_at.get(0) or default))
            if st[-1][0] < 1:
                st.append((1, st[-1][1], default))
            S[p] = st
            continue
        if not st or st[0][0] > 0:
            st.insert(0, (0, _idv(p), ease_at.get(0) or default))
        if st[-1][0] < 1:
            st.append((1, _idv(p), default))
        S[p] = st
    org = str(A.get('origin') or 'center').split()
    return {'S': S, 'ox': -0.5 if 'left' in org else 0.5 if 'right' in org else 0,
            'oy': -0.5 if 'top' in org else 0.5 if 'bottom' in org else 0,
            'cpDir': A.get('cpDir', 'ltr'), 'cpSoft': A.get('cpSoft', 0.15)}


def _hex(c):
    return [int(c[i:i + 2], 16) for i in (1, 3, 5)]


def anim_at(A, p, w, h, base, R=None):
    """진행도 p(0~1)의 모양. w·h = 요소 크기, base = px 배율(화면 짧은 쪽 1000 기준)."""
    R = R or prep(A)
    o = {'tx': 0.0, 'ty': 0.0, 'sx': 1.0, 'sy': 1.0, 'r': 0.0, 'rx': 0.0, 'ry': 0.0, 'kx': 0.0, 'ky': 0.0, 'op': 1.0}
    for k, st in R['S'].items():
        i = 0
        while i < len(st) - 2 and p > st[i + 1][0]:
            i += 1
        a = st[i]; b = st[i + 1] if i + 1 < len(st) else a
        span = b[0] - a[0]
        q = bezier(a[2])(min(1, max(0, (p - a[0]) / span))) if span > 0 else 1
        if k == 'col':
            ca, cb = _hex(a[1]), _hex(b[1])
            o['col'] = '#' + ''.join('%02x' % int(round(min(255, max(0, x + (y - x) * q)))) for x, y in zip(ca, cb))
            continue

        def val(v):
            if isinstance(v, (list, tuple)):
                return v[0] * (((w if k == 'tx' else h) / 100) if v[1] == '%' else base)
            return v
        o[k] = val(a[1]) + (val(b[1]) - val(a[1])) * q
    if 'bl' in o:
        o['bl'] *= base
    if 'rgb' in o:
        o['rgb'] *= base
    if 'cp' in o:
        o['cpDir'] = R['cpDir']; o['cpSoft'] = R['cpSoft']
    o['ox'] = R['ox'] * w; o['oy'] = R['oy'] * h
    return o


def apply_matrix(o):
    """animApply가 만드는 변환을 2×3 행렬 [a, b, c, d, e, f] (캔버스 setTransform 순서)로. 요소 가운데가 (0,0)."""
    def mul(m, n):
        a, b, c, d, e, f = m; A, B, C, D, E, F = n
        return [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f]
    m = [1, 0, 0, 1, 0, 0]
    m = mul(m, [1, 0, 0, 1, o['tx'] + o['ox'], o['ty'] + o['oy']])
    if o['r']:
        c, s = math.cos(o['r'] * DEG), math.sin(o['r'] * DEG)
        m = mul(m, [c, s, -s, c, 0, 0])
    if o['kx'] or o['ky']:
        m = mul(m, [1, math.tan(o['ky'] * DEG), math.tan(o['kx'] * DEG), 1, 0, 0])
    sx = o['sx'] * math.cos(o['ry'] * DEG); sy = o['sy'] * math.cos(o['rx'] * DEG)
    if abs(sx) < 1e-3:
        sx = 1e-3
    if abs(sy) < 1e-3:
        sy = 1e-3
    m = mul(m, [sx, 0, 0, sy, 0, 0])
    m = mul(m, [1, 0, 0, 1, -o['ox'], -o['oy']])
    return m
