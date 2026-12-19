# 영상 작업실 시험 2: 시간 막대(장면 안을 눌러 그 자리로, 끌어서 순서·길이, 위 눈금, 확대·축소), 재생 키(← → ↑ ↓ Home End J K L),
# 장면 복제·나누기의 움직임 점, 움짤의 장마다 길이, 오른쪽 칸의 초점(Tab·적는 중 저장), 내보낼 파일 이름
# 2부: 미리보기에서 글자·장면 그림을 끌어 옮기기·키우기·돌리기, 둘째 줄 막대 고르기·끌기, 고른 것만 보이는 오른쪽 칸, 글자 크기·빠른 꾸미기·자막·SRT, 소리 되풀이
# 3부: 움짤 저장(안 움직이는 곳은 한 장으로), 내보내기 창(초당 장 수·색 수·용량 맞추기·예상 용량·형식마다 기억), 영상 크기(4:5·첫 장면 비율·직접),
#      영상을 한 장씩 풀기(구간·초당 장 수, 보관함에 안 쌓임, 클립 장면 풀기), 여러 장면 한꺼번에(빠르기·거꾸로·부메랑·솎기·효과 없이·같은 움짤 고르기), AI 중간 장면 창
# 4부: Ctrl+O·끌어 놓기로 컴퓨터 파일 넣기, 넘김 고르기 창(◇·미리보기 칸·찾기·밀기·번쩍·새 장면 넘김), 효과 넣기 창(빠른 묶음·카메라 이름·날짜·되풀이·크기),
#      움직임 장면(캐릭터 움직임 한 칸·되풀이·나누기·빠르기·풀기·묶기), 컷 페이지·그림판을 장면으로, AI 더빙(줄마다 목소리·가져오기·소리 줄에 넣기), 장면을 AI 영상으로
import base64, datetime, math, os, struct, sys, tempfile, wave, zlib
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
WAV = os.path.join(D, '삐.wav'); _w = wave.open(WAV, 'wb'); _w.setnchannels(1); _w.setsampwidth(2); _w.setframerate(8000); _w.writeframes(b''.join(struct.pack('<h', int(8000 * math.sin(i / 8))) for i in range(8000))); _w.close()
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
LAB_ON = "window.__poteLab = { omni: true, dub: true, vsub: true, character: true, draft: true, editByText: true }"   # 저장 공간은 건드리지 않아요 (다시 열 때 설정을 덮어쓰지 않게)
with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); page.add_init_script(LAB_ON)
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="아니요"')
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
        assert P(page, "(() => { const v = __potato.video.view(); return %s.scenes.filter(x => v.sel.includes(x.id)).map(x => x.dur); })()" % SQ) == [0.1, 0.1, 1] and P(page, SQ + ".fps") == fps0   # 고른 장면 뒤에 들어가요 (넣은 장면을 골라 둬요)
        assert P(page, "__potato.video.fitFps([0.1, 0.1, 1])") == 30 and P(page, "__potato.video.fitFps([0.04, 0.04])") == 25 and P(page, "__potato.video.fitFps([0.05, 0.05, 0.05])") == 60
        P(page, "__potato.run('file.new')"); page.check('.dlg input[name=npRoom][value=video]'); page.click('.dlg-foot >> text=만들기')   # 새 작업 창에서 영상 작업실로 시작해요
        page.wait_for_function("!(__potato.state.project.sequences || []).length")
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
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); page.add_init_script(LAB_ON); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="아니요"')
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
    page.keyboard.press('Escape'); page.wait_for_timeout(100); assert VW()['focus'] is None and page.locator('.vid-side .vid-fhead').count() == 0 and page.locator('.vid-side select[aria-label="영상 크기"]').count() == 1
    assert page.locator('.vid-side .vid-item').count() == 2   # 아무것도 고르지 않으면 넣은 것 목록이 보여요
    one = P(page, SQ + ".overs[0]"); ch = page.locator('.vid-chip[data-id="%s"]' % one['id']).bounding_box(); page.mouse.click(ch['x'] + ch['width'] / 2, ch['y'] + 6)
    assert VW()['focus']['id'] == one['id'] and '하나' in page.locator('.vid-fhead').inner_text() and page.locator('.vid-side textarea[aria-label="얹는 글자"]').count() == 1 and page.locator('.vid-chip.on').count() == 1
    ch = page.locator('.vid-chip.on').bounding_box(); page.mouse.move(ch['x'] + ch['width'] / 2, ch['y'] + 6); page.mouse.down(); page.mouse.move(ch['x'] + ch['width'] / 2 + 80, ch['y'] + 6, steps=6)
    assert '1.50 ~ 4.50' in page.locator('.vid-lane .vid-tip:not([hidden])').inner_text(); page.mouse.up(); assert (P(page, SQ + ".overs[0].t0"), P(page, SQ + ".overs[0].dur")) == (1.5, 3)
    P(page, "__potato.video.seek(4)"); ch = page.locator('.vid-chip.on').bounding_box(); page.mouse.move(ch['x'] + ch['width'] - 2, ch['y'] + 6); page.mouse.down(); page.mouse.move(ch['x'] + ch['width'] - 38, ch['y'] + 6, steps=4)
    assert '붙음' in page.locator('.vid-lane .vid-tip:not([hidden])').inner_text(); page.mouse.up(); assert P(page, SQ + ".overs[0].dur") == 2.5   # 4초(재생 막대)에 붙어요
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

    # 18. 자막: 크기·색·상자, 미리보기에서 위로 끌면 위쪽으로. 장면마다 자막, SRT 저장·불러오기
    P(page, "(() => { const s = __potato.state.project.sequences[0]; s.overs = []; __potato.emit(); })()"); P(page, "__potato.video.seek(0.5)")
    page.click('.vid-side >> text=지금 시각에 자막 넣기'); page.keyboard.type('아래 자막'); page.keyboard.press('Escape'); c0 = P(page, R2 + "(0.6)")
    page.fill('.vid-side input[aria-label="크기"]', '9'); page.keyboard.press('Tab'); page.check('.vid-side input[aria-label="뒤에 상자"]'); c = P(page, SQ + ".caps[0]"); assert c['size'] == 9 and c['box'] is True and diffpx(c0, P(page, R2 + "(0.6)")) > 40
    B = VW()['box']; page.mouse.move(B['x'], B['y']); page.mouse.down(); page.mouse.move(B['x'], cvb['y'] + 30, steps=6); page.mouse.up(); c = P(page, SQ + ".caps[0]"); assert c.get('pos') == 'top' or (c.get('y') is not None and c['y'] < 30), c   # 끌면 그 자리로(위 기본 자리 근처면 붙음)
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
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); page.add_init_script(LAB_ON); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="아니요"')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(PICS[:2]); page.wait_for_function("__potato.state.project.media.length === 2")
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.click('.media >> nth=0'); page.click('.media >> nth=1', modifiers=['Shift']); page.click('.vid-bar >> text=고른 그림 넣기'); page.wait_for_function(SQ + " && " + SQ + ".scenes.length === 2")   # 장면 그림은 보일 때 풀어요 (미리 다 풀지 않아요)
    page.keyboard.press('Escape')   # 넣은 장면은 골라 둬요. 고르기를 풀면 오른쪽 칸이 영상 설정이에요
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
    ENC = "(async ([fmt, merge]) => { const s = __potato.state.project.sequences[0]; await Promise.all(s.scenes.map(x => __potato.store.ensureBitmap(x.mediaId))); const src = { W: s.w, H: s.h, fps: s.fps, total: 4, render: (g, t, w, h) => __potato.video.renderSeq(g, s, t, w, h) }; const b = await __potato.enc.encodeRender(src, fmt, { size: 400, merge }, () => {}); return [b.size, b.frames, ...await " + DEC + "(b)]; })"
    P(page, "(() => { %s.scenes.forEach(x => { delete x.fade; delete x.trans; }); __potato.emit(); })()" % SQ)   # 새 장면은 서서히 0.4초로 들어와요 (8.x처럼). 여기서는 넘김 없이 재요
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

    # ---- 4부 ----
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); page.add_init_script(LAB_ON); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="아니요"'); page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room'); page.wait_for_timeout(300)
    VW = lambda: P(page, "__potato.video.view()"); toasts = lambda: ' '.join(page.locator('.toast').all_inner_texts())
    # 26. Ctrl+O: 컴퓨터의 그림·소리 파일을 바로 장면·소리 줄로 (8.x처럼). 새 장면은 서서히 0.4초로 넘어오고, 맨 앞 장면은 넘김이 없어요
    with page.expect_file_chooser() as fc: page.keyboard.press('Control+o')
    fc.value.set_files([PICS[0], PICS[1], WAV]); page.wait_for_function(SQ + " && " + SQ + ".scenes.length === 2 && (" + SQ + ".audios || []).length === 1")
    assert P(page, SQ + ".scenes.map(x => [x.dur, x.fade || 0, x.trans || ''])") == [[2, 0, ''], [2, 0.4, '']] and P(page, SQ + ".audios[0].name") == '삐.wav'
    assert P(page, "__potato.state.project.media.filter(m => !m.hidden).length") == 2 and P(page, "__potato.video.ntrOf(%s)" % SQ) == {'k': '', 'd': 0.4}
    # 27. 넘김 고르기: 장면 사이 ◇를 누르면 앞뒤 장면으로 움직이는 미리보기 칸이 떠요. 한글 이름으로 찾고, 누르면 바로 들어가요
    assert page.locator('.vid-trm').count() == 1 and page.locator('.vid-trm.on').count() == 1
    page.locator('.vid-trm').first.click(); page.wait_for_selector('.dlg >> text=장면 넘김 고르기'); assert VW()['sel'] == [P(page, SQ + ".scenes[1].id")]
    names = page.locator('.vid-trt').all_inner_texts(); assert len(names) > 150 and all(n in names for n in ['바로 넘기기', '서서히 바뀌기', '옆으로 밀기', '위로 밀기', '번쩍', '물결 닦기', '확대하며 왼쪽으로']), len(names)
    assert not any(n.isascii() for n in names), [n for n in names if n.isascii()]   # 영어 이름만 있는 넘김이 없어요
    page.fill('.dlg input[aria-label="넘김 찾기"]', '밀기'); vis = page.locator('.vid-trt:not([hidden])').all_inner_texts(); assert '옆으로 밀기' in vis and '위로 밀기' in vis and len(vis) < 15, vis
    fade = P(page, R + "(2.2)"); page.click('.vid-trt:not([hidden]) >> text=옆으로 밀기'); assert P(page, SQ + ".scenes[1].trans") == 'push' and P(page, SQ + ".scenes[1].fade") == 0.4
    push = P(page, R + "(2.2)"); assert not same(push, fade)
    # 밀기 한가운데: 왼쪽 반은 앞 장면의 오른쪽 반이 밀려 나가고, 오른쪽 반은 뒤 장면의 왼쪽 반이 들어와요
    mean = lambda px, a, b: [sum(px[(y * 60 + x) * 4 + c] for y in range(40) for x in range(a, b)) / (40 * (b - a)) for c in range(3)]
    close = lambda u, v: all(abs(p - q) < 12 for p, q in zip(u, v))
    pa, pb = P(page, R + "(1.9)"), P(page, R + "(3)"); assert close(mean(push, 2, 28), mean(pa, 32, 58)) and close(mean(push, 32, 58), mean(pb, 2, 28)), (mean(push, 2, 28), mean(pa, 32, 58), mean(push, 32, 58), mean(pb, 2, 28))
    page.click('.vid-trt:not([hidden]) >> text=위로 밀기'); assert not same(P(page, R + "(2.2)"), push)
    page.fill('.dlg input[aria-label="넘김 찾기"]', '하트'); page.click('.vid-trt:not([hidden]) >> nth=0'); assert P(page, SQ + ".scenes[1].trans") == 'gl:HeartWipe' and P(page, SQ + ".scenes[1].fade") == 0.8   # 특수 넘김은 0.8초로
    page.fill('.dlg input[aria-label="넘김 길이 (초)"]', '0.6'); page.keyboard.press('Tab'); assert P(page, SQ + ".scenes[1].fade") == 0.6
    page.fill('.dlg input[aria-label="넘김 찾기"]', '번쩍'); page.click('.vid-trt:not([hidden]) >> text=번쩍'); assert P(page, SQ + ".scenes[1].trans") == 'flash'
    fl = P(page, R + "(2.3)"); assert sum(fl[0::4]) / 2400 > 200 and sum(fl[1::4]) / 2400 > 200, '번쩍: 가운데에서 하얗게'
    page.click('.dlg-foot >> text=넘김 없애기'); assert P(page, "[%s.scenes[1].fade, %s.scenes[1].trans]" % (SQ, SQ)) == [None, None]
    shot(page, '90-trans'); page.click('.dlg-foot >> text=닫기')
    page.keyboard.press('Control+z'); assert P(page, SQ + ".scenes[1].trans") == 'flash' and P(page, SQ + ".scenes[1].fade") == 0.6
    assert '번쩍 0.6초' in page.locator('.vid-side .vid-trbtn').first.inner_text() and page.locator('.vid-trm.on').count() == 1
    page.locator('.vid-scene').nth(1).click(button='right'); mt = page.locator('.menu').inner_text(); assert '넘김 고르기' in mt and '캐릭터 움직이기' in mt and 'AI 영상으로 바꾸기' in mt, mt; page.keyboard.press('Escape')
    # 새 장면 넘김: 영상 설정에서 '바로 넘기기'로 바꾸면 새로 넣는 장면에는 넘김이 없어요
    page.keyboard.press('Escape'); page.click('.vid-side button[aria-label="새 장면 넘김"]'); page.wait_for_selector('.dlg >> text=새 장면 넘김 고르기')
    page.click('.vid-trt >> text=바로 넘기기'); page.click('.dlg-foot >> text=닫기'); assert P(page, SQ + ".ntr") == {'k': 'none', 'd': 0.4}
    page.wait_for_timeout(150)   # 창이 닫히고 그림이 다시 그려진 뒤에
    with page.expect_file_chooser() as fc: page.keyboard.press('Control+o')
    fc.value.set_files([PICS[2]]); page.wait_for_function(SQ + ".scenes.length === 3"); assert not P(page, "%s.scenes.find(x => x.id === __potato.video.view().sel[0]).fade" % SQ)   # 넣은 장면(골라 둬요)
    P(page, "(() => { %s.scenes[1].fade = 0.5; delete %s.scenes[1].trans; __potato.emit(); })()" % (SQ, SQ)); page.locator('.vid-scene').nth(1).click()
    page.click('.vid-side >> text=모든 장면 사이에 같게'); assert P(page, SQ + ".scenes.slice(1).map(x => [x.fade, x.trans || ''])") == [[0.5, ''], [0.5, '']] and P(page, SQ + ".ntr") == {'k': '', 'd': 0.5}
    page.keyboard.press('Control+z')
    # 28. 효과 넣기 창: 빠른 묶음 12가지·그림 단추. 카메라 화면은 이름·날짜(오늘)·격자, 날리는 것은 크기, 번쩍은 되풀이를 바꿔요
    P(page, "__potato.video.seek(0.5)"); page.click('.vid-side >> text=효과 넣기…'); page.wait_for_selector('.dlg >> text=효과 넣기')
    assert page.locator('.dlg .vid-fxb.pre').count() == 12 and page.locator('.dlg .vid-fxb:not(.pre)').count() == 29; shot(page, '91-fx')
    page.click('.vid-fxb >> text=축하 파티'); fx = P(page, SQ + ".fx.map(f => [f.kind, f.t0, f.n, f.amt])"); assert [f[0] for f in fx] == ['confetti', 'sparkle', 'flash'] and fx[0][1:3] == [0.5, 130], fx
    assert VW()['focus']['k'] == 'fx' and VW()['playing']; page.keyboard.press('k')
    P(page, "__potato.video.focusItem('fx', %s.fx[0].id)" % SQ); assert page.locator('.vid-side >> text=여러 색이에요').count() == 1   # 색종이는 처음부터 여러 색
    page.fill('.vid-side input[aria-label="크기"]', '200'); page.keyboard.press('Tab'); assert P(page, SQ + ".fx[0].size") == 2
    P(page, "__potato.video.focusItem('fx', %s.fx[2].id)" % SQ); page.fill('.vid-side input[aria-label="되풀이"]', '0.5'); page.keyboard.press('Tab'); assert P(page, "[%s.fx[2].every, %s.fx[2].t1]" % (SQ, SQ)) == [0.5, None]
    page.click('.vid-side >> text=효과 넣기…'); page.click('.vid-fxb >> text=CCTV'); cam = P(page, SQ + ".fx[3]"); assert cam['kind'] == 'cam-cctv' and cam['date'] == datetime.date.today().strftime('%Y.%m.%d'), cam
    page.keyboard.press('k'); page.fill('.vid-side input[aria-label="이름"]', 'CAM 07'); page.keyboard.press('Tab'); page.fill('.vid-side input[aria-label="날짜"]', '2025.01.01'); page.keyboard.press('Tab')
    assert P(page, "[%s.fx[3].txt, %s.fx[3].date]" % (SQ, SQ)) == ['CAM 07', '2025.01.01']; page.click('.vid-side button:text-is("오늘")'); assert P(page, SQ + ".fx[3].date") == cam['date']
    page.locator('.vid-side select[aria-label="레터박스"]').select_option('2.39'); assert P(page, SQ + ".fx[3].lb") == '2.39'; shot(page, '92-cam')
    page.click('.vid-side >> text=‹ 돌아가기'); P(page, "(() => { %s.fx = []; __potato.emit(); })()" % SQ)

    # 29. 움직임 장면 (캐릭터 움직임·입체 움짤을 영상 작업실로): 장면 한 칸, 장 그림은 보관함에 안 쌓이고, 늘이면 되풀이. 나누기·빠르기·한 장씩 풀기·묶기
    FR = "(() => ['#ff0000', '#00ff00', '#0000ff', '#ffff00'].map(col => { const c = document.createElement('canvas'); c.width = 80; c.height = 60; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 80, 60); return c; }))()"
    PIX = "((t) => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const g = c.getContext('2d'); __potato.video.renderSeq(g, %s, t, 40, 30); return [...g.getImageData(20, 15, 1, 1).data].slice(0, 3).map(v => v > 128 ? 1 : 0); })" % SQ
    m0 = P(page, "__potato.state.project.media.filter(m => !m.hidden).length")
    assert P(page, "__potato.video.addMotion(" + FR + ", 4, '캐릭터', null, { at: 3, rig: { key: 'k1', src: " + FR + "[0] } })") == 4   # 자리를 안 주면 고른 장면 바로 뒤에 들어가요(video3.py). 여기서는 맨 끝에
    P(page, "Promise.all(%s.scenes[3].seq.map(id => __potato.store.ensureBitmap(id))).then(() => 0)" % SQ); x = P(page, SQ + ".scenes[3]")   # 장 그림은 보일 때 풀어요 (여기서는 바로 그려 보려고 미리 풀어요)
    assert len(x['seq']) == 4 and x['sd'] == 0.25 and x['dur'] == 1 and x['loop'] and x['name'] == '캐릭터' and x['rig']['key'] == 'k1' and P(page, SQ + ".scenes.length") == 4 and not x.get('fade')   # 새 장면 넘김을 '바로 넘기기'로 해 둬서
    assert P(page, "__potato.state.project.media.filter(m => !m.hidden).length") == m0 and VW()['sel'] == [x['id']]
    assert [P(page, PIX + "(%f)" % t) for t in (6.1, 6.3, 6.6, 6.9)] == [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0]]
    assert page.locator('.vid-scene .vid-clipname.seq').inner_text() == '⟳ 캐릭터'
    P(page, "__potato.run('video.zoomFit')"); bx = page.locator('.vid-scene').nth(3).bounding_box(); pps = VW()['pps']   # 끝을 끌어 2초로 늘이면 처음부터 다시 움직여요
    page.mouse.move(bx['x'] + bx['width'] - 2, bx['y'] + 20); page.mouse.down(); page.mouse.move(bx['x'] + bx['width'] - 2 + pps, bx['y'] + 20, steps=6); page.mouse.up()
    assert near(P(page, SQ + ".scenes[3].dur"), 2, 0.05) and P(page, PIX + "(7.1)") == [1, 0, 0] and P(page, PIX + "(7.6)") == [0, 0, 1]
    P(page, "(() => { %s.scenes[3].dur = 2; __potato.emit(); })()" % SQ)
    page.click('.vid-side >> text=늘이면 되풀이'); assert not P(page, SQ + ".scenes[3].loop") and P(page, SQ + ".scenes[3].dur") == 1; page.keyboard.press('Control+z'); assert P(page, SQ + ".scenes[3].dur") == 2
    P(page, "__potato.video.seek(6.5)"); P(page, "__potato.run('video.split')"); assert P(page, SQ + ".scenes.slice(3).map(x => [x.from, x.dur])") == [[0, 0.5], [0.5, 1.5]] and P(page, PIX + "(6.6)") == [0, 0, 1]
    page.keyboard.press('Control+z'); page.locator('.vid-scene').nth(3).click()
    P(page, "__potato.video.speedScenes(2)"); assert P(page, "[%s.scenes[3].sd, %s.scenes[3].dur]" % (SQ, SQ)) == [0.125, 1] and P(page, PIX + "(6.2)") == [0, 1, 0]; page.keyboard.press('Control+z')
    P(page, "(() => { %s.scenes[3].fade = 0.4; __potato.emit(); })()" % SQ)   # 넘김은 풀어도 묶어도 첫 장에 남아요
    page.locator('.vid-scene').nth(3).click(button='right'); assert '한 장씩 풀기' in page.locator('.menu').inner_text(); page.click('.menu >> text=한 장씩 풀기')
    assert P(page, SQ + ".scenes.length") == 11 and P(page, SQ + ".scenes.slice(3).every(x => x.mediaId && x.dur === 0.25)") and len(VW()['sel']) == 8 and P(page, SQ + ".scenes[3].fade") == 0.4 and not P(page, SQ + ".scenes[4].fade")
    assert P(page, PIX + "(7.6)") == [0, 0, 1]; page.click('.vid-side >> text=한 장면으로 묶기')
    assert P(page, SQ + ".scenes.length") == 4 and len(P(page, SQ + ".scenes[3].seq")) == 8 and P(page, SQ + ".scenes[3].dur") == 2 and P(page, PIX + "(7.6)") == [0, 0, 1] and P(page, SQ + ".scenes[3].fade") == 0.4
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); assert P(page, SQ + ".scenes.length") == 4 and len(P(page, SQ + ".scenes[3].seq")) == 4
    P(page, "__potato.tidy()"); page.wait_for_timeout(300); assert P(page, "__potato.state.project.media.filter(m => m.hidden).length") >= 5 and P(page, PIX + "(6.3)") == [0, 1, 0]   # 안 쓰는 그림 정리에도 남아요
    ENC4 = "(async () => { const s = %s, b = await __potato.enc.encodeRender({ W: s.w, H: s.h, fps: s.fps, total: 2, render: (g, t, w, h) => __potato.video.renderSeq(g, s, 6 + t, w, h) }, 'gif', { size: 100 }, () => {}); return b.frames; })()" % SQ
    assert P(page, "(() => { %s.scenes[3].fade = 0; __potato.emit(); })()" % SQ) is None and P(page, ENC4) == 8   # 내보내면 장마다 (되풀이 두 번)
    shot(page, '93-motion')

    # 30. 컷 작업실 페이지를 장면으로 (컷마다 하나, 말풍선·글자까지 보이는 그대로) · 이미지 작업실 그림판을 장면으로
    P(page, "(() => { const p = __potato.state.project; p.pages = [{ id: 'pg1', name: '1화', w: 800, h: 1200, bg: '#ffffff', els: [{ id: 'e1', type: 'panel', x: 20, y: 20, w: 760, h: 500, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }, { id: 'e2', type: 'panel', x: 20, y: 560, w: 760, h: 600, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }, { id: 'e3', type: 'text', x: 600, y: 480, w: 300, h: 80, text: '안녕', size: 40, color: '#000000' }] }]; p.activePage = 'pg1'; __potato.emit(); })()")
    # (합친 뒤 검수로 바뀜) 영상 작업실에서는 컷 메뉴의 '영상 작업실로 보내기'가 '컷 작업실에서 ▸'에 꺼진 채 있고, 같은 일은 영상 메뉴의 '컷 작업실 페이지를 장면으로 넣기…'로 해요
    # 새 화면: 영상 작업실 메뉴에는 컷 작업실 명령이 없고, 같은 일은 영상 작업실 메뉴의 '컷 작업실 페이지를 장면으로 넣기…'로 해요
    MT = "(async () => { let t = ''; for (const b of document.querySelectorAll('.mb-item')) { b.click(); await new Promise(r => setTimeout(r, 30)); const m = document.querySelector('.menu'); t += (m ? m.innerText : '') + '\\n'; } document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return t; })()"
    mt = P(page, MT); page.keyboard.press('Escape'); assert '영상 작업실로 보내기' not in mt and '컷 작업실 페이지를 장면으로 넣기' in mt, mt
    page.click('.vid-side >> text=컷 페이지를 장면으로…'); page.wait_for_selector('.dlg >> text=컷 작업실 페이지를 장면으로')
    page.click('.dlg >> text=컷마다 장면 하나 (2컷, 말풍선 포함)'); page.fill('.dlg input[aria-label="한 장면 길이 (초)"]', '1.5'); page.click('.dlg-foot >> text=장면으로 넣기')
    page.wait_for_function(SQ + ".scenes.length === 6"); cs = P(page, SQ + ".scenes.filter(x => __potato.video.view().sel.includes(x.id)).map(x => { const m = __potato.state.project.media.find(q => q.id === x.mediaId); return [x.dur, m.name, m.w, m.h, !!m.hidden]; })")
    assert cs == [[1.5, '1화 1.png', 1560, 1080, True], [1.5, '1화 2.png', 1520, 1200, True]], cs   # 컷 밖으로 나간 글자까지 넣어요 (첫 컷은 글자 아래 끝까지, 페이지 안에서 넓어져요)
    P(page, "(() => { const S = __potato.store, m = __potato.state.project.media.find(m => !m.hidden); S.addLayer(S.newCanvas('표지', m.w, m.h), m); S.commit('그림판'); })()")
    page.click('.vid-side >> text=그림판을 장면으로'); page.wait_for_function(SQ + ".scenes.length === 7"); assert P(page, "__potato.state.project.media.find(m => m.id === %s.scenes.find(x => x.id === __potato.video.view().sel[0]).mediaId).name" % SQ) == '표지.png'
    # 31. 컴퓨터 파일을 장면 줄에 끌어 놓으면 놓은 자리(가까운 장면 경계)에 들어가요
    dt = page.evaluate_handle("(async () => { const dt = new DataTransfer(); const c = document.createElement('canvas'); c.width = 30; c.height = 20; c.getContext('2d').fillRect(0, 0, 30, 20); dt.items.add(new File([await new Promise(r => c.toBlob(r, 'image/png'))], '끌어온.png', { type: 'image/png' })); return dt; })()")
    sb = page.locator('.vid-scene').nth(1).bounding_box(); page.dispatch_event('.vid-scene >> nth=1', 'drop', { 'dataTransfer': dt, 'clientX': sb['x'] + 4, 'clientY': sb['y'] + 10 })
    page.wait_for_function(SQ + ".scenes.length === 8"); assert P(page, "__potato.state.project.media.find(m => m.id === %s.scenes[1].mediaId).name" % SQ) == '끌어온.png'

    # 32. AI 더빙 (흉내 응답): 글자에서 더빙 창으로 → 영상 글자·자막 가져오기 → 줄마다 목소리·말투·캐릭터 → 모두 만들기 → 글자 나오는 때에 맞춰 소리 줄에
    P(page, """(() => { window.__sent = []; __potato.settings.set('apiKey', 'k'); __potato.settings.set('adult', true);
      window.fetch = async (u, o = {}) => { const b = o.body ? JSON.parse(o.body) : null; __sent.push(b); return new Response(JSON.stringify({ id: 'a1', status: 'completed', outputs: [{ type: 'audio', data: btoa(String.fromCharCode(...new Uint8Array(9600))), mime_type: 'audio/l16;rate=24000' }] }), { status: 200 }); };
      const s = __potato.state.project.sequences[0]; s.overs = [{ id: 'o1', text: '안녕, 오랜만이야.', t0: 0.5, dur: 2, x: 50, y: 50, fs: 8 }]; s.caps = [{ id: 'k1', text: '보고 싶었어', t0: 2.25, dur: 1.5, pos: 'bottom', size: 5 }]; __potato.emit(); })()""")
    page.locator('.vid-chip.over').click(); page.click('.vid-side >> text=이 글자를 AI 더빙…'); page.wait_for_selector('.dlg >> text=AI 더빙 (제미나이)')
    page.click('.dlg >> text=영상 글자·자막에서'); assert page.locator('.dlg .dub-line').count() == 2 and '대사 1개를 가져왔어요' in toasts()   # 이미 있는 대사는 또 넣지 않아요
    page.click('.dlg .dub-line >> nth=0'); page.click('.dlg .dub-chips >> text=속삭이듯')
    page.click('.dlg >> text=캐릭터 목소리'); page.fill('.dlg .dub-char input[aria-label="캐릭터 이름"]', '하나'); page.keyboard.press('Tab'); page.locator('.dlg .dub-char select').select_option('Kore')
    page.locator('.dlg .dub-line').nth(1).locator('.dub-who').select_option(label='하나'); assert '예상' in page.locator('.dlg [data-dub="est"]').inner_text()
    page.click('.dlg [data-dub="go"]'); page.wait_for_function("document.querySelectorAll('.dlg .dub-st.ok').length === 2")
    sent = P(page, "__sent.map(b => [b.input[0].content[0].text, b.generation_config.speech_config[0].voice, ((b.input[0].content[0].annotations || [])[0] || {}).style])")
    assert sent == [['안녕, 오랜만이야.', 'Charon', 'whispering softly'], ['보고 싶었어', 'Kore', None]], sent
    shot(page, '94-dub'); page.locator('.dlg [data-dub="how"]').select_option('sync'); page.click('.dlg [data-dub="into"]'); page.wait_for_function("(%s.audios || []).length === 3" % SQ)   # 앞에서 넣은 소리 하나 + 대사 둘
    assert P(page, SQ + ".audios.slice(1).map(a => [a.name, a.t0])") == [['01 안녕, 오랜만이야.wav', 0.5], ['02 하나 보고 싶었어.wav', 2.25]] and VW()['focus']['k'] == 'aud'
    page.click('.dlg-foot >> text=닫기'); P(page, "__potato.run('ai.dub')"); page.wait_for_selector('.dlg >> text=AI 더빙 (제미나이)'); assert page.locator('.dlg .dub-st.ok').count() == 2   # 다시 열어도 만든 소리가 남아요
    P(page, "__potato.video.seek(1)"); page.locator('.dlg [data-dub="how"]').select_option('one'); page.click('.dlg [data-dub="into"]'); page.wait_for_function("(%s.audios || []).length === 4" % SQ)
    a = P(page, SQ + ".audios[3]"); assert a['name'] == '더빙.wav' and a['t0'] == 1 and P(page, "__potato.store.idb.get('blobs', 'aud:%s').then(b => b.size)" % a['id']) > 2 * 9600   # 쉼을 두고 이어 붙여 하나로
    page.click('.dlg-foot >> text=닫기')
    # 33. 장면을 AI 영상으로: 그 장면 그림이 첫 장면, 다 되면 그 장면을 바꿔요 (창을 닫아도)
    page.locator('.vid-scene').nth(0).click(); P(page, "__potato.run('video.aiVideo')"); page.wait_for_selector('.dlg >> text=장면 그림을 첫 장면으로')
    assert page.locator('.dlg input[aria-label="다 되면 이 장면을 영상으로 바꾸기"]').is_checked() and page.locator('.dlg canvas.aiv-pre').count() == 1; page.click('.dlg-foot >> text=닫기')
    # 컷 작업실: 고른 말풍선·글자를 바로 더빙 창으로 (메뉴 AI > 고른 말풍선·글자를 AI 더빙으로)
    page.keyboard.press('Alt+2'); page.wait_for_timeout(300); P(page, "__potato.cut.pick('e3')"); assert P(page, "__potato.run('ai.dubPick')")
    page.wait_for_selector('.dlg >> text=AI 더빙 (제미나이)'); assert page.locator('.dlg .dub-line textarea').last.input_value() == '안녕'; page.click('.dlg-foot >> text=닫기')

    # ---- 5부: 검수 ----
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room'); page.wait_for_timeout(300)
    # 34. 영상 메뉴는 '파일 넣기'가 맨 위, 내보내기는 아래쪽 (메뉴가 길어도 자주 쓰는 것을 바로 찾게)
    vm = P(page, "__potato.cmds().filter(c => c.menu === '영상').map(c => c.id)"); assert vm[0] == 'video.open' and vm.index('video.export') > vm.index('video.delete'), vm
    # 35. 보관함 그림에 초점이 있을 때 Delete는 보관함 몫이에요 (예전에는 고른 장면이 지워졌어요). 장면 줄을 만진 뒤의 Delete는 장면을 지워요
    VIS = "__potato.state.project.media.filter(m => !m.hidden).length"   # 보관함에 보이는 그림 수 ('보관함에서만 빼기'는 쓰는 곳을 위해 숨겨 둬요)
    n0 = P(page, SQ + ".scenes.length"); page.locator('.vid-scene').nth(0).click(); m0 = P(page, VIS)
    page.locator('.media').first.click(); page.keyboard.press('Delete'); page.wait_for_timeout(300)
    if page.locator('.dlg >> text=보관함에서 빼기').count(): page.click('.dlg-foot >> text=보관함에서만 빼기')   # 장면·레이어에서 쓰는 그림이면 먼저 물어봐요
    assert P(page, SQ + ".scenes.length") == n0 and P(page, VIS) < m0, (P(page, SQ + ".scenes.length"), n0)
    page.keyboard.press('Control+z'); page.wait_for_function("%s === %d" % (VIS, m0))
    page.locator('.vid-scene').nth(0).click(); page.keyboard.press('Delete'); assert P(page, SQ + ".scenes.length") == n0 - 1; page.keyboard.press('Control+z'); assert P(page, SQ + ".scenes.length") == n0
    # 보관함 그림을 누른 뒤 미리보기를 눌러 고르면, Delete는 미리보기에서 고른 것을 지워요 (보관함 그림은 그대로)
    CNT = "(() => { const s = %s; return s.scenes.length + (s.overs || []).length + (s.caps || []).length; })()" % SQ; c0 = P(page, CNT)
    page.locator('.media').first.click(); vb = page.locator('.vid-view').bounding_box(); page.mouse.click(vb['x'] + vb['width'] * 0.2, vb['y'] + vb['height'] * 0.2)
    page.wait_for_timeout(700); page.keyboard.press('Delete'); page.wait_for_function('%s === %d' % (CNT, c0 - 1), timeout=5000); assert P(page, VIS) == m0, (P(page, CNT), c0)   # 느린 PC에서도 (고르기·지우기를 기다려요)
    page.keyboard.press('Control+z'); assert P(page, CNT) == c0
    # 36. 장면 사이 ◇는 키보드(Enter)로도 넘김 고르기 창을 열어요
    page.locator('.vid-trm').first.focus(); page.keyboard.press('Enter'); page.wait_for_selector('.dlg >> text=장면 넘김 고르기'); page.click('.dlg-foot >> text=닫기')
    # 37. 장을 넣는 사이 다른 작업을 열면, 반쯤 만든 장면을 새 작업에 넣지 않아요 (그림이 옛 작업에 들어가 빈 장면이 되지 않게)
    r = P(page, """(async () => { const V = __potato.video, S = __potato.store, c = document.createElement('canvas'); c.width = 8; c.height = 8; c.getContext('2d').fillRect(0, 0, 8, 8);
      const n = await V.framesIn(4, async i => { if (i === 2) await S.newProject('다른 작업'); return c; }, 10, '바뀜'); return [n, (__potato.state.project.sequences || []).length, __potato.state.project.media.length]; })()""")
    assert r == [0, 0, 0], r
    assert not errs, errs
    br.close()
print('통과')
