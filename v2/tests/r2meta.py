"""R2로 나가는 그림에서 NAI 정보(프롬프트) 지우기: 이미지 코드 폴더 정리, 손대지 않은 그림의 배포, 이미 올린 폴더 살펴보고 지우기.
가짜 R2(r2mock.py)에 실제로 올라간 파일을 열어서, 글자 칸(tEXt)과 투명도 끝 비트에 숨은 프롬프트가 남았는지 봐요."""
import importlib.util, base64, io, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, PngImagePlugin

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('r2mock', HERE / 'r2mock.py'); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
URL = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
READY = 'window.__potato && __potato.r2 && __potato.codes && __potato.image'
SECRET = 'SECRETPROMPT 1boy muscular'


def check(c, what):
    if not c: raise AssertionError(what)
    print('  ok', what)


def nai_png(color, stealth=False):
    """NAI 그림처럼 글자 칸에 프롬프트가 든 PNG. stealth면 투명도 끝 비트에 서명도 숨겨요"""
    im = Image.new('RGBA', (64, 64), (*color, 255)); info = PngImagePlugin.PngInfo()
    if stealth:
        bits = ''.join(f'{b:08b}' for b in b'stealth_pngcomp' + (len(SECRET) * 8).to_bytes(4, 'big') + SECRET.encode()); px = im.load()
        for k, b in enumerate(bits): x, y = divmod(k, 64); px[x, y] = (*color, 254 | int(b))
        for k in range(len(bits), 64 * 64): x, y = divmod(k, 64); px[x, y] = (*color, 254)
    else:
        info.add_text('Software', 'NovelAI'); info.add_text('Description', SECRET); info.add_text('Comment', json.dumps({'prompt': SECRET, 'seed': 1}))
    b = io.BytesIO(); im.save(b, 'PNG', pnginfo=info); return b.getvalue()


def plain_png(color): b = io.BytesIO(); Image.new('RGB', (64, 64), color).save(b, 'PNG'); return b.getvalue()


def leaked(body):
    """올라간 파일에서 프롬프트를 읽을 수 있으면 True"""
    if SECRET.encode() in body: return True
    im = Image.open(io.BytesIO(body))
    if im.info.get('Description') or im.info.get('Comment'): return True
    if im.mode != 'RGBA': return False
    px = im.load(); bits = ''.join(str(px[divmod(k, im.height)][3] & 1) for k in range(120))
    return bytes(int(bits[i:i + 8], 2) for i in range(0, 120, 8)) == b'stealth_pngcomp'


same_pixels = lambda a, b: Image.open(io.BytesIO(a)).convert('RGB').tobytes() == Image.open(io.BytesIO(b)).convert('RGB').tobytes()
ADD = """list => { __codes.addSources(list.map(([dir, name, b64]) => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); return __codes.srcOfFile({ file: new File([u], name, { type: 'image/png' }), dir }); })); }"""


