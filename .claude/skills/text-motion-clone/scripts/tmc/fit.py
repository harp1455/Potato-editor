"""잰 값(프레임마다)을 키프레임 + 구간별 cubic-bezier 이징으로 줄여요.

구간 [a, b]마다 모든 칸이 같은 이징을 쓴다고 보고 맞추고(앱의 키프레임 이징이 그 키프레임에서 시작하는 구간 전체에 걸리므로),
어느 칸이든 허용 오차를 넘으면 가장 크게 어긋난 곳에서 나눠요 (RDP처럼 나누되 직선 대신 이징 곡선으로).
"""
import numpy as np

XG = np.linspace(0.0, 1.0, 21)


def _t_of_x(x1, x2, x):
    """bezier의 X(t) = x 를 t에 대해 (이분법, 벡터)."""
    cx = 3 * x1; bx = 3 * (x2 - x1) - cx; ax = 1 - cx - bx
    lo = np.zeros_like(x); hi = np.ones_like(x)
    for _ in range(40):
        t = (lo + hi) / 2
        X = ((ax * t + bx) * t + cx) * t
        lo = np.where(X < x, t, lo); hi = np.where(X < x, hi, t)
    return (lo + hi) / 2


def ease_eval(e, x):
    x1, y1, x2, y2 = e
    t = _t_of_x(x1, x2, np.clip(x, 0, 1))
    return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3


def fit_ease(u, D, Y, w):
    """u: 구간 안 진행 [N] (0~1), D: 칸마다 구간 변화량 [C], Y: 칸마다 (값 − 시작값) [N, C], w: 칸 무게 [C].
    돌려주는 것: (이징 [x1, y1, x2, y2], 칸별 잔차 [N, C])."""
    best = None
    if len(u) == 0 or np.all(np.abs(D) * np.sqrt(w) < 1e-9):
        e = [0.0, 0.0, 1.0, 1.0]
        return e, Y - D[None] * u[:, None]
    for x1 in XG:
        for x2 in XG:
            t = _t_of_x(x1, x2, u)
            b1 = 3 * (1 - t) ** 2 * t; b2 = 3 * (1 - t) * t * t; b3 = t ** 3
            sw = np.sqrt(w)[None] * D[None]                       # [1, C]
            A = np.stack([(b1[:, None] * sw).ravel(), (b2[:, None] * sw).ravel()], 1)
            r = ((Y - D[None] * b3[:, None]) * np.sqrt(w)[None]).ravel()
            sol, *_ = np.linalg.lstsq(A, r, rcond=None)
            y1, y2 = np.clip(sol, -1.5, 2.5)
            E = b1 * y1 + b2 * y2 + b3
            res = Y - D[None] * E[:, None]
            # 값이 몇 개 없으면 여러 이징이 똑같이 잘 맞아요: 곧은 쪽(x1≈y1, x2≈y2)을 아주 조금 더 좋게 쳐서 늘 같은 답을 골라요
            cost = float(((res ** 2) * w[None]).sum()) + 1e-3 * ((x1 - y1) ** 2 + (x2 - y2) ** 2)
            if best is None or cost < best[0]:
                best = (cost, [float(x1), float(y1), float(x2), float(y2)], res)
    return best[1], best[2]


def keyframes(p, V, tol, max_kf=12):
    """p: 진행도 [N] (오름차순, 0과 1 포함), V: 값 [N, C], tol: 칸별 허용 오차 [C].
    돌려주는 것: [(키 번호, 이징)] — 이징은 그 키에서 시작하는 구간의 것 (마지막 키는 None)."""
    tol = np.asarray(tol, float); w = 1.0 / tol ** 2
    keys = {0: None, len(p) - 1: None}
    stack = [(0, len(p) - 1)]
    while stack:
        a, b = stack.pop()
        inner = np.arange(a + 1, b)
        u = (p[inner] - p[a]) / max(p[b] - p[a], 1e-9)
        D = V[b] - V[a]; Y = V[inner] - V[a][None]
        e, res = fit_ease(u, D, Y, w)
        keys[a] = e
        if len(inner) and len(keys) < max_kf:
            err = (np.abs(res) / tol[None]).max(1)
            k = int(err.argmax())
            if err[k] > 1.0:
                m = int(inner[k]); keys[m] = None
                stack += [(a, m), (m, b)]
    return sorted(keys.items())


def max_error(p, V, kfs, tol):
    """키프레임으로 다시 만든 곡선과 잰 값의 최대 차이 (허용 오차 배수)."""
    idx = [k for k, _ in kfs]
    worst = 0.0
    for (a, e), b in zip(kfs[:-1], idx[1:]):
        u = (p[a:b + 1] - p[a]) / max(p[b] - p[a], 1e-9)
        E = ease_eval(e, u)
        R = V[a][None] + (V[b] - V[a])[None] * E[:, None]
        worst = max(worst, float((np.abs(R - V[a:b + 1]) / np.asarray(tol)[None]).max()))
    return worst
