# 이미지 작업실 시험 3 (그림판 만화): 그림 한 장 위에 말풍선·효과음·도형·카메라 틀을 얹고 나중에 고치기 (IMG-5)
# 말풍선 넣기(Ctrl+B·메뉴·우클릭)와 그 자리에서 대사 고치기, 속성 칸(종류·모양·꼬리), 꼬리 끌기, 옮기기·키우기·돌리기, 되돌리기,
# 도형(메뉴·도형 도구)·색 화면·집중선, 카메라 틀(CCTV 등)과 틀 글, 효과음(글자·효과음 탭·끌어 놓기·모양 바꾸기), 뒤집기,
# 그림 크기 바꾸기, 지우면 그림으로, 복사·붙여넣기, AI 대상, 내보낸 그림, 다시 열기, 컷 페이지로 열기.
# 둘째 묶음: 수평 맞추기(자르기 줄·메뉴·선 긋기·기울기 막대·빈 모서리·되돌리기·다시 열기), 글자를 고쳐도 가림막 자리 그대로, 다른 탭만 바꾸는 일 뒤의 다시 하기,
# 큰 그림판의 아주 작은 고른 곳, 레이어 묶기(Ctrl+G·접기·묶음째 고르기·옮기기·숨기기·잠그기·묶음 불투명도·위아래·끌어 넣기·복제·복사·합치기·풀기·지우기·다시 열기),
# 레이어를 끄는 동안 그림판만 그리기(패널은 놓을 때, 그려 둔 레이어로 그린 화면 = 그냥 그린 화면).
# 셋째 묶음: 고급 보정 — 색깔별(HSL 8색)·레벨(히스토그램)·채널 곡선·필름 알갱이·색 바램·분할 톤·또렷하게·.cube 필터 파일·다른 그림 색에 맞추기,
# 끄는 한 번 = 기록 하나, 원본 보기, 프리셋·복사·붙여넣기, 전체 보정, 다시 열기, 2048 그림에서 다시 그리는 시간  (python3 -I tests/image3.py)
import base64, json, math, os, struct, sys, tempfile, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


tmp = tempfile.mkdtemp(); A = os.path.join(tmp, '장면.png')
open(A, 'wb').write(png_bytes(800, 600, lambda x, y: (40, 70, 140, 255) if y < 300 else (90, 40, 40, 255)))
T5 = math.tan(math.radians(5)); SEA = os.path.join(tmp, '기운 바다.png')   # 5도 기운 수평선
open(SEA, 'wb').write(png_bytes(600, 400, lambda x, y: (60, 120, 220, 255) if y < 200 + (x - 300) * T5 else (20, 40, 60, 255)))
RED = os.path.join(tmp, '빨강.png'); GRN = os.path.join(tmp, '초록.png'); WIDE = os.path.join(tmp, '흰 바탕.png')
open(RED, 'wb').write(png_bytes(120, 120, lambda x, y: (255, 0, 0, 255))); open(GRN, 'wb').write(png_bytes(120, 120, lambda x, y: (0, 160, 0, 255)))
open(WIDE, 'wb').write(png_bytes(600, 300, lambda x, y: (255, 255, 255, 255)))
# 고급 보정용: 위쪽 절반은 색상환(가로 = 색, 0~359도), 아래쪽 절반은 검정→흰색 회색 띠
def hue(x):
    h = x / 60.0; c = lambda n: round(255 * max(0, min(1, abs((h + n) % 6 - 3) - 1))); return (c(0), c(4), c(2), 255)
