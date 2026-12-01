# 이미지 작업실 시험 2: 그림판마다 따로 되돌리기, 고른 곳 되돌리기·Delete·경계 흐림, 비친 곳을 지나 고르기,
# 그리기 레이어 넓히기, 붓질 뒤에도 그림이 골라진 채로, 가리기 옵션 줄, 화살표·복사·붙여넣기·Ctrl+Y·Esc,
# 여러 장 열고 넘기기(탭 줄·PageUp/PageDown·탭 메뉴), 다른 그림판에도 넣기, 내보내기(범위·형식·크기·NAI 정보), 작업실 전용 키,
# 글자 레이어 그 자리에서 고치기, 레이어 패널(여러 개·끌어서 순서·합치기·맞추기), 붓 크기 원·[ ]·스포이트,
# 자르기 도구(비율·손잡이·Enter·모두 자르기), 그림판 크기(그림 크기·캔버스 크기·바탕색), 보정 도우미(프리셋·원본 보기·복사·자동), 뒤틀기(한 번 되돌리기·원래 그림·돌리기)  (python3 -I tests/image2.py)
import base64, os, struct, sys, tempfile, zipfile, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def png_text(w, h, f, text):   # 글자 칸(tEXt)이 든 PNG (NAI 정보 흉내)
    raw = png_bytes(w, h, f); at = 8 + 25
    d = b'Comment\x00' + text.encode(); c = struct.pack('>I', len(d)) + b'tEXt' + d + struct.pack('>I', zlib.crc32(b'tEXt' + d))
    return raw[:at] + c + raw[at:]


def chunks(data):
    out, p = [], 8
    while p < len(data):
        n = struct.unpack('>I', data[p:p + 4])[0]; out.append(data[p + 4:p + 8].decode()); p += 12 + n
    return out


