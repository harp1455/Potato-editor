# 글꼴 모음·자막 끌기 시험 (beta.15)
# 1. 글꼴 모음 창(파일 > 글꼴 모음에서 받기…): 묶음 탭, 글꼴마다 [받기] → 깃허브 릴리스의 zip을 받아 포테 안에 설치
#    (시험은 깃허브 주소를 가로채 작은 zip을 줘요). 설치한 글꼴은 글꼴 칸의 '받은 글꼴'에 굵기별로 나오고, 다시 켜도 남아요.
#    글꼴 칸의 '글꼴 모음에서 받기…'로 열면 설치된 굵기를 눌러 바로 써요. [받은 zip 넣기]로도 설치돼요. 지우기
# 2. 자막: 미리보기에서 끄는 대로 옮겨요(x·y %). 가운데·처음 자리에 붙고 Alt면 안 붙어요. 되돌리기, 자리 단추로 처음 자리로
import io, os, sys, tempfile, threading, zipfile, functools, http.server, base64
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', '..', 'dist', 'v2')
D = tempfile.mkdtemp()
P = lambda page, js: page.evaluate(js)
SQ = "__potato.state.project.sequences[0]"
toasts = lambda page: ' '.join(page.locator('.toast').all_inner_texts())
# 아무 TTF 하나를 글꼴 모음의 파일 이름으로 담은 zip (원래 묶음과 같은 꼴: 폴더/파일)
TTF = next(p for p in ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf', '/usr/share/fonts/truetype/freefont/FreeSans.ttf'] if os.path.exists(p))
def zip_of(folder, names):
    b = io.BytesIO(); z = zipfile.ZipFile(b, 'w')
    for n in names: z.writestr(folder + '/' + n, open(TTF, 'rb').read())
    z.writestr(folder + '/OFL.txt', 'SIL Open Font License'); z.close(); return b.getvalue()
ORBIT = zip_of('오르빗', ['Orbit-Regular.ttf'])
LINE = zip_of('LINE Seed Sans KR', ['LINESeedSansKR-Th.otf', 'LINESeedSansKR-Rg.otf', 'LINESeedSansKR-Bd.otf'])
GYUN = os.path.join(D, 'kr-myeongjo-gyun-myeongjo.zip'); open(GYUN, 'wb').write(zip_of('균명조', ['GyunMyeongjo-Regular.otf', 'GyunMyeongjo-Bold.otf']))

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=DIST)); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = 'http://127.0.0.1:%d/index.html' % srv.server_address[1]
asked = []
def github(route):
    name = route.request.url.rsplit('/', 1)[-1]; asked.append(name)
    body = ORBIT if name == 'kr-gothic-orbit.zip' else LINE if name == 'kr-gothic-line-seed-sans-kr.zip' else None
    if body is None: route.fulfill(status=404, body='no'); return
    route.fulfill(status=200, body=body, headers={'content-type': 'application/zip', 'access-control-allow-origin': '*'})

