# 포테 스튜디오 시험 (그리는 도구): 부드러운 붓·에어브러시·누르는 힘으로 진하기·부드러운 지우개·여러 색 그라디언트·색 고르기 창·내 붓
import os, sys, tempfile, struct, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


tmp = tempfile.mkdtemp(); src = os.path.join(tmp, '흰종이.png'); open(src, 'wb').write(png_bytes(400, 300, lambda x, y: (255, 255, 255, 255)))
P = lambda page, js: page.evaluate(js)
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
AT = "__potato.store.history.at"
LABEL = "__potato.store.history.items[__potato.store.history.at].label"
PX = "(async (x, y) => { const c = %s, f = await __potato.image.flatten(c); const d = f.getContext('2d').getImageData(x, y, 1, 1).data; return [d[0], d[1], d[2], d[3]]; })" % AC
PAINT = "(__potato.settings.get('paint') || {})"

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(src)
    page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(300)
    at = lambda x, y: tuple(P(page, "(() => { const v = __potato.image.view, r = document.querySelector('.viewport').getBoundingClientRect(); return [r.left + v.ox + %f * v.zoom, r.top + v.oy + %f * v.zoom]; })()" % (x, y)))
    SETP = lambda kv: P(page, "__potato.settings.set('paint', { ...(__potato.settings.get('paint') || {}), %s })" % kv)
    px = lambda x, y: page.evaluate(PX + "(%d, %d)" % (x, y))
    def stroke(x0, y0, x1, y1, hold=0):
        h1 = P(page, AT); a = at(x0, y0); b = at(x1, y1)
        page.mouse.move(*a); page.mouse.down(); page.mouse.move(*b, steps=6)
        if hold: page.wait_for_timeout(hold)
        page.mouse.up(); page.wait_for_function(AT + " === %d" % (h1 + 1), timeout=8000); page.wait_for_timeout(80)
    # 펜 태블릿 흉내: 누르는 힘을 넣은 포인터 이벤트를 그림판에 보내요
    def pen(x0, y0, x1, y1, pressure):
        h1 = P(page, AT); a = at(x0, y0); b = at(x1, y1)
        P(page, """(() => { const cv = document.querySelector('canvas.viewport'), ev = (t, x, y, pr) => cv.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'pen', isPrimary: true, button: 0, buttons: pr ? 1 : 0, pressure: pr, clientX: x, clientY: y }));
          const a = [%f, %f], b = [%f, %f], pr = %f; ev('pointerdown', a[0], a[1], pr); for (let i = 1; i <= 8; i++) ev('pointermove', a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8, pr); ev('pointerup', b[0], b[1], 0); })()""" % (a[0], a[1], b[0], b[1], pressure))
        page.wait_for_function(AT + " === %d" % (h1 + 1), timeout=8000); page.wait_for_timeout(80)
    undo = lambda: (page.locator('.viewport').focus(), page.keyboard.press('Control+z'), page.wait_for_timeout(250))

    page.locator('.viewport').focus(); page.keyboard.press('p'); assert P(page, "__potato.image.view.tool") == 'brush'
    # 위쪽 줄에 새 칸이 있어요
    assert page.locator('.optbar .bx-open').count() == 1 and page.locator('.optbar .cpx-open').count() == 1
    bar = page.locator('.optbar').evaluate("e => [e.scrollWidth, e.clientWidth]"); assert bar[0] <= bar[1], bar   # 한 줄에 다 보여요 (옆으로 넘치지 않게)

    # ---- 1) 딱딱한 붓(예전 그대로)과 부드러운 붓: 가장자리가 흐려요 ----
    SETP("color: '#ff0000', alpha: 100, size: 40, smooth: 0, kind: 'hard', prOp: false, prSize: true"); stroke(60, 40, 220, 40)
    c0 = px(140, 40); e0 = px(140, 54); o0 = px(140, 64); assert c0[1] < 30 and e0[1] < 30 and o0[1] > 240, (c0, e0, o0)   # 딱딱한 붓: 14px 떨어진 곳도 진한 빨강
    page.click('.optbar .bx-open'); page.wait_for_selector('.bxp'); page.click('.bxp >> text=부드러운 붓'); assert P(page, PAINT + ".kind") == 'soft'
    assert page.locator('.bxp input[aria-label="부드럽기"]').count() == 1 and '부드러운 붓' in page.locator('.optbar .bx-open').inner_text()   # 부드러운 붓을 고르면 부드럽기 칸이 생겨요
    assert 'false' not in page.locator('.bxp').inner_text()
    page.keyboard.press('Escape'); assert page.locator('.bxp').count() == 0
    SETP("soft: 100"); stroke(60, 110, 220, 110); assert P(page, LABEL) == '붓'
    c1 = px(140, 110); e1 = px(140, 123); o1 = px(140, 132); f1 = px(140, 96)   # 화소 가운데 기준으로 위아래 13.5px씩
    assert c1[0] > 240 and c1[1] < 40, c1   # 한가운데는 진해요
    assert 50 < e1[1] < 235 and 50 < f1[1] < 235, (e1, f1)   # 14px 떨어진 곳은 반쯤 (위아래 같게)
    assert abs(e1[1] - f1[1]) < 30 and o1[1] > 250, (e1, f1, o1)   # 붓 넓이 밖은 그대로
    n_layers = len(P(page, AC + ".layers")); assert n_layers == 2   # 같은 그리기 레이어에 이어서
    undo(); a = px(140, 110); assert a[1] > 250, a   # 되돌리기
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(250); a = px(140, 110); assert a[1] < 40, a   # 다시 하기
    # 부드럽기를 낮추면 가장자리가 더 또렷해요
    SETP("soft: 20"); stroke(60, 180, 220, 180); e2 = px(140, 193); assert e2[1] < e1[1] - 40, (e2, e1)
    # 반투명 붓: 한 번 그은 선 안에서는 진하기를 넘지 않아요
    SETP("soft: 60, alpha: 50, color: '#0000ff'"); stroke(60, 250, 220, 250); a = px(140, 250); assert 110 < a[0] < 145 and a[2] > 240, a

    # ---- 2) 에어브러시: 지나갈수록, 머물수록 쌓여요 ----
    SETP("kind: 'air', flow: 20, alpha: 100, color: '#000000', size: 40"); stroke(260, 40, 380, 40)
    a1 = px(320, 40); assert 150 < a1[0] < 248, a1   # 한 번은 옅게
    stroke(260, 40, 380, 40); a2 = px(320, 40); assert a2[0] < a1[0] - 12, (a1, a2)   # 두 번은 더 진하게
    stroke(300, 110, 301, 110); q1 = px(300, 110); stroke(360, 110, 361, 110, hold=900); q2 = px(360, 110)
    assert q2[0] < q1[0] - 25, (q1, q2)   # 머물러 있으면 계속 쌓여요

    # ---- 3) 누르는 힘으로 진하기·굵기 (펜) ----
    SETP("kind: 'hard', prOp: true, prSize: false, size: 30, color: '#000000'")
    pen(260, 170, 380, 170, 0.3); w1 = px(320, 170); w1e = px(320, 180); assert 120 < w1[0] < 225 and w1e[0] < 235, (w1, w1e)   # 살짝 누르면 옅게, 굵기는 그대로
    pen(260, 210, 380, 210, 1.0); w2 = px(320, 210); assert w2[0] < 30, w2   # 세게 누르면 진하게
    SETP("prOp: false, prSize: true"); pen(260, 250, 380, 250, 0.3); w3 = px(320, 250); w3e = px(320, 260); assert w3[0] < 30 and w3e[0] > 240, (w3, w3e)   # 굵기만: 가늘고 진하게 (예전 그대로)
    SETP("prOp: true, prSize: true, kind: 'soft', soft: 50"); pen(260, 285, 380, 285, 0.4); w4 = px(320, 285); assert 60 < w4[0] < 235, w4   # 부드러운 붓도 힘을 따라요
    SETP("prOp: false")
    # 붓 설정 창에서 켜고 꺼요. 그림판을 누르면 창이 닫히고 바로 그려져요
    page.click('.optbar .bx-open'); page.check('.bxp >> text=누르는 힘으로 진하기'); assert P(page, PAINT + ".prOp") is True
    page.uncheck('.bxp >> text=누르는 힘으로 진하기'); assert P(page, PAINT + ".prOp") is False
    SETP("kind: 'hard', size: 10"); stroke(20, 285, 40, 285); assert page.locator('.bxp').count() == 0; a = px(30, 285); assert a[0] < 30, a

    # ---- 4) 부드러운 지우개 ----
    undo_to = P(page, AT)
    SETP("kind: 'hard', color: '#00aa00', size: 60, alpha: 100"); stroke(40, 150, 240, 150); a = px(140, 150); assert a[1] > 150 and a[0] < 30, a
    page.keyboard.press('x'); assert P(page, "__potato.image.view.tool") == 'eraser' and page.locator('.optbar input[aria-label="부드럽기"]').count() == 1
    SETP("esoft: 100, size: 40"); stroke(60, 150, 120, 150); assert P(page, LABEL) == '지우개'
    m = px(90, 150); s1 = px(90, 164); assert m[0] > 235 and 20 < s1[0] < 235, (m, s1)   # 가운데는 지워지고 가장자리는 반쯤 남아요
    SETP("esoft: 0"); stroke(160, 150, 220, 150); m = px(190, 150); s2 = px(190, 164); far = px(190, 176); assert m[0] > 250 and s2[0] > 250 and far[0] < 30, (m, s2, far)   # 0이면 예전처럼 또렷하게
    undo(); a = px(190, 150); assert a[0] < 30, a

    # ---- 5) 여러 색 그라디언트 (붓질이 없는 줄에서 봐요: 새 레이어는 그리기 레이어 아래에 생겨요) ----
    page.keyboard.press('Alt+Shift+N'); page.wait_for_function(AC + ".layers.length === 3")
    page.keyboard.press('Shift+G'); assert P(page, "__potato.image.view.tool") == 'gradient'
    SETP("alpha: 100, gshape: 'line', gstops: [{ p: 0, c: '#ff0000', a: 100 }, { p: 50, c: '#00ff00', a: 100 }, { p: 100, c: '#0000ff', a: 100 }]"); stroke(50, 75, 350, 75)
    assert P(page, LABEL) == '그라디언트'
    a = px(55, 75); m = px(200, 75); b = px(345, 75); q = px(125, 75)
    assert a[0] > 220 and a[1] < 40 and m[1] > 220 and m[0] < 40 and m[2] < 40 and b[2] > 220 and b[1] < 40, (a, m, b)
    assert 90 < q[0] < 170 and 90 < q[1] < 170 and q[2] < 30, q   # 빨강과 초록 사이
    undo(); a = px(200, 75); assert a[1] < 200 or a[0] > 200, a
    # 투명한 색: 그 자리는 아래 그림이 보여요
    SETP("gstops: [{ p: 0, c: '#ff0000', a: 100 }, { p: 50, c: '#ff0000', a: 0 }, { p: 100, c: '#0000ff', a: 100 }]"); stroke(50, 8, 350, 8); m = px(200, 8); b = px(345, 8); assert m[2] > 200 and m[0] > 200 and b[2] > 220 and b[0] < 60, (m, b); undo()
    # 창에서 고르기: 미리 만든 것 → 내 그라디언트로 담기 → 두 색으로 돌아가기
    SETP("gstops: null"); P(page, "__potato.image.view.optRev++, __potato.emit()"); page.wait_for_timeout(100)
    assert page.locator('.optbar .gx-on').count() == 0 and page.locator('.optbar label.opt >> text=시작 색').is_visible()
    page.click('.optbar >> text=여러 색…'); page.wait_for_selector('.dlg .gx')
    assert len(P(page, PAINT + ".gstops")) == 3   # 처음에는 지금 두 색에 가운데 색을 더한 세 색
    page.click('.dlg button[aria-label="무지개 그라디언트 쓰기"]'); assert len(P(page, PAINT + ".gstops")) == 7
    page.click('.dlg >> text=색 더하기'); assert len(P(page, PAINT + ".gstops")) == 8 and page.locator('.dlg .gx-row').count() == 8
    page.click('.dlg button[aria-label="색 8 빼기"]'); assert len(P(page, PAINT + ".gstops")) == 7
    page.fill('.dlg input[aria-label="내 그라디언트 이름"]', '내 무지개'); page.click('.dlg >> text=지금 것 담아 두기')
    assert P(page, "__potato.settings.get('myGrads').map(x => x.name + ':' + x.stops.length).join()") == '내 무지개:7'
    page.click('.dlg button[aria-label="바다 그라디언트 쓰기"]'); assert len(P(page, PAINT + ".gstops")) == 3
    page.click('.dlg button[aria-label="내 무지개 그라디언트 쓰기"]'); assert len(P(page, PAINT + ".gstops")) == 7   # 담아 둔 것을 다시 꺼내요
    page.click('.dlg-foot >> text=닫기'); page.wait_for_timeout(100)
    assert page.locator('.optbar .gx-on').count() == 1 and not page.locator('.optbar label.opt >> text=시작 색').is_visible()   # 여러 색을 쓰는 동안 두 색 칸은 숨어요
    stroke(50, 75, 350, 75); a = px(52, 75); b = px(348, 75); assert a[0] > 200 and a[2] < 120 and b[2] > 180 and b[0] > 120, (a, b); undo()   # 빨강에서 보라까지
    page.click('.optbar >> text=두 색으로'); assert P(page, PAINT + ".gstops") is None and page.locator('.optbar label.opt >> text=시작 색').is_visible()
    SETP("color: '#ff0000', gcolor2: '#0000ff', gclear: false"); stroke(50, 75, 350, 75); m = px(200, 75); assert 90 < m[0] < 170 and 90 < m[2] < 170 and m[1] < 30, m   # 예전 두 색 그대로

    # ---- 6) 색 고르기 창 ----
    page.locator('.viewport').focus(); page.keyboard.press('p'); P(page, "__potato.settings.set('recentColors', [])"); SETP("color: '#111111', bg: '#ffffff', kind: 'hard', size: 20")
    page.click('.optbar .cpx-open'); page.wait_for_selector('.cpx'); assert page.locator('.cpx .cpx-hex').input_value() == '#111111'
    hb = page.locator('.cpx-hue').bounding_box(); page.mouse.click(hb['x'] + hb['width'] * 2 / 3, hb['y'] + 7)   # 색 띠의 2/3 = 파랑
    sb = page.locator('.cpx-sv').bounding_box(); page.mouse.move(sb['x'] + 20, sb['y'] + 60); page.mouse.down(); page.mouse.move(sb['x'] + sb['width'] - 1, sb['y'] + 1, steps=4); page.mouse.up()   # 오른쪽 위 = 가장 선명하고 밝게
    col = P(page, PAINT + ".color"); r, g, b = int(col[1:3], 16), int(col[3:5], 16), int(col[5:7], 16); assert b > 240 and r < 25 and g < 25, col
    assert page.locator('.cpx .cpx-hex').input_value() == col and page.locator('.optbar input[aria-label="그리는 색"]').input_value() == col   # 번호 칸과 예전 색 칸도 같은 색
    page.fill('.cpx .cpx-hex', '0f0'); page.keyboard.press('Enter'); assert P(page, PAINT + ".color") == '#00ff00'   # 번호로 적기 (세 글자도)
    page.fill('.cpx .cpx-hex', '뭐지'); page.keyboard.press('Enter'); assert P(page, PAINT + ".color") == '#00ff00' and page.locator('.cpx .cpx-hex').input_value() == '#00ff00'   # 색이 아닌 글자는 무시
    page.locator('.viewport').focus(); page.keyboard.press('Shift+X'); assert P(page, PAINT + ".color") == '#ffffff' and P(page, PAINT + ".bg") == '#00ff00'   # 지금 색 ↔ 바탕색
    assert P(page, "__potato.image.view.tool") == 'brush'   # Shift+X는 지우개(X)가 아니에요
    page.click('.cpx button[aria-label="지금 색과 바탕색 바꾸기"]'); assert P(page, PAINT + ".color") == '#00ff00' and P(page, PAINT + ".bg") == '#ffffff'
    page.click('.cpx .cpx-bg'); page.fill('.cpx .cpx-hex', '#336699'); page.keyboard.press('Enter'); assert P(page, PAINT + ".bg") == '#336699' and P(page, PAINT + ".color") == '#00ff00'   # 바탕색을 골라 고치기
    page.click('.cpx .cpx-fg'); page.wait_for_timeout(800)
    rc = P(page, "__potato.settings.get('recentColors')"); assert rc[0] == '#00ff00' and len(rc) <= 12, rc   # 최근에 쓴 색
    page.fill('.cpx .cpx-hex', '#ff00ff'); page.keyboard.press('Enter'); page.wait_for_timeout(100)
    page.click('.cpx button[aria-label="색 #00ff00"]'); assert P(page, PAINT + ".color") == '#00ff00'
    assert P(page, "__potato.settings.get('recentColors').slice(0, 2).join()") == '#00ff00,#ff00ff'
    # 예전 색 칸으로 바꿔도 창이 따라와요
    P(page, "(() => { const i = document.querySelector('.optbar input[aria-label=\"그리는 색\"]'); i.value = '#102030'; i.dispatchEvent(new Event('change', { bubbles: true })); })()"); page.wait_for_timeout(100)
    assert P(page, PAINT + ".color") == '#102030' and page.locator('.cpx .cpx-hex').input_value() == '#102030'
    # 고른 색으로 그려져요 (창을 띄워 둔 채)
    page.fill('.cpx .cpx-hex', '#ff8800'); page.keyboard.press('Enter'); stroke(300, 60, 380, 60); a = px(340, 60); assert a[0] > 240 and 120 < a[1] < 150 and a[2] < 20, a
    assert page.locator('.cpx').count() == 1
    page.locator('.viewport').focus(); page.keyboard.press('Shift+P'); assert page.locator('.cpx').count() == 0   # Shift+P로 닫고
    page.keyboard.press('Shift+P'); assert page.locator('.cpx').count() == 1; page.click('.cpx button[aria-label="색 고르기 창 닫기"]'); assert page.locator('.cpx').count() == 0   # 열고, 닫기 단추

    # ---- 7) 내 붓: 담아 두고 꺼내기 ----
    SETP("kind: 'air', flow: 35, size: 77, alpha: 80"); page.click('.optbar .bx-open'); page.wait_for_selector('.bxp')
    page.fill('.bxp input[aria-label="내 붓 이름"]', '뿌리개'); page.keyboard.press('Enter'); assert page.locator('.bxp .bx-row').count() == 1
    page.keyboard.press('Escape'); assert page.locator('.bxp').count() == 0
    SETP("kind: 'hard', size: 5, alpha: 100"); P(page, "__potato.image.view.optRev++, __potato.emit()")
    page.click('.optbar .bx-open'); page.click('.bxp .bx-use >> text=뿌리개'); page.wait_for_timeout(100)
    o = P(page, PAINT); assert o['kind'] == 'air' and o['flow'] == 35 and o['size'] == 77 and o['alpha'] == 80, o
    assert '에어브러시' in page.locator('.optbar .bx-open').inner_text() and page.locator('.bxp input[aria-label="세기"]').count() == 1 and page.locator('.optbar input[aria-label="굵기"]').input_value() == '77'
    page.click('.bxp button[aria-label="뿌리개 지우기"]'); assert P(page, "__potato.settings.get('myBrushes').length") == 0
    page.mouse.click(5, 400); assert page.locator('.bxp').count() == 0   # 바깥을 누르면 닫혀요

    assert page.locator('.toast.err').count() == 0, page.locator('.toast.err').all_inner_texts()
    assert not errs, errs
    br.close()
print('gap_paint 통과')
