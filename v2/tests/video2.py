# 영상 작업실 시험 2: 시간 막대(장면 안을 눌러 그 자리로, 끌어서 순서·길이, 위 눈금, 확대·축소), 재생 키(← → ↑ ↓ Home End J K L),
# 장면 복제·나누기의 움직임 점, 움짤의 장마다 길이, 오른쪽 칸의 초점(Tab·적는 중 저장), 내보낼 파일 이름
import base64, os, struct, sys, tempfile, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
D = tempfile.mkdtemp()
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def png(name, w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h)); p = os.path.join(D, name)
    open(p, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')); return p
# 장면마다 알아보기 쉽게: 빨강 줄무늬, 초록 점, 파랑 바둑판
PICS = [png('빨강.png', 300, 200, lambda x, y: (220, 60, 50, 255) if (x // 12) % 2 else (250, 230, 220, 255)),
        png('초록.png', 300, 200, lambda x, y: (40, 170, 90, 255) if (x - 150) ** 2 + (y - 100) ** 2 < 4000 else (230, 250, 235, 255)),
        png('파랑.png', 300, 200, lambda x, y: (50, 80, 210, 255) if (x // 20 + y // 20) % 2 else (225, 230, 250, 255))]
def gif(name, w, h, frames, pal=((255, 0, 0), (0, 160, 0), (0, 0, 255), (255, 255, 255))):
    # 아주 작은 움짤 만들기: frames = [(색 번호, 머무는 시간 1/100초)]. 화소마다 지우기 코드를 넣는 가장 단순한 LZW
    def lzw(px):
        codes = [c for p in px for c in (4, p)] + [5]; bits = n = 0; out = bytearray()
        for c in codes:
            bits |= c << n; n += 3
            while n >= 8: out.append(bits & 255); bits >>= 8; n -= 8
        if n: out.append(bits & 255)
        return bytes([2]) + b''.join(bytes([len(out[i:i + 255])]) + out[i:i + 255] for i in range(0, len(out), 255)) + b'\x00'
    d = b'GIF89a' + struct.pack('<HHBBB', w, h, 0xF1, 0, 0) + b''.join(bytes(c) for c in pal) + b'\x21\xFF\x0BNETSCAPE2.0\x03\x01\x00\x00\x00'
    for col, delay in frames: d += b'\x21\xF9\x04' + struct.pack('<BHBB', 4, delay, 0, 0) + b'\x2C' + struct.pack('<HHHHB', 0, 0, w, h, 0) + lzw([col] * (w * h))
    p = os.path.join(D, name); open(p, 'wb').write(d + b'\x3B'); return p
VAR = gif('세 장.gif', 8, 6, [(0, 10), (1, 10), (2, 100)]); ONE = gif('한 장.gif', 8, 6, [(1, 0)])
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
SQ = "__potato.state.project.sequences[0]"
R = "((t) => { const s = __potato.state.project.sequences[0], c = document.createElement('canvas'); c.width = 60; c.height = 40; const g = c.getContext('2d'); __potato.video.renderSeq(g, s, t, 60, 40); return [...g.getImageData(0, 0, 60, 40).data]; })"
near = lambda a, b, e=0.02: abs(a - b) <= e
same = lambda a, b: sum(abs(x - y) for x, y in zip(a, b)) / len(a) < 0.5
with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=나중에 하기')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(PICS); page.wait_for_function("__potato.state.project.media.length === 3")
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.click('.media >> nth=0'); page.click('.media >> nth=2', modifiers=['Shift']); page.click('.vid-bar >> text=고른 그림 넣기')
    ids = P(page, SQ + ".scenes.map(x => x.id)"); assert len(ids) == 3
    VW = lambda: P(page, "__potato.video.view()"); sc = lambda i: page.locator('.vid-scene').nth(i).bounding_box(); clock = lambda: page.locator('.vid-clock').inner_text()
    assert VW()['pps'] == 80 and near(sc(0)['width'], 160, 1)   # 장면 폭 = 길이 (1초 = 80px)

    # 1. 장면 안을 누르면 고르면서 누른 자리의 시각으로 가요 (예전에는 늘 장면 처음으로 갔어요)
    b = sc(1); page.mouse.click(b['x'] + b['width'] * 0.6, b['y'] + 30)
    v = VW(); assert v['sel'] == [ids[1]] and near(v['t'], 3.2, 0.03) and clock().startswith('0:03.2'), (v, clock())
    assert page.locator('.vid-frame').inner_text().endswith('/ 144장')
    # 2. 장면을 끌면 끼울 자리가 보이고, 놓으면 순서가 바뀌어요. 재생 막대는 옮긴 장면 안의 같은 자리를 따라가요
    b0 = sc(0); page.mouse.move(b['x'] + b['width'] * 0.6, b['y'] + 30); page.mouse.down(); page.mouse.move(b0['x'] + 40, b0['y'] + 30, steps=6); page.mouse.move(b0['x'] + 4, b0['y'] + 30, steps=2)
    assert page.locator('.vid-ins:not([hidden])').count() == 1 and '1번째 자리로' in page.locator('.vid-tip').inner_text(); shot(page, '80-drag')
    page.mouse.up(); assert P(page, SQ + ".scenes.map(x => x.id)") == [ids[1], ids[0], ids[2]] and near(VW()['t'], 1.2, 0.03), VW()
    page.keyboard.press('Control+z'); assert P(page, SQ + ".scenes.map(x => x.id)") == ids
    page.keyboard.press('Control+Shift+z'); assert P(page, SQ + ".scenes.map(x => x.id)") == [ids[1], ids[0], ids[2]]
    # 3. 장면 오른쪽 끝을 끌면 길이가 바뀌고(+60px = 0.75초), 재생 막대 가까이 가면 거기에 붙어요
    b0 = sc(0); page.mouse.move(b0['x'] + b0['width'] - 2, b0['y'] + 30); page.mouse.down(); page.mouse.move(b0['x'] + b0['width'] + 58, b0['y'] + 30, steps=5)
    assert '2.75초' in page.locator('.vid-tip').inner_text(); page.mouse.up()
    assert P(page, SQ + ".scenes[0].dur") == 2.75; page.keyboard.press('Control+z'); assert P(page, SQ + ".scenes[0].dur") == 2
    P(page, "__potato.video.seek(2.5)"); b0 = sc(0); page.mouse.move(b0['x'] + b0['width'] - 2, b0['y'] + 30); page.mouse.down(); page.mouse.move(b0['x'] + b0['width'] + 35, b0['y'] + 30, steps=4); page.mouse.up()
    assert P(page, SQ + ".scenes[0].dur") == 2.5, P(page, SQ + ".scenes[0].dur")
    # 다음 장면의 왼쪽 끝(경계 바로 오른쪽)을 잡아도 앞 장면 길이가 바뀌어요
    b1 = sc(1); page.mouse.move(b1['x'] + 1, b1['y'] + 30); page.mouse.down(); page.mouse.move(b1['x'] - 39, b1['y'] + 30, steps=4); page.mouse.up()
    assert P(page, SQ + ".scenes[0].dur") == 2, P(page, SQ + ".scenes.map(x => x.dur)")
    # 4. 위 눈금을 누르면 그 시각으로 (장면을 건드리지 않고)
    rb = page.locator('.vid-ruler').bounding_box(); sel0 = VW()['sel']
    page.mouse.click(rb['x'] + 8 + 80 * 1.0, rb['y'] + 10); v = VW(); assert near(v['t'], 1.0, 0.02) and v['sel'] == sel0, v
    # 5. 재생 키: → 한 장, Shift+→ 다섯 장, End = 마지막 장, Home = 처음, ↓·↑ = 장면 경계
    page.locator('.vid-scene').nth(0).focus(); f0 = int(page.locator('.vid-frame').inner_text().split(' / ')[0])
    page.keyboard.press('ArrowRight'); assert int(page.locator('.vid-frame').inner_text().split(' / ')[0]) == f0 + 1
    page.keyboard.press('Shift+ArrowRight'); assert int(page.locator('.vid-frame').inner_text().split(' / ')[0]) == f0 + 6
    page.keyboard.press('ArrowLeft'); assert int(page.locator('.vid-frame').inner_text().split(' / ')[0]) == f0 + 5
    page.keyboard.press('End'); assert page.locator('.vid-frame').inner_text() == '144 / 144장' and near(VW()['t'], 143 / 24, 0.001)
    page.keyboard.press('Home'); assert VW()['t'] == 0
    page.keyboard.press('ArrowDown'); assert near(VW()['t'], 2); page.keyboard.press('ArrowDown'); assert near(VW()['t'], 4); page.keyboard.press('ArrowUp'); assert near(VW()['t'], 2)
    page.click('[aria-label="한 장 앞으로"]'); assert near(VW()['t'], 2 + 1 / 24, 0.001); page.click('[aria-label="처음으로"]'); assert VW()['t'] == 0
    # 고르는 칸(목록)에 초점이 있으면 화살표는 그 칸 몫이에요
    page.click('.vid-scene >> nth=0'); t0 = VW()['t']; page.locator('.vid-side select[aria-label="맞춤"]').focus(); page.keyboard.press('ArrowRight'); assert VW()['t'] == t0
    page.locator('.vid-scene').nth(0).focus()
    # 6. J·K·L: L은 재생, 한 번 더 누르면 2배. K는 멈춤. J는 거꾸로
    page.keyboard.press('Home'); page.keyboard.press('l'); page.keyboard.press('l'); v = VW(); assert v['playing'] and v['rate'] == 2 and page.locator('.vid-rate').inner_text() == '2배 빠르게', v
    page.wait_for_timeout(500); page.keyboard.press('k'); v = VW(); assert not v['playing'] and v['t'] > 0.6, v
    page.keyboard.press('j'); assert VW()['rate'] == -1; page.wait_for_timeout(300); page.keyboard.press('k'); assert VW()['t'] < v['t']
    page.keyboard.press('Space'); assert VW()['playing'] and VW()['rate'] == 1; page.keyboard.press('Space'); assert not VW()['playing']
    # 7. 확대·축소: \ = 전체 보기, = 크게, - 작게, Ctrl+휠. 재생하면 막대를 따라 줄이 넘어가요
    page.keyboard.press('Backslash'); tw = P(page, "(() => { const s = document.querySelector('.vid-strip'); return [s.scrollWidth, s.clientWidth]; })()"); assert tw[0] <= tw[1], tw   # 옆으로 넘길 것 없이 다 보여요
    p1 = VW()['pps']; page.keyboard.press('='); assert near(VW()['pps'], p1 * 1.5, 0.01); page.keyboard.press('-'); assert near(VW()['pps'], p1, 0.01)
    s = page.locator('.vid-strip').bounding_box(); page.mouse.move(s['x'] + 300, s['y'] + 40); page.keyboard.down('Control'); page.mouse.wheel(0, -400); page.keyboard.up('Control'); assert VW()['pps'] > p1 * 1.5
    for _ in range(4): page.keyboard.press('=')
    page.keyboard.press('Home'); page.keyboard.press('Space'); page.wait_for_function("__potato.video.view().t > 1.5"); page.keyboard.press('Space')
    hx = P(page, "(() => { const h = document.querySelector('.vid-strip .vid-head'), s = document.querySelector('.vid-strip'); return [h.offsetLeft + 8 - s.scrollLeft, s.clientWidth, s.scrollLeft]; })()")
    assert hx[2] > 0 and 0 <= hx[0] <= hx[1], hx
    page.click('[aria-label="영상 전체가 한눈에 보이게"]'); assert P(page, "document.querySelector('.vid-strip').scrollLeft") == 0 and near(VW()['pps'], p1, 0.01)   # 눈금 줄 오른쪽의 단추
    # 8. Ctrl+A 모두 고르기, Esc 고르기 풀기, Ctrl+D 복제(복제본을 고른 채로)
    page.keyboard.press('Control+a'); assert len(VW()['sel']) == 3 and page.locator('.vid-scene.on').count() == 3
    page.keyboard.press('Escape'); assert VW()['sel'] == []
    # 9. 복제본의 움직임 점은 따로예요: 복제본을 고쳐도 원본은 그대로
    b = sc(0); page.mouse.click(b['x'] + b['width'] * 0.75, b['y'] + 30); page.click('.vid-side >> text=지금 시각에 움직임 점 넣기')
    page.keyboard.press('Control+d'); assert P(page, SQ + ".scenes.length") == 4 and VW()['sel'] == [P(page, SQ + ".scenes[1].id")]
    page.fill('.vid-side .key input[aria-label="확대"]', '180'); page.keyboard.press('Enter')
    assert P(page, SQ + ".scenes.slice(0, 2).map(x => x.keys.map(k => k.zoom))") == [[100], [180]]
    assert P(page, "document.activeElement.getAttribute('aria-label')") == '확대'   # Enter로 넣은 뒤에도 같은 칸에 초점이 남아요
    # 10. 나누기: 뒤 조각이 움직임을 처음부터 다시 하지 않고 이어서 해요 (점으로 정한 움직임, 화면 움직임 둘 다)
    page.keyboard.press('Delete'); assert P(page, SQ + ".scenes.length") == 4   # 글자 칸에서 누른 Delete는 글자 몫이에요
    page.click('.vid-scene >> nth=1'); page.keyboard.press('Delete'); assert P(page, SQ + ".scenes.length") == 3   # 복제본 지우기
    page.click('.vid-scene >> nth=0'); page.fill('.vid-side .key input[aria-label="확대"]', '220'); page.keyboard.press('Enter')   # 0초 100% → 1.5초 220%
    TS = (0.4, 0.79, 0.81, 1.6); P(page, R + "(0.4)"); page.wait_for_timeout(300); before = [P(page, R + "(%f)" % t) for t in TS]
    P(page, "__potato.video.seek(0.8)"); page.locator('.vid-scene').nth(0).focus(); page.keyboard.press('Control+b')
    assert P(page, SQ + ".scenes.slice(0, 2).map(x => x.dur)") == [0.8, 1.2] and all(same(a, b) for a, b in zip(before, [P(page, R + "(%f)" % t) for t in TS]))
    page.click('.vid-scene >> nth=1'); assert page.locator('.vid-side .key.out').count() == 1   # 장면 밖에 남긴 점은 흐리게 보여요
    page.keyboard.press('Control+z'); assert P(page, SQ + ".scenes.length") == 3 and P(page, SQ + ".scenes[0].dur") == 2
    page.click('.vid-scene >> nth=0'); page.click('.vid-side [aria-label="1.50초 점 지우기"]'); page.select_option('.vid-side select[aria-label="화면 움직임"]', 'left'); page.fill('.vid-side input[aria-label="움직이는 정도"]', '30'); page.keyboard.press('Enter')
    assert P(page, SQ + ".scenes[0].move") == 'left' and P(page, SQ + ".scenes[0].moveAmt") == 30 and not P(page, SQ + ".scenes[0].keys")
    TS = (0.3, 0.99, 1.01, 1.7); before = [P(page, R + "(%f)" % t) for t in TS]
    b = sc(0); page.mouse.click(b['x'] + b['width'] * 0.5, b['y'] + 30, button='right'); page.click('.menu-item >> text=누른 자리에서 나누기')
    q = P(page, SQ + ".scenes.slice(0, 2).map(x => [x.dur, x.move || '', (x.keys || []).length])"); assert near(q[0][0], 1, 0.02) and near(q[0][0] + q[1][0], 2, 0.001) and [x[1:] for x in q] == [['', 2], ['', 2]], q
    assert all(same(a, b) for a, b in zip(before, [P(page, R + "(%f)" % t) for t in TS]))
    page.keyboard.press('Control+z'); assert P(page, SQ + ".scenes[0].move") == 'left' and P(page, SQ + ".scenes.length") == 3

    # 11. 오른쪽 칸: Tab으로 다음 칸에 가도 초점이 남아요. 글자를 적는 동안 저장 알림이 와도 끊기지 않아요
    page.click('.vid-scene >> nth=2'); page.fill('.vid-side input[aria-label="길이"]', '1.5'); page.keyboard.press('Tab')
    assert P(page, "[document.activeElement.tagName, document.activeElement.getAttribute('aria-label')]") == ['SELECT', '맞춤'] and P(page, SQ + ".scenes[2].dur") == 1.5
    page.click('.vid-scene >> nth=2'); page.keyboard.press('t')   # T = 글자 얹기: 바로 적을 수 있게 글자 칸에 초점
    fa = P(page, "[document.activeElement.getAttribute('aria-label'), document.activeElement.value, document.activeElement.selectionEnd - document.activeElement.selectionStart]"); assert fa == ['얹는 글자', '글자를 적어 주세요', 10], fa   # 다 골라 둬서 적으면 바로 바뀌어요
    page.keyboard.type('안녕', delay=60); assert P(page, SQ + ".overs[0].text") == '안녕'   # 적는 동안 미리보기에도 바로
    page.wait_for_timeout(1300); page.keyboard.type('하세요', delay=60)   # 그 사이 저장이 끝나 다시 그리라는 알림이 와요
    assert P(page, "[document.activeElement.getAttribute('aria-label'), document.activeElement.value]") == ['얹는 글자', '안녕하세요']
    page.keyboard.press('Escape'); assert P(page, "document.activeElement.tagName") == 'BODY' and P(page, SQ + ".overs[0].text") == '안녕하세요'
    assert P(page, "__potato.state.project.sequences[0].overs.length") == 1
    page.click('.vid-side >> text=지금 시각에 자막 넣기'); page.keyboard.type('자막 하나'); page.keyboard.press('Tab'); assert P(page, SQ + ".caps[0].text") == '자막 하나'
    shot(page, '81-side')

    # 12. 내보낼 파일 이름: 처음에는 작업 이름, 바꾸면 이 영상에 기억해요. Ctrl+E(8.x의 Ctrl+M도) / 지금 화면 PNG도 같은 이름
    P(page, "(() => { __potato.state.project.name = '고양이 산책'; __potato.emit(); })()"); page.click('.vid-scene >> nth=0')
    page.keyboard.press('Control+e'); page.wait_for_selector('.dlg input[aria-label="파일 이름"]'); assert page.locator('.dlg input[aria-label="파일 이름"]').input_value() == '고양이 산책'
    page.click('.choice-item >> text=움짤 (GIF)'); assert page.locator('.dlg .vid-fname').inner_text().strip().endswith('.gif'); page.fill('.dlg input[aria-label="파일 이름"]', '산책: 움짤?')
    with page.expect_download() as dl: page.keyboard.press('Enter')
    assert dl.value.suggested_filename == '산책 움짤.gif' and P(page, SQ + ".out") == '산책 움짤', dl.value.suggested_filename
    page.wait_for_function("!document.querySelector('.dlg-back')"); page.keyboard.press('Control+m'); page.wait_for_selector('.dlg input[aria-label="파일 이름"]')
    assert page.locator('.dlg input[aria-label="파일 이름"]').input_value() == '산책 움짤'; page.keyboard.press('Escape')
    with page.expect_download() as dl: P(page, "__potato.run('video.frame')")
    assert dl.value.suggested_filename.startswith('산책 움짤 ') and dl.value.suggested_filename.endswith('초.png')
    page.keyboard.press('Control+z'); assert P(page, SQ + ".out") is None   # 이름도 되돌릴 수 있어요

    # 13. 움짤 불러오기: 장마다 머무는 시간을 지켜요. 빈 영상이면 그 길이에 딱 맞는 초당 장 수로 (평균으로 뭉개지 않게)
    if P(page, "!!window.ImageDecoder"):
        n0 = P(page, SQ + ".scenes.length"); fps0 = P(page, SQ + ".fps")
        with page.expect_file_chooser() as fc: page.click('.vid-bar >> text=영상 불러오기')
        fc.value.set_files(VAR); page.wait_for_function(SQ + ".scenes.length === %d" % (n0 + 3))
        assert P(page, SQ + ".scenes.slice(-3).map(x => x.dur)") == [0.1, 0.1, 1] and P(page, SQ + ".fps") == fps0
        assert P(page, "__potato.video.fitFps([0.1, 0.1, 1])") == 30 and P(page, "__potato.video.fitFps([0.04, 0.04])") == 25 and P(page, "__potato.video.fitFps([0.05, 0.05, 0.05])") == 60
        P(page, "__potato.run('file.new')"); page.wait_for_function("!(__potato.state.project.sequences || []).length")
        with page.expect_file_chooser() as fc: page.click('.vid-bar >> text=영상 불러오기')
        fc.value.set_files(VAR); page.wait_for_function("(__potato.state.project.sequences[0] || { scenes: [] }).scenes.length === 3")
        assert P(page, SQ + ".scenes.map(x => x.dur)") == [0.1, 0.1, 1] and P(page, SQ + ".fps") == 30, P(page, SQ + ".fps")
        # 한 장짜리 GIF·WebP는 움짤이 아니라 보통 그림: 보통 길이(2초) 장면 하나, '영상 장면' 폴더도 만들지 않아요
        b64 = P(page, "(async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const g = c.getContext('2d'); g.fillStyle = '#3a6'; g.fillRect(0, 0, 40, 30); const b = await new Promise(r => c.toBlob(r, 'image/webp', 0.9)); let s = ''; for (const x of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(x); return btoa(s); })()")
        WEBP = os.path.join(D, '한 장.webp'); open(WEBP, 'wb').write(base64.b64decode(b64)); nf = P(page, "__potato.state.project.folders.length")
        for f, n in ((WEBP, 4), (ONE, 5)):
            with page.expect_file_chooser() as fc: page.click('.vid-bar >> text=영상 불러오기')
            fc.value.set_files(f); page.wait_for_function(SQ + ".scenes.length === %d" % n)
        assert P(page, SQ + ".scenes.slice(-2).map(x => x.dur)") == [2, 2] and P(page, "__potato.state.project.folders.length") == nf
        assert P(page, "__potato.state.project.media.slice(-2).map(m => m.folder || null)") == [None, None]
    assert not errs, errs
    br.close()
print('통과')
