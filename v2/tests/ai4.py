# AI 도구 시험 4 (팩 없이, 흉내 낸 AI로): 여러 그림판 자동 흰칠과 검토, 일괄 처리의 '그림판으로 열어서 검토하기', 작업실에 맞는 AI 명령
#   - 열린 그림판 모두 자동 흰칠: 보이는 그대로/고른 레이어, 다시 하면 바꿔 끼우기, 못 찾은 그림판 알림, 멈추면 한 데까지 남기기, 폴더 단위, 흰칠 지우기
#   - 검토 줄: N / M 확인, ←/→, V(누르고 있기), B·E, Enter(확인 끝·탭 표시·되돌리기), 다시 찾기, 내보내기(범위 모두·확인 안 한 그림판 묻기), 다시 열어도 이어서
#   - 일괄 처리: 그림판으로 열어서 검토 → 일괄 처리 마저 하기 (크기·이름·형식) → 검토한 그림판 닫기
#   - 컷 작업실: AI 메뉴가 고른 컷의 그림에 (배경 지우기는 같은 자리 겹친 그림, 화질 키우기는 보이는 자리 그대로, 선화), 못 하는 것은 꺼지고 어디서 하는지 알림
#     이미지 작업실에서 고치기 → 컷으로 돌려보내기, 영상 작업실에서는 그림판 AI가 꺼짐. 지우개는 고른 흰칠 레이어에서 바로 지워요
#   python3 -I tests/ai4.py [캡처 폴더]
import base64, io, os, re, struct, sys, tempfile, zipfile, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')
D = tempfile.mkdtemp(); FILES = []
for name, w, h, rgb in [('가', 240, 180, (40, 90, 220)), ('나', 200, 260, (30, 160, 70)), ('다', 160, 120, (200, 60, 40))]:
    p = os.path.join(D, name + '.png'); open(p, 'wb').write(png_bytes(w, h, lambda x, y, c=rgb: c + (255,))); FILES.append(p)
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
toasts = lambda page: [t.inner_text() for t in page.locator('.toast').all()]
def wait_toast(page, text, ms=8000):
    page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)
PUT = "(async ids => { const P = __potato.packs; for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
# 흉내 낸 자동 흰칠: 받은 그림의 왼쪽 위(10~30%)를 흰칠. 폭이 F.miss면 못 찾아요. F.delay마다 멈추기를 봐요
CZ = """(() => { window.F = { calls: [], miss: -1, delay: 40 }; __potato.ai.aiHooks.czr.CZ.mask = async (src, j, say) => {
  F.calls.push([src.width, src.height]); for (let t = 0; t < 4; t++) { if (j && j.stop) throw new Error('stop'); say && say('찾는 중', t / 4); await new Promise(r => setTimeout(r, F.delay / 4)); }
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; if (src.width === F.miss) return { canvas: c, found: 0 };
  const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(src.width * 0.1, src.height * 0.1, src.width * 0.2, src.height * 0.2); return { canvas: c, found: 100 }; }; })()"""
