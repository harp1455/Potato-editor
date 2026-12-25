"""R2에 올릴 그림 준비 (검수 12번) 더 보기: 그림판에서 고친 그림, 원본 덮어쓰기, NAI 정보 설정을 바꾼 뒤 '바뀐 것만 다시 배포'.
- 고친 그림판은 한 번만 구워서 WebP·줄인 크기로 올라가요 (투명도 그대로)
- 원본 덮어쓰기에서는 형식·이름은 그대로, 크기만 줄여요 (백업도 그대로)
- 'NAI 정보'를 남기기 → 지우기로 바꾸면 준비 값이 같아도 다시 올려요 (프롬프트가 남은 파일을 건너뛰지 않게)
- 남기기 + 줄이기면 프롬프트가 남지 않을 수 있다고 알려요
- 긴 쪽이 16383px보다 긴 그림은 WebP로 바꾸지 않아요 (크롬은 더 긴 WebP를 몰래 잘라요). 아주 긴 그림은 긴 쪽 줄이기를 좁은 쪽에 맞춰요 (검수 6)"""
import importlib.util, io, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('r2mock', HERE / 'r2mock.py'); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
URL = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
READY = 'window.__potato && __potato.r2 && __potato.r2prep && __potato.image'
SECRET = 'SECRETPROMPT 1girl solo'


def check(c, what):
    if not c: raise AssertionError(what)
    print('  ok', what)


def save(im, fmt, **kw): b = io.BytesIO(); im.save(b, fmt, **kw); return b.getvalue()