BAND = os.path.join(tmp, '색띠.png'); open(BAND, 'wb').write(png_bytes(360, 120, lambda x, y: hue(x) if y < 60 else (round(x * 255 / 359),) * 3 + (255,)))
BLUE = os.path.join(tmp, '파랑 판.png'); open(BLUE, 'wb').write(png_bytes(96, 96, lambda x, y: (40, 70 + x // 8, 200, 255)))
SWAP = os.path.join(tmp, '빨강파랑.cube'); open(SWAP, 'w').write('# 빨강과 파랑을 바꿔요\nLUT_3D_SIZE 2\n' + ''.join('%d %d %d\n' % (b, g, r) for b in (0, 1) for g in (0, 1) for r in (0, 1)))
ONED = os.path.join(tmp, '한줄.cube'); open(ONED, 'w').write('LUT_1D_SIZE 2\n0 0 0\n1 1 1\n')
BADC = os.path.join(tmp, '망가진.cube'); open(BADC, 'w').write('LUT_3D_SIZE 4\n0 0 0\n')
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
LAST = "(__potato.store.history.items.at(-1).s || 0)"
TOP = AC + ".layers.at(-1)"
E = "__potato.image.els"
FLAT = "(async (x, y) => { const f = await __potato.image.flatten(%s); return [...f.getContext('2d').getImageData(x, y, 1, 1).data]; })" % AC
# 요소 자리 → 그림판 자리 (말풍선 몸통 가운데·꼬리 끝)
MID = "(() => { const l = %s; return %s.elToCanvas(l, { x: l.el.x + l.el.w / 2, y: l.el.y + l.el.h / 2 }); })()"
TAIL = "(() => { const l = %s; return %s.tailAt(l); })()"
near = lambda a, b, tol: abs(a['x'] - b['x']) <= tol and abs(a['y'] - b['y']) <= tol

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True); page = ctx.new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(A); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(300)
    box = page.locator('.viewport').bounding_box()

    def S(x, y):
        v = P(page, "(() => { const v = __potato.image.view; return [v.zoom, v.ox, v.oy]; })()"); return box['x'] + v[1] + x * v[0], box['y'] + v[2] + y * v[0]

    def rec(fn):   # 일을 하고 새 기록이 남을 때까지 기다려요
        s0 = P(page, LAST); fn(); page.wait_for_function(LAST + " > %d" % s0, timeout=15000); page.wait_for_timeout(60)

    def drag(a, b, steps=6, mods=()):
        for m in mods: page.keyboard.down(m)
        page.mouse.move(*S(*a)); page.mouse.down(); page.mouse.move(*S(*b), steps=steps); page.mouse.up()
        for m in mods: page.keyboard.up(m)

    key = lambda k: (page.keyboard.press(k), page.wait_for_timeout(120))
    INS = lambda k: (page.click('.optbar .insert-btn'), page.click('.menu-item >> text=%s…' % k))   # 새 화면: 옮기기 도구 줄의 '+ 넣기' 하나로
    label = lambda: P(page, "__potato.store.history.items[__potato.store.history.at].label")
    labels = lambda n: P(page, "__potato.store.history.items.slice(-%d).map(i => i.label)" % n)
    names = lambda: P(page, AC + ".layers.map(l => l.name)")
    isel = lambda js='': P(page, "%s.isEl(%s)" % (E, js or TOP))
    pt = lambda js: P(page, js)

    # ---- 말풍선 넣기 (Ctrl+B): 보이는 곳 가운데에 넣고 곧바로 대사를 적어요. 글자에 맞춰 크기가 맞춰지고 레이어 이름이 대사가 돼요 ----
    page.locator('.viewport').focus(); key('Control+b'); page.wait_for_selector('textarea.cut-edit')
    assert len(names()) == 2 and isel() and P(page, TOP + ".el.type") == 'bubble' and P(page, TOP + ".el.auto") is True
    w0 = P(page, TOP + ".el.w"); page.keyboard.type('안녕하세요, 오늘은\n여기까지예요'); page.wait_for_timeout(150)
    assert P(page, "__potato.image.view.live && __potato.image.view.live.el.w") > w0   # 적는 동안 말풍선이 글자에 맞춰 커져요 (화면에 바로)
    rec(lambda: key('Control+Enter'))
    assert P(page, TOP + ".el.text") == '안녕하세요, 오늘은\n여기까지예요' and names()[-1] == '안녕하세요, 오늘은' and labels(2) == ['말풍선 넣기', '대사 고치기'], (names(), labels(2))
    assert P(page, TOP + ".elm === " + TOP + ".mediaId") and P(page, "__potato.image.view.live") is None
    assert page.locator('.layer.on svg').count() >= 1   # 레이어 목록에 말풍선 표시
    bid = P(page, TOP + ".id"); m0 = P(page, MID % (TOP, E))
    # 그 자리 (내보낸 그림에도): 몸통 안쪽은 바탕색(흰색), 밖은 그림
    inside = (round(m0['x'] - P(page, TOP + ".el.w") * 0.36), round(m0['y']))
    px = P(page, FLAT + "(%d, %d)" % inside); assert px[0] > 235 and px[1] > 235 and px[2] > 235, px
    shot(page, '01-bubble')

    # ---- 두 번 누르기·Enter로 그 자리에서 고치기 (빈 대사를 지우지 않아요). 바깥을 눌러 끝내요 ----
    page.mouse.dblclick(*S(m0['x'], m0['y'])); page.wait_for_selector('textarea.cut-edit'); page.keyboard.press('Control+a'); page.keyboard.type('고친 대사')
    rec(lambda: page.mouse.click(*S(30, 30)))
    assert P(page, TOP + ".el.text") == '고친 대사' and label() == '대사 고치기' and names()[-1] == '고친 대사'
    P(page, "__potato.image.pickLayer('%s')" % bid); page.locator('.viewport').focus(); key('Enter'); page.wait_for_selector('textarea.cut-edit'); key('Escape')
    page.wait_for_selector('textarea.cut-edit', state='detached'); assert label() == '대사 고치기'   # 안 바꾸면 기록하지 않아요

    # ---- 속성 칸: 종류 견본·모양·선 굵기를 바꾸면 다시 구워요 (몸통 가운데는 그대로). 고친 설정은 다음 말풍선에도 ----
    page.click('.zone-tab[data-panel="props"]'); page.wait_for_selector('.bub-pre[aria-label="외침 말풍선"]')
    mid0 = P(page, TOP + ".mediaId"); rec(lambda: page.click('.bub-pre[aria-label="외침 말풍선"]'))
    assert P(page, TOP + ".el.shape") == 'shout' and P(page, TOP + ".mediaId") != mid0 and label() == '말풍선 종류' and near(P(page, MID % (TOP, E)), m0, 1)
    rec(lambda: page.select_option('select[aria-label="모양"]', 'cloud')); assert P(page, TOP + ".el.shape") == 'cloud' and label() == '모양'
    rec(lambda: (page.fill('input[aria-label="굵기"]', '6'), page.keyboard.press('Tab'))); assert P(page, TOP + ".el.bw") == 6
    rec(lambda: page.select_option('select[aria-label="종류"]', 'dots')); assert P(page, TOP + ".el.tailKind") == 'dots'
    assert P(page, "__potato.settings.get('cutLast').bubble.shape") == 'cloud'
    assert near(P(page, MID % (TOP, E)), m0, 1), (P(page, MID % (TOP, E)), m0)
    shot(page, '02-props')

    # ---- 꼬리 끌기: 노란 점을 끌면 꼬리 끝이 마우스를 따라가고 몸통은 제자리 ----
    key('v')
    t0 = P(page, TAIL % (TOP, E)); want = {'x': t0['x'] + 160, 'y': t0['y'] + 40}
    rec(lambda: drag((t0['x'], t0['y']), (want['x'], want['y'])))
    assert label() == '말풍선 꼬리' and near(P(page, TAIL % (TOP, E)), want, 1.5) and near(P(page, MID % (TOP, E)), m0, 1), (P(page, TAIL % (TOP, E)), want)
    key('Control+z'); assert near(P(page, TAIL % (TOP, E)), t0, 1.5)
    key('Control+Shift+z'); assert near(P(page, TAIL % (TOP, E)), want, 1.5)

    # ---- 옮기기·모서리로 키우기·돌리기: 키운 만큼 글자 크기와 선 굵기도 커져서 또렷하게 다시 구워요 ----
    rec(lambda: drag((m0['x'], m0['y']), (m0['x'] - 60, m0['y'] - 30), mods=('Alt',)))   # Alt: 안내선에 달라붙지 않게
    assert label() == '레이어 옮기기' and near(P(page, MID % (TOP, E)), {'x': m0['x'] - 60, 'y': m0['y'] - 30}, 1.5), (label(), P(page, MID % (TOP, E)), m0)
    size0, bw0 = P(page, TOP + ".el.size"), P(page, TOP + ".el.bw")
    b = P(page, "(() => { const l = %s, m = __potato.state.project.media.find(m => m.id === l.mediaId); return [l.x, l.y, m.w * l.scale, m.h * l.scale]; })()" % TOP)
    cx, cy = b[0] + b[2] / 2, b[1] + b[3] / 2
    rec(lambda: drag((b[0], b[1]), (cx - b[2], cy - b[3])))   # 왼쪽 위 모서리를 두 배 거리로 (꼬리 끝과 먼 쪽)
    k = P(page, TOP + ".el.size") / size0
    assert label() == '크기 바꾸기' and 1.8 < k < 2.2 and abs(P(page, TOP + ".el.bw") / bw0 - k) < 0.15 and abs(P(page, "%s.elScale(%s)" % (E, TOP)) - 1) < 1e-6, (k, P(page, TOP + ".el.bw"))
    mw = P(page, "(() => { const l = %s; return __potato.state.project.media.find(m => m.id === l.mediaId).w; })()" % TOP); assert abs(mw - b[2] * k) < b[2] * 0.25, (mw, b[2])   # 큰 그림으로 다시 구웠어요
    z = P(page, "__potato.image.view.zoom"); b = P(page, "(() => { const l = %s, m = __potato.state.project.media.find(m => m.id === l.mediaId); return [l.x, l.y, m.w * l.scale, m.h * l.scale]; })()" % TOP)
    rec(lambda: drag((b[0] + b[2] / 2, b[1] - 22 / z), (b[0] + b[2] + 300, b[1] + b[3] / 2)))
    assert label() == '돌리기' and abs(P(page, TOP + ".rot") - 90) < 1, P(page, TOP + ".rot")
    t1 = P(page, TAIL % (TOP, E)); want = {'x': t1['x'] - 40, 'y': t1['y'] + 90}
    rec(lambda: drag((t1['x'], t1['y']), (want['x'], want['y']))); assert near(P(page, TAIL % (TOP, E)), want, 1.5)   # 돌린 말풍선도 꼬리가 마우스를 따라가요
    shot(page, '03-rotate')
    for _ in range(3): key('Control+z')
    assert abs(P(page, TOP + ".el.size") - size0) < 0.01 and not P(page, TOP + ".rot")
    key('Control+Shift+z'); assert P(page, TOP + ".el.size") > size0 * 1.8
    key('Control+Shift+z'); key('Control+Shift+z'); assert abs(P(page, TOP + ".rot") - 90) < 1

    # ---- 뒤집기: 말풍선은 대사를 그대로 두고 꼬리만 반대쪽으로 ----
    DX = "(%s.el.tx - %s.el.x - %s.el.w / 2)" % (TOP, TOP, TOP); dx = P(page, DX); c1 = P(page, MID % (TOP, E))
    rec(lambda: P(page, "__potato.run('layer.flipX')")); assert abs(P(page, DX) + dx) < 0.01 and not P(page, TOP + ".flipX") and label() == '꼬리 좌우로 뒤집기' and near(P(page, MID % (TOP, E)), c1, 1)
    key('Control+z'); assert abs(P(page, DX) - dx) < 0.01
    # 크게 본 화면(확대)에서도 꼬리 점이 마우스를 따라가요
    t2 = P(page, TAIL % (TOP, E)); sx, sy = S(t2['x'], t2['y']); P(page, "__potato.image.zoomAt(1.8, %f, %f)" % (sx - box['x'], sy - box['y'])); page.wait_for_timeout(150)   # 꼬리 끝을 두고 확대
    want = {'x': t2['x'] + 25, 'y': t2['y'] - 15}
    rec(lambda: drag((t2['x'], t2['y']), (want['x'], want['y']))); assert near(P(page, TAIL % (TOP, E)), want, 1) and label() == '말풍선 꼬리'
    key('Control+z'); P(page, "__potato.run('view.fit')"); page.wait_for_timeout(150)

    # ---- 말풍선 메뉴(위쪽 줄): 종류를 골라 넣어요. 우클릭 '여기에 말풍선 넣기'는 누른 자리에 ----
    INS('말풍선'); page.click('.menu-item >> text=해설'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('그날 밤')
    rec(lambda: page.keyboard.press('Control+Enter')); assert P(page, TOP + ".el.shape") == 'box' and P(page, TOP + ".el.tail") is False
    page.mouse.click(*S(150, 450), button='right'); page.click('.menu-item >> text=여기에 말풍선 넣기'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('여기')
    rec(lambda: page.keyboard.press('Control+Enter')); assert near(P(page, MID % (TOP, E)), {'x': 150, 'y': 450}, 3) and P(page, TOP + ".el.shape") == 'cloud'   # 마지막에 쓴 모양으로
    page.mouse.click(*S(600, 120), button='right'); page.click('.menu-item >> text=여기에 글자 넣기'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('글자')
    rec(lambda: page.keyboard.press('Control+Enter')); assert P(page, TOP + ".text.text") == '글자'

    # ---- 도형: 메뉴로 별·하트·폭발, 칠 색 바꾸기. 도형 도구(U)로 끌면 도형 레이어 (나중에 고쳐요) ----
    n = len(names())
    for kind, nm in [('star', '별'), ('heart', '하트'), ('burst', '폭발')]:
        INS('도형'); rec(lambda: page.click('.menu-item >> text=' + nm)); assert P(page, TOP + ".el.kind") == kind and names()[-1] == nm and label() == '도형 넣기'
    assert len(names()) == n + 3
    page.click('.zone-tab[data-panel="props"]'); page.wait_for_selector('input[aria-label="칠 색"]')
    rec(lambda: P(page, "(() => { const i = document.querySelector('input[aria-label=\"칠 색\"]'); i.value = '#ff0000'; i.dispatchEvent(new Event('change')); })()"))
    assert P(page, TOP + ".el.fill") == '#ff0000' and label() == '칠 색'
    c = P(page, MID % (TOP, E)); assert P(page, FLAT + "(%d, %d)" % (round(c['x']), round(c['y'])))[:3] == [255, 0, 0]
    rec(lambda: page.select_option('select[aria-label="모양"]', 'round')); assert P(page, TOP + ".el.kind") == 'round' and names()[-1] == '둥근 네모'   # 이름도 따라가요
    P(page, "__potato.settings.set('paint', { ...(__potato.settings.get('paint') || {}), shape: 'heart', color: '#00ff00', size: 6, alpha: 80, fill: true })"); key('u')
    assert page.locator('.optbar select[aria-label="도형 모양"] option[value="star"]').count() == 1
    rec(lambda: drag((500, 380), (660, 520)))
    e = P(page, TOP + ".el"); assert e['type'] == 'shape' and e['kind'] == 'heart' and e['fill'] == '#00ff00' and abs(P(page, TOP + ".opacity") - 0.8) < 1e-6 and label() == '도형 넣기', e
    hm = P(page, MID % (TOP, E)); assert abs(hm['x'] - 580) < 2 and abs(hm['y'] - 450) < 2, hm
    P(page, "__potato.settings.set('paint', { ...__potato.settings.get('paint'), shape: 'rect', shapeEl: false })"); n = len(names())
    rec(lambda: drag((20, 320), (80, 360))); assert names()[-1] == '그리기' and len(names()) == n + 1   # 끄면 예전처럼 그리기 레이어에
    key('Control+z'); P(page, "__potato.settings.set('paint', { ...__potato.settings.get('paint'), shapeEl: true })"); key('v')
    INS('도형'); rec(lambda: page.click('.menu-item >> text=색 화면'))
    assert P(page, TOP + ".el.screen") is True and abs(P(page, TOP + ".opacity") - 0.5) < 1e-6 and P(page, TOP + ".x") == 0 and P(page, "%s.mediaId" % TOP)
    page.mouse.click(*S(400, 100)); page.wait_for_timeout(100)   # 반만 비치는 색 화면은 눌러도 밑의 것이 골라져요
    assert P(page, "__potato.state.project.sel") != P(page, TOP + ".id")
    key('Control+z'); key('Escape')

    # ---- 카메라 틀: CCTV·녹화 중·영화 띠·뷰파인더·비디오테이프를 그림판 전체에. 빈 곳을 누르면 밑의 그림이 골라져요 ----
    for kind, nm in [('rec', '녹화 중'), ('letterbox', '영화 띠'), ('viewfinder', '뷰파인더'), ('vhs', '비디오테이프'), ('cctv', 'CCTV')]:
        INS('카메라 틀'); rec(lambda: page.click('.menu-item >> text=' + nm)); assert P(page, TOP + ".el.kind") == kind and label() == '카메라 틀 넣기'
    assert P(page, "[%s.x, %s.y, %s.el.w, %s.el.h]" % (TOP, TOP, TOP, TOP)) == [0, 0, 800, 600]
    fid = P(page, TOP + ".id"); page.mouse.click(*S(400, 300)); assert P(page, "__potato.state.project.sel") != fid
    P(page, "__potato.image.pickLayer('%s')" % fid); page.locator('.viewport').focus(); key('Enter'); page.wait_for_selector('textarea.cut-edit[aria-label="틀 글 바로 고치기"]')
    page.keyboard.press('Control+a'); page.keyboard.type('CAM 07  2026-11-30'); rec(lambda: page.keyboard.press('Enter'))
    assert P(page, TOP + ".el.text") == 'CAM 07  2026-11-30' and label() == '틀 글 고치기'
    page.click('.zone-tab[data-panel="props"]'); rec(lambda: page.select_option('select[aria-label="틀"]', 'rec')); assert P(page, TOP + ".el.kind") == 'rec' and names()[-1] == '녹화 중'
    rec(lambda: (page.fill('input[aria-label="틀에 적힌 글"]', '00:01:02:03'), page.keyboard.press('Tab'))); assert P(page, TOP + ".el.text") == '00:01:02:03'
    shot(page, '04-frames')

    # ---- 효과음: 글자 효과음은 글자 레이어로, 효과음 탭의 그림 효과음은 이미지 작업실에서도 바로 놓여요 (모양 바꾸기·끌어 놓기) ----
    INS('효과음'); rec(lambda: page.click('.menu-item >> text=쾅! 충격')); assert P(page, TOP + ".text.text") == '쾅!' and label() == '글자 넣기'
    INS('효과음'); page.click('.menu-item >> text=그림 효과음 고르기'); page.wait_for_selector('.sfx-item')
    w0 = page.locator('.sfx-item').first.get_attribute('aria-label').replace('효과음 ', '')
    rec(lambda: page.locator('.sfx-item').first.click()); e = P(page, TOP + ".el")
    assert e['type'] == 'pic' and e['sv'] in ('ink', 'outline', 'white') and e.get('word') == w0 and names()[-1] == '효과음 ' + w0 and label() == '효과음 넣기', e
    page.click('.zone-tab[data-panel="props"]'); page.wait_for_selector('select[aria-label="효과음 모양"]')
    rec(lambda: page.select_option('select[aria-label="효과음 모양"]', 'outline')); assert P(page, TOP + ".el.sv") == 'outline' and label() == '효과음 모양'
    key('Control+z'); assert P(page, TOP + ".el.sv") == e['sv']
    page.click('.zone-tab[data-panel="sfx"]') if page.locator('.zone-tab[data-panel="sfx"]').count() else None
    n = len(names()); rec(lambda: page.drag_and_drop('.sfx-item >> nth=1', '.viewport', target_position={'x': S(200, 150)[0] - box['x'], 'y': S(200, 150)[1] - box['y']}))
    assert len(names()) == n + 1 and P(page, TOP + ".el.type") == 'pic' and near(P(page, MID % (TOP, E)), {'x': 200, 'y': 150}, 2)
    shot(page, '05-sfx')

    # ---- AI 대상: 아무것도 안 골랐으면 말풍선·도형·틀이 아니라 그림 ----
    P(page, "__potato.image.pickLayer(null)"); assert P(page, "__potato.image.picLayer().name") == '장면'
    P(page, "__potato.image.pickLayer('%s')" % bid); assert P(page, "__potato.image.picLayer().id") == bid   # 직접 고르면 그것

    # ---- 복사·붙여넣기·복제한 말풍선도 고쳐요. 고른 곳을 지우면 그림이 돼요 (되돌리면 다시 말풍선) ----
    SEL = AC + ".layers.find(l => l.id === __potato.state.project.sel)"
    P(page, "__potato.image.pickLayer('%s')" % bid); rec(lambda: P(page, "__potato.run('layer.dup')")); assert isel(SEL) and P(page, SEL + ".el.text") == '고친 대사' and P(page, SEL + ".id") != bid
    rec(lambda: P(page, "%s.reEl(%s.id, { text: '복제본' }, '대사 고치기')" % (E, SEL))); assert P(page, SEL + ".el.text") == '복제본' and P(page, "%s.layers.find(l => l.id === '%s').el.text" % (AC, bid)) == '고친 대사'
    P(page, "__potato.sel.selRect('new', 0, 0, 800, 600)"); rec(lambda: P(page, "__potato.run('sel.erase')")); assert not isel(SEL); key('Control+z'); assert isel(SEL); key('Control+d')
    P(page, "__potato.run('layer.copy')"); rec(lambda: P(page, "__potato.run('layer.paste')")); assert isel(SEL) and P(page, SEL + ".el.text") == '복제본'   # 붙여 넣은 것도 말풍선
    key('Control+z'); key('Control+z')

    # ---- 그림 크기 바꾸기(2배): 말풍선은 글자 크기까지 그 크기로 다시 구워요 ----
    sz = P(page, "%s.layers.find(l => l.id === '%s').el.size" % (AC, bid)); bm = P(page, "(() => { const l = %s.layers.find(l => l.id === '%s'); return %s.elToCanvas(l, { x: l.el.x + l.el.w / 2, y: l.el.y + l.el.h / 2 }); })()" % (AC, bid, E))
    rec(lambda: (P(page, "__potato.run('canvas.size')"), page.click('.dlg >> text=2배'), page.click('.dlg-foot >> text=바꾸기')))
    l2 = "%s.layers.find(l => l.id === '%s')" % (AC, bid)
    assert P(page, AC + ".w") == 1600 and abs(P(page, l2 + ".el.size") / sz - 2) < 0.05 and abs(P(page, "%s.elScale(%s)" % (E, l2)) - 1) < 1e-6
    assert near(P(page, "%s.elToCanvas(%s, { x: %s.el.x + %s.el.w / 2, y: %s.el.y + %s.el.h / 2 })" % (E, l2, l2, l2, l2, l2)), {'x': bm['x'] * 2, 'y': bm['y'] * 2}, 2)
    key('Control+z'); assert P(page, AC + ".w") == 800 and abs(P(page, l2 + ".el.size") - sz) < 0.01

    # ---- 내보낸 그림(원래 이름)에도 말풍선·틀이 들어가요 ----
    P(page, "__potato.image.pickLayer(null)")
    with page.expect_download() as dl: P(page, "__potato.run('file.export')")
    d = dl.value; assert d.suggested_filename == '장면.png', d.suggested_filename
    data = base64.b64encode(open(d.path(), 'rb').read()).decode()
    m1 = P(page, "(() => { const l = %s; return [%s.elToCanvas(l, { x: l.el.x + l.el.w / 2, y: l.el.y + l.el.h / 2 }), Math.min(l.el.w, l.el.h) * 0.3]; })()" % (l2, E))
    # 말풍선 몸통 가운데 둘레는 대부분 흰 바탕(그림에는 흰 곳이 없어요), 녹화 틀의 빨간 점(왼쪽 위)도 있어요
    got = P(page, "(async ([b, x, y, r]) => { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + b)).blob()), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d'); g.drawImage(bm, 0, 0); const d = g.getImageData(Math.round(x - r), Math.round(y - r), Math.round(r * 2), Math.round(r * 2)).data; let w = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) w++; return [bm.width, w / (d.length / 4), ...g.getImageData(42, 48, 1, 1).data]; })(%s)" % ('["%s", %f, %f, %f]' % (data, m1[0]['x'], m1[0]['y'], m1[1])))
    assert got[0] == 800 and got[1] > 0.12 and got[2] > 200 and got[3] < 90 and got[4] < 90, got

    # ---- 저장하고 다시 열어도 요소 레이어는 그대로 고쳐요 ----
    before = P(page, AC + ".layers.map(l => [l.name, !!l.el && l.el.type, %s.isEl(l)])" % E)
    page.wait_for_function("__potato.state.saved", timeout=10000); page.wait_for_timeout(300); page.reload()
    page.wait_for_function("window.__potato && __potato.image && __potato.image.els && __potato.state.project.canvases.length === 1", timeout=20000); page.wait_for_timeout(500)
    assert P(page, AC + ".layers.map(l => [l.name, !!l.el && l.el.type, %s.isEl(l)])" % E) == before
    P(page, "__potato.image.pickLayer('%s')" % bid); page.locator('.viewport').focus(); key('Enter'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.press('Control+a'); page.keyboard.type('다시 열어도')
    rec(lambda: page.keyboard.press('Control+Enter')); assert P(page, l2 + ".el.text") == '다시 열어도' and P(page, "%s.isEl(%s)" % (E, l2))
    shot(page, '06-reload')

    # ---- 컷 페이지로 열기: 그림은 꽉 찬 컷 하나, 말풍선·틀·글자는 컷 요소로 같은 자리에 ----
    bm = P(page, "(() => { const l = %s; return [%s.elToCanvas(l, { x: l.el.x + l.el.w / 2, y: l.el.y + l.el.h / 2 }), %s.tailAt(l)]; })()" % (l2, E, E))
    rec(lambda: P(page, "__potato.run('canvas.toCut')")); page.wait_for_function("__potato.settings.get('room') === 'cut'")
    pg = P(page, "__potato.state.project.pages.at(-1)"); els = pg['els']
    assert pg['w'] == 800 and pg['h'] == 600 and els[0]['type'] == 'panel' and els[0]['w'] == 800 and els[0]['bw'] == 0
    cb = [e for e in els if e['type'] == 'bubble' and e['text'] == '다시 열어도'][0]
    assert abs(cb['x'] + cb['w'] / 2 - bm[0]['x']) < 1 and abs(cb['y'] + cb['h'] / 2 - bm[0]['y']) < 1 and abs(cb['tx'] - bm[1]['x']) < 1 and abs(cb['rot'] - 90) < 1, (cb, bm)
    assert any(e['type'] == 'frame' and e['kind'] == 'rec' for e in els) and any(e['type'] == 'text' and e['text'] == '쾅!' for e in els) and any(e['type'] == 'pic' for e in els)
    shot(page, '07-cut')
    page.click('.cut-bar .insert-btn'); page.click('.menu-item >> text=도형·집중선·카메라 틀…'); assert page.locator('.menu-item >> text=CCTV (감시 카메라)').count() == 1; page.keyboard.press('Escape')   # 컷 작업실에도 CCTV 틀
    key('Control+z'); assert not P(page, "(__potato.state.project.pages || []).length")
    assert not errs, errs

    # ======== 둘째 묶음: 새 작업에서 ========
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True); page = ctx.new_page()
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(SEA); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(300)
    box = page.locator('.viewport').bounding_box()
    L0 = AC + ".layers[0]"
    bar = lambda: P(page, "[...document.querySelectorAll('.optbar button')].map(b => b.textContent)")
    angle = lambda: P(page, "(document.querySelector('.optbar input.num[aria-label=\"기울기 (도)\"]') || {}).value")
    horizon = "(async x => { const f = await __potato.image.flatten(%s), g = f.getContext('2d'); for (let y = 0; y < f.height; y++) if (g.getImageData(x, y, 1, 1).data[2] < 120) return y; return -1; })" % AC
    corners = "(async () => { const f = await __potato.image.flatten(%s), g = f.getContext('2d'); return [[1, 1], [f.width - 2, 1], [1, f.height - 2], [f.width - 2, f.height - 2]].map(([x, y]) => g.getImageData(x, y, 1, 1).data[3]); })()" % AC
    # 글자 하나: 수평 맞추기에도 그 자리·그 각도 그대로예요
    page.locator('.viewport').focus(); key('t'); page.mouse.click(*S(300, 60)); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('제목'); rec(lambda: key('Control+Enter'))
    txt0 = P(page, "[%s.x, %s.y, %s.rot]" % (TOP, TOP, TOP)); key('Escape')

    # ---- 수평 맞추기: 자르기 줄의 단추 → 수평선을 따라 그으면 그만큼 돌리고, 빈 모서리가 안 보이게 키워요 ----
    key('c'); assert '수평 맞추기' in bar(); page.click('.optbar >> text=수평 맞추기'); page.wait_for_timeout(120)
    assert P(page, "document.querySelector('.optbar .opt-name').textContent") == '수평 맞추기' and '다 했어요' in bar() and angle() == '0'
    a, b = (50, 200 + (50 - 300) * T5), (550, 200 + (550 - 300) * T5)
    rec(lambda: drag(a, b, steps=8))
    assert label() == '수평 맞추기' and abs(P(page, L0 + ".rot") - 355) < 0.15 and P(page, L0 + ".scale") > 1.05 and P(page, "[%s.w, %s.h]" % (AC, AC)) == [600, 400], (label(), P(page, L0))
    assert P(page, corners) == [255, 255, 255, 255]   # 빈 모서리가 없어요
    ys = [P(page, horizon + "(%d)" % x) for x in (60, 300, 540)]; assert max(ys) - min(ys) <= 2, ys   # 이제 수평
    assert P(page, "[%s.x, %s.y, %s.rot]" % (TOP, TOP, TOP)) == txt0 and angle() == '-5'   # 글자는 그대로, 기울기 칸에 -5
    # 빈 모서리: 그림판 잘라 내기 (화질 그대로) → 처음 모양에서 다시 계산해요 (겹겹이 키우거나 자르지 않아요)
    rec(lambda: page.select_option('.optbar select[aria-label="빈 모서리"]', 'crop'))
    w1, h1 = P(page, "[%s.w, %s.h]" % (AC, AC)); assert w1 < 560 and h1 < 380 and abs(w1 / h1 - 1.5) < 0.02 and P(page, L0 + ".scale") == 1 and label() == '수평 맞추기', (w1, h1)
    assert P(page, corners) == [255, 255, 255, 255]
    rec(lambda: (page.fill('.optbar input[aria-label="기울기 (도)"]', '-4'), page.keyboard.press('Enter'))); assert abs(P(page, L0 + ".rot") - 356) < 0.15 and P(page, AC + ".w") > w1
    page.locator('.viewport').focus(); key('Control+z'); assert P(page, AC + ".w") == w1; key('Control+z'); assert P(page, AC + ".w") == 600 and abs(P(page, L0 + ".rot") - 355) < 0.15
    key('Control+z'); assert not P(page, L0 + ".rot") and P(page, L0 + ".scale") == 1
    key('Control+Shift+z'); assert abs(P(page, L0 + ".rot") - 355) < 0.15 and angle() == '-5'   # 되돌렸다가 다시 해도 이어서 다듬어요
    rec(lambda: page.click('.optbar >> text=처음대로')); assert label() == '수평 되돌리기' and not P(page, L0 + ".rot") and P(page, L0 + ".scale") == 1
    # 막대를 끄는 동안은 화면만, 놓으면 기록
    page.select_option('.optbar select[aria-label="빈 모서리"]', 'grow'); r = page.locator('.optbar input.range[aria-label="기울기"]').bounding_box(); s0 = P(page, LAST)
    page.mouse.move(r['x'] + r['width'] / 2, r['y'] + r['height'] / 2); page.mouse.down(); page.mouse.move(r['x'] + r['width'] * 0.75, r['y'] + r['height'] / 2, steps=5)
    assert P(page, L0 + ".rot") > 3 and P(page, LAST) == s0
    rec(lambda: page.mouse.up()); assert label() == '수평 맞추기' and P(page, L0 + ".rot") > 3
    key('Control+z'); assert not P(page, L0 + ".rot")
    page.mouse.click(*S(300, 200), button='right'); assert page.locator('.menu-item >> text=수평 맞추기 끝내기').count() == 1; page.keyboard.press('Escape')
    page.click('.optbar >> text=다 했어요'); page.wait_for_timeout(100); assert P(page, "__potato.image.view.tool") == 'crop' and '자르기' in bar() and '다 했어요' not in bar()
    # 메뉴·Shift+C로 (옮기기 도구에서 시작하면 끝낸 뒤 옮기기로). 세로로 그으면 수직에 맞춰요
    key('v'); assert P(page, "__potato.cmds().find(c => c.id === 'canvas.level').menu") == '레이어'; key('Shift+C'); assert P(page, "__potato.image.view.tool") == 'crop' and angle() == '0'
    rec(lambda: drag((300, 40), (300 + 340 * math.tan(math.radians(3)), 380), steps=6)); assert abs(P(page, L0 + ".rot") - 3) < 0.15
    s0 = P(page, LAST); drag((300, 200), (302, 201), steps=2); page.wait_for_timeout(150); assert P(page, LAST) == s0   # 너무 짧은 선은 그만둬요
    key('Escape'); assert P(page, "__potato.image.view.tool") == 'move'
    lv = P(page, AC + ".lv.deg"); assert abs(lv - 3) < 0.15

    # ---- 글자를 고쳐 크기가 바뀌어도 가림막은 그림판의 그 자리 그대로 (늘어나지 않아요) ----
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.open')")
    fc.value.set_files(WIDE); page.wait_for_function("__potato.state.project.canvases.length === 2"); page.wait_for_timeout(300)
    page.locator('.viewport').focus(); key('t'); page.mouse.click(*S(300, 150)); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('가나다'); rec(lambda: key('Control+Enter')); key('Escape')
    t0 = P(page, "(() => { const l = %s, m = __potato.state.project.media.find(m => m.id === l.mediaId); return [l.x, l.y, m.w * l.scale, m.h * l.scale]; })()" % TOP)
    P(page, "__potato.image.pickLayer(%s.id)" % TOP); P(page, "__potato.sel.selRect('new', 0, 0, %f, 300)" % (t0[0] + t0[2] / 2)); rec(lambda: P(page, "__potato.run('layer.maskHide')"))
    DARK = "(async (x0, x1) => { const f = await __potato.image.flatten(%s), d = f.getContext('2d').getImageData(Math.round(x0), 0, Math.max(1, Math.round(x1 - x0)), 300).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++; return n; })" % AC
    assert P(page, DARK + "(%f, %f)" % (t0[0] + 1, t0[0] + t0[2] / 2 - 2)) == 0 and P(page, DARK + "(%f, %f)" % (t0[0] + t0[2] / 2 + 2, t0[0] + t0[2])) > 20
    page.locator('.viewport').focus(); key('Enter'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.press('Control+a'); page.keyboard.type('가나다라마바사아'); rec(lambda: key('Control+Enter'))
    t1 = P(page, "(() => { const l = %s, m = __potato.state.project.media.find(m => m.id === l.mediaId), k = __potato.state.project.media.find(m => m.id === l.maskId); return [l.x, l.y, m.w * l.scale, m.h * l.scale, m.w, m.h, k.w, k.h]; })()" % TOP)
    assert t1[2] > t0[2] * 2 and t1[4:6] == t1[6:8], t1   # 가림막은 새 그림 크기
    assert P(page, DARK + "(%f, %f)" % (t0[0] + 1, t0[0] + t0[2] / 2 - 2)) == 0   # 가렸던 자리는 그대로 가려져요
    assert P(page, DARK + "(%f, %f)" % (t1[0], t0[0] - 1)) > 20 and P(page, DARK + "(%f, %f)" % (t0[0] + t0[2] / 2 + 2, t1[0] + t1[2])) > 40   # 새로 늘어난 글자는 보여요
    key('Control+z'); assert P(page, DARK + "(%f, %f)" % (t0[0] + 1, t0[0] + t0[2] / 2 - 2)) == 0

    # ---- 다른 탭만 바꾸는 일(다른 탭 지우기·복제·다른 그림판에 넣기·보정을 다른 그림판에·새 탭 열기) 뒤에도 이 그림판의 다시 하기가 남아요 ----
    me = P(page, "__potato.state.project.activeCanvas"); BASE = AC + ".layers[0]"
    def undone_nudge(k='ArrowRight'):
        P(page, "__potato.image.pickLayer(%s.id)" % BASE); page.locator('.viewport').focus(); rec(lambda: (page.keyboard.press(k), page.wait_for_timeout(600)))
        v = P(page, "[%s.x, %s.y]" % (BASE, BASE)); key('Control+z'); assert P(page, "[%s.x, %s.y]" % (BASE, BASE)) != v; P(page, "__potato.image.pickLayer(%s.id)" % BASE); return v   # 되돌리면 그때 고른 레이어로 돌아가서 다시 골라요
    def redo_ok(v, what):
        page.locator('.viewport').focus(); key('Control+Shift+z'); assert P(page, "[%s.x, %s.y]" % (BASE, BASE)) == v and label() == '다시 하기 · 레이어 옮기기', (what, label())
    v = undone_nudge(); rec(lambda: P(page, "__potato.run('canvas.dup')")); P(page, "__potato.run('canvas.prev')"); page.wait_for_timeout(120); assert P(page, "__potato.state.project.activeCanvas") == me; redo_ok(v, '복제')
    key('Control+z'); P(page, "__potato.image.pickLayer(%s.layers.at(-1).id)" % AC); rec(lambda: P(page, "__potato.run('layer.toAll')")); redo_ok(v, '다른 그림판 모두에 넣기')
    key('Control+z'); P(page, "(() => { %s.adj = { bright: 10 }; __potato.store.commit('보정: 밝기'); })()" % BASE); page.wait_for_timeout(100)
    v = undone_nudge('ArrowDown'); rec(lambda: P(page, "__potato.run('layer.adjToAll')")); redo_ok(v, '보정을 다른 그림판에')
    v = undone_nudge('ArrowLeft'); n = P(page, "__potato.state.project.canvases.length")
    page.locator('.doc-tab').nth(n - 1).locator('button.icon-btn').click(); page.click('.dlg-foot >> text=그림판 닫기'); page.wait_for_function("__potato.state.project.canvases.length === %d" % (n - 1)); assert P(page, "__potato.state.project.activeCanvas") == me; redo_ok(v, '다른 탭 지우기')
    v = undone_nudge('ArrowUp'); mid = P(page, "__potato.state.project.media.find(m => !m.hidden).id"); rec(lambda: P(page, "__potato.image.openMedia('%s')" % mid))
    while P(page, "__potato.state.project.activeCanvas") != me: P(page, "__potato.run('canvas.prev')"); page.wait_for_timeout(80)
    redo_ok(v, '새 탭 열기')

    # ---- 큰 그림판의 아주 작은 고른 곳도 고른 곳이에요 (작게 줄여 보면 사라지는 크기) ----
    P(page, "(() => { const c = %s; c.w = 6000; c.h = 4000; __potato.store.commit('크게'); })()" % AC); page.wait_for_timeout(200)
    P(page, "__potato.sel.selFor(%s); __potato.sel.selRect('new', 4321, 1234, 2, 3)" % AC)
    assert P(page, "__potato.sel.sel.any") and P(page, "__potato.sel.selBounds()") == {'x': 4321, 'y': 1234, 'w': 2, 'h': 3} and P(page, "__potato.cmds().find(c => c.id === 'sel.crop').enabled()")
    P(page, "__potato.sel.selRect('sub', 0, 0, 6000, 4000)"); assert not P(page, "__potato.sel.sel.any")
    P(page, "__potato.sel.selEllipse('new', 10, 10, 1.2, 1.2)"); assert P(page, "__potato.sel.sel.any") and P(page, "__potato.sel.selBounds()")   # 아주 흐린 고른 곳도 감싸는 네모가 있어요
    P(page, "__potato.sel.selNone()"); key('Control+z'); key('Control+z')

    # ---- 레이어 묶기 ----
    while P(page, "__potato.state.project.canvases.length") > 1: P(page, "__potato.state.project.canvases.splice(1); __potato.store.commit('정리')")
    P(page, "(() => { const p = __potato.state.project, c = p.canvases[0]; p.activeCanvas = c.id; c.layers = c.layers.slice(0, 2); __potato.store.commit('정리'); })()"); page.wait_for_timeout(200)   # 바다 그림판: 바다 + 제목만
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.place')")
    fc.value.set_files([RED, GRN]); page.wait_for_function(AC + ".layers.length === 4"); page.wait_for_timeout(300)
    P(page, "(() => { const L = %s.layers; L[2].x = 10; L[2].y = 10; L[3].x = 60; L[3].y = 60; __potato.store.commit('자리'); })()" % AC); page.wait_for_timeout(200)
    nm = lambda: P(page, AC + ".layers.map(l => l.name + (l.group ? '@' : ''))")
    rows = lambda: P(page, "[...document.querySelectorAll('.layer-list .layer')].map(r => (r.dataset.gid ? 'G:' : '') + r.querySelector('.layer-name').textContent)")
    page.click('.layer-list .layer >> text=빨강'); page.click('.layer-list .layer >> text=초록', modifiers=['Control'])
    page.locator('.viewport').focus(); rec(lambda: key('Control+g'))
    assert label() == '레이어 묶기' and nm()[2:] == ['빨강@', '초록@'] and rows()[:3] == ['G:묶음 1', '초록', '빨강'] and P(page, "__potato.image.pickedGroup().name") == '묶음 1'
    s0 = P(page, LAST); page.click('.layer-grp button[aria-label="묶음 1 접기"]'); page.wait_for_timeout(120); assert rows()[:2] == ['G:묶음 1', '제목'] and P(page, LAST) == s0   # 접기는 기록에 남지 않아요
    page.click('.layer-grp button[aria-label="묶음 1 펼치기"]'); page.wait_for_timeout(120)
    key('v'); page.mouse.click(*S(500, 300)); page.wait_for_timeout(80); assert P(page, "__potato.image.picked().map(l => l.name)") == ['기운 바다'], P(page, "__potato.image.picked().map(l => l.name)")
    page.mouse.click(*S(30, 30)); page.wait_for_timeout(80); assert P(page, "__potato.image.picked().map(l => l.name)") == ['빨강', '초록']   # 묶음째
    rec(lambda: drag((30, 30), (80, 40))); assert label() == "묶음 '묶음 1' 옮기기" and P(page, AC + ".layers.slice(2).map(l => [l.x, l.y])") == [[60, 20], [110, 70]]
    page.mouse.click(*S(100, 50)); page.wait_for_timeout(80); assert len(P(page, "__potato.image.picked()")) == 2   # 다시 눌러도 묶음 그대로
    page.keyboard.down('Alt'); page.mouse.click(*S(100, 50)); page.keyboard.up('Alt'); page.wait_for_timeout(80); assert P(page, "__potato.image.picked().map(l => l.name)") == ['빨강']   # Alt는 하나만
    # 묶음 불투명도: 묶음을 한 장처럼 흐리게 (겹친 곳에서 아래 빨강이 비치지 않아요). 내보낸 그림에도
    page.click('.layer-grp .layer-name'); page.wait_for_timeout(120); sl = page.locator('input[aria-label="묶음 불투명도"]')
    rec(lambda: (sl.fill('50'), sl.dispatch_event('change'))); assert label() == '묶음 불투명도' and P(page, AC + ".groups[0].op") == 0.5
    FL = "(async (x, y) => { const f = await __potato.image.flatten(%s); return [...f.getContext('2d').getImageData(x, y, 1, 1).data]; })" % AC
    over = P(page, FL + "(120, 80)"); assert over[0] < 70 and over[1] > 120, over   # 초록 반 + 하늘 반, 빨강은 비치지 않아요 (레이어마다 반이면 빨강이 64쯤 섞여요)
    page.locator('.viewport').focus(); page.wait_for_timeout(150); assert page.locator('.layer-grp >> text=50%').count() == 1   # 묶음 줄에 50% (막대에서 손을 떼면)
    rec(lambda: page.click('.layer-grp button[aria-label="묶음 숨기기"]')); assert label() == '묶음 숨기기' and P(page, AC + ".layers.slice(2).map(l => l.visible)") == [False, False]
    rec(lambda: page.click('.layer-grp button[aria-label="묶음 보이기"]'))
    rec(lambda: page.click('.layer-grp button[aria-label="묶음 잠그기"]')); assert P(page, AC + ".layers.slice(2).map(l => l.locked)") == [True, True]; rec(lambda: page.click('.layer-grp button[aria-label="묶음 잠금 풀기"]'))
    # 위로·아래로: 묶이지 않은 레이어는 묶음을 통째로 건너뛰고, 묶음 끝의 레이어는 묶음 밖으로
    P(page, "__potato.image.pickLayer(%s.layers[1].id)" % AC); page.locator('.viewport').focus(); rec(lambda: key('Control+]')); assert nm() == ['기운 바다', '빨강@', '초록@', '제목']
    rec(lambda: key('Control+[')); assert nm() == ['기운 바다', '제목', '빨강@', '초록@']
    P(page, "__potato.image.pickLayer(%s.layers[3].id)" % AC); page.locator('.viewport').focus(); rec(lambda: key('Control+]')); assert label() == '묶음에서 빼기' and nm()[3] == '초록'
    key('Control+z'); assert nm()[3] == '초록@'
    # 목록에서 끌어 넣기: 묶음 속 줄에 놓으면 그 묶음으로
    page.wait_for_function("__potato.state.saved"); page.wait_for_timeout(200)
    rec(lambda: page.locator('.layer-list .layer >> text=제목').drag_to(page.locator('.layer-list .layer[data-id] >> text=초록'), target_position={'x': 40, 'y': 5}))
    assert label() == "'묶음 1' 묶음에 넣기" and nm() == ['기운 바다', '빨강@', '초록@', '제목@'] and rows()[0] == 'G:묶음 1'
    key('Control+z'); assert nm() == ['기운 바다', '제목', '빨강@', '초록@']
    # 묶음 줄을 끌어 다른 레이어 아래로 (묶음째)
    page.wait_for_function("__potato.state.saved"); page.wait_for_timeout(200)
    def hdrag():
        hb = page.locator('.layer-grp').bounding_box(); page.mouse.move(hb['x'] + 60, hb['y'] + 10); page.mouse.down(); page.mouse.move(hb['x'] + 60, hb['y'] + 30, steps=3)
        tb = page.locator('.layer-list .layer[data-id] >> text=제목').bounding_box(); page.mouse.move(tb['x'] + 10, tb['y'] + tb['height'] - 2, steps=5); page.mouse.up()
    rec(hdrag); assert label() == "묶음 '묶음 1' 옮기기" and nm() == ['기운 바다', '빨강@', '초록@', '제목'], nm()
    key('Control+z')
    # 복제(Ctrl+J)는 새 묶음으로, 복사해서 다른 그림판에 붙이면 묶음째
    page.wait_for_timeout(500); page.click('.layer-grp .layer-name'); page.locator('.viewport').focus(); rec(lambda: key('Control+j'))
    assert label() == "묶음 '묶음 1' 복제" and P(page, AC + ".groups.map(g => g.name)") == ['묶음 1', '묶음 1 복사'] and len(nm()) == 6; key('Control+z')
    page.wait_for_timeout(500); page.click('.layer-grp .layer-name'); page.locator('.viewport').focus(); key('Control+c')
    rec(lambda: P(page, "__potato.run('canvas.dup')")); P(page, "(() => { const c = %s; c.layers = c.layers.filter(l => !l.group); delete c.groups; __potato.image.pickLayer(null); __potato.store.commit('비우기'); })()" % AC)
    rec(lambda: P(page, "__potato.run('layer.paste')")); assert label() == "묶음 '묶음 1' 붙여넣기" and P(page, AC + ".groups.map(g => [g.name, g.op])") == [['묶음 1', 0.5]] and nm()[-2:] == ['빨강@', '초록@']
    # 묶음 합치기: 묶음 불투명도까지 구워서 보이는 그대로
    page.wait_for_timeout(500); px0 = P(page, FL + "(120, 80)"); page.click('.layer-grp .layer-name'); page.wait_for_timeout(100)
    rec(lambda: page.click('.btn >> text=묶음 합치기')); assert label() == "묶음 '묶음 1' 합치기" and not P(page, AC + ".groups") and nm()[-1] == '묶음 1'
    px1 = P(page, FL + "(120, 80)"); assert max(abs(px0[i] - px1[i]) for i in range(3)) <= 3, (px0, px1)
    key('Control+z'); P(page, "__potato.run('canvas.prev')"); page.wait_for_timeout(150)
    # 묶음 풀기(Ctrl+Shift+G)와 묶음째 지우기
    page.wait_for_timeout(500); page.click('.layer-grp .layer-name'); page.locator('.viewport').focus(); rec(lambda: key('Control+Shift+g')); assert label() == '묶음 풀기' and not P(page, AC + ".groups") and '@' not in ''.join(nm())
    key('Control+z'); page.wait_for_timeout(500); page.click('.layer-grp .layer-name'); page.locator('.viewport').focus(); rec(lambda: key('Delete')); assert label() == "묶음 '묶음 1' 지우기" and nm() == ['기운 바다', '제목']
    key('Control+z'); assert nm() == ['기운 바다', '제목', '빨강@', '초록@']
    assert page.locator('.menu-item').count() == 0; page.locator('.layer-list .layer >> text=빨강').click(button='right'); page.wait_for_timeout(80)
    assert page.locator('.menu-item >> text=묶음 전체 고르기').count() == 1 and page.locator('.menu-item >> text=묶음 풀기').count() == 1; page.keyboard.press('Escape')

    # ---- 끄는 동안은 그림판만: 패널은 놓을 때 다시 그려요. 그려 둔 레이어로 그린 화면은 그냥 그린 화면과 같아요 ----
    P(page, "(() => { const c = %s; c.layers[0].blend = ''; c.layers.at(-1).blend = 'multiply'; c.adj = { sat: -30 }; __potato.store.commit('준비'); })()" % AC); page.wait_for_timeout(300); page.wait_for_function("__potato.state.saved"); page.wait_for_timeout(100)   # 저장 알림으로 다시 그리는 것은 빼고
    P(page, "window.__mut = 0; new MutationObserver(m => { window.__mut += m.length; }).observe(document.querySelector('.layer-list').parentNode, { childList: true, subtree: true })")
    CMP = "(() => { const cv = document.querySelector('.viewport'), g = cv.getContext('2d'), a = g.getImageData(0, 0, cv.width, cv.height).data, v = __potato.image.view, m = v.moving; v.moving = null; __potato.image.draw(); const b = g.getImageData(0, 0, cv.width, cv.height).data; v.moving = m; let mx = 0; for (let i = 0; i < a.length; i++) mx = Math.max(mx, Math.abs(a[i] - b[i])); return mx; })()"
    page.keyboard.down('Alt'); page.mouse.move(*S(100, 50)); page.mouse.down(); page.mouse.move(*S(110, 55)); page.wait_for_timeout(100); P(page, "window.__mut = 0")   # 누를 때 고르기로 다시 그린 것은 빼고
    page.mouse.move(*S(150, 90), steps=6); page.wait_for_timeout(120)
    got = [P(page, "[...(__potato.image.view.moving || [])].length"), P(page, "window.__mut"), P(page, CMP), P(page, "__potato.image.picked().map(l => l.name)")]
    assert got[0] == 1 and got[1] == 0 and got[2] <= 6, got   # 패널은 그대로, 화면은 그냥 그린 것과 같아요
    rec(lambda: page.mouse.up()); page.keyboard.up('Alt'); assert P(page, "__potato.image.view.moving") is None and P(page, "window.__mut") > 0 and label() == '레이어 옮기기'
    # 화살표로 옮길 때도 패널은 멈춘 뒤에
    page.wait_for_function("__potato.state.saved"); page.wait_for_timeout(100); P(page, "window.__mut = 0"); page.locator('.viewport').focus(); page.keyboard.press('ArrowRight'); page.keyboard.press('ArrowRight'); page.wait_for_timeout(60)
    assert P(page, "window.__mut") == 0; page.wait_for_timeout(600); assert label() == '레이어 옮기기' and P(page, "window.__mut") > 0
    key('Control+z'); key('Control+z')

    # ---- 다시 열어도 묶음과 수평 맞추기는 그대로 ----
    assert P(page, AC + ".lv") and angle() is None; key('Shift+C'); assert angle() == '0'   # 수평 맞춘 뒤에 레이어를 바꿨으면 새로 시작해요
    rec(lambda: (page.fill('.optbar input[aria-label="기울기 (도)"]', '2'), page.keyboard.press('Enter'))); assert P(page, AC + ".lv.deg") == 2; key('Escape')
    page.wait_for_function("__potato.state.saved", timeout=10000); page.wait_for_timeout(300); page.reload()
    page.wait_for_function("window.__potato && __potato.image && __potato.state.project.canvases.length >= 1", timeout=20000); page.wait_for_timeout(500)
    assert nm() == ['기운 바다', '제목', '빨강@', '초록@'] and P(page, AC + ".groups[0].op") == 0.5 and rows()[:3] == ['G:묶음 1', '초록', '빨강']
    page.locator('.viewport').focus(); key('Shift+C'); assert angle() == '2'   # 다시 열어도 이어서 다듬어요
    rec(lambda: page.click('.optbar >> text=처음대로')); assert not P(page, AC + ".lv") and abs(P(page, AC + ".layers[0].rot") - 3) < 0.15

    # ==== 고급 보정 (8.x 고급 보정처럼): 색깔별·레벨·채널 곡선·효과·필터 파일·다른 그림 색에 맞추기 ====
    n0 = P(page, "__potato.state.project.canvases.length")
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.open')")
    fc.value.set_files([BAND, BLUE]); page.wait_for_function("__potato.state.project.canvases.length === %d && __potato.state.project.canvases.at(-1).layers.every(l => __potato.state.bitmaps.has(l.mediaId))" % (n0 + 2)); page.wait_for_timeout(300)
    def tab(name):   # 위쪽 탭을 눌러 그림판 고르기
        page.locator('.doc-tab-name').filter(has_text=name).first.click(); page.wait_for_function(AC + ".name === '%s'" % name); page.wait_for_timeout(150)
    tab('색띠'); page.locator('.viewport').focus(); key('v'); page.mouse.click(*S(180, 90)); page.wait_for_timeout(100)
    assert P(page, "__potato.image.picked().map(l => l.name)") == ['색띠']
    page.click('.zone-tab[data-panel="adjust"]'); page.wait_for_timeout(200)   # 새 화면: 보정은 '보정' 탭, 고급 보정은 '더 많은 보정' 안에
    page.click('summary >> text=더 많은 보정'); page.wait_for_timeout(250)
    L0 = AC + ".layers[0]"; A0 = L0 + ".adj"
    FLAT2 = "(async (x, y) => { const f = await __potato.image.flatten(%s); return [...f.getContext('2d').getImageData(x, y, 1, 1).data]; })" % AC
    px = lambda x, y: P(page, FLAT2 + "(%d, %d)" % (x, y))
    MEAN = "(async () => { const f = await __potato.image.flatten(%s); const d = f.getContext('2d').getImageData(0, 0, f.width, f.height).data, m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) m[j] += d[i + j]; return m.map(v => v / (d.length / 4)); })()" % AC
    def fold(title):   # 접힌 칸 열기 (사람처럼 제목을 눌러서)
        d = page.locator('details.sec-fold', has=page.locator(':scope > summary', has_text=title)).last   # '더 많은 보정' 안에 접힌 칸이 또 있어서 가장 안쪽 것
        if d.get_attribute('open') is None: d.locator('summary').click(); page.wait_for_timeout(120)
    def sdrag(sel, frac):   # 막대를 마우스로 한 번 끌어요 (가운데에서 frac 자리까지)
        el = page.locator(sel); el.scroll_into_view_if_needed(); b = el.bounding_box(); y = b['y'] + b['height'] / 2
        page.mouse.move(b['x'] + b['width'] / 2, y); page.mouse.down()
        for i in range(1, 9): page.mouse.move(b['x'] + b['width'] * (0.5 + (frac - 0.5) * i / 8), y)
        page.mouse.up()
    def sset(sel, v): rec(lambda: (page.fill(sel, str(v)), page.dispatch_event(sel, 'change')))
    raw_or, raw_bl = px(30, 30), px(240, 30); assert raw_or[:3] == [255, 128, 0] and raw_bl[:3] == [0, 0, 255], (raw_or, raw_bl)
    # 색깔별: 주황만 채도를 빼요 (한 번 끈 것 = 기록 하나). 파랑은 그대로
    fold('색깔별'); page.click('button[aria-label="주황 고르기"]'); page.wait_for_timeout(120)
    s0 = P(page, LAST); rec(lambda: sdrag('input[aria-label="주황 채도"]', 0.0))
    assert label() == '보정: 주황 채도' and P(page, LAST) == s0 + 1 and P(page, A0 + ".hsl[4]") <= -95, (label(), P(page, A0))
    o, b = px(30, 30), px(240, 30); assert max(o[:3]) - min(o[:3]) < 30 and b[2] > 230 and b[0] < 20, (o, b)
    page.locator('.viewport').focus(); page.wait_for_timeout(150); assert page.locator('details.sec-fold:has(summary:has-text("색깔별")) summary >> text=켜짐').count() == 1   # 바뀐 칸은 제목에 '켜짐' (막대에서 손을 떼고 다른 곳을 누르면)
    # 레벨: 검은 세모를 끌어 어두운 끝을 올려요 (히스토그램 위에서)
    lv = page.locator('canvas.lvbox'); lv.scroll_into_view_if_needed(); b = lv.bounding_box(); kx = b['width'] / 256
    rec(lambda: (page.mouse.move(b['x'] + 5 * kx, b['y'] + b['height'] * 0.62), page.mouse.down(), page.mouse.move(b['x'] + (5 + 64 / 255 * 246) * kx, b['y'] + b['height'] * 0.62, steps=6), page.mouse.up()))
    L = P(page, A0 + ".lv"); assert label() == '보정: 레벨' and 56 <= L[0] <= 72 and L[1:] == [1, 255, 0, 255], (label(), L)
    assert px(70, 90)[0] <= 3 and px(359, 90)[0] >= 253   # 회색 50은 검정으로, 흰색은 그대로
    # 분할 톤: 어두운 곳은 푸르게, 밝은 곳은 주황빛으로
    fold('효과'); sdrag('input[aria-label="분할 톤 세기"]', 0.85); page.wait_for_function(A0 + ".stA > 50"); page.wait_for_timeout(200)
    assert label() == '보정: 분할 톤 세기'; d, l = px(95, 90), px(340, 90); assert d[2] > d[0] + 4 and l[0] > l[2] + 4, (d, l)
    # 색 바램: 검정이 떠요
    sset('input[aria-label="색 바램"]', 60); assert label() == '보정: 색 바램' and px(0, 90)[0] > 12
    # 필름 알갱이: 고른 회색 띠에도 알갱이가 생겨요 (그림마다 같은 무늬라 내보낼 때마다 같아요)
    STRIP = "(async () => { const f = await __potato.image.flatten(%s); const d = f.getContext('2d').getImageData(200, 62, 1, 56).data, v = []; for (let i = 0; i < d.length; i += 4) v.push(d[i]); const m = v.reduce((a, b) => a + b) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); })()" % AC
    sd0 = P(page, STRIP); sset('input[aria-label="필름 알갱이"]', 70); sd1 = P(page, STRIP); assert label() == '보정: 필름 알갱이' and sd0 < 0.6 and sd1 > 1.5 and P(page, STRIP) == sd1, (sd0, sd1)
    # 또렷하게
    P(page, "(async () => { window.__a = (await __potato.image.flatten(%s)).getContext('2d').getImageData(0, 0, 360, 120).data; })()" % AC)
    sset('input[aria-label="또렷하게"]', 80); assert label() == '보정: 또렷하게'
    dd = P(page, "(async () => { const b = (await __potato.image.flatten(%s)).getContext('2d').getImageData(0, 0, 360, 120).data; let mx = 0, far = 0; for (let i = 0; i < b.length; i += 4) { const y = (i / 4 / 360) | 0, d = Math.abs(b[i] - __a[i]); if (Math.abs(y - 60) < 4) mx = Math.max(mx, d); else if (Math.abs(y - 60) > 12) far = Math.max(far, d); } return [mx, far]; })()" % AC)
    assert dd[0] > 6 and dd[1] <= 4, dd   # 경계(위 색 띠·아래 회색 띠)는 또렷해지고, 매끈한 곳은 거의 그대로
    # 채널 곡선: 파랑만 가운데를 내려요. 되돌리기·다시 하기는 한 번에 한 번 끈 것씩
    CH = "[...document.querySelectorAll('div[aria-label=\"곡선·레벨 채널\"] button[aria-pressed=\"true\"]')].map(b => b.textContent).join()"
    for _ in range(3):   # 패널이 다시 그려지는 사이에 누르면 빗나갈 수 있어서, 눌렸는지 보고 다시 눌러요
        page.locator('div[aria-label="곡선·레벨 채널"] >> text=파랑').click(delay=150); page.wait_for_timeout(250)
        if P(page, CH) == '파랑': break
    assert P(page, CH) == '파랑', P(page, CH)
    page.wait_for_timeout(300); P(page, "document.querySelector('canvas.curve').scrollIntoView({ block: 'center' })"); page.wait_for_timeout(150); cu = page.locator('canvas.curve'); b = cu.bounding_box(); g0 = px(250, 90)   # 보정이 끝나 패널이 다시 그려진 뒤에 재요
    rec(lambda: (page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2), page.mouse.down(), page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] * 0.8, steps=6), page.mouse.up()))
    assert label() == '보정: 파랑 곡선' and P(page, A0 + ".cb[2]") < 0.3 and not P(page, A0 + ".curve"), P(page, A0)
    g1 = px(250, 90); assert g1[2] < g0[2] - 20 and abs(g1[0] - g0[0]) <= 2, (g0, g1)
    page.locator('.viewport').focus(); key('Control+z'); assert not P(page, A0 + ".cb") and P(page, A0 + ".clarity") == 80
    key('Control+Shift+z'); assert P(page, A0 + ".cb[2]") < 0.3
    assert page.locator('div[aria-label="곡선·레벨 채널"] >> text=파랑 •').count() == 1   # 바뀐 채널에 점
    # 원본 보기: 누르고 있는 동안은 보정을 모두 빼고 보여요
    SCR = "(() => { const cv = document.querySelector('.viewport'), v = __potato.image.view, d = devicePixelRatio || 1; return [...cv.getContext('2d').getImageData(Math.round((v.ox + 30 * v.zoom) * d), Math.round((v.oy + 30 * v.zoom) * d), 1, 1).data]; })()"
    a1 = P(page, SCR); hb = page.locator('button >> text=누르고 원본 보기'); hb.scroll_into_view_if_needed(); bb = hb.bounding_box()
    page.mouse.move(bb['x'] + 10, bb['y'] + 8); page.mouse.down(); page.wait_for_timeout(150); a2 = P(page, SCR); page.mouse.up(); page.wait_for_timeout(150); a3 = P(page, SCR)
    assert max(abs(a2[i] - [255, 128, 0][i]) for i in range(3)) <= 3 and a1[0] - a1[2] < 100 and a3 == a1, (a1, a2, a3)   # 누르는 동안 = 원래 주황
    # 필터 파일(.cube): 불러오면 바로 들어가고 목록에 남아요. 세기 0 = 안 보여요. 1D 필터와 망가진 파일은 알려 줘요
    fold('필터 파일'); bl0 = px(240, 30)
    with page.expect_file_chooser() as fc: page.click('button >> text=.cube LUT 불러오기')
    s0 = P(page, LAST); fc.value.set_files(SWAP); page.wait_for_function(LAST + " > %d" % s0, timeout=15000); page.wait_for_timeout(100)
    assert label() == '필터 파일: 빨강파랑' and P(page, A0 + ".lutN") == '빨강파랑' and [x['name'] for x in P(page, "__potato.settings.get('adjLuts')")] == ['빨강파랑']
    bl1 = px(240, 30); assert bl1[0] > 200 and bl1[2] < 80 and bl0[2] > 200, (bl0, bl1)   # 파랑 → 빨강
    sset('input[aria-label="필터 세기"]', 0); assert label() == '보정: 필터 세기' and P(page, A0 + ".lutA") == 0 and px(240, 30) == bl0
    rec(lambda: page.select_option('select[aria-label="필터 파일"]', '')); assert label() == '필터 파일 빼기' and not P(page, A0 + ".lut")
    for f, msg in [(ONED, '쓸 수 없는 종류예요'), (BADC, '필터로 읽지 못했어요')]:   # 어려운 말(1D·3D LUT) 없이 (검수 93번)
        with page.expect_file_chooser() as fc: page.click('button >> text=.cube LUT 불러오기')
        fc.value.set_files(f); page.wait_for_selector('.toast >> text=' + msg)
    # 다른 그림 색에 맞추기 (Ctrl+Alt+M): 고르기 창에서 다른 그림판을 누르면 그 밝기·색 분위기로. 세기 0이면 원래대로
    m0 = P(page, MEAN); page.locator('.viewport').focus(); key('Control+Alt+m'); page.wait_for_selector('.dlg button[aria-label="파랑 판 색에 맞추기"]')
    assert page.locator('.dlg h3 >> text=보관함 그림').count() == 1
    rec(lambda: page.click('.dlg button[aria-label="파랑 판 색에 맞추기"]'))
    cm = P(page, A0 + ".cm"); m1 = P(page, MEAN); assert label() == '다른 그림 색에 맞추기: 파랑 판' and len(cm) == 6 and P(page, A0 + ".cmRef") == '파랑 판' and (m1[2] - m1[0]) > (m0[2] - m0[0]) + 30, (m0, m1)
    fold('다른 그림 색에 맞추기'); sset('input[aria-label="색 맞추기 세기"]', 0); m2 = P(page, MEAN); assert P(page, A0 + ".cmA") == 0 and max(abs(m2[i] - m0[i]) for i in range(3)) < 1.5, (m0, m2)
    rec(lambda: P(page, "__potato.run('layer.colorMatchOff')")); assert label() == '색 맞추기 없애기' and not P(page, A0 + ".cm") and P(page, A0 + ".grain") == 70
    mid = P(page, "__potato.state.project.media.find(m => m.name === '파랑 판.png').id")   # 보관함 그림을 그 칸에 끌어다 놓아도 맞춰요
    rec(lambda: page.locator('.media[data-id="%s"]' % mid).drag_to(page.locator('details.sec-fold[data-adj="cm"] summary')))
    assert label() == '다른 그림 색에 맞추기: 파랑 판.png' and len(P(page, A0 + ".cm")) == 6
    page.mouse.click(*S(180, 90), button='right'); page.wait_for_timeout(100); assert page.locator('.menu-item >> text=다른 그림 색에 맞추기…').count() == 1; page.keyboard.press('Escape')
    page.locator('.viewport').focus(); key('Control+k'); page.keyboard.type('색 맞추기'); page.wait_for_timeout(150)   # 명령 찾기에서도
    assert page.locator('.pal-dlg >> text=다른 그림 색에 맞추기…').count() == 1; page.keyboard.press('Escape'); page.wait_for_timeout(100)
    # 보정 복사 → 다른 그림판에 붙여넣기: 새 보정 값도 다 같이 (색 맞추기는 받는 그림에 맞춰 다시 계산)
    rec(lambda: (P(page, "__potato.run('layer.colorMatch')"), page.click('.dlg button[aria-label="파랑 판 색에 맞추기"]')))
    a_src = P(page, A0); P(page, "__potato.run('layer.copyAdj')")
    tab('파랑 판'); page.locator('.viewport').focus(); page.mouse.click(*S(40, 40)); page.wait_for_timeout(100); rec(lambda: P(page, "__potato.run('layer.pasteAdj')"))
    a_dst = P(page, A0); assert label() == '보정 붙여넣기' and {k: v for k, v in a_dst.items() if k != 'cm'} == {k: v for k, v in a_src.items() if k != 'cm'} and a_dst['cm'] != a_src['cm'] and abs(a_dst['cm'][0] - 1) < 0.1, (a_src, a_dst)
    # 프리셋에도 새 보정이 들어 있어요 (견본 그림에도 보여요)
    fold('보정 프리셋'); page.wait_for_timeout(300)
    assert P(page, "(() => { const c = document.querySelector('button[aria-label=\"필름 보정 프리셋\"] canvas'), d = c.getContext('2d').getImageData(60, 40, 1, 1).data; return d[3]; })()") == 255
    rec(lambda: page.click('button[aria-label="필름 보정 프리셋"]')); a = P(page, A0); assert label() == '보정 프리셋: 필름' and a['grain'] > 0 and a['fade'] > 0 and 'hsl' not in a and a.get('cm'), a   # 색 맞추기는 남겨요
    # 그림판 전체 보정에도 같은 칸 (전체 …): 값을 바꾸면 '전체 보정: …', 처음으로 하면 모두 빠져요
    tab('색띠'); P(page, "__potato.image.pickLayer(null)"); page.wait_for_timeout(200); fold('효과')
    w0 = px(0, 90); sset('input[aria-label="전체 색 바램"]', 50); assert label() == '전체 보정: 색 바램' and P(page, AC + ".adj") == {'fade': 50} and px(0, 90)[0] > w0[0] + 8
    # 다시 열어도 그대로 (필터 파일도 다시 읽어요)
    page.locator('.viewport').focus(); page.mouse.click(*S(180, 90)); page.wait_for_timeout(150); rec(lambda: page.select_option('select[aria-label="필터 파일"]', label='빨강파랑'))
    before = [px(240, 30), px(200, 80), px(30, 30)]; ad = P(page, A0)
    page.wait_for_function("__potato.state.saved", timeout=10000); page.wait_for_timeout(300); page.reload()
    page.wait_for_function("window.__potato && __potato.image && __potato.state.project.canvases.length >= %d" % (n0 + 2), timeout=20000); page.wait_for_timeout(500)
    tab('색띠'); assert P(page, A0) == ad and [px(240, 30), px(200, 80), px(30, 30)] == before, (before, [px(240, 30), px(200, 80), px(30, 30)])
    # 예전 작업(새 보정 값이 없는 것)은 예전처럼: 곡선 다섯 점과 노출만 있어도 그대로 그려요
    rec(lambda: P(page, "(() => { const l = %s; l.adj = { exposure: 20, curve: [0, 0.3, 0.55, 0.8, 1] }; __potato.store.commit('예전 보정'); })()" % L0)); assert px(180, 90)[0] > 128 and P(page, "!__potato.image.adv.advOn(%s)" % A0)
    key('Control+z')
    # 2048 그림: 막대를 끄는 동안 한 번 다시 그리는 데 오래 걸리지 않아요 (화면 크기만큼만 계산해요)
    BIG = os.path.join(tmp, '큰 그림.png'); rows = [b'\x00' + b''.join(bytes(hue((x + 7 * k) % 360)) for x in range(2048)) for k in range(16)]
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    open(BIG, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', 2048, 1400, 8, 6, 0, 0, 0)) + ch(b'IDAT', zlib.compress(b''.join(rows[y % 16] for y in range(1400)), 1)) + ch(b'IEND', b''))
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.open')")
    fc.value.set_files(BIG); page.wait_for_function("__potato.state.project.canvases.some(c => c.w === 2048) && __potato.state.bitmaps.size > 0"); tab('큰 그림'); page.wait_for_timeout(400)
    T = """(async () => { const l = %s.layers[0], out = []; for (const k of ['clarity', 'grain', 'hsl', 'fade']) { const t = []; for (let i = 1; i <= 7; i++) { l.adj = k === 'hsl' ? { hsl: Array.from({ length: 24 }, (_, j) => (j === 1 ? i * 9 : 0)) } : { [k]: i * 9 }; const t0 = performance.now(); __potato.image.draw(); t.push(performance.now() - t0); await new Promise(r => setTimeout(r, 0)); } t.sort((a, b) => a - b); out.push(t[3]); } delete l.adj; __potato.image.draw(); return out; })()""" % AC
    ms = P(page, T); assert max(ms) < 160, ms
    # 100%로 크게 본 채 막대를 끄는 동안은 작게 계산해 빠르게 보여 주고(quick), 손을 떼면 제 크기로 다시 그려요
    page.locator('.viewport').focus(); page.mouse.click(*S(1000, 700)); page.wait_for_timeout(150); assert P(page, "__potato.image.picked().map(l => l.name)") == ['큰 그림']
    P(page, "(() => { const v = __potato.image.view; v.zoom = 1; v.ox = -200; v.oy = -100; __potato.image.draw(); })()")
    el = page.locator('input[aria-label="또렷하게"]'); el.scroll_into_view_if_needed(); b = el.bounding_box(); y = b['y'] + b['height'] / 2
    page.mouse.move(b['x'] + b['width'] / 2, y); page.mouse.down(); page.mouse.move(b['x'] + b['width'] * 0.7, y, steps=4); page.wait_for_timeout(100)
    mid = P(page, "__potato.image.view.quick"); rec(lambda: page.mouse.up())
    assert mid is True and P(page, "__potato.image.view.quick") is False and label() == '보정: 또렷하게' and P(page, AC + ".layers[0].adj.clarity") > 20
    assert not errs, errs

    # ======== 넷째 묶음 (검수): 레이어 메뉴 맨 위의 넣기, 그림 하나뿐인 그림판의 색 맞추기, 끄는 동안 섞는 법·바탕색, 컷 페이지로 열 때 뒤집기 ========
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True); page = ctx.new_page()
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(A); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(300)
    box = page.locator('.viewport').bounding_box()
    # 레이어 메뉴(항목이 60개쯤이라 길어요): 말풍선·효과음·도형·카메라 틀 넣기는 맨 위에 (스크롤하지 않아도 보이게)
    page.click('.mb-item >> text=레이어'); page.wait_for_selector('.menu .menu-item')
    head = P(page, "[...document.querySelectorAll('.menu .menu-item')].slice(0, 5).map(b => b.textContent)")
    assert head[0].startswith('넣기'), head   # 새 화면: 넣을 것들은 맨 위 '넣기' 묶음 안에
    page.hover('.menu .menu-item >> nth=0'); page.wait_for_timeout(250)
    sub = P(page, "[...document.querySelectorAll('.menu')].at(-1).textContent")
    assert '말풍선' in sub and '효과음' in sub and '카메라 틀' in sub, sub
    page.keyboard.press('Escape'); page.wait_for_timeout(100)
    # 그림이 하나뿐인 그림판: 색 맞추기 고르기 창에 '지금 그림판 전체'가 없어요 (제 색에 다시 맞추면 보정이 겹쳐요)
    P(page, "__potato.image.pickLayer(%s.layers[0].id)" % AC); page.locator('.viewport').focus(); key('Control+Alt+m'); page.wait_for_selector('.dlg button.bub-pre')
    assert page.locator('.dlg button.bub-pre', has_text='지금 그림판 전체').count() == 0 and page.locator('.dlg button.bub-pre').count() >= 1
    page.keyboard.press('Escape'); page.wait_for_timeout(150)
    # 도형 도구의 모양 이름도 컷 작업실·도형 메뉴와 같이 '폭발'
    key('u'); assert P(page, "document.querySelector('.optbar select[aria-label=\"도형 모양\"] option[value=\"burst\"]').textContent") == '폭발'; key('v')
    # 아래 레이어에 섞는 법(스크린)과 바탕색이 있어도, 위 레이어를 끄는 동안 화면 = 그냥 그린 화면 (끄는 동안만 색이 바뀌어 보이지 않게)
    P(page, """(() => { const c = %s, l0 = c.layers[0]; c.bg = '#203040'; l0.scale = 0.5; l0.x = 20; l0.y = 20; l0.blend = 'screen';
      c.layers.push({ ...JSON.parse(JSON.stringify(l0)), id: 'ltop', name: '위', blend: '', x: 300, y: 200 }); __potato.store.commit('준비'); })()""" % AC); page.wait_for_timeout(300)
    CMP2 = "(() => { const cv = document.querySelector('.viewport'), g = cv.getContext('2d'), v = __potato.image.view; v.moving = new Set(['ltop']); __potato.image.draw(); __potato.image.draw(); const a = g.getImageData(0, 0, cv.width, cv.height).data; v.moving = null; __potato.image.draw(); const b = g.getImageData(0, 0, cv.width, cv.height).data; let mx = 0; for (let i = 0; i < a.length; i++) mx = Math.max(mx, Math.abs(a[i] - b[i])); return mx; })()"
    assert P(page, CMP2) <= 2
    P(page, "(() => { const c = %s; c.bg = 'transparent'; __potato.store.commit('바탕 없애기'); })()" % AC); page.wait_for_timeout(200); assert P(page, CMP2) <= 2   # 바둑판 위의 스크린도
    # 컷 페이지로 열기: 좌우로 뒤집은 효과음 그림은 컷에서도 뒤집혀 있고(fx), 위아래로 뒤집은 세모·좌우로 뒤집은 화살표는 반 바퀴 돌려서 같은 모양
    INS('효과음'); page.click('.menu-item >> text=그림 효과음 고르기'); page.wait_for_selector('.sfx-item')
    rec(lambda: page.locator('.sfx-item').nth(2).click()); rec(lambda: P(page, "__potato.run('layer.flipX')"))
    rec(lambda: P(page, "%s.addShape('tri', { x: 600, y: 420 })" % E)); rec(lambda: P(page, "__potato.run('layer.flipY')"))
    rec(lambda: P(page, "%s.addShape('arrow', { x: 200, y: 450 })" % E)); rec(lambda: P(page, "__potato.run('layer.flipX')"))
    assert P(page, AC + ".layers.slice(-3).map(l => [!!l.flipX, !!l.flipY])") == [[True, False], [False, True], [True, False]]
    P(page, "(() => { const c = %s; c.bg = '#203040'; __potato.store.commit('바탕색'); })()" % AC); page.wait_for_timeout(150)   # 컷 페이지 바탕도 같은 색으로
    rec(lambda: P(page, "__potato.run('canvas.toCut')")); page.wait_for_function("__potato.settings.get('room') === 'cut'")
    els = P(page, "__potato.state.project.pages.at(-1).els.map(e => [e.type, e.kind || '', Math.round(e.rot || 0), !!e.fx])")
    assert els[1:] == [['pic', '', 0, True], ['shape', 'tri', -180, False], ['shape', 'arrow', -180, False]], els
    SAME = """(async () => { const p = __potato.state.project, pg = p.pages.at(-1), c = p.canvases[0];
      await Promise.all(pg.els.filter(e => e.mediaId).map(e => __potato.store.ensureBitmap(e.mediaId)));
      const a = document.createElement('canvas'); a.width = pg.w; a.height = pg.h; __potato.cut.renderPage(a.getContext('2d'), pg);
      const b = await __potato.image.flatten(c), da = a.getContext('2d').getImageData(0, 0, pg.w, pg.h).data, db = b.getContext('2d').getImageData(0, 0, pg.w, pg.h).data;
      let n = 0; for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 90) n++; return n; })()"""
    assert P(page, SAME) < 40, P(page, SAME)   # 컷 페이지 그림 = 그림판 그림 (테두리 몇 점만 달라요)
    assert not errs, errs

    # ==== 넷째 묶음 (최종 검수): 저장한 뒤에도 남는 다른 탭 다시 하기, 되돌리기를 쉬는 동안 탭 넘기기, 검토 줄의 Enter 바로 뒤 Ctrl+Z, 흰칠 없는 그림판의 확인 끝,
    # 검토 전 그림판을 컷 페이지로 열기, 뒤집은 글자, 말풍선 여럿 함께 고치기, 대사 번역·다듬기, 컷으로 돌려보낼 때 말풍선은 컷 요소로 ====
    CV = "__potato.state.project.canvases"
    MK = """(async specs => { const ids = []; for (const [n, w, h, col] of specs) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, w, h); g.fillStyle = '#101010'; g.fillRect(0, 0, w / 4, h / 4);
      const b = await new Promise(r => c.toBlob(r, 'image/png')); ids.push((await __potato.store.addMedia(new File([b], n, { type: 'image/png' }))).id); } __potato.store.commit('시험: 그림 넣기'); return ids; })"""
    def fresh(name, specs):   # 새 작업에 그림을 넣고 그림판으로 열어요
        P(page, "__potato.store.newProject('%s')" % name); page.wait_for_function("__potato.state.project.name === '%s'" % name)
        P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(250)
        ms = P(page, MK + "(%s)" % json.dumps(specs)); P(page, "__potato.image.openMedias(%s)" % json.dumps(ms))
        page.wait_for_function(CV + ".length === %d && %s.every(c => c.layers.length && __potato.state.bitmaps.has(c.layers[0].mediaId))" % (len(specs), CV)); page.wait_for_timeout(200)
        P(page, "__potato.image.showCanvas(%s[0].id)" % CV); page.wait_for_timeout(100); return ms
    fresh('검수 다시 하기', [['엑스.png', 400, 300, '#c04040'], ['와이.png', 300, 300, '#4040c0']])
    XF = lambda: P(page, "(c => [!!c.layers[0].flipX, !!c.layers[0].flipY])(%s[0])" % CV)
    def flip(i, cmd): P(page, "__potato.image.pickLayer(%s[%d].layers[0].id)" % (CV, i)); rec(lambda: P(page, "__potato.run('%s')" % cmd))
    page.locator('.viewport').focus()
    flip(0, 'layer.flipX'); key('PageDown'); flip(1, 'layer.flipX'); key('PageUp'); flip(0, 'layer.flipY'); assert XF() == [True, True]
    # X에서 한 칸 되돌리고 저장될 만큼 쉰 뒤 또 되돌려도(다른 탭 일 너머), 다시 하기 두 번이면 둘 다 돌아와요 (저장한 때가 바뀌어도 다시 하기를 지켜요)
    page.locator('.viewport').focus(); key('Control+z'); page.wait_for_timeout(1000); assert P(page, "__potato.state.saved") is True
    key('Control+z'); assert XF() == [False, False]
    key('Control+Shift+z'); key('Control+Shift+z'); assert XF() == [True, True], (XF(), labels(4))
    # 두 번 되돌리고 쉰 뒤 다른 탭에서 일해도 이 그림판의 다시 하기는 그대로예요 (도움말에 적힌 대로)
    key('Control+z'); key('Control+z'); assert XF() == [False, False]; page.wait_for_timeout(1000)
    key('PageDown'); flip(1, 'layer.flipY'); key('PageUp'); page.locator('.viewport').focus()
    key('Control+Shift+z'); key('Control+Shift+z'); assert XF() == [True, True], (XF(), labels(5))
    # 되돌리기를 쉬는 일(AI 등)이 도는 동안 탭을 넘겨도 기록을 건드리지 않아요: '끝난 뒤에' 알림도, 거꾸로 된 다시 하기도 없어요
    key('Control+z'); key('Control+z'); assert XF() == [False, False]; n0 = P(page, "__potato.store.history.items.length")
    P(page, "window.__rel = __potato.store.hold('시험 일')"); key('PageDown')
    assert P(page, "__potato.store.history.items.length") == n0 and not any('끝난 뒤에' in t for t in P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)"))
    P(page, "__rel()"); key('PageUp'); page.locator('.viewport').focus()
    key('Control+Shift+z'); key('Control+Shift+z'); assert XF() == [True, True], (XF(), labels(5))
    key('Control+z'); assert XF() == [True, False]; key('Control+Shift+z'); assert XF() == [True, True]   # 다시 하기가 되돌리기처럼 거꾸로 가지 않아요
    # (합친 뒤 검수) 컷·영상 작업실에서 되돌린 그 작업실 일을 이미지 작업실의 Ctrl+Shift+Z가 몰래 다시 하지 않아요: 어디서 하는지 알려요
    LT = lambda: P(page, "[...document.querySelectorAll('.toast')].at(-1).textContent")
    AREA = lambda: P(page, "[(__potato.state.project.pages || []).reduce((n, p) => n + p.els.length, 0), (__potato.state.project.sequences || []).reduce((n, s) => n + (s.scenes || []).length, 0), __potato.state.project.media.length]")
    PICK = "(ids => { const B = __potato.picked; B.clear(); ids.forEach(i => B.add(i)); __potato.emit(); })(%s)" % json.dumps(P(page, "__potato.state.project.media.map(m => m.id)")[:1])
    def room(r, fx=None): P(page, "__potato.settings.set('room', '%s')" % r); page.wait_for_timeout(200); fx and page.locator(fx).first.focus()
    room('video'); P(page, PICK); rec(lambda: P(page, "__potato.run('video.addPicked')"))
    room('cut'); P(page, PICK); rec(lambda: P(page, "__potato.run('cut.auto')")); a0 = AREA(); assert a0[:2] == [1, 1], a0
    room('cut', 'main.center[data-room="cut"] canvas'); key('Control+z'); assert AREA()[:2] == [0, 1]
    room('video'); P(page, "__potato.run('edit.undo')"); page.wait_for_timeout(150); assert AREA()[:2] == [0, 0]
    room('image', '.viewport'); at0 = P(page, "__potato.store.history.at")
    for _ in range(2):
        key('Control+Shift+z'); assert AREA()[:2] == [0, 0] and XF() == [True, True] and P(page, "__potato.store.history.at") == at0, (AREA(), labels(3))
    assert "다음 일 '장면 넣기'는 영상 작업실에서 한 일이라 그 작업실에서 다시 해요" in LT(), LT()
    room('video'); P(page, "__potato.run('edit.redo')"); page.wait_for_timeout(150); room('cut'); P(page, "__potato.run('edit.redo')"); page.wait_for_timeout(150)
    assert AREA() == a0, AREA()   # 제 작업실에서는 그대로 다시 돼요
    room('image', '.viewport'); key('Control+z'); assert XF() == [True, False] and AREA() == a0; key('Control+Shift+z'); assert XF() == [True, True] and AREA() == a0   # 그 너머의 이 그림판 일만
    # 컷 작업실에서 그림을 보관함에 넣으며 컷으로 놓은 일도 컷 작업실 일이에요: 이미지 작업실의 Ctrl+Z·Ctrl+Shift+Z가 그림과 컷을 몰래 빼거나 되살리지 않아요
    fresh('검수 작업실 되돌리기', [['하나.png', 200, 150, '#808080']])
    PICK = "(ids => { const B = __potato.picked; B.clear(); ids.forEach(i => B.add(i)); __potato.emit(); })(%s)" % json.dumps(P(page, "__potato.state.project.media.map(m => m.id)")[:1])
    room('cut'); P(page, PICK); rec(lambda: P(page, "__potato.run('cut.auto')")); P(page, "__potato.picked.clear()")
    rec(lambda: P(page, """(async () => { const c = document.createElement('canvas'); c.width = 120; c.height = 90; c.getContext('2d').fillRect(0, 0, 60, 45);
      const b = await new Promise(r => c.toBlob(r, 'image/png')); await __potato.cut.placeFiles([new File([b], '둘.png', { type: 'image/png' })]); })()""")); a1 = AREA(); assert a1 == [2, 0, 2], a1
    room('image', '.viewport'); key('Control+z'); assert AREA() == a1 and "마지막 일 '그림으로 컷 만들기'는 컷 작업실에서 한 일이라 그 작업실에서 되돌려요" in LT(), (AREA(), LT())
    room('cut', 'main.center[data-room="cut"] canvas'); key('Control+z'); a2 = AREA(); assert a2 == [1, 0, 1], a2
    room('image', '.viewport'); key('Control+Shift+z'); assert AREA() == a2 and "다음 일 '그림으로 컷 만들기'는 컷 작업실에서 한 일이라 그 작업실에서 다시 해요" in LT(), (AREA(), LT())

    # ---- 자동 흰칠 검토 줄: Enter(확인 끝)로 저절로 넘어간 바로 뒤의 Ctrl+Z는 방금 한 확인 끝을 풀고 그 그림판으로 돌아가요 ----
    PUT = "(async ids => { const K = __potato.packs; for (const f of K.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
    P(page, PUT % "['czWasm', 'czM_deep', 'czM_deepn', 'czM_segN', 'czM_samE', 'czM_samD']")
    P(page, """(() => { __potato.ai.aiHooks.czr.CZ.mask = async src => { const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const g = c.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(src.width * 0.1, src.height * 0.1, src.width * 0.2, src.height * 0.2); return { canvas: c, found: 100 }; }; })()""")
    fresh('검수 흰칠', [['가.png', 240, 180, '#c08040'], ['나.png', 200, 260, '#40c080'], ['다.png', 160, 120, '#8040c0']])
    P(page, "__potato.run('ai.censorAll')"); page.wait_for_function("__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state !== 'run') && " + CV + ".every(c => c.czr && !c.czr.none)", timeout=20000); page.wait_for_timeout(200)
    AT = "%s.findIndex(c => c.id === __potato.state.project.activeCanvas)" % CV; OK = lambda: P(page, CV + ".map(c => c.czr.ok)")
    P(page, "__potato.image.showCanvas(%s[0].id)" % CV); page.wait_for_timeout(100); page.locator('.viewport').focus()
    key('Enter'); assert OK() == [True, False, False] and P(page, AT) == 1
    key('Control+z'); assert OK() == [False, False, False] and P(page, AT) == 0 and P(page, CV + "[1].layers.length") == 2, (OK(), P(page, AT), labels(3))   # 다음 그림판의 자동 흰칠은 그대로
    assert any('확인 끝을 풀었어요' in t for t in P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)"))
    key('Enter'); assert OK() == [True, False, False] and P(page, AT) == 1
    # 넘겨 보다 돌아온 뒤의 Ctrl+Z는 그 그림판의 일(자동 흰칠)을 되돌려요. 그러면 흰칠이 없는 그림판이라 Enter는 한 번 물어요
    key('ArrowLeft'); key('ArrowRight'); assert P(page, AT) == 1; key('Control+z'); assert P(page, CV + "[1].layers.length") == 1 and OK() == [True, False, False]
    assert '흰칠이 없어요' in page.locator('.czr-strip').inner_text()
    page.locator('.viewport').focus(); page.keyboard.press('Enter'); page.wait_for_selector('.dlg >> text=흰칠 없이 확인할까요?'); page.click('.dlg-foot >> text=취소'); page.wait_for_timeout(100); assert OK() == [True, False, False]
    page.locator('.viewport').focus(); page.keyboard.press('Enter'); page.wait_for_selector('.dlg >> text=흰칠 없이 확인할까요?'); rec(lambda: page.click('.dlg-foot >> text=흰칠 없이 확인 끝')); assert OK() == [True, True, False]
    # 검토를 마치지 않은 그림판을 컷 페이지로 열 때도 내보낼 때처럼 물어요 (컷 페이지에는 검토 표시가 없고 흰칠이 그림에 굳어요)
    P(page, "__potato.image.showCanvas(%s[2].id)" % CV); page.wait_for_timeout(100); np0 = P(page, "(__potato.state.project.pages || []).length")
    P(page, "__potato.run('canvas.toCut')"); page.wait_for_selector('.dlg >> text=확인하지 않은 그림판이 있어요'); assert page.locator('.dlg-foot >> text=그래도 컷 페이지로 열기').count() == 1
    page.click('.dlg-foot >> text=취소'); page.wait_for_timeout(150); assert P(page, "(__potato.state.project.pages || []).length") == np0 and P(page, "__potato.settings.get('room')") == 'image'
    P(page, "__potato.run('ai.czReview')"); page.wait_for_timeout(100)   # 검토 줄 닫기

    # ---- 말풍선 둘을 함께 골라 모양을 바꾸면 둘 다 바뀌어요 (기록 하나), 대사는 고른 말풍선만 ----
    fresh('검수 말풍선', [['판.png', 600, 400, '#d0c0b0']])
    for x in (150, 450):
        rec(lambda: P(page, "%s.addBubble({ x: %d, y: 200 })" % (E, x))); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('대사 %d' % x); rec(lambda: key('Control+Enter'))
    BL = CV + "[0].layers.slice(1)"
    P(page, "(ls => { __potato.image.pickLayer(ls[0].id); __potato.image.pickLayer(ls[1].id, 'add'); })(%s)" % BL); page.click('.zone-tab[data-panel="props"]'); page.wait_for_timeout(150)
    assert '고른 말풍선 2개에 함께' in page.locator('.zone-body:has(.bub-grid)').inner_text()
    sh0 = P(page, BL + ".map(l => l.el.shape || null)"); rec(lambda: page.click('.zone-body button[aria-label="외침 말풍선"]')); page.wait_for_function("%s.every(l => l.el.shape === 'shout')" % BL)
    assert labels(1) == ['말풍선 종류 (2개)'] and P(page, BL + ".map(l => l.el.text)") == ['대사 150', '대사 450']
    key('Control+z'); assert P(page, BL + ".map(l => l.el.shape || null)") == sh0 and 'shout' not in sh0
    # ---- 대사 번역·다듬기 (8.x 이미지 편집처럼): 고른 말풍선 하나는 후보 셋, 고른 것이 없으면 이 그림판의 대사 모두 (기록 하나) ----
    P(page, """(() => { __potato.settings.set('apiKey', 'k'); window.__f0 = window.fetch; window.__sent = [];
      window.fetch = async (u, o) => { const b = JSON.parse(o.body); __sent.push(b); const sys = b.systemInstruction.parts.map(p => p.text).join(' ');
        const text = /Give 3 different/.test(sys) ? JSON.stringify({ options: ['짧1', '짧2', '짧3'] }) : JSON.stringify(JSON.parse(b.contents[0].parts[0].text.split('\\nOther lines')[0]).map(t => 'EN:' + t));
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }), { status: 200 }); }; })()""")
    P(page, "__potato.image.pickLayer(%s[1].id)" % BL); page.wait_for_timeout(150)
    page.click('.zone-body >> text=AI로 번역·다듬기…'); page.wait_for_selector('.dlg >> text=이 말풍선 대사를'); page.click('.dlg button:has-text("더 짧게")'); page.wait_for_selector('.dlg .tx-opt')
    assert '대사 150' in P(page, "__sent.at(-1).contents[0].parts[0].text")   # 같은 그림판의 다른 대사를 문맥으로
    rec(lambda: page.click('.dlg .tx-opt >> nth=1')); assert P(page, BL + ".map(l => l.el.text)") == ['대사 150', '짧2']
    P(page, "__potato.image.pickLayer(null)"); page.wait_for_timeout(100)
    assert P(page, "__potato.cmds().find(c => c.id === 'layer.aiText').title").endswith('(이 그림판의 대사 모두)')
    page.locator('.viewport').focus(); key('Alt+t'); page.wait_for_selector('.dlg >> text=이 그림판의 대사 2개를'); page.click('.dlg button:has-text("영어로")')
    rec(lambda: page.click('.dlg >> text=2개 모두 넣기')); page.wait_for_function("%s.every(l => l.el.text.startsWith('EN:'))" % BL)
    assert labels(1) == ['대사 번역'] and P(page, BL + ".map(l => l.el.text)") == ['EN:대사 150', 'EN:짧2']
    key('Control+z'); assert P(page, BL + ".map(l => l.el.text)") == ['대사 150', '짧2']
    P(page, "(() => { window.fetch = window.__f0; })()")
    # ---- 좌우로 뒤집은 글자를 컷 페이지로 열면 컷에서도 뒤집혀 보여요 (fx). 화소도 그림판과 같아요 ----
    fresh('검수 글자', [['바탕.png', 500, 300, '#f0f0f0']])
    rec(lambda: P(page, "%s.addSfxText(0, { x: 250, y: 150 })" % E)); P(page, "__potato.image.pickLayer(%s.id)" % TOP)
    page.click('.zone-tab[data-panel="props"]'); rec(lambda: page.click('.bub-pre[aria-label="깔끔하게 글자 모양"]'))   # 거친 테두리·흔들림은 그릴 때마다 조금씩 달라서, 화소를 견주려고 깔끔한 글자로
    rec(lambda: P(page, "__potato.run('layer.flipX')")); assert P(page, TOP + ".flipX") is True and P(page, TOP + ".text.text") == '쾅!'
    rec(lambda: P(page, "__potato.run('canvas.toCut')")); page.wait_for_function("__potato.settings.get('room') === 'cut'")
    tx = P(page, "__potato.state.project.pages.at(-1).els.find(e => e.type === 'text')"); assert tx['fx'] is True, tx
    assert P(page, SAME) < 40, P(page, SAME)   # 거울처럼 뒤집혀 그림판과 같아요 ('!'가 왼쪽에)
    P(page, "(() => { __potato.state.project.pages.at(-1).els.find(e => e.type === 'text').fx = false; })()"); assert P(page, SAME) > 1000   # 뒤집지 않으면 많이 달라요 (견줌이 뒤집기를 정말 보는지)
    P(page, "(() => { __potato.state.project.pages.at(-1).els.find(e => e.type === 'text').fx = true; })()")
    # ---- 컷 그림을 이미지 작업실에서 고칠 때 넣은 말풍선은 '컷으로 돌려보내기'를 하면 컷 요소로 따로 들어가요 (같은 자리에, 다시 보내면 새것으로 바뀌어요) ----
    P(page, """(() => { const p = __potato.state.project, pg = p.pages.at(-1), m = p.media.find(m => m.name === '바탕.png');
      pg.els = [{ id: 'kp', type: 'panel', x: 100, y: 50, w: 250, h: 150, mediaId: m.id, ix: 0, iy: 0, is: 1, bw: 2 }]; __potato.store.commit('시험: 컷'); __potato.cut.pick('kp'); })()""")
    page.wait_for_timeout(150); P(page, "__potato.run('ai.cutEdit')"); page.wait_for_function("__potato.settings.get('room') === 'image' && %s && %s.from" % (AC, AC)); page.wait_for_timeout(200)
    rec(lambda: P(page, "%s.addBubble({ x: 375, y: 75 })" % E)); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('그림판에서 넣은 대사'); rec(lambda: key('Control+Enter'))
    # 자동 흰칠 검토를 마치지 않은 그림판이면 돌려보내기 전에도 물어요 (컷에는 검토 표시가 없어요)
    P(page, "(() => { %s.czr = { ok: false, hit: true }; })()" % AC); P(page, "__potato.run('ai.toCut')"); page.wait_for_selector('.dlg >> text=확인하지 않은 그림판이 있어요')
    assert page.locator('.dlg-foot >> text=그래도 컷으로 보내기').count() == 1; page.click('.dlg-foot >> text=취소'); page.wait_for_timeout(200)
    assert P(page, "__potato.settings.get('room')") == 'image' and P(page, "__potato.state.project.pages.at(-1).els.length") == 1; P(page, "(() => { delete %s.czr; })()" % AC)
    rec(lambda: P(page, "__potato.run('ai.toCut')")); page.wait_for_function("__potato.settings.get('room') === 'cut'")
    def sent():
        return P(page, "__potato.state.project.pages.at(-1).els.map(e => ({ t: e.type, text: e.text, cx: e.x + e.w / 2, cy: e.y + e.h / 2, from: !!e.fromCv }))")
    ks = sent(); assert [k['t'] for k in ks] == ['panel', 'bubble'] and ks[1]['text'] == '그림판에서 넣은 대사' and ks[1]['from'], ks
    assert abs(ks[1]['cx'] - (100 + 375 / 2)) < 3 and abs(ks[1]['cy'] - (50 + 75 / 2)) < 3, ks   # 그림판 (375, 75) = 컷 그림의 그 자리 (그림판 500×300 → 컷 250×150)
    assert P(page, "__potato.state.project.media.filter(m => m.name.endsWith('고침.png') && !m.hidden).length") == 1
    P(page, "__potato.run('ai.cutEdit')"); page.wait_for_function("__potato.settings.get('room') === 'image'"); page.wait_for_timeout(150)
    rec(lambda: P(page, "__potato.run('ai.toCut')")); page.wait_for_function("__potato.settings.get('room') === 'cut'")
    assert [k['t'] for k in sent()] == ['panel', 'bubble'] and P(page, "__potato.state.project.media.filter(m => m.name.endsWith('고침.png') && !m.hidden).length") == 1   # 다시 보내도 말풍선·'고침' 그림이 쌓이지 않아요
    # (합친 뒤 검수) 다시 보낼 때 컷 작업실에서 고친 말풍선(번역·옮기기)은 그대로 둬요. 그림판에서 고친 것만 바꾸고, 양쪽에서 고쳤으면 물어요. 그림판에서 지운 것을 뺄 때는 알려요
    LT = lambda: P(page, "[...document.querySelectorAll('.toast')].at(-1).textContent")
    KB = "__potato.state.project.pages.at(-1).els.find(e => e.type === 'bubble')"; KBL = AC + ".layers.find(l => l.el && l.el.type === 'bubble')"
    assert '말풍선' not in LT(), LT()   # 아무것도 안 고치고 다시 보내면 말풍선은 그대로 (고쳤다고 하지 않아요)
    def back(): P(page, "__potato.run('ai.cutEdit')"); page.wait_for_function("__potato.settings.get('room') === 'image' && %s && %s.from" % (AC, AC)); page.wait_for_timeout(150)
    def resend(ask=None):
        if not ask: rec(lambda: P(page, "__potato.run('ai.toCut')"))
        else: P(page, "__potato.run('ai.toCut')"); page.wait_for_selector('.dlg >> text=그림판에서도 고쳤어요'); rec(lambda: page.click('.dlg-foot >> text=' + ask))
        page.wait_for_function("__potato.settings.get('room') === 'cut'"); page.wait_for_timeout(100); return LT()
    rec(lambda: P(page, "(() => { const b = %s; b.text = 'EN line'; b.x += 30; __potato.store.commit('시험: 컷에서 번역·옮기기'); })()" % KB)); x0 = P(page, KB + ".x")
    back(); rec(lambda: P(page, "(() => { %s.layers[0].opacity = 0.9; __potato.store.commit('시험: 그림 조금 고치기'); })()" % AC))
    t = resend(); assert P(page, "[%s.text, %s.x]" % (KB, KB)) == ['EN line', x0] and '컷 작업실에서 고친 말풍선·글자 1개는 그대로 두었어요' in t, (P(page, KB), t)
    back(); rec(lambda: P(page, "%s.reEl(%s.id, { text: '그림판에서 고친 대사' }, '대사 고치기')" % (E, KBL)))
    resend('컷에서 고친 것 두기'); assert P(page, KB + ".text") == 'EN line' and len(sent()) == 2
    back(); resend(); assert page.locator('.dlg').count() == 0 and P(page, KB + ".text") == 'EN line'   # 한 번 고른 것은 또 묻지 않아요
    back(); rec(lambda: P(page, "%s.reEl(%s.id, { text: '두 번째 고침' }, '대사 고치기')" % (E, KBL)))
    t = resend('그림판 것으로 바꾸기'); assert P(page, KB + ".text") == '두 번째 고침' and len(sent()) == 2 and '그림판에서 고친 말풍선·글자 1개는 컷에서도 바꿨어요' in t, t
    back(); P(page, "__potato.image.pickLayer(%s.id)" % KBL); page.wait_for_timeout(100); page.locator('.viewport').focus(); rec(lambda: key('Delete'))
    t = resend(); assert [k['t'] for k in sent()] == ['panel'] and '그림판에서 지우거나 숨긴 말풍선·글자 1개는 컷에서도 뺐어요' in t, t   # 말없이 빼지 않아요
    page.locator('main.center[data-room="cut"] canvas').first.focus(); key('Control+z'); assert [k['t'] for k in sent()] == ['panel', 'bubble']
    rec(lambda: P(page, "(() => { %s.text = 'EN again'; __potato.store.commit('시험: 컷에서 번역'); })()" % KB)); P(page, "__potato.cut.pick('kp')"); page.wait_for_timeout(100)
    back(); t = resend(); ks = sent(); assert [k['t'] for k in ks] == ['panel', 'bubble'] and ks[1]['text'] == 'EN again' and not ks[1]['from'] and '그대로 두었어요' in t, (ks, t)   # 그림판에서 지웠어도 컷에서 고친 것은 남고 보통 요소가 돼요
    # 컷 작업실에서 지운 것은 그림판에서 고치지 않았으면 다시 보내도 되살리지 않아요 (고쳤으면 다시 들어가요)
    NB = "__potato.state.project.pages.at(-1).els.filter(e => e.type === 'bubble' && e.fromCv).map(e => e.text)"
    back(); rec(lambda: P(page, "%s.addBubble({ x: 120, y: 220 })" % E)); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('새 대사'); rec(lambda: key('Control+Enter'))
    t = resend(); assert P(page, NB) == ['새 대사'] and len(sent()) == 3 and '말풍선·글자 1개는 컷 요소로 따로 넣었어요' in t, (sent(), t)
    rec(lambda: P(page, "(() => { const pg = __potato.state.project.pages.at(-1); pg.els = pg.els.filter(e => !e.fromCv); __potato.store.commit('시험: 컷에서 지우기'); __potato.cut.pick('kp'); })()"))
    back(); t = resend(); assert P(page, NB) == [] and len(sent()) == 2 and '컷 작업실에서 지운 말풍선·글자 1개는 다시 넣지 않았어요' in t, (sent(), t)
    back(); rec(lambda: P(page, "%s.reEl(%s.id, { text: '고친 새 대사' }, '대사 고치기')" % (E, KBL))); t = resend(); assert P(page, NB) == ['고친 새 대사'], (sent(), t)
    back(); rec(lambda: P(page, "%s.addSfxText(0, { x: 380, y: 120 })" % E)); t = resend(); assert '말풍선·글자 1개는 컷 요소로 따로 넣었어요' in t, t
    page.wait_for_timeout(300); back(); t = resend(); assert '말풍선' not in t, t   # 컷 작업실이 그리며 크기를 다시 잰 글자를 컷에서 고친 것으로 세지 않아요
    # ---- 작업을 다시 열면 보던 그림판만 미리 풀어요 (탭이 백 개여도 한꺼번에 풀지 않게). 다른 탭은 넘겨 볼 때 풀어요 ----
    fresh('검수 다시 열기', [['일.png', 120, 90, '#a03030'], ['이.png', 120, 90, '#30a030'], ['삼.png', 120, 90, '#3030a0']])
    P(page, "__potato.image.showCanvas(%s[1].id)" % CV); P(page, "__potato.store.saveNow()"); page.wait_for_function("__potato.state.saved", timeout=10000); page.wait_for_timeout(300); page.reload()
    page.wait_for_function("window.__potato && __potato.image && __potato.state.project.name === '검수 다시 열기' && %s.length === 3" % CV, timeout=20000); page.wait_for_timeout(500)
    HAS = lambda: P(page, CV + ".map(c => __potato.state.bitmaps.has(c.layers[0].mediaId))")
    assert HAS() == [False, True, False], HAS()
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(150); page.locator('.viewport').focus(); key('PageDown'); page.wait_for_function(CV + "[2].layers.every(l => __potato.state.bitmaps.has(l.mediaId))")
    assert not errs, errs
    br.close()
print('통과')
