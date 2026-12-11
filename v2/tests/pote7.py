# 포테 스튜디오 시험 7: 내 움직임의 새 칸 (흐림 bl · 드러내기 cp · 자간 ls · 후광 gw · 채움색 col · 색 번짐 rgb) 과 글자 순서 order
# 1) 칸마다 중간에는 모양이 바뀌고, 끝나면(진행도 1) 새 칸 없는 모양과 화소까지 같아요 (통째로·글자마다)
# 2) 있는 동안·사라질 때에 건 새 칸도 그려요 (글자마다 그리기 중에도)
# 3) 글자 순서: 오른쪽부터·가운데부터·정해진 뒤섞기 (같은 글이면 늘 같게)
# 4) 빠르기: 1080p, 30글자, 글자마다 + 흐림 + 드러내기 한 장 그리기
import json, os, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js: page.evaluate(js)
# 장면을 그려 [해시, 밝은 칸 수, 왼쪽 반 밝은 칸, 오른쪽 반 밝은 칸, 빨강-파랑]
RENDER = """((o, t) => { const s = { id: 'q', scenes: [{ id: 'z', dur: 3 }], overs: [{ id: 'o', t0: 0, dur: 3, x: 50, y: 50, fs: 16, text: '가나다라마', color: '#ffffff', sc: '#000000', sw: 8, ...o }], caps: [], fx: [], bg: '#202830' };
  const c = document.createElement('canvas'); c.width = 480; c.height = 270; const g = c.getContext('2d', { willReadFrequently: true }); __potato.video.renderSeq(g, s, t, 480, 270); const d = g.getImageData(0, 0, 480, 270).data;
  let h = 0, n = 0, L = 0, R = 0, rb = 0; for (let i = 0; i < d.length; i += 4) { h = (h * 31 + d[i] + d[i + 1] * 7 + d[i + 2] * 13) | 0; if (d[i] + d[i + 1] + d[i + 2] > 300) { n++; if ((i / 4) % 480 < 240) L++; else R++; } rb += d[i] - d[i + 2]; } return [h, n, L, R, Math.round(rb / 1000)]; })"""

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); page = br.new_page(viewport={'width': 1440, 'height': 860}); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    page.wait_for_function("!!(window.__potato && __potato.video && __potato.motion)")
    P(page, "(%s)({}, 1)" % RENDER); page.wait_for_timeout(500)
    add = lambda kind, data: P(page, "__potato.motion.addMotion({ name: '시험', kind: '%s', data: %s })" % (kind, json.dumps(data)))
    plain = {False: P(page, "(%s)({}, 1.5)" % RENDER), True: P(page, "(%s)({ per: 'each', gap: 0.05, ain: { n: 'fadeIn', d: 0.1 } }, 1.5)" % RENDER)}
    CASES = {
        'bl': ([[0, {'bl': 20}], [1, {'bl': 0}]], {}),
        'cp': ([[0, {'cp': 0}], [1, {'cp': 1}]], {'cpDir': 'ltr', 'cpSoft': 0.1}),
        'ls': ([[0, {'ls': 0.6}], [1, {'ls': 0}]], {}),
        'gw': ([[0, {'gw': 4}], [1, {'gw': 1}]], {}),
        'col': ([[0, {'col': '#ff0000'}], [1, {'col': '#ffffff'}]], {}),
        'rgb': ([[0, {'rgb': 12}], [1, {'rgb': 0}]], {}),
    }
    for k, (kf, extra) in CASES.items():
        n = add('in', {'kf': kf, **extra})
        for each in (False, True):
            o = {'ain': {'n': n, 'd': 1}, 'glow': 6 if k == 'gw' else 0}
            ref = plain[each] if k != 'gw' else P(page, "(%s)(%s, 1.5)" % (RENDER, json.dumps({'glow': 6, **({'per': 'each', 'gap': 0.05, 'ain': {'n': 'fadeIn', 'd': 0.1}} if each else {})})))
            if each: o.update({'per': 'each', 'gap': 0.05})
            mid = P(page, "(%s)(%s, 0.3)" % (RENDER, json.dumps(o))); end = P(page, "(%s)(%s, 1.5)" % (RENDER, json.dumps(o)))
            assert end == ref, (k, each, end, ref)
            assert mid[0] != ref[0], (k, each, '중간에 바뀌지 않음')
            if k == 'cp' and not each: assert mid[3] < mid[2] * 0.3, ('왼쪽부터 드러나기', mid)
            if k == 'col': assert mid[4] > ref[4] + 20, ('빨갛게', mid, ref)
            if k == 'ls': assert mid[1] > ref[1] * 0.8 and mid[0] != ref[0]
        print('ok', k)
    # 있는 동안·사라질 때 + 글자마다 그리기 중에도
    nl = add('loop', {'kf': [[0, {'bl': 0}], [0.5, {'bl': 16}], [1, {'bl': 0}]]})
    a = P(page, "(%s)(%s, 0.5)" % (RENDER, json.dumps({'aloop': {'n': nl, 'd': 2}}))); b = P(page, "(%s)({}, 0.5)" % RENDER)
    assert a[0] != b[0], '있는 동안 흐림'
    a = P(page, "(%s)(%s, 1.0)" % (RENDER, json.dumps({'aloop': {'n': nl, 'd': 2}, 'per': 'each', 'gap': 0.02, 'ain': {'n': 'fadeIn', 'd': 0.1}})))
    b = P(page, "(%s)(%s, 1.0)" % (RENDER, json.dumps({'per': 'each', 'gap': 0.02, 'ain': {'n': 'fadeIn', 'd': 0.1}})))
    assert a[0] != b[0], '글자마다 그릴 때 있는 동안 흐림'
    no = add('out', {'kf': [[0, {'cp': 1}], [1, {'cp': 0}]], 'cpDir': 'rtl'})
    a = P(page, "(%s)(%s, 2.7)" % (RENDER, json.dumps({'aout': {'n': no, 'd': 0.6}})))
    assert a[2] < a[3] * 0.5, ('사라질 때 오른쪽부터 남기', a)   # rtl 드러내기를 되감으면 오른쪽이 남아요
    print('ok loop/out')
    # 글자 순서
    F = lambda order, t: P(page, "(%s)(%s, %f)" % (RENDER, json.dumps({'per': 'each', 'gap': 0.3, 'ain': {'n': 'fadeIn', 'd': 0.05}, **({'order': order} if order else {})}), t))
    l, r, c = F(None, 0.1), F('rtl', 0.1), F('center', 0.1)
    assert l[2] > 0 and l[3] == 0, ('왼쪽부터', l)
    assert r[3] > 0 and r[2] == 0, ('오른쪽부터', r)
    assert c[1] > 0 and c[2] > 0 and c[1] < l[1] * 2, ('가운데부터', c)
    x1, x2 = F('random', 0.4), F('random', 0.4)
    assert x1 == x2 and x1 != F(None, 0.4), ('뒤섞기는 늘 같게', x1)
    assert F('center', 2) == F(None, 2), '다 나오면 같아요'
    print('ok order')
    # 빠르기
    nf = add('in', {'kf': [[0, {'bl': 12, 'cp': 0, 'op': 0}], [1, {'bl': 0, 'cp': 1, 'op': 1}]], 'cpDir': 'ltr'})
    ms = P(page, """(() => { const s = { id: 'q', scenes: [{ id: 'z', dur: 9 }], overs: [{ id: 'o', t0: 0, dur: 9, x: 50, y: 50, fs: 6, text: '오늘도 너를 생각하며 이 노래를 불러 사랑해 고마워 내일도 함께', color: '#ffffff', sc: '#000000', sw: 8, per: 'each', gap: 0.05, ain: { n: '%s', d: 1 } }], caps: [], fx: [], bg: '#000' };
      const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const g = c.getContext('2d'); for (let i = 0; i < 5; i++) __potato.video.renderSeq(g, s, i / 30, 1920, 1080);
      const t0 = performance.now(); for (let i = 0; i < 60; i++) __potato.video.renderSeq(g, s, 0.3 + i / 30, 1920, 1080); g.getImageData(0, 0, 1, 1); return (performance.now() - t0) / 60; })()""" % nf)
    print('1080p 30글자 글자마다+흐림+드러내기: 한 장 %.1fms' % ms)
    assert ms < 33, ms
    assert not errs, errs
    br.close()
print('pote7 ok')
