"""프레임마다 줄 전체와 글자마다의 움직임을 재고, 동작 종류(나타날 때·있는 동안·사라질 때)와 시각을 정해요."""
import math
import numpy as np
from . import measure as M

GEO = ['tx', 'ty', 'sx', 'sy', 'r', 'bl']


def key_ink(F, fill=None):
    """바탕을 못 구할 때(글자가 늘 보일 때): 글자 채움색에 가까운 정도를 잉크로. 채움색은 '어두운 테두리 옆 밝은 칸'의 가운데 값."""
    Med = np.median(F, 0)
    if fill is None:
        sm = M.stroke_mask(Med)
        if sm.sum() > 50:
            fill = np.median(Med[sm], 0)
        else:
            y = Med @ np.array([0.299, 0.587, 0.114], np.float32); fill = np.median(Med[y >= np.percentile(y, 99.5)], 0)
    A0 = np.clip(1 - np.sqrt(((F - fill) ** 2).sum(-1)) / 0.35, 0, 1).astype(np.float32)
    t = (np.median(A0, 0) > 0.15); rr = np.where(t.any(1))[0]
    rad = max(3, int(0.45 * (rr.max() - rr.min() + 1))) if len(rr) else 3     # 후광·색 번짐까지 덮게 글자 높이의 반쯤 넓혀서 바탕을 메워요
    m = np.clip(M.box_blur(t.astype(np.float32), rad) * 6, 0, 1)
    num = M.gauss(Med * (1 - m)[..., None], 6); den = M.gauss((1 - m), 6)[..., None]
    B = np.where(den > 0.05, num / np.maximum(den, 1e-6), Med)
    return B, A0


def prepare(F, fill=None):
    B, how = M.background(F)
    if how == 'median':
        B, A0 = key_ink(F, fill); how = 'fill-key'
    else:
        A0 = M.ink(F, B).astype(np.float32)
    thr = max(0.04, float(np.percentile(A0, 60)) * 3)
    A = np.where(A0 > thr, A0 - thr, 0).astype(np.float32)
    return B, A, how, A0


def _mat(r):
    a = math.radians(r['r']); c, s = math.cos(a), math.sin(a)
    return np.array([[c * r['sx'], -s * r['sy']], [s * r['sx'], c * r['sy']]])


def find_pivot(rows, cref, P0, lim):
    """커지고 도는 축(요소 가운데)을 움직임에서 찾아요: 옮김(t)이 가장 작아지는 P (P0에서 lim 안, 기본은 P0 쪽으로 당김)."""
    cref = np.asarray(cref, float); P0 = np.asarray(P0, float)
    AtA = np.eye(2) * 1e-3; Atb = AtA @ P0
    w_all = 0.0
    for r in rows:
        if not r['ok'] or r['m'] < 0.3:
            continue
        Bm = _mat(r) - np.eye(2); w = min(1.0, r['m'])
        a = np.array([r['tx'], r['ty']]) - Bm @ cref       # t = a + Bm·P
        AtA += w * Bm.T @ Bm; Atb += -w * Bm.T @ a; w_all += w * (Bm ** 2).sum()
    if w_all < 0.05:
        return P0
    P = np.linalg.solve(AtA, Atb)
    d = P - P0; n = np.linalg.norm(d)
    return P0 + d * (lim / n) if n > lim else P


def pivot_fix(rows, cref, P):
    """잰 무게중심 이동에서 '요소 가운데(P)를 축으로 커지고 도는 데서 생긴 몫'을 빼 진짜 옮김(tx, ty)만 남겨요."""
    d = np.asarray(cref, float) - np.asarray(P, float)
    for r in rows:
        m = _mat(r) @ d
        r['tx'] = r['tx'] + d[0] - m[0]; r['ty'] = r['ty'] + d[1] - m[1]


