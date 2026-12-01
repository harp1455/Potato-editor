# AI 도구 시험 3 (팩 없이, 흉내 낸 AI로): 상태 줄의 도는 AI 일·멈추기·다시 하기, 시간 제한과 CPU로 물러나기,
#   알아듣기 쉬운 오류 문구·깨진 팩 다시 받기, 팩 받기 한 번만·그만 받기, 화질 2배(큰 그림), 인물 나누기 점수순, 도는 동안 되돌리기 쉬기(NovelAI 포함),
#   AI 결과 레이어가 원래 레이어의 자리·뒤집기를 따르고 함께 움직이기, 선화 창(굵은 선·진하기·그림을 선화로), 화질 키우면 그림판도 커지기,
#   입체 움짤은 보이는 그대로, 거리 흐림 창, 윤곽 따기·AI로 고르기가 그림을 다시 읽지 않기, NovelAI 메우기는 둘레만 잘라 보내기,
#   그림에 든 NAI 정보(글자 칸·투명도 숨은 정보) 보기·복사·패널 채우기·프롬프트로 찾기, NovelAI 새 그림은 새 그림판·여러 장·방금 만든 그림·씨앗 고정·Anlas 어림과 기록,
#   상태 줄의 NAIS3 잇기(켜짐 기억·이어서 지켜보기·날짜별 폴더) 칸과 이번 달 API 금액·예산, 더빙·AI 영상의 예상 금액
#   python3 -I tests/ai3.py [캡처 폴더]
import base64, functools, gzip, http.server, io, json, os, shutil, struct, sys, tempfile, threading, zipfile, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')
D = tempfile.mkdtemp(); SRC = os.path.join(D, '블록.png'); HALF = os.path.join(D, '반반.png')
open(HALF, 'wb').write(png_bytes(300, 200, lambda x, y: (0, 0, 0, 255) if x < 150 else (255, 255, 255, 255)))   # 왼쪽 검정, 오른쪽 흰색
open(SRC, 'wb').write(png_bytes(256, 320, lambda x, y: ((x // 8 * 37) % 256, (y // 8 * 53) % 256, 120, 255)))   # 8칸마다 색이 바뀌는 블록
zb = io.BytesIO(); z = zipfile.ZipFile(zb, 'w', zipfile.ZIP_STORED); z.writestr('image_0.png', png_bytes(64, 80, lambda x, y: (250, 80, 80, 255))); z.close()
NAI_ZIP = base64.b64encode(zb.getvalue()).decode()
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
L0 = "__potato.state.project.canvases[0].layers"
# 흉내 낸 AI: 화질은 가까운 점으로 4배, 인물 윤곽은 모두 1, 인물 나누기는 F.people. F.hang = 한 번 멈추기, F.fail = 오류 내기
# 선화는 빨강이 어두운 곳이 선(굵은 선은 옅게), 거리는 초록이 밝을수록 가까움(넣은 그림의 초록도 F.depthIn에 남겨요), 윤곽은 상자 안
FAKE = """(() => { window.F = { calls: [], hang: {}, fail: {}, delay: 0 };
  __potato.ai.aiFake(async m => {
    const k = m.t + ':' + (m.key || ''); F.calls.push({ t: m.t, key: m.key, device: m.device });
    if (F.hang[k]) { F.hang[k]--; return new Promise(() => {}); }
    if (F.fail[k]) throw new Error(F.fail[k]);
    if (F.delay) await new Promise(r => setTimeout(r, F.delay));
    if (m.t === 'init') { F.ep = m.device === 'cpu' ? 'wasm' : 'webgpu'; return { ep: F.ep, threads: 1 }; }   // 그래픽카드가 있는 PC처럼
    if (m.t === 'load') return { ep: F.ep };
    if (m.t === 'run' && m.key === 'isnet') return { data: new Float32Array(m.dims[2] * m.dims[3]).fill(1), dims: [1, 1, m.dims[2], m.dims[3]] };
    if (m.t === 'run' && /^line/.test(m.key)) { const n = m.dims[2] * m.dims[3], o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = m.key === 'lineF' ? m.data[i] : Math.min(1, m.data[i] + 0.5); return { data: o, dims: [1, 1, m.dims[2], m.dims[3]] }; }
    if (m.t === 'run' && m.key === 'depth') { const h = m.dims[2], w = m.dims[3], n = h * w; F.depthIn = { w, h, g: Array.from(m.data.subarray(n, 2 * n)) }; return { data: m.data.slice(n, 2 * n), dims: [1, h, w] }; }
    if (m.t === 'run2' && m.key === 'samE') return { out: {} };
    if (m.t === 'run2' && m.key === 'samD') { const [th, tw] = m.feeds.orig_im_size.data, pc = m.feeds.point_coords.data, np = pc.length / 2, o = new Float32Array(th * tw).fill(-1), b = np >= 2 ? pc.slice(-4) : [pc[0] - 10, pc[1] - 10, pc[0] + 10, pc[1] + 10];
      for (let y = Math.max(0, b[1] | 0); y < Math.min(th, b[3]); y++) for (let x = Math.max(0, b[0] | 0); x < Math.min(tw, b[2]); x++) o[y * tw + x] = 1;
      return { out: { masks: { data: o, dims: [1, 1, th, tw] } } }; }
    if (m.t === 'run') { const th = m.dims[2], tw = m.dims[3], n = th * tw, RW = tw * 4, RH = th * 4, RN = RW * RH, o = new Float32Array(3 * RN);
      for (let c = 0; c < 3; c++) for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) o[c * RN + y * RW + x] = m.data[c * n + (y >> 2) * tw + (x >> 2)];
      return { data: o, dims: [1, 3, RH, RW] }; }
    if (m.t === 'run2' && m.key === 'people') return { out: F.people };
    throw new Error('흉내 못 냄 ' + k);
  }); })()"""
# 시험용 팩: 크기만 맞춘 빈 파일 (흉내 낸 AI는 팩을 읽지 않아요)
PUT = "(async ids => { const P = __potato.packs; for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.innerText)")   # 한 번에 읽어요 (읽는 사이 알림이 사라져도 멈추지 않게)
def scr(page, x, y):   # 그림판 좌표 → 화면 좌표
    return P(page, "(() => { const r = document.querySelector('canvas.viewport').getBoundingClientRect(), v = __potato.image.view; return [r.left + v.ox + %f * v.zoom, r.top + v.oy + %f * v.zoom]; })()" % (x, y))
def drag(page, a, b):
    sa, sb = scr(page, *a), scr(page, *b); page.mouse.move(*sa); page.mouse.down(); page.mouse.move(*sb, steps=8); page.mouse.up()
def menu(page, top, item):   # item = '작은 메뉴 > 줄'이면 옆으로 펼치는 작은 메뉴(▸)를 열고 눌러요
    page.click('.mb-item >> text=' + top)
    for part in item.split(' > ')[:-1]: page.click('.menu-more >> text=' + part)
    page.click('.menu >> text=' + item.split(' > ')[-1])
def nai_zip(w, h, rgba):
    zb = io.BytesIO(); z = zipfile.ZipFile(zb, 'w'); z.writestr('image_0.png', png_bytes(w, h, lambda x, y: rgba)); z.close(); return base64.b64encode(zb.getvalue()).decode()
def wait_toast(page, text, ms=8000):
    page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)
# NAI가 만든 것 같은 PNG: 글자 칸(tEXt)에 설정 JSON, stealth면 투명도 끝 비트에 같은 정보를 gzip으로 (왼쪽 세로줄부터 위에서 아래로)
UC_HEAVY = 'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page'
def dub_lines(page, texts):   # 더빙 칸: 줄마다 대사 하나 (모자라면 '+ 대사 더하기'로 줄을 늘려요)
    for i, t in enumerate(texts):
        box = '.zone-body textarea[aria-label="%d번 대사"]' % (i + 1)
        if not page.locator(box).count(): page.click('.zone-body button >> text=+ 대사 더하기')
        page.fill(box, t)
def nai_png(w, h, comment, text=True, stealth=False, rgb=(90, 120, 200)):
    px = [[list(rgb) + [255] for x in range(w)] for y in range(h)]
    info = {'Description': comment['prompt'], 'Software': 'NovelAI', 'Source': 'NovelAI Diffusion V4.5 4BDE2A90', 'Generation time': '3.2', 'Comment': json.dumps(comment)}
    if stealth:
        pay = gzip.compress(json.dumps(info).encode()); bits = ''.join('%08d' % int(bin(b)[2:]) for b in b'stealth_pngcomp') + '%032d' % int(bin(len(pay) * 8)[2:]) + ''.join('%08d' % int(bin(b)[2:]) for b in pay)
        assert len(bits) <= w * h
        for i, b in enumerate(bits): x, y = divmod(i, h); px[y][x][3] = 254 | int(b)
    rows = b''.join(b'\x00' + bytes(sum(r, [])) for r in px)
    txt = b''.join(chunk(b'tEXt', k.encode() + b'\x00' + v.encode('utf-8')) for k, v in info.items()) if text else b''
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + txt + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')
NAI_C1 = {'prompt': '1girl, smile, ep3 tag, very aesthetic, masterpiece, no text', 'uc': 'nsfw, ' + UC_HEAVY + ', hat', 'seed': 123456789, 'steps': 23, 'scale': 6.5, 'sampler': 'k_dpmpp_2m', 'cfg_rescale': 0.2, 'width': 1024, 'height': 1536,
  'request_type': 'PromptGenerateRequest', 'skip_cfg_above_sigma': 58,
  'v4_prompt': {'caption': {'base_caption': '1girl, smile, ep3 tag, very aesthetic, masterpiece, no text', 'char_captions': [{'char_caption': 'girl, red dress', 'centers': [{'x': 0.1, 'y': 0.5}]}, {'char_caption': 'boy,\nglasses', 'centers': [{'x': 0.9, 'y': 0.5}]}]}, 'use_coords': True, 'use_order': True},
  'v4_negative_prompt': {'caption': {'base_caption': 'nsfw, ' + UC_HEAVY + ', hat', 'char_captions': [{'char_caption': 'hat', 'centers': [{'x': 0.1, 'y': 0.5}]}, {'char_caption': '', 'centers': [{'x': 0.9, 'y': 0.5}]}]}}}
NAI_C2 = {'prompt': '1boy, rain, night street', 'uc': 'blurry', 'seed': 777, 'steps': 28, 'scale': 5, 'sampler': 'k_euler', 'width': 1280, 'height': 768, 'request_type': 'Img2ImgRequest', 'strength': 0.42, 'noise': 0.1}
# 흉내 낸 NovelAI: 보낸 장수만큼 그림을 ZIP으로 (그림마다 씨앗을 적어서), 구독은 F_NAI.tier, 남은 Anlas는 요청마다 20씩 줄어요
def nai_zips():
    out = []
    for n in range(1, 5):
        zb = io.BytesIO(); z = zipfile.ZipFile(zb, 'w')
        for i in range(n): z.writestr('image_%d.png' % i, nai_png(64, 96, {'prompt': 'x', 'seed': 5000 + i * 3, 'width': 64, 'height': 96}, rgb=(200, 40 + 40 * i, 60)))
        z.close(); out.append(base64.b64encode(zb.getvalue()).decode())
    return out
NAI_MOCK = """(zs => { const zips = zs.map(z => Uint8Array.from(atob(z), c => c.charCodeAt(0))); window.__sent = []; window.F_NAI = { tier: 3, anlas: 9000 };
  window.fetch = async (u, o = {}) => { u = String(u); if (u.includes('/user/subscription')) return new Response(JSON.stringify({ tier: F_NAI.tier, trainingStepsLeft: { fixedTrainingStepsLeft: F_NAI.anlas } }));
    if (u.includes('novelai.net')) { const b = JSON.parse(o.body); __sent.push(b); const n = (b.parameters && b.parameters.n_samples) || 1; F_NAI.anlas -= 20 * n; return new Response(zips[n - 1]); }
    return new Response('{}', { status: 404 }); }; })(%s)"""

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page()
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
    page.click('.mb-item >> text=AI'); page.click('.menu-more >> text=화질 키우기'); page.click('.menu-sub >> text=화질 2배로 키우기 (빠르게)')
    page.wait_for_selector('.status .st-job'); chip = page.locator('.status .st-job').inner_text()
    assert '화질 2배로 키우기 (빠르게)' in chip and '%' in chip and '멈추기' in chip, chip
    shot(page, '01-status-job')
    P(page, "document.activeElement && document.activeElement.blur()"); h0 = P(page, "__potato.store.history.at")
    page.keyboard.press('Control+z'); wait_toast(page, '끝난 뒤에 되돌릴 수 있어요'); assert P(page, "__potato.store.history.at") == h0
    P(page, "__potato.run('ai.up2f')"); wait_toast(page, '벌써 돌고 있어요')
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
    pid0 = P(page, "__potato.state.project.id")
    P(page, "__potato.store.newProject('딴 작업')"); page.wait_for_function("!document.querySelector('.nai-busy')", timeout=10000)
    wait_toast(page, '작업의 보관함 NovelAI 폴더에 넣었어요')   # Anlas를 쓴 그림은 새 작업이 아니라 그리기를 시작한 작업의 보관함으로 가요
    assert P(page, "__potato.state.project.canvases.length") == 0 and P(page, "__potato.state.project.media.length") == 0
    assert P(page, "(async id => (await __potato.store.idb.get('projects', id)).media.some(m => m.name.endsWith('다시 그림.png') && m.meta))('%s')" % pid0)

    assert not errs, errs

    # 11) AI 결과 레이어는 원래 레이어와 같은 자리에 (뒤집기·돌리기까지) 올라가고, 함께 움직여요. 선화는 작은 창에서 골라요
    #     (새 창에서: 팩이 있는지 기억해 둔 것이 없는 상태로)
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("__potato.ai && __potato.packs && __potato.store && __potato.image")
    P(page, PUT % "['czWasm', 'czM_sr4', 'czM_lineF', 'czM_lineC', 'czM_depth', 'czM_isnet', 'czM_samE', 'czM_samD', 'czM_lama']"); P(page, FAKE); P(page, "__potato.settings.set('naiToken', 'test')")
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(HALF); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1")
    C = "__potato.state.project.canvases[0]"
    # 레이어가 놓인 자리: 왼쪽 위, 보이는 가로, 돌리기, 뒤집기
    geo = lambda i: P(page, "(() => { const l = %s.layers.at(%d), m = __potato.state.project.media.find(m => m.id === l.mediaId); return [Math.round(l.x), Math.round(l.y), Math.round(m.w * l.scale), l.rot || 0, !!l.flipX, !!l.flipY]; })()" % (C, i))
    alpha = lambda i, x, y: P(page, "(async () => { const c = %s, f = await __potato.image.flatten(c, c.layers.at(%d).id); return f.getContext('2d').getImageData(%d, %d, 1, 1).data[3]; })()" % (C, i, x, y))
    menu(page, '레이어', '뒤집기·돌리기 > 레이어 좌우로 뒤집기'); menu(page, 'AI', '선화 추출…')
    page.wait_for_selector('.dlg >> text=넣는 방식'); page.wait_for_timeout(100)
    pv = P(page, "(() => { const c = document.querySelector('.dlg canvas'), g = c.getContext('2d'); return [g.getImageData(c.width * 0.2 | 0, c.height / 2 | 0, 1, 1).data[0], g.getImageData(c.width * 0.8 | 0, c.height / 2 | 0, 1, 1).data[0]]; })()")
    assert pv == [255, 0], pv   # 미리 보기도 뒤집혀 보여요 (선은 원래 그림의 검은 쪽, 뒤집어서 오른쪽)
    shot(page, '06-line-dialog'); page.click('.dlg-foot >> text=넣기'); page.wait_for_function(C + ".layers.length === 2")
    n = P(page, C + ".layers[1]"); o = P(page, C + ".layers[0]")
    assert n['name'] == '반반 선화' and geo(1) == geo(0) == [0, 0, 300, 0, True, False] and n['link']['of'] == o['id'] and n['link']['kind'] == 'line', n
    assert alpha(1, 250, 100) == 255 and alpha(1, 50, 100) == 0   # 원래 그림처럼 뒤집혀서 오른쪽에 선이 보여요
    assert P(page, "__potato.state.project.sel") == n['id']
    wait_toast(page, '반반 선화')
    # 원래 레이어를 돌리면 선화도 돌아가요. 되돌리기·다시 하기도 둘이 함께
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.run('layer.rot90')" % C); page.wait_for_timeout(100)
    assert geo(0)[3] == geo(1)[3] == 90 and geo(0) == geo(1)
    page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert geo(0) == geo(1) == [0, 0, 300, 0, True, False]
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(100); assert geo(0) == geo(1) and geo(1)[3] == 90
    page.keyboard.press('Control+z'); page.wait_for_timeout(100)
    # 마우스로 끌면 맨 위 선화가 잡히고, 원래 그림도 같이 와요 (흰칠·선화만 따로 밀려 나가지 않게)
    page.keyboard.press('v'); drag(page, (150, 100), (190, 130)); page.wait_for_timeout(100)
    assert geo(0) == geo(1) == [40, 30, 300, 0, True, False] and P(page, "__potato.store.history.items.at(-1).label") == '레이어 옮기기', (geo(0), geo(1))
    page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert geo(0) == geo(1) == [0, 0, 300, 0, True, False]
    # 따로 움직이기를 켜면 결과만 움직이고, 다시 켜면 원래 자리로 돌아와 함께 움직여요
    P(page, "__potato.state.project.sel = %s.layers[1].id; __potato.emit()" % C); menu(page, '레이어', '원래 레이어와 함께 움직이기')
    drag(page, (150, 100), (170, 100)); page.wait_for_timeout(100); assert geo(0)[0] == 0 and geo(1)[0] == 20
    P(page, "__potato.run('layer.aiLink')"); page.wait_for_timeout(100); assert geo(0) == geo(1) == [0, 0, 300, 0, True, False]
    # 결과 레이어를 복제하면 복제한 것은 따로 움직여요 (원래 그림이 끌려가지 않게)
    page.keyboard.press('Control+j'); page.wait_for_timeout(100)
    assert geo(0) == geo(1) == [0, 0, 300, 0, True, False] and geo(2)[:2] == [20, 20] and P(page, C + ".layers[2].link") is None
    page.keyboard.press('Control+z'); page.wait_for_timeout(100)
    # 굵은 선·진하기 3으로 다시 하면 그 선화 레이어를 바꿔요 (겹겹이 쌓이지 않게). 고른 것은 다음에도 그대로
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.emit(); F.calls = []" % C); menu(page, 'AI', '선화 추출…'); page.wait_for_selector('.dlg >> text=넣는 방식')
    page.click('.dlg button:has-text("굵은 선")'); page.wait_for_function("F.calls.filter(c => c.t === 'run' && c.key === 'lineC').length === 1")
    page.locator('.dlg input[aria-label="진하기"]').fill('3'); page.click('.dlg-foot >> text=넣기'); page.wait_for_function("__potato.store.history.items.at(-1).label === '선화 추출'")
    assert P(page, C + ".layers.length") == 2 and P(page, "__potato.settings.get('lineArt')") == {'model': 'C', 'gain': 3, 'mode': 'layer'}
    # 그림을 선화로: 레이어 그림을 흰 바탕 선화로 바꿔요
    m0 = P(page, C + ".layers[0].mediaId"); P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.run('ai.line')" % C); page.wait_for_selector('.dlg >> text=넣는 방식')
    page.click('.dlg button:has-text("그림을 선화로")'); page.click('.dlg-foot >> text=넣기'); page.wait_for_function("__potato.store.history.items.at(-1).label === '그림을 선화로'")
    assert P(page, C + ".layers[0].mediaId") != m0 and P(page, C + ".layers.length") == 2
    page.keyboard.press('Control+z'); P(page, "__potato.settings.set('lineArt', { model: 'F', gain: 1.4, mode: 'layer' })")

    # 12) 바탕 그림의 화질을 키우면 그림판도 함께 커져서 내보내는 그림이 커져요 (8.x처럼). 결과 레이어도 같이 커져요
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.emit()" % C); menu(page, 'AI', '화질 키우기 > 화질 2배로 키우기 (빠르게)')
    wait_toast(page, '그림판도 600 × 400', 20000)
    assert P(page, "[%s.w, %s.h]" % (C, C)) == [600, 400] and geo(0) == geo(1) == [0, 0, 600, 0, True, False] and P(page, C + ".layers[0].scale") == 1
    P(page, "document.activeElement && document.activeElement.blur()")
    with page.expect_download() as dl: page.keyboard.press('Control+e')
    assert struct.unpack('>II', open(dl.value.path(), 'rb').read()[16:24]) == (600, 400)
    page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert P(page, "[%s.w, %s.h]" % (C, C)) == [300, 200] and geo(0) == [0, 0, 300, 0, True, False]
    # 그림판을 다 덮지 않는 레이어는 레이어 그림만 키워요 (보이는 크기 그대로)
    P(page, "%s.layers[0].scale = 0.5; __potato.store.commit('작게')" % C); page.wait_for_timeout(100); assert geo(1)[2] == 150
    P(page, "__potato.run('ai.up2f')"); wait_toast(page, '보이는 크기는 그대로예요', 20000)
    assert P(page, "[%s.w, %s.h]" % (C, C)) == [300, 200] and geo(0)[2] == geo(1)[2] == 150 and P(page, C + ".layers[0].scale") == 0.25
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); page.wait_for_timeout(100); assert geo(0) == geo(1) == [0, 0, 300, 0, True, False]
    # NovelAI 화질 2배도 같아요. 도는 동안 상태 줄에 보여요
    P(page, """(() => { const zip = Uint8Array.from(atob('%s'), c => c.charCodeAt(0)), of = window.fetch;
      window.fetch = (u, o = {}) => String(u).includes('/ai/upscale') ? new Promise(r => setTimeout(() => r(new Response(zip)), 400)) : of(u, o); })()""" % nai_zip(600, 400, (250, 80, 80, 255)))
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.run('nai.up2')" % C); page.wait_for_selector('.dlg >> text=Anlas가'); page.click('.dlg button:has-text("키우기")')
    page.wait_for_selector('.status .st-job >> text=NovelAI 화질 키우기'); page.wait_for_function("%s.w === 600" % C, timeout=10000)
    assert geo(0) == geo(1) == [0, 0, 600, 0, True, False] and P(page, "__potato.store.history.items.at(-1).label") == 'NovelAI 화질 2배'
    page.keyboard.press('Control+z'); page.wait_for_timeout(100)

    # 13) NovelAI 디렉터 도구 결과도 같은 자리·뒤집기로, 결과들 맨 위에 올라가요
    P(page, """(() => { const zip = Uint8Array.from(atob('%s'), c => c.charCodeAt(0)), of = window.fetch;
      window.fetch = (u, o = {}) => String(u).includes('augment-image') ? new Promise(r => setTimeout(() => r(new Response(zip)), 300)) : of(u, o); })()""" % nai_zip(300, 200, (20, 20, 20, 255)))
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.run('nai.lineart')" % C); page.wait_for_selector('.status .st-job >> text=NovelAI 선화로 바꾸기')
    page.wait_for_function(C + ".layers.length === 3", timeout=10000)
    assert P(page, C + ".layers[2].name") == '반반 선화로 바꾸기' and geo(2) == geo(0) and P(page, C + ".layers[2].link.kind") == 'nai.lineart'
    page.keyboard.press('Control+z'); page.wait_for_timeout(100)

    # 14) 입체 움짤은 보이는 그대로(위에 얹은 레이어까지) 움직여요. '고른 레이어만'으로 바꾸면 그 레이어(뒤집기 포함)만
    P(page, "(async () => { const c = %s, t = document.createElement('canvas'); t.width = t.height = 80; const g = t.getContext('2d'); g.fillStyle = '#ff0000'; g.fillRect(0, 0, 80, 80); await __potato.image.layerFromBlob(c, await new Promise(r => t.toBlob(r)), '빨간 네모', { x: 30, y: 60, hidden: true }); __potato.state.project.sel = c.layers[0].id; __potato.store.commit('네모'); })()" % C)
    page.wait_for_function(C + ".layers.length === 3"); menu(page, 'AI', '입체 움짤 만들기…')
    page.wait_for_selector('.dlg >> text=영상 작업실로 보내기', timeout=20000)
    green = lambda: P(page, "(() => { const d = F.depthIn; return +d.g[Math.round(100 / 200 * d.h) * d.w + Math.round(70 / 300 * d.w)].toFixed(1); })()")
    assert green() == -2.0, green()   # 빨간 네모 (초록 0)
    page.select_option('.dlg select[aria-label="움직일 그림"]', 'layer'); page.wait_for_selector('.dlg >> text=영상 작업실로 보내기', timeout=20000); page.wait_for_timeout(200)
    assert green() == 2.4 and P(page, "__potato.settings.get('parallax').src") == 'layer', green()   # 뒤집힌 바탕 그림: 왼쪽이 흰색
    shot(page, '07-parallax'); page.keyboard.press('Escape'); P(page, "__potato.settings.set('parallax', { ...__potato.settings.get('parallax'), src: 'view' })")
    page.keyboard.press('Control+z'); page.wait_for_function(C + ".layers.length === 2")

    # 15) 거리에 따라 흐리게: 미리 보기에서 누른 곳에 초점을 맞추고, 넣으면 원래 레이어 바로 위에 원래 크기 새 레이어로. 다시 하면 그 레이어를 바꿔요
    menu(page, 'AI', '거리에 따라 흐리게…'); page.wait_for_selector('.dlg >> text=초점 폭', timeout=20000)
    assert page.locator('.dlg button:has-text("인물")').count() == 1   # 배경 지우기 팩이 있으면 인물 윤곽 초점
    cb = page.locator('.dlg canvas').bounding_box(); page.mouse.click(cb['x'] + cb['width'] * 0.25, cb['y'] + cb['height'] * 0.5)
    assert page.locator('.dlg button.on:has-text("누른 곳 거리")').count() == 1
    page.click('.dlg button:has-text("거리 지도")'); page.wait_for_timeout(100)
    assert P(page, "(() => { const c = document.querySelector('.dlg canvas'), g = c.getContext('2d'); return [g.getImageData(c.width * 0.2 | 0, c.height / 2 | 0, 1, 1).data[0] > 200, g.getImageData(c.width * 0.8 | 0, c.height / 2 | 0, 1, 1).data[0] < 50]; })()") == [True, True]   # 뒤집어 보여요
    shot(page, '08-dof'); page.click('.dlg-foot >> text=넣기'); wait_toast(page, '반반 거리 흐림', 20000)
    ls = P(page, C + ".layers"); assert [l['name'] for l in ls] == ['반반', '반반 거리 흐림', '반반 선화'] and ls[1]['link']['kind'] == 'dof' and geo(1) == geo(0), [l['name'] for l in ls]
    assert P(page, "__potato.state.project.media.find(m => m.id === %s.layers[1].mediaId).w" % C) == 300 and P(page, "__potato.settings.get('dof')")['amt'] == 50
    # 거리 흐림 레이어를 고른 채 다시 해도 원래 그림에 해서, 그 레이어를 바꿔요 (흐린 그림을 또 흐리거나 쌓지 않게)
    m1 = P(page, C + ".layers[1].mediaId"); P(page, "__potato.state.project.sel = %s.layers[1].id; __potato.run('ai.dof95')" % C)
    page.wait_for_function("__potato.ai.jobs[0].title === '배경 흐리게 (강하게)' && __potato.ai.jobs[0].state === 'done'", timeout=20000)
    assert P(page, C + ".layers.length") == 3 and P(page, C + ".layers[1].mediaId") != m1 and P(page, C + ".layers[1].link.of") == P(page, C + ".layers[0].id")

    # 16) 가리기 붓의 '끌어서 윤곽 따기'를 연달아 해도 그림은 한 번만 읽어요. AI로 고르기는 레이어를 뒤집으면 다시 읽어요
    P(page, "__potato.settings.set('paint', { ...(__potato.settings.get('paint') || {}), cover: 'white', cshape: 'outline' }); __potato.state.project.sel = %s.layers[2].id; __potato.emit(); F.calls = []" % C)
    page.keyboard.press('k'); drag(page, (20, 20), (120, 120)); page.wait_for_function("__potato.ai.jobs[0].title === '윤곽 따서 가리기' && __potato.ai.jobs[0].state === 'done'", timeout=20000)
    drag(page, (160, 40), (260, 160)); page.wait_for_function("__potato.ai.jobs.filter(j => j.title === '윤곽 따서 가리기' && j.state === 'done').length === 2", timeout=20000)
    assert P(page, "F.calls.filter(c => c.t === 'run2' && c.key === 'samE').length") == 1 and P(page, "F.calls.filter(c => c.t === 'run2' && c.key === 'samD').length") == 2
    assert P(page, C + ".layers.at(-1).paint") and alpha(-1, 70, 70) == 255   # 흰칠은 결과 레이어들 위에 칠해져요
    page.keyboard.press('a'); P(page, "F.calls = []"); page.mouse.click(*scr(page, 100, 100)); page.wait_for_function("__potato.ai.jobs[0].title === 'AI로 고르기' && __potato.ai.jobs[0].state === 'done'")
    page.mouse.click(*scr(page, 120, 100)); page.wait_for_function("__potato.ai.jobs.filter(j => j.title === 'AI로 고르기' && j.state === 'done').length === 2")
    assert P(page, "F.calls.filter(c => c.t === 'run2' && c.key === 'samE').length") == 1
    P(page, "__potato.state.project.sel = %s.layers[0].id; __potato.run('layer.flipX')" % C); page.wait_for_timeout(100)
    page.mouse.click(*scr(page, 100, 100)); page.wait_for_function("__potato.ai.jobs.filter(j => j.title === 'AI로 고르기' && j.state === 'done').length === 3")
    assert P(page, "F.calls.filter(c => c.t === 'run2' && c.key === 'samE').length") == 2 and geo(1)[4] is False   # 결과 레이어도 같이 뒤집혀요
    page.keyboard.press('v'); P(page, "__potato.sel.selNone()")

    # 17) 캐릭터 작업실의 NovelAI 메우기: 메울 자리 둘레만 잘라 2배로 키워 보내고, 받은 것은 그 자리에만 넣어요. 움직일 그림은 보이는 그대로(뒤집기 포함)
    P(page, """(() => { const zip = Uint8Array.from(atob('%s'), c => c.charCodeAt(0)), of = window.fetch; window.__sent = [];
      window.fetch = (u, o = {}) => String(u).includes('generate-image') ? (__sent.push(JSON.parse(o.body)), Promise.resolve(new Response(zip))) : of(u, o); })()""" % nai_zip(576, 576, (20, 200, 40, 255)))
    r = P(page, """(async () => { const pic = document.createElement('canvas'); pic.width = pic.height = 1600; const g = pic.getContext('2d'); g.fillStyle = '#3050a0'; g.fillRect(0, 0, 1600, 1600);
      const m = document.createElement('canvas'); m.width = m.height = 1600; const mg = m.getContext('2d'); mg.fillStyle = '#000'; mg.fillRect(0, 0, 1600, 1600); mg.fillStyle = '#fff'; mg.fillRect(700, 700, 100, 100);
      const out = await __potato.ai.aiHooks.infillCanvas(pic, m, 'test'), og = out.getContext('2d'), at = (x, y) => [...og.getImageData(x, y, 1, 1).data].slice(0, 3);
      const p = __sent[0].parameters; return [out.width, p.width, p.height, at(750, 750), at(100, 100), at(560, 750)]; })()""")
    assert r == [1600, 576, 576, [20, 200, 40], [48, 80, 160], [48, 80, 160]], r
    lk = P(page, "(async () => { const l = %s.layers[0], c = await __potato.ai.aiHooks.layerLook(l), g = c.getContext('2d'); return [l.flipX, g.getImageData(50, 100, 1, 1).data[0], g.getImageData(250, 100, 1, 1).data[0]]; })()" % C)
    assert lk == [False, 0, 255], lk
    P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(100)
    lk = P(page, "(async () => { const l = %s.layers[0], c = await __potato.ai.aiHooks.layerLook(l), g = c.getContext('2d'); return [l.flipX, g.getImageData(50, 100, 1, 1).data[0], g.getImageData(250, 100, 1, 1).data[0]]; })()" % C)
    assert lk == [True, 255, 0], lk
    assert not errs, errs

    # 18) 그림에 든 NAI 정보: 글자 칸과 투명도 숨은 정보(글자 칸을 지운 그림)를 모두 읽어요. 보관함 우클릭으로 보고, 패널에 채우면 보내는 글이 원래와 같아요
    N1, N2, N3 = os.path.join(D, 'nai_글.png'), os.path.join(D, 'nai_숨은.png'), os.path.join(D, '정보없음.png')
    open(N1, 'wb').write(nai_png(64, 96, NAI_C1)); open(N2, 'wb').write(nai_png(128, 128, NAI_C2, text=False, stealth=True, rgb=(30, 160, 90))); open(N3, 'wb').write(png_bytes(40, 40, lambda x, y: (10, 10, 10, 255)))
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("__potato.ai && __potato.store && __potato.nai && __potato.picked")
    P(page, NAI_MOCK % json.dumps(nai_zips())); P(page, "__potato.settings.set('naiToken', 'pst-test')")
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files([N1, N2, N3]); page.wait_for_function("__potato.state.project.media.length === 3 && __potato.state.project.canvases.length >= 1")
    MID = lambda name: P(page, "__potato.state.project.media.find(m => m.name === '%s').id" % name)
    meta = lambda name: P(page, "(async () => { const m = __potato.state.project.media.find(m => m.name === '%s'); const I = await __potato.nai.naiMeta(await __potato.store.mediaBlob(m.id)); return I && [I.from, I.prompt, I.seed, I.chars.length, I.request, I.model, I.strength, I.width]; })()" % name)
    assert meta('nai_글.png') == ['text', NAI_C1['prompt'], 123456789, 2, 'PromptGenerateRequest', 'nai-diffusion-4-5-full', None, 1024], meta('nai_글.png')
    assert meta('nai_숨은.png') == ['stealth', '1boy, rain, night street', 777, 0, 'Img2ImgRequest', 'nai-diffusion-4-5-full', 0.42, 1280], meta('nai_숨은.png')
    assert meta('정보없음.png') is None
    page.click('.zone-tab >> text=NovelAI')
    page.click('.media[data-id="%s"]' % MID('nai_글.png'), button='right'); page.click('.menu >> text=그림 정보 (NAI 프롬프트)')
    page.wait_for_selector('.dlg[aria-label="그림 정보"]'); dt = page.locator('.dlg[aria-label="그림 정보"]').inner_text()
    assert '123456789' in dt and 'girl, red dress' in dt and '자리: 왼쪽' in dt and '빼고 싶은 것: hat' in dt and '1024 × 1536, 23스텝, 따르는 정도 6.5, 리스케일 0.2, DPM++ 2M, 다양하게' in dt and '글로 그림 만들기' in dt, dt
    shot(page, '18-nai-info')
    page.click('.dlg button:has-text("NovelAI 패널에 채우기")'); wait_toast(page, '그림의 NAI 정보로 채웠어요')
    val = lambda lab: P(page, "document.querySelector('[aria-label=\"%s\"]').value" % lab)
    assert val('프롬프트') == '1girl, smile, ep3 tag' and val('빼고 싶은 것') == 'hat' and val('인물별 설명') == 'girl, red dress\nboy, glasses', [val('프롬프트'), val('빼고 싶은 것'), val('인물별 설명')]
    assert [val('1번째 인물 자리'), val('2번째 인물 자리'), val('크기'), val('인물별 빼고 싶은 것')] == ['l', 'r', '3', 'hat\n'], [val('1번째 인물 자리'), val('2번째 인물 자리'), val('크기'), val('인물별 빼고 싶은 것')]
    # 채운 그대로 만들면 원래 그림과 같은 글과 설정이 가요 (씨앗은 새로 뽑아요)
    # 그림 여러 장을 열면 그림마다 그림판이 열려서(이미지 작업실), 만든 결과는 그 수에 하나 더해져요
    NC = P(page, "__potato.state.project.canvases.length")
    page.locator('.nai-go').click(); page.wait_for_function("__sent.length === 1 && __potato.state.project.canvases.length === %d" % (NC + 1))
    b = P(page, "__sent[0]"); pr = b['parameters']
    assert b['input'] == NAI_C1['prompt'] and pr['negative_prompt'] == NAI_C1['uc'] and (pr['steps'], pr['scale'], pr['sampler'], pr['cfg_rescale'], pr['width'], pr['height']) == (23, 6.5, 'k_dpmpp_2m', 0.2, 1024, 1536), b
    assert [c['char_caption'] for c in pr['v4_prompt']['caption']['char_captions']] == ['girl, red dress', 'boy, glasses'] and [c['char_caption'] for c in pr['v4_negative_prompt']['caption']['char_captions']] == ['hat', ''] and pr['use_coords'] is True
    assert pr['v4_prompt']['caption']['char_captions'][1]['centers'] == [{'x': 0.9, 'y': 0.5}] and pr['skip_cfg_above_sigma'] and pr['seed'] != 123456789
    # 씨앗도 같게: 창의 체크를 켜고 채우면 씨앗이 고정되고, 패널에 '고정 풀기'가 보여요
    P(page, "__potato.run('nai.info', '%s')" % MID('nai_글.png')); page.wait_for_selector('.dlg[aria-label="그림 정보"]')
    page.check('.dlg >> text=씨앗도 같게'); page.click('.dlg button:has-text("NovelAI 패널에 채우기")'); page.wait_for_selector('.zone-body >> text=씨앗을 123456789로 고정했어요')
    assert P(page, "__potato.settings.get('naiFillSeed')") is True
    page.click('.zone-body button:has-text("고정 풀기")'); page.wait_for_function("!document.querySelector('.zone-body') || !document.querySelector('.zone-body').textContent.includes('고정했어요')")
    # 투명도에만 정보가 든 그림: 레이어를 고르고 '그림의 NAI 정보 불러오기' → 목록에 없는 크기는 '그림 크기 그대로', 다시 그린 그림이면 바꾸는 정도도
    P(page, "__potato.settings.set('naiFillSeed', false)")
    P(page, "(() => { const m = __potato.state.project.media.find(m => m.name === 'nai_숨은.png'); __potato.image.placeMedia(m.id); })()"); page.wait_for_timeout(200)
    page.click('.zone-body button:has-text("그림의 NAI 정보 불러오기")'); page.wait_for_function("document.querySelector('[aria-label=\"프롬프트\"]').value === '1boy, rain, night street'")
    assert val('프롬프트') == '1boy, rain, night street' and val('크기') == 'c' and P(page, "document.querySelector('[aria-label=\"크기\"]').selectedOptions[0].textContent") == '그림 크기 그대로 1280 × 768'
    assert val('바꾸는 정도') == '0.42' and val('빼고 싶은 것') == 'blurry', [val('바꾸는 정도'), val('빼고 싶은 것')]
    assert P(page, "__potato.state.project.media.find(m => m.name === 'nai_숨은.png').meta") is True   # 숨은 정보만 있던 그림도 'NAI 정보 있음'이 돼서 저장할 때 지울 수 있어요
    # 정보가 없는 그림은 알려 줘요
    P(page, "__potato.run('nai.info', '%s')" % MID('정보없음.png')); wait_toast(page, 'NAI 정보가 없어요')
    # 프롬프트로 보관함 그림 찾기: 'ep3'는 글자 칸 그림, 'rain, street'는 숨은 정보 그림. 누르면 보관함에서 골라져요
    P(page, "__potato.run('nai.find')"); page.wait_for_selector('.dlg[aria-label="프롬프트로 그림 찾기"]'); page.wait_for_selector('.dlg >> text=NAI 정보가 든 그림 3장', timeout=8000)   # 방금 만든 그림까지 4장 중 3장
    page.fill('input[aria-label="찾을 말"]', 'ep3'); assert page.locator('.nai-find .media').count() == 1
    page.fill('input[aria-label="찾을 말"]', 'rain, street'); assert page.locator('.nai-find .media').count() == 1
    page.fill('input[aria-label="찾을 말"]', 'nai_'); assert page.locator('.nai-find .media').count() >= 2   # 이름으로도 찾아요
    page.fill('input[aria-label="찾을 말"]', 'rain'); page.locator('.nai-find .media').first.click()
    assert P(page, "[...__potato.picked]") == [MID('nai_숨은.png')]
    page.keyboard.press('Escape')
    assert not errs, errs

    # 19) NovelAI '그림 만들기'는 고치던 그림판에 쌓지 않고 새 그림판으로 열어요. 여러 장, 방금 만든 그림 줄, 씨앗 고정, 넣을 곳 고르기, Anlas 어림과 쓴 Anlas 기록
    P(page, "__potato.store.state.project.activeCanvas = __potato.state.project.canvases[0].id; __potato.emit()"); page.wait_for_timeout(100)
    c0 = P(page, "__potato.state.project.canvases[0].layers.length"); nc = P(page, "__potato.state.project.canvases.length")
    page.select_option('select[aria-label="크기"]', '0'); page.wait_for_selector('.nai-cost >> text=무료')   # Opus 구독(흉내)은 1MP·28스텝 이하 한 장이 무료
    page.select_option('select[aria-label="장수"]', '2'); assert page.locator('.nai-go').inner_text() == '그림 2장 만들기' and '약 20 Anlas' in page.locator('.nai-cost').inner_text()
    page.locator('.nai-go').click(); page.wait_for_function("__potato.state.project.canvases.length === %d" % (nc + 2))
    assert P(page, "__sent.at(-1).parameters.n_samples") == 2 and P(page, "__potato.state.project.canvases[0].layers.length") == c0
    assert P(page, "__potato.state.project.activeCanvas") == P(page, "__potato.state.project.canvases.at(-1).id") and P(page, "__potato.state.project.canvases.slice(-2).map(c => c.name)")[1].endswith('5003')
    page.wait_for_selector('.zone-body >> text=쓴 Anlas 40')
    rows = P(page, "JSON.parse(localStorage.getItem('potato2.usage'))"); assert rows[0]['kind'] == 'nai generate' and rows[0]['anlas'] == 40 and rows[0]['n'] == 2, rows[0]
    assert page.locator('.nai-shot').count() == 3   # 18)에서 만든 것까지, 새것이 앞
    page.locator('.nai-shot').nth(1).click(); page.click('.menu >> text=이 씨앗으로 고정')
    page.select_option('select[aria-label="장수"]', '1'); page.select_option('select[aria-label="넣을 곳"]', 'layer')
    cur = P(page, "__potato.state.project.activeCanvas"); n0 = P(page, "__potato.state.project.canvases.find(c => c.id === '%s').layers.length" % cur)
    page.locator('.nai-go').click(); page.wait_for_function("__sent.length === 3")
    page.wait_for_function("__potato.state.project.canvases.find(c => c.id === '%s').layers.length === %d" % (cur, n0 + 1))
    assert P(page, "__sent.at(-1).parameters.seed") == 5003 and P(page, "__sent.at(-1).parameters.n_samples") == 1
    page.select_option('select[aria-label="넣을 곳"]', 'bin'); nm = P(page, "__potato.state.project.media.length"); nc = P(page, "__potato.state.project.canvases.length")
    page.locator('.nai-go').click(); page.wait_for_function("__sent.length === 4 && __potato.state.project.media.length === %d" % (nm + 1))
    assert P(page, "__potato.state.project.canvases.length") == nc and P(page, "__potato.state.project.canvases.find(c => c.id === '%s').layers.length" % cur) == n0 + 1
    P(page, "F_NAI.tier = 1"); P(page, "__potato.nai.naiAccount()"); page.select_option('select[aria-label="크기"]', '3'); page.wait_for_selector('.nai-cost >> text=약 30 Anlas')
    shot(page, '19-nai-new')
    # 사용 기록 창에도 쓴 Anlas가 보여요
    P(page, "__potato.run('help.usage')"); page.wait_for_selector('.dlg >> text=40 Anlas'); page.keyboard.press('Escape')
    assert not errs, errs

    # 20) 상태 줄: 이번 달 API 금액과 예산. 넘으면 빨갛게, 그달에 한 번 알려요. 더빙·AI 영상은 만들기 전에 예상 금액을 보여요
    P(page, "localStorage.setItem('potato2.usage', JSON.stringify([{ t: Date.now(), kind: 'translate', model: 'gemini-3.8-flash', in: 1000000, out: 0, th: 0 }, { t: Date.now(), kind: 'nai generate', model: 'nai-diffusion-4-5-full', anlas: 20 }, { t: Date.now() - 40 * 864e5, kind: 'translate', model: 'gemini-3.8-flash', in: 9000000, out: 0 }])); __potato.settings.set('apiKey', 'k'); __potato.settings.set('krw', 1000); __potato.emit()")
    page.wait_for_function("document.querySelector('.st-api') && document.querySelector('.st-api').textContent === 'API 750원 · 20 Anlas'")
    page.click('.st-api'); page.wait_for_selector('.dlg[aria-label="API 금액과 예산"]'); page.fill('input[aria-label="이번 달 예산 (원)"]', '500'); page.click('.dlg button:has-text("정하기")')
    page.wait_for_function("document.querySelector('.st-api').textContent.includes('/ 500원') && document.querySelector('.st-api').style.color.includes('bad')"); wait_toast(page, '예산(500원)을 넘었어요')
    P(page, "__potato.emit()"); page.wait_for_timeout(500)
    assert sum('예산(500원)' in t for t in toasts(page)) == 1 and P(page, "__potato.settings.get('apiBudgetWarned')")
    page.click('.zone-tab >> text=더빙'); dub_lines(page, ['안녕하세요', '반가워요']); est = page.locator('.zone-body .api-est').inner_text(); assert '예상 금액 약' in est and '남은 대사 2개' in est, est
    P(page, "__potato.run('ai.video')"); page.wait_for_selector('.dlg[aria-label="AI 영상"]'); e1 = page.locator('.dlg .api-est').inner_text()
    page.select_option('select[aria-label="화질"]', '1080p'); e2 = page.locator('.dlg .api-est').inner_text()
    assert '예상 금액 약' in e1 and '8초 기준' in e1 and e1 != e2, (e1, e2)
    page.keyboard.press('Escape')
    assert not errs, errs

    # 21) NAIS3 잇기 칸: 켜면 상태 줄에 '● NAIS3 n장'이 생기고, 메뉴에서 날짜별 폴더·바로 놓기·멈추기를 골라요. 켜 둔 채 닫으면 다음에 이어서 지켜봐요
    root = tempfile.mkdtemp(); shutil.copy(os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html'), root)
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=root)); threading.Thread(target=srv.serve_forever, daemon=True).start()
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto('http://127.0.0.1:%d/index.html' % srv.server_address[1]); page.click('text=만 19세 이상입니다'); page.wait_for_function("__potato.link && __potato.ai && __potato.store")
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(SRC); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, """(async () => { const root = await navigator.storage.getDirectory(), dir = await root.getDirectoryHandle('nais3', { create: true }), sub = await dir.getDirectoryHandle('2026-11', { create: true });
        const png = async w => { const c = document.createElement('canvas'); c.width = w; c.height = 20; c.getContext('2d').fillRect(0, 0, w, 20); return new Promise(r => c.toBlob(r, 'image/png')); };
        window.__put = async (name, w) => { const f = await sub.getFileHandle(name, { create: true }), wr = await f.createWritable(); await wr.write(await png(w)); await wr.close(); };
        window.showDirectoryPicker = async () => dir; window.__dir = dir; })()""")
    chip = lambda: P(page, "(e => e ? e.textContent : null)(document.querySelector('.st-link'))")
    assert chip() is None
    P(page, "__potato.run('link.watch')"); page.wait_for_function("__potato.link.linkState().on"); page.wait_for_function("document.querySelector('.st-link') && document.querySelector('.st-link').textContent === '●NAIS3 0장'")
    assert P(page, "__potato.settings.get('linkOn')") is True
    P(page, "window.__put('n1.png', 30)"); page.wait_for_function("__potato.state.project.media.length === 2", timeout=10000); page.wait_for_function("document.querySelector('.st-link').textContent === '●NAIS3 1장'")
    page.click('.st-link'); page.click('.menu >> text=날짜별 폴더로'); page.click('.st-link'); page.click('.menu >> text=지금 작업실에 바로 놓기')
    nl = P(page, "__potato.state.project.canvases[0].layers.length")
    P(page, "window.__put('n2.png', 44)"); page.wait_for_function("__potato.state.project.media.length === 3", timeout=10000)
    page.wait_for_function("__potato.state.project.canvases[0].layers.length === %d" % (nl + 1))
    fo = P(page, "(() => { const m = __potato.state.project.media.at(-1), f = __potato.state.project.folders.find(f => f.id === m.folder), p = __potato.state.project.folders.find(x => x.id === f.parent); return [p && p.name, /^\\d{4}-\\d{2}-\\d{2}$/.test(f.name)]; })()")
    assert fo == ['NAIS3에서 온 그림', True], fo
    page.click('.st-link'); page.click('.menu >> text=방금 들어온 그림 고르기'); assert len(P(page, "[...__potato.picked]")) == 2
    # 편집기를 새로 켠 것처럼: 허락이 그대로면 저절로, 허락을 다시 받아야 하면 상태 줄 단추 한 번으로 이어서 지켜봐요
    P(page, "__potato.link.stopWatch()"); assert chip() is None and P(page, "__potato.settings.get('linkOn')") is False
    # 닫혀 있던 동안 NAIS3가 만든 그림도, 이어서 지켜볼 때 가져와요
    m3 = P(page, "__potato.state.project.media.length"); P(page, "window.__put('n3.png', 52)"); page.wait_for_timeout(900)
    P(page, "__potato.settings.set('linkOn', true)"); assert P(page, "__potato.ai.aiHooks.link.resumeWatch()") is True
    wait_toast(page, '닫혀 있던 동안 생긴 그림 1장도'); page.wait_for_function("__potato.state.project.media.length === %d" % (m3 + 1), timeout=10000)
    assert P(page, "__potato.state.project.media.at(-1).name") == 'n3.png'
    P(page, "__potato.link.stopWatch()")
    P(page, "__potato.settings.set('linkOn', true)"); assert P(page, "__potato.ai.aiHooks.link.resumeWatch()") is True and P(page, "__potato.link.linkState().on")
    P(page, "__potato.link.stopWatch(); __potato.settings.set('linkOn', true); __dir.queryPermission = async () => (window.__ok ? 'granted' : 'prompt'); __dir.requestPermission = async () => { window.__ok = true; return 'granted'; }; 0")
    assert P(page, "__potato.ai.aiHooks.link.resumeWatch()") is False
    page.wait_for_function("document.querySelector('.st-link') && document.querySelector('.st-link').textContent === 'NAIS3 이어서 지켜보기'"); shot(page, '21-nais3-resume')
    page.click('.st-link'); page.wait_for_function("__potato.link.linkState().on")
    page.click('.st-link'); page.click('.menu >> text=지켜보기 멈추기'); page.wait_for_function("!document.querySelector('.st-link')"); assert P(page, "__potato.settings.get('linkOn')") is False
    srv.shutdown()
    assert not errs, errs

    # 22) 겹쳐 누르기·다시 하기 (검토에서 찾은 것)
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("__potato.ai && __potato.packs && __potato.store && __potato.image")
    P(page, PUT % "['czWasm', 'czM_sr4', 'czM_isnet']"); P(page, FAKE); P(page, "__potato.ai.AI_LIMIT.grace = 400")
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(SRC); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1")
    MW = "__potato.state.project.media.find(m => m.id === %s[0].mediaId)" % L0
    # 팩을 기다리는 사이(넣기 창이 떠 있는 동안) 같은 명령을 또 눌러도 두 번 돌지 않아요
    P(page, "__potato.run('ai.line')"); page.wait_for_selector('.dlg >> text=AI 팩 넣기')
    P(page, "__potato.run('ai.line')"); wait_toast(page, '벌써 돌고 있어요'); assert page.locator('.dlg').count() == 1
    page.keyboard.press('Escape'); page.wait_for_selector('.dlg', state='detached')
    P(page, "__potato.run('ai.line')"); page.wait_for_selector('.dlg >> text=AI 팩 넣기'); page.keyboard.press('Escape'); page.wait_for_selector('.dlg', state='detached')   # 창을 닫으면 다시 누를 수 있어요
    # 같은 레이어 그림을 바꾸는 일 두 개가 겹치면: 먼저 끝난 것(배경 지우기)을 나중 것(옛 그림으로 키운 것)이 덮어쓰지 않아요. 다시 하기는 지운 그림을 키워요
    P(page, "F.delay = 300; F.calls = []; __potato.run('ai.bgCut')"); page.wait_for_function("F.calls.some(c => c.key === 'isnet')")
    P(page, "__potato.run('ai.up2f')"); page.wait_for_function("__potato.ai.jobs.filter(j => j.state === 'run').length === 0", timeout=20000)
    st = P(page, "__potato.ai.jobs.slice(0, 2).map(j => [j.title, j.state, j.text])")
    assert st[0][0].startswith('화질') and st[0][1] == 'err' and '먼저 바꿔서' in st[0][2] and st[1] == ['배경 지우기', 'done', '끝났어요'], st
    assert '배경 지움' in P(page, MW + ".name") and P(page, MW + ".w") == 256 and P(page, "__potato.state.project.canvases[0].w") == 256
    P(page, "F.delay = 0; document.querySelector('.zone-tab[data-panel=\"jobs\"]') || __potato.run('panel.jobs')"); page.click('.zone-tab[data-panel="jobs"]'); page.locator('.job.err >> text=다시 하기').first.click()
    page.wait_for_function("__potato.ai.jobs[0].state === 'done'", timeout=20000)
    assert P(page, MW + ".w") == 512 and '배경 지움 2배' in P(page, MW + ".name"), P(page, MW + ".name")
    # 다시 하기는 되돌리기로 작업이 새로 읽혀도 같은 레이어(id)에 하고, 그 레이어가 없어졌으면 다른 레이어에 하지 않아요
    lid = P(page, L0 + "[0].id"); P(page, "F.fail['run:sr4'] = 'boom'; __potato.run('ai.up2f')"); page.wait_for_function("__potato.ai.jobs[0].state === 'err'")
    P(page, "%s[0].name = '이름 바꿈'; __potato.store.commit('이름'); __potato.store.undo()" % L0); P(page, "delete F.fail['run:sr4']")
    page.locator('.job.err >> text=다시 하기').first.click(); page.wait_for_function("__potato.ai.jobs[0].state === 'done'", timeout=20000)
    assert P(page, L0 + "[0].id") == lid and P(page, MW + ".w") == 1024
    P(page, "F.fail['run:sr4'] = 'boom'; __potato.run('ai.up2f')"); page.wait_for_function("__potato.ai.jobs[0].state === 'err'"); P(page, "delete F.fail['run:sr4']")
    P(page, "__potato.run('layer.delete')"); page.locator('.job.err >> text=다시 하기').first.click(); wait_toast(page, '할 그림판이나 레이어가 없어졌어요')
    assert P(page, "__potato.ai.jobs.filter(j => j.state === 'run').length") == 0; P(page, "__potato.store.undo()"); assert P(page, L0 + ".length") == 1
    # NovelAI 디렉터 도구: 멈추기를 누르기 전에 그림이 이미 왔으면(Anlas를 쓴 그림) 버리지 않고 보관함의 NovelAI 폴더에 넣어요
    P(page, """(() => { __potato.settings.set('naiToken', 'test'); const zip = Uint8Array.from(atob('%s'), c => c.charCodeAt(0)), of = window.fetch;
      window.fetch = (u, o = {}) => String(u).includes('augment-image') ? new Promise(r => setTimeout(() => r(new Response(zip)), 900)) : String(u).includes('subscription') ? Promise.resolve(new Response('{}')) : of(u, o); })()""" % NAI_ZIP)
    n0 = P(page, L0 + ".length"); m0 = P(page, "__potato.state.project.media.length")
    P(page, "__potato.run('nai.lineart')"); page.wait_for_selector('.status .st-job'); page.click('.status .st-job button >> text=멈추기')
    wait_toast(page, '멈추기 전에 이미 그림이 와서'); assert P(page, "__potato.ai.jobs[0].text") == '멈추기 전에 끝났어요'
    assert P(page, L0 + ".length") == n0 and P(page, "__potato.state.project.media.length") == m0 + 1
    assert P(page, "(() => { const m = __potato.state.project.media.at(-1), f = __potato.state.project.folders.find(f => f.id === m.folder); return f && f.name; })()") == 'NovelAI'
    # 말로 그림 고치기(제미나이): 끝나면 진행 알림이 닫히고 되돌리기도 바로 돼요
    png8 = P(page, "new Promise(r => { const c = document.createElement('canvas'); c.width = c.height = 8; c.getContext('2d').fillRect(0, 0, 8, 8); r(c.toDataURL().split(',')[1]); })")
    P(page, """(png => { __potato.settings.set('apiKey', 'k'); const of = window.fetch; window.fetch = (u, o = {}) => String(u).includes('generateContent') ? Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: png } }] }, finishReason: 'STOP' }], usageMetadata: {} }))) : of(u, o); })(%r)""" % png8)
    n0 = P(page, L0 + ".length"); P(page, "__potato.run('ai.editByText')"); page.fill('textarea[aria-label="어떻게 고칠지"]', 'make it blue'); page.click('.dlg-foot >> text=고치기')
    wait_toast(page, '고친 그림을 새 레이어로 올렸어요'); assert page.locator('.toast.busy').count() == 0 and P(page, L0 + ".length") == n0 + 1
    P(page, "document.activeElement && document.activeElement.blur()"); page.keyboard.press('Control+z'); assert P(page, L0 + ".length") == n0
    # 더빙: 도는 동안에도 되돌리기가 되고(작업 내용을 건드리지 않아요), 상태 줄의 멈추기로 기다리던 대사도 바로 끊어요
    P(page, """(() => { const of = window.fetch; window.__polls = 0; window.fetch = (u, o = {}) => { u = String(u); if (!u.includes('/interactions')) return of(u, o); if (!/\\/interactions\\//.test(u)) return Promise.resolve(new Response(JSON.stringify({ id: 'x1', status: 'in_progress' }))); __polls++; return new Promise(r => setTimeout(() => r(new Response(JSON.stringify({ id: 'x1', status: 'in_progress' }))), 150)); }; })()""")
    P(page, "%s[0].name = '더빙 전'; __potato.store.commit('이름 바꾸기')" % L0); h0 = P(page, "__potato.store.history.at")
    page.click('.zone-tab >> text=더빙'); dub_lines(page, ['안녕', '잘 가']); page.click('.zone-body [data-dub="go"]')
    page.wait_for_selector('.status .st-job'); P(page, "document.activeElement && document.activeElement.blur()"); page.keyboard.press('Control+z')
    assert P(page, "__potato.store.history.at") == h0 - 1, '더빙 중에도 되돌리기가 돼요'
    page.wait_for_function("__polls >= 1", timeout=8000); page.click('.status .st-job button >> text=멈추기')
    page.wait_for_function("__potato.ai.jobs[0].title === '더빙' && __potato.ai.jobs[0].state === 'stop'", timeout=5000)
    assert not errs, errs
    br.close()
print('통과')
