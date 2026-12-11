"""자막 움직임 복제: 클립 → 꾸밈 파일(.potelook.json) + 숫자 기록(CSV) + 모아 찍기 2장 + 짧은 요약.

python3 -I scripts/clone.py 클립.mp4 [--box x,y,w,h] [--start s] [--end s] [--kind auto|in|loop|out] [--fill #rrggbb] [--out 폴더] [--name 이름]
"""
import hashlib, json, math, os
import numpy as np
from . import vid, measure as M, track as T, fit as FT, anim as AN, extra as EX

TOOL = 'text-motion-clone 1.0'
K_GLYPH = 0.922          # 한글 글자 잉크 높이 / 글자 크기 (테두리 빼고), 앱 그림으로 잰 값
CY_OFF = 0.04            # 잉크 가운데가 요소 가운데보다 위인 정도 (글자 크기 배수)
CH = ['tx', 'ty', 'sx', 'sy', 'r', 'op', 'bl', 'cp', 'ls', 'gw', 'rgb', 'cr', 'cg', 'cb']
REST = {'tx': 0.0, 'ty': 0.0, 'sx': 1.0, 'sy': 1.0, 'r': 0.0, 'op': 1.0, 'bl': 0.0, 'cp': 1.0, 'ls': 0.0, 'gw': 1.0, 'rgb': 0.0, 'cr': 1.0, 'cg': 1.0, 'cb': 1.0}


# ---------------- 그림 옮기기 ----------------

def sample(img, X, Y):
    """양선형으로 화소 값 (밖은 0). img [H,W] 또는 [H,W,C]."""
    H, W = img.shape[:2]
    x0 = np.floor(X).astype(int); y0 = np.floor(Y).astype(int); fx = X - x0; fy = Y - y0
    out = 0
    for dy, wy in ((0, 1 - fy), (1, fy)):
        for dx, wx in ((0, 1 - fx), (1, fx)):
            xi = x0 + dx; yi = y0 + dy; ok = (xi >= 0) & (xi < W) & (yi >= 0) & (yi < H)
            v = img[np.clip(yi, 0, H - 1), np.clip(xi, 0, W - 1)]
            w = (wx * wy * ok)
            out = out + (v * (w[..., None] if img.ndim == 3 else w))
    return out


def warp(img, m, cx, cy):
    """요소 가운데 (cx, cy) 기준으로 행렬 m(캔버스 순서 a,b,c,d,e,f)을 걸어 옮긴 그림."""
    a, b, c, d, e, f = m
    det = a * d - b * c
    if abs(det) < 1e-9:
        return np.zeros_like(img)
    H, W = img.shape[:2]
    Y, X = np.mgrid[0:H, 0:W].astype(np.float64)
    u = X - cx - e; v = Y - cy - f
    sx = (d * u - c * v) / det; sy = (-b * u + a * v) / det
    return sample(img, sx + cx, sy + cy)


def wipe_at(t, cp, d, soft):
    """드러내기 가림막 (앱 motionfx.js의 wipe와 같은 기울기): 상자 안 자리 t(0~1)의 보이는 정도."""
    s = max(0.001, soft); st = []
    stop = lambda u, a: st.append((min(1.0, max(0.0, u)), a))
    if d == 'center':
        e = cp * (1 + s) * 0.5; a = 0.5 - e; b = a + s * 0.5
        for u, al in ((0, 0), (a, 0), (b, 1), (1 - b, 1), (1 - a, 0), (1, 0)):
            stop(u, al)
    else:
        e = cp * (1 + s)
        if d in ('rtl', 'btt'):
            stop(1 - e, 0); stop(1 - (e - s), 1)
        else:
            stop(e - s, 1); stop(e, 0)
    st.sort(key=lambda x: x[0])
    xs = np.array([u for u, _ in st]); ys = np.array([a for _, a in st], float)
    return np.interp(t, xs, ys) if len(set(xs)) == len(xs) else _interp_dup(t, xs, ys)


def _interp_dup(t, xs, ys):
    t = np.asarray(t, float); out = np.empty_like(t)
    for i, v in np.ndenumerate(t):
        if v <= xs[0]:
            out[i] = ys[0]
        elif v >= xs[-1]:
            out[i] = ys[-1]
        else:
            j = next(j for j in range(len(xs) - 1) if xs[j] <= v <= xs[j + 1])
            out[i] = ys[j] + (ys[j + 1] - ys[j]) * (v - xs[j]) / (xs[j + 1] - xs[j]) if xs[j + 1] > xs[j] else ys[j + 1]
    return out


def wipe_mask(shape, x0, y0, w, h, o):
    H, W = shape; d = o.get('cpDir', 'ltr')
    if d in ('ttb', 'btt'):
        return np.repeat(wipe_at((np.arange(H) + 0.5 - y0) / h, o['cp'], d, o.get('cpSoft', 0.15))[:, None], W, 1)
    return np.repeat(wipe_at((np.arange(W) + 0.5 - x0) / w, o['cp'], d, o.get('cpSoft', 0.15))[None, :], H, 0)


# ---------------- 읽기 ----------------