# 흉내 낸 AI 일꾼 (인물 윤곽은 모두 1, 화질은 4배, 선화는 빨강이 어두운 곳)
FAKE = """(() => { __potato.ai.aiFake(async m => {
    if (m.t === 'init') return { ep: 'wasm', threads: 1 }; if (m.t === 'load') return { ep: 'wasm' };
    if (m.t === 'run' && m.key === 'isnet') return { data: new Float32Array(m.dims[2] * m.dims[3]).fill(1), dims: [1, 1, m.dims[2], m.dims[3]] };
    if (m.t === 'run' && /^line/.test(m.key)) { const n = m.dims[2] * m.dims[3], o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = m.data[i]; return { data: o, dims: [1, 1, m.dims[2], m.dims[3]] }; }
    if (m.t === 'run') { const th = m.dims[2], tw = m.dims[3], n = th * tw, RW = tw * 4, RH = th * 4, RN = RW * RH, o = new Float32Array(3 * RN);
      for (let c = 0; c < 3; c++) for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) o[c * RN + y * RW + x] = m.data[c * n + (y >> 2) * tw + (x >> 2)];
      return { data: o, dims: [1, 3, RH, RW] }; }
    throw new Error('흉내 못 냄 ' + m.t + ':' + m.key); }); })()"""
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
CVS = "__potato.state.project.canvases"
AT = "__potato.state.project.canvases.findIndex(c => c.id === __potato.state.project.activeCanvas)"
FLAT = "(async (fx, fy) => { const c = %s, f = await __potato.image.flatten(c); return [...f.getContext('2d').getImageData(Math.floor(c.w * fx), Math.floor(c.h * fy), 1, 1).data]; })" % AC
white = lambda px: px[0] > 245 and px[1] > 245 and px[2] > 245
def czdone(page, n0):   # 열린 그림판 모두 자동 흰칠이 끝날 때까지 (n0 = 앞서 끝난 그 일의 수)
    page.wait_for_function("n => __potato.ai.jobs.filter(j => j.key === 'czTabs' && j.state !== 'run').length > n && !__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'run')", arg=n0, timeout=20000); page.wait_for_timeout(150)
ndone = lambda page: P(page, "__potato.ai.jobs.filter(j => j.key === 'czTabs' && j.state !== 'run').length")
def scr(page, fx, fy):   # 그림판 비율 자리 → 화면 좌표
    return P(page, "(() => { const r = document.querySelector('canvas.viewport').getBoundingClientRect(), v = __potato.image.view, c = %s; return [r.left + v.ox + %f * c.w * v.zoom, r.top + v.oy + %f * c.h * v.zoom]; })()" % (AC, fx, fy))
def drag(page, a, b):
    sa, sb = scr(page, *a), scr(page, *b); page.mouse.move(*sa); page.mouse.down(); page.mouse.move(*sb, steps=8); page.mouse.up()
