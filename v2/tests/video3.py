# 영상 작업실 시험 3 (영상 마무리): 보관함·컴퓨터 파일을 넣는 자리(고른 장면 뒤 → 재생 막대 자리 → 맨 끝, 장면 줄에 놓으면 놓은 자리),
# 컷·이미지 작업실 오른쪽 메뉴에서 영상 장면으로 보내기, 영상 메뉴를 옆으로 펼치는 작은 메뉴로 줄이기(마우스·키보드),
# 예전 패널 배치에도 더빙 탭 한 번 넣기, 고른 글자·얹는 그림을 화살표로 옮기기(되돌리기), 내 꾸밈(저장·입히기·지우기·다시 열어도 그대로),
# 다른 작업을 열면 영상·소리 파일 놓아주기, 소리째 푼 클립의 소리 길이
import base64, json, math, os, struct, sys, tempfile, wave, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
D = tempfile.mkdtemp()
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def png(name, w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h)); p = os.path.join(D, name)
    open(p, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')); return p
PICS = [png('빨강.png', 300, 200, lambda x, y: (220, 60, 50, 255)), png('초록.png', 300, 200, lambda x, y: (40, 170, 90, 255)), png('파랑.png', 300, 200, lambda x, y: (50, 80, 210, 255))]
def gif(name, w, h, frames, pal=((255, 0, 0), (0, 160, 0), (0, 0, 255), (255, 255, 255))):
    def lzw(px):
        codes = [c for p in px for c in (4, p)] + [5]; bits = n = 0; out = bytearray()
        for c in codes:
            bits |= c << n; n += 3
            while n >= 8: out.append(bits & 255); bits >>= 8; n -= 8
        if n: out.append(bits & 255)
        return bytes([2]) + b''.join(bytes([len(out[i:i + 255])]) + out[i:i + 255] for i in range(0, len(out), 255)) + b'\x00'
    d = b'GIF89a' + struct.pack('<HHBBB', w, h, 0xF1, 0, 0) + b''.join(bytes(c) for c in pal) + b'\x21\xFF\x0BNETSCAPE2.0\x03\x01\x00\x00\x00'
    for col, delay in frames: d += b'\x21\xF9\x04' + struct.pack('<BHBB', 4, delay, 0, 0) + b'\x2C' + struct.pack('<HHHHB', 0, 0, w, h, 0) + lzw([col] * (w * h))
    return d + b'\x3B'
GIF = gif('세 장.gif', 8, 6, [(0, 10), (1, 10), (2, 100)])
WAV = os.path.join(D, '삐.wav'); _w = wave.open(WAV, 'wb'); _w.setnchannels(1); _w.setsampwidth(2); _w.setframerate(8000); _w.writeframes(b''.join(struct.pack('<h', int(8000 * math.sin(i / 8))) for i in range(8000))); _w.close()
b64 = lambda b: base64.b64encode(b).decode()
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
SQ = "__potato.state.project.sequences[0]"
NAMES = SQ + ".scenes.map(x => x.clip ? 'clip:' + x.name : x.mediaId ? __potato.state.project.media.find(m => m.id === x.mediaId).name : 'seq')"
SEL = "(() => { const v = __potato.video.view(); return %s.scenes.map((x, i) => v.sel.includes(x.id) ? i : -1).filter(i => i >= 0); })()" % SQ
VIS = "__potato.state.project.media.filter(m => !m.hidden).length"
MED = lambda name: '.media >> text="%s"' % name
# 컴퓨터에서 파일을 끌어다 놓기 (dragover → drop). files = [[이름, 종류, base64]], 자리는 화면 좌표
DROP = """(([sel, files, x, y]) => { const dt = new DataTransfer();
  for (const [name, type, b] of files) { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); dt.items.add(new File([u], name, { type })); }
  const el = document.querySelector(sel), r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x ?? r.left + r.width / 2, clientY: y ?? r.top + r.height / 2 };
  const t = document.elementFromPoint(o.clientX, o.clientY) || el; t.dispatchEvent(new DragEvent('dragover', o)); const ins = [...document.querySelectorAll('.vid-ins')].some(m => !m.hidden); t.dispatchEvent(new DragEvent('drop', o)); return ins; })"""
# 보관함 그림을 끌어다 놓기 (보관함이 끌 때 싣는 것과 같게)
BINDROP = """(([sel, ids, x, y]) => { const dt = new DataTransfer(); dt.setData('application/x-potato-media', ids[0]); dt.setData('application/x-potato-medias', JSON.stringify(ids));
  const el = document.querySelector(sel), r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x ?? r.left + r.width / 2, clientY: y ?? r.top + r.height / 2 };
  const t = document.elementFromPoint(o.clientX, o.clientY) || el; t.dispatchEvent(new DragEvent('dragover', o)); const ins = [...document.querySelectorAll('.vid-ins')].some(m => !m.hidden); t.dispatchEvent(new DragEvent('drop', o)); return ins; })"""
def xAt(page, t):   # 장면 줄에서 t초 자리의 화면 x (그 자리가 보이게 장면 줄을 옆으로 넘겨 두고)
    P(page, "(() => { const s = document.querySelector('.vid-strip'); s.scrollLeft = Math.max(0, 8 + %f * __potato.video.view().pps - s.clientWidth / 2); s.dispatchEvent(new Event('scroll')); })()" % t)
    r = page.locator('.vid-strip').bounding_box(); return r['x'] + 8 + t * P(page, "__potato.video.view().pps") - P(page, "document.querySelector('.vid-strip').scrollLeft")
def stripY(page): r = page.locator('.vid-strip').bounding_box(); return r['y'] + 24
def canvasPng(page, w, h, col, type='image/png'):
    return P(page, "(async () => { const c = document.createElement('canvas'); c.width = %d; c.height = %d; const g = c.getContext('2d'); g.fillStyle = '%s'; g.fillRect(0, 0, %d, %d); const b = await new Promise(r => c.toBlob(r, '%s', 0.9)); let s = ''; for (const x of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(x); return btoa(s); })()" % (w, h, col, w, h, type))
toasts = lambda page: ' '.join(page.locator('.toast').all_inner_texts())
def hush(page): P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); errs = []
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=나중에 하기')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(PICS); page.wait_for_function("__potato.state.project.media.length === 3")
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')

    # 1. 보관함에서 넣는 자리: 두 번 누르기·Enter·오른쪽 메뉴·'고른 그림 넣기' 모두 고른 장면 바로 뒤, 고른 장면이 없으면 재생 막대에서 가까운 장면 경계,
    #    재생 막대가 맨 처음이면 맨 끝. 넣은 장면을 골라 두고 그 자리로 재생 막대를 옮겨요 (예전에는 늘 맨 끝)
    hush(page); page.dblclick(MED('빨강.png')); page.wait_for_function(SQ + " && %s.scenes.length === 1" % SQ)
    assert P(page, SEL) == [0] and not toasts(page), (P(page, SEL), toasts(page))
    page.click(MED('초록.png')); page.keyboard.press('Enter'); page.wait_for_function(SQ + ".scenes.length === 2")
    assert P(page, NAMES) == ['빨강.png', '초록.png'] and P(page, SEL) == [1] and abs(P(page, "__potato.video.view().t") - 2) < 0.01
    page.locator('.vid-scene').nth(0).click(); page.dblclick(MED('파랑.png')); page.wait_for_function(SQ + ".scenes.length === 3")
    assert P(page, NAMES) == ['빨강.png', '파랑.png', '초록.png'] and P(page, SEL) == [1], P(page, NAMES)
    assert '2번째 자리에 넣었어요' in toasts(page), toasts(page); hush(page)
    # 고른 장면이 없으면 재생 막대에서 가까운 경계 (눈금을 눌러 4.1초로 → 4초 경계 = 3번째 자리)
    rb = page.locator('.vid-ruler').bounding_box(); page.mouse.click(xAt(page, 4.1), rb['y'] + rb['height'] / 2); page.keyboard.press('Escape')
    assert P(page, "__potato.video.view().sel") == [] and abs(P(page, "__potato.video.view().t") - 4.1) < 0.05, P(page, "__potato.video.view()")
    page.click(MED('초록.png'), button='right'); page.click('.menu >> text=장면으로 넣기'); page.wait_for_function(SQ + ".scenes.length === 4")
    assert P(page, NAMES) == ['빨강.png', '파랑.png', '초록.png', '초록.png'] and P(page, SEL) == [2] and abs(P(page, "__potato.video.view().t") - 4) < 0.01
    # 재생 막대가 맨 처음이면 맨 끝에 붙어요 (처음 열었을 때처럼)
    page.mouse.click(xAt(page, 0) + 0.5, rb['y'] + rb['height'] / 2); page.keyboard.press('Home'); page.keyboard.press('Escape'); assert P(page, "__potato.video.view().t") == 0
    page.dblclick(MED('빨강.png')); page.wait_for_function(SQ + ".scenes.length === 5"); assert P(page, NAMES)[-1] == '빨강.png' and P(page, SEL) == [4]
    page.keyboard.press('Control+z'); page.wait_for_function(SQ + ".scenes.length === 4"); page.keyboard.press('Control+Shift+z'); page.wait_for_function(SQ + ".scenes.length === 5")
    # '고른 그림 넣기': 보관함에서 두 장을 고르고 2번 장면을 고른 뒤 → 2번 뒤에 두 장, 몇 번째인지 알려 줘요
    page.click(MED('빨강.png')); page.click(MED('초록.png'), modifiers=['Shift']); page.locator('.vid-scene').nth(1).click(); hush(page)
    page.click('.vid-bar >> text=고른 그림 넣기'); page.wait_for_function(SQ + ".scenes.length === 7")
    assert P(page, NAMES)[2:4] == ['빨강.png', '초록.png'] and P(page, SEL) == [2, 3] and '장면 2개를 3번째 자리에 넣었어요' in toasts(page), (P(page, NAMES), toasts(page))
    # 보관함 그림을 장면 줄에 끌어 놓으면 놓은 자리에서 가까운 경계 (끄는 동안 끼울 자리 표시), 미리보기에 놓으면 두 번 누를 때처럼
    pps0 = P(page, "__potato.video.view().pps"); page.keyboard.press('='); page.keyboard.press('='); assert P(page, "__potato.video.view().pps") > pps0 * 2   # 시간 막대를 크게 봐도 놓은 자리 그대로
    pid = P(page, "__potato.state.project.media.find(m => m.name === '파랑.png').id"); st = P(page, "(() => { let a = 0; return %s.scenes.map(x => (a += x.dur, a)); })()" % SQ)
    assert P(page, BINDROP + "(['.vid-strip', ['%s'], %f, %f])" % (pid, xAt(page, st[4]) + 3, stripY(page))) is True   # 5번째 경계 바로 옆
    page.wait_for_function(SQ + ".scenes.length === 8"); assert P(page, NAMES)[5] == '파랑.png' and P(page, SEL) == [5], P(page, NAMES)
    P(page, BINDROP + "(['.vid-view', ['%s'], null, null])" % pid); page.wait_for_function(SQ + ".scenes.length === 9"); assert P(page, NAMES)[6] == '파랑.png' and P(page, SEL) == [6]
    page.keyboard.press('Control+z'); page.wait_for_function(SQ + ".scenes.length === 8")
    shot(page, '01-place')

    # 2. 컴퓨터 파일을 끌어 놓기 (PNG·JPG·GIF·WebP·MP4·MP3·WAV): 장면 줄은 놓은 자리, 미리보기는 고른 장면 뒤. 소리는 놓은 시각(미리보기면 재생 막대)
    vis0 = P(page, VIS); st = P(page, "(() => { let a = 0; return %s.scenes.map(x => (a += x.dur, a)); })()" % SQ)
    P(page, DROP + "(['.vid-strip', [['노랑.png', 'image/png', '%s']], %f, %f])" % (canvasPng(page, 60, 40, '#ffd000'), xAt(page, st[0]) - 2, stripY(page)))
    page.wait_for_function(SQ + ".scenes.length === 9"); assert P(page, NAMES)[1] == '노랑.png' and P(page, VIS) == vis0 + 1 and P(page, SEL) == [1], P(page, NAMES)   # 보관함에도 들어가요
    P(page, DROP + "(['.vid-view', [['보라.jpg', 'image/jpeg', '%s']], null, null])" % canvasPng(page, 60, 40, '#8040c0', 'image/jpeg'))
    page.wait_for_function(SQ + ".scenes.length === 10"); assert P(page, NAMES)[2] == '보라.jpg' and P(page, SEL) == [2], P(page, NAMES)
    P(page, DROP + "(['.vid-strip', [['한 장.webp', 'image/webp', '%s']], %f, %f])" % (canvasPng(page, 60, 40, '#20a0a0', 'image/webp'), xAt(page, 0) + 2, stripY(page)))
    page.wait_for_function(SQ + ".scenes.length === 11"); assert P(page, NAMES)[0] == '한 장.webp' and P(page, SQ + ".scenes[0].dur") == 2 and not P(page, SQ + ".scenes[0].fade")   # 맨 앞은 넘김 없이
    if P(page, "!!window.ImageDecoder"):
        T = P(page, "%s.scenes.reduce((a, x) => a + x.dur, 0)" % SQ)
        P(page, DROP + "(['.vid-strip', [['세 장.gif', 'image/gif', '%s']], %f, %f])" % (b64(GIF), xAt(page, T) + 20, stripY(page)))
        page.wait_for_function(SQ + ".scenes.length === 14"); assert P(page, SQ + ".scenes.slice(-3).map(x => x.dur)") == [0.1, 0.1, 1] and P(page, SEL) == [11, 12, 13]
    n = P(page, SQ + ".scenes.length")
    mp4 = P(page, """(async () => { const fr = Array.from({ length: 24 }, (_, i) => { const c = document.createElement('canvas'); c.width = 160; c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#246'; g.fillRect(0, 0, 160, 120); g.fillStyle = '#fc3'; g.fillRect(i * 4, 40, 30, 30); return c; });
      const ac = new OfflineAudioContext(2, 48000, 48000), ab = ac.createBuffer(2, 48000, 48000); for (let c = 0; c < 2; c++) { const d = ab.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = Math.sin(i / 20) * 0.3; }
      const b = await __potato.enc.encodeFrames(fr, 'mp4', { fps: 24, audio: ab }); let s = ''; for (const x of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(x); return btoa(s); })()""")
    st = P(page, "(() => { let a = 0; return %s.scenes.map(x => (a += x.dur, a)); })()" % SQ)
    P(page, DROP + "(['.vid-strip', [['움직임.mp4', 'video/mp4', '%s']], %f, %f])" % (mp4, xAt(page, st[2]) + 2, stripY(page)))
    page.wait_for_function(SQ + ".scenes.length === %d" % (n + 1), timeout=20000); assert P(page, NAMES)[3] == 'clip:움직임.mp4' and P(page, SEL) == [3], P(page, NAMES)
    # 소리: 장면 줄에 놓으면 놓은 시각, 미리보기에 놓으면 재생 막대 자리 (MP3도 소리 줄로)
    wb = b64(open(WAV, 'rb').read())
    assert P(page, DROP + "(['.vid-strip', [['배경.mp3', 'audio/mpeg', '%s']], %f, %f])" % (wb, xAt(page, 3), stripY(page))) is True
    page.wait_for_function("(%s.audios || []).length === 1" % SQ); assert abs(P(page, SQ + ".audios[0].t0") - 3) < 0.05 and P(page, SQ + ".audios[0].name") == '배경.mp3'
    P(page, "__potato.video.seek(1.5)"); P(page, DROP + "(['.vid-view', [['삐.wav', 'audio/wav', '%s']], null, null])" % wb)
    page.wait_for_function("(%s.audios || []).length === 2" % SQ); assert P(page, SQ + ".audios[1].t0") == 1.5 and P(page, "__potato.video.view().focus.k") == 'aud'
    n = P(page, SQ + ".scenes.length"); hush(page)
    P(page, DROP + "(['.vid-strip', [['메모.txt', 'text/plain', '%s']], null, null])" % b64('안녕'.encode())); page.wait_for_timeout(300)
    assert P(page, SQ + ".scenes.length") == n and '넣을 수 없는 파일' in toasts(page), toasts(page)
    page.keyboard.press('Control+z'); page.wait_for_function("(%s.audios || []).length === 1" % SQ)   # 소리 넣기도 되돌려요
    names = P(page, NAMES); page.wait_for_timeout(800); page.reload(); page.wait_for_selector('.vid-room .vid-scene'); assert P(page, NAMES) == names   # 다시 열어도 그 차례
    shot(page, '02-files')

    # 3. 컷 작업실·이미지 작업실 오른쪽 메뉴에서 영상 장면으로 보내기 (넣는 자리는 보관함에서 넣을 때와 같아요)
    P(page, "(() => { const p = __potato.state.project; p.pages = [{ id: 'pg1', name: '1화', w: 800, h: 1200, bg: '#ffffff', els: [{ id: 'e1', type: 'panel', x: 20, y: 20, w: 760, h: 500, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }, { id: 'e2', type: 'panel', x: 20, y: 560, w: 760, h: 600, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }] }]; p.activePage = 'pg1'; __potato.emit(); })()")
    page.locator('.vid-scene').nth(1).click(); n = P(page, SQ + ".scenes.length")
    page.keyboard.press('Alt+2'); page.wait_for_selector('.cut-bar'); page.wait_for_timeout(300)
    cvb = page.locator('canvas.viewport').first.bounding_box(); page.mouse.click(cvb['x'] + 5, cvb['y'] + 5, button='right')   # 페이지 밖 빈 곳
    assert '영상 장면으로 보내기' in page.locator('.menu').inner_text(); page.click('.menu >> text=영상 장면으로 보내기…')
    page.wait_for_selector('.dlg >> text=컷 작업실 페이지를 장면으로'); page.click('.dlg >> text=컷마다 장면 하나 (2컷, 말풍선 포함)'); page.click('.dlg-foot >> text=장면으로 넣기')
    page.wait_for_function(SQ + ".scenes.length === %d" % (n + 2)); page.wait_for_selector('.vid-room')
    assert P(page, NAMES)[2:4] == ['1화 1.png', '1화 2.png'] and P(page, SEL) == [2, 3] and '3번째 자리에' in toasts(page), (P(page, NAMES), toasts(page))
    P(page, "(() => { const S = __potato.store, m = __potato.state.project.media.find(m => m.name === '빨강.png'); S.addLayer(S.newCanvas('표지', m.w, m.h), m); S.commit('그림판'); })()")
    page.keyboard.press('Alt+1'); page.wait_for_selector('.doc-tabs'); page.wait_for_timeout(300)
    vb = page.locator('canvas.viewport').first.bounding_box(); page.mouse.click(vb['x'] + vb['width'] / 2, vb['y'] + vb['height'] / 2, button='right')
    assert '그림판을 영상 작업실 장면으로 보내기' in page.locator('.menu').inner_text(), page.locator('.menu').inner_text(); page.click('.menu >> text=그림판을 영상 작업실 장면으로 보내기')
    page.wait_for_function(SQ + ".scenes.length === %d" % (n + 3)); page.wait_for_selector('.vid-room'); assert P(page, NAMES)[4] == '표지.png' and P(page, SEL) == [4], P(page, NAMES)
    shot(page, '03-send')

    # 4. 영상 메뉴: 덜 쓰는 것은 옆으로 펼치는 작은 메뉴에 (720p 화면에서도 넘치지 않게). 마우스를 올리거나 → 로 열고, ← 로 닫고, 명령 찾기에는 모두 있어요
    page.set_viewport_size({'width': 1280, 'height': 720}); page.locator('.vid-scene').nth(1).click()
    page.click('.mb-item >> text=영상'); page.wait_for_selector('.menu'); m = page.locator('.menu').first
    rows = page.locator('.menu > .menu-item').count(); bb = m.bounding_box(); assert rows <= 22 and bb['y'] + bb['height'] <= 716 and P(page, "document.querySelector('.menu').scrollHeight <= document.querySelector('.menu').clientHeight"), (rows, bb)
    subs = page.locator('.menu > .menu-more').all_inner_texts(); assert len(subs) == 4, subs
    page.hover('.menu > .menu-more >> text=재생 막대 옮기기'); page.wait_for_selector('.menu-sub'); sub = page.locator('.menu-sub').inner_text()
    assert '처음으로' in sub and '끝으로' in sub and '다음 장면 경계로' in sub, sub; shot(page, '04-menu')
    page.hover('.menu > .menu-item >> text=재생·멈춤'); page.wait_for_timeout(450); assert page.locator('.menu-sub').count() == 0   # 다른 줄로 옮기면 닫혀요
    page.hover('.menu > .menu-more >> text=재생 막대 옮기기'); page.click('.menu-sub >> text=끝으로'); assert page.locator('.menu').count() == 0
    T = P(page, "%s.scenes.reduce((a, x) => a + x.dur, 0)" % SQ); assert abs(P(page, "__potato.video.view().t") - T) < 0.1
    # 키보드: 메뉴를 열고 ↓로 '장면 더'까지, →로 펼쳐 첫 줄에 초점, ←로 닫고 돌아와요, Enter로 실행
    page.click('.mb-item >> text=영상'); page.wait_for_selector('.menu')
    for _ in range(40):
        if P(page, "document.activeElement.textContent").startswith('장면 더'): break
        page.keyboard.press('ArrowDown')
    page.keyboard.press('ArrowRight'); assert page.locator('.menu-sub').count() == 1 and P(page, "!!document.activeElement.closest('.menu-sub')")
    page.keyboard.press('ArrowLeft'); assert page.locator('.menu-sub').count() == 0 and P(page, "document.activeElement.textContent").startswith('장면 더')
    page.keyboard.press('ArrowRight'); first = P(page, "document.activeElement.textContent"); assert first.startswith('고른 장면을 캐릭터') or first.startswith('장면 모두 고르기'), first
    while not P(page, "document.activeElement.textContent").startswith('장면 모두 고르기'): page.keyboard.press('ArrowDown')
    page.keyboard.press('Enter'); assert page.locator('.menu').count() == 0 and len(P(page, "__potato.video.view().sel")) == P(page, SQ + ".scenes.length")
    ids = P(page, "__potato.cmds().filter(c => c.id.startsWith('video.') && c.title).map(c => c.id)")
    assert all(i in ids for i in ['video.import', 'video.importFrames', 'video.audio', 'video.addEmoji', 'video.srtIn', 'video.home', 'video.selectAll', 'video.left', 'video.zoomFit'])
    page.keyboard.press('Escape'); page.keyboard.press('End'); assert abs(P(page, "__potato.video.view().t") - T) < 0.1   # 작은 메뉴로 옮긴 명령도 단축키는 그대로
    page.set_viewport_size({'width': 1440, 'height': 860})

    # 5. 고른 글자·얹는 그림을 화살표로 옮겨요 (Shift면 크게). 누르기를 멈추면 한 번만 기록, 바로 되돌려도 옮긴 것만 되돌아가요. 고른 것이 없으면 한 장씩
    P(page, "__potato.video.seek(0.5)"); page.locator('.vid-view').click(position={'x': 5, 'y': 5}); page.keyboard.press('Escape'); page.keyboard.press('t'); page.keyboard.press('Escape')
    o = P(page, "__potato.video.view().focus"); assert o and o['k'] == 'over', o
    OV = SQ + ".overs.find(o => o.id === '%s')" % o['id']; H = "__potato.store.history"
    h0 = P(page, "__potato.store.history.items.length")
    for _ in range(4): page.keyboard.press('ArrowRight')
    page.keyboard.press('Shift+ArrowDown'); assert P(page, "[%s.x, %s.y]" % (OV, OV)) == [52, 55], P(page, "[%s.x, %s.y]" % (OV, OV))
    page.wait_for_timeout(700); assert P(page, H + ".items.length") == h0 + 1 and P(page, H + ".items[%s.at].label" % H) == '글자 옮기기'
    page.keyboard.press('ArrowLeft'); page.keyboard.press('Control+z'); page.wait_for_timeout(700)
    assert P(page, "[%s.x, %s.y]" % (OV, OV)) == [52, 55] and P(page, H + ".items[%s.at].label" % H) == '글자 옮기기', P(page, "[%s.x, %s.y]" % (OV, OV))   # 앞의 옮기기는 그대로
    page.keyboard.press('Control+z'); assert P(page, "[%s.x ?? 50, %s.y ?? 50]" % (OV, OV)) == [50, 50]
    page.keyboard.press('Control+Shift+z'); assert P(page, "[%s.x, %s.y]" % (OV, OV)) == [52, 55]
    # 움직임 점이 있으면 지금 시각의 점을 옮겨요. 돌린 글자도 화면 기준으로 옮겨요
    P(page, "(() => { const o = %s; o.rot = 30; o.keys = [{ t: 0, x: 52, y: 55 }, { t: o.dur, x: 80, y: 55 }]; __potato.store.commit('움직임'); })()" % OV); P(page, "__potato.video.seek(%s.t0)" % OV)
    page.keyboard.press('ArrowUp'); page.wait_for_timeout(600); k = P(page, OV + ".keys"); assert k[0]['y'] == 54.5 and k[1]['y'] == 55 and k[0]['x'] == 52, k
    # 얹는 그림도 옮겨요
    page.click(MED('파랑.png')); page.click('.vid-side >> text=고른 그림을 장면 위에 얹기') if page.locator('.vid-side >> text=고른 그림을 장면 위에 얹기').count() else P(page, "__potato.run('video.addOver')")
    pic = P(page, "__potato.video.view().focus"); assert pic['k'] == 'over'; PO = SQ + ".overs.find(o => o.id === '%s')" % pic['id']
    page.locator('.vid-view').hover(); page.mouse.click(5, 5) if False else None
    P(page, "document.activeElement.blur()"); page.keyboard.press('ArrowLeft'); assert P(page, PO + ".x") == 49.5
    # 고른 것이 없으면 ←·→는 한 장씩
    page.keyboard.press('Escape'); t0 = P(page, "__potato.video.view().t"); page.keyboard.press('ArrowRight'); assert abs(P(page, "__potato.video.view().t") - t0 - 1 / P(page, SQ + ".fps")) < 0.01
    shot(page, '05-nudge')

    # 6. 내 꾸밈 (8.x '내 스타일'처럼): 고른 글자 꾸밈을 이름 붙여 저장 → 다른 글자에 입히기 → 꾸민 글자 얹기 창에도 → 지우기. 다시 열어도 남아요
    P(page, "__potato.video.focusItem('over', '%s')" % o['id']); page.click('.vid-side summary:has-text("빠른 꾸미기")') if page.locator('.vid-side summary:has-text("빠른 꾸미기")').count() else None
    P(page, "(() => { const o = %s; Object.assign(o, { color: '#ff0000', sc: '#00ff00', sw: 20, glow: 30, glowColor: '#0000ff', ain: { n: 'zoomIn', d: 0.5 }, font: 'serif' }); __potato.store.commit('꾸밈'); })()" % OV)
    page.locator('.vid-chip.over').first.click(button='right'); page.click('.menu >> text=내 꾸밈으로 저장…'); page.wait_for_selector('.dlg input')
    page.fill('.dlg input', '빨간 네온'); page.keyboard.press('Enter'); page.wait_for_function("(__potato.settings.get('videoLooks') || []).length === 1")
    page.keyboard.press('Escape'); P(page, "__potato.video.seek(0.2)"); page.keyboard.press('t'); page.keyboard.press('Escape'); o2 = P(page, "__potato.video.view().focus"); O2 = SQ + ".overs.find(o => o.id === '%s')" % o2['id']
    page.locator('.vid-side summary:has-text("내 꾸밈")').click(); page.click('.vid-side .btn-row button:text-is("빨간 네온")')
    got = P(page, "(() => { const o = %s; return [o.color, o.sc, o.sw, o.glow, o.glowColor, o.ain && o.ain.n, o.font, o.text]; })()" % O2)
    assert got == ['#ff0000', '#00ff00', 20, 30, '#0000ff', 'zoomIn', 'serif', '글자를 적어 주세요'], got   # 글은 그대로
    page.keyboard.press('Control+z'); assert P(page, O2 + ".color") == '#ffffff'
    page.click('.vid-side >> text=꾸민 글자 얹기…') if page.locator('.vid-side >> text=꾸민 글자 얹기…').count() else P(page, "__potato.run('video.addStyled')")
    page.wait_for_selector('.dlg >> text=내 꾸밈'); nov = P(page, SQ + ".overs.length"); page.click('.dlg .vid-pre >> text=빨간 네온')
    page.wait_for_function(SQ + ".overs.length === %d" % (nov + 1)); assert P(page, SQ + ".overs[%d].color" % nov) == '#ff0000'
    page.reload(); page.wait_for_selector('.vid-room'); assert [L['name'] for L in P(page, "__potato.settings.get('videoLooks')")] == ['빨간 네온']
    P(page, "__potato.video.focusItem('over', __potato.state.project.sequences[0].overs[0].id)"); page.locator('.vid-side summary:has-text("내 꾸밈")').click()
    page.click('.vid-side button[aria-label="빨간 네온 꾸밈 지우기"]'); assert P(page, "__potato.settings.get('videoLooks')") == []
    shot(page, '06-looks')
    assert not errs, errs

    # 7. 예전에 저장한 패널 배치에도 더빙 탭을 한 번만 넣어 줘요 (영상·컷 작업실). 그 뒤로 빼면 다시 넣지 않아요
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    old = lambda: {'left': {'tabs': ['media'], 'active': 'media', 'size': 232}, 'right': {'tabs': ['history', 'jobs'], 'active': 'history', 'size': 272}, 'bottom': {'tabs': [], 'active': None, 'size': 180}, 'known': ['media', 'sfx', 'layers', 'props', 'history', 'nai', 'dub', 'jobs']}
    page.add_init_script("if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); const s = JSON.parse(localStorage.getItem('potato2.settings') || '{}'); s.layouts = %s; s.askedAdult = true; localStorage.setItem('potato2.settings', JSON.stringify(s)); }" % json.dumps({'room:video': old(), 'room:cut': old()}))
    page.goto(PAGE); page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room'); page.wait_for_selector('.zone-tab[data-panel="dub"]')
    page.keyboard.press('Alt+2'); page.wait_for_selector('.zone-tab[data-panel="dub"]')
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room .vid-strip'); page.wait_for_selector('.zone-tab[data-panel="dub"]'); page.click('.mb-item >> text=보기'); page.click('.menu >> text=더빙 패널')
    page.wait_for_function("!document.querySelector('.zone-tab[data-panel=\"dub\"]') && JSON.parse(localStorage.getItem('potato2.settings')).layouts['room:video'].late.includes('dub')")
    page.reload(); page.wait_for_selector('.vid-room'); page.wait_for_timeout(300); assert page.locator('.zone-tab[data-panel="dub"]').count() == 0   # 뺀 것은 다시 넣지 않아요
    page.keyboard.press('Alt+2'); page.wait_for_selector('.zone-tab[data-panel="dub"]')
    ctx.close()

    # 8. 다른 작업을 열면 앞 작업의 영상·소리 파일을 놓아줘요. 소리째 푼 클립의 소리 길이는 푼 장면들 길이와 같아요
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=나중에 하기'); page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    P(page, DROP + "(['.vid-view', [['움직임.mp4', 'video/mp4', '%s']], null, null])" % mp4); page.wait_for_function("(%s || { scenes: [] }).scenes.length === 1" % SQ, timeout=20000)
    P(page, "(() => { const x = %s.scenes[0]; x.from = 0.3; x.dur = 0.53; __potato.emit(); })()" % SQ)
    page.keyboard.press('Space'); page.wait_for_timeout(500); page.keyboard.press('Space'); page.wait_for_function("__potato.video.mediaCache().clips === 1 && __potato.video.mediaCache().sounds === 1")
    page.locator('.vid-scene').nth(0).click(button='right'); page.click('.menu >> text=이 영상 장면을 한 장씩 풀기'); page.wait_for_selector('.dlg >> text=영상을 한 장씩 장면으로')
    page.select_option('.dlg select[aria-label="초당 장 수"]', '24'); page.click('.dlg-foot >> text=불러오기'); page.wait_for_function("!%s.scenes.some(x => x.clip)" % SQ, timeout=30000)
    tot = P(page, "%s.scenes.reduce((a, x) => a + x.dur, 0)" % SQ); a = P(page, SQ + ".audios[0]")
    assert abs(tot - 0.53) < 1e-5 and a['dur'] == 0.53 and a['from'] == 0.3, (tot, a)   # 뒤가 밀리지 않고, 소리는 푼 장면들과 딱 같은 길이
    P(page, "__potato.run('file.new')"); page.wait_for_selector('.dlg'); page.click('.dlg-foot >> text=만들기'); page.wait_for_function("__potato.video.mediaCache().clips === 0 && __potato.video.mediaCache().sounds === 0")
    assert not errs, errs
    br.close()
print('통과')
