# 포테 스튜디오 시험: 가림막 붓, 채우기의 틈 막기·참고할 곳, 자유 변형(원근·비틀기), 좌우 대칭·자
import os, sys, tempfile, struct, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


# 흰 바탕 한가운데 검은 테두리 네모. 오른쪽 변 가운데에 4px 틈이 있어요 (채우기가 새는 곳)
def pic(x, y):
    edge = (100 <= x < 300 and 80 <= y < 220) and not (106 <= x < 294 and 86 <= y < 214)
    gap = x >= 294 and 148 <= y < 152
    return (0, 0, 0, 255) if edge and not gap else (255, 255, 255, 255)


# 네모(0~1) → 네 점으로 보내는 변환 (warp.js와 같은 식): 그림의 한 점이 변형 뒤 어디로 가는지 따로 계산해서 견줘요
def quad_map(q, u, v):
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = q
    dx1, dx2, sx, dy1, dy2, sy = x1 - x2, x3 - x2, x0 - x1 + x2 - x3, y1 - y2, y3 - y2, y0 - y1 + y2 - y3
    den = dx1 * dy2 - dx2 * dy1; g = (sx * dy2 - dx2 * sy) / den; h = (dx1 * sy - sx * dy1) / den
    a, b, c, d, e, f = x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0
    w = g * u + h * v + 1
    return ((a * u + b * v + c) / w, (d * u + e * v + f) / w)


