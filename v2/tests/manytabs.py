# 그림판(탭)을 한 번에 아주 많이 (720개) 여는 시험 (팩 없이, 흉내 낸 AI로)
#   - 그림 열기로 720장 → 탭 720개 (처음 값 1000개까지), 앞의 몇 장만 바로 풀어요
#   - 열린 그림판 모두 자동 흰칠이 720개를 다 돌아도 풀어 둔 그림(state.bitmaps) 수가 넘치지 않아요 (도는 동안·끝난 뒤)
#   - 오래전에 다 한 탭으로 가면 그림을 다시 읽어서 제대로 그려요 (화면 색 확인), 검토 줄의 Enter(확인 끝 → 다음 그림판)
#   - 확인 끝난 그림판 수백 개로 흰칠 학습 자료 내보내기 (풀어 둔 그림 수가 넘치지 않게)
#   - 설정의 '한 번에 여는 그림판 수'를 30으로 줄이면 30개만 열려요
#   - 걸린 시간과 JS 메모리를 찍어요
#   python3 -I tests/manytabs.py
import os, struct, sys, tempfile, time, zipfile, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def png_solid(w, h, rgb):
    row = b'\x00' + bytes(rgb + (255,)) * w
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(row * h, 1)) + chunk(b'IEND', b'')
N, BIG = 720, (100, 300, 500, 700)   # 큰 그림(2048×3072) 네 장을 사이사이에
col = lambda i: ((i * 37) % 200 + 30, (i * 91) % 200 + 30, (i * 53) % 200 + 30)
D = tempfile.mkdtemp(); FILES = []
t0 = time.time()
for i in range(N):
    w, h = (2048, 3072) if i in BIG else (256, 384)
    p = os.path.join(D, f'p{i:04d}.png'); open(p, 'wb').write(png_solid(w, h, col(i))); FILES.append(p)
print(f'그림 {N}장 만들기: {time.time() - t0:.1f}초')
P = lambda page, js: page.evaluate(js)
PUT = "(async ids => { const P = __potato.packs; for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
# 흉내 낸 자동 흰칠: 왼쪽 위 1/4을 흰칠 (가운데는 그대로 보여요)
CZ = """(() => { __potato.ai.aiHooks.czr.CZ.mask = async src => { const W = src.width, H = src.height, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W / 4, H / 4); return { canvas: c, found: 100, parts: [{ c: 'penis', u: 0.1, v: 0.1 }] }; }; })()"""
# 풀어 둔 그림 수를 자주 재서 가장 많았을 때를 남겨요 (ImageBitmap만: 붓 그림 캔버스는 빼요)
WATCH = """(() => { window.M = { max: 0, px: 0 }; const n = () => { let k = 0, px = 0; for (const b of __potato.state.bitmaps.values()) if (b instanceof ImageBitmap) { k++; px += b.width * b.height; } return [k, px]; };
  window.bmpNow = n; setInterval(() => { const [k, px] = n(); M.max = Math.max(M.max, k); M.px = Math.max(M.px, px); }, 15); })()"""
