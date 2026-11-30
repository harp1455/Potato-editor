# 영상 작업실 시험 2: 시간 막대(장면 안을 눌러 그 자리로, 끌어서 순서·길이, 위 눈금, 확대·축소), 재생 키(← → ↑ ↓ Home End J K L),
# 장면 복제·나누기의 움직임 점, 움짤의 장마다 길이, 오른쪽 칸의 초점(Tab·적는 중 저장), 내보낼 파일 이름
# 2부: 미리보기에서 글자·장면 그림을 끌어 옮기기·키우기·돌리기, 둘째 줄 막대 고르기·끌기, 고른 것만 보이는 오른쪽 칸, 글자 크기·빠른 꾸미기·자막·SRT, 소리 되풀이
# 3부: 움짤 저장(안 움직이는 곳은 한 장으로), 내보내기 창(초당 장 수·색 수·용량 맞추기·예상 용량·형식마다 기억), 영상 크기(4:5·첫 장면 비율·직접),
#      영상을 한 장씩 풀기(구간·초당 장 수, 보관함에 안 쌓임, 클립 장면 풀기), 여러 장면 한꺼번에(빠르기·거꾸로·부메랑·솎기·효과 없이·같은 움짤 고르기), AI 중간 장면 창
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
def gifinfo(p):   # GIF 장 수·전체 길이(초)·가로·세로
    d = open(p, 'rb').read(); i = 13 + (3 * 2 ** ((d[10] & 7) + 1) if d[10] & 0x80 else 0); n = 0; t = 0
    while i < len(d) and d[i] != 0x3B:
        if d[i] == 0x21:
            if d[i + 1] == 0xF9: t += struct.unpack('<H', d[i + 4:i + 6])[0]
            i += 2
        elif d[i] == 0x2C: f = d[i + 9]; i += 10 + (3 * 2 ** ((f & 7) + 1) if f & 0x80 else 0) + 1; n += 1
        else: break
        while d[i]: i += d[i] + 1
        i += 1
    return n, t / 100, struct.unpack('<HH', d[6:10])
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
    assert page.locator('.vid-strip .vid-ins:not([hidden])').count() == 1 and '1번째 자리로' in page.locator('.vid-strip .vid-tip').inner_text(); shot(page, '80-drag')
    page.mouse.up(); assert P(page, SQ + ".scenes.map(x => x.id)") == [ids[1], ids[0], ids[2]] and near(VW()['t'], 1.2, 0.03), VW()
    page.keyboard.press('Control+z'); assert P(page, SQ + ".scenes.map(x => x.id)") == ids
    page.keyboard.press('Control+Shift+z'); assert P(page, SQ + ".scenes.map(x => x.id)") == [ids[1], ids[0], ids[2]]
    # 3. 장면 오른쪽 끝을 끌면 길이가 바뀌고(+60px = 0.75초), 재생 막대 가까이 가면 거기에 붙어요
    b0 = sc(0); page.mouse.move(b0['x'] + b0['width'] - 2, b0['y'] + 30); page.mouse.down(); page.mouse.move(b0['x'] + b0['width'] + 58, b0['y'] + 30, steps=5)
    assert '2.75초' in page.locator('.vid-strip .vid-tip').inner_text(); page.mouse.up()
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
    # ---- 2부: 미리보기에서 바로 고치기, 고른 것만 보이는 오른쪽 칸, 글자 크기·꾸미기·자막, 소리 되풀이 ----
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=나중에 하기')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(PICS); page.wait_for_function("__potato.state.project.media.length === 3")
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.click('.media >> nth=0'); page.click('.media >> nth=2', modifiers=['Shift']); page.click('.vid-bar >> text=고른 그림 넣기'); page.wait_for_timeout(300)
    VW = lambda: P(page, "__potato.video.view()"); sc = lambda i: page.locator('.vid-scene').nth(i).bounding_box()
    R2 = "((t) => { const s = __potato.state.project.sequences[0], c = document.createElement('canvas'); c.width = 150; c.height = 100; const g = c.getContext('2d'); __potato.video.renderSeq(g, s, t, 150, 100); return [...g.getImageData(0, 0, 150, 100).data]; })"
    import math
    # 14. 글자 얹기(T): 넣자마자 보여요 (재생 막대가 다 나타난 때로 가요). 미리보기에서 끌면 옮겨지고 가운데에 붙어요
    b = sc(0); page.mouse.click(b['x'] + b['width'] * 0.25, b['y'] + 30); P(page, R2 + "(0.5)"); page.wait_for_timeout(200); bare = P(page, R2 + "(%f)" % (VW()['t'] + 0.62))
    page.keyboard.press('t'); page.keyboard.type('안녕'); page.keyboard.press('Escape'); o = P(page, SQ + ".overs[0]"); v = VW()
    assert o['fs'] == 8 and 'size' not in o and v['focus'] == {'k': 'over', 'id': o['id']} and near(v['t'], o['t0'] + 0.62, 0.01), (o, v)
    diffpx = lambda a, b: sum(1 for i in range(0, len(a), 4) if abs(a[i] - b[i]) + abs(a[i + 1] - b[i + 1]) + abs(a[i + 2] - b[i + 2]) > 60)
    assert diffpx(P(page, R2 + "(%f)" % v['t']), bare) > 40   # 넣은 그 시각에 글자가 보여요 (예전에는 나타나는 움직임 처음이라 투명했어요)
    B = v['box']; page.mouse.move(B['x'], B['y']); page.mouse.down(); page.mouse.move(B['x'] + 60, B['y'] + 40, steps=5); page.mouse.move(B['x'] + 3, B['y'] + 2, steps=3); page.mouse.up()
    assert (P(page, SQ + ".overs[0].x"), P(page, SQ + ".overs[0].y")) == (50, 50)   # 가운데 가까이 놓으면 가운데에 붙어요
    page.mouse.move(B['x'], B['y']); page.mouse.down(); page.mouse.move(B['x'] + 80, B['y'] + 60, steps=5); page.mouse.up(); o = P(page, SQ + ".overs[0]"); assert o['x'] > 55 and o['y'] > 55, o
    page.keyboard.press('Control+z'); assert P(page, SQ + ".overs[0].x") == 50
    # 위쪽 동그라미를 끌면 돌아가요 (0·90°에 붙고, Shift면 15°씩). 모서리를 끌거나 휠을 굴리면 커져요
    B = VW()['box']; page.mouse.move(B['x'], B['y'] + B['knob']); assert P(page, "document.querySelector('.vid-view').style.cursor") == 'grab'
    page.mouse.down(); page.mouse.move(B['x'] + 120, B['y'] + 2, steps=6); page.mouse.up(); assert P(page, SQ + ".overs[0].rot") == 90
    B = VW()['box']; ky = B['knob']; page.mouse.move(B['x'] - ky, B['y']); page.keyboard.down('Shift'); page.mouse.down(); page.mouse.move(B['x'] - 80, B['y'] - 47, steps=6); page.mouse.up(); page.keyboard.up('Shift')
    r = P(page, SQ + ".overs[0].rot"); assert r % 15 == 0 and r != 90, r
    P(page, "(() => { __potato.state.project.sequences[0].overs[0].rot = 0; __potato.emit(); })()"); page.wait_for_timeout(50)
    B = VW()['box']; cx, cy = B['x'] + B['hw'] + B['m'], B['y'] + B['hh'] + B['m']; page.mouse.move(cx, cy); page.mouse.down(); page.mouse.move(cx + (cx - B['x']) * 0.5, cy + (cy - B['y']) * 0.5, steps=5); page.mouse.up()
    assert near(P(page, SQ + ".overs[0].fs"), 12, 0.3), P(page, SQ + ".overs[0].fs")
    B = VW()['box']; page.mouse.move(B['x'], B['y']); page.mouse.wheel(0, -100); page.wait_for_timeout(500); assert near(P(page, SQ + ".overs[0].fs"), 13.2, 0.3)
    # 움직임 점이 있으면 끈 모습이 그 시각의 점으로 들어가요
    P(page, "(() => { const o = __potato.state.project.sequences[0].overs[0]; o.keys = [{ t: 2, x: 50, y: 50 }]; __potato.emit(); })()"); P(page, "__potato.video.seek(%f)" % (o['t0'] + 1)); page.wait_for_timeout(50)
    B = VW()['box']; page.mouse.move(B['x'], B['y']); page.mouse.down(); page.mouse.move(B['x'] - 70, B['y'], steps=5); page.mouse.up()
    k = P(page, SQ + ".overs[0].keys"); assert len(k) == 2 and any(near(q['t'], 1, 0.01) and q['x'] < 45 for q in k), k
    # 글자 크기는 글자 수와 상관없이 같아요 (예전에는 길수록 작아졌어요). 예전 작업의 크기는 보이는 그대로 옮겨요
    hs = P(page, """(() => { const s = __potato.state.project.sequences[0], hgt = o => { const q = { ...s, scenes: [{ id: 'z', dur: 2 }], overs: [o], caps: [], fx: [], bg: '#000' }, c = document.createElement('canvas'); c.width = 416; c.height = 608; const g = c.getContext('2d'); __potato.video.renderSeq(g, q, 1, 416, 608); const d = g.getImageData(0, 0, 416, 608).data; let y0 = 1e9, y1 = -1; for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] < 80) { const y = (i / 4 / 416) | 0; y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return y1 - y0; };
      const T = t => ({ id: 'a', text: t, color: '#ff0000', sw: 0, t0: 0, dur: 2, x: 50, y: 50, fs: 10, opacity: 1 }), old = { ...T('안녕하세요 반가워요'), size: 60 }; delete old.fs;
      const a = [hgt(T('안녕')), hgt(T('안녕하세요 반가워요')), hgt(T('안녕하세요 반가워요 오늘도'))], h0 = hgt(old); __potato.video.upText(old, { w: 416, h: 608 }); return [a, h0, hgt(old), old.fs > 0 && old.size == null]; })()""")
    assert hs[0][0] == hs[0][1] == hs[0][2] > 20 and abs(hs[1] - hs[2]) <= 1 and hs[3], hs
    # 15. 빈 곳을 누르면 장면 그림을 골라 끌어 옮겨요. 오른쪽 칸의 '그림 자리'와 '원래대로'
    P(page, "(() => { const s = __potato.state.project.sequences[0]; s.overs = []; __potato.emit(); })()"); P(page, "__potato.video.seek(0.5)")
    cvb = page.locator('canvas.vid-view').bounding_box(); page.mouse.move(cvb['x'] + 40, cvb['y'] + 40); page.mouse.down(); page.mouse.move(cvb['x'] + 40 + cvb['width'] * 0.1, cvb['y'] + 40, steps=5); page.mouse.up()
    x0 = P(page, SQ + ".scenes[0]"); assert VW()['sel'] == [x0['id']] and VW()['focus'] is None and near(x0['px'], 10, 0.3) and x0.get('py', 0) == 0, x0   # 세로는 0에 붙어요
    assert float(page.locator('.vid-side input[aria-label="가로"]').input_value()) == round(x0['px'], 1)   # 오른쪽 칸에도 바로
    page.fill('.vid-side input[aria-label="회전"]', '30'); page.keyboard.press('Enter'); page.check('.vid-side input[aria-label="좌우 뒤집기"]'); x0 = P(page, SQ + ".scenes[0]"); assert x0['rot'] == 30 and x0['flip'] is True
    B = VW()['box']; assert B['rot'] == 30 and B['knob'] is not None
    page.click('.vid-side >> text=원래대로'); x0 = P(page, SQ + ".scenes[0]"); assert not any(k in x0 for k in ('px', 'rot', 'flip')), x0
    # 그림 자리를 바꾼 장면도 나누면 끊기지 않아요 (화면 움직임 + 옮기기·돌리기)
    P(page, "(() => { const x = __potato.state.project.sequences[0].scenes[0]; Object.assign(x, { px: 8, zoom: 120, rot: 10, move: 'left', moveAmt: 30 }); __potato.emit(); })()")
    TS = (0.3, 0.99, 1.01, 1.7); before = [P(page, R + "(%f)" % t) for t in TS]; P(page, "__potato.video.seek(1)"); page.locator('.vid-scene').nth(0).focus(); page.keyboard.press('Control+b')
    assert P(page, SQ + ".scenes.length") == 4 and all(same(a, b) for a, b in zip(before, [P(page, R + "(%f)" % t) for t in TS]))
    page.keyboard.press('Control+z')
    # 움직임 점: 이어지는 방식 (일정하게 / 뚝 끊어서)
    v = P(page, "[[{ t: 1, x: 100, e: 'linear' }], [{ t: 1, x: 100 }], [{ t: 1, x: 100, e: 'hold' }]].map(K => +__potato.video.valAt(0, K, 0.25, 'x').toFixed(2))"); assert v == [25, 15.63, 0], v
    page.click('.vid-scene >> nth=1'); page.click('.vid-side >> text=지금 시각에 움직임 점 넣기'); page.select_option('.vid-side select[aria-label="이어지는 방식"]', 'out')
    assert P(page, SQ + ".scenes[1].keys[0].e") == 'out' and 'rot' in P(page, SQ + ".scenes[1].keys[0]")

    # 16. 둘째 줄: 겹치는 글자는 줄을 나눠요. 누르면 그것만 오른쪽 칸에, 끌면 시각, 끝을 끌면 길이 (재생 막대에 붙어요)
    P(page, "__potato.video.seek(0.5)"); page.keyboard.press('Escape'); page.keyboard.press('Escape'); page.keyboard.press('t'); page.keyboard.type('하나'); page.keyboard.press('Escape')
    P(page, "__potato.video.seek(1)"); page.locator('.vid-scene').nth(0).focus(); page.keyboard.press('t'); page.keyboard.type('둘'); page.keyboard.press('Escape')
    tops = P(page, "[...document.querySelectorAll('.vid-chip.over')].map(c => c.style.top)"); assert len(set(tops)) == 2, tops
    page.keyboard.press('Escape'); assert VW()['focus'] is None and page.locator('.vid-side .vid-fhead').count() == 0 and page.locator('.vid-side select[aria-label="영상 크기"]').count() == 1
    assert page.locator('.vid-side .vid-item').count() == 2   # 아무것도 고르지 않으면 넣은 것 목록이 보여요
    one = P(page, SQ + ".overs[0]"); ch = page.locator('.vid-chip[data-id="%s"]' % one['id']).bounding_box(); page.mouse.click(ch['x'] + ch['width'] / 2, ch['y'] + 6)
    assert VW()['focus']['id'] == one['id'] and '하나' in page.locator('.vid-fhead').inner_text() and page.locator('.vid-side textarea[aria-label="얹는 글자"]').count() == 1 and page.locator('.vid-chip.on').count() == 1
    ch = page.locator('.vid-chip.on').bounding_box(); page.mouse.move(ch['x'] + ch['width'] / 2, ch['y'] + 6); page.mouse.down(); page.mouse.move(ch['x'] + ch['width'] / 2 + 80, ch['y'] + 6, steps=6)
    assert '1.50 ~ 4.50' in page.locator('.vid-lane .vid-tip').inner_text(); page.mouse.up(); assert (P(page, SQ + ".overs[0].t0"), P(page, SQ + ".overs[0].dur")) == (1.5, 3)
    P(page, "__potato.video.seek(4)"); ch = page.locator('.vid-chip.on').bounding_box(); page.mouse.move(ch['x'] + ch['width'] - 2, ch['y'] + 6); page.mouse.down(); page.mouse.move(ch['x'] + ch['width'] - 38, ch['y'] + 6, steps=4)
    assert '붙음' in page.locator('.vid-lane .vid-tip').inner_text(); page.mouse.up(); assert P(page, SQ + ".overs[0].dur") == 2.5   # 4초(재생 막대)에 붙어요
    ch = page.locator('.vid-chip.on').bounding_box(); page.mouse.move(ch['x'] + 2, ch['y'] + 6); page.mouse.down(); page.mouse.move(ch['x'] + 42, ch['y'] + 6, steps=4); page.keyboard.down('Alt'); page.mouse.move(ch['x'] + 41, ch['y'] + 6); page.keyboard.up('Alt'); page.mouse.up()
    assert (P(page, SQ + ".overs[0].t0"), P(page, SQ + ".overs[0].dur")) == (1.99, 2.01), P(page, SQ + ".overs[0]")
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); assert (P(page, SQ + ".overs[0].t0"), P(page, SQ + ".overs[0].dur")) == (1.5, 3)
    # 두 번 누르면 글자 칸에 바로 적을 수 있어요. Ctrl+D 복제, Delete 지우기 (장면은 그대로)
    ch = page.locator('.vid-chip.on').bounding_box(); page.mouse.dblclick(ch['x'] + ch['width'] / 2, ch['y'] + 6); page.wait_for_function("document.activeElement.getAttribute('aria-label') === '얹는 글자'", timeout=3000)
    page.keyboard.press('Escape'); n = P(page, SQ + ".scenes.length"); page.keyboard.press('Control+d'); assert P(page, SQ + ".overs.length") == 3 and P(page, SQ + ".overs[1].text") == '하나' and VW()['focus']['id'] == P(page, SQ + ".overs[1].id")
    page.keyboard.press('Delete'); assert P(page, SQ + ".overs.length") == 2 and P(page, SQ + ".scenes.length") == n and VW()['focus'] is None
    # 오른쪽 단추 메뉴: 막대 위에서는 그것의 일, 미리보기 빈 곳에서는 '여기에 글자 얹기'
    ch = page.locator('.vid-chip.over').first.bounding_box(); page.mouse.click(ch['x'] + 6, ch['y'] + 6, button='right'); assert '이 부분 재생' in page.locator('.menu').inner_text(); page.keyboard.press('Escape')
    cvb = page.locator('canvas.vid-view').bounding_box(); P(page, "__potato.video.seek(2.5)"); page.mouse.click(cvb['x'] + cvb['width'] * 0.2, cvb['y'] + cvb['height'] * 0.3, button='right'); page.click('.menu-item >> text=여기에 글자 얹기')
    o = P(page, SQ + ".overs.at(-1)"); assert near(o['x'], 20, 1) and near(o['y'], 30, 1), o
    page.keyboard.press('Escape'); shot(page, '83-lane')

    # 17. 빠른 꾸미기: 누르면 모양과 움직임이 한 번에 바뀌고, 그 부분을 재생한 뒤 글자가 보이는 채로 멈춰요
    page.click('.vid-side summary >> text=빠른 꾸미기'); page.click('.vid-side .vid-pre >> text=네온 사인'); o = P(page, SQ + ".overs.at(-1)")
    assert o['tfx'] == 'neon' and o['glow'] > 0 and o['ain']['n'] == 'fadeIn' and near(o['x'], 20, 1) and o['fs'] == 8 and VW()['playing'], (o, VW())
    page.wait_for_function("!__potato.video.view().playing", timeout=8000); t = VW()['t']; assert o['t0'] + 0.5 <= t < o['t0'] + o['dur'], (t, o)
    assert page.locator('.vid-side details[open] .vid-pre').count() == 1   # 접은 칸은 열어 둔 그대로
    page.select_option('.vid-side select[aria-label="글꼴"]', index=3); assert 'Batang' in P(page, SQ + ".overs.at(-1).font")
    P(page, "__potato.run('video.addStyled')"); page.click('.dlg .vid-pre >> text=타자기 자막'); o = P(page, SQ + ".overs.at(-1)"); assert o['text'] == '타자기 자막' and o['per'] == 'type' and o['box'] is True
    page.wait_for_function("!__potato.video.view().playing", timeout=8000)

    # 18. 자막: 크기·색·상자, 미리보기에서 위로 끌면 '위'로. 장면마다 자막, SRT 저장·불러오기
    P(page, "(() => { const s = __potato.state.project.sequences[0]; s.overs = []; __potato.emit(); })()"); P(page, "__potato.video.seek(0.5)")
    page.click('.vid-side >> text=지금 시각에 자막 넣기'); page.keyboard.type('아래 자막'); page.keyboard.press('Escape'); c0 = P(page, R2 + "(0.6)")
    page.fill('.vid-side input[aria-label="크기"]', '9'); page.keyboard.press('Tab'); page.check('.vid-side input[aria-label="뒤에 상자"]'); c = P(page, SQ + ".caps[0]"); assert c['size'] == 9 and c['box'] is True and diffpx(c0, P(page, R2 + "(0.6)")) > 40
    B = VW()['box']; page.mouse.move(B['x'], B['y']); page.mouse.down(); page.mouse.move(B['x'], cvb['y'] + 30, steps=6); page.mouse.up(); assert P(page, SQ + ".caps[0].pos") == 'top'
    page.click('.vid-side >> text=장면마다 자막'); cs = P(page, SQ + ".caps.map(c => [c.text, c.t0, c.dur, c.size, !!c.box])"); assert cs[1:] == [['자막 1', 0, 2, 9, True], ['자막 2', 2, 2, 9, True], ['자막 3', 4, 2, 9, True]], cs
    with page.expect_download() as dl: page.click('.vid-side >> text=SRT로 저장')
    txt = open(dl.value.path(), encoding='utf-8-sig').read(); assert dl.value.suggested_filename.endswith('.srt') and txt.startswith('1\n00:00:00,000 --> 00:00:02,000\n자막 1\n') and '00:00:00,500 --> 00:00:02,500\n아래 자막' in txt, txt
    srt = os.path.join(D, '번역.srt'); open(srt, 'w', encoding='utf-8').write('﻿1\r\n00:00:00,500 --> 00:00:01,800\r\n<i>안녕</i> 친구\r\n\r\n2\r\n00:00:02.000 --> 00:00:03.250\r\n둘째 줄\r\n두 줄\r\n')
    with page.expect_file_chooser() as fc: page.click('.vid-side >> text=SRT 불러오기')
    fc.value.set_files(srt); page.wait_for_function(SQ + ".caps.length === 6"); assert P(page, SQ + ".caps.slice(-2).map(c => [c.text, c.t0, c.dur])") == [['안녕 친구', 0.5, 1.3], ['둘째 줄\n두 줄', 2, 1.25]]

    # 19. 소리: 짧으면 되풀이 · 전체 길이에 깔기 · 막대 끌기 (왼쪽 끝을 끌면 소리 시작 자리도 같이)
    import math as _m
    wav = os.path.join(D, '1초.wav'); n = 24000; pcm = b''.join(struct.pack('<h', int(8000 * _m.sin(i * 0.05))) for i in range(n))
    open(wav, 'wb').write(b'RIFF' + struct.pack('<I', 36 + len(pcm)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, 24000, 48000, 2, 16) + b'data' + struct.pack('<I', len(pcm)) + pcm)
    with page.expect_file_chooser() as fc: page.click('.vid-side >> text=소리 파일 넣기')
    fc.value.set_files(wav); page.wait_for_function("(__potato.state.project.sequences[0].audios || []).length === 1"); page.wait_for_function("document.querySelector('.vid-chip.aud') && document.querySelector('.vid-chip.aud').offsetWidth > 70")
    assert VW()['focus']['k'] == 'aud' and near(page.locator('.vid-chip.aud').bounding_box()['width'], 80, 2)
    MIX = "(async () => { const s = __potato.state.project.sequences[0], b = await __potato.video.mixAudio(s, 6), d = b.getChannelData(0), at = t => { let m = 0; for (let i = Math.round(t * 48000); i < Math.round(t * 48000) + 4800; i++) m = Math.max(m, Math.abs(d[i])); return m > 0.05; }; return [0.2, 1.5, 3.5, 5.5].map(at); })()"
    assert P(page, MIX) == [True, False, False, False]
    page.check('.vid-side input[aria-label="소리가 짧으면 되풀이"]'); assert near(page.locator('.vid-chip.aud').bounding_box()['width'], 480, 2) and P(page, MIX) == [True, True, True, True]
    ch = page.locator('.vid-chip.aud').bounding_box(); page.mouse.move(ch['x'] + ch['width'] - 2, ch['y'] + 5); page.mouse.down(); page.mouse.move(ch['x'] + ch['width'] - 162, ch['y'] + 5, steps=5); page.mouse.up()
    assert P(page, SQ + ".audios[0].span") == 4 and P(page, MIX) == [True, True, True, False]
    P(page, "(() => { const a = __potato.state.project.sequences[0].audios[0]; a.t0 = 2; delete a.loop; delete a.span; __potato.emit(); })()"); page.click('.vid-side >> text=전체 길이에 깔기')
    a = P(page, SQ + ".audios[0]"); assert a['t0'] == 0 and a['loop'] is True and 'span' not in a, a
    page.uncheck('.vid-side input[aria-label="소리가 짧으면 되풀이"]'); ch = page.locator('.vid-chip.aud').bounding_box(); page.mouse.move(ch['x'] + 1, ch['y'] + 5); page.mouse.down(); page.mouse.move(ch['x'] + 21, ch['y'] + 5, steps=4); page.mouse.up()
    a = P(page, SQ + ".audios[0]"); assert (a['t0'], a['from']) == (0.25, 0.25) and 'loop' not in a, a
    shot(page, '84-sound')

    # ---- 3부 ----
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=나중에 하기')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(PICS[:2]); page.wait_for_function("__potato.state.project.media.length === 2")
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.click('.media >> nth=0'); page.click('.media >> nth=1', modifiers=['Shift']); page.click('.vid-bar >> text=고른 그림 넣기'); page.wait_for_function("__potato.state.bitmaps.size >= 2")
    VW = lambda: P(page, "__potato.video.view()"); size = lambda: P(page, "[%s.w, %s.h]" % (SQ, SQ)); toasts = lambda: ' '.join(page.locator('.toast').all_inner_texts())
    SIZE = '.vid-side select[aria-label="영상 크기"]'
    # 20. 영상 크기: 세로 4:5, 첫 장면 비율(긴 쪽 N, 한 번 바꿔도 돌아갈 수 있어요), 직접 넣기(짝수로)
    page.locator(SIZE).select_option(label='세로 4:5 (1080 × 1350)'); assert size() == [1080, 1350]
    page.locator(SIZE).select_option(label='첫 장면 비율 · 긴 쪽 1080'); assert size() == [1080, 720]
    page.locator(SIZE).select_option(label='직접 넣기…'); page.wait_for_selector('.dlg >> text=영상 크기 직접 넣기')
    page.fill('.dlg input[aria-label="가로"]', '1001'); page.fill('.dlg input[aria-label="세로"]', '777'); page.keyboard.press('Enter'); assert size() == [1002, 778]
    page.keyboard.press('Control+z'); assert size() == [1080, 720]

    # 21. 움짤은 안 움직이는 곳을 한 장으로 합쳐요 (8.x처럼): 그림 두 장 × 2초 → GIF·WebP 모두 2장, 길이는 4초 그대로 (예전에는 96장을 다 넣어 수십 배 컸어요)
    DEC = "(async b => { const d = new ImageDecoder({ data: await b.arrayBuffer(), type: b.type }); await d.tracks.ready; await d.completed.catch(() => {}); const n = d.tracks.selectedTrack.frameCount; let t = 0; for (let i = 0; i < n; i++) { const r = await d.decode({ frameIndex: i }); t += r.image.duration; r.image.close(); } return [n, Math.round(t / 1e4) / 100]; })"
    ENC = "(async ([fmt, merge]) => { const s = __potato.state.project.sequences[0], src = { W: s.w, H: s.h, fps: s.fps, total: 4, render: (g, t, w, h) => __potato.video.renderSeq(g, s, t, w, h) }, b = await __potato.enc.encodeRender(src, fmt, { size: 400, merge }, () => {}); return [b.size, b.frames, ...await " + DEC + "(b)]; })"
    gm = P(page, ENC + "(['gif', true])"); gu = P(page, ENC + "(['gif', false])"); wm = P(page, ENC + "(['webp', true])")
    assert gm[1:] == [2, 2, 4.0] and wm[1:] == [2, 2, 4.0] and gu[1:3] == [96, 96] and gm[0] * 20 < gu[0], (gm, gu, wm)
    P(page, "(() => { %s.scenes[1].fade = 0.5; __potato.emit(); })()" % SQ); gf = P(page, ENC + "(['gif', true])"); assert 6 < gf[1] < 20 and gf[3] == 4.0, gf   # 겹쳐 바뀌는 동안만 여러 장
    P(page, "(() => { delete %s.scenes[1].fade; __potato.emit(); })()" % SQ)
    # 같은 장이 이어지는 캐릭터 움직임(장면 묶음)도 합쳐요
    fr = P(page, "(async () => { const fr = [0, 0, 0, 1, 1, 2].map(k => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const g = c.getContext('2d'); g.fillStyle = ['#f00', '#0f0', '#00f'][k]; g.fillRect(0, 0, 40, 30); return c; }); const b = await __potato.enc.encodeFrames(fr, 'webp', { fps: 6 }); return [b.frames, ...await " + DEC + "(b)]; })()")
    assert fr == [3, 3, 1.0], fr

    # 22. 내보내기 창: GIF는 긴 쪽 800이 기본, 초당 장 수·색 수·색 경계 부드럽게·용량 맞추기·예상 용량. 고른 것은 형식마다 기억해요
    page.keyboard.press('Control+e'); page.wait_for_selector('.dlg >> text=영상 내보내기'); page.click('.choice-item >> text=움짤 (GIF)')
    assert page.input_value('.dlg select[aria-label="크기"]') == '800' and '800 × 533' in page.locator('.dlg .vid-exp').inner_text()
    page.select_option('.dlg select[aria-label="초당 장 수"]', '12'); page.select_option('.dlg select[aria-label="색 수"]', '64'); page.uncheck('.dlg input[aria-label="색 경계 부드럽게"]')
    assert '초당 12장' in page.locator('.dlg .vid-exp').inner_text() and '많아야 48장' in page.locator('.dlg .vid-exp').inner_text()
    page.click('.dlg >> text=예상 용량 보기'); page.wait_for_function("/예상 약 .+ \\(2장\\)/.test(document.querySelector('.vid-est').textContent)", timeout=20000); shot(page, '85-export')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
    g1 = dl.value.path(); n, t, wh = gifinfo(g1); assert (n, t, wh) == (2, 4.0, (800, 533)) and dl.value.suggested_filename.endswith('.gif'), (n, t, wh)
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => /2장\\)/.test(t.textContent))")
    ex = P(page, "__potato.settings.get('videoExport')"); assert ex['fmt'] == 'gif' and (ex['gif']['fps'], ex['gif']['colors'], ex['gif']['dither']) == (12, 64, False), ex
    # 다시 열면 GIF와 고른 값이 그대로. 용량 맞추기: 정한 크기보다 크면 줄여서 다시 만들어요
    page.keyboard.press('Control+e'); page.wait_for_selector('.dlg >> text=영상 내보내기')
    assert page.locator('.choice-item.on').inner_text().startswith('움짤 (GIF)') and page.input_value('.dlg select[aria-label="색 수"]') == '64' and not page.is_checked('.dlg input[aria-label="색 경계 부드럽게"]')
    s1 = os.path.getsize(g1); page.fill('.dlg input[aria-label^="용량 맞추기"]', str(round(s1 * 0.5 / 1048576, 4))); page.keyboard.press('Tab')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
    s2 = os.path.getsize(dl.value.path()); n2, t2, wh2 = gifinfo(dl.value.path()); assert s2 <= s1 * 0.5 and t2 == 4.0 and wh2[0] < 800, (s1, s2, wh2)
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('용량에 맞추려고 크기를'))")
    P(page, "__potato.settings.set('videoExport', { ...__potato.settings.get('videoExport'), gif: { ...__potato.settings.get('videoExport').gif, mb: 0 } })")
    # 소리가 있으면: 움짤 창에 '소리는 들어가지 않아요', MP4에 소리를 못 넣으면 알려 줘요
    with page.expect_file_chooser() as fc: page.click('.vid-side >> text=소리 파일 넣기')
    fc.value.set_files(os.path.join(D, '1초.wav')); page.wait_for_function("(%s.audios || []).length === 1" % SQ)
    page.keyboard.press('Control+e'); page.wait_for_selector('.dlg >> text=영상 내보내기'); assert '소리는 움짤에 들어가지 않아요' in page.locator('.dlg').inner_text()
    if P(page, "__potato.enc.canMp4() && typeof AudioEncoder !== 'undefined'"):
        page.click('.choice-item >> text=영상 (MP4)'); assert '소리는 움짤에' not in page.locator('.dlg').inner_text() and 'Mbps' in page.locator('.vid-est').inner_text()
        P(page, "(() => { window.__aeOk = AudioEncoder.isConfigSupported; AudioEncoder.isConfigSupported = async () => ({ supported: false }); })()")
        with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
        page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('소리를 넣지 못해서'))"); P(page, "(() => { AudioEncoder.isConfigSupported = window.__aeOk; })()")
    else: page.keyboard.press('Escape')
    P(page, "(() => { delete %s.audios; __potato.emit(); })()" % SQ)

    # 23. 영상을 한 장씩 풀기: 구간·초당 장 수·크기를 묻고, 풀어 낸 장은 보관함에 쌓이지 않아요. 넣은 장면은 한 묶음으로 골라져 있어요
    if P(page, "__potato.enc.canMp4()"):
        b64 = P(page, "(async () => { const fr = Array.from({ length: 48 }, (_, i) => { const c = document.createElement('canvas'); c.width = 160; c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#246'; g.fillRect(0, 0, 160, 120); g.fillStyle = '#fc3'; g.fillRect(i * 2, 40, 30, 30); return c; }); const b = await __potato.enc.encodeFrames(fr, 'mp4', { fps: 24 }); let s = ''; for (const x of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(x); return btoa(s); })()")
        MP4 = os.path.join(D, '움직임.mp4'); open(MP4, 'wb').write(base64.b64decode(b64)); n0 = P(page, SQ + ".scenes.length"); m0 = page.locator('.media').count()
        with page.expect_file_chooser() as fc: P(page, "__potato.run('video.importFrames')")
        fc.value.set_files(MP4); page.wait_for_selector('.dlg >> text=영상을 한 장씩 장면으로')
        page.fill('.dlg input[aria-label="끝 (초)"]', '1'); page.select_option('.dlg select[aria-label="초당 장 수"]', '12'); assert '12장이 장면으로 들어가요' in page.locator('.dlg').inner_text(); shot(page, '86-frames')
        page.click('.dlg-foot >> text=불러오기'); page.wait_for_function(SQ + ".scenes.length === %d" % (n0 + 12), timeout=30000)
        new = P(page, SQ + ".scenes.slice(-12)"); assert len({x['grp'] for x in new}) == 1 and all(near(x['dur'], 1 / 12, 1e-6) for x in new) and sorted(VW()['sel']) == sorted(x['id'] for x in new)
        assert page.locator('.media').count() == m0 and P(page, "__potato.state.project.media.filter(m => m.hidden).length") == 12
        # 클립 장면을 한 장씩 풀기: 그 장면이 쓰던 구간으로 시작하고, 그 자리에 바꿔 넣어요. 되돌리면 클립이 돌아와요
        with page.expect_file_chooser() as fc: page.click('.vid-bar >> text=영상 불러오기')
        fc.value.set_files(MP4); page.wait_for_function(SQ + ".scenes.length === %d" % (n0 + 13), timeout=30000)
        P(page, "(() => { const x = %s.scenes.at(-1); x.from = 0.5; x.dur = 1; __potato.emit(); })()" % SQ)
        page.locator('.vid-scene').nth(n0 + 12).click(button='right'); page.click('.menu >> text=이 영상 장면을 한 장씩 풀기'); page.wait_for_selector('.dlg >> text=영상을 한 장씩 장면으로')
        assert (page.input_value('.dlg input[aria-label="시작 (초)"]'), page.input_value('.dlg input[aria-label="끝 (초)"]')) == ('0.5', '1.5')
        page.select_option('.dlg select[aria-label="초당 장 수"]', '12'); page.click('.dlg-foot >> text=불러오기'); page.wait_for_function("!%s.scenes.some(x => x.clip)" % SQ, timeout=30000)
        assert P(page, SQ + ".scenes.length") == n0 + 24 and P(page, SQ + ".scenes.at(-1).grp") == P(page, SQ + ".scenes.at(-12).grp") != new[0]['grp']
        page.keyboard.press('Control+z'); assert P(page, SQ + ".scenes.at(-1).clip") and P(page, SQ + ".scenes.length") == n0 + 13
    else: print('이 브라우저는 MP4를 만들 수 없어 영상 한 장씩 풀기 시험을 건너뛰었어요')

    # 24. 여러 장면 한꺼번에 (8.x처럼): 같은 움짤 장면 모두 고르기, 빠르기(길이 비율대로), 거꾸로, 부메랑, 반으로 솎기, 효과 없이
    P(page, "(() => { %s.scenes.splice(2); __potato.emit(); })()" % SQ)
    with page.expect_file_chooser() as fc: page.click('.vid-bar >> text=영상 불러오기')
    fc.value.set_files(VAR); page.wait_for_function(SQ + ".scenes.length === 5"); G = P(page, SQ + ".scenes.slice(2).map(x => x.id)")
    page.click('.vid-scene >> nth=3'); assert VW()['sel'] == [G[1]]; page.click('.vid-side >> text=같은 움짤 장면 모두 고르기 (3장)'); assert sorted(VW()['sel']) == sorted(G)
    durs = lambda: P(page, SQ + ".scenes.slice(2).map(x => +x.dur.toFixed(4))"); order = lambda: P(page, SQ + ".scenes.slice(2).map(x => x.id)")
    P(page, "(() => { %s.scenes[2].keys = [{ t: 0.1, zoom: 150 }]; %s.scenes[3].fade = 0.08; __potato.emit(); })()" % (SQ, SQ))
    page.click('.vid-side .vid-brow:has-text("빠르기") >> text=2배'); assert durs() == [0.05, 0.05, 0.5] and P(page, SQ + ".scenes[2].keys[0].t") == 0.05 and P(page, SQ + ".scenes[3].fade") == 0.04
    page.keyboard.press('Control+z'); page.click('.vid-side .vid-brow:has-text("빠르기") >> text=0.5배'); assert durs() == [0.2, 0.2, 2]; page.keyboard.press('Control+z'); assert durs() == [0.1, 0.1, 1]
    page.click('.vid-side button:text-is("거꾸로")'); assert order() == G[::-1]; page.keyboard.press('Control+z'); assert order() == G
    md = lambda: P(page, SQ + ".scenes.slice(2).map(x => x.mediaId)"); M = md()
    page.click('.vid-side button:text-is("부메랑")'); assert md() == M + [M[1]] and order()[:3] == G and order()[3] not in G; page.keyboard.press('Control+z')
    page.click('.vid-side button:text-is("반으로 솎기")'); assert order() == [G[0], G[2]] and durs() == [0.2, 1]; page.keyboard.press('Control+z')
    assert len(VW()['sel']) == 2; page.click('.vid-side >> text=같은 움짤 장면 모두 고르기 (3장)'); assert sorted(VW()['sel']) == sorted(G)   # 솎아서 빠진 장은 되돌려도 고른 것에서 빠져 있어요
    P(page, "(() => { for (const x of %s.scenes.slice(2)) { x.move = 'in'; x.trans = 'gl:*'; x.fade = 0.3; } __potato.emit(); })()" % SQ)
    page.click('.vid-side button:text-is("효과 없이")'); assert P(page, SQ + ".scenes.slice(2).every(x => !x.move && !x.trans && !x.fade)")
    page.locator('.vid-scene').nth(2).click(button='right'); mt = page.locator('.menu').inner_text()
    assert '고른 장면 3개 한꺼번에' in mt and '빠르기 바꾸기' in mt and '부메랑' in mt and '반으로 솎기' in mt and 'AI 중간 장면' in mt; page.keyboard.press('Escape')
    P(page, "__potato.run('video.speed')"); page.wait_for_selector('.dlg >> text=고른 장면 빠르기'); page.fill('.dlg input[aria-label="몇 배 빠르게"]', '4'); page.keyboard.press('Enter'); assert durs() == [0.025, 0.025, 0.25]; page.keyboard.press('Control+z')
    shot(page, '87-batch')

    # 25. AI 중간 장면 창: 어디를(이 장면 사이·같은 움짤·고른 장면·모두) · 몇 배로(2·4·8) · 길이(그대로·느리게). 그림이 확 바뀌는 곳은 미리 세어 알려 줘요
    page.click('.vid-side .vid-brow:has-text("AI 중간") >> text=4배'); page.wait_for_selector('.dlg >> text=AI 중간 장면')
    ks = page.locator('.dlg select[aria-label="어디를"] option').all_inner_texts(); assert any('이 움짤·영상 장면들 (3장)' in k for k in ks) and any('고른 장면들 (3장)' in k for k in ks) and any('모든 장면 사이 (5장)' in k for k in ks), ks
    assert page.input_value('.dlg select[aria-label="어디를"]') == 'pick' and page.input_value('.dlg select[aria-label="몇 배로"]') == '4'
    page.wait_for_function("/이을 곳 2곳 → 새 장면 약 6장 .*그림이 확 바뀌는 2곳은 건너뛰어요/.test(document.querySelector('.dlg .panel-note').textContent)")   # 빨강·초록·파랑 장은 서로 다른 그림
    page.select_option('.dlg select[aria-label="몇 배로"]', '8'); page.select_option('.dlg select[aria-label="어디를"]', 'all'); page.wait_for_function("/이을 곳 4곳 → 새 장면 약 28장/.test(document.querySelector('.dlg .panel-note').textContent)")
    shot(page, '88-interp'); page.click('.dlg-foot >> text=취소')
    assert P(page, "(() => { const c = n => { const x = document.createElement('canvas'); x.width = 64; x.height = 48; const g = x.getContext('2d'); g.fillStyle = '#58a'; g.fillRect(0, 0, 64, 48); g.fillStyle = '#fff'; g.fillRect(10 + n, 10, 20, 20); g.fillRect(0, 40, 64, 8); return x; }, d = document.createElement('canvas'); d.width = 64; d.height = 48; d.getContext('2d').fillStyle = '#f00'; d.getContext('2d').fillRect(0, 0, 64, 48); return [__potato.video.cutBetween(c(0), c(2)), __potato.video.cutBetween(c(0), d)]; })()") == [False, True]
    assert not errs, errs
    br.close()
print('통과')
