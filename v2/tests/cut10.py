# 컷 작업실 시험 4: 긴 페이지 보기(폭 맞춤·스크롤 막대·새로 만든 곳으로 가기), 세로 자동 배치 기본값, 설정 칸 화살표·막대,
# 컷 작업실 단축키(Ctrl+E·Alt+W·Ctrl+O·Ctrl+0·Ctrl+1), 잠근 것·숨긴 것 고르기, 복사본 묶음, 미리보기 아껴 그리기,
# 넣기 자리(X·Y와 꼬리, 글자 도구, 여기에 넣기), 묶인 컷의 그림 옮기기
# 둘째 묶음: 자동 흰칠이 그림을 따라가기, 돌린 가리기, 나누기·자르기의 그림 자리, 투명한 그림 놓기, 마지막 설정 기억·글자에 맞추기, 여럿 고르기
# 셋째 묶음: 내보내기 조각·가린 판/원본 판, 그림 속 글자 번역·대사 다듬기 창, 효과음 팩, 펜 굵기·가리기 지우개, 요소 목록 차례·이름·진하기·섞는 법
import io, json, os, struct, sys, tempfile, zipfile, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def pngb(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')
def png(name, w, h, f):
    p = os.path.join(D, name); open(p, 'wb').write(pngb(w, h, f)); return p
D = tempfile.mkdtemp()
A = png('줄무늬.png', 400, 300, lambda x, y: (230, 60, 60, 255) if (x // 10 + y // 10) % 2 else (250, 250, 250, 255))
B = png('반반.png', 200, 200, lambda x, y: (40, 90, 220, 255) if x < 100 else (250, 200, 40, 255))
C = png('세로.png', 120, 300, lambda x, y: (60, 160, 90, 255))
P = lambda page, js: page.evaluate(js)
czbad = lambda page: page.evaluate("__potato.cut.czStaleIds()")
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
PG = "__potato.state.project.pages.find(p => p.id === __potato.state.project.activePage)"; ELS = PG + ".els"
EL = lambda i: ELS + ".find(e => e.id === '%s')" % i
# 보관함은 넣을 때 이름 차례(숫자 차례)로 늘어서요. 그래서 그림 id는 넣은 파일 차례대로 이름으로 찾고, 썸네일도 이름으로 집어요
ids = lambda page, paths: P(page, "%s.map(n => __potato.state.project.media.find(m => m.name === n).id)" % json.dumps([os.path.basename(x) for x in paths]))
MED = lambda path: '.media >> text="%s"' % os.path.basename(path)
with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    downs = []; page.on('download', lambda d: downs.append(d.suggested_filename))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([A, B, C]); page.wait_for_function("__potato.state.project.media.length === 3")
    mids = ids(page, [A, B, C])
    # 이미지 작업실에 그림판을 하나 열어 둬요 (컷 작업실 단축키가 이쪽으로 새지 않는지 보려고)
    page.dblclick(MED(A)); page.wait_for_function("__potato.state.project.canvases.length === 1"); nl = P(page, "__potato.state.project.canvases[0].layers.length")
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(200)
    box = page.locator('.viewport').bounding_box(); V = lambda: P(page, "__potato.cut.view()")
    SX = lambda x: box['x'] + V()['ox'] + x * V()['zoom']; SY = lambda y: box['y'] + V()['oy'] + y * V()['zoom']
    SEL = lambda: P(page, "__potato.cut.sel()")
    # ---- CUT-4: 컷 작업실 단축키는 이 페이지 일을 해요 ----
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+e'); page.wait_for_selector('.dlg >> text=세로로 자르기'); assert not downs, downs   # 이미지 작업실 그림(nai_00.png)이 저장되면 안 돼요
    page.click('.dlg-foot >> text=취소')
    page.keyboard.press('Alt+w'); page.wait_for_selector('.toast >> text=이 페이지에 그림이 든 컷이 없어요'); assert P(page, "__potato.state.project.canvases[0].layers.length") == nl
    page.keyboard.press('Control+1'); assert abs(V()['zoom'] - 1) < 1e-6
    page.click('.st-btn >> text=100%'); page.wait_for_timeout(100); assert abs(V()['zoom'] - 1) > 0.05 and V()['how'] == 'page'   # 아래 상태 줄의 배율을 눌러도 이 페이지를 맞춰요
    n0 = P(page, ELS + ".length")
    with page.expect_file_chooser() as fc: page.keyboard.press('Control+o')
    fc.value.set_files([C]); page.wait_for_function(ELS + ".length === %d" % (n0 + 1)); assert P(page, "__potato.state.project.media.length") == 4 and P(page, ELS + ".at(-1).type") == 'panel'
    page.keyboard.press('Control+z'); page.wait_for_function(ELS + ".length === %d" % n0)
    for k in ['cut.exportDlg', 'cut.censor', 'cut.open', 'cut.fit', 'cut.zoom100']: assert P(page, "__potato.cmds().some(c => c.id === '%s' && c.menu === '컷')" % k), k   # 메뉴·명령 찾기에도 있어요
    assert not errs, errs
    # ---- CUT-1: 긴 페이지는 폭에 맞춰 맨 위부터, Ctrl+0으로 폭 맞춤·전체 보기를 오가요 ----
    page.fill('.vid-side input[aria-label="높이"]', '22000'); page.keyboard.press('Tab'); assert P(page, PG + ".h") == 22000
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+0'); page.wait_for_timeout(100); v = V()
    assert v['how'] == 'width' and abs(v['zoom'] - (box['width'] - 48) / 800) < 0.01 and abs(v['oy'] - 24) < 0.5, v   # 3%가 아니라 폭에 맞춰요
    page.keyboard.press('Control+0'); page.wait_for_timeout(100); assert V()['how'] == 'page' and V()['zoom'] < 0.05
    page.keyboard.press('Control+0'); page.wait_for_timeout(100); assert V()['how'] == 'width'
    # 스크롤 막대: 폭 맞춤일 때 오른쪽에 보이고, 끌면 내려가요. 빈 곳을 누르면 한 화면씩. 전체 보기에서는 숨어요
    vb = page.locator('.cut-scroll >> nth=0'); assert vb.is_visible() and not page.locator('.cut-scroll >> nth=1').is_visible()
    th = vb.locator('div').bounding_box(); oy0 = V()['oy']; page.mouse.move(th['x'] + 4, th['y'] + 5); page.mouse.down(); page.mouse.move(th['x'] + 4, th['y'] + 205, steps=5); page.mouse.up()
    assert V()['oy'] < oy0 - 3000, (oy0, V()['oy'])   # 막대를 200px 끌면 긴 페이지에서는 한참 내려가요
    tr = vb.bounding_box(); th = vb.locator('div').bounding_box(); oy1 = V()['oy']; page.mouse.click(tr['x'] + 5, th['y'] + th['height'] + 40); assert abs(V()['oy'] - (oy1 - box['height'] * 0.9)) < 2
    page.keyboard.press('Home'); assert abs(V()['oy'] - 24) < 0.5; page.keyboard.press('PageDown'); assert abs(V()['oy'] - (24 - box['height'] * 0.9)) < 1
    page.keyboard.press('End'); assert abs(V()['oy'] + 22000 * V()['zoom'] - (box['height'] - 24)) < 1; shot(page, '110-long-end')
    page.keyboard.press('Home'); P(page, "__potato.cut.fitView('page')"); page.wait_for_timeout(50); assert not vb.is_visible(); page.keyboard.press('Control+0')
    # 요소 목록에서 화면 밖의 요소를 누르면 화면이 그쪽으로 가요
    P(page, "(() => { %s.push({ id: 'far', type: 'bubble', shape: 'ellipse', x: 200, y: 15000, w: 300, h: 180, text: '저 아래', size: 30, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, tail: true, tx: 260, ty: 15240 }); __potato.store.commit('시험: 아래 말풍선'); })()" % ELS)
    page.keyboard.press('Escape'); page.click('.vid-side .el-name >> text=저 아래'); page.wait_for_function("__potato.cut.sel() === 'far'"); f = P(page, EL('far'))
    assert 0 <= SY(f['y']) - box['y'] and SY(f['y'] + f['h']) - box['y'] <= box['height'], (SY(f['y']), box)
    # 긴 페이지에 컷 모양을 넣으면 새 컷이 있는 곳으로 화면이 가요
    page.keyboard.press('Escape'); page.keyboard.press('Home'); page.click('.cut-bar >> text=컷 나누기'); page.click('.menu-item >> text=모양 골라서 나누기'); page.click('.tpl-item >> text=4컷'); made = P(page, "__potato.cut.selected()")
    assert len(made) == 4; ys = [P(page, EL(i) + ".y") for i in made]; assert min(ys) > 15000 and 0 <= SY(min(ys)) - box['y'] < box['height'], (ys, SY(min(ys)))
    shot(page, '111-long-template'); page.keyboard.press('Escape')
    # 페이지를 옮기면 긴 페이지는 다시 폭 맞춤·맨 위에서 열려요. 아래 줄 미리보기는 찌그러지지 않게 윗부분만
    page.locator('canvas.viewport').focus(); page.keyboard.press('End'); P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(100); assert V()['how'] == 'width' and abs(V()['oy'] - 24) < 0.5   # 새 페이지도 같은 크기(긴 페이지)
    page.click('.cut-page >> nth=0'); page.wait_for_timeout(100); assert V()['how'] == 'width' and abs(V()['oy'] - 24) < 0.5
    page.wait_for_timeout(500); tb = P(page, "[...document.querySelectorAll('.cut-thumb')].map(c => [c.width, c.height])"); assert tb[0] == [96, 152] and tb[1] == [96, 152], tb
    # ---- 세로로 자동 배치: 8.x 기본값(여백 0·간격 80·테두리 0), 새 페이지에 넣기, 지우지 않고 이어서 ----
    P(page, "(() => { __potato.picked.clear(); %s.forEach(id => __potato.picked.add(id)); __potato.emit(); })()" % json.dumps(mids[:2])); page.click('.cut-page >> nth=1'); page.keyboard.press('Escape')
    np0 = P(page, "__potato.state.project.pages.length"); n1 = P(page, ELS + ".length")
    page.click('.vid-side >> text=세로로 자동 배치…'); page.wait_for_selector('.dlg >> text=새 페이지에')
    assert [page.input_value('.dlg input[aria-label="%s"]' % k) for k in ['옆 여백', '컷 사이 간격', '테두리']] == ['0', '80', '0']
    page.check('.dlg input[name=cutStackWhere] >> nth=1'); page.click('.dlg-foot >> text=배치하기'); page.wait_for_function("__potato.state.project.pages.length === %d" % (np0 + 1))
    ng = P(page, PG); assert len(ng['els']) == 2 and ng['els'][0]['y'] == 0 and ng['els'][0]['bw'] == 0 and ng['els'][1]['y'] == 600 + 80 and ng['h'] == 600 + 80 + 800, (ng['h'], [(e['y'], e['h']) for e in ng['els']])   # 새 페이지 높이는 내용에 꼭 맞아요
    page.keyboard.press('Control+z'); page.wait_for_function("__potato.state.project.pages.length === %d" % np0); assert P(page, ELS + ".length") == n1
    # 같은 페이지에서 '이어서': 빈 컷은 (고르면) 지우고, 그림 든 것·말풍선은 그대로 둔 채 그 아래로 이어요
    P(page, "(() => { %s.push({ id: 'keep', type: 'bubble', shape: 'ellipse', x: 100, y: 1300, w: 200, h: 120, text: '남아요', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3 }); __potato.store.commit('시험: 말풍선'); })()" % ELS)
    page.click('.vid-side >> text=세로로 자동 배치…'); page.wait_for_selector('.dlg >> text=빈 컷 1개는 지우고'); page.click('.dlg-foot >> text=배치하기'); page.wait_for_timeout(150)
    es = P(page, ELS); assert [e['id'] for e in es if e['type'] == 'bubble'] == ['keep'] and len([e for e in es if e['type'] == 'panel']) == 2 and min(e['y'] for e in es if e['type'] == 'panel') == 1420 + 80, [(e['type'], e['y']) for e in es]
    page.keyboard.press('Control+z'); P(page, "__potato.picked.clear()")
    # ---- CUT-2: 오른쪽 숫자 칸에서 화살표를 여러 번 눌러도 칸에 머물고, 기록은 한 번이에요 ----
    P(page, "(() => { const p = %s; p.els = [{ id: 'k1', type: 'panel', x: 40, y: 40, w: 500, h: 400, mediaId: '%s', ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }]; p.h = 1280; __potato.store.commit('시험: 컷 하나'); __potato.cut.pick('k1'); })()" % (PG, mids[0]))
    P(page, "__potato.cut.fitView('page')"); hn = P(page, "__potato.store.history.items.length")
    page.click('.vid-side input[aria-label="테두리"]'); [page.keyboard.press('ArrowUp') for _ in range(3)]
    assert P(page, EL('k1') + ".bw") == 7 and P(page, EL('k1') + ".y") == 40 and P(page, "document.activeElement.getAttribute('aria-label')") == '테두리'
    page.wait_for_timeout(800); assert P(page, "__potato.store.history.items.length") == hn + 1 and P(page, "__potato.store.history.items.at(-1).label") == '테두리' and P(page, "document.activeElement.getAttribute('aria-label')") == '테두리'
    page.keyboard.press('ArrowDown'); page.keyboard.press('Tab'); assert P(page, EL('k1') + ".bw") == 6 and P(page, "__potato.store.history.items.length") == hn + 2   # 칸을 떠나면 바로 기록
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); assert P(page, EL('k1') + ".bw") == 4
    # 눈으로 맞추는 값은 막대로: 끄는 동안 그림이 바뀌고, 손을 떼면 한 번 기록해요. 8.x에 있던 값(톤 각도·색, 집중선 중심 등)도 있어요
    page.click('.vid-side summary >> text=보정·톤·효과선'); rb = page.locator('.vid-side input[aria-label="밝기 막대"]').bounding_box(); hn = P(page, "__potato.store.history.at")
    page.mouse.move(rb['x'] + rb['width'] * 0.43, rb['y'] + rb['height'] / 2); page.mouse.down(); page.mouse.move(rb['x'] + rb['width'] * 0.8, rb['y'] + rb['height'] / 2, steps=6); assert P(page, EL('k1') + ".bright") > 140 and P(page, "__potato.store.history.at") == hn
    page.mouse.up(); page.wait_for_timeout(100); assert P(page, "__potato.store.history.at") == hn + 1 and P(page, "__potato.store.history.items.at(-1).label") == '밝기'
    assert page.input_value('.vid-side input[aria-label="밝기"]') == str(P(page, EL('k1') + ".bright"))
    page.check('.vid-side label:has-text("스크린톤") input'); page.select_option('.vid-side select[aria-label="효과선"]', 'focus')
    for k in ['톤 색', '톤 각도', '중심 가로 %', '중심 세로 %', '선 세기', '물드는 길이'][:5]: assert page.locator('.vid-side [aria-label="%s"]' % k).count() == 1, k
    page.fill('.vid-side input[aria-label="중심 가로 %"]', '20'); page.keyboard.press('Tab'); assert P(page, EL('k1') + ".lineCx") == 20 and page.locator('.vid-side details[open] summary >> text=보정·톤·효과선').count() == 1
    shot(page, '112-sliders')
    # 접은 칸은 직접 닫으면 닫힌 채로, 글자의 후광 세기·그림자 방향·띠 모서리도 있어요
    page.click('.vid-side summary >> text=보정·톤·효과선'); page.click('.vid-side >> text=꽉 채우기'); page.wait_for_timeout(100); assert page.locator('.vid-side details[open] summary >> text=보정·톤·효과선').count() == 0
    P(page, "(() => { %s.push({ id: 't1', type: 'text', x: 600, y: 100, w: 120, h: 40, text: '쾅', size: 60, color: '#111111', sw: 3, sc: '#ffffff', glow: 30, shA: 50, boxOn: true }); __potato.store.commit('시험: 글자'); __potato.cut.pick('t1'); })()" % ELS)
    for k in ['후광 세기', '그림자 방향', '띠 모서리']: assert page.locator('.vid-side input[aria-label="%s"]' % k).count() == 1, k
    page.fill('.vid-side input[aria-label="그림자 방향"]', '135'); page.keyboard.press('Tab'); assert P(page, EL('t1') + ".shAng") == 135
    assert not errs, errs
    # ---- CUT-17: X·Y 칸으로 말풍선을 옮기면 꼬리도 같이, 글자 도구는 내 기본 모양으로 바로 고치기, 우클릭 '여기에 넣기'는 누른 자리에 ----
    P(page, "(() => { %s.push({ id: 'b1', type: 'bubble', shape: 'ellipse', x: 280, y: 600, w: 240, h: 150, text: '꼬리', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, tail: true, tx: 347, ty: 800 }); __potato.store.commit('시험: 말풍선'); __potato.cut.pick('b1'); })()" % ELS)
    page.fill('.vid-side input[aria-label="X"]', '480'); page.keyboard.press('Tab'); b1 = P(page, EL('b1')); assert b1['x'] == 480 and b1['tx'] == 547 and b1['ty'] == 800, b1
    page.fill('.vid-side input[aria-label="Y"]', '500'); page.keyboard.press('Tab'); b1 = P(page, EL('b1')); assert b1['y'] == 500 and b1['ty'] == 700, b1
    P(page, "__potato.settings.set('cutStyles', [{ name: '네온 기본', type: 'text', props: { color: '#ffffff', sc: '#ff3fa4', sw: 3, glow: 45, glowColor: '#ff3fa4', glowA: 90 } }]); __potato.settings.set('cutDef', { text: '네온 기본' })")
    page.keyboard.press('Escape'); page.keyboard.press('Escape'); page.keyboard.press('t'); page.mouse.click(SX(200), SY(1000)); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('펑'); page.keyboard.press('Escape')
    tt = P(page, ELS + ".at(-1)"); assert tt['type'] == 'text' and tt['text'] == '펑' and tt['glow'] == 45 and abs(tt['x'] + tt['w'] / 2 - 200) < 2 and abs(tt['y'] + tt['h'] / 2 - 1000) < 2, tt
    P(page, "__potato.settings.set('cutDef', {})"); page.keyboard.press('Escape')
    page.mouse.click(SX(100), SY(1200), button='right'); page.click('.menu-item >> text=여기에 글자 넣기'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.press('Escape')
    tt = P(page, ELS + ".at(-1)"); assert abs(tt['x'] + tt['w'] / 2 - 100) < 3 and abs(tt['y'] + tt['h'] / 2 - 1200) < 3, tt   # 화면이 작으면 1화소가 2px 넘게 돼요
    page.keyboard.press('Escape'); page.mouse.click(SX(650), SY(1100), button='right'); page.click('.menu-item >> text=여기에 말풍선 넣기'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.press('Escape')
    bb = P(page, ELS + ".at(-1)"); assert bb['type'] == 'bubble' and abs(bb['x'] + bb['w'] / 2 - 650) < 3 and abs(bb['y'] + bb['h'] / 2 - 1100) < 3, bb
    # 요소 위에서 우클릭하면 그 요소가 골라지고 그 요소의 메뉴가 떠요. 빈 곳 '여기에 붙여넣기'는 누른 자리에
    page.keyboard.press('Escape'); page.mouse.click(SX(b1['x'] + 120), SY(b1['y'] + 75), button='right'); page.wait_for_selector('.menu-item >> text=글자에 맞추기'); assert SEL() == 'b1'
    page.click('.menu-item >> text=복사'); page.mouse.click(SX(150), SY(250), button='left'); page.keyboard.press('Escape')
    page.mouse.click(SX(400), SY(1250), button='right'); page.click('.menu-item >> text=여기에 붙여넣기'); pb = P(page, ELS + ".at(-1)")
    assert pb['text'] == '꼬리' and pb['id'] != 'b1' and abs(pb['x'] + pb['w'] / 2 - 400) < 2 and pb['tx'] - pb['x'] == b1['tx'] - b1['x'], pb
    shot(page, '113-place'); assert not errs, errs
    # ---- CUT-9: Ctrl+A·끌어 고르기에서 잠근 것·숨긴 것은 빠지고, 화살표·지우기에도 안 걸려요 ----
    P(page, """(() => { const p = %s; p.els = [{ id: 'p1', type: 'panel', x: 32, y: 32, w: 300, h: 300, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111', lock: true },
      { id: 'w1', type: 'text', x: 300, y: 700, w: 200, h: 60, text: '워터마크', size: 40, color: '#111111', lock: true }, { id: 'h1', type: 'bubble', shape: 'ellipse', x: 400, y: 100, w: 200, h: 120, text: '숨김', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, hide: true, tx: 420, ty: 260 },
      { id: 'q1', type: 'panel', x: 40, y: 400, w: 300, h: 200, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }, { id: 'q2', type: 'bubble', shape: 'ellipse', x: 420, y: 420, w: 200, h: 120, text: '보여요', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, tx: 440, ty: 580 }]; __potato.store.commit('시험: 잠금'); __potato.cut.pick(null); })()""" % PG)
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+a'); assert sorted(P(page, "__potato.cut.selected()")) == ['q1', 'q2']
    wx = P(page, EL('w1') + ".x"); page.keyboard.press('ArrowRight'); page.keyboard.press('Shift+ArrowRight'); assert P(page, EL('w1') + ".x") == wx and P(page, EL('p1') + ".x") == 32 and P(page, EL('q1') + ".x") == 51 and P(page, EL('h1') + ".x") == 400
    page.keyboard.press('Delete'); assert sorted(P(page, ELS + ".map(e => e.id)")) == ['h1', 'p1', 'w1']; page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); assert P(page, EL('q1') + ".x") == 40
    page.keyboard.press('Escape'); page.mouse.move(SX(10), SY(10)); page.mouse.down(); page.mouse.move(SX(790), SY(900), steps=4); page.mouse.up(); assert sorted(P(page, "__potato.cut.selected()")) == ['q1', 'q2']
    # 요소 목록에서 잠근 것을 골라 Delete를 눌러도 지우지 않고 알려 줘요
    page.keyboard.press('Escape'); page.click('.vid-side .el-name >> text=워터마크'); page.wait_for_function("__potato.cut.sel() !== null"); page.locator('canvas.viewport').focus(); page.keyboard.press('Delete'); page.wait_for_selector('.toast >> text=잠근 요소는 지우지 않아요'); assert P(page, EL('w1')) is not None
    # 돌린 요소는 돌린 모양으로 따져요: 상자는 걸치지만 실제 모양은 안 걸치면 안 골라져요
    P(page, "(() => { const p = %s; p.els.push({ id: 'r1', type: 'shape', kind: 'rect', x: 0, y: 1000, w: 600, h: 40, rot: 45, fill: '#000000', bw: 0 }); __potato.store.commit('시험: 돌린 도형'); __potato.cut.pick(null); })()" % PG)
    page.mouse.move(SX(20), SY(1060)); page.mouse.down(); page.mouse.move(SX(70), SY(1100), steps=3); page.mouse.up(); assert 'r1' not in P(page, "__potato.cut.selected()")   # 돌린 상자의 빈 모서리
    page.keyboard.press('Escape'); page.mouse.move(SX(280), SY(1000)); page.mouse.down(); page.mouse.move(SX(320), SY(1040), steps=3); page.mouse.up(); assert P(page, "__potato.cut.selected()") == ['r1']
    # 자동 흰칠(잠긴 스티커)은 컷을 따라 움직이고, 컷을 지우면 같이 지워져요. 정렬해도 컷을 따라가요
    P(page, "(() => { const p = %s; p.els = [{ id: 'c1', type: 'panel', x: 40, y: 40, w: 400, h: 300, mediaId: '%s', ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111', gid: 'gz' }, { id: 'z1', type: 'pic', mediaId: '%s', x: 40, y: 40, w: 400, h: 300, cz: 'c1', gid: 'gz', lock: true }, { id: 'c2', type: 'panel', x: 500, y: 40, w: 200, h: 200, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }]; __potato.store.commit('시험: 흰칠'); __potato.cut.pick('c1'); })()" % (PG, mids[0], mids[1]))
    page.locator('canvas.viewport').focus(); page.keyboard.press('ArrowDown'); assert (P(page, EL('c1') + ".y"), P(page, EL('z1') + ".y")) == (41, 41)
    P(page, "(() => { __potato.store.commit('시험'); const p = %s; delete p.els[0].gid; delete p.els[1].gid; __potato.cut.pick('c1'); })()" % PG); page.click('.vid-side >> text=오른쪽'); assert P(page, EL('c1') + ".x") == 800 - 400 and P(page, EL('z1') + ".x") == 400   # 묶음을 풀어도 흰칠은 제 컷을 따라가요
    page.mouse.move(SX(450), SY(300)); page.mouse.down(); page.mouse.move(SX(410), SY(360), steps=3); page.mouse.up(); c1 = P(page, EL('c1')); assert c1['x'] < 395 and (c1['x'], c1['y']) == (P(page, EL('z1') + ".x"), P(page, EL('z1') + ".y")), c1
    page.locator('canvas.viewport').focus(); page.keyboard.press('Delete'); assert P(page, ELS + ".map(e => e.id)") == ['c2']
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); assert P(page, ELS + ".length") == 3 and P(page, EL('z1') + ".gid") == 'gz'
    shot(page, '114-lock'); assert not errs, errs
    # ---- CUT-11: 붙여넣기·페이지 복제는 묶음과 흰칠 연결을 복사본끼리 새로 이어요 ----
    P(page, "__potato.cut.pick('c1')"); page.locator('canvas.viewport').focus(); page.keyboard.press('Control+c'); page.keyboard.press('Control+v')
    es = P(page, ELS); new = [e for e in es if e['id'] not in ('c1', 'z1', 'c2')]; np_ = [e for e in new if e['type'] == 'panel'][0]; nz = [e for e in new if e['type'] == 'pic'][0]
    assert len(new) == 2 and np_['gid'] != 'gz' and nz['gid'] == np_['gid'] and nz['cz'] == np_['id'] and nz['lock'], new
    P(page, "__potato.cut.pick('c1')"); assert sorted(P(page, "__potato.cut.selected()")) == ['c1', 'z1']   # 원본을 눌러도 복사본은 안 따라와요
    page.keyboard.press('Control+z')
    P(page, "__potato.run('cut.dupPage')"); dp = P(page, PG); dc = [e for e in dp['els'] if e['type'] == 'pic'][0]; dpan = [e for e in dp['els'] if e['type'] == 'panel' and e.get('mediaId')][0]
    assert dc['cz'] == dpan['id'] and dpan['id'] != 'c1' and dc['gid'] == dpan['gid'] != 'gz', (dc, dpan)
    page.keyboard.press('Control+z'); P(page, "__potato.cut.pick('c1')"); page.locator('canvas.viewport').focus(); page.keyboard.press('Control+x'); assert P(page, ELS + ".map(e => e.id)") == ['c2']
    page.keyboard.press('Control+v'); es = P(page, ELS); assert len(es) == 3 and [e for e in es if e['type'] == 'pic'][0]['cz'] == [e for e in es if e['type'] == 'panel' and e.get('mediaId')][0]['id']
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); assert P(page, ELS + ".map(e => e.id)") == ['c1', 'z1', 'c2']
    # ---- CUT-M1: 묶인 컷도 두 번 누르면 컷 안의 그림만 옮겨요. 화살표도 그림을, Alt+끌기도 그림을 ----
    P(page, "__potato.cut.pick('c2')"); P(page, "(() => { const p = %s; p.els[2].mediaId = '%s'; __potato.store.commit('시험'); __potato.cut.pick('c2'); })()" % (PG, mids[1])); page.click('.cut-bar >> text=도형·틀'); page.click('.menu-item >> text=뷰파인더')
    c2 = P(page, EL('c2')); assert c2['gid']; page.mouse.dblclick(SX(c2['x'] + 100), SY(c2['y'] + 100)); page.wait_for_selector('.vid-side >> text=그림 옮기기 끝내기')
    page.mouse.move(SX(c2['x'] + 100), SY(c2['y'] + 100)); page.mouse.down(); page.mouse.move(SX(c2['x'] + 140), SY(c2['y'] + 130), steps=4); page.mouse.up()
    c2b = P(page, EL('c2')); fr = P(page, ELS + ".find(e => e.type === 'frame')"); assert (c2b['x'], c2b['y']) == (c2['x'], c2['y']) and (fr['x'], fr['y']) == (c2['x'], c2['y']) and abs(c2b['ix'] - 40) < 2 and abs(c2b['iy'] - 30) < 2, (c2b, fr)
    page.keyboard.press('ArrowRight'); page.keyboard.press('Shift+ArrowDown'); c2b = P(page, EL('c2')); assert c2b['x'] == c2['x'] and abs(c2b['ix'] - 41) < 2 and abs(c2b['iy'] - 40) < 2, c2b
    page.wait_for_timeout(700); assert P(page, "__potato.store.history.items.at(-1).label") == '컷 안 그림 옮기기'; page.keyboard.press('Escape')
    P(page, "__potato.cut.pick('c1')"); c1 = P(page, EL('c1')); page.keyboard.down('Alt'); page.mouse.move(SX(c1['x'] + 200), SY(c1['y'] + 150)); page.mouse.down(); page.mouse.move(SX(c1['x'] + 250), SY(c1['y'] + 150), steps=4); page.mouse.up(); page.keyboard.up('Alt')
    c1b = P(page, EL('c1')); assert c1b['x'] == c1['x'] and P(page, EL('z1') + ".x") == c1['x'] and abs(c1b['ix'] - 50) < 2, c1b
    z1 = P(page, EL('z1')); assert z1['zb']['ix'] == 0 and z1['x'] == c1['x'], z1   # 예전 흰칠도 컷과 같은 자리면 이제 그림을 따라가요 (CUT-3: 어긋난다는 알림 대신)
    # 돌린 컷: 화면에서 오른쪽으로 끌면 그림도 화면의 오른쪽으로 가요
    P(page, "(() => { const e = %s; e.rot = 90; e.ix = 0; e.iy = 0; __potato.store.commit('시험'); __potato.cut.pick('c2'); })()" % EL('c2')); c2 = P(page, EL('c2'))
    page.keyboard.down('Alt'); cx, cy = c2['x'] + c2['w'] / 2, c2['y'] + c2['h'] / 2; page.mouse.move(SX(cx), SY(cy)); page.mouse.down(); page.mouse.move(SX(cx + 30), SY(cy), steps=3); page.mouse.up(); page.keyboard.up('Alt')
    c2b = P(page, EL('c2')); assert abs(c2b['ix']) < 2 and abs(c2b['iy'] + 30) < 2, c2b   # 90도 돌린 컷 안에서는 그림의 위쪽이 화면의 오른쪽이에요
    shot(page, '115-pan'); assert not errs, errs
    # ---- CUT-13: 페이지가 많아도 고를 때마다 미리보기를 다시 그리지 않아요. 바뀐 쪽만 잠시 뒤에 ----
    P(page, """(m => { const pr = __potato.state.project; for (let i = 0; i < 29; i++) { const els = []; for (let k = 0; k < 4; k++) els.push({ id: 'pp' + i + '_' + k, type: 'panel', x: 20 + (k %% 2) * 400, y: 20 + Math.floor(k / 2) * 640, w: 380, h: 620, mediaId: m, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' });
      for (let k = 0; k < 6; k++) els.push({ id: 'bb' + i + '_' + k, type: 'bubble', shape: 'ellipse', x: 40 + k * 120, y: 100 + k * 150, w: 200, h: 120, text: '대사 ' + k, size: 26, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, tail: true, tx: 60 + k * 120, ty: 260 + k * 150 });
      els.push({ id: 'mm' + i, type: 'cover', kind: 'mosaic', shape: 'rect', x: 100, y: 300, w: 300, h: 300, str: 18, soft: 0 }); pr.pages.push({ id: 'pg' + i, name: (i + 3) + '쪽', w: 800, h: 1280, bg: '#ffffff', els }); } __potato.store.commit('시험: 30쪽'); })('%s')""" % mids[0])
    page.wait_for_timeout(1500); assert page.locator('.cut-thumb').count() == P(page, "__potato.state.project.pages.length")
    mark = "(() => { const c = document.querySelectorAll('.cut-thumb')[%d]; const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#00ff00'; g.fillRect(0, 0, 6, 6); c.dataset.mark = '1'; })()"
    seen = "(() => { const c = document.querySelectorAll('.cut-thumb')[%d], d = c.getContext('2d').getImageData(2, 2, 1, 1).data; return [c.dataset.mark || '', d[1] === 255 && d[0] === 0]; })()"
    page.click('.cut-page >> nth=5'); page.wait_for_timeout(300); P(page, mark % 5); P(page, mark % 9)
    tms = P(page, """(async () => { const out = [], ids = __potato.state.project.pages[5].els.map(e => e.id); for (let i = 0; i < 6; i++) { const t0 = performance.now(); __potato.cut.pick(ids[i % ids.length]); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); out.push(performance.now() - t0); } return out; })()""")
    page.wait_for_timeout(600); assert P(page, seen % 5) == ['1', True] and P(page, seen % 9) == ['1', True], '고르기만 했는데 미리보기를 다시 그렸어요'   # 같은 캔버스가 그대로, 그린 것도 그대로
    print('고르기 한 번 (30쪽):', [round(t) for t in tms], 'ms')
    P(page, "(() => { %s[0].x += 50; __potato.store.commit('시험: 옮기기'); })()" % ELS); page.wait_for_timeout(100); assert P(page, seen % 5) == ['1', True]   # 바로는 아니고
    page.wait_for_timeout(600); assert P(page, seen % 5) == ['1', False] and P(page, seen % 9) == ['1', True]   # 잠시 뒤 바뀐 쪽만 새로 그려요
    shot(page, '116-many-pages'); assert not errs, errs

    # ======== 둘째 묶음: 새 창에서 ========
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    MK = png('흰칠.png', 400, 200, lambda x, y: (255, 0, 0, 255) if 180 <= x < 220 and 80 <= y < 120 else (0, 0, 0, 0))
    DOT = png('점.png', 100, 100, lambda x, y: (40, 90, 220, 255) if (x - 50) ** 2 + (y - 50) ** 2 < 1600 else (0, 0, 0, 0))
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([A, MK, DOT, B]); page.wait_for_function("__potato.state.project.media.length === 4")
    mids = ids(page, [A, MK, DOT, B])
    # ---- CUT-M2: 배경이 투명한 그림은 보관함에 넣을 때 알아 두고 '투명' 표시를 해요 ----
    assert P(page, "%s.map(i => __potato.state.project.media.find(m => m.id === i).alpha)" % json.dumps(mids)) == [False, True, True, False] and page.locator('.media-tag.alpha').count() == 2   # '투명' 표시는 보관함 썸네일의 표시 줄에 (사용 중 표시와 함께)
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(200)
    box = page.locator('.viewport').bounding_box()
    RP = "(pts => { const pg = %s, c = document.createElement('canvas'); c.width = pg.w; c.height = pg.h; const g = c.getContext('2d'); __potato.cut.renderPage(g, pg); return pts.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)); })(%s)" % (PG, '%s')
    RED = [255, 0, 0]
    # ---- CUT-3: 자동 흰칠은 컷 안 그림을 따라가고, 컷 밖으로 나가지 않아요 ----
    P(page, "(() => { const p = %s; p.els = [{ id: 'c1', type: 'panel', x: 100, y: 100, w: 400, h: 200, mediaId: '%s', ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }]; __potato.store.commit('시험'); __potato.cut.addCz('c1', '%s'); __potato.store.commit('시험: 흰칠'); __potato.cut.pick('c1'); __potato.cut.fitView('page'); })()" % (PG, mids[0], mids[1]))
    page.wait_for_timeout(300); assert P(page, RP % "[[300, 200], [260, 200]]") == [RED, [40, 160, 60]] or P(page, RP % "[[300, 200]]") == [RED]
    hn = P(page, "__potato.store.history.items.length")
    page.keyboard.down('Alt'); page.mouse.move(SX(300), SY(200)); page.mouse.down(); page.mouse.move(SX(350), SY(200), steps=5); page.mouse.up(); page.keyboard.up('Alt')
    assert P(page, EL('c1') + ".ix") == 50 and P(page, RP % "[[350, 200]]") == [RED] and P(page, RP % "[[300, 200]]") != [RED]   # 그림을 옮기면 흰칠도 같이
    page.mouse.move(SX(350), SY(200)); page.keyboard.down('Alt'); page.mouse.wheel(0, -200); page.keyboard.up('Alt'); page.wait_for_timeout(600)
    k = P(page, EL('c1') + ".is"); assert k > 1.2 and P(page, RP % "[[%d, 200]]" % (350 + 20 * k - 3)) == [RED]   # 키우면 흰칠도 같이 커져요
    assert page.locator('.vid-side >> text=자동 흰칠이 얹혀 있어요').count() == 1 and not czbad(page)
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); assert P(page, EL('c1') + ".ix") == 0 and P(page, EL('c1') + ".is") == 1
    # 그림을 아래로 옮기면 흰칠 때 잘려 안 보이던 위쪽이 컷 안에 들어와요: 알리고, 주황 점선, 오른쪽에 다시 하기, 내보내기 창에도
    page.keyboard.down('Alt'); page.mouse.move(SX(300), SY(200)); page.mouse.down(); page.mouse.move(SX(300), SY(230), steps=4); page.mouse.up(); page.keyboard.up('Alt')
    page.wait_for_selector('.toast >> text=자동 흰칠 때 안 보이던 곳이 컷 안에 들어왔어요'); assert czbad(page) == ['c1'] and page.locator('.vid-side button.primary >> text=자동 흰칠 다시 하기').count() == 1
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+e'); page.wait_for_selector('.dlg >> text=자동 흰칠 뒤에 새로 보이게 된 곳이 있는 컷이 이 페이지에 1개'); page.click('.dlg-foot >> text=취소'); shot(page, '117-cz-stale')
    page.keyboard.press('Control+z'); assert not czbad(page)
    # 컷을 손잡이로 줄여도 흰칠은 컷 안에만 (그림이 작아진 만큼 잘려 있던 곳이 보이면 다시 알려요)
    page.mouse.move(SX(500), SY(200)); page.mouse.down(); page.mouse.move(SX(400), SY(200), steps=4); page.mouse.up(); c1 = P(page, EL('c1'))
    assert c1['w'] == 300 and P(page, RP % "[[250, 200], [450, 200], [405, 200]]")[0] == RED and P(page, RP % "[[450, 200]]") == [[255, 255, 255]] and czbad(page) == ['c1']
    page.keyboard.press('Control+z')
    # 돌린 컷: 흰칠도 컷과 같이 돌고, 컷 모양 안에만
    P(page, "(() => { const e = %s; e.rot = 90; e.ix = 40; __potato.store.commit('시험'); })()" % EL('c1')); page.wait_for_timeout(100); assert P(page, RP % "[[300, 240]]") == [RED] and P(page, RP % "[[340, 200]]") != [RED]
    P(page, "(() => { const e = %s; e.rot = 0; e.ix = 0; __potato.store.commit('시험'); __potato.cut.pick('c1'); })()" % EL('c1'))
    # 모든 페이지에 자동 흰칠: 명령과 메뉴가 있어요
    page.click('.cut-bar >> text=자동 흰칠'); assert page.locator('.menu-item >> text=모든 페이지의 컷').count() == 1; page.keyboard.press('Escape')
    assert any(c['id'] == 'cut.censorAll' for c in P(page, "__potato.cmds().map(c => ({ id: c.id }))"))
    # 자동 흰칠의 가리는 법: 모자이크·흐리게로 바꾸면 흰칠 모양대로 그 밑의 그림을 가려요. 색을 고르면 그 색으로. 다음 자동 흰칠도 그렇게 (8.x 자동 흰칠처럼 고칠 수 있게)
    P(page, "__potato.cut.pick('c1')"); hat = P(page, "__potato.store.history.at"); out0 = P(page, RP % "[[150, 150], [250, 260]]")
    page.select_option('.vid-side select[aria-label="자동 흰칠 가리는 법"]', 'mosaic'); mz = P(page, RP % "[[300, 200]]")[0]
    assert P(page, ELS + ".filter(e => e.cz).map(e => [e.kind, e.str])") == [['mosaic', 18]] and mz != RED and mz[0] > 200 and 100 < mz[1] < 230 and abs(mz[1] - mz[2]) < 30, mz   # 줄무늬가 섞인 칸 색
    assert P(page, RP % "[[150, 150], [250, 260]]") == out0 and P(page, "__potato.settings.get('cutCz')") == {'kind': 'mosaic', 'str': 18}   # 흰칠 밖은 그대로
    page.fill('.vid-side input[aria-label="자동 흰칠 세기"]', '30'); page.keyboard.press('Tab'); assert P(page, ELS + ".find(e => e.cz).str") == 30
    page.select_option('.vid-side select[aria-label="자동 흰칠 가리는 법"]', 'white'); assert P(page, RP % "[[300, 200]]") == [RED]   # 처음 색(자동 흰칠 설정의 색)으로
    P(page, "(() => { const i = document.querySelector('.vid-side input[aria-label=\"자동 흰칠 색\"]'); i.value = '#000000'; i.dispatchEvent(new Event('change', { bubbles: true })); })()"); assert P(page, RP % "[[300, 200]]") == [[0, 0, 0]] and P(page, ELS + ".find(e => e.cz).color") == '#000000'
    page.click('.cut-bar >> text=자동 흰칠'); assert page.locator('.menu-item >> text=모자이크').count() == 1; page.click('.menu-item >> text=흐리게'); z = P(page, ELS + ".find(e => e.cz)"); assert z['kind'] == 'blur' and 'color' not in z and P(page, "__potato.store.history.items.at(-1).label") == '자동 흰칠을 흐림으로'
    assert P(page, RP % "[[300, 200]]")[0] != RED and P(page, "__potato.settings.get('cutCz').kind") == 'blur'
    zid = P(page, "__potato.cut.addCz('c1', '%s')" % mids[1]); assert (P(page, EL(zid) + ".kind"), P(page, EL(zid) + ".str")) == ('blur', 30); P(page, "(() => { const p = %s; p.els = p.els.filter(e => e.id !== '%s'); __potato.emit(); })()" % (PG, zid))   # 새 자동 흰칠도 마지막에 고른 대로
    page.locator('canvas.viewport').focus()
    while P(page, "__potato.store.history.at") > hat: page.keyboard.press('Control+z')
    P(page, "__potato.settings.set('cutCz', {})"); assert P(page, RP % "[[300, 200]]") == [RED] and not P(page, ELS + ".find(e => e.cz).kind"); P(page, "__potato.cut.pick('c1')")
    # ---- CUT-M2: 투명한 그림을 그림이 든 컷 위에 놓으면 바탕은 그대로 두고 겹쳐요. 놓은 자리가 그림 가운데예요 ----
    page.locator(MED(DOT)).drag_to(page.locator('canvas.viewport'), target_position={'x': SX(160) - box['x'], 'y': SY(150) - box['y']}); page.wait_for_timeout(300)
    c1 = P(page, EL('c1')); assert c1['mediaId'] == mids[0] and len(c1['layers']) == 1 and c1['layers'][0]['mediaId'] == mids[2] and abs(c1['layers'][0]['ix'] + 140) <= 2 and abs(c1['layers'][0]['iy'] + 50) <= 2, c1
    page.wait_for_selector('.toast >> text=배경이 투명한 그림이라 그 컷 위에 겹쳤어요'); assert czbad(page) == ['c1']   # 겹친 그림은 흰칠 때 없던 것이라 다시 찾으라고 해요
    shot(page, '118-alpha-layer')
    # ---- CUT-10: 나누기·자르기에서 그림은 페이지의 같은 자리에 그대로, 겹친 그림은 걸친 쪽에만, 흰칠도 조각마다 ----
    S = "[[130, 150], [160, 150], [250, 250], [350, 200], [460, 130], [480, 280]]"; before = P(page, RP % S)
    P(page, "__potato.cut.pick('c1')"); page.click('.cut-bar >> text=컷 나누기'); page.click('.menu-item >> text=좌우 둘로')
    ps = [e for e in P(page, ELS) if e['type'] == 'panel']; zs = [e for e in P(page, ELS) if e.get('cz')]
    assert len(ps) == 2 and all(e['mediaId'] == mids[0] for e in ps) and len(ps[0].get('layers') or []) == 1 and not ps[1].get('layers') and sorted(z['cz'] for z in zs) == sorted(e['id'] for e in ps), (ps, zs)
    assert ps[1]['gid'] != ps[0]['gid'] and all(z['gid'] == next(e for e in ps if e['id'] == z['cz'])['gid'] for z in zs)   # 조각끼리 묶이지 않아요
    assert P(page, RP % S) == before, (before, P(page, RP % S))   # 가운데 틈 말고는 그대로
    page.keyboard.press('Control+z'); assert len([e for e in P(page, ELS) if e['type'] == 'panel']) == 1
    # 돌린 컷도 선으로 잘라요 (예전에는 건너뛰었어요)
    P(page, "(() => { const e = %s; delete e.layers; e.rot = 30; __potato.store.commit('시험'); __potato.cut.pick(null); })()" % EL('c1')); S2 = "[[250, 160], [350, 240], [220, 230], [380, 170]]"; before = P(page, RP % S2)
    page.keyboard.press('Escape'); page.keyboard.press('k'); page.mouse.move(SX(300), SY(40)); page.mouse.down(); page.mouse.move(SX(300), SY(360), steps=6); page.mouse.up()
    ps = [e for e in P(page, ELS) if e['type'] == 'panel']; assert len(ps) == 2 and all(e.get('rot') == 30 for e in ps) and P(page, RP % S2) == before, ps
    page.keyboard.press('v'); page.keyboard.press('Control+z'); P(page, "(() => { const e = %s; e.rot = 0; __potato.store.commit('시험'); })()" % EL('c1'))
    # ---- CUT-M2: 빈 곳에 놓은 투명한 그림은 테두리·바탕 없는 컷이 돼요 (뒤가 비쳐요) ----
    P(page, "(() => { const p = %s; p.bg = '#ff00ff'; p.els = p.els.filter(e => e.id === 'c1' || e.cz); __potato.store.commit('시험'); __potato.cut.pick(null); })()" % PG)
    page.locator(MED(DOT)).drag_to(page.locator('canvas.viewport'), target_position={'x': SX(400) - box['x'], 'y': SY(900) - box['y']}); page.wait_for_timeout(300)
    n = P(page, ELS + ".at(-1)"); assert n['type'] == 'panel' and n['bw'] == 0 and n['bgc'] == 'none' and n['mediaId'] == mids[2], n
    assert P(page, RP % "[[%d, %d]]" % (n['x'] + 4, n['y'] + 4)) == [[255, 0, 255]] and page.locator('.vid-side select[aria-label="그림 뒤 바탕"]').input_value() == 'none'
    page.select_option('.vid-side select[aria-label="그림 뒤 바탕"]', ''); assert P(page, RP % "[[%d, %d]]" % (n['x'] + 4, n['y'] + 4)) == [[255, 255, 255]]; page.keyboard.press('Control+z')
    # 불투명한 그림을 흰칠 있는 컷에 놓으면 바탕을 바꾸고, 맞지 않게 된 흰칠은 지워요
    page.locator(MED(B)).drag_to(page.locator('canvas.viewport'), target_position={'x': SX(300) - box['x'], 'y': SY(250) - box['y']}); page.wait_for_timeout(300)
    page.wait_for_selector('.toast >> text=그림을 바꿔서 이 컷의 자동 흰칠을 지웠어요'); assert not [e for e in P(page, ELS) if e.get('cz')]; page.keyboard.press('Control+z'); assert [e for e in P(page, ELS) if e.get('cz')]
    shot(page, '119-alpha-panel'); assert not errs, errs
    # ---- CUT-7: 돌린 가리기는 돌린 모양 그대로 가리고, 보이는 곳을 누르면 골라져요 ----
    P(page, "(() => { const p = %s; p.bg = '#ffffff'; p.els = [{ id: 'bg', type: 'panel', x: 0, y: 0, w: 800, h: 1280, mediaId: '%s', ix: 0, iy: 0, is: 1, bw: 0 }, { id: 'v1', type: 'cover', kind: 'white', color: '#ff0000', shape: 'rect', x: 250, y: 350, w: 300, h: 100 }, { id: 'v2', type: 'cover', kind: 'mosaic', str: 30, shape: 'rect', x: 250, y: 750, w: 300, h: 100 }]; __potato.store.commit('시험'); __potato.cut.pick('v1'); })()" % (PG, mids[0]))
    page.fill('.vid-side input[aria-label="회전"]', '90'); page.keyboard.press('Tab'); assert P(page, EL('v1') + ".rot") == 90
    assert P(page, RP % "[[400, 530], [400, 270], [530, 400], [280, 400]]") == [RED, RED, [40, 160, 60], [250, 250, 250]] or (P(page, RP % "[[400, 530]]") == [RED] and P(page, RP % "[[530, 400]]") != [RED])
    page.keyboard.press('Escape'); page.mouse.click(SX(400), SY(530)); assert SEL() == 'v1'; page.mouse.click(SX(530), SY(400)); assert SEL() == 'bg'
    P(page, "(() => { const e = %s; e.rot = 90; __potato.store.commit('시험'); })()" % EL('v2')); on = P(page, RP % "[[400, 905], [530, 800]]")
    P(page, "(() => { %s.hide = true; __potato.emit(); })()" % EL('v2')); off = P(page, RP % "[[400, 905], [530, 800]]"); P(page, "(() => { delete %s.hide; __potato.emit(); })()" % EL('v2'))
    assert on[0] != off[0] and on[1] == off[1], (on, off)   # 모자이크도 세로로 선 쪽만
    shot(page, '120-cover-rot'); assert not errs, errs
    # ---- CUT-5: 컷 테두리·말풍선 글꼴과 크기는 다음에 만드는 것에도 (8.x처럼). 새 말풍선은 글자에 맞춰 커져요 ----
    P(page, "(() => { const p = %s; p.els = []; __potato.store.commit('시험'); })()" % PG); page.click('.cut-bar >> text=컷'); pid = SEL()
    page.fill('.vid-side input[aria-label="테두리"]', '10'); page.keyboard.press('Tab'); page.fill('.vid-side input[aria-label="모서리"]', '12'); page.keyboard.press('Tab')
    page.keyboard.press('Escape'); page.click('.cut-bar >> text=컷'); n = P(page, ELS + ".at(-1)"); assert n['id'] != pid and n['bw'] == 10 and n['br'] == 12, n
    page.keyboard.press('Escape'); page.click('.cut-bar >> text=말풍선'); page.wait_for_selector('textarea.cut-edit'); b1 = SEL(); w0 = P(page, EL(b1) + ".w")
    page.keyboard.type('아주 긴 대사를 적어 봐요. 말풍선이 글자에 맞춰 커져야 해요. 한 줄 더 적어요.'); page.keyboard.press('Escape'); b = P(page, EL(b1)); assert b['auto'] is True and b['w'] > w0, b
    # ---- CUT-M4: 글자 크기·글꼴·굵게·세로쓰기·모양을 바꿔도 다시 맞춰요. 손잡이로 크기를 바꾸면 자동 맞춤이 꺼져요 ----
    page.fill('.vid-side input[aria-label="크기"]', '44'); page.keyboard.press('Tab'); b2 = P(page, EL(b1)); assert b2['size'] == 44 and b2['w'] > b['w'] and b2['h'] > b['h'], (b, b2)
    page.select_option('.vid-side select[aria-label="글꼴"]', index=3); page.locator('.vid-side label.check:has-text("굵게") input').check(); b3 = P(page, EL(b1)); assert b3['bold'] and b3['font'] and b3['w'] != b2['w']
    page.click('.vid-side .bub-pre[aria-label="외침 말풍선"]'); b4 = P(page, EL(b1)); assert b4['shape'] == 'shout' and b4['w'] > b3['w'] * 1.2, (b3['w'], b4['w'])   # 뾰족한 모양은 안쪽이 좁아서 커져요
    page.locator('.vid-side label.check:has-text("세로쓰기") input').check(); b5 = P(page, EL(b1)); assert b5['h'] > b5['w'], b5
    page.locator('.vid-side label.check:has-text("세로쓰기") input').uncheck(); page.click('.vid-side .bub-pre[aria-label="대사 말풍선"]')
    page.keyboard.press('Escape'); page.click('.cut-bar >> text=말풍선'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.press('Escape'); b2id = SEL(); nb = P(page, EL(b2id))
    assert nb['size'] == 44 and nb['bold'] and nb['font'] == b3['font'] and nb['shape'] == 'ellipse' and nb['auto'] is True, nb   # 다음 말풍선도 같은 글꼴·크기
    assert abs(P(page, "__potato.settings.get('cutLast').bubble.size") - 44 / 800) < 1e-9   # 크기는 페이지 폭에 대한 비율로 기억해요
    b = P(page, EL(b1)); P(page, "__potato.cut.pick('%s')" % b1); page.mouse.move(SX(b['x'] + b['w']), SY(b['y'] + b['h'])); page.mouse.down(); page.mouse.move(SX(b['x'] + b['w'] + 40), SY(b['y'] + b['h'] + 30), steps=3); page.mouse.up()
    assert not P(page, EL(b1) + ".auto"); page.wait_for_selector('.toast >> text=글자에 맞춰 크기 자동 조절\'을 껐어요')
    # 글자 색도 다음 글자에. 내 모양 ★ 기본이 있으면 그것이 먼저예요
    page.keyboard.press('Escape'); page.click('.cut-bar >> text=글자'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.press('Escape'); t1 = SEL()
    P(page, "(() => { const i = document.querySelector('.vid-side input[aria-label=\"글자색\"]'); i.value = '#ff0000'; i.dispatchEvent(new Event('change', { bubbles: true })); })()")
    page.keyboard.press('Escape'); page.click('.cut-bar >> text=글자'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.press('Escape'); assert P(page, EL(SEL()) + ".color") == '#ff0000'
    P(page, "__potato.cut.pick('%s')" % b2id); page.click('.vid-side >> text=지금 모양 저장'); page.fill('.dlg input', '보통 대사'); page.click('.dlg-foot >> text=저장'); page.wait_for_selector('.my-style')
    P(page, "(() => { const e = %s; e.size = 20; __potato.store.commit('시험'); })()" % EL(b2id))
    page.click('.my-style button[aria-label="보통 대사 기본으로"]'); P(page, "__potato.cut.pick('%s')" % b2id); page.fill('.vid-side input[aria-label="크기"]', '60'); page.keyboard.press('Tab')
    page.keyboard.press('Escape'); page.click('.cut-bar >> text=말풍선'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.press('Escape'); assert P(page, EL(SEL()) + ".size") == 44   # ★ 모양(44)이 마지막 값(60)보다 먼저
    P(page, "__potato.settings.set('cutDef', {})"); shot(page, '121-last'); assert not errs, errs
    # 손그림 테두리, 가리기 세기·부드럽게도 다음 것에 (8.x처럼 마지막에 쓴 값)
    page.keyboard.press('Escape'); page.keyboard.press('p'); page.mouse.move(SX(100), SY(900)); page.mouse.down(); page.mouse.move(SX(300), SY(950), steps=4); page.mouse.up(); d1 = SEL(); assert P(page, EL(d1) + ".type") == 'draw'
    page.fill('.vid-side input[aria-label="테두리"]', '4'); page.keyboard.press('Tab'); assert P(page, "__potato.settings.get('cutPen').ol") == 4
    page.keyboard.press('Escape'); P(page, "__potato.cut.pick(null)"); page.keyboard.press('p'); page.mouse.move(SX(100), SY(1050)); page.mouse.down(); page.mouse.move(SX(300), SY(1100), steps=4); page.mouse.up(); d2 = SEL(); assert d2 != d1 and P(page, EL(d2) + ".ol") == 4
    page.keyboard.press('Escape'); page.keyboard.press('x'); page.wait_for_selector('.vid-side >> text=가리기 도구'); page.select_option('.vid-side select[aria-label="가릴 모양"]', 'rect')
    page.mouse.move(SX(450), SY(900)); page.mouse.down(); page.mouse.move(SX(600), SY(980), steps=3); page.mouse.up(); v1 = SEL(); assert P(page, EL(v1) + ".type") == 'cover'
    page.fill('.vid-side input[aria-label="세기"]', '44'); page.keyboard.press('Tab'); page.fill('.vid-side input[aria-label="부드럽게"]', '6'); page.keyboard.press('Tab')
    page.keyboard.press('Escape'); P(page, "__potato.cut.pick(null)"); page.keyboard.press('x'); page.mouse.move(SX(450), SY(1050)); page.mouse.down(); page.mouse.move(SX(600), SY(1120), steps=3); page.mouse.up(); v2 = P(page, ELS + ".at(-1)")
    assert v2['id'] != v1 and v2['type'] == 'cover' and v2['str'] == 44 and v2['soft'] == 6, v2
    page.keyboard.press('Escape'); page.keyboard.press('v'); P(page, "__potato.settings.set('cutPen', {}); __potato.settings.set('cutCover', {})")
    # ---- CUT-6: 여럿을 고르면 오른쪽 칸이 모두에 들어가요. 값이 다르면 '여러 값'. 둘레 상자로 함께 키우고 돌려요 ----
    P(page, "(() => { const p = %s; p.els = [{ id: 'q1', type: 'bubble', shape: 'ellipse', x: 100, y: 100, w: 240, h: 140, text: '하나', size: 30, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, tail: true, tx: 150, ty: 280 }, { id: 'q2', type: 'bubble', shape: 'ellipse', x: 450, y: 400, w: 240, h: 140, text: '둘', size: 40, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, tail: true, tx: 500, ty: 580 }, { id: 'q3', type: 'panel', x: 100, y: 700, w: 300, h: 300, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }, { id: 'q4', type: 'panel', x: 420, y: 700, w: 300, h: 300, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }]; __potato.store.commit('시험: 여럿'); __potato.cut.pick('q1'); })()" % PG)
    page.keyboard.down('Shift'); page.mouse.click(SX(570), SY(470)); page.keyboard.up('Shift'); assert sorted(P(page, "__potato.cut.selected()")) == ['q1', 'q2']
    sz = page.locator('.vid-side input[aria-label="크기"]'); assert sz.input_value() == '' and sz.get_attribute('placeholder') == '여러 값'
    assert page.locator('.vid-side h3.sec >> nth=0').inner_text() == '2개 선택됨' and page.locator('.vid-side >> text=한 덩어리로 페이지 가운데로').count() == 1
    sz.fill('36'); page.keyboard.press('Tab'); assert P(page, "[%s.size, %s.size]" % (EL('q1'), EL('q2'))) == [36, 36]
    page.select_option('.vid-side select[aria-label="모양"]', 'rect'); assert P(page, "[%s.shape, %s.shape]" % (EL('q1'), EL('q2'))) == ['rect', 'rect']
    page.locator('.vid-side label.check:has-text("굵게") input').check(); assert P(page, "[%s.bold, %s.bold]" % (EL('q1'), EL('q2'))) == [True, True]
    hn = P(page, "__potato.store.history.items.length"); a1, a2 = P(page, EL('q1')), P(page, EL('q2'))
    page.mouse.move(SX(690), SY(540)); page.mouse.down(); page.mouse.move(SX(100 + 590 * 1.5), SY(100 + 440 * 1.5), steps=5); page.mouse.up()   # 둘레 상자의 오른쪽 아래 모서리를 1.5배로
    b1_, b2_ = P(page, EL('q1')), P(page, EL('q2')); assert abs(b1_['w'] / a1['w'] - 1.5) < 0.02 and abs(b2_['size'] - 54) < 1 and abs(b1_['x'] - 100) < 1 and abs(b2_['x'] - (100 + 350 * 1.5)) < 2 and abs(b2_['tx'] - (100 + 400 * 1.5)) < 2, (b1_, b2_)
    assert P(page, "__potato.store.history.items.length") == hn + 1 and P(page, "__potato.store.history.items.at(-1).label") == '여러 개 크기 바꾸기'
    page.keyboard.press('Control+z'); bx = (100 + 690) / 2; page.mouse.move(SX(bx), SY(100) - 28); page.mouse.down(); page.keyboard.down('Shift'); page.mouse.move(SX(bx) + 300, SY(340), steps=5); page.mouse.up(); page.keyboard.up('Shift')
    r1, r2 = P(page, EL('q1') + ".rot"), P(page, EL('q2') + ".rot"); assert r1 == r2 and r1 and r1 % 15 == 0, (r1, r2); shot(page, '122-multi'); page.keyboard.press('Control+z')
    # 묶기·Alt+누르기(하나만)·그냥 누르기(다시 묶음째)·한 덩어리로 페이지 가운데로
    page.click('.vid-side >> text=묶기'); g = P(page, "[%s.gid, %s.gid]" % (EL('q1'), EL('q2'))); assert g[0] and g[0] == g[1] and page.locator('.vid-side h3.sec >> nth=0').inner_text() == '묶음 · 2개'
    page.keyboard.press('Escape'); page.mouse.click(SX(220), SY(170)); assert len(P(page, "__potato.cut.selected()")) == 2
    page.keyboard.down('Alt'); page.mouse.click(SX(220), SY(170)); page.keyboard.up('Alt'); assert P(page, "__potato.cut.selected()") == ['q1']
    page.mouse.click(SX(220), SY(170)); assert len(P(page, "__potato.cut.selected()")) == 2
    page.mouse.click(SX(220), SY(170), button='right'); assert page.locator('.menu-item >> text=묶음 풀기').count() == 1; page.keyboard.press('Escape')
    page.mouse.click(SX(220), SY(170)); run_ = P(page, "__potato.run('cut.centerX')"); q1, q2 = P(page, EL('q1')), P(page, EL('q2')); assert abs((min(q1['x'], q2['x']) + max(q1['x'] + q1['w'], q2['x'] + q2['w'])) / 2 - 400) <= 1
    # 컷 둘을 고르면 분위기도 둘 다에
    P(page, "__potato.cut.pick('q3')"); page.keyboard.down('Shift'); page.mouse.click(SX(570), SY(850)); page.keyboard.up('Shift'); page.select_option('.vid-side select[aria-label="분위기"]', index=2)
    assert P(page, "%s.bright === %s.bright && JSON.stringify(%s) !== JSON.stringify(%s)" % (EL('q3'), EL('q4'), EL('q3'), "{}")) and page.locator('.vid-side h3.sec >> nth=1').inner_text() == '컷 2개'
    assert not errs, errs
    # ---- 8.x 작업 가져오기: 컷에 겹친 그림(8.x 레이어)도 옮겨요. 바탕 없이 겹친 그림만 있던 컷은 첫 그림이 바탕이 되고, 투명한 그림이면 뒤를 비워요 ----
    import base64
    url = lambda f: 'data:image/png;base64,' + base64.b64encode(open(f, 'rb').read()).decode()
    old = {'app': 'potato-editor', 'v': 3, 'imageOrder': [], 'fonts': [], 'images': [{'id': 'i1', 'name': '바탕.png', 'src': url(A)}, {'id': 'i2', 'name': '누끼.png', 'src': url(DOT)}], 'doc': {'name': '겹친 그림', 'mode': 'cut', 'cur': 0, 'folders': [], 'pages': [{'id': 'p1', 'name': '페이지 1', 'w': 800, 'h': 1280, 'bg': '#ffffff', 'els': [
        {'id': 'a', 'type': 'panel', 'x': 40, 'y': 40, 'w': 400, 'h': 300, 'bw': 4, 'bc': '#111111', 'img': 'i1', 'iz': 1.2, 'ox': 10, 'oy': -5, 'lrot': 15, 'lop': 80, 'layers': [{'id': 'l1', 'img': 'i2', 'iz': 0.5, 'ox': 30, 'oy': 20, 'flip': True, 'lrot': 0, 'lop': 60, 'hidden': True}, {'id': 'l2', 'img': 'nope', 'iz': 1}]},
        {'id': 'b', 'type': 'panel', 'x': 40, 'y': 500, 'w': 300, 'h': 300, 'bw': 0, 'bc': '#111111', 'img': None, 'layers': [{'id': 'l3', 'img': 'i2', 'iz': 0.9, 'ox': 5, 'oy': 6, 'lrot': 0, 'lop': 100}]},
        {'id': 'c', 'type': 'bubble', 'x': 400, 'y': 80, 'w': 240, 'h': 150, 'shape': 'round', 'text': '옛 대사', 'fs': 30, 'color': '#111111', 'fill': '#ffffff', 'stroke': '#111111', 'sw': 3, 'tail': True, 'tx': 470, 'ty': 300, 'auto': True}]}]}}
    oldf = os.path.join(D, '겹친 그림.json'); open(oldf, 'w', encoding='utf-8').write(json.dumps(old, ensure_ascii=False)); np = P(page, "__potato.state.project.pages.length")
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.import8')")
    fc.value.set_files(oldf); page.click('.dlg-foot >> text=지금 작업에 더하기')   # 지금 작업에 그림이 있으면 새 작업으로 열지, 여기에 더할지 물어요
    page.wait_for_function("__potato.state.project.pages.length === %d" % (np + 1)); es = P(page, "__potato.state.project.pages.at(-1).els"); mm = P(page, "Object.fromEntries(__potato.state.project.media.slice(-2).map(m => [m.name, m.id]))")
    a, b, bb = es; L = a['layers'][0]; assert bb['auto'] is True   # 8.x 말풍선의 글자에 맞춰 크기 자동 조절도 그대로
    assert a['mediaId'] == mm['바탕.png'] and (a['ix'], a['iy'], a['is'], a['ir'], a['io']) == (10, -5, 1.2, 15, 0.8) and 'bgc' not in a and len(a['layers']) == 1, a
    assert L['mediaId'] == mm['누끼.png'] and (L['ix'], L['iy'], L['is'], L['ifx'], L['io'], L['hide']) == (30, 20, 0.5, True, 0.6, True), L
    assert b['mediaId'] == mm['누끼.png'] and (b['ix'], b['iy'], b['is']) == (5, 6, 0.9) and b['bgc'] == 'none' and 'layers' not in b and 'hide' not in b, b
    shot(page, '123-import8-layers'); assert not errs, errs

    # ======== 셋째 묶음: 내보내기(조각마다 그리기·가린 판/원본 판), 그림 속 글자 번역·대사 다듬기, 효과음 팩, 펜 굵기·지우개, 요소 목록 ========
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([A, B, C]); page.wait_for_function("__potato.state.project.media.length === 3"); mids = ids(page, [A, B, C])
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(200)
    box = page.locator('.viewport').bounding_box(); V = lambda: P(page, "__potato.cut.view()")
    SX = lambda x: box['x'] + V()['ox'] + x * V()['zoom']; SY = lambda y: box['y'] + V()['oy'] + y * V()['zoom']; SEL = lambda: P(page, "__potato.cut.sel()")
    RP = "(pts => { const pg = %s, c = document.createElement('canvas'); c.width = pg.w; c.height = pg.h; const g = c.getContext('2d'); __potato.cut.renderPage(g, pg); return pts.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)); })(%%s)" % PG
    # ---- CUT-12: 긴 페이지는 조각마다 따로 그려요. 모자이크·흐림이 조각 경계에 걸쳐도 한 장으로 그린 것과 같아요 ----
    P(page, """(() => { const pg = %s, m = %s; pg.h = 4000; pg.els = [
      { id: 'p1', type: 'panel', x: 0, y: 0, w: 800, h: 1350, mediaId: m[0], ix: 0, iy: 0, is: 1, bw: 0 },
      { id: 'p2', type: 'panel', x: 0, y: 1400, w: 800, h: 1300, mediaId: m[1], ix: 0, iy: 0, is: 1, bw: 4 },
      { id: 'p3', type: 'panel', x: 0, y: 2750, w: 800, h: 1200, mediaId: m[2], ix: 0, iy: 0, is: 1, bw: 4 },
      { id: 'mo', type: 'cover', x: 100, y: 1150, w: 500, h: 400, kind: 'mosaic', shape: 'rect', str: 30 },
      { id: 'bl', type: 'cover', x: 150, y: 2300, w: 400, h: 300, kind: 'blur', shape: 'ellipse', str: 20, soft: 6 } ]; __potato.store.commit('시험: 긴 페이지'); __potato.cut.pick(null); })()""" % (PG, json.dumps(mids)))
    page.wait_for_timeout(300)
    r = P(page, """(async () => { const dec = async b => { const bm = await createImageBitmap(b), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d'); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
      const full = await __potato.cut.exportFiles({ cut: 0 }), cut = await __potato.cut.exportFiles({ cut: 1280 }), raw = await __potato.cut.exportFiles({ cut: 0, cover: 'raw' }), F = await dec(full.files[0].blob), R = await dec(raw.files[0].blob); let y = 0, bad = 0;
      for (const f of cut.files) { const S = await dec(f.blob); for (let i = 0; i < S.data.length; i++) if (Math.abs(S.data[i] - F.data[y * F.width * 4 + i]) > 2) bad++; y += S.height; }
      const px = (I, x, yy) => [...I.data.slice((yy * I.width + x) * 4, (yy * I.width + x) * 4 + 3)];
      return { names: cut.files.map(f => f.name), h: y, bad, full: full.files.map(f => f.name), raw: raw.files.map(f => f.name), mo: [px(F, 300, 1300), px(R, 300, 1300)], out: [px(F, 700, 3000), px(R, 700, 3000)] }; })()""")
    assert r['names'] == ['1쪽-01.png', '1쪽-02.png', '1쪽-03.png', '1쪽-04.png'] and r['h'] == 4000 and r['bad'] == 0, r   # 1280마다 따로 그린 조각을 이으면 한 장과 같아요
    assert r['full'] == ['1쪽.png'] and r['raw'] == ['1쪽_원본.png'] and r['mo'][0] != r['mo'][1] and r['out'][0] == r['out'][1], r   # 원본 판은 가리기만 빼고 그려요
    # WebP는 16383px보다 길면 몰래 줄어들어서, 자르지 않아도 그보다 짧게 똑같이 나눠요 (실제 크기 그대로)
    P(page, PG + ".h = 20000"); r = P(page, "(async () => { const r = await __potato.cut.exportFiles({ fmt: 'webp', cut: 0 }), out = []; for (const f of r.files) { const b = await createImageBitmap(f.blob); out.push([f.name, b.width, b.height]); } return [r.split, out]; })()")
    assert r == [1, [['1쪽-01.webp', 800, 10000], ['1쪽-02.webp', 800, 10000]]], r
    P(page, "(() => { %s.h = 4000; __potato.emit(); })()" % PG)
    # ---- CUT-12·18: 내보내기 창. 긴 페이지는 1280마다 자르기가 기본, 가린 판이 기본이고 가린 곳이 없는 그림 컷을 알려 줘요 ----
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+e'); page.wait_for_selector('.dlg >> text=세로로 자르기')
    assert page.input_value('.dlg input[aria-label="세로로 자르기"]') == '1280' and page.input_value('.dlg select[aria-label="가리기"]') == 'cover'
    page.wait_for_selector('.dlg >> text=가린 곳이 하나도 없는 그림 컷이 이 페이지에 1개'); shot(page, '124-export-dialog')
    page.click('.dlg >> text=그 컷 보기'); page.wait_for_timeout(150); assert page.locator('.dlg').count() == 0 and P(page, "__potato.cut.selected()") == ['p3']
    P(page, "__potato.cut.pick(null)"); page.keyboard.press('Control+e'); page.wait_for_selector('.dlg >> text=세로로 자르기')
    page.select_option('.dlg select[aria-label="가리기"]', 'both'); page.wait_for_selector('.dlg >> text=원본 판은 가리기와 자동 흰칠을 빼고'); P(page, "window.showDirectoryPicker = undefined")
    with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
    zn = sorted(zipfile.ZipFile(io.BytesIO(open(dl.value.path(), 'rb').read())).namelist()); assert zn == sorted(['%s/1쪽-%02d_%s.png' % (d, n, d) for d in ['가림', '원본'] for n in range(1, 5)]), zn   # 두 판을 폴더로 나눠 한 번에
    sv = P(page, "__potato.settings.get('cutExport')"); assert sv['cutLong'] == 1280 and 'cover' not in sv, sv   # 원본 판은 기억하지 않아요
    page.keyboard.press('Control+e'); page.wait_for_selector('.dlg >> text=세로로 자르기'); assert page.input_value('.dlg select[aria-label="가리기"]') == 'cover'; page.click('.dlg-foot >> text=취소')
    with page.expect_download() as dl: P(page, "__potato.run('cut.export')")
    assert dl.value.suggested_filename == '1쪽.png'   # 빠른 저장도 같은 길로
    assert not errs, errs
    # ---- CUT-8: 그림 속 글자 번역은 컷·스티커·가리기만 그린 그림을 보내요. 다시 하면 예전 덮개는 새것으로, 원문 보기·덮개 지우기 ----
    P(page, """(() => { const pg = %s; pg.h = 1280; pg.els = [{ id: 'e1', type: 'panel', x: 0, y: 0, w: 800, h: 1280, mediaId: null, ix: 0, iy: 0, is: 1, bw: 0 },
      { id: 'ab', type: 'bubble', shape: 'ellipse', x: 300, y: 200, w: 240, h: 150, text: '안녕?', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3 },
      { id: 'fr', type: 'frame', kind: 'rec', x: 0, y: 0, w: 800, h: 600, text: '00:00:12:05' }]; __potato.store.commit('시험: 번역'); __potato.cut.pick(null);
      __potato.settings.set('apiKey', 'k'); window.__f0 = window.fetch; window.__sent = []; window.__px = [];
      window.fetch = async (u, o) => { const b = JSON.parse(o.body); __sent.push(b); const im = b.contents[0].parts.find(p => p.inlineData), sys = b.systemInstruction.parts.map(p => p.text).join(' ');
        if (im) { const u8 = Uint8Array.from(atob(im.inlineData.data), c => c.charCodeAt(0)), bm = await createImageBitmap(new Blob([u8], { type: 'image/jpeg' })), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d'); g.drawImage(bm, 0, 0); const k = bm.width / 800; __px.push([...g.getImageData(Math.round(420 * k), Math.round(275 * k), 1, 1).data].slice(0, 3)); }
        const text = im ? JSON.stringify([{ box: [100, 100, 200, 400], text: 'こんにちは', translation: '안녕하세요' }]) : /Give 3 different/.test(sys) ? JSON.stringify({ options: ['짧1', '짧2', '짧3'] }) : JSON.stringify(JSON.parse(b.contents[0].parts[0].text.split('\\nOther lines')[0]).map(t => 'T:' + t));
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }), { status: 200 }); }; })()""" % PG)
    page.wait_for_timeout(100)
    for rnd in range(2):
        page.click('.vid-side >> text=대사 번역…'); cb = page.locator('.dlg label:has-text("그림 속에 그려진 글자도") input')
        if not cb.is_checked(): cb.check()
        if rnd == 0: page.click('.dlg summary:has-text("용어집·말투 메모")'); page.fill('.dlg textarea[aria-label^="용어집"]', 'カイ = 카이'); page.keyboard.press('Tab')   # 비어 있으면 접혀 있어요
        page.click('.dlg-foot >> text=번역하기'); page.wait_for_selector('.toast >> text=대사 1줄을 번역했어요'); page.wait_for_timeout(200)
    els = P(page, ELS); ov = [e for e in els if e.get('from') is not None]
    assert len(ov) == 1 and ov[0]['text'] == '안녕하세요' and ov[0]['from'] == 'こんにちは', els   # 두 번 해도 덮개는 하나 (겹겹이 쌓이지 않아요)
    assert P(page, "__px") == [[233, 233, 233], [233, 233, 233]], P(page, "__px")   # 보낸 그림의 말풍선 자리는 빈 컷 색: 앱이 놓은 말풍선은 안 보내요
    assert P(page, EL('ab') + ".text") == 'T:T:안녕?' and P(page, EL('fr') + ".text") == '00:00:12:05'   # 카메라 틀의 글은 번역하지 않아요
    assert 'カイ = 카이' in P(page, "__sent[0].systemInstruction.parts.map(p => p.text).join(' ')") and 'カイ = 카이' in P(page, "__sent[1].systemInstruction.parts.map(p => p.text).join(' ')")   # 용어집은 그림 속 글자와 대사 번역 모두에
    P(page, "__potato.cut.pick('%s')" % ov[0]['id']); page.wait_for_selector('.vid-side >> text=그림 속 원문: こんにちは'); page.click('.vid-side >> text=원문 보기')
    assert P(page, ELS + ".find(e => e.from != null).hide") is True; P(page, "__potato.cut.pick(null)"); page.wait_for_timeout(80); page.click('.vid-side >> text=번역 보기'); assert P(page, ELS + ".find(e => e.from != null).hide") is None
    page.click('.vid-side >> text=번역 덮개 지우기 (1)'); assert not any(e.get('from') is not None for e in P(page, ELS)); page.keyboard.press('Control+z'); assert any(e.get('from') is not None for e in P(page, ELS))
    # ---- CUT-14: 대사 하나 AI로 다듬기는 창에서 할 일을 고르고 후보 셋 중에 골라요. 여럿이면 미리 보고 모두 넣기 ----
    P(page, "__potato.cut.pick('ab')"); page.wait_for_timeout(80); n0 = len(P(page, "__sent"))
    page.click('.vid-side >> text=AI로 번역·다듬기…'); page.click('.dlg button:has-text("더 짧게")'); page.wait_for_selector('.dlg .tx-opt'); shot(page, '125-ai-text')
    s = P(page, "__sent.at(-1)"); assert 'shorter' in s['systemInstruction']['parts'][-1]['text'] and 'カイ = 카이' in s['systemInstruction']['parts'][-1]['text'] and '안녕하세요' in s['contents'][0]['parts'][0]['text'], s   # 같은 페이지의 다른 대사를 문맥으로
    page.click('.dlg .tx-opt >> nth=1'); assert P(page, EL('ab') + ".text") == '짧2' and page.locator('.dlg').count() == 0
    page.keyboard.press('Control+z'); assert P(page, EL('ab') + ".text") == 'T:T:안녕?'
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+a'); P(page, "__potato.run('cut.aiText')"); page.wait_for_selector('.dlg >> text=고른 대사 2개를'); page.click('.dlg button:has-text("반말로")'); page.click('.dlg >> text=2개 모두 넣기')
    assert P(page, EL('ab') + ".text") == 'T:T:T:안녕?' and P(page, ELS + ".find(e => e.from != null).text") == 'T:안녕하세요'
    assert P(page, "__potato.cmds().some(c => c.id === 'cut.aiText' && c.menu === '컷')"); P(page, "(() => { window.fetch = window.__f0; })()"); assert not errs, errs
    # ---- CUT-16: 펜은 필압·빠르기로 굵기가 바뀌고 끝이 가늘어져요. [ ]로 굵기 ----
    P(page, "(() => { const pg = %s; pg.els = [{ id: 'q1', type: 'panel', x: 40, y: 40, w: 720, h: 1000, mediaId: '%s', ix: 0, iy: 0, is: 1, bw: 4 }]; __potato.store.commit('시험: 펜'); __potato.cut.pick(null); __potato.cut.fitView('page'); })()" % (PG, mids[1]))
    page.locator('canvas.viewport').focus(); page.keyboard.press('p'); page.mouse.move(SX(100), SY(1100)); page.mouse.down()
    for i in range(1, 30): page.mouse.move(SX(100 + i * 20), SY(1100 + (i % 5) * 6))
    page.mouse.up(); d = P(page, ELS + ".at(-1)"); ws = [q[2] for q in d['strokes'][0]]
    assert d['type'] == 'draw' and len(ws) > 10 and all(len(q) == 3 for q in d['strokes'][0]) and ws[0] < max(ws) and ws[-1] < max(ws) * 0.5, ws   # 처음과 끝이 가늘어요
    s0 = P(page, "(__potato.settings.get('cutPen') || {}).size || 5"); page.keyboard.press(']'); assert P(page, "__potato.settings.get('cutPen').size") > s0; page.keyboard.press('['); assert P(page, "__potato.settings.get('cutPen').size") == s0
    # ---- CUT-16: 가리기 지우개(E)는 붓·네모 가리기와 자동 흰칠을 덜어 내요. 한 번 그은 것은 Ctrl+Z로 ----
    page.keyboard.press('x'); P(page, "__potato.cut.pick(null)"); page.wait_for_timeout(80); page.select_option('.vid-side select[aria-label="가릴 모양"]', 'brush'); page.select_option('.vid-side select[aria-label="가리는 법"]', 'white')
    page.mouse.move(SX(150), SY(300)); page.mouse.down(); page.mouse.move(SX(650), SY(300), steps=8); page.mouse.up(); P(page, "__potato.cut.pick(null)"); page.wait_for_timeout(80)
    page.select_option('.vid-side select[aria-label="가릴 모양"]', 'rect'); page.select_option('.vid-side select[aria-label="가리는 법"]', 'mosaic'); page.mouse.move(SX(150), SY(500)); page.mouse.down(); page.mouse.move(SX(650), SY(650), steps=4); page.mouse.up()
    P(page, """(async () => { const c = document.createElement('canvas'); c.width = 720; c.height = 1000; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(260, 760, 200, 200); const b = await new Promise(r => c.toBlob(r, 'image/png')), m = await __potato.store.addMedia(new File([b], 'cz.png', { type: 'image/png' }), null, { hidden: true }); await __potato.store.ensureBitmap(m.id); __potato.cut.addCz('q1', m.id); __potato.store.commit('시험: 흰칠'); __potato.cut.pick(null); })()""")
    page.wait_for_timeout(300); before = P(page, RP % "[[440, 300], [440, 575], [440, 900], [300, 900]]"); cz0 = P(page, ELS + ".find(e => e.cz).mediaId")
    assert before[0] == [255, 255, 255] and before[2] == [255, 255, 255], before
    page.keyboard.press('e'); page.wait_for_selector('.vid-side >> text=가리기 지우개'); shot(page, '126-eraser')
    page.mouse.move(SX(440), SY(250)); page.mouse.down(); page.mouse.move(SX(440), SY(950), steps=14); page.mouse.up(); page.wait_for_function("%s.find(e => e.cz).mediaId !== '%s'" % (ELS, cz0)); page.wait_for_timeout(200)
    after = P(page, RP % "[[440, 300], [440, 575], [440, 900], [300, 900]]"); cvs = [e for e in P(page, ELS) if e['type'] == 'cover']
    assert after[:3] == [[250, 200, 40]] * 3 and after[3] == [255, 255, 255], (before, after)   # 지나간 곳은 밑의 그림(노랑)이 그대로 보이고, 옆의 흰칠은 그대로
    assert all(c['strokes'][-1][0][3] == 1 for c in cvs) and len(cvs) == 2, cvs   # 붓 가리기·네모 가리기 모두 지우개 획을 받아요
    page.keyboard.press('Control+z'); page.wait_for_timeout(150); assert P(page, ELS + ".find(e => e.cz).mediaId") == cz0 and P(page, RP % "[[440, 900]]") == [[255, 255, 255]]
    page.keyboard.press('b'); assert page.locator('.vid-side >> text=가리기 도구').count() == 1 and page.locator('.vid-side >> text=가리기 지우개').count() == 0   # B는 다시 칠하기
    page.keyboard.press('Escape'); assert not errs, errs
    # ---- CUT-M3: 요소 목록을 끌어 앞뒤를 바꾸고(컷의 자동 흰칠은 따라가요), 두 번 눌러 이름을 바꾸고, 진하기·섞는 법 ----
    P(page, "(() => { const pg = %s; pg.els.push({ id: 'tx', type: 'shape', kind: 'rect', x: 100, y: 1060, w: 300, h: 100, fill: '#ff3366', bw: 0 }); __potato.store.commit('시험: 도형'); __potato.cut.pick(null); })()" % PG); page.wait_for_timeout(100)
    order = lambda: [e['id'] if not e.get('cz') else 'cz' for e in P(page, ELS)]; o0 = order()
    page.locator('.vid-side .el-list.els .el-row[data-id="q1"]').drag_to(page.locator('.vid-side .el-list.els .el-row[data-id="tx"]'), target_position={'x': 60, 'y': 3}); page.wait_for_timeout(150)
    assert order()[-2:] == ['q1', 'cz'], order()   # 컷을 맨 앞으로 끌면 자동 흰칠도 바로 위에 따라와요
    page.keyboard.press('Control+z'); assert order() == o0
    page.locator('.vid-side .el-list.els .el-row[data-id="tx"] .el-name').dblclick(); page.wait_for_selector('.dlg >> text=이름 바꾸기'); page.fill('.dlg input[aria-label="요소 이름"]', '분홍 띠'); page.keyboard.press('Enter')
    assert P(page, EL('tx') + ".name") == '분홍 띠' and page.locator('.vid-side .el-name >> text=분홍 띠').count() == 1 and SEL() is None   # 두 번 누르면 고르지 않고 이름만
    page.click('.vid-side .el-list.els .el-row[data-id="tx"] .el-name', button='right'); page.click('.menu-item >> text=맨 뒤로'); assert order()[0] == 'tx'; page.keyboard.press('Control+z')
    page.click('.vid-side .el-name >> text=분홍 띠'); page.wait_for_function("__potato.cut.sel() === 'tx'"); page.locator('canvas.viewport').focus(); page.keyboard.press('F2'); page.wait_for_selector('.dlg >> text=원래 이름으로'); page.click('.dlg-foot >> text=원래 이름으로'); assert P(page, EL('tx') + ".name") is None
    P(page, "__potato.cut.pick('q1')"); page.wait_for_timeout(80); px0 = P(page, RP % "[[600, 100]]")[0]
    page.fill('.vid-side input[aria-label="요소 진하기"]', '40'); page.keyboard.press('Tab'); page.wait_for_timeout(700); assert abs(P(page, EL('q1') + ".op") - 0.4) < 1e-6
    px1 = P(page, RP % "[[600, 100]]")[0]; assert all(abs(px1[i] - round(px0[i] * 0.4 + 255 * 0.6)) <= 3 for i in range(3)), (px0, px1)   # 컷 전체가 40%로 (바탕이 비쳐요)
    P(page, "__potato.cut.pick('tx')"); page.wait_for_timeout(80); page.select_option('.vid-side select[aria-label="섞는 법"]', 'multiply'); assert P(page, EL('tx') + ".blend") == 'multiply'
    assert page.locator('.vid-side select[aria-label="섞는 법"]').count() == 1 and P(page, RP % "[[300, 1100]]")[0] == [255, 51, 102]   # 흰 바탕 위 곱하기는 제 색 그대로
    P(page, "__potato.cut.pick(%s.find(e => e.type === 'cover').id)" % ELS); page.wait_for_timeout(80); assert page.locator('.vid-side select[aria-label="섞는 법"]').count() == 0   # 가리기는 진하기·섞는 법이 없어요 (가린 곳이 비치지 않게)
    # 8.x 레이어 탭의 이름·진하기·섞는 법·숨기기·잠그기도 가져와요
    old = {'app': 'potato-editor', 'v': 3, 'imageOrder': [], 'images': [], 'fonts': [], 'doc': {'name': '옛 레이어', 'mode': 'cut', 'cur': 0, 'folders': [], 'pages': [{'id': 'p1', 'name': '페이지 1', 'w': 800, 'h': 1280, 'bg': '#ffffff', 'els': [
        {'id': 's1', 'type': 'shape', 'kind': 'rect', 'x': 10, 'y': 10, 'w': 100, 'h': 100, 'fillOn': True, 'fill': '#ff0000', 'stroke': '#000000', 'sw': 0, 'op': 80, 'name': '빨간 상자', 'eop': 50, 'eblend': 'multiply', 'hidden': True},
        {'id': 't1', 'type': 'text', 'x': 10, 'y': 200, 'w': 100, 'h': 40, 'text': '쾅', 'fs': 40, 'op': 80, 'eop': 50, 'ulock': True},
        {'id': 'f1', 'type': 'fx', 'kind': 'mosaic', 'str': 20, 'x': 0, 'y': 300, 'w': 100, 'h': 100, 's0': 100, 'strokes': [], 'shapes': [[0.5, 0.5, 0.5, 0.5]], 'eop': 30, 'eblend': 'screen'}]}]}}
    oldf = os.path.join(D, '옛 레이어.json'); open(oldf, 'w', encoding='utf-8').write(json.dumps(old, ensure_ascii=False)); np = P(page, "__potato.state.project.pages.length")
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.import8')")
    fc.value.set_files(oldf); page.click('.dlg-foot >> text=지금 작업에 더하기')   # 새 작업으로 열지, 지금 작업에 더할지 물어요
    page.wait_for_function("__potato.state.project.pages.length === %d" % (np + 1)); es = P(page, "__potato.state.project.pages.at(-1).els")
    assert es[0]['name'] == '빨간 상자' and abs(es[0]['op'] - 0.4) < 1e-6 and es[0]['blend'] == 'multiply' and es[0]['hide'] is True, es[0]
    assert es[1]['op'] == 40 and es[1]['lock'] is True and es[2]['type'] == 'cover' and 'blend' not in es[2] and 'op' not in es[2], es[1:]
    assert not errs, errs
    # ---- CUT-15: 효과음 팩은 효과음 탭에 남아 모든 작업에서 써요. index.json의 세 모양, 흰 배경 지우기, 놓은 효과음의 모양 바꾸기 ----
    ink = pngb(60, 30, lambda x, y: (20, 20, 20, 255) if 10 < x < 50 and 8 < y < 22 else (0, 0, 0, 0)); outl = pngb(70, 40, lambda x, y: (20, 20, 20, 255) if 15 < x < 55 and 13 < y < 27 else (255, 255, 255, 255) if 10 < x < 60 and 8 < y < 32 else (0, 0, 0, 0))
    zp = os.path.join(D, '내 효과음.zip')
    with zipfile.ZipFile(zp, 'w') as z:
        z.writestr('vol/index.json', json.dumps({'volume': 7, 'assets': [{'text': '쿠궁', 'category': '충격', 'ink': 'ink/a.png', 'white_outline': 'out/a.png'}, {'text': '휘익', 'category': '동작', 'ink': 'ink/b.png'}]}))
        z.writestr('vol/ink/a.png', ink); z.writestr('vol/out/a.png', outl); z.writestr('vol/ink/b.png', ink)
    WB = png('흰바탕.png', 50, 50, lambda x, y: (30, 30, 30, 255) if 15 < x < 35 and 15 < y < 35 else (255, 255, 255, 255))
    page.click('.cut-page >> nth=0'); page.click('.zone-tab[data-panel="sfx"]'); page.wait_for_timeout(150)
    with page.expect_file_chooser() as fc: page.click('.zone-body >> text=효과음 팩 넣기…')
    fc.value.set_files([zp, WB]); page.wait_for_selector('.toast >> text=효과음 3개를 왼쪽 효과음 탭에 넣었어요')
    heads = page.locator('.sfx-pack').all_inner_texts(); assert any('효과음 Vol.7' in t for t in heads) and any('내가 넣은 효과음' in t for t in heads), heads
    assert P(page, "(async () => { const L = await __potato.store.idb.get('blobs', 'sfxp:list'), b = await __potato.store.idb.get('blobs', 'sfxp:' + L.find(p => p.loose).id + ':0:ink'), bm = await createImageBitmap(b), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d'); g.drawImage(bm, 0, 0); return [g.getImageData(2, 2, 1, 1).data[3], g.getImageData(25, 25, 1, 1).data[3]]; })()")[0] == 0   # 흰 바탕은 지워서 넣어요
    n0 = P(page, ELS + ".length"); page.fill('.sfx-head input[type=search]', '쿠궁'); page.click('.sfx-item[aria-label="효과음 쿠궁"]'); page.wait_for_function(ELS + ".length === %d" % (n0 + 1))
    e = P(page, ELS + ".at(-1)"); assert e['type'] == 'pic' and e['sv'] == 'ink' and e['sfx'].endswith('|0'), e
    page.select_option('.vid-side select[aria-label="효과음 모양"]', 'outline'); page.wait_for_function(ELS + ".at(-1).sv === 'outline'"); e2 = P(page, ELS + ".at(-1)")
    assert e2['mediaId'] != e['mediaId'] and abs(e2['w'] / e['w'] - 70 / 60) < 0.02 and abs((e2['x'] + e2['w'] / 2) - (e['x'] + e['w'] / 2)) <= 1, (e, e2)   # 팩의 흰 테두리 그림으로, 가운데는 그대로
    page.select_option('.vid-side select[aria-label="효과음 모양"]', 'white'); page.wait_for_function(ELS + ".at(-1).sv === 'white'"); assert P(page, ELS + ".at(-1).tint") == '#ffffff'   # 흰펜 그림이 없으면 색 입히기로 비슷하게
    page.keyboard.press('Control+z'); assert P(page, ELS + ".at(-1).sv") == 'outline'; shot(page, '127-sfx-pack')
    page.reload(); page.click('.zone-tab[data-panel="sfx"]') if not page.locator('.sfx-head').count() else None; page.wait_for_selector('.sfx-pack >> text=효과음 Vol.7')   # 다시 열어도 (다른 작업에서도) 그대로
    page.fill('.sfx-head input[type=search]', '흰바탕'); page.click('.sfx-item[aria-label="효과음 흰바탕"]', button='right'); page.click('.dlg-foot >> text=빼기'); page.wait_for_function("!document.querySelector('.sfx-item[aria-label=\"효과음 흰바탕\"]')")
    assert not errs, errs

    # ======== 검수 묶음: 새 창에서 ========
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(200)
    box = page.locator('.viewport').bounding_box()
    # 여럿을 둘레 상자로 키울 때 꼬리 끝이 없던 말풍선도 망가지지 않아요 (예전엔 tx·ty가 NaN → null)
    P(page, """(() => { const p = %s; p.els = [{ id: 'n1', type: 'bubble', shape: 'ellipse', x: 100, y: 100, w: 200, h: 120, text: '꼬리 없음', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3 },
      { id: 'n2', type: 'text', x: 400, y: 400, w: 120, h: 40, text: '쾅', size: 40, color: '#111111' }]; __potato.store.commit('시험'); __potato.cut.pick(null); })()""" % PG)
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+a'); hn = P(page, "__potato.store.history.items.length")
    bx = P(page, "(() => { const es = %s; return [Math.max(...es.map(e => e.x + e.w)), Math.max(...es.map(e => e.y + e.h))]; })()" % ELS)
    page.mouse.move(SX(bx[0]), SY(bx[1])); page.mouse.down(); page.mouse.move(SX(bx[0] - 80), SY(bx[1] - 80), steps=5); page.mouse.up()
    n1 = P(page, EL('n1')); assert isinstance(n1['tx'], (int, float)) and isinstance(n1['ty'], (int, float)) and n1['w'] < 200 and P(page, "__potato.store.history.items.length") == hn + 1, n1
    # 글자에 맞춰 크기가 바뀌어도 꼬리가 말풍선 밖으로 나온 길이는 그대로예요 (8.x keepTail): 커져도 꼬리 끝이 말풍선 안에 묻히지 않아요
    P(page, """(() => { const p = %s; p.els = [{ id: 'k1', type: 'bubble', shape: 'ellipse', x: 250, y: 300, w: 240, h: 140, text: '꼬리가 묻히지 않아요', size: 24, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, auto: true, tail: true, tx: 370, ty: 500 }]; __potato.store.commit('시험'); __potato.cut.pick('k1'); })()""" % PG)
    k0 = P(page, EL('k1')); page.fill('.vid-side input[aria-label="크기"]', '60'); page.keyboard.press('Tab'); k1 = P(page, EL('k1'))
    assert k1['h'] > k0['h'] * 1.5 and k1['ty'] - (k1['y'] + k1['h']) > 40 and abs(k1['tx'] - (k1['x'] + k1['w'] / 2)) < 3, (k0, k1)   # 꼬리 끝이 아래로 함께 밀려나요 (원래 60만큼 나와 있었어요)
    # 그림 속 글자를 다시 찾았는데 없으면 예전 덮개만 지워지고, 그것도 되돌릴 수 있어요
    P(page, """(() => { const p = %s; p.els = [{ id: 'ov', type: 'bubble', shape: 'box', x: 100, y: 100, w: 100, h: 50, text: 'Hi', from: '안녕', size: 20, color: '#111111', fill: '#ffffff', bw: 0, tail: false, tx: 100, ty: 150 }]; __potato.store.commit('시험: 덮개'); __potato.cut.pick(null);
      __potato.settings.set('apiKey', 'k'); window.__f0 = window.fetch; window.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '[]' }] }, finishReason: 'STOP' }] }), { status: 200 }); })()""" % PG)
    hn = P(page, "__potato.store.history.items.length"); page.keyboard.press('Escape')
    page.click('.vid-side >> text=대사 번역…'); page.check('.dlg label:has-text("그림 속에 그려진 글자도") input'); page.click('.dlg-foot >> text=번역하기'); page.wait_for_selector('.toast >> text=예전 번역 덮개 1개는 지웠어요')
    assert not P(page, ELS + ".some(e => e.id === 'ov')") and P(page, "__potato.store.history.items.length") == hn + 1
    page.keyboard.press('Control+z'); assert P(page, ELS + ".some(e => e.id === 'ov')"); P(page, "(() => { window.fetch = window.__f0; })()")
    # 고르는 칸을 누르면 크롬은 목록을 띄우고 손을 뗀 일을 보내지 않아요. 값을 고르면 오른쪽 칸이 새 값에 맞게 다시 그려져요
    P(page, "(() => { const p = %s; p.els.push({ id: 'cv1', type: 'cover', kind: 'mosaic', shape: 'rect', x: 300, y: 300, w: 200, h: 100, str: 18, soft: 0 }); __potato.store.commit('시험'); __potato.cut.pick('cv1'); })()" % PG)
    P(page, "document.querySelector('.vid-side select[aria-label=\"가리는 법\"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))")
    page.select_option('.vid-side select[aria-label="가리는 법"]', 'white'); page.wait_for_timeout(100)
    assert P(page, EL('cv1') + ".kind") == 'white' and page.locator('.vid-side input[aria-label="색"]').count() == 1 and page.locator('.vid-side input[aria-label="세기"]').count() == 0
    # 내가 넣은 낱장 효과음 묶음을 뺐다가 다른 그림을 넣어도, 예전에 놓은 효과음이 새 그림의 모양으로 엉키지 않아요
    S1 = png('낱장1.png', 40, 40, lambda x, y: (20, 20, 20, 255) if 10 < x < 30 else (0, 0, 0, 0)); S2 = png('낱장2.png', 40, 40, lambda x, y: (200, 0, 0, 255) if y > 20 else (0, 0, 0, 0))
    page.click('.zone-tab[data-panel="sfx"]'); page.wait_for_timeout(150)
    with page.expect_file_chooser() as fc: page.click('.zone-body >> text=효과음 팩 넣기…')
    fc.value.set_files([S1]); page.wait_for_selector('.toast >> text=효과음 1개를 왼쪽 효과음 탭에 넣었어요')
    page.click('.sfx-item[aria-label="효과음 낱장1"]'); page.wait_for_function(ELS + ".at(-1).type === 'pic'"); old = P(page, ELS + ".at(-1)"); assert page.locator('.vid-side select[aria-label="효과음 모양"]').count() == 1
    page.click('[aria-label="내가 넣은 효과음 빼기"]'); page.click('.dlg-foot >> text=빼기'); page.wait_for_function("!document.querySelector('.sfx-item[aria-label=\"효과음 낱장1\"]')")
    with page.expect_file_chooser() as fc: page.click('.zone-body >> text=효과음 팩 넣기…')
    fc.value.set_files([S2]); page.wait_for_selector('.sfx-item[aria-label="효과음 낱장2"]')
    P(page, "__potato.cut.pick('%s')" % old['id']); page.wait_for_timeout(100); assert page.locator('.vid-side select[aria-label="효과음 모양"]').count() == 0 and P(page, ELS + ".at(-1).mediaId") == old['mediaId']
    assert not errs, errs

    # ==== 넷째 묶음 (최종 검수): 메뉴가 떠 있을 때의 화살표·Esc·Space, Alt+W는 고른 컷만, 말풍선 도구로 누르면 바로 적기, 빈 컷 채우기(단추·여러 장 놓기),
    # Ctrl+O 여러 장은 겹치지 않게, 다른 작업에 붙인 요소의 그림도 보관함에, 그림 열기의 키 표시 ====
    page.click('.zone-tab[data-panel="media"]'); page.wait_for_timeout(150)
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([A, B, C]); page.wait_for_function("%s.every(n => __potato.state.project.media.some(m => m.name === n))" % json.dumps([os.path.basename(x) for x in (A, B, C)]))
    mids = ids(page, [A, B, C]); HN = "__potato.store.history.items.length"
    P(page, """(m => { const pg = %s; pg.w = 800; pg.h = 1280; pg.els = [{ id: 'q1', type: 'panel', x: 40, y: 40, w: 340, h: 260, mediaId: m[0], ix: 0, iy: 0, is: 1, bw: 3 }, { id: 'q2', type: 'panel', x: 420, y: 40, w: 340, h: 260, mediaId: m[1], ix: 0, iy: 0, is: 1, bw: 3 }];
      __potato.store.commit('시험: 컷 둘'); __potato.cut.pick('q1'); })(%s)""" % (PG, json.dumps(mids))); page.wait_for_timeout(150)
    page.locator('canvas.viewport').focus(); n0 = P(page, HN)
    page.click('.mb-item >> text=페이지'); page.wait_for_selector('.menu'); f0 = P(page, "document.activeElement.textContent")
    page.keyboard.press('ArrowDown'); page.keyboard.press('ArrowDown'); page.wait_for_timeout(500)
    assert P(page, EL('q1') + ".y") == 40 and P(page, HN) == n0 and P(page, "document.activeElement.textContent") != f0   # 화살표는 메뉴 줄을 옮겨요 (고른 컷은 그대로)
    page.keyboard.press('Escape'); page.wait_for_timeout(100); assert page.locator('.menu').count() == 0 and SEL() == 'q1'   # Esc는 메뉴만 닫아요
    # Alt+W: 고른 컷이 있으면 그 컷만 (AI 메뉴의 '자동 흰칠 (고른 컷, 없으면 이 페이지의 컷)'과 같아요)
    assert P(page, "__potato.cmds().find(c => c.id === 'cut.censor').title") == '자동 흰칠 (고른 컷, 없으면 이 페이지의 컷)'
    P(page, "(async ids => { const K = __potato.packs; for (const f of K.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(['czWasm', 'czM_deep', 'czM_deepn', 'czM_segN', 'czM_samE', 'czM_samD'])")
    P(page, "__potato.ai.aiFake(async () => { await new Promise(r => setTimeout(r, 300)); throw new Error('시험: 흉내'); })")
    page.locator('canvas.viewport').focus(); page.keyboard.press('Alt+w'); page.wait_for_selector('.toast.busy >> text=가릴 곳을 찾는')
    bt = page.locator('.toast.busy').first.inner_text(); assert ' / 1' in bt and ' / 2' not in bt, bt   # 컷 둘 가운데 고른 하나만
    page.wait_for_function("!document.querySelector('.toast.busy')", timeout=30000); page.wait_for_timeout(200)
    # 말풍선 도구(B)로 한 번 누르면 그 자리에서 바로 대사를 적어요 ('대사'가 남은 채 지나가지 않게)
    page.locator('canvas.viewport').focus(); page.keyboard.press('b'); page.mouse.click(SX(400), SY(600)); page.wait_for_selector('textarea.cut-edit')
    page.keyboard.press('Control+a'); page.keyboard.type('바로 적은 대사'); page.keyboard.press('Escape'); page.wait_for_timeout(150)
    assert P(page, ELS + ".at(-1).type") == 'bubble' and P(page, ELS + ".at(-1).text") == '바로 적은 대사' and page.locator('textarea.cut-edit').count() == 0
    # 고른 그림으로 컷 채우기: 이 페이지의 빈 컷을 읽는 차례(위→아래)로 채워요. 새 페이지를 만들지 않아요 (기록 하나)
    P(page, """(() => { const pg = %s, bl = (id, y) => ({ id, type: 'panel', x: 40, y, w: 720, h: 380, mediaId: null, ix: 0, iy: 0, is: 1, bw: 3 }); pg.els = [bl('b3', 860), bl('b1', 40), bl('b2', 450)];
      __potato.store.commit('시험: 빈 컷 셋'); __potato.cut.pick(null); })()""" % PG); np0 = P(page, "__potato.state.project.pages.length")
    P(page, "(ids => { const B = __potato.picked; B.clear(); ids.forEach(i => B.add(i)); __potato.emit(); })(%s)" % json.dumps([mids[2], mids[0]])); page.wait_for_timeout(100)
    assert P(page, "__potato.cmds().find(c => c.id === 'cut.auto').title").startswith('고른 그림으로 컷 채우기')
    P(page, "__potato.run('cut.auto')"); page.wait_for_timeout(150)
    assert P(page, "__potato.state.project.pages.length") == np0 and P(page, "['b1', 'b2', 'b3'].map(i => %s.find(e => e.id === i).mediaId)" % ELS) == [mids[2], mids[0], None]
    assert P(page, "__potato.store.history.items.at(-1).label") == '빈 컷 채우기'
    page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert P(page, ELS + ".every(e => !e.mediaId)"); P(page, "(() => { __potato.picked.clear(); __potato.emit(); })()")
    # 보관함의 여러 장을 빈 컷 위에 놓으면 그 빈 컷부터 차례로 채워요 (아래로 겹쳐 쌓이지 않게)
    DROP = """(([ids, x, y]) => { const cv = document.querySelector('canvas.viewport'), r = cv.getBoundingClientRect(), v = __potato.cut.view(), dt = new DataTransfer();
      dt.setData('application/x-potato-media', ids[0]); dt.setData('application/x-potato-medias', JSON.stringify(ids));
      cv.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: r.left + v.ox + x * v.zoom, clientY: r.top + v.oy + y * v.zoom, dataTransfer: dt })); })"""
    P(page, DROP + "(%s)" % json.dumps([[mids[0], mids[1]], 400, 600])); page.wait_for_function(ELS + ".filter(e => e.mediaId).length === 2")
    assert P(page, "['b1', 'b2', 'b3'].map(i => %s.find(e => e.id === i).mediaId)" % ELS) == [None, mids[0], mids[1]] and P(page, ELS + ".length") == 3
    # (합친 뒤 검수) 빈 컷보다 그림이 많으면 남는 것은 지금 있는 것 맨 아래에서부터 새 컷으로 붙고 페이지가 늘어나요 (방금 채운 컷 위에 겹치거나 페이지 밖으로 나가 내보내기에서 빠지지 않게)
    def apart():
        bs = P(page, ELS + ".map(e => [e.x, e.y, e.w, e.h])")
        return all(not (a[0] < b[0] + b[2] and b[0] < a[0] + a[2] and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]) for i, a in enumerate(bs) for b in bs[i + 1:])
    LT = lambda: P(page, "[...document.querySelectorAll('.toast')].at(-1).textContent"); BOT = "Math.max(...%s.map(e => e.y + e.h))" % ELS; h0 = P(page, PG + ".h")
    P(page, DROP + "(%s)" % json.dumps([[mids[2], mids[0], mids[1]], 400, 200])); page.wait_for_function(ELS + ".length === 5")
    assert P(page, "%s.find(e => e.id === 'b1').mediaId" % ELS) == mids[2] and apart(), P(page, ELS + ".map(e => [e.id, e.x, e.y, e.w, e.h])")
    assert P(page, ELS + ".slice(3).every(e => e.y >= 1240)") and P(page, PG + ".h") >= P(page, BOT) > h0 and '빈 컷 1개를 채우고 남는 그림 2장은 맨 아래에' in LT(), (P(page, PG + ".h"), LT())
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert P(page, ELS + ".length") == 3 and P(page, PG + ".h") == h0
    # Ctrl+O로 여러 장을 열면 아래로 차례로 놓여요 (24px씩 겹친 더미가 아니에요)
    P(page, "(() => { const pg = %s; pg.els = []; __potato.store.commit('시험: 비우기'); })()" % PG)
    with page.expect_file_chooser() as fc: page.locator('canvas.viewport').focus(); page.keyboard.press('Control+o')
    fc.value.set_files([A, B, C]); page.wait_for_function(ELS + ".length === 3"); page.wait_for_timeout(100)
    bx = sorted(P(page, ELS + ".map(e => [e.y, e.h])")); assert all(bx[i][0] >= bx[i - 1][0] + bx[i - 1][1] for i in range(1, 3)), bx
    assert P(page, PG + ".h") >= P(page, BOT)   # 페이지 안에 다 들어요
    # 빈 컷 둘에 Ctrl+O로 세 장: 둘은 빈 컷에, 남는 하나는 그 아래에 (채운 컷 위에 겹치지 않게)
    P(page, "(() => { const pg = %s, bl = (id, y) => ({ id, type: 'panel', x: 40, y, w: 720, h: 380, mediaId: null, ix: 0, iy: 0, is: 1, bw: 3 }); pg.h = 1280; pg.els = [bl('o1', 40), bl('o2', 450)]; __potato.store.commit('시험: 빈 컷 둘'); __potato.cut.pick(null); })()" % PG)
    with page.expect_file_chooser() as fc: page.locator('canvas.viewport').focus(); page.keyboard.press('Control+o')
    fc.value.set_files([A, B, C]); page.wait_for_function(ELS + ".length === 3 && %s.every(e => e.mediaId)" % ELS); page.wait_for_timeout(100)
    assert apart() and P(page, ELS + "[2].y") >= 830 and P(page, PG + ".h") >= P(page, BOT), P(page, ELS + ".map(e => [e.id, e.y, e.h])")
    # 그림 열기(Ctrl+O)의 키 표시: 컷 작업실에서는 그 키가 '그림 파일 열어 페이지에 놓기'라서 파일 메뉴의 그림 열기에는 키를 보이지 않아요
    FO = "__potato.cmds().find(c => c.id === 'file.open').showKeys()"; assert P(page, FO) == ''
    # 다른 작업에 붙여 넣은 컷의 그림도 그 작업의 보관함에 들어가요 (이미지 작업실에서 고치기·AI가 돼요)
    P(page, """(m => { const pg = %s; pg.els = [{ id: 'cp', type: 'panel', x: 40, y: 40, w: 340, h: 260, mediaId: m, ix: 0, iy: 0, is: 1, bw: 3 }]; __potato.store.commit('시험: 복사할 컷'); __potato.cut.pick('cp'); })('%s')""" % (PG, mids[1]))
    P(page, "__potato.run('cut.copy')"); P(page, "__potato.store.newProject('붙일 작업')"); page.wait_for_function("__potato.state.project.name === '붙일 작업'"); page.wait_for_timeout(200)
    P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(150); P(page, "__potato.run('cut.paste')"); page.wait_for_timeout(300)
    assert P(page, "__potato.state.project.media.map(m => m.id)") == [mids[1]] and P(page, ELS + ".some(e => e.mediaId === '%s')" % mids[1])
    page.wait_for_function("__potato.state.thumbs.has('%s')" % mids[1]); assert P(page, "__potato.cmds().find(c => c.id === 'ai.cutEdit').enabled()")
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(150); assert P(page, FO) == 'Ctrl+O'
    assert not errs, errs
    br.close()
print('통과')
