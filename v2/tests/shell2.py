# 보관함·작업 관리 시험 2: 숫자 차례로 넣기, 보관함의 키는 보관함 것만(레이어·컷·장면을 지우지 않음), 작업실에 맞는 두 번 누르기·우클릭,
# 고른 차례 번호와 자동 배치의 '어떤 그림을', 쓰는 그림 빼기(보관함에서만 / 쓰는 곳에서도), 백업, 저장 공간 정리, 다시 그리지 않기  (python3 -I tests/shell2.py)
import io, os, struct, sys, tempfile, zipfile, zlib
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


picks = [png(os.path.join(D, 'pick', n + '.png'), 40 + i * 4, 60, (30 + i * 40, 120, 90), clear=(n == '3')) for i, n in enumerate(['10', '2', '1', '11', '3'])]
for ep in ('ep1', 'ep10', 'ep2'):
    for n in ('p10', 'p2', 'p1'): png(os.path.join(D, 'tree', ep, n + '.png'), 30, 40, (90, 90, 200))
P = lambda page, js: page.evaluate(js)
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
    page.keyboard.press('Control+Shift+o'); page.wait_for_selector('.dlg >> text=지금 작업 백업')
    with page.expect_download() as dl: page.click('.dlg >> text=지금 작업 백업')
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
    assert [e['mediaId'] for e in P(page, ELS)[n0:]] == [mid(page, '3.png'), mid(page, '열한째.png')]
    # 쓰는 곳에서도 지우기: 컷은 빈 컷으로 남아요
    page.click(M('3.png')); page.keyboard.press('Delete'); page.wait_for_selector('.dlg >> text=컷')
    page.click('.dlg-foot >> text=쓰는 곳에서도 지우기'); page.wait_for_timeout(200)
    assert P(page, ELS + "[0].mediaId") is None and P(page, ELS + ".length") == n0 + 2 and '3.png' not in names(page)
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
    P(page, "__potato.run('file.new')"); page.wait_for_function("__potato.state.project.id !== '%s'" % pid)
    P(page, "__potato.store.deleteProject('%s')" % pid)
    assert not (mine & set(P(page, BLOBS))), mine & set(P(page, BLOBS))
    assert not errs, errs
    br.close()
print('통과')