def auto_box(path, info, start, end):
    F0, k0, _ = vid.read_frames(path, info, start, end, None, maxside=480)
    A0 = T.prepare(F0)[1]
    u = A0.max(0); u = u > 0.15 * u.max()
    ys, xs = np.where(u)
    if not len(xs):
        return None
    x0, x1, y0, y1 = xs.min() / k0, (xs.max() + 1) / k0, ys.min() / k0, (ys.max() + 1) / k0
    mh = 1.5 * (y1 - y0) + 8; mw = 0.3 * (x1 - x0) + mh
    return (max(0, x0 - mw), max(0, y0 - mh), min(info['w'], x1 + mw) - max(0, x0 - mw), min(info['h'], y1 + mh) - max(0, y0 - mh))


def times_of(path, info, start, end, n):
    try:
        ts = vid.frame_times(path, start, end)
    except Exception:
        ts = []
    if len(ts) >= n and n > 1:
        ts = np.array(ts[:n]) - ts[0]
        if np.all(np.diff(ts) > 0):
            return ts, bool(np.std(np.diff(ts)) > 0.15 / info['fps'])
    return np.arange(n) / info['fps'], False


def at_frame(ts, x):
    """소수 프레임 → 초 (앞뒤는 곧게 늘여요)."""
    n = len(ts); dt = (ts[-1] - ts[0]) / max(n - 1, 1) if n > 1 else 1 / 30
    if x <= 0:
        return ts[0] + x * dt
    if x >= n - 1:
        return ts[-1] + (x - n + 1) * dt
    i = int(x); return ts[i] + (ts[i + 1] - ts[i]) * (x - i)


# ---------------- 모양 ----------------

def _grow(m):
    o = m.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            o |= np.roll(np.roll(m, dy, 0), dx, 1)
    return o


