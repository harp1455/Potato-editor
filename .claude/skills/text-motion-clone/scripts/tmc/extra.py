"""새 칸 재기 (포테 스튜디오 내 움직임): 드러내기 cp · 자간 ls · 채움색 col · 색 번짐 rgb · 후광 gw (흐림 bl은 measure.solve에서).
모두 numpy만 써요 (앱 안 '영상에서 따오기'에서 JS로 옮기기 쉽게)."""
import numpy as np
from . import measure as M


def _sm(v, r=2):
    if r <= 0 or len(v) < 3:
        return v
    k = np.ones(2 * r + 1) / (2 * r + 1)
    return np.convolve(np.pad(v, r, mode='edge'), k, mode='valid')


def _bbox(a, frac=0.25):
    on = a > frac * a.max()
    ys, xs = np.where(on)
    return xs.min(), xs.max() + 1, ys.min(), ys.max() + 1


# ---------------- 드러내기 (닦아내듯) ----------------

def wipe_scan(A, ref, dbg=None):
    """프레임마다 '한쪽은 원래 모습 그대로, 다른 쪽은 비어 있는' 닦아 드러내기 모양인지 봐요.
    잉크를 한 방향으로 쌓은 값(누적)으로 경계를 찾아서 글자 사이 빈칸에 흔들리지 않아요.
    돌려주는 것: 프레임마다 None 또는 {'dir', 'pos'(드러난 쪽 끝에서 반쯤 보이는 곳까지 px), 'ramp'(흐린 경계 폭 px), 'len', 'lo', 'axis'}"""
    n = len(A); ar = A[ref]; x0, x1, y0, y1 = _bbox(ar)
    colR = ar[:, x0:x1].sum(0); rowR = ar[y0:y1, :].sum(1); mr = ar.sum()
    cx = (x1 - x0) / 2.0
    out = []
    for f in range(n):
        a = A[f]; m = a.sum() / max(mr, 1e-9)
        if m < 0.02 or m > 0.98:
            out.append(None); continue
        col = a[:, x0:x1].sum(0); row = a[y0:y1, :].sum(1)
        best = None
        for d in ('ltr', 'rtl', 'ttb', 'btt', 'center'):
            if d == 'center':
                dist = np.abs(np.arange(len(col)) + 0.5 - cx).astype(int); L = dist.max() + 1
                pf = np.bincount(dist, col, L); pr = np.bincount(dist, colR, L)
            else:
                pf, pr = (col, colR) if d in ('ltr', 'rtl') else (row, rowR)
                if d in ('rtl', 'btt'):
                    pf, pr = pf[::-1], pr[::-1]
                L = len(pf)
            tot = pr.sum(); vis = min(1.0, pf.sum() / max(tot, 1e-9))
            Cr = np.cumsum(pr) / max(tot, 1e-9)
            half = float(np.interp(vis, Cr, np.arange(L) + 1.0))
            sig = pr > 0.05 * pr.max()
            seen = np.where((pf > 0.05 * pr.max()) & sig)[0]
            far = float(seen.max() + 1) if len(seen) else 0.0
            ramp = max(0.0, 2 * (far - half))
            A_reg = sig & (np.arange(L) < half - ramp / 2 - 1)
            ratio = float((pf[A_reg] / pr[A_reg]).mean()) if A_reg.sum() >= 2 else (1.0 if vis < 0.25 else 0.0)
            hid = (L - far) / L
            if dbg is not None:
                dbg.append((f, round(float(m), 3), d, round(ratio, 3), round(hid, 3), round(half, 1), round(ramp, 1)))
            if ratio < 0.85 or ratio > 1.15 or hid < 0.04:
                continue
            # 드러난 쪽은 화소 하나하나가 기준 모습과 같아야 해요 (커지기·움직이기는 여기서 걸러요)
            cut = half - ramp / 2 - 1
            if cut >= 2:
                c = int(cut)
                if d == 'ltr':
                    ra, rb = a[:, x0:x0 + c], ar[:, x0:x0 + c]
                elif d == 'rtl':
                    ra, rb = a[:, x1 - c:x1], ar[:, x1 - c:x1]
                elif d == 'ttb':
                    ra, rb = a[y0:y0 + c], ar[y0:y0 + c]
                elif d == 'btt':
                    ra, rb = a[y1 - c:y1], ar[y1 - c:y1]
                else:
                    sel = np.abs(np.arange(x1 - x0) + 0.5 - cx) < cut
                    ra, rb = a[:, x0:x1][:, sel], ar[:, x0:x1][:, sel]
                if np.abs(ra - rb).sum() > 0.3 * max(rb.sum(), 1e-9):
                    continue
            if best is None or hid > best[0]:
                best = (hid, d, half, ramp, L)
        if best is None:
            out.append(None); continue
        hid, d, half, ramp, L = best
        out.append({'dir': d, 'pos': half, 'ramp': ramp, 'len': float(L), 'lo': x0 if d in ('ltr', 'rtl') else y0, 'axis': 'y' if d in ('ttb', 'btt') else 'x'})
    return out


