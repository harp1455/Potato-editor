# 보관함·개인정보 시험 3: 투명도 끝 비트에만 숨은 NAI 정보(stealth) 알아보기·지우기, 옛 작업 다시 살펴보기, 모든 내보내기에서 지우기,
#   NovelAI 패널 일이 상태 줄 AI 칸·AI 작업 패널에 보이고 거기서 멈추기·다시 하기, 결과는 그림판을 id로 다시 찾아 넣기,
#   NovelAI가 그리는 사이 작업을 바꾸면 결과는 시작한 작업으로(맡겨 둔 되돌리기도 이어짐), AI 작업이 도는 동안 작업을 바꾸면 '기다리기 / 멈추고 바꾸기',
#   보관함 찾기(이름·폴더·적어 둔 NAI 프롬프트)와 거르기·Ctrl+F, NAIS3에서 새로 온 그림의 NEW 표시·숫자 차례·굴려 보이기·메뉴로 이어서 지켜보기,
#   보관함에서 뺄 때 쓰는 곳(영상 움직임 장면·얹은 그림·일괄 처리 방법·분위기 참고까지) 세어 묻기, 어디로 넣든 숫자 차례
#   python3 -I tests/shell3.py [캡처 폴더]
import base64, functools, gzip, http.server, io, json, os, shutil, struct, sys, tempfile, threading, time, zipfile, zlib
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
def nai_png(w, h, prompt, text=True, stealth=False, rgb=(90, 120, 200), base=254, inrgb=False, chars=None):   # base = 숨은 비트를 얹을 투명도 (128이면 반투명한 곳), inrgb = 빨강·초록·파랑 끝 비트에, chars = 인물별 설명
    px = [[list(rgb) + [255] for x in range(w)] for y in range(h)]
    com = {'prompt': prompt, 'seed': 4321, 'steps': 28}
    if chars: com['v4_prompt'] = {'caption': {'base_caption': prompt, 'char_captions': [{'char_caption': c, 'centers': [{'x': 0.5, 'y': 0.5}]} for c in chars]}}
    info = {'Description': prompt, 'Software': 'NovelAI', 'Source': 'NovelAI Diffusion V4.5 4BDE2A90', 'Comment': json.dumps(com)}
    if stealth:
        pay = gzip.compress(json.dumps(info).encode()); bits = ''.join('%08d' % int(bin(b)[2:]) for b in (b'stealth_rgbcomp' if inrgb else b'stealth_pngcomp')) + '%032d' % int(bin(len(pay) * 8)[2:]) + ''.join('%08d' % int(bin(b)[2:]) for b in pay)
        assert len(bits) <= w * h * (3 if inrgb else 1)
        for i, b in enumerate(bits):
            if inrgb: j, ch = divmod(i, 3); x, y = divmod(j, h); px[y][x][ch] = (px[y][x][ch] & 0xfe) | int(b)
            else: x, y = divmod(i, h); px[y][x][3] = base | int(b)
    rows = b''.join(b'\x00' + bytes(sum(r, [])) for r in px)
    txt = b''.join(chunk(b'tEXt', k.encode() + b'\x00' + v.encode('utf-8')) for k, v in info.items()) if text else b''
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + txt + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def menu(page, top, item):   # item = '작은 메뉴 > 줄'이면 옆으로 펼치는 작은 메뉴(▸)를 열고 눌러요
    page.click('.mb-item >> text=' + top)
    for part in item.split(' > ')[:-1]: page.click('.menu-more >> text=' + part)
    page.click('.menu >> text=' + item.split(' > ')[-1])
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
    page.select_option('select[data-k="fmt"]', 'same'); page.select_option('select[data-k="meta"]', 'strip')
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
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % pa)   # HTML판의 작업 바꾸기는 Ctrl+` (Ctrl+Tab은 브라우저가 가져가요)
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
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % pa)
    assert P(page, "__potato.state.project.media.length") == nm + 1 and P(page, "__potato.store.history.items.length") == hl + 1   # 맡겨 둔 되돌리기에 한 칸 더해져 이어져요
    assert P(page, "__potato.store.history.items.at(-1).label") == 'NovelAI 그림 받기' and P(page, "__potato.store.folderPath(__potato.state.project.media.at(-1).folder)") == 'NovelAI'
    P(page, "__potato.store.undo()"); page.wait_for_function("__potato.state.project.media.length === %d" % nm); P(page, "__potato.store.redo()"); page.wait_for_function("__potato.state.project.media.length === %d" % (nm + 1))
    # 갔다가 그리는 사이 돌아오면 지금 작업의 그림판(id로 다시 찾은 것)에 넣어요
    P(page, "NAI.delay = 4000; __potato.state.project.activeCanvas = __potato.state.project.canvases[0].id; __potato.emit()"); n2 = P(page, L0 + ".length")
    page.click('.zone-tab >> text=NovelAI'); page.click('.zone-body button >> text=전체 다시 그리기'); page.wait_for_selector('.nai-busy')
    go_to(page, pb); page.wait_for_function("__potato.state.project.id === '%s'" % pb)
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % pa)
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
    P(page, "F.hang = 3000"); page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % pa)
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
    menu(page, 'AI', '제미나이 > AI 영상 만들기'); page.fill('textarea[aria-label="어떻게 움직일지"]', 'gentle wind'); page.click('.aiv-form button:has-text("영상 만들기")'); page.wait_for_selector('.aiv-item.run')
    page.keyboard.press('Escape'); go_to(page, pb); page.wait_for_function("__potato.state.project.id === '%s'" % pb)
    wait_toast(page, "'작업 가' 작업의 AI 영상 목록에 넣었어요", 40000)
    assert P(page, "(__potato.state.project.videos || []).length") == 0
    assert P(page, "(async id => ((await __potato.store.idb.get('projects', id)).videos || []).map(v => v.prompt))('%s')" % pa)[:1] == ['gentle wind']
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % pa)
    assert P(page, "__potato.state.project.videos.length") == nv + 1 and P(page, "__potato.store.history.items.at(-1).label") == 'AI 영상 만들기'
    assert not errs, errs

    # ======== 6부: 보관함 찾기(이름·폴더·프롬프트)와 거르기, Ctrl+F ========
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.store && __potato.files && __potato.nai && __potato.picked && __potato.video && __potato.cut")
    F_CH = os.path.join(D, 'nai_인물.png'); open(F_CH, 'wb').write(nai_png(64, 64, 'masterpiece, 0.7::artist:potato::, {smile}', chars=['long_hair girl, red eyes', 'blue eyes boy']))
    EP = [os.path.join(D, n) for n in ('ep10.png', 'ep2.png', 'ep1.png')]
    for i, f in enumerate(EP): open(f, 'wb').write(png_bytes(40, 30 + i, lambda x, y: (10, 200, 90, 255)))
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([F_TXT, F_HID, F_PLAIN, F_CH] + EP); page.wait_for_function("__potato.state.project.media.length === 7")
    # 1) 넣을 때 NAI 프롬프트를 찾기용으로 짧게 적어 둬요 (세기 표시·괄호·품질 태그는 빼고, 인물별 설명까지). 보통 그림은 없어요. 이름은 숫자 차례
    pr = {m['name']: m.get('prompt') for m in P(page, "__potato.state.project.media")}
    assert pr == {'ep1.png': None, 'ep2.png': None, 'ep10.png': None, 'nai_글자.png': '1girl, secret one', 'nai_숨은.png': '1boy, secret two', 'nai_인물.png': 'artist:potato, smile, long_hair girl, red eyes, blue eyes boy', 'plain.png': None}, pr
    assert [m['name'] for m in P(page, "__potato.state.project.media")][:3] == ['ep1.png', 'ep2.png', 'ep10.png']
    # 되돌리기 기록에는 같은 글을 같이 써요 (기록이 많아도 메모리가 늘지 않게). 저장한 작업에도 들어가요
    assert P(page, "(() => { const s = __potato.store.history.items.at(-1).snap; return s.media.every((m, i) => m.prompt === __potato.state.project.media[i].prompt) && s !== __potato.state.project; })()")
    P(page, "__potato.store.saveNow()"); assert P(page, "(async () => (await __potato.store.idb.get('projects', __potato.state.project.id)).media.find(m => m.name === 'nai_숨은.png').prompt)()") == '1boy, secret two'
    names = lambda: P(page, "[...document.querySelectorAll('.bin-tree .media .media-name')].map(e => e.textContent)")
    hits = lambda: P(page, "(e => e ? e.textContent : null)(document.querySelector('.bin-hits'))")
    def find(q): page.fill('[aria-label="보관함에서 찾기"]', q); page.wait_for_timeout(260)
    # 2) 찾기 칸에 적으면 (잠깐 뒤에) 맞는 그림만: 프롬프트, 밑줄=띄어쓰기, 쉼표로 나눈 태그, 띄어 쓴 낱말
    page.click('[aria-label="보관함에서 찾기"]'); page.keyboard.type('secret'); page.wait_for_timeout(260)
    assert names() == ['nai_글자.png', 'nai_숨은.png'], names()
    assert hits().startswith('7장 가운데 2장'), hits(); shot(page, '60-find')
    find('secret_two'); assert names() == ['nai_숨은.png'], names()
    find('red eyes, smile'); assert names() == ['nai_인물.png'], names()
    find('eyes blue'); assert names() == ['nai_인물.png'], names()
    find('girl, secret'); assert names() == ['nai_글자.png'], names()
    find('EP1'); assert names() == ['ep1.png', 'ep10.png'], names()
    # 폴더 이름으로도: '1화' 폴더에 넣고 찾으면 그 폴더 그림. 접어 둔 폴더도 찾는 동안에는 펴서 보이고, 찾기를 풀면 다시 접혀 있어요
    P(page, "(() => { const S = __potato.store, f = S.ensureFolder('1화'); __potato.state.project.media.filter(m => /^ep/.test(m.name)).forEach(m => { m.folder = f; }); S.commit('폴더로'); })()")
    find(''); page.click('.fold >> text=1화'); page.wait_for_timeout(100); assert names() == ['nai_글자.png', 'nai_숨은.png', 'nai_인물.png', 'plain.png'], names()
    find('1화'); assert names() == ['ep1.png', 'ep2.png', 'ep10.png'], names()
    assert P(page, "document.querySelector('.fold-count').textContent") == '3'
    # 3) Esc: 적은 것을 지우고, 한 번 더 누르면 보관함으로. 없는 말이면 '맞는 그림이 없어요'와 풀기 단추
    page.keyboard.press('Escape'); page.wait_for_timeout(60); assert names() == ['nai_글자.png', 'nai_숨은.png', 'nai_인물.png', 'plain.png'] and hits() is None
    assert P(page, "document.activeElement.getAttribute('aria-label')") == '보관함에서 찾기'
    page.keyboard.press('Escape'); assert P(page, "document.activeElement.classList.contains('bin-tree')")
    find('zzz없는말'); assert names() == [] and "에 맞는 그림이 없어요" in page.locator('.bin-tree').inner_text()
    page.click('.bin-tree >> text=찾기·거르기 풀기'); page.wait_for_timeout(60); assert len(names()) == 4 and P(page, "document.querySelector('.bin-find input').value") == ''
    # 4) Ctrl+F: 그림판 쪽을 누른 뒤에도, 컷 작업실에서도 보관함 찾기 칸으로 (다른 Ctrl+F 단축키가 없어요)
    page.mouse.click(800, 400); page.keyboard.press('Control+f'); assert P(page, "document.activeElement.getAttribute('aria-label')") == '보관함에서 찾기'
    page.keyboard.type('two'); page.wait_for_timeout(260); assert names() == ['nai_숨은.png']
    # ↓·Enter: 찾은 첫 그림으로 가서 골라요. 한 번 더 Enter면 지금 작업실에 놓아요
    page.keyboard.press('Enter'); assert P(page, "document.activeElement.dataset.id") == P(page, "__potato.state.project.media.find(m => m.name === 'nai_숨은.png').id") and len(P(page, "[...__potato.picked]")) == 1
    page.keyboard.press('Enter'); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(200)
    page.mouse.click(800, 400); page.keyboard.press('Control+f'); assert P(page, "document.activeElement.getAttribute('aria-label')") == '보관함에서 찾기'
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(100)
    # 보관함 자리를 접어 두었어도 Ctrl+F면 펴서 찾기 칸으로
    P(page, "__potato.run('view.foldLeft')"); page.wait_for_timeout(100); assert not P(page, "!!(document.querySelector('.bin-find input') || {}).offsetParent")
    page.mouse.click(800, 400); page.keyboard.press('Control+f'); page.wait_for_function("document.activeElement && document.activeElement.getAttribute('aria-label') === '보관함에서 찾기'")
    # 5) 거르기: NAI 정보 있음, 사용 중(그림판에 올린 것), 안 쓰는 그림. 찾을 말과 함께도 돼요. Ctrl+A는 보이는 것만 골라요
    find('')
    page.click('[aria-label="보관함 거르기"]'); page.click('.menu >> text=NAI 정보 있는 그림만'); page.wait_for_timeout(60)
    assert names() == ['nai_글자.png', 'nai_숨은.png', 'nai_인물.png'] and 'NAI 정보 있음' in hits(), (names(), hits())
    assert P(page, "document.querySelector('[aria-label=\"보관함 거르기\"]').getAttribute('aria-pressed')") == 'true'
    page.click('[aria-label="보관함 거르기"]'); page.click('.menu >> text=사용 중인 그림만'); page.wait_for_timeout(60); assert names() == ['nai_숨은.png'], names()
    page.click('[aria-label="보관함 거르기"]'); page.click('.menu >> text=안 쓰는 그림만'); page.wait_for_timeout(60); assert names() == ['nai_글자.png', 'nai_인물.png'], names()
    find('girl'); assert names() == ['nai_글자.png', 'nai_인물.png']
    page.click('.bin-tree .media >> nth=0'); page.keyboard.press('Control+a'); assert len(P(page, "[...__potato.picked]")) == 2
    page.click('.bin-hits [aria-label="찾기·거르기 풀기"]'); page.wait_for_timeout(60); assert hits() is None and len(names()) == 4
    # 명령 찾기에서도 거르기를 켜고 풀어요
    P(page, "__potato.run('bin.filterUnused')"); page.wait_for_timeout(60); assert names() == ['ep1.png', 'ep2.png', 'ep10.png', 'nai_글자.png', 'nai_인물.png', 'plain.png'], names()   # 접어 둔 폴더도 거르는 동안에는 펴서
    P(page, "__potato.run('bin.findClear')"); page.wait_for_timeout(60); assert hits() is None
    # 6) 예전에 넣은 그림(프롬프트를 안 적어 둔 그림)은 쉬는 틈에 읽어 적어요. 다시 켜도, 되돌려도 남아요
    P(page, "__potato.store.patchMedia(new Map(__potato.state.project.media.map(m => [m.id, { prompt: undefined }])))")
    page.reload()
    page.wait_for_function("window.__potato && __potato.store && __potato.state.project && __potato.state.project.media.length === 7")
    page.wait_for_function("__potato.state.project.media.filter(m => m.prompt).length === 3", timeout=15000)
    P(page, "__potato.store.undo()"); page.wait_for_timeout(100); assert P(page, "__potato.state.project.media.filter(m => m.prompt).length") == 3
    P(page, "__potato.store.redo()")
    page.click('[aria-label="보관함에서 찾기"]'); page.keyboard.type('boy'); page.wait_for_timeout(260); assert names() == ['nai_숨은.png', 'nai_인물.png'], names()
    find('')
    # 7) NAI 정보를 지우면 적어 둔 프롬프트도 지워요: 지금 작업, 되돌리기 기록, 그 그림을 함께 쓰는 복제한 작업까지
    cp = P(page, "__potato.store.copyProject(__potato.state.project.id, '사본').then(q => q.id)")
    mid = P(page, "__potato.state.project.media.find(m => m.name === 'nai_글자.png').id")
    page.click('.bin-tree .media[data-id="%s"]' % mid, button='right'); page.click('.menu >> text=NAI 정보 지우기'); page.click('.dlg-foot >> text=지우기')
    wait_toast(page, 'NAI 정보를 지웠어요')
    assert P(page, "__potato.state.project.media.find(m => m.id === '%s').prompt" % mid) is None
    assert P(page, "__potato.store.history.items.every(x => !(x.snap.media.find(m => m.id === '%s') || {}).prompt)" % mid)
    assert P(page, "(async () => (await __potato.store.idb.get('projects', '%s')).media.find(m => m.id === '%s').prompt)()" % (cp, mid)) is None
    assert P(page, "(async () => (await __potato.store.idb.get('projects', '%s')).media.filter(m => m.prompt).length)()" % cp) == 2
    find('secret'); assert names() == ['nai_숨은.png'], names()
    find('')
    # 8) 그림이 2000장이어도: 적는 동안 한 번만 다시 그리고, 찾은 것만 그려요
    P(page, """(() => { const S = __potato.state, p = S.project, base = p.media.slice(); for (let f = 0; f < 20; f++) p.folders.push({ id: 'fold' + f, name: 'ep' + (f + 1), parent: null });
      for (let i = 0; i < 2000; i++) { const b = base[i % base.length], id = 'm' + (Date.now() - 1e6 + i).toString(36) + 'zz' + i; p.media.push({ ...b, id, name: 'pic ' + i + '.png', folder: 'fold' + (i % 20) }); S.thumbs.set(id, S.thumbs.get(b.id)); }
      __potato.store.commit('많이'); })()""")
    page.wait_for_function("document.querySelectorAll('.bin-tree .media').length === 2007")   # 찾기 칸에 초점이 있어도 새 그림이 보여요
    P(page, "window.__n = 0; new MutationObserver(l => { for (const r of l) for (const n of r.addedNodes) if (n.classList && n.classList.contains('bin-tree')) __n++; }).observe(document.querySelector('.bin-panel'), { childList: true, subtree: true })")
    t0 = time.time(); page.click('[aria-label="보관함에서 찾기"]'); page.keyboard.type('pic 1999', delay=20); page.wait_for_function("document.querySelectorAll('.bin-tree .media').length === 1")
    assert P(page, "__n") == 1, P(page, "__n")
    t = P(page, "(() => { const i = document.querySelector('.bin-find input'), t = performance.now(); i.value = 'boy'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return performance.now() - t; })()")
    assert P(page, "document.querySelectorAll('.bin-tree .media').length") > 500 and t < 2500, t
    assert not errs, errs
    ctx.close()
    # ======== 7부: NAIS3에서 새로 온 그림 — 숫자 차례로 넣고, NEW 표시가 놓거나 '모두 봤어요'까지 남고, 보관함이 그 자리로 굴러가요 ========
    root = tempfile.mkdtemp(); shutil.copy(os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html'), root)
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=root)); threading.Thread(target=srv.serve_forever, daemon=True).start()
    URL = 'http://127.0.0.1:%d/index.html' % srv.server_address[1]
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(URL); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.store && __potato.link && __potato.ai && __potato.picked")
    MANY = [os.path.join(D, 'many', 'a%02d.png' % i) for i in range(40)]; os.makedirs(os.path.join(D, 'many'), exist_ok=True)
    for i, f in enumerate(MANY): open(f, 'wb').write(png_bytes(30, 30, lambda x, y: (i * 6, 90, 160, 255)))
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(MANY); page.wait_for_function("__potato.state.project.media.length === 40")
    P(page, "(() => { const S = __potato.store, f = S.ensureFolder('먼저 넣은 그림'); __potato.state.project.media.forEach(m => { m.folder = f; }); S.commit('폴더로'); })()")
    OPFS = """(async () => { const root = await navigator.storage.getDirectory(), dir = await root.getDirectoryHandle('nais3', { create: true });
        const png = async w => { const c = document.createElement('canvas'); c.width = w; c.height = 20; c.getContext('2d').fillRect(0, 0, w, 20); return new Promise(r => c.toBlob(r, 'image/png')); };
        window.__put = async (name, w) => { const f = await dir.getFileHandle(name, { create: true }), wr = await f.createWritable(); await wr.write(await png(w)); await wr.close(); };
        window.showDirectoryPicker = async () => dir; window.__dir = dir; })()"""
    P(page, OPFS)
    menu(page, 'AI', 'NAIS3 > NAIS3 저장 폴더 지켜보기'); page.wait_for_function("__potato.link.linkState().on")
    new_ids = lambda: P(page, "__potato.state.project.media.filter(m => m.fresh).map(m => m.name)")
    tags = lambda: P(page, "[...document.querySelectorAll('.bin-tree .media')].filter(e => e.querySelector('.media-tag.new')).map(e => e.querySelector('.media-name').textContent)")
    # 1) 한꺼번에 여러 장이 생겨도 이름의 숫자 차례로 (1, 2, 10). 보관함은 그 자리로 굴러가고, 초점은 그대로예요
    page.mouse.click(800, 420); P(page, "document.querySelector('.bin-panel').scrollTop = 0"); fo = P(page, "document.activeElement.tagName")
    P(page, "Promise.all(['b 10.png', 'b 2.png', 'b 1.png'].map((n, i) => __put(n, 30 + i)))")
    page.wait_for_function("__potato.state.project.media.length === 43", timeout=10000); page.wait_for_timeout(300)
    assert [m['name'] for m in P(page, "__potato.state.project.media.slice(-3)")] == ['b 1.png', 'b 2.png', 'b 10.png']
    assert new_ids() == ['b 1.png', 'b 2.png', 'b 10.png'] and tags() == ['b 1.png', 'b 2.png', 'b 10.png'], (new_ids(), tags())
    assert '3장' in P(page, "document.querySelector('.bin-new').textContent")
    vis = P(page, """(() => { const z = document.querySelector('.bin-panel'), zr = z.getBoundingClientRect(), r = document.querySelector('.bin-tree .media[data-id="' + __potato.state.project.media.at(-3).id + '"]').getBoundingClientRect(); return [z.scrollTop, r.top >= zr.top && r.bottom <= zr.bottom]; })()""")
    assert vis[0] > 0 and vis[1], vis
    assert P(page, "document.activeElement.tagName") == fo; shot(page, '70-new')
    # 보관함 위에 마우스를 두고 있으면 굴리지 않아요
    page.hover('.bin-tree .media >> nth=0'); P(page, "document.querySelector('.bin-panel').scrollTop = 0")
    P(page, "__put('b 3.png', 40)"); page.wait_for_function("__potato.state.project.media.length === 44", timeout=10000); page.wait_for_timeout(300)
    assert P(page, "document.querySelector('.bin-panel').scrollTop") == 0 and len(new_ids()) == 4
    # 2) 놓으면 그 그림의 NEW는 사라지고, 되돌려도 다시 생기지 않아요. 다른 그림은 그대로
    page.dblclick('.bin-tree .media[data-id="%s"]' % P(page, "__potato.state.project.media.find(m => m.name === 'b 2.png').id"))
    page.wait_for_function("__potato.state.project.canvases.length === 1"); page.wait_for_timeout(100)
    assert new_ids() == ['b 1.png', 'b 10.png', 'b 3.png'], new_ids()
    P(page, "__potato.store.undo()"); page.wait_for_function("__potato.state.project.canvases.length === 0"); assert 'b 2.png' not in new_ids()
    # 3) 지켜보던 채로 닫은 뒤 허락을 다시 받아야 할 때: AI 메뉴의 '지켜보기'로 켜도 이어서 지켜봐요 (닫혀 있던 동안 생긴 그림까지)
    P(page, "__potato.link.stopWatch()"); m0 = P(page, "__potato.state.project.media.length")
    P(page, "__put('late.png', 52)"); page.wait_for_timeout(900)
    P(page, "__potato.settings.set('linkOn', true); __dir.queryPermission = async () => (window.__ok ? 'granted' : 'prompt'); __dir.requestPermission = async () => { window.__ok = true; return 'granted'; }; 0")
    assert P(page, "__potato.ai.aiHooks.link.resumeWatch()") is False and P(page, "__potato.link.linkState().resume") is True
    menu(page, 'AI', 'NAIS3 > NAIS3 저장 폴더 지켜보기'); page.wait_for_function("__potato.link.linkState().on")
    wait_toast(page, '닫혀 있던 동안 생긴 그림 1장도'); page.wait_for_function("__potato.state.project.media.length === %d" % (m0 + 1), timeout=10000)
    assert P(page, "__potato.state.project.media.at(-1).name") == 'late.png' and new_ids() == ['b 1.png', 'b 10.png', 'b 3.png', 'late.png']
    # 4) 다시 켜도 NEW가 남아요. '고르기'는 새로 온 그림을 모두 골라요
    P(page, "__potato.link.stopWatch(); __potato.store.saveNow()"); page.reload(); page.wait_for_function("window.__potato && __potato.store && __potato.state.project && __potato.state.project.media.length === 45")
    page.wait_for_selector('.bin-new'); assert len(tags()) == 4
    page.click('.bin-new >> text=고르기'); assert sorted(P(page, "[...__potato.picked].map(id => __potato.state.project.media.find(m => m.id === id).name)")) == ['b 1.png', 'b 10.png', 'b 3.png', 'late.png']
    # 거르기의 '새로 온 그림만'
    page.click('[aria-label="보관함 거르기"]'); page.click('.menu >> text=새로 온 그림만'); page.wait_for_timeout(60)
    assert P(page, "[...document.querySelectorAll('.bin-tree .media .media-name')].map(e => e.textContent)") == ['b 1.png', 'b 10.png', 'b 3.png', 'late.png']
    # 5) '모두 봤어요': 표시와 줄이 사라지고 거르기도 풀려요
    page.click('.bin-new >> text=모두 봤어요'); page.wait_for_timeout(100)
    assert new_ids() == [] and not P(page, "!!document.querySelector('.bin-new')") and P(page, "document.querySelectorAll('.bin-tree .media').length") == 45
    assert P(page, "__potato.store.history.items.every(x => x.snap.media.every(m => !m.fresh))")
    # 6) (검수) 가져오는 사이 작업을 바꿔도 그림이 사라지거나 엉뚱한 작업에 들어가지 않아요: 가져오기를 다 한 뒤에 바꿔요 (가져오기는 그때 열려 있던 작업에)
    pa7 = P(page, "__potato.state.project.id"); n7 = P(page, "__potato.state.project.media.length")
    pb7 = P(page, "__potato.store.newProject('NAIS3 둘').then(() => __potato.state.project.id)"); go_to(page, pa7); page.wait_for_function("__potato.state.project.id === '%s'" % pa7)
    P(page, OPFS); P(page, "__potato.link.startWatch(true)"); page.wait_for_function("__potato.link.linkState().on")
    P(page, """(() => { const orig = __dir.entries.bind(__dir); __dir.entries = async function* () { if (window.__slow) { window.__slow = false; window.__listing = true; await new Promise(r => setTimeout(r, 1500)); } yield* orig(); }; })()""")
    P(page, "__put('race.png', 33)"); page.wait_for_timeout(900); P(page, "window.__slow = true")
    page.wait_for_function("window.__listing === true", timeout=6000)
    go_to(page, pb7); page.wait_for_function("__potato.state.project.id === '%s'" % pb7, timeout=10000)
    assert P(page, "__potato.state.project.media.length") == 0
    assert P(page, "(async id => (await __potato.store.idb.get('projects', id)).media.map(m => m.name))('%s')" % pa7)[-1] == 'race.png'
    assert len(P(page, "(async id => (await __potato.store.idb.get('projects', id)).media)('%s')" % pa7)) == n7 + 1
    P(page, "__potato.link.stopWatch()")
    srv.shutdown()
    assert not errs, errs
    ctx.close()
    # ======== 8부: 보관함에서 빼기 — 그림을 쓰는 곳을 모두 세어 물어요 (그림판·컷·스티커·영상 장면·움직임 장면·얹은 그림·움직임의 원본·일괄 처리 방법·NovelAI 분위기 참고) ========
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.store && __potato.video && __potato.cut && __potato.picked && __potato.tidy")
    os.makedirs(os.path.join(D, 'use'), exist_ok=True); U = [os.path.join(D, 'use', 'u%d.png' % i) for i in range(1, 11)]
    for i, f in enumerate(U): open(f, 'wb').write(png_bytes(40, 30, lambda x, y: (20 * i, 120, 200 - 15 * i, 255)))
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(U); page.wait_for_function("__potato.state.project.media.length === 10")
    I = P(page, "Object.fromEntries(__potato.state.project.media.map(m => [m.name.replace('.png', ''), m.id]))")
    assert list(I) == ['u%d' % i for i in range(1, 11)]
    # NovelAI 분위기 참고 그림(u10)은 NovelAI 패널 설정에 있어요 (다시 켜면 읽어요)
    P(page, "__potato.settings.set('nai', { ...(__potato.settings.get('nai') || {}), vibe: { id: '%s', strength: 0.6, info: 1 } }); __potato.store.saveNow()" % I['u10'])
    page.reload(); page.wait_for_function("window.__potato && __potato.store && __potato.video && __potato.cut && __potato.picked && __potato.tidy && __potato.state.project && __potato.state.project.media.length === 10")
    # u1 그림판 레이어, u2 컷, u3 스티커, u4 영상 장면, u5·u6 묶은 움직임 장면의 장, u7 캐릭터 움직임 장면의 원본, u8 장면 위에 얹은 그림, u9 일괄 처리 '내 방법'의 위 레이어
    page.dblclick('.bin-tree .media[data-id="%s"]' % I['u1']); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(150); P(page, "__potato.run('cut.newPage')")
    P(page, "__potato.cut.placeInCut(['%s'])" % I['u2']); P(page, "__potato.cut.placeSticker('%s')" % I['u3'])
    P(page, "__potato.settings.set('room', 'video')"); page.wait_for_timeout(150); P(page, "__potato.video.addScenes(['%s'])" % I['u4'])
    P(page, """(async I => { const S = __potato.store, s = __potato.video.seqOf(), c = document.createElement('canvas'); c.width = c.height = 16; const b = await new Promise(r => c.toBlob(r, 'image/png'));
      const hf = await S.addMedia(new File([b], '움직임 001.png', { type: 'image/png' }), null, { hidden: true });
      s.scenes.push({ id: 'sq1', seq: [I.u5, I.u6], sd: [0.5, 0.5], from: 0, dur: 1, fit: 'contain', loop: true, name: '묶음' }, { id: 'rg1', seq: [hf.id], sd: 0.1, from: 0, dur: 1, fit: 'contain', loop: true, name: '캐릭터', rig: { key: 'k1', src: I.u7 } });
      (s.overs || (s.overs = [])).push({ id: 'o1', mediaId: I.u8, t0: 0, dur: 1, x: 50, y: 50, size: 30, opacity: 1 }); S.commit('장면 넣기'); })""" + "(%s)" % json.dumps(I))
    P(page, "__potato.settings.set('batchRecipes', [{ id: 'r1', name: '로고 얹기', opts: { snap: { c: { layers: [{ mediaId: '' }, { mediaId: '%s' }] } } } }])" % I['u9'])
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(150)
    names = lambda: P(page, "[...document.querySelectorAll('.bin-tree .media .media-name')].map(e => e.textContent.replace('.png', ''))")
    # 1) '사용 중' 표시와 거르기: 움직임 장면의 장·원본, 얹은 그림만으로 쓰는 그림도 '사용 중'이에요
    used = P(page, "[...document.querySelectorAll('.bin-tree .media')].filter(e => e.querySelector('.media-tag.used')).map(e => e.querySelector('.media-name').textContent.replace('.png', ''))")
    assert used == ['u%d' % i for i in range(1, 9)], used
    P(page, "__potato.run('bin.filterUnused')"); page.wait_for_timeout(60); assert names() == ['u9', 'u10'], names()
    P(page, "__potato.run('bin.filterUsed')"); page.wait_for_timeout(60); assert names() == ['u%d' % i for i in range(1, 9)], names()
    P(page, "__potato.run('bin.findClear')"); page.wait_for_timeout(60)
    # 2) 모두 골라 Delete: 쓰는 곳을 모두 세어 알려 줘요
    page.click('.bin-tree .media >> nth=0'); page.keyboard.press('Control+a'); page.keyboard.press('Delete'); page.wait_for_selector('.dlg >> text=보관함에서 빼기')
    t = page.locator('.dlg').inner_text(); shot(page, '80-remove')
    assert "고른 그림 10장 가운데 9장을 그림판 레이어 1개, 컷 1개, 스티커 1개, 영상 장면 2개, 장면 위에 얹은 그림 1개, 움직임 장면의 원본 1개, 일괄 처리 '내 방법' 1개, NovelAI 분위기 참고 그림에서 쓰고 있어요." in t, t
    assert '쓰는 곳에서도 지우면 레이어·스티커·장면·얹은 그림은 빠지고, 컷은 그림 없는 빈 컷이 되고, 움직임 장면에서는 그 장만 빠지고, NovelAI 분위기 참고는 꺼져요. 움직임 장면은 원본이 없어도 그대로 움직여요. 일괄 처리 방법은 어느 쪽이든 그 그림을 그대로 써요.' in t, t
    # 쓰는 곳에서도 지우기: 레이어·스티커·장면·얹은 그림은 빠지고 컷은 비고, 묶은 움직임 장면은 장이 다 빠져 없어지고, 캐릭터 움직임 장면은 그대로
    page.click('.dlg-foot >> text=쓰는 곳에서도 지우기'); page.wait_for_function("__potato.state.project.media.filter(m => !m.hidden).length === 0")
    p = P(page, "__potato.state.project")
    assert p['canvases'][0]['layers'] == [] and [(e['type'], e.get('mediaId')) for e in p['pages'][0]['els']] == [('panel', None), ('panel', None)], p['pages'][0]['els']   # 새 페이지의 빈 컷, u2를 담았던 컷
    s = p['sequences'][0]; assert [x['id'] for x in s['scenes']] == ['rg1'] and s.get('overs') == [], s
    assert P(page, "__potato.store.history.items.at(-1).label") == '그림 10장 빼기'
    # 일괄 처리 방법이 쓰는 그림 파일은 정리해도 남아 있어요 (방법이 그대로 써요)
    assert P(page, "__potato.store.gcBlobs(['%s'], 0).then(() => __potato.store.idb.get('blobs', '%s')).then(b => !!b)" % (I['u9'], I['u9']))
    P(page, "__potato.store.undo()"); page.wait_for_function("__potato.state.project.media.filter(m => !m.hidden).length === 10")
    assert len(P(page, "__potato.video.seqOf().scenes")) == 3 and P(page, "__potato.state.project.canvases[0].layers.length") == 1
    # 3) 보관함에서만 빼기: 쓰는 곳은 그대로, 목록에서만 감춰요. NovelAI 분위기 참고 그림도 남겨 두고(감춤), 일괄 처리 방법에만 든 그림은 빼요.
    #    '안 쓰는 그림 정리'를 해도 영상·컷에서만 쓰는 그림은 지우지 않아요
    page.click('.bin-tree .media >> nth=0'); page.keyboard.press('Control+a'); page.keyboard.press('Delete'); page.click('.dlg-foot >> text=보관함에서만 빼기')
    page.wait_for_function("__potato.state.project.media.filter(m => !m.hidden).length === 0")
    hid = P(page, "__potato.state.project.media.filter(m => m.hidden).map(m => m.name.replace('.png', ''))")
    assert sorted(hid) == sorted(['u%d' % i for i in range(1, 9)] + ['u10', '움직임 001']), hid
    assert P(page, "__potato.tidy().then(r => r.n)") == 0 and len(P(page, "__potato.state.project.media")) == 10
    P(page, "__potato.store.undo()"); page.wait_for_function("__potato.state.project.media.filter(m => !m.hidden).length === 10")
    # 4) 묶은 움직임 장면의 장 하나만 빼면: 그 장만 빠지고 장면은 남아요
    page.click('.bin-tree .media[data-id="%s"]' % I['u5']); page.keyboard.press('Delete'); page.wait_for_selector('.dlg >> text=보관함에서 빼기')
    t = page.locator('.dlg').inner_text(); assert '이 그림을 영상 장면 1개에서 쓰고 있어요.' in t and '쓰는 곳에서도 지우면 움직임 장면에서는 그 장만 빠져요.' in t, t
    page.click('.dlg-foot >> text=쓰는 곳에서도 지우기'); page.wait_for_function("__potato.video.seqOf().scenes.find(x => x.id === 'sq1').seq.length === 1")
    sq = P(page, "__potato.video.seqOf().scenes.find(x => x.id === 'sq1')"); assert sq['seq'] == [I['u6']] and sq['sd'] == [0.5], sq
    # 5) 일괄 처리 방법에만 든 그림은 묻지 않고 빼요 (방법은 그대로 써요)
    page.click('.bin-tree .media[data-id="%s"]' % I['u9']); page.keyboard.press('Delete'); page.wait_for_function("!__potato.state.project.media.some(m => m.id === '%s')" % I['u9'])
    assert not P(page, "!!document.querySelector('.dlg')")
    assert not errs, errs
    ctx.close()

    # ======== 9부: 어디로 넣든 이름의 숫자 차례로 (보관함·그림판·컷 페이지·영상 줄에 끌어 놓기). 아무것도 안 고른 '세로로 자동 배치'는 보관함 차례로 ========
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.store && __potato.video && __potato.cut && __potato.picked")
    DROP = """(async ([sel, names]) => { const dt = new DataTransfer(); for (const [i, n] of names.entries()) { const c = document.createElement('canvas'); c.width = 30 + i; c.height = 20; c.getContext('2d').fillRect(0, 0, 30, 20); dt.items.add(new File([await new Promise(r => c.toBlob(r))], n, { type: 'image/png' })); }
      const el = document.querySelector(sel), r = el.getBoundingClientRect(); el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })); })"""
    drop = lambda sel, ns: page.evaluate(DROP, [sel, ns])
    MN = "__potato.state.project.media.map(m => m.name)"
    drop('.viewport-wrap', ['d10.png', 'd2.png', 'd1.png']); page.wait_for_function("__potato.state.project.canvases.length === 3")
    assert [c['name'] for c in P(page, "__potato.state.project.canvases")] == ['d1', 'd2', 'd10']
    drop('.bin-tree', ['e10.png', 'e2.png', 'e1.png']); page.wait_for_function("__potato.state.project.media.length === 6"); assert P(page, MN)[3:] == ['e1.png', 'e2.png', 'e10.png']
    P(page, "__potato.settings.set('room', 'video')"); page.wait_for_timeout(200)
    drop('.vid-strip', ['v10.png', 'v2.png', 'v1.png']); page.wait_for_function("(__potato.video.seqOf() || { scenes: [] }).scenes.length === 3")
    assert P(page, "__potato.video.seqOf().scenes.map(x => __potato.state.project.media.find(m => m.id === x.mediaId).name)") == ['v1.png', 'v2.png', 'v10.png']
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(200); P(page, "__potato.run('cut.newPage')")
    drop('.viewport-wrap', ['c10.png', 'c2.png', 'c1.png']); page.wait_for_function("__potato.state.project.media.length === 12"); page.wait_for_timeout(200)
    assert P(page, "__potato.state.project.pages[0].els.filter(e => e.mediaId).map(e => __potato.state.project.media.find(m => m.id === e.mediaId).name)") == ['c1.png', 'c2.png', 'c10.png']
    # 아무것도 고르지 않고 '세로로 자동 배치'(보관함 전체): 보관함에 보이는 차례 그대로
    P(page, "__potato.picked.clear(); __potato.emit(); __potato.run('cut.newPage')"); P(page, "__potato.run('cut.stack')"); page.wait_for_selector('.dlg >> text=보관함 전체')
    page.click('.dlg-foot >> text=배치하기'); page.wait_for_function("__potato.state.project.pages.at(-1).els.length === 12")
    assert P(page, "__potato.state.project.pages.at(-1).els.map(e => __potato.state.project.media.find(m => m.id === e.mediaId).name)") == P(page, "[...document.querySelectorAll('.bin-tree .media .media-name')].map(e => e.textContent)")
    assert not errs, errs
    ctx.close()
    # ======== 10부 (검수): 옛 작업 다시 살펴보기는 모아서 고치고 복제한 작업과 결과를 같이 써요, NovelAI 디렉터 도구도 시작한 작업으로,
    #   일이 도는 동안 바꾸기 창의 이름·벌써 끝났을 때, 적는 사이 작업을 바꾸면 찾기 칸도 비워요, 파일 메뉴 차례 ========
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.store && __potato.files && __potato.nai && __potato.ai && __potato.image")
    os.makedirs(os.path.join(D, 'old'), exist_ok=True)
    OLD = [os.path.join(D, 'old', 'h%02d.png' % i) for i in range(1, 13)] + [os.path.join(D, 'old', 'q%d.png' % i) for i in (1, 2)]
    for i, f in enumerate(OLD): open(f, 'wb').write(nai_png(64, 80, 'hidden %d' % i, text=False, stealth=True, rgb=(10 * i, 90, 160)) if i < 12 else png_bytes(40, 30, lambda x, y: (200, 40 * i % 255, 90, 255)))
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(OLD); page.wait_for_function("__potato.state.project.media.length === 14")
    P(page, "(() => { __potato.state.project.name = '옛 작업'; __potato.store.commit('이름'); })()")
    pa = P(page, "__potato.state.project.id")
    # 둘 다 옛 판(투명도 정보를 살펴보기 전)으로: 지금 작업과 복제한 작업
    P(page, "(() => { const S = __potato.store; S.patchMedia(new Map(__potato.state.project.media.map(m => [m.id, { meta: false, prompt: undefined }]))); S.patchMedia(null, { metaV: undefined }); return S.saveNow(); })()")
    pc = P(page, "__potato.store.copyProject(__potato.state.project.id, '옛 작업 사본').then(q => q.id)")
    assert P(page, "(async id => { const p = await __potato.store.idb.get('projects', id); return [p.metaV || 0, p.media.filter(m => m.meta).length]; })('%s')" % pc) == [0, 0]
    page.reload(); page.wait_for_function("window.__potato && __potato.store && __potato.files && __potato.ai && __potato.state.project && __potato.state.project.media.length === 14")
    P(page, "window.__n = 0; new MutationObserver(l => { for (const r of l) for (const n of r.addedNodes) if (n.classList && n.classList.contains('bin-tree')) __n++; }).observe(document.querySelector('.bin-panel').parentElement, { childList: true, subtree: true })")
    page.wait_for_function("__potato.state.project.metaV === 2", timeout=20000)
    assert P(page, "__potato.state.project.media.filter(m => m.meta).length") == 12
    assert P(page, "__n") <= 3, P(page, "__n")   # 찾은 그림마다 보관함을 다시 그리지 않고 모아서 한 번에 (예전에는 12번)
    # 복제한 작업은 같은 그림 파일을 써요: 열면 살펴본 결과를 그대로 써서, 숨은 정보가 든 그림을 빠뜨리지 않아요
    go_to(page, pc); page.wait_for_function("__potato.state.project.id === '%s'" % pc)
    page.wait_for_function("__potato.state.project.metaV === 2", timeout=20000)
    assert P(page, "__potato.state.project.media.filter(m => m.meta).length") == 12
    # 복제한 작업에서 NAI 정보를 지우면, 같은 파일을 쓰는 원래 작업에서도 'NAI 정보 있음' 표시가 꺼져요 (파일이 이미 깨끗해요)
    P(page, "__potato.run('bin.strip')"); page.wait_for_selector('.dlg >> text=그림 12장에서'); page.click('.dlg-foot >> text=지우기')
    wait_toast(page, '그림 12장에서 NAI 정보를 지웠어요', 20000)
    assert P(page, "(async id => (await __potato.store.idb.get('projects', id)).media.filter(m => m.meta).length)('%s')" % pa) == 0
    go_to(page, pa); page.wait_for_function("__potato.state.project.id === '%s'" % pa)
    assert P(page, "__potato.state.project.media.filter(m => m.meta).length") == 0 and P(page, "__potato.store.history.items.every(x => x.snap.media.every(m => !m.meta))")
    # 적는 사이 작업을 바꾸면 찾기가 풀리니 찾기 칸도 비어요 (칸에 초점이 있어 보관함 틀이 다시 그려지지 않아도)
    page.click('[aria-label="보관함에서 찾기"]'); page.keyboard.type('h01'); page.wait_for_timeout(260)
    assert P(page, "document.querySelectorAll('.bin-tree .media').length") == 1
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % pc); page.wait_for_timeout(300)
    assert P(page, "document.querySelector('.bin-find input').value") == '' and P(page, "document.querySelectorAll('.bin-tree .media').length") == 14 and not P(page, "!!document.querySelector('.bin-hits')")
    # 파일 메뉴: 차례 바꾸기 셋이 한데 모이고, 찾기는 그 뒤에
    page.click('.mb-item >> text=파일'); items = P(page, "[...document.querySelectorAll('.menu .menu-item, .menu button')].map(e => e.textContent)"); page.keyboard.press('Escape')
    assert any('보관함에서 찾기' in t for t in items) and any('보관함 차례 바꾸기' in t for t in items), items   # 차례 바꾸기 셋은 옆으로 펼치는 작은 메뉴 하나에 모였어요
    page.click('.mb-item >> text=파일'); page.click('.menu-more >> text=보관함 차례 바꾸기'); sub = page.locator('.menu-sub .menu-item').all_inner_texts(); page.keyboard.press('Escape'); page.keyboard.press('Escape')
    assert [t.split('\n')[0] for t in sub] == ['보관함을 이름 차례로 (1, 2, 10)', '보관함을 넣은 차례로', '보관함을 큰 그림부터'], sub
    assert not errs, errs

    # NovelAI 디렉터 도구(선화로 바꾸기 등)·화질 2배도 Anlas를 쓰는 일: 작업을 바꿔도 묻지 않고, 받은 그림은 시작한 작업의 보관함 NovelAI 폴더로
    ZIP2 = base64.b64encode((lambda zb: (zipfile.ZipFile(zb, 'w').writestr('image_0.png', nai_png(64, 80, 'director', rgb=(20, 20, 20))), zb.getvalue())[1])(io.BytesIO())).decode()
    P(page, """(z => { __potato.settings.set('naiToken', 'test'); window.AUG = { delay: 1800 }; const zip = Uint8Array.from(atob(z), c => c.charCodeAt(0)), of = window.fetch;
      window.fetch = (u, o = {}) => { u = String(u); if (u.includes('augment-image') || u.includes('/ai/upscale')) return new Promise(r => setTimeout(() => r(new Response(zip)), AUG.delay));
        if (u.includes('subscription')) return Promise.resolve(new Response('{}')); return of(u, o); }; })('%s')""" % ZIP2)
    page.dblclick('.bin-tree .media >> nth=0'); page.wait_for_function("__potato.state.project.canvases.length === 1")
    hc = P(page, "__potato.store.history.items.length"); mc = P(page, "__potato.state.project.media.length")
    P(page, "__potato.run('nai.lineart')"); page.wait_for_selector('.status .st-job >> text=NovelAI 선화로 바꾸기')
    P(page, "__potato.store.undo()"); wait_toast(page, '끝난 뒤에 되돌릴 수 있어요')   # 시작한 작업에서는 되돌리기만 쉬어요
    P(page, "document.activeElement && document.activeElement.blur()")
    go_to(page, pa); page.wait_for_function("__potato.state.project.id === '%s'" % pa); assert page.locator('.dlg').count() == 0
    wait_toast(page, "선화로 바꾸기: 그리는 사이 다른 작업으로 바꿔서, 받은 그림은 '옛 작업 사본' 작업의 보관함 NovelAI 폴더에 넣었어요.")
    assert not P(page, "__potato.state.project.folders.some(f => f.name === 'NovelAI')")
    got = P(page, "(async id => { const p = await __potato.store.idb.get('projects', id), f = p.folders.find(f => f.name === 'NovelAI'); return p.media.filter(m => f && m.folder === f.id).map(m => m.name); })('%s')" % pc)
    assert got == ['h01 선화로 바꾸기.png'], got
    page.keyboard.press('Control+Backquote'); page.wait_for_function("__potato.state.project.id === '%s'" % pc)
    assert P(page, "__potato.state.project.media.length") == mc + 1 and P(page, "__potato.store.history.items.length") == hc + 1 and P(page, "__potato.store.history.items.at(-1).label") == 'NovelAI 그림 받기'
    # 그리는 사이 다른 그림판(탭)으로 가도 시작한 그림판에 레이어로 올리고, 보던 그림판의 고르기는 그대로
    cid = P(page, "__potato.state.project.canvases[0].id")
    P(page, "__potato.state.project.activeCanvas = '%s'; __potato.state.project.sel = __potato.state.project.canvases[0].layers[0].id; __potato.emit(); __potato.run('nai.sketch')" % cid); page.wait_for_selector('.status .st-job >> text=NovelAI 스케치로 바꾸기')
    P(page, "__potato.image.openMedias([__potato.state.project.media.find(m => m.name === 'h02.png').id])")
    page.wait_for_function("__potato.state.project.canvases.length === 2 && __potato.state.project.activeCanvas !== '%s'" % cid); sel0 = P(page, "__potato.state.project.sel")
    wait_toast(page, "스케치로 바꾸기: 'h01' 그림판에 새 레이어로 올렸어요.")
    assert P(page, "__potato.state.project.canvases.find(c => c.id === '%s').layers.at(-1).name" % cid) == 'h01 스케치로 바꾸기' and P(page, "__potato.state.project.sel") == sel0
    assert not errs, errs

    # 일이 도는 동안 바꾸기 창: 이름 없는 일은 아래 진행 알림의 글로 보여 줘요 (멈출 수 없는 일은 '기다리기'만)
    png8 = P(page, "new Promise(r => { const c = document.createElement('canvas'); c.width = c.height = 8; c.getContext('2d').fillRect(0, 0, 8, 8); r(c.toDataURL().split(',')[1]); })")
    P(page, """(png => { __potato.settings.set('apiKey', 'k'); const of = window.fetch; window.fetch = (u, o = {}) => String(u).includes('generateContent') ? new Promise(r => setTimeout(() => r(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: png } }] }, finishReason: 'STOP' }], usageMetadata: {} }))), 2500)) : of(u, o); })(%r)""" % png8)
    P(page, "__potato.run('ai.editByText')"); page.fill('textarea[aria-label="어떻게 고칠지"]', 'make it blue'); page.click('.dlg-foot >> text=고치기'); page.wait_for_selector('.toast.busy')
    go_to(page, pa); page.wait_for_selector('.dlg >> text=하던 일 1개가 아직 도는 중이에요')
    t = page.locator('.dlg').inner_text(); assert '지금 도는 일: 제미나이가 그림을 고치는 중이에요.' in t and '내보내기·저장 같은 일' not in t and '멈추고 바꾸기' not in t, t
    page.click('.dlg-foot >> text=기다리기'); wait_toast(page, '하던 일이 끝났어요. 이제 다른 작업으로 바꿀 수 있어요.', 10000)
    assert P(page, "__potato.state.project.id") == pc
    # 창을 보는 사이 일이 끝났으면 '기다리기'를 눌렀을 때 바로 알려요
    P(page, "(() => { __potato.ai.runJob('잠깐 일', () => new Promise(r => setTimeout(r, 700))); return 0; })()"); page.wait_for_selector('.status .st-job')
    go_to(page, pa); page.wait_for_selector('.dlg >> text=AI 작업 1개가 도는 중이에요'); page.wait_for_function("!__potato.ai.jobs.some(j => j.state === 'run')")
    page.click('.dlg-foot >> text=기다리기'); wait_toast(page, '하던 일이 벌써 끝났어요. 이제 다른 작업으로 바꿀 수 있어요.')
    assert not errs, errs

    # ======== 11부 (검수): 작업 바꾸기를 막지 않는 일(AI 영상·더빙·AI 팩 받기)은 '멈추고 바꾸기'가 세지도 멈추지도 않아요 (돈이 드는 AI 영상이 멈추지 않게),
    #   그림 수천 장을 한꺼번에 빼도 쓰는 곳을 금방 세요 ========
    P(page, """(() => { __potato.ai.runJob('AI 영상', () => new Promise(r => setTimeout(() => r(1), 6000)), { hold: false, ai: false });
      __potato.ai.runJob('바꾸기를 막는 일', j => new Promise(r => { const t = setTimeout(r, 8000); j.signal.addEventListener('abort', () => { clearTimeout(t); r(); }); }), { ai: false }); return 0; })()""")
    page.wait_for_selector('.status .st-job'); assert P(page, "__potato.state.project.id") == pc
    go_to(page, pa); page.wait_for_selector('.dlg >> text=AI 작업 1개가 도는 중이에요')
    t = page.locator('.dlg').inner_text(); assert '바꾸기를 막는 일' in t and 'AI 영상' not in t, t
    page.click('.dlg-foot >> text=멈추고 바꾸기'); page.wait_for_function("__potato.state.project.id === '%s'" % pa, timeout=10000)
    st = P(page, "Object.fromEntries(__potato.ai.jobs.filter(j => ['AI 영상', '바꾸기를 막는 일'].includes(j.title)).map(j => [j.title, [j.state, j.stop]]))")
    assert st['AI 영상'] == ['run', False] and st['바꾸기를 막는 일'][1] is True, st
    page.wait_for_function("__potato.ai.jobs.find(j => j.title === 'AI 영상').state === 'done'", timeout=15000)
    # 빼기 창: 영상 장면 2000개에서 쓰는 그림 2000장과 일괄 처리 '내 방법'(큰 그림판을 담은 것)이 있어도 금방 물어요 (예전에는 10초 넘게 멈췄어요)
    P(page, """(() => { const S = __potato.state, p = S.project, b = p.media.find(m => m.name === 'q1.png'), ids = [];
      for (let i = 0; i < 2000; i++) { const id = 'm' + (Date.now() - 2e6 + i).toString(36) + 'r' + i; ids.push(id); p.media.push({ ...b, id, name: 'many ' + i + '.png', folder: null }); S.thumbs.set(id, S.thumbs.get(b.id)); }
      p.sequences = [{ id: 'qq', name: '장면', w: 320, h: 180, fps: 30, scenes: ids.map((id, i) => ({ id: 'sx' + i, mediaId: id, dur: 1, fit: 'contain' })) }];
      const big = { layers: Array.from({ length: 3000 }, (_, i) => ({ id: 'L' + i, mediaId: i === 7 ? ids[5] : 'none' + i, x: i })) };
      __potato.settings.set('batchRecipes', Array.from({ length: 20 }, (_, i) => ({ name: '방법 ' + i, snap: i === 3 ? big : { layers: big.layers.slice(10, 400) } })));
      __potato.store.commit('많이 넣기'); })()""")
    ms = P(page, """(async () => { __potato.picked.clear(); __potato.state.project.media.filter(m => m.name.startsWith('many ')).forEach(m => __potato.picked.add(m.id)); __potato.emit();
      const t = performance.now(); __potato.run('bin.remove'); await new Promise(r => { const go = () => (document.querySelector('.dlg') ? r() : setTimeout(go, 5)); go(); }); return performance.now() - t; })()""")
    t = page.locator('.dlg').inner_text(); assert ms < 3000, ms
    assert "고른 그림 2000장을 영상 장면 2000개, 일괄 처리 '내 방법' 1개에서 쓰고 있어요" in t, t
    page.click('.dlg-foot >> text=보관함에서만 빼기'); page.wait_for_function("__potato.state.project.media.filter(m => m.name.startsWith('many ') && m.hidden).length === 2000")
    P(page, "__potato.settings.set('batchRecipes', [])")
    assert not errs, errs
    ctx.close()

    # ======== 11부 (최종 검수): 보관함 저장 창의 '남기고'는 그 창에서만, NAIS3 보내기도 NAI 정보를 따라요, NAI 그림에서 만든 그림도 'NAI 정보 있음',
    #   사진 방향은 남기고, 숨은 정보가 없는 손실 WebP는 그대로, 쓰는 곳에서도 뺀 것은 Ctrl+Z 한 번에, 되돌리기 기록은 같은 보관함 목록을 같이 써요 ========
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다'); page.wait_for_function("window.__potato && __potato.store && __potato.files && __potato.nai && __potato.image && __potato.cut && __potato.video && __potato.picked && __potato.link")
    P(page, "window.showDirectoryPicker = undefined")
    open(os.path.join(D, 'k1.png'), 'wb').write(nai_png(64, 80, 'SECRET keep', text=True, stealth=True))
    open(os.path.join(D, 'k2.png'), 'wb').write(png_bytes(48, 40, lambda x, y: (30, 200, 90, 255)))
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([os.path.join(D, 'k1.png'), os.path.join(D, 'k2.png')]); page.wait_for_function("__potato.state.project.media.length === 2")
    # 보관함 '폴더째 저장'에서 남기고 저장을 골라도 그림판 Ctrl+E·일괄 처리의 NAI 정보(지우기)는 그대로예요
    P(page, "__potato.run('bin.saveAll')"); page.wait_for_selector('.dlg >> text=남기고 저장'); page.click('.dlg .choice-item:has-text("남기고 저장")')
    with page.expect_download(): page.click('.dlg-foot >> text=저장')
    assert P(page, "__potato.settings.get('meta')") == 'strip' and P(page, "__potato.settings.get('binMeta')") == 'keep'
    P(page, "__potato.run('bin.saveAll')"); page.wait_for_selector('.dlg >> text=남기고 저장'); assert page.locator('.dlg .choice-item.on').inner_text().startswith('남기고 저장'); page.keyboard.press('Escape')
    P(page, "__potato.settings.set('binMeta', 'strip')")
    # NAIS3로 보내기: 그림판 내보내기의 NAI 정보(처음엔 지우기)를 따라요. 남기기면 글자 칸까지 넣어요
    P(page, "__potato.image.openMedias([%s])" % json.dumps(MID(page, 'k1.png'))); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size >= 1")
    P(page, """window.__TAURI__ = { dialog: { open: async () => '/out' }, fs: { writeFile: async (p, d) => { window.__sent = d; } }, path: { join: async (a, b) => a + '/' + b } }""")
    SENT = "(async () => { const b = new Blob([window.__sent]), I = await __potato.nai.naiMeta(b, 'x' + Math.random()); return [I ? I.prompt : null, await __potato.files.hasStealth(b), await __potato.files.hasMeta(b)]; })()"
    P(page, "window.__sent = null; __potato.link.sendOut(true)"); page.wait_for_function("window.__sent")
    assert P(page, SENT) == [None, False, False], P(page, SENT)
    wait_toast(page, 'NAI 정보는 지웠어요')
    P(page, "__potato.settings.set('meta', 'keep'); window.__sent = null; __potato.link.sendOut(true)"); page.wait_for_function("window.__sent")
    assert P(page, SENT)[0] == 'SECRET keep', P(page, SENT)
    P(page, "__potato.settings.set('meta', 'strip'); delete window.__TAURI__")
    # NAI 그림을 그대로 옮겨 만든 그림(조각·고침)도 투명도에 숨은 정보를 보고 'NAI 정보 있음'이 붙어요. 안 보이는 그림(붓질 등)은 보지 않아요
    k1 = base64.b64encode(nai_png(64, 80, 'SECRET piece', text=False, stealth=True)).decode()
    got = P(page, """(async b64 => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), S = __potato.store;
      const a = await S.addMedia(new File([u], '조각.png', { type: 'image/png' }), null, {}), h = await S.addMedia(new File([u], '붓.png', { type: 'image/png' }), null, { hidden: true });
      return [a.meta, h.meta]; })('%s')""" % k1)
    assert got[0] is True and not got[1], got
    # JPG의 '지우고 저장': 정보 칸은 떼도 사진 방향(Orientation)은 남겨서 옆으로 눕지 않아요. 방향만 남은 칸은 'NAI 정보 있음'이 아니에요
    jp = P(page, """(async () => { const c = document.createElement('canvas'); c.width = 60; c.height = 30; const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 30, 30); g.fillStyle = '#33c'; g.fillRect(30, 0, 30, 30);
      const j = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer());
      const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 2, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0x01, 0x31, 0, 2, 0, 0, 0, 8, 0, 0, 0, 0x26, 0, 0, 0, 0, ...[...'NovelAI'].map(ch => ch.charCodeAt(0)), 0];
      const seg = [0xff, 0xe1, 0, tiff.length + 8, 0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff], u = new Uint8Array([...j.slice(0, 2), ...seg, ...j.slice(2)]), b = new Blob([u], { type: 'image/jpeg' });
      const o = await __potato.files.stripMeta(b), ob = new Uint8Array(await o.arrayBuffer()), A = await createImageBitmap(b), B = await createImageBitmap(o);
      return [A.width, A.height, B.width, B.height, await __potato.files.hasMeta(b), await __potato.files.hasMeta(o), new TextDecoder('latin1').decode(ob).includes('NovelAI')]; })()""")
    assert jp == [30, 60, 30, 60, True, False, False], jp
    # 숨은 정보가 없는 손실 WebP(가장자리가 부드러운 스티커)는 '지우고 저장'에서도 다시 굽지 않아요 (무손실로 몇 배 커지지 않게)
    wb = P(page, """(async () => { const c = document.createElement('canvas'); c.width = c.height = 200; const g = c.getContext('2d'); const gr = g.createRadialGradient(100, 100, 10, 100, 100, 100); gr.addColorStop(0, 'rgba(220,80,60,1)'); gr.addColorStop(1, 'rgba(220,80,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, 200, 200);
      for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 37 % 360},70%,50%)`; g.fillRect((i * 53) % 190, (i * 29) % 190, 6, 6); }
      const b = await new Promise(r => c.toBlob(r, 'image/webp', 0.8)), o = await __potato.files.stripMeta(b); return [b.size, o.size, o.type]; })()""")
    assert wb[1] <= wb[0] * 1.05 and wb[2] == 'image/webp', wb
    # 빨강·초록·파랑 끝 비트에 숨은 정보(stealth_rgbcomp): 불투명한 컷 페이지 PNG('opaque')와 화질 100 WebP 영상에서도 지워요 (남기기로 구우면 그대로 읽혀서 시험이 헛돌지 않아요)
    rg = base64.b64encode(nai_png(64, 80, 'SECRET cutR', text=False, stealth=True, inrgb=True)).decode(); page.wait_for_function("__potato.enc")
    got = P(page, """(async b64 => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), bmp = await createImageBitmap(new Blob([u]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); const F = __potato.files, N = async b => { const I = await __potato.nai.naiMeta(b, 'r' + Math.random()); return I ? I.prompt : null; };
      const op = await F.canvasBlob(c, 'image/png', undefined, 'opaque'), kp = await F.canvasBlob(c, 'image/png', undefined, true);
      const src = { W: c.width, H: c.height, fps: 2, total: 1, render: (g, t, w, h) => g.drawImage(bmp, 0, 0, w, h) }, wv = await __potato.enc.encodeRender(src, 'webp', { quality: 100 }, () => {});
      const d = new ImageDecoder({ data: await wv.arrayBuffer(), type: 'image/webp' }), fr = await d.decode({ frameIndex: 0 }), c2 = document.createElement('canvas'); c2.width = c.width; c2.height = c.height; c2.getContext('2d').drawImage(fr.image, 0, 0); fr.image.close();
      return [await N(op), await N(kp), await N(await F.canvasBlob(c2, 'image/png', undefined, true))]; })('%s')""" % rg)
    assert got == [None, 'SECRET cutR', None], got
    # 쓰는 곳에서도 지운 그림: 다른 그림판을 보며 Ctrl+Z 한 번에 그림판·컷·장면·보관함이 모두 돌아와요
    m2 = MID(page, 'k2.png'); P(page, "__potato.image.openMedias([%s])" % json.dumps(m2)); page.wait_for_function("__potato.state.project.canvases.length === 2")
    P(page, "(id => { __potato.settings.set('room', 'cut'); __potato.picked.clear(); __potato.picked.add(id); __potato.run('cut.auto'); })(%s)" % json.dumps(m2)); page.wait_for_timeout(300)
    P(page, "(id => { __potato.settings.set('room', 'video'); __potato.picked.clear(); __potato.picked.add(id); __potato.run('video.addPicked'); })(%s)" % json.dumps(m2)); page.wait_for_timeout(300)
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(200)
    cv = P(page, "__potato.state.project.canvases.map(c => c.id)")
    P(page, "(id => { __potato.state.project.activeCanvas = id; __potato.emit(); })(%s)" % json.dumps(cv[0])); page.wait_for_timeout(150)
    USES = "(id => { const p = __potato.state.project; return [p.media.some(m => m.id === id && !m.hidden), p.canvases[1].layers.length, (p.pages || []).flatMap(g => g.els).filter(e => e.mediaId === id).length, (p.sequences || []).flatMap(q => q.scenes).filter(x => x.mediaId === id).length]; })(%s)" % json.dumps(m2)
    before = P(page, USES); assert before[0] and before[1] == 1 and before[2] >= 1 and before[3] == 1, before
    page.click('.bin-tree .media[data-id="%s"]' % m2); page.keyboard.press('Delete'); page.wait_for_selector('.dlg >> text=보관함에서 빼기'); page.click('.dlg button >> text=쓰는 곳에서도 지우기'); page.wait_for_timeout(200)
    assert P(page, USES) == [False, 0, 0, 0], P(page, USES)
    assert P(page, "__potato.store.history.items.at(-1).whole") is True
    page.locator('.viewport').focus(); page.keyboard.press('Control+z'); page.wait_for_timeout(200)
    assert P(page, USES) == before, P(page, USES)
    # 되돌리기 기록: 보관함이 안 바뀐 일은 앞 기록의 보관함 목록을 같이 써요 (그림이 수천 장이어도 기록이 가볍게). 'NAI 정보' 표시를 고치면 모든 기록이 같이 고쳐져요
    P(page, "(p => { p.sel = p.canvases[0].layers[0].id; __potato.emit(); })(__potato.state.project)")   # 되살린 뒤에는 고른 레이어가 없어요
    P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(100); P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(100)
    H = "__potato.store.history.items"
    assert P(page, H + ".slice(-2).map(x => x.label)") == ['좌우로 뒤집기', '좌우로 뒤집기'], P(page, H + ".map(x => x.label)")
    assert P(page, H + ".at(-1).snap.media === " + H + ".at(-2).snap.media") is True
    P(page, "__potato.store.patchMedia(%s, { meta: true })" % json.dumps(MID(page, 'k1.png')))
    assert P(page, H + ".every(x => x.snap.media.filter(m => m.name === 'k1.png').every(m => m.meta === true))")
    # (합친 뒤 검수) 쓰는 곳에서도 뺀 그림: 되돌린 뒤 탭을 넘겨도 컷·장면이 다시 빠지지 않아요 (다시 하기가 몰래 다시 해지지 않게)
    def remove2():
        page.click('.bin-tree .media[data-id="%s"]' % m2); page.keyboard.press('Delete'); page.wait_for_selector('.dlg >> text=보관함에서 빼기'); page.click('.dlg button >> text=쓰는 곳에서도 지우기'); page.wait_for_timeout(200)
        assert P(page, USES) == [False, 0, 0, 0], P(page, USES)
    remove2(); page.locator('.viewport').focus(); page.keyboard.press('Control+z'); page.wait_for_timeout(200); assert P(page, USES) == before, P(page, USES)
    page.keyboard.press('PageDown'); page.wait_for_timeout(150); page.keyboard.press('PageUp'); page.wait_for_timeout(150)
    assert P(page, USES) == before and P(page, "__potato.state.project.activeCanvas") == cv[0], P(page, USES)
    assert P(page, H + ".at(-1).label") == '그림 빼기' and not P(page, H + ".some(x => x.label === '되돌리기 · 그림 빼기')")
    # 맨 위가 아니어도: 뺀 뒤 그림판 A를 뒤집고, 컷 작업실에서 Ctrl+Z → 그림판 B·컷·장면·보관함이 한 번에 (뒤집기는 그대로). 다시 하기도 한 번에
    remove2(); FX = "!!__potato.state.project.canvases[0].layers[0].flipX"; fx0 = P(page, FX)
    P(page, "(p => { p.sel = p.canvases[0].layers[0].id; __potato.emit(); })(__potato.state.project)"); P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(150); assert P(page, FX) != fx0
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(200); P(page, "document.activeElement && document.activeElement.blur()")
    page.keyboard.press('Control+z'); page.wait_for_timeout(200)
    assert P(page, USES) == before and P(page, FX) != fx0 and P(page, H + ".at(-1).label") == '되돌리기 · 그림 빼기' and P(page, H + ".at(-1).wu"), P(page, USES)
    assert P(page, "__potato.state.project.media.findIndex(m => m.id === %s)" % json.dumps(m2)) == P(page, H + ".at(-4).snap.media.findIndex(m => m.id === %s)" % json.dumps(m2))   # 보관함 원래 자리에
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(200); assert P(page, USES) == [False, 0, 0, 0] and P(page, H + ".at(-1).label") == '다시 하기 · 그림 빼기'
    page.keyboard.press('Control+z'); page.wait_for_timeout(200); assert P(page, USES) == before
    # 그림판 B에서도 (이미지 작업실의 Ctrl+Z): 다시 빼고 A를 뒤집은 뒤 B로 가서 Ctrl+Z
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(200); P(page, "(id => { __potato.state.project.activeCanvas = id; __potato.emit(); })(%s)" % json.dumps(cv[0])); page.wait_for_timeout(100)
    remove2(); P(page, "(p => { p.sel = p.canvases[0].layers[0].id; __potato.emit(); })(__potato.state.project)"); P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(150)
    page.locator('.viewport').focus(); page.keyboard.press('PageDown'); page.wait_for_timeout(150); assert P(page, "__potato.state.project.activeCanvas") == cv[1]
    page.keyboard.press('Control+z'); page.wait_for_timeout(200); assert P(page, USES) == before, P(page, USES)
    # 그 뒤에 영상에서 장면을 더 넣었으면: 한쪽만 돌아오지 않고, 무엇을 먼저 되돌릴지 알려요. 영상에서 그 장면을 되돌리면 컷에서 한 번에 돌아와요
    remove2(); m1 = MID(page, 'k1.png')
    P(page, "(id => { __potato.settings.set('room', 'video'); __potato.picked.clear(); __potato.picked.add(id); __potato.run('video.addPicked'); })(%s)" % json.dumps(m1)); page.wait_for_timeout(300)
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(200); P(page, "document.activeElement && document.activeElement.blur()")
    page.keyboard.press('Control+z'); page.wait_for_timeout(200)
    assert P(page, USES) == [False, 0, 0, 0] and any("먼저 영상 작업실에서 그 뒤에 한 '장면 넣기'" in t for t in P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)")), P(page, USES)
    P(page, "__potato.settings.set('room', 'video')"); page.wait_for_timeout(200); page.keyboard.press('Control+z'); page.wait_for_timeout(200)
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(200); page.keyboard.press('Control+z'); page.wait_for_timeout(200); assert P(page, USES) == before, P(page, USES)
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(200)
    # 일괄 처리 작업실: 기다리는 일이 없을 때 'null' 글자가 찍히지 않아요
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room'); page.wait_for_timeout(200)
    assert 'null' not in page.locator('.batch-room').inner_text()
    assert not errs, errs
    ctx.close()
    print('통과')