HEAP = "performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1"
CVS = "__potato.state.project.canvases"
# 화면 가운데 색 (그림판은 가운데에 맞춰 그려져요)
MID = "(() => { const v = document.querySelector('.viewport'), d = v.getContext('2d').getImageData(v.width >> 1, v.height >> 1, 1, 1).data; return [d[0], d[1], d[2]]; })()"
near = lambda a, b, t=3: all(abs(x - y) <= t for x, y in zip(a, b))
BOUND = 40   # 그림판 8개(그림 + 흰칠) + 되돌리기용 몇 장 + 여유

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome', args=['--enable-precise-memory-info'])
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    page.wait_for_function("__potato.ai && __potato.ai.aiHooks.czr && __potato.ai.aiHooks.czl && __potato.packs && __potato.store && __potato.image")
    P(page, PUT % "['czWasm', 'czM_deep', 'czM_deepn', 'czM_segN', 'czM_samE', 'czM_samD']"); P(page, CZ); P(page, WATCH)
    P(page, "window.showDirectoryPicker = undefined")
    assert P(page, "__potato.store.PIC_KEEP.n") == 8

    # ---- 1) 720장 열기 ----
    t0 = time.time()
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(FILES); page.wait_for_function(CVS + ".length === %d" % N, timeout=180000)
    t_open = time.time() - t0
    page.wait_for_selector('.toast >> text=그림판 %d개를 열었어요' % N)
    assert P(page, "document.querySelectorAll('.doc-tab').length") == N
    assert P(page, "__potato.state.project.media.length") == N
    page.wait_for_timeout(300); k, px = P(page, "bmpNow()")
    assert k <= 8, k   # 앞의 몇 장만 풀었어요
    page.wait_for_function("(c => { const v = document.querySelector('.viewport'), d = v.getContext('2d').getImageData(v.width >> 1, v.height >> 1, 1, 1).data; return Math.abs(d[0] - c[0]) < 4 && Math.abs(d[1] - c[1]) < 4 && Math.abs(d[2] - c[2]) < 4; })(%s)" % list(col(0)))
    print(f'열기 {N}장: {t_open:.1f}초, 풀어 둔 그림 {k}장, JS 메모리 {P(page, HEAP)} MB')

    # 탭 넘기기 (PageDown) 몇 번: 그때마다 넘치지 않아요. 한 번 걸리는 시간
    page.locator('.viewport').focus(); t0 = time.time()
    for i in range(1, 21):
        page.keyboard.press('PageDown'); page.wait_for_function("%s.findIndex(c => c.id === __potato.state.project.activeCanvas) === %d" % (CVS, i))
    t_flip = (time.time() - t0) / 20
    page.wait_for_function("(c => { const v = document.querySelector('.viewport'), d = v.getContext('2d').getImageData(v.width >> 1, v.height >> 1, 1, 1).data; return Math.abs(d[0] - c[0]) < 4 && Math.abs(d[1] - c[1]) < 4 && Math.abs(d[2] - c[2]) < 4; })(%s)" % list(col(20)))
    page.wait_for_timeout(200); assert P(page, "bmpNow()")[0] <= BOUND
    print(f'탭 넘기기: 한 번에 {t_flip * 1000:.0f} ms')

    # ---- 2) 열린 그림판 모두 자동 흰칠 (720개) ----
    t0 = time.time()
    P(page, "__potato.ai.aiHooks.czr.censorTabs(%s.map(c => c.id))" % CVS)
    page.wait_for_function("__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'done')", timeout=400000, polling=500)
    t_cz = time.time() - t0
    page.wait_for_timeout(500)
    assert P(page, "%s.filter(c => c.czr && c.czr.hit && c.layers.length === 2).length" % CVS) == N
    mx, mpx = P(page, "[M.max, M.px]"); k, px = P(page, "bmpNow()")
    assert mx <= BOUND and k <= BOUND, (mx, k)
    assert mpx <= 1.5e8 + 4 * 2048 * 3072 * 2, mpx
    hist = P(page, "__potato.store.history.items.length")
    print(f'자동 흰칠 {N}개: {t_cz:.1f}초 (한 개에 {t_cz / N * 1000:.0f} ms), 풀어 둔 그림 가장 많을 때 {mx}장·{mpx / 1e6:.0f}백만 화소, 지금 {k}장, 되돌리기 기록 {hist}칸, JS 메모리 {P(page, HEAP)} MB')
    assert hist <= 200

    # ---- 3) 오래전에 한 탭으로: 다시 읽어서 그려요 (가운데는 그림 색, 왼쪽 위는 흰칠) ----
    for i in (3, 100, 650):
        cid = P(page, "%s[%d].id" % (CVS, i)); mid = P(page, "%s[%d].layers[0].mediaId" % (CVS, i))
        t0 = time.time(); P(page, "__potato.image.showCanvas('%s')" % cid)
        page.wait_for_function("__potato.state.bitmaps.has('%s')" % mid)
        page.wait_for_function("(c => { const v = document.querySelector('.viewport'), d = v.getContext('2d').getImageData(v.width >> 1, v.height >> 1, 1, 1).data; return Math.abs(d[0] - c[0]) < 4 && Math.abs(d[1] - c[1]) < 4 && Math.abs(d[2] - c[2]) < 4; })(%s)" % list(col(i)))
        print(f'  {i}번 탭으로 가서 다시 그리기: {(time.time() - t0) * 1000:.0f} ms')
        # 합친 그림도 (내보내기·학습 자료가 쓰는 길): 가운데 = 그림 색, 왼쪽 위 = 흰칠
        got = P(page, "(async () => { const c = %s[%d], t = await __potato.image.flatten(c), g = t.getContext('2d'); const a = g.getImageData(t.width >> 1, t.height >> 1, 1, 1).data, b = g.getImageData(4, 4, 1, 1).data; return [[a[0], a[1], a[2]], [b[0], b[1], b[2]]]; })()" % (CVS, i))
        assert near(got[0], col(i)) and near(got[1], (255, 255, 255)), (i, got)
    page.wait_for_timeout(200); assert P(page, "bmpNow()")[0] <= BOUND

    # ---- 4) 검토 줄: Enter = 확인 끝 → 다음 그림판 ----
    P(page, "__potato.image.showCanvas(%s[0].id)" % CVS); page.wait_for_timeout(200)
    page.locator('.viewport').focus()
    for i in range(5):
        page.keyboard.press('Enter'); page.wait_for_function("%s.filter(c => c.czr && c.czr.ok).length === %d" % (CVS, i + 1))
        page.wait_for_function("%s.findIndex(c => c.id === __potato.state.project.activeCanvas) === %d" % (CVS, i + 1))
    assert P(page, "%s.findIndex(c => c.id === __potato.state.project.activeCanvas)" % CVS) == 5

    # ---- 5) 확인 끝난 그림판 300개로 흰칠 학습 자료 내보내기 ----
    P(page, "%s.slice(0, 300).forEach(c => { c.czr = { ok: true, hit: true }; }); __potato.store.commit('확인 끝')" % CVS)
    P(page, "M.max = 0")
    page.click('.mb-item >> text=AI'); page.locator('.menu-item', has_text='자동 흰칠 더').hover(); page.click('.menu >> text=흰칠 모델 가르칠 자료 내보내기…')
    page.wait_for_function("document.querySelector('.dlg').innerText.includes('그림판 300개를 넣어요')")
    t0 = time.time()
    with page.expect_download(timeout=300000) as dl: page.click('.dlg-foot >> text=ZIP으로 받기')
    t_learn = time.time() - t0
    z = zipfile.ZipFile(dl.value.path()); imgs = [n for n in z.namelist() if '/detect/images/' in n]
    assert len(imgs) == 300, len(imgs)
    mx = P(page, "M.max"); assert mx <= BOUND, mx
    print(f'학습 자료 300장: {t_learn:.1f}초, 풀어 둔 그림 가장 많을 때 {mx}장, JS 메모리 {P(page, HEAP)} MB')

    # ---- 6) 설정에서 30개로 줄이면 30개만 열려요 ----
    P(page, "__potato.settings.set('maxTabs', 30)")
    P(page, "(async () => { const fs = []; for (let i = 0; i < 32; i++) { const c = document.createElement('canvas'); c.width = 20; c.height = 20; c.getContext('2d').fillRect(0, 0, i + 1, 20); fs.push(new File([await new Promise(r => c.toBlob(r))], `많이${i + 1}.png`, { type: 'image/png' })); } await __potato.image.importFiles(fs, { asNew: true }); })()")
    page.wait_for_function(CVS + ".length === %d" % (N + 30)); page.wait_for_selector('.toast >> text=나머지 2장은 보관함에 있어요')
    P(page, "__potato.settings.set('maxTabs', 1000)")
    assert not errs, errs
    br.close()
print('manytabs 시험 통과')
