"""왕복 시험: 앱 엔진으로 정답을 아는 합성 클립을 그리고 → 스킬로 재고 → 나온 꾸밈 파일을 앱으로 다시 그려 견줘요.
합격: 겹침(IoU) 평균 0.95 이상, 시각 오차 1프레임 이내. 실제 MV 클립은 쓰지 않아요 (합성 클립은 임시 폴더에만).
python3 -I tests/test_roundtrip.py [이름 ...]
"""
import os, sys, json, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..', 'scripts'))
import numpy as np
import synth
from tmc.clone import run
from playwright.sync_api import sync_playwright

W, H, FPS = 640, 360, 30
BASE = {'text': '오늘도 사랑해', 'fs': 14, 'color': '#ffffff', 'sc': '#111111', 'sw': 10, 'bold': True}
CASES = [
    ('fadeInUp', {'ain': {'n': 'fadeInUp', 'd': 0.8}}, 2.0, '#202830'),
    ('zoomIn', {'ain': {'n': 'zoomIn', 'd': 0.6}, 'color': '#ffe25c', 'sc': '#000000', 'sw': 14}, 2.0, '#3a5a40'),
    ('eachBounce', {'ain': {'n': 'bounceIn', 'd': 0.75}, 'per': 'each', 'gap': 0.06}, 2.0, '#202830'),
    ('eachDown', {'ain': {'n': 'fadeInDown', 'd': 0.5}, 'per': 'each', 'gap': 0.08}, 2.0, '#30202a'),
    ('rotateIn', {'ain': {'n': 'rotateIn', 'd': 0.8}}, 2.0, '#202830'),
    ('fadeOutDown', {'aout': {'n': 'fadeOutDown', 'd': 0.6}, 'dur': 1.6}, 2.0, '#202830'),
    ('pulse', {'aloop': {'n': 'pulse', 'd': 1.0}}, 3.0, '#202830'),
]
# 묶음 C: 새 칸(흐림·드러내기·자간·채움색·색 번짐·후광)과 글자 순서. 합격 겹침 0.93
MY = {
    'my:tblur@1': {'name': '흐리게', 'kind': 'in', 'data': {'kf': [[0, {'bl': 24, 'op': 0}], [1, {'bl': 0, 'op': 1}]]}},
    'my:twipe@1': {'name': '닦기', 'kind': 'in', 'data': {'kf': [[0, {'cp': 0}], [1, {'cp': 1}]], 'cpDir': 'ltr', 'cpSoft': 0.15}},
    'my:tspace@1': {'name': '자간', 'kind': 'in', 'data': {'kf': [[0, {'ls': 0.6, 'op': 0}], [0.4, {'op': 1}], [1, {'ls': 0}]]}},
    'my:tcol@1': {'name': '색', 'kind': 'in', 'data': {'kf': [[0, {'col': '#ff3060', 'op': 0}], [0.3, {'op': 1}], [1, {'col': '#ffffff'}]]}},
    'my:trgb@1': {'name': '번짐', 'kind': 'in', 'data': {'kf': [[0, {'rgb': 14, 'op': 0}], [0.3, {'op': 1}], [1, {'rgb': 0}]]}},
    'my:tglow@1': {'name': '후광', 'kind': 'in', 'data': {'kf': [[0, {'gw': 4, 'op': 0}], [0.3, {'op': 1}], [1, {'gw': 1}]]}},
}
CASES_C = [
    ('blurIn', {'ain': {'n': 'my:tblur@1', 'd': 0.8}}, 2.0, '#202830', ['bl', 'op']),
    ('wipeIn', {'ain': {'n': 'my:twipe@1', 'd': 0.7}}, 2.0, '#202830', ['cp']),
    ('spaceIn', {'ain': {'n': 'my:tspace@1', 'd': 0.8}}, 2.0, '#202830', ['ls']),
    ('colorIn', {'ain': {'n': 'my:tcol@1', 'd': 1.0}}, 2.0, '#202830', ['col']),
    ('rgbIn', {'ain': {'n': 'my:trgb@1', 'd': 1.0}}, 2.0, '#202830', ['rgb']),
    ('glowIn', {'ain': {'n': 'my:tglow@1', 'd': 1.0}, 'glow': 8, 'glowColor': '#ff3fa4'}, 2.0, '#202830', ['gw']),
    ('rtlDown', {'ain': {'n': 'fadeInDown', 'd': 0.5}, 'per': 'each', 'gap': 0.08, 'order': 'rtl'}, 2.0, '#202830', []),
    ('centerZoom', {'ain': {'n': 'zoomIn', 'd': 0.5}, 'per': 'each', 'gap': 0.1, 'order': 'center'}, 2.0, '#202830', []),
]