def main():
    m = r2mock.Mock(); errs = []; b64 = lambda b: base64.b64encode(b).decode()
    text, hidden, clean = nai_png((200, 90, 60)), nai_png((60, 90, 200), True), plain_png((90, 200, 60))
    check(leaked(text) and leaked(hidden) and not leaked(clean), '시험용 그림 셋: 글자 칸에 프롬프트, 투명도에 숨은 프롬프트, 정보 없음')
    m.put('EV/01.png', text, 'image/png', {'code': 'S01'}, 'public, max-age=3600'); m.put('EV/02.png', hidden, 'image/png'); m.put('EV/03.png', clean, 'image/png'); m.put('EV/readme.txt', b'hi', 'text/plain')
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(15000)
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.route('https://**', lambda r: r.abort())
        page.goto(URL); page.wait_for_function(READY); page.click('text="아니요"')
        pf = page.evaluate("""async ([url, b, ak, sk]) => { const v = __potato.r2.vault, p = v.saveProfile({ name: '시험 연결', account: 'acc', bucket: b, endpoint: url }); await v.setSecret(p.id, ak, sk); return p.id; }""", [m.url, r2mock.BUCKET, r2mock.AK, r2mock.SK])

        print('1. 이미지 코드 폴더 정리로 올리기')
        def codes(folder, files):
            page.evaluate(f"window.__codes = __potato.codes.ui.codesDialog({json.dumps({'pf': pf, 'dir': folder})})"); page.wait_for_selector('.ic')
            page.evaluate(ADD, files); page.wait_for_selector('.ic-arow[data-asset]')
            page.click('.ic [data-act="confirm"]'); page.click('.dlg-foot .btn.primary >> text="확정"'); page.wait_for_function("__codes.table().assets.every(a => a.cur)")
            page.click('.ic-step[data-tab="up"]')
        def upload(): page.click('.ic [data-act="plan"]'); page.wait_for_selector('.ic-rows .r2-rowi[data-to]'); page.click('.ic [data-act="go"]'); page.wait_for_selector('.ic-done')
        close = lambda: page.click('.dlg-foot .btn >> text="닫기"')
        codes('NW', [['x/A', '무표정.png', b64(text)], ['x/A', '웃음.png', b64(hidden)], ['x/A', '부끄.png', b64(clean)]])
        check(page.input_value('.ic [data-k="meta"]') == 'strip', '따로 고르지 않으면 NAI 정보를 지우고 올려요')
        upload(); up = {k: m.objs[k]['body'] for k in m.keys('NW/')}
        check(len(up) == 3 and not [k for k, b in up.items() if leaked(b)], '올라간 그림 어디에도 프롬프트가 없어요 (글자 칸, 투명도에 숨은 것 모두)')
        by = {a['label']: f"NW/A/{a['cur']['n']:02d}" for a in page.evaluate("JSON.parse(JSON.stringify(__codes.table())).assets")}
        check(all(same_pixels(up[by[k]], b) for k, b in {'무표정': text, '웃음': hidden, '부끄': clean}.items()), '그림의 색은 그대로예요')
        close()
        codes('KP', [['x/A', '무표정.png', b64(text)]]); page.select_option('.ic [data-k="meta"]', 'keep'); upload()
        check(leaked(m.objs['KP/A/01']['body']), "'남기고 올리기'를 고르면 원본 그대로 올라가요"); close()
        page.evaluate("__potato.settings.set('codeUp', { ...__potato.settings.get('codeUp'), meta: 'strip' })")

        print('2. R2로 배포: 손대지 않은 그림')
        page.evaluate("""async pf => { const c = await __potato.r2.vault.clientOf(pf); await __potato.r2.ui.importObjects(pf, await c.listAll('EV/'), { client: c }); }""", pf)
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep [data-k="dst"]'); page.wait_for_function("document.querySelector('.r2-dep [data-k=dst]').value === 'EV2'")
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rowi[data-key="EV/01.png"]')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('[data-act=go]').textContent === '다 됐어요'")
        check(m.keys('EV2/') == ['EV2/01.png', 'EV2/02.png', 'EV2/03.png', 'EV2/readme.txt'], '폴더는 빠짐없이 만들어져요')
        check(not leaked(m.objs['EV2/01.png']['body']) and not leaked(m.objs['EV2/02.png']['body']), '손대지 않은 그림도 프롬프트를 지우고 올려요')
        check(same_pixels(m.objs['EV2/01.png']['body'], text) and m.objs['EV2/03.png']['body'] == clean, '그림은 그대로이고, 정보가 없는 그림은 R2 안에서 복사해요')
        check(leaked(m.objs['EV/01.png']['body']), '원본 폴더는 건드리지 않아요'); close()

        print('3. 이미 올린 폴더에서 프롬프트 찾아 지우기')
        n = len(m.log); page.evaluate("__potato.run('r2.meta')"); page.wait_for_selector('.r2-meta'); page.fill('.r2-meta [data-k="dir"]', 'EV'); page.click('.r2-meta [data-act="scan"]')
        page.wait_for_function("document.querySelectorAll('.r2-meta .r2-rowi[data-key]').length === 2")
        check(page.locator('.r2-meta .r2-rowi[data-key]').evaluate_all("l => l.map(x => x.dataset.key)") == ['EV/01.png', 'EV/02.png'], '프롬프트가 남은 그림 2장만 보여 줘요')
        check(not [x for x in m.log[n:] if x[0] == 'PUT'], '살펴보기만 해서는 아무것도 바꾸지 않아요')
        page.click('.r2-meta [data-act="clean"]'); page.wait_for_selector('.dlg >> text="프롬프트 지우기"'); page.click('.dlg-foot .btn >> text="2장 지우기"')
        page.wait_for_function("document.querySelector('.r2-meta .r2-status').textContent.includes('2장에서')")
        check(not leaked(m.objs['EV/01.png']['body']) and not leaked(m.objs['EV/02.png']['body']) and same_pixels(m.objs['EV/01.png']['body'], text), '같은 주소에 프롬프트를 지운 그림으로 바꿔요')
        o = m.objs['EV/01.png']; check(o['type'] == 'image/png' and o.get('cache') == 'public, max-age=3600' and o['meta'].get('code') == 'S01', '파일 종류·보관 시간·덧붙인 값은 그대로예요')
        page.click('.r2-meta [data-act="scan"]'); page.wait_for_function("document.querySelector('.r2-meta .r2-status').textContent.includes('없어요')")
        check(True, '다시 살펴보면 남은 것이 없다고 알려요')
        check(not errs, f'화면 오류 없음 {errs[:2]}')
        br.close()
    print('모두 통과')


if __name__ == '__main__':
    main()