tmp = tempfile.mkdtemp(); src = os.path.join(tmp, '네모.png'); open(src, 'wb').write(png_bytes(400, 300, pic))
P = lambda page, js: page.evaluate(js)
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
HN = "__potato.store.history.items.length"
AT = "__potato.store.history.at"
LABEL = "__potato.store.history.items[__potato.store.history.at].label"
PX = "(async (x, y) => { const c = %s, f = await __potato.image.flatten(c); const d = f.getContext('2d').getImageData(x, y, 1, 1).data; return [d[0], d[1], d[2], d[3]]; })" % AC
SEL = "(() => { const c = %s; return c.layers.find(l => l.id === __potato.state.project.sel); })()" % AC

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(src)
    page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(300)
    at = lambda x, y: tuple(P(page, "(() => { const v = __potato.image.view, r = document.querySelector('.viewport').getBoundingClientRect(); return [r.left + v.ox + %f * v.zoom, r.top + v.oy + %f * v.zoom]; })()" % (x, y)))
    px = lambda x, y: page.evaluate(PX + "(%d, %d)" % (x, y))
    SET = lambda key, kv: P(page, "__potato.settings.set('%s', { ...(__potato.settings.get('%s') || {}), %s })" % (key, key, kv))
    SETP = lambda kv: SET('paint', kv)
    focus = lambda: page.locator('canvas.viewport').focus()
    def screen(x, y):
        sx, sy = at(x, y); return P(page, "(() => { const cv = document.querySelector('canvas.viewport'), r = cv.getBoundingClientRect(), k = cv.width / r.width, d = cv.getContext('2d').getImageData(Math.round((%f - r.left) * k), Math.round((%f - r.top) * k), 1, 1).data; return [d[0], d[1], d[2]]; })()" % (sx, sy))
    def rec(f, n=1):   # f를 하고 기록이 n개 늘 때까지 기다려요
        h1 = P(page, AT); f(); page.wait_for_function(AT + " === %d" % (h1 + n), timeout=10000); page.wait_for_timeout(80)
    def drag(x0, y0, x1, y1, steps=5, mods=None):
        a = at(x0, y0); b = at(x1, y1)
        for m in mods or []: page.keyboard.down(m)
        page.mouse.move(*a); page.mouse.down(); page.mouse.move(*b, steps=steps); page.mouse.up()
        for m in mods or []: page.keyboard.up(m)
    stroke = lambda x0, y0, x1, y1, mods=None: rec(lambda: drag(x0, y0, x1, y1, mods=mods))
    click = lambda x, y: rec(lambda: page.mouse.click(*at(x, y)))
    undo = lambda: (page.keyboard.press('Control+z'), page.wait_for_timeout(350))
    baseId = P(page, AC + ".layers[0].id")
    BASE = "(%s.layers.find(l => l.id === '%s'))" % (AC, baseId)
    pick = lambda: P(page, "__potato.image.pickLayer('%s', 'one')" % baseId)   # 되돌리면 고른 레이어도 그때로 돌아가서, 다시 골라요
    red = lambda a: a[0] > 200 and a[1] < 60 and a[2] < 60 and a[3] > 250
    white = lambda a: a[0] > 235 and a[1] > 235 and a[2] > 235 and a[3] > 250
    black = lambda a: a[0] < 40 and a[1] < 40 and a[2] < 40 and a[3] > 250

    # ---- 1) 채우기: 틈 막기 ----
    focus(); page.keyboard.press('Alt+Shift+N'); page.wait_for_function(AC + ".layers.length === 2")
    page.keyboard.press('g'); assert P(page, "__potato.image.view.tool") == 'fill'
    FB = '.optbar button[aria-label="틈 막기와 참고할 곳"]'; assert page.locator(FB).count() == 1 and '틈 막기' in page.inner_text(FB)
    SETP("color: '#ff0000', alpha: 100, ftol: 20, fcontig: true"); SET('fillOpt', "gap: 0, ref: 'all'")
    click(200, 150); assert red(px(200, 150)) and red(px(30, 30)), (px(200, 150), px(30, 30))   # 틈 막기 없이는 4px 틈으로 바깥까지 새요
    undo(); assert white(px(30, 30))
    # 위쪽 줄의 단추로 고르면 값이 바뀌고 단추에 보여요 (좁은 화면에서도 단추가 다 보여요)
    b = page.locator(FB).bounding_box(); ob = page.locator('.optbar').bounding_box(); assert b['x'] + b['width'] <= ob['x'] + ob['width'] + 1, (b, ob)
    page.click(FB); page.click('.menu-item >> text=보통 틈 (8px)'); assert P(page, "__potato.settings.get('fillOpt').gap") == 8 and '틈 8px' in page.inner_text(FB)
    page.click(FB); page.click('.menu-item >> text=선화 레이어'); assert P(page, "__potato.settings.get('fillOpt').ref") == 'line' and '선화' in page.inner_text(FB); page.wait_for_selector('.toast >> text=선화 레이어로 쓰기')
    page.click(FB); page.click('.menu-item >> text=보이는 그대로'); assert P(page, "__potato.settings.get('fillOpt').ref") == 'all'
    SET('fillOpt', "gap: 10"); click(200, 150); assert P(page, LABEL) == '채우기'
    a = [px(200, 150), px(110, 90), px(290, 210), px(108, 150), px(291, 150)]; assert all(red(v) for v in a), a   # 안쪽은 선에 닿을 때까지 꽉 차요 (틈 바로 앞도)
    b = [px(30, 30), px(340, 150), px(310, 150), px(200, 40), px(200, 260)]; assert all(white(v) for v in b), b   # 바깥으로는 안 새요
    assert black(px(103, 150)) and black(px(200, 83)), (px(103, 150), px(200, 83))   # 선은 그대로
    assert len(P(page, AC + ".layers")) == 2
    # 선 바로 옆(넓힌 띠 안)을 눌러도 그 칸이 채워져요
    undo(); click(108, 100); assert red(px(200, 150)) and white(px(30, 30)), (px(200, 150), px(30, 30))
    # 큰 그림에서도 금방 (2000 × 1500 화소를 직접 계산)
    ms = P(page, """(() => { const W = 2000, H = 1500, d = new Uint8ClampedArray(W * H * 4).fill(255); for (let y = 300; y < 1200; y++) for (let x = 400; x < 1600; x++) if ((x < 410 || x >= 1590 || y < 310 || y >= 1190) && !(x >= 1590 && y > 700 && y < 708)) { const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; }
      const t0 = performance.now(), on = __potato.image.fillplus.gapFill(d, W, H, 1000, 750, 50, 6), ms = performance.now() - t0; return [ms, on[750 * W + 1000], on[100 * W + 100], on[750 * W + 412], on[704 * W + 1620]]; })()""")
    assert ms[0] < 3000 and ms[1:] == [1, 0, 1, 0], ms

    # ---- 2) 채우기: 참고할 곳 ----
    undo(); assert white(px(200, 150))
    # 고른 레이어만: 고른 레이어(빈 그리기 레이어)만 보니 선에 막히지 않고 전체가 채워져요
    SET('fillOpt', "gap: 0, ref: 'layer'"); click(200, 150); assert red(px(200, 150)) and red(px(30, 30)) and red(px(103, 150)), (px(30, 30), px(103, 150))
    undo()
    # 선화 레이어: 정한 것이 없으면 알려 주고 아무것도 안 해요
    SET('fillOpt', "ref: 'line'"); h1 = P(page, HN); page.mouse.click(*at(200, 150)); page.wait_for_selector('.toast >> text=선화 레이어가 아직 없어요'); assert P(page, HN) == h1
    # 원래 그림을 선화로 정하고, 그 위를 파랑으로 다 덮어도 선화만 보고 채워요
    paintId = P(page, "__potato.state.project.sel")
    P(page, "__potato.image.pickLayer('%s', 'one')" % baseId); rec(lambda: P(page, "__potato.run('layer.ref')")); assert P(page, SEL + ".ref") is True and P(page, LABEL) == '선화 레이어로 쓰기'
    assert page.locator('.layer >> text=선화').count() >= 1
    P(page, "__potato.image.pickLayer('%s', 'one')" % paintId); SETP("color: '#0000ff'"); rec(lambda: P(page, "__potato.run('layer.fillColor')")); a = px(200, 150); assert a[2] > 200 and a[0] < 60, a
    SETP("color: '#ff0000'"); SET('fillOpt', "gap: 10, ref: 'line'"); click(200, 150)
    a = px(30, 30); assert red(px(200, 150)) and red(px(291, 150)) and a[2] > 200 and a[0] < 60, (px(200, 150), a)   # 안쪽만 빨강, 바깥은 파랑 그대로
    undo(); undo(); SET('fillOpt', "gap: 0, ref: 'all'")
    P(page, "__potato.image.pickLayer('%s', 'one')" % baseId); rec(lambda: P(page, "__potato.run('layer.ref')")); assert not P(page, SEL + ".ref")
    undo(); undo(); assert not P(page, AC + ".layers[0].ref")

    # ---- 3) 가림막 붓 ----
    P(page, "__potato.image.pickLayer('%s', 'one')" % baseId); focus(); page.keyboard.press('q'); assert P(page, "__potato.image.view.tool") == 'mask'
    assert page.locator('.optbar select[aria-label="가림막 붓 방식"]').count() == 1
    SET('maskBrush', "size: 40, soft: 0, show: false"); assert not P(page, SEL + ".maskId")
    # 끄는 동안에도 바로 가려져 보여요 (손을 떼기 전)
    a0 = at(40, 40); b0 = at(90, 40); h1 = P(page, AT); page.mouse.move(*a0); page.mouse.down(); page.mouse.move(*b0, steps=5); page.wait_for_timeout(250)
    s = screen(60, 40); assert s[0] < 130 and P(page, AT) == h1, s   # 흰 그림 대신 바둑판이 비쳐요
    page.mouse.up(); page.wait_for_function(AT + " === %d" % (h1 + 1)); page.wait_for_timeout(80)
    assert P(page, LABEL) == '가림막 붓' and P(page, SEL + ".maskId") and P(page, SEL + ".mediaId === " + AC + ".src")   # 그림은 그대로, 가림막만 생겨요
    a = px(60, 40); b = px(60, 75); c2 = px(200, 40); assert a[3] == 0 and white(b) and white(c2), (a, b, c2)
    assert page.locator('.layer >> text=가림막').count() >= 1
    # 다시 보이기: 칠한 곳이 돌아와요 (Alt를 누른 채 칠해도 같아요)
    SET('maskBrush', "show: true"); stroke(40, 40, 62, 40); assert P(page, LABEL) == '가린 곳 다시 보이기'
    a = px(50, 40); b = px(88, 40); assert white(a) and b[3] == 0, (a, b)
    SET('maskBrush', "show: false"); stroke(88, 40, 89, 40, mods=['Alt']); assert white(px(88, 40)), px(88, 40)
    # 가장자리 부드럽게: 붓 가장자리는 반쯤 비쳐요
    SET('maskBrush', "size: 60, soft: 100"); stroke(350, 250, 351, 250); a = px(350, 250); b = px(350, 235); assert a[3] < 20 and 40 < b[3] < 220, (a, b)
    # [ ]로 굵기, 붓질마다 되돌리기 한 번
    page.keyboard.press(']'); assert P(page, "__potato.settings.get('maskBrush').size") == 72
    undo(); assert white(px(350, 250)); undo(); assert px(88, 40)[3] == 0; undo(); undo(); assert not P(page, SEL + ".maskId") and white(px(60, 40))
    # 돌리고 뒤집고 줄인 레이어에서도 칠한 그 자리가 가려져요
    P(page, "__potato.image.pickLayer('%s', 'one')" % baseId); assert P(page, "__potato.state.project.sel") == baseId
    P(page, "(() => { const l = %s; l.rot = 90; l.flipX = true; l.scale = 0.8; l.x = 40; l.y = 30; __potato.store.commit('돌리기'); })()" % SEL)
    SET('maskBrush', "size: 30, soft: 0"); stroke(130, 100, 131, 100)
    a = [px(130, 100), px(270, 100), px(130, 200), px(270, 200), px(130, 135)]; assert a[0][3] == 0 and all(v[3] == 255 for v in a[1:]), a
    # 가림막 뒤집기
    rec(lambda: P(page, "__potato.run('layer.maskInvert')")); a = [px(130, 100), px(270, 100)]; assert a[0][3] == 255 and a[1][3] == 0, a
    undo(); undo(); undo(); assert not P(page, SEL + ".maskId") and P(page, SEL + ".rot") == 0

    # ---- 4) 자유 변형 ----
    pick();     page.keyboard.press('v'); page.keyboard.press('Control+Alt+t'); page.wait_for_selector('.warp-bar'); assert P(page, "__potato.image.warp.warpOn()")
    mid0 = P(page, SEL + ".mediaId"); h1 = P(page, AT)
    drag(0, 0, 100, 60); page.wait_for_timeout(250); s = screen(30, 20); assert s[0] < 130, s   # 미리 보기: 왼쪽 위가 비어요
    assert white(px(30, 20)) and P(page, AT) == h1   # 아직 그림은 그대로
    # Esc: 그만두면 아무것도 안 바뀌어요
    page.keyboard.press('Escape'); page.wait_for_timeout(200); assert page.locator('.warp-bar').count() == 0 and P(page, AT) == h1 and P(page, SEL + ".mediaId") == mid0 and screen(30, 20)[0] > 235
    # 비틀기: 왼쪽 위 모서리만 끌고 Enter
    pick(); P(page, "__potato.run('layer.warp')"); page.wait_for_selector('.warp-bar'); drag(0, 0, 100, 60); page.wait_for_timeout(100)
    rec(lambda: page.keyboard.press('Enter')); assert P(page, LABEL) == '자유 변형' and page.locator('.warp-bar').count() == 0 and P(page, AT) == h1 + 1
    Q = [(100, 60), (400, 0), (400, 300), (0, 300)]; mp = lambda x, y: tuple(round(v) for v in quad_map(Q, x / 400, y / 300))
    a = [px(30, 20), px(60, 20), px(20, 100)]; assert all(v[3] == 0 for v in a), a   # 끌어낸 곳은 비어요
    a = [px(*mp(200, 150)), px(*mp(30, 30)), px(*mp(370, 270)), px(395, 295), px(110, 68), px(390, 8), px(8, 290)]; assert all(white(v) for v in a), a
    a = [px(*mp(200, 83)), px(*mp(200, 217)), px(*mp(103, 150)), px(*mp(297, 120))]; assert all(black(v) for v in a), a   # 검은 테두리가 계산한 자리로 옮겨졌어요
    # 이음매가 없어요: 흰 곳(테두리에서 떨어진 안쪽)을 촘촘히 훑어도 비치거나 어두운 화소가 없어요
    bad = P(page, """(async () => { const c = %s, f = await __potato.image.flatten(c), d = f.getContext('2d').getImageData(0, 0, 400, 300).data; let bad = 0;
      for (let y = 120; y < 196; y++) for (let x = 200; x < 280; x++) { const i = (y * 400 + x) * 4; if (d[i + 3] < 255 || d[i] < 240) bad++; }
      for (let y = 240; y < 296; y++) for (let x = 40; x < 396; x++) { const i = (y * 400 + x) * 4; if (d[i + 3] < 255 || d[i] < 240) bad++; }
      for (let y = 30; y < 290; y++) for (let x = 335; x < 396; x++) { const i = (y * 400 + x) * 4; if (d[i + 3] < 255 || d[i] < 240) bad++; } return bad; })()""" % AC)
    assert bad == 0, bad
    assert P(page, SEL + ".mediaId") != mid0 and P(page, SEL + ".rot") == 0
    undo(); assert P(page, BASE + ".mediaId") == mid0 and white(px(30, 20)) and P(page, BASE + ".x") == 0
    # 원근: 왼쪽 위를 안으로 끌면 오른쪽 위도 같이 안으로 와요
    pick(); P(page, "__potato.run('layer.warp')"); page.wait_for_selector('.warp-bar'); page.click('.warp-bar >> text=원근'); drag(0, 0, 80, 0)
    q = P(page, "__potato.image.view.warp.q.map(p => [Math.round(p.x), Math.round(p.y)])"); assert q == [[80, 0], [320, 0], [400, 300], [0, 300]], q
    rec(lambda: page.click('.warp-bar >> text=적용')); a = [px(20, 20), px(380, 20), px(200, 20), px(20, 290), px(380, 290)]; assert a[0][3] == 0 and a[1][3] == 0 and all(white(v) for v in a[2:]), a
    Q = [(80, 0), (320, 0), (400, 300), (0, 300)]; a = [px(*mp(200, 83)), px(*mp(103, 150))]; assert all(black(v) for v in a), a
    undo(); assert P(page, BASE + ".mediaId") == mid0
    # 가림막이 있는 레이어, 돌린 레이어: 가림막도 같은 모양으로 따라가요
    pick(); page.keyboard.press('q'); SET('maskBrush', "size: 40, soft: 0, show: false"); stroke(350, 250, 351, 250); assert px(350, 250)[3] == 0
    page.keyboard.press('v'); pick(); P(page, "__potato.run('layer.warp')"); page.wait_for_selector('.warp-bar'); drag(400, 300, 300, 250); rec(lambda: page.keyboard.press('Enter'))
    Q = [(0, 0), (400, 0), (300, 250), (0, 300)]; m = mp(350, 250); a = [px(*m), px(m[0] - 40, m[1]), px(350, 250), px(*mp(200, 217))]; assert a[0][3] == 0 and white(a[1]) and a[2][3] == 0 and black(a[3]), (m, a)
    assert P(page, SEL + ".maskId")
    undo(); undo(); assert not P(page, BASE + ".maskId") and P(page, BASE + ".mediaId") == mid0
    # 글자 레이어는 그림이 돼요 (알려 줘요)
    page.mouse.click(*at(200, 40), button='right'); page.click('.menu-item >> text=여기에 글자 넣기'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('가나다')
    rec(lambda: page.keyboard.press('Control+Enter')); assert P(page, SEL + ".text.text") == '가나다'
    P(page, "__potato.run('layer.warp')"); page.wait_for_selector('.warp-bar'); q = P(page, "__potato.image.view.warp.q.map(p => [p.x, p.y])"); drag(q[0][0], q[0][1], q[0][0] - 30, q[0][1] - 20)
    rec(lambda: page.keyboard.press('Enter')); page.wait_for_selector('.toast >> text=이제 그림이 됐어요'); assert not P(page, SEL + ".text")
    undo(); assert P(page, SEL + ".text.text") == '가나다'; undo(); assert len(P(page, AC + ".layers")) == 2

    # ---- 5) 좌우 대칭, 자 ----
    focus(); page.keyboard.press('Alt+Shift+N'); page.wait_for_function(AC + ".layers.length === 3"); page.keyboard.press("p")
    assert page.locator('.optbar >> text=좌우 대칭').count() == 1 and page.locator('.optbar select[aria-label="자"]').count() == 1
    SETP("color: '#ff0000', alpha: 100, size: 12, smooth: 0"); page.keyboard.press('Shift+M'); assert P(page, "__potato.settings.get('drawAid').sym") is True
    stroke(40, 30, 90, 50); assert P(page, LABEL) == '붓'
    a = [px(40, 30), px(90, 50), px(360, 30), px(310, 50), px(65, 40), px(335, 40)]; assert all(red(v) for v in a), a   # 맞은편에도 똑같이
    b = [px(360, 50), px(310, 30), px(200, 40)]; assert all(white(v) for v in b), b
    # 반투명 붓도, 지우개도 대칭으로
    SETP("alpha: 50"); stroke(40, 250, 90, 250); a = px(65, 250); b = px(335, 250); assert 100 < a[1] < 160 and abs(a[1] - b[1]) < 6 and a[0] > 240, (a, b)
    undo(); SETP("alpha: 100"); page.keyboard.press('x'); stroke(60, 20, 60, 60); a = [px(60, 38), px(340, 38), px(80, 46), px(320, 46)]; assert white(a[0]) and white(a[1]) and red(a[2]) and red(a[3]), a
    undo(); assert red(px(340, 38)); undo(); assert white(px(360, 30)) and white(px(40, 30))   # 붓질 하나 = 되돌리기 한 번 (양쪽 다)
    page.keyboard.press('p'); page.keyboard.press('Shift+M'); assert P(page, "__potato.settings.get('drawAid').sym") is False
    stroke(40, 30, 90, 50); assert red(px(65, 40)) and white(px(335, 40)); undo()
    # 자: 가로·세로 (비스듬히 끌어도 반듯하게), 45도씩
    SET('drawAid', "ruler: 'hv'"); stroke(50, 250, 150, 270); a = [px(100, 250), px(148, 250), px(148, 268), px(100, 262)]; assert red(a[0]) and red(a[1]) and white(a[2]) and white(a[3]), a
    undo(); SET('drawAid', "ruler: 'd45'"); stroke(50, 230, 100, 272); a = [px(70, 250), px(90, 270), px(90, 250)]; assert red(a[0]) and red(a[1]) and white(a[2]), a
    undo(); SET('drawAid', "ruler: ''")
    assert page.locator('.toast.err').count() == 0, page.locator('.toast.err').all_inner_texts()
    assert not errs, errs
    br.close()
print('gap_layer 통과')