focus = lambda page: page.locator('canvas.viewport').focus()

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    page.wait_for_function("__potato.ai && __potato.ai.aiHooks.czr && __potato.packs && __potato.store && __potato.image && __potato.batch && __potato.cut")
    P(page, PUT % "['czWasm', 'czM_deep', 'czM_deepn', 'czM_segN', 'czM_samE', 'czM_samD', 'czM_sr4', 'czM_sr6', 'czM_isnet', 'czM_lineF', 'czM_lineC']"); P(page, CZ); P(page, FAKE)
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(FILES); page.wait_for_function(CVS + ".length === 3 && __potato.state.bitmaps.size === 3")
    P(page, "F.miss = 200")   # '나'는 못 찾아요

    # ---- 1) 열린 그림판 모두 자동 흰칠: 메뉴 → 그림판마다 바탕 그림에 이어진 흰칠 레이어, 못 찾은 그림판 알림 ----
    page.click('.mb-item >> text=AI'); page.click('.menu >> text=열린 그림판 모두 자동 흰칠 (3개)'); czdone(page, 0)
    cz = P(page, CVS + ".map(c => ({ czr: c.czr, ls: c.layers.map(l => ({ n: l.name, k: l.link && l.link.kind, of: l.link && l.link.of, paint: !!l.paint, x: l.x, y: l.y })), base: c.layers[0].id }))")
    assert [c['czr'] for c in cz] == [{'ok': False, 'hit': True}, {'ok': False, 'hit': False}, {'ok': False, 'hit': True}], cz
    assert [len(c['ls']) for c in cz] == [2, 1, 2] and all(c['ls'][1]['k'] == 'censor' and c['ls'][1]['of'] == c['base'] and c['ls'][1]['paint'] for c in (cz[0], cz[2]))
    assert sorted(F for F in map(tuple, P(page, "F.calls"))) == [(160, 120), (200, 260), (240, 180)]   # 보이는 그대로: 그림판 크기 그대로 읽어요
    assert any('못 찾은 그림판 1개(나)' in t for t in toasts(page)), toasts(page)
    assert '못 찾음: 나' in P(page, "__potato.ai.jobs.find(j => j.key === 'czTabs').text")   # AI 작업 패널에도
    assert P(page, AT) == 0 and white(P(page, FLAT + "(0.2, 0.2)")) and not white(P(page, FLAT + "(0.7, 0.7)"))
    assert P(page, "__potato.store.layerOf().name") == '가 흰칠'   # 흰칠 레이어를 골라 둬요 (B·E로 바로 고치게)
    # 탭 표시: 확인 전 •, 못 찾음 !
    assert [t.inner_text() for t in page.locator('.doc-tab-name').all()] == ['•가', '!나', '•다']
    shot(page, '01-review-bar')

    # ---- 2) 검토 줄: N / M 확인, ←/→, V(누르고 있기), B·E, Enter ----
    bar = page.locator('.czr-strip'); assert '0 / 3 확인' in bar.inner_text() and '못 찾음 1개' in bar.inner_text() and '모두 확인했어요 → 내보내기' in bar.inner_text()
    focus(page); page.keyboard.press('ArrowRight'); assert P(page, AT) == 1 and '못 찾았어요' in bar.inner_text()
    page.keyboard.press('ArrowLeft'); assert P(page, AT) == 0
    page.keyboard.down('v'); page.wait_for_timeout(60); assert P(page, "__potato.image.view.hide.size") == 1 and P(page, "__potato.image.view.tool") == 'move'
    page.keyboard.up('v'); page.wait_for_timeout(60); assert P(page, "__potato.image.view.hide") is None
    page.keyboard.press('b'); assert P(page, "__potato.image.view.tool") == 'cover' and P(page, "__potato.settings.get('paint').cover") == 'white' and P(page, "__potato.store.layerOf().name") == '가 흰칠'
    page.keyboard.press('e'); assert P(page, "__potato.image.view.tool") == 'eraser'
    n0 = P(page, AC + ".layers.length"); drag(page, (0.05, 0.2), (0.35, 0.2)); page.wait_for_function(FLAT + "(0.2, 0.2).then(p => p[0] < 100)")
    assert P(page, AC + ".layers.length") == n0   # 흰칠 레이어에서 지워요 (새 레이어 없이)
    page.keyboard.press('b'); drag(page, (0.05, 0.2), (0.35, 0.2)); page.keyboard.press('Enter')   # 손을 떼자마자 Enter: 붓질이 먼저 기록돼요
    page.wait_for_function(FLAT + "(0.2, 0.2).then(p => p[0] > 245)"); page.wait_for_function("__potato.store.history.items.at(-1).label.startsWith('확인 끝')")
    assert [i for i in P(page, "__potato.store.history.items.slice(-2).map(i => i.label)")] == ['흰칠', '확인 끝 · 가']
    assert P(page, CVS + "[0].layers.length") == n0   # 흰칠 레이어에 더 칠해요
    assert P(page, CVS + "[0].czr.ok") is True and P(page, AT) == 1 and [t.inner_text() for t in page.locator('.doc-tab-name').all()][0] == '✓가'   # 다음 확인할 그림판으로
    assert '1 / 3 확인' in bar.inner_text()
    page.keyboard.press('ArrowLeft'); page.keyboard.press('Control+z'); page.wait_for_timeout(150)
    assert P(page, CVS + "[0].czr.ok") is False   # 이 그림판에서 되돌리면 확인 끝이 풀려요
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(150); assert P(page, CVS + "[0].czr.ok") is True

    # ---- 3) 다시 찾기: 이 그림판의 자동 흰칠을 바꿔 끼우고(쌓이지 않게) 다시 확인 전으로 ----
    page.keyboard.press('ArrowRight'); page.keyboard.press('ArrowRight'); assert P(page, AT) == 2
    lid = P(page, AC + ".layers[1].id"); bar.locator('text=다시 찾기').click()
    page.wait_for_function("__potato.ai.jobs[0] && __potato.ai.jobs[0].title === '자동 흰칠' && __potato.ai.jobs[0].state === 'done'"); page.wait_for_timeout(100)
    assert P(page, AC + ".layers.length") == 2 and P(page, AC + ".layers[1].id") == lid and P(page, AC + ".czr") == {'ok': False, 'hit': True}
    wait_toast(page, '예전 자동 흰칠 레이어를 새 결과로 바꿨어요')
    # 원래 그림을 뒤집으면 흰칠도 따라가요 (왼쪽 위 → 오른쪽 위)
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.emit()" % AC); P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(150)
    assert P(page, AC + ".layers[1].flipX") is True and white(P(page, FLAT + "(0.8, 0.2)")) and not white(P(page, FLAT + "(0.2, 0.2)"))
    page.keyboard.press('Control+z'); page.wait_for_timeout(150)

    # ---- 4) 다시 열어도 확인 표시가 남고, 확인할 것이 있으면 검토 줄이 다시 떠요 ----
    P(page, "__potato.store.saveNow()"); page.wait_for_timeout(300); page.reload(); page.wait_for_function("window.__potato && __potato.state.project.canvases.length === 3 && __potato.ai && __potato.ai.aiHooks.czr")
    P(page, CZ); P(page, FAKE); P(page, "F.miss = 200"); page.wait_for_selector('.czr-strip')
    assert '1 / 3 확인' in page.locator('.czr-strip').inner_text() and [t.inner_text() for t in page.locator('.doc-tab-name').all()] == ['✓가', '!나', '•다']
    bar = page.locator('.czr-strip')

    # ---- 5) 내보내기: '모두 확인했어요 → 내보내기'는 범위 '모두'로 창을 열고, 확인하지 않은 그림판이 있으면 물어요 ----
    P(page, "window.showDirectoryPicker = undefined")
    bar.locator('text=모두 확인했어요 → 내보내기').click(); page.wait_for_selector('.dlg >> text=그림판 내보내기')
    assert page.locator('.dlg select[aria-label="범위"]').input_value() == 'all'
    page.click('.dlg-foot >> text=내보내기'); page.wait_for_selector('.dlg >> text=확인하지 않은 그림판이 있어요')
    txt = page.locator('.dlg .dlg-text').inner_text(); assert '2개' in txt and '나, 다' in txt and '1개는 가릴 곳을 못 찾은' in txt, txt
    page.click('.dlg-foot >> text=검토하러 가기'); page.wait_for_timeout(100); assert P(page, AT) == 1   # 확인하지 않은 첫 그림판으로
    focus(page); page.keyboard.press('Enter'); page.wait_for_timeout(80); assert P(page, AT) == 2; page.keyboard.press('Enter'); page.wait_for_timeout(80)
    assert P(page, CVS + ".map(c => c.czr.ok)") == [True, True, True] and '3 / 3 확인' in bar.inner_text()
    assert any("모두 확인했어요. 위 줄의 '모두 확인했어요 → 내보내기'로 저장해요." in t for t in toasts(page))
    shot(page, '02-all-ok')
    bar.locator('text=모두 확인했어요 → 내보내기').click(); page.wait_for_selector('.dlg >> text=그림판 내보내기')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
    z = zipfile.ZipFile(dl.value.path()); assert sorted(z.namelist()) == ['가.png', '나.png', '다.png'], z.namelist()
    # Ctrl+E(지금 그림판 바로 내보내기)도 확인 안 한 그림판이면 물어요
    P(page, "%s[0].czr = { ok: false, hit: true }; __potato.image.showCanvas(%s[0].id)" % (CVS, CVS)); page.wait_for_timeout(50)
    focus(page); page.keyboard.press('Control+e'); page.wait_for_selector('.dlg >> text=확인하지 않은 그림판이 있어요'); page.click('.dlg-foot >> text=취소')
    P(page, "%s[0].czr = { ok: true, hit: true }" % CVS)

    # ---- 6) 고른 레이어만 찾기 (설정 창), 레이어 밖까지 찾으면 그림판 자리 그대로, 흰칠 지우기 ----
    P(page, "__potato.run('ai.censorCfg')"); page.select_option('.dlg select[aria-label="찾을 그림"]', 'layer'); page.click('.dlg-foot >> text=닫기')
    assert P(page, "__potato.settings.get('censor').src") == 'layer'
    P(page, "(() => { const c = %s; c.layers[0].scale = 0.5; c.layers[0].x = 120; c.layers[0].y = 0; __potato.state.project.sel = c.layers[0].id; __potato.store.commit('시험: 줄이기'); })()" % AC)
    P(page, "F.calls = []"); P(page, "__potato.run('ai.censor')"); page.wait_for_function("__potato.ai.jobs[0] && __potato.ai.jobs[0].title === '자동 흰칠' && __potato.ai.jobs[0].state === 'done' && F.calls.length === 1"); page.wait_for_timeout(100)
    assert P(page, "F.calls") == [[240, 180]] and P(page, AC + ".layers.length") == 2 and P(page, AC + ".layers[1].link.kind") == 'censor'   # 레이어 그림(240×180)만 봐요
    P(page, "__potato.settings.set('censor', { ...__potato.settings.get('censor'), src: 'view' })")
    P(page, "F.calls = []"); P(page, "__potato.run('ai.censor')"); page.wait_for_function("__potato.ai.jobs[0] && __potato.ai.jobs[0].state === 'done' && F.calls.length === 1"); page.wait_for_timeout(150)
    ls = P(page, AC + ".layers.map(l => ({ n: l.name, link: !!l.link, cz: l.cz === l.id, s: l.scale }))")
    assert len(ls) == 2 and ls[1]['cz'] and not ls[1]['link'] and abs(ls[1]['s'] - 1) < 0.01, ls   # 흰칠(왼쪽 위)이 줄인 바탕(오른쪽 위) 밖이라 그림판 자리 그대로
    assert white(P(page, FLAT + "(0.2, 0.2)"))
    P(page, "__potato.run('ai.censorClear')"); assert P(page, AC + ".layers.length") == 1; page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert P(page, AC + ".layers.length") == 2

    # ---- 7) 멈추기: 도는 동안 상태 줄에서 멈추면 끝난 그림판은 남고 나머지는 그대로 ----
    nd = ndone(page); P(page, "F.delay = 1200"); P(page, "__potato.run('ai.censorAll')"); page.wait_for_selector('.dlg >> text=벌써 확인 끝난 그림판이 2개')   # 다시 찾은 '가'는 확인 전으로 돌아갔어요
    page.click('.dlg-foot >> text=모두 다시 찾기'); page.wait_for_function("__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'run' && j.text.startsWith('2 / 3'))", timeout=10000)
    assert '자동 흰칠 (그림판 3개)' in page.locator('.st-job').inner_text()
    page.click('.st-job >> text=멈추기'); czdone(page, nd)
    assert P(page, CVS + ".map(c => c.czr.ok)") == [False, True, True] and any('멈췄어요. 그림판 1개까지 했고' in t for t in toasts(page)), toasts(page)
    P(page, "F.delay = 40")

    # ---- 8) 같은 폴더 그림판만 (8.x의 '이 폴더 자동 흰칠') ----
    P(page, """(() => { const f = __potato.store.ensureFolder('캐릭터A', null), M = __potato.state.project.media; M[0].folder = f; M[1].folder = f; __potato.store.commit('시험: 폴더'); __potato.image.showCanvas(%s[0].id); })()""" % CVS)
    assert P(page, "__potato.cmds().find(c => c.id === 'ai.censorFolder').title") == "'캐릭터A' 폴더 그림판 자동 흰칠 (2개)"
    nd = ndone(page); P(page, "F.calls = []"); P(page, "__potato.run('ai.censorFolder')"); page.wait_for_selector('.dlg-foot >> text=확인 끝난 1개는 건너뛰기'); page.click('.dlg-foot >> text=확인 끝난 1개는 건너뛰기'); czdone(page, nd)
    assert P(page, "F.calls") == [[240, 180]]   # '나'(확인 끝)는 건너뛰고 '다'(폴더 밖)는 안 해요

    # ---- 9) 검토 줄 닫기·다시 열기, 표시 지우기 ----
    page.locator('.czr-strip button[aria-label="검토 줄 닫기"]').click(); assert page.locator('.czr-strip').count() == 0
    focus(page); page.keyboard.press('Alt+w'); page.wait_for_selector('.czr-strip')
    P(page, "__potato.run('ai.czClear')"); assert page.locator('.czr-strip').count() == 0 and P(page, CVS + ".every(c => !c.czr)")
    page.keyboard.press('Alt+w'); page.wait_for_selector('.czr-strip'); assert P(page, CVS + ".map(c => c.czr.hit)") == [True, False, True]   # 아직 안 했으면 열린 그림판을 모두 검토해요
    P(page, "__potato.run('ai.czClear')")

    # ---- 10) 일괄 처리: 그림판으로 열어서 검토하기 → 일괄 처리 마저 하기 ----
    P(page, "__potato.state.project.canvases = []; __potato.state.project.activeCanvas = null; __potato.store.commit('시험: 그림판 비우기')")
    P(page, """(() => { __potato.batch.AI.cz = async (c, j) => { await new Promise(r => setTimeout(r, 30)); const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; const miss = c.width === 200;
      if (!miss) { const g = m.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(c.width * .1, c.height * .1, c.width * .2, c.height * .2); } return { canvas: m, found: miss ? 0 : 900 }; }; })()""")
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room')
    page.select_option('select[aria-label="fmt"]', 'image/png'); page.select_option('select[aria-label="size"]', 'long'); page.fill('input[aria-label="sv"]', '120'); page.locator('input[aria-label="sv"]').dispatch_event('change')
    page.click('label:has-text("자동 흰칠")'); page.select_option('select[aria-label="revIn"]', 'tabs'); page.wait_for_timeout(100)
    assert '자동 흰칠 (그림판으로 열어 확인) → 긴 쪽 120 → PNG' in page.locator('.batch-flow').inner_text()
    nd = ndone(page); page.click('.batch-go .btn.primary'); page.wait_for_function(CVS + ".length === 3 && __potato.settings.get('room') === 'image'"); czdone(page, nd)
    assert P(page, CVS + ".map(c => [c.name, c.czr.hit, c.layers.length])") == [['가', True, 2], ['나', False, 1], ['다', True, 2]]
    bar = page.locator('.czr-strip'); assert '모두 확인했어요 → 일괄 처리 마저 하기' in bar.inner_text()
    shot(page, '03-batch-tabs')
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room >> text=그림판 3개에서 자동 흰칠을 검토하는 중이에요 (확인 끝 0개)')
    page.click('.batch-room >> text=그림판으로 가기'); page.wait_for_selector('.czr-strip')
    focus(page); page.keyboard.press('Enter'); page.keyboard.press('Enter'); page.wait_for_timeout(100)   # 둘만 확인
    page.locator('.czr-strip >> text=일괄 처리 마저 하기').click(); page.wait_for_selector('.dlg >> text=확인하지 않은 그림판이 있어요')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=그래도 내보내기')
    z = zipfile.ZipFile(dl.value.path()); assert sorted(z.namelist()) == ['다.png', '캐릭터A/가.png', '캐릭터A/나.png'], z.namelist()   # 일괄 처리처럼 폴더 모양 그대로
    dims = {n: struct.unpack('>II', z.read(n)[16:24]) for n in z.namelist()}; assert dims == {'캐릭터A/가.png': (120, 90), '캐릭터A/나.png': (92, 120), '다.png': (120, 90)}, dims   # 긴 쪽 120으로
    PX = "async ([b, fx, fy]) => { const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)), m = await createImageBitmap(new Blob([u], { type: 'image/png' })), c = new OffscreenCanvas(m.width, m.height), g = c.getContext('2d'); g.drawImage(m, 0, 0); return [...g.getImageData(Math.floor(m.width * fx), Math.floor(m.height * fy), 1, 1).data]; }"
    zpx = lambda n, fx, fy: page.evaluate(PX, [base64.b64encode(z.read(n)).decode(), fx, fy])
    assert white(zpx('캐릭터A/가.png', 0.2, 0.2)) and not white(zpx('캐릭터A/가.png', 0.7, 0.7)) and not white(zpx('캐릭터A/나.png', 0.2, 0.2))   # 흰칠은 그림판 그대로 (못 찾은 '나'는 그대로)
    page.wait_for_selector('.dlg >> text=검토한 그림판 닫기'); assert any('자동 흰칠은 2장에 들어갔어요' in t for t in toasts(page)), toasts(page)
    page.click('.dlg-foot >> text=닫기'); page.wait_for_function(CVS + ".length === 0"); assert page.locator('.czr-strip').count() == 0
    page.keyboard.press('Control+z'); page.wait_for_function(CVS + ".length === 3"); P(page, "__potato.run('ai.czClear')")

    # ---- 11) 컷 작업실: AI 메뉴가 고른 컷의 그림에 하고, 못 하는 것은 꺼져요 ----
    mid = P(page, "__potato.state.project.media.find(m => m.name === '가.png').id"); ncv = P(page, CVS + ".length")
    hist = lambda: [x[0] for x in P(page, "__potato.state.project.canvases.map(c => [c.layers.length])")]
    lay0 = hist()
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200); P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(150)
    PG = "__potato.state.project.pages.find(p => p.id === __potato.state.project.activePage)"
    P(page, "(() => { const p = %s; p.els = [{ id: 'k1', type: 'panel', x: 40, y: 40, w: 300, h: 200, mediaId: '%s', ix: 30, iy: -20, is: 1.3, ir: 10, ifx: true, bw: 4, bc: '#111111' }]; __potato.store.commit('시험: 컷 하나'); __potato.cut.pick('k1'); })()" % (PG, mid))
    T = lambda id: P(page, "(() => { const c = __potato.cmds().find(c => c.id === '%s'); return [c.title, !c.enabled || !!c.enabled()]; })()" % id)
    assert T('ai.bgCut') == ['배경 지우기 (고른 컷 그림)', True] and T('ai.up2') == ['화질 2배로 키우기 (고른 컷 그림)', True] and T('ai.line')[1] is True
    assert T('ai.censor') == ['자동 흰칠 (고른 컷, 없으면 이 페이지의 컷)', True]
    for k in ['ai.people', 'ai.bgSplit', 'ai.dof', 'ai.parallax', 'nai.lineart', 'ai.editByText', 'char.rigLayer', 'link.send', 'ai.censorAll']:
        assert T(k)[1] is False, k
    assert T('ai.people')[0].endswith('(이미지 작업실에서)') and T('nai.lineart')[0].endswith('(이미지 작업실에서)')
    page.click('.mb-item >> text=AI'); shot(page, '04-cut-ai-menu'); page.click('.menu >> text=배경 지우기 (고른 컷 그림)')
    page.wait_for_function(PG + ".els[0].layers && " + PG + ".els[0].layers.length === 1")
    L = P(page, PG + ".els[0].layers[0]"); assert (L['ix'], L['iy'], L['is'], L['ir'], L['ifx']) == (30, -20, 1.3, 10, True), L   # 같은 자리·크기·돌리기·뒤집기
    assert hist() == lay0   # 이미지 작업실 그림판은 그대로
    page.locator('.vid-side .el-name >> text=바탕').click(); m0 = P(page, PG + ".els[0].mediaId")
    page.locator('.vid-side button >> text=화질 2배').click(); page.wait_for_function("%s.els[0].mediaId !== '%s'" % (PG, m0))
    e = P(page, "(() => { const e = %s.els[0], m = __potato.state.project.media.find(x => x.id === e.mediaId); return [e.ix, e.iy, e.is, e.ir, m.w, m.h]; })()" % PG); assert e == [30, -20, 1.3, 10, 480, 360], e   # 보이는 자리 그대로
    page.keyboard.press('Control+z'); page.wait_for_function("%s.els[0].mediaId === '%s'" % (PG, m0))
    # 선화: 같은 창에서 미리 보고 겹친 그림으로
    page.locator('.vid-side button >> text=선화…').click(); page.wait_for_selector('.dlg >> text=겹친 그림으로'); page.click('.dlg-foot >> text=넣기')
    page.wait_for_function(PG + ".els[0].layers.length === 2"); assert P(page, PG + ".els[0].layers[0].ix") == 30
    # ---- 12) 이미지 작업실에서 고치기 → 컷으로 돌려보내기 ----
    page.locator('.vid-side .el-name >> text=바탕').click(); page.locator('.vid-side button >> text=이미지 작업실에서 고치기').click()
    page.wait_for_function("__potato.settings.get('room') === 'image' && %s.length === %d" % (CVS, ncv + 1))
    c = P(page, "(() => { const c = %s; return [c.name, c.w, c.h, c.from.el, c.layers.length, c.layers[0].x, c.layers[0].scale]; })()" % AC); assert c[1:] == [240, 180, 'k1', 1, 0, 1], c
    page.wait_for_selector('.cut-from >> text=컷으로 돌려보내기'); shot(page, '05-from-cut')
    P(page, """(async () => { const c = %s, t = document.createElement('canvas'); t.width = c.w; t.height = c.h; const g = t.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 60, 60);
      const b = await new Promise(r => t.toBlob(r, 'image/png')); await __potato.image.layerFromBlob(c, b, '흰 네모', { hidden: true }); __potato.store.commit('시험: 흰 네모'); })()""" % AC)
    page.wait_for_timeout(200); focus(page); page.keyboard.press('Control+Shift+Enter'); page.wait_for_function("__potato.settings.get('room') === 'cut'")
    e = P(page, "(() => { const e = %s.els[0], m = __potato.state.project.media.find(x => x.id === e.mediaId); return [e.ix, e.iy, e.is, m.name, m.w, __potato.cut.sel()]; })()" % PG)
    assert e == [30, -20, 1.3, '가 고침.png', 240, 'k1'], e
    px = P(page, "(async () => { const e = %s.els[0], b = await __potato.store.ensureBitmap(e.mediaId), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d'); g.drawImage(b, 0, 0); return [...g.getImageData(10, 10, 1, 1).data, ...g.getImageData(200, 150, 1, 1).data]; })()" % PG)
    assert px[:3] == [255, 255, 255] and px[4:7] == [40, 90, 220], px   # 고친 그림(보이는 그대로)이 들어가요
    page.keyboard.press('Control+z'); page.wait_for_function("%s.els[0].mediaId === '%s'" % (PG, m0))
    # 다시 고치기: 이미 연 그림판으로 가요
    P(page, "__potato.run('ai.cutEdit')"); page.wait_for_function("__potato.settings.get('room') === 'image'"); assert P(page, CVS + ".length") == ncv + 1
    # ---- 13) 영상 작업실: 그림판을 고치는 AI는 꺼지고 어디서 하는지 알려요 ----
    page.keyboard.press('Alt+3'); page.wait_for_timeout(150)
    on = P(page, "__potato.cmds().filter(c => c.menu === 'AI' && (!c.enabled || c.enabled())).map(c => c.id)")
    assert not any(k.startswith('nai.up') or k in ('ai.bgCut', 'ai.up2', 'ai.censor', 'ai.line', 'ai.editByText', 'link.send', 'char.rigCanvas', 'ai.censorAll', 'ai.toCut') for k in on), on
    assert T('ai.bgCut')[0] == '배경 지우기 (이미지·컷 작업실에서)' and T('ai.dof')[0] == '거리에 따라 흐리게… (이미지 작업실에서)'
    page.keyboard.press('Alt+1'); page.wait_for_timeout(150); assert T('ai.bgCut') == ['배경 지우기', True]

    assert not errs, errs
    br.close()
print('통과')
