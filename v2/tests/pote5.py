# 포테 스튜디오 시험 5: 흰칠 넓히기·흐리게 (8.x의 윤곽 여유·부드럽게를 단추로)
import os, tempfile, struct, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


# 1000×800 파란 그림: 값 1 = 1화소
tmp = tempfile.mkdtemp(); src = os.path.join(tmp, '파랑.png'); open(src, 'wb').write(png_bytes(1000, 800, lambda x, y: (30, 40, 200, 255)))
P = lambda page, js: page.evaluate(js)
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
HN = "__potato.store.history.items.length"
PX = "(async pts => { const c = %s, f = await __potato.image.flatten(c), g = f.getContext('2d'); return pts.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)); })" % AC
# 가운데 (500, 400), 반지름 100인 흰 원 (테두리 매끈하게)
CIRCLE = "(() => { const c = document.createElement('canvas'); c.width = 1000; c.height = 800; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(500, 400, 100, 0, 7); g.fill(); return c; })()"
CZ = AC + ".layers.find(l => l.cz === l.id)"
WHITE = [255, 255, 255]

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(src)
    page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1 && !!__potato.cfit"); page.wait_for_timeout(300)

    # 흰칠이 없으면 단추가 꺼져 있어요
    assert not P(page, "__potato.cfit.canShape()")
    # AI 없이 자동 흰칠 레이어 하나 (AI가 얹은 것처럼: cz·paint·czAi)
    P(page, """(async () => { const c = %s, cv = %s, b = await new Promise(r => cv.toBlob(r, 'image/png')); const n = await __potato.image.layerFromBlob(c, b, '흰칠', { hidden: true });
      n.cz = n.id; n.paint = true; n.czAi = n.mediaId; __potato.state.project.sel = n.id; __potato.store.commit('시험: 자동 흰칠'); })()""" % (AC, CIRCLE))
    page.wait_for_function(CZ + " && __potato.state.bitmaps.has(" + CZ + ".mediaId)")
    base = P(page, CZ + ".mediaId")
    a = page.evaluate(PX + "([[500, 400], [605, 400], [395, 400], [500, 505]])")
    assert a[0] == WHITE and a[1] != WHITE and a[2] != WHITE and a[3] != WHITE, a

    # ---- 1) 여유 넓히기: 속성 칸의 단추 세 번 (값 6 = 6화소), 가운데는 그대로 사방으로 넓어져요 ----
    page.click('.zone-tab[data-panel="props"]') if page.locator('.zone-tab[data-panel="props"]').count() else None
    btn = page.locator('.cfit button[aria-label^="흰칠 여유 넓히기"]').first; btn.wait_for()
    for i in range(3):
        h1 = P(page, HN); btn.click(); page.wait_for_function(HN + " === %d" % (h1 + 1), timeout=8000); btn = page.locator('.cfit button[aria-label^="흰칠 여유 넓히기"]').first
    s = P(page, CZ + ".czShape"); assert s['pad'] == 6 and s['soft'] == 0 and s['base'] == base and s['out'] == P(page, CZ + ".mediaId"), s
    assert P(page, CZ + ".czAi") == P(page, CZ + ".mediaId")   # AI가 얹은 그대로로 봐요 (다시 찾을 때 '손으로 고쳤어요'가 뜨지 않게)
    a = page.evaluate(PX + "([[500, 400], [604, 400], [396, 400], [500, 504], [500, 296], [609, 400], [391, 400]])")
    assert a[0] == WHITE and a[1] == WHITE and a[2] == WHITE and a[3] == WHITE and a[4] == WHITE and a[5] != WHITE and a[6] != WHITE, a
    assert page.locator('.cfit [aria-label="여유 6"]').count() >= 1

    # ---- 2) 흐리게: 단축키로 다섯 번 (값 10), 바깥 경계만 서서히 흐려지고 안쪽은 꽉 차요 ----
    page.locator('.viewport').focus()
    for i in range(5):
        h1 = P(page, HN); page.keyboard.press('Alt+Shift+BracketRight'); page.wait_for_function(HN + " === %d" % (h1 + 1), timeout=8000)
    s = P(page, CZ + ".czShape"); assert s['pad'] == 6 and s['soft'] == 10, s
    a = page.evaluate(PX + "([[500, 400], [605, 400], [611, 400], [614, 400], [620, 400]])")
    assert a[0] == WHITE and a[1] == WHITE, a                                   # 안쪽과 여유 안은 흰색
    assert 30 < a[2][0] < 255 and a[2][0] > a[3][0] > 30, a                      # 바깥으로 갈수록 옅어져요 (파랑이 비쳐요)
    assert a[4] == [30, 40, 200], a                                             # 흐림 밖은 원래 그림

    # ---- 3) 되돌리기, 덜 흐리게, 처음으로 ----
    h1 = P(page, HN); P(page, "__potato.run('edit.undo')"); page.wait_for_function(CZ + ".czShape && " + CZ + ".czShape.soft === 8", timeout=8000)
    h1 = P(page, HN); page.keyboard.press('Alt+Shift+BracketLeft'); page.wait_for_function(CZ + ".czShape.soft === 6", timeout=8000)
    h1 = P(page, HN); P(page, "__potato.run('cover.shapeReset')"); page.wait_for_function("!" + CZ + ".czShape", timeout=8000)
    assert P(page, CZ + ".mediaId") == base and P(page, CZ + ".czAi") == base
    a = page.evaluate(PX + "([[500, 400], [605, 400], [395, 400]])"); assert a[0] == WHITE and a[1] != WHITE and a[2] != WHITE, a
    assert not P(page, "__potato.cmds().find(c => c.id === 'cover.shapeReset').enabled()")

    # ---- 4) 손으로 고친 뒤에는 고친 그림이 새 처음 그림이에요 ----
    P(page, "__potato.run('cover.padUp')"); page.wait_for_function(CZ + ".czShape && " + CZ + ".czShape.pad === 2", timeout=8000)
    P(page, "(() => { const l = %s; l.mediaId = '%s'; __potato.store.commit('시험: 손으로 고침'); })()" % (CZ, base))   # 붓질처럼 그림이 바뀌면
    assert P(page, "__potato.cfit.shapeNow()") == {'base': base, 'pad': 0, 'soft': 0}

    # ---- 5) 직접 칠한 흰칠(가리기 붓 레이어)도 돼요 ----
    P(page, """(async () => { const c = %s, cv = document.createElement('canvas'); cv.width = 100; cv.height = 100; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(30, 30, 40, 40);
      const b = await new Promise(r => cv.toBlob(r, 'image/png')), n = await __potato.image.layerFromBlob(c, b, '가리기', { x: 100, y: 100, hidden: true }); n.cover = true; __potato.state.project.sel = n.id; __potato.store.commit('시험: 가리기'); })()""" % AC)
    page.wait_for_function(AC + ".layers.some(l => l.cover)"); page.wait_for_timeout(200)
    a = page.evaluate(PX + "([[150, 150], [125, 150], [175, 150]])"); assert a[0] == WHITE and a[1] != WHITE and a[2] != WHITE, a
    h1 = P(page, HN); P(page, "(() => { for (let i = 0; i < 4; i++) __potato.run('cover.padUp'); })()"); page.wait_for_function(AC + ".layers.find(l => l.cover).czShape && " + AC + ".layers.find(l => l.cover).czShape.pad === 8", timeout=8000)
    L = P(page, "(() => { const l = %s.layers.find(l => l.cover), m = __potato.state.project.media.find(m => m.id === l.mediaId); return [l.x, l.y, m.w, m.h]; })()" % AC)
    assert L[2] > 100 and abs((L[0] + L[2] / 2) - 150) < 0.6 and abs((L[1] + L[3] / 2) - 150) < 0.6, L   # 그림이 커지고 가운데는 그대로
    a = page.evaluate(PX + "([[150, 150], [125, 150], [175, 150], [119, 150], [180, 150]])"); assert a[0] == WHITE and a[1] == WHITE and a[2] == WHITE and a[3] != WHITE and a[4] != WHITE, a
    assert P(page, AC + ".layers.find(l => l.cz === l.id).czShape") is None or P(page, AC + ".layers.find(l => l.cz === l.id).czShape.pad") == 2   # 고른 것만 바뀌어요

    # ---- 6) 메뉴: AI 칸의 '흰칠 넓히기·흐리게' 묶음 ----
    names = P(page, "__potato.cmds().filter(c => c.id.startsWith('cover.')).map(c => [c.id, c.menu, c.sub])")
    assert len(names) == 5 and all(m == 'AI' and s == '흰칠 넓히기·흐리게' for _, m, s in names), names

    # ---- 7) 컷 작업실: 자동 흰칠 요소도 넓히기·흐리게 ----
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(200)
    PG = "__potato.state.project.pages.find(p => p.id === __potato.state.project.activePage)"; ELS = PG + ".els"
    P(page, """(async () => { const cv = %s, f = new File([await new Promise(r => cv.toBlob(r, 'image/png'))], '흰칠.png', { type: 'image/png' }); const m = await __potato.store.addMedia(f, null, { hidden: true });
      await __potato.store.ensureBitmap(m.id); const pic = __potato.state.project.media.find(x => x.name === '파랑.png'); const p = %s;
      p.els = [{ id: 'c1', type: 'panel', x: 100, y: 100, w: 500, h: 400, mediaId: pic.id, ix: 0, iy: 0, is: 1, bw: 0, bc: '#111111' }]; __potato.store.commit('시험'); __potato.cut.addCz('c1', m.id); __potato.store.commit('시험: 흰칠'); __potato.cut.pick('c1'); __potato.cut.fitView('page'); window.__czm = m.id; })()""" % (CIRCLE, PG))
    page.wait_for_function(ELS + ".some(e => e.cz) && __potato.state.bitmaps.has(window.__czm)"); page.wait_for_timeout(300)
    RP = "(pts => { const pg = %s, c = document.createElement('canvas'); c.width = pg.w; c.height = pg.h; const g = c.getContext('2d'); __potato.cut.renderPage(g, pg); return pts.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)); })" % PG
    # 그림이 컷에 맞춰 0.5배 (1000×800 → 500×400): 원 가운데 (350, 300), 반지름 50
    k = P(page, "(() => { const pg = %s, c = document.createElement('canvas'); c.width = pg.w; c.height = pg.h; const g = c.getContext('2d'); __potato.cut.renderPage(g, pg); let n = 0; const d = g.getImageData(100, 100, 500, 400).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250) n++; return n; })()" % PG)
    assert P(page, "__potato.cfit.canShape()")
    for i in range(5): P(page, "__potato.run('cover.padUp')")
    page.wait_for_function(ELS + ".find(e => e.cz).czShape && " + ELS + ".find(e => e.cz).czShape.pad === 10", timeout=8000); page.wait_for_timeout(200)
    z = P(page, ELS + ".find(e => e.cz)"); assert z['mediaId'] != P(page, "window.__czm") and z['czShape']['base'] == P(page, "window.__czm"), z
    k2 = P(page, "(() => { const pg = %s, c = document.createElement('canvas'); c.width = pg.w; c.height = pg.h; const g = c.getContext('2d'); __potato.cut.renderPage(g, pg); let n = 0; const d = g.getImageData(100, 100, 500, 400).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250) n++; return n; })()" % PG)
    assert k2 > k * 1.1, (k, k2)   # 흰칠 넓이가 늘었어요 (10화소 → 컷에서는 5화소)
    # 고른 흰칠 요소의 속성 칸에 단추
    zid = z['id']; P(page, "__potato.cut.pick('%s')" % zid); page.wait_for_timeout(200)
    assert page.locator('.vid-side .cfit [aria-label="여유 10"]').count() == 1, page.locator('.vid-side .cfit').count()
    page.locator('.vid-side .cfit button[aria-label^="흰칠 가장자리 더 흐리게"]').click(); page.wait_for_function(ELS + ".find(e => e.cz).czShape.soft === 2", timeout=8000)
    page.keyboard.press('Control+z'); page.wait_for_function(ELS + ".find(e => e.cz).czShape.soft === 0", timeout=8000)

    assert not errs, errs
    br.close()
print('pote5 ok')