def track(A, ref, lo_frac=0.08, win=None, A0=None, S=None):
    """기준 프레임 ref와 견줘 프레임마다 값. 잉크가 너무 적은 프레임은 모양 값을 앞뒤에서 이어 채워요."""
    n, H, W = A.shape
    x0, x1 = win or (0, W)
    sub = A[:, :, x0:x1]
    ys, xs = np.mgrid[0:H, x0:x1].astype(np.float64)
    R = M.moments(sub[ref], xs, ys)
    rows = []; Rr = None; tpl = None
    for i in range(n):
        Mi = M.moments(sub[i], xs, ys)
        m = Mi['m'] if Mi else 0.0
        s = M.solve(Mi, R) if Mi and m > lo_frac * R['m'] else None
        if s is not None and A0 is not None and s['bl'] > 1.5:   # 많이 흐리면: 흐린 기준과 직접 맞춰 흐림을 다시 재고, 문턱 없는 잉크로 크기를 구해요
            Z = S if S is not None else A0      # 부호 있는 잉크(채움색 쪽으로 얼마나)는 흐려도 합이 그대로라 진하기를 바로 재요
            if Rr is None:
                tpl = Z[ref][:, x0:x1] - np.median(Z[ref][:, x0:x1]); Rr = M.moments(np.abs(tpl), xs, ys)
            tg = Z[i][:, x0:x1] - np.median(Z[i][:, x0:x1])
            sh = np.roll(np.roll(tpl, int(round(s['ty'])), 0), int(round(s['tx'])), 1)
            sg, opf = M.fit_blur(tg, sh, s['bl'])
            Mr = M.moments(np.clip(tg, 0, None) if S is not None else tg, xs, ys)
            if Mr and Rr:
                s2 = M.solve(Mr, Rr, fix=sg); s2['op'] = s['op']; s = s2
        rows.append({'m': m / R['m'], 'ok': s is not None, **(s or {})})
    # 돌기 이어 붙이기: 2차 모멘트는 180° 차이를 못 가려서, 기준에서 앞뒤로 가장 가까운 쪽으로 이어요
    for rng in (range(ref - 1, -1, -1), range(ref + 1, n)):
        prev = 0.0
        for i in rng:
            r = rows[i]
            if not r['ok']:
                continue
            a = r['r']
            while a - prev > 90:
                a -= 180
            while a - prev < -90:
                a += 180
            r['r'] = a; prev = a
    # 모양 값 채우기: 가장 가까운 믿을 만한 두 프레임으로 곧게 이어요
    ok = [i for i, r in enumerate(rows) if r['ok']]
    for i, r in enumerate(rows):
        if r['ok'] or not ok:
            continue
        near = sorted(ok, key=lambda j: abs(j - i))[:1]
        side = [j for j in ok if (j > i) == (near[0] > i)]
        side = sorted(side, key=lambda j: abs(j - i))[:2]
        for k in GEO:
            if len(side) == 2 and k in ('tx', 'ty', 'sx', 'sy', 'r'):
                a, b = side; va, vb = rows[a][k], rows[b][k]
                v = va + (vb - va) * (i - a) / (b - a)
            else:
                v = rows[side[0]][k]
            if k in ('sx', 'sy'):
                v = max(0.02, v)
            r[k] = v
        r['op'] = min(1.2, r['m'] / max(r['sx'] * r['sy'], 1e-3))
        r['amp'] = 0.0
    if A0 is not None:   # 문턱 없이 더한 잉크 (아주 옅은 첫 프레임도 잡게)
        raw = A0[:, :, x0:x1].reshape(n, -1).sum(1); lo = raw.min(); lo = lo if lo < 0.2 * raw[ref] else 0.0; den = max(raw[ref] - lo, 1e-9)
        for i, r in enumerate(rows):
            r['raw'] = float((raw[i] - lo) / den)
            r['op'] = min(1.2, r['raw'] / max(r['sx'] * r['sy'], 0.02))   # 진하기는 문턱 없는 잉크로 (옅은 프레임도 맞게)
    if S is not None:   # 진하기는 부호 있는 잉크의 합으로: 흐려도·테두리가 섞여도 그대로라 가장 믿을 만해요
        ss = S[:, :, x0:x1].reshape(n, -1).sum(1); den = ss[ref]
        if abs(den) > 1e-6:
            for i, r in enumerate(rows):
                r['op'] = float(min(1.2, max(0.0, ss[i] / den / max(r['sx'] * r['sy'], 0.02))))
    return R, rows


def rest_span(A):
    """멈춰 있는 가장 긴 구간 (처음, 끝 프레임). 없으면 None."""
    _, best = M.pick_reference(A)
    if best[1] - best[0] < 2:
        return None
    return max(best[0] - 1, 0), best[1]


