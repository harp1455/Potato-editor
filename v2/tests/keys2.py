# 단축키·도움말 시험 2: 브라우저가 먼저 가져가는 키를 피한 기본 키(자동 흰칠 Alt+W, 작업 바꾸기 Ctrl+`·설치판 Ctrl+Tab),
# 한글 자판(ㅍ·Process)에서도 듣는 단축키(이미지·컷·영상·뒤틀기), 글자 칸에서 한글을 적는 동안은 쉬기,
# 단축키 창(작업실마다 묶기·찾기·작업실을 아는 겹침 검사·숨은 다른 키 이름·브라우저 키 막기·처음 키로),
# 사용법(새로 바뀐 것·8.x와 다른 키·찾기·내 키로 보이기), 시험 목록 등록, 오래 걸리는 일의 되돌리기 쉬기(이어 잡기·이름·상태 줄)  (python3 -I tests/keys2.py)
import json, os, re, struct, sys, tempfile, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None


def png(name, w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    p = os.path.join(tempfile.mkdtemp(), name)
    open(p, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))
    return p


A = png('가.png', 320, 240, lambda x, y: (210, 60, 50, 255) if 60 <= x < 200 else (250, 250, 250, 255))
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
KEYS = lambda page, id: P(page, "__potato.keys.keysOf('%s')" % id)
# 한글 자판처럼: key는 자모나 'Process', code는 글쇠 자리
EV = "(t, o) => (t === 'body' ? document.body : document.querySelector(t)).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }))"
def ime(page, key, code, target='body', **mods):
    o = {'key': key, 'code': code}; o.update(mods); page.evaluate("([t, o]) => (%s)(t, o)" % EV, [target, o]); page.wait_for_timeout(60)
# 명령이 불렸는지만 보려고 run을 잠깐 바꿔 둬요
HOOK = "(ids => { window.HIT = []; for (const id of ids) { const c = __potato.cmds().find(c => c.id === id); c.__run = c.__run || c.run; c.run = () => { HIT.push(id); }; } })(%s)"
UNHOOK = "(() => { for (const c of __potato.cmds()) if (c.__run) { c.run = c.__run; delete c.__run; } })()"
toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)")
def keyDialog(page):
    P(page, "__potato.run('help.keys')"); page.wait_for_selector('.dlg .key-group')
