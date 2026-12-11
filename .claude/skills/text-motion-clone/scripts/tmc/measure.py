"""글자 재기: 프레임마다 글자의 '잉크'(바탕과 다른 정도)를 부드러운 값(α)으로 만들고, 무게중심·2차 모멘트로 움직임을 재요.
OpenCV 없이 numpy만 써요 (앱 안 '영상에서 따오기'에서 같은 방법을 JS로 옮기기 쉽게).
"""
import math
import numpy as np

# ---------------- 바탕과 잉크 ----------------

def box_blur(a, r):
    if r <= 0:
        return a
    k = 2 * r + 1
    p = np.pad(a, ((r, r), (r, r)) + ((0, 0),) * (a.ndim - 2), mode='edge')
    c = p.cumsum(0); c = np.concatenate([np.zeros_like(c[:1]), c], 0); p = (c[k:] - c[:-k]) / k
    c = p.cumsum(1); c = np.concatenate([np.zeros_like(c[:, :1]), c], 1); return (c[:, k:] - c[:, :-k]) / k


def gauss(a, s):
    """가우스 흐림 (표준편차 s 화소)."""
    if s < 0.3:
        return a
    r = int(math.ceil(s * 3)); x = np.arange(-r, r + 1); k = np.exp(-x * x / (2 * s * s)); k /= k.sum()
    out = a
    for ax in (0, 1):
        p = np.pad(out, [(r, r) if i == ax else (0, 0) for i in range(out.ndim)], mode='edge')
        out = sum(k[i] * np.take(p, np.arange(i, i + out.shape[ax]), axis=ax) for i in range(len(k)))
    return out


def stroke_mask(f, r=2):
    """테두리 있는 자막 찾기 (앱의 core/textmask.js textMask와 같은 계산): 밝고(165↑) 둘레 r칸 안에 85 넘게 어두운 곳이 있는 칸."""
    V = (f @ np.array([0.299, 0.587, 0.114], np.float32)) * 255
    H, W = V.shape
    p = np.pad(V, r, mode='edge'); lo = np.full_like(V, 255.0)
    for dy in range(2 * r + 1):
        for dx in range(2 * r + 1):
            lo = np.minimum(lo, p[dy:dy + H, dx:dx + W])
    return (V >= 165) & (V - lo >= 85)


def edge_energy(F):
    y = F @ np.array([0.299, 0.587, 0.114], np.float32)
    return np.abs(np.diff(y, axis=1)).reshape(len(F), -1).sum(1) + np.abs(np.diff(y, axis=2)).reshape(len(F), -1).sum(1)


def background(F):
    """바탕 그림: 글자가 없는 프레임(가장자리가 가장 적은 프레임)들의 가운데 값.
    글자가 늘 보이면 시간 방향 가운데 값 (글자가 움직이는 동안의 프레임은 대개 바탕을 드러내요)."""
    e = edge_energy(F); lo, hi = e.min(), e.max()
    if hi - lo > 0.15 * hi:
        pick = np.where(e <= lo + 0.03 * (hi - lo))[0]
        B = np.median(F[pick], 0)
        if edge_energy(B[None])[0] < lo + 0.35 * (hi - lo) and edge_energy(B[None])[0] < 0.5 * hi:   # 그 프레임들이 정말 비었을 때만
            return B, 'empty-frames'
    return np.median(F, 0), 'median'


def ink(F, B):
    """잉크 값 = 바탕과의 색 차이 (0~). 불투명도·흐림에 거의 비례해요."""
    return np.sqrt(((F - B[None]) ** 2).sum(-1))


# ---------------- 기준 프레임과 글자 나누기 ----------------

def pick_reference(A):
    """기준 모습: 잉크가 충분하면서 앞뒤 프레임과 거의 같은(멈춰 있는) 가장 긴 구간의 첫 프레임.
    멈춘 구간이 없으면(계속 움직이는 '있는 동안' 영상) 잉크가 가장 많은 프레임."""
    n = len(A); mass = A.reshape(n, -1).sum(1); mx = mass.max()
    d = np.r_[np.inf, np.abs(np.diff(A, axis=0)).reshape(n - 1, -1).sum(1)]
    fin = d[1:] / max(mx, 1e-9)
    thr = max(0.0015, 4 * float(np.percentile(fin, 5))) if len(fin) else 0.01
    still = (d < thr * mx) & (mass >= 0.5 * mx)
    best = None; i = 0
    while i < n:
        if not still[i]:
            i += 1; continue
        j = i
        while j + 1 < n and still[j + 1]:
            j += 1
        if best is None or (j - i) > (best[1] - best[0]):
            best = (i, j)
        i = j + 1
    if best is None or best[1] - best[0] < 2:
        k = int(mass.argmax()); return k, (k, k)
    return max(best[0] - 1, 0), best


