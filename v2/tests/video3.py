# 영상 작업실 시험 3 (영상 마무리): 보관함·컴퓨터 파일을 넣는 자리(고른 장면 뒤 → 재생 막대 자리 → 맨 끝, 장면 줄에 놓으면 놓은 자리),
# 컷·이미지 작업실 오른쪽 메뉴에서 영상 장면으로 보내기, 영상 메뉴를 옆으로 펼치는 작은 메뉴로 줄이기(마우스·키보드),
# 예전 패널 배치에도 더빙 탭 한 번 넣기, 고른 글자·얹는 그림을 화살표로 옮기기(되돌리기), 내 꾸밈(저장·입히기·지우기·다시 열어도 그대로),
# 다른 작업을 열면 영상·소리 파일 놓아주기, 소리째 푼 클립의 소리 길이
# (검수) 맨 앞에 넣으면 '맨 앞에', 한 장짜리 WebP는 PNG와 한 번에(되돌리기 한 번), 안 보이는 글자는 화살표로 옮기지 않기,
# 내 꾸밈 덮어쓰기·지우기는 물어보기, 다른 작업을 열면 재생 막대·고르기를 처음부터
# (검수 2) 새 배치에서 뺀 더빙 탭은 다시 나오지 않기, 메뉴 안의 Esc·Home·End·Space, 옮기자마자 지워도 되돌리면 옮긴 자리,
# 내 꾸밈의 글꼴 파일이 다른 작업으로 따라가기(없으면 알려 주기), 꾸민 글자 얹기의 꾸밈이 다시 하기에서 빠지지 않기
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
    assert P(page, NAMES) == ['빨강.png', '초록.png'] and P(page, SEL) == [1] and abs(P(page, "__potato.video.view().t") - 2.4) < 0.01   # 넣은 장면이 다 나타난 때로 (넘김 0.4초 뒤)
    page.locator('.vid-scene').nth(0).click(); page.dblclick(MED('파랑.png')); page.wait_for_function(SQ + ".scenes.length === 3")
    assert P(page, NAMES) == ['빨강.png', '파랑.png', '초록.png'] and P(page, SEL) == [1], P(page, NAMES)
    assert '2번째 자리에 넣었어요' in toasts(page), toasts(page); hush(page)
    # 고른 장면이 없으면 재생 막대에서 가까운 경계 (눈금을 눌러 4.1초로 → 4초 경계 = 3번째 자리)
    rb = page.locator('.vid-ruler').bounding_box(); page.mouse.click(xAt(page, 4.1), rb['y'] + rb['height'] / 2); page.keyboard.press('Escape')
    assert P(page, "__potato.video.view().sel") == [] and abs(P(page, "__potato.video.view().t") - 4.1) < 0.05, P(page, "__potato.video.view()")
    page.click(MED('초록.png'), button='right'); page.click('.menu >> text=장면으로 넣기'); page.wait_for_function(SQ + ".scenes.length === 4")
    assert P(page, NAMES) == ['빨강.png', '파랑.png', '초록.png', '초록.png'] and P(page, SEL) == [2] and abs(P(page, "__potato.video.view().t") - 4.4) < 0.01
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
    hush(page); P(page, DROP + "(['.vid-strip', [['한 장.webp', 'image/webp', '%s']], %f, %f])" % (canvasPng(page, 60, 40, '#20a0a0', 'image/webp'), xAt(page, 0) + 2, stripY(page)))
    page.wait_for_function(SQ + ".scenes.length === 11"); assert P(page, NAMES)[0] == '한 장.webp' and P(page, SQ + ".scenes[0].dur") == 2 and not P(page, SQ + ".scenes[0].fade")   # 맨 앞은 넘김 없이
    assert '맨 앞에 넣었어요' in toasts(page) and '1번째' not in toasts(page), toasts(page)   # 한 장짜리 WebP도 보통 그림처럼 (꺼내는 중 알림 없이)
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
    # NAI 그림처럼 한 장짜리 WebP와 PNG를 함께 고르면 한 번에 들어가요 (되돌리기 한 번, 알림 한 번, 모두 골라 둬요). 고른 장면 뒤에, 몇 번째인지 알려요
    W1 = os.path.join(D, 'a1.webp'); open(W1, 'wb').write(base64.b64decode(canvasPng(page, 90, 60, '#c08020', 'image/webp')))
    W2 = os.path.join(D, 'a2.png'); open(W2, 'wb').write(base64.b64decode(canvasPng(page, 90, 60, '#2080c0')))
    page.locator('.vid-scene').nth(1).click(); n = P(page, SQ + ".scenes.length"); h0 = P(page, "__potato.store.history.items.length"); hush(page)
    with page.expect_file_chooser() as fc: page.keyboard.press('Control+o')
    fc.value.set_files([W2, W1]); page.wait_for_function(SQ + ".scenes.length === %d" % (n + 2)); page.wait_for_timeout(300)
    assert P(page, NAMES)[2:4] == ['a1.webp', 'a2.png'] and P(page, SEL) == [2, 3] and P(page, "__potato.store.history.items.length") == h0 + 1, (P(page, NAMES), P(page, SEL))
    assert '그림 2장을 장면으로 3번째 자리에 넣었어요' in toasts(page) and '꺼내는 중' not in toasts(page), toasts(page)
    page.keyboard.press('Control+z'); page.wait_for_function(SQ + ".scenes.length === %d" % n)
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
    # 메뉴 안에서 Home·End는 첫 줄·끝 줄로 가고 (재생 막대는 그대로), 작은 메뉴 안의 Esc는 그것만 닫아요. Space는 고른 줄을 눌러요 (재생으로 새지 않게)
    AE = "(document.activeElement.closest('.menu') ? document.activeElement.textContent : '')"
    P(page, "__potato.video.seek(1)"); page.click('.mb-item >> text=영상'); page.wait_for_selector('.menu'); page.keyboard.press('End')
    assert page.locator('.menu').count() == 1 and P(page, "__potato.video.view().t") == 1 and P(page, AE).startswith('지금 화면을 PNG로 저장'), P(page, AE)
    page.keyboard.press('Home'); assert P(page, AE).startswith('파일을 장면으로 넣기')
    while not P(page, AE).startswith('장면 더'): page.keyboard.press('ArrowDown')
    page.keyboard.press('ArrowRight'); assert page.locator('.menu-sub').count() == 1
    page.keyboard.press('Escape'); assert page.locator('.menu').count() == 1 and page.locator('.menu-sub').count() == 0 and P(page, AE).startswith('장면 더')
    page.keyboard.press('ArrowRight'); page.keyboard.press('ArrowLeft'); page.keyboard.press('ArrowUp'); assert page.locator('.menu-sub').count() == 0
    while not P(page, AE).startswith('재생·멈춤'): page.keyboard.press('ArrowUp')
    page.keyboard.press('Space'); page.wait_for_function("__potato.video.view().playing"); assert page.locator('.menu').count() == 0
    page.keyboard.press('Space'); page.wait_for_function("!__potato.video.view().playing")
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
    # 골라 둔 글자가 재생 막대 자리에서 안 보이면 옮기지 않고 한 장씩 가요 (보이지 않는 글자가 몰래 움직이지 않게)
    page.wait_for_timeout(600); P(page, "__potato.video.focusItem('over', '%s')" % o['id']); P(page, "__potato.video.seek(%s.t0 + %s.dur + 0.5)" % (OV, OV)); page.wait_for_timeout(100)
    x0 = P(page, "JSON.stringify(%s)" % OV); h0 = P(page, H + ".items.length"); t0 = P(page, "__potato.video.view().t")
    page.keyboard.press('ArrowRight'); page.wait_for_timeout(600)
    assert P(page, "JSON.stringify(%s)" % OV) == x0 and P(page, H + ".items.length") == h0 and abs(P(page, "__potato.video.view().t") - t0 - 1 / P(page, SQ + ".fps")) < 0.01, (P(page, "JSON.stringify(%s)" % OV), x0, P(page, H + ".items.length"), h0, P(page, "__potato.video.view().t"), t0)
    assert P(page, "__potato.video.view().focus.id") == o['id']   # 고른 것은 그대로
    # 옮기자마자 지워도 옮긴 것이 먼저 기록돼서, 되돌리면 옮긴 자리로 돌아와요
    J = "JSON.stringify(%s)" % OV; P(page, "__potato.video.seek(%s.t0 + 0.1)" % OV); j0 = P(page, J); page.keyboard.press('ArrowUp'); j1 = P(page, J); assert j1 != j0; page.keyboard.press('Delete')
    page.wait_for_function("!%s" % OV); assert [x['label'] for x in P(page, H + ".items.slice(-2)")] == ['글자 옮기기', '글자 지우기'], P(page, H + ".items.slice(-2).map(x => x.label)")
    page.keyboard.press('Control+z'); assert P(page, J) == j1; page.keyboard.press('Control+z'); assert P(page, J) == j0
    page.keyboard.press('Control+Shift+z'); assert P(page, J) == j1; P(page, "__potato.video.focusItem('over', '%s')" % o['id'])
    shot(page, '05-nudge')

    # 6. 내 꾸밈 (8.x '내 스타일'처럼): 고른 글자 꾸밈을 이름 붙여 저장 → 다른 글자에 입히기 → 꾸민 글자 얹기 창에도 → 지우기. 다시 열어도 남아요
    P(page, "__potato.video.focusItem('over', '%s')" % o['id']); page.click('.vid-side summary:has-text("빠른 꾸미기")') if page.locator('.vid-side summary:has-text("빠른 꾸미기")').count() else None
    P(page, "(() => { const o = %s; Object.assign(o, { color: '#ff0000', sc: '#00ff00', sw: 20, glow: 30, glowColor: '#0000ff', ain: { n: 'zoomIn', d: 0.5 }, font: 'serif' }); __potato.store.commit('꾸밈'); })()" % OV)
    page.locator('.vid-chip.over').first.click(button='right'); page.click('.menu >> text=내 꾸밈으로 저장…'); page.wait_for_selector('.dlg input')
    page.fill('.dlg input', '빨간 네온'); page.keyboard.press('Enter'); page.wait_for_function("(__potato.settings.get('videoLooks') || []).length === 1")
    page.keyboard.press('Escape'); P(page, "__potato.video.seek(0.2)"); page.keyboard.press('t'); page.keyboard.press('Escape'); o2 = P(page, "__potato.video.view().focus"); O2 = SQ + ".overs.find(o => o.id === '%s')" % o2['id']
    page.locator('.vid-side summary:has-text("내 꾸밈")').click(); page.click('.vid-side .btn-row button:has-text("빨간 네온")')
    got = P(page, "(() => { const o = %s; return [o.color, o.sc, o.sw, o.glow, o.glowColor, o.ain && o.ain.n, o.font, o.text]; })()" % O2)
    assert got == ['#ff0000', '#00ff00', 20, 30, '#0000ff', 'zoomIn', 'serif', '글자를 적어 주세요'], got   # 글은 그대로
    page.keyboard.press('Control+z'); assert P(page, O2 + ".color") == '#ffffff'
    assert P(page, "getComputedStyle([...document.querySelectorAll('.vid-side button span[aria-hidden]')].find(x => x.textContent === '가')).color") == 'rgb(255, 0, 0)'   # 단추 앞 '가' 견본이 그 색
    # 같은 이름으로 저장하면 물어봐요: 취소하면 그대로, 바꾸면 그 자리에서 새 모양으로
    P(page, "(() => { const o = %s; o.color = '#00ffff'; __potato.store.commit('색'); })()" % O2); P(page, "__potato.run('video.saveLook')"); page.wait_for_selector('.dlg input')
    page.fill('.dlg input', '둘째'); page.keyboard.press('Enter'); page.wait_for_function("(__potato.settings.get('videoLooks') || []).length === 2")
    P(page, "(() => { const o = %s; o.color = '#ffff00'; __potato.store.commit('색'); })()" % O2)
    P(page, "__potato.run('video.saveLook')"); page.wait_for_selector('.dlg input'); page.fill('.dlg input', '빨간 네온'); page.keyboard.press('Enter')
    page.wait_for_selector('.dlg >> text=이미 있어요'); page.click('.dlg-foot >> text=취소'); page.wait_for_timeout(200)
    assert [(L['name'], L['look']['color']) for L in P(page, "__potato.settings.get('videoLooks')")] == [('빨간 네온', '#ff0000'), ('둘째', '#00ffff')]
    P(page, "__potato.run('video.saveLook')"); page.wait_for_selector('.dlg input'); page.fill('.dlg input', '빨간 네온'); page.keyboard.press('Enter')
    page.wait_for_selector('.dlg >> text=이미 있어요'); page.click('.dlg-foot >> text=바꾸기'); page.wait_for_function("__potato.settings.get('videoLooks')[0].look.color === '#ffff00'")
    assert [L['name'] for L in P(page, "__potato.settings.get('videoLooks')")] == ['빨간 네온', '둘째']   # 자리는 그대로
    P(page, "(() => { const L = __potato.settings.get('videoLooks'); L[0].look.color = '#ff0000'; __potato.settings.set('videoLooks', [L[0]]); })()")
    page.click('.vid-side >> text=꾸민 글자 얹기…') if page.locator('.vid-side >> text=꾸민 글자 얹기…').count() else P(page, "__potato.run('video.addStyled')")
    page.wait_for_selector('.dlg >> text=내 꾸밈'); nov = P(page, SQ + ".overs.length"); page.click('.dlg .vid-pre >> text=빨간 네온')
    page.wait_for_function(SQ + ".overs.length === %d" % (nov + 1)); assert P(page, SQ + ".overs[%d].color" % nov) == '#ff0000'
    page.reload(); page.wait_for_selector('.vid-room'); assert [L['name'] for L in P(page, "__potato.settings.get('videoLooks')")] == ['빨간 네온']
    P(page, "__potato.video.focusItem('over', __potato.state.project.sequences[0].overs[0].id)"); page.locator('.vid-side summary:has-text("내 꾸밈")').click()
    page.click('.vid-side button[aria-label="빨간 네온 꾸밈 지우기"]'); page.wait_for_selector('.dlg >> text=꾸밈을 지울까요'); page.click('.dlg-foot >> text=취소')   # 지우기 전에 물어봐요
    assert len(P(page, "__potato.settings.get('videoLooks')")) == 1
    page.click('.vid-side button[aria-label="빨간 네온 꾸밈 지우기"]'); page.click('.dlg-foot >> text=지우기'); page.wait_for_function("__potato.settings.get('videoLooks').length === 0")
    # 다른 작업에 넣은 글꼴 파일을 쓰는 꾸밈이면 이 작업에는 그 글꼴이 없다고 알려 줘요 (기본 글꼴로 보여요)
    P(page, "__potato.settings.set('videoLooks', [{ id: 'lx', name: '먼 글꼴', look: { color: '#00ff00', font: '\"다른 작업 글꼴\"' } }])"); hush(page)
    page.click('.vid-side .btn-row button:has-text("먼 글꼴")'); page.wait_for_selector('.toast >> text=이 작업에 없어서 기본 글꼴로 보일 수 있어요')
    assert P(page, "__potato.state.project.sequences[0].overs[0].color") == '#00ff00'; hush(page)
    P(page, "__potato.settings.set('videoLooks', [{ id: 'ly', name: '세리프', look: { color: '#0000ff', font: 'serif' } }])"); page.wait_for_timeout(100)
    page.click('.vid-side .btn-row button:has-text("세리프")'); page.wait_for_timeout(200); assert '기본 글꼴로' not in toasts(page)   # 늘 있는 글꼴이면 알리지 않아요
    # 다른 작업에 넣은 글꼴 파일로 저장한 꾸밈은 그 글꼴 파일도 이 작업에 넣어 줘요 (되돌리면 함께 빠져요). 그 작업을 지워도 정리에서 남아요
    fb = b64(open('/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf', 'rb').read()); FID = 'fmx1testfont1'
    P(page, "(async b => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); await __potato.store.idb.put('blobs', 'font:%s', new Blob([u], { type: 'font/ttf' })); })('%s')" % (FID, fb))
    P(page, "__potato.settings.set('videoLooks', [{ id: 'lz', name: '옮긴 글꼴', look: { color: '#ff00ff', font: '\"옮긴글꼴\"', ff: { id: '%s', name: '옮긴글꼴' } } }])" % FID); hush(page)
    P(page, "__potato.store.gcBlobs(['font:%s'], 0)" % FID); page.wait_for_timeout(300); assert P(page, "__potato.store.idb.get('blobs', 'font:%s').then(b => !!b)" % FID)   # 내 꾸밈이 쓰는 글꼴 파일은 정리하지 않아요
    page.click('.vid-side .btn-row button:has-text("옮긴 글꼴")'); page.wait_for_selector('.toast >> text=글꼴 파일도 이 작업에 넣었어요')
    assert P(page, "__potato.state.project.fonts") == [{'id': FID, 'name': '옮긴글꼴'}] and P(page, "__potato.state.project.sequences[0].overs[0].font") == '"옮긴글꼴"' and 'ff' not in P(page, "__potato.state.project.sequences[0].overs[0]")
    page.wait_for_function("[...document.fonts].some(f => f.family.replace(/\"/g, '') === '옮긴글꼴' && f.status === 'loaded')")
    page.keyboard.press('Control+z'); assert not P(page, "__potato.state.project.fonts") and P(page, "__potato.state.project.sequences[0].overs[0].color") == '#0000ff'
    page.keyboard.press('Control+Shift+z'); assert len(P(page, "__potato.state.project.fonts")) == 1
    # 그 글꼴을 쓰는 글자의 꾸밈을 저장하면 글꼴 파일 이름표도 같이 담겨요
    P(page, "__potato.run('video.saveLook')"); page.wait_for_selector('.dlg input'); page.fill('.dlg input', '다시 담기'); page.keyboard.press('Enter')
    page.wait_for_function("__potato.settings.get('videoLooks').length === 2"); assert P(page, "__potato.settings.get('videoLooks')[1].look.ff") == {'id': FID, 'name': '옮긴글꼴'}
    P(page, "__potato.settings.set('videoLooks', [])")
    # 꾸민 글자 얹기: 기록한 꾸밈이 되돌리기·다시 하기에서 빠지지 않아요 (예전에는 기록한 뒤에 꾸며서 다시 하기에서 흰 글자로 돌아왔어요)
    P(page, "__potato.video.seek(0.3)"); P(page, "__potato.run('video.addStyled')"); page.wait_for_selector('.dlg >> text=쾅! 충격'); nov = P(page, SQ + ".overs.length"); page.click('.dlg .vid-pre >> text=쾅! 충격')
    page.wait_for_function(SQ + ".overs.length === %d" % (nov + 1)); page.keyboard.press('Escape'); page.wait_for_timeout(100)
    LAST = SQ + ".overs[%d]" % nov; assert P(page, "[%s.color, %s.tfx]" % (LAST, LAST)) == ['#ff3b3b', 'shiver']
    page.keyboard.press('Control+z'); page.wait_for_function(SQ + ".overs.length === %d" % nov); page.keyboard.press('Control+Shift+z'); page.wait_for_function(SQ + ".overs.length === %d" % (nov + 1))
    assert P(page, "[%s.color, %s.tfx, %s.ain.n]" % (LAST, LAST, LAST)) == ['#ff3b3b', 'shiver', 'zoomIn'], P(page, "JSON.stringify(%s)" % LAST)
    shot(page, '06-looks')
    assert not errs, errs

    # 7. 예전에 저장한 패널 배치에도 더빙 탭을 한 번만 넣어 줘요 (영상·컷 작업실). 그 뒤로 빼면 다시 넣지 않아요
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    old = lambda: {'left': {'tabs': ['media'], 'active': 'media', 'size': 232}, 'right': {'tabs': ['history', 'jobs'], 'active': 'history', 'size': 272}, 'bottom': {'tabs': [], 'active': None, 'size': 180}, 'known': ['media', 'sfx', 'layers', 'props', 'history', 'nai', 'dub', 'jobs']}
    page.add_init_script("if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); const s = JSON.parse(localStorage.getItem('potato2.settings') || '{}'); s.layouts = %s; s.askedAdult = true; localStorage.setItem('potato2.settings', JSON.stringify(s)); }" % json.dumps({'room:video': old(), 'room:cut': old()}))
    page.goto(PAGE); page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room'); page.wait_for_selector('.zone-tab[data-panel="dub"]')
    page.keyboard.press('Alt+2'); page.wait_for_selector('.zone-tab[data-panel="dub"]')
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room .vid-strip'); page.wait_for_selector('.zone-tab[data-panel="dub"]'); page.click('.mb-item >> text=보기'); page.click('.menu-more >> text=패널'); page.click('.menu-sub >> text=더빙 패널')
    page.wait_for_function("!document.querySelector('.zone-tab[data-panel=\"dub\"]') && JSON.parse(localStorage.getItem('potato2.settings')).layouts['room:video'].late.includes('dub')")
    assert 'dub' not in P(page, "JSON.parse(localStorage.getItem('potato2.settings')).layouts['room:video'].right.tabs")   # 뺀 배치가 저장돼요
    # 저장된 배치로 다시 그려도 뺀 것은 다시 넣지 않아요 (새로 고침 대신 작업실을 오가요: 테스트 브라우저의 file:// 저장소는 새로 고침에서 가끔 비어요)
    page.keyboard.press('Alt+2'); page.wait_for_selector('[data-room="cut"]'); page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room .vid-strip'); page.wait_for_timeout(300)
    assert page.locator('.zone-tab[data-panel="dub"]').count() == 0
    page.keyboard.press('Alt+2'); page.wait_for_selector('.zone-tab[data-panel="dub"]')
    ctx.close()

    # 8. 다른 작업을 열면 앞 작업의 영상·소리 파일을 놓아줘요. 소리째 푼 클립의 소리 길이는 푼 장면들 길이와 같아요
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=나중에 하기'); page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    # 처음 쓰는 사람(저장된 배치 없음)이 더빙 탭을 빼면 한 번에 빠지고, 작업실을 오가도 다시 나오지 않아요
    page.wait_for_selector('.zone-tab[data-panel="dub"]'); page.click('.mb-item >> text=보기'); page.click('.menu-more >> text=패널'); page.click('.menu-sub >> text=더빙 패널'); page.wait_for_timeout(200)
    assert page.locator('.zone-tab[data-panel="dub"]').count() == 0
    page.keyboard.press('Alt+2'); page.wait_for_selector('.zone-tab[data-panel="dub"]'); page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room .vid-strip'); page.wait_for_timeout(200)
    assert page.locator('.zone-tab[data-panel="dub"]').count() == 0
    P(page, DROP + "(['.vid-view', [['움직임.mp4', 'video/mp4', '%s']], null, null])" % mp4); page.wait_for_function("(%s || { scenes: [] }).scenes.length === 1" % SQ, timeout=20000)
    P(page, "(() => { const x = %s.scenes[0]; x.from = 0.3; x.dur = 0.53; __potato.emit(); })()" % SQ)
    page.keyboard.press('Space'); page.wait_for_timeout(500); page.keyboard.press('Space'); page.wait_for_function("__potato.video.mediaCache().clips === 1 && __potato.video.mediaCache().sounds === 1")
    page.locator('.vid-scene').nth(0).click(button='right'); page.click('.menu >> text=이 영상 장면을 한 장씩 풀기'); page.wait_for_selector('.dlg >> text=영상을 한 장씩 장면으로')
    page.select_option('.dlg select[aria-label="초당 장 수"]', '24'); page.click('.dlg-foot >> text=불러오기'); page.wait_for_function("!%s.scenes.some(x => x.clip)" % SQ, timeout=30000)
    tot = P(page, "%s.scenes.reduce((a, x) => a + x.dur, 0)" % SQ); a = P(page, SQ + ".audios[0]")
    assert abs(tot - 0.53) < 1e-5 and a['dur'] == 0.53 and a['from'] == 0.3, (tot, a)   # 뒤가 밀리지 않고, 소리는 푼 장면들과 딱 같은 길이
    page.locator('.vid-scene').nth(3).click(); P(page, "__potato.video.seek(0.3)"); assert P(page, "__potato.video.view().sel") and P(page, "__potato.video.view().t") > 0
    P(page, "__potato.run('file.new')"); page.wait_for_selector('.dlg'); page.click('.dlg-foot >> text=만들기'); page.wait_for_function("__potato.video.mediaCache().clips === 0 && __potato.video.mediaCache().sounds === 0")
    v = P(page, "__potato.video.view()"); assert v['t'] == 0 and v['sel'] == [] and v['focus'] is None and not v['playing'], v   # 앞 작업의 재생 막대·고르기는 새 작업에 남지 않아요
    assert not errs, errs

    # ---- 최종 검수: 장면 그림은 보일 때 풀어요(수백 장면도 메모리가 차지 않게), 영상 크기는 첫 장면 비율에 긴 쪽 1080, 움직임 장면도 고른 장면 바로 뒤에,
    #      영상 작업실의 되돌리기는 이 작업실 일만 ----
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.store && __potato.video && __potato.image && __potato.picked")
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    ids = P(page, """(async () => { const S = __potato.store, ids = [], c = document.createElement('canvas'); c.width = 240; c.height = 160; const g = c.getContext('2d');
      for (let i = 0; i < 40; i++) { g.fillStyle = `hsl(${i * 9},70%,50%)`; g.fillRect(0, 0, 240, 160); ids.push((await S.addMedia(new File([await new Promise(r => c.toBlob(r, 'image/png'))], `작은 ${i}.png`, { type: 'image/png' }))).id); }
      __potato.state.bitmaps.forEach(b => b.close && b.close()); __potato.state.bitmaps.clear(); S.commit('그림 넣기'); return ids; })()""")
    P(page, "__potato.video.addScenes(%s, 0.5, '장면 넣기')" % json.dumps(ids)); page.wait_for_timeout(600)
    assert P(page, "__potato.state.bitmaps.size") <= 3, P(page, "__potato.state.bitmaps.size")   # 40장을 넣어도 보이는 장면 둘레만
    assert P(page, "[%s.w, %s.h]" % (SQ, SQ)) == [1080, 720]   # 240×160 첫 그림이어도 영상은 긴 쪽 1080 (8.x처럼)
    P(page, "__potato.video.seek(12)"); page.wait_for_function("__potato.state.bitmaps.size >= 1"); page.wait_for_timeout(200)
    assert P(page, "__potato.state.bitmaps.size") <= 7, P(page, "__potato.state.bitmaps.size")   # 처음 본 셋 + 12초 자리 장면·넘어오는 앞 장면·다음 두 장면 (40장을 다 풀지 않아요)
    # 움직임 장면(입체 움짤·캐릭터 움직이기): 고른 장면 바로 뒤에 들어가고 어디에 넣었는지 알 수 있어요
    page.locator('.vid-scene').nth(1).click(); page.wait_for_timeout(100)
    n = P(page, """(async () => { const fr = [0, 1, 2].map(i => { const c = document.createElement('canvas'); c.width = 120; c.height = 80; const g = c.getContext('2d'); g.fillStyle = ['#f00', '#0f0', '#00f'][i]; g.fillRect(0, 0, 120, 80); return c; });
      return await __potato.video.addMotion(fr, 10, '움직임'); })()""")
    assert n == 3 and P(page, SQ + ".scenes[2].seq && " + SQ + ".scenes[2].seq.length") == 3 and P(page, "__potato.video.placedWhere()") == '3번째 자리에 ', P(page, "__potato.video.placedWhere()")
    # 영상 작업실 되돌리기: 그사이 이미지 작업실에서 한 일은 그대로 두고 움직임 장면만 빼요
    P(page, "__potato.image.openMedias(%s)" % json.dumps(ids[:1])); page.wait_for_function("__potato.state.project.canvases.length === 1"); page.wait_for_timeout(200)
    P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(100); page.keyboard.press('Alt+3'); page.wait_for_timeout(200); P(page, "document.activeElement && document.activeElement.blur()")
    page.keyboard.press('Control+z'); page.wait_for_timeout(200)
    assert not P(page, SQ + ".scenes.some(x => x.seq)") and P(page, "__potato.state.project.canvases[0].layers[0].flipX") is True and P(page, "__potato.state.project.canvases.length") == 1
    assert not errs, errs

    # ---- 합친 뒤 검수: 작업실마다 되돌리기·다시 하기. 다른 작업실 일 너머로 되돌려도 이 작업실의 다시 하기가 남고(컷·영상), 다른 작업실의 다시 하기도 지우지 않아요.
    #      어느 차례로 되돌리고 다시 해도 처음 모양으로 돌아와요 ----
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.store && __potato.video && __potato.image && __potato.cut && __potato.picked")
    ids = P(page, """(async () => { const S = __potato.store, ids = [], c = document.createElement('canvas'); c.width = 160; c.height = 120; const g = c.getContext('2d');
      for (let i = 0; i < 3; i++) { g.fillStyle = ['#c33', '#3c3', '#33c'][i]; g.fillRect(0, 0, 160, 120); ids.push((await S.addMedia(new File([await new Promise(r => c.toBlob(r, 'image/png'))], `색 ${i}.png`, { type: 'image/png' }))).id); }
      S.commit('그림 넣기'); return ids; })()""")
    P(page, "__potato.image.openMedias(%s)" % json.dumps(ids[:1])); page.wait_for_function("__potato.state.project.canvases.length === 1"); page.wait_for_timeout(200)
    P(page, "(p => { p.sel = p.canvases[0].layers[0].id; __potato.emit(); })(__potato.state.project)")
    def room(k): page.keyboard.press(k); page.wait_for_timeout(200); P(page, "document.activeElement && document.activeElement.blur()")
    def key(k): page.keyboard.press(k); page.wait_for_timeout(150)
    def pick(i): P(page, "(id => { __potato.picked.clear(); __potato.picked.add(id); __potato.emit(); })(%s)" % json.dumps(ids[i]))
    LOOK = "(p => [!!p.canvases[0].layers[0].flipX, !!p.canvases[0].layers[0].flipY, (p.pages || []).length, (p.sequences || []).reduce((n, q) => n + q.scenes.length, 0)])(__potato.state.project)"
    look = lambda: P(page, LOOK)
    # 컷: 컷 채우기 → (이미지) 뒤집기 → 컷 채우기. 컷 Ctrl+Z 두 번, Ctrl+Shift+Z 두 번이면 컷 둘이 모두 돌아와요 (뒤의 것이 사라지지 않게)
    room('Alt+2'); pick(1); P(page, "__potato.run('cut.auto')"); page.wait_for_timeout(150)
    room('Alt+1'); P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(150)
    room('Alt+2'); pick(2); P(page, "__potato.run('cut.auto')"); page.wait_for_timeout(150); assert look() == [True, False, 2, 0], look()
    key('Control+z'); assert look() == [True, False, 1, 0]; key('Control+z'); assert look() == [True, False, 0, 0]
    key('Control+Shift+z'); assert look() == [True, False, 1, 0]; key('Control+Shift+z'); assert look() == [True, False, 2, 0], look()
    # 영상도 같아요
    room('Alt+3'); pick(1); P(page, "__potato.run('video.addPicked')"); page.wait_for_timeout(150)
    room('Alt+1'); P(page, "__potato.run('layer.flipY')"); page.wait_for_timeout(150)
    room('Alt+3'); pick(2); P(page, "__potato.run('video.addPicked')"); page.wait_for_timeout(150); assert look() == [True, True, 2, 2], look()
    key('Control+z'); key('Control+z'); assert look() == [True, True, 2, 0], look()
    key('Control+Shift+z'); key('Control+Shift+z'); assert look() == [True, True, 2, 2], look()
    # 이미지에서 되돌린 뒤집기는 컷 작업실의 Ctrl+Z 뒤에도 이미지 작업실에서 다시 해요
    room('Alt+1'); page.locator('.viewport').focus(); key('Control+z'); assert look() == [True, False, 2, 2], look()
    room('Alt+2'); key('Control+z'); assert look() == [True, False, 1, 2], look()
    room('Alt+1'); page.locator('.viewport').focus(); key('Control+Shift+z'); assert look() == [True, True, 1, 2], look()
    room('Alt+2'); key('Control+Shift+z'); assert look() == [True, True, 2, 2], look()
    # 이미지 작업실의 Ctrl+Shift+Z는 컷·영상에서 되돌린 일을 몰래 다시 하지 않아요
    room('Alt+3'); key('Control+z'); assert look() == [True, True, 2, 1]
    room('Alt+1'); page.locator('.viewport').focus(); key('Control+Shift+z'); assert look() == [True, True, 2, 1], look()
    room('Alt+3'); key('Control+Shift+z'); assert look() == [True, True, 2, 2], look()
    # 세 작업실을 섞은 차례: 영상·컷·이미지 차례로 되돌리고 같은 차례로 다시 하면 처음 모양으로
    start = look(); order = [('Alt+3', 3), ('Alt+2', 2), ('Alt+1', 0)]
    for k, _ in order:
        room(k)
        if k == 'Alt+1': page.locator('.viewport').focus()
        key('Control+z')
    assert look() == [True, False, 1, 1], look()
    for k, _ in order:
        room(k)
        if k == 'Alt+1': page.locator('.viewport').focus()
        key('Control+Shift+z')
    assert look() == start, (look(), start)
    assert not errs, errs
    br.close()
print('통과')