with sync_playwright() as pw:
    br = pw.chromium.launch(**({'executable_path': os.environ['POTE_BROWSER']} if os.getenv('POTE_BROWSER') else {'channel': 'chrome'})); errs = []
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}); ctx.route('https://github.com/harp1455/Potato-editor/releases/download/fonts-1/*', github)
    page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(URL); page.click('text="아니요"')

    # 1. 글꼴 모음 창
    P(page, "__potato.run('file.fonts')"); page.wait_for_selector('.fst-dlg')
    assert page.locator('.fst-tab').count() == 5 and page.locator('.fst-row').count() == 13, page.locator('.fst-row').count()
    page.locator('.fst-row', has_text='오르빗').locator('button', has_text='받기').click()
    page.wait_for_selector('.fst-row:has-text("오르빗") .fst-ok', timeout=15000)
    assert asked == ['kr-gothic-orbit.zip'], asked
    assert P(page, "document.fonts.load('20px \"오르빗\"', '가').then(f => f.length)") == 1
    # 묶음 모두 받기: 없는 글꼴(시험에서 404)은 알려 주고, 있는 것은 설치돼요
    page.locator('.fst-head button', has_text='이 묶음 모두 받기').click()
    page.wait_for_selector('.fst-row:has-text("LINE Seed Sans KR") .fst-ok', timeout=20000)
    page.wait_for_function("!document.querySelector('.fst-prog')", timeout=20000)
    assert '받지 못했어요' in toasts(page), toasts(page)
    assert page.locator('.fst-row .fst-ok').count() == 2
    # 받은 zip 넣기 (HTML판·인터넷이 안 될 때)
    page.locator('.fst-tab', has_text='한글 명조').click()
    with page.expect_file_chooser() as fc: page.click('.dlg-foot >> text=받은 zip 넣기…')
    fc.value.set_files(GYUN); page.wait_for_selector('.fst-row:has-text("균명조") .fst-ok', timeout=10000)
    assert P(page, "document.fonts.load('20px \"균명조 Bold\"', '가').then(f => f.length)") == 1
    page.click('.dlg-foot >> text=닫기')

    # 영상 작업실: 글꼴 칸에 '받은 글꼴'이 굵기별로
    png = P(page, "(() => { const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d'); g.fillStyle = '#336'; g.fillRect(0, 0, 320, 180); return c.toDataURL('image/png').split(',')[1]; })()")
    PNG = os.path.join(D, '배경.png'); open(PNG, 'wb').write(base64.b64decode(png))
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(PNG); page.wait_for_function("__potato.state.project.media.length === 1")
    P(page, "__potato.run('room.video')"); page.wait_for_selector('.vid-room')
    P(page, "__potato.video.addScenes([__potato.state.project.media[0].id])"); page.wait_for_function("(%s || { scenes: [] }).scenes.length === 1" % SQ)
    P(page, "__potato.video.seek(0.5); __potato.run('video.addText')"); page.wait_for_function("(%s.overs || []).length === 1" % SQ)
    sel = page.locator('.vid-side select[aria-label="글꼴"]').first
    groups = P(page, "[...document.querySelector('.vid-side select[aria-label=\"글꼴\"]').querySelectorAll('optgroup')].map(g => [g.label, [...g.children].map(o => o.textContent)])")
    gd = dict(groups); assert gd['받은 글꼴 · 한글 고딕'] == ['LINE Seed Sans KR · 더 가늘게', 'LINE Seed Sans KR · 보통', 'LINE Seed Sans KR · 굵게', '오르빗'], groups
    assert gd['받은 글꼴 · 한글 명조'] == ['균명조 · 보통', '균명조 · 굵게'], groups
    sel.select_option(label='LINE Seed Sans KR · 굵게'); assert P(page, SQ + ".overs[0].font") == '"LINE Seed Sans KR Bold"'
    # 글꼴 칸에서 모음을 열면 설치된 굵기를 눌러 바로 써요
    sel = page.locator('.vid-side select[aria-label="글꼴"]').first; sel.select_option(label='글꼴 모음에서 받기…'); page.wait_for_selector('.fst-dlg')
    page.locator('.fst-tab', has_text='한글 명조').click(); page.locator('.fst-row:has-text("균명조") .fst-weights button', has_text='굵게').click()
    page.wait_for_selector('.fst-dlg', state='detached'); assert P(page, SQ + ".overs[0].font") == '"균명조 Bold"'

    # 2. 자막 끌기
    P(page, "__potato.video.seek(0.5); __potato.run('video.addCap')"); page.wait_for_function("(%s.caps || []).length === 1" % SQ)
    cv = page.locator('canvas.vid-view'); cb = cv.bounding_box(); W, H = P(page, "[document.querySelector('canvas.vid-view').width, document.querySelector('canvas.vid-view').height]")
    g0 = P(page, "__potato.video.capBox(%s.caps[0])" % SQ); k = cb['width'] / W
    sx, sy = cb['x'] + g0['cx'] * k, cb['y'] + g0['cy'] * k
    page.mouse.move(sx, sy); page.mouse.down(); page.mouse.move(sx - cb['width'] * 0.25, sy - cb['height'] * 0.4, steps=8); page.mouse.up()
    c = P(page, SQ + ".caps[0]"); assert abs(c['x'] - 25) < 1.5 and c['y'] < 55 and c['y'] > 30, c
    g1 = P(page, "__potato.video.capBox(%s.caps[0])" % SQ); assert abs(g1['cx'] - W * 0.25) < W * 0.02, (g1, W)
    # 가운데 가까이 놓으면 가로 가운데에 붙어요 (x를 지워요), Alt면 안 붙어요
    sx, sy = cb['x'] + g1['cx'] * k, cb['y'] + g1['cy'] * k
    page.mouse.move(sx, sy); page.mouse.down(); page.mouse.move(cb['x'] + cb['width'] * 0.5 + 3, sy, steps=8); page.mouse.up()
    assert 'x' not in P(page, SQ + ".caps[0]"), P(page, SQ + ".caps[0]")
    g2 = P(page, "__potato.video.capBox(%s.caps[0])" % SQ); sx = cb['x'] + g2['cx'] * k
    page.keyboard.down('Alt'); page.mouse.move(sx, sy); page.mouse.down(); page.mouse.move(sx + 3 + 0, sy, steps=3); page.mouse.move(sx + 6, sy, steps=3); page.mouse.up(); page.keyboard.up('Alt')
    assert P(page, SQ + ".caps[0].x") not in (None, 50), P(page, SQ + ".caps[0]")
    page.keyboard.press('Control+z'); assert 'x' not in P(page, SQ + ".caps[0]")
    # 미리보기에 그린 자막도 옮긴 자리에 (자막 둘레가 밝아요)
    lit = P(page, "(() => { const c = document.querySelector('canvas.vid-view'), g = c.getContext('2d'), b = __potato.video.capBox(%s.caps[0]); const d = g.getImageData(Math.round(b.cx - b.hw), Math.round(b.cy - b.hh), Math.round(b.hw * 2), Math.round(b.hh * 2)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 200) n++; return n; })()" % SQ)
    assert lit > 20, lit
    # 자리 단추: 처음 자리로
    page.mouse.move(cb['x'] + cb['width'] * 0.5, cb['y'] + g2['cy'] * k); page.mouse.down(); page.mouse.move(cb['x'] + cb['width'] * 0.5, cb['y'] + cb['height'] * 0.3, steps=6); page.mouse.up()
    pos = page.locator('.vid-side select[aria-label="자리"]'); assert pos.input_value() == 'free'
    pos.select_option('bottom'); c = P(page, SQ + ".caps[0]"); assert 'x' not in c and 'y' not in c and c['pos'] == 'bottom', c

    # 다시 켜도 받은 글꼴이 남아요, 지우기
    page.reload(); page.wait_for_function("window.__potato && __potato.state.project")
    P(page, "__potato.run('file.fonts')"); page.wait_for_selector('.fst-dlg'); page.locator('.fst-tab', has_text='한글 고딕').click()
    assert page.locator('.fst-row .fst-ok').count() == 2
    assert P(page, "document.fonts.load('20px \"오르빗\"', '가').then(f => f.length)") == 1
    page.locator('.fst-row:has-text("오르빗") button', has_text='지우기').click(); page.click('.dlg-foot >> text=지우기')
    page.wait_for_function("document.querySelectorAll('.fst-row .fst-ok').length === 1")
    assert not errs, errs
    br.close(); srv.shutdown()
print('통과: 글꼴 모음(받기·묶음 받기·zip 넣기·글꼴 칸·바로 쓰기·다시 켜기·지우기), 자막 끌기(붙기·Alt·되돌리기·자리 단추)')
