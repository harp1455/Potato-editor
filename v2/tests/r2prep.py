"""R2에 올릴 그림 한 번에 준비 (beta.15 검수 12번): WebP로 바꾸기·긴 쪽 줄이기·NAI 정보 지우기를 'R2로 배포'와 '이미지 코드 폴더 정리'에서.
가짜 R2(r2mock.py)에 실제로 올라간 파일을 열어서 WebP인지, 줄었는지, 투명한 곳이 남았는지, 프롬프트가 없는지, 이름(확장자 없이·코드 번호)이 맞는지 봐요.
움직이는 그림(GIF·움직이는 WebP)은 그대로, 이름이 겹치면 보류, 바뀐 것만 다시 배포, 옛 프리셋(준비 값 없음)은 전처럼 돌아요."""
import importlib.util, base64, io, json, re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, PngImagePlugin

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('r2mock', HERE / 'r2mock.py'); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
URL = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
READY = 'window.__potato && __potato.r2 && __potato.codes && __potato.r2prep && __potato.image'
SECRET = 'SECRETPROMPT 1girl solo'
b64 = lambda b: base64.b64encode(b).decode()


def check(c, what):
    if not c: raise AssertionError(what)
    print('  ok', what)


def save(im, fmt, **kw): b = io.BytesIO(); im.save(b, fmt, **kw); return b.getvalue()


