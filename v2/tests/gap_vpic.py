# 영상 작업실 시험 (그림 쪽 더하기): 장면 색 보정(막대·프리셋·필터 파일·복사·붙여넣기·모든 장면에), 얹는 그림의 섞는 법과 가리기,
# 서서히 바뀌는 빠르기(영상 클립·움직임 장면·그림 장면 여러 개, 나누기), 영상 위에 영상(시작·되풀이·움직임 점·섞는 법).
# 화면은 내보내기와 같은 길로 그린 것을 읽어요: '지금 화면을 PNG로 저장'(video.frame)과 실제 WebP 내보내기. 미리보기 캔버스도 같은 색인지 봐요. 모두 되돌리기까지.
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
RED, GREEN = (220, 60, 50), (40, 170, 90)
PICS = [png('빨강.png', 300, 200, lambda x, y: RED + (255,)), png('초록.png', 300, 200, lambda x, y: GREEN + (255,)), png('회색.png', 200, 200, lambda x, y: (128, 128, 128, 255)), png('흰색.png', 200, 200, lambda x, y: (255, 255, 255, 255))]
SWAP = os.path.join(D, '빨강파랑.cube'); open(SWAP, 'w').write('# 빨강과 파랑을 바꿔요\nLUT_3D_SIZE 2\n' + ''.join('%d %d %d\n' % (b, g, r) for b in (0, 1) for g in (0, 1) for r in (0, 1)))
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
SQ = "__potato.state.project.sequences[0]"
HIST = "__potato.store.history.items.length"
MED = lambda name: '.media >> text="%s"' % name
near = lambda a, b, tol=8: all(abs(x - y) <= tol for x, y in zip(a[:3], b[:3]))
# 내보내기와 같은 길로 그린 한 장: t초로 가서 '지금 화면을 PNG로 저장' → 받은 PNG의 화소 (pts = 화면 폭·높이에 견준 자리들)
def frame(page, t, pts=((0.5, 0.5),)):
    P(page, "__potato.video.seek(%f)" % t)
    with page.expect_download() as dl: P(page, "__potato.run('video.frame')")
    b = base64.b64encode(open(dl.value.path(), 'rb').read()).decode()
    return page.evaluate("""async ([b, pts]) => { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const im = await createImageBitmap(new Blob([u], { type: 'image/png' })), c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      return pts.map(([x, y]) => [...g.getImageData(Math.round(x * im.width), Math.round(y * im.height), 1, 1).data]); }""", [b, [list(p) for p in pts]])
# 미리보기 캔버스의 화소 (고른 테두리가 끼지 않게 고르기를 풀고 봐요)
PRE = "(([x, y]) => { const c = document.querySelector('canvas.vid-view'); return [...c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data]; })"
def preview(page, want, pt=(0.5, 0.5), tol=10):
    page.wait_for_function("(([p, w, tol]) => { const c = document.querySelector('canvas.vid-view'); if (!c) return false; const d = c.getContext('2d').getImageData(Math.round(p[0] * c.width), Math.round(p[1] * c.height), 1, 1).data; return [0, 1, 2].every(i => Math.abs(d[i] - w[i]) <= tol); })", arg=[list(pt), list(want[:3]), tol], timeout=8000)
def slide(page, label, v, end=True):   # 막대를 끌 때처럼: 끄는 동안(input) → 손 떼기(change)
    page.evaluate("([l, v, end]) => { const i = document.querySelector('.vid-side input[aria-label=\"' + l + '\"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); if (end) i.dispatchEvent(new Event('change', { bubbles: true })); }", [label, v, end])
def openFold(page, title):
    page.evaluate("t => { const d = [...document.querySelectorAll('.vid-side details')].find(x => x.querySelector(':scope > summary').textContent.startsWith(t)); if (!d.open) d.querySelector(':scope > summary').click(); }", title); page.wait_for_timeout(60)
BLUR = "document.activeElement && document.activeElement.blur()"   # 숫자 칸에 있으면 Ctrl+Z가 그 칸의 글자만 되돌려서, 칸에서 나온 뒤에 눌러요
def undo(page): page.evaluate(BLUR); page.keyboard.press('Control+z')
def redo(page): page.evaluate(BLUR); page.keyboard.press('Control+Shift+z')
# 빠르기 그래프(처음 a · 가운데 m · 끝 b)의 넓이: 장면의 p(0~1)까지 원본이 얼마나 지나갔는지 (장면 길이의 몫)
def rampI(r, p): a, m, b = r; v = a + (m - a) * p / 0.5 if p <= 0.5 else m + (b - m) * (p - 0.5) / 0.5; return p * (a + v) / 2 if p <= 0.5 else 0.5 * (a + m) / 2 + (p - 0.5) * (m + v) / 2
# 장면 길이 d일 때, 원본의 한 장(0.1초) 한가운데쯤을 보여 주는 p 셋과 그때의 장 번호 (장 경계에 걸리지 않게 골라요)
def midFrames(d, r, near=(0.3, 0.5, 0.75)):   # (시험 영상은 끝 쪽 몇 장의 길이가 고르지 않아서 1.6초 뒤는 보지 않아요)
    ok = [(q / 100, int(d * rampI(r, q / 100) * 10)) for q in range(5, 96) if 0.3 <= (d * rampI(r, q / 100) * 10) % 1 <= 0.7]
    return [min(ok, key=lambda x: abs(x[0] - n)) for n in near]
