# 포테 스튜디오 2단계 시험 (새 뼈대와 이미지 작업실):  node build.mjs && python3 -I tests/pote2.py
# - 메뉴는 작업실에 맞게 (파일·편집·보기 + 그 작업실 메뉴 둘 + 도움말), AI 메뉴는 없고 AI는 오른쪽 AI 칸에만
# - 실험실: 꺼 두면 더빙·캐릭터 작업실이 안 보이고, 켜면 바로 생겨요
# - 도구 줄: 고치기 붓(J)·스포이트(I), 이름이 바로 뜨는 말풍선, 가리기 붓 첫 안내는 그림을 가리지 않아요
# - 빠른 단추 줄, 넣기 단추, 움직임 끄기
# - 비교표에서 되살린 것: 보정 레이어, 레이어 효과(외곽선·그림자·빛), 그라디언트 화면, 폰 촬영·폴라로이드 틀, API 기록 CSV·작업별 합계, 영상 S 자석·Ctrl+M
import os, struct, zlib, tempfile
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js: page.evaluate(js)


def png(path, w, h, f):   # f(x, y) → (r, g, b, a)
    rows = b''.join(b'\x00' + bytes(c for x in range(w) for c in f(x, y)) for y in range(h))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + ch(b'IDAT', zlib.compress(rows)) + ch(b'IEND', b''))