def bind(page, id, press=None, ev=None):   # 단축키 창에서 그 줄의 (첫) 키 단추를 누르고 새 키를 눌러요
    page.fill('.dlg input[aria-label="단축키 찾기"]', ''); page.wait_for_timeout(30)
    b = page.locator('.dlg .key-btn[data-cmd="%s"]' % id).first; b.scroll_into_view_if_needed(); b.click(); page.wait_for_selector('.key-btn.wait')
    if press: page.keyboard.press(press)
    else: page.evaluate("o => window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }))", ev)
    page.wait_for_timeout(120)

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    ctx = br.new_context(viewport={'width': 1440, 'height': 860})
    page = ctx.new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("__potato.keys && __potato.store && __potato.ai && __potato.cut && __potato.video")

    # ---- K1: HTML판의 기본 키에는 브라우저가 먼저 가져가는 키(Ctrl+W·Ctrl+Shift+W·Ctrl+Tab·Ctrl+PageUp 등)가 없어요 ----
    assert P(page, "__potato.keys.isApp()") is False
    bad = P(page, "__potato.cmds().filter(c => c.title && __potato.keys.browserTakes(c.keys || '')).map(c => c.id + ' ' + c.keys)")
    assert bad == [], bad
    assert KEYS(page, 'ai.censor') == 'Alt+W' and KEYS(page, 'cut.censor') == 'Alt+W', (KEYS(page, 'ai.censor'), KEYS(page, 'cut.censor'))
    assert KEYS(page, 'file.nextProject') == 'Ctrl+`' and KEYS(page, 'file.prevProject') == 'Ctrl+Shift+`'
    for k in ['Ctrl+W', 'Ctrl+Shift+W', 'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Ctrl+T', 'Ctrl+N', 'Ctrl+Shift+N', 'Ctrl+Shift+T', 'Ctrl+PageUp', 'Ctrl+PageDown', 'Alt+F4']:
        assert P(page, "__potato.keys.browserTakes('%s')" % k), k
    for k in ['Ctrl+`', 'Alt+W', 'Ctrl+E', 'Ctrl+Shift+E', 'PageDown']: assert not P(page, "__potato.keys.browserTakes('%s')" % k), k
    # 메뉴와 단추에도 새 키로 보여요 (옛 Ctrl+Shift+W가 남지 않게)
    page.click('.mb-item >> text=AI'); menu = page.locator('.menu').inner_text(); page.keyboard.press('Escape')
    assert re.search(r'자동 흰칠\s*Alt \+ W', menu), menu
    assert 'Ctrl + `' in page.locator('.proj-btn').get_attribute('title')

    # ---- K2: 키 이름 읽기. 한글 자판(자모·Process)이면 글쇠 자리로, Shift 기호도 자리로 ----
    KN = "(o => __potato.keys.keyName(new KeyboardEvent('keydown', o)))"
    cases = [({'key': 'ㅍ', 'code': 'KeyV'}, 'V'), ({'key': 'Process', 'code': 'KeyB'}, 'B'), ({'key': 'Process', 'code': 'BracketLeft'}, '['),
             ({'key': 'ㅁ', 'code': 'KeyA', 'ctrlKey': True}, 'Ctrl+A'), ({'key': '{', 'code': 'BracketLeft', 'ctrlKey': True, 'shiftKey': True}, 'Ctrl+Shift+['),
             ({'key': '₩', 'code': 'Backquote', 'ctrlKey': True}, 'Ctrl+`'), ({'key': '~', 'code': 'Backquote', 'ctrlKey': True, 'shiftKey': True}, 'Ctrl+Shift+`'),
             ({'key': '∑', 'code': 'KeyW', 'altKey': True}, 'Alt+W'), ({'key': 'Process', 'code': 'Digit1', 'altKey': True}, 'Alt+1'), ({'key': 'Process', 'code': 'Enter'}, 'Enter'),
             ({'key': 'HangulMode', 'code': 'AltRight'}, ''), ({'key': 'Control', 'code': 'ControlLeft', 'ctrlKey': True}, ''), ({'key': 'Unidentified', 'code': ''}, ''),
             ({'key': 'v', 'code': 'KeyV'}, 'V'), ({'key': 'z', 'code': 'KeyZ', 'ctrlKey': True, 'shiftKey': True}, 'Ctrl+Shift+Z'), ({'key': 'F2', 'code': 'F2'}, 'F2'), ({'key': ' ', 'code': 'Space'}, 'Space')]
    for o, want in cases:
        got = P(page, KN + "(%s)" % json.dumps(o)); assert got == want, (o, got, want)

    # 이미지 작업실: ㅠ(B 자리) = 마법 붓, Process(V 자리) = 옮기기, [ ] 붓 크기
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(A); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(200)
    tool = lambda: P(page, "__potato.image.view.tool")
    ime(page, 'ㅠ', 'KeyB'); assert tool() == 'magic', tool()
    ime(page, 'Process', 'KeyV'); assert tool() == 'move', tool()
    ime(page, 'ㅔ', 'KeyP'); assert tool() == 'brush', tool()
    P(page, "__potato.settings.set('paint', { ...(__potato.settings.get('paint') || {}), size: 16 })")
    ime(page, 'Process', 'BracketRight'); s1 = P(page, "__potato.settings.get('paint').size"); ime(page, 'ㅔ', 'BracketLeft'); s2 = P(page, "__potato.settings.get('paint').size")
    assert s1 > 16 and s2 < s1, (s1, s2)
    ime(page, 'Process', 'KeyV'); assert tool() == 'move'
    # 글자 칸에서 한글을 적는 동안(조합 중)은 어떤 키도 가로채지 않아요. 조합이 아니어도 글자 칸의 글쇠 하나는 글자예요
    ime(page, 'ㅠ', 'KeyB', '.proj-name', isComposing=True); assert tool() == 'move'
    ime(page, 'ㅠ', 'KeyB', '.proj-name'); assert tool() == 'move'
    ime(page, 'Process', 'KeyK', '.proj-name', ctrlKey=True, isComposing=True, keyCode=229); assert page.locator('.pal-dlg').count() == 0
    ime(page, 'ㅏ', 'KeyK', '.proj-name', ctrlKey=True); page.wait_for_selector('.pal-dlg'); page.keyboard.press('Escape'); page.wait_for_timeout(100)   # 조합이 아닌 Ctrl+(ㅏ=K)는 명령 찾기
    assert page.locator('.pal-dlg').count() == 0
    # 진짜 키보드: Alt+W는 자동 흰칠(이미지 작업실은 레이어)
    P(page, HOOK % json.dumps(['ai.censor', 'cut.censor', 'file.nextProject', 'file.prevProject']))
    page.locator('.viewport').focus(); page.keyboard.press('Alt+w'); assert P(page, "HIT") == ['ai.censor'], P(page, "HIT")
    ime(page, 'ㅈ', 'KeyW', altKey=True); assert P(page, "HIT") == ['ai.censor', 'ai.censor']   # 한글 자판의 Alt+ㅈ도
    page.keyboard.press('Control+Backquote'); page.keyboard.press('Control+Shift+Backquote'); assert P(page, "HIT")[-2:] == ['file.nextProject', 'file.prevProject'], P(page, "HIT")
    page.keyboard.press('Control+Tab'); assert P(page, "HIT")[-1] == 'file.prevProject'   # HTML판의 Ctrl+Tab은 작업 바꾸기가 아니에요 (브라우저 몫)
    page.keyboard.press('k'); page.wait_for_timeout(100); btn = page.locator('button:has-text("자동 흰칠")').first
    assert 'Alt + W' in (btn.get_attribute('title') or ''), btn.get_attribute('title')   # 가리기 붓 위쪽 줄의 단추 설명도 새 키로
    page.keyboard.press('v')

    # 뒤틀기 창: 한글 자판의 ㅈ(W)·ㄴ(S)도 붓을 바꿔요
    P(page, "__potato.run('layer.liquify')"); page.wait_for_selector('.dlg >> text=원래 그림 보기'); page.wait_for_timeout(200)
    mode = lambda: P(page, "[...document.querySelectorAll('.dlg [role=radio][aria-checked=\"true\"]')].map(b => b.textContent).join('|')")
    ime(page, 'ㄴ', 'KeyS'); m1 = mode(); ime(page, 'ㅈ', 'KeyW'); m2 = mode()
    assert m1 == '오므리기' and m2 == '밀기', (m1, m2)
    page.keyboard.press('Escape'); page.wait_for_timeout(200)
    if page.locator('.dlg >> text=원래 그림 보기').count(): page.click('.dlg-x, .dlg [aria-label="닫기"]')
    page.wait_for_timeout(150)

    # 컷 작업실: ㄷ(E) = 가리기 지우개, ㅠ(B) = 다시 칠하기, Process+] = 붓 크기, ㅔ(P) = 펜, Alt+W = 이 페이지의 컷 자동 흰칠
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(200); page.locator('canvas.viewport').focus()
    cutTool = lambda: P(page, "(document.querySelector('.cut-tools [aria-pressed=\"true\"], button.tool[aria-pressed=\"true\"]') || {}).ariaLabel")
    ime(page, 'ㄷ', 'KeyE'); page.wait_for_selector('.vid-side >> text=가리기 지우개')
    P(page, "__potato.settings.set('cutCover', { ...(__potato.settings.get('cutCover') || {}), size: 40 })"); ime(page, 'Process', 'BracketRight'); c1 = P(page, "__potato.settings.get('cutCover').size"); assert c1 > 40, c1   # 지우개 크기
    ime(page, 'ㅠ', 'KeyB'); page.wait_for_selector('.vid-side >> text=가리기 도구'); assert page.locator('.vid-side >> text=가리기 지우개').count() == 0
    ime(page, 'ㅔ', 'KeyP'); assert cutTool() == '펜', cutTool()
    ime(page, 'ㅍ', 'KeyV'); assert cutTool() == '고르기', cutTool()
    page.keyboard.press('Alt+w'); assert P(page, "HIT")[-1] == 'cut.censor', P(page, "HIT")   # 같은 키라도 컷 작업실에서는 컷 작업실 것이 먼저
    menu = None; page.click('.cut-top button:has-text("자동 흰칠"), button:has-text("자동 흰칠")'); page.wait_for_selector('.menu'); menu = page.locator('.menu').inner_text(); page.keyboard.press('Escape')
    assert re.search(r'이 페이지의 모든 컷\s*Alt \+ W', menu), menu

    # 영상 작업실: ㅓ(J)·Process(L)·ㅅ(T)
    page.keyboard.press('Alt+3'); page.wait_for_timeout(200); P(page, "__potato.video.addScenes([__potato.state.project.media[0].id])"); page.wait_for_timeout(300)
    P(page, HOOK % json.dumps(['video.shuttleBack', 'video.shuttleFwd', 'video.addText']))
    ime(page, 'ㅓ', 'KeyJ'); ime(page, 'Process', 'KeyL'); ime(page, 'ㅅ', 'KeyT')
    assert P(page, "HIT") == ['video.shuttleBack', 'video.shuttleFwd', 'video.addText'], P(page, "HIT")
    P(page, UNHOOK); page.keyboard.press('Alt+1'); page.wait_for_timeout(200); assert not errs, errs

    # ---- K3: 단축키 창. 작업실마다 묶어 보여 주고, 겹침은 같은 작업실끼리(또는 공통과)만 봐요 ----
    keyDialog(page); shot(page, 'k01-keys')
    groups = P(page, "[...document.querySelectorAll('.dlg .key-group')].map(g => g.firstChild.textContent)")
    assert groups[:4] == ['모든 작업실', '이미지 작업실', '컷 작업실', '영상 작업실'] and '일괄 처리 작업실' in groups, groups
    grp = lambda id: P(page, "(() => { let g = null; for (const el of document.querySelectorAll('.dlg .keys > *')) { if (el.classList.contains('key-group')) g = el.firstChild.textContent; else if (el.dataset.row === '%s') return g; } })()" % id)
    assert grp('cut.censor') == '컷 작업실' and grp('ai.censor') == '모든 작업실' and grp('layer.delete') == '이미지 작업실' and grp('video.split') == '영상 작업실', [grp(x) for x in ['cut.censor', 'ai.censor', 'layer.delete', 'video.split']]
    # 숨은 다른 키는 원래 명령 줄에 함께 (다시 하기: Ctrl+Shift+Z, Ctrl+Y)
    assert P(page, "[...document.querySelectorAll('.dlg [data-row=\"edit.redo\"] .key-btn')].map(b => b.textContent)") == ['Ctrl + Shift + Z', 'Ctrl + Y']
    assert P(page, "[...document.querySelectorAll('.dlg [data-row=\"sel.erase\"] .key-btn')].map(b => b.textContent)") == ['Backspace', 'Delete']
    # 찾기 칸
    page.fill('.dlg input[aria-label="단축키 찾기"]', 'Alt + W'); page.wait_for_timeout(80)
    rows = P(page, "[...document.querySelectorAll('.dlg .key-row')].map(r => r.dataset.row)"); assert sorted(rows) == ['ai.censor', 'ai.censorAll', 'cut.censor'], rows   # Ctrl + Alt + W(열린 그림판 모두)도 'Alt + W'를 품어요
    page.fill('.dlg input[aria-label="단축키 찾기"]', '아무것도없는말'); page.wait_for_timeout(80); assert page.locator('.dlg .keys >> text=그런 명령이 없어요').count() == 1
    # a) 같은 작업실끼리 겹치면 그쪽 키를 비우고, 작업실 이름과 함께 알려요. 다른 작업실의 같은 키는 그대로
    bind(page, 'video.split', 'Control+e')
    assert KEYS(page, 'video.split') == 'Ctrl+E' and KEYS(page, 'video.export') == '' and KEYS(page, 'file.export') == 'Ctrl+E' and KEYS(page, 'cut.exportDlg') == 'Ctrl+E'
    assert any("'영상 내보내기…'(영상 작업실)" in t and '(영상 작업실)' in t and '비웠어요' in t for t in toasts(page)), toasts(page)
    # b) 공통 명령에 작업실 명령의 키를 주면, 둘 다 남기고 어느 쪽이 먼저인지 알려요
    bind(page, 'help.usage', 'Control+e'); assert KEYS(page, 'help.usage') == 'Ctrl+E' and KEYS(page, 'file.export') == 'Ctrl+E' and KEYS(page, 'cut.exportDlg') == 'Ctrl+E'
    assert any('에서도 써요' in t and '이미지 작업실' in t for t in toasts(page)), toasts(page)
    # c) 작업실 명령에 공통 키를 주면, 그 작업실에서만 그쪽으로 가요
    bind(page, 'cut.export', 'Control+s'); assert KEYS(page, 'cut.export') == 'Ctrl+S' and KEYS(page, 'file.save') == 'Ctrl+S'
    assert any('컷 작업실에서는 Ctrl + S 키가' in t and "'지금 저장'" in t for t in toasts(page)), toasts(page)
    # d) 숨은 다른 키(Ctrl+Y)와 겹치면 원래 명령 이름(다시 하기)으로 알려요 (빈 이름 '' 대신)
    bind(page, 'view.palette', 'Control+y'); assert KEYS(page, 'view.palette') == 'Ctrl+Y' and KEYS(page, 'edit.redoY') == ''
    assert any("'다시 하기'(모든 작업실)" in t for t in toasts(page)), toasts(page)
    assert "''" not in ' '.join(toasts(page))
    # e) 브라우저가 먼저 가져가는 키는 고를 수 없어요 (HTML판)
    bind(page, 'view.palette', ev={'key': 'w', 'code': 'KeyW', 'ctrlKey': True, 'shiftKey': True})
    assert KEYS(page, 'view.palette') == 'Ctrl+Y' and any('브라우저가 먼저 가져가서' in t for t in toasts(page)), toasts(page)
    bind(page, 'view.palette', ev={'key': 'Tab', 'code': 'Tab', 'ctrlKey': True}); assert KEYS(page, 'view.palette') == 'Ctrl+Y'
    # f) 한글 자판으로 눌러도 글쇠 자리로 정해요. Esc는 그만두기, Backspace는 없애기
    bind(page, 'layer.dup', ev={'key': 'ㅓ', 'code': 'KeyJ', 'ctrlKey': True, 'altKey': True}); assert KEYS(page, 'layer.dup') == 'Ctrl+Alt+J'
    bind(page, 'layer.dup', 'Escape'); assert KEYS(page, 'layer.dup') == 'Ctrl+Alt+J'
    bind(page, 'tool.wand', 'Backspace'); assert KEYS(page, 'tool.wand') == ''
    # g) 바꾼 줄에는 '처음 키로' 단추가 생겨요. 누르면 처음 키로 (그사이 그 키를 가져간 같은 자리 명령은 비워요)
    page.fill('.dlg input[aria-label="단축키 찾기"]', '명령 찾기'); page.wait_for_timeout(60)
    page.click('.dlg [data-row="view.palette"] .key-reset'); page.wait_for_timeout(100); assert KEYS(page, 'view.palette') == 'Ctrl+K'
    page.fill('.dlg input[aria-label="단축키 찾기"]', '다시 하기'); page.wait_for_timeout(60)
    page.click('.dlg [data-row="edit.redo"] .key-reset'); page.wait_for_timeout(100); assert KEYS(page, 'edit.redoY') == 'Ctrl+Y'
    shot(page, 'k02-keys-find')
    page.click('.dlg >> text=모든 단축키 처음으로'); page.wait_for_timeout(100)
    for id, k in [('video.split', 'Ctrl+B'), ('video.export', 'Ctrl+E'), ('help.usage', ''), ('cut.export', ''), ('layer.dup', 'Ctrl+J'), ('tool.wand', 'W')]: assert KEYS(page, id) == k, (id, KEYS(page, id))
    # 내가 저장해 둔 키는 그대로 남아요 (옛 Ctrl+Shift+W를 직접 정해 둔 사람). 브라우저 키라서 빨간 줄로 알려요
    while page.locator('.dlg').count(): page.keyboard.press('Escape'); page.wait_for_timeout(100)
    P(page, "__potato.settings.set('keys', { 'ai.censor': 'Ctrl+Shift+W' })"); page.wait_for_timeout(100)
    assert KEYS(page, 'ai.censor') == 'Ctrl+Shift+W' and KEYS(page, 'cut.censor') == 'Alt+W'
    keyDialog(page); page.fill('.dlg input[aria-label="단축키 찾기"]', '흰칠'); page.wait_for_timeout(80)
    assert P(page, "[...document.querySelectorAll('.dlg [data-row=\"ai.censor\"] .key-btn.bad')].length") == 1
    P(page, "__potato.settings.set('keys', {})")
    while page.locator('.dlg').count(): page.keyboard.press('Escape'); page.wait_for_timeout(100)
    assert not errs, errs

    # ---- K4: 사용법. 새로 바뀐 것이 맨 위, 8.x와 다른 키, 찾기, 내가 바꾼 키로 보여요 ----
    page.keyboard.press('F1'); page.wait_for_selector('.dlg .help-sec'); shot(page, 'k03-help')
    secs = P(page, "[...document.querySelectorAll('.help-sec')].map(s => s.dataset.sec)")
    assert secs[:3] == ['새로 바뀐 것', '8.x와 다른 키', '시작하기'], secs
    for s in ['작업', '보기', '보관함', '이미지 작업실', '컷 작업실', '영상 작업실', '캐릭터 작업실', '일괄 처리 작업실', 'AI 도구', 'NAI 정보·제미나이']: assert s in secs, s
    rows = P(page, "[...document.querySelectorAll('.help tr')].map(r => [r.closest('.help-sec').dataset.sec, r.querySelector('th').textContent, r.querySelector('td').textContent])")
    assert len(rows) > 110, len(rows)
    dup = {}
    for s, a, b in rows: dup[(s, a)] = dup.get((s, a), 0) + 1
    assert all(v == 1 for v in dup.values()), [k for k, v in dup.items() if v > 1]   # 같은 칸에 같은 제목이 두 번 나오지 않게 (합쳐졌는지)
    vexp = next(b for s, a, b in rows if s == '영상 작업실' and a == '내보내기'); assert vexp.startswith('Ctrl + E(8.x처럼 Ctrl+M도') and 'Ctrl+M.' not in vexp, vexp
    for s, a, b in rows:   # 자동 흰칠을 Ctrl+Shift+W로 안내하는 줄이 없어요 (바뀐 까닭으로만 나와요)
        if 'Ctrl+Shift+W' in b: assert '대신' in b or '바꿨어요' in b or '브라우저' in b, (s, a, b)
    assert any(s == '컷 작업실' and a == '단축키' and 'Alt + W 고른 컷 자동 흰칠(고른 컷이 없으면 이 페이지의 컷)' in b for s, a, b in rows)
    # 최종 검수(사용법): 이번에 들어온 것을 제 칸에서 찾고, 바뀐 것은 지금대로 안내해요
    R = {(s, a): b for s, a, b in rows}
    assert '깔때기' in R[('보관함', '찾기와 거르기')] and "'NAI 정보'·'사용 중'·'NEW' 단추" not in R[('보관함', '찾기와 거르기')]   # 거르기는 깔때기 단추의 메뉴예요
    assert '보이는 그대로' in R[('AI 도구', '자동 흰칠')] and '고른 레이어에서 가릴 곳을' not in R[('AI 도구', '자동 흰칠')]   # 처음엔 보이는 그대로에서 찾아요
    assert 'Alt + Shift + W' in R[('이미지 작업실', '자동 흰칠 검토')] and '흰칠 없이 확인할까요?' in R[('이미지 작업실', '자동 흰칠 검토')]
    assert '선화' in R[('일괄 처리 작업실', '그림판으로 열어서 검토하기')] and '30장' in R[('일괄 처리 작업실', '그림판으로 열어서 검토하기')]
    assert '기다리기 / 멈추고 바꾸기' in R[('작업', '일이 도는 동안 바꾸기')] and '투명도' in R[('보관함', '저장할 때 NAI 정보')] and '백업 ZIP' in R[('보관함', '저장할 때 NAI 정보')]
    assert '원래 정보를 그대로 남겨요' not in ' '.join(R.values())   # 예전 안내가 남지 않게
    for k in [('이미지 작업실', '대사 번역·다듬기'), ('이미지 작업실', '컷 페이지로'), ('컷 작업실', '빈 컷 채우기'), ('컷 작업실', '컷으로 돌려보내기'), ('영상 작업실', '메뉴'), ('NAI 정보·제미나이', 'API 금액과 예산'), ('새로 바뀐 것', 'NAI 정보 지키기'), ('새로 바뀐 것', '영상에 넣는 자리')]: assert k in R, k
    assert any(s == '이미지 작업실' and a == '되돌리기' and '다른 탭에 다녀와도' in b for s, a, b in rows)   # 이미지 갈래가 고친 줄(옛 줄 대신)
    assert not [r for r in rows if any(w in r[1] + r[2] for w in ('NovelAI', 'NAIS3', 'Anlas'))]   # NovelAI·NAIS3 연동은 뺐어요 (안내도 남지 않게)
    page.fill('.dlg input[aria-label="사용법에서 찾기"]', '흰칠'); page.wait_for_timeout(80)
    vis = P(page, "[...document.querySelectorAll('.help-sec:not([hidden])')].filter(s => !s.dataset.sec.includes('흰칠')).flatMap(s => [...s.querySelectorAll('tr:not([hidden])')].map(r => r.textContent))"); assert vis and all('흰칠' in t for t in vis), vis   # 제목에 찾는 말이 든 칸(흰칠 모델 직접 가르치기)은 줄을 모두 보여요
    assert P(page, "[...document.querySelectorAll('.help-sec:not([hidden])')].some(s => s.dataset.sec === '흰칠 모델 직접 가르치기' && [...s.querySelectorAll('tr')].every(r => !r.hidden))")
    assert P(page, "[...document.querySelectorAll('.help-sec:not([hidden])')].length") < len(secs)
    page.fill('.dlg input[aria-label="사용법에서 찾기"]', '없는말없는말'); page.wait_for_timeout(60); assert page.locator('.help >> text=찾는 말이 든 줄이 없어요').is_visible()
    page.fill('.dlg input[aria-label="사용법에서 찾기"]', ''); page.click('.help-toc >> text=영상 작업실'); page.wait_for_timeout(100)
    assert P(page, "(() => { const b = document.querySelector('.help'), s = document.querySelector('.help-sec[data-sec=\"영상 작업실\"]'); return Math.abs(s.getBoundingClientRect().top - b.getBoundingClientRect().top) < 30; })()")
    page.click('.dlg-foot >> text=단축키 보기'); page.wait_for_selector('.dlg .key-group'); page.keyboard.press('Escape'); page.wait_for_timeout(100)
    while page.locator('.dlg').count(): page.keyboard.press('Escape'); page.wait_for_timeout(100)
    # 내가 바꾼 키로 안내해요
    P(page, "__potato.settings.set('keys', { 'view.palette': 'Ctrl+P', 'ai.censor': 'Ctrl+Alt+W' })")
    H = P(page, "__potato.keys.help().flatMap(([s, r]) => r.map(([a, b]) => s + '|' + a + '|' + b))")
    assert any(x.startswith('시작하기|명령 찾기|Ctrl + P를') for x in H) and any(x.startswith('8.x와 다른 키|자동 흰칠|Ctrl + Alt + W.') for x in H)
    P(page, "__potato.settings.set('keys', {})")
    # 2.0에서 달라지는 것: 이미 들어온 것을 '남았어요'로 안내하지 않아요
    P(page, "__potato.run('help.plan')"); page.wait_for_selector('.dlg >> text=2.0에서 달라지는 것')
    plan = page.locator('.dlg table.plan').inner_text(); assert '남았어요' not in plan and '단축키' in plan and 'Alt + W' in plan, plan
    page.click('.dlg-foot >> text=사용법의 새로 바뀐 것'); page.wait_for_selector('.help-sec[data-sec="새로 바뀐 것"]'); page.keyboard.press('Escape'); page.wait_for_timeout(100)
    assert not errs, errs

    # ---- K5: 새 시험이 기본 시험 목록(package.json)에 들어 있고, 포테 내보내기 일은 그 목록을 그대로 돌려요 ----
    pk = json.load(open(os.path.join(HERE, '..', 'package.json'), encoding='utf-8'))['scripts']['test']
    wf = open(os.path.join(HERE, '..', '..', '.github', 'workflows', 'release-pote.yml'), encoding='utf-8').read()
    for t in ['pote', 'cut10', 'video2', 'shell2', 'image2', 'ai3', 'keys2']:
        assert 'tests/%s.py' % t in pk, t
    assert 'npm --prefix v2 test' in wf and not re.findall(r'tests/(\w+)\.py', wf)
    on_disk = sorted(f[:-3] for f in os.listdir(HERE) if f.endswith('.py'))
    print('목록에 없는 시험 (팩·서버가 있어야 도는 것):', sorted(set(on_disk) - set(re.findall(r'tests/(\w+)\.py', pk))))

    # ---- K6: 되돌리기를 쉬게 하는 일은 이름이 있고, 상태 줄에 보여요 ----
    P(page, "window.F1 = __potato.store.hold(); 1"); page.wait_for_selector('.st-hold >> text=되돌리기 쉬는 중')
    P(page, "window.F1(); 1"); page.wait_for_function("!document.querySelector('.st-hold')")
    P(page, "(() => { window.REL = null; window.J1 = __potato.ai.runJob('시험 화질 키우기', async (job, say) => { await new Promise(r => { window.REL = r; }); return 1; }, { ai: false }); return 1; })()")
    page.wait_for_selector('.st-job >> text=시험 화질 키우기'); assert page.locator('.st-hold').count() == 0   # AI 작업 칸에 보이는 일은 따로 안 보여요
    P(page, "__potato.store.commit('시험: 되돌릴 것')"); page.locator('.viewport').focus(); page.keyboard.press('Control+z')
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes(\"'시험 화질 키우기' 일이 끝난 뒤에 되돌릴 수 있어요\"))")
    assert any('멈추기로 멈출 수도' in t for t in toasts(page))
    P(page, "window.REL(); 1"); page.wait_for_function("!__potato.store.held()"); assert not errs, errs
    # 검수: AI 일이 스스로 한 번 더 잡은 것(AI 중간 장면처럼 이름 없이)은 '되돌리기 쉬는 중'으로 또 보이지 않아요. 일이 없으면 보여요
    P(page, "(() => { window.F3 = __potato.store.hold(); window.J4 = __potato.ai.runJob('시험 중간 장면', async () => { await new Promise(r => { window.REL2 = r; }); }, { ai: false }); return 1; })()")
    page.wait_for_selector('.st-job >> text=시험 중간 장면'); page.wait_for_timeout(100); assert page.locator('.st-hold').count() == 0
    P(page, "window.REL2(); 1"); page.wait_for_selector('.st-hold >> text=되돌리기 쉬는 중'); P(page, "window.F3(); 1"); page.wait_for_function("!__potato.store.held() && !document.querySelector('.st-hold')")

    # ---- 검수: 단축키 창 ----
    keyDialog(page)
    # 처음부터 같은 키를 나눠 쓰는 짝(Delete: 고른 곳 지우기·레이어 지우기, Ctrl+D: 자막 복제·장면 복제)은 겹침이 아니에요. 처음 키로 돌려도 짝의 키가 지워지지 않아요
    n0 = len(toasts(page)); bind(page, 'layer.delete', 'Shift+Delete'); assert KEYS(page, 'layer.delete') == 'Shift+Delete' and KEYS(page, 'sel.eraseKey') == 'Delete'
    page.fill('.dlg input[aria-label="단축키 찾기"]', '레이어 지우기'); page.wait_for_timeout(60); page.click('.dlg [data-row="layer.delete"] .key-reset'); page.wait_for_timeout(100)
    assert KEYS(page, 'layer.delete') == 'Delete' and KEYS(page, 'sel.eraseKey') == 'Delete', (KEYS(page, 'layer.delete'), KEYS(page, 'sel.eraseKey'))
    bind(page, 'video.dup', 'Control+Shift+d'); bind(page, 'video.dup', 'Control+d'); assert KEYS(page, 'video.dup') == 'Ctrl+D' and KEYS(page, 'video.dupItem') == 'Ctrl+D'
    bind(page, 'ai.censor', 'Control+Alt+q'); bind(page, 'ai.censor', 'Alt+w'); assert KEYS(page, 'ai.censor') == 'Alt+W' and KEYS(page, 'cut.censor') == 'Alt+W'
    assert not any('비웠어요' in t or '에서도 써요' in t for t in toasts(page)[n0:]), toasts(page)[n0:]
    P(page, "__potato.settings.set('keys', {})")
    # 키를 바꿔도 긴 목록이 맨 위로 튀지 않아요
    page.fill('.dlg input[aria-label="단축키 찾기"]', ''); page.wait_for_timeout(60); b = page.locator('.dlg .key-btn[data-cmd="video.split"]'); b.scroll_into_view_if_needed()
    y0 = P(page, "document.querySelector('.dlg .keys').scrollTop"); b.click(); page.wait_for_selector('.key-btn.wait'); page.keyboard.press('Control+Shift+b'); page.wait_for_timeout(120)
    assert KEYS(page, 'video.split') == 'Ctrl+Shift+B' and y0 > 500 and abs(P(page, "document.querySelector('.dlg .keys').scrollTop") - y0) < 5, (y0, P(page, "document.querySelector('.dlg .keys').scrollTop"))
    P(page, "__potato.settings.set('keys', {})")
    # 새 키를 기다리다가 찾기 칸이나 다른 칸을 누르면 기다리기를 그만둬요 (거기서 적는 글자가 단축키가 되지 않게)
    page.locator('.dlg .key-btn[data-cmd="view.palette"]').click(); page.wait_for_selector('.key-btn.wait')
    page.click('.dlg input[aria-label="단축키 찾기"]'); page.keyboard.type('g'); page.wait_for_timeout(80)
    assert KEYS(page, 'view.palette') == 'Ctrl+K' and page.input_value('.dlg input[aria-label="단축키 찾기"]') == 'g' and page.locator('.key-btn.wait').count() == 0
    page.fill('.dlg input[aria-label="단축키 찾기"]', ''); page.wait_for_timeout(60)
    page.locator('.dlg .key-btn[data-cmd="view.palette"]').click(); page.wait_for_selector('.key-btn.wait'); page.click('.set-tab >> text=AI와 API'); page.wait_for_timeout(100)
    page.keyboard.press('a'); page.wait_for_timeout(80); assert KEYS(page, 'view.palette') == 'Ctrl+K' and page.locator('.set-tab.on').inner_text() == 'AI와 API'
    page.click('.set-tab >> text=단축키'); page.wait_for_selector('.dlg .key-group')
    # 찾기는 띄어쓰기를 보지 않아요 (Ctrl+E로도 'Ctrl + E'를)
    page.fill('.dlg input[aria-label="단축키 찾기"]', 'ctrl+alt+e'); page.wait_for_timeout(60)
    assert P(page, "[...document.querySelectorAll('.dlg .key-row')].map(r => r.dataset.row)") == ['file.exportDlg']
    # HTML판에서는 브라우저가 가져가는 처음 키(그림판 넘기기의 Ctrl+Tab·Ctrl+PageDown, 설치판 몫)를 빨간 줄로 늘어놓지 않아요
    page.fill('.dlg input[aria-label="단축키 찾기"]', '다음 그림판'); page.wait_for_timeout(60)
    assert P(page, "[...document.querySelectorAll('.dlg [data-row=\"canvas.next\"] .key-btn')].map(b => b.textContent)") == ['PageDown']
    assert P(page, "document.querySelectorAll('.dlg .key-btn.bad').length") == 0
    # 컷·레이어 메뉴의 '영상 작업실로 보내기'는 그 작업실 칸에 있고, 키를 주면 그 작업실에서 들어요
    page.fill('.dlg input[aria-label="단축키 찾기"]', ''); page.wait_for_timeout(60)
    assert grp('video.sendCut') == '컷 작업실' and grp('video.sendImage') == '이미지 작업실', (grp('video.sendCut'), grp('video.sendImage'))
    page.fill('.dlg input[aria-label="단축키 찾기"]', ''); page.wait_for_timeout(30)
    while page.locator('.dlg').count(): page.keyboard.press('Escape'); page.wait_for_timeout(100)
    P(page, "__potato.settings.set('keys', { 'video.sendCut': 'Ctrl+Alt+V', 'view.palette': 'Ctrl+P', 'edit.redoY': '', 'tool.move': 'Q' })"); page.wait_for_timeout(100)
    P(page, HOOK % json.dumps(['video.sendCut'])); page.keyboard.press('Alt+2'); page.wait_for_timeout(200); page.locator('canvas.viewport').focus()
    page.keyboard.press('Control+Alt+v'); assert P(page, "HIT") == ['video.sendCut'], P(page, "HIT")
    P(page, UNHOOK); page.keyboard.press('Alt+1'); page.wait_for_timeout(200)
    # 창이 떠 있어도 명령 찾기는 내가 바꾼 키로 열려요
    page.keyboard.press('F1'); page.wait_for_selector('.dlg .help-sec'); page.keyboard.press('Control+p'); page.wait_for_selector('.pal-dlg'); page.keyboard.press('Escape'); page.wait_for_timeout(100)
    # 사용법: 다른 키(Ctrl+Y)를 비우면 '단축키 없음'을 늘어놓지 않아요. 찾기는 띄어쓰기 없이도
    H = page.locator('.help').inner_text(); assert '단축키 없음도' not in H and '·단축키 없음' not in H
    page.fill('.dlg input[aria-label="사용법에서 찾기"]', 'ctrl+alt+i'); page.wait_for_timeout(80)
    vis = P(page, "[...document.querySelectorAll('.help tr:not([hidden]) th')].map(t => t.textContent)"); assert '그림판 크기' in vis, vis
    while page.locator('.dlg').count(): page.keyboard.press('Escape'); page.wait_for_timeout(100)
    # 이미지 작업실 도구 단추의 키 안내도 내가 바꾼 키로
    assert '(Q)' in (page.locator('button.tool[aria-label="옮기기"]').get_attribute('title') or ''), page.locator('button.tool[aria-label="옮기기"]').get_attribute('title')
    P(page, "__potato.settings.set('keys', {})"); assert not errs, errs

    # ---- 검수 2 ----
    # 예전 이름으로 저장해 둔 Shift 기호 키('Ctrl+Shift+{')도 지금 이름(Ctrl+Shift+[)으로 읽고 그대로 들어요
    P(page, "__potato.settings.set('keys', { 'layer.dup': 'Ctrl+Shift+{' })"); page.wait_for_timeout(60); assert KEYS(page, 'layer.dup') == 'Ctrl+Shift+['
    nL = lambda: P(page, "__potato.state.project.canvases[0].layers.length")
    n0 = nL(); page.locator('.viewport').focus(); page.keyboard.press('Control+Shift+BracketLeft'); page.wait_for_timeout(100); assert nL() == n0 + 1, (n0, nL())
    page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert nL() == n0; P(page, "__potato.settings.set('keys', {})")
    # 확대·축소는 Shift를 함께 눌러도(+ 글쇠), 숫자판 +로 눌러도 그림판이 커져요 (브라우저 화면 확대로 새지 않게)
    zm = lambda: P(page, "__potato.image.view.zoom"); z0 = zm(); page.keyboard.press('Control+Shift+Equal'); page.wait_for_timeout(60); z1 = zm()
    DPV = "(o => { const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }); document.body.dispatchEvent(e); return e.defaultPrevented; })"
    assert P(page, DPV + "(%s)" % json.dumps({'key': '+', 'code': 'NumpadAdd', 'ctrlKey': True})); z2 = zm()
    P(page, DPV + "(%s)" % json.dumps({'key': '_', 'code': 'Minus', 'ctrlKey': True, 'shiftKey': True})); z3 = zm()
    assert z1 > z0 and z2 > z1 and z3 < z2, (z0, z1, z2, z3)
    P(page, "__potato.run('view.fit')")
    # 지금은 못 하는 명령의 Ctrl 키(고른 곳이 없을 때의 Ctrl+D)는 브라우저 즐겨찾기 창으로 새지 않아요. Ctrl+P처럼 명령이 없는 키는 그대로
    P(page, "__potato.run('sel.none')"); P(page, HOOK % json.dumps(['sel.none']))
    assert P(page, DPV + "(%s)" % json.dumps({'key': 'd', 'code': 'KeyD', 'ctrlKey': True})) is True and P(page, "HIT") == []
    assert P(page, DPV + "(%s)" % json.dumps({'key': 'f', 'code': 'KeyF', 'ctrlKey': True})) is True   # Ctrl+F는 이제 보관함 찾기 칸(bin.find)이라 브라우저 찾기로 새지 않아요
    assert P(page, DPV + "(%s)" % json.dumps({'key': 'p', 'code': 'KeyP', 'ctrlKey': True})) is False
    assert P(page, "(() => { const i = document.querySelector('.proj-name'), e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'd', code: 'KeyD', ctrlKey: true }); i.dispatchEvent(e); return e.defaultPrevented; })()") is False   # 글자 칸에서는 막지 않아요
    P(page, UNHOOK)
    # + 글쇠 자체도 'Ctrl + +'로 보여요 (예전엔 'Ctrl +  + '), 사용법의 조사·구분도 바르게
    assert P(page, "__potato.keys.fmt('Ctrl++')") == 'Ctrl + +' and P(page, "__potato.keys.fmt('Ctrl+Shift+ArrowLeft')") == 'Ctrl + Shift + ←'
    H = P(page, "__potato.keys.help().flatMap(([s, r]) => r.map(([a, b]) => s + '|' + a + '|' + b))")
    many = next(x for x in H if x.startswith('이미지 작업실|여러 장 고치기|')); assert 'PageDown 글쇠나' in many and 'PageDown나' not in many, many
    assert any(x.startswith('컷 작업실|손잡이|') and 'Ctrl + [·Ctrl + ] 순서' in x for x in H)
    # 캐릭터 움직이기 창(8.x 코드)도 한글 자판의 글쇠 자리로 읽어요 (ㅗ → H 뼈대 보기, Ctrl+ㅋ → 되돌리기)
    html = open(os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html'), encoding='utf-8').read()
    assert re.search(r'k = \(+deps\.keyBase && deps\.keyBase\(e\)\)? \|\| e\.key\)\.toLowerCase\(\)', html) and 'keyBase: baseKey' in html
    assert not errs, errs
    ctx.close()

    # 아주 긴 AI 일: 나아가는 동안은 15분이 지나도 되돌리기를 계속 쉬고, 멈춘 채로 나아가지 않는 일과 그냥 잡은 것은 15분 뒤에 풀려요
    ctx = br.new_context(viewport={'width': 1200, 'height': 800}); page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.clock.install(); page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("__potato.store && __potato.ai")
    P(page, "(() => { window.F2 = __potato.store.hold(); return 1; })()")
    P(page, "(() => { window.J2 = __potato.ai.runJob('시험 4배', async (job, say) => { let n = 0; while (!window.DONE) { await new Promise(r => setTimeout(r, 60000)); say(`조각 ${++n}`); } return 1; }, { ai: false }); return 1; })()")
    P(page, "(() => { window.J3 = __potato.ai.runJob('시험 멈춘 일', async () => { await new Promise(r => { window.HANG = r; }); return 1; }, { ai: false }); return 1; })()")
    page.wait_for_timeout(100); assert sorted(P(page, "__potato.store.heldWhat()")) == sorted(['', '시험 4배', '시험 멈춘 일'])
    page.clock.run_for('16:00'); assert P(page, "__potato.store.heldWhat()") == ['시험 4배'], P(page, "__potato.store.heldWhat()")
    page.clock.run_for('31:00'); assert P(page, "__potato.store.heldWhat()") == ['시험 4배'] and P(page, "__potato.store.held()") is True
    P(page, "window.DONE = true; 1"); page.clock.run_for('01:01'); page.wait_for_timeout(100); assert P(page, "__potato.store.held()") is False
    assert P(page, "__potato.ai.jobs.find(j => j.title === '시험 4배').state") == 'done'
    ctx.close()

    # ---- 최종 검수: 작업실에 맞는 메뉴·명령 찾기·편집 메뉴, 8.x Ctrl+D, 작업실마다 되돌리기, 사용법 찾기 ----
    ctx = br.new_context(viewport={'width': 1280, 'height': 720}); page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("__potato.keys && __potato.store && __potato.image && __potato.cut && __potato.video && __potato.picked")
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([A]); page.wait_for_function("__potato.state.project.media.length === 1")
    MID = P(page, "__potato.state.project.media[0].id"); P(page, "__potato.image.openMedias(['%s'])" % MID)
    page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.project.canvases[0].layers.length === 1")
    LAYERS = lambda: P(page, "__potato.state.project.canvases[0].layers.length")
    # 컷 작업실: 이미지 작업실 명령(레이어·고르기·도구)은 꺼지고 메뉴 끝 '이미지 작업실에서 ▸'로 접혀요. 보이지 않는 그림판을 몰래 고치지 않아요
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200)
    page.click('.mb-item >> text=레이어'); rows = page.locator('.menu > .menu-item').all_inner_texts(); page.keyboard.press('Escape')
    assert [r.split('\n')[0] for r in rows] == ['이미지 작업실에서'], rows
    assert P(page, "__potato.cmds().filter(c => ['layer.delete', 'layer.flipX', 'canvas.turnR', 'tool.text', 'view.fit', 'sel.all'].includes(c.id)).every(c => __potato.keys.roomOf(c) === 'image')")
    page.click('.mb-item >> text=레이어'); page.click('.menu-more >> text=이미지 작업실에서'); page.wait_for_selector('.menu-sub')
    assert page.locator('.menu-sub .menu-item:has-text("레이어 지우기")').is_disabled(); page.keyboard.press('Escape'); page.keyboard.press('Escape')
    # 명령 찾기: 이 작업실 것이 먼저, 다른 작업실 것은 어디서 하는지 보이고 꺼져 있어요. Enter로 보이지 않는 레이어를 지우지 않아요
    page.keyboard.press('Control+k'); page.keyboard.type('지우기'); page.wait_for_timeout(100)
    first = page.locator('.pal-item').first.inner_text(); assert first.startswith('컷'), first
    assert page.locator('.pal-item:has-text("레이어 지우기")').first.is_disabled() and '이미지 작업실' in page.locator('.pal-item:has-text("레이어 지우기")').first.inner_text()
    page.keyboard.press('Escape'); page.keyboard.press('Control+k'); page.keyboard.type('레이어지우기'); page.wait_for_timeout(80); page.keyboard.press('Enter'); page.wait_for_timeout(100); page.keyboard.press('Escape')
    assert LAYERS() == 1
    page.keyboard.press('Control+k'); page.keyboard.type('마법봉'); page.wait_for_timeout(80); assert '비슷한 색 고르기 도구' in page.locator('.pal-item').first.inner_text(); page.keyboard.press('Escape')   # 사용법에서 쓰는 이름으로도
    # 편집 메뉴: 지금 작업실의 잘라내기·복사·붙여넣기·복제·지우기·모두 고르기 (키도 그 작업실 것)
    page.click('.mb-item >> text=편집'); ed = page.locator('.menu > .menu-item').all_inner_texts(); page.keyboard.press('Escape')
    assert any('요소 복제' in t and 'Ctrl + D' in t for t in ed) and any('모두 고르기' in t for t in ed), ed
    # 컷 메뉴는 같은 묶음이 한데 모여요 (요소 줄 사이에 다른 묶음이 끼지 않아요)
    page.click('.mb-item >> text=컷'); kids = P(page, "[...document.querySelector('.menu').children].map(e => e.classList.contains('menu-sep') ? '-' : e.textContent)"); page.keyboard.press('Escape')
    i0, i1 = kids.index(next(t for t in kids if t.startswith('모두 고르기'))), kids.index(next(t for t in kids if t.startswith('요소 지우기')))
    assert '-' not in kids[i0:i1 + 1], kids
    # 이미지 작업실: 고른 곳이 없으면 8.x처럼 Ctrl+D가 레이어 복제, 고른 곳이 있으면 고르기 풀기. 글자 칸의 Ctrl+D는 아무 일도 안 해요
    page.keyboard.press('Alt+1'); page.wait_for_timeout(200); page.locator('.viewport').focus()
    page.keyboard.press('Control+d'); page.wait_for_timeout(150); assert LAYERS() == 2
    page.keyboard.press('Control+a'); page.wait_for_timeout(100); page.keyboard.press('Control+d'); page.wait_for_timeout(150); assert LAYERS() == 2 and not P(page, "__potato.sel.sel.any")
    page.click('.proj-name'); page.keyboard.press('Control+d'); page.wait_for_timeout(100); assert LAYERS() == 2; P(page, "document.activeElement.blur()")
    assert P(page, "__potato.cmds().find(c => c.id === 'layer.dupD').of") == 'layer.dup'
    # 작업실마다 되돌리기: 영상에 장면·글자 → 이미지 작업실에서 뒤집기 → 영상 작업실 Ctrl+Z는 글자를 빼고 그림판은 그대로
    page.keyboard.press('Alt+3'); page.wait_for_timeout(200); P(page, "(id => { __potato.picked.clear(); __potato.picked.add(id); __potato.run('video.addPicked'); })('%s')" % MID); page.wait_for_timeout(200)
    P(page, "__potato.run('video.addText')"); page.wait_for_timeout(200); page.keyboard.press('Escape')
    OV = lambda: P(page, "(__potato.state.project.sequences[0].overs || []).length"); assert OV() == 1
    page.keyboard.press('Alt+1'); page.wait_for_timeout(150); P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(150)
    FLIP = lambda: P(page, "!!__potato.state.project.canvases[0].layers.find(l => l.id === __potato.state.project.sel).flipX"); assert FLIP()
    page.keyboard.press('Alt+3'); page.wait_for_timeout(150); page.keyboard.press('Control+z'); page.wait_for_timeout(150)
    assert OV() == 0 and FLIP() and P(page, "__potato.store.history.items.at(-1).label") == '되돌리기 · 글자 얹기'
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(150); assert OV() == 1 and FLIP()
    page.keyboard.press('Alt+5'); page.wait_for_timeout(150); page.keyboard.press('Control+z'); page.wait_for_timeout(150)
    assert FLIP() and OV() == 1 and any('이 작업실에서는 더 되돌릴 게 없어요' in t and '작업실에서 한 일이라' in t for t in toasts(page)), toasts(page)   # 일괄 처리 작업실: 다른 작업실의 일은 몰래 되돌리지 않고 어디서 되돌리는지 알려요
    # 영상 작업실에서 Ctrl+= 은 브라우저 화면 확대로 새지 않아요
    page.keyboard.press('Alt+3'); page.wait_for_timeout(100)
    assert P(page, "(() => { const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: '=', code: 'Equal', ctrlKey: true }); document.body.dispatchEvent(e); return e.defaultPrevented; })()") is True
    # 사용법: 이번에 들어온 것과 키를 찾을 수 있어요. 영상에 넣는 자리와 한 장씩 풀기 메뉴 길도 지금대로
    help_text = P(page, "__potato.keys.help().flat(2).join(' ')")
    for w in ['수평 맞추기', '레이어 묶기', '돌려보내기', '찾기와 거르기', 'Ctrl + G', 'Shift + C', 'Ctrl + Alt + M', 'Ctrl + Shift + Enter', 'Alt + Shift + W', 'Ctrl + F', '그림판으로 열어서 검토하기', '고른 장면 바로 뒤에', '종류별로 불러오기 > 영상을 한 장씩', '작업실마다 되돌리기', 'Ctrl + D', '되돌리기 한 번에 중간 장면만 빠져요', '고른 장면 바로 뒤에 장면 한 칸으로', 'AI 메모리 비우기', "'남기고 저장'을 골라도 그 창에서만"]:
        assert w in help_text, w
    assert '영상 작업실은 맨 끝 장면으로' not in help_text
    ctx.close()

    # ---- 합친 뒤 검수: 다른 작업실 명령은 어느 작업실에서나 꺼지고(메뉴 끝 '○○ 작업실에서 ▸'·명령 찾기) 그 키도 적지 않아요. 메뉴는 메뉴 줄 바로 아래에 열리고
    #      다시 누르면 닫혀요(720px에 들어가요). 캐릭터 작업실과 그림판이 없는 이미지 작업실도 다른 작업실 일은 몰래 되돌리지 않아요 ----
    ctx = br.new_context(viewport={'width': 1280, 'height': 720}); page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("__potato.keys && __potato.store && __potato.image && __potato.cut && __potato.video && __potato.picked")
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([A]); page.wait_for_function("__potato.state.project.media.length === 1")
    MID = P(page, "__potato.state.project.media[0].id"); P(page, "__potato.image.openMedias(['%s'])" % MID); page.wait_for_function("__potato.state.project.canvases.length === 1")
    PICK = "(id => { __potato.picked.clear(); __potato.picked.add(id); __potato.emit(); })('%s')" % MID
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200); P(page, PICK); P(page, "__potato.run('cut.auto')"); page.wait_for_timeout(200)
    page.keyboard.press('Alt+3'); page.wait_for_timeout(200); P(page, PICK); P(page, "__potato.run('video.addPicked')"); page.wait_for_timeout(200)
    ELS = lambda: P(page, "(__potato.state.project.pages || []).reduce((n, g) => n + g.els.length, 0)")
    OV = lambda: P(page, "(__potato.state.project.sequences[0].overs || []).length")
    els0 = ELS(); assert els0 >= 1 and OV() == 0
    page.keyboard.press('Alt+1'); page.wait_for_timeout(200); P(page, PICK)
    # 이미지 작업실의 컷 메뉴: 컷 나누기·고른 그림으로 컷 채우기 등은 '컷 작업실에서 ▸'에 꺼진 채로, 키 없이
    page.click('.mb-item >> text=컷'); rows = page.locator('.menu > .menu-item').all_inner_texts()
    assert [r.split('\n')[0] for r in rows] == ['컷 작업실에서'], rows
    page.click('.menu-more >> text=컷 작업실에서'); page.wait_for_selector('.menu-sub')
    sub = P(page, "[...document.querySelectorAll('.menu-sub > .menu-item:not(.menu-more)')].map(b => [b.querySelector('.menu-label').textContent, b.disabled, b.querySelector('.menu-keys').textContent])")
    assert sub and all(d for _, d, _ in sub) and not any(k for _, _, k in sub) and any('컷 채우기' in t for t, _, _ in sub), sub
    page.keyboard.press('Escape'); page.keyboard.press('Escape')
    # 영상 메뉴: 'T 지금 시각에 글자 얹기'가 이 작업실에 켜져 있지 않아요 (T는 여기서 글자 도구)
    page.click('.mb-item >> text=영상'); assert not any('글자 얹기' in r for r in page.locator('.menu > .menu-item').all_inner_texts()); page.keyboard.press('Escape')
    # 명령 찾기: 다른 작업실 명령은 꺼져 있고 키가 없어요. Enter로 보이지 않는 영상·컷을 고치지 않아요
    for room in ['Alt+1', 'Alt+2', 'Alt+4']:
        page.keyboard.press(room); page.wait_for_timeout(150); page.keyboard.press('Control+k'); page.keyboard.type('지금 시각에 글자 얹기'); page.wait_for_timeout(80)
        it = page.locator('.pal-item:has-text("지금 시각에 글자 얹기")').first; assert it.is_disabled() and it.locator('.menu-keys').inner_text() == '', it.inner_text()
        page.keyboard.press('Enter'); page.wait_for_timeout(100); page.keyboard.press('Escape'); assert OV() == 0
    page.keyboard.press('Alt+1'); page.wait_for_timeout(150); page.keyboard.press('Control+k'); page.keyboard.type('고른 그림으로 컷 채우기'); page.wait_for_timeout(80); page.keyboard.press('Enter'); page.wait_for_timeout(100); page.keyboard.press('Escape')
    assert ELS() == els0
    # 메뉴는 메뉴 줄 바로 아래에 열리고 화면 안에서 굴러요(컷 메뉴는 720px 화면에 다 들어가요). 메뉴 이름을 다시 누르면 닫혀요 (첫 줄 '말풍선 넣기'가 눌리지 않아요)
    MB = "(() => { const m = document.querySelector('.menu'), r = m.getBoundingClientRect(); return [r.top >= document.querySelector('.menubar').getBoundingClientRect().bottom - 1 && r.bottom <= innerHeight, m.scrollHeight <= m.clientHeight + 1, [...m.querySelectorAll(':scope > .menu-item .menu-label')].map(e => e.textContent)]; })()"
    L0 = P(page, "__potato.state.project.canvases[0].layers.length")
    page.click('.mb-item >> text=레이어'); below, fits, labels = P(page, MB); assert below and len(labels) <= 26, labels   # 31줄이던 것을 접었어요 (넘치면 그 안에서 굴러요)
    page.click('.mb-item >> text=레이어'); page.wait_for_timeout(100); assert page.locator('.menu').count() == 0 and P(page, "__potato.state.project.canvases[0].layers.length") == L0
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200)
    page.click('.mb-item >> text=컷'); below, fits, labels = P(page, MB); assert below and fits, labels
    assert {'컷 나누기', '말풍선'} <= set(labels[:6]), labels   # 자주 쓰는 컷 나누기·말풍선이 위쪽에
    page.click('.mb-item >> text=컷'); page.wait_for_timeout(100); assert page.locator('.menu').count() == 0 and page.locator('.dlg').count() == 0
    # 캐릭터 작업실: 이미지 작업실 그림판의 뒤집기를 몰래 되돌리지 않고 어디서 되돌리는지 알려요
    page.keyboard.press('Alt+1'); page.wait_for_timeout(150); P(page, "(p => { p.sel = p.canvases[0].layers[0].id; __potato.emit(); })(__potato.state.project)"); P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(150)
    FX = lambda: P(page, "!!__potato.state.project.canvases[0].layers[0].flipX"); assert FX()
    page.keyboard.press('Alt+4'); page.wait_for_timeout(200); P(page, "document.activeElement && document.activeElement.blur()"); page.keyboard.press('Control+z'); page.wait_for_timeout(150)
    assert FX() and any('이미지 작업실에서 한 일이라' in t for t in toasts(page)), toasts(page)
    # 그림판이 하나도 없는 이미지 작업실: 컷 일은 몰래 되돌리지 않고, 그림판을 지운 일은 되돌려요
    page.keyboard.press('Alt+1'); page.wait_for_timeout(150); P(page, "__potato.run('canvas.close')"); page.click('.dlg-foot >> text=지우기'); page.wait_for_function("__potato.state.project.canvases.length === 0")
    page.keyboard.press('Alt+2'); page.wait_for_timeout(150); P(page, PICK); P(page, "__potato.run('cut.auto')"); page.wait_for_timeout(200); els1 = ELS(); assert els1 > els0
    page.keyboard.press('Alt+1'); page.wait_for_timeout(200); P(page, "document.activeElement && document.activeElement.blur()"); page.keyboard.press('Control+z'); page.wait_for_timeout(150)
    assert ELS() == els1 and any('컷 작업실에서 한 일이라' in t for t in toasts(page)), toasts(page)
    page.keyboard.press('Alt+2'); page.wait_for_timeout(150); page.keyboard.press('Control+z'); page.wait_for_timeout(150); assert ELS() == els0
    page.keyboard.press('Alt+1'); page.wait_for_timeout(150); page.keyboard.press('Control+z'); page.wait_for_timeout(200)
    assert P(page, "__potato.state.project.canvases.length") == 1 and FX()
    help_text = P(page, "__potato.keys.help().flat(2).join(' ')")
    for w in ['메뉴 줄 바로 아래에', '캐릭터·일괄 처리 작업실과 그림판이 없는 이미지 작업실도', '무엇을 먼저 되돌릴지']:
        assert w in help_text, w
    ctx.close()

    # 설치판: 작업 바꾸기는 8.x처럼 Ctrl+Tab, 브라우저 키도 단축키로 고를 수 있어요
    ctx = br.new_context(viewport={'width': 1200, 'height': 800}); page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.add_init_script("window.__TAURI__ = {};"); page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("__potato.keys")
    assert P(page, "__potato.keys.isApp()") is True and KEYS(page, 'file.nextProject') == 'Ctrl+Tab' and KEYS(page, 'file.prevProject') == 'Ctrl+Shift+Tab' and KEYS(page, 'ai.censor') == 'Alt+W'
    assert not P(page, "__potato.keys.browserTakes('Ctrl+W')")
    keyDialog(page); bind(page, 'view.palette', ev={'key': 'w', 'code': 'KeyW', 'ctrlKey': True}); assert KEYS(page, 'view.palette') == 'Ctrl+W'
    page.keyboard.press('Escape'); P(page, "__potato.settings.set('keys', {})")
    P(page, "__potato.run('help.guide')"); page.wait_for_selector('.help-sec')
    assert '지금은 설치판이에요' in page.locator('.help').inner_text()
    page.keyboard.press('Escape'); page.wait_for_timeout(100); keyDialog(page); page.fill('.dlg input[aria-label="단축키 찾기"]', '다음 그림판'); page.wait_for_timeout(60)
    assert P(page, "[...document.querySelectorAll('.dlg [data-row=\"canvas.next\"] .key-btn')].map(b => b.textContent)") == ['PageDown', 'Ctrl + Tab', 'Ctrl + PageDown']   # 설치판은 그림판 넘기기의 다른 키도 보여요
    ctx.close()
    br.close()
    assert not errs, errs
print('keys2 ok')
