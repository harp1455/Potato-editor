# 보관함·작업 관리 시험 2: 숫자 차례로 넣기, 보관함의 키는 보관함 것만(레이어·컷·장면을 지우지 않음), 작업실에 맞는 두 번 누르기·우클릭,
# 고른 차례 번호와 자동 배치의 '어떤 그림을', 쓰는 그림 빼기(보관함에서만 / 쓰는 곳에서도), 백업, 저장 공간 정리, 다시 그리지 않기,
# 새 작업 창(이름·작업실·페이지 크기·끌어 놓기·빈 작업 다시 쓰기), 작업 바꾸기(Ctrl+`·설치판 Ctrl+Tab, 최근 작업, 되돌리기 이어짐), 작업 목록(미리보기·이름 바꾸기·복제·저장 공간),
# 백업 메뉴·사본/덮어쓰기·ZIP64, ZIP·8.x 작업 파일 끌어 놓기, 자리 접기·그림만 크게,
# 일괄 처리(NAI 숨은 정보 지우기·남기기, 폭 맞추기·이름 규칙·보관함 새 폴더, 멈추기·처리한 것만 저장, 자동 흰칠 확인 창, 내 방법)  (python3 -I tests/shell2.py)
import base64, io, json, os, struct, sys, tempfile, zipfile, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
D = tempfile.mkdtemp()


