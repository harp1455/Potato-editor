# 이미지 작업실 시험 2: 그림판마다 따로 되돌리기, 고른 곳 되돌리기·Delete·경계 흐림, 비친 곳을 지나 고르기,
# 그리기 레이어 넓히기, 붓질 뒤에도 그림이 골라진 채로, 가리기 옵션 줄, 화살표·복사·붙여넣기·Ctrl+Y·Esc  (python3 -I tests/image2.py)
import os, struct, sys, tempfile, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


tmp = tempfile.mkdtemp(); A = os.path.join(tmp, '가.png'); B = os.path.join(tmp, '나.png'); C2 = os.path.join(tmp, '다.png')
open(A, 'wb').write(png_bytes(400, 300, lambda x, y: (210, 60, 50, 255) if 80 <= x < 240 and 60 <= y < 220 else (250, 250, 250, 255)))
open(B, 'wb').write(png_bytes(300, 200, lambda x, y: (40, 90, 220, 255)))
open(C2, 'wb').write(png_bytes(40, 30, lambda x, y: (20, 200, 60, 255)))
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
LAST = "__potato.store.history.items.at(-1).s"
BOUNDS = "(() => { const b = __potato.sel.selBounds(); return b && [b.x, b.y, b.w, b.h]; })()"
FLAT = "(async (x, y) => { const f = await __potato.image.flatten(%s); return [...f.getContext('2d').getImageData(x, y, 1, 1).data]; })" % AC
near = lambda got, want, tol: got and all(abs(a - b) <= tol for a, b in zip(got, want))

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(A); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1")
    with page.expect_file_chooser() as fc: page.click('.doc-tab-add')
    fc.value.set_files(B); page.wait_for_function("__potato.state.project.canvases.length === 2"); page.wait_for_timeout(300)
    box = page.locator('.viewport').bounding_box()

    def S(x, y):
        v = P(page, "(() => { const v = __potato.image.view; return [v.zoom, v.ox, v.oy]; })()"); return box['x'] + v[1] + x * v[0], box['y'] + v[2] + y * v[0]

    def stroke(a, b, mods=(), wait=True):
        s0 = P(page, LAST)
        for m in mods: page.keyboard.down(m)
        page.mouse.move(*S(*a)); page.mouse.down(); page.mouse.move(*S(*b), steps=6); page.mouse.up()
        for m in mods: page.keyboard.up(m)
        if wait: page.wait_for_function(LAST + " > %d" % s0); page.wait_for_timeout(80)

    def drag(a, b, mods=()):
        for m in mods: page.keyboard.down(m)
        page.mouse.move(*S(*a)); page.mouse.down(); page.mouse.move(*S(*b), steps=4); page.mouse.up()
        for m in mods: page.keyboard.up(m)

    tab = lambda n: (page.click('.doc-tab-name:has-text("%s")' % n), page.wait_for_timeout(150), page.locator('.viewport').focus())
    names = lambda: P(page, AC + ".layers.map(l => l.name)")
    selName = lambda: P(page, "(() => { const l = %s.layers.find(l => l.id === __potato.state.project.sel); return l ? l.name : null; })()" % AC)
    key = lambda k: (page.keyboard.press(k), page.wait_for_timeout(120))
    label = lambda: P(page, "__potato.store.history.items[__potato.store.history.at].label")

    # ---- 그림판마다 따로 되돌리기 (8.x처럼): 다른 탭에서 한 붓질은 이 탭의 Ctrl+Z로 사라지지 않아요 ----
    P(page, "__potato.settings.set('paint', { color: '#000000', size: 16, alpha: 100 })"); key('p')
    stroke((50, 50), (150, 80))                       # 나(B)에 붓질
    assert names() == ['나', '그리기'] and selName() == '나', (names(), selName())   # 칠한 뒤에도 그림이 골라진 채로
    tab('가'); stroke((50, 250), (350, 260))          # 가(A)에 붓질
    tab('나'); key('Control+z')
    assert names() == ['나'] and label() == '되돌리기 · 붓' and P(page, AC + ".name") == '나'   # 나의 붓만 사라지고, 화면도 그대로 나
    tab('가'); assert names() == ['가', '그리기'] and P(page, FLAT + "(200, 255)")[3] == 255
    page.click('.zone-tab >> text=기록'); assert page.locator('.hist >> text=· 나').count() >= 1; page.click('.zone-tab >> text=레이어')   # 다른 탭의 기록에는 그 탭 이름이 붙어요
    n0 = P(page, "__potato.store.history.items.length"); key('Control+z')
    assert names() == ['가'] and P(page, "__potato.store.history.items.length") == n0 + 1
    key('Control+z'); page.wait_for_selector('.toast >> text=이 그림판에서는 더 되돌릴 게 없어요')
    key('Control+y'); assert names() == ['가', '그리기'] and label() == '다시 하기 · 붓'
    tab('나'); assert names() == ['나']
    # 한 탭에서만 일하면 기록 패널에서 한 칸씩 뒤로 가요 (기록이 늘지 않아요). 그 사이에 다른 탭 일이 끼어도 다시 하기로 모두 살아나요
    tab('가'); key('p'); stroke((300, 30), (380, 40)); n1 = P(page, "__potato.store.history.items.length"); at1 = P(page, "__potato.store.history.at")
    key('Control+z'); assert P(page, "__potato.store.history.items.length") == n1 and P(page, "__potato.store.history.at") == at1 - 1 and P(page, FLAT + "(340, 35)")[3] == 255 and P(page, FLAT + "(340, 35)")[0] > 200
    key('Control+z'); assert names() == ['가'] and P(page, FLAT + "(200, 255)")[0] > 200   # 앞선 붓도 (다른 탭 일 너머로) 되돌려요
    key('Control+Shift+z'); key('Control+Shift+z'); page.wait_for_timeout(150)
    assert P(page, FLAT + "(200, 255)")[0] < 40 and P(page, FLAT + "(340, 35)")[0] < 40, '다시 하기로 두 붓질이 모두 돌아와야 해요'
    # 그림판을 지운 것도 되돌려요 (그 탭이 다시 보여요)
    page.click('.doc-tab:has-text("나") .icon-btn'); page.click('.dlg-foot >> text=지우기'); page.wait_for_function("__potato.state.project.canvases.length === 1")
    key('Control+z'); assert P(page, "__potato.state.project.canvases.length") == 2 and P(page, AC + ".name") == '나'

    # ---- 고른 곳 되돌리기: Shift로 잘못 더한 것만 되돌리고, 앞선 붓질은 그대로. Esc로 풀고 Ctrl+Z로 다시 ----
    tab('가'); s0 = P(page, LAST); key('m')
    drag((20, 20), (120, 100)); drag((300, 200), (360, 260), ('Shift',)); assert near(P(page, BOUNDS), [20, 20, 340, 240], 2)
    key('Control+z'); assert near(P(page, BOUNDS), [20, 20, 100, 80], 2) and P(page, LAST) == s0 and names() == ['가', '그리기']
    key('Control+Shift+z'); assert near(P(page, BOUNDS), [20, 20, 340, 240], 2)
    key('Control+z'); key('Escape'); assert P(page, BOUNDS) is None
    key('Control+z'); assert near(P(page, BOUNDS), [20, 20, 100, 80], 2)
    # 고른 곳이 있을 때 Delete는 고른 곳만 지워요 (바탕 그림 레이어가 통째로 지워지지 않게)
    P(page, "(() => { const c = %s; __potato.state.project.sel = c.layers[0].id; __potato.emit(); })()" % AC); s0 = P(page, LAST)
    key('Delete'); page.wait_for_function(LAST + " > %d" % s0)
    assert names() == ['가', '그리기'] and label() == '고른 곳 지우기' and P(page, FLAT + "(60, 60)")[3] == 0 and P(page, FLAT + "(60, 150)")[3] == 255
    key('Control+z'); assert P(page, FLAT + "(60, 60)")[3] == 255
    # 경계 흐림: 고른 곳 모자이크 조각이 흐린 만큼 넓어지고, 가장자리는 반쯤 비쳐요
    nl = len(names()); P(page, "__potato.settings.set('selOpt', { ...(__potato.settings.get('selOpt') || {}), feather: 10 })"); key('m')
    assert page.locator('.optbar input[aria-label="경계 흐림"]').count() == 1
    P(page, "__potato.sel.selRect('new', 100, 100, 100, 80)"); P(page, "__potato.run('sel.mosaic')"); page.wait_for_function(AC + ".layers.length === %d" % (nl + 1))
    ml = P(page, "(() => { const l = %s.layers.at(-1), m = __potato.state.project.media.find(m => m.id === l.mediaId); return [l.x, l.y, m.w, m.h]; })()" % AC)
    assert ml == [75, 75, 150, 130], ml
    edge = P(page, "(async () => { const c = %s, f = await __potato.image.flatten(c, c.layers.at(-1).id); return f.getContext('2d').getImageData(100, 140, 1, 1).data[3]; })()" % AC); assert 40 < edge < 220, edge
    key('Control+z'); P(page, "__potato.settings.set('selOpt', { ...(__potato.settings.get('selOpt') || {}), feather: 0 })"); key('Control+d')

    # ---- 옮기기 도구: 그리기 레이어의 비친 곳을 누르면 아래 그림이 골라지고 끌려요. Ctrl을 누르고 누르면 아래 레이어를 차례로 ----
    key('v'); page.mouse.click(*S(330, 150)); assert selName() == '가', selName()
    x0 = P(page, AC + ".layers[1].x"); drag((330, 150), (360, 170)); assert abs(P(page, AC + ".layers[0].x") - 30) <= 1 and P(page, AC + ".layers[1].x") == x0
    key('Control+z'); assert P(page, AC + ".layers[0].x") == 0
    page.mouse.click(*S(200, 255)); assert selName() == '그리기'
    page.keyboard.down('Control'); page.mouse.click(*S(200, 255)); page.keyboard.up('Control'); assert selName() == '가'
    page.keyboard.down('Control'); page.mouse.click(*S(200, 255)); page.keyboard.up('Control'); assert selName() == '그리기'

    # ---- 그림판을 넓히거나 그리기 레이어가 밀린 뒤에 칠해도, 그 바깥 붓질이 사라지지 않아요 ----
    P(page, "__potato.state.project.sel = null; __potato.emit()"); page.click('.zone-tab >> text=속성')
    page.fill('input[aria-label="가로"]', '600'); page.keyboard.press('Tab'); page.wait_for_function(AC + ".w === 600"); key('Control+0')
    key('p'); stroke((450, 100), (560, 150)); assert P(page, FLAT + "(505, 125)")[0] < 40 and P(page, FLAT + "(505, 125)")[3] == 255
    assert len([n for n in names() if n == '그리기']) == 1   # 같은 그리기 레이어를 넓혀 써요
    P(page, "(() => { const l = %s.layers.find(l => l.paint); l.x = 50; l.y = 50; __potato.store.commit('레이어 옮기기'); })()" % AC)
    stroke((10, 10), (40, 40)); assert P(page, FLAT + "(25, 25)")[0] < 40 and P(page, FLAT + "(555, 175)")[0] < 40 and P(page, AC + ".layers.find(l => l.paint).x") == 0   # 밀린 만큼 앞선 붓질도 함께 밀려 있어요
    shot(page, '60-grow')

    # ---- 가리기 붓: 방식을 바꾸면 옵션 줄도 바뀌어요. 칠한 뒤에도 그림이 골라져 있어서 자동 흰칠이 그림을 봐요 ----
    key('k'); cnt = lambda sel: page.locator('.optbar ' + sel).count()
    page.select_option('.optbar select[aria-label="가리는 방식"]', 'white'); page.wait_for_timeout(80); assert cnt('input[aria-label="흰칠 색"]') == 1 and cnt('input[aria-label="세기"]') == 0
    page.select_option('.optbar select[aria-label="가리는 방식"]', 'mosaic'); page.wait_for_timeout(80); assert cnt('input[aria-label="세기"]') == 1 and cnt('input[aria-label="흰칠 색"]') == 0
    page.select_option('.optbar select[aria-label="가리는 방식"]', 'clone'); page.wait_for_timeout(80); assert cnt('select[aria-label="가리는 모양"]') == 0 and cnt('.opt-hint') == 1
    page.select_option('.optbar select[aria-label="가리는 방식"]', 'white'); page.select_option('.optbar select[aria-label="가리는 모양"]', 'brush'); page.wait_for_timeout(80)
    P(page, "(() => { const c = %s; __potato.state.project.sel = c.layers[0].id; __potato.emit(); })()" % AC); stroke((100, 200), (200, 210))
    assert selName() == '가' and P(page, "__potato.image.picLayer().name") == '가'
    P(page, "(() => { const c = %s; __potato.state.project.sel = c.layers.find(l => l.paint).id; __potato.emit(); })()" % AC)
    assert P(page, "__potato.image.picLayer().name") == '가' and P(page, "__potato.cmds().find(c => c.id === 'ai.censor').enabled()") is True   # 그리기 레이어가 골라져도 AI는 그림을
    # NAIS3로 보내기는 그림판 전체(붓질 포함)가 나가요. 고른 레이어만은 따로
    P(page, """window.__TAURI__ = { dialog: { open: async () => '/out' }, fs: { writeFile: async (p, d) => { window.__sent = d; } }, path: { join: async (a, b) => a + '/' + b } }""")
    PX = "(async (x, y) => { const b = await createImageBitmap(new Blob([window.__sent])), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d'); g.drawImage(b, 0, 0); return [b.width, ...g.getImageData(x, y, 1, 1).data]; })"
    P(page, "__potato.link.sendOut(true)"); assert P(page, PX + "(25, 25)")[1] < 40 and P(page, PX + "(150, 150)") == [600, 210, 60, 50, 255]   # 붓 자리는 검정, 그 밖은 그림 그대로
    P(page, "window.__sent = null; __potato.run('link.sendLayer')"); page.wait_for_function("window.__sent"); assert P(page, PX + "(150, 150)")[4] == 0 and P(page, PX + "(25, 25)")[1] < 40   # 고른 그리기 레이어만
    P(page, "delete window.__TAURI__")

    # ---- 화살표로 1px, Shift+화살표로 10px. 잠깐 멈추면 한 번에 기록돼요 ----
    key('v'); P(page, "(() => { const c = %s; __potato.state.project.sel = c.layers[0].id; __potato.emit(); })()" % AC); page.locator('.viewport').focus()
    s0 = P(page, LAST); n0 = P(page, "__potato.store.history.items.length"); key('ArrowRight'); key('ArrowRight'); key('Shift+ArrowDown'); page.wait_for_function(LAST + " > %d" % s0)
    assert P(page, "[%s.layers[0].x, %s.layers[0].y]" % (AC, AC)) == [2, 10] and label() == '레이어 옮기기' and P(page, "__potato.store.history.items.length") == n0 + 1
    key('Control+z'); assert P(page, "[%s.layers[0].x, %s.layers[0].y]" % (AC, AC)) == [0, 0]
    # 고르는 도구로 고른 곳이 있으면 화살표는 고른 곳을 옮겨요
    key('m'); P(page, "__potato.sel.selRect('new', 20, 20, 50, 40)"); key('Shift+ArrowRight'); assert near(P(page, BOUNDS), [30, 20, 50, 40], 1); key('Control+z'); assert near(P(page, BOUNDS), [20, 20, 50, 40], 1)

    # ---- 복사·잘라내기·붙여넣기: 레이어는 같은 탭에서 비켜서, 다른 탭에는 같은 자리에. 고른 곳 조각은 그 자리에 새 레이어로 ----
    key('Control+d'); key('v'); P(page, "(() => { const c = %s; const l = c.layers[0]; l.x = 7; l.y = 9; __potato.state.project.sel = l.id; __potato.store.commit('위치'); })()" % AC)
    nl = len(names()); key('Control+c'); page.wait_for_selector('.toast >> text=레이어를 복사했어요'); key('Control+v')
    page.wait_for_function(AC + ".layers.length === %d" % (nl + 1)); assert P(page, "(() => { const l = %s.layers[1]; return [l.name, l.x, l.y]; })()" % AC) == ['가', 27, 29] and label() == '레이어 붙여넣기'
    tab('나'); nb = len(names()); key('Control+v'); page.wait_for_function(AC + ".layers.length === %d" % (nb + 1)); assert P(page, "(() => { const l = %s.layers.at(-1); return [l.name, l.x, l.y]; })()" % AC) == ['가', 7, 9]
    key('Control+z'); assert len(names()) == nb; tab('가'); assert len(names()) == nl + 1   # 붙인 탭에서만 되돌려요
    # 잘라내기 → 붙여넣기는 제자리
    P(page, "(() => { const c = %s; __potato.state.project.sel = c.layers[1].id; __potato.emit(); })()" % AC); key('Control+x'); assert len(names()) == nl
    key('Control+v'); page.wait_for_function(AC + ".layers.length === %d" % (nl + 1)); assert P(page, "[%s.layers.at(-1).x, %s.layers.at(-1).y]" % (AC, AC)) == [27, 29]
    # 고른 곳 조각: 고른 레이어에서 그 자리만 복사해서 같은 자리에 새 레이어로
    P(page, "(() => { const c = %s; __potato.state.project.sel = c.layers[0].id; __potato.emit(); })()" % AC); P(page, "__potato.sel.selRect('new', 100, 80, 60, 50)")
    nl = len(names()); key('Control+c'); page.wait_for_selector('.toast >> text=고른 곳을 복사했어요'); key('Control+v'); page.wait_for_function(AC + ".layers.length === %d" % (nl + 1))
    pc = P(page, "(() => { const l = %s.layers.find(l => l.name.endsWith('조각')), m = __potato.state.project.media.find(m => m.id === l.mediaId); return [l.x, l.y, m.w, m.h, !!m.hidden]; })()" % AC); assert pc == [100, 80, 60, 50, True], pc
    # 다른 곳에서 그림 파일을 복사해 왔으면(표시 글이 없으면) 그 그림 파일이 들어가요
    nm = P(page, "__potato.state.project.media.length")
    P(page, """(async () => { const r = await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='), b = await r.blob(), dt = new DataTransfer(); dt.items.add(new File([b], '밖.png', { type: 'image/png' })); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); })()""")
    page.wait_for_function("__potato.state.project.media.length === %d" % (nm + 1)); assert P(page, "__potato.state.project.media.at(-1).name") == '밖.png'
    key('Control+z')
    # Ctrl+Y = 다시 하기, Esc = 고르기 풀기
    key('Control+z'); n2 = len(names()); key('Control+y'); assert len(names()) == n2 + 1
    key('Escape'); assert P(page, BOUNDS) is None; key('Escape'); assert P(page, "__potato.state.project.sel") is None
    # 고른 곳이 없으면 Delete는 예전처럼 고른 레이어를 지워요
    P(page, "(() => { const c = %s; __potato.state.project.sel = c.layers.at(-1).id; __potato.emit(); })()" % AC); n3 = len(names()); key('Delete'); assert len(names()) == n3 - 1 and label() == '레이어 지우기'
    key('Control+z'); assert len(names()) == n3
    # 그림 위 오른쪽 단추 메뉴에도 복사·붙여넣기가 있어요
    page.mouse.click(*S(150, 150), button='right'); assert page.locator('.menu-item >> text=복사 (고른 곳이나 레이어)').count() == 1 and page.locator('.menu-item >> text=붙여넣기').count() == 1; page.keyboard.press('Escape')
    # 메뉴(레이어)에도 있어요
    page.click('.mb-item >> text=레이어'); assert page.locator('.menu-item >> text=복사 (고른 곳이나 레이어)').count() == 1 and page.locator('.menu-item >> text=붙여넣기').count() == 1; page.keyboard.press('Escape')
    shot(page, '61-done')
    assert not errs, errs
    br.close()
print('통과')