def split_glyphs(a, line_h):
    """기준 잉크를 세로 띠로 나눠 글자 덩어리로 (한글은 한 글자가 여러 조각이라 가로 간격으로 묶어요)."""
    col = a.sum(0); thr = col.max() * 0.02; on = col > thr
    segs = []; i = 0; W = len(col)
    while i < W:
        if not on[i]:
            i += 1; continue
        j = i
        while j + 1 < W and on[j + 1]:
            j += 1
        segs.append([i, j + 1]); i = j + 1
    if not segs:
        return []
    # 간격이 넓으면 띄어쓰기, 아주 좁고 합쳐도 한 글자 폭이면 한 글자
    merged = [segs[0]]
    for s in segs[1:]:
        g = s[0] - merged[-1][1]; wnew = s[1] - merged[-1][0]
        if g < 0.18 * line_h and wnew <= 1.05 * line_h:
            merged[-1][1] = s[1]
        else:
            merged.append(s)
    return merged


# ---------------- 모멘트 ----------------

def moments(a, xs, ys):
    m = a.sum()
    if m <= 1e-6:
        return None
    cx = (a * xs).sum() / m; cy = (a * ys).sum() / m
    dx = xs - cx; dy = ys - cy
    C = np.array([[(a * dx * dx).sum(), (a * dx * dy).sum()], [(a * dx * dy).sum(), (a * dy * dy).sum()]]) / m
    gy, gx = np.gradient(a); g2 = (gx * gx + gy * gy).sum()
    amp = np.percentile(a[a > 0.05 * a.max()], 90) if (a > 0.05 * a.max()).any() else 0
    return {'m': m, 'c': np.array([cx, cy]), 'C': C, 'g2': g2, 'amp': amp}


def solve(M, R, sig0=0.7, fix=None):
    """기준(R)과 이 프레임(M)의 모멘트로 자리·크기·회전·진하기·흐림을 구해요."""
    if M is None:
        return None
    Cr = R['C']; ev, Q = np.linalg.eigh(Cr)          # 기준의 두 축
    if np.linalg.det(Q) < 0:                          # 오른손 좌표로 (돌기 방향이 뒤집히지 않게)
        Q = Q.copy(); Q[:, 1] *= -1
    sig = 0.0 if fix is None else fix; out = None
    for _ in range(6):
        C = M['C'] - sig * sig * np.eye(2)
        C2 = Q.T @ C @ Q
        lam, V = np.linalg.eigh(C2)
        lam = np.maximum(lam, 1e-6)
        # 두 축을 기준 축과 짝지어요: 기준이 길쭉하면(줄 글자) 긴 축끼리, 아니면 가장 덜 돌아가게
        long_ref = ev[1] > 2.0 * ev[0]
        best = None
        for perm in ((0, 1), (1, 0)):
            if long_ref and perm != (0, 1):
                continue
            if not long_ref and ev[1] < 1.3 * ev[0]:   # 거의 동그란 모양은 돌기를 잴 수 없어요
                perm = (0, 1)
            v = V[:, perm[0]]; ang = math.atan2(v[1], v[0])
            ang = (ang + math.pi / 2) % math.pi - math.pi / 2
            s0 = math.sqrt(lam[perm[0]] / max(ev[0], 1e-6)); s1 = math.sqrt(lam[perm[1]] / max(ev[1], 1e-6))
            if best is None or abs(ang) < abs(best[0]):
                best = (ang, s0, s1)
        ang, s0, s1 = best
        # 기준 축 0이 가로에 가까우면 s0 = 가로 배율
        horiz = abs(Q[0, 0]) >= abs(Q[1, 0])
        sx, sy = (s0, s1) if horiz else (s1, s0)
        op = M['m'] / max(R['m'] * sx * sy, 1e-9)
        sl = (sx + sy) / 2
        st = op * op * sl * sig0 * R['g2'] / max(M['g2'], 1e-12)   # 흐린 정도 (테두리의 날카로움으로)
        nsig = min(40.0, math.sqrt(max(0.0, st * st - sig0 * sig0))) if fix is None else fix
        out = {'tx': M['c'][0] - R['c'][0], 'ty': M['c'][1] - R['c'][1], 'sx': sx, 'sy': sy, 'r': math.degrees(ang), 'op': op, 'bl': nsig}
        if abs(nsig - sig) < 0.05:
            break
        sig = nsig
    out['amp'] = M['amp'] / max(R['amp'], 1e-9)
    return out