D = tempfile.mkdtemp()
BG = os.path.join(D, '바탕.png'); png(BG, 200, 160, lambda x, y: (200, 60, 40, 255))   # 빨간 바탕
DOT = os.path.join(D, '점.png'); png(DOT, 60, 60, lambda x, y: (40, 90, 220, 255) if (x - 30) ** 2 + (y - 30) ** 2 < 400 else (0, 0, 0, 0))   # 가운데 파란 동그라미
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
PX = "(async (x, y) => { const f = await __potato.image.flatten(%s); return [...f.getContext('2d').getImageData(x, y, 1, 1).data]; })" % AC
LAST = lambda page: P(page, "__potato.store.history.items[__potato.store.history.at].label")

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True); page = ctx.new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.wait_for_selector('.dlg >> text=만19세 이상 성인입니까'); page.click('.dlg-foot button >> nth=0')
    page.wait_for_function("window.__potato && __potato.state.project")
    mb = lambda: page.locator('.mb-item').all_inner_texts()

    # ---- 메뉴: 작업실마다 ----
    assert mb() == ['파일', '편집', '보기', '레이어', '고르기', '도움말'], mb()
    page.keyboard.press('Alt+2'); page.wait_for_timeout(150); assert mb() == ['파일', '편집', '보기', '페이지', '요소', '도움말'], mb()
    page.keyboard.press('Alt+3'); page.wait_for_timeout(150); assert mb() == ['파일', '편집', '보기', '장면', '자막·글자', '도움말'], mb()
    assert P(page, "__potato.cmds().find(c => c.id === 'video.exportM').keys") == 'Ctrl+M'   # 8.x의 영상 내보내기 키도
    assert P(page, "__potato.settings.get('vidSnap')") is not False; page.locator('.vid-room').click(position={'x': 5, 'y': 5}); page.keyboard.press('Escape'); page.keyboard.press('s')
    assert P(page, "__potato.settings.get('vidSnap')") is False; page.keyboard.press('s'); assert P(page, "__potato.settings.get('vidSnap')") is True   # S = 시간 막대 자석
    page.keyboard.press('Alt+1'); page.wait_for_timeout(150)

    # ---- 실험실: 꺼 두면 안 보여요 ----
    assert page.locator('.switch-item >> text=캐릭터').count() == 0 and P(page, "__potato.cmds().some(c => c.id === 'ai.dub' || c.id === 'room.character')") is False
    page.keyboard.press('Control+,'); page.click('.set-tab >> text=실험실'); page.wait_for_selector('.lab-item'); n_lab = page.locator('.lab-item').count(); assert n_lab >= 5, n_lab
    page.locator('.lab-item', has_text='캐릭터').locator('input').check(); page.click('.dlg-foot >> text=닫기')
    page.wait_for_selector('.switch-item >> text=캐릭터'); assert P(page, "__potato.cmds().some(c => c.id === 'room.character')")
    P(page, "__potato.settings.set('lab', {})"); page.wait_for_timeout(150); assert page.locator('.switch-item >> text=캐릭터').count() == 0

    # ---- 그림 열기 → 도구 줄 ----
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(BG); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size >= 1"); page.wait_for_timeout(200)
    tips = page.locator('.tools .tool').evaluate_all("bs => bs.map(b => b.dataset.tip)")
    for t in ['옮기기', '자르기', '붓', '지우개', '가리기 붓 (수동 흰칠)', '고치기 붓', '글자', '스포이트', '화면 옮기기', '확대']: assert t in tips, (t, tips)
    assert tips.index('고치기 붓') > tips.index('가리기 붓 (수동 흰칠)') and tips.index('스포이트') > tips.index('글자'), tips
    page.hover('.tool[data-tip="고치기 붓"]'); page.wait_for_selector('.tip >> text=고치기 붓'); page.mouse.move(700, 400)   # 이름이 바로 떠요
    page.locator('.viewport').focus(); page.keyboard.press('j'); page.wait_for_timeout(100)
    assert P(page, "__potato.image.view.tool") == 'cover' and P(page, "__potato.settings.get('paint').cover") in ['heal', 'clone', 'dodge', 'burn', 'smudge', 'erase', 'aierase']
    assert page.locator('.tool.on').get_attribute('data-tip') == '고치기 붓' and page.locator('.optbar select[aria-label="고치는 방식"]').count() == 1
    page.keyboard.press('k'); page.wait_for_timeout(150)
    assert P(page, "__potato.settings.get('paint').cover") in ['white', 'mosaic', 'blur'] and page.locator('.tool.on').get_attribute('data-tip') == '가리기 붓 (수동 흰칠)'
    page.wait_for_selector('.coach'); assert P(page, "getComputedStyle(document.querySelector('.coach')).pointerEvents") == 'none'   # 첫 안내는 그림을 가리지 않아요
    page.keyboard.press('Escape'); page.wait_for_timeout(50); assert page.locator('.coach').count() == 0 and P(page, "__potato.settings.get('coachCover')") is True
    # 스포이트: 그림을 누르면 그 색이 붓 색이 돼요
    page.keyboard.press('i'); page.wait_for_timeout(80); vb = page.locator('canvas.viewport').bounding_box(); page.mouse.click(vb['x'] + vb['width'] / 2, vb['y'] + vb['height'] / 2); page.wait_for_timeout(150)
    pp = P(page, "__potato.settings.get('paint')"); assert '#c83c28' in (pp['color'].lower(), pp['ccolor'].lower()), pp   # 방금 쓴 붓(가리기 붓)의 색으로

    # ---- 빠른 단추·넣기 단추 ----
    page.keyboard.press('v'); P(page, "__potato.image.pickLayer(%s.layers[0].id)" % AC); page.wait_for_selector('.quickbar')
    qb = page.locator('.quickbar').inner_text(); assert '배경 지우기' in qb and '좌우 뒤집기' in qb and '복제' in qb, qb
    page.click('.quickbar >> text=복제'); page.wait_for_function("%s.layers.length === 2" % AC); page.keyboard.press('Control+z'); page.wait_for_function("%s.layers.length === 1" % AC)
    page.click('.optbar .insert-btn'); items = page.locator('.menu .menu-item').all_inner_texts(); page.keyboard.press('Escape')
    assert any('보정 레이어' in t for t in items) and any('카메라 틀' in t for t in items), items

    # ---- 보정 레이어: 아래 전체를 보정, 불투명도 = 진하기 ----
    P(page, "__potato.run('layer.addAdj')"); page.wait_for_function("%s.layers.some(l => l.adjLayer)" % AC)
    assert LAST(page) == '보정 레이어 넣기' and page.locator('.zone-tab[data-panel="adjust"].on').count() == 1 and page.locator('.adj-thumb').count() == 1
    before = P(page, PX + "(100, 80)")
    P(page, "(() => { const l = %s.layers.find(l => l.adjLayer); l.adj = { bright: -100 }; __potato.store.commit('보정'); })()" % AC); px = P(page, PX + "(100, 80)")
    assert px[0] < 10 and px[1] < 10 and before[0] > 150, (before, px)
    P(page, "(() => { const l = %s.layers.find(l => l.adjLayer); l.opacity = 0.5; __potato.store.commit('불투명도'); })()" % AC); half = P(page, PX + "(100, 80)")
    assert 80 < half[0] < 120, half
    P(page, "(() => { const l = %s.layers.find(l => l.adjLayer); l.visible = false; __potato.emit(); })()" % AC); assert P(page, PX + "(100, 80)")[:3] == before[:3]
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); page.wait_for_function("!%s.layers.some(l => l.adjLayer)" % AC)

    # ---- 레이어 효과: 그림 모양을 따라 외곽선·그림자·빛 ----
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.place')")
    fc.value.set_files(DOT); page.wait_for_function("%s.layers.length === 2" % AC); page.wait_for_timeout(200)
    P(page, "(() => { const l = %s.layers[1]; l.x = 70; l.y = 50; l.scale = 1; __potato.image.pickLayer(l.id); __potato.store.commit('자리'); })()" % AC)
    page.click('.zone-tab[data-panel="props"]'); page.wait_for_selector('h3.sec >> text=레이어 효과')
    out0 = P(page, PX + "(100, 50 + 30 - 22)")   # 동그라미(반지름 20) 바로 바깥
    page.check('input[aria-label="외곽선"]'); page.wait_for_function("!!%s.layers[1].fx && !!%s.layers[1].fx.line" % (AC, AC)); assert LAST(page) == '외곽선 켜기'
    out1 = P(page, PX + "(100, 50 + 30 - 22)"); assert out1[0] > 230 and out1[1] > 230 and out0[0] < 230, (out0, out1)   # 흰 외곽선
    page.uncheck('input[aria-label="외곽선"]'); page.wait_for_function("!%s.layers[1].fx" % AC)
    page.check('input[aria-label="그림자"]'); page.wait_for_function("!!(%s.layers[1].fx || {}).shadow" % AC)
    sh = P(page, PX + "(100 + 20, 80 + 20)"); far = P(page, PX + "(100 - 22, 80 - 22)"); assert sh[0] < far[0] - 30, (sh, far)   # 오른쪽 아래로 떨어지는 그림자
    page.uncheck('input[aria-label="그림자"]'); page.check('input[aria-label="빛"]'); page.wait_for_function("!!(%s.layers[1].fx || {}).glow" % AC)
    gl = P(page, PX + "(100, 80 - 24)"); assert gl[1] > 90, gl   # 노란 빛이 둘레에
    page.uncheck('input[aria-label="빛"]')

    # ---- 그라디언트 화면, 폰 촬영·폴라로이드 틀 ----
    INS = lambda k: (page.keyboard.press('v'), page.click('.optbar .insert-btn'), page.click('.menu-item >> text=%s…' % k))
    INS('도형'); page.click('.menu-item >> text=그라디언트 화면'); page.wait_for_function("%s.layers.at(-1).name === '그라디언트 화면'" % AC)
    top, bot = P(page, PX + "(100, 3)"), P(page, PX + "(100, 156)"); assert bot[0] < top[0] - 60, (top, bot)   # 아래로 갈수록 어두워요
    page.click('.zone-tab[data-panel="props"]'); page.wait_for_selector('select[aria-label="물드는 쪽"]'); page.select_option('select[aria-label="물드는 쪽"]', 'down')
    page.wait_for_function("%s.layers.at(-1).el.gdir === 'down'" % AC); page.wait_for_timeout(300); top, bot = P(page, PX + "(100, 3)"), P(page, PX + "(100, 156)"); assert top[0] < bot[0] - 60, (top, bot)
    page.keyboard.press('Delete'); page.wait_for_timeout(100)
    for nm in ['폰 촬영', '폴라로이드']:
        INS('카메라 틀'); page.click('.menu-item >> text=%s' % nm); page.wait_for_function("%s.layers.at(-1).name === '%s'" % (AC, nm))
    paper = P(page, PX + "(100, 150)"); assert paper[0] > 230 and paper[1] > 230, paper   # 폴라로이드 아래 넓은 종이
    assert P(page, "__potato.cmds().length") > 100 and not errs, errs

    # ---- API 기록: 작업별 합계와 CSV ----
    P(page, "localStorage.setItem('pote.usage', JSON.stringify([{ t: Date.now(), proj: '내 만화', kind: 'translate', model: 'gemini-3.5-flash', in: 1200, out: 800, th: 0 }, { t: Date.now() - 1000, proj: '다른 작업', kind: 'dub', model: 'gemini-3.8-flash-tts', in: 300, out: 2000, th: 0 }]))")
    P(page, "__potato.run('help.usage')"); page.wait_for_selector('.dlg >> text=작업별 합계'); assert page.locator('.use-proj tr').count() == 2
    with page.expect_download() as dl: page.click('.dlg-foot >> text=CSV로 저장')
    assert dl.value.suggested_filename.endswith('.csv'), dl.value.suggested_filename
    csv = open(dl.value.path(), encoding='utf-8-sig').read(); assert csv.startswith('시각,작업,종류,모델') and '내 만화' in csv and '번역' in csv, csv[:200]
    page.keyboard.press('Escape')

    # ---- 한 글자씩 나누기 (이미지·컷): 보이는 모습은 그대로, 글자마다 따로 ----
    P(page, "(() => { for (const l of %s.layers) l.visible = false; __potato.emit(); })()" % AC)
    vb = page.locator('canvas.viewport').bounding_box(); page.keyboard.press('t'); page.mouse.click(vb['x'] + vb['width'] / 2, vb['y'] + vb['height'] / 2)
    page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('가나다'); page.keyboard.press('Escape'); page.wait_for_function("__potato.store.history.items[__potato.store.history.at].label === '글자 넣기'")
    SUM = "(async () => { const f = await __potato.image.flatten(%s), d = f.getContext('2d').getImageData(0, 0, f.width, f.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 128 && d[i - 3] < 100 ? 1 : 0; return n; })()" % AC
    ink0 = P(page, SUM); n0 = P(page, "%s.layers.length" % AC)
    page.keyboard.press('v'); page.locator('canvas.viewport').click(button='right', position={'x': vb['width'] / 2, 'y': vb['height'] / 2}); page.click('.menu-item >> text=한 글자씩 나누기')
    page.wait_for_function("__potato.store.history.items[__potato.store.history.at].label === '한 글자씩 나누기'")
    ts = P(page, "%s.layers.slice(-3).map(l => [l.text.text, l.x])" % AC); assert [t[0] for t in ts] == ['가', '나', '다'] and ts[0][1] < ts[1][1] < ts[2][1] and P(page, "%s.layers.length" % AC) == n0 + 2, ts
    ink1 = P(page, SUM); assert ink0 > 50 and abs(ink1 - ink0) < ink0 * 0.12, (ink0, ink1)   # 글자 자리가 그대로
    page.keyboard.press('Control+z'); page.wait_for_function("%s.layers.length === %d" % (AC, n0))
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200); P(page, "__potato.state.project.pages.length || __potato.run('cut.newPage')"); page.wait_for_timeout(300); vb = page.locator('.viewport-wrap:visible').first.bounding_box()
    page.locator('button.tool[aria-label="글자"]:visible').first.click(); page.mouse.click(vb['x'] + vb['width'] / 2, vb['y'] + vb['height'] / 3); page.wait_for_selector('textarea.cut-edit')
    page.keyboard.type('하나둘'); page.keyboard.press('Escape'); page.wait_for_timeout(200)
    PG = "__potato.state.project.pages.find(p => p.id === __potato.state.project.activePage)"
    n0 = P(page, PG + ".els.length"); e0 = P(page, PG + ".els.find(e => e.text === '하나둘')"); P(page, "__potato.cut.pick('%s')" % e0['id'])
    P(page, "__potato.run('cut.splitText')"); es = P(page, PG + ".els.filter(e => e.type === 'text')")
    assert [e['text'] for e in es] == ['하', '나', '둘'] and len({e['gid'] for e in es}) == 1 and P(page, PG + ".els.length") == n0 + 2, es
    mid = lambda e: e['x'] + e['w'] / 2; assert e0['x'] < mid(es[0]) < mid(es[1]) < mid(es[2]) < e0['x'] + e0['w'] and all(abs(e['y'] + e['h'] / 2 - e0['y'] - e0['h'] / 2) < 3 for e in es), (e0, es)
    page.keyboard.press('Alt+1'); page.wait_for_timeout(150)

    # ---- 움직임 끄기 ----
    P(page, "__potato.settings.set('motion', false)"); assert P(page, "document.documentElement.hasAttribute('data-calm')")
    P(page, "__potato.settings.set('motion', true)")
    assert not errs, errs
    br.close()
print('통과')