gray = lambda i: 20 + i * 10   # 시험 영상의 i번째 장 밝기 (화면 색으로 몇 번째 장인지 알아요)
isGray = lambda px, i, tol=9: all(abs(c - gray(i)) <= tol for c in px[:3])
def scene(page, i): page.locator('.vid-scene').nth(i).click(); page.wait_for_timeout(80)

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); errs = []
    page = br.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="아니요"')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(PICS); page.wait_for_function("__potato.state.project.media.length === 4")
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.dblclick(MED('빨강.png')); page.wait_for_function(SQ + " && %s.scenes.length === 1" % SQ)
    page.dblclick(MED('초록.png')); page.wait_for_function(SQ + ".scenes.length === 2")
    P(page, "(() => { const s = %s; s.scenes.forEach(x => { delete x.fade; delete x.trans; }); __potato.store.commit('넘김 없이'); })()" % SQ)   # 색을 또렷이 보려고 넘김은 빼요
    assert (P(page, SQ + ".w"), P(page, SQ + ".h")) == (1080, 720)
    assert near(frame(page, 0.5)[0], RED, 3) and near(frame(page, 2.5)[0], GREEN, 3)

    # ---- 1. 장면 색 보정: 막대를 끄는 동안은 화면만, 손을 떼면 한 번 기록. 내보내는 화면과 미리보기가 같은 색 ----
    scene(page, 0); openFold(page, '색 보정'); h0 = P(page, HIST)
    slide(page, '장면 밝기', -50, end=False); P(page, "__potato.video.seek(0.5)"); page.keyboard.press('Escape')
    assert P(page, HIST) == h0   # 끄는 동안은 기록하지 않아요
    scene(page, 0); slide(page, '장면 밝기', -50); assert P(page, HIST) == h0 + 1 and P(page, SQ + ".scenes[0].adj") == {'bright': -50}, P(page, SQ + ".scenes[0].adj")
    dark = frame(page, 0.5)[0]; assert near(dark, (110, 30, 25), 4), dark
    page.keyboard.press('Escape'); preview(page, (110, 30, 25))   # 미리보기도 같은 색
    assert near(frame(page, 2.5)[0], GREEN, 3)   # 다른 장면은 그대로
    undo(page); page.wait_for_function("!%s.scenes[0].adj" % SQ); assert near(frame(page, 0.5)[0], RED, 3); preview(page, RED)
    redo(page); page.wait_for_function("!!%s.scenes[0].adj" % SQ); assert near(frame(page, 0.5)[0], (110, 30, 25), 4)
    scene(page, 0); slide(page, '장면 채도', -100); g1 = frame(page, 0.5)[0]; assert abs(g1[0] - g1[1]) <= 3 and abs(g1[1] - g1[2]) <= 3 and g1[0] < 120, g1   # 회색이 돼요
    slide(page, '장면 채도', 0); c0 = frame(page, 0.5)[0]; slide(page, '장면 색온도', 100); assert P(page, SQ + ".scenes[0].adj") == {'bright': -50, 'temp': 100}; w1 = frame(page, 0.5)[0]; assert w1[0] > c0[0] + 8 and w1[2] < c0[2] - 2, (c0, w1)   # 따뜻하게: 빨강은 늘고 파랑은 줄어요
    slide(page, '장면 밝기', 0); assert 'bright' not in P(page, SQ + ".scenes[0].adj")   # 0으로 돌린 값은 남기지 않아요
    # 프리셋: 고르면 한 번에 입혀요 (되돌리기 한 번)
    P(page, "__potato.run('video.adjReset')"); assert P(page, SQ + ".scenes[0].adj") is None and near(frame(page, 0.5)[0], RED, 3)
    scene(page, 0); openFold(page, '색 보정'); h0 = P(page, HIST); page.select_option('.vid-side select[aria-label="장면 보정 프리셋"]', label='흑백 진하게'); page.wait_for_function(SQ + ".scenes[0].adj && %s.scenes[0].adj.sat === -100" % SQ)
    assert P(page, HIST) == h0 + 1; bw = frame(page, 0.5)[0]; assert abs(bw[0] - bw[1]) <= 3 and abs(bw[1] - bw[2]) <= 3, bw
    undo(page); page.wait_for_function("!%s.scenes[0].adj" % SQ)
    # 복사 · 붙여넣기 (Ctrl+Alt+C · Ctrl+Alt+V) · 모든 장면에 같게
    scene(page, 0); slide(page, '장면 밝기', -50); page.keyboard.press('Control+Alt+c'); assert P(page, "__potato.video.vpic.adjClipNow()") == {'bright': -50}
    scene(page, 1); page.keyboard.press('Control+Alt+v'); page.wait_for_function("!!%s.scenes[1].adj" % SQ); assert P(page, SQ + ".scenes[1].adj") == {'bright': -50}
    g2 = frame(page, 2.5)[0]; assert near(g2, (20, 85, 45), 4), g2
    undo(page); page.wait_for_function("!%s.scenes[1].adj" % SQ); assert near(frame(page, 2.5)[0], GREEN, 3)
    scene(page, 0); openFold(page, '색 보정'); page.click('.vid-side >> text=보정을 모든 장면에 같게'); page.wait_for_function("!!%s.scenes[1].adj" % SQ); assert near(frame(page, 2.5)[0], (20, 85, 45), 4)
    undo(page); page.wait_for_function("!%s.scenes[1].adj" % SQ)
    # 여러 장면을 골라 한꺼번에
    scene(page, 0); page.locator('.vid-scene').nth(1).click(modifiers=['Shift']); page.wait_for_timeout(80); openFold(page, '색 보정'); slide(page, '장면 대비', 40)
    assert P(page, SQ + ".scenes.map(x => x.adj.contrast)") == [40, 40]; undo(page); page.wait_for_function("!%s.scenes[1].adj" % SQ)
    P(page, "__potato.run('video.adjReset')")
    # 필터 파일(.cube): 빨강과 파랑을 바꾸는 필터 (그래픽카드 계산이 될 때만)
    GL = P(page, "__potato.image && !!document.createElement('canvas').getContext('webgl2')")
    if GL:
        scene(page, 0); openFold(page, '색 보정')
        with page.expect_file_chooser() as fc: page.click('.vid-side >> text=.cube 필터 불러오기…')
        fc.value.set_files(SWAP); page.wait_for_function("%s.scenes[0].adj && !!%s.scenes[0].adj.lut" % (SQ, SQ))
        sw = frame(page, 0.5)[0]; assert near(sw, (RED[2], RED[1], RED[0]), 8), sw
        page.keyboard.press('Escape'); P(page, "__potato.video.seek(0.5)"); preview(page, (RED[2], RED[1], RED[0]), tol=12)
        scene(page, 0); openFold(page, '색 보정'); slide(page, '장면 필터 세기', 0); assert near(frame(page, 0.5)[0], RED, 4)   # 세기 0 = 안 보여요
        slide(page, '장면 필터 세기', 100); slide(page, '장면 색 바램', 100); fd = frame(page, 0.5)[0]; assert not near(fd, (RED[2], RED[1], RED[0]), 8), fd   # 효과(색 바램)도 입혀져요
        P(page, "__potato.run('video.adjReset')"); assert near(frame(page, 0.5)[0], RED, 3)
        undo(page); page.wait_for_function("!!%s.scenes[0].adj" % SQ); P(page, "__potato.run('video.adjReset')")
    else: print('(그래픽카드 계산을 쓸 수 없어 필터 파일 시험은 건너뛰었어요)')
    shot(page, '01-color')

    # ---- 2. 얹는 그림: 섞는 법 · 가리기 ----
    P(page, "__potato.video.seek(0.5)"); page.click(MED('회색.png')); P(page, "__potato.run('video.addOver')"); page.wait_for_function("(%s.overs || []).length === 1" % SQ)
    assert near(frame(page, 0.5)[0], (128, 128, 128), 3)
    page.select_option('.vid-side select[aria-label="섞는 법"]', 'multiply'); assert P(page, SQ + ".overs[0].blend") == 'multiply'
    m1 = frame(page, 0.5, [(0.5, 0.5), (0.1, 0.1)]); assert near(m1[0], (110, 30, 25), 4) and near(m1[1], RED, 3), m1   # 곱하기: 빨강 × 회색
    page.keyboard.press('Escape'); P(page, "__potato.video.seek(0.5)"); preview(page, (110, 30, 25))
    P(page, "__potato.video.focusItem('over', %s.overs[0].id)" % SQ)
    page.select_option('.vid-side select[aria-label="섞는 법"]', 'lighter'); assert near(frame(page, 0.5)[0], (255, 188, 178), 4)   # 더하기
    page.select_option('.vid-side select[aria-label="섞는 법"]', 'screen'); s1 = frame(page, 0.5)[0]; assert near(s1, (238, 158, 153), 5), s1   # 스크린
    undo(page); assert P(page, SQ + ".overs[0].blend") == 'lighter'; undo(page); undo(page); assert P(page, SQ + ".overs[0].blend") is None and near(frame(page, 0.5)[0], (128, 128, 128), 3)
    P(page, "__potato.run('video.delItem')"); assert P(page, SQ + ".overs.length") == 0
    # 가리기: 흰 네모(영상 폭의 30% = 324px, 가운데)를 동그라미로 → 네모의 모서리 쪽은 장면 색, 가운데는 흰색
    page.click(MED('흰색.png')); P(page, "__potato.run('video.addOver')"); page.wait_for_function("(%s.overs || []).length === 1" % SQ)
    CORNER, EDGE, MID = (0.36, 0.29), (0.357, 0.5), (0.5, 0.5)   # 네모 안 모서리 근처, 왼쪽 가장자리 바로 안, 가운데
    a = frame(page, 0.5, [CORNER, EDGE, MID]); assert all(near(x, (255, 255, 255), 3) for x in a), a
    page.select_option('.vid-side select[aria-label="가리기"]', 'oval'); assert P(page, SQ + ".overs[0].mask") == {'k': 'oval'}
    a = frame(page, 0.5, [CORNER, EDGE, MID]); assert near(a[0], RED, 4) and near(a[2], (255, 255, 255), 3), a
    page.keyboard.press('Escape'); P(page, "__potato.video.seek(0.5)"); preview(page, RED, CORNER); preview(page, (255, 255, 255), MID)
    P(page, "__potato.video.focusItem('over', %s.overs[0].id)" % SQ)
    page.fill('.vid-side input[aria-label="부드러운 가장자리"]', '20'); page.keyboard.press('Tab'); assert P(page, SQ + ".overs[0].mask.soft") == 20
    a = frame(page, 0.5, [(0.40, 0.5), MID]); assert RED[1] + 12 < a[0][1] < 243 and near(a[1], (255, 255, 255), 3), a   # 가장자리는 서서히 옅어져요 (장면 색과 흰색 사이)
    page.select_option('.vid-side select[aria-label="가리기"]', 'rect'); page.fill('.vid-side input[aria-label="부드러운 가장자리"]', '0'); page.keyboard.press('Tab')
    page.fill('.vid-side input[aria-label="안으로 줄이기"]', '25'); page.keyboard.press('Tab')
    a = frame(page, 0.5, [(0.40, 0.5), MID]); assert near(a[0], RED, 4) and near(a[1], (255, 255, 255), 3), a   # 네모를 안으로 25% 줄였어요
    page.select_option('.vid-side select[aria-label="가리기"]', ''); assert P(page, SQ + ".overs[0].mask") is None and near(frame(page, 0.5, [(0.40, 0.5)])[0], (255, 255, 255), 3)
    undo(page); assert P(page, SQ + ".overs[0].mask.k") == 'rect' and near(frame(page, 0.5, [(0.40, 0.5)])[0], RED, 4)
    P(page, "__potato.run('video.delItem')"); assert P(page, SQ + ".overs.length") == 0
    shot(page, '02-blend-mask')

    # ---- 3. 서서히 바뀌는 빠르기 ----
    V = "__potato.video.vpic"
    # 셈: 평균 빠르기·넓이·그림 장면 여러 개
    assert abs(P(page, V + ".rampAvg({ a: 0.5, m: 1, b: 2 })") - 1.125) < 1e-9 and abs(P(page, V + ".rampI({ a: 0.5, m: 1, b: 2 }, 0.5)") - 0.375) < 1e-9
    many = P(page, "(() => { const L = [1, 1, 1, 1].map(d => ({ dur: d })); %s.rampMany(L, { a: 0.5, m: 1, b: 2 }); return L.map(x => x.dur); })()" % V)
    assert abs(sum(many) - 4 / 1.125) < 0.01 and many[0] > many[1] > many[2] > many[3], many   # 점점 빨라져요, 전체 길이 = 원래 ÷ 평균 빠르기
    # 움직임 장면(움짤 묶음): 10장 × 0.1초. 장마다 밝기가 달라서 화면 색으로 몇 번째 장인지 알아요
    P(page, """(async () => { const fr = Array.from({ length: 10 }, (_, i) => { const c = document.createElement('canvas'); c.width = 120; c.height = 80; const g = c.getContext('2d'); const v = 20 + i * 10; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, 0, 120, 80); return c; });
      await __potato.video.addMotion(fr, 10, '밝아지기', null, { at: 2 }); })()""")
    page.wait_for_function(SQ + ".scenes.length === 3 && !!%s.scenes[2].seq" % SQ)
    P(page, "(() => { const x = %s.scenes[2]; delete x.fade; delete x.trans; delete x.loop; x.dur = 1; __potato.store.commit('되풀이 없이'); })()" % SQ); page.wait_for_timeout(300)
    T0 = P(page, SQ + ".scenes.slice(0, 2).reduce((a, x) => a + x.dur, 0)"); assert T0 == 4
    assert isGray(frame(page, T0 + 0.55)[0], 5) and isGray(frame(page, T0 + 0.95)[0], 9)
    scene(page, 2); page.select_option('.vid-side select[aria-label="빠르기 모양"]', label='서서히 느려지기')   # 2배 → 1배 → 0.5배
    d = P(page, SQ + ".scenes[2].dur"); assert abs(d - 1 / 1.125) < 0.002 and P(page, SQ + ".scenes[2].ramp") == {'a': 2, 'm': 1, 'b': 0.5}, d   # 장면 길이 = 원본 ÷ 평균 빠르기
    assert page.locator('.vid-side canvas.vid-ramp').count() == 1
    # p=0.25 → 원본 0.389초(3번 장), p=0.5 → 0.667초(6번 장), p=0.7 → 0.827초(8번 장)
    for p, i in [(0.25, 3), (0.5, 6), (0.7, 8)]:
        px = frame(page, T0 + p * d)[0]; assert isGray(px, i), (p, i, px)
    P(page, "__potato.video.seek(%f)" % (T0 + 0.5 * d)); page.keyboard.press('Escape'); preview(page, (gray(6),) * 3)
    undo(page); page.wait_for_function("!%s.scenes[2].ramp" % SQ); assert P(page, SQ + ".scenes[2].dur") == 1 and isGray(frame(page, T0 + 0.55)[0], 5)
    redo(page); page.wait_for_function("!!%s.scenes[2].ramp" % SQ)
    # 처음 빠르기를 직접: 쓰는 원본 길이(1초)는 그대로, 장면 길이가 맞춰져요
    scene(page, 2); page.fill('.vid-side input[aria-label="처음 빠르기"]', '300'); page.keyboard.press('Tab')
    r = P(page, SQ + ".scenes[2].ramp"); d2 = P(page, SQ + ".scenes[2].dur"); assert r['a'] == 3 and abs(d2 * (3 + 2 * 1 + 0.5) / 4 - 1) < 0.004, (r, d2)
    assert isGray(frame(page, T0 + d2 - 0.01)[0], 9)   # 끝에서는 마지막 장
    undo(page)
    # 나누기: 두 조각을 이어 틀면 나누기 전과 같은 화면 (빠르기 그래프와 원본 자리를 나눠 가져요)
    P(page, "__potato.video.seek(%f)" % (T0 + 0.3 * d)); P(page, "__potato.run('video.split')"); page.wait_for_function(SQ + ".scenes.length === 4")
    sp = P(page, SQ + ".scenes.slice(2).map(x => ({ dur: x.dur, from: x.from || 0, ramp: x.ramp }))"); assert abs(sp[0]['dur'] + sp[1]['dur'] - d) < 0.003 and abs(sp[1]['from'] - d * 0.3 * (2 + 1.4) / 2) < 0.003, sp
    assert abs(sp[0]['ramp']['b'] - 1.4) < 0.002 and abs(sp[1]['ramp']['a'] - 1.4) < 0.002 and abs(sp[1]['ramp']['k'] - 0.2 / 0.7) < 0.002, sp
    for p, i in [(0.25, 3), (0.5, 6), (0.7, 8)]:
        px = frame(page, T0 + p * d)[0]; assert isGray(px, i), ('나눈 뒤', p, i, px)
    undo(page); page.wait_for_function(SQ + ".scenes.length === 3")
    scene(page, 2); page.select_option('.vid-side select[aria-label="빠르기 모양"]', ''); assert P(page, SQ + ".scenes[2].ramp") is None and abs(P(page, SQ + ".scenes[2].dur") - 1) < 0.002
    # 명령 찾기의 창에서도 (가운데만 느리게)
    scene(page, 2); P(page, "__potato.run('video.ramp')"); page.click('.dlg >> text=가운데만 느리게'); assert P(page, SQ + ".scenes[2].ramp") == {'a': 1.5, 'm': 0.4, 'b': 1.5}
    P(page, "__potato.run('video.rampOff')"); assert P(page, SQ + ".scenes[2].ramp") is None
    # 그림 장면 여러 개: 한 번에 길이를 바꿔요 (되돌리기 한 번)
    for _ in range(2): page.dblclick(MED('회색.png'))
    page.wait_for_function(SQ + ".scenes.length === 5"); scene(page, 0); page.locator('.vid-scene').nth(1).click(modifiers=['Control']); page.locator('.vid-scene').nth(3).click(modifiers=['Control']); page.locator('.vid-scene').nth(4).click(modifiers=['Control']); page.wait_for_timeout(80)
    d0 = P(page, SQ + ".scenes.map(x => x.dur)"); page.click('.vid-side button >> text=서서히 빨라지기'); d1 = P(page, SQ + ".scenes.map(x => x.dur)")
    assert d1[2] == d0[2] and d1[0] > d1[1] > d1[3] > d1[4] and abs(d1[0] + d1[1] + d1[3] + d1[4] - 8 / 1.125) < 0.01, d1
    undo(page); assert P(page, SQ + ".scenes.map(x => x.dur)") == d0
    P(page, "(() => { const s = %s; s.scenes.length = 3; __potato.store.commit('장면 줄이기'); })()" % SQ)

    MP4 = P(page, "__potato.enc.canMp4()")
    if MP4:
        # 영상 클립: 20장 × 0.1초 = 2초 (장마다 밝기가 달라요)
        mp4 = P(page, """(async () => { const fr = Array.from({ length: 20 }, (_, i) => { const c = document.createElement('canvas'); c.width = 240; c.height = 160; const g = c.getContext('2d'); const v = 20 + i * 10; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, 0, 240, 160); return c; });
          const b = await __potato.enc.encodeFrames(fr, 'mp4', { fps: 10, quality: 100 }); let s = ''; for (const x of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(x); return btoa(s); })()""")
        CLIP = os.path.join(D, '밝아지는 영상.mp4'); open(CLIP, 'wb').write(base64.b64decode(mp4))
        scene(page, 2)
        P(page, "(async b => { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); await __potato.video.addClip(new File([u], '밝아지는 영상.mp4', { type: 'video/mp4' }), { at: 3 }); })('%s')" % mp4)
        page.wait_for_function(SQ + ".scenes.length === 4 && !!%s.scenes[3].clip" % SQ, timeout=20000)
        P(page, "(() => { const x = %s.scenes[3]; delete x.fade; delete x.trans; __potato.store.commit('넘김 없이'); })()" % SQ); page.wait_for_timeout(300)
        C0 = P(page, SQ + ".scenes.slice(0, 3).reduce((a, x) => a + x.dur, 0)"); assert abs(C0 - 5) < 0.003, C0; cd = P(page, SQ + ".scenes[3].dur"); assert abs(cd - 2) < 0.06, cd; 
        assert isGray(frame(page, C0 + 1.05)[0], 10) and isGray(frame(page, C0 + 0.35)[0], 3)
        # 영상 클립에도 색 보정: 밝기 -50 → 화면 밝기가 반
        scene(page, 3); openFold(page, '색 보정'); slide(page, '장면 밝기', -50); px = frame(page, C0 + 1.05)[0]; assert near(px, (60, 60, 60), 7), px
        page.keyboard.press('Escape'); P(page, "__potato.video.seek(%f)" % (C0 + 1.05)); preview(page, (60, 60, 60), tol=12)
        undo(page); page.wait_for_function("!%s.scenes[3].adj" % SQ); assert isGray(frame(page, C0 + 1.05)[0], 10)
        # 서서히 빨라지기 (0.5배 → 1배 → 2배): 길이 = 2 ÷ 1.125, 소리는 꺼 둬요
        scene(page, 3); page.select_option('.vid-side select[aria-label="빠르기 모양"]', label='서서히 빨라지기')
        x = P(page, SQ + ".scenes[3]"); d = x['dur']; assert abs(d - cd / 1.125) < 0.003 and 'vol' not in x and 'rampVol' not in x, x   # 소리를 끄지 않고 빠르기를 따라가요
        assert '소리' in page.locator('.vid-side').inner_text()
        # 영상 길이가 딱 2초면 p=0.3 → 원본 0.347초(3번 장), p=0.5 → 0.667초(6번 장), p=0.75 → 1.222초(12번 장). 보통 빠르기였다면 p=0.5는 10번 장
        MF = midFrames(d, (0.5, 1, 2)); assert MF[1][1] in (6, 7) and MF[2][1] - MF[1][1] >= 5 and MF[1][1] - MF[0][1] <= 4, MF   # 뒤로 갈수록 장이 빨리 넘어가요
        for p, i in MF:
            px = frame(page, C0 + p * d)[0]; assert isGray(px, i), ('클립', p, i, px)
        P(page, "__potato.video.seek(%f)" % (C0 + MF[1][0] * d)); page.keyboard.press('Escape'); preview(page, (gray(MF[1][1]),) * 3, tol=12)
        # 재생해도 문제없이 흘러요 (그 순간의 빠르기로 틀어요)
        P(page, "__potato.video.seek(%f)" % (C0 + 0.05)); P(page, "document.activeElement && document.activeElement.blur()"); page.keyboard.press('Space'); page.wait_for_timeout(500); page.keyboard.press('Space'); assert P(page, "__potato.video.view().t") > C0 + 0.2
        # 나누기 → 같은 화면, 되돌리기
        P(page, "__potato.video.seek(%f)" % (C0 + 0.3 * d)); P(page, "__potato.run('video.split')"); page.wait_for_function(SQ + ".scenes.length === 5")
        for p, i in MF[1:]:
            px = frame(page, C0 + p * d)[0]; assert isGray(px, i), ('클립 나눈 뒤', p, i, px)
        undo(page); page.wait_for_function(SQ + ".scenes.length === 4")
        undo(page); page.wait_for_function("!%s.scenes[3].ramp" % SQ); x = P(page, SQ + ".scenes[3]"); assert abs(x['dur'] - cd) < 1e-6 and 'vol' not in x and 'rampVol' not in x, x
        redo(page); page.wait_for_function("!!%s.scenes[3].ramp" % SQ); scene(page, 3); page.select_option('.vid-side select[aria-label="빠르기 모양"]', '')
        x = P(page, SQ + ".scenes[3]"); assert abs(x['dur'] - cd) < 0.003 and 'ramp' not in x and 'vol' not in x, x   # 일정하게로 돌리면 길이와 소리도 돌아와요
        shot(page, '03-ramp')

        # ---- 4. 영상 위에 영상 ----
        P(page, "__potato.video.seek(0.2)"); page.keyboard.press('Escape')
        with page.expect_file_chooser() as fc: page.click('.vid-side >> text=영상 얹기… (영상 위에 영상)')
        fc.value.set_files(CLIP); page.wait_for_function("(%s.overs || []).length === 1 && !!%s.overs[0].clip" % (SQ, SQ), timeout=20000)
        o = P(page, SQ + ".overs[0]"); assert o['t0'] == 0.2 and abs(o['dur'] - 2) < 0.06 and o['size'] == 40 and (o['vw'], o['vh']) == (240, 160) and abs(o['cd'] - 2) < 0.06, o
        assert P(page, "__potato.video.view().focus.k") == 'over' and '얹는 영상' in page.locator('.vid-side').inner_text() and '소리도 같이 나와요' in page.locator('.vid-side').inner_text()
        assert 'clip:' + o['clip'] in P(page, "__potato.store.blobKeys(__potato.state.project)")   # 백업에도 들어가요
        # 얹은 영상은 0.2초부터: 영상 1.25초 = 12번 장. 가운데는 얹은 영상, 바깥은 장면
        a = frame(page, 1.45, [(0.5, 0.5), (0.1, 0.1)]); assert isGray(a[0], 12) and near(a[1], RED, 4), a
        a = frame(page, 0.55, [(0.5, 0.5)]); assert isGray(a[0], 3), a
        P(page, "__potato.video.seek(1.45)"); page.keyboard.press('Escape'); preview(page, (gray(12),) * 3, tol=12); preview(page, RED, (0.1, 0.1))
        assert near(frame(page, 2.5, [(0.5, 0.5)])[0], GREEN, 4)   # 끝난 뒤에는 장면만
        # 재생: 같이 틀어요
        P(page, "__potato.video.seek(0.3)"); P(page, "document.activeElement && document.activeElement.blur()"); page.keyboard.press('Space'); page.wait_for_timeout(600); page.keyboard.press('Space'); page.wait_for_timeout(200)
        # 시작 자리(영상의 0.5초부터) → 다섯 장 뒤, 되돌리기
        P(page, "__potato.video.focusItem('over', %s.overs[0].id, false)" % SQ); page.fill('.vid-side input[aria-label*="얹는 영상의 몇 초부터 쓸지"]', '0.5'); page.keyboard.press('Tab'); assert P(page, SQ + ".overs[0].from") == 0.5
        assert isGray(frame(page, 0.55)[0], 8); undo(page); assert not P(page, SQ + ".overs[0].from") and isGray(frame(page, 0.55)[0], 3)
        # 길게 두면 마지막 화면에 머물고, 되풀이를 켜면 처음부터 다시
        P(page, "__potato.video.focusItem('over', %s.overs[0].id, false)" % SQ); page.fill('.vid-side input[aria-label="길이"]', '3'); page.keyboard.press('Tab'); assert P(page, SQ + ".overs[0].dur") == 3
        assert isGray(frame(page, 0.2 + 2.55)[0], 19)
        page.locator('.vid-side input[aria-label="짧으면 되풀이"]').check(); assert P(page, SQ + ".overs[0].loop") is True
        L = P(page, SQ + ".overs[0].cd"); assert isGray(frame(page, 0.2 + L + 0.55)[0], 5)
        undo(page); assert P(page, SQ + ".overs[0].loop") is None; undo(page); assert abs(P(page, SQ + ".overs[0].dur") - 2) < 0.06
        # 자리·크기·움직임 점은 얹는 그림과 같아요: 1초 뒤에 오른쪽(80%)으로
        P(page, "(() => { const o = %s.overs[0]; o.keys = [{ t: 1, x: 80, y: 50, size: 40, opacity: 1, rot: 0 }]; __potato.store.commit('얹는 영상 움직임 점'); })()" % SQ)
        a = frame(page, 0.2 + 1.25, [(0.5, 0.5), (0.8, 0.5)]); assert near(a[0], RED, 4) and isGray(a[1], 12), a
        undo(page); a = frame(page, 0.2 + 1.25, [(0.5, 0.5), (0.8, 0.5)]); assert isGray(a[0], 12) and near(a[1], RED, 4), a
        # 섞는 법·가리기도 얹는 영상에: 스크린(밝게 겹치기), 동그라미
        P(page, "__potato.video.focusItem('over', %s.overs[0].id, false)" % SQ); page.select_option('.vid-side select[aria-label="섞는 법"]', 'screen')
        g12 = gray(12); want = tuple(round(255 - (255 - c) * (255 - g12) / 255) for c in RED); a = frame(page, 1.45)[0]; assert near(a, want, 9), (a, want)
        undo(page); page.select_option('.vid-side select[aria-label="가리기"]', 'oval')
        a = frame(page, 1.45, [(0.5, 0.5), (0.31, 0.31)]); assert isGray(a[0], 12) and near(a[1], RED, 4), a   # 얹은 영상(폭 40%)의 모서리 쪽은 장면
        undo(page); a = frame(page, 1.45, [(0.31, 0.31)]); assert isGray(a[0], 12), a
        # 실제 내보내기(WebP 움짤, 초당 12장)에서도: 1.25초 장의 가운데가 얹은 영상의 10번 장 (1.25 - 0.2 = 1.05초)
        if P(page, "!!window.ImageDecoder"):
            P(page, "(() => { %s.fps = 12; __potato.store.commit('초당 장 수'); })()" % SQ); page.keyboard.press('Escape'); page.click('.vid-bar >> text=내보내기'); page.click('.choice-item >> text=움짤 (WebP)')
            with page.expect_download(timeout=180000) as dl: page.click('.dlg-foot >> text=내보내기')
            wb = base64.b64encode(open(dl.value.path(), 'rb').read()).decode()
            fr = page.evaluate("""async b => { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
              const d = new ImageDecoder({ data: u.buffer, type: 'image/webp' }); await d.tracks.ready; await d.completed.catch(() => {}); const n = d.tracks.selectedTrack.frameCount, out = []; let t = 0;
              const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
              for (let i = 0; i < n; i++) { const r = await d.decode({ frameIndex: i }), im = r.image; c.width = im.displayWidth; c.height = im.displayHeight; g.drawImage(im, 0, 0); out.push([t, t + im.duration / 1e6, [...g.getImageData(c.width >> 1, c.height >> 1, 1, 1).data], [...g.getImageData(c.width / 10 | 0, c.height / 10 | 0, 1, 1).data]]); t += im.duration / 1e6; im.close(); }
              return out; }""", wb)
            at = lambda t: next(f for f in fr if f[0] - 1e-6 <= t < f[1])
            f = at(1.27); assert isGray(f[2], 10, 14) and near(f[3], RED, 14), f
            f = at(0.77); assert isGray(f[2], 5, 14), f
            f = at(2.52); assert near(f[2], GREEN, 14), f
            f = at(C0 + 0.27); assert isGray(f[2], 2, 14), f   # 영상 클립 장면 (0.25초 = 2번 장)
            page.wait_for_function("!document.querySelector('.dlg-back')", timeout=20000)
        # 복제 · 지우기 · 되돌리기, 다른 작업을 열면 영상 틀을 놓아줘요
        P(page, "__potato.video.focusItem('over', %s.overs[0].id, false)" % SQ); page.keyboard.press('Control+d'); page.wait_for_function(SQ + ".overs.length === 2"); assert P(page, SQ + ".overs[1].clip") == o['clip']
        undo(page); page.wait_for_function(SQ + ".overs.length === 1")
        P(page, "__potato.video.focusItem('over', %s.overs[0].id, false)" % SQ); P(page, "__potato.run('video.delItem')"); assert P(page, SQ + ".overs.length") == 0 and near(frame(page, 1.45)[0], RED, 4)
        undo(page); page.wait_for_function(SQ + ".overs.length === 1"); assert isGray(frame(page, 1.45)[0], 12)
        assert P(page, V + ".overCache()") >= 1
        shot(page, '04-over-video')
    else: print('(이 브라우저는 MP4를 만들 수 없어 영상 클립·영상 위에 영상 시험은 건너뛰었어요)')
    assert not errs, errs
    br.close()
print('통과')
