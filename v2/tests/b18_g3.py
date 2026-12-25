"""beta.17 검수 고침 (R2 배포·R2 준비): 5·6·16·37번을 가짜 R2(r2mock.py)로 지켜요.
- 16: 프롬프트가 파일 뒤쪽에 있어도(PNG 글자 칸이 그림 칸 뒤, WebP EXIF·XMP가 맨 끝) 알아보고, '지우고 올리기'면 R2 안 복사 대신 지운 그림을 올려요
- 6: '긴 쪽 줄이기'가 아주 긴 그림(웹툰)을 가는 막대로 만들지 않아요. 좁은 쪽에 맞추고, 줄인 뒤 크기를 줄에 적어요
- 37: WebP로 바꾸면 오히려 커지는 작은 그림은 원래 형식 그대로 올리고 줄에 적어요 (R2에서 받는 그림은 프롬프트만 지워요)
- 5: 일괄 처리에서 용량을 맞춘 그림은 배포 창의 WebP 바꾸기가 켜져 있어도 다시 굽지 않아서 한도를 넘지 않아요"""
import importlib.util, base64, io, os, struct, sys, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('r2mock', HERE / 'r2mock.py'); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
URL = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
READY = 'window.__potato && __potato.r2 && __potato.r2prep && __potato.image && __potato.files'
SECRET = 'SECRETPROMPT 1boy muscular'
b64 = lambda b: base64.b64encode(b).decode()


def check(c, what):
    if not c: raise AssertionError(what)
    print('  ok', what)


def save(im, fmt, **kw): b = io.BytesIO(); im.save(b, fmt, **kw); return b.getvalue()
def opened(body): return Image.open(io.BytesIO(body))
def noise(w, h, seed=1):
    import random; r = random.Random(seed); return Image.frombytes('RGB', (w, h), bytes(r.getrandbits(8) for _ in range(w * h * 3)))
