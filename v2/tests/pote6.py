# 포테 스튜디오 시험 6: 내 움직임(바깥에서 만든 움직임)과 꾸밈 파일(.potelook.json)
# 1) 내 움직임으로 넣은 bounceIn이 원래 bounceIn과 화소까지 같게 (통째로·글자마다·있는 동안·사라질 때)
# 2) 꾸밈 내보내기 → 꾸밈·움직임 지우기 → 불러오기 → 입히기 하면 처음 모양·움직임 그대로
# 3) 움직임을 고치면 판이 올라 바로 반영 (꾸밈·글자 이름도 새 판으로)
# 4) 작업에 담긴 움직임은 내 움직임에서 지워도 그대로 움직여요 · 모르는 칸은 빼고 알려 줘요 · 예전 꾸밈 그대로
import json, os
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js: page.evaluate(js)
# 글자 하나를 얹은 장면을 그려 화소를 돌려줘요
RENDER = """((o, t) => { const s = { id: 'q', scenes: [{ id: 'z', dur: 3 }], overs: [{ id: 'o', t0: 0, dur: 3, x: 50, y: 50, size: 18, text: '가나다', color: '#ffffff', sc: '#ff0000', sw: 10, ...o }], caps: [], fx: [], bg: '#000000' };
  const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d'); __potato.video.renderSeq(g, s, t, 320, 180); const d = g.getImageData(0, 0, 320, 180).data; let h = 0, n = 0; for (let i = 0; i < d.length; i++) { h = (h * 31 + d[i]) | 0; if (i % 4 === 0 && d[i] > 40) n++; } return [h, n]; })"""
