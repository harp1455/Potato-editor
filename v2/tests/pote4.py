# 포테 스튜디오 시험 4: 클리핑(아래 레이어에 맞춰 보이기), 투명 잠금, 그라디언트 도구
import os, sys, tempfile, struct, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


# 흰 바탕 한가운데 검은 테두리 네모 (안쪽은 흰색): 채우기가 테두리에서 멈추는지 봐요
def pic(x, y):
    edge = (100 <= x < 300 and 80 <= y < 220) and not (106 <= x < 294 and 86 <= y < 214)
    return (0, 0, 0, 255) if edge else (255, 255, 255, 255)


tmp = tempfile.mkdtemp(); src = os.path.join(tmp, '네모.png'); open(src, 'wb').write(png_bytes(400, 300, pic))
P = lambda page, js: page.evaluate(js)
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
HN = "__potato.store.history.items.length"
# 그림판 좌표의 한 점 색 (보이는 그대로 합친 것)
PX = "(async (x, y) => { const c = %s, f = await __potato.image.flatten(c); const d = f.getContext('2d').getImageData(x, y, 1, 1).data; return [d[0], d[1], d[2], d[3]]; })" % AC

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(src)
    page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(300)
    box = page.locator('.viewport').bounding_box()
    # 그림판 좌표 → 화면 좌표
    at = lambda x, y: tuple(P(page, "(() => { const v = __potato.image.view, r = document.querySelector('.viewport').getBoundingClientRect(); return [r.left + v.ox + %f * v.zoom, r.top + v.oy + %f * v.zoom]; })()" % (x, y)))


    SETP = lambda kv: P(page, "__potato.settings.set('paint', { ...(__potato.settings.get('paint') || {}), %s })" % kv)
    SEL = "(() => { const c = %s; return c.layers.find(l => l.id === __potato.state.project.sel); })()" % AC
    def stroke(x0, y0, x1, y1):
        AT = "__potato.store.history.at"; h1 = P(page, AT); a = at(x0, y0); b = at(x1, y1)
        page.mouse.move(*a); page.mouse.down(); page.mouse.move(*b, steps=4); page.mouse.up(); page.wait_for_function(AT + " === %d" % (h1 + 1), timeout=8000); page.wait_for_timeout(80)

    # ---- 1) 클리핑: 아래 레이어가 그려진 곳에만 보여요 ----
    page.keyboard.press('Alt+Shift+N'); page.wait_for_function(AC + ".layers.length === 2")
    page.keyboard.press('p'); SETP("color: '#ff0000', alpha: 100, size: 30, smooth: 0"); stroke(120, 40, 200, 40)   # 받침: 빨간 굵은 선
    baseId = P(page, "__potato.state.project.sel")
    page.keyboard.press('Alt+Shift+N'); page.wait_for_function(AC + ".layers.length === 3")
    SETP("color: '#0000ff'"); h1 = P(page, HN); P(page, "__potato.run('layer.fillColor')"); page.wait_for_function(HN + " === %d" % (h1 + 1))
    a = page.evaluate(PX + "(30, 150)"); assert a[2] > 200 and a[0] < 60, a   # 전체가 파랑
    page.locator('.viewport').focus(); page.keyboard.press('Control+Alt+g'); page.wait_for_function(SEL + ".clip === true")
    a = page.evaluate(PX + "(160, 40)"); b = page.evaluate(PX + "(30, 150)"); assert a[2] > 200 and a[0] < 60 and b[0] > 200 and b[1] > 200, (a, b)   # 선 위만 파랑, 나머지는 원래 그림
    # 화면에도 그렇게 보여요
    def screen(x, y):
        sx, sy = at(x, y); return P(page, "(() => { const cv = document.querySelector('canvas.viewport'), r = cv.getBoundingClientRect(), k = cv.width / r.width, d = cv.getContext('2d').getImageData(Math.round((%f - r.left) * k), Math.round((%f - r.top) * k), 1, 1).data; return [d[0], d[1], d[2]]; })()" % (sx, sy))
    page.wait_for_timeout(200); a = screen(160, 40); b = screen(30, 150); assert a[2] > 200 and a[0] < 60 and b[0] > 200 and b[1] > 200, (a, b)
    assert page.locator('.layer >> text=↳').count() == 1
    # 받침을 숨기면 같이 안 보여요
    P(page, "(() => { const c = %s; c.layers.find(l => l.id === '%s').visible = false; __potato.store.emit(); })()" % (AC, baseId)); a = page.evaluate(PX + "(160, 40)"); assert a[0] > 200 and a[1] > 200, a
    P(page, "(() => { const c = %s; c.layers.find(l => l.id === '%s').visible = true; __potato.store.emit(); })()" % (AC, baseId))
    # 아래와 합치면 보이는 그대로 굳어요
    h1 = P(page, HN); P(page, "__potato.run('layer.mergeDown')"); page.wait_for_function(HN + " === %d" % (h1 + 1), timeout=8000)
    a = page.evaluate(PX + "(160, 40)"); b = page.evaluate(PX + "(30, 150)"); assert a[2] > 200 and a[0] < 60 and b[0] > 200 and b[1] > 200, (a, b)
    assert len(P(page, AC + ".layers")) == 2 and not P(page, SEL + ".clip")
    page.keyboard.press('Control+z'); page.wait_for_function(AC + ".layers.length === 3"); page.keyboard.press('Control+Alt+g'); page.wait_for_function("!" + SEL + ".clip")
    a = page.evaluate(PX + "(30, 150)"); assert a[2] > 200 and a[0] < 60, a
    P(page, "(() => { const c = %s; c.layers.find(l => l.id === __potato.state.project.sel).visible = false; __potato.store.commit('숨기기'); })()" % AC)

    # ---- 2) 투명 잠금: 이미 그려진 곳에만 칠해져요 ----
    P(page, "__potato.image.pickLayer('%s', 'one')" % baseId); page.locator('.viewport').focus(); page.keyboard.press('/'); page.wait_for_function(SEL + ".lockA === true")
    assert page.locator('.layer >> text=투명 잠금').count() >= 1
    SETP("color: '#00ff00', size: 20"); stroke(160, 20, 160, 120)   # 빨간 선을 가로지르는 초록 세로선
    a = page.evaluate(PX + "(160, 40)"); b = page.evaluate(PX + "(160, 100)"); c2 = page.evaluate(PX + "(130, 40)")
    assert a[1] > 200 and a[0] < 60 and b[0] > 200 and b[2] > 200 and c2[0] > 200 and c2[1] < 60, (a, b, c2)   # 선 위만 초록, 선 밖은 그대로, 안 칠한 빨강도 그대로
    assert len(P(page, AC + ".layers")) == 3   # 새 레이어가 생기지 않아요
    h1 = P(page, HN); P(page, "__potato.run('layer.fillColor')"); page.wait_for_function(HN + " === %d" % (h1 + 1))
    a = page.evaluate(PX + "(130, 40)"); b = page.evaluate(PX + "(30, 150)"); assert a[1] > 200 and a[0] < 60 and b[0] > 200 and b[2] > 200, (a, b)   # 전체 채우기도 그려진 곳만
    # 지우개는 안 지워요
    page.keyboard.press('x'); h1 = P(page, HN); x0, y0 = at(130, 30); x1, y1 = at(130, 50); page.mouse.move(x0, y0); page.mouse.down(); page.mouse.move(x1, y1, steps=3); page.mouse.up(); page.wait_for_timeout(400)
    assert P(page, HN) == h1; a = page.evaluate(PX + "(130, 40)"); assert a[1] > 200 and a[0] < 60, a
    page.keyboard.press('/'); page.wait_for_function("!" + SEL + ".lockA")

    # ---- 3) 그라디언트: 끌어서 색이 서서히 바뀌게 ----
    page.keyboard.press('Alt+Shift+N'); page.wait_for_function(AC + ".layers.length === 4")
    page.keyboard.press('Shift+G'); assert P(page, "__potato.image.view.tool") == 'gradient'
    SETP("color: '#ff0000', gcolor2: '#0000ff', gclear: false, gshape: 'line', alpha: 100"); stroke(50, 250, 350, 250)
    assert P(page, "__potato.store.history.items[__potato.store.history.at].label") == '그라디언트'
    a = page.evaluate(PX + "(55, 250)"); m = page.evaluate(PX + "(200, 250)"); b = page.evaluate(PX + "(345, 250)")
    assert a[0] > 220 and a[2] < 40 and b[2] > 220 and b[0] < 40 and 90 < m[0] < 170 and 90 < m[2] < 170, (a, m, b)
    assert len(P(page, AC + ".layers")) == 4
    # 끝을 투명하게: 끝 쪽은 아래 그림이 그대로 보여요
    page.keyboard.press('Control+z'); page.wait_for_timeout(300); SETP("gclear: true"); stroke(50, 250, 350, 250)
    a = page.evaluate(PX + "(55, 250)"); b = page.evaluate(PX + "(349, 250)"); assert a[0] > 220 and a[1] < 60 and b[1] > 230, (a, b)
    assert page.locator('.opt >> text=시작 색').count() == 1

    # ---- 4) 브라우저가 저장소 연결을 끊어도 다음 저장·그림 넣기는 새로 연결해서 돼요 ----
    P(page, "__potato.store.idbCut()"); n0 = P(page, "__potato.state.project.media.length")
    page.keyboard.press('p'); SETP("color: '#000000', size: 10, gclear: false"); stroke(300, 20, 340, 20)
    P(page, "__potato.store.flushBlobs()"); P(page, "__potato.store.saveNow()"); page.wait_for_function("__potato.state.saved === true", timeout=8000)
    assert P(page, "__potato.store.idb.keys('projects').then(k => k.length)") >= 1
    assert page.locator('.toast.err').count() == 0, page.locator('.toast.err').all_inner_texts()
    assert not errs, errs
    br.close()
print('pote4 통과')
