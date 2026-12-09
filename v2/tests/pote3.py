# 포테 스튜디오 시험 3 (베타 3):
# - 붓질: 손을 떼면 곧바로 기록되고(파일로 굽는 일은 뒤에서), 빨리 이어 그어도 앞의 획이 사라지지 않아요. 다시 열어도 그대로
# - 그림판은 1000개까지, 탭 줄·도구 줄은 바뀔 때만 다시 만들고, 멀리 있는 그림판의 그림은 메모리에서 내려요
# - 한쪽 탭을 바꿔도 가운데와 반대쪽 자리는 다시 만들지 않아요 (움직임이 처음부터 다시 돌지 않게). 작업실 바꾸기의 칸 바탕도 그대로
# - 기본 편집: 새 빈 레이어, 새 빈 그림판, 채우기(페인트통), 지금 색으로 채우기, 그림판 뒤집기, 레이어 맨 위로·맨 아래로
# - 자동 흰칠: 모양 모델이 가릴 곳을 땄으면, 모양 모델이 못 본 찾기 상자를 타원으로 더 칠하지 않아요 (아주 확실한 것만)
import os, sys, tempfile, struct, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


# 흰 바탕 한가운데 검은 테두리 네모 (안쪽은 흰색): 채우기가 테두리에서 멈추는지 봐요
def pic(x, y):
    edge = (100 <= x < 300 and 80 <= y < 220) and not (106 <= x < 294 and 86 <= y < 214)
    return (0, 0, 0, 255) if edge else (255, 255, 255, 255)