def png(path, w, h, rgb, clear=False):   # clear = 왼쪽 절반이 투명한 그림
    rows = b''.join(b'\x00' + b''.join(bytes((*rgb, 0 if clear and x < w // 2 else 255)) for x in range(w)) for y in range(h))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))
    return path


def nai(path, w, h, rgb):   # NAI 그림 흉내: 글자 칸(프롬프트) + 투명도 254/255 무늬(숨은 정보)
    rows = b''.join(b'\x00' + b''.join(bytes((*rgb, 254 if (x + y) % 2 else 255)) for x in range(w)) for y in range(h))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'tEXt', b'Comment\x00{"prompt":"secret"}') + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))
    return path


picks = [png(os.path.join(D, 'pick', n + '.png'), 40 + i * 4, 60, (30 + i * 40, 120, 90), clear=(n == '3')) for i, n in enumerate(['10', '2', '1', '11', '3'])]
for ep in ('ep1', 'ep10', 'ep2'):
    for n in ('p10', 'p2', 'p1'): png(os.path.join(D, 'tree', ep, n + '.png'), 30, 40, (90, 90, 200))
P = lambda page, js: page.evaluate(js)
def choose(page, js):   # 파일 고르기 창: 느린 PC에서 앞 일이 끝나기 전에 부르면 창이 안 뜰 때가 있어 한 번 더 불러요
    for i in range(2):
        try:
            with page.expect_file_chooser(timeout=15000) as fc: P(page, js)
            return fc.value
        except Exception:
            if i: raise
            page.wait_for_timeout(500)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
names = lambda page: P(page, "__potato.state.project.media.filter(m => !m.hidden).map(m => m.name)")
mid = lambda page, n: P(page, "__potato.state.project.media.find(m => m.name === '%s').id" % n)
ELS = "__potato.state.project.pages[0].els"
SC = "__potato.state.project.sequences[0].scenes"
M = lambda n: '.media >> text="%s"' % n   # 이름이 꼭 같은 썸네일
BLOBS = "(async () => (await __potato.store.idb.keys('blobs')).filter(k => /^(t:)?m/.test(k)))()"

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True)
    page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=나중에 하기'); page.wait_for_function("window.__potato && __potato.store && __potato.picked")

    # 1) 넣는 차례: 고른 차례(10, 2, 1, 11, 3)가 아니라 이름의 숫자 차례. 폴더째 넣기도 폴더·파일 모두 숫자 차례
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(picks); page.wait_for_function("__potato.state.project.media.length === 5")
    assert names(page) == ['1.png', '2.png', '3.png', '10.png', '11.png'], names(page)
    with page.expect_file_chooser() as fc: page.click('[aria-label="폴더째 넣기"]')
    fc.value.set_files(os.path.join(D, 'tree')); page.wait_for_function("__potato.state.project.media.length === 14")
    pr = P(page, "__potato.state.project"); fn = {f['id']: f['name'] for f in pr['folders']}
    got = [(fn[m['folder']], m['name']) for m in pr['media'][5:]]
    assert got == [(e, p) for e in ('ep1', 'ep2', 'ep10') for p in ('p1.png', 'p2.png', 'p10.png')], got
    # 보관함 차례 바꾸기: 큰 그림부터 → 넣은 차례로 돌아오기 (되돌리기 한 칸씩)
    P(page, "__potato.run('bin.sortSize')"); assert names(page)[:3] == ['3.png', '11.png', '1.png'], names(page)   # 가로가 넓은 차례
    P(page, "__potato.run('bin.sortTime')"); assert names(page)[:5] == ['1.png', '2.png', '3.png', '10.png', '11.png'], names(page)
    page.click('.fold >> text=tree'); page.wait_for_timeout(100)   # 폴더는 접어 두고 아래 시험을 해요

    # 2) '투명' 표시는 쉬는 틈에 붙어요
    page.wait_for_function("document.querySelectorAll('.media-tag.alpha').length === 1")
    assert page.locator('.media:has-text("3.png") .media-tag.alpha').count() == 1

    # 3) 이미지 작업실: 레이어를 고른 채 보관함 그림을 누르고 Delete → 보관함 그림만 빠지고 레이어는 그대로 (기록도 '그림 빼기' 하나)
    page.dblclick(M('2.png')); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.project.sel")
    assert page.locator('.media:has-text("2.png") .media-tag.used').count() == 1   # 사용 중 표시
    h0 = P(page, "__potato.store.history.items.length")
    page.click(M('10.png')); page.keyboard.press('Delete'); page.wait_for_timeout(300)
    assert '10.png' not in names(page) and P(page, "__potato.state.project.canvases[0].layers.length") == 1
    assert [x['label'] for x in P(page, "__potato.store.history.items")[h0:]] == ['그림 빼기']
    # 뺀 뒤에는 다음 그림이 골라지고 초점이 보관함에 남아요 → Delete를 또 눌러도 레이어는 안전
    assert P(page, "document.activeElement.closest('.bin-tree') !== null")
    page.keyboard.press('Delete'); page.wait_for_timeout(200)
    assert P(page, "__potato.state.project.canvases[0].layers.length") == 1
    if page.locator('.dlg').count(): page.click('.dlg-foot >> text=취소')
    for _ in range(3):
        if len(names(page)) < 14: page.keyboard.press('Control+z'); page.wait_for_timeout(100)
    assert len(names(page)) == 14, names(page)

    # 4) 쓰는 그림을 빼면 물어봐요: 보관함에서만 빼기 → 레이어는 그대로 보이고 백업에도 들어가요
    page.click(M('2.png')); page.keyboard.press('Delete'); page.wait_for_selector('.dlg >> text=그림판 레이어 1개')
    shot(page, '300-remove-ask')
    page.click('.dlg-foot >> text=보관함에서만 빼기'); page.wait_for_timeout(200)
    m2 = mid(page, '2.png')
    assert '2.png' not in names(page) and P(page, "__potato.state.project.media.find(m => m.id === '%s').hidden" % m2) is True and P(page, "__potato.state.project.canvases[0].layers.length") == 1
    assert P(page, "__potato.store.blobKeys(__potato.state.project).includes('%s')" % m2)
    page.keyboard.press('Control+Shift+o'); page.wait_for_selector('.dlg >> text=이 작업 백업')
    with page.expect_download() as dl: page.click('.dlg >> text=이 작업 백업')
    z = zipfile.ZipFile(dl.value.path()); assert 'blobs/' + m2 in z.namelist(), z.namelist()
    page.keyboard.press('Escape'); page.wait_for_timeout(100)
    page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert '2.png' in names(page)

    # 5) 고른 차례 번호: Ctrl로 3 → 1 → 11을 누르면 썸네일에 1, 2, 3. 고르기만 바뀌면 썸네일을 새로 만들지 않아요
    page.click(M('3.png')); P(page, "document.querySelector('.media[data-id=\"%s\"]').__mark = 1" % mid(page, '1.png'))
    page.click(M('1.png'), modifiers=['Control']); page.click(M('11.png'), modifiers=['Control'])
    order = {n: page.locator('.media[data-id="%s"] .media-order' % mid(page, n)).inner_text() for n in ('3.png', '1.png', '11.png')}
    assert order == {'3.png': '1', '1.png': '2', '11.png': '3'}, order
    assert '고른 3장' in page.locator('.bin-foot').inner_text()
    assert P(page, "document.querySelector('.media[data-id=\"%s\"]').__mark === 1" % mid(page, '1.png'))   # 같은 단추 그대로
    P(page, "__potato.emit()"); page.wait_for_timeout(50)
    assert P(page, "document.querySelector('.media[data-id=\"%s\"]').__mark === 1" % mid(page, '1.png'))   # 보관함과 상관없는 변화에도 그대로
    shot(page, '301-order')
    page.keyboard.press('Escape'); page.wait_for_timeout(50); assert P(page, "__potato.picked.size") == 0   # 보관함 안의 Esc = 고르기 풀기

    # 6) 보관함 안의 키: 화살표로 옮겨 다니며 고르고, Ctrl+A 모두, F2 이름 바꾸기
    page.click(M('1.png')); page.keyboard.press('ArrowRight'); page.wait_for_timeout(50)
    assert P(page, "[...__potato.picked]") == [mid(page, '2.png')] and P(page, "document.activeElement.dataset.id") == mid(page, '2.png')
    page.keyboard.press('Shift+ArrowRight'); page.wait_for_timeout(50); assert P(page, "__potato.picked.size") == 2
    page.keyboard.press('Control+a'); page.wait_for_timeout(50); assert P(page, "__potato.picked.size") == 14
    page.click(M('11.png')); page.keyboard.press('F2'); page.wait_for_selector('.dlg input'); page.keyboard.type('열한째'); page.keyboard.press('Enter'); page.wait_for_timeout(100)
    assert '열한째.png' in names(page), names(page)

    # 7) 컷 작업실: 컷을 고른 채 보관함 그림에서 Delete·화살표 → 컷은 그대로, 보관함 그림만 빠져요
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=위아래 2컷'); page.wait_for_timeout(200)
    P(page, "__potato.cut.pick(%s[0].id)" % ELS); x0 = P(page, ELS + "[0].x")
    page.click(M('1.png')); page.keyboard.press('ArrowRight'); page.keyboard.press('ArrowLeft')   # 2.png로 갔다가 1.png로
    page.keyboard.press('Delete'); page.wait_for_timeout(200)
    assert P(page, ELS + ".length") == 2 and P(page, ELS + "[0].x") == x0 and '1.png' not in names(page), (P(page, ELS + '.length'), P(page, ELS + '[0].x'), x0, names(page), P(page, 'document.activeElement.outerHTML.slice(0, 200)'))
    page.keyboard.press('Control+z'); page.wait_for_timeout(100)
    assert '두 번 누르면 컷으로' in page.locator('.bin-foot').inner_text()
    # 두 번 누르면 고른 컷에 담기, 우클릭 메뉴는 컷 작업실 것
    P(page, "__potato.cut.pick(%s[0].id)" % ELS)
    page.dblclick(M('3.png')); page.wait_for_timeout(200)
    assert P(page, ELS + "[0].mediaId") == mid(page, '3.png') and P(page, "__potato.state.project.canvases.length") == 1
    page.click(M('열한째.png'), button='right'); menu = page.locator('.menu').inner_text()
    assert '고른 컷에 담기' in menu and '스티커로 넣기' in menu and '레이어로 올리기' not in menu, menu
    page.keyboard.press('Escape'); assert page.locator('.menu').count() == 0 and P(page, "__potato.picked.size") == 1   # 메뉴만 닫히고 고른 것은 그대로
    # 세로로 자동 배치: 한 장만 눌러 둔 것은 기본이 '보관함 전체', 2장 넘게 고르면 고른 차례
    page.click(M('3.png')); P(page, "__potato.run('cut.stack')"); page.wait_for_selector('.dlg >> text=보관함 전체')
    assert P(page, "document.querySelector('.dlg input[name=binSrc]:checked').value") == 'all'
    page.click('.dlg-foot >> text=취소')
    page.click(M('열한째.png'), modifiers=['Control']); P(page, "__potato.run('cut.stack')"); page.wait_for_selector('.dlg >> text=고른 2장')
    assert P(page, "document.querySelector('.dlg input[name=binSrc]:checked').value") == 'picked'
    n0 = P(page, ELS + ".length"); page.click('.dlg-foot >> text=배치하기'); page.wait_for_timeout(200)
    assert [e['mediaId'] for e in P(page, ELS)[-2:]] == [mid(page, '3.png'), mid(page, '열한째.png')]   # 그림 없는 빈 컷은 지우고 쌓아서 새 컷은 맨 끝 둘이에요
    ns = P(page, ELS + ".length"); assert ns == n0 - 1 + 2   # 3.png를 담은 컷 + 새 컷 둘 (아래쪽 빈 컷은 지웠어요)
    # 쓰는 곳에서도 지우기: 컷은 빈 컷으로 남아요
    page.click(M('3.png')); page.keyboard.press('Delete'); page.wait_for_selector('.dlg >> text=컷')
    page.click('.dlg-foot >> text=쓰는 곳에서도 지우기'); page.wait_for_timeout(200)
    assert P(page, ELS + "[0].mediaId") is None and P(page, ELS + ".length") == ns and '3.png' not in names(page)
    page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert P(page, ELS + "[0].mediaId") == mid(page, '3.png')
    # 설정: 한 번 누르면 바로 놓기 (8.x처럼)
    P(page, "__potato.settings.set('binClick', 'place')"); P(page, "__potato.cut.pick(null)"); n1 = P(page, ELS + ".length")
    page.click(M('1.png')); page.wait_for_timeout(200); assert P(page, ELS + ".length") == n1 + 1
    P(page, "__potato.settings.set('binClick', 'pick')"); page.wait_for_timeout(500)
    page.click(M('1.png')); page.wait_for_timeout(200); assert P(page, ELS + ".length") == n1 + 1

    # 8) 영상 작업실: 두 번 누르면 장면으로(보이지 않는 그림판을 만들지 않아요), 장면을 고른 채 Delete는 보관함 그림만
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room'); c0 = P(page, "__potato.state.project.canvases.length")
    page.dblclick(M('1.png')); page.wait_for_timeout(200); page.dblclick(M('2.png')); page.wait_for_timeout(200)
    assert len(P(page, SC)) == 2 and P(page, "__potato.state.project.canvases.length") == c0
    page.click(M('2.png'), button='right'); menu = page.locator('.menu').inner_text()
    assert '장면으로 넣기' in menu and '지금 장면 위에 얹기' in menu and '레이어로 올리기' not in menu, menu
    page.keyboard.press('Escape')
    page.click('.vid-scene >> nth=0'); page.click(M('10.png'))
    m_before = len(names(page)); page.keyboard.press('Delete'); page.wait_for_timeout(200)
    assert len(P(page, SC)) == 2 and len(names(page)) == m_before - 1
    # 탐색기의 PNG와 소리 파일을 장면 줄에 놓으면 그림은 보관함과 장면으로, 소리는 소리 줄로
    P(page, """(async () => {
      const c = document.createElement('canvas'); c.width = 30; c.height = 20; c.getContext('2d').fillRect(0, 0, 30, 20);
      const pngB = await new Promise(r => c.toBlob(r, 'image/png')), n = 800, wav = new DataView(new ArrayBuffer(44 + n * 2)), s = (o, t) => [...t].forEach((ch, i) => wav.setUint8(o + i, ch.charCodeAt(0)));
      s(0, 'RIFF'); wav.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, 8000, true); wav.setUint32(28, 16000, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); s(36, 'data'); wav.setUint32(40, n * 2, true);
      const dt = new DataTransfer(); dt.items.add(new File([pngB], '놓은 그림.png', { type: 'image/png' })); dt.items.add(new File([wav.buffer], '소리.wav', { type: 'audio/wav' }));
      document.querySelector('.vid-strip').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()""")
    page.wait_for_function("%s.length === 3 && (__potato.state.project.sequences[0].audios || []).length === 1" % SC)
    assert '놓은 그림.png' in names(page)
    shot(page, '302-video')

    # 9) 저장 공간 정리: 뺀 그림의 파일은 되돌리기가 남아 있는 동안 그대로, 다시 켠 뒤에는 지워져요. 쓰는 그림(보관함에서만 뺀 것)은 남아요
    page.keyboard.press('Alt+1')
    gone = mid(page, '열한째.png')
    page.click(M('열한째.png')); page.keyboard.press('Delete'); page.wait_for_timeout(200)
    if page.locator('.dlg').count(): page.click('.dlg-foot >> text=쓰는 곳에서도 지우기'); page.wait_for_timeout(200)
    assert gone in P(page, BLOBS); P(page, "__potato.store.gcBlobs([], 0)"); assert gone in P(page, BLOBS)   # 되돌리기로 살릴 수 있게
    # 다른 탭이 열려 있으면 그 탭의 되돌리기 기록도 지켜 줘요
    other = ctx.new_page(); other.goto(PAGE); other.wait_for_function("window.__potato && __potato.store && __potato.state.project.media.length > 0")
    P(other, "__potato.store.gcBlobs([], 0)"); assert gone in P(other, BLOBS)
    other.close()
    page.wait_for_function("__potato.state.saved"); page.reload(); page.wait_for_function("window.__potato && __potato.store && __potato.state.project.media.length > 0")
    r = P(page, "__potato.store.gcBlobs([], 0)"); left = P(page, BLOBS)
    assert gone not in left and 't:' + gone not in left and r['n'] >= 2, (r, gone)
    assert m2 in left   # 그림판에서 쓰는 그림은 그대로
    # 작업 지우기: 그 작업의 그림 파일도 모두 지워요
    pid = P(page, "__potato.state.project.id"); mine = set(P(page, "__potato.store.blobKeys(__potato.state.project)"))
    P(page, "__potato.run('file.new')"); page.click('.dlg-foot >> text=만들기'); page.wait_for_function("__potato.state.project.id !== '%s'" % pid)
    P(page, "__potato.store.deleteProject('%s')" % pid)
    assert not (mine & set(P(page, BLOBS))), mine & set(P(page, BLOBS))
    assert not errs, errs

    # ===== 작업 관리 (새 브라우저 저장 공간에서) =====
    ctx2 = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True)
    page = ctx2.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=나중에 하기'); page.wait_for_function("window.__potato && __potato.store && __potato.files")
    HL = "__potato.store.history.items.map(x => x.label)"
    b64 = lambda p: base64.b64encode(open(p, 'rb').read()).decode()
    DROP = """(async ([sel, files, shift]) => { const dt = new DataTransfer(); for (const [name, b, type] of files) { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); dt.items.add(new File([u], name, { type })); }
      const el = document.querySelector(sel), r = el.getBoundingClientRect(); el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, shiftKey: !!shift, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })); })"""
    drop = lambda sel, files: page.evaluate(DROP, [sel, files, False])
    pa, pb_, pc = [png(os.path.join(D, 'new', n), 60, 40 + i * 10, (200, 60 + i * 50, 60)) for i, n in enumerate(['a2.png', 'a10.png', 'a1.png'])]

    # 10) 새 작업 창: 켤 때의 빈 작업은 새로 만들지 않고 그 자리를 써요. 이름·작업실·페이지 크기를 한 번에
    id0 = P(page, "__potato.state.project.id")
    page.keyboard.press('Control+Alt+n'); page.wait_for_selector('.dlg >> text=시작할 작업실')
    assert '비어 있어서' in page.locator('.dlg').inner_text()
    page.click('.dlg >> text=컷 (만화·웹툰)'); page.click('.np-size >> text=만화 페이지'); shot(page, '310-new')
    page.fill('.dlg input[aria-label="작업 이름"]', '시험 웹툰'); page.keyboard.press('Enter'); page.wait_for_function("__potato.state.project.name === '시험 웹툰'")
    A = P(page, "__potato.state.project")
    assert A['id'] == id0 and [(g['w'], g['h'], len(g['els'])) for g in A['pages']] == [(1000, 1414, 0)] and A['activePage'] == A['pages'][0]['id'], A
    page.wait_for_function("__potato.settings.get('room') === 'cut'"); assert P(page, HL) == ['새 작업']
    # 직접 정하기: 다음에 열면 그 크기를 기억해요
    page.keyboard.press('Control+Alt+n'); page.wait_for_selector('.np-size.on >> text=만화 페이지')
    page.click('.np-size >> text=직접 정하기'); page.fill('.np-custom input[aria-label="가로"]', '640'); page.fill('.np-custom input[aria-label="세로"]', '960')
    page.fill('.dlg input[aria-label="작업 이름"]', '시험 웹툰'); page.click('.dlg-foot >> text=만들기'); page.wait_for_timeout(300)
    assert P(page, "__potato.state.project.id") == id0 and [(g['w'], g['h']) for g in P(page, "__potato.state.project.pages")] == [(640, 960)]   # 아직 비어 있어서 또 그 자리
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([pa, pb_]); page.wait_for_function("__potato.state.project.media.length === 2")
    P(page, "__potato.run('cut.stack')"); page.wait_for_selector('.dlg >> text=배치하기'); page.click('.dlg-foot >> text=배치하기'); page.wait_for_function("__potato.state.project.pages[0].els.length === 2")
    hA = P(page, HL); assert hA == ['새 작업', '그림 2장 넣기', '세로로 자동 배치'], hA
    # 이번엔 그림이 있으니 새로 만들어요. 창에 그림을 끌어 놓으면 바로 시작 (이미지 작업실은 첫 그림을 열어요)
    page.keyboard.press('Control+Alt+n'); page.wait_for_selector('.dlg >> text=시작할 작업실')
    assert '비어 있어서' not in page.locator('.dlg').inner_text() and page.locator('.dlg input[aria-label="작업 이름"]').input_value() == '새 작업'
    page.click('.dlg >> text=이미지'); page.fill('.dlg input[aria-label="작업 이름"]', '시험 그림')
    drop('.dlg', [['a10.png', b64(pb_), 'image/png'], ['a1.png', b64(pc), 'image/png']])
    page.wait_for_function("__potato.state.project.name === '시험 그림' && __potato.state.project.canvases.length === 1")
    B = P(page, "__potato.state.project"); assert B['id'] != id0 and [m['name'] for m in B['media']] == ['a1.png', 'a10.png'] and B['canvases'][0]['layers'][0]['mediaId'] == B['media'][0]['id']
    assert P(page, "__potato.settings.get('room')") == 'image'
    hB = P(page, HL); assert hB == ['새 작업', '그림 2장 넣기', '새 그림판으로 열기'], hB

    # 11) 작업 바꾸기: Ctrl+`(HTML판, 설치판은 Ctrl+Tab)는 바로 전 작업으로, 그 작업에서 쓰던 작업실로. 되돌리기 기록이 이어져요
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % id0)
    assert P(page, HL) == hA and P(page, "__potato.store.history.at") == 2 and P(page, "__potato.settings.get('room')") == 'cut'
    page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert P(page, "__potato.state.project.pages[0].els.length") == 0
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(100); assert P(page, "__potato.state.project.pages[0].els.length") == 2
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % B['id'])
    assert P(page, HL) == hB and P(page, "__potato.settings.get('room')") == 'image'
    # 파일 메뉴와 이름 옆 단추의 최근 작업
    page.click('.mb-item >> text=파일'); menu = page.locator('.menu').inner_text(); assert '최근 작업' in menu and '시험 웹툰' in menu and '바로 전 작업으로' in menu, menu
    page.keyboard.press('Escape'); page.click('.proj-btn'); page.click('.menu >> text=시험 웹툰'); page.wait_for_function("__potato.state.project.id === '%s'" % id0)
    assert P(page, HL) == hA
    # 손대지 않은 빈 작업은 다른 작업으로 떠나면 남지 않아요 (같은 이름의 빈 작업이 쌓이지 않게)
    page.keyboard.press('Control+Alt+n'); page.wait_for_selector('.dlg >> text=시작할 작업실'); page.click('.dlg-foot >> text=만들기'); page.wait_for_timeout(300)
    blank = P(page, "__potato.state.project.id"); assert blank not in (id0, B['id'])
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % id0)
    assert [p['name'] for p in P(page, "__potato.store.listProjects()")] == ['시험 웹툰', '시험 그림'] or sorted(p['name'] for p in P(page, "__potato.store.listProjects()")) == ['시험 그림', '시험 웹툰']
    assert P(page, HL) == hA   # 빈 작업을 거쳐 와도 기록 그대로

    # 12) 작업 목록: 미리보기, 담긴 것, 이름 바꾸기, 복제(그림 파일은 함께), 저장 공간
    page.keyboard.press('Control+Shift+o'); page.wait_for_selector('.proj[data-proj="%s"] .proj-thumb img' % id0)
    row = page.locator('.proj[data-proj="%s"]' % id0).inner_text(); assert '그림 2장 · 페이지 1쪽' in row and '지금 작업' in row and '오늘' in row, row
    assert '그림 2장 · 그림판 1개' in page.locator('.proj[data-proj="%s"]' % B['id']).inner_text()
    page.wait_for_selector('.proj-use >> text=저장 공간'); shot(page, '311-projects')
    page.click('.proj[data-proj="%s"] >> text=이름 바꾸기' % B['id']); page.wait_for_selector('.dlg input[aria-label="작업 이름 바꾸기"]')
    page.fill('.dlg input[aria-label="작업 이름 바꾸기"]', '시험 그림 2'); page.keyboard.press('Enter')
    page.wait_for_selector('.proj[data-proj="%s"] >> text=시험 그림 2' % B['id']); assert P(page, "__potato.store.idb.get('projects', '%s').then(p => p.name)" % B['id']) == '시험 그림 2'
    page.click('.proj[data-proj="%s"] >> text=복제' % id0); page.wait_for_selector('.proj >> text=시험 웹툰 사본')
    cp = next(p for p in P(page, "__potato.store.listProjects()") if p['name'] == '시험 웹툰 사본')
    C = P(page, "__potato.store.idb.get('projects', '%s')" % cp['id']); assert [m['id'] for m in C['media']] == [m['id'] for m in P(page, "__potato.state.project.media")] and len(C['pages'][0]['els']) == 2
    page.keyboard.press('Escape')
    # 복제한 작업이 함께 쓰는 그림은 원래 작업에서 빼고 정리해도 파일이 남아요
    shared = P(page, "__potato.state.project.media[1].id")
    P(page, "__potato.state.project.pages[0].els.splice(1, 1); __potato.state.project.media[1].hidden = true; __potato.store.commit('시험')")
    P(page, "__potato.store.history.items.length = 0; __potato.store.history.items.push({ label: 'x', snap: JSON.parse(JSON.stringify(__potato.state.project)) }); __potato.store.history.at = 0")
    r = P(page, "__potato.tidy()"); assert r['n'] == 1 and shared in P(page, BLOBS), (r, shared)
    # 복제한 작업을 열면 그림이 그대로 보여요
    page.keyboard.press('Control+Shift+o'); page.click('.proj[data-proj="%s"] .proj-open' % cp['id']); page.wait_for_function("__potato.state.project.id === '%s'" % cp['id'])
    page.wait_for_function("__potato.state.bitmaps.size >= 2")

    # 13) 백업: 파일 메뉴·명령 찾기에 있어요. 같은 작업이 있으면 사본으로 / 덮어쓰기 / 건너뛰기
    P(page, "__potato.run('view.palette')"); page.fill('.pal-input', '백업'); pal = page.locator('.pal-list').inner_text()
    assert '이 작업 백업' in pal and '모든 작업 백업' in pal and '백업 들여오기' in pal, pal
    page.keyboard.press('Escape')
    with page.expect_download() as dl: P(page, "__potato.run('file.backup')")
    bz = os.path.join(D, 'backup1.zip'); dl.value.save_as(bz); assert len([n for n in zipfile.ZipFile(bz).namelist() if n.startswith('projects/')]) == 1
    P(page, "__potato.store.renameProject('%s', '고친 이름')" % cp['id']); page.wait_for_timeout(100)
    fv = choose(page, "__potato.run('file.restore')")
    fv.set_files(bz); page.wait_for_selector('.dlg >> text=이미 있어요'); shot(page, '312-restore-ask')
    page.click('.dlg-foot >> text=덮어쓰기'); page.wait_for_function("__potato.state.project.name === '시험 웹툰 사본'")   # 지금 작업을 덮어써서 다시 읽어요
    n0 = len(P(page, "__potato.store.listProjects()"))
    fv = choose(page, "__potato.run('file.restore')")
    fv.set_files(bz); page.click('.dlg-foot >> text=사본으로'); page.wait_for_function("__potato.state.project.name.startsWith('시험 웹툰 사본 (백업')")
    assert len(P(page, "__potato.store.listProjects()")) == n0 + 1 and P(page, "__potato.state.project.id") != cp['id']
    fv = choose(page, "__potato.run('file.restore')")
    fv.set_files(bz); page.click('.dlg-foot >> text=건너뛰기'); page.wait_for_selector('.toast >> text=이미 있는 1개는 그대로')
    # ZIP64 (4GB가 넘는 백업)도 묶고 풀어요: 시험에서는 늘 ZIP64로 만들어 다른 프로그램(파이썬)과 우리 쪽 모두에서 읽어 봐요
    z64 = P(page, """(async () => { const F = __potato.files, z = await F.makeZip([{ name: 'a/첫째.txt', blob: new Blob(['감자']) }, { name: 'b.bin', blob: new Blob([new Uint8Array(70000).map((_, i) => i % 251)]) }], null, true);
      const L = await F.zipList(z), t = await (await L[0].blob()).text(), b = new Uint8Array(await (await L[1].blob()).arrayBuffer()), u = new Uint8Array(await z.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
      return { names: L.map(e => e.name), t, ok: b.length === 70000 && b[69999] === 69999 % 251, b64: btoa(s) }; })()""")
    assert z64['names'] == ['a/첫째.txt', 'b.bin'] and z64['t'] == '감자' and z64['ok'], z64['names']
    zz = zipfile.ZipFile(io.BytesIO(base64.b64decode(z64['b64']))); assert zz.read('a/첫째.txt').decode() == '감자' and len(zz.read('b.bin')) == 70000 and zz.infolist()[1].header_offset > 0
    # 설치판(Tauri)은 큰 파일을 16MB씩 이어 붙여 써요 (몇 GB 백업도 메모리에 다 올리지 않게). 가짜 설치판으로 확인
    tw = P(page, """(async () => { const got = []; let size = 0;
      window.__TAURI__ = { dialog: { save: async () => 'C:/백업.zip' }, fs: { writeFile: async (p, d, o) => { got.push(!!(o && o.append)); size = (o && o.append ? size : 0) + d.length; }, stat: async () => ({ size }) } };
      try { return { ok: await __potato.files.download(new Blob([new Uint8Array(70 << 20)]), '백업.zip'), got, size }; } finally { delete window.__TAURI__; } })()""")
    assert tw['ok'] and tw['size'] == 70 << 20 and tw['got'] == [False, True, True, True, True], tw
    # 들여온 그림 파일은 내용을 보고 종류(MIME)를 맞춰요
    assert P(page, "__potato.store.idb.get('blobs', __potato.state.project.media[0].id).then(b => b.type)") == 'image/png'

    # 14) ZIP·작업 파일 끌어 놓기: NovelAI ZIP은 'ZIP 이름' 폴더로 (하위 폴더 그대로, 맥 찌꺼기는 빼고), 보관함 폴더에 놓으면 그 폴더 안으로
    nz = os.path.join(D, 'nai_batch.zip')
    with zipfile.ZipFile(nz, 'w') as z:
        z.write(pb_, 'sub/p10.png', compress_type=zipfile.ZIP_DEFLATED); z.write(pa, 'p2.png'); z.write(pc, '__MACOSX/._p2.png'); z.writestr('readme.txt', 'x')
    page.keyboard.press('Alt+1'); m0 = len(P(page, "__potato.state.project.media")); c0 = len(P(page, "__potato.state.project.canvases"))
    drop('.viewport-wrap', [['nai_batch.zip', b64(nz), 'application/zip']]); page.wait_for_function("__potato.state.project.media.length === %d" % (m0 + 2))
    pr = P(page, "__potato.state.project"); fn = {f['id']: f for f in pr['folders']}
    fp = lambda fid: (fp(fn[fid]['parent']) + '/' if fn[fid]['parent'] else '') + fn[fid]['name']
    assert [(fp(m['folder']), m['name']) for m in pr['media'][m0:]] == [('nai_batch', 'p2.png'), ('nai_batch/sub', 'p10.png')] and len(pr['canvases']) == c0
    assert page.locator('.toast.err').count() == 0
    page.click('.fold >> text=nai_batch'); page.wait_for_timeout(100)   # 접어 둬요
    drop('.fold[data-fold="%s"]' % next(f['id'] for f in pr['folders'] if f['name'] == 'nai_batch'), [['둘째.zip', b64(nz), 'application/zip']])
    page.wait_for_function("__potato.state.project.media.length === %d" % (m0 + 4))
    pr = P(page, "__potato.state.project"); fn = {f['id']: f for f in pr['folders']}; assert fp(pr['media'][-1]['folder']) == 'nai_batch/둘째/sub', fp(pr['media'][-1]['folder'])
    # 보관함의 '그림 넣기'로 ZIP을 골라도 돼요
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(nz); page.wait_for_function("__potato.state.project.media.length === %d" % (m0 + 6))
    # 받는 곳이 없는 오른쪽 패널에 그림을 놓아도 보관함으로 (브라우저가 그 파일을 열어 편집기를 떠나지 않아요)
    drop('.zone.right .zone-body', [['옆에 놓음.png', b64(pa), 'image/png']]); page.wait_for_function("__potato.state.project.media.some(m => m.name === '옆에 놓음.png')")
    assert page.url.endswith('index.html')
    # 8.x 작업 파일을 컷 작업실에 놓으면: 지금 작업에 그림이 있으니 물어보고 새 작업으로 (이름은 8.x 작품 이름)
    old = {'app': 'potato-editor', 'v': 3, 'doc': {'name': '옛 작품', 'mode': 'cut', 'cur': 0, 'folders': [], 'pages': [{'id': 'p1', 'name': '페이지 1', 'w': 800, 'h': 1200, 'bg': '#ffffff', 'els': [{'id': 'a', 'type': 'panel', 'x': 40, 'y': 40, 'w': 720, 'h': 500, 'img': 'i1'}, {'id': 'b', 'type': 'shape', 'kind': 'line', 'x': 100, 'y': 600, 'w': 300, 'h': 20, 'stroke': '#ff0000', 'sw': 6}]}]},
           'imageOrder': ['i1'], 'images': [{'id': 'i1', 'name': '옛그림.png', 'src': 'data:image/png;base64,' + b64(pa), 'w': 60, 'h': 40}], 'fonts': []}
    j8 = os.path.join(D, '파일이름.json'); open(j8, 'w', encoding='utf-8').write(json.dumps(old, ensure_ascii=False))
    page.keyboard.press('Alt+2'); here = P(page, "__potato.state.project.id")
    drop('.viewport-wrap', [['파일이름.json', b64(j8), 'application/json']]); page.wait_for_selector('.dlg >> text=새 작업으로 열기'); shot(page, '313-ask8')
    page.click('.dlg-foot >> text=새 작업으로 열기'); page.wait_for_function("__potato.state.project.id !== '%s' && __potato.state.project.media.length === 1" % here)
    assert P(page, "__potato.state.project.name") == '옛 작품' and len(P(page, "__potato.state.project.pages")) == 1 and P(page, HL) == ['새 작업', '8.x 작업 가져오기 (옛 작품)']
    ln = P(page, "__potato.state.project.pages[0].els.find(e => e.type === 'draw')"); assert ln and ln['color'] == '#ff0000' and ln['size'] == 6 and len(ln['strokes']) == 1, ln   # 8.x의 선 → 펜 한 획
    id8a = P(page, "__potato.state.project.id")
    # 여러 파일을 고르면 하나씩 새 작업으로. 지금 작업이 비어 있으면 첫째는 그 자리에
    j9 = os.path.join(D, '둘째.json'); old['doc']['name'] = '둘째 작품'; open(j9, 'w', encoding='utf-8').write(json.dumps(old, ensure_ascii=False))
    n1 = len(P(page, "__potato.store.listProjects()"))
    fv = choose(page, "__potato.run('file.import8')")
    fv.set_files([j8, j9]); page.click('.dlg-foot >> text=하나씩 새 작업으로'); page.wait_for_function("__potato.state.project.name === '둘째 작품' && __potato.state.project.media.length === 1")
    assert len(P(page, "__potato.store.listProjects()")) == n1 + 2
    # 8.x 파일이 아닌 .json은 새 작업을 만들지 않고 알려 줘요
    n2 = len(P(page, "__potato.store.listProjects()")); bad = os.path.join(D, '설정.json'); open(bad, 'w').write('{"a": 1}')
    fv = choose(page, "__potato.run('file.import8')")
    fv.set_files(bad); page.click('.dlg-foot >> text=새 작업으로 열기'); page.wait_for_selector('.toast.err >> text=8.x의 작업 파일이 아니에요')
    assert len(P(page, "__potato.store.listProjects()")) == n2 and P(page, "__potato.state.project.name") == '둘째 작품'
    # 백업 ZIP을 창에 놓으면 들여오기
    drop('.viewport-wrap', [['backup1.zip', b64(bz), 'application/zip']]); page.wait_for_selector('.dlg >> text=이미 있어요'); page.click('.dlg-foot >> text=취소')
    # Ctrl+`(설치판은 Ctrl+Tab)를 떼었다 빨리 두 번 → 제자리. Ctrl을 누른 채 ` 두 번 → 세 번째 최근 작업, 거쳐 간 작업은 최근 차례를 바꾸지 않아요 (윈도우의 Alt+Tab처럼)
    id9 = P(page, "__potato.state.project.id"); id8b = next(p['id'] for p in P(page, "__potato.store.listProjects()") if p['name'] == '옛 작품' and p['id'] != id8a)
    page.keyboard.press('Control+Backquote'); page.keyboard.press('Control+Backquote'); page.wait_for_timeout(1500); assert P(page, "__potato.state.project.id") == id9
    page.keyboard.down('Control'); page.keyboard.press('Backquote'); page.keyboard.press('Backquote'); page.keyboard.up('Control')
    page.wait_for_function("__potato.state.project.id === '%s'" % id8a); page.wait_for_timeout(500)
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % id9)

    # 15) 자리 접기: 그림만 크게(Ctrl+\) → 가장자리의 패널 이름으로 잠깐 펼쳐 보기 → 다시 Ctrl+\로 처음 모양. 작업실마다 따로 기억
    page.keyboard.press('Alt+1'); page.wait_for_timeout(200); w0 = P(page, "document.querySelector('.viewport-wrap').clientWidth")
    page.keyboard.press('Control+\\'); page.wait_for_timeout(200); shot(page, '314-focus')
    assert P(page, "[...document.querySelectorAll('.zone.folded')].map(z => z.dataset.zone).sort()") == ['left', 'right'] and P(page, "document.querySelector('.viewport-wrap').clientWidth") > w0 + 400
    page.click('.zone.right .fold-tab >> text=기록'); page.wait_for_timeout(150)
    assert P(page, "[...document.querySelectorAll('.zone.folded')].map(z => z.dataset.zone)") == ['left'] and page.locator('.zone.right .zone-tab.on').inner_text() == '기록'
    page.click('.mb-item >> text=보기'); assert page.locator('.menu-item:has-text("패널 모두 숨기기") .menu-check').inner_text() == '✓'; page.keyboard.press('Escape')
    page.keyboard.press('Control+\\'); page.wait_for_timeout(150); assert P(page, "document.querySelectorAll('.zone.folded').length") == 0
    P(page, "__potato.run('view.foldLeft')"); page.wait_for_timeout(100); assert P(page, "document.querySelector('.zone.left').classList.contains('folded')")
    assert not P(page, "__potato.cmds().find(c => c.id === 'panel.media').checked()")   # 접힌 자리의 패널은 안 보이는 것으로
    page.keyboard.press('Alt+2'); page.wait_for_timeout(150); assert P(page, "document.querySelectorAll('.zone.folded').length") == 0   # 컷 작업실은 따로
    page.keyboard.press('Alt+1'); page.wait_for_timeout(150); assert P(page, "document.querySelector('.zone.left').classList.contains('folded')")
    P(page, "__potato.run('panel.media')"); page.wait_for_timeout(100); assert P(page, "document.querySelectorAll('.zone.folded').length") == 0 and page.locator('.zone.left .bin-tree').count() == 1   # 보관함 패널 켜기 = 펼치기
    page.dblclick('.split.v >> nth=1'); page.wait_for_timeout(100); assert P(page, "document.querySelector('.zone.right').classList.contains('folded')")   # 경계를 두 번 누르면 접기
    P(page, "__potato.run('view.status')"); page.wait_for_timeout(100); assert P(page, "getComputedStyle(document.querySelector('.status')).display") == 'none'
    page.wait_for_function("__potato.state.saved"); page.reload(); page.wait_for_function("window.__potato && __potato.store")
    assert P(page, "document.querySelector('.zone.right').classList.contains('folded')") and P(page, "getComputedStyle(document.querySelector('.status')).display") == 'none'
    P(page, "__potato.run('view.status')"); P(page, "__potato.run('view.foldRight')")
    assert not errs, errs

    # ===== 일괄 처리 (새 브라우저 저장 공간에서) =====
    ctx3 = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True)
    page = ctx3.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=나중에 하기'); page.wait_for_function("window.__potato && __potato.store && __potato.batch && __potato.image")
    P(page, "window.showDirectoryPicker = undefined")   # 저장은 ZIP 내려받기로
    toasts = lambda: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)")
    ALPHA = "(async d => { const bmp = await createImageBitmap(new Blob([new Uint8Array(d)])), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return [bmp.width, bmp.height, [...new Set(g.getImageData(0, 0, bmp.width, bmp.height).data.filter((v, i) => i % 4 === 3))].sort((a, b) => a - b)]; })"
    look = lambda data: P(page, ALPHA + "(%s)" % list(data))
    def run_zip(btn='.btn.primary >> text=처리해서 저장'):
        with page.expect_download() as dl: page.click(btn)
        z = zipfile.ZipFile(dl.value.path()); return z, z.namelist()
    nais = [nai(os.path.join(D, 'nai', 'ep1', 'n%d.png' % i), 120 + i * 10, 160, (200, 90 + i * 30, 80)) for i in (1, 2, 3)]
    with page.expect_file_chooser() as fc: page.click('[aria-label="폴더째 넣기"]')
    fc.value.set_files(os.path.join(D, 'nai')); page.wait_for_function("__potato.state.project.media.length === 3")
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-row'); shot(page, '400-batch')
    assert page.locator('.batch-row:has-text("파일 형식")').inner_text().find('지워져요') < 0   # '형식을 바꾸면 NAI 정보가 지워져요'라는 틀린 안내는 없어요

    # 16) NAI 숨은 정보: WebP로 바꿔도, 따라 하기로 다시 그려도 투명도에 숨은 정보(254)까지 지워요. '남기기'면 그대로, PNG면 글자 칸도
    page.select_option('select[data-k="fmt"]', 'image/webp'); z, zn = run_zip()
    assert zn == ['nai/ep1/n1.webp', 'nai/ep1/n2.webp', 'nai/ep1/n3.webp'], zn
    assert all(look(z.read(n))[2] == [255] for n in zn)
    page.select_option('select[data-k="meta"]', 'keep'); z, zn = run_zip(); assert look(z.read(zn[0]))[2] == [254, 255]
    page.select_option('select[data-k="fmt"]', 'image/png'); z, zn = run_zip(); d0 = z.read(zn[0]); assert b'secret' in d0 and look(d0)[2] == [254, 255]   # 손대지 않으면 파일 그대로
    page.dblclick('.media >> text="n1.png"'); page.wait_for_function("__potato.state.project.canvases.length === 1")   # 따라 하기: 그림판에서 흑백으로
    P(page, "(() => { __potato.state.project.canvases[0].adj = { sat: -100 }; __potato.store.commit('흑백'); return 1; })()")
    assert P(page, "__potato.settings.get('room')") == 'image'; page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-row')   # 일괄 처리에서 두 번 누르면 이미지 작업실에서 열려요
    page.click('label:has-text("지금 그림판에서 한 일 따라 하기")')
    z, zn = run_zip(); d0 = z.read(zn[0]); assert b'secret' in d0 and look(d0)[2] == [254, 255]   # 남기기: 다시 그린 PNG에 글자 칸을 옮겨 담아요
    page.select_option('select[data-k="meta"]', 'strip'); z, zn = run_zip(); d0 = z.read(zn[0]); assert b'secret' not in d0 and b'tEXt' not in d0 and look(d0)[2] == [255], look(d0)
    page.click('label:has-text("지금 그림판에서 한 일 따라 하기")')

    # 17) 폭 맞추기(작은 그림도 키우기) + 이름 규칙 {폴더}_{번호:03} + WebP 화질 → 보관함의 새 폴더에 원래 폴더 모양 그대로 (되돌리기 한 번에 빠져요)
    page.select_option('select[data-k="size"]', 'wide'); page.click('.batch-chips >> text=720'); page.click('label:has-text("더 작은 그림도 키워서 맞추기")')
    page.select_option('select[data-k="name"]', '{폴더}_{번호:03}'); page.select_option('select[data-k="fmt"]', 'image/webp')
    page.locator('input[data-k="q"]').fill('80'); page.locator('input[data-k="q"]').dispatch_event('change')
    assert P(page, "document.querySelector('.batch-flow').textContent") == '폭 720 → WebP 화질 80 → NAI 정보 지우기 → 이름 {폴더}_{번호:03} → 파일로'
    assert '예: ep1_001.webp' in page.locator('.batch-row:has-text("이름")').first.inner_text()
    page.select_option('select[data-k="out"]', 'bin'); m0 = P(page, "__potato.state.project.media.length")
    page.keyboard.press('Control+Enter'); page.wait_for_function("__potato.state.project.media.length === %d" % (m0 + 3))
    got = P(page, "__potato.state.project.media.slice(%d).map(m => [__potato.store.folderPath(m.folder), m.name, m.w, m.meta])" % m0)
    assert got == [['일괄 처리 결과/nai/ep1', 'ep1_00%d.webp' % i, 720, False] for i in (1, 2, 3)], got
    assert P(page, "__potato.store.history.items.at(-1).label") == '일괄 처리 결과 3장 넣기' and "보관함의 '일괄 처리 결과' 폴더에 3장을 넣었어요." in toasts()[-1]
    page.keyboard.press('Alt+1'); page.keyboard.press('Control+z'); page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-row')
    assert P(page, "__potato.state.project.media.length") == m0
    page.select_option('select[data-k="out"]', 'file')
    page.click('label:has-text("폴더 나누지 않고 한곳에 모으기")'); page.select_option('select[data-k="name"]', '*')
    page.fill('input[data-k="namePattern"]', '컷'); page.locator('input[data-k="namePattern"]').dispatch_event('change')
    z, zn = run_zip(); assert zn == ['컷.webp', '컷 (2).webp', '컷 (3).webp'], zn   # 한곳에 모으면 같은 이름 뒤에 (2)
    assert all(look(z.read(n))[0] == 720 for n in zn)

    # 18) 도는 동안 단추는 '멈추기'(두 번 돌지 않아요). 멈추면 처리한 것만 저장할지 물어요
    P(page, """(() => { const A = __potato.batch.AI; A.packs = async () => true; A.mask = async c => { await new Promise(r => setTimeout(r, 350)); const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; m.getContext('2d').fillRect(0, 0, c.width / 2, c.height); return m; }; return 1; })()""")
    page.click('label:has-text("배경 지우기")'); page.click('.btn.primary >> text=처리해서 저장'); page.wait_for_selector('.batch-go .btn.danger >> text=멈추기')
    P(page, "__potato.run('batch.run')"); page.wait_for_timeout(100)
    assert P(page, "__potato.ai.jobs.filter(j => j.state === 'run').length") == 1 and '만드는 중' in P(page, "document.querySelector('.batch-prog').textContent")
    page.wait_for_timeout(450); page.click('.batch-go .btn.danger'); page.wait_for_selector('.dlg >> text=일괄 처리를 멈췄어요')
    assert '3장 가운데 2장을 처리했어요' in page.locator('.dlg .dlg-text').inner_text(); shot(page, '401-stop')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=2장만 저장')
    assert len(zipfile.ZipFile(dl.value.path()).namelist()) == 2 and page.locator('.batch-go .btn.primary').count() == 1
    page.click('.btn.primary >> text=처리해서 저장'); page.wait_for_selector('.batch-go .btn.danger'); page.wait_for_timeout(450); P(page, "__potato.run('batch.stop')")
    page.wait_for_selector('.dlg >> text=일괄 처리를 멈췄어요'); page.click('.dlg-foot >> text=버리기'); page.wait_for_selector('.batch-go .btn.primary')
    page.click('label:has-text("배경 지우기")'); page.click('label:has-text("폴더 나누지 않고 한곳에 모으기")'); page.select_option('select[data-k="name"]', '')

    # 19) 자동 흰칠은 저장 전에 한 장씩 확인: 못 찾은 그림 표시, 붓으로 칠하기, 모두 지우기·Ctrl+Z, 저장하지 않기
    P(page, """(() => { __potato.batch.AI.cz = async c => { await new Promise(r => setTimeout(r, 60)); const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; const miss = c.width === 140;
      if (!miss) { const g = m.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(20, 20, 40, 40); } return { canvas: m, found: miss ? 0 : 1600 }; }; return 1; })()""")
    page.select_option('select[data-k="fmt"]', 'image/png'); page.select_option('select[data-k="size"]', '')
    page.click('label:has-text("자동 흰칠")'); assert page.locator('label:has-text("저장하기 전에 한 장씩 확인하기") input').is_checked()
    page.select_option('select[data-k="out"]', 'bin'); page.click('.btn.primary >> text=처리해서 보관함에 넣기')
    page.wait_for_selector('.czr-dlg'); IDLE = "(n => document.querySelector('.czr-info').textContent.startsWith(n + ' /') && !document.querySelector('.czr-info').textContent.includes('불러오는'))"
    page.wait_for_function(IDLE + "(1)"); shot(page, '402-review')
    assert P(page, "[...document.querySelectorAll('.czr-tag')].map(e => e.textContent)") == ['가림', '못 찾음', '가림']
    page.keyboard.press('ArrowRight'); page.wait_for_function(IDLE + "(2)")
    bb = page.locator('.czr-canvas').bounding_box(); page.mouse.move(bb['x'] + bb['width'] * .3, bb['y'] + bb['height'] * .5); page.mouse.down(); page.mouse.move(bb['x'] + bb['width'] * .7, bb['y'] + bb['height'] * .5, steps=5); page.mouse.up()
    page.keyboard.press('ArrowRight'); page.wait_for_function(IDLE + "(3)")
    page.click('.czr-bar >> text=모두 지우기'); page.keyboard.press('Control+z'); page.click('.czr-bar >> text=모두 지우기')
    page.click('.czr-item >> nth=0'); page.wait_for_function(IDLE + "(1)"); page.click('.czr-bar label:has-text("저장하지 않기")')
    assert P(page, "[...document.querySelectorAll('.czr-tag')].map(e => e.textContent)") == ['저장 안 함', '고침', '고침']
    m0 = P(page, "__potato.state.project.media.length"); page.click('.dlg-foot >> text=확인하고 저장'); page.wait_for_function("__potato.state.project.media.length === %d" % (m0 + 2))
    WHITE = "(async id => { const b = await __potato.store.mediaBlob(id), bmp = await createImageBitmap(b), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, bmp.width, bmp.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] === 765) n++; return n; })"
    w2, w3 = [P(page, WHITE + "('%s')" % i) for i in P(page, "__potato.state.project.media.slice(%d).map(m => m.id)" % m0)]
    assert w2 > 200 and w3 == 0, (w2, w3)   # 칠한 그림은 흰칠, 모두 지운 그림은 그대로
    assert '자동 흰칠은 1장에 들어갔어요' in toasts()[-1], toasts()
    # 찾는 중에 멈추면 찾은 것만 확인할지 물어요. 확인 창은 Esc로 닫기 전에 한 번 더 물어요
    P(page, """(() => { const f = __potato.batch.AI.cz; __potato.batch.AI.cz = async (c, j) => { if (c.width === 150) { for (let t = 0; t < 100 && !j.stop; t++) await new Promise(r => setTimeout(r, 50)); if (j.stop) throw new Error('stop'); } return f(c, j); }; return 1; })()""")
    page.select_option('select[data-k="from"]', label='폴더: nai')   # 결과 폴더는 빼고 처음 세 장만
    page.keyboard.press('Control+Enter'); page.wait_for_function("__potato.ai.jobs[0].state === 'run' && __potato.ai.jobs[0].text.startsWith('3 / 3')")
    page.click('.batch-go .btn.danger'); page.wait_for_selector('.dlg >> text=찾기를 멈췄어요'); assert '3장 가운데 2장을 찾았어요' in page.locator('.dlg .dlg-text').inner_text()
    page.click('.dlg-foot >> text=2장만 확인하기'); page.wait_for_selector('.czr-dlg'); page.wait_for_function(IDLE + "(1)"); assert page.locator('.czr-item').count() == 2
    page.keyboard.press('Escape'); page.click('.dlg-foot >> text=취소'); assert page.locator('.czr-dlg').count() == 1
    page.keyboard.press('Escape'); page.click('.dlg-foot .btn.danger'); page.wait_for_selector('.batch-go .btn.primary')
    assert page.locator('.czr-dlg').count() == 0 and '흰칠 확인을 그만뒀어요' in toasts()[-1] and P(page, "__potato.state.project.media.length") == m0 + 2
    page.click('label:has-text("자동 흰칠")'); page.select_option('select[data-k="out"]', 'file'); page.select_option('select[data-k="from"]', 'all')

    # 20) 내 방법: 따라 하기 그림판까지 담아 저장 → 그림판을 지워도, 정리를 해도 그대로 따라 해요. 바꾸면 '바꾼 설정', 다시 고르면 방법대로
    sid = P(page, """(async () => { const c = document.createElement('canvas'); c.width = 20; c.height = 20; c.getContext('2d').fillRect(0, 0, 20, 20);
      const b = await new Promise(r => c.toBlob(r, 'image/png')), m = await __potato.store.addMedia(new File([b], '그린 것.png', { type: 'image/png' }), null, { hidden: true });
      const cv = __potato.state.project.canvases[0]; cv.w = 100; cv.h = 80; cv.layers.push({ id: 'lz1', name: '그린 것', mediaId: m.id, x: 0, y: 0, scale: 1, rot: 0, opacity: 1, visible: true, locked: false }); __potato.store.commit('손보기'); return m.id; })()""")
    page.click('label:has-text("지금 그림판에서 한 일 따라 하기")'); assert '따라 하기 (보정·자르기 100×80·위 레이어 1개)' in P(page, "document.querySelector('.batch-flow').textContent")
    page.click('.batch-recipe >> text=저장…'); page.fill('.dlg input', '웹툰 올리기'); page.keyboard.press('Enter')
    page.wait_for_function("(__potato.settings.get('batchRecipes') || []).length === 1"); rc = P(page, "__potato.settings.get('batchRecipes')[0]")
    assert rc['opts']['src'] == 'snap' and len(rc['opts']['snap']['c']['layers']) == 2 and rc['opts']['snap']['c']['layers'][0]['mediaId'] == ''
    assert P(page, "document.querySelector('select[data-k=recipe]').selectedOptions[0].textContent") == '웹툰 올리기'
    P(page, "(() => { const p = __potato.state.project; p.canvases = []; p.activeCanvas = null; __potato.store.commit('그림판 지우기'); return 1; })()")
    P(page, "__potato.tidy()"); P(page, "__potato.store.gcBlobs(['%s', 't:%s'], 0)" % (sid, sid))
    assert P(page, "(async () => !!(await __potato.store.idb.get('blobs', '%s')))()" % sid)   # 방법이 쓰는 그림 파일은 남아요
    z, zn = run_zip('.btn.primary >> text=처리해서 저장'); assert all(struct.unpack('>II', z.read(n)[16:24]) == (100, 80) for n in zn), zn
    page.select_option('select[data-k="fmt"]', 'image/jpeg'); assert P(page, "document.querySelector('select[data-k=recipe]').selectedOptions[0].textContent") == "'웹툰 올리기'에서 바꾼 설정"
    page.select_option('select[data-k="recipe"]', rc['id']); assert P(page, "document.querySelector('select[data-k=fmt]').value") == 'image/png'
    page.click('.batch-row >> text=열어 보기'); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.settings.get('room') === 'image'")
    cv = P(page, "__potato.state.project.canvases[0]"); assert (cv['w'], cv['h'], len(cv['layers']), cv['adj']) == (100, 80, 2, {'sat': -100}), cv
    P(page, "__potato.run('batch.recipes')"); page.wait_for_selector('.rcp-row')
    page.click('.rcp-row button >> text="이름 바꾸기"'); page.fill('.dlg input', '웹툰 800'); page.keyboard.press('Enter'); page.wait_for_function("__potato.settings.get('batchRecipes')[0].name === '웹툰 800'")
    page.click('.rcp-row button >> text="지우기"'); page.click('.dlg-foot >> text="지우기"'); page.wait_for_function("__potato.settings.get('batchRecipes').length === 0")
    page.keyboard.press('Escape')

    # 21) 보관함 우클릭 '이 폴더 일괄 처리…' → 일괄 처리 작업실, 대상은 그 폴더
    page.click('.fold >> text=ep1', button='right'); page.click('.menu >> text=이 폴더 일괄 처리…'); page.wait_for_selector('.batch-row')
    fid = P(page, "__potato.state.project.folders.find(f => f.name === 'ep1').id")
    assert P(page, "document.querySelector('select[data-k=from]').value") == fid and '3장' in page.locator('.batch-go .btn.primary').inner_text()
    assert all(P(page, "!!__potato.cmds().find(c => c.id === '%s')" % c) for c in ('batch.run', 'batch.stop', 'batch.save', 'batch.recipes', 'batch.openSnap'))
    assert not errs, errs

    # ===== 검수 (새 브라우저 저장 공간에서) =====
    ctx4 = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True)
    page = ctx4.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=나중에 하기'); page.wait_for_function("window.__potato && __potato.store && __potato.files && __potato.cut && __potato.picked")
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(picks); page.wait_for_function("__potato.state.project.media.length === 5")

    # 22) 보관함에서 Shift·Ctrl·Alt와 함께 누른 Delete도 보관함 그림만 빼요 (컷·영상 작업실은 Shift+Delete도 지우기라서 컷·장면이 지워졌어요)
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.dblclick(M('1.png')); page.wait_for_timeout(150); page.dblclick(M('2.png')); page.wait_for_timeout(150)
    for k in ('Shift+Delete', 'Control+Delete', 'Alt+Backspace'):
        page.click('.vid-scene >> nth=0'); page.wait_for_timeout(500); page.click(M('11.png')); n0 = len(names(page))
        page.keyboard.press(k); page.wait_for_timeout(150)
        assert len(P(page, SC)) == 2 and len(names(page)) == n0 - 1, (k, len(P(page, SC)), names(page))
        page.keyboard.press('Control+z'); page.wait_for_timeout(150); assert '11.png' in names(page)
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=위아래 2컷'); page.wait_for_timeout(200)
    P(page, "__potato.cut.pick(%s[0].id)" % ELS); page.click(M('11.png'))
    page.keyboard.press('Shift+Delete'); page.wait_for_timeout(150)
    assert P(page, ELS + ".length") == 2 and '11.png' not in names(page)
    page.keyboard.press('Control+z'); page.wait_for_timeout(150)
    # 탐색기에서 컷 페이지에 끌어 놓은 그림도 이름의 숫자 차례로 컷이 돼요 (놓은 차례 10, 2, 1이 아니라 1, 2, 10)
    P(page, "__potato.cut.pick(null)"); e0 = P(page, ELS + ".length")
    page.evaluate("""(async () => { const dt = new DataTransfer(); for (const n of ['10.png', '2.png', '1.png']) { const c = document.createElement('canvas'); c.width = 20; c.height = 20; const b = await new Promise(r => c.toBlob(r, 'image/png')); dt.items.add(new File([b], '놓음' + n, { type: 'image/png' })); }
      const el = document.querySelector('.viewport-wrap'), r = el.getBoundingClientRect(); el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })); })()""")
    page.wait_for_function(ELS + ".length === %d" % (e0 + 3))
    assert [P(page, "__potato.state.project.media.find(m => m.id === '%s').name" % e['mediaId']) for e in P(page, ELS)[e0:]] == ['놓음1.png', '놓음2.png', '놓음10.png']
    # 그림 이름 바꾸기: 'ep1.25'처럼 점 뒤가 숫자여도 확장자를 지켜요
    page.click(M('1.png')); page.keyboard.press('F2'); page.wait_for_selector('.dlg input'); page.fill('.dlg input', 'ep1.25'); page.keyboard.press('Enter'); page.wait_for_timeout(100)
    assert 'ep1.25.png' in names(page), names(page)

    # 23) 한국어 윈도우에서 묶은 ZIP(CP949, UTF-8 표시 없음)도 폴더·파일 이름이 깨지지 않아요. 맥처럼 UTF-8인데 표시가 없는 것, 표시가 있는 것도 그대로
    def rawzip(entries, flag=0):
        out = b''; cd = b''
        for nb, data in entries:
            crc = zlib.crc32(data); off = len(out)
            out += struct.pack('<IHHHHHIIIHH', 0x04034b50, 20, flag, 0, 0, 0, crc, len(data), len(data), len(nb), 0) + nb + data
            cd += struct.pack('<IHHHHHHIIIHHHHHII', 0x02014b50, 20, 20, flag, 0, 0, 0, crc, len(data), len(data), len(nb), 0, 0, 0, 0, 0, off) + nb
        return out + cd + struct.pack('<IHHHHIIH', 0x06054b50, 0, 0, len(entries), len(entries), len(cd), len(out), 0)
    px = open(picks[0], 'rb').read()
    ZN = """(async ([b, all]) => { const bin = atob(b), u = Uint8Array.from(bin, c => c.charCodeAt(0)), F = __potato.files;
      return all ? (await F.unzipAll(u.buffer)).map(e => e.name) : (await F.zipList(new File([u], 'a.zip'))).map(e => e.name); })"""
    zn = lambda z, all=False: P(page, ZN + "(%s)" % json.dumps([base64.b64encode(z).decode(), all]))
    assert zn(rawzip([('1화/표정/01.png'.encode('cp949'), px), ('1화/02.png'.encode('cp949'), px)])) == ['1화/표정/01.png', '1화/02.png']
    assert zn(rawzip([('1화/02.png'.encode('cp949'), px)])) == ['1화/02.png']   # 한 장뿐이어도 (CP949 '1화'는 우연히 UTF-8로도 읽혀요)
    assert zn(rawzip([('1화/02.png'.encode('cp949'), px)]), True) == ['1화/02.png']   # 효과음 팩 풀기도 같아요
    assert zn(rawzip([('그림/01.png'.encode('utf-8'), px), ('ep1/a.png'.encode(), px)])) == ['그림/01.png', 'ep1/a.png']
    assert zn(rawzip([('그림/01.png'.encode('utf-8'), px)], 0x800)) == ['그림/01.png']
    drop = lambda sel, files: page.evaluate("""(async ([sel, files]) => { const dt = new DataTransfer(); for (const [name, b, type] of files) { const bin = atob(b), u = Uint8Array.from(bin, c => c.charCodeAt(0)); dt.items.add(new File([u], name, { type })); }
      const el = document.querySelector(sel), r = el.getBoundingClientRect(); el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })); })""", [sel, files])
    m0 = len(names(page)); drop('.bin-tree', [['묶음.zip', base64.b64encode(rawzip([('1화/표정/01.png'.encode('cp949'), px)])).decode(), 'application/zip']])
    page.wait_for_function("__potato.state.project.media.filter(m => !m.hidden).length === %d" % (m0 + 1))
    assert {'묶음', '1화', '표정'} <= set(P(page, "__potato.state.project.folders.map(f => f.name)"))

    # 24) 작업을 바꾸면 보관함에서 고른 것은 풀려요 (앞 작업의 그림이 '장면 위에 얹기' 같은 명령에 섞이지 않게)
    page.keyboard.press('Alt+1'); page.click(M('2.png')); assert P(page, "__potato.picked.size") == 1
    pid = P(page, "__potato.state.project.id")
    page.keyboard.press('Control+Alt+n'); page.wait_for_selector('.dlg >> text=시작할 작업실'); page.fill('.dlg input[aria-label="작업 이름"]', '둘째'); page.click('.dlg-foot >> text=만들기')
    page.wait_for_function("__potato.state.project.name === '둘째'"); assert P(page, "__potato.picked.size") == 0
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(picks[:1]); page.wait_for_function("__potato.state.project.media.length === 1")
    pid2 = P(page, "__potato.state.project.id")

    # 25) 지금 작업을 저장하지 못하면(저장 공간이 꽉 참 등) 다른 작업으로 바꾸지도, 새 작업을 만들지도 않아요 (바꾸면 저장 못 한 내용이 사라져요)
    P(page, "window.__put = __potato.store.idb.put; __potato.store.idb.put = (s, k, v) => s === 'projects' ? Promise.reject(new Error('공간이 모자라요')) : window.__put(s, k, v); 1")
    P(page, "__potato.state.project.name = '저장 못 한 이름'; __potato.store.commit('이름 바꾸기')")
    P(page, "__potato.run('file.nextProject')"); page.wait_for_selector('.toast.err >> text=저장하지 못해서 다른 작업으로 바꾸지 않았어요')
    assert P(page, "__potato.state.project.id") == pid2 and P(page, "__potato.state.project.name") == '저장 못 한 이름'
    P(page, "__potato.run('file.new')"); page.click('.dlg-foot >> text=만들기'); page.wait_for_timeout(500)
    assert P(page, "__potato.state.project.id") == pid2 and P(page, "__potato.state.project.media.length") == 1
    P(page, "__potato.store.idb.put = window.__put; 1")
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % pid)
    assert P(page, "__potato.store.idb.get('projects', '%s').then(p => p.name)" % pid2) == '저장 못 한 이름'

    # 26) 백업을 들여오는 동안 저장 공간 정리(켤 때·다른 탭·작업 지우기)가 돌아도, 막 넣은 그림 파일을 지우지 않아요
    with page.expect_download() as dl: P(page, "__potato.run('file.backup')")
    bz2 = os.path.join(D, 'backup-gc.zip'); dl.value.save_as(bz2)
    mine = P(page, "__potato.state.project.media.map(m => m.id)")
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % pid2)
    P(page, "__potato.store.deleteProject('%s')" % pid); assert not set(mine) & set(P(page, BLOBS))
    P(page, "window.__gc = true; void (async () => { while (window.__gc) { await __potato.store.gcBlobs([], 0); await new Promise(r => setTimeout(r, 5)); } })()")   # 오래된 그림처럼 (나이와 상관없이) 계속 정리
    fv = choose(page, "__potato.run('file.restore')")
    fv.set_files(bz2); page.wait_for_selector('.toast >> text=작업 1개를 들여왔어요', timeout=60000)
    P(page, "window.__gc = false"); page.wait_for_timeout(300)
    left = set(P(page, BLOBS)); assert all(i in left and 't:' + i in left for i in mine), [i for i in mine if i not in left]
    # 들여오는 동안 지켜 둔 조각은 정리가 남기고, 다 들여온 뒤(풀기)에는 어디서도 안 쓰면 지워요
    g = P(page, """(async () => { const S = __potato.store, id = 'm' + (Date.now() - 864e5).toString(36) + 'zzzzz'; await S.idb.put('blobs', id, new Blob(['x']));
      const free = S.guardRefs({ media: [{ id }] }); await S.gcBlobs([], 0); const kept = (await S.idb.keys('blobs')).includes(id);
      free(); await S.gcBlobs([], 0); return [kept, (await S.idb.keys('blobs')).includes(id)]; })()""")
    assert g == [True, False], g
    assert not errs, errs
    br.close()
print('통과')