def look_of(F, A, B, ref, fill_hint=None):
    """채움색·테두리(색, 두께)·글자 크기를 기준 프레임에서. 테두리는 채움 둘레를 한 겹씩 넓혀 가며 바탕과 다른 띠를 찾아요."""
    a = A[ref]; f = F[ref]; on = a > 0.25 * a.max()
    ys, xs = np.where(on)
    inkW = xs.max() - xs.min() + 1; inkH = ys.max() - ys.min() + 1
    fill, _ = M.fill_color(f, a, B)
    if fill_hint:
        fill = np.array([int(fill_hint[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    dfill = np.sqrt(((f - fill) ** 2).sum(-1)); dbg = np.sqrt(((f - B) ** 2).sum(-1))
    fm = on & (dfill < 0.2)
    if fm.sum() < 20:
        fm = on
    inside = fm; rings = []
    for d in range(1, 26):
        g = _grow(inside); ring = g & ~inside; inside = g
        if not ring.any():
            break
        rings.append((float(np.median(dbg[ring])), np.median(f[ring], 0), float(np.median(dfill[ring]))))
    stroke, w = None, 0.0
    if len(rings) >= 2:
        # 채움과 다르고 바탕과도 다른 띠가 몇 겹인지
        cnt = 0
        for k, (db, col, df) in enumerate(rings):
            if db > 0.05 and (df > 0.25 or k > 0):
                if k >= 2 and (np.abs(col - rings[1][1]).max() > 0.15 or db < 0.6 * rings[1][0]):
                    break          # 색이 바뀌거나 옅어지면 테두리가 아니라 후광이에요
                cnt += 1
            else:
                break
        cols = [c for (db, c, df) in rings[1:cnt]] or [rings[0][1]]
        col = np.median(np.array(cols), 0)
        if cnt >= 1 and np.sqrt(((col - fill) ** 2).sum()) > 0.25:
            stroke, w = col, cnt - 0.5
    # 채움 높이: 채움색에 얼마나 가까운지(0~1)의 줄별 최대값이 0.5를 넘는 곳 (흐린 가장자리도 반 화소 단위로)
    other = stroke if stroke is not None else np.median(B[on], 0)
    cov = np.clip(1 - dfill / max(float(np.sqrt(((fill - other) ** 2).sum())), 0.1), 0, 1) * on
    prof = cov.max(1); idx = np.where(prof >= 0.5)[0]
    def cross(i, j):   # i(안)에서 j(밖)로 0.5가 되는 곳
        a, b = prof[i], prof[j] if 0 <= j < len(prof) else 0.0
        return i + (j - i) * (a - 0.5) / max(a - b, 1e-6)
    fillH = cross(idx.max(), idx.max() + 1) - cross(idx.min(), idx.min() - 1)
    fs = max(4.0, fillH / K_GLYPH)
    sw = int(round(min(40, 2 * w / fs * 100))) if stroke is not None else 0
    return {'fill': fill, 'stroke': stroke, 'fs': fs, 'sw': sw, 'inkW': inkW + (2 * w if stroke is not None and not on[:, xs.min() - 1:xs.min()].any() else 0), 'inkH': inkH,
            'cx': (xs.min() + xs.max() + 1) / 2, 'cy': (ys.min() + ys.max() + 1) / 2}


def elem_size(L, inkw):
    fs = L['fs']; swp = fs * L['sw'] / 100; pad = swp + 4 * fs / 160
    return max(1.0, inkw - swp + 0.03 * fs) + 2 * pad, 1.25 * fs + 2 * pad


# ---------------- 값 모으기 ----------------

def row_vec(r, ew, eh):
    c = r.get('col')
    return [r['tx'] / ew * 100, r['ty'] / eh * 100, r['sx'], r['sy'], r['r'], min(1.2, max(0.0, r['op'])), r.get('bl', 0.0),
            r.get('cp', 1.0), r.get('ls', 0.0), r.get('gw', 1.0), r.get('rgb', 0.0)] + ([float(x) for x in c] if c is not None else [REST['cr'], REST['cg'], REST['cb']])


def samples_in(rows, t_of, t0, t1, ew, eh, gone_start):
    """나타나기: 진행도 0(t0)~1(t1) 사이 프레임 값 + 양 끝."""
    P, V = [], []
    for i, r in enumerate(rows):
        p = (t_of(i) - t0) / (t1 - t0)
        if 0 < p < 1 and r['m'] > 0.0:
            P.append(p); V.append(row_vec(r, ew, eh))
    if len(V) >= 2:
        v0 = [V[0][c] + (V[0][c] - V[1][c]) * P[0] / max(P[1] - P[0], 1e-6) for c in range(len(CH))]
    else:
        v0 = list(V[0]) if V else [REST[c] for c in CH]
    v0[2] = max(0.02, v0[2]); v0[3] = max(0.02, v0[3]); v0[6] = min(max(0.0, v0[6]), 1.5 * max([v[6] for v in V] + [0.0])); v0[7] = min(1.0, max(0.0, v0[7])); v0[9] = max(0.0, v0[9]); v0[10] = max(0.0, v0[10])
    for c in (11, 12, 13):
        v0[c] = min(1.0, max(0.0, v0[c]))
    if gone_start:
        v0[5] = 0.0
    v0[5] = min(1.2, max(0.0, v0[5]))
    return np.array([0.0] + P + [1.0]), np.array([v0] + V + [[REST[c] for c in CH]])


def pool(P, V, n):
    """여러 글자의 (진행도, 값)을 고른 간격 n칸으로 평균."""
    P = np.asarray(P); V = np.asarray(V)
    g = np.linspace(0, 1, n); out = []
    for k, q in enumerate(g):
        h = 0.5 / (n - 1)
        sel = np.abs(P - q) <= h + 1e-9
        if k in (0, n - 1):
            sel = P == q if (P == q).any() else sel
        out.append(V[sel].mean(0) if sel.any() else None)
    keep = [i for i, v in enumerate(out) if v is not None]
    return g[keep], np.array([out[i] for i in keep])


# ---------------- 새 칸 ----------------

def measure_new(F, A, B, rows, ref, L, ew, eh, PY, k, R_c):
    """드러내기·채움색·색 번짐·자간·후광을 재서 rows에 넣어요. 돌려주는 것: 움직임 전체 값(cpDir, cpSoft)·모양(glow)."""
    out = {}; n = len(F)
    # 드러내기: 대부분의 바뀌는 프레임이 같은 방향으로 '닦인' 모양이면
    W = EX.wipe_scan(A, ref); wd = EX.wipe_decide(W, A, ref)
    if wd:
        softs = []
        for f, w in enumerate(W):
            r = rows[f]
            if w and w['dir'] == wd:
                if wd in ('ltr', 'rtl', 'ttb', 'btt'):
                    size, lo_e = (ew, L['cx'] - ew / 2) if wd in ('ltr', 'rtl') else (eh, PY - eh / 2)
                    half = w['lo'] + (w['pos'] if wd in ('ltr', 'ttb') else w['len'] - w['pos'])
                    e_half = (half - lo_e) / size if wd in ('ltr', 'ttb') else (lo_e + size - half) / size
                    s = w['ramp'] / size; cp = (e_half + s / 2) / (1 + s)
                else:
                    s = 2 * w['ramp'] / ew; e = w['pos'] / ew + s / 4; cp = 2 * e / (1 + s)
                softs.append(s)
                r.update({'tx': 0.0, 'ty': 0.0, 'sx': 1.0, 'sy': 1.0, 'r': 0.0, 'bl': 0.0, 'op': 1.0, 'cp': float(min(1, max(0, cp)))})
            else:
                r.update({'tx': 0.0, 'ty': 0.0, 'sx': 1.0, 'sy': 1.0, 'r': 0.0, 'bl': 0.0, 'op': 1.0, 'cp': None})
        # 닦인 모양을 못 잡은 프레임은 앞뒤에서 이어요 (잉크가 거의 없으면 0, 다 있으면 1)
        known = [(f, r['cp']) for f, r in enumerate(rows) if r['cp'] is not None]
        for f, r in enumerate(rows):
            if r['cp'] is None:
                mm = r['m']
                if mm <= 0.02 or mm >= 0.98 or not known:
                    r['cp'] = 1.0 if mm >= 0.5 else 0.0
                else:
                    r['cp'] = float(np.interp(f, [x for x, _ in known], [v for _, v in known]))
        out['cpDir'] = wd; out['cpSoft'] = float(np.clip(np.median(softs), 0.01, 1.0)) if softs else 0.15
    # 채움색
    cols = EX.fill_track(F, A, B, rows, ref)
    fref = cols[ref] if cols[ref] is not None else L['fill']
    dev = [float(np.abs(c - fref).max()) for f, c in enumerate(cols) if c is not None and rows[f]['op'] >= 0.6 and rows[f].get('bl', 0) < 1.0]
    if sum(d > 0.12 for d in dev) >= 2:
        on = A[ref] > 0.25 * A[ref].max(); Bm = np.median(B[on], 0)
        last = fref
        for f, r in enumerate(rows):
            c = cols[f] if cols[f] is not None else last; last = c
            r['col'] = c
            cf = np.sqrt(((c - Bm) ** 2).sum()) / max(np.sqrt(((fref - Bm) ** 2).sum()), 1e-6)
            if cf > 0.2:
                r['op'] = min(1.2, r['op'] / cf)
    # 색 번짐
    for r, v in zip(rows, EX.chroma(F, B, A, ref, [r['op'] for r in rows])):
        r['rgb'] = v
        if v > 1.0:
            r['bl'] = 0.0      # 번진 색 띠를 흐림으로 잘못 읽지 않게
    # 자간 (줄 전체에서만)
    spans, _ = T.glyph_windows(A, ref, L['inkH'])
    sp = EX.spacing(A, ref, max(2, int(round(L['inkW'] / L['fs']))), L['fs'])   # 글자 수: 한글은 한 글자 폭이 글자 크기쯤
    if sp and not wd:
        vals = [s for s, r in zip(sp, rows) if s and r['op'] >= 0.6 and r.get('bl', 0) < 1.0]
        big = [s for s in vals if abs(s[0]) > 0.03]
        if len(big) >= 2 and all(abs(s[1] - 1) < 0.08 for s in big):
            # 글자 무게가 고르지 않으면 자간이 넓어질 때 무게중심도 옮겨 보여요: 그 몫을 빼요
            on = A[ref] > 0.25 * A[ref].max(); xsn = np.where(on.any(0))[0]
            bias = R_c[0] - (xsn.min() + xsn.max() + 1) / 2
            for r, s in zip(rows, sp):
                if s:
                    r['ls'] = float(s[0]); r['sx'] = 1.0; r['tx'] = r['tx'] - r['ls'] * bias
    # 후광: 기준 모습에 후광이 있고, 움직이는 동안 그 크기가 뚜렷이 바뀌면 gw로 재요 (가만히 있는 옅은 후광은 테두리·흐림과 가리기 어려워 넣지 않아요)
    H0 = EX.halo(F[ref], B, A[ref])
    g0 = EX.glow_of(H0['M'], L['fs']) if H0 else 0.0
    if g0 >= 3:
        bc = np.median(B.reshape(-1, 3), 0)
        # 후광이 커지면 잉크 양도 늘어나 보여요: 진하기는 글자 속(채움)의 밝기로 따로 재요
        core = A[ref] > 0.6 * A[ref].max()
        for _ in range(2):
            core = core & ~EX._grow(~core)
        ops = {}
        if core.sum() > 30:
            u = F[ref][core].mean(0) - bc; u = u / max(np.linalg.norm(u), 1e-6)
            c0 = float(((F[ref][core] - bc) @ u).mean())
            if c0 > 0.05:
                ops = {f: float(np.clip(((F[f][core] - bc) @ u).mean() / c0, 0, 1)) for f in range(n)}
        opf = lambda f: ops.get(f, rows[f]['op'])
        Hs = {f: EX.halo(F[f], B, A[f]) for f, r in enumerate(rows) if opf(f) >= 0.35 and f != ref and r.get('bl', 0) < 1.0}
        gw = {f: (EX.glow_of(h['M'] / max(opf(f), 0.2), L['fs']) / g0) if h else 0.0 for f, h in Hs.items()}
        if gw and max(gw.values()) >= 1.5:
            for f, r in enumerate(rows):
                if f != ref and f in ops:
                    r['op'] = ops[f]
            # 후광이 잉크 모양을 부풀려요: 자리·크기도 채움 부분만 보고 다시 재요
            def fm(f, th):
                m = ((F[f] - bc) @ u) > th
                if m.sum() < 30:
                    return None
                ys, xs = np.nonzero(m)
                return xs.mean(), ys.mean(), xs.std(), ys.std()
            m0 = fm(ref, 0.5 * c0) if ops else None
            for f, r in enumerate(rows):
                if f != ref and m0 and r['op'] >= 0.35 and abs(r.get('r', 0)) < 2:
                    mf = fm(f, 0.5 * c0 * r['op'])
                    if mf:
                        r['tx'], r['ty'] = mf[0] - m0[0], mf[1] - m0[1]
                        r['sx'], r['sy'] = mf[2] / m0[2], mf[3] / m0[3]
            for f, v in gw.items():
                rows[f]['gw'] = v
            # 너무 옅어서 못 읽은 앞쪽 프레임은 가장 가까이 읽은 값을 그대로 써요
            known = sorted(gw)
            for f, r in enumerate(rows):
                if f != ref and f not in gw and r['op'] > 0.02:
                    near = min(known, key=lambda k: abs(k - f)); r['gw'] = rows[near]['gw']
            # 후광 색: 가장 넓게 번진 프레임에서, 바탕과 섞인 만큼을 되돌려요
            top = max([h for h in Hs.values() if h] + [H0], key=lambda h: h['M'])
            d = top['color'] - bc
            al = max([d[i] / (1 - bc[i]) for i in range(3) if d[i] > 1e-3] + [-d[i] / bc[i] for i in range(3) if d[i] < -1e-3 and bc[i] > 1e-3] + [1e-3])
            out['glow'] = int(round(min(40, g0)))
            out['glowColor'] = M.hexc(np.clip(bc + d / max(al, 0.05), 0, 1))
    return out


# ---------------- 주 흐름 ----------------

def run(path, box=None, start=None, end=None, kind='auto', fill=None, out='.', name=None, log=print):
    info = vid.probe(path)
    if box is None:
        box = auto_box(path, info, start, end)
    F, k, box = vid.read_frames(path, info, start, end, box)
    n = len(F)
    ts, vfr = times_of(path, info, start, end, n)
    t_of = lambda x: at_frame(ts, x)
    fps = (n - 1) / (ts[-1] - ts[0]) if n > 1 and ts[-1] > ts[0] else info['fps']
    B, A, how, A0 = T.prepare(F, None if not fill else np.array([int(fill[i:i + 2], 16) / 255 for i in (1, 3, 5)]))
    D = T.decide(A, kind, A0)
    ref = D['ref']
    u = np.median((F[ref] - B)[A[ref] > 0.5 * A[ref].max()], 0); u = u / max(np.linalg.norm(u), 1e-6)
    S = ((F - B[None]) @ u).astype(np.float32)          # 부호 있는 잉크 (채움색 쪽)
    R, rows = T.track(A, ref, A0=A0, S=S)
    L = look_of(F, A, B, ref, fill)
    ew, eh = elem_size(L, L['inkW'])
    PY = L['cy'] + CY_OFF * L['fs']
    for c, v in zip(('cr', 'cg', 'cb'), L['fill']):
        REST[c] = float(v)
    extra = measure_new(F, A, B, rows, ref, L, ew, eh, PY, k, R['c'])

    def whole_pivot():
        nonlocal PY
        PV = T.find_pivot(rows, R['c'], (L['cx'], PY), 0.12 * L['fs'])
        T.pivot_fix(rows, R['c'], PV)
        L['cx'], PY = float(PV[0]), float(PV[1])
    gpiv = []
    note = list(D['note'])
    per, gap, gl = None, 0.0, None
    tol_px = 0.6
    if D['kind'] == 'in':
        t0f = T.onset_from(rows, D['f1'], 1); gone = rows[D['f1']]['raw'] <= 0.6
        # 글자마다 시간 차가 있는지
        spans, wins = T.glyph_windows(A, ref, L['inkH'])
        if len(wins) >= 3 and 'cpDir' not in extra:
            G = [T.track(A, ref, win=w, A0=A0, S=S) for w in wins]
            for g, sp in zip(G, spans):
                pv = T.find_pivot(g[1], g[0]['c'], ((sp[0] + sp[1]) / 2, PY), 0.12 * L['fs'])
                T.pivot_fix(g[1], g[0]['c'], pv); gpiv.append(pv)
            curves = [np.array([min(1.5, r['m']) for r in g[1]]) for g in G]
            sh = T.glyph_shift(curves, n)
            ng = len(sh); best = None
            for order in ('ltr', 'rtl', 'center'):   # 글자 순서: 어느 순서표와 가장 곧게 맞는지
                rk = np.array([i if order == 'ltr' else ng - 1 - i if order == 'rtl' else math.floor(abs(i - (ng - 1) / 2)) for i in range(ng)], float)
                if np.ptp(rk) == 0:
                    continue
                slope, icpt = np.polyfit(rk, sh, 1); res = np.abs(np.array(sh) - (slope * rk + icpt)).max()
                if slope > 0 and (best is None or res < best[0] - 1e-6):
                    best = (res, order, rk, slope)
            res, order, rk, slope = best or (9e9, 'ltr', np.arange(ng, dtype=float), 0.0)
            if os.environ.get('TMC_DEBUG'):
                print('glyph shifts', np.round(sh, 2), order, round(slope, 2), round(res, 2))
            if slope >= 0.4 and res <= max(1.0, 0.35 * slope * rk.max() / 2):
                per = 'each'; gl = (G, wins, spans, slope, order, rk)
        if per == 'each':
            G, wins, spans, slope, order, rk = gl
            g0 = int(np.argmin(rk))                       # 가장 먼저 나오는 글자
            f1g = next((i for i, r in enumerate(G[g0][1]) if r['raw'] > 0.004), D['f1'])
            gone = G[g0][1][f1g]['raw'] <= 0.6
            gsec = slope / fps
            # 시작 시각: 글자마다 잰 시작에서 순서만큼 늦은 몫을 빼고 가운데 값 (한 글자만 보면 1프레임쯤 흔들려요)
            st = []
            for gi, g in enumerate(G):
                fg = next((i for i, r in enumerate(g[1]) if r['raw'] > 0.004), None)
                if fg is not None:
                    st.append(t_of(T.onset_from(g[1], fg, 1)) - rk[gi] * gsec)
            t0 = float(np.median(st)) if st else t_of(T.onset_from(G[g0][1], f1g, 1))
            t_end0 = t_of(D['fb']) - gsec * rk.max()
            ad = max(t_end0 - t0, 1.5 / fps)
            Pall, Vall = [], []
            for gi, (g, sp) in enumerate(zip(G, spans)):
                gw_, gh_ = elem_size(L, sp[1] - sp[0])
                P, V = samples_in(g[1], t_of, t0 + rk[gi] * gsec, t0 + rk[gi] * gsec + ad, gw_, gh_, gone)
                Pall += list(P); Vall += list(V)
            P, V = pool(Pall, Vall, max(4, int(round(ad * fps)) + 1))
            gap = gsec; dur = ad
            ew_m, eh_m = elem_size(L, np.mean([s[1] - s[0] for s in spans]))
        else:
            whole_pivot()
            t0 = t_of(t0f); t1 = t_of(D['fb']); dur = max(t1 - t0, 1.5 / fps)
            P, V = samples_in(rows, t_of, t0, t0 + dur, ew, eh, gone)
            ew_m, eh_m = ew, eh
        place_t0 = t0; place_dur = ts[-1] - t0 + 1.0
    elif D['kind'] == 'out':
        whole_pivot()
        tend_f = T.onset_from(rows, D['fl'], -1)
        fa = t_of(D['fa']); tend = t_of(tend_f); dur = max(tend - fa, 1.5 / fps)
        gone = rows[D['fl']]['raw'] <= 0.6 or tend_f > D['fl']
        # 거꾸로 돌리면 나타나기와 같아요
        rv = rows[::-1]; tr = lambda i: -t_of(n - 1 - i)
        P, V = samples_in(rv, tr, -tend, -fa, ew, eh, gone)
        P = 1 - P[::-1]; V = V[::-1]
        ew_m, eh_m = ew, eh
        place_t0 = ts[0]; place_dur = tend - ts[0]
    else:
        whole_pivot()
        Tp = D['T']; dur = Tp / fps; fa = t_of(D['fa'])
        P, V = [], []
        for i, r in enumerate(rows):
            P.append(((t_of(i) - fa) / dur) % 1.0); V.append(row_vec(r, ew, eh))
        o = np.argsort(P); P = np.array(P)[o]; V = np.array(V)[o]
        P, V = pool(list(P) + [1.0], list(V) + [V[0]], max(4, int(round(Tp)) + 1))
        V[0] = [REST[c] if c != 'op' else V[0][5] for c in CH]; V[-1] = V[0]
        ew_m, eh_m = ew, eh
        place_t0 = fa - math.ceil((fa - ts[0]) / dur) * dur; place_dur = ts[-1] - place_t0 + 1.0
    # 쓰는 칸만 남기기
    tol = np.array([tol_px / ew_m * 100, tol_px / eh_m * 100, 0.012, 0.012, 0.6, 0.03, 0.4, 0.03, 0.01, 0.08, 0.5, 0.03, 0.03, 0.03])
    rest = np.array([REST[c] for c in CH])
    # 떨림(잡음)이 큰 칸은 허용 오차를 넓혀요: 이웃 세 값의 2차 차이 가운데 값으로 잡음 크기를 어림해요
    if len(V) >= 5:
        dd = np.abs(V[2:] - 2 * V[1:-1] + V[:-2])
        tol = np.maximum(tol, 2.0 * np.median(dd, 0))
    act = [bool(np.abs(V[:, c] - rest[c]).max() > 1.5 * tol[c]) for c in range(len(CH))]
    act[6] = act[6] and V[:, 6].max() > 1.0
    act[7] = act[7] and 'cpDir' in extra
    if any(act[11:14]):
        act[11:14] = [True] * 3
    for c in range(len(CH)):
        if not act[c]:
            V[:, c] = rest[c]
    same_s = act[2] and act[3] and np.abs(V[:, 2] - V[:, 3]).max() < tol[2]
    if same_s:
        V[:, 2] = V[:, 3] = (V[:, 2] + V[:, 3]) / 2
    kfs = FT.keyframes(P, V, tol)
    ferr = FT.max_error(P, V, kfs, tol)
    base = min(info['w'], info['h']) / 1000
    geo = any(act[:5])
    kf = []
    for i, e in kfs:
        fr = {}
        if geo:
            fr['_t'] = True
            if act[0]: fr['tx'] = [round(float(V[i, 0]), 2), '%']
            if act[1]: fr['ty'] = [round(float(V[i, 1]), 2), '%']
            if act[2]: fr['sx'] = round(float(V[i, 2]), 4)
            if act[3]: fr['sy'] = round(float(V[i, 3]), 4)
            if act[4]: fr['r'] = round(float(V[i, 4]), 2)
        if act[5]: fr['op'] = round(float(min(1, max(0, V[i, 5]))), 3)
        if act[6]: fr['bl'] = round(float(V[i, 6] / k / base), 2)
        if act[7]: fr['cp'] = round(float(min(1, max(0, V[i, 7]))), 3)
        if act[8]: fr['ls'] = round(float(V[i, 8]), 3)
        if act[9]: fr['gw'] = round(float(max(0, V[i, 9])), 2)
        if act[10]: fr['rgb'] = round(float(max(0, V[i, 10]) / k / base), 2)
        if act[11]: fr['col'] = M.hexc(V[i, 11:14])
        if e is not None:
            fr['ease'] = [round(x, 3) for x in e]
        kf.append([round(float(P[i]), 4), fr])
    mid = 'k' + hashlib.sha1((os.path.basename(path) + json.dumps(kf)).encode()).hexdigest()[:6]
    key = 'my:%s@1' % mid
    kname = {'in': '나타날 때', 'loop': '있는 동안', 'out': '사라질 때'}[D['kind']]
    nm = (name or '따온 움직임')[:30]
    motion = {'origin': 'center', 'ease': [0.25, 0.1, 0.25, 1], 'kf': kf}
    if act[7]:
        motion['cpDir'] = extra['cpDir']; motion['cpSoft'] = round(extra['cpSoft'], 3)
    slot = {'in': 'ain', 'loop': 'aloop', 'out': 'aout'}[D['kind']]
    look = {'color': M.hexc(L['fill']), 'sc': M.hexc(L['stroke']) if L['stroke'] is not None else '#000000', 'sw': L['sw'], 'bold': True,
            'glow': extra.get('glow', 0), 'box': False, 'tfx': '', 'ain': None, 'aloop': None, 'aout': None}
    if extra.get('glowColor'):
        look['glowColor'] = extra['glowColor']
    if per:
        look['per'] = per; look['gap'] = round(gap, 3); look['order'] = gl[4]
    look[slot] = {'n': key, 'd': round(dur, 3)}
    for s in ('ain', 'aloop', 'aout'):
        if look[s] is None:
            del look[s]
    # 화면 자리 (원본 화소 → %)
    cxo = box[0] + L['cx'] / k; cyo = box[1] + PY / k
    place = {'x': round(cxo / info['w'] * 100, 2), 'y': round(cyo / info['h'] * 100, 2), 'fs': round(L['fs'] / k / min(info['w'], info['h']) * 100, 2),
             't0': round(place_t0 + (start or 0), 3), 'dur': round(place_dur, 3)}
    # ---- 검사: 기준 모습을 맞춘 값으로 옮겨 그려 견주기 ----
    Rm = AN.prep(motion)
    amax = A[ref].max(); on_thr = 0.25 * amax
    Dif = F[ref] - B
    if per == 'each':
        parts = []
        for gi, (w0, w1) in enumerate(wins):
            ga = np.zeros_like(A[ref]); ga[:, w0:w1] = A[ref][:, w0:w1]
            gd = np.zeros_like(Dif); gd[:, w0:w1] = Dif[:, w0:w1]
            gw_, gh_ = elem_size(L, spans[gi][1] - spans[gi][0])
            parts.append((ga, gd, gpiv[gi][0], gpiv[gi][1], gw_, gh_, gl[5][gi] * gap))
    else:
        parts = [(A[ref], Dif, L['cx'], PY, ew, eh, 0.0)]

    def predict(i, rgb=False):
        t = t_of(i)
        acc = np.zeros_like(Dif if rgb else A[ref])
        for ga, gd, cx, cy, gw_, gh_, dl in parts:
            if D['kind'] == 'in':
                p = (t - place_t0 - dl) / dur
                if p < 0:
                    continue
                p = min(p, 1.0)
            elif D['kind'] == 'out':
                p = (t - (t_of(D['fa']))) / dur
                if p >= 1:
                    continue
                p = max(p, 0.0)
            else:
                p = ((t - place_t0) / dur) % 1.0
            o = AN.anim_at(motion, p, gw_, gh_, base * k, Rm)
            mtx = AN.apply_matrix(o)
            src = gd if rgb else ga
            if o.get('cp', 1.0) < 0.999:      # 드러내기: 요소 상자 안에서 cp만큼만 보여요
                src = src * wipe_mask(src.shape[:2], cx - gw_ / 2, cy - gh_ / 2, gw_, gh_, o)[(...,) + ((None,) if src.ndim == 3 else ())]
            img = warp(src, mtx, cx, cy) * o['op']
            if o.get('bl', 0) > 0.3:
                img = M.gauss(img, o['bl'])
            acc = acc + img
        return acc
    ious = []
    for i in range(n):
        pa = predict(i) > on_thr; ma = A[i] > on_thr
        u = (pa | ma).sum()
        ious.append(float((pa & ma).sum() / u) if u else 1.0)
    # ---- 기록 ----
    os.makedirs(out, exist_ok=True)
    stem = os.path.splitext(os.path.basename(path))[0]
    with open(os.path.join(out, stem + '.frames.csv'), 'w') as f:
        f.write('frame,t,mass,tx_px,ty_px,sx,sy,r,op,bl_px,iou\n')
        for i, r in enumerate(rows):
            f.write('%d,%.4f,%.4f,%.3f,%.3f,%.4f,%.4f,%.3f,%.4f,%.3f,%.4f\n' % (i, t_of(i), r['m'], r['tx'], r['ty'], r['sx'], r['sy'], r['r'], r['op'], r.get('bl', 0), ious[i]))
    src = {'tool': TOOL, 'fps': round(fps, 3), 'frames': n, 'fitError': round(ferr, 3), 'iou': round(float(np.mean(ious)), 4),
           'place': place, 'box': [round(float(x), 1) for x in box], 'notes': '; '.join(note)}
    if vfr:
        src['vfr'] = True
    J = {'format': 'pote-look', 'version': 1, 'name': nm, 'look': look,
         'motions': {key: {'name': nm, 'kind': D['kind'], **motion}}, 'source': src}
    jpath = os.path.join(out, stem + '.potelook.json')
    with open(jpath, 'w') as f:
        json.dump(J, f, ensure_ascii=False, indent=1)
    u = A.max(0) > 0.1 * A.max(); yy, xx = np.where(u)
    mg = int(0.25 * L['fs']) + 4
    crop = (max(0, yy.min() - mg), min(F.shape[1], yy.max() + mg + 1), max(0, xx.min() - mg), min(F.shape[2], xx.max() + mg + 1)) if len(yy) else (0, F.shape[1], 0, F.shape[2])
    sheets = write_sheets(F, B, predict, D, ref, n, out, stem, crop)
    # ---- 요약 (60줄 이내) ----
    lines = ['클립 %s  %dx%d  %.3gfps  프레임 %d%s' % (os.path.basename(path), info['w'], info['h'], fps, n, '  (간격 고르지 않음)' if vfr else ''),
             '글자 영역 x=%d y=%d w=%d h=%d  (줄인 배율 %.3f)  바탕: %s' % (*[int(x) for x in box], k, how),
             '종류 %s (%s)  기준 프레임 %d' % (D['kind'], kname, ref),
             '시작 %.3fs  길이 %.3fs%s' % (place['t0'], dur, ('  글자마다 %.3fs 차이 (%d글자)' % (gap, len(wins))) if per else ''),
             '모양: 글자 %s  테두리 %s %d  크기(짧은 쪽 %%) %.2f  자리 x %.1f%% y %.1f%%' % (look['color'], look['sc'], look['sw'], place['fs'], place['x'], place['y']),
             '키프레임 %d개 (쓰는 칸: %s)  맞춤 오차 %.2f배' % (len(kf), ','.join(c for c, a in zip(CH, act) if a) or '없음', ferr)]
    for p, fr in kf[:14]:
        lines.append('  %.3f  ' % p + ' '.join('%s=%s' % (c, (fr[c][0] if isinstance(fr[c], list) else fr[c])) for c in CH if c in fr) + ('  ease=%s' % fr['ease'] if 'ease' in fr else ''))
    lo = sorted(range(n), key=lambda i: ious[i])[:3]
    lines.append('겹침(IoU) 평균 %.3f  가장 낮은 프레임 %s' % (np.mean(ious), ', '.join('%d:%.2f' % (i, ious[i]) for i in lo)))
    for t in note:
        lines.append('참고: ' + t)
    lines.append('꾸밈 파일 ' + jpath)
    lines.append('모아 찍기 ' + ', '.join(sheets) + '  /  숫자 ' + os.path.join(out, stem + '.frames.csv'))
    for l in lines[:60]:
        log(l)
    return J, {'ious': ious, 'kind': D['kind'], 'dur': dur, 'gap': gap, 'per': per, 'place': place, 'fps': fps, 'ferr': ferr, 'jpath': jpath, 'sheets': sheets}


# ---------------- 모아 찍기 ----------------

def _img(a):
    return np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8)


def write_sheets(F, B, predict, D, ref, n, out, stem, crop, cell_long=380):
    from PIL import Image, ImageDraw
    y0, y1, x0, x1 = crop
    F = F[:, y0:y1, x0:x1]; B = B[y0:y1, x0:x1]; pred0 = predict
    predict = lambda i, rgb=False: pred0(i, rgb)[y0:y1, x0:x1]
    H, W = F.shape[1:3]
    s = min(1.0, cell_long / max(W, H)); cw, chh = max(1, int(W * s)), max(1, int(H * s))

    def cell(a):
        return Image.fromarray(_img(a)).resize((cw, chh), Image.LANCZOS)
    # ① 훑어보기 4×3
    picks = np.linspace(0, n - 1, 12).round().astype(int)
    sh = Image.new('RGB', (cw * 4, (chh + 14) * 3), (20, 20, 20)); dr = ImageDraw.Draw(sh)
    for j, i in enumerate(picks):
        x, y = (j % 4) * cw, (j // 4) * (chh + 14)
        sh.paste(cell(F[i]), (x, y + 14)); dr.text((x + 3, y + 1), '#%d' % i, fill=(230, 230, 230))
    p1 = os.path.join(out, stem + '.overview.png'); sh.save(p1)
    # ② 원본(위)과 재현(아래) 6칸 — 움직이는 구간에서 고르게
    if D['kind'] == 'in':
        a, b = 0, int(round(D['fb']))
    elif D['kind'] == 'out':
        a, b = int(D['fa']), min(n - 1, D['fl'] + 1)
    else:
        a, b = 0, min(n - 1, int(math.ceil(D['T'])))
    cols = 6; picks = np.linspace(a, b, cols).round().astype(int)
    cw2 = min(cw, 1560 // cols); s2 = cw2 / cw; ch2 = max(1, int(chh * s2))
    sh = Image.new('RGB', (cw2 * cols, (ch2 + 14) * 2), (20, 20, 20)); dr = ImageDraw.Draw(sh)
    for j, i in enumerate(picks):
        pr = B + predict(i, rgb=True)
        for row, im in enumerate((F[i], pr)):
            sh.paste(Image.fromarray(_img(im)).resize((cw2, ch2), Image.LANCZOS), (j * cw2, row * (ch2 + 14) + 14))
        dr.text((j * cw2 + 3, 1), '#%d top=clip bottom=copy' % i if j == 0 else '#%d' % i, fill=(230, 230, 230))
    p2 = os.path.join(out, stem + '.compare.png'); sh.save(p2)
    return [p1, p2]