def wipe_decide(W, A, ref):
    """바뀌는 프레임(잉크가 2~98%)의 60% 넘게가 같은 방향으로 닦인 모양이면 그 방향."""
    mr = A[ref].sum(); ms = A.reshape(len(A), -1).sum(1) / max(mr, 1e-9)
    trans = int(((ms > 0.02) & (ms < 0.98)).sum())
    ds = [w['dir'] for w in W if w]
    if len(ds) < 2 or trans == 0:
        return None
    best = max(set(ds), key=ds.count)
    return best if ds.count(best) >= 0.6 * trans else None


# ---------------- 채움색 ----------------

def fill_track(F, A, B, rows, ref):
    """프레임마다 채움색: 가장 진한 잉크 칸의 색에서 바탕을 빼고 진하기로 나눠 원래 색으로 되돌려요."""
    cols = []
    for f in range(len(F)):
        a = A[f]; op = rows[f].get('op', 1.0)
        if a.max() <= 0 or op < 0.35:
            cols.append(None); continue
        pick = a >= 0.75 * a.max()
        if pick.sum() < 6:
            cols.append(None); continue
        d = np.median((F[f] - B)[pick], 0)
        bb = np.median(B[pick], 0)
        cols.append(np.clip(bb + d / max(op, 0.35), 0, 1))
    return cols


# ---------------- 색 번짐 ----------------

def chroma(F, B, A, ref, ops=None):
    """색 번짐(px): 붉은 쪽만·푸른 쪽만 남는 띠의 넓이를 글자 왼쪽 가장자리 길이로 나눈 값 (기준 프레임의 몫은 빼요)."""
    a = np.clip(A[ref] / max(A[ref].max(), 1e-9), 0, 1); le = max(np.clip(-np.diff(a, axis=1), 0, None).sum(), 1e-6)

    def ex(f):
        d = F[f] - B
        return (np.clip(d[..., 0] - (d[..., 1] + d[..., 2]) / 2, 0, None).sum() / le,
                np.clip((d[..., 1] + d[..., 2]) / 2 - d[..., 0], 0, None).sum() / le)
    r0, c0 = ex(ref); out = []
    for f in range(len(F)):
        r, c = ex(f); dr, dc = r - r0, c - c0
        op = max(0.3, (ops[f] if ops else 1.0))
        out.append(0.5 * (dr + dc) / op if dr > 0.15 and dc > 0.15 and min(dr, dc) > 0.4 * max(dr, dc) else 0.0)
    return out


# ---------------- 자간 ----------------

def spacing(A, ref, n_glyphs, fs):
    """글자 사이가 벌어진 정도(em): 잉크가 덮는 세로줄 수(글자 너비)는 그대로인데 양 끝 폭만 늘면 자간이에요.
    돌려주는 것: 프레임마다 (ls, 글자 너비 배율)."""
    if n_glyphs < 2:
        return None
    def occ(a):
        c = a.sum(0); on = c > 0.04 * max(c.max(), 1e-9)
        xs = np.where(on)[0]
        return (on.sum(), (xs.max() - xs.min() + 1) if len(xs) else 0)
    o0, e0 = occ(A[ref])
    out = []
    for f in range(len(A)):
        if A[f].max() <= 0.05 * A[ref].max():
            out.append(None); continue
        o, e = occ(A[f])
        out.append(((e - e0 - (o - o0)) / (fs * (n_glyphs - 1)), o / max(o0, 1)))
    return out


# ---------------- 후광 ----------------

def _grow(m):
    o = m.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            o |= np.roll(np.roll(m, dy, 0), dx, 1)
    return o


# 후광 크기(글자 크기의 %) ↔ 글자 바깥 띠(둘째 겹부터)의 '바탕과 다른 정도' 합 (글자 크기 50px 기준, 앱에서 그려 맞춘 표)
_GLOW_G = [0, 4, 8, 12, 16, 24, 32, 40]
_GLOW_M = [0.0, 0.02, 0.094, 0.354, 0.58, 0.93, 1.33, 1.75]


def glow_of(mass, fs):
    """띠의 합 → 후광 크기(글자 크기의 %)."""
    m = mass * 50.4 / max(fs, 1e-6)
    if m >= _GLOW_M[-1]:
        return _GLOW_G[-1] + (m - _GLOW_M[-1]) / 0.052
    return float(np.interp(m, _GLOW_M, _GLOW_G))


def halo(F, B, a, rings=40):
    """글자(잉크) 바깥으로 한 겹씩 넓혀 가며 바탕과 다른 정도를 봐요 → 띠의 합(M)·후광 색. 후광이 없으면 None."""
    inside = a > 0.25 * max(a.max(), 1e-9)
    dbg = np.sqrt(((F - B) ** 2).sum(-1)); prof = []; colr = []
    for _ in range(rings):
        g = _grow(inside); ring = g & ~inside; inside = g
        if not ring.any():
            break
        prof.append(float(np.median(dbg[ring]))); colr.append(np.median(F[ring], 0))
    if len(prof) < 4:
        return None
    M = sum(prof[2:])
    if M < 0.05:
        return None
    return {'M': M, 'color': colr[2]}