tmp = tempfile.mkdtemp(); A = os.path.join(tmp, '가.png'); B = os.path.join(tmp, '나.png'); C2 = os.path.join(tmp, '다.png')
open(A, 'wb').write(png_bytes(400, 300, lambda x, y: (210, 60, 50, 255) if 80 <= x < 240 and 60 <= y < 220 else (250, 250, 250, 255)))
open(B, 'wb').write(png_bytes(300, 200, lambda x, y: (40, 90, 220, 255)))
open(C2, 'wb').write(png_bytes(40, 30, lambda x, y: (20, 200, 60, 255)))
D4 = os.path.join(tmp, '라.png'); open(D4, 'wb').write(png_bytes(200, 300, lambda x, y: (240, 200, 40, 255) if y < 150 else (60, 60, 60, 255)))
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
    page.click('.mb-item >> text=레이어'); assert page.locator('.menu-item >> text=복사 (고른 곳이나 레이어)').count() == 1 and page.locator('.menu-item .menu-label >> text="붙여넣기"').count() == 1; page.keyboard.press('Escape')   # '보정 붙여넣기'와 헷갈리지 않게 딱 맞는 이름으로
    shot(page, '61-done')
    assert not errs, errs

    # ======== 2부: 여러 장 열고 넘기기, 탭 메뉴, 다른 그림판에도 넣기, 내보내기(범위·형식·크기·NAI 정보), 작업실 전용 키 ========
    root = os.path.join(tmp, '작업2')
    for d in ('캐릭터A', '배경'): os.makedirs(os.path.join(root, d), exist_ok=True)
    open(os.path.join(root, '캐릭터A', '1.png'), 'wb').write(png_text(400, 300, lambda x, y: (200, 120, 90, 254 if (x + y) % 5 == 0 else 255), '{"prompt": "1boy"}'))   # NAI 정보: 글자 칸 + 투명도 끝 비트
    open(os.path.join(root, '캐릭터A', '2.png'), 'wb').write(png_bytes(300, 200, lambda x, y: (40, 90, 220, 255)))
    open(os.path.join(root, '배경', '3.png'), 'wb').write(png_bytes(200, 200, lambda x, y: (20, 200, 60, 255)))
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    CV = "__potato.state.project.canvases"
    tabs = lambda: P(page, CV + ".map(c => c.name)")
    act = lambda: P(page, AC + ".name")
    count = lambda: page.locator('.doc-count').inner_text()
    A254 = lambda data: P(page, "(async b => { const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)), bmp = await createImageBitmap(new Blob([u])), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, bmp.width, bmp.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] === 254) n++; return [bmp.width, bmp.height, n]; })('%s')" % base64.b64encode(data).decode())
    got = lambda dl: open(dl.value.path(), 'rb').read()
    tabTo = lambda n: (page.click('.doc-tab-name:text-is("%s")' % n), page.wait_for_timeout(100))

    # 폴더째 열기: 그림마다 그림판(탭)이 하나씩 열리고 첫 그림판이 보여요. 폴더 모양은 보관함에 그대로
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=폴더째 열기')
    fc.value.set_files(root); page.wait_for_function(CV + ".length === 3")
    assert tabs() == ['3', '1', '2'] and act() == '3' and count() == '1 / 3', (tabs(), act(), count())
    page.wait_for_selector('.toast >> text=그림판 3개를 열었어요')
    # PageDown·PageUp으로 넘기고 끝에서는 멈춰요. Ctrl+Tab은 끝에서 처음으로 돌아요. 탭 줄의 ‹ › 단추로도
    page.locator('.viewport').focus()
    key('PageDown'); assert act() == '1' and count() == '2 / 3'
    key('PageDown'); key('PageDown'); assert act() == '2' and count() == '3 / 3'
    key('Control+Tab'); assert act() == '3'; key('Control+Shift+Tab'); assert act() == '2'
    key('PageUp'); assert act() == '1'; page.click('[aria-label="앞 그림판"]'); assert act() == '3' and count() == '1 / 3'
    page.click('.doc-count'); assert '1. 3' in page.locator('.menu-item').all_inner_texts()[0]; page.click('.menu-item >> text=3. 2'); assert act() == '2'   # 차례 표시를 누르면 목록에서 바로 가요
    # Ctrl+O: 그림판이 있어도 그림마다 새 탭으로 (뒤에 붙고, 새로 연 첫 그림판이 보여요)
    with page.expect_file_chooser() as fc: page.keyboard.press('Control+o')
    fc.value.set_files([B, A]); page.wait_for_function(CV + ".length === 5")
    assert tabs()[3:] == ['가', '나'] and act() == '가' and count() == '4 / 5', (tabs(), act())
    # 탭 이름을 두 번 누르면 이름 바꾸기. 되돌리기도 돼요
    page.dblclick('.doc-tab.on .doc-tab-name'); page.wait_for_selector('.dlg >> text=그림판 이름 바꾸기')
    page.keyboard.type('표지'); page.keyboard.press('Enter'); assert act() == '표지' and label() == '그림판 이름 바꾸기'
    key('Control+z'); assert act() == '가'
    # 탭 오른쪽 단추: 복제 (레이어까지 그대로 새 탭으로)
    page.click('.doc-tab.on .doc-tab-name', button='right'); page.click('.menu-item >> text=그림판 복제')
    assert tabs()[4] == '가 복사' and act() == '가 복사' and names() == ['가']
    key('Control+z'); assert len(tabs()) == 5 and act() == '가'
    # 보관함에서 여러 장을 골라 '그림마다 새 그림판으로 열기'. 한 번에 연 것은 한 번에 되돌려요
    page.click('.media >> text=2.png'); page.click('.media >> text=3.png', modifiers=['Control'])
    page.click('.media >> text=3.png', button='right'); page.click('.menu-item >> text=그림마다 새 그림판으로 열기 (2장)')
    assert len(tabs()) == 7 and act() == '2' and count() == '6 / 7'; key('Control+z'); assert len(tabs()) == 5
    # 보관함의 '파일로 저장'은 원래 파일이라고 알려요 (고친 그림은 그림판 내보내기로)
    page.click('.media >> text=1.png', button='right'); page.click('.menu-item >> text=파일로 저장'); page.wait_for_selector('.dlg >> text=보관함에 넣은 원래 그림 파일이에요'); page.keyboard.press('Escape')
    shot(page, '62-tabs')

    # ---- 다른 그림판에도 넣기: 서명 같은 레이어를 그림판 크기 비율에 맞춰 같은 자리로. 되돌리기는 그 그림판에서만 ----
    tabTo('1'); P(page, "(async () => { const c = %s, t = document.createElement('canvas'); t.width = 40; t.height = 30; t.getContext('2d').fillRect(0, 0, 40, 30); const b = await new Promise(r => t.toBlob(r)); const l = await __potato.image.layerFromBlob(c, b, '서명', { x: 340, y: 250, hidden: true }); __potato.state.project.sel = l.id; __potato.store.commit('서명 넣기'); })()" % AC)
    page.click('.layer >> text=서명', button='right'); assert page.locator('.menu-item >> text=이 레이어를 같은 폴더 그림판에 넣기').count() == 1
    page.click('.menu-item >> text=이 레이어를 다른 그림판 모두에 넣기'); page.wait_for_selector('.toast >> text=그림판 4개에 똑같이 넣었어요')
    sig = P(page, "(() => { const l = %s.find(c => c.name === '2').layers.at(-1); return [l.name, l.x, l.y, Math.round(l.scale * 1000)]; })()" % CV)
    assert sig == ['서명', 257, 167, 667], sig   # 400×300의 (340, 250) → 300×200에서는 비율대로, 크기는 2/3
    tabTo('2'); page.locator('.viewport').focus(); key('Control+z')
    assert names() == ['2'] and P(page, "%s.find(c => c.name === '3').layers.at(-1).name" % CV) == '서명'

    # ---- 내보내기: Ctrl+E는 원래 이름·형식으로 바로. NAI 정보(글자 칸과 투명도 끝 비트)는 기본으로 지워요 ----
    tabTo('1'); page.locator('.viewport').focus()
    with page.expect_download() as dl: key('Control+e')
    data = got(dl); assert dl.value.suggested_filename == '1.png' and 'tEXt' not in chunks(data) and A254(data) == [400, 300, 0], (dl.value.suggested_filename, chunks(data), A254(data))
    page.wait_for_selector('.toast >> text=NAI 정보는 지웠어요')
    # 내보내기 창(Ctrl+Alt+E): PNG는 화질 칸이 꺼져 있어요. NAI 정보 남기기 → 글자 칸과 투명도 값이 원래대로, 다음 Ctrl+E도 그 설정으로
    key('Control+Alt+e'); page.wait_for_selector('.dlg >> text=그림판 내보내기'); assert not page.locator('input[aria-label="화질"]').is_enabled()
    page.select_option('select[aria-label="NAI 정보"]', 'keep')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
    data = got(dl); assert 'tEXt' in chunks(data) and A254(data)[2] == 24000, (chunks(data), A254(data))
    with page.expect_download() as dl: key('Control+e')
    assert A254(got(dl))[2] == 24000; page.wait_for_selector('.toast >> text=NAI 정보는 남겼어요')
    P(page, "__potato.settings.set('meta', 'strip')")
    # 같은 폴더의 그림판만, JPG로, 절반 크기로 → 폴더 모양 그대로 ZIP
    P(page, "window.showDirectoryPicker = undefined"); key('Control+Alt+e'); page.wait_for_selector('.dlg >> text=그림판 내보내기')
    assert page.locator('select[aria-label="범위"] option').all_inner_texts() == ["지금 그림판 ('1')", "'캐릭터A' 폴더의 그림판 (2개)", '열린 그림판 모두 (5개)']
    page.select_option('select[aria-label="범위"]', 'fold'); page.select_option('select[aria-label="형식"]', 'jpg'); page.select_option('select[aria-label="크기"]', '0.5'); assert page.locator('input[aria-label="화질"]').is_enabled()
    with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
    z = zipfile.ZipFile(dl.value.path()); assert sorted(z.namelist()) == ['작업2/캐릭터A/1.jpg', '작업2/캐릭터A/2.jpg'], z.namelist()
    assert z.read('작업2/캐릭터A/1.jpg')[:2] == b'\xff\xd8' and A254(z.read('작업2/캐릭터A/1.jpg'))[:2] == [200, 150]
    page.wait_for_selector(".toast >> text=그림 2장을")
    # 열린 그림판 모두, WebP → 이름 그대로 (폴더 없는 그림은 맨 위에)
    key('Control+Alt+e'); page.wait_for_selector('.dlg >> text=그림판 내보내기'); page.select_option('select[aria-label="범위"]', 'all'); page.select_option('select[aria-label="형식"]', 'webp'); page.select_option('select[aria-label="크기"]', '1')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
    assert sorted(zipfile.ZipFile(dl.value.path()).namelist()) == ['가.webp', '나.webp', '작업2/배경/3.webp', '작업2/캐릭터A/1.webp', '작업2/캐릭터A/2.webp']
    P(page, "__potato.settings.set('imgExport', {})")
    # 원래 JPG였던 그림판은 Ctrl+E로 JPG가 돼요
    P(page, "(async () => { const t = document.createElement('canvas'); t.width = 120; t.height = 80; t.getContext('2d').fillRect(0, 0, 120, 80); const b = await new Promise(r => t.toBlob(r, 'image/jpeg', 0.9)); await __potato.image.importFiles([new File([b], '사진.jpg', { type: 'image/jpeg' })], { asNew: true }); })()")
    page.wait_for_function(CV + ".length === 6"); assert act() == '사진'
    with page.expect_download() as dl: key('Control+e')
    assert dl.value.suggested_filename == '사진.jpg' and got(dl)[:2] == b'\xff\xd8'
    # 설치판: 저장 창에서 그만두면 '내보냈어요'가 뜨지 않고, 고르면 그 자리에 써요
    P(page, "window.__wrote = null; window.__TAURI__ = { dialog: { save: async o => { window.__asked = o.defaultPath; return null; } }, fs: { writeFile: async (p, d) => { window.__wrote = [p, d.length]; } } }")
    P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())"); key('Control+e'); page.wait_for_timeout(400)
    assert P(page, "window.__asked") == '사진.jpg' and P(page, "window.__wrote") is None and page.locator('.toast >> text=내보냈어요').count() == 0
    P(page, "window.__TAURI__.dialog.save = async () => '/그림/사진.jpg'"); key('Control+e'); page.wait_for_function("window.__wrote")
    assert P(page, "window.__wrote[0]") == '/그림/사진.jpg'; page.wait_for_selector(".toast >> text='사진.jpg'로 내보냈어요"); P(page, "delete window.__TAURI__")
    # 여러 크기·형식: 한 장이면 ZIP이 아니라 파일 하나로, NAI 정보도 지워요
    tabTo('1'); P(page, "__potato.settings.set('exportSet', { png: true, jpg: false, webp: false, sizes: '100', q: 90 })"); P(page, "__potato.run('file.exportSet')"); page.wait_for_selector('.dlg >> text=여러 크기·형식으로 내보내기')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
    assert dl.value.suggested_filename == '1.png' and A254(got(dl))[2] == 0
    # 안 본 탭을 내보내도 가림막이 빠지지 않아요 (가림막 그림을 아직 풀어 두지 않았어도)
    tabTo('2'); P(page, "(() => { const c = %s; __potato.state.project.sel = c.layers[0].id; __potato.sel.selFor(c); __potato.sel.selRect('new', 0, 0, 100, 200); __potato.emit(); })()" % AC)
    P(page, "__potato.run('layer.maskKeep')"); page.wait_for_function(AC + ".layers[0].maskId"); P(page, "__potato.state.bitmaps.delete(%s.layers[0].maskId)" % AC)
    assert P(page, FLAT + "(200, 100)")[3] == 0 and P(page, FLAT + "(50, 100)")[3] == 255

    # ---- 작업실 전용 키: 컷 작업실의 Ctrl+E는 그림판을 내보내지 않고, 파일 메뉴에서도 꺼져 있어요. 다른 작업실에서 붙여 넣은 그림은 보관함으로 ----
    downs = []; page.on('download', lambda d: downs.append(d.suggested_filename))
    key('Alt+2'); key('Control+e'); page.wait_for_timeout(500); assert not [d for d in downs if d.rsplit('.', 1)[0] in tabs()], downs
    page.click('.mb-item >> text=파일'); page.click('.menu-more >> text=이미지 작업실에서'); assert page.locator('.menu-sub .menu-item:has-text("지금 그림판 바로 내보내기")').is_disabled(); page.keyboard.press('Escape'); page.keyboard.press('Escape')   # 다른 작업실 명령은 메뉴 끝 '이미지 작업실에서 ▸'에 접혀 있어요
    key('Alt+3'); nm, nc = P(page, "__potato.state.project.media.length"), len(tabs())
    P(page, """(async () => { const r = await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='), b = await r.blob(), dt = new DataTransfer(); dt.items.add(new File([b], '붙임.png', { type: 'image/png' })); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); })()""")
    page.wait_for_function("__potato.state.project.media.length === %d" % (nm + 1)); assert len(tabs()) == nc; page.wait_for_selector('.toast >> text=보관함에 넣었어요')
    key('Alt+1'); page.wait_for_timeout(200)

    # ---- 그림판이 하나도 없을 때 여러 장을 끌어다 놓으면 그림마다 탭으로 (한 그림판에 쌓이지 않게) ----
    page.click('.doc-tab.on .doc-tab-name', button='right'); page.click('.menu-item >> text=다른 그림판 모두 지우기'); page.click('.dlg-foot >> text=지우기')
    page.click('.doc-tab.on .icon-btn'); page.click('.dlg-foot >> text=지우기'); page.wait_for_function(CV + ".length === 0")
    P(page, """(async () => { const mk = async (n, col) => { const c = document.createElement('canvas'); c.width = 50; c.height = 40; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 50, 40); return new File([await new Promise(r => c.toBlob(r))], n, { type: 'image/png' }); };
      const dt = new DataTransfer(); dt.items.add(await mk('ㄱ.png', '#f00')); dt.items.add(await mk('ㄴ.png', '#0f0'));
      document.querySelector('.viewport-wrap').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()""")
    page.wait_for_function(CV + ".length === 2"); assert tabs() == ['ㄱ', 'ㄴ'] and [len(c['layers']) for c in P(page, CV)] == [1, 1]

    # ---- 그림판이 있을 때 여러 장을 놓으면 8.x처럼 물어요: 그림마다 새 그림판 / 이 그림판에 레이어로. 한 장이나 Shift는 묻지 않아요 ----
    DROP = """(async (names, shift) => { const mk = async n => { const c = document.createElement('canvas'); c.width = 50; c.height = 40; c.getContext('2d').fillRect(0, 0, 50, 40); return new File([await new Promise(r => c.toBlob(r))], n, { type: 'image/png' }); };
      const dt = new DataTransfer(); for (const n of names) dt.items.add(await mk(n)); const r = document.querySelector('.viewport').getBoundingClientRect();
      document.querySelector('.viewport-wrap').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, shiftKey: shift, clientX: r.left + 200, clientY: r.top + 200 })); })"""
    ly = lambda: P(page, AC + ".layers.map(l => l.name)")
    nm = P(page, "__potato.state.project.media.length")
    P(page, DROP + "(['ㄷ.png', 'ㄹ.png', 'ㅁ.png'], false)"); page.wait_for_selector('.menu-head >> text=그림 3장을 어떻게 넣을까요?')
    page.keyboard.press('Escape'); page.wait_for_timeout(200); assert tabs() == ['ㄱ', 'ㄴ'] and P(page, "__potato.state.project.media.length") == nm   # 그만두면 아무것도 안 들어가요
    P(page, DROP + "(['ㄷ.png', 'ㄹ.png', 'ㅁ.png'], false)"); page.click('.menu-item >> text=그림마다 새 그림판으로 열기 (3장)')
    page.wait_for_function(CV + ".length === 5"); assert tabs()[2:] == ['ㄷ', 'ㄹ', 'ㅁ'] and act() == 'ㄷ' and label() == '그림 3장 열기'
    P(page, DROP + "(['ㅂ.png', 'ㅅ.png'], false)"); page.click('.menu-item >> text=이 그림판에 레이어로 겹쳐 넣기 (2장)')
    page.wait_for_function(AC + ".layers.length === 3"); assert ly() == ['ㄷ', 'ㅂ', 'ㅅ'] and label() == '그림 2장 넣기'
    P(page, DROP + "(['ㅇ.png'], false)"); page.wait_for_function(AC + ".layers.length === 4"); assert page.locator('.menu-head').count() == 0   # 한 장은 설정대로 바로 레이어로
    P(page, DROP + "(['ㅈ.png', 'ㅊ.png'], true)"); page.wait_for_function(CV + ".length === 7"); assert page.locator('.menu-head').count() == 0 and act() == 'ㅈ'   # Shift는 바로 새 그림판으로
    # 보관함에서 여러 장을 골라 '레이어 N개로 올리기'는 한 번에 (기록 하나)
    tabTo('ㄷ'); h0 = P(page, "__potato.store.history.items.length")
    mid = lambda n: P(page, "(() => { const e = [...document.querySelectorAll('.media')].find(e => (e.querySelector('.media-name') || e).textContent === '%s'); let s = e.parentElement; while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) s = s.parentElement; s.scrollTop += e.getBoundingClientRect().top - s.getBoundingClientRect().top - s.clientHeight / 3; })()" % n)   # 보관함 아래 안내 줄에 가리지 않게
    mid('ㄱ.png'); assert P(page, "(() => { const f = document.querySelector('.bin-foot'); return Math.abs(f.getBoundingClientRect().bottom - f.parentElement.getBoundingClientRect().bottom) < 2; })()"), '보관함 아래 안내 줄은 내려 봐도 늘 맨 아래에 (목록 가운데를 가리지 않게)'
    page.click('.media >> text=ㄱ.png'); mid('ㄴ.png'); page.click('.media >> text=ㄴ.png', modifiers=['Control']); page.click('.media >> text=ㄴ.png', button='right'); page.click('.menu-item >> text=레이어 2개로 올리기')   # 보관함 메뉴는 몇 개가 올라가는지 보여 줘요
    page.wait_for_function(AC + ".layers.length === 6"); assert P(page, "__potato.store.history.items.length") == h0 + 1 and label() == '그림 2장을 레이어로 올리기'
    # Ctrl+PageDown·PageUp도 그림판을 넘겨요 (설치판). 그림 열기의 이름은 작업실에 따라 하는 일대로
    page.locator('.viewport').focus(); key('Control+PageDown'); assert act() == 'ㄹ'; key('Control+PageUp'); assert act() == 'ㄷ'
    key('Alt+2'); page.click('.mb-item >> text=파일'); assert page.locator('.menu-item >> text=그림 열기… (보관함에 넣기)').count() == 1; page.keyboard.press('Escape')
    key('Alt+1'); page.click('.mb-item >> text=파일'); assert page.locator('.menu-item >> text=그림 열기… (그림마다 새 그림판)').count() == 1; page.keyboard.press('Escape')
    # 한 번에 30개가 넘으면 30개만 열고 나머지는 보관함에 있다고 알려요
    P(page, "(async () => { const fs = []; for (let i = 0; i < 32; i++) { const c = document.createElement('canvas'); c.width = 20; c.height = 20; c.getContext('2d').fillRect(0, 0, i + 1, 20); fs.push(new File([await new Promise(r => c.toBlob(r))], `많이${i + 1}.png`, { type: 'image/png' })); } await __potato.image.importFiles(fs, { asNew: true }); })()")
    page.wait_for_function(CV + ".length === 37"); page.wait_for_selector('.toast >> text=나머지 2장은 보관함에 있어요')
    assert act() == '많이1' and tabs()[-1] == '많이30' and count() == '8 / 37'   # 숫자 차례대로 (많이2가 많이10보다 앞)
    assert tabs()[7:10] == ['많이1', '많이2', '많이3'], tabs()[7:10]
    shot(page, '63-done')
    assert not errs, errs

    # ==== 글자 레이어 (8.x처럼 그 자리에서 적고 고치기), 레이어 패널 (여러 개·끌어서 순서·합치기·맞추기), 붓 크기 원·[ ]·스포이트 ====
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(A); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(200)
    box = page.locator('.viewport').bounding_box()
    TL = AC + ".layers.find(l => l.text)"; ED = 'textarea.cut-edit'; HN = "__potato.store.history.items.length"
    txt = lambda: P(page, "(() => { const l = %s; return l && [l.text.text, l.name, l.scale, l.text.size]; })()" % TL)
    mid = lambda: P(page, "(() => { const l = %s, m = __potato.state.project.media.find(m => m.id === l.mediaId); return [l.x + m.w * l.scale / 2, l.y + m.h * l.scale / 2]; })()" % TL)
    geo = lambda: P(page, "(() => { const l = %s, m = __potato.state.project.media.find(m => m.id === l.mediaId); return [l.x, l.y, m.w * l.scale, m.h * l.scale]; })()" % TL)
    waitLabel = lambda t: page.wait_for_function("__potato.store.history.items.at(-1).label === '%s'" % t)
    close = lambda a, b, d=1.01: all(abs(x - y) <= d for x, y in zip(a, b))
    # 글자 도구로 누르면 대화 창 없이 그 자리에 바로 적어요 (줄바꿈은 Enter, 끝내기는 Esc). 누른 자리가 글자의 가운데예요
    key('t'); page.mouse.click(*S(200, 150)); page.wait_for_selector(ED); assert page.locator('.dlg').count() == 0
    page.keyboard.type('안녕'); page.keyboard.press('Enter'); page.keyboard.type('하세요'); page.keyboard.press('Escape'); page.wait_for_function(TL)
    assert txt()[:2] == ['안녕\n하세요', '안녕'] and label() == '글자 넣기' and page.locator(ED).count() == 0, txt()
    c0 = mid(); assert close(c0, (200, 150)), c0
    # 넣은 글자를 다시 누르면 그 자리에서 고쳐요. 바깥을 눌러 끝내면 새 글자가 생기지 않고, 가운데 자리와 이름이 따라가요
    page.mouse.click(*S(*c0)); page.wait_for_selector(ED); assert page.locator(ED).input_value() == '안녕\n하세요'
    page.keyboard.press('Control+a'); page.keyboard.type('고친 글자'); page.mouse.click(*S(360, 280)); waitLabel('글자 고치기')
    assert txt()[:2] == ['고친 글자', '고친 글자'] and len(names()) == 2 and page.locator(ED).count() == 0 and close(mid(), c0), (txt(), names(), mid())
    # 위쪽 줄: 견본 모양(네온)·크기. 되돌리기도 돼요
    page.select_option('.optbar select[aria-label="글자 모양 견본"]', label='네온'); waitLabel('글자 모양'); assert P(page, TL + ".text.glow") == 45
    page.locator('.viewport').focus(); key('Control+z'); assert not P(page, TL + ".text.glow")
    page.fill('.optbar input[aria-label="글자 크기"]', '40'); page.locator('.optbar input[aria-label="글자 크기"]').press('Tab'); waitLabel('글자 크기')
    assert txt()[3] == 40 and close(mid(), c0)
    # 옮기기 도구로 모서리를 끌어 키우면 그 크기로 다시 구워요 (흐려지지 않게: 글자 크기가 커지고 배율은 1)
    key('v'); x, y, w, hh = geo(); page.mouse.move(*S(x + w, y + hh)); page.mouse.down(); page.mouse.move(*S(x + w * 1.5, y + hh * 1.5), steps=5); page.mouse.up(); waitLabel('글자 크기 바꾸기')
    assert abs(txt()[3] - 80) <= 1 and txt()[2] == 1 and close(mid(), c0), txt()
    # 두 번 누르기·Enter로도 고쳐요. 고치지 않고 끝내면 기록이 생기지 않아요
    n0 = P(page, HN); page.mouse.dblclick(*S(*mid())); page.wait_for_selector(ED); page.keyboard.press('Escape'); page.wait_for_timeout(200); assert P(page, HN) == n0 and page.locator(ED).count() == 0
    page.locator('.viewport').focus(); key('Enter'); page.wait_for_selector(ED)
    page.keyboard.press('Control+a'); page.keyboard.press('Delete'); page.keyboard.press('Escape'); waitLabel('글자 지우기'); assert not P(page, TL)   # 다 지우면 글자 레이어도 지워져요
    page.locator('.viewport').focus(); key('Control+z'); assert txt()[0] == '고친 글자'
    # 속성 탭: 컷 작업실과 같은 글자 칸 (견본·글자·후광·그림자·효과음 모양)
    P(page, "__potato.image.pickLayer(%s.id)" % TL); page.click('.zone-tab >> text=속성'); page.wait_for_selector('.zone-body >> text=후광·그림자·배경 띠')
    page.click('.bub-pre[aria-label="그림자 글자 모양"]'); waitLabel('글자 모양'); assert P(page, TL + ".text.shA") == 60
    ta = page.locator('.zone-body textarea[aria-label="글자"]'); ta.fill('패널에서'); ta.press('Tab'); waitLabel('글자 고치기'); assert txt()[0] == '패널에서'
    # 돌리고 뒤집은 글자도 그대로 고쳐요 (돌리기·뒤집기·가운데 자리를 지켜요)
    P(page, "(() => { const l = %s; l.rot = 30; l.flipX = true; __potato.store.commit('돌리기'); })()" % TL); c1 = mid()
    P(page, "__potato.run('layer.editText')"); page.wait_for_selector(ED); page.keyboard.press('End'); page.keyboard.type('요'); page.keyboard.press('Escape'); waitLabel('글자 고치기')
    assert P(page, "[%s.rot, %s.flipX]" % (TL, TL)) == [30, True] and txt()[0] == '패널에서요' and close(mid(), c1), (txt(), mid(), c1)
    # 새 글자는 마지막에 쓴 모양으로 (크기·그림자)
    page.click('.zone-tab >> text=레이어'); key('t'); page.mouse.click(*S(60, 260)); page.wait_for_selector(ED); page.keyboard.type('둘'); page.keyboard.press('Escape'); waitLabel('글자 넣기')
    assert P(page, "(() => { const l = %s.layers.at(-1); return [l.text.size, l.text.shA]; })()" % AC) == [80, 60]
    # 예전 판의 글자(그림으로 구운 것)는 고칠 수 없다고 알려요
    P(page, "__potato.image.editText(Object.assign(%s.layers[0], { text: true }))" % AC); page.wait_for_selector('.toast >> text=예전 판에서 넣은 글자'); P(page, "delete %s.layers[0].text" % AC)

    # ---- 레이어 패널 (8.x처럼): Ctrl·Shift로 여러 개, 끌어서 순서, 불투명도 배지, 우클릭 정리 메뉴 ----
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.place')")
    fc.value.set_files(C2); page.wait_for_function(AC + ".layers.length === 4"); page.wait_for_timeout(200)
    assert names() == ['가', '패널에서요', '둘', '다']
    rows = page.locator('.layer-list .layer'); picks = lambda: P(page, "__potato.image.picked().map(l => l.name)")
    assert rows.nth(0).get_attribute('draggable') == 'true'
    rows.nth(0).click(); rows.nth(3).click(modifiers=['Control']); assert picks() == ['가', '다']
    rows.nth(3).click(modifiers=['Control']); assert picks() == ['다']   # 다시 누르면 빠져요
    rows.nth(3).click(modifiers=['Shift']); assert picks() == ['가', '패널에서요', '둘', '다']
    page.wait_for_timeout(500); rows.nth(3).click(); page.wait_for_timeout(150); assert picks() == ['가']
    a, b = rows.nth(3).bounding_box(), rows.nth(0).bounding_box()   # 맨 아래 '가'를 맨 위 줄의 위쪽 절반에 놓아요
    page.mouse.move(a['x'] + 90, a['y'] + 19); page.mouse.down(); page.mouse.move(a['x'] + 95, a['y'] + 15, steps=2); page.mouse.move(b['x'] + 90, b['y'] + 6, steps=8); page.mouse.up(); waitLabel('레이어 순서 바꾸기')
    assert names() == ['패널에서요', '둘', '다', '가']; page.locator('.viewport').focus(); key('Control+z'); assert names() == ['가', '패널에서요', '둘', '다']
    P(page, "(() => { const l = %s.layers[3]; l.opacity = 0.5; __potato.store.commit('불투명도'); })()" % AC); assert page.locator('.layer-list .layer').nth(0).locator('text=50%').count() == 1
    rows.nth(1).click(button='right'); menu = page.locator('.menu-item').all_inner_texts(); page.keyboard.press('Escape')
    assert all(any(t in m for m in menu) for t in ['글자 고치기', '레이어 이름 바꾸기…', '아래 레이어와 합치기', '보이는 레이어 모두 합치기', '그림판 가운데로', '그림판에 맞추기 (다 보이게)', '레이어 숨기기', '레이어 잠그기']), menu
    # 그림판에 맞추기·꽉 채우기·가운데로·원래 크기 (돌린 레이어는 돌린 모양의 둘레로 재요)
    LD = AC + ".layers.find(l => l.name === '다')"; ld = lambda: P(page, "(() => { const l = %s; return [l.x, l.y, +l.scale.toFixed(3), l.rot]; })()" % LD)
    P(page, "__potato.image.pickLayer(%s.id)" % LD); P(page, "(() => { %s.rot = 90; __potato.store.commit('돌리기'); })()" % LD)
    P(page, "__potato.run('layer.fitCanvas')"); assert ld() == [50, 38, 7.5, 90] and label() == '그림판에 맞추기', ld()
    P(page, "__potato.run('layer.fillCanvas')"); assert ld()[2] == 13.333 and label() == '그림판 채우기', ld()
    P(page, "__potato.run('layer.natural')"); assert ld() == [180, 135, 1, 0], ld()
    P(page, "(() => { const l = %s; l.x = 5; l.y = 7; __potato.store.commit('옮기기'); })()" % LD); P(page, "__potato.run('layer.center')"); assert ld()[:2] == [180, 135]
    # ---- 합치기: 아래와 합치기(붓 자국을 그림에 굳히기), 고른 것 합치기, 보이는 것 모두 합치기. 보이는 모양은 그대로예요 ----
    P(page, "(() => { const l = %s.layers[3]; l.opacity = 1; __potato.image.pickLayer(%s.layers[0].id); __potato.store.commit('불투명도'); })()" % (AC, AC))
    P(page, "__potato.settings.set('paint', { color: '#0000ff', size: 12, alpha: 100 })"); key('p'); stroke((20, 20), (380, 40))
    assert names() == ['가', '그리기', '패널에서요', '둘', '다']
    before = [P(page, FLAT + "(%d, %d)" % q) for q in ((100, 30), (150, 120), (200, 150), (300, 250))]
    P(page, "__potato.image.pickLayer(%s.layers[1].id)" % AC); P(page, "__potato.run('layer.mergeDown')"); waitLabel('아래 레이어와 합치기')
    assert names() == ['가', '패널에서요', '둘', '다'] and [P(page, FLAT + "(%d, %d)" % q) for q in ((100, 30), (150, 120), (200, 150), (300, 250))] == before
    assert P(page, AC + ".layers[0].x") == 0 and P(page, AC + ".layers[0].scale") == 1 and not P(page, AC + ".layers[0].paint")
    page.locator('.viewport').focus(); key('Control+z'); assert names() == ['가', '그리기', '패널에서요', '둘', '다']
    rows = page.locator('.layer-list .layer'); rows.nth(0).click(); rows.nth(1).click(modifiers=['Control'])
    P(page, "__potato.run('layer.mergePicked')"); waitLabel('레이어 2개 합치기'); assert names() == ['가', '그리기', '패널에서요', '합친 레이어']
    P(page, "(() => { %s.layers[2].visible = false; __potato.store.commit('숨기기'); })()" % AC); P(page, "__potato.run('layer.mergeVisible')"); waitLabel('보이는 레이어 합치기')
    assert names() == ['패널에서요', '합친 그림'] and P(page, AC + ".layers[0].visible") is False   # 숨긴 레이어는 그대로 남아요
    page.locator('.viewport').focus(); key('Control+z'); key('Control+z'); key('Control+z'); assert names() == ['가', '그리기', '패널에서요', '둘', '다']
    # ---- 그림판에서 Shift+누르기로 여러 개 골라 같이 옮기기, 화살표, Delete ----
    key('v'); P(page, "__potato.image.pickLayer(null)"); page.mouse.click(*S(200, 150)); page.keyboard.down('Shift'); page.mouse.click(*S(55, 255)); page.keyboard.up('Shift')
    assert picks() == ['둘', '다'], picks()   # 맨 위 '다'를 누르고, Shift와 함께 글자 '둘'을 눌렀어요
    pos = lambda: P(page, "%s.layers.filter(l => l.name === '둘' || l.name === '다').map(l => [l.x, l.y])" % AC); p0 = pos()
    drag((200, 150), (230, 170)); waitLabel('레이어 2개 옮기기'); assert pos() == [[x + 30, y + 20] for x, y in p0], (p0, pos())
    page.locator('.viewport').focus(); key('ArrowLeft'); page.wait_for_timeout(500); assert pos() == [[x + 29, y + 20] for x, y in p0]
    key('Delete'); waitLabel('레이어 2개 지우기'); assert names() == ['가', '그리기', '패널에서요']; key('Control+z'); assert names() == ['가', '그리기', '패널에서요', '둘', '다']

    # ---- 붓 크기 원과 십자 커서, [ ]로 크기 바꾸기 (붓·가리기 붓·마법 붓) ----
    RING = "(() => { const c = document.querySelectorAll('.viewport-wrap canvas')[1], d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 0; return n; })()"
    key('p'); page.mouse.move(*S(300, 200)); page.wait_for_timeout(80)
    assert P(page, "getComputedStyle(document.querySelector('.viewport')).cursor") == 'crosshair' and P(page, RING) > 20
    ps = lambda: P(page, "__potato.settings.get('paint').size")
    key(']'); key(']'); assert ps() == 17 and page.locator('.optbar input[aria-label="굵기"]').input_value() == '17'; key('['); assert ps() == 14
    key('k'); c0 = P(page, "__potato.settings.get('paint').csize"); key(']'); assert P(page, "__potato.settings.get('paint').csize") == round(c0 * 1.2)
    key('b'); key(']'); assert P(page, "__potato.settings.get('selOpt').size") == 34
    key('v'); page.mouse.move(*S(300, 210)); page.wait_for_timeout(80); assert P(page, RING) == 0 and P(page, "getComputedStyle(document.querySelector('.viewport')).cursor") != 'crosshair'
    key('t'); assert P(page, "getComputedStyle(document.querySelector('.viewport')).cursor") == 'text'
    # ---- 스포이트: Alt+누르기 (붓·글자), 색 칸 옆 단추 (화면 스포이트, 없으면 그림판에서 한 번 눌러 뽑기) ----
    P(page, "(() => { %s.x = 900; __potato.store.commit('옮기기'); })()" % TL)   # 큰 글자를 그림판 밖으로 비켜 두고 빨간 네모에서 뽑아요
    key('p'); n0 = P(page, HN); page.keyboard.down('Alt'); page.mouse.click(*S(150, 120)); page.keyboard.up('Alt'); page.wait_for_timeout(200)
    assert P(page, "__potato.settings.get('paint').color") == '#d23c32' and P(page, HN) == n0   # 칠하지 않고 색만 뽑아요
    P(page, "__potato.image.pickLayer(%s.id)" % TL); key('t'); page.keyboard.down('Alt'); page.mouse.click(*S(300, 250)); page.keyboard.up('Alt'); waitLabel('글자색')
    assert P(page, TL + ".text.color") == '#fafafa'
    key('p'); P(page, "(() => { window.EyeDropper = class { open() { return Promise.resolve({ sRGBHex: '#123456' }); } }; })()"); page.click('.optbar button[aria-label="스포이트"]'); page.wait_for_timeout(150)
    assert P(page, "__potato.settings.get('paint').color") == '#123456'
    P(page, "delete window.EyeDropper"); page.click('.optbar button[aria-label="스포이트"]'); page.wait_for_selector('.toast >> text=그림판에서 색을 뽑을 곳을 눌러 주세요')
    n0 = P(page, HN); page.mouse.click(*S(150, 120)); page.wait_for_timeout(200); assert P(page, "__potato.settings.get('paint').color") == '#d23c32' and P(page, HN) == n0
    shot(page, '70-text-layers')
    assert not errs, errs

    # ==== 자르기 도구 (8.x처럼 비율·손잡이·Enter), 그림판 크기, 보정 도우미 (프리셋·원본 보기·복사·자동), 뒤틀기 (한 번 되돌리기·원래 그림·돌리기) ====
    page = br.new_context(viewport={'width': 1280, 'height': 800}).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files([A, B, D4]); page.wait_for_function("__potato.state.project.canvases.length === 3 && __potato.state.bitmaps.size === 3"); page.wait_for_timeout(300)
    box = page.locator('.viewport').bounding_box(); page.locator('.viewport').focus()
    CV = "__potato.state.project.canvases"; sizes = lambda: P(page, CV + ".map(c => [c.w, c.h])"); wh = lambda: P(page, "[%s.w, %s.h]" % (AC, AC))
    cin = lambda: [int(page.locator('.optbar input[aria-label="자를 가로"]').input_value()), int(page.locator('.optbar input[aria-label="자를 세로"]').input_value())]
    # 자르기 도구 (C): 위쪽 줄에 비율 단추. 1:1을 누르면 그림판 안에서 가장 큰 정사각형이 가운데에
    key('c'); assert P(page, "__potato.image.view.tool") == 'crop' and page.locator('.optbar .opt-name').inner_text() == '자르기'
    page.click('.optbar button:has-text("1:1")'); assert cin() == [300, 300], cin()
    # 오른쪽 아래 모서리를 끌면 비율 그대로 줄고, 안쪽을 끌면 옮겨지고, 화살표로 1px씩
    drag((350, 300), (300, 250)); assert cin() == [250, 250], cin()
    drag((150, 100), (170, 130)); key('ArrowLeft')
    assert P(page, "__potato.image.view.tool") == 'crop' and P(page, AC + ".layers[0].x") == 0   # 화살표는 레이어가 아니라 남길 곳을 옮겨요
    key('Enter'); assert wh() == [250, 250] and label() == '자르기' and P(page, "[%s.layers[0].x, %s.layers[0].y]" % (AC, AC)) == [-69, -30]
    assert near(P(page, FLAT + "(100, 100)"), [210, 60, 50, 255], 3) and near(P(page, FLAT + "(5, 5)"), [250, 250, 250, 255], 3)   # 남긴 곳 그대로
    key('Control+z'); assert wh() == [400, 300]
    # 자유 비율: 상자 밖에서 끌면 새로 골라요. 그냥 누르기는 그대로. 너무 작으면 알려요
    page.click('.optbar button:has-text("자유")'); drag((5, 5), (45, 100)); assert cin() == [40, 95], cin()
    page.mouse.click(*S(390, 290)); page.wait_for_timeout(80); assert cin() == [40, 95]
    key('Enter'); assert wh() == [40, 95]; key('Control+z')
    # 4:5로 '모두 자르기': 그림판마다 크기가 달라도 같은 비율, 같은 자리로. 되돌리기는 그 그림판에서만
    page.click('.optbar button:has-text("4:5")'); assert cin() == [240, 300], cin()
    page.click('.optbar button:has-text("모두 자르기")'); waitLabel('그림판 3개 자르기')
    assert sizes() == [[240, 300], [160, 200], [200, 250]], sizes()
    key('Control+z'); assert sizes() == [[400, 300], [160, 200], [200, 250]]
    key('PageDown'); key('Control+z'); assert sizes() == [[400, 300], [300, 200], [200, 250]]; key('PageUp')
    # Esc는 자르기를 그만두고 앞 도구로. 비율은 기억해요
    key('Escape'); assert P(page, "__potato.image.view.tool") == 'move' and P(page, "__potato.settings.get('crop').ratio") == '4:5'
    # 고른 곳이 있으면: 위쪽 줄과 오른쪽 단추 메뉴에 '자르기', 자르기 도구는 고른 네모에서 시작해요
    P(page, "__potato.settings.set('crop', { ratio: '0' })"); key('m'); drag((20, 20), (120, 100))
    page.mouse.click(*S(60, 60), button='right'); assert page.locator('.menu-item >> text=고른 곳으로 그림판 자르기').count() == 1; page.keyboard.press('Escape')
    key('c'); assert cin() == [100, 80], cin()
    key('Escape'); assert P(page, "__potato.image.view.tool") == 'rect'
    page.click('.optbar button:has-text("자르기")'); assert wh() == [100, 80] and label() == '고른 곳으로 자르기'; key('Control+z'); assert wh() == [400, 300]
    page.click('.mb-item >> text=도구'); assert page.locator('.menu-item:has-text("자르기 도구") .menu-keys').inner_text() == 'C'; page.keyboard.press('Escape')
    shot(page, '80-crop')

    # 그림 크기 (Ctrl+Alt+I): 절반 → 그림판과 레이어가 같이. 숫자를 적으면 비율 그대로
    key('v'); key('Control+Alt+i'); page.wait_for_selector('.dlg >> text=그림판 크기'); page.click('.dlg button:has-text("절반")')
    assert page.locator('.dlg input[aria-label="가로"]').input_value() == '200' and page.locator('.dlg input[aria-label="세로"]').input_value() == '150'
    page.click('.dlg button:has-text("바꾸기")'); waitLabel('그림 크기 바꾸기'); assert wh() == [200, 150] and P(page, AC + ".layers[0].scale") == 0.5
    assert near(P(page, FLAT + "(80, 70)"), [210, 60, 50, 255], 3); key('Control+z')
    key('Control+Alt+i'); page.locator('.dlg input[aria-label="가로"]').fill('800'); assert page.locator('.dlg input[aria-label="세로"]').input_value() == '600'
    page.click('.dlg button:has-text("바꾸기")'); waitLabel('그림 크기 바꾸기'); assert wh() == [800, 600] and P(page, AC + ".layers[0].scale") == 2; key('Control+z')
    # 범위 '열린 그림판 모두' + 긴 쪽 1080: 그림판마다 따로 계산해요
    key('Control+Alt+i'); page.click('.dlg button:has-text("긴 쪽 1080")'); page.select_option('.dlg select[aria-label="범위"]', 'all'); page.click('.dlg button:has-text("바꾸기")')
    waitLabel('그림판 3개 그림 크기 바꾸기'); assert sizes() == [[1080, 810], [1080, 720], [864, 1080]], sizes()   # 라는 앞에서 4:5로 잘린 채예요
    key('Control+z'); assert sizes() == [[400, 300], [1080, 720], [864, 1080]]
    P(page, "(() => { for (const id of ['나', '라']) { const c = %s.find(c => c.name === id); c.layers[0].scale = 1; c.layers[0].x = c.layers[0].y = 0; c.w = c.name === '나' ? 300 : 200; c.h = c.name === '나' ? 200 : 300; } __potato.store.commit('되돌려 두기'); })()" % CV)
    # 캔버스 크기 (Ctrl+Alt+C): 1:1 여백 맞추기 + 바탕색. 그림은 가운데, 여백은 고른 색
    key('Control+Alt+c'); page.wait_for_selector('.dlg >> text=그림판 크기'); page.click('.dlg button:has-text("1:1")')
    assert page.locator('.dlg input[aria-label="가로"]').input_value() == '400' and page.locator('.dlg input[aria-label="세로"]').input_value() == '400'
    page.select_option('.dlg select[aria-label="늘어난 곳"]', 'color'); page.locator('.dlg input[aria-label="바탕색"]').fill('#00ff00')
    page.click('.dlg button:has-text("바꾸기")'); waitLabel('그림판 크기 바꾸기')
    assert wh() == [400, 400] and P(page, AC + ".layers[0].y") == 50 and P(page, AC + ".bg") == '#00ff00'
    assert near(P(page, FLAT + "(200, 10)"), [0, 255, 0, 255], 2) and near(P(page, FLAT + "(150, 150)"), [210, 60, 50, 255], 3)
    key('Control+z'); assert wh() == [400, 300] and not P(page, "__potato.image.bgOn(%s)" % AC)
    # 기준 자리 '왼쪽 위' + 투명하게: 오른쪽과 아래로만 넓어지고 늘어난 곳은 투명
    key('Control+Alt+c'); page.select_option('.dlg select[aria-label="늘어난 곳"]', 'none'); page.click('.dlg button[aria-label="왼쪽 위"]')
    page.locator('.dlg input[aria-label="가로"]').fill('500'); page.locator('.dlg input[aria-label="세로"]').fill('320'); page.click('.dlg button:has-text("바꾸기")'); waitLabel('그림판 크기 바꾸기')
    assert wh() == [500, 320] and P(page, "[%s.layers[0].x, %s.layers[0].y]" % (AC, AC)) == [0, 0] and P(page, FLAT + "(450, 10)")[3] == 0; key('Control+z')
    # 속성 칸 (아무것도 안 골랐을 때): 그림 크기·캔버스 크기·자르기 단추와 바탕색
    key('Escape'); page.click('.zone-tab[data-panel="props"]'); page.wait_for_timeout(150)
    for t in ['그림 크기…', '캔버스 크기…', '자르기']: assert page.locator('.zone-body button:has-text("%s")' % t).count() >= 1, t
    page.check('input[aria-label="바탕색 깔기"]'); waitLabel('바탕색 깔기'); assert P(page, "__potato.image.bgOn(%s)" % AC); key('Control+z')
    # 키운 글자는 그 크기로 다시 구워 또렷하게, 기록은 하나로
    key('t'); page.mouse.click(*S(300, 60)); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('크게'); page.keyboard.press('Escape'); waitLabel('글자 넣기')
    TX = AC + ".layers.find(l => l.text)"; ts0 = P(page, TX + ".text.size"); hn = P(page, "__potato.store.history.items.length")
    key('v'); key('Control+Alt+i'); page.click('.dlg button:has-text("2배")'); page.click('.dlg button:has-text("바꾸기")'); waitLabel('그림 크기 바꾸기')
    assert P(page, TX + ".text.size") == ts0 * 2 and P(page, "__potato.store.history.items.length") == hn + 1 and wh() == [800, 600]
    key('Control+z'); assert wh() == [400, 300] and P(page, TX + ".text.size") == ts0
    P(page, "(() => { const c = %s; c.layers = c.layers.filter(l => !l.text); __potato.store.commit('글자 빼기'); })()" % AC)
    shot(page, '81-size')

    # 보정 프리셋: 견본 그림을 누르면 그 보정이 한 번에. 누르고 있는 동안(또는 \\) 원본 보기
    P(page, "__potato.image.pickLayer(%s.layers[0].id)" % AC); page.click('.zone-tab[data-panel="props"]'); page.wait_for_selector('button[aria-label="흑백 진하게 보정 프리셋"]')
    assert page.locator('.zone-body button.bub-pre[aria-label$="보정 프리셋"]').count() == 12
    page.click('button[aria-label="흑백 진하게 보정 프리셋"]'); waitLabel('보정 프리셋: 흑백 진하게'); assert P(page, AC + ".layers[0].adj.sat") == -100
    gray = P(page, FLAT + "(160, 140)"); assert abs(gray[0] - gray[1]) < 4 and abs(gray[1] - gray[2]) < 4, gray
    SCR = "(() => { const c = document.querySelector('.viewport'), v = __potato.image.view, d = devicePixelRatio; return [...c.getContext('2d').getImageData((v.ox + 160 * v.zoom) * d | 0, (v.oy + 140 * v.zoom) * d | 0, 1, 1).data]; })()"
    g0 = P(page, SCR); bb = page.locator('button:has-text("누르고 원본 보기")').first.bounding_box()
    page.mouse.move(bb['x'] + 8, bb['y'] + 8); page.mouse.down(); page.wait_for_timeout(100); red = P(page, SCR); page.mouse.up(); page.wait_for_timeout(100)
    assert red[0] > red[1] + 100 and P(page, SCR) == g0 and not P(page, "__potato.image.view.bare"), (g0, red)
    page.locator('.viewport').focus(); page.keyboard.down('\\'); page.wait_for_timeout(80); assert P(page, "__potato.image.view.bare") and P(page, SCR)[0] > 150
    page.keyboard.up('\\'); page.wait_for_timeout(80); assert not P(page, "__potato.image.view.bare")
    assert near(P(page, FLAT + "(160, 140)"), gray, 1)   # 내보내기·AI가 보는 그림은 언제나 보정 그대로
    # 보정 복사 → 다른 그림판(아무것도 안 골랐으면 전체 보정)에 붙여넣기. 레이어 오른쪽 단추에도 있어요
    page.click('.zone-body button:has-text("보정 복사")'); page.mouse.click(*S(160, 140), button='right')
    assert page.locator('.menu-item >> text=보정 복사').count() == 1 and page.locator('.menu-item >> text=보정 붙여넣기').count() == 1; page.keyboard.press('Escape')
    key('PageDown'); page.wait_for_timeout(150); page.click('.zone-body button:has-text("붙여넣기")'); waitLabel('보정 붙여넣기')
    assert P(page, AC + ".adj.sat") == -100 and P(page, AC + ".layers[0].adj") is None; key('Control+z'); assert P(page, AC + ".adj") is None; key('PageUp')
    # 다른 그림판 모두에: 그림판마다 바탕 그림에. 되돌리기는 그 그림판에서만
    P(page, "__potato.image.pickLayer(%s.layers[0].id)" % AC); page.wait_for_timeout(100)
    page.click('.zone-body button:has-text("다른 그림판 모두에")'); waitLabel('보정을 그림판 2개에 넣기')
    assert P(page, CV + ".map(c => c.layers[0].adj && c.layers[0].adj.sat)") == [-100, -100, -100]
    key('PageDown'); key('Control+z'); assert P(page, CV + ".map(c => c.layers[0].adj && c.layers[0].adj.sat)") == [-100, None, -100]; key('PageUp')
    # 내 프리셋 저장 → 견본이 생기고, 오른쪽 단추로 지워요
    P(page, "__potato.image.pickLayer(%s.layers[0].id)" % AC); page.wait_for_timeout(100)
    page.click('.zone-body button:has-text("지금 보정을 프리셋으로 저장")'); page.wait_for_selector('.dlg input'); page.locator('.dlg input').fill('내 흑백'); page.click('.dlg button:has-text("저장")')
    page.wait_for_selector('button[aria-label="내 흑백 보정 프리셋"]'); assert P(page, "__potato.settings.get('adjLooks')[0].v.sat") == -100
    page.click('button[aria-label="필름 보정 프리셋"]'); waitLabel('보정 프리셋: 필름'); page.click('button[aria-label="내 흑백 보정 프리셋"]'); waitLabel('보정 프리셋: 내 흑백')
    page.click('button[aria-label="내 흑백 보정 프리셋"]', button='right'); page.click('.menu-item >> text=프리셋 지우기'); page.wait_for_timeout(100)
    assert page.locator('button[aria-label="내 흑백 보정 프리셋"]').count() == 0 and P(page, "__potato.settings.get('adjLooks')") == []
    # 자동 보정: 어두운 끝·밝은 끝·중간 밝기를 맞춰요. 명령 찾기의 '보정 프리셋…'은 메뉴로
    run = lambda i: P(page, "__potato.run('%s')" % i)
    run('layer.resetAdj'); run('layer.autoAdj'); waitLabel('자동 보정'); a = P(page, AC + ".layers[0].adj"); assert all(k in a for k in ['black', 'white', 'gamma']) and a['vib'] == 8, a
    run('layer.adjLooks'); page.click('.menu-item >> text=따뜻하게'); waitLabel('보정 프리셋: 따뜻하게'); assert P(page, AC + ".layers[0].adj.temp") == 30
    shot(page, '82-adjust')

    # 뒤틀기 (Ctrl+Shift+X): 아무것도 안 골랐어도 그림이 하나면 그 그림을. 창 안의 글쇠는 창에서만 (C는 자르기 도구가 아니라 돌리기)
    key('Escape'); key('Escape'); assert P(page, "__potato.state.project.sel") is None
    page.locator('.viewport').focus(); key('Control+Shift+x'); page.wait_for_selector('canvas.liq-view')
    LV = "(() => { const c = document.querySelector('canvas.liq-view'); return [...c.getContext('2d').getImageData(c.width * %s | 0, c.height * %s | 0, 1, 1).data]; })()"
    vb = page.locator('canvas.liq-view').bounding_box(); at = lambda fx, fy: (vb['x'] + vb['width'] * fx, vb['y'] + vb['height'] * fy)
    on = lambda: page.locator('.liq .seg button[aria-checked="true"]').inner_text()
    key('c'); assert on() == '돌리기' and page.locator('.dlg label:has-text("돌리기를 반대 방향으로")').is_visible() and P(page, "__potato.image.view.tool") == 'move'
    key('w'); assert on() == '밀기' and not page.locator('.dlg label:has-text("돌리기를 반대 방향으로")').is_visible()
    q = LV % (0.63, 0.5); p0 = P(page, q)   # 빨간 네모의 오른쪽 바로 밖 (밀면 빨강이 넘어와요); assert page.locator('.dlg button:has-text("한 번 되돌리기")').is_disabled()
    page.mouse.move(*at(0.5, 0.5)); page.mouse.down(); page.mouse.move(*at(0.75, 0.5), steps=6); page.mouse.up(); page.wait_for_timeout(120); p1 = P(page, q)
    assert p1 != p0 and not page.locator('.dlg button:has-text("한 번 되돌리기")').is_disabled(), (p0, p1)
    key('c'); page.mouse.move(*at(0.4, 0.4)); page.mouse.down(); page.wait_for_timeout(300); page.mouse.up(); page.wait_for_timeout(120); p2 = P(page, LV % (0.4, 0.3))
    key('Control+z'); assert P(page, q) == p1; key('Control+z'); assert P(page, q) == p0   # 한 획씩 되돌려요
    key('Control+Shift+z'); assert P(page, q) == p1
    bb = page.locator('.dlg button:has-text("원래 그림 보기")').bounding_box(); page.mouse.move(bb['x'] + 6, bb['y'] + 6); page.mouse.down(); page.wait_for_timeout(80)
    assert P(page, q) == p0; page.mouse.up(); page.wait_for_timeout(80); assert P(page, q) == p1
    page.click('.dlg button:has-text("모두 되돌리기")'); page.wait_for_timeout(80); assert P(page, q) == p0; key('Control+z'); assert P(page, q) == p1
    s0 = int(page.locator('.dlg input[aria-label="붓 크기"]').input_value()); key(']'); assert int(page.locator('.dlg input[aria-label="붓 크기"]').input_value()) > s0
    mid0 = P(page, AC + ".layers[0].mediaId"); page.click('.dlg button:has-text("이대로 바꾸기")'); waitLabel('뒤틀기')
    assert P(page, AC + ".layers[0].mediaId") != mid0; key('Control+z'); assert P(page, AC + ".layers[0].mediaId") == mid0
    assert P(page, "__potato.cmds().find(c => c.id === 'layer.liquify').keys") == 'Ctrl+Shift+X'
    shot(page, '83-liquify')
    assert not errs, errs

    # ======== 3부 (검수에서 고친 것): 손을 떼자마자 누른 Ctrl+Z, 자르기 첫 끌기, 끄는 사이 다시 그려진 레이어 목록, 탭 지우기 뒤 옆 탭, 잠긴 레이어 합치기 ========
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files([A, B, C2]); page.wait_for_function("__potato.state.project.canvases.length === 3"); page.wait_for_timeout(300)
    box = page.locator('.viewport').bounding_box(); CV = "__potato.state.project.canvases"
    labels = lambda: P(page, "__potato.store.history.items.slice(0, __potato.store.history.at + 1).map(i => i.label)")
    # 붓질하고 손을 떼자마자 Ctrl+Z: 방금 그은 붓만 되돌려요 (앞의 붓질은 그대로, 방금 붓질은 다시 하기로 살아나요)
    P(page, "__potato.settings.set('paint', { color: '#000000', size: 16, alpha: 100 })"); page.locator('.viewport').focus(); key('p')
    stroke((40, 40), (200, 50))
    page.mouse.move(*S(40, 200)); page.mouse.down(); page.mouse.move(*S(300, 210), steps=4); page.mouse.up(); page.keyboard.press('Control+z')
    page.wait_for_function("__potato.store.history.items.length === 4 && __potato.store.history.at === 2")
    assert P(page, FLAT + "(120, 45)")[0] < 40 and P(page, FLAT + "(170, 205)")[0] > 200, labels()
    key('Control+Shift+z'); assert P(page, FLAT + "(170, 205)")[0] < 40
    # 글자 모서리를 끌어 키우자마자 Ctrl+Z: 키운 것만 되돌려요 (다시 굽는 사이에 앞의 일까지 되돌려지지 않게)
    key('t'); page.mouse.click(*S(200, 150)); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('글자'); page.mouse.click(*S(20, 280)); waitLabel('글자 넣기')
    key('v'); page.mouse.click(*S(200, 150)); n0 = P(page, "__potato.store.history.items.length")
    tl = P(page, "(() => { const l = %s.layers.find(l => l.id === __potato.state.project.sel), m = __potato.state.project.media.find(m => m.id === l.mediaId); return [l.x, l.y, m.w * l.scale, m.h * l.scale, l.text.size]; })()" % AC)
    page.mouse.move(*S(tl[0] + tl[2], tl[1] + tl[3])); page.mouse.down(); page.mouse.move(*S(tl[0] + tl[2] * 1.5, tl[1] + tl[3] * 1.5), steps=4); page.mouse.up(); page.keyboard.press('Control+z')
    page.wait_for_function("__potato.store.history.items.length === %d && __potato.store.history.items[__potato.store.history.at].label === '글자 넣기'" % (n0 + 1))
    assert P(page, AC + ".layers.find(l => l.text).text.size") == tl[4] and names()[-1] == '글자'
    # 글자 레이어를 더 큰 그림판에 넣으면 그 크기로 다시 구워 또렷해요 (기록은 하나)
    P(page, "(() => { const c = %s.find(c => c.name === '다'); c.w = 800; c.h = 600; __potato.store.commit('크게'); })()" % CV)
    P(page, "__potato.image.pickLayer(%s.layers.find(l => l.text).id)" % AC); n1 = P(page, "__potato.store.history.items.length"); P(page, "__potato.run('layer.toAll')"); page.wait_for_function("__potato.store.history.items.length === %d" % (n1 + 1))
    big = P(page, "(() => { const l = %s.find(c => c.name === '다').layers.find(l => l.text); return [l.text.size, l.scale]; })()" % CV)
    assert big[0] == tl[4] * 2 and abs(big[1] - 1) < 0.01, (big, tl)
    # 자르기: 처음(그림판 전체)에는 안쪽을 끌어도 새로 골라요. 전체 그대로 '모두 자르기'는 기록을 남기지 않아요
    key('c'); n2 = P(page, "__potato.store.history.items.length"); page.click('.optbar button:has-text("모두 자르기")'); page.wait_for_timeout(150)
    assert P(page, "__potato.store.history.items.length") == n2 and page.locator('.toast >> text=지금은 그림판 전체예요').count() >= 1
    drag((100, 80), (300, 230)); page.wait_for_timeout(80)
    assert page.locator('.optbar input[aria-label="자를 가로"]').input_value() == '200' and page.locator('.optbar input[aria-label="자를 세로"]').input_value() == '150'
    key('Escape'); assert P(page, "__potato.image.view.tool") == 'move'
    # 글자 레이어 속성 탭에 'null' 같은 빈 글이 찍히지 않아요
    P(page, "__potato.image.pickLayer(%s.layers.find(l => l.text).id)" % AC); page.click('.zone-tab[data-panel="props"]'); page.wait_for_selector('.zone-body h3.sec >> text=글자')
    assert 'null' not in page.locator('.zone-body:has(button:has-text("그 자리에서 고치기"))').inner_text()
    page.click('.zone-tab[data-panel="layers"]')
    # 레이어 줄을 끄는 사이에 목록이 다시 그려져도(저장 알림 등) 놓으면 순서가 바뀌어요
    nm = names(); rows = page.locator('.layer-list .layer'); ra = rows.nth(0).bounding_box(); rb = rows.nth(len(nm) - 1).bounding_box()
    page.mouse.move(ra['x'] + 90, ra['y'] + 19); page.mouse.down(); page.mouse.move(ra['x'] + 95, ra['y'] + 15, steps=2); page.mouse.move(rb['x'] + 90, rb['y'] + 10, steps=4)
    P(page, "__potato.emit()"); page.wait_for_timeout(100); page.mouse.move(rb['x'] + 90, rb['y'] + 6, steps=4); page.mouse.up(); waitLabel('레이어 순서 바꾸기')
    assert names() == [nm[0], nm[2], nm[1]], (nm, names())   # 맨 위 줄을 맨 아래 줄의 위쪽 절반에 놓으면 바탕 그림 바로 위로
    key('Control+z'); assert names() == nm
    # 화살표로 옮긴 바로 뒤에 다른 일을 하면 옮긴 것도 그 기록에 같이 들어가요 (빈 '레이어 옮기기' 기록이 따로 생기지 않게)
    P(page, "__potato.image.pickLayer(%s.layers[0].id)" % AC); page.locator('.viewport').focus(); page.keyboard.press('ArrowRight'); P(page, "__potato.run('layer.flipX')")
    page.wait_for_timeout(600); assert labels()[-1] == '좌우로 뒤집기' and P(page, AC + ".layers[0].x") == 1, labels()[-3:]
    key('Control+z'); assert P(page, AC + ".layers[0].x") == 0 and not P(page, AC + ".layers[0].flipX")
    # 다시 하기는 되돌린 차례의 거꾸로: 붓 → 고르기 → 고르기 되돌림 → 붓 되돌림 → 다시 하기는 붓이 먼저, 그다음 고른 곳
    tab('나'); key('p'); stroke((20, 20), (120, 30)); key('m'); drag((150, 100), (250, 180)); assert near(P(page, BOUNDS), [150, 100, 100, 80], 2)
    key('Control+z'); assert P(page, BOUNDS) is None
    key('Control+z'); assert P(page, FLAT + "(70, 25)")[2] > 200   # 파란 그림: 붓 자리가 다시 파래요
    key('Control+Shift+z'); assert P(page, FLAT + "(70, 25)")[2] < 40 and P(page, BOUNDS) is None
    key('Control+Shift+z'); assert near(P(page, BOUNDS), [150, 100, 100, 80], 2)
    key('Escape')
    # 다른 탭 일 너머로 이 그림판만 되돌린 뒤 새로 한 일을 되돌리고 다시 하면 그 새 일이 살아나요 (앞서 되돌린 붓이 대신 살아나며 새 일을 지우지 않게)
    key('p'); stroke((20, 120), (120, 130)); tab('다'); stroke((5, 5), (30, 10)); tab('나')
    key('Control+z'); assert label() == '되돌리기 · 붓' and P(page, FLAT + "(70, 125)")[2] > 200
    P(page, "__potato.image.pickLayer(%s.layers[0].id)" % AC); n4 = len(names()); P(page, "__potato.run('layer.dup')"); assert len(names()) == n4 + 1; key('Control+z'); assert len(names()) == n4
    key('Control+Shift+z'); assert len(names()) == n4 + 1 and P(page, FLAT + "(70, 125)")[2] > 200, (names(), labels()[-4:])
    # 여러 그림판을 함께 바꾼 일 뒤에 고르기: 고르기·그 일을 되돌리고 다시 하기 두 번이면 고른 곳까지 돌아와요 ('다시 하기 · …' 기록이 고른 곳 다시 하기를 막지 않게)
    P(page, "(() => { const cs = %s; for (const n of ['나', '다']) cs.find(c => c.name === n).layers[0].x += 3; __potato.store.commit('둘 다 옮기기'); })()" % CV)
    P(page, "__potato.sel.selRect('new', 30, 30, 60, 40)"); x0 = P(page, AC + ".layers[0].x")
    key('Control+z'); assert P(page, BOUNDS) is None
    key('Control+z'); assert P(page, AC + ".layers[0].x") == x0 - 3 and label() == '되돌리기 · 둘 다 옮기기'
    key('Control+Shift+z'); assert P(page, AC + ".layers[0].x") == x0
    key('Control+Shift+z'); assert near(P(page, BOUNDS), [30, 30, 60, 40], 1); key('Escape')
    # 잠긴 레이어가 있으면 '보이는 레이어 모두 합치기'도 하지 않아요
    P(page, "(() => { %s.layers[0].locked = true; __potato.store.commit('잠그기'); })()" % AC); n3 = P(page, "__potato.store.history.items.length")
    P(page, "__potato.run('layer.mergeVisible')"); page.wait_for_selector('.toast >> text=잠긴 레이어는 합칠 수 없어요'); assert P(page, "__potato.store.history.items.length") == n3
    # 보고 있던 탭을 지우면 그 자리의 다음 그림판이 보여요 (맨 앞으로 튀지 않게)
    tab('나'); page.click('.doc-tab.on .icon-btn'); page.click('.dlg-foot >> text=지우기'); page.wait_for_function(CV + ".length === 2")
    assert P(page, AC + ".name") == '다', P(page, AC + ".name")
    shot(page, '90-review')
    assert not errs, errs

    # ======== 4부 (검수 2): 그림판을 연 것은 정말 마지막 일일 때만 되돌리기, 다른 탭에서 일해도 이 그림판의 다시 하기는 그대로,
    # 자르기를 되돌리면 화면에 다시 맞추기, 글자 일부를 지우면 그림으로 ========
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files([A, B]); page.wait_for_function("__potato.state.project.canvases.length === 2"); page.wait_for_timeout(300)
    box = page.locator('.viewport').bounding_box(); ncv = lambda: P(page, CV + ".length")
    P(page, "__potato.settings.set('paint', { color: '#000000', size: 16, alpha: 100 })"); page.locator('.viewport').focus()
    # 고른 곳을 되돌린 뒤 Ctrl+Z를 더 눌러도 함께 연 그림판들이 닫히지 않아요 (8.x처럼 '더 되돌릴 게 없어요')
    key('m'); drag((50, 50), (150, 120)); assert P(page, BOUNDS); key('Control+z'); assert P(page, BOUNDS) is None
    key('Control+z'); assert ncv() == 2; page.wait_for_selector('.toast >> text=이 그림판에서는 더 되돌릴 게 없어요')
    # 붓질을 모두 되돌린 뒤에도 마찬가지예요. 다시 하기로 붓질은 돌아와요
    key('p'); stroke((40, 40), (200, 50)); key('Control+z'); assert P(page, FLAT + "(120, 45)")[0] > 200
    key('Control+z'); assert ncv() == 2
    key('Control+Shift+z'); assert P(page, FLAT + "(120, 45)")[0] < 40
    # 이 그림판에서 되돌린 뒤 다른 탭에서 일해도, 돌아와서 다시 하기로 살아나요 (그림마다 따로, 8.x처럼)
    key('Control+z'); assert P(page, FLAT + "(120, 45)")[0] > 200
    tab('나'); stroke((20, 20), (120, 30)); tab('가')
    key('Control+Shift+z'); assert P(page, FLAT + "(120, 45)")[0] < 40, labels()[-4:]
    tab('나'); assert P(page, FLAT + "(70, 25)")[2] < 40   # 나의 붓질도 그대로
    key('Control+z'); assert P(page, FLAT + "(70, 25)")[2] > 200; tab('가'); assert P(page, FLAT + "(120, 45)")[0] < 40
    # 그림을 넣는 중(아직 기록 전)에 탭을 넘겨도 넣던 그림이 보관함에서 사라지지 않아요 (되돌린 일을 살려 두려고 기록째 옮기다 잃지 않게)
    stroke((40, 280), (200, 285)); key('Control+z')
    P(page, "(async () => { const t = document.createElement('canvas'); t.width = t.height = 8; const b = await new Promise(r => t.toBlob(r)); await __potato.store.addMedia(new File([b], '넣는 중.png', { type: 'image/png' })); })()")
    tab('나'); assert '넣는 중.png' in P(page, "__potato.state.project.media.map(m => m.name)"); P(page, "__potato.store.commit('그림 넣기')"); tab('가')
    # 그림을 여는 사이에 누른 Ctrl+Z는 다 연 뒤에 해요: 방금 연 그림판들이 닫히고, 남은 레이어의 그림은 모두 보관함에 있어요
    n5 = ncv()
    with page.expect_file_chooser() as fc: page.keyboard.press('Control+o')
    fc.value.set_files([C2, D4, A]); page.keyboard.press('Control+z'); page.wait_for_timeout(1500)
    assert ncv() == n5 and P(page, "__potato.state.project.canvases.every(c => c.layers.every(l => __potato.state.project.media.some(m => m.id === l.mediaId)))"), (ncv(), labels()[-3:])
    # 지운 탭을 Ctrl+Z로 살린 뒤 그 탭에서 다른 탭 일 너머의 붓질을 되돌려도 탭이 다시 사라지지 않아요
    tab('나'); stroke((20, 150), (120, 160)); tab('가'); stroke((40, 250), (200, 260)); tab('나')
    page.click('.doc-tab.on .icon-btn'); page.click('.dlg-foot >> text=지우기'); page.wait_for_function(CV + ".length === 1")
    key('Control+z'); assert ncv() == 2 and P(page, AC + ".name") == '나'
    key('Control+z'); assert ncv() == 2 and P(page, AC + ".name") == '나' and P(page, FLAT + "(70, 155)")[2] > 200, (ncv(), labels()[-3:])
    key('Control+Shift+z'); assert P(page, FLAT + "(70, 155)")[2] < 40; tab('가')
    # 자르기를 되돌리면 그림판이 화면에 다시 맞춰져요 (확대된 채로 남아 그림이 화면 밖으로 나가지 않게)
    key('c'); drag((20, 20), (80, 60)); key('Enter'); assert P(page, AC + ".w") == 60
    key('Control+z'); assert P(page, AC + ".w") == 400
    vw = P(page, "(() => { const v = __potato.image.view, r = document.querySelector('.viewport').getBoundingClientRect(); return [v.ox, v.oy, 400 * v.zoom, 300 * v.zoom, r.width, r.height]; })()")
    assert vw[0] >= 0 and vw[1] >= 0 and vw[0] + vw[2] <= vw[4] + 1 and vw[1] + vw[3] <= vw[5] + 1, vw
    key('Escape')
    # 글자 레이어의 일부를 고른 곳 지우기로 지우면 그림이 돼요 (글자를 고쳐 다시 구우면 지운 곳이 되살아나던 것). Ctrl+Z로 다시 글자로
    key('t'); page.mouse.click(*S(200, 150)); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('가나다'); page.keyboard.press('Escape'); waitLabel('글자 넣기')
    tid = P(page, AC + ".layers.at(-1).id"); P(page, "__potato.image.pickLayer('%s')" % tid)
    key('m'); drag((150, 100), (200, 200)); P(page, "__potato.image.pickLayer('%s')" % tid); key('Delete'); waitLabel('고른 곳 지우기')
    assert not P(page, AC + ".layers.at(-1).text"); page.wait_for_selector('.toast >> text=글자의 일부를 지워서 이제 그림이 됐어요')
    key('Control+z'); assert P(page, AC + ".layers.at(-1).text.text") == '가나다'; key('Escape')
    # 다른 작업실의 보관함에서 '이미지 작업실에서 열기'(이미지 작업실에서는 '새 그림판으로 열기')를 누르면 이미지 작업실로 가서 연 그림판을 보여요 (보이지 않는 곳에 열리지 않게)
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(300)
    page.click('.media >> text=나.png', button='right'); page.click('.menu-item >> text=이미지 작업실에서 열기')
    page.wait_for_function(CV + ".length === 3"); assert P(page, "__potato.settings.get('room')") == 'image' and P(page, AC + ".name") == '나'
    # 전체 보정(아무것도 안 골랐을 때의 보정 프리셋)을 넣은 작업도 다시 열면 그대로 켜져요 (화면이 자리 잡기 전에 그리다 오류로 프로그램이 안 켜지던 것)
    P(page, "__potato.image.pickLayer(null)"); P(page, "__potato.run('layer.adjLooks')"); page.click('.menu-item >> text=따뜻하게'); assert P(page, AC + ".adj.temp") == 30
    page.wait_for_function("__potato.state.saved", timeout=10000); page.wait_for_timeout(300); page.reload()
    page.wait_for_function("window.__potato && __potato.image && __potato.state.project.canvases.length === 3", timeout=20000); page.wait_for_timeout(500)
    assert P(page, AC + ".adj.temp") == 30 and P(page, "__potato.image.view.zoom") > 0.1, P(page, "__potato.image.view.zoom")
    assert not errs, errs
    br.close()
print('통과')
