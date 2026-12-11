"""자막 움직임 복제: 클립 → 꾸밈 파일(.potelook.json) + 숫자 기록(CSV) + 모아 찍기 2장 + 짧은 요약.

python3 -I scripts/clone.py 클립.mp4 [--box x,y,w,h] [--start s] [--end s] [--kind auto|in|loop|out] [--fill #rrggbb] [--out 폴더] [--name 이름]
"""
import hashlib, json, math, os
import numpy as np
from . import vid, measure as M, track as T, fit as FT, anim as AN

TOOL = 'text-motion-clone 1.0'
K_GLYPH = 0.922          # 한글 글자 잉크 높이 / 글자 크기 (테두리 빼고), 앱 그림으로 잰 값
CY_OFF = 0.04            # 잉크 가운데가 요소 가운데보다 위인 정도 (글자 크기 배수)
CH = ['tx', 'ty', 'sx', 'sy', 'r', 'op', 'bl']
REST = {'tx': 0.0, 'ty': 0.0, 'sx': 1.0, 'sy': 1.0, 'r': 0.0, 'op': 1.0, 'bl': 0.0}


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
    return [r['tx'] / ew * 100, r['ty'] / eh * 100, r['sx'], r['sy'], r['r'], min(1.2, max(0.0, r['op'])), r.get('bl', 0.0)]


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
    v0[2] = max(0.02, v0[2]); v0[3] = max(0.02, v0[3]); v0[6] = max(0.0, v0[6])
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
    R, rows = T.track(A, ref, A0=A0)
    L = look_of(F, A, B, ref, fill)
    ew, eh = elem_size(L, L['inkW'])
    PY = L['cy'] + CY_OFF * L['fs']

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
        if len(wins) >= 3:
            G = [T.track(A, ref, win=w, A0=A0) for w in wins]
            for g, sp in zip(G, spans):
                pv = T.find_pivot(g[1], g[0]['c'], ((sp[0] + sp[1]) / 2, PY), 0.12 * L['fs'])
                T.pivot_fix(g[1], g[0]['c'], pv); gpiv.append(pv)
            curves = [np.array([min(1.5, r['m']) for r in g[1]]) for g in G]
            sh = T.glyph_shift(curves, n)
            idx = np.arange(len(sh)); slope, icpt = np.polyfit(idx, sh, 1); res = np.abs(np.array(sh) - (slope * idx + icpt)).max()
            if slope >= 0.4 and res <= max(1.0, 0.35 * slope * len(sh) / 2):
                per = 'each'; gl = (G, wins, spans, slope)
            elif slope <= -0.4 and res <= max(1.0, 0.35 * -slope * len(sh) / 2):
                note.append('글자가 오른쪽부터 나타나요 (글자 순서는 다음 판에서 이어 붙여요, 지금은 줄 전체로 쟀어요)')
        if per == 'each':
            G, wins, spans, slope = gl
            f1g = next((i for i, r in enumerate(G[0][1]) if r['raw'] > 0.004), D['f1'])
            t0f = T.onset_from(G[0][1], f1g, 1); gone = G[0][1][f1g]['raw'] <= 0.6
            t0 = t_of(t0f); gsec = slope / fps
            t_end0 = t_of(D['fb']) - gsec * (len(wins) - 1)
            ad = max(t_end0 - t0, 1.5 / fps)
            Pall, Vall = [], []
            for gi, (g, sp) in enumerate(zip(G, spans)):
                gw_, gh_ = elem_size(L, sp[1] - sp[0])
                P, V = samples_in(g[1], t_of, t0 + gi * gsec, t0 + gi * gsec + ad, gw_, gh_, gone)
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
    tol = np.array([tol_px / ew_m * 100, tol_px / eh_m * 100, 0.012, 0.012, 0.6, 0.03, 0.4])
    rest = np.array([REST[c] for c in CH])
    # 떨림(잡음)이 큰 칸은 허용 오차를 넓혀요: 이웃 세 값의 2차 차이 가운데 값으로 잡음 크기를 어림해요
    if len(V) >= 5:
        dd = np.abs(V[2:] - 2 * V[1:-1] + V[:-2])
        tol = np.maximum(tol, 2.0 * np.median(dd, 0))
    act = [bool(np.abs(V[:, c] - rest[c]).max() > 1.5 * tol[c]) for c in range(len(CH))]
    act[6] = act[6] and V[:, 6].max() > 1.0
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
        if e is not None:
            fr['ease'] = [round(x, 3) for x in e]
        kf.append([round(float(P[i]), 4), fr])
    mid = 'k' + hashlib.sha1((os.path.basename(path) + json.dumps(kf)).encode()).hexdigest()[:6]
    key = 'my:%s@1' % mid
    kname = {'in': '나타날 때', 'loop': '있는 동안', 'out': '사라질 때'}[D['kind']]
    nm = (name or '따온 움직임')[:30]
    motion = {'origin': 'center', 'ease': [0.25, 0.1, 0.25, 1], 'kf': kf}
    slot = {'in': 'ain', 'loop': 'aloop', 'out': 'aout'}[D['kind']]
    look = {'color': M.hexc(L['fill']), 'sc': M.hexc(L['stroke']) if L['stroke'] is not None else '#000000', 'sw': L['sw'], 'bold': True,
            'glow': 0, 'box': False, 'tfx': '', 'ain': None, 'aloop': None, 'aout': None}
    if per:
        look['per'] = per; look['gap'] = round(gap, 3); look['order'] = 'ltr'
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
            parts.append((ga, gd, gpiv[gi][0], gpiv[gi][1], gw_, gh_, gi * gap))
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
            img = warp(gd if rgb else ga, mtx, cx, cy) * o['op']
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
