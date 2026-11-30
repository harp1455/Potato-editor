# 보관함·개인정보 시험 3: 투명도 끝 비트에만 숨은 NAI 정보(stealth) 알아보기·지우기, 옛 작업 다시 살펴보기, 모든 내보내기에서 지우기,
#   NovelAI 패널 일이 상태 줄 AI 칸·AI 작업 패널에 보이고 거기서 멈추기·다시 하기, 결과는 그림판을 id로 다시 찾아 넣기,
#   NovelAI가 그리는 사이 작업을 바꾸면 결과는 시작한 작업으로(맡겨 둔 되돌리기도 이어짐), AI 작업이 도는 동안 작업을 바꾸면 '기다리기 / 멈추고 바꾸기'
#   python3 -I tests/shell3.py [캡처 폴더]
import base64, gzip, io, json, os, struct, sys, tempfile, zipfile, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
D = tempfile.mkdtemp()
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


# NAI가 만든 것 같은 PNG: text면 글자 칸(tEXt)에 설정, stealth면 투명도 끝 비트에 같은 정보를 gzip으로 (왼쪽 세로줄부터 위에서 아래로)
def nai_png(w, h, prompt, text=True, stealth=False, rgb=(90, 120, 200), base=254, inrgb=False):   # base = 숨은 비트를 얹을 투명도 (128이면 반투명한 곳), inrgb = 빨강·초록·파랑 끝 비트에
    px = [[list(rgb) + [255] for x in range(w)] for y in range(h)]
    info = {'Description': prompt, 'Software': 'NovelAI', 'Source': 'NovelAI Diffusion V4.5 4BDE2A90', 'Comment': json.dumps({'prompt': prompt, 'seed': 4321, 'steps': 28})}
    if stealth:
        pay = gzip.compress(json.dumps(info).encode()); bits = ''.join('%08d' % int(bin(b)[2:]) for b in (b'stealth_rgbcomp' if inrgb else b'stealth_pngcomp')) + '%032d' % int(bin(len(pay) * 8)[2:]) + ''.join('%08d' % int(bin(b)[2:]) for b in pay)
        assert len(bits) <= w * h * (3 if inrgb else 1)
        for i, b in enumerate(bits):
            if inrgb: j, ch = divmod(i, 3); x, y = divmod(j, h); px[y][x][ch] = (px[y][x][ch] & 0xfe) | int(b)
            else: x, y = divmod(i, h); px[y][x][3] = base | int(b)
    rows = b''.join(b'\x00' + bytes(sum(r, [])) for r in px)
    txt = b''.join(chunk(b'tEXt', k.encode() + b'\x00' + v.encode('utf-8')) for k, v in info.items()) if text else b''
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + txt + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def menu(page, top, item):
    page.click('.mb-item >> text=' + top); page.click('.menu >> text=' + item)
def go_to(page, pid):   # 작업 목록(Ctrl+Shift+O)에서 그 작업 열기 (그림판이 여럿이면 Ctrl+Tab은 그림판 탭을 넘겨요)
    page.keyboard.press('Control+Shift+o'); page.click('.proj[data-proj="%s"] .proj-open' % pid)
def wait_toast(page, text, ms=10000):
    page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)


F_TXT, F_HID, F_PLAIN = os.path.join(D, 'nai_글자.png'), os.path.join(D, 'nai_숨은.png'), os.path.join(D, 'plain.png')
open(F_TXT, 'wb').write(nai_png(96, 160, '1girl, secret one', text=True, stealth=True))
open(F_HID, 'wb').write(nai_png(128, 128, '1boy, secret two', text=False, stealth=True, rgb=(30, 160, 90)))
PLAIN = png_bytes(80, 60, lambda x, y: (200, 60 + x, 40, 255)); open(F_PLAIN, 'wb').write(PLAIN)
# 그림 파일 → [NAI 정보로 읽히는지, hasMeta, 숨은 정보 서명이 읽히는지, 파일 종류]
LOOK = """(async b64 => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), b = new Blob([u]), I = await __potato.nai.naiMeta(b);
  return [I ? I.prompt : null, await __potato.files.hasMeta(b), await __potato.files.hasStealth(b), __potato.files.sniff(u)]; })"""
