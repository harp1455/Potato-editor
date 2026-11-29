# AI 도구 시험 3 (팩 없이, 흉내 낸 AI로): 상태 줄의 도는 AI 일·멈추기·다시 하기, 시간 제한과 CPU로 물러나기,
#   알아듣기 쉬운 오류 문구·깨진 팩 다시 받기, 팩 받기 한 번만·그만 받기, 화질 2배(큰 그림), 인물 나누기 점수순, 도는 동안 되돌리기 쉬기(NovelAI 포함)
#   python3 -I tests/ai3.py [캡처 폴더]
import base64, io, os, struct, sys, tempfile, zipfile, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')
D = tempfile.mkdtemp(); SRC = os.path.join(D, '블록.png')
open(SRC, 'wb').write(png_bytes(256, 320, lambda x, y: ((x // 8 * 37) % 256, (y // 8 * 53) % 256, 120, 255)))   # 8칸마다 색이 바뀌는 블록
zb = io.BytesIO(); z = zipfile.ZipFile(zb, 'w', zipfile.ZIP_STORED); z.writestr('image_0.png', png_bytes(64, 80, lambda x, y: (250, 80, 80, 255))); z.close()
NAI_ZIP = base64.b64encode(zb.getvalue()).decode()
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
L0 = "__potato.state.project.canvases[0].layers"
# 흉내 낸 AI: 화질은 가까운 점으로 4배, 인물 윤곽은 모두 1, 인물 나누기는 F.people. F.hang = 한 번 멈추기, F.fail = 오류 내기
FAKE = """(() => { window.F = { calls: [], hang: {}, fail: {}, delay: 0 };
  __potato.ai.aiFake(async m => {
    const k = m.t + ':' + (m.key || ''); F.calls.push({ t: m.t, key: m.key, device: m.device });
    if (F.hang[k]) { F.hang[k]--; return new Promise(() => {}); }
    if (F.fail[k]) throw new Error(F.fail[k]);
    if (F.delay) await new Promise(r => setTimeout(r, F.delay));
    if (m.t === 'init') { F.ep = m.device === 'cpu' ? 'wasm' : 'webgpu'; return { ep: F.ep, threads: 1 }; }   // 그래픽카드가 있는 PC처럼
    if (m.t === 'load') return { ep: F.ep };
    if (m.t === 'run' && m.key === 'isnet') return { data: new Float32Array(m.dims[2] * m.dims[3]).fill(1), dims: [1, 1, m.dims[2], m.dims[3]] };
    if (m.t === 'run') { const th = m.dims[2], tw = m.dims[3], n = th * tw, RW = tw * 4, RH = th * 4, RN = RW * RH, o = new Float32Array(3 * RN);
      for (let c = 0; c < 3; c++) for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) o[c * RN + y * RW + x] = m.data[c * n + (y >> 2) * tw + (x >> 2)];
      return { data: o, dims: [1, 3, RH, RW] }; }
    if (m.t === 'run2' && m.key === 'people') return { out: F.people };
    throw new Error('흉내 못 냄 ' + k);
  }); })()"""
# 시험용 팩: 크기만 맞춘 빈 파일 (흉내 낸 AI는 팩을 읽지 않아요)
PUT = "(async ids => { const P = __potato.packs; for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
toasts = lambda page: [t.inner_text() for t in page.locator('.toast').all()]
def wait_toast(page, text, ms=8000):
    page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    page.wait_for_function("__potato.ai && __potato.packs && __potato.store")
    P(page, PUT % "['czWasm', 'czM_sr4', 'czM_sr6']"); P(page, FAKE)
    P(page, "__potato.ai.AI_LIMIT.grace = 400")
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(SRC); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1")
    assert page.locator('.zone-tab[data-panel="jobs"]').count() == 0   # 이미지 작업실 기본 배치에는 AI 작업 패널이 없어요

    # 1) 화질 2배: 상태 줄에 '도는 AI 일'이 보이고, 도는 동안 되돌리기는 쉬어요. 같은 일을 또 누르면 다시 시작하지 않아요
    P(page, "F.delay = 700")
    page.click('.mb-item >> text=AI'); page.click('.menu >> text=화질 2배로 키우기 (빠르게)')
    page.wait_for_selector('.status .st-job'); chip = page.locator('.status .st-job').inner_text()
    assert '화질 2배로 키우기 (빠르게)' in chip and '%' in chip and '멈추기' in chip, chip
    shot(page, '01-status-job')
    P(page, "document.activeElement && document.activeElement.blur()"); h0 = P(page, "__potato.store.history.at")
    page.keyboard.press('Control+z'); wait_toast(page, '끝난 뒤에 되돌릴 수 있어요'); assert P(page, "__potato.store.history.at") == h0
    P(page, "__potato.run('ai.up2f')"); wait_toast(page, '벌써 하고 있어요')
    assert P(page, "__potato.ai.jobs.filter(j => j.state === 'run').length") == 1
    page.click('.status .st-job button >> nth=0'); page.wait_for_selector('.zone-tab[data-panel="jobs"].on')   # 누르면 AI 작업 패널이 열려요
    page.wait_for_selector('.job.run')
    page.wait_for_function("__potato.ai.jobs[0].state === 'done'", timeout=20000)
    m = P(page, "(() => { const l = %s[0], m = __potato.state.project.media.find(m => m.id === l.mediaId); return { w: m.w, h: m.h, scale: l.scale }; })()" % L0)
    assert m['w'] == 512 and m['h'] == 640, m
    assert page.locator('.status .st-job').count() == 0
    # 2배 결과는 블록 색 그대로 (조각 사이에 빈틈·이음매 없이)
    px = P(page, """(async () => { const l = %s[0], b = await __potato.store.ensureBitmap(l.mediaId), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d'); g.drawImage(b, 0, 0);
      const d = g.getImageData(0, 0, b.width, b.height).data, bad = []; for (const [x, y] of [[8, 8], [264, 264], [248, 248], [504, 632], [136, 520], [264, 8], [8, 504]]) { const o = (y * b.width + x) * 4, sx = x >> 1, sy = y >> 1, e = [(sx >> 3) * 37 %% 256, (sy >> 3) * 53 %% 256, 120];
        if (Math.abs(d[o] - e[0]) > 6 || Math.abs(d[o + 1] - e[1]) > 6 || Math.abs(d[o + 2] - e[2]) > 4 || d[o + 3] !== 255) bad.push([x, y, [...d.slice(o, o + 4)], e]); } return bad; })()""" % L0)
    assert not px, px
    P(page, "F.delay = 0"); page.keyboard.press('Control+z'); assert P(page, "__potato.state.project.media.find(m => m.id === %s[0].mediaId).w" % L0) == 256

    # 2) 큰 그림(NAI 2배 그림 1664×2432)도 2배는 키워요. 4배는 알아듣기 쉬운 말로 거절해요
    big = P(page, "(async () => { const c = document.createElement('canvas'); c.width = 1664; c.height = 2432; const g = c.getContext('2d'); g.fillStyle = '#3080c0'; g.fillRect(0, 0, 1664, 2432); const r = await __potato.ai.upscale(c, 2, 'sr4'); const d = r.getContext('2d').getImageData(3000, 4800, 1, 1).data; return [r.width, r.height, [...d]]; })()")
    assert big[0] == 3328 and big[1] == 4864 and big[2] == [48, 128, 192, 255], big
    e4 = P(page, "(async () => { const c = document.createElement('canvas'); c.width = 1664; c.height = 2432; try { await __potato.ai.upscale(c, 4, 'sr4'); return ''; } catch (e) { return e.message; } })()")
    assert '4배로 키우면' in e4 and '2배로 해 보세요' in e4, e4

    # 3) 멈추기: 누르자마자 '멈추는 중'이 보이고, 모델이 멈춰 있어도 잠깐 뒤 일꾼을 끊어서 끝나요. 결과는 넣지 않아요
    P(page, "F.hang['run:sr6'] = 1"); h0 = P(page, "__potato.store.history.items.length")
    P(page, "__potato.run('ai.up4')"); page.wait_for_function("F.calls.some(c => c.t === 'run' && c.key === 'sr6')")
    page.click('.status .st-job button >> text=멈추기')
    assert '멈추는 중' in page.locator('.status .st-job').inner_text()
    page.wait_for_function("__potato.ai.jobs[0].state === 'stop'", timeout=5000)
    assert P(page, "__potato.store.history.items.length") == h0 and P(page, "__potato.state.project.media.find(m => m.id === %s[0].mediaId).w" % L0) == 256
    page.wait_for_selector('.job.stop >> text=다시 하기'); shot(page, '02-stopped')
    page.click('.job.stop >> text=다시 하기'); page.wait_for_function("__potato.ai.jobs[0].state === 'done' && __potato.ai.jobs[0].title === '화질 4배로 키우기'", timeout=20000)
    assert P(page, "__potato.state.project.media.find(m => m.id === %s[0].mediaId).w" % L0) == 1024   # 일꾼을 새로 만들어 다시 했어요
    page.keyboard.press('Control+z')

    # 4) 모델 올리기가 멈추면 시간 제한 뒤 CPU로 물러나 다시 해요 (8.x처럼). 끝나면 까닭을 알려요
    P(page, "__potato.ai.AI_LIMIT.load = 300; __potato.ai.aiReset(); F.calls = []; F.hang['load:sr4'] = 1")
    P(page, "__potato.run('ai.up2f')"); page.wait_for_function("__potato.ai.jobs[0].state === 'done'", timeout=20000)
    inits = P(page, "F.calls.filter(c => c.t === 'init').map(c => c.device)"); assert inits == ['auto', 'cpu'] and P(page, "__potato.ai.aiDevice()") == 'CPU', inits
    wait_toast(page, 'CPU로 바꿔 다시 했어요'); page.keyboard.press('Control+z')
    P(page, "__potato.ai.AI_LIMIT.load = 120000")

    # 5) 오류 문구: 날것 대신 할 일을 알려 줘요. 실패한 일은 '다시 하기'로 다시 해요
    P(page, "F.fail['run:sr4'] = 'RangeError: Array buffer allocation failed'"); P(page, "__potato.run('ai.up2f')")
    wait_toast(page, '메모리가 모자라서'); assert P(page, "__potato.ai.jobs[0].state") == 'err'
    P(page, "F.fail['run:sr4'] = 'boom 42'"); P(page, "__potato.run('ai.up2f')"); wait_toast(page, '(boom 42)')
    assert '처리하지 못했어요' in P(page, "__potato.ai.jobs[0].text")
    P(page, "delete F.fail['run:sr4']"); page.locator('.job.err >> text=다시 하기').first.click(); page.wait_for_function("__potato.ai.jobs[0].state === 'done'", timeout=20000); page.keyboard.press('Control+z')
    T = lambda m: P(page, "__potato.ai.aiErrText(new Error(%r))" % m)
    assert T('nopack:bg') == 'AI 배경 지우기 팩이 없어요. 설정 > AI 팩에서 받거나 넣어 주세요.', T('nopack:bg')
    assert T('badpack:czM_isnet').startswith('AI 배경 지우기 팩 파일이 깨져 있어요') and '처리 장치를 CPU만으로' in T('timeout') and '그래픽카드에서' in T('GPUDevice was lost') and T('stop') == ''
    # 크기만 맞고 내용이 깨진 팩: 풀 때 '깨진 팩'으로 알아봐요
    assert P(page, "__potato.packs.packBytes('czM_sr6').then(() => '', e => e.message)") == 'badpack:czM_sr6'
    # 모델 올리기에서 깨진 것이 드러나면: 그 파일을 지우고, 받는 창에서 까닭과 함께 파일마다 바로 받는 링크를 보여 줘요
    P(page, "F.fail['load:sr6'] = \"Can't create a session. Failed to load model because protobuf parsing failed.\"; __potato.ai.aiReset()")
    P(page, "__potato.run('ai.up4')"); page.wait_for_selector('.dlg >> text=AI 팩 넣기')
    txt = page.locator('.dlg').inner_text(); assert '깨진 파일은 지웠어요' in txt and 'AI 화질 키우기 팩' in txt, txt
    href = page.locator('.dlg .pack-files a').first.get_attribute('href'); assert href.endswith('/realesrgan-anime-6b.onnx.gz') and '/releases/download/' in href, href
    assert P(page, "__potato.packs.missingFiles(['czM_sr6']).then(m => m.length)") == 1
    # 받은 파일을 창에 끌어다 놓으면 넣어요 (맞지 않는 파일은 알려 줘요)
    P(page, """(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(10)], 'realesrgan-anime-6b.onnx.gz')); const b = document.querySelector('.dlg .pack-drop');
      b.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); b.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()""")
    page.wait_for_selector('.dlg >> text=맞는 팩 파일이 아니거나'); shot(page, '03-pack-insert')
    page.click('.dlg-foot >> text=닫기'); P(page, "delete F.fail['load:sr6']")

    # 6) 팩 받기: 같은 파일은 한 번만 받고(두 기능이 같이 기다려요), 그만 받을 수 있어요. 실패는 까닭별로 알려요
    P(page, """(() => { window.FN = { n: 0, aborted: 0 }; const of = window.fetch; window.fetch = (u, o = {}) => { if (!String(u).includes('/packs/')) return of(u, o); FN.n++;
      if (FN.mode === 'hang') return new Promise((res, rej) => o.signal.addEventListener('abort', () => { FN.aborted++; rej(new DOMException('그만', 'AbortError')); }));
      return new Promise(r => setTimeout(() => r(new Response('', { status: 404 })), 300)); }; })()""")
    two = P(page, "Promise.all([__potato.packs.packGet(['czM_tdet']).catch(e => e.message), __potato.packs.packGet(['czM_tdet']).catch(e => e.message)])")
    assert two == ['HTTP 404', 'HTTP 404'] and P(page, "FN.n") == 1, (two, P(page, "FN.n"))
    assert '받는 곳이 파일을 주지 않았어요' in P(page, "__potato.packs.packErrText(new Error('HTTP 404'))")
    assert '저장할 자리가 모자라요' in P(page, "__potato.packs.packErrText(new Error('os error 112: There is not enough space on the disk'))")
    assert '쓸 수 없어요' in P(page, "__potato.packs.packErrText(new Error('Access is denied. (os error 5)'))")
    ab = P(page, "(async () => { FN.mode = 'hang'; const c = new AbortController(), p = __potato.packs.packGet(['czM_tdet'], null, c.signal).catch(e => e.name); await new Promise(r => setTimeout(r, 200)); const busy = __potato.packs.packsInFlight(['czM_tdet']).length; c.abort(); return [await p, busy]; })()")
    assert ab == ['AbortError', 1] and P(page, "FN.aborted") == 1, ab
    page.wait_for_function("__potato.packs.packsInFlight(['czM_tdet']).length === 0")

    # 7) 처리 장치: 설정 > AI 팩에서 'CPU만'을 고르면 다음부터 CPU로 해요
    page.keyboard.press('Control+,'); page.click('.set-tab >> text=AI 팩'); page.wait_for_selector('text=처리 장치')
    page.click('label.choice-item >> text=CPU만'); assert P(page, "__potato.settings.get('aiDevice')") == 'cpu'
    assert 'undefined' not in page.locator('.dlg').inner_text()
    # HTML판: 팩마다 '넣기'를 누르면 그 팩 파일을 하나씩 받는 링크와 끌어 놓을 자리가 있는 창이 떠요
    page.click('.pack:has-text("AI 배경 지우기 팩") >> text=넣기'); page.wait_for_selector('.dlg >> text=AI 배경 지우기 팩을 넣어요')
    assert page.locator('.dlg .pack-files a[href$="/anime-seg-isnetis.onnx.gz"]').count() == 1
    page.keyboard.press('Escape'); page.wait_for_selector('.dlg >> text=AI 팩 넣기', state='detached'); shot(page, '05-settings')
    page.keyboard.press('Escape'); P(page, "F.calls = []; __potato.run('ai.up2f')"); page.wait_for_function("__potato.ai.jobs[0].state === 'done'", timeout=20000)
    assert P(page, "F.calls.find(c => c.t === 'init').device") == 'cpu'
    page.keyboard.press('Control+z'); P(page, "__potato.settings.set('aiDevice', 'auto')")

    # 8) 도는 사이 레이어를 지우면 결과를 엉뚱한 데 넣지 않고 알려 줘요
    P(page, "F.delay = 200; __potato.run('ai.up2f')"); page.wait_for_selector('.status .st-job')
    P(page, "__potato.run('layer.delete')"); wait_toast(page, '그 사이 그림판이나 레이어가 바뀌어서', 20000)
    assert P(page, L0 + ".length") == 0 and P(page, "__potato.store.history.items.at(-1).label") == '레이어 지우기'
    P(page, "F.delay = 0"); page.keyboard.press('Control+z'); assert P(page, L0 + ".length") == 1

    # 9) 인물별로 나누기: 점수가 높은 후보부터 봐요 (앞쪽의 자신 없는 작은 후보 70개에 가려지지 않게)
    ppl = P(page, """(async () => { const S = 640, Pp = []; for (const st of [8, 16, 32]) { const m = S / st; for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) Pp.push([x * st, y * st, st]); }
      const N = Pp.length, sc = new Float32Array(N), bx = new Float32Array(N * 4), kr = new Float32Array(N * 169), mf = new Float32Array(8 * 80 * 80);
      for (let i = 0; i < 70; i++) { sc[i] = 0.25; const px = Pp[i][0]; bx.set([px, 0, 640 - px, 640], i * 4); kr[i * 169 + 168] = 1; }   // 그림 전체를 한 덩어리로 본 자신 없는 후보들
      const A = 8000 + 10 * 20 + 10, B = A - 1;   // 큰 칸(32)의 두 사람: 왼쪽 반, 오른쪽 반
      sc[A] = 0.9; bx.set([320, 320, 0, 320], A * 4); kr[A * 169] = 1; kr[A * 169 + 80] = 1; kr[A * 169 + 144] = 1; kr[A * 169 + 168] = -1e-4;
      sc[B] = 0.85; bx.set([0, 320, 352, 320], B * 4); kr[B * 169] = -1; kr[B * 169 + 80] = 1; kr[B * 169 + 144] = 1; kr[B * 169 + 168] = -1e-4;
      F.people = { scores: { data: sc }, boxes: { data: bx }, kernels: { data: kr }, mask_feat: { data: mf } };
      const c = document.createElement('canvas'); c.width = c.height = 640; c.getContext('2d').fillRect(0, 0, 640, 640);
      const r = await __potato.ai.peopleMasks(c), a = (m, x) => m.getContext('2d').getImageData(x, 300, 1, 1).data[3];
      return r.map(p => [a(p.mask, 100), a(p.mask, 540)]); })()""")
    assert ppl == [[255, 0], [0, 255]], ppl

    # 10) NovelAI 전체 다시 그리기: 그리는 동안 되돌리기를 쉬고, 끝나면 결과가 그림판에 들어가요.
    #     그리는 사이 다른 작업으로 바꾸면 엉뚱한 그림판에 넣지 않고 보관함에만 넣어요
    P(page, """(() => { __potato.settings.set('naiToken', 'test'); const zip = Uint8Array.from(atob('%s'), c => c.charCodeAt(0)), of = window.fetch;
      window.fetch = (u, o = {}) => String(u).includes('generate-image') ? new Promise(r => setTimeout(() => r(new Response(zip)), 1500)) : String(u).includes('subscription') ? Promise.resolve(new Response('{}')) : of(u, o); })()""" % NAI_ZIP)
    page.click('.zone-tab >> text=NovelAI'); page.fill('textarea[aria-label="프롬프트"]', '1girl, solo')
    page.click('.zone-body button >> text=전체 다시 그리기'); page.wait_for_selector('.nai-busy')
    P(page, "document.activeElement && document.activeElement.blur()"); page.wait_for_timeout(300)
    page.keyboard.press('Control+z'); wait_toast(page, '끝난 뒤에 되돌릴 수 있어요')
    page.wait_for_function("!document.querySelector('.nai-busy')", timeout=10000)
    assert P(page, L0 + ".map(l => l.name).includes('다시 그림')") and P(page, "__potato.store.history.items.at(-1).label") == 'NovelAI로 다시 그리기'
    shot(page, '04-nai')
    page.click('.zone-body button >> text=전체 다시 그리기'); page.wait_for_selector('.nai-busy')
    P(page, "__potato.store.newProject('딴 작업')"); page.wait_for_function("!document.querySelector('.nai-busy')", timeout=10000)
    wait_toast(page, '보관함의 NovelAI 폴더에만')
    assert P(page, "__potato.state.project.canvases.length") == 0 and P(page, "__potato.state.project.media.length") == 1
    assert not errs, errs
    br.close()
print('통과')