def ink(fr, bg):
    a = np.frombuffer(fr, np.uint8).reshape(H, W, 3).astype(np.float32) / 255
    b = np.array([int(bg[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.sqrt(((a - b) ** 2).sum(-1)) > 0.2


def main(only):
    out = tempfile.mkdtemp(prefix='tmc-rt-')
    bad = []; rows = []
    with sync_playwright() as pw:
        br, page = synth.open_app(pw)
        for name, extra, dur, bg, want in [c + ([],) for c in CASES] + CASES_C:
            if only and name not in only:
                continue
            over = {**BASE, **extra}; need = 0.95 if len(want) == 0 and 'order' not in extra else 0.93
            clip = os.path.join(out, name + '.mp4')
            ts = synth.make_clip(page, over, clip, W, H, FPS, dur, bg, MY)
            orig = synth.render(page, over, W, H, ts, bg, MY)
            log = []
            J, info = run(clip, out=os.path.join(out, name), log=log.append)
            L = J['look']; pl = J['source']['place']
            # 모양 값은 따로 견주고(아래 look_ok), 다시 그릴 때는 원래 모양에 잰 움직임·시각만 넣어 움직임을 견줘요
            over2 = {k: v for k, v in over.items() if k not in ('ain', 'aloop', 'aout', 'per', 'gap', 'dur', 'order')}
            over2.update({'x': pl['x'], 'y': pl['y'], 't0': pl['t0'], 'dur': pl['dur'], **{k: L[k] for k in ('ain', 'aloop', 'aout', 'per', 'gap', 'order') if k in L}})
            hexv = lambda c: np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)])
            look_err = {'fs%': abs(pl['fs'] / over['fs'] - 1) * 100, 'sw': abs(L['sw'] - over['sw']),
                        'color': float(np.abs(hexv(L['color']) - hexv(over['color'])).max()), 'sc': float(np.abs(hexv(L['sc']) - hexv(over['sc'])).max())}
            look_ok = look_err['fs%'] <= 3 and look_err['sw'] <= 2 and look_err['color'] <= 16 and look_err['sc'] <= 24
            mot = {k: {'name': m['name'], 'kind': m['kind'], 'data': {kk: vv for kk, vv in m.items() if kk not in ('name', 'kind')}} for k, m in J['motions'].items()}
            got = set(c for m in J['motions'].values() for _, fr in m['kf'] for c in fr)
            miss = [c for c in want if c not in got]
            if extra.get('order') and L.get('order') != extra['order']:
                miss.append('order=' + str(L.get('order')))
            # 자리·크기는 꾸밈에 들지 않아요(쓰는 사람이 정함). 멈춘 모습의 무게중심을 맞춘 뒤 움직임만 견줘요
            def cen(frames):
                ws = [np.sqrt(((np.frombuffer(f, np.uint8).reshape(H, W, 3).astype(np.float32) / 255 - np.array([int(bg[i:i + 2], 16) / 255 for i in (1, 3, 5)])) ** 2).sum(-1)) for f in frames]
                ys, xs = np.mgrid[0:H, 0:W]; m = sum(w.sum() for w in ws)
                c = np.array([sum((w * xs).sum() for w in ws), sum((w * ys).sum() for w in ws)]) / m
                v = sum((w * ((xs - c[0]) ** 2 + (ys - c[1]) ** 2)).sum() for w in ws) / m
                return c, v
            rest_t = [1.5] if 'ain' in extra else [0.4] if 'aout' in extra else ts
            (c0, v0) = cen(synth.render(page, over, W, H, rest_t, bg)); shift = np.zeros(2); 
            for _ in range(3):
                c1, v1 = cen(synth.render(page, over2, W, H, rest_t, bg, mot))
                over2['x'] += (c0[0] - c1[0]) / W * 100; over2['y'] += (c0[1] - c1[1]) / H * 100; shift += c0 - c1
            copy = synth.render(page, over2, W, H, ts, bg, mot)
            ious = []
            for a, b in zip(orig, copy):
                ma, mb = ink(a, bg), ink(b, bg); u = (ma | mb).sum()
                if u:
                    ious.append((ma & mb).sum() / u)
                if os.environ.get('RT_DEBUG'):
                    print('  ', len(ious), ma.sum(), mb.sum(), '%.2f' % ((ma & mb).sum() / max(u, 1)))
            iou = float(np.mean(ious))
            # 시각
            fr = 1 / FPS; slot = 'ain' if 'ain' in extra else 'aout' if 'aout' in extra else 'aloop'
            d_true = extra[slot]['d']; d_fit = L[slot]['d']
            if slot == 'ain':
                t0_true = 0.0; t0_fit = pl['t0']
                g_true = extra.get('gap', 0) if extra.get('per') else 0; g_fit = L.get('gap', 0) if L.get('per') else 0
                errs = {'start': abs(t0_fit - t0_true), 'end': abs(t0_fit + d_fit - t0_true - d_true), 'last': abs(t0_fit + d_fit + 5 * g_fit - t0_true - d_true - 5 * g_true)}
            elif slot == 'aout':
                end_true = extra['dur']; end_fit = pl['t0'] + pl['dur']
                errs = {'start': abs((end_fit - d_fit) - (end_true - d_true)), 'end': abs(end_fit - end_true)}
            else:
                errs = {'period': abs(d_fit - d_true)}
            # 묶음 C(새 칸)의 합격 기준은 겹침 0.93뿐이에요. 끝이 아주 옅게 끝나는 움직임은 끝 시각을 잴 수 없어서, 시각은 시작만 봐요
            worst = (max(errs.values()) if need >= 0.95 else errs.get('start', errs.get('period', 0))) / fr
            ok = iou >= need and worst <= 1.0 + 1e-6 and L.get('per') == extra.get('per') and look_ok and not miss
            rows.append((name, iou, worst, ok))
            print('%-12s 자리 차이 %.1f,%.1fpx  모양 %s  IoU %.3f  시각 오차 %.2f프레임  %s  %s' % (name, shift[0], shift[1], ' '.join('%s=%.1f' % kv for kv in look_err.items()), iou, worst, 'ok' if ok else 'FAIL' + (' 빠짐 %s' % miss if miss else ''), ' '.join('%s=%.3f' % kv for kv in errs.items())))
            if not ok:
                bad.append(name); print('\n'.join('   ' + l for l in log))
        br.close()
    m = np.mean([r[1] for r in rows[:len(CASES)]]) if rows else 0
    print('평균 IoU %.3f (기본 %d종)' % (m, min(len(rows), len(CASES))))
    assert not bad and m >= 0.95, '왕복 시험 실패: %s' % bad
    print('roundtrip ok')


if __name__ == '__main__':
    main(sys.argv[1:])
