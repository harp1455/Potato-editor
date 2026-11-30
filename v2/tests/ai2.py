# 8.x에서 가져온 AI 도구 시험 (진짜 모델로): 자동 흰칠(찾을 것이 없는 그림) · 선화 추출(창) · 배경 흐리게(새 레이어) · AI 중간 장면 · 입체 움짤
#   python3 -I tests/ai2.py 팩폴더 [캡처 폴더]
import functools, http.server, os, shutil, sys, tempfile, threading
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PACKS = sys.argv[1]; SHOTS = sys.argv[2] if len(sys.argv) > 2 else None; TIME = 420000
root = tempfile.mkdtemp(); shutil.copy(os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html'), root); os.symlink(os.path.abspath(PACKS), os.path.join(root, 'packs'))
src = os.path.join(root, '캐릭터.png'); shutil.copy(os.path.join(PACKS, 'test.png'), src)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=root)); threading.Thread(target=srv.serve_forever, daemon=True).start()
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
def go(page, cmd, done, pack=True):
    P(page, "__potato.run('%s')" % cmd)
    if pack: page.wait_for_selector('.dlg >> text=AI 팩 받기'); page.click('.dlg-foot >> text=받기')
    page.wait_for_function(done, timeout=TIME)
with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto('http://127.0.0.1:%d/index.html' % srv.server_address[1]); page.click('text=나중에 하기')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(src); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1")
    L = "__potato.state.project.canvases[0].layers"
    # 자동 흰칠: 끝까지 돌고, 가릴 곳이 있으면 같은 자리에 흰칠 레이어 (없으면 '찾지 못했어요'). 시험 그림에 따라 달라서 둘 다 봐요
    go(page, 'ai.censor', "__potato.ai.jobs[0].title === '자동 흰칠' && __potato.ai.jobs[0].state === 'done'")
    if len(P(page, L)) == 2:
        a, b = P(page, L); assert b['paint'] and b['link']['kind'] == 'censor' and (b['x'], b['y'], b['rot']) == (a['x'], a['y'], a['rot']); shot(page, '88-censor'); P(page, "__potato.store.undo()")
    else: page.wait_for_selector('.toast >> text=가릴 곳을 찾지 못했어요')
    assert len(P(page, L)) == 1
    # 선화 추출 → 창에서 미리 보고 넣으면 같은 자리에 새 레이어
    go(page, 'ai.line', "!!document.querySelector('.dlg .liq canvas')"); page.wait_for_timeout(300); shot(page, '89-line-dialog')
    page.click('.dlg-foot >> text=넣기'); page.wait_for_function(L + ".length === 2")
    page.wait_for_function("__potato.state.bitmaps.has(%s[1].mediaId)" % L)
    a, b = P(page, L); assert b['name'].endswith('선화') and (b['x'], b['y']) == (a['x'], a['y'])
    ink = P(page, "(async () => { const l = %s[1], bm = await __potato.ai.aiLoad && __potato.state.bitmaps.get(l.mediaId), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d'); g.drawImage(bm, 0, 0); const d = g.getImageData(0, 0, bm.width, bm.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++; return n / (bm.width * bm.height); })()" % L)
    print('선이 차지한 넓이: %.1f%%' % (ink * 100)); assert 0.005 < ink < 0.6, ink
    P(page, "__potato.state.project.canvases[0].layers[0].visible = false; __potato.emit()"); page.wait_for_timeout(300); shot(page, '90-line')
    # 배경 흐리게 → 원래 레이어 바로 위에 같은 크기의 '거리 흐림' 레이어
    P(page, "(() => { const p = __potato.state.project; p.canvases[0].layers[0].visible = true; p.canvases[0].layers[1].visible = false; p.sel = p.canvases[0].layers[0].id; __potato.emit(); })()")
    go(page, 'ai.dof95', L + ".length === 3"); page.wait_for_timeout(300); shot(page, '91-dof')
    assert P(page, L + "[1].name").endswith('거리 흐림') and P(page, "__potato.state.project.media.find(m => m.id === %s[1].mediaId).w" % L) == P(page, "__potato.state.project.media[0].w")
    # AI 중간 장면: 원래 그림과 흐린 그림 사이에 한 장
    ids = P(page, "(() => { const p = __potato.state.project; return [p.media[0].id, p.canvases[0].layers[1].mediaId]; })()")
    P(page, "__potato.run('room.video')"); page.wait_for_selector('.vid-room'); P(page, "__potato.video.addScenes(%s)" % ids)
    page.click('.vid-scene >> nth=0'); P(page, "__potato.run('video.interp')"); page.click('.dlg-foot >> text=만들기')   # 설정 창 (2배, 길이 그대로)
    page.wait_for_selector('.dlg >> text=AI 팩 받기'); page.click('.dlg-foot >> text=받기')
    page.wait_for_function("__potato.state.project.sequences[0].scenes.length === 3", timeout=TIME)
    sc = P(page, "__potato.state.project.sequences[0].scenes"); assert sc[0]['dur'] == 1 and sc[1]['dur'] == 1 and sc[1]['mediaId'] not in ids
    page.click('.vid-scene >> nth=1'); page.wait_for_timeout(400); shot(page, '92-interp')
    # 입체 움짤: 깊이·인물·배경 메우기 뒤 미리 보기 창이 뜨고, 보내면 장면이 늘어요
    P(page, "__potato.run('room.image')"); page.wait_for_selector('canvas.viewport'); P(page, "(() => { const c = __potato.state.project.canvases[0]; __potato.state.project.sel = c.layers[0].id; __potato.emit(); })()")
    P(page, "__potato.run('ai.parallax')")
    try: page.wait_for_selector('.dlg >> text=AI 팩 받기', timeout=5000); page.click('.dlg-foot >> text=받기')
    except Exception: pass
    page.wait_for_selector('.dlg >> text=영상 작업실로 보내기', timeout=TIME); page.wait_for_timeout(800); shot(page, '93-parallax')
    P(page, "__potato.settings.set('parallax', { move: 'sway', amt: 60, base: 'subj', secs: 1.5, fps: 10 })"); n0 = P(page, "__potato.state.project.sequences[0].scenes.length")
    page.click('.dlg button:has-text("영상 작업실로 보내기")'); page.wait_for_function("__potato.state.project.sequences[0].scenes.length > %d" % n0, timeout=TIME); print('입체 움짤 장면:', P(page, "__potato.state.project.sequences[0].scenes.length") - n0)
    assert not errs, errs
    br.close()
srv.shutdown(); print('통과')