look = lambda page, data: P(page, LOOK + "('%s')" % base64.b64encode(data).decode())
meta = lambda page: {m['name']: m.get('meta') for m in P(page, "__potato.state.project.media.filter(m => !m.hidden)")}
MID = lambda page, n: P(page, "__potato.state.project.media.find(m => m.name === '%s').id" % n)
STORED = "(async n => { const m = __potato.state.project.media.find(m => m.name === n), b = await __potato.store.mediaBlob(m.id); return [!!(await __potato.nai.naiMeta(b)), await __potato.files.hasStealth(b)]; })"

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True)
    page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.store && __potato.files && __potato.nai && __potato.picked && __potato.ai && __potato.batch")
    P(page, "window.showDirectoryPicker = undefined")   # 저장은 ZIP 내려받기로

    # ======== 1부: 투명도 끝 비트에만 숨은 NAI 정보 ========
    # 1) 넣을 때 알아봐요: 글자 칸 없이 숨은 정보만 있는 PNG·WebP도 'NAI 정보 있음'. 보통 그림은 아니에요
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([F_TXT, F_HID, F_PLAIN]); page.wait_for_function("__potato.state.project.media.length === 3")
    # 숨은 정보가 든 WebP(무손실): 브라우저가 화질 1로 구운 WebP는 끝 비트까지 그대로 남아요
    webp = P(page, """(async () => { const b = await __potato.store.mediaBlob(__potato.state.project.media.find(m => m.name === 'nai_숨은.png').id), bmp = await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); const w = await new Promise(r => c.toBlob(r, 'image/webp', 1));
      const u = new Uint8Array(await w.arrayBuffer()); let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s); })()""")
    WEBP = base64.b64decode(webp); assert look(page, WEBP)[:3] == ['1boy, secret two', True, True], look(page, WEBP)
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([{'name': 'nai_숨은.webp', 'mimeType': 'image/webp', 'buffer': WEBP}]); page.wait_for_function("__potato.state.project.media.length === 4")
    assert meta(page) == {'nai_글자.png': True, 'nai_숨은.png': True, 'plain.png': False, 'nai_숨은.webp': True}, meta(page)
    assert page.locator('.media-meta').count() == 3 and P(page, "__potato.state.project.metaV") == 2
    # 되돌리고 다시 해도, 다시 켜도 표시가 남아요 (작업과 함께 저장돼요)
    P(page, "__potato.store.undo()"); page.wait_for_function("__potato.state.project.media.length === 3"); P(page, "__potato.store.redo()"); page.wait_for_function("__potato.state.project.media.length === 4")
    assert meta(page)['nai_숨은.webp'] is True
    P(page, "__potato.store.saveNow()"); page.reload(); page.wait_for_function("window.__potato && __potato.store && __potato.files && __potato.nai && __potato.state.project.media.length === 4")
    assert meta(page) == {'nai_글자.png': True, 'nai_숨은.png': True, 'plain.png': False, 'nai_숨은.webp': True}, meta(page)
    P(page, "window.showDirectoryPicker = undefined")

    # 2) 보관함 전체 저장(Ctrl+Shift+S) '지우고 저장': 숨은 정보까지 지워서 어느 파일도 NAI 정보로 읽히지 않아요. 보통 그림은 원래 파일 그대로, WebP는 WebP 그대로
    P(page, "__potato.run('bin.saveAll')"); page.wait_for_selector('.dlg >> text=3장에 든 프롬프트·설정 정보를 지워요'); shot(page, '01-save')
    page.click('.dlg label:has-text("지우고 저장")')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=저장')
    z = zipfile.ZipFile(dl.value.path()); names = sorted(z.namelist())
    assert names == ['nai_글자.png', 'nai_숨은.png', 'nai_숨은.webp', 'plain.png'], names
    for n in names:
        r = look(page, z.read(n)); assert r[0] is None and r[1] is False and r[2] is False, (n, r)
    assert z.read('plain.png') == PLAIN and look(page, z.read('nai_숨은.webp'))[3] == 'image/webp' and b'tEXt' not in z.read('nai_글자.png')
    wait_toast(page, 'NAI 정보는 지웠어요')
    assert P(page, STORED + "('nai_숨은.png')") == [True, True]   # 보관함의 그림은 그대로
    # '남기고 저장'은 원래 파일 그대로 (보관함 그림 한 장: 우클릭 > 파일로 저장)
    page.click('.media >> text="nai_숨은.png"', button='right'); page.click('.menu >> text=파일로 저장…')
    page.click('.dlg label:has-text("남기고 저장")')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=저장')
    z = zipfile.ZipFile(dl.value.path()); assert z.read('nai_숨은.png') == open(F_HID, 'rb').read()
    P(page, "__potato.settings.set('meta', 'strip')")

    # 3) 일괄 처리에서 손대지 않고 저장해도(형식 그대로) 숨은 정보를 지워요. WebP도요
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-row')
    page.select_option('select[aria-label="fmt"]', 'same'); page.select_option('select[aria-label="meta"]', 'strip')
    with page.expect_download() as dl: page.click('.btn.primary >> text=처리해서 저장')
    z = zipfile.ZipFile(dl.value.path()); bn = sorted(z.namelist()); assert any(n.endswith('.webp') for n in bn), bn
    for n in bn:
        r = look(page, z.read(n)); assert r[0] is None and r[2] is False, (n, r)
    page.keyboard.press('Alt+1')

    # 4) 이미지 작업실 내보내기·영상 한 장 저장도 숨은 정보를 지워요 (Ctrl+E)
    page.dblclick('.media >> text="nai_숨은.png"'); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, "document.activeElement && document.activeElement.blur()")
    with page.expect_download() as dl: page.keyboard.press('Control+e')
    r = look(page, open(dl.value.path(), 'rb').read()); assert r[0] is None and r[2] is False, r
    # 말로 그림 고치기(제미나이)로 보내는 그림에도 숨은 정보가 빠져요 (밖으로 나가는 그림)
    sent = P(page, """(async () => { __potato.settings.set('apiKey', 'test'); let body = null; const of = window.fetch;
      window.fetch = async (u, o = {}) => { if (String(u).includes('generativelanguage')) { body = JSON.parse(o.body); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: body.contents[0].parts[0].inlineData.data } }] } }] })); } return of(u, o); };
      const bmp = await __potato.store.ensureBitmap(__potato.state.project.canvases[0].layers[0].mediaId), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
      try { await __potato.gem.editByText(c, 'make it blue', 'gemini-test'); } catch (e) { /* 보낸 것만 봐요 */ } window.fetch = of; return body && body.contents[0].parts[0].inlineData.data; })()""")
    r = P(page, LOOK + "('%s')" % sent); assert r[0] is None and r[2] is False, r

    # 5) 옛 작업(투명도 정보를 살펴보기 전의 판): 열면 뒤에서 다시 살펴 'NAI 정보 있음'을 고쳐요. 되돌려도 사라지지 않아요
    P(page, """(() => { const S = __potato.store; for (const m of __potato.state.project.media) S.patchMedia(m.id, { meta: false }); S.patchMedia(null, { metaV: 0 }); return S.saveNow(); })()""")
    page.reload(); page.wait_for_function("window.__potato && __potato.store && __potato.files && __potato.state.project.media.length === 4")
    page.wait_for_function("__potato.state.project.metaV === 2", timeout=15000)
    assert meta(page) == {'nai_글자.png': True, 'nai_숨은.png': True, 'plain.png': False, 'nai_숨은.webp': True}, meta(page)
    assert P(page, "__potato.store.history.items.every(it => it.snap.media.find(m => m.name === 'nai_숨은.png').meta)")
    # 6) 'NAI 정보 지우기'(파일 메뉴 명령)는 숨은 정보만 있던 그림도 지워요. 되돌리기로 'NAI 정보 있음'이 돌아오지 않아요 (파일은 이미 바뀌었으니)
    P(page, "__potato.run('bin.strip')"); page.wait_for_selector('.dlg >> text=그림 3장에서'); page.click('.dlg-foot >> text=지우기')
    page.wait_for_function("!__potato.state.project.media.some(m => m.meta)", timeout=15000)
    assert P(page, STORED + "('nai_숨은.png')") == [False, False] and P(page, STORED + "('nai_숨은.webp')") == [False, False]
    P(page, "__potato.store.undo()"); page.wait_for_timeout(200); assert not any(meta(page).values()), meta(page)
    assert P(page, "__potato.cmds().find(c => c.id === 'bin.strip').enabled()") is False   # 이제 지울 것이 없어요
    # 7) 다른 곳에 숨긴 정보도: 반투명한 곳(투명도 128/129)이나 빨강·초록·파랑 끝 비트(stealth_rgbcomp)에 숨긴 것도 알아보고 지워요. 색은 1만큼만 바뀌어요
    STRIP = """(async b64 => { const F = __potato.files, u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), b = new Blob([u], { type: 'image/png' }), o = await F.stripMeta(b), I0 = await __potato.nai.naiMeta(b), I1 = await __potato.nai.naiMeta(o, 'x' + Math.random());
      const px = async x => { const bm = await createImageBitmap(x, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d'); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, bm.width, bm.height).data; };
      const a = await px(b), z = await px(o); let most = 0; for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - z[i]));
      return [I0 && I0.prompt, await F.hasMeta(b), I1, await F.hasMeta(o), await F.hasStealth(o), most]; })"""
    for kind, data in (('반투명', nai_png(96, 120, 'half secret', text=False, stealth=True, base=128)), ('빨강·초록·파랑', nai_png(96, 120, 'rgb secret', text=False, stealth=True, inrgb=True))):
        r = P(page, STRIP + "('%s')" % base64.b64encode(data).decode()); assert r[0] and r[1] is True and r[2] is None and r[3] is False and r[4] is False and r[5] <= 1, (kind, r)
    assert not errs, errs

    # ======== 2부: NovelAI 패널 일은 AI 작업 줄에 (상태 줄에서 멈추기·다시 하기), 결과는 그림판을 id로 ========
    P(page, """(z => { __potato.settings.set('naiToken', 'test'); window.NAI = { delay: 1500, n: 0 }; const zip = Uint8Array.from(atob(z), c => c.charCodeAt(0)), of = window.fetch;
      window.fetch = (u, o = {}) => { u = String(u); if (u.includes('generate-image')) { NAI.n++; const sig = o.signal; return new Promise((res, rej) => { const t = setTimeout(() => res(new Response(zip)), NAI.delay); if (sig) sig.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('stop', 'AbortError')); }); }); }
        if (u.includes('subscription')) return Promise.resolve(new Response('{}')); return of(u, o); }; })('%s')""" % base64.b64encode((lambda zb: (zipfile.ZipFile(zb, 'w').writestr('image_0.png', nai_png(64, 64, 'got it', rgb=(240, 20, 20))), zb.getvalue())[1])(io.BytesIO())).decode())
    page.click('.zone-tab >> text=NovelAI'); page.fill('textarea[aria-label="프롬프트"]', '1girl, solo')
    L0 = "__potato.state.project.canvases[0].layers"
    n0 = P(page, L0 + ".length"); h0 = P(page, "__potato.store.history.items.length")
    page.click('.zone-body button >> text=전체 다시 그리기'); page.wait_for_selector('.status .st-job')
    chip = page.locator('.status .st-job').inner_text(); assert 'NovelAI 전체 다시 그리기' in chip and '멈추기' in chip, chip
    assert P(page, "__potato.ai.jobs[0].title") == 'NovelAI 전체 다시 그리기' and page.locator('.nai-busy').count() == 1
    shot(page, '10-nai-chip')
    page.click('.status .st-job button >> text=멈추기'); page.wait_for_function("__potato.ai.jobs[0].state === 'stop' && !document.querySelector('.nai-busy')")
    assert P(page, L0 + ".length") == n0 and P(page, "__potato.store.history.items.length") == h0
    # AI 작업 패널의 '다시 하기'로 한 번 더 → 끝나면 그림판에 '다시 그림' 레이어
    P(page, "__potato.run('panel.jobs')"); page.wait_for_selector('.job.stop >> text=다시 하기'); page.click('.job.stop >> text=다시 하기')
    page.wait_for_function("__potato.ai.jobs[0].state === 'done'", timeout=10000)
    assert P(page, L0 + ".at(-1).name") == '다시 그림' and P(page, "__potato.store.history.items.at(-1).label") == 'NovelAI로 다시 그리기'
    # 그리는 사이 그림판 객체가 새것으로 바뀌어도(다시 읽기) 같은 id의 그림판에 넣어요
    page.click('.zone-tab >> text=NovelAI'); n1 = P(page, L0 + ".length")
    page.click('.zone-body button >> text=전체 다시 그리기'); page.wait_for_selector('.nai-busy')
    P(page, "(() => { const p = __potato.state.project; p.canvases = JSON.parse(JSON.stringify(p.canvases)); })()")
    page.wait_for_function("!document.querySelector('.nai-busy')", timeout=10000)
    assert P(page, L0 + ".length") == n1 + 1 and P(page, L0 + ".at(-1).name") == '다시 그림'
    # 그리는 사이 다른 그림판(탭)으로 가도 시작한 그림판에 넣고, 보던 그림판의 고르기는 그대로예요
    P(page, "__potato.store.undo()"); cid = P(page, "__potato.state.project.canvases[0].id")
    page.click('.zone-body button >> text=전체 다시 그리기'); page.wait_for_selector('.nai-busy')
    P(page, "__potato.image.openMedias([__potato.state.project.media.find(m => m.name === 'plain.png').id])")
    page.wait_for_function("__potato.state.project.canvases.length === 2 && __potato.state.project.activeCanvas !== '%s'" % cid)
    page.wait_for_function("!document.querySelector('.nai-busy')", timeout=10000); wait_toast(page, '그림판에 결과를 올렸어요')
    cv = P(page, "__potato.state.project.canvases.find(c => c.id === '%s').layers.map(l => l.name)" % cid); assert cv[-1] == '다시 그림', cv
    assert P(page, "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas).layers.every(l => l.name !== '다시 그림')")
    assert not errs, errs

    # ======== 3부: 그리는 사이 작업을 바꾸면 결과는 시작한 작업으로 ========
    pa = P(page, "__potato.state.project.id"); P(page, "(() => { __potato.state.project.name = '작업 가'; __potato.store.commit('이름'); })()")
    P(page, "__potato.run('file.new')"); page.fill('.dlg input[aria-label="작업 이름"]', '작업 나'); page.click('.dlg-foot >> text=만들기'); page.wait_for_function("__potato.state.project.name === '작업 나'")
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([F_PLAIN]); page.wait_for_function("__potato.state.project.media.length === 1")
    pb = P(page, "__potato.state.project.id")
    page.keyboard.press('Control+Tab'); page.wait_for_function("__potato.state.project.id === '%s'" % pa)   # 그림판이 없는 작업에서는 Ctrl+Tab이 작업을 바꿔요
    nm = P(page, "__potato.state.project.media.length"); hl = P(page, "__potato.store.history.items.length")
    page.click('.zone-tab >> text=NovelAI'); page.select_option('select[aria-label="넣을 곳"]', 'new')
    P(page, "NAI.delay = 2500"); page.locator('.nai-go').click(); page.wait_for_selector('.nai-busy')
    P(page, "document.activeElement && document.activeElement.blur()")
    go_to(page, pb); page.wait_for_function("__potato.state.project.id === '%s'" % pb)   # NovelAI만 돌면 묻지 않고 바로 바꿔요
    wait_toast(page, "NovelAI는 계속 그려요. 다 그린 그림은 '작업 가' 작업에 넣어요")
    assert page.locator('.dlg').count() == 0
    P(page, "__potato.store.undo()"); page.wait_for_function("__potato.state.project.media.length === 0")   # 바꾼 작업에서는 되돌리기가 쉬지 않아요
    P(page, "__potato.store.redo()"); page.wait_for_function("__potato.state.project.media.length === 1")
    wait_toast(page, "'작업 가' 작업의 보관함 NovelAI 폴더에 넣었어요", 10000)
    assert P(page, "__potato.state.project.media.length") == 1
    got = P(page, "(async id => (await __potato.store.idb.get('projects', id)).media.filter(m => m.name.startsWith('nai ')).filter(m => !m.name.includes('다시')).map(m => [m.meta, m.w]))('%s')" % pa)
    assert got == [[True, 64]], got
    shot(page, '20-nai-away')
    page.keyboard.press('Control+Tab'); page.wait_for_function("__potato.state.project.id === '%s'" % pa)
    assert P(page, "__potato.state.project.media.length") == nm + 1 and P(page, "__potato.store.history.items.length") == hl + 1   # 맡겨 둔 되돌리기에 한 칸 더해져 이어져요
    assert P(page, "__potato.store.history.items.at(-1).label") == 'NovelAI 그림 받기' and P(page, "__potato.store.folderPath(__potato.state.project.media.at(-1).folder)") == 'NovelAI'
    P(page, "__potato.store.undo()"); page.wait_for_function("__potato.state.project.media.length === %d" % nm); P(page, "__potato.store.redo()"); page.wait_for_function("__potato.state.project.media.length === %d" % (nm + 1))
    # 갔다가 그리는 사이 돌아오면 지금 작업의 그림판(id로 다시 찾은 것)에 넣어요
    P(page, "NAI.delay = 4000; __potato.state.project.activeCanvas = __potato.state.project.canvases[0].id; __potato.emit()"); n2 = P(page, L0 + ".length")
    page.click('.zone-tab >> text=NovelAI'); page.click('.zone-body button >> text=전체 다시 그리기'); page.wait_for_selector('.nai-busy')
    go_to(page, pb); page.wait_for_function("__potato.state.project.id === '%s'" % pb)
    page.keyboard.press('Control+Tab'); page.wait_for_function("__potato.state.project.id === '%s'" % pa)
    page.wait_for_function("!document.querySelector('.nai-busy')", timeout=10000)
    assert P(page, L0 + ".length") == n2 + 1 and P(page, L0 + ".at(-1).name") == '다시 그림' and P(page, "__potato.store.history.items.at(-1).label") == 'NovelAI로 다시 그리기'
    assert not errs, errs

    # ======== 4부: AI 작업이 도는 동안 작업을 바꾸면 '기다리기 / 멈추고 바꾸기' ========
    FAKE = """(() => { window.F = { hang: 0 }; __potato.ai.aiFake(async m => {
      if (m.t === 'init') return { ep: 'wasm', threads: 1 }; if (m.t === 'load') return { ep: 'wasm' };
      if (F.hang) await new Promise(r => setTimeout(r, F.hang));
      const th = m.dims[2], tw = m.dims[3], n = th * tw, RW = tw * 4, RH = th * 4, RN = RW * RH, o = new Float32Array(3 * RN);
      for (let c = 0; c < 3; c++) for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) o[c * RN + y * RW + x] = m.data[c * n + (y >> 2) * tw + (x >> 2)];
      return { data: o, dims: [1, 3, RH, RW] }; }); })()"""
    P(page, "(async ids => { const K = __potato.packs; for (const f of K.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(['czWasm', 'czM_sr4'])")
    P(page, FAKE); P(page, "__potato.ai.AI_LIMIT.grace = 300; F.hang = 2500")
    P(page, "__potato.state.project.sel = __potato.state.project.canvases[0].layers[0].id; __potato.emit()")
    P(page, "__potato.run('ai.up2f')"); page.wait_for_selector('.status .st-job')
    menu(page, '파일', '바로 전 작업으로'); page.wait_for_selector('.dlg >> text=AI 작업 1개가 도는 중이에요')
    t = page.locator('.dlg').inner_text(); assert '지금 도는 일: 화질 2배로 키우기 (빠르게)' in t and '%' in t, t; shot(page, '30-ask')
    page.click('.dlg-foot >> text=기다리기'); page.wait_for_timeout(300); assert P(page, "__potato.state.project.id") == pa
    wait_toast(page, '하던 일이 끝났어요. 이제 다른 작업으로 바꿀 수 있어요', 15000)
    # 멈추고 바꾸기 (작업 목록에서 고른 작업으로): 멈춘 뒤 바로 바꿔요. 결과는 넣지 않아요
    P(page, "F.hang = 8000; __potato.run('ai.up2f')"); page.wait_for_selector('.status .st-job')
    page.keyboard.press('Control+Shift+o'); page.click('.proj[data-proj="%s"] .proj-open' % pb)
    page.wait_for_selector('.dlg >> text=AI 작업 1개가 도는 중이에요'); page.click('.dlg-foot >> text=멈추고 바꾸기')
    page.wait_for_function("__potato.state.project.id === '%s'" % pb, timeout=15000)
    assert P(page, "__potato.ai.jobs[0].state") == 'stop'
    # 새 작업 창도 같아요: 기다리기를 고르면 만들지 않아요
    P(page, "F.hang = 3000"); page.keyboard.press('Control+Tab'); page.wait_for_function("__potato.state.project.id === '%s'" % pa)
    P(page, "__potato.state.project.sel = __potato.state.project.canvases[0].layers[0].id; __potato.run('ai.up2f')"); page.wait_for_selector('.status .st-job')
    P(page, "__potato.run('file.new')"); page.wait_for_selector('.dlg[aria-label="새 작업"]'); page.click('.dlg-foot >> text=만들기')
    page.wait_for_selector('.dlg >> text=AI 작업 1개가 도는 중이에요'); page.click('.dlg-foot >> text=기다리기')
    page.wait_for_timeout(300); assert P(page, "__potato.state.project.id") == pa
    page.keyboard.press('Escape'); page.wait_for_function("__potato.ai.jobs[0].state === 'done'", timeout=15000)
    assert not errs, errs

    # ======== 5부: 제미나이 AI 영상(돈이 드는 일)도 만드는 사이 작업을 바꾸면 시작한 작업의 AI 영상 목록으로 ========
    P(page, """(() => { let polls = 0; __potato.settings.set('apiKey', 'k'); const ok = o => new Response(JSON.stringify(o), { status: 200 });
      window.fetch = async (u, o = {}) => { if (o.body) return ok({ id: 'v1', status: 'in_progress' }); return ++polls < 2 ? ok({ id: 'v1', status: 'in_progress' }) : ok({ id: 'v1', status: 'completed', steps: [{ content: [{ type: 'video', data: btoa('fakevideo'), mime_type: 'video/mp4' }] }] }); }; })()""")
    nv = P(page, "(__potato.state.project.videos || []).length")
    menu(page, 'AI', 'AI 영상 만들기'); page.fill('textarea[aria-label="어떻게 움직일지"]', 'gentle wind'); page.click('.aiv-form button:has-text("영상 만들기")'); page.wait_for_selector('.aiv-item.run')
    page.keyboard.press('Escape'); go_to(page, pb); page.wait_for_function("__potato.state.project.id === '%s'" % pb)
    wait_toast(page, "'작업 가' 작업의 AI 영상 목록에 넣었어요", 40000)
    assert P(page, "(__potato.state.project.videos || []).length") == 0
    assert P(page, "(async id => ((await __potato.store.idb.get('projects', id)).videos || []).map(v => v.prompt))('%s')" % pa)[:1] == ['gentle wind']
    page.keyboard.press('Control+Tab'); page.wait_for_function("__potato.state.project.id === '%s'" % pa)
    assert P(page, "__potato.state.project.videos.length") == nv + 1 and P(page, "__potato.store.history.items.at(-1).label") == 'AI 영상 만들기'
    assert not errs, errs
    print('통과')