TIMES = [0.05, 0.2, 0.35, 0.5, 0.75, 0.95, 1.5, 2.6, 2.9]

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); page = br.new_page(viewport={'width': 1440, 'height': 860}); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    page.wait_for_function("!!(window.__potato && __potato.video && __potato.motion && __potato.store)")
    page.wait_for_timeout(300)
    # 텍스트 글꼴이 늦게 들어와 화소가 달라지지 않게 한 번 그려 둬요
    P(page, "(%s)({ ain: { n: 'bounceIn', d: 1 } }, 0.5)" % RENDER); page.wait_for_timeout(400)

    # ---- 1) 내 움직임 = 원래 움직임 ----
    MY = {}
    for kind, base in [('in', 'bounceIn'), ('loop', 'tada'), ('out', 'bounceOut')]:
        MY[base] = P(page, "__potato.motion.addMotion({ name: '내 %s', kind: '%s', data: JSON.parse(JSON.stringify(__potato.video.fxLib().ANIM_CSS['%s'])) })" % (base, kind, base))
        assert MY[base] and MY[base].startswith('my:') and MY[base].endswith('@1'), MY
    for a, b in [({'ain': {'n': 'bounceIn', 'd': 1}}, {'ain': {'n': MY['bounceIn'], 'd': 1}}),
                 ({'ain': {'n': 'bounceIn', 'd': 1}, 'per': 'each', 'gap': 0.1}, {'ain': {'n': MY['bounceIn'], 'd': 1}, 'per': 'each', 'gap': 0.1}),
                 ({'aloop': {'n': 'tada', 'd': 1.2}}, {'aloop': {'n': MY['tada'], 'd': 1.2}}),
                 ({'aout': {'n': 'bounceOut', 'd': 0.8}}, {'aout': {'n': MY['bounceOut'], 'd': 0.8}})]:
        for t in TIMES:
            x = P(page, "(%s)(%s, %f)" % (RENDER, json.dumps(a), t)); y = P(page, "(%s)(%s, %f)" % (RENDER, json.dumps(b), t))
            assert x == y, (a, t, x, y)
        assert len({tuple(P(page, "(%s)(%s, %f)" % (RENDER, json.dumps(b), t))) for t in TIMES}) > 2   # 정말 움직여요
    # 같은 값 (계산기끼리): 진행도마다 animAt과 myAt이 같아요
    diff = P(page, """(() => { const F = __potato.video.fxLib(), M = __potato.motion; let m = 0; for (let i = 0; i <= 100; i++) { const p = i / 100, a = F.animAt('bounceIn', p, 120, 40, 0.6), b = M.myAt('%s', p, 120, 40, 0.6); for (const k of ['tx','ty','sx','sy','r','rx','ry','kx','ky','op','ox','oy']) m = Math.max(m, Math.abs(a[k] - b[k])); } return m; })()""" % MY['bounceIn'])
    assert diff < 1e-9, diff
    # 고르는 목록에 '내 움직임' 묶음 (그 칸에 맞는 것만)
    assert P(page, "__potato.motion.myMotions().map(m => m.kind)") == ['in', 'loop', 'out']

    # ---- 2) 꾸밈 파일 내보내기 → 지우기 → 불러오기 ----
    LOOK = {'color': '#ffee00', 'sc': '#0000ff', 'sw': 14, 'bold': True, 'per': 'each', 'gap': 0.08, 'ain': {'n': MY['bounceIn'], 'd': 0.9}, 'aloop': {'n': MY['tada'], 'd': 1.1}, 'aout': {'n': 'fadeOut', 'd': 0.4}}
    P(page, "__potato.settings.set('videoLooks', [{ id: 'old1', name: '예전 꾸밈', look: { color: '#ff0000', ain: { n: 'fadeIn', d: 0.6 } } }, { id: 'l1', name: 'MV 자막', look: %s }])" % json.dumps(LOOK))
    FILE = P(page, "JSON.stringify(__potato.motion.lookFile(__potato.settings.get('videoLooks')[1], __potato.video.LOOKS))")
    j = json.loads(FILE)
    assert j['format'] == 'pote-look' and j['version'] == 1 and j['name'] == 'MV 자막' and set(j['motions']) == {MY['bounceIn'], MY['tada']}, j.keys()
    assert j['motions'][MY['bounceIn']]['kind'] == 'in' and j['look']['aout'] == {'n': 'fadeOut', 'd': 0.4}
    before = [P(page, "(%s)(%s, %f)" % (RENDER, json.dumps(LOOK), t)) for t in TIMES]
    P(page, "__potato.settings.set('videoLooks', __potato.settings.get('videoLooks').filter(L => L.id !== 'l1')); __potato.settings.set('videoMotions', [])")
    IMPORT = "(txt => __potato.video.lookImport([new File([txt], '꾸밈.potelook.json', { type: 'application/json' })]))"
    P(page, "(%s)(%s)" % (IMPORT, json.dumps(FILE)))
    page.wait_for_function("__potato.settings.get('videoLooks').some(L => L.name === 'MV 자막')")
    L2 = P(page, "__potato.settings.get('videoLooks').find(L => L.name === 'MV 자막').look")
    assert P(page, "__potato.motion.myMotions().length") == 2 and L2['ain']['n'] == MY['bounceIn'], (L2, P(page, "__potato.motion.myMotions()"))
    after = [P(page, "(%s)(%s, %f)" % (RENDER, json.dumps(L2), t)) for t in TIMES]
    assert before == after
    # 입히기 (wearLook): 글자에 그대로 들어가고, 작업에도 움직임이 한 벌 담겨요
    worn = P(page, "(() => { const o = { text: '가' }; __potato.video.wearLook(o, __potato.settings.get('videoLooks').find(L => L.name === 'MV 자막')); return o; })()")
    assert worn['ain'] == L2['ain'] and worn['color'] == '#ffee00' and MY['bounceIn'] in P(page, "Object.keys(__potato.state.project.motions || {})")
    # 같은 이름으로 다시 불러오면 묻고, '둘 다 두기'는 (2)를 붙여요. 같은 움직임은 새로 늘지 않아요
    P(page, "(%s)(%s)" % (IMPORT, json.dumps(FILE))); page.wait_for_selector('.dlg >> text=같은 이름의 꾸밈'); page.click('.dlg button:has-text("둘 다 두기")')
    page.wait_for_function("__potato.settings.get('videoLooks').some(L => L.name === 'MV 자막 (2)')")
    assert P(page, "__potato.motion.myMotions().length") == 2
    # 예전 꾸밈은 그대로
    assert P(page, "__potato.settings.get('videoLooks').find(L => L.id === 'old1').look") == {'color': '#ff0000', 'ain': {'n': 'fadeIn', 'd': 0.6}}

    # ---- 3) 움직임을 고치면 바로 반영 ----
    mid = MY['bounceIn'][3:].split('@')[0]
    P(page, "__potato.state.project.sequences = [{ id: 's1', scenes: [], overs: [{ id: 'oo', text: '가', ain: { n: '%s', d: 1 } }], caps: [], fx: [] }]" % MY['bounceIn'])
    n2 = P(page, "__potato.motion.updateMotion('%s', { data: JSON.parse(JSON.stringify(__potato.video.fxLib().ANIM_CSS['zoomIn'])) })" % mid)
    assert n2.endswith('@2') and n2 != MY['bounceIn'], n2
    assert P(page, "__potato.settings.get('videoLooks').find(L => L.name === 'MV 자막').look.ain.n") == n2
    assert P(page, "__potato.state.project.sequences[0].overs[0].ain.n") == n2
    for t in [0.1, 0.3, 0.6]:
        assert P(page, "(%s)({ ain: { n: 'zoomIn', d: 1 } }, %f)" % (RENDER, t)) == P(page, "(%s)({ ain: { n: '%s', d: 1 } }, %f)" % (RENDER, n2, t)), t

    # ---- 4) 작업에 담긴 움직임은 내 움직임을 지워도 그대로 ----
    P(page, "__potato.settings.set('videoMotions', [])")
    for t in [0.2, 0.5]:
        assert P(page, "(%s)({ ain: { n: '%s', d: 1 } }, %f)" % (RENDER, MY['bounceIn'], t)) == P(page, "(%s)({ ain: { n: 'bounceIn', d: 1 } }, %f)" % (RENDER, t))
    # 지울 때 쓰는 꾸밈을 알려 줘요
    P(page, "__potato.motion.addMotion({ name: '쓰이는 움직임', kind: 'in', data: { kf: [[0, { op: 0 }], [1, { op: 1 }]] }, id: 'used1' }); __potato.settings.set('videoLooks', [...__potato.settings.get('videoLooks'), { id: 'l9', name: '쓰는 꾸밈', look: { ain: { n: 'my:used1@1', d: 1 } } }])")
    assert P(page, "__potato.motion.looksUsing('used1')") == ['쓰는 꾸밈']
    # 모르는 칸은 빼고 알려 줘요 (새 칸 bl·cp는 받아요)
    bad = {'format': 'pote-look', 'version': 1, 'name': '새 칸', 'look': {'color': '#ffffff', 'wobbly': 3, 'ain': {'n': 'my:zz1@1', 'd': 0.5}}, 'motions': {'my:zz1@1': {'name': '흐리게', 'kind': 'in', 'kf': [[0, {'op': 0, 'bl': 12, 'cp': 0, 'zz': 1}], [1, {'op': 1, 'bl': 0, 'cp': 1}]]}}}
    P(page, "(%s)(%s)" % (IMPORT, json.dumps(json.dumps(bad))))
    page.wait_for_function("__potato.settings.get('videoLooks').some(L => L.name === '새 칸')")
    tx = ' '.join(page.locator('.toast').all_inner_texts()); assert 'wobbly' in tx and 'zz' in tx, tx
    m = P(page, "__potato.motion.myMotions().find(m => m.id === 'zz1')"); assert m['data']['kf'][0][1] == {'op': 0, 'bl': 12, 'cp': 0}, m
    # 망가진 파일은 아무것도 넣지 않아요
    k0 = P(page, "__potato.settings.get('videoLooks').length"); P(page, "(%s)('{not json')" % IMPORT); page.wait_for_timeout(300)
    assert P(page, "__potato.settings.get('videoLooks').length") == k0 and '불러오지 못했어요' in ' '.join(page.locator('.toast').all_inner_texts())
    assert P(page, "!!__potato.cmds().find(c => c.id === 'video.lookImport')")

    assert not errs, errs
    br.close()
print('pote6 통과')