tmp = tempfile.mkdtemp(); src = os.path.join(tmp, '네모.png'); open(src, 'wb').write(png_bytes(400, 300, pic))
P = lambda page, js: page.evaluate(js)
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
HN = "__potato.store.history.items.length"
# 그림판 좌표의 한 점 색 (보이는 그대로 합친 것)
PX = "(async (x, y) => { const c = %s, f = await __potato.image.flatten(c); const d = f.getContext('2d').getImageData(x, y, 1, 1).data; return [d[0], d[1], d[2], d[3]]; })" % AC

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(src)
    page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(300)
    box = page.locator('.viewport').bounding_box()
    # 그림판 좌표 → 화면 좌표
    at = lambda x, y: tuple(P(page, "(() => { const v = __potato.image.view, r = document.querySelector('.viewport').getBoundingClientRect(); return [r.left + v.ox + %f * v.zoom, r.top + v.oy + %f * v.zoom]; })()" % (x, y)))

    # ---- 1) 붓질: 곧바로 기록, 빨리 이어 그어도 앞 획이 남아요 ----
    page.keyboard.press('p'); h0 = P(page, HN)
    for i in range(6):
        x0, y0 = at(20 + i * 12, 20); x1, y1 = at(20 + i * 12, 60)
        page.mouse.move(x0, y0); page.mouse.down(); page.mouse.move(x1, y1, steps=3); page.mouse.up()   # 기다리지 않고 바로 다음 획
    page.wait_for_function(HN + " === %d" % (h0 + 6), timeout=5000)
    page.wait_for_timeout(100)
    for i in range(6):
        px = page.evaluate(PX + "(%d, 40)" % (20 + i * 12)); assert px[0] < 80, (i, px)   # 여섯 획이 다 남아 있어요
    assert len(P(page, AC + ".layers")) == 2   # 그리기 레이어 하나에
    # 뒤에서 굽던 그림이 다 저장된 뒤 다시 열어도 그대로
    P(page, "__potato.store.saveNow()"); page.wait_for_function("__potato.state.saved === true"); page.reload(); page.wait_for_function("window.__potato && __potato.state.project && __potato.state.project.canvases.length === 1")
    page.wait_for_function("__potato.image && __potato.state.bitmaps.size >= 2", timeout=8000)
    px = page.evaluate(PX + "(32, 40)"); assert px[0] < 80, px
    # 되돌리기: 획 하나씩
    page.locator('.viewport').focus(); page.keyboard.press('Control+z'); page.wait_for_timeout(300)

    # ---- 2) 기본 편집 ----
    n0 = len(P(page, AC + ".layers")); page.keyboard.press('Alt+Shift+N'); page.wait_for_function(AC + ".layers.length === %d" % (n0 + 1))
    top = P(page, "(() => { const c = %s, l = c.layers.find(l => l.id === __potato.state.project.sel); return [l.name, !!l.paint, c.layers.indexOf(l)]; })()" % AC); assert top[0].startswith('레이어 ') and top[1], top
    assert page.locator('.pin-head button[aria-label="새 빈 레이어"]').count() == 1
    # 채우기(G): 네모 안을 누르면 테두리 안쪽만 채워요. 새 레이어에 들어가요
    page.keyboard.press('g'); assert P(page, "__potato.image.view.tool") == 'fill'
    P(page, "__potato.settings.set('paint', { ...(__potato.settings.get('paint') || {}), color: '#ff0000', alpha: 100, ftol: 20, fcontig: true })")
    x, y = at(200, 150); h1 = P(page, HN); page.mouse.click(x, y); page.wait_for_function(HN + " === %d" % (h1 + 1), timeout=8000)
    a = page.evaluate(PX + "(200, 150)"); b = page.evaluate(PX + "(350, 150)"); e = page.evaluate(PX + "(102, 150)")
    assert a[0] > 200 and a[1] < 60 and b[1] > 200 and e[0] < 60, (a, b, e)   # 안쪽은 빨강, 바깥은 그대로 흰색, 테두리는 검정
    assert len(P(page, AC + ".layers")) == n0 + 1 and P(page, "__potato.store.history.items[__potato.store.history.at].label") == '채우기'
    # 지금 색으로 채우기 (Alt+Backspace): 고른 곳이 없으면 전체
    P(page, "__potato.settings.set('paint', { ...(__potato.settings.get('paint') || {}), color: '#0000ff' })"); h1 = P(page, HN); P(page, "__potato.run('layer.fillColor')"); page.wait_for_function(HN + " === %d" % (h1 + 1))
    b = page.evaluate(PX + "(350, 150)"); assert b[2] > 200 and b[0] < 60, b
    page.keyboard.press('Control+z'); page.wait_for_timeout(300)
    # 맨 아래로·맨 위로
    lid = P(page, "__potato.state.project.sel"); P(page, "__potato.run('layer.bottom')"); assert P(page, AC + ".layers[0].id") == lid
    P(page, "__potato.run('layer.top')"); assert P(page, AC + ".layers.slice(-1)[0].id") == lid
    # 그림판 전체 좌우로 뒤집기: 왼쪽에 그은 획이 오른쪽으로
    before = page.evaluate(PX + "(20, 40)"); P(page, "__potato.run('canvas.flipX')"); page.wait_for_timeout(200)
    after = page.evaluate(PX + "(379, 40)"); assert before[0] < 80 and after[0] < 80, (before, after)
    P(page, "__potato.run('canvas.flipX')"); page.wait_for_timeout(100)
    # 새 빈 그림판
    P(page, "__potato.run('canvas.new')"); page.wait_for_selector('.dlg >> text=새 빈 그림판'); page.fill('.dlg input[aria-label="폭"]', '640'); page.fill('.dlg input[aria-label="높이"]', '480'); page.click('.dlg >> text="만들기"')
    page.wait_for_function("__potato.state.project.canvases.length === 2")
    nc = P(page, "(() => { const c = %s; return [c.w, c.h, c.layers.map(l => l.name), c.layers.map(l => !!l.paint)]; })()" % AC); assert nc == [640, 480, ['바탕', '레이어 1'], [False, True]], nc
    w = page.evaluate(PX + "(10, 10)"); assert w[:3] == [255, 255, 255], w

    # ---- 3) 화면: 한쪽 탭을 바꿔도 가운데·반대쪽은 그대로 ----
    P(page, "(() => { window.MID = document.querySelector('.work > .mid'); window.LEFT = document.querySelector('.work > .zone.left'); window.RIGHT = document.querySelector('.work > .zone.right'); window.PILL = document.querySelector('.sw-pill'); })()")
    page.click('.zone.right .zone-tab[data-panel="ai"]'); page.wait_for_selector('.zone.right .zone-tab.on[data-panel="ai"]')
    same = P(page, "[document.querySelector('.work > .mid') === MID, document.querySelector('.work > .zone.left') === LEFT, document.querySelector('.work > .zone.right') === RIGHT, document.querySelector('.zone.right .zone-body').classList.contains('fresh'), document.querySelector('.zone.left .zone-body').classList.contains('fresh')]")
    assert same[0] and same[1] and not same[2] and same[3], same   # 바뀐 오른쪽만 새로
    page.click('.zone.left .zone-tab[data-panel="sfx"]'); page.wait_for_selector('.zone.left .zone-tab.on[data-panel="sfx"]')
    assert page.locator('.zone.right .zone-tab.on[data-panel="ai"]').count() == 1   # 왼쪽을 바꿔도 오른쪽 탭은 그대로 (예전 값으로 되돌아가지 않아요)
    page.click('.zone.left .zone-tab[data-panel="media"]'); page.click('.zone.right .zone-tab[data-panel="props"]')
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200); assert P(page, "document.querySelector('.sw-pill') === PILL && document.querySelector('.switch-item.on').textContent") == '컷'
    assert P(page, "parseFloat(PILL.style.width) > 10")
    page.keyboard.press('Alt+1'); page.wait_for_timeout(200)
    # 탭 줄은 바뀔 때만 다시 만들어요
    P(page, "window.TAB0 = document.querySelector('.doc-strip .doc-tab')"); P(page, "__potato.emit()"); page.wait_for_timeout(100); assert P(page, "document.querySelector('.doc-strip .doc-tab') === TAB0")

    # ---- 4) 그림판 1000개까지, 멀리 있는 그림판의 그림은 내려요 ----
    assert P(page, "__potato.image.MAX_TABS") == 1000
    P(page, "(async () => { const c = document.createElement('canvas'); c.width = 1000; c.height = 1000; c.getContext('2d').fillRect(0, 0, 500, 500); const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.7)), fs = []; for (let i = 0; i < 40; i++) fs.push(new File([b], `여러${i + 1}.jpg`, { type: 'image/jpeg' })); await __potato.image.importFiles(fs, { asNew: true }); })()")
    page.wait_for_function("__potato.state.project.canvases.length === 42", timeout=30000); page.wait_for_timeout(300)
    assert page.locator('.toast >> text=나머지').count() == 0
    P(page, "(async () => { for (const c of __potato.state.project.canvases) for (const l of c.layers) await __potato.store.ensureBitmap(l.mediaId); })()"); page.wait_for_timeout(200)
    n1 = P(page, "__potato.state.bitmaps.size"); freed = P(page, "__potato.store.trimBitmaps(8e6)"); n2 = P(page, "__potato.state.bitmaps.size")
    assert n1 >= 42 and freed >= 20 and n2 < n1, (n1, freed, n2)
    near = P(page, "(() => { const p = __potato.state.project, i = p.canvases.findIndex(c => c.id === p.activeCanvas); return p.canvases[i].layers.every(l => __potato.state.bitmaps.has(l.mediaId)); })()"); assert near   # 보던 그림판은 그대로
    page.locator('.viewport').focus(); page.keyboard.press('End') if False else None
    P(page, "__potato.image.showCanvas(__potato.state.project.canvases[41].id)"); page.wait_for_function("__potato.state.project.canvases[41].layers.every(l => __potato.state.bitmaps.has(l.mediaId))", timeout=8000)   # 내린 그림은 다시 볼 때 읽어 와요

    # ---- 5) 자동 흰칠: 엉뚱한 곳에 타원을 더 칠하지 않아요 ----
    r = P(page, """(() => { const A = __potato.legacyAi(); Object.assign(A.czCfg, { model: 'fast', shape: 'contour', sens: 50, male: true, female: true, anus: false, small: false });
      const mkSt = (boxes, segs) => { const st = A.czNewState(400, 400, 0); st.cands['deep'] = boxes.map(b => ({ ...b, m: 'deep', sc: { penis: b.s } })); st.segi['segN'] = segs; st.checkSig = 'x'; for (const b of boxes) st.sam.set([b.x, b.y, b.w, b.h].join(','), 0); return st; };
      const seg = { c: 'penis', s: 0.9, x: 50, y: 50, w: 40, h: 40, data: new Uint8Array(1600).fill(1) };
      const cnt = (M, x0, y0, x1, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += M[y * 400 + x]; return n; };
      const hit = { x: 45, y: 45, w: 50, h: 50, s: 0.8 }, stray = { x: 300, y: 300, w: 40, h: 40, s: 0.3 }, sure = { x: 300, y: 300, w: 40, h: 40, s: 0.9 };
      const a = A.czComposeMask(mkSt([hit, stray], [seg])), b = A.czComposeMask(mkSt([hit, sure], [seg])), c = A.czComposeMask(mkSt([stray], []));
      return [cnt(a, 40, 40, 100, 100), cnt(a, 280, 280, 360, 360), cnt(b, 280, 280, 360, 360), cnt(c, 280, 280, 360, 360)]; })()""")
    assert r[0] >= 1600 and r[1] == 0 and r[2] > 500 and r[3] > 500, r   # 모양을 딴 곳은 칠하고, 모양 모델이 못 본 낮은 점수 상자는 안 칠해요. 아주 확실하거나 모양을 하나도 못 땄을 때는 칠해요
    assert not errs, errs
    br.close()
print('pote3 통과')