def checker(w, h, s=4):   # 흑백 바둑판: PNG는 아주 가볍고 WebP로 바꾸면 오히려 커져요
    im = Image.new('RGB', (w, h)); d = ImageDraw.Draw(im)
    for y in range(0, h, s):
        for x in range(0, w, s):
            if ((x // s) + (y // s)) % 2: d.rectangle([x, y, x + s - 1, y + s - 1], fill=(255, 255, 255))
    return im
def sticker(w, h):   # 색이 적은 스티커 (팔레트 PNG)
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for i in range(0, w, 16): d.line([i, 0, w - i, h], fill=(20, 20, 20, 255), width=2)
    d.ellipse([w // 4, h // 4, 3 * w // 4, 3 * h // 4], outline=(250, 80, 40, 255), width=3)
    return im.convert('P')
def stripes(w, h):   # 세로로 긴 웹툰처럼 (색 띠)
    im = Image.new('RGB', (w, h), (250, 250, 250)); d = ImageDraw.Draw(im)
    for y in range(0, h, 600): d.rectangle([20, y + 20, w - 20, y + 560], fill=((y // 600) * 37 % 255, 120, 200))
    return im
def png_text_after(im):
    """그림 칸(IDAT) 뒤, 끝(IEND) 바로 앞에 프롬프트 글자 칸을 둔 PNG"""
    b = save(im, 'PNG'); i = b.rindex(b'IEND') - 4; data = b'parameters\x00' + SECRET.encode()
    return b[:i] + struct.pack('>I', len(data)) + b'tEXt' + data + struct.pack('>I', zlib.crc32(b'tEXt' + data) & 0xffffffff) + b[i:]


def main():
    m = r2mock.Mock(); errs = []
    ex = Image.Exif(); ex[0x010e] = SECRET
    a_png = png_text_after(noise(300, 300, 3)); b_webp = save(noise(256, 256, 4), 'WEBP', quality=90, exif=ex.tobytes()); c_webp = save(noise(256, 256, 5), 'WEBP', quality=90, xmp=f'<x:xmpmeta>{SECRET}</x:xmpmeta>'.encode())
    check(a_png.index(b'tEXt') > a_png.index(b'IDAT') and b_webp.index(b'EXIF') > 4096 and c_webp.index(b'XMP ') > 4096, '시험용 그림: 프롬프트가 그림 칸 뒤·앞 4096바이트 밖에 있어요')
    m.put('EV/a_after_idat.png', a_png, 'image/png'); m.put('EV/b_exif.webp', b_webp, 'image/webp'); m.put('EV/c_xmp.webp', c_webp, 'image/webp'); m.put('EV/e_clean.png', save(noise(200, 200, 6), 'PNG'), 'image/png')
    grow1, grow2, big, tall, long2, mid = save(checker(300, 300), 'PNG'), save(sticker(512, 512), 'PNG'), save(noise(900, 900, 7), 'PNG'), save(stripes(800, 18000), 'PNG'), save(stripes(1600, 6400), 'PNG'), save(noise(1600, 1200, 8), 'PNG')
    for k, v in {'01': grow1, '02': grow2, '03': big, '04': tall, '05': long2, '06': mid}.items(): m.put(f'GR/{k}.png', v, 'image/png')
    for i in (1, 2): m.put(f'DH/{i:02d}.png', save(noise(1200, 1200, 10 + i), 'PNG'), 'image/png')
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(60000)
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.route('https://**', lambda r: r.abort())
        page.goto(URL); page.wait_for_function(READY); page.click('text="아니요"')
        page.evaluate("window.__poteR2PubFetch = async u => ({ ok: true, blob: async () => new Blob(['x']) })")
        pf = page.evaluate("""async ([url, b, ak, sk]) => { const v = __potato.r2.vault, p = v.saveProfile({ name: '시험 연결', account: 'acc', bucket: b, endpoint: url }); await v.setSecret(p.id, ak, sk); v.setCurrent(p.id); return p.id; }""", [m.url, r2mock.BUCKET, r2mock.AK, r2mock.SK])
        imp = lambda pre, only=None: page.evaluate("""async ([pf, pre, only]) => { const c = await __potato.r2.vault.clientOf(pf), all = (await c.listAll(pre)).filter(o => !only || only.includes(o.key)); await __potato.r2.ui.importObjects(pf, all, { client: c }); }""", [pf, pre, only])
        row = lambda k: page.get_attribute(f'.r2-rowi[data-key="{k}"]', 'title') or ''
        to = lambda k: page.inner_text(f'.r2-rowi[data-key="{k}"] .r2-rk')
        done = lambda: page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        def deploy(src, dst):
            page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep [data-k="dst"]')
            page.select_option('.r2-dep [data-k=src]', src); page.fill('.r2-dep [data-k=dst]', dst)
            page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('[data-act=go]')?.textContent.includes('배포 시작')")
        close = lambda: (page.click('.dlg-foot .btn:first-child'), page.wait_for_selector('.r2-dep', state='detached'))

        print('16. 파일 뒤쪽에 적힌 프롬프트도 알아봐요')
        r = page.evaluate("""async s => { const F = __potato.files, f = (b, t) => new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))], { type: t }), out = {};
          for (const [k, [b, t]] of Object.entries(s)) { const x = f(b, t), y = await F.stripMeta(x); out[k] = [await F.hasMeta(x), await F.hasMeta(y)]; } return out; }""", {'a': [b64(a_png), 'image/png'], 'b': [b64(b_webp), 'image/webp'], 'c': [b64(c_webp), 'image/webp'], 'e': [b64(m.objs['EV/e_clean.png']['body']), 'image/png']})
        check(r['a'] == [True, False] and r['b'] == [True, False] and r['c'] == [True, False] and r['e'] == [False, False], f'그림 칸 뒤의 글자 칸, 맨 끝의 EXIF·XMP를 찾고, 지우면 남지 않아요 {r}')
        page.evaluate("__potato.run('r2.meta')"); page.wait_for_selector('.r2-meta'); page.fill('.r2-meta [data-k="dir"]', 'EV'); page.click('.r2-meta [data-act="scan"]')
        page.wait_for_function("/가운데|남은 프롬프트가 없어요/.test(document.querySelector('.r2-meta .r2-status')?.textContent || '')")
        found = sorted(page.locator('.r2-meta .r2-rowi[data-key]').evaluate_all("l => l.map(x => x.dataset.key)"))
        check(found == ['EV/a_after_idat.png', 'EV/b_exif.webp', 'EV/c_xmp.webp'], f"'프롬프트가 남은 그림 찾기'가 세 장을 모두 찾아요 {found}")
        page.keyboard.press('Escape'); page.wait_for_selector('.r2-meta', state='detached')
        imp('EV/'); flags = page.evaluate("Object.fromEntries(__potato.state.project.media.filter(m => m.r2 && m.r2.k.startsWith('EV/')).map(m => [m.r2.k, !!m.meta]))")
        check(flags == {'EV/a_after_idat.png': True, 'EV/b_exif.webp': True, 'EV/c_xmp.webp': True, 'EV/e_clean.png': False}, f"보관함에도 'NAI 정보 있음'으로 보여요 {flags}")
        n0 = len(m.log); deploy('EV/', 'EV2')
        check(all('NAI 정보 지움' in (page.inner_text(f'.r2-rowi[data-key="{k}"]') + row(k)) for k in ('EV/a_after_idat.png', 'EV/b_exif.webp', 'EV/c_xmp.webp')), "세 장은 'NAI 정보 지움' 처리본으로 올려요")
        page.click('[data-act="go"]'); done()
        o = m.objs; how = {x[1]: x[0] for x in m.log[n0:] if x[0] in ('PUT', 'COPY')}
        check(all(SECRET.encode() not in o[f'EV2/{k}']['body'] and how.get(f'EV2/{k}') == 'PUT' for k in ('a_after_idat.png', 'b_exif.webp', 'c_xmp.webp')), 'R2에 올라간 세 장에는 프롬프트 글자가 없어요 (R2 안 복사가 아니라 지운 그림을 올렸어요)')
        check(how.get('EV2/e_clean.png') == 'COPY', '프롬프트가 없는 그림은 전처럼 R2 안에서 복사해요')
        close()

        print('6·37. 아주 긴 그림과 WebP로 바꾸면 커지는 그림')
        imp('GR/', ['GR/01.png', 'GR/03.png', 'GR/04.png', 'GR/06.png'])   # 02·05는 보관함에 없는 그림 (R2에서 받아 바꿔요)
        r = page.evaluate("""async b => { const P = __potato.r2prep, f = new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))], { type: 'image/png' }), d = async x => { const i = await createImageBitmap(x); const s = [x.type, i.width, i.height]; i.close(); return s; };
          return { a: await d(await P.prepBlob(f, { to: 'webp', max: 2048 })), b: await d(await P.prepBlob(f, { to: 'keep', max: 1536 })), dec: P.prepDecide({ fmt: 'png', w: 1664, h: 2432 }, { to: 'webp', max: 2048 }).label, lng: P.prepDecide({ fmt: 'png', w: 2400, h: 9600 }, { to: 'keep', max: 1024 }).label }; }""", b64(tall))
        check(r['a'] == ['image/png', 800, 18000] and r['b'] == ['image/png', 800, 18000], f"800×18000 웹툰은 긴 쪽 2048·1536으로 줄여도 91×2048 막대가 되지 않아요 (폭이 작아서 그대로) {r['a']} {r['b']}")
        check('(1664×2432 → 1401×2048)' in r['dec'] and '좁은 쪽 1024px로 줄임' in r['lng'] and '2400×9600 → 1024×4096' in r['lng'], f"줄인 뒤 크기를 적어요: {r['dec']} / {r['lng']}")
        page.evaluate("__potato.settings.set('r2Prep', { to: 'webp', q: 90, max: 1024 })")
        n0 = len(m.log); deploy('GR/', 'GR2')
        check(to('GR/01.png') == '01.png' and '오히려 커져서' in row('GR/01.png') and to('GR/02.png') == '02.png' and '오히려 커져서' in row('GR/02.png'), f"WebP로 바꾸면 커지는 작은 그림은 이름도 형식도 그대로라고 줄에 적어요 ({row('GR/01.png')} / {row('GR/02.png')})")
        check(to('GR/03.png') == '03.webp' and to('GR/06.png') == '06.webp' and '(1600×1200 → 1024×768)' in page.inner_text('.r2-rowi[data-key="GR/06.png"]'), '줄어드는 그림은 WebP로 바꾸고, 줄인 뒤 크기를 줄에 적어요')
        check(to('GR/04.png') == '04.png' and '아주 긴 그림' in row('GR/04.png'), f"아주 긴 웹툰은 줄이지 않고 원래 형식 그대로라고 적어요 ({row('GR/04.png')})")
        check(to('GR/05.png') == '05.webp' and '좁은 쪽 1024px로 줄임' in page.inner_text('.r2-rowi[data-key="GR/05.png"]'), '폭이 큰 긴 그림은 좁은 쪽(폭)을 1024로 맞춰요')
        page.click('[data-act="go"]'); done()
        o = m.objs; how = {x[1]: x[0] for x in m.log[n0:] if x[0] in ('PUT', 'COPY')}
        check(o['GR2/01.png']['body'] == grow1 and how['GR2/01.png'] == 'COPY' and 'GR2/01.webp' not in o, '보관함의 작은 그림(프롬프트 없음)은 R2 안에서 그대로 복사해요')
        check(opened(o['GR2/02.png']['body']).format == 'PNG' and how['GR2/02.png'] == 'PUT' and len(o['GR2/02.png']['body']) <= len(grow2) + 64 and 'GR2/02.webp' not in o, 'R2에서 받는 작은 그림은 PNG 그대로, 프롬프트만 지워 올려요')
        check(opened(o['GR2/03.webp']['body']).format == 'WEBP' and len(o['GR2/03.webp']['body']) < len(big), '줄어드는 그림은 WebP로 올라가요')
        check(o['GR2/04.png']['body'] == tall and opened(o['GR2/05.webp']['body']).size == (1024, 4096) and opened(o['GR2/06.webp']['body']).size == (1024, 768), '웹툰은 800×18000 그대로, 1600×6400은 1024×4096, 1600×1200은 1024×768이에요')
        close()
        # 바뀐 것만 다시 배포: 지난번에 커져서 PNG 그대로 올린 R2 그림은 다시 받아 바꿔 보지 않고 건너뛰어요
        page.evaluate("__potato.r2.cache.cacheClear()")   # 받아 둔 것이 없을 때(다른 날 다시 배포)
        n0 = len(m.log); page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep [data-k="dst"]')
        page.select_option('.r2-dep [data-k=src]', 'GR/'); page.fill('.r2-dep [data-k=dst]', 'GR2'); page.select_option('.r2-dep [data-k=only]', 'changed')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('[data-act=go]')?.textContent.includes('배포 시작')")
        gets = [x[1] for x in m.log[n0:] if x[0] == 'GET']; t2 = page.inner_text('.r2-rowi[data-key="GR/02.png"]') + row('GR/02.png')
        check('GR/02.png' not in gets and '지난번에 올린 그대로' in t2 and to('GR/02.png') == '02.png', f"바뀐 것만: 지난번에 PNG 그대로 올린 작은 그림은 다시 받지 않고 건너뛰어요 {gets} / {t2}")
        close()

        print('5. 일괄 처리에서 용량을 맞춘 그림은 배포가 다시 굽지 않아요')
        imp('DH/'); page.evaluate("__potato.settings.set('r2Prep', { to: 'webp', q: 100, max: 0 })")   # 전에 배포 창에서 골라 둔 값 (화질 100이면 WebP가 아주 커져요)
        page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room')
        f = page.evaluate("__potato.state.project.folders.find(f => f.name === 'DH' && !f.parent).id")
        page.evaluate("f => __potato.settings.set('batch', { from: f, out: 'r2', fmt: 'same', review: false, cap: { on: true, mb: 1, png: 'jpg' } })", f)
        page.wait_for_function("document.querySelector('select[data-k=out]')?.value === 'r2'")
        page.evaluate("__potato.run('batch.run')"); page.wait_for_selector('.r2-dep [data-k="dst"]', timeout=120000)
        check('용량을 맞춘 그림은' in page.inner_text('.r2-dep [data-k=edn]'), "배포 창에서 미리 알려요: 용량을 맞춘 그림은 WebP로 바꾸지 않아요")
        page.select_option('.r2-dep [data-k=src]', 'DH/'); page.fill('.r2-dep [data-k=dst]', 'DH2')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('[data-act=go]')?.textContent.includes('배포 시작')")
        check(all('용량을 맞춘 그림이라' in row(f'DH/{i:02d}.png') for i in (1, 2)) and '용량을 맞춘 그림 2장' in page.inner_text('.r2-status[role=status]'), '줄과 상태 글에 다시 굽지 않는다고 적어요')
        page.click('[data-act="go"]'); done()
        dh = {k: v for k, v in m.objs.items() if k.startswith('DH2/')}
        check(sorted(dh) == ['DH2/01.jpg', 'DH2/02.jpg'] and all(len(v['body']) <= 1_000_000 and v['type'] == 'image/jpeg' for v in dh.values()), f"맞춘 JPG 그대로 올라가 1MB를 넘지 않아요 { {k: len(v['body']) for k, v in dh.items()} }")
        close()
        check(not errs, f'화면 오류 없음 {errs[:3]}')
        br.close()
    m.close(); print('검수 5·6·16·37 (R2 배포·준비) 시험 통과')


if __name__ == '__main__':
    try: main()
    except Exception as e: print('실패:', e); sys.exit(1)
