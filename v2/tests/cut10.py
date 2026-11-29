# 컷 작업실 시험 4: 긴 페이지 보기(폭 맞춤·스크롤 막대·새로 만든 곳으로 가기), 세로 자동 배치 기본값, 설정 칸 화살표·막대,
# 컷 작업실 단축키(Ctrl+E·Ctrl+Shift+W·Ctrl+O·Ctrl+0·Ctrl+1), 잠근 것·숨긴 것 고르기, 복사본 묶음, 미리보기 아껴 그리기,
# 넣기 자리(X·Y와 꼬리, 글자 도구, 여기에 넣기), 묶인 컷의 그림 옮기기
import json, os, struct, sys, tempfile, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def png(name, w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h)); p = os.path.join(D, name)
    open(p, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')); return p
D = tempfile.mkdtemp()
A = png('줄무늬.png', 400, 300, lambda x, y: (230, 60, 60, 255) if (x // 10 + y // 10) % 2 else (250, 250, 250, 255))
B = png('반반.png', 200, 200, lambda x, y: (40, 90, 220, 255) if x < 100 else (250, 200, 40, 255))
C = png('세로.png', 120, 300, lambda x, y: (60, 160, 90, 255))
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
PG = "__potato.state.project.pages.find(p => p.id === __potato.state.project.activePage)"; ELS = PG + ".els"
EL = lambda i: ELS + ".find(e => e.id === '%s')" % i
with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    downs = []; page.on('download', lambda d: downs.append(d.suggested_filename))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([A, B, C]); page.wait_for_function("__potato.state.project.media.length === 3")
    mids = P(page, "__potato.state.project.media.map(m => m.id)")
    # 이미지 작업실에 그림판을 하나 열어 둬요 (컷 작업실 단축키가 이쪽으로 새지 않는지 보려고)
    page.dblclick('.media >> nth=0'); page.wait_for_function("__potato.state.project.canvases.length === 1"); nl = P(page, "__potato.state.project.canvases[0].layers.length")
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(200)
    box = page.locator('.viewport').bounding_box(); V = lambda: P(page, "__potato.cut.view()")
    SX = lambda x: box['x'] + V()['ox'] + x * V()['zoom']; SY = lambda y: box['y'] + V()['oy'] + y * V()['zoom']
    SEL = lambda: P(page, "__potato.cut.sel()")
    # ---- CUT-4: 컷 작업실 단축키는 이 페이지 일을 해요 ----
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+e'); page.wait_for_selector('.dlg >> text=세로로 자르기'); assert not downs, downs   # 이미지 작업실 그림(nai_00.png)이 저장되면 안 돼요
    page.click('.dlg-foot >> text=취소')
    page.keyboard.press('Control+Shift+w'); page.wait_for_selector('.toast >> text=이 페이지에 그림이 든 컷이 없어요'); assert P(page, "__potato.state.project.canvases[0].layers.length") == nl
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
    page.keyboard.press('Escape'); page.click('.vid-side .el-name >> text=저 아래'); assert SEL() == 'far'; f = P(page, EL('far'))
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
    page.check('.dlg input[type=radio] >> nth=1'); page.click('.dlg-foot >> text=배치하기'); page.wait_for_function("__potato.state.project.pages.length === %d" % (np0 + 1))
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
    tt = P(page, ELS + ".at(-1)"); assert abs(tt['x'] + tt['w'] / 2 - 100) < 2 and abs(tt['y'] + tt['h'] / 2 - 1200) < 2, tt
    page.keyboard.press('Escape'); page.mouse.click(SX(650), SY(1100), button='right'); page.click('.menu-item >> text=여기에 말풍선 넣기'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.press('Escape')
    bb = P(page, ELS + ".at(-1)"); assert bb['type'] == 'bubble' and abs(bb['x'] + bb['w'] / 2 - 650) < 2 and abs(bb['y'] + bb['h'] / 2 - 1100) < 2, bb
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
    page.keyboard.press('Escape'); page.click('.vid-side .el-name >> text=워터마크'); page.locator('canvas.viewport').focus(); page.keyboard.press('Delete'); page.wait_for_selector('.toast >> text=잠근 요소는 지우지 않아요'); assert P(page, EL('w1')) is not None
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
    page.wait_for_selector('.toast >> text=자동 흰칠은 그림을 따라 움직이지 않아요')   # 흰칠이 어긋날 수 있다고 알려 줘요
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
    br.close()
print('통과')