def coverage(a, ref_a, est, xs, ys):
    """드러내기(닦아내듯): 진하기는 그대로인데 보이는 넓이가 줄어든 정도와 방향."""
    sup = a > 0.25 * max(a.max(), 1e-6); rsup = ref_a > 0.25 * ref_a.max()
    if not sup.any():
        return 0.0, None
    bx = xs[sup].min(), xs[sup].max(), ys[sup].min(), ys[sup].max()
    rb = xs[rsup].min(), xs[rsup].max(), ys[rsup].min(), ys[rsup].max()
    rw = rb[1] - rb[0] + 1; rh = rb[3] - rb[2] + 1
    cand = {'ltr': (bx[1] - rb[0] + 1) / rw, 'rtl': (rb[1] - bx[0] + 1) / rw, 'ttb': (bx[3] - rb[2] + 1) / rh, 'btt': (rb[3] - bx[2] + 1) / rh}
    edge_fixed = {'ltr': abs(bx[0] - rb[0]) < 3, 'rtl': abs(bx[1] - rb[1]) < 3, 'ttb': abs(bx[2] - rb[2]) < 3, 'btt': abs(bx[3] - rb[3]) < 3}
    best = min((v, k) for k, v in cand.items() if edge_fixed[k]) if any(edge_fixed.values()) else (1.0, None)
    return min(1.0, max(0.0, best[0])), best[1]


def fill_color(F, a, B):
    """채움색: 잉크가 꽉 찬 안쪽의 가운데 값. 테두리색: 잉크 가장자리 띠의 바탕과 가장 다른 색."""
    hi = a > 0.85 * a.max()
    er = hi.copy()
    for d in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        er &= np.roll(hi, d[0], 0) & np.roll(hi, d[1], 1)
    pick = er if er.sum() > 20 else hi
    fill = np.median(F[pick], 0)
    band = (a > 0.3 * a.max()) & ~pick
    if band.sum() > 20:
        cols = F[band]; d = np.sqrt(((cols - fill) ** 2).sum(-1))
        far = cols[d > np.percentile(d, 70)]
        stroke = np.median(far, 0) if len(far) else None
    else:
        stroke = None
    return fill, stroke


def hexc(c):
    return '#%02x%02x%02x' % tuple(int(round(min(1, max(0, v)) * 255)) for v in c)


def stroke_width(a, fillmask):
    """테두리 두께(화소): (잉크 넓이 − 채움 넓이) / 채움 둘레."""
    ink_m = a > 0.3 * a.max()
    per = (fillmask ^ np.roll(fillmask, 1, 0)).sum() + (fillmask ^ np.roll(fillmask, 1, 1)).sum()
    return max(0.0, (ink_m.sum() - fillmask.sum()) / max(per, 1))


def gauss_zero(a, s):
    """바깥이 0인 가우스 흐림. 큰 흐림은 상자 흐림 세 번으로 빠르게 (앱 core/mclone.js의 gaussZero와 같은 계산)."""
    if s < 0.3:
        return a
    H, W = a.shape
    if s < 3:
        r = int(math.ceil(s * 3)); x = np.arange(-r, r + 1); k = np.exp(-x * x / (2 * s * s)); k /= k.sum()
        out = a.astype(np.float64)
        for ax in (1, 0):
            p = np.pad(out, [(r, r) if i == ax else (0, 0) for i in range(2)])
            out = sum(k[i] * np.take(p, np.arange(i, i + out.shape[ax]), axis=ax) for i in range(len(k)))
        return out
    n = 3; wI = math.sqrt(12 * s * s / n + 1); wl = int(math.floor(wI))
    if wl % 2 == 0:
        wl -= 1
    wu = wl + 2; m = round((12 * s * s - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4))
    cur = a.astype(np.float64)
    for pss in range(n):
        r = ((wl if pss < m else wu) - 1) // 2; k = 2 * r + 1
        for ax in (1, 0):
            p = np.pad(cur, [(r, r) if i == ax else (0, 0) for i in range(2)])
            c = np.cumsum(p, axis=ax); c = np.concatenate([np.zeros_like(np.take(c, [0], axis=ax)), c], axis=ax)
            L = cur.shape[ax]
            cur = (np.take(c, np.arange(k, k + L), axis=ax) - np.take(c, np.arange(0, L), axis=ax)) / k
    return cur


def fit_blur(target, template, guess):
    """이 프레임 잉크 ≈ 진하기 × 흐린(기준 잉크): 흐림 크기를 찾아요 (px)."""
    pad = int(min(60, 3 * max(guess, 4)))
    t = np.pad(target, pad); m = np.pad(template, pad)
    def err(s, want_op=False):
        b = gauss_zero(m, s); bb = (b * b).sum()
        if bb <= 0:
            return (1e18, 0.0) if want_op else 1e18
        op = (b * t).sum() / bb
        e = ((t - op * b) ** 2).sum()
        return (e, op) if want_op else e
    grid = [0, 1, 2, 3, 4, 6, 8, 11, 15, 20, 26, 34, 44]
    E = [err(s) for s in grid]; i = int(np.argmin(E))
    if 0 < i < len(grid) - 1:
        lo, hi = grid[i - 1], grid[i + 1]
        for _ in range(8):
            a, b = lo + (hi - lo) / 3, hi - (hi - lo) / 3
            if err(a) < err(b):
                hi = b
            else:
                lo = a
        sg = (lo + hi) / 2
    else:
        sg = float(grid[i])
    return sg, float(max(0.0, err(sg, True)[1]))