def half_clear(w, h):
    """왼쪽 1/3은 완전히 투명, 나머지는 불투명한 빨강"""
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([w // 3, 0, w - 1, h - 1], fill=(220, 40, 40, 255)); return im


def stealth_png(w, h, color=(60, 90, 200)):
    """투명도 끝 비트에 NAI 서명과 프롬프트를 숨긴 그림"""
    im = Image.new('RGBA', (w, h), (*color, 254)); px = im.load()
    bits = ''.join(f'{b:08b}' for b in b'stealth_pngcomp' + (len(SECRET) * 8).to_bytes(4, 'big') + SECRET.encode())
    for k, b in enumerate(bits): x, y = divmod(k, h); px[x, y] = (*color, 254 | int(b))
    return save(im, 'PNG')


def opened(body): return Image.open(io.BytesIO(body))


def stealth_left(body):
    im = opened(body).convert('RGBA'); px = im.load(); bits = ''.join(str(px[divmod(k, im.height)][3] & 1) for k in range(120))
    return bytes(int(bits[i:i + 8], 2) for i in range(0, 120, 8)) == b'stealth_pngcomp'


def main():
    m = r2mock.Mock(); errs = []
    m.put('EC/01.png', save(half_clear(2400, 1600), 'PNG'), 'image/png'); m.put('EC/02.png', stealth_png(300, 200), 'image/png')
    tall = save(Image.new('RGBA', (200, 17000), (40, 160, 90, 255)), 'PNG'); m.put('EC/03.png', tall, 'image/png')
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(30000)
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.route('https://**', lambda r: r.abort())
        page.goto(URL); page.wait_for_function(READY); page.click('text="아니요"')
        page.evaluate("window.__poteR2PubFetch = async u => ({ ok: true, blob: async () => new Blob(['x']) })")
        pf = page.evaluate("""async ([url, b, ak, sk]) => { const v = __potato.r2.vault, p = v.saveProfile({ name: '시험 연결', account: 'acc', bucket: b, endpoint: url, publicUrl: 'https://k7m.kr' }); await v.setSecret(p.id, ak, sk); v.setCurrent(p.id); return p.id; }""", [m.url, r2mock.BUCKET, r2mock.AK, r2mock.SK])
        page.evaluate("""async pf => { const c = await __potato.r2.vault.clientOf(pf), all = await c.listAll('EC/'); await __potato.r2.ui.importObjects(pf, all, { client: c }); }""", pf)
        page.evaluate("""() => { const a = __potato, id = a.state.project.media.find(m => m.r2 && m.r2.k === 'EC/01.png').id; a.image.openMedias([id]); }""")
        page.wait_for_function("__potato.state.project.canvases.some(c => c.name === '01')")
        page.evaluate("() => { const c = __potato.state.project.canvases.find(c => c.name === '01'); c.layers[0].flipX = true; __potato.store.commit('시험'); }")

        print('1. 그림판에서 고친 그림: WebP로, 긴 쪽 1024로')
        page.evaluate("__potato.settings.set('r2Prep', { to: 'webp', q: 85, max: 1024 })")
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep [data-k="dst"]'); page.wait_for_function("document.querySelector('.r2-dep [data-k=dst]').value === 'EC2'")
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rowi[data-key="EC/01.png"]')
        check('그림판' in (page.get_attribute('.r2-rowi[data-key="EC/01.png"]', 'title') or page.inner_text('.r2-rowi[data-key="EC/01.png"]')), '고친 그림판의 처리본으로 올려요')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        o = m.objs; a = o.get('EC2/01.webp')
        check(a is not None and a['type'] == 'image/webp' and opened(a['body']).format == 'WEBP' and 'EC2/01.png' not in o, '고친 그림판은 01.webp로, 정말 WebP로 올라가요')
        im = opened(a['body']).convert('RGBA')
        check(im.size == (1024, 683), f'긴 쪽이 1024로 줄었어요 {im.size}')
        check(im.getpixel((1000, 300))[3] == 0 and im.getpixel((40, 300))[3] == 255, '좌우를 뒤집은 그대로 투명한 곳(오른쪽)이 남아요')
        check(not stealth_left(o['EC2/02.webp']['body']), '숨은 프롬프트는 지웠어요 (기본은 지우기)')
        check('EC2/03.webp' not in o and o.get('EC2/03.png', {}).get('body') == tall, '아주 긴 그림(200×17000)은 긴 쪽 줄이기로 12×1024 막대가 되지 않아요: 폭이 1024보다 작아 그대로, 너무 길어서 원래 PNG로 (검수 6)')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')

        print('2. NAI 정보를 남기기로 올린 뒤 지우기로 바꾸면 다시 올려요')
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'EK'); page.select_option('.r2-dep [data-k=meta]', 'keep')
        note = page.inner_text('.r2-dep [data-k="prepNote"]'); check('프롬프트' in note and '남지 않을 수' in note, f'남기기 + WebP·줄이기면 프롬프트가 남지 않을 수 있다고 알려요 ({note})')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows'); page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        check(stealth_left(o['EK/02.webp']['body']), '남기기로 올리면 숨은 프롬프트가 남아요 (WebP는 투명도를 그대로 담아요)')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'EK'); page.select_option('.r2-dep [data-k=only]', 'changed'); page.select_option('.r2-dep [data-k=meta]', 'strip')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows'); page.wait_for_function("document.querySelector('[data-act=go]').textContent.includes('배포 시작')")
        check(page.get_attribute('.r2-rowi[data-key="EC/02.png"]', 'data-state') == 'wait', f"지우기로 바꾸면 준비 값이 같아도 건너뛰지 않아요 ({page.inner_text('.r2-sum')!r})")
        page.click('[data-act="go"]'); page.click('.dlg:has-text("R2 파일 덮어쓰기") .btn.danger'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        check(not stealth_left(o['EK/02.webp']['body']), '다시 올린 파일에는 숨은 프롬프트가 없어요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'EK'); page.select_option('.r2-dep [data-k=only]', 'changed')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows'); page.wait_for_function("document.querySelector('[data-act=go]').textContent.includes('배포 시작')")
        check('배포 시작 (0개)' in page.inner_text('[data-act=go]'), '설정이 그대로면 다시 올리지 않아요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')

        print('3. 원본 덮어쓰기: 형식·이름은 그대로, 크기만 줄여요')
        before = o['EC/01.png']['body']
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.select_option('.r2-dep [data-k=mode]', 'over')
        check(page.is_disabled('.r2-dep [data-k="prepTo"]') and page.input_value('.r2-dep [data-k="prepTo"]') == 'keep' and '형식은 그대로' in page.inner_text('.r2-dep [data-k="prepNote"]'), '덮어쓰기에서는 형식을 바꾸지 않는다고 알려요')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows'); s = page.inner_text('.r2-sum'); check('처리본 올리기 1' in s, f'고친 그림 1장만 덮어써요 ({s!r})')
        page.click('[data-act="go"]'); page.click('.dlg:has-text("R2 파일 덮어쓰기") .btn.danger'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        a = o['EC/01.png']; im = opened(a['body'])
        check(a['body'][:4] == b'\x89PNG' and a['type'] == 'image/png' and im.size == (1024, 683) and 'EC/01.webp' not in o, f'같은 이름·같은 형식(PNG)으로 줄여서 덮어써요 {im.size}')
        bk = [k for k in o if k.startswith('_pote_backup/') and k.endswith('/EC/01.png')]; check(len(bk) == 1 and o[bk[0]]['body'] == before, '덮어쓰기 전 원본은 백업 폴더에 그대로 있어요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')

        print('4. 긴 쪽이 16383px보다 긴 그림: 원본 크기 그대로면 WebP로 바꾸지 않아요')
        page.evaluate("__potato.settings.set('r2Prep', { to: 'webp', q: 85, max: 0 })")
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'ET')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rowi[data-key="EC/03.png"]')
        check('16383px' in (page.get_attribute('.r2-rowi[data-key="EC/03.png"]', 'title') or ''), '줄에 원래 형식 그대로 올린다고 적어요')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        check(o.get('ET/03.png', {}).get('body') == tall and 'ET/03.webp' not in o and opened(o['ET/01.webp']['body']).size == (2400, 1600), '긴 그림은 원래 PNG 그대로 (잘리지 않게), 다른 그림은 WebP로')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        print('5. 아주 긴 그림판을 WebP로: 잘린 그림을 올리지 않고 알려요')
        page.evaluate("""() => { const a = __potato, id = a.state.project.media.find(m => m.r2 && m.r2.k === 'EC/03.png').id; a.image.openMedias([id]); }""")
        page.wait_for_function("__potato.state.project.canvases.some(c => c.name === '03')")
        page.evaluate("() => { const c = __potato.state.project.canvases.find(c => c.name === '03'); c.layers[0].flipX = true; __potato.store.commit('시험'); }")
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'EU')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows'); page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('[data-act=go]')?.textContent.includes('실패한 1개만')")
        check('너무 길어서' in (page.get_attribute('.r2-rowi[data-state=fail]', 'title') or '') and page.get_attribute('.r2-rowi[data-state=fail]', 'data-key') == 'EC/03.png' and not [k for k in o if k.startswith('EU/03')], '긴 그림판은 WebP로 굽지 않고(잘린 그림을 올리지 않고) 까닭을 알려요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        check(not errs, f'화면 오류 없음 {errs[:3]}')
        br.close()
    m.close(); print('R2 올릴 그림 준비 더 보기 시험 통과')


if __name__ == '__main__':
    try: main()
    except Exception as e: print('실패:', e); sys.exit(1)