def period(A):
    """'있는 동안' 영상의 한 바퀴 길이(프레임, 소수)."""
    n = len(A); X = A.reshape(n, -1)
    best = None
    for lag in range(3, max(4, n // 2 + 1)):
        d = np.abs(X[lag:] - X[:-lag]).mean()
        if best is None or d < best[1] - 1e-12:
            best = (lag, d)
    if best is None:
        return float(n)
    lag = best[0]
    ds = [np.abs(X[l:] - X[:-l]).mean() if 3 <= l < n else None for l in (lag - 1, lag, lag + 1)]
    if None not in ds:
        den = ds[0] - 2 * ds[1] + ds[2]
        if den > 1e-12:
            return lag + 0.5 * (ds[0] - ds[2]) / den
    return float(lag)


def decide(A, kind='auto', A0=None):
    """동작 종류와 기준·시각. 돌려주는 것: dict(kind, ref, fa, fb, note) — fa·fb는 진행도 0과 1인 프레임(소수)."""
    n = len(A); mass = A.reshape(n, -1).sum(1); mx = mass.max(); vis = mass > 0.005 * mx
    if A0 is not None:
        raw = A0.reshape(n, -1).sum(1); raw = (raw - raw.min()) / max(raw.max() - raw.min(), 1e-9); vis = raw > 0.004
    rs = rest_span(A)
    note = []
    if kind == 'auto':
        both = mass[0] > 0.5 * mx and mass[-1] > 0.5 * mx
        if rs is not None and both and (rs[1] - rs[0]) < 0.4 * n:
            Tp = period(A); X = A.reshape(n, -1); lag = int(round(Tp))
            if 3 <= lag <= n // 2:
                dT = np.abs(X[lag:] - X[:-lag]).mean(); dH = np.abs(X[max(1, lag // 2):] - X[:-max(1, lag // 2)]).mean()
                if dT < 0.35 * dH:
                    rs = None          # 되풀이되는 움직임: 잠깐 멈춘 곳은 '있는 동안'의 일부예요
        if rs is None:
            kind = 'loop'
        else:
            pre = rs[0] > 1; post = rs[1] < n - 2
            kind = 'out' if post and not pre else 'in'
            if pre and post:
                note.append('나타나기와 사라지기가 다 있어 나타나기만 쟀어요 (--kind out 으로 사라지기를 따로 잴 수 있어요)')
            if not pre and not post:
                note.append('움직임이 거의 없어요')
    if kind in ('in', 'out') and rs is None:
        rs = (int(mass.argmax()), int(mass.argmax()))
        note.append('멈춘 구간을 못 찾아 잉크가 가장 많은 프레임을 기준으로 했어요')
    if kind == 'in':
        f1 = next((i for i in range(n) if vis[i]), 0)
        return {'kind': 'in', 'ref': (rs[0] + rs[1] + 1) // 2, 'f1': f1, 'fb': float(rs[0]), 'note': note}
    if kind == 'out':
        fl = max((i for i in range(n) if vis[i]), default=n - 1)
        return {'kind': 'out', 'ref': (rs[0] + rs[1]) // 2, 'fl': fl, 'fa': float(rs[1]), 'note': note}
    T = period(A)
    # 기준 모습: 클립 첫 프레임 (되풀이 움직임은 어디가 '제자리'인지 알 수 없어, 클립을 움직임 시작에서 자른다고 봐요)
    ref = 0 if mass[0] > 0.3 * mx else int(mass[:max(3, int(math.ceil(T)))].argmax())
    return {'kind': 'loop', 'ref': ref, 'T': T, 'fa': float(ref), 'note': note}


def onset_from(rows, f1, step):
    """보이기 시작(step=1) 또는 다 사라진(step=-1) 시각(소수 프레임).
    처음(끝) 보이는 세 프레임의 진하기 q가 (t − t0)^γ 꼴이라 보고, q^(1/γ)가 가장 곧은 γ로 거슬러 0이 되는 곳을 찾아요 (2프레임 안에서)."""
    q = lambda r: (r['raw'] / max(r['sx'] * r['sy'], 0.05)) if 'raw' in r else r['m']
    pts = [q(rows[f1 + k * step]) for k in range(3) if 0 <= f1 + k * step < len(rows)]
    a = pts[0]
    if a > 0.6 or len(pts) < 2:
        return float(f1) if step > 0 else float(f1 + 1)
    best = None
    for g in (1.0, 1.5, 2.0):
        r = [max(x, 0.0) ** (1 / g) for x in pts]
        curv = abs(r[2] - 2 * r[1] + r[0]) if len(r) == 3 else 0.0
        if best is None or curv < best[0] - 1e-9:
            best = (curv, r)
    r = best[1]; sl = r[1] - r[0]
    back = r[0] / sl if sl > 1e-6 else 1.0
    back = min(2.0, max(0.0, back))
    return f1 - back if step > 0 else f1 + back


def glyph_windows(A, ref, line_h):
    a = A[ref]
    spans = M.split_glyphs(a, line_h)
    if len(spans) < 2:
        return spans, []
    cuts = [0] + [int((spans[i][1] + spans[i + 1][0]) / 2) for i in range(len(spans) - 1)] + [a.shape[1]]
    return spans, [(cuts[i], cuts[i + 1]) for i in range(len(spans))]


def glyph_shift(curves, n, step=0.05, span=None):
    """글자마다의 곡선(진하기)이 첫 글자보다 몇 프레임 늦는지 (소수)."""
    base = curves[0]; fr = np.arange(n, dtype=float)
    out = [0.0]
    span = span or n / 2
    for c in curves[1:]:
        best = None
        for s in np.arange(-span, span + 1e-9, step):
            # c(f) ≈ base(f − s)
            b = np.interp(fr - s, fr, base, left=base[0], right=base[-1])
            d = float(((c - b) ** 2).mean())
            if best is None or d < best[1]:
                best = (s, d)
        out.append(float(best[0]))
    return out