def half_clear(w, h, color=(220, 40, 40)):
    """왼쪽 1/3은 완전히 투명, 나머지는 불투명한 색 (가운데 파란 띠)"""
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.rectangle([w // 3, 0, w - 1, h - 1], fill=(*color, 255)); d.rectangle([w // 3, h // 2 - 20, w - 1, h // 2 + 20], fill=(30, 60, 200, 255)); return im


def nai_text_png(w, h):
    info = PngImagePlugin.PngInfo(); info.add_text('Software', 'NovelAI'); info.add_text('Description', SECRET); info.add_text('Comment', json.dumps({'prompt': SECRET}))
    return save(half_clear(w, h), 'PNG', pnginfo=info)


def stealth_png(w, h, color=(60, 90, 200)):
    """투명도 끝 비트에 NAI 서명과 프롬프트를 숨긴 그림 (왼쪽 세로줄부터 위에서 아래로)"""
    im = Image.new('RGBA', (w, h), (*color, 254)); px = im.load()
    bits = ''.join(f'{b:08b}' for b in b'stealth_pngcomp' + (len(SECRET) * 8).to_bytes(4, 'big') + SECRET.encode())
    for k, b in enumerate(bits): x, y = divmod(k, h); px[x, y] = (*color, 254 | int(b))
    return save(im, 'PNG')


def anim(fmt, w, h):
    a, b = Image.new('RGBA', (w, h), (200, 30, 30, 255)), Image.new('RGBA', (w, h), (30, 200, 30, 255))
    if fmt == 'GIF': a, b = a.convert('RGB').convert('P'), b.convert('RGB').convert('P')
    return save(a, fmt, save_all=True, append_images=[b], duration=120, loop=0)


def jpg_exif(w, h):
    im = Image.new('RGB', (w, h), (240, 200, 120)); d = ImageDraw.Draw(im); d.ellipse([w // 4, h // 4, w * 3 // 4, h * 3 // 4], fill=(40, 120, 60))
    ex = Image.Exif(); ex[0x010e] = SECRET; return save(im, 'JPEG', quality=92, exif=ex.tobytes())


def opened(body): return Image.open(io.BytesIO(body))


def is_webp(body): return body[:4] == b'RIFF' and body[8:12] == b'WEBP' and opened(body).format == 'WEBP'


def leaked(body):
    """올라간 파일에서 프롬프트를 읽을 수 있으면 True (글자 칸·EXIF·투명도 끝 비트)"""
    if SECRET.encode() in body: return True
    im = opened(body)
    if any(k in im.info for k in ('Description', 'Comment', 'exif', 'xmp')): return True
    im = im.convert('RGBA'); px = im.load(); bits = ''.join(str(px[divmod(k, im.height)][3] & 1) for k in range(120))
    return bytes(int(bits[i:i + 8], 2) for i in range(0, 120, 8)) == b'stealth_pngcomp'


def alpha_at(body, x, y): return opened(body).convert('RGBA').getpixel((x, y))


def main():
    m = r2mock.Mock(); errs = []
    big, hid, jpg = nai_text_png(3000, 2000), stealth_png(300, 200), jpg_exif(2500, 1200)
    small_webp, gif, awebp = save(half_clear(800, 600), 'WEBP', quality=90), anim('GIF', 1200, 900), anim('WEBP', 1500, 1500)
    check(leaked(big) and leaked(hid) and leaked(jpg) and not leaked(small_webp), '시험용 그림: 글자 칸·투명도·EXIF에 프롬프트가 든 그림')
    m.put('PP/01.png', big, 'image/png', {'code': 'S01'}); m.put('PP/02.png', hid, 'image/png'); m.put('PP/03.webp', small_webp, 'image/webp')
    m.put('PP/04.gif', gif, 'image/gif'); m.put('PP/05.webp', awebp, 'image/webp'); m.put('PP/06.jpg', jpg, 'image/jpeg')
    m.put('PP/07.png', save(half_clear(100, 100), 'PNG'), 'image/png'); m.put('PP/07.webp', save(half_clear(100, 100, (10, 10, 10)), 'WEBP', lossless=True), 'image/webp')
    m.put('PP/08', save(half_clear(1200, 800), 'PNG'), 'image/png'); m.put('PP/readme.txt', b'hello', 'text/plain')
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(30000)
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.route('https://**', lambda r: r.abort())
        page.goto(URL); page.wait_for_function(READY); page.click('text="아니요"')
        page.evaluate("window.__poteR2PubFetch = async u => ({ ok: true, blob: async () => new Blob(['x']) })")
        pf = page.evaluate("""async ([url, b, ak, sk]) => { const v = __potato.r2.vault, p = v.saveProfile({ name: '시험 연결', account: 'acc', bucket: b, endpoint: url, publicUrl: 'https://k7m.kr' }); await v.setSecret(p.id, ak, sk); v.setCurrent(p.id); return p.id; }""", [m.url, r2mock.BUCKET, r2mock.AK, r2mock.SK])

        print('1. 계산: 파일 앞부분 읽기, 할지 말지, 설정 다듬기, 바꾸기')
        samples = {'png': save(half_clear(300, 200), 'PNG'), 'apng': anim('PNG', 64, 48), 'jpg': jpg, 'vp8': save(Image.new('RGB', (320, 240), (9, 9, 9)), 'WEBP', quality=80),
                   'vp8l': save(Image.new('RGB', (321, 241), (9, 9, 9)), 'WEBP', lossless=True), 'vp8x': small_webp, 'awebp': awebp, 'gif': gif}
        r = page.evaluate("""s => { const P = __potato.r2prep, u = b => Uint8Array.from(atob(b), c => c.charCodeAt(0)); const info = Object.fromEntries(Object.entries(s).map(([k, b]) => [k, P.imgInfo(u(b))]));
          const D = (i, p, f) => { const d = P.prepDecide(i, p, f); return [d.act, d.webp, d.small]; };
          return { info, norm: [P.normPrep(undefined), P.normPrep({ to: 'webp', q: '200', max: 777 }), P.normPrep({ to: 'webp', q: 75, max: '1536' })], on: [P.prepOn(null), P.prepOn({ max: 1024 }), P.prepOn({ to: 'webp' })],
            dec: [D(info.vp8x, { to: 'webp', max: 1024 }), D(info.png, { to: 'webp' }), D(info.gif, { to: 'webp', max: 1024 }), D(info.awebp, { to: 'webp', max: 1024 }), D(null, { max: 1024 }, 'png'), D({ fmt: 'bmp', w: 3000, h: 10 }, { max: 1024 }), D({ fmt: 'bmp', w: 30, h: 10 }, { to: 'webp' }), D(info.vp8x, { max: 1024 }), D(info.jpg, { max: 1024 })],
            mix: P.mixedKinds(['png', 'JPEG', 'jpg', 'gif', 'webp']), sig: [P.prepSig({ to: 'webp', q: 90, max: 1024 }), P.prepSig(null)] }; }""", {k: b64(v) for k, v in samples.items()})
        i = r['info']
        check([i['png'][k] for k in ('fmt', 'w', 'h', 'anim')] == ['png', 300, 200, False] and i['apng']['anim'] and i['apng']['fmt'] == 'png', 'PNG의 크기와 움직이는 PNG를 알아봐요')
        check((i['jpg']['fmt'], i['jpg']['w'], i['jpg']['h']) == ('jpg', 2500, 1200), 'JPG는 EXIF 칸 뒤의 크기 칸까지 읽어요')
        check((i['vp8']['w'], i['vp8']['h'], i['vp8l']['w'], i['vp8l']['h'], i['vp8x']['w'], i['vp8x']['h']) == (320, 240, 321, 241, 800, 600) and not i['vp8x']['anim'] and i['awebp']['anim'] and i['gif']['anim'], 'WebP 세 가지(손실·무손실·투명)의 크기, 움직이는 WebP·GIF를 알아봐요')
        check(r['norm'][0] == {'to': 'keep', 'q': 90, 'max': 0} and r['norm'][1] == {'to': 'webp', 'q': 90, 'max': 0} and r['norm'][2] == {'to': 'webp', 'q': 75, 'max': 1536} and r['on'] == [False, True, True], '저장된 값이 없거나 이상하면 원래 형식·크기 그대로예요')
        check(r['dec'] == [['keep', False, False], ['work', True, False], ['anim', False, False], ['anim', False, False], ['work', False, None], ['keep', False, False], ['work', True, False], ['keep', False, False], ['work', False, True]], f"할지 말지: 이미 작은 WebP·움직이는 그림·BMP 줄이기는 그대로 {r['dec']}")
        check(r['mix'] == ['jpg', 'png', 'webp'] and r['sig'][0] != r['sig'][1], '섞인 형식 세기 (GIF는 빼요), 준비 값 표시')
        r = page.evaluate("""async s => { const P = __potato.r2prep, f = (b, t) => new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))], { type: t });
          const dims = async b => { const i = await createImageBitmap(b); const x = [i.width, i.height]; i.close(); return x; };
          const png = f(s.big, 'image/png'), a = await P.prepBlob(png, { max: 1024 }), j = await P.prepBlob(f(s.jpg, 'image/jpeg'), { max: 1024, q: 80 }), w = f(s.w, 'image/webp'), aw = f(s.aw, 'image/webp');
          const same = [await P.prepBlob(w, { to: 'webp', max: 1024 }) === w, await P.prepBlob(aw, { to: 'webp', max: 1024 }) === aw, await P.prepBlob(png, { to: 'keep', max: 0 }) === png, await P.prepBlob(w, { max: 2048 }) === w];
          const e = await P.estimate([{ size: 1000, work: true, make: async () => new Blob([new Uint8Array(250)]) }, { size: 3000, work: true, make: async () => new Blob([new Uint8Array(750)]) }, { size: 500, work: false }], { sample: 4 });
          return { a: [a.type, ...(await dims(a))], j: [j.type, ...(await dims(j))], same, e }; }""", {'big': b64(big), 'jpg': b64(jpg), 'w': b64(small_webp), 'aw': b64(awebp)})
        check(r['a'] == ['image/png', 1024, 683] and r['j'] == ['image/jpeg', 1024, 492], f"줄이기만 고르면 형식은 그대로 두고 긴 쪽만 줄여요 {r['a']} {r['j']}")
        check(r['same'] == [True, True, True, True], '손볼 것이 없는 그림·움직이는 그림은 받은 파일 그대로예요 (다시 굽지 않아요)')
        check(r['e']['before'] == 4500 and r['e']['after'] == 1500 and r['e']['exact'] and r['e']['all'] == 2, f"크기 어림: 바꿔 본 만큼은 실제 크기로 {r['e']}")

        print('2. R2로 배포: WebP로 바꾸고 긴 쪽 1024로 줄이기')
        page.evaluate("""async pf => { const c = await __potato.r2.vault.clientOf(pf), all = await c.listAll('PP/'); await __potato.r2.ui.importObjects(pf, all.filter(o => /0[12]\\.png$/.test(o.key)), { client: c }); }""", pf)
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep [data-k="dst"]'); page.wait_for_function("document.querySelector('.r2-dep [data-k=dst]').value === 'PP2'")
        check(page.input_value('.r2-dep [data-k="prepTo"]') == 'keep' and page.input_value('.r2-dep [data-k="prepMax"]') == '0', '처음에는 원래 형식·크기 그대로예요 (예전과 같아요)')
        page.select_option('.r2-dep [data-k="prepTo"]', 'webp'); page.wait_for_selector('.r2-dep [data-k="prepQ"]'); page.select_option('.r2-dep [data-k="prepMax"]', '1024')
        check(page.input_value('.r2-dep [data-k="prepQ"]') == '90' and page.locator('.r2-dep [data-k="q"]').count() == 0, 'WebP를 고르면 화질 칸(기본 90)이 나오고, 옛 화질 칸은 감춰요')
        check(page.evaluate("__potato.settings.get('r2Prep')") == {'to': 'webp', 'q': 90, 'max': 1024}, '고른 값은 설정에 남아요')
        check('움직이는 그림' in page.inner_text('.r2-dep [data-k="prepNote"]') and '.webp' in page.inner_text('.r2-dep [data-k="prepNote"]'), '움직이는 그림은 그대로이고 확장자가 바뀐다고 알려요')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rowi[data-key="PP/01.png"]')
        page.wait_for_function("(document.querySelector('[data-k=prepSize]')?.textContent || '').includes('준비 뒤')")
        size = page.inner_text('[data-k=prepSize]'); mb = [float(x) for x in re.findall(r'약 ([\d.]+) ?(?:GB|MB|KB|B)', size)]
        check('→' in size and len(mb) == 2, f'올릴 그림 크기를 준비 전·뒤로 어림해 보여 줘요 ({size})')
        title = lambda k: page.get_attribute(f'.r2-rowi[data-key="{k}"]', 'title') or ''
        check(page.get_attribute('.r2-rowi[data-key="PP/07.png"]', 'data-state') == 'hold' and '형식을 바꾸면 이름이 같아지는 파일이 있어요 (07.webp)' in title('PP/07.png'), 'WebP로 바꾸면 이름이 겹치는 그림은 보류하고, 원래 이름인 07.webp가 자리를 지켜요')
        check('움직이는 그림' in title('PP/04.gif') and '움직이는 그림' in title('PP/05.webp'), '움직이는 GIF·WebP는 그대로 올린다고 줄에 적어요')
        s = page.inner_text('.r2-sum'); check('처리본 올리기 4' in s and '원본 복사 5' in s and '보류 1' in s, f'계획: 바꿀 4장(01·02·06·08), 그대로 복사 5개, 보류 1 ({s!r})')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        o = m.objs
        check(all(is_webp(o[f'PP2/{n}']['body']) and o[f'PP2/{n}']['type'] == 'image/webp' for n in ('01.webp', '02.webp', '06.webp', '08')), '올라간 파일은 정말 WebP이고 파일 종류도 image/webp예요 (확장자 없는 08도)')
        check(opened(o['PP2/01.webp']['body']).size == (1024, 683) and opened(o['PP2/06.webp']['body']).size == (1024, 492) and opened(o['PP2/08']['body']).size == (1024, 683) and opened(o['PP2/02.webp']['body']).size == (300, 200), '긴 쪽이 1024보다 큰 그림만 비율을 지켜 줄였어요')
        a, b = alpha_at(o['PP2/01.webp']['body'], 40, 300), alpha_at(o['PP2/01.webp']['body'], 900, 100)
        check(a[3] == 0 and b[3] == 255 and b[0] > 180 and b[2] < 90, f'투명한 곳은 투명하게, 색은 그대로 남아요 {a} {b}')
        check(alpha_at(o['PP2/08']['body'], 40, 300)[3] == 0, 'R2에서 받아 바꾼 그림도 투명도가 남아요')
        check(not [k for k in ('PP2/01.webp', 'PP2/02.webp', 'PP2/06.webp', 'PP2/08') if leaked(o[k]['body'])], '글자 칸·투명도 끝 비트·EXIF 어디에도 프롬프트가 없어요')
        check(o['PP2/01.webp']['meta'].get('code') == 'S01', 'R2 파일에 붙은 덧붙인 값은 따라가요')
        check(o['PP2/03.webp']['body'] == small_webp and o['PP2/04.gif']['body'] == gif and o['PP2/05.webp']['body'] == awebp and o['PP2/07.webp']['body'] == o['PP/07.webp']['body'], '이미 작은 WebP·움직이는 그림·겹친 자리의 원래 파일은 그대로 복사해요')
        check({x[1] for x in m.log if x[0] == 'COPY'} >= {'PP2/03.webp', 'PP2/04.gif', 'PP2/05.webp', 'PP2/07.webp', 'PP2/readme.txt'}, '그대로인 것은 받지 않고 R2 안에서 복사해요')
        check(not [k for k in m.keys('PP2/') if k.endswith(('.png', '.jpg'))] and not m.writes('PP/'), '대상에는 PNG·JPG가 남지 않고, 원본 폴더는 그대로예요')
        check('올린 그림' in page.inner_text('[data-k=prepSize]'), '다 올린 뒤에는 실제로 올린 크기를 보여 줘요')
        check('1개가 없어요' in page.inner_text('[data-k=check]') and '07.png' in page.inner_text('[data-k=check]'), '맞춰 보기도 바뀐 이름으로 해요 (보류한 07.png만 빠져요)')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')

        print('3. 바뀐 것만 다시 배포: 지난번 그대로면 건너뛰어요 (R2에서 받아 바꾼 그림도)')
        n0 = len(m.log); page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'PP2'); page.select_option('.r2-dep [data-k=only]', 'changed')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows'); page.wait_for_function("document.querySelector('[data-act=go]').textContent.includes('배포 시작')")
        check('배포 시작 (0개)' in page.inner_text('[data-act=go]'), f"준비 값이 같으면 하나도 다시 올리지 않아요 ({page.inner_text('.r2-sum')!r})")
        check(not [x for x in m.log[n0:] if x[0] == 'GET' and x[1] in ('PP/06.jpg', 'PP/08')], '건너뛸 그림은 받지도 않아요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        page.evaluate("__potato.settings.set('r2Prep', { to: 'webp', q: 70, max: 1024 })")
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'PP2'); page.select_option('.r2-dep [data-k=only]', 'changed')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows'); page.wait_for_function("document.querySelector('[data-act=go]').textContent.includes('배포 시작')")
        check('배포 시작 (4개)' in page.inner_text('[data-act=go]'), '화질을 바꾸면 바꾼 그림 4장만 다시 올려요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')

        print('4. 확장자 없이 올리기 + 섞인 형식 → WebP로 맞추기')
        page.evaluate("__potato.settings.set('r2Prep', { to: 'keep', q: 80, max: 0 })")
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'PN'); page.check('.r2-dep [data-k=noExt]')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        check('섞여' in page.inner_text('[data-k=extWarn]') and 'png' in page.inner_text('[data-k=extWarn]'), '올라갈 그림의 형식이 섞이면 알려요')
        page.click('[data-act=toWebp]'); page.wait_for_function("(document.querySelector('[data-k=prepSize]')?.textContent || '').includes('준비 뒤')")
        check(page.evaluate("__potato.settings.get('r2Prep')") == {'to': 'webp', 'q': 80, 'max': 0} and page.locator('[data-k=extWarn]').count() == 0, "'WebP로 맞추기'를 누르면 WebP로 바꿔서 다시 살펴봐요")
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        pn = m.keys('PN/'); check(set(pn) == {'PN/01', 'PN/02', 'PN/03', 'PN/04', 'PN/05', 'PN/06', 'PN/07', 'PN/08', 'PN/readme.txt'}, f'그림은 모두 확장자 없이 (DH/01.png → DH2/01) {pn}')
        check(all(o[f'PN/{n}']['type'] == 'image/webp' and is_webp(o[f'PN/{n}']['body']) for n in ('01', '02', '03', '05', '06', '08')) and o['PN/04']['type'] == 'image/gif' and o['PN/04']['body'] == gif, '확장자가 없어도 파일 종류가 붙어요 (WebP, 그대로 둔 GIF)')
        check(opened(o['PN/01']['body']).size == (3000, 2000) and not leaked(o['PN/01']['body']) and alpha_at(o['PN/01']['body'], 40, 40)[3] == 0, "'원본 크기 그대로'면 줄이지 않고 형식만 바꿔요")
        held = page.locator('.r2-rowi[data-state=hold]'); check(held.count() == 1 and '확장자를 떼면' in (held.get_attribute('title') or ''), '확장자를 떼서 겹치는 07은 하나만 올리고 하나는 보류해요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')

        print('5. 옛 프리셋 (준비 값이 없던 때 저장한 것)은 전처럼 원래 형식 그대로')
        page.evaluate("""pf => __potato.settings.set('r2Presets', [{ id: 'rpOld', name: '옛 프리셋', at: 1, pf, bucket: 'assets', src: 'PP/', dst: 'PX/', mode: 'new', only: 'all', copyRest: true, noExt: false, clash: 'skip', meta: 'strip', q: 92, manifest: false, backup: true, checkUrl: false, when: 'review', recipe: '', cz: null }])""", pf)
        page.evaluate("__potato.r2.ui.r2Deploy({ preset: 'rpOld' })"); page.wait_for_selector('.r2-dep [data-k="prepTo"]')
        check(page.input_value('.r2-dep [data-k="prepTo"]') == 'keep' and page.input_value('.r2-dep [data-k="prepMax"]') == '0', '옛 프리셋을 열면 준비 값은 원래 형식·크기 그대로예요 (지금 설정이 WebP여도)')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rowi[data-key="PP/06.jpg"]')
        check(page.locator('.r2-rowi[data-key="PP/01.png"] .r2-rk').inner_text() == '01.png' and page.get_attribute('.r2-rowi[data-key="PP/06.jpg"]', 'data-state') == 'wait', '옛 프리셋은 이름도 그대로예요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        page.evaluate("__potato.run('r2.status')"); page.wait_for_selector('[data-act=scan]'); page.click('[data-act=scan]'); page.wait_for_selector('.r2-rowi[data-key="PP/01.png"]')
        t = page.get_attribute('[data-act=redeploy]', 'title') or ''; check(re.search(r"'(PP2|PN)/' 폴더", t) is not None, f"R2 현황의 '바뀐 것만 다시 배포'가 이름이 바뀐 대상 폴더도 바르게 찾아요 ({t})")
        page.click('.dlg-foot .btn')

        print('6. 이미지 코드 폴더 정리: ③ R2에 올리기에서 한 번에 준비')
        m.put('CZ/01', nai_text_png(2400, 1600), 'image/png'); m.put('CZ/02', save(half_clear(500, 500), 'WEBP', quality=90), 'image/webp'); m.put('CZ/03', anim('GIF', 300, 300), 'image/gif')
        cz = {k: m.objs[k]['body'] for k in ('CZ/01', 'CZ/02', 'CZ/03')}
        page.evaluate("__potato.settings.set('r2Prep', null)")
        prompt = "-형식: `![](https://k7m.kr/CZ/{상황})`상황코드=2자리 숫자\n## {상황}코드분류\n01=무표정, 02=웃음, 03=부끄, 04=미소,\n-코드범위고정:01~04/범위 내에서만 선택/이 목록에 없는 숫자는 절대 생성 금지"
        page.evaluate(f"window.__codes = __potato.codes.ui.codesDialog({json.dumps({'pf': pf, 'dir': 'CZ'})})"); page.wait_for_selector('.ic')
        tab = lambda k: page.click(f'.ic-step[data-tab="{k}"]'); table = lambda: page.evaluate("JSON.parse(JSON.stringify(__codes.table()))"); out = lambda: page.input_value('.ic [data-k="out"]')
        confirm = lambda: (page.click('.ic [data-act="confirm"]'), page.click('.dlg-foot .btn.primary >> text="확정"'), page.wait_for_function("!__potato.codes.core.pending(__codes.table()).length"))
        page.fill('.ic [data-k="paste"]', prompt); page.click('.ic [data-act="read"]'); page.wait_for_selector('.ic-arow[data-asset="미소"]'); confirm()
        page.check('.ic-arow[data-asset="웃음"] input[type=checkbox]'); page.click('.ic [data-act="drop"]'); confirm()   # 02는 빈 번호로
        page.evaluate("""b => { const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)); __codes.addSources([__codes.srcOfFile({ file: new File([u], '04.png', { type: 'image/png' }), dir: '' })]); }""", b64(save(half_clear(1500, 1500), 'PNG')))
        tab('up'); check(page.is_checked('.ic [data-k="noExt"]'), '이 작품은 확장자 없이 올려요')
        page.select_option('.ic [data-k="prepTo"]', 'webp'); page.wait_for_selector('.ic [data-k="prepQ"]'); page.select_option('.ic [data-k="prepMax"]', '1024')
        check('주소(이름)는 그대로' in page.inner_text('.ic [data-k="prepNote"]'), '코드 폴더 정리에서는 주소는 그대로이고 형식만 바뀐다고 알려요')
        page.click('.ic [data-act="plan"]'); page.wait_for_selector('.ic-rows .r2-rowi[data-to]')
        check(sorted(page.locator('.ic-rows .r2-rowi[data-to]').evaluate_all("l => l.map(x => x.dataset.to)")) == ['CZ/A/01', 'CZ/A/03', 'CZ/A/04'], '올라갈 이름은 코드/번호 그대로이고 빈 번호 02는 비어 있어요')
        row = lambda k: page.inner_text(f'.ic-rows .r2-rowi[data-to="{k}"]')
        check('올리기' in row('CZ/A/01') and 'WebP로 바꾸고' in row('CZ/A/01') and 'R2 안 복사' in row('CZ/A/03') and '움직이는' in row('CZ/A/03'), 'R2에 있던 PNG는 받아서 바꿔 올리고, 움직이는 GIF는 R2 안에서 복사해요')
        page.wait_for_function("(document.querySelector('.ic [data-k=prepSize]')?.textContent || '').includes('준비 뒤')"); check('→' in page.inner_text('.ic [data-k=prepSize]'), '크기 어림을 보여 줘요')
        page.click('.ic [data-act="go"]'); page.wait_for_selector('.ic-done')
        check(m.keys('CZ/A/') == ['CZ/A/01', 'CZ/A/03', 'CZ/A/04'] and all(m.objs[k]['body'] == v for k, v in cz.items()), '새 이름으로 올리고, 옛 주소의 파일은 지우지도 바꾸지도 않아요')
        a1, a4 = m.objs['CZ/A/01'], m.objs['CZ/A/04']
        check(is_webp(a1['body']) and a1['type'] == 'image/webp' and opened(a1['body']).size == (1024, 683) and not leaked(a1['body']) and alpha_at(a1['body'], 40, 40)[3] == 0, 'R2에서 받은 그림: WebP로, 1024로 줄이고, 투명도는 남기고, 프롬프트는 지웠어요')
        check(is_webp(a4['body']) and a4['type'] == 'image/webp' and opened(a4['body']).size == (1024, 1024) and alpha_at(a4['body'], 30, 30)[3] == 0, 'PC에서 넣은 그림도 같은 준비를 거쳐요')
        check(m.objs['CZ/A/03']['body'] == cz['CZ/03'] and ('COPY', 'CZ/A/03', 'CZ/03') in m.log, '움직이는 그림은 그대로 복사해요')
        t = table(); addr = {a['label']: f"{a['cur']['code']}/{a['cur']['n']:02d}" for a in t['assets'] if a.get('cur')}
        check(addr == {'무표정': 'A/01', '웃음': 'A/02', '부끄': 'A/03', '미소': 'A/04'} and next(a for a in t['assets'] if a['label'] == '웃음')['gone'], '번호는 바뀌지 않고 지운 02는 빈 번호로 남아요')
        p1 = out(); check('# A 코드(감정표현)\n01=무표정, 03=부끄, 04=미소' in p1 and 'A/0' not in p1 and '![](https://k7m.kr/CZ/{분류}/{상황})' in p1 and 'A 01·03~04' in p1, '프롬프트는 머리말 아래 번호만 쓰고 (A/01 표기 없음), 빈 번호는 비우고, 주소에 확장자가 없어요')
        page.evaluate("__potato.settings.set('r2Prep', null)"); tab('prompt'); check(out() == p1, '준비 값은 프롬프트를 바꾸지 않아요')
        page.click('.dlg-foot .btn >> text="닫기"')

        print('7. 확장자가 섞였을 때 WebP로 맞추기, 작품 확장자가 .png면 WebP로 바꾸지 않기')
        page.evaluate(f"window.__codes = __potato.codes.ui.codesDialog({json.dumps({'pf': pf, 'dir': 'MX'})})"); page.wait_for_selector('.ic')
        page.evaluate("""([p, j]) => { const f = (b, n, t) => __codes.srcOfFile({ file: new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n, { type: t }), dir: 'x/A' }); __codes.addSources([f(p, '하나.png', 'image/png'), f(j, '둘.jpg', 'image/jpeg')]); }""", [b64(samples['png']), b64(jpg)])
        page.wait_for_selector('.ic-arow[data-asset="둘"]'); tab('files')
        check('섞여' in page.inner_text('.ic [data-k="extWarn"]') and page.locator('.ic [data-act="toWebp"]').count() == 1, "확장자가 섞이면 알리고 'WebP로 맞추기'를 줘요")
        page.click('.ic [data-act="toWebp"]'); page.wait_for_function("(document.querySelector('.ic [data-k=extWarn]')?.textContent || '').includes('모두 WebP로 바꿔요')")
        check(page.evaluate("__potato.settings.get('r2Prep').to") == 'webp' and table()['suffix'] == '', '누르면 올릴 때 WebP로 바꾸고, 확장자 없는 주소는 그대로예요')
        tab('up'); page.uncheck('.ic [data-k="noExt"]'); page.fill('.ic [data-k="suffix"]', 'png'); page.press('.ic [data-k="suffix"]', 'Tab'); page.wait_for_function("__codes.table().suffix === '.png'")
        check(page.is_disabled('.ic [data-k="prepTo"]') and page.input_value('.ic [data-k="prepTo"]') == 'keep' and '.png라서' in page.inner_text('.ic [data-k="prepNote"]'), '작품 확장자가 .png면 이름과 형식이 어긋나지 않게 WebP로 바꾸지 않아요')
        page.click('.ic [data-act="toWebp"]'); page.wait_for_function("__codes.table().suffix === '.webp'")
        check(not page.is_disabled('.ic [data-k="prepTo"]') and page.input_value('.ic [data-k="prepTo"]') == 'webp', "'WebP로 맞추기'는 작품 확장자도 .webp로 바꿔요")
        page.click('.dlg-foot .btn >> text="닫기"')
        check(not errs, f'화면 오류 없음 {errs[:3]}')
        br.close()
    m.close(); print('R2 올릴 그림 준비 시험 통과')


if __name__ == '__main__':
    try: main()
    except Exception as e: print('실패:', e); sys.exit(1)
