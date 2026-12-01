# AI 도구 시험 4 (팩 없이, 흉내 낸 AI로): 여러 그림판 자동 흰칠과 검토, 일괄 처리의 '그림판으로 열어서 검토하기', 작업실에 맞는 AI 명령
#   - 열린 그림판 모두 자동 흰칠: 보이는 그대로/고른 레이어, 다시 하면 바꿔 끼우기, 못 찾은 그림판 알림, 멈추면 한 데까지 남기기, 폴더 단위, 흰칠 지우기
#   - 검토 줄: N / M 확인, ←/→, V(누르고 있기), B·E, Enter(확인 끝·탭 표시·되돌리기), 다시 찾기, 내보내기(범위 모두·확인 안 한 그림판 묻기), 다시 열어도 이어서
#   - 일괄 처리: 그림판으로 열어서 검토 → 일괄 처리 마저 하기 (크기·이름·형식) → 검토한 그림판 닫기
#   - 컷 작업실: AI 메뉴가 고른 컷의 그림에 (배경 지우기는 같은 자리 겹친 그림, 화질 키우기는 보이는 자리 그대로, 선화), 못 하는 것은 꺼지고 어디서 하는지 알림
#     이미지 작업실에서 고치기 → 컷으로 돌려보내기, 영상 작업실에서는 그림판 AI가 꺼짐. 지우개는 고른 흰칠 레이어에서 바로 지워요
#   - 글자 레이어를 고른 채 AI 그림 도구는 그 아래 그림에 (글자만 있으면 꺼짐), 고른 글자 레이어 그림을 바꾸면 그림 레이어로
#   - 일괄 처리의 선화(흰 바탕·선만·그림 위에, 미리 보기 창), 흰칠은 원래 그림에서 찾아 맨 끝에 제자리로
#   - 제미나이 글 일(대사 번역·그림 속 글자·AI로 번역·다듬기·대사 초안)의 예상 금액, 방금 쓴 금액, 지난 기록으로 보정(0.3~4배)
#   - 검수: 찾는 동안 내보내기 막기·멈춘 뒤 남은 그림판 표시, 따로 움직이던 흰칠 다시 찾기, 손으로 고친 흰칠 알림, 옆 패널·자르기의 Enter, 컷 AI 두 번 누르기·바뀐 컷 그림 다시 열기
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
toasts = lambda page: page.evaluate("[...document.querySelectorAll('.toast')].map(t => t.innerText)")   # 한 번에 읽어요 (읽는 사이 알림이 사라져도 기다리지 않게)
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
    focus(page); page.keyboard.press('Alt+Shift+KeyW'); page.wait_for_selector('.czr-strip')
    P(page, "__potato.run('ai.czClear')"); assert page.locator('.czr-strip').count() == 0 and P(page, CVS + ".every(c => !c.czr)")
    page.keyboard.press('Alt+Shift+KeyW'); page.wait_for_selector('.czr-strip'); assert P(page, CVS + ".map(c => c.czr.hit)") == [True, False, True]   # 아직 안 했으면 열린 그림판을 모두 검토해요
    P(page, "__potato.run('ai.czClear')")

    # ---- 10) 일괄 처리: 그림판으로 열어서 검토하기 → 일괄 처리 마저 하기 ----
    P(page, "__potato.state.project.canvases = []; __potato.state.project.activeCanvas = null; __potato.store.commit('시험: 그림판 비우기')")
    P(page, """(() => { __potato.batch.AI.cz = async (c, j) => { await new Promise(r => setTimeout(r, 30)); const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; const miss = c.width === 200;
      if (!miss) { const g = m.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(c.width * .1, c.height * .1, c.width * .2, c.height * .2); } return { canvas: m, found: miss ? 0 : 900 }; }; })()""")
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room')
    page.select_option('select[data-k="fmt"]', 'image/png'); page.select_option('select[data-k="size"]', 'long'); page.fill('input[data-k="sv"]', '120'); page.locator('input[data-k="sv"]').dispatch_event('change')
    page.click('label:has-text("자동 흰칠")'); page.select_option('select[data-k="revIn"]', 'tabs'); page.wait_for_timeout(100)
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
    pics = P(page, CVS + ".flatMap(c => c.layers.map(l => l.mediaId))"); assert len(pics) == 5 and all(P(page, "__potato.state.bitmaps.has('%s')" % m) for m in pics)
    page.click('.dlg-foot >> text=닫기'); page.wait_for_function(CVS + ".length === 0"); assert page.locator('.czr-strip').count() == 0
    # (합친 뒤 검수) 닫은 검토 그림판의 그림(바탕·흰칠)은 다른 그림판 지우기처럼 내려 둘 차례에 들어가요: 다른 그림이 여섯 장 더 내려가면 메모리에서 빠져요 (30장씩 검토해도 쌓이지 않게)
    P(page, "[...'abcdef'].forEach(k => __potato.store.dropBitmap('zz' + k))")
    assert not any(P(page, "__potato.state.bitmaps.has('%s')" % m) for m in pics), [P(page, "__potato.state.bitmaps.has('%s')" % m) for m in pics]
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

    # ---- 14) 글자 레이어를 고른 채 AI 그림 도구: 그 아래 그림에 해요 (글자를 고치면 AI 결과가 덮이지 않게). 글자만 있으면 꺼져요 ----
    P(page, "__potato.image.showCanvas(%s[0].id)" % CVS); page.wait_for_timeout(150)
    focus(page); page.keyboard.press('t'); page.mouse.click(*scr(page, 0.6, 0.6)); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('글자'); page.keyboard.press('Escape')
    page.wait_for_function(AC + ".layers.some(l => l.text)"); TX = AC + ".layers.find(l => l.text)"
    assert P(page, "__potato.store.layerOf().text") is not None   # 글자 레이어를 고른 채로
    tm0, bm0 = P(page, TX + ".mediaId"), P(page, AC + ".layers[0].mediaId")
    P(page, "__potato.run('ai.bgCut')"); page.wait_for_function("%s.layers[0].mediaId !== '%s'" % (AC, bm0))
    assert P(page, TX + ".mediaId") == tm0 and P(page, "__potato.store.history.items.at(-1).label") == '배경 지우기'   # 글자는 그대로, 바탕 그림이 바뀌어요
    page.keyboard.press('Control+z'); page.wait_for_function("%s.layers[0].mediaId === '%s'" % (AC, bm0))
    # NovelAI 화질 키우기도 글자 레이어를 고른 채면 그 아래 그림을 키워요 (글자를 쓴 뒤 바로 눌러도 글자에 Anlas를 쓰지 않게)
    zb = io.BytesIO(); z = zipfile.ZipFile(zb, 'w'); z.writestr('image_0.png', png_bytes(480, 360, lambda x, y: (20, 20, 20, 255))); z.close()
    P(page, """(z => { __potato.settings.set('naiToken', 'test'); const zip = Uint8Array.from(atob(z), c => c.charCodeAt(0)), of = window.fetch; window.__nf = of;
      window.fetch = (u, o = {}) => String(u).includes('/ai/upscale') ? Promise.resolve(new Response(zip)) : String(u).includes('subscription') ? Promise.resolve(new Response('{}')) : of(u, o); })(%r)""" % base64.b64encode(zb.getvalue()).decode())
    s0 = P(page, TX + ".scale"); P(page, "(() => { __potato.state.project.sel = %s.id; __potato.run('nai.up2'); })()" % TX); page.wait_for_selector('.dlg >> text=240 × 180 그림을'); page.click('.dlg button:has-text("키우기")')
    page.wait_for_function("__potato.store.history.items.at(-1).label === 'NovelAI 화질 2배'")
    tl = P(page, TX); assert tl['text']['text'] == '글자' and tl['mediaId'] == tm0, tl   # 글자는 그대로
    assert P(page, AC + ".layers[0].mediaId") != bm0 and P(page, "[%s.w, %s.h]" % (AC, AC)) == [480, 360] and tl['scale'] == 2 * s0   # 바탕 그림이 커지고 그림판도 따라 커져요 (글자도 같은 자리·크기로)
    page.keyboard.press('Control+z'); page.wait_for_function("%s.layers[0].mediaId === '%s'" % (AC, bm0)); P(page, "window.fetch = window.__nf; __potato.settings.set('naiToken', '')")
    # 글자 말고 보이는 그림이 없으면 AI 그림 도구가 꺼져요
    P(page, "(() => { const c = %s; c.layers.forEach(l => { if (!l.text) l.visible = false; }); __potato.state.project.sel = c.layers.find(l => l.text).id; __potato.emit(); })()" % AC)
    assert T('ai.bgCut')[1] is False and T('ai.up2')[1] is False and T('ai.line')[1] is False
    P(page, "(() => { const c = %s; c.layers.forEach(l => { l.visible = true; }); __potato.emit(); })()" % AC); assert T('ai.bgCut')[1] is True

    # 흰칠한 뒤에 딴 선화는 흰칠 아래로 들어가요 (흰칠 위로 올라가면 가린 곳의 선이 다시 보여요). 흰칠을 다시 해도 맨 위 그대로
    KS = AC + ".layers.map(l => l.link ? l.link.kind : l.text ? 'text' : 'pic')"
    P(page, "__potato.run('ai.censorClear')"); nb = P(page, AC + ".layers.length"); assert P(page, KS) == ['pic', 'text'], P(page, KS)
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.emit(); __potato.run('ai.censor')" % AC); page.wait_for_function(AC + ".layers.length === %d" % (nb + 1))
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.emit(); __potato.run('ai.line')" % AC); page.wait_for_selector('.dlg .seg button >> text=선화 레이어로'); page.click('.dlg .seg button >> text=선화 레이어로')
    page.click('.dlg-foot >> text=넣기'); page.wait_for_function(AC + ".layers.length === %d" % (nb + 2))
    assert P(page, KS) == ['pic', 'line', 'censor', 'text'], P(page, KS)
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.emit(); __potato.run('ai.censor')" % AC); page.wait_for_function("__potato.store.history.items.at(-1).label === '자동 흰칠' && __potato.ai.jobs[0].state === 'done'"); page.wait_for_timeout(150)
    assert P(page, KS) == ['pic', 'line', 'censor', 'text'], P(page, KS)
    # 그림·선화·흰칠·글자 차례에서 글자를 고른 채 배경 지우기: 바로 아래 선화가 아니라 원래 그림에 해요
    ML = AC + ".layers.map(l => l.mediaId)"; m4 = P(page, ML)
    P(page, "__potato.state.project.sel = %s.layers[3].id; __potato.emit(); __potato.run('ai.bgCut')" % AC); page.wait_for_function("%s.layers[0].mediaId !== '%s'" % (AC, m4[0]))
    assert P(page, ML)[1:] == m4[1:] and P(page, "__potato.store.history.items.at(-1).label") == '배경 지우기', (m4, P(page, ML))
    P(page, "__potato.store.undo()"); page.wait_for_function("%s.layers[0].mediaId === '%s'" % (AC, m4[0]))
    P(page, "__potato.store.undo(); __potato.store.undo(); __potato.store.undo()"); page.wait_for_timeout(150); assert P(page, KS) == ['pic', 'text'], P(page, KS)

    # 인물과 배경 나누기 뒤에는 흰칠이 인물 레이어에 이어져요 (인물을 옮기면 흰칠도 따라가요). 나눈 뒤 다시 찾아도 흰칠 자리를 그린 인물 레이어에 이어요
    LK = AC + ".layers.map(l => [l.name, l.id, l.link ? l.link.of : '', l.x])"
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.emit(); __potato.run('ai.censor')" % AC); page.wait_for_function(AC + ".layers.length === %d" % (nb + 1))
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.emit(); __potato.run('ai.bgSplit')" % AC); page.wait_for_function("__potato.store.history.items.at(-1).label === '인물과 배경 나누기'")
    L = P(page, LK); fr = [x for x in L if x[0].endswith('인물')][0]; cz = [x for x in L if x[0].endswith('흰칠')][0]; assert cz[2] == fr[1], L
    P(page, "(() => { const f = %s.layers.find(l => l.name.endsWith('인물')); f.x += 40; __potato.store.commit('시험: 인물 옮기기'); })()" % AC); page.wait_for_timeout(150)
    assert [x for x in P(page, LK) if x[0].endswith('흰칠')][0][3] == cz[3] + 40, P(page, LK)
    P(page, "__potato.store.undo()"); page.wait_for_timeout(100); nd0 = P(page, "__potato.ai.jobs.filter(j => j.title === '자동 흰칠' && j.state === 'done').length")
    P(page, "__potato.run('ai.censor')"); page.wait_for_function("n => __potato.ai.jobs.filter(j => j.title === '자동 흰칠' && j.state === 'done').length > n", arg=nd0); page.wait_for_timeout(150)
    L = P(page, LK); assert [x[2] for x in L if x[0].endswith('흰칠')] == [fr[1]], L
    P(page, "__potato.store.undo(); __potato.store.undo(); __potato.store.undo()"); page.wait_for_timeout(150); assert P(page, KS) == ['pic', 'text'], P(page, KS)

    # ---- 15) 일괄 처리의 선화: 선화 창과 같은 선 종류·진하기, 저장할 그림(흰 바탕·선만·그림 위에). 흰칠은 원래 그림에서 찾아 맨 끝에 얹어요 ----
    P(page, "__potato.settings.set('batch', { from: 'all', fmt: 'image/png', meta: 'strip', out: 'file', cz: true, review: false, size: 'long', sv: 300, grow: true, up: 2, line: 'replace' })")
    P(page, """(() => { window.BZ = []; __potato.batch.AI.cz = async c => { BZ.push([c.width, c.height]); const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; const g = m.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(c.width * .1, c.height * .1, c.width * .2, c.height * .2); return { canvas: m, found: 900 }; }; })()""")
    # 따라 하기는 그림판의 자동 흰칠은 따라 하지 않아요 (그 그림에만 맞는 자리라서. 흰칠은 그림마다 새로 찾아요)
    P(page, "__potato.run('ai.censorClear')"); nl = P(page, AC + ".layers.length"); P(page, "__potato.run('ai.censor')"); page.wait_for_function(AC + ".layers.length === %d" % (nl + 1))
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room'); P(page, "window.showDirectoryPicker = undefined")
    page.click('label:has-text("지금 그림판에서 한 일 따라 하기")'); page.wait_for_timeout(100)
    ft = page.locator('.batch-flow').inner_text(); assert nl == 2 and '따라 하기 (위 레이어 1개)' in ft, (nl, ft)   # 글자 레이어만 (흰칠 레이어는 빼고)
    page.click('label:has-text("지금 그림판에서 한 일 따라 하기")'); P(page, "__potato.store.undo(); __potato.store.undo()")
    # 가·나·가 고침(컷에서 돌려보낸 그림): '가 고침'은 12)에서 되돌린 뒤 이미지 작업실의 다시 하기 살리기(keepRedo)로 돌아와 있어요. 그 차례에 기대지 않게, 없으면 같은 그림을 넣어요
    P(page, """(async () => { const p = __potato.state.project; if (p.media.some(m => m.name === '가 고침.png' && !m.hidden)) return; const f = p.folders.find(f => f.name === '캐릭터A'), c = document.createElement('canvas'); c.width = 240; c.height = 180;
      const g = c.getContext('2d'); g.fillStyle = 'rgb(40,90,220)'; g.fillRect(0, 0, 240, 180); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 60, 60); const b = await new Promise(r => c.toBlob(r, 'image/png'));
      await __potato.store.addMedia(new File([b], '가 고침.png', { type: 'image/png' }), f.id); __potato.store.commit('시험: 가 고침'); })()""")
    page.select_option('select[data-k="from"]', label='폴더: 캐릭터A'); page.wait_for_timeout(100)
    assert '자동 흰칠 → 선화 (흰 바탕 선화, 가는 선 1.4) → 화질 2배 → 긴 쪽 300' in page.locator('.batch-flow').inner_text()
    assert page.input_value('select[data-k="lineM"]') == 'F'
    with page.expect_download() as dl: page.click('.batch-go .btn.primary')
    z = zipfile.ZipFile(dl.value.path()); assert sorted(z.namelist()) == ['캐릭터A/가 고침.png', '캐릭터A/가.png', '캐릭터A/나.png'], z.namelist()
    assert sorted(map(tuple, P(page, "BZ"))) == [(200, 260), (240, 180), (240, 180)]   # 흰칠은 원래 크기 그림에서 찾아요
    PX = "async ([b, pts]) => { const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)), m = await createImageBitmap(new Blob([u], { type: 'image/png' })), c = new OffscreenCanvas(m.width, m.height), g = c.getContext('2d'); g.drawImage(m, 0, 0); return [m.width, m.height, ...pts.map(([fx, fy]) => [...g.getImageData(Math.floor(m.width * fx), Math.floor(m.height * fy), 1, 1).data])]; }"
    zpx = lambda n, pts: page.evaluate(PX, [base64.b64encode(z.read(n)).decode(), pts])
    a = zpx('캐릭터A/가.png', [(0.11, 0.11), (0.29, 0.29), (0.32, 0.32), (0.08, 0.08), (0.7, 0.7)]); assert a[:2] == [300, 225], a
    assert white(a[2]) and white(a[3]) and a[4][0] < 40 and a[5][0] < 40 and a[6][0] < 40, a   # 흰칠은 키우고 줄인 뒤에도 제자리 (둘레는 선화: 파란 그림은 진한 선)
    b = zpx('캐릭터A/나.png', [(0.2, 0.2), (0.7, 0.7)]); assert b[:2] == [231, 300] and white(b[2]) and b[3][0] < 40, b
    # 투명 바탕 선만 + JPG → PNG로 (투명이 남게), 굵은 선. 미리 보기 창에서 정하면 일괄 처리 설정만 바뀌어요 (이미지 작업실의 선화 설정은 그대로)
    la0 = P(page, "__potato.settings.get('lineArt')")
    page.click('label:has-text("자동 흰칠")'); page.select_option('select[data-k="fmt"]', 'image/jpeg'); page.select_option('select[data-k="up"]', '0')
    page.click('.batch-room button >> text=미리 보기…'); page.wait_for_selector('.dlg >> text=이대로 쓰기'); page.wait_for_selector('.dlg .seg button >> text=그림 + 선')
    page.click('.dlg .seg button >> text=선만'); page.click('.dlg .seg button >> text=굵은 선'); page.wait_for_function("!document.querySelector('.dlg .liq-side [role=status]').textContent")
    page.click('.dlg-foot >> text=이대로 쓰기'); page.wait_for_timeout(150)
    bs = P(page, "__potato.settings.get('batch')"); assert (bs['line'], bs['lineM'], bs['lineG']) == ('layer', 'C', 1.4), bs
    assert P(page, "__potato.settings.get('lineArt')") == la0 and '선화 (투명 바탕 선만, 굵은 선 1.4)' in page.locator('.batch-flow').inner_text()
    with page.expect_download() as dl: page.click('.batch-go .btn.primary')
    z = zipfile.ZipFile(dl.value.path()); assert sorted(z.namelist()) == ['캐릭터A/가 고침.png', '캐릭터A/가.png', '캐릭터A/나.png'], z.namelist()
    a = zpx('캐릭터A/가 고침.png', [(0.1, 0.1), (0.7, 0.7)]); assert a[2][3] == 0 and a[3] == [0, 0, 0, 255], a   # 흰 곳은 투명, 선은 검게 (JPG로 두면 흰 바탕이 돼서 PNG로)
    # 선화만 하고 크기·화질은 그대로일 때도 흰칠이 맨 위에 (선화가 남긴 그리기 방식 때문에 흰칠이 그림 뒤로 숨던 것)
    P(page, "__potato.settings.set('batch', { ...__potato.settings.get('batch'), cz: true, review: false, line: 'over', size: '', up: 0, fmt: 'image/png' })"); page.keyboard.press('Alt+1'); page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room')
    assert '자동 흰칠 → 선화 (그림 위에 선 얹기, 굵은 선 1.4) → PNG' in page.locator('.batch-flow').inner_text(), page.locator('.batch-flow').inner_text()
    with page.expect_download() as dl: page.click('.batch-go .btn.primary')
    z = zipfile.ZipFile(dl.value.path()); a = zpx('캐릭터A/가.png', [(0.2, 0.2), (0.7, 0.7)]); assert a[:2] == [240, 180] and white(a[2]) and not white(a[3]), a
    P(page, "__potato.settings.set('batch', { ...__potato.settings.get('batch'), cz: false, line: '', fmt: 'image/png', from: 'all' })"); assert P(page, "__potato.cmds().some(c => c.id === 'batch.linePreview')")
    page.keyboard.press('Alt+1'); page.wait_for_timeout(100)

    # ---- 16) 제미나이 글 일의 예상 금액과 방금 쓴 금액 (대사 번역·그림 속 글자·AI로 번역·다듬기·대사 초안), 지난 기록으로 보정 ----
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200); P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(150)
    P(page, """(() => { const pg = %s; pg.els = [{ id: 'p1', type: 'panel', x: 0, y: 0, w: 800, h: 1000, mediaId: null, ix: 0, iy: 0, is: 1, bw: 0 },
      { id: 'b1', type: 'bubble', shape: 'ellipse', x: 300, y: 200, w: 240, h: 150, text: '안녕? 오늘 날씨 좋다', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3 },
      { id: 'b2', type: 'bubble', shape: 'ellipse', x: 300, y: 500, w: 240, h: 150, text: '산책 갈까?', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3 }]; __potato.store.commit('시험: 대사'); __potato.cut.pick(null);
      localStorage.removeItem('potato2.costCal'); __potato.settings.set('apiKey', 'k'); __potato.settings.set('krw', 1000); __potato.settings.set('textModel', 'gemini-2.5-flash'); window.__gf = window.fetch;
      window.fetch = async (u, o) => { if (!String(u).includes('generativelanguage')) return __gf(u, o); const b = JSON.parse(o.body), im = b.contents[0].parts.find(p => p.inlineData), sys = b.systemInstruction.parts.map(p => p.text).join(' ');
        const text = im ? (/speech bubble listed/.test(sys) ? JSON.stringify(['가', '나']) : JSON.stringify([{ box: [100, 100, 200, 400], text: 'こんにちは', translation: '안녕하세요' }])) : /Give 3 different/.test(sys) ? JSON.stringify({ options: ['짧1', '짧2', '짧3'] }) : JSON.stringify(JSON.parse(b.contents[0].parts.at(-1).text.split('\\nOther lines')[0]).map(t => 'T:' + t));
        await new Promise(r => setTimeout(r, 20));
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: im ? 3000 : 900, candidatesTokenCount: 300, thoughtsTokenCount: 2000 } }), { status: 200 }); }; })()""" % PG)
    page.wait_for_timeout(100); EST = '.dlg .api-est'; ELS = PG + '.els'
    won = lambda t: int(re.search(r'약 ([\d,]+)원', t).group(1).replace(',', ''))
    page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector(EST); e0 = page.locator(EST).inner_text()
    assert e0.startswith('예상 금액 약') and '대사 2줄' in e0 and '보정' not in e0, e0
    page.locator('.dlg label:has-text("그림 속에 그려진 글자도") input').check(); e1 = page.locator(EST).inner_text(); assert '그림 1조각' in e1 and won(e1) > won(e0), (e0, e1)
    page.click('.dlg-foot >> text=번역하기'); page.wait_for_selector('.toast >> text=대사 2줄을 번역했어요')
    t = [x for x in toasts(page) if '대사 2줄을 번역했어요' in x][-1]; assert '방금 쓴 금액 약 ' in t, t
    assert won(t.split('방금 쓴 금액')[1]) == 13, t   # 3,000·900토큰 보내고 2,300토큰씩 받으면 (100만 토큰에 0.3·2.5달러, 1달러 1,000원) 약 13원
    cal = P(page, "JSON.parse(localStorage.getItem('potato2.costCal'))"); assert sorted(r['job'] for r in cal) == ['tr', 'trImg'] and all(r['est'] > 0 and r['usd'] > 0 for r in cal), cal
    page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector(EST); assert '보정' not in page.locator(EST).inner_text(); page.click('.dlg-foot >> text=번역하기'); page.wait_for_timeout(600)
    page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector(EST); e2 = page.locator(EST).inner_text(); assert '(지난 2번 기록으로 보정)' in e2, e2
    page.click('.dlg-foot >> text=취소')
    # 보정은 0.3~4배 사이로: 지난 기록이 10배여도 4배까지만
    P(page, "localStorage.setItem('potato2.costCal', JSON.stringify([1, 2, 3].map(i => ({ t: i, job: 'tx', model: 'gemini-2.5-flash', est: 0.001, usd: 0.01 }))))")
    P(page, "__potato.cut.pick('b1')"); page.wait_for_timeout(100); page.click('.vid-side >> text=AI로 번역·다듬기…'); page.wait_for_selector(EST)
    e3 = page.locator(EST).inner_text(); assert '(지난 3번 기록으로 보정)' in e3 and '한 번 누를 때마다' in e3, e3
    P(page, "localStorage.removeItem('potato2.costCal')"); page.click('.dlg button:has-text("더 짧게")'); page.wait_for_selector('.dlg .tx-opt')
    raw = page.locator(EST).inner_text(); assert '(방금 쓴 금액 약 ' in page.locator('.dlg .tx-out').inner_text() and '보정' not in raw and abs(won(e3) - 4 * won(raw)) <= 3, (e3, raw)
    page.click('.dlg .tx-opt >> nth=0'); assert P(page, ELS + ".find(e => e.id === 'b1').text") == '짧1'
    # 대사 초안도 예상 금액을 보여 주고, 끝나면 쓴 금액을 알려요
    P(page, "__potato.run('cut.draft')"); page.wait_for_selector(EST); assert page.locator(EST).inner_text().startswith('예상 금액 약')
    page.click('.dlg-foot >> text=대사 받기'); page.wait_for_selector('.toast >> text=말풍선 2개에 대사를 채웠어요'); assert '방금 쓴 금액 약' in [x for x in toasts(page) if '말풍선 2개' in x][-1]
    assert P(page, ELS + ".filter(e => e.type === 'bubble' && e.from == null).map(e => e.text)") == ['가', '나']
    P(page, "window.fetch = window.__gf; __potato.settings.set('textModel', 'gemini-3.8-flash')")
    # AI 더빙·AI 영상의 예상 금액도 같은 일·같은 모델의 지난 기록으로 보정해요 (기록이 하나면 아직 안 해요)
    page.click('.zone-tab >> text=더빙')
    if not page.locator('.zone-body textarea[aria-label="1번 대사"]').count(): page.click('.zone-body button >> text=+ 대사 더하기')
    LN = '오늘은 정말 날씨가 좋네요. ' * 12; usd = lambda t: float(re.search(r'\(\$([\d.]+)\)', t).group(1))
    page.fill('.zone-body textarea[aria-label="1번 대사"]', LN); page.wait_for_timeout(150)
    dm = page.input_value('.zone-body select[aria-label="모델"]'); d0 = page.locator('.zone-body .api-est').inner_text(); assert '예상 금액 약' in d0 and '보정' not in d0, d0
    CAL = "(([job, model, n]) => { localStorage.setItem('potato2.costCal', JSON.stringify(Array.from({ length: n }, (_, i) => ({ t: i, job, model, est: 0.001, usd: 0.002 })))); })"
    page.evaluate(CAL, ['dub', dm, 1]); page.fill('.zone-body textarea[aria-label="1번 대사"]', LN + '!'); page.wait_for_timeout(150); assert '보정' not in page.locator('.zone-body .api-est').inner_text()
    page.evaluate(CAL, ['dub', dm, 3]); page.fill('.zone-body textarea[aria-label="1번 대사"]', LN); page.wait_for_timeout(150)
    d1 = page.locator('.zone-body .api-est').inner_text(); assert '(지난 3번 기록으로 보정)' in d1 and abs(usd(d1) - 2 * usd(d0)) <= 0.0003, (d0, d1)
    page.evaluate(CAL, ['video', 'gemini-omni-1.1-flash', 2]); P(page, "__potato.settings.set('vid', { ...(__potato.settings.get('vid') || {}), model: 'gemini-omni-1.1-flash' })")
    P(page, "__potato.run('ai.video')"); page.wait_for_selector('.dlg[aria-label="AI 영상"]'); v1 = page.locator('.dlg .api-est').inner_text(); assert '(지난 2번 기록으로 보정)' in v1 and '8초 기준' in v1, v1
    page.keyboard.press('Escape'); P(page, "localStorage.removeItem('potato2.costCal')")

    # ---- 17) 검수: 찾는 동안에는 내보내지 않고, 멈추면 찾지 못한 그림판이 '!'로 남아 내보낼 때 물어요 ----
    RUNID = "__potato.ai.jobs.find(j => j.key === 'czTabs' && j.state === 'run').id"
    def czend(page, jid): page.wait_for_function("id => (j => j && j.state !== 'run')(__potato.ai.jobs.find(j => j.id === id))", arg=jid, timeout=20000); page.wait_for_timeout(150)
    page.keyboard.press('Alt+1'); page.wait_for_timeout(150)
    P(page, "(() => { const p = __potato.state.project; p.canvases = []; p.activeCanvas = null; __potato.store.commit('시험: 비우기'); __potato.image.openMedias(['가.png', '나.png', '다.png'].map(n => p.media.find(m => m.name === n).id)); })()")
    page.wait_for_function(CVS + ".length === 3"); P(page, "F.miss = -1; F.delay = 1500; F.calls = []; window.showDirectoryPicker = undefined")
    P(page, "__potato.run('ai.censorAll')"); page.wait_for_function("__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'run')"); JID = P(page, RUNID)
    assert P(page, CVS + ".map(c => c.czr)") == [{'ok': False, 'hit': False, 'none': True}] * 3   # 찾기 전 표시
    P(page, "__potato.run('file.exportDlg', 'all')"); page.wait_for_selector('.dlg >> text=그림판 내보내기'); page.click('.dlg-foot >> text=내보내기')
    page.wait_for_selector('.dlg >> text=자동 흰칠을 찾는 중이에요'); assert '3개(가, 나, 다)는 아직 자동 흰칠을 찾고 있어요' in page.locator('.dlg .dlg-text').inner_text()
    page.click('.dlg-foot >> text=닫기'); assert '가릴 곳을 찾는 중이에요' in page.locator('.czr-strip').inner_text()
    page.wait_for_function("__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'run' && j.text.startsWith('2 / 3'))", timeout=10000)
    page.click('.st-job >> text=멈추기'); czend(page, JID)
    st = P(page, CVS + ".map(c => c.czr)"); assert st == [{'ok': False, 'hit': True}, {'ok': False, 'hit': False, 'none': True}, {'ok': False, 'hit': False, 'none': True}], st
    assert any('찾지 못한 그림판 2개는 탭에 !로 남겨 두었어요' in t for t in toasts(page)), toasts(page)
    assert [t.inner_text() for t in page.locator('.doc-tab-name').all()] == ['•가', '!나', '!다'] and '못 찾음·안 찾음 2개' in page.locator('.czr-strip').inner_text()
    P(page, "__potato.run('file.exportDlg', 'all')"); page.wait_for_selector('.dlg >> text=그림판 내보내기'); page.click('.dlg-foot >> text=내보내기')
    page.wait_for_selector('.dlg >> text=확인하지 않은 그림판이 있어요'); assert '2개는 찾기 전에 멈춰서 흰칠이 없어요' in page.locator('.dlg .dlg-text').inner_text(); page.click('.dlg-foot >> text=취소')
    P(page, "__potato.image.showCanvas(%s[1].id)" % CVS); page.wait_for_timeout(100); assert '찾기 전에 멈췄어요' in page.locator('.czr-strip').inner_text()
    P(page, "F.delay = 40"); P(page, "__potato.image.showCanvas(%s[0].id)" % CVS); page.wait_for_timeout(100)
    # 따로 움직이던 예전 흰칠을 옮겨 둔 채 다시 찾아도: 새 흰칠은 원래 그림 자리에 다시 붙고, 원래 그림은 움직이지 않아요 (가린 곳이 드러나지 않게)
    P(page, "(() => { const c = %s; __potato.state.project.sel = c.layers[1].id; __potato.emit(); })()" % AC); P(page, "__potato.run('layer.aiLink')")
    P(page, "(() => { const c = %s; c.layers[1].x += 100; __potato.store.commit('시험: 흰칠만 옮기기'); })()" % AC); page.wait_for_timeout(100); assert not white(P(page, FLAT + "(0.2, 0.2)"))
    def refind(page):   # 검토 줄의 다시 찾기가 끝날 때까지 (작업 목록은 12개까지라 수를 세지 않고 새 작업을 봐요)
        prev = P(page, "(__potato.ai.jobs[0] || {}).id"); page.locator('.czr-strip >> text=다시 찾기').click()
        page.wait_for_function("p => (j => j && j.id !== p && j.title === '자동 흰칠' && j.state !== 'run')(__potato.ai.jobs[0])", arg=prev); page.wait_for_timeout(150)
    refind(page)
    assert P(page, AC + ".layers.map(l => [l.x, !!(l.link && !l.link.free)])") == [[0, False], [0, True]] and white(P(page, FLAT + "(0.2, 0.2)"))
    # 검토 줄에서 손으로 고친 흰칠을 다시 찾으면 알려 줘요
    focus(page); page.keyboard.press('b'); drag(page, (0.5, 0.6), (0.8, 0.6)); page.wait_for_function("(l => l.mediaId !== l.czAi)(%s.layers[1])" % AC)
    refind(page); wait_toast(page, '손으로 고친 곳이 있었는데 새 결과에는 들어 있지 않아요')
    # 옆 패널(레이어)의 Enter는 그 패널 것이고, 자르기 도구의 Enter는 자르기예요 (확인 끝이 아니에요)
    P(page, "__potato.run('tool.move')"); assert P(page, AC + ".czr.ok") is False
    page.locator('.layer').first.focus(); page.keyboard.press('Enter'); page.wait_for_timeout(100); assert P(page, AC + ".czr.ok") is False and P(page, AT) == 0
    P(page, "__potato.run('tool.crop')"); focus(page); page.keyboard.press('Enter'); page.wait_for_timeout(150); assert P(page, AC + ".czr.ok") is False
    P(page, "__potato.run('tool.move')"); focus(page); page.keyboard.press('Enter'); page.wait_for_timeout(150); assert P(page, CVS + "[0].czr.ok") is True
    # 일괄 처리의 '그림판으로 열어서 검토하기': 찾는 동안에는 '일괄 처리 마저 하기'가 잠기고, 멈춰서 못 찾은 그림판은 물어봐요
    P(page, "__potato.run('ai.czClear'); (() => { const p = __potato.state.project; p.canvases = []; p.activeCanvas = null; __potato.store.commit('시험: 비우기'); })()")
    P(page, """(() => { __potato.batch.AI.cz = async (c, j) => { for (let t = 0; t < 15; t++) { if (j && j.stop) throw new Error('stop'); await new Promise(r => setTimeout(r, 100)); } const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; m.getContext('2d').fillStyle = '#fff'; m.getContext('2d').fillRect(0, 0, 9, 9); return { canvas: m, found: 9 }; }; })()""")
    P(page, "__potato.settings.set('batch', { from: 'all', fmt: 'image/png', meta: 'strip', out: 'file', cz: true, review: true, revIn: 'tabs', size: '', up: 0, line: '' })")
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room'); page.select_option('select[data-k="from"]', label='폴더: 캐릭터A'); page.wait_for_timeout(100)
    # 이미지 작업실의 열린 그림판 모두 자동 흰칠이 도는 동안에는 그림판으로 열지 않아요 (흰칠 없이 열린 채 남지 않게)
    P(page, "__potato.image.openMedias([__potato.state.project.media.find(m => m.name === '다.png').id]); F.delay = 3000"); P(page, "(() => { __potato.ai.aiHooks.czr.censorTabs(__potato.state.project.canvases.map(c => c.id)); })()")
    page.wait_for_function("__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'run')"); JID = P(page, RUNID); page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room'); page.click('.batch-go .btn.primary'); wait_toast(page, '끝난 뒤에 다시 시작해 주세요')
    assert P(page, CVS + ".length") == 1; P(page, "__potato.ai.stopJob(__potato.ai.jobs.find(j => j.id === %r))" % JID); czend(page, JID)
    P(page, "(() => { const p = __potato.state.project; p.canvases = []; p.activeCanvas = null; __potato.store.commit('시험: 비우기'); F.delay = 40; })()")
    page.click('.batch-go .btn.primary'); page.wait_for_function(CVS + ".length === 3 && __potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'run')"); JID = P(page, RUNID)
    FT = "(() => { const c = __potato.cmds().find(c => c.id === 'batch.finishTabs'); return !c.enabled || c.enabled(); })()"
    assert P(page, FT) is False and P(page, "__potato.run('batch.finishTabs')") is False
    page.wait_for_function("__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'run' && j.text.startsWith('2 / 3'))", timeout=10000); page.click('.st-job >> text=멈추기'); czend(page, JID)
    assert P(page, FT) is True and P(page, CVS + ".map(c => !!c.czr.none)") == [False, True, True]
    P(page, "__potato.run('batch.finishTabs')"); page.wait_for_selector('.dlg >> text=확인하지 않은 그림판이 있어요'); page.click('.dlg-foot >> text=취소')
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room'); page.click('.batch-room button >> text=그만두기'); page.keyboard.press('Alt+1'); page.wait_for_timeout(100)
    assert P(page, "__potato.run('ai.czClear')") is True and page.locator('.czr-strip').count() == 0
    # 일괄 처리에서 배경을 지우면 인물 가장자리처럼 반쯤 비치는 곳도 흰칠 색으로 덮어요 (자른 흰칠만 얹으면 그 아래 그림이 비쳐 보여요)
    P(page, """(() => { window.__bm = __potato.batch.AI.mask; __potato.batch.AI.mask = async c => { const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; const g = m.getContext('2d'); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(0, 0, m.width, m.height); return m; };
      __potato.batch.AI.cz = async c => { const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; const g = m.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(c.width * .1, c.height * .1, c.width * .2, c.height * .2); return { canvas: m, found: 9 }; }; })()""")
    P(page, "__potato.settings.set('batch', { from: 'all', fmt: 'image/png', meta: 'strip', out: 'file', cz: true, review: false, bg: true, size: '', up: 0, line: '' })")
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room'); page.select_option('select[data-k="from"]', label='폴더: 캐릭터A'); page.wait_for_timeout(100)
    with page.expect_download() as dl: page.click('.batch-go .btn.primary')
    z = zipfile.ZipFile(dl.value.path()); a = zpx('캐릭터A/가.png', [(0.2, 0.2), (0.7, 0.7)]); P(page, "(() => { __potato.batch.AI.mask = window.__bm; })()")
    assert a[2][:3] == [255, 255, 255] and 120 <= a[2][3] <= 200 and 100 <= a[3][3] < 140 and a[3][:3] != [255, 255, 255], a
    # 컷 작업실: 같은 컷 그림에 배경 지우기를 두 번 눌러도 한 번만, 고친 그림판을 연 뒤 컷 그림이 바뀌었으면 물어봐요. 이미지 작업실 것은 어디서 하는지 알려요
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200); P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(150); mid2 = P(page, "__potato.state.project.media.find(m => m.name === '나.png').id")
    P(page, "(() => { const p = %s; p.els = [{ id: 'k2', type: 'panel', x: 40, y: 40, w: 300, h: 200, mediaId: '%s', ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }]; __potato.store.commit('시험: 컷'); __potato.cut.pick('k2'); })()" % (PG, mid2))
    assert T('ai.censorAll')[0].endswith('(이미지 작업실에서)') and T('ai.toCut') == ['컷으로 돌려보내기 (이미지 작업실에서)', False]
    assert '이 컷의 그림에 해요' in page.locator('.vid-side').inner_text()
    P(page, "__potato.run('ai.bgCut'); __potato.run('ai.bgCut')"); page.wait_for_function(PG + ".els[0].layers && " + PG + ".els[0].layers.length === 1"); page.wait_for_timeout(600)
    assert P(page, PG + ".els[0].layers.length") == 1
    page.locator('.vid-side .el-name >> text=바탕').click(); ncv = P(page, CVS + ".length"); P(page, "__potato.run('ai.cutEdit')"); page.wait_for_function("__potato.settings.get('room') === 'image' && %s.length === %d" % (CVS, ncv + 1))
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200); P(page, "__potato.cut.pick('k2')"); page.wait_for_timeout(100); page.locator('.vid-side .el-name >> text=바탕').click(); m0 = P(page, PG + ".els[0].mediaId")
    page.locator('.vid-side button >> text=화질 2배').click(); page.wait_for_function("%s.els[0].mediaId !== '%s'" % (PG, m0))
    P(page, "__potato.run('ai.cutEdit')"); page.wait_for_selector('.dlg >> text=그 뒤에 컷 속 그림이 바뀌었어요'); page.click('.dlg-foot >> text=지금 그림으로 새로 열기')
    page.wait_for_function("__potato.settings.get('room') === 'image' && %s.length === %d" % (CVS, ncv + 2)); assert P(page, "[%s.w, %s.h]" % (AC, AC)) == [400, 520]
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200); P(page, "__potato.cut.pick('k2')"); page.wait_for_timeout(100); page.locator('.vid-side .el-name >> text=바탕').click()
    P(page, "__potato.run('ai.cutEdit')"); page.wait_for_function("__potato.settings.get('room') === 'image'"); page.wait_for_timeout(100); assert P(page, CVS + ".length") == ncv + 2 and page.locator('.dlg').count() == 0   # 바뀐 그림으로 연 것이 있으면 바로 그리로
    # 대사 번역 창에 'null' 글자가 나오지 않아요
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200); P(page, "__potato.cut.pick(null); __potato.settings.set('apiKey', 'k')"); page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector('.dlg >> text=대사 번역')
    assert 'null' not in page.locator('.dlg').inner_text(); page.click('.dlg-foot >> text=취소')

    assert not errs, errs

    # ---- 최종 검수: AI 일꾼은 쉬면(1분 반) 또는 작업을 바꾸면 모델을 내려놓아요, 'AI 메모리 비우기', 더빙의 설정 문제는 대사 줄 탓이 아니에요,
    #      그림판에서 검토하던 일괄 처리는 작업에 저장돼서 다시 열어도 '마저 하기'가 이어져요 ----
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.clock.install(); page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.ai && __potato.store && __potato.video")
    P(page, FAKE); FREE = "__potato.cmds().find(c => c.id === 'ai.free')"
    P(page, "__potato.ai.aiLoad('isnet')"); page.wait_for_function("__potato.ai.aiHeld()")
    assert P(page, FREE + ".enabled()") is True
    page.clock.run_for('01:00'); assert P(page, "__potato.ai.aiHeld()") is True
    page.clock.run_for('00:35'); page.wait_for_function("!__potato.ai.aiHeld()")   # 90초 동안 새 일이 없으면 내려놓아요
    P(page, "__potato.ai.aiLoad('isnet')"); page.wait_for_function("__potato.ai.aiHeld()")
    P(page, "__potato.store.newCanvas('시험', 64, 64); __potato.store.commit('그림판')")   # 빈 작업은 새 작업으로 다시 써서(같은 작업) 무언가 넣어 둬요
    pid = P(page, "__potato.state.project.id"); assert P(page, "__potato.store.newProject('다른 작업').then(() => __potato.state.project.id)") != pid
    page.clock.run_for('00:01'); assert P(page, "__potato.ai.aiHeld()") is True; page.clock.run_for('00:03'); page.wait_for_function("!__potato.ai.aiHeld()")   # 작업을 바꾸면 3초쯤 뒤에
    P(page, "__potato.ai.aiLoad('isnet')"); page.wait_for_function("__potato.ai.aiHeld()"); P(page, "__potato.run('ai.free')"); page.wait_for_function("!__potato.ai.aiHeld()")
    assert P(page, FREE + ".enabled()") is False
    ctx.close()
    # 더빙: API 키가 없으면 그것만 알려요 (대사 줄을 빨갛게 하지 않고, AI 작업에도 '끝났어요'가 아니라 실패로)
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.add_init_script("(() => { const of = window.fetch; window.fetch = (u, o) => /generativelanguage|googleapis/.test(String(u)) ? Promise.resolve(new Response(JSON.stringify({ error: { message: 'mock' } }), { status: 400 })) : of(u, o); })()")   # 진짜 API로는 보내지 않아요
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.ai && __potato.store && __potato.video")
    P(page, "__potato.settings.set('apiKey', '')"); page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.click('.zone-tab >> text=더빙'); page.wait_for_selector('.zone-body .dub'); page.fill('.zone-body textarea[aria-label="1번 대사"]', '안녕')
    page.click('.zone-body [data-dub="go"]'); page.wait_for_function("__potato.ai.jobs.some(j => j.title === '더빙' && j.state !== 'run')"); page.wait_for_timeout(200)
    ts = ' '.join(P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)"))
    assert 'API 키' in ts and '빨간 줄' not in ts, ts
    assert P(page, "__potato.ai.jobs.find(j => j.title === '더빙').state") == 'err'
    assert '못 만듦' not in ' '.join(page.locator('.zone-body .dub').all_inner_texts())
    ctx.close()
    # 일괄 처리의 그림판 검토: 기다리는 일이 작업에 저장돼서, 다시 켜도 '일괄 처리 마저 하기'와 일괄 처리 작업실의 줄이 이어져요. '그만두기'로 지워요
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.batch")
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(FILES[:1]); page.wait_for_function("__potato.state.project.media.length === 1")
    P(page, "__potato.image.openMedias([__potato.state.project.media[0].id])"); page.wait_for_function(CVS + ".length === 1")
    P(page, "(() => { const p = __potato.state.project; __potato.store.patchMedia(null, { batchPark: { o: { out: 'file', fmt: 'same', meta: 'strip', line: 'replace', size: 'long', sv: 1024 }, name: '검토 시험', items: [{ cid: p.canvases[0].id, mid: p.media[0].id }] } }); })()")
    P(page, "__potato.store.saveNow()"); page.wait_for_timeout(300); page.reload(); page.wait_for_function("window.__potato && __potato.store && __potato.batch && __potato.state.project.canvases.length === 1")
    page.wait_for_function("__potato.cmds().find(c => c.id === 'batch.finishTabs').enabled()")
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room >> text=그림판 1개에서 자동 흰칠을 검토하는 중이에요')
    assert P(page, "__potato.state.project.batchPark.o.sv") == 1024 and P(page, "__potato.state.project.batchPark.o.snap") is None
    page.click('.batch-room button >> text=그만두기'); page.wait_for_timeout(200)
    assert P(page, "__potato.state.project.batchPark") is None and P(page, "__potato.cmds().find(c => c.id === 'batch.finishTabs').enabled()") is False
    ctx.close()
    br.close()
print('통과')
